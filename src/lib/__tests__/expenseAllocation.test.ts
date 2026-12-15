import { describe, it, expect } from 'vitest';
import type { Expense, Project } from '../../types';
import { makeBlankProject, reducer, type State } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine, makeExpense, makePurchaseOrder } from '../budget/model';
import {
  budgetAccountLabel,
  isExpenseAccountBatchFailure,
  isExpenseAllocationFailure,
  planExpenseAccountBatch,
  planExpenseAccountChange,
  planExpenseLineChange,
  resolveExpenseAccount,
  resolveExpenseAccountInput,
  resolveExpensePoInput,
} from '../budget/expenseAllocation';
import { computeCostReport, type CostReportModel } from '../budget/costReport';

/**
 * Roadmap 398 — expense account/line allocation rules. Pure tests over the
 * shared module, the reducer batch/undo path and the Cost Report read model.
 */

function setup() {
  const project = makeBlankProject('Expense Allocation');
  project.budget = featureBudget();
  const version = activeBudgetVersion(project.budget)!;
  const account = (number: string) => project.budget!.accounts.find(a => a.number === number)!;
  const a1 = account('1100');
  const a2 = account('1200');
  const line1 = makeBudgetLine({
    id: 'line-1', accountId: a1.id, description: 'Camera rental', qty: 1, rateCents: 100000, sort: 0,
  });
  const line2 = makeBudgetLine({
    id: 'line-2', accountId: a2.id, description: 'Producer fee', qty: 1, rateCents: 100000, sort: 1,
  });
  version.lines = [line1, line2];
  const po = makePurchaseOrder({
    id: 'po-1', number: 'PO-1001', amountCents: 50000, accountId: a1.id, status: 'open',
  });
  project.purchaseOrders = [po];
  const expense = makeExpense({
    id: 'exp-1',
    description: 'Camera hire',
    accountId: a1.id,
    lineId: line1.id,
    amountCents: 25000,
    vendor: 'Panavision',
    date: '2026-08-01',
    method: 'card',
    status: 'actual',
    poId: po.id,
    notes: 'keep me',
  });
  project.expenses = [expense];
  return { project, a1, a2, line1, line2, po, expense };
}

function initialState(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

function applyPatch(project: Project, expenseId: string, patch: Partial<Expense>): Project {
  return reducer(initialState(project), {
    type: 'UPDATE_EXPENSE',
    payload: { id: expenseId, updates: patch },
  }).present;
}

function commitInBatch(project: Project, updates: { id: string; updates: Partial<Expense> }[]): State {
  let state = reducer(initialState(project), { type: 'BATCH_START' });
  for (const item of updates) {
    state = reducer(state, { type: 'UPDATE_EXPENSE', payload: item });
  }
  return reducer(state, { type: 'BATCH_COMMIT' });
}

function expenseOf(project: Project, id = 'exp-1'): Expense {
  return (project.expenses || []).find(e => e.id === id)!;
}

function findCostLine(report: CostReportModel, lineId: string) {
  return report.categories.flatMap(c => c.accounts).flatMap(a => a.lines).find(r => r.lineId === lineId)!;
}

function findCostAccount(report: CostReportModel, accountId: string) {
  return report.categories.flatMap(c => c.accounts).find(a => a.accountId === accountId)!;
}

describe('expense allocation — account input resolution', () => {
  it('resolves account label, number and id', () => {
    const { project, a1, line1 } = setup();
    const label = budgetAccountLabel(a1);
    expect(resolveExpenseAccountInput(project, label)).toEqual({ kind: 'account', accountId: a1.id });
    expect(resolveExpenseAccountInput(project, `  ${label.toUpperCase()}  `)).toEqual({ kind: 'account', accountId: a1.id });
    expect(resolveExpenseAccountInput(project, '1100')).toEqual({ kind: 'account', accountId: a1.id });
    expect(resolveExpenseAccountInput(project, a1.id)).toEqual({ kind: 'account', accountId: a1.id });
    // A line's account label is also accepted with collapsed spacing.
    expect(resolveExpenseAccountInput(project, `${a1.number}   ${a1.name}`)).toEqual({ kind: 'account', accountId: a1.id });
    expect(line1.accountId).toBe(a1.id);
  });

  it('treats Unallocated and blank cells as an explicit unallocated target', () => {
    const { project } = setup();
    for (const text of ['Unallocated', 'unallocated (no account)', '__none', '', '   ']) {
      expect(resolveExpenseAccountInput(project, text), `input ${JSON.stringify(text)}`).toEqual({ kind: 'unallocated' });
    }
  });

  it('returns unknown for nonexistent or ambiguous account text', () => {
    const { project } = setup();
    expect(resolveExpenseAccountInput(project, '9999 Nowhere')).toEqual({ kind: 'unknown', input: '9999 Nowhere' });
    expect(resolveExpenseAccountInput(project, 'Story & Rights')).toEqual({ kind: 'unknown', input: 'Story & Rights' });

    project.budget!.accounts.push({
      ...project.budget!.accounts[0], id: 'dupe-1100', categoryId: project.budget!.categories[0].id,
    });
    expect(resolveExpenseAccountInput(project, '1100')).toEqual({ kind: 'unknown', input: '1100' });
  });
});

describe('expense allocation — same/different/cleared account', () => {
  it('re-committing the same account keeps lineId and never sends a lineId key', () => {
    const { project, a1, line1, expense } = setup();
    const resolution = resolveExpenseAccountInput(project, budgetAccountLabel(a1));
    expect(resolution.kind).toBe('account');
    if (resolution.kind !== 'account') return;
    const plan = planExpenseAccountChange(project, expense, resolution);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.unchanged).toBe(true);
    expect(plan.patch).toEqual({});
    expect('lineId' in plan.patch).toBe(false);
    expect(plan.requiresConfirmation).toBe(false);
    expect(plan.lineId).toBe(line1.id);

    const updated = applyPatch(project, expense.id, plan.patch);
    const next = expenseOf(updated);
    expect(next.accountId).toBe(a1.id);
    expect(next.lineId).toBe(line1.id);
    expect(next.amountCents).toBe(25000);
    expect(next.poId).toBe('po-1');
    expect(next.vendor).toBe('Panavision');
  });

  it('changing to a different account previews the invalidated line and clears it only on confirmation', () => {
    const { project, a2, line1, expense } = setup();
    const plan = planExpenseAccountChange(project, expense, { kind: 'account', accountId: a2.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.unchanged).toBe(false);
    expect(plan.patch).toEqual({ accountId: a2.id, lineId: undefined });
    expect(plan.clearsLine).toBe(true);
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.clearedLine).toMatchObject({ id: line1.id, description: 'Camera rental', accountId: line1.accountId });
    expect(plan.message).toContain('Camera rental');
    expect(plan.message).toContain('Moving it to 1200 Producers');
    expect(plan.message).toContain('account level');
    expect(plan.lineId).toBeUndefined();

    const updated = applyPatch(project, expense.id, plan.patch);
    const next = expenseOf(updated);
    expect(next.accountId).toBe(a2.id);
    expect(next.lineId).toBeUndefined();
    // Everything else stays intact.
    expect(next.amountCents).toBe(25000);
    expect(next.poId).toBe('po-1');
    expect(next.vendor).toBe('Panavision');
    expect(next.date).toBe('2026-08-01');
    expect(next.status).toBe('actual');
    expect(next.method).toBe('card');
    expect(next.notes).toBe('keep me');
  });

  it('changing account without a line needs no confirmation and leaves lineId absent', () => {
    const { project, a1, a2 } = setup();
    const plain = makeExpense({ id: 'exp-plain', description: 'Courier', accountId: a1.id, amountCents: 5000 });
    project.expenses = [...project.expenses!, plain];
    const plan = planExpenseAccountChange(project, plain, { kind: 'account', accountId: a2.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.unchanged).toBe(false);
    expect(plan.patch).toEqual({ accountId: a2.id });
    expect('lineId' in plan.patch).toBe(false);
    expect(plan.requiresConfirmation).toBe(false);
    expect(plan.clearsLine).toBe(false);
    expect(plan.message).toBeUndefined();
  });

  it('keeps a line that already belongs to the target account as compatible', () => {
    const { project, a1, a2, line2 } = setup();
    // Inconsistent/legacy fixture: accountId points at A but the line belongs to B.
    const mismatch = makeExpense({
      id: 'exp-mismatch', description: 'Producer', accountId: a1.id, lineId: line2.id, amountCents: 7000,
    });
    const plan = planExpenseAccountChange(project, mismatch, { kind: 'account', accountId: a2.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.patch).toEqual({ accountId: a2.id });
    expect('lineId' in plan.patch).toBe(false);
    expect(plan.lineId).toBe(line2.id);
    expect(plan.clearsLine).toBe(false);
    expect(plan.requiresConfirmation).toBe(false);
    expect(plan.unchanged).toBe(false);
  });

  it('explicit Unallocated clears the account and line with confirmation', () => {
    const { project, expense } = setup();
    const plan = planExpenseAccountChange(project, expense, { kind: 'unallocated' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.patch).toEqual({ accountId: undefined, lineId: undefined });
    expect(plan.clearsLine).toBe(true);
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.message).toContain('leaving the expense Unallocated');
    const updated = applyPatch(project, expense.id, plan.patch);
    const next = expenseOf(updated);
    expect(next.accountId).toBeUndefined();
    expect(next.lineId).toBeUndefined();
    expect(next.amountCents).toBe(25000);
    expect(next.poId).toBe('po-1');
  });

  it('clearing an account-level expense (no line) is immediate, and Unallocated is a no-op', () => {
    const { project, a1 } = setup();
    const accountOnly = makeExpense({ id: 'exp-account', description: 'Account only', accountId: a1.id, amountCents: 3000 });
    const plan = planExpenseAccountChange(project, accountOnly, { kind: 'unallocated' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.patch).toEqual({ accountId: undefined });
    expect(plan.requiresConfirmation).toBe(false);
    expect(plan.clearsLine).toBe(false);

    const already = makeExpense({ id: 'exp-none', description: 'Unallocated', amountCents: 3000 });
    const noop = planExpenseAccountChange(project, already, { kind: 'unallocated' });
    expect(noop.ok).toBe(true);
    if (!noop.ok) return;
    expect(noop.unchanged).toBe(true);
    expect(noop.patch).toEqual({});
    expect(noop.requiresConfirmation).toBe(false);
  });

  it('rejects an account id that is no longer in the chart', () => {
    const { project, expense } = setup();
    const plan = planExpenseAccountChange(project, expense, { kind: 'account', accountId: 'missing-account' });
    expect(isExpenseAllocationFailure(plan)).toBe(true);
    if (!isExpenseAllocationFailure(plan)) return;
    expect(plan.error).toMatch(/no longer exists/);
  });
});

describe('expense allocation — line choices in the editor', () => {
  it('reassigns to a compatible line and pins its account', () => {
    const { project, a1, a2, line2 } = setup();
    const plain = makeExpense({ id: 'exp-plain', description: 'Courier', accountId: a1.id, amountCents: 5000 });
    const plan = planExpenseLineChange(project, plain, { kind: 'line', lineId: line2.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.patch).toEqual({ lineId: line2.id, accountId: a2.id });
    expect(plan.unchanged).toBe(false);
  });

  it('does not dispatch for the already-selected line and rejects unknown lines', () => {
    const { project, expense } = setup();
    const same = planExpenseLineChange(project, expense, { kind: 'line', lineId: 'line-1' });
    expect(same.ok).toBe(true);
    if (!same.ok) return;
    expect(same.unchanged).toBe(true);
    expect(same.patch).toEqual({});

    const missing = planExpenseLineChange(project, expense, { kind: 'line', lineId: 'gone' });
    expect(isExpenseAllocationFailure(missing)).toBe(true);
    if (!isExpenseAllocationFailure(missing)) return;
    expect(missing.error).toMatch(/no longer exists/);
  });

  it('explicit account-level choice keeps the account and clears only lineId', () => {
    const { project, a1, expense } = setup();
    const plan = planExpenseLineChange(project, expense, { kind: 'account-level' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.unchanged).toBe(false);
    expect(plan.patch).toEqual({ lineId: undefined });
    expect(plan.accountId).toBe(a1.id);
    expect('accountId' in plan.patch).toBe(false);
    const next = expenseOf(applyPatch(project, expense.id, plan.patch));
    expect(next.accountId).toBe(a1.id);
    expect(next.lineId).toBeUndefined();
    expect(next.amountCents).toBe(25000);
  });
});

describe('expense allocation — batch validation for grid commits/pastes', () => {
  it('plans a mixed valid batch and combines confirmation consequences', () => {
    const { project, a1, a2, expense } = setup();
    const second = makeExpense({
      id: 'exp-2', description: 'Producer invoice', accountId: a1.id, lineId: 'line-1', amountCents: 12000, poId: 'po-1',
    });
    const third = makeExpense({
      id: 'exp-3', description: 'Courier', accountId: a2.id, amountCents: 3000,
    });
    project.expenses = [expense, second, third];
    const batch = planExpenseAccountBatch(project, project.expenses!, [
      { expenseId: expense.id, input: budgetAccountLabel(a1) }, // same account -> no-op
      { expenseId: second.id, input: budgetAccountLabel(a2) }, // different + line -> confirm
      { expenseId: third.id, input: '1100' }, // different, no line -> silent safe move
    ]);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.plans).toHaveLength(3);
    expect(batch.plans[0].plan.patch).toEqual({});
    expect(batch.plans[1].plan.patch).toEqual({ accountId: a2.id, lineId: undefined });
    expect(batch.plans[2].plan.patch).toEqual({ accountId: a1.id });
    expect(batch.requiresConfirmation).toBe(true);
    expect(batch.confirmationTitle).toBe('Clear the budget line allocation?');
    expect(batch.confirmationMessage).toContain('Producer invoice');
    expect(batch.confirmationMessage).toContain('1200 Producers');
  });

  it('rejects the whole batch when any row has an unknown account, naming the bad row', () => {
    const { project, a2, expense } = setup();
    const second = makeExpense({
      id: 'exp-2', description: 'Producer invoice', accountId: a2.id, amountCents: 12000,
    });
    project.expenses = [expense, second];
    const batch = planExpenseAccountBatch(project, project.expenses!, [
      { expenseId: second.id, input: '1100' },
      { expenseId: expense.id, input: 'NOPE 9999' },
    ]);
    expect(isExpenseAccountBatchFailure(batch)).toBe(true);
    if (!isExpenseAccountBatchFailure(batch)) return;
    expect(batch.failures).toHaveLength(1);
    expect(batch.failures[0]).toMatchObject({ expenseId: expense.id, input: 'NOPE 9999', description: 'Camera hire' });
    expect(batch.failures[0].error).toContain('Camera hire');
    expect(batch.failures[0].error).toContain('NOPE 9999');
    expect('plans' in batch).toBe(false);
    // Nothing applied: both expenses keep account + line allocations.
    expect(expenseOf(project, second.id)).toMatchObject({ accountId: a2.id, amountCents: 12000 });
    expect(expenseOf(project, expense.id)).toMatchObject({ accountId: expense.accountId, lineId: 'line-1' });
  });

  it('names every bad row when several accounts are unknown', () => {
    const { project, a1, expense } = setup();
    const second = makeExpense({ id: 'exp-2', description: 'Lens repair', accountId: a1.id, amountCents: 4000 });
    project.expenses = [expense, second];
    const batch = planExpenseAccountBatch(project, project.expenses!, [
      { expenseId: expense.id, input: 'Bogus A' },
      { expenseId: second.id, input: 'Bogus B' },
    ]);
    expect(isExpenseAccountBatchFailure(batch)).toBe(true);
    if (!isExpenseAccountBatchFailure(batch)) return;
    expect(batch.failures.map(f => f.description)).toEqual(['Camera hire', 'Lens repair']);
    expect(batch.failures.map(f => f.input)).toEqual(['Bogus A', 'Bogus B']);
  });

  it('treats pasted Unallocated/blank as an explicit unallocated change requiring confirmation for a line', () => {
    const { project, expense } = setup();
    const batch = planExpenseAccountBatch(project, project.expenses!, [
      { expenseId: expense.id, input: 'Unallocated' },
    ]);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.plans[0].plan.patch).toEqual({ accountId: undefined, lineId: undefined });
    expect(batch.requiresConfirmation).toBe(true);
    expect(batch.confirmationMessage).toContain('Camera rental');
  });
});

describe('expense allocation — reducer batching, undo, persistence and cost report', () => {
  it('multi-row account changes commit as one undo entry and restore allocations on undo', () => {
    const { project, a1, a2, expense } = setup();
    const second = makeExpense({
      id: 'exp-2', description: 'Producer invoice', accountId: a1.id, lineId: 'line-1', amountCents: 12000, poId: 'po-1',
    });
    project.expenses = [expense, second];
    const batch = planExpenseAccountBatch(project, project.expenses, [
      { expenseId: expense.id, input: budgetAccountLabel(a2) },
      { expenseId: second.id, input: budgetAccountLabel(a2) },
    ]);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    const updates = batch.plans.map(p => ({ id: p.expenseId, updates: p.plan.patch }));
    const committed = commitInBatch(project, updates);
    const next1 = expenseOf(committed.present, expense.id);
    const next2 = expenseOf(committed.present, second.id);
    expect(next1).toMatchObject({ accountId: a2.id, amountCents: 25000, poId: 'po-1' });
    expect(next1.lineId).toBeUndefined();
    expect(next2).toMatchObject({ accountId: a2.id, amountCents: 12000, poId: 'po-1' });
    expect(next2.lineId).toBeUndefined();
    expect(committed.past).toHaveLength(1);

    const undone = reducer(committed, { type: 'UNDO' });
    expect(expenseOf(undone.present, expense.id)).toMatchObject({
      accountId: a1.id, lineId: 'line-1', amountCents: 25000, poId: 'po-1',
    });
    expect(expenseOf(undone.present, second.id)).toMatchObject({
      accountId: a1.id, lineId: 'line-1', amountCents: 12000, poId: 'po-1',
    });
  });

  it('a same-account recommit leaves the expense (and its line/PO/amount) unchanged in the reducer', () => {
    const { project, a1, expense } = setup();
    const plan = planExpenseAccountChange(project, expense, { kind: 'account', accountId: a1.id });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const state = commitInBatch(project, [{ id: expense.id, updates: plan.patch }]);
    // Only the reducer's updatedAt stamp changes; allocation, PO and amount
    // stay byte-for-byte intact.
    const next = expenseOf(state.present);
    expect({ ...next, updatedAt: expense.updatedAt }).toEqual(expense);
  });

  it('persists the new allocation through a JSON round-trip and the Cost Report attributes it correctly', () => {
    const { project, a1, a2, line1, line2, expense } = setup();
    const initial = computeCostReport(project, { asOf: '2026-08-31' })!;
    expect(findCostLine(initial, line1.id).actualCents).toBe(25000);
    expect(findCostAccount(initial, a2.id).unallocated).toBeUndefined();

    // Different account confirmed at account level: line cleared, moved to A2 unallocated.
    const clearPlan = planExpenseAccountChange(project, expense, { kind: 'account', accountId: a2.id });
    expect(clearPlan.ok).toBe(true);
    if (!clearPlan.ok) return;
    let updated = applyPatch(project, expense.id, clearPlan.patch);
    // Simulate reload: persisted state is plain JSON.
    updated = JSON.parse(JSON.stringify(updated)) as Project;
    const afterMove = computeCostReport(updated, { asOf: '2026-08-31' })!;
    expect(findCostLine(afterMove, line1.id).actualCents).toBe(0);
    expect(findCostAccount(afterMove, a2.id).unallocated?.actualCents).toBe(25000);
    expect(findCostAccount(afterMove, a1.id).row.actualCents).toBe(0);
    expect(afterMove.totals.actualCents).toBe(25000);

    // Reassign the line under the new account: attribution follows lineId.
    const movedExpense = expenseOf(updated);
    const linePlan = planExpenseLineChange(updated, movedExpense, { kind: 'line', lineId: line2.id });
    expect(linePlan.ok).toBe(true);
    if (!linePlan.ok) return;
    updated = applyPatch(updated, expense.id, linePlan.patch);
    updated = JSON.parse(JSON.stringify(updated)) as Project;
    const afterReassign = computeCostReport(updated, { asOf: '2026-08-31' })!;
    expect(findCostLine(afterReassign, line1.id).actualCents).toBe(0);
    expect(findCostLine(afterReassign, line2.id).actualCents).toBe(25000);
    expect(findCostAccount(afterReassign, a2.id).unallocated).toBeUndefined();
    expect(afterReassign.totals.actualCents).toBe(25000);

    // Explicit account-level clears lineId but keeps accountId.
    const current = expenseOf(updated);
    const levelPlan = planExpenseLineChange(updated, current, { kind: 'account-level' });
    expect(levelPlan.ok).toBe(true);
    if (!levelPlan.ok) return;
    updated = applyPatch(updated, expense.id, levelPlan.patch);
    expect(expenseOf(updated).accountId).toBe(a2.id);
    expect(expenseOf(updated).lineId).toBeUndefined();
    const afterLevel = computeCostReport(updated, { asOf: '2026-08-31' })!;
    expect(findCostAccount(afterLevel, a2.id).unallocated?.actualCents).toBe(25000);
  });
});

describe('expense PO references (roadmap 422)', () => {
  it('resolves existing numbers, detaches only explicit No PO/blank, rejects unknown and unemitted shortcuts', () => {
    const { project } = setup();
    project.purchaseOrders = [
      ...project.purchaseOrders!,
      makePurchaseOrder({ id: 'po-2', number: 'PO-2002', amountCents: 20000, status: 'open' }),
    ];
    expect(resolveExpensePoInput(project, 'po-1001')).toEqual({ kind: 'po', poId: 'po-1' });
    expect(resolveExpensePoInput(project, 'PO-2002')).toEqual({ kind: 'po', poId: 'po-2' });
    for (const text of ['No PO', ' no po ', '']) {
      expect(resolveExpensePoInput(project, text), `input ${JSON.stringify(text)}`).toEqual({ kind: 'none' });
    }
    for (const text of ['BOGUS PO', 'PO-9999', 'none', '__none', 'no purchase order']) {
      expect(resolveExpensePoInput(project, text), `input ${JSON.stringify(text)}`).toEqual({ kind: 'unknown', input: text.trim() });
    }
  });
});

describe('expense allocation — effective line-first choices (roadmap 422)', () => {
  it('clears the line under the effective account for mismatched and line-only records', () => {
    const { project, a1, line1 } = setup();
    const cases = [
      makeExpense({ id: 'exp-mismatch', description: 'Mismatch', accountId: project.budget!.accounts.find(a => a.number === '1200')!.id, lineId: line1.id, amountCents: 700, date: '2026-08-01' }),
      makeExpense({ id: 'exp-line-only', description: 'Line only', lineId: line1.id, amountCents: 300, date: '2026-08-01' }),
    ];
    for (const expense of cases) {
      const p = { ...project, expenses: [expense] };
      expect(resolveExpenseAccount(p, expense)).toMatchObject({ kind: 'line', account: { id: a1.id }, line: { id: line1.id } });
      const plan = planExpenseLineChange(p, expense, { kind: 'account-level' });
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.patch).toEqual({ lineId: undefined, accountId: a1.id });
      const updated = JSON.parse(JSON.stringify(applyPatch(p, expense.id, plan.patch))) as Project;
      const report = computeCostReport(updated, { asOf: '2026-08-31' })!;
      expect(findCostLine(report, line1.id).actualCents).toBe(0);
      expect(findCostAccount(report, a1.id).unallocated?.actualCents).toBe(expense.amountCents);
    }
  });

  it('normalises mismatched/line-only accountId when the effective line or account is chosen', () => {
    const { project, a1, line1 } = setup();
    const cases = [
      makeExpense({ id: 'exp-mismatch', description: 'Mismatch', accountId: 'stale-account', lineId: line1.id, amountCents: 700 }),
      makeExpense({ id: 'exp-line-only', description: 'Line only', lineId: line1.id, amountCents: 300 }),
    ];
    for (const expense of cases) {
      const sameLine = planExpenseLineChange(project, expense, { kind: 'line', lineId: line1.id });
      expect(sameLine.ok).toBe(true);
      if (!sameLine.ok) return;
      expect(sameLine.patch).toEqual({ accountId: a1.id });
      const keepAccount = planExpenseAccountChange(project, expense, { kind: 'account', accountId: a1.id });
      expect(keepAccount.ok).toBe(true);
      if (!keepAccount.ok) return;
      expect(keepAccount.patch).toEqual({ accountId: a1.id });
      expect(keepAccount.lineId).toBe(line1.id);
    }
  });
});
