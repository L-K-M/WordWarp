import { elementMatrix, invertMatrix, transformBounds, type Matrix } from '../../geometry/matrix';
import { layoutText, type LaidOutText, type TextContext } from '../../text/layout';
import type {
  BlendMode, Effect, Element, FillEffect, PathData, ShapeElement, TextElement, WordWarpDocument,
} from '../../model/types';
import { expandBounds, intersectBounds, roundOutBounds, unionBounds, type Bounds } from '../../geometry/bounds';
import type { RenderResult, RenderViewport } from '../contracts';
import { PIXELATE_DEFAULT_SIZE, renderEffectStack, textureOverlayReach } from '../effects/cpu-effects';
import { alphaChannel } from '../effects/fields';
import { shapeOutline } from '../../geometry/stamps';
import { CANVAS_AREA_LIMIT, CANVAS_SIDE_LIMIT, createCanvasSurface, get2dContext, type CanvasSurface } from '../surface';
import { createPaintStyle } from './paint';
import { rasterWindow } from './raster-window';
import { drawWarpedSurface, getWarpedInkBounds, isIdentityWarp } from './warp';

export interface Render2dOptions {
  scale?: number;
  viewport?: RenderViewport;
  effectViewport?: RenderViewport;
}

export function renderDocument2d(
  context: TextContext,
  document: WordWarpDocument,
  options: Render2dOptions = {},
): RenderResult {
  const scale = options.scale ?? 1;
  const viewport = options.viewport ?? {
    x: 0,
    y: 0,
    width: document.canvas.width,
    height: document.canvas.height,
  };
  const effectViewport = options.effectViewport ?? viewport;
  const canvas = context.canvas;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, -viewport.x * scale, -viewport.y * scale);
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';

  if (document.canvas.background) {
    context.fillStyle = createPaintStyle(context, document.canvas.background, {
      x: 0,
      y: 0,
      width: document.canvas.width,
      height: document.canvas.height,
    });
    context.fillRect(0, 0, document.canvas.width, document.canvas.height);
  }

  const result: RenderResult = { elementFrames: new Map(), diagnostics: [] };
  for (const element of document.elements) {
    if (!element.visible || element.opacity <= 0) continue;
    if (element.type === 'text') {
      drawTextElement(context, element, result, scale, viewport, effectViewport, document.globalLight);
      continue;
    }
    if (element.type === 'shape') {
      drawShapeElement(context, element, result, scale, viewport, effectViewport, document.globalLight);
      continue;
    }
    result.diagnostics.push({
      elementId: element.id,
      severity: 'warning',
      message: `${element.type} rendering is not available in the text-core renderer`,
    });
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
  return result;
}

export function measureTextElement(context: TextContext, element: TextElement): Bounds {
  const layout = layoutText(context, element);
  const warpedBounds = getWarpedInkBounds(layout.bounds, layout.inkBounds, element.warp);
  return transformBounds(warpedBounds, elementMatrix(element.transform, layout.bounds));
}

function drawTextElement(
  context: TextContext,
  element: TextElement,
  result: RenderResult,
  scale: number,
  viewport: RenderViewport,
  effectViewport: RenderViewport,
  globalLight: { angle: number; altitude: number },
): void {
  const layout = layoutText(context, element);
  const matrix = elementMatrix(element.transform, layout.bounds);
  const warpedBounds = getWarpedInkBounds(layout.bounds, layout.inkBounds, element.warp);
  const transformedBounds = transformBounds(warpedBounds, matrix);
  const reach = effectStackReach(transformedBounds, element.effects, effectViewport);
  const readReach = effectStackReadReach(transformedBounds, element.effects, effectViewport);
  const fullRenderBounds = roundOutBounds(expandBounds(transformedBounds, reach));
  const renderBounds = effectFaceBounds(transformedBounds, fullRenderBounds, viewport, readReach);
  result.elementFrames.set(element.id, { local: warpedBounds, matrix, warpSpace: layout.bounds });
  if (!renderBounds) return;
  // The glyph source must be rasterised at the export scale. Rendering it at logical size and
  // letting the scaled destination context enlarge it turns every high-resolution export into an
  // upscaled 1x bitmap, which is exactly the artefact supersampling is supposed to avoid.
  //
  // The element's own magnification counts for the same reason: a word scaled up by dragging a
  // handle is enlarged by the matrix below, and rasterising it at logical size would hand that
  // matrix a bitmap with too few pixels in it. `sourceRasterScale` floors the result at 1, so an
  // element scaled *down* still rasterises at logical size rather than losing detail early.
  //
  // The surface covers `inkBounds` (the legacy box unioned with measured glyph overhang) while
  // keeping the legacy box's exact pixel grid. Old documents whose ink already fits in their
  // box get the same bitmap and the same pixels; a glyph cut before simply gains the extra ink
  // on integer-offset pixels beside it.
  const sourceScale = sourceRasterScale(layout.inkBounds, scale * matrixMagnification(matrix));
  const legacySourceWidth = Math.max(1, Math.ceil(layout.bounds.width * sourceScale));
  const legacySourceHeight = Math.max(1, Math.ceil(layout.bounds.height * sourceScale));
  const pixelScaleX = legacySourceWidth / layout.bounds.width;
  const pixelScaleY = legacySourceHeight / layout.bounds.height;
  const leftNeed = Math.max(0, layout.bounds.x - layout.inkBounds.x);
  const rightNeed = Math.max(0, layout.inkBounds.x + layout.inkBounds.width - (layout.bounds.x + layout.bounds.width));
  const topNeed = Math.max(0, layout.bounds.y - layout.inkBounds.y);
  const bottomNeed = Math.max(0, layout.inkBounds.y + layout.inkBounds.height - (layout.bounds.y + layout.bounds.height));
  const offsetX = Math.ceil(leftNeed * pixelScaleX);
  const offsetY = Math.ceil(topNeed * pixelScaleY);
  const extraRight = Math.ceil(rightNeed * pixelScaleX);
  const extraBottom = Math.ceil(bottomNeed * pixelScaleY);
  const sourceWidth = legacySourceWidth + offsetX + extraRight;
  const sourceHeight = legacySourceHeight + offsetY + extraBottom;
  const hasExtension = offsetX !== 0 || offsetY !== 0 || extraRight !== 0 || extraBottom !== 0;
  const sourceBounds: Bounds = hasExtension
    ? {
      x: layout.bounds.x - offsetX / pixelScaleX,
      y: layout.bounds.y - offsetY / pixelScaleY,
      width: sourceWidth / pixelScaleX,
      height: sourceHeight / pixelScaleY,
    }
    : layout.bounds;
  const window = isIdentityWarp(element.warp)
    ? oversizedSourceWindow(sourceBounds, pixelScaleX, pixelScaleY, matrix, renderBounds)
    : null;
  if (!window && (sourceWidth > CANVAS_SIDE_LIMIT || sourceHeight > CANVAS_SIDE_LIMIT
    || sourceWidth * sourceHeight > CANVAS_AREA_LIMIT)) {
    throw new Error('This text exceeds the canvas limit. Shorten the text or remove its warp.');
  }
  const source = createCanvasSurface(window?.pixelWidth ?? sourceWidth, window?.pixelHeight ?? sourceHeight);
  const sourceContext = get2dContext(source);
  sourceContext.setTransform(
    pixelScaleX, 0, 0, pixelScaleY,
    offsetX - layout.bounds.x * pixelScaleX - (window?.offsetX ?? 0),
    offsetY - layout.bounds.y * pixelScaleY - (window?.offsetY ?? 0),
  );
  configureLayoutContext(sourceContext, layout);
  const sources = [sourceContext];
  let legacySource = source;
  if (hasExtension && !window) {
    // Preserve the original pixel grid inside the box for both coverage and paint.
    legacySource = createCanvasSurface(legacySourceWidth, legacySourceHeight);
    const legacyContext = get2dContext(legacySource);
    legacyContext.setTransform(pixelScaleX, 0, 0, pixelScaleY, -layout.bounds.x * pixelScaleX, -layout.bounds.y * pixelScaleY);
    configureLayoutContext(legacyContext, layout);
    sources.push(legacyContext);
  }

  const faceWidth = Math.max(1, Math.ceil(renderBounds.width * scale));
  const faceHeight = Math.max(1, Math.ceil(renderBounds.height * scale));
  const face = createCanvasSurface(faceWidth, faceHeight);
  const faceContext = get2dContext(face);
  faceContext.setTransform(scale, 0, 0, scale, -renderBounds.x * scale, -renderBounds.y * scale);
  applyCanvasMatrix(faceContext, matrix);
  const coverage = paintFace(
    sources, faceContext, layout.bounds, element.effects,
    (surface) => drawLines(surface, layout),
    () => {
      if (window) {
        faceContext.drawImage(source, window.bounds.x, window.bounds.y, window.bounds.width, window.bounds.height);
      } else {
        drawWarpedSurface(faceContext, source, layout.bounds, element.warp, sourceBounds, legacySource);
      }
    },
  );
  compositeFace(context, element, face, coverage, {
    scale, viewport, effectViewport, globalLight, renderBounds, fullRenderBounds,
  });
  if (element.warp.keepUpright && element.warp.kind !== 'none') {
    result.diagnostics.push({
      elementId: element.id,
      severity: 'warning',
      message: 'Keep upright requires an outline-backed font and is unavailable for native-font raster warps',
    });
  }
  for (const message of unsupportedFontFeatures(element)) {
    result.diagnostics.push({ elementId: element.id, severity: 'warning', message });
  }
}

interface CompositeOptions {
  scale: number;
  viewport: RenderViewport;
  effectViewport: RenderViewport;
  globalLight: { angle: number; altitude: number };
  renderBounds: Bounds;
  fullRenderBounds: Bounds;
}

/** The slice of an oversized text source that is drawn: where it lies, and its pixels. */
interface SourceWindow {
  bounds: Bounds;
  pixelWidth: number;
  pixelHeight: number;
  offsetX: number;
  offsetY: number;
}

/**
 * The part of an unwarped text that has to be rasterised for the visible output, or `null` when the
 * whole source fits a canvas.
 *
 * Within the conservative canvas limits the complete source is drawn exactly as it always was, so
 * ordinary documents keep their pixels. Above them a full source fails or costs tens of millions of
 * pixels although only a small slice reaches the output.
 *
 * `renderBounds` is what the face covers, including the margin the effects read, so nothing outside
 * it can contribute. The box around the rotated or skewed rectangle keeps extra text and never drops
 * any. The slice lies on the pixel grid of the full source. A matrix without an inverse draws nothing
 * but a line and keeps the full source.
 */
function oversizedSourceWindow(
  sourceBounds: Bounds,
  scaleX: number,
  scaleY: number,
  matrix: Matrix,
  renderBounds: Bounds,
): SourceWindow | null {
  const inverse = invertMatrix(matrix);
  if (!inverse) return null;
  const visible = transformBounds(expandBounds(renderBounds, 2), inverse);
  const pixels = rasterWindow({
    width: sourceBounds.width,
    height: sourceBounds.height,
    scaleX,
    scaleY,
    visible: {
      x: visible.x - sourceBounds.x,
      y: visible.y - sourceBounds.y,
      width: visible.width,
      height: visible.height,
    },
    limits: { side: CANVAS_SIDE_LIMIT, area: CANVAS_AREA_LIMIT },
  });
  if (!pixels.clipped) return null;
  return {
    bounds: {
      x: sourceBounds.x + pixels.offsetX / scaleX,
      y: sourceBounds.y + pixels.offsetY / scaleY,
      width: pixels.width / scaleX,
      height: pixels.height / scaleY,
    },
    pixelWidth: pixels.width,
    pixelHeight: pixels.height,
    offsetX: pixels.offsetX,
    offsetY: pixels.offsetY,
  };
}

/**
 * The surface an element's effects are evaluated on.
 *
 * Clipping the face to the viewport before effects run turns the canvas border into an artificial
 * glyph edge: the distance field sees opaque pixels stopping at the border and paints a stroke or
 * bevel along the cut. Keep a margin of source coverage around the visible part of the element,
 * bounded by the element's own bounds so a huge element or a to-edge shadow does not allocate a
 * full-canvas margin. The destination canvas still clips the composite to the viewport.
 */
function effectFaceBounds(
  elementBounds: Bounds,
  fullRenderBounds: Bounds,
  viewport: RenderViewport,
  reach: number,
): Bounds | null {
  const visible = intersectBounds(fullRenderBounds, viewport);
  if (!visible) return null;
  const source = intersectBounds(elementBounds, expandBounds(visible, reach));
  if (!source) return visible;
  // Keep two pixels of empty coverage beyond the read margin so a distance field sees the
  // glyph's actual edge rather than the face boundary wherever the viewport cuts through it.
  const padded = expandBounds(source, 2);
  return roundOutBounds(unionBounds(visible, padded) ?? visible);
}

/** Clear the full bitmap without disturbing its layout or warp transform. */
function clearSurface(context: TextContext): void {
  context.save();
  context.resetTransform();
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  context.restore();
}

/**
 * Paint the visible fills and return the shape coverage needed by the effect stack.
 * Text goes through its warp for both passes. Stamps draw directly into the face.
 * Reuse the same surfaces so a translucent fill needs only the extra alpha plane.
 */
function paintFace(
  sources: TextContext[],
  face: TextContext,
  bounds: Bounds,
  effects: Effect[],
  draw: (source: TextContext) => void,
  warp?: () => void,
): Uint8Array | undefined {
  const fills = effects.filter(
    (effect): effect is FillEffect => effect.kind === 'fill' && effectContributesPixels(effect),
  );
  const needsCoverage = effects.some((effect) => effect.kind !== 'fill' && effectContributesPixels(effect));
  const fill = fills[0];
  // One opaque paint already has exactly the antialiased geometry of a single draw.
  const usePaintedAlpha = fills.length === 1 && fill?.opacity === 1 && (
    (fill.paint.kind === 'solid' && fill.paint.color[3] === 1) ||
    (fill.paint.kind === 'gradient' && fill.paint.gradient.stops.every((stop) => stop.color[3] === 1))
  );
  const readCoverage = () => alphaChannel(face.getImageData(0, 0, face.canvas.width, face.canvas.height).data);
  let coverage: Uint8Array | undefined;
  if (needsCoverage && !usePaintedAlpha) {
    for (const source of sources) {
      source.fillStyle = '#fff';
      draw(source);
    }
    warp?.();
    coverage = readCoverage();
    for (const source of sources) clearSurface(source);
    if (warp) clearSurface(face);
  }

  for (const paint of fills) {
    for (const source of sources) {
      source.globalAlpha = paint.opacity;
      source.globalCompositeOperation = mapBlendMode(paint.blendMode);
      source.fillStyle = createPaintStyle(source, paint.paint, bounds);
      draw(source);
    }
  }
  if (fills.length) warp?.();
  return needsCoverage && usePaintedAlpha ? readCoverage() : coverage;
}

function compositeFace(
  context: TextContext,
  element: Element,
  face: CanvasSurface,
  coverage: Uint8Array | undefined,
  options: CompositeOptions,
): void {
  const { scale, viewport, effectViewport, globalLight, renderBounds, fullRenderBounds } = options;
  const rendered = coverage
    ? renderEffectStack(face, coverage, element.effects, {
      scale,
      globalLight,
      originX: Math.round((renderBounds.x - fullRenderBounds.x) * scale),
      originY: Math.round((renderBounds.y - fullRenderBounds.y) * scale),
      extentWidth: effectViewport.width * scale,
      extentHeight: effectViewport.height * scale,
      layerWidth: Math.max(1, Math.ceil(fullRenderBounds.width * scale)),
      layerHeight: Math.max(1, Math.ceil(fullRenderBounds.height * scale)),
    })
    : face;

  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = element.opacity;
  context.globalCompositeOperation = mapBlendMode(element.blendMode);
  context.drawImage(
    rendered,
    (renderBounds.x - viewport.x) * scale,
    (renderBounds.y - viewport.y) * scale,
  );
  context.restore();
}

/**
 * Where an element lands on the canvas, or `null` if this renderer cannot draw it.
 *
 * Callers that size an export or measure effect reach need the same answer the draw pass will
 * produce, and they need it for every kind of element the draw pass handles. Returning `null` for
 * the rest keeps "cannot be drawn" and "occupies no space" from collapsing into the same value.
 */
export function measureElement(context: TextContext, element: Element): Bounds | null {
  if (element.type === 'text') return measureTextElement(context, element);
  if (element.type === 'shape') return measureShapeElement(element);
  return null;
}

export function shapeLocalBounds(element: ShapeElement): Bounds {
  return { x: 0, y: 0, width: element.width, height: element.height };
}

export function measureShapeElement(element: ShapeElement): Bounds {
  const localBounds = shapeLocalBounds(element);
  return transformBounds(localBounds, elementMatrix(element.transform, localBounds));
}

/**
 * A stamp, drawn straight into its face at the output scale.
 *
 * Text has to be rasterised into an intermediate surface first, because warping it means resampling
 * a bitmap. A stamp is a path, so it goes onto the face through the element matrix in one step and
 * stays resolution-independent all the way to the export scale -- there is no intermediate raster
 * to lose detail in, and no warp stage to lose it through.
 */
function drawShapeElement(
  context: TextContext,
  element: ShapeElement,
  result: RenderResult,
  scale: number,
  viewport: RenderViewport,
  effectViewport: RenderViewport,
  globalLight: { angle: number; altitude: number },
): void {
  const localBounds = shapeLocalBounds(element);
  const matrix = elementMatrix(element.transform, localBounds);
  const transformedBounds = transformBounds(localBounds, matrix);
  const reach = effectStackReach(transformedBounds, element.effects, effectViewport);
  const readReach = effectStackReadReach(transformedBounds, element.effects, effectViewport);
  const fullRenderBounds = roundOutBounds(expandBounds(transformedBounds, reach));
  const renderBounds = effectFaceBounds(transformedBounds, fullRenderBounds, viewport, readReach);
  result.elementFrames.set(element.id, { local: localBounds, matrix });
  if (!renderBounds) return;

  const face = createCanvasSurface(
    Math.max(1, Math.ceil(renderBounds.width * scale)),
    Math.max(1, Math.ceil(renderBounds.height * scale)),
  );
  const faceContext = get2dContext(face);
  faceContext.setTransform(scale, 0, 0, scale, -renderBounds.x * scale, -renderBounds.y * scale);
  applyCanvasMatrix(faceContext, matrix);
  const outline = shapeOutline(element);
  const coverage = paintFace([faceContext], faceContext, localBounds, element.effects, () => {
    tracePath(faceContext, outline);
    faceContext.fill();
  });
  compositeFace(context, element, face, coverage, {
    scale, viewport, effectViewport, globalLight, renderBounds, fullRenderBounds,
  });
}

function tracePath(context: TextContext, path: PathData): void {
  context.beginPath();
  for (const command of path.commands) {
    if (command.type === 'M') context.moveTo(command.point[0], command.point[1]);
    else if (command.type === 'L') context.lineTo(command.point[0], command.point[1]);
    else if (command.type === 'Q') {
      context.quadraticCurveTo(command.control[0], command.control[1], command.point[0], command.point[1]);
    } else if (command.type === 'C') {
      context.bezierCurveTo(
        command.control1[0], command.control1[1],
        command.control2[0], command.control2[1],
        command.point[0], command.point[1],
      );
    } else context.closePath();
  }
}

export function effectContributesPixels(effect: Effect): boolean {
  return effect.enabled && effect.opacity > 0;
}

/**
 * How far an effect can paint past the glyph, in logical pixels. This is the reach that bounds
 * output (export cropping, tiled halo, element frames).
 */
export function effectStackReach(
  faceBounds: Bounds,
  effects: Effect[],
  viewport: Pick<RenderViewport, 'width' | 'height'>,
): number {
  return stackReach(faceBounds, effects, viewport, effectReach);
}

/**
 * How far an effect needs source coverage beyond the visible area, in logical pixels. Usually the
 * same as the painted reach, except for a bevel: an inner or pillow bevel paints no pixels outside
 * the glyph, but its distance field still needs the glyph's continuation by `size` to avoid
 * finding a false edge at the face boundary.
 */
export function effectStackReadReach(
  faceBounds: Bounds,
  effects: Effect[],
  viewport: Pick<RenderViewport, 'width' | 'height'>,
): number {
  return stackReach(faceBounds, effects, viewport, effectReadReach);
}

function stackReach(
  faceBounds: Bounds,
  effects: Effect[],
  viewport: Pick<RenderViewport, 'width' | 'height'>,
  reachOf: (effect: Effect) => number,
): number {
  let reach = 2;
  let postReach = 0;
  for (const effect of effects) {
    if (!effectContributesPixels(effect)) continue;
    if (effect.kind === 'reflection') continue;
    if (effect.kind === 'post') {
      postReach += reachOf(effect);
      continue;
    }
    reach = Math.max(reach, reachOf(effect));
    if (effect.kind === 'longShadow' && effect.length === 'toEdge') {
      reach = Math.max(reach, Math.hypot(viewport.width, viewport.height));
    }
  }
  for (const effect of effects) {
    if (!effectContributesPixels(effect) || effect.kind !== 'reflection') continue;
    const reflectedHeight = effect.height * (faceBounds.height + reach * 2);
    reach = Math.max(reach, reach + Math.abs(effect.offset) + reflectedHeight + effect.blur);
  }
  return reach + postReach;
}

/**
 * Report font settings the Canvas2D text path cannot honour.
 *
 * Text is drawn with `fillText` against a CSS font shorthand, which carries family, style, weight
 * and size and nothing else. Variable-font axes need a registered FontFace, and arbitrary OpenType
 * features need a shaper -- neither is reachable from a context font string. Kerning and standard
 * ligatures are the exception: `fontKerning` is set explicitly and `liga` is on by default, so
 * leaving those enabled is honoured and only disabling them is not.
 *
 * These stay in the document model rather than being deleted, because an outline-backed text
 * pipeline would apply them. Until then, say so instead of silently ignoring them.
 */
export function unsupportedFontFeatures(element: TextElement): string[] {
  const messages: string[] = [];
  const variations = Object.keys(element.font.variations ?? {});
  if (variations.length > 0) {
    messages.push(
      `Variable font axes (${variations.join(', ')}) need an outline-backed font and are not applied`,
    );
  }
  const features = Object.entries(element.font.features ?? {});
  const unsupported = features
    .filter(([tag, enabled]) => !(enabled && (tag === 'liga' || tag === 'kern')))
    .map(([tag]) => tag);
  if (unsupported.length > 0) {
    messages.push(
      `OpenType features (${unsupported.join(', ')}) need an outline-backed font and are not applied`,
    );
  }
  return messages;
}

// A pathological element (very large bounds at a high export scale) could otherwise ask for a
// source canvas big enough to fail allocation. Back the scale off rather than throwing: a slightly
// soft glyph beats a failed export.
const MAX_SOURCE_PIXELS = 64_000_000;

export function sourceRasterScale(bounds: Bounds, scale: number): number {
  const requested = Math.max(1, scale);
  const area = Math.max(1, bounds.width * bounds.height);
  const affordable = Math.sqrt(MAX_SOURCE_PIXELS / area);
  return Math.max(1, Math.min(requested, affordable));
}

/**
 * The most a matrix stretches any direction, as a factor.
 *
 * The column norms bound the true largest singular value from below and are never more than a
 * factor of root two under it, which is the right side to err on: overstating the magnification
 * would rasterise a wildly skewed word at a resolution nothing on screen can use.
 */
export function matrixMagnification(matrix: Matrix): number {
  const [a, b, c, d] = matrix;
  const magnification = Math.max(Math.hypot(a, b), Math.hypot(c, d));
  return Number.isFinite(magnification) && magnification > 0 ? magnification : 1;
}

function configureLayoutContext(context: TextContext, layout: LaidOutText): void {
  context.font = layout.font;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.direction = layout.direction;
  context.fontKerning = 'normal';
  context.letterSpacing = layout.letterSpacing;
  context.wordSpacing = layout.wordSpacing;
}

function drawLines(context: TextContext, layout: LaidOutText): void {
  for (const line of layout.lines) context.fillText(line.text, line.x, line.baseline);
}

function applyCanvasMatrix(context: TextContext, matrix: Matrix): void {
  context.transform(...matrix);
}

function mapBlendMode(mode: BlendMode): GlobalCompositeOperation {
  const mapping: Partial<Record<BlendMode, GlobalCompositeOperation>> = {
    normal: 'source-over',
    multiply: 'multiply',
    screen: 'screen',
    overlay: 'overlay',
    darken: 'darken',
    lighten: 'lighten',
    'color-dodge': 'color-dodge',
    'color-burn': 'color-burn',
    'hard-light': 'hard-light',
    'soft-light': 'soft-light',
    difference: 'difference',
    exclusion: 'exclusion',
    hue: 'hue',
    saturation: 'saturation',
    color: 'color',
    luminosity: 'luminosity',
    'linear-dodge': 'lighter',
  };
  return mapping[mode] ?? 'source-over';
}

/**
 * How far an effect reads around the glyph, in logical pixels. Only a bevel differs from its
 * painted reach: every bevel style samples the distance field up to its `size`, including inner
 * and pillow styles that paint no pixels outside the glyph.
 */
export function effectReadReach(effect: Effect): number {
  if (!effectContributesPixels(effect)) return 0;
  if (effect.kind === 'bevel') return effect.size;
  return effectReach(effect);
}

/**
 * How far past the glyph an effect can paint, in *logical* pixels.
 *
 * Callers scale it: the preview expands the element bounds before multiplying by the render scale,
 * and the tiled exporter takes `Math.ceil(reach * scale)` as its halo. So every case here -- and
 * `aberration` and `pixelate` in particular, whose renderers multiply their own parameter by the
 * scale -- returns the unscaled value.
 */
export function effectReach(effect: Effect): number {
  if (!effectContributesPixels(effect)) return 0;
  if (effect.kind === 'stroke') return effect.width;
  if (effect.kind === 'bevel') return effect.style === 'outer' || effect.style === 'emboss' ? effect.size : 0;
  if (effect.kind === 'extrude') return effect.depth;
  if (effect.kind === 'dropShadow' || effect.kind === 'innerShadow') return effect.distance + effect.size;
  if (effect.kind === 'outerGlow' || effect.kind === 'innerGlow') return effect.size;
  if (effect.kind === 'longShadow') return effect.length === 'toEdge' ? 0 : effect.length;
  if (effect.kind === 'reflection') return effect.offset + effect.blur;
  if (effect.kind === 'satin') return effect.distance + effect.size;
  if (effect.kind === 'textureOverlay') return textureOverlayReach(effect);
  if (effect.kind === 'post' && effect.type === 'glitch') return 16;
  // A block straddles up to one block width of neighbouring pixels, so a tiled export needs that
  // much halo for every core pixel's block to be complete inside its own tile.
  //
  // The floor at 1 is what makes that hold once the scale is applied: the halo is
  // `ceil(reach * scale)` and the block is `max(1, round(size * scale))`, and for size >= 1 the
  // former is never the smaller of the two. A size allowed below 1 would break that.
  if (effect.kind === 'post' && effect.type === 'pixelate') {
    const size = effect.params.size;
    return typeof size === 'number' && Number.isFinite(size) ? Math.max(1, size) : PIXELATE_DEFAULT_SIZE;
  }
  if (effect.kind === 'post' && effect.type === 'aberration') {
    const amount = effect.params.amount;
    return typeof amount === 'number' && Number.isFinite(amount) ? Math.max(1, amount) : 3;
  }
  return 0;
}
