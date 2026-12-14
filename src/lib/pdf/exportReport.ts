import type { ReportBlock, ReportDesign, ReportPageSetup } from '../../types';
import { designPageSetup } from '../reportPage';
import type { PdfEngineStage } from './engine';
import { savePdf, type SavePdfResult } from './save';
import { serializeReportHtmlForExport } from './serialize';
import { missingReportGlyphs } from './fontCoverage';
import { IMAGE_FORMAT_MESSAGE, MAP_UNSUPPORTED_MESSAGE, SUPPORTED_IMAGE_URL, UnsupportedReportContentError } from './reportImages';
import { pdfDebug } from './debug';

export { UnsupportedReportContentError } from './reportImages';

/**
 * Canonical walk of the report block tree: every container that can hold
 * children — repeat/relative/table children, columns cols[].blocks, table
 * titleBlock, and callSheetEdit children (including template blocks a per-day
 * override can replace; rendered overrides are validated on the DOM clone).
 */
function assertBlocks(blocks: ReportBlock[] | undefined): void {
  for (const block of blocks ?? []) {
    if (block.type === 'map') {
      throw new UnsupportedReportContentError(MAP_UNSUPPORTED_MESSAGE);
    }
    if (block.type === 'image' && !SUPPORTED_IMAGE_URL.test(block.imageDataUrl ?? '')) {
      throw new UnsupportedReportContentError(IMAGE_FORMAT_MESSAGE);
    }
    if (block.children?.length) assertBlocks(block.children);
    if (block.type === 'columns') {
      for (const col of block.cols ?? []) assertBlocks(col.blocks);
    }
    if (block.titleBlock) assertBlocks([block.titleBlock]);
  }
}

export function assertPdfEngineSupported(design: ReportDesign, callSheetBlocks?: ReportBlock[]): void {
  assertBlocks(design.blocks);
  assertBlocks(design.header);
  assertBlocks(design.footer);
  assertBlocks(callSheetBlocks);
}

export type PdfExportStage = 'serialize' | PdfEngineStage | 'save';

// Keep ONE worker: the wasm module + Liberation fonts stay compiled/loaded
// in it, so a second export skips the cold start that made iPad feel stuck.
let pdfWorker: Worker | null = null;
// One job at a time at the worker boundary: handlers are replaced per job, so
// a concurrent/remounted caller must be rejected before it can orphan the
// earlier job (the App-level guard is not the only caller path).
let renderInFlight = false;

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
  if (renderInFlight) {
    return Promise.reject(new Error('A PDF export is already in progress'));
  }
  renderInFlight = true;
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = getPdfWorker();
    } catch (error) {
      renderInFlight = false;
      reject(error);
      return;
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = () => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      worker.onmessage = null;
      worker.onerror = null;
      renderInFlight = false;
    };
    const disposeIfCurrent = () => {
      if (pdfWorker === worker) disposePdfWorker();
    };

    timer = setTimeout(() => {
      if (settled) return;
      pdfDebug('worker:timeout');
      settle();
      disposeIfCurrent();
      reject(new Error('PDF export timed out'));
    }, 60_000);

    worker.onmessage = (event: MessageEvent<{ type: string; stage?: PdfExportStage; bytes?: ArrayBuffer; message?: string }>) => {
      if (settled) return;
      const message = event.data;
      if (message.type === 'stage' && message.stage) {
        pdfDebug('worker:stage', { stage: message.stage });
        onStage?.(message.stage);
      } else if (message.type === 'done' && message.bytes) {
        pdfDebug('worker:done', { bytes: message.bytes.byteLength });
        settle();
        resolve(new Uint8Array(message.bytes!));
      } else if (message.type === 'error') {
        pdfDebug('worker:error', { message: message.message || 'PDF rendering failed' });
        settle();
        disposeIfCurrent();
        reject(new Error(message.message || 'PDF rendering failed'));
      }
    };
    worker.onerror = (event) => {
      if (settled) return;
      pdfDebug('worker:onerror', { message: event.message || 'PDF worker failed' });
      settle();
      disposeIfCurrent();
      reject(new Error(event.message || 'PDF worker failed'));
    };
    try {
      worker.postMessage({ html });
    } catch (error) {
      settle();
      disposeIfCurrent();
      reject(error);
    }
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
  if (missingReportGlyphs(root)) {
    throw new UnsupportedReportContentError('Some characters are unavailable in the PDF font. Use Print instead.');
  }
  onStage?.('serialize');
  const html = await serializeReportHtmlForExport(root, setup, document);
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
