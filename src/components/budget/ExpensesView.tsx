import React from 'react';
import { ChevronDown, Download, FileUp, Plus, Receipt, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { SearchMenu } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { DayPickerList } from '../production/day/DayPicker';
import type { Expense, Project } from '../../types';
import { useProject } from '../../store';
import { useDayViews } from '../../lib/dayView';
import { useDialog } from '../Dialog';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import DateField from '../DateField';
import { makeExpense, isoToday, EXPENSE_METHODS, EXPENSE_METHOD_LABELS, EXPENSE_STATUSES, EXPENSE_STATUS_LABELS } from '../../lib/budget/model';
import { downloadExpensesCsv, parseExpensesCsv } from '../../lib/budget/expenseCsv';
import {
  EMPTY_EXPENSE_LEDGER_FILTERS, activeExpenseFilterChips, activeExpenseFilterCount,
  clearExpenseFilter, filterExpenseLedger, hasExpenseFilters,
  type ExpenseLedgerFilters,
} from '../../lib/budget/expenseLedger';
import { formatMoney } from '../../lib/budget/format';
import { summarizeExpenses } from '../../lib/budget/costReport';
import { formatDateShort } from '../../lib/utils';
import { ExpensesGrid, type ExpenseGridCommit } from './ExpensesGrid';
import { ExpenseModal } from './ExpenseModal';
import { SectionTile } from './SectionTile';

const LIGHT_TRIGGER = 'flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border-strong)] rounded text-xs text-[color:var(--ui-text)] hover:bg-[var(--ui-card-hover)]';

/**
 * Expenses ledger (roadmap 334 phase 2; focused ledger by roadmap 409):
 * primary Add expense, grouped CSV commands, secondary filters behind one
 * filter control with active chips/reset, ONE totals strip, footer row count
 * and the shared ExpenseModal. The expense list is project state; the Day
 * Manager reads the same array by `dayDate`/`dayNumber` through the same
 * ExpensesGrid (without reinstating its hidden Date column).
 */
export function ExpensesView({
  project, readOnly,
}: {
  project: Project;
  readOnly: boolean;
}) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const { days } = useDayViews();
  const [filters, setFilters] = React.useState<ExpenseLedgerFilters>(EMPTY_EXPENSE_LEDGER_FILTERS);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [methodOpen, setMethodOpen] = React.useState(false);
  const [dayOpen, setDayOpen] = React.useState(false);
  const [csvOpen, setCsvOpen] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const accounts = project.budget?.accounts || [];
  const categories = project.budget?.categories || [];
  const settings = project.budget?.settings;
  const totalExpenses = project.expenses?.length || 0;
  const selectedDay = days.find(d => String(d.sectionIndex) === filters.dayId);
  const accountItems = React.useMemo<SearchMenuItem[]>(() => accounts.map(account => ({
    id: account.id,
    label: `${account.number} ${account.name}`.trim(),
    group: account.categoryId,
  })), [accounts]);
  const accountGroups = React.useMemo<SearchMenuGroup[]>(() => categories.map(category => ({
    key: category.id,
    label: `${category.number} ${category.name}`.trim(),
    count: accounts.filter(a => a.categoryId === category.id).length,
  })), [accounts, categories]);

  const updateFilters = (patch: Partial<ExpenseLedgerFilters>) => {
    setFilters(prev => ({ ...prev, ...patch }));
  };
  const filtered = React.useMemo(
    () => filterExpenseLedger(project, project.expenses || [], filters, selectedDay),
    [project, filters, selectedDay],
  );
  const summary = React.useMemo(
    () => summarizeExpenses(filtered, { from: filters.from, to: filters.to }),
    [filtered, filters.from, filters.to],
  );
  const hasFilters = hasExpenseFilters(filters);
  const filterCount = activeExpenseFilterCount(filters);
  const chips = React.useMemo(
    () => activeExpenseFilterChips(filters, { accounts, selectedDay }),
    [filters, accounts, selectedDay],
  );

  const clearFilters = () => setFilters(EMPTY_EXPENSE_LEDGER_FILTERS);

  const addExpense = () => {
    const expense = makeExpense({
      date: selectedDay?.date || isoToday(),
      dayDate: selectedDay?.date,
      dayNumber: selectedDay?.chronoDay,
    });
    dispatch({ type: 'ADD_EXPENSE', payload: expense });
    setEditingId(expense.id);
  };

  const duplicateExpense = (expense: Expense) => {
    dispatch({
      type: 'ADD_EXPENSE',
      payload: {
        ...expense,
        id: undefined,
        description: `${expense.description} (copy)`,
        createdAt: undefined,
        updatedAt: undefined,
      },
    });
  };

  const deleteExpense = async (expense: Expense) => {
    const ok = await dialog.confirm({
      title: 'Delete this expense?',
      message: `“${expense.description}” will be removed from the cost report. Undo is available.`,
      danger: true,
      suppressKey: 'lemon_schedule_expense_delete',
    });
    if (ok) dispatch({ type: 'DELETE_EXPENSE', payload: expense.id });
  };

  const commit = (commits: ExpenseGridCommit[]) => {
    dispatch({ type: 'BATCH_START' });
    try {
      for (const item of commits) {
        if (Object.keys(item.updates).length === 0) continue;
        dispatch({ type: 'UPDATE_EXPENSE', payload: { id: item.id, updates: item.updates } });
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
  };

  const importCsv = async (file: File) => {
    const text = await file.text();
    const { expenses, skipped, errors } = parseExpensesCsv(text, project);
    if (errors.length > 0) {
      const details = errors.slice(0, 5)
        .map(err => `Row ${err.line} (${err.column} “${err.value}”): ${err.message}`)
        .join(' · ');
      const more = errors.length > 5 ? ` · …and ${errors.length - 5} more row${errors.length - 5 === 1 ? '' : 's'}` : '';
      await dialog.alert({
        title: errors.length === 1 ? '1 CSV row needs correction' : `${errors.length} CSV rows need correction`,
        message: `${details}${more}. Nothing was imported — fix the amounts and import again.`,
      });
      return;
    }
    if (expenses.length === 0) {
      await dialog.alert({ title: 'No expenses found', message: 'The CSV needs a header row with at least Date, Description and Amount.' });
      return;
    }
    const ok = await dialog.confirm({
      title: `Import ${expenses.length} expense${expenses.length === 1 ? '' : 's'}?`,
      message: `${skipped > 0 ? `${skipped} row${skipped === 1 ? '' : 's'} skipped. ` : ''}Account and PO names match the existing budget; unmatched rows stay Unallocated. Undo is available.`,
    });
    if (!ok) return;
    dispatch({ type: 'BULK_ADD_EXPENSES', payload: expenses });
  };

  const accountLabel = filters.accountKey === 'all'
    ? 'All accounts'
    : filters.accountKey === 'none'
      ? 'Unallocated'
      : (() => {
        const account = accounts.find(a => a.id === filters.accountKey);
        return account ? `${account.number} ${account.name}`.trim() : 'Account';
      })();
  const dayLabel = selectedDay ? `DAY ${selectedDay.chronoDay} · ${formatDateShort(selectedDay.date)}` : 'All days';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--ui-modal-header-base)]" data-expenses-view>
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-[color:var(--ui-border)] shrink-0 flex-wrap">
        <Button
          theme="light"
          variant={filtersOpen || hasFilters ? 'outline' : 'subtle'}
          onClick={() => setFiltersOpen(open => !open)}
          aria-expanded={filtersOpen}
          aria-controls="expense-filters-panel"
          title="Show or hide filters"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Filters
          {filterCount > 0 && (
            <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--ui-btn-primary-bg)] px-1.5 text-[10px] font-semibold leading-4 text-white">
              {filterCount}
            </span>
          )}
        </Button>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="primary" theme="light" onClick={addExpense} disabled={readOnly}>
            <Plus className="w-3.5 h-3.5" /> Add expense
          </Button>
          <DropdownMenu
            open={csvOpen}
            onOpenChange={setCsvOpen}
            width="w-56"
            theme="light"
            trigger={
              <Button theme="light" title="Import or export expenses as CSV">
                <Download className="w-3.5 h-3.5" /> CSV <ChevronDown className="w-3 h-3" />
              </Button>
            }
          >
            <DropdownItem
              disabled={readOnly}
              icon={<FileUp className="w-3.5 h-3.5" />}
              onClick={() => { setCsvOpen(false); fileRef.current?.click(); }}
            >
              Import CSV…
            </DropdownItem>
            <DropdownDivider />
            <DropdownItem
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => { setCsvOpen(false); downloadExpensesCsv(project); }}
            >
              Export CSV (all)
            </DropdownItem>
            {hasFilters && (
              <DropdownItem
                disabled={filtered.length === 0}
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={() => { setCsvOpen(false); downloadExpensesCsv(project, filtered, { filtered: true }); }}
              >
                Export filtered CSV ({filtered.length})
              </DropdownItem>
            )}
          </DropdownMenu>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importCsv(file);
              if (fileRef.current) fileRef.current.value = '';
            }}
          />
        </div>
      </div>

      {filtersOpen && (
        <div
          id="expense-filters-panel"
          data-expense-filters
          className="flex items-center gap-1.5 px-3 py-2 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0 flex-wrap"
        >
          <DateField
            value={filters.from ? [filters.from] : []}
            onChange={dates => updateFilters({ from: dates[dates.length - 1] || '' })}
            placeholder="From"
            initialView={filters.from || isoToday()}
            triggerClassName={LIGHT_TRIGGER}
          />
          <span className="text-[10px] text-[color:var(--ui-text-faint)]">–</span>
          <DateField
            value={filters.to ? [filters.to] : []}
            onChange={dates => updateFilters({ to: dates[dates.length - 1] || '' })}
            placeholder="To"
            initialView={filters.to || isoToday()}
            triggerClassName={LIGHT_TRIGGER}
          />
          <DropdownMenu
            open={statusOpen}
            onOpenChange={setStatusOpen}
            width="w-44"
            theme="light"
            trigger={<Button theme="light">{filters.status === 'all' ? 'All statuses' : EXPENSE_STATUS_LABELS[filters.status]}<ChevronDown className="w-3 h-3" /></Button>}
          >
            <DropdownItem onClick={() => { setStatusOpen(false); updateFilters({ status: 'all' }); }} icon={filters.status === 'all' ? <span className="text-[10px]">✓</span> : undefined}>All statuses</DropdownItem>
            <DropdownDivider />
            {EXPENSE_STATUSES.map(key => (
              <DropdownItem key={key} onClick={() => { setStatusOpen(false); updateFilters({ status: key }); }} icon={filters.status === key ? <span className="text-[10px]">✓</span> : undefined}>
                {EXPENSE_STATUS_LABELS[key]}
              </DropdownItem>
            ))}
          </DropdownMenu>
          <DropdownMenu
            open={methodOpen}
            onOpenChange={setMethodOpen}
            width="w-44"
            theme="light"
            trigger={<Button theme="light">{filters.method === 'all' ? 'All methods' : EXPENSE_METHOD_LABELS[filters.method]}<ChevronDown className="w-3 h-3" /></Button>}
          >
            <DropdownItem onClick={() => { setMethodOpen(false); updateFilters({ method: 'all' }); }} icon={filters.method === 'all' ? <span className="text-[10px]">✓</span> : undefined}>All methods</DropdownItem>
            <DropdownDivider />
            {EXPENSE_METHODS.map(key => (
              <DropdownItem key={key} onClick={() => { setMethodOpen(false); updateFilters({ method: key }); }} icon={filters.method === key ? <span className="text-[10px]">✓</span> : undefined}>
                {EXPENSE_METHOD_LABELS[key]}
              </DropdownItem>
            ))}
          </DropdownMenu>
          {/* Account filter = the shared catalogue picker (roadmap 344): a
              morph trigger + accordion categories, never an always-inline search
              box inside a menu. */}
          <SearchMenu
            mode="expandable"
            theme="light"
            triggerVariant="outline"
            triggerLabel={accountLabel}
            placeholder="Search accounts…"
            items={accountItems}
            groups={accountGroups}
            expandableGroups
            groupExpandMode="single"
            selectedId={filters.accountKey !== 'all' && filters.accountKey !== 'none' ? filters.accountKey : undefined}
            leadingActions={[
              { label: 'All accounts', onClick: () => updateFilters({ accountKey: 'all' }) },
              { label: 'Unallocated', onClick: () => updateFilters({ accountKey: 'none' }) },
            ]}
            onSelect={(item) => updateFilters({ accountKey: item.id })}
          />
          {/* Day filter = the shared day list (roadmap 344), never a bespoke
              day menu: weeks group the days and “All days” is the leading row. */}
          <DropdownMenu
            open={dayOpen}
            onOpenChange={setDayOpen}
            width="w-64"
            theme="light"
            trigger={<Button theme="light"><span className="max-w-[160px] truncate">{dayLabel}</span><ChevronDown className="w-3 h-3" /></Button>}
          >
            <DayPickerList
              options={days.map(day => ({ sectionIndex: day.sectionIndex, chronoDay: day.chronoDay, date: day.date }))}
              selectedIndex={filters.dayId === 'all' ? -1 : Number(filters.dayId)}
              onSelect={(index) => { setDayOpen(false); updateFilters({ dayId: String(index) }); }}
              allLabel="All days"
            />
          </DropdownMenu>
          {hasFilters && (
            <Button variant="subtle" theme="light" onClick={clearFilters} title="Clear all filters">
              <RotateCcw className="w-3 h-3" /> Reset filters
            </Button>
          )}
        </div>
      )}

      {hasFilters && (
        <div
          data-expense-filter-chips
          className="flex items-center gap-1.5 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0 flex-wrap"
        >
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Filters</span>
          {chips.map(chip => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1 rounded-full border border-[color:var(--ui-border-strong)] bg-[var(--ui-card-bg)] pl-2 pr-1 py-0.5 text-[10px] text-[color:var(--ui-text)]"
            >
              <span className="text-[color:var(--ui-text-faint)]">{chip.label}:</span>
              <span className="font-semibold text-[color:var(--ui-text-strong)]">{chip.value}</span>
              <button
                type="button"
                aria-label={`Remove ${chip.label.toLowerCase()} filter`}
                onClick={() => setFilters(prev => clearExpenseFilter(prev, chip.key))}
                className="rounded-full p-0.5 text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)]"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          <Button variant="subtle" theme="light" onClick={clearFilters} title="Clear all filters">
            <RotateCcw className="w-3 h-3" /> Reset
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 px-3 py-2 border-b border-[color:var(--ui-border)] shrink-0" data-expenses-totals>
        <SectionTile label="Actual" value={formatMoney(summary.actualCents, settings)} />
        <SectionTile label="Committed" value={formatMoney(summary.committedCents, settings)} tone="muted" />
        <SectionTile label="Petty cash" value={formatMoney(summary.pettyCashCents, settings)} tone="muted" />
        <SectionTile
          label="This period"
          value={formatMoney(summary.periodActualCents, settings)}
          tone="muted"
          hint={`${filtered.length} row${filtered.length === 1 ? '' : 's'}`}
        />
      </div>

      <ExpensesGrid
        project={project}
        expenses={filtered}
        readOnly={readOnly}
        onOpenExpense={expense => setEditingId(expense.id)}
        onDeleteExpense={expense => { void deleteExpense(expense); }}
        onDuplicateExpense={duplicateExpense}
        onCommit={commit}
        configurableColumns
        copyFilter={{ filtered: hasFilters, totalRowCount: totalExpenses }}
        emptyContent={(
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <Receipt className="w-5 h-5 text-[color:var(--ui-text-faint)]" />
            {totalExpenses === 0 ? (
              <>
                <p className="text-xs font-semibold text-[color:var(--ui-text-strong)]">No expenses yet</p>
                <p className="text-[11px] text-[color:var(--ui-text-muted)]">
                  Add an expense or import a CSV to track actual and committed spend.
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                  <Button theme="light" variant="primary" onClick={addExpense} disabled={readOnly}>
                    <Plus className="w-3.5 h-3.5" /> Add your first expense
                  </Button>
                  <Button theme="light" variant="outline" onClick={() => fileRef.current?.click()} disabled={readOnly}>
                    <FileUp className="w-3.5 h-3.5" /> Import CSV…
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold text-[color:var(--ui-text-strong)]">No expenses match these filters</p>
                <p className="text-[11px] text-[color:var(--ui-text-muted)]">
                  {totalExpenses} expense{totalExpenses === 1 ? '' : 's'} hidden by {filterCount} active filter{filterCount === 1 ? '' : 's'}.
                </p>
                <Button theme="light" variant="outline" onClick={clearFilters} className="mt-1">
                  <RotateCcw className="w-3.5 h-3.5" /> Clear filters
                </Button>
              </>
            )}
          </div>
        )}
      />

      <div className="flex items-center gap-3 px-3 py-1.5 border-t border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] text-[10px] text-[color:var(--ui-text-muted)] shrink-0">
        <Receipt className="w-3 h-3" />
        <span data-expenses-row-count>{filtered.length} of {totalExpenses} expenses</span>
        {hasFilters && (
          <span className="rounded-full border border-[color:var(--ui-border-strong)] px-1.5 py-0.5 font-semibold text-[color:var(--ui-text-muted)]">
            Filtered
          </span>
        )}
      </div>

      {editingId && (
        <ExpenseModal
          expenseId={editingId}
          project={project}
          dispatch={dispatch}
          readOnly={readOnly}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}

export default ExpensesView;
