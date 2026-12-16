import React from 'react';
import { Plus } from 'lucide-react';
import type { GridCell } from '@glideapps/glide-data-grid';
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
 * recipe with a compact action header, row (i) editor hook, trash delete and
 * per-key presence scope so selection/scroll survive section switches.
 */
const LIBRARY_ERROR_THEME = { textDark: '#b91c1c', textMedium: '#b91c1c', textLight: '#b91c1c' };

interface BudgetLibraryTableProps {
  title: string;
  /** Stable presence scope for this library table (`budget:library:<key>`). */
  scopeKey: LibraryTableKey;
  hint?: string;
  /** Quiet context line on the header's left (e.g. currency defaults summary). */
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
  /** Activates the selected cell editor after a host-initiated selection
   *  (Add Global: symbol cell selected for immediate naming). */
  focusRequest?: { token: number; rowKey?: string } | null;
  /** Optional minimal hover info (e.g. globals symbol/description hint). */
  rowTooltip?: (row: Record<string, string>, rowIndex: number, colKey: string) => React.ReactNode;
}

/** Keyed per section so switching Library sections remounts the table (and
 *  its feedback controller), letting the old section's error be dismissed
 *  instead of leaking into the next table's reused instance. */
export function BudgetLibraryTable(props: BudgetLibraryTableProps) {
  return <BudgetLibraryTableInner key={props.scopeKey} {...props} />;
}

function BudgetLibraryTableInner({
  title, scopeKey, hint, summary, columns, rows, readOnly, onCommit, onAdd, onDelete, addLabel, editors, onEdit,
  headerActions, footerNote, gridHeightClass, error, errorNonce, onDismissError, viewRestore, onViewChange, cellReadOnly,
  cellError, getEditor, focusRequest, rowTooltip,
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
  // Host-requested selection (Add Global) lands on the new Symbol cell via
  // `viewRestore`. Once Glide's accessible selection reflects it, activate
  // that cell's editor so the symbol is selected and typing names it at once.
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
        onActivate: onEdit && !readOnly ? () => onEdit(row.id) : undefined,
      });
    }
    const canEdit = !readOnly && editable.has(col.key) && !cellReadOnly?.(row, col.key);
    const hasError = !!cellError?.(row, col.key);
    return textCell(row[col.key] ?? '', {
      readonly: !canEdit,
      allowOverlay: canEdit,
      align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left',
      ...(hasError ? { themeOverride: LIBRARY_ERROR_THEME } : {}),
    });
  }, [editable, readOnly, onEdit, cellReadOnly, cellError]);
  const rowInfo = React.useCallback((rowIndex: number) => {
    if (!onEdit) return null;
    const row = rows[rowIndex];
    if (!row) return null;
    return { title: `Edit ${row[columns[0].key] || 'row'}`, onClick: () => onEdit(row.id) };
  }, [rows, columns, onEdit]);
  const rowActions = React.useCallback((rowIndex: number): InlineGlideRowAction[] => {
    if (readOnly) return [];
    const row = rows[rowIndex];
    if (!row) return [];
    return [{ key: 'delete', title: `Delete ${row[columns[0].key] || 'row'}`, icon: 'trash', onClick: () => onDelete(row.id) }];
  }, [readOnly, rows, columns, onDelete]);

  return (
    <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]" aria-label={title}>
      {feedbackRegion}
      <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)]">
        <div className="min-w-0 flex-1">
          <h2 className="sr-only">{title}</h2>
          {summary && <div className="text-[11px] text-[color:var(--ui-text-muted)]">{summary}</div>}
          {hint && <p className="text-[10px] text-[color:var(--ui-text-faint)]">{hint}</p>}
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
          {headerActions}
          <Button theme="light" onClick={onAdd} disabled={readOnly}>
            <Plus className="w-3.5 h-3.5" /> {addLabel}
          </Button>
        </div>
      </header>
      <div ref={tableRef} className={gridHeightClass ? `${gridHeightClass} flex flex-col` : undefined}>
        <InlineGlideTable
          columns={columns}
          rows={rows}
          getCellContent={getCellContent}
          onCommit={onCommit}
          onRegisterCellAnchor={registerCellAnchor}
          editableKeys={editable}
          readOnly={readOnly}
          rowActions={rowActions}
          rowInfo={onEdit ? rowInfo : undefined}
          editors={editors}
          getEditor={getEditor}
          rowTooltip={rowTooltip}
          heightMode={gridHeightClass ? 'fill' : 'content'}
          presenceScope={`budget:library:${scopeKey}`}
          viewRestore={viewRestore}
          onViewChange={onViewChange}
          rowMenuItems={(rowIndex, close) => {
            if (readOnly) return null;
            const row = rows[rowIndex];
            if (!row) return null;
            return (
              <>
                {onEdit && (
                  <ContextMenuItem onClick={() => { close(); onEdit(row.id); }}>
                    Edit {row[columns[0].key] || 'row'}
                  </ContextMenuItem>
                )}
                <ContextMenuItem onClick={() => { close(); onDelete(row.id); }}>
                  Delete {row[columns[0].key] || 'row'}
                </ContextMenuItem>
              </>
            );
          }}
          baseRowHeight={26}
          baseHeaderHeight={28}
          emptyLabel={`No ${title.toLowerCase()} yet`}
        />
      </div>
      {footerNote && <div className="px-3 py-1.5 border-t border-[color:var(--ui-border)]">{footerNote}</div>}
    </section>
  );
}
