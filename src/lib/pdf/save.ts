import { pdfDebug } from './debug';

/**
 * Save a PDF. Desktop downloads directly. iPad/iPhone Safari cannot silently
 * write a blob; this tries the share sheet in the same tap and falls back to
 * opening the PDF in the viewer if Safari refuses the share.
 */
export type SavePdfResult = 'shared' | 'downloaded' | 'cancelled';

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS reports a Macintosh UA in desktop mode.
  if (!/Macintosh/.test(ua)) return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return navigator.maxTouchPoints > 1 || coarse;
}

export async function savePdf(bytes: Uint8Array, filename: string): Promise<SavePdfResult> {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const file = new File([blob], filename, { type: 'application/pdf' });
  const ios = isIOSDevice();
  const shareType = typeof navigator !== 'undefined' ? typeof navigator.share : 'none';
  const canShareType = typeof navigator !== 'undefined' ? typeof navigator.canShare : 'none';
  let canShareFiles: boolean | null = null;
  try {
    canShareFiles = typeof navigator.canShare === 'function'
      ? navigator.canShare({ files: [file] })
      : null;
  } catch {
    canShareFiles = null;
  }
  pdfDebug('save:probe', {
    ios,
    platform: typeof navigator !== 'undefined' ? navigator.platform : '',
    maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
    coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    shareType,
    canShareType,
    canShareFiles,
  });

  if (ios && shareType === 'function') {
    try {
      // One-tap export: try the share sheet directly. Some iPadOS builds omit
      // canShare or return false for PDFs, so do not gate on it.
      pdfDebug('save:share-attempt', { canShareFiles });
      await navigator.share({ files: [file], title: filename });
      pdfDebug('save:shared');
      return 'shared';
    } catch (error) {
      pdfDebug('save:share-error', {
        name: error instanceof Error ? error.name : '',
        message: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // Fall through to the viewer/download path if sharing is unavailable.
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
  pdfDebug('save:viewer');
  return 'downloaded';
}
