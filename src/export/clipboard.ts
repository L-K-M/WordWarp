import type { WordWarpDocument } from '../model/types';

import { exportPng } from './png';

export interface CopiedPng {
  width: number;
  height: number;
  bytes: number;
}

export function canCopyImages(): boolean {
  return typeof ClipboardItem !== 'undefined'
    && typeof navigator !== 'undefined'
    && typeof navigator.clipboard?.write === 'function';
}

/**
 * Render the document and write a PNG to the clipboard.
 *
 * The ClipboardItem is created synchronously with a promise for the blob, and `write` is called
 * before the first `await`, which keeps the user gesture alive in browsers that require one for
 * clipboard writes. Export failures win over clipboard errors so a broken render says why.
 */
export async function copyPngToClipboard(document: WordWarpDocument, scale: number): Promise<CopiedPng> {
  if (!canCopyImages()) {
    throw new Error('This browser cannot copy images to the clipboard. Use Export PNG to save the file instead.');
  }
  const exported = exportPng(document, scale);
  const blobPromise = exported.then((result) => result.blob);
  blobPromise.catch(() => undefined);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
  } catch {
    await exported;
    throw new Error('Could not copy the image to the clipboard. Use Export PNG to save the file instead.');
  }
  const result = await exported;
  return { width: result.width, height: result.height, bytes: result.bytes.length };
}
