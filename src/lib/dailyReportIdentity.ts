import type { DailyReport, Project, ScheduleRow } from '../types';
import type { DayView } from './dayViewModel';
import {
  getDayMeta,
  productionDayIdOfMeta,
  withProductionDayId,
  withoutProductionDayId,
} from './dayMeta';

/**
 * RM-361 Daily Production Report — durable live production-day identity.
 *
 * The identity is an optional `DayMeta.productionDayId` on the governing
 * DAYBREAK row (pinned for Day 1), anchored lazily on Start with the
 * actor-generated report id. Because it lives in `daybreakMeta`, the existing
 * calendar day rotations (insert/swap exchanges `daybreakMeta` with the day
 * content, pinned included), date changes, and undo/redo all carry it
 * unchanged. All helpers here are pure and never mutate their inputs.
 */

/** The live production-day identity for a resolved day, if Start has anchored it. */
export function productionDayId(day: DayView): string | undefined {
  return productionDayIdOfMeta(day?.meta)
    ?? productionDayIdOfMeta(getDayMeta(day?.daybreakRow));
}

/**
 * Anchors `report.source.productionDayId` onto the governing DAYBREAK row of
 * the report's captured live day (pinned row for Day 1). Returns the SAME
 * project when there is nothing to do (missing id/row or already attached).
 * Any duplicate of the same identity on another row of that version is
 * cleared so one live day owns the id.
 */
export function attachProductionDayId(project: Project, report: DailyReport): Project {
  const id = productionDayIdOfMeta(report?.source);
  if (!id) return project;
  const governingRowId = typeof report.source.governingRowId === 'string'
    ? report.source.governingRowId.trim()
    : '';
  if (!governingRowId) return project;

  const version = project.versions.find(v => v.id === report.source.scheduleVersionId)
    || project.versions.find(v => v.id === project.activeVersionId);
  if (!version) return project;
  const targetIndex = version.rows.findIndex(r => r.id === governingRowId && r.type === 'DAYBREAK');
  if (targetIndex < 0) return project;

  let changed = false;
  const rows = version.rows.map((row, index) => {
    if (index === targetIndex) {
      const meta = getDayMeta(row);
      if (productionDayIdOfMeta(meta) === id) return row;
      changed = true;
      return { ...row, daybreakMeta: withProductionDayId(meta, id) };
    }
    const meta = getDayMeta(row);
    if (productionDayIdOfMeta(meta) === id) {
      changed = true;
      const stripped = withoutProductionDayId(meta);
      if (stripped) return { ...row, daybreakMeta: stripped };
      const { daybreakMeta: _dropped, ...rest } = row;
      return rest;
    }
    return row;
  });
  if (!changed) return project;

  return {
    ...project,
    versions: project.versions.map(v => (v.id === version.id ? { ...v, rows } : v)),
  };
}

/**
 * Strips production-day identity from cloned DAYBREAK rows. Use when cloning a
 * schedule version (`NEW_VERSION` with `cloneFromId`) or duplicating a
 * DAYBREAK row, so a planning copy never hosts a second live day with the same
 * durable identity. Untouched rows keep object identity; the input is not
 * mutated.
 */
export function stripProductionDayIdsFromRows(rows: ScheduleRow[]): ScheduleRow[] {
  let changed = false;
  const next = rows.map(row => {
    const meta = getDayMeta(row);
    if (!('productionDayId' in meta)) return row;
    changed = true;
    const stripped = withoutProductionDayId(meta);
    if (stripped) return { ...row, daybreakMeta: stripped };
    const { daybreakMeta: _dropped, ...rest } = row;
    return rest;
  });
  return changed ? next : rows;
}
