import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';

function makeProject(days: number): Project {
  const p = makeBlankProject('Locked Budget');
  p.calendarVersions[0].productionStart = '2026-08-10';
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  const rows = p.versions[0].rows;
  for (let i = 1; i <= days; i++) {
    rows.push({ id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i, daybreakCallTime: '08:00' });
  }
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function setup() {
  const p = makeProject(30);
  const line = addLine(p, {
    accountId: 'a1',
    description: 'Set operations day rate',
    qty: 1,
    rateCents: 50000,
    unit: 'unit-day',
    source: { kind: 'shootDays' },
  });
  const state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
  return { p, lineId: line.id, state };
}
describe('locked budget version content guards (defense-in-depth)', () => {
  function lockedSetup() {
    const { lineId, state: unlocked } = setup();
    const versionId = unlocked.present.budget!.activeVersionId;
    const state = reducer(unlocked, {
      type: 'LOCK_BUDGET_VERSION',
      payload: { id: versionId, pinned: { [lineId]: 30 } },
    });
    return { state, lineId, versionId };
  }

  it('refuses budget content writes while locked and allows them after unlock', () => {
    const { state, lineId, versionId } = lockedSetup();
    const refused: Parameters<typeof reducer>[1][] = [
      { type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates: { description: 'Changed' } } },
      { type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates: { qtyFormula: 'SHOOT_DAYS * 2' } } },
      { type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: [{ id: lineId, updates: { qtyOverride: 5 } }] } },
      { type: 'ADD_BUDGET_LINE', payload: makeBudgetLine({ accountId: 'a1', description: 'New' }) },
      { type: 'DELETE_BUDGET_LINE', payload: lineId },
      { type: 'LINK_BUDGET_LINE', payload: { lineId, source: { kind: 'shootDays' } } },
      { type: 'UNLINK_BUDGET_LINE', payload: { lineId, keepQty: 5 } },
      { type: 'PIN_BUDGET_LINE', payload: { lineId, qty: 5 } },
      { type: 'UNPIN_BUDGET_LINE', payload: lineId },
      { type: 'ADD_BUDGET_CATEGORY', payload: { id: 'c2', number: '2000', name: 'BTL', group: 'btl', sort: 1 } },
      { type: 'UPDATE_BUDGET_CATEGORY', payload: { id: 'c1', updates: { name: 'Edited' } } },
      { type: 'DELETE_BUDGET_CATEGORY', payload: 'c1' },
      { type: 'ADD_BUDGET_ACCOUNT', payload: { id: 'a2', categoryId: 'c1', number: '1200', name: 'Other', sort: 1 } },
      { type: 'UPDATE_BUDGET_ACCOUNT', payload: { id: 'a1', updates: { name: 'Edited' } } },
      { type: 'DELETE_BUDGET_ACCOUNT', payload: { id: 'a1' } },
      { type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [{ id: 'g1', symbol: 'X', value: 1 }] } },
      { type: 'SET_BUDGET_LIBRARY', payload: { key: 'markups', value: [] } },
      { type: 'UPDATE_BUDGET_SETTINGS', payload: { decimals: 2 } },
    ];
    for (const action of refused) {
      // Exact same state: no content change and no undo entry.
      expect(reducer(state, action), `expected ${action.type} to be refused while locked`).toBe(state);
    }

    // Lock management stays allowed: rename, duplicate, switch, unlock.
    const renamed = reducer(state, { type: 'RENAME_BUDGET_VERSION', payload: { id: versionId, name: 'Approved' } });
    expect(renamed.present.budget!.versions.find(v => v.id === versionId)!.name).toBe('Approved');
    const duplicated = reducer(state, { type: 'NEW_BUDGET_VERSION', payload: { name: 'Copy', cloneFromId: versionId } });
    expect(duplicated.present.budget!.versions).toHaveLength(2);
    const switched = reducer(state, { type: 'SET_ACTIVE_BUDGET_VERSION', payload: versionId });
    expect(switched.present.budget!.activeVersionId).toBe(versionId);

    // After unlock every guarded content write works again.
    const unlocked = reducer(state, { type: 'UNLOCK_BUDGET_VERSION', payload: versionId });
    expect(unlocked.present.budget!.versions.find(v => v.id === versionId)!.locked).toBe(false);
    const lineWrite = reducer(unlocked, { type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates: { description: 'Allowed' } } });
    expect(lineWrite.present.budget!.versions.find(v => v.id === versionId)!.lines.find(l => l.id === lineId)!.description).toBe('Allowed');
    const libWrite = reducer(unlocked, { type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [{ id: 'g1', symbol: 'X', value: 1 }] } });
    expect(libWrite.present.budget!.globals).toEqual([{ id: 'g1', symbol: 'X', value: 1 }]);
    const settingsWrite = reducer(unlocked, { type: 'UPDATE_BUDGET_SETTINGS', payload: { decimals: 2 } });
    expect(settingsWrite.present.budget!.settings.decimals).toBe(2);
  });

  it('freezes budget-owned productionInfo keys while keeping unrelated project settings editable', () => {
    const { state, versionId } = lockedSetup();
    const company = reducer(state, { type: 'SET_PRODUCTION_INFO', payload: { company: 'ACME' } });
    expect(company.present.productionInfo?.company).toBe('ACME');
    const overtime = reducer(state, { type: 'SET_PRODUCTION_INFO', payload: { overtime: {} as never } });
    expect(overtime).toBe(state);
    const castOvertime = reducer(state, { type: 'SET_PRODUCTION_INFO', payload: { castOvertime: {} as never } });
    expect(castOvertime).toBe(state);
    // Mixed payload: non-budget keys still apply, budget key is stripped.
    const mixed = reducer(state, { type: 'SET_PRODUCTION_INFO', payload: { company: 'ACME', overtime: {} as never } });
    expect(mixed.present.productionInfo).toMatchObject({ company: 'ACME' });
    expect(mixed.present.productionInfo?.overtime).toBeUndefined();
    const unlocked = reducer(state, { type: 'UNLOCK_BUDGET_VERSION', payload: versionId });
    const allowed = reducer(unlocked, { type: 'SET_PRODUCTION_INFO', payload: { overtime: {} as never } });
    expect(allowed.present.productionInfo?.overtime).toEqual({});
  });

  it('UPDATE_PROJECT cannot bypass the locked budget or frozen productionInfo keys', () => {
    const { state, versionId, lineId } = lockedSetup();
    const budget = state.present.budget!;
    const changedLine = { ...budget.versions[0].lines[0], rateCents: 999999 };
    const budgetBypass = reducer(state, {
      type: 'UPDATE_PROJECT',
      payload: { budget: { ...budget, versions: [{ ...budget.versions[0], lines: [changedLine] }] } },
    });
    expect(budgetBypass).toBe(state);
    const overtimeBypass = reducer(state, {
      type: 'UPDATE_PROJECT',
      payload: { productionInfo: { ...(state.present.productionInfo || {}), overtime: {} as never } },
    });
    expect(overtimeBypass.present.productionInfo?.overtime).toBeUndefined();
    // Other fields still apply while the budget payload is stripped.
    const mixed = reducer(state, {
      type: 'UPDATE_PROJECT',
      payload: { title: 'Still allowed', budget: { ...budget, versions: [{ ...budget.versions[0], lines: [changedLine] }] } },
    });
    expect(mixed.present.title).toBe('Still allowed');
    expect(mixed.present.budget).toBe(state.present.budget);
    const line = mixed.present.budget!.versions[0].lines.find(l => l.id === lineId)!;
    expect(line.rateCents).toBe(50000);
    const unlocked = reducer(state, { type: 'UNLOCK_BUDGET_VERSION', payload: versionId });
    const allowed = reducer(unlocked, {
      type: 'UPDATE_PROJECT',
      payload: { budget: { ...unlocked.present.budget!, versions: [{ ...unlocked.present.budget!.versions[0], lines: [changedLine] }] } },
    });
    expect(allowed.present.budget!.versions[0].lines[0].rateCents).toBe(999999);
  });

  it('leaves an unlocked active version writable even when another version is locked', () => {
    const { state: locked } = lockedSetup();
    const copy = reducer(locked, { type: 'NEW_BUDGET_VERSION', payload: { name: 'Working', cloneFromId: null } });
    const activeId = copy.present.budget!.activeVersionId;
    expect(copy.present.budget!.versions.find(v => v.id === activeId)!.locked).toBeFalsy();
    const added = reducer(copy, { type: 'ADD_BUDGET_CATEGORY', payload: { id: 'c3', number: '3000', name: 'Post', group: 'post', sort: 2 } });
    expect(added.present.budget!.categories.some(c => c.id === 'c3')).toBe(true);
  });
});
