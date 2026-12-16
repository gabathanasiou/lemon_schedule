import { describe, it, expect } from 'vitest';
import { reducer, type Action, type State } from '../reducer';
import type { BudgetVersion, DailyReport, Project } from '../../types';
import { activeBudgetVersion, makeBudgetLine } from '../../lib/budget/model';
import { featureBudget } from '../../lib/budget/templates';
import { budgetPayRates } from '../../lib/dailyReportRates';
import { starterPayProfiles } from '../../lib/payProfiles';
import { castPayKey, castPayLineKey, isStaleCastPayLine, reconcileCastPayIdentity } from '../../lib/payCastIdentity';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

function apply(state: State, action: Action): State {
  return reducer(state, action);
}

function makeProject(): Project {
  const budget = featureBudget();
  const accountId = budget.accounts.find(a => a.number === '1400')!.id;
  const version = activeBudgetVersion(budget)!;
  version.lines = [
    makeBudgetLine({
      id: 'line-george',
      accountId,
      description: 'GEORGE — Lead',
      kind: 'labor',
      qty: 4,
      unit: 'unit-day',
      rateCents: 50000,
      source: { kind: 'cast', castId: '1' },
      sort: 0,
    }),
    makeBudgetLine({
      id: 'line-mary',
      accountId,
      description: 'MARY — Lead',
      kind: 'labor',
      qty: 3,
      unit: 'unit-day',
      rateCents: 40000,
      source: { kind: 'cast', castId: '2' },
      sort: 1,
    }),
  ];

  const capturedPay = {
    currency: 'GBP',
    settings: {
      profiles: starterPayProfiles(),
      people: {
        'cast:1': {
          profileId: 'cast',
          rate: { unit: 'day', cents: 50000, currency: 'GBP', fx: 1 },
        },
      },
    },
    sources: {
      'cast:1': {
        rate: { unit: 'day', cents: 50000, currency: 'GBP', fx: 1, lineId: 'line-george' },
        stages: { arrival: '08:00' },
      },
    },
  };
  const historical = {
    id: 'hist-1',
    status: 'draft',
    revision: 1,
    pay: clone(capturedPay),
  } as unknown as DailyReport;

  return {
    title: 'Pay Cast Identity',
    versions: [],
    activeVersionId: '',
    calendarVersions: [],
    activeCalendarVersionId: '',
    scenes: [{ id: 's1', sceneNumber: '1', cast: '1, 2' }],
    castMembers: [
      { id: '1', name: 'GEORGE', performer: 'James Stewart' },
      { id: '2', name: 'MARY' },
    ],
    breakdownElements: {},
    elementsTrash: [],
    productionInfo: {
      paySettings: {
        profiles: starterPayProfiles(),
        people: {
          'cast:1': {
            profileId: 'cast',
            rate: { unit: 'day', cents: 50000, currency: 'GBP', fx: 1, description: 'GEORGE deal' },
          },
          'cast:2': {
            profileId: 'cast',
            rate: { unit: 'day', cents: 40000, currency: 'GBP', fx: 1, description: 'MARY deal' },
          },
          'crew:c1': { profileId: 'crew' },
        },
      },
    },
    budget,
    dailyReports: [
      {
        id: 'r1',
        status: 'draft',
        revision: 1,
        pay: capturedPay,
        payOverrides: {
          'cast:1': { rate: { unit: 'day', cents: 50000, currency: 'GBP', fx: 1 } },
        },
        history: [historical],
      } as unknown as DailyReport,
    ],
  } as unknown as Project;
}

describe('cast Board-ID pay identity', () => {
  it('moves people[cast:<id>] and linked Budget cast sources on Board-ID rename', () => {
    const before = makeProject();
    const reportsBefore = clone(before.dailyReports);
    const state = apply(stateOf(before), {
      type: 'UPDATE_ELEMENT',
      payload: { category: 'cast', id: '1', updates: { id: '7' } },
    });

    const project = state.present;
    expect(project.castMembers[0]).toMatchObject({ id: '7', name: 'GEORGE', performer: 'James Stewart' });
    expect(project.scenes[0].cast).toBe('7, 2');

    const people = project.productionInfo?.paySettings?.people || {};
    expect(people['cast:1']).toBeUndefined();
    expect(people['cast:7']?.rate?.description).toBe('GEORGE deal');
    expect(people['cast:2']?.rate?.description).toBe('MARY deal');
    expect(people['crew:c1']).toEqual({ profileId: 'crew' });

    const lines = activeBudgetVersion(project.budget!)!.lines;
    expect(lines.find(l => l.id === 'line-george')?.source).toEqual({ kind: 'cast', castId: '7' });
    expect(lines.find(l => l.id === 'line-mary')?.source).toEqual({ kind: 'cast', castId: '2' });

    const lookup = budgetPayRates(project);
    expect(lookup('cast', '7').rate).toMatchObject({ cents: 50000, description: 'GEORGE — Lead' });
    expect(lookup('cast', '1').rate).toBeUndefined();

    // Captured report snapshots are immutable history and never rewritten.
    expect(project.dailyReports).toEqual(reportsBefore);
  });

  it('guards a rename collision: keeps the target terms and unlinks the old Budget line', () => {
    const before = makeProject();
    const reportsBefore = clone(before.dailyReports);
    const result = reconcileCastPayIdentity(before, { kind: 'rename', fromId: '1', toId: '2' });
    expect(result.conflicts.map(c => c.area).sort()).toEqual(['budget', 'people']);
    expect(result.project.dailyReports).toEqual(reportsBefore);

    const state = apply(stateOf(before), {
      type: 'UPDATE_ELEMENT',
      payload: { category: 'cast', id: '1', updates: { id: '2' } },
    });
    const project = state.present;
    const people = project.productionInfo?.paySettings?.people || {};
    expect(people['cast:1']).toBeUndefined();
    expect(people['cast:2']?.rate?.description).toBe('MARY deal');

    const lines = activeBudgetVersion(project.budget!)!.lines;
    const oldLine = lines.find(l => l.id === 'line-george')!;
    // Never unlinked/repriced: the old link stays intact for Budget totals and
    // LINK_QTY, but is marked stale for live pay eligibility.
    expect(oldLine.source).toEqual({ kind: 'cast', castId: '1' });
    expect(oldLine.qty).toBe(4);
    expect(oldLine.rateCents).toBe(50000);
    expect(isStaleCastPayLine(project, project.budget!.activeVersionId, oldLine)).toBe(true);
    expect(lines.find(l => l.id === 'line-mary')?.source).toEqual({ kind: 'cast', castId: '2' });

    // MARY still resolves to exactly her own Budget line (not ambiguous).
    const lookup = budgetPayRates(project);
    expect(lookup('cast', '2')).toMatchObject({
      rate: { cents: 40000, description: 'MARY — Lead' },
    });
    expect(lookup('cast', '1').rate).toBeUndefined();
    expect(lookup('cast', '1').issue).toMatch(/previous cast identity/i);
    expect(project.dailyReports).toEqual(reportsBefore);
  });

  it('removes the agreement and retires the Budget link on DELETE_ELEMENT, then suppresses recycling', () => {
    const before = makeProject();
    const reportsBefore = clone(before.dailyReports);
    let state = apply(stateOf(before), {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '1' },
    });
    let project = state.present;
    expect(project.productionInfo?.paySettings?.people?.['cast:1']).toBeUndefined();
    expect(project.productionInfo?.paySettings?.people?.['crew:c1']).toEqual({ profileId: 'crew' });
    const lines = activeBudgetVersion(project.budget!)!.lines;
    const oldLine = lines.find(l => l.id === 'line-george')!;
    expect(oldLine.source).toEqual({ kind: 'cast', castId: '1' });
    expect(oldLine.qty).toBe(4);
    expect(oldLine.rateCents).toBe(50000);
    expect(lines.find(l => l.id === 'line-mary')?.source).toEqual({ kind: 'cast', castId: '2' });
    expect(project.dailyReports).toEqual(reportsBefore);
    expect(project.elementsTrash[0].element.id).toBe('1');

    // A brand-new person reuses Board ID 1: no stale agreement or Budget price.
    state = apply(state, { type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'NEW PERSON' } });
    project = state.present;
    expect(project.productionInfo?.paySettings?.people?.['cast:1']).toBeUndefined();
    expect(budgetPayRates(project)('cast', '1').rate).toBeUndefined();
    expect(project.dailyReports).toEqual(reportsBefore);
  });

  it('cascades cast day-meta call overrides and added-element keys on rename and delete', () => {
    const before = makeProject();
    before.versions = [{
      id: 'v1',
      name: 'V1',
      rows: [{
        id: 'db1', type: 'DAYBREAK', containerId: 1, order: 0,
        daybreakMeta: {
          note: 'keep me',
          elementCalls: {
            cast: { '1': { arrive: '07:00' }, '2': { arrive: '08:00' } },
          },
          extraElements: { cast: ['1', '2'] },
        },
      }],
    }] as any;
    before.activeVersionId = 'v1';

    const renamed = apply(stateOf(before), {
      type: 'UPDATE_ELEMENT',
      payload: { category: 'cast', id: '1', updates: { id: '7' } },
    });
    const meta = renamed.present.versions[0].rows[0].daybreakMeta!;
    expect(meta.note).toBe('keep me');
    expect(meta.elementCalls?.cast).toEqual({ '2': { arrive: '08:00' }, '7': { arrive: '07:00' } });
    expect(meta.extraElements?.cast).toEqual(['7', '2']);

    const deleted = apply(renamed, {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '7' },
    });
    const afterDelete = deleted.present.versions[0].rows[0].daybreakMeta!;
    expect(afterDelete.elementCalls?.cast).toEqual({ '2': { arrive: '08:00' } });
    expect(afterDelete.extraElements?.cast).toEqual(['2']);
  });

  it('refuses restoring a trashed cast member when a new holder has its Board ID', () => {
    const before = makeProject();
    let state = apply(stateOf(before), {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '1' },
    });
    state = apply(state, { type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'NEW PERSON' } });
    const attempted = apply(state, { type: 'RESTORE_ELEMENT_FROM_TRASH', payload: '1' });
    expect(attempted).toBe(state);
    expect(attempted.present.castMembers.filter(c => c.id === '1')).toHaveLength(1);
    expect(attempted.present.castMembers.find(c => c.id === '1')?.name).toBe('NEW PERSON');
  });

  it('keeps a deleted cast Budget link stale when a new holder of the same ID is later renamed', () => {
    const before = makeProject();
    let state = apply(stateOf(before), {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '1' },
    });
    state = apply(state, { type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'NEW PERSON' } });
    state = apply(state, {
      type: 'UPDATE_ELEMENT',
      payload: { category: 'cast', id: '1', updates: { id: '7' } },
    });
    const project = state.present;
    const line = activeBudgetVersion(project.budget!)!.lines.find(l => l.id === 'line-george')!;
    expect(line.source).toEqual({ kind: 'cast', castId: '1' });
    expect(isStaleCastPayLine(project, project.budget!.activeVersionId, line)).toBe(true);
    const lookup = budgetPayRates(project);
    expect(lookup('cast', '7').rate).toBeUndefined();
    expect(lookup('cast', '7').issue).toMatch(/No linked Budget rate/);
    expect(lookup('cast', '2').rate).toMatchObject({ cents: 40000 });
  });

  it('removes the agreement and retires the Budget link on DELETE_CAST_MEMBER', () => {
    const before = makeProject();
    const reportsBefore = clone(before.dailyReports);
    const state = apply(stateOf(before), { type: 'DELETE_CAST_MEMBER', payload: '1' });
    const project = state.present;
    expect(project.productionInfo?.paySettings?.people?.['cast:1']).toBeUndefined();
    expect(project.productionInfo?.paySettings?.people?.['cast:2']?.rate?.description).toBe('MARY deal');
    expect(activeBudgetVersion(project.budget!)!.lines.find(l => l.id === 'line-george')?.source)
      .toEqual({ kind: 'cast', castId: '1' });
    expect(project.dailyReports).toEqual(reportsBefore);
  });

  it('clears legacy stale terms when a recycled ID is created via ADD_ELEMENT', () => {
    const before = makeProject();
    // Simulate persisted stale data left behind by an older build: cast 9 is
    // gone from the roster but its agreement and Budget link remain.
    const project = clone(before);
    project.productionInfo!.paySettings!.people!['cast:9'] = {
      profileId: 'cast',
      rate: { unit: 'day', cents: 99000, currency: 'GBP', fx: 1 },
    };
    const version = activeBudgetVersion(project.budget!)!;
    version.lines.push(makeBudgetLine({
      id: 'line-stale-9',
      accountId: version.lines[0].accountId,
      description: 'OLD PERSON 9',
      qty: 2,
      unit: 'unit-day',
      rateCents: 99000,
      source: { kind: 'cast', castId: '9' },
      sort: 2,
    }));

    const state = apply(stateOf(project), {
      type: 'ADD_ELEMENT',
      payload: { category: 'cast', element: { id: '9', name: 'RECYCLED' } },
    });
    const next = state.present;
    expect(next.castMembers.some(c => c.id === '9' && c.name === 'RECYCLED')).toBe(true);
    expect(next.productionInfo?.paySettings?.people?.['cast:9']).toBeUndefined();
    const staleLine = activeBudgetVersion(next.budget!)!.lines.find(l => l.id === 'line-stale-9')!;
    expect(staleLine.source).toEqual({ kind: 'cast', castId: '9' });
    expect(staleLine.qty).toBe(2);
    expect(isStaleCastPayLine(next, next.budget!.activeVersionId, staleLine)).toBe(true);
    expect(budgetPayRates(next)('cast', '9').rate).toBeUndefined();
  });

  it('preserves locked Budget versions while still reconciling live pay settings', () => {
    const before = makeProject();
    const budget = before.budget!;
    const unlocked = activeBudgetVersion(budget)!;
    const lockedVersion = clone(unlocked) as BudgetVersion;
    lockedVersion.id = 'budget-locked';
    lockedVersion.name = 'Locked history';
    lockedVersion.locked = true;
    budget.versions.push(lockedVersion);
    budget.activeVersionId = unlocked.id;

    const lockedRename = reconcileCastPayIdentity(before, { kind: 'rename', fromId: '1', toId: '7' });
    expect(lockedRename.preservedLockedVersionIds).toEqual(['budget-locked']);
    expect(lockedRename.project.productionInfo?.paySettings?.people?.['cast:7']?.rate?.description).toBe('GEORGE deal');
    const stillLocked = lockedRename.project.budget!.versions.find(v => v.id === 'budget-locked')!;
    expect(stillLocked.lines.find(l => l.id === 'line-george')?.source).toEqual({ kind: 'cast', castId: '1' });
    const live = lockedRename.project.budget!.versions.find(v => v.id === unlocked.id)!;
    expect(live.lines.find(l => l.id === 'line-george')?.source).toEqual({ kind: 'cast', castId: '7' });

    const lockedDelete = reconcileCastPayIdentity(before, { kind: 'delete', id: '1' });
    expect(lockedDelete.project.productionInfo?.paySettings?.people?.['cast:1']).toBeUndefined();
    // Deletion never edits any Budget version (locked or unlocked), and never
    // unlinks a line / changes its qty.
    expect(lockedDelete.project.budget).toEqual(before.budget);
    expect(lockedDelete.preservedLockedVersionIds).toEqual(['budget-locked']);
  });

  it('never transfers a locked cast link rate to a recycled Board ID', () => {
    const before = makeProject();
    const budget = before.budget!;
    const active = activeBudgetVersion(budget)!;
    active.locked = true;
    active.lockedAt = 123;
    budget.activeVersionId = active.id;
    const lockedLinesBefore = clone(active.lines);
    const versionBefore = clone(active);

    // Delete the original holder, then a new person recycles Board ID 1.
    let state = apply(stateOf(before), {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '1' },
    });
    state = apply(state, { type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'RECYCLED PERSON' } });
    const project = state.present;

    const lookup = budgetPayRates(project);
    expect(lookup('cast', '1').rate).toBeUndefined();
    expect(lookup('cast', '1').issue).toMatch(/previous cast identity/i);
    // MARY's own live link still resolves normally.
    expect(lookup('cast', '2').rate).toMatchObject({ cents: 40000 });
    // The locked version is byte-identical and its Budget totals were not repriced.
    expect(activeBudgetVersion(project.budget!)).toEqual(versionBefore);
    expect(activeBudgetVersion(project.budget!)!.lines).toEqual(lockedLinesBefore);
    expect(project.dailyReports).toEqual(before.dailyReports);
  });

  it('propagates stale-link markers when a Budget version is duplicated after ID recycling', () => {
    const before = makeProject();
    const sourceVersion = activeBudgetVersion(before.budget!)!;
    sourceVersion.locked = true;
    sourceVersion.lockedAt = 123;
    const sourceId = sourceVersion.id;

    let state = apply(stateOf(before), {
      type: 'DELETE_ELEMENT',
      payload: { category: 'cast', id: '1' },
    });
    state = apply(state, { type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'RECYCLED' } });
    state = apply(state, {
      type: 'NEW_BUDGET_VERSION',
      payload: { name: 'Copy', cloneFromId: sourceId, id: 'budget-copy' },
    });
    const project = state.present;

    expect(project.budget!.activeVersionId).toBe('budget-copy');
    expect(project.castPayStaleLinks?.[castPayLineKey('budget-copy', 'line-george')]).toBe('1');
    expect(project.castPayStaleLinks?.[castPayLineKey('budget-copy', 'line-mary')]).toBeUndefined();
    const copyLines = activeBudgetVersion(project.budget!)!.lines;
    expect(copyLines.find(l => l.id === 'line-george')).toMatchObject({
      source: { kind: 'cast', castId: '1' },
      qty: 4,
      rateCents: 50000,
    });
    const lookup = budgetPayRates(project);
    expect(lookup('cast', '1').rate).toBeUndefined();
    expect(lookup('cast', '1').issue).toMatch(/previous cast identity/i);
    expect(lookup('cast', '2').rate).toMatchObject({ cents: 40000 });
  });

  it('is a no-op when the cast identity has no pay terms and is never mutated in place', () => {
    const project = makeProject();
    const snapshot = clone(project);
    const result = reconcileCastPayIdentity(project, { kind: 'delete', id: '99' });
    expect(result.project).toBe(project);
    expect(result.conflicts).toEqual([]);
    expect(result.preservedLockedVersionIds).toEqual([]);
    expect(project).toEqual(snapshot);
    expect(castPayKey('7')).toBe('cast:7');
  });
});
