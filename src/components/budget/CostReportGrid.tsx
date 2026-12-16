import React from 'react';
import type { GridCell } from '@glideapps/glide-data-grid';
import {
  InlineGlideTable, type InlineGlideCellAnchor, type InlineGlideColumn, type InlineGlideEdit,
} from '../InlineGlideTable';
import { ContextMenuItem } from '../ContextMenu';
import { textCell, disclosureGlyphCell } from '../../lib/glideCells';
import { useGlideColumnWidths } from '../../lib/glideColumns';
import {
  buildCostRows, budgetGridPresenceScope, collapseBudgetRows, collapsedRowAnchorLookup, filterBudgetRows, type CostGridRow,
} from '../../lib/budget/gridRows';
import type { CostReportModel } from '../../lib/budget/costReport';
import type { BudgetLine } from '../../types';
import { isMoneyParseError, parseMoneyInput } from '../../lib/budget/format';
import { budgetBandTheme } from './budgetBandTheme';
import { COST_COLUMN_LAYOUT } from '../../lib/budget/columnLayout';
import { useResponsiveBudgetColumns } from './useResponsiveBudgetColumns';
import { budgetFeedbackCellAnchor, type BudgetFeedbackActions } from './BudgetFeedback';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import {
  collapsedAccountIds, collapsedCategoryIds, isAccountCollapsed, isCategoryCollapsed,
  toggleAccountCollapse, toggleCategoryCollapse,
} from './sheetCollapse';

/** Only the two judgment fields are writable; every money cell is computed. */
const EDITABLE = new Set(['etc', 'reason']);

export interface CostGridUpdate {
  id: string;
  updates: Partial<BudgetLine>;
}

/**
 * The Cost Report mode of the Budget sheet (roadmap 349): the SAME
 * `InlineGlideTable` recipe and row tree as the authoring grid, reading
 * `computeCostReport` only. ETC/reason commit on blur; everything else is a
 * report. Print stays a DOM report table.
 */
export function CostReportGrid({
  report, readOnly, focusCategoryId, filter, onFilterCounts, viewEpoch = 0, onLineUpdates, projectId,
  feedback, viewRestore, onViewChange,
}: {
  report: CostReportModel;
  /** Scope for the user's saved column widths (per project, per sheet). */
  projectId: string;
  readOnly: boolean;
  focusCategoryId: string | null;
  /** Display-only row filter — same AND tags as the Budget sheet. */
  filter: string;
  onFilterCounts?: (shown: number, total: number) => void;
  /** Bumped by the rail on every category pick (unfold-all re-render). */
  viewEpoch?: number;
  onLineUpdates: (updates: CostGridUpdate[]) => void;
  /** Shared Budget/Cost feedback controller owned by BudgetView (ONE card). */
  feedback: BudgetFeedbackActions;
  viewRestore?: GlideViewRestore | null;
  onViewChange?: (state: GlideViewState) => void;
}) {
  const settings = report.settings;
  /** Item 362 — the user's column widths win over the fill sizing. */
  const [columnWidths, , resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_cols_cost_${projectId}`);
  const hasSavedWidths = Object.keys(columnWidths).length > 0;
  const responsive = useResponsiveBudgetColumns({ layout: COST_COLUMN_LAYOUT });
  const [viewRev, bumpView] = React.useReducer((x: number) => x + 1, 0);
  const toggleCategory = React.useCallback((id: string) => {
    toggleCategoryCollapse(id);
    bumpView();
  }, []);
  const toggleAccount = React.useCallback((id: string) => {
    toggleAccountCollapse(id);
    bumpView();
  }, []);

  const allRows = React.useMemo(
    () => buildCostRows(report, focusCategoryId, settings),
    [report, focusCategoryId, settings],
  );
  const filteredRows = React.useMemo(() => filterBudgetRows(allRows, filter), [allRows, filter]);
  const rows = React.useMemo(
    () => collapseBudgetRows(filteredRows, collapsedCategoryIds(), collapsedAccountIds()),
    // viewRev/viewEpoch are the mutation signals for the module-level collapse sets.
    [filteredRows, viewRev, viewEpoch],
  );
  const rowMeta = React.useMemo(() => new Map(rows.map((r, i) => [i, r])), [rows]);
  /** Roadmap 401 — a row hidden by a collapsed band maps to that visible
   *  heading (never a filtered-out sibling); used for peer hidden-activity
   *  hints and local selection reconciliation on collapse. */
  const collapsedRowAnchor = React.useMemo(
    () => collapsedRowAnchorLookup(filteredRows, collapsedCategoryIds(), collapsedAccountIds()),
    // viewRev/viewEpoch are the mutation signals for the module-level collapse sets.
    [filteredRows, viewRev, viewEpoch],
  );
  const { show: showFeedback, clear: clearFeedback } = feedback;
  const cellAnchorRef = React.useRef<InlineGlideCellAnchor | null>(null);
  const registerCellAnchor = React.useCallback((anchor: InlineGlideCellAnchor | null) => {
    cellAnchorRef.current = anchor;
  }, []);

  /** Whole-table copy scope (403 + 407): the grid receives the current view
   *  rows (text row filter + collapsed bands + category focus applied).
   *  `filtered`/`totalRowCount`, `hiddenByCollapse` and the category-focus
   *  label disclose every narrowing so hidden rows are never omitted silently.
   *  `copyAllColumns` carries the FULL canonical layout (before responsive
   *  hiding) so Copy all data columns includes width-hidden optional columns. */
  const focusLabel = React.useMemo(() => {
    if (!focusCategoryId) return undefined;
    const category = report.categories.find(c => c.categoryId === focusCategoryId);
    return category ? [category.number, category.name].filter(Boolean).join(' ') : undefined;
  }, [report, focusCategoryId]);
  /** Whole-sheet row count before the category focus (disclosure only). */
  const focusTotalRowCount = React.useMemo(
    () => (focusCategoryId ? buildCostRows(report, null, settings).length : allRows.length),
    [focusCategoryId, report, settings, allRows.length],
  );
  const hiddenByCollapse = Math.max(0, filteredRows.length - rows.length);
  const copyFilter = React.useMemo(() => ({
    filtered: Boolean(filter.trim()),
    totalRowCount: allRows.length,
    ...(hiddenByCollapse > 0 ? { hiddenByCollapse } : {}),
    ...(focusLabel ? { focusLabel, focusTotalRowCount } : {}),
  }), [filter, allRows.length, hiddenByCollapse, focusLabel, focusTotalRowCount]);
  const copyProps = {
    copyFilter,
    copyAllColumns: responsive.allColumns,
  };

  const onFilterCountsRef = React.useRef(onFilterCounts);
  onFilterCountsRef.current = onFilterCounts;
  React.useEffect(() => {
    onFilterCountsRef.current?.(filteredRows.length, allRows.length);
  }, [filteredRows.length, allRows.length]);

  const commit = React.useCallback((edits: InlineGlideEdit[]) => {
    // Roadmap 396: validate every ETC edit first. Blank clears an explicit
    // override; malformed/ambiguous input rejects the whole operation and the
    // cell reverts to the resolved value.
    const etcValues = new Map<number, number | null>(); // null = clear to automatic
    const failures: { message: string; rowKey: string; colKey: string }[] = [];
    edits.forEach((edit, index) => {
      if (edit.colKey !== 'etc') return;
      const row = rowMeta.get(edit.row);
      if (!row || row.kind !== 'line' || !row.lineId) return;
      const raw = edit.value.trim();
      if (raw === '') {
        if (row.hasEtc) etcValues.set(index, null);
        return;
      }
      const parsed = parseMoneyInput(raw);
      if (isMoneyParseError(parsed)) {
        failures.push({
          message: `ETC “${edit.value}” rejected for “${row.item}”: ${parsed.error}`,
          rowKey: row.key,
          colKey: edit.colKey,
        });
        return;
      }
      if (parsed.blank) return;
      etcValues.set(index, parsed.cents);
    });
    if (failures.length > 0) {
      const first = failures[0];
      const message = failures.length === 1
        ? `${first.message} Nothing was changed.`
        : `${first.message} (${failures.length} cells rejected — nothing was changed.)`;
      showFeedback(message, {
        anchor: budgetFeedbackCellAnchor(
          () => cellAnchorRef.current,
          failures.length === 1 ? first.rowKey : undefined,
          failures.length === 1 ? first.colKey : undefined,
        ),
      });
      return;
    }
    clearFeedback();
    const byId = new Map<string, Partial<BudgetLine>>();
    edits.forEach((edit, index) => {
      const row = rowMeta.get(edit.row);
      if (!row || row.kind !== 'line' || !row.lineId) return;
      if (edit.colKey === 'etc') {
        if (!etcValues.has(index)) return;
        const cents = etcValues.get(index) ?? undefined;
        if (cents !== undefined && cents === Number(row.etcCents)) return;
        byId.set(row.lineId, { ...byId.get(row.lineId), etcCents: cents });
      } else if (edit.colKey === 'reason') {
        const reason = edit.value.trim();
        if (reason === row.reason) return;
        byId.set(row.lineId, { ...byId.get(row.lineId), etcReason: reason || undefined });
      }
    });
    if (byId.size > 0) {
      onLineUpdates([...byId.entries()].map(([id, updates]) => ({ id, updates })));
    }
  }, [rowMeta, onLineUpdates, showFeedback, clearFeedback]);

  const rowMenuItems = React.useCallback((rowIndex: number, close: () => void) => {
    const row = rowMeta.get(rowIndex);
    if (readOnly || !row || row.kind !== 'line' || !row.lineId || !row.hasEtc) return null;
    return (
      <ContextMenuItem
        onClick={() => {
          close();
          onLineUpdates([{ id: row.lineId, updates: { etcCents: undefined } }]);
        }}
      >
        Use automatic ETC
      </ContextMenuItem>
    );
  }, [rowMeta, readOnly, onLineUpdates]);

  const rowTheme = React.useCallback((rowIndex: number) => {
    const row = rowMeta.get(rowIndex);
    if (!row) return undefined;
    const base = budgetBandTheme(row.kind);
    if (row.excluded !== '1') return base;
    return {
      ...(base || {}),
      bgCell: base ? base.bgCell : '#f4f4f5',
      textDark: '#71717a',
      textMedium: '#71717a',
      textLight: '#8a8a93',
    };
  }, [rowMeta]);

  const getCellContent = React.useCallback((col: InlineGlideColumn, row: CostGridRow): GridCell => {
    const isLine = row.kind === 'line';
    switch (col.key) {
      case 'disclosure':
        if (row.hasChildren !== '1') return textCell('', { readonly: true, allowOverlay: false });
        if (row.kind === 'category') {
          return disclosureGlyphCell({
            expanded: !isCategoryCollapsed(row.id),
            label: `${isCategoryCollapsed(row.id) ? 'Expand' : 'Collapse'} ${row.item}`,
            onActivate: () => toggleCategory(row.id),
          });
        }
        return disclosureGlyphCell({
          expanded: !isAccountCollapsed(row.id),
          label: `${isAccountCollapsed(row.id) ? 'Expand' : 'Collapse'} ${row.item}`,
          onActivate: () => toggleAccount(row.id),
        });
      case 'item':
        return textCell(row.item, {
          readonly: true,
          allowOverlay: false,
          displayData: row.excluded === '1' && row.exclusionDisplay ? `${row.item} — ${row.exclusionDisplay}` : undefined,
          role: isLine ? undefined : 'structural',
        });
      case 'budget':
      case 'actual':
      case 'committed':
      case 'efc':
      case 'percent': {
        const display = col.key === 'budget' ? row.budgetDisplay
          : col.key === 'actual' ? row.actualDisplay
            : col.key === 'committed' ? row.committedDisplay
              : col.key === 'efc' ? row.efcDisplay
                : row.percentDisplay;
        return textCell(row[col.key] || '', {
          readonly: true, allowOverlay: false, displayData: display, align: 'right', role: 'calculated',
        });
      }
      case 'etc':
        if (!isLine || row.excluded === '1') return textCell(row.etc, { readonly: true, allowOverlay: false, displayData: row.etcDisplay, align: 'right', role: 'calculated' });
        return readOnly
          ? textCell(row.etc, { readonly: true, allowOverlay: false, displayData: row.etcDisplay, align: 'right' })
          : textCell(row.etc, { allowOverlay: true, displayData: row.etcDisplay, align: 'right' });
      case 'variance': {
        const color = row.varianceTone === 'good' ? '#047857' : row.varianceTone === 'bad' ? '#b91c1c' : undefined;
        return textCell(row.variance, {
          readonly: true,
          allowOverlay: false,
          displayData: row.varianceDisplay,
          align: 'right',
          role: 'calculated',
          themeOverride: color ? { textDark: color, textMedium: color, textLight: color } : undefined,
        });
      }
      case 'reason':
        if (!isLine) return textCell('', { readonly: true, allowOverlay: false });
        return readOnly
          ? textCell(row.reason, { readonly: true, allowOverlay: false })
          : textCell(row.reason, { allowOverlay: true, align: 'left' });
      default:
        return textCell(row[col.key] ?? '', { readonly: true, allowOverlay: false, align: col.align });
    }
  }, [readOnly, toggleAccount, toggleCategory]);

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-cost-report data-columns-visible={responsive.columns.length}>
      <InlineGlideTable
        {...copyProps}
        columns={responsive.columns}
        columnSpecs={responsive.specs}
        configurableColumns
        rows={rows}
        getCellContent={getCellContent}
        onCommit={commit}
        onRegisterCellAnchor={registerCellAnchor}
        editableKeys={EDITABLE}
        readOnly={readOnly}
        rowThemeOverride={rowTheme}
        heightMode="fill"
        columnSizing="fill"
        columnWidths={columnWidths}
        onColumnWidthsChange={setAllColumnWidths}
        onResetColumnWidths={resetColumnWidths}
        rowMenuItems={rowMenuItems}
        headerMenuItems={hasSavedWidths ? close => (
          <ContextMenuItem onClick={() => { close(); resetColumnWidths(); }}>Fit columns to width</ContextMenuItem>
        ) : undefined}
        baseRowHeight={26}
        baseHeaderHeight={30}
        presenceScope={budgetGridPresenceScope('cost', report.versionId)}
        presenceRowKey={row => row.key}
        knownColumnKeys={responsive.knownKeys}
        presenceCollapsedRowAnchor={collapsedRowAnchor}
        viewRestore={viewRestore}
        onViewChange={onViewChange}
        dataAttr="cost-report-grid"
        emptyLabel="No budget categories yet — add lines in the Budget sheet."
      />
    </div>
  );
}
