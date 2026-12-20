import type {
  BudgetCurrency,
  BudgetFringe,
  BudgetFringeRange,
  BudgetGlobal,
  BudgetGroup,
  BudgetLineKind,
  BudgetLineSource,
  BudgetMarkup,
  BudgetSettings,
  BudgetUnit,
  Expense,
  MoneyCents,
  Project,
  PurchaseOrder,
} from '../types';
import { computeBudget, type BudgetError, type BudgetModel, type ComputedBudgetLine, type FringeLineItem } from './budget/calc';

/**
 * Agent-bridge budget read model (`get_budget` over MCP).
 *
 * Every number comes from the ONE canonical `computeBudget(project, {versionId})`
 * read model — this module only reshapes and projects it for JSON transport (no
 * arithmetic, no second derivation). Money is integer cents; `totalCents` /
 * `baseCents` / `fringeCents` are converted to the base currency, `local*Cents`
 * stay in the line's own currency.
 *
 * Per RM-445 M3 the projection happens IN THE APP: the default detail is the
 * rollup sheet (no lines, no library, no expenses) and every opt-in list is
 * explicitly paginated with `total` / `nextOffset`.
 */

export const BUDGET_LINE_LIMIT_DEFAULT = 100;
export const BUDGET_LINE_LIMIT_MAX = 500;
export const BUDGET_EXPENSE_LIMIT_DEFAULT = 50;
export const BUDGET_EXPENSE_LIMIT_MAX = 200;

export interface AgentBridgeBudgetQuery {
  /** Budget version to read (defaults to the active version). */
  versionId?: string | null;
  /** `summary` (default) = category/account rollups; `lines` adds one page of computed lines. */
  detail?: 'summary' | 'lines';
  /** Narrow the returned lines (detail:"lines") to one category / account. */
  categoryId?: string;
  accountId?: string;
  lineOffset?: number;
  lineLimit?: number;
  /** Include the shared Budget Library (fringes, groups, globals, units, currencies). */
  includeLibrary?: boolean;
  /** Include project expenses (paginated) + purchase orders. */
  includeExpenses?: boolean;
  expenseOffset?: number;
  expenseLimit?: number;
}

export interface AgentBridgeBudgetLine {
  id: string;
  accountId: string;
  categoryId: string;
  description: string;
  kind?: BudgetLineKind;
  /** Effective values (schedule-linked resolved unless pinned). */
  qty: number;
  unit: string;
  rateCents: MoneyCents;
  multiplier: number;
  currency: string;
  localBaseCents: MoneyCents;
  localFringeCents: MoneyCents;
  localTotalCents: MoneyCents;
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  fringes: FringeLineItem[];
  linked: boolean;
  pinned: boolean;
  included: boolean;
  fixedFee: boolean;
  scheduleQty?: number;
  sourceUnitId?: string;
  source?: BudgetLineSource;
  qtyOverride?: number;
  rateOverride?: MoneyCents;
  qtyFormula?: string;
  rateFormula?: string;
  multiplierFormula?: string;
  groups?: string[];
  locationId?: string;
  setId?: string;
  phase?: 'prep' | 'shoot' | 'wrap' | 'post';
  startDate?: string;
  endDate?: string;
  notes?: string;
  etcCents?: MoneyCents;
  etcReason?: string;
  approvedOverageCents?: MoneyCents;
  errors: string[];
  exclusionReasons: string[];
  recordedSpendCents: MoneyCents;
  excludedWithSpend?: boolean;
  excludedDependencyLineIds?: string[];
}

export interface AgentBridgeBudgetAccount {
  id: string;
  number: string;
  name: string;
  sort: number;
  notes?: string;
  lineCount: number;
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  errors: BudgetError[];
}

export interface AgentBridgeBudgetCategory {
  id: string;
  number: string;
  name: string;
  group: string;
  sort: number;
  color?: string;
  notes?: string;
  accountCount: number;
  lineCount: number;
  baseCents: MoneyCents;
  fringeCents: MoneyCents;
  totalCents: MoneyCents;
  percentOfGrand: number;
  inBudget: boolean;
  errors: BudgetError[];
  accounts: AgentBridgeBudgetAccount[];
}

export interface AgentBridgeBudgetMarkup {
  id: string;
  name: string;
  kind: BudgetMarkup['kind'];
  calc: BudgetMarkup['calc'];
  percent?: number;
  amountCents?: MoneyCents;
  appliesTo?: BudgetMarkup['appliesTo'];
  except?: BudgetMarkup['except'];
  marksUp?: BudgetMarkup['marksUp'];
  compound?: boolean;
  estimatedIncentive?: boolean;
  capCents?: MoneyCents;
  capType?: BudgetMarkup['capType'];
  sort: number;
  cents: MoneyCents;
  sign: 1 | -1;
  incentive: boolean;
  scoped: boolean;
  qualifyingLineCount: number;
  qualifyingCents: MoneyCents;
  appliedBaseCents: MoneyCents;
  explanation?: string;
  missingTargets?: string[];
}

export interface AgentBridgeBudget {
  projectId: string;
  activeVersionId: string;
  versionId: string;
  versionName: string;
  locked: boolean;
  /** Budget-wide `updatedAt` stamp (no full project revision exists). */
  updatedAt: number | null;
  versionUpdatedAt: number;
  versions: { id: string; name: string; lineCount: number; locked: boolean }[];
  /** Effective settings for the version being read (version override or shared). */
  settings: BudgetSettings;
  categories: AgentBridgeBudgetCategory[];
  markups: AgentBridgeBudgetMarkup[];
  totals: BudgetModel['totals'];
  errors: BudgetError[];
  lineCount: number;
  linkedLineCount: number;
  pinnedLineCount: number;
  excludedLineCount: number;
  excludedSpendCents: MoneyCents;
  totalsIncomplete: boolean;
  formulaErrorCount: number;
  /** Present for `detail: "lines"`: one explicitly bounded page of computed lines. */
  lines?: {
    total: number;
    offset: number;
    limit: number;
    nextOffset: number | null;
    items: AgentBridgeBudgetLine[];
  };
  /** Present when `includeLibrary` is true. */
  library?: {
    fringes: BudgetFringe[];
    fringeRanges: BudgetFringeRange[];
    groups: BudgetGroup[];
    globals: BudgetGlobal[];
    units: BudgetUnit[];
    currencies: BudgetCurrency[];
  };
  expenseCount: number;
  purchaseOrderCount: number;
  /** Present when `includeExpenses` is true. */
  expenses?: {
    total: number;
    offset: number;
    limit: number;
    nextOffset: number | null;
    items: Expense[];
  };
  /** Present when `includeExpenses` is true. */
  purchaseOrders?: PurchaseOrder[];
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

function page<T>(items: T[], offset: number, limit: number): { total: number; offset: number; limit: number; nextOffset: number | null; items: T[] } {
  const start = Math.max(0, offset);
  const slice = items.slice(start, start + limit);
  const next = start + slice.length < items.length ? start + slice.length : null;
  return { total: items.length, offset: start, limit, nextOffset: next, items: slice };
}

function mapLine(line: ComputedBudgetLine): AgentBridgeBudgetLine {
  const l = line;
  const raw = l.line;
  return {
    id: raw.id,
    accountId: raw.accountId,
    categoryId: l.category.id,
    description: raw.description,
    ...(raw.kind ? { kind: raw.kind } : {}),
    qty: l.qty,
    unit: raw.unit,
    rateCents: l.rateCents,
    multiplier: l.multiplier,
    currency: l.currency,
    localBaseCents: l.localBaseCents,
    localFringeCents: l.localFringeCents,
    localTotalCents: l.localTotalCents,
    baseCents: l.baseCents,
    fringeCents: l.fringeCents,
    totalCents: l.totalCents,
    fringes: l.fringes,
    linked: l.linked,
    pinned: l.pinned,
    included: l.included,
    fixedFee: l.fixedFee,
    ...(l.scheduleQty != null ? { scheduleQty: l.scheduleQty } : {}),
    ...(l.sourceUnitId ? { sourceUnitId: l.sourceUnitId } : {}),
    ...(raw.source ? { source: raw.source } : {}),
    ...(raw.qtyOverride != null ? { qtyOverride: raw.qtyOverride } : {}),
    ...(raw.rateOverride != null ? { rateOverride: raw.rateOverride } : {}),
    ...(raw.qtyFormula ? { qtyFormula: raw.qtyFormula } : {}),
    ...(raw.rateFormula ? { rateFormula: raw.rateFormula } : {}),
    ...(raw.multiplierFormula ? { multiplierFormula: raw.multiplierFormula } : {}),
    ...(raw.groups?.length ? { groups: raw.groups } : {}),
    ...(raw.locationId ? { locationId: raw.locationId } : {}),
    ...(raw.setId ? { setId: raw.setId } : {}),
    ...(raw.phase ? { phase: raw.phase } : {}),
    ...(raw.startDate ? { startDate: raw.startDate } : {}),
    ...(raw.endDate ? { endDate: raw.endDate } : {}),
    ...(raw.notes ? { notes: raw.notes } : {}),
    ...(raw.etcCents != null ? { etcCents: raw.etcCents } : {}),
    ...(raw.etcReason ? { etcReason: raw.etcReason } : {}),
    ...(raw.approvedOverageCents != null ? { approvedOverageCents: raw.approvedOverageCents } : {}),
    errors: l.errors,
    exclusionReasons: l.exclusionReasons,
    recordedSpendCents: l.recordedSpendCents,
    ...(l.excludedWithSpend ? { excludedWithSpend: true } : {}),
    ...(l.excludedDependencyLineIds.length ? { excludedDependencyLineIds: l.excludedDependencyLineIds } : {}),
  };
}

/**
 * Build the projected budget read. Null when the project has no budget.
 * Unknown `versionId` / filter ids throw an actionable error instead of
 * silently falling back (a wrong-version read is worse than a clear error).
 */
export function buildBudgetSnapshot(project: Project, query?: AgentBridgeBudgetQuery | null): AgentBridgeBudget | null {
  const q = query ?? {};
  const budget = project.budget;
  if (!budget) return null;
  if (q.versionId) {
    const exists = (budget.versions || []).some((v) => v.id === q.versionId);
    if (!exists) {
      throw new Error(
        `Unknown budget versionId '${q.versionId}'. Known versions: ${(budget.versions || []).map((v) => `${v.id} (${v.name})`).join(', ') || 'none'}. Omit versionId for the active version.`,
      );
    }
  }
  const model = computeBudget(project, q.versionId ? { versionId: q.versionId } : {});
  if (!model) return null;

  const detail = q.detail === 'lines' ? 'lines' : 'summary';
  if (q.categoryId && !model.categories.some((c) => c.category.id === q.categoryId)) {
    throw new Error(`Unknown budget categoryId '${q.categoryId}'. Read get_budget (summary) for valid category ids.`);
  }
  if (q.accountId && !model.categories.some((c) => c.accounts.some((a) => a.account.id === q.accountId))) {
    throw new Error(`Unknown budget accountId '${q.accountId}'. Read get_budget (summary) for valid account ids.`);
  }

  const snapshot: AgentBridgeBudget = {
    projectId: project.id,
    activeVersionId: budget.activeVersionId,
    versionId: model.version.id,
    versionName: model.version.name,
    locked: !!model.version.locked,
    updatedAt: budget.updatedAt ?? null,
    versionUpdatedAt: model.version.updatedAt,
    versions: (budget.versions || []).map((v) => ({
      id: v.id,
      name: v.name,
      lineCount: (v.lines || []).length,
      locked: !!v.locked,
    })),
    settings: model.settings,
    categories: model.categories.map((c) => ({
      id: c.category.id,
      number: c.category.number,
      name: c.category.name,
      group: c.category.group,
      sort: c.category.sort,
      ...(c.category.color ? { color: c.category.color } : {}),
      ...(c.category.notes ? { notes: c.category.notes } : {}),
      accountCount: c.accounts.length,
      lineCount: c.accounts.reduce((n, a) => n + a.lines.length, 0),
      baseCents: c.baseCents,
      fringeCents: c.fringeCents,
      totalCents: c.totalCents,
      percentOfGrand: c.percentOfGrand,
      inBudget: c.inBudget,
      errors: c.errors,
      accounts: c.accounts.map((a) => ({
        id: a.account.id,
        number: a.account.number,
        name: a.account.name,
        sort: a.account.sort,
        ...(a.account.notes ? { notes: a.account.notes } : {}),
        lineCount: a.lines.length,
        baseCents: a.baseCents,
        fringeCents: a.fringeCents,
        totalCents: a.totalCents,
        errors: a.errors,
      })),
    })),
    markups: model.markups.map((m) => ({
      id: m.markup.id,
      name: m.markup.name,
      kind: m.markup.kind,
      calc: m.markup.calc,
      ...(m.markup.percent != null ? { percent: m.markup.percent } : {}),
      ...(m.markup.amountCents != null ? { amountCents: m.markup.amountCents } : {}),
      ...(m.markup.appliesTo ? { appliesTo: m.markup.appliesTo } : {}),
      ...(m.markup.except ? { except: m.markup.except } : {}),
      ...(m.markup.marksUp ? { marksUp: m.markup.marksUp } : {}),
      ...(m.markup.compound != null ? { compound: m.markup.compound } : {}),
      ...(m.markup.estimatedIncentive != null ? { estimatedIncentive: m.markup.estimatedIncentive } : {}),
      ...(m.markup.capCents != null ? { capCents: m.markup.capCents } : {}),
      ...(m.markup.capType ? { capType: m.markup.capType } : {}),
      sort: m.markup.sort,
      cents: m.cents,
      sign: m.sign,
      incentive: m.incentive,
      scoped: m.scoped,
      qualifyingLineCount: m.qualifyingLineCount,
      qualifyingCents: m.qualifyingCents,
      appliedBaseCents: m.appliedBaseCents,
      ...(m.explanation ? { explanation: m.explanation } : {}),
      ...(m.missingTargets?.length ? { missingTargets: m.missingTargets } : {}),
    })),
    totals: model.totals,
    errors: model.errors,
    lineCount: model.lineCount,
    linkedLineCount: model.linkedLineCount,
    pinnedLineCount: model.pinnedLineCount,
    excludedLineCount: model.excludedLineCount,
    excludedSpendCents: model.excludedSpendCents,
    totalsIncomplete: model.totalsIncomplete,
    formulaErrorCount: model.formulaErrorCount,
    expenseCount: (project.expenses || []).length,
    purchaseOrderCount: (project.purchaseOrders || []).length,
  };

  if (detail === 'lines') {
    let lines = model.categories.flatMap((c) => c.accounts.flatMap((a) => a.lines.map((l) => mapLine(l))));
    if (q.categoryId) lines = lines.filter((l) => l.categoryId === q.categoryId);
    if (q.accountId) lines = lines.filter((l) => l.accountId === q.accountId);
    const offset = clampInt(q.lineOffset, 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = clampInt(q.lineLimit, BUDGET_LINE_LIMIT_DEFAULT, 1, BUDGET_LINE_LIMIT_MAX);
    snapshot.lines = page(lines, offset, limit);
  }

  if (q.includeLibrary === true) {
    snapshot.library = {
      fringes: budget.fringes || [],
      fringeRanges: budget.fringeRanges || [],
      groups: budget.groups || [],
      globals: budget.globals || [],
      units: budget.units || [],
      currencies: budget.currencies || [],
    };
  }

  if (q.includeExpenses === true) {
    const offset = clampInt(q.expenseOffset, 0, 0, Number.MAX_SAFE_INTEGER);
    const limit = clampInt(q.expenseLimit, BUDGET_EXPENSE_LIMIT_DEFAULT, 1, BUDGET_EXPENSE_LIMIT_MAX);
    snapshot.expenses = page(project.expenses || [], offset, limit);
    snapshot.purchaseOrders = project.purchaseOrders || [];
  }

  return snapshot;
}
