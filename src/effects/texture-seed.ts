import type { TextureOverlayEffect } from '../model/types';

/**
 * FNV-1a over a texture effect id. Older documents without a stored seed keep using this value,
 * so their procedural pattern does not change; duplication writes the resolved number down so a
 * copied layer keeps the same grain despite receiving new effect ids.
 */
export function hashEffectId(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** The seed a texture overlay uses: its stored seed, or the legacy id-derived value. */
export function textureSeed(effect: Pick<TextureOverlayEffect, 'id' | 'seed'>): number {
  return typeof effect.seed === 'number' && Number.isFinite(effect.seed)
    ? effect.seed
    : hashEffectId(effect.id);
}
