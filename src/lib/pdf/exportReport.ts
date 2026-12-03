import type { ReportBlock, ReportDesign, ReportPageSetup } from '../../types';
import { designPageSetup } from '../reportPage';
import type { PdfEngineStage } from './engine';
import { savePdf, type SavePdfResult } from './save';
import { serializeReportHtml } from './serialize';
import { pdfDebug } from './debug';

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

export type PdfExportStage = 'serialize' | PdfEngineStage | 'save';

// Keep ONE worker: the wasm module + Liberation fonts stay compiled/loaded
// in it, so a second export skips the cold start that made iPad feel stuck.
let pdfWorker: Worker | null = null;

function getPdfWorker(): Worker {
  if (!pdfWorker) {
    pdfDebug('worker:create');
    pdfWorker = new Worker(new URL('./pdfWorker.ts', import.meta.url), { type: 'module' });
  }
  return pdfWorker;
}

function disposePdfWorker(): void {
  pdfWorker?.terminate();
  pdfWorker = null;
}

/** Render the serialized report in the shared Worker; abort on a hard timeout. */
function renderInWorker(html: string, onStage?: (stage: PdfExportStage) => void): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = getPdfWorker();
    const timer = setTimeout(() => {
      pdfDebug('worker:timeout');
      disposePdfWorker();
      reject(new Error('PDF export timed out'));
    }, 60_000);

    const done = () => clearTimeout(timer);

    worker.onmessage = (event: MessageEvent<{ type: string; stage?: PdfExportStage; bytes?: ArrayBuffer; message?: string }>) => {
      const message = event.data;
      if (message.type === 'stage' && message.stage) {
        pdfDebug('worker:stage', { stage: message.stage });
        onStage?.(message.stage);
      } else if (message.type === 'done' && message.bytes) {
        pdfDebug('worker:done', { bytes: message.bytes.byteLength });
        done();
        resolve(new Uint8Array(message.bytes!));
      } else if (message.type === 'error') {
        pdfDebug('worker:error', { message: message.message || 'PDF rendering failed' });
        done();
        disposePdfWorker();
        reject(new Error(message.message || 'PDF rendering failed'));
      }
    };
    worker.onerror = (event) => {
      pdfDebug('worker:onerror', { message: event.message || 'PDF worker failed' });
      done();
      disposePdfWorker();
      reject(new Error(event.message || 'PDF worker failed'));
    };
    worker.postMessage({ html });
  });
}

export async function renderReportPdf(
  root: HTMLElement,
  design: ReportDesign,
  setup: ReportPageSetup = designPageSetup(design),
  onStage?: (stage: PdfExportStage) => void,
): Promise<Uint8Array> {
  assertPdfEngineSupported(design);
  pdfDebug('export:start', { pages: root.querySelectorAll('.report-page').length });
  onStage?.('serialize');
  const html = serializeReportHtml(root, setup);
  pdfDebug('export:serialized', { htmlBytes: html.length, pages: root.querySelectorAll('.report-page').length });
  try {
    const bytes = await renderInWorker(html, onStage);
    pdfDebug('export:rendered', { pdfBytes: bytes.length });
    return bytes;
  } catch (error) {
    pdfDebug('export:error', { message: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

export async function exportReportPdf(
  root: HTMLElement,
  design: ReportDesign,
  filename: string,
  /** The print dialog's one-run orientation override, when present. */
  setup: ReportPageSetup = designPageSetup(design),
  onStage?: (stage: PdfExportStage) => void,
): Promise<SavePdfResult> {
  const bytes = await renderReportPdf(root, design, setup, onStage);
  onStage?.('save');
  const result = await savePdf(bytes, filename);
  pdfDebug('export:saved', { pdfBytes: bytes.length, result });
  return result;
}
