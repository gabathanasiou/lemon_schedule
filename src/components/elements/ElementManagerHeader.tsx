import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown, Check, CheckSquare, ChevronDown, Hash, Link2, Monitor, MoreHorizontal,
  RotateCcw, Square, ZoomIn, ZoomOut,
} from 'lucide-react';
import { GlideViewMenu, type GlideColumnPreset, type GlideColumnViewModel } from '@gabriel/ui-kit';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownSubmenu from '../DropdownSubmenu';
import DropdownDivider from '../DropdownDivider';
import Button from '../Button';
import { TableCopyMenuButton } from '../TableCopyMenu';
import type { ElementSortMode } from '../../lib/elementManagerData';
import type { TableCopyScope, TableCopyInput } from '../../lib/tableCopy';
import { copyTableToClipboard, summarizeTableCopy } from '../../lib/tableCopy';
import type { GlideColumnDef, GlideRow } from '../../lib/glideShell';
import { resolveColumnPresetLayout } from '../../lib/glideColumnView';
import {
  activeElementGlideNamedView,
  buildElementGlideCopyColumns,
  elementGlideNamedPresetId,
  type ElementGlideNamedView,
} from '../../lib/elementGlideConfig';
import { SS_FONT_SIZE_DEFAULT } from '../../lib/persist';
import { IS_COARSE } from '../../lib/device';
import { useElementColumnViewTarget } from './useElementColumnViewTarget';

export interface ElementGlideChrome {
  columnView: GlideColumnViewModel;
  fontSize: number;
  setFontSize: (n: number) => void;
  smoothScroll: boolean;
  setSmoothScroll: (v: boolean) => void;
  presenceScope: string;
  namedViews: readonly ElementGlideNamedView[];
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
 * Sort ▾ · Copy ▾ · View ▾ · More ▾. More holds Links and Auto-ID; there is no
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
  const { columnView, fontSize, setFontSize, smoothScroll, setSmoothScroll, presenceScope, namedViews, columnDefs } = glideChrome;
  const { applyTarget } = useElementColumnViewTarget(columnView);

  // Named views are host built-ins listed inside the shared View → Column
  // views submenu (and the Columns page). Applying one steps
  // the shared 402 layout actions; personal presets are never touched.
  const namedEntries = useMemo(() => namedViews.map(view => {
    const id = elementGlideNamedPresetId(view.id);
    const preset: GlideColumnPreset = {
      id,
      name: view.name,
      builtin: true,
      layout: resolveColumnPresetLayout({ id, name: view.name, keys: view.keys }, columnView.specs),
    };
    return { id, view, preset };
  }), [namedViews, columnView.specs]);

  const activeNamed = activeElementGlideNamedView(columnView.resolved.visibleKeys, namedViews);
  const activeNamedPresetId = activeNamed ? elementGlideNamedPresetId(activeNamed.id) : null;

  const viewModel = useMemo<GlideColumnViewModel>(() => ({
    ...columnView,
    presets: [...namedEntries.map(entry => entry.preset), ...columnView.presets],
    // An explicit shared-store preset wins ties; otherwise the exact named
    // view layout reads active.
    activePresetId: columnView.activePresetId ?? activeNamedPresetId,
    applyPreset: (id) => {
      const named = namedEntries.find(entry => entry.id === id);
      if (named) {
        applyTarget(named.view.keys);
        return;
      }
      columnView.applyPreset(id);
    },
    renamePreset: (id, name) => {
      if (namedEntries.some(entry => entry.id === id)) return;
      columnView.renamePreset(id, name);
    },
    deletePreset: (id) => {
      if (namedEntries.some(entry => entry.id === id)) return;
      columnView.deletePreset(id);
    },
    savePreset: (name) => {
      const wanted = name.trim().toLowerCase();
      if (namedEntries.some(entry => entry.view.name.trim().toLowerCase() === wanted)) return;
      columnView.savePreset(name);
    },
  }), [columnView, namedEntries, activeNamedPresetId, applyTarget]);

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

  return (
    <div className="flex items-center justify-end gap-1">
      <DropdownMenu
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
        <DropdownItem onClick={() => { setShowSortMenu(false); onSort('id'); }} icon={sortMode === 'id' ? <Check className="w-3.5 h-3.5" /> : undefined}>
          By Board ID
        </DropdownItem>
        <DropdownItem onClick={() => { setShowSortMenu(false); onSort('name'); }} icon={sortMode === 'name' ? <Check className="w-3.5 h-3.5" /> : undefined}>
          By Name
        </DropdownItem>
        <DropdownItem onClick={() => { setShowSortMenu(false); onSort('occurrences'); }} icon={sortMode === 'occurrences' ? <Check className="w-3.5 h-3.5" /> : undefined}>
          By Occurrences
        </DropdownItem>
      </DropdownMenu>

      <TableCopyMenuButton summary={copy.summary} onCopy={copy.onCopy} />

      <GlideViewMenu
        model={viewModel}
        align="right"
        theme="light"
        presenceAnchor={`toolbar:${presenceScope}:view`}
        testId="element-view-menu"
        extraItems={(
          <DropdownSubmenu
            id="element-display"
            label="Display"
            icon={<Monitor className="w-3.5 h-3.5 shrink-0" />}
            width="w-48"
          >
            <DropdownItem onClick={() => setFontSize(fontSize + 1.5)} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
              Bigger
            </DropdownItem>
            <DropdownItem onClick={() => setFontSize(fontSize - 1.5)} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
              Smaller
            </DropdownItem>
            <DropdownItem onClick={() => setFontSize(IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT)} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
              Reset zoom
            </DropdownItem>
            <DropdownDivider />
            <DropdownItem
              onClick={() => setSmoothScroll(!smoothScroll)}
              keepOpen
              icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
            >
              Smooth scroll
            </DropdownItem>
          </DropdownSubmenu>
        )}
      />

      <DropdownMenu
        open={showMoreMenu}
        onOpenChange={setShowMoreMenu}
        width="w-48"
        theme="light"
        align="right"
        trigger={(
          <Button title="More actions" data-presence-anchor="toolbar:elements:more">
            <MoreHorizontal className="w-3.5 h-3.5 shrink-0" /> More
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        )}
      >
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
