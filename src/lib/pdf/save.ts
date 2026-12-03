/**
 * Download a PDF. The print dialog's Export PDF is a direct download — no
 * Web Share sheet. On iPad Safari the download may open in Quick Look; the
 * user can then save/share it from there.
 */
export type SavePdfResult = 'downloaded';

export async function savePdf(bytes: Uint8Array, filename: string): Promise<SavePdfResult> {
  const blob = new Blob([bytes], { type: 'application/pdf' });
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
