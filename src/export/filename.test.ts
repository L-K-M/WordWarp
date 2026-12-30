import { describe, expect, it } from 'vitest';

import { createDefaultDocument, createStampElement } from '../model/defaults';
import { cleanFilenameBase, exportFilename } from './filename';

describe('export file names', () => {
  it('uses the first visible text when the document still has its default name', () => {
    const document = createDefaultDocument();
    const text = document.elements[0];
    if (text?.type !== 'text') throw new Error('Expected a default text layer');
    text.text = 'Chrome test';
    expect(exportFilename(document, 'png')).toBe('Chrome-test.png');

    text.visible = false;
    expect(exportFilename(document, 'png')).toBe('Untitled-warp.png');
  });

  it('keeps accented and non-Latin names instead of stripping them', () => {
    const document = createDefaultDocument();
    document.name = 'Café 日本';
    expect(exportFilename(document, 'png')).toBe('Café-日本.png');
    expect(cleanFilenameBase('  My <poster>: "2026" / final.  ')).toBe('My-poster-2026-final');
  });

  it('prefers an explicit document name over the text content', () => {
    const document = createDefaultDocument();
    document.name = 'Summer Promo';
    document.elements[0]!.name = 'Headline';
    expect(exportFilename(document, 'gif')).toBe('Summer-Promo.gif');
  });

  it('falls back to a stamp name for a document with no text', () => {
    const document = createDefaultDocument();
    document.elements = [createStampElement('diamond', [600, 315])];
    expect(exportFilename(document, 'apng')).toBe('Diamond.apng');
  });

  it('never produces an empty, reserved or overlong stem', () => {
    const document = createDefaultDocument();
    document.name = '///';
    expect(exportFilename(document, 'png')).toBe('wordwarp.png');
    document.name = 'CON';
    expect(exportFilename(document, 'png')).toBe('_CON.png');
    document.name = 'a'.repeat(200);
    expect(exportFilename(document, 'png')).toBe(`${'a'.repeat(80)}.png`);
  });
});
