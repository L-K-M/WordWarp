import { renderPngOnSurface, type RenderedPng } from './render-png';
import { createId } from '../lib/id';
import type { WordWarpDocument } from '../model/types';
import type { ExportWorkerResponse } from '../workers/protocol';

export interface PngExport extends RenderedPng {
  blob: Blob;
  filename: string;
}

/** The worker never received any work, so trying the main-thread renderer is safe. */
class WorkerStartError extends Error {}

export async function exportPng(document: WordWarpDocument, scale = 2): Promise<PngExport> {
  const rendered = await renderPng(document, scale);
  const buffer = new Uint8Array(rendered.bytes).buffer;
  return {
    ...rendered,
    blob: new Blob([buffer], { type: 'image/png' }),
    filename: `${safeFilename(document.name)}.png`,
  };
}

export function downloadPng(result: PngExport): void {
  const url = URL.createObjectURL(result.blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function renderPng(document: WordWarpDocument, scale: number): Promise<RenderedPng> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return renderPngOnSurface(document, scale, () => documentCanvas());
  }
  let worker: Worker;
  try {
    worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), {
      type: 'module',
      name: 'wordwarp-export',
    });
  } catch {
    // A blocked or unsupported module worker failed before any work began; the main-thread
    // renderer is the fallback for that capability case only.
    return renderPngOnSurface(document, scale, () => documentCanvas());
  }
  try {
    return await exportInWorker(worker, document, scale);
  } catch (error) {
    if (error instanceof WorkerStartError) {
      return renderPngOnSurface(document, scale, () => documentCanvas());
    }
    throw error;
  }
}

async function exportInWorker(
  worker: Worker,
  document: WordWarpDocument,
  scale: number,
): Promise<RenderedPng> {
  const id = createId();
  return await new Promise<RenderedPng>((resolve, reject) => {
    let settled = false;
    let started = false;
    const timeout = globalThis.setTimeout(() => {
      finish(() => reject(new Error('PNG export timed out')));
    }, 60_000);
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeout);
      worker.terminate();
      complete();
    };
    const failWorker = (message: string) => {
      finish(() => reject(started ? new Error(message) : new WorkerStartError(message)));
    };
    worker.onmessage = (event: MessageEvent<ExportWorkerResponse>) => {
      if (settled) return;
      const message = event.data;
      if (message.id !== id) return;
      started = true;
      if (message.type === 'export-ready') return;
      finish(() => {
        if (message.type === 'export-error') {
          if (message.stack) console.error(message.stack);
          reject(new Error(message.message));
        } else {
          resolve({
            bytes: new Uint8Array(message.bytes),
            width: message.width,
            height: message.height,
          });
        }
      });
    };
    worker.onerror = (event) => {
      failWorker(event.message || 'PNG export worker failed');
    };
    worker.onmessageerror = () => {
      failWorker('PNG export worker returned an unreadable response');
    };
    try {
      worker.postMessage({ type: 'export-png', id, document, scale });
    } catch (error) {
      finish(() => reject(new WorkerStartError('The export worker could not be started', { cause: error })));
    }
  });
}

function documentCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
}

function safeFilename(name: string): string {
  const cleaned = name.trim().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'wordwarp';
}
