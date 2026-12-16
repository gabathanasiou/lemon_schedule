import { describe, it, expect } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { makeBudgetLine, makeExpense } from '../budget/model';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { parseExpensesCsv } from '../budget/expenseCsv';
import {
  formatMoney, isMoneyInputBatchError, isMoneyParseError, parseMoney, parseMoneyInput, parseMoneyInputs,
} from '../budget/format';

function centsOf(input: string | number | null | undefined): number {
  const result = parseMoneyInput(input);
  if (isMoneyParseError(result)) throw new Error(`expected valid money, got error: ${result.error}`);
  if (result.blank) throw new Error('expected a non-blank amount');
  return result.cents;
}

describe('budget money input validation (roadmap 396)', () => {
  it('accepts plain, grouped and decimal conventions as exact integer cents', () => {
    expect(parseMoneyInput('1250')).toEqual({ ok: true, cents: 125000, blank: false });
    expect(parseMoneyInput('12.5')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('12.50')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('12,5')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('12,50')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('1,234.56')).toEqual({ ok: true, cents: 123456, blank: false });
    expect(parseMoneyInput('1.234,56')).toEqual({ ok: true, cents: 123456, blank: false });
    expect(parseMoneyInput('1,234,567')).toEqual({ ok: true, cents: 123456700, blank: false });
    expect(parseMoneyInput('1.234.567')).toEqual({ ok: true, cents: 123456700, blank: false });
    expect(parseMoneyInput('1,234,567.89')).toEqual({ ok: true, cents: 123456789, blank: false });
    expect(parseMoneyInput('.50')).toEqual({ ok: true, cents: 50, blank: false });
  });

  it('accepts currency symbols and surrounding spaces', () => {
    expect(parseMoneyInput('$1,200.50')).toEqual({ ok: true, cents: 120050, blank: false });
    expect(parseMoneyInput('$ 1,200.50')).toEqual({ ok: true, cents: 120050, blank: false });
    expect(parseMoneyInput('€12,50')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('£ 1.234,56')).toEqual({ ok: true, cents: 123456, blank: false });
    expect(parseMoneyInput('12,50 €')).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput('¥1,000.00')).toEqual({ ok: true, cents: 100000, blank: false });
  });

  it('accepts negatives via minus and accounting parentheses', () => {
    expect(parseMoneyInput('-75')).toEqual({ ok: true, cents: -7500, blank: false });
    expect(parseMoneyInput('(300)')).toEqual({ ok: true, cents: -30000, blank: false });
    expect(parseMoneyInput('($1,200.50)')).toEqual({ ok: true, cents: -120050, blank: false });
    expect(parseMoneyInput('-$1,200.00')).toEqual({ ok: true, cents: -120000, blank: false });
    expect(parseMoneyInput('$-1,200.00')).toEqual({ ok: true, cents: -120000, blank: false });
    expect(parseMoneyInput('(1.234,56)')).toEqual({ ok: true, cents: -123456, blank: false });
    expect(parseMoneyInput('(0)')).toEqual({ ok: true, cents: 0, blank: false });
  });

  it('distinguishes blank, zero and optional clear', () => {
    expect(parseMoneyInput('')).toEqual({ ok: true, cents: 0, blank: true });
    expect(parseMoneyInput('   ')).toEqual({ ok: true, cents: 0, blank: true });
    expect(parseMoneyInput(null)).toEqual({ ok: true, cents: 0, blank: true });
    expect(parseMoneyInput(undefined)).toEqual({ ok: true, cents: 0, blank: true });
    expect(parseMoneyInput('0')).toEqual({ ok: true, cents: 0, blank: false });
    expect(parseMoneyInput('0.00')).toEqual({ ok: true, cents: 0, blank: false });
    expect(moneyBlankPolicy('clear')).toEqual({ ok: true, cents: [null, 0] });
    expect(moneyBlankPolicy('zero')).toEqual({ ok: true, cents: [0, 0] });
    expect(moneyBlankPolicy('error')).toMatchObject({ ok: false });
  });

  it('rejects malformed input instead of silently turning it into 0', () => {
    for (const bad of [
      '12O.00', 'O', 'abc', '12,', '12.', '12.34.56', '1,23,456', '1.23.45',
      '12 50', '12.3.4', '$$12', '$12€', '12-3', '-', '+', '()', '(-300)',
      '-(-300)', '(-$300)', '(300', '300)', '12..50', '1,,000', '$', '€',
    ]) {
      const result = parseMoneyInput(bad);
      expect(result.ok, `expected ${JSON.stringify(bad)} to be rejected`).toBe(false);
      if (isMoneyParseError(result)) expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('rejects ambiguous single-separator 3-digit amounts', () => {
    for (const ambiguous of ['1,250', '1.234', '12,345', '12.345', '0.005']) {
      const result = parseMoneyInput(ambiguous);
      expect(result.ok, `expected ${ambiguous} to be ambiguous`).toBe(false);
      if (isMoneyParseError(result)) expect(result.error).toMatch(/Ambiguous/);
    }
  });

  it('rounds half-up at the cent without float drift', () => {
    expect(centsOf('1,234.565')).toBe(123457);
    expect(centsOf('1,234.564')).toBe(123456);
    expect(centsOf('1,000.005')).toBe(100001);
    expect(centsOf('1,000.004')).toBe(100000);
    expect(centsOf('12.3456')).toBe(1235);
    expect(centsOf('12.3444')).toBe(1234);
    expect(centsOf('(1,234.565)')).toBe(-123457);
    expect(centsOf('1,234.500')).toBe(123450);
    // 1.005 is rejected as ambiguous (3 decimals, single dot); both separators are clear.
    expect(parseMoneyInput('1.005').ok).toBe(false);
  });

  it('rejects overflow beyond safe integer cents', () => {
    expect(parseMoneyInput('90071992547409.91')).toEqual({
      ok: true, cents: Number.MAX_SAFE_INTEGER, blank: false,
    });
    for (const tooBig of ['90071992547409.92', '999999999999999999999999', '9'.repeat(40)]) {
      const result = parseMoneyInput(tooBig);
      expect(result.ok, `expected ${tooBig} to overflow`).toBe(false);
      if (isMoneyParseError(result)) expect(result.error).toMatch(/too large/);
    }
    expect(parseMoneyInput(Number.MAX_SAFE_INTEGER + 1).ok).toBe(false);
    expect(parseMoneyInput(Number.NaN).ok).toBe(false);
    expect(parseMoneyInput(Number.POSITIVE_INFINITY).ok).toBe(false);
  });

  it('treats numeric input as integer cents and keeps safe values intact', () => {
    expect(parseMoneyInput(0)).toEqual({ ok: true, cents: 0, blank: false });
    expect(parseMoneyInput(1250)).toEqual({ ok: true, cents: 1250, blank: false });
    expect(parseMoneyInput(-30000)).toEqual({ ok: true, cents: -30000, blank: false });
  });

  it('rejects a mixed batch/paste as a whole and reports every bad entry', () => {
    const result = parseMoneyInputs(['1200', '12O.00', '1.234,56', '1,250', '12,50']);
    expect(result.ok).toBe(false);
    if (isMoneyInputBatchError(result)) {
      expect(result.failures.map(f => f.index)).toEqual([1, 3]);
      expect(result.failures[0]).toMatchObject({ input: '12O.00' });
      expect(result.failures[1]).toMatchObject({ input: '1,250' });
    }
    expect(parseMoneyInputs(['1200', '1.234,56', '12,50'])).toEqual({
      ok: true, cents: [120000, 123456, 1250],
    });
  });

  it('keeps the legacy parseMoney wrapper strict on invalid input', () => {
    expect(parseMoney('$1,200.50')).toBe(120050);
    expect(parseMoney('(300)')).toBe(-30000);
    expect(parseMoney('-75')).toBe(-7500);
    expect(parseMoney('')).toBe(0);
    expect(() => parseMoney('12O.00')).toThrow();
    expect(parseMoney('12,50')).toBe(1250);
  });
});

function moneyBlankPolicy(blank: 'error' | 'clear' | 'zero') {
  return parseMoneyInputs(['', '0'], blank);
}

describe('expense CSV money validation (roadmap 396)', () => {
  function csv(rows: string[]): string {
    return ['Date,Description,Amount', ...rows].join('\n');
  }

  it('parses valid money conventions and explicit zero', () => {
    const project = makeBlankProject('CSV Money');
    const result = parseExpensesCsv(csv([
      '2026-08-01,Screenplay,"$1,200.50"',
      '2026-08-02,Lens,"12,50"',
      '2026-08-03,Refund,(300)',
      '2026-08-04,Zero,0',
    ]), project);
    expect(result.errors).toEqual([]);
    expect(result.expenses.map(e => e.amountCents)).toEqual([120050, 1250, -30000, 0]);
  });

  it('rejects the whole CSV with bad row/cell details before committing', () => {
    const project = makeBlankProject('CSV Bad Money');
    const result = parseExpensesCsv(csv([
      '2026-08-01,Good,1250',
      '2026-08-02,Letter,12O.00',
      '2026-08-03,Ambiguous,"1,250"',
      '2026-08-04,Missing,',
    ]), project);
    expect(result.expenses).toEqual([]);
    expect(result.errors).toHaveLength(3);
    expect(result.errors.map(e => ({ line: e.line, column: e.column, value: e.value }))).toEqual([
      { line: 3, column: 'amount', value: '12O.00' },
      { line: 4, column: 'amount', value: '1,250' },
      { line: 5, column: 'amount', value: '' },
    ]);
    expect(result.errors[0].message).toMatch(/valid amount/);
    expect(result.errors[1].message).toMatch(/Ambiguous/);
    expect(result.errors[2].message).toMatch(/required/);
  });

  it('keeps skipping rows without description or amount', () => {
    const project = makeBlankProject('CSV Skip');
    const result = parseExpensesCsv(csv([
      '2026-08-01,Good,1250',
      '2026-08-02,,500',
      '2026-08-03,,',
    ]), project);
    expect(result.errors).toEqual([]);
    expect(result.expenses).toHaveLength(1);
    expect(result.skipped).toBe(2);
  });
});

describe('corrected money persists through the budget and cost report', () => {
  it('updates a line rate from validated input and totals agree', () => {
    const project = makeBlankProject('Money Round Trip');
    project.budget = templateBudget('blank');
    project.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    project.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const line = makeBudgetLine({ accountId: 'a1', description: 'Set rate', qty: 30, rateCents: 50000, unit: 'unit-each' });
    project.budget.versions[0].lines = [line];

    const parsed = parseMoneyInput('12,50');
    expect(parsed.ok && !parsed.blank).toBe(true);
    if (!parsed.ok || parsed.blank) return;
    const state = reducer({ present: project, past: [], future: [], _batchDepth: 0 }, {
      type: 'UPDATE_BUDGET_LINE',
      payload: { id: line.id, updates: { rateCents: parsed.cents } },
    });
    const updated = state.present;
    const model = computeBudget(updated)!;
    const computed = flatBudgetLines(model)[0];
    expect(computed.line.rateCents).toBe(1250);
    expect(computed.localBaseCents).toBe(37500);
    expect(model.totals.baseCents).toBe(37500);
    expect(formatMoney(computed.localBaseCents, model.settings)).toBe('$375');

    const report = computeCostReport(updated, { budget: model });
    const row = report.categories.flatMap(c => c.accounts).flatMap(a => a.lines).find(l => l.lineId === line.id);
    expect(row?.budgetCents).toBe(37500);
    expect(model.totals.baseCents).toBe(report.totals.budgetCents);
  });

  it('keeps expense amounts intact when another field is edited', () => {
    const project = makeBlankProject('Expense Round Trip');
    const expense = makeExpense({ description: 'Lens', amountCents: 1250 });
    project.expenses = [expense];
    const state = reducer({ present: project, past: [], future: [], _batchDepth: 0 }, {
      type: 'UPDATE_EXPENSE',
      payload: { id: expense.id, updates: { description: 'Lens rental' } },
    });
    expect(state.present.expenses?.[0].amountCents).toBe(1250);
  });
});
