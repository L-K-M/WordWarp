import type { ViewportPan } from '../geometry/viewport';
import { clampPan, clampZoom } from '../geometry/viewport';

export interface CanvasViewportMetrics {
  /** Viewport content-box centre in client coordinates, where the unwrapped artboard sits. */
  centerX: number;
  centerY: number;
  baseWidth: number;
  baseHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

/** Measure the artboard's unzoomed layout box and the centre it is centred around. */
export function measureCanvasViewport(
  viewport: HTMLElement,
  wrap: HTMLElement,
): CanvasViewportMetrics | null {
  const baseWidth = wrap.offsetWidth;
  const baseHeight = wrap.offsetHeight;
  if (baseWidth <= 0 || baseHeight <= 0) return null;
  const center = canvasViewportCenter(viewport);
  return {
    ...center,
    baseWidth,
    baseHeight,
    viewportWidth: viewport.clientWidth,
    viewportHeight: viewport.clientHeight,
  };
}

/** Centre of the grid content box, where `place-items: center` puts the unscaled artboard. */
export function canvasViewportCenter(viewport: HTMLElement): { centerX: number; centerY: number } {
  const rect = viewport.getBoundingClientRect();
  const styles = window.getComputedStyle(viewport);
  const paddingLeft = Number.parseFloat(styles.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(styles.paddingRight) || 0;
  const paddingTop = Number.parseFloat(styles.paddingTop) || 0;
  const paddingBottom = Number.parseFloat(styles.paddingBottom) || 0;
  const contentWidth = Math.max(0, viewport.clientWidth - paddingLeft - paddingRight);
  const contentHeight = Math.max(0, viewport.clientHeight - paddingTop - paddingBottom);
  return {
    centerX: rect.left + paddingLeft + contentWidth / 2,
    centerY: rect.top + paddingTop + contentHeight / 2,
  };
}

export function clampViewportPan(
  pan: ViewportPan,
  zoom: number,
  metrics: CanvasViewportMetrics,
): ViewportPan {
  return clampPan(
    pan,
    clampZoom(zoom),
    metrics.baseWidth,
    metrics.baseHeight,
    metrics.viewportWidth,
    metrics.viewportHeight,
  );
}
