import React from 'react';
import type { InlineGlideColumn } from '../InlineGlideTable';
import { useGlideFill } from '../../lib/glideFill';
import {
  budgetColumnDef, fullCopyColumnsFromLayout, glideColumnSpecsFromLayout, type BudgetColumnDef, type BudgetColumnLayout,
} from '../../lib/budget/columnLayout';
import {
  readShowAllColumnsPreference, resolveResponsiveColumns, showAllColumnsStorageKey, writeShowAllColumnsPreference,
} from '../../lib/budget/responsiveColumns';

/**
 * Roadmap 407 — shared responsive-column hook for the Budget and Cost Report
 * grids. Measures the sheet container, resolves the visible/compact subset from
 * the column priority model (on top of the 402 personal layout), and exposes
 * the explicit "Show all columns" override (persisted per user/project/sheet;
 * never touches the 402 store or the saved width map).
 */
export interface ResponsiveBudgetColumnsState {
  ref: React.RefObject<HTMLDivElement | null>;
  columns: InlineGlideColumn[];
  /** Full canonical sheet columns before responsive hiding — for 403
   *  `copyAllColumns` so Copy all data columns includes width-hidden options. */
  allColumns: BudgetColumnDef[];
  specs: ReturnType<typeof glideColumnSpecsFromLayout>;
  knownKeys: string[];
  /** Columns the responsive priority hides at the current width. */
  hiddenColumns: BudgetColumnLayout[];
  showAll: boolean;
  /** True while the explicit Show-all override is active and hides nothing. */
  forced: boolean;
  setShowAll: (next: boolean) => void;
  compacted: boolean;
  measured: boolean;
  /** Visible columns exceed the measured width (saved widths / forced all). */
  overflowing: boolean;
}

export function useResponsiveBudgetColumns({
  layout, mode, projectId, widths,
}: {
  layout: readonly BudgetColumnLayout[];
  mode: 'budget' | 'cost';
  projectId: string;
  widths: Record<string, number>;
}): ResponsiveBudgetColumnsState {
  const { ref, width: availableWidth = 0 } = useGlideFill<HTMLDivElement>();
  const storageKey = React.useMemo(() => showAllColumnsStorageKey(mode, projectId), [mode, projectId]);
  const [showAll, setShowAllState] = React.useState(() => readShowAllColumnsPreference(storageKey));
  React.useEffect(() => {
    setShowAllState(readShowAllColumnsPreference(storageKey));
  }, [storageKey]);
  const setShowAll = React.useCallback((next: boolean) => {
    setShowAllState(next);
    writeShowAllColumnsPreference(storageKey, next);
  }, [storageKey]);

  const fit = React.useMemo(
    () => resolveResponsiveColumns({ columns: layout, availableWidth, savedWidths: widths, forceAll: false }),
    [layout, availableWidth, widths],
  );
  const forced = showAll && fit.hidden.length > 0;
  const applied = React.useMemo(
    () => (forced
      ? resolveResponsiveColumns({ columns: layout, availableWidth, savedWidths: widths, forceAll: true })
      : fit),
    [forced, fit, layout, availableWidth, widths],
  );
  const columns = React.useMemo<InlineGlideColumn[]>(
    () => applied.visible.map(({ column, width }) => budgetColumnDef(column, width)),
    [applied],
  );
  const allColumns = React.useMemo<BudgetColumnDef[]>(
    () => fullCopyColumnsFromLayout(layout),
    [layout],
  );
  const overflowing = applied.measured && applied.visible.reduce((sum, choice) => sum + choice.width, 0)
    > Math.max(120, Math.floor(availableWidth) - 1);
  const specs = React.useMemo(() => glideColumnSpecsFromLayout(layout), [layout]);
  const knownKeys = React.useMemo(() => layout.map(column => column.key), [layout]);

  return {
    ref,
    columns,
    allColumns,
    specs,
    knownKeys,
    hiddenColumns: fit.hidden,
    showAll,
    forced,
    setShowAll,
    compacted: applied.compacted,
    measured: applied.measured,
    overflowing,
  };
}
