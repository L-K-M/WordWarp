import { describe, expect, it } from 'vitest';

import { createDefaultDocument } from '../model/defaults';
import { readProjectFile } from './project-file';

const fixture = () => createDefaultDocument({
  documentId: 'file-document',
  elementId: 'file-element',
  fillId: 'file-fill',
  now: '2026-01-02T03:04:05.000Z',
});

describe('project files', () => {
  it('opens a saved project with a fresh identity', async () => {
    const source = fixture();
    const imported = await readProjectFile(new File([JSON.stringify(source)], 'warp.wordwarp', {
      type: 'application/json',
    }));

    expect(imported.id).not.toBe(source.id);
    expect(imported.name).toBe(source.name);
    expect(imported.elements).toEqual(source.elements);
  });

  it('explains a newer project file', async () => {
    const future = { ...fixture(), version: 99 };
    await expect(readProjectFile(new File([JSON.stringify(future)], 'future.wordwarp'))).rejects.toThrow(
      'newer version',
    );
  });

  it('rejects a file that is not a project', async () => {
    await expect(readProjectFile(new File(['not json'], 'notes.wordwarp'))).rejects.toThrow(
      'not a valid WordWarp project',
    );
    await expect(readProjectFile(new File(['{"not":"a project"}'], 'notes.wordwarp'))).rejects.toThrow(
      'not a valid WordWarp project',
    );
  });
});
