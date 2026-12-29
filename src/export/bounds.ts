import { expandBounds, roundOutBounds, unionBounds, type Bounds } from '../geometry/bounds';
import type { TextContext } from '../text/layout';
import type { WordWarpDocument } from '../model/types';
import { effectContributesPixels, effectStackReach, measureElement } from '../render/fallback2d/renderer';

export function getExportBounds(document: WordWarpDocument, context: TextContext): Bounds {
  const fullCanvas: Bounds = { x: 0, y: 0, width: document.canvas.width, height: document.canvas.height };
  if (!document.canvas.autoFit || document.canvas.background) return fullCanvas;

  let content: Bounds | null = null;
  for (const element of document.elements) {
    if (!element.visible || element.opacity <= 0) continue;
    // A shadow that extends to the canvas edge is defined in canvas coordinates, not around the
    // element. Cropping to the artwork plus its reach would turn that diagonal into a huge box
    // around the word (and cut the shadow before the real canvas edge), so keep the whole canvas.
    if (element.effects.some((effect) => (
      effect.kind === 'longShadow' && effect.length === 'toEdge' && effectContributesPixels(effect)
    ))) return fullCanvas;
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
  if (width > 16384 || height > 16384 || width * height > 67_108_864) {
    throw new Error('This export exceeds the current single-canvas limit');
  }
  return { width, height };
}
