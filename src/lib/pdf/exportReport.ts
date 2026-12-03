import type { ReportBlock, ReportDesign, ReportPageSetup } from '../../types';
import { designPageSetup } from '../reportPage';
import { renderPdf } from './engine';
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
export async function exportReportPdf(
  root: HTMLElement,
  design: ReportDesign,
  filename: string,
  /** The print dialog's one-run orientation override, when present. */
  setup: ReportPageSetup = designPageSetup(design),
): Promise<SavePdfResult> {
  assertPdfEngineSupported(design);
  const html = serializeReportHtml(root, setup);
  const bytes = await renderPdf(html);
  return savePdf(bytes, filename);
}
