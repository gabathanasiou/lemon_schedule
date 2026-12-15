import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { computeBudget } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { buildBudgetRows, buildCostRows } from '../budget/gridRows';
import { BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT, fullCopyColumnsFromLayout } from '../budget/columnLayout';
import { buildTableCopyModel } from '../tableCopy';
import { formatMoney } from '../budget/format';
import { makeBudgetFringe, makeBudgetLine, makeExpense } from '../budget/model';
import { templateBudget } from '../budget/templates';

/**
 * Roadmap 403 + R4 #6: whole-table copy emits raw spreadsheet-ready numbers
 * for computed money/fringe/variance/% cells while display fields keep the
 * formatted currency/prose strings.
 */

function budgetWithFringe(spend = false) {
  const project = makeBlankProject('Copy Values');
  project.budget = templateBudget('feature');
  const budget = project.budget;
  const fringe = makeBudgetFringe({ name: 'Tax', calc: 'percent', percent: 10 });
  budget.fringes = [fringe];
  const account = budget.accounts[0];
  const line = makeBudgetLine({
    accountId: account.id, description: 'Lens rental', qty: 2, rateCents: 5000,
    unit: 'unit-day', fringes: [fringe.id],
  });
  budget.versions[0].lines = [line];
  if (spend) {
    project.expenses = [
      makeExpense({ lineId: line.id, amountCents: 30000, status: 'actual', date: '2026-12-10' }),
    ];
  }
  const model = computeBudget(project)!;
  return { project, budget, line, fringe, model };
}

function copyColumns(layout: readonly { key: string; label: string }[]) {
  return fullCopyColumnsFromLayout(layout as any).map(c => ({ key: c.key, label: c.label }));
}

describe('Budget sheet whole-table copy values are raw numbers (R4 #6)', () => {
  it('copies computed band totals/fringes as decimals, not formatted currency', () => {
    const { model } = budgetWithFringe();
    const rows = buildBudgetRows(model, null, model.settings);
    const settings = model.settings;
    const category = rows.find(r => r.kind === 'category')!;
    const account = rows.find(r => r.kind === 'account')!;
    const line = rows.find(r => r.kind === 'line')!;

    // Display fields remain the canonical formatted currency strings.
    expect(category.fringesDisplay).toBe(formatMoney(1000, settings));
    expect(category.totalDisplay).toBe(formatMoney(11000, settings));
    expect(line.totalDisplay).toBe(formatMoney(11000, { ...settings, currencySymbol: line.curSymbol }));
    // Raw copy values: plain decimals (line total is local currency; bands base).
    expect(category.fringes).toBe('10.00');
    expect(category.total).toBe('110.00');
    expect(account.fringes).toBe('10.00');
    expect(account.total).toBe('110.00');
    expect(line.qty).toBe('2');
    expect(line.rate).toBe('50.00');
    expect(line.total).toBe('110.00');
    expect(line.fringes).toBe('Tax');
    // Markups copy a signed decimal too.
    const markup = rows.find(r => r.kind === 'markup')!;
    expect(markup.total).toMatch(/^-?\d+\.\d{2}$/);
    expect(markup.totalDisplay).toContain(settings.currencySymbol);
  });

  it('projects the Budget grid into TSV with numeric totals/fringes and no symbols or prose', () => {
    const { model } = budgetWithFringe();
    const rows = buildBudgetRows(model, null, model.settings);
    const modelCopy = buildTableCopyModel({
      rows,
      viewColumns: copyColumns(BUDGET_COLUMN_LAYOUT),
      allColumns: copyColumns(BUDGET_COLUMN_LAYOUT),
      getValue: (row, key) => (row as unknown as Record<string, string>)[key],
    }, 'all');
    expect(modelCopy.headers).toContain('Total');
    expect(modelCopy.headers).toContain('Fringes');
    const totalIndex = modelCopy.headers.indexOf('Total');
    const fringesIndex = modelCopy.headers.indexOf('Fringes');
    // Category row: raw totals/fringes; markup and line values are plain numbers.
    expect(modelCopy.rows[0][fringesIndex]).toBe('10.00');
    expect(modelCopy.rows[0][totalIndex]).toBe('110.00');
    for (const row of modelCopy.rows) {
      expect(row[totalIndex]).toMatch(/^-?\d+(\.\d+)?$/);
      expect(Number(row[totalIndex])).not.toBeNaN();
    }
    // No formatted money leaked into the numeric columns.
    const numericCells = modelCopy.rows.map(row => row[totalIndex]).join(' ');
    expect(numericCells).not.toMatch(/[£$€,]/);
    const fringeCells = modelCopy.rows.map(row => row[fringesIndex]);
    expect(fringeCells.some(v => /[£$€]/.test(v))).toBe(false);
  });
});

describe('Cost Report sheet whole-table copy values are raw numbers (R4 #6)', () => {
  it('copies budget/actual/committed/ETC/EFC/variance/% Used numerically while display keeps prose', () => {
    const { project, model } = budgetWithFringe(true);
    const report = computeCostReport(project, { asOf: '2026-12-31', budget: model })!;
    const settings = report.settings;
    const rows = buildCostRows(report, null, settings);
    const modelCopy = buildTableCopyModel({
      rows,
      viewColumns: copyColumns(COST_COLUMN_LAYOUT),
      allColumns: copyColumns(COST_COLUMN_LAYOUT),
      getValue: (row, key) => (row as unknown as Record<string, string>)[key],
    }, 'all');
    const labelOf = (key: string) => copyColumns(COST_COLUMN_LAYOUT).find(c => c.key === key)!.label;
    const col = (key: string) => modelCopy.headers.indexOf(labelOf(key));
    const rowOf = (kind: string) => rows.find(r => r.kind === kind)!;
    const cat = rowOf('category');
    const line = rowOf('line');
    const catModel = report.categories[0].row;
    const lineModel = report.categories[0].accounts[0].lines[0];

    expect(cat.budgetDisplay).toBe(formatMoney(catModel.budgetCents, settings));
    expect(cat.actualDisplay).toBe(formatMoney(30000, settings));
    // Spend exceeds budget → over-budget wording in display, signed number in copy.
    expect(cat.varianceDisplay).toContain('over');
    expect(cat.percentDisplay).toMatch(/%$/);

    // Raw fields: money decimals, signed variance, percent points without '%'.
    expect(cat.actual).toBe('300.00');
    expect(cat.budget).toBe((catModel.budgetCents / 100).toFixed(2));
    expect(line.budget).toBe((lineModel.budgetCents / 100).toFixed(2));
    expect(line.etc).toBe((lineModel.etcCents / 100).toFixed(2));
    expect(Number(cat.variance)).toBeLessThan(0);
    expect(cat.variance).not.toContain('budget');
    expect(cat.percent).toMatch(/^\d+\.\d$/);
    expect(cat.percent).not.toContain('%');
    expect(cat.percent).toBe(catModel.percentUsed.toFixed(1));
    expect(line.percent).toBe(lineModel.percentUsed.toFixed(1));

    const costCols = ['budget', 'actual', 'committed', 'etc', 'efc', 'variance', 'percent'];
    for (const key of costCols) {
      const index = col(key);
      expect(index).toBeGreaterThanOrEqual(0);
      for (const value of modelCopy.rows.map(r => r[index])) {
        expect(value).toMatch(/^-?\d+(\.\d+)?$/);
        expect(Number(value)).not.toBeNaN();
        expect(value).not.toMatch(/[£$€,%]/);
      }
    }
    // ETC band rows carry the computed aggregate numerically (not blank/formatted).
    const catEtc = modelCopy.rows[0][col('etc')];
    expect(catEtc).toMatch(/^\d+\.\d{2}$/);
  });

  it('copies zero variance as numeric 0.00 (never "On budget")', () => {
    const { project, model } = budgetWithFringe(false);
    const report = computeCostReport(project, { asOf: '2026-12-31', budget: model })!;
    const rows = buildCostRows(report, null, report.settings);
    const modelCopy = buildTableCopyModel({
      rows,
      viewColumns: copyColumns(COST_COLUMN_LAYOUT),
      allColumns: copyColumns(COST_COLUMN_LAYOUT),
      getValue: (row, key) => (row as unknown as Record<string, string>)[key],
    }, 'view');
    const varianceIndex = modelCopy.headers.indexOf('Variance');
    expect(varianceIndex).toBeGreaterThanOrEqual(0);
    for (const value of modelCopy.rows.map(r => r[varianceIndex])) {
      expect(value).toBe('0.00');
      expect(value).not.toBe('On budget');
    }
    expect(rows.every(row => row.varianceDisplay === 'On budget')).toBe(true);
  });
});
