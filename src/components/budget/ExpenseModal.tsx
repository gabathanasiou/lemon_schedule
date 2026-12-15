import React from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Receipt, Trash2, TriangleAlert } from 'lucide-react';
import type { Expense, ExpenseMethod, ExpenseStatus, Project } from '../../types';
import type { Action } from '../../store/reducer';
import { activeBudgetVersion, EXPENSE_METHODS, EXPENSE_METHOD_LABELS, EXPENSE_STATUSES, EXPENSE_STATUS_LABELS } from '../../lib/budget/model';
import { formatMoney } from '../../lib/budget/format';
import {
  budgetAccountLabel, isExpenseAllocationFailure, planExpenseAccountChange, planExpenseLineChange,
  resolveExpenseAccount, type ExpenseAccountIntent,
} from '../../lib/budget/expenseAllocation';
import { expenseAllocationSummary } from '../../lib/budget/expenseLedger';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DateField from '../DateField';
import Seg from '../Seg';
import { useDialog } from '../Dialog';
import { DD_TOKEN_TRIGGER_CLASS } from '../../lib/dropdown';
import { BudgetInput, MoneyField } from './fields';

/**
 * The ONE expense editor (roadmap 334 phase 2; tabbed by roadmap 409) — used
 * by Budget → Expenses and the Day Manager Expenses card. Spend carries the
 * ordinary-entry fields (including PO); Allocation owns account + line with
 * the shared `expenseAllocation.ts` consequence previews; Receipt & Notes
 * carries the link and notes. The persistent header keeps the amount, an
 * explicit allocation badge/summary (Unallocated / Account only / Line
 * allocation), PO state and a shortcut to Allocation visible from every tab.
 * Every field commits on blur/pick through a single `UPDATE_EXPENSE`; there
 * is no Save button. Deleting confirms with a persistent suppress key.
 * Receipts are URLs only — never blobs in state.
 */
export interface ExpenseModalProps {
  expenseId: string;
  project: Project;
  dispatch: React.Dispatch<Action>;
  readOnly?: boolean;
  onClose: () => void;
}

type ExpenseTab = 'spend' | 'allocation' | 'receipt';

const TAB_OPTIONS: { v: ExpenseTab; l: string }[] = [
  { v: 'spend', l: 'Spend' },
  { v: 'allocation', l: 'Allocation' },
  { v: 'receipt', l: 'Receipt & Notes' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[color:var(--ui-border)] px-5 py-3 first:border-t-0">
      <div className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)] mb-2">{title}</div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="w-20 shrink-0 text-xs text-[color:var(--ui-text-muted)]">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'line' }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${
        tone === 'line'
          ? 'border-[color:var(--ui-accent-header-fill)] text-[color:var(--ui-accent-header-fill)]'
          : 'border-[color:var(--ui-border-strong)] text-[color:var(--ui-text-muted)]'
      }`}
    >
      {children}
    </span>
  );
}

function InactiveError({ message, actionLabel, onAction }: { message: string; actionLabel: string; onAction: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-400">
      <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{message}</span>
      <button type="button" onClick={onAction} className="shrink-0 text-[11px] font-semibold underline underline-offset-2">
        {actionLabel}
      </button>
    </div>
  );
}

const LabelButton = React.forwardRef<HTMLButtonElement, { label: string; disabled?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ label, disabled, className, ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      className={`${DD_TOKEN_TRIGGER_CLASS} text-xs w-full justify-between disabled:opacity-50 ${className || ''}`}
      {...rest}
    >
      <span className="truncate">{label}</span>
      <ChevronDown className="w-3 h-3 shrink-0" />
    </button>
  ),
);
LabelButton.displayName = 'LabelButton';

export function ExpenseModal({ expenseId, project, dispatch, readOnly, onClose }: ExpenseModalProps) {
  const dialog = useDialog();
  const [tab, setTab] = React.useState<ExpenseTab>('spend');
  const [amountError, setAmountError] = React.useState<string | null>(null);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [lineOpen, setLineOpen] = React.useState(false);
  const [methodOpen, setMethodOpen] = React.useState(false);
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [currencyOpen, setCurrencyOpen] = React.useState(false);
  const [poOpen, setPoOpen] = React.useState(false);
  const [receiptError, setReceiptError] = React.useState(false);

  const expense = (project.expenses || []).find(e => e.id === expenseId);
  if (!expense) return null;

  const budget = project.budget;
  const version = budget ? activeBudgetVersion(budget) : undefined;
  const lines = version?.lines || [];
  const accounts = budget?.accounts || [];
  const categories = budget?.categories || [];
  const currencies = budget?.currencies || [];
  const purchaseOrders = project.purchaseOrders || [];
  const settings = { currency: budget?.settings.currency || 'USD', currencySymbol: budget?.settings.currencySymbol || '$', decimals: budget?.settings.decimals ?? 0, negativeStyle: budget?.settings.negativeStyle };

  const patch = (updates: Partial<Expense>) => dispatch({ type: 'UPDATE_EXPENSE', payload: { id: expense.id, updates } });
  // ONE effective line-first resolution shared with the Cost Report, ledger
  // filters and filters/planners: a valid line wins over stale accountId; a
  // line-only record still resolves to its line's account. Reads only — never
  // normalises on open.
  const resolved = resolveExpenseAccount(project, expense);
  const account = resolved.account;
  const line = resolved.kind === 'line' ? resolved.line : undefined;
  const po = expense.poId ? purchaseOrders.find(p => p.id === expense.poId) : undefined;
  const accountLines = account ? lines.filter(l => l.accountId === account.id) : [];
  const allocation = expenseAllocationSummary(project, expense);

  const accountLabel = account ? budgetAccountLabel(account) : 'Unallocated';
  const lineLabel = line
    ? line.description || 'Untitled line'
    : account ? 'Account only (no line)' : 'Unallocated — pick an account first';
  const currencyLabel = expense.currency
    ? `${expense.currency}${currencies.find(c => c.code === expense.currency)?.symbol ? ` (${currencies.find(c => c.code === expense.currency)!.symbol})` : ''}`
    : `Base (${settings.currency})`;

  const switchTab = (next: ExpenseTab) => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active instanceof HTMLElement && active.matches('input, textarea, select, [contenteditable="true"]')) {
      active.blur();
    }
    setTab(next);
  };

  const chooseAccount = async (intent: ExpenseAccountIntent) => {
    const plan = planExpenseAccountChange(project, expense, intent);
    if (!plan.ok) return;
    if (plan.unchanged || Object.keys(plan.patch).length === 0) return;
    if (plan.requiresConfirmation) {
      const ok = await dialog.confirm({
        title: 'Clear the budget line allocation?',
        message: plan.message,
      });
      if (!ok) return;
    }
    patch(plan.patch);
  };

  const chooseLine = (lineId: string | undefined) => {
    const plan = planExpenseLineChange(
      project,
      expense,
      lineId ? { kind: 'line', lineId } : { kind: 'account-level' },
    );
    if (isExpenseAllocationFailure(plan)) {
      void dialog.alert({ title: 'Cannot allocate that line', message: plan.error });
      return;
    }
    if (plan.unchanged || Object.keys(plan.patch).length === 0) return;
    patch(plan.patch);
  };

  const commitReceipt = (value: string) => {
    const text = value.trim();
    if (!text) {
      setReceiptError(false);
      patch({ receiptUrl: undefined });
      return;
    }
    if (!/^https?:\/\//i.test(text)) {
      setReceiptError(true);
      return;
    }
    setReceiptError(false);
    patch({ receiptUrl: text });
  };

  const removeExpense = async () => {
    const ok = await dialog.confirm({
      title: 'Delete this expense?',
      message: `“${expense.description}” will be removed from the cost report. Undo is available.`,
      danger: true,
      suppressKey: 'lemon_schedule_expense_delete',
    });
    if (ok) {
      dispatch({ type: 'DELETE_EXPENSE', payload: expense.id });
      onClose();
    }
  };

  const allocationDetail = allocation.kind === 'line'
    ? `${allocation.accountLabel} › ${allocation.lineLabel}`
    : allocation.kind === 'account-only'
      ? allocation.accountLabel
      : 'Not charged to an account';

  return (
    <Modal
      open
      onClose={onClose}
      title={`Expense — ${expense.description || 'Untitled'}`}
      width="max-w-2xl"
      footer={
        <ModalFooter>
          <Button variant="subtle" onClick={() => { void removeExpense(); }} className="text-red-600" disabled={readOnly}>
            <Trash2 className="w-3.5 h-3.5" /> Delete expense
          </Button>
          <div className="ml-auto text-xs font-semibold text-[color:var(--ui-text-strong)]">
            {formatMoney(expense.amountCents, settings)}
          </div>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="flex flex-col min-h-0 max-h-[70vh] overflow-hidden">
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[color:var(--ui-border)] space-y-2.5">
          <Seg
            variant="track"
            stretch
            tablist
            ariaLabel="Expense sections"
            value={tab}
            options={TAB_OPTIONS}
            onChange={value => switchTab(value as ExpenseTab)}
          />

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-expense-summary>
            <div className="flex items-baseline gap-1.5 shrink-0">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Amount</span>
              <span className="text-sm font-semibold text-[color:var(--ui-text-strong)]">{formatMoney(expense.amountCents, settings)}</span>
            </div>
            <button
              type="button"
              data-presence-anchor="expense:allocation-shortcut"
              onClick={() => switchTab('allocation')}
              title="Open Allocation"
              className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-1 text-[11px] text-[color:var(--ui-text)] hover:bg-[var(--ui-card-hover)]"
            >
              <Badge tone={allocation.kind === 'line' ? 'line' : 'neutral'}>{allocation.badge}</Badge>
              <span className="truncate max-w-[20rem]">{allocationDetail}</span>
              <span className="ml-0.5 inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold text-[color:var(--ui-text-muted)]">
                Edit allocation <ChevronRight className="w-3 h-3" />
              </span>
            </button>
            <span
              title={po ? `${po.number}${po.vendor ? ` · ${po.vendor}` : ''}` : 'No purchase order linked'}
              className="inline-flex shrink-0 items-center rounded-md border border-[color:var(--ui-border)] px-2 py-1 text-[11px] text-[color:var(--ui-text-muted)]"
            >
              {allocation.poLabel}
            </span>
            {allocation.warning && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-400">
                <TriangleAlert className="w-3 h-3 shrink-0" /> Check allocation
              </span>
            )}
          </div>

          {tab !== 'spend' && amountError && (
            <InactiveError
              message={`Spend amount needs attention: ${amountError} The previous amount was kept.`}
              actionLabel="Fix on Spend"
              onAction={() => switchTab('spend')}
            />
          )}
          {tab !== 'receipt' && receiptError && (
            <InactiveError
              message="Receipt link needs attention: enter a full http(s) link — receipts are never uploaded into the project."
              actionLabel="Open Receipt & Notes"
              onAction={() => switchTab('receipt')}
            />
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-custom">
          <div role="tabpanel" aria-label="Spend" hidden={tab !== 'spend'}>
            <Section title="Spend">
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Field label="Date">
                    {readOnly ? (
                      <span className="text-xs text-[color:var(--ui-text)]">{expense.date || '—'}</span>
                    ) : (
                      <DateField
                        value={expense.date ? [expense.date] : []}
                        onChange={dates => { if (dates.length) patch({ date: dates[dates.length - 1] }); }}
                        placeholder="Pick a date"
                        initialView={expense.date}
                      />
                    )}
                  </Field>
                  <Field label="Amount">
                    <MoneyField
                      cents={expense.amountCents}
                      onCommit={cents => patch({ amountCents: cents })}
                      readOnly={readOnly}
                      symbol={currencies.find(c => c.code === expense.currency)?.symbol || settings.currencySymbol}
                      ariaLabel="Expense amount"
                      onValidationChange={setAmountError}
                    />
                  </Field>
                </div>
                <Field label="Description">
                  <BudgetInput value={expense.description} onCommit={v => patch({ description: v || 'Expense' })} readOnly={readOnly} placeholder="What was bought" />
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Field label="Vendor">
                    <BudgetInput value={expense.vendor || ''} onCommit={v => patch({ vendor: v || undefined })} readOnly={readOnly} placeholder="Vendor / payee" />
                  </Field>
                  <Field label="Method">
                    <DropdownMenu
                      open={methodOpen}
                      onOpenChange={setMethodOpen}
                      width="w-44"
                      trigger={<LabelButton label={EXPENSE_METHOD_LABELS[expense.method]} disabled={!!readOnly} />}
                    >
                      {EXPENSE_METHODS.map(method => (
                        <DropdownItem
                          key={method}
                          onClick={() => { setMethodOpen(false); patch({ method: method as ExpenseMethod }); }}
                          icon={method === expense.method ? <span className="text-[10px]">✓</span> : undefined}
                        >
                          {EXPENSE_METHOD_LABELS[method]}
                        </DropdownItem>
                      ))}
                    </DropdownMenu>
                  </Field>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Field label="Status">
                    <DropdownMenu
                      open={statusOpen}
                      onOpenChange={setStatusOpen}
                      width="w-48"
                      trigger={<LabelButton label={EXPENSE_STATUS_LABELS[expense.status]} disabled={!!readOnly} />}
                    >
                      {EXPENSE_STATUSES.map(status => (
                        <DropdownItem
                          key={status}
                          onClick={() => { setStatusOpen(false); patch({ status: status as ExpenseStatus }); }}
                          icon={status === expense.status ? <span className="text-[10px]">✓</span> : undefined}
                        >
                          {EXPENSE_STATUS_LABELS[status]}
                        </DropdownItem>
                      ))}
                    </DropdownMenu>
                  </Field>
                  <Field label="Currency">
                    <DropdownMenu
                      open={currencyOpen}
                      onOpenChange={setCurrencyOpen}
                      width="w-44"
                      trigger={<LabelButton label={currencyLabel} disabled={!!readOnly || currencies.length === 0} />}
                    >
                      <DropdownItem
                        onClick={() => { setCurrencyOpen(false); patch({ currency: undefined }); }}
                        icon={!expense.currency ? <span className="text-[10px]">✓</span> : undefined}
                      >
                        Base ({settings.currency})
                      </DropdownItem>
                      {currencies.map(currency => (
                        <DropdownItem
                          key={currency.code}
                          onClick={() => { setCurrencyOpen(false); patch({ currency: currency.code }); }}
                          icon={currency.code === expense.currency ? <span className="text-[10px]">✓</span> : undefined}
                        >
                          {currency.symbol ? `${currency.symbol} ${currency.code}` : currency.code}
                        </DropdownItem>
                      ))}
                    </DropdownMenu>
                  </Field>
                </div>
                <Field label="PO">
                  <DropdownMenu
                    open={poOpen}
                    onOpenChange={setPoOpen}
                    width="w-72"
                    trigger={<LabelButton label={po ? `${po.number}${po.vendor ? ` · ${po.vendor}` : ''}` : 'No purchase order'} disabled={!!readOnly || purchaseOrders.length === 0} />}
                  >
                    <DropdownItem
                      onClick={() => { setPoOpen(false); patch({ poId: undefined }); }}
                      icon={!expense.poId ? <span className="text-[10px]">✓</span> : undefined}
                    >
                      No purchase order
                    </DropdownItem>
                    {purchaseOrders.map(item => (
                      <DropdownItem
                        key={item.id}
                        onClick={() => { setPoOpen(false); patch({ poId: item.id }); }}
                        icon={item.id === expense.poId ? <span className="text-[10px]">✓</span> : undefined}
                      >
                        {item.number}{item.vendor ? ` · ${item.vendor}` : ''}
                      </DropdownItem>
                    ))}
                  </DropdownMenu>
                </Field>
              </div>
            </Section>
          </div>

          <div role="tabpanel" aria-label="Allocation" hidden={tab !== 'allocation'}>
            <Section title="Allocation">
              <div className="space-y-2.5">
                <div className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2" data-expense-allocation-status>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Allocation status</span>
                    <Badge tone={allocation.kind === 'line' ? 'line' : 'neutral'}>{allocation.badge}</Badge>
                    <span className="text-xs text-[color:var(--ui-text-strong)] truncate">{allocation.kind === 'unallocated' ? 'Not charged to an account' : allocation.summary}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[color:var(--ui-text-muted)]">{allocation.detail}</p>
                  {allocation.warning && (
                    <p role="status" className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-400">
                      <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                      <span>{allocation.warning} The Cost Report posts it to the fallback shown above.</span>
                    </p>
                  )}
                  {expense.lineId && line && (
                    <p className="mt-1.5 text-[10px] text-[color:var(--ui-text-faint)]">
                      Changing the account confirms first and clears this line allocation; amount, PO and the rest of the expense stay intact.
                    </p>
                  )}
                </div>
                <Field label="Account">
                  <DropdownMenu
                    open={accountOpen}
                    onOpenChange={setAccountOpen}
                    width="w-72"
                    searchable
                    searchPlaceholder="Search accounts…"
                    trigger={<LabelButton label={accountLabel} disabled={!!readOnly || accounts.length === 0} />}
                  >
                    <DropdownItem
                      onClick={() => { setAccountOpen(false); void chooseAccount({ kind: 'unallocated' }); }}
                      icon={!account ? <span className="text-[10px]">✓</span> : undefined}
                      group="Unallocated"
                    >
                      Unallocated (no account)
                    </DropdownItem>
                    {accounts.map(item => {
                      const cat = categories.find(c => c.id === item.categoryId);
                      return (
                        <DropdownItem
                          key={item.id}
                          group={cat ? `${cat.number} ${cat.name}`.trim() : 'Accounts'}
                          onClick={() => { setAccountOpen(false); void chooseAccount({ kind: 'account', accountId: item.id }); }}
                          icon={item.id === account?.id ? <span className="text-[10px]">✓</span> : undefined}
                        >
                          {item.number} {item.name}
                        </DropdownItem>
                      );
                    })}
                  </DropdownMenu>
                </Field>
                <Field label="Line">
                  <DropdownMenu
                    open={lineOpen}
                    onOpenChange={setLineOpen}
                    width="w-72"
                    searchable={accountLines.length > 8}
                    searchPlaceholder="Search lines…"
                    trigger={<LabelButton label={lineLabel} disabled={!!readOnly || !account} />}
                  >
                    <DropdownItem
                      onClick={() => { setLineOpen(false); chooseLine(undefined); }}
                      icon={!line ? <span className="text-[10px]">✓</span> : undefined}
                    >
                      Account only (no line)
                    </DropdownItem>
                    {accountLines.map(item => (
                      <DropdownItem
                        key={item.id}
                        onClick={() => { setLineOpen(false); chooseLine(item.id); }}
                        icon={item.id === line?.id ? <span className="text-[10px]">✓</span> : undefined}
                      >
                        {item.description}
                      </DropdownItem>
                    ))}
                  </DropdownMenu>
                  {!account && (
                    <p className="text-[10px] text-[color:var(--ui-text-faint)] mt-1">
                      Pick an account to charge a specific budget line; without one it rolls into Unallocated.
                    </p>
                  )}
                </Field>
                {!budget && (
                  <p className="flex items-center gap-1.5 text-[11px] text-amber-400">
                    <Receipt className="w-3.5 h-3.5" /> No budget yet — this expense stays Unallocated until you create one.
                  </p>
                )}
              </div>
            </Section>
          </div>

          <div role="tabpanel" aria-label="Receipt & Notes" hidden={tab !== 'receipt'}>
            <Section title="Notes & receipt">
              <div className="space-y-2">
                <Field label="Receipt">
                  <BudgetInput
                    value={expense.receiptUrl || ''}
                    onCommit={commitReceipt}
                    readOnly={readOnly}
                    placeholder="https://… (link only)"
                  />
                  {receiptError && (
                    <p role="alert" className="text-[10px] text-red-400 mt-1">Enter a full http(s) link — receipts are never uploaded into the project.</p>
                  )}
                  {expense.receiptUrl && !receiptError && (
                    <a
                      href={expense.receiptUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[color:var(--ui-accent-header-fill)] hover:underline mt-1"
                    >
                      <ExternalLink className="w-3 h-3" /> Open receipt
                    </a>
                  )}
                </Field>
                <Field label="Notes">
                  <BudgetInput value={expense.notes || ''} onCommit={v => patch({ notes: v || undefined })} readOnly={readOnly} placeholder="Notes" />
                </Field>
              </div>
            </Section>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default ExpenseModal;
