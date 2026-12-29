import { createId } from '../lib/id';
import { loadDocument } from '../model/migrations';
import type { WordWarpDocument } from '../model/types';

const MAX_PROJECT_FILE_BYTES = 5_000_000;

/**
 * Read a `.wordwarp` document file (plain document JSON, shared with the native apps).
 *
 * The imported document gets a new identity so opening a file never overwrites a project already
 * saved in this browser under the same id.
 */
export async function readProjectFile(file: File): Promise<WordWarpDocument> {
  if (file.size > MAX_PROJECT_FILE_BYTES) {
    throw new Error('This file is larger than 5 MB and cannot be opened.');
  }
  let text: string;
  try {
    text = await file.text();
  } catch (error) {
    throw new Error('Could not read that file.', { cause: error });
  }
  if (text.length > MAX_PROJECT_FILE_BYTES) {
    throw new Error('This file is larger than 5 MB and cannot be opened.');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error('That file is not a valid WordWarp project.', { cause: error });
  }
  let loaded: WordWarpDocument;
  try {
    loaded = loadDocument(value);
  } catch (error) {
    if (error instanceof Error && error.message.includes('newer than supported')) {
      throw new Error('That project was saved by a newer version of WordWarp.', { cause: error });
    }
    throw new Error('That file is not a valid WordWarp project.', { cause: error });
  }
  const now = new Date().toISOString();
  return { ...loaded, id: createId(), meta: { ...loaded.meta, created: now, modified: now } };
}

export function downloadProjectFile(document: WordWarpDocument): string {
  const filename = `${safeFilename(document.name)}.wordwarp`;
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return filename;
}

function safeFilename(name: string): string {
  const cleaned = name.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'wordwarp';
}
