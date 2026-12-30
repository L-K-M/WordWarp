import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

import { loadDocument } from '../model/migrations';
import type { WordWarpDocument } from '../model/types';

const CONFLICT_MESSAGE = 'This project was changed in another tab. Reload to see the latest version; your edits on this tab are not saved yet.';
const QUOTA_MESSAGE = 'Browser storage is full. Save a copy of your work, then free some space to keep autosaving.';

interface WordWarpDb extends DBSchema {
  documents: {
    key: string;
    value: WordWarpDocument;
    indexes: { 'by-modified': string };
  };
  settings: {
    key: string;
    value: string;
  };
}

let databasePromise: Promise<IDBPDatabase<WordWarpDb>> | null = null;

function database(): Promise<IDBPDatabase<WordWarpDb>> {
  return (databasePromise ??= openDB<WordWarpDb>('wordwarp', 1, {
    upgrade(db) {
      const documents = db.createObjectStore('documents', { keyPath: 'id' });
      documents.createIndex('by-modified', 'meta.modified');
      db.createObjectStore('settings');
    },
  }));
}

export async function saveDocument(document: WordWarpDocument, expectedModified?: string): Promise<void> {
  try {
    const db = await database();
    const transaction = db.transaction(['documents', 'settings'], 'readwrite');
    const documents = transaction.objectStore('documents');
    const existing = await documents.get(document.id);
    if (
      expectedModified !== undefined &&
      existing &&
      existing.meta.modified !== expectedModified
    ) {
      throw new Error(CONFLICT_MESSAGE);
    }
    await documents.put(structuredClone(document));
    await transaction.objectStore('settings').put(document.id, 'active-document');
    await transaction.done;
    clearLocalFallback();
  } catch (error) {
    if (isQuotaExceeded(error)) throw new Error(QUOTA_MESSAGE, { cause: error });
    if (!isStorageUnavailable(error)) throw error;
    if (!saveLocalFallback(document, expectedModified)) {
      throw new Error('Browser storage is unavailable and this document cannot use local fallback storage', {
        cause: error,
      });
    }
  }
}

export async function loadActiveDocument(): Promise<WordWarpDocument | null> {
  try {
    const db = await database();
    const activeId = await db.get('settings', 'active-document');
    if (!activeId) return loadLocalFallback();
    const document = await db.get('documents', activeId);
    return document ? readSavedDocument(document) : loadLocalFallback();
  } catch (error) {
    if (isStorageUnavailable(error)) return loadLocalFallback();
    throw error;
  }
}

export async function resetDatabaseForTests(): Promise<void> {
  const pending = databasePromise;
  databasePromise = null;
  if (!pending) return;
  try {
    (await pending).close();
  } catch {
    // A failed open has no connection to close.
  }
}

function saveLocalFallback(document: WordWarpDocument, expectedModified?: string): boolean {
  if (typeof localStorage === 'undefined' || Object.keys(document.assets).length > 0) return false;
  const serialized = JSON.stringify(document);
  if (serialized.length >= 2_000_000) return false;
  let existingSerialized: string | null;
  try {
    existingSerialized = localStorage.getItem('wordwarp:document');
  } catch {
    return false;
  }
  if (expectedModified !== undefined && existingSerialized) {
    let existing: WordWarpDocument | null = null;
    try {
      existing = readSavedJson(existingSerialized);
    } catch {
      // A damaged fallback copy cannot be compared or recovered; the incoming document replaces it.
    }
    if (
      existing?.id === document.id &&
      existing.meta.modified !== expectedModified
    ) {
      throw new Error(CONFLICT_MESSAGE);
    }
  }
  try {
    localStorage.setItem('wordwarp:document', serialized);
    return true;
  } catch (error) {
    if (isQuotaExceeded(error)) throw new Error(QUOTA_MESSAGE, { cause: error });
    return false;
  }
}

function loadLocalFallback(): WordWarpDocument | null {
  if (typeof localStorage === 'undefined') return null;
  let serialized: string | null;
  try {
    serialized = localStorage.getItem('wordwarp:document');
  } catch (error) {
    if (isStorageUnavailable(error)) return null;
    throw error;
  }
  if (!serialized) return null;
  return readSavedJson(serialized);
}

function readSavedJson(serialized: string): WordWarpDocument {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch (error) {
    throw new Error('The saved document is damaged and cannot be opened.', { cause: error });
  }
  return readSavedDocument(value);
}

function readSavedDocument(value: unknown): WordWarpDocument {
  try {
    return loadDocument(value);
  } catch (error) {
    if (error instanceof Error && error.message.includes('newer than supported')) {
      throw new Error('This saved document was made by a newer version of WordWarp.', { cause: error });
    }
    throw new Error('The saved document is damaged and cannot be opened.', { cause: error });
  }
}

function clearLocalFallback(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem('wordwarp:document');
  } catch {
    // IndexedDB has the current copy, so stale fallback cleanup is best-effort.
  }
}

function isStorageUnavailable(error: unknown): boolean {
  return error instanceof DOMException && ['InvalidStateError', 'NotSupportedError', 'SecurityError'].includes(error.name);
}

function isQuotaExceeded(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
}
