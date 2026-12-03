import type { ReportBlock, ReportDesign, ReportPageSetup } from '../../types';
import { designPageSetup } from '../reportPage';
import type { PdfEngineStage } from './engine';
import { savePdf, type SavePdfResult } from './save';
import { serializeReportHtml } from './serialize';

/** The engine path is text/table/ribbon first. Maps need a static snapshot;
 *  only embedded PNG/JPEG/GIF/SVG images have a decoder. */
const SUPPORTED_IMAGE = /^data:image\/(?:png|jpe?g|gif|svg\+xml)/i;

export class UnsupportedReportContentError extends Error {}

function assertBlocks(blocks: ReportBlock[] | undefined): void {
  for (const block of blocks ?? []) {
    if (block.type === 'map') {
      throw new UnsupportedReportContentError('Maps need a static snapshot before they can be exported.');
    }
    if (block.type === 'image' && !SUPPORTED_IMAGE.test(block.imageDataUrl ?? '')) {
      throw new UnsupportedReportContentError('This image format is not supported by the PDF engine.');
    }
    assertBlocks(block.children);
    if (block.titleBlock) assertBlocks([block.titleBlock]);
  }
}

export function assertPdfEngineSupported(design: ReportDesign): void {
  assertBlocks(design.blocks);
  assertBlocks(design.header);
  assertBlocks(design.footer);
}

/** Serialize the already-paginated print view and save the PDF. */
export type PdfExportStage = 'serialize' | PdfEngineStage | 'save';

/** Render the serialized report in a Worker; abort on a hard timeout. */
function renderInWorker(html: string, onStage?: (stage: PdfExportStage) => void): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdfWorker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('PDF export timed out'));
    }, 60_000);

    const finish = (fn: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      fn();
    };

    worker.onmessage = (event: MessageEvent<{ type: string; stage?: PdfExportStage; bytes?: ArrayBuffer; message?: string }>) => {
      const message = event.data;
      if (message.type === 'stage' && message.stage) {
        onStage?.(message.stage);
      } else if (message.type === 'done' && message.bytes) {
        finish(() => resolve(new Uint8Array(message.bytes!)));
      } else if (message.type === 'error') {
        finish(() => reject(new Error(message.message || 'PDF rendering failed')));
      }
    };
    worker.onerror = (event) => {
      finish(() => reject(new Error(event.message || 'PDF worker failed')));
    };
    worker.postMessage({ html });
  });
}

export async function exportReportPdf(
  root: HTMLElement,
  design: ReportDesign,
  filename: string,
  /** The print dialog's one-run orientation override, when present. */
  setup: ReportPageSetup = designPageSetup(design),
  onStage?: (stage: PdfExportStage) => void,
): Promise<SavePdfResult> {
  assertPdfEngineSupported(design);
  onStage?.('serialize');
  const html = serializeReportHtml(root, setup);
  const bytes = await renderInWorker(html, onStage);
  onStage?.('save');
  return savePdf(bytes, filename);
}
