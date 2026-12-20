import { describe, expect, it, vi } from 'vitest';
import type { Project, Scene } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { makeBudgetAccount, makeBudgetCategory, makeBudgetLine, makeBudgetVersion } from '../budget/model';
import { computeScheduleQuantities } from '../budget/scheduleSync';
import { VioletSession, type VioletDeps } from '../violet/session';
import { findDay, snapshotSchedule } from '../violet/project';
import type { VioletScope } from '../violet/types';

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function makeFixture(): Project {
  const p = makeBlankProject('Violet Explanations');
  p.calendarVersions[0].productionStart = '2026-12-21';
  p.castMembers = [
    { id: '1', name: 'MARA', performer: 'Ada One', rate: '£600/day', per: 'Day' },
    { id: '2', name: 'GEORGE', performer: 'Ben Two', rate: '$400/day', per: 'Day' },
    { id: '3', name: 'MARY', rate: '450', per: 'day' },
    { id: '4', name: 'NO RATE' },
    { id: '5', name: 'REDACTED', rate: '[redacted]', per: 'day' },
    { id: '6', name: 'WEEKLY', rate: 'GBP 2000', per: 'week' },
  ];
  p.scenes = [
    createBlankScene({ id: 's1', sceneNumber: '1', intExt: 'EXT', dayNight: 'NIGHT', set: 'ROOFTOP', description: 'Exterior night', cast: '1,2', props: 'GUN', location: 'STAGE A' }),
    createBlankScene({ id: 's2', sceneNumber: '2', intExt: 'INT', dayNight: 'DAY', set: 'STAGE', description: 'Interior day', cast: '1', props: 'HAT', location: 'STAGE B' }),
    createBlankScene({ id: 's4', sceneNumber: '4', intExt: 'EXT', dayNight: 'DAY', set: 'PARK', description: 'Day exterior', cast: '2', props: '', location: 'STAGE C' }),
  ] as Scene[];
  const pinned = p.versions[0].rows[0];
  p.versions[0].rows = [
    pinned,
    { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1', estimatedDuration: 120 } as never,
    { id: 'db1', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '07:30' } as never,
    { id: 'r2', type: 'SCENE', containerId: 1, order: 3, sceneId: 's2', estimatedDuration: 90 } as never,
    { id: 'db2', type: 'DAYBREAK', containerId: 1, order: 4, daybreakCallTime: '08:00' } as never,
    { id: 'r3', type: 'SCENE', containerId: 1, order: 5, sceneId: 's4', estimatedDuration: 60 } as never,
    { id: 'db3', type: 'DAYBREAK', containerId: 1, order: 6, daybreakCallTime: '09:00' } as never,
  ];
  p.crew = {
    director: [{ id: 'c1', name: 'DIRECTOR ONE' }],
    cameraOperator: [{ id: 'c2', name: 'CAM TWO' }],
    artDirector: [{ id: 'c3', name: 'ART THREE' }],
  };
  p.crewTemplate = {
    slots: [
      { id: 'slot1', role: 'director', personId: 'c1' },
      { id: 'slot2', role: 'cameraOperator', personId: 'c2', callTime: '+15m' },
      { id: 'slot3', role: 'artDirector', personId: 'c3', noCall: true },
    ],
    departmentPrecalls: { Camera: '-30m' },
  };
  p.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
  const category = makeBudgetCategory({ id: 'cat1', name: 'Production', group: 'btl' });
  const account = makeBudgetAccount({ id: 'acc1', categoryId: 'cat1', name: 'Camera' });
  p.budget.categories = [category];
  p.budget.accounts = [account];
  p.budget.versions[0].lines = [
    makeBudgetLine({ id: 'line2', accountId: 'acc1', description: 'Location days', qty: 2, unit: 'unit-day', rateCents: 50000, multiplier: 1, sort: 0 }),
    makeBudgetLine({ id: 'line3', accountId: 'acc1', description: 'Camera days', qty: 4, unit: 'unit-day', rateCents: 10000, multiplier: 1, qtyFormula: '@line2.Qty * 2', sort: 1 }),
    makeBudgetLine({ id: 'line4', accountId: 'acc1', description: 'Broken line', qty: 1, unit: 'unit-day', rateCents: 100, multiplier: 1, rateFormula: '@missing.Rate + 1', sort: 2 }),
    makeBudgetLine({ id: 'line5', accountId: 'acc1', description: 'Shoot days line', qty: 99, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 3, source: { kind: 'shootDays' } }),
  ];
  // Element call override on Day 2 and a draft daily report with captured actuals.
  const snap = snapshotSchedule(p);
  const day2 = findDay(snap, '2026-12-22');
  if (day2?.daybreakRow && day2.meta.productionDayId == null) {
    p.versions[0].rows = p.versions[0].rows.map(row => row.id === day2.daybreakRow!.id
      ? { ...row, daybreakMeta: { ...(row.daybreakMeta || {}), elementCalls: { cast: { '1': { hmua: '05:30' } } } } } as never
      : row);
  }
  (p as unknown as { dailyReports: unknown[] }).dailyReports = [{
    id: 'dr1', status: 'draft', revision: 1, createdAt: '2026-12-21T10:00:00Z',
    source: {
      scheduleVersionId: p.activeVersionId, calendarVersionId: p.activeCalendarVersionId,
      sectionIndex: day2?.sectionIndex ?? 2, date: '2026-12-22', dayLabel: day2?.label || 'Day 2',
    },
    baseline: {
      dayLabel: 'Day 2', date: '2026-12-22', chronoDay: 2, generalCall: '07:30', plannedWrap: '', firstCall: '07:30',
      breaks: [], crew: [], cast: [], elements: [], scenes: [], locations: { keys: [] },
    },
    actuals: { day: { call: '08:15', wrap: '19:30' } },
  }];
  return p;
}

function harness(project: Project) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  let dispatchCount = 0;
  const clock = { now: NOW };
  const scope: VioletScope = {
    key: 'explain:sched:cal:schedule', projectId: project.id, projectTitle: project.title,
    scheduleVersionId: project.activeVersionId, scheduleVersionName: project.versions[0].name,
    calendarVersionId: project.activeCalendarVersionId, calendarVersionName: project.calendarVersions[0].name,
    activeTab: 'schedule', now: NOW.getTime(), readOnly: false, canEdit: true, shared: false,
  };
  const deps: VioletDeps = {
    now: () => clock.now,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => { dispatchCount += 1; state = reducer(state as never, action) as never; },
    navigate: vi.fn(),
  };
  return { session: new VioletSession(deps), get project() { return (state as { present: Project }).present; }, get dispatchCount() { return dispatchCount; } };
}

describe('Violet — calls, crew and schedule explanations (RM-500)', () => {
  it('explains element call chains with overrides and department calls', () => {
    const h = harness(makeFixture());
    const why = h.session.send("Why is cast 1's call 05:30 on Day 2?");
    expect(why.kind).toBe('answer');
    expect(why.text).toContain('5:30 AM');
    expect(why.card?.kind).toBe('sequence');
    if (why.card?.kind === 'sequence') {
      expect(why.card.steps.join(' | ')).toContain('HMU: 5:30 AM · override 05:30');
      expect(why.card.notes?.join(' ')).toContain('Stored overrides');
    }
    const mismatch = h.session.send("Why is cast 1's call 06:45 on Day 2?");
    expect(mismatch.kind).toBe('answer');
    expect(mismatch.text).toContain('does not include 6:45 AM');
    if (mismatch.card?.kind === 'sequence') expect(mismatch.card.warnings?.join(' ')).toContain('No computed stage resolves to 6:45 AM');

    const dept = h.session.send('When does the camera department start on Day 2?');
    expect(dept.kind).toBe('answer');
    expect(dept.text).toContain('Camera department starts at');
    expect(dept.card?.kind).toBe('record');
    if (dept.card?.kind === 'record') {
      expect(dept.card.facts.find(f => f.id === 'dept')?.value).toBe('Camera');
      expect(dept.card.facts.find(f => f.id === 'expr')?.value).toBe('-30m');
    }
    const noDay = harness(makeFixture()).session.send("Why is cast 1's call 05:30?");
    expect(noDay.kind).toBe('invalid');
    expect(noDay.text).toContain('Which day?');
    const recentDay = h.session.send("Why is cast 1's call 05:30?");
    expect(recentDay.kind).toBe('answer');
    expect(recentDay.text).toContain('5:30 AM');
    expect(h.dispatchCount).toBe(0);
  });

  it('reports scheduled vs captured actual timing, longest days, earliest calls, precalls, overrides and gaps', () => {
    const h = harness(makeFixture());
    const timing = h.session.send('How long is Day 2?');
    expect(timing.kind).toBe('answer');
    expect(timing.text).toContain('scheduled span');
    expect(timing.text).toContain('Captured actual: 8:15 AM–7:30 PM');
    expect(timing.card?.kind).toBe('record');
    if (timing.card?.kind === 'record') {
      expect(timing.card.facts.find(f => f.id === 'actualSource')?.value).toContain('Draft');
    }
    const day1 = h.session.send('How long is Day 1?');
    expect(day1.text).toContain('not captured');
    expect(day1.text).not.toContain('0 min');

    const longest = h.session.send('Which day is the longest?');
    expect(longest.kind).toBe('answer');
    expect(longest.card?.kind).toBe('collection');
    expect(longest.text).toMatch(/longest scheduled day/);

    const earliest = h.session.send('What is the earliest call on Day 2?');
    expect(earliest.kind).toBe('answer');
    expect(earliest.text).toContain('4:00 AM');
    expect(earliest.text).toContain('1. MARA');
    if (earliest.card?.kind === 'collection') expect(earliest.card.table.total).toBeGreaterThan(0);

    const precalls = h.session.send('Show precalls for Day 2');
    expect(precalls.kind).toBe('answer');
    expect(precalls.card?.kind).toBe('collection');
    if (precalls.card?.kind === 'collection') {
      expect(precalls.card.table.rows.some(row => row.cells.dept === 'Camera' && row.cells.expr === '-30m')).toBe(true);
    }
    const overrides = h.session.send('What are the call overrides on Day 2?');
    expect(overrides.kind).toBe('answer');
    if (overrides.card?.kind === 'collection') {
      expect(overrides.card.table.rows.some(row => row.cells.kind === 'Element call' && row.cells.expr === '05:30')).toBe(true);
      expect(overrides.card.table.rows.some(row => row.cells.kind === 'Crew call' && row.cells.expr === '+15m')).toBe(true);
    }
    const crew = h.session.send('Show crew calls for Day 2');
    expect(crew.kind).toBe('answer');
    expect(crew.text).toContain('2 crew calls');
    expect(crew.text).toContain('1 deliberate no-call slot');
    if (crew.card?.kind === 'collection') {
      const noCall = crew.card.table.rows.find(row => row.cells.crew === 'ART THREE');
      expect(noCall?.cells.call).toBe('No call');
    }
    const workload = h.session.send('Crew workload');
    expect(workload.kind).toBe('answer');
    expect(workload.card?.kind).toBe('collection');

    const noEmpty = h.session.send('Which shoot days have no scenes?');
    expect(noEmpty.kind).toBe('answer');
    expect(noEmpty.text).toContain('No empty shoot days');
    const p2 = makeFixture();
    p2.versions[0].rows = p2.versions[0].rows.filter(row => row.id !== 'r3');
    const emptyFixture = harness(p2);
    const empty = emptyFixture.session.send('Which shoot days have no scenes?');
    expect(empty.kind).toBe('answer');
    expect(empty.text).toContain('have no scenes');
    expect(empty.card?.kind).toBe('collection');
    expect(h.dispatchCount + emptyFixture.dispatchCount).toBe(0);
  });

  it('computes turnaround, company moves and catches missing timing/location evidence', () => {
    const h = harness(makeFixture());
    const turn = h.session.send('What is the turnaround between Day 1 and Day 2?');
    expect(turn.kind).toBe('answer');
    expect(turn.text).toContain('turnaround');
    expect(turn.card?.kind).toBe('record');
    if (turn.card?.kind === 'record') {
      expect(turn.card.facts.find(f => f.id === 'turnaround')?.value).toMatch(/\d/);
    }
    const move = h.session.send('Is there a company move between Day 1 and Day 2?');
    expect(move.kind).toBe('answer');
    expect(move.text).toContain('Yes — company move');
    const moves = h.session.send('Company moves');
    expect(moves.kind).toBe('answer');
    expect(moves.card?.kind).toBe('collection');
    if (moves.card?.kind === 'collection') expect(moves.card.table.total).toBe(2);

    const p2 = makeFixture();
    p2.scenes = p2.scenes.map(scene => ({ ...scene, location: '' }));
    const missingLoc = harness(p2).session.send('Is there a company move between Day 1 and Day 2?');
    expect(missingLoc.kind).toBe('unavailable');
    expect(missingLoc.text).toContain('Location data is missing');
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet — rates, budget dependencies and errors (RM-501)', () => {
  it('compares only matching currency/unit rates and shows excluded records', () => {
    const h = harness(makeFixture());
    const above = h.session.send('Who works 2026-12-21 above £500/day?');
    expect(above.kind).toBe('answer');
    expect(above.text).toContain('1 of 2 cast working Day 1 · Monday, December 21, 2026 are above GBP 500 per day');
    expect(above.card?.kind).toBe('collection');
    if (above.card?.kind === 'collection') {
      expect(above.card.table.rows.map(row => row.cells.cast)).toEqual(['MARA']);
      expect(above.card.table.rows[0].cells.rate).toContain('GBP 600 per day');
      expect(above.card.notes?.join(' ')).toContain('GEORGE — Currency is USD, not GBP');
    }
    const friday = h.session.send('Who works Friday above £500/day?');
    expect(friday.kind).toBe('answer');
    expect(friday.text).toContain('No shoot is scheduled');

    const rank = h.session.send('Rank cast rates per day');
    expect(rank.kind).toBe('answer');
    expect(rank.text).toContain('Highest USD rate per day: 450 — MARY');
    expect(rank.card?.kind).toBe('collection');
    if (rank.card?.kind === 'collection') {
      expect(rank.card.table.rows.map(row => row.cells.cast)).toEqual(['MARY', 'GEORGE']);
      expect(rank.card.table.rows[0].cells.source).toContain('project base');
      expect(rank.card.notes?.join(' ')).toContain('Excluded (4)');
    }
    const unranked = h.session.send('Show cast rates');
    expect(unranked.card?.kind).toBe('collection');
    if (unranked.card?.kind === 'collection') expect(unranked.card.table.total).toBe(6);

    const missing = h.session.send('Who is missing a rate?');
    expect(missing.kind).toBe('answer');
    expect(missing.text).toContain('2 of 6 cast have no usable rate');
    if (missing.card?.kind === 'collection') {
      expect(missing.card.table.rows.map(row => row.cells.cast).sort()).toEqual(['NO RATE', 'REDACTED']);
    }
    expect(h.dispatchCount).toBe(0);
  });

  it('explains budget formula dependencies, formula errors and stale quantities', () => {
    const h = harness(makeFixture());
    const dep = h.session.send('What does Camera days depend on?');
    expect(dep.kind).toBe('answer');
    expect(dep.text).toContain('uses 1 formula, references 1 other line');
    expect(dep.card?.kind).toBe('record');
    if (dep.card?.kind === 'record') {
      const refs = dep.card.facts.find(f => f.id === 'references')?.value || '';
      expect(refs).toContain('Location days');
    }
    const feeds = h.session.send('What depends on Location days?');
    expect(feeds.kind).toBe('answer');
    expect(feeds.text).toContain('feeds 1 dependent formula');
    if (feeds.card?.kind === 'record') {
      expect(feeds.card.facts.find(f => f.id === 'dependents')?.value).toContain('Camera days');
    }
    const issues = h.session.send('Show budget formula errors');
    expect(issues.kind).toBe('answer');
    expect(issues.text).toContain('budget issue');
    expect(issues.text).toContain('totals are incomplete');
    expect(issues.card?.kind).toBe('collection');
    if (issues.card?.kind === 'collection') {
      expect(issues.card.table.rows.some(row => row.cells.label === 'Broken line')).toBe(true);
      expect(issues.card.warnings?.join(' ')).toContain('Totals are incomplete');
    }
    const stale = h.session.send('Which budget lines have stale quantities?');
    expect(stale.kind).toBe('answer');
    expect(stale.text).toContain('need review against the active schedule');
    expect(stale.card?.kind).toBe('collection');
    if (stale.card?.kind === 'collection') {
      expect(stale.card.table.rows.some(row => row.cells.line === 'Shoot days line' && row.cells.schedule === '3')).toBe(true);
    }
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet — comparisons and production health checks (RM-502)', () => {
  it('compares days, schedule versions and budget versions by stable keys', () => {
    const p = makeFixture();
    const v2 = { ...p.versions[0], id: 'ver2', name: 'v02', rows: p.versions[0].rows.map(row => row.id === 'db1' ? { ...row, daybreakCallTime: '06:30' } as never : row) };
    p.versions.push(v2);
    const bv2 = makeBudgetVersion({
      id: 'bv2', name: 'v02',
      lines: p.budget!.versions[0].lines.map(line => line.id === 'line2' ? { ...line, rateCents: 60000 } : line),
    });
    p.budget!.versions.push(bv2);
    const h = harness(p);

    const days = h.session.send('Compare Day 1 and Day 2');
    expect(days.kind).toBe('answer');
    expect(days.text).toContain('Compared');
    expect(days.card?.kind).toBe('collection');
    if (days.card?.kind === 'collection') {
      expect(days.card.table.rows.find(row => row.cells.metric === 'Scenes')).toBeTruthy();
      expect(days.card.notes?.join(' ')).toContain('active schedule version');
    }
    const schedule = h.session.send('Compare schedule versions v01 and v02');
    expect(schedule.kind).toBe('answer');
    expect(schedule.text).toContain('changed');
    expect(schedule.card?.kind).toBe('collection');
    if (schedule.card?.kind === 'collection') {
      expect(schedule.card.table.rows.some(row => row.cells.state === 'changed' && row.cells.change.includes('Call'))).toBe(true);
    }
    const budget = h.session.send('Compare budget versions v01 and v02');
    expect(budget.kind).toBe('answer');
    expect(budget.text).toContain('v01 net');
    expect(budget.card?.kind).toBe('collection');
    if (budget.card?.kind === 'collection') {
      expect(budget.card.table.rows.some(row => row.cells.line === 'Location days' && row.cells.state === 'changed')).toBe(true);
    }
    const missingNames = h.session.send('Compare schedule versions');
    expect(missingNames.kind).toBe('unavailable');
    expect(missingNames.details?.join(' ')).toContain('v01');
    expect(h.dispatchCount).toBe(0);
  });

  it('ranks pre-dawn calls correctly, includes non-cast element chains and handles overnight turnaround', () => {
    const p = makeFixture();
    p.crewTemplate = {
      ...p.crewTemplate,
      slots: (p.crewTemplate?.slots || []).map(slot => slot.role === 'cameraOperator' ? { ...slot, callTime: '03:00' } : slot),
    };
    const h = harness(p);
    const early = h.session.send('What is the earliest call on Day 2?');
    expect(early.kind).toBe('answer');
    expect(early.text).toContain('3:00 AM');
    expect(early.text).toContain('CAM TWO');

    // Non-cast element chain override is also an earliest-call candidate.
    const props = makeFixture();
    props.productionInfo = { ...(props.productionInfo || {}), callTimes: { categoryStages: { props: ['arrive', 'onSet'] } } } as never;
    props.breakdownElements = { ...(props.breakdownElements || {}), props: [{ id: 'GUN', name: 'GUN', boardId: '1' }] } as never;
    props.scenes = props.scenes.map(scene => scene.id === 's1' ? { ...scene, props: 'GUN' } : scene);
    const snap = snapshotSchedule(props);
    const day1 = findDay(snap, '2026-12-21')!;
    props.versions[0].rows = props.versions[0].rows.map(row => row.id === day1.daybreakRow!.id
      ? {
          ...row,
          daybreakMeta: {
            ...(row.daybreakMeta || {}),
            elementCalls: {
              ...((row.daybreakMeta || {}).elementCalls || {}),
              props: { GUN: { arrive: '02:00' } },
            },
          },
        } as never
      : row);
    const propEarly = harness(props).session.send('What is the earliest call on Day 1?');
    expect(propEarly.kind).toBe('answer');
    expect(propEarly.text).toContain('2:00 AM');

    // Overnight Day 1 wrap (22:00 + 5h = 03:00) to Day 2 08:00 call is 5h.
    const overnight = makeFixture();
    overnight.versions[0].rows = overnight.versions[0].rows.map(row => {
      if (row.id === overnight.versions[0].rows[0].id) return { ...row, daybreakCallTime: '22:00' } as never;
      if (row.id === 'r1') return { ...row, estimatedDuration: 300 } as never;
      if (row.id === 'db1') return { ...row, daybreakCallTime: '08:00' } as never;
      return row;
    });
    const oh = harness(overnight);
    const timing = oh.session.send('How long is Day 1?');
    expect(timing.text).toContain('5h');
    const turn = oh.session.send('What is the turnaround between Day 1 and Day 2?');
    expect(turn.kind).toBe('answer');
    expect(turn.text).toContain('= 5h turnaround');
    expect(turn.card?.kind).toBe('record');
    if (turn.card?.kind === 'record') expect(turn.card.facts.find(f => f.id === 'from')?.value).toContain('next day');
    expect(h.dispatchCount + oh.dispatchCount).toBe(0);
  });

  it('detects scene reorders and day-detail changes between schedule versions', () => {
    const p = makeFixture();
    const rowById = new Map(p.versions[0].rows.map(row => [row.id, row]));
    const pinned = p.versions[0].rows[0];
    const r1 = rowById.get('r1')!;
    const r2 = rowById.get('r2')!;
    const db1 = rowById.get('db1')!;
    const r3 = rowById.get('r3')!;
    const db2 = rowById.get('db2')!;
    const db3 = rowById.get('db3')!;
    p.versions[0].rows = [
      pinned,
      { ...r1, order: 1 } as never,
      { ...r2, order: 2 } as never,
      { ...db1, order: 3 } as never,
      { ...r3, order: 4 } as never,
      { ...db2, order: 5 } as never,
      { ...db3, order: 6 } as never,
    ];
    const reordered = {
      ...p.versions[0],
      id: 'ver-reorder',
      name: 'v02',
      rows: p.versions[0].rows.map(row => row.id === 'r1' ? { ...row, order: 2 } as never : row.id === 'r2' ? { ...row, order: 1 } as never : row),
    };
    p.versions.push(reordered);
    const h = harness(p);
    const reorder = h.session.send('Compare schedule versions v01 and v02');
    expect(reorder.kind).toBe('answer');
    expect(reorder.text).toContain('1 changed');
    if (reorder.card?.kind === 'collection') {
      const row = reorder.card.table.rows.find(candidate => candidate.cells.state === 'changed');
      expect(row?.cells.change).toContain('Scene order');
    }

    const p2 = makeFixture();
    const p2Rows = p2.versions[0].rows;
    const day1Row = p2Rows.find(row => row.id === p2Rows[0].id)!;
    const metaVersion = {
      ...p2.versions[0],
      id: 'ver-meta',
      name: 'v02',
      rows: p2Rows.map(row => row.id === day1Row.id
        ? { ...row, daybreakMeta: { ...(row.daybreakMeta || {}), departmentPrecalls: { Camera: '-45m' } } } as never
        : row),
    };
    p2.versions.push(metaVersion);
    const meta = harness(p2).session.send('Compare schedule versions v01 and v02');
    expect(meta.kind).toBe('answer');
    if (meta.card?.kind === 'collection') {
      const row = meta.card.table.rows.find(candidate => candidate.cells.state === 'changed');
      expect(row?.cells.change).toContain('Day details changed');
    }
  });

  it('treats at least inclusively and excludes rate ranges and non-comparable currencies', () => {
    const h = harness(makeFixture());
    const atLeast = h.session.send('Who works Day 1 at least £600/day?');
    expect(atLeast.kind).toBe('answer');
    expect(atLeast.text).toContain('1 of 2 cast working Day 1');
    expect(atLeast.text).toContain('are at least GBP 600 per day');
    if (atLeast.card?.kind === 'collection') expect(atLeast.card.table.rows.map(row => row.cells.cast)).toEqual(['MARA']);
    const above = h.session.send('Who works Day 1 above £600/day?');
    expect(above.kind).toBe('answer');
    expect(above.text).toContain('0 of 2 cast working Day 1');

    const range = makeFixture();
    range.castMembers.push({ id: '7', name: 'RANGE', rate: '£500–600/day', per: 'Day' });
    const missing = harness(range).session.send('Who is missing a rate?');
    expect(missing.kind).toBe('answer');
    if (missing.card?.kind === 'collection') {
      const row = missing.card.table.rows.find(candidate => candidate.cells.cast === 'RANGE');
      expect(row?.cells.reason).toContain('range');
    }

    const noBudget = makeFixture();
    delete (noBudget as unknown as { budget?: unknown }).budget;
    noBudget.castMembers = [
      { id: '1', name: 'ALPHA', rate: '£600/day', per: 'Day' },
      { id: '2', name: 'BETA', rate: '£700/day', per: 'Day' },
    ];
    const ranked = harness(noBudget).session.send('Rank cast rates per day');
    expect(ranked.kind).toBe('answer');
    expect(ranked.text).toContain('Highest GBP rate per day: 700 — BETA');
    const mixed = makeFixture();
    delete (mixed as unknown as { budget?: unknown }).budget;
    mixed.castMembers = [
      { id: '1', name: 'ALPHA', rate: '£600/day', per: 'Day' },
      { id: '2', name: 'BETA', rate: '$700/day', per: 'Day' },
    ];
    const ambiguous = harness(mixed).session.send('Rank cast rates per day');
    expect(ambiguous.kind).toBe('invalid');
    expect(ambiguous.text).toContain('Say which currency');
    const chosen = harness(mixed).session.send('Rank cast rates in GBP per day');
    expect(chosen.kind).toBe('answer');
    expect(chosen.text).toContain('Highest GBP rate per day: 600 — ALPHA');
  });

  it('does not show a numeric delta across budget currencies and adds review actions to health', () => {
    const p = makeFixture();
    const eur = makeBudgetVersion({
      id: 'bv-eur',
      name: 'v02',
      settings: { currency: 'EUR', currencySymbol: '€' },
      lines: p.budget!.versions[0].lines.map(line => line.id === 'line2' ? { ...line, rateCents: 60000 } : line),
    });
    p.budget!.versions.push(eur);
    const budget = harness(p).session.send('Compare budget versions v01 and v02');
    expect(budget.kind).toBe('answer');
    if (budget.card?.kind === 'collection') {
      const row = budget.card.table.rows.find(candidate => candidate.cells.line === 'Location days');
      expect(row?.cells.delta).toBe('—');
    }
    expect(budget.card?.warnings?.join(' ')).toContain('different currencies');

    const health = harness(makeFixture()).session.send('Check Day 1');
    expect(health.card?.kind).toBe('checklist');
    expect(health.card?.actions?.map(action => action.label)).toContain('Review budget');
    const missingDay = harness(makeFixture()).session.send('Check 2026-12-25');
    expect(missingDay.card?.kind).toBe('checklist');
    expect(missingDay.card?.actions?.map(action => action.label)).toEqual(expect.arrayContaining(['Review schedule', 'Review breakdown']));

    const grammar = harness(makeFixture());
    const longest = grammar.session.send('What is the longest day?');
    expect(longest.kind).toBe('answer');
    expect(longest.text).toContain('longest scheduled day');
    const crew = grammar.session.send('Show me crew calls for Day 2');
    expect(crew.kind).toBe('answer');
    expect(crew.text).toContain('crew calls on Day 2');
    const precalls = grammar.session.send('Show me precalls for Day 2');
    expect(precalls.kind).toBe('answer');
    expect(precalls.card?.kind).toBe('collection');
    expect(harness(makeFixture()).dispatchCount).toBe(0);
  });

  it('runs evidence-explicit health checklists and never claims ready on partial evidence', () => {
    const h = harness(makeFixture());
    const notReady = h.session.send('Check Day 1');
    expect(notReady.kind).toBe('answer');
    expect(notReady.text).toContain('Not ready');
    expect(notReady.card?.kind).toBe('checklist');
    if (notReady.card?.kind === 'checklist') {
      expect(notReady.card.items.some(item => item.id === 'budget' && !item.ok)).toBe(true);
      expect(notReady.card.items.some(item => item.id === 'breakdown' && item.ok)).toBe(true);
    }
    const missingDay = h.session.send('Check 2026-12-25');
    expect(missingDay.kind).toBe('answer');
    expect(missingDay.text).toContain('Not ready');
    expect(missingDay.text).toContain('missing');
    if (missingDay.card?.kind === 'checklist') {
      expect(missingDay.card.items.some(item => item.label === 'Shoot day' && !item.ok)).toBe(true);
      expect(missingDay.card.items.some(item => item.detail.startsWith('Skipped'))).toBe(true);
    }
    const broken = h.session.send('Which links are broken?');
    expect(broken.kind).toBe('answer');
    expect(broken.text).toContain('No broken links');

    // Healthy fixture: complete scenes, resolved crew calls, no links, clean budget.
    const healthy = makeFixture();
    healthy.scenes = healthy.scenes.map(scene => ({
      ...scene, intExt: 'EXT', dayNight: 'DAY', set: 'STAGE', location: 'STAGE A', cast: scene.cast || '1',
    }));
    healthy.crewTemplate = {
      slots: [{ id: 'slot1', role: 'director', personId: 'c1' }],
    };
    healthy.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
    const quantities = computeScheduleQuantities(healthy);
    healthy.budget.categories = [makeBudgetCategory({ id: 'hcat', name: 'Production', group: 'btl' })];
    healthy.budget.accounts = [makeBudgetAccount({ id: 'hacc', categoryId: 'hcat', name: 'Schedule' })];
    healthy.budget.versions[0].lines = [
      makeBudgetLine({ id: 'h1', accountId: 'hacc', description: 'Shoot days', qty: quantities.shootDays, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 0, source: { kind: 'shootDays' } }),
      makeBudgetLine({ id: 'h2', accountId: 'hacc', description: 'Director', qty: quantities.crewPersonDays['director\u0000c1'] || 0, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 1, source: { kind: 'crewRole', roleKey: 'director', personId: 'c1' } }),
      makeBudgetLine({ id: 'h3', accountId: 'hacc', description: 'Cast 1', qty: quantities.castDays['1'] || 0, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 2, source: { kind: 'cast', castId: '1' } }),
      makeBudgetLine({ id: 'h4', accountId: 'hacc', description: 'Cast 2', qty: quantities.castDays['2'] || 0, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 3, source: { kind: 'cast', castId: '2' } }),
    ];
    healthy.links = [];
    const healthyCheck = harness(healthy).session.send('Are we ready for tomorrow?');
    expect(healthyCheck.kind).toBe('answer');
    expect(healthyCheck.text).toContain('Ready — all');
    expect(healthyCheck.card?.kind).toBe('checklist');
    if (healthyCheck.card?.kind === 'checklist') {
      expect(healthyCheck.card.items.every(item => item.ok)).toBe(true);
    }
    expect(h.dispatchCount).toBe(0);
  });
});
