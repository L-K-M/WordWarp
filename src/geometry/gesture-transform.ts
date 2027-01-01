import type { Transform } from '../model/types';

/**
 * Map a gesture's result transform, solved in the preview's evaluated space, back onto the
 * document's own transform.
 *
 * While a frame is scrubbed the canvas shows an animated preview whose transform includes the
 * track's offset or scale at that moment. A drag computes its result from that preview transform,
 * so writing it straight to the document would bake the animation pose into the saved values.
 * Instead apply only the change of the gesture: translation, rotation and skew as differences,
 * scale as a ratio. At frame zero, where the evaluated transform equals the document's own, the
 * result is the gesture transform unchanged.
 */
export function applyGestureToBaseTransform(
  base: Transform,
  evaluatedStart: Transform,
  gestureResult: Transform,
): Transform {
  return {
    ...base,
    x: base.x + (gestureResult.x - evaluatedStart.x),
    y: base.y + (gestureResult.y - evaluatedStart.y),
    rotation: base.rotation + (gestureResult.rotation - evaluatedStart.rotation),
    scaleX: scaleFromGesture(base.scaleX, evaluatedStart.scaleX, gestureResult.scaleX),
    scaleY: scaleFromGesture(base.scaleY, evaluatedStart.scaleY, gestureResult.scaleY),
    skewX: base.skewX + (gestureResult.skewX - evaluatedStart.skewX),
    skewY: base.skewY + (gestureResult.skewY - evaluatedStart.skewY),
  };
}

function scaleFromGesture(base: number, evaluatedStart: number, gestureResult: number): number {
  if (![base, evaluatedStart, gestureResult].every(Number.isFinite)) return base;
  if (Math.abs(evaluatedStart) < 1e-9) return base;
  const ratio = gestureResult / evaluatedStart;
  return Number.isFinite(ratio) ? base * ratio : base;
}
