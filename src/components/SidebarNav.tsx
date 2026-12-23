import React, { useMemo, useState } from 'react';
import { Plus, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { inputCls, SearchMenu, ThemeScope, useKitTheme } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { MT_TITLE, MT_ROW, useManagerTableSizes } from '../lib/managerTable';
import { usePaneResize } from '../lib/usePaneResize';
import type { ManagerSearchHit } from '../lib/managerSearch';

export interface SidebarNavRow {
  key: string;
  label: string;
  count?: number;
  icon?: React.ElementType;
  dimmed?: boolean;
  italic?: boolean;
  /** Optional section header shown above the row (e.g. crew department). */
  group?: string;
}

interface SidebarNavProps {
  /** Fixed navigation inside a dialog inherits its theme and title. */
  modal?: boolean;
  title: string;
  rows: SidebarNavRow[];
  activeKey: string;
  onSelect: (key: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  addDisabled?: boolean;
  renderRowActions?: (row: SidebarNavRow, active: boolean) => React.ReactNode;
  /** Drag-resizable width (right edge). Off by default so manager sidebars are
   *  unchanged; the Script view turns it on with a wider default. */
  resizable?: boolean;
  /** Controlled width (px) — ignored unless `resizable`. */
  width?: number;
  /** Uncontrolled starting width (px). Defaults to the manager sidebar width. */
  defaultWidth?: number;
  onWidthChange?: (w: number) => void;
  /** Let long labels wrap instead of truncating (the Script scene list). */
  wrapRows?: boolean;
  /** Roadmap 172 — records for the kit SearchMenu (deep manager search). */
  searchItems?: SearchMenuItem[];
  onSearchSelect?: (hit: ManagerSearchHit, query: string) => void;
  /** Category registry for the search panel. Defaults to one category per
   *  sidebar row (the managers). Pass `[]` for record search with no browse
   *  categories — the Script scene list, where every row is a record. */
  searchGroups?: SearchMenuGroup[];
  /** Open the search panel on focus (the default) or only once a query is
   *  typed. Record-only lists use `false` (an empty browse panel is noise). */
  searchOpenOnFocus?: boolean;
  /** Fill the parent container (e.g. the narrow manager drawer) instead of
   *  using the default sidebar width / 70% max-width clamp. */
  fluid?: boolean;
  /** Optional close handler for a hosted drawer (replaces collapse-to-rail). */
  onClose?: () => void;
  /** Render row actions as sibling buttons positioned beside the main row
   *  button (avoids nested interactive elements / polluted accessible names). */
  rowActionsAsSiblings?: boolean;
}

const SIDEBAR_MIN_W = 200;
const SIDEBAR_MAX_W = 560;

/** Light-theme master-detail sidebar: title, selectable rows with counts, a
 *  category search box (the kit `inputCls` recipe), a collapse-to-rail toggle
 *  and an add button. Coarse-pointer devices scale the rows/icons via the
 *  shared `useManagerTableSizes` — tracking the kit coarseScale knob like the
 *  Glide reference.
 *
 *  With `searchItems` the box is the kit `SearchMenu` (inline mode): type to
 *  search records, or browse categories with expandable tree rows. */
export default function SidebarNav({ title, rows, activeKey, onSelect, onAdd, addLabel, addDisabled, renderRowActions, modal = false, resizable = !modal, width, defaultWidth, onWidthChange, wrapRows = false, searchItems, onSearchSelect, searchGroups: searchGroupsProp, searchOpenOnFocus, fluid = false, onClose, rowActionsAsSiblings = false }: SidebarNavProps) {
  const ambient = useKitTheme();
  const mode = modal ? ambient?.mode ?? 'dark' : 'light';
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const sizes = useManagerTableSizes();
  const rowPadX = Number(String(sizes.row.padding).split(/\s+/)[1]?.replace('px', '')) || 8;
  // Two p-0.5 icon action buttons + their 2px gap.
  const actionLaneW = sizes.iconSm * 2 + 10;
  const [innerWidth, setInnerWidth] = useState(defaultWidth ?? sizes.sidebarW);
  const w = width ?? innerWidth;

  const onResizeDown = usePaneResize({
    width: w,
    min: SIDEBAR_MIN_W,
    max: SIDEBAR_MAX_W,
    edge: 'right',
    onChange: nw => { setInnerWidth(nw); onWidthChange?.(nw); },
  });
  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  // Deep search lives in the menu; the sidebar list stays the full list.
  const filtered = searchItems ? rows : (searching ? rows.filter(r => r.label.toLowerCase().includes(q)) : rows);

  const rowGroups = useMemo(() => rows.map(row => {
    const Icon = row.icon;
    return {
      key: row.key,
      label: row.label,
      count: row.count,
      icon: Icon ? <Icon className="w-3.5 h-3.5" /> : undefined,
    };
  }), [rows]);
  const searchGroups = searchGroupsProp ?? rowGroups;

  const handleSearchSelect = (item: SearchMenuItem) => {
    const parts = item.id.split('::');
    const rowKey = parts.length > 1 ? parts[1] : item.id;
    const categoryKey = item.group || (parts.length > 1 ? parts[0] : '');
    const group = searchGroups.find(g => g.key === categoryKey);
    onSearchSelect?.({
      categoryKey,
      categoryLabel: group?.label || '',
      rowKey,
      label: item.label,
    }, searchQuery);
    setSearchQuery('');
  };

  const handleSearchGroup = (group: { key: string }) => {
    onSelect(group.key);
    setSearchQuery('');
  };

  if (!modal && collapsed) {
    return (
      <ThemeScope mode="light" surface="neutral" style={{ width: sizes.railW }} className="shrink-0 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] flex flex-col items-center pt-3 island-inset-l">
        <button
          onClick={() => setCollapsed(false)}
          className="text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text)] transition-colors"
          title="Expand sidebar"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      </ThemeScope>
    );
  }

  return (
    <ThemeScope
      mode={mode}
      surface="neutral"
      className={`relative flex min-w-0 ${fluid ? 'flex-1' : 'shrink-0'} ${modal ? 'w-full h-2/5 @xl:h-full @xl:w-60' : ''}`}
      style={modal ? undefined : { width: fluid ? '100%' : (resizable ? w : sizes.sidebarW), maxWidth: fluid ? 'none' : '70%' }}
    >
      <aside aria-label={title} className={`min-w-0 flex-1 bg-[var(--ui-card-bg)] border-[color:var(--ui-border)] overflow-y-auto ${modal ? 'border-b @xl:border-b-0 @xl:border-r' : 'border-r island-inset-l'}`}>
      <div className="sticky top-0 z-10 bg-[var(--ui-card-bg)] px-3 pt-3 pb-1.5">
        {!modal && <div className="flex items-center justify-between gap-2">
          <span style={{ fontSize: sizes.title.fontSize }} className={MT_TITLE}>{title}</span>
          <button
            onClick={() => { if (onClose) onClose(); else setCollapsed(true); }}
            className="text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text)] transition-colors"
            title={onClose ? 'Close sidebar' : 'Collapse sidebar'}
            aria-label={onClose ? 'Close sidebar' : 'Collapse sidebar'}
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        </div>}
        <div className={modal ? 'mb-1' : 'mt-2 mb-1'}>
          {searchItems ? (
            <SearchMenu
              mode="inline"
              theme={mode}
              items={searchItems}
              groups={searchGroups}
              query={searchQuery}
              onQueryChange={setSearchQuery}
              onSelect={handleSearchSelect}
              onSelectGroup={handleSearchGroup}
              onClose={() => setSearchQuery('')}
              expandableGroups
              groupExpandMode="single"
              openOnFocus={searchOpenOnFocus}
              placeholder={`Search ${title.toLowerCase()} and records…`}
              panelWidth={Math.min(380, Math.max(288, (fluid ? 320 : w) - 24))}
            />
          ) : (
            <div className="relative">
              <Search className="w-3 h-3 text-[color:var(--ui-text-faint)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={`Search ${title.toLowerCase()}…`}
                className={`${inputCls('sm')} w-full pl-6 pr-6`}
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  onMouseDown={e => e.preventDefault()}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text)]"
                  title="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className={modal ? 'px-3 pb-3' : 'px-3 pb-20'}>
        <div className="space-y-0.5">
          {filtered.map((row, i) => {
            const isActive = row.key === activeKey;
            const Icon = row.icon;
            const actions = renderRowActions?.(row, isActive);
            const showHeader = row.group && (!searching || !!searchItems) && row.group !== (i > 0 ? filtered[i - 1].group : undefined);
            const actionsAsSiblings = rowActionsAsSiblings && !!actions;
            const rowButton = (
              <button
                data-sidebar-row={row.key}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => onSelect(row.key)}
                style={actionsAsSiblings ? { ...sizes.row, paddingRight: `${actionLaneW + rowPadX + 4}px` } : sizes.row}
                className={`${MT_ROW} ${
                  row.dimmed
                    ? 'text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] font-medium opacity-60'
                    : isActive
                    ? modal ? 'bg-[var(--ui-input-bg)] text-[color:var(--ui-text-strong)] ring-1 ring-inset ring-[var(--ui-border-strong)] font-semibold' : 'bg-[var(--ui-text-strong)] text-[var(--ui-panel-bg)] font-semibold'
                    : 'text-[color:var(--ui-text)] hover:bg-[var(--ui-row-hover-bg)] hover:text-[color:var(--ui-text-strong)] font-medium'
                }`}
              >
                {Icon && <Icon style={{ width: sizes.iconSm, height: sizes.iconSm }} className={`shrink-0 ${isActive ? (modal ? 'text-current' : 'text-[var(--ui-panel-bg)]') : row.dimmed ? 'text-[var(--ui-text-disabled)]' : 'text-[var(--ui-text-faint)]'}`} />}
                <span className={`${wrapRows ? 'whitespace-normal break-words' : 'truncate'} flex-1 ${row.italic ? 'italic' : ''}`}>{row.label}</span>
                {actions && !actionsAsSiblings && (
                  <span
                    className={`flex items-center gap-0.5 shrink-0 ${row.dimmed ? '' : 'hover-reveal'}`}
                    onClick={e => e.stopPropagation()}
                  >
                    {actions}
                  </span>
                )}
                {row.count !== undefined && (
                  <span style={{ fontSize: sizes.title.fontSize }} className={`tabular-nums shrink-0 ${isActive ? 'text-[var(--ui-text-faint)]' : row.dimmed ? 'text-[var(--ui-text-disabled)]' : 'text-[var(--ui-text-faint)]'}`}>
                    {row.count}
                  </span>
                )}
              </button>
            );
            return (
              <div key={row.key} className="group">
                {showHeader && (
                  <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">
                    {row.group}
                  </div>
                )}
                {actionsAsSiblings ? (
                  <div className="relative">
                    {rowButton}
                    <span
                      data-sidebar-row-actions={row.key}
                      className={`absolute top-1/2 -translate-y-1/2 flex items-center gap-0.5 shrink-0 ${row.dimmed ? '' : 'hover-reveal'}`}
                      style={{ right: rowPadX }}
                      onClick={e => e.stopPropagation()}
                    >
                      {actions}
                    </span>
                  </div>
                ) : rowButton}
              </div>
            );
          })}
        </div>
        {searching && !searchItems && filtered.length === 0 && (
          <div className="px-1 py-2 text-[10px] text-[color:var(--ui-text-faint)] italic">No {title.toLowerCase()} match “{query}”.</div>
        )}
        {onAdd && (
          <button
            onClick={onAdd}
            disabled={addDisabled}
            style={sizes.row}
            className={`${MT_ROW} mt-1 text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-row-hover-bg)] hover:text-[color:var(--ui-text)] font-medium disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <Plus style={{ width: sizes.iconSm, height: sizes.iconSm }} className="shrink-0" />
            <span>{addLabel || 'Add'}</span>
          </button>
        )}
      </div>
      </aside>
      {resizable && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${title.toLowerCase()} pane`}
          onPointerDown={onResizeDown}
          className="absolute inset-y-0 right-0 z-10 w-1.5 translate-x-1/2 cursor-col-resize touch-none hover:bg-blue-400/40"
        />
      )}
    </ThemeScope>
  );
}
