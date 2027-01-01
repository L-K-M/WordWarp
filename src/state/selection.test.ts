import { describe, expect, it } from 'vitest';

import { createDefaultDocument, createDefaultTextElement } from '../model/defaults';
import type { WordWarpDocument } from '../model/types';
import { keepSelection, SelectionTracker } from './selection';

function document(id: string, ...layerIds: string[]): WordWarpDocument {
  return {
    ...createDefaultDocument({ documentId: id, now: '2026-01-02T03:04:05.000Z' }),
    elements: layerIds.map((layerId) => {
      const element = createDefaultTextElement(layerId);
      element.name = layerId;
      return element;
    }),
  };
}

describe('keepSelection', () => {
  it('keeps a layer that still exists, and nothing when nothing was selected', () => {
    expect(keepSelection('b', document('doc', 'a', 'b'), document('doc', 'a', 'b'))).toBe('b');
    expect(keepSelection('b', document('doc', 'a', 'b'), document('doc', 'b', 'c'))).toBe('b');
    expect(keepSelection(null, document('doc', 'a'), document('doc', 'a'))).toBeNull();
    expect(keepSelection(null, document('doc', 'a'), document('doc'))).toBeNull();
  });

  it('selects the layer before one that is removed at the end', () => {
    // Undo of Add Text: the layer it was added after.
    expect(keepSelection('c', document('doc', 'a', 'b', 'c'), document('doc', 'a', 'b'))).toBe('b');
  });

  it('selects the layer before one that is removed in the middle', () => {
    // Undo of Duplicate: the layer it was copied from.
    expect(keepSelection('b', document('doc', 'a', 'b', 'c'), document('doc', 'a', 'c'))).toBe('a');
  });

  it('selects the layer that takes the place of the first one', () => {
    expect(keepSelection('a', document('doc', 'a', 'b'), document('doc', 'b'))).toBe('b');
  });

  it('leaves nothing selected when the only layer is undone', () => {
    expect(keepSelection('a', document('doc', 'a'), document('doc'))).toBeNull();
  });

  it('selects the first layer of a new document', () => {
    // Nothing in a replaced document sits "where the old layer was", in or out of its layers.
    expect(keepSelection('b', document('one', 'a', 'b'), document('two', 'x', 'y'))).toBe('x');
    expect(keepSelection('b', document('one', 'a', 'b'), document('two', 'b', 'y'))).toBe('b');
    expect(keepSelection('b', document('one', 'a', 'b'), document('two'))).toBeNull();
  });
});

describe('SelectionTracker', () => {
  const withCopy = document('doc', 'a', 'copy');
  const withoutCopy = document('doc', 'a');

  it('returns to the layer Undo removed once Redo brings it back', () => {
    const tracker = new SelectionTracker('copy');
    expect(tracker.documentChanged(withCopy, withoutCopy)).toBe('a');
    expect(tracker.documentChanged(withoutCopy, withCopy)).toBe('copy');
    expect(tracker.id).toBe('copy');
  });

  it('follows several Undo steps back through as many Redo steps', () => {
    const tracker = new SelectionTracker('c');
    expect(tracker.documentChanged(document('doc', 'a', 'b', 'c'), document('doc', 'a', 'b'))).toBe('b');
    expect(tracker.documentChanged(document('doc', 'a', 'b'), document('doc', 'a'))).toBe('a');
    expect(tracker.documentChanged(document('doc', 'a'), document('doc'))).toBeNull();
    expect(tracker.documentChanged(document('doc'), document('doc', 'a'))).toBe('a');
    expect(tracker.documentChanged(document('doc', 'a'), document('doc', 'a', 'b'))).toBe('b');
    expect(tracker.documentChanged(document('doc', 'a', 'b'), document('doc', 'a', 'b', 'c'))).toBe('c');
  });

  it('stays on a layer chosen while the other one was gone', () => {
    const tracker = new SelectionTracker('copy');
    expect(tracker.documentChanged(withCopy, withoutCopy)).toBe('a');
    // Clicking the stand-in is a choice too: the list of layers owed is emptied.
    tracker.select('a');
    expect(tracker.documentChanged(withoutCopy, withCopy)).toBe('a');
  });

  it('does not return into a document that was replaced', () => {
    const tracker = new SelectionTracker('copy');
    expect(tracker.documentChanged(withCopy, withoutCopy)).toBe('a');
    // The same layer id in a restored file is not the layer Redo would have brought back.
    expect(tracker.documentChanged(withoutCopy, document('other', 'a', 'copy'))).toBe('a');
  });

  it('keeps a selection that is still valid through unrelated edits', () => {
    const tracker = new SelectionTracker('a');
    expect(tracker.documentChanged(withoutCopy, withCopy)).toBe('a');
    expect(tracker.documentChanged(withCopy, withoutCopy)).toBe('a');
    expect(tracker.documentChanged(withoutCopy, withCopy)).toBe('a');
    expect(tracker.id).toBe('a');
  });
});
