import type { WordWarpDocument } from '../model/types';

/**
 * The layer to select once the one `selectedId` names is gone from `after`.
 *
 * The selection is not part of the document, so it is not undone with it. Undo of Add Text or
 * Duplicate removes the selected layer; pointing at the layer that sits where it was keeps the
 * inspector and the layer commands on a real layer. As Delete does in the native bridge, the
 * layer before it is preferred: Undo of Add Text lands on the layer it was added after, and Undo
 * of Duplicate on the one it was copied from. A replaced document has no "where it was", so its
 * first layer is selected. With no layer left, nothing is.
 */
export function keepSelection(
  selectedId: string | null,
  before: WordWarpDocument,
  after: WordWarpDocument,
): string | null {
  if (selectedId === null) return null;
  if (after.elements.some((element) => element.id === selectedId)) return selectedId;
  if (after.id !== before.id) return after.elements[0]?.id ?? null;
  const index = before.elements.findIndex((element) => element.id === selectedId);
  return after.elements[index - 1]?.id ?? after.elements[Math.max(index, 0)]?.id ?? null;
}

/**
 * The selected layer, followed through the changes made to the document underneath it.
 *
 * `keepSelection` alone moves the selection to a neighbour when Undo removes its layer, and Redo
 * would leave it there. Each move is remembered here, so Redo selects the layer again, as the
 * state before the Undo had it, unless another layer was chosen in the meantime.
 */
export class SelectionTracker {
  private selected: string | null;
  /** Each layer the selection had to leave, oldest first, with the layer chosen instead. */
  private readonly left: { id: string | null; instead: string | null }[] = [];

  constructor(selected: string | null) {
    this.selected = selected;
  }

  get id(): string | null {
    return this.selected;
  }

  /** A layer was chosen on purpose, or none; the layers left behind are no longer owed. */
  select(id: string | null): void {
    this.left.length = 0;
    this.selected = id;
  }

  /** Reports that the document changed from `before` to `after`; returns what is selected now. */
  documentChanged(before: WordWarpDocument, after: WordWarpDocument): string | null {
    // Only Redo brings a layer back, and Redo cannot reach into a document that was replaced.
    if (after.id !== before.id) this.left.length = 0;
    // `select` empties the list, so while it has entries the selection is still the last stand-in.
    const last = this.left.at(-1);
    if (last?.id && after.elements.some((element) => element.id === last.id)) {
      this.left.pop();
      this.selected = last.id;
      return this.selected;
    }
    const next = keepSelection(this.selected, before, after);
    if (next !== this.selected) {
      this.left.push({ id: this.selected, instead: next });
      this.selected = next;
    }
    return this.selected;
  }
}
