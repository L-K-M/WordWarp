import { describe, expect, it } from 'vitest';

import { rasterWindow } from './raster-window';

const limits = { side: 16_384, area: 67_108_864 };

describe('rasterWindow', () => {
  it('returns the whole source with a zero pixel offset for sizes within the canvas limits', () => {
    const cases = [
      { width: 100, height: 100, scaleX: 1, scaleY: 1 },
      { width: 16_384, height: 1, scaleX: 1, scaleY: 1 },
      { width: 4096, height: 4096, scaleX: 1, scaleY: 1 },
      { width: 8192, height: 2048, scaleX: 2, scaleY: 2 },
    ];

    for (const size of cases) {
      const window = rasterWindow({
        ...size,
        visible: { x: 0, y: 0, width: 10, height: 10 },
        limits,
      });
      expect(window.clipped).toBe(false);
      expect(window.offsetX).toBe(0);
      expect(window.offsetY).toBe(0);
      expect(window.width).toBe(window.fullWidth);
      expect(window.height).toBe(window.fullHeight);
    }
  });

  it('keeps an oversized raster within the limits while containing the visible slice', () => {
    const visible = { x: 1_000.25, y: 4.5, width: 1250.5, height: 91 };
    const window = rasterWindow({
      width: 30_000,
      height: 100,
      scaleX: 1.5,
      scaleY: 2,
      visible,
      limits,
    });

    expect(window.clipped).toBe(true);
    expect(window.width).toBeLessThanOrEqual(limits.side);
    expect(window.height).toBeLessThanOrEqual(limits.side);
    expect(window.width * window.height).toBeLessThanOrEqual(limits.area);
    expect(Number.isInteger(window.offsetX)).toBe(true);
    expect(Number.isInteger(window.offsetY)).toBe(true);

    // The input visible box already includes effect reach. Snapping outward to source pixels may
    // add one source pixel at either edge, but it may not drop any of that box.
    expect(window.offsetX).toBeLessThanOrEqual(Math.floor(visible.x * 1.5));
    expect(window.offsetX + window.width).toBeGreaterThanOrEqual(Math.ceil((visible.x + visible.width) * 1.5));
    expect(window.offsetY).toBeLessThanOrEqual(Math.floor(visible.y * 2));
    expect(window.offsetY + window.height).toBeGreaterThanOrEqual(Math.ceil((visible.y + visible.height) * 2));
  });


  it('trims spare edge pixels when they would cross the area limit', () => {
    const smallArea = { side: 1_000, area: 10_000 };
    const window = rasterWindow({
      width: 900,
      height: 900,
      scaleX: 1,
      scaleY: 1,
      visible: { x: 10, y: 10, width: 99, height: 99 },
      limits: smallArea,
    });

    expect(window.clipped).toBe(true);
    expect(window.width * window.height).toBeLessThanOrEqual(smallArea.area);
    expect(window.offsetX).toBeLessThanOrEqual(10);
    expect(window.offsetX + window.width).toBeGreaterThanOrEqual(109);
    expect(window.offsetY).toBeLessThanOrEqual(10);
    expect(window.offsetY + window.height).toBeGreaterThanOrEqual(109);
  });

  it('refuses to discard visible pixels when even the tight window exceeds either limit', () => {
    const size = { width: 20_000, height: 10_000 };
    for (const visible of [{ width: 18_000, height: 100 }, { width: 9000, height: 9000 }]) {
      expect(() => rasterWindow({
        ...size, scaleX: 1, scaleY: 1, visible: { x: 0, y: 0, ...visible }, limits,
      })).toThrow(/visible text/i);
    }
  });

  it('uses a harmless one-pixel window when the visible slice misses the source', () => {
    const window = rasterWindow({
      width: 30_000,
      height: 100,
      scaleX: 1,
      scaleY: 1,
      visible: { x: -500, y: 0, width: 100, height: 100 },
      limits,
    });

    expect(window.clipped).toBe(true);
    expect(window.width).toBe(1);
    expect(window.height).toBe(1);
    expect(window.offsetX).toBe(0);
    expect(window.offsetY).toBe(0);
  });
});
