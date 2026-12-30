import { createId } from '../lib/id';
import { textureSeed } from '../effects/texture-seed';
import type { Element } from './types';

/**
 * Copy an element for Duplicate: fresh ids throughout, offset by 24px, and every texture overlay
 * writes down the pattern seed it was actually rendering before its effect id changed. Old
 * documents without a stored seed therefore duplicate without changing grain.
 */
export function duplicateElement<T extends Element>(source: T): T {
  const copy = structuredClone(source);
  copy.id = createId();
  copy.name = `${source.name} copy`;
  copy.transform.x += 24;
  copy.transform.y += 24;
  copy.effects.forEach((effect, index) => {
    const original = source.effects[index]!;
    effect.id = createId();
    if (effect.kind === 'textureOverlay' && original.kind === 'textureOverlay') {
      effect.seed = textureSeed(original);
    }
  });
  copy.animations.forEach((track) => {
    track.id = createId();
  });
  return copy;
}
