import {
  ArrowDown, ArrowUp, ClipboardPaste, Columns3, Copy, CopyPlus, ExternalLink, Eye, EyeOff, Plus, Scissors, Trash2,
} from 'lucide-react';
import { ContextMenu, ContextMenuDivider, ContextMenuItem, ContextMenuSub } from '../ContextMenu';
import { TableCopyContextItems } from '../TableCopyMenu';
import type { TableCopyScope, TableCopySummary } from '../../lib/tableCopy';

export interface BreakdownRowContextMenuState {
  x: number;
  y: number;
  row: number;
  col?: number;
}

export interface BreakdownHeaderMenuState {
  x: number;
  y: number;
  /** Column key used for sorting (Scene # for the row-marker header). */
  colKey: string;
  label: string;
  /** Actual column header right-clicked; null for the row-marker header. */
  columnKey: string | null;
}

/**
 * Row + header context menus for the Glide Breakdown (extracted from
 * BreakdownTabGlide, roadmap 413). Presentational only — every action is a
 * callback into the grid composition root. The contextual Delete Scene(s)
 * entry lives here (keyboard: Shift+F10 / ContextMenu key opens this menu at
 * the current selection; touch: tap the row marker). The header menu keeps
 * the sort actions and adds user-local Hide / Manage / Show all column
 * actions (available to viewers — never project writes).
 */
export function BreakdownGlideContextMenus(props: {
  contextMenu: BreakdownRowContextMenuState | null;
  onCloseContextMenu: () => void;
  sceneCount: number;
  sceneTitle: string | null;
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
  onAddScene: () => void;
  onInsertAbove: (row: number) => void;
  onInsertBelow: (row: number) => void;
  onDuplicate: (row: number) => void;
  onOpenSheet: (row: number) => void;
  onOpenSheetInPopout?: (row: number) => void;
  /** Only true on non-coarse devices when Shift is held. */
  showPopout: boolean;
  deleteLabel: string;
  onDeleteFromContext: (row: number) => void;

  headerMenu: BreakdownHeaderMenuState | null;
  onCloseHeaderMenu: () => void;
  onSort: (colKey: string, direction: 'asc' | 'desc') => void;
  /** False when the column is locked or is the last visible column. */
  canHideColumn: boolean;
  onHideColumn: (colKey: string) => void;
  onManageColumns: () => void;
  showAllColumns: boolean;
  onShowAllColumns: () => void;
}) {
  const {
    contextMenu, onCloseContextMenu, sceneCount, sceneTitle, locked, selectMode, hasSelection,
    hasActiveCell, copySummary, onCopy, onCut, onClear, onPasteFromMenu, onPasteAtRow, onPasteToAddRow,
    onCopyTable, onAddScene, onInsertAbove, onInsertBelow, onDuplicate, onOpenSheet, onOpenSheetInPopout, showPopout,
    deleteLabel, onDeleteFromContext,
    headerMenu, onCloseHeaderMenu, onSort, canHideColumn, onHideColumn, onManageColumns,
    showAllColumns, onShowAllColumns,
  } = props;
  const iconCls = 'w-3 h-3 text-[color:var(--ui-text-faint)]';

  return (
    <>
      <ContextMenu
        open={!!contextMenu}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        onClose={onCloseContextMenu}
        label={sceneTitle ? `Scene actions: ${sceneTitle}` : 'Scene actions'}
      >
        {contextMenu && contextMenu.row < sceneCount && (
          <>
            {sceneTitle && (
              <>
                <div
                  data-context-menu-scene-title
                  className="truncate px-3 py-1.5 text-[11px] font-semibold tracking-wide text-[color:var(--ui-text-faint)]"
                  title={sceneTitle}
                >
                  {sceneTitle}
                </div>
                <ContextMenuDivider />
              </>
            )}
            {showPopout && onOpenSheetInPopout ? (
              <ContextMenuItem onClick={() => { onOpenSheetInPopout(contextMenu.row); onCloseContextMenu(); }} icon={<ExternalLink className={iconCls} />}>Open in New Window</ContextMenuItem>
            ) : (
              <ContextMenuItem onClick={() => { onOpenSheet(contextMenu.row); onCloseContextMenu(); }} icon={<Eye className={iconCls} />}>Open Scene Sheet</ContextMenuItem>
            )}
            <ContextMenuSub id="breakdown-row-insert" label="Insert" icon={<Plus className={iconCls} />} width="w-44">
              <ContextMenuItem onClick={() => { onInsertAbove(contextMenu.row); onCloseContextMenu(); }} icon={<ArrowUp className={iconCls} />} disabled={locked || selectMode}>Insert Above</ContextMenuItem>
              <ContextMenuItem onClick={() => { onInsertBelow(contextMenu.row); onCloseContextMenu(); }} icon={<ArrowDown className={iconCls} />} disabled={locked || selectMode}>Insert Below</ContextMenuItem>
            </ContextMenuSub>
            <ContextMenuItem onClick={() => { onDuplicate(contextMenu.row); onCloseContextMenu(); }} icon={<CopyPlus className={iconCls} />} disabled={locked || selectMode}>Duplicate</ContextMenuItem>
            <ContextMenuItem
              onClick={() => { onDeleteFromContext(contextMenu.row); onCloseContextMenu(); }}
              variant="danger"
              icon={<Trash2 className="w-3 h-3" />}
              disabled={locked || selectMode}
            >
              {deleteLabel}
            </ContextMenuItem>
            {contextMenu.col !== undefined && (
              <>
                <ContextMenuDivider />
                <ContextMenuItem onClick={onCopy} icon={<Copy className={iconCls} />} disabled={!hasSelection}>Copy</ContextMenuItem>
                <ContextMenuItem onClick={onCut} icon={<Scissors className={iconCls} />} disabled={!hasSelection || locked || selectMode}>Cut</ContextMenuItem>
                {contextMenu.col >= 0 ? (
                  <ContextMenuItem onClick={onPasteFromMenu} icon={<ClipboardPaste className={iconCls} />} disabled={!hasActiveCell || locked || selectMode}>Paste</ContextMenuItem>
                ) : (
                  <ContextMenuItem onClick={() => onPasteAtRow(contextMenu.row)} icon={<ClipboardPaste className={iconCls} />} disabled={locked || selectMode}>Paste</ContextMenuItem>
                )}
                <ContextMenuItem onClick={onClear} icon={<Trash2 className={iconCls} />} disabled={!hasSelection || locked || selectMode}>Clear</ContextMenuItem>
                <ContextMenuDivider />
                <ContextMenuSub id="breakdown-row-copy-table" label="Copy table" icon={<Copy className={iconCls} />} width="w-72">
                  <TableCopyContextItems summary={copySummary} onCopy={onCopyTable} />
                </ContextMenuSub>
              </>
            )}
          </>
        )}
        {contextMenu && contextMenu.row === sceneCount && (
          <>
            <ContextMenuItem
              onClick={() => { onAddScene(); onCloseContextMenu(); }}
              icon={<Plus className={iconCls} />}
              disabled={locked || selectMode}
            >
              Add Scene
            </ContextMenuItem>
            <ContextMenuItem onClick={onPasteToAddRow} icon={<ClipboardPaste className={iconCls} />} disabled={locked}>Paste</ContextMenuItem>
          </>
        )}
      </ContextMenu>

      <ContextMenu open={!!headerMenu} x={headerMenu?.x ?? 0} y={headerMenu?.y ?? 0} onClose={onCloseHeaderMenu} label="Column options">
        {headerMenu && (() => {
          const numericKeys = new Set(['pageCount', 'scriptDay']);
          const isNumeric = numericKeys.has(headerMenu.colKey);
          return (
            <>
              <ContextMenuItem
                onClick={() => { onSort(headerMenu.colKey, 'asc'); onCloseHeaderMenu(); }}
                icon={<ArrowUp className={iconCls} />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Smallest to Largest' : 'Sort A to Z'}
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => { onSort(headerMenu.colKey, 'desc'); onCloseHeaderMenu(); }}
                icon={<ArrowDown className={iconCls} />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Largest to Smallest' : 'Sort Z to A'}
              </ContextMenuItem>
              {headerMenu.columnKey && (
                <>
                  <ContextMenuDivider />
                  <ContextMenuItem
                    onClick={() => { onHideColumn(headerMenu.columnKey!); onCloseHeaderMenu(); }}
                    icon={<EyeOff className={iconCls} />}
                    disabled={!canHideColumn}
                  >
                    Hide “{headerMenu.label}”
                  </ContextMenuItem>
                </>
              )}
              <ContextMenuDivider />
              <ContextMenuItem
                onClick={() => { onManageColumns(); onCloseHeaderMenu(); }}
                icon={<Columns3 className={iconCls} />}
              >
                Manage columns…
              </ContextMenuItem>
              {showAllColumns && (
                <ContextMenuItem
                  onClick={() => { onShowAllColumns(); onCloseHeaderMenu(); }}
                  icon={<Eye className={iconCls} />}
                >
                  Show all columns
                </ContextMenuItem>
              )}
            </>
          );
        })()}
      </ContextMenu>
    </>
  );
}
