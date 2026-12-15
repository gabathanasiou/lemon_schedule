import type { BudgetLine } from '../../types';

/**
 * Strict multiplier (`X`) input parsing and commit seam (roadmap 396/416).
 *
 * The grid and the line modal share ONE parser so malformed or blank X cells
 * are rejected with an explicit error instead of silently transforming
 * ("1,5" → 15) or zeroing the line total (blank → 0). Blank is deliberately
 * rejected: a multiplier is 1 (even) or 0 (zeroed) — the user must say which.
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

/** Strict non-negative multiplier parser. Accepts plain integers/decimals
 *  (optional single decimal point, surrounding whitespace trimmed), rejects
 *  blanks, negatives, letters, commas, internal spaces, exponents, multiple
 *  dots, signs and trailing junk. Never silently transforms the input. */
export function parseBudgetMultiplierInputResult(raw: string): BudgetMultiplierParseResult {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: MULTIPLIER_ERROR_BLANK };
  if (text.startsWith('-')) return { ok: false, error: MULTIPLIER_ERROR_NEGATIVE };
  if (!MULTIPLIER_INPUT_PATTERN.test(text)) return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false, error: MULTIPLIER_ERROR_MALFORMED };
  return { ok: true, multiplier: n === 0 ? 0 : n };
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
  if (multiplier == null || !Number.isFinite(multiplier) || multiplier < 0) return null;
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
