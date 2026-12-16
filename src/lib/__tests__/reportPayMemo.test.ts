import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  BudgetCurrency, DailyReport, DailyReportActuals, DailyReportBaselineCrew, Project,
} from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { computeCostReport } from '../budget/costReport';
import { buildReportPayMemo } from '../budget/reportPayMemo';
import { starterPayProfiles } from '../payProfiles';
import { reviewDailyReport, type ReportConfirmation } from '../dailyReportReview';
import type { CapturedPay, PayAssignment, PayRate } from '../payTypes';
import { ReportPayMemo } from '../../components/budget/ReportPayMemo';

const CREW: DailyReportBaselineCrew = {
  slotId: 's1',
  personId: 'p1',
  name: 'Anna',
  roleKey: 'operator',
  roleLabel: 'Operator',
  dept: 'Camera',
  plannedCall: '08:00',
};

const DAY_RATE: PayRate = {
  unit: 'day',
  cents: 50000,
  currency: 'GBP',
  fx: 1.25,
};

function makeProject(opts: { base?: string; currencies?: BudgetCurrency[] } = {}) {
  const base = opts.base || 'USD';
  const project = makeBlankProject('Pay Memo Test');
  project.budget = featureBudget();
  const budget = project.budget;
  budget.settings = {
    ...budget.settings,
    currency: base,
    currencySymbol: base === 'GBP' ? '£' : base === 'USD' ? '$' : base,
  };
  budget.currencies = opts.currencies ?? [
    { code: base, symbol: budget.settings.currencySymbol, rateToBase: 1 },
    ...(base === 'USD' ? [{ code: 'GBP', symbol: '£', rateToBase: 1.25 }] : []),
    { code: 'EUR', symbol: '€' },
  ];
  const account = budget.accounts.find(a => a.number === '1100')!;
  const version = activeBudgetVersion(budget)!;
  version.lines = [
    makeBudgetLine({
      accountId: account.id,
      description: 'Camera operator',
      qty: 1,
      rateCents: 50000,
      unit: 'unit-day',
      currency: base,
      fxRate: 1,
      sort: 0,
    }),
  ];
  return { project, line: version.lines[0], versionId: version.id, account };
}

function makeReport(init: {
  id?: string;
  revision?: number;
  date?: string;
  dayLabel?: string;
  crew?: DailyReportBaselineCrew[];
  actuals?: DailyReportActuals;
  pay?: CapturedPay;
  payOverrides?: Record<string, PayAssignment>;
  history?: DailyReport[];
  confirmation?: ReportConfirmation;
  status?: 'draft' | 'confirmed';
} = {}): DailyReport {
  const date = init.date ?? '2026-12-10';
  const dayLabel = init.dayLabel ?? 'Day 1';
  const report = {
    id: init.id ?? 'report-1',
    status: init.status ?? 'draft',
    revision: init.revision ?? 1,
    createdAt: '2026-12-10T07:00:00Z',
    source: {
      scheduleVersionId: 'sv',
      calendarVersionId: 'cv',
      sectionIndex: 0,
      date,
      dayLabel,
    },
    baseline: {
      dayLabel,
      date,
      chronoDay: 1,
      generalCall: '08:00',
      plannedWrap: '20:00',
      firstCall: '08:00',
      plannedLunchMin: 60,
      breaks: [],
      crew: init.crew ?? [CREW],
      cast: [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    // 08:00–20:00 with a 60m lunch = 660 worked minutes (60m OT on the 10h day).
    actuals: init.actuals ?? {
      day: { wrap: '20:00', lunch: { kind: 'minutes', minutes: 60 } },
    },
    ...(init.pay ? { pay: init.pay } : {}),
    ...(init.payOverrides ? { payOverrides: init.payOverrides } : {}),
    ...(init.confirmation ? { confirmation: init.confirmation } : {}),
    ...(init.history ? { history: init.history } : {}),
  };
  return report as unknown as DailyReport;
}

function capturedPay(
  sources: CapturedPay['sources'],
  settings?: Partial<CapturedPay['settings']>,
  currency = 'GBP',
): CapturedPay {
  return {
    currency,
    settings: {
      profiles: starterPayProfiles(),
      ...settings,
    },
    sources,
  };
}

function costReportFor(project: Project, opts: { asOf?: string; from?: string; to?: string } = {}) {
  const report = computeCostReport(project, {
    asOf: opts.asOf ?? '2026-12-31',
    ...(opts.from ? { from: opts.from } : {}),
    ...(opts.to ? { to: opts.to } : {}),
  });
  if (!report) throw new Error('Cost report unavailable');
  return report;
}

describe('report pay memo (RM-361 Wave 4 confirmed + separate drafts)', () => {
  it('groups a linked line draft rate by matching Budget version line and converts to base currency', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = {
      ...DAY_RATE,
      lineId: line.id,
      versionId,
      description: 'Camera operator',
    };
    project.dailyReports = [
      makeReport({ pay: capturedPay({ 'crew:s1': { rate } }) }),
    ];
    const cost = costReportFor(project);
    const memo = buildReportPayMemo(project, cost);

    expect(memo.baseCurrency).toBe('USD');
    expect(memo.versionId).toBe(cost.versionId);
    expect(memo.confirmed.groups).toEqual([]);
    expect(memo.drafts.incomplete).toBe(false);
    expect(memo.drafts.groups).toHaveLength(1);
    expect(memo.drafts.groups[0]).toMatchObject({
      section: 'draft',
      kind: 'line',
      key: `line:${line.id}`,
      label: 'Camera operator',
    });
    expect(memo.drafts.groups[0].detail).toContain('1100');
    // £500/10h day + 60m @1.5 = £575 total (£75 OT), × 1.25 USD/GBP.
    expect(memo.drafts.totals).toMatchObject({
      otCents: 9375,
      totalCents: 71875,
      rowCount: 1,
      countedCount: 1,
      coveredCount: 0,
      unknownCount: 0,
      issueCount: 0,
      reportCount: 1,
    });
    expect(memo.drafts.groups[0].rows[0]).toMatchObject({
      section: 'draft',
      name: 'Anna',
      groupKind: 'line',
      lineId: line.id,
      localOtCents: 7500,
      localTotalCents: 57500,
      otCents: 9375,
      totalCents: 71875,
      covered: false,
      incomplete: false,
    });
    expect(memo.drafts.groups[0].rows[0].issues).toEqual([]);
  });

  it('re-converts captured fx through the live currency table after a base-currency switch', () => {
    const { project, line, versionId } = makeProject();
    // Captured while the report base was GBP: rate is in GBP with fx 1.
    // The Cost Report base is now USD, whose table says GBP = 1.25 USD.
    const rate: PayRate = { ...DAY_RATE, fx: 1, lineId: line.id, versionId };
    project.dailyReports = [
      makeReport({ pay: capturedPay({ 'crew:s1': { rate } }, undefined, 'GBP') }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));
    expect(memo.baseCurrency).toBe('USD');
    expect(memo.drafts.totals).toMatchObject({
      otCents: 9375,
      totalCents: 71875,
      countedCount: 1,
      unknownCount: 0,
    });
    expect(memo.drafts.groups[0].rows[0]).toMatchObject({
      localOtCents: 7500,
      localTotalCents: 57500,
      otCents: 9375,
      totalCents: 71875,
      incomplete: false,
    });
  });

  it('falls back to one day group when a linked line is not from the matching Budget version', () => {
    const { project, line } = makeProject();
    const rate: PayRate = {
      ...DAY_RATE,
      lineId: line.id,
      versionId: 'some-other-version',
    };
    project.dailyReports = [
      makeReport({ id: 'report-day', pay: capturedPay({ 'crew:s1': { rate } }) }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));

    expect(memo.drafts.groups).toHaveLength(1);
    expect(memo.drafts.groups[0]).toMatchObject({
      section: 'draft',
      kind: 'day',
      key: 'day:report-day',
      label: 'Day 1',
      date: '2026-12-10',
      reportId: 'report-day',
    });
    expect(memo.drafts.groups[0].rows[0].groupKind).toBe('day');
    expect(memo.drafts.groups[0].rows[0].lineId).toBeUndefined();
    expect(memo.drafts.groups[0].rows[0].attributionNote).toMatch(/another version/);
    // Still counted once at day level — nothing lost or doubled.
    expect(memo.drafts.totals).toMatchObject({ otCents: 9375, totalCents: 71875, countedCount: 1 });
    expect(memo.drafts.incomplete).toBe(false);
  });

  it('never double-counts a covered duplicate assignment', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };
    project.dailyReports = [
      makeReport({
        crew: [
          CREW,
          { ...CREW, slotId: 's2', roleKey: 'assistant', roleLabel: 'Assistant' },
        ],
        pay: capturedPay(
          { 'crew:s1': { rate } },
          { people: { 'crew:p1': { disposition: 'separate' } } },
        ),
        payOverrides: { 'crew:s2': { disposition: 'covered' } },
      }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));

    expect(memo.drafts.totals).toMatchObject({
      rowCount: 2,
      countedCount: 1,
      coveredCount: 1,
      otCents: 9375,
      totalCents: 71875,
    });
    const coveredRow = memo.drafts.groups.flatMap(g => g.rows).find(row => row.covered)!;
    expect(coveredRow.name).toBe('Anna');
    expect(coveredRow.otCents).toBeUndefined();
    expect(coveredRow.totalCents).toBeUndefined();
    expect(memo.drafts.notes.join(' ')).toMatch(/covered assignment.*not counted separately/i);
  });

  it('flags unresolved covered assignments in memo totals instead of silently dropping them', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };
    project.dailyReports = [
      makeReport({
        crew: [
          CREW,
          { ...CREW, slotId: 's2', roleKey: 'assistant', roleLabel: 'Assistant' },
        ],
        pay: capturedPay({
          'crew:s1': { rate },
          'crew:s2': { rate },
        }),
        payOverrides: {
          'crew:s1': { disposition: 'covered' },
          'crew:s2': { disposition: 'covered' },
        },
      }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));
    expect(memo.drafts.totals).toMatchObject({
      rowCount: 2,
      countedCount: 0,
      coveredCount: 0,
      unknownCount: 2,
    });
    expect(memo.drafts.incomplete).toBe(true);
    expect(memo.drafts.notes.join(' ')).toMatch(/2 covered assignments unresolved/i);
    const rows = memo.drafts.groups.flatMap(group => group.rows);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.covered).toBe(false);
      expect(row.incomplete).toBe(true);
      expect(row.issues.join(' ')).toMatch(/Covered assignment needs another separately paid assignment/);
      expect(row.totalCents).toBeUndefined();
    }
    expect(memo.drafts.groups[0].incomplete).toBe(true);
    expect(memo.drafts.groups[0].unknownCount).toBe(2);
  });

  it('keeps foreign/missing conversion unknown instead of zero and stays closed by default', () => {
    const { project, line, versionId } = makeProject({
      currencies: [
        { code: 'USD', symbol: '$', rateToBase: 1 },
        { code: 'GBP', symbol: '£' }, // no saved rate
        { code: 'EUR', symbol: '€' },
      ],
    });
    const rate: PayRate = {
      ...DAY_RATE,
      fx: 0, // unusable captured conversion; not a 1:1 or zero-rate fallback
      lineId: line.id,
      versionId,
    };
    project.dailyReports = [
      makeReport({ pay: capturedPay({ 'crew:s1': { rate } }) }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));

    const row = memo.drafts.groups[0].rows[0];
    expect(row.otCents).toBeUndefined();
    expect(row.totalCents).toBeUndefined();
    expect(row.unknownReason).toBe('fx-missing');
    expect(row.localOtCents).toBe(7500);
    expect(row.localTotalCents).toBe(57500);
    expect(row.issues.join(' ')).toContain('Missing FX rate for GBP');
    expect(row.incomplete).toBe(true);
    expect(memo.drafts.totals).toMatchObject({
      countedCount: 0,
      unknownCount: 1,
      otCents: 0,
      totalCents: 0,
    });
    expect(memo.drafts.groups[0].countedCount).toBe(0);
    expect(memo.drafts.incomplete).toBe(true);
    expect(memo.drafts.notes.join(' ')).toMatch(/currency conversion unavailable/i);

    const html = renderToStaticMarkup(React.createElement(ReportPayMemo, { model: memo }));
    // Closed by default: no memo panel, no totals, opt-in button present.
    expect(html).toContain('data-report-pay-memo-toggle');
    expect(html).not.toContain('data-report-pay-memo-panel');
    expect(html).not.toContain('data-report-pay-ot');
    expect(html).not.toContain('data-report-pay-confirmed');
  });

  it('scopes drafts to saved draft reports by report date/asOf and omits history and reports without pay', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };
    const good = makeReport({
      id: 'in-scope',
      date: '2026-12-10',
      pay: capturedPay({ 'crew:s1': { rate } }),
      history: [
        // Prior draft snapshot — must never be counted on top of the current report.
        makeReport({
          id: 'prior',
          date: '2026-12-10',
          pay: capturedPay({ 'crew:s1': { rate: { ...DAY_RATE, cents: 999900, lineId: line.id, versionId } } }),
        }),
      ],
    });
    const outsidePeriod = makeReport({
      id: 'too-early',
      date: '2026-11-01',
      pay: capturedPay({ 'crew:s1': { rate } }),
    });
    const afterAsOf = makeReport({
      id: 'too-late',
      date: '2026-12-20',
      pay: capturedPay({ 'crew:s1': { rate } }),
    });
    const noPay = makeReport({ id: 'no-pay', date: '2026-12-11' });
    project.dailyReports = [good, outsidePeriod, afterAsOf, noPay];

    const memo = buildReportPayMemo(
      project,
      costReportFor(project, { asOf: '2026-12-15', from: '2026-12-01', to: '2026-12-31' }),
    );

    expect(memo.confirmed.groups).toEqual([]);
    expect(memo.drafts.totals).toMatchObject({
      reportCount: 1,
      rowCount: 1,
      countedCount: 1,
      otCents: 9375,
      totalCents: 71875,
    });
    expect(memo.drafts.omitted).toEqual({ missingPayReports: 1, missingFrozenReports: 0 });
    expect(memo.drafts.incomplete).toBe(true); // missing captured pay on an in-scope draft
    expect(memo.drafts.notes.join(' ')).toMatch(/no captured pay/i);
    expect(memo.drafts.groups.flatMap(g => g.rows)).toHaveLength(1);
  });

  it('excludes undated reports when an as-of or date bound is active', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };
    project.dailyReports = [
      makeReport({ id: 'undated', date: '', pay: capturedPay({ 'crew:s1': { rate } }) }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project, { asOf: '2026-12-31' }));
    expect(memo.drafts.groups).toEqual([]);
    expect(memo.drafts.totals).toMatchObject({ reportCount: 0, rowCount: 0, countedCount: 0 });
    expect(memo.drafts.omitted).toEqual({ missingPayReports: 0, missingFrozenReports: 0 });
  });

  it('omits a draft report with no captured pay rather than showing zero pay', () => {
    const { project } = makeProject();
    project.dailyReports = [makeReport({ id: 'no-pay', date: '2026-12-10' })];
    const memo = buildReportPayMemo(project, costReportFor(project));

    expect(memo.drafts.groups).toEqual([]);
    expect(memo.drafts.totals).toMatchObject({
      reportCount: 0,
      rowCount: 0,
      countedCount: 0,
      otCents: 0,
      totalCents: 0,
    });
    expect(memo.drafts.omitted.missingPayReports).toBe(1);
    expect(memo.drafts.incomplete).toBe(true);
  });

  it('uses frozen rows of the latest confirmed revision and shows an open correction draft separately without double counting', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };

    // Revision 1 confirmed — older, must be ignored once revision 2 is confirmed.
    const rev1 = makeReport({
      id: 'report-1',
      revision: 1,
      status: 'confirmed',
      pay: capturedPay({ 'crew:s1': { rate } }),
      confirmation: {
        confirmedAt: '2026-12-10T21:00:00Z',
        review: {
          blocking: [],
          warnings: [],
          rows: [{
            ...reviewDailyReport(
              makeReport({
                revision: 1,
                status: 'confirmed',
                pay: capturedPay({ 'crew:s1': { rate } }),
              }),
            ).rows[0],
            name: 'Old Confirmed Anna',
            otCents: 1000,
            totalCents: 10000,
          }],
        },
      },
    });

    // Revision 2 confirmed — latest; frozen rows deliberately differ from live terms.
    const rev2Base = makeReport({
      id: 'report-1',
      revision: 2,
      status: 'confirmed',
      pay: capturedPay({ 'crew:s1': { rate } }),
    });
    const rev2 = makeReport({
      id: 'report-1',
      revision: 2,
      status: 'confirmed',
      pay: capturedPay({ 'crew:s1': { rate } }),
      confirmation: {
        confirmedAt: '2026-12-10T22:00:00Z',
        review: {
          blocking: [],
          warnings: [],
          rows: [{
            ...reviewDailyReport(rev2Base).rows[0],
            name: 'Frozen Anna',
            otCents: 8000,
            totalCents: 80000,
          }],
        },
      },
      history: [rev1],
    });
    // Even if someone edits live terms on the confirmed object, frozen rows win.
    rev2.actuals = { day: { wrap: '23:00', lunch: { kind: 'missed' } } };
    rev2.pay = undefined;

    // Revision 3 open correction draft: resolves its own editable values.
    const rev3 = makeReport({
      id: 'report-1',
      revision: 3,
      status: 'draft',
      actuals: { day: { wrap: '22:00', lunch: { kind: 'minutes', minutes: 60 } } },
      pay: capturedPay({ 'crew:s1': { rate } }),
      history: [rev1, rev2],
    });

    project.dailyReports = [rev3];
    const memo = buildReportPayMemo(project, costReportFor(project));

    expect(memo.confirmed.totals).toMatchObject({
      reportCount: 1,
      rowCount: 1,
      countedCount: 1,
      otCents: 10000, // 8000 local GBP × 1.25
      totalCents: 100000, // 80000 local GBP × 1.25
    });
    const frozenRow = memo.confirmed.groups[0].rows[0];
    expect(frozenRow).toMatchObject({
      section: 'confirmed',
      name: 'Frozen Anna',
      reportRevision: 2,
      otCents: 10000,
      totalCents: 100000,
    });

    // Correction draft is separate, marked, and never added to confirmed totals.
    expect(memo.drafts.correctionDraftReports).toBe(1);
    expect(memo.drafts.notes.join(' ')).toMatch(/correction draft.*shown separately/i);
    expect(memo.drafts.totals).toMatchObject({
      reportCount: 1,
      rowCount: 1,
      countedCount: 1,
      otCents: 31250,
      totalCents: 93750,
    });
    expect(memo.drafts.groups[0].rows[0]).toMatchObject({
      section: 'draft',
      name: 'Anna',
      reportRevision: 3,
      otCents: 31250,
      totalCents: 93750,
    });
    // The model exposes no combined confirmed+draft total.
    expect(Object.keys(memo)).not.toContain('totals');
  });

  it('counts a confirmed report with missing frozen rows as incomplete instead of recomputing', () => {
    const { project, line, versionId } = makeProject();
    const rate: PayRate = { ...DAY_RATE, lineId: line.id, versionId };
    project.dailyReports = [
      makeReport({
        id: 'confirmed-no-snapshot',
        status: 'confirmed',
        pay: capturedPay({ 'crew:s1': { rate } }),
      }),
    ];
    const memo = buildReportPayMemo(project, costReportFor(project));

    expect(memo.confirmed.groups).toEqual([]);
    expect(memo.confirmed.omitted.missingFrozenReports).toBe(1);
    expect(memo.confirmed.incomplete).toBe(true);
    expect(memo.confirmed.totals).toMatchObject({ countedCount: 0, otCents: 0, totalCents: 0 });
    expect(memo.confirmed.notes.join(' ')).toMatch(/frozen pay rows/i);
    expect(memo.drafts.groups).toEqual([]);
  });
});
