import { describe, expect, it } from 'vitest';
import type { Project } from '../../types';
import type { ReportCtx } from '../reportData';
import type { ReportFieldDef } from '../reportFields';
import {
  composeSummaryToken,
  parseSummaryToken,
  evalReportSummary,
  normalizeReportSummary,
  type ReportSummary,
} from '../reportSummary';
import { resolveReportTokens, resolveReportTokensHtml } from '../reportTokens';

// RM-361 Wave 6 — reusable report summaries over reported rows. Pure logic:
// raw numeric values, currency guards, scoped totals and token integration.

const project = {
  budget: {
    settings: { currency: 'USD', currencySymbol: '$', decimals: 2, negativeStyle: 'minus' },
    currencies: [
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'GBP', symbol: '£', rateToBase: 1.25 },
    ],
  },
} as unknown as Project;

const row = (key: string, dept: string, role: string, cents: number | undefined, extra: Record<string, unknown> = {}) => ({
  key: `crew:${key}`, personKey: key, name: key, role, dept,
  ...(cents !== undefined ? { otCents: cents } : {}), ...extra,
});

const rowA = row('a', 'Camera', 'Operator', 37500, { otMinutes: 120, currency: 'USD' });
const rowB = row('b', 'Sound', 'Mixer', 7500, { otMinutes: 30, currency: 'USD' });
const rowUnpriced = row('c', 'Camera', 'Operator', undefined);

const day1 = {
  report: { id: 'r1', baseline: { crew: [], breaks: [] }, actuals: {} },
  rows: [rowA, rowB, rowUnpriced],
  date: '2026-12-10', label: 'Day 1', baseCurrency: 'USD',
  jobs: 3, otMinutes: 150, otCostCents: 45000, totalCostCents: 0, missingRates: 1, incomplete: true,
};
const day2 = {
  report: { id: 'r2', baseline: { crew: [], breaks: [] }, actuals: {} },
  rows: [row('d', 'Camera', 'Operator', 20000, { currency: 'USD' })],
  date: '2026-12-11', label: 'Day 2', baseCurrency: 'USD',
  jobs: 1, otMinutes: 0, otCostCents: 20000, totalCostCents: 0, missingRates: 0, incomplete: false,
};

const ctx = { project, reportedDays: [day1, day2] } as unknown as ReportCtx;

function field(key: string, extra: Partial<ReportFieldDef> & Record<string, unknown>): ReportFieldDef {
  return { key, label: key, group: 'Test', scope: 'reportedCrew', get: () => '', ...extra } as unknown as ReportFieldDef;
}

const fieldMap: Record<string, ReportFieldDef> = {
  legacyField: field('legacyField', { get: () => 'LEGACY' }),
  reportedCrewRole: field('reportedCrewRole', { get: (_c: any, it: any) => String(it?.role ?? '') }),
  reportedCrewOtCost: field('reportedCrewOtCost', {
    // Deliberately formatted — the evaluator must never sum this string.
    get: (_c: any, it: any) => (typeof it?.otCents === 'number' ? `$${(it.otCents / 100).toFixed(2)}` : 'Unpriced'),
    numeric: 'cents',
    getNumeric: (_c: any, it: any) => (typeof it?.otCents === 'number' ? it.otCents : null),
    getCurrency: (_c: any, it: any) => it?.currency || 'USD',
  }),
  reportedCrewOtMinutes: field('reportedCrewOtMinutes', {
    numeric: 'minutes',
    getNumeric: (_c: any, it: any) => (typeof it?.otMinutes === 'number' ? it.otMinutes : null),
  }),
  reportedCrewHeadcount: field('reportedCrewHeadcount', {
    numeric: 'number',
    getNumeric: () => 1,
  }),
  reportedCrewFormattedOnly: field('reportedCrewFormattedOnly', {
    get: () => '£375.00',
  }),
  reportedDayOtCost: field('reportedDayOtCost', {
    scope: 'reportedDays',
    numeric: 'cents',
    getNumeric: (_c: any, it: any) => (typeof it?.otCostCents === 'number' ? it.otCostCents : null),
    getCurrency: (_c: any, it: any) => it?.baseCurrency || 'USD',
  }),
};

const sumCrewCost = (filter?: { field: string; values: string[] }): ReportSummary => ({
  op: 'sum', field: 'reportedCrewOtCost',
  scope: { kind: 'collection', collection: 'reportedCrew', ...(filter ? { filter } : {}) },
});

describe('summary token round-trip + validation', () => {
  it('round-trips parentRows and collection+filters', () => {
    const parent: ReportSummary = { op: 'count', scope: { kind: 'parentRows' } };
    expect(parseSummaryToken(composeSummaryToken(parent))).toEqual(parent);
    const scoped: ReportSummary = {
      op: 'sum', field: 'reportedCrewOtCost',
      scope: { kind: 'collection', collection: 'reportedCrew', filter: { field: 'department', values: ['Camera'] } },
    };
    expect(parseSummaryToken(composeSummaryToken(scoped))).toEqual(scoped);
  });

  it('drops a meaningless field from Count and rejects malformed descriptors', () => {
    const token = composeSummaryToken({ op: 'count', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } });
    expect(parseSummaryToken(token)).toEqual({ op: 'count', scope: { kind: 'parentRows' } });
    expect(() => composeSummaryToken({ op: 'sum', scope: { kind: 'parentRows' } })).toThrow();
    expect(parseSummaryToken('summary.')).toBeNull();
    expect(parseSummaryToken('summary.%E0%A4%A')).toBeNull();
    expect(parseSummaryToken('summary.' + 'x'.repeat(5000))).toBeNull();
    expect(normalizeReportSummary({ op: 'average', scope: { kind: 'parentRows' } })).toBeNull();
    expect(normalizeReportSummary({ op: 'sum', field: 'x', scope: { kind: 'collection', collection: 'crew' } })).toBeNull();
    expect(normalizeReportSummary({ op: 'sum', field: 'x', scope: { kind: 'collection', collection: 'reportedCrew', filter: { field: 'dept', values: [1] } } })).toBeNull();
    expect(parseSummaryToken('lookup.crew.crewName.x')).toBeNull();
  });
});

describe('evalReportSummary — parentRows and typed arithmetic', () => {
  it('sums raw cents, labels unpriced rows, and never uses formatted values', () => {
    const res = evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }, [rowA, rowB, rowUnpriced]);
    expect(res).toEqual({ text: '$450.00 known · 1 unpriced', value: 45000, known: 2, unpriced: 1 });
  });

  it('formats minutes / numbers and counts rows', () => {
    expect(evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewOtMinutes', scope: { kind: 'parentRows' } }, [rowA, rowB])).toMatchObject({ text: '2h 30m', value: 150, known: 2, unpriced: 0 });
    expect(evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewHeadcount', scope: { kind: 'parentRows' } }, [rowA, rowB])).toMatchObject({ text: '2', value: 2 });
    expect(evalReportSummary(ctx, fieldMap, { op: 'count', scope: { kind: 'parentRows' } }, [rowA, rowB, rowUnpriced])).toEqual({ text: '3', value: 3, known: 3, unpriced: 0 });
  });

  it('refuses formatted-only fields, unknown fields and missing row context', () => {
    const spec = (fieldName: string): ReportSummary => ({ op: 'sum', field: fieldName, scope: { kind: 'parentRows' } });
    expect(evalReportSummary(ctx, fieldMap, spec('reportedCrewFormattedOnly'), [rowA])).toEqual({ text: '#VALUE!', value: null, known: 0, unpriced: 0 });
    expect(evalReportSummary(ctx, fieldMap, spec('missing'), [rowA])).toEqual({ text: '#VALUE!', value: null, known: 0, unpriced: 0 });
    expect(evalReportSummary(ctx, fieldMap, spec('legacyField'), [rowA]).text).toBe('#VALUE!');
    expect(evalReportSummary(ctx, fieldMap, spec('reportedCrewOtCost'), undefined)).toEqual({ text: '#REF!', value: null, known: 0, unpriced: 0 });
  });

  it('renders an explicit empty marker for Sum over no contributing rows', () => {
    const sum = { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } } as ReportSummary;
    expect(evalReportSummary(ctx, fieldMap, sum, [])).toEqual({ text: '—', value: null, known: 0, unpriced: 0 });
    const excluded = field('excluded', {
      numeric: 'cents', getNumeric: () => 100, getCurrency: () => 'USD',
      summaryExcluded: () => true,
    });
    expect(evalReportSummary(ctx, { ...fieldMap, excluded }, { op: 'sum', field: 'excluded', scope: { kind: 'parentRows' } }, [rowA]).text).toBe('—');
  });

  it('handles all-unpriced rows and throwing getters honestly', () => {
    expect(evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }, [rowUnpriced]))
      .toEqual({ text: 'Unpriced', value: null, known: 0, unpriced: 1 });
    const broken = { ...fieldMap, reportedCrewOtCost: field('reportedCrewOtCost', { numeric: 'cents', getNumeric: () => { throw new Error('boom'); } }) };
    expect(evalReportSummary(ctx, broken, { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }, [rowA]).text).toBe('Unpriced');
  });

  it('skips summary-excluded rows and carries extra unpriced counts on partial values', () => {
    const hooked = field('hooked', {
      numeric: 'cents',
      getNumeric: (_c: any, it: any) => (typeof it?.cents === 'number' ? it.cents : null),
      getCurrency: () => 'USD',
      summaryExcluded: (_c: any, it: any) => it?.excluded === true,
      summaryUnpriced: (_c: any, it: any) => it?.extra ?? 0,
    });
    const map = { ...fieldMap, hooked };
    const res = evalReportSummary(
      ctx,
      map,
      { op: 'sum', field: 'hooked', scope: { kind: 'parentRows' } },
      [{ cents: 100 }, { excluded: true }, { cents: 200, extra: 2 }],
    );
    expect(res).toEqual({ text: '$3.00 known · 2 unpriced', value: 300, known: 2, unpriced: 2 });
  });

  it('refuses to combine mixed currencies', () => {
    const gbp = row('g', 'Camera', 'Operator', 10000, { currency: 'GBP' });
    const res = evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }, [rowA, gbp]);
    expect(res).toEqual({ text: 'Mixed currencies', value: null, known: 0, unpriced: 0 });
    const onlyGbp = evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } }, [gbp]);
    expect(onlyGbp).toMatchObject({ text: '£100.00', value: 10000, known: 1, unpriced: 0 });
  });
});

describe('evalReportSummary — reported collections, current day and filters', () => {
  it('aggregates the current reported day and the selected reported days', () => {
    const day = evalReportSummary(ctx, fieldMap, sumCrewCost(), undefined, day1);
    expect(day).toMatchObject({ text: '$450.00 known · 1 unpriced', value: 45000, known: 2, unpriced: 1 });
    const day2Only = evalReportSummary(ctx, fieldMap, sumCrewCost(), undefined, day2);
    expect(day2Only).toMatchObject({ text: '$200.00', value: 20000, known: 1, unpriced: 0 });
    const days = evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'reportedDayOtCost', scope: { kind: 'collection', collection: 'reportedDays' } });
    expect(days).toMatchObject({ text: '$650.00', value: 65000, known: 2, unpriced: 0 });
  });

  it('filters by department (raw reported dept) and registry fields before summing', () => {
    const camera = evalReportSummary(ctx, fieldMap, sumCrewCost({ field: 'department', values: ['Camera'] }), undefined, day1);
    expect(camera).toMatchObject({ text: '$375.00 known · 1 unpriced', value: 37500, known: 1, unpriced: 1 });
    const sound = evalReportSummary(ctx, fieldMap, sumCrewCost({ field: 'department', values: ['Sound'] }), undefined, day1);
    expect(sound).toMatchObject({ text: '$75.00', value: 7500, known: 1, unpriced: 0 });
    const mixer = evalReportSummary(ctx, fieldMap, sumCrewCost({ field: 'reportedCrewRole', values: ['Mixer'] }), undefined, day1);
    expect(mixer).toMatchObject({ text: '$75.00', value: 7500, known: 1, unpriced: 0 });
    const unknownFilter = evalReportSummary(ctx, fieldMap, sumCrewCost({ field: 'nope', values: ['x'] }), undefined, day1);
    expect(unknownFilter.text).toBe('#VALUE!');
  });

  it('refuses child collections without a current reported day and rejects unreported collections', () => {
    expect(evalReportSummary(ctx, fieldMap, sumCrewCost()).text).toBe('#REF!');
    expect(evalReportSummary(ctx, fieldMap, { op: 'sum', field: 'legacyField', scope: { kind: 'collection', collection: 'reportedCrew' } }, undefined, day1).text).toBe('#VALUE!');
    const bad = { op: 'sum', field: 'x', scope: { kind: 'collection', collection: 'crew' } } as unknown as ReportSummary;
    expect(evalReportSummary(ctx, fieldMap, bad).text).toBe('#VALUE!');
  });
});

describe('summary tokens in report text', () => {
  it('resolves plain and HTML tokens with parent rows / current day context', () => {
    const t = composeSummaryToken({ op: 'sum', field: 'reportedCrewOtCost', scope: { kind: 'parentRows' } });
    expect(resolveReportTokens(ctx, fieldMap, `Total: {{${t}}}`, null, undefined, { summaryRows: [rowA, rowB, rowUnpriced] }))
      .toBe('Total: $450.00 known · 1 unpriced');
    expect(resolveReportTokensHtml(ctx, fieldMap, `<p>{{${t}}}</p>`, null, undefined, { summaryRows: [rowA, rowB] }))
      .toBe('<p>$450.00</p>');
    const currentDay = composeSummaryToken(sumCrewCost({ field: 'department', values: ['Camera'] }));
    expect(resolveReportTokens(ctx, fieldMap, `{{${currentDay}}}`, day1))
      .toBe('$375.00 known · 1 unpriced');
  });

  it('uses the containing item as the current reported day, distinct from the two-day selection', () => {
    const child = composeSummaryToken(sumCrewCost());
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, day1))
      .toBe('$450.00 known · 1 unpriced');
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, day2))
      .toBe('$200.00');
    // Whole selection (reportedDays scope) is independent of the containing day.
    const selection = composeSummaryToken({
      op: 'sum', field: 'reportedDayOtCost',
      scope: { kind: 'collection', collection: 'reportedDays' },
    });
    expect(resolveReportTokens(ctx, fieldMap, `{{${selection}}}`, day1)).toBe('$650.00');
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, day1, undefined, { summaryItem: day2 })).toBe('$200.00');
  });

  it('fails loudly for an orphan child scope (no reported day context)', () => {
    const child = composeSummaryToken(sumCrewCost());
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, null)).toBe('#REF!');
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, { label: 'live day' })).toBe('#REF!');
    expect(resolveReportTokensHtml(ctx, fieldMap, `<p>{{${child}}}</p>`, null))
      .toBe('<p><span class="report-cell-error">#REF!</span></p>');
  });

  it('tolerates whitespace around summary tokens in plain and HTML text', () => {
    const child = composeSummaryToken(sumCrewCost());
    expect(resolveReportTokens(ctx, fieldMap, `{{ ${child} }}`, day1)).toBe('$450.00 known · 1 unpriced');
    expect(resolveReportTokensHtml(ctx, fieldMap, `<p>{{ ${child} }}</p>`, day1))
      .toBe('<p>$450.00 known · 1 unpriced</p>');
  });

  it('inherits the enclosing reported day in nested repeats through aux', () => {
    const child = composeSummaryToken(sumCrewCost());
    const innerRow = { key: 'crew:s1', name: 'Inner' };
    expect(resolveReportTokens(ctx, fieldMap, `{{${child}}}`, innerRow, { reportedDay: day1 } as any))
      .toBe('$450.00 known · 1 unpriced');
  });

  it('shows loud errors for invalid/malformed summary tokens instead of blank or field fallback', () => {
    expect(resolveReportTokens(ctx, fieldMap, '{{summary.not-json}}', null)).toBe('#VALUE!');
    expect(resolveReportTokensHtml(ctx, fieldMap, '<p>{{summary.not-json}}</p>', null)).toBe('<p><span class="report-cell-error">#VALUE!</span></p>');
    const noRows = composeSummaryToken({ op: 'count', scope: { kind: 'parentRows' } });
    expect(resolveReportTokens(ctx, fieldMap, `{{${noRows}}}`, null)).toBe('#REF!');
  });

  it('never alters legacy designs or tokens', () => {
    expect(resolveReportTokens(ctx, fieldMap, '{{legacyField}} / {{missing}}', null)).toBe('LEGACY / ');
    expect(resolveReportTokensHtml(ctx, fieldMap, '<p>{{legacyField}}</p>', null)).toBe('<p>LEGACY</p>');
    const t = composeSummaryToken({ op: 'count', scope: { kind: 'parentRows' } });
    expect(resolveReportTokens(ctx, fieldMap, `{{legacyField}} {{${t}}}`, null, undefined, { summaryRows: [rowA, rowB] })).toBe('LEGACY 2');
  });
});
