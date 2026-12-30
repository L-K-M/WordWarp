import { describe, expect, it } from 'vitest';

import { boundsFromPoints, snapMove } from './snapping';

const box = { x: 100, y: 100, width: 200, height: 100 };

describe('alignment snapping', () => {
  it('builds axis-aligned bounds around rotated frame corners', () => {
    expect(boundsFromPoints([[10, 20], [50, 0], [60, 30], [20, 50]])).toEqual({
      x: 10,
      y: 0,
      width: 50,
      height: 50,
    });
  });

  it('snaps a moved left edge to the canvas edge and reports the guide', () => {
    const result = snapMove(box, [-97, 0], [], 1000, 600, 8);
    expect(result.delta[0]).toBe(-100);
    expect(result.delta[1]).toBe(0);
    expect(result.guides).toEqual({ x: 0, y: null });
  });

  it('snaps a centre to the canvas centre', () => {
    const result = snapMove(box, [297, 0], [], 1000, 600, 8);
    // The box centre starts at 200; +297 puts it at 497, three short of 500.
    expect(result.delta[0]).toBe(300);
    expect(result.guides).toEqual({ x: 500, y: null });
  });

  it('snaps to another element edge and both axes at once', () => {
    const other = { x: 500, y: 300, width: 100, height: 100 };
    const result = snapMove(box, [297, 97], [other], 1000, 600, 8);
    expect(result.delta[0]).toBe(300);
    expect(result.delta[1]).toBe(100);
    expect(result.guides).toEqual({ x: 500, y: 300 });
  });

  it('leaves a move alone when every line is outside the threshold', () => {
    const result = snapMove(box, [40, 30], [{ x: 500, y: 300, width: 100, height: 100 }], 1000, 600, 8);
    expect(result.delta).toEqual([40, 30]);
    expect(result.guides).toEqual({ x: null, y: null });
  });

  it('snaps to the closest line within range', () => {
    const other = { x: 103, y: 500, width: 50, height: 50 };
    const result = snapMove(box, [-3, 0], [other], 1000, 600, 8);
    // Moving left by 3 puts the left edge at 97, six short of the other element's 103 edge.
    expect(result.delta[0]).toBe(3);
    expect(result.guides.x).toBe(103);
  });

  it('ignores snap targets outside the canvas bounds', () => {
    const outsideX = { x: 1500, y: -500, width: 100, height: 100 };
    const horizontal = snapMove(box, [1397, 0], [outsideX], 1000, 600, 8);
    expect(horizontal.delta).toEqual([1397, 0]);
    expect(horizontal.guides).toEqual({ x: null, y: null });

    const outsideY = { x: 500, y: 700, width: 100, height: 100 };
    const vertical = snapMove(box, [0, 598], [outsideY], 1000, 600, 8);
    expect(vertical.delta).toEqual([0, 598]);
    expect(vertical.guides).toEqual({ x: null, y: null });
  });

  it('rejects a non-positive or non-finite threshold', () => {
    expect(snapMove(box, [-1, 0], [], 1000, 600, 0).guides).toEqual({ x: null, y: null });
    expect(snapMove(box, [-1, 0], [], 1000, 600, Number.NaN).delta).toEqual([-1, 0]);
  });
});
