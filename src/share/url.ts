import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

import { createId } from '../lib/id';
import { loadDocument } from '../model/migrations';
import type { WordWarpDocument } from '../model/types';

const PREFIX = 'ww=1.';
const MAX_URL_LENGTH = 8000;
/** The most a serialized document may take, here and in the native editors' file import. */
export const MAX_DOCUMENT_BYTES = 1_000_000;
const DAMAGED_LINK = 'This share link is incomplete or damaged.';
const NEWER_LINK = 'This share link was made by a newer version of WordWarp.';
const NOT_A_PROJECT = 'This share link does not contain a valid WordWarp project.';

export function encodeShareFragment(document: WordWarpDocument): string {
  if (Object.keys(document.assets).length > 0) throw new Error('Documents with embedded assets must be shared as files');
  const serialized = strToU8(JSON.stringify(document));
  if (serialized.byteLength > MAX_DOCUMENT_BYTES) throw new Error('This document is too large for a share URL');
  const compressed = deflateSync(serialized, { level: 9 });
  const fragment = `${PREFIX}${base64UrlEncode(compressed)}`;
  if (fragment.length > MAX_URL_LENGTH) throw new Error('This document is too large for a share URL');
  return fragment;
}

export function decodeShareFragment(fragment: string): WordWarpDocument | null {
  const value = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  if (!value.startsWith(PREFIX)) {
    if (value.startsWith('ww=')) {
      throw new Error(/^ww=\d+\./.test(value) ? NEWER_LINK : DAMAGED_LINK);
    }
    return null;
  }
  if (value.length > MAX_URL_LENGTH) throw new Error('Shared document URL exceeds the import limit');
  const payload = value.slice(PREFIX.length);
  if (payload.length === 0) throw new Error(DAMAGED_LINK);
  let compressed: Uint8Array;
  try {
    compressed = base64UrlDecode(payload);
  } catch (error) {
    throw new Error(DAMAGED_LINK, { cause: error });
  }
  if (compressed.byteLength === 0) throw new Error(DAMAGED_LINK);
  let decompressed: Uint8Array;
  try {
    decompressed = inflateSync(compressed, { out: new Uint8Array(MAX_DOCUMENT_BYTES + 1) });
  } catch (error) {
    throw new Error(DAMAGED_LINK, { cause: error });
  }
  if (decompressed.byteLength > MAX_DOCUMENT_BYTES) throw new Error('Shared document exceeds the import limit');
  let valueDocument: unknown;
  try {
    valueDocument = JSON.parse(strFromU8(decompressed));
  } catch (error) {
    throw new Error(NOT_A_PROJECT, { cause: error });
  }
  let imported: WordWarpDocument;
  try {
    imported = loadDocument(valueDocument);
  } catch (error) {
    if (error instanceof Error && error.message.includes('newer than supported')) {
      throw new Error(NEWER_LINK, { cause: error });
    }
    throw new Error(NOT_A_PROJECT, { cause: error });
  }
  const now = new Date().toISOString();
  return { ...imported, id: createId(), meta: { ...imported.meta, created: now, modified: now } };
}

export function buildShareUrl(document: WordWarpDocument, location: Pick<Location, 'origin' | 'pathname'>): string {
  return `${location.origin}${location.pathname}#${encodeShareFragment(document)}`;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
