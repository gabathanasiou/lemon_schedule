import { describe, it, expect } from 'vitest';
import { makeBudgetLine } from '../budget/model';
import type { BudgetSettings } from '../../types';
import {
  commitFormulaToLine,
  formulaFieldErrorCode,
  previewFormulaDraft,
  stripFormulaEntryPrefix,
} from '../budget/formulaEntry';

const settings: BudgetSettings = { currency: 'USD', currencySymbol: '$', decimals: 2 };
const globals = { SHOOT_DAYS: 3, PREP_WEEKS: 2, CREW_DAYS: 12 };

describe('formulaEntry — sheet formula entry (roadmap 419)', () => {
  it('consumes the entry prefix and whitespace without storing it', () => {
    expect(stripFormulaEntryPrefix('=SHOOT_DAYS * 2')).toBe('SHOOT_DAYS * 2');
    expect(stripFormulaEntryPrefix('  =  SHOOT_DAYS  ')).toBe('SHOOT_DAYS');
    expect(stripFormulaEntryPrefix('=')).toBe('');
    expect(stripFormulaEntryPrefix('   ')).toBe('');
  });

  it('previews valid values, valid zero and errors through the existing evaluator + globals', () => {
    expect(previewFormulaDraft('qty', '', { globals, settings })).toBeNull();
    expect(previewFormulaDraft('qty', '=', { globals, settings })).toBeNull();
    expect(previewFormulaDraft('qty', 'SHOOT_DAYS * 2', { globals, settings })).toEqual({
      result: '6',
      detail: 'SHOOT_DAYS = 3',
    });
    const zero = previewFormulaDraft('qty', '1 - 1', { globals, settings });
    expect(zero).toEqual({ result: '0' });
    expect(zero?.error).toBeUndefined();
    const broken = previewFormulaDraft('qty', 'NOPE * 2', { globals, settings });
    expect(broken).toEqual({ result: '#REF!', error: '#REF!' });
    expect(previewFormulaDraft('x', '-1', { globals, settings })?.error).toMatch(/non-negative/);
  });

  it('labels Rate in minor units using the line currency symbol', () => {
    const preview = previewFormulaDraft('rate', 'SHOOT_DAYS * 100', {
      globals,
      settings: { ...settings, currency: 'GBP', currencySymbol: '£' },
      currencySymbol: '£',
    });
    expect(preview?.result).toBe('£3.00');
    expect(preview?.detail).toContain('300 cents (minor units)');
    expect(preview?.detail).toContain('SHOOT_DAYS = 3');
    expect(previewFormulaDraft('rate', 'SHOOT_DAYS * 50', {
      globals,
      settings: { ...settings, currency: 'EUR', currencySymbol: '€' },
      currencySymbol: '€',
    })?.result).toBe('€1.50');
  });

  it('writes only the formula field and never overwrites the backing value', () => {
    const line = makeBudgetLine({
      accountId: 'a1', description: 'Linked pinned', qty: 7, rateCents: 50000, multiplier: 2,
      source: { kind: 'shootDays' }, qtyOverride: 4, rateOverride: 12000,
    });
    expect(commitFormulaToLine(line, 'qty', '=SHOOT_DAYS * 2')).toEqual({ qtyFormula: 'SHOOT_DAYS * 2' });
    expect(commitFormulaToLine(line, 'rate', 'SHOOT_DAYS * 100')).toEqual({ rateFormula: 'SHOOT_DAYS * 100' });
    expect(commitFormulaToLine(line, 'x', '1 + 0.1')).toEqual({ multiplierFormula: '1 + 0.1' });
    // Blank / bare `=` on a numeric line is a no-op (never overwrites it).
    expect(commitFormulaToLine(line, 'qty', '=')).toBeNull();
    expect(commitFormulaToLine(line, 'qty', '')).toBeNull();

    const withFormula = { ...line, qtyFormula: 'SHOOT_DAYS * 2' };
    expect(commitFormulaToLine(withFormula, 'qty', 'SHOOT_DAYS * 2')).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', '=', { readOnly: true })).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', 'SHOOT_DAYS', { locked: true })).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', '')).toEqual({ qtyFormula: undefined });
  });

  it('reads formula error codes from canonical computed errors only', () => {
    expect(formulaFieldErrorCode(['Qty #REF!', 'Rate #DIV/0!', 'X #VALUE!'], 'qty')).toBe('#REF!');
    expect(formulaFieldErrorCode(['Qty #REF!', 'Rate #DIV/0!', 'X #VALUE!'], 'rate')).toBe('#DIV/0!');
    expect(formulaFieldErrorCode(['Qty #REF!', 'Rate #DIV/0!', 'X #VALUE!'], 'x')).toBe('#VALUE!');
    expect(formulaFieldErrorCode(['X Enter a non-negative multiplier'], 'x')).toBeUndefined();
    expect(formulaFieldErrorCode(['Missing FX rate for EUR'], 'rate')).toBeUndefined();
    expect(formulaFieldErrorCode(undefined, 'qty')).toBeUndefined();
  });
});
