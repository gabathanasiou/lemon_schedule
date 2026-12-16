import type { CalendarVersion, DailyReport, DailyReportActuals, Project, ScheduleVersion } from '../../types';
import type { Action, State } from '../reducer';
import type { ApplyChange } from './budget';
import { buildDailyReportBaseline, applyDailyReportActual, dailyReportMatchesDay } from '../../lib/dailyReport';
import { normalizeResourceActual, normalizeResourceField, resourceKey } from '../../lib/dailyReportResources';
import { attachProductionDayId } from '../../lib/dailyReportIdentity';
import { captureReportPay } from '../../lib/dailyReportCapturePay';
import { mergeRegeneratedPay, regenerateDailyReport, removedReportCast, removedReportCrew } from '../../lib/dailyReportRegeneration';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews, type DayView } from '../../lib/dayViewModel';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import { productionDayIdOfMeta } from '../../lib/dayMeta';

/**
 * RM-361 Daily Production Report store cases (Waves 0 + 1).
 *
 * All cases are pure and DOM-free so the room worker folds the same reducer.
 * IDs and timestamps arrive in the action payloads from the actor; nothing
 * here calls Date.now()/generateUUID(). Sparse actual writes patch only the
 * targeted scope so concurrent edits to separate people never replace the
 * whole day's actuals.
 */

interface LiveDayContext {
  version?: ScheduleVersion;
  calendar?: CalendarVersion;
  days: DayView[];
}

/** Canonical day read-model pipeline (same as useDaybreakSections/debugBridge)
 *  without importing React hooks. The fallback date is payload/project-derived
 *  so replay never calls the clock. */
function computeLiveDays(project: Project, fallbackDate: string): LiveDayContext {
  const version = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  if (!version) return { days: [] };
  const calendar = project.calendarVersions.find(c => c.id === project.activeCalendarVersionId)
    || project.calendarVersions[0];
  const containerRows = version.rows
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => {
      if ((a.containerId || 0) !== (b.containerId || 0)) return (a.containerId || 0) - (b.containerId || 0);
      return a.order - b.order;
    });
  const nonShootSet = buildNonShootSet(calendar?.nonShootDates);
  const startDate = calendar?.productionStart || fallbackDate || '1970-01-01';
  const callTimeBase = containerRows.find(r => r.type === 'DAYBREAK')?.daybreakCallTime || '08:00';
  const { computedRows, sections, sectionDateMap, sectionSums } = computeRowData(
    containerRows,
    project.scenes,
    startDate,
    nonShootSet,
    callTimeBase,
  );
  const productionSections = sections[0]?.isPinned
    ? sections.filter((_, i) => !(i === 0 && sections[i].isPinned))
    : sections;
  const days = buildDayViews({ project, sections, productionSections, sectionDateMap, computedRows, sectionSums, calendarVersion: calendar });
  return { version, calendar, days };
}

/** Resolve the live day for an actor-captured snapshot. An anchored identity
 *  wins; a new (not-yet-anchored) report falls back to its governing row +
 *  date, but never onto a day anchored with a different identity. */
function findLiveDayForSnapshot(snapshot: DailyReport, days: DayView[]): DayView | undefined {
  const snapId = productionDayIdOfMeta(snapshot.source);
  if (snapId) {
    const anchored = days.find(day => productionDayIdOfMeta(day.meta) === snapId);
    if (anchored) return anchored;
  }
  const govId = snapshot.source.governingRowId || '';
  let match = govId
    ? days.find(day => day.daybreakRow?.id === govId && day.date === snapshot.source.date)
    : undefined;
  if (!match) {
    match = days.find(day =>
      day.date === snapshot.source.date
      && day.label === (snapshot.source.dayLabel || snapshot.baseline.dayLabel));
  }
  if (!match) return undefined;
  const liveId = productionDayIdOfMeta(match.meta);
  if (snapId && liveId && liveId !== snapId) return undefined;
  return match;
}

/** Recheck that an actor-captured report snapshot still matches the live day
 *  resolved from `project` (active schedule + calendar versions). Exported so
 *  the pay-capture action can reuse the same trusted snapshot match. */
export function matchSnapshotToLiveProject(project: Project, snapshot: DailyReport): { ok: boolean; liveDay?: DayView } {
  if (!snapshot?.source || !snapshot?.baseline) return { ok: false };
  const fallbackDate = snapshot.source.date || snapshot.baseline.date || '';
  const { version, calendar, days } = computeLiveDays(project, fallbackDate);
  const liveDay = findLiveDayForSnapshot(snapshot, days);
  if (!liveDay) return { ok: false };
  if ((snapshot.source.scheduleVersionId || '') !== (version?.id || '')) return { ok: false };
  if ((snapshot.source.calendarVersionId || '') !== (calendar?.id || '')) return { ok: false };
  if ((snapshot.source.governingRowId || '') !== (liveDay.daybreakRow?.id || '')) return { ok: false };
  if ((snapshot.source.date || '') !== (liveDay.date || '')) return { ok: false };
  if ((snapshot.source.dayLabel || '') !== (liveDay.label || '')) return { ok: false };
  if (snapshot.source.sectionIndex !== liveDay.sectionIndex) return { ok: false };
  if (!projectsEqual(snapshot.baseline, buildDailyReportBaseline(project, liveDay))) return { ok: false };
  return { ok: true, liveDay };
}

function withoutHistory(report: DailyReport): Omit<DailyReport, 'history'> {
  const { history: _history, ...rest } = report;
  return rest;
}

function hasDuplicateDay(list: DailyReport[], report: DailyReport): boolean {
  return list.some(r => {
    if (r.id === report.id) return true;
    // Mirror the canonical day match: an anchored report requires the same
    // durable production-day identity (never row/date fallback across differing
    // identities); only legacy reports without an identity use row/date.
    return dailyReportMatchesDay(r, {
      date: report.source.date,
      label: report.source.dayLabel || report.baseline?.dayLabel || '',
      daybreakRow: report.source.governingRowId ? { id: report.source.governingRowId } : null,
      meta: { productionDayId: report.source.productionDayId },
    });
  });
}

export function caseStartDailyReport(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'START_DAILY_REPORT') return state;
  const report = action.payload?.report;
  if (!report?.id || !report.source || !report.baseline) return state;
  // Fresh Start only: canonical createDailyReport emits draft / revision 1 /
  // empty actuals / no history. Reject raw/MCP payloads trying to prefill any.
  if (report.status !== 'draft' || report.revision !== 1 || report.confirmation || report.correctionReason) return state;
  if (!report.actuals || typeof report.actuals !== 'object' || Array.isArray(report.actuals)) return state;
  if (Object.keys(report.actuals).length > 0) return state;
  if (report.history !== undefined) return state;
  // A new report must carry its durable production-day identity (canonical
  // createDailyReport always provides one). Raw/MCP payloads without one are
  // malformed: reject instead of saving an unanchored duplicate-ambiguous day.
  const candidateDayId = productionDayIdOfMeta(report.source);
  if (!candidateDayId) return state;
  const project = state.present;
  if (hasDuplicateDay(project.dailyReports || [], report)) return state;
  // Peer-race guard: the actor-confirmed snapshot must still be today's plan.
  const match = matchSnapshotToLiveProject(project, report);
  if (!match.ok || !match.liveDay) return state;
  // Identity invariant: reuse the live day's existing anchor, or mint/confirm
  // the candidate's own id on an unanchored day. A mismatched raw id is invalid.
  const liveDayId = productionDayIdOfMeta(match.liveDay.meta);
  if (liveDayId ? candidateDayId !== liveDayId : candidateDayId !== report.id) return state;
  // Never trust incoming pay terms/overrides: derive the immutable snapshot
  // from the folded project + live day in the reducer. History is already
  // guarded above (fresh Start rejects any lineage payload).
  const { pay: _incomingPay, payOverrides: _incomingOverrides, history: _incomingHistory, ...rest } = report;
  const started: DailyReport = {
    ...rest,
    status: 'draft',
    revision: 1,
    actuals: {},
    pay: captureReportPay(project, report, match.liveDay),
  };
  const list = project.dailyReports || [];
  const withReport = { ...project, dailyReports: [...list, started] };
  // Anchor the durable production-day identity onto the governing DAYBREAK
  // row in the same atomic action (one undo entry).
  const next = attachProductionDayId(withReport, started);
  return applyChange(next);
}

export function caseSetDailyReportActual(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_DAILY_REPORT_ACTUAL') return state;
  const payload = action.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return state;
  const { reportId, scope, targetId, field, value, expectedRevision } = payload;
  if (!reportId || !scope || !field) return state;
  if (scope !== 'day' && scope !== 'department' && scope !== 'assignment' && scope !== 'cast') return state;
  if (field !== 'call' && field !== 'wrap' && field !== 'lunch' && field !== 'note') return state;
  if (!Object.prototype.hasOwnProperty.call(payload, 'value') || value === undefined) return state;
  const list = state.present.dailyReports || [];
  const index = list.findIndex(r => r.id === reportId);
  if (index < 0) return state;
  const report = list[index];
  if (report.status !== 'draft') return state;
  if (expectedRevision !== undefined && report.revision !== expectedRevision) return state;
  const target = typeof targetId === 'string' ? targetId.trim() : '';
  if (scope === 'cast') {
    if (!target || !(report.baseline?.cast || []).some(cast => cast.key === target)) return state;
  } else if (scope === 'assignment') {
    const known = (report.baseline?.crew || []).some(crew => crew.slotId === target)
      || Object.prototype.hasOwnProperty.call(report.actuals?.assignments || {}, target);
    if (!target || !known) return state;
  } else if (scope === 'department') {
    const known = (report.baseline?.crew || []).some(crew => crew.dept === target)
      || Object.prototype.hasOwnProperty.call(report.actuals?.departments || {}, target);
    if (!target || !known) return state;
  }
  const { actuals, changed } = applyDailyReportActual(report.actuals, scope, target, field, value);
  if (!changed) return state;
  const next = list.slice();
  next[index] = { ...report, actuals };
  return applyChange({ ...state.present, dailyReports: next });
}

export function caseSetDailyReportResourceActual(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_DAILY_REPORT_RESOURCE_ACTUAL') return state;
  const payload = action.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return state;
  const { reportId, expectedRevision, resourceKey: rawResourceKey, field, stageKey, value } = payload;
  if (typeof reportId !== 'string' || !reportId) return state;
  if (typeof rawResourceKey !== 'string' || !rawResourceKey) return state;
  if (field !== 'status' && field !== 'stage' && field !== 'released' && field !== 'note') return state;
  // Raw/MCP payloads must carry an explicit field value: `null` clears, a
  // string writes. Missing `value` (or any other type) is malformed and must
  // never be coerced into a clear; return the exact untouched state reference
  // so room replay refuses it without an undo entry or revision bump.
  if (!('value' in payload)) return state;
  if (value !== null && typeof value !== 'string') return state;
  if (expectedRevision !== undefined && (typeof expectedRevision !== 'number' || !Number.isFinite(expectedRevision))) return state;
  if (field === 'stage') {
    if (typeof stageKey !== 'string' || !stageKey.trim()) return state;
  }
  const list = state.present.dailyReports || [];
  const index = list.findIndex(r => r.id === reportId);
  if (index < 0) return state;
  const report = list[index];
  if (!report?.baseline || report.status !== 'draft') return state;
  // Same revision guard as SET_DAILY_REPORT_ACTUAL: stale actor writes after
  // a regeneration revision bump are refused without an undo entry.
  if (expectedRevision !== undefined && report.revision !== expectedRevision) return state;

  // Only resources captured in the baseline are editable; removedResources (and
  // unknown/legacy bare keys) are read-only. Legacy reports without resources
  // simply never match here and stay readable (no-op).
  const baselineResource = (report.baseline.resources || []).find(resource =>
    resource && typeof resource.category === 'string' && typeof resource.key === 'string'
    && resourceKey(resource.category, resource.key) === rawResourceKey);
  if (!baselineResource) return state;

  if (field === 'stage') {
    const key = typeof stageKey === 'string' ? stageKey.trim() : '';
    if (!key) return state;
    const plannedStages = baselineResource.plannedStages || {};
    if (!Object.prototype.hasOwnProperty.call(plannedStages, key)) return state;
  }

  const actuals = report.actuals || {};
  const resources = actuals.resources || {};
  const hasStored = Object.prototype.hasOwnProperty.call(resources, rawResourceKey);
  const stored = hasStored ? resources[rawResourceKey] : undefined;
  const nextActual = normalizeResourceField(field, value, stageKey, stored);
  if (nextActual === undefined) return state;
  const currentNormalized = normalizeResourceActual(stored);
  // Same-value writes and clearing an absent field return the untouched state
  // reference so room replay treats them as a refusal and never logs a no-op.
  if (projectsEqual(currentNormalized, nextActual)) return state;

  const nextResources = { ...resources };
  if (nextActual === null) delete nextResources[rawResourceKey];
  else nextResources[rawResourceKey] = nextActual;

  const nextActuals: DailyReportActuals = { ...actuals };
  if (Object.keys(nextResources).length > 0) nextActuals.resources = nextResources;
  else delete nextActuals.resources;

  const nextList = list.slice();
  nextList[index] = { ...report, actuals: nextActuals };
  return applyChange({ ...state.present, dailyReports: nextList });
}

export function caseRegenerateDailyReport(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'REGENERATE_DAILY_REPORT') return state;
  const { reportId, expectedReport, current, mode } = action.payload || ({} as any);
  if (!reportId || !expectedReport || !current || (mode !== 'keep' && mode !== 'fresh')) return state;
  const project = state.present;
  const list = project.dailyReports || [];
  const index = list.findIndex(r => r.id === reportId);
  if (index < 0) return state;
  const stored = list[index];
  if (stored.status !== 'draft' || stored.correctionReason || current.status !== 'draft' || current.confirmation || current.correctionReason) return state;
  // The actor based its preview on this exact report; concurrent actual edits
  // (or another regeneration) must invalidate the action. History is compared
  // separately so a stale/omitted lineage array never blocks an otherwise
  // identical prior revision.
  if (!projectsEqual(withoutHistory(stored), withoutHistory(expectedReport))) return state;
  // Same-day association: canonical snapshots always carry a durable id; a
  // missing/mismatched id could regenerate one day's report onto another day.
  const storedDayId = productionDayIdOfMeta(stored.source);
  const currentDayId = productionDayIdOfMeta(current.source);
  if (!currentDayId) return state;
  if (storedDayId && storedDayId !== currentDayId) return state;
  // Peer-race guard: the fresh actor snapshot must still match the live source.
  const match = matchSnapshotToLiveProject(project, current);
  if (!match.ok || !match.liveDay) return state;
  const regenerated = regenerateDailyReport(stored, current, mode);
  if (!regenerated || regenerated.id !== reportId) return state;
  // Derive trusted terms in the reducer; never inherit any incoming `current`
  // pay. Keep preserves frozen terms on retained identities; fresh uses new.
  const freshPay = captureReportPay(project, regenerated, match.liveDay);
  const next: DailyReport = {
    ...regenerated,
    pay: mergeRegeneratedPay(
      stored.pay,
      freshPay,
      stored.baseline,
      regenerated.baseline,
      mode,
      removedReportCrew(regenerated),
      removedReportCast(regenerated),
      removedReportCast(stored),
    ),
  };
  if (projectsEqual(stored, next)) return state;
  const nextList = list.slice();
  nextList[index] = next;
  const withNext = { ...project, dailyReports: nextList };
  // Anchoring is idempotent for normal reports and repairs legacy reports
  // regenerated before their day carried a durable production-day id.
  return applyChange(attachProductionDayId(withNext, next));
}
