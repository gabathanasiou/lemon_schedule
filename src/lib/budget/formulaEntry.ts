import type { BudgetLine, BudgetSettings } from '../../types';
import { evaluateFormula, formulaSymbols } from './formula';
import { budgetMultiplierValueError } from './budgetNumber';
import { formatMoney } from './format';

/**
 * Sheet formula entry (roadmap 419): the pure half of inline Qty/Rate/X
 * formula editing. The grid overlay and the line dialog share the same
 * evaluator (`evaluateFormula`), globals (`computeBudget`), and minor-unit
 * money formatter — nothing here re-derives arithmetic or line references.
 */
export type FormulaFieldKey = 'qty' | 'rate' | 'x';
export type FormulaLineField = 'qtyFormula' | 'rateFormula' | 'multiplierFormula';

export const FORMULA_FIELD_KEY: Record<FormulaFieldKey, FormulaLineField> = {
  qty: 'qtyFormula',
  rate: 'rateFormula',
  x: 'multiplierFormula',
};

export const FORMULA_FIELD_LABEL: Record<FormulaFieldKey, string> = {
  qty: 'Qty',
  rate: 'Rate',
  x: 'X',
};

export const FORMULA_FIELD_PLACEHOLDER: Record<FormulaFieldKey, string> = {
  qty: 'SHOOT_DAYS * 2',
  rate: 'SHOOT_DAYS * 5000',
  x: '1 + 0.1',
};

export function isFormulaFieldKey(value: string): value is FormulaFieldKey {
  return value === 'qty' || value === 'rate' || value === 'x';
}

/** Consume the `=` entry trigger (and surrounding whitespace): expressions
 *  are always stored without the prefix. Bare `=` becomes an empty string. */
export function stripFormulaEntryPrefix(raw: string | null | undefined): string {
  return String(raw ?? '').trim().replace(/^=/, '').trim();
}

/** Trim binary-float noise in a preview number (display only). */
export function formatFormulaNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1e8) / 1e8;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export interface FormulaPreview {
  /** The evaluated result (or error code/message) shown beside the draft. */
  result: string;
  error?: string;
  /** Rate minor units and evaluated globals referenced by the draft. */
  detail?: string;
}

function evaluatedGlobals(expression: string, globals: Record<string, number>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const symbol of formulaSymbols(expression)) {
    const key = symbol.toUpperCase();
    if (seen.has(key)) continue;
    const value = globals[key] ?? globals[symbol];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    seen.add(key);
    out.push(`${symbol} = ${formatFormulaNumber(value)}`);
  }
  return out;
}

/**
 * Preview a live draft through the existing evaluator. Rate formulas evaluate
 * in cents (the stored `rateCents` minor units), so their preview is formatted
 * with the line's currency and labelled in minor units.
 */
export function previewFormulaDraft(
  field: FormulaFieldKey,
  draft: string,
  ctx: { globals: Record<string, number>; settings: BudgetSettings; currencySymbol?: string },
): FormulaPreview | null {
  const expression = stripFormulaEntryPrefix(draft);
  if (!expression) return null;
  const result = evaluateFormula(expression, ctx.globals);
  const globalsDetail = evaluatedGlobals(expression, ctx.globals);
  if (result.error) {
    return {
      result: result.error,
      error: result.error,
      ...(globalsDetail.length ? { detail: globalsDetail.join(' · ') } : {}),
    };
  }
  if (field === 'x') {
    const multiplierError = budgetMultiplierValueError(result.value);
    if (multiplierError) {
      return {
        result: multiplierError,
        error: multiplierError,
        ...(globalsDetail.length ? { detail: globalsDetail.join(' · ') } : {}),
      };
    }
  }
  const detail: string[] = [];
  if (field === 'rate') {
    detail.push(`${formatFormulaNumber(result.value)} ${result.value === 1 ? 'cent' : 'cents'}`);
  }
  if (globalsDetail.length) detail.push(globalsDetail.join(' · '));
  const value = field === 'rate'
    ? formatMoney(Math.round(result.value), {
        ...ctx.settings,
        decimals: 2,
        currencySymbol: ctx.currencySymbol || ctx.settings.currencySymbol,
      })
    : formatFormulaNumber(result.value);
  return { result: value, ...(detail.length ? { detail: detail.join(' · ') } : {}) };
}

/** Formula error code for one field, read from the canonical `computed.errors`
 *  (`Qty #REF!`, `Rate #DIV/0!`, `X #VALUE!`). Non-formula multiplier messages
 *  and missing-FX warnings are not cell formula errors. */
export function formulaFieldErrorCode(
  errors: readonly string[] | undefined,
  field: FormulaFieldKey,
): string | undefined {
  if (!errors) return undefined;
  const prefix = `${FORMULA_FIELD_LABEL[field]} `;
  const hit = errors.find(error => error.startsWith(prefix) && /^#[A-Z0-9/]+!$/.test(error.slice(prefix.length).trim()));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export interface CommitFormulaOptions {
  readOnly?: boolean;
  locked?: boolean;
}

/**
 * The ONE line-formula write seam for the sheet and line dialog. Writes only
 * the formula field (trimmed, prefix consumed) or clears it with an empty
 * expression; the backing numeric value/override/source is never touched.
 * Locked/read-only/no-op writes return null.
 */
export function commitFormulaToLine(
  line: BudgetLine,
  field: FormulaFieldKey,
  rawExpression: string,
  options: CommitFormulaOptions = {},
): Partial<BudgetLine> | null {
  if (options.readOnly || options.locked) return null;
  const expression = stripFormulaEntryPrefix(rawExpression);
  const key = FORMULA_FIELD_KEY[field];
  const prior = String(line[key] ?? '').trim();
  if (expression === prior) return null;
  return { [key]: expression || undefined };
}
