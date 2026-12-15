import { describe, it, expect } from 'vitest';
import type { BudgetLine } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { makeBudgetLine } from '../budget/model';
import { computeBudget } from '../budget/calc';
import { budgetQtyState } from '../budget/lineQty';
import {
  activeFormulaFields,
  classifyLineErrorTab,
  deriveLineDialogBadges,
  deriveLineDialogErrors,
  deriveLineSummaryChips,
  formatLineFieldError,
  lineQtyModeLabel,
  type LineDialogBadgeInput,
} from '../budget/lineDialog';
import { nodeRollupMetrics } from '../budget/nodeDialog';

function baseLine(partial: Partial<BudgetLine> = {}): BudgetLine {
  return makeBudgetLine({
    accountId: 'a1',
    description: 'Test line',
    qty: 2,
    rateCents: 50000,
    unit: 'unit-day',
    ...partial,
  });
}

function input(overrides: Partial<LineDialogBadgeInput> = {}): LineDialogBadgeInput {
  const line = overrides.line ?? baseLine({});
  return {
    line,
    errors: overrides.errors ?? [],
    qtyState: overrides.qtyState ?? null,
    selectedFringeCount: overrides.selectedFringeCount,
    selectedGroupCount: overrides.selectedGroupCount,
    fieldErrors: overrides.fieldErrors,
  };
}

describe('budget line dialog badge derivation (roadmap 408)', () => {
  it('lists active formula fields in Qty/Rate/X order', () => {
    expect(activeFormulaFields(baseLine({}))).toEqual([]);
    expect(activeFormulaFields(baseLine({ multiplierFormula: '2', qtyFormula: '3', rateFormula: '4' })))
      .toEqual(['Qty', 'Rate', 'X']);
  });

  it('routes computed error messages to the tab that owns the fix', () => {
    expect(classifyLineErrorTab('Qty #REF!')).toBe('formulas');
    expect(classifyLineErrorTab('Rate #VALUE!')).toBe('formulas');
    expect(classifyLineErrorTab('X #DIV/0!')).toBe('formulas');
    expect(classifyLineErrorTab('Missing FX rate for EUR')).toBe('general');
    expect(classifyLineErrorTab('Linked cast member no longer exists')).toBe('schedule');
    expect(classifyLineErrorTab('Crew role "DOP" no longer exists')).toBe('schedule');
    expect(classifyLineErrorTab('Something unexpected')).toBe('general');
  });

  it('marks linked and pinned schedule states on the inactive Schedule tab', () => {
    const line = baseLine({ source: { kind: 'shootDays' } });
    const linked = deriveLineDialogBadges(input({
      line,
      qtyState: { mode: 'linked', qty: 3, scheduleQty: 3 },
    }));
    expect(linked.schedule).toEqual([{ tone: 'info', label: 'Linked' }]);
    expect(linked.general).toEqual([]);
    expect(linked.formulas).toEqual([]);

    const pinned = deriveLineDialogBadges(input({
      line: { ...line, qtyOverride: 12 },
      qtyState: { mode: 'pinned', qty: 12, scheduleQty: 3 },
    }));
    expect(pinned.schedule).toEqual([{ tone: 'info', label: 'Pinned' }]);
  });

  it('surfaces active formulas and formula errors without duplicating the info badge', () => {
    const line = baseLine({ qtyFormula: 'SHOOT_DAYS * 2', rateFormula: 'CONT * 10000' });
    const active = deriveLineDialogBadges(input({
      line,
      qtyState: { mode: 'formula', qty: 6 },
    }));
    expect(active.formulas).toEqual([{ tone: 'info', count: 2, label: 'active formulas' }]);

    const errored = deriveLineDialogBadges(input({
      line,
      errors: ['Qty #REF!', 'Rate #VALUE!'],
      qtyState: { mode: 'formula', qty: 0 },
    }));
    expect(errored.formulas).toEqual([{ tone: 'error', count: 2, label: 'errors' }]);
    expect(errored.formulas.some(badge => badge.tone === 'info')).toBe(false);
  });

  it('flags a formula that overrides an existing schedule source', () => {
    const line = baseLine({ source: { kind: 'shootDays' }, qtyFormula: 'SHOOT_DAYS * 2' });
    const badges = deriveLineDialogBadges(input({
      line,
      qtyState: { mode: 'formula', qty: 6, scheduleQty: 3 },
    }));
    expect(badges.schedule).toEqual([{ tone: 'warn', label: 'Formula wins' }]);
    expect(badges.formulas).toEqual([{ tone: 'info', count: 1, label: 'active formula' }]);
  });

  it('counts adjustments and truthfully surfaces rate overrides', () => {
    const line = baseLine({ fringes: ['f1'], groups: ['g1'], rateOverride: 60000 });
    const badges = deriveLineDialogBadges(input({
      line,
      qtyState: { mode: 'manual', qty: 2 },
    }));
    expect(badges.general).toEqual([{ tone: 'info', label: 'Rate override' }]);
    expect(badges.adjustments).toEqual([{ tone: 'info', count: 2, label: 'adjustments active' }]);

    const single = deriveLineDialogBadges(input({
      line: baseLine({ fringes: ['f1'] }),
      qtyState: { mode: 'manual', qty: 2 },
    }));
    expect(single.adjustments).toEqual([{ tone: 'info', count: 1, label: 'adjustment active' }]);
  });

  it('routes error counts to general, schedule and formulas tabs', () => {
    const badges = deriveLineDialogBadges(input({
      line: baseLine({ source: { kind: 'cast', castId: 'missing' } }),
      errors: ['Missing FX rate for EUR', 'Linked cast member no longer exists', 'Qty #REF!'],
      qtyState: { mode: 'formula', qty: 0, scheduleQty: 0 },
    }));
    expect(badges.general).toEqual([{ tone: 'error', count: 1, label: 'error' }]);
    expect(badges.schedule).toEqual([
      { tone: 'error', count: 1, label: 'error' },
      { tone: 'warn', label: 'Formula wins' },
    ]);
    expect(badges.formulas).toEqual([{ tone: 'error', count: 1, label: 'error' }]);
  });

  it('derives persistent summary chips from qty state and active overrides', () => {
    expect(lineQtyModeLabel('formula')).toBe('Formula');
    expect(lineQtyModeLabel('linked')).toBe('Linked');
    expect(lineQtyModeLabel('pinned')).toBe('Pinned');
    expect(lineQtyModeLabel('manual')).toBe('Manual');

    const chips = deriveLineSummaryChips(input({
      line: baseLine({ qtyFormula: 'SHOOT_DAYS * 2', fringes: ['f1', 'f2'], groups: ['g1'] }),
      qtyState: { mode: 'formula', qty: 6 },
    }));
    expect(chips.map(chip => [chip.id, chip.label])).toEqual([
      ['qty', 'Qty 6 · Formula'],
      ['formulas', 'Formula: Qty'],
      ['adjustments', 'Adjustments: 3'],
    ]);

    const pinned = deriveLineSummaryChips(input({
      line: baseLine({ source: { kind: 'shootDays' }, qtyOverride: 12, rateOverride: 60000 }),
      qtyState: { mode: 'pinned', qty: 12, scheduleQty: 3 },
    }));
    expect(pinned.map(chip => chip.label)).toEqual(['Qty 12 · Pinned', 'Rate override']);

    const capped = deriveLineSummaryChips(input({
      line: baseLine({ capCents: 100000, fxRate: 1.2 }),
      qtyState: { mode: 'manual', qty: 2 },
    }));
    expect(capped.map(chip => [chip.id, chip.label])).toEqual([
      ['qty', 'Qty 2 · Manual'],
      ['cap', 'Cap active'],
      ['fx', 'FX override'],
    ]);
  });

  it('surfaces field-local validation rejections on the General tab and persistent header errors', () => {
    const fieldErrors = [{
      field: 'multiplier' as const,
      message: 'Enter a plain multiplier — for example 1 or 1.5.',
    }];
    expect(formatLineFieldError(fieldErrors[0])).toBe(
      'Multiplier: Enter a plain multiplier — for example 1 or 1.5. The previous value was kept.',
    );
    const onlyField = deriveLineDialogBadges(input({ fieldErrors }));
    expect(onlyField.general).toEqual([{ tone: 'error', count: 1, label: 'error' }]);
    expect(onlyField.schedule).toEqual([]);
    expect(onlyField.formulas).toEqual([]);

    const combined = deriveLineDialogBadges(input({
      errors: ['Missing FX rate for EUR'],
      fieldErrors: [
        ...fieldErrors,
        { field: 'rate', message: 'Amount is too large.' },
      ],
    }));
    expect(combined.general).toEqual([{ tone: 'error', count: 3, label: 'errors' }]);

    const errors = deriveLineDialogErrors({
      errors: ['Missing FX rate for EUR'],
      fieldErrors,
    });
    expect(errors).toEqual([
      'Missing FX rate for EUR',
      'Multiplier: Enter a plain multiplier — for example 1 or 1.5. The previous value was kept.',
    ]);
    // Clearing a field error removes the badge/header message.
    expect(deriveLineDialogBadges(input({ fieldErrors: [] })).general).toEqual([]);
    expect(deriveLineDialogErrors({ errors: [], fieldErrors: [] })).toEqual([]);
  });

  it('reads real computed formula errors from computeBudget without UI math', () => {
    const project = makeBlankProject('Dialog errors');
    project.budget = templateBudget('feature');
    const account = project.budget.accounts[0];
    const line = makeBudgetLine({
      accountId: account.id,
      description: 'Broken formula',
      qty: 1,
      rateCents: 10000,
      unit: 'unit-flat',
      qtyFormula: 'NOPE * 2',
    });
    project.budget.versions[0].lines = [line];
    const model = computeBudget(project)!;
    const computed = model.categories
      .flatMap(category => category.accounts)
      .flatMap(acc => acc.lines)
      .find(item => item.line.id === line.id)!;
    const qtyState = budgetQtyState(computed.line, computed);
    expect(computed.errors).toContain('Qty #REF!');
    const badges = deriveLineDialogBadges({ line, errors: computed.errors, qtyState });
    expect(badges.formulas).toEqual([{ tone: 'error', count: 1, label: 'error' }]);
    expect(badges.general).toEqual([]);
    const chips = deriveLineSummaryChips({ line, errors: computed.errors, qtyState });
    expect(chips.find(chip => chip.id === 'qty')?.label).toBe('Qty 0 · Formula');
  });
});

describe('budget node dialog rollup metrics (roadmap 408)', () => {
  it('returns no metrics without a rollup', () => {
    expect(nodeRollupMetrics(undefined)).toEqual([]);
    expect(nodeRollupMetrics(null)).toEqual([]);
  });

  it('hides unavailable metrics and keeps real zeros', () => {
    expect(nodeRollupMetrics({ budgetCents: 0 })).toEqual([
      { key: 'budget', label: 'Budget', cents: 0 },
    ]);
    expect(nodeRollupMetrics({
      budgetCents: 125000,
      committedCents: 0,
      efcCents: 125000,
    })).toEqual([
      { key: 'budget', label: 'Budget', cents: 125000 },
      { key: 'committed', label: 'Committed', cents: 0 },
      { key: 'efc', label: 'EFC', cents: 125000 },
    ]);
    expect(nodeRollupMetrics({
      budgetCents: 125000,
      actualCents: 0,
      committedCents: 0,
      efcCents: 0,
    }).map(metric => [metric.key, metric.cents])).toEqual([
      ['budget', 125000],
      ['actual', 0],
      ['committed', 0],
      ['efc', 0],
    ]);
  });
});
