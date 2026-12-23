import type {
  CalendarVersion, DailyReport, DailyReportActualFields, DailyReportActuals,
  DailyReportBaseline, DailyReportBaselineCrew, DailyReportBaselineElement,
  DailyReportBreakDetails, DailyReportExtraBreak, DailyReportMealActual,
  DailyReportSource, Project, ScheduleVersion,
} from '../types';
import type { DayView } from './dayViewModel';
import { roleLabelOf } from './dayCrew';
import { productionDayId } from './dailyReportIdentity';
import { productionDayIdOfMeta } from './dayMeta';
import { projectDailyReportResources } from './dailyReportResources';
import { formatDuration, normalizeTime } from './timeUtils';

export { hasDailyReportBreakDetails } from '../types';

/**
 * RM-361 Daily Production Report — Wave 0 pure model.
 *
 * One baseline snapshot (captured by an explicit Start confirmation) and one
 * sparse draft actuals model. Nothing in the live schedule is mutated by a
 * report, and legacy `DayMeta.overtime` stays a separate compatibility store
 * for now. Lookups are deliberately narrow: Wave 1 replaces the governing-row
 * lookup with a stable production-day identity across swaps/deletions.
 */

export type DailyReportActualScope = 'day' | 'department' | 'assignment' | 'cast';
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
  const resources = projectDailyReportResources(day, project);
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
    resources,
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

/** True when two captured report sources point at the same plan-day identity
 *  (schedule + calendar version, governing row/day identity, date, label,
 *  section, and durable production-day id when both carry one). */
export function sameDailyReportSource(saved: DailyReport['source'], live: DailyReport['source']): boolean {
  return saved.scheduleVersionId === live.scheduleVersionId
    && saved.calendarVersionId === live.calendarVersionId
    && saved.governingRowId === live.governingRowId
    && saved.sectionIndex === live.sectionIndex
    && saved.date === live.date
    && saved.dayLabel === live.dayLabel
    && (!saved.productionDayId || !live.productionDayId || saved.productionDayId === live.productionDayId);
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

/** An intact plan with no lunch is different from a lunch with an unknown
 * duration. Only an explicit "As planned" uses this zero; a blank stays unknown. */
export function plannedMealMinutes(baseline: DailyReportBaseline) {
  if (baseline.plannedLunchMin !== undefined) return baseline.plannedLunchMin;
  if (Array.isArray(baseline.breaks) && !baseline.plannedLunchLabel && !baseline.plannedLunchTime &&
      !baseline.breaks.some(entry => entry.isLunch)) return 0;
  return undefined;
}

export function resolveMealValue(meal: DailyReportMealActual, plannedMinutes?: number): ResolvedMeal {
  if (meal.kind === 'cwd') return { meal, minutes: 0, missed: false, label: 'CWD' };
  if (meal.kind === 'asPlanned') {
    const minutes = plannedMinutes != null ? plannedMinutes : null;
    return {
      meal,
      minutes,
      missed: false,
      label: plannedMinutes === 0 ? 'No break' : plannedMinutes != null ? `As planned (${formatDuration(plannedMinutes)})` : 'As planned',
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
    label: raw === 0 ? 'No break' : raw != null ? formatDuration(raw) : 'Break',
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
    lunch = { ...resolveMealValue(assignment.lunch, plannedMealMinutes(report.baseline)), source: 'assignment' };
  } else if (dept?.lunch) {
    lunch = { ...resolveMealValue(dept.lunch, plannedMealMinutes(report.baseline)), source: 'department' };
  } else if (day?.lunch) {
    lunch = { ...resolveMealValue(day.lunch, plannedMealMinutes(report.baseline)), source: 'day' };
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
  const lunch = day?.lunch ? resolveMealValue(day.lunch, plannedMealMinutes(report.baseline)) : null;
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

const MAX_BREAK_LABEL = 120;
const MAX_BREAK_TEXT = 500;
const MAX_BREAK_ID = 64;
const MAX_EXTRA_BREAKS = 20;
const MAX_BREAK_MINUTES = 1440;

type OptionalResult<T> = { ok: true; value?: T } | { ok: false };

function trimmedBoundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function normalizeOptionalText(value: unknown, max: number): OptionalResult<string> {
  if (value == null) return { ok: true };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true };
  return { ok: true, value: trimmed.slice(0, max) };
}

function normalizeOptionalClock(value: unknown): OptionalResult<string> {
  if (value == null) return { ok: true };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true };
  const normalized = normalizeClockInput(trimmed);
  return normalized ? { ok: true, value: normalized } : { ok: false };
}

function normalizeOptionalMinutes(value: unknown): OptionalResult<number> {
  if (value == null) return { ok: true };
  if (typeof value === 'string' && !value.trim()) return { ok: true };
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_BREAK_MINUTES) {
    return { ok: false };
  }
  return { ok: true, value: value === 0 ? 0 : value };
}

function normalizeOptionalBoolean(value: unknown): OptionalResult<boolean> {
  if (value == null) return { ok: true };
  if (typeof value === 'string' && !value.trim()) return { ok: true };
  if (typeof value !== 'boolean') return { ok: false };
  return { ok: true, value: value ? true : undefined };
}

function normalizeAdditionalBreaks(value: unknown): OptionalResult<DailyReportExtraBreak[]> {
  if (value == null) return { ok: true };
  if (!Array.isArray(value) || value.length > MAX_EXTRA_BREAKS) return { ok: false };
  const out: DailyReportExtraBreak[] = [];
  const seenIds = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
    const entry = raw as Partial<DailyReportExtraBreak>;
    if (typeof entry.id !== 'string') return { ok: false };
    const id = entry.id.trim();
    if (!id || id.length > MAX_BREAK_ID || seenIds.has(id)) return { ok: false };
    seenIds.add(id);
    const label = normalizeOptionalText(entry.label, MAX_BREAK_LABEL);
    if (!label.ok) return { ok: false };
    const minutes = normalizeOptionalMinutes(entry.minutes);
    if (!minutes.ok) return { ok: false };
    const start = normalizeOptionalClock(entry.start);
    if (!start.ok) return { ok: false };
    const end = normalizeOptionalClock(entry.end);
    if (!end.ok) return { ok: false };
    const note = normalizeOptionalText(entry.note, MAX_BREAK_TEXT);
    if (!note.ok) return { ok: false };
    const normalized: DailyReportExtraBreak = { id };
    if (label.value !== undefined) normalized.label = label.value;
    if (minutes.value !== undefined) normalized.minutes = minutes.value;
    if (start.value !== undefined) normalized.start = start.value;
    if (end.value !== undefined) normalized.end = end.value;
    if (note.value !== undefined) normalized.note = note.value;
    // Drop an entry that carries only an id and no factual detail.
    if (Object.keys(normalized).length === 1) continue;
    out.push(normalized);
  }
  return { ok: true, value: out.length ? out : undefined };
}

function normalizeBreakDetails(v: Partial<DailyReportMealActual>): { ok: true; value: DailyReportBreakDetails } | { ok: false } {
  const start = normalizeOptionalClock(v.start);
  if (!start.ok) return { ok: false };
  const end = normalizeOptionalClock(v.end);
  if (!end.ok) return { ok: false };
  const interrupted = normalizeOptionalBoolean(v.interrupted);
  if (!interrupted.ok) return { ok: false };
  const interruptionMinutes = normalizeOptionalMinutes(v.interruptionMinutes);
  if (!interruptionMinutes.ok) return { ok: false };
  const additionalBreaks = normalizeAdditionalBreaks(v.additionalBreaks);
  if (!additionalBreaks.ok) return { ok: false };
  const reason = normalizeOptionalText(v.reason, MAX_BREAK_TEXT);
  if (!reason.ok) return { ok: false };

  const value: DailyReportBreakDetails = {};
  if (start.value !== undefined) value.start = start.value;
  if (end.value !== undefined) value.end = end.value;
  if (interrupted.value === true) value.interrupted = true;
  if (interruptionMinutes.value !== undefined) value.interruptionMinutes = interruptionMinutes.value;
  if (additionalBreaks.value !== undefined) value.additionalBreaks = additionalBreaks.value;
  if (reason.value !== undefined) value.reason = reason.value;
  return { ok: true, value };
}

/** Normalize one actuals value for a field. `undefined` = invalid (ignore the
 *  write); `null` = clear; otherwise the sparse value to store. Meal details
 *  are factual only; no pay/OT/worked-hour treatment is inferred. */
const DAILY_REPORT_ACTUAL_FIELDS: readonly DailyReportActualField[] = ['call', 'wrap', 'lunch', 'note'];

export function normalizeDailyReportFieldValue(
  field: DailyReportActualField,
  value: unknown,
): string | DailyReportMealActual | null | undefined {
  if (!DAILY_REPORT_ACTUAL_FIELDS.includes(field)) return undefined;
  if (value == null) return null;
  if (field === 'lunch') {
    if (typeof value !== 'object' || Array.isArray(value)) return undefined;
    const v = value as Partial<DailyReportMealActual>;
    const note = trimmedBoundedText(v.note, MAX_BREAK_TEXT);
    let base: DailyReportMealActual;
    if (v.kind === 'missed' || v.kind === 'asPlanned' || v.kind === 'cwd') {
      base = { kind: v.kind };
    } else if (v.kind === 'minutes') {
      const n = Number(v.minutes);
      if (!Number.isFinite(n) || n < 0) return undefined;
      const rounded = Math.round(n);
      base = { kind: 'minutes', minutes: rounded === 0 ? 0 : rounded };
    } else {
      return undefined;
    }
    const details = normalizeBreakDetails(v);
    if (!details.ok) return undefined;
    if (note !== undefined) base.note = note;
    return { ...base, ...details.value };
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
  if (scope !== 'day' && scope !== 'department' && scope !== 'assignment' && scope !== 'cast') {
    return { actuals: current, changed: false };
  }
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
    const collectionKey = scope === 'department' ? 'departments' : scope === 'cast' ? 'cast' : 'assignments';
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
