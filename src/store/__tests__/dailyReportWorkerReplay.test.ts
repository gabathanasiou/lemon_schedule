import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reducer, type Action, type State } from '../reducer';
import { serializeProject, deserializeProject } from '../../lib/projectCodec';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import { isRoomActionAllowed } from '../../lib/rooms/policy';
import { starterPayProfiles } from '../../lib/payProfiles';
import { createDailyReport } from '../../lib/dailyReport';
import { reviewDailyReport } from '../../lib/dailyReportReview';
import { resourceKey } from '../../lib/dailyReportResources';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews } from '../../lib/dayView';
import type { DailyReport, Project } from '../../types';

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

function buildDays(project: any) {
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
    productionSections: sections.filter((s: any) => !s.isPinned),
    sectionDateMap,
    computedRows,
    sectionSums,
    calendarVersion: calendar,
  });
  return { days, version, calendar };
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

/** Mirrors Room.applyAction (workers/rooms/src/room.ts). */
function roomApplyAction(project: Project, action: Action): Project {
  const state: State = { past: [], present: project, future: [], _batchDepth: 0 };
  return reducer(state, action).present;
}

function shiftPlan(project: Project): Project {
  const next = JSON.parse(JSON.stringify(project)) as Project;
  const built = buildDays(next);
  const day = built.days[0];
  const version = next.versions.find(v => v.id === built.version.id)!;
  const rowId = day.daybreakRow?.id;
  version.rows = version.rows.map(row =>
    row.id === rowId ? { ...row, daybreakCallTime: '09:15' } : row);
  return next;
}

function currentSnapshot(project: Project, report: DailyReport): DailyReport {
  const built = buildDays(project);
  const day = built.days.find(d => d.meta?.productionDayId === report.source.productionDayId) || built.days[0];
  return createDailyReport(project, day, {
    id: report.id,
    createdAt: report.createdAt,
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
}

function fixture() {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  const built = buildDays(project);
  const day = built.days[0];
  const report = createDailyReport(project, day, {
    id: 'worker-replay-report',
    createdAt: '2026-12-15T07:15:00.000Z',
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
  return { project, day, report };
}

describe('Daily Production Report — deterministic worker replay', () => {
  it('replays profile settings and assignment exceptions without creating payroll expenses', () => {
    const { project, report } = fixture();
    const settings: Action = { type: 'SET_PAY_SETTINGS', payload: { profiles: starterPayProfiles() } };
    const start: Action = { type: 'START_DAILY_REPORT', payload: { report } };
    const started = roomApplyAction(roomApplyAction(project, settings), start);
    const saved = started.dailyReports![0];
    const key = Object.keys(saved.pay!.sources)[0];
    const override: Action = { type: 'SET_REPORT_PAY_OVERRIDE', payload: {
      reportId: saved.id, expectedRevision: saved.revision, key, assignment: { profileId: 'crew' },
    } };
    for (const type of [settings.type, override.type, 'CAPTURE_REPORT_PAY']) expect(isRoomActionAllowed(type)).toBe(true);
    const changed = roomApplyAction(started, override);
    expect(changed.dailyReports![0].payOverrides?.[key]).toEqual({ profileId: 'crew' });
    const replayed = [settings, start, override].reduce(roomApplyAction, project);
    expect(projectsEqual(changed, replayed)).toBe(true);
    expect(changed.expenses).toEqual(project.expenses);
  });

  it('allows the new action in rooms and folds it deterministically from snapshot + replay', () => {
    expect(isRoomActionAllowed('START_DAILY_REPORT')).toBe(true);
    expect(isRoomActionAllowed('SET_DAILY_REPORT_ACTUAL')).toBe(true);
    expect(isRoomActionAllowed('REGENERATE_DAILY_REPORT')).toBe(true);

    const { project, day, report } = fixture();
    const startAction: Action = { type: 'START_DAILY_REPORT', payload: { report } };
    const acted = roomApplyAction(project, startAction);
    const anchoredRow = acted.versions[0].rows.find(r => r.id === day.daybreakRow?.id);
    expect(anchoredRow?.daybreakMeta?.productionDayId).toBe('worker-replay-report');

    const actualAction: Action = {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: report.id, scope: 'day', field: 'wrap', value: '20:30', expectedRevision: 1 },
    };
    const withActual = roomApplyAction(acted, actualAction);
    expect(withActual.dailyReports?.[0].actuals.day?.wrap).toBe('20:30');

    // Live plan changed before the actor confirms regeneration.
    const shifted = shiftPlan(withActual);
    const prior = shifted.dailyReports![0];
    // UI sends expectedReport without history; the store keeps history only.
    const { history: _omitted, ...expectedNoHistory } = prior;
    const current = currentSnapshot(shifted, prior);
    const regenAction: Action = {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: expectedNoHistory, current, mode: 'keep' },
    };

    // Snapshot + replay: both folds start from the serialized room snapshot and
    // apply the same JSON action log through the worker's applyAction shape.
    const wireActions = JSON.parse(JSON.stringify([regenAction])) as Action[];
    const snapshot = serializeProject(shifted);
    let replayFold = deserializeProject(snapshot);
    for (const action of wireActions) replayFold = roomApplyAction(replayFold, action);
    const actorFold = reducer(stateOf(deserializeProject(snapshot)), wireActions[0]).present;

    expect(projectsEqual(actorFold, replayFold)).toBe(true);
    expect(actorFold.dailyReports).toEqual(replayFold.dailyReports);
    const regenerated = replayFold.dailyReports![0];
    expect(regenerated.id).toBe(prior.id);
    expect(regenerated.revision).toBe(2);
    expect(regenerated.actuals.day?.wrap).toBe('20:30');
    expect(regenerated.history).toHaveLength(1);
    expect(regenerated.history![0].revision).toBe(1);
    expect(regenerated.history![0].createdAt).toBe(report.createdAt);
    expect(regenerated.source.productionDayId).toBe('worker-replay-report');
    expect(JSON.stringify(actorFold.dailyReports)).toBe(JSON.stringify(replayFold.dailyReports));

    const undoFromActor = reducer(
      reducer(stateOf(deserializeProject(snapshot)), regenAction),
      { type: 'UNDO' },
    ).present;
    expect(undoFromActor.dailyReports).toEqual(shifted.dailyReports);
  });

  it('never calls the clock or UUID generator inside the report reducer cases', () => {
    const { project, report } = fixture();
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('reducer called Date.now()');
    });
    const uuidSpy = vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(() => {
      throw new Error('reducer called crypto.randomUUID()');
    });
    try {
      const startAction: Action = { type: 'START_DAILY_REPORT', payload: { report } };
      const started = reducer(stateOf(project), startAction);
      const actualAction: Action = {
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: { reportId: report.id, scope: 'day', field: 'wrap', value: '20:30', expectedRevision: 1 },
      };
      const withActual = reducer(started, actualAction);
      const shifted = shiftPlan(withActual.present);
      const prior = withActual.present.dailyReports![0];
      const current = currentSnapshot(shifted, prior);
      const regenAction: Action = {
        type: 'REGENERATE_DAILY_REPORT',
        payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
      };
      // The plan shift lives in the persisted project snapshot, not the action.
      const state = stateOf(shifted);
      const regenerated = reducer(state, regenAction);
      expect(regenerated.present.dailyReports?.[0].revision).toBe(2);
      expect(regenerated.present.dailyReports?.[0].id).toBe(report.id);
      expect(regenerated.present.dailyReports?.[0].createdAt).toBe(report.createdAt);
    } finally {
      nowSpy.mockRestore();
      uuidSpy.mockRestore();
    }
  });

  describe('confirmation and correction (Wave 3 wired actions)', () => {
    const CONFIRMED_AT = '2026-12-15T18:00:00.000Z';
    const RECONFIRMED_AT = '2026-12-15T19:30:00.000Z';

    function startedState() {
      const { project, report } = fixture();
      const start: Action = { type: 'START_DAILY_REPORT', payload: { report } };
      const state = reducer(stateOf(project), start);
      return { project, state, startReport: report, report: state.present.dailyReports![0] } as const;
    }

    function setDay(state: State, report: DailyReport, field: 'call' | 'wrap' | 'lunch', value: any): State {
      return reducer(state, {
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: { reportId: report.id, scope: 'day', field, value, expectedRevision: report.revision },
      });
    }

    function confirm(state: State, expectedReport: DailyReport, confirmedAt = CONFIRMED_AT, acknowledged = true): State {
      return reducer(state, {
        type: 'CONFIRM_DAILY_REPORT',
        payload: { expectedReport, confirmedAt, acknowledged },
      });
    }

    function correct(state: State, expectedReport: DailyReport, reason: string): State {
      return reducer(state, { type: 'CORRECT_DAILY_REPORT', payload: { expectedReport, reason } });
    }

    it('allows both actions in rooms and confirms with warnings only when acknowledged', () => {
      expect(isRoomActionAllowed('CONFIRM_DAILY_REPORT')).toBe(true);
      expect(isRoomActionAllowed('CORRECT_DAILY_REPORT')).toBe(true);
      const { state, report } = startedState();

      // The fixture is a fresh draft with missing clocks: warnings, no blockers.
      const review = reviewDailyReport(report);
      expect(review.blocking).toEqual([]);
      expect(review.warnings.length).toBeGreaterThan(0);

      const unacknowledged = confirm(state, report, CONFIRMED_AT, false);
      expect(unacknowledged).toBe(state);

      const confirmed = confirm(state, report);
      const saved = confirmed.present.dailyReports![0];
      expect(saved.status).toBe('confirmed');
      expect(saved.revision).toBe(1);
      expect(saved.confirmation?.confirmedAt).toBe(CONFIRMED_AT);
      expect(saved.confirmation?.review.warnings).toEqual(review.warnings);
      expect(saved.confirmation?.reason).toBeUndefined();
    });

    it('refuses contradictory times as a no-op without an undo entry', () => {
      const base = startedState();
      const report = base.report;
      let state = setDay(base.state, report, 'call', '09:00');
      state = setDay(state, report, 'wrap', '17:00');
      state = setDay(state, report, 'lunch', { kind: 'minutes', minutes: 60, start: '12:00', end: '12:30' });
      const current = state.present.dailyReports![0];
      expect(reviewDailyReport(current).blocking.length).toBeGreaterThan(0);

      const refused = confirm(state, current);
      expect(refused).toBe(state);
      expect(refused.present.dailyReports![0].status).toBe('draft');
    });

    it('refuses a stale expectedReport snapshot when a peer edited the draft', () => {
      const base = startedState();
      const stale = base.report;
      const edited = setDay(base.state, stale, 'wrap', '20:30');
      const fresh = edited.present.dailyReports![0];
      expect(fresh.revision).toBe(stale.revision);

      const refused = confirm(edited, stale);
      expect(refused).toBe(edited);
      expect(refused.present.dailyReports![0].status).toBe('draft');
    });

    it('requires a non-blank correction reason and locks all report edits while confirmed', () => {
      const base = startedState();
      const confirmed = confirm(base.state, base.report);
      const saved = confirmed.present.dailyReports![0];

      for (const reason of ['', '   ', '\n\t']) {
        expect(correct(confirmed, saved, reason)).toBe(confirmed);
      }

      const resource = saved.baseline.resources?.[0];
      const editAttempts: Action[] = [
        { type: 'SET_DAILY_REPORT_ACTUAL', payload: { reportId: saved.id, scope: 'day', field: 'wrap', value: '21:00', expectedRevision: saved.revision } },
        { type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL', payload: { reportId: saved.id, expectedRevision: saved.revision, resourceKey: resource ? resourceKey(resource.category, resource.key) : 'vehicle:missing', field: 'status', value: 'used' } },
        { type: 'CAPTURE_REPORT_PAY', payload: { reportId: saved.id, expectedRevision: saved.revision } },
        { type: 'SET_REPORT_PAY_OVERRIDE', payload: { reportId: saved.id, expectedRevision: saved.revision, key: Object.keys(saved.pay?.sources || { crew: {} })[0], assignment: { profileId: 'crew' } } },
        { type: 'REGENERATE_DAILY_REPORT', payload: { reportId: saved.id, expectedReport: saved, current: saved, mode: 'keep' } },
      ];
      for (const action of editAttempts) {
        const next = reducer(confirmed, action);
        expect(next).toBe(confirmed);
      }
    });

    it('ignores unbalanced batch commits and avoids an equal-state undo entry', () => {
      const base = startedState();
      const withHistory = confirm(base.state, base.report);
      expect(reducer(withHistory, { type: 'BATCH_COMMIT' })).toBe(withHistory);
      const open = reducer(withHistory, { type: 'BATCH_START' });
      const committed = reducer(open, { type: 'BATCH_COMMIT' });
      expect(committed.past).toEqual(withHistory.past);
      expect(committed.present).toBe(withHistory.present);
      expect(committed._batchDepth).toBe(0);
    });

    it('protects confirmation and correction boundaries from undo and generic patches', () => {
      const base = startedState();
      const confirmed = confirm(base.state, base.report);
      const corrected = correct(confirmed, confirmed.present.dailyReports![0], 'Fix call');
      for (const state of [confirmed, corrected]) {
        expect(reducer(state, { type: 'UNDO' })).toBe(state);
        expect(reducer(state, { type: 'UPDATE_PROJECT', payload: { dailyReports: [] } })).toBe(state);
        const edited = reducer(state, { type: 'UPDATE_PROJECT', payload: { title: 'After review' } });
        expect(reducer(edited, { type: 'UNDO' }).present).toEqual(state.present);
      }
    });

    it('keeps a correction history, trims the reason, and re-confirms with that reason', () => {
      const base = startedState();
      const confirmed = confirm(base.state, base.report);
      const first = confirmed.present.dailyReports![0];

      const corrected = correct(confirmed, first, '  Fix meal interval  ');
      const draft = corrected.present.dailyReports![0];
      expect(draft.status).toBe('draft');
      expect(draft.revision).toBe(2);
      expect(draft.correctionReason).toBe('Fix meal interval');
      expect(draft.confirmation).toBeUndefined();
      expect(draft.history).toHaveLength(1);
      expect(draft.history![0]).toEqual(first);
      expect(draft.history![0].status).toBe('confirmed');
      expect('history' in draft.history![0]).toBe(false);

      const reconfirmed = confirm(corrected, draft, RECONFIRMED_AT);
      const second = reconfirmed.present.dailyReports![0];
      expect(second.status).toBe('confirmed');
      expect(second.revision).toBe(2);
      expect(second.correctionReason).toBeUndefined();
      expect(second.confirmation?.confirmedAt).toBe(RECONFIRMED_AT);
      expect(second.confirmation?.reason).toBe('Fix meal interval');
      expect(second.history).toHaveLength(1);

      const correctedAgain = correct(reconfirmed, second, 'Second pass');
      const third = correctedAgain.present.dailyReports![0];
      expect(third.status).toBe('draft');
      expect(third.revision).toBe(3);
      expect(third.correctionReason).toBe('Second pass');
      expect(third.history).toHaveLength(2);
      const { history: _secondHistory, ...secondWithoutHistory } = second;
      expect(third.history![1]).toEqual(secondWithoutHistory);
      expect(third.history![0]).toEqual(first);
    });

    it('creates no budget/expense ledger entries on confirm or correct', () => {
      const base = startedState();
      const confirmed = confirm(base.state, base.report);
      const saved = confirmed.present.dailyReports![0];
      const corrected = correct(confirmed, saved, 'No ledger check');

      for (const next of [confirmed.present, corrected.present]) {
        expect(next.expenses).toEqual(base.project.expenses);
        expect(next.budget).toEqual(base.project.budget);
        const { dailyReports: _reports, ...rest } = next;
        const { dailyReports: _original, ...originalRest } = base.state.present;
        expect(projectsEqual(rest as Project, originalRest as Project)).toBe(true);
      }
    });

    it('replays confirm/correct through wire snapshot + JSON actions deterministically', () => {
      const base = startedState();
      const report = base.report;
      const setWrap: Action = {
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: { reportId: report.id, scope: 'day', field: 'wrap', value: '20:30', expectedRevision: report.revision },
      };
      let actor = reducer(base.state, setWrap);
      let draft = actor.present.dailyReports![0];
      const confirmAction: Action = {
        type: 'CONFIRM_DAILY_REPORT',
        payload: { expectedReport: draft, confirmedAt: CONFIRMED_AT, acknowledged: true },
      };
      actor = reducer(actor, confirmAction);
      const confirmed = actor.present.dailyReports![0];
      const staleConfirm: Action = {
        type: 'CONFIRM_DAILY_REPORT',
        payload: { expectedReport: draft, confirmedAt: CONFIRMED_AT, acknowledged: true },
      };
      // Replaying the stale confirm after confirmation must be refused.
      expect(reducer(actor, staleConfirm)).toBe(actor);
      const badCorrect: Action = { type: 'CORRECT_DAILY_REPORT', payload: { expectedReport: confirmed, reason: '   ' } };
      expect(reducer(actor, badCorrect)).toBe(actor);
      const correctAction: Action = { type: 'CORRECT_DAILY_REPORT', payload: { expectedReport: confirmed, reason: 'Correct wrap' } };
      actor = reducer(actor, correctAction);
      const corrected = actor.present.dailyReports![0];
      const reconfirmAction: Action = {
        type: 'CONFIRM_DAILY_REPORT',
        payload: { expectedReport: corrected, confirmedAt: RECONFIRMED_AT, acknowledged: true },
      };
      actor = reducer(actor, reconfirmAction);

      const wireActions = JSON.parse(JSON.stringify([
        { type: 'START_DAILY_REPORT', payload: { report: base.startReport } },
        setWrap,
        confirmAction,
        staleConfirm,
        badCorrect,
        correctAction,
        reconfirmAction,
      ])) as Action[];
      const snapshot = serializeProject(base.project);
      let replayFold = deserializeProject(snapshot);
      let actorFold = deserializeProject(snapshot);
      let actorState = stateOf(deserializeProject(snapshot));
      for (const action of wireActions) {
        replayFold = roomApplyAction(replayFold, action);
        actorState = reducer(actorState, action);
        actorFold = actorState.present;
      }
      expect(projectsEqual(actorFold, replayFold)).toBe(true);
      expect(JSON.stringify(actorFold.dailyReports)).toBe(JSON.stringify(replayFold.dailyReports));
      const final = replayFold.dailyReports![0];
      expect(final.status).toBe('confirmed');
      expect(final.revision).toBe(2);
      expect(final.actuals.day?.wrap).toBe('20:30');
      expect(final.confirmation?.reason).toBe('Correct wrap');
      expect(final.history).toHaveLength(1);
      expect(final.history![0].revision).toBe(1);
      expect(final.history![0].actuals.day?.wrap).toBe('20:30');
    });
  });
});
