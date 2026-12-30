import { describe, expect, it } from 'vitest';

import { createEffect } from '../../effects/defaults';
import { effectReadReach, effectReach, effectStackReadReach, effectStackReach } from './renderer';

describe('effect reach', () => {
  const shape = { x: 0, y: 0, width: 100, height: 100 };
  const viewport = { width: 1200, height: 630 };

  it('separates painted reach from read reach for inner bevel styles', () => {
    for (const style of ['inner', 'pillow', 'strokeEmboss'] as const) {
      const bevel = createEffect('bevel');
      bevel.style = style;
      bevel.size = 24;
      expect(effectReach(bevel), style).toBe(0);
      expect(effectReadReach(bevel), style).toBe(24);
      expect(effectStackReach(shape, [bevel], viewport)).toBe(2);
      expect(effectStackReadReach(shape, [bevel], viewport)).toBe(24);
    }
  });

  it('keeps outer and emboss bevels in both reach numbers', () => {
    for (const style of ['outer', 'emboss'] as const) {
      const bevel = createEffect('bevel');
      bevel.style = style;
      bevel.size = 24;
      expect(effectReach(bevel), style).toBe(24);
      expect(effectReadReach(bevel), style).toBe(24);
      expect(effectStackReach(shape, [bevel], viewport)).toBe(24);
      expect(effectStackReadReach(shape, [bevel], viewport)).toBe(24);
    }
  });
});
