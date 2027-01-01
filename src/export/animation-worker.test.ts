import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultDocument } from '../model/defaults';
import type { AnimationWorkerRequest, AnimationWorkerResponse } from '../workers/animation-protocol';
import { exportAnimation } from './animation';
import { runAnimationExport } from './animation-run';
import type * as AnimationRunModule from './animation-run';

vi.mock('./animation-run', async (importOriginal) => {
  const actual = await importOriginal<typeof AnimationRunModule>();
  return { ...actual, runAnimationExport: vi.fn() };
});

class FakeWorker {
  static instances: FakeWorker[] = [];
  request: AnimationWorkerRequest | undefined;
  terminated = false;
  onmessage: ((event: { data: AnimationWorkerResponse }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(request: AnimationWorkerRequest): void {
    this.request = request;
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: AnimationWorkerResponse): void {
    this.onmessage?.({ data: message });
  }

  fail(message: string): void {
    this.onerror?.({ message });
  }
}

const directResult = {
  bytes: new Uint8Array([4, 5, 6]),
  width: 10,
  height: 10,
  frameCount: 2,
  fps: 12,
  requestedFps: 12,
  reduced: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvas', class OffscreenCanvasStub {});
  vi.mocked(runAnimationExport).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function startExport(options: Parameters<typeof exportAnimation>[1] = { format: 'gif' }) {
  const promise = exportAnimation(createDefaultDocument(), options);
  const worker = FakeWorker.instances.at(-1);
  if (!worker || !worker.request) throw new Error('The export did not create a worker');
  return { promise, worker, id: worker.request.id };
}

describe('animation worker lifecycle', () => {
  it('resets the timeout on every progress message so a long render can finish', async () => {
    const { promise, worker, id } = startExport();
    const outcome = promise.then(
      (result) => ({ ok: true as const, result }),
      (error: unknown) => ({ ok: false as const, error }),
    );

    for (let step = 1; step <= 3; step += 1) {
      await vi.advanceTimersByTimeAsync(100_000);
      worker.emit({ type: 'animation-progress', id, progress: step / 4, phase: 'rendering' });
    }
    await vi.advanceTimersByTimeAsync(100_000);
    worker.emit({
      type: 'animation-complete',
      id,
      bytes: new Uint8Array([1, 2, 3]).buffer,
      width: 10,
      height: 10,
      frameCount: 2,
      fps: 12,
      requestedFps: 12,
      reduced: false,
    });

    const result = await outcome;
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.result.width).toBe(10);
    expect(worker.terminated).toBe(true);
  });

  it('still times out after two minutes of silence', async () => {
    const { promise, worker } = startExport();
    const outcome = promise.then(
      () => null,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(120_001);
    const error = await outcome;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Animation export timed out');
    expect(worker.terminated).toBe(true);
  });

  it('falls back to the direct renderer when the worker fails before its first message', async () => {
    vi.mocked(runAnimationExport).mockResolvedValue(directResult);
    const { promise, worker } = startExport({ format: 'apng' });
    worker.fail('Failed to load module script');

    const result = await promise;
    expect(runAnimationExport).toHaveBeenCalledTimes(1);
    expect(result.width).toBe(10);
    expect(result.filename).toBe('WordWarp.apng');
    expect(worker.terminated).toBe(true);
  });

  it('keeps an error after the ready message as a failure', async () => {
    const { promise, worker, id } = startExport();
    worker.emit({ type: 'animation-ready', id });
    worker.fail('Worker crashed after loading');

    await expect(promise).rejects.toThrow('Worker crashed after loading');
    expect(runAnimationExport).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
  });

  it('ignores a late progress message once the export has been cancelled', async () => {
    const controller = new AbortController();
    const onProgress = vi.fn();
    const onPhase = vi.fn();
    const { promise, worker, id } = startExport({ format: 'gif', signal: controller.signal, onProgress, onPhase });
    const outcome = promise.then(() => null, (error: unknown) => error);

    controller.abort();
    const error = await outcome;
    expect((error as Error).name).toBe('AbortError');
    expect(worker.terminated).toBe(true);

    worker.emit({ type: 'animation-progress', id, progress: 0.5, phase: 'rendering' });
    expect(onProgress).not.toHaveBeenCalled();
    expect(onPhase).not.toHaveBeenCalled();
  });
});
