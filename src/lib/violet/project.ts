/** Read models and allow-listed navigation for Violet, all canonical. */
import type { Project } from '../../types';
import type { AppPlace } from '../appNav';
import { computeRowData, buildNonShootSet, type ComputedRow, type SectionInfo, type SectionSums } from '../daybreakUtils';
import { buildDayViews, type DayView } from '../dayViewModel';
import { sectionCallTime } from '../dayMeta';
import { formatDateKey } from './dates';

export interface ScheduleSnapshot {
  versionId: string | null;
  versionName: string;
  calendarVersionId: string;
  calendarVersionName: string;
  rows: Project['versions'][number]['rows'];
  sections: SectionInfo[];
  productionSections: SectionInfo[];
  sectionDateMap: Map<number, string>;
  days: DayView[];
  computedRows: ComputedRow[];
  sectionSums: Map<number, SectionSums>;
}

export interface ScheduleSnapshotOptions {
  versionId?: string;
  calendarVersionId?: string;
}

/** Pure equivalent of useDaybreakSections + buildDayViews for one request. */
export function snapshotSchedule(project: Project, options: ScheduleSnapshotOptions = {}): ScheduleSnapshot {
  const version = (options.versionId ? project.versions.find(v => v.id === options.versionId) : undefined)
    || project.versions.find(v => v.id === project.activeVersionId)
    || project.versions[0];
  const calendar = (options.calendarVersionId ? project.calendarVersions.find(v => v.id === options.calendarVersionId) : undefined)
    || project.calendarVersions.find(v => v.id === project.activeCalendarVersionId)
    || project.calendarVersions[0];
  const containerRows = (version?.rows || [])
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => (Number(a.containerId || 0) - Number(b.containerId || 0)) || a.order - b.order);
  const nonShootSet = buildNonShootSet(calendar?.nonShootDates);
  const startDate = calendar?.productionStart || new Date().toISOString().slice(0, 10);
  const firstDaybreak = containerRows.find(r => r.type === 'DAYBREAK');
  const callTimeBase = firstDaybreak?.daybreakCallTime || '08:00';
  const { computedRows, sections, sectionDateMap, sectionSums } = computeRowData(
    containerRows, project.scenes || [], startDate, nonShootSet, callTimeBase,
  );
  const firstPinned = sections[0]?.isPinned ?? false;
  const productionSections = firstPinned ? sections.filter((_, i) => !(i === 0 && sections[i].isPinned)) : sections;
  const days = version
    ? buildDayViews({ project, sections, productionSections, sectionDateMap, computedRows, sectionSums, calendarVersion: calendar })
    : [];
  return {
    versionId: version?.id ?? null,
    versionName: version?.name ?? 'Schedule',
    calendarVersionId: calendar?.id ?? '',
    calendarVersionName: calendar?.name ?? 'Calendar',
    rows: version?.rows || [],
    sections,
    productionSections,
    sectionDateMap,
    days,
    computedRows,
    sectionSums,
  };
}

export function displayTime(time: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!m) return time || 'not set';
  const h = Number(m[1]), min = Number(m[2]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(min).padStart(2, '0')} ${suffix}`;
}

export function dayHeading(day: Pick<DayView, 'chronoDay' | 'date' | 'label'>): string {
  const label = day.label?.trim();
  const dayLabel = label && !/^Day\s*\d+$/i.test(label) ? label : `Day ${day.chronoDay}`;
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(day.date) ? formatDateKey(day.date) : day.date;
  return `${dayLabel} · ${dateLabel}`;
}

export function findDay(snapshot: ScheduleSnapshot, date: string): DayView | undefined {
  return snapshot.days.find(d => d.date === date);
}

export function nonShootOn(project: Project, date: string): { label: string } | null {
  const calendar = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const entry = (calendar?.nonShootDates || []).find(n => n.date === date);
  if (!entry) return null;
  const def = (project.dayTypes || []).find(t => t.key === entry.status);
  const label = def?.label || entry.status || (Object.keys(entry.lists || {}).length > 0 ? 'non-shoot event' : 'non-shoot');
  return { label };
}

/** Resolve the governing DAYBREAK row for a DayView (pinned for Day 1). */
export function governingDaybreak(snapshot: ScheduleSnapshot, sectionIndex: number) {
  return snapshot.sections[sectionIndex - 1]?.daybreakRow;
}

export function dayCallFor(snapshot: ScheduleSnapshot, sectionIndex: number): string {
  return sectionCallTime(snapshot.sections, sectionIndex);
}

const NAV_TARGETS: { names: string[]; place: AppPlace }[] = [
  { names: ['day manager', 'days'], place: { tab: 'production', sub: 'days', mode: 'manager' } },
  { names: ['call sheet'], place: { tab: 'production', sub: 'days', mode: 'callsheet' } },
  { names: ['daily report', 'daily production report'], place: { tab: 'production', sub: 'days', mode: 'report' } },
  { names: ['crew', 'crew manager'], place: { tab: 'production', sub: 'crew', mode: 'manager' } },
  { names: ['locations', 'locations manager'], place: { tab: 'production', sub: 'locations', mode: 'manager' } },
  { names: ['budget', 'budget sheet'], place: { tab: 'budget', sub: 'budget' } },
  { names: ['cost report'], place: { tab: 'budget', sub: 'cost' } },
  { names: ['expenses'], place: { tab: 'budget', sub: 'expenses' } },
  { names: ['budget settings', 'budget library', 'library'], place: { tab: 'budget', sub: 'library' } },
  { names: ['schedule', 'stripboard'], place: { tab: 'schedule' } },
  { names: ['calendar'], place: { tab: 'calendar', sub: 'calendar' } },
  { names: ['breakdown'], place: { tab: 'breakdown' } },
  { names: ['script'], place: { tab: 'breakdown', sub: 'script' } },
  { names: ['element manager', 'elements'], place: { tab: 'breakdown', sub: 'elements' } },
  { names: ['reports', 'day out of days', 'doods'], place: { tab: 'reports', sub: 'doods' } },
  { names: ['element breakdown'], place: { tab: 'reports', sub: 'elementBreakdown' } },
  { names: ['rules', 'conflicts'], place: { tab: 'rules' } },
  { names: ['design', 'designer', 'report designer', 'reports designer'], place: { tab: 'design', sub: 'designer' } },
  { names: ['ribbon designer', 'ribbons'], place: { tab: 'design', sub: 'ribbons' } },
  { names: ['schema', 'sheet', 'breakdown sheet'], place: { tab: 'breakdown', sub: 'sheet' } },
  { names: ['colors', 'colours'], place: { tab: 'design', sub: 'colors' } },
  { names: ['day types', 'daytypes'], place: { tab: 'calendar', sub: 'dayTypes' } },
];

/** Fixed allow-list of destinations; never construct places from user text. */
export function resolvePlace(target: string): AppPlace | null {
  const normalized = target.trim().toLowerCase().replace(/^(?:the|my|our)\s+/, '').replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  for (const item of NAV_TARGETS) {
    if (item.names.includes(normalized)) return item.place;
  }
  return null;
}
