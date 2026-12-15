import React from 'react';
import type { BudgetSettings } from '../../types';
import type { ComputedBudgetCategory } from '../../lib/budget/calc';
import type { CostCategoryNode, CostReportModel } from '../../lib/budget/costReport';
import { formatMoney, formatPercent } from '../../lib/budget/format';
import { varianceLabel } from '../../lib/budget/gridRows';

/**
 * Roadmap 407 — slim scope footer under the Budget / Cost Report sheet. It no
 * longer repeats the summary totals (those live once in the compact summary +
 * breakdown); it only carries the distinct scoped cues: the selected category
 * total (category vs whole budget), the filtered-view cue (`data-budget-
 * filtered`, tested by the toolbar filter spec) and the row-filter counts.
 */
export function BudgetScopeFooter({
  mode, settings, costReport, categoryTotal, costCategoryTotal, rowFilter, filterCounts, lineCount,
}: {
  mode: 'budget' | 'cost';
  settings: BudgetSettings;
  costReport: CostReportModel | null;
  categoryTotal?: ComputedBudgetCategory;
  costCategoryTotal?: CostCategoryNode;
  rowFilter: string;
  filterCounts: { shown: number; total: number };
  lineCount: number;
}) {
  const filtered = !!rowFilter.trim();
  const expenseCount = costReport?.expenseCount || 0;
  const poCount = costReport?.purchaseOrderCount || 0;
  const scope = mode === 'cost' ? 'cost report' : 'budget';
  return (
    <div className="flex items-center gap-3 px-3 py-1.5 border-t border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] text-[10px] text-[color:var(--ui-text-muted)] shrink-0 flex-wrap">
      {mode === 'cost' ? (
        <span data-budget-scope={costCategoryTotal ? 'category' : 'cost'}>
          {costCategoryTotal ? (
            <>
              Selected category · {[costCategoryTotal.number, costCategoryTotal.name].filter(Boolean).join(' ')}: EFC{' '}
              <strong className="text-[color:var(--ui-text-strong)]">{formatMoney(costCategoryTotal.row.efcCents, settings)}</strong>
              {' '}· {varianceLabel(costCategoryTotal.row.varianceCents, settings)}
            </>
          ) : (
            <>Whole cost report · {expenseCount} expense{expenseCount === 1 ? '' : 's'} · {poCount} PO{poCount === 1 ? '' : 's'}</>
          )}
        </span>
      ) : (
        <span data-budget-scope={categoryTotal ? 'category' : 'budget'}>
          {categoryTotal ? (
            <>
              Selected category · {[categoryTotal.category.number, categoryTotal.category.name].filter(Boolean).join(' ')}:{' '}
              <strong className="text-[color:var(--ui-text-strong)]">{formatMoney(categoryTotal.totalCents, settings)}</strong>
              {' '}({formatPercent(categoryTotal.percentOfGrand, 1)} of grand total)
            </>
          ) : (
            <>Whole budget · {lineCount} line{lineCount === 1 ? '' : 's'}</>
          )}
        </span>
      )}
      {filtered && (
        <span
          data-budget-filtered
          title={`The row filter only changes which rows are shown — summary totals stay whole ${scope}`}
          className="rounded-full bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-muted)]"
        >Filtered · totals stay whole {scope}</span>
      )}
      {filtered && filterCounts.total > 0 && (
        <span className="ml-auto">{filterCounts.shown} of {filterCounts.total} rows shown</span>
      )}
    </div>
  );
}
