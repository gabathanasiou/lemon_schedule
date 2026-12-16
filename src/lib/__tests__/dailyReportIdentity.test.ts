import { describe, it, expect } from 'vitest';
import type {
  DailyReport, DayMeta, NonShootDate, Project, ScheduleRow, ScheduleVersion,
} from '../../types';
import type { DayView } from '../dayView';
import {
  attachProductionDayId,
  productionDayId,
  remapCopiedReportSources,
  stripProductionDayIdsFromRows,
} from '../dailyReportIdentity';
import {
  createDailyReport,
  dailyReportMatchesDay,
  findDailyReportForDay,
  findDailyReportForReportDay,
} from '../dailyReport';
import { moveProductionDay, type CalendarDaySection } from '../calendarDayMove';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import { buildDayViews } from '../dayView';
import { isEmptyDayMeta, patchDayMeta } from '../dayMeta';
import { makeBlankProject, reducer } from '../../store/reducer';
import type { State } from '../../store/reducer';

function dayView(meta: DayMeta, overrides: Partial<DayView> = {}): DayView {
  return {
    sectionIndex: 1,
    chronoDay: 1,
    date: '2026-08-17',
    label: 'Day 1',
    daybreakRow: {
      id: 'db-pinned',
      type: 'DAYBREAK',
      containerId: 1,
      order: 0,
      pinned: true,
      daybreakCallTime: '08:00',
      daybreakMeta: meta,
    },
    meta,
    callTime: '08:00',
    firstCall: '08:00',
    wrap: '18:00',
    scenes: [],
    breaks: [],
    notes: [],
    cast: [],
    elements: {},
    sceneLocations: [],
    keyLocations: [],
    crew: [],
    crewGroups: [],
    violations: [],
    sums: { total: 0, pages: 0, shoot: 0, break: 0, endTime: '18:00' },
    ...overrides,
  };
}

function projectWithRows(rows: ScheduleRow[], id = 'v1'): Project {
  const base = makeBlankProject('Identity');
  const version: ScheduleVersion = {
    id,
    name: 'v01',
    createdAt: 0,
    updatedAt: 0,
    rows,
  };
  return {
    ...base,
    versions: [version],
    activeVersionId: id,
  };
}

function dayFor(sectionIndex: number, meta: DayMeta, date: string, rowId: string): DayView {
  return dayView(meta, {
    sectionIndex,
    date,
    label: `Day ${sectionIndex}`,
    daybreakRow: {
      id: rowId,
      type: 'DAYBREAK',
      containerId: 1,
      order: 0,
      daybreakCallTime: '08:00',
      daybreakMeta: meta,
    },
  });
}

function pinnedRow(meta: DayMeta): ScheduleRow {
  return {
    id: 'pinned', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true,
    daybreakCallTime: '08:00', daybreakMeta: meta,
  };
}

function daybreakRow(id: string, meta: DayMeta, callTime = '09:00'): ScheduleRow {
  return {
    id, type: 'DAYBREAK', containerId: 1, order: 0,
    daybreakCallTime: callTime, daybreakMeta: meta,
  };
}

function sceneRow(id: string): ScheduleRow {
  return { id, type: 'SCENE', containerId: 1, order: 0 };
}

function rotationFixture() {
  const rows = [
    pinnedRow({ productionDayId: 'day-1-id' }),
    sceneRow('a'), sceneRow('b'),
    daybreakRow('d1', { productionDayId: 'day-2-id' }),
    sceneRow('c'),
    daybreakRow('d2', { productionDayId: 'day-3-id' }),
    { id: 'z', type: 'SCENE' as const, containerId: null, order: 0 },
  ].map((r, i) => ({ ...r, order: i }));
  const byId = new Map(rows.map(r => [r.id, r]));
  const sections: CalendarDaySection[] = [
    { index: 0, rows: [], daybreakRow: byId.get('pinned')!, isPinned: true, label: '' },
    { index: 1, rows: [byId.get('a')!, byId.get('b')!], daybreakRow: byId.get('d1')!, label: 'Day 1' },
    { index: 2, rows: [byId.get('c')!], daybreakRow: byId.get('d2')!, label: 'Day 2' },
  ];
  const sectionDateMap = new Map<number, string>([[0, '2026-08-17'], [1, '2026-08-17'], [2, '2026-08-18']]);
  const nonShootDates: NonShootDate[] = [];
  return { rows, sections, sectionDateMap, nonShootDates };
}

function daysFromRows(rows: ScheduleRow[], productionStart = '2026-08-17'): DayView[] {
  const scheduled = rows
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const firstDaybreak = scheduled.find(r => r.type === 'DAYBREAK');
  const { sections, computedRows, sectionDateMap, sectionSums } = computeRowData(
    scheduled,
    [],
    productionStart,
    new Set<string>(),
    firstDaybreak?.daybreakCallTime,
  );
  const project = projectWithRows(rows);
  return buildDayViews({
    project,
    sections,
    productionSections: sections.filter(s => !s.isPinned),
    sectionDateMap,
    computedRows,
    sectionSums,
  });
}

describe('Daily report identity — durable live day anchoring', () => {
  it('reads the trimmed identity from the governing day meta only', () => {
    expect(productionDayId(dayView({ productionDayId: '  day-7  ' }))).toBe('day-7');
    expect(productionDayId(dayView({ productionDayId: '   ' }))).toBeUndefined();
    expect(productionDayId(dayView({}))).toBeUndefined();
  });

  it('createDailyReport seeds source.productionDayId from the live day or the actor id', () => {
    const project = projectWithRows([pinnedRow({})]);
    const fresh = createDailyReport(project, dayFor(1, {}, '2026-08-17', 'pinned'), {
      id: 'dr-fresh', createdAt: '2026-12-15T07:15:00.000Z',
    });
    expect(fresh.source.productionDayId).toBe('dr-fresh');

    const anchored = dayFor(1, { productionDayId: 'day-7' }, '2026-08-17', 'pinned');
    const existing = createDailyReport(project, anchored, {
      id: 'dr-other', createdAt: '2026-12-15T07:15:00.000Z',
    });
    expect(existing.source.productionDayId).toBe('day-7');
  });

  it('attachProductionDayId anchors on the governing daybreak row (pinned included) immutably', () => {
    const project = projectWithRows([pinnedRow({ note: 'keep me' }), daybreakRow('d1', {})]);
    const day = dayFor(1, {}, '2026-08-17', 'pinned');
    const report = createDailyReport(project, day, {
      id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z',
    });
    const attached = attachProductionDayId(project, report);
    expect(attached).not.toBe(project);
    expect(attached.versions[0].rows[0].daybreakMeta).toEqual({ note: 'keep me', productionDayId: 'dr-1' });
    // Original project untouched (pure).
    expect(project.versions[0].rows[0].daybreakMeta).toEqual({ note: 'keep me' });

    // Already attached with no duplicates → same project object (no empty undo).
    expect(attachProductionDayId(attached, report)).toBe(attached);

    // Anchored day's report reuses the existing live identity.
    const nextDay = daysFromRows(attached.versions[0].rows)[0];
    expect(productionDayId(nextDay)).toBe('dr-1');
    const second = createDailyReport(attached, nextDay, {
      id: 'dr-2', createdAt: '2026-12-15T08:00:00.000Z',
    });
    expect(second.source.productionDayId).toBe('dr-1');
  });

  it('uses report.source.productionDayId, clears same-version duplicates and ignores missing rows', () => {
    const project = projectWithRows([
      pinnedRow({ productionDayId: 'old-id', note: 'first' }),
      daybreakRow('d1', { productionDayId: 'old-id', note: 'second' }),
    ]);
    const report: DailyReport = {
      id: 'dr-new',
      status: 'draft',
      revision: 1,
      createdAt: '2026-12-15T07:15:00.000Z',
      source: {
        scheduleVersionId: 'v1',
        calendarVersionId: 'c1',
        governingRowId: 'd1',
        productionDayId: 'stable-id',
        sectionIndex: 2,
        date: '2026-08-18',
        dayLabel: 'Day 2',
      },
      baseline: { dayLabel: 'Day 2', date: '2026-08-18', chronoDay: 2, generalCall: '', plannedWrap: '', firstCall: '', breaks: [], crew: [], cast: [], elements: [], scenes: [], locations: { keys: [] } },
      actuals: {},
    };
    const attached = attachProductionDayId(project, report);
    expect((attached.versions[0].rows.find(r => r.id === 'd1')!.daybreakMeta as any)).toEqual({ productionDayId: 'stable-id', note: 'second' });
    // Another row carrying a different legacy id is untouched.
    expect((attached.versions[0].rows.find(r => r.id === 'pinned')!.daybreakMeta as any)).toEqual({ productionDayId: 'old-id', note: 'first' });

    const duplicateProject = projectWithRows([
      pinnedRow({ productionDayId: 'stable-id', note: 'other' }),
      daybreakRow('d1', {}),
    ]);
    const deduped = attachProductionDayId(duplicateProject, report);
    expect((deduped.versions[0].rows.find(r => r.id === 'pinned')!.daybreakMeta as any)).toEqual({ note: 'other' });
    expect((deduped.versions[0].rows.find(r => r.id === 'd1')!.daybreakMeta as any)).toEqual({ productionDayId: 'stable-id' });

    const noRow = { ...report, source: { ...report.source, governingRowId: 'missing' } };
    expect(attachProductionDayId(project, noRow)).toBe(project);
    const noId = { ...report, source: { ...report.source, productionDayId: undefined } };
    expect(attachProductionDayId(project, noId)).toBe(project);
  });

  it('ordinary meta edits/clears and UPDATE_ROW preserve an id-only anchor', () => {
    expect(isEmptyDayMeta({ productionDayId: 'day-1' })).toBe(false);
    expect(isEmptyDayMeta({})).toBe(true);

    const dispatches: any[] = [];
    const dispatch = (a: any) => dispatches.push(a);
    patchDayMeta(dispatch, 'v1', { id: 'pinned', daybreakMeta: { productionDayId: 'day-1', note: 'old' } }, { note: undefined } as any);
    expect(dispatches[0].payload.updates.daybreakMeta).toEqual({ productionDayId: 'day-1', note: undefined });
    patchDayMeta(dispatch, 'v1', { id: 'pinned', daybreakMeta: { productionDayId: 'day-1' } }, { productionDayId: 'hacked', note: 'new' } as any);
    expect(dispatches[1].payload.updates.daybreakMeta).toEqual({ productionDayId: 'day-1', note: 'new' });

    const project = projectWithRows([
      pinnedRow({ productionDayId: 'day-1' }),
      daybreakRow('d1', { note: 'keep' }),
    ]);
    const state: State = { past: [], present: project, future: [], _batchDepth: 0 };
    const replaced = reducer(state, {
      type: 'UPDATE_ROW',
      payload: { versionId: 'v1', rowId: 'pinned', updates: { daybreakMeta: { note: 'new plan' } } },
    });
    expect(replaced.present.versions[0].rows[0].daybreakMeta).toEqual({ note: 'new plan', productionDayId: 'day-1' });
    const cleared = reducer(replaced, {
      type: 'UPDATE_ROW',
      payload: { versionId: 'v1', rowId: 'pinned', updates: { daybreakMeta: undefined } },
    });
    expect(cleared.present.versions[0].rows[0].daybreakMeta).toEqual({ productionDayId: 'day-1' });
    // Original snapshot untouched (reducer state is immutable).
    expect(project.versions[0].rows[0].daybreakMeta).toEqual({ productionDayId: 'day-1' });
  });
});

describe('Daily report identity — matching with legacy fallback', () => {
  it('matches by durable identity across date and governing-row changes', () => {
    const project = projectWithRows([pinnedRow({ productionDayId: 'day-1' })]);
    const original = dayFor(1, { productionDayId: 'day-1' }, '2026-08-17', 'pinned');
    const report = createDailyReport(project, original, {
      id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z',
    });
    const moved = dayFor(2, { productionDayId: 'day-1' }, '2026-09-01', 'd-new');
    const withReport = { ...project, dailyReports: [report] };
    expect(dailyReportMatchesDay(report, moved)).toBe(true);
    expect(findDailyReportForDay(withReport, moved)?.id).toBe('dr-1');
    // A different durable day does not match even on the same date/row.
    const other = dayFor(2, { productionDayId: 'day-2' }, '2026-08-17', 'pinned');
    expect(dailyReportMatchesDay(report, other)).toBe(false);
    expect(findDailyReportForDay(withReport, other)).toBeUndefined();
  });

  it('falls back to governing row + date only for legacy reports; anchored reports require the live id', () => {
    const project = projectWithRows([pinnedRow({})]);
    const day = dayFor(1, {}, '2026-08-17', 'pinned');
    const legacy: DailyReport = {
      ...createDailyReport(project, day, { id: 'dr-legacy', createdAt: '2026-12-15T07:15:00.000Z' }),
    };
    delete legacy.source.productionDayId;
    expect(dailyReportMatchesDay(legacy, day)).toBe(true);
    expect(dailyReportMatchesDay(legacy, { ...day, date: '2099-01-01' })).toBe(false);
    // Legacy label fallback when no governing row exists.
    const noRowDay = { date: '2026-08-17', label: 'Day 1' };
    expect(dailyReportMatchesDay(legacy, noRowDay)).toBe(true);

    // An anchored report never matches an unanchored live day, even on the same row/date.
    const fresh = createDailyReport(project, day, { id: 'dr-fresh', createdAt: '2026-12-15T07:15:00.000Z' });
    expect(dailyReportMatchesDay(fresh, day)).toBe(false);
    expect(findDailyReportForDay({ ...project, dailyReports: [fresh] }, day)).toBeUndefined();
    expect(dailyReportMatchesDay(fresh, { ...day, meta: { productionDayId: 'dr-fresh' } })).toBe(true);
  });

  it('report-day projection lookup uses identity when supplied, legacy fallback otherwise', () => {
    const project = projectWithRows([pinnedRow({ productionDayId: 'day-1' })]);
    const day = dayFor(1, { productionDayId: 'day-1' }, '2026-08-17', 'pinned');
    const report = createDailyReport(project, day, { id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z' });
    const withReport = { ...project, dailyReports: [report] };
    expect(findDailyReportForReportDay(withReport, { date: '2026-09-01', productionDayId: 'day-1' })?.id).toBe('dr-1');
    expect(findDailyReportForReportDay(withReport, { date: '2026-09-01', productionDayId: 'day-2' })).toBeUndefined();
    expect(findDailyReportForReportDay(withReport, { date: '2026-09-01', productionDayId: undefined })).toBeUndefined();
    // Legacy reportData projection has no productionDayId field → row/date fallback.
    expect(findDailyReportForReportDay(withReport, { date: '2026-08-17', governingRowId: 'pinned' })?.id).toBe('dr-1');
  });
});

describe('Daily report identity — real calendar rotations and deletion', () => {
  it('insert rotates identities with the moved day content, including pinned Day 1', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = rotationFixture();
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates,
      sourceIndex: 1, targetIndex: 2, mode: 'insert-after',
    })!;
    expect(res).not.toBeNull();
    const days = daysFromRows(res.rows);
    expect(days.map(productionDayId)).toEqual(['day-2-id', 'day-1-id']);
    expect(productionDayId({ ...days[0], date: '2026-08-18' })).toBe('day-2-id');
  });

  it('swap exchanges identities between day cells, pinned day included', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = rotationFixture();
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates,
      sourceIndex: 1, targetIndex: 2, mode: 'swap',
    })!;
    expect(res).not.toBeNull();
    const days = daysFromRows(res.rows);
    expect(days.map(productionDayId)).toEqual(['day-2-id', 'day-1-id']);
    expect((res.rows.find(r => r.id === 'pinned')!.daybreakMeta as any).productionDayId).toBe('day-2-id');
  });

  it('real swap of anchored + unanchored day: anchor travels; new unanchored day does not inherit its report', () => {
    const rows = [
      pinnedRow({ productionDayId: 'day-1' }),
      sceneRow('a'),
      daybreakRow('d1', {}),
      sceneRow('c'),
      daybreakRow('d2', {}),
    ].map((r, i) => ({ ...r, order: i }));
    const byId = new Map(rows.map(r => [r.id, r]));
    const sections: CalendarDaySection[] = [
      { index: 0, rows: [], daybreakRow: byId.get('pinned')!, isPinned: true, label: '' },
      { index: 1, rows: [byId.get('a')!], daybreakRow: byId.get('d1')!, label: 'Day 1' },
      { index: 2, rows: [byId.get('c')!], daybreakRow: byId.get('d2')!, label: 'Day 2' },
    ];
    const sectionDateMap = new Map<number, string>([[0, '2026-08-17'], [1, '2026-08-17'], [2, '2026-08-18']]);
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates: [],
      sourceIndex: 1, targetIndex: 2, mode: 'swap',
    })!;
    const project = projectWithRows(res.rows);
    const days = daysFromRows(res.rows);
    expect(days.map(productionDayId)).toEqual([undefined, 'day-1']);
    const report = createDailyReport(project, dayFor(1, { productionDayId: 'day-1' }, '2026-08-17', 'pinned'), {
      id: 'dr-anchored', createdAt: '2026-12-15T07:15:00.000Z',
    });
    const withReport = { ...project, dailyReports: [report] };
    // New day at section 1 reuses the old governing row + date, but has no identity.
    expect(days[0].daybreakRow?.id).toBe('pinned');
    expect(days[0].date).toBe('2026-08-17');
    expect(findDailyReportForDay(withReport, days[0])).toBeUndefined();
    // The anchored day moved cells and still resolves by durable identity.
    expect(days[1].daybreakRow?.id).toBe('d1');
    expect(days[1].date).toBe('2026-08-18');
    expect(findDailyReportForDay(withReport, days[1])?.id).toBe('dr-anchored');
    // Legacy report (no productionDayId) still matches the unanchored day by row/date.
    const legacy = { ...report, id: 'dr-legacy', source: { ...report.source, productionDayId: undefined } };
    expect(dailyReportMatchesDay(legacy, days[0])).toBe(true);
  });

  it('moving an empty day or date changes keeps identity; deleting the day removes it from live days only', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = rotationFixture();
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates,
      sourceIndex: 1, targetIndex: 2, mode: 'insert-after',
    })!;
    const later = daysFromRows(res.rows, '2027-01-01');
    expect(later.map(productionDayId)).toEqual(['day-2-id', 'day-1-id']);
    expect(later.map(d => d.date)).toEqual(['2027-01-01', '2027-01-02']);

    // Delete d1 (the governing row of Day 2 before the move): Day 2 folds into
    // Day 1 and its identity vanishes from the live schedule.
    const withoutD1 = res.rows.filter(r => r.id !== 'd1');
    const survivingDays = daysFromRows(withoutD1);
    expect(survivingDays.map(productionDayId)).toEqual(['day-2-id']);
    const day1Report = createDailyReport(projectWithRows(withoutD1), survivingDays[0], {
      id: 'dr-day1', createdAt: '2026-12-15T07:15:00.000Z',
    });
    const deletedReport = {
      ...day1Report,
      id: 'dr-deleted-day',
      source: { ...day1Report.source, productionDayId: 'day-1-id', governingRowId: 'd1' },
    };
    const projectWithReports = {
      ...projectWithRows(withoutD1),
      dailyReports: [day1Report, deletedReport],
    };
    expect(findDailyReportForDay(projectWithReports, survivingDays[0])?.id).toBe('dr-day1');
    // Deleted-day report stays in project history and never matches a surviving day.
    expect(projectWithReports.dailyReports?.some(r => r.id === 'dr-deleted-day')).toBe(true);
    expect(dailyReportMatchesDay(deletedReport, survivingDays[0])).toBe(false);
  });
});

describe('Daily report identity — copy/clone isolation', () => {
  it('remaps copied report source ids including flat history snapshots', () => {
    const project = projectWithRows([pinnedRow({ productionDayId: 'day-1' }), sceneRow('a')]);
    const prior = {
      id: 'dr-1', status: 'confirmed', revision: 1, createdAt: 't0',
      source: { scheduleVersionId: 'v1', calendarVersionId: 'c1', sectionIndex: 0, date: '2026-08-31', dayLabel: 'Day 1', governingRowId: 'pinned', productionDayId: 'dr-1' },
      baseline: { dayLabel: 'Day 1', date: '2026-08-31', chronoDay: 1, generalCall: '08:00', plannedWrap: '20:00', firstCall: '08:00', breaks: [], crew: [], cast: [], elements: [], scenes: [], locations: { keys: [] } },
      actuals: {},
    } as any;
    const draft = {
      ...prior,
      id: 'dr-1', status: 'draft', revision: 2,
      source: { ...prior.source },
      history: [prior],
    } as DailyReport;
    project.dailyReports = [draft];
    const versionIds = new Map([['v1', 'v2']]);
    const rowIds = new Map([['pinned', 'p2']]);
    const remapped = remapCopiedReportSources(project, versionIds, rowIds);
    expect(remapped).not.toBe(project);
    expect(remapped.dailyReports![0].source).toMatchObject({ scheduleVersionId: 'v2', governingRowId: 'p2', productionDayId: 'dr-1' });
    expect(remapped.dailyReports![0].history![0].source).toMatchObject({ scheduleVersionId: 'v2', governingRowId: 'p2' });
    expect(project.dailyReports![0].source.scheduleVersionId).toBe('v1');
    expect(remapCopiedReportSources(project, new Map(), new Map())).toBe(project);
  });

  it('strips identities from cloned rows without touching other planning meta or inputs', () => {
    const rows = [
      pinnedRow({ productionDayId: 'day-1', note: 'keep' }),
      sceneRow('a'),
      daybreakRow('d1', { productionDayId: 'day-2' }),
      daybreakRow('d2', { note: 'no identity' }),
    ];
    const stripped = stripProductionDayIdsFromRows(rows);
    expect(stripped).not.toBe(rows);
    expect((stripped.find(r => r.id === 'pinned')!.daybreakMeta as any)).toEqual({ note: 'keep' });
    expect(stripped.find(r => r.id === 'd1')!.daybreakMeta).toBeUndefined();
    expect(stripped.find(r => r.id === 'd2')).toBe(rows.find(r => r.id === 'd2'));
    expect(stripped.find(r => r.id === 'a')).toBe(rows.find(r => r.id === 'a'));
    // Original rows keep their identity (pure).
    expect((rows.find(r => r.id === 'pinned')!.daybreakMeta as any).productionDayId).toBe('day-1');
    expect(stripProductionDayIdsFromRows(stripped)).toBe(stripped);
  });

  it('NEW_VERSION clone strips anchors while the source version keeps them', () => {
    const project = projectWithRows([
      pinnedRow({ productionDayId: 'day-1', note: 'keep me' }),
      sceneRow('a'),
      daybreakRow('d1', { productionDayId: 'day-2' }),
    ]);
    const state: State = { past: [], present: project, future: [], _batchDepth: 0 };
    const cloned = reducer(state, {
      type: 'NEW_VERSION',
      payload: { name: 'v02 copy', cloneFromId: 'v1', id: 'v2' },
    });
    const source = cloned.present.versions.find(v => v.id === 'v1')!;
    const copy = cloned.present.versions.find(v => v.id === 'v2')!;
    expect(source.rows.find(r => r.id === 'pinned')!.daybreakMeta).toEqual({ productionDayId: 'day-1', note: 'keep me' });
    expect(source.rows.find(r => r.id === 'd1')!.daybreakMeta).toEqual({ productionDayId: 'day-2' });
    for (const row of copy.rows) {
      if (row.type !== 'DAYBREAK') continue;
      expect(Boolean(row.daybreakMeta && 'productionDayId' in row.daybreakMeta)).toBe(false);
    }
    expect(copy.rows.find(r => r.daybreakMeta?.note === 'keep me')).toBeTruthy();
    // Source rows untouched; clone rows have fresh ids.
    expect(copy.rows.some(r => r.id === 'pinned' || r.id === 'd1')).toBe(false);
  });
});
