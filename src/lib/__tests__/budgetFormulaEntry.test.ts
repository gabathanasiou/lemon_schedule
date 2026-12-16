import { describe, it, expect } from 'vitest';
import { makeBudgetLine as rawMakeBudgetLine } from '../budget/model';
import type { BudgetLine, BudgetSettings, Project } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { computeScheduleQuantities } from '../budget/scheduleSync';
import {
  commitFormulaToLine,
  FORMULA_FIELD_PLACEHOLDER,
  formulaFieldErrorCode,
  previewFormulaDraft,
  replaceFormulaWithNumber,
  stripFormulaEntryPrefix,
  validateFormulaDraft,
} from '../budget/formulaEntry';

const makeBudgetLine = (partial: Partial<BudgetLine> & { accountId: string }) => rawMakeBudgetLine({ unit: 'unit-each', ...partial });
const settings: BudgetSettings = { currency: 'USD', currencySymbol: '$', decimals: 2 };
const globals = { SHOOT_DAYS: 3, PREP_WEEKS: 2, CREW_DAYS: 12 };

function sourceProject(days = 8): { project: Project; line: BudgetLine; quantities: ReturnType<typeof computeScheduleQuantities> } {
  const project = makeBlankProject('Formula entry context');
  project.calendarVersions[0].productionStart = '2026-08-10';
  project.budget = templateBudget('blank');
  project.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  project.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  const rows = project.versions[0].rows;
  for (let i = 1; i <= days; i++) {
    rows.push({ id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i, daybreakCallTime: '08:00' });
  }
  const line = makeBudgetLine({
    accountId: 'a1', description: 'Camera days', qty: 1, rateCents: 10000,
    source: { kind: 'shootDays' }, sort: 0,
  });
  project.budget.versions[0].lines = [line];
  return { project, line, quantities: computeScheduleQuantities(project) };
}

describe('formulaEntry — sheet formula entry (roadmap 419)', () => {
  it('consumes the entry prefix and whitespace without storing it', () => {
    expect(stripFormulaEntryPrefix('=SHOOT_DAYS * 2')).toBe('SHOOT_DAYS * 2');
    expect(stripFormulaEntryPrefix('  =  SHOOT_DAYS  ')).toBe('SHOOT_DAYS');
    expect(stripFormulaEntryPrefix('=')).toBe('');
    expect(stripFormulaEntryPrefix('   ')).toBe('');
  });

  it('uses a major-unit example for the rate placeholder', () => {
    expect(FORMULA_FIELD_PLACEHOLDER.rate).toBe('SHOOT_DAYS * 500');
    expect(FORMULA_FIELD_PLACEHOLDER.rate).not.toMatch(/5000/);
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
    expect(previewFormulaDraft('qty', '-2', { globals, settings })?.error).toMatch(/quantity of 0 or more/);
  });

  it('previews rate formulas in normal major currency units without cents wording', () => {
    const gbp = { ...settings, currency: 'GBP', currencySymbol: '£' };
    expect(previewFormulaDraft('rate', '500', { globals, settings: gbp, currencySymbol: '£' })?.result).toBe('£500.00');
    expect(previewFormulaDraft('rate', '=500/3', { globals, settings: gbp, currencySymbol: '£' })?.result).toBe('£166.67');
    const preview = previewFormulaDraft('rate', 'SHOOT_DAYS * 500', {
      globals,
      settings: gbp,
      currencySymbol: '£',
    });
    expect(preview?.result).toBe('£1,500.00');
    expect(preview?.detail).toContain('SHOOT_DAYS = 3');
    expect(preview?.detail).not.toMatch(/cent/i);
    expect(previewFormulaDraft('rate', 'SHOOT_DAYS * 50', {
      globals,
      settings: { ...settings, currency: 'EUR', currencySymbol: '€' },
      currencySymbol: '€',
    })?.result).toBe('€150.00');
    // Negative rates stay allowed.
    expect(previewFormulaDraft('rate', '-500', { globals, settings: gbp, currencySymbol: '£' })?.result).toContain('£500.00');
  });

  it('previews LINK_QTY with the shared line context and rejects it without a source', () => {
    const { project, line, quantities } = sourceProject(8);
    const withSource = previewFormulaDraft('qty', 'LINK_QTY + 2', {
      globals: { ...globals, SHOOT_DAYS: 8 },
      settings,
      project,
      line,
      lines: [line],
      quantities,
    });
    expect(withSource?.result).toBe('10');
    expect(withSource?.detail).toContain('LINK_QTY = 8');
    expect(withSource?.detail).toContain('Production days');
    const noSource = previewFormulaDraft('qty', 'LINK_QTY + 2', { globals, settings });
    expect(noSource?.result).toBe('#REF!');
    expect(noSource?.error).toBe('#REF!');
  });

  it('previews line references with the target label and charged quantity', () => {
    const dp = makeBudgetLine({ accountId: 'a1', description: 'Director of Photography', qty: 20, rateCents: 1000, sort: 0 });
    const camera = makeBudgetLine({ accountId: 'a1', description: 'Camera', qty: 1, rateCents: 1000, sort: 1 });
    const preview = previewFormulaDraft('qty', `@${dp.id}.Qty + 2`, {
      globals,
      settings,
      line: camera,
      lines: [dp, camera],
      lineRefLabels: { [dp.id]: 'Director of Photography' },
    });
    expect(preview?.result).toBe('22');
    expect(preview?.detail).toContain('Director of Photography: 20');
    const missing = previewFormulaDraft('qty', '@missing.Qty', {
      globals,
      settings,
      line: camera,
      lines: [camera],
    });
    expect(missing?.result).toBe('#REF!');
    // Refs are now allowed in Rate/Mult too; Qty 20 as a major-unit rate is $20.00.
    expect(previewFormulaDraft('rate', `@${dp.id}.Qty`, { globals, settings, line: camera, lines: [dp, camera] })?.result).toBe('$20.00');
  });

  it('writes only the formula field, normalizes case on commit and never overwrites backing values', () => {
    const line = makeBudgetLine({
      accountId: 'a1', description: 'Linked pinned', qty: 7, rateCents: 50000, multiplier: 2,
      source: { kind: 'shootDays' }, qtyOverride: 4, rateOverride: 12000,
    });
    const ctx = { globals };
    expect(commitFormulaToLine(line, 'qty', '=SHOOT_DAYS * 2', ctx)).toEqual({ qtyFormula: 'SHOOT_DAYS * 2' });
    expect(commitFormulaToLine(line, 'rate', '=max(shoot_days, 5)', ctx)).toEqual({ rateFormula: 'MAX(SHOOT_DAYS, 5)' });
    expect(commitFormulaToLine(line, 'x', '1 + 0.1', ctx)).toEqual({ multiplierFormula: '1 + 0.1' });
    // Blank / bare `=` on a numeric line is a no-op (never overwrites it).
    expect(commitFormulaToLine(line, 'qty', '=')).toBeNull();
    expect(commitFormulaToLine(line, 'qty', '', ctx)).toBeNull();

    const withFormula = { ...line, qtyFormula: 'SHOOT_DAYS * 2' };
    expect(commitFormulaToLine(withFormula, 'qty', 'SHOOT_DAYS * 2', ctx)).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', '=', { ...ctx, readOnly: true })).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', 'SHOOT_DAYS', { ...ctx, locked: true })).toBeNull();
    expect(commitFormulaToLine(withFormula, 'qty', '', ctx)).toEqual({ qtyFormula: undefined });
    // Existing lowercase stored text normalizes to canonical uppercase on commit.
    expect(commitFormulaToLine({ ...line, qtyFormula: 'shoot_days * 2' }, 'qty', '=SHOOT_DAYS * 2', ctx))
      .toEqual({ qtyFormula: 'SHOOT_DAYS * 2' });
  });

  it('normalizes line ref ids verbatim while canonicalizing the .Qty field', () => {
    const target = makeBudgetLine({ accountId: 'a1', description: 'DP', qty: 4, rateCents: 100, sort: 0 });
    const line = makeBudgetLine({ accountId: 'a1', description: 'Camera', qty: 1, rateCents: 100, sort: 1 });
    expect(commitFormulaToLine(line, 'qty', `=@${target.id}.qty + max(shoot_days, 1)`, {
      globals,
      lines: [target, line],
    })).toEqual({ qtyFormula: `@${target.id}.Qty + MAX(SHOOT_DAYS, 1)` });
  });

  it('refuses invalid expressions through the shared validator while empty remains a clear', () => {
    const dp = makeBudgetLine({ accountId: 'a1', description: 'DP', qty: 20, rateCents: 100, sort: 0 });
    const camera = makeBudgetLine({ accountId: 'a1', description: 'Camera', qty: 1, rateCents: 100, sort: 1 });
    const loopA = makeBudgetLine({ accountId: 'a1', description: 'A', qty: 1, rateCents: 100, qtyFormula: '@B.Qty', id: 'A', sort: 0 });
    const loopB = makeBudgetLine({ accountId: 'a1', description: 'B', qty: 1, rateCents: 100, qtyFormula: '@A.Qty', id: 'B', sort: 1 });
    const baseCtx = { globals, lines: [dp, camera] };
    for (const bad of ['NOPE + 1', '2 +', '1 / 0', 'SHOOT_DAYS * (']) {
      expect(commitFormulaToLine(camera, 'qty', bad, baseCtx), bad).toBeNull();
      expect(validateFormulaDraft('qty', bad, { ...baseCtx, line: camera }).ok).toBe(false);
    }
    expect(validateFormulaDraft('qty', 'NOPE + 1', { globals, line: camera, lines: [camera] })).toMatchObject({ ok: false, code: '#REF!' });
    expect(validateFormulaDraft('qty', '1 / 0', { globals, line: camera, lines: [camera] })).toMatchObject({ ok: false, code: '#DIV/0!' });
    expect(validateFormulaDraft('qty', '-2', { globals, line: camera, lines: [camera] })).toMatchObject({ ok: false, code: '#VALUE!' });
    expect(validateFormulaDraft('x', '-1', { globals, line: camera, lines: [camera] })).toMatchObject({ ok: false });
    expect(validateFormulaDraft('qty', '0', { globals, line: camera, lines: [camera] })).toMatchObject({ ok: true, value: 0 });
    // Invalid/missing line references and refs outside Qty.
    expect(commitFormulaToLine(camera, 'qty', '@missing.Qty', baseCtx)).toBeNull();
    expect(commitFormulaToLine(camera, 'qty', `@${dp.id}.Qty`, baseCtx)).toEqual({ qtyFormula: `@${dp.id}.Qty` });
    expect(commitFormulaToLine(camera, 'rate', `@${dp.id}.Qty`, baseCtx)).toEqual({ rateFormula: `@${dp.id}.Qty` });
    expect(commitFormulaToLine(camera, 'x', `@${dp.id}.mult`, baseCtx)).toEqual({ multiplierFormula: `@${dp.id}.Mult` });
    // Unknown properties are rejected before commit. A new cycle is rejected before commit.
    expect(commitFormulaToLine(camera, 'qty', `@${camera.id}.Qty`, { globals, lines: [camera] })).toBeNull();
    const chain = { globals, lines: [{ ...camera, qtyFormula: `@${dp.id}.Qty` }, dp] };
    const cycle = { globals, lines: [{ ...camera, qtyFormula: `@${dp.id}.Qty` }, { ...dp, qtyFormula: `@${camera.id}.Qty` }] };
    expect(validateFormulaDraft('qty', `@${dp.id}.Qty`, { globals, line: camera, lines: cycle.lines })).toMatchObject({ ok: false, code: '#CYCLE!' });
    expect(validateFormulaDraft('qty', `@${dp.id}.Qty`, { globals, line: camera, lines: chain.lines })).toMatchObject({ ok: true, value: 20 });
    expect(commitFormulaToLine(camera, 'qty', `@${dp.id}.Qty`, cycle)).toBeNull();
    expect(validateFormulaDraft('qty', '@A.Qty + 1', { globals, line: loopA, lines: [loopA, loopB] })).toMatchObject({ ok: false, code: '#CYCLE!' });
    const unknownProp = validateFormulaDraft('rate', `@${dp.id}.Foo`, baseCtx);
    expect(unknownProp).toMatchObject({ ok: false, code: '#REF!' });
    expect((unknownProp as { error?: string }).error).toMatch(/Unknown line property \.Foo/);
    expect(commitFormulaToLine(camera, 'rate', `@${dp.id}.Foo`, baseCtx)).toBeNull();
    // LINK_QTY requires a valid source context.
    expect(commitFormulaToLine(camera, 'qty', 'LINK_QTY + 1', baseCtx)).toBeNull();
    const { project, line: linkedLine, quantities } = sourceProject(8);
    expect(commitFormulaToLine(linkedLine, 'qty', '=link_qty + 2', {
      globals: { SHOOT_DAYS: 8 }, project, quantities,
    })).toEqual({ qtyFormula: 'LINK_QTY + 2' });
  });

  it('attributes the LINK_QTY #REF! message only when LINK_QTY itself is unresolved', () => {
    const dp = makeBudgetLine({ accountId: 'a1', description: 'DP', qty: 20, rateCents: 100, sort: 0 });
    const camera = makeBudgetLine({ accountId: 'a1', description: 'Camera', qty: 1, rateCents: 100, sort: 1 });
    const ctx = { globals, line: camera, lines: [dp, camera] };
    const onlyLink = validateFormulaDraft('qty', 'LINK_QTY + 2', ctx);
    expect(onlyLink.ok).toBe(false);
    expect((onlyLink as { error?: string }).error).toMatch(/LINK_QTY needs a valid schedule source/);
    // Unknown symbols / missing refs keep the generic #REF! message.
    for (const expr of ['NOPE + LINK_QTY', `@missing.Qty + LINK_QTY`]) {
      const result = validateFormulaDraft('qty', expr, ctx);
      expect(result.ok).toBe(false);
      const error = (result as { error?: string }).error || '';
      expect(error).not.toMatch(/LINK_QTY needs a valid schedule source/);
      expect(error).toMatch(/Unknown name or broken reference \(#REF!\)/);
    }
    // A resolvable ref alongside missing LINK_QTY still blames LINK_QTY.
    const withHealthyRef = validateFormulaDraft('qty', `@${dp.id}.Qty + LINK_QTY`, ctx);
    expect(withHealthyRef.ok).toBe(false);
    expect((withHealthyRef as { error?: string }).error).toMatch(/LINK_QTY needs a valid schedule source/);
    // Rate/X repeat the same attribution rule.
    for (const field of ['rate', 'x'] as const) {
      const only = validateFormulaDraft(field, 'LINK_QTY + 1', ctx);
      expect((only as { error?: string }).error).toMatch(/LINK_QTY needs a valid schedule source/);
      const mixed = validateFormulaDraft(field, 'NOPE + LINK_QTY', ctx);
      expect((mixed as { error?: string }).error).not.toMatch(/LINK_QTY needs a valid schedule source/);
      expect((mixed as { error?: string }).error).toMatch(/Unknown name or broken reference \(#REF!\)/);
    }
    // A project global error alongside LINK_QTY is not blamed on LINK_QTY.
    const withGlobalError = validateFormulaDraft('qty', 'BROKEN + LINK_QTY', {
      ...ctx,
      globalErrors: { BROKEN: '#REF!' },
    });
    expect(withGlobalError.ok).toBe(false);
    expect((withGlobalError as { error?: string }).error).not.toMatch(/LINK_QTY needs a valid schedule source/);
  });

  it('atomically replaces a formula with a numeric value without mutating inputs', () => {
    const linkedFormula = makeBudgetLine({
      accountId: 'a1', description: 'Linked formula', qty: 7, rateCents: 1000,
      source: { kind: 'shootDays' }, qtyFormula: 'SHOOT_DAYS * 2', sort: 0,
    });
    const before = JSON.stringify(linkedFormula);
    expect(replaceFormulaWithNumber(linkedFormula, 'qty', 5)).toEqual({ qtyFormula: undefined, qtyOverride: 5 });
    expect(JSON.stringify(linkedFormula)).toBe(before);

    const pinnedSame = { ...linkedFormula, qtyOverride: 5 };
    expect(replaceFormulaWithNumber(pinnedSame, 'qty', 5)).toEqual({ qtyFormula: undefined });

    const manualFormula = makeBudgetLine({
      accountId: 'a1', description: 'Manual formula', qty: 1, rateCents: 1000, qtyFormula: 'SHOOT_DAYS * 2', sort: 1,
    });
    expect(replaceFormulaWithNumber(manualFormula, 'qty', 9)).toEqual({ qtyFormula: undefined, qty: 9 });

    const rateFormula = makeBudgetLine({
      accountId: 'a1', description: 'Rate formula', qty: 1, rateCents: 50000, rateFormula: 'SHOOT_DAYS * 500', sort: 2,
    });
    expect(replaceFormulaWithNumber(rateFormula, 'rate', 75000)).toEqual({ rateFormula: undefined, rateCents: 75000 });
    expect(replaceFormulaWithNumber(rateFormula, 'rate', -25000)).toEqual({ rateFormula: undefined, rateCents: -25000 });
    expect(replaceFormulaWithNumber(rateFormula, 'rate', Number.POSITIVE_INFINITY)).toBeNull();
    expect(replaceFormulaWithNumber(rateFormula, 'rate', 1234.5)).toBeNull();
    // Protected rate override cannot be bypassed by replacing its formula.
    expect(replaceFormulaWithNumber({ ...rateFormula, rateOverride: 12000 }, 'rate', 75000)).toBeNull();

    const xFormula = makeBudgetLine({
      accountId: 'a1', description: 'X formula', qty: 1, rateCents: 1000, multiplier: 2, multiplierFormula: '1 + 1', sort: 3,
    });
    expect(replaceFormulaWithNumber(xFormula, 'x', 1.5)).toEqual({ multiplierFormula: undefined, multiplier: 1.5 });
    expect(replaceFormulaWithNumber(xFormula, 'x', -1)).toBeNull();
    expect(replaceFormulaWithNumber(xFormula, 'x', 0)).toEqual({ multiplierFormula: undefined, multiplier: 0 });

    expect(replaceFormulaWithNumber(rateFormula, 'rate', 75000, { locked: true })).toBeNull();
    expect(replaceFormulaWithNumber(rateFormula, 'rate', 75000, { readOnly: true })).toBeNull();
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
