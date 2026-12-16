import { describe, it, expect } from 'vitest';
import type { BudgetLine, BudgetMarkup, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import {
  activeBudgetVersion, makeBudgetFringe, makeBudgetLine, makeBudgetMarkup, makeExpense,
} from '../budget/model';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import {
  isEstimatedIncentiveMarkup, isWholeBudgetMarkup, markupMarksUpLabel,
} from '../budget/markupScope';

function makeProject(): Project {
  const p = makeBlankProject('Scoped credits');
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'Production', group: 'btl', sort: 0 }];
  p.budget.accounts = [
    { id: 'a1', categoryId: 'c1', number: '1100', name: 'Unit', sort: 0 },
    { id: 'a2', categoryId: 'c1', number: '1200', name: 'Other', sort: 1 },
  ];
  p.budget.groups = [
    ...p.budget.groups,
    { id: 'g-rebate', name: 'Rebate Eligible', color: '#10b981' },
    { id: 'g-optional', name: 'Optional', color: '#f59e0b' },
    { id: 'g-aerial', name: 'Aerial', color: '#0ea5e9' },
  ];
  const lines: BudgetLine[] = [
    makeBudgetLine({ id: 'eligible-big', accountId: 'a1', description: 'Eligible build', unit: 'unit-each', qty: 1, rateCents: 50000000, groups: ['g-rebate'], sort: 0 }),
    makeBudgetLine({ id: 'eligible-optional', accountId: 'a1', description: 'Eligible optional rig', unit: 'unit-each', qty: 1, rateCents: 10000000, groups: ['g-rebate', 'g-optional'], sort: 1 }),
    makeBudgetLine({ id: 'base-cost', accountId: 'a2', description: 'Non-eligible', unit: 'unit-each', qty: 1, rateCents: 40000000, sort: 2 }),
  ];
  p.budget.versions[0].lines = lines;
  return p;
}

function credit(partial: Partial<BudgetMarkup>): BudgetMarkup {
  return makeBudgetMarkup({
    name: 'Estimated rebate',
    kind: 'credit',
    calc: 'percent',
    percent: 30,
    appliesTo: { groups: ['g-rebate'] },
    estimatedIncentive: true,
    sort: 0,
    ...partial,
  });
}

describe('Budget E — scoped adjustments and estimated incentives', () => {
  it('runs the worked example: gross, estimated credit and net reconcile; Cost Report compares to gross', () => {
    const p = makeProject();
    p.budget!.markups = [credit({})];
    // €1,000,000 forecast spend booked against the three lines (€500k + €100k + €400k).
    p.expenses = [
      makeExpense({ id: 'e1', lineId: 'eligible-big', accountId: 'a1', amountCents: 50000000, status: 'actual', date: '2026-08-10' }),
      makeExpense({ id: 'e2', lineId: 'eligible-optional', accountId: 'a1', amountCents: 10000000, status: 'actual', date: '2026-08-10' }),
      makeExpense({ id: 'e3', lineId: 'base-cost', accountId: 'a2', amountCents: 40000000, status: 'actual', date: '2026-08-10' }),
    ];
    const model = computeBudget(p)!;
    expect(model.totals.subtotalCents).toBe(100000000);
    expect(model.totals.ordinaryAdjustmentCents).toBe(0);
    expect(model.totals.grossTotalCents).toBe(100000000);
    expect(model.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(model.totals.netTotalCents).toBe(82000000);
    expect(model.totals.grandTotalCents).toBe(82000000);
    expect(model.totals.markupCents).toBe(-18000000);
    const row = model.markups[0];
    expect(row.incentive).toBe(true);
    expect(row.scoped).toBe(true);
    expect(row.sign).toBe(-1);
    expect(row.cents).toBe(18000000);
    expect(row.qualifyingLineCount).toBe(2);
    expect(row.qualifyingBaseCents).toBe(60000000); // eligible spend base currency
    expect(row.qualifyingCents).toBe(60000000);
    expect(row.qualifyingFringeCents).toBe(0);
    // The production still budgets €1,000,000 of spend in Cost Report.
    const report = computeCostReport(p, { asOf: '2026-08-31' })!;
    expect(report.totals.budgetCents).toBe(100000000);
    expect(report.totals.markupCents).toBe(0);
    expect(report.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(report.totals.actualAsOfCents).toBe(100000000);
    expect(report.totals.efcCents).toBe(100000000);
    expect(report.totals.varianceCents).toBe(0); // zero variance against gross
    // No receipt, expense or commitment is invented for the credit.
    expect(p.expenses).toHaveLength(3);
    expect(p.purchaseOrders || []).toHaveLength(0);
    expect(flatBudgetLines(model).reduce((s, l) => s + l.totalCents, 0)).toBe(100000000);
  });

  it('shrinks gross and credit when eligible work is excluded by a scenario', () => {
    const p = makeProject();
    p.budget!.markups = [credit({})];
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    state = reducer(state, { type: 'SET_BUDGET_VERSION_EXCLUSION', payload: { groupId: 'g-optional', excluded: true } });
    const model = computeBudget(state.present)!;
    expect(model.totals.grossTotalCents).toBe(90000000);
    expect(model.markups[0].qualifyingBaseCents).toBe(50000000);
    expect(model.markups[0].qualifyingLineCount).toBe(1);
    expect(model.totals.estimatedIncentiveCents).toBe(-15000000);
    expect(model.totals.netTotalCents).toBe(75000000);
    // Restoring brings the original numbers back.
    state = reducer(state, { type: 'UNDO' });
    expect(computeBudget(state.present)!.totals.netTotalCents).toBe(82000000);
  });

  it('preserves legacy ordinary credit treatment until deliberately reclassified', () => {
    const p = makeProject();
    // Existing-style whole-budget credit without estimatedIncentive: reduces the total as before.
    p.budget!.markups = [makeBudgetMarkup({
      name: 'Old partner credit', kind: 'credit', calc: 'percent', percent: 10,
      appliesTo: { all: true }, sort: 0,
    })];
    expect(isEstimatedIncentiveMarkup(p.budget!.markups[0])).toBe(false);
    const model = computeBudget(p)!;
    expect(model.markups[0].incentive).toBe(false);
    expect(model.markups[0].scoped).toBe(false);
    expect(model.markups[0].cents).toBe(10000000);
    expect(model.totals.ordinaryAdjustmentCents).toBe(-10000000);
    expect(model.totals.grossTotalCents).toBe(90000000);
    expect(model.totals.estimatedIncentiveCents).toBe(0);
    expect(model.totals.netTotalCents).toBe(90000000);
    expect(model.totals.grandTotalCents).toBe(90000000);
    // Reclassifying it as an estimated incentive moves it below gross.
    p.budget!.markups[0] = { ...p.budget!.markups[0], estimatedIncentive: true };
    const reclassified = computeBudget(p)!;
    expect(reclassified.totals.grossTotalCents).toBe(100000000);
    expect(reclassified.totals.estimatedIncentiveCents).toBe(-10000000);
    expect(reclassified.totals.netTotalCents).toBe(90000000);
  });

  it('counts a line once across overlapping selected groups; matches any selected tag; respects account/category and except limits', () => {
    const p = makeProject();
    // A line tagged both Rebate Eligible and Optional; credit scoped to both groups.
    p.budget!.markups = [credit({
      percent: 10,
      appliesTo: { groups: ['g-rebate', 'g-optional'] },
    })];
    let model = computeBudget(p)!;
    let row = model.markups[0];
    expect(row.qualifyingLineCount).toBe(2); // the two eligible lines, not 3 memberships
    expect(row.qualifyingBaseCents).toBe(60000000);
    expect(row.cents).toBe(6000000);
    // Scope by category + account union: line matching both still counts once.
    p.budget!.markups = [credit({
      percent: 10,
      appliesTo: { categories: ['c1'], accounts: ['a1'] },
    })];
    model = computeBudget(p)!;
    row = model.markups[0];
    expect(row.qualifyingLineCount).toBe(3);
    expect(row.qualifyingBaseCents).toBe(100000000);
    expect(row.cents).toBe(10000000);
    // Except removes matching lines (even inside scope).
    p.budget!.markups = [credit({
      percent: 10,
      appliesTo: { groups: ['g-rebate'] },
      except: { groups: ['g-optional'] },
    })];
    model = computeBudget(p)!;
    row = model.markups[0];
    expect(row.qualifyingLineCount).toBe(1);
    expect(row.qualifyingBaseCents).toBe(50000000);
    expect(row.cents).toBe(5000000);
    // Base-currency qualifying amount: foreign line converted through FX.
    const fxProject = makeProject();
    fxProject.budget!.versions[0].lines = [
      makeBudgetLine({ id: 'eur', accountId: 'a1', description: 'EUR eligible', unit: 'unit-each', qty: 1, rateCents: 1000000, currency: 'EUR', fxRate: 2, groups: ['g-rebate'], sort: 0 }),
    ];
    fxProject.budget!.markups = [credit({ percent: 30 })];
    const fxModel = computeBudget(fxProject)!;
    expect(fxModel.markups[0].qualifyingBaseCents).toBe(2000000); // €10k × 2
    expect(fxModel.markups[0].cents).toBe(600000); // base cents
    expect(fxModel.totals.grossTotalCents).toBe(2000000);
    expect(fxModel.totals.netTotalCents).toBe(1400000);
  });

  it('applies a scoped flat amount once; empty scope and missing targets contribute zero with an explanation', () => {
    const p = makeProject();
    // Flat charge scoped to two overlapping groups → applied once, not once per tag.
    p.budget!.markups = [makeBudgetMarkup({
      name: 'Handling', kind: 'charge', calc: 'flat', amountCents: 500000,
      appliesTo: { groups: ['g-rebate', 'g-optional'] }, sort: 0,
    })];
    let model = computeBudget(p)!;
    expect(model.markups[0].scoped).toBe(true);
    expect(model.markups[0].qualifyingLineCount).toBe(2);
    expect(model.markups[0].cents).toBe(500000);
    expect(model.totals.grossTotalCents).toBe(100500000);
    // Explicit empty scope → zero + explanation, never whole budget.
    p.budget!.markups = [credit({ calc: 'flat', amountCents: 500000, appliesTo: { groups: [] } })];
    model = computeBudget(p)!;
    expect(model.markups[0].cents).toBe(0);
    expect(model.markups[0].qualifyingLineCount).toBe(0);
    expect(model.markups[0].explanation).toMatch(/Empty scope/);
    expect(model.totals.estimatedIncentiveCents).toBe(0);
    // Missing target → zero + explanation, never reverting to whole budget.
    p.budget!.markups = [credit({ calc: 'flat', amountCents: 500000, appliesTo: { groups: ['g-none'] } })];
    model = computeBudget(p)!;
    expect(model.markups[0].cents).toBe(0);
    expect(model.markups[0].missingTargets).toEqual(['group g-none']);
    expect(model.markups[0].explanation).toMatch(/Missing target: group g-none/);
    expect(model.totals.estimatedIncentiveCents).toBe(0);
    // Scoped percent with no matching included lines is zero with explanation.
    p.budget!.markups = [credit({ appliesTo: { groups: ['g-aerial'] } })];
    model = computeBudget(p)!;
    expect(model.markups[0].cents).toBe(0);
    expect(model.markups[0].explanation).toMatch(/No included lines match/);
  });

  it('keeps scoped adjustments non-compounding while preserving legacy whole-budget compounding', () => {
    const p = makeProject();
    p.budget!.markups = [
      credit({ id: 'm1', name: 'Scoped credit', percent: 10, appliesTo: { groups: ['g-rebate'] }, compound: true, sort: 0 }),
      makeBudgetMarkup({ id: 'm2', name: 'Legacy contingency 1', kind: 'markup', calc: 'percent', percent: 10, compound: true, sort: 1 }),
      makeBudgetMarkup({ id: 'm3', name: 'Legacy contingency 2', kind: 'markup', calc: 'percent', percent: 10, compound: true, sort: 2 }),
    ];
    const model = computeBudget(p)!;
    const [creditRow, m1, m2] = model.markups;
    // Scoped credit ignores compound: 10% of eligible base 60M = 6M.
    expect(creditRow.cents).toBe(6000000);
    expect(creditRow.scoped).toBe(true);
    // Whole-budget markups keep legacy compounding on prior ordinary adjustments
    // (the estimated incentive never feeds a later base).
    expect(m1.cents).toBe(10000000); // 10% of 100M
    expect(m1.appliedBaseCents).toBe(100000000);
    expect(m2.cents).toBe(11000000); // 10% of 100M + 10M prior ordinary
    expect(m2.appliedBaseCents).toBe(110000000);
    expect(model.totals.ordinaryAdjustmentCents).toBe(21000000);
    expect(model.totals.estimatedIncentiveCents).toBe(-6000000);
    expect(model.totals.grossTotalCents).toBe(121000000);
    expect(model.totals.netTotalCents).toBe(115000000);
    // Two estimated incentives each use included costs, never each other.
    p.budget!.markups = [
      credit({ id: 'c1', percent: 10, appliesTo: { groups: ['g-rebate'] }, sort: 0 }),
      credit({ id: 'c2', percent: 20, appliesTo: { groups: ['g-rebate'] }, sort: 1 }),
    ];
    const two = computeBudget(p)!;
    expect(two.markups.map(r => r.cents)).toEqual([6000000, 12000000]);
    expect(two.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(two.totals.grossTotalCents).toBe(100000000);
    expect(two.totals.netTotalCents).toBe(82000000);
  });

  it('honours fringe treatment (base / fringes / both) and base-currency ranges', () => {
    const p = makeProject();
    p.budget!.fringes = [makeBudgetFringe({ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 })];
    p.budget!.versions[0].lines = [
      makeBudgetLine({ id: 'l1', accountId: 'a1', description: 'Eligible with fringe', unit: 'unit-each', qty: 1, rateCents: 100000, fringes: ['f1'], groups: ['g-rebate'], sort: 0 }),
    ];
    p.budget!.markups = [credit({
      name: 'Fringe-only credit', percent: 50, marksUp: 'fringes', appliesTo: { groups: ['g-rebate'] },
    })];
    let model = computeBudget(p)!;
    expect(model.markups[0].qualifyingBaseCents).toBe(100000);
    expect(model.markups[0].qualifyingFringeCents).toBe(10000);
    expect(model.markups[0].qualifyingCents).toBe(10000); // fringes only
    expect(model.markups[0].cents).toBe(5000);
    expect(model.totals.grossTotalCents).toBe(110000);
    expect(model.totals.netTotalCents).toBe(105000);
    expect(markupMarksUpLabel(model.markups[0].markup)).toBe('Fringes only');
    p.budget!.markups[0] = { ...p.budget!.markups[0], marksUp: 'base' };
    model = computeBudget(p)!;
    expect(model.markups[0].qualifyingCents).toBe(100000);
    expect(model.markups[0].cents).toBe(50000);
    p.budget!.markups[0] = { ...p.budget!.markups[0], marksUp: 'both' };
    model = computeBudget(p)!;
    expect(model.markups[0].qualifyingCents).toBe(110000);
    expect(model.markups[0].cents).toBe(55000);
  });

  it('keeps existing whole-budget markup scope helpers compatible', () => {
    expect(isWholeBudgetMarkup({ appliesTo: undefined })).toBe(true);
    expect(isWholeBudgetMarkup({ appliesTo: { all: true } })).toBe(true);
    expect(isWholeBudgetMarkup({ appliesTo: {} })).toBe(true);
    expect(isWholeBudgetMarkup({ appliesTo: { groups: [] } })).toBe(false);
    expect(isWholeBudgetMarkup({ appliesTo: { categories: ['c1'] } })).toBe(false);
    const tax = makeBudgetMarkup({ kind: 'credit', calc: 'percent', percent: 10, appliesTo: { all: true }, sort: 0 });
    expect(isWholeBudgetMarkup(tax)).toBe(true); // default makeBudgetMarkup scope
  });
});
