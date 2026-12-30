import type { Bounds } from './bounds';
import type { Point } from '../model/types';

export interface SnapGuides {
  /** Canvas x position of the vertical guide, if a vertical alignment snapped. */
  x: number | null;
  /** Canvas y position of the horizontal guide, if a horizontal alignment snapped. */
  y: number | null;
}

export interface SnapResult {
  /** The proposed move delta adjusted so any snapped lines meet exactly. */
  delta: Point;
  guides: SnapGuides;
}

/** Axis-aligned bounds around a set of canvas points, such as an element's four frame corners. */
export function boundsFromPoints(points: readonly Point[]): Bounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
}

/**
 * Snap a moving element's left, centre or right (and top, centre or bottom) to the canvas edges
 * and centre, and to the same three lines of every other element.
 *
 * `bounds` is the moving element's axis-aligned box before the move and `delta` the proposed
 * canvas-space move. Only alignments within `threshold` count; the closest one per axis wins.
 * Returns the adjusted delta and the canvas positions of the guides to draw while dragging.
 */
export function snapMove(
  bounds: Bounds,
  delta: Point,
  otherBounds: readonly Bounds[],
  canvasWidth: number,
  canvasHeight: number,
  threshold: number,
): SnapResult {
  if (!Number.isFinite(threshold) || threshold <= 0) {
    return { delta, guides: { x: null, y: null } };
  }
  const left = bounds.x + delta[0];
  const right = left + bounds.width;
  const top = bounds.y + delta[1];
  const bottom = top + bounds.height;
  const xLines = [left, (left + right) / 2, right];
  const yLines = [top, (top + bottom) / 2, bottom];
  const xTargets = [0, canvasWidth / 2, canvasWidth];
  const yTargets = [0, canvasHeight / 2, canvasHeight];
  for (const other of otherBounds) {
    xTargets.push(other.x, other.x + other.width / 2, other.x + other.width);
    yTargets.push(other.y, other.y + other.height / 2, other.y + other.height);
  }
  // Guides are drawn across the artboard and the overlay is not clipped, so a line outside the
  // canvas would draw a stray guide beside it. Only align with target lines inside 0..width and
  // 0..height.
  const xInCanvas = xTargets.filter((value) => value >= 0 && value <= canvasWidth);
  const yInCanvas = yTargets.filter((value) => value >= 0 && value <= canvasHeight);
  const snapX = closestSnap(xLines, xInCanvas, threshold);
  const snapY = closestSnap(yLines, yInCanvas, threshold);
  return {
    delta: [
      delta[0] + (snapX?.offset ?? 0),
      delta[1] + (snapY?.offset ?? 0),
    ],
    guides: {
      x: snapX?.target ?? null,
      y: snapY?.target ?? null,
    },
  };
}

function closestSnap(
  ownLines: readonly number[],
  targets: readonly number[],
  threshold: number,
): { offset: number; target: number } | null {
  let best: { offset: number; target: number } | null = null;
  for (const own of ownLines) {
    for (const target of targets) {
      const offset = target - own;
      if (Math.abs(offset) > threshold) continue;
      if (!best || Math.abs(offset) < Math.abs(best.offset)) {
        best = { offset, target };
      }
    }
  }
  return best;
}
