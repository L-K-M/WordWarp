import { expandBounds, roundOutBounds, unionBounds, type Bounds } from '../geometry/bounds';
import type { TextContext } from '../text/layout';
import type { Effect, WordWarpDocument } from '../model/types';
import { effectContributesPixels, effectStackReach, measureElement } from '../render/fallback2d/renderer';

export function getExportBounds(document: WordWarpDocument, context: TextContext): Bounds {
  const fullCanvas: Bounds = { x: 0, y: 0, width: document.canvas.width, height: document.canvas.height };
  if (!document.canvas.autoFit || document.canvas.background) return fullCanvas;

  let content: Bounds | null = null;
  let edgeCanvas: Bounds | null = null;
  for (const element of document.elements) {
    if (!element.visible || element.opacity <= 0) continue;
    let bounds = measureElement(context, element);
    if (!bounds) continue;
    if (hasExtendToEdgeShadow(element.effects)) {
      // The preview clips a to-edge shadow to the artboard, so its visible extent is exactly the
      // canvas. `effectStackReach` accounts for it with the canvas diagonal added on every side,
      // which would export a huge transparent margin and exceed the tiler's overlap limit at 2x.
      // Add the canvas without export padding so the shadow reaches the picture edge, and keep
      // other elements' padded reach in a separate union so they can still extend past it.
      edgeCanvas = unionBounds(edgeCanvas, fullCanvas);
      continue;
    }
    const reach = effectStackReach(bounds, element.effects, document.canvas);
    bounds = expandBounds(bounds, reach);
    content = unionBounds(content, bounds);
  }

  const paddedContent = content ? expandBounds(content, document.canvas.exportPadding) : null;
  const combined = unionBounds(edgeCanvas, paddedContent);
  if (!combined) return fullCanvas;
  return roundOutBounds(combined);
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
