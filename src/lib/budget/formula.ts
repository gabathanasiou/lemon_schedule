import type { BudgetGlobal, BudgetLine, BudgetUnit } from '../../types';
import { roundHalfUp } from './fringes';
import { budgetMultiplierValueError } from './budgetNumber';
import { findBudgetUnit, unitHoursError } from './unitConversion';

/**
 * Safe arithmetic evaluator for budget formulas (`docs/BUDGETING.md` §4).
 * Grammar: numbers, `+ - * /`, parentheses, unary minus, global symbols, a
 * small safe function set (ROUND/MIN/MAX/ABS/CLAMP — roadmap 346) and line
 * references in the canonical stored form `@<lineId>.Qty|Rate|Mult|Total`
 * (Qty, Rate and Mult formulas; all properties resolve inside the version).
 * No `eval`, no arbitrary property access. Errors never throw — they come back as
 * `#REF!` (unknown symbol/broken ref), `#DIV/0!`, `#VALUE!` (syntax/arity/
 * non-finite/domain) or `#CYCLE!`.
 */

export interface FormulaResult {
  value: number;
  error?: string;
  /** Explanatory detail for user-correctable errors (e.g. unit conversion). */
  message?: string;
}

/** Safe functions: key = display name, arity-checked before evaluation. */
export interface FormulaFunctionDef {
  key: string;
  minArgs: number;
  maxArgs: number;
  detail: string;
  example: string;
  apply: (args: number[]) => number;
}

export const FORMULA_FUNCTIONS: FormulaFunctionDef[] = [
  { key: 'ROUND', minArgs: 1, maxArgs: 2, detail: 'Round to a number of decimals (default 0).', example: 'ROUND(Qty * 1.125, 2)', apply: ([x, digits = 0]) => { const f = 10 ** Math.trunc(digits); return Math.round(x * f) / f; } },
  { key: 'MIN', minArgs: 1, maxArgs: Infinity, detail: 'The smallest of the arguments.', example: 'MIN(Qty, 10)', apply: args => Math.min(...args) },
  { key: 'MAX', minArgs: 1, maxArgs: Infinity, detail: 'The largest of the arguments.', example: 'MAX(Qty, 1)', apply: args => Math.max(...args) },
  { key: 'ABS', minArgs: 1, maxArgs: 1, detail: 'Absolute value.', example: 'ABS(Balance)', apply: ([x]) => Math.abs(x) },
  { key: 'CLAMP', minArgs: 3, maxArgs: 3, detail: 'Keep a value between a low and a high bound.', example: 'CLAMP(Qty, 0, 12)', apply: ([x, lo, hi]) => Math.min(Math.max(x, lo), hi) },
  { key: 'CEIL', minArgs: 1, maxArgs: 1, detail: 'Round up to the next whole number.', example: 'CEIL(SHOOT_DAYS / 5)', apply: ([x]) => Math.ceil(x) },
];

/** Unit-aware functions are parsed specially (their arguments are unit
 *  references, not numbers) but share the Formula Book registry. */
export const FORMULA_UNIT_FUNCTIONS = [
  { key: 'HOURS', detail: 'Hours per unit from Library → Units.', example: 'HOURS(Day)' },
  { key: 'CONVERT', detail: 'Convert a quantity between two time units using their hours per unit.', example: 'CONVERT(5, Day, Hour)' },
] as const;

const FUNCTION_BY_KEY = new Map(FORMULA_FUNCTIONS.map(f => [f.key, f]));

/** The ONE registry for schedule-derived system globals: keys, readable
 *  labels, accurate definitions and whether the identifier is advertised in
 *  formula UX. Reserved symbols stay reserved even while hidden. */
export interface SystemGlobalDef {
  key: string;
  label: string;
  detail: string;
  /** False = placeholder/unavailable; hidden from formula options and values. */
  advertised: boolean;
}

export const SYSTEM_GLOBAL_DEFS: readonly SystemGlobalDef[] = [
  { key: 'SHOOT_DAYS', label: 'Shoot days', detail: 'Production days in the active schedule (0 when no days are scheduled).', advertised: true },
  { key: 'PREP_DAYS', label: 'Prep days', detail: 'Elapsed calendar days from prep start to production start when both are set, otherwise 0 (not working days).', advertised: true },
  { key: 'PREP_WEEKS', label: 'Prep weeks', detail: 'Prep days ÷ 5, to 1 d.p. (elapsed calendar days, not working weeks; 0 when prep dates are not set).', advertised: true },
  { key: 'WRAP_DAYS', label: 'Wrap days', detail: 'Not available — the calendar has no wrap window yet.', advertised: false },
  { key: 'WRAP_WEEKS', label: 'Wrap weeks', detail: 'Not available — the calendar has no wrap window yet.', advertised: false },
  { key: 'POST_WEEKS', label: 'Post weeks', detail: 'Elapsed calendar days from the last production day (or production start) to post end ÷ 5, to 1 d.p. (0 when not set).', advertised: true },
  { key: 'TOTAL_WEEKS', label: 'Total weeks', detail: 'Full calendar span from prep start (or production start / first scheduled day) through post end (or last production day / production start) ÷ 7, to 1 d.p. — includes prep, production and post (0 when no span is set).', advertised: true },
];

export const SYSTEM_GLOBAL_KEYS: readonly string[] = SYSTEM_GLOBAL_DEFS.map(def => def.key);
export const ADVERTISED_SYSTEM_GLOBAL_KEYS: readonly string[] = SYSTEM_GLOBAL_DEFS.filter(def => def.advertised).map(def => def.key);
export const PLACEHOLDER_SYSTEM_GLOBAL_KEYS: readonly string[] = SYSTEM_GLOBAL_DEFS.filter(def => !def.advertised).map(def => def.key);

export function systemGlobalDefinition(key: string): SystemGlobalDef | undefined {
  return SYSTEM_GLOBAL_DEFS.find(def => def.key === key.toUpperCase());
}

/** Reserved line-context symbol: this line's live schedule quantity. */
export const LINK_QTY_SYMBOL = 'LINK_QTY';
export const CONTEXT_FORMULA_SYMBOLS = [LINK_QTY_SYMBOL] as const;
/** Shared negative-quantity formula domain message (calc + validation). */
export const QTY_NEGATIVE_MESSAGE = 'Enter a quantity of 0 or more.';

/** Canonical line-reference properties (case-insensitive input; canonical stored). */
export const LINE_REF_PROPERTIES = ['Qty', 'Rate', 'Mult', 'Total'] as const;
export type LineRefProperty = typeof LINE_REF_PROPERTIES[number];
export type LinePropertyKey = 'qty' | 'rate' | 'mult' | 'total';

export function canonicalLineRefProperty(name: string): LineRefProperty | null {
  const needle = String(name ?? '').trim().toLowerCase();
  for (const property of LINE_REF_PROPERTIES) {
    if (property.toLowerCase() === needle) return property;
  }
  return null;
}

export function linePropertyKey(property: LineRefProperty): LinePropertyKey {
  switch (property) {
    case 'Qty': return 'qty';
    case 'Rate': return 'rate';
    case 'Mult': return 'mult';
    case 'Total': return 'total';
  }
}

/** Shared line-context shape returned by `lineLinkQtyContext` (scheduleSync). */
export interface FormulaLinkQtyState {
  /** True only when the line has a valid schedule source to read. */
  offer: boolean;
  /** Live schedule quantity before pin/formula when offer is true (zero valid). */
  qty?: number;
  /** Error code when the symbol cannot resolve (`#REF!`). */
  error?: string;
  /** Human description of the schedule source (for previews/suggestions). */
  sourceDescription?: string;
}

export interface FormulaLineRefResult {
  value?: number;
  error?: string;
}

/** Optional evaluation context: line references, LINK_QTY and global errors. */
export interface FormulaEvalContext {
  /** Resolve `@<lineId>.<Property>`; omitted = refs are invalid (`#REF!`).
   *  The property is canonical (`Qty`, `Rate`, `Mult`, `Total`). */
  resolveLineRef?: (lineId: string, property: LineRefProperty) => FormulaLineRefResult;
  /** This line's LINK_QTY state; omitted/not offered = `#REF!`. */
  linkQty?: FormulaLinkQtyState;
  /** Errors for globals that exist but failed (propagated, not #REF!). */
  globalErrors?: Record<string, string>;
  /** Budget units for HOURS()/CONVERT() unit references (`@<unitId>.Unit`). */
  units?: readonly BudgetUnit[];
}

type Token =
  | { t: 'num'; v: number }
  | { t: 'sym'; v: string }
  | { t: 'ref'; id: string; field: string }
  | { t: 'unit'; id: string }
  | { t: 'op'; v: string }
  | { t: 'lparen' }
  | { t: 'rparen' };

const SYMBOL_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CANONICAL_REF_RE = /@([A-Za-z0-9_-]+)\.([A-Za-z_][A-Za-z0-9_]*)/y;

function tokenize(input: string): { tokens: Token[]; error?: string } {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(') { tokens.push({ t: 'lparen' }); i++; continue; }
    if (ch === ')') { tokens.push({ t: 'rparen' }); i++; continue; }
    if ('+-*/,'.includes(ch)) { tokens.push({ t: 'op', v: ch }); i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let seenDot = false;
      while (j < input.length && /[0-9.]/.test(input[j])) {
        if (input[j] === '.') {
          if (seenDot) return { tokens: [], error: '#VALUE!' };
          seenDot = true;
        }
        j++;
      }
      const n = Number(input.slice(i, j));
      if (!Number.isFinite(n)) return { tokens: [], error: '#VALUE!' };
      tokens.push({ t: 'num', v: n });
      i = j;
      continue;
    }
    if (ch === '@') {
      CANONICAL_REF_RE.lastIndex = i;
      const match = CANONICAL_REF_RE.exec(input);
      if (!match) return { tokens: [], error: '#VALUE!' };
      if (match[2].toLowerCase() === 'unit' && !canonicalLineRefProperty(match[2])) {
        tokens.push({ t: 'unit', id: match[1] });
      } else {
        tokens.push({ t: 'ref', id: match[1], field: match[2] });
      }
      i = CANONICAL_REF_RE.lastIndex;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < input.length && /[A-Za-z0-9_]/.test(input[j])) j++;
      tokens.push({ t: 'sym', v: input.slice(i, j) });
      i = j;
      continue;
    }
    return { tokens: [], error: '#VALUE!' };
  }
  return { tokens };
}

class Parser {
  private pos = 0;
  private error?: string;
  private detail?: string;
  constructor(
    private tokens: Token[],
    private globals: Record<string, number>,
    private context: FormulaEvalContext,
  ) {}

  parse(): FormulaResult {
    if (this.tokens.length === 0) return { value: 0, error: '#VALUE!' };
    const value = this.expr();
    if (this.error) return { value: 0, error: this.error, ...(this.detail ? { message: this.detail } : {}) };
    if (this.pos !== this.tokens.length) return { value: 0, error: '#VALUE!' };
    if (!Number.isFinite(value)) return { value: 0, error: '#VALUE!' };
    return { value };
  }

  private setError(code: string, detail?: string): void {
    if (!this.error) this.error = code;
    if (detail && !this.detail) this.detail = detail;
  }

  /** Read one `@<unitId>.Unit` token inside HOURS()/CONVERT(). */
  private readUnitArg(): BudgetUnit | undefined {
    const tok = this.peek();
    if (!tok || tok.t !== 'unit') {
      this.setError('#VALUE!', 'Choose a unit from the list — for example Day or Hour (#VALUE!).');
      return undefined;
    }
    this.pos++;
    const unit = findBudgetUnit(this.context.units, tok.id);
    if (!unit) {
      this.setError('#REF!', 'That unit is no longer in Library → Units (#REF!).');
      return undefined;
    }
    return unit;
  }

  private requireComma(): boolean {
    const tok = this.peek();
    if (tok?.t === 'op' && tok.v === ',') { this.pos++; return true; }
    this.setError('#VALUE!', 'Check the arguments — separate them with commas (#VALUE!).');
    return false;
  }

  private requireClose(): boolean {
    if (this.peek()?.t === 'rparen') { this.pos++; return true; }
    this.setError('#VALUE!', 'Close the formula with a parenthesis (#VALUE!).');
    return false;
  }

  private hoursCall(): number {
    this.pos++; // '('
    const unit = this.readUnitArg();
    if (this.error || !unit) return 0;
    if (!this.requireClose()) return 0;
    if (unit.type !== 'time') {
      this.setError('#VALUE!', `${unit.name} is not a time unit — HOURS() needs a time unit such as Day or Hour.`);
      return 0;
    }
    const problem = unitHoursError(unit);
    if (problem) { this.setError('#VALUE!', problem); return 0; }
    return unit.hours as number;
  }

  private convertCall(): number {
    this.pos++; // '('
    const value = this.expr();
    if (this.error) return 0;
    if (!this.requireComma()) return 0;
    const from = this.readUnitArg();
    if (this.error || !from) return 0;
    if (!this.requireComma()) return 0;
    const to = this.readUnitArg();
    if (this.error || !to) return 0;
    if (!this.requireClose()) return 0;
    if (!Number.isFinite(value)) { this.setError('#VALUE!'); return 0; }
    if (from.id === to.id) return value === 0 ? 0 : value;
    if (from.type !== 'time' || to.type !== 'time') {
      this.setError('#VALUE!', `Cannot convert ${from.name} to ${to.name} — only time units have an hours conversion.`);
      return 0;
    }
    const fromProblem = unitHoursError(from);
    if (fromProblem) { this.setError('#VALUE!', `Cannot convert ${from.name} to ${to.name}: ${fromProblem}`); return 0; }
    const toProblem = unitHoursError(to);
    if (toProblem) { this.setError('#VALUE!', `Cannot convert ${from.name} to ${to.name}: ${toProblem}`); return 0; }
    const converted = (value * (from.hours as number)) / (to.hours as number);
    if (!Number.isFinite(converted)) { this.setError('#VALUE!', 'The converted quantity is too large.'); return 0; }
    return converted === 0 ? 0 : converted;
  }

  private peek(): Token | undefined { return this.tokens[this.pos]; }

  private finite(value: number): number {
    if (!Number.isFinite(value)) { this.error = '#VALUE!'; return 0; }
    return value;
  }

  private expr(): number {
    let left = this.term();
    while (!this.error) {
      const tok = this.peek();
      if (!tok || tok.t !== 'op' || (tok.v !== '+' && tok.v !== '-')) break;
      this.pos++;
      const right = this.term();
      left = this.finite(tok.v === '+' ? left + right : left - right);
    }
    return left;
  }

  private term(): number {
    let left = this.unary();
    while (!this.error) {
      const tok = this.peek();
      if (!tok || tok.t !== 'op' || (tok.v !== '*' && tok.v !== '/')) break;
      this.pos++;
      const right = this.unary();
      if (tok.v === '/') {
        if (right === 0) { this.error = '#DIV/0!'; return 0; }
        left = this.finite(left / right);
      } else {
        left = this.finite(left * right);
      }
    }
    return left;
  }

  private unary(): number {
    const tok = this.peek();
    if (tok && tok.t === 'op' && (tok.v === '-' || tok.v === '+')) {
      this.pos++;
      const v = this.unary();
      return tok.v === '-' ? this.finite(-v) : v;
    }
    return this.primary();
  }

  private primary(): number {
    const tok = this.peek();
    if (!tok) { this.error = '#VALUE!'; return 0; }
    if (tok.t === 'num') { this.pos++; return tok.v; }
    if (tok.t === 'lparen') {
      this.pos++;
      const v = this.expr();
      const close = this.peek();
      if (!close || close.t !== 'rparen') { this.error = '#VALUE!'; return 0; }
      this.pos++;
      return v;
    }
    if (tok.t === 'ref') {
      this.pos++;
      const property = canonicalLineRefProperty(tok.field);
      if (!property) { this.error = '#REF!'; return 0; }
      if (!this.context.resolveLineRef) { this.error = '#REF!'; return 0; }
      const resolved = this.context.resolveLineRef(tok.id, property);
      if (resolved.error) { this.error = resolved.error; return 0; }
      if (resolved.value == null || !Number.isFinite(resolved.value)) { this.error = '#VALUE!'; return 0; }
      return resolved.value;
    }
    if (tok.t === 'sym') {
      this.pos++;
      const key = tok.v.toUpperCase();
      // Function call: the symbol is immediately followed by `(`.
      if (this.peek()?.t === 'lparen') {
        if (key === 'HOURS') return this.hoursCall();
        if (key === 'CONVERT') return this.convertCall();
        const fn = FUNCTION_BY_KEY.get(key);
        if (!fn) { this.error = '#REF!'; return 0; }
        this.pos++;
        const args: number[] = [];
        if (this.peek()?.t === 'rparen') {
          this.pos++;
        } else {
          for (;;) {
            args.push(this.expr());
            if (this.error) return 0;
            const next = this.peek();
            if (next?.t === 'op' && next.v === ',') { this.pos++; continue; }
            if (next?.t === 'rparen') { this.pos++; break; }
            this.error = '#VALUE!'; return 0;
          }
        }
        if (args.length < fn.minArgs || args.length > fn.maxArgs) { this.error = '#VALUE!'; return 0; }
        return this.finite(fn.apply(args));
      }
      if (key === LINK_QTY_SYMBOL) {
        const state = this.context.linkQty;
        if (!state || !state.offer) { this.error = state?.error || '#REF!'; return 0; }
        if (state.qty == null || !Number.isFinite(state.qty)) { this.error = '#VALUE!'; return 0; }
        return state.qty;
      }
      const globalError = this.context.globalErrors?.[key] ?? this.context.globalErrors?.[tok.v];
      const v = this.globals[key] ?? this.globals[tok.v];
      if (v === undefined) {
        this.error = globalError || '#REF!';
        return 0;
      }
      if (!Number.isFinite(v)) { this.error = '#VALUE!'; return 0; }
      return v;
    }
    this.error = '#VALUE!';
    return 0;
  }
}

/**
 * Evaluate one expression against a symbol table (symbol → number) with an
 * optional line-context resolver. Case-insensitive for symbols/functions;
 * line refs must use the canonical stored `@<lineId>.Qty` syntax.
 */
export function evaluateFormula(
  expr: string | undefined,
  globals: Record<string, number> = {},
  context: FormulaEvalContext = {},
): FormulaResult {
  const text = String(expr ?? '').trim();
  if (!text) return { value: 0 };
  const { tokens, error } = tokenize(text);
  if (error) return { value: 0, error };
  return new Parser(tokens, globals, context).parse();
}

/** Identifiers referenced by an expression (for autocomplete + where-used).
 *  Function names and line-reference tokens are not global symbols. */
export function formulaSymbols(expr: string | undefined): string[] {
  const { tokens } = tokenize(String(expr ?? ''));
  const out = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.t !== 'sym') continue;
    // A function name is a call, not a project/system symbol reference.
    if (tokens[i + 1]?.t === 'lparen') continue;
    out.add(t.v);
  }
  return [...out];
}

// ---- line references --------------------------------------------------------

export interface FormulaLineRefDetail {
  lineId: string;
  /** Canonical property, or null when the property token is unknown. */
  property: LineRefProperty | null;
  rawProperty: string;
}

/** Parsed canonical line-reference tokens (`@id.Property`), ordered/unique by
 *  id+property; unknown property tokens keep `property: null` for validation. */
export function formulaLineRefDetails(expr: string | undefined): FormulaLineRefDetail[] {
  const text = String(expr ?? '');
  const out: FormulaLineRefDetail[] = [];
  const seen = new Set<string>();
  const re = /@([A-Za-z0-9_-]+)\.([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const property = canonicalLineRefProperty(match[2]);
    // `@<unitId>.Unit` is a unit reference, never a line reference.
    if (!property && match[2].toLowerCase() === 'unit') continue;
    const key = `${match[1]}\u0000${match[2].toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ lineId: match[1], property, rawProperty: match[2] });
  }
  return out;
}

/** Line ids referenced by an expression's canonical ref tokens (any
 *  property), unique/ordered. Backwards-compatible helper. */
export function formulaLineRefs(expr: string | undefined): string[] {
  const out = new Set<string>();
  for (const ref of formulaLineRefDetails(expr)) out.add(ref.lineId);
  return [...out];
}

/** True when an expression contains any canonical line-reference token. */
export function formulaHasLineRefs(expr: string | undefined): boolean {
  return formulaLineRefDetails(expr).length > 0;
}

/** Extract canonical unit reference ids (`@<unitId>.Unit`), unique/ordered. */
export function formulaUnitRefIds(expr: string | undefined): string[] {
  const out = new Set<string>();
  const re = /@([A-Za-z0-9_-]+)\.Unit(?![A-Za-z0-9_])/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(expr ?? '')))) out.add(match[1]);
  return [...out];
}

/** Line-ref tokenizer scanner used by normalizer/renamer (skips labels/ids). */
interface RefScan { start: number; end: number; raw: string; content: string; field: string }

function scanRefAt(text: string, start: number): RefScan | null {
  // Canonical `@id.qty` first.
  const canonical = /^@([A-Za-z0-9_-]+)\.([A-Za-z_][A-Za-z0-9_]*)/.exec(text.slice(start));
  if (canonical) {
    return {
      start,
      end: start + canonical[0].length,
      raw: canonical[0],
      content: canonical[1],
      field: canonical[2],
    };
  }
  // Display label fallback (never evaluated; normalization leaves the label
  // untouched and only canonicalizes known property suffixes).
  const display = /^@([^\n@]+?)\.([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_])/.exec(text.slice(start));
  if (display) {
    return {
      start,
      end: start + display[0].length,
      raw: display[0],
      content: display[1],
      field: display[2],
    };
  }
  return null;
}

/**
 * Tokenizer-aware normalization for commits: uppercase symbol/function tokens
 * (UPPER_SNAKE_CASE / MAX(...)), canonicalize line-reference properties
 * (`qty→Qty`, `rate→Rate`, `mult→Mult`, `total→Total`), and leave numbers,
 * line-reference labels/IDs, unknown property text and other text verbatim.
 */
export function normalizeFormulaExpression(expr: string | undefined): string {
  const text = String(expr ?? '');
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '@') {
      const ref = scanRefAt(text, i);
      if (ref) {
        const field = canonicalLineRefProperty(ref.field)
          ?? (ref.field.toLowerCase() === 'unit' ? 'Unit' : ref.field);
        out += `@${ref.content}.${field}`;
        i = ref.end;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
      out += text.slice(i, j).toUpperCase();
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Exact-token symbol rename (spans; never substring, never line-ref ids). */
export function renameFormulaSymbol(expr: string | undefined, from: string, to: string): string {
  const text = String(expr ?? '');
  const fromKey = String(from ?? '').trim().toUpperCase();
  const toKey = String(to ?? '').trim().toUpperCase();
  if (!fromKey || fromKey === toKey || !text) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '@') {
      const ref = scanRefAt(text, i);
      if (ref) {
        out += ref.raw;
        i = ref.end;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
      const token = text.slice(i, j);
      let k = j;
      while (k < text.length && /\s/.test(text[k])) k++;
      const isFunctionCall = text[k] === '(';
      out += (!isFunctionCall && token.toUpperCase() === fromKey) ? toKey : token;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export interface FormulaLineRefLabel {
  description?: string;
  accountNumber?: string;
  accountName?: string;
}

/** A target line descriptor for building human display labels. */
export interface FormulaLineRefTarget {
  id: string;
  description: string;
  accountNumber?: string;
  accountName?: string;
}

export interface BuildFormulaLineRefLabelsOptions {
  /** Include the account number after every description, not only duplicates. */
  includeAccountNumber?: boolean;
}

/**
 * Build a unique human label per line id. Duplicate descriptions are
 * disambiguated with account number/name (then a numeric suffix), preserving
 * the real line description verbatim.
 */
export function buildFormulaLineRefLabels(
  targets: readonly FormulaLineRefTarget[],
  options: BuildFormulaLineRefLabelsOptions = {},
): Record<string, string> {
  const describe = (t: FormulaLineRefTarget) => t.description.trim() || 'Untitled line';
  const counts = new Map<string, number>();
  for (const t of targets) {
    const key = describe(t).toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const labels: Record<string, string> = {};
  const used = new Set<string>();
  const order = [...targets];
  for (const target of order) {
    const base = describe(target);
    const duplicate = (counts.get(base.toLowerCase()) || 0) > 1;
    const number = target.accountNumber?.trim();
    const account = target.accountName?.trim();
    let label = base;
    if (options.includeAccountNumber && number) label = `${base} (${number})`;
    else if (duplicate && (number || account)) label = `${base} (${number || account})`;
    let candidate = label;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${label} (${n})`;
      n++;
    }
    used.add(candidate.toLowerCase());
    labels[target.id] = candidate;
  }
  return labels;
}

export type FormulaLineRefLabelMap =
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string | undefined>>;

function labelFor(labels: FormulaLineRefLabelMap | undefined, id: string): string | undefined {
  if (!labels) return undefined;
  if (typeof (labels as ReadonlyMap<string, string>).get === 'function') {
    return (labels as ReadonlyMap<string, string>).get(id);
  }
  return (labels as Readonly<Record<string, string | undefined>>)[id];
}

export interface FormulaDisplayRef {
  lineId: string;
  property: LineRefProperty;
  token: string;
  canonical: string;
  label?: string;
}

export interface FormulaDisplayResult {
  /** Expression with each canonical ref replaced by `@<label>.<Property>`. */
  display: string;
  /** Display token → canonical line id (property is encoded in the token). */
  bindings: Record<string, string>;
  refs: FormulaDisplayRef[];
}

export interface FormulaDisplayOptions {
  /** Readable fallback for referenced line ids absent from `labels` (e.g.
   *  a deleted target in a tooltip). Omitted = the editor's id fallback,
   *  which keeps round-trip serialization working for unresolved refs. */
  missingLabel?: string;
  /** Budget units: `@<unitId>.Unit` displays as the current unit name so a
   *  rename keeps the stored formula identity stable. */
  units?: readonly BudgetUnit[];
}

/** Plain label for a referenced line that no longer exists in the version. */
export const FORMULA_MISSING_LINE_LABEL = 'Missing line';

/**
 * Render a canonical expression for the editor: canonical `@id.<Property>`
 * tokens become human `@Label.<Property>` tokens and the returned bindings map
 * each display token back to the line id. Labels come only from the caller's
 * map (never a budget-line lookup). Missing labels fall back to `missingLabel`
 * when supplied, otherwise to the id.
 */
export function formulaDisplayExpression(
  expression: string,
  labels?: FormulaLineRefLabelMap,
  options: FormulaDisplayOptions = {},
): FormulaDisplayResult {
  const text = String(expression ?? '');
  const bindings: Record<string, string> = {};
  const usedTokens = new Map<string, string>();
  const refs: FormulaDisplayRef[] = [];
  const missingLabel = options.missingLabel?.trim() || undefined;
  const units = options.units;
  const re = /@([A-Za-z0-9_-]+)\.([A-Za-z_][A-Za-z0-9_]*)\b/gi;
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const id = match[1];
    const rawProp = match[2];
    const property = canonicalLineRefProperty(rawProp);
    if (property) {
      out += text.slice(last, match.index);
      const canonical = `@${id}.${property}`;
      const label = labelFor(labels, id) ?? missingLabel;
      let token = `@${label ?? id}.${property}`;
      const owner = usedTokens.get(token);
      if (owner && owner !== id) {
        let n = 2;
        while (usedTokens.has(token)) {
          token = label ? `@${label} (${n}).${property}` : `@${id} (${n}).${property}`;
          n++;
        }
      }
      usedTokens.set(token, id);
      bindings[token] = id;
      refs.push({ lineId: id, property, token, canonical, ...(label ? { label } : {}) });
      out += token;
      last = match.index + match[0].length;
      continue;
    }
    if (rawProp.toLowerCase() === 'unit') {
      out += text.slice(last, match.index);
      const unit = findBudgetUnit(units, id);
      const token = unit?.name?.trim() ? unit.name : `@${id}.Unit`;
      if (!(token in bindings) || bindings[token] === `unit:${id}`) bindings[token] = `unit:${id}`;
      out += token;
      last = match.index + match[0].length;
      continue;
    }
    // Unknown property: leave untouched so serialization rejects it.
    out += text.slice(last, match.index + match[0].length);
    last = match.index + match[0].length;
  }
  out += text.slice(last);
  // Bind every library unit's display name so a unit picked/typed after the
  // field was seeded still serializes back to its stable id.
  for (const unit of units || []) {
    const name = unit.name?.trim();
    if (!name || Object.prototype.hasOwnProperty.call(bindings, name)) continue;
    bindings[name] = `unit:${unit.id}`;
  }
  return { display: out, bindings, refs };
}

/**
 * Readable tooltip expression for a stored formula: line references use the
 * same display labels as the editor, and deleted/missing targets read as
 * `Missing line` rather than leaking a raw line id/UUID.
 */
export function formulaTooltipExpression(
  expression: string,
  labels?: FormulaLineRefLabelMap,
): string {
  return formulaDisplayExpression(expression, labels, { missingLabel: FORMULA_MISSING_LINE_LABEL }).display;
}

export type FormulaSerializeResult =
  | { ok: true; expression: string }
  | { ok: false; error: string };

function bindingEntries(bindings: Readonly<Record<string, string>> | ReadonlyMap<string, string>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  if (typeof (bindings as ReadonlyMap<string, string>).entries === 'function') {
    for (const [token, id] of (bindings as ReadonlyMap<string, string>).entries()) entries.push([token, id]);
  } else {
    for (const [token, id] of Object.entries(bindings as Readonly<Record<string, string>>)) entries.push([token, id]);
  }
  return entries.sort((a, b) => b[0].length - a[0].length);
}

/**
 * Serialize an edited display expression back to canonical stored syntax.
 * Only exact display tokens present in `bindings` are accepted; any edited or
 * unknown reference text is an error (never silently rebound to a line).
 */
export function formulaSerializeExpression(
  display: string,
  bindings: Readonly<Record<string, string>> | ReadonlyMap<string, string>,
): FormulaSerializeResult {
  const text = String(display ?? '');
  const entries = bindingEntries(bindings);
  const atEntries = entries.filter(([token]) => token.startsWith('@'));
  const unitEntries = entries.filter(([token, value]) => !token.startsWith('@') && value.startsWith('unit:'));
  const isWordChar = (ch: string | undefined) => !!ch && /[A-Za-z0-9_]/.test(ch);
  const callStack: { fn: string; arg: number }[] = [];
  let pendingFn: string | null = null;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '@') {
      pendingFn = null;
      const rest = text.slice(i);
      const hit = atEntries.find(([token]) => rest.startsWith(token));
      if (hit) {
        const after = rest[hit[0].length] || '';
        if (hit[1].startsWith('unit:')) {
          if (!/[A-Za-z0-9_]/.test(after)) {
            out += `@${hit[1].slice('unit:'.length)}.Unit`;
            i += hit[0].length;
            continue;
          }
        } else {
          const suffix = /\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(hit[0])?.[1] ?? '';
          const property = canonicalLineRefProperty(suffix);
          if (property && !/[A-Za-z0-9_]/.test(after)) {
            out += `@${hit[1]}.${property}`;
            i += hit[0].length;
            continue;
          }
        }
      }
      const candidate = /^@[^\n@]*?\.[A-Za-z_][A-Za-z0-9_]*(?![A-Za-z0-9_])/.exec(rest)?.[0]
        ?? /^@[A-Za-z0-9_-]*\.?[A-Za-z_][A-Za-z0-9_]*/.exec(rest)?.[0]
        ?? rest.slice(0, 1);
      return {
        ok: false,
        error: `Unknown or edited line reference “${candidate}”. Pick a line from the list or undo the edit.`,
      };
    }
    if (ch === '(') {
      callStack.push({ fn: pendingFn || '', arg: 0 });
      pendingFn = null;
      out += ch;
      i++;
      continue;
    }
    if (ch === ')') {
      callStack.pop();
      pendingFn = null;
      out += ch;
      i++;
      continue;
    }
    if (ch === ',') {
      const top = callStack[callStack.length - 1];
      if (top) top.arg += 1;
      pendingFn = null;
      out += ch;
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      // Unit display names serialize only as HOURS()/CONVERT() unit arguments,
      // never as bare words that could be legacy globals or arbitrary text.
      const top = callStack[callStack.length - 1];
      const unitArg = !!top && (
        (top.fn === 'HOURS' && top.arg === 0)
        || (top.fn === 'CONVERT' && (top.arg === 1 || top.arg === 2))
      );
      if (unitArg) {
        const unitHit = unitEntries.find(([token]) => (
          text.startsWith(token, i)
          && !isWordChar(text[i - 1])
          && !isWordChar(text[i + token.length])
        ));
        if (unitHit) {
          out += `@${unitHit[1].slice('unit:'.length)}.Unit`;
          i += unitHit[0].length;
          pendingFn = null;
          continue;
        }
      }
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
      const word = text.slice(i, j);
      let k = j;
      while (k < text.length && /\s/.test(text[k])) k++;
      pendingFn = text[k] === '(' && /^(HOURS|CONVERT)$/i.test(word) ? word.toUpperCase() : null;
      out += word;
      i = j;
      continue;
    }
    pendingFn = null;
    out += ch;
    i++;
  }
  return { ok: true, expression: out };
}

// ---- effective line-property graph -----------------------------------------

/** Backward-compatible quantity resolution shape (Qty graph wrapper). */
export interface LineQtyResolution {
  /** Charged effective quantity (0 when the formula errored). */
  qty: number;
  /** Formula error code (`#REF!`, `#CYCLE!`, `#DIV/0!`, `#VALUE!`). */
  error?: string;
  /** True when the formula evaluated to a negative quantity (error #VALUE!). */
  negative?: boolean;
  /** True when the quantity is derived from a formula (even an errored one). */
  fromFormula: boolean;
}

export interface LineQtyBaseResolution {
  qty: number;
  /** Source-health error for a linked line without a formula (e.g. #REF!). */
  error?: string;
  /** Explanatory detail (e.g. a unit conversion that cannot be made). */
  message?: string;
}

export interface LineQtyGraphInput {
  lines: readonly BudgetLine[];
  globals: Record<string, number>;
  globalErrors?: Record<string, string>;
  /** Per-line LINK_QTY state (shared schedule helper). */
  linkStateFor?: (line: BudgetLine) => FormulaLinkQtyState | undefined;
  /** Charged base quantity/error when a line has no qtyFormula
   *  (source pin/live or manual; broken linked sources carry an error). */
  baseQtyFor: (line: BudgetLine) => number | LineQtyBaseResolution;
}

/** Resolution for one effective line property (canonical formula units). */
export interface LinePropertyResolution {
  /** Qty count, Rate major currency units (rateCents/100), Mult multiplier,
   *  or Total local base major units (localBaseCents/100, before FX). */
  value?: number;
  /** Formula/dependency error code (`#REF!`, `#CYCLE!`, `#DIV/0!`, `#VALUE!`). */
  error?: string;
  /** True when a formula field (not a stored/base value) produced the error. */
  fromFormula: boolean;
  /** True when the field carries an active formula. */
  hasFormula: boolean;
  /** Domain-negative quantity (error #VALUE!). */
  negative?: boolean;
  /** Domain message for invalid multiplier (matches budgetMultiplierValueError)
   *  and rate conversion failures. */
  message?: string;
  /** Integer cents for Rate (rateCents) and Total (localBaseCents). */
  cents?: number;
  /** True when Total overflowed finite/safe integer cents. */
  overflow?: boolean;
}

export interface ResolvedLineProperties {
  qty: LinePropertyResolution;
  rate: LinePropertyResolution;
  mult: LinePropertyResolution;
  total: LinePropertyResolution;
}

export interface LinePropertyGraphInput {
  lines: readonly BudgetLine[];
  globals: Record<string, number>;
  globalErrors?: Record<string, string>;
  /** Per-line LINK_QTY state (shared schedule helper). */
  linkStateFor?: (line: BudgetLine) => FormulaLinkQtyState | undefined;
  /** Charged base quantity/error for lines without a qtyFormula. */
  baseQtyFor: (line: BudgetLine) => number | LineQtyBaseResolution;
  /** Budget units (determines `percent` unit maths for Total). When omitted,
   *  the built-in `unit-percent` id is treated as percent. */
  units?: readonly Pick<BudgetUnit, 'id' | 'type'>[];
}

const PROPERTY_ORDER: readonly LinePropertyKey[] = ['qty', 'rate', 'mult', 'total'];
const nodeKey = (lineId: string, property: LinePropertyKey) => `${lineId}\u0000${property}`;
const errorRef = (error: string): LinePropertyResolution => ({ error, fromFormula: false, hasFormula: false });

/**
 * Resolve the effective Qty/Rate/Mult/Total properties for EVERY line in a
 * version BEFORE filtering/sorting. Nodes are `(lineId, property)`:
 *  - Qty = formula else source pin/live/manual base (base source errors carry #REF!);
 *  - Rate = major units (formula result converted once with rateMajorToCents,
 *    canonical stored/override cents / 100);
 *  - Mult = formula else stored multiplier (shared multiplier validation);
 *  - Total = own canonical local base cents (unit/percent, cap, half-up rounding,
 *    before FX) / 100; depends on the line's resolved Qty/Rate/Mult.
 * Formula refs `@target.Property` depend on that target property node; cycles
 * across any properties are `#CYCLE!`, missing targets/properties `#REF!`, and
 * dependency errors propagate. Iterative/memoized over all property nodes.
 */
export function resolveLinePropertyGraph(input: LinePropertyGraphInput): Map<string, ResolvedLineProperties> {
  const { lines, globals, globalErrors, linkStateFor, baseQtyFor, units } = input;
  const lineById = new Map<string, BudgetLine>();
  for (const line of lines) lineById.set(line.id, line);

  const formulaOf = (line: BudgetLine, property: LinePropertyKey): string | undefined => {
    if (property === 'qty') return line.qtyFormula;
    if (property === 'rate') return line.rateFormula;
    if (property === 'mult') return line.multiplierFormula;
    return undefined;
  };
  const hasFormula = (line: BudgetLine, property: LinePropertyKey): boolean => {
    const formula = formulaOf(line, property);
    return typeof formula === 'string' && formula.trim().length > 0;
  };
  const unitTypeFor = (line: BudgetLine): string | undefined => {
    if (units) return units.find(unit => unit.id === line.unit)?.type;
    return line.unit === 'unit-percent' ? 'percent' : undefined;
  };

  const baseQtyResolution = (line: BudgetLine): LinePropertyResolution => {
    const raw = baseQtyFor(line);
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) return { error: '#VALUE!', fromFormula: false, hasFormula: false };
      return { value: raw, fromFormula: false, hasFormula: false };
    }
    if (raw.error) {
      return {
        ...errorRef(raw.error),
        ...(raw.message ? { message: raw.message } : {}),
      };
    }
    return { value: raw.qty, fromFormula: false, hasFormula: false };
  };
  const baseRateResolution = (line: BudgetLine): LinePropertyResolution => {
    const cents = line.rateOverride ?? line.rateCents;
    if (!Number.isFinite(cents) || !Number.isSafeInteger(cents)) {
      return { error: '#VALUE!', fromFormula: false, hasFormula: false };
    }
    const normalized = cents === 0 ? 0 : cents;
    return { value: normalized / 100, cents: normalized, fromFormula: false, hasFormula: false };
  };
  const baseMultResolution = (line: BudgetLine): LinePropertyResolution => {
    const raw = line.multiplier;
    const message = budgetMultiplierValueError(raw);
    if (message) return { error: '#VALUE!', message, fromFormula: false, hasFormula: false };
    return { value: raw, fromFormula: false, hasFormula: false };
  };

  const results = new Map<string, LinePropertyResolution>();
  const state = new Map<string, 'visiting' | 'done'>();

  interface DepRef { key: string; lineId: string; property: LinePropertyKey }
  interface Frame {
    key: string;
    line: BudgetLine;
    property: LinePropertyKey;
    depRefs: DepRef[];
    idx: number;
    deps: Map<string, LinePropertyResolution>;
    waitingKey?: string;
  }

  const startFrame = (line: BudgetLine, property: LinePropertyKey): Frame => {
    const depRefs: DepRef[] = [];
    if (property === 'total') {
      for (const own of ['qty', 'rate', 'mult'] as const) {
        depRefs.push({ key: nodeKey(line.id, own), lineId: line.id, property: own });
      }
    } else if (hasFormula(line, property)) {
      const seen = new Set<string>();
      for (const ref of formulaLineRefDetails(formulaOf(line, property))) {
        if (!ref.property) continue; // unknown property is a parser #REF! error
        const depKey = nodeKey(ref.lineId, linePropertyKey(ref.property));
        if (seen.has(depKey)) continue;
        seen.add(depKey);
        depRefs.push({ key: depKey, lineId: ref.lineId, property: linePropertyKey(ref.property) });
      }
    }
    return {
      key: nodeKey(line.id, property),
      line,
      property,
      depRefs,
      idx: 0,
      deps: new Map(),
    };
  };

  const evaluatePropertyFrame = (frame: Frame): LinePropertyResolution => {
    const { line, property } = frame;
    // The explicit stored flag defines a fixed deal (Library type edits are
    // guarded separately); a unit type change can never reactivate Qty/Mult.
    const fixedFee = line.fixedFee === true;
    // New fixed deals charge Rate once: Qty and Mult are inactive and read as
    // 1 everywhere (formula refs, totals, export), while legacy Flat/Allow
    // lines without `fixedFee` keep multiplying exactly as before.
    if (fixedFee && property === 'qty') return { value: 1, fromFormula: false, hasFormula: false };
    if (fixedFee && property === 'mult') return { value: 1, fromFormula: false, hasFormula: false };
    const hasFormulaField = hasFormula(line, property);
    if (property === 'total') {
      const qtyRes = frame.deps.get(nodeKey(line.id, 'qty')) || errorRef('#REF!');
      const rateRes = frame.deps.get(nodeKey(line.id, 'rate')) || errorRef('#REF!');
      const multRes = frame.deps.get(nodeKey(line.id, 'mult')) || errorRef('#REF!');
      const anyFormula = hasFormula(line, 'rate') || (!fixedFee && (hasFormula(line, 'qty') || hasFormula(line, 'mult')));
      for (const dep of [qtyRes, rateRes, multRes]) {
        if (dep.error) {
          return {
            error: dep.error, fromFormula: anyFormula, hasFormula: anyFormula,
            ...(dep.message ? { message: dep.message } : {}),
          };
        }
      }
      const qtyValue = qtyRes.value ?? 0;
      const rateCents = rateRes.cents ?? 0;
      const multValue = multRes.value ?? 0;
      const unitType = unitTypeFor(line);
      const rawProduct = unitType === 'percent'
        ? (rateCents * qtyValue * multValue) / 100
        : rateCents * qtyValue * multValue;
      const roundedProduct = roundHalfUp(rawProduct);
      const cappedBase = line.capCents != null ? Math.min(roundedProduct, line.capCents) : roundedProduct;
      const overflowed = !Number.isFinite(rawProduct)
        || !Number.isFinite(cappedBase)
        || !Number.isSafeInteger(cappedBase);
      if (overflowed) {
        return { error: '#VALUE!', overflow: true, fromFormula: anyFormula, hasFormula: anyFormula };
      }
      const cents = cappedBase === 0 ? 0 : cappedBase;
      return { value: cents / 100, cents, fromFormula: anyFormula, hasFormula: anyFormula };
    }

    if (!hasFormulaField) {
      if (property === 'qty') return baseQtyResolution(line);
      if (property === 'rate') return baseRateResolution(line);
      return baseMultResolution(line);
    }
    const result = evaluateFormula(formulaOf(line, property), globals, {
      globalErrors,
      units: units as readonly BudgetUnit[] | undefined,
      linkQty: linkStateFor?.(line),
      resolveLineRef: (id, prop) => {
        const dep = frame.deps.get(nodeKey(id, linePropertyKey(prop)));
        if (!dep) return { error: '#REF!' };
        if (dep.error) return { error: dep.error };
        if (dep.value == null || !Number.isFinite(dep.value)) return { error: '#VALUE!' };
        return { value: dep.value };
      },
    });
    if (result.error) {
      return {
        error: result.error, fromFormula: true, hasFormula: true,
        ...(result.message ? { message: result.message } : {}),
      };
    }
    if (!Number.isFinite(result.value)) {
      return { error: '#VALUE!', fromFormula: true, hasFormula: true };
    }
    if (property === 'qty') {
      if (result.value < 0) {
        return { error: '#VALUE!', negative: true, fromFormula: true, hasFormula: true };
      }
      return { value: result.value, fromFormula: true, hasFormula: true };
    }
    if (property === 'rate') {
      const converted = rateMajorToCents(result.value);
      if (!converted.ok) {
        return {
          error: (converted as { error?: string }).error || '#VALUE!',
          message: 'Rate result is not a valid amount (#VALUE!).',
          fromFormula: true,
          hasFormula: true,
        };
      }
      const cents = (converted as { cents: number }).cents;
      return { value: cents / 100, cents, fromFormula: true, hasFormula: true };
    }
    const multiplierError = budgetMultiplierValueError(result.value);
    if (multiplierError) {
      return { error: '#VALUE!', message: multiplierError, fromFormula: true, hasFormula: true };
    }
    return { value: result.value, fromFormula: true, hasFormula: true };
  };

  for (const line of lines) {
    for (const property of PROPERTY_ORDER) {
      const startKey = nodeKey(line.id, property);
      if (state.has(startKey)) continue;
      const stack: Frame[] = [startFrame(line, property)];
      state.set(startKey, 'visiting');
      while (stack.length > 0) {
        const frame = stack[stack.length - 1];
        if (frame.waitingKey) {
          const waiting = frame.waitingKey;
          frame.waitingKey = undefined;
          frame.deps.set(waiting, results.get(waiting) || errorRef('#REF!'));
          continue;
        }
        if (frame.idx < frame.depRefs.length) {
          const depRef = frame.depRefs[frame.idx++];
          const targetLine = lineById.get(depRef.lineId);
          if (!targetLine) {
            frame.deps.set(depRef.key, errorRef('#REF!'));
            continue;
          }
          const depState = state.get(depRef.key);
          if (depState === 'done') {
            frame.deps.set(depRef.key, results.get(depRef.key) || errorRef('#REF!'));
            continue;
          }
          if (depState === 'visiting') {
            frame.deps.set(depRef.key, { error: '#CYCLE!', fromFormula: false, hasFormula: false });
            continue;
          }
          state.set(depRef.key, 'visiting');
          frame.waitingKey = depRef.key;
          stack.push(startFrame(targetLine, depRef.property));
          continue;
        }
        const resolved = evaluatePropertyFrame(frame);
        state.set(frame.key, 'done');
        results.set(frame.key, resolved);
        stack.pop();
      }
    }
  }

  const ordered = new Map<string, ResolvedLineProperties>();
  for (const line of lines) {
    const qty = results.get(nodeKey(line.id, 'qty'));
    const rate = results.get(nodeKey(line.id, 'rate'));
    const mult = results.get(nodeKey(line.id, 'mult'));
    const total = results.get(nodeKey(line.id, 'total'));
    if (!qty || !rate || !mult || !total) continue;
    ordered.set(line.id, { qty, rate, mult, total });
  }
  return ordered;
}

/** Backwards-compatible Qty-only view over the generalized property graph. */
export function resolveLineQtyGraph(input: LineQtyGraphInput): Map<string, LineQtyResolution> {
  const resolved = resolveLinePropertyGraph({
    lines: input.lines,
    globals: input.globals,
    globalErrors: input.globalErrors,
    linkStateFor: input.linkStateFor,
    baseQtyFor: input.baseQtyFor,
  });
  const out = new Map<string, LineQtyResolution>();
  for (const line of input.lines) {
    const qty = resolved.get(line.id)?.qty;
    if (!qty) continue;
    out.set(line.id, {
      qty: qty.error ? 0 : (qty.value ?? 0),
      ...(qty.error ? { error: qty.error } : {}),
      ...(qty.negative ? { negative: true } : {}),
      fromFormula: qty.fromFormula,
    });
  }
  return out;
}

/**
 * DFS cycle check for a draft qty formula: returns the cycle path (ids) when
 * editing `lineId` to `nextQtyFormula` would introduce/reach a line-ref cycle,
 * or null when safe. Used by shared validation before commit and preview.
 */
export function findLineRefCycle(
  lines: readonly Pick<BudgetLine, 'id' | 'qtyFormula'>[],
  lineId: string,
  nextQtyFormula: string | undefined,
): string[] | null {
  const formulas = new Map<string, string>();
  for (const line of lines) formulas.set(line.id, String(line.qtyFormula ?? ''));
  formulas.set(lineId, String(nextQtyFormula ?? ''));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (startId: string): string[] | null => {
    if (state.get(startId) === 'done') return null;
    interface Frame { id: string; refs: string[]; idx: number }
    const frames: Frame[] = [{ id: startId, refs: formulaLineRefs(formulas.get(startId)), idx: 0 }];
    state.set(startId, 'visiting');
    stack.push(startId);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (frame.idx >= frame.refs.length) {
        state.set(frame.id, 'done');
        stack.pop();
        frames.pop();
        continue;
      }
      const refId = frame.refs[frame.idx++];
      if (!formulas.has(refId)) continue;
      const st = state.get(refId);
      if (st === 'done') continue;
      if (st === 'visiting') {
        const at = stack.indexOf(refId);
        return [...stack.slice(at), refId];
      }
      state.set(refId, 'visiting');
      stack.push(refId);
      frames.push({ id: refId, refs: formulaLineRefs(formulas.get(refId)), idx: 0 });
    }
    return null;
  };
  return visit(lineId);
}

// ---- rate conversion --------------------------------------------------------

export type RateCentsResult =
  | { ok: true; cents: number }
  | { ok: false; error: '#VALUE!' };

/**
 * Convert an evaluated rate formula result from major currency units to
 * integer cents of the line currency (before FX), using the one half-up
 * rounding rule. Negative rates are allowed; non-finite/unsafe cents fail.
 */
export function rateMajorToCents(major: number): RateCentsResult {
  if (typeof major !== 'number' || !Number.isFinite(major)) {
    return { ok: false, error: '#VALUE!' };
  }
  const scaled = major * 100;
  if (!Number.isFinite(scaled)) return { ok: false, error: '#VALUE!' };
  const cents = roundHalfUp(scaled);
  if (!Number.isFinite(cents) || !Number.isSafeInteger(cents)) {
    return { ok: false, error: '#VALUE!' };
  }
  return { ok: true, cents: cents === 0 ? 0 : cents };
}

// ---- globals ----------------------------------------------------------------

export interface GlobalEvaluation {
  values: Record<string, number>;
  errors: Record<string, string>;
  /** Explanatory messages (unit conversion errors) keyed like `errors`. */
  messages: Record<string, string>;
}

/**
 * Resolve project globals with memoized dependency evaluation: unknown names
 * are `#REF!`, cycles `#CYCLE!`, and a failed dependency's error propagates
 * to its dependents (errored symbols are absent from `values`). System
 * globals are supplied already-computed and are never re-evaluated.
 */
export function evaluateGlobals(
  defs: BudgetGlobal[],
  system: Record<string, number> = {},
  units?: readonly BudgetUnit[],
): GlobalEvaluation {
  const reservedSystem = new Set(SYSTEM_GLOBAL_KEYS.map(key => key.toUpperCase()));
  const advertisedSystem = new Set(ADVERTISED_SYSTEM_GLOBAL_KEYS.map(key => key.toUpperCase()));
  const reservedContext = new Set(CONTEXT_FORMULA_SYMBOLS.map(key => key.toUpperCase()));
  const projectDefs = new Map<string, BudgetGlobal>();
  for (const def of defs || []) {
    if (!def || !def.symbol || def.system) continue;
    const key = def.symbol.trim().toUpperCase();
    if (!key) continue;
    // System identifiers and line-context symbols (LINK_QTY) are owned by
    // their registries and never shadowed by a legacy project definition.
    if (reservedSystem.has(key) || reservedContext.has(key)) continue;
    if (!projectDefs.has(key)) projectDefs.set(key, def);
  }
  const memo = new Map<string, { value?: number; error?: string; message?: string }>();
  const visiting = new Set<string>();

  const resolve = (key: string): { value?: number; error?: string; message?: string } => {
    const cached = memo.get(key);
    if (cached) return cached;
    if (reservedContext.has(key)) return { error: '#REF!' };
    if (!projectDefs.has(key) || reservedSystem.has(key)) {
      if (Object.prototype.hasOwnProperty.call(system, key) && typeof system[key] === 'number' && Number.isFinite(system[key])) {
        return { value: system[key] };
      }
      // Advertised system globals always resolve to a finite number (0 when
      // the calendar dates are not set); hidden WRAP placeholders stay #REF!.
      if (advertisedSystem.has(key)) return { value: 0 };
      return { error: '#REF!' };
    }
    if (visiting.has(key)) return { error: '#CYCLE!' };
    visiting.add(key);
    const def = projectDefs.get(key)!;
    let result: { value?: number; error?: string; message?: string };
    const formula = String(def.formula ?? '').trim();
    if (formula) {
      const symbols = formulaSymbols(formula);
      let depError: string | undefined;
      let depMessage: string | undefined;
      const resolved: Record<string, number> = {};
      for (const symbol of symbols) {
        const symbolKey = symbol.toUpperCase();
        if (symbolKey === LINK_QTY_SYMBOL) {
          depError = '#REF!';
          break;
        }
        const dep = resolve(symbolKey);
        if (dep.error) { depError = dep.error; depMessage = dep.message; break; }
        resolved[symbolKey] = dep.value ?? 0;
      }
      if (depError) {
        result = { error: depError, ...(depMessage ? { message: depMessage } : {}) };
      } else {
        const evaluated = evaluateFormula(formula, resolved, { units });
        if (evaluated.error) {
          result = { error: evaluated.error, ...(evaluated.message ? { message: evaluated.message } : {}) };
        } else if (!Number.isFinite(evaluated.value)) result = { error: '#VALUE!' };
        else result = { value: evaluated.value };
      }
    } else {
      const raw = Number(def.value);
      if (def.value != null && !Number.isFinite(raw)) result = { error: '#VALUE!' };
      else result = { value: Number.isFinite(raw) ? raw : 0 };
    }
    visiting.delete(key);
    memo.set(key, result);
    return result;
  };

  const values: Record<string, number> = {};
  for (const key of ADVERTISED_SYSTEM_GLOBAL_KEYS) values[key] = 0;
  for (const [key, value] of Object.entries(system)) {
    if (typeof value === 'number' && Number.isFinite(value)) values[key] = value;
  }
  const errors: Record<string, string> = {};
  const messages: Record<string, string> = {};
  for (const key of projectDefs.keys()) {
    const resolved = resolve(key);
    if (resolved.error) {
      errors[key] = resolved.error;
      if (resolved.message) messages[key] = resolved.message;
    } else values[key] = resolved.value ?? 0;
  }
  return { values, errors, messages };
}

export function isValidFormulaSymbol(symbol: string): boolean {
  return SYMBOL_RE.test(symbol);
}

/** Human-readable message for a formula error code. */
export function formulaErrorMessage(code: string): string {
  switch (code) {
    case '#REF!': return 'Unknown name or broken reference (#REF!).';
    case '#CYCLE!': return 'Circular reference (#CYCLE!).';
    case '#DIV/0!': return 'Division by zero (#DIV/0!).';
    case '#VALUE!': return 'Check the formula syntax (#VALUE!).';
    default: return code;
  }
}
