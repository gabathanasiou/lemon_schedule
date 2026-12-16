import { describe, expect, it } from 'vitest';
import type { DailyReport, Project } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { getReportFieldDefs, fieldsForScope, fieldScopeFor, reportFieldValueByKey, type ReportFieldDef } from '../reportFields';
import type { ReportCtx } from '../reportData';
import type { ReportedDay } from '../reportedDays';
import { COVERED_WITHOUT_PAYER_ISSUE, type ReportPayRow } from '../dailyReportPay';
import { evalReportSummary } from '../reportSummary';
import type { PayProfile } from '../payTypes';
import type {
  ReportedBreakItem,
  ReportedDepartmentItem,
  ReportedExceptionItem,
  ReportedResourceItem,
} from '../reportedFields';

const PROFILE: PayProfile = {
  id: 'crew',
  name: 'Crew default',
  dayMinutes: 600,
  tiers: [],
  roundMinutes: 0,
  paidBreaks: false,
  startStage: 'call',
};

const PRICED_ROW: ReportPayRow = {
  key: 'crew:s1',
  personKey: 'crew:p1',
  name: 'Anna',
  role: 'Operator',
  dept: 'Camera',
  profile: PROFILE,
  profileSource: 'default',
  rate: { unit: 'day', cents: 50000, currency: 'GBP', fx: 1.25 },
  rateSource: 'budget',
  start: '08:00',
  finish: '20:45',
  workedMinutes: 720,
  deductedMinutes: 45,
  otMinutes: 120,
  otCents: 15000,
  totalCents: 65000,
  issues: [],
  covered: false,
};

function makeProject(): Project {
  const project = makeBlankProject('Reported Fields Test');
  project.productionInfo = { ...(project.productionInfo || {}), dateFormat: 'iso' };
  project.budget = featureBudget();
  project.budget.settings = { ...project.budget.settings, currency: 'USD', currencySymbol: '$' };
  project.budget.currencies = [
    { code: 'USD', symbol: '$', rateToBase: 1 },
    { code: 'GBP', symbol: '£', rateToBase: 1.25 },
  ];
  return project;
}

function ctxFor(project: Project): ReportCtx {
  return { project } as ReportCtx;
}

function fieldMap(project: Project): Record<string, ReportFieldDef> {
  return Object.fromEntries(getReportFieldDefs(project).map(f => [f.key, f]));
}

function read(project: Project, key: string, item: unknown): string {
  return reportFieldValueByKey(ctxFor(project), fieldMap(project), key, item);
}

function makeReport(overrides: Partial<DailyReport> = {}): DailyReport {
  return {
    id: 'report-1',
    status: 'confirmed',
    revision: 3,
    createdAt: '2026-12-10T07:00:00Z',
    source: {
      scheduleVersionId: 'sv',
      calendarVersionId: 'cv',
      sectionIndex: 0,
      date: '2026-12-10',
      dayLabel: 'Day 1',
    },
    baseline: {
      dayLabel: 'Day 1',
      date: '2026-12-10',
      chronoDay: 1,
      generalCall: '07:30',
      plannedWrap: '19:30',
      firstCall: '08:00',
      plannedLunchMin: 60,
      breaks: [],
      crew: [],
      cast: [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    actuals: {
      day: { call: '08:00', wrap: '20:45', lunch: { kind: 'minutes', minutes: 45 } },
    },
    ...overrides,
  } as DailyReport;
}

function makeDay(overrides: Partial<ReportedDay> = {}): ReportedDay {
  return {
    report: makeReport(),
    rows: [PRICED_ROW],
    date: '2026-12-10',
    label: 'Day 1',
    baseCurrency: 'USD',
    jobs: 1,
    otMinutes: 120,
    otCostCents: 15000,
    totalCostCents: 65000,
    missingRates: 0,
    incomplete: false,
    ...overrides,
  };
}

describe('reported field registry — contract', () => {
  const project = makeProject();
  const fields = getReportFieldDefs(project);
  const keysOf = (collection: string) => fieldsForScope(fields, collection)
    .filter(f => f.scope === collection)
    .map(f => f.key);

  it('registers the reportedDays scalar fields', () => {
    expect(keysOf('reportedDays')).toEqual([
      'reportedDayLabel', 'reportedDate', 'reportedStatus', 'reportedRevision',
      'reportedPlannedCall', 'reportedPlannedWrap', 'reportedCall', 'reportedWrap',
      'reportedMeal', 'reportedTotalOtHours', 'reportedTotalOtCost', 'reportedMissingRates',
    ]);
  });

  it('registers the reportedCrew and reportedCast pay row families', () => {
    const suffix = ['Name', 'Role', 'Start', 'Finish', 'Worked', 'Deducted', 'OtHours', 'Rate', 'OtCost', 'Total', 'Issues', 'Profile'];
    expect(keysOf('reportedCrew')).toEqual(suffix.map(x => `reportedCrew${x}`));
    expect(keysOf('reportedCast')).toEqual(suffix.map(x => `reportedCast${x}`));
    // crew fields are not offered to cast items and vice versa
    expect(keysOf('reportedCrew')).not.toContain('reportedCastName');
    expect(keysOf('reportedCast')).not.toContain('reportedCrewName');
  });

  it('registers the resource, break, department and exception fields', () => {
    expect(keysOf('reportedResources')).toEqual(['reportedResourceName', 'reportedResourceStatus']);
    expect(keysOf('reportedBreaks')).toEqual(['reportedBreakLabel', 'reportedBreakDuration']);
    expect(keysOf('reportedDepartments')).toEqual(['reportedDepartmentName', 'reportedDepartmentCount', 'reportedDepartmentOtHours']);
    expect(keysOf('reportedExceptions')).toEqual(['reportedExceptionText']);
  });

  it('maps every reported collection to its own field scope', () => {
    for (const c of ['reportedDays', 'reportedCrew', 'reportedCast', 'reportedResources', 'reportedBreaks', 'reportedDepartments', 'reportedExceptions']) {
      expect(fieldScopeFor(c)).toBe(c);
    }
  });

  it('never registers private note fields', () => {
    const reportedKeys = fields.filter(f => f.scope.startsWith('reported')).map(f => f.key);
    expect(reportedKeys.some(k => /note/i.test(k))).toBe(false);
  });
});

describe('reportedDays fields — frozen report revision only', () => {
  const project = makeProject();

  it('reads label, date, status, revision, planned and reported day facts', () => {
    const day = makeDay();
    expect(read(project, 'reportedDayLabel', day)).toBe('Day 1');
    expect(read(project, 'reportedDate', day)).toBe('2026-12-10');
    expect(read(project, 'reportedStatus', day)).toBe('Confirmed');
    expect(read(project, 'reportedRevision', day)).toBe('3');
    expect(read(project, 'reportedPlannedCall', day)).toBe('07:30');
    expect(read(project, 'reportedPlannedWrap', day)).toBe('19:30');
    expect(read(project, 'reportedCall', day)).toBe('08:00');
    expect(read(project, 'reportedWrap', day)).toBe('20:45');
    expect(read(project, 'reportedMeal', day)).toBe('45m');
    expect(read(project, 'reportedTotalOtHours', day)).toBe('2');
    expect(read(project, 'reportedTotalOtCost', day)).toBe('$150.00');
    expect(read(project, 'reportedMissingRates', day)).toBe('0');
  });

  it('shows Draft without inventing a confirmed status', () => {
    const day = makeDay({ report: makeReport({ status: 'draft', revision: 1 }), rows: [], jobs: 0, otMinutes: 0, otCostCents: 0, incomplete: false });
    expect(read(project, 'reportedStatus', day)).toBe('Draft');
    expect(read(project, 'reportedRevision', day)).toBe('1');
    expect(read(project, 'reportedCall', day)).toBe('08:00');
  });

  it('does not fall back to live schedule or crew data', () => {
    // Project has live crew and versions, but the reported item carries none of it.
    const day = makeDay({ report: makeReport({ actuals: {} }), rows: [], jobs: 0, otMinutes: 0, otCostCents: 0, missingRates: 0, incomplete: false });
    expect(read(project, 'reportedCall', day)).toBe('');
    expect(read(project, 'reportedWrap', day)).toBe('');
    expect(read(project, 'reportedMeal', day)).toBe('');
    // and a live day item is not a reported day
    expect(read(project, 'reportedDayLabel', { label: 'Live day', date: '2026-12-10' })).toBe('');
  });

  it('labels incomplete amounts instead of printing a confident zero', () => {
    const unpriced = makeDay({ jobs: 1, missingRates: 1, otMinutes: 0, otCostCents: 0, incomplete: true });
    expect(read(project, 'reportedTotalOtHours', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedTotalOtCost', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedMissingRates', unpriced)).toBe('1');

    const partial = makeDay({ jobs: 2, missingRates: 1, otMinutes: 120, otCostCents: 15000, baseCurrency: 'GBP', incomplete: true });
    expect(read(project, 'reportedTotalOtHours', partial)).toBe('2 h known · 1 unpriced');
    expect(read(project, 'reportedTotalOtCost', partial)).toBe('£150.00 known · 1 unpriced');
    expect(read(project, 'reportedMissingRates', partial)).toBe('1');

    const missingFrozen = makeDay({ rows: [], jobs: 0, missingRates: 0, otMinutes: 0, otCostCents: 0, incomplete: true });
    expect(read(project, 'reportedTotalOtHours', missingFrozen)).toBe('0 h known · incomplete');
    expect(read(project, 'reportedTotalOtCost', missingFrozen)).toBe('$0.00 known · incomplete');
  });

  it('returns blank for a missing item', () => {
    expect(read(project, 'reportedDayLabel', undefined)).toBe('');
    expect(read(project, 'reportedTotalOtCost', undefined)).toBe('');
  });
});

describe('numeric aggregation metadata (Wave 6 summaries)', () => {
  const project = makeProject();
  const map = fieldMap(project);

  it('declares raw minutes/cents/number and currency on reported hour, cost and count fields', () => {
    expect(map.reportedTotalOtHours.numeric).toBe('minutes');
    expect(map.reportedTotalOtHours.getNumeric!(ctxFor(project), makeDay())).toBe(120);
    expect(map.reportedTotalOtCost.numeric).toBe('cents');
    expect(map.reportedTotalOtCost.getNumeric!(ctxFor(project), makeDay())).toBe(15000);
    expect(map.reportedTotalOtCost.getCurrency!(ctxFor(project), makeDay())).toBe('USD');
    expect(map.reportedMissingRates.numeric).toBe('number');
    expect(map.reportedMissingRates.getNumeric!(ctxFor(project), makeDay())).toBe(0);

    for (const prefix of ['reportedCrew', 'reportedCast']) {
      expect(map[`${prefix}Worked`].numeric).toBe('minutes');
      expect(map[`${prefix}Worked`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(720);
      expect(map[`${prefix}Deducted`].numeric).toBe('minutes');
      expect(map[`${prefix}Deducted`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(45);
      expect(map[`${prefix}OtHours`].numeric).toBe('minutes');
      expect(map[`${prefix}OtHours`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(120);
      expect(map[`${prefix}Rate`].numeric).toBe('cents');
      expect(map[`${prefix}Rate`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(50000);
      expect(map[`${prefix}Rate`].getCurrency!(ctxFor(project), PRICED_ROW)).toBe('GBP');
      expect(map[`${prefix}OtCost`].numeric).toBe('cents');
      expect(map[`${prefix}OtCost`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(15000);
      expect(map[`${prefix}OtCost`].getCurrency!(ctxFor(project), PRICED_ROW)).toBe('GBP');
      expect(map[`${prefix}Total`].numeric).toBe('cents');
      expect(map[`${prefix}Total`].getNumeric!(ctxFor(project), PRICED_ROW)).toBe(65000);
      expect(map[`${prefix}Total`].getCurrency!(ctxFor(project), PRICED_ROW)).toBe('GBP');
    }

    expect(map.reportedBreakDuration.numeric).toBe('minutes');
    expect(map.reportedBreakDuration.getNumeric!(ctxFor(project), { label: 'Lunch', durationMin: 60 })).toBe(60);
    expect(map.reportedDepartmentCount.numeric).toBe('number');
    expect(map.reportedDepartmentCount.getNumeric!(ctxFor(project), { dept: 'Camera', headcount: 3 })).toBe(3);
    expect(map.reportedDepartmentOtHours.numeric).toBe('minutes');
    expect(map.reportedDepartmentOtHours.getNumeric!(ctxFor(project), { dept: 'Camera', otMinutes: 90 })).toBe(90);
    expect(map.reportedDepartmentOtHours.getNumeric!(ctxFor(project), { label: 'Sound', otHours: 1.5 })).toBe(90);
  });

  it('returns null for missing unknowns and never attaches metadata to strings or clock times', () => {
    expect(map.reportedTotalOtHours.getNumeric!(ctxFor(project), undefined)).toBeNull();
    expect(map.reportedTotalOtCost.getNumeric!(ctxFor(project), undefined)).toBeNull();
    expect(map.reportedTotalOtCost.getCurrency!(ctxFor(project), undefined)).toBeUndefined();
    const missingFrozen = makeDay({ rows: [], jobs: 0, missingRates: 0, otMinutes: 0, otCostCents: 0, incomplete: true });
    expect(map.reportedTotalOtHours.getNumeric!(ctxFor(project), missingFrozen)).toBeNull();
    expect(map.reportedTotalOtCost.getNumeric!(ctxFor(project), missingFrozen)).toBeNull();
    const unpriced: ReportPayRow = { ...PRICED_ROW, rate: undefined, rateSource: 'missing' };
    delete unpriced.otCents;
    delete unpriced.totalCents;
    expect(map.reportedCrewRate.getNumeric!(ctxFor(project), unpriced)).toBeNull();
    expect(map.reportedCrewTotal.getNumeric!(ctxFor(project), unpriced)).toBeNull();
    expect(map.reportedCrewTotal.getCurrency!(ctxFor(project), unpriced)).toBeUndefined();

    for (const key of ['reportedDayLabel', 'reportedDate', 'reportedCrewName', 'reportedCrewStart', 'reportedCrewFinish', 'reportedCrewIssues', 'reportedCrewProfile', 'reportedResourceName', 'reportedResourceStatus', 'reportedBreakLabel', 'reportedExceptionText']) {
      expect(map[key].numeric).toBeUndefined();
      expect(map[key].getNumeric).toBeUndefined();
      expect(map[key].getCurrency).toBeUndefined();
    }
  });
});

describe('reportedCrew / reportedCast fields — frozen pay rows', () => {
  const project = makeProject();

  it('formats a priced row in its captured currency', () => {
    expect(read(project, 'reportedCrewName', PRICED_ROW)).toBe('Anna');
    expect(read(project, 'reportedCrewRole', PRICED_ROW)).toBe('Operator');
    expect(read(project, 'reportedCrewStart', PRICED_ROW)).toBe('08:00');
    expect(read(project, 'reportedCrewFinish', PRICED_ROW)).toBe('20:45');
    expect(read(project, 'reportedCrewWorked', PRICED_ROW)).toBe('12h');
    expect(read(project, 'reportedCrewDeducted', PRICED_ROW)).toBe('45m');
    expect(read(project, 'reportedCrewOtHours', PRICED_ROW)).toBe('2');
    expect(read(project, 'reportedCrewRate', PRICED_ROW)).toBe('£500.00 / day');
    expect(read(project, 'reportedCrewOtCost', PRICED_ROW)).toBe('£150.00');
    expect(read(project, 'reportedCrewTotal', PRICED_ROW)).toBe('£650.00');
    expect(read(project, 'reportedCrewIssues', PRICED_ROW)).toBe('');
    expect(read(project, 'reportedCrewProfile', PRICED_ROW)).toBe('Crew default');
  });

  it('labels missing rates and incomplete amounts', () => {
    const unpriced: ReportPayRow = {
      ...PRICED_ROW,
      rate: undefined,
      rateSource: 'missing',
      issues: ['Missing rate'],
    };
    delete unpriced.otMinutes;
    delete unpriced.otCents;
    delete unpriced.totalCents;
    expect(read(project, 'reportedCrewRate', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedCrewOtHours', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedCrewOtCost', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedCrewTotal', unpriced)).toBe('Unpriced');
    expect(read(project, 'reportedCrewIssues', unpriced)).toBe('Missing rate');
    // time stays visible beside missing cost
    expect(read(project, 'reportedCrewWorked', unpriced)).toBe('12h');

    const incomplete: ReportPayRow = { ...PRICED_ROW, issues: ['meal unverified'] };
    delete incomplete.workedMinutes;
    delete incomplete.deductedMinutes;
    delete incomplete.otMinutes;
    delete incomplete.otCents;
    delete incomplete.totalCents;
    expect(read(project, 'reportedCrewWorked', incomplete)).toBe('Incomplete');
    expect(read(project, 'reportedCrewDeducted', incomplete)).toBe('Incomplete');
    expect(read(project, 'reportedCrewOtHours', incomplete)).toBe('Incomplete');
    expect(read(project, 'reportedCrewOtCost', incomplete)).toBe('Incomplete');
    expect(read(project, 'reportedCrewTotal', incomplete)).toBe('Incomplete');
  });

  it('marks covered duplicate assignments rather than pricing them', () => {
    const covered: ReportPayRow = { ...PRICED_ROW, covered: true };
    delete covered.rate;
    delete covered.otMinutes;
    delete covered.otCents;
    delete covered.totalCents;
    expect(read(project, 'reportedCrewRate', covered)).toBe('Covered');
    expect(read(project, 'reportedCrewOtHours', covered)).toBe('');
    expect(read(project, 'reportedCrewOtCost', covered)).toBe('');
    expect(read(project, 'reportedCrewTotal', covered)).toBe('');
    const map = fieldMap(project);
    for (const key of ['reportedCrewWorked', 'reportedCrewDeducted', 'reportedCrewOtHours', 'reportedCrewRate', 'reportedCrewOtCost', 'reportedCrewTotal']) {
      expect(map[key].summaryExcluded!(ctxFor(project), covered)).toBe(true);
      expect(map[key].summaryExcluded!(ctxFor(project), PRICED_ROW)).toBe(false);
    }
    const partial = makeDay({ jobs: 2, missingRates: 1, otMinutes: 120, otCostCents: 15000, incomplete: true });
    expect(map.reportedTotalOtHours.summaryUnpriced!(ctxFor(project), partial)).toBe(1);
    expect(map.reportedTotalOtCost.summaryUnpriced!(ctxFor(project), partial)).toBe(1);
    const partialNoRate = makeDay({ jobs: 2, missingRates: 0, otMinutes: 120, otCostCents: 15000, incomplete: true });
    expect(map.reportedTotalOtCost.summaryUnpriced!(ctxFor(project), partialNoRate)).toBe(0);
    expect(map.reportedTotalOtCost.summaryIncomplete!(ctxFor(project), partialNoRate)).toBe(1);
    const allUnpriced = makeDay({ jobs: 1, missingRates: 1, otMinutes: 0, otCostCents: 0, incomplete: true });
    expect(map.reportedTotalOtCost.getNumeric!(ctxFor(project), allUnpriced)).toBeNull();
    expect(map.reportedTotalOtHours.getNumeric!(ctxFor(project), allUnpriced)).toBeNull();
    const complete = makeDay();
    expect(map.reportedTotalOtCost.summaryUnpriced!(ctxFor(project), complete)).toBe(0);
  });

  it('keeps unresolved covered assignments unpriced in fields and summaries', () => {
    const unresolved: ReportPayRow = {
      ...PRICED_ROW,
      covered: false,
      issues: [COVERED_WITHOUT_PAYER_ISSUE],
    };
    delete unresolved.otMinutes;
    delete unresolved.otCents;
    delete unresolved.totalCents;
    expect(read(project, 'reportedCrewRate', unresolved)).not.toBe('Covered');
    expect(read(project, 'reportedCrewOtCost', unresolved)).toBe('Incomplete');
    expect(read(project, 'reportedCrewTotal', unresolved)).toBe('Incomplete');
    const map = fieldMap(project);
    expect(map.reportedCrewTotal.summaryExcluded!(ctxFor(project), unresolved)).toBe(false);
    expect(map.reportedCrewTotal.getNumeric!(ctxFor(project), unresolved)).toBeNull();
    const summary = evalReportSummary(
      ctxFor(project),
      map,
      { op: 'sum', field: 'reportedCrewTotal', scope: { kind: 'parentRows' } },
      [unresolved],
    );
    expect(summary).toMatchObject({ text: 'Unpriced', value: null, known: 0, unpriced: 1 });
  });

  it('serves cast rows through the reportedCast family only', () => {
    const cast: ReportPayRow = {
      ...PRICED_ROW,
      key: 'cast:e1',
      personKey: 'cast:e1',
      name: 'Edith',
      role: 'Cast',
      dept: 'Cast',
      rate: { unit: 'flat', cents: 40000, currency: 'USD', fx: 1 },
      otMinutes: 0,
      otCents: 0,
      totalCents: 40000,
    };
    expect(read(project, 'reportedCastName', cast)).toBe('Edith');
    expect(read(project, 'reportedCastRate', cast)).toBe('$400.00');
    expect(read(project, 'reportedCastTotal', cast)).toBe('$400.00');
    expect(read(project, 'reportedCastOtHours', cast)).toBe('0');
  });
});

describe('resource, break, department and exception fields', () => {
  const project = makeProject();

  it('reads resources from wrapper or flattened baseline + actual items', () => {
    const wrapped: ReportedResourceItem = {
      baseline: { category: 'vehicles', key: 'van', name: 'Camera Van', plannedStages: {} },
      actual: { status: 'used' },
    };
    const flat: ReportedResourceItem = {
      category: 'props', key: 'sword', name: 'Sword', plannedStages: {}, status: 'noShow',
    };
    expect(read(project, 'reportedResourceName', wrapped)).toBe('Camera Van');
    expect(read(project, 'reportedResourceStatus', wrapped)).toBe('Used');
    expect(read(project, 'reportedResourceName', flat)).toBe('Sword');
    expect(read(project, 'reportedResourceStatus', flat)).toBe('No-show');
    const unreported: ReportedResourceItem = {
      baseline: { category: 'props', key: 'x', name: 'Prop', plannedStages: {} },
    };
    expect(read(project, 'reportedResourceStatus', unreported)).toBe('Not reported');
  });

  it('reads break labels and durations', () => {
    expect(read(project, 'reportedBreakLabel', { label: 'Lunch', durationMin: 60 })).toBe('Lunch');
    expect(read(project, 'reportedBreakDuration', { label: 'Lunch', durationMin: 60 })).toBe('1h');
    const breakItem: ReportedBreakItem = { isLunch: true, minutes: 30 };
    expect(read(project, 'reportedBreakLabel', breakItem)).toBe('Lunch');
    expect(read(project, 'reportedBreakDuration', breakItem)).toBe('30m');
    expect(read(project, 'reportedBreakDuration', { start: '13:00', end: '13:45' })).toBe('45m');
  });

  it('reads department name, headcount and OT hours from frozen totals or rows', () => {
    const summary: ReportedDepartmentItem = { dept: 'Camera', headcount: 3, otMinutes: 90 };
    expect(read(project, 'reportedDepartmentName', summary)).toBe('Camera');
    expect(read(project, 'reportedDepartmentCount', summary)).toBe('3');
    expect(read(project, 'reportedDepartmentOtHours', summary)).toBe('1.5');

    const hours: ReportedDepartmentItem = { label: 'Sound', count: 2, otHours: 4.5 };
    expect(read(project, 'reportedDepartmentName', hours)).toBe('Sound');
    expect(read(project, 'reportedDepartmentCount', hours)).toBe('2');
    expect(read(project, 'reportedDepartmentOtHours', hours)).toBe('4.5');

    const fromRows: ReportedDepartmentItem = { label: 'Grip', rows: [PRICED_ROW, { ...PRICED_ROW, key: 'crew:s2' }] };
    expect(read(project, 'reportedDepartmentCount', fromRows)).toBe('2');
    expect(read(project, 'reportedDepartmentOtHours', fromRows)).toBe('4');
  });

  it('reads exception text from strings or wrapped records', () => {
    const text: ReportedExceptionItem = 'Meal not reported for Anna';
    const record: ReportedExceptionItem = { message: 'Missing rate for Ed' };
    const grouped: ReportedExceptionItem = { messages: ['A', 'B'] };
    expect(read(project, 'reportedExceptionText', text)).toBe('Meal not reported for Anna');
    expect(read(project, 'reportedExceptionText', record)).toBe('Missing rate for Ed');
    expect(read(project, 'reportedExceptionText', grouped)).toBe('A; B');
    expect(read(project, 'reportedExceptionText', undefined)).toBe('');
  });
});
