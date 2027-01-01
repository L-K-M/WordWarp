import { expect, it } from 'vitest';

import { scanlineOffset } from './cpu-effects';

it('preserves the phase of scanlines at fractional preview scales', () => {
  for (const scale of [0.5, 1, 1.5, 2, 4]) {
    expect(scanlineOffset(0.5, 4, scale)).toBe(2 * scale);
  }
});
