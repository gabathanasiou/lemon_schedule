import type { BudgetGlobal, BudgetUnit } from '../../types';
import {
  CONTEXT_FORMULA_SYMBOLS, evaluateGlobals, formulaErrorMessage, FORMULA_FUNCTIONS,
  FORMULA_UNIT_FUNCTIONS, LINK_QTY_SYMBOL, SYSTEM_GLOBAL_DEFS, SYSTEM_GLOBAL_KEYS,
  systemGlobalDefinition,
  type FormulaLinkQtyState,
} from './formula';
import { parseSearchTags } from '@gabriel/ui-kit';

/**
 * The ONE formula registry (roadmap 346): the autocomplete panel and the
 * searchable formula book read the same entries — never a second list.
 * System globals come from the schedule registry (`SYSTEM_GLOBAL_DEFS`),
 * project globals from the budget library (evaluated values/errors), line
 * context (`LINK_QTY`, only when the line has a valid source) and functions
 * from the safe evaluator. Each normalized symbol appears at most once.
 */
export type FormulaBookKind = 'system' | 'project' | 'function' | 'context' | 'line' | 'unit';

export interface FormulaBookEntry {
  /** The identifier (global symbol or function name). */
  key: string;
  kind: FormulaBookKind;
  label: string;
  detail: string;
  example?: string;
  /** Text inserted into the field (functions include the opening paren). */
  insert: string;
  /** Current evaluated value for system/project/context globals (display only). */
  value?: number;
  /** Evaluation error code when the symbol exists but cannot resolve. */
  error?: string;
  /** True when a system global is absent because calendar dates are missing. */
  missing?: boolean;
  /** Line reference entry (`kind: 'line'`): the permanent target line id. */
  lineId?: string;
  /** Line reference entry: human account context (e.g. `2101 · Camera`). */
  account?: string;
  /** Line reference entry: current effective (charged) quantity, when known. */
  qty?: number;
  /** Unit entry: Library unit type. Only valid time units can be inserted. */
  unitType?: BudgetUnit['type'];
  /** Unit entry: true when a time unit has positive finite hours. */
  unitHoursValid?: boolean;
}

export interface SystemGlobalInfo {
  key: string;
  label: string;
  detail: string;
  advertised?: boolean;
}

const SYSTEM_FALLBACK_DETAIL = 'System global computed from the schedule.';

/** Readable display name for a system global identifier (roadmap 410). The
 *  identifier itself stays available for formulas and copy. */
export function systemGlobalLabel(key: string): string {
  const def = systemGlobalDefinition(key);
  if (def) return def.label;
  return key
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, char => char.toUpperCase());
}

export function systemGlobalDetail(key: string): string {
  return systemGlobalDefinition(key)?.detail || SYSTEM_FALLBACK_DETAIL;
}

/** One row of the Library's system-values reference; the formula book reads
 *  the same labels/details. */
export function systemGlobalInfo(key: string): SystemGlobalInfo {
  const def = systemGlobalDefinition(key);
  return {
    key,
    label: systemGlobalLabel(key),
    detail: systemGlobalDetail(key),
    ...(def ? { advertised: def.advertised } : {}),
  };
}

const KIND_LABEL: Record<FormulaBookKind, string> = {
  system: 'System globals',
  project: 'Project globals',
  context: 'This line',
  line: 'Lines',
  function: 'Functions',
  unit: 'Units',
};

export function formulaBookKindLabel(kind: FormulaBookKind): string {
  return KIND_LABEL[kind];
}

export interface FormulaBookOptions {
  /** System global values (measured only; missing-date keys are absent). */
  system?: Record<string, number>;
  /** Project global definitions (system rows in the array are skipped). */
  globals?: BudgetGlobal[];
  /** Evaluated values (system + successful project globals). */
  values?: Record<string, number>;
  /** Evaluated error codes keyed by normalized symbol. */
  errors?: Record<string, string>;
  /** Hide this normalized symbol (the global currently being edited). */
  excludeSymbol?: string;
  /** Shared line-context state: LINK_QTY is offered only when offer is true. */
  linkQty?: FormulaLinkQtyState;
  /** Explicit missing-date metadata keyed by system symbol. */
  systemMissingDates?: Record<string, boolean>;
  /** Budget units for HOURS()/CONVERT() and unit entries. */
  units?: readonly BudgetUnit[];
}

/** Typed unit eligibility carried on `kind: 'unit'` book entries so the
 *  editor and Formula Book never infer it from prose. */

function isOptionsArg(arg: unknown): arg is FormulaBookOptions {
  if (!arg || typeof arg !== 'object') return false;
  return ['system', 'globals', 'values', 'errors', 'excludeSymbol', 'linkQty', 'systemMissingDates', 'units']
    .some(key => Object.prototype.hasOwnProperty.call(arg, key));
}

export function buildFormulaBook(options: FormulaBookOptions): FormulaBookEntry[];
export function buildFormulaBook(systemValues: Record<string, number>, globals?: BudgetGlobal[]): FormulaBookEntry[];
export function buildFormulaBook(
  arg: FormulaBookOptions | Record<string, number>,
  legacyGlobals?: BudgetGlobal[],
): FormulaBookEntry[] {
  const options: FormulaBookOptions = (legacyGlobals === undefined && isOptionsArg(arg))
    ? arg
    : { system: arg as Record<string, number>, globals: legacyGlobals ?? [] };
  const system = options.system ?? {};
  const globals = options.globals ?? [];
  const evaluated = (options.values || options.errors)
    ? { values: options.values ?? {}, errors: options.errors ?? {}, messages: {} as Record<string, string> }
    : evaluateGlobals(globals, system, options.units);
  const values = evaluated.values;
  const errors = evaluated.errors;
  const exclude = options.excludeSymbol?.trim().toUpperCase() || undefined;
  const seen = new Set<string>();
  const out: FormulaBookEntry[] = [];

  for (const def of SYSTEM_GLOBAL_DEFS) {
    if (!def.advertised) continue; // WRAP_DAYS/WRAP_WEEKS placeholders stay hidden
    const key = def.key.toUpperCase();
    if (seen.has(key) || key === exclude) continue;
    seen.add(key);
    const err = errors[key];
    const raw = values[key];
    // Advertised system globals always carry a numeric value (0 when dates unset).
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    const missing = options.systemMissingDates?.[key] === true;
    const detail = err
      ? `${def.detail} Error ${err}.`
      : missing
        ? `${def.detail} Calendar dates are not set; value is 0.`
        : def.detail;
    out.push({
      key,
      kind: 'system',
      label: def.label,
      detail,
      insert: key,
      value,
      ...(err ? { error: err } : {}),
      ...(missing ? { missing: true } : {}),
    });
  }

  const reservedSystem = new Set(SYSTEM_GLOBAL_KEYS.map(key => key.toUpperCase()));
  const reservedContext = new Set(CONTEXT_FORMULA_SYMBOLS.map(key => key.toUpperCase()));
  const projectSeen = new Set<string>();
  for (const g of globals) {
    if (!g || g.system || !g.symbol) continue;
    const key = g.symbol.trim().toUpperCase();
    if (!key || key === exclude) continue;
    // Classified by the system/context registries: system symbols and LINK_QTY
    // never duplicate as project globals (even in legacy/imported data).
    if (reservedSystem.has(key) || reservedContext.has(key)) continue;
    if (projectSeen.has(key) || seen.has(key)) continue;
    projectSeen.add(key);
    seen.add(key);
    const err = errors[key];
    const raw = values[key];
    const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    const baseDetail = g.description || (g.formula ? `Formula: ${g.formula}` : 'Project global');
    const detail = err ? `${baseDetail} — Error ${err}: ${formulaErrorMessage(err)}` : baseDetail;
    out.push({
      key,
      kind: 'project',
      label: key,
      detail,
      insert: key,
      ...(value !== undefined ? { value } : {}),
      ...(err ? { error: err } : {}),
    });
  }

  if (options.linkQty?.offer) {
    const key = LINK_QTY_SYMBOL;
    if (!seen.has(key) && key !== exclude) {
      seen.add(key);
      const qty = options.linkQty.qty;
      const value = typeof qty === 'number' && Number.isFinite(qty) ? qty : undefined;
      const source = options.linkQty.sourceDescription;
      out.push({
        key,
        kind: 'context',
        label: key,
        detail: source
          ? `This line's live schedule quantity (${source}), before pin or formula.`
          : "This line's live schedule quantity, before pin or formula.",
        insert: key,
        ...(value !== undefined ? { value } : {}),
      });
    }
  }

  for (const fn of FORMULA_FUNCTIONS) {
    const key = fn.key.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      kind: 'function',
      label: fn.key,
      detail: fn.detail,
      example: fn.example,
      insert: `${fn.key}(`,
    });
  }
  for (const fn of FORMULA_UNIT_FUNCTIONS) {
    const key = fn.key.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      kind: 'function',
      label: fn.key,
      detail: fn.detail,
      example: fn.example,
      insert: `${fn.key}(`,
    });
  }
  for (const unit of options.units || []) {
    const name = unit.name?.trim();
    if (!name) continue;
    const bookKey = `UNIT:${name}`;
    if (seen.has(bookKey)) continue;
    seen.add(bookKey);
    const hoursValue = typeof unit.hours === 'number' && Number.isFinite(unit.hours) && unit.hours > 0
      ? unit.hours
      : null;
    const hours = hoursValue != null ? `${unit.hours} h per ${unit.plural || unit.name}` : null;
    const detail = unit.type === 'time'
      ? (hoursValue != null && hours
        ? `${hours} — use in HOURS(${name}) or CONVERT(qty, ${name}, target).`
        : `${name} has no positive hours per unit — set it in Library → Units before converting.`)
      : unit.type === 'flat'
        ? 'Fixed price unit — new fixed deals charge Rate once; Qty and Mult stay 1.'
        : unit.id === 'unit-each'
          ? 'Each — repeated fixed-price purchases (quantity × rate). Not a time unit, so it cannot be converted.'
          : `${unit.name} is not a time unit — it cannot be converted with HOURS() or CONVERT().`;
    out.push({
      key: bookKey,
      kind: 'unit',
      label: name,
      detail,
      example: `HOURS(${name})`,
      insert: name,
      unitType: unit.type,
      unitHoursValid: unit.type === 'time' ? hoursValue != null : false,
      ...(unit.type === 'time' && hoursValue == null ? { error: '#VALUE!' } : {}),
    });
  }
  return out;
}

/** Typeahead / book search: comma tags AND-match key, description/account and
 *  example (line entries also match their line id, account and quantity). */
export function searchFormulaBook(entries: FormulaBookEntry[], query: string): FormulaBookEntry[] {
  const tags = parseSearchTags(query).map(t => t.toLowerCase());
  if (tags.length === 0) return entries;
  return entries.filter(entry => {
    const haystack = [
      entry.key,
      entry.label,
      entry.detail,
      entry.example || '',
      entry.lineId || '',
      entry.account || '',
      typeof entry.qty === 'number' ? String(entry.qty) : '',
      entry.kind === 'line' ? 'line qty' : '',
    ].join(' ').toLowerCase();
    return tags.every(tag => haystack.includes(tag));
  });
}

/** The identifier the caret is inside/at the end of (`Qty * SH` → `SH`). */
export function formulaFragmentAt(text: string, caret: number): { start: number; fragment: string } {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const match = /[A-Za-z_][A-Za-z0-9_]*$/.exec(before);
  const fragment = match ? match[0] : '';
  return { start: before.length - fragment.length, fragment };
}

/** Replace the fragment at `caret` with `insert`; returns the next text/caret. */
export function insertFormulaText(text: string, caret: number, insert: string): { next: string; caret: number } {
  const { start } = formulaFragmentAt(text, caret);
  const next = text.slice(0, start) + insert + text.slice(caret);
  return { next, caret: start + insert.length };
}

/** Which unit-taking function argument the caret sits in, if any. */
export function unitArgumentContext(text: string): { fn: 'HOURS' | 'CONVERT'; commas: number } | null {
  let depth = 0;
  let openIndex = -1;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) { openIndex = i; break; }
      depth--;
    }
  }
  if (openIndex < 0) return null;
  const nameMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(text.slice(0, openIndex));
  const fn = nameMatch?.[1]?.toUpperCase();
  const argText = text.slice(openIndex + 1);
  let commas = 0;
  let nested = 0;
  for (const ch of argText) {
    if (ch === '(') nested++;
    else if (ch === ')') nested--;
    else if (ch === ',' && nested === 0) commas++;
  }
  if (fn === 'HOURS' && commas === 0) return { fn, commas };
  if (fn === 'CONVERT' && (commas === 1 || commas === 2)) return { fn, commas };
  return null;
}

/** True when the caret sits inside a unit argument (HOURS(unit) or
 *  CONVERT(qty, from, to)) — the only positions where a bare unit name is a
 *  valid formula token. Anywhere else a time unit must be wrapped in HOURS(). */
export function caretInsideUnitArgument(text: string): boolean {
  return unitArgumentContext(text) !== null;
}

/** Insertion text for a unit entry: bare inside a unit argument (closing a
 *  HOURS call when needed), wrapped as HOURS(Unit) anywhere else. Null when
 *  the unit is not a valid time unit with positive hours. */
export function formulaUnitInsertText(text: string, caret: number, entry: FormulaBookEntry): string | null {
  if (entry.kind !== 'unit' || entry.unitType !== 'time' || entry.unitHoursValid !== true) return null;
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const ctx = unitArgumentContext(before);
  if (!ctx) return `HOURS(${entry.label})`;
  const after = text.slice(caret);
  if (ctx.fn === 'HOURS' && !/^\s*\)/.test(after)) return `${entry.insert})`;
  return entry.insert;
}
