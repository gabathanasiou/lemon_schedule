import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_MARGINS,
  MM_TO_PX,
  PAPER_SIZES,
  REPORT_PAPER_ORDER,
  designPageSetup,
  normalizeReportPageSetup,
  pageCss,
  pageGeometry,
  reportContentStyle,
  reportPageStyle,
} from '../reportPage';
import type { ReportDesign, ReportPageSetup } from '../../types';

const setup = (partial: Partial<ReportPageSetup> = {}): ReportPageSetup => ({
  size: 'A4',
  orientation: 'portrait',
  margins: { ...DEFAULT_PAGE_MARGINS },
  scale: 100,
  ...partial,
});

const design = (partial: Partial<ReportDesign>): ReportDesign => ({
  id: 'd',
  name: 'Report',
  createdAt: 0,
  page: 'portrait',
  blocks: [],
  ...partial,
});

describe('reportPage — legacy defaults', () => {
  it('A4 portrait reproduces today’s 697 x 880 content box', () => {
    const g = pageGeometry(setup());
    expect(g.contentWidth).toBe(697);
    expect(g.contentHeight).toBe(880);
    expect(g.pageWidth).toBeCloseTo(210 * MM_TO_PX, 6);
    expect(g.pageHeight).toBeCloseTo(297 * MM_TO_PX, 6);
    expect(g.margins.top).toBeCloseTo(14 * MM_TO_PX, 6);
    expect(g.margins.left).toBeCloseTo(12 * MM_TO_PX, 6);
    expect(g.scale).toBe(1);
  });

  it('A4 landscape reproduces today’s 960 x 620 content box', () => {
    const g = pageGeometry(setup({ orientation: 'landscape' }));
    expect(g.contentWidth).toBe(960);
    expect(g.contentHeight).toBe(620);
    expect(g.pageWidth).toBeCloseTo(297 * MM_TO_PX, 6);
    expect(g.pageHeight).toBeCloseTo(210 * MM_TO_PX, 6);
  });

  it('legacy designs read their stored orientation and default margins', () => {
    expect(designPageSetup(design({ page: 'portrait' }))).toMatchObject({
      size: 'A4',
      orientation: 'portrait',
      margins: DEFAULT_PAGE_MARGINS,
      scale: 100,
    });
    expect(designPageSetup(design({ page: 'landscape' }))).toMatchObject({
      size: 'A4',
      orientation: 'landscape',
      margins: DEFAULT_PAGE_MARGINS,
    });
  });

  it('an empty stored setup falls back to the legacy orientation', () => {
    expect(designPageSetup(design({ page: 'landscape', pageSetup: {} as ReportPageSetup }))).toMatchObject({
      size: 'A4',
      orientation: 'landscape',
    });
  });

  it('a real stored setup wins over the legacy page field', () => {
    const stored = setup({
      size: 'A3',
      orientation: 'landscape',
      margins: { top: 20, right: 10, bottom: 20, left: 10 },
      scale: 110,
    });
    expect(designPageSetup(design({ page: 'portrait', pageSetup: stored }))).toEqual(stored);
  });
});

describe('reportPage — registry and print-safe boxes', () => {
  it('locks every paper/orientation content box', () => {
    const expected: Record<string, [number, number]> = {
      'A4-portrait': [697, 880],
      'A4-landscape': [960, 620],
      'Letter-portrait': [697, 880],
      'Letter-landscape': [960, 620],
      'Legal-portrait': [697, 1168],
      'Legal-landscape': [960, 642],
      'A3-portrait': [1027, 1411],
      'A3-landscape': [1491, 949],
    };
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        const g = pageGeometry(setup({ size, orientation }));
        expect([g.contentWidth, g.contentHeight]).toEqual(expected[`${size}-${orientation}`]);
      }
    }
  });

  it('never lets the content box exceed the paper minus margins', () => {
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        const g = pageGeometry(setup({ size, orientation }));
        expect(g.contentWidth).toBeLessThanOrEqual(Math.floor(g.pageWidth - g.margins.left - g.margins.right));
        expect(g.contentHeight).toBeLessThanOrEqual(Math.floor(g.pageHeight - g.margins.top - g.margins.bottom));
        expect(g.contentWidth).toBeGreaterThan(0);
        expect(g.contentHeight).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the fixed paper registry', () => {
    expect(Object.keys(PAPER_SIZES)).toEqual(['A4', 'Letter', 'A3', 'Legal']);
    expect(PAPER_SIZES.A4).toMatchObject({ widthMm: 210, heightMm: 297 });
    expect(PAPER_SIZES.Letter).toMatchObject({ widthMm: 215.9, heightMm: 279.4 });
    expect(PAPER_SIZES.A3).toMatchObject({ widthMm: 297, heightMm: 420 });
    expect(PAPER_SIZES.Legal).toMatchObject({ widthMm: 215.9, heightMm: 355.6 });
  });
});

describe('reportPage — scale semantics', () => {
  it('logical budget = physical content / scale, floored', () => {
    const at90 = pageGeometry(setup({ scale: 90 }));
    expect(at90.budgetWidth).toBe(774);
    expect(at90.budgetHeight).toBe(977);
    expect(at90.scale).toBeCloseTo(0.9, 6);

    const at50 = pageGeometry(setup({ scale: 50 }));
    expect(at50.budgetWidth).toBe(1394);
    expect(at50.budgetHeight).toBe(1760);

    const at200 = pageGeometry(setup({ scale: 200 }));
    expect(at200.budgetWidth).toBe(348);
    expect(at200.budgetHeight).toBe(440);
  });

  it('clamps scale to 50–200', () => {
    expect(normalizeReportPageSetup({ scale: 10 }).scale).toBe(50);
    expect(normalizeReportPageSetup({ scale: 500 }).scale).toBe(200);
    expect(normalizeReportPageSetup({ scale: Number.NaN }).scale).toBe(100);
  });

  it('the style helpers carry the logical width and the scale transform', () => {
    const s = setup({ scale: 90 });
    const card = reportPageStyle(s);
    expect(card.width).toBe(Math.round(697 + 12 * MM_TO_PX * 2));
    expect(card.paddingTop).toBeCloseTo(14 * MM_TO_PX, 6);
    expect(card.paddingLeft).toBeCloseTo(12 * MM_TO_PX, 6);
    const content = reportContentStyle(s);
    expect(content.width).toBe(774);
    expect(content.transform).toBe('scale(0.9)');
    expect(content.transformOrigin).toBe('top left');
  });
});

describe('reportPage — normalisation', () => {
  it('falls back to A4 portrait for unknown size/orientation', () => {
    expect(normalizeReportPageSetup({ size: 'B2' as never, orientation: 'sideways' as never })).toMatchObject({
      size: 'A4',
      orientation: 'portrait',
    });
  });

  it('clamps margins to 0–60 mm and fills missing sides', () => {
    const s = normalizeReportPageSetup({
      margins: { top: -5, right: 100, bottom: Number.NaN, left: 12 } as never,
    });
    expect(s.margins).toEqual({ top: 0, right: 60, bottom: 14, left: 12 });
  });

  it('legacy defaults use 14/12 mm and 100%', () => {
    expect(designPageSetup()).toMatchObject({
      size: 'A4',
      orientation: 'portrait',
      margins: { top: 14, right: 12, bottom: 14, left: 12 },
      scale: 100,
    });
  });
});

describe('reportPage — @page CSS', () => {
  it('portrait A4', () => {
    expect(pageCss(setup())).toBe('@page { size: 210mm 297mm; margin: 14mm 12mm 14mm 12mm; }');
  });

  it('landscape swaps the paper dimensions but not the margin sides', () => {
    expect(pageCss(setup({ orientation: 'landscape', margins: { top: 10, right: 20, bottom: 30, left: 40 } })))
      .toBe('@page { size: 297mm 210mm; margin: 10mm 20mm 30mm 40mm; }');
  });

  it('prints the exact Legal dimensions', () => {
    expect(pageCss(setup({ size: 'Legal' })))
      .toBe('@page { size: 215.9mm 355.6mm; margin: 14mm 12mm 14mm 12mm; }');
  });
});
