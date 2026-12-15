import React from 'react';
import { Plus } from 'lucide-react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { InlineGlideTable, type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction } from '../InlineGlideTable';
import { textCell, colorSwatchCell } from '../../lib/glideCells';
import type { GlideColumnEditor } from '../../lib/glideEditor';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import { BudgetErrorBanner } from './fields';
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
export function BudgetLibraryTable({
  title, scopeKey, hint, summary, columns, rows, readOnly, onCommit, onAdd, onDelete, addLabel, editors, onEdit,
  headerActions, footerNote, gridHeightClass, error, onDismissError, viewRestore, onViewChange, cellReadOnly,
}: {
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
  /** Inline rejection message for an invalid money edit in this table. */
  error?: string | null;
  onDismissError?: () => void;
  /** Restores the grid's viewport/selection after a section switch. */
  viewRestore?: GlideViewRestore | null;
  onViewChange?: (state: GlideViewState) => void;
  /** Optional per-row override (e.g. formula-owned global values stay read-only). */
  cellReadOnly?: (row: LibraryRow, colKey: string) => boolean;
}) {
  const editable = React.useMemo(() => new Set(columns.filter(c => c.editable).map(c => c.key)), [columns]);
  const getCellContent = React.useCallback((col: InlineGlideColumn & { swatch?: boolean }, row: LibraryRow): GridCell => {
    if (col.swatch) {
      return colorSwatchCell({
        color: row[col.key] || '#d4d4d8',
        label: row[col.key] || 'No colour',
        onActivate: onEdit && !readOnly ? () => onEdit(row.id) : undefined,
      });
    }
    const canEdit = !readOnly && editable.has(col.key) && !cellReadOnly?.(row, col.key);
    return textCell(row[col.key] ?? '', {
      readonly: !canEdit,
      allowOverlay: canEdit,
      align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left',
    });
  }, [editable, readOnly, onEdit, cellReadOnly]);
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
      <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)]">
        <div className="min-w-0 flex-1">
          <h2 className="sr-only">{title}</h2>
          {summary && <div className="text-[11px] text-[color:var(--ui-text-muted)]">{summary}</div>}
          {hint && <p className="text-[10px] text-[color:var(--ui-text-faint)]">{hint}</p>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {headerActions}
          <Button theme="light" onClick={onAdd} disabled={readOnly}>
            <Plus className="w-3.5 h-3.5" /> {addLabel}
          </Button>
        </div>
      </header>
      <BudgetErrorBanner message={error} onDismiss={onDismissError} />
      <div className={gridHeightClass ? `${gridHeightClass} flex flex-col` : undefined}>
        <InlineGlideTable
          columns={columns}
          rows={rows}
          getCellContent={getCellContent}
          onCommit={onCommit}
          editableKeys={editable}
          readOnly={readOnly}
          rowActions={rowActions}
          rowInfo={onEdit ? rowInfo : undefined}
          editors={editors}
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
