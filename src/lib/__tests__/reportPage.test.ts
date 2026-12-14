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

const ORIENTATIONS = ['portrait', 'landscape'] as const;

describe('reportPage — legacy defaults', () => {
  it('A4 portrait uses the full physical content box under the default margins', () => {
    const g = pageGeometry(setup());
    expect(g.contentWidth).toBe(702);
    expect(g.contentHeight).toBe(1016);
    expect(g.contentWidth).toBe(Math.floor((210 - 24) * MM_TO_PX));
    expect(g.contentHeight).toBe(Math.floor((297 - 28) * MM_TO_PX));
    expect(g.pageWidth).toBeCloseTo(210 * MM_TO_PX, 6);
    expect(g.pageHeight).toBeCloseTo(297 * MM_TO_PX, 6);
    expect(g.margins.top).toBeCloseTo(14 * MM_TO_PX, 6);
    expect(g.margins.left).toBeCloseTo(12 * MM_TO_PX, 6);
    expect(g.scale).toBe(1);
  });

  it('A4 landscape uses the oriented paper minus margins', () => {
    const g = pageGeometry(setup({ orientation: 'landscape' }));
    expect(g.contentWidth).toBe(1031);
    expect(g.contentHeight).toBe(687);
    expect(g.pageWidth).toBeCloseTo(297 * MM_TO_PX, 6);
    expect(g.pageHeight).toBeCloseTo(210 * MM_TO_PX, 6);
  });

  it('legacy designs read their stored orientation and full physical content box', () => {
    const portrait = designPageSetup(design({ page: 'portrait' }));
    expect(portrait).toMatchObject({
      size: 'A4',
      orientation: 'portrait',
      margins: DEFAULT_PAGE_MARGINS,
      scale: 100,
    });
    expect(pageGeometry(portrait)).toMatchObject({ contentWidth: 702, contentHeight: 1016 });
    const landscape = designPageSetup(design({ page: 'landscape' }));
    expect(landscape).toMatchObject({
      size: 'A4',
      orientation: 'landscape',
      margins: DEFAULT_PAGE_MARGINS,
    });
    expect(pageGeometry(landscape)).toMatchObject({ contentWidth: 1031, contentHeight: 687 });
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

describe('reportPage — physical content boxes (no safety caps)', () => {
  it('locks every paper/orientation content box to paper minus default margins', () => {
    const expected: Record<string, [number, number]> = {
      'A4-portrait': [702, 1016],
      'A4-landscape': [1031, 687],
      'Letter-portrait': [725, 950],
      'Letter-landscape': [965, 710],
      'Legal-portrait': [725, 1238],
      'Legal-landscape': [1253, 710],
      'A3-portrait': [1031, 1481],
      'A3-landscape': [1496, 1016],
    };
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ORIENTATIONS) {
        const g = pageGeometry(setup({ size, orientation }));
        expect([g.contentWidth, g.contentHeight]).toEqual(expected[`${size}-${orientation}`]);
        const paper = PAPER_SIZES[size];
        const widthMm = orientation === 'portrait' ? paper.widthMm : paper.heightMm;
        const heightMm = orientation === 'portrait' ? paper.heightMm : paper.widthMm;
        expect(g.contentWidth).toBe(Math.floor((widthMm - 24) * MM_TO_PX));
        expect(g.contentHeight).toBe(Math.floor((heightMm - 28) * MM_TO_PX));
      }
    }
  });

  it('zero margins fill the whole sheet for every paper/orientation (Legal 816 x 1344)', () => {
    const expected: Record<string, [number, number]> = {
      'A4-portrait': [793, 1122],
      'A4-landscape': [1122, 793],
      'Letter-portrait': [816, 1056],
      'Letter-landscape': [1056, 816],
      'Legal-portrait': [816, 1344],
      'Legal-landscape': [1344, 816],
      'A3-portrait': [1122, 1587],
      'A3-landscape': [1587, 1122],
    };
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ORIENTATIONS) {
        const g = pageGeometry(setup({
          size,
          orientation,
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
        }));
        expect([g.contentWidth, g.contentHeight]).toEqual(expected[`${size}-${orientation}`]);
        expect(g.contentWidth).toBe(Math.floor(g.pageWidth));
        expect(g.contentHeight).toBe(Math.floor(g.pageHeight));
      }
    }
  });

  it('changing margins updates the physical content box for every paper/orientation', () => {
    const margins = { top: 9.5, right: 18, bottom: 21.5, left: 6 };
    const expected: Record<string, [number, number]> = {
      'A4-portrait': [702, 1005],
      'A4-landscape': [1031, 676],
      'Letter-portrait': [725, 938],
      'Letter-landscape': [965, 698],
      'Legal-portrait': [725, 1226],
      'Legal-landscape': [1253, 698],
      'A3-portrait': [1031, 1470],
      'A3-landscape': [1496, 1005],
    };
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ORIENTATIONS) {
        const g = pageGeometry(setup({ size, orientation, margins }));
        expect([g.contentWidth, g.contentHeight]).toEqual(expected[`${size}-${orientation}`]);
        expect(g.margins.top).toBeCloseTo(9.5 * MM_TO_PX, 6);
        expect(g.margins.right).toBeCloseTo(18 * MM_TO_PX, 6);
        expect(g.margins.bottom).toBeCloseTo(21.5 * MM_TO_PX, 6);
        expect(g.margins.left).toBeCloseTo(6 * MM_TO_PX, 6);
      }
    }
  });

  it('top/bottom margins affect only height; left/right only width, on the oriented paper', () => {
    const vertical = pageGeometry(setup({ margins: { top: 20, right: 12, bottom: 30, left: 12 } }));
    expect(vertical.contentWidth).toBe(702);
    expect(vertical.contentHeight).toBe(933);

    const horizontal = pageGeometry(setup({ margins: { top: 14, right: 60, bottom: 14, left: 60 } }));
    expect(horizontal.contentHeight).toBe(1016);
    expect(horizontal.contentWidth).toBe(340);

    const landscape = pageGeometry(setup({
      orientation: 'landscape',
      margins: { top: 20, right: 30, bottom: 30, left: 40 },
    }));
    expect(landscape.contentWidth).toBe(857);
    expect(landscape.contentHeight).toBe(604);
  });

  it('floors exact-pixel physical boxes without losing a pixel to JS fractional roundoff', () => {
    // 210 - 37.2 - 58.5 = 114.3mm = 432px exactly; JS gives 431.99999999999994.
    const wide = pageGeometry(setup({
      margins: { top: 14, right: 58.5, bottom: 14, left: 37.2 },
    }));
    expect(wide.contentWidth).toBe(432);

    // 279.4 - 0.7 - 12 = 266.7mm = 1008px exactly; JS gives 1007.9999999999999.
    const tall = pageGeometry(setup({
      size: 'Letter',
      margins: { top: 0.7, right: 12, bottom: 12, left: 12 },
    }));
    expect(tall.contentHeight).toBe(1008);

    // Landscape height uses the 210mm side: 210 - 37.2 - 58.5 = 114.3mm = 432px.
    const short = pageGeometry(setup({
      orientation: 'landscape',
      margins: { top: 37.2, right: 12, bottom: 58.5, left: 12 },
    }));
    expect(short.contentHeight).toBe(432);
  });

  it('never lets the content box exceed the paper minus margins', () => {
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ORIENTATIONS) {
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

describe('reportPage — monotonicity', () => {
  it('growing top/bottom margins strictly reduces height; side margins reduce width', () => {
    const heights = [0, 10, 20, 30, 40].map(m => pageGeometry(setup({
      margins: { top: m, right: 12, bottom: m, left: 12 },
    })).contentHeight);
    expect(heights).toEqual([1122, 1046, 971, 895, 820]);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeLessThan(heights[i - 1]);

    const widths = [0, 10, 20, 30, 40].map(m => pageGeometry(setup({
      margins: { top: 14, right: m, bottom: 14, left: m },
    })).contentWidth);
    expect(widths).toEqual([793, 718, 642, 566, 491]);
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeLessThan(widths[i - 1]);
  });

  it('growing scale strictly shrinks the logical budgets', () => {
    const scales = [50, 75, 90, 100, 125, 150, 200];
    const heightBudgets = scales.map(scale => pageGeometry(setup({ scale })).budgetHeight);
    expect(heightBudgets).toEqual([2032, 1354, 1128, 1016, 812, 677, 508]);
    const widthBudgets = scales.map(scale => pageGeometry(setup({ scale })).budgetWidth);
    expect(widthBudgets).toEqual([1404, 936, 780, 702, 561, 468, 351]);
    for (let i = 1; i < scales.length; i++) {
      expect(heightBudgets[i]).toBeLessThan(heightBudgets[i - 1]);
      expect(widthBudgets[i]).toBeLessThan(widthBudgets[i - 1]);
    }
  });

  it('taller oriented paper yields a taller physical content box', () => {
    expect(pageGeometry(setup({ size: 'Letter' })).contentHeight)
      .toBeLessThan(pageGeometry(setup({ size: 'A4' })).contentHeight);
    expect(pageGeometry(setup({ size: 'A4' })).contentHeight)
      .toBeLessThan(pageGeometry(setup({ size: 'Legal' })).contentHeight);
    expect(pageGeometry(setup({ size: 'Legal' })).contentHeight)
      .toBeLessThan(pageGeometry(setup({ size: 'A3' })).contentHeight);

    expect(pageGeometry(setup({ size: 'A4', orientation: 'landscape' })).contentHeight)
      .toBeLessThan(pageGeometry(setup({ size: 'Letter', orientation: 'landscape' })).contentHeight);
    expect(pageGeometry(setup({ size: 'Letter', orientation: 'landscape' })).contentHeight)
      .toBeLessThan(pageGeometry(setup({ size: 'A3', orientation: 'landscape' })).contentHeight);
  });
});

describe('reportPage — scale semantics', () => {
  it('logical budget = physical content / scale, floored', () => {
    const at90 = pageGeometry(setup({ scale: 90 }));
    expect(at90.budgetWidth).toBe(780);
    expect(at90.budgetHeight).toBe(1128);
    expect(at90.scale).toBeCloseTo(0.9, 6);
    expect(at90.contentWidth).toBe(702);
    expect(at90.contentHeight).toBe(1016);

    const at50 = pageGeometry(setup({ scale: 50 }));
    expect(at50.budgetWidth).toBe(1404);
    expect(at50.budgetHeight).toBe(2032);

    const at200 = pageGeometry(setup({ scale: 200 }));
    expect(at200.budgetWidth).toBe(351);
    expect(at200.budgetHeight).toBe(508);
  });

  it('scale changes only the logical budgets for every paper/orientation', () => {
    const scales = [50, 75, 90, 110, 125, 150, 200];
    for (const size of REPORT_PAPER_ORDER) {
      for (const orientation of ORIENTATIONS) {
        const base = pageGeometry(setup({ size, orientation }));
        for (const scale of scales) {
          const g = pageGeometry(setup({ size, orientation, scale }));
          expect(g.contentWidth).toBe(base.contentWidth);
          expect(g.contentHeight).toBe(base.contentHeight);
          const factor = scale / 100;
          expect(g.scale).toBeCloseTo(factor, 6);
          expect(g.budgetWidth).toBe(Math.max(1, Math.floor(g.contentWidth / factor)));
          expect(g.budgetHeight).toBe(Math.max(1, Math.floor(g.contentHeight / factor)));
        }
      }
    }
  });

  it('clamps scale to 50–200', () => {
    expect(normalizeReportPageSetup({ scale: 10 }).scale).toBe(50);
    expect(normalizeReportPageSetup({ scale: 500 }).scale).toBe(200);
    expect(normalizeReportPageSetup({ scale: Number.NaN }).scale).toBe(100);
  });

  it('the style helpers carry the logical width and the scale transform', () => {
    const s = setup({ scale: 90 });
    const card = reportPageStyle(s);
    expect(card.width).toBe(Math.round(702 + 12 * MM_TO_PX * 2));
    expect(card.paddingTop).toBeCloseTo(14 * MM_TO_PX, 6);
    expect(card.paddingLeft).toBeCloseTo(12 * MM_TO_PX, 6);
    const content = reportContentStyle(s);
    expect(content.width).toBe(780);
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
