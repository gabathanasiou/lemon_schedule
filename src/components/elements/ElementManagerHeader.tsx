import React, { useState } from 'react';
import { Link2, ArrowUpDown, ChevronDown, Check, ZoomIn, ZoomOut, RotateCcw, CheckSquare, Square } from 'lucide-react';
import { GlideViewMenu, Seg } from '@gabriel/ui-kit';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import Button from '../Button';
import { TableCopyDropdownItems, TableCopyMenuButton } from '../TableCopyMenu';
import type { ElementSortMode } from '../../lib/elementManagerData';
import type { ElementManagerView } from '../../lib/elementManagerView';
import type { GlideShellToolbarContext } from '../../lib/glideShell';
import type { TableCopyScope, TableCopySummary } from '../../lib/tableCopy';
import { SS_FONT_SIZE_DEFAULT } from '../../lib/persist';
import { IS_COARSE } from '../../lib/device';

/** Glide View menu for the Element Manager (402 column manager + presets,
 *  zoom, smooth scroll and whole-table copy). */
export function ElementGlideViewMenu({ ctx, presenceScope }: { ctx: GlideShellToolbarContext; presenceScope: string }) {
  const { columnView, copySummary, handleCopyTable, fontSize, setFontSize, smoothScroll, setSmoothScroll } = ctx;
  return (
    <GlideViewMenu
      model={columnView}
      reveal
      align="right"
      theme="light"
      presenceAnchor={`toolbar:${presenceScope}:view`}
      extraItems={(
        <>
          <DropdownItem onClick={() => setFontSize(fontSize + 1.5)} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
            Bigger
          </DropdownItem>
          <DropdownItem onClick={() => setFontSize(fontSize - 1.5)} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
            Smaller
          </DropdownItem>
          <DropdownItem onClick={() => setFontSize(IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT)} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
            Reset
          </DropdownItem>
          <DropdownDivider />
          <DropdownItem onClick={() => setSmoothScroll(!smoothScroll)} keepOpen icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}>
            Smooth scroll
          </DropdownItem>
          <DropdownDivider />
          <TableCopyDropdownItems summary={copySummary} onCopy={handleCopyTable} group="Copy" />
        </>
      )}
    />
  );
}

export interface ElementManagerHeaderProps {
  view: ElementManagerView;
  onViewChange: (view: ElementManagerView) => void;
  locked: boolean;
  linksDisabled: boolean;
  onOpenLinks: () => void;
  sortMode: ElementSortMode;
  onSort: (mode: ElementSortMode) => void;
  copySummary: TableCopySummary;
  onCopyTable: (scope: TableCopyScope) => void;
  isCast: boolean;
  /** Classic view only: the per-user Details toggle. */
  showDetailsButton: boolean;
  castDetailsOpen: boolean;
  onToggleCastDetails: () => void;
  onAutoId: () => void;
  viewMenu?: React.ReactNode;
}

/**
 * Shared Element Manager toolbar controls (roadmap 330): Links, Sort, Copy
 * table, classic Details, Auto-ID, the Glide View menu and the Classic/Glide
 * view switcher. Rendered in the page header portal or inline (pop-outs /
 * Glide shell fallback) — identical in both views.
 */
export default function ElementManagerHeader({
  view,
  onViewChange,
  locked,
  linksDisabled,
  onOpenLinks,
  sortMode,
  onSort,
  copySummary,
  onCopyTable,
  isCast,
  showDetailsButton,
  castDetailsOpen,
  onToggleCastDetails,
  onAutoId,
  viewMenu,
}: ElementManagerHeaderProps) {
  const [showSortMenu, setShowSortMenu] = useState(false);
  return (
    <>
      <Button onClick={onOpenLinks} disabled={linksDisabled} title="Link elements so adding the anchor adds its linked elements too" data-presence-anchor="toolbar:elements:links">
        <Link2 className="w-3 h-3" />
        Links
      </Button>
      <DropdownMenu open={showSortMenu} onOpenChange={setShowSortMenu} width="w-40" theme="light"
        trigger={
          <Button data-presence-anchor="toolbar:elements:sort">
            <ArrowUpDown className="w-3.5 h-3.5 shrink-0" /> Sort
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        }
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
      <TableCopyMenuButton summary={copySummary} onCopy={onCopyTable} />
      {isCast && showDetailsButton && (
        <Button
          onClick={onToggleCastDetails}
          title="Show performer and booking details for every cast member"
          data-presence-anchor="toolbar:elements:cast-details"
        >
          {castDetailsOpen ? 'Hide details' : 'Details'}
        </Button>
      )}
      <Button onClick={onAutoId} disabled={locked}>Auto-ID</Button>
      {viewMenu}
      <Seg
        variant="track"
        dense
        value={view}
        ariaLabel="Element table view"
        options={[
          { v: 'classic', l: 'Classic', title: 'Classic table view', dataProps: { 'data-presence-anchor': 'toolbar:elements:view-classic' } },
          { v: 'glide', l: 'Glide', title: 'Glide table view', dataProps: { 'data-presence-anchor': 'toolbar:elements:view-glide' } },
        ]}
        onChange={v => onViewChange(v as ElementManagerView)}
      />
    </>
  );
}
