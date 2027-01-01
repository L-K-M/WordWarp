import { flattenPath } from '../geometry/path';
import type { PathData, Point } from '../model/types';

/**
 * Map a unit-square text coordinate onto a normalized path warp.
 *
 * Path length and the normal are measured in the layout box's real pixel proportions, then
 * converted back to the 0..1 warp box. Measuring them in the normalized box treats a wide word
 * as a square and shears glyphs sideways (on a 700 x 130 box the default curve's normal was
 * 38 px where it should be the box height). A square box keeps the original normalized result,
 * and a straight horizontal path is the identity at every proportion.
 */
export function mapPathPoint(
  u: number,
  v: number,
  path: PathData,
  width = 1,
  height = 1,
): Point {
  const boxWidth = finitePositive(width);
  const boxHeight = finitePositive(height);
  const scaledPath = scalePath(path, boxWidth, boxHeight);
  const tolerance = Math.max(0.002 * Math.min(boxWidth, boxHeight), Number.EPSILON);
  const points = longestSubpath(flattenPath(scaledPath, { tolerance }));
  if (points.length < 2) return [u, v];
  const lengths = [0];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(points[index]![0] - points[index - 1]![0], points[index]![1] - points[index - 1]![1]);
    lengths.push(total);
  }
  if (total === 0) return [u, v];
  const target = clamp01(u) * total;
  let segment = 1;
  // A repeated start has no tangent. Use the first nonzero segment even at u = 0.
  while (lengths[segment] === 0) segment += 1;
  while (segment < lengths.length - 1 && lengths[segment]! < target) segment += 1;
  const start = points[segment - 1]!;
  const end = points[segment]!;
  const segmentLength = lengths[segment]! - lengths[segment - 1]!;
  const amount = segmentLength === 0 ? 0 : (target - lengths[segment - 1]!) / segmentLength;
  const centerX = mix(start[0], end[0], amount);
  const centerY = mix(start[1], end[1], amount);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const magnitude = Math.hypot(dx, dy) || 1;
  const offset = (v - 0.5) * boxHeight;
  return [
    (centerX - (dy / magnitude) * offset) / boxWidth,
    (centerY + (dx / magnitude) * offset) / boxHeight,
  ];
}

function scalePath(path: PathData, width: number, height: number): PathData {
  return {
    commands: path.commands.map((command) => {
      if (command.type === 'M' || command.type === 'L') {
        return { ...command, point: [command.point[0] * width, command.point[1] * height] as Point };
      }
      if (command.type === 'Q') {
        return {
          ...command,
          control: [command.control[0] * width, command.control[1] * height] as Point,
          point: [command.point[0] * width, command.point[1] * height] as Point,
        };
      }
      if (command.type === 'C') {
        return {
          ...command,
          control1: [command.control1[0] * width, command.control1[1] * height] as Point,
          control2: [command.control2[0] * width, command.control2[1] * height] as Point,
          point: [command.point[0] * width, command.point[1] * height] as Point,
        };
      }
      return command;
    }),
  };
}

function finitePositive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function longestSubpath(subpaths: Point[][]): Point[] {
  let longest: Point[] = [];
  let longestLength = 0;
  for (const points of subpaths) {
    let length = 0;
    for (let index = 1; index < points.length; index += 1) {
      length += Math.hypot(points[index]![0] - points[index - 1]![0], points[index]![1] - points[index - 1]![1]);
    }
    if (length > longestLength) {
      longest = points;
      longestLength = length;
    }
  }
  return longest;
}

function mix(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
