import { describe, it, expect } from 'vitest';
import type { Budget, BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { cloneBudgetVersion, makeBudgetLine } from '../budget/model';
import { computeBudget } from '../budget/calc';
import {
  analyzeBudgetLibraryDelete,
  BUDGET_FALLBACK_UNIT_ID,
  isBudgetLibraryRemovalSafe,
  planBudgetLibraryDelete,
  type BudgetLibraryDeleteKey,
} from '../budget/libraryReferences';
import { confirmBudgetLibraryDelete, type LibraryDeleteDialogApi } from '../../components/budget/libraryDeleteDialog';

function makeProject(): Project {
  const project = makeBlankProject('Library delete safety');
  project.budget = templateBudget('blank');
  project.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  project.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  return project;
}

function addVersion(project: Project, id: string, name: string, locked = false, activate = false): void {
  const budget = project.budget!;
  const activeBefore = budget.activeVersionId;
  const { version, budgetPatch } = cloneBudgetVersion(budget, name, null, id);
  version.locked = locked;
  project.budget = { ...budget, ...budgetPatch, versions: budget.versions.concat({ ...version, locked }) };
  if (!activate) project.budget.activeVersionId = activeBefore;
}

function addLine(project: Project, versionId: string, partial: Partial<BudgetLine> = {}): BudgetLine {
  const version = project.budget!.versions.find(item => item.id === versionId)!;
  const line = makeBudgetLine({
    accountId: 'a1',
    description: 'Test line',
    qty: 2,
    rateCents: 10000,
    sort: version.lines.length,
    ...partial,
  });
  version.lines = [...version.lines, line];
  return line;
}

function stateOf(project: Project): Parameters<typeof reducer>[0] {
  return { past: [], present: project, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
}

function removalAction(budget: Budget, key: BudgetLibraryDeleteKey, id: string): Parameters<typeof reducer>[1] {
  switch (key) {
    case 'fringes':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.fringes.filter(item => item.id !== id) } };
    case 'groups':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.groups.filter(item => item.id !== id) } };
    case 'globals':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.globals.filter(item => item.id !== id) } };
    case 'units':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.units.filter(item => item.id !== id) } };
    case 'currencies':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.currencies.filter(item => item.code !== id) } };
    case 'markups':
      return { type: 'SET_BUDGET_LIBRARY', payload: { key, value: budget.markups.filter(item => item.id !== id) } };
  }
}

function applyAllowedDelete(
  state: Parameters<typeof reducer>[0],
  key: BudgetLibraryDeleteKey,
  id: string,
): Parameters<typeof reducer>[0] {
  const plan = planBudgetLibraryDelete(state.present.budget!, key, id);
  expect(plan.analysis.blocked).toBe(false);
  let next = reducer(state, { type: 'BATCH_START' });
  if (plan.lineUpdates.length > 0) {
    next = reducer(next, { type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: plan.lineUpdates } });
  }
  next = reducer(next, removalAction(state.present.budget!, key, id));
  return reducer(next, { type: 'BATCH_COMMIT' });
}

function dialogSpy() {
  const calls = { confirm: [] as Array<Record<string, unknown>>, alert: [] as Array<Record<string, unknown>> };
  const dialog: LibraryDeleteDialogApi = {
    confirm: async (options) => { calls.confirm.push(options); return true; },
    alert: async (options) => { calls.alert.push(options); },
  };
  return { dialog, calls };
}

describe('Budget Library deletion — active-only deletes (RM-425)', () => {
  it.each([
    ['fringes', 'f1'],
    ['groups', 'g1'],
    ['units', 'u1'],
    ['currencies', 'GBP'],
  ] as const)('confirms and clears active-only %s references in one undo entry', (key, id) => {
    const project = makeProject();
    const budget = project.budget!;
    budget.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    budget.groups = budget.groups.concat({ id: 'g1', name: 'Kitchen', inBudget: true });
    budget.units = budget.units.concat({ id: 'u1', name: 'Load', plural: 'Loads', type: 'quantity' });
    addLine(project, budget.activeVersionId, { fringes: ['f1'], groups: ['g1'], unit: 'u1', currency: 'GBP', fxRate: 1.2 });
    const state = stateOf(project);

    const analysis = analyzeBudgetLibraryDelete(budget, key, id);
    expect(analysis).toMatchObject({ blocked: false, activeCount: 1, activeStoredCount: 1 });
    expect(analysis.message).toBe('Used by 1 line — those references will be cleared. Undo is available.');
    const update = planBudgetLibraryDelete(budget, key, id).lineUpdates[0].updates;
    if (key === 'fringes') expect(update.fringes).toEqual([]);
    if (key === 'groups') expect(update.groups).toEqual([]);
    if (key === 'units') expect(update.unit).toBe(BUDGET_FALLBACK_UNIT_ID);
    if (key === 'currencies') expect(update.currency).toBeUndefined();

    const after = applyAllowedDelete(state, key, id);
    const item = after.present.budget!;
    const line = item.versions[0].lines[0];
    if (key === 'fringes') expect([item.fringes, line.fringes]).toEqual([[], []]);
    if (key === 'groups') expect([item.groups.some(g => g.id === 'g1'), line.groups]).toEqual([false, []]);
    if (key === 'units') expect([item.units.some(u => u.id === 'u1'), line.unit]).toEqual([false, BUDGET_FALLBACK_UNIT_ID]);
    if (key === 'currencies') expect([item.currencies.some(c => c.code === 'GBP'), line.currency]).toEqual([false, undefined]);
    expect(reducer(after, { type: 'UNDO' }).present).toBe(state.present);
  });

  it('refuses an uncleaned direct removal so active lines never dangle', () => {
    const project = makeProject();
    project.budget!.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    addLine(project, project.budget!.activeVersionId, { fringes: ['f1'] });
    const state = stateOf(project);
    expect(isBudgetLibraryRemovalSafe(project.budget!, 'fringes', 'f1')).toBe(false);
    const refused = reducer(state, removalAction(project.budget!, 'fringes', 'f1'));
    expect(refused).toBe(state);
    expect(refused.present.budget!.versions[0].lines[0].fringes).toEqual(['f1']);
  });
});

describe('Budget Library deletion — inactive and locked versions (RM-425)', () => {
  it.each([
    ['fringes', 'f1'],
    ['groups', 'g1'],
    ['units', 'u1'],
    ['currencies', 'GBP'],
  ] as const)('blocks %s deletion when a locked version references it', (key, id) => {
    const project = makeProject();
    const budget = project.budget!;
    budget.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    budget.groups = budget.groups.concat({ id: 'g1', name: 'Kitchen', inBudget: true });
    budget.units = budget.units.concat({ id: 'u1', name: 'Load', plural: 'Loads', type: 'quantity' });
    const lockedId = budget.activeVersionId;
    budget.versions[0].name = 'v01';
    budget.versions[0].locked = true;
    addVersion(project, 'copy', 'Copy', false, true);
    addLine(project, lockedId, { fringes: ['f1'], groups: ['g1'], unit: 'u1', currency: 'GBP', fxRate: 1.2 });
    addLine(project, project.budget!.activeVersionId, { fringes: ['f1'], groups: ['g1'], unit: 'u1', currency: 'GBP', fxRate: 1.2 });
    const totalBefore = computeBudget(project, { versionId: lockedId })!.totals;
    const state = stateOf(project);

    const analysis = analyzeBudgetLibraryDelete(project.budget!, key, id);
    expect(analysis).toMatchObject({ blocked: true, activeCount: 1 });
    expect(analysis.message).toContain('1 line in v01 (locked)');
    expect(analysis.message).not.toContain('Copy');
    expect(planBudgetLibraryDelete(project.budget!, key, id).lineUpdates).toEqual([]);

    const refused = reducer(state, removalAction(project.budget!, key, id));
    expect(refused).toBe(state);
    expect(computeBudget(refused.present, { versionId: lockedId })!.totals).toEqual(totalBefore);
    const lockedLine = refused.present.budget!.versions.find(v => v.id === lockedId)!.lines[0];
    expect(lockedLine).toMatchObject({ fringes: ['f1'], groups: ['g1'], unit: 'u1', currency: 'GBP' });
  });

  it('labels inactive and trashed versions and counts references accurately', () => {
    const project = makeProject();
    project.budget!.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    addVersion(project, 'draft', 'Draft', false);
    addLine(project, 'draft', { fringes: ['f1'] });
    addLine(project, 'draft', { fringes: ['f1'] });
    const current = project.budget!;
    const trashed = { ...current.versions.find(v => v.id === 'draft')!, id: 'old', name: 'Old', locked: true, lines: [makeBudgetLine({ accountId: 'a1', fringes: ['f1'] })] };
    current.versionTrash = [{ version: trashed, deletedAt: Date.now() }];

    const analysis = analyzeBudgetLibraryDelete(current, 'fringes', 'f1');
    expect(analysis.blocked).toBe(true);
    expect(analysis.message).toContain('2 lines in Draft (inactive)');
    expect(analysis.message).toContain('1 line in Old (in trash, locked)');
  });
});

describe('Budget Library deletion — shared fringe groups (RM-425)', () => {
  it('blocks a group referenced by a shared fringe or a fringe using group membership', () => {
    const project = makeProject();
    const budget = project.budget!;
    budget.groups = budget.groups.concat({ id: 'g1', name: 'Kitchen', inBudget: true });
    budget.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10, groups: ['g1'] }];
    addLine(project, budget.activeVersionId, { groups: ['g1'] });

    const group = analyzeBudgetLibraryDelete(budget, 'groups', 'g1');
    expect(group).toMatchObject({ blocked: true, activeCount: 1 });
    expect(group.message).toContain('1 shared fringe (Payroll)');
    expect(planBudgetLibraryDelete(budget, 'groups', 'g1').lineUpdates).toEqual([]);
    const state = stateOf(project);
    expect(reducer(state, removalAction(budget, 'groups', 'g1'))).toBe(state);

    const fringe = analyzeBudgetLibraryDelete(budget, 'fringes', 'f1');
    expect(fringe).toMatchObject({ blocked: false, activeCount: 1, activeStoredCount: 0 });
    expect(fringe.message).toBe('Used by 1 line — those references will be cleared. Undo is available.');
    expect(planBudgetLibraryDelete(budget, 'fringes', 'f1').lineUpdates).toEqual([]);

    addVersion(project, 'locked', 'Approved', true);
    addLine(project, 'locked', { groups: ['g1'] });
    const blockedFringe = analyzeBudgetLibraryDelete(project.budget!, 'fringes', 'f1');
    expect(blockedFringe.blocked).toBe(true);
    expect(blockedFringe.message).toContain('1 line in Approved (locked)');
    const blockedState = stateOf(project);
    expect(reducer(blockedState, removalAction(project.budget!, 'fringes', 'f1'))).toBe(blockedState);
  });
});

describe('Budget Library deletion — fallback and custom units (RM-425)', () => {
  it('allows deleting the unreferenced fallback unit, but blocks it while active lines use it', () => {
    const project = makeProject();
    const budget = project.budget!;
    expect(analyzeBudgetLibraryDelete(budget, 'units', BUDGET_FALLBACK_UNIT_ID).blocked).toBe(false);
    const after = applyAllowedDelete(stateOf(project), 'units', BUDGET_FALLBACK_UNIT_ID);
    expect(after.present.budget!.units.some(u => u.id === BUDGET_FALLBACK_UNIT_ID)).toBe(false);

    const used = makeProject();
    addLine(used, used.budget!.activeVersionId, { unit: BUDGET_FALLBACK_UNIT_ID });
    const blocked = analyzeBudgetLibraryDelete(used.budget!, 'units', BUDGET_FALLBACK_UNIT_ID);
    expect(blocked.blocked).toBe(true);
    expect(blocked.message).toContain('fallback unit');
    const usedState = stateOf(used);
    expect(reducer(usedState, removalAction(used.budget!, 'units', BUDGET_FALLBACK_UNIT_ID))).toBe(usedState);
  });

  it('blocks a custom unit used by a locked version and a missing fallback target', () => {
    const project = makeProject();
    const budget = project.budget!;
    budget.units = budget.units.concat({ id: 'u1', name: 'Load', plural: 'Loads', type: 'quantity' });
    addVersion(project, 'locked', 'Approved', true);
    addLine(project, 'locked', { unit: 'u1' });
    const crossVersion = analyzeBudgetLibraryDelete(project.budget!, 'units', 'u1');
    expect(crossVersion.blocked).toBe(true);
    expect(crossVersion.message).toContain('1 line in Approved (locked)');

    const noFallback = makeProject();
    noFallback.budget!.units = [{ id: 'u1', name: 'Load', plural: 'Loads', type: 'quantity' }];
    addLine(noFallback, noFallback.budget!.activeVersionId, { unit: 'u1' });
    const blocked = analyzeBudgetLibraryDelete(noFallback.budget!, 'units', 'u1');
    expect(blocked.blocked).toBe(true);
    expect(blocked.message).toContain('fallback unit (Flat) is missing');
  });
});

describe('Budget Library deletion — globals keep #REF semantics (RM-425)', () => {
  it('allows active-formula deletion with a #REF warning and blocks locked dependencies', () => {
    const project = makeProject();
    const budget = project.budget!;
    budget.globals = [{ id: 'g1', symbol: 'UNIT_RATE', value: 100 }];
    addLine(project, budget.activeVersionId, { qtyFormula: 'UNIT_RATE * 2' });
    const state = stateOf(project);
    const analysis = analyzeBudgetLibraryDelete(budget, 'globals', 'g1');
    expect(analysis).toMatchObject({ blocked: false, activeCount: 1 });
    expect(analysis.message).toContain('1 formula in the active version');
    expect(analysis.message).toContain('#REF!');
    expect(planBudgetLibraryDelete(budget, 'globals', 'g1').lineUpdates).toEqual([]);
    const after = applyAllowedDelete(state, 'globals', 'g1');
    const line = computeBudget(after.present)!.categories[0].accounts[0].lines[0];
    expect(after.present.budget!.globals).toEqual([]);
    expect(line.line.qtyFormula).toBe('UNIT_RATE * 2');
    expect(line.errors).toContain('Qty #REF!');

    const locked = makeProject();
    locked.budget!.globals = [
      { id: 'g1', symbol: 'UNIT_RATE', value: 100 },
      { id: 'g2', symbol: 'TOTAL_RATE', formula: 'UNIT_RATE * 2' },
    ];
    addVersion(locked, 'locked', 'v01', true);
    addLine(locked, 'locked', { qtyFormula: 'TOTAL_RATE * 2' });
    const blocked = analyzeBudgetLibraryDelete(locked.budget!, 'globals', 'g1');
    expect(blocked.blocked).toBe(true);
    expect(blocked.message).toContain('1 formula in v01 (locked)');
    const lockedState = stateOf(locked);
    expect(reducer(lockedState, removalAction(locked.budget!, 'globals', 'g1'))).toBe(lockedState);
  });
});

describe('Budget Library deletion — markups and currencies (RM-425)', () => {
  it('keeps the normal all-version markup warning and allows deletion with multiple versions', () => {
    const project = makeProject();
    const budget = project.budget!;
    budget.markups = [{ id: 'm1', name: 'Contingency', kind: 'markup', calc: 'percent', percent: 10, sort: 0 }];
    addVersion(project, 'locked', 'v01', true);
    addVersion(project, 'draft', 'Draft');
    const analysis = analyzeBudgetLibraryDelete(project.budget!, 'markups', 'm1');
    expect(analysis).toEqual({
      blocked: false,
      message: 'The markup will be removed from the budget totals in every version. Undo is available.',
      activeCount: 0,
      activeStoredCount: 0,
    });
    expect(isBudgetLibraryRemovalSafe(project.budget!, 'markups', 'm1')).toBe(true);
    const state = stateOf(project);
    const after = applyAllowedDelete(state, 'markups', 'm1');
    expect(after.present.budget!.markups).toEqual([]);
    expect(reducer(after, { type: 'UNDO' }).present).toBe(state.present);
  });

  it('blocks the active base currency and the last currency in the UI helper', async () => {
    const project = makeProject();
    const { dialog, calls } = dialogSpy();
    expect(await confirmBudgetLibraryDelete(dialog, project.budget!, 'currencies', 'USD', 'USD')).toBeNull();
    expect(calls.alert[0]).toEqual({
      title: 'Cannot delete USD',
      message: 'It is the active base currency. Choose another base currency before deleting it.',
    });

    const last = makeProject();
    last.budget!.currencies = [{ code: 'EUR', symbol: '€', rateToBase: undefined }];
    const lastSpy = dialogSpy();
    expect(await confirmBudgetLibraryDelete(lastSpy.dialog, last.budget!, 'currencies', 'EUR', 'EUR')).toBeNull();
    expect(lastSpy.calls.alert[0]).toEqual({
      title: 'Cannot delete the last currency',
      message: 'A budget needs at least one currency.',
    });
    expect(lastSpy.calls.confirm).toEqual([]);
  });
});
