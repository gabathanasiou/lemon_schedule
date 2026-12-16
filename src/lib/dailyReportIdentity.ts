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
 * Remap copied Daily Report source ids after a project duplicate rewrites its
 * schedule versions/rows. History snapshots are remapped too so copied drafts
 * remain operable against the copy's live plan instead of dangling on the
 * original ids. Returns the same project when there is nothing to remap.
 */
export function remapCopiedReportSources(
  project: Project,
  versionIds: ReadonlyMap<string, string>,
  rowIds: ReadonlyMap<string, string>,
): Project {
  const reports = project.dailyReports;
  if (!reports || reports.length === 0) return project;
  const remapReport = (report: DailyReport): DailyReport => {
    const source = report.source;
    const nextVersionId = source?.scheduleVersionId ? versionIds.get(source.scheduleVersionId) : undefined;
    const nextRowId = source?.governingRowId ? rowIds.get(source.governingRowId) : undefined;
    const nextSource = source && (nextVersionId || nextRowId)
      ? {
          ...source,
          ...(nextVersionId ? { scheduleVersionId: nextVersionId } : {}),
          ...(nextRowId ? { governingRowId: nextRowId } : {}),
        }
      : source;
    let history = report.history;
    let historyChanged = false;
    if (Array.isArray(report.history)) {
      const mapped = report.history.map(entry => remapReport(entry as DailyReport));
      if (mapped.some((entry, index) => entry !== report.history![index])) {
        history = mapped;
        historyChanged = true;
      }
    }
    if (nextSource === source && !historyChanged) return report;
    return {
      ...report,
      ...(nextSource ? { source: nextSource } : {}),
      ...(history !== undefined ? { history } : {}),
    };
  };
  let changed = false;
  const nextReports = reports.map(report => {
    const next = remapReport(report);
    if (next !== report) changed = true;
    return next;
  });
  return changed ? { ...project, dailyReports: nextReports } : project;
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
