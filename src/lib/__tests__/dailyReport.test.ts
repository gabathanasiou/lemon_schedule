import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import { buildDayViews } from '../dayView';
import {
  applyDailyReportActual,
  buildDailyReportBaseline,
  clockSpanMinutes,
  createDailyReport,
  dailyReportMatchesDay,
  findDailyReportForDay,
  groupDailyReportCrew,
  normalizeDailyReportFieldValue,
  resolveDailyReportCrew,
  resolveDailyReportDay,
} from '../dailyReport';
import { makeBlankProject, reducer, ACTION_TYPES } from '../../store/reducer';
import type { State } from '../../store/reducer';
import { dailyProductionReportDesign } from '../dailyReportTemplate';
import { getReportFieldDefs } from '../reportFields';
import { reportBreakMinutes, reportClock } from '../../components/production/day/dailyReport/reportClock';

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

function buildDay(project: any) {
  const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
  const calendar = (project.calendarVersions || []).find((c: any) => c.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const containerRows = version.rows
    .filter((r: any) => r.containerId != null && r.containerId !== -1)
    .sort((a: any, b: any) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const firstDaybreak = containerRows.find((r: any) => r.type === 'DAYBREAK');
  const { sections, computedRows, sectionDateMap, sectionSums } = computeRowData(
    containerRows,
    project.scenes,
    calendar?.productionStart || '2026-01-01',
    buildNonShootSet(calendar?.nonShootDates),
    firstDaybreak?.daybreakCallTime,
  );
  const days = buildDayViews({
    project,
    sections,
    productionSections: sections.filter(s => !s.isPinned),
    sectionDateMap,
    computedRows,
    sectionSums,
    calendarVersion: calendar,
  });
  return { day: days[0], days, project, version, calendar };
}

function seeded() {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  return buildDay(project);
}

function stateOf(project: any): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

describe('Daily Production Report — baseline capture', () => {
  it('captures the plan and keeps its labels/names when the live project changes', () => {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, { id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z', activeVersion: version, activeCalendarVersion: calendar });
    const baseline = report.baseline;
    expect(report.status).toBe('draft');
    expect(report.revision).toBe(1);
    expect(report.source.governingRowId).toBe(day.daybreakRow?.id);
    expect(baseline.generalCall).toBe(day.callTime);
    expect(baseline.plannedWrap).toBe(day.wrap);
    expect(baseline.crew.length).toBe(day.crew.length);
    expect(baseline.cast.length).toBe(day.cast.length);
    expect(baseline.scenes.length).toBe(day.scenes.length);
    expect(baseline.plannedLunchMin).toBeGreaterThan(0);
    // The baseline is a plain snapshot, not a live reference.
    const snapshotName = baseline.crew[0]?.name;
    if (day.crew[0]) day.crew[0].person.name = 'RENAMED LATER';
    expect(report.baseline.crew[0]?.name).toBe(snapshotName);
  });

  it('finds a report only for the matching captured day', () => {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, { id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z', activeVersion: version, activeCalendarVersion: calendar });
    const withReport = { ...project, dailyReports: [report] };
    const anchoredDay = { ...day, meta: { ...day.meta, productionDayId: report.source.productionDayId } };
    expect(findDailyReportForDay(withReport, anchoredDay)?.id).toBe('dr-1');
    expect(findDailyReportForDay(withReport, day)).toBeUndefined();
    // Durable identity survives a date change; an unanchored day on a stale/new date does not match.
    expect(findDailyReportForDay(withReport, { ...anchoredDay, date: '2099-01-01' })?.id).toBe('dr-1');
    expect(findDailyReportForDay(withReport, { ...day, date: '2099-01-01' })).toBeUndefined();
    expect(dailyReportMatchesDay(undefined, day)).toBe(false);
  });
});

describe('Daily Production Report — inheritance and reset', () => {
  function reportWithCrew() {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, { id: 'dr-test', createdAt: '2026-12-15T07:15:00.000Z', activeVersion: version, activeCalendarVersion: calendar });
    const crew = report.baseline.crew[0];
    expect(crew).toBeTruthy();
    return { report, crew };
  }

  it('resolves clock shortcuts against the captured report and duration math against the inherited break', () => {
    const { report, crew } = reportWithCrew();
    report.actuals = { day: { wrap: '18:30' }, departments: { [crew.dept]: { wrap: '19:00' } } };
    const clock = reportClock(report, '19:00', '08:00');
    expect(clock.commit('+30m')).toBe('19:30');
    expect(clock.commit('@Day wrap - 1h 15m')).toBe('17:15');
    expect(clock.commit(`@${crew.dept} wrap - 15m`)).toBe('18:45');
    expect(clock.commit('@Start + 10h')).toBe('18:00');
    expect(clock.commit('@Unknown + 1h')).toBeUndefined();
    expect(clock.commit('')).toBeNull();
    expect(reportBreakMinutes('1h 15m')).toBe(75);
    expect(reportBreakMinutes('+10m', 30)).toBe(40);
    expect(reportBreakMinutes('*2', 30)).toBe(60);
    expect(reportBreakMinutes('-1h', 30)).toBeUndefined();
    expect(reportBreakMinutes('+10m')).toBeUndefined();
  });

  it('resolves wrap and lunch assignment → department → day, per field', () => {
    const { report, crew } = reportWithCrew();
    let r = report;
    // Day wrap only: all crew inherit it; lunch stays unreported.
    let res = applyDailyReportActual(r.actuals, 'day', undefined, 'wrap', '20:00');
    r = { ...r, actuals: res.actuals };
    let row = resolveDailyReportCrew(r, crew);
    expect(row.wrapTime).toBe('20:00');
    expect(row.wrapSource).toBe('day');
    expect(row.lunch).toBeNull();
    const span = clockSpanMinutes(row.callTime, '20:00');
    expect(span).not.toBeNull();
    expect(row.spanMinutes).toBe(span);

    // Department wrap + lunch override only affect their department.
    res = applyDailyReportActual(r.actuals, 'department', crew.dept, 'wrap', '21:00');
    r = { ...r, actuals: res.actuals };
    res = applyDailyReportActual(r.actuals, 'department', crew.dept, 'lunch', { kind: 'missed' });
    r = { ...r, actuals: res.actuals };
    row = resolveDailyReportCrew(r, crew);
    expect(row.wrapSource).toBe('department');
    expect(row.wrapTime).toBe('21:00');
    expect(row.lunch?.source).toBe('department');
    expect(row.lunch?.missed).toBe(true);
    expect(row.lunch?.minutes).toBe(0);

    // Assignment override wins; clearing it restores the department.
    res = applyDailyReportActual(r.actuals, 'assignment', crew.slotId, 'lunch', { kind: 'minutes', minutes: 20 });
    r = { ...r, actuals: res.actuals };
    row = resolveDailyReportCrew(r, crew);
    expect(row.lunch?.source).toBe('assignment');
    expect(row.lunch?.minutes).toBe(20);
    // Department/assignment edits never write the day-level actual.
    expect(resolveDailyReportDay(r).lunch).toBeNull();

    // Overriding lunch never pins wrap; clearing assignment lunch returns to dept.
    const cleared = applyDailyReportActual(r.actuals, 'assignment', crew.slotId, 'lunch', null);
    expect(cleared.changed).toBe(true);
    row = resolveDailyReportCrew({ ...r, actuals: cleared.actuals }, crew);
    expect(row.lunch?.source).toBe('department');
    expect(row.wrapSource).toBe('department');

    // Clearing department wrap returns to the day actual.
    const noDeptWrap = applyDailyReportActual(r.actuals, 'department', crew.dept, 'wrap', null);
    row = resolveDailyReportCrew({ ...r, actuals: noDeptWrap.actuals }, crew);
    expect(row.wrapSource).toBe('day');
    expect(row.wrapTime).toBe('20:00');
  });

  it('day actual summary resolves planned vs reported values separately', () => {
    const { report } = reportWithCrew();
    let r = { ...report, actuals: applyDailyReportActual(report.actuals, 'day', undefined, 'call', '08:15').actuals };
    r = { ...r, actuals: applyDailyReportActual(r.actuals, 'day', undefined, 'wrap', '20:30').actuals };
    r = { ...r, actuals: applyDailyReportActual(r.actuals, 'day', undefined, 'lunch', { kind: 'minutes', minutes: 45 }).actuals };
    const summary = resolveDailyReportDay(r);
    expect(summary.plannedCall).toBe(report.baseline.generalCall);
    expect(summary.actualCall).toBe('08:15');
    expect(summary.actualWrap).toBe('20:30');
    expect(summary.lunch?.minutes).toBe(45);
    expect(summary.spanLabel).toBe('12h 15m');
    // Unreported lunch stays null, never an implicit zero.
    const noLunch = resolveDailyReportDay({ ...r, actuals: { day: { call: '08:15', wrap: '20:30' } } });
    expect(noLunch.lunch).toBeNull();
  });

  it('rejects relative/invalid actual clocks and normalizes meal values', () => {
    expect(normalizeDailyReportFieldValue('call', '-1h')).toBeUndefined();
    expect(normalizeDailyReportFieldValue('wrap', '8:05 pm')).toBe('20:05');
    expect(normalizeDailyReportFieldValue('lunch', { kind: 'minutes', minutes: -1 })).toBeUndefined();
    expect(normalizeDailyReportFieldValue('lunch', { kind: 'minutes', minutes: 45.4 })).toEqual({ kind: 'minutes', minutes: 45 });
    expect(applyDailyReportActual({}, 'day', undefined, 'call', '-1h').changed).toBe(false);
    expect(clockSpanMinutes('20:00', '02:00')).toBe(360);
    expect(clockSpanMinutes('08:00', '')).toBeNull();
  });

  it('groups baseline crew by department in captured order', () => {
    const { report } = reportWithCrew();
    const groups = groupDailyReportCrew(report.baseline);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups[0].crew[0].slotId).toBe(report.baseline.crew[0].slotId);
  });
});

describe('Daily Production Report — starter print template', () => {
  it('uses only registered report field keys and the shared crew department field', () => {
    const { project } = seeded();
    const fields = new Set(getReportFieldDefs(project).map(f => f.key));
    const design = dailyProductionReportDesign();
    const used = new Set<string>();
    const visit = (blocks: any[]) => {
      for (const b of blocks) {
        if (b.type === 'table' || b.collection) for (const c of b.columns || []) if (c.field) used.add(c.field);
        if (b.type === 'field' && b.field) used.add(b.field);
        const tokens: string[] = `${b.text || ''} ${(b.children || []).map((c: any) => c.text || '').join(' ')}`.match(/\{\{([^}]+)\}\}/g) || [];
        for (const token of tokens) for (const key of token.slice(2, -2).split(/\s+/)) if (key) used.add(key);
        if (b.children) visit(b.children);
      }
    };
    visit([...design.blocks, ...(design.header || []), ...(design.footer || [])]);
    expect(used.size).toBeGreaterThan(5);
    for (const key of used) expect(fields.has(key), `template field "${key}" is registered`).toBe(true);
    expect(design.blocks.some(b => b.type === 'repeat' && b.collection === 'days')).toBe(true);
    expect(JSON.stringify(design)).toContain('crewDepartment');
    expect(JSON.stringify(design)).toContain('dailyReportCrewCall');
  });
});

describe('Daily Production Report — store actions', () => {
  function makeState() {
    const { day, project, version, calendar } = seeded();
    const withLegacy = JSON.parse(JSON.stringify(project));
    // Seed a legacy overtime actual to prove the new actions never touch it.
    withLegacy.versions[0].rows[0].daybreakMeta = {
      ...(withLegacy.versions[0].rows[0].daybreakMeta || {}),
      overtime: { actualCall: '08:00', actualWrap: '19:30', postedAt: '2026-08-31T21:00:00.000Z' },
    };
    const built = buildDay(withLegacy);
    const report = createDailyReport(withLegacy, built.day, {
      id: 'dr-1', createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: built.version || version, activeCalendarVersion: built.calendar || calendar,
    });
    void day;
    return { state: stateOf(withLegacy), report, day: built.day };
  }

  it('action types are mirrored and start/set fold through the reducer', () => {
    expect(ACTION_TYPES.has('START_DAILY_REPORT')).toBe(true);
    expect(ACTION_TYPES.has('SET_DAILY_REPORT_ACTUAL')).toBe(true);
    const { state, report, day } = makeState();
    expect(report.source.governingRowId).toBe(day.daybreakRow?.id);

    const started = reducer(state, { type: 'START_DAILY_REPORT', payload: { report } });
    expect(started.present.dailyReports).toHaveLength(1);
    expect(started.past).toHaveLength(1);
    expect(started.present.dailyReports?.[0].actuals).toEqual({});

    // Starting the same day twice is a no-op (no duplicate, no empty undo).
    const duplicate = reducer(started, {
      type: 'START_DAILY_REPORT',
      payload: { report: { ...report, id: 'dr-2' } },
    });
    expect(duplicate).toBe(started);
    expect(duplicate.present.dailyReports).toHaveLength(1);

    // Sparse actual write + undo/redo preserves legacy meta and the baseline.
    const updated = reducer(started, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-1', scope: 'day', field: 'wrap', value: '20:00' },
    });
    expect(updated.present.dailyReports?.[0].actuals).toEqual({ day: { wrap: '20:00' } });
    expect(updated.present.dailyReports?.[0].baseline).toEqual(report.baseline);
    const undone = reducer(updated, { type: 'UNDO' });
    expect(undone.present.dailyReports?.[0].actuals).toEqual({});
    const redone = reducer(undone, { type: 'REDO' });
    expect(redone.present.dailyReports?.[0].actuals).toEqual({ day: { wrap: '20:00' } });

    // No-op write returns the same state object (no empty history entry).
    const same = reducer(updated, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-1', scope: 'day', field: 'wrap', value: '20:00' },
    });
    expect(same).toBe(updated);

    // Legacy overtime on the daybreak meta is untouched.
    expect(redone.present.versions[0].rows[0].daybreakMeta?.overtime).toEqual({
      actualCall: '08:00', actualWrap: '19:30', postedAt: '2026-08-31T21:00:00.000Z',
    });
  });
});

describe('Daily Production Report — called resources baseline', () => {
  it('captures tracked resources on the baseline and round-trips through JSON', () => {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, {
      id: 'dr-res', createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: version, activeCalendarVersion: calendar,
    });
    const resources = report.baseline.resources;
    expect(Array.isArray(resources)).toBe(true);
    for (const res of resources || []) {
      expect(res.category).not.toBe('cast');
      expect(res.category).not.toBe('backgroundActors');
      expect(res.plannedStages).toBeTruthy();
    }
    const roundTripped = JSON.parse(JSON.stringify(report));
    expect(roundTripped.baseline.resources).toEqual(resources);
    expect(roundTripped.actuals).toEqual(report.actuals);
  });

  it('legacy saved reports without resources or resource actuals stay readable', () => {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, {
      id: 'dr-legacy', createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: version, activeCalendarVersion: calendar,
    });
    const legacyBaseline = { ...report.baseline } as any;
    delete legacyBaseline.resources;
    const legacy = {
      ...report,
      baseline: legacyBaseline,
      actuals: { day: { wrap: '20:00' } },
    };
    const saved = JSON.parse(JSON.stringify(legacy));
    expect(saved.baseline.resources).toBeUndefined();
    expect(saved.actuals.resources).toBeUndefined();
    expect(saved.actuals.removedResources).toBeUndefined();
    expect(resolveDailyReportDay(saved).actualWrap).toBe('20:00');
    const anchoredDay = { ...day, meta: { ...day.meta, productionDayId: saved.source.productionDayId } };
    expect(findDailyReportForDay({ ...project, dailyReports: [saved] }, anchoredDay)?.id).toBe('dr-legacy');
  });

  it('sparse resource actuals and removed resources round-trip in the report model', () => {
    const { day, project, version, calendar } = seeded();
    const report = createDailyReport(project, day, {
      id: 'dr-res2', createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: version, activeCalendarVersion: calendar,
    });
    const key = JSON.stringify(['vehicles', 'Van']);
    const withActuals = {
      ...report,
      actuals: {
        ...report.actuals,
        resources: { [key]: { status: 'used' as const, stages: { arrive: '08:15' }, released: '17:10' } },
        removedResources: [{
          category: 'props',
          key: 'Sword',
          name: 'Sword',
          actual: { status: 'unused' as const },
        }],
      },
    };
    const saved = JSON.parse(JSON.stringify(withActuals));
    expect(saved.actuals.resources[key].status).toBe('used');
    expect(saved.actuals.removedResources[0].actual.status).toBe('unused');
  });
});
