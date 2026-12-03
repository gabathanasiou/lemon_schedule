/**
 * Temporary LAN telemetry for the client-side PDF export (removed/inert in
 * normal builds — only active when VITE_PDF_DEBUG_URL is set at build time).
 */
const DEBUG_URL = import.meta.env.VITE_PDF_DEBUG_URL as string | undefined;

export function pdfDebug(event: string, data?: Record<string, unknown>): void {
  if (!DEBUG_URL) return;
  const payload = JSON.stringify({
    event,
    data,
    ua: typeof navigator !== 'undefined' ? navigator.userAgent : 'worker',
    t: new Date().toISOString(),
    href: typeof location !== 'undefined' ? location.href : '',
  });
  try {
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(DEBUG_URL, payload);
      return;
    }
    if (typeof fetch !== 'undefined') {
      void fetch(DEBUG_URL, { method: 'POST', body: payload, keepalive: true }).catch(() => {});
    }
  } catch {
    // Never let diagnostics break the export.
  }
}
