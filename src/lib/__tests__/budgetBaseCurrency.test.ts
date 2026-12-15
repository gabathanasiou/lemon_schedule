import { describe, expect, it } from 'vitest';
import type { BudgetCurrency, BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer, type State } from '../../store/reducer';
import { computeBudget } from '../budget/calc';
import {
  activeBudgetVersion, currencySymbolFor, DEFAULT_BUDGET_CURRENCIES, DEFAULT_BUDGET_SETTINGS,
  defaultCurrenciesForBase, makeBlankBudget, makeBudgetLine, migrateBudget,
} from '../budget/model';
import { templateBudget } from '../budget/templates';
import {
  describeBaseCurrencySwitch, planBaseCurrencySwitch,
} from '../budget/currencySwitch';

function blankBudgetProject(base: string, symbol?: string): Project {
  const p = makeBlankProject('Base Currency');
  p.budget = templateBudget('blank', {
    currency: base,
    currencySymbol: symbol ?? currencySymbolFor(base, DEFAULT_BUDGET_CURRENCIES),
  });
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function stateOf(p: Project): State {
  return { past: [], present: p, future: [], _batchDepth: 0 } as State;
}

function rateOf(currencies: BudgetCurrency[], code: string): number | undefined {
  return currencies.find(c => c.code.toUpperCase() === code.toUpperCase())?.rateToBase;
}

describe('base currency templates and migration (RM-423)', () => {
  it('defaults only the chosen base to parity in templates and blank budgets', () => {
    const gbp = templateBudget('feature', { currency: 'GBP', currencySymbol: '£' });
    expect(rateOf(gbp.currencies, 'GBP')).toBe(1);
    expect(rateOf(gbp.currencies, 'USD')).toBeUndefined();
    expect(rateOf(gbp.currencies, 'EUR')).toBeUndefined();

    const eur = templateBudget('blank', { currency: 'EUR', currencySymbol: '€' });
    expect(rateOf(eur.currencies, 'EUR')).toBe(1);
    expect(rateOf(eur.currencies, 'USD')).toBeUndefined();

    const cad = makeBlankBudget('v01', {
      settings: { ...DEFAULT_BUDGET_SETTINGS, currency: 'CAD', currencySymbol: 'CA$' },
    });
    expect(rateOf(cad.currencies, 'CAD')).toBe(1);
    expect(rateOf(cad.currencies, 'USD')).toBeUndefined();
    const options = defaultCurrenciesForBase('CAD');
    expect(rateOf(options, 'CAD')).toBe(1);
    expect(rateOf(options, 'USD')).toBeUndefined();
  });

  it('migrates missing currency rows using the saved base and never guesses old USD=1 rates', () => {
    const p = blankBudgetProject('GBP');
    p.budget!.currencies = [{ code: 'GBP', symbol: '£', rateToBase: 1 }];
    expect(migrateBudget(p)).toBe(true);
    expect(rateOf(p.budget!.currencies, 'GBP')).toBe(1);
    expect(rateOf(p.budget!.currencies, 'USD')).toBeUndefined();
    expect(rateOf(p.budget!.currencies, 'EUR')).toBeUndefined();
    expect(migrateBudget(p)).toBe(false);

    // A legacy GBP budget that inherited USD=1 keeps that saved row untouched.
    const legacy = blankBudgetProject('GBP');
    legacy.budget!.currencies = DEFAULT_BUDGET_CURRENCIES.map(c => (
      c.code === 'GBP' ? { code: 'GBP', symbol: '£' } : { ...c }
    ));
    migrateBudget(legacy);
    expect(rateOf(legacy.budget!.currencies, 'USD')).toBe(1);
    expect(rateOf(legacy.budget!.currencies, 'GBP')).toBe(1);

    const missing = blankBudgetProject('EUR');
    delete (missing.budget as unknown as { currencies?: BudgetCurrency[] }).currencies;
    expect(migrateBudget(missing)).toBe(true);
    expect(rateOf(missing.budget!.currencies, 'EUR')).toBe(1);
    expect(rateOf(missing.budget!.currencies, 'USD')).toBeUndefined();
  });

  it('a GBP template warns on a USD line instead of converting 1:1; explicit parity still works', () => {
    const p = blankBudgetProject('GBP');
    addLine(p, { accountId: 'a1', qty: 1, rateCents: 10000, currency: 'USD' });
    let model = computeBudget(p)!;
    let line = model.categories[0].accounts[0].lines[0];
    expect(line.currency).toBe('USD');
    expect(line.baseCents).toBe(0);
    expect(line.errors.some(e => /Missing FX rate for USD/.test(e))).toBe(true);

    p.budget!.currencies = p.budget!.currencies.map(c => (
      c.code === 'USD' ? { ...c, rateToBase: 1 } : c
    ));
    model = computeBudget(p)!;
    line = model.categories[0].accounts[0].lines[0];
    expect(line.baseCents).toBe(10000);
    expect(line.errors.some(e => /Missing FX rate/.test(e))).toBe(false);
  });
});

describe('base currency switch planning and messaging (RM-423)', () => {
  const sourceCurrencies: BudgetCurrency[] = [
    { code: 'USD', symbol: '$', rateToBase: 1 },
    { code: 'EUR', symbol: '€', rateToBase: 1.2 },
    { code: 'GBP', symbol: '£', rateToBase: 1.5 },
    { code: 'JPY', symbol: '¥' },
  ];

  function sampleLines(): BudgetLine[] {
    return [
      makeBudgetLine({ accountId: 'a1', rateCents: 10000 }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'USD' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'GBP' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'JPY' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'GBP', fxRate: 2 }),
    ];
  }

  it('rebases every valid foreign rate from the saved cross and leaves line amounts alone', () => {
    const lines = sampleLines();
    const before = JSON.stringify({ sourceCurrencies, lines });
    const plan = planBaseCurrencySwitch(sourceCurrencies, lines, 'USD', 'EUR');
    expect(JSON.stringify({ sourceCurrencies, lines })).toBe(before);
    expect(plan.crossRate).toBe(1.2);
    expect(plan.toSymbol).toBe('€');
    expect(rateOf(plan.currencies, 'EUR')).toBe(1);
    expect(rateOf(plan.currencies, 'USD')).toBe(1 / 1.2);
    expect(rateOf(plan.currencies, 'GBP')).toBe(1.25);
    expect(rateOf(plan.currencies, 'JPY')).toBeUndefined();
    expect(plan.cleared).toEqual([]);
    expect(plan.impact).toEqual({
      totalLines: 5,
      unassignedLines: 1,
      oldBaseLines: 1,
      newBaseLines: 0,
      foreignLines: 3,
      perLineFxOverrides: 1,
      missingRateLines: 1,
    });
    const message = describeBaseCurrencySwitch(plan);
    expect(message).toContain('Line amounts are not converted.');
    expect(message).toContain('1 EUR = 1.2 USD');
    expect(message).toContain('All versions (5 lines): 1 unassigned → EUR, 1 in USD, 3 other currency.');
    expect(message).toContain('1 line with per-line FX kept as entered.');
    expect(message).toContain('1 line will show “Missing FX rate” (count 0).');
  });

  it('clears stale foreign rates when the new base has no usable saved cross', () => {
    const lines = [
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'USD' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'EUR' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'GBP' }),
    ];
    const noCross: BudgetCurrency[] = [
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'EUR', symbol: '€', rateToBase: 1.2 },
      { code: 'GBP', symbol: '£' },
      { code: 'JPY', symbol: '¥' },
    ];
    const plan = planBaseCurrencySwitch(noCross, lines, 'USD', 'GBP');
    expect(plan.crossRate).toBeNull();
    expect(rateOf(plan.currencies, 'GBP')).toBe(1);
    expect(rateOf(plan.currencies, 'USD')).toBeUndefined();
    expect(rateOf(plan.currencies, 'EUR')).toBeUndefined();
    expect(rateOf(plan.currencies, 'JPY')).toBeUndefined();
    expect(plan.cleared).toEqual(['USD', 'EUR']);
    expect(plan.impact.missingRateLines).toBe(2);
    const message = describeBaseCurrencySwitch(plan);
    expect(message).toContain('No usable saved GBP rate, so 2 FX rates will be cleared; GBP becomes 1.');
    expect(message).toContain('All versions (3 lines): 1 in USD, 1 already in GBP, 1 other currency.');
    expect(message).not.toContain('USD, EUR');
    expect(message).toContain('2 lines will show “Missing FX rate” (count 0).');

    const invalidCross = planBaseCurrencySwitch([
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'EUR', symbol: '€', rateToBase: 1.2 },
      { code: 'GBP', symbol: '£', rateToBase: 0 },
    ], [], 'USD', 'GBP');
    expect(invalidCross.crossRate).toBeNull();
    expect(rateOf(invalidCross.currencies, 'GBP')).toBe(1);
    expect(rateOf(invalidCross.currencies, 'EUR')).toBeUndefined();
  });

  it('warns when the saved cross is exactly 1 so a legacy placeholder is not taken silently', () => {
    const legacy = [
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'EUR', symbol: '€', rateToBase: 1.2 },
      { code: 'GBP', symbol: '£', rateToBase: 1 },
    ];
    const plan = planBaseCurrencySwitch(legacy, [], 'USD', 'GBP');
    expect(plan.crossRate).toBe(1);
    expect(rateOf(plan.currencies, 'GBP')).toBe(1);
    expect(rateOf(plan.currencies, 'USD')).toBe(1);
    expect(rateOf(plan.currencies, 'EUR')).toBe(1.2);
    const message = describeBaseCurrencySwitch(plan);
    expect(message).toContain('GBP is saved at 1 USD — cancel if that is an old placeholder, not an intentional parity.');
    expect(message).toContain('No budget lines use these currencies yet.');
  });

  it('treats the old base as implicitly worth 1 even when its saved rate is blank or invalid', () => {
    const base = { code: 'USD', symbol: '$' };
    const others: BudgetCurrency[] = [
      { code: 'EUR', symbol: '€', rateToBase: 1.2 },
      { code: 'GBP', symbol: '£', rateToBase: 1.5 },
    ];
    for (const usd of [
      { ...base },
      { ...base, rateToBase: 0 },
      { ...base, rateToBase: -2 },
      { ...base, rateToBase: Number.NaN },
    ]) {
      const plan = planBaseCurrencySwitch([usd, ...others], [], 'USD', 'EUR');
      expect(plan.crossRate).toBe(1.2);
      expect(rateOf(plan.currencies, 'USD')).toBe(1 / 1.2);
      expect(rateOf(plan.currencies, 'GBP')).toBe(1.25);
      expect(plan.cleared).toEqual([]);
    }
  });

  it('never rounds derived rates or stores nonfinite results', () => {
    const plan = planBaseCurrencySwitch([
      { code: 'USD', symbol: '$', rateToBase: 1 },
      { code: 'EUR', symbol: '€', rateToBase: 1e-300 },
      { code: 'GBP', symbol: '£', rateToBase: 1e308 },
    ], [], 'USD', 'EUR');
    expect(plan.crossRate).toBe(1e-300);
    expect(rateOf(plan.currencies, 'EUR')).toBe(1);
    expect(rateOf(plan.currencies, 'USD')).toBe(1 / 1e-300);
    expect(rateOf(plan.currencies, 'GBP')).toBeUndefined();
    expect(plan.cleared).toEqual(['GBP']);

    const precise = planBaseCurrencySwitch(sourceCurrencies, [], 'USD', 'EUR');
    expect(rateOf(precise.currencies, 'USD')).toBe(1 / 1.2);
    expect(rateOf(precise.currencies, 'USD')).not.toBe(0.833333);
  });

  it('reports explicit new-base lines separately from old-base and other foreign lines', () => {
    const plan = planBaseCurrencySwitch(sourceCurrencies, [
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'EUR' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'USD' }),
      makeBudgetLine({ accountId: 'a1', rateCents: 10000, currency: 'GBP' }),
    ], 'USD', 'EUR');
    expect(plan.impact.oldBaseLines).toBe(1);
    expect(plan.impact.newBaseLines).toBe(1);
    expect(plan.impact.foreignLines).toBe(1);
    expect(plan.impact.missingRateLines).toBe(0);
    const message = describeBaseCurrencySwitch(plan);
    expect(message).toContain('All versions (3 lines): 1 in USD, 1 already in EUR, 1 other currency.');
  });
});

describe('base currency store guards (RM-423)', () => {
  function setup() {
    const p = blankBudgetProject('USD', '$');
    p.budget!.settings.ratesSyncedAt = '2026-12-01T10:00:00.000Z';
    p.budget!.currencies = p.budget!.currencies.map(c => (
      c.code === 'EUR' ? { ...c, rateToBase: 1.2 }
        : c.code === 'GBP' ? { ...c, rateToBase: 1.5 } : c
    ));
    const line = addLine(p, { accountId: 'a1', qty: 2, rateCents: 5000 });
    return { p, line, state: stateOf(p) };
  }

  it('rebases rates and clears synced stamp in ONE action, undo restores both, lines stay untouched', () => {
    const { p, line, state } = setup();
    const next = reducer(state, {
      type: 'UPDATE_BUDGET_SETTINGS',
      payload: { currency: 'EUR', currencySymbol: '€' },
    });
    const budget = next.present.budget!;
    expect(budget.settings.currency).toBe('EUR');
    expect(budget.settings.currencySymbol).toBe('€');
    expect(budget.settings.ratesSyncedAt).toBeUndefined();
    expect(rateOf(budget.currencies, 'EUR')).toBe(1);
    expect(rateOf(budget.currencies, 'USD')).toBe(1 / 1.2);
    expect(rateOf(budget.currencies, 'GBP')).toBe(1.25);
    expect(budget.versions[0].lines[0]).toEqual(line);
    expect(budget.versions[0].lines[0]).toBe(p.budget!.versions[0].lines[0]);

    const undone = reducer(next, { type: 'UNDO' });
    expect(undone.present.budget!.settings.currency).toBe('USD');
    expect(undone.present.budget!.settings.currencySymbol).toBe('$');
    expect(undone.present.budget!.settings.ratesSyncedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(rateOf(undone.present.budget!.currencies, 'USD')).toBe(1);
    expect(rateOf(undone.present.budget!.currencies, 'EUR')).toBe(1.2);
  });

  it('clears foreign rates in the reducer when the cross is unavailable', () => {
    const { state } = setup();
    const next = reducer(state, {
      type: 'UPDATE_BUDGET_SETTINGS',
      payload: { currency: 'JPY', currencySymbol: '¥' },
    });
    const budget = next.present.budget!;
    expect(budget.settings.currency).toBe('JPY');
    expect(rateOf(budget.currencies, 'JPY')).toBe(1);
    expect(rateOf(budget.currencies, 'USD')).toBeUndefined();
    expect(rateOf(budget.currencies, 'EUR')).toBeUndefined();
    expect(rateOf(budget.currencies, 'GBP')).toBeUndefined();
    expect(budget.settings.ratesSyncedAt).toBeUndefined();
  });

  it('refuses base switches on a locked version and leaves other settings on the same base intact', () => {
    const { p, state } = setup();
    const versionId = p.budget!.activeVersionId;
    const locked = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: {} } });
    expect(reducer(locked, {
      type: 'UPDATE_BUDGET_SETTINGS',
      payload: { currency: 'EUR', currencySymbol: '€' },
    })).toBe(locked);
    expect(reducer(locked, {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'currencies', value: p.budget!.currencies.map(c => (c.code === 'EUR' ? { ...c, rateToBase: 2 } : c)) },
    })).toBe(locked);

    const decimals = reducer(state, { type: 'UPDATE_BUDGET_SETTINGS', payload: { decimals: 2 } });
    expect(decimals.present.budget!.settings.decimals).toBe(2);
    expect(decimals.present.budget!.settings.currency).toBe('USD');
    expect(decimals.present.budget!.settings.ratesSyncedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(rateOf(decimals.present.budget!.currencies, 'EUR')).toBe(1.2);
  });

  it('refuses deleting the active base/last currency or moving the base rate away from 1', () => {
    const { p, state } = setup();
    const baseRemoved = p.budget!.currencies.filter(c => c.code !== 'USD');
    expect(reducer(state, {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'currencies', value: baseRemoved },
    })).toBe(state);
    expect(reducer(state, {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'currencies', value: [] },
    })).toBe(state);

    for (const badRate of [1.2, 0, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      const spoiled = p.budget!.currencies.map(c => (c.code === 'USD' ? { ...c, rateToBase: badRate } : c));
      expect(reducer(state, {
        type: 'SET_BUDGET_LIBRARY',
        payload: { key: 'currencies', value: spoiled },
      }), `expected base rate ${String(badRate)} to be refused`).toBe(state);
    }

    const symbolOnly = p.budget!.currencies.map(c => (c.code === 'USD' ? { ...c, symbol: 'US$' } : c));
    const symbolAllowed = reducer(state, {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'currencies', value: symbolOnly },
    });
    expect(symbolAllowed).not.toBe(state);
    expect(rateOf(symbolAllowed.present.budget!.currencies, 'USD')).toBe(1);
    expect(symbolAllowed.present.budget!.currencies.find(c => c.code === 'USD')?.symbol).toBe('US$');

    const foreignRemoved = p.budget!.currencies.filter(c => c.code !== 'EUR');
    const allowed = reducer(state, {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'currencies', value: foreignRemoved },
    });
    expect(allowed).not.toBe(state);
    expect(rateOf(allowed.present.budget!.currencies, 'USD')).toBe(1);
    expect(allowed.present.budget!.currencies.some(c => c.code === 'EUR')).toBe(false);
  });
});
