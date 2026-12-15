import type { BudgetLine, BudgetUnit } from '../../types';

/**
 * Single-cell Delete/Backspace/Clear defaults for editable Budget line cells
 * (roadmap 442). Formula cells keep their formula layer in
 * `InlineGlideTable.resetSingleCell`, and Qty keeps its layered pin/link/manual
 * reset in `BudgetGrid.clearCell`; this module owns the remaining leaf defaults.
 */

/** Canonical library id of the built-in Day unit (`DEFAULT_BUDGET_UNITS`). */
export const BUDGET_DAY_UNIT_ID = 'unit-day';

export const BUDGET_LINE_RESET_FIELDS = ['item', 'fringes', 'groups', 'unit', 'rate', 'x'] as const;
export type BudgetLineResetField = (typeof BUDGET_LINE_RESET_FIELDS)[number];

const RESET_FIELD_SET: ReadonlySet<string> = new Set(BUDGET_LINE_RESET_FIELDS);

export function isBudgetLineResetField(key: string): key is BudgetLineResetField {
  return RESET_FIELD_SET.has(key);
}

export interface BudgetLineCellResetOptions {
  units?: readonly BudgetUnit[];
  /** Locked/read-only versions never write a reset. */
  locked?: boolean;
}

/**
 * Unit a single-cell Delete/Clear resets a line to: Day when the library still
 * has it, otherwise the first library unit. New-line defaults are separate
 * (`makeBudgetLine` still falls back to Flat). Returns undefined for an empty
 * unit library so a clear never writes a dangling id.
 */
export function budgetResetUnitId(units?: readonly BudgetUnit[]): string | undefined {
  const list = units || [];
  if (list.length === 0) return undefined;
  return list.some(unit => unit.id === BUDGET_DAY_UNIT_ID) ? BUDGET_DAY_UNIT_ID : list[0].id;
}

/**
 * Pure reset patch for one line cell. Returns null when nothing changes (the
 * cell is already at its default, the reset is protected, or locked) so callers
 * skip the write and its undo entry. Fringes/Groups only assign empty arrays;
 * a stale/deleted unit id resets to the current library default; a rate
 * override is never cleared here.
 */
export function planBudgetLineCellReset(
  line: BudgetLine,
  colKey: string,
  options: BudgetLineCellResetOptions = {},
): Partial<BudgetLine> | null {
  if (options.locked) return null;
  switch (colKey) {
    case 'item':
      return line.description === '' ? null : { description: '' };
    case 'fringes':
      return (line.fringes?.length ?? 0) === 0 ? null : { fringes: [] };
    case 'groups':
      return (line.groups?.length ?? 0) === 0 ? null : { groups: [] };
    case 'unit': {
      const next = budgetResetUnitId(options.units);
      return next && line.unit !== next ? { unit: next } : null;
    }
    case 'rate':
      if (line.rateOverride != null) return null;
      return line.rateCents === 0 ? null : { rateCents: 0 };
    case 'x':
      return line.multiplier === 1 ? null : { multiplier: 1 };
    default:
      return null;
  }
}
