/** Day and schedule-version comparisons for Violet (RM-502). Pure, read-only,
 * stable-key comparisons with explicit basis and unmatched rows disclosed. */
import type { Project, ScheduleVersion } from '../../types';
import type { DayView } from '../dayViewModel';
import { snapshotSchedule, dayHeading, type ScheduleSnapshot } from './project';
import { dayTiming, dayLocationNames, earliestClock, crewCallRows } from './calls';
import { formatDuration } from '../timeUtils';

export function resolveScheduleVersion(project: Project, raw: string): { ok: true; version: ScheduleVersion } | { ok: false; message: string; details?: string[] } {
  const versions = project.versions || [];
  const text = String(raw || '').trim().replace(/^["“]|["”]$/g, '').toLowerCase();
  if (!text) return { ok: false, message: 'Name a schedule version.' };
  const exact = versions.filter(version => version.name.toLowerCase() === text || version.id.toLowerCase() === text);
  const pool = exact.length ? exact : versions.filter(version => version.name.toLowerCase().includes(text));
  if (pool.length === 1) return { ok: true, version: pool[0] };
  const details = [`Available: ${versions.map(version => version.name).join('; ') || 'none'}`];
  if (pool.length > 1) return { ok: false, message: `More than one schedule version matches “${raw.trim()}”.`, details };
  return { ok: false, message: `No schedule version matches “${raw.trim()}”.`, details };
}

export interface DayComparisonRow {
  metric: string;
  a: string;
  b: string;
  change: string;
}

function signed(n: number): string {
  return n === 0 ? '0' : `${n > 0 ? '+' : ''}${n}`;
}

function timingLabel(project: Project, day: DayView): { timing: ReturnType<typeof dayTiming> } {
  return { timing: dayTiming(project, day) };
}

export function compareDaysData(project: Project, a: DayView, b: DayView): DayComparisonRow[] {
  const ta = timingLabel(project, a).timing;
  const tb = timingLabel(project, b).timing;
  const callA = ta.call || 'Missing';
  const callB = tb.call || 'Missing';
  const wrapA = ta.wrap || 'Missing';
  const wrapB = tb.wrap || 'Missing';
  const durA = ta.scheduledMinutes;
  const durB = tb.scheduledMinutes;
  const durationChange = durA != null && durB != null
    ? `${signed(durB - durA)} min${durB !== durA ? ` (${formatDuration(Math.abs(durB - durA))})` : ''}`
    : 'Unknown';
  const scenesA = a.scenes.filter(entry => !!entry.scene).length;
  const scenesB = b.scenes.filter(entry => !!entry.scene).length;
  const castA = a.cast.length;
  const castB = b.cast.length;
  const crewA = crewCallRows(project, a).filter(row => !row.noCall).length;
  const crewB = crewCallRows(project, b).filter(row => !row.noCall).length;
  const warningsA = a.violations?.length || 0;
  const warningsB = b.violations?.length || 0;
  const locA = dayLocationNames(a);
  const locB = dayLocationNames(b);
  const actualA = ta.actual ? `${ta.actual.call || 'Missing'}–${ta.actual.wrap || 'Missing'} (${ta.actual.spanLabel || 'unknown'})` : 'Not captured';
  const actualB = tb.actual ? `${tb.actual.call || 'Missing'}–${tb.actual.wrap || 'Missing'} (${tb.actual.spanLabel || 'unknown'})` : 'Not captured';
  const firstCallA = earliestClock([a.firstCall, ...crewCallRows(project, a).filter(row => !row.noCall).map(row => row.resolvedCall)]) || 'Missing';
  const firstCallB = earliestClock([b.firstCall, ...crewCallRows(project, b).filter(row => !row.noCall).map(row => row.resolvedCall)]) || 'Missing';
  return [
    { metric: 'Date', a: dayHeading(a), b: dayHeading(b), change: '—' },
    { metric: 'Day call', a: callA, b: callB, change: callA === callB ? 'Same' : `${callA} → ${callB}` },
    { metric: 'First call', a: firstCallA, b: firstCallB, change: firstCallA === firstCallB ? 'Same' : `${firstCallA} → ${firstCallB}` },
    { metric: 'Scheduled wrap', a: wrapA, b: wrapB, change: wrapA === wrapB ? 'Same' : `${wrapA} → ${wrapB}` },
    { metric: 'Scheduled span', a: durA != null ? formatDuration(durA) : 'Missing', b: durB != null ? formatDuration(durB) : 'Missing', change: durationChange },
    { metric: 'Scenes', a: String(scenesA), b: String(scenesB), change: signed(scenesB - scenesA) },
    { metric: 'Cast', a: String(castA), b: String(castB), change: signed(castB - castA) },
    { metric: 'Crew (called)', a: String(crewA), b: String(crewB), change: signed(crewB - crewA) },
    { metric: 'Rule conflicts', a: String(warningsA), b: String(warningsB), change: signed(warningsB - warningsA) },
    { metric: 'Locations', a: locA.length ? locA.join(', ') : 'Missing', b: locB.length ? locB.join(', ') : 'Missing', change: locA.join('|') === locB.join('|') ? 'Same' : 'Changed' },
    { metric: 'Captured actual', a: actualA, b: actualB, change: actualA === actualB ? 'Same' : 'Changed' },
  ];
}

export interface ScheduleCompareRow {
  dateKey: string;
  dayLabel: string;
  state: 'same' | 'changed' | 'only-a' | 'only-b';
  aScenes: number | null;
  bScenes: number | null;
  aCall: string;
  bCall: string;
  change: string;
}

export interface ScheduleVersionComparison {
  a: { id: string; name: string };
  b: { id: string; name: string };
  calendarName: string;
  rows: ScheduleCompareRow[];
  sameDays: number;
  changedDays: number;
  onlyA: number;
  onlyB: number;
  note: string;
}

function daySignature(day: DayView): string {
  return JSON.stringify({
    call: day.callTime,
    wrap: day.wrap,
    // Order matters: swapping scenes changes their computed call times.
    scenes: day.scenes.map(entry => ({
      rowId: entry.row.id,
      order: entry.row.order,
      sceneId: entry.scene?.id || null,
      call: entry.callTime,
      duration: entry.row.estimatedDuration ?? null,
    })),
    breaks: day.breaks.map(entry => ({ label: entry.label, time: entry.time, duration: entry.duration })),
    notes: day.notes.map(entry => ({ text: entry.text, time: entry.time })),
    meta: day.meta,
    warnings: (day.violations || []).map(v => v.message || v.ruleType || '').sort(),
  });
}

function sceneOrderLabel(day: DayView): string {
  return day.scenes
    .filter(entry => !!entry.scene)
    .map(entry => String(entry.scene!.sceneNumber ?? entry.scene!.id))
    .join(' → ');
}

export function compareScheduleVersions(project: Project, rawA: string, rawB: string): ScheduleVersionComparison | { ok: false; message: string; details?: string[] } {
  const a = resolveScheduleVersion(project, rawA);
  if ('message' in a) return a;
  const b = resolveScheduleVersion(project, rawB);
  if ('message' in b) return b;
  if (a.version.id === b.version.id) return { ok: false, message: 'Choose two different schedule versions to compare.' };
  const snapA = snapshotSchedule(project, { versionId: a.version.id });
  const snapB = snapshotSchedule(project, { versionId: b.version.id });
  const byDateA = new Map(snapA.days.map(day => [day.date, day]));
  const byDateB = new Map(snapB.days.map(day => [day.date, day]));
  const dates = [...new Set([...byDateA.keys(), ...byDateB.keys()])].sort();
  const rows: ScheduleCompareRow[] = [];
  let sameDays = 0;
  let changedDays = 0;
  let onlyA = 0;
  let onlyB = 0;
  for (const dateKey of dates) {
    const dayA = byDateA.get(dateKey);
    const dayB = byDateB.get(dateKey);
    const aScenes = dayA ? dayA.scenes.filter(entry => !!entry.scene).length : null;
    const bScenes = dayB ? dayB.scenes.filter(entry => !!entry.scene).length : null;
    const aCall = dayA?.callTime || '';
    const bCall = dayB?.callTime || '';
    const header = (dayA || dayB)!;
    if (dayA && dayB) {
      if (daySignature(dayA) === daySignature(dayB)) {
        sameDays += 1;
        rows.push({ dateKey, dayLabel: dayHeading(header), state: 'same', aScenes, bScenes, aCall, bCall, change: 'Same' });
      } else {
        changedDays += 1;
        const changes: string[] = [];
        if (aCall !== bCall) changes.push(`Call ${aCall || 'Missing'} → ${bCall || 'Missing'}`);
        if (dayA.wrap !== dayB.wrap) changes.push(`Wrap ${dayA.wrap || 'Missing'} → ${dayB.wrap || 'Missing'}`);
        if (aScenes !== bScenes) changes.push(`Scenes ${aScenes} → ${bScenes}`);
        else if (sceneOrderLabel(dayA) !== sceneOrderLabel(dayB)) changes.push(`Scene order ${sceneOrderLabel(dayA) || '—'} → ${sceneOrderLabel(dayB) || '—'}`);
        const warningsA = dayA.violations?.length || 0;
        const warningsB = dayB.violations?.length || 0;
        if (warningsA !== warningsB) changes.push(`Conflicts ${warningsA} → ${warningsB}`);
        else if (changes.length === 0) {
          const metaA = JSON.stringify(dayA.meta);
          const metaB = JSON.stringify(dayB.meta);
          if (metaA !== metaB) changes.push('Day details changed');
          else changes.push('Scenes/timings changed');
        }
        rows.push({ dateKey, dayLabel: dayHeading(header), state: 'changed', aScenes, bScenes, aCall, bCall, change: changes.join('; ') || 'Changed' });
      }
    } else if (dayA) {
      onlyA += 1;
      rows.push({ dateKey, dayLabel: dayHeading(dayA), state: 'only-a', aScenes, bScenes: null, aCall, bCall: '', change: 'Only in first version' });
    } else if (dayB) {
      onlyB += 1;
      rows.push({ dateKey, dayLabel: dayHeading(dayB), state: 'only-b', aScenes: null, bScenes, aCall: '', bCall, change: 'Only in second version' });
    }
  }
  return {
    a: { id: a.version.id, name: a.version.name },
    b: { id: b.version.id, name: b.version.name },
    calendarName: snapA.calendarVersionName,
    rows,
    sameDays,
    changedDays,
    onlyA,
    onlyB,
    note: `Compared by calendar date on the same calendar (${snapA.calendarVersionName}); ${sameDays} unchanged, ${changedDays} changed, ${onlyA} only in first, ${onlyB} only in second.`,
  };
}
