import type { BudgetLine, Project } from '../../types';
import { computeBudget, flatBudgetLines, type ComputedBudgetLine, type BudgetModel } from './calc';
import { activeLineConversion, convertUnitQuantity, findBudgetUnit, isFixedFeeUnit, SCHEDULE_SOURCE_UNIT_ID } from './units';

/**
 * Package A pricing conversions (pure planners; the UI shows a before/after
 * confirmation and dispatches the returned patch as ONE UPDATE_BUDGET_LINE):
 *  - planFixedFeeConversion: switch an existing line to a fixed-fee deal,
 *    keeping today's line subtotal (before fringes) as the fixed Rate. Stored
 *    Qty/Mult and formulas stay dormant (never silently deleted) and are
 *    disclosed in `impacts`.
 *  - planScheduleUnitConversion: explicitly convert a linked line's schedule
 *    quantity (production days) into the line's time unit. Never inferred.
 */

export interface ConversionSnapshot {
  qty: number;
  rateCents: number;
  multiplier: number;
  localBaseCents: number;
  localFringeCents: number;
  localTotalCents: number;
  baseCents: number;
  fringeCents: number;
  totalCents: number;
  grandTotalCents: number;
}

function snapshot(model: BudgetModel, computed: ComputedBudgetLine): ConversionSnapshot {
  return {
    qty: computed.qty,
    rateCents: computed.rateCents,
    multiplier: computed.multiplier,
    localBaseCents: computed.localBaseCents,
    localFringeCents: computed.localFringeCents,
    localTotalCents: computed.localTotalCents,
    baseCents: computed.baseCents,
    fringeCents: computed.fringeCents,
    totalCents: computed.totalCents,
    grandTotalCents: model.totals.grandTotalCents,
  };
}

function modelWithLinePatch(
  project: Project,
  versionId: string,
  lineId: string,
  patch: Partial<BudgetLine>,
): BudgetModel | null {
  const budget = project.budget;
  if (!budget) return null;
  const versions = budget.versions.map(version => (
    version.id === versionId
      ? { ...version, lines: version.lines.map(line => (line.id === lineId ? { ...line, ...patch, id: line.id } : line)) }
      : version
  ));
  return computeBudget({ ...project, budget: { ...budget, versions } }, { versionId });
}

export interface FixedFeeConversionPlan {
  ok: true;
  lineId: string;
  targetUnitId: string;
  targetUnitName: string;
  currencySymbol: string;
  patch: Partial<BudgetLine>;
  before: ConversionSnapshot;
  after: ConversionSnapshot;
  impacts: {
    linked: boolean;
    pinned: boolean;
    keepsDormantQty: boolean;
    keepsDormantMult: boolean;
    clearsRateFormula: boolean;
    clearsRateFormulaText?: string;
    clearsRateOverride: boolean;
  };
}

export type ScheduleConversionPlan =
  | {
    ok: true;
    lineId: string;
    fromUnitId: string;
    toUnitId: string;
    fromUnitName: string;
    toUnitName: string;
    currencySymbol: string;
    patch: Partial<BudgetLine>;
    before: ConversionSnapshot;
    after: ConversionSnapshot;
  }
  | { ok: false; error: string };

function computedLine(model: BudgetModel | null, lineId: string): ComputedBudgetLine | undefined {
  if (!model) return undefined;
  return flatBudgetLines(model).find(item => item.line.id === lineId);
}

/** Switch a line to a fixed-fee deal (Flat by default, or the current Allow).
 *  The fixed Rate is today's line subtotal before fringes so the line's own
 *  base stays unchanged; percent fringes keep their base. Returns null when
 *  the line/version is missing or already a fixed-fee deal. */
export function planFixedFeeConversion(
  project: Project,
  lineId: string,
  targetUnitId?: string,
  versionId?: string,
): FixedFeeConversionPlan | null {
  const model = computeBudget(project, versionId ? { versionId } : {});
  if (!model) return null;
  const current = computedLine(model, lineId);
  if (!current) return null;
  const line = current.line;
  if (line.fixedFee === true && isFixedFeeUnit(line.unit, model.budget.units)) return null;
  const target = targetUnitId || (line.unit === 'unit-allow' ? 'unit-allow' : 'unit-flat');
  const unit = findBudgetUnit(model.budget.units, target);
  if (!unit || unit.type !== 'flat') return null;
  const fixedRateCents = current.localBaseCents;
  const patch: Partial<BudgetLine> = {
    unit: target,
    fixedFee: true,
    rateCents: fixedRateCents,
    rateFormula: undefined,
    rateOverride: undefined,
  };
  const afterModel = modelWithLinePatch(project, model.version.id, lineId, patch);
  const after = computedLine(afterModel, lineId);
  if (!afterModel || !after) return null;
  return {
    ok: true,
    lineId,
    targetUnitId: target,
    targetUnitName: unit.name,
    currencySymbol: current.currencySymbol,
    patch,
    before: snapshot(model, current),
    after: snapshot(afterModel, after),
    impacts: {
      linked: current.linked,
      pinned: current.pinned,
      keepsDormantQty: line.qtyFormula != null || line.qtyOverride != null || line.source != null,
      keepsDormantMult: line.multiplierFormula != null || line.multiplier !== 1,
      clearsRateFormula: line.rateFormula != null && String(line.rateFormula).trim() !== '',
      clearsRateFormulaText: line.rateFormula,
      clearsRateOverride: line.rateOverride != null,
    },
  };
}

/** Explicitly convert a linked line's schedule quantity into its time unit
 *  (e.g. 5 production days × 10 h ÷ 1 h = 50 Hours). Refuses with an
 *  explanation when the unit is incompatible, missing hours or zero hours. */
export function planScheduleUnitConversion(
  project: Project,
  lineId: string,
  versionId?: string,
  quantities?: import('./scheduleSync').ScheduleQuantities,
): ScheduleConversionPlan {
  const model = computeBudget(project, {
    ...(versionId ? { versionId } : {}),
    ...(quantities ? { quantities } : {}),
  });
  if (!model) return { ok: false, error: 'The budget version is not available.' };
  const current = computedLine(model, lineId);
  if (!current) return { ok: false, error: 'The line is not in this budget version.' };
  const line = current.line;
  if (!line.source) return { ok: false, error: 'Only a linked line can convert its schedule quantity.' };
  if (lineConverts(line)) return { ok: false, error: 'This line already converts its schedule quantity.' };
  const rawQty = current.scheduleQty ?? 0;
  const converted = convertUnitQuantity(rawQty, SCHEDULE_SOURCE_UNIT_ID, line.unit, model.budget.units);
  const fromUnit = findBudgetUnit(model.budget.units, SCHEDULE_SOURCE_UNIT_ID);
  const toUnit = findBudgetUnit(model.budget.units, line.unit);
  if (!converted.ok || converted.value == null) return { ok: false, error: converted.error || 'The conversion is unavailable.' };
  const patch: Partial<BudgetLine> = {
    conversion: { fromUnit: SCHEDULE_SOURCE_UNIT_ID, toUnit: line.unit },
  };
  const afterModel = modelWithLinePatch(project, model.version.id, lineId, patch);
  const after = computedLine(afterModel, lineId);
  if (!afterModel || !after) return { ok: false, error: 'The converted estimate could not be calculated.' };
  return {
    ok: true,
    lineId,
    fromUnitId: SCHEDULE_SOURCE_UNIT_ID,
    toUnitId: line.unit,
    fromUnitName: fromUnit?.name || 'Day',
    toUnitName: toUnit?.name || line.unit,
    currencySymbol: current.currencySymbol,
    patch,
    before: snapshot(model, current),
    after: snapshot(afterModel, after),
  };
}

function lineConverts(line: Pick<BudgetLine, 'source' | 'conversion' | 'unit'>): boolean {
  return activeLineConversion(line) != null;
}

/** Patch that removes an explicit schedule conversion (the charged quantity
 *  follows the raw schedule days again). */
export function removeScheduleConversionPatch(): Partial<BudgetLine> {
  return { conversion: undefined };
}

/** Patch for a manual unit change: clears any explicit conversion targeting a
 *  different unit, and when leaving a fixed-fee flat unit clears fixedFee and
 *  resets the dormant Qty/Mult inputs to 1 so hidden legacy values cannot
 *  suddenly multiply the rate. Linked lines never auto-convert from a label
 *  change; switching TO a flat unit goes through planFixedFeeConversion. */
export function unitChangePatch(
  line: Pick<BudgetLine, 'conversion' | 'fixedFee'>,
  nextUnitId: string,
  units: readonly import('../../types').BudgetUnit[] | undefined,
): Partial<BudgetLine> {
  const patch: Partial<BudgetLine> = { unit: nextUnitId };
  const next = findBudgetUnit(units, nextUnitId);
  const flat = next ? next.type === 'flat' : (nextUnitId === 'unit-flat' || nextUnitId === 'unit-allow');
  if (line.conversion && line.conversion.toUnit !== nextUnitId) patch.conversion = undefined;
  if (!flat) {
    patch.fixedFee = undefined;
    if (line.fixedFee === true) {
      patch.qty = 1;
      patch.multiplier = 1;
      patch.qtyFormula = undefined;
      patch.multiplierFormula = undefined;
    }
  }
  return patch;
}
