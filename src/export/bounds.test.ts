import { describe, expect, it } from 'vitest';

import { createEffect } from '../effects/defaults';
import { createDefaultDocument, createStampElement } from '../model/defaults';
import type { WordWarpDocument } from '../model/types';
import type { TextContext } from '../text/layout';
import { getExportBounds, validateExportSize } from './bounds';

// Stamps are measured from their box and matrix alone, so these bounds tests do not need a
// canvas 2D context.
const context = {} as TextContext;

function shadowDocument(): WordWarpDocument {
  const document = createDefaultDocument();
  const star = createStampElement('star', [600, 315]);
  const shadow = createEffect('longShadow');
  shadow.length = 'toEdge';
  shadow.angle = 45;
  star.effects.push(shadow);
  document.elements = [star];
  return document;
}

describe('export bounds', () => {
  it('keeps an extend-to-edge long shadow inside the canvas instead of expanding every side', () => {
    const document = shadowDocument();
    const bounds = getExportBounds(document, context);

    // The preview clips the shadow to the 1200 x 630 canvas, and the picture itself is that
    // rectangle: no export padding, because the shadow is meant to reach the picture edge.
    expect(bounds).toEqual({ x: 0, y: 0, width: 1200, height: 630 });
    expect(validateExportSize(bounds, 1)).toEqual({ width: 1200, height: 630 });
    expect(validateExportSize(bounds, 2)).toEqual({ width: 2400, height: 1260 });
  });


  it('keeps the whole ink and glow of an edge-shadow layer that sticks out past the canvas', () => {
    const document = createDefaultDocument();
    const star = createStampElement('star', [1180, 315]);
    const glow = createEffect('outerGlow');
    glow.size = 60;
    star.effects.push(glow);
    const shadow = createEffect('longShadow');
    shadow.length = 'toEdge';
    shadow.angle = 45;
    star.effects.push(shadow);
    document.elements = [star];

    const bounds = getExportBounds(document, context);
    // Star box 1090..1270 plus its 5 px stroke and 60 px glow reaches 1330 (the 60 px reach is the
    // larger of stroke and glow); the canvas contributes x 0..1200 and the full 630 height.
    expect(bounds).toEqual({ x: 0, y: 0, width: 1330, height: 630 });
  });

  it('stays exactly the canvas when the edge-shadow layer and its glow fit inside it', () => {
    const document = createDefaultDocument();
    const star = createStampElement('star', [600, 315]);
    const glow = createEffect('outerGlow');
    glow.size = 60;
    star.effects.push(glow);
    const shadow = createEffect('longShadow');
    shadow.length = 'toEdge';
    shadow.angle = 45;
    star.effects.push(shadow);
    document.elements = [star];

    expect(getExportBounds(document, context)).toEqual({ x: 0, y: 0, width: 1200, height: 630 });
  });

  it('keeps the padded reach of other layers alongside the unpadded canvas', () => {
    const document = shadowDocument();
    const other = createStampElement('diamond', [1300, 315]);
    const glow = createEffect('outerGlow');
    glow.size = 60;
    other.effects.push(glow);
    document.elements.push(other);

    const bounds = getExportBounds(document, context);
    // The other layer's box ends at 1450 including its 60 px glow; the normal 48 px export padding
    // still applies to it, so the picture extends to 1498 while its top and bottom stay the canvas.
    expect(bounds).toEqual({ x: 0, y: 0, width: 1498, height: 630 });
  });

  it('applies export padding to other layers even without extra effects', () => {
    const document = shadowDocument();
    document.elements.push(createStampElement('diamond', [1300, 315]));

    const bounds = getExportBounds(document, context);
    // The diamond's 5 px stroke reaches 1395; padding takes it to 1443, past the canvas edge.
    expect(bounds).toEqual({ x: 0, y: 0, width: 1443, height: 630 });
  });

  it('does not clip ordinary elements that have no edge shadow', () => {
    const document = createDefaultDocument();
    const star = createStampElement('star', [1300, 315]);
    const glow = createEffect('outerGlow');
    glow.size = 60;
    star.effects.push(glow);
    document.elements = [star];

    const bounds = getExportBounds(document, context);
    expect(bounds.x + bounds.width).toBeGreaterThan(document.canvas.width + 48);
  });
});
