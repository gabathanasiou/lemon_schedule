import type { BudgetLine, BudgetUnit } from '../../types';
import {
  CONTEXT_FORMULA_SYMBOLS, FORMULA_FUNCTIONS, SYSTEM_GLOBAL_KEYS,
} from './formula';
import {
  BUDGET_UNIT_IDS, SCHEDULE_SOURCE_UNIT_ID, convertUnitQuantity, findBudgetUnit,
  isFixedFeeUnit, unitHoursError,
  type UnitConversionResult,
} from './unitConversion';

export {
  BUDGET_UNIT_IDS, SCHEDULE_SOURCE_UNIT_ID, convertUnitQuantity, findBudgetUnit,
  isFixedFeeUnit, unitHoursError,
  type UnitConversionResult,
};

/** True for a new fixed-fee deal (charges Rate once; Qty/Mult = 1). Legacy
 *  Flat/Allow lines have no `fixedFee` flag and keep multiplying. */
export function isFixedFeeLine(
  line: Pick<BudgetLine, 'unit' | 'fixedFee'>,
  _units?: readonly Pick<BudgetUnit, 'id' | 'type'>[],
): boolean {
  // The stored flag — not the shared unit's current type — defines a fixed
  // deal. Library type edits are guarded separately; bypassing that guard can
  // never silently reactivate Qty × Mult or flip a fixed deal back to multiplying.
  return line.fixedFee === true;
}

/** The line's conversion when it still targets the line's current unit. */
export function activeLineConversion(
  line: Pick<BudgetLine, 'unit' | 'conversion' | 'source'>,
): { fromUnit: string; toUnit: string } | undefined {
  if (!line.source || !line.conversion) return undefined;
  if (line.conversion.toUnit !== line.unit) return undefined;
  return line.conversion;
}

/** Convert a raw schedule quantity into the line's charged unit (unpinned
 *  converted linked line). Returns an explanatory error when conversion fails. */
export function convertScheduleQuantity(
  qty: number,
  line: Pick<BudgetLine, 'unit' | 'conversion' | 'source'>,
  units: readonly BudgetUnit[] | undefined,
): UnitConversionResult {
  const conversion = activeLineConversion(line);
  if (!conversion) return { ok: true, value: qty };
  return convertUnitQuantity(qty, conversion.fromUnit, conversion.toUnit, units);
}

export interface UnitHoursDependency {
  kind: 'conversion' | 'fringe' | 'formula';
  versionId?: string;
  versionName?: string;
  lineId?: string;
  description: string;
}

export interface UnitHoursDependencySummary {
  count: number;
  items: UnitHoursDependency[];
}

/** Every estimate affected when a unit's hours change (shared Library edit):
 *  explicit line conversions, per-unit fringes based on the unit, and formulas
 *  (globals + line formulas, including inactive/trashed versions) referencing
 *  the unit. Pure read model used by the Library's confirmation dialog. */
export function unitHoursDependencies(
  budget: {
    units?: BudgetUnit[];
    fringes?: { id: string; name: string; calc: string; basisUnit?: string }[];
    globals?: { symbol: string; formula?: string }[];
    versions: { id: string; name: string; lines: BudgetLine[] }[];
    versionTrash?: { version: { id: string; name: string; lines: BudgetLine[] } }[];
  },
  unitId: string,
): UnitHoursDependencySummary {
  const items: UnitHoursDependency[] = [];
  const unitToken = `@${unitId}.Unit`;
  const token = unitToken.toLowerCase();

  for (const fringe of budget.fringes || []) {
    if (fringe.calc === 'fixedPerUnit' && fringe.basisUnit === unitId) {
      items.push({ kind: 'fringe', description: `Fringe “${fringe.name}” is charged per ${findBudgetUnit(budget.units, unitId)?.name || 'unit'}` });
    }
  }
  for (const global of budget.globals || []) {
    const formula = String(global.formula ?? '');
    if (formula.toLowerCase().includes(token)) {
      items.push({ kind: 'formula', description: `Global “${global.symbol}” uses this unit in a formula` });
    }
  }

  const scanVersion = (version: { id: string; name: string; lines: BudgetLine[] }, trashed: boolean) => {
    const label = trashed ? `${version.name} (trash)` : version.name;
    for (const line of version.lines || []) {
      const name = line.description || 'Untitled line';
      let found = false;
      const conversion = line.conversion;
      if (conversion && (conversion.fromUnit === unitId || conversion.toUnit === unitId) && line.source) {
        items.push({ kind: 'conversion', versionId: version.id, versionName: label, lineId: line.id, description: `“${name}” converts its linked quantity in ${label}` });
        found = true;
      }
      if (!found) {
        for (const expr of [line.qtyFormula, line.rateFormula, line.multiplierFormula]) {
          if (String(expr ?? '').toLowerCase().includes(token)) {
            items.push({ kind: 'formula', versionId: version.id, versionName: label, lineId: line.id, description: `“${name}” uses this unit in a formula (${label})` });
            break;
          }
        }
      }
    }
  };
  for (const version of budget.versions || []) scanVersion(version, false);
  for (const item of budget.versionTrash || []) scanVersion(item.version, true);
  return { count: items.length, items };
}

const RESERVED_UNIT_NAMES = new Set<string>([
  ...SYSTEM_GLOBAL_KEYS.map(key => key.toUpperCase()),
  ...CONTEXT_FORMULA_SYMBOLS.map(key => key.toUpperCase()),
  ...FORMULA_FUNCTIONS.map(fn => fn.key.toUpperCase()),
  'HOURS', 'CONVERT', 'CEIL',
]);

/** A unit's display name appears inside HOURS()/CONVERT() and must never
 *  shadow a global, function or reserved symbol. Returns an error or null. */
export function unitNameCollision(
  units: readonly BudgetUnit[],
  globals: readonly { symbol: string }[] | undefined,
  name: string,
  ignoreUnitId?: string,
): string | null {
  const trimmed = name.trim();
  const key = trimmed.toUpperCase();
  if (!key) return 'Enter a unit name.';
  if (RESERVED_UNIT_NAMES.has(key)) return `“${trimmed}” is reserved by a formula function or system value. Choose another name.`;
  if ((globals || []).some(g => g.symbol.trim().toUpperCase() === key)) {
    return `A global already uses “${trimmed}”. Choose another name so formulas stay unambiguous.`;
  }
  if (units.some(unit => unit.id !== ignoreUnitId && unit.name.trim().toUpperCase() === key)) {
    return `Another unit already uses “${trimmed}”.`;
  }
  return null;
}
