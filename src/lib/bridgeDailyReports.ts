import type { DailyReport, DailyReportStatus, Project } from '../types';
import type { Action } from '../store/reducer';
import { createDailyReport, dailyReportMatchesDay, findDailyReportForDay, sameDailyReportSource } from './dailyReport';
import { latestConfirmedReport } from './dailyReportRevisions';
import {
  reviewDailyReport,
  type ReportReviewSnapshot,
} from './dailyReportReview';
import type { ReportPayRow } from './dailyReportPay';
import type { ReportedScope } from './reportedDays';
import { buildReportedDays } from './reportedDays';
import { computeLiveDayViews, type LiveDayContext } from './liveDays';
import type { DayView } from './dayViewModel';

/**
 * Agent-bridge Daily Production Report surface (RM-97 / RM-361).
 *
 * Reads only reshape the canonical computes (`reviewDailyReport`,
 * `latestConfirmedReport`, `buildReportedDays`) and project in the app (history
 * is opt-in, reported days are paginated). Task-shaped writes exist only where
 * the payload cannot be assembled cheaply from get_schema + apply_actions:
 * Start (createDailyReport captures the immutable baseline), Regenerate (needs a
 * live-day `current` snapshot), and Confirm/Correct (reducer requires the exact
 * current report object + review/ISO/acknowledgement guards). Plain actual/pay
 * writes stay on apply_actions.
 */

export interface AgentBridgeDailyReportSummary {
  id: string;
  status: DailyReportStatus;
  revision: number;
  createdAt: string;
  date: string;
  dayLabel: string;
  chronoDay: number;
  sectionIndex: number;
  scheduleVersionId: string;
  calendarVersionId: string;
  productionDayId?: string;
  /** Present on a correction draft (the mandatory reason). */
  correctionReason?: string;
  confirmedAt?: string;
  /** Highest confirmed revision (current or retained in history). */
  latestConfirmed: { revision: number; confirmedAt?: string } | null;
  historyCount: number;
  hasPay: boolean;
  hasPayOverrides: boolean;
  planned: { scenes: number; crew: number; cast: number; elements: number; resources: number };
}

export interface AgentBridgeDailyReportReview {
  blocking: string[];
  warnings: string[];
  rows: ReportPayRow[];
  issues?: ReportReviewSnapshot['issues'];
  issueGroups?: ReportReviewSnapshot['issueGroups'];
}

export interface AgentBridgeDailyReportView {
  projectId: string;
  /** Current revision (the `history` array is omitted unless includeHistory). */
  report: DailyReport;
  /** Frozen `confirmation.review` for a confirmed report; live `reviewDailyReport` for a draft. */
  review: AgentBridgeDailyReportReview | null;
  reviewSource: 'frozen' | 'live' | 'missing';
  latestConfirmed: { revision: number; confirmedAt?: string } | null;
  /** Live day the report currently resolves to, or null (day removed/unanchored). */
  liveDay: { sectionIndex: number; chronoDay: number; date: string } | null;
  /** True when the live plan/baseline differs from the captured baseline; null without a live day. */
  planChanged: boolean | null;
}

export interface AgentBridgeReportedDaySummary {
  date: string;
  label: string;
  reportId: string;
  revision: number;
  status: DailyReportStatus;
  confirmedAt?: string;
  baseCurrency: string;
  jobs: number;
  otMinutes: number;
  otCostCents: number;
  totalCostCents: number;
  missingRates: number;
  incomplete: boolean;
}

export interface AgentBridgeReportedDays {
  projectId: string;
  total: number;
  offset: number;
  limit: number;
  nextOffset: number | null;
  days: AgentBridgeReportedDaySummary[];
}

export interface AgentBridgeDailyReportSelector {
  reportId?: string;
  date?: string;
  chronoDay?: number;
  sectionIndex?: number;
}

export interface AgentBridgeDailyReportStore {
  getProject: () => Project;
  dispatch: (action: Action) => void;
}

/** Deterministic seams for the task-shaped ops (tests inject fixed id/clock). */
export interface AgentBridgeDailyReportDeps {
  newId: () => string;
  now: () => string;
}

function pickLatestConfirmed(report: DailyReport): { revision: number; confirmedAt?: string } | null {
  const latest = latestConfirmedReport(report);
  if (!latest) return null;
  return {
    revision: latest.revision,
    ...(latest.confirmation?.confirmedAt ? { confirmedAt: latest.confirmation.confirmedAt } : {}),
  };
}

function summarizeReport(report: DailyReport): AgentBridgeDailyReportSummary {
  const latest = pickLatestConfirmed(report);
  return {
    id: report.id,
    status: report.status,
    revision: report.revision,
    createdAt: report.createdAt,
    date: report.source?.date ?? report.baseline?.date ?? '',
    dayLabel: report.baseline?.dayLabel ?? report.source?.dayLabel ?? '',
    chronoDay: report.baseline?.chronoDay ?? 0,
    sectionIndex: report.source?.sectionIndex ?? -1,
    scheduleVersionId: report.source?.scheduleVersionId ?? '',
    calendarVersionId: report.source?.calendarVersionId ?? '',
    ...(report.source?.productionDayId ? { productionDayId: report.source.productionDayId } : {}),
    ...(report.correctionReason ? { correctionReason: report.correctionReason } : {}),
    ...(report.status === 'confirmed' && report.confirmation?.confirmedAt
      ? { confirmedAt: report.confirmation.confirmedAt }
      : {}),
    latestConfirmed: latest,
    historyCount: Array.isArray(report.history) ? report.history.length : 0,
    hasPay: !!report.pay,
    hasPayOverrides: !!report.payOverrides && Object.keys(report.payOverrides).length > 0,
    planned: {
      scenes: report.baseline?.scenes?.length ?? 0,
      crew: report.baseline?.crew?.length ?? 0,
      cast: report.baseline?.cast?.length ?? 0,
      elements: report.baseline?.elements?.length ?? 0,
      resources: report.baseline?.resources?.length ?? 0,
    },
  };
}

export interface AgentBridgeDailyReportsList {
  projectId: string;
  activeVersionId: string;
  count: number;
  reports: AgentBridgeDailyReportSummary[];
}

/** All current-revision report records (summaries only; bounded by production days). */
export function listDailyReportsSnapshot(project: Project): AgentBridgeDailyReportsList {
  const reports = (project.dailyReports || [])
    .slice()
    .sort((a, b) => (a.source?.date || '').localeCompare(b.source?.date || '') || (a.createdAt || '').localeCompare(b.createdAt || ''))
    .map(summarizeReport);
  return {
    projectId: project.id,
    activeVersionId: project.activeVersionId,
    count: reports.length,
    reports,
  };
}

function resolveLiveDay(days: DayView[], selector: AgentBridgeDailyReportSelector): DayView | undefined {
  const { sectionIndex, chronoDay, date } = selector;
  if (sectionIndex != null) return days.find((d) => d.sectionIndex === sectionIndex);
  if (chronoDay != null) return days.find((d) => d.chronoDay === chronoDay);
  if (date) return days.find((d) => d.date === date);
  return undefined;
}

function selectorLabel(selector: AgentBridgeDailyReportSelector): string {
  if (selector.reportId) return `reportId '${selector.reportId}'`;
  if (selector.sectionIndex != null) return `sectionIndex ${selector.sectionIndex}`;
  if (selector.chronoDay != null) return `chronoDay ${selector.chronoDay}`;
  if (selector.date) return `date '${selector.date}'`;
  return '(no selector)';
}

function hasDaySelector(selector: AgentBridgeDailyReportSelector): boolean {
  return selector.sectionIndex != null || selector.chronoDay != null || !!selector.date;
}

function findLiveDayForReport(ctx: LiveDayContext | null, report: DailyReport): DayView | undefined {
  if (!ctx) return undefined;
  return ctx.days.find((day) =>
    dailyReportMatchesDay(report, {
      date: day.date,
      label: day.label,
      daybreakRow: day.daybreakRow ?? null,
      meta: day.meta,
    }),
  );
}

function livePlanChanged(project: Project, ctx: LiveDayContext, liveDay: DayView, report: DailyReport): boolean {
  const current = createDailyReport(project, liveDay, {
    id: report.id,
    createdAt: report.createdAt,
    activeVersion: ctx.version,
    activeCalendarVersion: ctx.calendarVersion,
  });
  return JSON.stringify(report.baseline) !== JSON.stringify(current.baseline)
    || !sameDailyReportSource(report.source, current.source);
}

/**
 * One daily report's current revision + canonical review, by reportId or by
 * the report on a live day (sectionIndex / chronoDay / date). Null when not
 * found. `includeHistory` opts into the (large) retained prior revisions.
 */
export function getDailyReportSnapshot(
  project: Project,
  selector?: AgentBridgeDailyReportSelector | null,
  options?: { includeHistory?: boolean } | null,
): AgentBridgeDailyReportView | null {
  const sel = selector ?? {};
  if (!sel.reportId && !hasDaySelector(sel)) {
    throw new Error('get_daily_report needs one of reportId, date, chronoDay or sectionIndex. Call list_daily_reports for valid ids.');
  }
  let report: DailyReport | undefined;
  if (sel.reportId) {
    report = (project.dailyReports || []).find((r) => r.id === sel.reportId);
  } else {
    const ctx = computeLiveDayViews(project);
    const day = ctx ? resolveLiveDay(ctx.days, sel) : undefined;
    report = day ? findDailyReportForDay(project, day) : undefined;
  }
  if (!report) return null;

  const ctx = computeLiveDayViews(project);
  const liveDay = findLiveDayForReport(ctx, report);
  let review: AgentBridgeDailyReportReview | null;
  let reviewSource: AgentBridgeDailyReportView['reviewSource'];
  if (report.status === 'confirmed') {
    if (report.confirmation?.review) {
      review = report.confirmation.review;
      reviewSource = 'frozen';
    } else {
      review = null;
      reviewSource = 'missing';
    }
  } else {
    review = reviewDailyReport(report);
    reviewSource = 'live';
  }

  const projected: DailyReport = options?.includeHistory === true
    ? report
    : (() => {
        const { history: _history, ...rest } = report;
        return rest;
      })();

  return {
    projectId: project.id,
    report: projected,
    review,
    reviewSource,
    latestConfirmed: pickLatestConfirmed(report),
    liveDay: liveDay
      ? { sectionIndex: liveDay.sectionIndex, chronoDay: liveDay.chronoDay, date: liveDay.date }
      : null,
    planChanged: liveDay && ctx ? livePlanChanged(project, ctx, liveDay, report) : null,
  };
}

/** Paginated, compact historical Reported-days summaries (never the embedded full report). */
export function getReportedDaysSnapshot(
  project: Project,
  scope?: ReportedScope | null,
  page?: { offset?: number; limit?: number } | null,
): AgentBridgeReportedDays {
  const s = scope ?? {};
  const offset = Number.isFinite(page?.offset) ? Math.max(0, Math.floor(page!.offset!)) : 0;
  const rawLimit = page?.limit;
  const limit = Number.isFinite(rawLimit) && (rawLimit as number) > 0 ? Math.min(365, Math.floor(rawLimit as number)) : 100;
  const all = buildReportedDays(project, s);
  const slice = all.slice(offset, offset + limit);
  const nextOffset = offset + slice.length < all.length ? offset + slice.length : null;
  return {
    projectId: project.id,
    total: all.length,
    offset,
    limit,
    nextOffset,
    days: slice.map((d) => ({
      date: d.date,
      label: d.label,
      reportId: d.report.id,
      revision: d.report.revision,
      status: d.report.status,
      ...(d.report.status === 'confirmed' && d.report.confirmation?.confirmedAt
        ? { confirmedAt: d.report.confirmation.confirmedAt }
        : {}),
      baseCurrency: d.baseCurrency,
      jobs: d.jobs,
      otMinutes: d.otMinutes,
      otCostCents: d.otCostCents,
      totalCostCents: d.totalCostCents,
      missingRates: d.missingRates,
      incomplete: d.incomplete,
    })),
  };
}

function readBackReport(store: AgentBridgeDailyReportStore, reportId: string): DailyReport | undefined {
  return (store.getProject().dailyReports || []).find((r) => r.id === reportId);
}

function requireReport(project: Project, reportId: string): DailyReport {
  if (typeof reportId !== 'string' || !reportId.trim()) {
    throw new Error('reportId is required. Call list_daily_reports for valid ids.');
  }
  const report = (project.dailyReports || []).find((r) => r.id === reportId);
  if (!report) {
    throw new Error(`Report not found: no daily report with id '${reportId}'. Call list_daily_reports for valid ids.`);
  }
  return report;
}

/**
 * Start a daily report for one live production day (canonical `createDailyReport`
 * → START_DAILY_REPORT). Refuses when the day already has a report or the day
 * selector is unknown. Returns the summary read back from the live project.
 */
export function startDailyReport(
  store: AgentBridgeDailyReportStore,
  params: { sectionIndex?: number; chronoDay?: number; date?: string } | null | undefined,
  deps: AgentBridgeDailyReportDeps,
): AgentBridgeDailyReportSummary {
  const sel = params ?? {};
  if (!hasDaySelector(sel)) {
    throw new Error('start_daily_report needs one of sectionIndex, chronoDay or date. Read get_days for valid days.');
  }
  const project = store.getProject();
  const ctx = computeLiveDayViews(project);
  if (!ctx) throw new Error('No schedule version with a production day is available to start a daily report.');
  const day = resolveLiveDay(ctx.days, sel);
  if (!day) {
    throw new Error(`Day not found for ${selectorLabel(sel)}. Read get_days for valid days.`);
  }
  const existing = findDailyReportForDay(project, day);
  if (existing) {
    throw new Error(
      `A daily report already exists for ${day.label} (${day.date}): reportId '${existing.id}', status '${existing.status}', revision ${existing.revision}. Read it with get_daily_report instead of starting another.`,
    );
  }
  const report = createDailyReport(project, day, {
    id: deps.newId(),
    createdAt: deps.now(),
    activeVersion: ctx.version,
    activeCalendarVersion: ctx.calendarVersion,
  });
  store.dispatch({ type: 'START_DAILY_REPORT', payload: { report } });
  const created = readBackReport(store, report.id);
  if (!created) {
    throw new Error(
      `START_DAILY_REPORT was refused by the reducer for ${day.label} (${day.date}); no report was created. Re-read get_days and retry once the live plan is stable.`,
    );
  }
  return summarizeReport(created);
}

/**
 * Regenerate a draft report from the current live plan (mode `keep` | `fresh`),
 * building the canonical `current` snapshot from the matching live day.
 */
export function regenerateDailyReport(
  store: AgentBridgeDailyReportStore,
  params: { reportId: string; mode: 'keep' | 'fresh' },
  deps: AgentBridgeDailyReportDeps,
): AgentBridgeDailyReportSummary {
  void deps;
  if (params?.mode !== 'keep' && params?.mode !== 'fresh') {
    throw new Error("regenerate_daily_report requires mode 'keep' or 'fresh'.");
  }
  const project = store.getProject();
  const stored = requireReport(project, params.reportId);
  if (stored.status !== 'draft') {
    throw new Error(
      `Report '${stored.id}' is confirmed (read-only) and cannot be regenerated. Use correct_daily_report to open a correction first.`,
    );
  }
  if (stored.correctionReason) {
    throw new Error(
      `Report '${stored.id}' is a correction draft (reason: ${stored.correctionReason}). Regeneration is blocked on correction drafts until the correction is confirmed.`,
    );
  }
  const ctx = computeLiveDayViews(project);
  const liveDay = findLiveDayForReport(ctx, stored);
  if (!ctx || !liveDay) {
    throw new Error(
      `The live production day for report '${stored.id}' was not found on the active schedule/calendar. Regeneration needs a matching live day; re-read get_daily_report for its state.`,
    );
  }
  if (params.mode === 'keep' && !livePlanChanged(project, ctx, liveDay, stored)) {
    throw new Error(
      `The live plan has not changed since report '${stored.id}' was started; mode 'keep' would make no change. Use mode 'fresh' to reset actuals to the live plan, or leave the report as is.`,
    );
  }
  const current = createDailyReport(project, liveDay, {
    id: stored.id,
    createdAt: stored.createdAt,
    activeVersion: ctx.version,
    activeCalendarVersion: ctx.calendarVersion,
  });
  const beforeJson = JSON.stringify(stored);
  store.dispatch({ type: 'REGENERATE_DAILY_REPORT', payload: { reportId: stored.id, expectedReport: stored, current, mode: params.mode } });
  const after = readBackReport(store, stored.id);
  if (!after || JSON.stringify(after) === beforeJson) {
    throw new Error(
      `REGENERATE_DAILY_REPORT made no change for report '${stored.id}'. The report may have changed concurrently; re-read get_daily_report and retry.`,
    );
  }
  return summarizeReport(after);
}

/**
 * Confirm a draft report: requires acknowledged:true, zero blocking issues in
 * the canonical review, and an ISO timestamp (defaults to now). Clears undo
 * history (a confirmation boundary — never restore a pre-confirmation state).
 */
export function confirmDailyReport(
  store: AgentBridgeDailyReportStore,
  params: { reportId: string; acknowledged: boolean; confirmedAt?: string },
  deps: AgentBridgeDailyReportDeps,
): AgentBridgeDailyReportSummary {
  const project = store.getProject();
  const current = requireReport(project, params?.reportId);
  if (current.status !== 'draft') {
    throw new Error(
      `Report '${current.id}' is already confirmed (revision ${current.revision}). Read it with get_daily_report; to amend it use correct_daily_report.`,
    );
  }
  if (params?.acknowledged !== true) {
    throw new Error(
      'confirm_daily_report requires acknowledged: true — read get_daily_report first; warnings must be acknowledged and blocking issues fixed.',
    );
  }
  const review = reviewDailyReport(current);
  if (review.blocking.length > 0) {
    const shown = review.blocking.slice(0, 5).join('; ');
    const more = review.blocking.length > 5 ? ` (+${review.blocking.length - 5} more)` : '';
    throw new Error(
      `Cannot confirm report '${current.id}': ${review.blocking.length} blocking issue(s): ${shown}${more}. Fix them with apply_actions SET_DAILY_REPORT_ACTUAL and re-read get_daily_report.`,
    );
  }
  const confirmedAt = params.confirmedAt ?? deps.now();
  if (
    typeof confirmedAt !== 'string'
    || !Number.isFinite(Date.parse(confirmedAt))
    || new Date(confirmedAt).toISOString() !== confirmedAt
  ) {
    throw new Error('confirmedAt must be an exact ISO timestamp (for example the output of new Date().toISOString()).');
  }
  const beforeJson = JSON.stringify(current);
  store.dispatch({
    type: 'CONFIRM_DAILY_REPORT',
    payload: { expectedReport: current, confirmedAt, acknowledged: true },
  });
  const after = readBackReport(store, current.id);
  if (!after || after.status !== 'confirmed' || JSON.stringify(after) === beforeJson) {
    throw new Error(
      `CONFIRM_DAILY_REPORT was refused by the reducer for report '${current.id}' (the draft may have changed). Re-read get_daily_report and retry.`,
    );
  }
  return summarizeReport(after);
}

/**
 * Correct a confirmed report: creates revision + 1 as a draft with a mandatory
 * reason; the prior confirmed revision moves to flat history and stays official
 * until the correction is confirmed. Clears undo history.
 */
export function correctDailyReport(
  store: AgentBridgeDailyReportStore,
  params: { reportId: string; reason: string },
  deps: AgentBridgeDailyReportDeps,
): AgentBridgeDailyReportSummary {
  void deps;
  const project = store.getProject();
  const current = requireReport(project, params?.reportId);
  const reason = typeof params?.reason === 'string' ? params.reason.trim() : '';
  if (!reason) {
    throw new Error('correct_daily_report requires a non-empty reason.');
  }
  if (current.status !== 'confirmed' || !current.confirmation) {
    throw new Error(
      `Report '${current.id}' is not confirmed (status '${current.status}'). Corrections start from a confirmed report; edit the draft with apply_actions instead.`,
    );
  }
  const beforeRevision = current.revision;
  store.dispatch({ type: 'CORRECT_DAILY_REPORT', payload: { expectedReport: current, reason } });
  const after = readBackReport(store, current.id);
  if (!after || after.status !== 'draft' || after.revision !== beforeRevision + 1) {
    throw new Error(
      `CORRECT_DAILY_REPORT was refused by the reducer for report '${current.id}' (the report may have changed). Re-read get_daily_report and retry.`,
    );
  }
  return summarizeReport(after);
}
