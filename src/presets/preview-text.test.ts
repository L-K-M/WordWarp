import { describe, expect, it } from 'vitest';

import { createDefaultDocument, createStampElement } from '../model/defaults';
import {
  normalizePreviewText, PREVIEW_FALLBACK_TEXT, previewTextCandidates, previewTextFor,
} from './preview-text';

describe('style preview words', () => {
  it('samples the selected text layer, collapsing line breaks and runs of spaces', () => {
    const document = createDefaultDocument({ elementId: 'text-1' });
    const text = document.elements[0]!;
    if (text.type !== 'text') throw new Error('Expected a text element');
    text.text = '  Save\n  the   Date  ';

    expect(previewTextFor(document, 'text-1')).toBe('Save the Date');
  });

  it('falls back to Ww when the selected text is empty or the document has no text', () => {
    const document = createDefaultDocument({ elementId: 'text-1' });
    const text = document.elements[0]!;
    if (text.type !== 'text') throw new Error('Expected a text element');
    text.text = '   ';
    expect(previewTextFor(document, 'text-1')).toBe(PREVIEW_FALLBACK_TEXT);

    document.elements = [];
    expect(previewTextFor(document, null)).toBe(PREVIEW_FALLBACK_TEXT);
  });

  it('uses the first text layer when a stamp is selected', () => {
    const document = createDefaultDocument({ elementId: 'text-1' });
    const text = document.elements[0]!;
    if (text.type !== 'text') throw new Error('Expected a text element');
    text.text = 'Invitation';
    const stamp = createStampElement('star', [100, 100], 'stamp-1');
    document.elements.push(stamp);

    expect(previewTextFor(document, 'stamp-1')).toBe('Invitation');
  });

  it('shortens very long words by grapheme and marks the omission', () => {
    expect(normalizePreviewText('Supercalifragilistic')).toBe('Supercalifragili…');
    const family = '👨‍👩‍👧‍👦';
    expect(normalizePreviewText(family.repeat(20))).toBe(`${family.repeat(16)}…`);
  });

  it('offers a balanced two-line break for multi-word text', () => {
    expect(previewTextCandidates('WordWarp')).toEqual(['WordWarp']);
    expect(previewTextCandidates('Happy Birthday')).toEqual(['Happy Birthday', 'Happy\nBirthday']);
    const candidates = previewTextCandidates('Save the Date');
    expect(candidates[0]).toBe('Save the Date');
    expect(candidates.length).toBeGreaterThan(1);
    expect(candidates.some((candidate) => candidate.includes('\n'))).toBe(true);
  });
});
