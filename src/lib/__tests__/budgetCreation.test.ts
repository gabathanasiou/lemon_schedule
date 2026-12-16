import { describe, it, expect } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import {
  activeBudgetVersion, DEFAULT_BUDGET_UNITS, makeBudgetFringe, makeBudgetGroup, makeBudgetLine,
} from '../budget/model';
import {
  fringeDraftFrom, fringeDraftFromName, groupDraftFromName, validateFringeDraft,
  validateGroupDraft, validatePendingCreates,
} from '../budget/creationDrafts';

describe('RM-446 creation drafts', () => {
  it('groups: lightweight name + optional colour/details with duplicate and blank guards', () => {
    const groups = [{ id: 'g1', name: 'Optional' }, { id: 'g2', name: 'Aerial' }];
    expect(validateGroupDraft(groupDraftFromName(''), groups)).toMatchObject({ ok: false });
    const dup = validateGroupDraft(groupDraftFromName(' optional '), groups);
    expect(dup.ok).toBe(false);
    expect(dup.errors?.[0]).toMatch(/Another group already uses/);
    // Editing the same group keeps its name.
    expect(validateGroupDraft(groupDraftFromName('Optional'), groups, 'g1').ok).toBe(true);
    const created = validateGroupDraft({ name: '  Camera tests ', color: ' #ff0000 ', notes: '  notes ' }, groups);
    expect(created.ok).toBe(true);
    expect(created.value).toEqual({ name: 'Camera tests', color: '#ff0000', notes: 'notes' });
    const bare = validateGroupDraft(groupDraftFromName('Travel'), groups);
    expect(bare.value).toEqual({ name: 'Travel', color: undefined, notes: undefined });
  });

  it('fringes require an explicit calculation and value; deliberate zero is valid', () => {
    const units = DEFAULT_BUDGET_UNITS;
    expect(validateFringeDraft(fringeDraftFromName('Employer Insurance'), [], units).ok).toBe(false);
    const noCalc = validateFringeDraft(fringeDraftFromName('Tax'), [], units);
    expect(noCalc.errors?.join(' ')).toMatch(/Choose how this fringe is calculated/);
    const noValue = validateFringeDraft({ ...fringeDraftFromName('Tax'), calc: 'percent' }, [], units);
    expect(noValue.ok).toBe(false);
    expect(noValue.errors?.join(' ')).toMatch(/Enter a percentage/);
    const zeroPercent = validateFringeDraft({ ...fringeDraftFromName('Tax'), calc: 'percent', percent: '0' }, [], units);
    expect(zeroPercent.ok).toBe(true);
    expect(zeroPercent.value).toMatchObject({ calc: 'percent', percent: 0 });
    const rate = validateFringeDraft({ ...fringeDraftFromName('Employer Insurance'), calc: 'percent', percent: '12.5' }, [], units);
    expect(rate.value).toMatchObject({ name: 'Employer Insurance', calc: 'percent', percent: 12.5 });
    const perUnit = validateFringeDraft({
      ...fringeDraftFromName('Hourly fee'), calc: 'fixedPerUnit', amount: '2.50', basisUnit: 'unit-hour',
    }, [], units);
    expect(perUnit.value).toMatchObject({ calc: 'fixedPerUnit', amountCents: 250, basisUnit: 'unit-hour' });
    const zeroFlat = validateFringeDraft({ ...fringeDraftFromName('Free'), calc: 'flat', amount: '0' }, [], units);
    expect(zeroFlat.value).toMatchObject({ calc: 'flat', amountCents: 0 });
    const noAmount = validateFringeDraft({ ...fringeDraftFromName('Free'), calc: 'flat' }, [], units);
    expect(noAmount.ok).toBe(false);
    expect(noAmount.errors?.join(' ')).toMatch(/Enter an amount/);
    const badMoney = validateFringeDraft({ ...fringeDraftFromName('Bad'), calc: 'flat', amount: '12O.00' }, [], units);
    expect(badMoney.ok).toBe(false);
    const badBasis = validateFringeDraft({
      ...fringeDraftFromName('Each basis'), calc: 'fixedPerUnit', amount: '2', basisUnit: 'unit-each',
    }, [], units);
    expect(badBasis.ok).toBe(false);
    expect(badBasis.errors?.join(' ')).toMatch(/must be a time unit/);
    const cutoff = validateFringeDraft({
      ...fringeDraftFromName('Capped'), calc: 'percent', percent: '10', cutoff: '5000',
    }, [], units);
    expect(cutoff.value).toMatchObject({ cutoffCents: 500000 });
  });

  it('fringe edit drafts round-trip and reject duplicate names', () => {
    const fringe = makeBudgetFringe({ id: 'f1', name: 'Payroll', calc: 'percent', percent: 12.5, cutoffCents: 200000, posting: 'account', notes: 'note' });
    const fringes = [fringe, { id: 'f2', name: 'Tax' }];
    const draft = fringeDraftFrom(fringe);
    expect(draft).toMatchObject({ name: 'Payroll', calc: 'percent', percent: '12.5', cutoff: '2000.00', posting: 'account' });
    expect(validateFringeDraft(draft, fringes, DEFAULT_BUDGET_UNITS, 'f1').ok).toBe(true);
    const dup = validateFringeDraft({ ...draft, name: 'tax' }, fringes, DEFAULT_BUDGET_UNITS, 'f1');
    expect(dup.ok).toBe(false);
    expect(dup.errors?.[0]).toMatch(/Another fringe already uses/);
  });

  it('reviews multiple unknowns together, rejecting duplicates inside the same batch', () => {
    const units = DEFAULT_BUDGET_UNITS;
    const result = validatePendingCreates({
      groupDrafts: [groupDraftFromName('Optional'), groupDraftFromName('Aerial'), groupDraftFromName('optional')],
      fringeDrafts: [
        { ...fringeDraftFromName('Employer Insurance'), calc: 'percent', percent: '12.5' },
        { ...fringeDraftFromName('Per diem tax'), calc: 'flat', amount: '0' },
      ],
      groups: [],
      fringes: [],
      units,
    });
    expect(result.ok).toBe(false);
    expect(result.errors?.join(' ')).toMatch(/listed twice/);
    const valid = validatePendingCreates({
      groupDrafts: [groupDraftFromName('Optional'), groupDraftFromName('Aerial')],
      fringeDrafts: [{ ...fringeDraftFromName('Employer Insurance'), calc: 'percent', percent: '12.5' }],
      groups: [],
      fringes: [],
      units,
    });
    expect(valid.ok).toBe(true);
    expect(valid.value?.groups.map(g => g.name)).toEqual(['Optional', 'Aerial']);
    expect(valid.value?.fringes[0]).toMatchObject({ name: 'Employer Insurance', calc: 'percent', percent: 12.5 });
    // Factories preserve explicit fashion fields (no silent 0% default).
    const created = makeBudgetFringe(valid.value!.fringes[0]);
    expect(created.calc).toBe('percent');
    expect(created.percent).toBe(12.5);
    const group = makeBudgetGroup(valid.value!.groups[0]);
    expect(group.name).toBe('Optional');
  });

  it('creates and attaches in one undo batch; undo removes both library items and assignment', () => {
    const p = makeBlankProject('Create attach undo');
    p.budget = templateBudget('blank');
    const version = activeBudgetVersion(p.budget)!;
    const line = makeBudgetLine({ id: 'l1', accountId: 'a1', description: 'Line', unit: 'unit-each', qty: 1, rateCents: 100, groups: ['grp-atl'] });
    version.lines = [line];
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    const group = makeBudgetGroup({ id: 'g-new', name: 'Camera tests', color: '#ff0000' });
    const fringe = makeBudgetFringe({ id: 'f-new', name: 'Employer Insurance', calc: 'percent', percent: 12.5 });
    state = reducer(state, { type: 'BATCH_START' });
    state = reducer(state, { type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: [...(state.present.budget!.groups || []), group] } });
    state = reducer(state, { type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [...(state.present.budget!.fringes || []), fringe] } });
    state = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: 'l1', updates: { groups: ['grp-atl', 'g-new'], fringes: ['f-new'] } } });
    state = reducer(state, { type: 'BATCH_COMMIT' });
    expect(state.past).toHaveLength(1);
    expect(state.present.budget!.groups.some(g => g.id === 'g-new')).toBe(true);
    expect(state.present.budget!.fringes.some(f => f.id === 'f-new')).toBe(true);
    expect(activeBudgetVersion(state.present.budget!)!.lines[0].groups).toEqual(['grp-atl', 'g-new']);
    expect(activeBudgetVersion(state.present.budget!)!.lines[0].fringes).toEqual(['f-new']);
    state = reducer(state, { type: 'UNDO' });
    expect(state.present.budget!.groups.some(g => g.id === 'g-new')).toBe(false);
    expect(state.present.budget!.fringes.some(f => f.id === 'f-new')).toBe(false);
    expect(activeBudgetVersion(state.present.budget!)!.lines[0].groups).toEqual(['grp-atl']);
    expect(activeBudgetVersion(state.present.budget!)!.lines[0].fringes).toBeUndefined();
  });
});
