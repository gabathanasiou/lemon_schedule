import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildDayViews } from '../../lib/dayView';
import { createDailyReport } from '../../lib/dailyReport';
import {
  removedCastAssignmentKey,
  removedReportCast,
} from '../../lib/dailyReportRegeneration';
import { captureReportPay } from '../../lib/dailyReportCapturePay';
import { starterPayProfiles } from '../../lib/payProfiles';
import { makeBlankProject, reducer, type State } from '../reducer';
import type { DailyReport, Project } from '../../types';
import type { DayView } from '../../lib/dayViewModel';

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
  const built = buildDays(project);
  const day = built.days.find(d => d.crew.length > 0 && d.cast.length > 0) || built.days[0];
  return { ...built, day };
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

function makeReport(project: Project, opts: { id: string; createdAt?: string }) {
  const built = buildDays(project);
  const day = built.days.find((d: DayView) => d.crew.length > 0 && d.cast.length > 0) || built.days[0];
  return {
    built: { ...built, day },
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
  const day = built.days.find((d: DayView) =>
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
  const day = built.days.find((d: DayView) => d.crew.length > 0 && d.cast.length > 0) || built.days[0];
  const version = next.versions.find(v => v.id === built.version.id)!;
  const rowId = day.daybreakRow?.id;
  version.rows = version.rows.map(row =>
    row.id === rowId
      ? { ...row, daybreakCallTime: row.daybreakCallTime === '09:15' ? '09:30' : '09:15' }
      : row);
  return next;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('Daily Report pay capture — trusted snapshots', () => {
  it('captures canonical crew/cast stage clocks from the live day and starter profiles', () => {
    const { project, day, report } = makeReport(seeded().project, { id: 'pay-cap' });
    const crew = day.crew[0];
    const cast = day.cast[0];

    // Live-day stage clocks (not raw stored expressions) drive the snapshot.
    const liveDay = clone(day);
    liveDay.crew[0].resolvedCall = '07:33';
    liveDay.cast[0].firstCallTime = '08:15';
    const pay = captureReportPay(project, report, liveDay);

    expect(pay.currency).toBe('USD');
    expect(pay.settings.profiles).toEqual(starterPayProfiles());
    expect(Object.keys(pay.sources)).toEqual([
      ...report.baseline.crew.map(c => `crew:${c.slotId}`),
      ...report.baseline.cast.map(c => `cast:${c.key}`),
    ]);
    expect(pay.sources[`crew:${crew.slotId}`]).toMatchObject({
      issue: 'No Budget in this project',
      stages: { call: '07:33' },
    });
    const castSource = pay.sources[`cast:${cast.key}`];
    expect(castSource.issue).toBe('No Budget in this project');
    expect(castSource.stages?.arrive).toBeTruthy();
    expect(castSource.stages?.arrival).toBe(castSource.stages?.arrive);
    // Cast's on-set anchor is the live day's first-scene call.
    expect(castSource.stages?.onSet).toBe('08:15');

    // Deep snapshot: later project settings edits never leak into captured terms.
    const project2 = clone(project);
    project2.productionInfo = {
      ...project2.productionInfo,
      paySettings: {
        profiles: starterPayProfiles().map(p => (p.id === 'crew' ? { ...p, dayMinutes: 570 } : p)),
        people: { [`crew:${crew.person.id}`]: { profileId: 'crew' } },
      },
    };
    const before = clone(pay);
    captureReportPay(project2, report, day);
    expect(pay).toEqual(before);
    const fromSettings = captureReportPay(project2, report, day);
    expect(fromSettings.settings.profiles.find(p => p.id === 'crew')?.dayMinutes).toBe(570);
    expect(fromSettings.settings.people?.[`crew:${crew.person.id}`]).toEqual({ profileId: 'crew' });
    expect(fromSettings.currency).toBe('USD');
  });

  it('does not manufacture arrival metadata when the cast stage chain has none', () => {
    const { project, day, report } = makeReport(seeded().project, { id: 'pay-no-arrival' });
    const next = clone(project);
    next.productionInfo = {
      ...next.productionInfo,
      callTimes: {
        ...next.productionInfo?.callTimes,
        categoryStages: { cast: ['pickup', 'hmua', 'costume', 'onSet'] },
      },
    };
    const pay = captureReportPay(next, report, day);
    const castKey = report.baseline.cast[0].key;
    const stages = pay.sources[`cast:${castKey}`].stages || {};
    expect(stages.arrival).toBeUndefined();
    expect(stages.arrive).toBeUndefined();
    expect(Object.keys(stages)).not.toContain('arrival');
  });

  it('Start derives pay from the folded project and ignores forged incoming pay/overrides', () => {
    const { project, day, report } = makeReport(seeded().project, { id: 'pay-start' });
    const forged = clone(report) as DailyReport;
    forged.pay = {
      currency: 'XXX',
      settings: { profiles: [] },
      sources: { 'crew:forged': { issue: 'forged' } },
    };
    forged.payOverrides = { 'crew:forged': { profileId: 'crew' } };
    const started = reducer(stateOf(project), {
      type: 'START_DAILY_REPORT',
      payload: { report: forged },
    });
    const saved = started.present.dailyReports![0];
    expect(saved.pay).toEqual(captureReportPay(project, report, day));
    expect(saved.pay?.currency).not.toBe('XXX');
    expect(saved.payOverrides).toBeUndefined();
    expect(saved.history).toBeUndefined();

    // A raw payload trying to prefill history is still rejected.
    const withHistory = clone(report) as DailyReport;
    withHistory.history = [clone(report)];
    const state = stateOf(project);
    expect(reducer(state, { type: 'START_DAILY_REPORT', payload: { report: withHistory } })).toBe(state);
  });

  it('stores only report-relevant departments and personal terms (no unrelated roster rates)', () => {
    const { project, day } = makeReport(seeded().project, { id: 'pay-min' });
    const next = clone(project);
    const crew = day.crew[0];
    const cast = day.cast[0];
    const crewDepts = [...new Set(day.crew.map(entry => entry.dept))];
    next.productionInfo = {
      ...next.productionInfo,
      paySettings: {
        profiles: starterPayProfiles(),
        departments: {
          ...Object.fromEntries(crewDepts.map(dept => [dept, 'crew'])),
          'Unrelated Department': 'cast',
        },
        people: {
          [`crew:${crew.person.id}`]: {
            profileId: 'crew',
            rate: { unit: 'hour', cents: 1111, currency: 'USD', fx: 1 },
          },
          'crew:unrelated-person': {
            profileId: 'crew',
            rate: { unit: 'day', cents: 99999, currency: 'USD', fx: 1 },
          },
          [`cast:${cast.key}`]: {
            profileId: 'cast',
            rate: { unit: 'day', cents: 2222, currency: 'USD', fx: 1 },
          },
          'cast:unrelated-cast': {
            rate: { unit: 'flat', cents: 88888, currency: 'USD', fx: 1 },
          },
        },
      },
    };
    const report = createDailyReport(next, day, {
      id: 'pay-min',
      createdAt: '2026-12-15T07:15:00.000Z',
      activeVersion: buildDays(next).version,
      activeCalendarVersion: buildDays(next).calendar,
    });
    const pay = captureReportPay(next, report, day);
    expect(pay.settings.departments).toEqual(
      Object.fromEntries(crewDepts.map(dept => [dept, 'crew'])),
    );
    expect(pay.settings.people).toEqual({
      [`crew:${crew.person.id}`]: {
        profileId: 'crew',
        rate: { unit: 'hour', cents: 1111, currency: 'USD', fx: 1 },
      },
      [`cast:${cast.key}`]: {
        profileId: 'cast',
        rate: { unit: 'day', cents: 2222, currency: 'USD', fx: 1 },
      },
    });
    expect(pay.settings.people?.['crew:unrelated-person']).toBeUndefined();
    expect(pay.settings.people?.['cast:unrelated-cast']).toBeUndefined();
    // Profiles remain the captured shared library for day exceptions.
    expect(pay.settings.profiles).toEqual(starterPayProfiles());
  });

  it('rejects cast actual writes for keys not captured in the baseline', () => {
    const { project, day, report } = makeReport(seeded().project, { id: 'pay-cast-actual' });
    let state = reducer(stateOf(project), { type: 'START_DAILY_REPORT', payload: { report } });
    const castKey = day.cast[0].key;
    const unknown = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: report.id, scope: 'cast', targetId: 'not-cast', field: 'call', value: '08:05' },
    });
    expect(unknown).toBe(state);
    const valid = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: report.id, scope: 'cast', targetId: castKey, field: 'call', value: '08:05' },
    });
    expect(valid).not.toBe(state);
    expect(valid.present.dailyReports![0].actuals.cast?.[castKey]).toEqual({ call: '08:05' });
    state = valid;
    expect(state.present.dailyReports![0].actuals.cast?.[castKey]?.call).toBe('08:05');
  });
});

describe('Daily Report pay capture — regeneration', () => {
  function startedDraft() {
    const seededBuilt = seeded();
    const flash = seededBuilt.project;
    const next = clone(flash);
    next.productionInfo = {
      ...next.productionInfo,
      paySettings: { profiles: starterPayProfiles() },
    };
    const { report } = makeReport(next, { id: 'pay-regen' });
    return { project: next, report };
  }

  it('keep preserves frozen terms + overrides/cast actuals for retained identities; fresh uses new', () => {
    const { project, report } = startedDraft();
    let state = reducer(stateOf(project), { type: 'START_DAILY_REPORT', payload: { report } });
    const started = state.present.dailyReports![0];
    const crew = report.baseline.crew[0];
    const cast = report.baseline.cast[0];
    const crewKey = `crew:${crew.slotId}`;
    const castKey = `cast:${cast.key}`;
    expect(started.pay?.sources[crewKey]?.stages?.call).toBeTruthy();
    expect(started.pay?.sources[castKey]?.stages?.arrival).toBeTruthy();

    // Record a cast actual + day override.
    state = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: report.id, scope: 'cast', targetId: cast.key, field: 'wrap', value: '19:30' },
    });
    state = reducer(state, {
      type: 'SET_REPORT_PAY_OVERRIDE',
      payload: {
        reportId: report.id,
        expectedRevision: 1,
        key: castKey,
        assignment: {
          profileId: 'cast',
          rate: { unit: 'hour', cents: 1555, currency: 'USD', fx: 1 },
        },
      },
    });
    const prior = state.present.dailyReports![0];
    expect(prior.actuals.cast?.[cast.key]).toEqual({ wrap: '19:30' });
    expect(prior.payOverrides?.[castKey]).toBeTruthy();

    // Live plan + project terms change before regenerating.
    const shifted = shiftPlan(state.present);
    const changedSettings = {
      ...clone(shifted),
      productionInfo: {
        ...shifted.productionInfo,
        paySettings: {
          profiles: starterPayProfiles().map(p => (p.id === 'cast' ? { ...p, dayMinutes: 450 } : p)),
        },
      },
    };
    const current = snapReport(changedSettings, prior);
    expect(current.baseline.generalCall).not.toBe(prior.baseline.generalCall);
    const freshExpected = captureReportPay(changedSettings, current, buildDays(changedSettings).days.find(d => d.crew.length > 0 && d.cast.length > 0) || buildDays(changedSettings).days[0]);

    const kept = reducer(stateOf(changedSettings), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    });
    const keptReport = kept.present.dailyReports![0];
    expect(keptReport.revision).toBe(2);
    // Frozen source stages/settings for retained identities.
    expect(keptReport.pay?.sources[crewKey]).toEqual(prior.pay?.sources[crewKey]);
    expect(keptReport.pay?.sources[castKey]).toEqual(prior.pay?.sources[castKey]);
    expect(keptReport.pay?.sources[castKey]?.stages?.arrival).not.toBe(freshExpected.sources[castKey]?.stages?.arrival);
    expect(keptReport.pay?.settings.profiles.find(p => p.id === 'cast')?.dayMinutes).toBe(480);
    // Overrides + cast actuals retained for the same identity on keep.
    expect(keptReport.payOverrides?.[castKey]).toEqual(prior.payOverrides?.[castKey]);
    expect(keptReport.actuals.cast?.[cast.key]).toEqual({ wrap: '19:30' });
    // Prior revision snapshot keeps its exact old shape.
    expect(keptReport.history?.[0]).toEqual((() => {
      const { history: _h, ...flat } = prior;
      return flat;
    })());

    const fresh = reducer(stateOf(changedSettings), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'fresh' },
    });
    const freshReport = fresh.present.dailyReports![0];
    expect(freshReport.revision).toBe(2);
    expect(freshReport.pay).toEqual(freshExpected);
    expect(freshReport.pay?.settings.profiles.find(p => p.id === 'cast')?.dayMinutes).toBe(450);
    expect(freshReport.payOverrides).toBeUndefined();
    expect(freshReport.actuals.cast).toBeUndefined();
    // The fresh revision's history still preserves the old captured terms.
    expect(freshReport.history?.[0].pay).toEqual(prior.pay);
    expect(freshReport.history?.[0].payOverrides).toEqual(prior.payOverrides);
    expect(freshReport.history?.[0].actuals.cast).toEqual({ [cast.key]: { wrap: '19:30' } });
  });

  it('does not transfer overrides/cast actuals or frozen terms to a different identity', () => {
    const { project, report } = startedDraft();
    let state = reducer(stateOf(project), { type: 'START_DAILY_REPORT', payload: { report } });
    const cast = report.baseline.cast[0];
    const castKey = `cast:${cast.key}`;
    state = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: report.id, scope: 'cast', targetId: cast.key, field: 'wrap', value: '19:30' },
    });
    state = reducer(state, {
      type: 'SET_REPORT_PAY_OVERRIDE',
      payload: {
        reportId: report.id,
        expectedRevision: 1,
        key: castKey,
        assignment: { profileId: 'cast' },
      },
    });
    const prior = state.present.dailyReports![0];

    // Same Board ID recycled to a different person/character name.
    const recycled = shiftPlan(clone(state.present));
    const castMemberId = cast.key;
    recycled.castMembers = recycled.castMembers.map(member =>
      member.id === castMemberId ? { ...member, name: `${member.name} (new)` } : member);
    const current = snapReport(recycled, prior);
    expect(current.baseline.cast.find(c => c.key === cast.key)?.name).not.toBe(cast.name);

    const kept = reducer(stateOf(recycled), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    });
    const next = kept.present.dailyReports![0];
    expect(next.revision).toBe(2);
    // The old cast keeps its recorded work and override under a synthetic
    // removed key; the recycled active Board ID inherits neither.
    const removed = removedReportCast(next);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ key: cast.key, name: cast.name });
    const retainedKey = removedCastAssignmentKey(removed[0]);
    expect(retainedKey).not.toBe(castKey);
    expect(next.actuals.cast).toBeUndefined();
    expect(next.actuals.removedCast?.[0].actual).toEqual({ wrap: '19:30' });
    expect(next.payOverrides?.[retainedKey]).toEqual(prior.payOverrides?.[castKey]);
    expect(next.payOverrides?.[castKey]).toBeUndefined();
    expect(next.pay?.sources[retainedKey]).toEqual(prior.pay?.sources[castKey]);
    // Re-captured fresh terms, not the recycled identity's frozen source.
    expect(next.pay?.sources[castKey]).not.toEqual(prior.pay?.sources[castKey]);
  });

  it('flags a crew-slot swap mismatch instead of attaching old terms to the new person', () => {
    const { project, report } = startedDraft();
    const member = report.baseline.crew[0];
    const crewKey = `crew:${member.slotId}`;
    const oldPersonKey = `crew:${member.personId}`;
    const nextProject = clone(project);
    nextProject.productionInfo = {
      ...nextProject.productionInfo,
      paySettings: {
        profiles: starterPayProfiles(),
        departments: { [member.dept]: 'crew' },
        people: {
          [oldPersonKey]: {
            profileId: 'crew',
            rate: { unit: 'hour', cents: 1111, currency: 'USD', fx: 1 },
          },
        },
      },
    };
    const start = makeReport(nextProject, { id: 'pay-crew-swap' });
    let state = reducer(stateOf(nextProject), { type: 'START_DAILY_REPORT', payload: { report: start.report } });
    state = reducer(state, {
      type: 'SET_REPORT_PAY_OVERRIDE',
      payload: {
        reportId: start.report.id,
        expectedRevision: 1,
        key: crewKey,
        assignment: { profileId: 'crew' },
      },
    });
    const prior = state.present.dailyReports![0];
    expect(prior.payOverrides?.[crewKey]).toBeTruthy();
    expect(prior.pay?.settings.people?.[oldPersonKey]).toBeTruthy();

    // Same slot ID, different person.
    const swapped = clone(state.present);
    const role = member.roleKey;
    const roster = swapped.crew?.[role] || [];
    swapped.crew = {
      ...swapped.crew,
      [role]: [{ ...roster[0], id: 'replacement-person', name: 'Replacement Person' }],
    };
    const current = snapReport(swapped, prior);
    const newMember = current.baseline.crew.find(crew => crew.slotId === member.slotId)!;
    expect(newMember.personId).toBe('replacement-person');
    const newPersonKey = `crew:${newMember.personId}`;

    for (const mode of ['keep', 'fresh'] as const) {
      const regenerated = reducer(stateOf(swapped), {
        type: 'REGENERATE_DAILY_REPORT',
        payload: { reportId: prior.id, expectedReport: prior, current, mode },
      });
      const next = regenerated.present.dailyReports![0];
      expect(next.revision, mode).toBe(2);
      expect(next.payOverrides?.[crewKey], mode).toBeUndefined();
      expect(next.payOverrides, mode).toBeUndefined();
      expect(next.pay?.sources[crewKey]?.issue, mode).toMatch(/mismatch/i);
      expect(next.pay?.sources[crewKey]?.rate, mode).toBeUndefined();
      expect(next.pay?.sources[crewKey], mode).not.toEqual(prior.pay?.sources[crewKey]);
      expect(next.pay?.settings.people?.[oldPersonKey], mode).toBeUndefined();
      expect(next.pay?.settings.people?.[newPersonKey], mode).toBeUndefined();
      // Stored report context stays intact in the prior revision snapshot.
      expect(next.history?.[0].pay, mode).toEqual(prior.pay);
      expect(next.history?.[0].payOverrides, mode).toEqual(prior.payOverrides);
    }
  });

  it('flags mutable cast ID reuse on keep and fresh without attaching saved terms', () => {
    const { project, report } = startedDraft();
    const cast = report.baseline.cast[0];
    const castKey = `cast:${cast.key}`;
    const personKey = `cast:${cast.key}`;
    const nextProject = clone(project);
    nextProject.productionInfo = {
      ...nextProject.productionInfo,
      paySettings: {
        profiles: starterPayProfiles(),
        people: {
          [personKey]: {
            profileId: 'cast',
            rate: { unit: 'day', cents: 2222, currency: 'USD', fx: 1 },
          },
        },
      },
    };
    const start = makeReport(nextProject, { id: 'pay-cast-reuse' });
    let state = reducer(stateOf(nextProject), { type: 'START_DAILY_REPORT', payload: { report: start.report } });
    state = reducer(state, {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: start.report.id, scope: 'cast', targetId: cast.key, field: 'wrap', value: '19:30' },
    });
    state = reducer(state, {
      type: 'SET_REPORT_PAY_OVERRIDE',
      payload: {
        reportId: start.report.id,
        expectedRevision: 1,
        key: castKey,
        assignment: {
          profileId: 'cast',
          rate: { unit: 'hour', cents: 1555, currency: 'USD', fx: 1 },
        },
      },
    });
    const prior = state.present.dailyReports![0];
    expect(prior.pay?.settings.people?.[personKey]).toBeTruthy();

    // Same mutable Board ID, different captured person name.
    const reused = shiftPlan(clone(state.present));
    reused.castMembers = reused.castMembers.map(member =>
      member.id === cast.key ? { ...member, name: `${member.name} REPLACED` } : member);
    const current = snapReport(reused, prior);
    expect(current.baseline.cast.find(c => c.key === cast.key)?.name).not.toBe(cast.name);

    for (const mode of ['keep', 'fresh'] as const) {
      const regenerated = reducer(stateOf(reused), {
        type: 'REGENERATE_DAILY_REPORT',
        payload: { reportId: prior.id, expectedReport: prior, current, mode },
      });
      const next = regenerated.present.dailyReports![0];
      expect(next.revision, mode).toBe(2);
      expect(next.actuals.cast, mode).toBeUndefined();
      expect(next.pay?.sources[castKey]?.issue, mode).toMatch(/mismatch/i);
      expect(next.pay?.sources[castKey]?.rate, mode).toBeUndefined();
      expect(next.pay?.sources[castKey]?.stages, mode).not.toEqual(prior.pay?.sources[castKey]?.stages);
      if (mode === 'keep') {
        const removed = removedReportCast(next);
        expect(removed).toHaveLength(1);
        const retainedKey = removedCastAssignmentKey(removed[0]);
        expect(next.actuals.removedCast?.[0].actual).toEqual({ wrap: '19:30' });
        expect(next.payOverrides?.[retainedKey]).toEqual(prior.payOverrides?.[castKey]);
        expect(next.payOverrides?.[castKey]).toBeUndefined();
        expect(next.pay?.settings.people?.[retainedKey]).toEqual(prior.pay?.settings.people?.[personKey]);
        expect(next.pay?.sources[retainedKey]).toEqual(prior.pay?.sources[castKey]);
      } else {
        expect(removedReportCast(next)).toEqual([]);
        expect(next.actuals.removedCast).toBeUndefined();
        expect(next.payOverrides).toBeUndefined();
      }
      expect(next.pay?.settings.people?.[personKey], mode).toBeUndefined();
      expect(next.history?.[0].pay, mode).toEqual(prior.pay);
      expect(next.history?.[0].payOverrides, mode).toEqual(prior.payOverrides);
      expect(next.history?.[0].actuals.cast, mode).toEqual({ [cast.key]: { wrap: '19:30' } });
    }
  });

  it('keep preserves stored settings context for retained identities; fresh re-captures it', () => {
    const { project } = startedDraft();
    const built = buildDays(project);
    const day = built.days.find((d: DayView) => d.crew.length > 0 && d.cast.length > 0) || built.days[0];
    const crew = day.crew[0];
    const cast = day.cast[0];
    const crewPersonKey = `crew:${crew.person.id}`;
    const castKey = `cast:${cast.key}`;
    const oldProject = clone(project);
    oldProject.productionInfo = {
      ...oldProject.productionInfo,
      paySettings: {
        profiles: starterPayProfiles(),
        departments: { [crew.dept]: 'crew' },
        people: {
          [crewPersonKey]: {
            profileId: 'crew',
            rate: { unit: 'hour', cents: 1000, currency: 'USD', fx: 1 },
          },
          [castKey]: {
            profileId: 'cast',
            rate: { unit: 'day', cents: 1500, currency: 'USD', fx: 1 },
          },
        },
      },
    };
    const start = makeReport(oldProject, { id: 'pay-context' });
    const started = reducer(stateOf(oldProject), { type: 'START_DAILY_REPORT', payload: { report: start.report } });
    const prior = started.present.dailyReports![0];
    expect(prior.pay?.settings.people?.[crewPersonKey]?.rate?.cents).toBe(1000);

    const changed = shiftPlan(clone(started.present));
    changed.productionInfo = {
      ...changed.productionInfo,
      paySettings: {
        profiles: starterPayProfiles().map(p => (p.id === 'cast' ? { ...p, dayMinutes: 450 } : p)),
        departments: { [crew.dept]: 'cast' },
        people: {
          [crewPersonKey]: {
            profileId: 'crew',
            rate: { unit: 'hour', cents: 2000, currency: 'USD', fx: 1 },
          },
          [castKey]: {
            profileId: 'cast',
            rate: { unit: 'day', cents: 2500, currency: 'USD', fx: 1 },
          },
        },
      },
    };
    const current = snapReport(changed, prior);
    const kept = reducer(stateOf(changed), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'keep' },
    }).present.dailyReports![0];
    expect(kept.pay?.settings.departments).toEqual({ [crew.dept]: 'crew' });
    expect(kept.pay?.settings.people).toEqual(prior.pay?.settings.people);
    expect(kept.pay?.settings.profiles).toEqual(prior.pay?.settings.profiles);
    expect(kept.pay?.sources).toEqual(prior.pay?.sources);
    expect(kept.history?.[0].pay).toEqual(prior.pay);

    const fresh = reducer(stateOf(changed), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: prior.id, expectedReport: prior, current, mode: 'fresh' },
    }).present.dailyReports![0];
    expect(fresh.pay?.settings.departments).toEqual({ [crew.dept]: 'cast' });
    expect(fresh.pay?.settings.people?.[crewPersonKey]?.rate?.cents).toBe(2000);
    expect(fresh.pay?.settings.people?.[castKey]?.rate?.cents).toBe(2500);
    expect(fresh.pay?.settings.profiles.find(p => p.id === 'cast')?.dayMinutes).toBe(450);
    expect(fresh.pay?.sources[`crew:${crew.slotId}`]).not.toEqual(prior.pay?.sources[`crew:${crew.slotId}`]);
    expect(fresh.history?.[0].pay).toEqual(prior.pay);
  });

  it('adds no pay fields to pre-Wave-3 history snapshots on keep', () => {
    const { project, report } = startedDraft();
    let state = reducer(stateOf(project), { type: 'START_DAILY_REPORT', payload: { report } });
    const currentDraft = state.present.dailyReports![0];
    // Downgrade stored report to the pre-Wave-3 shape (no pay/overrides/cast actuals).
    const legacy: DailyReport = clone(currentDraft);
    delete legacy.pay;
    delete legacy.payOverrides;
    delete legacy.actuals.cast;
    const legacyProject = { ...state.present, dailyReports: [legacy] };
    const shifted = shiftPlan(legacyProject);
    const current = snapReport(shifted, legacy);
    const regenerated = reducer(stateOf(shifted), {
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: legacy.id, expectedReport: legacy, current, mode: 'keep' },
    });
    const next = regenerated.present.dailyReports![0];
    expect(next.revision).toBe(2);
    expect(next.pay).toBeDefined();
    expect(next.payOverrides).toBeUndefined();
    expect(next.actuals.cast).toBeUndefined();
    expect(next.history).toHaveLength(1);
    expect(next.history![0]).toEqual(legacy);
    expect('pay' in next.history![0]).toBe(false);
    expect('payOverrides' in next.history![0]).toBe(false);
    expect('cast' in next.history![0].actuals).toBe(false);
  });
});

describe('pay settings validation on broad project actions', () => {
  const stateOf = (): State => ({
    past: [], present: makeBlankProject('Pay Settings Guard'), future: [], _batchDepth: 0,
  });

  it('refuses invalid paySettings and malformed UPDATE_PROJECT payloads', () => {
    const state = stateOf();
    const bad = { profiles: 'bad' };
    expect(reducer(state, {
      type: 'UPDATE_PROJECT',
      payload: { productionInfo: { ...(state.present.productionInfo || {}), paySettings: bad } } as any,
    })).toBe(state);
    expect(reducer(state, {
      type: 'SET_PRODUCTION_INFO',
      payload: { paySettings: bad } as any,
    })).toBe(state);
    expect(reducer(state, { type: 'UPDATE_PROJECT', payload: null as any })).toBe(state);
    expect(reducer(state, { type: 'UPDATE_PROJECT', payload: { title: 'Still OK' } }).present.title).toBe('Still OK');
  });
});
