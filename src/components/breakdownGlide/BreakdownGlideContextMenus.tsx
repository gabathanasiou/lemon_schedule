import {
  ArrowDown, ArrowUp, ClipboardPaste, Copy, CopyPlus, ExternalLink, Eye, Plus, Scissors, Trash2,
} from 'lucide-react';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from '../ContextMenu';
import { TableCopyContextItems } from '../TableCopyMenu';
import type { TableCopyScope, TableCopySummary } from '../../lib/tableCopy';

export interface BreakdownRowContextMenuState {
  x: number;
  y: number;
  row: number;
  col?: number;
}

export interface BreakdownSortMenuState {
  x: number;
  y: number;
  colKey: string;
  label: string;
}

/**
 * Row + header sort context menus for the Glide Breakdown (extracted from
 * BreakdownTabGlide, roadmap 413). Presentational only — every action is a
 * callback into the grid composition root. The contextual Delete Scene(s)
 * entry lives here (keyboard: Shift+F10 / ContextMenu key opens this menu at
 * the current selection; touch: tap the row marker).
 */
export function BreakdownGlideContextMenus(props: {
  contextMenu: BreakdownRowContextMenuState | null;
  onCloseContextMenu: () => void;
  sceneCount: number;
  locked: boolean;
  selectMode: boolean;
  hasSelection: boolean;
  hasActiveCell: boolean;
  copySummary: TableCopySummary;
  onCopy: () => void;
  onCut: () => void;
  onClear: () => void;
  onPasteFromMenu: () => void;
  onPasteAtRow: (row: number) => void;
  onPasteToAddRow: () => void;
  onCopyTable: (scope: TableCopyScope) => void;
  onInsertAbove: (row: number) => void;
  onInsertBelow: (row: number) => void;
  onDuplicate: (row: number) => void;
  onOpenSheet: (row: number) => void;
  onOpenSheetInPopout?: (row: number) => void;
  /** Only true on non-coarse devices when Shift is held. */
  showPopout: boolean;
  deleteLabel: string;
  onDeleteFromContext: (row: number) => void;
  elementColumnLabel: string | null;
  onOpenElementColumn: (row: number) => void;

  sortMenu: BreakdownSortMenuState | null;
  onCloseSortMenu: () => void;
  onSort: (colKey: string, direction: 'asc' | 'desc') => void;
}) {
  const {
    contextMenu, onCloseContextMenu, sceneCount, locked, selectMode, hasSelection, hasActiveCell,
    copySummary, onCopy, onCut, onClear, onPasteFromMenu, onPasteAtRow, onPasteToAddRow, onCopyTable,
    onInsertAbove, onInsertBelow, onDuplicate, onOpenSheet, onOpenSheetInPopout, showPopout,
    deleteLabel, onDeleteFromContext, elementColumnLabel, onOpenElementColumn,
    sortMenu, onCloseSortMenu, onSort,
  } = props;
  const iconCls = 'w-3 h-3 text-[color:var(--ui-text-faint)]';

  return (
    <>
      <ContextMenu open={!!contextMenu} x={contextMenu?.x ?? 0} y={contextMenu?.y ?? 0} onClose={onCloseContextMenu} label="Scene actions">
        {contextMenu && contextMenu.row < sceneCount && (
          <>
            {contextMenu.col !== undefined && (
              <>
                <ContextMenuItem onClick={onCopy} icon={<Copy className={iconCls} />} disabled={!hasSelection}>Copy</ContextMenuItem>
                <ContextMenuItem onClick={onCut} icon={<Scissors className={iconCls} />} disabled={!hasSelection || locked || selectMode}>Cut</ContextMenuItem>
                {contextMenu.col >= 0 ? (
                  <ContextMenuItem onClick={onPasteFromMenu} icon={<ClipboardPaste className={iconCls} />} disabled={!hasActiveCell || locked || selectMode}>Paste</ContextMenuItem>
                ) : (
                  <ContextMenuItem onClick={() => onPasteAtRow(contextMenu.row)} icon={<ClipboardPaste className={iconCls} />} disabled={locked || selectMode}>Paste</ContextMenuItem>
                )}
                <ContextMenuItem onClick={onClear} icon={<Trash2 className={iconCls} />} disabled={!hasSelection || locked || selectMode}>Clear</ContextMenuItem>
                <ContextMenuDivider />
              </>
            )}
            <TableCopyContextItems summary={copySummary} onCopy={onCopyTable} />
            <ContextMenuDivider />
            <ContextMenuItem onClick={() => { onInsertAbove(contextMenu.row); onCloseContextMenu(); }} icon={<Plus className={iconCls} />} disabled={locked || selectMode}>Insert Above</ContextMenuItem>
            <ContextMenuItem onClick={() => { onInsertBelow(contextMenu.row); onCloseContextMenu(); }} icon={<ArrowDown className={iconCls} />} disabled={locked || selectMode}>Insert Below</ContextMenuItem>
            <ContextMenuItem onClick={() => { onDuplicate(contextMenu.row); onCloseContextMenu(); }} icon={<CopyPlus className={iconCls} />} disabled={locked || selectMode}>Duplicate</ContextMenuItem>
            <ContextMenuDivider />
            {showPopout && onOpenSheetInPopout ? (
              <ContextMenuItem onClick={() => { onOpenSheetInPopout(contextMenu.row); onCloseContextMenu(); }} icon={<ExternalLink className={iconCls} />}>Open in New Window</ContextMenuItem>
            ) : (
              <ContextMenuItem onClick={() => { onOpenSheet(contextMenu.row); onCloseContextMenu(); }} icon={<Eye className={iconCls} />}>Open Sheet</ContextMenuItem>
            )}
            <ContextMenuDivider />
            <ContextMenuItem
              onClick={() => { onDeleteFromContext(contextMenu.row); onCloseContextMenu(); }}
              variant="danger"
              icon={<Trash2 className="w-3 h-3" />}
              disabled={locked || selectMode}
            >
              {deleteLabel}
            </ContextMenuItem>
            {contextMenu.col !== undefined && elementColumnLabel && (
              <>
                <ContextMenuDivider />
                <ContextMenuItem
                  onClick={() => { onOpenElementColumn(contextMenu.row); onCloseContextMenu(); }}
                  icon={<Eye className={iconCls} />}
                >
                  Go to Element Manager → {elementColumnLabel}
                </ContextMenuItem>
              </>
            )}
          </>
        )}
        {contextMenu && contextMenu.row === sceneCount && (
          <ContextMenuItem onClick={onPasteToAddRow} icon={<ClipboardPaste className={iconCls} />} disabled={locked}>Paste</ContextMenuItem>
        )}
      </ContextMenu>

      <ContextMenu open={!!sortMenu} x={sortMenu?.x ?? 0} y={sortMenu?.y ?? 0} onClose={onCloseSortMenu} label="Sort options">
        {sortMenu && (() => {
          const numericKeys = new Set(['pageCount', 'scriptDay']);
          const isNumeric = numericKeys.has(sortMenu.colKey);
          return (
            <>
              <ContextMenuItem
                onClick={() => { onSort(sortMenu.colKey, 'asc'); onCloseSortMenu(); }}
                icon={<ArrowUp className={iconCls} />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Smallest to Largest' : 'Sort A to Z'}
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => { onSort(sortMenu.colKey, 'desc'); onCloseSortMenu(); }}
                icon={<ArrowDown className={iconCls} />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Largest to Smallest' : 'Sort Z to A'}
              </ContextMenuItem>
            </>
          );
        })()}
      </ContextMenu>
    </>
  );
}
