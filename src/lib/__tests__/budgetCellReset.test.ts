import { describe, expect, it } from 'vitest';
import type { BudgetLine, BudgetUnit } from '../../types';
import { makeBudgetLine, DEFAULT_BUDGET_UNITS } from '../budget/model';
import {
  BUDGET_DAY_UNIT_ID,
  budgetResetUnitId,
  isBudgetLineResetField,
  planBudgetLineCellReset,
} from '../budget/cellReset';

function line(partial: Partial<BudgetLine> = {}): BudgetLine {
  return makeBudgetLine({
    id: 'line-1',
    accountId: 'acc-1',
    description: 'Camera package',
    qty: 2,
    rateCents: 125000,
    unit: 'unit-flat',
    ...partial,
  });
}

const units = (): BudgetUnit[] => DEFAULT_BUDGET_UNITS.map(unit => ({ ...unit }));

describe('budget single-cell reset defaults (RM-442)', () => {
  it('recognises the editable clear-default fields only', () => {
    for (const key of ['item', 'fringes', 'groups', 'unit', 'rate', 'x']) {
      expect(isBudgetLineResetField(key)).toBe(true);
    }
    for (const key of ['qty', 'cur', 'total', 'disclosure', '']) {
      expect(isBudgetLineResetField(key)).toBe(false);
    }
  });

  it('prefers the canonical Day unit, falling back to the first library unit', () => {
    const library = units();
    expect(budgetResetUnitId(library)).toBe(BUDGET_DAY_UNIT_ID);
    expect(budgetResetUnitId([...library].reverse())).toBe(BUDGET_DAY_UNIT_ID);
    expect(budgetResetUnitId(library.filter(unit => unit.id !== BUDGET_DAY_UNIT_ID)))
      .toBe(library.find(unit => unit.id !== BUDGET_DAY_UNIT_ID)?.id);
    expect(budgetResetUnitId([])).toBeUndefined();
    expect(budgetResetUnitId(undefined)).toBeUndefined();
  });

  it('clears a line description to empty text only', () => {
    expect(planBudgetLineCellReset(line({ description: 'Camera package' }), 'item')).toEqual({ description: '' });
    expect(planBudgetLineCellReset(line({ description: '   ' }), 'item')).toEqual({ description: '' });
    expect(planBudgetLineCellReset(line({ description: '' }), 'item')).toBeNull();
  });

  it('clears Fringes and Groups with empty assignments only', () => {
    const original = line({ fringes: ['f1', 'f2'], groups: ['g1'] });
    expect(planBudgetLineCellReset(original, 'fringes')).toEqual({ fringes: [] });
    expect(planBudgetLineCellReset(original, 'groups')).toEqual({ groups: [] });
    expect(original.fringes).toEqual(['f1', 'f2']);
    expect(original.groups).toEqual(['g1']);
    expect(planBudgetLineCellReset(line({ fringes: [] }), 'fringes')).toBeNull();
    expect(planBudgetLineCellReset(line({ fringes: undefined }), 'fringes')).toBeNull();
    expect(planBudgetLineCellReset(line({ groups: [] }), 'groups')).toBeNull();
    expect(planBudgetLineCellReset(line({ groups: undefined }), 'groups')).toBeNull();
  });

  it('resets Unit to Day, first library unit, or handles a deleted unit', () => {
    const library = units();
    expect(planBudgetLineCellReset(line({ unit: 'unit-flat' }), 'unit', { units: library }))
      .toEqual({ unit: BUDGET_DAY_UNIT_ID });
    // Day deleted: the first remaining library unit (even if Flat is later).
    const noDay = library.filter(unit => unit.id !== BUDGET_DAY_UNIT_ID);
    expect(planBudgetLineCellReset(line({ unit: 'unit-flat' }), 'unit', { units: noDay }))
      .toEqual({ unit: noDay[0].id });
    // A line pointing at a deleted unit resets to the current library default.
    expect(planBudgetLineCellReset(line({ unit: 'unit-deleted' }), 'unit', { units: library }))
      .toEqual({ unit: BUDGET_DAY_UNIT_ID });
    // Already at the default, or no units in the library: no write.
    expect(planBudgetLineCellReset(line({ unit: BUDGET_DAY_UNIT_ID }), 'unit', { units: library })).toBeNull();
    expect(planBudgetLineCellReset(line({ unit: 'unit-flat' }), 'unit', { units: [] })).toBeNull();
    expect(planBudgetLineCellReset(line({ unit: 'unit-flat' }), 'unit')).toBeNull();
  });

  it('resets Rate to 0 and keeps rate overrides protected', () => {
    expect(planBudgetLineCellReset(line({ rateCents: 125000 }), 'rate')).toEqual({ rateCents: 0 });
    expect(planBudgetLineCellReset(line({ rateCents: 0 }), 'rate')).toBeNull();
    expect(planBudgetLineCellReset(line({ rateCents: 125000, rateOverride: 90000 }), 'rate')).toBeNull();
    expect(planBudgetLineCellReset(line({ rateCents: 0, rateOverride: 90000 }), 'rate')).toBeNull();
  });

  it('resets X/Mult to 1', () => {
    expect(planBudgetLineCellReset(line({ multiplier: 1.5 }), 'x')).toEqual({ multiplier: 1 });
    expect(planBudgetLineCellReset(line({ multiplier: 0 }), 'x')).toEqual({ multiplier: 1 });
    expect(planBudgetLineCellReset(line({ multiplier: 1 }), 'x')).toBeNull();
  });

  it('never resets Qty, Currency or unknown columns here, and honours locks', () => {
    for (const key of ['qty', 'cur', 'total', 'missing']) {
      expect(planBudgetLineCellReset(line({ qty: 9 }), key)).toBeNull();
    }
    for (const key of ['item', 'fringes', 'groups', 'unit', 'rate', 'x']) {
      const target = line({
        description: 'Camera', fringes: ['f1'], groups: ['g1'], unit: 'unit-flat',
        rateCents: 100, multiplier: 2,
      });
      expect(planBudgetLineCellReset(target, key, { units: units(), locked: true })).toBeNull();
    }
  });
});
