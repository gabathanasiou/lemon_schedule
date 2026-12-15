import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews } from '../../lib/dayView';
import { createDailyReport } from '../../lib/dailyReport';
import { resourceKey } from '../../lib/dailyReportResources';
import { reducer, type Action, type State } from '../reducer';
import type { DailyReport, DailyReportBaselineResource, Project } from '../../types';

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

const VAN_KEY = resourceKey(VAN.category, VAN.key);

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resourceFixture() {
  const built = buildDays(JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project);
  const base = createDailyReport(built.project, built.days[0], {
    id: 'dr-res-malformed',
    createdAt: '2026-12-15T07:15:00.000Z',
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
  const report: DailyReport = {
    ...base,
    baseline: { ...base.baseline, resources: clone([VAN]) },
  };
  const project: Project = { ...built.project, dailyReports: [report] };
  return { project };
}

function actionWith(payload: unknown): Action {
  return { type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL', payload } as unknown as Action;
}

function resourcePayload(extra: Record<string, unknown> = {}) {
  return {
    reportId: 'dr-res-malformed',
    expectedRevision: 1,
    resourceKey: VAN_KEY,
    field: 'status',
    value: 'used',
    ...extra,
  };
}

function seededState() {
  const { project } = resourceFixture();
  const base = stateOf(project);
  let state = reducer(base, actionWith(resourcePayload({ field: 'status', value: 'used' })));
  state = reducer(state, actionWith(resourcePayload({ field: 'stage', stageKey: 'arrive', value: '08:15' })));
  state = reducer(state, actionWith(resourcePayload({ field: 'released', value: '17:10' })));
  state = reducer(state, actionWith(resourcePayload({ field: 'note', value: 'Engine cool' })));
  return { project, state };
}

describe('Daily Production Report — malformed resource actual payloads are refusals', () => {
  it('missing `value` for each field leaves the state reference and undo stack untouched', () => {
    const { state } = seededState();
    const reportBefore = state.present.dailyReports![0];
    const actualsBefore = JSON.stringify(reportBefore.actuals);
    const pastBefore = state.past;
    expect(state.past).toHaveLength(4);

    const missingValuePayloads: Record<string, unknown>[] = [
      { reportId: 'dr-res-malformed', expectedRevision: 1, resourceKey: VAN_KEY, field: 'status' },
      { reportId: 'dr-res-malformed', expectedRevision: 1, resourceKey: VAN_KEY, field: 'stage', stageKey: 'arrive' },
      { reportId: 'dr-res-malformed', expectedRevision: 1, resourceKey: VAN_KEY, field: 'released' },
      { reportId: 'dr-res-malformed', expectedRevision: 1, resourceKey: VAN_KEY, field: 'note' },
    ];
    for (const payload of missingValuePayloads) {
      const next = reducer(state, actionWith(payload));
      expect(next, JSON.stringify(payload)).toBe(state);
      expect(next.present).toBe(state.present);
      expect(next.present.dailyReports![0]).toBe(reportBefore);
      expect(next.present.dailyReports![0].revision).toBe(1);
      expect(JSON.stringify(next.present.dailyReports![0].actuals)).toBe(actualsBefore);
      expect(next.past).toBe(pastBefore);
      expect(next.past).toHaveLength(4);
    }
  });

  it('numeric, boolean, object, array, symbol-ish and explicit undefined values are rejected', () => {
    const { state } = seededState();
    const reportBefore = state.present.dailyReports![0];
    const pastBefore = state.past;
    const wrongValues: unknown[] = [undefined, 42, NaN, Infinity, true, false, {}, { time: '08:15' }, [], ['08:15'], () => '08:15'];

    for (const field of ['status', 'released', 'note'] as const) {
      for (const value of wrongValues) {
        const next = reducer(state, actionWith(resourcePayload({ field, value })));
        expect(next, `${field}:${String(value)}`).toBe(state);
      }
    }
    for (const value of wrongValues) {
      const next = reducer(state, actionWith(resourcePayload({ field: 'stage', stageKey: 'arrive', value })));
      expect(next, `stage:${String(value)}`).toBe(state);
    }

    expect(state.present.dailyReports![0]).toBe(reportBefore);
    expect(state.past).toBe(pastBefore);
    expect(state.present.dailyReports![0].actuals.resources?.[VAN_KEY]).toEqual({
      status: 'used',
      stages: { arrive: '08:15' },
      released: '17:10',
      note: 'Engine cool',
    });
  });

  it('rejects malformed payload envelopes and invalid field/stage structure unchanged', () => {
    const { state } = seededState();
    const badPayloads: unknown[] = [
      null,
      undefined,
      [],
      'nope',
      resourcePayload({ reportId: undefined }),
      resourcePayload({ reportId: 123 }),
      resourcePayload({ reportId: '' }),
      resourcePayload({ resourceKey: undefined }),
      resourcePayload({ resourceKey: 123 }),
      resourcePayload({ resourceKey: '' }),
      resourcePayload({ field: undefined }),
      resourcePayload({ field: 'bogus' }),
      resourcePayload({ field: 123 }),
      resourcePayload({ field: 'stage', stageKey: undefined }),
      resourcePayload({ field: 'stage', stageKey: 123 }),
      resourcePayload({ field: 'stage', stageKey: '' }),
      resourcePayload({ field: 'stage', stageKey: '   ' }),
      resourcePayload({ expectedRevision: '1' }),
      resourcePayload({ expectedRevision: null }),
    ];
    for (const payload of badPayloads) {
      const next = reducer(state, actionWith(payload));
      expect(next, JSON.stringify(payload)).toBe(state);
      expect(next.past).toBe(state.past);
    }
  });

  it('still allows valid null clears and valid string writes, each with one undo entry', () => {
    const { state } = seededState();
    expect(state.past).toHaveLength(4);

    const clearedStatus = reducer(state, actionWith(resourcePayload({ field: 'status', value: null })));
    expect(clearedStatus).not.toBe(state);
    expect(clearedStatus.past).toHaveLength(5);
    expect(clearedStatus.present.dailyReports![0].actuals.resources?.[VAN_KEY]).toEqual({
      stages: { arrive: '08:15' },
      released: '17:10',
      note: 'Engine cool',
    });
    expect(clearedStatus.present.dailyReports![0].revision).toBe(1);

    const clearedStage = reducer(clearedStatus, actionWith(resourcePayload({ field: 'stage', stageKey: 'arrive', value: null })));
    expect(clearedStage.past).toHaveLength(6);
    expect(clearedStage.present.dailyReports![0].actuals.resources?.[VAN_KEY]?.stages).toBeUndefined();

    const clearedReleased = reducer(clearedStage, actionWith(resourcePayload({ field: 'released', value: '' })));
    expect(clearedReleased.past).toHaveLength(7);
    expect(clearedReleased.present.dailyReports![0].actuals.resources?.[VAN_KEY]?.released).toBeUndefined();

    const clearedNote = reducer(clearedReleased, actionWith(resourcePayload({ field: 'note', value: null })));
    expect(clearedNote.past).toHaveLength(8);
    expect(clearedNote.present.dailyReports![0].actuals).toEqual({});

    const written = reducer(clearedNote, actionWith(resourcePayload({
      field: 'stage', stageKey: 'pickup', value: ' 7:45 am ',
    })));
    expect(written.past).toHaveLength(9);
    expect(written.present.dailyReports![0].actuals.resources?.[VAN_KEY]).toEqual({ stages: { pickup: '07:45' } });

    // Undo removes exactly the single valid write and restores the cleared actuals.
    const undone = reducer(written, { type: 'UNDO' });
    expect(undone.present).toBe(clearedNote.present);
  });
});
