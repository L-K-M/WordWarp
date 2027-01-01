import type { DocumentStore } from '../state/document-store';
import { saveDocument } from './database';

export interface AutosaveController {
  flush: () => Promise<void>;
  stop: () => void;
}

export interface AutosaveOptions {
  /** Delay before the first retry after a failed write, in milliseconds. */
  retryDelay?: number;
  onSaved?: () => void;
}

const MAX_RETRY_DELAY = 30_000;
const MIN_RETRY_DELAY = 1_000;

export function startAutosave(
  store: DocumentStore,
  onError?: (error: unknown) => void,
  delay = 2000,
  options: AutosaveOptions = {},
): AutosaveController {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let latest = store.getState().document;
  const savedRevisions = new Map([[latest.id, latest.meta.modified]]);
  let saving = Promise.resolve();
  let activeFlush: Promise<void> | null = null;
  let dirty = false;
  let stopped = false;
  let retryCount = 0;
  let lastErrorSignature: string | null = null;

  const reportError = (error: unknown) => {
    const signature = error instanceof Error ? error.message : String(error);
    if (signature === lastErrorSignature) return;
    lastErrorSignature = signature;
    onError?.(error);
  };

  const retryWait = () => options.retryDelay
    ?? Math.min(Math.max(delay, MIN_RETRY_DELAY) * 2 ** retryCount, MAX_RETRY_DELAY);

  function scheduleRetry() {
    if (stopped) return;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(flushSafely, retryWait());
    retryCount += 1;
  }

  const drain = async () => {
    while (true) {
      if (timeout) clearTimeout(timeout);
      timeout = null;
      if (!dirty) {
        await saving;
        if (!dirty) return;
        continue;
      }
      const snapshot = latest;
      dirty = false;
      const operation = saving.then(async () => {
        await saveDocument(snapshot, savedRevisions.get(snapshot.id) ?? snapshot.meta.modified);
        savedRevisions.set(snapshot.id, snapshot.meta.modified);
        retryCount = 0;
        lastErrorSignature = null;
        options.onSaved?.();
      });
      saving = operation.catch(() => undefined);
      try {
        await operation;
      } catch (error) {
        dirty = true;
        reportError(error);
        scheduleRetry();
        throw error;
      }
    }
  };
  const flush = (): Promise<void> => {
    if (activeFlush) return activeFlush;
    const operation = drain();
    activeFlush = operation;
    const clear = () => {
      if (activeFlush === operation) activeFlush = null;
    };
    void operation.then(clear, clear);
    return operation;
  };
  function flushSafely() {
    void flush().catch(() => undefined);
  }
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.document === previous.document) return;
    if (state.document.id !== previous.document.id && !savedRevisions.has(state.document.id)) {
      savedRevisions.set(state.document.id, state.document.meta.modified);
    }
    latest = state.document;
    dirty = true;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(flushSafely, delay);
  });
  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushSafely();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', flushSafely);
  return {
    flush,
    stop: () => {
      if (stopped) return;
      stopped = true;
      unsubscribe();
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }
      flushSafely();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', flushSafely);
    },
  };
}
