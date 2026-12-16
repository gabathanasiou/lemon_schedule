import type { BudgetLine } from '../../types';

/**
 * Strict multiplier (`X`) input parsing and commit seam (roadmap 396/416).
 *
 * The grid and the line modal share ONE parser so malformed or blank X cells
 * are rejected with an explicit error instead of silently transforming
 * ("1,5" → 15) or zeroing the line total (blank → 0). Blank is deliberately
 * rejected: a multiplier is 1 (even) or 0 (zeroed) — the user must say which.
 * Leading `/n` is reciprocal shorthand for `1/n` (`/2` → 0.5), rejecting a
 * zero or non-finite divisor and values over the safe bound. Leading `*n`
 * is the matching multiplication shorthand (`*2` → 2, `*1.5` → 1.5) with the
 * same plain-number validation as an unwrapped multiplier.
 */

export type BudgetMultiplierParseResult =
  | { ok: true; multiplier: number }
  | { ok: false; error: string };

export function isBudgetMultiplierParseError(result: BudgetMultiplierParseResult): result is { ok: false; error: string } {
  return !result.ok;
}

const MULTIPLIER_INPUT_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const MULTIPLIER_ERROR_BLANK = 'Enter a multiplier — use 1 or 0.';
const MULTIPLIER_ERROR_NEGATIVE = 'Enter a non-negative multiplier — for example 1 or 1.5.';
const MULTIPLIER_ERROR_MALFORMED = 'Enter a plain multiplier — for example 1 or 1.5.';
const MULTIPLIER_ERROR_TOO_LARGE = 'Enter a multiplier of 1,000,000 or less.';
const MULTIPLIER_ERROR_RECIPROCAL_ZERO = 'Enter a non-zero divisor — /2 means one half (0.5).';

/** Upper bound for a line multiplier. Money totals are qty × rate × X, so an
 *  unbounded 308-digit "finite" X overflows every downstream total to
 *  Infinity/NaN. One million is far beyond real budgeting multipliers while
 *  staying inside safe integer cent arithmetic. */
export const MAX_SAFE_MULTIPLIER = 1_000_000;

/** Validate an already-numeric multiplier (calc/import/commit defense). */
export function budgetMultiplierValueError(value: number): string | null {
  if (!Number.isFinite(value)) return MULTIPLIER_ERROR_MALFORMED;
  if (value < 0) return MULTIPLIER_ERROR_NEGATIVE;
  if (value > MAX_SAFE_MULTIPLIER) return MULTIPLIER_ERROR_TOO_LARGE;
  return null;
}

function parsePlainMultiplierNumber(text: string): BudgetMultiplierParseResult {
  if (!MULTIPLIER_INPUT_PATTERN.test(text)) return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
  const n = Number(text);
  if (!Number.isFinite(n) || n > MAX_SAFE_MULTIPLIER) return { ok: false, error: MULTIPLIER_ERROR_TOO_LARGE };
  return { ok: true, multiplier: n === 0 ? 0 : n };
}

/** Strict non-negative multiplier parser. Accepts plain integers/decimals
 *  (optional single decimal point, surrounding whitespace trimmed), the `/n`
 *  reciprocal shorthand for `1/n` (e.g. `/2` → `0.5`) and the `*n`
 *  multiplication shorthand (e.g. `*2` → `2`). Rejects blanks, negatives,
 *  letters, commas, internal spaces, exponents, multiple dots, signs,
 *  trailing junk, a zero/non-finite divisor and values above
 *  MAX_SAFE_MULTIPLIER. Never silently transforms the input. */
export function parseBudgetMultiplierInputResult(raw: string): BudgetMultiplierParseResult {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: MULTIPLIER_ERROR_BLANK };
  if (text.startsWith('-')) return { ok: false, error: MULTIPLIER_ERROR_NEGATIVE };
  if (text.startsWith('/')) {
    const divisorText = text.slice(1);
    if (!MULTIPLIER_INPUT_PATTERN.test(divisorText)) return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
    const divisor = Number(divisorText);
    if (!Number.isFinite(divisor)) return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
    if (divisor === 0) return { ok: false, error: MULTIPLIER_ERROR_RECIPROCAL_ZERO };
    const reciprocal = 1 / divisor;
    if (!Number.isFinite(reciprocal) || reciprocal > MAX_SAFE_MULTIPLIER) {
      return { ok: false, error: MULTIPLIER_ERROR_TOO_LARGE };
    }
    return { ok: true, multiplier: reciprocal };
  }
  if (text.startsWith('*')) return parsePlainMultiplierNumber(text.slice(1));
  return parsePlainMultiplierNumber(text);
}

/** Validate a raw imported/JSON multiplier value (number or string) using the
 *  same strict rules as typed input. Null/missing/blank are rejected rather
 *  than silently becoming zero. */
export function validateBudgetMultiplierValue(raw: unknown): BudgetMultiplierParseResult {
  if (raw == null) return { ok: false, error: MULTIPLIER_ERROR_BLANK };
  if (typeof raw === 'number') {
    const error = budgetMultiplierValueError(raw);
    if (error) return { ok: false, error };
    return { ok: true, multiplier: raw === 0 ? 0 : raw };
  }
  if (typeof raw === 'string') return parseBudgetMultiplierInputResult(raw);
  return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
}

/** Parse a multiplier input into a non-negative finite number, or null when
 *  invalid (callers keep the prior multiplier). */
export function parseBudgetMultiplierInput(raw: string): number | null {
  const result = parseBudgetMultiplierInputResult(raw);
  return result.ok ? result.multiplier : null;
}

export interface CommitBudgetLineMultiplierOptions {
  readOnly?: boolean;
  locked?: boolean;
}

/** The ONE multiplier write path (grid + line modal). Formula-driven X is
 *  computed by `multiplierFormula`; never store an inert manual edit. Locked/
 *  read-only, invalid, negative and unchanged values return null. */
export function commitBudgetLineMultiplier(
  line: BudgetLine,
  multiplier: number | null,
  options: CommitBudgetLineMultiplierOptions = {},
): Partial<BudgetLine> | null {
  if (options.readOnly || options.locked) return null;
  if (multiplier == null || budgetMultiplierValueError(multiplier) !== null) return null;
  // Fixed-fee deals charge Rate once: Mult is inactive (always 1).
  if (line.fixedFee === true) return null;
  if (line.multiplierFormula) return null;
  const next = multiplier === 0 ? 0 : multiplier;
  if (line.multiplier === next) return null;
  return { multiplier: next };
}

export interface BudgetMultiplierEdit {
  lineId: string;
  input: string;
  description?: string;
}

export type BudgetMultiplierBatchValidation =
  | { ok: true; results: BudgetMultiplierParseResult[] }
  | { ok: false; error: string };

export function isBudgetMultiplierBatchError(
  result: BudgetMultiplierBatchValidation,
): result is { ok: false; error: string } {
  return !result.ok;
}

/** Validate EVERY X cell in a grid commit before anything dispatches. One bad
 *  cell rejects the whole batch and names the rejected input + line. */
export function validateBudgetMultiplierEdits(edits: readonly BudgetMultiplierEdit[]): BudgetMultiplierBatchValidation {
  const results = edits.map(edit => parseBudgetMultiplierInputResult(edit.input));
  const failures = edits.flatMap((edit, i) => {
    const result = results[i];
    return isBudgetMultiplierParseError(result) ? [{ edit, input: edit.input, error: result.error }] : [];
  });
  if (failures.length === 0) return { ok: true, results };
  const first = failures[0];
  const where = first.edit.description ? ` for “${first.edit.description}”` : '';
  const more = failures.length > 1
    ? ` (${failures.length} multiplier cells rejected — nothing was changed)`
    : ' The previous multiplier was kept.';
  return {
    ok: false,
    error: `Multiplier “${first.input}” rejected${where}: ${first.error}${more}`,
  };
}
