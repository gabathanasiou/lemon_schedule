import { markupMarksUpLabel } from './markupScope';
import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetLine, BudgetMarkup, BudgetUnit,
} from '../../types';
import { isMoneyParseError, parseMoneyInput } from './format';
import {
  ADVERTISED_SYSTEM_GLOBAL_KEYS, CONTEXT_FORMULA_SYMBOLS, evaluateGlobals,
  FORMULA_FUNCTIONS, formulaErrorMessage, formulaSymbols, isValidFormulaSymbol,
  LINK_QTY_SYMBOL, normalizeFormulaExpression, SYSTEM_GLOBAL_KEYS,
} from './formula';
import {
  FRINGE_CALC_OPTIONS, FRINGE_POSTING_OPTIONS, MARKUP_KIND_OPTIONS, UNIT_TYPE_OPTIONS,
} from './libraryCatalog';
import { unitNameCollision } from './units';

/**
 * Pure Budget Library grid commit logic (roadmap 424).
 *
 * Every commit validates the WHOLE operation before the caller dispatches it:
 * malformed numeric input rejects the batch (nothing is written), all edits on
 * a row are applied (not just the first), and generated names/codes/symbols
 * never collide with existing entries.
 */
export interface LibraryCellEdit {
  row: number;
  colKey: string;
  value: string;
}

export type LibraryCommitResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const DECIMAL_PATTERN = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
const MALFORMED_NUMBER = 'Enter a plain number — for example 12 or 1.5.';

export interface ParseLibraryDecimalOptions {
  /** Blank input: `error` (default) rejects, `clear` returns null, `zero` stores 0. */
  blank?: 'error' | 'clear' | 'zero';
  min?: 'any' | 'nonNegative' | 'positive';
}

export type LibraryDecimalResult =
  | { ok: true; value: number | null; blank: boolean }
  | { ok: false; error: string };

export function isLibraryCommitError<T>(result: LibraryCommitResult<T>): result is { ok: false; error: string } {
  return !result.ok;
}

export function isLibraryDecimalError(result: LibraryDecimalResult): result is { ok: false; error: string } {
  return !result.ok;
}

/**
 * Strict plain-decimal parser for non-money numeric Library cells (FX rates,
 * fringe percents, unit hours, global values). Rejects letters, grouping,
 * exponents, multiple dots and trailing junk instead of transforming input.
 */
export function parseLibraryDecimal(
  raw: string,
  options: ParseLibraryDecimalOptions = {},
): LibraryDecimalResult {
  const text = String(raw ?? '').trim();
  if (!text) {
    if (options.blank === 'clear') return { ok: true, value: null, blank: true };
    if (options.blank === 'zero') return { ok: true, value: 0, blank: true };
    return { ok: false, error: 'Enter a number — use 0 for zero.' };
  }
  if (!DECIMAL_PATTERN.test(text)) return { ok: false, error: MALFORMED_NUMBER };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: MALFORMED_NUMBER };
  if (options.min === 'positive' && !(value > 0)) {
    return { ok: false, error: 'Enter a number greater than 0.' };
  }
  if (options.min === 'nonNegative' && value < 0) {
    return { ok: false, error: 'Enter 0 or a positive number.' };
  }
  return { ok: true, value: value === 0 ? 0 : value, blank: false };
}

function formatFailures(failures: string[]): string {
  return failures.length === 1
    ? `${failures[0]} Nothing was changed.`
    : `${failures[0]} (${failures.length} cells rejected — nothing was changed.)`;
}

function fail<T>(failures: string[]): LibraryCommitResult<T> {
  return { ok: false, error: formatFailures(failures) };
}

function ok<T>(value: T): LibraryCommitResult<T> {
  return { ok: true, value };
}

function normalizedKey(value: string): string {
  return value.trim().toLowerCase();
}

function parseDecimalEdit(
  raw: string,
  label: string,
  itemLabel: string,
  failures: string[],
  options?: ParseLibraryDecimalOptions,
): number | null | undefined {
  const parsed = parseLibraryDecimal(raw, options);
  if (isLibraryDecimalError(parsed)) {
    failures.push(`${label} “${raw}” rejected for “${itemLabel}”: ${parsed.error}`);
    return undefined;
  }
  return parsed.value;
}

function parseMoneyEdit(
  raw: string,
  label: string,
  itemLabel: string,
  failures: string[],
  blank: 'required' | 'clear',
): number | null | undefined {
  const parsed = parseMoneyInput(raw);
  if (isMoneyParseError(parsed)) {
    failures.push(`${label} “${raw}” rejected for “${itemLabel}”: ${parsed.error}`);
    return undefined;
  }
  if (parsed.blank) {
    if (blank === 'clear') return null;
    failures.push(`${label} “${raw}” rejected for “${itemLabel}”: Enter an amount — use 0 for zero.`);
    return undefined;
  }
  return parsed.cents;
}

function duplicateFailures<T>(
  items: readonly T[],
  touched: ReadonlySet<number>,
  priorLabels: readonly string[],
  field: (item: T) => string | undefined,
  label: 'Name' | 'Symbol',
  detail: string,
): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = normalizedKey(field(item) ?? '');
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const failures: string[] = [];
  for (const index of [...touched].sort((a, b) => a - b)) {
    const item = items[index];
    if (!item) continue;
    const value = field(item) ?? '';
    const key = normalizedKey(value);
    if (!key || (counts.get(key) ?? 0) <= 1) continue;
    failures.push(`${label} “${value}” rejected for “${priorLabels[index] ?? value}”: ${detail}`);
  }
  return failures;
}

const RESERVED_GLOBAL_SYMBOLS = new Set(
  [...SYSTEM_GLOBAL_KEYS, ...FORMULA_FUNCTIONS.map(fn => fn.key), ...CONTEXT_FORMULA_SYMBOLS].map(key => key.toUpperCase()),
);
const CONTEXT_SYMBOL_KEYS = new Set(CONTEXT_FORMULA_SYMBOLS.map(key => key.toUpperCase()));

/** True when a symbol is reserved for system/function/line-context use. */
export function isReservedGlobalSymbol(symbol: string): boolean {
  return RESERVED_GLOBAL_SYMBOLS.has(String(symbol ?? '').trim().toUpperCase());
}

/** True when a Library global row is a read-only system definition. */
export function isSystemBudgetGlobal(global: Pick<BudgetGlobal, 'symbol' | 'system'>): boolean {
  if (global.system) return true;
  const key = String(global.symbol ?? '').trim().toUpperCase();
  return SYSTEM_GLOBAL_KEYS.some(systemKey => systemKey.toUpperCase() === key);
}

/** Shared project-global symbol validation (without the row-label prefix). */
export function globalSymbolValidationError(symbol: string): string | null {
  const trimmed = String(symbol ?? '').trim();
  if (!trimmed) return 'Enter a symbol.';
  if (!isValidFormulaSymbol(trimmed)) {
    return 'Use letters, numbers and underscores, starting with a letter or underscore.';
  }
  const key = trimmed.toUpperCase();
  if (CONTEXT_SYMBOL_KEYS.has(key)) {
    return `${key} is reserved for line formulas and cannot be defined as a project global.`;
  }
  if (RESERVED_GLOBAL_SYMBOLS.has(key)) {
    return 'That name is reserved for a system value or formula function.';
  }
  return null;
}

function globalSymbolFailure(symbol: string, prior: string): string | null {
  const reason = globalSymbolValidationError(symbol);
  if (!reason) return null;
  if (!String(symbol ?? '').trim()) return `Symbol “${symbol}” rejected for “${prior}”: Enter a symbol.`;
  if (!isValidFormulaSymbol(symbol)) {
    return `Symbol “${symbol}” rejected for “${prior}”: ${reason}`;
  }
  return `Symbol “${symbol}” rejected for “${prior}”: ${reason}`;
}

function systemValidationValues(): Record<string, number> {
  const values: Record<string, number> = {};
  for (const key of ADVERTISED_SYSTEM_GLOBAL_KEYS) values[key] = 0;
  return values;
}

function stripFormulaPrefix(raw: string): string {
  return String(raw ?? '').trim().replace(/^=/, '').trim();
}

/** First available `base`, then `base 2`, `base 3`, … (case-insensitive). */
export function uniqueGeneratedName(base: string, existing: readonly string[]): string {
  const trimmed = base.trim();
  const taken = new Set(existing.map(normalizedKey));
  if (!taken.has(normalizedKey(trimmed))) return trimmed;
  let n = 2;
  while (taken.has(normalizedKey(`${trimmed} ${n}`))) n++;
  return `${trimmed} ${n}`;
}

/**
 * Next generated identifier after the highest existing `PREFIX<number>`
 * (gaps stay, matching the project's Board-ID allocation convention). Never
 * collides with an existing code/symbol, including lowercase variants.
 */
export function nextGeneratedIdentifier(prefix: string, existing: readonly string[]): string {
  const p = prefix.toUpperCase();
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}(\\d+)$`);
  const taken = new Set(existing.map(value => String(value).trim().toUpperCase()));
  let max = 0;
  for (const value of taken) {
    const match = pattern.exec(value);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let n = Math.max(1, max + 1);
  while (taken.has(`${p}${n}`)) n++;
  return `${p}${n}`;
}

// ---- fringes ---------------------------------------------------------------

export function commitBudgetFringeEdits(
  fringes: readonly BudgetFringe[],
  edits: readonly LibraryCellEdit[],
  groupIdByName: ReadonlyMap<string, string>,
  units?: readonly BudgetUnit[],
): LibraryCommitResult<BudgetFringe[]> {
  const next = fringes.map(f => ({ ...f }));
  const priorNames = next.map(f => f.name);
  const touchedNames = new Set<number>();
  const failures: string[] = [];

  for (const edit of edits) {
    const fringe = next[edit.row];
    if (!fringe) continue;
    switch (edit.colKey) {
      case 'name':
        fringe.name = edit.value;
        touchedNames.add(edit.row);
        break;
      case 'calc': {
        const option = FRINGE_CALC_OPTIONS.find(o => o.l === edit.value);
        if (option) fringe.calc = option.v as BudgetFringe['calc'];
        break;
      }
      case 'percent': {
        const value = parseDecimalEdit(edit.value, 'Percent', fringe.name, failures, { blank: 'zero' });
        if (value !== undefined) fringe.percent = value ?? 0;
        break;
      }
      case 'amount': {
        const cents = parseMoneyEdit(edit.value, 'Amount', fringe.name, failures, 'required');
        if (cents !== undefined && cents !== null) fringe.amountCents = cents;
        break;
      }
      case 'cutoff': {
        const cents = parseMoneyEdit(edit.value, 'Cutoff', fringe.name, failures, 'clear');
        if (cents !== undefined) fringe.cutoffCents = cents ?? undefined;
        break;
      }
      case 'posting': {
        const option = FRINGE_POSTING_OPTIONS.find(o => o.l === edit.value);
        if (option) fringe.posting = option.v as BudgetFringe['posting'];
        break;
      }
      case 'basisUnit': {
        const raw = edit.value.trim();
        if (!raw || /^(line unit|—|-)$/i.test(raw)) {
          fringe.basisUnit = undefined;
          break;
        }
        const unit = (units || []).find(u => u.id === raw || u.name.trim().toLowerCase() === raw.toLowerCase());
        if (!unit) {
          failures.push(`Basis “${edit.value}” rejected for “${fringe.name}”: Unknown unit — use an existing unit or Line unit.`);
        } else if (unit.type !== 'time') {
          failures.push(`Basis “${edit.value}” rejected for “${fringe.name}”: only time units can be a per-unit fringe basis.`);
        } else {
          fringe.basisUnit = unit.id;
        }
        break;
      }
      case 'groups': {
        const names = edit.value.split(',').map(x => x.trim()).filter(Boolean);
        const unknown: string[] = [];
        const ids: string[] = [];
        for (const name of names) {
          const id = groupIdByName.get(name.toLowerCase());
          if (!id) unknown.push(name);
          else if (!ids.includes(id)) ids.push(id);
        }
        if (unknown.length > 0) {
          const what = unknown.length === 1 ? 'group' : 'groups';
          failures.push(`Groups “${edit.value}” rejected for “${fringe.name}”: Unknown ${what} ${unknown.map(n => `“${n}”`).join(', ')} — use existing groups.`);
        } else {
          fringe.groups = ids;
        }
        break;
      }
      default:
        break;
    }
  }

  failures.push(...duplicateFailures(
    next, touchedNames, priorNames, fringe => fringe.name, 'Name', 'Another fringe already uses this name.',
  ));

  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- groups ----------------------------------------------------------------

export function commitBudgetGroupEdits(
  groups: readonly BudgetGroup[],
  edits: readonly LibraryCellEdit[],
): LibraryCommitResult<BudgetGroup[]> {
  const next = groups.map(g => ({ ...g }));
  const priorNames = next.map(g => g.name);
  const touchedNames = new Set<number>();
  const failures: string[] = [];

  for (const edit of edits) {
    const group = next[edit.row];
    if (!group) continue;
    switch (edit.colKey) {
      case 'name':
        group.name = edit.value;
        touchedNames.add(edit.row);
        break;
      case 'color':
        group.color = edit.value.trim() || undefined;
        break;
      case 'inBudget':
        failures.push(`In budget “${edit.value}” rejected for “${group.name}”: inclusion is set per budget version on the Budget sheet.`);
        break;
      default:
        break;
    }
  }

  failures.push(...duplicateFailures(
    next, touchedNames, priorNames, group => group.name, 'Name', 'Another group already uses this name.',
  ));
  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- globals ---------------------------------------------------------------

/** Shared project-global formula validation (normalizes, checks syntax/unknown
 *  names/context symbols via a dry-run of the whole global set). Returns null
 *  when valid. */
export function validateBudgetGlobalFormula(
  formula: string,
  globals: readonly BudgetGlobal[],
  options: {
    editedIndex?: number;
    systemValues?: Record<string, number>;
    units?: readonly BudgetUnit[];
  } = {},
): string | null {
  const normalized = normalizeFormulaExpression(stripFormulaPrefix(formula));
  if (!normalized) return null;
  if (formulaSymbols(normalized).some(symbol => symbol.toUpperCase() === LINK_QTY_SYMBOL)) {
    return `${LINK_QTY_SYMBOL} is only available in line formulas, not project globals (#REF!).`;
  }
  const next = globals.map((global, index) => (index === options.editedIndex ? { ...global, formula: normalized } : global));
  const evaluation = evaluateGlobals(
    next.filter(global => !isSystemBudgetGlobal(global)),
    options.systemValues ?? systemValidationValues(),
    options.units,
  );
  for (const [key, error] of Object.entries(evaluation.errors)) {
    const index = next.findIndex(global => !isSystemBudgetGlobal(global) && global.symbol.trim().toUpperCase() === key);
    if (options.editedIndex != null && index !== options.editedIndex) continue;
    return evaluation.messages[key] || formulaErrorMessage(error);
  }
  return null;
}

export function commitBudgetGlobalEdits(
  globals: readonly BudgetGlobal[],
  edits: readonly LibraryCellEdit[],
  options: { units?: readonly BudgetUnit[] } = {},
): LibraryCommitResult<BudgetGlobal[]> {
  const next = globals.map(g => ({ ...g }));
  const touchedFormulaRows = new Set<number>();
  const failures: string[] = [];
  const systemValues = systemValidationValues();
  const units = options.units;
  const initialEvaluation = evaluateGlobals(next.filter(global => !isSystemBudgetGlobal(global)), systemValues, units);

  for (const edit of edits) {
    const global = next[edit.row];
    if (!global) continue;
    if (isSystemBudgetGlobal(global)) {
      failures.push(`Edit rejected for “${global.symbol}”: system values are read-only and cannot be edited.`);
      continue;
    }
    switch (edit.colKey) {
      case 'symbol': {
        // Symbol renames go through the safe rename action so referencing line
        // formulas and locked versions are rewritten/blocked atomically.
        const requested = edit.value.trim().toUpperCase();
        const reason = globalSymbolFailure(requested, global.symbol);
        if (reason) {
          failures.push(reason);
          break;
        }
        const duplicate = next.some((other, index) =>
          index !== edit.row && other.symbol.trim().toUpperCase() === requested);
        if (duplicate) {
          failures.push(`Symbol “${edit.value}” rejected for “${global.symbol}”: Another global already uses this symbol.`);
          break;
        }
        failures.push(`Symbol “${edit.value}” rejected for “${global.symbol}”: Rename project globals with the safe rename action (RENAME_BUDGET_GLOBAL / planBudgetGlobalRename) so referencing formulas and locked versions stay in sync.`);
        break;
      }
      case 'description':
        global.description = edit.value;
        break;
      case 'value': {
        const raw = edit.value.trim();
        if (raw.startsWith('=')) {
          const expression = normalizeFormulaExpression(stripFormulaPrefix(raw));
          if (!expression) {
            failures.push(`Value “${edit.value}” rejected for “${global.symbol}”: Enter a formula after =, or a number.`);
            break;
          }
          global.formula = expression;
          touchedFormulaRows.add(edit.row);
          break;
        }
        const value = parseDecimalEdit(edit.value, 'Value', global.symbol, failures, { blank: 'zero' });
        if (value !== undefined) {
          global.value = value ?? 0;
          // Replacing a formula with a number clears the expression in the same edit.
          global.formula = undefined;
        }
        break;
      }
      case 'formula': {
        const raw = edit.value.trim();
        if (!raw) {
          global.formula = undefined;
          break;
        }
        const expression = normalizeFormulaExpression(stripFormulaPrefix(raw));
        if (!expression) {
          global.formula = undefined;
          break;
        }
        global.formula = expression;
        touchedFormulaRows.add(edit.row);
        break;
      }
      default:
        break;
    }
  }

  // Atomic dry-run of the final global set: syntax, unknown names, cycles and
  // dependency errors across all project globals (case-insensitive).
  const finalEvaluation = evaluateGlobals(next.filter(global => !isSystemBudgetGlobal(global)), systemValues, units);
  const dryRunFailures: Array<{ priority: number; message: string }> = [];
  for (const [key, error] of Object.entries(finalEvaluation.errors)) {
    const index = next.findIndex(global => !isSystemBudgetGlobal(global) && global.symbol.trim().toUpperCase() === key);
    if (index < 0) continue;
    const wasError = !!initialEvaluation.errors[key];
    const touched = touchedFormulaRows.has(index);
    if (wasError && !touched) continue;
    const global = next[index];
    if (touchedFormulaRows.has(index) && global.formula && formulaSymbols(global.formula).some(sym => sym.toUpperCase() === LINK_QTY_SYMBOL)) {
      dryRunFailures.push({ priority: 0, message: `${LINK_QTY_SYMBOL} is only available in line formulas, not project globals (#REF!).` });
      continue;
    }
    const expression = global.formula?.trim() || String(global.value ?? 0);
    dryRunFailures.push({
      priority: touched ? 0 : 1,
      message: `Formula “${expression}” rejected for “${global.symbol}”: ${finalEvaluation.messages[key] || formulaErrorMessage(error)}`,
    });
  }
  dryRunFailures.sort((a, b) => a.priority - b.priority);
  failures.push(...dryRunFailures.map(item => item.message));
  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- units -----------------------------------------------------------------

export function commitBudgetUnitEdits(
  units: readonly BudgetUnit[],
  edits: readonly LibraryCellEdit[],
  options: {
    globals?: readonly BudgetGlobal[];
    /** All versions (including trash) so shared unit type edits cannot
     *  silently reactivate dormant Qty/Mult on fixed-fee deal lines. */
    versions?: readonly { lines: readonly Pick<BudgetLine, 'unit' | 'fixedFee' | 'description'>[] }[];
  } = {},
): LibraryCommitResult<BudgetUnit[]> {
  const next = units.map(u => ({ ...u }));
  const priorNames = next.map(u => u.name);
  const touchedNames = new Set<number>();
  const failures: string[] = [];

  for (const edit of edits) {
    const unit = next[edit.row];
    if (!unit) continue;
    switch (edit.colKey) {
      case 'name':
        unit.name = edit.value;
        touchedNames.add(edit.row);
        break;
      case 'plural':
        unit.plural = edit.value;
        break;
      case 'type': {
        const option = UNIT_TYPE_OPTIONS.find(o => o.l === edit.value);
        if (option) unit.type = option.v as BudgetUnit['type'];
        break;
      }
      case 'hours': {
        const hours = parseDecimalEdit(edit.value, 'Hours', unit.name, failures, { blank: 'clear', min: 'nonNegative' });
        if (hours !== undefined) unit.hours = hours ?? undefined;
        break;
      }
      default:
        break;
    }
  }

  for (let index = 0; index < units.length; index++) {
    const prior = units[index];
    const unit = next[index];
    if (!prior || !unit || prior.type === unit.type) continue;
    const wasFlat = prior.type === 'flat';
    const isFlat = unit.type === 'flat';
    if (wasFlat === isFlat) continue;
    let fixedDealLines = 0;
    for (const version of options.versions || []) {
      for (const line of version.lines || []) {
        if (line.fixedFee === true && line.unit === unit.id) fixedDealLines += 1;
      }
    }
    if (fixedDealLines > 0) {
      const fromLabel = UNIT_TYPE_OPTIONS.find(o => o.v === prior.type)?.l || prior.type;
      const toLabel = UNIT_TYPE_OPTIONS.find(o => o.v === unit.type)?.l || unit.type;
      failures.push(
        `Cannot change “${prior.name}” from ${fromLabel} to ${toLabel}: ${fixedDealLines} fixed-fee deal line${fixedDealLines === 1 ? '' : 's'} use it across versions. Move those lines to another fixed unit first.`,
      );
    }
  }
  failures.push(...duplicateFailures(
    next, touchedNames, priorNames, unit => unit.name, 'Name', 'Another unit already uses this name.',
  ));
  // Unit names appear inside HOURS()/CONVERT(): never let them shadow a
  // global, function or reserved system symbol.
  for (const index of [...touchedNames].sort((a, b) => a - b)) {
    const unit = next[index];
    if (!unit) continue;
    const collision = unitNameCollision([], options.globals, unit.name, unit.id);
    if (collision) {
      failures.push(`Name “${unit.name}” rejected for “${priorNames[index] ?? unit.name}”: ${collision}`);
    }
  }
  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- currencies ------------------------------------------------------------

export function commitBudgetCurrencyEdits(
  currencies: readonly BudgetCurrency[],
  edits: readonly LibraryCellEdit[],
): LibraryCommitResult<BudgetCurrency[]> {
  const next = currencies.map(c => ({ ...c }));
  const failures: string[] = [];

  for (const edit of edits) {
    const currency = next[edit.row];
    if (!currency) continue;
    switch (edit.colKey) {
      case 'symbol':
        currency.symbol = edit.value.trim() || undefined;
        break;
      case 'rate': {
        const rate = parseDecimalEdit(edit.value, 'Rate', currency.code, failures, { blank: 'clear', min: 'positive' });
        if (rate !== undefined) currency.rateToBase = rate ?? undefined;
        break;
      }
      default:
        break;
    }
  }

  return failures.length > 0 ? fail(failures) : ok(next);
}

export const markupBases = (['both', 'base', 'fringes'] as const).map(marksUp => ({ marksUp, label: markupMarksUpLabel({ marksUp }) }));
export const incentiveLabel = 'Estimated incentive';

/** Grid order is sort order; persist by id in the original Library order. */
export function commitBudgetMarkupEdits(markups: readonly BudgetMarkup[], edits: readonly LibraryCellEdit[]): LibraryCommitResult<BudgetMarkup[]> {
  const next = markups.map(item => ({ ...item }));
  const sorted = [...next].sort((a, b) => a.sort - b.sort);
  const failures: string[] = [];
  for (const edit of edits) {
    const item = sorted[edit.row];
    if (!item) continue;
    const value = edit.value.trim();
    switch (edit.colKey) {
      case 'name':
        if (value) item.name = value;
        else failures.push('Enter an adjustment name.');
        break;
      case 'treatment': {
        const incentive = value === incentiveLabel;
        const kind = incentive ? 'credit' : MARKUP_KIND_OPTIONS.find(opt => opt.l === value)?.v;
        if (!kind) failures.push('Choose a treatment.');
        else {
          item.kind = kind as BudgetMarkup['kind'];
          item.estimatedIncentive = incentive || undefined;
        }
        break;
      }
      case 'calc':
        if (value === 'Percent' || value === 'Flat') item.calc = value === 'Percent' ? 'percent' : 'flat';
        else failures.push('Choose Percent or Flat.');
        break;
      case 'rate': {
        if (item.calc === 'percent') {
          const percent = parseDecimalEdit(value.replace(/%$/, ''), 'Rate', item.name, failures, {});
          if (percent != null) {
            if (Math.abs(percent) > 1_000_000) failures.push('Percentage exceeds the allowed range.');
            else item.percent = percent;
          }
        } else {
          const cents = parseMoneyEdit(value, 'Amount', item.name, failures, 'required');
          if (cents != null) item.amountCents = cents;
        }
        break;
      }
      case 'basis': {
        const basis = markupBases.find(opt => opt.label === value);
        if (basis) item.marksUp = basis.marksUp;
        else failures.push('Choose a basis.');
        break;
      }
    }
  }
  return failures.length ? fail(failures) : ok(next);
}
