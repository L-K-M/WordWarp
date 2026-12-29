import { useEffect, useRef, useState } from 'react';

import { getCachedPresetPreview, renderPresetPreviewAsync } from '../presets/preview-render';
import { normalizePreviewText, PREVIEW_FALLBACK_TEXT } from '../presets/preview-text';
import type { Preset } from '../presets/types';

const SCRIM = 'rgb(9 11 18 / 62%)';

interface PresetPreviewProps {
  preset: Preset;
  /** Swatch gradient, shown behind the render and on its own until the render arrives. */
  swatch: string;
  /** The document's own word to sample on this card; "Ww" when there is no text. */
  previewText?: string;
}

/**
 * A style card's thumbnail, rasterised by the real renderer.
 *
 * Thirty effect stacks is far too much work to do before the panel first paints, so a card only
 * renders once it scrolls near the viewport, and then off the critical path. Until it does, the
 * swatch placeholder stands in, which keeps the grid from reflowing.
 */
export function PresetPreview({ preset, swatch, previewText = PREVIEW_FALLBACK_TEXT }: PresetPreviewProps) {
  const container = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const text = normalizePreviewText(previewText);
  const cached = getCachedPresetPreview(preset, text);
  const key = `${preset.id}\u0000${text}`;
  const [rendered, setRendered] = useState<{ key: string; url: string } | undefined>(
    () => (cached ? { key, url: cached } : undefined),
  );
  const source = cached ?? (rendered?.key === key ? rendered.url : undefined);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const node = container.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible(entries.some((entry) => entry.isIntersecting));
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || cached) return;
    let cancelled = false;
    schedule(() => {
      void renderPresetPreviewAsync(preset, text).then((url) => {
        if (!cancelled && url) setRendered({ key, url });
      }, (error: unknown) => {
        // The swatch placeholder stays up; a thumbnail is decoration, not a hard failure.
        if (!cancelled) console.warn(`Preset preview for "${preset.name}" did not render`, error);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [cached, key, preset, text, visible]);

  // The swatch keeps a card recognisable at a glance, but at full strength it competes with the
  // render sitting on it, so drop a scrim over it once there is a render to look at.
  const background = source ? `linear-gradient(${SCRIM}, ${SCRIM}), ${swatch}` : swatch;
  return (
    <span ref={container} className="preset-preview" style={{ background }}>
      {source ? <img src={source} alt="" draggable={false} /> : <span>Ww</span>}
    </span>
  );
}

function schedule(run: () => void): void {
  const idle = (globalThis as {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (idle) idle(run, { timeout: 600 });
  else setTimeout(run, 0);
}
