import { useMemo } from 'react';
import { useProject } from '../store';
import { useDaybreakSections } from './useDaybreakSections';
import { buildDayViews, type DayView } from './dayViewModel';

/**
 * React-facing day view barrel (D7). The pure read model lives in
 * `dayViewModel.ts`; this module owns the memoized hook and re-exports the
 * public surface so existing imports keep working.
 */

/** Memoized React consumer of {@link buildDayViews}: the Day Manager page, its
 *  pop-out and the Copy-from-day modal all read from here. */
export function useDayViews(): { days: DayView[]; byIndex: Map<number, DayView> } {
  const { state } = useProject();
  const project = state.present;
  const { sections, productionSections, sectionDateMap, computedRows, sectionSums } = useDaybreakSections();
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  const nonShootDates = activeCalendarVersion?.nonShootDates;

  const days = useMemo(
    () => buildDayViews({ project, sections, productionSections, sectionDateMap, computedRows, sectionSums, calendarVersion: activeCalendarVersion }),
    [productionSections, sections, sectionDateMap, computedRows, sectionSums, nonShootDates, project, activeCalendarVersion],
  );

  const byIndex = useMemo(() => new Map(days.map(d => [d.sectionIndex, d])), [days]);
  return { days, byIndex };
}

export * from './dayViewModel';
