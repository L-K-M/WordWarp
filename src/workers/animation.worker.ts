import { runAnimationExport, type AnimationPhase } from '../export/animation-run';
import type { AnimationWorkerRequest, AnimationWorkerResponse } from './animation-protocol';

interface WorkerScope {
  onmessage: ((event: MessageEvent<AnimationWorkerRequest>) => void) | null;
  postMessage: (message: AnimationWorkerResponse, transfer?: Transferable[]) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data;
  // Tell the page this script actually loaded; an error before this is a load failure and can
  // safely fall back to the direct renderer.
  scope.postMessage({ type: 'animation-ready', id: request.id });
  let phase: AnimationPhase = 'rendering';
  let progress = 0;
  void runAnimationExport(request.document, {
    format: request.format,
    fps: request.fps,
    scale: request.scale,
    onPhase: (next) => {
      phase = next;
      scope.postMessage({ type: 'animation-progress', id: request.id, progress, phase });
    },
    onProgress: (next) => {
      progress = next;
      scope.postMessage({ type: 'animation-progress', id: request.id, progress, phase });
    },
  })
    .then((result) => {
      if (result.bytes.byteOffset !== 0 || result.bytes.byteLength !== result.bytes.buffer.byteLength) {
        throw new Error('Animation bytes do not fill their buffer');
      }
      const bytes = result.bytes.buffer as ArrayBuffer;
      scope.postMessage(
        {
          type: 'animation-complete',
          id: request.id,
          bytes,
          width: result.width,
          height: result.height,
          frameCount: result.frameCount,
          fps: result.fps,
          requestedFps: result.requestedFps,
          reduced: result.reduced,
        },
        [bytes],
      );
    })
    .catch((error: unknown) => {
      scope.postMessage({
        type: 'animation-error',
        id: request.id,
        message: error instanceof Error ? error.message : 'Animation export failed',
        stack: error instanceof Error ? error.stack : undefined,
      });
    });
};
