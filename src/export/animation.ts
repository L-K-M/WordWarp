import { createId } from '../lib/id';
import type { WordWarpDocument } from '../model/types';
import type { AnimationWorkerRequest, AnimationWorkerResponse } from '../workers/animation-protocol';

import {
  ExportCancelledError,
  isExportCancelled,
  runAnimationExport,
  type AnimationFormat,
  type AnimationPhase,
  type AnimationRunResult,
} from './animation-run';
import { exportFilename } from './filename';

export { isExportCancelled };

export interface AnimationExportOptions {
  format: AnimationFormat;
  fps?: number;
  scale?: number;
  /** 0..1 over the whole job; rendering fills 0..0.9 and encoding completes the rest. */
  onProgress?: (progress: number) => void;
  /** Reported when the exporter moves from rendering frames to encoding them. */
  onPhase?: (phase: AnimationPhase) => void;
  /** Abort to stop an export. A running worker is terminated immediately. */
  signal?: AbortSignal;
  /** Custom native URL schemes cannot create module workers. Encoding semantics stay shared. */
  useWorker?: boolean;
}

export interface AnimationExport {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  frameCount: number;
  /** Rate the frames were sampled at, which the frame budget may have lowered. */
  fps: number;
  /** Rate that was asked for, so a reduction can be reported against it. */
  requestedFps: number;
  /**
   * Whether the frame budget, rather than the caller, decided the rate.
   *
   * This is the signal to report a reduction on -- not `fps < requestedFps`. Frame counts are
   * whole numbers, so a loop whose length does not divide evenly lands just under the requested
   * rate on rounding alone: 2.1 s at 12 fps is 25 frames at 11.9 fps with nothing reduced.
   */
  reduced: boolean;
}

export async function exportAnimation(
  document: WordWarpDocument,
  options: AnimationExportOptions,
): Promise<AnimationExport> {
  if (options.signal?.aborted) throw new ExportCancelledError();
  const result = await runExport(document, options);
  const mime = options.format === 'apng' ? 'image/apng' : 'image/gif';
  const extension = options.format;
  return {
    blob: new Blob([new Uint8Array(result.bytes).buffer], { type: mime }),
    filename: exportFilename(document, extension),
    width: result.width,
    height: result.height,
    frameCount: result.frameCount,
    fps: result.fps,
    requestedFps: result.requestedFps,
    reduced: result.reduced,
  };
}

/** The worker never received any work, so trying the direct renderer is safe. */
class WorkerStartError extends Error {}

async function runExport(
  document: WordWarpDocument,
  options: AnimationExportOptions,
): Promise<AnimationRunResult> {
  if (
    options.useWorker === false
    || typeof Worker === 'undefined'
    || typeof OffscreenCanvas === 'undefined'
  ) {
    return runAnimationExport(document, options);
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL('../workers/animation.worker.ts', import.meta.url), {
      type: 'module',
      name: 'wordwarp-animation',
    });
  } catch {
    return runAnimationExport(document, options);
  }

  try {
    return await encodeInWorker(worker, document, options);
  } catch (error) {
    if (error instanceof WorkerStartError) return runAnimationExport(document, options);
    throw error;
  }
}

async function encodeInWorker(
  worker: Worker,
  document: WordWarpDocument,
  options: AnimationExportOptions,
): Promise<AnimationRunResult> {
  const id = createId();
  return await new Promise<AnimationRunResult>((resolve, reject) => {
    let settled = false;
    let started = false;
    let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) globalThis.clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abort);
      worker.terminate();
      complete();
    };
    const abort = () => finish(() => reject(new ExportCancelledError()));
    // Only silence is an error: a long render that keeps reporting progress may take as long as it
    // needs, while a stalled worker still times out after two minutes without a message.
    const resetTimeout = () => {
      if (timeout !== undefined) globalThis.clearTimeout(timeout);
      timeout = globalThis.setTimeout(() => {
        finish(() => reject(new Error('Animation export timed out')));
      }, 120_000);
    };
    const failWorker = (message: string) => {
      finish(() => reject(started ? new Error(message) : new WorkerStartError(message)));
    };
    resetTimeout();
    if (options.signal?.aborted) {
      finish(() => reject(new ExportCancelledError()));
      return;
    }
    options.signal?.addEventListener('abort', abort, { once: true });

    worker.onmessage = (event: MessageEvent<AnimationWorkerResponse>) => {
      if (settled) return;
      const message = event.data;
      if (message.id !== id) return;
      started = true;
      if (message.type === 'animation-ready') return;
      if (message.type === 'animation-progress') {
        resetTimeout();
        options.onPhase?.(message.phase);
        options.onProgress?.(message.progress);
        return;
      }
      if (message.type === 'animation-error') {
        if (message.stack) console.error(message.stack);
        finish(() => reject(new Error(message.message)));
        return;
      }
      finish(() => resolve({
        bytes: new Uint8Array(message.bytes),
        width: message.width,
        height: message.height,
        frameCount: message.frameCount,
        fps: message.fps,
        requestedFps: message.requestedFps,
        reduced: message.reduced,
      }));
    };
    worker.onerror = (event) => {
      failWorker(event.message || 'Animation worker failed');
    };
    worker.onmessageerror = () => {
      failWorker('Animation worker returned an unreadable response');
    };
    try {
      const request: AnimationWorkerRequest = {
        type: 'export-animation',
        id,
        document,
        format: options.format,
        fps: options.fps,
        scale: options.scale,
      };
      worker.postMessage(request);
    } catch (error) {
      finish(() => reject(new WorkerStartError('The animation worker could not be started', { cause: error })));
    }
  });
}

export function downloadAnimation(result: AnimationExport): void {
  const url = URL.createObjectURL(result.blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

