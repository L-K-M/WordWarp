import {
  useDeferredValue, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { containsPoint, type Bounds } from '../geometry/bounds';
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
import { boundsFromPoints, snapMove, type SnapGuides } from '../geometry/snapping';
import { clampZoom, zoomAroundPoint, type ViewportPan } from '../geometry/viewport';
import {
  canvasPointToWarp,
  moveWarpHandle,
  warpHandlePoint,
  warpHandles,
  type WarpHandle,
} from '../geometry/warp-handles';
import type { Element as DocumentElement, Point, Transform, WarpSpec, WordWarpDocument } from '../model/types';
import { PreviewRenderer, type PreviewMode } from '../render/preview';
import { previewRasterScale } from '../render/preview-scale';
import { ensureFontsForDocument, joinFontNames, missingBundledFonts } from '../text/fonts';
import { canvasViewportCenter, measureCanvasViewport } from './canvas-viewport';

/** What a drag is doing, for the history entry it opens. */
export type GestureKind = 'move' | 'scale' | 'rotate' | 'skew';

interface DocumentCanvasProps {
  document: WordWarpDocument;
  selectedElementId: string | null;
  /** The artboard's CSS scale, so handles keep one size on screen at any zoom. */
  zoom?: number;
  /** Current viewport pan, in CSS pixels from the viewport centre. */
  pan?: ViewportPan;
  /** Whether the selected text's warp handles are being edited on the canvas. */
  warpEditing?: boolean;
  /** Whether the selected text can enter warp editing when not playing or locked. */
  canEditWarp?: boolean;
  /** Whether the inspector panel is open; the canvas button waits for phone or edit mode. */
  inspectorOpen?: boolean;
  onToggleWarpEditing?: () => void;
  onSelect: (id: string | null) => void;
  onTransformStart?: (id: string, gesture: GestureKind) => void;
  onTransform?: (id: string, transform: Transform) => void;
  onTransformEnd?: () => void;
  /** Open the selected text layer for editing from a double-click or Enter on the canvas. */
  onEditText?: (id: string) => void;
  /** Abort the drag transaction opened by a gesture, rolling the document back. */
  onTransformCancel?: () => void;
  /** Two-finger pinch/pan reports the zoom and unclamped pan to the viewport owner. */
  onViewportChange?: (zoom: number, pan: ViewportPan) => void;
  onWarpStart?: (id: string, label: string) => void;
  onWarp?: (id: string, warp: WarpSpec) => void;
  onWarpEnd?: () => void;
  /** What a screen reader says about the keys this canvas answers to. */
  keyboardHelp?: string;
  interactionEnabled?: boolean;
  /** Transient gestures have no host revision to acknowledge until committed. */
  previewMode?: PreviewMode;
  /** Shown as an action when the document has no elements yet. */
  onAddText?: () => void;
  onRendered?: (width: number, height: number) => void;
  onRendererError?: (message: string) => void;
}

interface DragState {
  pointerId: number;
  elementId: string;
  /** The handle being dragged, or `null` for a drag on the element body, which moves it. */
  handle: Handle | null;
  frame: ElementFrame;
  /** Axis-aligned canvas bounds of the frame, and of other elements, for alignment snapping. */
  snapBounds: Bounds;
  snapTargets: Bounds[];
  transform: Transform;
  pointerStart: Point;
  /**
   * What closes this gesture's history entry, taken when it opened. Held here rather than read
   * from props at the end so an unmount mid-drag can still close it with the right callback.
   */
  finish: (() => void) | undefined;
}

/** Safari's trackpad pinch gesture event, which is not in the DOM type definitions. */
interface TrackpadGestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

interface PinchState {
  /** The two touch ids this baseline was measured for. */
  ids: [number, number];
  startDistance: number;
  /** Midpoint at pinch start, relative to the viewport content-box centre. */
  startMid: Point;
  startZoom: number;
  startPan: ViewportPan;
  centerX: number;
  centerY: number;
}

interface WarpDragState {
  pointerId: number;
  elementId: string;
  handle: WarpHandle;
  frame: ElementFrame;
  warp: WarpSpec;
  /** Offset from the handle's center to where the pointer grabbed it, in warp coordinates. */
  grabOffset: Point;
  lastTarget: Point;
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
/** Alignment snapping reaches this many CSS pixels from a candidate line. */
const SNAP_DISTANCE = 8;
/** Touch pointers need the full 44 CSS px target even though the glyph itself stays small. */
const COARSE_HANDLE_HIT_SIZE = 44;

const KEYBOARD_HELP = 'Arrow keys move the selected layer by one pixel; Shift plus arrow keys move ten. '
  + 'Enter edits the selected text. Delete removes it. Escape deselects.';

export function DocumentCanvas({
  document,
  selectedElementId,
  zoom = 1,
  pan = { x: 0, y: 0 },
  warpEditing = false,
  canEditWarp = false,
  inspectorOpen = true,
  onToggleWarpEditing,
  onSelect,
  onTransformStart,
  onTransform,
  onTransformEnd,
  onEditText,
  onTransformCancel,
  onViewportChange,
  onWarpStart,
  onWarp,
  onWarpEnd,
  keyboardHelp = KEYBOARD_HELP,
  interactionEnabled = true,
  previewMode = 'full',
  onAddText,
  onRendered,
  onRendererError,
}: DocumentCanvasProps) {
  const deferred = useDeferredValue(document);
  // Native render acknowledgements belong to the exact document passed by the host.
  const deferredDocument = onRendered ? document : deferred;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const pendingMoveRef = useRef<{ clientX: number; clientY: number; shiftKey: boolean; altKey: boolean } | null>(null);
  const moveFrameRef = useRef<number | null>(null);
  const liveRef = useRef({ zoom, pan, onViewportChange, onTransformCancel });
  const touchesRef = useRef(new Map<number, Point>());
  const pinchRef = useRef<PinchState | null>(null);
  const warpDragRef = useRef<WarpDragState | null>(null);
  const renderedRef = useRef(onRendered);
  const rendererErrorRef = useRef(onRendererError);
  useLayoutEffect(() => { renderedRef.current = onRendered; }, [onRendered]);
  useLayoutEffect(() => { rendererErrorRef.current = onRendererError; }, [onRendererError]);
  useLayoutEffect(() => {
    liveRef.current = { zoom, pan, onViewportChange, onTransformCancel };
  }, [zoom, pan, onViewportChange, onTransformCancel]);
  const [frames, setFrames] = useState<Record<string, ElementFrame>>({});
  const [guides, setGuides] = useState<SnapGuides | null>(null);
  const rendererRef = useRef<PreviewRenderer | null>(null);
  const [backend, setBackend] = useState<'webgl2' | 'canvas2d'>('canvas2d');
  const [error, setError] = useState<string | null>(null);
  const [coarsePointer, setCoarsePointer] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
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
  const [fontWarning, setFontWarning] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void ensureFontsForDocument(deferredDocument).then((loadedSomething) => {
      if (cancelled) return;
      const missingFonts = missingBundledFonts(deferredDocument);
      setFontWarning(missingFonts.length ? previewFontWarning(missingFonts) : null);
      if (loadedSomething) setFontsReady((count) => count + 1);
    }, (fontError: unknown) => {
      // Individual font failures never reach here (loadBundledFont resolves false); this only
      // fires for an unexpected error in the document traversal itself. Purely defensive.
      if (!cancelled) console.warn('WordWarp font loading failed', fontError);
    });
    return () => {
      cancelled = true;
    };
  }, [deferredDocument]);

  useEffect(() => {
    const media = window.matchMedia('(pointer: coarse)');
    const sync = () => setCoarsePointer(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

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
    if (drag) {
      dragRef.current = null;
      setGuides(null);
      drag.finish?.();
    }
    const warpDrag = warpDragRef.current;
    if (warpDrag) {
      warpDragRef.current = null;
      warpDrag.finish?.();
    }
  }, []);

  useEffect(() => {
    if (interactionEnabled || (!dragRef.current && !warpDragRef.current)) return;
    if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
    moveFrameRef.current = null;
    pendingMoveRef.current = null;
    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      setGuides(null);
      if (canvasRef.current?.hasPointerCapture(drag.pointerId)) canvasRef.current.releasePointerCapture(drag.pointerId);
      drag.finish?.();
    }
    const warpDrag = warpDragRef.current;
    if (warpDrag) {
      warpDragRef.current = null;
      if (canvasRef.current?.hasPointerCapture(warpDrag.pointerId)) canvasRef.current.releasePointerCapture(warpDrag.pointerId);
      warpDrag.finish?.();
    }
  }, [interactionEnabled]);

  // Two fingers on the canvas viewport pinch to zoom and drag to pan. The listener lives on the
  // viewport rather than the artboard so a finger may land on the checkerboard, a handle or the
  // margin around the artboard. A second finger cancels any single-finger transform first, so
  // the gesture never leaves an open history transaction behind.
  useEffect(() => {
    const canvas = canvasRef.current;
    const viewport = canvas?.closest<HTMLElement>('.canvas-viewport');
    if (!canvas || !viewport) return;
    const touches = touchesRef.current;
    const clientPoint = (event: PointerEvent): Point => [event.clientX, event.clientY];

    const cancelActiveDrag = () => {
      if (!dragRef.current && !warpDragRef.current) return;
      dragRef.current = null;
      warpDragRef.current = null;
      if (moveFrameRef.current !== null) cancelAnimationFrame(moveFrameRef.current);
      moveFrameRef.current = null;
      pendingMoveRef.current = null;
      setGuides(null);
      liveRef.current.onTransformCancel?.();
    };

    let gesture: {
      startZoom: number;
      startPan: ViewportPan;
      centerX: number;
      centerY: number;
      startClientX: number;
      startClientY: number;
    } | null = null;

    // Safari sends gesture events for trackpad pinches and, on touch devices, alongside two-finger
    // pointer events. Trackpad gestures zoom around their start point; while two touches are down
    // the pointer pair owns zoom and pan, so only stop the browser's page zoom here.
    const beginGesture = (event: Event) => {
      const wrap = canvas.closest<HTMLElement>('.artboard-wrap');
      if (!wrap) return;
      const metrics = measureCanvasViewport(viewport, wrap);
      if (!metrics) return;
      const gestureEvent = event as TrackpadGestureEvent;
      const live = liveRef.current;
      gesture = {
        startZoom: live.zoom,
        startPan: live.pan,
        centerX: metrics.centerX,
        centerY: metrics.centerY,
        startClientX: Number.isFinite(gestureEvent.clientX) ? gestureEvent.clientX : metrics.centerX,
        startClientY: Number.isFinite(gestureEvent.clientY) ? gestureEvent.clientY : metrics.centerY,
      };
    };

    const onGestureStart = (event: Event) => {
      event.preventDefault();
      if (touches.size >= 2) {
        gesture = null;
        return;
      }
      beginGesture(event);
    };

    const onGestureChange = (event: Event) => {
      event.preventDefault();
      if (touches.size >= 2) {
        gesture = null;
        return;
      }
      // Without a fresh gesturestart the cumulative scale has no baseline; ignore stray changes
      // such as the one Safari can send after one of two touches lifts.
      if (!gesture) return;
      const gestureEvent = event as TrackpadGestureEvent;
      const scale = Number.isFinite(gestureEvent.scale) && gestureEvent.scale > 0 ? gestureEvent.scale : 1;
      const nextZoom = clampZoom(gesture.startZoom * scale);
      const clientX = Number.isFinite(gestureEvent.clientX) ? gestureEvent.clientX : gesture.startClientX;
      const clientY = Number.isFinite(gestureEvent.clientY) ? gestureEvent.clientY : gesture.startClientY;
      liveRef.current.onViewportChange?.(
        nextZoom,
        zoomAroundPoint(
          gesture.startPan,
          gesture.startZoom,
          nextZoom,
          clientX - gesture.centerX,
          clientY - gesture.centerY,
        ),
      );
    };

    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      gesture = null;
    };

    const beginPinch = () => {
      const entries = [...touches.entries()];
      const first = entries[0];
      const second = entries[1];
      if (!first || !second) return;
      const [firstId, firstPoint] = first;
      const [secondId, secondPoint] = second;
      const { centerX, centerY } = canvasViewportCenter(viewport);
      const live = liveRef.current;
      pinchRef.current = {
        ids: [firstId, secondId],
        startDistance: Math.hypot(firstPoint[0] - secondPoint[0], firstPoint[1] - secondPoint[1]),
        startMid: [
          (firstPoint[0] + secondPoint[0]) / 2 - centerX,
          (firstPoint[1] + secondPoint[1]) / 2 - centerY,
        ],
        startZoom: live.zoom,
        startPan: live.pan,
        centerX,
        centerY,
      };
    };

    // If the active pair changed, measure a fresh baseline from the current zoom/pan and the new
    // pair's current positions; otherwise the next move scales against the old pair's distance.
    const syncPinchPair = () => {
      const ids = [...touches.keys()];
      const current = pinchRef.current;
      if (ids.length < 2) {
        pinchRef.current = null;
        return;
      }
      if (!current || current.ids[0] !== ids[0] || current.ids[1] !== ids[1]) beginPinch();
    };

    const updatePinch = () => {
      const pinch = pinchRef.current;
      if (!pinch) return;
      const points = [...touches.values()];
      const first = points[0];
      const second = points[1];
      if (!first || !second) return;
      const distance = Math.hypot(first[0] - second[0], first[1] - second[1]);
      if (pinch.startDistance <= 0 || distance <= 0) return;
      const nextZoom = clampZoom(pinch.startZoom * (distance / pinch.startDistance));
      const midX = (first[0] + second[0]) / 2 - pinch.centerX;
      const midY = (first[1] + second[1]) / 2 - pinch.centerY;
      // Keep the document point under the starting midpoint fixed while scaling, then carry that
      // anchor by however far the midpoint itself moved so the same point follows both fingers.
      const anchored = zoomAroundPoint(
        pinch.startPan,
        pinch.startZoom,
        nextZoom,
        pinch.startMid[0],
        pinch.startMid[1],
      );
      liveRef.current.onViewportChange?.(nextZoom, {
        x: anchored.x + (midX - pinch.startMid[0]),
        y: anchored.y + (midY - pinch.startMid[1]),
      });
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      touches.set(event.pointerId, clientPoint(event));
      if (touches.size === 2) {
        event.preventDefault();
        event.stopPropagation();
        cancelActiveDrag();
        gesture = null;
        // Move the pointers' capture to the viewport before their next move, so the remaining
        // canvas drag handlers stop seeing them even if a finger leaves the artboard.
        for (const id of touches.keys()) {
          try {
            if (!viewport.hasPointerCapture(id)) viewport.setPointerCapture(id);
          } catch {
            // A pointer that already ended cannot be captured; the next move simply has no pair.
          }
        }
        syncPinchPair();
      } else if (touches.size > 2) {
        event.preventDefault();
        event.stopPropagation();
        gesture = null;
        for (const id of touches.keys()) {
          try {
            if (!viewport.hasPointerCapture(id)) viewport.setPointerCapture(id);
          } catch {
            // A pointer that already ended cannot be captured.
          }
        }
        syncPinchPair();
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !touches.has(event.pointerId)) return;
      touches.set(event.pointerId, clientPoint(event));
      if (!pinchRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      updatePinch();
    };

    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !touches.has(event.pointerId)) return;
      touches.delete(event.pointerId);
      if (!pinchRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      // Lifting one of the two active fingers leaves the remaining pair to continue from a fresh
      // baseline, so the next move does not snap zoom or position back to the old pair's values.
      syncPinchPair();
    };

    viewport.addEventListener('pointerdown', onPointerDown, { capture: true });
    viewport.addEventListener('pointermove', onPointerMove, { capture: true });
    viewport.addEventListener('pointerup', onPointerEnd, { capture: true });
    viewport.addEventListener('pointercancel', onPointerEnd, { capture: true });
    viewport.addEventListener('gesturestart', onGestureStart, { passive: false });
    viewport.addEventListener('gesturechange', onGestureChange, { passive: false });
    viewport.addEventListener('gestureend', onGestureEnd, { passive: false });
    return () => {
      viewport.removeEventListener('pointerdown', onPointerDown, { capture: true });
      viewport.removeEventListener('pointermove', onPointerMove, { capture: true });
      viewport.removeEventListener('pointerup', onPointerEnd, { capture: true });
      viewport.removeEventListener('pointercancel', onPointerEnd, { capture: true });
      viewport.removeEventListener('gesturestart', onGestureStart);
      viewport.removeEventListener('gesturechange', onGestureChange);
      viewport.removeEventListener('gestureend', onGestureEnd);
      touches.clear();
      pinchRef.current = null;
      gesture = null;
    };
  }, []);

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

  const applyDrag = (drag: DragState, { pointer, shiftKey, altKey }: { pointer: Point; shiftKey: boolean; altKey: boolean }) => {
    const context: DragContext = {
      frame: drag.frame,
      transform: drag.transform,
      pointerStart: drag.pointerStart,
      constrain: shiftKey,
    };
    let transform = drag.handle ? dragHandle(drag.handle, context, pointer) : dragMove(context, pointer);
    let nextGuides: SnapGuides | null = null;
    if (!drag.handle && !altKey) {
      const proposed: Point = [transform.x - drag.transform.x, transform.y - drag.transform.y];
      const snapped = snapMove(
        drag.snapBounds,
        proposed,
        drag.snapTargets,
        document.canvas.width,
        document.canvas.height,
        SNAP_DISTANCE * unitsPerPixel,
      );
      // Shift locks an axis to zero movement; snapping must not pull it off that axis.
      const lockedX = context.constrain && proposed[0] === 0;
      const lockedY = context.constrain && proposed[1] === 0;
      const dx = lockedX ? proposed[0] : snapped.delta[0];
      const dy = lockedY ? proposed[1] : snapped.delta[1];
      transform = { ...drag.transform, x: drag.transform.x + dx, y: drag.transform.y + dy };
      nextGuides = {
        x: !lockedX || snapped.delta[0] === proposed[0] ? snapped.guides.x : null,
        y: !lockedY || snapped.delta[1] === proposed[1] ? snapped.guides.y : null,
      };
      if (nextGuides.x === null && nextGuides.y === null) nextGuides = null;
    }
    setGuides((previous) => {
      if (previous === nextGuides) return previous;
      if (previous && nextGuides
        && previous.x === nextGuides.x && previous.y === nextGuides.y) return previous;
      return nextGuides;
    });
    onTransform?.(drag.elementId, transform);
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
    if (!interactionEnabled || !frame || !canvas || !onTransform || element.locked || dragRef.current || warpDragRef.current) return;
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
    const snapBounds = boundsFromPoints(frameCorners(frame));
    const snapTargets = Object.entries(frames)
      .filter(([id]) => id !== element.id)
      .map(([, otherFrame]) => boundsFromPoints(frameCorners(otherFrame)));
    dragRef.current = {
      pointerId: event.pointerId,
      elementId: element.id,
      handle,
      frame,
      snapBounds,
      snapTargets,
      transform: element.transform,
      pointerStart: pointInCanvas(event, rect),
      finish: onTransformEnd,
    };
    onTransformStart?.(element.id, handle ? gestureOf(handle) : 'move');
  };

  const startHandleDrag = (
    event: ReactPointerEvent<SVGGElement>,
    element: DocumentElement,
  ) => {
    const frame = frames[element.id];
    if (!frame) return;
    const point = canvasPoint(event);
    let nearest: { handle: Handle; distance: number } | null = null;
    for (const handle of TRANSFORM_HANDLES) {
      if (!handleFits(frame, handle, unitsPerPixel)) continue;
      const position = handlePosition(frame, handle, unitsPerPixel);
      const distance = Math.hypot(position[0] - point[0], position[1] - point[1]);
      if (!nearest || distance < nearest.distance) nearest = { handle, distance };
    }
    if (!nearest) return;
    const corners = frameCorners(frame);
    const centreX = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
    const centreY = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
    const centreDistance = Math.hypot(centreX - point[0], centreY - point[1]);
    // Overlapping touch targets choose the nearest handle; a touch in the middle of a small layer
    // is closer to the layer centre than any handle, so it moves the layer instead.
    const grabBody = hits(frame, point) && centreDistance < nearest.distance;
    beginDrag(event, element, grabBody ? null : nearest.handle);
  };

  const beginWarpDrag = (
    event: ReactPointerEvent<SVGGElement>,
    element: DocumentElement,
    handle: WarpHandle,
  ) => {
    const frame = frames[element.id];
    const canvas = canvasRef.current;
    if (
      !interactionEnabled || !frame || !frame.warpSpace || !canvas || !onWarp
      || element.type !== 'text' || element.locked || dragRef.current || warpDragRef.current
    ) return;
    const grab = canvasPointToWarp(frame, canvasPoint(event));
    if (!grab) return;
    event.stopPropagation();
    canvas.setPointerCapture(event.pointerId);
    warpDragRef.current = {
      pointerId: event.pointerId,
      elementId: element.id,
      handle,
      frame,
      warp: element.warp,
      grabOffset: [grab[0] - handle.at[0], grab[1] - handle.at[1]],
      lastTarget: [handle.at[0], handle.at[1]],
      finish: onWarpEnd,
    };
    onWarpStart?.(element.id, handle.label);
  };

  const continueDrag = (event: ReactPointerEvent<SVGElement | HTMLCanvasElement>) => {
    const warpDrag = warpDragRef.current;
    if (warpDrag) {
      if (warpDrag.pointerId !== event.pointerId) return;
      const pointer = canvasPointToWarp(warpDrag.frame, canvasPoint(event));
      if (!pointer) return;
      const target: Point = [
        pointer[0] - warpDrag.grabOffset[0],
        pointer[1] - warpDrag.grabOffset[1],
      ];
      if (
        Math.abs(target[0] - warpDrag.lastTarget[0]) < 1e-9 &&
        Math.abs(target[1] - warpDrag.lastTarget[1]) < 1e-9
      ) return;
      warpDrag.lastTarget = target;
      onWarp?.(warpDrag.elementId, moveWarpHandle(warpDrag.warp, warpDrag.handle, target));
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // A command of a native host can end the drag at any time and has to see the latest position.
    // Every move goes to such a host at once; it draws at most once per frame anyway.
    if (nativeHost) {
      applyDrag(drag, { shiftKey: event.shiftKey, altKey: event.altKey, pointer: canvasPoint(event) });
      return;
    }
    // Read the pointer once per event, but hand the renderer only the latest position at most
    // once per animation frame. High-rate mice and pens would otherwise run Immer, React and the
    // effect stack several times between two paints; the intermediate positions are never shown.
    pendingMoveRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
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
      applyDrag(current, { ...pending, pointer: pointInCanvas(pending, rect) });
    });
  };

  const endDrag = (
    event: ReactPointerEvent<SVGElement | HTMLCanvasElement>,
    applyPending: boolean,
  ) => {
    const warpDrag = warpDragRef.current;
    if (warpDrag && warpDrag.pointerId === event.pointerId) {
      warpDragRef.current = null;
      warpDrag.finish?.();
      return;
    }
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
      applyDrag(drag, { ...pending, pointer: pointInCanvas(pending, rect) });
    }
    setGuides(null);
    drag.finish?.();
  };

  const corners = selectedFrame ? frameCorners(selectedFrame) : null;
  const outline = corners?.map((point) => `${round(point[0])},${round(point[1])}`).join(' ');
  // Handle glyphs are turned to sit square on the box, so a rotated element gets handles that look
  // fixed to it rather than to the canvas.
  const boxAngle = corners
    ? (Math.atan2(corners[1][1] - corners[0][1], corners[1][0] - corners[0][0]) * 180) / Math.PI
    : 0;
  const warpHandleItems = warpEditing && interactive && onWarp
    && selectedElement?.type === 'text' && selectedFrame?.warpSpace && !selectedElement.locked
    ? warpHandles(selectedElement.warp).map((handle) => ({
      handle,
      position: warpHandlePoint(selectedFrame, handle.at),
    }))
    : [];
  // Dense meshes on a phone can put handles only a few CSS pixels apart. Shrink the hit squares
  // below 24 px so neighbours never overlap and every handle keeps a point of its own; zooming
  // the artboard grows them back to the comfortable size.
  const warpHitCss = warpHandleItems.length > 1
    ? Math.min(HANDLE_HIT_SIZE, Math.max(1.5, nearestPointGap(warpHandleItems.map((item) => item.position), unitsPerPixel) * 0.85))
    : HANDLE_HIT_SIZE;
  const showWarpEditButton = Boolean(
    canEditWarp && onToggleWarpEditing && selectedFrame && selectedElement?.type === 'text'
    && (warpEditing || !inspectorOpen),
  );
  const warpButtonStyle = showWarpEditButton && selectedFrame
    ? warpEditButtonStyle(selectedFrame, document.canvas.width, document.canvas.height, zoom)
    : undefined;

  return (
    <div
      className="artboard render-artboard"
      style={{ aspectRatio: `${document.canvas.width} / ${document.canvas.height}` }}
      data-renderer={backend}
    >
      <canvas
        ref={canvasRef}
        id="design-canvas"
        tabIndex={0}
        role="application"
        aria-roledescription="design canvas"
        aria-label={canvasLabel(document, selectedElement)}
        aria-describedby="canvas-keyboard-help"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !selectedElement || selectedElement.type !== 'text') return;
          event.preventDefault();
          onEditText?.(selectedElement.id);
        }}
        onDoubleClick={(event) => {
          const point = canvasPoint(event);
          const target = [...document.elements].reverse().find((element) => {
            const frame = frames[element.id];
            return element.visible && frame !== undefined && hits(frame, point);
          });
          if (!target) return;
          onSelect(target.id);
          if (target.type === 'text' && !target.locked) onEditText?.(target.id);
        }}
        onPointerDown={(event) => {
          // A gesture in flight owns the canvas. Capture only redirects the pointer that opened
          // it, so a second finger still lands here -- and reselecting would unmount the handle
          // holding that capture out from under the drag.
          if (!interactionEnabled || dragRef.current || warpDragRef.current) return;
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
        {guides?.x !== null && guides?.x !== undefined && (
          <line
            className="snap-guide"
            x1={guides.x}
            y1={0}
            x2={guides.x}
            y2={document.canvas.height}
          />
        )}
        {guides?.y !== null && guides?.y !== undefined && (
          <line
            className="snap-guide"
            x1={0}
            y1={guides.y}
            x2={document.canvas.width}
            y2={guides.y}
          />
        )}
        {interactive && selectedElement && selectedFrame && (
          <g className="selection-handles">
            {TRANSFORM_HANDLES
              .filter((handle) => (warpEditing ? handle.kind === 'rotate' : true)
                && handleFits(selectedFrame, handle, unitsPerPixel))
              .map((handle) => (
                <HandleGlyph
                  key={handle.id}
                  handle={handle}
                  frame={selectedFrame}
                  unitsPerPixel={unitsPerPixel}
                  boxAngle={boxAngle}
                  hitSize={coarsePointer ? COARSE_HANDLE_HIT_SIZE : HANDLE_HIT_SIZE}
                  onGrab={(event) => startHandleDrag(event, selectedElement)}
                />
              ))}
          </g>
        )}
        {warpHandleItems.length > 0 && selectedElement?.type === 'text' && selectedFrame && (
          <g className="warp-handles">
            {warpHandleItems.map(({ handle, position }) => (
              <WarpHandleGlyph
                key={handle.id}
                handle={handle}
                frame={selectedFrame}
                position={position}
                hitSize={warpHitCss * unitsPerPixel}
                glyphSize={(handle.kind === 'path-control' ? 9 : 12) * unitsPerPixel}
                boxAngle={boxAngle}
                onGrab={(event) => beginWarpDrag(event, selectedElement, handle)}
              />
            ))}
          </g>
        )}
      </svg>
      {warpButtonStyle && onToggleWarpEditing && (
        <button
          type="button"
          className={`warp-edit-button orb orb-xs ${warpEditing ? 'orb-sun active' : 'orb-aqua'}`}
          style={warpButtonStyle}
          title={warpEditing ? 'Finish editing warp' : 'Edit warp handles'}
          onClick={onToggleWarpEditing}
        >
          {warpEditing ? 'Done' : 'Edit warp'}
        </button>
      )}
      <span className="renderer-badge">{backend === 'webgl2' ? 'WEBGL2' : '2D FALLBACK'}</span>
      {fontWarning && <span className="font-warning" role="status">{fontWarning}</span>}
      {error && <span className="render-error" role="alert">{error}</span>}
      {document.elements.length === 0 && (
        <div className="empty-canvas">
          <span className="empty-canvas-label">Nothing on the canvas yet</span>
          {onAddText && (
            <button className="orb orb-xs orb-lime" type="button" onClick={onAddText}>Add Text</button>
          )}
        </div>
      )}
      <span id="canvas-keyboard-help" className="sr-only">{keyboardHelp}</span>
    </div>
  );
}

function previewFontWarning(missingFonts: readonly string[]): string {
  const single = missingFonts.length === 1;
  const fallback = single ? 'a fallback font' : 'fallback fonts';
  const alternative = single ? 'another font' : 'different fonts';
  return `${joinFontNames(missingFonts)} could not load. Using ${fallback}. Reload or choose ${alternative} before exporting.`;
}

interface HandleGlyphProps {
  handle: Handle;
  frame: ElementFrame;
  unitsPerPixel: number;
  boxAngle: number;
  hitSize: number;
  onGrab: (event: ReactPointerEvent<SVGGElement>) => void;
}

/**
 * One handle: a stalk out to it where it stands off the box, a glyph, and a square that catches
 * the pointer. Sizes are converted from CSS pixels here so the widget stays the same size on
 * screen whatever the document's dimensions and the zoom happen to be.
 */
function HandleGlyph({ handle, frame, unitsPerPixel, boxAngle, hitSize, onGrab }: HandleGlyphProps) {
  const position = handlePosition(frame, handle, unitsPerPixel);
  const anchoredAt = framePoint(frame, handle.at);
  const hit = hitSize * unitsPerPixel;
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

interface WarpHandleGlyphProps {
  handle: WarpHandle;
  frame: ElementFrame;
  position: Point;
  hitSize: number;
  glyphSize: number;
  boxAngle: number;
  onGrab: (event: ReactPointerEvent<SVGGElement>) => void;
}

function WarpHandleGlyph({
  handle,
  frame,
  position,
  hitSize,
  glyphSize,
  boxAngle,
  onGrab,
}: WarpHandleGlyphProps) {
  const anchor = handle.anchor ? warpHandlePoint(frame, handle.anchor) : null;
  const hit = hitSize;
  const size = Math.min(glyphSize, hitSize * 0.62);
  return (
    <>
      {anchor && (
        <line
          className="handle-stalk warp-handle-stalk"
          x1={anchor[0]}
          y1={anchor[1]}
          x2={position[0]}
          y2={position[1]}
        />
      )}
      <g
        className={`warp-handle warp-handle-${handle.kind}`}
        data-warp-handle={handle.id}
        transform={`translate(${position[0]} ${position[1]}) rotate(${boxAngle})`}
        style={{ cursor: 'move' }}
        onPointerDown={onGrab}
      >
        <title>{handle.label}</title>
        <rect className="handle-hit" x={-hit / 2} y={-hit / 2} width={hit} height={hit} />
        {handle.kind === 'path-control' ? (
          <circle className="warp-handle-glyph" r={size / 2} />
        ) : (
          <rect
            className="warp-handle-glyph"
            x={-size / 2}
            y={-size / 2}
            width={size}
            height={size}
            rx={size * 0.18}
            transform="rotate(45)"
          />
        )}
      </g>
    </>
  );
}

function nearestPointGap(points: Point[], unitsPerPixel: number): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (let first = 0; first < points.length; first += 1) {
    for (let second = first + 1; second < points.length; second += 1) {
      const gap = Math.hypot(points[first]![0] - points[second]![0], points[first]![1] - points[second]![1]) / unitsPerPixel;
      if (gap < minimum) minimum = gap;
    }
  }
  return Number.isFinite(minimum) ? minimum : HANDLE_HIT_SIZE;
}

function warpEditButtonStyle(
  frame: ElementFrame,
  width: number,
  height: number,
  zoom: number,
): CSSProperties {
  const corners = frameCorners(frame);
  const minX = Math.min(...corners.map((corner) => corner[0]));
  const minY = Math.min(...corners.map((corner) => corner[1]));
  // Sit above the box's top-left corner so the top-centre rotate handle and the yellow corners
  // stay clear. Near the top edge, drop it below the box instead. The artboard is scaled by the
  // zoom, so scale the button back by the inverse to keep one screen size and hit target.
  const left = Math.min(78, Math.max(4, (minX / width) * 100));
  const top = Math.min(96, Math.max(4, (minY / height) * 100));
  const shift = top < 16 ? 'translate(0, 10px)' : 'translate(0, calc(-100% - 12px))';
  return {
    left: `${left}%`,
    top: `${top}%`,
    transformOrigin: 'top left',
    transform: `scale(${1 / Math.max(zoom, 0.01)}) ${shift}`,
  };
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
function canvasLabel(document: WordWarpDocument, selectedElement: DocumentElement | undefined): string {
  const count = document.elements.length;
  const layers = `${count} ${count === 1 ? 'layer' : 'layers'}`;
  const selection = selectedElement ? ` Selected: ${selectedElement.name}.` : '';
  return `Design canvas, ${document.canvas.width} by ${document.canvas.height} pixels, ${layers}.${selection}`;
}

function hits(frame: ElementFrame, point: Point): boolean {
  const inverse = invertMatrix(frame.matrix);
  if (!inverse) return false;
  return containsPoint(frame.local, applyMatrix(inverse, point));
}
