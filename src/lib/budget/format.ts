import type { BudgetSettings, MoneyCents } from '../../types';
import { DEFAULT_BUDGET_SETTINGS } from './model';

/**
 * Money/percent formatting — the ONE place cents become display strings.
 * Deterministic (no locale-dependent Intl): comma-grouped whole units and
 * `settings.decimals` fractional digits, currency symbol prefix, negatives
 * per `settings.negativeStyle`.
 */

export interface MoneyFormatOptions {
  decimals?: 0 | 2;
  symbol?: string;
  negativeStyle?: 'minus' | 'parentheses';
  /** v0.2.14 item 354 — show the ISO code beside the symbol (`€ (EUR) 1,200`)
   *  when the cell has room. Off by default. */
  showCode?: boolean;
  /** Currency code for `showCode` (defaults to `settings.currency`). */
  code?: string;
}

function optionsOf(settings?: Partial<BudgetSettings> | null): Required<MoneyFormatOptions> {
  return {
    decimals: settings?.decimals ?? DEFAULT_BUDGET_SETTINGS.decimals ?? 0,
    symbol: settings?.currencySymbol ?? DEFAULT_BUDGET_SETTINGS.currencySymbol ?? '$',
    negativeStyle: settings?.negativeStyle ?? 'minus',
    showCode: false,
    code: settings?.currency ?? DEFAULT_BUDGET_SETTINGS.currency,
  };
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatMoney(cents: MoneyCents | null | undefined, settings?: Partial<BudgetSettings> | null, opts?: MoneyFormatOptions): string {
  const { decimals, symbol, negativeStyle, showCode, code } = { ...optionsOf(settings), ...opts };
  const value = Number.isFinite(Number(cents)) ? Math.round(Number(cents)) : 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100).toString();
  const frac = abs % 100;
  const body = decimals === 2
    ? `${groupThousands(whole)}.${String(frac).padStart(2, '0')}`
    : groupThousands(String(Math.round(abs / 100)));
  const prefix = showCode && code ? `${symbol} (${code}) ` : symbol;
  const text = `${prefix}${body}`;
  if (value < 0) return negativeStyle === 'parentheses' ? `(${text})` : `-${text}`;
  return text;
}

export type MoneyParseResult =
  | { ok: true; cents: MoneyCents; blank: boolean }
  | { ok: false; error: string };

export interface MoneyInputFailure {
  index: number;
  input: string;
  error: string;
}

export type MoneyInputBatchResult =
  | { ok: true; cents: (MoneyCents | null)[] }
  | { ok: false; failures: MoneyInputFailure[] };

export function isMoneyParseError(result: MoneyParseResult): result is { ok: false; error: string } {
  return !result.ok;
}

export function isMoneyInputBatchError(result: MoneyInputBatchResult): result is { ok: false; failures: MoneyInputFailure[] } {
  return !result.ok;
}

/** Blank inputs are an error (required field), an explicit clear (optional
 *  field, e.g. ETC/cutoff), or zero (legacy callers that want blank = 0). */
export type MoneyBlankPolicy = 'error' | 'clear' | 'zero';

const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const CURRENCY_SYMBOL = /\p{Sc}/u;
const LEAD_SIGN = /^([+-])\s*/;
const LEAD_SYMBOL = /^\p{Sc}\s*/u;
const TRAIL_SYMBOL = /\s*\p{Sc}$/u;
const DIGITS_ONLY = /^\d+$/;
const NUMERIC_BODY = /^[0-9.,]+$/;

const ERR_MALFORMED = 'Enter a valid amount — for example 1250 or 1,250.00.';
const ERR_AMBIGUOUS = 'Ambiguous amount — write 1,250.00 or 1.250,00 so the decimal point is clear.';
const ERR_OVERFLOW = 'Amount is too large.';

function invalid(error: string): MoneyParseResult {
  return { ok: false, error };
}

/**
 * The ONE validated money-input path (roadmap 396). Parses typed text into
 * integer cents without float arithmetic and never guesses a wrong amount.
 *
 * Accepted (after trimming, an optional single currency symbol before/after
 * the number, optional spaces around that symbol, and an optional sign or
 * accounting parentheses):
 *  - plain integers: `1250` -> 125000 cents
 *  - a single decimal separator with 1, 2, or 4+ fraction digits:
 *    `12.50`, `12.5`, `12,50`, `12,5`, `12.3456` (rounds half-up at the cent)
 *  - both separators, last one decimal with valid 3-digit grouping before it:
 *    `1,234.56`, `1.234,56`, `1,234,567.89`
 *  - multiple same separators with valid 3-digit grouping:
 *    `1,234,567`, `1.234.567`
 *  - negatives via leading `-` or accounting parentheses: `-75`, `(300)`,
 *    `($1,200.50)`, `-$1,200.00`, `$-1,200.00`
 *  - currency symbols `$ € £ ¥` and any Unicode currency symbol (`\p{Sc}`)
 *
 * Rejected:
 *  - letters/malformed separators (`12O.00`, `12.34.56`, `1,23,456`, `12,`)
 *  - a single separator followed by exactly 3 digits (`1,250`, `1.234`):
 *    ambiguous between 3-digit grouping and a 3-decimal fraction
 *  - mixed sign conventions (`(-300)`), multiple signs/symbols, internal
 *    spaces, unmatched parentheses
 *  - cents beyond Number.MAX_SAFE_INTEGER
 *
 * Blank input is a successful `blank: true` result (cents 0) so callers can
 * distinguish blank, explicit zero, invalid, and optional clear. A numeric
 * input is treated as integer cents (the persisted shape) and must be safe.
 */
export function parseMoneyInput(input: string | number | null | undefined): MoneyParseResult {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return invalid(ERR_MALFORMED);
    const cents = Math.round(input);
    if (!Number.isSafeInteger(cents)) return invalid(ERR_OVERFLOW);
    return { ok: true, cents, blank: false };
  }

  let raw = String(input ?? '').trim();
  if (!raw) return { ok: true, cents: 0, blank: true };

  let negative = false;
  const opens = raw.startsWith('(');
  const closes = raw.endsWith(')');
  if (opens !== closes) return invalid(ERR_MALFORMED);
  if (opens) {
    negative = true;
    raw = raw.slice(1, -1).trim();
    if (!raw) return invalid(ERR_MALFORMED);
    if (/[()]/.test(raw)) return invalid(ERR_MALFORMED);
  } else if (/[()]/.test(raw)) {
    return invalid(ERR_MALFORMED);
  }

  let signSeen = false;
  let symbolSeen = false;
  // Sign and currency symbol may appear in either order before the number
  // (`-$1` or `$-1`), plus a single trailing currency symbol (`12,50 €`).
  for (let pass = 0; pass < 2; pass++) {
    const sign = LEAD_SIGN.exec(raw);
    if (sign) {
      if (signSeen || negative) return invalid(ERR_MALFORMED);
      signSeen = true;
      negative = sign[1] === '-';
      raw = raw.slice(sign[0].length);
      continue;
    }
    const leadSymbol = LEAD_SYMBOL.exec(raw);
    if (leadSymbol) {
      if (symbolSeen) return invalid(ERR_MALFORMED);
      symbolSeen = true;
      raw = raw.slice(leadSymbol[0].length);
      continue;
    }
    break;
  }
  if (TRAIL_SYMBOL.test(raw)) {
    if (symbolSeen) return invalid(ERR_MALFORMED);
    symbolSeen = true;
    raw = raw.replace(TRAIL_SYMBOL, '');
  }
  if (!raw) return invalid(ERR_MALFORMED);
  if (CURRENCY_SYMBOL.test(raw)) return invalid(ERR_MALFORMED);
  if (/\s/.test(raw)) return invalid(ERR_MALFORMED);
  if (!NUMERIC_BODY.test(raw) || !/\d/.test(raw)) return invalid(ERR_MALFORMED);

  const dotCount = (raw.match(/\./g) || []).length;
  const commaCount = (raw.match(/,/g) || []).length;
  let integerDigits = '';
  let fractionDigits = '';

  if (dotCount > 0 && commaCount > 0) {
    // Both separator kinds: the last one is the decimal point, the other
    // must be valid 3-digit grouping before it.
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    const decimalIsDot = lastDot > lastComma;
    const groupChar = decimalIsDot ? ',' : '.';
    if (decimalIsDot ? dotCount !== 1 : commaCount !== 1) return invalid(ERR_MALFORMED);
    const decimalPos = decimalIsDot ? lastDot : lastComma;
    const intPart = raw.slice(0, decimalPos);
    const fracPart = raw.slice(decimalPos + 1);
    if (!intPart || !DIGITS_ONLY.test(fracPart)) return invalid(ERR_MALFORMED);
    const groupPattern = decimalIsDot
      ? /^\d{1,3}(,\d{3})+$/
      : /^\d{1,3}(\.\d{3})+$/;
    if (!groupPattern.test(intPart)) return invalid(ERR_MALFORMED);
    integerDigits = intPart.split(groupChar).join('');
    fractionDigits = fracPart;
    if (!integerDigits || !DIGITS_ONLY.test(integerDigits)) return invalid(ERR_MALFORMED);
  } else if (dotCount > 0 || commaCount > 0) {
    const sep = dotCount > 0 ? '.' : ',';
    const count = dotCount > 0 ? dotCount : commaCount;
    if (count === 1) {
      const pos = raw.indexOf(sep);
      const left = raw.slice(0, pos);
      const right = raw.slice(pos + 1);
      if (!DIGITS_ONLY.test(right)) return invalid(ERR_MALFORMED);
      if (left !== '' && !DIGITS_ONLY.test(left)) return invalid(ERR_MALFORMED);
      if (right.length === 3) return invalid(ERR_AMBIGUOUS);
      integerDigits = left || '0';
      fractionDigits = right;
    } else {
      // Multiple separators without the other kind: valid grouping only.
      const groupPattern = sep === ',' ? /^\d{1,3}(,\d{3})+$/ : /^\d{1,3}(\.\d{3})+$/;
      if (!groupPattern.test(raw)) return invalid(ERR_MALFORMED);
      integerDigits = raw.split(sep).join('');
      fractionDigits = '';
    }
  } else {
    if (!DIGITS_ONLY.test(raw)) return invalid(ERR_MALFORMED);
    integerDigits = raw;
  }

  const normalizedInt = integerDigits.replace(/^0+(?=\d)/, '');
  if (normalizedInt.length > 16) return invalid(ERR_OVERFLOW);
  let absCents = BigInt(normalizedInt || '0') * 100n;
  if (fractionDigits) {
    const centDigits = fractionDigits.slice(0, 2).padEnd(2, '0');
    absCents += BigInt(centDigits);
    if (fractionDigits.length > 2 && fractionDigits[2] >= '5') absCents += 1n;
  }
  if (absCents > MAX_SAFE_CENTS) return invalid(ERR_OVERFLOW);
  const cents = Number(absCents);
  return { ok: true, cents: negative && cents !== 0 ? -cents : cents, blank: false };
}

/**
 * Validate a whole batch of money inputs before any commit. Any invalid entry
 * rejects the entire batch (no partial paste/CSV commit) and reports every
 * bad index so the caller can name the cells/rows.
 */
export function parseMoneyInputs(
  inputs: readonly (string | number | null | undefined)[],
  blank: MoneyBlankPolicy = 'error',
): MoneyInputBatchResult {
  const cents: (MoneyCents | null)[] = [];
  const failures: MoneyInputFailure[] = [];
  inputs.forEach((input, index) => {
    const parsed = parseMoneyInput(input);
    if (isMoneyParseError(parsed)) {
      failures.push({ index, input: String(input ?? ''), error: parsed.error });
      return;
    }
    if (parsed.blank) {
      if (blank === 'error') failures.push({ index, input: String(input ?? ''), error: 'Enter an amount — use 0 for zero.' });
      else cents.push(blank === 'clear' ? null : 0);
      return;
    }
    cents.push(parsed.cents);
  });
  return failures.length > 0 ? { ok: false, failures } : { ok: true, cents };
}

/**
 * Strict compatibility wrapper around `parseMoneyInput`: blank = 0, valid text
 * returns integer cents, malformed/ambiguous/overflow input THROWS instead of
 * silently becoming 0 or a wrong amount. New UI/grid/import code must use
 * `parseMoneyInput` / `parseMoneyInputs` so it can show an explicit error.
 */
export function parseMoney(input: string | number | null | undefined): MoneyCents {
  const result = parseMoneyInput(input);
  if (isMoneyParseError(result)) throw new Error(result.error);
  return result.cents;
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0%';
  const fixed = digits > 0 ? n.toFixed(digits) : String(Math.round(n));
  return `${fixed}%`;
}

/** Currency symbol lookup for a per-line currency code (falls back to code). */
export function currencySymbolOf(code: string | undefined, currencies: { code: string; symbol?: string }[], fallback?: string): string {
  if (!code) return fallback || '$';
  const hit = currencies.find(c => c.code === code);
  return hit?.symbol || code;
}
