import React, { useState } from 'react';
import {
  ArrowUpDown, Check, ChevronDown, Copy, Download, FileUp, Link2,
  PanelLeft, Plus,
} from 'lucide-react';
import { GlideColumnManagerDialog } from '@gabriel/ui-kit';
import Button from '../Button';
import ToolbarMoreButton from '../ToolbarMoreButton';
import { useManagerOverflow } from '../../lib/useToolbarOverflow';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import DropdownSubmenu from '../DropdownSubmenu';
import ToolbarDivider from '../ToolbarDivider';
import { TableCopyDropdownItems } from '../TableCopyMenu';
import type { TableCopyScope, TableCopySummary } from '../../lib/tableCopy';
import type { ProjectAccent } from '../../lib/projectTheme';
import type { GlideColumnDef } from '../../lib/glideShell';
import type { ManagerGlideSort } from '../../lib/managerWorkspace';
import { ManagerViewMenu, ManagerViewOverflowSubmenu, useManagerClassicViewChrome, type ManagerViewChrome } from './ManagerViewMenu';

export interface ManagerSortOption {
  key: string;
  label: string;
}

export interface ManagerImportExportAction {
  importLabel: string;
  exportLabel: string;
  onImport: () => void;
  onExport: () => void;
  importDisabled?: boolean;
}

export interface ManagerLinksAction {
  label: string;
  onOpen: () => void;
  disabled?: boolean;
}

export interface ManagerAddAction {
  label: string;
  accent: ProjectAccent;
  disabled?: boolean;
  onClick: () => void;
  /** Crew in All roles: let the user pick the role for the new member. */
  pickCategories?: { key: string; label: string }[] | null;
  onPickCategory?: (key: string) => void;
}

const SORT_ARROW: Record<'asc' | 'desc', string> = { asc: '↑', desc: '↓' };

function SortRows({
  options,
  active,
  onPick,
}: {
  options: ManagerSortOption[];
  active: ManagerGlideSort | null;
  onPick: (key: string) => void;
}) {
  return (
    <>
      {options.map(option => {
        const isActive = active?.key === option.key && !!active;
        return (
          <DropdownItem
            key={option.key}
            data-manager-sort-option={option.key}
            onClick={() => onPick(option.key)}
            icon={isActive ? <Check className="w-3.5 h-3.5" /> : undefined}
            trailing={isActive && active ? (
              <span data-manager-sort-option-direction={active.direction} className="text-[10px] tabular-nums text-[color:var(--ui-text-muted)]">
                {SORT_ARROW[active.direction]}
              </span>
            ) : undefined}
          >
            {option.label}
          </DropdownItem>
        );
      })}
    </>
  );
}

/** Sort dropdown — local view state only, never a project sort. */
export function ManagerSortMenu({
  options,
  active,
  onPick,
  disabled,
}: {
  options: ManagerSortOption[];
  active: ManagerGlideSort | null;
  onPick: (key: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const activeLabel = active ? options.find(o => o.key === active.key)?.label : undefined;
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-44"
      theme="light"
      align="right"
      trigger={(
        <Button
          disabled={disabled}
          title={active && activeLabel ? `Sorted by ${activeLabel} ${active.direction === 'asc' ? 'ascending' : 'descending'}` : 'Sort rows'}
        >
          <ArrowUpDown className="w-3.5 h-3.5 shrink-0" /> Sort ▾
          {active && (
            <span aria-hidden="true" data-manager-sort-direction={active.direction} className="text-[10px] leading-none">
              {SORT_ARROW[active.direction]}
            </span>
          )}
        </Button>
      )}
    >
      <SortRows
        options={options}
        active={active}
        onPick={key => { onPick(key); setOpen(false); }}
      />
    </DropdownMenu>
  );
}

/** Copy table menu — current view / all data columns (shared tableCopy). */
function ManagerCopyMenu({
  summary,
  onCopy,
  disabled,
}: {
  summary: TableCopySummary;
  onCopy: (scope: TableCopyScope) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-72"
      theme="light"
      align="right"
      trigger={(
        <Button data-copy-table-trigger disabled={disabled}>
          <Copy className="w-3.5 h-3.5 shrink-0" /> Copy ▾
        </Button>
      )}
    >
      <TableCopyDropdownItems
        summary={summary}
        disabled={disabled}
        onCopy={scope => { setOpen(false); onCopy(scope); }}
      />
    </DropdownMenu>
  );
}

const ADD_ICON = <Plus className="w-3.5 h-3.5 shrink-0" />;

/** Toolbar primary Add. When `pickCategories` is supplied (Crew in All roles)
 *  it opens a role menu so the new member inherits the chosen role; otherwise
 *  it runs the view's normal scoped add. */
export function ManagerAddButton({
  label,
  accent,
  disabled,
  onClick,
  pickCategories,
  onPickCategory,
}: {
  label: string;
  accent: ProjectAccent;
  disabled?: boolean;
  onClick: () => void;
  pickCategories?: { key: string; label: string }[] | null;
  onPickCategory?: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (pickCategories && pickCategories.length > 0 && onPickCategory) {
    return (
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        width="w-52"
        theme="light"
        align="right"
        trigger={(
          <Button variant="primary" cloud={accent} disabled={disabled} aria-label={label} title={label}>
            {ADD_ICON}
            <span className="max-[420px]:hidden">{label}</span>
            <span className="hidden max-[420px]:inline">Add</span>
            <ChevronDown className="w-3 h-3 shrink-0 opacity-70 max-[420px]:hidden" />
          </Button>
        )}
      >
        {pickCategories.map(c => (
          <DropdownItem
            key={c.key}
            onClick={() => { setOpen(false); onPickCategory(c.key); }}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            {c.label}
          </DropdownItem>
        ))}
      </DropdownMenu>
    );
  }
  return (
    <Button variant="primary" cloud={accent} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      {ADD_ICON}
      <span className="max-[420px]:hidden">{label}</span>
      <span className="hidden max-[420px]:inline">Add</span>
    </Button>
  );
}

/** Labelled narrow-screen sidebar toggle (visible text — not an icon-only
 *  mystery button); opens the overlay drawer. */
function SidebarToggle({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  const name = label.toLowerCase();
  const ariaLabel = open ? `Hide ${name}` : `Show ${name}`;
  return (
    <Button onClick={onToggle} title={ariaLabel} aria-label={ariaLabel}>
      <PanelLeft className="w-3.5 h-3.5 shrink-0" /> {label}
    </Button>
  );
}

/** More menu (roadmap 434): domain secondary actions live in Import / Export
 *  and Links on wide toolbars; narrow toolbars fold Sort, Copy and View into
 *  the same overflow menu so Add, the view switch and the sidebar toggle fit
 *  without hidden horizontal scrolling. */
function ManagerMoreMenu({
  idPrefix,
  folded,
  sortOptions,
  sort,
  onSort,
  copySummary,
  onCopy,
  copyDisabled,
  importExport,
  links,
  viewChrome,
  onManageColumns,
}: {
  idPrefix: string;
  folded: ReturnType<typeof useManagerOverflow>['folded'];
  sortOptions: ManagerSortOption[];
  sort: ManagerGlideSort | null;
  onSort: (key: string) => void;
  copySummary: TableCopySummary;
  onCopy: (scope: TableCopyScope) => void;
  copyDisabled?: boolean;
  importExport: ManagerImportExportAction;
  links?: ManagerLinksAction | null;
  viewChrome: ManagerViewChrome;
  onManageColumns: () => void;
}) {
  const [open, setOpen] = useState(false);
  const closeAnd = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-60"
      theme="light"
      align="right"
      trigger={(
        <ToolbarMoreButton title="More manager actions" data-presence-anchor={`toolbar:${viewChrome.presenceScope}:more`} />
      )}
    >
      {folded.size > 0 && (
        <>
          {folded.has('sort') && <DropdownSubmenu id={`${idPrefix}-sort`} label="Sort" icon={<ArrowUpDown className="w-3.5 h-3.5" />} width="w-48">
            <SortRows
              options={sortOptions}
              active={sort}
              onPick={key => { onSort(key); setOpen(false); }}
            />
          </DropdownSubmenu>}
          {folded.has('copy') && <DropdownSubmenu id={`${idPrefix}-copy`} label="Copy" icon={<Copy className="w-3.5 h-3.5" />} width="w-72">
            <TableCopyDropdownItems
              summary={copySummary}
              disabled={copyDisabled}
              onCopy={scope => { setOpen(false); onCopy(scope); }}
            />
          </DropdownSubmenu>}
          {folded.has('view') && <ManagerViewOverflowSubmenu
            id={`${idPrefix}-view`}
            chrome={viewChrome}
            onManageColumns={onManageColumns}
            onClose={() => setOpen(false)}
          />}
          <DropdownDivider />
        </>
      )}
      {links && (
        <DropdownItem
          icon={<Link2 className="w-3.5 h-3.5" />}
          disabled={links.disabled}
          onClick={closeAnd(links.onOpen)}
        >
          {links.label}
        </DropdownItem>
      )}
      <DropdownSubmenu
        id={`${idPrefix}-import-export`}
        label="Import / Export"
        icon={<FileUp className="w-3.5 h-3.5" />}
        width="w-60"
      >
        <DropdownItem
          icon={<FileUp className="w-3.5 h-3.5" />}
          disabled={importExport.importDisabled}
          onClick={closeAnd(importExport.onImport)}
        >
          {importExport.importLabel}
        </DropdownItem>
        <DropdownItem icon={<Download className="w-3.5 h-3.5" />} onClick={closeAnd(importExport.onExport)}>
          {importExport.exportLabel}
        </DropdownItem>
      </DropdownSubmenu>
    </DropdownMenu>
  );
}

export interface ManagerWorkspaceToolbarProps {
  idPrefix: string;
  sortOptions: ManagerSortOption[];
  sort: ManagerGlideSort | null;
  onSort: (key: string) => void;
  copySummary: TableCopySummary;
  onCopy: (scope: TableCopyScope) => void;
  copyDisabled?: boolean;
  importExport: ManagerImportExportAction;
  links?: ManagerLinksAction | null;
  add?: ManagerAddAction | null;
  viewSwitcher?: React.ReactNode;
  narrow: boolean;
  sidebarOpen: boolean;
  sidebarTitle: string;
  onToggleSidebar: () => void;
  viewChrome: ManagerViewChrome;
}

/** Unified Crew/Locations manager toolbar (roadmap 434), identical in Classic
 *  and Glide. Sort, Copy and View move into More when the bar runs out of space. */
export function ManagerUnifiedToolbar({
  idPrefix,
  sortOptions,
  sort,
  onSort,
  copySummary,
  onCopy,
  copyDisabled,
  importExport,
  links,
  add,
  viewSwitcher,
  narrow,
  sidebarOpen,
  sidebarTitle,
  onToggleSidebar,
  viewChrome,
}: ManagerWorkspaceToolbarProps) {
  const [columnsOpen, setColumnsOpen] = useState(false);
  const { ref, folded } = useManagerOverflow(narrow);
  const addNode = add ? (
    <ManagerAddButton
      label={add.label}
      accent={add.accent}
      disabled={add.disabled}
      onClick={add.onClick}
      pickCategories={add.pickCategories}
      onPickCategory={add.onPickCategory}
    />
  ) : null;
  const more = (
    <ManagerMoreMenu
      idPrefix={idPrefix}
      folded={folded}
      sortOptions={sortOptions}
      sort={sort}
      onSort={onSort}
      copySummary={copySummary}
      onCopy={onCopy}
      copyDisabled={copyDisabled}
      importExport={importExport}
      links={links}
      viewChrome={viewChrome}
      onManageColumns={() => setColumnsOpen(true)}
    />
  );
  return (
    <>
      <div ref={ref} className={`flex items-center ${narrow ? 'gap-1' : 'gap-2'}`}>
        {narrow && <SidebarToggle open={sidebarOpen} label={sidebarTitle} onToggle={onToggleSidebar} />}
        {addNode}
        {viewSwitcher && <ToolbarDivider />}
        {viewSwitcher}
        {!folded.has('view') && <>
          <ToolbarDivider />
          {!folded.has('sort') && <div className="contents" data-fold="sort"><ManagerSortMenu options={sortOptions} active={sort} onPick={onSort} /></div>}
          {!folded.has('copy') && <div className="contents" data-fold="copy"><ManagerCopyMenu summary={copySummary} onCopy={onCopy} disabled={copyDisabled} /></div>}
          <div className="contents" data-fold="view"><ManagerViewMenu chrome={viewChrome} /></div>
        </>}
        {more}
      </div>
      <GlideColumnManagerDialog
        open={columnsOpen}
        onClose={() => setColumnsOpen(false)}
        model={viewChrome.model}
        theme="light"
      />
    </>
  );
}

export interface ManagerClassicToolbarProps extends Omit<ManagerWorkspaceToolbarProps, 'viewChrome'> {
  columnDefs: GlideColumnDef[];
  widthStorageKey: string;
  presenceScope: string;
  projectId: string;
}

/** Classic-view mount: builds the same personal column/display chrome from
 *  the shared Glide storage, then renders the unified toolbar. */
export function ManagerClassicToolbar({
  columnDefs,
  widthStorageKey,
  presenceScope,
  projectId,
  ...toolbar
}: ManagerClassicToolbarProps) {
  const viewChrome = useManagerClassicViewChrome({ columnDefs, widthStorageKey, presenceScope, projectId });
  return <ManagerUnifiedToolbar {...toolbar} viewChrome={viewChrome} />;
}
