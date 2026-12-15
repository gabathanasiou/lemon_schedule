import type { BudgetAccount, BudgetLine, Expense, Project } from '../../types';
import { activeBudgetVersion } from './model';

/**
 * Expense account/line allocation rules (roadmap 398) — the ONE module the
 * Expenses grid, the shared ExpenseModal and the Day Manager grid use. It is
 * pure: resolve account input, preview what changing account does to an
 * existing line, and validate an entire grid paste/edit batch before any
 * `UPDATE_EXPENSE` is dispatched.
 *
 * Rules:
 *  - Recommitting the SAME account (label, number or id) is a no-op for
 *    allocation: the existing `lineId` is kept, and no `lineId` key is sent.
 *  - A DIFFERENT account keeps `lineId` only when that line actually belongs
 *    to the new account. Otherwise the line is invalidated and the plan
 *    requires explicit confirmation; `lineId: undefined` is only ever written
 *    after that explicit choice (account-level allocation) or by the explicit
 *    "Account level (Unallocated)" pick in the modal.
 *  - Clearing the account is an explicit "Unallocated" target (or blank cell),
 *    and also confirms first when it would clear a real budget line.
 *  - Unknown typed/pasted account text is rejected — never turned into an
 *    unallocated expense — and an invalid row rejects the whole batch.
 *  - PO text resolves against existing PO numbers; unknown text is rejected,
 *    while the picker's `No PO` label or a blank/clear value detaches.
 *  - Plans only ever carry `accountId`/`lineId`; amount, vendor, date,
 *    status, notes and PO links are never touched by allocation plans.
 */

export type ExpenseAccountIntent =
  | { kind: 'account'; accountId: string }
  | { kind: 'unallocated' };

export type ExpenseAccountResolution =
  | ExpenseAccountIntent
  | { kind: 'unknown'; input: string };

const UNALLOCATED_INPUTS = new Set([
  'unallocated',
  'unallocated (no account)',
  'no account',
  '__none',
]);

function normalizeText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function budgetAccountLabel(account: Pick<BudgetAccount, 'number' | 'name'>): string {
  return `${account.number} ${account.name}`.trim();
}

function projectAccounts(project: Project): BudgetAccount[] {
  return project.budget?.accounts || [];
}

export interface EffectiveExpenseAccount {
  /** `line` when a valid active-version line resolves to an existing account;
   *  `account` when only `expense.accountId` resolves; else `unallocated`. */
  kind: 'line' | 'account' | 'unallocated';
  /** Valid account the Cost Report posts the expense to (line's account first). */
  account?: BudgetAccount;
  /** Valid active-version line, when `expense.lineId` resolves. */
  line?: BudgetLine;
  /** True when `expense.lineId` no longer resolves on the active budget version. */
  lineMissing: boolean;
  /** True when the line exists but its account is missing. */
  lineAccountMissing: boolean;
  /** True when `expense.accountId` refers to no existing account. */
  accountMissing: boolean;
}

/**
 * ONE line-first account resolution shared by the Cost Report, expense
 * display/summary, ledger filters and account re-assignment planning.
 * A valid budget line (active version, under an existing account) wins;
 * otherwise a valid `expense.accountId`; stale references degrade to
 * Unallocated so every surface agrees.
 */
export function resolveExpenseAccount(
  project: Pick<Project, 'budget'>,
  expense: Pick<Expense, 'accountId' | 'lineId'>,
): EffectiveExpenseAccount {
  const budget = project.budget;
  const lines = activeBudgetVersion(budget)?.lines || [];
  const accounts = budget?.accounts || [];
  const line = expense.lineId ? lines.find(l => l.id === expense.lineId) : undefined;
  const lineAccount = line ? accounts.find(a => a.id === line.accountId) : undefined;
  const accountRef = expense.accountId ? accounts.find(a => a.id === expense.accountId) : undefined;
  const lineMissing = !!expense.lineId && !line;
  const lineAccountMissing = !!line && !lineAccount;
  const accountMissing = !!expense.accountId && !accountRef;

  if (line && lineAccount) {
    return { kind: 'line', account: lineAccount, line, lineMissing, lineAccountMissing, accountMissing };
  }
  if (accountRef) {
    return { kind: 'account', account: accountRef, line, lineMissing, lineAccountMissing, accountMissing };
  }
  return { kind: 'unallocated', line, lineMissing, lineAccountMissing, accountMissing };
}

/** Lines in the active budget version — the same lines the Cost Report and
 *  the expense editor read. */
export function expenseBudgetLines(project: Project): BudgetLine[] {
  return activeBudgetVersion(project.budget)?.lines || [];
}

/** Resolve pasted/typed account text (label, number, id, or explicit
 *  "Unallocated"/blank) against the chart. Ambiguous labels are unknown. */
export function resolveExpenseAccountInput(
  project: Project,
  raw: string | null | undefined,
): ExpenseAccountResolution {
  const input = String(raw ?? '').trim();
  if (!input) return { kind: 'unallocated' };
  const normalized = normalizeText(input);
  if (UNALLOCATED_INPUTS.has(normalized)) return { kind: 'unallocated' };

  const accounts = projectAccounts(project);
  if (accounts.length === 0) return { kind: 'unknown', input };

  const byId = accounts.find(a => a.id === input)
    || accounts.find(a => a.id.toLowerCase() === normalized);
  if (byId) return { kind: 'account', accountId: byId.id };

  const byLabel = accounts.filter(a => normalizeText(budgetAccountLabel(a)) === normalized);
  if (byLabel.length === 1) return { kind: 'account', accountId: byLabel[0].id };
  if (byLabel.length > 1) return { kind: 'unknown', input };

  const byNumber = accounts.filter(a => normalizeText(a.number) === normalized);
  if (byNumber.length === 1) return { kind: 'account', accountId: byNumber[0].id };
  return { kind: 'unknown', input };
}

export interface ClearedExpenseLine {
  id: string;
  description: string;
  accountId: string;
  accountLabel: string;
}

export interface ExpenseAllocationPlan {
  ok: true;
  /** True when the target equals the current allocation (nothing to send). */
  unchanged: boolean;
  /** Only ever `accountId`/`lineId`; `lineId` appears only when clearing or
   *  reassigning it. A same-account edit returns `{}`. */
  patch: Partial<Pick<Expense, 'accountId' | 'lineId'>>;
  accountId?: string;
  lineId?: string;
  clearsLine: boolean;
  clearedLine?: ClearedExpenseLine;
  /** True only when a real budget line would be cleared; the caller must
   *  confirm before dispatching `patch`. */
  requiresConfirmation: boolean;
  /** Human consequence preview for the confirmation dialog. */
  message?: string;
}

export interface ExpenseAllocationFailure {
  ok: false;
  error: string;
}

export type ExpenseAccountPlanResult = ExpenseAllocationPlan | ExpenseAllocationFailure;

/** Narrow a failed account/line plan (works without strictNullChecks). */
export function isExpenseAllocationFailure(
  result: ExpenseAccountPlanResult | ExpenseLinePlanResult,
): result is ExpenseAllocationFailure {
  return result.ok === false;
}

function accountLabelOf(project: Project, accountId: string | undefined): string {
  if (!accountId) return 'Unallocated';
  const account = projectAccounts(project).find(a => a.id === accountId);
  return account ? budgetAccountLabel(account) : 'Unallocated';
}

function clearedLineOf(project: Project, line: BudgetLine): ClearedExpenseLine {
  return {
    id: line.id,
    description: line.description || 'Untitled line',
    accountId: line.accountId,
    accountLabel: accountLabelOf(project, line.accountId),
  };
}

/** Preview/plan moving an expense to an account or explicit Unallocated. */
export function planExpenseAccountChange(
  project: Project,
  expense: Pick<Expense, 'description' | 'accountId' | 'lineId'>,
  intent: ExpenseAccountIntent,
): ExpenseAccountPlanResult {
  const lines = expenseBudgetLines(project);
  const currentLine = expense.lineId ? lines.find(l => l.id === expense.lineId) : undefined;
  const currentLineInfo = currentLine ? clearedLineOf(project, currentLine) : undefined;
  const description = expense.description || 'expense';
  // A valid line is the authority for the effective account (the Cost Report
  // and expenseAccountLabel resolve through the line first).
  const effectiveAccountId = resolveExpenseAccount(project, expense).account?.id;

  if (intent.kind === 'account') {
    const targetAccount = projectAccounts(project).find(a => a.id === intent.accountId);
    if (!targetAccount) {
      return { ok: false, error: 'That budget account no longer exists.' };
    }
    const targetLabel = budgetAccountLabel(targetAccount);

    if (intent.accountId === effectiveAccountId) {
      const accountCorrected = expense.accountId !== intent.accountId;
      return {
        ok: true,
        unchanged: !accountCorrected,
        patch: accountCorrected ? { accountId: intent.accountId } : {},
        accountId: intent.accountId,
        lineId: expense.lineId,
        clearsLine: false,
        requiresConfirmation: false,
      };
    }

    // A line that already belongs to the target account stays compatible
    // (folded into the effective-account check above). Otherwise it is
    // invalidated and the caller must confirm before the patch is applied.
    const patch: Partial<Pick<Expense, 'accountId' | 'lineId'>> = { accountId: intent.accountId };
    if (expense.lineId) patch.lineId = undefined;
    return {
      ok: true,
      unchanged: false,
      patch,
      accountId: intent.accountId,
      lineId: undefined,
      clearsLine: !!currentLineInfo,
      clearedLine: currentLineInfo,
      requiresConfirmation: !!currentLineInfo,
      message: currentLineInfo
        ? `“${description}” is allocated to line “${currentLineInfo.description}” under ${currentLineInfo.accountLabel}. Moving it to ${targetLabel} will clear that line allocation and charge ${targetLabel} at account level. You can pick a new line under ${targetLabel} in the expense editor.`
        : undefined,
    };
  }

  // Explicit Unallocated (no account): clears account and any line.
  const hasAccount = expense.accountId !== undefined;
  const hasLineRef = !!expense.lineId;
  if (!hasAccount && !hasLineRef) {
    return {
      ok: true,
      unchanged: true,
      patch: {},
      accountId: undefined,
      lineId: undefined,
      clearsLine: false,
      requiresConfirmation: false,
    };
  }
  const patch: Partial<Pick<Expense, 'accountId' | 'lineId'>> = {};
  if (hasAccount) patch.accountId = undefined;
  if (hasLineRef) patch.lineId = undefined;
  return {
    ok: true,
    unchanged: false,
    patch,
    accountId: undefined,
    lineId: undefined,
    clearsLine: !!currentLineInfo,
    clearedLine: currentLineInfo,
    requiresConfirmation: !!currentLineInfo,
    message: currentLineInfo
      ? `“${description}” is allocated to line “${currentLineInfo.description}” under ${currentLineInfo.accountLabel}. Clearing the account removes the account and its line allocation, leaving the expense Unallocated.`
      : undefined,
  };
}

export type ExpenseLineIntent =
  | { kind: 'line'; lineId: string }
  | { kind: 'account-level' };

export interface ExpenseLinePlan {
  ok: true;
  unchanged: boolean;
  patch: Partial<Pick<Expense, 'accountId' | 'lineId'>>;
  accountId?: string;
  lineId?: string;
}

export type ExpenseLinePlanResult = ExpenseLinePlan | ExpenseAllocationFailure;

/** Preview/plan picking a line (or the explicit account-level choice) in the
 *  expense editor. Choosing account level keeps the account and clears the
 *  line; choosing a line also pins its owning account. */
export function planExpenseLineChange(
  project: Project,
  expense: Pick<Expense, 'accountId' | 'lineId'>,
  intent: ExpenseLineIntent,
): ExpenseLinePlanResult {
  if (intent.kind === 'account-level') {
    // Account-level means the EFFECTIVE line-first account, not a stale raw
    // expense.accountId. Line-only and mismatched records therefore keep (or
    // normalise to) their effective account when the line is cleared.
    const effectiveAccountId = resolveExpenseAccount(project, expense).account?.id;
    const hasLineRef = !!expense.lineId;
    const accountDiffers = expense.accountId !== effectiveAccountId;
    if (!hasLineRef && !accountDiffers) {
      return { ok: true, unchanged: true, patch: {}, accountId: effectiveAccountId, lineId: undefined };
    }
    const patch: Partial<Pick<Expense, 'accountId' | 'lineId'>> = {};
    if (hasLineRef) patch.lineId = undefined;
    if (accountDiffers) patch.accountId = effectiveAccountId;
    return {
      ok: true,
      unchanged: false,
      patch,
      accountId: effectiveAccountId,
      lineId: undefined,
    };
  }

  const line = expenseBudgetLines(project).find(l => l.id === intent.lineId);
  if (!line) return { ok: false, error: 'That budget line no longer exists under the active budget.' };
  const account = projectAccounts(project).find(a => a.id === line.accountId);
  if (!account) return { ok: false, error: 'That budget line has no valid account.' };
  const patch: Partial<Pick<Expense, 'accountId' | 'lineId'>> = {};
  if (expense.lineId !== line.id) patch.lineId = line.id;
  if (expense.accountId !== line.accountId) patch.accountId = line.accountId;
  return {
    ok: true,
    unchanged: Object.keys(patch).length === 0,
    patch,
    accountId: line.accountId,
    lineId: line.id,
  };
}

export interface ExpenseAccountBatchEdit {
  expenseId: string;
  input: string;
}

export interface ExpenseAccountBatchFailure {
  expenseId: string;
  input: string;
  description: string;
  error: string;
}

export interface PlannedExpenseAccountChange {
  expenseId: string;
  plan: ExpenseAllocationPlan;
}

export type ExpenseAccountBatchPlan =
  | { ok: false; failures: ExpenseAccountBatchFailure[] }
  | {
      ok: true;
      plans: PlannedExpenseAccountChange[];
      requiresConfirmation: boolean;
      confirmationTitle?: string;
      confirmationMessage?: string;
    };

export type ExpenseAccountBatchSuccess = Extract<ExpenseAccountBatchPlan, { ok: true }>;

export function isExpenseAccountBatchFailure(
  batch: ExpenseAccountBatchPlan,
): batch is Extract<ExpenseAccountBatchPlan, { ok: false }> {
  return batch.ok === false;
}

/**
 * Validate a whole grid account edit/paste batch BEFORE anything is
 * dispatched. Any unknown account rejects the entire batch (no partial
 * writes; prior accounts and lines stay intact) and reports every bad row.
 * Valid plans are returned in edit order; confirmation plans carry the
 * combined consequence preview.
 */
export function planExpenseAccountBatch(
  project: Project,
  expenses: readonly Expense[],
  edits: readonly ExpenseAccountBatchEdit[],
): ExpenseAccountBatchPlan {
  const byId = new Map(expenses.map(e => [e.id, e]));
  const working = new Map<string, Expense>();
  const failures: ExpenseAccountBatchFailure[] = [];
  const plans: PlannedExpenseAccountChange[] = [];

  for (const edit of edits) {
    const current = working.get(edit.expenseId) || byId.get(edit.expenseId);
    if (!current) continue;
    const description = current.description || 'expense';
    const resolution = resolveExpenseAccountInput(project, edit.input);
    if (resolution.kind === 'unknown') {
      failures.push({
        expenseId: edit.expenseId,
        input: edit.input,
        description,
        error: `Account “${edit.input.trim()}” not found for “${description}” — use an existing account label, account number, or “Unallocated”.`,
      });
      continue;
    }
    const result = planExpenseAccountChange(project, current, resolution);
    if (isExpenseAllocationFailure(result)) {
      failures.push({
        expenseId: edit.expenseId,
        input: edit.input,
        description,
        error: `${result.error} (${description})`,
      });
      continue;
    }
    plans.push({ expenseId: edit.expenseId, plan: result });
    if (Object.keys(result.patch).length > 0) {
      working.set(edit.expenseId, { ...current, ...result.patch });
    }
  }

  if (failures.length > 0) return { ok: false, failures };

  const confirmationPlans = plans.filter(p => p.plan.requiresConfirmation);
  const messages = confirmationPlans
    .map(p => p.plan.message)
    .filter((message): message is string => !!message);
  const requiresConfirmation = confirmationPlans.length > 0;
  return {
    ok: true,
    plans,
    requiresConfirmation,
    confirmationTitle: requiresConfirmation
      ? (confirmationPlans.length === 1
          ? 'Clear the budget line allocation?'
          : `Clear ${confirmationPlans.length} budget line allocations?`)
      : undefined,
    confirmationMessage: requiresConfirmation ? messages.join(' ') : undefined,
  };
}

// ---- PO references (roadmap 422) -------------------------------------------

export type ExpensePoResolution =
  | { kind: 'po'; poId: string }
  | { kind: 'none' }
  | { kind: 'unknown'; input: string };

/** Resolve a PO grid value against existing purchase orders. Only the
 *  picker's explicit `No PO` label and a blank/clear value detach the PO; an
 *  existing PO number (case-insensitive) selects it; anything else is unknown
 *  and rejected by the grid's preflight before any write. */
export function resolveExpensePoInput(
  project: Pick<Project, 'purchaseOrders'>,
  raw: string | null | undefined,
): ExpensePoResolution {
  const input = String(raw ?? '').trim();
  if (!input) return { kind: 'none' };
  const normalized = normalizeText(input);
  if (normalized === 'no po') return { kind: 'none' };
  const matches = (project.purchaseOrders || []).filter(po => normalizeText(po.number) === normalized);
  if (matches.length === 1) return { kind: 'po', poId: matches[0].id };
  return { kind: 'unknown', input };
}
