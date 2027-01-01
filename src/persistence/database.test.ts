import 'fake-indexeddb/auto';
import { openDB } from 'idb';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDefaultDocument } from '../model/defaults';
import {
  addProject, deleteSavedProject, listSavedProjects, loadActiveDocument, loadSavedProject,
  resetDatabaseForTests, saveDocument, setActiveProject,
} from './database';

afterEach(async () => {
  await resetDatabaseForTests();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('wordwarp');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Could not delete test database'));
    request.onblocked = () => reject(new Error('Test database deletion was blocked'));
  });
});

/** A browser that blocks IndexedDB, with a working localStorage. */
function stubLocalStorageOnly(): Map<string, string> {
  const storage = new Map<string, string>();
  vi.stubGlobal('indexedDB', {
    open: () => {
      throw new DOMException('IndexedDB is unavailable', 'InvalidStateError');
    },
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  return storage;
}

function stubFallbackLock() {
  const request = vi.fn((_name: string, run: () => Promise<void>) => run());
  vi.stubGlobal('navigator', { locks: { request } });
  return request;
}

describe('document persistence', () => {
  it('round-trips the active validated document', async () => {
    const document = createDefaultDocument({
      documentId: 'saved-document',
      elementId: 'saved-element',
      fillId: 'saved-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    document.name = 'Saved warp';

    await saveDocument(document);

    expect(await loadActiveDocument()).toEqual(document);
  });

  it('does not let a stale tab overwrite a newer saved revision', async () => {
    const original = createDefaultDocument({
      documentId: 'shared-document',
      elementId: 'shared-element',
      fillId: 'shared-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    await saveDocument(original);
    const firstTab = structuredClone(original);
    firstTab.name = 'First tab';
    firstTab.meta.modified = '2026-01-02T03:05:00.000Z';
    const staleTab = structuredClone(original);
    staleTab.name = 'Stale tab';
    staleTab.meta.modified = '2026-01-02T03:06:00.000Z';

    await saveDocument(firstTab, original.meta.modified);
    await expect(saveDocument(staleTab, original.meta.modified)).rejects.toThrow('another tab');
    expect(await loadActiveDocument()).toEqual(firstTab);
  });

  it('keeps a future IndexedDB version even when its modified time is unchanged', async () => {
    const document = createDefaultDocument();
    await saveDocument(document);
    const db = await openDB('wordwarp');
    try {
      const future = { ...document, version: 9999 };
      await db.put('documents', future);
      await expect(saveDocument(document, document.meta.modified)).rejects.toThrow('newer version');
      await expect(saveDocument(document)).rejects.toThrow('newer version');
      await expect(loadSavedProject(document.id)).rejects.toThrow('newer version');
      expect(await db.get('documents', document.id)).toEqual(future);
      await db.put('documents', { id: document.id });
      await expect(saveDocument(document, document.meta.modified)).rejects.toThrow('another tab');
    } finally {
      db.close();
    }
  });

  it('keeps a newer fallback when IndexedDB becomes available again', async () => {
    const document = createDefaultDocument();
    const future = JSON.stringify({ ...document, version: 9999 });
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => future, removeItem });
    try {
      await expect(saveDocument(document)).rejects.toThrow('newer version');
      expect(removeItem).not.toHaveBeenCalled();
      await expect(loadActiveDocument()).rejects.toThrow('newer version');
      const db = await openDB('wordwarp');
      try {
        expect(await db.get('documents', document.id)).toBeUndefined();
        expect(await db.get('settings', 'active-document')).toBeUndefined();
      } finally {
        db.close();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses a stale active or selected copy when the same project has a future fallback', async () => {
    const document = createDefaultDocument();
    await saveDocument(document);
    const future = JSON.stringify({ ...document, version: 9999 });
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => future, removeItem });
    try {
      await expect(loadActiveDocument()).rejects.toThrow('newer version');
      await expect(loadSavedProject(document.id)).rejects.toThrow('newer version');
      const other = createDefaultDocument();
      await addProject(other);
      expect(await loadActiveDocument()).toEqual(other);
      expect(await loadSavedProject(other.id)).toEqual(other);
      expect(removeItem).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves an edit made to the fallback while IndexedDB commits', async () => {
    stubFallbackLock();
    const document = createDefaultDocument();
    const edited = JSON.stringify({ ...document, name: 'Edited in the other tab' });
    const getItem = vi.fn(() => edited).mockReturnValueOnce(JSON.stringify(document));
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem, removeItem });
    try {
      await saveDocument(document);
      expect(getItem).toHaveBeenCalledTimes(2);
      expect(removeItem).not.toHaveBeenCalled();
      // A later autosave must not discard the other tab's copy either.
      await saveDocument({ ...document, name: 'Next edit' }, document.meta.modified);
      expect(removeItem).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves a replacement backup while a confirmed deletion waits for the lock', async () => {
    const document = createDefaultDocument();
    await saveDocument(document);
    let saved: string | null = JSON.stringify(document);
    const edited = JSON.stringify({ ...document, name: 'Other tab' });
    stubFallbackLock().mockImplementationOnce((_name, run) => {
      saved = edited;
      return run();
    });
    vi.stubGlobal('localStorage', {
      getItem: () => saved,
      removeItem: () => { saved = null; },
    });
    try {
      await deleteSavedProject(document.id);
      expect(saved).toBe(edited);
      vi.stubGlobal('navigator', {});
      await deleteSavedProject(document.id);
      expect(saved).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('only clears an unchanged fallback under the shared lock', async () => {
    const document = createDefaultDocument();
    const removeItem = vi.fn();
    const request = stubFallbackLock();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(document), removeItem });
    try {
      request.mockRejectedValueOnce(new DOMException('Blocked', 'SecurityError'));
      await saveDocument(document);
      expect(removeItem).not.toHaveBeenCalled();
      await saveDocument(document);
      expect(removeItem).toHaveBeenCalledExactlyOnceWith('wordwarp:document');
      vi.stubGlobal('navigator', {});
      await saveDocument(document);
      expect(removeItem).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects a stale save when both tab edits have the same modified timestamp', async () => {
    const original = createDefaultDocument({
      documentId: 'same-millisecond-document',
      elementId: 'same-millisecond-element',
      fillId: 'same-millisecond-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    await saveDocument(original);
    const firstTab = structuredClone(original);
    firstTab.name = 'First tab';
    firstTab.meta.modified = '2026-01-02T03:05:00.000Z';
    const staleTab = structuredClone(original);
    staleTab.name = 'Stale tab';
    staleTab.meta.modified = firstTab.meta.modified;

    await saveDocument(firstTab, original.meta.modified);
    await expect(saveDocument(staleTab, original.meta.modified)).rejects.toThrow('another tab');
    expect(await loadActiveDocument()).toEqual(firstTab);
  });

  it('keeps the only project of a browser without IndexedDB when another one is added', async () => {
    const request = stubFallbackLock();
    const storage = stubLocalStorageOnly();
    const project = (name: string) => {
      const document = createDefaultDocument({
        documentId: name.toLowerCase(),
        elementId: `${name}-element`,
        fillId: `${name}-fill`,
        now: '2026-01-02T03:04:05.000Z',
      });
      document.name = name;
      return document;
    };

    try {
      const first = project('First');
      await addProject(first);
      await expect(addProject(project('Second'))).rejects.toThrow('only one project');
      expect(await loadActiveDocument()).toEqual(first);

      // A copy this version cannot open is still somebody's work.
      storage.set('wordwarp:document', JSON.stringify({ ...first, version: 9999 }));
      await expect(addProject(project('Second'))).rejects.toThrow('only one project');

      await deleteSavedProject('first');
      await addProject(project('Second'));
      expect((await listSavedProjects()).map((entry) => entry.name)).toEqual(['Second']);
      expect(request.mock.calls.map(([name]) => name)).toEqual(Array<string>(5).fill('wordwarp:document'));
    } finally {
      await resetDatabaseForTests();
      vi.unstubAllGlobals();
    }
  });

  it('enforces same-millisecond revisions in local fallback storage', async () => {
    stubLocalStorageOnly();

    try {
      const original = createDefaultDocument({
        documentId: 'fallback-document',
        elementId: 'fallback-element',
        fillId: 'fallback-fill',
        now: '2026-01-02T03:04:05.000Z',
      });
      await saveDocument(original);
      const firstTab = structuredClone(original);
      firstTab.name = 'First tab';
      firstTab.meta.modified = '2026-01-02T03:05:00.000Z';
      const staleTab = structuredClone(original);
      staleTab.name = 'Stale tab';
      staleTab.meta.modified = firstTab.meta.modified;

      await saveDocument(firstTab, original.meta.modified);
      await expect(saveDocument(staleTab, original.meta.modified)).rejects.toThrow('another tab');
      expect(await loadActiveDocument()).toEqual(firstTab);
    } finally {
      await resetDatabaseForTests();
      vi.unstubAllGlobals();
    }
  });

  it('reports a damaged saved document without exposing parser internals', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('wordwarp', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        const documents = db.createObjectStore('documents', { keyPath: 'id' });
        documents.createIndex('by-modified', 'meta.modified');
        db.createObjectStore('settings');
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open test database'));
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction(['documents', 'settings'], 'readwrite');
        transaction.objectStore('documents').put({ id: 'broken', version: 3, name: '' });
        transaction.objectStore('settings').put('broken', 'active-document');
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error ?? new Error('Could not seed test database'));
      };
    });

    await expect(loadActiveDocument()).rejects.toThrow('damaged');
  });

  it('replaces a damaged local fallback copy instead of staying stuck', async () => {
    const storage = new Map<string, string>([['wordwarp:document', '{not json']]);
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new DOMException('IndexedDB is unavailable', 'InvalidStateError');
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });

    try {
      await expect(loadActiveDocument()).rejects.toThrow('damaged');
      const fresh = createDefaultDocument({
        documentId: 'fresh-fallback',
        elementId: 'fresh-element',
        fillId: 'fresh-fill',
        now: '2026-01-02T03:04:05.000Z',
      });
      await saveDocument(fresh);
      expect(await loadActiveDocument()).toEqual(fresh);

      // Autosave names the revision it expects, so it reads the copy first.
      storage.set('wordwarp:document', '{not json');
      await saveDocument(fresh, fresh.meta.modified);
      expect(await loadActiveDocument()).toEqual(fresh);
    } finally {
      await resetDatabaseForTests();
      vi.unstubAllGlobals();
    }
  });

  it('leaves a fallback copy from a newer version alone', async () => {
    const document = createDefaultDocument({
      documentId: 'fallback-from-tomorrow',
      elementId: 'fallback-element',
      fillId: 'fallback-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    const newer = JSON.stringify({ ...document, version: 9999 });
    const storage = new Map<string, string>([['wordwarp:document', newer]]);
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new DOMException('IndexedDB is unavailable', 'InvalidStateError');
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });

    try {
      await expect(saveDocument(document, document.meta.modified)).rejects.toThrow('newer version');
      await expect(saveDocument(document)).rejects.toThrow('newer version');
      expect(storage.get('wordwarp:document')).toBe(newer);
    } finally {
      await resetDatabaseForTests();
      vi.unstubAllGlobals();
    }
  });

  it('lists saved projects newest first and keeps damaged records deletable', async () => {
    const older = createDefaultDocument({
      documentId: 'older-project',
      elementId: 'older-element',
      fillId: 'older-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    older.name = 'Older warp';
    await saveDocument(older);
    const newer = createDefaultDocument({
      documentId: 'newer-project',
      elementId: 'newer-element',
      fillId: 'newer-fill',
      now: '2026-01-03T03:04:05.000Z',
    });
    newer.name = 'Newer warp';
    await saveDocument(newer);

    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('wordwarp', 1);
      request.onerror = () => reject(request.error ?? new Error('Could not open test database'));
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('documents', 'readwrite');
        transaction.objectStore('documents').put({ id: 'damaged-project', version: 3, name: '' });
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error ?? new Error('Could not seed damaged record'));
      };
    });

    const listed = await listSavedProjects();
    expect(listed.map((project) => project.id)).toEqual([
      'newer-project',
      'older-project',
      'damaged-project',
    ]);
    expect(listed[0]).toMatchObject({ name: 'Newer warp', elementCount: 1, damaged: false });
    expect(listed[2]).toMatchObject({ damaged: true, name: 'Damaged project' });

    await deleteSavedProject('damaged-project');
    expect((await listSavedProjects()).map((project) => project.id)).toEqual([
      'newer-project',
      'older-project',
    ]);
  });

  it('switches and deletes the active project without leaving a dangling pointer', async () => {
    const first = createDefaultDocument({
      documentId: 'first-project',
      elementId: 'first-element',
      fillId: 'first-fill',
      now: '2026-01-02T03:04:05.000Z',
    });
    const second = createDefaultDocument({
      documentId: 'second-project',
      elementId: 'second-element',
      fillId: 'second-fill',
      now: '2026-01-03T03:04:05.000Z',
    });
    second.name = 'Second';
    await saveDocument(first);
    await saveDocument(second);
    expect((await loadActiveDocument())?.id).toBe('second-project');

    await setActiveProject('first-project');
    expect((await loadSavedProject('first-project')).id).toBe('first-project');
    expect((await loadActiveDocument())?.id).toBe('first-project');

    await deleteSavedProject('first-project');
    expect(await loadActiveDocument()).toBeNull();
    expect((await listSavedProjects()).map((project) => project.id)).toEqual(['second-project']);
  });
});
