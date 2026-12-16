import { describe, expect, it } from 'vitest';
import type {
  DailyReport, DailyReportActuals, DailyReportBaselineCrew, Project,
} from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { COVERED_WITHOUT_PAYER_ISSUE, resolveReportPay, type ReportPayRow } from '../dailyReportPay';
import { reviewDailyReport, type ReportConfirmation } from '../dailyReportReview';
import type { CapturedPay, PayAssignment, PayRate } from '../payTypes';
import {
  buildReportedDays, reportedBreaksOf, reportedCrewOf, reportedExceptionsOf, type ReportedDay,
} from '../reportedDays';
import { buildReportCtx, reportItemKey, reportItemLabel, resolveCollection, resolveCollectionItems } from '../reportData';
import { contextualCollectionsFor, validCollections, repeatMenuCollections } from '../reportBlocks';

const CREW: DailyReportBaselineCrew = {
  slotId: 's1',
  personId: 'p1',
  name: 'Anna',
  roleKey: 'operator',
  roleLabel: 'Operator',
  dept: 'Camera',
  plannedCall: '08:00',
};

// £500/10h day, GBP is 1.25 base units (USD) per GBP.
const DAY_RATE: PayRate = { unit: 'day', cents: 50000, currency: 'GBP', fx: 1.25 };

function makeProject(): Project {
  const project = makeBlankProject('Reported Days Test');
  project.budget = featureBudget();
  project.budget.settings = {
    ...project.budget.settings,
    currency: 'USD',
    currencySymbol: '$',
  };
  project.budget.currencies = [
    { code: 'USD', symbol: '$', rateToBase: 1 },
    { code: 'GBP', symbol: '£', rateToBase: 1.25 },
  ];
  return project;
}

function capturedPay(
  sources: CapturedPay['sources'],
  currency = 'USD',
): CapturedPay {
  return {
    currency,
    settings: {
      currency,
      profiles: [],
      departments: {},
      people: {},
    },
    sources,
  } as unknown as CapturedPay;
}

function makeReport(init: {
  id?: string;
  revision?: number;
  status?: 'draft' | 'confirmed';
  date?: string;
  dayLabel?: string;
  crew?: DailyReportBaselineCrew[];
  actuals?: DailyReportActuals;
  pay?: CapturedPay;
  payOverrides?: Record<string, PayAssignment>;
  history?: DailyReport[];
  confirmation?: ReportConfirmation;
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
    // 08:00–20:00 less 60m lunch = 660 worked minutes (60m OT on the 10h day).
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

function confirmed(report: DailyReport, rows?: ReportPayRow[]): DailyReport {
  const confirmedReport = report as DailyReport & { status: string; confirmation?: ReportConfirmation };
  confirmedReport.status = 'confirmed';
  confirmedReport.confirmation = rows
    ? { confirmedAt: '2026-12-10T21:00:00Z', review: { blocking: [], warnings: [], rows } }
    : {
      confirmedAt: '2026-12-10T21:00:00Z',
      review: reviewDailyReport(report),
    };
  return confirmedReport;
}

describe('buildReportedDays', () => {
  it('defaults to the latest confirmed revision and converts frozen rows via the pay memo', () => {
    const project = makeProject();
    const rev1 = confirmed(makeReport({
      revision: 1,
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    // Simulate a later edit that must not affect the frozen confirmed revision.
    rev1.actuals = { day: { wrap: '23:59', lunch: { kind: 'missed' } } };
    rev1.pay = undefined;
    const correction = makeReport({
      revision: 2,
      status: 'draft',
      history: [rev1],
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    });
    project.dailyReports = [correction];

    const days = buildReportedDays(project);
    expect(days).toHaveLength(1);
    expect(days[0].report.revision).toBe(1);
    expect(days[0].date).toBe('2026-12-10');
    expect(days[0].label).toBe('Day 1');
    expect(days[0].baseCurrency).toBe('USD');
    expect(days[0].rows).toBe(rev1.confirmation?.review.rows);
    expect(days[0].jobs).toBe(1);
    expect(days[0].otMinutes).toBe(60);
    // £75 OT and £575 total × 1.25 = $93.75 / $718.75.
    expect(days[0].otCostCents).toBe(9375);
    expect(days[0].totalCostCents).toBe(71875);
    expect(days[0].missingRates).toBe(0);
    expect(days[0].incomplete).toBe(false);
  });

  it('includeDrafts selects the open draft instead of its frozen confirmed sibling', () => {
    const project = makeProject();
    const rev1 = confirmed(makeReport({
      revision: 1,
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    const rev2 = makeReport({
      revision: 2,
      status: 'draft',
      history: [rev1],
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    });
    project.dailyReports = [rev2];

    const days = buildReportedDays(project, { includeDrafts: true });
    expect(days).toHaveLength(1);
    expect(days[0].report.revision).toBe(2);
    expect(days[0].report).toBe(rev2);
    expect(days[0].rows).toEqual(resolveReportPay(rev2));
    expect(days[0].totalCostCents).toBe(71875);
  });

  it('explicit reportId/revision prints an old or draft revision once, without duplicates', () => {
    const project = makeProject();
    const rev1 = confirmed(makeReport({
      revision: 1,
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    // Same old revision appears twice in flat history: still printed once.
    const draft = makeReport({
      revision: 2,
      status: 'draft',
      history: [rev1, rev1],
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    });
    const day2 = confirmed(makeReport({
      id: 'report-2',
      revision: 1,
      date: '2026-12-11',
      dayLabel: 'Day 2',
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    project.dailyReports = [draft, day2];

    const old = buildReportedDays(project, { reportId: 'report-1', revision: 1 });
    expect(old).toHaveLength(1);
    expect(old[0].report).toBe(rev1);

    const currentDraft = buildReportedDays(project, { reportId: 'report-1', revision: 2 });
    expect(currentDraft).toHaveLength(1);
    expect(currentDraft[0].report).toBe(draft);
    expect(currentDraft[0].rows).toEqual(resolveReportPay(draft));

    const byId = buildReportedDays(project, { reportId: 'report-2' });
    expect(byId).toHaveLength(1);
    expect(byId[0].report).toBe(day2);
  });

  it('filters by inclusive date range and never reads live project data', () => {
    const project = makeProject();
    const day1 = confirmed(makeReport({
      id: 'report-1',
      revision: 1,
      date: '2026-12-10',
      dayLabel: 'Day 1',
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    const day2 = confirmed(makeReport({
      id: 'report-2',
      revision: 1,
      date: '2026-12-11',
      dayLabel: 'Day 2',
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }));
    project.dailyReports = [day2, day1];
    // Mutate live project plan data after capture.
    project.crew = {};
    project.productionInfo = { ...(project.productionInfo || {}), paySettings: undefined };

    const range = buildReportedDays(project, { from: '2026-12-10', to: '2026-12-10' });
    expect(range.map(d => d.date)).toEqual(['2026-12-10']);
    expect(range[0].report).toBe(day1);

    const all = buildReportedDays(project);
    expect(all.map(d => d.date)).toEqual(['2026-12-10', '2026-12-11']);
    expect(all.every(d => !d.incomplete)).toBe(true);
  });

  it('counts missing rates and uncovered duplicate assignments honestly', () => {
    const project = makeProject();
    const noRate = makeReport({
      id: 'unpriced',
      revision: 1,
      pay: capturedPay({ 'crew:s1': {} }),
    });
    const covered = confirmed(makeReport({
      id: 'covered',
      revision: 1,
      date: '2026-12-11',
      dayLabel: 'Day 2',
      crew: [
        CREW,
        { ...CREW, slotId: 's2', roleLabel: 'Second role' },
      ],
      pay: (() => {
        const pay = capturedPay({
          'crew:s1': { rate: DAY_RATE },
          'crew:s2': { rate: DAY_RATE },
        });
        pay.settings.people = { 'crew:p1': { disposition: 'separate' } };
        return pay;
      })(),
      payOverrides: { 'crew:s2': { disposition: 'covered' } },
    }));
    project.dailyReports = [noRate, covered];

    const days = buildReportedDays(project, { includeDrafts: true });
    const unpriced = days.find(d => d.report.id === 'unpriced')!;
    expect(unpriced.jobs).toBe(1);
    expect(unpriced.missingRates).toBe(1);
    expect(unpriced.otCostCents).toBe(0);
    expect(unpriced.totalCostCents).toBe(0);
    expect(unpriced.incomplete).toBe(true);

    const duplicate = days.find(d => d.report.id === 'covered')!;
    expect(duplicate.jobs).toBe(1);
    expect(duplicate.missingRates).toBe(0);
    expect(duplicate.totalCostCents).toBe(71875);
    expect(duplicate.incomplete).toBe(false);
  });

  it('counts unresolved covered assignments honestly instead of dropping them as covered', () => {
    const project = makeProject();
    const report = confirmed(makeReport({
      id: 'unresolved-covered',
      crew: [
        CREW,
        { ...CREW, slotId: 's2', roleLabel: 'Second role' },
      ],
      pay: capturedPay({
        'crew:s1': { rate: DAY_RATE },
        'crew:s2': { rate: DAY_RATE },
      }),
      payOverrides: {
        'crew:s1': { disposition: 'covered' },
        'crew:s2': { disposition: 'covered' },
      },
    }));
    project.dailyReports = [report];
    const [day] = buildReportedDays(project);
    expect(day.jobs).toBe(2);
    expect(day.rows.every(row => row.covered === false)).toBe(true);
    expect(day.rows.every(row => row.issues.includes(COVERED_WITHOUT_PAYER_ISSUE))).toBe(true);
    expect(day.incomplete).toBe(true);
    expect(day.totalCostCents).toBe(0);
  });

  it('never converts missing frozen FX with today’s live currency table', () => {
    const project = makeProject();
    const rate = { unit: 'day' as const, cents: 50000, currency: 'GBP' } as any;
    const report = confirmed(makeReport({
      pay: capturedPay({ 'crew:s1': { rate } }, 'USD'),
    }));
    project.dailyReports = [report];
    const first = buildReportedDays(project)[0];
    expect(first.incomplete).toBe(true);
    expect(first.totalCostCents).toBe(0);
    expect(first.otCostCents).toBe(0);
    project.budget!.currencies = [
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'GBP', symbol: '£', rateToBase: 1.5 },
    ];
    const second = buildReportedDays(project)[0];
    expect(second.totalCostCents).toBe(0);
    expect(second.otCostCents).toBe(0);
    expect(second.incomplete).toBe(true);
  });

  it('pairs converted memo rows by source key when a covered duplicate sorts differently', () => {
    const project = makeProject();
    const ZED = { ...CREW, slotId: 's1', personId: 'p1', name: 'ZED' };
    const AMY = { ...CREW, slotId: 's2', personId: 'p1', name: 'AMY' };
    const pay = capturedPay({
      'crew:s1': { rate: DAY_RATE },
      'crew:s2': { rate: DAY_RATE },
    });
    pay.settings.people = { 'crew:p1': { disposition: 'separate' } };
    const report = confirmed(makeReport({
      crew: [ZED, AMY],
      pay,
      payOverrides: { 'crew:s1': { disposition: 'covered' } },
    }));
    project.dailyReports = [report];
    const days = buildReportedDays(project);
    expect(days).toHaveLength(1);
    expect(days[0].jobs).toBe(1);
    expect(days[0].missingRates).toBe(0);
    expect(days[0].totalCostCents).toBeGreaterThan(0);
    expect(days[0].incomplete).toBe(false);
  });

  it('tolerates malformed frozen rows and breaks without crashing collections', () => {
    const project = makeProject();
    const report = confirmed(makeReport({
      crew: [null as any, CREW],
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    }), [null as any, { name: 'No Key' } as any, { key: 'crew:s1', name: 'Anna' } as any]);
    report.baseline.breaks = [null as any];
    project.dailyReports = [report];
    const days = buildReportedDays(project);
    const day = days[0];
    expect(() => reportedCrewOf(day)).not.toThrow();
    expect(reportedCrewOf(day)).toHaveLength(1);
    expect(() => reportedBreaksOf(day)).not.toThrow();
    expect(() => reportedExceptionsOf(day)).not.toThrow();
  });

  it('marks a confirmed revision with missing frozen rows incomplete and never recomputes it', () => {
    const project = makeProject();
    const broken = makeReport({
      revision: 1,
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    });
    broken.confirmation = { confirmedAt: '2026-12-10T21:00:00Z' } as unknown as ReportConfirmation;
    (broken as DailyReport & { status: string }).status = 'confirmed';
    project.dailyReports = [broken];

    const days = buildReportedDays(project);
    expect(days).toHaveLength(1);
    expect(days[0].rows).toEqual([]);
    expect(days[0].totalCostCents).toBe(0);
    expect(days[0].incomplete).toBe(true);
  });
});

describe('reported* collections', () => {
  function reportWithChildren(): DailyReport {
    const report = makeReport({
      id: 'r1',
      revision: 2,
      status: 'draft',
      date: '2026-12-12',
      dayLabel: 'Day 3',
      crew: [CREW],
      pay: capturedPay({ 'crew:s1': { rate: DAY_RATE } }),
    });
    report.baseline.breaks = [
      { id: 'b1', label: 'Lunch', durationMin: 30, time: '13:00', isLunch: true },
    ];
    report.baseline.resources = [
      { category: 'vehicles', key: 'van', name: 'Picture Van', plannedStages: { arrive: '08:00' } },
    ];
    report.baseline.cast = [
      { category: 'cast', key: '2', name: 'Mary', plannedCall: '08:00' },
    ];
    report.actuals = {
      day: { wrap: '20:00', lunch: { kind: 'missed', reason: 'rain' } },
      departments: { Camera: { lunch: { kind: 'minutes', minutes: 30 } } },
      cast: { '2': { call: '08:15' } },
      resources: {
        '["vehicles","van"]': { status: 'noShow' },
      },
    };
    return confirmed(report);
  }

  function makeCtx(project: Project, reportedDays?: ReportedDay[]) {
    return buildReportCtx(
      project,
      project.versions[0],
      project.calendarVersions[0],
      { sections: [], computedRows: [] },
      undefined,
      undefined,
      reportedDays,
    );
  }

  it('resolves reportedDays lazily from captured data and scopes children to the day item', () => {
    const project = makeProject();
    project.dailyReports = [reportWithChildren()];
    const ctx = makeCtx(project);
    const days = resolveCollection(ctx, 'reportedDays', undefined, undefined) as ReportedDay[];
    expect(days).toHaveLength(1);
    expect(days[0].report.id).toBe('r1');
    // Camera dept reports 30m lunch, so crew works 690m: 90m OT.
    // £500/10h: 90m OT = £112.50 local; £612.50 total × 1.25 = $140.625 / $765.625.
    // Half-up cents: OT $140.63, total $765.63. Cast Mary has no rate (unpriced).
    expect(days[0].jobs).toBe(2);
    expect(days[0].missingRates).toBe(1);
    expect(days[0].otMinutes).toBe(90);
    expect(days[0].otCostCents).toBe(14063);
    expect(days[0].totalCostCents).toBe(76563);
    expect(days[0].incomplete).toBe(true);
    // Same canonical list on repeat calls (no recompute).
    expect(resolveCollection(ctx, 'reportedDays', undefined, undefined)).toBe(days);

    const day = days[0];
    const crew = resolveCollection(ctx, 'reportedCrew', undefined, day) as ReportPayRow[];
    expect(crew).toHaveLength(1);
    expect(crew[0].key).toBe('crew:s1');
    const cast = resolveCollection(ctx, 'reportedCast', undefined, day) as ReportPayRow[];
    expect(cast).toHaveLength(1);
    expect(cast[0].key).toBe('cast:2');

    const resources = resolveCollection(ctx, 'reportedResources', undefined, day) as any[];
    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({
      id: '["vehicles","van"]',
      name: 'Picture Van',
      plannedStages: { arrive: '08:00' },
      actual: { status: 'noShow' },
    });

    const breaks = resolveCollection(ctx, 'reportedBreaks', undefined, day) as any[];
    expect(breaks.some(b => b.source === 'planned' && b.label === 'Lunch' && b.durationMin === 30)).toBe(true);
    expect(breaks.some(b => b.source === 'reported' && b.scope === 'day' && b.meal.kind === 'missed')).toBe(true);
    expect(breaks.some(b => b.source === 'reported' && b.scope === 'department' && b.scopeKey === 'Camera')).toBe(true);

    const depts = resolveCollection(ctx, 'reportedDepartments', undefined, day) as any[];
    expect(depts.map(d => d.key)).toEqual(['Camera']);
    expect(depts[0].actual.lunch.minutes).toBe(30);
    expect(depts[0].jobs).toBe(1);
    expect(depts[0].otMinutes).toBe(90);
    expect(depts[0].rows.map((r: ReportPayRow) => r.key)).toEqual(['crew:s1']);

    const exceptions = resolveCollection(ctx, 'reportedExceptions', undefined, day) as any[];
    expect(exceptions.some(e => e.kind === 'resource-status' && e.message === 'No show')).toBe(true);
  });

  it('uses explicit ctx.reportedDays instead of rebuilding from the project and never live data', () => {
    const project = makeProject();
    project.dailyReports = [reportWithChildren()];
    const explicitDays = buildReportedDays(project, { reportId: 'r1' });
    const ctx = makeCtx(project, explicitDays);
    expect(ctx.reportedDays).toBe(explicitDays);
    expect(resolveCollection(ctx, 'reportedDays', undefined, undefined)).toBe(explicitDays);

    // Children return empty outside a reported-day parent (no live fallback).
    expect(resolveCollection(ctx, 'reportedCrew', undefined, undefined)).toEqual([]);
    expect(resolveCollection(ctx, 'reportedDays', undefined, undefined)).toHaveLength(1);
  });

  it('registers reported collections for menus, keys, labels and parent-only nesting', () => {
    const project = makeProject();
    project.dailyReports = [reportWithChildren()];
    const ctx = makeCtx(project);
    const day = (resolveCollection(ctx, 'reportedDays', undefined, undefined) as ReportedDay[])[0];
    expect(validCollections()).toContain('reportedDays');
    expect(validCollections()).not.toContain('reportedCrew');
    expect(validCollections('reportedDays')).toEqual(expect.arrayContaining([
      'reportedCrew', 'reportedCast', 'reportedResources', 'reportedBreaks', 'reportedDepartments', 'reportedExceptions',
    ]));
    expect(validCollections('reportedDays')).not.toContain('reportedDays');
    expect(validCollections('days')).not.toContain('reportedCrew');
    expect(contextualCollectionsFor('reportedDays')).toContain('reportedCrew');
    expect(repeatMenuCollections(undefined, undefined, undefined)).toContain('reportedDays');
    const keyed = resolveCollectionItems(ctx, 'reportedDays', undefined, undefined, undefined);
    expect(reportItemKey('reportedDays', keyed[0])).toBe('r1:2');
    expect(reportItemLabel('reportedDays', keyed[0])).toBe('Day 3');
    const crew = resolveCollection(ctx, 'reportedCrew', undefined, day)[0];
    expect(reportItemKey('reportedCrew', crew)).toBe('crew:s1');
    expect(reportItemLabel('reportedCrew', crew)).toContain('Anna');
  });
});
