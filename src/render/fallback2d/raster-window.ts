import { intersectBounds, type Bounds } from '../../geometry/bounds';

export interface RasterWindowLimits {
  side: number;
  area: number;
}

export interface RasterWindowInput {
  /** Source size in logical units. */
  width: number;
  height: number;
  /** Source pixels per logical unit in each axis. */
  scaleX: number;
  scaleY: number;
  /** The visible output plus effect reach, mapped into source-local logical units. */
  visible: Bounds;
  limits: RasterWindowLimits;
}

export interface RasterWindow {
  /** Integral pixel offset into the uncropped source. */
  offsetX: number;
  offsetY: number;
  /** Integral pixel size of the window to allocate. */
  width: number;
  height: number;
  fullWidth: number;
  fullHeight: number;
  clipped: boolean;
}

/**
 * Choose how much of a text source raster an unwarped element has to allocate.
 *
 * Everything is measured in source-local units until the final conversion, so the returned offsets
 * are exact pixels in the same lattice the uncropped raster would have used. Within the canvas
 * limits the answer is always the whole raster. Above them the visible slice is snapped outward to
 * whole pixels, with up to one spare pixel on each side while that stays inside the limits.
 */
export function rasterWindow(input: RasterWindowInput): RasterWindow {
  const fullWidth = Math.max(1, Math.ceil(input.width * input.scaleX));
  const fullHeight = Math.max(1, Math.ceil(input.height * input.scaleY));
  const full: RasterWindow = {
    offsetX: 0,
    offsetY: 0,
    width: fullWidth,
    height: fullHeight,
    fullWidth,
    fullHeight,
    clipped: false,
  };
  if (fullWidth <= input.limits.side
    && fullHeight <= input.limits.side
    && fullWidth * fullHeight <= input.limits.area) {
    return full;
  }

  const source: Bounds = { x: 0, y: 0, width: input.width, height: input.height };
  const visible = intersectBounds(source, input.visible);
  if (!visible) {
    // The inflated visible box does not touch the source at all, so no glyph pixel can contribute.
    // Keep one pixel rather than allocating the oversized source or producing a zero-sized canvas.
    return { ...full, width: 1, height: 1, clipped: true };
  }

  const coverLeft = Math.max(0, Math.floor(visible.x * input.scaleX));
  const coverTop = Math.max(0, Math.floor(visible.y * input.scaleY));
  const coverRight = Math.min(fullWidth, Math.ceil((visible.x + visible.width) * input.scaleX));
  const coverBottom = Math.min(fullHeight, Math.ceil((visible.y + visible.height) * input.scaleY));

  if (coverRight <= coverLeft || coverBottom <= coverTop) {
    return { ...full, width: 1, height: 1, clipped: true };
  }

  const paddedLeft = Math.max(0, coverLeft - 1);
  const paddedTop = Math.max(0, coverTop - 1);
  const paddedRight = Math.min(fullWidth, coverRight + 1);
  const paddedBottom = Math.min(fullHeight, coverBottom + 1);
  const paddedWidth = paddedRight - paddedLeft;
  const paddedHeight = paddedBottom - paddedTop;

  let left = paddedLeft;
  let top = paddedTop;
  let right = paddedRight;
  let bottom = paddedBottom;
  if (paddedWidth > input.limits.side
    || paddedHeight > input.limits.side
    || paddedWidth * paddedHeight > input.limits.area) {
    // The spare edge pixels are only insurance against raster rounding. If they cross either
    // limit, fall back to the tightest whole-pixel window that still covers the visible slice.
    left = coverLeft;
    top = coverTop;
    right = coverRight;
    bottom = coverBottom;
  }

  // A visible slice larger than the backing-store limit cannot satisfy both constraints. Prefer a
  // bounded canvas in that degenerate case; normal previews and exports are already smaller than
  // the limit, so the tight window above is what their coverings use.
  if (right - left > input.limits.side) {
    const width = Math.min(input.limits.side, fullWidth);
    left = Math.min(coverLeft, fullWidth - width);
    right = left + width;
  }
  if (bottom - top > input.limits.side) {
    const height = Math.min(input.limits.side, fullHeight);
    top = Math.min(coverTop, fullHeight - height);
    bottom = top + height;
  }

  if ((right - left) * (bottom - top) > input.limits.area) {
    // A visible slice this close to the area limit has no whole-pixel covering window inside it.
    // Keep the allocation bounded rather than recreating the oversized canvas it was meant to avoid.
    const shrink = Math.sqrt(input.limits.area / ((right - left) * (bottom - top)));
    const width = Math.max(1, Math.floor((right - left) * shrink));
    const height = Math.max(1, Math.floor((bottom - top) * shrink));
    right = left + width;
    bottom = top + height;
  }

  return {
    offsetX: left,
    offsetY: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
    fullWidth,
    fullHeight,
    clipped: left !== 0 || top !== 0 || right !== fullWidth || bottom !== fullHeight,
  };
}
