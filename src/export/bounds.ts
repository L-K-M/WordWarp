import { expandBounds, intersectBounds, roundOutBounds, unionBounds, type Bounds } from '../geometry/bounds';
import type { TextContext } from '../text/layout';
import type { Effect, WordWarpDocument } from '../model/types';
import { effectContributesPixels, effectStackReach, measureElement } from '../render/fallback2d/renderer';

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
    // A to-edge long shadow runs to the canvas edge, which is also where the preview clips it.
    // `effectStackReach` accounts for that with the canvas diagonal added on every side, so
    // leaving the expanded bounds alone would export a huge transparent margin and, at 2x,
    // exceed the tiler's overlap limit. Keep this element's share inside the previewed canvas.
    if (hasExtendToEdgeShadow(element.effects)) {
      const visible = intersectBounds(bounds, fullCanvas);
      if (!visible) continue;
      bounds = visible;
    }
    content = unionBounds(content, bounds);
  }

  if (!content) return fullCanvas;
  return roundOutBounds(expandBounds(content, document.canvas.exportPadding));
}

function hasExtendToEdgeShadow(effects: Effect[]): boolean {
  return effects.some((effect) => (
    effectContributesPixels(effect)
    && effect.kind === 'longShadow'
    && effect.length === 'toEdge'
  ));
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
