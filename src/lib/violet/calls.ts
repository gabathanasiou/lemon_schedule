/** Canonical day/call explanations for Violet (RM-500). Read-only; uses
 * DayView, callTimes, dayCrew, dayMeta and daily report actuals — no raw
 * daybreakMeta reads and no writes. */
import type { DailyReport, Project } from '../../types';
import type { DayView } from '../dayViewModel';
import { computeElementCallChain, getCallTimeSettings } from '../callTimes';
import { dayCallContext } from '../dayCrew';
import { resolveDailyReportDay } from '../dailyReport';
import { latestConfirmedReport } from '../dailyReportRevisions';
import { loadCategoryElements, elementMatchId } from '../elements';
import { formatDuration } from '../timeUtils';
import { dateFromKey, formatDateKey } from './dates';
import type { ScheduleSnapshot } from './project';
import type { ElementReference } from './references';

export function clockMinutes(time: string | undefined | null): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function earliestClock(times: (string | undefined | null)[]): string | undefined {
  let best: string | undefined;
  let bestMinutes = Infinity;
  for (const time of times) {
    const minutes = clockMinutes(time);
    if (minutes == null) continue;
    if (minutes < bestMinutes) {
      bestMinutes = minutes;
      best = time!.trim();
    }
  }
  return best;
}

/** Same-day clock comparison: 02:30 is earlier than 07:00 and 19:00. */
export function isEarlierClock(candidate: string | undefined, reference: string | undefined): boolean {
  if (!candidate) return false;
  if (!reference) return true;
  const a = clockMinutes(candidate);
  const b = clockMinutes(reference);
  if (a == null) return false;
  if (b == null) return true;
  return a < b;
}

export interface CallStageView {
  key: string;
  label: string;
  time: string;
  source: 'override' | 'computed';
  expr?: string;
  dayOffset?: number;
  issue?: string;
}

export interface ElementCallExplanation {
  ok: true;
  day: DayView;
  ref: ElementReference;
  elementKey: string;
  elementName: string;
  anchor: string;
  stageKeys: string[];
  stages: CallStageView[];
  overrides: Record<string, string>;
  earliest?: string;
  added: boolean;
}

export type ElementCallResult = ElementCallExplanation | { ok: false; message: string };

export function explainElementCall(project: Project, day: DayView, ref: ElementReference): ElementCallResult {
  const entries = ref.category === 'cast' ? day.cast : (day.elements[ref.category] || []);
  const entry = entries.find(item =>
    item.key === ref.key
    || (ref.boardId && item.boardId === ref.boardId)
    || item.key.toLowerCase() === ref.key.toLowerCase()
    || item.name.toLowerCase() === ref.name.toLowerCase());
  if (!entry) {
    return { ok: false, message: `${ref.label} is not scheduled on this day.` };
  }
  const settings = getCallTimeSettings(project);
  const stageKeys = settings.categoryStages[ref.category] || [];
  const overrides = { ...(day.meta.elementCalls?.[ref.category]?.[entry.key] || {}) } as Record<string, string>;
  const anchor = entry.added || entry.firstScene === 0 ? day.callTime : (entry.firstCallTime || day.callTime);
  const context = dayCallContext(project, day.meta, day.callTime);
  const chain = computeElementCallChain(settings.stages, stageKeys, anchor, overrides, context);
  const stages: CallStageView[] = settings.stages
    .filter(stage => stageKeys.includes(stage.key))
    .map(stage => {
      const resolved = chain[stage.key];
      return {
        key: stage.key,
        label: stage.label,
        time: resolved?.time || '',
        source: resolved?.source || 'computed',
        ...(resolved?.expr ? { expr: resolved.expr } : {}),
        ...(resolved?.dayOffset ? { dayOffset: resolved.dayOffset } : {}),
        ...(resolved?.issue?.message ? { issue: resolved.issue.message } : {}),
      };
    });
  return {
    ok: true,
    day,
    ref,
    elementKey: entry.key,
    elementName: entry.name,
    anchor,
    stageKeys,
    stages,
    overrides,
    earliest: earliestClock(stages.map(stage => stage.time)),
    added: !!entry.added,
  };
}

export interface CrewCallRow {
  personId: string;
  name: string;
  roleKey: string;
  role: string;
  dept: string;
  slotId: string;
  callTime?: string;
  resolvedCall: string;
  noCall: boolean;
  note?: string;
  sourceLabel: string;
  issue?: string;
}

export function crewCallRows(project: Project, day: DayView): CrewCallRow[] {
  const roles = new Map((project.crewRoles || []).map(role => [role.key, role.label]));
  const context = dayCallContext(project, day.meta, day.callTime);
  const dayPrecalls = day.meta.departmentPrecalls || {};
  return day.crew.map(entry => {
    const deptPrecall = context.precalls[entry.dept] || '';
    const dayOverride = Object.prototype.hasOwnProperty.call(dayPrecalls, entry.dept);
    let sourceLabel = 'Day call';
    if (entry.noCall) sourceLabel = 'No call';
    else if (entry.callTime) sourceLabel = 'Slot override';
    else if (dayOverride) sourceLabel = 'Day department pre-call';
    else if (deptPrecall) sourceLabel = 'Template department pre-call';
    const issue = !entry.noCall && !entry.resolvedCall
      ? (context.resolved[entry.dept]?.issue?.message || 'Call could not be resolved (missing or invalid source).')
      : undefined;
    return {
      personId: entry.person.id,
      name: entry.person.name,
      roleKey: entry.role,
      role: roles.get(entry.role) || entry.role,
      dept: entry.dept,
      slotId: entry.slotId,
      ...(entry.callTime ? { callTime: entry.callTime } : {}),
      resolvedCall: entry.resolvedCall || '',
      noCall: !!entry.noCall,
      ...(entry.note ? { note: entry.note } : {}),
      sourceLabel,
      ...(issue ? { issue } : {}),
    };
  });
}

export interface PrecallRow {
  dept: string;
  expression: string;
  time: string;
  source: 'precall' | 'day';
  dayOffset?: number;
  dayOverride: boolean;
  issue?: string;
}

export function precallRows(project: Project, day: DayView): PrecallRow[] {
  const context = dayCallContext(project, day.meta, day.callTime);
  const dayPrecalls = day.meta.departmentPrecalls || {};
  return context.departments.map(dept => {
    const resolved = context.resolved[dept];
    const raw = context.precalls[dept] || '';
    return {
      dept,
      expression: raw,
      time: resolved?.time || '',
      source: resolved?.source || (raw ? 'precall' : 'day'),
      ...(resolved?.dayOffset ? { dayOffset: resolved.dayOffset } : {}),
      dayOverride: Object.prototype.hasOwnProperty.call(dayPrecalls, dept),
      ...(resolved?.issue?.message ? { issue: resolved.issue.message } : {}),
    };
  });
}

export interface OverrideRow {
  kind: 'Element call' | 'Crew call' | 'Department pre-call';
  target: string;
  expression: string;
}

export function overrideRows(project: Project, day: DayView): OverrideRow[] {
  const rows: OverrideRow[] = [];
  const dayPrecalls = day.meta.departmentPrecalls || {};
  for (const dept of Object.keys(dayPrecalls)) {
    const expr = String(dayPrecalls[dept] || '').trim();
    if (expr) rows.push({ kind: 'Department pre-call', target: dept, expression: expr });
  }
  const elementCalls = day.meta.elementCalls || {};
  for (const category of Object.keys(elementCalls)) {
    const entries = elementCalls[category] || {};
    const elements = loadCategoryElements(project, category);
    for (const key of Object.keys(entries)) {
      const element = elements.find(item => elementMatchId(item, category) === key || item.name === key || item.id === key);
      const target = element ? `${element.name || element.id} (${category})` : `${key} (${category})`;
      const stages = entries[key] || {};
      for (const stageKey of Object.keys(stages)) {
        const expr = String(stages[stageKey] || '').trim();
        if (expr) rows.push({ kind: 'Element call', target: `${target} · ${stageKey}`, expression: expr });
      }
    }
  }
  for (const entry of day.crew) {
    if (!entry.callTime) continue;
    rows.push({ kind: 'Crew call', target: `${entry.person.name} (${entry.role})`, expression: entry.callTime });
  }
  return rows;
}

export interface DayTiming {
  call: string;
  wrap: string;
  scheduledMinutes: number | null;
  scheduledLabel: string | null;
  actual?: {
    status: DailyReport['status'];
    revision: number;
    call?: string;
    wrap?: string;
    spanMinutes: number | null;
    spanLabel: string;
  };
}

function reportMatchesDay(report: DailyReport, day: DayView): boolean {
  const dayId = day.meta.productionDayId;
  if (dayId && report.source.productionDayId) return dayId === report.source.productionDayId;
  return report.source.date === day.date;
}

export function dayTiming(project: Project | null, day: DayView): DayTiming {
  const call = day.callTime || '';
  const wrap = day.wrap || '';
  // A wrap earlier than the call crosses midnight.
  let span: number | null = null;
  const a = clockMinutes(call);
  const b = clockMinutes(wrap);
  if (a != null && b != null) {
    let diff = b - a;
    if (diff < 0) diff += 1440;
    span = diff;
  }
  const candidates = (project?.dailyReports || []).filter(report => reportMatchesDay(report, day));
  const official = candidates
    .map(report => latestConfirmedReport(report) || report)
    .sort((x, y) => y.revision - x.revision || String(y.createdAt).localeCompare(String(x.createdAt)))[0];
  let actual: DayTiming['actual'];
  if (official) {
    const resolved = resolveDailyReportDay(official);
    actual = {
      status: official.status,
      revision: official.revision,
      ...(resolved.actualCall ? { call: resolved.actualCall } : {}),
      ...(resolved.actualWrap ? { wrap: resolved.actualWrap } : {}),
      spanMinutes: resolved.spanMinutes,
      spanLabel: resolved.spanLabel,
    };
  }
  return {
    call,
    wrap,
    scheduledMinutes: span,
    scheduledLabel: span != null ? formatDuration(span) : null,
    ...(actual ? { actual } : {}),
  };
}

export interface DaySpanRow {
  day: DayView;
  call: string;
  wrap: string;
  minutes: number | null;
  label: string | null;
}

export function longestDays(snapshot: ScheduleSnapshot): { rows: DaySpanRow[]; missing: number } {
  const rows = snapshot.days.map(day => {
    const timing = dayTiming(null, day);
    return { day, call: timing.call, wrap: timing.wrap, minutes: timing.scheduledMinutes, label: timing.scheduledLabel };
  });
  const missing = rows.filter(row => row.minutes == null).length;
  const sorted = rows.slice().sort((a, b) => {
    if (a.minutes == null && b.minutes == null) return a.day.chronoDay - b.day.chronoDay;
    if (a.minutes == null) return 1;
    if (b.minutes == null) return -1;
    return b.minutes - a.minutes || a.day.chronoDay - b.day.chronoDay;
  });
  return { rows: sorted, missing };
}

function dateDiffDays(from: string, to: string): number | null {
  const a = dateFromKey(from);
  const b = dateFromKey(to);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function turnaroundBetween(first: DayView, second: DayView): { ok: true; minutes: number; label: string; from: string; to: string } | { ok: false; message: string } {
  if (!first.wrap) return { ok: false, message: `${first.label || `Day ${first.chronoDay}`} has no scheduled wrap time.` };
  if (!second.callTime) return { ok: false, message: `${second.label || `Day ${second.chronoDay}`} has no call time.` };
  const days = dateDiffDays(first.date, second.date);
  if (days == null) return { ok: false, message: 'Both days need calendar dates to measure turnaround.' };
  if (days < 0) return { ok: false, message: 'Give the earlier day first.' };
  const wrap = clockMinutes(first.wrap);
  const firstCall = clockMinutes(first.callTime);
  const call = clockMinutes(second.callTime);
  if (wrap == null || call == null) return { ok: false, message: 'Wrap or call time is missing or invalid.' };
  // A wrap earlier than its day's call crossed midnight; put it on the
  // following calendar day before measuring elapsed time.
  const wrapAcrossMidnight = firstCall != null && wrap < firstCall;
  const wrapTimeline = wrapAcrossMidnight ? wrap + 1440 : wrap;
  const minutes = days * 1440 + call - wrapTimeline;
  if (minutes < 0) return { ok: false, message: 'The wrap and call times do not form a valid turnaround on the same timeline.' };
  return {
    ok: true,
    minutes,
    label: formatDuration(minutes),
    from: `${formatDateKey(first.date)} ${first.wrap}${wrapAcrossMidnight ? ' (next day)' : ''}`,
    to: `${formatDateKey(second.date)} ${second.callTime}`,
  };
}

export function dayLocationNames(day: DayView): string[] {
  const names: string[] = [];
  if (day.masterLocation?.name) names.push(day.masterLocation.name);
  for (const loc of day.keyLocations || []) if (loc.name && !names.includes(loc.name)) names.push(loc.name);
  for (const loc of day.sceneLocations || []) if (loc && !names.includes(loc)) names.push(loc);
  return names;
}

export function companyMoveBetween(first: DayView, second: DayView): { ok: true; move: boolean; from: string[]; to: string[] } | { ok: false; message: string } {
  const from = dayLocationNames(first);
  const to = dayLocationNames(second);
  if (!from.length) return { ok: false, message: `Location data is missing for ${first.label || `Day ${first.chronoDay}`}.` };
  if (!to.length) return { ok: false, message: `Location data is missing for ${second.label || `Day ${second.chronoDay}`}.` };
  const move = from.length !== to.length || from.some(name => !to.includes(name)) || to.some(name => !from.includes(name));
  return { ok: true, move, from, to };
}

export interface CrewWorkloadRow {
  personId: string;
  name: string;
  roles: string[];
  days: string[];
}

export function crewWorkload(project: Project, snapshot: ScheduleSnapshot): CrewWorkloadRow[] {
  const roles = new Map((project.crewRoles || []).map(role => [role.key, role.label]));
  const map = new Map<string, { name: string; roles: Set<string>; days: Set<string> }>();
  for (const day of snapshot.days) {
    for (const entry of day.crew) {
      if (entry.noCall) continue;
      const current = map.get(entry.person.id) || { name: entry.person.name, roles: new Set<string>(), days: new Set<string>() };
      current.roles.add(roles.get(entry.role) || entry.role);
      current.days.add(day.date);
      map.set(entry.person.id, current);
    }
  }
  return [...map.entries()]
    .map(([personId, value]) => ({
      personId,
      name: value.name,
      roles: [...value.roles],
      days: [...value.days].sort(),
    }))
    .sort((a, b) => b.days.length - a.days.length || a.name.localeCompare(b.name));
}

export function emptyShootDays(snapshot: ScheduleSnapshot): DayView[] {
  return snapshot.days.filter(day => day.scenes.filter(entry => !!entry.scene).length === 0);
}
