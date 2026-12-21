import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { computeBudget } from '../budget/calc';
import {
  directFringeSelection, fringeApplies, fringeAssignment,
} from '../budget/fringes';
import { buildBudgetRows } from '../budget/gridRows';
import {
  makeBudgetFringe, makeBudgetGroup, makeBudgetLine,
} from '../budget/model';
import { templateBudget } from '../budget/templates';

function fringeFixture() {
  const project = makeBlankProject('Fringe assignment');
  project.budget = templateBudget('feature');
  const budget = project.budget;
  const group = makeBudgetGroup({ id: 'grp-atl', name: 'ATL' });
  const payroll = makeBudgetFringe({
    id: 'fr-payroll', name: 'Payroll', calc: 'percent', percent: 10, groups: [group.id],
  });
  const flat = makeBudgetFringe({
    id: 'fr-flat', name: 'Flat fee', calc: 'flat', amountCents: 5000,
  });
  budget.groups = [...(budget.groups || []), group];
  budget.fringes = [payroll, flat];
  const account = budget.accounts[0];
  const autoLine = makeBudgetLine({
    id: 'line-auto', accountId: account.id, description: 'Auto fringe line',
    unit: 'unit-each', qty: 1, rateCents: 10000, groups: [group.id],
  });
  const directLine = makeBudgetLine({
    id: 'line-direct', accountId: account.id, description: 'Direct and group line',
    unit: 'unit-each', qty: 1, rateCents: 10000, fringes: [flat.id, payroll.id], groups: [group.id],
  });
  budget.versions[0].lines = [autoLine, directLine];
  return { project, budget, group, payroll, flat, autoLine, directLine };
}

describe('group-derived budget fringes', () => {
  it('reports direct, group-derived and combined assignments through one helper', () => {
    const { autoLine, directLine, payroll, flat } = fringeFixture();
    expect(fringeAssignment(payroll, autoLine)).toEqual({
      direct: false, groupIds: ['grp-atl'], applied: true,
    });
    expect(fringeApplies(payroll, autoLine)).toBe(true);
    expect(fringeAssignment(flat, autoLine)).toEqual({
      direct: false, groupIds: [], applied: false,
    });
    expect(fringeAssignment(payroll, directLine)).toEqual({
      direct: true, groupIds: ['grp-atl'], applied: true,
    });
  });

  it('shows applied fringes in the Budget sheet rows, including group-derived ones', () => {
    const { project } = fringeFixture();
    const model = computeBudget(project)!;
    const rows = buildBudgetRows(model, null, model.settings);
    const autoRow = rows.find(row => row.kind === 'line' && row.id === 'line-auto')!;
    const directRow = rows.find(row => row.kind === 'line' && row.id === 'line-direct')!;
    expect(autoRow.fringes).toBe('Payroll');
    expect(autoRow.fringesDisplay).toBe('Payroll');
    expect(autoRow.searchText).toContain('payroll');
    expect(directRow.fringes).toBe('Payroll, Flat fee');
    expect(directRow.fringesDisplay).toBe('Payroll, Flat fee');
  });

  it('keeps group-derived picker rows implicit when the selection is stored', () => {
    const { autoLine, directLine, payroll, flat, budget } = fringeFixture();
    expect(directFringeSelection(autoLine, budget.fringes!, [payroll.id])).toEqual([]);
    expect(directFringeSelection(autoLine, budget.fringes!, [payroll.id, flat.id])).toEqual([flat.id]);
    // Existing explicit memberships survive round-tripping the picker value.
    expect(directFringeSelection(directLine, budget.fringes!, [payroll.id, flat.id]))
      .toEqual([payroll.id, flat.id]);
    // Deselecting removes the explicit membership; the group still applies it.
    expect(directFringeSelection(directLine, budget.fringes!, [flat.id])).toEqual([flat.id]);
  });
});
