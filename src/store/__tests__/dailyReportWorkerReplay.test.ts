import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reducer, type Action, type State } from '../reducer';
import { serializeProject, deserializeProject } from '../../lib/projectCodec';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import { isRoomActionAllowed } from '../../lib/rooms/policy';
import { createDailyReport } from '../../lib/dailyReport';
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
});
