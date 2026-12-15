import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { computeBudget } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { costReportDesign } from '../budget/reportTemplates';
import { exportCostReportCsv, costReportFilename } from '../budget/export';
import { buildCostReportReport } from '../reportBudget';
import { buildReportCtx, costReportScopeFromDesign } from '../reportData';
import { getReportFieldMap, resolveReportTokens } from '../reportFields';
import { makeBudgetLine, makeExpense } from '../budget/model';
import { templateBudget } from '../budget/templates';
import { formatMoney } from '../budget/format';

/**
 * Roadmap 407 + R4 #7: printed/PDF Cost Report and CSV export carry the
 * selected as-of/period scope (never silent today/all-time defaults), and
 * filenames/export notes describe the real scope date.
 */

function costProject() {
  const project = makeBlankProject('Scope Test');
  project.budget = templateBudget('feature');
  const budget = project.budget;
  const account = budget.accounts[0];
  const line = makeBudgetLine({
    accountId: account.id, description: 'Shoot day', qty: 1, rateCents: 100000, unit: 'unit-day',
  });
  budget.versions[0].lines = [line];
  project.expenses = [
    makeExpense({ lineId: line.id, amountCents: 20000, status: 'actual', date: '2026-11-15' }),
    makeExpense({ lineId: line.id, amountCents: 50000, status: 'actual', date: '2026-12-10' }),
  ];
  const model = computeBudget(project)!;
  return { project, line, model };
}

describe('Cost Report print scope (R4 #7)', () => {
  it('places the selected as-of/period on the transient design and its header', () => {
    const design = costReportDesign({
      asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31', periodLabel: 'This month',
    });
    const block = design.blocks.find(b => b.type === 'budgetTable')!;
    expect(block.budgetMode).toBe('costReport');
    expect(block.costAsOf).toBe('2026-12-31');
    expect(block.costPeriod).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(costReportScopeFromDesign(design)).toEqual({
      asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31',
    });
    const header = design.blocks.filter(b => b.type === 'text').map(b => b.text || '').join('\n');
    expect(header).toContain('As of {{crAsOf}}');
    expect(header).toContain('Period: This month (2026-12-01 → 2026-12-31)');

    // Default design keeps the old behaviour (no scope → print date/all time).
    const plain = costReportDesign();
    expect(costReportScopeFromDesign(plain)).toBeUndefined();
    expect(plain.blocks.find(b => b.type === 'budgetTable')?.costAsOf).toBeUndefined();
    expect(plain.blocks.find(b => b.type === 'budgetTable')?.costPeriod).toBeUndefined();
  });

  it('recomputes the print context and table with the selected scope so tokens match the screen', () => {
    const { project, model } = costProject();
    const selected = computeCostReport(project, {
      asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31', budget: model,
    })!;
    expect(selected.totals.actualCents).toBe(50000);
    expect(selected.totals.actualAsOfCents).toBe(70000);

    const design = costReportDesign({
      asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31', periodLabel: 'This month',
    });
    const scope = costReportScopeFromDesign(design);
    const ctx = buildReportCtx(
      project, project.versions[0], project.calendarVersions[0],
      { sections: [], computedRows: [] },
      undefined,
      scope,
    );
    expect(ctx.costReport?.asOf).toBe('2026-12-31');
    expect(ctx.costReport?.from).toBe('2026-12-01');
    expect(ctx.costReport?.to).toBe('2026-12-31');
    expect(ctx.costReport?.periodApplied).toBe(true);
    expect(ctx.costReport?.totals.actualCents).toBe(selected.totals.actualCents);
    expect(ctx.costReport?.totals.actualAsOfCents).toBe(selected.totals.actualAsOfCents);

    const fieldMap = getReportFieldMap(project);
    const settings = ctx.costReport!.settings;
    expect(resolveReportTokens(ctx, fieldMap, '{{crAsOf}}', undefined)).toBe('2026-12-31');
    expect(resolveReportTokens(ctx, fieldMap, '{{crActualTotal}}', undefined)).toBe(formatMoney(50000, settings));
    expect(resolveReportTokens(ctx, fieldMap, '{{crEfcTotal}}', undefined))
      .toBe(formatMoney(selected.totals.efcCents, settings));

    // The table block's own scope options produce the same selected figures.
    const block = design.blocks.find(b => b.type === 'budgetTable')!;
    const table = buildCostReportReport(project, ctx.budget, {
      asOf: block.costAsOf,
      from: block.costPeriod?.from,
      to: block.costPeriod?.to,
    })!;
    const tableLine = table.rows.find(r => r.kind === 'line' && r.cells.description === 'Shoot day')!;
    expect(tableLine.cells.actual).toBe(50000);
    expect(tableLine.cells.actualAsOf).toBe(70000);
  });
});

describe('Cost Report CSV scope metadata + filename (R4 #7)', () => {
  it('writes the selected as-of/period metadata row and a filename stamped with the as-of date', () => {
    const { project, model } = costProject();
    const selected = computeCostReport(project, {
      asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31', budget: model,
    })!;
    const csv = exportCostReportCsv(selected, 'This month');
    const lines = csv.split('\n');
    expect(lines[0].startsWith('Row,Category,Account,Description,Budget,Actual,Actual (as of)')).toBe(true);
    const meta = lines[lines.length - 1];
    expect(meta).toContain('# Scope: As of 2026-12-31');
    expect(meta).toContain('Period: This month (2026-12-01 → 2026-12-31)');
    expect(meta).toContain('EFC/variance/% used stay as of 2026-12-31');
    // The line row carries the period actual 500.00 and the as-of actual 700.00.
    const shootLine = lines.find(l => l.startsWith('Line,') && l.includes('Shoot day'))!;
    expect(shootLine).toContain(',500.00,700.00,');

    // All-time default metadata still states the as-of date.
    const all = computeCostReport(project, { asOf: '2026-12-31', budget: model })!;
    const allMeta = exportCostReportCsv(all).split('\n').pop()!;
    expect(allMeta).toContain('# Scope: As of 2026-12-31');
    expect(allMeta).toContain('Period: All time');

    expect(costReportFilename(project, 'csv', '2026-12-31')).toBe('Scope-Test-cost-report-as-of-2026-12-31.csv');
    // Fallback for callers without an as-of date still sanitises the project title.
    expect(costReportFilename(project, 'json')).toMatch(/^Scope-Test-cost-report-as-of-\d{4}-\d{2}-\d{2}\.json$/);
  });
});
