import type { CSSProperties } from 'react';
import type { ReportDesign, ReportPageMargins, ReportPageSetup, ReportPaperSize } from '../types';

// ONE source of report page geometry (item 160): paper size, orientation,
// margins, scale, the print-safe content box and the print CSS. Renderers,
// preview, the measured paginator and the Call Sheet all read this module —
// never hardcode print metrics (the old REPORT_PAGE_METRICS lived in a
// component module and is retired).

export const MM_TO_PX = 96 / 25.4;

export type ReportOrientation = 'portrait' | 'landscape';

export interface ReportPaperDef {
  label: string;
  widthMm: number;
  heightMm: number;
}

/** Fixed paper registry (no custom sizes). */
export const PAPER_SIZES: Record<ReportPaperSize, ReportPaperDef> = {
  A4: { label: 'A4', widthMm: 210, heightMm: 297 },
  Letter: { label: 'US Letter', widthMm: 215.9, heightMm: 279.4 },
  A3: { label: 'A3', widthMm: 297, heightMm: 420 },
  Legal: { label: 'Legal', widthMm: 215.9, heightMm: 355.6 },
};

/** Modal order. */
export const REPORT_PAPER_ORDER: ReportPaperSize[] = ['A4', 'Letter', 'A3', 'Legal'];

export const DEFAULT_PAGE_MARGINS: ReportPageMargins = { top: 14, right: 12, bottom: 14, left: 12 };
export const DEFAULT_PAGE_SETUP: ReportPageSetup = {
  size: 'A4',
  orientation: 'portrait',
  margins: { ...DEFAULT_PAGE_MARGINS },
  scale: 100,
};

export const MIN_MARGIN_MM = 0;
export const MAX_MARGIN_MM = 60;
export const MIN_SCALE = 50;
export const MAX_SCALE = 200;

/** Print-safe content caps (CSS px at 96dpi). A4/Letter portrait and
 *  landscape MUST stay at today's 697x880 / 960x620 numbers: they are the
 *  cross-sheet safe box and existing reports must not reflow. A3/Legal get
 *  their own larger boxes; tune them with a real print test if needed. */
const SAFE_CONTENT: Record<ReportPaperSize, Record<ReportOrientation, { width: number; height: number }>> = {
  A4: {
    portrait: { width: 697, height: 880 },
    landscape: { width: 960, height: 620 },
  },
  Letter: {
    portrait: { width: 697, height: 880 },
    landscape: { width: 960, height: 620 },
  },
  Legal: {
    portrait: { width: 697, height: 1168 },
    landscape: { width: 960, height: 642 },
  },
  A3: {
    portrait: { width: 1027, height: 1411 },
    landscape: { width: 1491, height: 949 },
  },
};

export interface ReportPageGeometry {
  setup: ReportPageSetup;
  /** Paper size in CSS px (px at 96dpi), before margins. */
  pageWidth: number;
  pageHeight: number;
  /** Stored margins in CSS px. */
  margins: { top: number; right: number; bottom: number; left: number };
  /** Print-safe physical content box (CSS px). */
  contentWidth: number;
  contentHeight: number;
  /** Logical box used by the paginator: content / scale. */
  budgetWidth: number;
  budgetHeight: number;
  /** scale / 100 (1 = 100%). */
  scale: number;
  /** `@page { size; margin }` CSS. */
  css: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const finiteOr = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function marginMm(v: unknown, fallback: number): number {
  return clamp(finiteOr(v, fallback), MIN_MARGIN_MM, MAX_MARGIN_MM);
}

export function isReportPaperSize(v: unknown): v is ReportPaperSize {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PAPER_SIZES, v);
}

/** Normalise any stored/imported setup into the fixed registry, clamped
 *  margins and scale. Invalid values fall back per field, never throw. */
export function normalizeReportPageSetup(input?: Partial<ReportPageSetup> | null): ReportPageSetup {
  const size = isReportPaperSize(input?.size) ? input.size : 'A4';
  const orientation: ReportOrientation = input?.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = input?.margins;
  return {
    size,
    orientation,
    margins: {
      top: marginMm(margins?.top, DEFAULT_PAGE_MARGINS.top),
      right: marginMm(margins?.right, DEFAULT_PAGE_MARGINS.right),
      bottom: marginMm(margins?.bottom, DEFAULT_PAGE_MARGINS.bottom),
      left: marginMm(margins?.left, DEFAULT_PAGE_MARGINS.left),
    },
    scale: clamp(finiteOr(input?.scale, 100), MIN_SCALE, MAX_SCALE),
  };
}

/** The ONE read path for a design's page geometry. Legacy designs (no
 *  `pageSetup`) use A4, their stored orientation and the default margins. */
export function designPageSetup(design?: Pick<ReportDesign, 'page' | 'pageSetup'> | null): ReportPageSetup {
  const stored = design?.pageSetup;
  // An empty `{}` is not a real setup — fall back to the legacy orientation.
  if (stored && typeof stored === 'object'
    && ('size' in stored || 'orientation' in stored || 'margins' in stored || 'scale' in stored)) {
    return normalizeReportPageSetup(stored);
  }
  return normalizeReportPageSetup({
    size: 'A4',
    orientation: design?.page === 'landscape' ? 'landscape' : 'portrait',
    margins: DEFAULT_PAGE_MARGINS,
    scale: 100,
  });
}

const mm = (v: number): string => String(Math.round(v * 1000) / 1000);

/** `@page { size; margin }` for the print stylesheet. */
export function pageCss(setup: ReportPageSetup): string {
  const s = normalizeReportPageSetup(setup);
  const paper = PAPER_SIZES[s.size];
  const [w, h] = s.orientation === 'landscape'
    ? [paper.heightMm, paper.widthMm]
    : [paper.widthMm, paper.heightMm];
  const m = s.margins;
  return `@page { size: ${mm(w)}mm ${mm(h)}mm; margin: ${mm(m.top)}mm ${mm(m.right)}mm ${mm(m.bottom)}mm ${mm(m.left)}mm; }`;
}

/** Physical page geometry + the logical (scaled) pagination box. */
export function pageGeometry(setup: ReportPageSetup): ReportPageGeometry {
  const s = normalizeReportPageSetup(setup);
  const paper = PAPER_SIZES[s.size];
  const landscape = s.orientation === 'landscape';
  const pageWidth = (landscape ? paper.heightMm : paper.widthMm) * MM_TO_PX;
  const pageHeight = (landscape ? paper.widthMm : paper.heightMm) * MM_TO_PX;
  const margins = {
    top: s.margins.top * MM_TO_PX,
    right: s.margins.right * MM_TO_PX,
    bottom: s.margins.bottom * MM_TO_PX,
    left: s.margins.left * MM_TO_PX,
  };
  const safe = SAFE_CONTENT[s.size][s.orientation];
  const contentWidth = Math.max(1, Math.floor(Math.min(safe.width, pageWidth - margins.left - margins.right)));
  const contentHeight = Math.max(1, Math.floor(Math.min(safe.height, pageHeight - margins.top - margins.bottom)));
  const scale = s.scale / 100;
  return {
    setup: s,
    pageWidth,
    pageHeight,
    margins,
    contentWidth,
    contentHeight,
    // Floor the logical box so a 1px overflow can never create a blank page.
    budgetWidth: Math.max(1, Math.floor(contentWidth / scale)),
    budgetHeight: Math.max(1, Math.floor(contentHeight / scale)),
    scale,
    css: pageCss(s),
  };
}

/** The preview/canvas page card: paper content box + margin padding. The
 *  caller adds the height it wants (preview cards are fixed-height pages). */
export function reportPageStyle(setup: ReportPageSetup): CSSProperties {
  const g = pageGeometry(setup);
  return {
    width: Math.round(g.contentWidth + g.margins.left + g.margins.right),
    paddingTop: g.margins.top,
    paddingRight: g.margins.right,
    paddingBottom: g.margins.bottom,
    paddingLeft: g.margins.left,
    boxSizing: 'border-box',
  };
}

/** The logical content wrapper: laid out at `budgetWidth`, scaled down/up to
 *  the physical content box. Use with a fixed-height page container. */
export function reportContentStyle(setup: ReportPageSetup): CSSProperties {
  const g = pageGeometry(setup);
  return {
    width: g.budgetWidth,
    transform: `scale(${g.scale})`,
    transformOrigin: 'top left',
  };
}
