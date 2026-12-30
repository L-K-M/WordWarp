import { useState } from 'react';

import { canCopyImages, copyPngToClipboard } from '../export/clipboard';
import { exportErrorMessage } from '../export/errors';
import type { WordWarpDocument } from '../model/types';

type ToastTone = 'info' | 'success' | 'warning' | 'error';

export function ExportCopyButton({
  document,
  scale,
  disabled = false,
  onToast,
}: {
  document: WordWarpDocument;
  scale: number;
  disabled?: boolean;
  onToast: (message: string, tone?: ToastTone) => void;
}) {
  const [copying, setCopying] = useState(false);
  if (!canCopyImages()) return null;

  const handleCopy = async () => {
    if (copying) return;
    setCopying(true);
    try {
      const result = await copyPngToClipboard(document, scale);
      onToast(`Copied ${result.width} x ${result.height} PNG`, 'success');
    } catch (error) {
      onToast(exportErrorMessage(error), 'error');
    } finally {
      setCopying(false);
    }
  };

  return (
    <button
      className="orb orb-sm orb-aqua export-copy-button"
      type="button"
      aria-label="Copy PNG"
      title={`Copy a PNG at ${scale}x to the clipboard`}
      disabled={disabled || copying}
      onClick={() => void handleCopy()}
    >
      <span className="export-copy-label">{copying ? 'Copying…' : 'Copy'}</span>
      <span className="export-copy-symbol" aria-hidden="true">{copying ? '…' : '⧉'}</span>
    </button>
  );
}
