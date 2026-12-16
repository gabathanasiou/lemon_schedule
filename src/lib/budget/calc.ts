import type {
  Budget, BudgetAccount, BudgetCategory, BudgetGroupKind, BudgetLine, BudgetMarkup,
  BudgetSettings, BudgetVersion, MoneyCents, Project,
} from '../../types';
import {
  activeBudgetVersion, budgetGroupRollup, budgetVersionSettings,
} from './model';
import {
  evaluateGlobals, formulaLineRefDetails, QTY_NEGATIVE_MESSAGE, resolveLinePropertyGraph,
  type FormulaLinkQtyState,
} from './formula';
import { computeLineFringes, fringeRangeBases, roundHalfUp } from './fringes';
import { activeLineConversion, isFixedFeeLine, SCHEDULE_SOURCE_UNIT_ID } from './units';
import { isEstimatedIncentiveMarkup, isWholeBudgetMarkup } from './markupScope';
import {
  computeScheduleQuantities, computeSystemGlobals, lineBaseQtyState, lineLinkQtyContext,
  scheduleQtyFor, scheduleSourceIssue, ScheduleQuantities,
} from './scheduleSync';
import { currencySymbolOf } from './format';

/**
 * `computeBudget(project)` — the ONE read model for budget totals
 * (`docs/BUDGETING.md` §4). Pure, memoizable, never mutates project state.
 * Every surface and report renders from this; no component does arithmetic.
 */

export interface BudgetError {
  message: string;
  lineId?: string;
  accountId?: string;
  categoryId?: string;
}

export interface FringeLineItem {
  id: string;
  name: string;
  cents: number;
  percent?: number;
}

export interface ComputedBudgetLine {
  line: BudgetLine;
  account: BudgetAccount;
  category: BudgetCategory;
  qty: number;
  rateCents: number;
  multiplier: number;
  /** Amounts in the line's own currency. */
  localBaseCents: MoneyCents;
  localFringeCents: MoneyCents;
  localTotalCents: MoneyCents;
  /** Amounts converted to the base currency (account/grand totals use these). */
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  currency: string;
  currencySymbol: string;
  fringes: FringeLineItem[];
  errors: string[];
  /** True when the quantity follows the schedule right now. */
  linked: boolean;
  /** True when a linked line's quantity is pinned by an override. */
  pinned: boolean;
  /** The quantity the schedule says, even when overridden (drift display). */
  scheduleQty?: number;
  /** Schedules count production days; set when the line carries a source. */
  sourceUnitId?: string;
  /** Explicit conversion currently applied to an unpinned linked quantity. */
  conversion?: { fromUnit: string; toUnit: string };
  /** True for new fixed-fee deals (Rate once; Qty/Mult = 1). */
  fixedFee: boolean;
  /** Package D: false when excluded by the version's section or custom-group
   *  exclusions (any exclusion wins). Excluded lines stay visible but do not
   *  contribute to account/category/grand totals or markups. */
  included: boolean;
  /** Human reasons why this line is excluded (empty when included). */
  exclusionReasons: string[];
  /** Non-void expenses / open POs recorded against this line (base cents). */
  recordedSpendCents: MoneyCents;
  /** True when excluded AND has recorded spend — never hidden to balance a scenario. */
  excludedWithSpend: boolean;
  /** Included line formulas that reference an excluded line (kept bound to
   *  its effective values; disclosed so the dependency is never silent). */
  excludedDependencyLineIds: string[];
}

export interface ComputedBudgetAccount {
  account: BudgetAccount;
  category: BudgetCategory;
  lines: ComputedBudgetLine[];
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  errors: BudgetError[];
}

export interface ComputedBudgetCategory {
  category: BudgetCategory;
  accounts: ComputedBudgetAccount[];
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  /** Share of grand total, 0–100 (one decimal in the UI). */
  percentOfGrand: number;
  inBudget: boolean;
  errors: BudgetError[];
}

export interface ComputedBudgetMarkup {
  markup: BudgetMarkup;
  /** Positive magnitude before the sign is applied. */
  cents: MoneyCents;
  /** +1 (markup/charge) or −1 (discount/credit). */
  sign: 1 | -1;
  /** True for a credit marked as an estimated incentive (below gross). */
  incentive: boolean;
  /** True when the markup has a restricted scope (never compounds in V1). */
  scoped: boolean;
  qualifyingLineCount: number;
  qualifyingBaseCents: MoneyCents;
  qualifyingFringeCents: MoneyCents;
  /** Qualifying amount used by the rate (base, fringes or both). */
  qualifyingCents: MoneyCents;
  /** Base after any legacy whole-budget compounding. */
  appliedBaseCents: MoneyCents;
  explanation?: string;
  missingTargets?: string[];
}

/** Per-version group summary for scenarios/inspector (before general markups). */
export interface ComputedBudgetGroupSummary {
  id: string;
  name: string;
  color?: string;
  /** Built-in section (excludes its category rollup) or custom line tag. */
  kind: 'section' | 'custom';
  rollupKind?: BudgetGroupKind;
  /** True when excluded in this version. */
  excluded: boolean;
  /** All matching lines in this scope (including excluded lines). */
  lineCount: number;
  /** Matching lines currently included in totals. */
  includedLineCount: number;
  /** Currently included matching lines' total (base+fringes, before markups). */
  subtotalCents: MoneyCents;
  /** Change to that subtotal if this group's exclusion is toggled:
   *  amount removed when currently included, amount restored when excluded. */
  toggleSubtotalCents: MoneyCents;
  toggleLineCount: number;
}

export interface BudgetModel {
  budget: Budget;
  version: BudgetVersion;
  /** The schedule read the quantities came from (reused by the review diff). */
  quantities: ScheduleQuantities;
  settings: BudgetSettings;
  categories: ComputedBudgetCategory[];
  markups: ComputedBudgetMarkup[];
  globals: Record<string, number>;
  globalErrors: Record<string, string>;
  /** Grand totals in base cents. */
  totals: {
    baseCents: MoneyCents;
    fringeCents: MoneyCents;
    /** Included line costs before any adjustments (base + fringes). */
    subtotalCents: MoneyCents;
    /** Signed ordinary adjustments (markups, charges, ordinary discounts/credits). */
    ordinaryAdjustmentCents: MoneyCents;
    /** Gross estimate after ordinary adjustments, before estimated incentives. */
    grossTotalCents: MoneyCents;
    /** Signed estimated incentives (negative when a rebate is expected). */
    estimatedIncentiveCents: MoneyCents;
    /** Gross + estimated incentives. */
    netTotalCents: MoneyCents;
    /** All signed adjustments (ordinary + estimated incentives); legacy meaning. */
    markupCents: MoneyCents;
    /** Net total (existing total fields keep their historical meaning). */
    grandTotalCents: MoneyCents;
    byGroup: Record<BudgetGroupKind, MoneyCents>;
    percentByGroup: Record<BudgetGroupKind, number>;
  };
  errors: BudgetError[];
  linkedLineCount: number;
  pinnedLineCount: number;
  lineCount: number;
  /** Per-version section/custom group inclusion summary. */
  groupSummaries: ComputedBudgetGroupSummary[];
  /** Recorded spend (base cents) on excluded lines + their ids (flagged never hidden). */
  excludedSpendCents: MoneyCents;
  excludedSpendLineIds: string[];
  excludedSpendAccountIds: string[];
  excludedLineCount: number;
  /** Included formulas referencing excluded lines (kept effective, disclosed). */
  excludedReferenceDependencies: { excludedLineId: string; dependentLineId: string }[];
  /** True when a line formula error (including refs/LINK_QTY/domain errors)
   *  means the model's totals exclude/zero an affected line — totals are incomplete. */
  totalsIncomplete: boolean;
  /** Number of computed lines carrying a formula error (Qty/Rate/X). */
  formulaErrorCount: number;
  /** Ids of the lines counted by `formulaErrorCount`. */
  formulaErrorLineIds: string[];
}

function roundToCents(value: number): MoneyCents {
  return roundHalfUp(value);
}

const BUILTIN_SECTION_KINDS = new Set(['atl', 'btl', 'post', 'other']);

function markupGroupMatches(scopeGroupId: string, category: BudgetCategory, line: BudgetLine): boolean {
  if (scopeGroupId === category.group) return true;
  if (BUILTIN_SECTION_KINDS.has(scopeGroupId)) return scopeGroupId === category.group;
  const rollup = budgetGroupRollup(scopeGroupId);
  if (rollup) return rollup === category.group;
  return (line.groups || []).includes(scopeGroupId);
}

/** Package E: line-level scope match. Whole-budget legacy scopes qualify every
 *  included line; restricted scopes match ANY selected category/account/group
 *  and explicit empty scopes match nothing (never fall back to whole budget). */
function markupLineQualifies(
  markup: BudgetMarkup,
  category: BudgetCategory,
  account: BudgetAccount,
  line: BudgetLine,
): boolean {
  const except = markup.except;
  if (except) {
    if (except.categories?.includes(category.id)) return false;
    if (except.accounts?.includes(account.id)) return false;
    if (except.groups?.some(groupId => markupGroupMatches(groupId, category, line))) return false;
  }
  if (isWholeBudgetMarkup(markup)) return true;
  const scope = markup.appliesTo;
  if (!scope || scope.all === false) {
    // An explicit all:false without any selected target is an empty scope.
    return false;
  }
  if (scope.categories?.includes(category.id)) return true;
  if (scope.accounts?.includes(account.id)) return true;
  if (scope.groups?.some(groupId => markupGroupMatches(groupId, category, line))) return true;
  return false;
}

/** Compute signed markup rows from included lines in base currency. A line is
 *  counted once even when it matches several selected tags. */
function computeMarkups(
  markups: BudgetMarkup[],
  categories: ComputedBudgetCategory[],
  budget: Budget,
): { rows: ComputedBudgetMarkup[]; totalCents: number; ordinaryCents: number; incentiveCents: number } {
  const rows: ComputedBudgetMarkup[] = [];
  let total = 0;
  let ordinary = 0;
  let incentives = 0;
  let priorQualified = 0;
  const categoryIds = new Set((budget.categories || []).map(c => c.id));
  const accountIds = new Set((budget.accounts || []).map(a => a.id));
  const groupIds = new Set((budget.groups || []).map(g => g.id));
  const sorted = [...markups].sort((a, b) => a.sort - b.sort);
  for (const markup of sorted) {
    const mode = markup.marksUp || 'both';
    const scoped = !isWholeBudgetMarkup(markup);
    const incentive = isEstimatedIncentiveMarkup(markup);
    const scope = markup.appliesTo;
    const scopeKeys = scope
      ? (scope.categories?.length || 0) + (scope.accounts?.length || 0) + (scope.groups?.length || 0)
      : 0;
    const emptyScope = scoped && scopeKeys === 0;
    const missingTargets: string[] = [];
    if (scoped && scope) {
      for (const id of scope.categories || []) if (!categoryIds.has(id)) missingTargets.push(`category ${id}`);
      for (const id of scope.accounts || []) if (!accountIds.has(id)) missingTargets.push(`account ${id}`);
      for (const id of scope.groups || []) {
        if (!groupIds.has(id) && !BUILTIN_SECTION_KINDS.has(id)) missingTargets.push(`group ${id}`);
      }
    }
    let qualifyingLineCount = 0;
    let qualifyingBaseCents = 0;
    let qualifyingFringeCents = 0;
    if (!emptyScope) {
      for (const cat of categories) {
        if (!cat.inBudget) continue;
        for (const acc of cat.accounts) {
          for (const line of acc.lines) {
            if (!line.included) continue;
            if (!markupLineQualifies(markup, cat.category, acc.account, line.line)) continue;
            qualifyingLineCount += 1;
            qualifyingBaseCents += line.baseCents;
            qualifyingFringeCents += line.fringeCents;
          }
        }
      }
    }
    const qualifyingCents = mode === 'base'
      ? qualifyingBaseCents
      : mode === 'fringes' ? qualifyingFringeCents : qualifyingBaseCents + qualifyingFringeCents;
    // New scoped adjustments are non-compounding in V1; legacy whole-budget
    // compounding keeps its exact prior-qualified base.
    let appliedBaseCents = qualifyingCents;
    if (!scoped && markup.compound) appliedBaseCents += priorQualified;
    let cents = markup.calc === 'percent'
      ? roundToCents((appliedBaseCents * (markup.percent || 0)) / 100)
      : Math.abs(markup.amountCents || 0);
    if (markup.capCents != null) cents = Math.min(cents, Math.abs(markup.capCents));
    let explanation: string | undefined;
    if (emptyScope) {
      cents = 0;
      explanation = 'Empty scope — choose at least one group, or use Whole budget.';
    } else if (scoped && qualifyingLineCount === 0) {
      // Scoped flat amounts apply once only when the scope matches; percent is
      // already zero. Missing targets are reported, never replaced by all lines.
      if (markup.calc === 'flat') cents = 0;
      explanation = missingTargets.length > 0
        ? `Missing target: ${missingTargets.join(', ')}.`
        : 'No included lines match this scope.';
    } else if (missingTargets.length > 0) {
      explanation = `Missing target: ${missingTargets.join(', ')}.`;
    }
    const sign: 1 | -1 = markup.kind === 'discount' || markup.kind === 'credit' ? -1 : 1;
    total += sign * cents;
    if (incentive) incentives += sign * cents;
    else {
      ordinary += sign * cents;
      priorQualified += cents;
    }
    rows.push({
      markup,
      cents,
      sign,
      incentive,
      scoped,
      qualifyingLineCount,
      qualifyingBaseCents,
      qualifyingFringeCents,
      qualifyingCents,
      appliedBaseCents,
      ...(explanation ? { explanation } : {}),
      ...(missingTargets.length > 0 ? { missingTargets } : {}),
    });
  }
  return { rows, totalCents: total, ordinaryCents: ordinary, incentiveCents: incentives };
}

export interface ComputeBudgetOptions {
  versionId?: string;
  /** Reuse an already-computed schedule read (one per surface). */
  quantities?: ScheduleQuantities;
  /** Precomputed system globals (derived from the quantities when omitted). */
  systemGlobals?: Record<string, number>;
  /** Print/scope narrowing (roadmap 363). Totals and markups recompute from
   *  the included categories/accounts/lines — never a filtered view of the
   *  full totals. */
  filter?: BudgetFilter;
}

/** Budget print/scope filter. Omitted list = no restriction; an empty list
 *  selects none (the same unset-vs-empty contract as the report block). */
export interface BudgetFilter {
  /** Category group quick-scope (ATL/BTL/Post/Other). */
  categoryGroups?: BudgetGroupKind[];
  /** Category ids. */
  categories?: string[];
  /** Account ids. */
  accounts?: string[];
  /** Library line-group ids; a line matches when it carries ANY selected group. */
  groups?: string[];
}

export function budgetCategoryMatches(filter: BudgetFilter | undefined, category: BudgetCategory): boolean {
  if (!filter) return true;
  if (filter.categoryGroups && !filter.categoryGroups.includes(category.group)) return false;
  if (filter.categories && !filter.categories.includes(category.id)) return false;
  return true;
}

export function budgetAccountMatches(filter: BudgetFilter | undefined, category: BudgetCategory, account: BudgetAccount): boolean {
  if (!budgetCategoryMatches(filter, category)) return false;
  if (filter?.accounts && !filter.accounts.includes(account.id)) return false;
  return true;
}

export function budgetLineMatches(filter: BudgetFilter | undefined, category: BudgetCategory, account: BudgetAccount, line: BudgetLine): boolean {
  if (!budgetAccountMatches(filter, category, account)) return false;
  if (filter?.groups && !(line.groups || []).some(g => filter.groups!.includes(g))) return false;
  return true;
}

export function computeBudget(project: Project, options: ComputeBudgetOptions = {}): BudgetModel | null {
  const budget = project.budget;
  if (!budget) return null;
  const version = options.versionId
    ? budget.versions.find(v => v.id === options.versionId) || activeBudgetVersion(budget)
    : activeBudgetVersion(budget);
  if (!version) return null;

  const settings = budgetVersionSettings(budget, version);
  const quantities = options.quantities ?? computeScheduleQuantities(project);
  const systemGlobals = options.systemGlobals ?? computeSystemGlobals(project, quantities);
  const { values: globals, errors: globalErrors } = evaluateGlobals(budget.globals || [], systemGlobals, budget.units || []);

  const errors: BudgetError[] = [];
  // Package D (RM-426 option A): version-specific exclusions. Both built-in
  // sections and custom groups toggle per version; ANY exclusion wins.
  const excludedSections = new Set<BudgetGroupKind>(version.excludedSections || []);
  const excludedGroups = new Set<string>(version.excludedGroups || []);
  const groupNameById = new Map<string, string>((budget.groups || []).map(g => [g.id, g.name || 'Group']));
  const sectionLabel = (kind: BudgetGroupKind) => {
    const group = (budget.groups || []).find(g => budgetGroupRollup(g.id) === kind);
    return group?.name || kind;
  };
  const exclusionReasonsFor = (line: BudgetLine, category: BudgetCategory | undefined): string[] => {
    const reasons: string[] = [];
    if (category && excludedSections.has(category.group)) reasons.push(`${sectionLabel(category.group)} excluded`);
    for (const groupId of line.groups || []) {
      if (excludedGroups.has(groupId)) reasons.push(`${groupNameById.get(groupId) || 'Group'} excluded`);
    }
    return reasons;
  };

  // Recorded spend (never hidden or removed to balance a scenario). Mirrors
  // the Cost Report basis exactly: signed actual/paid expenses + committed
  // expenses without a PO + open/partial PO remaining (PO-charged expenses are
  // not double-counted). Presence is tracked separately so a fully refunded
  // line still surfaces the "recorded spend" warning even at net zero.
  const lineIdsForSpend = new Set((version.lines || []).map(line => line.id));
  const accountIdSet = new Set(budget.accounts.map(account => account.id));
  const lineAccountForSpend = new Map((version.lines || []).map(line => [line.id, line.accountId]));
  const recordedSpendByLine = new Map<string, number>();
  const recordedSpendByAccount = new Map<string, number>();
  const spendActivityLines = new Set<string>();
  const spendActivityAccounts = new Set<string>();
  const addSpend = (map: Map<string, number>, activity: Set<string>, id: string | undefined, cents: number) => {
    if (!id || !Number.isFinite(cents) || cents === 0) return;
    map.set(id, (map.get(id) || 0) + cents);
    activity.add(id);
  };
  const expenseLine = (expense: { lineId?: string; accountId?: string }): string | undefined => {
    if (expense.lineId && lineIdsForSpend.has(expense.lineId) && accountIdSet.has(lineAccountForSpend.get(expense.lineId) || '')) return expense.lineId;
    return undefined;
  };
  const expenseAccount = (expense: { lineId?: string; accountId?: string }): string | undefined => (
    expense.accountId && accountIdSet.has(expense.accountId) ? expense.accountId : undefined
  );
  const expenseStatus = (status: string | undefined) => status || 'actual';
  const isActualLike = (status: string | undefined) => {
    const value = expenseStatus(status);
    return value === 'actual' || value === 'paid';
  };
  const isCommittedLike = (status: string | undefined) => expenseStatus(status) === 'committed';
  const expenses = project.expenses || [];
  for (const expense of expenses) {
    const status = expenseStatus(expense.status);
    if (status === 'void' || status === 'planned') continue;
    const lineId = expenseLine(expense);
    const accountId = expenseAccount(expense);
    const amount = expense.amountCents || 0;
    if (!(isActualLike(status) || (isCommittedLike(status) && !expense.poId))) continue;
    if (lineId) addSpend(recordedSpendByLine, spendActivityLines, lineId, amount);
    else if (accountId) addSpend(recordedSpendByAccount, spendActivityAccounts, accountId, amount);
  }
  for (const po of project.purchaseOrders || []) {
    if (po.status !== 'open' && po.status !== 'partial') continue;
    const charged = expenses
      .filter(expense => expense.poId === po.id && (isActualLike(expense.status) || isCommittedLike(expense.status)))
      .reduce((sum, expense) => sum + (expense.amountCents || 0), 0);
    const remaining = Math.max(0, (po.amountCents || 0) - charged);
    if (remaining === 0) continue;
    if (po.lineId && lineIdsForSpend.has(po.lineId) && accountIdSet.has(lineAccountForSpend.get(po.lineId) || '')) {
      addSpend(recordedSpendByLine, spendActivityLines, po.lineId, remaining);
    } else if (po.accountId && accountIdSet.has(po.accountId)) {
      addSpend(recordedSpendByAccount, spendActivityAccounts, po.accountId, remaining);
    }
  }

  const accountById = new Map(budget.accounts.map(a => [a.id, a]));
  const categoryById = new Map(budget.categories.map(c => [c.id, c]));
  const filter = options.filter;
  const categoryMatches = (category: BudgetCategory) => budgetCategoryMatches(filter, category);
  const accountMatches = (category: BudgetCategory, account: BudgetAccount) => budgetAccountMatches(filter, category, account);
  const lineMatches = (category: BudgetCategory, account: BudgetAccount, line: BudgetLine) => budgetLineMatches(filter, category, account, line);

  const linesByAccount = new Map<string, BudgetLine[]>();
  const validLines: BudgetLine[] = [];
  for (const line of version.lines || []) {
    const account = accountById.get(line.accountId);
    if (!account) {
      errors.push({ message: `Line "${line.description}" points at a missing account`, lineId: line.id });
      continue;
    }
    // Scope filtering happens BEFORE fringe-range bases so a filtered print
    // recomputes ranges from the included lines only.
    const category = categoryById.get(account.categoryId);
    if (category && !lineMatches(category, account, line)) continue;
    validLines.push(line);
    if (!linesByAccount.has(line.accountId)) linesByAccount.set(line.accountId, []);
    linesByAccount.get(line.accountId)!.push(line);
  }

  // Resolve every line's Qty/Rate/Mult/Total properties BEFORE filtering or
  // sorting so line references always resolve inside this version's full line
  // list. The joint property graph is iterative/memoized; missing targets →
  // #REF!, cycles across any properties → #CYCLE!, and dependency errors
  // propagate instead of becoming a plausible 0. Rate property values are
  // canonical major units (rateCents/100); Total is canonical local base
  // cents / 100 (unit/percent, cap, half-up rounding, before FX).
  const versionLines = version.lines || [];
  const linkStateFor = (line: BudgetLine): FormulaLinkQtyState => lineLinkQtyContext(project, line, quantities);
  const propertyResolutions = resolveLinePropertyGraph({
    lines: versionLines,
    globals,
    globalErrors,
    linkStateFor,
    baseQtyFor: line => lineBaseQtyState(project, line, quantities),
    units: budget.units || [],
  });

  // First pass: effective qty/rate/X and the local base for every line. Fringe
  // range bases need every line before any line total can be finalised.
  interface LineMath { qty: number; rateCents: number; multiplier: number; localBaseCents: number; errors: string[]; formulaError: boolean; }
  const mathById = new Map<string, LineMath>();
  for (const line of validLines) {
    const lineErrors: string[] = [];
    let formulaError = false;
    const props = propertyResolutions.get(line.id);
    if (!props) {
      // Defensive fallback (graph always covers every version line).
      mathById.set(line.id, {
        qty: 0, rateCents: 0, multiplier: 0, localBaseCents: 0, errors: lineErrors, formulaError: false,
      });
      continue;
    }
    const { qty: qtyNode, rate: rateNode, mult: multNode, total: totalNode } = props;
    const fixedFee = isFixedFeeLine(line, budget.units || []);
    if (qtyNode.error) {
      if (qtyNode.fromFormula) {
        formulaError = true;
        lineErrors.push(qtyNode.negative ? `Qty ${QTY_NEGATIVE_MESSAGE}` : `Qty ${qtyNode.error}`);
        if (qtyNode.message && !qtyNode.negative) lineErrors.push(qtyNode.message);
      } else if (qtyNode.message) {
        // Base qty error outside formulas (e.g. broken unit conversion).
        formulaError = true;
        lineErrors.push(`Qty ${qtyNode.error}`);
        lineErrors.push(qtyNode.message);
      }
    }
    const qty = qtyNode.error ? 0 : (qtyNode.value ?? 0);

    if (rateNode.error) {
      if (rateNode.fromFormula) {
        formulaError = true;
        lineErrors.push(`Rate ${rateNode.error}`);
        if (rateNode.message) lineErrors.push(rateNode.message);
      } else {
        lineErrors.push('Rate #VALUE!');
      }
    }
    const rateCents = rateNode.error ? 0 : (rateNode.cents ?? 0);

    if (multNode.error) {
      const message = multNode.message ?? multNode.error;
      if (multNode.fromFormula) {
        formulaError = true;
        lineErrors.push(`X ${message}`);
      } else {
        lineErrors.push(`Multiplier: ${message}`);
      }
    }
    const multiplier = multNode.error ? 0 : (multNode.value ?? 0);

    const hasQtyFormula = !fixedFee && typeof line.qtyFormula === 'string' && line.qtyFormula.trim().length > 0;
    const hasRateFormula = typeof line.rateFormula === 'string' && line.rateFormula.trim().length > 0;
    const hasMultFormula = !fixedFee && typeof line.multiplierFormula === 'string' && line.multiplierFormula.trim().length > 0;
    if (totalNode.overflow) {
      lineErrors.push('Line total is too large — check Qty, Rate and X.');
      // Overflow caused by any formula-derived field makes totals incomplete;
      // manual (non-formula) overflow keeps the existing warning-only behavior.
      if (hasQtyFormula || hasRateFormula || hasMultFormula) formulaError = true;
    }
    const localBaseCents = (totalNode.error || totalNode.overflow) ? 0 : (totalNode.cents ?? 0);
    mathById.set(line.id, { qty, rateCents, multiplier, localBaseCents, errors: lineErrors, formulaError });
  }

  // Inclusion is resolved BEFORE fringe ranges: excluded lines never
  // contribute to a range base, cutoff, percentage base or markup.
  const lineReasons = new Map<string, string[]>();
  const lineIncluded = new Map<string, boolean>();
  for (const line of validLines) {
    const account = accountById.get(line.accountId);
    const category = account ? categoryById.get(account.categoryId) : undefined;
    const reasons = exclusionReasonsFor(line, category);
    lineReasons.set(line.id, reasons);
    lineIncluded.set(line.id, reasons.length === 0);
  }
  const rangeBases = fringeRangeBases(validLines
    .filter(line => lineIncluded.get(line.id))
    .map(line => ({
      line,
      localBaseCents: mathById.get(line.id)?.localBaseCents || 0,
    })));
  const rangeSeen = new Set<string>();

  // Line refs stay bound to the source's effective values even when the source
  // line is excluded; record those dependencies for disclosure.
  const excludedDependenciesByLine = new Map<string, string[]>();
  const excludedReferenceDependencies: { excludedLineId: string; dependentLineId: string }[] = [];
  const seenDependency = new Set<string>();
  for (const line of validLines) {
    if (lineIncluded.get(line.id) === false) continue;
    const refIds = new Set<string>();
    // Fixed deals charge Rate once: dormant Qty/Mult formulas are not charged
    // and must not create phantom dependencies.
    const exprs = isFixedFeeLine(line, budget.units || [])
      ? [line.rateFormula]
      : [line.qtyFormula, line.rateFormula, line.multiplierFormula];
    for (const expr of exprs) {
      for (const ref of formulaLineRefDetails(expr)) refIds.add(ref.lineId);
    }
    for (const refId of refIds) {
      if (lineIncluded.get(refId) !== false) continue;
      if (!excludedDependenciesByLine.has(line.id)) excludedDependenciesByLine.set(line.id, []);
      excludedDependenciesByLine.get(line.id)!.push(refId);
      const key = `${line.id}\u0000${refId}`;
      if (!seenDependency.has(key)) {
        seenDependency.add(key);
        excludedReferenceDependencies.push({ excludedLineId: refId, dependentLineId: line.id });
      }
    }
  }

  const categories: ComputedBudgetCategory[] = [];
  const formulaErrorLineIds: string[] = [];
  const sortedCategories = [...budget.categories].sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number));
  for (const category of sortedCategories) {
    if (filter && !categoryMatches(category)) continue;
    const catErrors: BudgetError[] = [];
    const accounts: ComputedBudgetAccount[] = [];
    const catAccounts = budget.accounts
      .filter(a => a.categoryId === category.id && (!filter || accountMatches(category, a)))
      .sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number));
    for (const account of catAccounts) {
      const lines: ComputedBudgetLine[] = [];
      const accErrors: BudgetError[] = [];
      const accountLines = (linesByAccount.get(account.id) || []).sort((a, b) => a.sort - b.sort);
      for (const line of accountLines) {
        const math = mathById.get(line.id)!;
        const fixedFee = isFixedFeeLine(line, budget.units || []);
        const lineErrors = [...math.errors];
        const missing = scheduleSourceIssue(project, line.source);
        if (missing) lineErrors.push(missing);
        const scheduleQty = line.source ? scheduleQtyFor(line.source, quantities) : undefined;
        const { qty, rateCents, multiplier, localBaseCents } = math;
        const included = lineIncluded.get(line.id) !== false;
        const exclusionReasons = lineReasons.get(line.id) || [];

        // Excluded lines stay visible with a standalone display amount; they
        // never anchor or join a shared fringe range for included totals.
        const isRangeAnchor = !line.fringeRangeId || !rangeSeen.has(line.fringeRangeId);
        if (included && line.fringeRangeId && isRangeAnchor) rangeSeen.add(line.fringeRangeId);
        const fringeResult = computeLineFringes(
          line,
          localBaseCents,
          budget.fringes || [],
          included && line.fringeRangeId ? rangeBases.get(line.fringeRangeId) : undefined,
          included ? isRangeAnchor : true,
          { effectiveQty: qty, effectiveMult: multiplier, fixedFee, units: budget.units || [] },
        );
        for (const fringeError of fringeResult.errors) lineErrors.push(fringeError);
        if (math.formulaError || fringeResult.errors.length > 0) formulaErrorLineIds.push(line.id);
        const localFringeCents = fringeResult.cents;
        const localTotalCents = localBaseCents + localFringeCents;

        // Per-line currency conversion. A missing rate is a warning and yields
        // 0 base — never a silent 1:1 (docs/BUDGETING.md §1).
        const lineCurrency = line.currency || settings.currency || 'USD';
        let fx = 1;
        if (line.fxRate != null && line.fxRate > 0) fx = line.fxRate;
        else if (lineCurrency !== (settings.currency || 'USD')) {
          const info = (budget.currencies || []).find(c => c.code === lineCurrency);
          if (info?.rateToBase && info.rateToBase > 0) fx = info.rateToBase;
          else {
            fx = 0;
            lineErrors.push(`Missing FX rate for ${lineCurrency}`);
          }
        }
        const baseCents = roundToCents(localBaseCents * fx);
        const fringeCents = roundToCents(localFringeCents * fx);
        const totalCents = baseCents + fringeCents;

        lines.push({
          line,
          account,
          category,
          qty,
          rateCents,
          multiplier,
          localBaseCents,
          localFringeCents,
          localTotalCents,
          baseCents,
          fringeCents,
          totalCents,
          currency: lineCurrency,
          currencySymbol: currencySymbolOf(lineCurrency, budget.currencies || [], settings.currencySymbol),
          fringes: fringeResult.items.map(f => ({
            id: f.fringe.id,
            name: f.fringe.name,
            cents: roundToCents(f.cents * fx),
            percent: f.fringe.percent,
          })),
          errors: lineErrors,
          linked: !!line.source && line.qtyOverride == null,
          pinned: !!line.source && line.qtyOverride != null,
          scheduleQty,
          ...(line.source ? { sourceUnitId: SCHEDULE_SOURCE_UNIT_ID } : {}),
          ...(line.qtyOverride == null && activeLineConversion(line) ? { conversion: activeLineConversion(line)! } : {}),
          fixedFee,
          included,
          exclusionReasons,
          recordedSpendCents: recordedSpendByLine.get(line.id) || 0,
          excludedWithSpend: !included && spendActivityLines.has(line.id),
          excludedDependencyLineIds: excludedDependenciesByLine.get(line.id) || [],
        });
        for (const e of lineErrors) accErrors.push({ message: e, lineId: line.id, accountId: account.id });
      }
      const includedLines = lines.filter(l => l.included);
      const baseCents = includedLines.reduce((s, l) => s + l.baseCents, 0);
      const fringeCents = includedLines.reduce((s, l) => s + l.fringeCents, 0);
      accounts.push({
        account,
        category,
        lines,
        baseCents,
        fringeCents,
        totalCents: baseCents + fringeCents,
        errors: accErrors,
      });
    }
    const baseCents = accounts.reduce((s, a) => s + a.baseCents, 0);
    const fringeCents = accounts.reduce((s, a) => s + a.fringeCents, 0);
    const totalCents = baseCents + fringeCents;
    categories.push({
      category,
      accounts,
      baseCents,
      fringeCents,
      totalCents,
      percentOfGrand: 0,
      inBudget: !excludedSections.has(category.group),
      errors: catErrors,
    });
  }

  const {
    rows: markups, totalCents: markupTotal, ordinaryCents: ordinaryAdjustmentCents,
    incentiveCents: estimatedIncentiveCents,
  } = computeMarkups(budget.markups || [], categories, budget);
  const inBudgetCats = categories.filter(c => c.inBudget);
  const grandBase = inBudgetCats.reduce((s, c) => s + c.baseCents, 0);
  const grandFringes = inBudgetCats.reduce((s, c) => s + c.fringeCents, 0);
  const subtotalCents = grandBase + grandFringes;
  const grossTotalCents = subtotalCents + ordinaryAdjustmentCents;
  const netTotalCents = grossTotalCents + estimatedIncentiveCents;
  // Existing total fields keep their meaning: grand/markup total include all
  // adjustments; gross/estimated incentives are additive fields for package E.
  const grandTotalCents = netTotalCents;
  for (const cat of categories) {
    cat.percentOfGrand = grandTotalCents === 0 ? 0 : (cat.totalCents / grandTotalCents) * 100;
  }

  const byGroup: Record<BudgetGroupKind, MoneyCents> = { atl: 0, btl: 0, post: 0, other: 0 };
  for (const cat of inBudgetCats) byGroup[cat.category.group] = (byGroup[cat.category.group] || 0) + cat.totalCents;
  const percentByGroup = { ...byGroup } as Record<BudgetGroupKind, number>;
  for (const key of Object.keys(percentByGroup) as BudgetGroupKind[]) {
    percentByGroup[key] = grandTotalCents === 0 ? 0 : (byGroup[key] / grandTotalCents) * 100;
  }

  let linkedLineCount = 0;
  let pinnedLineCount = 0;
  let lineCount = 0;
  let excludedLineCount = 0;
  let excludedSpendCents = 0;
  const excludedSpendLineIds: string[] = [];
  const excludedSpendAccountIds: string[] = [];
  const allComputed: { line: ComputedBudgetLine; category: ComputedBudgetCategory }[] = [];
  for (const cat of categories) {
    for (const acc of cat.accounts) {
      for (const line of acc.lines) {
        lineCount++;
        if (line.linked) linkedLineCount++;
        if (line.pinned) pinnedLineCount++;
        allComputed.push({ line, category: cat });
        if (!line.included) {
          excludedLineCount++;
          if (line.excludedWithSpend) {
            excludedSpendCents += line.recordedSpendCents;
            excludedSpendLineIds.push(line.line.id);
          }
        }
      }
    }
  }
  // Account-level recorded spend in an excluded section has no included line
  // to carry the warning; include it in the excluded-spend summary so invoices
  // are never silently missing from the scenario warning.
  for (const cat of categories) {
    if (!excludedSections.has(cat.category.group)) continue;
    for (const acc of cat.accounts) {
      if (!spendActivityAccounts.has(acc.account.id)) continue;
      excludedSpendCents += recordedSpendByAccount.get(acc.account.id) || 0;
      excludedSpendAccountIds.push(acc.account.id);
    }
  }

  // Group scenarios summary (before general markups): built-in groups are
  // section rollups; custom groups are line tags. A line can appear in several
  // group subtotals; totals always count it once.
  const groupSummaries: ComputedBudgetGroupSummary[] = (budget.groups || []).map(group => {
    const rollup = budgetGroupRollup(group.id);
    const matching = allComputed.filter(item => (
      rollup
        ? item.category.category.group === rollup
        : (item.line.line.groups || []).includes(group.id)
    ));
    const excluded = rollup ? excludedSections.has(rollup) : excludedGroups.has(group.id);
    const includedMatches = matching.filter(item => item.line.included);
    let toggleMatches: typeof matching;
    if (!excluded) {
      toggleMatches = includedMatches;
    } else if (rollup) {
      // Re-including this section restores its lines unless a custom group
      // exclusion still applies (any exclusion wins).
      toggleMatches = matching.filter(item => (
        !item.line.included
        && !(item.line.line.groups || []).some(gid => excludedGroups.has(gid))
      ));
    } else {
      // Re-including this custom group restores lines only when no excluded
      // section or other excluded custom group still applies.
      toggleMatches = matching.filter(item => (
        !item.line.included
        && !excludedSections.has(item.category.category.group)
        && !(item.line.line.groups || []).some(gid => gid !== group.id && excludedGroups.has(gid))
      ));
    }
    return {
      id: group.id,
      name: group.name,
      color: group.color,
      kind: rollup ? 'section' as const : 'custom' as const,
      ...(rollup ? { rollupKind: rollup } : {}),
      excluded,
      lineCount: matching.length,
      includedLineCount: includedMatches.length,
      subtotalCents: includedMatches.reduce((s, item) => s + item.line.totalCents, 0),
      toggleSubtotalCents: toggleMatches.reduce((s, item) => s + item.line.totalCents, 0),
      toggleLineCount: toggleMatches.length,
    };
  });

  return {
    budget,
    version,
    quantities,
    settings,
    categories,
    markups,
    globals,
    globalErrors,
    totals: {
      baseCents: grandBase,
      fringeCents: grandFringes,
      subtotalCents,
      ordinaryAdjustmentCents,
      grossTotalCents,
      estimatedIncentiveCents,
      netTotalCents,
      markupCents: markupTotal,
      grandTotalCents,
      byGroup,
      percentByGroup,
    },
    errors,
    linkedLineCount,
    pinnedLineCount,
    lineCount,
    groupSummaries,
    excludedSpendCents,
    excludedSpendLineIds,
    excludedSpendAccountIds,
    excludedLineCount,
    excludedReferenceDependencies,
    totalsIncomplete: formulaErrorLineIds.length > 0,
    formulaErrorCount: formulaErrorLineIds.length,
    formulaErrorLineIds,
  };
}

/** Flat computed lines in stripboard order — reports and CSV use this. */
export function flatBudgetLines(model: BudgetModel): ComputedBudgetLine[] {
  return model.categories.flatMap(c => c.accounts.flatMap(a => a.lines));
}

/** Human names for the excluded lines a dependent line still reads totals from. */
export function excludedDependencyLineNames(
  model: BudgetModel,
  line: Pick<ComputedBudgetLine, 'excludedDependencyLineIds'>,
): string[] {
  return (line.excludedDependencyLineIds || []).map(id => {
    const target = (model.version.lines || []).find(item => item.id === id);
    return target?.description?.trim() || 'Untitled line';
  });
}

/** Find one computed account/category for a line's context. */
export function accountById(model: BudgetModel, accountId: string): ComputedBudgetAccount | undefined {
  for (const cat of model.categories) {
    const hit = cat.accounts.find(a => a.account.id === accountId);
    if (hit) return hit;
  }
  return undefined;
}
