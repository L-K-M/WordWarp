import type { Bounds } from './bounds';
import type { ElementFrame } from './handles';
import { applyMatrix, invertMatrix } from './matrix';
import type { Point, WarpSpec } from '../model/types';

export type WarpHandleKind = 'corner' | 'path-point' | 'path-control' | 'mesh-point';

export interface WarpHandle {
  id: string;
  kind: WarpHandleKind;
  /** Where the handle sits in normalized destination space (0..1 over the layout box). */
  at: Point;
  /** The node a control handle's stalk points back to, when there is one. */
  anchor?: Point;
  /** Corner index for perspective corners. */
  cornerIndex?: number;
  /** Command index for path points and controls. */
  commandIndex?: number;
  /** Which control in a quadratic or cubic command this handle moves. */
  controlKey?: 'control' | 'control1' | 'control2';
  /** Offset in a mesh's flat coordinate array (the x value; y follows at +1). */
  meshPoint?: number;
  label: string;
}

const CORNER_LABELS = ['top left', 'top right', 'bottom right', 'bottom left'];
const COORDINATE_MIN = -2;
const COORDINATE_MAX = 3;

export function warpHandles(warp: WarpSpec): WarpHandle[] {
  if (warp.kind === 'perspective' && warp.corners) {
    return warp.corners.map((corner, index) => ({
      id: `corner-${index}`,
      kind: 'corner',
      at: [corner[0], corner[1]],
      cornerIndex: index,
      label: `Move the ${CORNER_LABELS[index]} perspective corner`,
    }));
  }
  if (warp.kind === 'path' && warp.path) {
    const handles: WarpHandle[] = [];
    let previous: Point = [0, 0.5];
    warp.path.commands.forEach((command, index) => {
      if (command.type === 'M' || command.type === 'L') {
        handles.push({
          id: `node-${index}`,
          kind: 'path-point',
          at: [command.point[0], command.point[1]],
          commandIndex: index,
          label: `Move path node ${index + 1}`,
        });
        previous = command.point;
        return;
      }
      if (command.type === 'Q') {
        handles.push({
          id: `control-${index}`,
          kind: 'path-control',
          at: [command.control[0], command.control[1]],
          anchor: [previous[0], previous[1]],
          commandIndex: index,
          controlKey: 'control',
          label: `Move the curve control for path node ${index + 1}`,
        });
        handles.push({
          id: `node-${index}`,
          kind: 'path-point',
          at: [command.point[0], command.point[1]],
          commandIndex: index,
          label: `Move path node ${index + 1}`,
        });
        previous = command.point;
        return;
      }
      if (command.type === 'C') {
        handles.push({
          id: `control1-${index}`,
          kind: 'path-control',
          at: [command.control1[0], command.control1[1]],
          anchor: [previous[0], previous[1]],
          commandIndex: index,
          controlKey: 'control1',
          label: `Move the incoming curve control for path node ${index + 1}`,
        });
        handles.push({
          id: `control2-${index}`,
          kind: 'path-control',
          at: [command.control2[0], command.control2[1]],
          anchor: [command.point[0], command.point[1]],
          commandIndex: index,
          controlKey: 'control2',
          label: `Move the outgoing curve control for path node ${index + 1}`,
        });
        handles.push({
          id: `node-${index}`,
          kind: 'path-point',
          at: [command.point[0], command.point[1]],
          commandIndex: index,
          label: `Move path node ${index + 1}`,
        });
        previous = command.point;
      }
    });
    return handles;
  }
  if (warp.kind === 'mesh' && warp.mesh) {
    const handles: WarpHandle[] = [];
    const { cols, rows, points } = warp.mesh;
    for (let row = 0; row <= rows; row += 1) {
      for (let column = 0; column <= cols; column += 1) {
        const offset = (row * (cols + 1) + column) * 2;
        handles.push({
          id: `mesh-${row}-${column}`,
          kind: 'mesh-point',
          at: [points[offset] ?? 0, points[offset + 1] ?? 0],
          meshPoint: offset,
          label: `Move mesh point row ${row + 1}, column ${column + 1}`,
        });
      }
    }
    return handles;
  }
  return [];
}

/** The local box normalized warp coordinates are measured over, falling back to the frame box. */
function warpSpace(frame: ElementFrame): Bounds {
  return frame.warpSpace ?? frame.local;
}

/** Where a normalized warp handle lands on the canvas. */
export function warpHandlePoint(frame: ElementFrame, at: Point): Point {
  const space = warpSpace(frame);
  return applyMatrix(frame.matrix, [
    space.x + at[0] * space.width,
    space.y + at[1] * space.height,
  ]);
}

/** The normalized warp coordinates under a canvas point, or null if the frame is degenerate. */
export function canvasPointToWarp(frame: ElementFrame, point: Point): Point | null {
  const inverse = invertMatrix(frame.matrix);
  if (!inverse) return null;
  const local = applyMatrix(inverse, point);
  const space = warpSpace(frame);
  if (space.width === 0 || space.height === 0) return null;
  return [(local[0] - space.x) / space.width, (local[1] - space.y) / space.height];
}

function clampCoordinate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(COORDINATE_MAX, Math.max(COORDINATE_MIN, value));
}

/** Return a warp with one handle moved to `at`, leaving every other command and point intact. */
export function moveWarpHandle(warp: WarpSpec, handle: WarpHandle, at: Point): WarpSpec {
  const point: Point = [clampCoordinate(at[0]), clampCoordinate(at[1])];
  if (handle.kind === 'corner' && warp.corners && handle.cornerIndex !== undefined) {
    const corners = warp.corners.map((corner, index) =>
      index === handle.cornerIndex ? point : ([corner[0], corner[1]] as Point),
    ) as [Point, Point, Point, Point];
    return { ...warp, corners };
  }
  if (
    (handle.kind === 'path-point' || handle.kind === 'path-control') &&
    warp.path &&
    handle.commandIndex !== undefined
  ) {
    const commands = warp.path.commands.map((command, index) => {
      if (index !== handle.commandIndex) return command;
      if (handle.kind === 'path-point' && 'point' in command) return { ...command, point };
      if (handle.kind === 'path-control') {
        if (handle.controlKey && handle.controlKey in command) {
          return { ...command, [handle.controlKey]: point };
        }
      }
      return command;
    });
    return { ...warp, path: { ...warp.path, commands } };
  }
  if (handle.kind === 'mesh-point' && warp.mesh && handle.meshPoint !== undefined) {
    const points = [...warp.mesh.points];
    points[handle.meshPoint] = point[0];
    points[handle.meshPoint + 1] = point[1];
    return { ...warp, mesh: { ...warp.mesh, points } };
  }
  return warp;
}
