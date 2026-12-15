import React from 'react';
import type { InlineGlideColumn } from '../InlineGlideTable';
import { GLIDE_SCROLL_GUTTER, useGlideFill } from '../../lib/glideFill';
import { IS_COARSE } from '../../lib/device';
import { SS_FONT_SIZE_DEFAULT, useSpreadsheetFontSize } from '../../lib/persist';
import { useSupabaseAuth } from '../../lib/supabase/auth';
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
  const { ref, width } = useGlideFill<HTMLDivElement>();
  const availableWidth = Math.max(0, width - GLIDE_SCROLL_GUTTER);
  const auth = useSupabaseAuth();
  const userId = auth.account?.id ?? 'local';
  const storageKey = React.useMemo(
    () => showAllColumnsStorageKey(mode, projectId, userId),
    [mode, projectId, userId],
  );
  const [showAll, setShowAllState] = React.useState(() => readShowAllColumnsPreference(storageKey));
  React.useEffect(() => {
    setShowAllState(readShowAllColumnsPreference(storageKey));
  }, [storageKey]);
  const setShowAll = React.useCallback((next: boolean) => {
    setShowAllState(next);
    writeShowAllColumnsPreference(storageKey, next);
  }, [storageKey]);

  // Same spreadsheet font preference InlineGlideTable renders with; widths in
  // fit math are rendered px (saved/designed × scale), not raw design px.
  const [fontSize] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  const fontScale = fontSize / SS_FONT_SIZE_DEFAULT;

  const fit = React.useMemo(
    () => resolveResponsiveColumns({ columns: layout, availableWidth, savedWidths: widths, fontScale, forceAll: false }),
    [layout, availableWidth, widths, fontScale],
  );
  const forced = showAll && fit.hidden.length > 0;
  const applied = React.useMemo(
    () => (forced
      ? resolveResponsiveColumns({ columns: layout, availableWidth, savedWidths: widths, fontScale, forceAll: true })
      : fit),
    [forced, fit, layout, availableWidth, widths, fontScale],
  );
  const columns = React.useMemo<InlineGlideColumn[]>(
    () => applied.visible.map(({ column, width }) => budgetColumnDef(column, width)),
    [applied],
  );
  const allColumns = React.useMemo<BudgetColumnDef[]>(
    () => fullCopyColumnsFromLayout(layout),
    [layout],
  );
  const visibleHasSaved = applied.visible.some(({ column }) => {
    const raw = widths[column.key];
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0;
  });
  const renderedWidthSum = applied.visible.reduce((sum, { column, width }) => {
    if (!visibleHasSaved) return sum + width;
    const raw = widths[column.key];
    const base = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : width;
    return sum + Math.max(40, Math.round(base * fontScale));
  }, 0);
  const overflowing = applied.measured && renderedWidthSum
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
