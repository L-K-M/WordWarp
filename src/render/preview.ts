import type { WordWarpDocument } from '../model/types';
import type { RenderResult } from './contracts';
import { renderDocument2d } from './fallback2d/renderer';
import { WebGlPresenter } from './gl/presenter';
import { get2dContext } from './surface';

export type PreviewMode = 'full' | 'editing' | 'dragging';
const INTERACTIVE_PIXELS = 400 * 210;

export class PreviewRenderer {
  readonly backend: 'webgl2' | 'canvas2d';
  private readonly target: HTMLCanvasElement;
  private readonly staging: OffscreenCanvas | HTMLCanvasElement;
  private readonly stagingContext: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private readonly presenter: WebGlPresenter | null;
  private readonly fallbackContext: CanvasRenderingContext2D | null;

  constructor(target: HTMLCanvasElement) {
    this.target = target;
    this.staging = createStagingCanvas();
    this.stagingContext = get2dContext(this.staging);

    // Both branches assign, so an initialiser here would only ever be discarded.
    // The probe runs on a throwaway canvas: a WebGL context that dies after
    // creation (blacklisted driver, shader-compile failure) taints the canvas's
    // context mode — getContext('2d') then returns null and the fallback is gone.
    let presenter: WebGlPresenter | null;
    try {
      const probe = new WebGlPresenter(document.createElement('canvas'));
      probe.dispose();
      presenter = new WebGlPresenter(target);
    } catch {
      presenter = null;
    }
    this.presenter = presenter;
    this.fallbackContext = presenter ? null : target.getContext('2d', { alpha: true });
    if (!presenter && !this.fallbackContext) throw new Error('No supported canvas renderer is available');
    this.backend = presenter ? 'webgl2' : 'canvas2d';
  }

  render(document: WordWarpDocument, mode: PreviewMode = 'full'): RenderResult {
    const { width, height } = document.canvas;
    // Budget the working surface independently of zoom and foldable display size.
    // A 1200 × 630 document uses 400 × 210 while editing. Keep the same logical
    // viewport and element frames for hit testing and the full-resolution pass.
    const scale = mode === 'full' ? 1 : Math.min(1, Math.sqrt(INTERACTIVE_PIXELS / (width * height)));
    const pixelsWide = Math.ceil(width * scale);
    const pixelsHigh = Math.ceil(height * scale);
    resizeCanvas(this.target, pixelsWide, pixelsHigh);
    resizeCanvas(this.staging, pixelsWide, pixelsHigh);
    const result = renderDocument2d(this.stagingContext, document, { scale });
    if (this.presenter) {
      this.presenter.present(this.staging);
    } else if (this.fallbackContext) {
      this.fallbackContext.setTransform(1, 0, 0, 1, 0, 0);
      this.fallbackContext.clearRect(0, 0, this.target.width, this.target.height);
      this.fallbackContext.drawImage(this.staging, 0, 0);
    }
    return result;
  }

  dispose(): void {
    this.presenter?.dispose();
  }
}

function createStagingCanvas(): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(1, 1);
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
}

function resizeCanvas(canvas: OffscreenCanvas | HTMLCanvasElement, width: number, height: number): void {
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
}
