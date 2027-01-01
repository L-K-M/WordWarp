import { describe, expect, it } from 'vitest';

import { previewRasterScale } from './preview-scale';

describe('previewRasterScale', () => {
  it('renders at the displayed CSS pixel size at 1x', () => {
    const scale = previewRasterScale(360, 1, 1, 1200, 630);
    expect(scale).toBeCloseTo(0.3, 6);
    expect(1200 * scale).toBeCloseTo(360, 6);
  });

  it('follows zoom and device pixel ratio', () => {
    expect(previewRasterScale(360, 2, 1, 1200, 630)).toBeCloseTo(0.6, 6);
    expect(previewRasterScale(360, 1, 2, 1200, 630)).toBeCloseTo(0.6, 6);
    expect(previewRasterScale(360, 2, 2, 1200, 630)).toBeCloseTo(1.2, 6);
  });

  it('caps redundant pixels on retina displays and deep zoom', () => {
    expect(previewRasterScale(360, 1, 3, 1200, 630)).toBeCloseTo(0.6, 6);
    expect(previewRasterScale(360, 16, 2, 1200, 630)).toBe(2);
  });

  it('rounds dimensions down only when the pixel cap would be exceeded', () => {
    const scale = previewRasterScale(2268, 1, 1, 9000, 7000);
    const width = Math.round(9000 * scale);
    const height = Math.round(7000 * scale);
    expect(width * height).toBeLessThanOrEqual(4_000_000);
  });

  it('keeps the exact displayed scale for ordinary documents', () => {
    const wide = previewRasterScale(840, 1, 1, 3000, 20);
    expect(wide).toBe(840 / 3000);
    expect(20 * wide).toBeCloseTo(5.6, 10);

    const standard = previewRasterScale(841.3, 1, 1, 1200, 630);
    expect(standard).toBe(841.3 / 1200);
  });

  it('caps the backing store for large documents', () => {
    const width = 8192;
    const height = 8192;
    const scale = previewRasterScale(width, 1, 2, width, height);
    expect(width * height * scale * scale).toBeLessThanOrEqual(4_000_000 + 1);
  });

  it('falls back safely when measurement is unavailable', () => {
    expect(previewRasterScale(0, 1, 1, 1200, 630)).toBeCloseTo(1, 6);
    expect(previewRasterScale(Number.NaN, Number.NaN, Number.NaN, 1200, 630)).toBeCloseTo(1, 6);
  });
});
