import React from 'react';
import { Plus } from 'lucide-react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { kitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import { InlineGlideTable, type InlineGlideCellAnchor, type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction } from '../InlineGlideTable';
import { textCell, colorSwatchCell } from '../../lib/glideCells';
import type { GlideColumnEditor } from '../../lib/glideEditor';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import { budgetFeedbackCellAnchor, useBudgetFeedback } from './BudgetFeedback';
import Button from '../Button';
import { ContextMenuItem } from '../ContextMenu';

export type LibraryTableKey = 'fringes' | 'groups' | 'globals' | 'units' | 'currencies' | 'markups';

export interface LibraryRow extends Record<string, string> {
  key: string;
  id: string;
}

/**
 * One Library reference table (roadmap 334/410): the shared InlineGlideTable
 * recipe on the flat Library page (no floating card), with a compact section
 * header, trailing delete action, optional draft row and per-key presence
 * scope so selection/scroll survive section switches. Rows with a shared
 * editor (Fringes/Groups/Markups) also carry an in-cell (i) action lane in
 * their first column, revealed on hover or selection (same contract as the
 * Budget sheet's item cell).
 */
const LIBRARY_ERROR_THEME = { textDark: '#b91c1c', textMedium: '#b91c1c', textLight: '#b91c1c' };
const PLACEHOLDER_THEME = { textDark: '#a1a1aa', textMedium: '#a1a1aa', textLight: '#a1a1aa' };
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
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-3" data-budget-library-section-header>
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
  onAdd: () => void;
  onDelete: (id: string) => void;
  addLabel: string;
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
   *  (Add Global / draft rows: name cell selected for immediate naming). */
  focusRequest?: { token: number; rowKey?: string } | null;
  /** Optional minimal hover info (e.g. globals symbol/description hint). */
  rowTooltip?: (row: Record<string, string>, rowIndex: number, colKey: string) => React.ReactNode;
  /** Host-rendered draft row validation line + actions (Add / Discard). */
  draftBar?: React.ReactNode;
  /** Muted placeholder text for empty cells on a draft row (`__draft: '1'`). */
  draftPlaceholders?: Record<string, string> | ((row: LibraryRow) => Record<string, string>);
  /** The section header is rendered by the host (e.g. Globals with its own actions). */
  hideHeader?: boolean;
  /** Disable the add action while an unfinished library draft is open. */
  addDisabled?: boolean;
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
  cellError, getEditor, getFormula, focusRequest, rowTooltip, draftBar, draftPlaceholders, hideHeader, cellDisplayData, addDisabled,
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
  const hasRowMenu = !readOnly || !!onEdit;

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

  // Host-requested selection (Add Global / draft rows) lands on the target
  // cell via `viewRestore`. Once Glide's accessible selection reflects it,
  // activate that cell's editor so typing names it at once.
  React.useEffect(() => {
    if (!focusRequest || handledFocusTokenRef.current === focusRequest.token) return;
    handledFocusTokenRef.current = focusRequest.token;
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
        onActivate: onEdit && !readOnly && row.__draft !== '1' ? () => onEdit(row.id) : undefined,
      });
    }
    const canEdit = !readOnly && editable.has(col.key) && !cellReadOnly?.(row, col.key);
    const hasError = !!cellError?.(row, col.key);
    const raw = row[col.key] ?? '';
    const isDraft = row.__draft === '1';
    const align = col.align === 'right' ? 'right' as const : col.align === 'center' ? 'center' as const : 'left' as const;
    // Shared editor rows: the first column carries the hover/selected (i)
    // action lane that opens the row's modal (Glide cell-actions contract).
    if (onEdit && !isDraft && col.key === columns[0]?.key) {
      return kitActionFieldCell({
        value: raw,
        readonly: !canEdit,
        allowOverlay: canEdit,
        align,
        action: { icon: 'info', label: `Edit ${raw || 'row'}`, onActivate: () => onEdit(row.id) },
        ...(hasError ? { themeOverride: LIBRARY_ERROR_THEME } : {}),
      });
    }
    const placeholders = typeof draftPlaceholders === 'function' ? draftPlaceholders(row) : draftPlaceholders;
    const placeholder = isDraft && !raw ? placeholders?.[col.key] : undefined;
    const display = cellDisplayData?.(row, col.key);
    return textCell(raw, {
      readonly: !canEdit,
      allowOverlay: canEdit,
      align,
      ...(display
        ? { displayData: display.text, ...(display.tone === 'warning' ? { themeOverride: WARNING_TEXT_THEME } : {}) }
        : placeholder
          ? { displayData: placeholder, themeOverride: PLACEHOLDER_THEME }
          : {}),
      ...(hasError ? { themeOverride: LIBRARY_ERROR_THEME } : {}),
    });
  }, [editable, readOnly, onEdit, cellReadOnly, cellError, draftPlaceholders, cellDisplayData, columns]);

  const rowActions = React.useCallback((rowIndex: number): InlineGlideRowAction[] => {
    if (readOnly) return [];
    const row = rows[rowIndex];
    if (!row || row.__draft === '1') return [];
    return [{
      key: 'delete',
      title: `Delete ${row[columns[0].key] || 'row'}`,
      icon: 'trash',
      onClick: () => onDelete(row.id),
    }];
  }, [rows, columns, readOnly, onDelete]);

  const isEmpty = rows.length === 0;

  return (
    <section className="min-w-0" aria-label={title} data-budget-library-table={scopeKey}>
      {feedbackRegion}
      {!hideHeader && (
        <BudgetLibrarySectionHeader title={title}>
          {headerActions}
          <Button
            theme="light"
            variant="primary"
            onClick={onAdd}
            disabled={readOnly || addDisabled}
            title={addDisabled ? 'Finish or discard the open draft first' : undefined}
            data-budget-library-add
          >
            <Plus className="w-3.5 h-3.5" /> {addLabel}
          </Button>
        </BudgetLibrarySectionHeader>
      )}
      {summary && <div className="pb-2 text-[11px] text-[color:var(--ui-text-muted)]">{summary}</div>}
      <div className="overflow-hidden rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]">
        {isEmpty ? (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center" data-budget-library-empty>
            <p className="text-xs text-[color:var(--ui-text-faint)]">No {title.toLowerCase()} yet</p>
            {!readOnly && (
              <Button theme="light" variant="outline" onClick={onAdd} disabled={addDisabled}>
                <Plus className="w-3.5 h-3.5" /> Add first {addLabel.toLowerCase()}
              </Button>
            )}
          </div>
        ) : (
          <div ref={tableRef} className={gridHeightClass ? `${gridHeightClass} flex flex-col` : undefined}>
            <InlineGlideTable
              columns={columns}
              rows={rows}
              getCellContent={getCellContent}
              onCommit={onCommit}
              onRegisterCellAnchor={registerCellAnchor}
              editableKeys={editable}
              readOnly={readOnly}
              rowActions={readOnly ? undefined : rowActions}
              editors={editors}
              getEditor={getEditor}
              getFormula={getFormula}
              rowTooltip={rowTooltip}
              heightMode={gridHeightClass ? 'fill' : 'content'}
              presenceScope={`budget:library:${scopeKey}`}
              viewRestore={viewRestore}
              onViewChange={onViewChange}
              rowMenuItems={hasRowMenu ? (rowIndex, close) => {
                const row = rows[rowIndex];
                if (!row || row.__draft === '1') return null;
                const label = row[columns[0].key] || 'row';
                return (
                  <>
                    {onEdit && (
                      <ContextMenuItem onClick={() => { close(); onEdit(row.id); }}>
                        Edit {label}
                      </ContextMenuItem>
                    )}
                    {!readOnly && (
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
        )}
      </div>
      {draftBar && (
        <div className="flex flex-wrap items-center gap-2 px-1 pt-2 text-[11px]" data-budget-library-draft-bar>
          {draftBar}
        </div>
      )}
      {footerNote && <div className="px-1 pt-2 text-[11px]">{footerNote}</div>}
    </section>
  );
}
