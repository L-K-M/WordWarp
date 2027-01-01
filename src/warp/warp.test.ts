import { describe, expect, it } from 'vitest';

import { PRESET_WARP_IDS, type PathData, type WarpSpec } from '../model/types';
import { isIdentityWarp } from '../render/fallback2d/warp';
import { mapWarpPoint } from './index';
import { mapMeshPoint } from './mesh';
import { mapPathPoint } from './path';
import { mapPerspectivePoint } from './perspective';

const baseWarp = (preset: (typeof PRESET_WARP_IDS)[number], bend: number): WarpSpec => ({
  kind: 'preset',
  preset,
  adj: [0.5, 0.5],
  bend,
  distortH: 0,
  distortV: 0,
  keepUpright: false,
});

describe('preset warps', () => {
  it('exposes every OOXML preset exactly once', () => {
    expect(PRESET_WARP_IDS).toHaveLength(41);
    expect(new Set(PRESET_WARP_IDS).size).toBe(41);
  });

  it('is an exact identity at zero bend', () => {
    for (const preset of PRESET_WARP_IDS) {
      expect(mapWarpPoint(0.27, 0.81, baseWarp(preset, 0))).toEqual([0.27, 0.81]);
    }
  });

  it('returns finite bounded mappings across every preset', () => {
    for (const preset of PRESET_WARP_IDS) {
      for (const u of [0, 0.25, 0.5, 0.75, 1]) {
        for (const v of [0, 0.5, 1]) {
          const point = mapWarpPoint(u, v, baseWarp(preset, 0.8));
          expect(Number.isFinite(point[0]), preset).toBe(true);
          expect(Number.isFinite(point[1]), preset).toBe(true);
          expect(Math.abs(point[0]), preset).toBeLessThan(4);
          expect(Math.abs(point[1]), preset).toBeLessThan(4);
        }
      }
    }
  });

  it('inflates the center more than the edges', () => {
    const warp = baseWarp('textInflate', 1);
    const leftHeight = mapWarpPoint(0, 1, warp)[1] - mapWarpPoint(0, 0, warp)[1];
    const centerHeight = mapWarpPoint(0.5, 1, warp)[1] - mapWarpPoint(0.5, 0, warp)[1];
    expect(centerHeight).toBeGreaterThan(leftHeight);
  });

  it('keeps bending past a bend of 1 instead of saturating', () => {
    // The bend used to be clamped to 1 inside the mapping, so the slider's upper half did
    // nothing at all: every value above 1 produced the identical shape.
    const displacement = (bend: number) => Math.abs(mapWarpPoint(0.5, 0, baseWarp('textCurveUp', bend))[1] - 0);

    const atOne = displacement(1);
    const atTwo = displacement(2);
    expect(atTwo).toBeGreaterThan(atOne * 1.5);

    // And it still stops somewhere, rather than running away with an out-of-range document.
    expect(displacement(9)).toBeCloseTo(atTwo, 6);
  });

  it('keeps shaping past an adjustment of 1, without folding the text back on itself', () => {
    const curve = (adjustment: number) => {
      const warp = { ...baseWarp('textCurveUp', 1), adj: [adjustment, 0.5] as [number, number] };
      return Math.abs(mapWarpPoint(0.5, 0.5, warp)[1] - mapWarpPoint(0, 0.5, warp)[1]);
    };
    expect(curve(2)).toBeGreaterThan(curve(1) * 1.5);

    // The arch is the one shape with a geometric ceiling, and it has to hold: past half a turn
    // its horizontal mapping stops being monotonic, glyphs swap places, and the word reads
    // backwards through the middle.
    for (const adjustment of [0, 0.5, 1, 1.5, 2]) {
      const warp = { ...baseWarp('textArchUp', 1), adj: [adjustment, 0.5] as [number, number] };
      let previous = Number.NEGATIVE_INFINITY;
      for (let step = 0; step <= 20; step += 1) {
        const x = mapWarpPoint(step / 20, 0.5, warp)[0];
        expect(x, `adj ${adjustment}`).toBeGreaterThan(previous);
        previous = x;
      }
    }
  });

  it('does not treat zero bend with distortion as identity', () => {
    const warp = { ...baseWarp('textWave1', 0), distortH: 0.5 };
    expect(isIdentityWarp(warp)).toBe(false);
    expect(mapWarpPoint(0.2, 0, warp)).not.toEqual([0.2, 0]);
  });
});

describe('perspective warp', () => {
  it('maps all unit-square corners exactly', () => {
    const corners: [[number, number], [number, number], [number, number], [number, number]] = [
      [0.1, 0.2], [0.9, 0], [1, 0.85], [0, 1],
    ];
    expect(mapPerspectivePoint(0, 0, corners)).toEqual(corners[0]);
    expect(mapPerspectivePoint(1, 0, corners)).toEqual(corners[1]);
    expect(mapPerspectivePoint(1, 1, corners)[0]).toBeCloseTo(corners[2][0]);
    expect(mapPerspectivePoint(1, 1, corners)[1]).toBeCloseTo(corners[2][1]);
    expect(mapPerspectivePoint(0, 1, corners)[0]).toBeCloseTo(corners[3][0]);
    expect(mapPerspectivePoint(0, 1, corners)[1]).toBeCloseTo(corners[3][1]);
  });
});

describe('path warp', () => {
  const defaultPath = {
    commands: [
      { type: 'M' as const, point: [0, 0.5] as [number, number] },
      { type: 'C' as const, control1: [0.3, 0] as [number, number], control2: [0.7, 1] as [number, number], point: [1, 0.5] as [number, number] },
    ],
  };

  it('keeps the first column at full height when the path starts with repeated points', () => {
    const path: PathData = {
      commands: [
        { type: 'M', point: [0, 0.5] },
        { type: 'L', point: [0, 0.5] },
        { type: 'L', point: [0, 0.5] },
        { type: 'L', point: [1, 0.5] },
      ],
    };

    expect(mapPathPoint(0, 0, path)).toEqual([0, 0]);
    expect(mapPathPoint(0, 1, path)).toEqual([0, 1]);
    expect(mapPathPoint(1, 1, path)).toEqual([1, 1]);
  });

  it('leaves points unchanged when the entire path has zero length', () => {
    const path: PathData = {
      commands: [
        { type: 'M', point: [0, 0] },
        { type: 'L', point: [0, 0] },
      ],
    };

    expect(mapPathPoint(0.25, 0.75, path)).toEqual([0.25, 0.75]);
  });

  it('uses one continuous subpath instead of measuring jumps between moves', () => {
    const point = mapPathPoint(0.5, 0.5, {
      commands: [
        { type: 'M', point: [0, 0] },
        { type: 'L', point: [0.1, 0] },
        { type: 'M', point: [0, 1] },
        { type: 'L', point: [1, 1] },
      ],
    }, 1, 1);

    expect(point[0]).toBeCloseTo(0.5);
    expect(point[1]).toBeCloseTo(1);
  });

  it('leaves a straight horizontal path unchanged at any box proportions', () => {
    const straight = {
      commands: [
        { type: 'M' as const, point: [0, 0.5] as [number, number] },
        { type: 'L' as const, point: [1, 0.5] as [number, number] },
      ],
    };
    for (const [u, v] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.8]]) {
      const point = mapPathPoint(u!, v!, straight, 700, 130);
      expect(point[0]).toBeCloseTo(u!, 10);
      expect(point[1]).toBeCloseTo(v!, 10);
    }
  });

  it('measures the default path normal in the real box proportions so letters stay upright', () => {
    const width = 700;
    const height = 130;
    for (const u of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      const top = mapPathPoint(u, 0, defaultPath, width, height);
      const bottom = mapPathPoint(u, 1, defaultPath, width, height);
      const vertical: [number, number] = [(bottom[0] - top[0]) * width, (bottom[1] - top[1]) * height];
      expect(Math.hypot(vertical[0], vertical[1])).toBeCloseTo(height, 4);

      const before = mapPathPoint(Math.max(0, u - 0.01), 0.5, defaultPath, width, height);
      const after = mapPathPoint(Math.min(1, u + 0.01), 0.5, defaultPath, width, height);
      const tangent: [number, number] = [(after[0] - before[0]) * width, (after[1] - before[1]) * height];
      const normal: [number, number] = [-tangent[1], tangent[0]];
      const cosine = Math.abs(
        (vertical[0] * normal[0] + vertical[1] * normal[1])
        / (Math.hypot(vertical[0], vertical[1]) * Math.hypot(normal[0], normal[1])),
      );
      const angleDegrees = (Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
      expect(angleDegrees, `u=${u}`).toBeLessThan(3);
    }
  });

  it('keeps the legacy normalized result for a square box', () => {
    expect(mapPathPoint(0.2, 0, defaultPath, 1, 1)[0]).toBeCloseTo(0.15830826562758935, 6);
    expect(mapPathPoint(0.2, 0, defaultPath, 1, 1)[1]).toBeCloseTo(-0.142440713813081, 6);
    expect(mapPathPoint(0.5, 0.5, defaultPath, 1, 1)[0]).toBeCloseTo(0.5, 6);
    expect(mapPathPoint(0.8, 1, defaultPath, 1, 1)[1]).toBeCloseTo(1.142440713813081, 6);
  });
});

describe('extended ink mapping', () => {
  it('continues a mesh warp past its boundary cells instead of clamping every overhang to the edge', () => {
    const mesh = { cols: 1, rows: 1, points: [0, 0, 2, 0, 0, 1, 2, 1] };
    expect(mapMeshPoint(0.5, 0.5, mesh)).toEqual([1, 0.5]);
    // Past both ends the same affine cell extrapolates continuously: u = 1.25 lands at x = 2.5,
    // and u = -0.25 lands at x = -0.5.
    expect(mapMeshPoint(1.25, 0.5, mesh).map((v) => Math.round(v * 100) / 100)).toEqual([2.5, 0.5]);
    expect(mapMeshPoint(-0.25, 0.5, mesh).map((v) => Math.round(v * 100) / 100)).toEqual([-0.5, 0.5]);
  });
});
