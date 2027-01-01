interface MotionTimelineProps {
  /** Whole document loop length in seconds, the least common multiple of its enabled tracks. */
  duration: number;
  /** Normalised loop time in [0, 1]. */
  time: number;
  onScrub: (time: number) => void;
  onExportFrame: () => void;
  exporting: boolean;
}

/**
 * The loop scrubber under the canvas.
 *
 * Normalised time matches the deterministic evaluator and export path, so the readout is the
 * real second of the loop while dragging never leaves the document's own duration. Scrubbing
 * pauses playback (handled by the caller) so the chosen frame stays on screen for export.
 */
export function MotionTimeline({ duration, time, onScrub, onExportFrame, exporting }: MotionTimelineProps) {
  const clampedTime = Math.min(1, Math.max(0, Number.isFinite(time) ? time : 0));
  const seconds = clampedTime * duration;
  const readout = `${seconds.toFixed(1)} / ${duration.toFixed(1)} s`;
  return (
    <div className="motion-strip" role="group" aria-label="Animation timeline">
      <label className="motion-scrubber">
        <span className="motion-label">Time</span>
        <input
          className="goo-range"
          type="range"
          min="0"
          max="1"
          step="0.001"
          value={clampedTime}
          aria-label="Animation time"
          aria-valuetext={`${seconds.toFixed(1)} of ${duration.toFixed(1)} seconds`}
          onChange={(event) => onScrub(Number(event.target.value))}
        />
      </label>
      <output className="jelly-pill motion-time">{readout}</output>
      <button
        className="orb orb-xs orb-aqua motion-export"
        type="button"
        onClick={onExportFrame}
        disabled={exporting}
      >
        Export frame
      </button>
    </div>
  );
}
