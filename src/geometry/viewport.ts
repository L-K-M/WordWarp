export interface ViewportPan {
  x: number;
  y: number;
}

/** Zoom bounds shared by the toolbar, wheel zoom and touch pinch. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

/** How much of the artboard must stay inside the viewport, in CSS pixels. */
const PAN_MARGIN = 48;

/** Wheel pixels to a zoom factor; one 100 px mouse notch is about 1.22x. */
export const WHEEL_ZOOM_RATE = 0.002;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Keep at least a sliver of the artboard inside the viewport.
 *
 * The artboard is centred at `pan = 0`; pinching or panning may carry it off, but never so far
 * that there is nothing left to grab and drag back. Both axes are independent.
 */
export function clampPan(
  pan: ViewportPan,
  zoom: number,
  baseWidth: number,
  baseHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): ViewportPan {
  if (!Number.isFinite(pan.x) || !Number.isFinite(pan.y)) return { x: 0, y: 0 };
  const z = clampZoom(zoom);
  const width = Math.max(1, Number.isFinite(baseWidth) ? baseWidth : 0) * z;
  const height = Math.max(1, Number.isFinite(baseHeight) ? baseHeight : 0) * z;
  if (viewportWidth <= 0 || viewportHeight <= 0) return { x: pan.x, y: pan.y };
  const limitX = axisLimit(width, viewportWidth);
  const limitY = axisLimit(height, viewportHeight);
  return {
    x: Math.min(limitX, Math.max(-limitX, pan.x)),
    y: Math.min(limitY, Math.max(-limitY, pan.y)),
  };
}

function axisLimit(artboard: number, viewport: number): number {
  const visible = Math.min(PAN_MARGIN, artboard);
  return Math.max(0, viewport / 2 - visible + artboard / 2);
}

/**
 * The pan that changes zoom while keeping the point under `anchor` fixed.
 *
 * `anchor` is measured from the centre of the viewport in CSS pixels, the same origin as `pan`.
 * The document point under the anchor before the zoom is `(anchor - pan) / zoom`; it stays there
 * when the new pan is `anchor - point * nextZoom`.
 */
export function zoomAroundPoint(
  pan: ViewportPan,
  zoom: number,
  nextZoom: number,
  anchorX: number,
  anchorY: number,
): ViewportPan {
  if (!Number.isFinite(zoom) || zoom <= 0) return { x: pan.x, y: pan.y };
  const next = clampZoom(nextZoom);
  const docX = (anchorX - pan.x) / zoom;
  const docY = (anchorY - pan.y) / zoom;
  return {
    x: anchorX - docX * next,
    y: anchorY - docY * next,
  };
}

/** Normalise wheel deltas reported in lines or pages to CSS pixels. */
export function wheelPixels(delta: number, deltaMode: number, pageSize = 800): number {
  if (!Number.isFinite(delta)) return 0;
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * pageSize;
  return delta;
}

/** Wheel zoom multiplier for a vertical wheel delta. */
export function wheelZoomFactor(deltaY: number, deltaMode: number, pageSize = 800): number {
  return Math.exp(-wheelPixels(deltaY, deltaMode, pageSize) * WHEEL_ZOOM_RATE);
}
