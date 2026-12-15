import type {
  Budget, BudgetAccount, BudgetCategory, BudgetGroupKind, BudgetLine, BudgetMarkup,
  BudgetSettings, BudgetVersion, MoneyCents, Project,
} from '../../types';
import {
  activeBudgetVersion, budgetGroupRollup, budgetVersionSettings,
} from './model';
import {
  evaluateGlobals, QTY_NEGATIVE_MESSAGE, resolveLinePropertyGraph,
  type FormulaLinkQtyState,
} from './formula';
import { computeLineFringes, fringeRangeBases, roundHalfUp } from './fringes';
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
  cents: MoneyCents;
  /** +1 (markup/charge) or −1 (discount/credit). */
  sign: 1 | -1;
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
    markupCents: MoneyCents;
    grandTotalCents: MoneyCents;
    byGroup: Record<BudgetGroupKind, MoneyCents>;
    percentByGroup: Record<BudgetGroupKind, number>;
  };
  errors: BudgetError[];
  linkedLineCount: number;
  pinnedLineCount: number;
  lineCount: number;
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

function markupQualifies(
  markup: BudgetMarkup,
  category: BudgetCategory,
  accounts: ComputedBudgetAccount[],
): boolean {
  const except = markup.except;
  if (except) {
    if (except.categories?.includes(category.id)) return false;
    if (except.groups?.includes(category.group)) return false;
  }
  const scope = markup.appliesTo || { all: true };
  if (except?.accounts && accounts.every(a => except.accounts!.includes(a.account.id))) return false;
  if (scope.all) return true;
  if (scope.categories?.includes(category.id)) return true;
  if (scope.groups?.includes(category.group)) return true;
  if (scope.accounts && accounts.some(a => scope.accounts!.includes(a.account.id))) return true;
  return false;
}

function qualifiedCents(
  markup: BudgetMarkup,
  category: BudgetCategory,
  accounts: ComputedBudgetAccount[],
  mode: 'base' | 'fringes' | 'both',
): number {
  if (!markupQualifies(markup, category, accounts)) return 0;
  const except = markup.except;
  const scope = markup.appliesTo || { all: true };
  let base = 0;
  let fringes = 0;
  for (const a of accounts) {
    if (except?.accounts?.includes(a.account.id)) continue;
    // A qualifier by account sums only those accounts.
    if (!scope.all && !scope.categories?.includes(category.id) && !scope.groups?.includes(category.group) && scope.accounts && !scope.accounts.includes(a.account.id)) continue;
    base += a.baseCents;
    fringes += a.fringeCents;
  }
  if (mode === 'base') return base;
  if (mode === 'fringes') return fringes;
  return base + fringes;
}

/** Compute a markup's cents from the active categories (scope-aware). */
function computeMarkups(
  markups: BudgetMarkup[],
  categories: ComputedBudgetCategory[],
): { rows: ComputedBudgetMarkup[]; totalCents: number } {
  const rows: ComputedBudgetMarkup[] = [];
  let total = 0;
  let priorQualified = 0;
  const sorted = [...markups].sort((a, b) => a.sort - b.sort);
  for (const markup of sorted) {
    const mode = markup.marksUp || 'both';
    let base = 0;
    for (const cat of categories) {
      if (!cat.inBudget) continue;
      base += qualifiedCents(markup, cat.category, cat.accounts, mode);
    }
    if (markup.compound) base += priorQualified;
    let cents = markup.calc === 'percent'
      ? roundToCents((base * (markup.percent || 0)) / 100)
      : Math.abs(markup.amountCents || 0);
    if (markup.capCents != null) cents = Math.min(cents, Math.abs(markup.capCents));
    const sign: 1 | -1 = markup.kind === 'discount' || markup.kind === 'credit' ? -1 : 1;
    total += sign * cents;
    priorQualified += cents;
    rows.push({ markup, cents, sign });
  }
  return { rows, totalCents: total };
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
  const { values: globals, errors: globalErrors } = evaluateGlobals(budget.globals || [], systemGlobals);

  const errors: BudgetError[] = [];
  // The built-in group's In budget flag excludes its whole category rollup
  // (ATL/BTL/Post/Other); custom tag-only groups never exclude rollups.
  const groupInBudget = new Map<string, boolean>();
  for (const g of budget.groups || []) {
    const rollup = budgetGroupRollup(g.id);
    if (rollup) groupInBudget.set(rollup, g.inBudget !== false);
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
    if (qtyNode.error && qtyNode.fromFormula) {
      formulaError = true;
      lineErrors.push(qtyNode.negative ? `Qty ${QTY_NEGATIVE_MESSAGE}` : `Qty ${qtyNode.error}`);
    }
    const qty = qtyNode.error ? 0 : (qtyNode.value ?? 0);

    if (rateNode.error) {
      if (rateNode.fromFormula) {
        formulaError = true;
        lineErrors.push(`Rate ${rateNode.error}`);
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

    const hasQtyFormula = typeof line.qtyFormula === 'string' && line.qtyFormula.trim().length > 0;
    const hasRateFormula = typeof line.rateFormula === 'string' && line.rateFormula.trim().length > 0;
    const hasMultFormula = typeof line.multiplierFormula === 'string' && line.multiplierFormula.trim().length > 0;
    if (totalNode.overflow) {
      lineErrors.push('Line total is too large — check Qty, Rate and X.');
      // Overflow caused by any formula-derived field makes totals incomplete;
      // manual (non-formula) overflow keeps the existing warning-only behavior.
      if (hasQtyFormula || hasRateFormula || hasMultFormula) formulaError = true;
    }
    const localBaseCents = (totalNode.error || totalNode.overflow) ? 0 : (totalNode.cents ?? 0);
    mathById.set(line.id, { qty, rateCents, multiplier, localBaseCents, errors: lineErrors, formulaError });
  }

  const rangeBases = fringeRangeBases(validLines.map(line => ({
    line,
    localBaseCents: mathById.get(line.id)?.localBaseCents || 0,
  })));
  const rangeSeen = new Set<string>();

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
        const lineErrors = [...math.errors];
        const missing = scheduleSourceIssue(project, line.source);
        if (missing) lineErrors.push(missing);
        const scheduleQty = line.source ? scheduleQtyFor(line.source, quantities) : undefined;
        const { qty, rateCents, multiplier, localBaseCents } = math;
        if (math.formulaError) formulaErrorLineIds.push(line.id);

        const isRangeAnchor = !line.fringeRangeId || !rangeSeen.has(line.fringeRangeId);
        if (line.fringeRangeId && isRangeAnchor) rangeSeen.add(line.fringeRangeId);
        const fringeResult = computeLineFringes(
          line,
          localBaseCents,
          budget.fringes || [],
          line.fringeRangeId ? rangeBases.get(line.fringeRangeId) : undefined,
          isRangeAnchor,
        );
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
        });
        for (const e of lineErrors) accErrors.push({ message: e, lineId: line.id, accountId: account.id });
      }
      const baseCents = lines.reduce((s, l) => s + l.baseCents, 0);
      const fringeCents = lines.reduce((s, l) => s + l.fringeCents, 0);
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
      inBudget: groupInBudget.get(category.group) !== false,
      errors: catErrors,
    });
  }

  const { rows: markups, totalCents: markupTotal } = computeMarkups(budget.markups || [], categories);
  const inBudgetCats = categories.filter(c => c.inBudget);
  const grandBase = inBudgetCats.reduce((s, c) => s + c.baseCents, 0);
  const grandFringes = inBudgetCats.reduce((s, c) => s + c.fringeCents, 0);
  const grandTotalCents = grandBase + grandFringes + markupTotal;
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
  for (const cat of categories) {
    for (const acc of cat.accounts) {
      for (const line of acc.lines) {
        lineCount++;
        if (line.linked) linkedLineCount++;
        if (line.pinned) pinnedLineCount++;
      }
    }
  }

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
      markupCents: markupTotal,
      grandTotalCents,
      byGroup,
      percentByGroup,
    },
    errors,
    linkedLineCount,
    pinnedLineCount,
    lineCount,
    totalsIncomplete: formulaErrorLineIds.length > 0,
    formulaErrorCount: formulaErrorLineIds.length,
    formulaErrorLineIds,
  };
}

/** Flat computed lines in stripboard order — reports and CSV use this. */
export function flatBudgetLines(model: BudgetModel): ComputedBudgetLine[] {
  return model.categories.flatMap(c => c.accounts.flatMap(a => a.lines));
}

/** Find one computed account/category for a line's context. */
export function accountById(model: BudgetModel, accountId: string): ComputedBudgetAccount | undefined {
  for (const cat of model.categories) {
    const hit = cat.accounts.find(a => a.account.id === accountId);
    if (hit) return hit;
  }
  return undefined;
}
