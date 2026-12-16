import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews } from '../../lib/dayView';
import { createDailyReport, findDailyReportForDay } from '../../lib/dailyReport';
import { removedReportCrew } from '../../lib/dailyReportRegeneration';
import { starterPayProfiles } from '../../lib/payProfiles';
import { moveProductionDay } from '../../lib/calendarDayMove';
import { reducer, ACTION_TYPES } from '../reducer';
import type { Action, State } from '../reducer';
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
    productionSections: sections.filter(s => !s.isPinned),
    sectionDateMap,
    computedRows,
    sectionSums,
    calendarVersion: calendar,
  });
  return { days, project, version, calendar, sections, sectionDateMap };
}

function seeded() {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  return buildDays(project);
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

function makeReport(project: Project, opts: { id: string; createdAt?: string }) {
  const built = buildDays(project);
  const day = built.days[0];
  return {
    built,
    day,
    project,
    report: createDailyReport(project, day, {
      id: opts.id,
      createdAt: opts.createdAt || '2026-12-15T07:15:00.000Z',
      activeVersion: built.version,
      activeCalendarVersion: built.calendar,
    }),
  };
}

function snapReport(project: Project, report: DailyReport) {
  const built = buildDays(project);
  const day = built.days.find(d =>
    (report.source.productionDayId && d.meta?.productionDayId === report.source.productionDayId)
    || (d.daybreakRow?.id === report.source.governingRowId && d.date === report.source.date))
    || built.days[0];
  return createDailyReport(project, day, {
    id: report.id,
    createdAt: '2026-12-15T09:30:00.000Z',
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
}

/** Change the live plan in a baseline-visible way (governing daybreak call). */
function shiftPlan(project: Project): Project {
  const next = JSON.parse(JSON.stringify(project)) as Project;
  const built = buildDays(next);
  const day = built.days[0];
  const version = next.versions.find(v => v.id === built.version.id)!;
  const rowId = day.daybreakRow?.id;
  version.rows = version.rows.map(row =>
    row.id === rowId
      ? { ...row, daybreakCallTime: row.daybreakCallTime === '09:15' ? '09:30' : '09:15' }
      : row);
  return next;
}

describe('Daily Report pay editing', () => {
  it('attaches terms once to an older draft and rejects stale or misattributed exceptions', () => {
    const { project, report } = makeReport(seeded().project, { id: 'older' });
    const state = stateOf({ ...project, dailyReports: [report] });
    const target = { reportId: report.id, expectedRevision: report.revision };
    const capture = { type: 'CAPTURE_REPORT_PAY', payload: target } as const;
    const captured = reducer(state, capture);
    const draft = captured.present.dailyReports![0];
    expect(draft.pay).toBeDefined();
    expect(reducer(captured, capture)).toBe(captured);
    const key = Object.keys(draft.pay!.sources)[0];
    expect(key).toBeTruthy();
    const payload = { ...target, key, assignment: { rate: {
      unit: 'hour' as const, cents: 1555, currency: draft.pay!.currency, fx: 1,
    } } };
    const type = 'SET_REPORT_PAY_OVERRIDE';
    for (const change of [
      { key: 'crew:unknown' }, { expectedRevision: report.revision + 1 },
      { assignment: { profileId: 'unknown' } },
      { assignment: { rate: { ...payload.assignment.rate, cents: -1 } } },
    ]) {
      expect(reducer(captured, { type, payload: { ...payload, ...change } })).toBe(captured);
    }
    const edited = reducer(captured, { type, payload });
    expect(edited.present.dailyReports![0].payOverrides?.[key]).toEqual(payload.assignment);
    expect(edited.present.expenses).toEqual(project.expenses);
    expect(reducer(edited, { type: 'UNDO' }).present.dailyReports).toEqual(captured.present.dailyReports);
    const cleared = reducer(edited, { type, payload: { ...payload, assignment: null } });
    expect(cleared.present.dailyReports).toEqual(captured.present.dailyReports);
  });

  it('keeps profile edits out of earlier day snapshots and rejects malformed settings', () => {
    const { project, report } = makeReport(seeded().project, { id: 'settings' });
    const started = reducer(stateOf(project), { type: 'START_DAILY_REPORT', payload: { report } });
    const type = 'SET_PAY_SETTINGS';
    const profiles = starterPayProfiles();
    profiles[0].dayMinutes = 0;
    expect(reducer(started, { type, payload: { profiles } })).toBe(started);
    profiles[0].dayMinutes = 570;
    const after = reducer(started, { type, payload: { profiles } });
    expect(after.present.productionInfo?.paySettings?.profiles[0].dayMinutes).toBe(570);
    expect(after.present.dailyReports![0].pay?.settings.profiles[0].dayMinutes).toBe(600);
    expect(reducer(after, { type, payload: { profiles } })).toBe(after);
  });
});

describe('Daily Production Report — Wave 1 guarded start', () => {
  it('starts once, anchors the durable production-day id and undoes atomically', () => {
    expect(ACTION_TYPES.has('REGENERATE_DAILY_REPORT')).toBe(true);
    const { project, day, report } = makeReport(seeded().project, { id: 'dr-w1' });
    expect(report.source.productionDayId).toBe('dr-w1');
    const initial = stateOf(project);
    const started = reducer(initial, { type: 'START_DAILY_REPORT', payload: { report } });
    expect(started.present.dailyReports).toHaveLength(1);
    expect(started.past).toHaveLength(1);
    const anchoredRow = started.present.versions[0].rows.find(r => r.id === day.daybreakRow?.id);
    expect(anchoredRow?.daybreakMeta?.productionDayId).toBe('dr-w1');

    // Same day, different actor id: identity duplicate returns the same state.
    const second = makeReport(started.present, { id: 'dr-w2', createdAt: '2026-12-15T08:00:00.000Z' });
    expect(second.report.source.productionDayId).toBe('dr-w1');
    const duplicate = reducer(started, { type: 'START_DAILY_REPORT', payload: { report: second.report } });
    expect(duplicate).toBe(started);
    expect(duplicate.present.dailyReports).toHaveLength(1);

    // One undo entry removes both the report and its identity anchor.
    const undone = reducer(started, { type: 'UNDO' });
    expect(undone.present.dailyReports).toBeUndefined();
    const unanchoredRow = undone.present.versions[0].rows.find(r => r.id === day.daybreakRow?.id);
    expect(unanchoredRow?.daybreakMeta?.productionDayId).toBeUndefined();
    const redone = reducer(undone, { type: 'REDO' });
    expect(redone.present.dailyReports).toHaveLength(1);
    expect(redone.present.dailyReports?.[0].source.productionDayId).toBe('dr-w1');
  });

  it('rejects a stale confirmation when the live plan changed after the preview', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-stale' });
    const state = stateOf(shiftPlan(built.project));
    const next = reducer(state, { type: 'START_DAILY_REPORT', payload: { report } });
    expect(next).toBe(state);
    expect(next.present.dailyReports).toBeUndefined();
    expect(next.past).toHaveLength(0);
  });

  it('keeps the legacy duplicate guard for reports without a durable day id', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-legacy' });
    const legacyReport: DailyReport = {
      ...JSON.parse(JSON.stringify(report)),
      source: { ...report.source, productionDayId: undefined },
      id: 'dr-legacy',
    };
    const withLegacy = { ...built.project, dailyReports: [legacyReport] };
    const state = stateOf(withLegacy);
    const { report: freshReport } = makeReport(withLegacy, { id: 'dr-legacy-fresh' });
    // The well-formed new candidate has its own durable id, but the saved
    // legacy report without one still blocks the same day via row/date compat.
    expect(freshReport.source.productionDayId).toBe('dr-legacy-fresh');
    const blocked = reducer(state, { type: 'START_DAILY_REPORT', payload: { report: freshReport } });
    expect(blocked).toBe(state);
  });

  it('rejects raw START candidates lacking a durable source.productionDayId', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-wellformed' });
    const rawMissingId = (id: string) => {
      const raw = JSON.parse(JSON.stringify(report)) as DailyReport;
      raw.id = id;
      delete (raw.source as Partial<DailyReport['source']>).productionDayId;
      return raw;
    };

    // Even with no report on the day, a malformed candidate cannot start.
    const freshState = stateOf(built.project);
    const rejectedFresh = reducer(freshState, {
      type: 'START_DAILY_REPORT',
      payload: { report: rawMissingId('dr-raw-missing') },
    });
    expect(rejectedFresh).toBe(freshState);
    expect(rejectedFresh.present.dailyReports).toBeUndefined();

    // An existing anchored report on the same day blocks the raw duplicate
    // candidate unambiguously (no-op, no second report/undo entry).
    const started = reducer(freshState, { type: 'START_DAILY_REPORT', payload: { report } });
    const rejectedAnchored = reducer(started, {
      type: 'START_DAILY_REPORT',
      payload: { report: rawMissingId('dr-raw-dup') },
    });
    expect(rejectedAnchored).toBe(started);
    expect(rejectedAnchored.present.dailyReports).toHaveLength(1);
  });

  it('rejects mismatched durable day ids and prefilled fresh Start payloads', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-identity' });
    const canonical = () => JSON.parse(JSON.stringify(report)) as DailyReport;

    // Unanchored day: source.productionDayId must equal the new report id.
    const freshState = stateOf(built.project);
    const mismatchUnanchored = canonical();
    mismatchUnanchored.id = 'a';
    mismatchUnanchored.source.productionDayId = 'b';
    const rejectedUnanchored = reducer(freshState, {
      type: 'START_DAILY_REPORT',
      payload: { report: mismatchUnanchored },
    });
    expect(rejectedUnanchored).toBe(freshState);
    expect(rejectedUnanchored.present.dailyReports).toBeUndefined();

    // Anchored day: source.productionDayId must equal the live day's anchor.
    const started = reducer(freshState, { type: 'START_DAILY_REPORT', payload: { report } });
    const mismatchAnchored = canonical();
    mismatchAnchored.id = 'raw-anchored-candidate';
    mismatchAnchored.source.productionDayId = 'other-id';
    const rejectedAnchored = reducer(started, {
      type: 'START_DAILY_REPORT',
      payload: { report: mismatchAnchored },
    });
    expect(rejectedAnchored).toBe(started);
    expect(rejectedAnchored.present.dailyReports).toHaveLength(1);

    // Fresh Start rejects malformed status/revision/actuals/history payloads.
    const malformed: Array<[string, (r: DailyReport) => void]> = [
      ['status', r => { r.status = 'confirmed' as unknown as DailyReport['status']; }],
      ['revision', r => { r.revision = 2; }],
      ['actuals', r => { r.actuals = { day: { wrap: '20:00' } }; }],
      ['history', r => { r.history = [canonical()]; }],
    ];
    for (const [label, mutate] of malformed) {
      const candidate = canonical();
      mutate(candidate);
      const rejected = reducer(freshState, { type: 'START_DAILY_REPORT', payload: { report: candidate } });
      expect(rejected, label).toBe(freshState);
      expect(rejected.present.dailyReports, label).toBeUndefined();
    }
  });
});

describe('Daily Production Report — Wave 1 actuals revision guard', () => {
  it('rejects stale expectedRevision writes and preserves legacy omitted guards', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-actuals' });
    const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });

    const updated = reducer(started, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-actuals', scope: 'day', field: 'wrap', value: '20:00', expectedRevision: 1 },
    });
    expect(updated).not.toBe(started);
    expect(updated.present.dailyReports?.[0].actuals.day?.wrap).toBe('20:00');

    const stale = reducer(updated, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-actuals', scope: 'day', field: 'wrap', value: '21:00', expectedRevision: 2 },
    });
    expect(stale).toBe(updated);

    const legacy = reducer(updated, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-actuals', scope: 'day', field: 'call', value: '08:05' },
    });
    expect(legacy.present.dailyReports?.[0].actuals.day).toEqual({ wrap: '20:00', call: '08:05' });
  });

  it('refuses missing/undefined values and unknown scopes, fields or targets', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-malformed' });
    const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });
    const withWrap = reducer(started, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-malformed', scope: 'day', field: 'wrap', value: '20:00' },
    });
    expect(withWrap.present.dailyReports?.[0].actuals.day?.wrap).toBe('20:00');
    const malformed: Array<Record<string, unknown>> = [
      { reportId: 'dr-malformed', scope: 'day', field: 'wrap' },
      { reportId: 'dr-malformed', scope: 'day', field: 'wrap', value: undefined },
      { reportId: 'dr-malformed', scope: 'bogus', targetId: 'x', field: 'call', value: '08:10' },
      { reportId: 'dr-malformed', scope: 'day', field: 'bogusField', value: 'x' },
      { reportId: 'dr-malformed', scope: 'assignment', targetId: 'missing-slot', field: 'call', value: '08:10' },
      { reportId: 'dr-malformed', scope: 'department', targetId: 'Missing Dept', field: 'call', value: '08:10' },
      { reportId: 'dr-malformed', scope: 'cast', targetId: 'missing-cast', field: 'call', value: '08:10' },
    ];
    for (const payload of malformed) {
      expect(reducer(withWrap, { type: 'SET_DAILY_REPORT_ACTUAL', payload } as Action)).toBe(withWrap);
    }
    const cleared = reducer(withWrap, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-malformed', scope: 'day', field: 'wrap', value: null },
    });
    expect(cleared.present.dailyReports?.[0].actuals.day).toBeUndefined();
  });
});

describe('Daily Production Report — Wave 1 regeneration', () => {
  function startedWithActual() {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-regen' });
    const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });
    const withActual = reducer(started, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'dr-regen', scope: 'day', field: 'wrap', value: '20:15' },
    });
    const crew = built.days[0].crew[0];
    const withCrewActual = crew
      ? reducer(withActual, {
          type: 'SET_DAILY_REPORT_ACTUAL',
          payload: {
            reportId: 'dr-regen',
            scope: 'assignment',
            targetId: crew.slotId,
            field: 'call',
            value: '08:10',
          },
        })
      : withActual;
    const shifted = shiftPlan(withCrewActual.present);
    return {
      state: stateOf(shifted),
      shifted,
      prior: shifted.dailyReports![0],
      crew,
    };
  }

  it('keep mode applies as one undoable revision and carries recorded actuals + history', () => {
    const { state, shifted, prior, crew } = startedWithActual();
    const current = snapReport(shifted, prior);
    expect(current.baseline.generalCall).not.toBe(prior.baseline.generalCall);

    const generated = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    });
    expect(generated.past).toHaveLength(state.past.length + 1);
    expect(generated.present.dailyReports).toHaveLength(1);
    const next = generated.present.dailyReports![0];
    expect(next.id).toBe(prior.id);
    expect(next.revision).toBe(2);
    expect(next.baseline).toEqual(current.baseline);
    expect(next.source).toEqual(current.source);
    expect(next.actuals.day?.wrap).toBe('20:15');
    if (crew) expect(next.actuals.assignments?.[crew.slotId]?.call).toBe('08:10');
    expect(next.history).toHaveLength(1);
    expect(next.history![0]).toEqual((() => {
      const { history: _h, ...rest } = prior;
      return rest;
    })());
    expect('history' in next.history![0]).toBe(false);

    // Stale revision actuals are refused after the revision bump.
    const stale = reducer(generated, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: prior.id, scope: 'day', field: 'call', value: '08:20', expectedRevision: 1 },
    });
    expect(stale).toBe(generated);
    const fresh = reducer(generated, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: prior.id, scope: 'day', field: 'call', value: '08:20', expectedRevision: 2 },
    });
    expect(fresh.present.dailyReports?.[0].actuals.day?.call).toBe('08:20');

    // One undo returns the exact prior report revision.
    const undone = reducer(generated, { type: 'UNDO' });
    expect(undone.present.dailyReports?.[0]).toEqual(prior);

    // History arrays do not block comparing the prior report revision.
    const expectedWithoutHistory = (() => {
      const { history: _h, ...rest } = next;
      return rest as DailyReport;
    })();
    const live2 = { ...shiftPlan(shifted), dailyReports: generated.present.dailyReports };
    const current2 = snapReport(live2, next);
    const accepted = reducer(stateOf(live2), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: expectedWithoutHistory, current: current2, mode: 'keep' },
    });
    expect(accepted.present.dailyReports?.[0].revision).toBe(3);
    expect(accepted.present.dailyReports?.[0].history).toHaveLength(2);
  });

  it('repeated keep regenerations keep flat history across undo and redo', () => {
    const { state, shifted, prior } = startedWithActual();
    const current1 = snapReport(shifted, prior);
    const rev2State = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current: current1, mode: 'keep' },
    });
    const rev2 = rev2State.present.dailyReports![0];
    expect(rev2.revision).toBe(2);
    expect(rev2.history).toHaveLength(1);
    const priorFlat = (() => {
      const { history: _h, ...rest } = prior;
      return rest;
    })();
    const rev2Flat = (() => {
      const { history: _h, ...rest } = rev2;
      return rest;
    })();

    const live2 = { ...shiftPlan(shifted), dailyReports: rev2State.present.dailyReports };
    const state2 = { ...rev2State, present: live2, future: [] };
    const current2 = snapReport(live2, rev2);
    const rev3State = reducer(state2, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: rev2.id, expectedReport: rev2, current: current2, mode: 'keep' },
    });
    expect(rev3State.past).toHaveLength(state2.past.length + 1);
    const rev3 = rev3State.present.dailyReports![0];
    expect(rev3.revision).toBe(3);
    expect(rev3.history).toEqual([priorFlat, rev2Flat]);
    expect(rev3.history?.every(snapshot => !('history' in snapshot))).toBe(true);

    const undone = reducer(rev3State, { type: 'UNDO' });
    expect(undone.present.dailyReports?.[0]).toEqual(rev2);
    expect(undone.present.dailyReports?.[0].history).toHaveLength(1);
    const redone = reducer(undone, { type: 'REDO' });
    expect(redone.present.dailyReports?.[0]).toEqual(rev3);
    expect(redone.present.dailyReports?.[0].history).toHaveLength(2);
  });

  it('fresh mode clears actuals while retaining the previous revision', () => {
    const { state, shifted, prior } = startedWithActual();
    const current = snapReport(shifted, prior);
    const generated = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'fresh' },
    });
    expect(generated.present.dailyReports).toHaveLength(1);
    const next = generated.present.dailyReports![0];
    expect(next.revision).toBe(2);
    expect(next.actuals).toEqual({});
    expect(next.history).toHaveLength(1);
    expect(next.history![0].actuals.day?.wrap).toBe('20:15');
    expect(next.baseline).toEqual(current.baseline);
  });

  it('re-anchors a legacy unanchored report day when regenerating', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-legacy-regen' });
    const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });
    const project = JSON.parse(JSON.stringify(started.present)) as Project;
    project.dailyReports = (project.dailyReports || []).map(r => ({
      ...r,
      source: { ...r.source, productionDayId: undefined },
    }));
    const versionId = project.activeVersionId;
    project.versions = project.versions.map(v => v.id !== versionId ? v : {
      ...v,
      rows: v.rows.map(row =>
        row.daybreakMeta && 'productionDayId' in row.daybreakMeta
          ? { ...row, daybreakMeta: { ...row.daybreakMeta, productionDayId: undefined } }
          : row),
    });
    const legacy = project.dailyReports![0];
    const built2 = buildDays(project);
    const current = createDailyReport(project, built2.days[0], {
      id: legacy.id,
      createdAt: legacy.createdAt,
      activeVersion: built2.version,
      activeCalendarVersion: built2.calendar,
    });
    expect(current.source.productionDayId).toBe(legacy.id);
    const regenerated = reducer(stateOf(project), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: legacy.id, expectedReport: legacy, current, mode: 'keep' },
    });
    const next = regenerated.present.dailyReports![0];
    expect(next.revision).toBe(2);
    expect(next.source.productionDayId).toBe(legacy.id);
    const anchored = regenerated.present.versions[0].rows.find(r => r.id === built.days[0].daybreakRow?.id);
    expect(anchored?.daybreakMeta?.productionDayId).toBe(legacy.id);
  });

  it('keep-regenerates a Wave0 legacy report with replacement/removed crew and actuals', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-wave0' });
    const crewA = built.days[0].crew[0];
    const crewB = built.days[0].crew.find(c => c.role !== crewA?.role);
    expect(crewA).toBeTruthy();
    expect(crewB).toBeTruthy();
    const { productionDayId: _legacyOmit, ...legacySource } = report.source;
    const oldA = { call: '08:10', wrap: '19:30' };
    const oldB = { call: '09:05' };
    // Wave 0 shape: no history, no productionDayId, revision 1 only.
    const legacy: DailyReport = {
      id: report.id,
      status: 'draft',
      revision: 1,
      createdAt: report.createdAt,
      source: legacySource,
      baseline: report.baseline,
      actuals: { day: { wrap: '20:30' }, assignments: { [crewA.slotId]: oldA, [crewB.slotId]: oldB } },
    };
    expect('history' in legacy).toBe(false);
    expect(legacy.source.productionDayId).toBeUndefined();

    const liveProject = JSON.parse(JSON.stringify(built.project)) as Project;
    const crew = liveProject.crew || {};
    crew[crewA.role] = [{ ...crew[crewA.role][0], id: 'replacement-person', name: 'Replacement Person' }];
    crew[crewB.role] = [];
    liveProject.crew = crew;
    const liveBuilt = buildDays(liveProject);
    const current = createDailyReport(liveProject, liveBuilt.days[0], {
      id: legacy.id,
      createdAt: legacy.createdAt,
      activeVersion: liveBuilt.version,
      activeCalendarVersion: liveBuilt.calendar,
    });
    expect(current.baseline.crew.some(c => c.personId === 'replacement-person')).toBe(true);
    expect(current.baseline.crew.some(c => c.personId === crewB.person.id)).toBe(false);

    const before = { ...liveProject, dailyReports: [legacy] };
    const state = stateOf(before);
    const regenerated = reducer(state, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: legacy.id, expectedReport: legacy, current, mode: 'keep' },
    });
    expect(regenerated.past).toHaveLength(1);
    const next = regenerated.present.dailyReports![0];
    expect(next.revision).toBe(2);
    expect(next.source.productionDayId).toBe(legacy.id);
    expect(next.baseline).toEqual(current.baseline);
    expect(next.actuals.day?.wrap).toBe('20:30');
    expect(next.actuals.assignments?.[crewA.slotId]).toBeUndefined();

    const removed = removedReportCrew(next);
    expect(removed.map(c => c.name).sort()).toEqual([crewA.person.name, crewB.person.name].sort());
    const removedA = removed.find(c => c.personId === crewA.person.id)!;
    const removedB = removed.find(c => c.personId === crewB.person.id)!;
    expect(next.actuals.assignments?.[removedA.slotId]).toEqual(oldA);
    expect(next.actuals.assignments?.[removedB.slotId]).toEqual(oldB);
    expect(next.history).toHaveLength(1);
    expect(next.history![0]).toEqual(legacy);
    expect('history' in next.history![0]).toBe(false);

    // Single undo restores the Wave0 report and removes the lazy anchor.
    const undone = reducer(regenerated, { type: 'UNDO' });
    expect(undone.present.dailyReports?.[0]).toEqual(legacy);
    const anchored = undone.present.versions[0].rows.find(r => r.id === built.days[0].daybreakRow?.id);
    expect(anchored?.daybreakMeta?.productionDayId).toBeUndefined();
  });

  it('rejects concurrent report edits and a stale live source snapshot', () => {
    const { state, shifted, prior } = startedWithActual();
    const current = snapReport(shifted, prior);

    // Peer edits actuals after the actor's expectedReport snapshot.
    const peerEdited = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: prior.id, scope: 'day', field: 'wrap', value: '20:45' },
    });
    const staleReport = reducer(peerEdited, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    });
    expect(staleReport).toBe(peerEdited);
    expect(staleReport.present.dailyReports?.[0].revision).toBe(1);
    expect(staleReport.past).toHaveLength(peerEdited.past.length);

    // Peer changes the live plan after the actor captured `current`.
    const peerPlanState = stateOf(shiftPlan(shifted));
    const staleCurrent = reducer(peerPlanState, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    });
    expect(staleCurrent).toBe(peerPlanState);
    expect(staleCurrent.present.dailyReports?.[0].revision).toBe(1);
    expect(staleCurrent.past).toHaveLength(0);

    // A current snapshot without a durable day id is malformed and refused.
    const noDayId = { ...current, source: { ...current.source, productionDayId: undefined } };
    const missingId = reducer(peerPlanState, {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current: noDayId, mode: 'keep' },
    });
    expect(missingId).toBe(peerPlanState);
  });
});


describe('Daily Production Report — Wave 1 calendar day moves', () => {
  function applyCalendarMove(state: State, sourceIndex: number, targetIndex: number, mode: 'swap' | 'insert-after') {
    const built = buildDays(state.present);
    const result = moveProductionDay({
      rows: built.version.rows,
      sections: built.sections,
      sectionDateMap: built.sectionDateMap,
      nonShootDates: built.calendar?.nonShootDates,
      sourceIndex,
      targetIndex,
      mode,
    });
    expect(result).not.toBeNull();
    let next = reducer(state, { type: 'BATCH_START' });
    next = reducer(next, { type: 'UPDATE_VERSION', payload: { id: built.version.id, rows: result!.rows } });
    if (built.calendar && JSON.stringify(result!.nonShootDates) !== JSON.stringify(built.calendar.nonShootDates || [])) {
      next = reducer(next, {
        type: 'UPDATE_CALENDAR_VERSION',
        payload: { id: built.calendar.id, nonShootDates: result!.nonShootDates },
      });
    }
    return reducer(next, { type: 'BATCH_COMMIT' });
  }

  it.each(['swap', 'insert-after'] as const)(
    'report follows the anchored day after a reducer calendar %s; undo restores anchor placement and matching',
    mode => {
      const built = seeded();
      const { report } = makeReport(built.project, { id: 'dr-move' });
      const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });
      const beforeDays = buildDays(started.present).days;
      const originalDay = beforeDays[0];
      const sourceIndex = originalDay.sectionIndex;
      const targetIndex = beforeDays[1].sectionIndex;
      expect(originalDay.meta?.productionDayId).toBe('dr-move');
      expect(targetIndex).not.toBe(sourceIndex);

      const moved = applyCalendarMove(started, sourceIndex, targetIndex, mode);
      expect(moved.past).toHaveLength(started.past.length + 1);
      const movedDays = buildDays(moved.present).days;
      const movedDay = movedDays.find(d => d.meta?.productionDayId === 'dr-move');
      const newCellDay = movedDays.find(d => d.sectionIndex === sourceIndex);
      expect(movedDay).toBeTruthy();
      expect(movedDay!.sectionIndex).not.toBe(sourceIndex);
      expect(newCellDay).toBeTruthy();
      expect(newCellDay!.meta?.productionDayId).toBeUndefined();
      expect(movedDay!.daybreakRow?.daybreakMeta?.productionDayId).toBe('dr-move');
      expect(newCellDay!.daybreakRow?.daybreakMeta?.productionDayId).toBeUndefined();
      expect(findDailyReportForDay(moved.present, movedDay!)).toMatchObject({ id: 'dr-move' });
      expect(findDailyReportForDay(moved.present, newCellDay!)).toBeUndefined();

      const undone = reducer(moved, { type: 'UNDO' });
      const undoneDays = buildDays(undone.present).days;
      const restoredDay = undoneDays.find(d => d.meta?.productionDayId === 'dr-move');
      const restoredOther = undoneDays.find(d => d.sectionIndex === targetIndex);
      expect(restoredDay?.sectionIndex).toBe(sourceIndex);
      expect(restoredDay?.daybreakRow?.daybreakMeta?.productionDayId).toBe('dr-move');
      expect(restoredOther?.meta?.productionDayId).toBeUndefined();
      expect(findDailyReportForDay(undone.present, restoredDay!)).toMatchObject({ id: 'dr-move' });
      expect(findDailyReportForDay(undone.present, restoredOther!)).toBeUndefined();
    },
  );

  it('allows starting on the swapped-in unanchored day despite the moved report sharing its old row/date', () => {
    const built = seeded();
    const { report } = makeReport(built.project, { id: 'dr-original-x' });
    const started = reducer(stateOf(built.project), { type: 'START_DAILY_REPORT', payload: { report } });
    const beforeDays = buildDays(started.present).days;
    const sourceIndex = beforeDays[0].sectionIndex;
    const targetIndex = beforeDays[1].sectionIndex;

    const moved = applyCalendarMove(started, sourceIndex, targetIndex, 'swap');
    const movedBuilt = buildDays(moved.present);
    const newCellDay = movedBuilt.days.find(d => d.sectionIndex === sourceIndex)!;
    expect(newCellDay.meta?.productionDayId).toBeUndefined();
    expect(newCellDay.daybreakRow?.id).toBe(report.source.governingRowId);
    expect(newCellDay.date).toBe(report.source.date);
    expect(findDailyReportForDay(moved.present, newCellDay)).toBeUndefined();

    const newReport = createDailyReport(moved.present, newCellDay, {
      id: 'dr-swapped-new-y',
      createdAt: '2026-12-15T10:00:00.000Z',
      activeVersion: movedBuilt.version,
      activeCalendarVersion: movedBuilt.calendar,
    });
    expect(newReport.source.productionDayId).toBe('dr-swapped-new-y');
    expect(newReport.source.governingRowId).toBe(report.source.governingRowId);
    expect(newReport.source.date).toBe(report.source.date);

    const startedNew = reducer(moved, { type: 'START_DAILY_REPORT', payload: { report: newReport } });
    expect(startedNew).not.toBe(moved);
    expect(startedNew.present.dailyReports?.map(r => r.id)).toEqual(['dr-original-x', 'dr-swapped-new-y']);
    const afterDays = buildDays(startedNew.present).days;
    const movedX = afterDays.find(d => d.meta?.productionDayId === 'dr-original-x')!;
    const newY = afterDays.find(d => d.meta?.productionDayId === 'dr-swapped-new-y')!;
    expect(movedX).toBeTruthy();
    expect(newY).toBeTruthy();
    expect(newY.sectionIndex).toBe(sourceIndex);
    expect(findDailyReportForDay(startedNew.present, movedX)?.id).toBe('dr-original-x');
    expect(findDailyReportForDay(startedNew.present, newY)?.id).toBe('dr-swapped-new-y');
  });
});
