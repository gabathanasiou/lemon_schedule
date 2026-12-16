import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeBlankProject } from '../../store/reducer';
import { featureBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { computeBudget } from '../budget/calc';
import {
  budgetReportIncomplete,
  buildBudgetReport,
  buildComparisonReport,
  buildCostReportReport,
} from '../reportBudget';
import ReportBudgetTable from '../../components/reports/ReportBudgetTable';
import type { ReportBlock } from '../../types';

/**
 * Canonical BudgetModel completeness flags (`totalsIncomplete`,
 * `formulaErrorCount`, `formulaErrorLineIds`) flow into report tables,
 * renderer note and CSV export; healthy budgets stay quiet/unchanged.
 */

function budgetProject() {
  const project = makeBlankProject('Incomplete Report Test');
  project.budget = featureBudget();
  const account = project.budget.accounts.find(a => a.number === '1100')!;
  const version = activeBudgetVersion(project.budget)!;
  version.lines = [
    makeBudgetLine({ accountId: account.id, description: 'Screenplay', qty: 1, rateCents: 600000, sort: 0 }),
  ];
  return { project, account };
}

function addBrokenLine(project: ReturnType<typeof budgetProject>['project'], accountId: string, description: string) {
  const version = activeBudgetVersion(project.budget)!;
  const line = makeBudgetLine({ accountId, description, qty: 1, rateCents: 1000, unit: 'unit-day', qtyFormula: 'LINK_QTY' });
  version.lines = [...version.lines, line];
  return line;
}

const includeHealthy = (html: string) => {
  expect(html).not.toContain('data-report-budget-incomplete');
  expect(html).not.toContain('Incomplete totals');
};

describe('report budget incomplete flags (canonical BudgetModel passthrough)', () => {
  it('healthy budgets carry complete flags and no note', () => {
    const { project } = budgetProject();
    const model = computeBudget(project)!;
    expect(model.totalsIncomplete).toBe(false);
    expect(model.formulaErrorCount).toBe(0);
    expect(model.formulaErrorLineIds).toEqual([]);

    for (const mode of ['topsheet', 'accounts', 'lines'] as const) {
      const report = buildBudgetReport(model, { mode })!;
      expect(report.totalsIncomplete).toBe(false);
      expect(report.formulaErrorCount).toBe(0);
      expect(report.formulaErrorLineIds).toEqual([]);
      expect(budgetReportIncomplete(report)).toBeNull();
    }
  });

  it('budget modes expose formula-error flags and a count-bearing message', () => {
    const { project, account } = budgetProject();
    const broken = addBrokenLine(project, account.id, 'Broken link');
    const model = computeBudget(project)!;
    expect(model.totalsIncomplete).toBe(true);
    expect(model.formulaErrorCount).toBe(1);
    expect(model.formulaErrorLineIds).toEqual([broken.id]);

    const report = buildBudgetReport(model, { mode: 'lines' })!;
    expect(report.totalsIncomplete).toBe(true);
    expect(report.formulaErrorCount).toBe(1);
    expect(report.formulaErrorLineIds).toEqual([broken.id]);
    expect(budgetReportIncomplete(report)).toEqual({
      count: 1,
      message: 'Incomplete totals — 1 line with formula errors',
    });

    const plural = budgetReportIncomplete({ totalsIncomplete: true, formulaErrorCount: 3 });
    expect(plural).toEqual({ count: 3, message: 'Incomplete totals — 3 lines with formula errors' });
  });

  it('cost report reads the same underlying budget model flags', () => {
    const { project, account } = budgetProject();
    const healthy = buildCostReportReport(project, computeBudget(project)!, { asOf: '2026-12-31' })!;
    expect(healthy.totalsIncomplete).toBe(false);
    expect(healthy.formulaErrorCount).toBe(0);
    expect(budgetReportIncomplete(healthy)).toBeNull();

    const broken = addBrokenLine(project, account.id, 'Broken link');
    const model = computeBudget(project)!;
    const report = buildCostReportReport(project, model, { asOf: '2026-12-31' })!;
    expect(report.totalsIncomplete).toBe(true);
    expect(report.formulaErrorCount).toBe(1);
    expect(report.formulaErrorLineIds).toEqual([broken.id]);
  });

  it('comparison flags incomplete when either the primary or original model is incomplete', () => {
    const { project, account } = budgetProject();
    const base = activeBudgetVersion(project.budget)!;
    const brokenLine = makeBudgetLine({
      accountId: account.id, description: 'Broken link', qty: 1, rateCents: 1000, unit: 'unit-day', qtyFormula: 'LINK_QTY',
    });
    const brokenVersion = { ...base, id: 'v02', name: 'v02', lines: [...base.lines, brokenLine] };
    project.budget!.versions = [base, brokenVersion];
    project.budget!.activeVersionId = brokenVersion.id;

    const primary = computeBudget(project)!;
    const original = computeBudget(project, { versionId: base.id })!;
    expect(primary.totalsIncomplete).toBe(true);
    expect(original.totalsIncomplete).toBe(false);

    const forward = buildComparisonReport(primary, original)!;
    expect(forward.totalsIncomplete).toBe(true);
    expect(forward.formulaErrorCount).toBe(1);
    expect(forward.formulaErrorLineIds).toEqual([brokenLine.id]);

    // Healthy primary vs incomplete original is also incomplete.
    const reversed = buildComparisonReport(original, primary)!;
    expect(reversed.totalsIncomplete).toBe(true);
    expect(reversed.formulaErrorCount).toBe(1);

    const healthyBoth = buildComparisonReport(original, original)!;
    expect(healthyBoth.totalsIncomplete).toBe(false);
    expect(healthyBoth.formulaErrorCount).toBe(0);
    expect(budgetReportIncomplete(healthyBoth)).toBeNull();
  });
});

describe('ReportBudgetTable incomplete note', () => {
  const block = (budgetMode: ReportBlock['budgetMode']): ReportBlock => ({
    id: 'bt', type: 'budgetTable', budgetMode,
  });

  it('renders no note for healthy budgets', () => {
    const { project } = budgetProject();
    const ctx = { project, budget: computeBudget(project)! } as any;
    const html = renderToStaticMarkup(React.createElement(ReportBudgetTable, { block: block('lines'), ctx }));
    expect(html).toContain('class="report-table-cols"');
    includeHealthy(html);
  });

  it('renders a print-safe status note with count outside the measured rows for incomplete budgets', () => {
    const { project, account } = budgetProject();
    addBrokenLine(project, account.id, 'Broken link');
    const ctx = { project, budget: computeBudget(project)! } as any;
    const html = renderToStaticMarkup(React.createElement(ReportBudgetTable, { block: block('lines'), ctx }));
    expect(html).toContain('role="status"');
    expect(html).toContain('data-report-budget-incomplete="true"');
    expect(html).toContain('data-report-budget-incomplete-count="1"');
    expect(html).toContain('Incomplete totals — 1 line with formula errors');
    expect(html).toContain('#fffbeb');
    // The note is not a paginator row (row ranges stay header + model rows).
    const rowsBefore = (renderToStaticMarkup(React.createElement(ReportBudgetTable, {
      block: block('lines'), ctx: { project, budget: computeBudget(project)! } as any, rowRange: [1, 2],
    })).match(/class="rm-row"/g) || []).length;
    const healthyRows = (() => {
      const healthy = budgetProject().project;
      const healthyCtx = { project: healthy, budget: computeBudget(healthy)! } as any;
      return (renderToStaticMarkup(React.createElement(ReportBudgetTable, {
        block: block('lines'), ctx: healthyCtx, rowRange: [1, 2],
      })).match(/class="rm-row"/g) || []).length;
    })();
    expect(rowsBefore).toBe(healthyRows);
  });

  it('shows the note on the first fragment only (never repeated on continuation pages)', () => {
    const { project, account } = budgetProject();
    addBrokenLine(project, account.id, 'Broken link');
    const ctx = { project, budget: computeBudget(project)! } as any;
    const first = renderToStaticMarkup(React.createElement(ReportBudgetTable, {
      block: block('lines'), ctx, rowRange: [0, 1],
    }));
    const continuation = renderToStaticMarkup(React.createElement(ReportBudgetTable, {
      block: block('lines'), ctx, rowRange: [1, 3], repeatTableHeader: true,
    }));
    expect(first).toContain('data-report-budget-incomplete="true"');
    expect(first).toContain('data-report-budget-incomplete-count="1"');
    includeHealthy(continuation);
  });
});
