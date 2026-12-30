import {
  useDeferredValue, useEffect, useLayoutEffect, useRef, useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { containsPoint } from '../geometry/bounds';
import {
  dragHandle,
  dragMove,
  frameCorners,
  framePoint,
  handleAngle,
  handleFits,
  handlePosition,
  resizeCursor,
  TRANSFORM_HANDLES,
  type DragContext,
  type ElementFrame,
  type Handle,
} from '../geometry/handles';
import { applyMatrix, invertMatrix } from '../geometry/matrix';
import type { Element as DocumentElement, Point, Transform, WordWarpDocument } from '../model/types';
import { PreviewRenderer, type PreviewMode } from '../render/preview';
import { previewRasterScale } from '../render/preview-scale';
import { ensureFontsForDocument } from '../text/fonts';

/** What a drag is doing, for the history entry it opens. */
export type GestureKind = 'move' | 'scale' | 'rotate' | 'skew';

interface DocumentCanvasProps {
  document: WordWarpDocument;
  selectedElementId: string | null;
  /** The artboard's CSS scale, so handles keep one size on screen at any zoom. */
  zoom?: number;
  onSelect: (id: string | null) => void;
  onTransformStart?: (id: string, gesture: GestureKind) => void;
  onTransform?: (id: string, transform: Transform) => void;
  onTransformEnd?: () => void;
  interactionEnabled?: boolean;
  /** Transient gestures have no host revision to acknowledge until committed. */
  previewMode?: PreviewMode;
  onRendered?: (width: number, height: number) => void;
  onRendererError?: (message: string) => void;
}

interface DragState {
  pointerId: number;
  elementId: string;
  /** The handle being dragged, or `null` for a drag on the element body, which moves it. */
  handle: Handle | null;
  frame: ElementFrame;
  transform: Transform;
  pointerStart: Point;
  /**
   * What closes this gesture's history entry, taken when it opened. Held here rather than read
   * from props at the end so an unmount mid-drag can still close it with the right callback.
   */
  finish: (() => void) | undefined;
}

/* Handle sizes, in CSS pixels: what they are drawn at, and the invisible square that catches the
   pointer. The hit square is comfortably larger so a handle stays grabbable on a touch screen
   without a visual that swamps the artwork. */
const SCALE_HANDLE_SIZE = 11;
const ROTATE_HANDLE_SIZE = 13;
const SKEW_HANDLE_SIZE = 11;
const HANDLE_HIT_SIZE = 24;
const PREVIEW_SETTLE_MS = 180;

export function DocumentCanvas({
  document,
  selectedElementId,
  zoom = 1,
  onSelect,
  onTransformStart,
  onTransform,
  onTransformEnd,
  interactionEnabled = true,
  previewMode = 'full',
  onRendered,
  onRendererError,
}: DocumentCanvasProps) {
  const deferred = useDeferredValue(document);
  // Native render acknowledgements belong to the exact document passed by the host.
  const deferredDocument = onRendered ? document : deferred;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const pendingMoveRef = useRef<{ clientX: number; clientY: number; shiftKey: boolean } | null>(null);
  const moveFrameRef = useRef<number | null>(null);
  const renderedRef = useRef(onRendered);
  const rendererErrorRef = useRef(onRendererError);
  useLayoutEffect(() => { renderedRef.current = onRendered; }, [onRendered]);
  useLayoutEffect(() => { rendererErrorRef.current = onRendererError; }, [onRendererError]);
  const [frames, setFrames] = useState<Record<string, ElementFrame>>({});
  const rendererRef = useRef<PreviewRenderer | null>(null);
  const [backend, setBackend] = useState<'webgl2' | 'canvas2d'>('canvas2d');
  const [error, setError] = useState<string | null>(null);
  // The artboard's laid-out width, which the CSS zoom transform does not affect. Multiplying it
  // back in gives the size on screen without reading a rect mid-zoom-transition.
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [pixelRatio, setPixelRatio] = useState(() => window.devicePixelRatio || 1);
  // Bumped when a bundled font finishes loading, so the swap from fallback face to real face
  // paints without waiting for the next document edit.
  const [fontsReady, setFontsReady] = useState(0);
  // A native host hears of every drawing through `onRendered`. It lowers the resolution itself
  // while an edit runs and settles on the document's own size, whatever the zoom.
  const nativeHost = onRendered !== undefined;
  // The web editor draws what the artboard shows on this screen.
  const displayScale = nativeHost
    ? 1
    : previewRasterScale(
      layoutWidth,
      zoom,
      pixelRatio,
      deferredDocument.canvas.width,
      deferredDocument.canvas.height,
    );

  useEffect(() => {
    let cancelled = false;
    void ensureFontsForDocument(deferredDocument).then((loadedSomething) => {
      if (!cancelled && loadedSomething) setFontsReady((count) => count + 1);
    }, (fontError: unknown) => {
      // Individual font failures never reach here (loadBundledFont resolves false); this only
      // fires for an unexpected error in the document traversal itself. Purely defensive.
      if (!cancelled) console.warn('WordWarp font loading failed', fontError);
    });
    return () => {
      cancelled = true;
    };
  }, [deferredDocument]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const renderer = new PreviewRenderer(canvas);
      rendererRef.current = renderer;
      setBackend(renderer.backend);
      return () => {
        renderer.dispose();
        rendererRef.current = null;
      };
    } catch (renderError) {
      const message = renderError instanceof Error ? renderError.message : 'Canvas renderer failed';
      setError(message);
      rendererErrorRef.current?.(message);
    }
  }, []);

  // Going away mid-gesture would leave the transaction the drag opened with nothing to close it,
  // and the store refuses to undo while one is open -- so the editor would come back with its
  // history frozen. The capture goes with the removed node on its own.
  useEffect(() => () => {
    if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    moveFrameRef.current = null;
    pendingMoveRef.current = null;
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    drag.finish?.();
  }, []);

  useEffect(() => {
    if (interactionEnabled || !dragRef.current) return;
    if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    moveFrameRef.current = null;
    pendingMoveRef.current = null;
    const drag = dragRef.current;
    dragRef.current = null;
    if (canvasRef.current?.hasPointerCapture(drag.pointerId)) canvasRef.current.releasePointerCapture(drag.pointerId);
    drag.finish?.();
  }, [interactionEnabled]);

  // Measured before the first paint rather than waiting for the observer. Both the render pass
  // that fills `frames` and the observer's callback reach React as ordinary updates, and React is
  // free to commit them in separate frames -- so the handles could reach the screen once at the
  // placeholder scale. A layout effect closes that window and covers a browser with no
  // ResizeObserver at all, where the observer below never runs.
  useLayoutEffect(() => {
    const width = canvasRef.current?.clientWidth ?? 0;
    if (width > 0) setLayoutWidth(width);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries.at(-1)?.contentRect.width ?? 0;
      if (width > 0) setLayoutWidth(width);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // A window moved between displays changes devicePixelRatio without any React update. The
    // resolution query only matches the current ratio, so re-register it after every change;
    // otherwise the preview keeps a backing store sized for the old display until the next edit.
    let disposed = false;
    let media: MediaQueryList | null = null;
    const listen = () => {
      if (disposed || typeof window.matchMedia !== 'function') return;
      media = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      media.addEventListener('change', onChange);
    };
    const onChange = () => {
      if (disposed) return;
      media?.removeEventListener('change', onChange);
      setPixelRatio(window.devicePixelRatio || 1);
      listen();
    };
    listen();
    return () => {
      disposed = true;
      media?.removeEventListener('change', onChange);
    };
  }, []);

  useLayoutEffect(() => {
    // Cancel pending detail work synchronously when a new preview replaces it.
    let refinement: ReturnType<typeof setTimeout> | undefined;
    const paint = (mode: PreviewMode) => {
      try {
        const result = rendererRef.current?.render(deferredDocument, mode, displayScale);
        if (!result) return;
        setFrames(Object.fromEntries(result.elementFrames));
        setError(null);
        const canvas = canvasRef.current;
        const { width, height } = deferredDocument.canvas;
        if (mode !== 'dragging') renderedRef.current?.(width, height);
        if (mode === 'editing' && canvas && (canvas.width !== width || canvas.height !== height)) {
          refinement = setTimeout(() => paint('full'), PREVIEW_SETTLE_MS);
        }
      } catch (renderError) {
        const message = renderError instanceof Error ? renderError.message : 'Preview render failed';
        setError(message);
        rendererErrorRef.current?.(message);
      }
    };
    // An occluded webview may suspend animation frames indefinitely.
    let ran = false;
    const run = () => {
      if (ran) return;
      ran = true;
      paint(previewMode);
    };
    const frame = requestAnimationFrame(run);
    const fallback = setTimeout(run, 250);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback);
      clearTimeout(refinement);
    };
  }, [deferredDocument, displayScale, fontsReady, previewMode]);

  const selectedElement = document.elements.find((element) => element.id === selectedElementId);
  const selectedFrame = selectedElementId ? frames[selectedElementId] : undefined;
  const interactive = interactionEnabled && Boolean(onTransform) && selectedElement !== undefined && !selectedElement.locked;
  const unitsPerPixel = layoutWidth > 0 && zoom > 0
    ? document.canvas.width / (layoutWidth * zoom)
    : 1;

  const pointInCanvas = (
    event: { clientX: number; clientY: number },
    rectangle: DOMRect | null,
  ): Point => {
    if (!rectangle || rectangle.width === 0 || rectangle.height === 0) return [0, 0];
    return [
      ((event.clientX - rectangle.left) / rectangle.width) * document.canvas.width,
      ((event.clientY - rectangle.top) / rectangle.height) * document.canvas.height,
    ];
  };

  const canvasPoint = (event: { clientX: number; clientY: number }): Point =>
    pointInCanvas(event, canvasRef.current?.getBoundingClientRect() ?? null);

  const applyDrag = (drag: DragState, pointer: Point, shiftKey: boolean) => {
    const context: DragContext = {
      frame: drag.frame,
      transform: drag.transform,
      pointerStart: drag.pointerStart,
      constrain: shiftKey,
    };
    onTransform?.(
      drag.elementId,
      drag.handle ? dragHandle(drag.handle, context, pointer) : dragMove(context, pointer),
    );
  };

  const cancelScheduledMove = () => {
    if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    moveFrameRef.current = null;
    pendingMoveRef.current = null;
  };

  const beginDrag = (
    event: ReactPointerEvent<SVGElement | HTMLCanvasElement>,
    element: DocumentElement,
    handle: Handle | null,
  ) => {
    const frame = frames[element.id];
    const canvas = canvasRef.current;
    // A second finger must not take over a gesture that is already running: replacing the drag
    // would strand the first pointer's transaction open, and an open transaction blocks undo.
    if (!interactionEnabled || !frame || !canvas || !onTransform || element.locked || dragRef.current) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    // Captured on the canvas even when the drag started on a handle, because the canvas is the one
    // node in here that cannot go away mid-gesture. A handle can: shrink an element past the width
    // its edge handles need and `handleFits` drops the very handle under the pointer, which would
    // release the capture with the button still down. The rest of the drag would then land on
    // whatever happened to be beneath the pointer -- and a release outside the artboard would
    // never reach `endDrag` at all, leaving the transaction open and every later drag refused by
    // the guard above. Capturing here means the handles' lifetime stops mattering.
    canvas.setPointerCapture(event.pointerId);
    cancelScheduledMove();
    dragRef.current = {
      pointerId: event.pointerId,
      elementId: element.id,
      handle,
      frame,
      transform: element.transform,
      pointerStart: pointInCanvas(event, rect),
      finish: onTransformEnd,
    };
    onTransformStart?.(element.id, handle ? gestureOf(handle) : 'move');
  };

  const continueDrag = (event: ReactPointerEvent<SVGElement | HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // A command of a native host can end the drag at any time and has to see the latest position.
    // Every move goes to such a host at once; it draws at most once per frame anyway.
    if (nativeHost) {
      applyDrag(drag, canvasPoint(event), event.shiftKey);
      return;
    }
    // Read the pointer once per event, but hand the renderer only the latest position at most
    // once per animation frame. High-rate mice and pens would otherwise run Immer, React and the
    // effect stack several times between two paints; the intermediate positions are never shown.
    pendingMoveRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
    };
    if (moveFrameRef.current !== null) return;
    moveFrameRef.current = requestAnimationFrame(() => {
      moveFrameRef.current = null;
      const current = dragRef.current;
      const pending = pendingMoveRef.current;
      pendingMoveRef.current = null;
      if (!current || !pending) return;
      // Read the artboard rectangle inside the frame so a resize, scroll or canvas pan/zoom since
      // the pointer move still maps the pointer to the canvas point currently beneath it.
      const rect = canvasRef.current?.getBoundingClientRect() ?? null;
      applyDrag(current, pointInCanvas(pending, rect), pending.shiftKey);
    });
  };

  const endDrag = (
    event: ReactPointerEvent<SVGElement | HTMLCanvasElement>,
    applyPending: boolean,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    moveFrameRef.current = null;
    const pending = pendingMoveRef.current;
    pendingMoveRef.current = null;
    // No explicit release: this only runs from pointerup, pointercancel or lostpointercapture,
    // and the spec has the user agent release capture around the first two.
    dragRef.current = null;
    // A pointerup or lost capture can arrive before the queued frame ran; map the release
    // position through the current artboard rectangle rather than dropping it or using a stale
    // rectangle from before a layout or viewport change.
    if (applyPending && pending) {
      const rect = canvasRef.current?.getBoundingClientRect() ?? null;
      applyDrag(drag, pointInCanvas(pending, rect), pending.shiftKey);
    }
    drag.finish?.();
  };

  const corners = selectedFrame ? frameCorners(selectedFrame) : null;
  const outline = corners?.map((point) => `${round(point[0])},${round(point[1])}`).join(' ');
  // Handle glyphs are turned to sit square on the box, so a rotated element gets handles that look
  // fixed to it rather than to the canvas.
  const boxAngle = corners
    ? (Math.atan2(corners[1][1] - corners[0][1], corners[1][0] - corners[0][0]) * 180) / Math.PI
    : 0;

  return (
    <div
      className="artboard render-artboard"
      style={{ aspectRatio: `${document.canvas.width} / ${document.canvas.height}` }}
      data-renderer={backend}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Transparent ${document.canvas.width} by ${document.canvas.height} composition with ${document.elements.length} elements`}
        onPointerDown={(event) => {
          // A gesture in flight owns the canvas. Capture only redirects the pointer that opened
          // it, so a second finger still lands here -- and reselecting would unmount the handle
          // holding that capture out from under the drag.
          if (!interactionEnabled || dragRef.current) return;
          const point = canvasPoint(event);
          const selected = [...document.elements].reverse().find((element) => {
            const frame = frames[element.id];
            return element.visible && frame !== undefined && hits(frame, point);
          });
          onSelect(selected?.id ?? null);
          if (selected) beginDrag(event, selected, null);
        }}
        onPointerMove={continueDrag}
        onPointerUp={(event) => endDrag(event, true)}
        onPointerCancel={(event) => endDrag(event, false)}
        onLostPointerCapture={(event) => endDrag(event, true)}
      />
      <svg
        className="selection-overlay"
        viewBox={`0 0 ${document.canvas.width} ${document.canvas.height}`}
        aria-hidden="true"
      >
        {outline && (
          <>
            <polygon className="selection-underlay" points={outline} />
            <polygon className="selection-outline" points={outline} />
          </>
        )}
        {interactive && selectedElement && selectedFrame && (
          <g className="selection-handles">
            {TRANSFORM_HANDLES
              .filter((handle) => handleFits(selectedFrame, handle, unitsPerPixel))
              .map((handle) => (
                <HandleGlyph
                  key={handle.id}
                  handle={handle}
                  frame={selectedFrame}
                  unitsPerPixel={unitsPerPixel}
                  boxAngle={boxAngle}
                  onGrab={(event) => beginDrag(event, selectedElement, handle)}
                />
              ))}
          </g>
        )}
      </svg>
      <span className="renderer-badge">{backend === 'webgl2' ? 'WEBGL2' : '2D FALLBACK'}</span>
      {error && <span className="render-error">{error}</span>}
      {document.elements.length === 0 && <span className="empty-canvas-label">Add a text layer to begin</span>}
    </div>
  );
}

interface HandleGlyphProps {
  handle: Handle;
  frame: ElementFrame;
  unitsPerPixel: number;
  boxAngle: number;
  onGrab: (event: ReactPointerEvent<SVGGElement>) => void;
}

/**
 * One handle: a stalk out to it where it stands off the box, a glyph, and a square that catches
 * the pointer. Sizes are converted from CSS pixels here so the widget stays the same size on
 * screen whatever the document's dimensions and the zoom happen to be.
 */
function HandleGlyph({ handle, frame, unitsPerPixel, boxAngle, onGrab }: HandleGlyphProps) {
  const position = handlePosition(frame, handle, unitsPerPixel);
  const anchoredAt = framePoint(frame, handle.at);
  const hit = HANDLE_HIT_SIZE * unitsPerPixel;
  const size = handleSize(handle) * unitsPerPixel;

  return (
    <>
      {handle.standOff > 0 && (
        <line
          className="handle-stalk"
          x1={anchoredAt[0]}
          y1={anchoredAt[1]}
          x2={position[0]}
          y2={position[1]}
        />
      )}
      <g
        className={`selection-handle handle-${handle.kind}`}
        data-handle={handle.id}
        transform={`translate(${position[0]} ${position[1]}) rotate(${boxAngle})`}
        style={{ cursor: handleCursor(frame, handle) }}
        onPointerDown={onGrab}
      >
        <title>{handle.label}</title>
        <rect className="handle-hit" x={-hit / 2} y={-hit / 2} width={hit} height={hit} />
        {handle.kind === 'rotate' ? (
          <circle className="handle-glyph" r={size / 2} />
        ) : (
          <rect
            className="handle-glyph"
            x={-size / 2}
            y={-size / 2}
            width={size}
            height={size}
            rx={handle.kind === 'scale' ? size * 0.22 : 0}
            transform={handle.kind === 'skew' ? 'rotate(45)' : undefined}
          />
        )}
      </g>
    </>
  );
}

function handleSize(handle: Handle): number {
  if (handle.kind === 'rotate') return ROTATE_HANDLE_SIZE;
  return handle.kind === 'skew' ? SKEW_HANDLE_SIZE : SCALE_HANDLE_SIZE;
}

/**
 * The cursor that describes what a handle does *after* the element has been turned.
 *
 * Resize handles point away from the box, so their own direction is the one to show. A skew handle
 * moves along the box instead of away from it, so it takes the direction of the axis it shears.
 */
function handleCursor(frame: ElementFrame, handle: Handle): string {
  if (handle.kind === 'rotate') return 'grab';
  if (handle.kind === 'scale') return resizeCursor(handleAngle(frame, handle));
  const from = framePoint(frame, handle.axis === 'x' ? [0, 0.5] : [0.5, 0]);
  const to = framePoint(frame, handle.axis === 'x' ? [1, 0.5] : [0.5, 1]);
  return resizeCursor((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI);
}

/** Outline coordinates are display only; full float precision just bloats the DOM. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function gestureOf(handle: Handle): GestureKind {
  if (handle.kind === 'rotate') return 'rotate';
  return handle.kind === 'skew' ? 'skew' : 'scale';
}

/**
 * Whether a canvas point lands on an element, tested against the box the element was drawn in.
 *
 * Inverting the matrix rather than testing the bounding rectangle is what keeps a rotated word
 * from claiming the empty corners around it -- and with several elements on the canvas, those
 * corners are exactly where one layer steals clicks meant for another.
 */
function hits(frame: ElementFrame, point: Point): boolean {
  const inverse = invertMatrix(frame.matrix);
  if (!inverse) return false;
  return containsPoint(frame.local, applyMatrix(inverse, point));
}
