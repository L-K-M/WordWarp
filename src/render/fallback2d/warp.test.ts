import { describe, expect, it } from 'vitest';

import type { WarpSpec } from '../../model/types';
import { isIdentityWarp, warpAxis } from './warp';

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
