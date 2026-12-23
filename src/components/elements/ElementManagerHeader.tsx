import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Check, ChevronDown, Copy, Hash, Link2 } from 'lucide-react';
import { GlideColumnManagerDialog, type GlideColumnViewModel } from '@gabriel/ui-kit';
import { ManagerViewMenu, ManagerViewOverflowSubmenu } from '../managers/ManagerViewMenu';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownSubmenu from '../DropdownSubmenu';
import DropdownDivider from '../DropdownDivider';
import Button from '../Button';
import ToolbarMoreButton from '../ToolbarMoreButton';
import { TableCopyDropdownItems, TableCopyMenuButton } from '../TableCopyMenu';
import { useManagerOverflow } from '../../lib/useToolbarOverflow';
import type { ElementSortMode } from '../../lib/elementManagerData';
import type { TableCopyScope, TableCopyInput } from '../../lib/tableCopy';
import { copyTableToClipboard, summarizeTableCopy } from '../../lib/tableCopy';
import type { GlideColumnDef, GlideRow } from '../../lib/glideShell';
import { buildElementGlideCopyColumns } from '../../lib/elementGlideConfig';

export interface ElementGlideChrome {
  columnView: GlideColumnViewModel;
  fontSize: number;
  setFontSize: (n: number) => void;
  smoothScroll: boolean;
  setSmoothScroll: (v: boolean) => void;
  presenceScope: string;
  columnDefs: readonly GlideColumnDef[];
  /** Current filtered rows + all rows, for the lock-free copy projection. */
  copyRows: readonly GlideRow[];
  copyAllRows: readonly GlideRow[];
}

export interface ElementManagerHeaderProps {
  locked: boolean;
  linksDisabled: boolean;
  onOpenLinks: () => void;
  sortMode: ElementSortMode;
  onSort: (mode: ElementSortMode) => void;
  onAutoId: () => void;
  glideChrome: ElementGlideChrome;
}

/**
 * Element Manager toolbar (Glide only, roadmap 434): right-aligned
 * Sort ▾ · Copy ▾ · View ▾ · ⋯. More holds Links and Auto-ID; there is no
 * top Add, no Details button and no Classic/Glide switch (trailing add row
 * stays in the grid; Booking details / Day counts / Summary live in the shared
 * View → Column views submenu, and Copy is never repeated inside View).
 */
export default function ElementManagerHeader({
  locked,
  linksDisabled,
  onOpenLinks,
  sortMode,
  onSort,
  onAutoId,
  glideChrome,
}: ElementManagerHeaderProps) {
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const { ref, folded } = useManagerOverflow();
  const [columnsOpen, setColumnsOpen] = useState(false);
  const { columnView, columnDefs } = glideChrome;
  const viewChrome = { ...glideChrome, model: columnView };

  // Whole-table copy skips the actions lane and the Board ID lock column; view
  // copy follows the visible column order, all-data copy every data column.
  const copy = useMemo(() => {
    const { view, all } = buildElementGlideCopyColumns(
      columnDefs,
      columnView.resolved.visibleKeys,
      columnView.resolved.ordered.map(entry => entry.spec.key),
    );
    const input: TableCopyInput<GlideRow> = {
      rows: glideChrome.copyRows,
      viewColumns: view,
      allColumns: all,
      getValue: (row, key) => row?.[key] ?? '',
      filtered: glideChrome.copyRows.length !== glideChrome.copyAllRows.length,
      totalRowCount: glideChrome.copyAllRows.length,
    };
    const summary = summarizeTableCopy(input);
    return {
      summary,
      onCopy: (scope: TableCopyScope) => { void copyTableToClipboard(input, scope); },
    };
  }, [columnDefs, columnView.resolved.visibleKeys, columnView.resolved.ordered, glideChrome.copyRows, glideChrome.copyAllRows]);

  const sortChoices = (['id', 'name', 'occurrences'] as const).map(mode => (
    <DropdownItem key={mode} onClick={() => { setShowSortMenu(false); setShowMoreMenu(false); onSort(mode); }}
      icon={sortMode === mode ? <Check className="size-3.5" /> : undefined}>
      {mode === 'id' ? 'By Board ID' : mode === 'name' ? 'By Name' : 'By Occurrences'}
    </DropdownItem>
  ));
  return (
    <div ref={ref} className="flex items-center justify-end gap-1">
      {!folded.has('sort') && <div className="contents" data-fold="sort"><DropdownMenu
        open={showSortMenu}
        onOpenChange={setShowSortMenu}
        width="w-44"
        theme="light"
        align="right"
        trigger={(
          <Button title="Sort elements" data-presence-anchor="toolbar:elements:sort">
            <ArrowUpDown className="w-3.5 h-3.5 shrink-0" /> Sort
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        )}
      >
        {sortChoices}
      </DropdownMenu></div>}

      {!folded.has('copy') && <div className="contents" data-fold="copy"><TableCopyMenuButton summary={copy.summary} onCopy={copy.onCopy} /></div>}

      {!folded.has('view') && <div className="contents" data-fold="view"><ManagerViewMenu chrome={viewChrome} testId="element-view-menu" label="View columns" /></div>}
      <GlideColumnManagerDialog open={columnsOpen} onClose={() => setColumnsOpen(false)} model={columnView} theme="light" />

      <DropdownMenu
        open={showMoreMenu}
        onOpenChange={setShowMoreMenu}
        width="w-48"
        theme="light"
        align="right"
        trigger={(
          <ToolbarMoreButton title="More actions" data-presence-anchor="toolbar:elements:more" />
        )}
      >
        {folded.size > 0 && <>
          {folded.has('sort') && <DropdownSubmenu id="element-sort" label="Sort" icon={<ArrowUpDown className="size-3.5" />} width="w-44">
            {sortChoices}
          </DropdownSubmenu>}
          {folded.has('copy') && <DropdownSubmenu id="element-copy" label="Copy" icon={<Copy className="size-3.5" />} width="w-72">
            <TableCopyDropdownItems summary={copy.summary} onCopy={scope => { setShowMoreMenu(false); copy.onCopy(scope); }} />
          </DropdownSubmenu>}
          {folded.has('view') && <ManagerViewOverflowSubmenu id="element-view" chrome={viewChrome}
            onManageColumns={() => setColumnsOpen(true)} onClose={() => setShowMoreMenu(false)} />}
          <DropdownDivider />
        </>}
        <DropdownItem
          onClick={() => { setShowMoreMenu(false); onOpenLinks(); }}
          disabled={linksDisabled}
          icon={<Link2 className="w-3.5 h-3.5 shrink-0" />}
        >
          Links
        </DropdownItem>
        <DropdownItem
          onClick={() => { setShowMoreMenu(false); onAutoId(); }}
          disabled={locked}
          icon={<Hash className="w-3.5 h-3.5 shrink-0" />}
        >
          Auto-ID
        </DropdownItem>
      </DropdownMenu>
    </div>
  );
}
