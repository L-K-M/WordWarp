import { describe, expect, it } from 'vitest';

import type { WarpSpec } from '../../model/types';
import { getWarpedBounds, getWarpedInkBounds, isIdentityWarp, warpAxis } from './warp';

const presetWarp = (preset: WarpSpec['preset'], bend: number): WarpSpec => ({
  kind: 'preset',
  preset,
  adj: [0.5, 0.5],
  bend,
  distortH: 0,
  distortV: 0,
  keepUpright: false,
});

describe('identity warps', () => {
  it('treats the shapeless presets as identity whatever the bend', () => {
    // `textPlain` and `textNoShape` map every point to itself, so resampling through the mesh can
    // only soften the glyph and print seams into it for no shape in return.
    expect(isIdentityWarp(presetWarp('textPlain', 0.9))).toBe(true);
    expect(isIdentityWarp(presetWarp('textNoShape', 0.9))).toBe(true);
    expect(isIdentityWarp(presetWarp(undefined, 0.9))).toBe(true);
  });

  it('still resamples a preset that actually bends, and any distortion at all', () => {
    expect(isIdentityWarp(presetWarp('textArchUp', 0.9))).toBe(false);
    expect(isIdentityWarp({ ...presetWarp('textPlain', 0), distortH: 0.4 })).toBe(false);
    expect(isIdentityWarp({ ...presetWarp('textNoShape', 0), distortV: 0.4 })).toBe(false);
  });
});

describe('warp axis snapping', () => {
  it('ignores floating-point noise around 0 and 1 instead of adding an out-of-order hairline cell', () => {
    const ratio = (width: number) => {
      const legacy = Math.ceil(width);
      const pixelScale = legacy / width;
      return legacy / pixelScale / width;
    };
    const over = ratio(5.539999999999999);
    const under = ratio(3.69);
    expect(over).toBeGreaterThan(1);
    expect(under).toBeLessThan(1);
    const expected = Array.from({ length: 25 }, (_, index) => index / 24);
    expect(warpAxis(0, over, 24)).toEqual(expected);
    expect(warpAxis(0, under, 24)).toEqual(expected);
    expect(warpAxis(-2.2e-16, 1, 24)).toEqual(expected);
    expect(warpAxis(0, 1 + 2.2e-16, 24)).toEqual(expected);
  });
});

describe('mesh bounds', () => {
  it('includes displaced vertices between the usual warp samples', () => {
    const cols = 5;
    const rows = 7;
    const points: number[] = [];
    for (let row = 0; row <= rows; row += 1) {
      for (let col = 0; col <= cols; col += 1) points.push(col / cols, row / rows);
    }
    points[3] = -0.5; // Pull the top edge up at u = 1/5.
    points[(cols + 1) * 2] = -0.25; // Pull the left edge out at v = 1/7.
    const warp: WarpSpec = { ...presetWarp(undefined, 0), kind: 'mesh', mesh: { cols, rows, points } };

    const bounds = { x: 0, y: 0, width: 200, height: 80 };
    const extended = getWarpedInkBounds(bounds, { ...bounds, y: -8, height: 88 }, warp);
    // At the vertex the upper edge is -0.5 and the next row is 1/7.
    expect(extended.y).toBeCloseTo(-76);
    expect(getWarpedBounds({ x: 10, y: 20, width: 200, height: 80 }, warp)).toEqual({
      x: -40, y: -20, width: 250, height: 120,
    });
  });
});
