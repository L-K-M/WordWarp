import { unionBounds, type Bounds } from '../geometry/bounds';
import type { TextElement } from '../model/types';

export type TextContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface LaidOutLine {
  text: string;
  x: number;
  baseline: number;
  width: number;
}

export interface LaidOutText {
  lines: LaidOutLine[];
  /** The legacy advance/em box, kept unchanged for warps, paints and transform pivots. */
  bounds: Bounds;
  /**
   * `bounds` unioned with the glyphs' measured ink plus an antialias margin. Used where pixels
   * would otherwise be cut: source raster size, effect reach, export area and selection box.
   */
  inkBounds: Bounds;
  font: string;
  direction: CanvasDirection;
  letterSpacing: string;
  wordSpacing: string;
}

/**
 * A pixel of room around the measured ink on every side.
 *
 * Text is rasterised into a surface sized to cover the ink, and anti-aliased glyph edges can
 * spill a fraction of a pixel past the geometric outline `measureText` reports. One canvas unit
 * at 1x is one pixel of margin; higher export scales get proportionally more.
 */
const INK_MARGIN = 1;

interface LineInk {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function layoutText(context: TextContext, element: TextElement): LaidOutText {
  const text = applyTextTransform(element.text.replace(/\r\n?/g, '\n'), element.layout.transform);
  const lines = text.split('\n');
  const font = fontShorthand(element);
  const letterSpacingPx = element.layout.letterSpacing * element.layout.size;
  const letterSpacing = `${letterSpacingPx}px`;
  const wordSpacing = `${element.layout.wordSpacing * element.layout.size}px`;
  configureTextContext(context, font, element.layout.direction, letterSpacing, wordSpacing);

  const measured = lines.map((line) => ({ text: line, metrics: context.measureText(line) }));
  const ascent = Math.max(
    element.layout.size * 0.8,
    ...measured.map(({ metrics }) => metrics.actualBoundingBoxAscent || 0),
  );
  const descent = Math.max(
    element.layout.size * 0.2,
    ...measured.map(({ metrics }) => metrics.actualBoundingBoxDescent || 0),
  );
  const lineAdvance = element.layout.size * element.layout.lineHeight;

  const rawLines = measured.map(({ text: line, metrics }, index) => {
    const width = metrics.width;
    const x = element.layout.align === 'center' ? -width / 2 : element.layout.align === 'right' ? -width : 0;
    return {
      text: line,
      x,
      baseline: index * lineAdvance,
      width,
      ink: lineInk(metrics, line, element.layout.size, letterSpacingPx),
    };
  });

  // This is the historical box and must stay byte-for-byte equivalent: warps, gradient and ramp
  // spans, rotation and scale pivots, and saved geometry all derive from it. Changing it would
  // move and reshape every existing document. `inkBounds` below is the additive box for pixels.
  const left = Math.min(0, ...rawLines.map((line) => line.x));
  const right = Math.max(0, ...rawLines.map((line) => line.x + line.width));
  const top = -ascent;
  const bottom = (Math.max(1, lines.length) - 1) * lineAdvance + descent;
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const bounds = { x: left, y: top, width, height };

  const inkLeft = Math.min(...rawLines.map((line) => line.x + line.ink.left));
  const inkRight = Math.max(...rawLines.map((line) => line.x + line.ink.right));
  const inkTop = Math.min(...rawLines.map((line) => line.baseline + line.ink.top));
  const inkBottom = Math.max(...rawLines.map((line) => line.baseline + line.ink.bottom));
  const measuredInk = {
    x: inkLeft - INK_MARGIN,
    y: inkTop - INK_MARGIN,
    width: Math.max(1, inkRight - inkLeft) + INK_MARGIN * 2,
    height: Math.max(1, inkBottom - inkTop) + INK_MARGIN * 2,
  };

  return {
    lines: rawLines.map(({ text: line, x: lineX, baseline, width: lineWidth }) => ({
      text: line,
      x: lineX,
      baseline,
      width: lineWidth,
    })),
    bounds,
    inkBounds: unionBounds(bounds, measuredInk) ?? bounds,
    font,
    direction: element.layout.direction,
    letterSpacing,
    wordSpacing,
  };
}

function lineInk(
  metrics: TextMetrics,
  text: string,
  size: number,
  letterSpacingPx: number,
): LineInk {
  const width = finiteOr(metrics.width, 0);
  const measuredLeft = finiteOr(metrics.actualBoundingBoxLeft, 0);
  const measuredRight = finiteOr(metrics.actualBoundingBoxRight, width);
  // WebKit reports only the advance box here (left 0 and right == width); Chromium and Firefox
  // report the true glyph extent. A genuine extent that happens to equal the advance gives the
  // same answer either way, so treating that as the fallback is harmless.
  const hasHorizontalInk = measuredLeft !== 0 || measuredRight !== width;
  let left: number;
  let right: number;
  if (hasHorizontalInk) {
    left = -measuredLeft;
    right = measuredRight;
  } else {
    left = 0;
    // Trailing letter spacing sits in the advance width after the last glyph; negative spacing
    // otherwise hides the overhang, and positive spacing is blank space, never ink.
    right = width + (text.length > 0 ? Math.max(0, -letterSpacingPx) : 0);
  }

  const rawAscent = finiteOr(metrics.actualBoundingBoxAscent, 0);
  const rawDescent = finiteOr(metrics.actualBoundingBoxDescent, 0);
  const hasVerticalInk = rawAscent > 0 || rawDescent > 0;
  const ascent = hasVerticalInk ? rawAscent : size * 0.8;
  const descent = hasVerticalInk ? rawDescent : size * 0.2;
  return { left, right, top: -ascent, bottom: descent };
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function configureTextContext(
  context: TextContext,
  font: string,
  direction: CanvasDirection,
  letterSpacing: string,
  wordSpacing: string,
): void {
  context.font = font;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.direction = direction;
  context.fontKerning = 'normal';
  context.letterSpacing = letterSpacing;
  context.wordSpacing = wordSpacing;
}

function fontShorthand(element: TextElement): string {
  const style = element.font.italic ? 'italic' : 'normal';
  const family = element.font.family.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `${style} ${element.font.weight} ${element.layout.size}px "${family}"`;
}

export function applyTextTransform(text: string, transform: TextElement['layout']['transform']): string {
  if (transform === 'upper') return text.toUpperCase();
  if (transform === 'lower') return text.toLowerCase();
  if (transform === 'title') {
    return text.replace(/(?<![\p{L}\p{N}])\p{L}/gu, (character) => character.toUpperCase());
  }
  return text;
}
