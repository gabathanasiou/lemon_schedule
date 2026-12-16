import type { BudgetLine, BudgetSettings, BudgetUnit, Project } from '../../types';
import {
  formulaErrorMessage, formulaLineRefDetails, formulaSymbols, formulaUnitRefIds,
  linePropertyKey, LINK_QTY_SYMBOL, normalizeFormulaExpression, QTY_NEGATIVE_MESSAGE,
  resolveLinePropertyGraph, type FormulaLineRefLabelMap, type FormulaLinkQtyState,
  type LinePropertyKey, type ResolvedLineProperties,
} from './formula';
import { findBudgetUnit, unitHoursError } from './unitConversion';
import { budgetMultiplierValueError, commitBudgetLineMultiplier } from './budgetNumber';
import { commitBudgetLineQty } from './lineQty';
import { formatMoney } from './format';
import {
  lineBaseQtyState, lineLinkQtyContext, type ScheduleQuantities,
} from './scheduleSync';

/**
 * Sheet formula entry (roadmap 419): the pure half of inline Qty/Rate/X
 * formula editing. The grid overlay and the line dialog share the same
 * evaluator (`evaluateFormula`), globals (`computeBudget`), line context
 * (`lineLinkQtyContext` / `resolveLinePropertyGraph`), rate conversion and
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
  rate: 'SHOOT_DAYS * 500',
  x: '1 + 0.1',
};

export const FORMULA_QTY_NEGATIVE_MESSAGE = QTY_NEGATIVE_MESSAGE;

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
  /** Relative-edit equation rendered inside the inline input box. */
  equation?: { left: string; right: string; result: string };
  /** The evaluated result (or error code/message) shown beside the draft. */
  result: string;
  error?: string;
  /** Useful referenced globals/line quantities (display only). */
  detail?: string;
}

export interface FormulaValidationContext {
  /** Evaluated global symbol table (unknown symbols become #REF! when known). */
  globals?: Record<string, number>;
  /** Errors for globals that exist but failed (propagated, not #REF!). */
  globalErrors?: Record<string, string>;
  /** The edited line id (defaults to line.id). */
  lineId?: string;
  /** The edited line (defaults to its entry in `lines`). */
  line?: BudgetLine;
  /** Every line in the edited line's budget version (refs/cycles). */
  lines?: readonly BudgetLine[];
  /** Live schedule quantities for LINK_QTY and linked targets. */
  quantities?: ScheduleQuantities;
  /** Project for schedule-source validation (LINK_QTY source health). */
  project?: Project;
  /** Precomputed shared line-context state for the edited line. */
  linkQty?: FormulaLinkQtyState;
  /** Friendly labels for line references in preview detail. */
  lineRefLabels?: FormulaLineRefLabelMap;
  /** Budget units for percent-unit Total parity, unit refs in formulas
   *  (`model.budget.units`) and linked unit conversions. When omitted, the
   *  built-in `unit-percent` id is treated as percent. */
  units?: readonly BudgetUnit[];
}

export type FormulaValidationResult =
  // Optional failure fields on the success branch keep property access
  // compiling under this repo's non-strict boolean-union narrowing.
  | { ok: true; normalized: string; value: number; error?: string; code?: string; display?: string }
  | { ok: false; error: string; code?: string; display: string; normalized: string };

interface ResolvedDraft {
  validation: FormulaValidationResult;
  linkState?: FormulaLinkQtyState;
  propertiesByLine?: Map<string, ResolvedLineProperties>;
  editLineId: string;
  draftLine?: BudgetLine;
  expression: string;
}

function linkStateForLine(
  line: BudgetLine,
  ctx: FormulaValidationContext,
  editLineId: string,
  editLine?: BudgetLine,
): FormulaLinkQtyState {
  if (line.id === editLineId && ctx.linkQty !== undefined) return ctx.linkQty;
  if (ctx.project && ctx.quantities) return lineLinkQtyContext(ctx.project, line, ctx.quantities);
  if (line.id === editLineId && editLine && !line.source) return { offer: false, error: '#REF!' };
  return { offer: false, error: '#REF!' };
}

function usesLinkQty(expr: string): boolean {
  return formulaSymbols(expr).some(symbol => symbol.toUpperCase() === LINK_QTY_SYMBOL);
}

/**
 * True only when LINK_QTY itself is the unresolved token: the context is not
 * offered, every other global symbol resolves to a finite value, and every
 * line ref resolves without error. `NOPE + LINK_QTY` and
 * `@missing.Qty + LINK_QTY` keep the generic #REF! message.
 */
function linkQtyIsUnresolvedCause(
  expr: string,
  ctx: FormulaValidationContext,
  linkState: FormulaLinkQtyState | undefined,
  propertiesByLine?: Map<string, ResolvedLineProperties>,
): boolean {
  if (!usesLinkQty(expr) || linkState?.offer) return false;
  const globals = ctx.globals ?? {};
  for (const symbol of formulaSymbols(expr)) {
    const key = symbol.toUpperCase();
    if (key === LINK_QTY_SYMBOL) continue;
    if (ctx.globalErrors && (ctx.globalErrors[key] || ctx.globalErrors[symbol])) return false;
    const value = globals[key] ?? globals[symbol];
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  }
  const lines = ctx.lines && ctx.lines.length > 0 ? ctx.lines : (ctx.line ? [ctx.line] : []);
  for (const ref of formulaLineRefDetails(expr)) {
    if (!ref.property) return false;
    const target = lines.find(line => line.id === ref.lineId) ?? (ctx.line?.id === ref.lineId ? ctx.line : undefined);
    if (!target) return false;
    if (propertiesByLine) {
      const resolved = propertiesByLine.get(ref.lineId)?.[linePropertyKey(ref.property)];
      if (!resolved || resolved.error) return false;
    }
  }
  return true;
}

function fail(code: string | undefined, error: string, display: string, normalized: string): FormulaValidationResult {
  return { ok: false, error, code, display, normalized };
}

function resolveDraft(
  field: FormulaFieldKey,
  rawExpression: string,
  ctx: FormulaValidationContext,
): ResolvedDraft {
  const expression = stripFormulaEntryPrefix(rawExpression);
  const normalized = normalizeFormulaExpression(expression);
  const editLineId = ctx.lineId ?? ctx.line?.id ?? '__draft__';
  const baseLines: BudgetLine[] = ctx.lines && ctx.lines.length > 0
    ? [...ctx.lines]
    : (ctx.line ? [ctx.line] : []);
  const existing = baseLines.find(line => line.id === editLineId) ?? ctx.line;
  const draftBase: BudgetLine = existing ?? {
    id: editLineId, accountId: '', description: '', qty: 0, unit: '',
    rateCents: 0, multiplier: 1, sort: 0,
  };
  const globals = ctx.globals ?? {};

  if (!expression) {
    return {
      validation: { ok: true, normalized: '', value: 0 },
      editLineId,
      draftLine: draftBase,
      expression: '',
    };
  }

  const unknownRef = formulaLineRefDetails(expression).find(ref => !ref.property);
  if (unknownRef) {
    return {
      validation: fail(
        '#REF!',
        `Unknown line property .${unknownRef.rawProperty} — use Qty, Rate, Mult or Total (#REF!).`,
        '#REF!',
        normalized,
      ),
      editLineId,
      draftLine: draftBase,
      expression,
    };
  }

  const formulaField = field === 'x' ? 'multiplierFormula' : field === 'rate' ? 'rateFormula' : 'qtyFormula';
  const propertyKey: LinePropertyKey = field === 'x' ? 'mult' : field;
  const draftLine: BudgetLine = { ...draftBase, [formulaField]: expression };
  const graphLines = baseLines.filter(line => line.id !== editLineId);
  graphLines.push(draftLine);
  const linkFor = (line: BudgetLine) => linkStateForLine(line, ctx, editLineId, draftBase);
  const linkState = linkFor(draftBase);
  const propertiesByLine = resolveLinePropertyGraph({
    lines: graphLines,
    globals,
    globalErrors: ctx.globalErrors,
    linkStateFor: linkFor,
    baseQtyFor: line => lineBaseQtyState(ctx.project, line, ctx.quantities, ctx.units),
    units: ctx.units,
  });
  const resolved = propertiesByLine.get(editLineId)?.[propertyKey];
  if (!resolved) {
    return {
      validation: fail('#REF!', formulaErrorMessage('#REF!'), '#REF!', normalized),
      linkState, propertiesByLine, editLineId, draftLine, expression,
    };
  }
  if (resolved.error) {
    if (resolved.error === '#REF!' && linkQtyIsUnresolvedCause(expression, ctx, linkState, propertiesByLine)) {
      return {
        validation: fail('#REF!', `LINK_QTY needs a valid schedule source on this line (#REF!).`, '#REF!', normalized),
        linkState, propertiesByLine, editLineId, draftLine, expression,
      };
    }
    if (field === 'qty' && resolved.negative) {
      return {
        validation: fail('#VALUE!', FORMULA_QTY_NEGATIVE_MESSAGE, FORMULA_QTY_NEGATIVE_MESSAGE, normalized),
        linkState, propertiesByLine, editLineId, draftLine, expression,
      };
    }
    if (resolved.message) {
      const display = field === 'rate' && resolved.error === '#VALUE!' ? '#VALUE!' : resolved.message;
      return {
        validation: fail(resolved.error, resolved.message, display, normalized),
        linkState, propertiesByLine, editLineId, draftLine, expression,
      };
    }
    return {
      validation: fail(resolved.error, formulaErrorMessage(resolved.error), resolved.error, normalized),
      linkState, propertiesByLine, editLineId, draftLine, expression,
    };
  }
  const value = field === 'rate' ? (resolved.cents ?? 0) : (resolved.value ?? 0);
  return {
    validation: { ok: true, normalized, value },
    linkState, propertiesByLine, editLineId, draftLine, expression,
  };
}

/**
 * Shared pure validation for any line formula draft (grid inline editor,
 * line dialog, commit seam): syntax, unknown symbols, non-finite/rate
 * conversion, negative Qty/X, division by zero, LINK_QTY without a source
 * context, unknown properties and invalid/cyclic line references across any
 * property (Qty/Rate/Mult/Total) or field (Qty/Rate/Mult). Valid zero is
 * accepted. Empty expression is a deliberate clear (ok with value 0).
 */
export function validateFormulaDraft(
  field: FormulaFieldKey,
  rawExpression: string,
  ctx: FormulaValidationContext = {},
): FormulaValidationResult {
  return resolveDraft(field, rawExpression, ctx).validation;
}

function labelOf(
  labels: FormulaLineRefLabelMap | undefined,
  id: string,
  lines: readonly BudgetLine[] | undefined,
  fallback?: BudgetLine,
): string {
  if (labels) {
    const mapGet = (labels as ReadonlyMap<string, string>).get;
    if (typeof mapGet === 'function') {
      const hit = mapGet.call(labels, id);
      if (hit) return hit;
    } else {
      const hit = (labels as Readonly<Record<string, string | undefined>>)[id];
      if (hit) return hit;
    }
  }
  const line = lines?.find(item => item.id === id) ?? (fallback?.id === id ? fallback : undefined);
  return line?.description || id;
}

function evaluatedGlobals(expression: string, globals: Record<string, number>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const symbol of formulaSymbols(expression)) {
    const key = symbol.toUpperCase();
    if (key === LINK_QTY_SYMBOL) continue;
    if (seen.has(key)) continue;
    const value = globals[key] ?? globals[symbol];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    seen.add(key);
    out.push(`${symbol} = ${formatFormulaNumber(value)}`);
  }
  return out;
}

export interface FormulaPreviewContext extends FormulaValidationContext {
  globals: Record<string, number>;
  settings: BudgetSettings;
  currencySymbol?: string;
}

/**
 * Preview a live draft through the SAME validation/evaluation engine and
 * conversion as stored calculation. Rate formulas evaluate in normal major
 * currency units and are converted to cents once with `rateMajorToCents`,
 * then formatted with `formatMoney` — matching the computed line exactly.
 */
export function previewFormulaDraft(
  field: FormulaFieldKey,
  draft: string,
  ctx: FormulaPreviewContext,
): FormulaPreview | null {
  const expression = stripFormulaEntryPrefix(draft);
  if (!expression) return null;
  const resolved = resolveDraft(field, draft, ctx);
  const validation = resolved.validation;

  const detailParts: string[] = [];
  const globalsDetail = evaluatedGlobals(expression, ctx.globals);
  if (globalsDetail.length) detailParts.push(globalsDetail.join(' · '));
  for (const unitId of formulaUnitRefIds(expression)) {
    const unit = findBudgetUnit(ctx.units, unitId);
    if (!unit) {
      detailParts.push(`Missing unit: #REF!`);
      continue;
    }
    if (unit.type !== 'time') {
      detailParts.push(`${unit.name}: not a time unit (#VALUE!)`);
      continue;
    }
    const problem = unitHoursError(unit);
    if (problem) detailParts.push(problem);
    else detailParts.push(`${unit.name} = ${formatFormulaNumber(unit.hours as number)} h`);
  }

  for (const ref of formulaLineRefDetails(expression)) {
    const label = labelOf(ctx.lineRefLabels, ref.lineId, ctx.lines, ctx.line);
    if (!ref.property) {
      detailParts.push(`${label}.${ref.rawProperty}: #REF!`);
      continue;
    }
    const target = resolved.propertiesByLine?.get(ref.lineId)?.[linePropertyKey(ref.property)];
    const displayLabel = ref.property === 'Qty' ? label : `${label}.${ref.property}`;
    if (target?.error) detailParts.push(`${displayLabel}: ${target.error}`);
    else if (target && target.value != null) detailParts.push(`${displayLabel}: ${formatFormulaNumber(target.value)}`);
    else if (!target) detailParts.push(`${displayLabel}: #REF!`);
  }
  if (usesLinkQty(expression) && resolved.linkState?.offer && resolved.linkState.qty != null) {
    const source = resolved.linkState.sourceDescription;
    detailParts.push(`LINK_QTY = ${formatFormulaNumber(resolved.linkState.qty)}${source ? ` (${source})` : ''}`);
  }
  const detail = detailParts.length ? { detail: detailParts.join(' · ') } : {};

  if (!validation.ok) {
    const failure = validation as Extract<FormulaValidationResult, { ok: false }>;
    return { result: failure.display, error: failure.display, ...detail };
  }
  const success = validation as Extract<FormulaValidationResult, { ok: true }>;
  if (field === 'rate') {
    const value = formatMoney(success.value, {
      ...ctx.settings,
      decimals: 2,
      currencySymbol: ctx.currencySymbol || ctx.settings.currencySymbol,
    });
    return { result: value, ...detail };
  }
  return { result: formatFormulaNumber(success.value), ...detail };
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

export interface CommitFormulaOptions extends FormulaValidationContext {
  readOnly?: boolean;
  locked?: boolean;
}

/**
 * The ONE line-formula write seam for the sheet and line dialog. Writes only
 * the formula field, normalized to canonical uppercase symbols (tokenizer-aware
 * — numbers/refs/labels untouched); invalid drafts are refused and return null
 * while keeping the prior expression. Empty expression is a deliberate clear.
 * The backing numeric value/override/source is never touched. Locked/read-only/
 * no-op writes return null.
 */
export function commitFormulaToLine(
  line: BudgetLine,
  field: FormulaFieldKey,
  rawExpression: string,
  options: CommitFormulaOptions = {},
): Partial<BudgetLine> | null {
  if (options.readOnly || options.locked) return null;
  // Fixed-fee deals price by Rate only; Qty and Mult formulas are inactive.
  if (line.fixedFee === true && (field === 'qty' || field === 'x')) return null;
  const expression = stripFormulaEntryPrefix(rawExpression);
  const key = FORMULA_FIELD_KEY[field];
  const prior = String(line[key] ?? '').trim();
  if (!expression) return prior ? { [key]: undefined } : null;
  const { readOnly: _readOnly, locked: _locked, ...validationCtx } = options;
  const validation = validateFormulaDraft(field, expression, {
    ...validationCtx,
    line,
    lineId: validationCtx.lineId ?? line.id,
    lines: validationCtx.lines ?? [line],
  });
  if (!validation.ok) return null;
  const normalized = validation.normalized;
  if (normalized === prior) return null;
  return { [key]: normalized };
}

/**
 * Atomic numeric replacement for a formula cell: clears the formula field and
 * applies the field's normal numeric/pin semantics in ONE partial update,
 * never mutating the input line. Qty uses `commitBudgetLineQty` semantics
 * (linked lines pin via qtyOverride, manual writes qty); Rate is in stored
 * cents and refuses to bypass an existing rateOverride; X validates with the
 * shared multiplier validator. Locked/read-only/invalid return null.
 */
export function replaceFormulaWithNumber(
  line: BudgetLine,
  field: FormulaFieldKey,
  value: number | null,
  options: CommitFormulaOptions = {},
): Partial<BudgetLine> | null {
  if (options.readOnly || options.locked) return null;
  if (value != null && !Number.isFinite(value)) return null;
  if (line.fixedFee === true && (field === 'qty' || field === 'x')) return null;

  if (field === 'qty') {
    if (value == null) return null;
    const cleared: BudgetLine = line.qtyFormula ? { ...line, qtyFormula: undefined } : line;
    const patch = commitBudgetLineQty(cleared, value, options);
    if (!line.qtyFormula) return patch;
    return { ...(patch ?? {}), qtyFormula: undefined };
  }

  if (field === 'rate') {
    // A stored rate override is protected: replacing a formula cannot bypass it.
    if (line.rateOverride != null) return null;
    if (value == null || !Number.isSafeInteger(value)) return null;
    if (!line.rateFormula && line.rateCents === value) return null;
    return {
      ...(line.rateFormula ? { rateFormula: undefined } : {}),
      rateCents: value === 0 ? 0 : value,
    };
  }

  if (value == null || budgetMultiplierValueError(value) !== null) return null;
  const next = value === 0 ? 0 : value;
  if (line.multiplierFormula) {
    return { multiplierFormula: undefined, multiplier: next };
  }
  return commitBudgetLineMultiplier(line, next, options);
}
