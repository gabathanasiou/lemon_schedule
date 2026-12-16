import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { exportBudgetCsv, exportBudgetJson } from '../budget/export';

/** Budget CSV keeps healthy output byte-identical and appends a separated
 *  trailing notice when canonical totals are incomplete. */

function budgetProject() {
  const project = makeBlankProject('Budget Export Test');
  project.budget = featureBudget();
  const account = project.budget.accounts.find(a => a.number === '1100')!;
  const version = activeBudgetVersion(project.budget)!;
  version.lines = [
    makeBudgetLine({ accountId: account.id, description: 'Screenplay', qty: 1, rateCents: 600000, sort: 0 }),
  ];
  return { project, account };
}

function addBrokenLine(project: ReturnType<typeof budgetProject>['project'], accountId: string, description: string) {
  const version = activeBudgetVersion(project.budget)!;
  version.lines = [...version.lines, makeBudgetLine({
    accountId, description, qty: 1, rateCents: 1000, unit: 'unit-day', qtyFormula: 'LINK_QTY',
  })];
}

describe('budget CSV incomplete notice', () => {
  it('keeps healthy CSV byte-identical (no trailing notice or blank line)', () => {
    const { project } = budgetProject();
    const csv = exportBudgetCsv(project);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Category #,Category,Account #,Account,Description,Qty,Unit,Rate,X,Currency,Fringes,Total (local),Total (base),Notes');
    expect(lines[1]).toBe('1000,Above the Line,1100,Story & Rights,Screenplay,1,Flat,6000.00,1,USD,,6000.00,6000.00,');
    expect(lines[2]).toBe('');
    expect(lines[3]).toBe('Category,Name,Fringes,Total (base)');
    expect(csv).not.toContain('Notice');
    expect(csv).not.toContain('Incomplete totals');
    expect(csv.endsWith('\n')).toBe(false);
    expect(lines[lines.length - 1]).not.toBe('');
    expect(exportBudgetJson(project)).toContain('"format": "lemon-budget"');
  });

  it('appends a clearly separated final notice line when totals are incomplete', () => {
    const { project, account } = budgetProject();
    addBrokenLine(project, account.id, 'Broken link');
    const csv = exportBudgetCsv(project);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Category #,Category,Account #,Account,Description,Qty,Unit,Rate,X,Currency,Fringes,Total (local),Total (base),Notes');
    expect(lines[lines.length - 2]).toBe('');
    expect(lines[lines.length - 1]).toBe('Notice: Incomplete totals - 1 line with formula errors; fix flagged formulas');
  });

  it('pluralises the count from the canonical formulaErrorCount', () => {
    const { project, account } = budgetProject();
    addBrokenLine(project, account.id, 'Broken link 1');
    addBrokenLine(project, account.id, 'Broken link 2');
    const lines = exportBudgetCsv(project).split('\n');
    expect(lines[lines.length - 1]).toBe('Notice: Incomplete totals - 2 lines with formula errors; fix flagged formulas');
  });
});
