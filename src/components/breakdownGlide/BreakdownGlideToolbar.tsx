import React from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowUp, ArrowUpDown, CheckSquare, ChevronDown, CopyPlus, Download, Eye, FileUp, MoreHorizontal,
  Plus, RotateCcw, Square, Trash2, ZoomIn, ZoomOut,
} from 'lucide-react';
import type { GlideColumnViewModel } from '@gabriel/ui-kit';
import { GlideViewMenu } from '@gabriel/ui-kit';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import ToolbarDivider from '../ToolbarDivider';
import { GlideFilter } from '../GlideFilter';
import { TableCopyDropdownItems } from '../TableCopyMenu';
import { ScriptPaneToggle } from '../script/SceneScriptPane';
import type { TableCopyScope, TableCopySummary } from '../../lib/tableCopy';
import type { ProjectAccent } from '../../lib/projectTheme';
import {
  deleteScenesActionLabel,
  describeBreakdownFilter,
  BREAKDOWN_ROW_MARKER_LEGEND,
  type BreakdownFilterCue,
} from '../../lib/breakdownGlideView';

export interface BreakdownGlideToolbarProps {
  headerTarget?: HTMLElement | null;
  filterQuery: string;
  onFilterChange: (query: string) => void;
  totalScenes: number;
  shownScenes: number;
  locked: boolean;
  accent: ProjectAccent;
  onAddScene: () => void;
  selectedRowCount: number;
  onDeleteSelection: () => void;
  columnView: GlideColumnViewModel;
  fontSize: number;
  fontDefault: number;
  onFontSize: (size: number) => void;
  smoothScroll: boolean;
  onToggleSmoothScroll: () => void;
  wrapDescriptions: boolean;
  onToggleWrapDescriptions: () => void;
  copySummary: TableCopySummary;
  onCopyTable: (scope: TableCopyScope) => void;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  scenesCount: number;
  pagesLabel: string;
  /** Visible grid row of the active cell/selection (for row commands). */
  activeRow: number | null;
  onOpenSheetAt: (row: number) => void;
  onDuplicateAt: (row: number) => void;
  onInsertAt: (gridIndex: number) => void;
  onSortByNumber: () => void;
  onCleanEmpty: () => void;
  onImportCSV: () => void;
  onExportCSV: () => void;
  scriptPaneOpen: boolean;
  onToggleScriptPane: () => void;
}

/**
 * Glide Breakdown toolbar (roadmap 413): one fast Add Scene primary action,
 * one View menu (columns/presets/zoom/wrap/smooth scroll/copy) and one More
 * menu (row actions, Info summary, table edits and CSV import/export). The
 * per-row red trash column is gone; deletion lives contextually here, in the
 * row context menu and on the Scene # in-cell details lane.
 */
export function BreakdownGlideToolbar(props: BreakdownGlideToolbarProps) {
  const {
    headerTarget, filterQuery, onFilterChange, totalScenes, shownScenes,
    locked, accent, onAddScene, selectedRowCount, onDeleteSelection, columnView,
    fontSize, fontDefault, onFontSize, smoothScroll, onToggleSmoothScroll,
    wrapDescriptions, onToggleWrapDescriptions, copySummary, onCopyTable,
    moreOpen, onMoreOpenChange, scenesCount, pagesLabel, activeRow,
    onOpenSheetAt, onDuplicateAt, onInsertAt, onSortByNumber, onCleanEmpty,
    onImportCSV, onExportCSV, scriptPaneOpen, onToggleScriptPane,
  } = props;

  const closeAnd = (fn: () => void) => () => {
    onMoreOpenChange(false);
    fn();
  };
  const hasActiveRow = activeRow != null;
  const deleteLabel = deleteScenesActionLabel(selectedRowCount);

  const headerContent = (
    <div className="flex items-center justify-end gap-1">
      <GlideFilter
        value={filterQuery}
        onChange={onFilterChange}
        total={totalScenes}
        shown={shownScenes}
        placeholder="Filter scenes…"
      />
      {selectedRowCount > 0 && (
        <Button
          variant="danger-ghost"
          onClick={onDeleteSelection}
          disabled={locked}
          title={deleteLabel}
          aria-label={deleteLabel}
          data-glide-delete-selection
          data-presence-anchor="toolbar:glide:delete-selection"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" /> Delete
        </Button>
      )}
      <Button variant="primary" cloud={accent} onClick={onAddScene} disabled={locked} data-presence-anchor="toolbar:glide:add-scene">
        <Plus className="w-3.5 h-3.5 shrink-0" /> Add Scene
      </Button>

      <GlideViewMenu
        model={columnView}
        reveal
        align="right"
        theme="light"
        presenceAnchor="toolbar:glide:view"
        testId="breakdown-view-menu"
        extraItems={(
          <>
            <DropdownItem onClick={() => onFontSize(fontSize + 1.5)} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
              Bigger
            </DropdownItem>
            <DropdownItem onClick={() => onFontSize(fontSize - 1.5)} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
              Smaller
            </DropdownItem>
            <DropdownItem onClick={() => onFontSize(fontDefault)} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
              Reset zoom
            </DropdownItem>
            <DropdownDivider />
            <DropdownItem onClick={onToggleSmoothScroll} keepOpen icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}>
              Smooth scroll
            </DropdownItem>
            <DropdownItem onClick={onToggleWrapDescriptions} keepOpen icon={wrapDescriptions ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}>
              Wrap descriptions
            </DropdownItem>
            <DropdownDivider />
            <TableCopyDropdownItems summary={copySummary} onCopy={onCopyTable} group="Copy" />
          </>
        )}
      />

      <DropdownMenu
        open={moreOpen}
        onOpenChange={onMoreOpenChange}
        width="w-60"
        theme="light"
        align="right"
        trigger={(
          <Button data-presence-anchor="toolbar:glide:more" aria-label="More actions">
            <MoreHorizontal className="w-3.5 h-3.5 shrink-0" /> More
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        )}
      >
        <div data-glide-info-summary className="px-4 py-2.5 text-xs text-[color:var(--ui-text-faint)] space-y-1.5">
          <div className="flex items-center justify-between gap-6">
            <span className="font-medium uppercase tracking-wider text-[10px]">Scenes</span>
            <span className="font-semibold text-[color:var(--ui-text-strong)]">{scenesCount}</span>
          </div>
          <div className="flex items-center justify-between gap-6">
            <span className="font-medium uppercase tracking-wider text-[10px]">Pages</span>
            <span className="font-semibold text-[color:var(--ui-text-strong)]">{pagesLabel}</span>
          </div>
        </div>
        <DropdownDivider />
        <DropdownItem
          group="Scene"
          icon={<Eye className="w-3.5 h-3.5" />}
          disabled={!hasActiveRow}
          onClick={closeAnd(() => { if (activeRow != null) onOpenSheetAt(activeRow); })}
        >
          Open Sheet
        </DropdownItem>
        <DropdownItem
          icon={<ArrowUp className="w-3.5 h-3.5" />}
          disabled={locked || !hasActiveRow}
          onClick={closeAnd(() => { if (activeRow != null) onInsertAt(activeRow); })}
        >
          Insert Above
        </DropdownItem>
        <DropdownItem
          icon={<ArrowDown className="w-3.5 h-3.5" />}
          disabled={locked || !hasActiveRow}
          onClick={closeAnd(() => { if (activeRow != null) onInsertAt(activeRow + 1); })}
        >
          Insert Below
        </DropdownItem>
        <DropdownItem
          icon={<CopyPlus className="w-3.5 h-3.5" />}
          disabled={locked || !hasActiveRow}
          onClick={closeAnd(() => { if (activeRow != null) onDuplicateAt(activeRow); })}
        >
          Duplicate Scene
        </DropdownItem>
        <DropdownItem
          variant="danger"
          icon={<Trash2 className="w-3.5 h-3.5" />}
          disabled={locked || selectedRowCount === 0}
          onClick={closeAnd(onDeleteSelection)}
        >
          {selectedRowCount > 1 ? `Delete ${selectedRowCount} Selected Scenes` : 'Delete Scene'}
        </DropdownItem>
        <DropdownDivider />
        <DropdownItem group="Table" icon={<ArrowUpDown className="w-3.5 h-3.5" />} disabled={locked} onClick={closeAnd(onSortByNumber)}>
          Sort by #
        </DropdownItem>
        <DropdownItem icon={<RotateCcw className="w-3.5 h-3.5" />} disabled={locked} onClick={closeAnd(onCleanEmpty)}>
          Clean Empty
        </DropdownItem>
        <DropdownDivider />
        <DropdownItem group="CSV" icon={<FileUp className="w-3.5 h-3.5" />} disabled={locked} onClick={closeAnd(onImportCSV)}>
          Import CSV
        </DropdownItem>
        <DropdownItem icon={<Download className="w-3.5 h-3.5" />} onClick={closeAnd(onExportCSV)}>
          Export Breakdown to CSV
        </DropdownItem>
      </DropdownMenu>

      <ToolbarDivider />
      <ScriptPaneToggle open={scriptPaneOpen} onToggle={onToggleScriptPane} />
    </div>
  );

  if (headerTarget) {
    // The header target is a PageToolbar slot rendered by the parent portal.
    return <>{headerTarget && <PortalSlot target={headerTarget}>{headerContent}</PortalSlot>}</>;
  }
  return (
    <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0">
      {headerContent}
    </div>
  );
}

// Tiny local portal helper so the toolbar file stays independent of the
// parent's portal target handling.
function PortalSlot({ target, children }: { target: HTMLElement; children: React.ReactNode }) {
  return createPortal(children, target);
}

/** Unmistakable active-filter banner: term, visible/total count, hidden-column
 *  note and an explicit Clear filter action. */
export function BreakdownGlideFilterBanner({
  cue,
  onClear,
}: {
  cue: BreakdownFilterCue;
  onClear: () => void;
}) {
  if (!cue.active) return null;
  return (
    <div
      data-glide-filter-banner
      role="status"
      aria-live="polite"
      className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[color:var(--ui-item-active-bg)] text-xs text-[color:var(--ui-text-strong)] shrink-0"
    >
      <span data-glide-filter-banner-text className="truncate">
        {cue.banner}
        {cue.hiddenColumns > 0 ? ` · ${cue.hiddenColumns} hidden column${cue.hiddenColumns === 1 ? '' : 's'}` : ''}
      </span>
      <Button variant="subtle" size="minimal" onClick={onClear} data-glide-filter-clear>
        {cue.clearLabel}
      </Button>
    </div>
  );
}

/** Bottom status strip: filter state / row count / hidden columns on the left,
 *  row-marker vs Scene # legend on the right (always visible + accessible). */
export function BreakdownGlideStatusBar({ cue }: { cue: BreakdownFilterCue }) {
  return (
    <div
      data-glide-status-bar
      className="flex items-center justify-between gap-3 px-3 py-1 border-t border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] text-[10px] text-[color:var(--ui-text-faint)] shrink-0 select-none"
    >
      <span data-glide-filter-state className="truncate tabular-nums">{cue.status}</span>
      <span data-glide-row-marker-legend className="truncate whitespace-nowrap" title={BREAKDOWN_ROW_MARKER_LEGEND}>
        {BREAKDOWN_ROW_MARKER_LEGEND}
      </span>
    </div>
  );
}

/** Convenience export so callers can derive the cue without re-importing. */
export { describeBreakdownFilter };
