import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reducer, type Action, type State } from '../../store/reducer';
import type { Project } from '../../types';
import { computeLiveDayViews } from '../liveDays';
import {
  listDailyReportsSnapshot,
  getDailyReportSnapshot,
  getReportedDaysSnapshot,
  startDailyReport,
  regenerateDailyReport,
  confirmDailyReport,
  correctDailyReport,
} from '../bridgeDailyReports';

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

function seedProject(): Project {
  return JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
}

function makeStore(project: Project) {
  let state: State = { past: [], present: project, future: [], _batchDepth: 0 };
  const store = {
    getProject: () => state.present,
    dispatch: (action: Action) => {
      state = reducer(state, action);
    },
  };
  return { store, state: () => state };
}

function counterDeps() {
  let n = 0;
  return { newId: () => `dr-${++n}`, now: () => '2026-12-20T10:00:00.000Z' };
}

describe('bridge daily reports — start + read', () => {
  it('starts a draft for a live day with a verified read-back and refuses duplicates/unknowns', () => {
    const { store } = makeStore(seedProject());
    const deps = counterDeps();
    expect(listDailyReportsSnapshot(store.getProject()).count).toBe(0);

    const summary = startDailyReport(store, { chronoDay: 1 }, deps);
    expect(summary).toMatchObject({
      id: 'dr-1',
      status: 'draft',
      revision: 1,
      createdAt: '2026-12-20T10:00:00.000Z',
      chronoDay: 1,
    });
    expect(summary.planned.scenes).toBeGreaterThan(0);
    expect(summary.latestConfirmed).toBeNull();
    expect(summary.historyCount).toBe(0);

    const list = listDailyReportsSnapshot(store.getProject());
    expect(list.count).toBe(1);
    expect(list.reports[0].id).toBe('dr-1');
    const ctx = computeLiveDayViews(store.getProject())!;
    expect(ctx.days[0].meta.productionDayId).toBe('dr-1');

    expect(() => startDailyReport(store, { chronoDay: 1 }, deps)).toThrow(/already exists/);
    expect(() => startDailyReport(store, { date: '2099-01-01' }, deps)).toThrow(/Day not found/);
    expect(() => startDailyReport(store, {}, deps)).toThrow(/needs one of/);
    expect(() => startDailyReport(store, { sectionIndex: 999 }, deps)).toThrow(/Day not found/);
  });

  it('reads one report with a live review, omits history by default and reports plan changes', () => {
    const { store } = makeStore(seedProject());
    const deps = counterDeps();
    startDailyReport(store, { chronoDay: 1 }, deps);
    const project = store.getProject();

    const view = getDailyReportSnapshot(project, { chronoDay: 1 })!;
    expect(view.report.id).toBe('dr-1');
    expect(view.reviewSource).toBe('live');
    expect(view.review?.blocking).toEqual([]);
    expect(view.review?.warnings.length).toBeGreaterThan(0);
    expect(view.review?.rows.length).toBeGreaterThan(0);
    expect(view.liveDay).toMatchObject({ chronoDay: 1 });
    expect(view.planChanged).toBe(false);
    expect('history' in view.report).toBe(false);
    expect('history' in view.report).toBe(false);

    expect(getDailyReportSnapshot(project, { reportId: 'dr-1' })?.report.id).toBe('dr-1');
    expect(getDailyReportSnapshot(project, { reportId: 'nope' })).toBeNull();
    expect(getDailyReportSnapshot(project, { date: '2099-01-01' })).toBeNull();
    expect(() => getDailyReportSnapshot(project, {})).toThrow(/needs one of/);

    // Live plan change is surfaced as planChanged (baseline differs from live).
    const ctx = computeLiveDayViews(project)!;
    const rowId = ctx.days[0].daybreakRow!.id;
    store.dispatch({ type: 'UPDATE_ROW', payload: { versionId: ctx.version.id, rowId, updates: { daybreakCallTime: '07:15' } } });
    expect(getDailyReportSnapshot(store.getProject(), { reportId: 'dr-1' })?.planChanged).toBe(true);
  });
});

describe('bridge daily reports — confirm + correct', () => {
  it('blocks confirmation on blocking issues, requires acknowledgement, then freezes the review', () => {
    const { store, state } = makeStore(seedProject());
    const deps = counterDeps();
    startDailyReport(store, { chronoDay: 1 }, deps);
    const reportId = 'dr-1';

    // Introduce a blocking meal conflict at day scope.
    store.dispatch({
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId, scope: 'day', field: 'lunch', value: { kind: 'minutes', minutes: 120, start: '12:00', end: '12:30' } },
    });
    expect(getDailyReportSnapshot(store.getProject(), { reportId })?.review?.blocking.length).toBeGreaterThan(0);
    expect(() => confirmDailyReport(store, { reportId, acknowledged: true }, deps)).toThrow(/blocking issue/);

    // Clear the blocking value: back to warnings only.
    store.dispatch({
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId, scope: 'day', field: 'lunch', value: null },
    });
    expect(() => confirmDailyReport(store, { reportId, acknowledged: false }, deps)).toThrow(/acknowledged: true/);
    expect(() => confirmDailyReport(store, { reportId, acknowledged: true, confirmedAt: 'not-a-date' }, deps)).toThrow(/ISO timestamp/);

    const confirmed = confirmDailyReport(
      store,
      { reportId, acknowledged: true, confirmedAt: '2026-12-20T18:30:00.000Z' },
      deps,
    );
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmedAt).toBe('2026-12-20T18:30:00.000Z');
    expect(confirmed.latestConfirmed).toEqual({ revision: 1, confirmedAt: '2026-12-20T18:30:00.000Z' });
    // Confirmation is a history boundary.
    expect(state().past).toEqual([]);
    expect(state().future).toEqual([]);

    const view = getDailyReportSnapshot(store.getProject(), { reportId })!;
    expect(view.reviewSource).toBe('frozen');
    expect(view.review).toEqual(state().present.dailyReports![0].confirmation!.review);
    expect(() => confirmDailyReport(store, { reportId, acknowledged: true }, deps)).toThrow(/already confirmed/);
    expect(() => regenerateDailyReport(store, { reportId, mode: 'keep' }, deps)).toThrow(/confirmed \(read-only\)/);
  });

  it('corrects a confirmed report into revision + 1 with history and a mandatory reason', () => {
    const { store, state } = makeStore(seedProject());
    const deps = counterDeps();
    startDailyReport(store, { chronoDay: 1 }, deps);
    const reportId = 'dr-1';
    expect(() => correctDailyReport(store, { reportId, reason: 'nope' }, deps)).toThrow(/not confirmed/);

    confirmDailyReport(store, { reportId, acknowledged: true, confirmedAt: '2026-12-20T18:30:00.000Z' }, deps);
    expect(() => correctDailyReport(store, { reportId, reason: '   ' }, deps)).toThrow(/non-empty reason/);

    const draft = correctDailyReport(store, { reportId, reason: 'Fix wrap time' }, deps);
    expect(draft).toMatchObject({
      id: reportId,
      status: 'draft',
      revision: 2,
      correctionReason: 'Fix wrap time',
      historyCount: 1,
      latestConfirmed: { revision: 1, confirmedAt: '2026-12-20T18:30:00.000Z' },
    });
    expect(state().past).toEqual([]);
    expect(state().present.dailyReports![0].history).toHaveLength(1);
    expect(state().present.dailyReports![0].confirmation).toBeUndefined();

    // Regeneration is blocked on correction drafts; the prior confirmed revision stays official.
    expect(() => regenerateDailyReport(store, { reportId, mode: 'fresh' }, deps)).toThrow(/correction draft/);
    const view = getDailyReportSnapshot(store.getProject(), { reportId })!;
    expect(view.latestConfirmed?.revision).toBe(1);
    expect(view.reviewSource).toBe('live');
  });
});

describe('bridge daily reports — regenerate + reported days', () => {
  it('regenerates a draft after a live plan change (keep/fresh) and refuses a no-op', () => {
    const { store } = makeStore(seedProject());
    const deps = counterDeps();
    startDailyReport(store, { chronoDay: 2 }, deps);
    const reportId = 'dr-1';

    // No plan change yet → keep is a no-op and is refused before dispatch.
    expect(() => regenerateDailyReport(store, { reportId, mode: 'keep' }, deps)).toThrow(/has not changed/);
    expect(() => regenerateDailyReport(store, { reportId, mode: 'bogus' as never }, deps)).toThrow(/mode 'keep' or 'fresh'/);

    // Record an actual, then change the live plan's governing call time.
    store.dispatch({ type: 'SET_DAILY_REPORT_ACTUAL', payload: { reportId, scope: 'day', field: 'note', value: 'wrap early' } });
    const ctx = computeLiveDayViews(store.getProject())!;
    const rowId = ctx.days[1].daybreakRow!.id;
    store.dispatch({ type: 'UPDATE_ROW', payload: { versionId: ctx.version.id, rowId, updates: { daybreakCallTime: '07:30' } } });
    expect(getDailyReportSnapshot(store.getProject(), { reportId })?.planChanged).toBe(true);

    const kept = regenerateDailyReport(store, { reportId, mode: 'keep' }, deps);
    expect(kept).toMatchObject({ id: reportId, status: 'draft', revision: 2, historyCount: 1 });
    const keptReport = store.getProject().dailyReports!.find((r) => r.id === reportId)!;
    expect(keptReport.baseline.generalCall).toBe('07:30');
    expect(keptReport.actuals.day?.note).toBe('wrap early');

    // A fresh regeneration resets actuals to the live plan.
    const ctx2 = computeLiveDayViews(store.getProject())!;
    store.dispatch({ type: 'UPDATE_ROW', payload: { versionId: ctx2.version.id, rowId, updates: { daybreakCallTime: '06:45' } } });
    const fresh = regenerateDailyReport(store, { reportId, mode: 'fresh' }, deps);
    expect(fresh.revision).toBe(3);
    const freshReport = store.getProject().dailyReports!.find((r) => r.id === reportId)!;
    expect(freshReport.baseline.generalCall).toBe('06:45');
    expect(freshReport.actuals.day).toBeUndefined();
  });

  it('lists historical reported days from confirmed data only, paginated and explicit', () => {
    const { store } = makeStore(seedProject());
    const deps = counterDeps();
    startDailyReport(store, { chronoDay: 1 }, deps);
    confirmDailyReport(store, { reportId: 'dr-1', acknowledged: true, confirmedAt: '2026-12-20T18:30:00.000Z' }, deps);

    const project = store.getProject();
    const page = getReportedDaysSnapshot(project, {}, { limit: 1 });
    expect(page.total).toBe(1);
    expect(page.offset).toBe(0);
    expect(page.limit).toBe(1);
    expect(page.nextOffset).toBeNull();
    expect(page.days[0]).toMatchObject({ reportId: 'dr-1', revision: 1, status: 'confirmed', confirmedAt: '2026-12-20T18:30:00.000Z' });
    expect(typeof page.days[0].jobs).toBe('number');
    expect(typeof page.days[0].totalCostCents).toBe('number');
    // The full report body is never embedded in the summary.
    expect('report' in page.days[0]).toBe(false);
    expect('rows' in page.days[0]).toBe(false);

    const exact = getReportedDaysSnapshot(project, { reportId: 'dr-1', revision: 1 });
    expect(exact.days.map((d) => d.revision)).toEqual([1]);
    const future = getReportedDaysSnapshot(project, { from: '2099-01-01' });
    expect(future.total).toBe(0);
    expect(future.days).toEqual([]);
  });
});
