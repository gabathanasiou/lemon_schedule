import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetUnit,
} from '../../types';
import { isMoneyParseError, parseMoneyInput } from './format';
import { FORMULA_FUNCTIONS, isValidFormulaSymbol } from './formula';
import { SYSTEM_GLOBAL_KEYS } from './scheduleSync';
import {
  FRINGE_CALC_OPTIONS, FRINGE_POSTING_OPTIONS, UNIT_TYPE_OPTIONS,
} from './libraryCatalog';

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
  [...SYSTEM_GLOBAL_KEYS, ...FORMULA_FUNCTIONS.map(fn => fn.key)].map(key => key.toUpperCase()),
);

function globalSymbolFailure(symbol: string, prior: string): string | null {
  if (!symbol) return `Symbol “” rejected for “${prior}”: Enter a symbol.`;
  if (!isValidFormulaSymbol(symbol)) {
    return `Symbol “${symbol}” rejected for “${prior}”: Use letters, numbers and underscores, starting with a letter or underscore.`;
  }
  if (RESERVED_GLOBAL_SYMBOLS.has(symbol)) {
    return `Symbol “${symbol}” rejected for “${prior}”: That name is reserved for a system value or formula function.`;
  }
  return null;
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
        group.inBudget = edit.value.trim().toLowerCase() !== 'no';
        break;
      default:
        break;
    }
  }

  const failures = duplicateFailures(
    next, touchedNames, priorNames, group => group.name, 'Name', 'Another group already uses this name.',
  );
  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- globals ---------------------------------------------------------------

export function commitBudgetGlobalEdits(
  globals: readonly BudgetGlobal[],
  edits: readonly LibraryCellEdit[],
): LibraryCommitResult<BudgetGlobal[]> {
  const next = globals.map(g => ({ ...g }));
  const priorSymbols = next.map(g => g.symbol);
  const touchedSymbols = new Set<number>();
  const failures: string[] = [];

  for (const edit of edits) {
    const global = next[edit.row];
    if (!global) continue;
    switch (edit.colKey) {
      case 'symbol':
        global.symbol = edit.value.trim().toUpperCase();
        touchedSymbols.add(edit.row);
        break;
      case 'description':
        global.description = edit.value;
        break;
      case 'value': {
        if (global.formula && global.formula.trim()) {
          failures.push(`Value “${edit.value}” rejected for “${global.symbol}”: this global is formula-driven — edit its formula instead.`);
          break;
        }
        const value = parseDecimalEdit(edit.value, 'Value', global.symbol, failures, { blank: 'zero' });
        if (value !== undefined) global.value = value ?? 0;
        break;
      }
      case 'formula':
        global.formula = edit.value.trim() || undefined;
        break;
      default:
        break;
    }
  }

  for (const index of [...touchedSymbols].sort((a, b) => a - b)) {
    const global = next[index];
    if (!global) continue;
    const message = globalSymbolFailure(global.symbol, priorSymbols[index] ?? global.symbol);
    if (message) failures.push(message);
  }
  failures.push(...duplicateFailures(
    next, touchedSymbols, priorSymbols, global => global.symbol, 'Symbol', 'Another global already uses this symbol.',
  ));
  return failures.length > 0 ? fail(failures) : ok(next);
}

// ---- units -----------------------------------------------------------------

export function commitBudgetUnitEdits(
  units: readonly BudgetUnit[],
  edits: readonly LibraryCellEdit[],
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

  failures.push(...duplicateFailures(
    next, touchedNames, priorNames, unit => unit.name, 'Name', 'Another unit already uses this name.',
  ));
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
