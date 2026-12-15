import { describe, it, expect } from 'vitest';
import type { DailyReport, Project, ScheduleRow } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import { buildDayViews } from '../dayView';
import { createDailyReport } from '../dailyReport';
import { attachProductionDayId } from '../dailyReportIdentity';
import { moveProductionDay } from '../calendarDayMove';
import { buildReportCtx, resolveCollection, type ReportCrewItem } from '../reportData';
import { getReportFieldMap, reportFieldValueByKey } from '../reportFields';

function makeProject(): Project {
  const base = makeBlankProject('Report day identity');
  const role = base.crewRoles![0];
  const rows: ScheduleRow[] = [
    { id: 'pinned', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true, daybreakCallTime: '08:00', daybreakMeta: { note: 'Day 1 note' } },
    { id: 'a', type: 'SCENE', containerId: 1, order: 1 },
    { id: 'd1', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' },
    { id: 'c', type: 'SCENE', containerId: 1, order: 3 },
    { id: 'd2', type: 'DAYBREAK', containerId: 1, order: 4, daybreakCallTime: '08:00' },
  ];
  const calendar = {
    ...base.calendarVersions[0],
    id: 'c1',
    name: 'c01',
    productionStart: '2026-08-17',
    nonShootDates: [],
  };
  return {
    ...base,
    crew: { ...base.crew, [role.key]: [{ id: 'p1', name: 'Alex Crew' }] },
    versions: [{ id: 'v1', name: 'v01', createdAt: 0, updatedAt: 0, rows }],
    activeVersionId: 'v1',
    calendarVersions: [calendar],
    activeCalendarVersionId: 'c1',
  };
}

function buildData(project: Project) {
  const version = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  const calendar = project.calendarVersions.find(c => c.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const containerRows = version.rows
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const firstDaybreak = containerRows.find(r => r.type === 'DAYBREAK');
  const rowData = computeRowData(
    containerRows,
    project.scenes,
    calendar.productionStart || '2026-01-01',
    buildNonShootSet(calendar.nonShootDates),
    firstDaybreak?.daybreakCallTime,
  );
  return { version, calendar, ...rowData };
}

function daysOf(project: Project) {
  const data = buildData(project);
  return buildDayViews({
    project,
    sections: data.sections,
    productionSections: data.sections.filter(s => !s.isPinned),
    sectionDateMap: data.sectionDateMap,
    computedRows: data.computedRows,
    sectionSums: data.sectionSums,
    calendarVersion: data.calendar,
  });
}

describe('Daily report report-day projection — durable day identity', () => {
  it('swap moves actuals with the anchored day and the new unanchored day inherits nothing', () => {
    const base = makeProject();
    const data = buildData(base);
    const [day1] = daysOf(base);
    const roleKey = base.crewRoles![0].key;
    const slotId = `default:${roleKey}`;

    const created = createDailyReport(base, day1, {
      id: 'dr-day1',
      createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: data.version,
      activeCalendarVersion: data.calendar,
    });
    const report: DailyReport = {
      ...created,
      actuals: {
        day: { call: '08:15', wrap: '20:30', lunch: { kind: 'minutes', minutes: 30 }, note: 'Day 1 note' },
        assignments: { [slotId]: { call: '07:45' } },
      },
    };
    const anchored = attachProductionDayId(base, report);
    const project: Project = { ...anchored, dailyReports: [report] };

    const beforeData = buildData(project);
    const beforeCtx = buildReportCtx(project, beforeData.version, beforeData.calendar, {
      sections: beforeData.sections,
      computedRows: beforeData.computedRows,
    });
    const beforeDay1 = beforeCtx.dayInfos.find(d => d.chronoDay === 1)!;
    // Pinned Day 1 reads its durable id from the governing pinned daybreak.
    expect(beforeDay1.productionDayId).toBe('dr-day1');
    const beforeFields = getReportFieldMap(project);
    expect(reportFieldValueByKey(beforeCtx, beforeFields, 'dailyReportActualCall', beforeDay1)).toBe('08:15');

    const swapData = buildData(project);
    const targetIndex = swapData.sections.find(s => !s.isPinned && s.index !== beforeDay1.section.index)!.index;
    const result = moveProductionDay({
      rows: swapData.version.rows,
      sections: swapData.sections,
      sectionDateMap: swapData.sectionDateMap,
      nonShootDates: swapData.calendar.nonShootDates || [],
      sourceIndex: beforeDay1.section.index,
      targetIndex,
      mode: 'swap',
    });
    expect(result).not.toBeNull();

    const swapped: Project = {
      ...project,
      versions: project.versions.map(v => (v.id === swapData.version.id ? { ...v, rows: result!.rows } : v)),
    };
    const afterData = buildData(swapped);
    const ctx = buildReportCtx(swapped, afterData.version, afterData.calendar, {
      sections: afterData.sections,
      computedRows: afterData.computedRows,
    });
    const newUnanchored = ctx.dayInfos.find(d => d.section.index === beforeDay1.section.index)!;
    const moved = ctx.dayInfos.find(d => d.section.index === targetIndex)!;
    const fields = getReportFieldMap(swapped);

    // New day at the old cell reuses the pinned row + original date but has no identity.
    expect(newUnanchored.governingRowId).toBe('pinned');
    expect(newUnanchored.date).toBe(beforeDay1.date);
    expect(Object.prototype.hasOwnProperty.call(newUnanchored, 'productionDayId')).toBe(true);
    expect(newUnanchored.productionDayId).toBeUndefined();
    // The anchored day moved cells and carries its durable identity/meta with it.
    expect(moved.governingRowId).toBe('d1');
    expect(moved.productionDayId).toBe('dr-day1');

    // Report fields resolve by durable identity: actuals follow the moved day only.
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportStatus', moved)).toContain('Draft');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualCall', moved)).toBe('08:15');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualWrap', moved)).toBe('20:30');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualLunch', moved)).toBe('30m');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportNotes', moved)).toBe('Day 1 note');

    expect(reportFieldValueByKey(ctx, fields, 'dailyReportStatus', newUnanchored)).toBe('No report');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualCall', newUnanchored)).toBe('');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualWrap', newUnanchored)).toBe('');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportActualLunch', newUnanchored)).toBe('');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportNotes', newUnanchored)).toBe('');

    // reportData's crewOfDay lookup uses the same corrected day projection.
    const movedCrew = resolveCollection(ctx, 'crewOfDay', undefined, moved, undefined) as ReportCrewItem[];
    expect(movedCrew.length).toBeGreaterThan(0);
    expect(movedCrew[0].slotId).toBe(slotId);
    expect(movedCrew[0].dailyReportCall).toBe('07:45');
    expect(movedCrew[0].dailyReportWrap).toBe('20:30');
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportCrewCall', movedCrew[0])).toBe('07:45');

    const newCrew = resolveCollection(ctx, 'crewOfDay', undefined, newUnanchored, undefined) as ReportCrewItem[];
    expect(newCrew.length).toBeGreaterThan(0);
    expect(newCrew[0].dailyReportCall).toBeUndefined();
    expect(newCrew[0].dailyReportWrap).toBeUndefined();
    expect(reportFieldValueByKey(ctx, fields, 'dailyReportCrewCall', newCrew[0])).toBe('');
  });
});
