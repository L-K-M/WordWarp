import { describe, expect, it } from 'vitest';

import { createEffect } from '../effects/defaults';
import { createDefaultDocument } from '../model/defaults';
import { documentAnimationDuration, evaluateDocumentAtTime } from './evaluate';

function animatedDocument() {
  const document = createDefaultDocument({
    documentId: 'document-animation',
    elementId: 'element-animation',
    fillId: 'fill-animation',
    now: '2026-01-02T03:04:05.000Z',
  });
  document.elements[0]!.animations = [
    { id: 'pulse', kind: 'pulse', enabled: true, duration: 2, params: { amount: 0.2 }, seed: 1 },
    { id: 'flicker', kind: 'neonFlicker', enabled: true, duration: 2, params: {}, seed: 42 },
  ];
  return document;
}

describe('animation evaluation', () => {
  it('returns the same reference when no track is enabled', () => {
    const source = createDefaultDocument();
    expect(evaluateDocumentAtTime(source, 0.42)).toBe(source);
  });

  it('returns the same reference when every track is disabled', () => {
    const source = animatedDocument();
    for (const element of source.elements) {
      for (const track of element.animations) track.enabled = false;
    }
    expect(evaluateDocumentAtTime(source, 0.42)).toBe(source);
  });

  it.each([0, 0.5, 0.875, 1])('starts and ends a wave at its saved phase %s', (start) => {
    const source = animatedDocument();
    const text = source.elements[0]!;
    if (text.type !== 'text') throw new Error('expected a text element');
    text.warp = {
      kind: 'preset', preset: 'textWave1', adj: [0.55, start], bend: 0.32,
      distortH: 0, distortV: 0, keepUpright: false,
    };
    text.animations = [
      { id: 'wave', kind: 'waveUndulate', duration: 6, enabled: true, params: { amount: 0.12 }, seed: 1 },
    ];
    const warpAt = (t: number) => {
      const result = evaluateDocumentAtTime(source, t).elements[0]!;
      if (result.type !== 'text') throw new Error('expected a text element');
      return result.warp;
    };
    expect(warpAt(0)).toEqual(text.warp);
    expect(warpAt(1)).toEqual(text.warp);
    expect(warpAt(0.25).adj[1]).toBeCloseTo((start + 0.25) % 1);
    expect(warpAt(0.25).bend).toBeCloseTo(0.44);
    expect(text.warp.adj[1]).toBe(start);
  });

  it('is deterministic and does not mutate the source', () => {
    const source = animatedDocument();
    const before = structuredClone(source);

    expect(evaluateDocumentAtTime(source, 0.37)).toEqual(evaluateDocumentAtTime(source, 0.37));
    expect(source).toEqual(before);
  });

  it('closes the loop exactly at normalized time one', () => {
    const source = animatedDocument();
    expect(evaluateDocumentAtTime(source, 1)).toEqual(evaluateDocumentAtTime(source, 0));
  });

  it('changes animated properties between phases', () => {
    const source = animatedDocument();
    expect(evaluateDocumentAtTime(source, 0.25)).not.toEqual(evaluateDocumentAtTime(source, 0.5));
  });

  it('keeps mixed-duration tracks on whole cycles', () => {
    const source = animatedDocument();
    source.elements[0]!.effects.push(createEffect('extrude'));
    source.elements[0]!.animations = [
      { id: 'spin', kind: 'extrudeSpin', enabled: true, duration: 2, params: {}, seed: 1 },
      { id: 'pulse', kind: 'pulse', enabled: true, duration: 3, params: {}, seed: 2 },
    ];
    expect(documentAnimationDuration(source)).toBe(6);

    const opening = evaluateDocumentAtTime(source, 0.0001).elements[0]!;
    const closing = evaluateDocumentAtTime(source, 0.9999).elements[0]!;
    const openingAngle = opening.effects.find((effect) => effect.kind === 'extrude')!.angle;
    const closingAngle = closing.effects.find((effect) => effect.kind === 'extrude')!.angle;
    const cyclicDifference = Math.abs((((closingAngle - openingAngle + 180) % 360) + 360) % 360 - 180);
    expect(cyclicDifference).toBeLessThan(1);
  });

  it('rejects staggered tracks until per-character rendering is available', () => {
    const source = animatedDocument();
    source.elements[0]!.animations[0]!.stagger = { amount: 0.5, order: 'forward' };
    expect(() => evaluateDocumentAtTime(source, 0.5)).toThrow('staggering is not supported');
  });

  it('keeps a saved matcap rotation and ramp angle when sweeping specular light', () => {
    const source = animatedDocument();
    const element = source.elements[0]!;
    const fill = createEffect('fill');
    fill.paint = { kind: 'matcap', matcapId: 'liquid-mercury', rotation: 45, intensity: 1 };
    element.effects = [fill];
    element.animations = [
      { id: 'sweep', kind: 'specularSweep', enabled: true, duration: 2, params: {}, seed: 1 },
    ];

    const opening = evaluateDocumentAtTime(source, 0).elements[0]!.effects[0]!;
    const quarter = evaluateDocumentAtTime(source, 0.25).elements[0]!.effects[0]!;
    if (opening.kind !== 'fill' || opening.paint.kind !== 'matcap') throw new Error('Expected matcap fill');
    if (quarter.kind !== 'fill' || quarter.paint.kind !== 'matcap') throw new Error('Expected matcap fill');
    expect(opening.paint.rotation).toBeCloseTo(45, 9);
    expect(quarter.paint.rotation).toBeCloseTo(135, 9);

    fill.paint = { kind: 'ramp', rampId: 'chrome', angle: 30, variant: 1 };
    const rampOpening = evaluateDocumentAtTime(source, 0).elements[0]!.effects[0]!;
    if (rampOpening.kind !== 'fill' || rampOpening.paint.kind !== 'ramp') throw new Error('Expected ramp fill');
    expect(rampOpening.paint.angle).toBeCloseTo(30, 9);
  });

  it('keeps a saved scanline offset and loops from the saved phase', () => {
    const source = animatedDocument();
    const element = source.elements[0]!;
    const scanlines = createEffect('post');
    scanlines.type = 'scanlines';
    scanlines.params = { amount: 0.2, period: 4, offset: 0.25 };
    element.effects = [scanlines];
    element.animations = [
      { id: 'roll', kind: 'scanlineRoll', enabled: true, duration: 2, params: {}, seed: 1 },
    ];

    const offsetAt = (time: number) => {
      const effect = evaluateDocumentAtTime(source, time).elements[0]!.effects[0]!;
      if (effect.kind !== 'post') throw new Error('Expected post effect');
      return effect.params.offset;
    };
    expect(offsetAt(0)).toBeCloseTo(0.25, 9);
    expect(offsetAt(0.25)).toBeCloseTo(0.5, 9);
    expect(offsetAt(1)).toBeCloseTo(0.25, 9);
  });

  it('reveals complete Unicode graphemes in typewriter tracks', () => {
    const source = animatedDocument();
    const sourceElement = source.elements[0]!;
    if (sourceElement.type !== 'text') throw new Error('Expected a text fixture');
    sourceElement.text = '👨‍👩‍👧‍👦A';
    sourceElement.animations = [
      { id: 'typewriter', kind: 'typewriter', enabled: true, duration: 2, params: {}, seed: 1 },
    ];

    const evaluated = evaluateDocumentAtTime(source, 0.35).elements[0]!;
    if (evaluated.type !== 'text') throw new Error('Expected evaluated text');
    expect(evaluated.text).toBe('👨‍👩‍👧‍👦');
  });
});
