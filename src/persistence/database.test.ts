import 'fake-indexeddb/auto';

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
