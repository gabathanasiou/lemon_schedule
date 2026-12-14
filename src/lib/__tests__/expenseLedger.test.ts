import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine, makeExpense, makePurchaseOrder } from '../budget/model';
import { exportExpensesCsv } from '../budget/expenseCsv';
import {
  EMPTY_EXPENSE_LEDGER_FILTERS,
  activeExpenseFilterChips,
  activeExpenseFilterCount,
  clearExpenseFilter,
  expenseAllocationSummary,
  filterExpenseLedger,
  hasExpenseFilters,
  type ExpenseLedgerFilters,
} from '../budget/expenseLedger';

/**
 * Roadmap 409 — pure ledger filter/chip helpers and allocation summary
 * labels. No accounting is re-derived here; the Cost Report remains the one
 * money model (covered by its own tests).
 */

function setup() {
  const project = makeBlankProject('Expense Ledger');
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

  const expenses = [
    makeExpense({
      id: 'line-exp', description: 'Camera hire', accountId: a1.id, lineId: line1.id,
      amountCents: 25000, date: '2026-08-01', status: 'actual', method: 'card',
      dayDate: '2026-08-01', dayNumber: 1, createdAt: 100, poId: po.id,
    }),
    makeExpense({
      id: 'acct-exp', description: 'Courier', accountId: a2.id,
      amountCents: 5000, date: '2026-08-02', status: 'committed', method: 'cash',
      dayDate: '2026-08-02', dayNumber: 2, createdAt: 200,
    }),
    makeExpense({
      id: 'unalloc-exp', description: 'Parking',
      amountCents: 1500, date: '2026-08-02', status: 'actual', method: 'pettyCash',
      dayDate: '2026-08-03', dayNumber: 3, createdAt: 300,
    }),
  ];
  project.expenses = expenses;
  return { project, a1, a2, line1, line2, po, expenses };
}

const day1 = { sectionIndex: 1, date: '2026-08-01', chronoDay: 1 };
const day2 = { sectionIndex: 2, date: '2026-08-02', chronoDay: 2 };

describe('expense ledger filters (roadmap 409)', () => {
  it('filters by status, method, account, day and date range; newest first', () => {
    const { project, a2 } = setup();
    const all = filterExpenseLedger(project, project.expenses!, EMPTY_EXPENSE_LEDGER_FILTERS);
    expect(all.map(e => e.id)).toEqual(['unalloc-exp', 'acct-exp', 'line-exp']);

    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, status: 'committed' }).map(e => e.id))
      .toEqual(['acct-exp']);
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, method: 'pettyCash' }).map(e => e.id))
      .toEqual(['unalloc-exp']);
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: 'none' }).map(e => e.id))
      .toEqual(['unalloc-exp']);
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: a2.id }).map(e => e.id))
      .toEqual(['acct-exp']);
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, dayId: String(day2.sectionIndex) }, day2).map(e => e.id))
      .toEqual(['acct-exp']);
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, from: '2026-08-02', to: '2026-08-02' }).map(e => e.id))
      .toEqual(['unalloc-exp', 'acct-exp']);
  });

  it('filters by effective line-first account and treats stale accounts as unallocated', () => {
    const { project, a1, a2, line1 } = setup();
    const lineWithStaleAccount = makeExpense({
      id: 'line-stale-acct', description: 'Line wins over stale account',
      accountId: 'deleted-account', lineId: line1.id,
      amountCents: 700, date: '2026-08-03', status: 'actual', method: 'card',
    });
    const deletedAccountOnly = makeExpense({
      id: 'stale-acct-only', description: 'Deleted account',
      accountId: 'deleted-account', amountCents: 800, date: '2026-08-03', status: 'actual', method: 'card',
    });
    // A line that still exists but has a stale owning account falls back to
    // the valid expense.accountId (active-version line-first semantics).
    const lineWithStaleLineAccount = makeExpense({
      id: 'line-bad-acct', description: 'Line account gone',
      accountId: a2.id, lineId: 'line-with-bad-account',
      amountCents: 900, date: '2026-08-03', status: 'actual', method: 'card',
    });
    const version = activeBudgetVersion(project.budget!)!;
    version.lines = [
      ...version.lines,
      makeBudgetLine({ id: 'line-with-bad-account', accountId: 'deleted-account', description: 'Orphaned line', qty: 1, rateCents: 1, sort: 2 }),
    ];
    project.expenses = [...project.expenses!, lineWithStaleAccount, deletedAccountOnly, lineWithStaleLineAccount];

    // Line attribution wins over the stale expense.accountId → a1, not none.
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: a1.id }).map(e => e.id))
      .toContain('line-stale-acct');
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: a2.id }).map(e => e.id))
      .toContain('line-bad-acct');
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: 'none' }).map(e => e.id))
      .toEqual(['stale-acct-only', 'unalloc-exp']);
    // Stale-line expense falls back to its valid account (a1).
    expect(filterExpenseLedger(project, project.expenses!, { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: a1.id }).map(e => e.id))
      .toContain('line-exp');
    // Line-account mismatch still agrees with the row summary.
    expect(expenseAllocationSummary(project, lineWithStaleAccount)).toMatchObject({ kind: 'line' });
    expect(expenseAllocationSummary(project, deletedAccountOnly)).toMatchObject({ kind: 'unallocated' });
    expect(expenseAllocationSummary(project, lineWithStaleLineAccount)).toMatchObject({ kind: 'account-only' });
  });

  it('counts and chips active filters, and clears one filter at a time', () => {
    const { project, a1 } = setup();
    const filters: ExpenseLedgerFilters = {
      status: 'actual',
      method: 'card',
      accountKey: a1.id,
      dayId: String(day1.sectionIndex),
      from: '2026-08-01',
      to: '2026-08-31',
    };
    expect(hasExpenseFilters(EMPTY_EXPENSE_LEDGER_FILTERS)).toBe(false);
    expect(hasExpenseFilters(filters)).toBe(true);
    expect(activeExpenseFilterCount(filters)).toBe(6);
    const chips = activeExpenseFilterChips(filters, { accounts: project.budget!.accounts, selectedDay: day1 });
    expect(chips.map(c => c.key)).toEqual(['status', 'method', 'account', 'day', 'from', 'to']);
    expect(chips[0]).toMatchObject({ label: 'Status', value: 'Actual' });
    expect(chips[1]).toMatchObject({ label: 'Method', value: 'Card' });
    expect(chips[2].value).toContain(a1.number);
    expect(chips[3].value).toContain('Day 1');

    const noAccount = clearExpenseFilter(filters, 'account');
    expect(noAccount.accountKey).toBe('all');
    expect(noAccount.status).toBe('actual');
    expect(activeExpenseFilterCount(noAccount)).toBe(5);
    expect(activeExpenseFilterCount(clearExpenseFilter(EMPTY_EXPENSE_LEDGER_FILTERS, 'to'))).toBe(0);

    const unallocatedChips = activeExpenseFilterChips(
      { ...EMPTY_EXPENSE_LEDGER_FILTERS, accountKey: 'none' },
      { accounts: project.budget!.accounts },
    );
    expect(unallocatedChips[0]).toEqual({ key: 'account', label: 'Account', value: 'Unallocated' });
  });
});

describe('expense allocation summary (roadmap 409)', () => {
  it('distinguishes Unallocated, account-only and line allocation', () => {
    const { project, expenses, po, a1 } = setup();
    const [lineExp, acctExp, unallocExp] = expenses;

    const line = expenseAllocationSummary(project, lineExp);
    expect(line).toMatchObject({
      kind: 'line',
      badge: 'Line allocation',
      lineLabel: 'Camera rental',
      hasPo: true,
      poLabel: po.number,
      warning: null,
    });
    expect(line.accountLabel).toContain(a1.number);
    expect(line.ledgerLabel).toContain('› Camera rental');
    expect(line.detail).toContain('Camera rental');

    const acct = expenseAllocationSummary(project, acctExp);
    expect(acct).toMatchObject({
      kind: 'account-only',
      badge: 'Account only',
      hasPo: false,
      poLabel: 'No PO',
      warning: null,
    });
    expect(acct.ledgerLabel).toContain('(account only)');

    const unalloc = expenseAllocationSummary(project, unallocExp);
    expect(unalloc).toMatchObject({
      kind: 'unallocated',
      badge: 'Unallocated',
      accountLabel: 'Unallocated',
      ledgerLabel: 'Unallocated',
      hasPo: false,
      poLabel: 'No PO',
      warning: null,
    });
  });

  it('exposes stale line/account references as warnings while matching the Cost Report fallback', () => {
    const { project, line1 } = setup();
    const staleLine = makeExpense({
      id: 'stale-line', description: 'Old camera', accountId: line1.accountId, lineId: 'gone', amountCents: 100,
    });
    project.expenses!.push(staleLine);
    const lineFallback = expenseAllocationSummary(project, staleLine);
    // Missing line falls back to the still-valid account (account-only).
    expect(lineFallback.kind).toBe('account-only');
    expect(lineFallback.warning).toContain('budget line no longer exists');

    const staleAccount = makeExpense({
      id: 'stale-acct', description: 'Old account', accountId: 'gone-account', amountCents: 100,
    });
    project.expenses!.push(staleAccount);
    const acctFallback = expenseAllocationSummary(project, staleAccount);
    expect(acctFallback.kind).toBe('unallocated');
    expect(acctFallback.warning).toContain('budget account no longer exists');
  });

  it('exports only the filtered expense subset when asked', () => {
    const { project, expenses } = setup();
    const csv = exportExpensesCsv(project, [expenses[2]]);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Parking');
    expect(csv).not.toContain('Camera hire');
  });
});
