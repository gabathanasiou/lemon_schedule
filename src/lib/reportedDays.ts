import type {
  DailyReport,
  DailyReportActualFields,
  DailyReportBaselineResource,
  DailyReportMealActual,
  DailyReportResourceActual,
  Project,
} from '../types';
import { resourceKey } from './dailyReportResources';
import { removedCastAssignmentKey } from './dailyReportRegeneration';
import type { CostReportModel } from './budget/costReport';
import { buildReportPayMemo, type ReportPayMemoRow } from './budget/reportPayMemo';
import type { ReportPayRow } from './dailyReportPay';
import { latestConfirmedReport, reportedPayRows } from './dailyReportRevisions';

/**
 * RM-361 Wave 5 — standalone historical read model for report printing.
 *
 * Reads only captured report data: the frozen confirmation snapshot for a
 * confirmed revision, or the captured terms/actuals of an explicit draft.
 * Live schedule, crew, pay settings and calendar data are never consulted.
 * Currency conversion delegates to the canonical Cost Report pay memo
 * (`buildReportPayMemo`) so historical totals cannot drift from that engine.
 */

export interface ReportedScope {
  /** Inclusive ISO date bounds (`YYYY-MM-DD`). */
  from?: string;
  to?: string;
  /** Explicit report record id (optionally with `revision`) for single print. */
  reportId?: string;
  revision?: number;
  /** Include the current draft revision of each day as well as confirmed ones. */
  includeDrafts?: boolean;
}

export interface ReportedDay {
  /** The exact chosen revision (frozen for confirmed; captured draft otherwise). */
  report: DailyReport;
  /** Canonical pay rows for that revision: frozen rows when confirmed. */
  rows: ReportPayRow[];
  date: string;
  label: string;
  /** Captured base currency (report snapshot, else project budget, else USD). */
  baseCurrency: string;
  /** Non-covered paid assignments (covered duplicates are excluded). */
  jobs: number;
  /** Sum of reported OT minutes for non-covered assignments. */
  otMinutes: number;
  /** Known converted OT cost in `baseCurrency` (unknowns never become zero). */
  otCostCents: number;
  /** Known converted total pay cost in `baseCurrency`. */
  totalCostCents: number;
  /** Non-covered assignments with no captured rate. */
  missingRates: number;
  /** True when a confirmed revision lacks frozen rows or a cost is unknown. */
  incomplete: boolean;
}


/** Scoped historical child item: one called baseline resource + its captured actual. */
export interface ReportedResource extends DailyReportBaselineResource {
  /** Stable resource identity (`resourceKey(category, key)`). */
  id: string;
  actual?: DailyReportResourceActual;
  /** True for a resource removed from live plan whose captured facts remain. */
  removed?: boolean;
}

/** Scoped historical child item: a planned baseline break or a reported meal/break fact. */
export interface ReportedBreak {
  id: string;
  source: 'planned' | 'reported';
  scope: 'day' | 'department' | 'crew' | 'cast';
  /** 'day', department label, crew slotId or cast key. */
  scopeKey: string;
  label: string;
  isLunch?: boolean;
  /** Planned clock/duration (baseline break rows). */
  time?: string;
  durationMin?: number;
  /** Captured meal facts (reported rows, including additional breaks). */
  meal?: DailyReportMealActual;
}

/** Scoped historical child item: one department on the report baseline/actuals. */
export interface ReportedDepartment {
  key: string;
  label: string;
  actual?: DailyReportActualFields;
  /** Non-covered reported pay rows in this department (captured/frozen). */
  rows: ReportPayRow[];
  /** Headcount of non-covered reported assignments. */
  jobs: number;
  /** Sum of reported OT minutes for those rows. */
  otMinutes: number;
}

/** Scoped historical child item: a reported issue/missing fact from captured data. */
export interface ReportedException {
  id: string;
  kind: 'pay' | 'missing-rate' | 'resource-status';
  scope: 'crew' | 'cast' | 'resource';
  key: string;
  name: string;
  message: string;
}


function reportedRowName(row: ReportPayRow): string {
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  return name || (typeof row.key === 'string' ? row.key : '');
}

/** Crew pay rows for one reported day (captured/frozen rows only). */
export function reportedCrewOf(day: ReportedDay): ReportPayRow[] {
  return day.rows.filter(row => row && typeof row === 'object' && typeof row.key === 'string' && row.key.startsWith('crew:'));
}

/** Cast pay rows for one reported day (captured/frozen rows only). */
export function reportedCastOf(day: ReportedDay): ReportPayRow[] {
  return day.rows.filter(row => row && typeof row === 'object' && typeof row.key === 'string' && row.key.startsWith('cast:'));
}

/** Baseline resources + captured actuals (including retained removed resources). */
export function reportedResourcesOf(day: ReportedDay): ReportedResource[] {
  const actuals = day.report.actuals?.resources || {};
  const out: ReportedResource[] = [];
  const seen = new Set<string>();
  for (const resource of day.report.baseline?.resources || []) {
    if (!resource || typeof resource !== 'object') continue;
    const id = resourceKey(resource.category, resource.key);
    if (seen.has(id)) continue;
    seen.add(id);
    const actual = actuals[id];
    out.push({ ...resource, id, ...(actual ? { actual } : {}) });
  }
  for (const removed of day.report.actuals?.removedResources || []) {
    if (!removed || typeof removed !== 'object') continue;
    const id = resourceKey(removed.category, removed.key);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      category: removed.category,
      key: removed.key,
      name: removed.name,
      ...(removed.boardId !== undefined ? { boardId: removed.boardId } : {}),
      plannedStages: removed.plannedStages || {},
      ...(removed.actual ? { actual: removed.actual } : {}),
      removed: true,
    });
  }
  return out;
}

/** Planned baseline breaks plus every captured meal fact at day/dept/crew/cast scope. */
export function reportedBreaksOf(day: ReportedDay): ReportedBreak[] {
  const report = day.report;
  const out: ReportedBreak[] = [];
  for (let index = 0; index < (report.baseline?.breaks || []).length; index++) {
    const entry = report.baseline.breaks[index];
    if (!entry || typeof entry !== 'object') continue;
    out.push({
      id: `planned:${entry.id || index}`,
      source: 'planned',
      scope: 'day',
      scopeKey: 'day',
      label: entry.label || (entry.isLunch ? 'Lunch' : 'Break'),
      ...(entry.isLunch !== undefined ? { isLunch: entry.isLunch } : {}),
      ...(entry.time ? { time: entry.time } : {}),
      ...(typeof entry.durationMin === 'number' ? { durationMin: entry.durationMin } : {}),
    });
  }
  const pushMeal = (
    scope: ReportedBreak['scope'],
    scopeKey: string,
    label: string,
    meal: DailyReportMealActual | undefined,
  ) => {
    if (!meal || typeof meal !== 'object') return;
    out.push({
      id: `reported:${scope}:${scopeKey}`,
      source: 'reported',
      scope,
      scopeKey,
      label: meal.kind === 'cwd' ? `${label} · CWD` : label,
      meal,
    });
  };
  const actuals = report.actuals || {};
  pushMeal('day', 'day', 'Day meal', actuals.day?.lunch);
  for (const [dept, actual] of Object.entries(actuals.departments || {})) {
    pushMeal('department', dept, `${dept} meal`, actual?.lunch);
  }
  const crewBySlot = new Map((report.baseline?.crew || [])
    .filter(crew => crew && typeof crew === 'object' && typeof crew.slotId === 'string')
    .map(crew => [crew.slotId, crew]));
  for (const [slotKey, actual] of Object.entries(actuals.assignments || {})) {
    const slotId = slotKey.startsWith('crew:') ? slotKey.slice('crew:'.length) : slotKey;
    const crew = crewBySlot.get(slotId);
    pushMeal('crew', slotKey, `${crew?.name || slotId} meal`, actual?.lunch);
  }
  const castByKey = new Map((report.baseline?.cast || [])
    .filter(cast => cast && typeof cast === 'object' && typeof cast.key === 'string')
    .map(cast => [cast.key, cast]));
  for (const [castKey, actual] of Object.entries(actuals.cast || {})) {
    const cast = castByKey.get(castKey);
    pushMeal('cast', castKey, `${cast?.name || castKey} meal`, actual?.lunch);
  }
  for (const removed of actuals.removedCast || []) {
    if (!removed || typeof removed !== 'object' || !removed.actual) continue;
    const key = removedCastAssignmentKey(removed);
    pushMeal('cast', key, `${removed.name || removed.key || key} meal`, removed.actual.lunch);
  }
  return out;
}

/** Departments from the captured baseline crew plus any actual department fields. */
export function reportedDepartmentsOf(day: ReportedDay): ReportedDepartment[] {
  const report = day.report;
  const keys: string[] = [];
  const add = (key: string | undefined) => {
    const text = (key || '').trim();
    if (text && !keys.includes(text)) keys.push(text);
  };
  for (const crew of report.baseline?.crew || []) if (crew && typeof crew === 'object') add(crew.dept);
  const actuals = report.actuals?.departments || {};
  for (const key of Object.keys(actuals)) add(key);
  const crewRows = reportedCrewOf(day);
  return keys.map(key => {
    const rows = crewRows.filter(row => !row.covered && row.dept === key);
    const otMinutes = rows.reduce((sum, row) => (
      typeof row.otMinutes === 'number' && Number.isFinite(row.otMinutes) && row.otMinutes > 0
        ? sum + row.otMinutes
        : sum
    ), 0);
    return {
      key,
      label: key,
      ...(actuals[key] ? { actual: actuals[key] } : {}),
      rows,
      jobs: rows.length,
      otMinutes,
    };
  });
}

/** Reported pay/resource exceptions derived only from captured/frozen facts. */
export function reportedExceptionsOf(day: ReportedDay): ReportedException[] {
  const reportId = day.report.id || day.date;
  const out: ReportedException[] = [];
  for (const row of day.rows) {
    if (!row || typeof row !== 'object' || row.covered) continue;
    if (typeof row.key !== 'string' || !row.key) continue;
    const scope: ReportedException['scope'] = row.key.startsWith('crew:') ? 'crew' : 'cast';
    const name = reportedRowName(row);
    const issues = (Array.isArray(row.issues) ? row.issues : [])
      .map(issue => String(issue || '').trim())
      .filter(Boolean);
    if (issues.length === 0 && !row.rate) {
      out.push({
        id: `${reportId}:missing-rate:${row.key}:0`,
        kind: 'missing-rate',
        scope,
        key: row.key,
        name,
        message: 'Missing rate',
      });
      continue;
    }
    for (let index = 0; index < issues.length; index++) {
      out.push({
        id: `${reportId}:${row.rate ? 'pay' : 'missing-rate'}:${row.key}:${index}`,
        kind: row.rate ? 'pay' : 'missing-rate',
        scope,
        key: row.key,
        name,
        message: issues[index],
      });
    }
  }
  for (const resource of reportedResourcesOf(day)) {
    const status = resource.actual?.status;
    if (status === 'noShow' || status === 'unused' || !status) {
      out.push({
        id: `${reportId}:resource-status:${resource.id}`,
        kind: 'resource-status',
        scope: 'resource',
        key: resource.id,
        name: (resource.name || resource.key || '').trim(),
        message: status === 'noShow' ? 'No show' : status === 'unused' ? 'Unused' : 'Status not reported',
      });
    }
  }
  return out;
}

type RevisionReport = DailyReport & {
  status?: 'draft' | 'confirmed';
  confirmation?: { review?: { rows?: unknown } };
};

const ZERO_TOTALS = {
  budgetCents: 0,
  markupCents: 0,
  estimatedIncentiveCents: 0,
  approvedOverageCents: 0,
  actualCents: 0,
  actualAsOfCents: 0,
  committedCents: 0,
  etcCents: 0,
  efcCents: 0,
  varianceCents: 0,
  percentUsed: 0,
};

function revisionNumber(report: DailyReport): number {
  const value = (report as RevisionReport).revision;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isConfirmed(report: DailyReport): boolean {
  return (report as RevisionReport).status === 'confirmed';
}

function reportDate(report: DailyReport): string {
  return report.baseline?.date || report.source?.date || '';
}

function reportLabel(report: DailyReport, date: string): string {
  return report.baseline?.dayLabel || report.source?.dayLabel || date || 'Report day';
}

function revisionKey(report: DailyReport): string {
  return `${report.id || ''}|${revisionNumber(report)}`;
}

function hasFrozenRows(report: DailyReport): boolean {
  return Array.isArray((report as RevisionReport).confirmation?.review?.rows);
}

function inScope(date: string, scope: ReportedScope): boolean {
  if ((scope.from || scope.to) && !date) return false;
  if (scope.from && date < scope.from) return false;
  if (scope.to && date > scope.to) return false;
  return true;
}

function allRevisions(report: DailyReport): DailyReport[] {
  const out: DailyReport[] = [];
  const seen = new Set<string>();
  const push = (entry: unknown) => {
    if (!entry || typeof entry !== 'object') return;
    const candidate = entry as DailyReport;
    const key = revisionKey(candidate);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(candidate);
  };
  push(report);
  if (Array.isArray(report.history)) report.history.forEach(push);
  return out;
}

function topLevelReports(project: Project): DailyReport[] {
  return (project.dailyReports || [])
    .filter((report): report is DailyReport => !!report && typeof report === 'object')
    .slice();
}

function baseCurrencyOf(_project: Project, report: DailyReport): string {
  const captured = (report.pay?.currency || '').trim();
  if (captured) return captured;
  // Never read the live project's changing base-currency setting for history.
  return 'USD';
}

function memoRowsFor(
  project: Project,
  report: DailyReport,
  rows: ReportPayRow[],
  baseCurrency: string,
): ReportPayMemoRow[] {
  if (rows.length === 0) return [];

  const costReport: CostReportModel = {
    settings: { currency: baseCurrency, decimals: 2 },
    currencies: [],
    versionId: '',
    asOf: '',
    categories: [],
    unallocated: null,
    totals: { ...ZERO_TOTALS },
    expenseCount: 0,
    purchaseOrderCount: 0,
    periodApplied: false,
    excludedSpendCents: 0,
    excludedSpendLineIds: [],
    excludedSpendAccountIds: [],
  };
  // Isolate this exact revision so the memo's selection never picks a sibling,
  // and hide today's live currency table: frozen rows must convert only with
  // their captured FX, never move when the Budget FX table changes later.
  const isolated: Project = {
    ...project,
    ...(project.budget ? { budget: { ...project.budget, currencies: [] } } : {}),
    dailyReports: [report],
  };
  const memo = buildReportPayMemo(isolated, costReport);
  const section = isConfirmed(report) ? memo.confirmed : memo.drafts;
  return section.groups.flatMap(group => group.rows);
}

function toReportedDay(project: Project, report: DailyReport): ReportedDay {
  const date = reportDate(report);
  const label = reportLabel(report, date);
  const rows = reportedPayRows(report);
  const baseCurrency = baseCurrencyOf(project, report);
  const missingFrozen = isConfirmed(report) && !hasFrozenRows(report);
  const memoRows = missingFrozen ? [] : memoRowsFor(project, report, rows, baseCurrency);
  // Memo groups sort rows by name/group, so pair converted amounts by sourceKey
  // (the original ReportPayRow.key), never by array position.
  const memoBySource = new Map<string, typeof memoRows>();
  for (const memoRow of memoRows) {
    const key = String(memoRow.sourceKey ?? '');
    const list = memoBySource.get(key);
    if (list) list.push(memoRow);
    else memoBySource.set(key, [memoRow]);
  }

  let jobs = 0;
  let otMinutes = 0;
  let missingRates = 0;
  let knownCostRows = 0;

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row || typeof row !== 'object') continue;
    const converted = memoBySource.get(String(row.key ?? ''))?.shift();
    if (row.covered) continue;
    jobs += 1;
    if (!row.rate) missingRates += 1;
    if (typeof row.otMinutes === 'number' && Number.isFinite(row.otMinutes) && row.otMinutes > 0) {
      otMinutes += row.otMinutes;
    }
    if (!converted || converted.covered) continue;
    if (typeof converted.otCents === 'number' && Number.isSafeInteger(converted.otCents)
      && typeof converted.totalCents === 'number' && Number.isSafeInteger(converted.totalCents)) {
      knownCostRows += 1;
    }
  }

  let otCostCents = 0;
  let totalCostCents = 0;
  if (!missingFrozen) {
    const known = memoRows.filter(row => !row.covered
      && typeof row.otCents === 'number' && Number.isSafeInteger(row.otCents)
      && typeof row.totalCents === 'number' && Number.isSafeInteger(row.totalCents));
    otCostCents = known.reduce((sum, row) => sum + (row.otCents || 0), 0);
    totalCostCents = known.reduce((sum, row) => sum + (row.totalCents || 0), 0);
  }

  return {
    report,
    rows,
    date,
    label,
    baseCurrency,
    jobs,
    otMinutes,
    otCostCents,
    totalCostCents,
    missingRates,
    incomplete: missingFrozen || knownCostRows < jobs,
  };
}

function selectReports(project: Project, scope: ReportedScope): DailyReport[] {
  const top = topLevelReports(project);

  if (scope.reportId) {
    const candidates: DailyReport[] = [];
    const seen = new Set<string>();
    for (const report of top) {
      for (const revision of allRevisions(report)) {
        if (revision.id !== scope.reportId) continue;
        const key = revisionKey(revision);
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push(revision);
      }
    }
    if (scope.revision !== undefined) {
      return candidates.filter(candidate => revisionNumber(candidate) === scope.revision).slice(0, 1);
    }
    const current = top.find(report => report.id === scope.reportId);
    if (current) return [current];
    return candidates
      .sort((a, b) => revisionNumber(b) - revisionNumber(a))
      .slice(0, 1);
  }

  if (scope.revision !== undefined) {
    const chosen: DailyReport[] = [];
    const seen = new Set<string>();
    for (const report of top) {
      for (const revision of allRevisions(report)) {
        if (revisionNumber(revision) !== scope.revision) continue;
        const key = revisionKey(revision);
        if (seen.has(key)) continue;
        seen.add(key);
        chosen.push(revision);
      }
    }
    return chosen;
  }

  const chosen: DailyReport[] = [];
  const seen = new Set<string>();
  for (const report of top) {
    const confirmed = latestConfirmedReport(report);
    const wantsDraft = scope.includeDrafts === true && !isConfirmed(report)
      && ((report as RevisionReport).status === 'draft' || (report as RevisionReport).status === undefined);
    const selected = wantsDraft ? report : confirmed;
    if (!selected) continue;
    const key = revisionKey(selected);
    if (seen.has(key)) continue;
    seen.add(key);
    chosen.push(selected);
  }
  return chosen;
}

/**
 * Build the historical day rows for printing. Defaults to the latest confirmed
 * revision of each production day; an explicit `reportId`/`revision` selects
 * exactly one revision (old or draft) for a single report print, and
 * `includeDrafts` chooses the open draft revision instead of its frozen
 * confirmed sibling. Never reads live schedule/crew/pay data.
 */
export function buildReportedDays(project: Project, scope: ReportedScope = {}): ReportedDay[] {
  return selectReports(project, scope)
    .filter(report => inScope(reportDate(report), scope))
    .map(report => toReportedDay(project, report))
    .sort((a, b) =>
      a.date.localeCompare(b.date)
      || (a.report.id || '').localeCompare(b.report.id || '')
      || revisionNumber(a.report) - revisionNumber(b.report));
}
