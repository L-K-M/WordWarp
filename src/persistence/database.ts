import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

import { loadDocument } from '../model/migrations';
import { DOC_VERSION, type WordWarpDocument } from '../model/types';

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

const SINGLE_PROJECT_MESSAGE = 'This browser can keep only one project. Save this one to a file, then delete it here to start another.';
class NewerDocumentError extends Error {
  constructor() {
    super('This saved document was made by a newer version of WordWarp.');
  }
}

function hasNewerVersion(value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('version' in value)) return false;
  return typeof value.version === 'number' && Number.isInteger(value.version) && value.version > DOC_VERSION;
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

export function saveDocument(document: WordWarpDocument, expectedModified?: string): Promise<void> {
  return writeDocument(document, { expectedModified });
}

/**
 * Saves a project beside the ones that exist. Without IndexedDB there is room for one document, and
 * `saveDocument` would put this one in its place, so this refuses instead.
 */
export function addProject(document: WordWarpDocument): Promise<void> {
  return writeDocument(document, { keepOtherProject: true });
}

interface WriteOptions {
  expectedModified?: string;
  keepOtherProject?: boolean;
}

async function writeDocument(document: WordWarpDocument, options: WriteOptions): Promise<void> {
  const { expectedModified } = options;
  try {
    const db = await database();
    const transaction = db.transaction(['documents', 'settings'], 'readwrite');
    const documents = transaction.objectStore('documents');
    const existing = await documents.get(document.id);
    // An older IndexedDB copy would take precedence over the newer fallback at startup.
    const local = localFallbackInfo();
    if (hasNewerVersion(existing) || (local?.id === document.id && local.newer)) {
      throw new NewerDocumentError();
    }
    if (
      expectedModified !== undefined &&
      existing &&
      existing.meta?.modified !== expectedModified
    ) {
      throw new Error(CONFLICT_MESSAGE);
    }
    await documents.put(structuredClone(document));
    await transaction.objectStore('settings').put(document.id, 'active-document');
    await transaction.done;
    // Another tab can update the fallback while the transaction commits.
    if (local?.id === document.id) {
      const fallback = localFallbackInfo();
      if (fallback?.id === document.id && !fallback.newer) clearLocalFallback();
    }
  } catch (error) {
    if (isQuotaExceeded(error)) throw new Error(QUOTA_MESSAGE, { cause: error });
    if (!isStorageUnavailable(error)) throw error;
    if (options.keepOtherProject && localFallbackHoldsAnotherProject(document.id)) {
      throw new Error(SINGLE_PROJECT_MESSAGE, { cause: error });
    }
    if (!saveLocalFallback(document, expectedModified)) {
      throw new Error('Browser storage is unavailable and this document cannot use local fallback storage', {
        cause: error,
      });
    }
  }
}

export interface SavedProjectSummary {
  id: string;
  name: string;
  created: string;
  modified: string;
  elementCount: number;
  damaged: boolean;
}

export async function listSavedProjects(): Promise<SavedProjectSummary[]> {
  try {
    const db = await database();
    const records = await db.getAll('documents');
    return records
      .map((record) => summarizeProject(record))
      .filter((summary): summary is SavedProjectSummary => summary !== null)
      .sort((left, right) => {
        if (left.damaged !== right.damaged) return left.damaged ? 1 : -1;
        const leftTime = Date.parse(left.modified);
        const rightTime = Date.parse(right.modified);
        if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
          return rightTime - leftTime;
        }
        return left.id.localeCompare(right.id);
      });
  } catch (error) {
    if (!isStorageUnavailable(error)) throw error;
    return listLocalFallbackProjects();
  }
}

export async function loadSavedProject(id: string): Promise<WordWarpDocument> {
  try {
    const db = await database();
    const record = await db.get('documents', id);
    if (!record) throw new Error('That project no longer exists.');
    return readSavedDocument(record);
  } catch (error) {
    if (isStorageUnavailable(error)) {
      const local = loadLocalFallback();
      if (local?.id === id) return local;
      throw new Error('That project no longer exists.', { cause: error });
    }
    throw error;
  }
}

export async function setActiveProject(id: string): Promise<void> {
  try {
    const db = await database();
    const existing = await db.get('documents', id);
    if (!existing) throw new Error('That project no longer exists.');
    await db.put('settings', id, 'active-document');
  } catch (error) {
    if (isStorageUnavailable(error)) {
      const local = loadLocalFallback();
      if (local?.id === id) return;
      throw new Error('That project no longer exists.', { cause: error });
    }
    throw error;
  }
}

export async function deleteSavedProject(id: string): Promise<void> {
  try {
    const db = await database();
    const transaction = db.transaction(['documents', 'settings'], 'readwrite');
    const documents = transaction.objectStore('documents');
    const settings = transaction.objectStore('settings');
    await documents.delete(id);
    if ((await settings.get('active-document')) === id) await settings.delete('active-document');
    await transaction.done;
    clearLocalFallbackIfMatching(id);
  } catch (error) {
    if (!isStorageUnavailable(error)) throw error;
    clearLocalFallbackIfMatching(id);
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
  if (existingSerialized) {
    let existing: WordWarpDocument | null = null;
    try {
      existing = readSavedJson(existingSerialized);
    } catch (error) {
      // A damaged fallback copy cannot be compared or recovered; the incoming document replaces it.
      // One from a newer version is intact, and an old tab must not write over it.
      if (error instanceof NewerDocumentError) throw error;
    }
    if (
      expectedModified !== undefined &&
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
  if (hasNewerVersion(value)) throw new NewerDocumentError();
  try {
    return loadDocument(value);
  } catch (error) {
    throw new Error('The saved document is damaged and cannot be opened.', { cause: error });
  }
}

function summarizeProject(value: unknown): SavedProjectSummary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawId = typeof record.id === 'string' && record.id ? record.id : null;
  if (!rawId) return null;
  const rawMeta = record.meta && typeof record.meta === 'object' ? record.meta as Record<string, unknown> : {};
  const rawModified = typeof rawMeta.modified === 'string' ? rawMeta.modified : '';
  const rawCreated = typeof rawMeta.created === 'string' ? rawMeta.created : rawModified;
  let document: WordWarpDocument | null = null;
  try {
    document = loadDocument(value);
  } catch {
    // The record stays listed so it can be deleted rather than disappearing without explanation.
  }
  if (!document) {
    return {
      id: rawId,
      name: typeof record.name === 'string' && record.name.trim() ? record.name : 'Damaged project',
      created: rawCreated,
      modified: rawModified,
      elementCount: Array.isArray(record.elements) ? record.elements.length : 0,
      damaged: true,
    };
  }
  return {
    id: document.id,
    name: document.name,
    created: document.meta.created,
    modified: document.meta.modified,
    elementCount: document.elements.length,
    damaged: false,
  };
}

function listLocalFallbackProjects(): SavedProjectSummary[] {
  if (typeof localStorage === 'undefined') return [];
  let serialized: string | null;
  try {
    serialized = localStorage.getItem('wordwarp:document');
  } catch {
    return [];
  }
  if (!serialized) return [];
  try {
    const summary = summarizeProject(JSON.parse(serialized) as unknown);
    return summary ? [summary] : [];
  } catch {
    return [];
  }
}

function clearLocalFallbackIfMatching(id: string): void {
  if (localFallbackInfo()?.id === id) clearLocalFallback();
}

function localFallbackHoldsAnotherProject(id: string): boolean {
  const existing = localFallbackInfo()?.id ?? null;
  return existing !== null && existing !== id;
}

/** The id of the fallback copy, also when this version cannot open the rest of it. */
function localFallbackInfo(): { id: string; newer: boolean } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const parsed = JSON.parse(localStorage.getItem('wordwarp:document') ?? 'null') as unknown;
    const id = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).id : null;
    return typeof id === 'string' ? { id, newer: hasNewerVersion(parsed) } : null;
  } catch {
    // Storage is blocked, or the copy is damaged and has no id; the next save replaces it.
    return null;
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
