import { renderPdf, type PdfEngineStage } from './engine';

/**
 * PDF rendering runs here, never on the UI thread. A long layout or WASM
 * memory spike can then be timed out and terminated without freezing the app
 * (the iPad stall).
 */
type WorkerCtx = {
  onmessage: ((event: MessageEvent<{ html: string }>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

const ctx = self as unknown as WorkerCtx;

ctx.onmessage = async (event) => {
  try {
    const bytes = await renderPdf(event.data.html, (stage: PdfEngineStage) => {
      ctx.postMessage({ type: 'stage', stage });
    });
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    ctx.postMessage({ type: 'done', bytes: buffer }, [buffer]);
  } catch (error) {
    ctx.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
