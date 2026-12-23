import VioletPortrait from './VioletPortrait';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, FolderOpen, FileUp, Download, Printer, LogOut, Cloud, Trash2, X, NotebookText, Rows3, CalendarDays, Palette, Scale, Clapperboard, Wallet, FileChartColumn, CircleHelp, Sparkles, TriangleAlert, Settings, Volume2, VolumeX, Search } from 'lucide-react';
import { useProject, useProjectTheme } from '../store';
import { isGlideSoundOn, toggleGlideSound } from '../lib/glideSound';
import { MorphActionField, useSlidingPill } from '@gabriel/ui-kit';
import { useDialog } from './Dialog';
import { IS_COARSE } from '../lib/device';
import { ReportDesign } from '../types';
import DropdownMenu from './DropdownMenu';
import DropdownItem from './DropdownItem';
import DropdownDivider from './DropdownDivider';
import DropdownSubmenu from './DropdownSubmenu';
import Button from './Button';
import CoarseTabButton from './CoarseTabButton';
import { SaveIndicator } from './SaveIndicator';
import OnlineConflictBanner from './OnlineConflictBanner';
import { UndoRedoButtons } from './UndoRedoButtons';
import { RoomNote } from './RoomNote';
import { UserPresenceCluster } from './UserPresenceCluster';
import { isSupabaseConfigured } from '../lib/supabase/client';
import type { AgentBridgeStatus } from '../lib/agentBridgeClient';
import { TAB_LABELS, TAB_ORDER } from '../lib/appNav';
import { exportProjectData } from '../lib/utils';
import type { AppTabId } from '../lib/appNav';
import { CHROME_BAR_INSET, CHROME_CLUSTER_GAP, CHROME_CLUSTER_MARGIN, CHROME_ITEM_GAP, CHROME_TAB_GAP } from '../lib/chromeSpacing';
import { HelpHeaderSearch } from './help/HelpSearch';
import { helpModalForTab, type HelpSearchHit } from '../lib/helpSearch';
import { ProjectChromeScope } from './ProjectChromeScope';
import type { OnlineConflictDiscardReason } from '../store/onlineConflict';

export type { AppTabId };

/** Header tab icons (roadmap 258) — the resting face of docked tabs. */
const TAB_ICONS: Record<AppTabId, React.ReactNode> = {
  breakdown: <NotebookText className="w-3.5 h-3.5" />,
  schedule: <Rows3 className="w-3.5 h-3.5" />,
  calendar: <CalendarDays className="w-3.5 h-3.5" />,
  design: <Palette className="w-3.5 h-3.5" />,
  rules: <Scale className="w-3.5 h-3.5" />,
  production: <Clapperboard className="w-3.5 h-3.5" />,
  budget: <Wallet className="w-3.5 h-3.5" />,
  reports: <FileChartColumn className="w-3.5 h-3.5" />,
};

interface GoogleAuthContextValue {
  isSignedIn: boolean;
  needsReauth: boolean;
  user?: { name?: string } | null;
  signIn: () => void;
  signOut: () => void;
}

interface AppHeaderProps {
  activeTab: AppTabId;
  setActiveTab: (tab: AppTabId) => void;
  togglePopout: (tabId: string) => void;
  onTabContextMenu: (e: React.MouseEvent, tabId: AppTabId) => void;
  onOpenProjectManager: () => void;
  /** Opens the User & sharing panel for the open shared project (S2). */
  onManageSharing: () => void;
  onImportClick: () => void;
  onImportNewProject: () => void;
  onUpdateScript: () => void;
  onExportCSV: () => void;
  onExportJSON: () => void;
  onExportSex: () => void;
  onPrintSchedule: () => void;
  onPrintDood: () => void;
  onPrintBreakdownSheet: () => void;
  onPrintReport: (design: ReportDesign) => void;
  onShowTrash: () => void;
  /** Opens the What's New viewer (File → Help → What's New). */
  onShowWhatsNew: () => void;
  /** Opens the local, no-AI Violet assistant; the origin is the toolbar portrait for the flight. */
  onOpenViolet: (origin: DOMRect | null) => void;
  violetOpen: boolean;
  /** Keeps the toolbar slot empty while Violet is open or flying home. */
  violetAway?: boolean;
  /** Header Help search selection and File → Help fallback. */
  onSearchHelpSelect: (hit: HelpSearchHit) => void;
  onOpenHelpSearch: () => void;
  agentBridge: { enabled: boolean; status: AgentBridgeStatus; available: boolean };
  onToggleAgentBridge: () => void;
  driveCtx: GoogleAuthContextValue;
  closeProject: (reason?: OnlineConflictDiscardReason) => Promise<boolean>;
  createProject: (title?: string) => Promise<void>;
  /** Opens the app-level AccountModal (sign in / create account). */
  onOpenAccount: () => void;
  /** Phone-portrait chrome (roadmap 267 PoC): collapse the tab row to
   *  Schedule + Sheet and drop the secondary header controls. */
  phone?: { sheetActive: boolean; onOpenSheet: () => void } | null;
}

/** One rendered header tab — desktop rows come from `TAB_ORDER`; the phone
 *  row is Schedule + Sheet (roadmap 267), where Sheet IS the Breakdown tab's
 *  SceneSheet surface. */
interface HeaderTabItem {
  key: string;
  /** Popout / context-menu / presence-anchor identity. */
  id: AppTabId;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  select: () => void;
}

export default function AppHeader(props: AppHeaderProps) {
  const { state, dispatch, projectList, currentProjectId, renameProject, locked, driveSaveError, driveRetryPending, driveErrorMsg, localSaveError, retryLocalSave, roomPending } = useProject();
  const dialog = useDialog();

  const project = state.present;
  const {
    activeTab, setActiveTab, togglePopout, onTabContextMenu,
    onOpenProjectManager, onManageSharing, onImportClick, onImportNewProject, onUpdateScript, onExportCSV, onExportJSON, onExportSex,
    onPrintSchedule, onPrintDood, onPrintBreakdownSheet, onPrintReport,
    onShowTrash, onShowWhatsNew, onOpenViolet, violetOpen, violetAway, onSearchHelpSelect, onOpenHelpSearch, agentBridge, onToggleAgentBridge, driveCtx, closeProject, createProject, onOpenAccount,
    phone,
  } = props;
  const hasPhoneChrome = !!phone;
  const headerRef = useRef<HTMLElement>(null);
  const violetIconRef = useRef<HTMLSpanElement>(null);
  const leftClusterRef = useRef<HTMLDivElement>(null);
  const rightClusterRef = useRef<HTMLDivElement>(null);
  const searchSlotRef = useRef<HTMLDivElement>(null);
  const [inlineHelp, setInlineHelp] = useState(!IS_COARSE && !hasPhoneChrome);
  const [showFileMenu, setShowFileMenu] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isGlideSoundOn());
  // Local draft while renaming: the store (and the index meta / Drive / online
  // push) see ONE commit on submit, never a per-character UPDATE_PROJECT.
  const [titleDraft, setTitleDraft] = useState('');
  const [tabScrollMask, setTabScrollMask] = useState('none');
  // Dock mode (roadmap 258): icon-first tabs collapse their labels ONLY when
  // the full labels have no room. `requiredTabWidth` is measured once at
  // mount while the row is expanded; every later decision is that single
  // comparison — the mode never feeds back into itself, so it cannot oscillate.
  const [tabDock, setTabDock] = useState(false);
  const topTabContainerRef = useRef<HTMLDivElement>(null);
  const tabContentRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const requiredTabWidthRef = useRef<number | null>(null);
  const syncTabLayout = useCallback(() => {
    const el = topTabContainerRef.current;
    const content = tabContentRef.current;
    if (!el || !content) return;
    if (requiredTabWidthRef.current == null) requiredTabWidthRef.current = Math.ceil(content.scrollWidth);
    setTabDock(requiredTabWidthRef.current > el.clientWidth - 4);
    const atLeft = el.scrollLeft <= 2;
    const atRight = el.scrollLeft >= el.scrollWidth - el.clientWidth - 2;
    if (atLeft && atRight) setTabScrollMask('none');
    else if (atLeft) setTabScrollMask('linear-gradient(to left, transparent, black 12px)');
    else if (atRight) setTabScrollMask('linear-gradient(to right, transparent, black 12px)');
    else setTabScrollMask('linear-gradient(to right, transparent, black 12px, black calc(100% - 12px), transparent)');
  }, []);
  // Layout effect: the first paint already knows whether the labels fit (no
  // flash of the overflowing expanded row on a narrow window).
  useLayoutEffect(() => {
    syncTabLayout();
    const el = topTabContainerRef.current;
    const content = tabContentRef.current;
    if (!el || !content) return;
    const ro = new ResizeObserver(syncTabLayout);
    ro.observe(el);
    ro.observe(content);
    return () => ro.disconnect();
  }, [syncTabLayout]);

  // The measured "required width" is per TAB SET (roadmap 267): rotating swaps
  // the phone row (2 tabs) in/out, so re-measure before the new set's first
  // paint instead of reusing the other row's number.
  useLayoutEffect(() => {
    requiredTabWidthRef.current = null;
    syncTabLayout();
  }, [hasPhoneChrome, syncTabLayout]);

  // Header Help search needs room for the trigger, the full tab labels and the
  // trailing cluster; otherwise File → Help → Search Help… is the fallback.
  const SEARCH_SLOT_RESERVE = 84;
  useLayoutEffect(() => {
    if (IS_COARSE || hasPhoneChrome) {
      setInlineHelp(false);
      return;
    }
    const header = headerRef.current;
    const left = leftClusterRef.current;
    const right = rightClusterRef.current;
    if (!header || !left || !right) return;
    const measure = () => {
      const slotWidth = searchSlotRef.current?.offsetWidth || 0;
      const baseLeft = left.scrollWidth - slotWidth;
      const tabsNeed = requiredTabWidthRef.current ?? 0;
      const fits = baseLeft + SEARCH_SLOT_RESERVE + tabsNeed + right.scrollWidth + 40 <= header.clientWidth;
      setInlineHelp(previous => previous === fits ? previous : fits);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    ro.observe(left);
    ro.observe(right);
    if (searchSlotRef.current) ro.observe(searchSlotRef.current);
    return () => ro.disconnect();
  }, [hasPhoneChrome]);

  const currentDriveFileId = projectList.find(p => p.id === currentProjectId)?.driveFileId;

  /* Project chrome (roadmap 248/311): local zinc / Drive blue / shared
   * emerald. The identity reaches kit children through ProjectChromeScope.
   * The header's selection pill stays WHITE for every project kind — an
   * accent-tinted pill is the same A950 as the tinted bar and disappears.
   * The ACTIVE tab label takes the bar's own colour (`--ui-accent-header-bg`)
   * so it reads on the white pill and matches the header; the kit's accent tab
   * text is accent-50 (pale, unreadable on white). The className override is
   * important because the kit Button re-declares the tab-pill vars on its own
   * `data-mode`/`data-accent` element, so an ancestor variable cannot reach
   * it. */
  const projectTheme = useProjectTheme();
  const isCloud = projectTheme !== 'local';
  const tabPillFill = 'bg-[var(--ui-tab-pill-plain)]';

  /* Phone-portrait row (roadmap 267 PoC): Schedule + Sheet; the Sheet tab
     opens the Breakdown tab's SceneSheet surface. Desktop/iPad keep all seven
     tabs. Legacy `id` values keep popout/presence identity honest — the phone
     Sheet tab IS the Breakdown tab. */
  const headerTabs: HeaderTabItem[] = phone
    ? [
        { key: 'schedule', id: 'schedule', label: TAB_LABELS.schedule, icon: TAB_ICONS.schedule, active: activeTab === 'schedule', select: () => setActiveTab('schedule') },
        { key: 'sheet', id: 'breakdown', label: 'Sheet', icon: TAB_ICONS.breakdown, active: phone.sheetActive, select: phone.onOpenSheet },
      ]
    : TAB_ORDER.map(id => ({ key: id, id, label: TAB_LABELS[id], icon: TAB_ICONS[id], active: activeTab === id, select: () => setActiveTab(id) }));

  /* The white selection pill glides between tabs (useSlidingPill — the Seg
     mechanism) and chases the row's live geometry while labels expand. */
  const tabPill = useSlidingPill(tabContentRef, tabButtonRefs, Math.max(0, headerTabs.findIndex(t => t.active)));

  const agentBridgeLabel =
    agentBridge.status === 'connected' ? 'Agent bridge: connected'
    : agentBridge.status === 'connecting' ? 'Agent bridge: connecting…'
    : agentBridge.status === 'error' ? 'Agent bridge: helper not running'
    : 'Connect agent bridge';
  const agentBridgeDot =
    agentBridge.status === 'connected' ? 'bg-emerald-400'
    : agentBridge.status === 'connecting' ? 'bg-amber-400 animate-pulse'
    : agentBridge.status === 'error' ? 'bg-red-500'
    : 'bg-[var(--ui-text-faint)]';

  /* Close project (roadmap 268/382): a local project flushes through the
     shared local-save owner and closeProject() returns false when that write
     fails — the project stays open and the persistent local-save banner below
     the header explains the failure and offers an export. Cloud/shared saves
     that failed, are retrying or sit in the room's offline buffer have no
     local copy — confirm before dropping those edits on the floor. */
  const handleCloseProject = async () => {
    if (driveSaveError || driveRetryPending || roomPending.pending > 0) {
      const ok = await dialog.confirm({
        title: 'Close project?',
        message: driveErrorMsg
          ? `${driveErrorMsg} — some changes haven't been saved yet. Closing now will lose them.`
          : `Some changes haven't been saved yet. Closing now will lose them.`,
        danger: true,
      });
      if (!ok) return;
    }
    // closeProject() also runs the shared-save conflict discard guard itself
    // (one dialog, owned by the provider bridge).
    await closeProject();
  };

  return (
    /* Sticky top-0 z-20 (roadmap 265): iOS 26+ Safari tints the status bar from
       the fixed/sticky element at the viewport's top edge — the header must BE
       that element (it carries the accent header fill). z-20 sits above `main`
       (z-auto — header-hung tooltips keep painting over content) and below the
       presence pointers (z-30) and the portaled menus. */
    <ProjectChromeScope mode="dark">
    <header
      ref={headerRef}
      data-chrome-bar="app-header"
      className={`sticky top-0 z-20 flex items-center bg-[var(--ui-accent-header-bg)] text-[color:var(--ui-text)] ${CHROME_BAR_INSET} py-2 select-none print:hidden`}
    >
      <div ref={leftClusterRef} className={`flex items-center ${CHROME_ITEM_GAP} shrink-0 island-inset-l`}>
          <DropdownMenu
            open={showFileMenu}
            onOpenChange={setShowFileMenu}
            width="w-56"
            align="left"
            trigger={
              <button
                data-presence-anchor="toolbar:header:file"
                /* Edge rail (roadmap 247/264): the trigger's own px-3 padding
                   hangs -ml-3 into the bar margin, so the LABEL starts on the
                   16px rail while the hover box keeps its full size. */
                className="flex items-center space-x-1.5 rounded transition-colors -ml-3 px-3 py-1.5 font-sans font-medium cursor-pointer select-none text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-accent-header-hover)]"
              >
                <span className="hidden md:inline">File</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            }
          >
            <DropdownItem onClick={() => { setShowFileMenu(false); onOpenProjectManager(); }} icon={<FolderOpen className="w-3.5 h-3.5" />}>
              Project Manager
            </DropdownItem>
            <DropdownItem onClick={() => { setShowFileMenu(false); void handleCloseProject(); }} icon={<X className="w-3.5 h-3.5" />}>
              Close project
            </DropdownItem>
            <DropdownDivider />
            <DropdownSubmenu id="import-file" label="Import" icon={<FileUp className="w-3.5 h-3.5" />} width="w-56">
              <DropdownItem onClick={() => { setShowFileMenu(false); onImportClick(); }} disabled={locked}>
                .fdx, .fountain, .csv, .txt
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onImportNewProject(); }}>
                New project (.lemon, .msd, .sex, scripts)
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onUpdateScript(); }} disabled={locked}>
                Update script (diff)…
              </DropdownItem>
            </DropdownSubmenu>
            <DropdownDivider />
            <DropdownSubmenu id="export-file" label="Export" icon={<Download className="w-3.5 h-3.5" />} width="w-48">
              <DropdownItem onClick={() => { setShowFileMenu(false); onExportCSV(); }}>
                Breakdown to .csv
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onExportSex(); }}>
                Schedule to .sex
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onExportJSON(); }}>
                Export Project
              </DropdownItem>
            </DropdownSubmenu>
            <DropdownSubmenu id="print-file" label="Print" icon={<Printer className="w-3.5 h-3.5" />} width="w-48">
              <DropdownItem onClick={() => { setShowFileMenu(false); onPrintSchedule(); }}>
                Schedule...
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onPrintDood(); }}>
                Day Out of Days...
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onPrintBreakdownSheet(); }}>
                Scene Breakdown...
              </DropdownItem>
              <DropdownSubmenu id="print-reports" label="Custom Reports" icon={<FileChartColumn className="w-3.5 h-3.5" />} width="w-52">
                {(project.reportDesigns || []).length === 0 ? (
                  <DropdownItem onClick={() => setShowFileMenu(false)}>No reports yet — create one in Design</DropdownItem>
                ) : (
                  (project.reportDesigns || []).map(d => (
                    <DropdownItem key={d.id} onClick={() => { setShowFileMenu(false); onPrintReport(d); }}>
                      {d.name}
                    </DropdownItem>
                  ))
                )}
              </DropdownSubmenu>
            </DropdownSubmenu>
            {!isSupabaseConfigured && (
              <>
                <DropdownDivider />
                {driveCtx.isSignedIn ? (
                  <DropdownItem onClick={async () => { setShowFileMenu(false); if (isCloud) { const closed = await closeProject(); if (!closed) return; } driveCtx.signOut(); }} icon={<LogOut className="w-3.5 h-3.5" />}>
                    Sign out{driveCtx.user ? ` (${driveCtx.user.name})` : ''}
                  </DropdownItem>
                ) : (
                  <DropdownItem onClick={() => { setShowFileMenu(false); driveCtx.signIn(); }} icon={<Cloud className="w-3.5 h-3.5" />}>
                    Sign in with Google Drive...
                  </DropdownItem>
                )}
              </>
            )}
            <DropdownDivider />
            <DropdownItem onClick={() => { setShowFileMenu(false); onShowTrash(); }} icon={<Trash2 className="w-3.5 h-3.5" />}>
              Trash...
            </DropdownItem>
            <DropdownSubmenu id="help-file" label="Help" icon={<CircleHelp className="w-3.5 h-3.5" />} width="w-56">
              <DropdownItem onClick={() => { setShowFileMenu(false); onOpenHelpSearch(); }} icon={<Search className="w-3.5 h-3.5" />}>
                Search Help…
              </DropdownItem>
              <DropdownItem onClick={() => { setShowFileMenu(false); onShowWhatsNew(); }} icon={<Sparkles className="w-3.5 h-3.5" />}>
                What's New
              </DropdownItem>
            </DropdownSubmenu>
            <DropdownSubmenu id="settings-file" label="Settings" icon={<Settings className="w-3.5 h-3.5" />} width="w-60">
              <DropdownItem
                keepOpen
                onClick={() => setSoundOn(toggleGlideSound())}
                icon={soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              >
                Sound effects — {soundOn ? 'On' : 'Muted'}
              </DropdownItem>
            </DropdownSubmenu>
            <DropdownDivider />
            {agentBridge.available && (
              <DropdownItem
                keepOpen
                onClick={onToggleAgentBridge}
                icon={<span className={`inline-block w-2 h-2 rounded-full ${agentBridgeDot}`} />}
              >
                {agentBridgeLabel}
              </DropdownItem>
            )}
          </DropdownMenu>
          {inlineHelp && (
            <div ref={searchSlotRef} className="shrink-0">
              <HelpHeaderSearch modal={helpModalForTab(activeTab)} onSelect={onSearchHelpSelect} />
            </div>
          )}
          <Button
            type="button"
            variant="subtle"
            theme="dark"
            collapse
            className={`violet-launcher${violetAway ? ' is-away' : ''}`}
            onClick={() => onOpenViolet(violetIconRef.current?.getBoundingClientRect() ?? null)}
            aria-label="Open Violet assistant"
            aria-haspopup="dialog"
            aria-expanded={violetOpen}
            title="Ask Violet"
            icon={<span ref={violetIconRef} data-violet-launcher-icon className="inline-flex items-center"><VioletPortrait size={20} /></span>}
          >
            Violet
          </Button>
          {!hasPhoneChrome && <SaveIndicator isCloudProject={isCloud} />}
          {/* Project name (roadmap 324): a VALUE that morphs into its field —
              one control, not a span that swaps to an unrelated-looking input.
              Enter/✓ commits one rename; Esc/outside cancels. */}
          <span
            data-presence-anchor="header:project-title"
            title={project.title}
            className="mr-2 inline-flex min-w-0"
          >
            {locked ? (
              <span className="text-[color:var(--ui-text-strong)] font-medium px-1 truncate max-w-[60px] md:max-w-[120px]">
                {project.title}
              </span>
            ) : (
              <MorphActionField
                triggerLabel={project.title}
                triggerIcon={null}
                fieldIcon={null}
                value={titleDraft}
                onChange={setTitleDraft}
                onExpandedChange={(open) => { if (open) setTitleDraft(project.title); }}
                onSubmit={(next) => {
                  const trimmed = next.trim();
                  if (trimmed && trimmed !== project.title) {
                    renameProject(currentProjectId!, trimmed, currentDriveFileId);
                  }
                }}
                onCancel={() => setTitleDraft('')}
                placeholder="Project title"
                variant="subtle"
                theme="dark"
                collapsedWidth={phone ? 60 : 120}
                expandedWidth={phone ? 200 : 260}
              />
            )}
          </span>
        </div>
        <div ref={topTabContainerRef} onScroll={syncTabLayout} className="overflow-x-auto flex-1 min-w-0 [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none', WebkitMaskImage: tabScrollMask, maskImage: tabScrollMask }}>
          <div ref={tabContentRef} className={`relative flex items-center ${CHROME_TAB_GAP} mx-auto shrink-0 w-fit`}>
            {tabPill.style && (
              <span aria-hidden className={`absolute top-0 bottom-0 rounded pointer-events-none ${tabPillFill} ${tabPill.motionClass}`} style={tabPill.style} />
            )}
            {headerTabs.map((tab, i) => (
              <CoarseTabButton
                key={tab.key}
                variant="tab-header"
                active={tab.active}
                icon={tab.icon}
                docked={tabDock}
                anchor={`nav:tab:${tab.id}`}
                label={tab.label}
                buttonRef={el => { tabButtonRefs.current[i] = el; }}
                onSelect={tab.select}
                onShiftPopout={() => togglePopout(tab.id)}
                onContextMenu={(e) => { if (IS_COARSE) return; e.preventDefault(); onTabContextMenu(e, tab.id); }}
                className={`shrink-0 relative z-10 ${tab.active ? 'text-[color:var(--ui-accent-header-bg)]!' : ''}`}
              />
            ))}
          </div>
        </div>

      {/* Trailing cluster (roadmap 264): controls and identity are separate
          clusters — 8px inside each, the 16px cluster gap before the avatar,
          so it keeps the same 16px of air on its left as the bar's edge rail
          gives it on the right. Phone portrait (roadmap 267): the identity
          cluster is the only survivor. */}
      <div ref={rightClusterRef} className="flex items-center font-mono text-xs shrink-0 ml-auto island-inset-r">
        {!hasPhoneChrome && (
          <div className={`flex items-center ${CHROME_ITEM_GAP}`}>
            <RoomNote />
            <UndoRedoButtons />
          </div>
        )}
        <UserPresenceCluster className={CHROME_CLUSTER_MARGIN} driveCtx={driveCtx} driveBacked={!!currentDriveFileId} closeProject={closeProject} onOpenAccount={onOpenAccount} onManageSharing={onManageSharing} />
      </div>
    </header>
    <OnlineConflictBanner />
    {localSaveError && !isCloud && (
      <div
        role="alert"
        aria-live="assertive"
        data-testid="local-save-error"
        className="flex shrink-0 items-center justify-between gap-3 bg-rose-700 px-4 py-1.5 text-xs text-white print:hidden"
      >
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0">
            {localSaveError.kind === 'quota'
              ? 'Storage is full — this project isn’t being saved in this browser. Your edits are still open here.'
              : `This project isn’t being saved in this browser${localSaveError.message ? ` (${localSaveError.message})` : ''}. Your edits are still open here.`}
          </span>
        </span>
        <span className="ml-3 flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => retryLocalSave()}
            className="rounded bg-rose-800 px-2.5 py-1 font-semibold transition-colors hover:bg-rose-600"
          >
            Retry save
          </button>
          <button
            type="button"
            onClick={() => exportProjectData(JSON.stringify(project), project.title || 'Export')}
            className="rounded bg-rose-800 px-2.5 py-1 font-semibold transition-colors hover:bg-rose-600"
          >
            Export copy
          </button>
        </span>
      </div>
    )}
    </ProjectChromeScope>
  );
}
