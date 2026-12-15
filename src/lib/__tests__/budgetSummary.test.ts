import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import { computeBudget } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { formatMoney, formatPercent } from '../budget/format';
import { buildCostRows, varianceLabel } from '../budget/gridRows';
import { makeBudgetLine, makeExpense } from '../budget/model';
import { buildBudgetSummaryModel, buildCostSummaryModel } from '../budget/summary';
import { templateBudget } from '../budget/templates';

/**
 * Roadmap 407 — compact summary + expandable breakdown models and the explicit
 * variance wording ("On budget" for zero) built from canonical read models.
 */

function budgetProject() {
  const project = makeBlankProject('Summary Test');
  project.budget = templateBudget('feature');
  const budget = project.budget;
  const account = budget.accounts[0];
  const line = makeBudgetLine({
    accountId: account.id, description: 'Lens rental', qty: 2, rateCents: 5000, unit: 'unit-day',
  });
  budget.versions[0].lines = [line];
  const model = computeBudget(project)!;
  return { project, budget, line, model };
}

describe('budget summary model (roadmap 407)', () => {
  it('shows one headline total with ATL/BTL/Post chips and canonical breakdown values', () => {
    const { model } = budgetProject();
    const summary = buildBudgetSummaryModel({ model, today: '2026-12-15' });
    const settings = model.settings;
    expect(summary.mode).toBe('budget');
    expect(summary.headline).toEqual({
      label: 'Grand total',
      value: formatMoney(model.totals.grandTotalCents, settings),
      scopeLabel: 'Whole budget',
    });
    expect(summary.metrics.map(m => [m.key, m.value])).toEqual([
      ['atl', formatMoney(model.totals.byGroup.atl, settings)],
      ['btl', formatMoney(model.totals.byGroup.btl, settings)],
      ['post', formatMoney(model.totals.byGroup.post, settings)],
    ]);
    const line = (key: string) => summary.breakdown.find(row => row.key === key)!;
    expect(line('base').value).toBe(formatMoney(model.totals.baseCents, settings));
    expect(line('fringes').value).toBe(formatMoney(model.totals.fringeCents, settings));
    expect(line('markups').value).toBe(formatMoney(model.totals.markupCents, settings));
    // Breakdown still reconciles with the canonical total (engine maths, not UI arithmetic).
    expect(model.totals.baseCents + model.totals.fringeCents + model.totals.markupCents)
      .toBe(model.totals.grandTotalCents);
    expect(line('atl-detail').hint).toContain(formatPercent(model.totals.percentByGroup.atl, 1));
    expect(line('btl-detail').label).toBe('Below the line (BTL)');
    expect(line('post-detail').label).toBe('Post-production (Post)');
    expect(summary.legend.join(' ')).toMatch(/ATL = above the line/);
    expect(summary.legend.join(' ')).toMatch(/Mult = multiplier/);
    expect(summary.legend.join(' ')).toMatch(/Currency: line Rate and Total are in the line currency/);
  });

  it('flags incomplete totals from canonical model fields and stays quiet when complete', () => {
    const { project, budget, model } = budgetProject();
    expect(model.totalsIncomplete).toBe(false);
    const complete = buildBudgetSummaryModel({ model });
    expect(complete.incomplete).toBeNull();

    project.budget = budget;
    const account = budget.accounts[0];
    const broken = makeBudgetLine({
      accountId: account.id, description: 'Broken link', qty: 1, rateCents: 1000, unit: 'unit-day',
      qtyFormula: 'LINK_QTY',
    });
    budget.versions[0].lines = [...budget.versions[0].lines, broken];
    const brokenModel = computeBudget(project)!;
    expect(brokenModel.totalsIncomplete).toBe(true);
    expect(brokenModel.formulaErrorCount).toBe(1);
    const summary = buildBudgetSummaryModel({ model: brokenModel });
    expect(summary.incomplete).toEqual({
      label: 'Incomplete',
      count: 1,
      title: 'Totals exclude 1 line with formula errors — fix the flagged cells',
    });

    const report = computeCostReport(project, { asOf: '2026-12-31', budget: brokenModel })!;
    const costComplete = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
    });
    expect(costComplete.incomplete).toBeNull();
    const costSummary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      totalsIncomplete: brokenModel.totalsIncomplete,
      formulaErrorCount: brokenModel.formulaErrorCount,
    });
    expect(costSummary.incomplete).toEqual(summary.incomplete);
  });

  it('keeps distinct scoped totals and export scope notes', () => {
    const { model } = budgetProject();
    const category = model.categories[0];
    const settings = model.settings;
    const summary = buildBudgetSummaryModel({
      model,
      focusCategory: category,
      filter: { active: true, counts: { shown: 2, total: 6 } },
      today: '2026-12-15',
    });
    const scope = summary.scopeNotes.join('\n');
    expect(scope).toContain(`Whole budget · version ${model.version.name}`);
    expect(scope).toContain(`Selected category: ${category.category.number} ${category.category.name}`);
    expect(scope).toContain(formatMoney(category.totalCents, settings));
    expect(scope).toContain(formatPercent(category.percentOfGrand, 1));
    expect(scope).toContain('showing 2 of 6 rows; totals remain the whole budget');
    const exportText = summary.exportNotes.join('\n');
    expect(exportText).toContain('CSV export: active version');
    expect(exportText).toContain('whole budget');
    expect(exportText).toContain('file named with project + version (no date stamp)');
    expect(exportText).toContain('JSON export: whole budget with chart, library and all versions');
    // Filter off omits the filtered scope line.
    const plain = buildBudgetSummaryModel({ model, today: '2026-12-15' });
    expect(plain.scopeNotes.join('\n')).not.toContain('Filtered view');
  });
});

describe('cost summary model (roadmap 407)', () => {
  function costCase(options: { etcCents?: number; expenses?: { amountCents: number; date: string; lineLinked?: boolean }[] } = {}) {
    const project = makeBlankProject('Cost Summary Test');
    project.budget = templateBudget('feature');
    const budget = project.budget;
    const account = budget.accounts[0];
    const line = makeBudgetLine({
      accountId: account.id, description: 'Set operations', qty: 1, rateCents: 100000, unit: 'unit-day',
      etcCents: options.etcCents,
    });
    budget.versions[0].lines = [line];
    project.expenses = (options.expenses || []).map(expense => makeExpense({
      lineId: expense.lineLinked ? line.id : undefined,
      accountId: expense.lineLinked ? undefined : account.id,
      amountCents: expense.amountCents,
      status: 'actual',
      date: expense.date,
    }));
    const model = computeBudget(project)!;
    const report = computeCostReport(project, { asOf: '2026-12-31', budget: model })!;
    return { project, budget, line, model, report };
  }

  it('formats the compact metrics, full breakdown and definitions from the cost read model', () => {
    const { model, report } = costCase({ expenses: [{ amountCents: 30000, date: '2026-12-10', lineLinked: true }] });
    const settings = report.settings;
    const summary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      versionName: model.version.name,
      today: '2026-12-15',
    });
    const totals = report.totals;
    expect(summary.mode).toBe('cost');
    expect(summary.headline).toEqual({
      label: 'EFC',
      value: formatMoney(totals.efcCents, settings),
      scopeLabel: 'Whole cost report',
    });
    expect(summary.metrics.map(m => [m.key, m.value])).toEqual([
      ['budget', formatMoney(totals.budgetCents, settings)],
      ['actual', formatMoney(totals.actualCents, settings)],
      ['percent', formatPercent(totals.percentUsed, 1)],
    ]);
    const line = (key: string) => summary.breakdown.find(row => row.key === key)!;
    expect(line('budget').hint).toContain(formatMoney(totals.markupCents, settings));
    expect(line('actual').value).toBe(formatMoney(totals.actualCents, settings));
    expect(line('actual').label).toBe('Actual (as of 2026-12-31)');
    expect(line('committed').value).toBe(formatMoney(totals.committedCents, settings));
    expect(line('etc').label).toContain('estimate to complete');
    expect(line('etc').value).toBe(formatMoney(totals.etcCents, settings));
    expect(line('efc').label).toContain('estimate at completion');
    expect(line('efc').value).toBe(formatMoney(totals.efcCents, settings));
    expect(line('variance').value).toBe(varianceLabel(totals.varianceCents, settings));
    expect(line('percent').value).toBe(formatPercent(totals.percentUsed, 1));
    expect(summary.legend.join(' ')).toMatch(/ETC = estimate to complete/);
    expect(summary.legend.join(' ')).toMatch(/EFC = estimate at completion/);
    expect(summary.legend.join(' ')).toMatch(/On budget = exactly zero/);
    expect(summary.scopeNotes.join('\n')).toContain('As of 2026-12-31');
    expect(summary.exportNotes.join('\n')).toContain('CSV export: whole cost report');
    expect(summary.exportNotes.join('\n')).toContain('as of 2026-12-31');
    expect(summary.exportNotes.join('\n')).toContain('filename dated 2026-12-31 (as-of date)');
    expect(summary.exportNotes.join('\n')).toContain('scope metadata row appended');
  });

  it('zero variance reads "On budget" in the summary, legend and grid rows', () => {
    // No lines, no expenses → budget, EFC and variance are all exactly zero.
    const project = makeBlankProject('On Budget');
    project.budget = templateBudget('feature');
    const model = computeBudget(project)!;
    const report = computeCostReport(project, { asOf: '2026-12-31', budget: model })!;
    expect(report.totals.varianceCents).toBe(0);
    const summary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      today: '2026-12-15',
    });
    expect(summary.variance).toEqual({ label: 'On budget', tone: 'neutral', direction: 'on', cents: 0 });
    expect(summary.breakdown.find(row => row.key === 'variance')?.value).toBe('On budget');
    expect(summary.breakdown.find(row => row.key === 'variance')?.tone).toBe('muted');
    const rows = buildCostRows(report, null, report.settings);
    expect(rows.length).toBeGreaterThan(0);
    // Raw copy value stays spreadsheet numeric; the display field carries prose.
    expect(rows.every(row => row.variance === '0.00' && row.varianceDisplay === 'On budget' && row.varianceTone === '')).toBe(true);
    expect(varianceLabel(0, report.settings)).toBe('On budget');
  });

  it('under and over variance wording plus large negative formatting use canonical money formatting', () => {
    // EFC 0 → variance = full budget (including the template's contingency markup) under.
    const under = costCase({ etcCents: 0 });
    expect(under.report.totals.varianceCents).toBe(under.report.totals.budgetCents);
    const underSummary = buildCostSummaryModel({
      report: under.report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      today: '2026-12-15',
    });
    expect(underSummary.variance.tone).toBe('good');
    expect(underSummary.variance.direction).toBe('under');
    expect(underSummary.variance.label).toBe(`↓ ${formatMoney(under.report.totals.varianceCents, under.report.settings)} under`);

    // ETC override $1,500 over the $1,100 budget → negative variance (over).
    const over = costCase({ etcCents: 150000 });
    expect(over.report.totals.varianceCents).toBe(over.report.totals.budgetCents - 150000);
    expect(over.report.totals.varianceCents).toBeLessThan(0);
    const overSummary = buildCostSummaryModel({
      report: over.report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      today: '2026-12-15',
    });
    expect(overSummary.variance.tone).toBe('bad');
    expect(overSummary.variance.direction).toBe('over');
    expect(overSummary.variance.label).toBe(`↑ ${formatMoney(-over.report.totals.varianceCents, over.report.settings)} over`);
    const overRows = buildCostRows(over.report, null, over.report.settings);
    const overLine = overRows.find(row => row.kind === 'line')!;
    expect(overLine.variance).toBe('-500.00');
    expect(overLine.varianceDisplay).toBe(`↑ ${formatMoney(50000, over.report.settings)} over`);
    expect(overLine.varianceTone).toBe('bad');

    // Large negative overrun stays grouped (no truncation/float drift) and honours
    // the budget negative style (parentheses) where formatMoney is used directly.
    const huge = costCase({ etcCents: 12345678900 });
    const hugeSummary = buildCostSummaryModel({
      report: huge.report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      today: '2026-12-15',
    });
    const hugeOver = Math.abs(huge.report.totals.varianceCents);
    expect(hugeSummary.variance.label).toBe(`↑ ${formatMoney(hugeOver, huge.report.settings)} over`);
    expect(hugeSummary.variance.label).toMatch(/\d{3},/);
    expect(formatMoney(-12345678900, { ...huge.report.settings, negativeStyle: 'parentheses' }))
      .toBe('($123,456,789)');
    expect(formatMoney(-12345678900, { ...huge.report.settings, negativeStyle: 'minus' }))
      .toBe('-$123,456,789');
  });

  it('separates period Actual from as-of Actual and keeps EFC/variance as-of', () => {
    const { model, report } = (() => {
      const project = makeBlankProject('Period Test');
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
      const report = computeCostReport(project, {
        asOf: '2026-12-31', from: '2026-12-01', to: '2026-12-31', budget: model,
      })!;
      return { model, report };
    })();
    expect(report.periodApplied).toBe(true);
    expect(report.totals.actualCents).toBe(50000);
    expect(report.totals.actualAsOfCents).toBe(70000);
    const settings = report.settings;
    const summary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'month', customFrom: '', customTo: '' },
      versionName: model.version.name,
      today: '2026-12-15',
    });
    expect(summary.metrics.find(m => m.key === 'actual')?.label).toBe('Actual (period)');
    expect(summary.metrics.find(m => m.key === 'actual')?.value).toBe(formatMoney(50000, settings));
    const line = (key: string) => summary.breakdown.find(row => row.key === key)!;
    expect(line('actual').label).toBe('Actual (This month)');
    expect(line('actual').value).toBe(formatMoney(50000, settings));
    expect(line('actual-as-of').value).toBe(formatMoney(70000, settings));
    expect(line('efc').value).toBe(formatMoney(report.totals.efcCents, settings));
    const scope = summary.scopeNotes.join('\n');
    expect(scope).toContain('Period: This month');
    expect(scope).toContain('Period narrows Actual only');
    expect(scope).toContain('stay as of 2026-12-31');
    expect(summary.exportNotes.join('\n')).toContain('period This month');
  });

  it('keeps category and filtered scopes distinct from whole-report totals', () => {
    const { model, report } = costCase({ expenses: [{ amountCents: 30000, date: '2026-12-10', lineLinked: true }] });
    const category = report.categories[0];
    const summary = buildCostSummaryModel({
      report,
      period: { asOf: '2026-12-31', period: 'all', customFrom: '', customTo: '' },
      versionName: model.version.name,
      focusCategory: category,
      filter: { active: true, counts: { shown: 1, total: 5 } },
      today: '2026-12-15',
    });
    const scope = summary.scopeNotes.join('\n');
    expect(scope).toContain(`Selected category: ${category.number} ${category.name}`);
    expect(scope).toContain(formatMoney(category.row.efcCents, report.settings));
    expect(scope).toContain('showing 1 of 5 rows; totals remain the whole cost report');
    // Whole-report headline stays whole-report even when a category is focused.
    expect(summary.headline.value).toBe(formatMoney(report.totals.efcCents, report.settings));
  });
});
