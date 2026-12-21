import type { CalendarVersion, Project, ScheduleVersion } from '../types';
import { buildNonShootSet, computeRowData, type ComputedRow, type SectionInfo, type SectionSums } from './daybreakUtils';
import { buildDayViews, type DayView } from './dayViewModel';

/**
 * Pure live-day context for the agent/debug bridge (reads AND task-shaped
 * writes such as Daily Report Start / Regenerate).
 *
 * Mirrors `useDaybreakSections` + `useDayViews`: container rows → computeRowData
 * → buildDayViews, so the bridge and the Day Manager read the same days.
 */
export interface LiveDayContext {
  project: Project;
  version: ScheduleVersion;
  calendarVersion?: CalendarVersion;
  days: DayView[];
  sections: SectionInfo[];
  productionSections: SectionInfo[];
  computedRows: ComputedRow[];
  sectionSums: Map<number, SectionSums>;
}

export function computeLiveDayViews(project: Project, versionId?: string | null): LiveDayContext | null {
  const version = project.versions.find((v) => v.id === (versionId || project.activeVersionId)) || project.versions[0];
  if (!version) return null;
  const calendarVersion = project.calendarVersions.find((v) => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const containerRows = version.rows
    .filter((r) => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => {
      if ((a.containerId || 0) !== (b.containerId || 0)) return (a.containerId || 0) - (b.containerId || 0);
      return a.order - b.order;
    });
  const nonShootSet = buildNonShootSet(calendarVersion?.nonShootDates);
  const startDate = calendarVersion?.productionStart || new Date().toISOString().slice(0, 10);
  const callTimeBase = containerRows.find((r) => r.type === 'DAYBREAK')?.daybreakCallTime || '08:00';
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
  const days = buildDayViews({
    project,
    sections,
    productionSections,
    sectionDateMap,
    computedRows,
    sectionSums,
    calendarVersion,
  });
  return { project, version, calendarVersion, days, sections, productionSections, computedRows, sectionSums };
}
