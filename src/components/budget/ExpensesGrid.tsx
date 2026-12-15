import React from 'react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { kitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import type { Expense, ExpenseMethod, ExpenseStatus, Project } from '../../types';
import {
  InlineGlideTable, type InlineGlideCellAnchor, type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction,
} from '../InlineGlideTable';
import { textCell } from '../../lib/glideCells';
import { EXPENSE_METHOD_LABELS, EXPENSE_METHODS, EXPENSE_STATUS_LABELS, EXPENSE_STATUSES } from '../../lib/budget/model';
import { expenseStatusTone } from '../../lib/budget/statusTones';
import { formatMoney, isMoneyParseError, parseMoneyInput } from '../../lib/budget/format';
import { expenseAllocationSummary } from '../../lib/budget/expenseLedger';
import {
  isExpenseAccountBatchFailure, planExpenseAccountBatch, resolveExpensePoInput,
  type ExpenseAccountBatchSuccess,
} from '../../lib/budget/expenseAllocation';
import { useDialog } from '../Dialog';
import { budgetFeedbackCellAnchor, useBudgetFeedback } from './BudgetFeedback';

/** One semantic commit from the expense grid (the view maps it to UPDATE_EXPENSE). */
export interface ExpenseGridCommit {
  id: string;
  updates: Partial<Expense>;
}

interface ExpenseRow extends Record<string, string> {
  key: string;
  date: string;
  description: string;
  account: string;
  accountDisplay: string;
  allocationBadge: string;
  allocationDetail: string;
  allocationWarning: string;
  vendor: string;
  method: string;
  status: string;
  amount: string;
  po: string;
  currencySymbol: string;
}

const COLUMNS: InlineGlideColumn[] = [
  { key: 'date', label: 'Date', width: 82, group: 'Expense' },
  { key: 'description', label: 'Description', width: 230, group: 'Expense', identity: true },
  { key: 'account', label: 'Account / line', width: 190, group: 'Allocation' },
  { key: 'vendor', label: 'Vendor', width: 118, group: 'Expense' },
  { key: 'method', label: 'Method', width: 82, align: 'center', group: 'Expense' },
  { key: 'status', label: 'Status', width: 82, align: 'center', group: 'Expense' },
  { key: 'amount', label: 'Amount', width: 96, align: 'right', group: 'Amount' },
  { key: 'po', label: 'PO', width: 82, align: 'center', group: 'Expense' },
];
const COLUMNS_NO_DATE: InlineGlideColumn[] = COLUMNS.filter(c => c.key !== 'date');

const EXPENSE_KNOWN_COLUMN_KEYS = COLUMNS.map(c => c.key);
const EDITABLE = new Set(['date', 'description', 'account', 'vendor', 'method', 'status', 'amount', 'po']);
const UNALLOCATED_ID = '__none';
const NO_PO = 'No PO';

/**
 * The expense ledger — the shared `InlineGlideTable` recipe. Editable cells
 * commit on blur/pick through the view's one `UPDATE_EXPENSE` per operation;
 * the Description cell's in-cell info lane (roadmap 416) opens the shared
 * ExpenseModal, the trash column deletes, and right-click lists the same
 * actions above the generic copy/paste items.
 */
export function ExpensesGrid({
  project, expenses, readOnly, onOpenExpense, onDeleteExpense, onDuplicateExpense, onCommit,
  presenceScope = 'budget:expenses', emptyLabel = 'No expenses yet — add one or import a CSV.', fill = true,
  hideDate = false, emptyContent, copyFilter, configurableColumns = false,
}: {
  project: Project;
  expenses: Expense[];
  readOnly: boolean;
  onOpenExpense: (expense: Expense) => void;
  onDeleteExpense: (expense: Expense) => void;
  onDuplicateExpense: (expense: Expense) => void;
  onCommit: (commits: ExpenseGridCommit[]) => void;
  /** Presence identity — a day-scoped ledger must not share the Budget pool. */
  presenceScope?: string;
  emptyLabel?: string;
  /** Budget ledger's actionable empty/filtered state (roadmap 409). The Day
   *  Manager card keeps the compact `emptyLabel` row. */
  emptyContent?: React.ReactNode;
  /** Item 359 — the Day Manager card already names the date; drop the column. */
  hideDate?: boolean;
  /** Whole-table copy filter disclosure (403): rows are already filtered by
   *  the host; pass filtered scope + total row count so the menu states it. */
  copyFilter?: { filtered?: boolean; totalRowCount?: number };
  /** `true` (Budget ledger) fills its flex column; `false` (Day card) sits at
   *  content height inside the card. */
  fill?: boolean;
  /** Full-page Budget ledger opt-in for column management (roadmap 439).
   *  Defaults false so the nested Day Manager card keeps fixed columns. */
  configurableColumns?: boolean;
}) {
  const dialog = useDialog();
  const accounts = project.budget?.accounts || [];
  const categories = project.budget?.categories || [];
  const purchaseOrders = project.purchaseOrders || [];
  const settings = project.budget?.settings;

  const accountGroup = React.useCallback((accountId: string) => {
    const account = accounts.find(a => a.id === accountId);
    const category = account ? categories.find(c => c.id === account.categoryId) : undefined;
    return category ? `${category.number} ${category.name}`.trim() : 'Accounts';
  }, [accounts, categories]);

  const rows = React.useMemo<ExpenseRow[]>(() => expenses.map(expense => {
    const po = expense.poId ? purchaseOrders.find(p => p.id === expense.poId) : undefined;
    const allocation = expenseAllocationSummary(project, expense);
    return {
      key: expense.id,
      date: expense.date,
      description: expense.description,
      // Raw account label is the cell's edit/copy value; the display label
      // adds the explicit allocation distinction (roadmap 409).
      account: allocation.accountLabel,
      accountDisplay: allocation.ledgerLabel,
      allocationBadge: allocation.badge,
      allocationDetail: allocation.detail,
      allocationWarning: allocation.warning || '',
      vendor: expense.vendor || '',
      method: EXPENSE_METHOD_LABELS[expense.method] || expense.method,
      status: EXPENSE_STATUS_LABELS[expense.status] || expense.status,
      statusKey: expense.status,
      amount: (expense.amountCents / 100).toFixed(2),
      po: po?.number || NO_PO,
      currencySymbol: settings?.currencySymbol || '$',
    };
  }), [expenses, purchaseOrders, project, settings]);

  const rowMeta = React.useMemo(() => new Map(rows.map((row, i) => [i, expenses[i]])), [rows, expenses]);
  const { show: showFeedback, clear: clearFeedback, region: feedbackRegion } = useBudgetFeedback();
  const cellAnchorRef = React.useRef<InlineGlideCellAnchor | null>(null);
  const registerCellAnchor = React.useCallback((anchor: InlineGlideCellAnchor | null) => {
    cellAnchorRef.current = anchor;
  }, []);

  const commit = React.useCallback(async (edits: InlineGlideEdit[]) => {
    // Roadmaps 396 + 398 + 422: validate ALL amount, account and PO cells
    // before dispatching anything. One invalid cell rejects the whole
    // paste/edit; every row keeps its prior value and the floating feedback
    // names the bad rows near the failing cell (or the grid for a batch).
    const amountByEdit = new Map<number, number>();
    const failures: { message: string; rowKey: string; colKey: string }[] = [];
    edits.forEach((edit, index) => {
      if (edit.colKey !== 'amount') return;
      const expense = rowMeta.get(edit.row);
      if (!expense) return;
      const parsed = parseMoneyInput(edit.value);
      if (isMoneyParseError(parsed)) {
        failures.push({
          message: `Amount “${edit.value}” rejected for “${expense.description || 'expense'}”: ${parsed.error}`,
          rowKey: expense.id,
          colKey: edit.colKey,
        });
        return;
      }
      if (parsed.blank) {
        failures.push({
          message: `Amount “${edit.value}” rejected for “${expense.description || 'expense'}”: Enter an amount — use 0 for zero.`,
          rowKey: expense.id,
          colKey: edit.colKey,
        });
        return;
      }
      amountByEdit.set(index, parsed.cents);
    });

    const accountEdits: { expenseId: string; input: string }[] = [];
    edits.forEach(edit => {
      if (edit.colKey !== 'account') return;
      const expense = rowMeta.get(edit.row);
      if (!expense) return;
      accountEdits.push({ expenseId: expense.id, input: edit.value });
    });
    let accountBatch: ExpenseAccountBatchSuccess | null = null;
    if (accountEdits.length > 0) {
      const batch = planExpenseAccountBatch(project, expenses, accountEdits);
      if (isExpenseAccountBatchFailure(batch)) {
        for (const failure of batch.failures) {
          failures.push({ message: failure.error, rowKey: failure.expenseId, colKey: 'account' });
        }
      } else {
        accountBatch = batch;
      }
    }

    const poByEdit = new Map<number, string | undefined>();
    edits.forEach((edit, index) => {
      if (edit.colKey !== 'po') return;
      const expense = rowMeta.get(edit.row);
      if (!expense) return;
      const resolution = resolveExpensePoInput(project, edit.value);
      if (resolution.kind === 'unknown') {
        failures.push({
          message: `PO “${resolution.input.trim()}” not found for “${expense.description || 'expense'}” — use an existing PO number or “No PO”.`,
          rowKey: expense.id,
          colKey: edit.colKey,
        });
        return;
      }
      poByEdit.set(index, resolution.kind === 'none' ? undefined : resolution.poId);
    });

    if (failures.length > 0) {
      const messages = failures.map(failure => failure.message);
      const detail = messages.length <= 3
        ? messages.join(' ')
        : `${messages.slice(0, 3).join(' ')} …and ${messages.length - 3} more`;
      const first = failures[0];
      showFeedback(
        failures.length === 1
          ? `${messages[0]} Nothing was changed.`
          : `${detail} (${failures.length} cells rejected — nothing was changed.)`,
        {
          anchor: budgetFeedbackCellAnchor(
            () => cellAnchorRef.current,
            failures.length === 1 ? first.rowKey : undefined,
            failures.length === 1 ? first.colKey : undefined,
          ),
        },
      );
      return;
    }
    clearFeedback();

    const byId = new Map<string, Partial<Expense>>();
    edits.forEach((edit, index) => {
      const expense = rowMeta.get(edit.row);
      if (!expense) return;
      const patch = byId.get(expense.id) || {};
      switch (edit.colKey) {
        case 'date':
          if (/^\d{4}-\d{2}-\d{2}$/.test(edit.value.trim())) patch.date = edit.value.trim();
          break;
        case 'description':
          patch.description = edit.value.trim() || expense.description;
          break;
        case 'account':
          // Allocation is applied from the shared validated plan below — the
          // same account keeps its line, a different account never silently
          // drops one.
          break;
        case 'vendor':
          patch.vendor = edit.value.trim() || undefined;
          break;
        case 'method': {
          const method = EXPENSE_METHODS.find(m => EXPENSE_METHOD_LABELS[m].toLowerCase() === edit.value.trim().toLowerCase());
          if (method) patch.method = method as ExpenseMethod;
          break;
        }
        case 'status': {
          const status = EXPENSE_STATUSES.find(s => EXPENSE_STATUS_LABELS[s].toLowerCase() === edit.value.trim().toLowerCase());
          if (status) patch.status = status as ExpenseStatus;
          break;
        }
        case 'amount': {
          const cents = amountByEdit.get(index);
          if (cents != null) patch.amountCents = cents;
          break;
        }
        case 'po':
          if (poByEdit.has(index)) patch.poId = poByEdit.get(index);
          break;
        default: break;
      }
      byId.set(expense.id, patch);
    });
    if (accountBatch) {
      for (const { expenseId, plan } of accountBatch.plans) {
        if (Object.keys(plan.patch).length === 0) continue;
        const patch = byId.get(expenseId) || {};
        if ('accountId' in plan.patch) patch.accountId = plan.patch.accountId;
        if ('lineId' in plan.patch) patch.lineId = plan.patch.lineId;
        byId.set(expenseId, patch);
      }
      if (accountBatch.requiresConfirmation) {
        const ok = await dialog.confirm({
          title: accountBatch.confirmationTitle || 'Clear the budget line allocation?',
          message: accountBatch.confirmationMessage,
        });
        // Cancel keeps the old account + line (whole operation, one batch).
        if (!ok) return;
      }
    }
    const commits = [...byId.entries()]
      .filter(([, updates]) => Object.keys(updates).length > 0)
      .map(([id, updates]) => ({ id, updates }));
    if (commits.length > 0) onCommit(commits);
  }, [rowMeta, expenses, project, purchaseOrders, dialog, onCommit, showFeedback, clearFeedback]);

  const editors = React.useMemo(() => ({
    account: {
      kind: 'entity' as const,
      mode: 'single' as const,
      displayMode: 'name' as const,
      allowFreeText: false,
      items: [
        { id: UNALLOCATED_ID, name: 'Unallocated', group: 'No account' },
        ...accounts.map(a => ({ id: a.id, name: `${a.number} ${a.name}`.trim(), group: accountGroup(a.id) })),
      ],
    },
    method: { kind: 'enum' as const, options: EXPENSE_METHODS.map(m => EXPENSE_METHOD_LABELS[m]), placeholder: 'Method' },
    status: { kind: 'enum' as const, options: EXPENSE_STATUSES.map(s => EXPENSE_STATUS_LABELS[s]), placeholder: 'Status' },
    po: { kind: 'enum' as const, options: [NO_PO, ...purchaseOrders.filter(p => p.status !== 'cancelled').map(p => p.number)], placeholder: 'PO' },
  }), [accounts, accountGroup, purchaseOrders]);

  const actionsFor = React.useCallback((expense: Expense): { label: string; run: () => void; danger?: boolean }[] => {
    if (readOnly) return [];
    return [
      { label: 'Edit expense', run: () => onOpenExpense(expense) },
      { label: 'Duplicate expense', run: () => onDuplicateExpense(expense) },
      { label: 'Delete expense', run: () => onDeleteExpense(expense), danger: true },
    ];
  }, [readOnly, onOpenExpense, onDeleteExpense, onDuplicateExpense]);

  const rowActions = React.useCallback((rowIndex: number): InlineGlideRowAction[] => {
    const expense = rowMeta.get(rowIndex);
    if (!expense || readOnly) return [];
    return [{ key: 'delete', title: 'Delete expense', icon: 'trash', onClick: () => onDeleteExpense(expense) }];
  }, [rowMeta, readOnly, onDeleteExpense]);

  const rowMenuItems = React.useCallback((rowIndex: number, close: () => void) => {
    const expense = rowMeta.get(rowIndex);
    if (!expense) return null;
    const actions = actionsFor(expense);
    if (actions.length === 0) return null;
    return (
      <>
        {actions.map(action => (
          <button
            key={action.label}
            type="button"
            onClick={() => { close(); action.run(); }}
            className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-[var(--ui-item-hover-bg)] ${action.danger ? 'text-red-600' : 'text-[color:var(--ui-text-strong)]'}`}
          >
            {action.label}
          </button>
        ))}
      </>
    );
  }, [rowMeta, actionsFor]);

  const getCellContent = React.useCallback((col: InlineGlideColumn, row: ExpenseRow, rowIndex: number): GridCell => {
    const editable = !readOnly && EDITABLE.has(col.key);
    const expense = rowMeta.get(rowIndex);
    const infoAction = expense
      ? {
          icon: 'info' as const,
          label: readOnly ? 'View expense' : 'Edit expense',
          onActivate: () => onOpenExpense(expense),
        }
      : undefined;
    switch (col.key) {
      case 'amount':
        return textCell(row.amount, {
          readonly: !editable,
          allowOverlay: editable,
          align: 'right',
          displayData: row.amount ? formatMoney(Math.round(Number(row.amount) * 100), settings) : '',
        });
      case 'account':
        return textCell(row.account, {
          readonly: !editable,
          allowOverlay: editable,
          align: 'left',
          displayData: row.accountDisplay,
        });
      case 'description':
        // In-cell action lane (roadmap 416): no dedicated info column; clicking
        // the info glyph selects this row's Description cell then opens the
        // shared ExpenseModal (read-only when locked).
        return kitActionFieldCell({
          value: row.description,
          readonly: !editable,
          allowOverlay: editable,
          align: 'left',
          action: infoAction,
        });
      case 'date':
      case 'vendor':
        return textCell(row[col.key], { readonly: !editable, allowOverlay: editable, align: 'left' });
      case 'method':
      case 'status':
        return textCell(row[col.key], {
          readonly: !editable,
          allowOverlay: editable,
          align: 'center',
          // Status colour is the ONE shared tone map (roadmap 345); the label
          // always stays painted so colour is never the only signal.
          themeOverride: col.key === 'status' ? expenseStatusTone(row.statusKey as any) : undefined,
        });
      case 'po':
        return textCell(row.po, {
          readonly: !editable,
          allowOverlay: editable,
          align: 'center',
          // "No PO" is the visible label, not just an empty cell.
          themeOverride: row.po === NO_PO ? { textDark: '#71717a', textMedium: '#71717a', textLight: '#71717a' } : undefined,
        });
      default:
        return textCell(row[col.key] ?? '', { readonly: true, allowOverlay: false });
    }
  }, [readOnly, settings, rowMeta, onOpenExpense]);

  return (
    <>
      {feedbackRegion}
      <div className={fill ? 'flex-1 min-h-0 overflow-hidden' : ''} data-expenses-grid>
        {expenses.length === 0 && emptyContent ? (
          emptyContent
        ) : (
          <InlineGlideTable
            columns={hideDate ? COLUMNS_NO_DATE : COLUMNS}
            rows={rows}
            getCellContent={getCellContent}
            onCommit={commit}
            onRegisterCellAnchor={registerCellAnchor}
            editableKeys={EDITABLE}
            readOnly={readOnly}
            rowActions={rowActions}
            rowMenuItems={rowMenuItems}
            editors={editors}
            rowTooltip={(_row, rowIndex) => {
              const row = rows[rowIndex];
              if (!row) return null;
              return (
                <div className="space-y-0.5 text-[11px]">
                  <div>
                    <span className="font-semibold">{row.allocationBadge}</span> — {row.allocationDetail}
                  </div>
                  {row.allocationWarning && (
                    <div>
                      {row.allocationWarning} The Cost Report posts it to {row.account}.
                    </div>
                  )}
                  <div>Purchase order: <span className="font-semibold">{row.po}</span></div>
                </div>
              );
            }}
            emptyLabel={emptyLabel}
            baseRowHeight={26}
            baseHeaderHeight={30}
            presenceScope={presenceScope}
            configurableColumns={configurableColumns}
            presenceRowKey={row => row.key}
            knownColumnKeys={EXPENSE_KNOWN_COLUMN_KEYS}
            copyFilter={copyFilter}
          />
        )}
      </div>
    </>
  );
}

export default ExpensesGrid;
