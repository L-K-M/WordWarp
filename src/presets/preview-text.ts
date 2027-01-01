import type { WordWarpDocument } from '../model/types';

/** Shown on style cards when the document has no text of its own to preview. */
export const PREVIEW_FALLBACK_TEXT = 'Ww';

/**
 * Long words shrink to fit the card, but past this length a preview is no longer a readable
 * sample of the style; it stops being useful as a comparison and only gets tiny. Sixteen
 * graphemes fits words such as "Congratulations" and "Invitation" whole while keeping the
 * preview legible, and anything longer is shortened with an ellipsis rather than clipped.
 */
const MAX_PREVIEW_GRAPHEMES = 16;

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * The word a style card should sample.
 *
 * The selected text layer is the document the user is looking at, so it wins even when it is
 * blank (a cleared field falls back to "Ww" while typing). A stamp has no text of its own, so
 * the first text layer stands in; with no text layers at all the card keeps the original "Ww".
 */
export function previewTextFor(document: WordWarpDocument, selectedElementId: string | null): string {
  const selected = selectedElementId
    ? document.elements.find((element) => element.id === selectedElementId)
    : undefined;
  if (selected?.type === 'text') return normalizePreviewText(selected.text);
  if (selected) {
    const firstText = document.elements.find(
      (element) => element.type === 'text' && element.text.trim().length > 0,
    );
    return normalizePreviewText(firstText?.type === 'text' ? firstText.text : '');
  }
  const firstText = document.elements.find((element) => element.type === 'text');
  return normalizePreviewText(firstText?.type === 'text' ? firstText.text : '');
}

/**
 * One line of preview text: whitespace collapsed, trimmed, and short enough to stay legible.
 * Lengthening or emptying a word never produces a blank card because the fallback is applied
 * here as well as in the picker.
 */
export function normalizePreviewText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return PREVIEW_FALLBACK_TEXT;
  const graphemes = Array.from(graphemeSegmenter.segment(collapsed), ({ segment }) => segment);
  if (graphemes.length <= MAX_PREVIEW_GRAPHEMES) return collapsed;
  return `${graphemes.slice(0, MAX_PREVIEW_GRAPHEMES).join('').trimEnd()}…`;
}

/**
 * Candidate layouts for the card: the word on one line, and for multi-word text a balanced
 * two-line break. The renderer measures each and keeps whichever allows the larger type, so
 * "WordWarp" stays one line while "Happy Birthday" can use two without shrinking to a speck.
 * A break is only worth trying at whitespace; the text here has already collapsed to spaces.
 */
export function previewTextCandidates(text: string): string[] {
  const candidates = [text];
  const spaceIndexes = [...text].flatMap((character, index) => (character === ' ' ? [index] : []));
  if (spaceIndexes.length === 0) return candidates;

  // A handful of well-separated breaks is enough -- measuring every space of a long sentence is
  // wasted work, and the preview is already shortened well before that length.
  const middle = text.length / 2;
  const ranked = spaceIndexes
    .map((index) => ({ index, balance: Math.abs(index - middle) }))
    .sort((left, right) => left.balance - right.balance)
    .slice(0, 3);
  for (const { index } of ranked) {
    const left = text.slice(0, index).trimEnd();
    const right = text.slice(index + 1).trimStart();
    if (left && right) candidates.push(`${left}\n${right}`);
  }
  return candidates;
}
