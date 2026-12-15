import React from 'react';
import type { InlineGlideColumn } from '../InlineGlideTable';
import {
  fullCopyColumnsFromLayout, glideColumnSpecsFromLayout, type BudgetColumnDef, type BudgetColumnLayout,
} from '../../lib/budget/columnLayout';

/**
 * Budget / Cost Report sheet columns: ALWAYS the full layout, in canonical
 * order. Personal 402 column views still decide visibility/order/widths inside
 * `InlineGlideTable`, but window width never hides a column — when the sheet
 * does not fit, `InlineGlideTable` keeps the natural widths and exposes a
 * horizontal scrollbar (including the 12px scroll gutter).
 */
export interface ResponsiveBudgetColumnsState {
  columns: InlineGlideColumn[];
  /** Every canonical sheet column for 403 `copyAllColumns` (personally hidden
   *  columns stay included). */
  allColumns: BudgetColumnDef[];
  specs: ReturnType<typeof glideColumnSpecsFromLayout>;
  knownKeys: string[];
}

export function useResponsiveBudgetColumns({
  layout,
}: {
  layout: readonly BudgetColumnLayout[];
}): ResponsiveBudgetColumnsState {
  const allColumns = React.useMemo<BudgetColumnDef[]>(
    () => fullCopyColumnsFromLayout(layout),
    [layout],
  );
  const specs = React.useMemo(() => glideColumnSpecsFromLayout(layout), [layout]);
  const knownKeys = React.useMemo(() => layout.map(column => column.key), [layout]);
  return {
    columns: allColumns,
    allColumns,
    specs,
    knownKeys,
  };
}
