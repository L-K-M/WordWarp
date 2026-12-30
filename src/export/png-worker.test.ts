import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultDocument } from '../model/defaults';
import type { ExportWorkerRequest, ExportWorkerResponse } from '../workers/protocol';
import { exportPng } from './png';
import { renderPngOnSurface } from './render-png';
import type * as RenderPngModule from './render-png';

vi.mock('./render-png', async (importOriginal) => {
  const actual = await importOriginal<typeof RenderPngModule>();
  return { ...actual, renderPngOnSurface: vi.fn() };
});

class FakeWorker {
  static instances: FakeWorker[] = [];
  request: ExportWorkerRequest | undefined;
  terminated = false;
  onmessage: ((event: { data: ExportWorkerResponse }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(request: ExportWorkerRequest): void {
    this.request = request;
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: ExportWorkerResponse): void {
    this.onmessage?.({ data: message });
  }

  fail(message: string): void {
    this.onerror?.({ message });
  }
}

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvas', class OffscreenCanvasStub {});
  vi.mocked(renderPngOnSurface).mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function startExport() {
  const promise = exportPng(createDefaultDocument(), 1);
  const worker = FakeWorker.instances.at(-1);
  if (!worker || !worker.request) throw new Error('The export did not create a worker');
  return { promise, worker, id: worker.request.id };
}

describe('PNG worker lifecycle', () => {
  it('falls back to the main renderer when the worker fails before its first message', async () => {
    vi.mocked(renderPngOnSurface).mockResolvedValue({
      bytes: new Uint8Array([137, 80, 78, 71]),
      width: 12,
      height: 34,
    });
    const { promise, worker } = startExport();
    worker.fail('Failed to load module script');

    const result = await promise;
    expect(renderPngOnSurface).toHaveBeenCalledTimes(1);
    expect(result.width).toBe(12);
    expect(result.height).toBe(34);
    expect(worker.terminated).toBe(true);
  });

  it('keeps an error after the ready message as a failure', async () => {
    const { promise, worker, id } = startExport();
    worker.emit({ type: 'export-ready', id });
    worker.fail('Worker crashed after loading');

    await expect(promise).rejects.toThrow('Worker crashed after loading');
    expect(renderPngOnSurface).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
  });

  it('returns the worker image after the ready message', async () => {
    const { promise, worker, id } = startExport();
    worker.emit({ type: 'export-ready', id });
    worker.emit({
      type: 'export-complete',
      id,
      bytes: new Uint8Array([137, 80, 78, 71]).buffer,
      width: 1200,
      height: 630,
    });

    const result = await promise;
    expect(result.width).toBe(1200);
    expect(result.height).toBe(630);
    expect(renderPngOnSurface).not.toHaveBeenCalled();
  });
});
