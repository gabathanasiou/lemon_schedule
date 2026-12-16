import type { BudgetModel, ComputedBudgetCategory } from './calc';
import type { CostCategoryNode, CostReportModel } from './costReport';
import { formatMoney, formatPercent } from './format';
import { varianceLabel } from './gridRows';
import { periodLabel, type PeriodKey } from './period';

/**
 * Roadmap 407 — pure models behind the ONE compact Budget / Cost Report summary
 * with its expandable breakdown. Every number is formatted from the canonical
 * read models (`computeBudget` / `computeCostReport`) — there is no arithmetic
 * here beyond reading the fields the engines already computed. The component
 * only renders these strings, so scope labels, definitions, variance wording
 * and export scope are unit-testable without a browser.
 */
export type SummaryTone = 'default' | 'muted' | 'good' | 'bad';

export interface SummaryMetric {
  key: string;
  label: string;
  value: string;
  hint?: string;
  title?: string;
  tone?: SummaryTone;
}

export interface SummaryLine extends SummaryMetric {
  key: string;
}

export type SummaryVarianceTone = 'good' | 'bad' | 'neutral';

export interface SummaryVariance {
  label: string;
  tone: SummaryVarianceTone;
  direction: 'under' | 'over' | 'on';
  cents: number;
}

export interface SummaryHeadline {
  label: string;
  value: string;
  scopeLabel: string;
}

/** Quiet warning that totals exclude lines with formula errors. */
export interface SummaryIncomplete {
  label: string;
  title: string;
  count: number;
}

export interface BudgetSummaryModel {
  mode: 'budget';
  ariaLabel: string;
  headline: SummaryHeadline;
  incomplete: SummaryIncomplete | null;
  metrics: SummaryMetric[];
  breakdown: SummaryLine[];
  scopeNotes: string[];
  exportNotes: string[];
  legend: string[];
}

export interface CostSummaryModel {
  mode: 'cost';
  ariaLabel: string;
  headline: SummaryHeadline;
  variance: SummaryVariance;
  incomplete: SummaryIncomplete | null;
  metrics: SummaryMetric[];
  breakdown: SummaryLine[];
  scopeNotes: string[];
  exportNotes: string[];
  legend: string[];
}

export interface SummaryFilterScope {
  active: boolean;
  counts?: { shown: number; total: number };
}

export interface BudgetSummaryInput {
  model: BudgetModel;
  focusCategory?: ComputedBudgetCategory | null;
  filter?: SummaryFilterScope;
  /** Retained for callers; export notes now describe the real filename scope. */
  today?: string;
}

export interface CostSummaryInput {
  report: CostReportModel;
  period: { asOf: string; period: PeriodKey; customFrom: string; customTo: string };
  versionName?: string;
  focusCategory?: CostCategoryNode | null;
  filter?: SummaryFilterScope;
  /** Retained for callers; export notes now use the report's as-of scope. */
  today?: string;
  /** Canonical BudgetModel flags (the Cost Report is built from the same budget model). */
  totalsIncomplete?: boolean;
  formulaErrorCount?: number;
}

function incompleteSummary(totalsIncomplete: boolean | undefined, count: number | undefined): SummaryIncomplete | null {
  if (!totalsIncomplete) return null;
  const n = Math.max(1, Math.floor(count || 0));
  return {
    label: 'Incomplete',
    count: n,
    title: `Totals exclude ${n} line${n === 1 ? '' : 's'} with formula errors — fix the flagged cells`,
  };
}

function varianceParts(cents: number): { tone: SummaryVarianceTone; direction: 'under' | 'over' | 'on' } {
  if (cents > 0) return { tone: 'good', direction: 'under' };
  if (cents < 0) return { tone: 'bad', direction: 'over' };
  return { tone: 'neutral', direction: 'on' };
}

function filterLine(filter: SummaryFilterScope | undefined, scopeName: string): string | null {
  if (!filter?.active) return null;
  const counts = filter.counts && filter.counts.total > 0
    ? ` — showing ${filter.counts.shown} of ${filter.counts.total} rows`
    : '';
  return `Filtered view${counts}; totals remain the whole ${scopeName}.`;
}

export function buildBudgetSummaryModel({
  model, focusCategory = null, filter,
}: BudgetSummaryInput): BudgetSummaryModel {
  const settings = model.settings;
  const totals = model.totals;
  const money = (cents: number) => formatMoney(cents, settings);
  const byGroup = totals.byGroup;
  const pct = (value: number) => formatPercent(value, 1);

  const hasIncentive = model.markups.some(row => row.incentive);
  const metrics: SummaryMetric[] = hasIncentive ? [
    {
      key: 'gross', label: 'Gross', value: money(totals.grossTotalCents), tone: 'muted',
      title: 'Gross estimate after ordinary adjustments, before estimated incentives',
    },
    {
      key: 'incentives', label: 'Est. incentives', value: money(totals.estimatedIncentiveCents), tone: 'muted',
      title: 'Estimated incentives shown below gross; actual spend is compared with gross',
    },
  ] : [
    {
      key: 'atl', label: 'ATL', value: money(byGroup.atl), tone: 'muted',
      title: 'Above the line — categories in the ATL group, including fringes (before markups)',
    },
    {
      key: 'btl', label: 'BTL', value: money(byGroup.btl), tone: 'muted',
      title: 'Below the line — categories in the BTL group, including fringes (before markups)',
    },
    {
      key: 'post', label: 'Post', value: money(byGroup.post), tone: 'muted',
      title: 'Post-production — categories in the Post group, including fringes (before markups)',
    },
  ];
  if (!hasIncentive && byGroup.other) {
    metrics.push({
      key: 'other', label: 'Other', value: money(byGroup.other), tone: 'muted',
      title: 'Categories in the Other group',
    });
  }

  const breakdown: SummaryLine[] = [
    {
      key: 'base', label: 'Base costs', value: money(totals.baseCents),
      hint: 'Line amounts before fringes',
    },
    {
      key: 'fringes', label: 'Fringes', value: money(totals.fringeCents),
      hint: 'Applied per line; included in category totals',
    },
    {
      key: 'markups', label: hasIncentive ? 'Ordinary adjustments' : 'Contingency & markups', value: money(totals.ordinaryAdjustmentCents),
      hint: 'Applied after in-budget category totals (markups, charges, ordinary discounts/credits)',
    },
    ...(hasIncentive ? [
      {
        key: 'gross', label: 'Gross after ordinary adjustments', value: money(totals.grossTotalCents),
        hint: 'Estimate compared with actual spend in Cost Report',
      },
      {
        key: 'incentives', label: 'Estimated incentives', value: money(totals.estimatedIncentiveCents),
        hint: 'Shown below gross; never reduces recorded spend or Cost Report budget',
      },
      {
        key: 'net', label: 'Net estimate', value: money(totals.netTotalCents),
        hint: 'Gross plus estimated incentives',
      },
    ] as SummaryLine[] : []),
    {
      key: 'atl-detail', label: 'Above the line (ATL)', value: money(byGroup.atl),
      hint: `${pct(totals.percentByGroup.atl)} of grand total · includes fringes, excludes markups`,
    },
    {
      key: 'btl-detail', label: 'Below the line (BTL)', value: money(byGroup.btl),
      hint: `${pct(totals.percentByGroup.btl)} of grand total · includes fringes, excludes markups`,
    },
    {
      key: 'post-detail', label: 'Post-production (Post)', value: money(byGroup.post),
      hint: `${pct(totals.percentByGroup.post)} of grand total · includes fringes, excludes markups`,
    },
  ];
  if (byGroup.other) {
    breakdown.push({
      key: 'other-detail', label: 'Other group', value: money(byGroup.other),
      hint: `${pct(totals.percentByGroup.other)} of grand total · includes fringes, excludes markups`,
    });
  }

  const scopeNotes = [
    `Whole budget · version ${model.version.name}`,
  ];
  if (focusCategory) {
    scopeNotes.push(
      `Selected category: ${[focusCategory.category.number, focusCategory.category.name].filter(Boolean).join(' ')} — ${money(focusCategory.totalCents)} (${pct(focusCategory.percentOfGrand)} of grand total).`,
    );
  }
  const filtered = filterLine(filter, 'budget');
  if (filtered) scopeNotes.push(filtered);

  const exportNotes = [
    `CSV export: active version (${model.version.name}) lines · whole budget${hasIncentive ? ' · gross, estimated incentives and net summary appended' : ''} · file named with project + version (no date stamp)`,
    `JSON export: whole budget with chart, library and all versions · file named with project + version (no date stamp)`,
  ];

  const legend = [
    'ATL = above the line · BTL = below the line · Post = post-production',
    'Mult = multiplier applied to Qty × Rate',
    'Currency: line Rate and Total are in the line currency; account, category and grand totals convert to the base currency',
    'Fringes apply per line; contingency & markups apply after category totals',
    ...(hasIncentive ? [
      'Estimated incentives appear below gross; actual spend and Cost Report variance compare with gross',
      'Grand total / Net estimate = gross after ordinary adjustments plus estimated incentives',
    ] : []),
  ];

  return {
    mode: 'budget',
    ariaLabel: 'Budget summary',
    headline: hasIncentive ? {
      label: 'Net estimate',
      value: money(totals.netTotalCents),
      scopeLabel: 'Whole budget',
    } : {
      label: 'Grand total',
      value: money(totals.grandTotalCents),
      scopeLabel: 'Whole budget',
    },
    incomplete: incompleteSummary(model.totalsIncomplete, model.formulaErrorCount),
    metrics,
    breakdown,
    scopeNotes,
    exportNotes,
    legend,
  };
}

export function buildCostSummaryModel({
  report, period, versionName, focusCategory = null, filter, totalsIncomplete, formulaErrorCount,
}: CostSummaryInput): CostSummaryModel {
  const settings = report.settings;
  const totals = report.totals;
  const money = (cents: number) => formatMoney(cents, settings);
  const periodText = periodLabel(period.period, period.customFrom, period.customTo);
  const asOf = report.asOf || period.asOf;
  const parts = varianceParts(totals.varianceCents);
  const variance: SummaryVariance = {
    label: varianceLabel(totals.varianceCents, settings),
    tone: parts.tone,
    direction: parts.direction,
    cents: totals.varianceCents,
  };

  const actualLabel = report.periodApplied ? 'Actual (period)' : 'Actual (as of)';
  const actualHint = report.periodApplied
    ? `Selected period: ${periodText}; EFC, variance and % used stay as of ${asOf}`
    : `Expenses on or before ${asOf}`;

  const metrics: SummaryMetric[] = [
    {
      key: 'budget', label: 'Budget (gross)', value: money(totals.budgetCents), tone: 'muted',
      title: 'Gross budget: included costs + ordinary adjustments (estimated incentives are below gross and excluded from Budget/EFC/variance)',
    },
    {
      key: 'actual', label: actualLabel, value: money(totals.actualCents), tone: 'muted',
      title: actualHint,
    },
    {
      key: 'percent', label: '% Used', value: formatPercent(totals.percentUsed, 1), tone: 'muted',
      title: '(Actual as of date + Committed) ÷ Budget',
    },
  ];

  const breakdown: SummaryLine[] = [
    {
      key: 'budget', label: 'Budget (gross)', value: money(totals.budgetCents),
      hint: `Spend basis: gross budget · includes ordinary adjustments of ${money(totals.markupCents)} · excludes estimated incentives`,
    },
    ...(totals.estimatedIncentiveCents !== 0 ? [{
      key: 'estimated-incentives',
      label: 'Estimated incentives (below gross)',
      value: money(totals.estimatedIncentiveCents),
      hint: 'Estimate only — not in Budget, EFC or variance; no expense, receipt or commitment is posted',
      tone: 'muted' as SummaryTone,
    }] : []),
    {
      key: 'actual', label: report.periodApplied ? `Actual (${periodText})` : `Actual (as of ${asOf})`,
      value: money(totals.actualCents),
      hint: report.periodApplied
        ? `Selected period only — EFC, variance and % used use the as-of actual`
        : `Expenses dated on or before ${asOf}`,
    },
  ];
  if (report.periodApplied) {
    breakdown.push({
      key: 'actual-as-of', label: `Actual (as of ${asOf})`, value: money(totals.actualAsOfCents),
      hint: 'Used by EFC, variance and % used',
    });
  }
  breakdown.push(
    {
      key: 'committed', label: 'Committed', value: money(totals.committedCents),
      hint: 'Committed expenses + open purchase order balances',
    },
    {
      key: 'etc', label: 'ETC — estimate to complete', value: money(totals.etcCents),
      hint: 'Remaining cost to finish',
    },
    {
      key: 'efc', label: 'EFC — estimate at completion', value: money(totals.efcCents),
      hint: 'Actual (as of) + Committed + ETC',
    },
    {
      key: 'variance', label: 'Variance', value: variance.label,
      hint: 'Budget − EFC · positive = under budget, negative = over budget',
      tone: variance.tone === 'neutral' ? 'muted' : variance.tone,
    },
    {
      key: 'percent', label: '% Used', value: formatPercent(totals.percentUsed, 1),
      hint: '(Actual as of date + Committed) ÷ Budget',
    },
  );

  const scopeNotes = [
    `Whole cost report${versionName ? ` · version ${versionName}` : ''} · As of ${asOf} · Period: ${periodText}`,
    'Spend basis: gross budget — actual spend is compared with gross; estimated incentives are shown below gross and never inside Budget, EFC or variance.',
    report.periodApplied
      ? `Period narrows Actual only — EFC, variance and % used stay as of ${asOf}.`
      : `Actual includes expenses dated on or before ${asOf}.`,
  ];
  if (focusCategory) {
    const row = focusCategory.row;
    scopeNotes.push(
      `Selected category: ${[focusCategory.number, focusCategory.name].filter(Boolean).join(' ')} — Budget ${money(row.budgetCents)} · EFC ${money(row.efcCents)} · ${varianceLabel(row.varianceCents, settings)}.`,
    );
  }
  const filtered = filterLine(filter, 'cost report');
  if (filtered) scopeNotes.push(filtered);

  const exportNotes = [
    `CSV export: whole cost report${versionName ? ` (version ${versionName})` : ''} · as of ${asOf} · period ${periodText} · filename dated ${asOf} (as-of date) · scope metadata row appended`,
  ];

  const legend = [
    'Actual = spent up to the as-of date (or in the selected period; only Actual follows the period)',
    'Committed = committed expenses + open purchase orders',
    'ETC = estimate to complete · EFC = estimate at completion = Actual (as of) + Committed + ETC',
    'Variance = Budget − EFC · positive = under budget, negative = over budget · On budget = exactly zero',
    '% Used = (Actual as of date + Committed) ÷ Budget',
  ];

  return {
    mode: 'cost',
    ariaLabel: 'Cost report summary',
    headline: {
      label: 'EFC',
      value: money(totals.efcCents),
      scopeLabel: 'Whole cost report',
    },
    variance,
    incomplete: incompleteSummary(totalsIncomplete, formulaErrorCount),
    metrics,
    breakdown,
    scopeNotes,
    exportNotes,
    legend,
  };
}
