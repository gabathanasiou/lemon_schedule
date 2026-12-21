import React from 'react';
import { Plus } from 'lucide-react';
import { GridCellKind, type GridCell } from '@glideapps/glide-data-grid';
import { kitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import { InlineGlideTable, type InlineGlideCellAnchor, type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction } from '../InlineGlideTable';
import { textCell, colorSwatchCell } from '../../lib/glideCells';
import type { GlideColumnEditor } from '../../lib/glideEditor';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import { budgetFeedbackCellAnchor, useBudgetFeedback } from './BudgetFeedback';
import Button from '../Button';
import { ContextMenuItem } from '../ContextMenu';

import { BudgetGridHint } from './BudgetGridHint';

export type LibraryTableKey = 'fringes' | 'groups' | 'globals' | 'units' | 'currencies' | 'markups';

export interface LibraryRow extends Record<string, string> {
  key: string;
  id: string;
}

/**
 * One Library reference table (roadmap 334/410): the shared InlineGlideTable
 * recipe on the flat Library page (no floating card), with a compact section
 * header, trailing delete action, optional assignment tick and per-key presence
 * scope so selection/scroll survive section switches. Rows with a shared
 * editor (Fringes/Groups/Markups) also carry an in-cell (i) action lane in
 * their first column, revealed on hover or selection (same contract as the
 * Budget sheet's item cell).
 */
const LIBRARY_ERROR_THEME = { textDark: '#b91c1c', textMedium: '#b91c1c', textLight: '#b91c1c' };
const WARNING_TEXT_THEME = { textDark: '#b45309', textMedium: '#b45309', textLight: '#b45309' };

export function BudgetLibrarySectionHeader({
  title, subtitle = 'Shared across versions', headingId, children,
}: {
  title: string;
  subtitle?: string;
  headingId?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-2" data-budget-library-section-header>
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h2 id={headingId} className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[color:var(--ui-text-strong)]">{title}</h2>
        {subtitle && <span className="truncate text-[11px] text-[color:var(--ui-text-faint)]">{subtitle}</span>}
      </div>
      {children && (
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
          {children}
        </div>
      )}
    </header>
  );
}

interface BudgetLibraryTableProps {
  title: string;
  /** Stable presence scope for this library table (`budget:library:<key>`). */
  scopeKey: LibraryTableKey;
  /** Quiet context line above the table (e.g. currency defaults summary). */
  summary?: React.ReactNode;
  columns: (InlineGlideColumn & { editable?: boolean; swatch?: boolean })[];
  rows: LibraryRow[];
  readOnly: boolean;
  onCommit: (edits: InlineGlideEdit[]) => void;
  onAdd?: () => void;
  onDelete?: (id: string) => void;
  addLabel?: string;
  editors?: Record<string, GlideColumnEditor>;
  onEdit?: (id: string) => void;
  /** Extra header actions before the shared Add button (e.g. Sync rates). */
  headerActions?: React.ReactNode;
  /** Inline status line under the table (rate-sync error/stamp). */
  footerNote?: React.ReactNode;
  gridHeightClass?: string;
  /** Rejection message for an invalid edit in this table (floating feedback). */
  error?: string | null;
  /** Bumps when the same rejection repeats so the floating message refreshes. */
  errorNonce?: number;
  onDismissError?: () => void;
  /** Restores the grid's viewport/selection after a section switch. */
  viewRestore?: GlideViewRestore | null;
  onViewChange?: (state: GlideViewState) => void;
  /** Optional per-row override (e.g. the active base currency rate). */
  cellReadOnly?: (row: LibraryRow, colKey: string) => boolean;
  /** Paints a cell in the shared error tone (e.g. stored global formula error). */
  cellError?: (row: LibraryRow, colKey: string) => boolean;
  /** Per-(row,column) inline editor config (e.g. global Value formula cell). */
  getEditor?: (row: number, colKey: string) => GlideColumnEditor | undefined | null;
  /** Stored formula for range copy (globals table Value cells). */
  getFormula?: (row: number, colKey: string) => string | null | undefined;
  /** Activates the selected cell editor after a host-initiated selection
   *  (Add Global: name cell selected for immediate naming). */
  focusRequest?: { token: number; rowKey?: string } | null;
  /** Optional minimal hover info (e.g. globals symbol/description hint). */
  rowTooltip?: (row: Record<string, string>, rowIndex: number, colKey: string) => React.ReactNode;
  compact?: boolean;
  checked?: (row: LibraryRow) => boolean;
  /** The section header is rendered by the host (e.g. Globals with its own actions). */
  hideHeader?: boolean;
  /** Painted display override for a cell whose stored value is empty/different
   *  (e.g. currencies: `Missing rate` in amber while the editor stays blank). */
  cellDisplayData?: (row: LibraryRow, colKey: string) => { text: string; tone?: 'warning' } | undefined;
}

/** Keyed per section so switching Library sections remounts the table (and
 *  its feedback controller), letting the old section's error be dismissed
 *  instead of leaking into the next table's reused instance. */
export function BudgetLibraryTable(props: BudgetLibraryTableProps) {
  return <BudgetLibraryTableInner key={props.scopeKey} {...props} />;
}

function BudgetLibraryTableInner({
  title, scopeKey, summary, columns, rows, readOnly, onCommit, onAdd, onDelete, addLabel, editors, onEdit,
  headerActions, footerNote, gridHeightClass, error, errorNonce, onDismissError, viewRestore, onViewChange, cellReadOnly,
  cellError, getEditor, getFormula, focusRequest, rowTooltip, compact, checked, hideHeader, cellDisplayData,
}: BudgetLibraryTableProps) {
  const editable = React.useMemo(() => new Set(columns.filter(c => c.editable).map(c => c.key)), [columns]);
  const { show: showFeedback, clear: clearFeedback, region: feedbackRegion } = useBudgetFeedback();
  const cellAnchorRef = React.useRef<InlineGlideCellAnchor | null>(null);
  const registerCellAnchor = React.useCallback((anchor: InlineGlideCellAnchor | null) => {
    cellAnchorRef.current = anchor;
  }, []);
  const tableRef = React.useRef<HTMLDivElement>(null);
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  const handledFocusTokenRef = React.useRef<number | null>(null);
  const onDismissErrorRef = React.useRef(onDismissError);
  onDismissErrorRef.current = onDismissError;
  const hasRowMenu = (!readOnly && !!onDelete) || !!onEdit;

  // Library validation lives in the view (`BudgetLibraryView`): surface its
  // error through the shared floating feedback path (unanchored by cell →
  // anchored at the table grid). Auto-dismiss clears the view's error state.
  React.useEffect(() => {
    if (!error) {
      clearFeedback();
      return;
    }
    showFeedback(error, {
      anchor: budgetFeedbackCellAnchor(() => cellAnchorRef.current),
      onDismiss: () => onDismissErrorRef.current?.(),
    });
  }, [error, errorNonce, showFeedback, clearFeedback]);

  // Host-requested selection lands on the target
  // cell via `viewRestore`. Once Glide's accessible selection reflects it,
  // activate that cell's editor so typing names it at once.
  React.useEffect(() => {
    if (!focusRequest || handledFocusTokenRef.current === focusRequest.token) return;
    let cancelled = false;
    let timer = 0;
    const startedAt = Date.now();
    const activateSelected = () => {
      if (cancelled) return;
      const currentRows = rowsRef.current;
      const rowIndex = focusRequest.rowKey
        ? currentRows.findIndex(row => row.key === focusRequest.rowKey)
        : -1;
      if (focusRequest.rowKey && rowIndex < 0) {
        if (Date.now() - startedAt < 1200) timer = window.setTimeout(activateSelected, 50);
        return;
      }
      const rowSuffix = rowIndex >= 0 ? `-${rowIndex}` : null;
      const root = tableRef.current;
      const selected = root?.querySelector('td[role="gridcell"][aria-selected="true"]') as HTMLElement | null;
      if (selected && (!rowSuffix || (selected.id || '').endsWith(rowSuffix))) {
        handledFocusTokenRef.current = focusRequest.token;
        selected.scrollIntoView({ block: 'nearest' });
        selected.focus();
        selected.click();
        return;
      }
      if (Date.now() - startedAt < 1200) {
        timer = window.setTimeout(activateSelected, 50);
        return;
      }
      const canvas = root?.querySelector('canvas[data-testid="data-grid-canvas"]') as HTMLElement | null;
      canvas?.focus();
    };
    timer = window.setTimeout(activateSelected, 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [focusRequest]);

  const getCellContent = React.useCallback((col: InlineGlideColumn & { swatch?: boolean }, row: LibraryRow): GridCell => {
    if (col.swatch) {
      return colorSwatchCell({
        color: row[col.key] || '#d4d4d8',
        label: row[col.key] || 'No colour',
        onActivate: onEdit && !readOnly ? () => onEdit(row.id) : undefined,
      });
    }
    const canEdit = !readOnly && editable.has(col.key) && !cellReadOnly?.(row, col.key);
    const hasError = !!cellError?.(row, col.key);
    const raw = row[col.key] ?? '';
    if (col.key === 'checked' && checked) {
      return { kind: GridCellKind.Boolean, data: checked(row), readonly: !canEdit, allowOverlay: false, contentAlign: 'center' };
    }
    const align = col.align === 'right' ? 'right' as const : col.align === 'center' ? 'center' as const : 'left' as const;
    // Shared editor rows: the first column carries the hover/selected (i)
    // action lane that opens the row's modal (Glide cell-actions contract).
    if (onEdit && col.key === columns[checked ? 1 : 0]?.key) {
      return kitActionFieldCell({
        value: raw,
        readonly: !canEdit,
        allowOverlay: canEdit,
        align,
        action: { icon: 'info', label: `Edit ${raw || 'row'}`, onActivate: () => onEdit(row.id) },
        ...(hasError ? { themeOverride: LIBRARY_ERROR_THEME } : {}),
      });
    }
    const display = cellDisplayData?.(row, col.key);
    return textCell(raw, {
      readonly: !canEdit,
      allowOverlay: canEdit,
      align,
      ...(display
        ? { displayData: display.text, ...(display.tone === 'warning' ? { themeOverride: WARNING_TEXT_THEME } : {}) }
          : {}),
      ...(hasError ? { themeOverride: LIBRARY_ERROR_THEME } : {}),
    });
  }, [editable, readOnly, onEdit, cellReadOnly, cellError, checked, cellDisplayData, columns]);

  const rowActions = React.useCallback((rowIndex: number): InlineGlideRowAction[] => {
    if (readOnly || !onDelete) return [];
    const row = rows[rowIndex];
    if (!row) return [];
    return [{
      key: 'delete',
      title: `Delete ${row[columns[checked ? 1 : 0].key] || 'row'}`,
      icon: 'trash',
      onClick: () => onDelete(row.id),
    }];
  }, [rows, columns, checked, readOnly, onDelete]);

  return (
    <section className="min-w-0 shrink-0 overflow-hidden rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]" aria-label={title} data-budget-library-table={scopeKey}>
      {feedbackRegion}
      {!hideHeader && (
        <div className="px-3 pt-2"><BudgetLibrarySectionHeader title={title}>
          {headerActions}
          {onAdd && <Button variant="outline" onClick={onAdd} disabled={readOnly} data-budget-library-add>
            <Plus className="w-3.5 h-3.5" /> {addLabel}
          </Button>}
        </BudgetLibrarySectionHeader></div>
      )}
      {summary && <div className="px-3 pb-2 text-[11px] text-[color:var(--ui-text-muted)]">{summary}</div>}
      <div className={hideHeader ? undefined : 'border-t border-[var(--ui-border)]'}>
          <div ref={tableRef} className={gridHeightClass ? `${gridHeightClass} flex flex-col` : undefined}>
            <InlineGlideTable
              columns={columns}
              rows={rows}
              getCellContent={getCellContent}
              onCommit={onCommit}
              onRegisterCellAnchor={registerCellAnchor}
              editableKeys={editable}
              readOnly={readOnly}
              rowActions={compact || readOnly || !onDelete ? undefined : rowActions}
              editors={editors}
              getEditor={getEditor}
              getFormula={getFormula}
              rowTooltip={rowTooltip && ((row, index, key) => {
                const content = rowTooltip(row, index, key);
                return content && <BudgetGridHint>{content}</BudgetGridHint>;
              })}
              heightMode={gridHeightClass ? 'fill' : 'content'}
              presenceScope={compact ? undefined : `budget:library:${scopeKey}`}
              viewRestore={viewRestore}
              onViewChange={onViewChange}
              rowMenuItems={hasRowMenu ? (rowIndex, close) => {
                const row = rows[rowIndex];
                if (!row) return null;
                const label = row[columns[checked ? 1 : 0].key] || 'row';
                return (
                  <>
                    {onEdit && (
                      <ContextMenuItem onClick={() => { close(); onEdit(row.id); }}>
                        {readOnly ? 'View' : 'Edit'} {label}
                      </ContextMenuItem>
                    )}
                    {!readOnly && onDelete && (
                      <ContextMenuItem onClick={() => { close(); onDelete(row.id); }}>
                        Delete {label}
                      </ContextMenuItem>
                    )}
                  </>
                );
              } : undefined}
              baseRowHeight={26}
              baseHeaderHeight={28}
              emptyLabel={`No ${title.toLowerCase()} yet`}
            />
          </div>
      </div>
      {footerNote && <div className="px-3 py-2 text-[11px]">{footerNote}</div>}
    </section>
  );
}
