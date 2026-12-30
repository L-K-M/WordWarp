import { describe, expect, it } from 'vitest';

import type { Transform } from '../model/types';
import { applyGestureToBaseTransform } from './gesture-transform';

const base: Transform = {
  x: 600, y: 315, rotation: -2, scaleX: 1, scaleY: 1, skewX: -7, skewY: 0, originX: 0.5, originY: 0.5,
};

describe('gesture transform mapping', () => {
  it('keeps a bounce offset out of the document when dragging sideways', () => {
    const evaluatedStart: Transform = { ...base, y: base.y - 120 };
    const result: Transform = { ...evaluatedStart, x: evaluatedStart.x + 40 };
    const mapped = applyGestureToBaseTransform(base, evaluatedStart, result);
    expect(mapped.x).toBe(base.x + 40);
    expect(mapped.y).toBe(base.y);
    expect(mapped.rotation).toBe(base.rotation);
  });

  it('applies only the drag delta vertically on a bounced frame', () => {
    const evaluatedStart: Transform = { ...base, y: base.y - 120 };
    const result: Transform = { ...evaluatedStart, y: evaluatedStart.y + 30 };
    const mapped = applyGestureToBaseTransform(base, evaluatedStart, result);
    expect(mapped.y).toBe(base.y + 30);
    expect(mapped.x).toBe(base.x);
  });

  it('applies scale as a ratio on bounce and pulse frames', () => {
    const bounced: Transform = { ...base, scaleY: 0.88 };
    expect(applyGestureToBaseTransform(base, bounced, { ...bounced, scaleY: 1.32 }).scaleY).toBeCloseTo(1.5, 9);

    const pulsedStart: Transform = { ...base, scaleX: 1.2, scaleY: 1.2 };
    const pulsedResult: Transform = { ...pulsedStart, scaleX: 1.8, scaleY: 1.8 };
    const mapped = applyGestureToBaseTransform(base, pulsedStart, pulsedResult);
    expect(mapped.scaleX).toBeCloseTo(1.5, 9);
    expect(mapped.scaleY).toBeCloseTo(1.5, 9);
  });

  it('equals the gesture result for a track that does not touch the transform or at frame zero', () => {
    const result: Transform = {
      ...base, x: base.x + 25, y: base.y - 10, rotation: base.rotation + 15, skewX: base.skewX + 5,
    };
    expect(applyGestureToBaseTransform(base, base, result)).toEqual(result);

    // A bounce at frame zero also evaluates to the document's own values.
    expect(applyGestureToBaseTransform(base, { ...base }, result)).toEqual(result);
  });

  it('preserves the document origin and does not mutate inputs', () => {
    const originBase: Transform = { ...base, originX: 0.25, originY: 0.75 };
    const start: Transform = { ...originBase, y: originBase.y - 80 };
    const result: Transform = { ...start, y: start.y + 15 };
    const startSnapshot = structuredClone(start);
    const mapped = applyGestureToBaseTransform(originBase, start, result);
    expect(mapped.originX).toBe(0.25);
    expect(mapped.originY).toBe(0.75);
    expect(start).toEqual(startSnapshot);
  });

  it('leaves scale unchanged when the evaluated scale is zero', () => {
    const collapsed: Transform = { ...base, scaleX: 0, scaleY: 0 };
    const mapped = applyGestureToBaseTransform(base, collapsed, { ...collapsed, scaleX: 0.5, scaleY: 0.5 });
    expect(mapped.scaleX).toBe(base.scaleX);
    expect(mapped.scaleY).toBe(base.scaleY);
  });
});
