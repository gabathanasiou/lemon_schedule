import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews } from '../../lib/dayView';
import { createDailyReport } from '../../lib/dailyReport';
import { compareDailyReport, regenerateDailyReport } from '../../lib/dailyReportRegeneration';
import { resourceKey } from '../../lib/dailyReportResources';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import { isRoomActionAllowed } from '../../lib/rooms/policy';
import { reducer, ACTION_TYPES, type Action, type State } from '../reducer';
import type {
  DailyReport,
  DailyReportBaseline,
  DailyReportBaselineResource,
  DailyReportRemovedResource,
  DailyReportResourceActual,
  Project,
} from '../../types';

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
  return { days, project, version, calendar };
}

function seeded() {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  return buildDays(project);
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

const VAN: DailyReportBaselineResource = {
  category: 'vehicles',
  key: 'VAN-1',
  name: 'Picture Van',
  boardId: '104',
  plannedStages: { pickup: '07:30', arrive: '08:00', onSet: '08:30' },
};

const CAMERA: DailyReportBaselineResource = {
  category: 'props',
  key: 'CAM-1',
  name: 'Hero Camera',
  boardId: '211',
  plannedStages: { arrive: '08:15' },
};

const VAN_KEY = resourceKey(VAN.category, VAN.key);
const CAMERA_KEY = resourceKey(CAMERA.category, CAMERA.key);

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resourceFixture(extraResources: DailyReportBaselineResource[] = []) {
  const built = seeded();
  const base = createDailyReport(built.project, built.days[0], {
    id: 'dr-resources',
    createdAt: '2026-12-15T07:15:00.000Z',
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
  const report: DailyReport = {
    ...base,
    baseline: { ...base.baseline, resources: clone([VAN, CAMERA, ...extraResources]) },
  };
  const project: Project = { ...built.project, dailyReports: [report] };
  return { built, base, report, project };
}

function resourceAction(
  payload: Partial<{
    reportId: string;
    expectedRevision: number;
    resourceKey: string;
    field: 'status' | 'stage' | 'released' | 'note';
    stageKey: string;
    value: string | null;
  }> & {
    resourceKey: string;
    field: 'status' | 'stage' | 'released' | 'note';
    value: string | null;
  },
): Action {
  return {
    type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL',
    payload: { reportId: 'dr-resources', ...payload },
  } as Action;
}

describe('Daily Production Report — resource actual action', () => {
  it('is registered in ACTION_TYPES and allowed in rooms', () => {
    expect(ACTION_TYPES.has('SET_DAILY_REPORT_RESOURCE_ACTUAL')).toBe(true);
    expect(isRoomActionAllowed('SET_DAILY_REPORT_RESOURCE_ACTUAL')).toBe(true);
  });

  it('records and normalizes status, stage, released and note, then clears each field', () => {
    const { project } = resourceFixture();
    let state = stateOf(project);
    const send = (payload: Parameters<typeof resourceAction>[0]) => {
      state = reducer(state, resourceAction(payload));
      return state.present.dailyReports![0];
    };

    let report = send({ resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 1 });
    expect(report.actuals.resources?.[VAN_KEY]).toEqual({ status: 'used' });
    expect(state.past).toHaveLength(1);

    report = send({ resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: '8:15' });
    expect(report.actuals.resources?.[VAN_KEY]).toEqual({
      status: 'used',
      stages: { arrive: '08:15' },
    });

    report = send({ resourceKey: VAN_KEY, field: 'stage', stageKey: 'onSet', value: ' 8:45 am ' });
    expect(report.actuals.resources?.[VAN_KEY]?.stages).toEqual({ arrive: '08:15', onSet: '08:45' });

    report = send({ resourceKey: VAN_KEY, field: 'released', value: '5:10 pm' });
    expect(report.actuals.resources?.[VAN_KEY]?.released).toBe('17:10');

    report = send({ resourceKey: VAN_KEY, field: 'note', value: '  Engine cool  ' });
    expect(report.actuals.resources?.[VAN_KEY]?.note).toBe('Engine cool');
    expect(state.past).toHaveLength(5);

    // Clearing one stage keeps the other stage and the other fields.
    report = send({ resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: null });
    expect(report.actuals.resources?.[VAN_KEY]).toEqual({
      status: 'used',
      stages: { onSet: '08:45' },
      released: '17:10',
      note: 'Engine cool',
    });

    report = send({ resourceKey: VAN_KEY, field: 'status', value: null });
    expect(report.actuals.resources?.[VAN_KEY]?.status).toBeUndefined();
    report = send({ resourceKey: VAN_KEY, field: 'stage', stageKey: 'onSet', value: null });
    expect(report.actuals.resources?.[VAN_KEY]?.stages).toBeUndefined();
    report = send({ resourceKey: VAN_KEY, field: 'released', value: null });
    expect(report.actuals.resources?.[VAN_KEY]?.released).toBeUndefined();
    report = send({ resourceKey: VAN_KEY, field: 'note', value: null });

    // The last fact removed prunes the resource entry and the empty map.
    expect(report.actuals.resources).toBeUndefined();
    expect(report.actuals).toEqual({});
  });

  it('refuses stale revisions, unknown/removed keys and same-value writes with unchanged references', () => {
    const { project } = { ...resourceFixture() };
    const conflict = resourceFixture([
      { category: 'props', key: 'GONE', name: 'Removed Prop', plannedStages: {} },
    ]);
    const goneKey = resourceKey('props', 'GONE');
    const legacyRemoved: DailyReportRemovedResource = {
      category: 'props',
      key: 'GONE',
      name: 'Removed Prop',
      plannedStages: { arrive: '09:00' },
      actual: { status: 'unused' },
    };
    const withRemoved: Project = {
      ...conflict.project,
      dailyReports: [{
        ...conflict.report,
        baseline: { ...conflict.report.baseline, resources: [clone(VAN)] },
        actuals: { removedResources: [legacyRemoved] },
      }],
    };
    const baseState = stateOf(withRemoved);

    const stale = reducer(baseState, resourceAction({
      resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 2,
    }));
    expect(stale).toBe(baseState);
    expect(stale.past).toHaveLength(0);

    const unknown = reducer(baseState, resourceAction({
      resourceKey: resourceKey('props', 'UNKNOWN'), field: 'note', value: 'hello', expectedRevision: 1,
    }));
    expect(unknown).toBe(baseState);

    const removed = reducer(baseState, resourceAction({
      resourceKey: goneKey, field: 'note', value: 'read only', expectedRevision: 1,
    }));
    expect(removed).toBe(baseState);
    expect(removed.present.dailyReports![0].actuals.removedResources).toEqual([legacyRemoved]);

    // Unknown stage key / missing stageKey are refused.
    const unknownStage = reducer(baseState, resourceAction({
      resourceKey: VAN_KEY, field: 'stage', stageKey: 'notAStage', value: '08:00',
    }));
    expect(unknownStage).toBe(baseState);
    const missingStage = reducer(baseState, resourceAction({
      resourceKey: VAN_KEY, field: 'stage', value: '08:00',
    }));
    expect(missingStage).toBe(baseState);

    // Same-value write and clearing an absent field are unchanged references.
    const used = reducer(baseState, resourceAction({
      resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 1,
    }));
    expect(used).not.toBe(baseState);
    const sameAgain = reducer(used, resourceAction({
      resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 1,
    }));
    expect(sameAgain).toBe(used);
    const clearAbsent = reducer(used, resourceAction({
      resourceKey: VAN_KEY, field: 'released', value: null, expectedRevision: 1,
    }));
    expect(clearAbsent).toBe(used);

    // Sanity: the conflict fixture project was not mutated by the removed-key attempt.
    expect(project.dailyReports?.[0].actuals).toEqual({});
  });

  it('rejects invalid status, relative/invalid clocks and non-string notes without an undo entry', () => {
    const { project } = resourceFixture();
    const baseState = stateOf(project);

    const invalid: Parameters<typeof resourceAction>[0][] = [
      { resourceKey: VAN_KEY, field: 'status', value: 'busy' },
      { resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: 'sunset' },
      { resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: 'wrapped +30m' },
      { resourceKey: VAN_KEY, field: 'released', value: 'after lunch' },
      { resourceKey: VAN_KEY, field: 'released', value: 'wrap+15m' },
      { resourceKey: VAN_KEY, field: 'note', value: 42 as unknown as string },
      { resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: { time: '08:00' } as unknown as string },
    ];
    for (const payload of invalid) {
      const result = reducer(baseState, resourceAction(payload));
      expect(result, JSON.stringify(payload)).toBe(baseState);
      expect(result.past).toHaveLength(0);
    }

    // Long notes are trimmed and capped by the canonical resource normalizer.
    const longNote = `  ${'n'.repeat(520)}  `;
    const noted = reducer(baseState, resourceAction({
      resourceKey: VAN_KEY, field: 'note', value: longNote,
    }));
    expect(noted.present.dailyReports![0].actuals.resources?.[VAN_KEY]?.note).toBe('n'.repeat(500));
    expect(noted.past).toHaveLength(1);
  });

  it('preserves legacy report actuals and treats legacy reports without resources as readable no-ops', () => {
    const { project, report } = resourceFixture();
    const legacyActualsReport: DailyReport = {
      ...report,
      actuals: { day: { wrap: '20:00' } },
    };
    const legacyProject: Project = { ...project, dailyReports: [legacyActualsReport] };
    const legacyState = stateOf(legacyProject);
    const updated = reducer(legacyState, resourceAction({
      resourceKey: VAN_KEY, field: 'status', value: 'unused',
    }));
    const actuals = updated.present.dailyReports![0].actuals;
    expect(actuals.day).toEqual({ wrap: '20:00' });
    expect(actuals.resources?.[VAN_KEY]).toEqual({ status: 'unused' });

    const noResourcesReport: DailyReport = {
      ...report,
      baseline: { ...report.baseline, resources: undefined },
      actuals: { day: { wrap: '20:00' } },
    };
    const noResourcesState = stateOf({ ...project, dailyReports: [noResourcesReport] });
    const noop = reducer(noResourcesState, resourceAction({
      resourceKey: VAN_KEY, field: 'status', value: 'used',
    }));
    expect(noop).toBe(noResourcesState);
    expect(noop.present.dailyReports![0].actuals).toEqual({ day: { wrap: '20:00' } });
  });

  it('undoes/redoes one resource edit as a single entry and folds batches deterministically', () => {
    const { project } = resourceFixture();
    const initial = stateOf(project);
    const action = resourceAction({ resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 1 });
    const edited = reducer(initial, action);
    expect(edited.past).toHaveLength(1);

    const undone = reducer(edited, { type: 'UNDO' });
    expect(undone.present).toBe(project);
    expect(undone.present.dailyReports![0].actuals).toEqual({});
    const redone = reducer(undone, { type: 'REDO' });
    expect(redone.present.dailyReports![0].actuals.resources?.[VAN_KEY]).toEqual({ status: 'used' });

    const actions: Action[] = [
      { type: 'BATCH_START' },
      resourceAction({ resourceKey: VAN_KEY, field: 'status', value: 'used', expectedRevision: 1 }),
      resourceAction({ resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive', value: '08:15', expectedRevision: 1 }),
      resourceAction({ resourceKey: CAMERA_KEY, field: 'note', value: 'standby' }),
      { type: 'BATCH_COMMIT' },
    ];
    const fold = (start: Project, list: Action[]) => list.reduce((s, a) => reducer(s, a), stateOf(start));
    const actor = fold(project, actions);
    expect(actor.past).toHaveLength(1);
    expect(actor.present.dailyReports![0].actuals.resources).toEqual({
      [VAN_KEY]: { status: 'used', stages: { arrive: '08:15' } },
      [CAMERA_KEY]: { note: 'standby' },
    });

    const wire = clone(actions);
    const replay = fold(clone(project), wire);
    expect(projectsEqual(actor.present, replay.present)).toBe(true);
    expect(JSON.stringify(actor.present.dailyReports)).toBe(JSON.stringify(replay.present.dailyReports));

    // One undo restores the whole batch; redo reapplies it identically.
    const undoneBatch = reducer(actor, { type: 'UNDO' });
    expect(undoneBatch.present).toBe(project);
    const redoneBatch = reducer(undoneBatch, { type: 'REDO' });
    expect(redoneBatch.present).toEqual(actor.present);
  });
});

describe('Daily Production Report — resource regeneration preservation', () => {
  const REMOVED_CAMERA_KEY = resourceKey('props', 'CAM-1');
  const PRIOR_REMOVED_KEY = resourceKey('props', 'OLD-1');

  function regenerationFixture() {
    const { built, report } = resourceFixture();
    const savedActuals: DailyReportResourceActual = {
      status: 'used',
      stages: { arrive: '08:15', onSet: '08:45' },
      released: '17:10',
      note: 'Engine cool',
    };
    const cameraActual: DailyReportResourceActual = { status: 'unused', note: 'Stayed in case' };
    const priorRemoved: DailyReportRemovedResource = {
      category: 'props',
      key: 'OLD-1',
      name: 'Old Lamp',
      boardId: '300',
      plannedStages: { arrive: '07:00' },
      actual: { status: 'noShow' },
    };
    const saved: DailyReport = {
      ...report,
      baseline: { ...report.baseline, resources: clone([VAN, CAMERA]) },
      actuals: {
        day: { call: '08:05' },
        resources: {
          [VAN_KEY]: savedActuals,
          [REMOVED_CAMERA_KEY]: cameraActual,
        },
        removedResources: [priorRemoved],
      },
    };
    const nextVan: DailyReportBaselineResource = {
      ...clone(VAN),
      name: 'Picture Van (new)',
      plannedStages: { pickup: '07:00', arrive: '08:00', onSet: '09:00' },
    };
    const truck: DailyReportBaselineResource = {
      category: 'vehicles',
      key: 'TRUCK-1',
      name: 'Camera Truck',
      plannedStages: {},
    };
    const nextBaseline = {
      ...clone(report.baseline),
      generalCall: '08:30',
      resources: clone([nextVan, truck]),
    };
    const current: DailyReport = {
      ...clone(report),
      id: 'dr-resources-current',
      createdAt: '2026-12-16T07:15:00.000Z',
      source: { ...clone(report.source), scheduleVersionId: 'sv-next' },
      baseline: nextBaseline,
      actuals: {},
    };
    return { built, report, saved, current, nextBaseline, savedActuals, cameraActual, priorRemoved };
  }

  it('keep mode remaps active facts, retains removed resources once and leaves baselines immutable', () => {
    const { saved, current, nextBaseline, savedActuals, cameraActual, priorRemoved } = regenerationFixture();
    const savedBefore = JSON.stringify(saved);
    const currentBefore = JSON.stringify(current);

    const kept = regenerateDailyReport(saved, current, 'keep');
    expect(JSON.stringify(saved)).toBe(savedBefore);
    expect(JSON.stringify(current)).toBe(currentBefore);
    expect(kept.baseline).toEqual(nextBaseline);
    expect(kept.baseline).not.toBe(current.baseline);
    expect(kept.actuals.day).toEqual({ call: '08:05' });
    expect(kept.actuals.resources).toEqual({ [VAN_KEY]: savedActuals });
    expect(kept.actuals.removedResources).toEqual([
      {
        category: CAMERA.category,
        key: CAMERA.key,
        name: CAMERA.name,
        boardId: CAMERA.boardId,
        plannedStages: CAMERA.plannedStages,
        actual: cameraActual,
      },
      priorRemoved,
    ]);
    expect(kept.history).toHaveLength(1);
    expect(kept.history![0].actuals.resources?.[VAN_KEY]).toEqual(savedActuals);
    expect(kept.history![0].actuals.resources?.[REMOVED_CAMERA_KEY]).toEqual(cameraActual);
    expect(kept.history![0].actuals.removedResources).toEqual([priorRemoved]);
    expect('history' in (kept.history![0] as object)).toBe(false);
  });

  it('repeated keep regenerations keep removedResources deduped and deterministic', () => {
    const { saved, current, nextBaseline, savedActuals, cameraActual, priorRemoved } = regenerationFixture();
    const rev2 = regenerateDailyReport(saved, current, 'keep');
    const rev3 = regenerateDailyReport(
      rev2,
      { ...clone(current), createdAt: '2026-12-17T07:15:00.000Z', source: { ...clone(current.source), scheduleVersionId: 'sv-next-2' } },
      'keep',
    );
    expect(rev3.revision).toBe(3);
    expect(rev3.baseline).toEqual(nextBaseline);
    expect(rev3.actuals.resources).toEqual({ [VAN_KEY]: savedActuals });
    expect(rev3.actuals.removedResources).toEqual(rev2.actuals.removedResources);
    expect(rev3.actuals.removedResources).toHaveLength(2);
    expect(rev3.actuals.removedResources?.[0].actual).toEqual(cameraActual);
    expect(rev3.actuals.removedResources?.[1]).toEqual(priorRemoved);
    expect(new Set(rev3.actuals.removedResources?.map(r => resourceKey(r.category, r.key))).size).toBe(2);
    expect(rev3.history).toHaveLength(2);
    expect(rev3.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);

    // A resource returning to the plan picks its fact back up without duplication.
    const returnsCurrent: DailyReport = {
      ...clone(current),
      createdAt: '2026-12-18T07:15:00.000Z',
      baseline: { ...clone(current.baseline), resources: clone([VAN, CAMERA]) },
    };
    const rev4 = regenerateDailyReport(rev3, returnsCurrent, 'keep');
    expect(rev4.actuals.resources).toEqual({
      [VAN_KEY]: savedActuals,
      [REMOVED_CAMERA_KEY]: cameraActual,
    });
    expect(rev4.actuals.removedResources).toEqual([priorRemoved]);
  });

  it('fresh clears resources and removedResources; a later keep does not resurrect cleared facts', () => {
    const { saved, current, savedActuals } = regenerationFixture();
    const kept = regenerateDailyReport(saved, current, 'keep');
    const fresh = regenerateDailyReport(kept, { ...clone(current), createdAt: '2026-12-17T07:15:00.000Z' }, 'fresh');
    expect(fresh.actuals).toEqual({});
    expect(fresh.actuals.resources).toBeUndefined();
    expect(fresh.actuals.removedResources).toBeUndefined();
    expect(fresh.history).toHaveLength(2);
    expect(fresh.history![1].actuals.resources?.[VAN_KEY]).toEqual(savedActuals);
    expect(fresh.history![1].actuals.removedResources?.length).toBe(2);
    expect(fresh.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);

    const keepAfterFresh = regenerateDailyReport(
      fresh,
      { ...clone(current), createdAt: '2026-12-18T07:15:00.000Z' },
      'keep',
    );
    expect(keepAfterFresh.actuals).toEqual({});
    expect(keepAfterFresh.actuals.resources).toBeUndefined();
    expect(keepAfterFresh.actuals.removedResources).toBeUndefined();
    expect(keepAfterFresh.history).toHaveLength(3);
    expect(keepAfterFresh.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
  });

  it('compareDailyReport reports rename + stage changes, removed resources with recorded facts and added resources', () => {
    const { saved, nextBaseline } = regenerationFixture();
    const result = compareDailyReport(saved, nextBaseline);

    const renameChange = result.changes.find(c => c.label === 'Resource name · vehicles · Picture Van → Picture Van (new)');
    expect(renameChange).toEqual({
      kind: 'updated',
      label: 'Resource name · vehicles · Picture Van → Picture Van (new)',
      before: 'Picture Van',
      after: 'Picture Van (new)',
      outcome: 'Updated plan — matched by stable resource key; recorded resource actuals are not rewritten',
    });

    const stageChange = result.changes.find(c => c.label === 'Resource stage · vehicles · Picture Van (new) · onSet');
    expect(stageChange).toMatchObject({
      kind: 'updated',
      before: '08:30',
      after: '09:00',
    });
    expect(stageChange?.outcome).toContain('not rewritten');
    expect(stageChange?.outcome.toLowerCase()).not.toContain('overtime');
    expect(stageChange?.outcome.toLowerCase()).not.toContain('penalty');

    const removedCamera = result.changes.find(c => c.kind === 'removed' && c.label === 'Resource · props · Hero Camera');
    expect(removedCamera).toBeTruthy();
    expect(removedCamera?.outcome).toContain('recorded status "unused"');
    expect(removedCamera?.outcome).toContain('removed on keep');
    expect(removedCamera?.outcome.toLowerCase()).not.toContain('overtime');

    const addedTruck = result.changes.find(c => c.kind === 'added' && c.label === 'Resource · vehicles · Camera Truck');
    expect(addedTruck?.outcome).toBe('Added — starts unreported');

    const removedLamp = result.changes.find(c => c.label === 'Resource · props · Old Lamp');
    expect(removedLamp).toBeUndefined(); // removedResources already retained are not re-compared as plan rows
    const resourceRows = result.changes.filter(c => c.label.startsWith('Resource'));
    expect(resourceRows.map(c => c.label)).toEqual([
      'Resource name · vehicles · Picture Van → Picture Van (new)',
      'Resource stage · vehicles · Picture Van (new) · onSet',
      'Resource stage · vehicles · Picture Van (new) · pickup',
      'Resource · props · Hero Camera',
      'Resource · vehicles · Camera Truck',
    ]);
    expect(new Set(resourceRows.map(c => c.label)).size).toBe(resourceRows.length);
    expect(resourceRows.filter(c => c.label === 'Resource name · vehicles · Picture Van → Picture Van (new)')).toHaveLength(1);
    expect(resourceRows.filter(c => c.label === 'Resource stage · vehicles · Picture Van (new) · onSet')).toHaveLength(1);
    expect(resourceRows.filter(c => c.label === 'Resource · props · Hero Camera')).toHaveLength(1);
    expect(resourceRows.filter(c => c.label === 'Resource · vehicles · Camera Truck')).toHaveLength(1);
    expect(resourceRows).toHaveLength(5);
    // Existing comparison output is intact.
    expect(result.changes.some(c => c.label === 'Day · General call' && c.kind === 'updated')).toBe(true);
    // Day actual + two active resource facts + one retained removed resource.
    expect(result.recordedCount).toBe(4);
  });

  it('emits exactly one resource row per change when elements and resources both change', () => {
    const { saved, current } = regenerationFixture();
    const savedWithElements: DailyReport = {
      ...saved,
      baseline: {
        ...saved.baseline,
        elements: [
          { category: 'props', key: CAMERA.key, boardId: CAMERA.boardId, name: CAMERA.name, plannedCall: '08:15' },
          { category: VAN.category, key: VAN.key, boardId: VAN.boardId, name: VAN.name, plannedCall: '08:00' },
        ],
      },
    };
    const currentWithElements: DailyReport = {
      ...current,
      baseline: {
        ...current.baseline,
        elements: [
          { category: VAN.category, key: VAN.key, boardId: VAN.boardId, name: 'Picture Van (new)', plannedCall: '08:00' },
          { category: 'vehicles', key: 'TRUCK-1', name: 'Camera Truck', plannedCall: '09:00' },
        ],
      },
    };

    const result = compareDailyReport(savedWithElements, currentWithElements.baseline);
    const resourceRows = result.changes.filter(c => c.label.startsWith('Resource'));
    expect(resourceRows.map(c => c.label)).toEqual([
      'Resource name · vehicles · Picture Van → Picture Van (new)',
      'Resource stage · vehicles · Picture Van (new) · onSet',
      'Resource stage · vehicles · Picture Van (new) · pickup',
      'Resource · props · Hero Camera',
      'Resource · vehicles · Camera Truck',
    ]);
    expect(new Set(resourceRows.map(c => c.label)).size).toBe(resourceRows.length);

    const removedCamera = resourceRows.filter(c => c.kind === 'removed' && c.label === 'Resource · props · Hero Camera');
    expect(removedCamera).toHaveLength(1);
    expect(removedCamera[0].outcome).toContain('recorded status "unused"');
    expect(removedCamera[0].outcome).toContain('removed on keep');

    const addedTruck = resourceRows.filter(c => c.kind === 'added' && c.label === 'Resource · vehicles · Camera Truck');
    expect(addedTruck).toHaveLength(1);
    expect(addedTruck[0].outcome).toBe('Added — starts unreported');

    // CompareElements must not emit legacy Resource identity/added/removed rows
    // from baseline.elements when tracked resources carry the change.
    expect(result.changes.some(c => c.label.startsWith('Resource identity'))).toBe(false);
    expect(result.changes.some(c => c.label.startsWith('Resource call'))).toBe(false);
    expect(result.changes.some(c => c.label.startsWith('Resource added on day'))).toBe(false);
  });

  it('emits exactly one Resource name row for a name-only rename and none when the name is unchanged', () => {
    const { report } = resourceFixture();
    const saved: DailyReport = {
      ...clone(report),
      baseline: { ...clone(report.baseline), resources: clone([VAN]) },
    };
    const renamedBaseline: DailyReportBaseline = {
      ...clone(report.baseline),
      resources: [{ ...clone(VAN), name: 'Picture Van (new)' }],
    };

    const result = compareDailyReport(saved, renamedBaseline);
    const resourceRows = result.changes.filter(c => c.label.startsWith('Resource'));
    expect(resourceRows).toEqual([
      {
        kind: 'updated',
        label: 'Resource name · vehicles · Picture Van → Picture Van (new)',
        before: 'Picture Van',
        after: 'Picture Van (new)',
        outcome: 'Updated plan — matched by stable resource key; recorded resource actuals are not rewritten',
      },
    ]);
    expect(resourceRows[0].outcome.toLowerCase()).not.toContain('overtime');
    expect(resourceRows[0].outcome.toLowerCase()).not.toContain('penalty');

    const unchanged = compareDailyReport(saved, saved.baseline);
    expect(unchanged.changes.some(c => c.label.startsWith('Resource'))).toBe(false);
  });

  it('ignores untracked element categories without a resources snapshot', () => {
    const { report } = resourceFixture();
    const legacySaved: DailyReport = {
      ...clone(report),
      baseline: {
        ...clone(report.baseline),
        resources: undefined,
        elements: [
          { category: 'catering', key: 'CAT-1', boardId: '900', name: 'Coffee Cart', plannedCall: '07:00' },
        ],
      },
    };
    const next = clone(legacySaved.baseline);
    next.elements = [
      { category: 'catering', key: 'CAT-2', boardId: '901', name: 'Pastry Table', plannedCall: '06:30' },
    ];

    const result = compareDailyReport(legacySaved, next);
    expect(result.changes.some(c => c.label.startsWith('Resource'))).toBe(false);
  });

  it('legacy reports without a resources snapshot never emit resource comparison rows', () => {
    const { report } = resourceFixture();
    const legacySaved: DailyReport = {
      ...clone(report),
      baseline: {
        ...clone(report.baseline),
        resources: undefined,
        elements: [
          { category: 'props', key: 'WATCH', boardId: '10', name: 'WATCH', plannedCall: '08:00' },
        ],
      },
    };
    const noResourcesNext = clone(legacySaved.baseline);
    noResourcesNext.elements = [
      { category: 'props', key: 'RADIO', boardId: '11', name: 'RADIO', plannedCall: '09:00' },
    ];
    expect(compareDailyReport(legacySaved, noResourcesNext).changes.some(c => c.label.startsWith('Resource'))).toBe(false);

    const resourcesNext = clone(legacySaved.baseline);
    resourcesNext.elements = clone(noResourcesNext.elements);
    resourcesNext.resources = clone([VAN, CAMERA]);
    expect(compareDailyReport(legacySaved, resourcesNext).changes.some(c => c.label.startsWith('Resource'))).toBe(false);
  });

  it('reducer keep regeneration preserves resources/removedResources across repeat, undo and redo; fresh clears', () => {
    const { built, report } = resourceFixture();
    const liveCurrent = createDailyReport(built.project, built.days[0], {
      id: report.id,
      createdAt: '2026-12-15T09:30:00.000Z',
      activeVersion: built.version,
      activeCalendarVersion: built.calendar,
    });
    const liveResources = liveCurrent.baseline.resources || [];
    expect(liveResources.length).toBeGreaterThan(0);
    const keepResource = clone(liveResources[0]);
    const keepKey = resourceKey(keepResource.category, keepResource.key);
    const removedResource: DailyReportBaselineResource = {
      category: 'props',
      key: 'REMOVED-1',
      name: 'Missing Prop',
      boardId: '909',
      plannedStages: { arrive: '09:00' },
    };
    const removedKey = resourceKey(removedResource.category, removedResource.key);
    const keepActual: DailyReportResourceActual = {
      status: 'used',
      stages: { arrive: '08:45' },
      released: '17:10',
      note: 'done',
    };
    const removedActual: DailyReportResourceActual = { status: 'noShow', note: 'not delivered' };
    const stored: DailyReport = {
      ...report,
      baseline: { ...report.baseline, resources: clone([keepResource, removedResource]) },
      actuals: {
        resources: {
          [keepKey]: keepActual,
          [removedKey]: removedActual,
        },
      },
    };
    const projectWithStored: Project = { ...built.project, dailyReports: [stored] };
    const state = stateOf(projectWithStored);

    const regenerated = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: stored.id, expectedReport: stored, current: liveCurrent, mode: 'keep' },
    });
    expect(regenerated.past).toHaveLength(1);
    const rev2 = regenerated.present.dailyReports![0];
    expect(rev2.revision).toBe(2);
    expect(rev2.actuals.resources?.[keepKey]).toEqual(keepActual);
    expect(rev2.actuals.removedResources).toEqual([
      {
        category: removedResource.category,
        key: removedResource.key,
        name: removedResource.name,
        boardId: removedResource.boardId,
        plannedStages: removedResource.plannedStages,
        actual: removedActual,
      },
    ]);
    expect(rev2.history![0].actuals.resources?.[keepKey]).toEqual(keepActual);
    expect(rev2.history![0].actuals.resources?.[removedKey]).toEqual(removedActual);
    expect('history' in (rev2.history![0] as object)).toBe(false);

    // Repeat keep: no removedResources duplication; undo/redo restores revisions cleanly.
    const built2 = buildDays(regenerated.present);
    const current2 = createDailyReport(regenerated.present, built2.days[0], {
      id: stored.id,
      createdAt: '2026-12-16T09:30:00.000Z',
      activeVersion: built2.version,
      activeCalendarVersion: built2.calendar,
    });
    const regenAgain = reducer(regenerated, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: rev2.id, expectedReport: rev2, current: current2, mode: 'keep' },
    });
    const rev3 = regenAgain.present.dailyReports![0];
    expect(rev3.revision).toBe(3);
    expect(rev3.actuals.resources?.[keepKey]).toEqual(keepActual);
    expect(rev3.actuals.removedResources).toEqual(rev2.actuals.removedResources);
    expect(rev3.history).toHaveLength(2);
    expect(rev3.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);

    const undone = reducer(regenAgain, { type: 'UNDO' });
    expect(undone.present.dailyReports![0]).toEqual(rev2);
    const redone = reducer(undone, { type: 'REDO' });
    expect(redone.present.dailyReports![0]).toEqual(rev3);

    // Fresh clears resources/removedResources and keeps history flat.
    const fresh = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: stored.id, expectedReport: stored, current: liveCurrent, mode: 'fresh' },
    });
    const freshReport = fresh.present.dailyReports![0];
    expect(freshReport.actuals).toEqual({});
    expect(freshReport.actuals.resources).toBeUndefined();
    expect(freshReport.actuals.removedResources).toBeUndefined();
    expect(freshReport.history![0].actuals.resources?.[keepKey]).toEqual(keepActual);
    expect(freshReport.history![0].actuals.resources?.[removedKey]).toEqual(removedActual);

    // Keep after fresh does not resurrect cleared facts from history.
    const builtFresh = buildDays(fresh.present);
    const currentFresh = createDailyReport(fresh.present, builtFresh.days[0], {
      id: stored.id,
      createdAt: '2026-12-17T09:30:00.000Z',
      activeVersion: builtFresh.version,
      activeCalendarVersion: builtFresh.calendar,
    });
    const keepAfterFresh = reducer(fresh, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: freshReport.id, expectedReport: freshReport, current: currentFresh, mode: 'keep' },
    });
    const after = keepAfterFresh.present.dailyReports![0];
    expect(after.revision).toBe(3);
    expect(after.actuals).toEqual({});
    expect(after.history).toHaveLength(2);
    expect(after.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
  });
});
