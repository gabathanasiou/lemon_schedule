/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ProjectProvider, useProject, useProjectTheme } from './store';
import { useDialog } from './components/Dialog';
import { ProjectDialogProvider } from './components/ProjectDialogProvider';
import { Project } from './types';
import { BreakdownTab } from './components/BreakdownTab';
import { ScheduleTab } from './components/ScheduleTab';
import { CalendarTab } from './components/CalendarTab';
import { RulesTab } from './components/RulesTab';
import DesignTab from './components/DesignTab';
import RibbonTab from './components/RibbonTab';
import { ColorsTab } from './components/ColorsTab';
import DoodsTab from './components/DoodsTab';
import ElementBreakdownView from './components/ElementBreakdownView';
import { SceneSheet } from './components/SceneSheet';
import { ScriptView } from './components/ScriptView';
import { ElementManager } from './components/ElementManager';
import { GlideBreakdownTab } from './components/BreakdownTabGlide';
import PageToolbar from './components/PageToolbar';
import { ELEMENT_CATEGORIES, CAT_ICONS, getCustomIcon, getLabel } from './lib/categories';
import { getElementsFromScenes } from './store';
import { ProjectManager } from './components/ProjectManager';
import ProjectManagerBoot from './components/ProjectManagerBoot';
import PrintDialog, { PrintOptions } from './components/PrintDialog';
import PrintSchedule from './components/PrintSchedule';
import DoodDialog, { DoodOptions } from './components/print/DoodDialog';
import Dood from './components/print/Dood';
import BreakdownSheetDialog, { BreakdownSheetOptions } from './components/print/BreakdownSheetDialog';
import BreakdownSheet from './components/print/BreakdownSheet';
import ElementBreakdownDialog, { ElementBreakdownOptions } from './components/print/ElementBreakdownDialog';
import ElementBreakdown from './components/print/ElementBreakdown';
import ReportsTab from './components/ReportsTab';
import BudgetTab, { type BudgetSubTab } from './components/budget/BudgetTab';
import ReportPrint from './components/reports/ReportPrint';
import ReportPrintDialog, { type ReportPrintDraft } from './components/reports/ReportPrintDialog';
import ReportOutputFeedback from './components/reports/ReportOutputFeedback';
import { useReportPdfExport } from './components/reports/useReportPdfExport';
import type { ReportPdfExportJob } from './components/reports/useReportPdfExport';
import { ReportScopeFilter, ReportPrintOptions } from './lib/reportData';
import DropdownMenu from './components/DropdownMenu';
import { ItemManagerDropdown } from './components/DropdownMenu';
import DropdownItem from './components/DropdownItem';
import DropdownDivider from './components/DropdownDivider';
import DropdownSubmenu from './components/DropdownSubmenu';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from './components/ContextMenu';
import TrashModal from './components/TrashModal';
import { RestoreFolderModal } from './components/RestoreFolderModal';
import { useStorage, SaveStatus, ProjectIndexEntry } from './components/StorageStatus';
import { writeProjectToFolder } from './lib/persistentStorage';
import ImportDialog from './components/ImportDialog';
import ScriptUpdateModal from './components/ScriptUpdateModal';
import SceneCutModal from './components/script/SceneCutModal';
import { parseFDX, parseFountain, parseCSV, ImportResult, exportBreakdownCSV, exportSexFile, parseNewProjectFile, NEW_PROJECT_ACCEPT, knownDayNightPhrases } from './lib/import';
import { generateUUID, exportProjectFromStorage, exportProjectData } from './lib/utils';
import { formatDriveError } from './lib/googleDriveStorage';
import { SaveIndicator } from './components/SaveIndicator';
import { useGoogleAuth } from './lib/googleDriveAuth';
import { useAgentBridge } from './lib/useAgentBridge';
import { AGENT_BRIDGE_HELP_SUPPRESS_KEY } from './lib/agentBridgeClient';
import { isWarningSuppressed, suppressWarningFor24h } from './lib/warnings';
import AgentBridgeHelpModal from './components/AgentBridgeHelpModal';
import WhatsNewModal from './components/WhatsNewModal';
import VioletModal from './components/VioletModal';
import { flyVioletPortrait, PORTRAIT_EASE_IN, PORTRAIT_EASE_OUT, PORTRAIT_FLIGHT_MS, violetBox, violetMotionOn } from './components/violet/portraitFlight';
import { HelpSearchModal, type HelpOpenTarget } from './components/help/HelpSearch';
import { FormulaBookModal } from './components/budget/FormulaBookModal';
import { buildFormulaBook } from './lib/budget/formulaBook';
import type { HelpSearchHit } from './lib/helpSearch';
import { Download, Printer, Plus, ChevronDown, Undo2, Redo2, FolderOpen, FileUp, WifiOff, Cloud, CloudOff, LogOut, ExternalLink, PanelLeftOpen, PanelLeftClose, Loader2 } from 'lucide-react';
import PopoutWindow, { PopoutPlaceholder, cascadePosition } from './components/PopoutWindow';
import DayManagerPage from './components/production/day/DayManagerPage';
import type { DayView } from './lib/dayView';
import VersionToolbar from './components/VersionToolbar';
import { LongPressMenuProvider, getMarqueeMode, setTransientMarquee } from './lib/useLongPressMenu';
import { isInteractiveElement } from '@gabriel/ui-kit';
import { IS_COARSE, pickerAccept, usePhonePortrait, usePhoneDevice, useIslandSide } from './lib/device';
import SelectionModeButton from './components/SelectionModeButton';
import KeyboardToggleButton from './components/KeyboardToggleButton';
import AppHeader, { AppTabId } from './components/AppHeader';
import { AccountModal } from './components/AccountModal';
import { useSupabaseAuth } from './lib/supabase/auth';
import { ShareLinkGate } from './components/ShareLinkGate';
import OnlineConflictGuardDialog from './components/OnlineConflictGuardDialog';
import { SharingModal } from './components/sharing/SharingModal';
import { PasswordRecoveryModal } from './components/PasswordRecoveryModal';
import ProductionTab, { ProductionSubTab, ProdViews } from './components/ProductionTab';
import { CrewWorkspace } from './components/crew/CrewWorkspace';
import { LocationsWorkspace } from './components/location/LocationsWorkspace';
import ReportDesigner from './components/reports/ReportDesigner';
import { useDaybreakSections } from './lib/useDaybreakSections';
import { useKeyboardDismissOnScroll } from './lib/useKeyboardDismissOnScroll';
import { useKeyboardEnsureVisible } from './lib/useKeyboardEnsureVisible';
import { useBlockPagePan } from './lib/useBlockPagePan';
import { useStatusBarTheme } from './lib/useStatusBarTheme';
import { usePersistState } from './lib/persist';
import { projectAccentNameOf } from './lib/projectTheme';
import { useLaggingValue } from './lib/useLaggingValue';
import { CalendarVersion, ReportBlock, ReportDesign, ScheduleVersion } from './types';
import { dayScopeFilter } from './components/reports/DayReportPreview';
import { ReportDaybreakData } from './lib/reportData';
import { reportOutputBaseName } from './lib/reportOutputName';
import { findReportPageOverflow, reportPageOverflowMessage } from './lib/reportOverflow';
import { prepareSunWeatherForDesign } from './lib/reportWeather';
import OfflineStatus from './components/OfflineStatus';
import { PopoutFrame, SubTabPopoutFrame } from './components/popout/PopoutFrames';
import { ReportCategorySidebar } from './components/reports/ReportCategorySidebar';
import { AppPlace, NavStack, initStack, pushPlace, currentPlace, previousPlace, isNavStack, parsePlaceHash, placeToHash, placeLabel, samePlace, TAB_ORDER, isPhoneSupportedPlace } from './lib/appNav';
import { managerViewFromRouteMode, readManagerWorkspaceViewPref, routeModeFromManagerView, writeManagerWorkspaceViewPref } from './lib/managerWorkspace';
import { isDayManagerTab, type DayManagerTab } from './lib/dayTabs';
import { PresenceProvider, usePresenceActions } from './lib/supabase/presenceContext';
import { placeToPresenceView, presenceViewToPlace } from './lib/supabase/presence';
import { PresenceOverlay } from './components/PresenceOverlay';
import { NewCastNamingProvider } from './lib/newCastNaming';
import { SceneDuplicateProvider } from './lib/sceneDuplicate';

// Dev-only grammar laboratory (roadmap 373) — `#/lab/inspector`. The
// `import.meta.env.DEV` ternary makes Rollup drop the lazy import (and its
// chunk) from production bundles entirely.
const InspectorLab = import.meta.env.DEV
  ? React.lazy(() => import('./components/inspector/InspectorLab'))
  : null;

// Dev-only Modals Studio (roadmap 374) — `#/lab/modals[/<surface-id>]`.
// Lazy + DEV-gated: the studio (and its fixtures) never enter a production
// bundle. It mounts inside the project provider so fixtures render the REAL
// modals against the active project (the dialog provider gives the kit's
// confirm/prompt/alert the same identity theme).
const ModalsLab = import.meta.env.DEV
  ? React.lazy(() => import('./lab/modals/ModalsLab'))
  : null;

const REPORT_NO_PAGES_NOTICE = 'No pages match your selection.';

function reportPrintDraftFromOutput(scopeFilter?: ReportScopeFilter, printOptions?: ReportPrintOptions): ReportPrintDraft {
  return {
    scopes: scopeFilter?.scopes ?? [],
    printOptions: printOptions ?? {},
    budget: scopeFilter?.budget,
  };
}

function AppContent() {
  const { state, dispatch, currentProjectId, createProject, readOnly, projectList, renameProject, registerPostSaveHandler, closeProject, consumeLegacyMigrationNotice, retryConnectivity, activeCalendarVersion } = useProject();
  const sbAuth = useSupabaseAuth();
  const dialog = useDialog();
  const agentBridge = useAgentBridge();
  const presenceActions = usePresenceActions();
  // Status-bar / browser-chrome tint follows the project theme (roadmap 265).
  useStatusBarTheme();
  // Project chrome (roadmap 248/311): the phone splash shares the header fill;
  // the accent attribute makes the --ui-accent-* tokens resolve on it.
  const projectTheme = useProjectTheme();
  const accentName = projectAccentNameOf(projectTheme);
  // Phone portrait (roadmap 267 PoC): collapsed two-tab header + a trimmed
  // Schedule toolbar. False in landscape, on iPad and on desktop.
  const phonePortrait = usePhonePortrait();
  const phoneDevice = usePhoneDevice();
  // Dynamic-Island side (roadmap 267): ONE source for every island-edge inset
  // — the shell stamps `data-island`, and bars/panels react with Tailwind
  // `group-data-[island=…]` variants. The side WITHOUT the island never insets.
  const islandSide = useIslandSide();
  // Orientation memory (roadmap 267 PoC): portrait (the phone chrome) and
  // landscape (the full app) each remember their last place; `applyPlace`
  // records into the active context's slot and the rotation effect restores
  // them when the place on screen cannot be shown in the incoming orientation.
  const phonePortraitRef = useRef(phonePortrait);
  phonePortraitRef.current = phonePortrait;
  /** The last place seen in the phone chrome — restored when a rotation lands
   *  on a landscape-only page (never used while the current place is valid in
   *  both orientations). */
  const phonePortraitSlotRef = useRef<AppPlace | null>(null);
  // Set while a followed peer's view is being applied — that programmatic
  // navigation must NOT exit follow mode (any other `go` does).
  const applyingFollowRef = useRef(false);
  // Phone portrait (roadmap 267): the FIRST paint must already be a place the
  // two-tab chrome can show — booting on the desktop default (Glide) flashed
  // the grid for a frame before the boot clamp landed.
  const [activeTab, setActiveTab] = useState<AppTabId>(() => (phonePortrait ? 'schedule' : 'breakdown'));
  const [designSubTab, setDesignSubTab] = useState<'colors' | 'ribbons' | 'designer'>('ribbons');
  const [brSubTab, setBrSubTab] = useState<'elements' | 'sheet' | 'glide' | 'script'>(() => (phonePortrait ? 'sheet' : 'glide'));
  const [brCategory, setBrCategory] = useState('cast');
  const [brSheetIdx, setBrSheetIdx] = useState(0);
  const [reportsSubTab, setReportsSubTab] = useState<'doods' | 'elementBreakdown'>('doods');
  const [budgetSubTab, setBudgetSubTab] = useState<BudgetSubTab>('budget');
  const [calendarSubTab, setCalendarSubTab] = useState<'calendar' | 'dayTypes'>('calendar');
  const [reportsCategory, setReportsCategory] = useState('cast');
  const [prodSubTab, setProdSubTab] = useState<ProductionSubTab>('days');
  const [prodViews, setProdViews] = usePersistState<ProdViews>('lemon_schedule_prod_views', { days: 'manager', crew: 'manager', locations: 'manager' });
  /** Day Manager category tab — a history-backed place (roadmap 315). */
  const [dayManagerTab, setDayManagerTab] = useState<DayManagerTab>('overview');
  const [prodCrewRole, setProdCrewRole] = useState<string | null>(null);
  const [prodLocationType, setProdLocationType] = useState<string | null>(null);
  const [dayManagerTarget, setDayManagerTarget] = useState<number | null>(null);
  const [scheduleTargetScene, setScheduleTargetScene] = useState<string | null>(null);
  const [scheduleScrollTop, setScheduleScrollTop] = useState(0);
  const [showOfflineModal, setShowOfflineModal] = useState(false);
  const [showRestoredBanner, setShowRestoredBanner] = useState(false);
  const [showAgentBridgeHelp, setShowAgentBridgeHelp] = useState(false);
  const [poppedOutTabs, setPoppedOutTabs] = useState<Set<string>>(new Set());
  const popoutWindowsRef = useRef<Map<string, Window>>(new Map());
  const agentBridgeErrorShownRef = useRef(false);

  const togglePopout = (tabId: string) => {
    setPoppedOutTabs(prev => {
      const next = new Set(prev);
      if (next.has(tabId)) {
        next.delete(tabId);
        const w = popoutWindowsRef.current.get(tabId);
        if (w && !w.closed) w.close();
        popoutWindowsRef.current.delete(tabId);
      } else {
        const { left, top } = cascadePosition();
        const w = window.open('', `popout_${tabId}`, `width=1200,height=800,left=${left},top=${top}`);
        if (!w) return prev;
        popoutWindowsRef.current.set(tabId, w);
        next.add(tabId);
      }
      return next;
    });
  };

  const closePopout = (tabId: string) => {
    setPoppedOutTabs(prev => {
      const next = new Set(prev);
      next.delete(tabId);
      return next;
    });
    popoutWindowsRef.current.delete(tabId);
  };

  // ---- App navigation history (roadmap 176) --------------------------------
  // Tabs/sub-tabs are addressable places with hash routes (#/production/days);
  // every navigation is pushed onto the browser history so back/forward (keys,
  // iPad swipe) undo app navigation. Production → Days has a sub-sub level:
  // the Day Manager and the Call Sheet editor are separate places
  // (#/production/days/callsheet) with memory.
  const navRef = useRef<NavStack>(initStack({ tab: 'breakdown', sub: 'glide' }));

  // Per-user/project workspace view memory (roadmap 405): route application
  // records the last viewed Crew/Locations view; navigation reads it back.
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;
  const authUserIdRef = useRef<string | null>(sbAuth.account?.id ?? null);
  authUserIdRef.current = sbAuth.account?.id ?? null;

  const applyPlace = useCallback((place: AppPlace) => {
    // Portrait memory (roadmap 267): the place to come back to when a rotation
    // lands on a landscape-only page.
    if (phonePortraitRef.current) phonePortraitSlotRef.current = place;
    setActiveTab(place.tab);
    if (place.sub !== undefined) {
      switch (place.tab) {
        case 'breakdown': setBrSubTab(place.sub as 'elements' | 'sheet' | 'glide' | 'script'); break;
        case 'calendar': setCalendarSubTab(place.sub as 'calendar' | 'dayTypes'); break;
        case 'design': setDesignSubTab(place.sub as 'colors' | 'ribbons' | 'designer'); break;
        case 'reports': setReportsSubTab(place.sub as 'doods' | 'elementBreakdown'); break;
        case 'budget': setBudgetSubTab(place.sub as BudgetSubTab); break;
        case 'production': setProdSubTab(place.sub as ProductionSubTab); break;
      }
    }
    if (place.tab === 'production') {
      if (place.sub === 'days') {
        setProdViews(p => ({ ...p, days: place.mode === 'callsheet' ? 'callsheet' : place.mode === 'report' ? 'report' : 'manager' }));
        if (place.mode !== 'callsheet' && place.mode !== 'report') {
          setDayManagerTab(isDayManagerTab(place.dayTab) ? place.dayTab : 'overview');
        }
      }
      else if (place.sub === 'crew') {
        const mode = place.mode === 'glide' ? 'glide' : 'manager';
        setProdViews(p => ({ ...p, crew: mode }));
        writeManagerWorkspaceViewPref('crew', authUserIdRef.current, currentProjectIdRef.current || '', mode === 'glide' ? 'glide' : 'classic');
      }
      else if (place.sub === 'locations') {
        const mode = place.mode === 'glide' ? 'glide' : 'manager';
        setProdViews(p => ({ ...p, locations: mode }));
        writeManagerWorkspaceViewPref('locations', authUserIdRef.current, currentProjectIdRef.current || '', mode === 'glide' ? 'glide' : 'classic');
      }
    }
    if (place.tab === 'schedule' && place.sceneId !== undefined) setScheduleTargetScene(place.sceneId);
    if (place.tab === 'breakdown') {
      // Sheet jumps: a scene id wins over the raw position (a follower may
      // use a different Sheet order — follow completeness).
      const byScene = place.sub === 'sheet' && place.sceneId
        ? state.present.scenes.findIndex(s => s.id === place.sceneId)
        : -1;
      if (byScene >= 0) setBrSheetIdx(byScene);
      else if (place.sheetIndex !== undefined) setBrSheetIdx(place.sheetIndex);
    }
    if (place.tab === 'production' && place.daySection !== undefined) setDayManagerTarget(place.daySection);
    // Presence (S3): every place change broadcasts our view; a late joiner
    // gets it on channel start from viewRef.
    presenceActions.publishView(placeToPresenceView(place));
  }, [presenceActions, state.present.scenes]);

  /** Writes the history entry — push for a new place, replace when only the
   *  current entry's one-shot target changed (re-clicking the active tab). */
  const writeEntry = useCallback((nav: NavStack, replace: boolean) => {
    const state = { lemon: nav, pid: currentProjectId };
    const url = `#/${placeToHash(currentPlace(nav))}`;
    if (replace) window.history.replaceState(state, '', url);
    else window.history.pushState(state, '', url);
  }, [currentProjectId]);

  /** The one navigation entry point: dedupe, record history, apply the place.
   *  Any manual navigation exits follow mode (S3); the follow applier sets
   *  `applyingFollowRef` so its own `go` doesn't. */
  const go = useCallback((place: AppPlace) => {
    if (!applyingFollowRef.current) presenceActions.stopFollowing();
    const prev = navRef.current;
    const same = samePlace(currentPlace(prev), place);
    const next = pushPlace(prev, place);
    navRef.current = next;
    writeEntry(next, same);
    applyPlace(place);
  }, [applyPlace, writeEntry, presenceActions]);

  // Follow mode (S3): the presence provider holds WHO we follow; App owns HOW
  // a view becomes a place. Navigating to a peer's view goes through `go` so
  // history/hash stay correct; the mounted surfaces apply the lens fields
  // through the shared `useFollowView` seam. The mirrored view is then
  // re-published as OUR view: `applyPlace`'s place-only publish would
  // otherwise strip the lens fields a third party following US is reading,
  // and a peer-driven `go` has no surface publish to restore them.
  useEffect(() => {
    return presenceActions.registerFollowApplier((view) => {
      const place = presenceViewToPlace(view);
      if (!place) return;
      // Phone portrait (roadmap 267): a followed peer may sit on a place the
      // two-tab chrome cannot show — hold still until they visit one that maps
      // (no navigation, and no republish claiming we moved).
      if (phonePortraitRef.current && !isPhoneSupportedPlace(place)) return;
      applyingFollowRef.current = true;
      try {
        go(place);
      } finally {
        applyingFollowRef.current = false;
      }
      presenceActions.publishView(view);
    });
  }, [go, presenceActions]);

  // Orientation memory (roadmap 267 PoC): rotating NEVER moves you off a page
  // that exists in the target orientation (Schedule and Sheet are valid in
  // both, so portrait<->landscape keeps them as-is). Only a landscape-only
  // page has no portrait home: rotating into portrait then restores the
  // remembered portrait place (default: Schedule).
  const prevPhonePortraitRef = useRef<boolean | null>(null);
  useEffect(() => {
    const was = prevPhonePortraitRef.current;
    prevPhonePortraitRef.current = phonePortrait;
    if (was === null || was === phonePortrait) return;
    if (!phonePortrait) return; // landscape shows every place — stay put
    const cur = currentPlace(navRef.current);
    if (isPhoneSupportedPlace(cur)) return;
    const remembered = phonePortraitSlotRef.current;
    go(remembered && isPhoneSupportedPlace(remembered) ? remembered : { tab: 'schedule' });
  }, [phonePortrait, go]);

  /** Production sub-sub views (Days Manager/Call Sheet, Crew/Locations
   *  manager/Glide). Leaving a non-default view goes BACK when the previous
   *  entry is the manager (so the toggle doesn't stack duplicate entries). */
  const goProdView = useCallback((sub: 'days' | 'crew' | 'locations', mode: string) => {
    if (mode === 'manager') {
      const prev = previousPlace(navRef.current);
      if (prev && prev.tab === 'production' && prev.sub === sub && (prev.mode ?? 'manager') === 'manager') {
        window.history.back();
        return;
      }
    }
    go({
      tab: 'production',
      sub,
      mode,
      ...(sub === 'days' && mode === 'manager' ? { dayTab: dayManagerTab } : {}),
    });
  }, [go, dayManagerTab]);

  const currentSubOf = useCallback((tab: AppTabId): string | undefined => {
    switch (tab) {
      case 'breakdown': return brSubTab;
      case 'calendar': return calendarSubTab;
      case 'design': return designSubTab;
      case 'reports': return reportsSubTab;
      case 'budget': return budgetSubTab;
      case 'production': return prodSubTab;
      default: return undefined;
    }
  }, [brSubTab, calendarSubTab, designSubTab, reportsSubTab, budgetSubTab, prodSubTab]);

  const goBrSubTab = useCallback((sub: string) => go({ tab: 'breakdown', sub }), [go]);
  const goCalSubTab = useCallback((sub: string) => go({ tab: 'calendar', sub }), [go]);
  const goDesignSubTab = useCallback((sub: string) => go({ tab: 'design', sub }), [go]);
  const goReportsSubTab = useCallback((sub: string) => go({ tab: 'reports', sub }), [go]);
  const goBudgetSubTab = useCallback((sub: string) => go({ tab: 'budget', sub }), [go]);
  const goProdSubTab = useCallback((sub: string) => {
    if ((sub === 'crew' || sub === 'locations') && currentProjectId) {
      const view = readManagerWorkspaceViewPref(sub, sbAuth.account?.id ?? null, currentProjectId);
      go({ tab: 'production', sub, mode: routeModeFromManagerView(view) });
      return;
    }
    go({ tab: 'production', sub });
  }, [go, currentProjectId, sbAuth.account?.id]);

  // Native .onDrag-style keyboard dismissal on touch (see the hook).
  useKeyboardDismissOnScroll();
  // Keep the focused field above the on-screen keyboard (iPadOS focus-scroll
  // is flaky — see the hook). Mounted once here, covers every surface.
  useKeyboardEnsureVisible();
  // The document never pans: drags on surfaces without their own scroller
  // (the sticky header included) are blocked (see the hook).
  useBlockPagePan();

  // Remembered Crew/Locations views are per user × project (local only):
  // adopting a project restores that scope's view preference before route
  // adoption applies any explicit hash mode.
  useEffect(() => {
    if (!currentProjectId) return;
    const uid = sbAuth.account?.id ?? null;
    const crew = routeModeFromManagerView(readManagerWorkspaceViewPref('crew', uid, currentProjectId));
    const locations = routeModeFromManagerView(readManagerWorkspaceViewPref('locations', uid, currentProjectId));
    setProdViews(p => (p.crew === crew && p.locations === locations ? p : { ...p, crew, locations }));
  }, [currentProjectId, sbAuth.account?.id]);

  // Browser back/forward: apply the incoming entry. Route through the
  // history stack without re-pushing.
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const incoming = (e.state as { lemon?: unknown } | null)?.lemon;
      if (!isNavStack(incoming)) return;
      navRef.current = incoming;
      applyPlace(currentPlace(incoming));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyPlace]);

  // Seed the history entry when a project opens — adopting the reloaded stack
  // for the same project. The boot screen leaves the route untouched so it can
  // be adopted once the user opens a project.
  useEffect(() => {
    if (currentProjectId === null) return;
    const persistedState = window.history.state as { lemon?: unknown; pid?: string } | null;
    const persistedStack = isNavStack(persistedState?.lemon) ? persistedState.lemon : null;
    const adopt = !!persistedStack && persistedState?.pid === currentProjectId;
    const fallback: AppPlace = { tab: 'breakdown', sub: 'glide' };
    const persistedBase = adopt
      ? currentPlace(persistedStack!)
      : (persistedStack ? fallback : (parsePlaceHash(window.location.hash) ?? fallback));
    // Phone portrait (roadmap 267): never boot onto a place the two-tab chrome
    // cannot show (e.g. a reload right after a landscape session).
    const base = phonePortraitRef.current && !isPhoneSupportedPlace(persistedBase)
      ? { tab: 'schedule' as const }
      : persistedBase;
    const nav = adopt && base === persistedBase ? persistedStack! : initStack(base);
    navRef.current = nav;
    applyPlace(base);
    window.history.replaceState({ lemon: nav, pid: currentProjectId }, '', `#/${placeToHash(base)}`);
  }, [currentProjectId, applyPlace]);

  // Phone splash (roadmap 267): opening a project on a phone in portrait gets a
  // brief full-screen beat — header-bar colour, project name, loader. The
  // initial place is phone-aware now (nothing unsupported renders underneath);
  // this is the deliberate splash, and it can never outlive its timer.
  const [phoneSplash, setPhoneSplash] = useState(false);
  useEffect(() => {
    if (currentProjectId === null || !phonePortraitRef.current) {
      setPhoneSplash(false);
      return;
    }
    setPhoneSplash(true);
    const t = setTimeout(() => setPhoneSplash(false), 700);
    return () => clearTimeout(t);
  }, [currentProjectId]);

  // Phone shell height (roadmap 267): the REAL screen dimension — every
  // viewport unit stops short on iOS 26 Safari (WebKit 301108; landscape left
  // a sliver at the bottom). Portrait uses the long edge, landscape the short
  // edge. GUARD: `screen` is the HOST display in emulation (RDM on a Mac), so
  // only trust it when it is plausibly the phone's display — at most a
  // browser-chrome delta (~250px) taller than the live viewport; otherwise
  // the shell is exactly the viewport.
  useEffect(() => {
    if (!phoneDevice) return;
    // Phone-class viewport flag for CSS: `#root` is capped at `100lvh` — the
    // maximum height Safari actually paints — so the flow shell keeps its
    // bleed while the document keeps only that band of scrollable range
    // (index.css, roadmap 273).
    document.documentElement.setAttribute('data-phone-device', '1');
    const set = () => {
      const portrait = window.matchMedia('(orientation: portrait)').matches;
      const screenEdge = portrait ? window.screen?.height : window.screen?.width;
      const vh = window.innerHeight;
      const chrome = (screenEdge ?? vh) - vh;
      const h = screenEdge && chrome > 0 && chrome <= 250 ? screenEdge : vh;
      document.documentElement.style.setProperty('--app-h', `${h}px`);
    };
    set();
    window.addEventListener('orientationchange', set);
    window.addEventListener('resize', set);
    window.visualViewport?.addEventListener?.('resize', set);
    window.screen?.orientation?.addEventListener?.('change', set);
    return () => {
      window.removeEventListener('orientationchange', set);
      window.removeEventListener('resize', set);
      window.visualViewport?.removeEventListener?.('resize', set);
      window.screen?.orientation?.removeEventListener?.('change', set);
      document.documentElement.style.removeProperty('--app-h');
      document.documentElement.removeAttribute('data-phone-device');
    };
  }, [phoneDevice]);

  // Tab actions: a tab click blurs and commits any focused field first, so the
  // switch/popout runs directly (roadmap 250 — the manager pages no longer hold
  // unsaved edits behind a Save button).
  const requestTabSwitch = useCallback((tab: AppTabId) => {
    const sub = currentSubOf(tab);
    const place: AppPlace = { tab, sub };
    if (tab === 'production' && (sub === 'days' || sub === 'crew' || sub === 'locations')) {
      if (sub === 'crew' || sub === 'locations') {
        const view = readManagerWorkspaceViewPref(sub, sbAuth.account?.id ?? null, currentProjectId || '');
        place.mode = routeModeFromManagerView(view);
      } else {
        place.mode = prodViews[sub];
      }
    }
    go(place);
  }, [go, currentSubOf, prodViews, sbAuth.account?.id, currentProjectId]);

  // ⌘/Ctrl + 1..8 jump straight to a header tab (roadmap 258) — the muscle
  // memory for the icon-first nav. Same seam as a tab click (requestTabSwitch
  // keeps the remembered sub-tab / mode).
  useEffect(() => {
    const onTabKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.repeat) return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > TAB_ORDER.length) return;
      e.preventDefault();
      requestTabSwitch(TAB_ORDER[n - 1]);
    };
    window.addEventListener('keydown', onTabKey);
    return () => window.removeEventListener('keydown', onTabKey);
  }, [requestTabSwitch]);

  const requestTabPopout = useCallback((tab: AppTabId) => {
    togglePopout(tab);
  }, [togglePopout]);

  const tabLabels: Record<string, string> = {
    breakdown: 'Breakdown', schedule: 'Schedule', calendar: 'Calendar',
    design: 'Design', rules: 'Rules', reports: 'Reports', production: 'Production', budget: 'Budget',
  };

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      e.preventDefault();
    };
    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, []);

  useEffect(() => {
    const notice = consumeLegacyMigrationNotice();
    if (notice) {
      dialog.alert({
        title: 'Legacy Project Converted',
        message: `This project was created before the daybreak system and has been automatically converted. ${notice.versionCount} version(s) across ${notice.dayCount} production day(s) were migrated. Some scheduling details may need review.`,
      });
    }
  }, [consumeLegacyMigrationNotice, dialog, currentProjectId]);

  const handleOpenSheet = useCallback((rowIndex: number) => {
    setBrSubTab('sheet');
    setBrSheetIdx(rowIndex);
    if (!poppedOutTabs.has('breakdown')) go({ tab: 'breakdown', sub: 'sheet', sheetIndex: rowIndex });
  }, [poppedOutTabs, go]);

  /** Phone-portrait header (roadmap 267): the Sheet tab opens the SceneSheet
   *  surface at its last sheet index (no one-shot target). */
  const handleOpenSheetTab = useCallback(() => go({ tab: 'breakdown', sub: 'sheet' }), [go]);

  const handleOpenScene = useCallback((sceneId: string) => {
    const idx = state.present.scenes.findIndex(s => s.id === sceneId);
    if (idx >= 0) {
      setBrSubTab('sheet');
      setBrSheetIdx(idx);
      if (!poppedOutTabs.has('breakdown')) go({ tab: 'breakdown', sub: 'sheet', sheetIndex: idx });
    }
  }, [state.present.scenes, poppedOutTabs, go]);

  const handleOpenScheduleAtScene = useCallback((sceneId: string) => {
    setScheduleTargetScene(sceneId);
    if (!poppedOutTabs.has('schedule')) go({ tab: 'schedule', sceneId });
  }, [poppedOutTabs, go]);

  const handleOpenDayManager = useCallback((sectionIndex: number) => {
    setDayManagerTarget(sectionIndex);
    setProdSubTab('days');
    setProdViews(p => ({ ...p, days: 'manager' }));
    if (!poppedOutTabs.has('production')) go({ tab: 'production', sub: 'days', mode: 'manager', daySection: sectionIndex });
  }, [poppedOutTabs, go]);

  const [poppedOutDays, setPoppedOutDays] = useState<Set<number>>(new Set());
  const popoutDayWindowsRef = useRef<Map<number, Window>>(new Map());

  const handlePopOutDay = useCallback((day: DayView) => {
    if (IS_COARSE) return;
    const idx = day.sectionIndex;
    if (poppedOutDays.has(idx)) return;
    const { left, top } = cascadePosition();
    const w = window.open('', `popout_day_${idx}`, `width=1200,height=800,left=${left},top=${top}`);
    if (!w) return;
    popoutDayWindowsRef.current.set(idx, w);
    setPoppedOutDays(prev => new Set(prev).add(idx));
  }, [poppedOutDays]);

  const closePopoutDay = useCallback((idx: number) => {
    setPoppedOutDays(prev => {
      const next = new Set(prev);
      next.delete(idx);
      return next;
    });
    popoutDayWindowsRef.current.delete(idx);
  }, []);

  const handleOpenSheetInPopout = useCallback((rowIndex: number) => {
    if (IS_COARSE) return;
    setBrSubTab('sheet');
    setBrSheetIdx(rowIndex);
    if (!poppedOutTabs.has('breakdown')) togglePopout('breakdown');
  }, [poppedOutTabs]);

  const handleOpenSceneInPopout = useCallback((sceneId: string) => {
    if (IS_COARSE) return;
    const idx = state.present.scenes.findIndex(s => s.id === sceneId);
    if (idx >= 0) {
      setBrSubTab('sheet');
      setBrSheetIdx(idx);
      if (!poppedOutTabs.has('breakdown')) togglePopout('breakdown');
    }
  }, [state.present.scenes, poppedOutTabs]);

  const handleOpenScheduleInPopout = useCallback((sceneId: string) => {
    if (IS_COARSE) return;
    setScheduleTargetScene(sceneId);
    if (!poppedOutTabs.has('schedule')) togglePopout('schedule');
  }, [poppedOutTabs]);

  const handleClearScheduleTarget = useCallback(() => setScheduleTargetScene(null), []);

  const [poppedOutSubTabs, setPoppedOutSubTabs] = useState<Record<string, Set<string>>>({});
  const popoutSubWindowsRef = useRef<Map<string, Window>>(new Map());

  const toggleSubPopout = (parentId: string, subTabId: string) => {
    const isPopped = poppedOutSubTabs[parentId]?.has(subTabId);
    if (isPopped) {
      const winKey = `sub_${parentId}_${subTabId}`;
      const w = popoutSubWindowsRef.current.get(winKey);
      if (w && !w.closed) w.close();
      popoutSubWindowsRef.current.delete(winKey);
      setPoppedOutSubTabs(prev => {
        const next = { ...prev };
        const s = new Set(prev[parentId] || []);
        s.delete(subTabId);
        next[parentId] = s;
        return next;
      });
    } else {
      const { left, top } = cascadePosition();
      const winKey = `sub_${parentId}_${subTabId}`;
      const w = window.open('', winKey, `width=1200,height=800,left=${left},top=${top}`);
      if (!w) return;
      popoutSubWindowsRef.current.set(winKey, w);
      const newSet = new Set(poppedOutSubTabs[parentId] || []);
      newSet.add(subTabId);
      setPoppedOutSubTabs(prev => ({ ...prev, [parentId]: newSet }));
      if (parentId === 'breakdown' && brSubTab === subTabId) {
        const nextTab = ['sheet', 'script', 'elements', 'glide'].find(t => t !== subTabId && !newSet.has(t));
        if (nextTab) setBrSubTab(nextTab as any);
      } else if (parentId === 'design' && designSubTab === subTabId) {
        const nextTab = ['ribbons', 'colors', 'designer'].find(t => t !== subTabId && !newSet.has(t));
        if (nextTab) setDesignSubTab(nextTab as any);
      } else if (parentId === 'reports' && reportsSubTab === subTabId) {
        const nextTab = ['doods', 'elementBreakdown'].find(t => t !== subTabId && !newSet.has(t));
        if (nextTab) setReportsSubTab(nextTab as any);
      } else if (parentId === 'production' && prodSubTab === subTabId) {
        const nextTab = ['days', 'crew', 'locations'].find(t => t !== subTabId && !newSet.has(t));
        if (nextTab) setProdSubTab(nextTab as any);
      }
    }
  };

  const closeSubPopout = (parentId: string, subTabId: string) => {
    setPoppedOutSubTabs(prev => {
      const next = { ...prev };
      const s = new Set(prev[parentId] || []);
      s.delete(subTabId);
      next[parentId] = s;
      return next;
    });
    popoutSubWindowsRef.current.delete(`sub_${parentId}_${subTabId}`);
  };

  const wasOfflineRef = useRef(false);
  const [retryingConnection, setRetryingConnection] = useState(false);

  useEffect(() => {
    if (readOnly) {
      setShowOfflineModal(true);
      setShowRestoredBanner(false);
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setShowOfflineModal(false);
      setShowRestoredBanner(true);
      const timer = setTimeout(() => setShowRestoredBanner(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [readOnly]);

  const handleRetryConnection = useCallback(async () => {
    if (retryingConnection) return;
    setRetryingConnection(true);
    const started = Date.now();
    try {
      await retryConnectivity();
    } finally {
      const elapsed = Date.now() - started;
      const remaining = Math.max(0, 1000 - elapsed);
      setTimeout(() => setRetryingConnection(false), remaining);
    }
  }, [retryConnectivity, retryingConnection]);

  useEffect(() => {
    setShowProjectManager(false);
    setShowAccountModal(false);
    setShowSharing(false);
    setShowPrintDialog(false);
    setShowDoodDialog(false);
    setShowBreakdownSheetDialog(false);
    setShowElementBreakdownDialog(false);
    setPrintDialogCategory(undefined);
    setShowTrash(false);
    setShowRestoreModal(null);
    setPendingImport(null);
    setPrintOptions(null);
    setDoodOptions(null);
    setBreakdownSheetOptions(null);
    setElementBreakdownOptions(null);
    popoutWindowsRef.current.forEach(w => { if (!w.closed) w.close(); });
    popoutWindowsRef.current.clear();
    setPoppedOutTabs(new Set());
    popoutSubWindowsRef.current.forEach(w => { if (!w.closed) w.close(); });
    popoutSubWindowsRef.current.clear();
    setPoppedOutSubTabs({});
  }, [currentProjectId]);

  const [showProjectManager, setShowProjectManager] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showSharing, setShowSharing] = useState(false);
  const [showVersionsMenu, setShowVersionsMenu] = useState(false);
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [showDoodDialog, setShowDoodDialog] = useState(false);
  const [showBreakdownSheetDialog, setShowBreakdownSheetDialog] = useState(false);
  const [showElementBreakdownDialog, setShowElementBreakdownDialog] = useState(false);
  const [printDialogCategory, setPrintDialogCategory] = useState<string | undefined>(undefined);
  const [pendingImport, setPendingImport] = useState<{ result: ImportResult; fileName: string } | null>(null);
  const [pendingScriptUpdate, setPendingScriptUpdate] = useState<{ result: ImportResult; fileName: string } | null>(null);
  const [cutTarget, setCutTarget] = useState<{ sceneId: string; splitIndex?: number } | null>(null);
  const handleCutScene = useCallback((sceneId: string, splitIndex?: number) => setCutTarget({ sceneId, splitIndex }), []);
  const [pendingNewProjectScript, setPendingNewProjectScript] = useState<{ result: ImportResult; fileName: string } | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const updateScriptFileRef = useRef<HTMLInputElement>(null);
  const newProjectFileRef = useRef<HTMLInputElement>(null);

  const parseAppendableFile = useCallback(async (file: File): Promise<ImportResult> => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'fdx') return parseFDX(file, knownDayNightPhrases(state.present));
    if (ext === 'csv') return parseCSV(file, state.present.castMembers || [], state.present.customCategories || [], state.present.categoryLabels || {});
    return parseFountain(file, knownDayNightPhrases(state.present));
  }, [state.present.castMembers, state.present.customCategories, state.present.categoryLabels]);

  const handleImportFile = useCallback(async (file: File) => {
    try {
      setPendingImport({ result: await parseAppendableFile(file), fileName: file.name });
    } catch (e: any) {
      dialog.alert({ title: 'Import Error', message: formatDriveError(e, e?.message || 'Failed to parse file') });
    }
  }, [dialog, parseAppendableFile]);

  const handleUpdateScriptFile = useCallback(async (file: File) => {
    try {
      setPendingScriptUpdate({ result: await parseAppendableFile(file), fileName: file.name });
    } catch (e: any) {
      dialog.alert({ title: 'Update Error', message: formatDriveError(e, e?.message || 'Failed to parse file') });
    }
  }, [dialog, parseAppendableFile]);
  const [showFileMenu, setShowFileMenu] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [subHeaderTargets, setSubHeaderTargets] = useState<Record<string, HTMLElement | null>>({});
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; tabId: AppTabId } | null>(null);
  const [reportSidebarCollapsed, setReportSidebarCollapsed] = useState<Record<string, boolean>>({});
  const [printOptions, setPrintOptions] = useState<PrintOptions | null>(null);
  const [doodOptions, setDoodOptions] = useState<DoodOptions | null>(null);
  const [breakdownSheetOptions, setBreakdownSheetOptions] = useState<BreakdownSheetOptions | null>(null);
  const [elementBreakdownOptions, setElementBreakdownOptions] = useState<ElementBreakdownOptions | null>(null);
  const [reportPrint, setReportPrint] = useState<{
    design: ReportDesign;
    project: Project;
    version: ScheduleVersion;
    calendarVersion: CalendarVersion;
    daybreak: ReportDaybreakData;
    scopeFilter?: ReportScopeFilter;
    printOptions?: ReportPrintOptions;
    callSheetBlocks?: ReportBlock[];
    dialogOrigin?: boolean;
  } | null>(null);
  // ReportPrint measures content and paginates in a layout effect; it signals
  // readiness so window.print() never fires against un-paginated content
  // (slow iPads/iPhone).
  const [reportPrintReady, setReportPrintReady] = useState(false);
  const [reportPrintIssue, setReportPrintIssue] = useState<string | null>(null);
  const reportPrintHostRef = useRef<HTMLDivElement>(null);
  // Reports-designer Print hand-off. `daySectionIndex` rides along for a
  // day-scoped design so the dialog preselects the designer's picked day
  // (roadmap 198).
  const [customReportPrint, setCustomReportPrint] = useState<{
    design: ReportDesign;
    daySectionIndex?: number;
    draft?: ReportPrintDraft;
    notice?: string;
  } | null>(null);
  const customReportPrintRef = useRef(customReportPrint);
  customReportPrintRef.current = customReportPrint;
  const [showTrash, setShowTrash] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [showViolet, setShowViolet] = useState(false);
  const [violetReturning, setVioletReturning] = useState(false);
  const violetFlightSeqRef = useRef(0);
  const violetFlightCancelRef = useRef<(() => void) | null>(null);
  const violetClosingRef = useRef(false);
  const cancelVioletFlight = useCallback(() => {
    violetFlightSeqRef.current++;
    violetFlightCancelRef.current?.();
    violetFlightCancelRef.current = null;
    violetClosingRef.current = false;
  }, []);
  /** The modal grows radially out of the toolbar portrait while the portrait
   *  itself glides to the modal header icon; closing shrinks it back into the
   *  same toolbar point. Both halves share one duration + easing curve. */
  const openViolet = useCallback((origin: DOMRect | null) => {
    cancelVioletFlight();
    setVioletReturning(false);
    setShowViolet(true);
    if (!origin || origin.width <= 0 || origin.height <= 0 || !violetMotionOn()) return;
    const from = { left: origin.left, top: origin.top, width: origin.width, height: origin.height };
    const seq = violetFlightSeqRef.current;
    requestAnimationFrame(() => {
      if (seq !== violetFlightSeqRef.current) return;
      const dialog = document.querySelector<HTMLElement>('.ui-modal:has(.violet-thread)');
      const target = document.querySelector<SVGElement>('[data-violet-modal-portrait] .violet-portrait');
      const to = violetBox(target);
      if (!dialog || !target || !to) return;
      const rect = dialog.getBoundingClientRect();
      const overlay = dialog.previousElementSibling instanceof HTMLElement
        && dialog.previousElementSibling.classList.contains('ui-modal-overlay') ? dialog.previousElementSibling : null;
      target.style.visibility = 'hidden';
      dialog.style.transformOrigin = `${from.left + from.width / 2 - rect.left}px ${from.top + from.height / 2 - rect.top}px`;
      const grow = dialog.animate([
        { transform: 'scale(.14)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ], { duration: PORTRAIT_FLIGHT_MS, easing: PORTRAIT_EASE_IN, fill: 'both' });
      const dim = overlay?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out', fill: 'both' });
      const finishOpen = () => {
        grow.cancel();
        dim?.cancel();
        dialog.style.transformOrigin = '';
        if (target.isConnected) target.style.visibility = '';
        violetFlightCancelRef.current = null;
      };
      let ghost: (() => void) | null = null;
      ghost = flyVioletPortrait({
        from, to, svg: target, size: Math.max(from.width, to.width),
        easing: PORTRAIT_EASE_IN, onLand: finishOpen,
      });
      violetFlightCancelRef.current = () => {
        ghost?.();
        grow.cancel();
        dim?.cancel();
        dialog.style.transformOrigin = '';
        if (target.isConnected) target.style.visibility = '';
      };
    });
  }, [cancelVioletFlight]);
  const closeViolet = useCallback(() => {
    if (violetClosingRef.current) return;
    cancelVioletFlight();
    const dialog = document.querySelector<HTMLElement>('.ui-modal:has(.violet-thread)');
    const target = document.querySelector<SVGElement>('[data-violet-modal-portrait] .violet-portrait');
    const launcherSvg = document.querySelector<SVGElement>('[data-violet-launcher-icon] .violet-portrait');
    const from = violetBox(target);
    const to = violetBox(launcherSvg);
    if (!dialog || !target || !from || !to || !launcherSvg || !violetMotionOn()) {
      setShowViolet(false);
      setVioletReturning(false);
      return;
    }
    violetClosingRef.current = true;
    setVioletReturning(true);
    dialog.style.pointerEvents = 'none';
    target.style.visibility = 'hidden';
    const rect = dialog.getBoundingClientRect();
    const overlay = dialog.previousElementSibling instanceof HTMLElement
      && dialog.previousElementSibling.classList.contains('ui-modal-overlay') ? dialog.previousElementSibling : null;
    dialog.style.transformOrigin = `${to.left + to.width / 2 - rect.left}px ${to.top + to.height / 2 - rect.top}px`;
    const shrink = dialog.animate([
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.14)', opacity: 0 },
    ], { duration: PORTRAIT_FLIGHT_MS, easing: PORTRAIT_EASE_OUT, fill: 'both' });
    const undim = overlay?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PORTRAIT_FLIGHT_MS, easing: PORTRAIT_EASE_OUT, fill: 'both' });
    const finishClose = () => {
      if (!violetClosingRef.current) return;
      violetClosingRef.current = false;
      violetFlightCancelRef.current = null;
      // Leave the filled animations in place until React removes the dialog,
      // so nothing flashes back to visible/opaque for a frame.
      setShowViolet(false);
      setVioletReturning(false);
    };
    let ghost: (() => void) | null = null;
    ghost = flyVioletPortrait({
      from, to, svg: launcherSvg, size: Math.max(from.width, to.width),
      easing: PORTRAIT_EASE_OUT, onLand: finishClose,
    });
    violetFlightCancelRef.current = () => {
      if (!violetClosingRef.current) return;
      ghost?.();
      shrink.cancel();
      undim?.cancel();
      dialog.style.transformOrigin = '';
      dialog.style.pointerEvents = '';
      setShowViolet(false);
      setVioletReturning(false);
    };
  }, [cancelVioletFlight]);
  useEffect(() => () => {
    violetFlightSeqRef.current++;
    violetFlightCancelRef.current?.();
    violetFlightCancelRef.current = null;
    violetClosingRef.current = false;
  }, []);
  const [violetSeed, setVioletSeed] = useState<{ text: string; nonce: number } | null>(null);
  const [helpTarget, setHelpTarget] = useState<HelpOpenTarget | null>(null);
  const [showHelpSearch, setShowHelpSearch] = useState(false);
  const [formulaReference, setFormulaReference] = useState<{ query: string; nonce: number } | null>(null);
  const referenceFormulaEntries = useMemo(() => buildFormulaBook({ linkQty: { offer: true } }), []);
  const openHelpHit = useCallback((hit: HelpSearchHit) => {
    setShowHelpSearch(false);
    if (hit.kind === 'formula') {
      setFormulaReference({ query: hit.title, nonce: Date.now() });
      return;
    }
    if (hit.kind === 'wiki') {
      setShowViolet(true);
      setVioletSeed({ text: hit.title, nonce: Date.now() });
      return;
    }
    let modal: HelpOpenTarget['modal'];
    if (hit.modal === 'Calendar' || hit.modal === 'Budget') modal = hit.modal;
    else if (hit.modal === 'Reports') {
      modal = activeTab === 'calendar' ? 'Calendar' : activeTab === 'budget' ? 'Budget' : 'Schedule';
    } else modal = 'Schedule';
    const targetTab: AppTabId = modal === 'Calendar' ? 'calendar' : modal === 'Budget' ? 'budget' : 'schedule';
    if (activeTab !== targetTab) go({ tab: targetTab });
    setHelpTarget({ modal, tab: hit.tab, title: hit.title, body: hit.body, nonce: Date.now() });
  }, [activeTab, go]);
  const [showRestoreModal, setShowRestoreModal] = useState<{ entries: ProjectIndexEntry[]; projects: { id: string; data: string }[] } | null>(null);
  const driveCtx = useGoogleAuth();
  const topTabContainerRef = useRef<HTMLDivElement>(null);
  const [tabScrollMask, setTabScrollMask] = useState('none');
  const checkTabScroll = useCallback(() => {
    const el = topTabContainerRef.current;
    if (!el) return;
    const atLeft = el.scrollLeft <= 2;
    const atRight = el.scrollLeft >= el.scrollWidth - el.clientWidth - 2;
    if (atLeft && atRight) setTabScrollMask('none');
    else if (atLeft) setTabScrollMask('linear-gradient(to left, transparent, black 12px)');
    else if (atRight) setTabScrollMask('linear-gradient(to right, transparent, black 12px)');
    else setTabScrollMask('linear-gradient(to right, transparent, black 12px, black calc(100% - 12px), transparent)');
  }, []);
  useEffect(() => {
    checkTabScroll();
    window.addEventListener('resize', checkTabScroll);
    return () => window.removeEventListener('resize', checkTabScroll);
  }, [checkTabScroll]);
  const project = state.present;
  const version = project.versions.find(v => v.id === project.activeVersionId);
  const { sections, computedRows } = useDaybreakSections();
  // Client-side PDF export: rendered off-screen, never in the app's visible
  // print view. One job runs from preparation through cleanup; its status
  // panel stays in the current screen.
  const {
    feedback: reportExportFeedback,
    busy: reportExportBusy,
    renderJob: reportExportJob,
    exportHostRef: reportExportHostRef,
    startReportExport,
    markRenderReady,
    retryReportExport,
    dismissReportExportError,
  } = useReportPdfExport({
    project,
    version,
    calendarVersion: activeCalendarVersion,
    daybreak: { sections, computedRows },
  });

  const handledEmptyExportRef = useRef<ReportPdfExportJob | null>(null);
  useEffect(() => {
    const feedback = reportExportFeedback;
    if (!feedback || feedback.phase !== 'error' || (feedback.kind !== 'empty' && feedback.kind !== 'overflow')) return;
    const job = feedback.job;
    if (handledEmptyExportRef.current === job) return;
    handledEmptyExportRef.current = job;
    if (!job.dialogOrigin) return;
    if (customReportPrintRef.current) {
      // A newer dialog is already open — never remount or reset it.
      dismissReportExportError();
      return;
    }
    if (job.project.id !== project.id) return;
    if (!(project.reportDesigns || []).some(d => d.id === job.design.id)) return;
    dismissReportExportError();
    setReportPrintIssue(null);
    setCustomReportPrint({
      design: job.design,
      draft: reportPrintDraftFromOutput(job.scopeFilter, job.printOptions),
      notice: feedback.kind === 'overflow' ? feedback.detail : REPORT_NO_PAGES_NOTICE,
    });
  }, [reportExportFeedback, project, dismissReportExportError]);

  // ---- Content mirror (roadmap 263) -----------------------------------------
  // The header pill / nav state above is urgent (the pill must start moving on
  // the click frame); which SURFACE is mounted lags one painted frame behind
  // it so the click task never carries the mount — see `useLaggingValue`.
  // Data-only props (targets, indices, categories, popped-out sets) stay
  // urgent: they don't identify a surface, so they can't remount one.
  const contentView = useMemo(
    () => ({
      tab: activeTab,
      br: brSubTab,
      calendar: calendarSubTab,
      design: designSubTab,
      reports: reportsSubTab,
      budget: budgetSubTab,
      production: prodSubTab,
    }),
    [activeTab, brSubTab, calendarSubTab, designSubTab, reportsSubTab, budgetSubTab, prodSubTab],
  );
  const mountedView = useLaggingValue(contentView);
  // Settings close over an already mounted page. Remove the overlay in the
  // same commit as the kit's fade completes, or its dim returns for a frame.
  const closingSettings = mountedView.tab === activeTab && (
    (activeTab === 'budget' && mountedView.budget === 'library' && budgetSubTab !== 'library')
    || (activeTab === 'calendar' && mountedView.calendar === 'dayTypes' && calendarSubTab !== 'dayTypes')
  );
  const view = closingSettings ? contentView : mountedView;
  const activeVioletSubTab = activeTab === 'breakdown' ? brSubTab
    : activeTab === 'calendar' ? calendarSubTab
      : activeTab === 'design' ? designSubTab
        : activeTab === 'reports' ? reportsSubTab
          : activeTab === 'budget' ? budgetSubTab
            : activeTab === 'production' ? prodSubTab : undefined;
  const activeVioletSubMode = activeTab === 'production'
    ? (prodSubTab === 'days' ? prodViews.days : prodSubTab === 'crew' ? prodViews.crew : prodViews.locations)
    : undefined;
  // Production holds three independent manager/glide (and days/callsheet)
  // modes — each one swaps the mounted surface, so the whole record lags.
  const mountedProdViews = useLaggingValue(prodViews);

  // ---- Page title (audit MWG-07) --------------------------------------------
  // The SPA keeps `document.title` in step with the history place, the way a
  // multi-page app would: Safari's tabs and back/forward menu show where you
  // are, and a screen reader announces the page change. The place is read from
  // the canonical stack (navRef is written by `go`/popstate/route adoption
  // before the state update that re-runs this effect). The boot title returns
  // on unmount.
  useEffect(() => {
    const bootTitle = document.title;
    return () => { document.title = bootTitle; };
  }, []);
  useEffect(() => {
    if (currentProjectId === null) { document.title = 'Lemon Schedule'; return; }
    const place = currentPlace(navRef.current);
    const projectTitle = project.title?.trim();
    document.title = `${placeLabel(place)}${projectTitle ? ` · ${projectTitle}` : ''} — Lemon Schedule`;
  }, [currentProjectId, project.title, activeTab, brSubTab, calendarSubTab, designSubTab, reportsSubTab, budgetSubTab, prodSubTab, prodViews, dayManagerTab]);

  /** One page heading per surface: visually hidden (the design has no page
   *  title bar), but present for the document outline and AT navigation. */
  const pageHeading = `${placeLabel(currentPlace(navRef.current))}${project.title?.trim() ? ` · ${project.title.trim()}` : ''}`;

  const allReportCategoryKeys = useMemo(() => {
    const hidden = new Set(project.hiddenCategories || []);
    const keys: { key: string; isCustom: boolean }[] = [];
    for (const c of ELEMENT_CATEGORIES) {
      if (!hidden.has(c.key)) keys.push({ key: c.key, isCustom: false });
    }
    for (const c of project.customCategories || []) {
      if (!hidden.has(c.key)) keys.push({ key: c.key, isCustom: true });
    }
    return keys;
  }, [project.customCategories, project.hiddenCategories]);

  const noProject = currentProjectId === null;
  const currentProjectMeta = projectList.find(p => p.id === currentProjectId);
  // Drive-specific surfaces (offline sign-in copy, disconnect semantics) keep
  // their own signal; project-chrome colors come from `useProjectTheme()`.
  const isDriveProject = !!currentProjectMeta?.driveFileId;
  // Shared (Supabase) project — its read-only lock can come from a missing
  // Supabase SESSION, which is an auth issue, not connectivity: the banner
  // must say "sign in", never "No Internet Connection" (the 229 live-pass
  // report: a revoked session looked like an outage).
  const isOnlineProject = !!currentProjectMeta?.onlineId;

  // Surface agent-bridge failures as a dialog (once per failure episode) — the
  // File menu only shows the status dot. Skipped on the project-manager boot
  // screen (the bridge only matters with a project open).
  useEffect(() => {
    if (
      noProject ||
      !agentBridge.available ||
      !agentBridge.enabled ||
      agentBridge.status !== 'error' ||
      !agentBridge.error
    ) {
      if (!agentBridge.enabled || agentBridge.status === 'connected') {
        agentBridgeErrorShownRef.current = false;
      }
      return;
    }
    if (agentBridgeErrorShownRef.current) return;
    agentBridgeErrorShownRef.current = true;
    void dialog.alert({ title: 'Agent bridge', message: agentBridge.error });
  }, [noProject, agentBridge.available, agentBridge.enabled, agentBridge.status, agentBridge.error, dialog]);

  const storage = useStorage();
  const ctx = useProject();
  const importProjectFromData = ctx.importProjectFromData;

  // File menu "Import as new project" — projects AND screenplays
  // (.msd/.sex/.lemon/.json/fdx/fountain/csv) create a brand-new project, so
  // warn before switching.
  const handleNewProjectImport = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (newProjectFileRef.current) newProjectFileRef.current.value = '';
    if (!file) return;
    const ok = await dialog.confirm({
      title: 'Import as New Project',
      message: `"${file.name}" will be imported as a NEW project. Your current work stays saved — continue?`,
    });
    if (!ok) return;
    try {
      const parsed = await parseNewProjectFile(file);
      // Scripts get the shared review (rename, cast IDs, categories, heading
      // mapping) before a project is built; projects/schedules load directly.
      if (parsed.kind === 'project') {
        const importedId = await importProjectFromData(parsed.project);
        if (importedId === 'cancelled') return;
        if (!importedId) {
          await dialog.alert({
            title: 'Import Error',
            message: 'Could not save the imported project in this browser. Your current project is still open.',
          });
        }
      } else {
        setPendingNewProjectScript({ result: parsed.result, fileName: parsed.fileName });
      }
    } catch (err: any) {
      dialog.alert({ title: 'Import Error', message: err?.message || 'Failed to import file' });
    }
  }, [dialog, importProjectFromData]);

  // Long-press on rows opens the context menu; on marquee containers it
  // starts a transient marquee selection (gated by the marquee tool mode).
  const longPressGate = useCallback((target: HTMLElement) => {
    const inMarqueeToolZone = !!target.closest('[data-marquee-tool-only]');
    if (inMarqueeToolZone && getMarqueeMode() !== 'tool') return false;
    const inRow = !!target.closest('[data-row-id]');
    if (inMarqueeToolZone) {
      return !target.closest('button, input, select, textarea');
    }
    if (isInteractiveElement(target)) return false;
    return !(inRow && getMarqueeMode() !== 'tool');
  }, []);

  const handleLongPress = useCallback((target: HTMLElement, x: number, y: number) => {
    if (target.closest('[data-row-id]')) {
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 2,
        view: window,
      }));
    } else {
      setTransientMarquee(true);
    }
  }, []);

  useEffect(() => {
  if (printOptions) {
      const vNum = (version?.name?.match(/\d+/) || ['1'])[0].padStart(2, '0');
      const vName = `V${vNum}`;
      const title = (project.title || 'Schedule').replace(/[<>:"/\\|?*]/g, '');
      const parts = [title, vName];
      if (!printOptions.showTimes) parts.push('NoTimes');

      const allDaysSorted = [...new Set<number>((version?.rows || []).filter(r => r.containerId != null).map(r => r.containerId as number))].sort((a, b) => a - b);
      const dayToChrono = new Map(allDaysSorted.map((d, i) => [d, i + 1]));
      const selectedChronos = printOptions.selectedDays
        .map(d => dayToChrono.get(d) || d)
        .sort((a, b) => a - b);

      if (selectedChronos.length > 0 && selectedChronos.length < allDaysSorted.length) {
        const pad = (n: number) => String(n).padStart(2, '0');
        let consecutive = true;
        for (let i = 1; i < selectedChronos.length; i++) if (selectedChronos[i] !== selectedChronos[i - 1] + 1) { consecutive = false; break; }
        parts.push(consecutive && selectedChronos.length > 1
          ? `Days#${pad(selectedChronos[0])}-#${pad(selectedChronos[selectedChronos.length - 1])}`
          : `Day${selectedChronos.map(d => `#${pad(d)}`).join('')}`);
      }
      const fileName = parts.join('_');

      const oldTitle = document.title;
      document.title = fileName;
      const onAfterPrint = () => {
        document.title = oldTitle;
        setPrintOptions(null);
      };
      window.addEventListener('afterprint', onAfterPrint);
      setTimeout(() => window.print(), 200);
      return () => window.removeEventListener('afterprint', onAfterPrint);
    }
  }, [printOptions, project.title, version?.name]);

  useEffect(() => {
    if (!reportPrint || !reportPrintReady) return;
    const printRoot = reportPrintHostRef.current?.querySelector<HTMLElement>('.report-root') ?? null;
    const actualPages = printRoot?.querySelectorAll('.report-page').length ?? 0;
    const overflow = printRoot && actualPages > 0 ? findReportPageOverflow(printRoot) : null;
    const issueNotice = actualPages === 0
      ? REPORT_NO_PAGES_NOTICE
      : overflow ? reportPageOverflowMessage(overflow.page) : '';
    if (issueNotice) {
      const fromDialog = !!reportPrint.dialogOrigin;
      const designExists = !fromDialog || (project.reportDesigns || []).some(d => d.id === reportPrint.design.id);
      const canRestoreDialog = fromDialog && reportPrint.project.id === project.id && designExists && !customReportPrintRef.current;
      setReportPrintReady(false);
      setReportPrint(null);
      if (canRestoreDialog) {
        setReportPrintIssue(null);
        setCustomReportPrint({
          design: reportPrint.design,
          draft: reportPrintDraftFromOutput(reportPrint.scopeFilter, reportPrint.printOptions),
          notice: issueNotice,
        });
      } else {
        setReportPrintIssue(issueNotice);
      }
      return;
    }
    const fileName = reportOutputBaseName({
      projectTitle: reportPrint.project.title,
      designName: reportPrint.design.name,
      scopeFilter: reportPrint.scopeFilter,
      daybreak: reportPrint.daybreak,
    });
    const oldTitle = document.title;
    document.title = fileName;
    const onAfterPrint = () => {
      document.title = oldTitle;
      setReportPrint(null);
      setReportPrintReady(false);
    };
    window.addEventListener('afterprint', onAfterPrint);
    const printTimer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(printTimer);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, [reportPrint, reportPrintReady]);

  useEffect(() => {
    if (!doodOptions) return;
    const title = (project.title || 'Schedule').replace(/[<>:"/\\|?*]/g, '');
    const fileName = `${title}_DOOD`;
    const oldTitle = document.title;
    document.title = fileName;
    const onAfterPrint = () => {
      document.title = oldTitle;
      setDoodOptions(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    setTimeout(() => window.print(), 200);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, [doodOptions, project.title]);

  useEffect(() => { if (!breakdownSheetOptions) return; const onAP = () => setBreakdownSheetOptions(null); window.addEventListener('afterprint', onAP); setTimeout(() => window.print(), 200); return () => window.removeEventListener('afterprint', onAP); }, [breakdownSheetOptions]);
  useEffect(() => { if (!elementBreakdownOptions) return; const onAP = () => setElementBreakdownOptions(null); window.addEventListener('afterprint', onAP); setTimeout(() => window.print(), 200); return () => window.removeEventListener('afterprint', onAP); }, [elementBreakdownOptions]);

  useEffect(() => {
    registerPostSaveHandler(storage.handle && currentProjectId ? async (project: Project) => {
      try {
        await writeProjectToFolder(storage.handle!, project);
        storage.setStatus('saved');
      } catch (e: any) {
        const msg = e?.message || 'Save failed';
        const isPerm = /permission/i.test(msg);
        storage.setStatus(isPerm ? 'no-permission' : 'error', msg);
      }
    } : null);
  }, [storage.handle, currentProjectId, registerPostSaveHandler]);

  if (doodOptions) {
    const elementIds = doodOptions.elementIds || doodOptions.castIds;
    const category = doodOptions.selectedCategory || 'cast';
    return (
      <div>
        <Dood
          title={project.title || 'Production Schedule'}
          scenes={project.scenes}
          scheduleRows={version?.rows || []}
          productionStart={activeCalendarVersion?.productionStart}
          nonShootDates={activeCalendarVersion?.nonShootDates}
          castMembers={project.castMembers || []}
          breakdownElements={project.breakdownElements}
          elementIds={elementIds}
          dayInts={doodOptions.dayInts}
          includeNonShooting={doodOptions.includeNonShooting}
          showTotals={doodOptions.showTotals}
          category={category}
          dayTypes={project.dayTypes}
          customCategories={project.customCategories}
        />
      </div>
    );
  }

  if (breakdownSheetOptions) {
    return (
      <div>
        <BreakdownSheet
          title={project.title || 'Production Schedule'}
          scenes={project.scenes}
          rows={version?.rows || []}
          castMembers={project.castMembers || []}
          breakdownElements={project.breakdownElements}
          customCategories={project.customCategories || []}
          sortOrder={breakdownSheetOptions.sortOrder}
          sceneIds={breakdownSheetOptions.sceneIds}
          hiddenCategories={project.hiddenCategories || []}
        />
      </div>
    );
  }

  if (elementBreakdownOptions) {
    return (
      <div>
        <ElementBreakdown
          title={project.title || 'Production Schedule'}
          scenes={project.scenes}
          rows={version?.rows || []}
          productionStart={activeCalendarVersion?.productionStart}
          nonShootDates={activeCalendarVersion?.nonShootDates}
          castMembers={project.castMembers || []}
          breakdownElements={project.breakdownElements}
          customCategories={project.customCategories || []}
          category={elementBreakdownOptions.category}
        />
      </div>
    );
  }

  if (reportPrint) {
    return (
      <div ref={reportPrintHostRef}>
        <ReportPrint project={reportPrint.project} version={reportPrint.version} calendarVersion={reportPrint.calendarVersion} design={reportPrint.design} daybreak={reportPrint.daybreak} scopeFilter={reportPrint.scopeFilter} printOptions={reportPrint.printOptions} callSheetBlocks={reportPrint.callSheetBlocks} onReady={() => setReportPrintReady(true)} />
      </div>
    );
  }

  if (printOptions) {
    const vName = version?.name?.replace(/^v/, '').split(' -')[0] || version?.name?.split(' ')[0] || version?.name || '';
    const title = (project.title || 'Schedule').replace(/[<>:"/\\|?*]/g, '');
    const times = printOptions.showTimes ? 'Timed' : 'NoTimes';
    const days = printOptions.selectedDays.length === 0 ? 'None'
      : printOptions.selectedDays.length === 1 ? `Day${printOptions.selectedDays[0]}`
      : `Days${printOptions.selectedDays.length}`;
    const fileName = `${title}_${vName}_${times}_${days}`;
    return (
      <div>
        <PrintSchedule project={project} showTimes={printOptions.showTimes} showDurations={printOptions.showDurations} showCastList={printOptions.showCastList} showExportDate={printOptions.showExportDate} showPageNumbers={printOptions.showPageNumbers} selectedDays={printOptions.selectedDays} includeStatusDays={printOptions.includeStatusDays} fileName={fileName} ribbon={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.rows : undefined} colWidths={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.colWidths : undefined} cellPaddingV={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.cellPaddingV : undefined} cellPaddingH={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.cellPaddingH : undefined} textSize={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.textSize : undefined} edgePadding={printOptions.selectedRibbonId ? project.ribbonDesigns.find(d => d.id === printOptions.selectedRibbonId)?.edgePadding : undefined} cellBorders={printOptions.cellBorders} viewMode={printOptions.viewMode} />
      </div>
    );
  }

  if (noProject) {
    return (
      <>
        <ProjectManagerBoot onOpenAccount={() => setShowAccountModal(true)} />
        <AccountModal open={showAccountModal} onClose={() => setShowAccountModal(false)} />
        <PasswordRecoveryModal />
      </>
    );
  }

  const handleExportJSON = () => {
    exportProjectData(JSON.stringify(project), project.title || 'Export');
  };

  // Custom report print: prefetch sun/weather for every shoot day BEFORE the
  // print state is set (window.print() fires 200ms later) so {{weather}} /
  // {{sunrise}} / {{sunset}} never print empty. Best-effort — a network miss
  // just leaves the fields as "—".
  const handleReportPrint = async (
    design: ReportDesign,
    scopeFilter?: ReportScopeFilter,
    printOptions?: ReportPrintOptions,
    callSheetBlocks?: ReportBlock[],
    snapshot?: {
      project: Project;
      version: ScheduleVersion;
      calendarVersion: CalendarVersion;
      daybreak: ReportDaybreakData;
    },
    dialogOrigin?: boolean,
  ) => {
    const printProject = snapshot?.project ?? project;
    const printVersion = snapshot?.version ?? version;
    const printCalendar = snapshot?.calendarVersion ?? activeCalendarVersion;
    const printDaybreak = snapshot?.daybreak ?? { sections, computedRows };
    if (!printVersion || !printCalendar) return;
    try {
      await prepareSunWeatherForDesign(printProject, printVersion, printCalendar, printDaybreak, design);
    } catch { /* best-effort */ }
    setReportPrintIssue(null);
    setReportPrintReady(false);
    setReportPrint({
      design,
      project: printProject,
      version: printVersion,
      calendarVersion: printCalendar,
      daybreak: printDaybreak,
      scopeFilter,
      printOptions,
      callSheetBlocks,
      dialogOrigin,
    });
  };

  /** Error-panel Print…: same snapshot job scope/orientation through the native print path. */
  const handleReportExportPrintFallback = () => {
    const feedback = reportExportFeedback;
    if (!feedback || feedback.phase !== 'error' || feedback.kind === 'empty' || feedback.kind === 'overflow') return;
    const job = feedback.job;
    dismissReportExportError();
    void handleReportPrint(job.design, job.scopeFilter, job.printOptions, job.callSheetBlocks, job, job.dialogOrigin);
  };

  const handleExportCSV = () => {
    exportBreakdownCSV(project);
  };

  const handleExportSex = () => {
    exportSexFile(project, state.present?.title || 'schedule');
  };

  const handleToggleAgentBridge = () => {
    if (!agentBridge.available) return;
    if (agentBridge.enabled) {
      agentBridge.disable();
      return;
    }
    if (isWarningSuppressed(AGENT_BRIDGE_HELP_SUPPRESS_KEY)) {
      agentBridge.enable();
      return;
    }
    setShowAgentBridgeHelp(true);
  };

  return (
    <LongPressMenuProvider
      targetSelector="[data-row-id], [data-marquee-container]"
      longPressMs={750}
      shouldStartLongPress={longPressGate}
      onLongPress={handleLongPress}
    >
    <>
    {/* Phone (roadmap 267): the shell uses the REAL screen height (`--app-h`,
        set by the effect below — viewport units stop at Safari's paint
        ceiling, WebKit 301108) and stays in FLOW so its paint bleeds past the
        layout viewport into Safari's bottom band — `position: fixed` was
        tried and KILLS the bleed (iOS clips fixed paint at the inner
        viewport, roadmap 273). `pt-safe` pads the content below the status
        bar while the header background stays full-bleed. Horizontal safe
        areas live on the header/PageToolbar CONTENT (landscape island), not
        on the shell, so bars keep the full width. The html/body/#root clip
        that used to cut everything at the toolbar is gone (index.css).
        iPad/desktop (roadmap 273): `h-full` of the `height: 100%` chain — the
        real layout viewport; NEVER `h-screen` here (`100vh` is the large
        viewport on iPad Safari — its leftover document range was a drag
        surface). The flow shell's phone range is neutralised behaviourally:
        `useBlockPagePan` blocks non-scroller drags, `overscroll-behavior:
        contain` stops chains, `useKeyboardEnsureVisible` snaps keyboard
        focus scrolls home — and NEVER pin document scroll with a JS
        scrollTop reset (it fights the finger mid-drag). */}
    <div className={`${phoneDevice ? 'h-(--app-h)' : 'h-full'} pt-safe bg-[var(--ui-panel-bg)] flex flex-col text-[13px] print:bg-white print:text-black overflow-hidden`} data-island={islandSide ?? undefined}>
      {showProjectManager && (
        <ProjectManager onClose={() => setShowProjectManager(false)} onOpenAccount={() => setShowAccountModal(true)} />
      )}

      <AccountModal open={showAccountModal} onClose={() => setShowAccountModal(false)} />
      <SharingModal open={showSharing} onClose={() => setShowSharing(false)} />
      <PasswordRecoveryModal />

      {showAgentBridgeHelp && (
        <AgentBridgeHelpModal
          onClose={() => setShowAgentBridgeHelp(false)}
          onConfirm={(remember) => {
            if (remember) suppressWarningFor24h(AGENT_BRIDGE_HELP_SUPPRESS_KEY);
            setShowAgentBridgeHelp(false);
            agentBridge.enable();
          }}
        />
      )}

      {showPrintDialog && <PrintDialog onPrint={(opts) => { setShowPrintDialog(false); setPrintOptions(opts); }} onClose={() => setShowPrintDialog(false)} />}
      {showDoodDialog && <DoodDialog selectedCategory={printDialogCategory} onPrint={(opts) => { setShowDoodDialog(false); setPrintDialogCategory(undefined); setDoodOptions(opts); }} onClose={() => { setShowDoodDialog(false); setPrintDialogCategory(undefined); }} />}
      {showBreakdownSheetDialog && <BreakdownSheetDialog onPrint={(opts) => { setShowBreakdownSheetDialog(false); setBreakdownSheetOptions(opts); }} onClose={() => setShowBreakdownSheetDialog(false)} />}
      {showElementBreakdownDialog && <ElementBreakdownDialog selectedCategory={printDialogCategory} onPrint={(opts) => { setShowElementBreakdownDialog(false); setPrintDialogCategory(undefined); setElementBreakdownOptions(opts); }} onClose={() => { setShowElementBreakdownDialog(false); setPrintDialogCategory(undefined); }} />}
      {reportExportJob && (
        <div key={reportExportJob.runId} ref={reportExportHostRef} aria-hidden style={{ position: 'fixed', left: -100000, top: 0, width: 1400, pointerEvents: 'none' }}>
          <ReportPrint project={reportExportJob.project} version={reportExportJob.version} calendarVersion={reportExportJob.calendarVersion} design={reportExportJob.design} daybreak={reportExportJob.daybreak} scopeFilter={reportExportJob.scopeFilter} printOptions={reportExportJob.printOptions} callSheetBlocks={reportExportJob.callSheetBlocks} onReady={() => markRenderReady(reportExportJob.runId)} />
        </div>
      )}
      <ReportOutputFeedback
        feedback={reportExportFeedback}
        printIssue={reportPrintIssue}
        onRetry={() => { retryReportExport(); }}
        onPrintFallback={handleReportExportPrintFallback}
        onDismissExport={dismissReportExportError}
        onDismissPrintIssue={() => setReportPrintIssue(null)}
      />
      {customReportPrint && (
        <ReportPrintDialog
          design={customReportPrint.design}
          initialDaySectionIndex={customReportPrint.daySectionIndex}
          initialDraft={customReportPrint.draft}
          initialNotice={customReportPrint.notice}
          pdfExportBusy={reportExportBusy}
          onPrint={(scopes, printOptions, budget) => {
            setCustomReportPrint(null);
            void handleReportPrint(customReportPrint.design, { scopes, budget }, printOptions, undefined, undefined, true);
          }}
          onExportPdf={(scopes, printOptions, budget) => {
            setCustomReportPrint(null);
            setReportPrintIssue(null);
            startReportExport(customReportPrint.design, { scopes, budget }, printOptions, undefined, true);
          }}
          onClose={() => setCustomReportPrint(null)}
        />
      )}
      {pendingImport && <ImportDialog initialResult={pendingImport.result} initialFileName={pendingImport.fileName} onClose={() => setPendingImport(null)} />}
      {pendingScriptUpdate && <ScriptUpdateModal result={pendingScriptUpdate.result} fileName={pendingScriptUpdate.fileName} onClose={() => setPendingScriptUpdate(null)} />}
      {cutTarget && <SceneCutModal sceneId={cutTarget.sceneId} initialSplitIndex={cutTarget.splitIndex} onClose={() => setCutTarget(null)} />}
      {pendingNewProjectScript && (
        <ImportDialog
          mode="new-project"
          initialResult={pendingNewProjectScript.result}
          initialFileName={pendingNewProjectScript.fileName}
          onCreateProject={async (p) => {
            const importedId = await importProjectFromData(p);
            if (importedId === 'cancelled') return false;
            if (importedId) return true;
            await dialog.alert({
              title: 'Import Error',
              message: 'Could not save the imported project in this browser. Your current project is still open.',
            });
            return false;
          }}
          onClose={() => setPendingNewProjectScript(null)}
        />
      )}
      <input ref={importFileRef} type="file" accept={pickerAccept('.csv,.fdx,.fountain,.txt')} onChange={e => { const f = e.target.files?.[0]; if (f) handleImportFile(f); if (importFileRef.current) importFileRef.current.value = ''; }} className="hidden" />
      <input ref={updateScriptFileRef} type="file" accept={pickerAccept('.csv,.fdx,.fountain,.txt')} onChange={e => { const f = e.target.files?.[0]; if (f) handleUpdateScriptFile(f); if (updateScriptFileRef.current) updateScriptFileRef.current.value = ''; }} className="hidden" />
      <input ref={newProjectFileRef} type="file" accept={pickerAccept(NEW_PROJECT_ACCEPT)} onChange={handleNewProjectImport} className="hidden" />

      <OfflineStatus
        readOnly={readOnly}
        isCloudProject={isDriveProject}
        isOnlineProject={isOnlineProject}
        isSignedIn={driveCtx.isSignedIn}
        needsReauth={driveCtx.needsReauth}
        isSupabaseSignedIn={!!sbAuth.account}
        onSignIn={() => driveCtx.signIn()}
        onSupabaseSignIn={() => setShowAccountModal(true)}
        onRetry={handleRetryConnection}
        retryingConnection={retryingConnection}
        showModal={showOfflineModal}
        setShowModal={setShowOfflineModal}
        showRestoredBanner={showRestoredBanner}
      />

      {/* HEADER */}
      <AppHeader
        activeTab={activeTab}
        setActiveTab={requestTabSwitch}
        togglePopout={requestTabPopout}
        onTabContextMenu={(e, tabId) => setTabContextMenu({ x: e.clientX, y: e.clientY, tabId })}
        onOpenProjectManager={() => setShowProjectManager(true)}
        onManageSharing={() => setShowSharing(true)}
        onImportClick={() => importFileRef.current?.click()}
        onImportNewProject={() => newProjectFileRef.current?.click()}
        onUpdateScript={() => updateScriptFileRef.current?.click()}
        onExportCSV={handleExportCSV}
        onExportJSON={handleExportJSON}
        onExportSex={handleExportSex}
        onPrintSchedule={() => setShowPrintDialog(true)}
        onPrintDood={() => setShowDoodDialog(true)}
        onPrintBreakdownSheet={() => setShowBreakdownSheetDialog(true)}
        onPrintReport={(design) => setCustomReportPrint({ design })}
        onShowTrash={() => setShowTrash(true)}
        onShowWhatsNew={() => setShowWhatsNew(true)}
        onOpenViolet={openViolet}
        violetOpen={showViolet}
        violetAway={showViolet || violetReturning}
        onSearchHelpSelect={openHelpHit}
        onOpenHelpSearch={() => setShowHelpSearch(true)}
        agentBridge={agentBridge}
        onToggleAgentBridge={handleToggleAgentBridge}
        driveCtx={driveCtx}
        closeProject={closeProject}
        createProject={async (title) => { await createProject(title); }}
        onOpenAccount={() => setShowAccountModal(true)}
        phone={phonePortrait ? { sheetActive: activeTab === 'breakdown' && brSubTab === 'sheet', onOpenSheet: handleOpenSheetTab } : null}
      />

      {/* POPOUT WINDOWS */}
      {poppedOutTabs.has('breakdown') && popoutWindowsRef.current.get('breakdown') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Breakdown`} win={popoutWindowsRef.current.get('breakdown')!} onClose={() => closePopout('breakdown')} tabName="Breakdown" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)}>
          <BreakdownTab subTab={brSubTab} onSubTabChange={setBrSubTab} savedCat={brCategory} onCategoryChange={setBrCategory} savedSheetIdx={brSheetIdx} onSheetIdxChange={setBrSheetIdx} onOpenSheet={handleOpenSheet} onOpenSchedule={handleOpenScheduleAtScene} onOpenSheetInPopout={handleOpenSheetInPopout} onOpenScheduleInPopout={handleOpenScheduleInPopout} poppedOutSubTabs={poppedOutSubTabs.breakdown || new Set()} onToggleSubPopout={(id) => toggleSubPopout('breakdown', id)} onCloseSubPopout={(id) => closeSubPopout('breakdown', id)} onUpdateScript={() => updateScriptFileRef.current?.click()} onCutScene={handleCutScene} />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('schedule') && popoutWindowsRef.current.get('schedule') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Schedule`} win={popoutWindowsRef.current.get('schedule')!} onClose={() => closePopout('schedule')} tabName="Schedule" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)}>
          <ScheduleTab onOpenScene={handleOpenScene} onOpenSceneInPopout={handleOpenSceneInPopout} onOpenDayManager={handleOpenDayManager} onPrint={() => setShowPrintDialog(true)} targetSceneId={scheduleTargetScene} onSceneTargetSeen={handleClearScheduleTarget} savedScrollTop={scheduleScrollTop} onScrollChange={setScheduleScrollTop} />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('calendar') && popoutWindowsRef.current.get('calendar') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Calendar`} win={popoutWindowsRef.current.get('calendar')!} onClose={() => closePopout('calendar')} tabName="Calendar" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)}>
          <CalendarTab onOpenScene={handleOpenScene} onOpenSceneInPopout={handleOpenSceneInPopout} onOpenDayManager={handleOpenDayManager} subTab={calendarSubTab} onSubTabChange={setCalendarSubTab} />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('design') && popoutWindowsRef.current.get('design') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Design`} win={popoutWindowsRef.current.get('design')!} onClose={() => closePopout('design')} tabName="Design" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} bg="bg-[var(--ui-modal-header-base)]">
          <DesignTab subTab={designSubTab} onSubTabChange={setDesignSubTab} onReportPrint={(design, daySectionIndex) => setCustomReportPrint({ design, daySectionIndex })} poppedOutSubTabs={poppedOutSubTabs.design || new Set()} onToggleSubPopout={(id) => toggleSubPopout('design', id)} onCloseSubPopout={(id) => closeSubPopout('design', id)} />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('rules') && popoutWindowsRef.current.get('rules') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Rules`} win={popoutWindowsRef.current.get('rules')!} onClose={() => closePopout('rules')} tabName="Rules" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)}>
          <RulesTab />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('production') && popoutWindowsRef.current.get('production') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Production`} win={popoutWindowsRef.current.get('production')!} onClose={() => closePopout('production')} tabName="Production" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)}>
          <ProductionTab subTab={prodSubTab} onSubTabChange={setProdSubTab} views={prodViews} onViewChange={(sub, mode) => setProdViews(p => ({ ...p, [sub]: mode } as ProdViews))} poppedOutSubTabs={poppedOutSubTabs.production || new Set()} onToggleSubPopout={(id) => toggleSubPopout('production', id)} onCloseSubPopout={(id) => closeSubPopout('production', id)} crewRoleTarget={prodCrewRole} onCrewRoleTargetChange={setProdCrewRole} locationTypeTarget={prodLocationType} onLocationTypeTargetChange={setProdLocationType} dayTarget={dayManagerTarget} onDayTargetSeen={() => setDayManagerTarget(null)} onOpenScene={handleOpenScene} onPrintCallSheet={(day, design, zoneBlocks) => handleReportPrint(design, dayScopeFilter(day.sectionIndex), undefined, zoneBlocks)} onPrintDailyReport={(day, design) => setCustomReportPrint({ design, daySectionIndex: day.sectionIndex })} onPopOutDay={handlePopOutDay} onOpenBudget={() => go({ tab: 'budget', sub: 'budget' })} />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('budget') && popoutWindowsRef.current.get('budget') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Budget`} win={popoutWindowsRef.current.get('budget')!} onClose={() => closePopout('budget')} tabName="Budget" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} bg="bg-[var(--ui-panel-bg)]">
          <BudgetTab
            subTab={budgetSubTab}
            onSubTabChange={(sub) => {
              // A pop-out's sub-tab switch must not pull the main window onto
              // the Budget placeholder/rewrite its history when the main window
              // is on another tab. Only route through history when the main
              // window is already on Budget; otherwise update the shared state
              // the pop-out renders from (R2 #10 / roadmap 406).
              if (activeTab === 'budget') goBudgetSubTab(sub);
              else setBudgetSubTab(sub as BudgetSubTab);
            }}
            onPrintDesign={(design) => setCustomReportPrint({ design })}
          />
        </PopoutFrame>
      )}
      {poppedOutTabs.has('reports') && popoutWindowsRef.current.get('reports') && (
        <PopoutFrame title={`${project.title || 'Untitled'} - Reports`} win={popoutWindowsRef.current.get('reports')!} onClose={() => closePopout('reports')} tabName="Reports" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} bg="bg-[var(--ui-panel-bg)]">
          <ReportsTab subTab={reportsSubTab} onSubTabChange={setReportsSubTab} selectedCategory={reportsCategory} onCategoryChange={setReportsCategory} onPrint={() => { setPrintDialogCategory(reportsCategory); if (reportsSubTab === 'doods') setShowDoodDialog(true); else setShowElementBreakdownDialog(true); }} poppedOutSubTabs={poppedOutSubTabs.reports || new Set()} onToggleSubPopout={(id) => toggleSubPopout('reports', id)} onCloseSubPopout={(id) => closeSubPopout('reports', id)} />
        </PopoutFrame>
      )}

      {/* SUB-TAB POPOUT WINDOWS */}
      {poppedOutSubTabs.breakdown?.has('sheet') && popoutSubWindowsRef.current.get('sub_breakdown_sheet') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Sheet`} win={popoutSubWindowsRef.current.get('sub_breakdown_sheet')!} onClose={() => closeSubPopout('breakdown', 'sheet')} tabName="Breakdown" subTabId="sheet" tabLabel="Sheet" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_breakdown_sheet']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_breakdown_sheet: el }))}>
          <SceneSheet initialIndex={brSheetIdx} onIndexChange={setBrSheetIdx} onOpenSchedule={handleOpenScheduleAtScene} onOpenScheduleInPopout={handleOpenScheduleInPopout} headerTarget={subHeaderTargets['sub_breakdown_sheet']} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.breakdown?.has('elements') && popoutSubWindowsRef.current.get('sub_breakdown_elements') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Element Manager`} win={popoutSubWindowsRef.current.get('sub_breakdown_elements')!} onClose={() => closeSubPopout('breakdown', 'elements')} tabName="Breakdown" subTabId="elements" tabLabel="Element Manager" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_breakdown_elements']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_breakdown_elements: el }))}>
          <ElementManager initialCategory={brCategory} onCategoryChange={setBrCategory} headerTarget={subHeaderTargets['sub_breakdown_elements']} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.breakdown?.has('glide') && popoutSubWindowsRef.current.get('sub_breakdown_glide') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Glide Breakdown`} win={popoutSubWindowsRef.current.get('sub_breakdown_glide')!} onClose={() => closeSubPopout('breakdown', 'glide')} tabName="Breakdown" subTabId="glide" tabLabel="Glide Breakdown" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_breakdown_glide']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_breakdown_glide: el }))}>
          <GlideBreakdownTab onOpenSheet={handleOpenSheet} onOpenSheetInPopout={handleOpenSheetInPopout} headerTarget={subHeaderTargets['sub_breakdown_glide']} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.breakdown?.has('script') && popoutSubWindowsRef.current.get('sub_breakdown_script') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Script`} win={popoutSubWindowsRef.current.get('sub_breakdown_script')!} onClose={() => closeSubPopout('breakdown', 'script')} tabName="Breakdown" subTabId="script" tabLabel="Script" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_breakdown_script']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_breakdown_script: el }))}>
          <ScriptView headerTarget={subHeaderTargets['sub_breakdown_script']} onOpenSheet={handleOpenSheet} onOpenSchedule={handleOpenScheduleAtScene} onUpdateScript={() => updateScriptFileRef.current?.click()} onCutScene={handleCutScene} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.design?.has('ribbons') && popoutSubWindowsRef.current.get('sub_design_ribbons') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Ribbon Designer`} win={popoutSubWindowsRef.current.get('sub_design_ribbons')!} onClose={() => closeSubPopout('design', 'ribbons')} tabName="Design" subTabId="ribbons" tabLabel="Ribbon Designer" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_design_ribbons']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_design_ribbons: el }))} theme="dark" bg="bg-[var(--ui-modal-header-base)]">
          <RibbonTab headerTarget={subHeaderTargets['sub_design_ribbons']} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.design?.has('colors') && popoutSubWindowsRef.current.get('sub_design_colors') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Colors`} win={popoutSubWindowsRef.current.get('sub_design_colors')!} onClose={() => closeSubPopout('design', 'colors')} tabName="Design" subTabId="colors" tabLabel="Colors" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_design_colors']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_design_colors: el }))} theme="dark" bg="bg-[var(--ui-modal-header-base)]">
          <ColorsTab headerTarget={subHeaderTargets['sub_design_colors']} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.design?.has('designer') && popoutSubWindowsRef.current.get('sub_design_designer') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Reports Designer`} win={popoutSubWindowsRef.current.get('sub_design_designer')!} onClose={() => closeSubPopout('design', 'designer')} tabName="Design" subTabId="designer" tabLabel="Reports Designer" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_design_designer']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_design_designer: el }))} theme="dark" bg="bg-[var(--ui-modal-header-base)]">
          <ReportDesigner headerTarget={subHeaderTargets['sub_design_designer']} onPrint={(design, daySectionIndex) => setCustomReportPrint({ design, daySectionIndex })} />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.reports?.has('doods') && popoutSubWindowsRef.current.get('sub_reports_doods') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Day Out of Days`} win={popoutSubWindowsRef.current.get('sub_reports_doods')!} onClose={() => closeSubPopout('reports', 'doods')} tabName="Reports" subTabId="doods" tabLabel="Day Out of Days" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_reports_doods']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_reports_doods: el }))} theme="dark" bg="bg-[var(--ui-panel-bg)]" rightContent={<button onClick={() => { setPrintDialogCategory(reportsCategory); setShowDoodDialog(true); }} className="flex items-center gap-1.5 px-2 py-1 text-xs text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] rounded transition-colors"><Printer className="w-3.5 h-3.5" /> Print</button>}>
          <div className="flex-1 min-h-0 flex">
            <ReportCategorySidebar collapsed={reportSidebarCollapsed['doods']} onToggleCollapsed={c => setReportSidebarCollapsed(prev => ({ ...prev, doods: c }))} keys={allReportCategoryKeys} selected={reportsCategory} onSelect={setReportsCategory} project={project} />
            <div className="flex-1 flex flex-col min-h-0 min-w-0">
              <DoodsTab selectedCategory={reportsCategory} />
            </div>
          </div>
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.reports?.has('elementBreakdown') && popoutSubWindowsRef.current.get('sub_reports_elementBreakdown') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Element Breakdown`} win={popoutSubWindowsRef.current.get('sub_reports_elementBreakdown')!} onClose={() => closeSubPopout('reports', 'elementBreakdown')} tabName="Element Breakdown" subTabId="elementBreakdown" tabLabel="Element Breakdown" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_reports_elementBreakdown']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_reports_elementBreakdown: el }))} theme="dark" bg="bg-[var(--ui-panel-bg)]" rightContent={<button onClick={() => { setPrintDialogCategory(reportsCategory); setShowElementBreakdownDialog(true); }} className="flex items-center gap-1.5 px-2 py-1 text-xs text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] rounded transition-colors"><Printer className="w-3.5 h-3.5" /> Print</button>}>
          <div className="flex-1 min-h-0 flex">
            <ReportCategorySidebar collapsed={reportSidebarCollapsed['elementBreakdown']} onToggleCollapsed={c => setReportSidebarCollapsed(prev => ({ ...prev, elementBreakdown: c }))} keys={allReportCategoryKeys} selected={reportsCategory} onSelect={setReportsCategory} project={project} />
            <div className="flex-1 flex flex-col min-h-0 min-w-0">
              <ElementBreakdownView selectedCategory={reportsCategory} />
            </div>
          </div>
        </SubTabPopoutFrame>
      )}

      {poppedOutSubTabs.production?.has('days') && popoutSubWindowsRef.current.get('sub_production_days') && (
        <PopoutWindow title={`${project.title || 'Untitled'} - Day Manager`} win={popoutSubWindowsRef.current.get('sub_production_days')!} onClose={() => closeSubPopout('production', 'days')}>
          <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50">
            <DayManagerPage initialDayIndex={dayManagerTarget} onTargetSeen={() => setDayManagerTarget(null)} dayMode={prodViews.days} onDayModeChange={(mode) => setProdViews(p => ({ ...p, days: mode }))} onOpenScene={handleOpenScene} onPrintCallSheet={(day, design, zoneBlocks) => handleReportPrint(design, dayScopeFilter(day.sectionIndex), undefined, zoneBlocks)} onPrintDailyReport={(day, design) => setCustomReportPrint({ design, daySectionIndex: day.sectionIndex })} onPopOutDay={handlePopOutDay} onOpenBudget={() => go({ tab: 'budget', sub: 'budget' })} />
          </div>
        </PopoutWindow>
      )}
      {poppedOutSubTabs.production?.has('crew') && popoutSubWindowsRef.current.get('sub_production_crew') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Crew`} win={popoutSubWindowsRef.current.get('sub_production_crew')!} onClose={() => closeSubPopout('production', 'crew')} tabName="Production" subTabId="crew" tabLabel="Crew" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_production_crew']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_production_crew: el }))}>
          <CrewWorkspace
            view={managerViewFromRouteMode(prodViews.crew)}
            onViewChange={(view) => setProdViews(p => ({ ...p, crew: view === 'glide' ? 'glide' : 'manager' }))}
            headerTarget={subHeaderTargets['sub_production_crew']}
            initialRole={prodCrewRole}
            onRoleChange={setProdCrewRole}
          />
        </SubTabPopoutFrame>
      )}
      {poppedOutSubTabs.production?.has('locations') && popoutSubWindowsRef.current.get('sub_production_locations') && (
        <SubTabPopoutFrame title={`${project.title || 'Untitled'} - Locations`} win={popoutSubWindowsRef.current.get('sub_production_locations')!} onClose={() => closeSubPopout('production', 'locations')} tabName="Production" subTabId="locations" tabLabel="Locations" projectTitle={project.title} onProjectTitleChange={v => renameProject(currentProjectId!, v, projectList.find(p => p.id === currentProjectId)?.driveFileId)} headerTarget={subHeaderTargets['sub_production_locations']} setHeaderTarget={el => setSubHeaderTargets(prev => ({ ...prev, sub_production_locations: el }))}>
          <LocationsWorkspace
            view={managerViewFromRouteMode(prodViews.locations)}
            onViewChange={(view) => setProdViews(p => ({ ...p, locations: view === 'glide' ? 'glide' : 'manager' }))}
            headerTarget={subHeaderTargets['sub_production_locations']}
            initialType={prodLocationType}
            onTypeChange={setProdLocationType}
          />
        </SubTabPopoutFrame>
      )}
      {Array.from(poppedOutDays).map(idx => {
        const win = popoutDayWindowsRef.current.get(idx);
        if (!win) return null;
        return (
          <PopoutWindow key={idx} title={`${project.title || 'Untitled'} - Day`} win={win} onClose={() => closePopoutDay(idx)}>
            <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50">
              <DayManagerPage initialDayIndex={idx} onOpenScene={handleOpenScene} />
            </div>
          </PopoutWindow>
        );
      })}
      {/* CONTENT */}
      {/* The outgoing surface stays on screen until the next one mounts
          (roadmap 263) — `inert` for that window so a click can never land on
          the stale surface (e.g. the Glide toolbar's Edit under the Schedule
          tab's) and role queries skip it entirely. */}
      <main key={currentProjectId} inert={view !== contentView || mountedProdViews !== prodViews} className="flex-1 flex flex-col relative bg-[var(--ui-panel-bg)] min-h-0 -mt-px" style={{ paddingBottom: phonePortrait ? 0 : 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button, input, select, [role="button"], [role="menuitem"]')) return;
          setShowFileMenu(false);
          setShowVersionsMenu(false);
          setTabContextMenu(null);
        }}
      >
        <h1 className="sr-only">{pageHeading}</h1>
        {poppedOutTabs.has(view.tab) ? (
          <PopoutPlaceholder title={tabLabels[view.tab]} onBringBack={() => closePopout(view.tab)} />
        ) : (
          view.tab === 'breakdown' ? <BreakdownTab phone={phonePortrait} subTab={view.br} onSubTabChange={goBrSubTab} savedCat={brCategory} onCategoryChange={setBrCategory} savedSheetIdx={brSheetIdx} onSheetIdxChange={setBrSheetIdx} onOpenSheet={handleOpenSheet} onOpenSchedule={handleOpenScheduleAtScene} onOpenSheetInPopout={handleOpenSheetInPopout} onOpenScheduleInPopout={handleOpenScheduleInPopout} poppedOutSubTabs={poppedOutSubTabs.breakdown || new Set()} onToggleSubPopout={(id) => toggleSubPopout('breakdown', id)} onCloseSubPopout={(id) => closeSubPopout('breakdown', id)} onUpdateScript={() => updateScriptFileRef.current?.click()} onCutScene={handleCutScene} /> : view.tab === 'schedule' ? <ScheduleTab phone={phonePortrait} onOpenScene={handleOpenScene} onOpenSceneInPopout={handleOpenSceneInPopout} onOpenDayManager={handleOpenDayManager} onPrint={() => setShowPrintDialog(true)} targetSceneId={scheduleTargetScene} onSceneTargetSeen={handleClearScheduleTarget} savedScrollTop={scheduleScrollTop} onScrollChange={setScheduleScrollTop} helpTarget={helpTarget} onHelpTargetSeen={() => setHelpTarget(null)} /> :           view.tab === 'calendar' ? <CalendarTab onOpenScene={handleOpenScene} onOpenSceneInPopout={handleOpenSceneInPopout} onOpenDayManager={handleOpenDayManager} subTab={view.calendar} onSubTabChange={goCalSubTab} helpTarget={helpTarget} onHelpTargetSeen={() => setHelpTarget(null)} /> :           view.tab === 'design' ? <DesignTab subTab={view.design} onSubTabChange={goDesignSubTab} onReportPrint={(design, daySectionIndex) => setCustomReportPrint({ design, daySectionIndex })} poppedOutSubTabs={poppedOutSubTabs.design || new Set()} onToggleSubPopout={(id) => toggleSubPopout('design', id)} onCloseSubPopout={(id) => closeSubPopout('design', id)} /> :           view.tab === 'budget' ? <BudgetTab subTab={view.budget} onSubTabChange={goBudgetSubTab} onPrintDesign={(design) => setCustomReportPrint({ design })} helpTarget={helpTarget} onHelpTargetSeen={() => setHelpTarget(null)} /> :           view.tab === 'reports' ? <ReportsTab subTab={view.reports} onSubTabChange={goReportsSubTab} selectedCategory={reportsCategory} onCategoryChange={setReportsCategory} onPrint={() => { setPrintDialogCategory(reportsCategory); if (view.reports === 'doods') setShowDoodDialog(true); else setShowElementBreakdownDialog(true); }} poppedOutSubTabs={poppedOutSubTabs.reports || new Set()} onToggleSubPopout={(id) => toggleSubPopout('reports', id)} onCloseSubPopout={(id) => closeSubPopout('reports', id)} /> :           view.tab === 'production' ? <ProductionTab subTab={view.production} onSubTabChange={goProdSubTab} views={mountedProdViews} onViewChange={goProdView} dayTab={dayManagerTab} onDayTabChange={(tab) => go({ tab: 'production', sub: 'days', mode: 'manager', dayTab: tab })} poppedOutSubTabs={poppedOutSubTabs.production || new Set()} onToggleSubPopout={(id) => toggleSubPopout('production', id)} onCloseSubPopout={(id) => closeSubPopout('production', id)} crewRoleTarget={prodCrewRole} onCrewRoleTargetChange={setProdCrewRole} locationTypeTarget={prodLocationType} onLocationTypeTargetChange={setProdLocationType} dayTarget={dayManagerTarget} onDayTargetSeen={() => setDayManagerTarget(null)} onOpenScene={handleOpenScene} onPrintCallSheet={(day, design, zoneBlocks) => handleReportPrint(design, dayScopeFilter(day.sectionIndex), undefined, zoneBlocks)} onPrintDailyReport={(day, design) => setCustomReportPrint({ design, daySectionIndex: day.sectionIndex })} onPopOutDay={handlePopOutDay} onOpenBudget={() => go({ tab: 'budget', sub: 'budget' })} /> : <RulesTab />
        )}
      </main>

      <PresenceOverlay />

      {phoneSplash && (
        <div data-testid="phone-splash" role="status" data-accent={accentName} data-mode="dark" className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-5 bg-[var(--ui-accent-950)]">
          <Loader2 className="w-6 h-6 animate-spin text-white/70" />
          <div className="max-w-[80%] truncate px-6 text-sm font-medium text-white">{project.title || 'Untitled Project'}</div>
        </div>
      )}

      <TrashModal open={showTrash} onClose={() => setShowTrash(false)} project={project} dispatch={dispatch} />
      {showWhatsNew && <WhatsNewModal onClose={() => setShowWhatsNew(false)} />}
      <VioletModal open={showViolet} onClose={closeViolet} activeTab={activeTab} onNavigate={go} seed={violetSeed} subTab={activeVioletSubTab} subMode={activeVioletSubMode} />
      <HelpSearchModal open={showHelpSearch} onClose={() => setShowHelpSearch(false)} onSelect={openHelpHit} />
      {formulaReference && (
        <FormulaBookModal
          open
          onClose={() => setFormulaReference(null)}
          entries={referenceFormulaEntries}
          readOnly
          showInsert={false}
          onInsert={() => {}}
          initialQuery={formulaReference.query}
        />
      )}

      {showRestoreModal && (
        <RestoreFolderModal
          open
          entries={showRestoreModal.entries}
          restorableCount={showRestoreModal.projects.length}
          onClose={() => setShowRestoreModal(null)}
          onRestore={async () => {
            try {
              const projectsToImport: Project[] = showRestoreModal.projects.map(p => JSON.parse(p.data));
              let cancelled = false;
              for (const proj of projectsToImport) {
                try {
                  const importedId = await importProjectFromData(proj);
                  if (importedId === 'cancelled') { cancelled = true; break; }
                  if (!importedId) break;
                } catch (e) { console.error('Failed to import', proj.id, e); break; }
              }
              if (!cancelled) setShowRestoreModal(null);
            } catch (e) { console.error(e); }
          }}
        />
      )}

    </div>
    {tabContextMenu && (
      <ContextMenu open={true} x={tabContextMenu.x} y={tabContextMenu.y} onClose={() => setTabContextMenu(null)}>
        <ContextMenuItem onClick={() => { requestTabPopout(tabContextMenu.tabId); setTabContextMenu(null); }} icon={<ExternalLink className="w-3.5 h-3.5" />}>
          Open in New Window
        </ContextMenuItem>
      </ContextMenu>
    )}
    {IS_COARSE && <SelectionModeButton />}
    {IS_COARSE && <KeyboardToggleButton />}
    </>
    </LongPressMenuProvider>
  );
}

export default function App() {
  if (import.meta.env.DEV && InspectorLab && window.location.hash.startsWith('#/lab/inspector')) {
    return (
      <React.Suspense fallback={null}>
        <InspectorLab />
      </React.Suspense>
    );
  }
  if (import.meta.env.DEV && ModalsLab && window.location.hash.startsWith('#/lab/modals')) {
    return (
      <ProjectProvider>
        <ProjectDialogProvider>
          <NewCastNamingProvider>
            <SceneDuplicateProvider>
              <React.Suspense fallback={null}>
                <ModalsLab />
              </React.Suspense>
              <OnlineConflictGuardDialog />
            </SceneDuplicateProvider>
          </NewCastNamingProvider>
        </ProjectDialogProvider>
      </ProjectProvider>
    );
  }
  return (
    <ProjectProvider>
      {/* Project identity + dialogs (roadmaps 332/333): the ONE context scope
          every primary and every confirm/prompt/alert inherits from. */}
      <ProjectDialogProvider>
        <PresenceProvider>
          <NewCastNamingProvider>
            <SceneDuplicateProvider>
              <AppContent />
              {/* After AppContent so invite modals stack ON TOP of the boot
                  Project Manager (Radix stack order = DOM order). */}
              <ShareLinkGate />
              <OnlineConflictGuardDialog />
            </SceneDuplicateProvider>
          </NewCastNamingProvider>
        </PresenceProvider>
      </ProjectDialogProvider>
    </ProjectProvider>
  );
}

