import { documentAnimationDuration, evaluateDocumentAtTime, hasEnabledAnimationTracks } from '../animation/evaluate';
import { roundOutBounds, unionBounds, type Bounds } from '../geometry/bounds';
import type { WordWarpDocument } from '../model/types';
import { createCanvasSurface, get2dContext } from '../render/surface';
import { ensureFontsForDocument } from '../text/fonts';

import { encodeApng, encodeGif } from './animation-codec';
import { planAnimationFrames } from './animation-budget';
import { getExportBounds, validateExportSize } from './bounds';
import { renderRgbaOnSurface } from './render-png';

export type AnimationFormat = 'apng' | 'gif';
export type AnimationPhase = 'rendering' | 'encoding';

export interface AnimationRunOptions {
  format: AnimationFormat;
  fps?: number;
  scale?: number;
  /** 0..1 over the whole job; rendering fills 0..0.9 and encoding completes the rest. */
  onProgress?: (progress: number) => void;
  onPhase?: (phase: AnimationPhase) => void;
  signal?: AbortSignal;
}

export interface AnimationRunResult {
  bytes: Uint8Array;
  width: number;
  height: number;
  frameCount: number;
  fps: number;
  requestedFps: number;
  reduced: boolean;
}

/** Thrown when the caller aborted an export; the app treats it as a quiet cancellation. */
export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled');
    this.name = 'AbortError';
  }
}

export function isExportCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Render and encode one animated export.
 *
 * This is shared by the animation worker and the direct fallback path used by native hosts and
 * browsers without module workers, so both produce the same bytes from the same document.
 * Rendering accounts for 90% of the reported progress because the encoders do not expose their
 * own progress; the encoding phase is announced separately so the UI can say what is happening
 * instead of sitting at 98%.
 */
export async function runAnimationExport(
  document: WordWarpDocument,
  options: AnimationRunOptions,
): Promise<AnimationRunResult> {
  if (options.signal?.aborted) throw new ExportCancelledError();
  const requestedFps = options.fps ?? 12;
  if (!Number.isFinite(requestedFps)) throw new Error('Animation FPS must be a finite number');
  const fps = Math.min(30, Math.max(1, Math.round(requestedFps)));
  const scale = options.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Animation scale must be positive');
  const duration = documentAnimationDuration(document);
  if (duration > 30) throw new Error('Animation loops longer than 30 seconds cannot be exported yet');

  // The worker has its own font set, so the bundled faces must be registered before any frame is
  // measured or drawn. Native hosts use the window's set through the same call.
  await ensureFontsForDocument(document);
  if (options.signal?.aborted) throw new ExportCancelledError();

  const plan = planAnimationFrames(duration, fps, (candidate) => {
    const measured = measureAnimationBounds(document, candidate);
    return { ...validateExportSize(measured, scale), bounds: measured };
  });
  const { frameCount } = plan;
  const { width, height, bounds } = plan.size;
  const frames: ArrayBuffer[] = [];

  options.onPhase?.('rendering');
  for (let frame = 0; frame < frameCount; frame += 1) {
    if (options.signal?.aborted) throw new ExportCancelledError();
    const evaluated = evaluateDocumentAtTime(document, frame / frameCount);
    const rendered = renderRgbaOnSurface(evaluated, scale, () => createCanvasSurface(1, 1), bounds);
    // `renderRgbaOnSurface` allocates each frame's buffer at exactly the output size and keeps no
    // reference to it, so it can be transferred to the worker as-is.
    frames.push(rendered.pixels.buffer);
    options.onProgress?.(((frame + 1) / frameCount) * RENDERING_SHARE);
    await yieldToBrowser();
  }

  if (options.signal?.aborted) throw new ExportCancelledError();
  options.onPhase?.('encoding');
  options.onProgress?.(RENDERING_SHARE);
  const delays = frameDelays(options.format, duration, frameCount);
  const bytes = options.format === 'apng'
    ? encodeApng(frames, width, height, delays)
    : encodeGif(frames, width, height, delays);
  if (options.signal?.aborted) throw new ExportCancelledError();
  options.onProgress?.(1);
  return {
    bytes,
    width,
    height,
    frameCount,
    fps: plan.fps,
    requestedFps: plan.requestedFps,
    reduced: plan.reduced,
  };
}

export const RENDERING_SHARE = 0.9;

function measureAnimationBounds(document: WordWarpDocument, frameCount: number): Bounds {
  const surface = createCanvasSurface(1, 1);
  const context = get2dContext(surface, true);
  // A still document evaluates to itself on every frame, so measure its bounds once rather than
  // repeating layout for every identical frame.
  if (!hasEnabledAnimationTracks(document)) {
    return roundOutBounds(getExportBounds(document, context));
  }
  let bounds: Bounds | null = null;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const evaluated = evaluateDocumentAtTime(document, frame / frameCount);
    bounds = unionBounds(bounds, getExportBounds(evaluated, context));
  }
  return roundOutBounds(bounds ?? getExportBounds(document, context));
}

function frameDelays(format: AnimationFormat, duration: number, frameCount: number): number[] {
  const unitsPerSecond = format === 'gif' ? 100 : 1000;
  const unitMilliseconds = 1000 / unitsPerSecond;
  const totalUnits = Math.max(frameCount, Math.round(duration * unitsPerSecond));
  return Array.from({ length: frameCount }, (_, frame) => {
    const start = Math.round((frame * totalUnits) / frameCount);
    const end = Math.round(((frame + 1) * totalUnits) / frameCount);
    return Math.max(unitMilliseconds, (end - start) * unitMilliseconds);
  });
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}
