import { expandBounds, roundOutBounds, unionBounds, type Bounds } from '../geometry/bounds';
import type { TextContext } from '../text/layout';
import type { WordWarpDocument } from '../model/types';
import { effectStackReach, measureElement } from '../render/fallback2d/renderer';
import { CANVAS_AREA_LIMIT, CANVAS_SIDE_LIMIT } from '../render/surface';

export function getExportBounds(document: WordWarpDocument, context: TextContext): Bounds {
  const fullCanvas: Bounds = { x: 0, y: 0, width: document.canvas.width, height: document.canvas.height };
  if (!document.canvas.autoFit || document.canvas.background) return fullCanvas;

  let content: Bounds | null = null;
  for (const element of document.elements) {
    if (!element.visible || element.opacity <= 0) continue;
    let bounds = measureElement(context, element);
    if (!bounds) continue;
    const reach = effectStackReach(bounds, element.effects, document.canvas);
    bounds = expandBounds(bounds, reach);
    content = unionBounds(content, bounds);
  }

  if (!content) return fullCanvas;
  return roundOutBounds(expandBounds(content, document.canvas.exportPadding));
}

export function validateExportSize(bounds: Bounds, scale: number): { width: number; height: number } {
  const width = Math.ceil(bounds.width * scale);
  const height = Math.ceil(bounds.height * scale);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Export scale must be positive');
  if (width > CANVAS_SIDE_LIMIT || height > CANVAS_SIDE_LIMIT || width * height > CANVAS_AREA_LIMIT) {
    throw new Error('This export exceeds the current single-canvas limit');
  }
  return { width, height };
}
