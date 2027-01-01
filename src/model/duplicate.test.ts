import { describe, expect, it } from 'vitest';

import { createEffect } from '../effects/defaults';
import { hashEffectId, textureSeed } from '../effects/texture-seed';
import { createDefaultDocument, createStampElement } from './defaults';
import { duplicateElement } from './duplicate';
import type { ShapeElement, TextureOverlayEffect } from './types';

function seededElement(): ShapeElement {
  const element = createStampElement('rectangle', [100, 80], 'element-old', 'fill-old');
  const texture = createEffect('textureOverlay');
  texture.id = 'texture-old';
  texture.source = { type: 'procedural', pattern: 'crystal' };
  element.effects.push(texture);
  element.animations.push({ id: 'track-old', kind: 'pulse', enabled: true, duration: 2, params: {}, seed: 1 });
  return element;
}

describe('duplicateElement', () => {
  it('writes down the resolved seed of a legacy texture and gives fresh ids', () => {
    const source = seededElement();
    const copy = duplicateElement(source);

    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe(`${source.name} copy`);
    expect(copy.transform.x).toBe(source.transform.x + 24);
    expect(copy.transform.y).toBe(source.transform.y + 24);
    expect(copy.effects.map((effect) => effect.id)).not.toEqual(source.effects.map((effect) => effect.id));
    expect(copy.animations.map((track) => track.id)).not.toEqual(source.animations.map((track) => track.id));

    const originalTexture = source.effects.find((effect) => effect.kind === 'textureOverlay') as TextureOverlayEffect;
    const copiedTexture = copy.effects.find((effect) => effect.kind === 'textureOverlay') as TextureOverlayEffect;
    expect(originalTexture.seed).toBeUndefined();
    expect(copiedTexture.seed).toBe(hashEffectId('texture-old'));
    expect(textureSeed(copiedTexture)).toBe(textureSeed(originalTexture));
  });

  it('keeps an explicit seed unchanged', () => {
    const source = seededElement();
    const texture = source.effects.find((effect) => effect.kind === 'textureOverlay') as TextureOverlayEffect;
    texture.seed = 4242;
    const copy = duplicateElement(source);
    const copiedTexture = copy.effects.find((effect) => effect.kind === 'textureOverlay') as TextureOverlayEffect;
    expect(copiedTexture.seed).toBe(4242);
  });

  it('duplicates a document element without touching the original', () => {
    const document = createDefaultDocument({ now: '2020-01-01T00:00:00.000Z', elementId: 'element-1' });
    const source = document.elements[0]!;
    const before = JSON.stringify(source);
    const copy = duplicateElement(source);
    expect(JSON.stringify(source)).toBe(before);
    expect(copy.effects.map((effect) => effect.id)).not.toEqual(source.effects.map((effect) => effect.id));
    expect(copy.animations).toEqual(source.animations);
  });
});
