import { createDefaultDocument } from '../model/defaults';
import type { WordWarpDocument } from '../model/types';
import { renderDocument2d } from '../render/fallback2d/renderer';
import { get2dContext } from '../render/surface';
import { layoutText } from '../text/layout';
import { ensureFontsForDocument } from '../text/fonts';
import { applyPresetToElement } from './library';
import {
  normalizePreviewText, PREVIEW_FALLBACK_TEXT, previewTextCandidates,
} from './preview-text';
import type { Preset } from './types';

/**
 * Thumbnails for the style library, rendered by the real pipeline.
 *
 * The cards used to show a CSS gradient built from a hand-written list of swatch colours, so they
 * only ever hinted at a preset's palette -- never its bevel, warp, stroke or glow, and nothing kept
 * the swatches honest when a preset's effects changed. Running the same renderer the canvas uses
 * means a card shows what applying the preset will actually do.
 */

/**
 * The document a card renders. Its size is the thumbnail's coordinate space, not its resolution:
 * preset effects carry absolute pixel sizes, so changing these numbers would change how every
 * style looks on its card. `PREVIEW_SCALE` is the knob for sharpness.
 */
const PREVIEW_WIDTH = 320;
const PREVIEW_HEIGHT = 220;

/**
 * The glyph size the preview effects were tuned against. Longer preview text shrinks from this
 * size so it fits, and multi-word text may take two lines to keep more of it readable.
 */
const PREVIEW_BASE_SIZE = 104;
const PREVIEW_MAX_WIDTH = 264;
const PREVIEW_MAX_HEIGHT_SINGLE = 118;
const PREVIEW_MAX_HEIGHT_DOUBLE = 136;
const PREVIEW_MIN_SIZE = 18;

/**
 * Supersampling factor for the raster, applied the same way the exporter applies its scale, so the
 * image is identical -- only denser.
 *
 * Sized for the rack's default card, which is 186 CSS px and so 372 device pixels on a 2x display:
 * 320 * 1.25 = 400 covers that with room to spare. Covering the largest step the size stepper
 * offers instead would want 1.8, and that was measured at 3.2x the render cost -- 130ms of blocked
 * main thread per card against 41ms, which the eye catches as scroll stutter now that a
 * three-across rack pulls half again as many cards into view at once. The two largest steps are
 * deliberately left to upscale a little; a 1x display stays sharp at every step either way.
 */
const PREVIEW_SCALE = 1.25;

/**
 * Rendering a preset costs a full effect stack, so hold onto the result: cards scroll in and out
 * of view constantly and typing changes only which word each card samples from the same cache.
 * The cache is keyed by both the style and the word it renders, and bounded because a long
 * writing session would otherwise keep one bitmap per word per style.
 */
const MAX_CACHE_ENTRIES = 240;
const cache = new Map<string, string>();
// Concurrent calls for the same style and word share one render instead of rasterising twice.
const inflight = new Map<string, Promise<string | undefined>>();

function cacheKey(presetId: string, previewText: string): string {
  return `${presetId}\u0000${normalizePreviewText(previewText)}`;
}

export function getCachedPresetPreview(
  preset: Preset,
  previewText = PREVIEW_FALLBACK_TEXT,
): string | undefined {
  return cache.get(cacheKey(preset.id, previewText));
}

/**
 * Synchronous thumbnail render. Private on purpose: it must only ever run through
 * `renderPresetPreviewAsync`, which waits for bundled fonts first -- a direct call here could
 * cache a fallback-glyph thumbnail that the cache then serves forever.
 */
function renderPresetPreview(doc: WordWarpDocument, key: string): string | undefined {
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PREVIEW_WIDTH * PREVIEW_SCALE);
    canvas.height = Math.round(PREVIEW_HEIGHT * PREVIEW_SCALE);
    const context = get2dContext(canvas);
    renderDocument2d(context, doc, { scale: PREVIEW_SCALE });
    const url = canvas.toDataURL('image/png');
    cache.set(key, url);
    if (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return url;
  } catch {
    // A preview is decoration; if this environment cannot rasterise one, the card keeps its
    // swatch placeholder rather than taking the panel down with it.
    return undefined;
  }
}

/**
 * Font-aware thumbnail render: a preset that sets a bundled font must not render before the face
 * is registered, or the cache would hold a fallback-glyph thumbnail forever. Never rejects --
 * like the sync renderer it replaces, a failure just keeps the swatch placeholder.
 */
export async function renderPresetPreviewAsync(
  preset: Preset,
  previewText = PREVIEW_FALLBACK_TEXT,
): Promise<string | undefined> {
  const normalized = normalizePreviewText(previewText);
  const key = cacheKey(preset.id, normalized);
  const hit = cache.get(key);
  if (hit) return hit;
  let render = inflight.get(key);
  if (!render) {
    // Defer the body to a microtask: an async IIFE runs synchronously until its first await, so
    // a synchronous throw from previewDocument would resolve the promise and run the finally's
    // delete BEFORE inflight.set stored anything -- caching a permanent undefined for the preset.
    render = Promise.resolve().then(async () => {
      try {
        const doc = previewDocument(preset, normalized);
        await ensureFontsForDocument(doc);
        fitPreviewText(doc);
        return renderPresetPreview(doc, key);
      } catch {
        return undefined;
      } finally {
        inflight.delete(key);
      }
    });
    inflight.set(key, render);
  }
  return render;
}

function previewDocument(preset: Preset, previewText: string): WordWarpDocument {
  const value = createDefaultDocument({ now: '1970-01-01T00:00:00.000Z' });
  value.canvas = {
    ...value.canvas,
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
    background: null,
    autoFit: false,
    exportPadding: 0,
  };
  const element = value.elements[0];
  if (element?.type === 'text') {
    element.text = previewText;
    element.name = previewText;
    element.layout = {
      ...element.layout,
      size: PREVIEW_BASE_SIZE,
      lineHeight: 1,
      letterSpacing: -0.02,
    };
    element.transform = {
      ...element.transform,
      x: PREVIEW_WIDTH / 2,
      y: PREVIEW_HEIGHT / 2,
      rotation: 0,
      skewX: 0,
    };
    // The warp comes with the preset, so a warped style reads as warped on the card.
    applyPresetToElement(element, preset);
  }
  return value;
}

/**
 * Size the sample word to the card.
 *
 * The preview document stays at the 320x220 coordinate space the effects were authored for, so
 * the same stroke, bevel and glow pixel widths appear on every card. Only the type size moves:
 * the single-line and balanced two-line layouts are both measured at the reference size and the
 * one that permits the larger final size wins. Measuring the laid-out text through the same
 * `layoutText` the renderer uses keeps the fit correct for whichever font the platform resolves.
 */
function fitPreviewText(doc: WordWarpDocument): void {
  const element = doc.elements[0];
  if (element?.type !== 'text') return;

  const measureCanvas = document.createElement('canvas');
  const context = get2dContext(measureCanvas);
  const original = element.text;
  let bestText = original;
  let bestSize = 0;
  let bestLines = 1;

  for (const candidate of previewTextCandidates(original)) {
    const lines = candidate.split('\n').length;
    element.text = candidate;
    element.layout.size = PREVIEW_BASE_SIZE;
    element.layout.lineHeight = lines > 1 ? 0.92 : 1;
    const bounds = layoutText(context, element).bounds;
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    const maxHeight = lines > 1 ? PREVIEW_MAX_HEIGHT_DOUBLE : PREVIEW_MAX_HEIGHT_SINGLE;
    const scale = Math.min(
      1,
      PREVIEW_MAX_WIDTH / bounds.width,
      maxHeight / bounds.height,
    );
    const size = Math.max(PREVIEW_MIN_SIZE, PREVIEW_BASE_SIZE * scale);
    if (size > bestSize) {
      bestSize = size;
      bestText = candidate;
      bestLines = lines;
    }
  }

  element.text = bestText;
  element.layout.size = bestSize > 0 ? roundToHalf(bestSize) : PREVIEW_BASE_SIZE;
  element.layout.lineHeight = bestLines > 1 ? 0.92 : 1;
}

function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}
