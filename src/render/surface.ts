import type { TextContext } from '../text/layout';

export type CanvasSurface = OffscreenCanvas | HTMLCanvasElement;

/** Conservative 2D canvas backing-store limits shared by the export validator and intermediate surfaces. */
export const CANVAS_SIDE_LIMIT = 16_384;
export const CANVAS_AREA_LIMIT = 67_108_864;

interface Canvas2dProvider {
  getContext(
    contextId: '2d',
    options?: CanvasRenderingContext2DSettings,
  ): TextContext | null;
}

export function createCanvasSurface(width: number, height: number): CanvasSurface {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function get2dContext(surface: CanvasSurface, readFrequently = false): TextContext {
  const context = (surface as Canvas2dProvider).getContext('2d', {
    alpha: true,
    willReadFrequently: readFrequently,
  });
  if (!context) throw new Error('Canvas2D context is unavailable');
  return context;
}
