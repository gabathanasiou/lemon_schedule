import { describe, it, expect } from 'vitest';
import type { BudgetLine, BudgetUnit, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import {
  activeBudgetVersion, BUDGET_UNITS_VERSION, DEFAULT_BUDGET_UNITS, duplicateBudgetLine, makeBudgetLine, makeBudgetUnit,
  migrateBudget,
} from '../budget/model';
import { computeBudget, excludedDependencyLineNames, flatBudgetLines } from '../budget/calc';
import { lockBudgetVersion } from '../budget/scheduleSync';
import {
  evaluateFormula, formulaDisplayExpression, formulaLineRefDetails, formulaSerializeExpression,
  formulaUnitRefIds, normalizeFormulaExpression, resolveLinePropertyGraph,
} from '../budget/formula';
import {
  commitFormulaToLine, previewFormulaDraft, validateFormulaDraft,
} from '../budget/formulaEntry';
import { buildFormulaBook } from '../budget/formulaBook';
import { convertUnitQuantity, isFixedFeeLine, unitHoursDependencies, unitNameCollision } from '../budget/units';
import { planFixedFeeConversion, planScheduleUnitConversion } from '../budget/fixedFee';
import { commitBudgetFringeEdits, commitBudgetUnitEdits } from '../budget/libraryInputs';
import { analyzeBudgetLibraryDelete } from '../budget/libraryReferences';
import { exportBudgetCsv, exportBudgetJson, parseBudgetJson } from '../budget/export';
import { commitBudgetLineQty } from '../budget/lineQty';
import { commitBudgetLineMultiplier } from '../budget/budgetNumber';
import { makeBudgetFringe } from '../budget/model';

function makeProject(days = 0): Project {
  const p = makeBlankProject('Units and formulas');
  p.calendarVersions[0].productionStart = '2026-08-10';
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  const rows = p.versions[0].rows;
  for (let i = 1; i <= days; i++) {
    rows.push({ id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i, daybreakCallTime: '08:00' });
  }
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function patchLine(p: Project, lineId: string, patch: Partial<BudgetLine>) {
  const version = activeBudgetVersion(p.budget)!;
  version.lines = version.lines.map(line => (line.id === lineId ? { ...line, ...patch, id: line.id } : line));
}

function lineOf(p: Project, lineId: string) {
  return flatBudgetLines(computeBudget(p)!).find(item => item.line.id === lineId)!;
}

describe('Budget A — units, fixed fees and fringes', () => {
  it('ships Month (200 h) and Each defaults and seeds legacy libraries once', () => {
    expect(DEFAULT_BUDGET_UNITS.find(u => u.id === 'unit-month')).toMatchObject({ name: 'Month', type: 'time', hours: 200 });
    expect(DEFAULT_BUDGET_UNITS.find(u => u.id === 'unit-each')).toMatchObject({ name: 'Each', type: 'quantity' });
    // Legacy budget: own Day hours preserved, Month/Each added once.
    const budget: any = templateBudget('blank');
    budget.units = budget.units.filter((u: BudgetUnit) => u.id !== 'unit-month' && u.id !== 'unit-each')
      .map((u: BudgetUnit) => (u.id === 'unit-day' ? { ...u, hours: 8 } : u));
    delete budget.unitsVersion;
    expect(migrateBudget({ budget })).toBe(true);
    expect(budget.units.find((u: BudgetUnit) => u.id === 'unit-day').hours).toBe(8);
    expect(budget.units.find((u: BudgetUnit) => u.id === 'unit-month')?.hours).toBe(200);
    expect(budget.units.find((u: BudgetUnit) => u.id === 'unit-each')?.type).toBe('quantity');
    expect(budget.unitsVersion).toBe(BUDGET_UNITS_VERSION);
    // Deleting Month after the one-time seed sticks on the next load.
    budget.units = budget.units.filter((u: BudgetUnit) => u.id !== 'unit-month');
    migrateBudget({ budget });
    expect(budget.units.some((u: BudgetUnit) => u.id === 'unit-month')).toBe(false);
  });

  it('converts with quantity × source hours ÷ target hours and refuses missing/zero/incompatible units', () => {
    const units = DEFAULT_BUDGET_UNITS;
    expect(convertUnitQuantity(5, 'unit-day', 'unit-hour', units)).toEqual({ ok: true, value: 50 });
    expect(convertUnitQuantity(5, 'unit-day', 'unit-week', units).value).toBeCloseTo(1, 12);
    expect(convertUnitQuantity(2, 'unit-month', 'unit-day', units)).toEqual({ ok: true, value: 40 });
    expect(convertUnitQuantity(0, 'unit-day', 'unit-hour', units)).toEqual({ ok: true, value: 0 });
    expect(convertUnitQuantity(3, 'unit-each', 'unit-day', units)).toMatchObject({ ok: false });
    expect(convertUnitQuantity(3, 'unit-each', 'unit-day', units).error).toMatch(/only time units/);
    const noHours = units.map(u => (u.id === 'unit-day' ? { ...u, hours: undefined } : u));
    const missing = convertUnitQuantity(5, 'unit-day', 'unit-hour', noHours);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/no hours per unit.*Library → Units/);
    const zero = units.map(u => (u.id === 'unit-hour' ? { ...u, hours: 0 } : u));
    const zeroResult = convertUnitQuantity(5, 'unit-day', 'unit-hour', zero);
    expect(zeroResult.ok).toBe(false);
    expect(zeroResult.error).toMatch(/zero hours per unit/);
    expect(convertUnitQuantity(5, 'unit-day', 'unit-missing', units).error).toMatch(/missing from Library → Units/);
  });

  it('prices new Month × rate and Each purchases directly', () => {
    const p = makeProject();
    const month = addLine(p, { accountId: 'a1', description: 'Retainer', qty: 2, unit: 'unit-month', rateCents: 600000 });
    const vehicles = addLine(p, { accountId: 'a1', description: 'Vehicles', qty: 3, unit: 'unit-each', rateCents: 100000 });
    expect(lineOf(p, month.id).localBaseCents).toBe(1200000);
    expect(lineOf(p, vehicles.id).localBaseCents).toBe(300000);
  });

  it('charges new Flat/Allow deals rate once; Qty and Mult are inactive and read as 1 everywhere', () => {
    const p = makeProject();
    const director = addLine(p, {
      accountId: 'a1', description: 'Director', unit: 'unit-flat', qty: 5, multiplier: 3,
      rateCents: 3000000, qtyFormula: 'SHOOT_DAYS + 2', multiplierFormula: '1 + 1',
    });
    const allow = addLine(p, { accountId: 'a1', description: 'Allow', unit: 'unit-allow', qty: 4, multiplier: 2, rateCents: 50000 });
    const ref = addLine(p, { accountId: 'a1', description: 'Ref', unit: 'unit-each', qty: 1, rateCents: 100, qtyFormula: `@${director.id}.Qty + @${director.id}.Mult + @${allow.id}.Qty` });
    const model = computeBudget(p)!;
    const dir = lineOf(p, director.id);
    expect(dir.fixedFee).toBe(true);
    expect(dir.qty).toBe(1);
    expect(dir.multiplier).toBe(1);
    expect(dir.localBaseCents).toBe(3000000);
    expect(dir.errors).toEqual([]);
    expect(lineOf(p, allow.id).localBaseCents).toBe(50000);
    expect(lineOf(p, ref.id).qty).toBe(3); // 1 + 1 + 1
    // Inactive fields refuse edits/formulas.
    expect(commitBudgetLineQty(director, 7)).toBeNull();
    expect(commitBudgetLineMultiplier(director, 2)).toBeNull();
    expect(commitFormulaToLine(director, 'qty', '1 + 1')).toBeNull();
    expect(commitFormulaToLine(director, 'x', '2')).toBeNull();
    // CSV export reports the effective quantities.
    const csv = exportBudgetCsv(p);
    expect(csv.split('\n')[1]).toContain(',Director,1,Flat,30000.00,1,');
  });

  it('preserves legacy Flat/Allow lines exactly through reload, duplicate, trash, import and export', () => {
    const p = makeProject();
    p.budget!.fringes = [{ id: 'f1', name: 'Per unit', calc: 'fixedPerUnit', amountCents: 500 }];
    // Legacy line: no fixedFee flag, apparently harmless 1 × 1 formulas.
    const legacy: BudgetLine = {
      id: 'legacy-1', accountId: 'a1', description: 'Legacy flat', qty: 3, unit: 'unit-flat',
      rateCents: 100000, multiplier: 2, qtyFormula: '3', multiplierFormula: '1 + 1', sort: 0, fringes: ['f1'],
    };
    p.budget!.versions[0].lines = [legacy];
    const before = lineOf(p, legacy.id);
    expect(before.fixedFee).toBe(false);
    expect(before.qty).toBe(3);
    expect(before.multiplier).toBe(2);
    expect(before.localBaseCents).toBe(600000);
    expect(before.fringeCents).toBe(3000); // 500 × 3 × 2 legacy per-line-unit basis
    // Reload/migrate keeps legacy pricing.
    migrateBudget({ budget: p.budget! });
    expect(lineOf(p, legacy.id).localBaseCents).toBe(600000);
    // JSON export/import round-trip keeps the legacy flag missing and totals.
    const json = exportBudgetJson(p);
    const parsed = parseBudgetJson(json);
    expect(parsed).not.toBeNull();
    if (parsed) {
      p.budget = parsed;
      expect(lineOf(p, legacy.id).localBaseCents).toBe(600000);
      expect(lineOf(p, legacy.id).fringeCents).toBe(3000);
      expect(lineOf(p, legacy.id).line.fixedFee).toBeUndefined();
    }
  });

  it('converts an existing line to a fixed deal only through the disclosed plan, keeping the subtotal', () => {
    const p = makeProject();
    const line = addLine(p, {
      accountId: 'a1', description: 'Editing package', unit: 'unit-day', qty: 3, rateCents: 100000, multiplier: 2,
      rateFormula: '1000', qtyFormula: '2 + 1', fringes: ['f1'],
    });
    p.budget!.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    const before = lineOf(p, line.id);
    expect(before.localBaseCents).toBe(600000);
    const plan = planFixedFeeConversion(p, line.id)!;
    expect(plan.ok).toBe(true);
    expect(plan.targetUnitId).toBe('unit-flat');
    expect(plan.before.localBaseCents).toBe(600000);
    expect(plan.after.qty).toBe(1);
    expect(plan.after.multiplier).toBe(1);
    expect(plan.after.localBaseCents).toBe(600000);
    expect(plan.after.localTotalCents).toBe(660000); // 10% fringe keeps its base
    expect(plan.impacts.clearsRateFormula).toBe(true);
    expect(plan.impacts.keepsDormantQty).toBe(true);
    expect(plan.impacts.keepsDormantMult).toBe(true);
    expect(plan.patch).toMatchObject({ unit: 'unit-flat', fixedFee: true, rateCents: 600000, rateFormula: undefined });
    expect(plan.patch.qty).toBeUndefined(); // stored qty/formula not silently deleted
    expect(plan.patch.qtyFormula).toBeUndefined();
  });

  it('converts a linked schedule quantity only explicitly, with a before/after price', () => {
    const p = makeProject(5);
    const line = addLine(p, { accountId: 'a1', description: 'Camera hourly', unit: 'unit-hour', rateCents: 4000, source: { kind: 'shootDays' } });
    const before = lineOf(p, line.id);
    expect(before.qty).toBe(5);
    expect(before.localBaseCents).toBe(20000);
    const plan = planScheduleUnitConversion(p, line.id);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.fromUnitName).toBe('Day');
    expect(plan.toUnitName).toBe('Hour');
    expect(plan.before.totalCents).toBe(20000);
    expect(plan.after.qty).toBe(50);
    expect(plan.after.localBaseCents).toBe(200000);
    patchLine(p, line.id, plan.patch);
    let computed = lineOf(p, line.id);
    expect(computed.qty).toBe(50);
    expect(computed.totalCents).toBe(200000);
    expect(computed.conversion).toEqual({ fromUnit: 'unit-day', toUnit: 'unit-hour' });
    // A formula referencing the converted line's Qty reads 50.
    const ref = addLine(p, { accountId: 'a1', description: 'Ref', unit: 'unit-each', qty: 1, rateCents: 100, qtyFormula: `@${line.id}.Qty` });
    expect(lineOf(p, ref.id).qty).toBe(50);
    // Sixth production day moves the estimate to 60 hours = €2,400.
    p.versions[0].rows.push({ id: 'row6', type: 'SCENE', containerId: 1, order: 7, sceneId: 'x' });
    p.versions[0].rows.push({ id: 'db6', type: 'DAYBREAK', containerId: 1, order: 8 });
    const p6 = makeProject(6);
    p6.budget!.versions[0].lines = p.budget!.versions[0].lines;
    computed = lineOf(p6, line.id);
    expect(computed.qty).toBe(60);
    expect(computed.totalCents).toBe(240000);
  });

  it('explains why schedule unit conversion is unavailable instead of falling back to 1:1', () => {
    const p = makeProject(5);
    const each = addLine(p, { accountId: 'a1', description: 'Per item', unit: 'unit-each', rateCents: 100, source: { kind: 'shootDays' } });
    const plan = planScheduleUnitConversion(p, each.id);
    expect(plan.ok).toBe(false);
    if ('error' in plan) expect(plan.error).toMatch(/only time units/);
    // Zero hours on the target unit also explains and blocks.
    p.budget!.units = p.budget!.units.map(u => (u.id === 'unit-hour' ? { ...u, hours: 0 } : u));
    const hourly = addLine(p, { accountId: 'a1', description: 'Hourly', unit: 'unit-hour', rateCents: 100, source: { kind: 'shootDays' } });
    const zero = planScheduleUnitConversion(p, hourly.id);
    expect(zero.ok).toBe(false);
    if ('error' in zero) expect(zero.error).toMatch(/zero hours per unit/);
    // A stored conversion that later becomes invalid errors the line, never 1:1.
    patchLine(p, hourly.id, { conversion: { fromUnit: 'unit-day', toUnit: 'unit-hour' } });
    const computed = lineOf(p, hourly.id);
    expect(computed.qty).toBe(0);
    expect(computed.errors.some(e => /Cannot convert the linked quantity/.test(e))).toBe(true);
  });

  it('converts a fixed-per-unit fringe once with its own time unit; unset keeps legacy rule', () => {
    const p = makeProject(5);
    p.budget!.fringes = [
      makeBudgetFringe({ id: 'f-hour', name: 'Hourly fee', calc: 'fixedPerUnit', amountCents: 200, basisUnit: 'unit-hour' }),
      makeBudgetFringe({ id: 'f-legacy', name: 'Legacy per unit', calc: 'fixedPerUnit', amountCents: 200 }),
    ];
    const line = addLine(p, { accountId: 'a1', description: 'Days', unit: 'unit-day', qty: 5, rateCents: 0, fringes: ['f-hour', 'f-legacy'] });
    const computed = lineOf(p, line.id);
    // €2/hour × (5 days × 10 h) = €100; legacy €2 × 5 = €10.
    expect(computed.fringes.find(f => f.id === 'f-hour')?.cents).toBe(10000);
    expect(computed.fringes.find(f => f.id === 'f-legacy')?.cents).toBe(1000);
    // Incompatible basis explains and contributes 0 (with a line error).
    p.budget!.fringes.push(makeBudgetFringe({ id: 'f-bad', name: 'Each basis', calc: 'fixedPerUnit', amountCents: 100, basisUnit: 'unit-each' }));
    patchLine(p, line.id, { fringes: ['f-bad'] });
    const bad = lineOf(p, line.id);
    expect(bad.fringeCents).toBe(0);
    expect(bad.errors.some(e => /Fringe “Each basis”/.test(e) && /only time units/.test(e))).toBe(true);
    // Fixed-fee lines read Qty/Mult 1 for per-unit fringes too.
    const flat = addLine(p, { accountId: 'a1', description: 'Flat', unit: 'unit-flat', qty: 5, multiplier: 3, rateCents: 10000, fringes: ['f-legacy'] });
    expect(lineOf(p, flat.id).fringes.find(f => f.id === 'f-legacy')?.cents).toBe(200);
  });

  it('tracks estimates that depend on an hours edit and blocks deleting referenced units', () => {
    const p = makeProject(5);
    const line = addLine(p, { accountId: 'a1', description: 'Hourly', unit: 'unit-hour', rateCents: 4000, source: { kind: 'shootDays' }, conversion: { fromUnit: 'unit-day', toUnit: 'unit-days' } });
    patchLine(p, line.id, { conversion: { fromUnit: 'unit-day', toUnit: 'unit-hour' } });
    p.budget!.fringes = [makeBudgetFringe({ id: 'f-hour', name: 'Fee', calc: 'fixedPerUnit', amountCents: 200, basisUnit: 'unit-hour' })];
    const deps = unitHoursDependencies(p.budget!, 'unit-day');
    expect(deps.count).toBeGreaterThanOrEqual(1);
    expect(deps.items.some(i => i.kind === 'conversion')).toBe(true);
    const analysis = analyzeBudgetLibraryDelete(p.budget!, 'units', 'unit-day');
    expect(analysis.blocked).toBe(true);
    expect(analysis.message).toMatch(/conversion/i);
    // Deleting Hour is blocked by the fringe basis and conversion.
    expect(analyzeBudgetLibraryDelete(p.budget!, 'units', 'unit-hour').blocked).toBe(true);
  });

  it('rejects unit names that collide with globals or reserved formula symbols', () => {
    const units = DEFAULT_BUDGET_UNITS.map(u => ({ ...u }));
    expect(unitNameCollision(units, [{ symbol: 'DAY' }], 'Day')).toMatch(/global already uses/);
    expect(unitNameCollision(units, [], 'CONVERT')).toMatch(/reserved/);
    expect(unitNameCollision(units, [], 'Hour')).toMatch(/Another unit/);
    const result = commitBudgetUnitEdits(units, [{ row: 1, colKey: 'name', value: 'CREW' }], { globals: [{ id: 'g', symbol: 'CREW' }] });
    expect(result.ok).toBe(false);
    if ('error' in result) expect(result.error).toMatch(/global already uses/);
  });
});

describe('Budget C — formula tools with stable unit identities', () => {
  const units = DEFAULT_BUDGET_UNITS;

  it('evaluates HOURS, CONVERT and CEIL', () => {
    const ctx = { units };
    expect(evaluateFormula('HOURS(@unit-day.Unit)', {}, ctx)).toEqual({ value: 10 });
    expect(evaluateFormula('HOURS(@unit-month.Unit)', {}, ctx).value).toBe(200);
    expect(evaluateFormula('CONVERT(5, @unit-day.Unit, @unit-hour.Unit)', {}, ctx)).toEqual({ value: 50 });
    expect(evaluateFormula('CONVERT(2, @unit-month.Unit, @unit-day.Unit)', {}, ctx).value).toBe(40);
    expect(evaluateFormula('CONVERT(0, @unit-day.Unit, @unit-hour.Unit)', {}, ctx)).toEqual({ value: 0 });
    expect(evaluateFormula('CEIL(6 / 5)', {}, ctx)).toEqual({ value: 2 });
    expect(evaluateFormula('CEIL(5 / 5)', {}, ctx)).toEqual({ value: 1 });
    expect(evaluateFormula('CEIL(LINK_QTY / 5)', {}, { ...ctx, linkQty: { offer: true, qty: 6 } }).value).toBe(2);
  });

  it('explains missing, zero-invalid and incompatible unit failures', () => {
    expect(evaluateFormula('HOURS(@unit-missing.Unit)', {}, { units }).error).toBe('#REF!');
    expect(evaluateFormula('HOURS(@unit-missing.Unit)', {}, { units }).message).toMatch(/no longer in Library/);
    const noHours = units.map(u => (u.id === 'unit-day' ? { ...u, hours: undefined } : u));
    const missing = evaluateFormula('HOURS(@unit-day.Unit)', {}, { units: noHours });
    expect(missing.error).toBe('#VALUE!');
    expect(missing.message).toMatch(/no hours per unit.*Library → Units/);
    const zero = units.map(u => (u.id === 'unit-hour' ? { ...u, hours: 0 } : u));
    expect(evaluateFormula('HOURS(@unit-hour.Unit)', {}, { units: zero }).message).toMatch(/zero hours per unit/);
    const flat = evaluateFormula('HOURS(@unit-flat.Unit)', {}, { units });
    expect(flat.error).toBe('#VALUE!');
    expect(flat.message).toMatch(/not a time unit/);
    const incompatible = evaluateFormula('CONVERT(3, @unit-each.Unit, @unit-day.Unit)', {}, { units });
    expect(incompatible.error).toBe('#VALUE!');
    expect(incompatible.message).toMatch(/only time units/);
    const bare = evaluateFormula('HOURS(CREW)', {}, { units });
    expect(bare.error).toBe('#VALUE!');
    expect(bare.message).toMatch(/Choose a unit/);
  });

  it('keeps stable unit ids across rename and renders current names in editor/tooltip surfaces', () => {
    const canonical = 'CONVERT(LINK_QTY, @unit-day.Unit, @unit-hour.Unit)';
    expect(normalizeFormulaExpression('CONVERT(link_qty, @unit-day.unit, @unit-hour.Unit)')).toBe(canonical);
    const unitsNow = units.map(u => (u.id === 'unit-day' ? { ...u, name: 'Work Day', hours: 10 } : u));
    const display = formulaDisplayExpression(canonical, undefined, { units: unitsNow });
    expect(display.display).toBe('CONVERT(LINK_QTY, Work Day, Hour)');
    expect(formulaSerializeExpression(display.display, display.bindings)).toEqual({ ok: true, expression: canonical });
    // Stored formula evaluates against the unit id after a rename.
    expect(evaluateFormula(canonical, { LINK_QTY: 5 }, { units: unitsNow, linkQty: { offer: true, qty: 5 } }).value).toBe(50);
    expect(formulaUnitRefIds(canonical)).toEqual(['unit-day', 'unit-hour']);
    expect(formulaLineRefDetails(canonical)).toEqual([]);
  });

  it('validates, previews and commits unit formulas through the shared entry seam', () => {
    const p = makeProject(5);
    const line = addLine(p, { accountId: 'a1', description: 'Hourly', unit: 'unit-each', qty: 1, rateCents: 100, source: { kind: 'shootDays' } });
    const model = computeBudget(p)!;
    const ctx = {
      globals: model.globals,
      globalErrors: model.globalErrors,
      lines: model.version.lines,
      line,
      quantities: model.quantities,
      project: p,
      units: p.budget!.units,
    };
    const valid = validateFormulaDraft('qty', 'CONVERT(LINK_QTY, @unit-day.Unit, @unit-hour.Unit)', ctx);
    expect(valid.ok).toBe(true);
    if (valid.ok) expect(valid.value).toBe(50);
    expect(validateFormulaDraft('qty', 'HOURS(@unit-day.Unit)', ctx)).toMatchObject({ ok: true, value: 10 });
    const preview = previewFormulaDraft('qty', 'CONVERT(LINK_QTY, @unit-day.Unit, @unit-hour.Unit)', {
      ...ctx, settings: model.settings,
    });
    expect(preview?.result).toBe('50');
    expect(preview?.detail).toContain('LINK_QTY = 5');
    expect(preview?.detail).toContain('Day = 10 h');
    const committed = commitFormulaToLine(line, 'qty', '=convert(link_qty, @unit-day.unit, @unit-hour.Unit)', ctx);
    expect(committed).toEqual({ qtyFormula: 'CONVERT(LINK_QTY, @unit-day.Unit, @unit-hour.Unit)' });
    // A formula referencing the converted line's Qty reads 50.
    patchLine(p, line.id, committed!);
    const hourLine = addLine(p, { accountId: 'a1', description: 'Hour line', unit: 'unit-hour', rateCents: 4000, source: { kind: 'shootDays' } });
    patchLine(p, hourLine.id, { conversion: { fromUnit: 'unit-day', toUnit: 'unit-hour' } });
    const ref = addLine(p, { accountId: 'a1', description: 'Ref', unit: 'unit-each', qty: 1, rateCents: 100, qtyFormula: `@${hourLine.id}.Qty` });
    const m = computeBudget(p)!;
    expect(flatBudgetLines(m).find(l => l.line.id === ref.id)?.qty).toBe(50);
    // Formula Book exposes unit entries, descriptions, values and errors.
    const book = buildFormulaBook({ system: {}, globals: [], units: p.budget!.units });
    expect(book.find(e => e.kind === 'function' && e.key === 'HOURS')?.detail).toMatch(/Hours per unit/);
    expect(book.find(e => e.kind === 'function' && e.key === 'CONVERT')?.detail).toMatch(/time units/);
    expect(book.find(e => e.kind === 'function' && e.key === 'CEIL')?.detail).toMatch(/Round up/);
    const dayEntry = book.find(e => e.kind === 'unit' && e.label === 'Day');
    expect(dayEntry?.detail).toContain('10 h per Days');
    expect(book.find(e => e.kind === 'unit' && e.label === 'Each')?.detail).toMatch(/repeated fixed-price/);
  });

  it('evaluates unit formulas in globals and previews globals with units', () => {
    const p = makeProject(5);
    p.budget!.globals = [{ id: 'g1', symbol: 'DAY_HOURS', formula: 'HOURS(@unit-day.Unit)' }];
    const model = computeBudget(p)!;
    expect(model.globals.DAY_HOURS).toBe(10);
    expect(model.globalErrors).toEqual({});
    const preview = previewFormulaDraft('qty', 'HOURS(@unit-day.Unit) * 2', {
      globals: model.globals, settings: model.settings, units: p.budget!.units,
    });
    expect(preview?.result).toBe('20');
    expect(preview?.detail).toContain('Day = 10 h');
  });
});

describe('Budget A legacy money invariants', () => {
  it('keeps legacy flat lines multiplying while explicit fixedFee lines use new maths in the same graph', () => {
    const legacy: BudgetLine = {
      id: 'old', accountId: 'a1', description: 'Old flat', qty: 3, unit: 'unit-flat', rateCents: 100000, multiplier: 2, sort: 0,
    };
    const p = makeProject();
    p.budget!.versions[0].lines = [legacy];
    const legacyComputed = lineOf(p, legacy.id);
    expect(legacyComputed.localBaseCents).toBe(600000);
    const fixed = makeBudgetLine({ accountId: 'a1', unit: 'unit-flat', qty: 3, multiplier: 2, rateCents: 100000 });
    expect(isFixedFeeLine(fixed, DEFAULT_BUDGET_UNITS)).toBe(true);
    expect(fixed.fixedFee).toBe(true);
  });

  it('duplicates lines verbatim: legacy Flat/Allow keeps multiplying, fixed deals stay fixed', () => {
    const legacy: BudgetLine = {
      id: 'old', accountId: 'a1', description: 'Old flat', qty: 3, unit: 'unit-flat', rateCents: 100000, multiplier: 2, sort: 0,
    };
    const legacyCopy = duplicateBudgetLine(legacy, { description: 'Old flat (copy)', sort: 1 });
    expect(legacyCopy.id).not.toBe('old');
    expect(legacyCopy.fixedFee).toBeUndefined();
    const fixed = makeBudgetLine({ accountId: 'a1', unit: 'unit-flat', qty: 1, rateCents: 100000 });
    expect(duplicateBudgetLine(fixed).fixedFee).toBe(true);
    const p = makeProject();
    p.budget!.versions[0].lines = [legacyCopy];
    expect(lineOf(p, legacyCopy.id).localBaseCents).toBe(600000);
  });

  it('marks totals incomplete when a fixed-per-unit fringe unit conversion fails', () => {
    const p = makeProject();
    const fringe = makeBudgetFringe({ id: 'fr-each', name: 'Per each kit', calc: 'fixedPerUnit', amountCents: 10000, basisUnit: 'unit-each' });
    p.budget!.fringes = [...(p.budget!.fringes || []), fringe];
    addLine(p, { accountId: 'a1', description: 'Day line', unit: 'unit-day', qty: 5, rateCents: 10000, fringes: ['fr-each'] });
    const model = computeBudget(p)!;
    const line = flatBudgetLines(model)[0];
    expect(line.errors.join(' ')).toMatch(/only time units/);
    expect(model.totalsIncomplete).toBe(true);
    expect(model.formulaErrorCount).toBe(1);
  });

  it('does not seed default units that collide with an existing unit or legacy global name', () => {
    const budget: any = templateBudget('blank');
    budget.units = budget.units.filter((u: BudgetUnit) => u.id !== 'unit-month' && u.id !== 'unit-each');
    budget.globals = [{ id: 'gm', symbol: 'Month', value: 12 }];
    delete budget.unitsVersion;
    migrateBudget({ budget });
    expect(budget.units.some((u: BudgetUnit) => u.id === 'unit-month')).toBe(false);
    expect(budget.units.some((u: BudgetUnit) => u.id === 'unit-each')).toBe(true);
    expect(budget.globals.find((g: any) => g.symbol === 'Month')?.value).toBe(12);
  });

  it('serializes unit tokens only inside HOURS/CONVERT arguments, never bare words', () => {
    const bindings = { Month: 'unit:unit-month', Day: 'unit:unit-day', Hour: 'unit:unit-hour' };
    expect(formulaSerializeExpression('Month + 1', bindings)).toEqual({ ok: true, expression: 'Month + 1' });
    expect(formulaSerializeExpression('HOURS(Month)', bindings)).toEqual({ ok: true, expression: 'HOURS(@unit-month.Unit)' });
    expect(formulaSerializeExpression('CONVERT(2, Month, Day)', bindings)).toEqual({
      ok: true, expression: 'CONVERT(2, @unit-month.Unit, @unit-day.Unit)',
    });
    expect(formulaSerializeExpression('CONVERT(MAX(1, 2), Day, Hour)', bindings)).toEqual({
      ok: true, expression: 'CONVERT(MAX(1, 2), @unit-day.Unit, @unit-hour.Unit)',
    });
  });

  it('refuses to lock while a linked conversion cannot resolve, then pins the real quantity; valid zero still locks', () => {
    const p = makeProject(5);
    const line = addLine(p, {
      accountId: 'a1', description: 'Hourly', unit: 'unit-hour', qty: 1, rateCents: 4000,
      source: { kind: 'shootDays' }, conversion: { fromUnit: 'unit-day', toUnit: 'unit-hour' },
    });
    p.budget!.units = p.budget!.units!.map(u => (u.id === 'unit-day' ? { ...u, hours: undefined } : u));
    expect(computeBudget(p)!.totalsIncomplete).toBe(true);
    const plan = lockBudgetVersion(p, p.budget!.activeVersionId);
    expect(plan.unresolved).toHaveLength(1);
    expect(plan.unresolved[0]).toMatchObject({ lineId: line.id, description: 'Hourly' });
    expect(plan.unresolved[0].message).toMatch(/no hours per unit/);
    expect(plan.pinned[line.id]).toBeUndefined();
    // Reducer refuses even with a caller-supplied 0 pin; no permanent zero pin is written.
    const state: any = { past: [], present: p, future: [], _batchDepth: 0 };
    let next = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: p.budget!.activeVersionId, pinned: { [line.id]: 0 } } });
    expect(next.present.budget!.versions[0].locked).not.toBe(true);
    expect(next.present.budget!.versions[0].lines.find(l => l.id === line.id)!.qtyOverride).toBeUndefined();
    // Repairing Day hours lets the lock pin the converted value (5 days × 10h).
    p.budget!.units = p.budget!.units!.map(u => (u.id === 'unit-day' ? { ...u, hours: 10 } : u));
    const okPlan = lockBudgetVersion(p, p.budget!.activeVersionId);
    expect(okPlan.unresolved).toEqual([]);
    expect(okPlan.pinned[line.id]).toBe(50);
    next = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: p.budget!.activeVersionId, pinned: okPlan.pinned } });
    expect(next.present.budget!.versions[0].locked).toBe(true);
    expect(next.present.budget!.versions[0].lines.find(l => l.id === line.id)!.qtyOverride).toBe(50);
    // A real zero (empty schedule) is not a conversion failure and still locks.
    const empty = makeProject(0);
    const zeroLine = addLine(empty, {
      accountId: 'a1', description: 'Zero linked', unit: 'unit-hour', qty: 1, rateCents: 4000,
      source: { kind: 'shootDays' }, conversion: { fromUnit: 'unit-day', toUnit: 'unit-hour' },
    });
    const zeroPlan = lockBudgetVersion(empty, empty.budget!.activeVersionId);
    expect(zeroPlan.unresolved).toEqual([]);
    expect(zeroPlan.pinned[zeroLine.id]).toBe(0);
  });

  it('blocks changing Flat to Quantity while fixed-fee deals reference it, and keeps fixed deals fixed', () => {
    const p = makeProject();
    const line = addLine(p, {
      accountId: 'a1', description: 'Director', unit: 'unit-flat', qty: 3, multiplier: 2, rateCents: 300000,
    });
    const versions = p.budget!.versions;
    const flatRow = p.budget!.units!.findIndex(u => u.id === 'unit-flat');
    const blocked = commitBudgetUnitEdits(p.budget!.units!, [{ row: flatRow, colKey: 'type', value: 'Quantity' }], { versions });
    expect(blocked.ok).toBe(false);
    expect('error' in blocked ? blocked.error : '').toMatch(/1 fixed-fee deal line/);
    // An unreferenced flat unit can still change type.
    const unitsWithCustom = [...p.budget!.units!, { id: 'u-bundle', name: 'Bundle', plural: 'Bundles', type: 'flat' as const }];
    const ok = commitBudgetUnitEdits(unitsWithCustom, [{ row: unitsWithCustom.length - 1, colKey: 'type', value: 'Quantity' }], { versions });
    expect(ok.ok).toBe(true);
    // Defense in depth: even a stored mismatch keeps the explicit fixed deal at Rate-once.
    p.budget!.units = p.budget!.units!.map(u => (u.id === 'unit-flat' ? { ...u, type: 'quantity' } : u));
    const model = computeBudget(p)!;
    const director = flatBudgetLines(model).find(l => l.line.id === line.id)!;
    expect(director.fixedFee).toBe(true);
    expect(director.qty).toBe(1);
    expect(director.multiplier).toBe(1);
    expect(director.localBaseCents).toBe(300000);
  });

  it('keeps update-budget-line actions undoable through the reducer', () => {
    const p = makeProject();
    const line = addLine(p, { accountId: 'a1', description: 'Manual', unit: 'unit-each', qty: 2, rateCents: 100 });
    let state: any = { past: [], present: p, future: [] };
    state = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: line.id, updates: { unit: 'unit-flat', fixedFee: true, rateCents: 5000 } } });
    expect(lineOf(state.present, line.id).localBaseCents).toBe(5000);
    state = reducer(state, { type: 'UNDO' });
    expect(lineOf(state.present, line.id).localBaseCents).toBe(200);
  });
});
