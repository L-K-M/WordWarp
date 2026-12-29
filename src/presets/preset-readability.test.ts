import { describe, expect, it } from 'vitest';

import { evaluateDocumentAtTime } from '../animation/evaluate';
import { createDefaultDocument } from '../model/defaults';
import { mapPresetPoint } from '../warp/presets';
import { applyPresetToElement, BUILT_IN_PRESETS } from './library';

describe('preset readability', () => {
  it('keeps every preset reading left to right along its mid-line', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const warp = preset.apply.warp;
      if (warp.kind !== 'preset' || !warp.preset) continue;
      const spec = { ...warp, preset: warp.preset };
      let previous = -Infinity;
      for (let index = 0; index <= 20; index += 1) {
        const [x] = mapPresetPoint(index / 20, 0.5, spec);
        expect(x, `${preset.id} at u=${index / 20}`).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = x;
      }
      const first = mapPresetPoint(0, 0.5, spec)[0];
      const last = mapPresetPoint(1, 0.5, spec)[0];
      expect(last, preset.id).toBeGreaterThan(first);
    }
  });

  it('makes every preset marked animated change the evaluated document', () => {
    for (const preset of BUILT_IN_PRESETS) {
      if (!preset.animated) continue;
      const document = createDefaultDocument({
        documentId: `document-${preset.id}`,
        elementId: `element-${preset.id}`,
        fillId: `fill-${preset.id}`,
        now: '2026-01-02T03:04:05.000Z',
      });
      const element = document.elements[0]!;
      if (element.type !== 'text') throw new Error('Default element must be text');
      applyPresetToElement(element, preset);
      const snapshots = [0, 0.125, 0.25, 0.5, 0.75].map((time) =>
        JSON.stringify(evaluateDocumentAtTime(document, time)));
      expect(new Set(snapshots).size, preset.id).toBeGreaterThan(1);
    }
  });
});
