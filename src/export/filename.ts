import type { WordWarpDocument } from '../model/types';

export type ExportExtension = 'png' | 'gif' | 'apng';

const DEFAULT_DOCUMENT_NAME = 'untitled warp';
const MAX_BASE_LENGTH = 80;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Turn a document or layer text into a portable file name stem.
 *
 * Letters, numbers and combining marks in any script are kept so a document called "Café 日本"
 * keeps its name; path separators, quotes, control characters and runs of spaces or punctuation
 * become one hyphen. The result is truncated by code point so an emoji-adjacent surrogate is never
 * split, and Windows device names are prefixed with an underscore.
 */
export function cleanFilenameBase(value: string): string {
  const normalized = value.normalize('NFC').trim();
  const replaced = normalized
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const truncated = Array.from(replaced).slice(0, MAX_BASE_LENGTH).join('').replace(/-+$/g, '');
  if (!truncated) return '';
  return WINDOWS_RESERVED.test(truncated) ? `_${truncated}` : truncated;
}

/**
 * The file name for an export.
 *
 * A document the person named keeps their name. A document still called "Untitled warp" borrows
 * the first visible layer's text (or stamp name) so exporting a poster named "Chrome test" does not
 * produce `Untitled-warp.png`. Anything empty or unusable falls back to `wordwarp`.
 */
export function exportFilename(document: WordWarpDocument, extension: ExportExtension): string {
  const name = document.name.trim();
  const generic = name === '' || name.toLocaleLowerCase() === DEFAULT_DOCUMENT_NAME;
  if (generic) {
    for (const element of document.elements) {
      if (!element.visible || element.opacity <= 0) continue;
      const source = element.type === 'text' ? element.text : element.name;
      const candidate = cleanFilenameBase(source);
      if (candidate) return `${candidate}.${extension}`;
    }
  }
  const base = cleanFilenameBase(name);
  return `${base || 'wordwarp'}.${extension}`;
}
