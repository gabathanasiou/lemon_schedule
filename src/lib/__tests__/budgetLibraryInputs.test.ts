import { describe, expect, it } from 'vitest';
import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetUnit,
} from '../../types';
import { makeDefaultBudgetMarkup } from '../budget/model';
import { FORMULA_FUNCTIONS } from '../budget/formula';
import { SYSTEM_GLOBAL_KEYS } from '../budget/scheduleSync';
import {
  commitBudgetCurrencyEdits,
  commitBudgetMarkupEdits,
  commitBudgetFringeEdits,
  commitBudgetGlobalEdits,
  commitBudgetGroupEdits,
  commitBudgetUnitEdits,
  isLibraryCommitError,
  nextGeneratedIdentifier,
  parseLibraryDecimal,
  uniqueGeneratedName,
} from '../budget/libraryInputs';

const baseFringe = (overrides: Partial<BudgetFringe> = {}): BudgetFringe => ({
  id: 'f1', name: 'Payroll', calc: 'percent', percent: 10,
  amountCents: 0, cutoffCents: undefined, posting: 'topsheet', groups: [], ...overrides,
});
const baseGroup = (overrides: Partial<BudgetGroup> = {}): BudgetGroup => ({
  id: 'g1', name: 'Above the Line', color: '#2563eb', inBudget: true, ...overrides,
});
const baseGlobal = (overrides: Partial<BudgetGlobal> = {}): BudgetGlobal => ({
  id: 'gl1', symbol: 'G1', description: 'Days', value: 12, ...overrides,
});
const baseUnit = (overrides: Partial<BudgetUnit> = {}): BudgetUnit => ({
  id: 'u1', name: 'Day', plural: 'Days', type: 'time', hours: 10, ...overrides,
});
const baseCurrency = (overrides: Partial<BudgetCurrency> = {}): BudgetCurrency => ({
  code: 'EUR', symbol: '€', rateToBase: undefined, ...overrides,
});

function expectOk<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (isLibraryCommitError(result)) throw new Error(`expected ok, got: ${result.error}`);
  return result.value;
}

describe('library decimal input validation (roadmap 424)', () => {
  it('accepts plain decimals, zero and negatives where allowed', () => {
    expect(parseLibraryDecimal('12')).toEqual({ ok: true, value: 12, blank: false });
    expect(parseLibraryDecimal(' 12.5 ')).toEqual({ ok: true, value: 12.5, blank: false });
    expect(parseLibraryDecimal('.5')).toEqual({ ok: true, value: 0.5, blank: false });
    expect(parseLibraryDecimal('0.00')).toEqual({ ok: true, value: 0, blank: false });
    expect(parseLibraryDecimal('-3.25')).toEqual({ ok: true, value: -3.25, blank: false });
    expect(parseLibraryDecimal('-0')).toEqual({ ok: true, value: 0, blank: false });
  });

  it('rejects malformed input instead of truncating it to a number', () => {
    for (const bad of ['12abc', '12.3.4', 'abc', 'NaN', 'Infinity', '12,5', '1e3', '12%', '1 2', '--3', '12.', '+3']) {
      const result = parseLibraryDecimal(bad);
      expect(result.ok, `expected ${JSON.stringify(bad)} to be rejected`).toBe(false);
    }
  });

  it('enforces blank, positive and non-negative rules', () => {
    expect(parseLibraryDecimal('')).toMatchObject({ ok: false });
    expect(parseLibraryDecimal('   ', { blank: 'error' })).toMatchObject({ ok: false });
    expect(parseLibraryDecimal('', { blank: 'clear' })).toEqual({ ok: true, value: null, blank: true });
    expect(parseLibraryDecimal('', { blank: 'zero' })).toEqual({ ok: true, value: 0, blank: true });
    expect(parseLibraryDecimal('0', { min: 'positive' })).toMatchObject({ ok: false });
    expect(parseLibraryDecimal('-1', { min: 'positive' })).toMatchObject({ ok: false });
    expect(parseLibraryDecimal('0.85', { min: 'positive' })).toEqual({ ok: true, value: 0.85, blank: false });
    expect(parseLibraryDecimal('-0.1', { min: 'nonNegative' })).toMatchObject({ ok: false });
    expect(parseLibraryDecimal('0', { min: 'nonNegative' })).toEqual({ ok: true, value: 0, blank: false });
  });
});

describe('generated Library identifiers (roadmap 424)', () => {
  it('generates unique default names case-insensitively', () => {
    expect(uniqueGeneratedName('New Group', [])).toBe('New Group');
    expect(uniqueGeneratedName('New Group', ['New Group'])).toBe('New Group 2');
    expect(uniqueGeneratedName('New Group', ['new group', 'NEW GROUP 2'])).toBe('New Group 3');
    expect(uniqueGeneratedName('New Group', ['Another'])).toBe('New Group');
  });

  it('generates the next identifier after the highest without colliding after delete', () => {
    expect(nextGeneratedIdentifier('G', [])).toBe('G1');
    expect(nextGeneratedIdentifier('G', ['G1', 'G2'])).toBe('G3');
    expect(nextGeneratedIdentifier('G', ['G2'])).toBe('G3'); // deleted G1 → never duplicate G2
    expect(nextGeneratedIdentifier('G', ['g2'])).toBe('G3');
    expect(nextGeneratedIdentifier('CUR', ['USD', 'CUR40', 'CUR2'])).toBe('CUR41');
    expect(nextGeneratedIdentifier('CUR', ['USD', 'CUR1'])).toBe('CUR2');
  });
});

describe('fringe commits (roadmap 424)', () => {
  const groups = new Map([['above the line', 'grp-atl'], ['below the line', 'grp-btl']]);

  it('applies every edit on the same row and preserves decimals/zero', () => {
    const fringes = [baseFringe()];
    const next = expectOk(commitBudgetFringeEdits(fringes, [
      { row: 0, colKey: 'name', value: 'Payroll & taxes' },
      { row: 0, colKey: 'calc', value: 'Percent' },
      { row: 0, colKey: 'percent', value: '12.5' },
      { row: 0, colKey: 'amount', value: '123.45' },
      { row: 0, colKey: 'cutoff', value: '2500.50' },
      { row: 0, colKey: 'posting', value: 'Account' },
      { row: 0, colKey: 'groups', value: 'Above the Line, Below the Line' },
    ], groups));
    expect(next[0]).toMatchObject({
      name: 'Payroll & taxes',
      calc: 'percent',
      percent: 12.5,
      amountCents: 12345,
      cutoffCents: 250050,
      posting: 'account',
      groups: ['grp-atl', 'grp-btl'],
    });
    expect(fringes[0].percent).toBe(10); // original untouched

    const zero = expectOk(commitBudgetFringeEdits(fringes, [
      { row: 0, colKey: 'percent', value: '0' },
      { row: 0, colKey: 'amount', value: '0.00' },
      { row: 0, colKey: 'cutoff', value: '' },
    ], groups));
    expect(zero[0]).toMatchObject({ percent: 0, amountCents: 0, cutoffCents: undefined });
  });

  it('rejects malformed percent/money in any cell and changes nothing; blank percent resets to 0', () => {
    const fringes = [baseFringe()];
    for (const bad of ['12abc', 'abc', '12.3.4', 'NaN']) {
      const result = commitBudgetFringeEdits(fringes, [
        { row: 0, colKey: 'name', value: 'Changed' },
        { row: 0, colKey: 'percent', value: bad },
      ], groups);
      expect(result.ok, `expected percent ${JSON.stringify(bad)} rejected`).toBe(false);
      expect(fringes[0].name).toBe('Payroll');
    }
    expect(expectOk(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'percent', value: '' }], groups))[0].percent).toBe(0);
    expect(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'amount', value: '12abc' }], groups).ok).toBe(false);
    expect(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'amount', value: '' }], groups).ok).toBe(false);
    expect(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'cutoff', value: '9x' }], groups).ok).toBe(false);
  });

  it('rejects unknown fringe group names instead of silently dropping groups', () => {
    const fringes = [baseFringe({ groups: ['grp-atl'] })];
    const result = commitBudgetFringeEdits(fringes, [
      { row: 0, colKey: 'name', value: 'Changed' },
      { row: 0, colKey: 'groups', value: 'Above the Line, Ghost Group' },
    ], groups);
    expect(result.ok).toBe(false);
    if (isLibraryCommitError(result)) expect(result.error).toContain('Unknown group “Ghost Group”');
    expect(fringes[0]).toMatchObject({ name: 'Payroll', groups: ['grp-atl'] });
    expect(expectOk(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'groups', value: '' }], groups))[0].groups).toEqual([]);
  });

  it('rejects duplicate fringe names in a rename or batch', () => {
    const fringes = [baseFringe({ id: 'f1', name: 'Payroll' }), baseFringe({ id: 'f2', name: 'Taxes' })];
    expect(commitBudgetFringeEdits(fringes, [{ row: 0, colKey: 'name', value: 'taxes' }], groups).ok).toBe(false);
    expect(commitBudgetFringeEdits(fringes, [
      { row: 0, colKey: 'name', value: 'Same' },
      { row: 1, colKey: 'name', value: 'Same' },
    ], groups).ok).toBe(false);
    const next = expectOk(commitBudgetFringeEdits(fringes, [
      { row: 0, colKey: 'name', value: 'Taxes' },
      { row: 1, colKey: 'name', value: 'Payroll' },
    ], groups));
    expect(next.map(f => f.name)).toEqual(['Taxes', 'Payroll']);
  });
});

describe('group commits (roadmap 424)', () => {
  it('applies multiple edits to one row and rejects duplicate names', () => {
    const groups = [baseGroup(), baseGroup({ id: 'g2', name: 'Below the Line' })];
    const next = expectOk(commitBudgetGroupEdits(groups, [
      { row: 0, colKey: 'name', value: 'ATL' },
      { row: 0, colKey: 'color', value: ' #ff0000 ' },
    ]));
    expect(next[0]).toMatchObject({ name: 'ATL', color: '#ff0000' });
    // Inclusion is per version (package D) — the shared Library edit is refused.
    const sharedInBudget = commitBudgetGroupEdits(groups, [{ row: 0, colKey: 'inBudget', value: 'No' }]);
    expect(sharedInBudget.ok).toBe(false);
    if (isLibraryCommitError(sharedInBudget)) expect(sharedInBudget.error).toMatch(/per budget version/i);
    expect(commitBudgetGroupEdits(groups, [{ row: 0, colKey: 'name', value: 'below the line' }]).ok).toBe(false);
  });
});

describe('global commits (roadmap 424)', () => {
  it('applies description/value edits on one row and preserves decimals/zero/negatives', () => {
    const globals = [baseGlobal()];
    const next = expectOk(commitBudgetGlobalEdits(globals, [
      { row: 0, colKey: 'description', value: 'Shoot days override' },
      { row: 0, colKey: 'value', value: '2.5' },
    ]));
    expect(next[0]).toMatchObject({ symbol: 'G1', description: 'Shoot days override', value: 2.5 });
    expect(expectOk(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: '-0.25' }]))[0].value).toBe(-0.25);
    expect(expectOk(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: '0' }]))[0].value).toBe(0);
  });

  it('rejects raw symbol edits and points to the safe rename action (never silently breaks refs)', () => {
    const globals = [baseGlobal({ id: 'a', symbol: 'DAYS', value: 2 }), baseGlobal({ id: 'b', symbol: 'RENTAL', formula: 'DAYS * 2' })];
    const result = commitBudgetGlobalEdits(globals, [
      { row: 0, colKey: 'symbol', value: 'cal_days' },
      { row: 0, colKey: 'description', value: 'Would change' },
    ]);
    expect(result.ok).toBe(false);
    if (isLibraryCommitError(result)) {
      expect(result.error).toMatch(/RENAME_BUDGET_GLOBAL/);
      expect(result.error).toMatch(/planBudgetGlobalRename/);
      expect(result.error).toContain('Nothing was changed');
    }
    expect(globals[0].symbol).toBe('DAYS');
    expect(globals[1].formula).toBe('DAYS * 2');
  });

  it('rejects malformed values; blank resets to 0 and a number clears the formula in the same edit', () => {
    const globals = [baseGlobal()];
    for (const bad of ['12abc', 'NaN', '1e3']) {
      expect(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: bad }]).ok).toBe(false);
    }
    expect(expectOk(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: '' }]))[0].value).toBe(0);
    const formulaGlobal = baseGlobal({ formula: 'SHOOT_DAYS * 2' });
    const replaced = expectOk(commitBudgetGlobalEdits([formulaGlobal], [
      { row: 0, colKey: 'description', value: 'Changed' },
      { row: 0, colKey: 'value', value: '99' },
    ]));
    expect(replaced[0]).toMatchObject({ description: 'Changed', value: 99, formula: undefined });
    expect(formulaGlobal.formula).toBe('SHOOT_DAYS * 2'); // input untouched
    const desc = expectOk(commitBudgetGlobalEdits([formulaGlobal], [
      { row: 0, colKey: 'description', value: 'Changed' },
    ]));
    expect(desc[0]).toMatchObject({ description: 'Changed', value: 12, formula: 'SHOOT_DAYS * 2' });
  });

  it('accepts number or leading = formula in the value cell and normalizes formula tokens', () => {
    const globals = [baseGlobal({ id: 'a', symbol: 'G1' }), baseGlobal({ id: 'b', symbol: 'RENTAL', value: 0 })];
    const asFormula = expectOk(commitBudgetGlobalEdits(globals, [
      { row: 0, colKey: 'value', value: '=max(shoot_days, 5) + rental' },
    ]));
    expect(asFormula[0]).toMatchObject({ value: 12, formula: 'MAX(SHOOT_DAYS, 5) + RENTAL' });
    const cell = expectOk(commitBudgetGlobalEdits(globals, [
      { row: 1, colKey: 'formula', value: '=shoot_days * 2' },
    ]));
    expect(cell[1].formula).toBe('SHOOT_DAYS * 2');
    expect(expectOk(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: '=7' }]))[0].formula).toBe('7');
    expect(commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'value', value: '=' }]).ok).toBe(false);
  });

  it('rejects formula syntax errors, unknown symbols, cycles and LINK_QTY atomically', () => {
    const globals = [baseGlobal({ id: 'a', symbol: 'A', formula: 'B + 1' }), baseGlobal({ id: 'b', symbol: 'B', formula: '1' })];
    for (const bad of ['NOPE + 1', '2 +', '1 / 0']) {
      const result = commitBudgetGlobalEdits(globals, [
        { row: 0, colKey: 'description', value: 'Would change' },
        { row: 0, colKey: 'formula', value: bad },
      ]);
      expect(result.ok, bad).toBe(false);
      if (isLibraryCommitError(result)) expect(result.error).toContain('Nothing was changed');
    }
    const cycle = commitBudgetGlobalEdits(globals, [{ row: 1, colKey: 'formula', value: 'A + 1' }]);
    expect(cycle.ok).toBe(false);
    if (isLibraryCommitError(cycle)) expect(cycle.error).toMatch(/Circular reference/i);
    const linkQty = commitBudgetGlobalEdits(globals, [{ row: 1, colKey: 'formula', value: 'LINK_QTY + 1' }]);
    expect(linkQty.ok).toBe(false);
    if (isLibraryCommitError(linkQty)) expect(linkQty.error).toContain('LINK_QTY');
    // A symbol rename is never applied through the grid-edit path.
    const renameBreak = commitBudgetGlobalEdits(globals, [{ row: 1, colKey: 'symbol', value: 'C' }]);
    expect(renameBreak.ok).toBe(false);
    if (isLibraryCommitError(renameBreak)) expect(renameBreak.error).toMatch(/RENAME_BUDGET_GLOBAL/);
    expect(globals[0].formula).toBe('B + 1');
    expect(globals[1].symbol).toBe('B');
  });

  it('rejects every edit to system rows (read-only)', () => {
    const globals = [baseGlobal({ id: 'sys', symbol: 'SHOOT_DAYS', value: 0, system: true }), baseGlobal({ id: 'g', symbol: 'G1' })];
    for (const colKey of ['symbol', 'description', 'value', 'formula']) {
      const result = commitBudgetGlobalEdits(globals, [{ row: 0, colKey, value: '1' }]);
      expect(result.ok, colKey).toBe(false);
      if (isLibraryCommitError(result)) expect(result.error).toMatch(/system values are read-only/i);
    }
    // Symbol collision with a system key on a project row is still reserved.
    expect(commitBudgetGlobalEdits(globals, [{ row: 1, colKey: 'symbol', value: 'shoot_days' }]).ok).toBe(false);
  });

  it('rejects duplicate symbols (case-insensitive) in a rename or multi-row batch', () => {
    const globals = [baseGlobal({ id: 'a', symbol: 'G1' }), baseGlobal({ id: 'b', symbol: 'G2' })];
    const dup = commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'symbol', value: 'g2' }]);
    expect(dup.ok).toBe(false);
    if (isLibraryCommitError(dup)) expect(dup.error).toMatch(/already uses this symbol/i);
    expect(commitBudgetGlobalEdits(globals, [
      { row: 0, colKey: 'symbol', value: 'SAME' },
      { row: 1, colKey: 'symbol', value: 'same' },
    ]).ok).toBe(false);
  });

  it('validates global symbols against the formula registry (blank, malformed, reserved, LINK_QTY)', () => {
    const globals = [baseGlobal()];
    for (const bad of ['', '   ', '1ABC', 'G-1', 'A B', 'G.1', 'GHOST!']) {
      const result = commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'symbol', value: bad }]);
      expect(result.ok, JSON.stringify(bad)).toBe(false);
    }
    const reservedNames = [...SYSTEM_GLOBAL_KEYS, ...FORMULA_FUNCTIONS.map(fn => fn.key), 'LINK_QTY'];
    for (const name of reservedNames) {
      for (const reserved of [name, name.toLowerCase()]) {
        const result = commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'symbol', value: reserved }]);
        expect(result.ok, reserved).toBe(false);
        if (isLibraryCommitError(result)) expect(result.error).toMatch(/reserved/i);
      }
    }
    // Well-formed names still go through the safe rename action, not this path.
    const renamed = commitBudgetGlobalEdits(globals, [{ row: 0, colKey: 'symbol', value: '_custom_2' }]);
    expect(renamed.ok).toBe(false);
    if (isLibraryCommitError(renamed)) expect(renamed.error).toMatch(/RENAME_BUDGET_GLOBAL/);
    expect(globals[0].symbol).toBe('G1');
  });
});

describe('unit commits (roadmap 424)', () => {
  it('applies all edits to one row and preserves decimal/zero hours', () => {
    const units = [baseUnit()];
    const next = expectOk(commitBudgetUnitEdits(units, [
      { row: 0, colKey: 'name', value: 'Shift' },
      { row: 0, colKey: 'plural', value: 'Shifts' },
      { row: 0, colKey: 'type', value: 'Time' },
      { row: 0, colKey: 'hours', value: '7.5' },
    ]));
    expect(next[0]).toMatchObject({ name: 'Shift', plural: 'Shifts', type: 'time', hours: 7.5 });
    expect(expectOk(commitBudgetUnitEdits(units, [{ row: 0, colKey: 'hours', value: '0' }]))[0].hours).toBe(0);
    expect(expectOk(commitBudgetUnitEdits(units, [{ row: 0, colKey: 'hours', value: '' }]))[0].hours).toBeUndefined();
  });

  it('rejects malformed/negative hours and duplicate names', () => {
    const units = [baseUnit(), baseUnit({ id: 'u2', name: 'Hour', plural: 'Hours', hours: 1 })];
    for (const bad of ['8h', 'NaN', 'abc', '-2', '1.2.3']) {
      expect(commitBudgetUnitEdits(units, [{ row: 0, colKey: 'hours', value: bad }]).ok, bad).toBe(false);
    }
    expect(commitBudgetUnitEdits(units, [{ row: 0, colKey: 'name', value: 'hour' }]).ok).toBe(false);
  });
});

describe('currency commits (roadmap 424)', () => {
  it('applies symbol and rate edits on the same row and preserves decimals', () => {
    const currencies = [baseCurrency()];
    const next = expectOk(commitBudgetCurrencyEdits(currencies, [
      { row: 0, colKey: 'symbol', value: ' € ' },
      { row: 0, colKey: 'rate', value: '0.85' },
    ]));
    expect(next[0]).toEqual({ code: 'EUR', symbol: '€', rateToBase: 0.85 });
    expect(expectOk(commitBudgetCurrencyEdits(currencies, [{ row: 0, colKey: 'rate', value: '' }]))[0].rateToBase).toBeUndefined();
  });

  it('rejects malformed/non-positive rates in a mixed batch and changes nothing', () => {
    const currencies = [baseCurrency(), baseCurrency({ code: 'GBP', symbol: '£', rateToBase: 1.25 })];
    for (const bad of ['12abc', 'NaN', '0', '-0.5', '1e2', '0.8.1']) {
      const result = commitBudgetCurrencyEdits(currencies, [
        { row: 0, colKey: 'symbol', value: '£' },
        { row: 0, colKey: 'rate', value: bad },
        { row: 1, colKey: 'rate', value: '1.5' },
      ]);
      expect(result.ok, bad).toBe(false);
      expect(currencies[0].symbol).toBe('€');
      expect(currencies[1].rateToBase).toBe(1.25);
    }
  });
});

it('applies markup batches in displayed order, stores cents and rejects partial writes', () => {
  const rows = [makeDefaultBudgetMarkup(5), makeDefaultBudgetMarkup(1)];
  const edits = [
    { row: 0, colKey: 'calc', value: 'Flat' },
    { row: 0, colKey: 'rate', value: '10.25' },
    { row: 1, colKey: 'treatment', value: 'Estimated incentive' },
    { row: 1, colKey: 'rate', value: '2.5%' },
    { row: 1, colKey: 'basis', value: 'Base cost only' },
  ];
  expect(commitBudgetMarkupEdits(rows, edits)).toMatchObject({ ok: true, value: [
    { id: rows[0].id, kind: 'credit', estimatedIncentive: true, percent: 2.5, marksUp: 'base' },
    { id: rows[1].id, calc: 'flat', amountCents: 1025 },
  ] });
  expect(commitBudgetMarkupEdits(rows, [...edits, { row: 0, colKey: 'rate', value: 'oops' }]).ok).toBe(false);
  expect(rows[1].calc).toBe('percent');
});
