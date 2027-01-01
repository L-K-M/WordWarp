import { boundsFromPoints, unionBounds, type Bounds } from '../../geometry/bounds';
import type { Point, WarpSpec } from '../../model/types';
import type { TextContext } from '../../text/layout';
import { mapWarpPoint } from '../../warp';
import type { CanvasSurface } from '../surface';

export function drawWarpedSurface(
  context: TextContext,
  source: CanvasSurface,
  bounds: Bounds,
  warp: WarpSpec,
  sourceBounds: Bounds = bounds,
  legacySource: CanvasSurface = source,
): void {
  const uMin = warpAxisEdge((sourceBounds.x - bounds.x) / bounds.width);
  const uMax = warpAxisEdge((sourceBounds.x + sourceBounds.width - bounds.x) / bounds.width);
  const vMin = warpAxisEdge((sourceBounds.y - bounds.y) / bounds.height);
  const vMax = warpAxisEdge((sourceBounds.y + sourceBounds.height - bounds.y) / bounds.height);
  const hasExtension = uMin < 0 || uMax > 1 || vMin < 0 || vMax > 1;
  if (isIdentityWarp(warp)) {
    if (hasExtension) {
      // New ink lives only outside the legacy layout box. Paint those strips from the extended
      // surface first, then redraw the legacy surface exactly as before on top of the old box.
      context.save();
      context.beginPath();
      context.rect(sourceBounds.x, sourceBounds.y, sourceBounds.width, sourceBounds.height);
      context.rect(bounds.x, bounds.y, bounds.width, bounds.height);
      context.clip('evenodd');
      context.drawImage(source, sourceBounds.x, sourceBounds.y, sourceBounds.width, sourceBounds.height);
      context.restore();
    }
    context.drawImage(legacySource, bounds.x, bounds.y, bounds.width, bounds.height);
    return;
  }

  const baseColumns = warp.kind === 'mesh' ? Math.max(8, (warp.mesh?.cols ?? 4) * 4) : 24;
  const baseRows = warp.kind === 'mesh' ? Math.max(6, (warp.mesh?.rows ?? 3) * 4) : 12;
  const us = warpAxis(uMin, uMax, baseColumns);
  const vs = warpAxis(vMin, vMax, baseRows);
  // Each grid corner is shared by up to four quads; map it once instead of recomputing the warp
  // for every quad that touches it.
  const stride = us.length;
  const grid: Point[] = [];
  for (let row = 0; row < vs.length; row += 1) {
    for (let column = 0; column < us.length; column += 1) {
      grid[row * stride + column] = toLocal(mapWarpPoint(us[column]!, vs[row]!, warp, bounds.width, bounds.height), bounds);
    }
  }
  const sourceAt = (u: number, v: number): Point => [
    ((bounds.x + u * bounds.width - sourceBounds.x) / sourceBounds.width) * source.width,
    ((bounds.y + v * bounds.height - sourceBounds.y) / sourceBounds.height) * source.height,
  ];
  const legacyAt = (u: number, v: number): Point => [u * legacySource.width, v * legacySource.height];
  const drawCell = (
    row: number,
    column: number,
    pointAt: (u: number, v: number) => Point,
    surface: CanvasSurface,
  ) => {
    const u0 = us[column]!;
    const u1 = us[column + 1]!;
    const v0 = vs[row]!;
    const v1 = vs[row + 1]!;
    const sourceTopLeft = pointAt(u0, v0);
    const sourceTopRight = pointAt(u1, v0);
    const sourceBottomRight = pointAt(u1, v1);
    const sourceBottomLeft = pointAt(u0, v1);
    const topLeft = grid[row * stride + column]!;
    const topRight = grid[row * stride + column + 1]!;
    const bottomRight = grid[(row + 1) * stride + column + 1]!;
    const bottomLeft = grid[(row + 1) * stride + column]!;
    drawImageTriangle(context, surface, [sourceTopLeft, sourceTopRight, sourceBottomRight], [topLeft, topRight, bottomRight]);
    drawImageTriangle(context, surface, [sourceTopLeft, sourceBottomRight, sourceBottomLeft], [topLeft, bottomRight, bottomLeft]);
  };
  const legacyStart = us.findIndex((value) => value === 0);
  const legacyEnd = legacyStart + baseColumns;
  const legacyTop = vs.findIndex((value) => value === 0);
  const legacyBottom = legacyTop + baseRows;
  for (let row = 0; row < vs.length - 1; row += 1) {
    for (let column = 0; column < us.length - 1; column += 1) {
      if (row >= legacyTop && row < legacyBottom && column >= legacyStart && column < legacyEnd) continue;
      drawCell(row, column, sourceAt, source);
    }
  }
  for (let row = legacyTop; row < legacyBottom; row += 1) {
    for (let column = legacyStart; column < legacyEnd; column += 1) drawCell(row, column, legacyAt, legacySource);
  }
}

/**
 * Snap a normalized edge within floating-point noise of 0 or 1 back onto the legacy bounds.
 *
 * `sourceWidth / pixelScaleX` can return 1 +/- 2.2e-16 for ordinary sizes, which must not create
 * a hairline extra cell or an axis value out of order.
 */
function warpAxisEdge(value: number): number {
  if (Math.abs(value) <= 1e-9) return 0;
  if (Math.abs(value - 1) <= 1e-9) return 1;
  return value;
}

/**
 * Grid coordinates in the warp's own 0..1 space, extending past either end for ink overhang.
 *
 * The 0..1 interval always keeps the same number of cells as the legacy mesh, so every existing
 * triangle vertex lands exactly where it did before. Extra strips subdivide evenly across the
 * source window outside the layout box, where the warp mapping extrapolates or clamps gently.
 * The source box always contains the layout box, so min <= 0 and max >= 1 by construction.
 */
export function warpAxis(min: number, max: number, steps: number): number[] {
  const low = Math.min(0, warpAxisEdge(min));
  const high = Math.max(1, warpAxisEdge(max));
  const coordinates: number[] = [];
  if (low < 0) {
    const extra = Math.max(1, Math.ceil(-low * steps));
    for (let index = 0; index < extra; index += 1) {
      coordinates.push(low + (-low * index) / extra);
    }
  }
  for (let index = 0; index <= steps; index += 1) coordinates.push(index / steps);
  if (high > 1) {
    const extra = Math.max(1, Math.ceil((high - 1) * steps));
    for (let index = 1; index <= extra; index += 1) {
      coordinates.push(1 + ((high - 1) * index) / extra);
    }
  }
  return coordinates;
}

export function isIdentityWarp(warp: WarpSpec): boolean {
  if (warp.kind === 'none') return true;
  if (warp.kind !== 'preset') return false;
  if (warp.distortH !== 0 || warp.distortV !== 0) return false;
  // `textPlain` and `textNoShape` are the shapeless entries in the preset table and map every
  // point to itself whatever the bend is, as does a preset warp that names no preset at all.
  // Resampling through the mesh for those is pure loss: it costs a full pass and can only make
  // the glyph softer than the source it started from.
  return Math.abs(warp.bend) < 1e-8 || !warp.preset || warp.preset === 'textPlain' || warp.preset === 'textNoShape';
}

export function getWarpedBounds(bounds: Bounds, warp: WarpSpec): Bounds {
  if (warp.kind === 'none') return bounds;
  // Bilinear patches reach their extrema at cell corners. Include every mesh vertex.
  const mesh = warp.kind === 'mesh' ? warp.mesh : undefined;
  const columns = mesh?.cols ?? 24;
  const rows = mesh?.rows ?? 12;
  const points: Point[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      points.push(toLocal(mapWarpPoint(column / columns, row / rows, warp, bounds.width, bounds.height), bounds));
    }
  }
  return boundsFromPoints(points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
}

/**
 * The legacy warped box unioned with wherever the extra ink in `inkBounds` lands.
 *
 * Existing documents whose ink fits inside their legacy box get exactly `getWarpedBounds`.
 * Ink outside the box is carried through the same normalized warp coordinates (past 0..1), so a
 * cut glyph continues along its warp instead of being clipped or warped differently.
 */
export function getWarpedInkBounds(bounds: Bounds, inkBounds: Bounds, warp: WarpSpec): Bounds {
  if (warp.kind === 'none') return inkBounds;
  const base = getWarpedBounds(bounds, warp);
  if (isIdentityWarp(warp)) return inkBounds;
  if (
    inkBounds.x === bounds.x &&
    inkBounds.y === bounds.y &&
    inkBounds.width === bounds.width &&
    inkBounds.height === bounds.height
  ) {
    return base;
  }
  // Overhang extrapolates the boundary patches. Their extrema can also occur
  // where an interior row or column meets the outer edge of the ink.
  if (warp.kind === 'mesh' && warp.mesh) {
    const { cols, rows } = warp.mesh;
    const left = (inkBounds.x - bounds.x) / bounds.width;
    const right = left + inkBounds.width / bounds.width;
    const top = (inkBounds.y - bounds.y) / bounds.height;
    const bottom = top + inkBounds.height / bounds.height;
    const edges: Point[] = [];
    for (const u of [left, right]) {
      for (let row = 0; row <= rows; row += 1) edges.push([u, row / rows]);
      edges.push([u, top], [u, bottom]);
    }
    for (const v of [top, bottom]) {
      for (let col = 0; col <= cols; col += 1) edges.push([col / cols, v]);
    }
    return unionBounds(base, boundsFromPoints(edges.map(([u, v]) =>
      toLocal(mapWarpPoint(u, v, warp, bounds.width, bounds.height), bounds)))) ?? base;
  }
  const points: Point[] = [];
  for (let row = 0; row <= 12; row += 1) {
    const localY = inkBounds.y + (row / 12) * inkBounds.height;
    const v = (localY - bounds.y) / bounds.height;
    for (let column = 0; column <= 24; column += 1) {
      const localX = inkBounds.x + (column / 24) * inkBounds.width;
      const u = (localX - bounds.x) / bounds.width;
      const mapped = mapWarpPoint(u, v, warp, bounds.width, bounds.height);
      points.push([bounds.x + mapped[0] * bounds.width, bounds.y + mapped[1] * bounds.height]);
    }
  }
  const inkWarped = boundsFromPoints(points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  return unionBounds(base, inkWarped) ?? base;
}

/**
 * Draw one mesh triangle: clip to its destination and add its affine-mapped source to the face.
 *
 * `lighter` rather than `source-over` is what lets adjacent anti-aliased triangle clips meet with
 * neither a seam nor a double-painted edge. The triangles tile the face, so their clip coverages
 * in a shared-edge pixel sum to one: drawing two half covers with `source-over` only reaches 75%
 * and prints a lattice of holes, while overlapping the clips to hide that doubles the alpha of a
 * translucent fill along every shared edge. Adding the covered premultiplied source lets a tile
 * pixel receive its one full cover, and keeps a translucent fill at the source alpha its pixels
 * were painted with. Where a folded warp overlaps triangles, the addition also composites their
 * contributions instead of letting a transparent triangle erase one beneath it.
 */
function drawImageTriangle(
  context: TextContext,
  source: CanvasSurface,
  sourcePoints: [Point, Point, Point],
  destinationPoints: [Point, Point, Point],
): void {
  const matrix = affineFromTriangles(sourcePoints, destinationPoints);
  if (!matrix) return;
  context.save();
  context.beginPath();
  context.moveTo(...destinationPoints[0]);
  context.lineTo(...destinationPoints[1]);
  context.lineTo(...destinationPoints[2]);
  context.closePath();
  context.clip();
  context.transform(...matrix);
  context.globalCompositeOperation = 'lighter';
  context.drawImage(source, 0, 0);
  context.restore();
}

function affineFromTriangles(
  source: [Point, Point, Point],
  destination: [Point, Point, Point],
): [number, number, number, number, number, number] | null {
  const [[x0, y0], [x1, y1], [x2, y2]] = source;
  const [[u0, v0], [u1, v1], [u2, v2]] = destination;
  const determinant = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
  if (Math.abs(determinant) < 1e-9) return null;
  return [
    (u0 * (y1 - y2) + u1 * (y2 - y0) + u2 * (y0 - y1)) / determinant,
    (v0 * (y1 - y2) + v1 * (y2 - y0) + v2 * (y0 - y1)) / determinant,
    (u0 * (x2 - x1) + u1 * (x0 - x2) + u2 * (x1 - x0)) / determinant,
    (v0 * (x2 - x1) + v1 * (x0 - x2) + v2 * (x1 - x0)) / determinant,
    (u0 * (x1 * y2 - x2 * y1) + u1 * (x2 * y0 - x0 * y2) + u2 * (x0 * y1 - x1 * y0)) / determinant,
    (v0 * (x1 * y2 - x2 * y1) + v1 * (x2 * y0 - x0 * y2) + v2 * (x0 * y1 - x1 * y0)) / determinant,
  ];
}

function toLocal([x, y]: Point, bounds: Bounds): Point {
  return [bounds.x + x * bounds.width, bounds.y + y * bounds.height];
}
