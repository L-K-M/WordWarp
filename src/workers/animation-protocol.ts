import type { AnimationFormat, AnimationPhase } from '../export/animation-run';
import type { WordWarpDocument } from '../model/types';

export interface AnimationWorkerRequest {
  type: 'export-animation';
  id: string;
  document: WordWarpDocument;
  format: AnimationFormat;
  fps?: number;
  scale?: number;
}

export type AnimationWorkerResponse =
  | { type: 'animation-ready'; id: string }
  | { type: 'animation-progress'; id: string; progress: number; phase: AnimationPhase }
  | {
    type: 'animation-complete';
    id: string;
    bytes: ArrayBuffer;
    width: number;
    height: number;
    frameCount: number;
    fps: number;
    requestedFps: number;
    reduced: boolean;
  }
  | { type: 'animation-error'; id: string; message: string; stack?: string };
