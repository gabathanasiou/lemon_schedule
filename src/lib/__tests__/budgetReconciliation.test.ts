import { describe, it, expect } from 'vitest';
import type { Project } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import {
  activeBudgetVersion, makeBudgetLine, makeBudgetMarkup, makeExpense,
} from '../budget/model';
import { computeBudget } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { buildBudgetSummaryModel, buildCostSummaryModel } from '../budget/summary';
import { buildBudgetReport, buildComparisonReport } from '../reportBudget';
import { buildReportCtx } from '../reportData';
import { getReportFieldMap, resolveReportTokens } from '../reportFields';
import { exportBudgetCsv, exportBudgetJson, parseBudgetJson } from '../budget/export';
import { formatMoney } from '../budget/format';

function projectWithIncentive(withIncentive = true): Project {
  const p = makeBlankProject('Reconciliation');
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'Production', group: 'btl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Costs', sort: 0 }];
  p.budget.groups = [...p.budget.groups, { id: 'g-rebate', name: 'Rebate Eligible' }];
  p.budget.versions[0].lines = [
    makeBudgetLine({ id: 'eligible', accountId: 'a1', description: 'Eligible', unit: 'unit-each', qty: 1, rateCents: 60000000, groups: ['g-rebate'], sort: 0 }),
    makeBudgetLine({ id: 'other', accountId: 'a1', description: 'Other', unit: 'unit-each', qty: 1, rateCents: 40000000, sort: 1 }),
  ];
  if (withIncentive) {
    p.budget.markups = [
      makeBudgetMarkup({
        id: 'm-ordinary', name: 'Contingency', kind: 'markup', calc: 'percent', percent: 5,
        appliesTo: { all: true }, sort: 0,
      }),
      makeBudgetMarkup({
        id: 'm-incentive', name: 'Estimated rebate', kind: 'credit', calc: 'percent', percent: 30,
        appliesTo: { groups: ['g-rebate'] }, estimatedIncentive: true, sort: 1,
      }),
    ];
  }
  return p;
}

describe('Budget F — reconcile gross, estimated incentives and net', () => {
  it('summary shows gross, estimated incentives and net when an incentive exists; compact when none', () => {
    const p = projectWithIncentive(true);
    const model = computeBudget(p)!;
    // 100M costs + 5M ordinary markup = gross 105M; credit 30% of 60M = 18M; net 87M.
    expect(model.totals.grossTotalCents).toBe(105000000);
    expect(model.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(model.totals.netTotalCents).toBe(87000000);
    const summary = buildBudgetSummaryModel({ model });
    expect(summary.headline).toMatchObject({ label: 'Net estimate', value: formatMoney(87000000, model.settings) });
    const metrics = Object.fromEntries(summary.metrics.map(m => [m.key, m.value]));
    expect(metrics.gross).toBe(formatMoney(105000000, model.settings));
    expect(metrics.incentives).toBe(formatMoney(-18000000, model.settings));
    const lines = Object.fromEntries(summary.breakdown.map(l => [l.key, l.value]));
    expect(lines.gross).toBe(formatMoney(105000000, model.settings));
    expect(lines.incentives).toBe(formatMoney(-18000000, model.settings));
    expect(lines.net).toBe(formatMoney(87000000, model.settings));
    expect(summary.legend.join(' ')).toMatch(/Estimated incentives appear below gross/);

    const plain = computeBudget(projectWithIncentive(false))!;
    const compact = buildBudgetSummaryModel({ model: plain });
    expect(compact.headline.label).toBe('Grand total');
    expect(compact.metrics.some(m => m.key === 'gross' || m.key === 'incentives')).toBe(false);
    expect(compact.breakdown.some(l => l.key === 'net')).toBe(false);
  });

  it('Cost Report summary labels the gross spend basis and shows estimated incentives below gross', () => {
    const p = projectWithIncentive(true);
    p.expenses = [
      makeExpense({ id: 'e1', lineId: 'eligible', accountId: 'a1', amountCents: 60000000, status: 'actual', date: '2026-08-10' }),
      makeExpense({ id: 'e2', lineId: 'other', accountId: 'a1', amountCents: 40000000, status: 'actual', date: '2026-08-10' }),
    ];
    const report = computeCostReport(p, { asOf: '2026-08-31' })!;
    expect(report.totals.budgetCents).toBe(105000000); // gross includes ordinary adjustments, excludes incentive
    expect(report.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(report.totals.actualAsOfCents).toBe(100000000);
    expect(report.totals.varianceCents).toBe(5000000); // under gross budget by 5M ordinary markup
    const summary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-08-31', period: 'all', customFrom: '', customTo: '' },
    });
    expect(summary.scopeNotes.join(' ')).toMatch(/Spend basis: gross budget/);
    expect(summary.metrics.find(m => m.key === 'budget')?.title).toMatch(/Gross budget/);
    const budgetLine = summary.breakdown.find(l => l.key === 'budget')!;
    expect(budgetLine.label).toBe('Budget (gross)');
    expect(budgetLine.hint).toMatch(/excludes estimated incentives/);
    expect(summary.breakdown.find(l => l.key === 'estimated-incentives')?.value).toBe(formatMoney(-18000000, report.settings));
  });

  it('print report rows and totals show gross, estimated incentives and net (legacy rows unchanged without incentives)', () => {
    const model = computeBudget(projectWithIncentive(true))!;
    const report = buildBudgetReport(model, { mode: 'topsheet' })!;
    const names = report.rows.map(r => r.cells.name);
    expect(names).toContain('Gross after ordinary adjustments');
    expect(names).toContain('Estimated rebate');
    expect(names).toContain('Estimated incentives');
    expect(names).toContain('Net estimate');
    expect(report.rows.find(r => r.cells.name === 'Gross after ordinary adjustments')?.cells.total).toBe(105000000);
    expect(report.rows.find(r => r.key === 'estimated-incentives')?.cells.total).toBe(-18000000);
    expect(report.rows.find(r => r.kind === 'grand')?.cells.total).toBe(87000000);
    expect(report.totals).toMatchObject({
      grossTotalCents: 105000000,
      estimatedIncentiveCents: -18000000,
      netTotalCents: 87000000,
    });
    const plain = buildBudgetReport(computeBudget(projectWithIncentive(false))!, { mode: 'topsheet' })!;
    expect(plain.rows.some(r => r.cells.name === 'Estimated incentives')).toBe(false);
    expect(plain.rows.find(r => r.kind === 'grand')?.cells.name).toBe('Grand total');
  });

  it('comparison aligns gross, estimated incentives and net across versions', () => {
    const p = projectWithIncentive(true);
    const budget = computeBudget(p)!;
    // Original version without the estimated incentive (ordinary 5% markup only).
    const originalProject = projectWithIncentive(true);
    originalProject.budget!.markups = originalProject.budget!.markups.filter(m => m.id !== 'm-incentive');
    const original = computeBudget(originalProject)!;
    const comparison = buildComparisonReport(budget, original)!;
    const ordinary = comparison.rows.find(r => r.key === 'ordinary')!;
    expect(ordinary.cells).toMatchObject({ name: 'Ordinary adjustments', original: 5000000, budget: 5000000 });
    const gross = comparison.rows.find(r => r.key === 'gross')!;
    expect(gross.cells).toMatchObject({ name: 'Gross after ordinary adjustments', original: 105000000, budget: 105000000 });
    const incentives = comparison.rows.find(r => r.key === 'incentives')!;
    expect(incentives.cells).toMatchObject({ name: 'Estimated incentives', original: 0, budget: -18000000 });
    const grand = comparison.rows.find(r => r.kind === 'grand')!;
    expect(grand.cells).toMatchObject({ name: 'Net estimate', original: 105000000, budget: 87000000 });
    expect(comparison.totals).toMatchObject({
      grossTotalCents: 105000000,
      estimatedIncentiveCents: -18000000,
      netTotalCents: 87000000,
    });
  });

  it('report fields expose gross, estimated incentives and net; existing Grand Total stays net', () => {
    const p = projectWithIncentive(true);
    const ctx = buildReportCtx(p, p.versions[0], p.calendarVersions[0], { sections: [], computedRows: [] });
    const map = getReportFieldMap(p);
    const money = (cents: number) => formatMoney(cents, ctx.budget!.settings);
    expect(resolveReportTokens(ctx, map, '{{budgetGrossTotal}}', undefined)).toBe(money(105000000));
    expect(resolveReportTokens(ctx, map, '{{budgetEstimatedIncentives}}', undefined)).toBe(money(-18000000));
    expect(resolveReportTokens(ctx, map, '{{budgetNet}}', undefined)).toBe(money(87000000));
    expect(resolveReportTokens(ctx, map, '{{budgetGrandTotal}}', undefined)).toBe(money(87000000));
    expect(resolveReportTokens(ctx, map, '{{budgetContingency}}', undefined)).toBe(money(5000000));
    expect(map.budgetGrossTotal.label).toBe('Gross Budget');
    expect(map.budgetEstimatedIncentives.label).toBe('Estimated Incentives');
  });

  it('CSV and JSON round-trip keep gross/incentives/net and the estimated treatment', () => {
    const p = projectWithIncentive(true);
    const csv = exportBudgetCsv(p);
    const lines = csv.split('\n');
    expect(lines).toContain('Gross after ordinary adjustments,1050000.00');
    expect(lines).toContain('Estimated incentives,-180000.00');
    expect(lines).toContain('Net estimate,870000.00');
    // No-incentive budgets keep the exact historical CSV shape (no new summary block).
    const plainCsv = exportBudgetCsv(projectWithIncentive(false));
    expect(plainCsv).not.toContain('Estimated incentives');
    expect(plainCsv).not.toContain('Gross after ordinary adjustments');
    const parsed = parseBudgetJson(exportBudgetJson(p));
    expect(parsed).not.toBeNull();
    const marker = activeBudgetVersion(parsed!)!.lines.length;
    expect(marker).toBe(2);
    const computed = computeBudget({ ...p, budget: parsed! })!;
    expect(computed.totals.grossTotalCents).toBe(105000000);
    expect(computed.totals.estimatedIncentiveCents).toBe(-18000000);
    expect(computed.totals.netTotalCents).toBe(87000000);
    expect(computed.markups.find(m => m.markup.id === 'm-incentive')?.incentive).toBe(true);
    expect(computed.markups.find(m => m.markup.id === 'm-incentive')?.markup.appliesTo?.groups).toEqual(['g-rebate']);
  });
});
