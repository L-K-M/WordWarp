import { describe, expect, it } from 'vitest';

import type { Bounds } from './bounds';
import { elementMatrix } from './matrix';
import {
  canvasPointToWarp,
  moveWarpHandle,
  warpHandlePoint,
  warpHandles,
} from './warp-handles';
import type { Transform, WarpSpec } from '../model/types';

const baseWarp = (overrides: Partial<WarpSpec>): WarpSpec => ({
  kind: 'none',
  adj: [0.5, 0.5],
  bend: 0,
  distortH: 0,
  distortV: 0,
  keepUpright: false,
  ...overrides,
});

const SPACE: Bounds = { x: -100, y: -50, width: 200, height: 100 };
const TRANSFORM: Transform = {
  x: 400,
  y: 300,
  rotation: 30,
  scaleX: 1.5,
  scaleY: 0.8,
  skewX: 12,
  skewY: -6,
  originX: 0.5,
  originY: 0.5,
};
const FRAME = { local: SPACE, warpSpace: SPACE, matrix: elementMatrix(TRANSFORM, SPACE) };

describe('warp handles', () => {
  it('lists four corner handles for perspective warps and no handles for presets', () => {
    const warp = baseWarp({ kind: 'perspective', corners: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    const handles = warpHandles(warp);
    expect(handles.map((handle) => handle.id)).toEqual(['corner-0', 'corner-1', 'corner-2', 'corner-3']);
    expect(handles[0]!.label).toContain('top left');
    expect(warpHandles(baseWarp({ kind: 'preset', preset: 'textArchUp', bend: 0.8 }))).toEqual([]);
  });

  it('lists path nodes and their control handles', () => {
    const warp = baseWarp({
      kind: 'path',
      path: {
        commands: [
          { type: 'M', point: [0, 0.5] },
          { type: 'Q', control: [0.25, 0], point: [0.5, 0.5] },
          { type: 'C', control1: [0.6, 1], control2: [0.8, 0], point: [1, 0.5] },
          { type: 'Z' },
        ],
      },
    });
    const handles = warpHandles(warp);
    expect(handles.map((handle) => handle.id)).toEqual([
      'node-0',
      'control-1',
      'node-1',
      'control1-2',
      'control2-2',
      'node-2',
    ]);
    expect(handles[1]).toMatchObject({ kind: 'path-control', controlKey: 'control', at: [0.25, 0] });
    expect(handles[1]!.label).toBe('Move the curve control from path node 1');
    expect(handles[3]).toMatchObject({ kind: 'path-control', controlKey: 'control1', at: [0.6, 1] });
    expect(handles[3]!.label).toBe('Move the outgoing curve control for path node 2');
    expect(handles[4]).toMatchObject({ kind: 'path-control', controlKey: 'control2', anchor: [1, 0.5] });
    expect(handles[4]!.label).toBe('Move the incoming curve control for path node 3');
  });

  it('lists every point of a mesh', () => {
    const warp = baseWarp({
      kind: 'mesh',
      mesh: { cols: 2, rows: 1, points: [0, 0, 0.5, 0, 1, 0, 0, 1, 0.5, 1, 1, 1] },
    });
    const handles = warpHandles(warp);
    expect(handles).toHaveLength(6);
    expect(handles[4]).toMatchObject({ id: 'mesh-1-1', kind: 'mesh-point', meshPoint: 8, at: [0.5, 1] });
  });

  it('maps normalized warp coordinates to canvas and back through the element matrix', () => {
    const at = [0.25, 0.75] as const;
    const canvas = warpHandlePoint(FRAME, [at[0], at[1]]);
    const back = canvasPointToWarp(FRAME, canvas);
    expect(back).not.toBeNull();
    expect(back![0]).toBeCloseTo(at[0], 8);
    expect(back![1]).toBeCloseTo(at[1], 8);
  });

  it('moves one corner, path point, control or mesh point without touching the rest', () => {
    const perspective = baseWarp({ kind: 'perspective', corners: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    const movedCorner = moveWarpHandle(perspective, warpHandles(perspective)[1]!, [1.2, -0.4]);
    expect(movedCorner.corners).toEqual([[0, 0], [1.2, -0.4], [1, 1], [0, 1]]);
    expect(perspective.corners).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);

    const path = baseWarp({
      kind: 'path',
      path: {
        commands: [
          { type: 'M', point: [0, 0.5] },
          { type: 'C', control1: [0.2, 0], control2: [0.7, 1], point: [1, 0.5] },
        ],
      },
    });
    const handles = warpHandles(path);
    const movedControl = moveWarpHandle(path, handles.find((handle) => handle.id === 'control2-1')!, [0.9, 0.2]);
    const command = movedControl.path!.commands[1]!;
    expect(command).toEqual({ type: 'C', control1: [0.2, 0], control2: [0.9, 0.2], point: [1, 0.5] });
    const movedNode = moveWarpHandle(path, handles.find((handle) => handle.id === 'node-1')!, [1, 0.9]);
    expect(movedNode.path!.commands[1]).toMatchObject({ control1: [0.2, 0], control2: [0.7, 1], point: [1, 0.9] });

    const mesh = baseWarp({
      kind: 'mesh',
      mesh: { cols: 1, rows: 1, points: [0, 0, 1, 0, 0, 1, 1, 1] },
    });
    const movedMesh = moveWarpHandle(mesh, warpHandles(mesh)[3]!, [1.4, 1.3]);
    expect(movedMesh.mesh!.points).toEqual([0, 0, 1, 0, 0, 1, 1.4, 1.3]);
  });

  it('clamps a dragged coordinate to the inspector range', () => {
    const warp = baseWarp({ kind: 'perspective', corners: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    const moved = moveWarpHandle(warp, warpHandles(warp)[0]!, [-9, 9]);
    expect(moved.corners![0]).toEqual([-2, 3]);
  });
});
