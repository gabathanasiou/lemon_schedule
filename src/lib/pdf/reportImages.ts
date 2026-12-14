/**
 * Export-only image prep for the PDF engine: pin measured logical boxes, await
 * browser decode, and rasterize embedded SVG <img> via canvas. No network, no
 * SVG markup parsing/inlining; failures throw UnsupportedReportContentError.
 */
export const SUPPORTED_IMAGE_URL = /^data:image\/(?:png|jpe?g|gif|svg\+xml)(?:;[^,]*)?,/i;
export const MAP_UNSUPPORTED_MESSAGE = 'Maps need a static snapshot before they can be exported.';
export const IMAGE_FORMAT_MESSAGE = 'This image format is not supported by the PDF engine.';
export const IMAGE_DECODE_MESSAGE = 'An embedded image could not be decoded for PDF export.';
export const IMAGE_MEASURE_MESSAGE = 'An image could not be laid out for PDF export.';
export const SVG_DRAW_MESSAGE = 'This SVG image could not be rendered for PDF export.';

export class UnsupportedReportContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedReportContentError';
  }
}

const TIMEOUT_MS = 15_000;
const SVG_MAX_SIDE = 2400;
const SVG_MAX_PIXELS = 8_000_000;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

async function decodeSourceImage(img: HTMLImageElement): Promise<void> {
  if (typeof img.decode !== 'function') throw new UnsupportedReportContentError(IMAGE_DECODE_MESSAGE);
  try {
    await withTimeout(img.decode());
  } catch {
    throw new UnsupportedReportContentError(IMAGE_DECODE_MESSAGE);
  }
  if (!img.naturalWidth || !img.naturalHeight) throw new UnsupportedReportContentError(IMAGE_DECODE_MESSAGE);
}

function logicalBox(img: HTMLImageElement): { w: number; h: number } {
  const rect = img.getBoundingClientRect();
  const pct = Number(img.closest('[data-report-scale]')?.getAttribute('data-report-scale'));
  const scale = pct > 0 ? pct / 100 : 1;
  return { w: rect.width / scale, h: rect.height / scale };
}

function svgToPng(img: HTMLImageElement, box: { w: number; h: number }, doc: Document): string {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const dw = box.w > 0 ? box.w : nw;
  const dh = box.h > 0 ? box.h : nh;
  let scale = Math.max(3, (dw * 3) / nw, (dh * 3) / nh);
  scale = Math.min(scale, SVG_MAX_SIDE / Math.max(nw, nh), Math.sqrt(SVG_MAX_PIXELS / (nw * nh)));
  if (!Number.isFinite(scale) || scale <= 0) scale = 1;
  const canvas = doc.createElement('canvas');
  canvas.width = Math.max(1, Math.round(nw * scale));
  canvas.height = Math.max(1, Math.round(nh * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new UnsupportedReportContentError(SVG_DRAW_MESSAGE);
  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (!png.startsWith('data:image/png;base64,')) throw new Error('empty png');
    return png;
  } catch {
    throw new UnsupportedReportContentError(SVG_DRAW_MESSAGE);
  }
}

/** Mutates export-page clones only; source pages are read for measurement. */
export async function prepareExportImages(sourcePages: HTMLElement[], exportPages: HTMLElement[], doc: Document = document): Promise<void> {
  const view = doc.defaultView;
  for (let p = 0; p < sourcePages.length; p++) {
    const source = sourcePages[p];
    const clone = exportPages[p];
    if (source.querySelector('.leaflet-container, .leaflet-pane') || clone.querySelector('.leaflet-container, .leaflet-pane')) {
      throw new UnsupportedReportContentError(MAP_UNSUPPORTED_MESSAGE);
    }
    const sourceImgs = Array.from(source.querySelectorAll<HTMLImageElement>('img'));
    const cloneImgs = Array.from(clone.querySelectorAll<HTMLImageElement>('img'));
    if (sourceImgs.length !== cloneImgs.length) throw new Error('Report export clone did not match the rendered images.');
    for (let i = 0; i < sourceImgs.length; i++) {
      const sourceImg = sourceImgs[i];
      const cloneImg = cloneImgs[i];
      const src = (sourceImg.getAttribute('src') || '').trim();
      if (src.includes('tile.openstreetmap.org')) throw new UnsupportedReportContentError(MAP_UNSUPPORTED_MESSAGE);
      if (!SUPPORTED_IMAGE_URL.test(src)) throw new UnsupportedReportContentError(IMAGE_FORMAT_MESSAGE);
      await decodeSourceImage(sourceImg);
      const cs = view?.getComputedStyle(sourceImg);
      const hidden = cs?.display === 'none' || cs?.visibility === 'hidden';
      const box = logicalBox(sourceImg);
      if (!hidden) {
        if (!(box.w > 0 && box.h > 0)) throw new UnsupportedReportContentError(IMAGE_MEASURE_MESSAGE);
        cloneImg.style.width = `${Number(box.w.toFixed(2))}px`;
        cloneImg.style.height = `${Number(box.h.toFixed(2))}px`;
        cloneImg.style.objectFit = sourceImg.style.objectFit || cs?.objectFit || 'fill';
        cloneImg.style.objectPosition = sourceImg.style.objectPosition || cs?.objectPosition || '50% 50%';
      }
      if (src.toLowerCase().startsWith('data:image/svg+xml')) {
        cloneImg.setAttribute('src', svgToPng(sourceImg, box, doc));
      }
    }
  }
}
