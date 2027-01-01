import { describe, expect, it } from 'vitest';

import {
  clampPan,
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  wheelPixels,
  wheelZoomFactor,
  zoomAroundPoint,
} from './viewport';

describe('viewport zoom and pan', () => {
  it('clamps zoom to the shared range', () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it('keeps the anchored document point still while zooming', () => {
    const pan = { x: 30, y: -20 };
    const zoom = 1;
    const anchor = { x: 120, y: 80 };
    const nextZoom = 2;
    const next = zoomAroundPoint(pan, zoom, nextZoom, anchor.x, anchor.y);
    const docBefore = { x: (anchor.x - pan.x) / zoom, y: (anchor.y - pan.y) / zoom };
    const docAfter = { x: (anchor.x - next.x) / nextZoom, y: (anchor.y - next.y) / nextZoom };
    expect(docAfter.x).toBeCloseTo(docBefore.x, 6);
    expect(docAfter.y).toBeCloseTo(docBefore.y, 6);
  });

  it('keeps the centre still when zooming around the centre', () => {
    const next = zoomAroundPoint({ x: 40, y: 10 }, 1, 2, 0, 0);
    expect(next).toEqual({ x: 80, y: 20 });
  });

  it('keeps at least 48 px of the artboard inside the viewport', () => {
    const baseWidth = 400;
    const baseHeight = 200;
    const viewportWidth = 600;
    const viewportHeight = 400;
    const zoom = 1;
    const far = clampPan({ x: 10_000, y: -10_000 }, zoom, baseWidth, baseHeight, viewportWidth, viewportHeight);
    expect(far.x).toBe(viewportWidth / 2 - 48 + (baseWidth * zoom) / 2);
    expect(far.y).toBe(-(viewportHeight / 2 - 48 + (baseHeight * zoom) / 2));
    // An artboard smaller than the margin still may not leave completely.
    const tiny = clampPan({ x: 10_000, y: 0 }, 1, 20, 20, viewportWidth, viewportHeight);
    expect(tiny.x).toBe(viewportWidth / 2 - 20 + 10);
  });

  it('leaves a centred artboard untouched', () => {
    expect(clampPan({ x: 0, y: 0 }, 1, 400, 200, 600, 400)).toEqual({ x: 0, y: 0 });
  });

  it('normalises wheel modes and computes zoom factors', () => {
    expect(wheelPixels(3, 1)).toBe(48);
    expect(wheelPixels(1, 2, 500)).toBe(500);
    expect(wheelPixels(12, 0)).toBe(12);
    expect(wheelZoomFactor(-100, 0)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100, 0)).toBeLessThan(1);
    expect(wheelZoomFactor(100, 0)).toBeCloseTo(1 / wheelZoomFactor(-100, 0), 6);
  });
});
