import type {
  DailyReportBaselineBreak,
  DailyReportBaselineResource,
  DailyReportResourceActual,
  DailyReportResourceStatus,
} from '../types';
import type { ReportCtx } from './reportData';
import type { ReportFieldDef } from './reportFields';
import type { ReportedDay } from './reportedDays';
import type { ReportPayRow } from './dailyReportPay';
import type { PayRate } from './payTypes';
import { formatDateCustom, formatDuration } from './utils';
import { formatMoney, currencySymbolOf } from './budget/format';
import { resolveDailyReportDay } from './dailyReport';

/**
 * RM-361 Wave 5 — Reports Designer fields for the historical Daily Report
 * collections (reportedDays / reportedCrew / reportedCast / reportedResources /
 * reportedBreaks / reportedDepartments / reportedExceptions).
 *
 * Every field reads ONLY the frozen item it is given (a captured report
 * revision, its frozen pay rows, captured resource/break/exception facts).
 * Nothing here reads the live schedule, crew roster, pay settings or calendar.
 * Private notes are never exposed; incomplete money/time is labelled, never
 * printed as a confident zero.
 */

// ---- item shapes -------------------------------------------------------------
// The collections' item shapes are exported here so the resolver and the field
// registry agree on one contract.

/** A reported resource is its frozen baseline row plus any captured actual. */
export type ReportedResourceItem =
  | { baseline: DailyReportBaselineResource; actual?: DailyReportResourceActual }
  | (DailyReportBaselineResource & DailyReportResourceActual & { actual?: DailyReportResourceActual });

/** A reported break interval: a frozen baseline break or a captured break. */
export type ReportedBreakItem = Partial<DailyReportBaselineBreak> & {
  name?: string;
  minutes?: number;
  start?: string;
  end?: string;
};

/** One reported department's frozen summary. Either explicit totals or the
 *  department's reported pay rows may supply the values. */
export interface ReportedDepartmentItem {
  label?: string;
  name?: string;
  dept?: string;
  department?: string;
  count?: number;
  headcount?: number;
  jobs?: number;
  people?: number;
  otHours?: number;
  otMinutes?: number;
  rows?: ReportPayRow[];
}

/** One frozen exception/issue row (plain text or wrapped record). */
export type ReportedExceptionItem =
  | string
  | { text?: string; message?: string; label?: string; messages?: string[] };

const s = (v: unknown): string => (v == null ? '' : String(v));

function dateKey(ctx: ReportCtx): string | undefined {
  return ctx.project.productionInfo?.dateFormat;
}

function symbolFor(ctx: ReportCtx, currency: string | undefined): string {
  return currencySymbolOf(currency, ctx.project.budget?.currencies || [], currency || undefined);
}

/** Reported pay is money in cents — always show the fractional unit. */
function reportedMoney(ctx: ReportCtx, currency: string | undefined, cents: number | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return '';
  return formatMoney(cents, {
    currency: currency || ctx.project.budget?.settings?.currency || 'USD',
    currencySymbol: symbolFor(ctx, currency),
    decimals: 2,
    negativeStyle: ctx.project.budget?.settings?.negativeStyle,
  });
}

function hoursOfMinutes(minutes: number): string {
  return String(Number((minutes / 60).toFixed(2)));
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function dayOf(it: unknown): ReportedDay | undefined {
  const day = it as ReportedDay | undefined;
  return day && day.report && typeof day.report === 'object' && typeof day.label === 'string'
    ? day
    : undefined;
}

/** Label a partial total instead of printing it as a complete amount. */
function labelledAmount(day: ReportedDay, known: string, zero: boolean, suffix = ''): string {
  if (!day.incomplete) return known;
  if (day.jobs > 0 && day.missingRates >= day.jobs && zero) return 'Unpriced';
  const reason = day.missingRates > 0 ? `${day.missingRates} unpriced` : 'incomplete';
  return `${known}${suffix} known · ${reason}`;
}

const REPORTED_DAY_FIELDS: ReportFieldDef[] = [
  { key: 'reportedDayLabel', label: 'Day', group: 'Reported Day', scope: 'reportedDays', defaultWidth: 12, get: (_c, it) => s(dayOf(it)?.label) },
  { key: 'reportedDate', label: 'Date', group: 'Reported Day', scope: 'reportedDays', defaultWidth: 14, get: (ctx, it) => {
    const day = dayOf(it);
    return day ? formatDateCustom(day.date, dateKey(ctx)) : '';
  } },
  { key: 'reportedStatus', label: 'Status', group: 'Reported Day', scope: 'reportedDays', defaultWidth: 11, get: (_c, it) => {
    const report = dayOf(it)?.report;
    if (!report) return '';
    return report.status === 'confirmed' ? 'Confirmed' : 'Draft';
  } },
  { key: 'reportedRevision', label: 'Revision', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 8, get: (_c, it) => s(dayOf(it)?.report?.revision) },
  { key: 'reportedPlannedCall', label: 'Planned Call', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 9, separator: true, get: (_c, it) => s(dayOf(it)?.report?.baseline?.generalCall) },
  { key: 'reportedPlannedWrap', label: 'Planned Wrap', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 9, get: (_c, it) => s(dayOf(it)?.report?.baseline?.plannedWrap) },
  { key: 'reportedCall', label: 'Reported Call', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 9, separator: true, get: (_c, it) => {
    const report = dayOf(it)?.report;
    return report ? s(resolveDailyReportDay(report).actualCall || '') : '';
  } },
  { key: 'reportedWrap', label: 'Reported Wrap', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 9, get: (_c, it) => {
    const report = dayOf(it)?.report;
    return report ? s(resolveDailyReportDay(report).actualWrap || '') : '';
  } },
  { key: 'reportedMeal', label: 'Reported Meal', group: 'Reported Day', scope: 'reportedDays', align: 'center', defaultWidth: 12, get: (_c, it) => {
    const report = dayOf(it)?.report;
    return report ? s(resolveDailyReportDay(report).lunch?.label || '') : '';
  } },
  { key: 'reportedTotalOtHours', label: 'Total OT Hours', group: 'Reported Day', scope: 'reportedDays', align: 'right', numeric: 'minutes', defaultWidth: 10, separator: true, get: (_c, it) => {
    const day = dayOf(it);
    if (!day) return '';
    const hours = hoursOfMinutes(Number.isFinite(day.otMinutes) ? day.otMinutes : 0);
    return labelledAmount(day, hours, day.otMinutes === 0, ' h');
  }, getNumeric: (_c, it) => {
    const day = dayOf(it);
    if (!day) return null;
    if (day.incomplete && (day.rows.length === 0 || (day.missingRates > 0 && day.missingRates >= day.jobs))) return null;
    return numOrNull(day.otMinutes);
  }, summaryUnpriced: (_c, it) => {
    const day = dayOf(it);
    if (!day || !day.incomplete || day.rows.length === 0) return 0;
    return day.missingRates > 0 ? Math.max(1, day.missingRates) : 0;
  }, summaryIncomplete: (_c, it) => {
    const day = dayOf(it);
    return day && day.incomplete && day.rows.length > 0 && day.missingRates === 0 ? 1 : 0;
  } },
  { key: 'reportedTotalOtCost', label: 'Total OT Cost', group: 'Reported Day', scope: 'reportedDays', align: 'right', money: true, numeric: 'cents', defaultWidth: 12, get: (ctx, it) => {
    const day = dayOf(it);
    if (!day) return '';
    const known = reportedMoney(ctx, day.baseCurrency, day.otCostCents);
    return labelledAmount(day, known, day.otCostCents === 0);
  }, getNumeric: (_c, it) => {
    const day = dayOf(it);
    if (!day) return null;
    if (day.incomplete && (day.rows.length === 0 || (day.missingRates > 0 && day.missingRates >= day.jobs))) return null;
    return numOrNull(day.otCostCents);
  }, getCurrency: (_c, it) => dayOf(it)?.baseCurrency || undefined, summaryUnpriced: (_c, it) => {
    const day = dayOf(it);
    if (!day || !day.incomplete || day.rows.length === 0) return 0;
    return day.missingRates > 0 ? Math.max(1, day.missingRates) : 0;
  }, summaryIncomplete: (_c, it) => {
    const day = dayOf(it);
    return day && day.incomplete && day.rows.length > 0 && day.missingRates === 0 ? 1 : 0;
  } },
  { key: 'reportedMissingRates', label: 'Missing Rates', group: 'Reported Day', scope: 'reportedDays', align: 'center', numeric: 'number', defaultWidth: 9, get: (_c, it) => s(dayOf(it)?.missingRates), getNumeric: (_c, it) => numOrNull(dayOf(it)?.missingRates) },
];

// ---- reported crew / cast pay rows ------------------------------------------

function payRowOf(it: unknown): ReportPayRow | undefined {
  const row = it as ReportPayRow | undefined;
  return row && typeof row === 'object' && typeof row.key === 'string' ? row : undefined;
}

/** Covered duplicate assignments stay visible as rows but are excluded from
 *  summary totals (never mislabelled as "unpriced" or double-counted). */
function summaryExcludesCoveredPay(_ctx: ReportCtx, it: unknown): boolean {
  return payRowOf(it)?.covered === true;
}

function rateLabel(ctx: ReportCtx, rate: PayRate): string {
  const money = reportedMoney(ctx, rate.currency, rate.cents);
  return rate.unit === 'flat' ? money : `${money} / ${rate.unit}`;
}

function payRowFields(prefix: 'reportedCrew' | 'reportedCast', scope: 'reportedCrew' | 'reportedCast'): ReportFieldDef[] {
  return [
    { key: `${prefix}Name`, label: 'Name', group: 'Reported Pay', scope, defaultWidth: 18, get: (_c, it) => s(payRowOf(it)?.name) },
    { key: `${prefix}Role`, label: 'Role', group: 'Reported Pay', scope, defaultWidth: 16, get: (_c, it) => s(payRowOf(it)?.role) },
    { key: `${prefix}Start`, label: 'Start', group: 'Reported Pay', scope, align: 'center', defaultWidth: 8, separator: true, get: (_c, it) => s(payRowOf(it)?.start) },
    { key: `${prefix}Finish`, label: 'Finish', group: 'Reported Pay', scope, align: 'center', defaultWidth: 8, get: (_c, it) => s(payRowOf(it)?.finish) },
    { key: `${prefix}Worked`, label: 'Worked', group: 'Reported Pay', scope, align: 'right', numeric: 'minutes', defaultWidth: 9, get: (_c, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (typeof row.workedMinutes === 'number' && Number.isFinite(row.workedMinutes)) return formatDuration(row.workedMinutes);
      return row.start && row.finish ? 'Incomplete' : '';
    }, getNumeric: (_c, it) => numOrNull(payRowOf(it)?.workedMinutes), summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}Deducted`, label: 'Deducted', group: 'Reported Pay', scope, align: 'right', numeric: 'minutes', defaultWidth: 9, get: (_c, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (typeof row.deductedMinutes === 'number' && Number.isFinite(row.deductedMinutes)) return formatDuration(row.deductedMinutes);
      return row.start && row.finish && row.workedMinutes == null ? 'Incomplete' : '';
    }, getNumeric: (_c, it) => numOrNull(payRowOf(it)?.deductedMinutes), summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}OtHours`, label: 'OT Hours', group: 'Reported Pay', scope, align: 'right', numeric: 'minutes', defaultWidth: 9, get: (_c, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (row.covered) return '';
      if (typeof row.otMinutes === 'number' && Number.isFinite(row.otMinutes)) return hoursOfMinutes(row.otMinutes);
      return row.rate ? 'Incomplete' : 'Unpriced';
    }, getNumeric: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered ? numOrNull(row.otMinutes) : null;
    }, summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}Rate`, label: 'Rate', group: 'Reported Pay', scope, align: 'right', money: true, numeric: 'cents', defaultWidth: 13, separator: true, get: (ctx, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (row.covered) return 'Covered';
      return row.rate ? rateLabel(ctx, row.rate) : 'Unpriced';
    }, getNumeric: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered && row.rate ? numOrNull(row.rate.cents) : null;
    }, getCurrency: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered ? row.rate?.currency : undefined;
    }, summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}OtCost`, label: 'OT Cost', group: 'Reported Pay', scope, align: 'right', money: true, numeric: 'cents', defaultWidth: 11, get: (ctx, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (row.covered) return '';
      if (!row.rate) return 'Unpriced';
      if (typeof row.otCents !== 'number' || !Number.isFinite(row.otCents)) return 'Incomplete';
      return reportedMoney(ctx, row.rate.currency, row.otCents);
    }, getNumeric: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered && row.rate ? numOrNull(row.otCents) : null;
    }, getCurrency: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered ? row.rate?.currency : undefined;
    }, summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}Total`, label: 'Total', group: 'Reported Pay', scope, align: 'right', money: true, numeric: 'cents', defaultWidth: 11, get: (ctx, it) => {
      const row = payRowOf(it);
      if (!row) return '';
      if (row.covered) return '';
      if (!row.rate) return 'Unpriced';
      if (typeof row.totalCents !== 'number' || !Number.isFinite(row.totalCents)) return 'Incomplete';
      return reportedMoney(ctx, row.rate.currency, row.totalCents);
    }, getNumeric: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered && row.rate ? numOrNull(row.totalCents) : null;
    }, getCurrency: (_c, it) => {
      const row = payRowOf(it);
      return row && !row.covered ? row.rate?.currency : undefined;
    }, summaryExcluded: summaryExcludesCoveredPay },
    { key: `${prefix}Issues`, label: 'Issues', group: 'Reported Pay', scope, defaultWidth: 24, separator: true, get: (_c, it) => {
      const issues = payRowOf(it)?.issues;
      return Array.isArray(issues) ? issues.join('; ') : '';
    } },
    { key: `${prefix}Profile`, label: 'Profile', group: 'Reported Pay', scope, defaultWidth: 14, get: (_c, it) => {
      const profile = payRowOf(it)?.profile;
      return s(profile?.name || profile?.id);
    } },
  ];
}

// ---- reported resources ------------------------------------------------------

const RESOURCE_STATUS_LABEL: Record<DailyReportResourceStatus, string> = {
  used: 'Used',
  unused: 'Unused',
  noShow: 'No-show',
};

function resourceFacts(it: unknown): { name: string; status?: DailyReportResourceStatus } | undefined {
  const raw = it as any;
  if (!raw || typeof raw !== 'object') return undefined;
  const baseline = raw.baseline && typeof raw.baseline === 'object' ? raw.baseline : raw;
  if (typeof baseline.name !== 'string' && typeof baseline.key !== 'string') return undefined;
  const actual = raw.actual && typeof raw.actual === 'object' ? raw.actual : raw;
  const status = typeof actual.status === 'string' ? actual.status as DailyReportResourceStatus : undefined;
  return { name: s(baseline.name), status };
}

const REPORTED_RESOURCE_FIELDS: ReportFieldDef[] = [
  { key: 'reportedResourceName', label: 'Resource', group: 'Reported Resources', scope: 'reportedResources', defaultWidth: 22, get: (_c, it) => s(resourceFacts(it)?.name) },
  { key: 'reportedResourceStatus', label: 'Status', group: 'Reported Resources', scope: 'reportedResources', defaultWidth: 12, get: (_c, it) => {
    const facts = resourceFacts(it);
    if (!facts) return '';
    if (!facts.status) return 'Not reported';
    return RESOURCE_STATUS_LABEL[facts.status] || s(facts.status);
  } },
];

// ---- reported breaks ---------------------------------------------------------

function breakFacts(it: unknown): { label: string; durationMin?: number } | undefined {
  const raw = it as any;
  if (!raw || typeof raw !== 'object') return undefined;
  const label = s(raw.label || raw.name || (raw.isLunch ? 'Lunch' : 'Break'));
  if (!label && raw.durationMin == null && raw.minutes == null) return undefined;
  let durationMin: number | undefined;
  if (typeof raw.durationMin === 'number' && Number.isFinite(raw.durationMin)) durationMin = raw.durationMin;
  else if (typeof raw.minutes === 'number' && Number.isFinite(raw.minutes)) durationMin = raw.minutes;
  else if (raw.meal && typeof raw.meal === 'object' && typeof raw.meal.minutes === 'number' && Number.isFinite(raw.meal.minutes)) durationMin = raw.meal.minutes;
  else if (raw.meal?.kind === 'missed' || raw.meal?.kind === 'cwd') durationMin = 0;
  else if (typeof raw.start === 'string' && typeof raw.end === 'string' && raw.start && raw.end) {
    const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
    const a = toMin(raw.start), b = toMin(raw.end);
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) durationMin = b - a;
  }
  return { label, durationMin };
}

const REPORTED_BREAK_FIELDS: ReportFieldDef[] = [
  { key: 'reportedBreakLabel', label: 'Break', group: 'Reported Breaks', scope: 'reportedBreaks', defaultWidth: 16, get: (_c, it) => s(breakFacts(it)?.label) },
  { key: 'reportedBreakDuration', label: 'Duration', group: 'Reported Breaks', scope: 'reportedBreaks', align: 'right', numeric: 'minutes', defaultWidth: 10, get: (_c, it) => {
    const min = breakFacts(it)?.durationMin;
    return min == null ? '' : formatDuration(min);
  }, getNumeric: (_c, it) => numOrNull(breakFacts(it)?.durationMin) },
];

// ---- reported departments ----------------------------------------------------

function departmentFacts(it: unknown): { name: string; count?: number; otMinutes?: number; otHours?: number } | undefined {
  const raw = it as any;
  if (!raw || typeof raw !== 'object') return undefined;
  const name = s(raw.label || raw.name || raw.dept || raw.department);
  if (!name) return undefined;
  const firstNumber = (...values: unknown[]): number | undefined => {
    for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) return v;
    return undefined;
  };
  const rows: ReportPayRow[] | undefined = Array.isArray(raw.rows) ? raw.rows : undefined;
  const rowOtMinutes = rows && rows.some(r => typeof r?.otMinutes === 'number')
    ? rows.reduce((sum, r) => sum + (typeof r?.otMinutes === 'number' ? r.otMinutes : 0), 0)
    : undefined;
  const list = Array.isArray(raw.members) ? raw.members : Array.isArray(raw.crew) ? raw.crew : undefined;
  const count = firstNumber(raw.count, raw.headcount, raw.jobs, raw.people) ?? rows?.length ?? list?.length;
  const otHours = firstNumber(raw.otHours);
  const otMinutes = firstNumber(raw.otMinutes) ?? rowOtMinutes;
  return { name, count, otMinutes, otHours };
}

const REPORTED_DEPARTMENT_FIELDS: ReportFieldDef[] = [
  { key: 'reportedDepartmentName', label: 'Department', group: 'Reported Departments', scope: 'reportedDepartments', defaultWidth: 18, get: (_c, it) => s(departmentFacts(it)?.name) },
  { key: 'reportedDepartmentCount', label: 'Headcount', group: 'Reported Departments', scope: 'reportedDepartments', align: 'center', numeric: 'number', defaultWidth: 9, get: (_c, it) => {
    const count = departmentFacts(it)?.count;
    return count == null ? '' : s(count);
  }, getNumeric: (_c, it) => numOrNull(departmentFacts(it)?.count) },
  { key: 'reportedDepartmentOtHours', label: 'OT Hours', group: 'Reported Departments', scope: 'reportedDepartments', align: 'right', numeric: 'minutes', defaultWidth: 9, get: (_c, it) => {
    const facts = departmentFacts(it);
    if (!facts) return '';
    if (typeof facts.otHours === 'number') return s(facts.otHours);
    if (typeof facts.otMinutes === 'number') return hoursOfMinutes(facts.otMinutes);
    return '';
  }, getNumeric: (_c, it) => {
    const facts = departmentFacts(it);
    if (!facts) return null;
    if (typeof facts.otHours === 'number') return Math.round(facts.otHours * 60);
    return numOrNull(facts.otMinutes);
  } },
];

// ---- reported exceptions -----------------------------------------------------

function exceptionText(it: unknown): string {
  if (typeof it === 'string') return it;
  const raw = it as any;
  if (!raw || typeof raw !== 'object') return '';
  if (typeof raw.text === 'string') return raw.text;
  if (typeof raw.message === 'string') return raw.message;
  if (typeof raw.label === 'string') return raw.label;
  if (Array.isArray(raw.messages)) return raw.messages.map((m: unknown) => s(m)).filter(Boolean).join('; ');
  return '';
}

const REPORTED_EXCEPTION_FIELDS: ReportFieldDef[] = [
  { key: 'reportedExceptionText', label: 'Exception', group: 'Reported Exceptions', scope: 'reportedExceptions', defaultWidth: 34, get: (_c, it) => exceptionText(it) },
];

/** Fields registered for the RM-361 Wave 5 reported collections. Frozen items
 *  only — no getter reads live project data. */
export const REPORTED_FIELDS: ReportFieldDef[] = [
  ...REPORTED_DAY_FIELDS,
  ...payRowFields('reportedCrew', 'reportedCrew'),
  ...payRowFields('reportedCast', 'reportedCast'),
  ...REPORTED_RESOURCE_FIELDS,
  ...REPORTED_BREAK_FIELDS,
  ...REPORTED_DEPARTMENT_FIELDS,
  ...REPORTED_EXCEPTION_FIELDS,
];

