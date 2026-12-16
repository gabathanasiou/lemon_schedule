import type {
  Budget, BudgetAccount, BudgetCategory, BudgetCurrency, BudgetFringe, BudgetGlobal,
  BudgetGroup, BudgetGroupKind, BudgetLine, BudgetMarkup, BudgetSettings, BudgetUnit,
  BudgetVersion, BudgetVersionTrashItem, Expense, ExpenseMethod, ExpenseStatus,
  Project, PurchaseOrder, PurchaseOrderStatus,
} from '../../types';
import { generateUUID } from '../utils';
import { isFixedFeeUnit } from './unitConversion';

/**
 * Budget model factories, defaults and version helpers. Canonical plan:
 * `docs/BUDGETING.md` §3. Money fields are integer cents; this module never
 * formats or computes a total (that is `calc.ts`), it only constructs valid
 * shapes and keeps shared chart/library objects shared.
 */

export const BUDGET_TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const BUDGET_TRASH_KEEP = 10;

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  currency: 'USD',
  currencySymbol: '$',
  decimals: 0,
  negativeStyle: 'minus',
  fringePosting: 'topsheet',
};

export const DEFAULT_BUDGET_UNITS: BudgetUnit[] = [
  { id: 'unit-day', name: 'Day', plural: 'Days', type: 'time', hours: 10 },
  { id: 'unit-week', name: 'Week', plural: 'Weeks', type: 'time', hours: 50 },
  { id: 'unit-hour', name: 'Hour', plural: 'Hours', type: 'time', hours: 1 },
  { id: 'unit-month', name: 'Month', plural: 'Months', type: 'time', hours: 200 },
  { id: 'unit-each', name: 'Each', plural: 'Each', type: 'quantity' },
  { id: 'unit-flat', name: 'Flat', plural: 'Flat', type: 'flat' },
  { id: 'unit-allow', name: 'Allow', plural: 'Allow', type: 'flat' },
  { id: 'unit-percent', name: '%', plural: '%', type: 'percent' },
];

/** Package A Library seed: Month (200 h) and Each were added after v1 budgets
 *  shipped. Existing projects receive them once without touching their own
 *  definitions (including edited hours); a later deletion stays deleted. */
export const BUDGET_UNITS_VERSION = 2;
const SEEDED_UNIT_IDS = ['unit-month', 'unit-each'];

export const DEFAULT_BUDGET_CURRENCIES: BudgetCurrency[] = [
  { code: 'USD', symbol: '$', rateToBase: 1 },
  // No default rate: converting a foreign line without a rate is a warning, not
  // a silent 1:1 (docs/BUDGETING.md §1). "Sync rates" fills them in (roadmap 341).
  { code: 'EUR', symbol: '€', rateToBase: undefined },
  { code: 'GBP', symbol: '£', rateToBase: undefined },
  { code: 'CAD', symbol: 'CA$', rateToBase: undefined },
  { code: 'AUD', symbol: 'A$', rateToBase: undefined },
  { code: 'NZD', symbol: 'NZ$', rateToBase: undefined },
  { code: 'JPY', symbol: '¥', rateToBase: undefined },
  { code: 'CNY', symbol: 'CN¥', rateToBase: undefined },
  { code: 'HKD', symbol: 'HK$', rateToBase: undefined },
  { code: 'SGD', symbol: 'S$', rateToBase: undefined },
  { code: 'INR', symbol: '₹', rateToBase: undefined },
  { code: 'KRW', symbol: '₩', rateToBase: undefined },
  { code: 'CHF', symbol: 'CHF', rateToBase: undefined },
  { code: 'SEK', symbol: 'kr', rateToBase: undefined },
  { code: 'NOK', symbol: 'kr', rateToBase: undefined },
  { code: 'DKK', symbol: 'kr', rateToBase: undefined },
  { code: 'PLN', symbol: 'zł', rateToBase: undefined },
  { code: 'CZK', symbol: 'Kč', rateToBase: undefined },
  { code: 'HUF', symbol: 'Ft', rateToBase: undefined },
  { code: 'RON', symbol: 'lei', rateToBase: undefined },
  { code: 'TRY', symbol: '₺', rateToBase: undefined },
  { code: 'BRL', symbol: 'R$', rateToBase: undefined },
  { code: 'MXN', symbol: 'MX$', rateToBase: undefined },
  { code: 'ZAR', symbol: 'R', rateToBase: undefined },
  { code: 'AED', symbol: 'AED', rateToBase: undefined },
  { code: 'SAR', symbol: 'SAR', rateToBase: undefined },
  { code: 'ILS', symbol: '₪', rateToBase: undefined },
  { code: 'THB', symbol: '฿', rateToBase: undefined },
  { code: 'MYR', symbol: 'RM', rateToBase: undefined },
  { code: 'IDR', symbol: 'Rp', rateToBase: undefined },
  { code: 'PHP', symbol: '₱', rateToBase: undefined },
  { code: 'TWD', symbol: 'NT$', rateToBase: undefined },
  // Item 354 — timezone-derived defaults need these in the library.
  { code: 'UAH', symbol: '₴', rateToBase: undefined },
  { code: 'RSD', symbol: 'дин', rateToBase: undefined },
  { code: 'RUB', symbol: '₽', rateToBase: undefined },
  { code: 'ARS', symbol: 'AR$', rateToBase: undefined },
  { code: 'COP', symbol: 'COL$', rateToBase: undefined },
  { code: 'CLP', symbol: 'CLP$', rateToBase: undefined },
  { code: 'PEN', symbol: 'S/', rateToBase: undefined },
];

/** Default rows for a budget whose base currency is `base`: ONLY the chosen
 *  base defaults to parity (1). Foreign currencies never inherit USD's old
 *  default 1 when the base is not USD (RM-423). */
export function defaultCurrenciesForBase(base: string | undefined): BudgetCurrency[] {
  const code = (base || DEFAULT_BUDGET_SETTINGS.currency).trim().toUpperCase() || DEFAULT_BUDGET_SETTINGS.currency;
  let found = false;
  const rows = DEFAULT_BUDGET_CURRENCIES.map(row => {
    const isBase = row.code.toUpperCase() === code;
    if (isBase) found = true;
    return { ...row, rateToBase: isBase ? 1 : undefined };
  });
  if (!found) rows.push({ code, symbol: '', rateToBase: 1 });
  return rows;
}

/** Currency rows a budget should have: the defaults for its base, keeping any
 *  existing row (and its hand-edited symbol/rate) by code (roadmap 341). */
export function mergeDefaultCurrencies(existing: BudgetCurrency[] | undefined, base?: string): BudgetCurrency[] {
  const byCode = new Map((existing || []).map(c => [c.code.toUpperCase(), c]));
  for (const def of defaultCurrenciesForBase(base)) {
    if (!byCode.has(def.code.toUpperCase())) byCode.set(def.code.toUpperCase(), def);
  }
  return [...byCode.values()];
}

/** The selected currency's symbol — the ONE derived value for
 *  `BudgetSettings.currencySymbol` (never a second editable source). */
export function currencySymbolFor(code: string, currencies: BudgetCurrency[] | undefined): string {
  const hit = (currencies || []).find(c => c.code.toUpperCase() === code.toUpperCase());
  return hit?.symbol || hit?.code || code || DEFAULT_BUDGET_SETTINGS.currencySymbol || '$';
}

/** Settings after picking a base currency: derive the symbol in the same
 *  write so formatting never reads a stale one (roadmap 341). */
export function settingsWithCurrency(settings: BudgetSettings, code: string, currencies: BudgetCurrency[] | undefined): BudgetSettings {
  return { ...settings, currency: code, currencySymbol: currencySymbolFor(code, currencies) };
}

export const DEFAULT_BUDGET_GROUPS: BudgetGroup[] = [
  { id: 'grp-atl', name: 'Above the Line', color: '#2563eb', inBudget: true },
  { id: 'grp-btl', name: 'Below the Line', color: '#059669', inBudget: true },
  { id: 'grp-post', name: 'Post Production', color: '#7c3aed', inBudget: true },
  { id: 'grp-other', name: 'Other', color: '#71717a', inBudget: true },
];

const ROLLUP_GROUP_IDS: Record<string, BudgetGroupKind> = {
  'grp-atl': 'atl', 'grp-btl': 'btl', 'grp-post': 'post', 'grp-other': 'other',
};

/** The category rollup a built-in group governs; custom tag-only groups return null. */
export function budgetGroupRollup(groupId: string): BudgetGroupKind | null {
  return ROLLUP_GROUP_IDS[groupId] ?? null;
}

/** Numeral label after the highest existing one, preserving gaps. */
export function nextBudgetNumber(existing: string[], width = 4): string {
  let max = 0;
  for (const n of existing) {
    const v = parseInt(String(n).replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(v) && v > max) max = v;
  }
  return String(max + 1).padStart(width, '0');
}

export function makeBudgetCategory(partial: Partial<BudgetCategory> = {}): BudgetCategory {
  return {
    id: partial.id || generateUUID(),
    number: partial.number ?? '',
    name: partial.name ?? 'New Category',
    group: partial.group ?? 'other',
    sort: partial.sort ?? 0,
    color: partial.color,
    notes: partial.notes,
    locked: partial.locked,
  };
}

export function makeBudgetAccount(partial: Partial<BudgetAccount> & { categoryId: string }): BudgetAccount {
  return {
    id: partial.id || generateUUID(),
    categoryId: partial.categoryId,
    number: partial.number ?? '',
    name: partial.name ?? 'New Account',
    sort: partial.sort ?? 0,
    notes: partial.notes,
    locked: partial.locked,
  };
}

export function makeBudgetLine(partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const unit = partial.unit ?? 'unit-flat';
  // New Flat/Allow lines are fixed-fee deals (Rate once); legacy lines loaded
  // from saved data have no fixedFee flag and keep their old multiplication.
  const fixedFee = partial.fixedFee ?? (isFixedFeeUnit(unit, undefined) ? true : undefined);
  return {
    id: partial.id || generateUUID(),
    accountId: partial.accountId,
    description: partial.description ?? 'New Line',
    kind: partial.kind,
    qty: partial.qty ?? 1,
    unit,
    rateCents: partial.rateCents ?? 0,
    multiplier: partial.multiplier ?? 1,
    ...(fixedFee !== undefined ? { fixedFee } : {}),
    ...(partial.conversion ? { conversion: partial.conversion } : {}),
    qtyFormula: partial.qtyFormula,
    rateFormula: partial.rateFormula,
    multiplierFormula: partial.multiplierFormula,
    currency: partial.currency,
    fxRate: partial.fxRate,
    fringes: partial.fringes,
    fringeRangeId: partial.fringeRangeId,
    groups: partial.groups,
    locationId: partial.locationId,
    setId: partial.setId,
    phase: partial.phase,
    startDate: partial.startDate,
    endDate: partial.endDate,
    capCents: partial.capCents,
    notes: partial.notes,
    etcCents: partial.etcCents,
    etcReason: partial.etcReason,
    approvedOverageCents: partial.approvedOverageCents,
    original: partial.original,
    source: partial.source,
    qtyOverride: partial.qtyOverride,
    rateOverride: partial.rateOverride,
    sort: partial.sort ?? 0,
  };
}

/** Duplicate an existing line verbatim (new id, optional description/sort
 *  override): preserves legacy missing `fixedFee` vs explicit fixed deals,
 *  links, pins, formulas and conversions without applying new-line defaults. */
export function duplicateBudgetLine(
  line: BudgetLine,
  overrides: { description?: string; sort?: number } = {},
): BudgetLine {
  const { id: _id, ...rest } = line;
  return {
    ...rest,
    id: generateUUID(),
    description: overrides.description ?? line.description,
    sort: overrides.sort ?? line.sort,
  };
}

export function makeBudgetFringe(partial: Partial<BudgetFringe> = {}): BudgetFringe {
  return {
    id: partial.id || generateUUID(),
    name: partial.name ?? 'New Fringe',
    calc: partial.calc ?? 'percent',
    percent: partial.percent ?? 0,
    amountCents: partial.amountCents ?? 0,
    cutoffCents: partial.cutoffCents,
    basisUnit: partial.basisUnit,
    groups: partial.groups,
    posting: partial.posting,
    color: partial.color,
    notes: partial.notes,
  };
}

export function makeBudgetGroup(partial: Partial<BudgetGroup> = {}): BudgetGroup {
  return {
    id: partial.id || generateUUID(),
    name: partial.name ?? 'New Group',
    color: partial.color,
    inBudget: partial.inBudget,
    notes: partial.notes,
  };
}

export function makeBudgetGlobal(partial: Partial<BudgetGlobal> = {}): BudgetGlobal {
  return {
    id: partial.id || generateUUID(),
    symbol: (partial.symbol || 'NUMBER').toUpperCase(),
    description: partial.description,
    unit: partial.unit,
    value: partial.value ?? 0,
    formula: partial.formula,
    system: partial.system,
  };
}

export function makeBudgetUnit(partial: Partial<BudgetUnit> = {}): BudgetUnit {
  return {
    id: partial.id || generateUUID(),
    name: partial.name ?? 'New Unit',
    plural: partial.plural ?? 'New Units',
    type: partial.type ?? 'quantity',
    hours: partial.hours,
    color: partial.color,
  };
}

export function makeBudgetMarkup(partial: Partial<BudgetMarkup> & { sort: number }): BudgetMarkup {
  return {
    id: partial.id || generateUUID(),
    name: partial.name ?? 'Contingency',
    kind: partial.kind ?? 'markup',
    calc: partial.calc ?? 'percent',
    percent: partial.percent ?? 0,
    amountCents: partial.amountCents ?? 0,
    appliesTo: partial.appliesTo ?? { all: true },
    except: partial.except,
    marksUp: partial.marksUp ?? 'both',
    compound: partial.compound ?? false,
    ...(partial.estimatedIncentive !== undefined ? { estimatedIncentive: partial.estimatedIncentive } : {}),
    capCents: partial.capCents,
    capType: partial.capType ?? 'none',
    discountPercent: partial.discountPercent,
    sort: partial.sort,
  };
}

/** The ONE default for a newly added markup — used by both the Budget sheet's
 *  Add menu and Library → Markups, which then open the shared markup editor. */
export function makeDefaultBudgetMarkup(sort: number): BudgetMarkup {
  return makeBudgetMarkup({
    name: 'New Markup',
    kind: 'markup',
    calc: 'percent',
    percent: 10,
    appliesTo: { all: true },
    sort,
  });
}

export function makeBudgetVersion(partial: Partial<BudgetVersion> & { name: string }): BudgetVersion {
  const now = Date.now();
  return {
    id: partial.id || generateUUID(),
    name: partial.name,
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
    lines: partial.lines ?? [],
    excludedSections: partial.excludedSections ? [...partial.excludedSections] : [],
    excludedGroups: partial.excludedGroups ? [...partial.excludedGroups] : [],
    settings: partial.settings,
    locked: partial.locked,
    lockedAt: partial.lockedAt,
    note: partial.note,
  };
}

/** A blank-but-valid budget: one empty version and the default library. */
export function makeBlankBudget(name = 'v01', partial: Partial<Budget> = {}): Budget {
  const version = makeBudgetVersion({ name, id: partial.activeVersionId });
  const now = Date.now();
  return {
    categories: partial.categories ?? [],
    accounts: partial.accounts ?? [],
    fringes: partial.fringes ?? [],
    fringeRanges: partial.fringeRanges ?? [],
    groups: partial.groups ?? DEFAULT_BUDGET_GROUPS.map(g => ({ ...g })),
    globals: partial.globals ?? [],
    units: partial.units ?? DEFAULT_BUDGET_UNITS.map(u => ({ ...u })),
    currencies: partial.currencies ?? defaultCurrenciesForBase(partial.settings?.currency),
    markups: partial.markups ?? [],
    settings: { ...DEFAULT_BUDGET_SETTINGS, ...(partial.settings || {}) },
    versions: partial.versions ?? [version],
    activeVersionId: partial.activeVersionId ?? version.id,
    versionTrash: partial.versionTrash ?? [],
    unitsVersion: partial.unitsVersion ?? BUDGET_UNITS_VERSION,
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
  };
}

export function activeBudgetVersion(budget: Budget | undefined): BudgetVersion | undefined {
  if (!budget) return undefined;
  return budget.versions.find(v => v.id === budget.activeVersionId) || budget.versions[0];
}

export function budgetVersionSettings(budget: Budget, version: BudgetVersion): BudgetSettings {
  return { ...budget.settings, ...(version.settings || {}) };
}

/** Effective settings for the project's active budget version. */
export function budgetSettingsOf(project: Project): BudgetSettings | undefined {
  const budget = project.budget;
  if (!budget) return undefined;
  const version = activeBudgetVersion(budget);
  return version ? budgetVersionSettings(budget, version) : { ...budget.settings };
}

/**
 * Copy-on-write version clone: the chart of accounts and library stay shared
 * with the source; the line array is shared by reference until an edit
 * replaces it (every store case maps to a NEW array). Never deep-clone.
 */
export function cloneBudgetVersion(
  budget: Budget,
  name: string,
  cloneFromId?: string | null,
  id?: string,
): { version: BudgetVersion; budgetPatch: Partial<Budget> } {
  // Explicit `cloneFromId` = duplicate; omitted/null = a BLANK version
  // (the version menu's Create action, matching the schedule version flow).
  const source = cloneFromId ? budget.versions.find(v => v.id === cloneFromId) : undefined;
  const version = makeBudgetVersion({
    id,
    name,
    lines: source?.lines ?? [],
    // Exclusions are per-version: duplicating copies them, then versions diverge.
    excludedSections: source ? source.excludedSections : [],
    excludedGroups: source ? source.excludedGroups : [],
    settings: source?.settings,
  });
  return {
    version,
    budgetPatch: { versions: [...budget.versions, version], activeVersionId: version.id },
  };
}

/** 30-day TTL + keep the newest 10 (the schedule/calendar trash contract). */
export function pruneBudgetVersionTrash(items: BudgetVersionTrashItem[] | undefined, now = Date.now()): BudgetVersionTrashItem[] {
  if (!items || items.length === 0) return [];
  const fresh = items
    .filter(i => now - i.deletedAt <= BUDGET_TRASH_TTL_MS)
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, BUDGET_TRASH_KEEP);
  return fresh;
}

/**
 * Idempotent read normalization (mirrors `migrateProjectLinks`). Runs on every
 * load path through the reducer's LOAD case. Never creates a budget.
 */
export function migrateBudget(project: { budget?: Budget }): boolean {
  const b = project.budget;
  if (!b) return false;
  let changed = false;
  const ensure = <K extends keyof Budget>(key: K, fallback: NonNullable<Budget[K]>) => {
    if (!b[key]) { (b as any)[key] = fallback; changed = true; }
  };
  ensure('categories', []);
  ensure('accounts', []);
  ensure('fringes', []);
  ensure('fringeRanges', []);
  ensure('groups', DEFAULT_BUDGET_GROUPS.map(g => ({ ...g })));
  ensure('globals', []);
  ensure('units', DEFAULT_BUDGET_UNITS.map(u => ({ ...u })));
  if (!b.unitsVersion || b.unitsVersion < BUDGET_UNITS_VERSION) {
    const existingIds = new Set((b.units || []).map(unit => unit.id));
    // Never seed a default unit whose display name collides with an existing
    // unit or legacy global symbol — formulas using that global must not be
    // reinterpreted as unit references on first edit.
    const takenNames = new Set([
      ...(b.units || []).map(unit => unit.name.trim().toUpperCase()),
      ...(b.globals || []).map(global => String(global.symbol || '').trim().toUpperCase()),
    ]);
    const missing = DEFAULT_BUDGET_UNITS.filter(unit => (
      SEEDED_UNIT_IDS.includes(unit.id)
      && !existingIds.has(unit.id)
      && !takenNames.has(unit.name.trim().toUpperCase())
    ));
    if (missing.length > 0) {
      b.units = [...(b.units || []), ...missing.map(unit => ({ ...unit }))];
      changed = true;
    }
    if (b.unitsVersion !== BUDGET_UNITS_VERSION) { b.unitsVersion = BUDGET_UNITS_VERSION; changed = true; }
  }
  ensure('markups', []);
  ensure('versionTrash', []);
  if (!b.settings) { b.settings = { ...DEFAULT_BUDGET_SETTINGS }; changed = true; }
  else {
    for (const [k, v] of Object.entries(DEFAULT_BUDGET_SETTINGS)) {
      if ((b.settings as any)[k] === undefined) { (b.settings as any)[k] = v; changed = true; }
    }
  }
  // Additive currency seed (roadmap 341): keep hand-edited rows/rates and add
  // any default code the saved budget predates. New default rows follow the
  // saved base — never seed foreign USD at 1. Existing saved rates are never
  // guessed or stripped (RM-423). The active base itself is always identity 1.
  const baseCode = (b.settings.currency || DEFAULT_BUDGET_SETTINGS.currency).toUpperCase();
  if (!Array.isArray(b.currencies)) {
    b.currencies = defaultCurrenciesForBase(baseCode);
    changed = true;
  } else {
    const mergedCurrencies = mergeDefaultCurrencies(b.currencies, baseCode).map(c => (
      c.code.toUpperCase() === baseCode && c.rateToBase !== 1 ? { ...c, rateToBase: 1 } : c
    ));
    const currencyChanged = mergedCurrencies.length !== b.currencies.length
      || mergedCurrencies.some((c, i) => c !== b.currencies[i]);
    if (currencyChanged) { b.currencies = mergedCurrencies; changed = true; }
  }
  if (!Array.isArray(b.versions) || b.versions.length === 0) {
    b.versions = [makeBudgetVersion({ name: 'v01' })];
    b.activeVersionId = b.versions[0].id;
    changed = true;
  }
  if (!b.activeVersionId || !b.versions.some(v => v.id === b.activeVersionId)) {
    b.activeVersionId = b.versions[0].id;
    changed = true;
  }
  // Package D: carry legacy shared built-in section exclusions into every
  // version once; custom groups start included. Defined arrays (including an
  // explicit []) are preserved so an empty exclusion set survives reload.
  const legacyExcludedSections: BudgetGroupKind[] = [];
  for (const group of b.groups || []) {
    const rollup = budgetGroupRollup(group.id);
    if (rollup && group.inBudget === false && !legacyExcludedSections.includes(rollup)) {
      legacyExcludedSections.push(rollup);
    }
  }
  const migrateExclusions = (version: BudgetVersion) => {
    if (!Array.isArray(version.excludedSections)) {
      version.excludedSections = [...legacyExcludedSections];
      changed = true;
    }
    if (!Array.isArray(version.excludedGroups)) {
      version.excludedGroups = [];
      changed = true;
    }
  };
  for (const v of b.versions) {
    if (!Array.isArray(v.lines)) { v.lines = []; changed = true; }
    if (!v.name) { v.name = 'v01'; changed = true; }
    if (!v.createdAt) { v.createdAt = Date.now(); changed = true; }
    if (!v.updatedAt) { v.updatedAt = v.createdAt; changed = true; }
    migrateExclusions(v);
  }
  for (const item of b.versionTrash || []) migrateExclusions(item.version);
  // Trash is bounded on every read path.
  const pruned = pruneBudgetVersionTrash(b.versionTrash);
  if (pruned.length !== (b.versionTrash || []).length) { b.versionTrash = pruned; changed = true; }
  return changed;
}

// ---- cost tracking (roadmap 334 phase 2) ------------------------------------

export const EXPENSE_STATUSES: ExpenseStatus[] = ['planned', 'committed', 'actual', 'paid', 'void'];
export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  planned: 'Planned',
  committed: 'Committed',
  actual: 'Actual',
  paid: 'Paid',
  void: 'Void',
};

export const EXPENSE_METHODS: ExpenseMethod[] = ['card', 'cash', 'cheque', 'transfer', 'payroll', 'pettyCash', 'other'];
export const EXPENSE_METHOD_LABELS: Record<ExpenseMethod, string> = {
  card: 'Card',
  cash: 'Cash',
  cheque: 'Cheque',
  transfer: 'Transfer',
  payroll: 'Payroll',
  pettyCash: 'Petty cash',
  other: 'Other',
};

export const PURCHASE_ORDER_STATUSES: PurchaseOrderStatus[] = ['open', 'partial', 'received', 'cancelled'];
export const PURCHASE_ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  open: 'Open',
  partial: 'Partially invoiced',
  received: 'Received',
  cancelled: 'Cancelled',
};

/** ISO `YYYY-MM-DD` for today (local, never UTC-shifted). */
export function isoToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function makeExpense(partial: Partial<Expense> = {}): Expense {
  const now = Date.now();
  return {
    id: partial.id || generateUUID(),
    date: partial.date || isoToday(),
    description: partial.description ?? 'New expense',
    accountId: partial.accountId,
    lineId: partial.lineId,
    vendor: partial.vendor,
    amountCents: partial.amountCents ?? 0,
    currency: partial.currency,
    method: partial.method ?? 'card',
    status: partial.status ?? 'actual',
    poId: partial.poId,
    receiptUrl: partial.receiptUrl,
    notes: partial.notes,
    dayDate: partial.dayDate,
    dayNumber: partial.dayNumber,
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
  };
}

/** `PO-1001`, `PO-1002`, … after the highest existing suffix. */
export function nextPurchaseOrderNumber(existing: string[]): string {
  let max = 1000;
  for (const n of existing) {
    const hit = /(\d+)\s*$/.exec(String(n || ''));
    const value = hit ? parseInt(hit[1], 10) : NaN;
    if (Number.isFinite(value) && value > max) max = value;
  }
  return `PO-${max + 1}`;
}

export function makePurchaseOrder(partial: Partial<PurchaseOrder> & { number?: string } = {}): PurchaseOrder {
  const now = Date.now();
  return {
    id: partial.id || generateUUID(),
    number: partial.number || '',
    vendor: partial.vendor,
    description: partial.description,
    issuedDate: partial.issuedDate,
    accountId: partial.accountId,
    lineId: partial.lineId,
    amountCents: partial.amountCents ?? 0,
    status: partial.status ?? 'open',
    notes: partial.notes,
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
  };
}

/**
 * Idempotent read normalization for cost tracking. Runs on every load path
 * (local/Drive/online/room) beside `migrateBudget`. ARRAYS ONLY — a project
 * without expenses/POs gets empty arrays, never derived data.
 */
export function migrateCostTracking(project: { expenses?: Expense[]; purchaseOrders?: PurchaseOrder[] }): boolean {
  let changed = false;
  if (!Array.isArray(project.expenses)) { project.expenses = []; changed = true; }
  if (!Array.isArray(project.purchaseOrders)) { project.purchaseOrders = []; changed = true; }
  return changed;
}
