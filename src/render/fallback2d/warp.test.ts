import { describe, expect, it } from 'vitest';

import type { WarpSpec } from '../../model/types';
import { isIdentityWarp } from './warp';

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
