import { describe, expect, it } from 'vitest';
import {
  fillPages,
  foldBlockTitle,
  isCategoryHeadingBeforeTable,
  logicalScale,
  parseCssPx,
  reserveRepeatedTitles,
  shouldKeepRepeatChildWithNext,
  PAGE_FIT_EPSILON,
  type PaginationUnit,
} from '../reportPaginator';
import type { ReportBlock } from '../../types';

const u = (partial: Partial<PaginationUnit> = {}): PaginationUnit => ({
  h: 10,
  gapBefore: 0,
  pageStartExtra: 0,
  ...partial,
});

describe('parseCssPx', () => {
  it('preserves explicit zero instead of falling back', () => {
    expect(parseCssPx('0px', 8)).toBe(0);
    expect(parseCssPx('0', 8)).toBe(0);
  });

  it('parses fractional lengths and falls back for normal/empty/invalid', () => {
    expect(parseCssPx('10.6667px', 0)).toBeCloseTo(10.6667, 4);
    expect(parseCssPx('normal', 8)).toBe(8);
    expect(parseCssPx('', 8)).toBe(8);
    expect(parseCssPx(null, 4)).toBe(4);
  });
});

describe('logicalScale', () => {
  it('converts rendered rect width back to logical CSS units', () => {
    expect(logicalScale(697, 697)).toBe(1);
    expect(logicalScale(348.5, 697)).toBe(0.5);
    expect(logicalScale(1394, 697)).toBe(2);
  });

  it('falls back to 1 for missing/invalid geometry', () => {
    expect(logicalScale(0, 697)).toBe(1);
    expect(logicalScale(697, 0)).toBe(1);
    expect(logicalScale(Number.NaN, 697)).toBe(1);
  });
});

describe('fillPages — fit and accumulation', () => {
  it('keeps a unit on the current page when it fits exactly', () => {
    const units = [u({ h: 60 }), u({ h: 40 })];
    expect(fillPages(units, 100)).toEqual([[0, 1]]);
  });

  it('counts gapBefore for a non-opening unit, exact fit', () => {
    const units = [u({ h: 50 }), u({ h: 40, gapBefore: 10 })];
    expect(fillPages(units, 100)).toEqual([[0, 1]]);
  });

  it('does not lose an exact fit to fractional accumulation error', () => {
    expect(0.1 + 0.2 + 0.3).toBeGreaterThan(0.6); // JS float sum drifts above the budget
    const units = [u({ h: 0.1 }), u({ h: 0.2 }), u({ h: 0.3 })];
    expect(fillPages(units, 0.6)).toEqual([[0, 1, 2]]);
  });

  it('charges pageStartExtra only when a unit opens a page', () => {
    const midPage = [u({ h: 60 }), u({ h: 40, pageStartExtra: 50 })];
    expect(fillPages(midPage, 100)).toEqual([[0, 1]]);
    const nextPage = [u({ h: 60 }), u({ h: 40, pageStartExtra: 50 })];
    expect(fillPages(nextPage, 90)).toEqual([[0], [1]]);
  });

  it('supports an exact-fit budget with epsilon tolerance', () => {
    expect(PAGE_FIT_EPSILON).toBeGreaterThan(0);
    const units = [u({ h: 50 }), u({ h: 50 + PAGE_FIT_EPSILON / 2 })];
    expect(fillPages(units, 100)).toEqual([[0, 1]]);
    const over = [u({ h: 50 }), u({ h: 50.01 })];
    expect(fillPages(over, 100)).toEqual([[0], [1]]);
  });
});

describe('fillPages — oversized units', () => {
  it('emits an oversized unit alone on its own fresh page, not appended to prior content', () => {
    const units = [u({ h: 40 }), u({ h: 150 }), u({ h: 30 })];
    expect(fillPages(units, 100)).toEqual([[0], [1], [2]]);
  });

  it('emits an oversized first unit alone and starts the next unit on a new page', () => {
    const units = [u({ h: 150 }), u({ h: 30 })];
    expect(fillPages(units, 100)).toEqual([[0], [1]]);
  });

  it('treats pageStartExtra + h over budget as unable to fit a fresh page', () => {
    const units = [u({ h: 90, pageStartExtra: 20 }), u({ h: 10 })];
    expect(fillPages(units, 100)).toEqual([[0], [1]]);
  });

  it('does not carry a keep chain onto an oversized unit page', () => {
    const units = [u({ h: 20, keepWithNext: true }), u({ h: 150 })];
    expect(fillPages(units, 100)).toEqual([[0], [1]]);
  });
});

describe('fillPages — keep-with-next chains', () => {
  it('carries a heading + table header chain with the first data row', () => {
    const units = [
      u({ h: 40 }), // prior content
      u({ h: 10, gapBefore: 8, keepWithNext: true }), // section heading
      u({ h: 30, gapBefore: 8, keepWithNext: true }), // classic table header
      u({ h: 30 }), // first data row
      u({ h: 30 }), // second data row
    ];
    expect(fillPages(units, 100)).toEqual([[0], [1, 2, 3], [4]]);
  });

  it('keeps a two-unit chain together when it fits the next page exactly', () => {
    const units = [u({ h: 10 }), u({ h: 20, keepWithNext: true }), u({ h: 80 })];
    expect(fillPages(units, 100)).toEqual([[0], [1, 2]]);
  });

  it('carries the longest feasible suffix when the whole chain is taller than a page', () => {
    const units = [
      u({ h: 5 }),
      u({ h: 30, keepWithNext: true }),
      u({ h: 30, keepWithNext: true }),
      u({ h: 30, keepWithNext: true }),
      u({ h: 30 }), // first data row
    ];
    expect(fillPages(units, 100)).toEqual([[0, 1], [2, 3, 4]]);
  });

  it('never emits a blank page or loops when the whole page is a keep chain', () => {
    const one = [u({ h: 60, keepWithNext: true }), u({ h: 60 })];
    expect(fillPages(one, 100)).toEqual([[0], [1]]);
    const two = [u({ h: 60, keepWithNext: true }), u({ h: 30, keepWithNext: true }), u({ h: 30 })];
    expect(fillPages(two, 100)).toEqual([[0], [1, 2]]);
  });

  it('handles a grid/budget header row flagged keep-with-next', () => {
    const units = [
      u({ h: 60 }),
      u({ h: 25, keepWithNext: true, pageStartExtra: 0 }), // group/head row
      u({ h: 30, pageStartExtra: 25 }), // first data row (repeat head if it opens)
      u({ h: 50, pageStartExtra: 25 }),
    ];
    expect(fillPages(units, 100)).toEqual([[0], [1, 2], [3]]);
  });
});

describe('fillPages — per-physical-page budgets (skip first)', () => {
  it('uses the larger page-0 budget when header/footer are skipped only on page 1', () => {
    const units = Array.from({ length: 5 }, () => u({ h: 50 }));
    const budgetFor = (page: number) => (page === 0 ? 100 : 80);
    expect(fillPages(units, budgetFor)).toEqual([[0, 1], [2], [3], [4]]);
  });

  it('checks oversized placement against the fresh page budget where it will land', () => {
    const units = [u({ h: 50 }), u({ h: 90 }), u({ h: 10 })];
    const budgetFor = (page: number) => (page === 0 ? 100 : 80);
    expect(fillPages(units, budgetFor)).toEqual([[0], [1], [2]]);
  });
});

describe('fillPages — breaks and zero-height units', () => {
  it('preserves manual breaks and drops blank pages between consecutive breaks', () => {
    const units = [
      u({ h: 20 }),
      u({ h: 0, unitKind: 'break' }),
      u({ h: 0, unitKind: 'break' }),
      u({ h: 20 }),
    ];
    expect(fillPages(units, 100)).toEqual([[0], [3]]);
  });

  it('ignores leading/trailing breaks and zero-height-only content', () => {
    expect(fillPages([u({ h: 0, unitKind: 'break' }), u({ h: 20 }), u({ h: 0, unitKind: 'break' })], 100)).toEqual([[1]]);
    expect(fillPages([u({ h: 0 }), u({ h: 0, unitKind: 'break' }), u({ h: 0 })], 100)).toEqual([]);
  });

  it('keeps structural zero-height units on a content page without costing height', () => {
    expect(fillPages([u({ h: 0 }), u({ h: 20 }), u({ h: 0 })], 100)).toEqual([[0, 1, 2]]);
    expect(fillPages([u({ h: 60 }), u({ h: 0 }), u({ h: 40 })], 100)).toEqual([[0, 1, 2]]);
    expect(fillPages([u({ h: 60 }), u({ h: 0 }), u({ h: 50 })], 100)).toEqual([[0, 1], [2]]);
  });

  it('breakBefore starts a new page only when the current page has content', () => {
    const units = [u({ h: 20 }), u({ h: 30, breakBefore: true }), u({ h: 10 })];
    expect(fillPages(units, 100)).toEqual([[0], [1, 2]]);
    const atStart = [u({ h: 20, breakBefore: true })];
    expect(fillPages(atStart, 100)).toEqual([[0]]);
  });
});

describe('isCategoryHeadingBeforeTable', () => {
  const categoryRepeat = { type: 'repeat', collection: 'categories', children: [] } as unknown as ReportBlock;
  const labelField = { type: 'field', field: 'categoryLabel' } as unknown as ReportBlock;
  const elementsTable = { type: 'table', collection: 'elementsOfCategory' } as unknown as ReportBlock;

  it('matches the Category Breakdown label field directly before its elements table', () => {
    expect(isCategoryHeadingBeforeTable(labelField, elementsTable, categoryRepeat)).toBe(true);
  });

  it('does not drag spacers, images, notes or other tables along', () => {
    expect(isCategoryHeadingBeforeTable({ type: 'spacer' } as ReportBlock, elementsTable, categoryRepeat)).toBe(false);
    expect(isCategoryHeadingBeforeTable({ type: 'field', field: 'notes' } as ReportBlock, elementsTable, categoryRepeat)).toBe(false);
    expect(isCategoryHeadingBeforeTable(labelField, { type: 'table', collection: 'elements' } as ReportBlock, categoryRepeat)).toBe(false);
    expect(isCategoryHeadingBeforeTable(labelField, elementsTable, { type: 'repeat', collection: 'days', children: [] } as unknown as ReportBlock)).toBe(false);
    expect(isCategoryHeadingBeforeTable(labelField, elementsTable, undefined)).toBe(false);
  });
});

describe('shouldKeepRepeatChildWithNext', () => {
  const categoryRepeat = { type: 'repeat', collection: 'categories', children: [] } as unknown as ReportBlock;
  const categoryLabel = { type: 'field', field: 'categoryLabel' } as unknown as ReportBlock;
  const elementsTable = { type: 'table', collection: 'elementsOfCategory' } as unknown as ReportBlock;

  const elementRepeat = { type: 'repeat', collection: 'elements', category: 'props', children: [] } as unknown as ReportBlock;
  const elementLabel = { type: 'field', field: 'elementName' } as unknown as ReportBlock;
  const elementSummary = { type: 'text', text: 'Scenes: {{sceneCount}} · Pages: {{totalPages}}' } as unknown as ReportBlock;
  const scenesTable = { type: 'table', collection: 'scenesOfElement' } as unknown as ReportBlock;
  const elementChildren = [elementLabel, elementSummary, scenesTable];

  it('preserves the Category Breakdown label → table behavior only when rows render', () => {
    const categoryChildren = [categoryLabel, elementsTable];
    expect(shouldKeepRepeatChildWithNext(categoryChildren, 0, categoryRepeat, () => true)).toBe(true);
    expect(shouldKeepRepeatChildWithNext(categoryChildren, 0, categoryRepeat, () => false)).toBe(false);
    expect(shouldKeepRepeatChildWithNext(categoryChildren, 1, categoryRepeat, () => true)).toBe(false);
  });

  it('keeps the Element Breakdown label + summary with the first table data row', () => {
    expect(shouldKeepRepeatChildWithNext(elementChildren, 0, elementRepeat, () => true)).toBe(true);
    expect(shouldKeepRepeatChildWithNext(elementChildren, 1, elementRepeat, () => true)).toBe(true);
  });

  it('keeps the Element Breakdown label with the summary when the table is empty, but not the summary with the next item', () => {
    expect(shouldKeepRepeatChildWithNext(elementChildren, 0, elementRepeat, () => false)).toBe(true);
    expect(shouldKeepRepeatChildWithNext(elementChildren, 1, elementRepeat, () => false)).toBe(false);
    // The rows check is asked about the table child (index 2), not the summary.
    const asked: number[] = [];
    expect(shouldKeepRepeatChildWithNext(elementChildren, 1, elementRepeat, (idx) => { asked.push(idx); return false; })).toBe(false);
    expect(asked).toEqual([2]);
  });

  it('does not link arbitrary blocks, spacers or other tables', () => {
    expect(shouldKeepRepeatChildWithNext([elementLabel, elementSummary, { type: 'table', collection: 'elements' } as ReportBlock], 0, elementRepeat, () => true)).toBe(false);
    expect(shouldKeepRepeatChildWithNext([{ type: 'spacer' } as ReportBlock, elementSummary, scenesTable], 1, elementRepeat, () => true)).toBe(false);
    expect(shouldKeepRepeatChildWithNext([{ type: 'text', text: 'note' } as ReportBlock, scenesTable], 0, elementRepeat, () => true)).toBe(false);
    expect(shouldKeepRepeatChildWithNext([elementLabel, elementSummary, scenesTable], 0, { type: 'repeat', collection: 'days', children: [] } as unknown as ReportBlock, () => true)).toBe(false);
  });

  it('an empty element table chain keeps label+summary together but does not drag the next item', () => {
    // Mirrors the heading loop: label keepWithNext=true, summary keepWithNext=false.
    const units = [
      u({ h: 75 }), // prior content
      u({ h: 20, keepWithNext: true }), // elementName label
      u({ h: 15, keepWithNext: false }), // short summary (empty table → no keep)
      u({ h: 80 }), // next repeat item
    ];
    expect(fillPages(units, 100)).toEqual([[0], [1, 2], [3]]);
  });
});

describe('title folding helpers', () => {
  it('folds the title into the first non-break unit and marks titleOn', () => {
    const units = [u({ h: 0, unitKind: 'break' }), u({ h: 10 }), u({ h: 20 })];
    foldBlockTitle(units, 15);
    expect(units[0].h).toBe(0);
    expect(units[1].h).toBe(25);
    expect(units[1].titleOn).toBe(true);
    expect(units[2].h).toBe(20);
  });

  it('folds an outer title into a first unit that already holds a nested title', () => {
    const units = [u({ h: 10, titleOn: true }), u({ h: 20 })];
    foldBlockTitle(units, 15);
    expect(units[0].h).toBe(25); // nested + outer title both stay on the opening unit
    expect(units[0].titleOn).toBe(true);
    expect(units[1].h).toBe(20);
    reserveRepeatedTitles(units, 15);
    expect(units[0].pageStartExtra).toBe(0);
    expect(units[1].pageStartExtra).toBe(15);
  });

  it('reserves repeated-title height on every unit after the title carrier (including nested title units)', () => {
    const units = [
      u({ h: 10, pageStartExtra: 3, titleOn: true }),
      u({ h: 20, pageStartExtra: 5, titleOn: true }),
      u({ h: 15, pageStartExtra: 2 }),
      u({ h: 0, unitKind: 'break' }),
    ];
    reserveRepeatedTitles(units, 12);
    expect(units[0].pageStartExtra).toBe(3); // this block's title is already in h → no double count
    expect(units[1].pageStartExtra).toBe(17); // nested title unit still needs the outer repeated title
    expect(units[2].pageStartExtra).toBe(14);
    expect(units[3].pageStartExtra).toBe(0);
  });

  it('fold + repeat reservation leaves a page-opening title-sized unit exactly fitted', () => {
    const units = [u({ h: 70 })];
    foldBlockTitle(units, 30);
    reserveRepeatedTitles(units, 30);
    expect(fillPages(units, 100)).toEqual([[0]]);
  });
});
