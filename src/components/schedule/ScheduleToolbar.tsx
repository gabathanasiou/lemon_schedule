import React from 'react';
import ToolbarDivider from '../ToolbarDivider';
import { Pencil, Printer, CircleHelp, Clock, Eye, FileText, Trash2, StickyNote, CalendarPlus, ChevronDown, Check, LayoutTemplate, Monitor, Table, Flag, Sunset, Loader2 } from 'lucide-react';
import { useProject } from '../../store';
import { useDialog } from '../Dialog';
import { RibbonDesign } from '../../types';
import { CellBorders, ViewMode } from '../../lib/persist';
import PageToolbar from '../PageToolbar';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import DropdownSubmenu from '../DropdownSubmenu';
import { ItemManagerDropdown } from '../DropdownMenu';
import SortDropdown, { SortCriterion } from '../SortDropdown';
import { formatDuration, generateUUID } from '../../lib/utils';
import type { ProjectAccent } from '../../lib/projectTheme';
import { BoneyardToggle } from '../BoneyardToggle';
import { revealMenuTrigger } from '../revealMenuTrigger';
import { IS_COARSE } from '../../lib/device';

interface SelectionSummary {
  count: number;
  totalMinutes: number;
}

interface BufferSummary {
  count: number;
}

interface SortState {
  sortBy: string;
  sortDir: 'asc' | 'desc';
  lockedCriteria: string[];
  sortCategories: SortCriterion[];
  intExtSortLabel: string;
  dayNightSortLabel: string;
}

interface ScheduleToolbarProps {
  shootViolations: unknown[];
  onShowViolations: () => void;
  selectionSummary: SelectionSummary | null;
  bufferSummary: BufferSummary | null;
  /** Kit Button accent (`cloud`): false = zinc, true = Drive blue,
   *  'emerald' = shared. From `projectAccentOf(useProjectTheme())` (248). */
  accent: ProjectAccent;
  boneyardCollapsed: boolean;
  onExpandBoneyard: () => void;
  onCollapseBoneyard: () => void;
  // Auto day breaks
  autoDaybreakOpen: boolean;
  setAutoDaybreakOpen: (v: boolean) => void;
  handleAutoDaybreak: (mode: 'duration' | 'pages') => void;
  handleDeleteAllDaybreaks: () => void;
  hasDaybreakDays: boolean;
  // Banners
  bannerMenuOpen: boolean;
  setBannerMenuOpen: (v: boolean) => void;
  setBannerModalOpen: (v: boolean) => void;
  openBannerDeleteModal: (type: 'NOTE' | 'BREAK') => void;
  // Sort
  sortMenuOpen: boolean;
  setSortMenuOpen: (v: boolean) => void;
  sortState: SortState;
  handleToggleLock: (criterion: string) => void;
  handleSort: (criterion: string, direction: 'asc' | 'desc') => void;
  handleCustomSort: (criterion: string) => void;
  // View menu
  ribbonMenuOpen: boolean;
  setRibbonMenuOpen: (v: boolean) => void;
  ribbonDesigns: RibbonDesign[];
  activeRibbonId: string;
  viewMode: ViewMode;
  setViewMode: (v: ViewMode) => void;
  cellBorders: CellBorders;
  setCellBorders: (v: CellBorders) => void;
  // Edit / print / help
  textEditingEnabled: boolean;
  setTextEditingEnabled: (v: boolean | ((p: boolean) => boolean)) => void;
  isEditPending: boolean;
  onToggleEdit: () => void;
  readOnly: boolean;
  onPrint?: () => void;
  onShowHelp: () => void;
  /** Phone-portrait chrome (roadmap 267 PoC): only View + the version picker. */
  phone?: boolean;
}

export default function ScheduleToolbar(props: ScheduleToolbarProps) {
  const { state, dispatch } = useProject();
  const project = state.present;
  const {
    shootViolations, onShowViolations, selectionSummary, bufferSummary, accent,
    boneyardCollapsed, onExpandBoneyard, onCollapseBoneyard,
    autoDaybreakOpen, setAutoDaybreakOpen, handleAutoDaybreak, handleDeleteAllDaybreaks, hasDaybreakDays,
    bannerMenuOpen, setBannerMenuOpen, setBannerModalOpen, openBannerDeleteModal,
    sortMenuOpen, setSortMenuOpen, sortState, handleToggleLock, handleSort, handleCustomSort,
    ribbonMenuOpen, setRibbonMenuOpen, ribbonDesigns, activeRibbonId, viewMode, setViewMode,
    cellBorders, setCellBorders,
    textEditingEnabled, setTextEditingEnabled, readOnly, onPrint, onShowHelp,
    isEditPending, onToggleEdit, phone,
  } = props;

  const [showVersionsMenu, setShowVersionsMenu] = React.useState(false);
  const dialog = useDialog();
  const version = project.versions.find(v => v.id === project.activeVersionId);

  const versionPicker = (
    <ItemManagerDropdown
      open={showVersionsMenu}
      onClose={(open) => setShowVersionsMenu(open)}
      items={project.versions.map(v => ({ id: v.id, name: v.name }))}
      activeId={project.activeVersionId}
      closeOnSelect
      onSelect={(id) => dispatch({ type: 'SET_ACTIVE_VERSION', payload: id })}
      onRename={(id, name) => dispatch({ type: 'RENAME_VERSION', payload: { id, name } })}
      onDuplicate={(id) => {
        const v = project.versions.find(x => x.id === id);
        if (!v) return;
        const name = `${v.name} Copy`;
        const newId = generateUUID();
        dispatch({ type: 'NEW_VERSION', payload: { name, cloneFromId: id, id: newId } });
        return newId;
      }}
      onDelete={async (id) => {
        const ok = await dialog.confirm({ title: 'Delete Version?', message: 'This can be restored from Trash.', danger: true, suppressKey: 'lemon_schedule_dnwa_delete_version' });
        if (ok) dispatch({ type: 'DELETE_VERSION', payload: id });
      }}
      onCreate={() => {
        const name = `V${String(project.versions.length + 1).padStart(2, '0')}`;
        const newId = generateUUID();
        dispatch({ type: 'NEW_VERSION', payload: { name, cloneFromId: null, id: newId } });
        return newId;
      }}
      readOnly={false}
      theme="light"
      label="Version"
      header="SCHEDULE VERSIONS"
      itemLabel="Version"
      trigger={
        <Button theme="light" data-presence-anchor="toolbar:schedule:versions">
          <span className="text-xs font-semibold text-[color:var(--ui-text-muted)]">Schedule:</span>
          <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{version?.name || 'Select Version'}</span>
          <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-muted)]" />
        </Button>
      }
    />
  );

  /* The View menu (ribbon layout / stripboard view / cell borders). Its
     trigger is the shared icon-first face: the eye alone at rest, "View ▾" on
     hover/open (roadmap 324). Phone portrait (roadmap 267 PoC) keeps it as one
     of the two surviving toolbar controls. */
  const viewMenu = (
    <DropdownMenu
      open={ribbonMenuOpen}
      onOpenChange={setRibbonMenuOpen}
      width="w-48"
      theme="light"
      trigger={revealMenuTrigger({
        icon: <Eye className="w-3.5 h-3.5 shrink-0" />,
        label: 'View',
        presenceAnchor: 'toolbar:schedule:view',
      })}
    >
      <DropdownSubmenu id="ribbon-layout" label="Ribbon Layout" icon={<LayoutTemplate className="w-3.5 h-3.5" />} width="w-44">
        {ribbonDesigns.map(d => (
        <DropdownItem
            key={d.id}
            onClick={() => { dispatch({ type: 'SET_ACTIVE_RIBBON', payload: d.id }); setRibbonMenuOpen(false); }}
            icon={activeRibbonId === d.id ? <Check className="w-3.5 h-3.5" /> : undefined}
          >
            {d.name}
          </DropdownItem>
        ))}
      </DropdownSubmenu>
      <DropdownSubmenu id="stripboard-view" label="Stripboard View" icon={<Monitor className="w-3.5 h-3.5" />} width="w-44">
        {(['portrait', 'landscape', 'full'] as const).map(m => (
          <DropdownItem
            key={m}
            onClick={() => { setViewMode(m); setRibbonMenuOpen(false); }}
            icon={viewMode === m ? <Check className="w-3.5 h-3.5" /> : undefined}
          >
            {m === 'portrait' ? 'A4 Portrait' : m === 'landscape' ? 'A4 Landscape' : 'Full Width'}
          </DropdownItem>
        ))}
      </DropdownSubmenu>
      <DropdownDivider />
      <DropdownSubmenu id="cell-borders" label="Cell Borders" icon={<Table className="w-3.5 h-3.5" />} width="w-44">
        {(['none', 'vertical', 'horizontal', 'both'] as CellBorders[]).map(m => (
          <DropdownItem
            key={m}
            onClick={() => { setCellBorders(m); setRibbonMenuOpen(false); }}
            icon={cellBorders === m ? <Check className="w-3.5 h-3.5" /> : undefined}
          >
            {m === 'none' ? 'None' : m === 'vertical' ? 'Vertical' : m === 'horizontal' ? 'Horizontal' : 'Both'}
          </DropdownItem>
        ))}
      </DropdownSubmenu>
    </DropdownMenu>
  );

  const controls = (
    <>
      {shootViolations.length > 0 && (
        <button
          onClick={onShowViolations}
          aria-label={`${shootViolations.length} Violations`}
          data-presence-anchor="toolbar:schedule:violations"
          className="group flex items-center justify-center gap-1 h-7 px-2 rounded-full text-xs font-semibold transition-colors cursor-pointer select-none bg-red-100 text-red-700 hover:bg-red-200"
          title={`View all ${shootViolations.length} Violations`}
        >
          <Flag className="w-3.5 h-3.5 text-red-500" />
          <span className="flex shrink-0 items-center">
            {shootViolations.length}
            {/* Hover/active reveal, same 0fr↔1fr mechanic as the tab face.
                Coarse pointers hold the layout change for 200ms: iOS swallows
                the tap's click if the page reflows during its synthetic
                mousemove (roadmap 337). */}
            <span className={`grid grid-cols-[0fr] transition-[grid-template-columns] duration-150 group-hover:grid-cols-[1fr] group-focus-visible:grid-cols-[1fr] motion-reduce:transition-none ${IS_COARSE ? 'delay-200' : ''}`}>
              <span className="min-w-0 overflow-hidden whitespace-nowrap">&nbsp;Violations</span>
            </span>
          </span>
        </button>
      )}
      <ToolbarDivider />
      {selectionSummary && (
        <span className="bg-amber-100 text-amber-700 text-xs font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          <span>{selectionSummary.count} strip{selectionSummary.count > 1 ? 's' : ''}</span>
          <span className="text-amber-500/60">·</span>
          <span>{formatDuration(selectionSummary.totalMinutes)}</span>
        </span>
      )}
      {bufferSummary && (
        <span className="bg-amber-100 text-amber-700 text-xs font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          {bufferSummary.count} in buffer
        </span>
      )}
      <ToolbarDivider />
      <DropdownMenu
        open={autoDaybreakOpen}
        onOpenChange={setAutoDaybreakOpen}
        width="w-44"
        theme="light"
        trigger={
          <Button variant="primary" cloud={accent} data-presence-anchor="toolbar:schedule:day-breaks">
            <Sunset className="w-3.5 h-3.5 shrink-0" />
             Day Breaks
            <ChevronDown className="w-3 h-3 shrink-0" />
          </Button>
        }
      >
        <DropdownItem onClick={() => { setAutoDaybreakOpen(false); handleAutoDaybreak('duration'); }} icon={<Clock className="w-3.5 h-3.5" />}>Add by Duration</DropdownItem>
        <DropdownItem onClick={() => { setAutoDaybreakOpen(false); handleAutoDaybreak('pages'); }} icon={<FileText className="w-3.5 h-3.5" />}>Add by Pages</DropdownItem>
        <DropdownDivider />
        <DropdownItem onClick={() => { setAutoDaybreakOpen(false); handleDeleteAllDaybreaks(); }} icon={<Trash2 className="w-3.5 h-3.5" />} variant="danger" disabled={!hasDaybreakDays}>Delete All</DropdownItem>
      </DropdownMenu>
      <DropdownMenu
        open={bannerMenuOpen}
        onOpenChange={setBannerMenuOpen}
        width="w-48"
        theme="light"
        trigger={
          <Button
            variant="primary"
            cloud={accent}
            title="Add note/break banners to every day, or delete banners"
            data-presence-anchor="toolbar:schedule:banners"
          >
            <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
            Banners
            <ChevronDown className="w-3 h-3 shrink-0" />
          </Button>        }
      >
        <DropdownItem onClick={() => { setBannerMenuOpen(false); setBannerModalOpen(true); }} icon={<StickyNote className="w-3.5 h-3.5" />} disabled={!hasDaybreakDays}>Add Banners</DropdownItem>
        <DropdownDivider />
        <DropdownItem onClick={() => { setBannerMenuOpen(false); openBannerDeleteModal('NOTE'); }} icon={<Trash2 className="w-3.5 h-3.5" />} variant="danger">Delete Notes</DropdownItem>
        <DropdownItem onClick={() => { setBannerMenuOpen(false); openBannerDeleteModal('BREAK'); }} icon={<Trash2 className="w-3.5 h-3.5" />} variant="danger">Delete Breaks</DropdownItem>
      </DropdownMenu>
      <SortDropdown
        open={sortMenuOpen}
        onOpenChange={setSortMenuOpen}
        sortBy={sortState.sortBy}
        sortDir={sortState.sortDir}
        compact
        presenceKey="toolbar:schedule:sort"
        lockedCriteria={sortState.lockedCriteria}
        onToggleLock={handleToggleLock}
        onSort={handleSort}
        onCustomSort={handleCustomSort}
        categories={sortState.sortCategories}
        intExtLabel={sortState.intExtSortLabel}
        dayNightLabel={sortState.dayNightSortLabel}
      />
      <ToolbarDivider />
      {/* Edit mode: primary with the icon at rest, the label revealed on
          hover; while editing the label stays open and the fill turns the
          edit-mode blue (never the neutral pressed tint). */}
      <Button
        variant="primary"
        cloud={accent}
        icon={isEditPending
          ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          : textEditingEnabled
            ? <Check className="w-3.5 h-3.5 shrink-0" />
            : <Pencil className="w-3.5 h-3.5 shrink-0" />}
        collapse
        keepLabelOnActive
        reserveLabel="Done"
        iconRoll={textEditingEnabled ? 'down' : 'up'}
        active={textEditingEnabled}
        activeTone="info"
        className={textEditingEnabled ? 'schedule-edit-active' : undefined}
        onClick={() => !readOnly && onToggleEdit()}
        disabled={readOnly}
        title={textEditingEnabled ? 'Done' : 'Edit'}
        aria-label={textEditingEnabled ? 'Done' : 'Edit'}
        data-presence-anchor="toolbar:schedule:edit"
      >
        {textEditingEnabled ? 'Done' : 'Edit'}
      </Button>
      {viewMenu}
      {onPrint && (
        <Button
          variant="subtle"
          icon={<Printer className="w-3.5 h-3.5 shrink-0" />}
          collapse
          revealOnHover
          onClick={onPrint}
          title="Print"
          aria-label="Print"
          data-presence-anchor="toolbar:schedule:print"
        >
          Print
        </Button>
      )}
      <Button
        variant="subtle"
        iconOnly
        onClick={onShowHelp}
        data-presence-anchor="toolbar:schedule:help"
        className="rounded-full!"
        title="Keyboard Shortcuts & Help"
        aria-label="Keyboard Shortcuts & Help"
      >
        <CircleHelp className="w-4 h-4" />
      </Button>
      <ToolbarDivider />
      {versionPicker}
    </>
  );

  // Phone portrait (roadmap 267 PoC): the bar keeps ONLY the View menu and the
  // schedule version picker — day breaks/banners/sort/edit/print/help and the
  // boneyard toggle drop out (they need width a portrait phone doesn't have).
  if (phone) {
    return (
      <PageToolbar
        theme="light"
        justify="end"
        rightContent={<>{viewMenu}{versionPicker}</>}
      />
    );
  }

  return (
    <PageToolbar
      theme="light"
      justify="between"
      children={<BoneyardToggle
        collapsed={boneyardCollapsed}
        onToggle={boneyardCollapsed ? onExpandBoneyard : onCollapseBoneyard}
      />}
      rightContent={controls}
    />
  );
}
