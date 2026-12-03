/**
 * Save/share a PDF. On iPad the Web Share API opens the share sheet (Save to
 * Files, Books, Mail); everywhere else a normal download. One button, no
 * format dialog.
 */
export type SavePdfResult = 'shared' | 'downloaded' | 'cancelled';

export async function savePdf(bytes: Uint8Array, filename: string): Promise<SavePdfResult> {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const file = new File([blob], filename, { type: 'application/pdf' });

  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // Fall through to a download when the share sheet is unavailable.
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
