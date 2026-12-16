import type { BudgetUnit } from '../../types';

/**
 * Low-level unit identities and the ONE conversion rule (Budget V1 package A,
 * reused by the formula engine). Kept dependency-free so formula.ts and
 * units.ts can both import it without a cycle.
 */

export const BUDGET_UNIT_IDS = {
  day: 'unit-day',
  week: 'unit-week',
  hour: 'unit-hour',
  month: 'unit-month',
  each: 'unit-each',
  flat: 'unit-flat',
  allow: 'unit-allow',
  percent: 'unit-percent',
} as const;

/** Schedule link quantities are counted in production days. */
export const SCHEDULE_SOURCE_UNIT_ID: string = BUDGET_UNIT_IDS.day;

export function findBudgetUnit(units: readonly BudgetUnit[] | undefined, id: string | undefined): BudgetUnit | undefined {
  if (!id) return undefined;
  return (units || []).find(unit => unit.id === id);
}

/** True when the unit's type marks a flat fixed-price unit. When the units
 *  array is unavailable, the built-in Flat/Allow ids are still recognised. */
export function isFixedFeeUnit(unitId: string, units: readonly Pick<BudgetUnit, 'id' | 'type'>[] | undefined): boolean {
  if (units && units.length > 0) {
    const unit = units.find(u => u.id === unitId);
    if (unit) return unit.type === 'flat';
  }
  return unitId === BUDGET_UNIT_IDS.flat || unitId === BUDGET_UNIT_IDS.allow;
}

export interface UnitConversionResult {
  ok: boolean;
  value?: number;
  error?: string;
}

/** Explanation for a unit whose hours cannot drive a time conversion. */
export function unitHoursError(unit: BudgetUnit): string | null {
  if (!Number.isFinite(unit.hours as number)) {
    return `${unit.name} has no hours per unit — set it in Library → Units.`;
  }
  if ((unit.hours as number) <= 0) {
    return `${unit.name} has zero hours per unit — set a positive value in Library → Units.`;
  }
  return null;
}

/**
 * Convert `value` between two library units. Same unit is identity once the
 * unit exists. Different units require two existing time units with positive
 * hours; everything else returns an explanatory error (never 1:1).
 */
export function convertUnitQuantity(
  value: number,
  fromUnitId: string,
  toUnitId: string,
  units: readonly BudgetUnit[] | undefined,
): UnitConversionResult {
  if (!Number.isFinite(value)) return { ok: false, error: 'The quantity is not a finite number.' };
  const from = findBudgetUnit(units, fromUnitId);
  const to = findBudgetUnit(units, toUnitId);
  if (!from) return { ok: false, error: 'The source unit is missing from Library → Units.' };
  if (!to) return { ok: false, error: 'The target unit is missing from Library → Units.' };
  if (from.id === to.id) return { ok: true, value: value === 0 ? 0 : value };
  if (from.type !== 'time' || to.type !== 'time') {
    return {
      ok: false,
      error: `Cannot convert ${from.name} to ${to.name} — only time units have an hours conversion.`,
    };
  }
  const fromError = unitHoursError(from);
  if (fromError) return { ok: false, error: `Cannot convert ${from.name} to ${to.name}: ${fromError}` };
  const toError = unitHoursError(to);
  if (toError) return { ok: false, error: `Cannot convert ${from.name} to ${to.name}: ${toError}` };
  const result = (value * (from.hours as number)) / (to.hours as number);
  if (!Number.isFinite(result)) return { ok: false, error: 'The converted quantity is too large.' };
  return { ok: true, value: result === 0 ? 0 : result };
}

export function conversionValue(result: UnitConversionResult): number | null {
  return result.ok && typeof result.value === 'number' && Number.isFinite(result.value) ? result.value : null;
}
