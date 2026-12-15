import type {
  CalendarVersion, DailyReport, DailyReportActualFields, DailyReportActuals,
  DailyReportBaseline, DailyReportBaselineCrew, DailyReportBaselineElement,
  DailyReportMealActual, DailyReportSource, Project, ScheduleVersion,
} from '../types';
import type { DayView } from './dayViewModel';
import { roleLabelOf } from './dayCrew';
import { productionDayId } from './dailyReportIdentity';
import { productionDayIdOfMeta } from './dayMeta';
import { formatDuration, normalizeTime } from './utils';

/**
 * RM-361 Daily Production Report — Wave 0 pure model.
 *
 * One baseline snapshot (captured by an explicit Start confirmation) and one
 * sparse draft actuals model. Nothing in the live schedule is mutated by a
 * report, and legacy `DayMeta.overtime` stays a separate compatibility store
 * for now. Lookups are deliberately narrow: Wave 1 replaces the governing-row
 * lookup with a stable production-day identity across swaps/deletions.
 */

export type DailyReportActualScope = 'day' | 'department' | 'assignment';
export type DailyReportActualField = 'call' | 'wrap' | 'lunch' | 'note';
export type DailyReportInheritSource = 'assignment' | 'department' | 'day';
export type DailyReportCallSource = 'assignment' | 'planned';

/** Absolute clock only — relative expressions are never stored as actuals. */
export function normalizeClockInput(raw: string | undefined | null): string | undefined {
  const s = (raw || '').trim();
  if (!s) return undefined;
  return normalizeTime(s) || undefined;
}

export function isLunchBreakLabel(label: string): boolean {
  return /\b(lunch|meal)\b/i.test(label || '');
}

export function buildDailyReportBaseline(project: Project, day: DayView): DailyReportBaseline {
  const breaks = day.breaks.map(b => ({
    id: b.row.id,
    label: b.label,
    durationMin: b.duration || 0,
    time: b.time || '',
    isLunch: isLunchBreakLabel(b.label),
  }));
  const lunchBreak = breaks.find(b => b.isLunch && b.durationMin > 0) || breaks.find(b => b.isLunch);
  const crew: DailyReportBaselineCrew[] = day.crew.map(entry => ({
    slotId: entry.slotId,
    personId: entry.person.id,
    name: entry.person.name,
    roleKey: entry.role,
    roleLabel: roleLabelOf(project, entry.role),
    dept: entry.dept,
    plannedCall: entry.resolvedCall || '',
    ...(entry.noCall ? { noCall: true } : {}),
    ...(entry.note ? { note: entry.note } : {}),
  }));
  const toElement = (e: { category?: string; key: string; name: string; boardId?: string; firstCallTime: string; added?: boolean }, category: string): DailyReportBaselineElement => ({
    category,
    key: e.key,
    name: e.name,
    ...(e.boardId ? { boardId: e.boardId } : {}),
    plannedCall: e.firstCallTime || day.callTime || '',
    ...(e.added ? { added: true } : {}),
  });
  const cast = day.cast.map(e => toElement(e, 'cast'));
  const elements = Object.entries(day.elements).flatMap(([category, list]) =>
    (list || []).map(e => toElement(e, category)));
  const scenes = day.scenes.map((entry, index) => ({
    rowId: entry.row.id,
    sceneId: entry.scene?.id || '',
    sceneNumber: entry.scene?.sceneNumber || String(index + 1),
    callTime: entry.callTime || '',
    durationMin: entry.row.estimatedDuration || 0,
    ...(typeof entry.scene?.pageCountDecimal === 'number' ? { pages: entry.scene.pageCountDecimal } : {}),
  }));
  const notes = day.meta.note?.trim();
  return {
    dayLabel: day.label,
    date: day.date,
    chronoDay: day.chronoDay,
    generalCall: day.callTime || '',
    plannedWrap: day.wrap || '',
    firstCall: day.firstCall || day.callTime || '',
    ...(lunchBreak ? {
      plannedLunchMin: lunchBreak.durationMin,
      plannedLunchLabel: lunchBreak.label,
      plannedLunchTime: lunchBreak.time,
    } : {}),
    breaks,
    crew,
    cast,
    elements,
    scenes,
    locations: {
      ...(day.masterLocation?.name ? { master: day.masterLocation.name } : {}),
      keys: day.keyLocations.map(l => l.name),
    },
    ...(notes ? { notes } : {}),
  };
}

/** Actor-side report factory. IDs and timestamps are generated OUTSIDE the
 *  reducer so room replay always folds the same payload. */
export function createDailyReport(
  project: Project,
  day: DayView,
  opts: {
    id: string;
    createdAt: string;
    activeVersion?: ScheduleVersion;
    activeCalendarVersion?: CalendarVersion;
  },
): DailyReport {
  const version = opts.activeVersion || project.versions.find(v => v.id === project.activeVersionId);
  const calendar = opts.activeCalendarVersion || project.calendarVersions.find(c => c.id === project.activeCalendarVersionId);
  const baseline = buildDailyReportBaseline(project, day);
  const source: DailyReportSource = {
    scheduleVersionId: version?.id || project.activeVersionId || '',
    scheduleVersionName: version?.name || '',
    calendarVersionId: calendar?.id || project.activeCalendarVersionId || '',
    calendarVersionName: calendar?.name || '',
    governingRowId: day.daybreakRow?.id || '',
    productionDayId: productionDayId(day) ?? opts.id,
    sectionIndex: day.sectionIndex,
    date: baseline.date,
    dayLabel: baseline.dayLabel,
  };
  return {
    id: opts.id,
    status: 'draft',
    revision: 1,
    createdAt: opts.createdAt,
    source,
    baseline,
    actuals: {},
  };
}

export interface DailyReportDayLike {
  date: string;
  label: string;
  daybreakRow?: { id: string } | null;
  meta?: { productionDayId?: string };
}

/** Durable identity match travels across day rotations, date changes and row
 *  renumbering. An anchored report REQUIRES the live day to carry the same
 *  durable id — an unanchored/new day never matches by row/date alone. Legacy
 *  reports without a productionDayId keep the row + date (then date + label)
 *  fallback. */
export function dailyReportMatchesDay(report: DailyReport | undefined, day: DailyReportDayLike): boolean {
  if (!report?.source) return false;
  const reportDayId = productionDayIdOfMeta(report.source);
  if (reportDayId) return productionDayIdOfMeta(day.meta) === reportDayId;
  const govId = day.daybreakRow?.id || '';
  if (report.source.governingRowId && govId) {
    return report.source.governingRowId === govId && report.source.date === day.date;
  }
  return report.source.date === day.date && report.source.dayLabel === day.label;
}

export function findDailyReportForDay(project: Project, day: DailyReportDayLike): DailyReport | undefined {
  return (project.dailyReports || []).find(r => dailyReportMatchesDay(r, day));
}

export interface DailyReportReportDayLike {
  governingRowId?: string;
  date: string;
  label?: string;
  productionDayId?: string;
}

/** Print/report-field lookup against a live report day projection. A projection
 *  that supplies `productionDayId` must match an anchored report exactly;
 *  projections without that field (existing reportData) keep the legacy
 *  row/date fallback so historical prints stay resolvable. */
export function findDailyReportForReportDay(project: Project, day: DailyReportReportDayLike): DailyReport | undefined {
  const hasLiveIdField = Object.prototype.hasOwnProperty.call(day, 'productionDayId');
  return (project.dailyReports || []).find(r => {
    if (!r?.source) return false;
    const reportDayId = productionDayIdOfMeta(r.source);
    if (reportDayId && hasLiveIdField) return productionDayIdOfMeta(day) === reportDayId;
    if (r.source.governingRowId && day.governingRowId) {
      return r.source.governingRowId === day.governingRowId && r.source.date === day.date;
    }
    return r.source.date === day.date && (!day.label || r.source.dayLabel === day.label);
  });
}

/** Start-confirmation race check: the preview is only confirmed against the
 *  same plan state the coordinator saw. */
export function dailyReportPlanSignature(
  project: Project,
  day: DayView,
  version?: ScheduleVersion,
  calendar?: CalendarVersion,
): string {
  const v = version || project.versions.find(x => x.id === project.activeVersionId);
  const c = calendar || project.calendarVersions.find(x => x.id === project.activeCalendarVersionId);
  return JSON.stringify({
    scheduleVersionId: v?.id || '',
    calendarVersionId: c?.id || '',
    baseline: buildDailyReportBaseline(project, day),
  });
}

export function groupDailyReportCrew(baseline: DailyReportBaseline): { dept: string; crew: DailyReportBaselineCrew[] }[] {
  const groups: { dept: string; crew: DailyReportBaselineCrew[] }[] = [];
  const byDept = new Map<string, DailyReportBaselineCrew[]>();
  for (const person of baseline.crew || []) {
    let list = byDept.get(person.dept);
    if (!list) {
      list = [];
      byDept.set(person.dept, list);
      groups.push({ dept: person.dept, crew: list });
    }
    list.push(person);
  }
  return groups;
}

export interface ResolvedMeal {
  meal: DailyReportMealActual;
  minutes: number | null;
  missed: boolean;
  label: string;
}

export function resolveMealValue(meal: DailyReportMealActual, plannedMinutes?: number): ResolvedMeal {
  if (meal.kind === 'asPlanned') {
    const minutes = plannedMinutes != null ? plannedMinutes : null;
    return {
      meal,
      minutes,
      missed: false,
      label: plannedMinutes != null ? `As planned (${formatDuration(plannedMinutes)})` : 'As planned',
    };
  }
  if (meal.kind === 'missed') {
    return { meal, minutes: 0, missed: true, label: 'Missed' };
  }
  const raw = typeof meal.minutes === 'number' && Number.isFinite(meal.minutes) ? Math.max(0, Math.round(meal.minutes)) : null;
  return {
    meal,
    minutes: raw,
    missed: false,
    label: raw != null ? formatDuration(raw) : 'Break',
  };
}

/** Minutes between two `HH:MM` clocks, wrapping past midnight. Null when
 *  either clock is missing/invalid. */
export function clockSpanMinutes(start?: string, finish?: string): number | null {
  const a = normalizeClockInput(start);
  const b = normalizeClockInput(finish);
  if (!a || !b) return null;
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  let diff = (bh * 60 + bm) - (ah * 60 + am);
  if (diff < 0) diff += 1440;
  return diff;
}

export interface ResolvedCrewActuals {
  callTime: string;
  callSource: DailyReportCallSource;
  wrapTime: string;
  wrapSource: DailyReportInheritSource | null;
  lunch: (ResolvedMeal & { source: DailyReportInheritSource }) | null;
  spanMinutes: number | null;
  spanLabel: string;
}

/** Field-level inheritance: assignment → department → reported day actual.
 *  The call defaults to the captured scheduled slot call; a reported call
 *  override wins. Clearing a field restores its parent/planned value. */
export function resolveReportFinishAndMeal(report: DailyReport, department: string, assignment?: DailyReportActualFields) {
  const day = report.actuals?.day;
  const dept = report.actuals?.departments?.[department];

  let wrapTime = '';
  let wrapSource: DailyReportInheritSource | null = null;
  if (assignment?.wrap?.trim()) { wrapTime = assignment.wrap.trim(); wrapSource = 'assignment'; }
  else if (dept?.wrap?.trim()) { wrapTime = dept.wrap.trim(); wrapSource = 'department'; }
  else if (day?.wrap?.trim()) { wrapTime = day.wrap.trim(); wrapSource = 'day'; }

  let lunch: (ResolvedMeal & { source: DailyReportInheritSource }) | null = null;
  if (assignment?.lunch) {
    lunch = { ...resolveMealValue(assignment.lunch, report.baseline.plannedLunchMin), source: 'assignment' };
  } else if (dept?.lunch) {
    lunch = { ...resolveMealValue(dept.lunch, report.baseline.plannedLunchMin), source: 'department' };
  } else if (day?.lunch) {
    lunch = { ...resolveMealValue(day.lunch, report.baseline.plannedLunchMin), source: 'day' };
  }

  return { wrapTime, wrapSource, lunch };
}

export function resolveDailyReportCrew(report: DailyReport, crew: DailyReportBaselineCrew): ResolvedCrewActuals {
  const assignment = report.actuals?.assignments?.[crew.slotId];
  const callOverride = assignment?.call?.trim() || '';
  const callTime = callOverride || crew.plannedCall || '';
  const callSource: DailyReportCallSource = callOverride ? 'assignment' : 'planned';
  const { wrapTime, wrapSource, lunch } = resolveReportFinishAndMeal(report, crew.dept, assignment);
  const spanMinutes = clockSpanMinutes(callTime, wrapTime);
  return {
    callTime,
    callSource,
    wrapTime,
    wrapSource,
    lunch,
    spanMinutes,
    spanLabel: spanMinutes != null ? formatDuration(spanMinutes) : '',
  };
}

export interface ResolvedDayActuals {
  plannedCall: string;
  plannedWrap: string;
  plannedLunchMin?: number;
  actualCall?: string;
  actualWrap?: string;
  lunch: ResolvedMeal | null;
  spanMinutes: number | null;
  spanLabel: string;
}

export function resolveDailyReportDay(report: DailyReport): ResolvedDayActuals {
  const day = report.actuals?.day;
  const actualCall = day?.call?.trim() || undefined;
  const actualWrap = day?.wrap?.trim() || undefined;
  const lunch = day?.lunch ? resolveMealValue(day.lunch, report.baseline.plannedLunchMin) : null;
  const spanMinutes = clockSpanMinutes(actualCall, actualWrap);
  return {
    plannedCall: report.baseline.generalCall,
    plannedWrap: report.baseline.plannedWrap,
    plannedLunchMin: report.baseline.plannedLunchMin,
    actualCall,
    actualWrap,
    lunch,
    spanMinutes,
    spanLabel: spanMinutes != null ? formatDuration(spanMinutes) : '',
  };
}

/** Normalize one actuals value for a field. `undefined` = invalid (ignore the
 *  write); `null` = clear; otherwise the sparse value to store. */
export function normalizeDailyReportFieldValue(
  field: DailyReportActualField,
  value: unknown,
): string | DailyReportMealActual | null | undefined {
  if (value == null) return null;
  if (field === 'lunch') {
    if (typeof value !== 'object') return undefined;
    const v = value as Partial<DailyReportMealActual>;
    const note = typeof v.note === 'string' && v.note.trim() ? v.note.trim() : undefined;
    if (v.kind === 'missed' || v.kind === 'asPlanned') {
      return note ? { kind: v.kind, note } : { kind: v.kind };
    }
    if (v.kind === 'minutes') {
      const n = Number(v.minutes);
      if (!Number.isFinite(n) || n < 0) return undefined;
      const minutes = Math.round(n);
      return note ? { kind: 'minutes', minutes, note } : { kind: 'minutes', minutes };
    }
    return undefined;
  }
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (field === 'call' || field === 'wrap') {
    return normalizeClockInput(trimmed) || undefined;
  }
  return trimmed;
}

function setActualField(obj: DailyReportActualFields | undefined, field: DailyReportActualField, value: string | DailyReportMealActual | null): DailyReportActualFields | undefined {
  const next: DailyReportActualFields = { ...(obj || {}) };
  if (value == null) delete next[field];
  else (next as Record<string, unknown>)[field] = value;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Sparse immutable actuals write. Returns the SAME actuals object when the
 *  write is invalid or a no-op, so the reducer never creates an empty undo. */
export function applyDailyReportActual(
  actuals: DailyReportActuals | undefined,
  scope: DailyReportActualScope,
  targetId: string | undefined,
  field: DailyReportActualField,
  rawValue: unknown,
): { actuals: DailyReportActuals; changed: boolean } {
  const current = actuals || {};
  const value = normalizeDailyReportFieldValue(field, rawValue);
  if (value === undefined) return { actuals: current, changed: false };

  let next: DailyReportActuals;
  if (scope === 'day') {
    const day = setActualField(current.day, field, value);
    next = { ...current };
    if (day) next.day = day; else delete next.day;
  } else {
    const id = (targetId || '').trim();
    if (!id) return { actuals: current, changed: false };
    const collectionKey = scope === 'department' ? 'departments' : 'assignments';
    const map = { ...(current[collectionKey] || {}) };
    const entry = setActualField(map[id], field, value);
    if (entry) map[id] = entry; else delete map[id];
    next = { ...current };
    if (Object.keys(map).length > 0) next[collectionKey] = map; else delete next[collectionKey];
  }
  return { actuals: next, changed: JSON.stringify(next) !== JSON.stringify(current) };
}

export function formatDailyReportCapturedAt(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatDailyReportMealSummary(meal: ResolvedMeal | null): string {
  return meal ? meal.label : '';
}

export function dailyReportSourceLabel(report: DailyReport): string {
  const parts = [report.baseline.dayLabel, report.baseline.date].filter(Boolean);
  const versions = [report.source.scheduleVersionName || report.source.scheduleVersionId, report.source.calendarVersionName || report.source.calendarVersionId]
    .filter(Boolean);
  return `${parts.join(' · ')}${versions.length ? ` · ${versions.join(' / ')}` : ''}`;
}
