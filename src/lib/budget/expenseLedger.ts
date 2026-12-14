import type { BudgetAccount, Expense, Project } from '../../types';
import { activeBudgetVersion, EXPENSE_METHOD_LABELS, EXPENSE_STATUS_LABELS } from './model';
import { budgetAccountLabel } from './expenseAllocation';
import { formatDateShort } from '../utils';

/**
 * Expenses ledger read helpers (roadmap 409) — pure, shared by the Budget
 * Expenses view and tests. Filtering/sorting and filter-chip labels live here
 * so the view stays a composition surface; money totals still come from
 * `summarizeExpenses` (costReport.ts), never a second accounting path.
 *
 * Allocation summaries only describe the existing attribution rules
 * (`expenseAllocation.ts` + `costReport.ts`): a valid line (in the active
 * budget version, under an existing account) wins; otherwise a valid account
 * is "account only"; otherwise "Unallocated". Stale references degrade to
 * what the Cost Report will actually do, with an explicit warning string so
 * UI can surface the override instead of hiding it.
 */

export interface ExpenseLedgerFilters {
  status: 'all' | Expense['status'];
  method: 'all' | Expense['method'];
  /** `'all'`, `'none'` (Unallocated) or an account id. */
  accountKey: string;
  /** `'all'` or the production section index as a string. */
  dayId: string;
  from: string;
  to: string;
}

export const EMPTY_EXPENSE_LEDGER_FILTERS: ExpenseLedgerFilters = {
  status: 'all',
  method: 'all',
  accountKey: 'all',
  dayId: 'all',
  from: '',
  to: '',
};

export interface ExpenseDayRef {
  sectionIndex: number;
  date: string;
  chronoDay?: number | null;
}

export function matchesExpenseFilters(
  expense: Expense,
  filters: ExpenseLedgerFilters,
  selectedDay?: Pick<ExpenseDayRef, 'date' | 'chronoDay'> | null,
): boolean {
  if (filters.status !== 'all' && expense.status !== filters.status) return false;
  if (filters.method !== 'all' && expense.method !== filters.method) return false;
  if (filters.accountKey === 'none' && expense.accountId) return false;
  if (filters.accountKey !== 'all' && filters.accountKey !== 'none' && expense.accountId !== filters.accountKey) return false;
  if (selectedDay && expense.dayDate !== selectedDay.date && (selectedDay.chronoDay == null || expense.dayNumber !== selectedDay.chronoDay)) return false;
  if (filters.from && expense.date < filters.from) return false;
  if (filters.to && expense.date > filters.to) return false;
  return true;
}

/** Filtered ledger rows, newest first (same ordering as the ledger always used). */
export function filterExpenseLedger(
  expenses: readonly Expense[],
  filters: ExpenseLedgerFilters,
  selectedDay?: Pick<ExpenseDayRef, 'date' | 'chronoDay'> | null,
): Expense[] {
  return expenses
    .filter(expense => matchesExpenseFilters(expense, filters, selectedDay))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
}

export function hasExpenseFilters(filters: ExpenseLedgerFilters): boolean {
  return filters.status !== 'all'
    || filters.method !== 'all'
    || filters.accountKey !== 'all'
    || filters.dayId !== 'all'
    || !!filters.from
    || !!filters.to;
}

export function activeExpenseFilterCount(filters: ExpenseLedgerFilters): number {
  let count = 0;
  if (filters.status !== 'all') count += 1;
  if (filters.method !== 'all') count += 1;
  if (filters.accountKey !== 'all') count += 1;
  if (filters.dayId !== 'all') count += 1;
  if (filters.from) count += 1;
  if (filters.to) count += 1;
  return count;
}

export type ExpenseFilterKey = 'status' | 'method' | 'account' | 'day' | 'from' | 'to';

export function clearExpenseFilter(filters: ExpenseLedgerFilters, key: ExpenseFilterKey): ExpenseLedgerFilters {
  switch (key) {
    case 'status': return { ...filters, status: 'all' };
    case 'method': return { ...filters, method: 'all' };
    case 'account': return { ...filters, accountKey: 'all' };
    case 'day': return { ...filters, dayId: 'all' };
    case 'from': return { ...filters, from: '' };
    case 'to': return { ...filters, to: '' };
    default: return filters;
  }
}

export interface ExpenseFilterChip {
  key: ExpenseFilterKey;
  /** Field name, e.g. "Status". */
  label: string;
  /** Active value, e.g. "Actual". */
  value: string;
}

/** Active filter chips in toolbar order, with readable labels. */
export function activeExpenseFilterChips(
  filters: ExpenseLedgerFilters,
  ctx: {
    accounts: readonly Pick<BudgetAccount, 'id' | 'number' | 'name'>[];
    selectedDay?: ExpenseDayRef | null;
  },
): ExpenseFilterChip[] {
  const chips: ExpenseFilterChip[] = [];
  if (filters.status !== 'all') {
    chips.push({ key: 'status', label: 'Status', value: EXPENSE_STATUS_LABELS[filters.status] || filters.status });
  }
  if (filters.method !== 'all') {
    chips.push({ key: 'method', label: 'Method', value: EXPENSE_METHOD_LABELS[filters.method] || filters.method });
  }
  if (filters.accountKey !== 'all') {
    const account = filters.accountKey === 'none'
      ? undefined
      : ctx.accounts.find(a => a.id === filters.accountKey);
    const value = filters.accountKey === 'none'
      ? 'Unallocated'
      : account
        ? budgetAccountLabel(account)
        : 'Unknown account';
    chips.push({ key: 'account', label: 'Account', value });
  }
  if (filters.dayId !== 'all') {
    const day = ctx.selectedDay;
    const value = day
      ? `${day.chronoDay != null ? `Day ${day.chronoDay} · ` : ''}${formatDateShort(day.date) || day.date}`
      : `Section ${filters.dayId}`;
    chips.push({ key: 'day', label: 'Day', value });
  }
  if (filters.from) {
    chips.push({ key: 'from', label: 'From', value: formatDateShort(filters.from) || filters.from });
  }
  if (filters.to) {
    chips.push({ key: 'to', label: 'To', value: formatDateShort(filters.to) || filters.to });
  }
  return chips;
}

export type ExpenseAllocationKind = 'unallocated' | 'account-only' | 'line';

export interface ExpenseAllocationSummary {
  kind: ExpenseAllocationKind;
  /** Short explicit label: Unallocated / Account only / Line allocation. */
  badge: string;
  /** Resolved account label, or "Unallocated". */
  accountLabel: string;
  /** Line description for a valid line allocation. */
  lineLabel?: string;
  /** Compact ledger cell text (account column). */
  ledgerLabel: string;
  /** One-line modal/ledger summary. */
  summary: string;
  /** What the Cost Report does with this expense. */
  detail: string;
  /** Stale-ref override warning, or null when the allocation is clean. */
  warning: string | null;
  /** "PO-1001" or "No PO". */
  poLabel: string;
  hasPo: boolean;
}

/**
 * Describe where an expense posts, using the active budget version lines and
 * the same line-first order as `computeCostReport`. Never dispatches or
 * changes state. A missing line/account falls back exactly like the Cost
 * Report and exposes a warning string for the UI to surface.
 */
export function expenseAllocationSummary(
  project: Project,
  expense: Pick<Expense, 'accountId' | 'lineId' | 'poId'>,
): ExpenseAllocationSummary {
  const budget = project.budget;
  const lines = activeBudgetVersion(budget)?.lines || [];
  const accounts = budget?.accounts || [];
  const po = expense.poId ? (project.purchaseOrders || []).find(p => p.id === expense.poId) : undefined;
  const poLabel = po ? po.number : 'No PO';
  const hasPo = !!po;

  const line = expense.lineId ? lines.find(l => l.id === expense.lineId) : undefined;
  const lineAccount = line ? accounts.find(a => a.id === line.accountId) : undefined;
  const account = expense.accountId ? accounts.find(a => a.id === expense.accountId) : undefined;

  const warnings: string[] = [];
  if (expense.lineId && !line) {
    warnings.push('Its budget line no longer exists');
  } else if (line && !lineAccount) {
    warnings.push('Its budget line has no valid account');
  }
  if (expense.accountId && !account) {
    warnings.push('Its budget account no longer exists');
  }

  if (line && lineAccount) {
    const accountLabel = budgetAccountLabel(lineAccount);
    const lineLabel = line.description || 'Untitled line';
    return {
      kind: 'line',
      badge: 'Line allocation',
      accountLabel,
      lineLabel,
      ledgerLabel: `${accountLabel} › ${lineLabel}`,
      summary: `${accountLabel} › ${lineLabel}`,
      detail: `Charges line “${lineLabel}” under ${accountLabel}.`,
      warning: warnings.length > 0 ? `${warnings.join('. ')}.` : null,
      poLabel,
      hasPo,
    };
  }

  if (account) {
    const accountLabel = budgetAccountLabel(account);
    return {
      kind: 'account-only',
      badge: 'Account only',
      accountLabel,
      ledgerLabel: `${accountLabel} (account only)`,
      summary: `${accountLabel} · account only`,
      detail: `Charges ${accountLabel} at account level (its Unallocated child in the Cost Report).`,
      warning: warnings.length > 0 ? `${warnings.join('. ')}.` : null,
      poLabel,
      hasPo,
    };
  }

  return {
    kind: 'unallocated',
    badge: 'Unallocated',
    accountLabel: 'Unallocated',
    ledgerLabel: 'Unallocated',
    summary: 'Unallocated · not charged to an account',
    detail: 'Not charged to an account — rolls into the project Unallocated row in the Cost Report.',
    warning: warnings.length > 0 ? `${warnings.join('. ')}.` : null,
    poLabel,
    hasPo,
  };
}
