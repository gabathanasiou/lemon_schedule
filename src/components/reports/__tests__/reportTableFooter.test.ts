import { describe, expect, it } from 'vitest';
import type { Project, ReportBlock } from '../../../types';
import type { ReportCtx, ReportCollectionItem } from '../../../lib/reportData';
import type { ReportFieldDef } from '../../../lib/reportFields';
import type { ReportSummary } from '../../../lib/reportSummary';
import { hasTableFooter, resolveCollectionTableRows, resolveTableFooterCells } from '../reportTableFooter';

// RM-361 Wave 6 — collection table footer evaluated once from full filtered rows.

const project = {
  budget: {
    settings: { currency: 'USD', currencySymbol: '$', decimals: 2, negativeStyle: 'minus' },
    currencies: [{ code: 'USD', symbol: '$', rateToBase: 1 }],
  },
} as unknown as Project;

const row = (key: string, dept: string, cents: number | undefined) => ({
  key: `crew:${key}`, personKey: key, name: key, role: 'Operator', dept,
  ...(cents !== undefined ? { otCents: cents } : {}),
});

const rows = [row('a', 'Camera', 37500), row('b', 'Sound', 7500), row('c', 'Camera', undefined)] as unknown as ReportCollectionItem[];

const day = {
  report: { id: 'r1', baseline: { crew: [], breaks: [] }, actuals: {} },
  rows,
  date: '2026-12-10', label: 'Day 1', baseCurrency: 'USD',
};

const ctx = { project, reportedDays: [day] } as unknown as ReportCtx;

function field(key: string, extra: Partial<ReportFieldDef> & Record<string, unknown>): ReportFieldDef {
  return { key, label: key, group: 'Test', scope: 'reportedCrew', get: () => '', ...extra } as unknown as ReportFieldDef;
}

const fieldMap: Record<string, ReportFieldDef> = {
  reportedCrewRole: field('reportedCrewRole', {
    label: 'Role',
    get: (_c: any, it: any) => it?.role || '',
  }),
  reportedCrewBonus: field('reportedCrewBonus', {
    label: 'Bonus',
    get: (_c: any, it: any) => (typeof it?.otCents === 'number' ? 'Has cost' : ''),
  }),
  reportedCrewOtCost: field('reportedCrewOtCost', {
    label: 'OT cost',
    numeric: 'cents',
    get: (_c: any, it: any) => (typeof it?.otCents === 'number' ? `$${(it.otCents / 100).toFixed(2)}` : 'Unpriced'),
    getNumeric: (_c: any, it: any) => (typeof it?.otCents === 'number' ? it.otCents : null),
    getCurrency: (_c: any, it: any) => it?.currency || 'USD',
  }),
  reportedDayOtCost: field('reportedDayOtCost', {
    scope: 'reportedDays',
    numeric: 'cents',
    getNumeric: (_c: any, it: any) => (it?.rows ? it.rows.filter((r: any) => typeof r.otCents === 'number').reduce((a: number, r: any) => a + r.otCents, 0) : null),
    getCurrency: (_c: any, it: any) => it?.baseCurrency || 'USD',
  }),
};

const table = (extra: Partial<ReportBlock> = {}): ReportBlock => ({
  id: 't1', type: 'table', collection: 'reportedCrew',
  columns: [
    { id: 'c1', field: 'reportedCrewRole', width: 50 },
    { id: 'c2', field: 'reportedCrewOtCost', width: 50 },
  ],
  ...extra,
} as ReportBlock);

describe('resolveTableFooterCells', () => {
  it('aligns literal text and parentRows summaries over the full filtered rows', () => {
    const spec: ReportSummary = { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } };
    const cells = resolveTableFooterCells(table({ summaryFooter: { cells: ['Total', spec] } }), ctx, fieldMap, rows);
    expect(cells).toEqual(['Total', '$450.00 known · 1 unpriced']);
  });

  it('counts parent rows and leaves missing columns blank', () => {
    const count: ReportSummary = { op: 'count', scope: { kind: 'parentRows' } };
    const cells = resolveTableFooterCells(table({ summaryFooter: { cells: [count] } }), ctx, fieldMap, rows);
    expect(cells).toEqual(['3', '']);
  });

  it('evaluates a scoped reported collection independently of pagination', () => {
    const spec: ReportSummary = { op: 'sum', field: 'reportedDayOtCost', scope: { kind: 'collection', collection: 'reportedDays' } };
    const cells = resolveTableFooterCells(table({ summaryFooter: { cells: ['', spec] } }), ctx, fieldMap, rows);
    expect(cells?.[1]).toBe('$450.00');
  });

  it('resolves displayed rows (itemFilter + skip-empty) for the shared footer preview', () => {
    const raw = [
      { key: 'crew:a', personKey: 'a', name: 'a', role: 'Camera', otCents: 1000 },
      { key: 'crew:b', personKey: 'b', name: 'b', role: 'Camera', otCents: undefined },
      { key: 'crew:c', personKey: 'c', name: 'c', role: 'Sound', otCents: 2000 },
    ] as unknown as ReportCollectionItem[];
    const block = table({
      itemFilter: { field: 'reportedCrewRole', values: ['Camera'] },
      columns: [
        { id: 'c1', field: 'reportedCrewRole', width: 50 },
        { id: 'c2', field: 'reportedCrewBonus', width: 50, skipEmpty: true },
        { id: 'c3', field: 'reportedCrewOtCost', width: 50 },
      ],
      summaryFooter: { cells: ['', '', { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }] },
    });
    const rawCtx = {
      ...ctx,
      reportedDays: [{ ...day, rows: raw }],
    } as unknown as ReportCtx;
    const rowsResolved = resolveCollectionTableRows({
      block, ctx: rawCtx, fieldMap, item: rawCtx.reportedDays![0] as any, parentCollection: 'reportedDays',
    });
    expect(rowsResolved.filtered).toHaveLength(2);
    expect(rowsResolved.shown.map((r: any) => r.name)).toEqual(['a']);
    expect(resolveTableFooterCells(block, rawCtx, fieldMap, rowsResolved.shown)?.[2]).toBe('$10.00');
  });

  it('returns null for free tables, rows-mode tables, and empty footers', () => {
    const spec: ReportSummary = { op: 'count', scope: { kind: 'parentRows' } };
    expect(resolveTableFooterCells(table({ custom: true, summaryFooter: { cells: [spec] } }), ctx, fieldMap, rows)).toBeNull();
    expect(resolveTableFooterCells(table({ axis: 'rows', summaryFooter: { cells: [spec] } }), ctx, fieldMap, rows)).toBeNull();
    expect(resolveTableFooterCells(table(), ctx, fieldMap, rows)).toBeNull();
    expect(hasTableFooter(table({ summaryFooter: { cells: [spec] } }))).toBe(true);
    expect(hasTableFooter(table({ custom: true, summaryFooter: { cells: [spec] } }))).toBe(false);
  });
});
