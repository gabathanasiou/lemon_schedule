import React from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Minus, TriangleAlert } from 'lucide-react';
import type { BudgetModel, ComputedBudgetCategory } from '../../lib/budget/calc';
import type { CostCategoryNode, CostReportModel } from '../../lib/budget/costReport';
import { isoToday } from '../../lib/budget/model';
import type { PeriodKey } from '../../lib/budget/period';
import {
  buildBudgetSummaryModel, buildCostSummaryModel, type SummaryMetric, type SummaryTone,
} from '../../lib/budget/summary';

export interface BudgetKpisProps {
  mode: 'budget' | 'cost';
  model: BudgetModel;
  report: CostReportModel | null;
  /** Cost Report as-of/period state (same object the toolbar edits). */
  costPeriod?: { asOf: string; period: PeriodKey; customFrom: string; customTo: string };
  versionName?: string;
  focusCategory?: ComputedBudgetCategory | null;
  focusCostCategory?: CostCategoryNode | null;
  filter?: { active: boolean; counts?: { shown: number; total: number } };
}

function toneClass(tone?: SummaryTone): string {
  if (tone === 'muted') return 'text-[color:var(--ui-text-muted)]';
  if (tone === 'good') return 'text-emerald-700';
  if (tone === 'bad') return 'text-red-600';
  return 'text-[color:var(--ui-text-strong)]';
}

function Metric({ metric }: { metric: SummaryMetric }) {
  return (
    <div
      className="flex min-w-0 items-baseline gap-1.5"
      title={metric.hint || metric.title}
      data-budget-summary-metric={metric.key}
    >
      <span className="whitespace-nowrap text-[10px] text-[color:var(--ui-text-faint)]">{metric.label}</span>
      <span className={`whitespace-nowrap text-xs font-medium tabular-nums ${toneClass(metric.tone)}`}>{metric.value}</span>
    </div>
  );
}

/**
 * Roadmap 407 — ONE compact summary bar with an expandable breakdown, replacing
 * the old six-tile KPI strip and the duplicate footer totals. Budget mode shows
 * the authored totals; Cost Report mode shows the cost read model's summary
 * (EFC headline, variance wording, Budget/Actual/% used compact chips and the
 * full breakdown behind the toggle). All strings come from the pure summary
 * builders in `lib/budget/summary.ts` (canonical `computeBudget` /
 * `computeCostReport` fields only — no arithmetic here).
 */
export function BudgetKpis({
  mode, model, report, costPeriod, versionName, focusCategory, focusCostCategory, filter,
}: BudgetKpisProps) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    setOpen(false);
  }, [mode]);

  const summary = React.useMemo(() => {
    if (mode === 'cost') {
      if (!report) return null;
      const period = costPeriod ?? {
        asOf: report.asOf || isoToday(), period: 'all' as PeriodKey, customFrom: '', customTo: '',
      };
      return buildCostSummaryModel({
        report,
        period,
        versionName: versionName ?? model.version.name,
        focusCategory: focusCostCategory ?? null,
        filter,
        totalsIncomplete: model.totalsIncomplete,
        formulaErrorCount: model.formulaErrorCount,
      });
    }
    return buildBudgetSummaryModel({
      model,
      focusCategory: focusCategory ?? null,
      filter,
    });
  }, [mode, report, costPeriod, versionName, model, focusCategory, focusCostCategory, filter]);

  if (!summary) return null;

  const variance = summary.mode === 'cost' ? summary.variance : null;
  const varianceIcon = variance?.direction === 'over'
    ? <ArrowUpRight className="h-3 w-3" />
    : variance?.direction === 'under'
      ? <ArrowDownRight className="h-3 w-3" />
      : <Minus className="h-3 w-3" />;
  const varianceClass = variance?.tone === 'good'
    ? 'text-emerald-700'
    : variance?.tone === 'bad'
      ? 'text-red-600'
      : 'text-[color:var(--ui-text-muted)]';

  return (
    <section
      className="shrink-0 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]"
      data-budget-summary
      data-budget-summary-mode={summary.mode}
      aria-label={summary.ariaLabel}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5">
        <div
          className="flex min-w-0 items-baseline gap-1.5"
          data-budget-summary-headline
          title={summary.mode === 'cost'
            ? 'EFC — estimate at completion = Actual (as of) + Committed + ETC'
            : summary.headline.label === 'Net estimate'
              ? 'Net estimate — gross after ordinary adjustments plus estimated incentives (actuals compare with gross)'
              : 'Grand total — in-budget categories (base + fringes) plus contingency & markups'}
        >
          <span className="shrink-0 text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">
            {summary.headline.label}
          </span>
          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-[color:var(--ui-text-strong)]">
            {summary.headline.value}
          </span>
          <span className="hidden text-[10px] text-[color:var(--ui-text-faint)] sm:inline">
            {summary.headline.scopeLabel}
          </span>
        </div>
        {summary.incomplete && (
          <span
            className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
            data-budget-summary-incomplete="true"
            data-budget-summary-incomplete-count={summary.incomplete.count}
            role="img"
            aria-label={summary.incomplete.title}
            title={summary.incomplete.title}
          >
            <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
            {summary.incomplete.label}
          </span>
        )}
        {variance && (
          <span
            className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] font-semibold ${varianceClass}`}
            data-budget-summary-variance={variance.direction}
            title="Variance = Budget − EFC · positive = under budget, negative = over budget · On budget = exactly zero"
          >
            {varianceIcon}
            {variance.label}
          </span>
        )}
        {summary.metrics.map(metric => <Metric key={metric.key} metric={metric} />)}
        <button
          type="button"
          onClick={() => setOpen(value => !value)}
          aria-expanded={open}
          aria-controls="budget-summary-breakdown"
          className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)]"
          data-budget-summary-toggle
        >
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {open ? 'Hide breakdown' : 'Show breakdown'}
        </button>
      </div>
      {open && (
        <div
          id="budget-summary-breakdown"
          className="space-y-2 border-t border-[color:var(--ui-border)] px-3 py-2"
          data-budget-summary-breakdown
        >
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
            {summary.breakdown.map(line => (
              <div key={line.key} className="flex min-w-0 items-baseline justify-between gap-3" data-budget-summary-line={line.key}>
                <dt className="min-w-0 text-[11px] text-[color:var(--ui-text-muted)]">
                  <span className="block">{line.label}</span>
                  {line.hint && <span className="block text-[10px] text-[color:var(--ui-text-faint)]">{line.hint}</span>}
                </dt>
                <dd className={`shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums ${toneClass(line.tone)}`}>
                  {line.value}
                </dd>
              </div>
            ))}
          </dl>
          {summary.incomplete && (
            <p
              className="flex items-center gap-1 text-[10px] text-amber-700"
              data-budget-summary-incomplete-note
            >
              <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
              {summary.incomplete.title}
            </p>
          )}
          <div className="space-y-0.5 text-[10px] text-[color:var(--ui-text-muted)]" data-budget-summary-scope>
            {summary.scopeNotes.map(note => <p key={note}>{note}</p>)}
          </div>
          <div className="space-y-0.5 text-[10px] text-[color:var(--ui-text-faint)]" data-budget-summary-export>
            {summary.exportNotes.map(note => <p key={note}>{note}</p>)}
          </div>
          <div
            className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-[color:var(--ui-border)] pt-1.5 text-[10px] text-[color:var(--ui-text-faint)]"
            data-budget-summary-legend
          >
            {summary.legend.map(line => <span key={line}>{line}</span>)}
          </div>
        </div>
      )}
    </section>
  );
}
