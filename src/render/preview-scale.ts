/**
 * Largest device-pixel ratio the preview renders at.
 *
 * A preview is a screen surface, not an export. Rendering at 3x on a phone triples the effect
 * kernels for detail the eye cannot resolve at arm's length; capping at 2 keeps text sharp on
 * common retina displays without making drags lag.
 */
const MAX_PREVIEW_DPR = 2;

/**
 * Highest preview magnification, as a factor of the document's logical size.
 *
 * Zooming the artboard to 400% should redraw crisply rather than stretch a small bitmap, but past
 * 2x the extra pixels are far smaller than anything on the displayed artboard.
 */
const MAX_PREVIEW_SCALE = 2;

/**
 * Upper bound on preview backing-store pixels.
 *
 * Preview dimensions come from the document, which the schema permits up to 8192 per side. The
 * displayed artboard may be only a few hundred CSS pixels wide, yet a large document would still
 * ask for hundreds of millions of pixels without this cap. Four million covers a 2x retina
 * rendering of the default 1200x630 canvas with room to spare.
 */
const MAX_PREVIEW_PIXELS = 4_000_000;

/**
 * Device pixels per document unit for the live preview.
 *
 * The preview is displayed in `cssWidth` CSS pixels and scaled by `zoom`; at `dpr` device pixels
 * per CSS pixel the visible surface needs `cssWidth * zoom * dpr` device pixels across. Rendering
 * fewer blurs the artwork; rendering the full document width when it is shown small wastes most
 * of the effect work on pixels no display can show.
 */
export function previewRasterScale(
  cssWidth: number,
  zoom: number,
  dpr: number,
  documentWidth: number,
  documentHeight: number,
): number {
  const width = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : documentWidth;
  const viewZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const pixelRatio = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, MAX_PREVIEW_DPR) : 1;
  const logicalWidth = Number.isFinite(documentWidth) && documentWidth > 0 ? documentWidth : 1;
  const logicalHeight = Number.isFinite(documentHeight) && documentHeight > 0 ? documentHeight : 1;
  const displayed = (width * viewZoom * pixelRatio) / logicalWidth;
  const areaLimit = Math.sqrt(MAX_PREVIEW_PIXELS / (logicalWidth * logicalHeight));
  const scale = Math.min(displayed, MAX_PREVIEW_SCALE, areaLimit);
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  // Keep the scale unrounded for normal documents, where subpixel heights and widths preserve
  // screen detail. Only when render's whole-pixel rounding would push the backing store over the
  // pixel cap, floor the dimensions and return the scale that produces them.
  const roundedWidth = Math.max(1, Math.round(logicalWidth * scale));
  const roundedHeight = Math.max(1, Math.round(logicalHeight * scale));
  if (roundedWidth * roundedHeight <= MAX_PREVIEW_PIXELS) return scale;
  const pixelWidth = Math.max(1, Math.floor(logicalWidth * scale));
  const pixelHeight = Math.max(1, Math.floor(logicalHeight * scale));
  return Math.min(pixelWidth / logicalWidth, pixelHeight / logicalHeight);
}
