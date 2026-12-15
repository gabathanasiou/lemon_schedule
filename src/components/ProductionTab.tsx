import React, { useState, useRef, useCallback } from 'react';
import ToolbarDivider from './ToolbarDivider';
import { List, Sheet, ClipboardList, CalendarClock, Users, Map } from 'lucide-react';
import { Seg } from '@gabriel/ui-kit';
import { ReportBlock, ReportDesign } from '../types';
import PageToolbar from './PageToolbar';
import { PopoutPlaceholder } from './PopoutWindow';
import DayManagerPage from './production/day/DayManagerPage';
import { CrewWorkspace } from './crew/CrewWorkspace';
import { LocationsWorkspace } from './location/LocationsWorkspace';
import type { DayView } from '../lib/dayView';
import type { DayManagerTab } from '../lib/dayTabs';
import { managerViewFromRouteMode, type WorkspaceView } from '../lib/managerWorkspace';

export type ProductionSubTab = 'days' | 'crew' | 'locations';

/** Per-sub-sub view modes (roadmap 177): the merged Crew/Locations sub-tabs
 *  toggle manager ↔ Glide; Days toggles Day Manager ↔ Call Sheet editor. */
export type DaysViewMode = 'manager' | 'callsheet' | 'report';

export interface ProdViews {
  days: DaysViewMode;
  crew: 'manager' | 'glide';
  locations: 'manager' | 'glide';
}

interface ProductionTabProps {
  subTab: ProductionSubTab;
  onSubTabChange: (t: ProductionSubTab) => void;
  views: ProdViews;
  onViewChange: (sub: ProductionSubTab, mode: string) => void;
  poppedOutSubTabs: Set<string>;
  onToggleSubPopout: (id: string) => void;
  onCloseSubPopout: (id: string) => void;
  headerTarget?: HTMLElement | null;
  crewRoleTarget?: string | null;
  onCrewRoleTargetChange?: (role: string | null) => void;
  locationTypeTarget?: string | null;
  onLocationTypeTargetChange?: (type: string | null) => void;
  /** Pending Day Manager target (section index) from an entry point. */
  dayTarget?: number | null;
  onDayTargetSeen?: () => void;
  /** Day Manager category tab (roadmap 315); App owns the history-backed value
   *  in the main window. Omitted in pop-outs → DayManagerPage's local pref. */
  dayTab?: DayManagerTab;
  onDayTabChange?: (tab: DayManagerTab) => void;
  onOpenScene?: (sceneId: string) => void;
  onPrintCallSheet?: (day: DayView, design: ReportDesign, zoneBlocks?: ReportBlock[]) => void;
  onPrintDailyReport?: (day: DayView, design: ReportDesign) => void;
  onPopOutDay?: (day: DayView) => void;
  /** Day Manager Expenses → "Create a budget" jumps to the Budget tab. */
  onOpenBudget?: () => void;
}

/** Production tab shell (roadmap 103, consolidated 177; unified workspaces 405):
 *  the Day Manager, ONE Crew workspace (classic Manager table ↔ Glide grid)
 *  and ONE Locations workspace (classic table ↔ Glide grid), with the view
 *  switcher living in each workspace's own toolbar. Project Details and the
 *  Call Times settings live in the Day Manager header as draggable modals
 *  (ProductionDetailsModal / CallTimesSettingsModal). */
export default function ProductionTab({ subTab, onSubTabChange, views, onViewChange, poppedOutSubTabs, onToggleSubPopout, onCloseSubPopout, headerTarget, crewRoleTarget, onCrewRoleTargetChange, locationTypeTarget, onLocationTypeTargetChange, dayTarget, onDayTargetSeen, dayTab, onDayTabChange, onOpenScene, onPrintCallSheet, onPrintDailyReport, onPopOutDay, onOpenBudget }: ProductionTabProps) {
  const portalTargetRef = useRef<HTMLDivElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);
  // Second slot, immediately left of the view switcher: the day selector is
  // pinned there in BOTH Days views so it sits in the same spot (roadmap 177).
  const dayPickerTargetRef = useRef<HTMLDivElement>(null);
  const [dayPickerTarget, setDayPickerTarget] = useState<HTMLDivElement | null>(null);
  // The Days sub-tab's call-sheet editor is a full-surface DARK mode — its
  // chrome extends up into the sub-tab bar so the light tabs don't float over
  // the dark editor.
  const [daysChromeDark, setDaysChromeDark] = useState(false);
  const handleDaysChrome = useCallback((dark: boolean) => setDaysChromeDark(dark), []);
  // Sub-tab switches/popouts and manager ↔ alternate-view toggles run directly:
  // the click blurs and commits any focused field first (roadmap 250).
  const requestSubTabChange = useCallback((id: string) => {
    onSubTabChange(id as ProductionSubTab);
  }, [onSubTabChange]);

  const requestSubTabPopout = useCallback((id: string) => {
    onToggleSubPopout(id);
  }, [onToggleSubPopout]);

  const requestViewChange = useCallback((sub: ProductionSubTab, view: WorkspaceView) => {
    if (sub === 'days') return;
    onViewChange(sub, view === 'glide' ? 'glide' : 'manager');
  }, [onViewChange]);

  const subTabLabels: Record<string, string> = { days: 'Day Manager', crew: 'Crew', locations: 'Locations' };

  /** Days view switcher (roadmap 177 + RM-361): one icon control expressing
   *  "Day Manager ↔ Call Sheet ↔ Daily Report". Crew/Locations switchers live
   *  in their own unified workspace toolbar (roadmap 405). */
  const daysViewToggle = () => {
    const dark = daysChromeDark;
    return (
      <Seg
        variant="track"
        dense
        iconCollapse
        iconWithLabel={false}
        value={views.days}
        options={[
          { v: 'manager', l: 'Manager', title: 'Day Manager manager view', ariaLabel: 'Manager view', icon: <List className="w-3.5 h-3.5" />, dataProps: { 'data-presence-anchor': 'toolbar:days:manager' } },
          { v: 'callsheet', l: 'Call Sheet', title: 'Call sheet editor', ariaLabel: 'Call Sheet view', icon: <Sheet className="w-3.5 h-3.5" />, dataProps: { 'data-presence-anchor': 'toolbar:days:callsheet' } },
          { v: 'report', l: 'Daily Report', title: 'Daily production report — entry and actuals', ariaLabel: 'Daily Report view', icon: <ClipboardList className="w-3.5 h-3.5" />, dataProps: { 'data-presence-anchor': 'toolbar:days:report' } },
        ]}
        onChange={m => { if (views.days !== m) onViewChange('days', m); }}
        ariaLabel="Day Manager view"
      />
    );
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white">
      <PageToolbar
        theme={subTab === 'days' && daysChromeDark ? 'dark' : 'light'}
        tabs={[
          { id: 'days', label: 'Day Manager', icon: <CalendarClock className="w-3.5 h-3.5" /> },
          { id: 'crew', label: 'Crew', icon: <Users className="w-3.5 h-3.5" /> },
          { id: 'locations', label: 'Locations', icon: <Map className="w-3.5 h-3.5" /> },
        ]}
        activeTab={subTab}
        onChange={requestSubTabChange}
        onPopout={requestSubTabPopout}
        rightContent={
          <div className="flex items-center gap-2">
            <div ref={el => { portalTargetRef.current = el; setPortalTarget(el); }} className="flex items-center gap-2" />
            {/* Repeated across BOTH Days views (day selector + view switcher)
                is divided from the view-specific controls. */}
            {subTab === 'days' && (
              <>
                <ToolbarDivider dark={daysChromeDark} />
                <div ref={el => { dayPickerTargetRef.current = el; setDayPickerTarget(el); }} className="flex items-center gap-2" />
                {daysViewToggle()}
              </>
            )}
          </div>
        }
      />
      {poppedOutSubTabs.has(subTab) ? (
        <PopoutPlaceholder title={subTabLabels[subTab]} onBringBack={() => onCloseSubPopout(subTab)} />
      ) : subTab === 'days' ? (
        <DayManagerPage
          headerTarget={headerTarget ?? portalTarget}
          dayPickerTarget={dayPickerTarget}
          initialDayIndex={dayTarget}
          onTargetSeen={onDayTargetSeen}
          dayMode={views.days}
          onDayModeChange={(mode) => onViewChange('days', mode)}
          dayTab={dayTab}
          onDayTabChange={onDayTabChange}
          onOpenScene={onOpenScene}
          onPrintCallSheet={onPrintCallSheet}
          onPrintDailyReport={onPrintDailyReport}
          onPopOutDay={onPopOutDay}
          onChromeModeChange={handleDaysChrome}
          onOpenBudget={onOpenBudget}
        />
      ) : subTab === 'crew' ? (
        <CrewWorkspace
          view={managerViewFromRouteMode(views.crew)}
          onViewChange={view => requestViewChange('crew', view)}
          headerTarget={headerTarget ?? portalTarget}
          initialRole={crewRoleTarget}
          onRoleChange={r => onCrewRoleTargetChange?.(r)}
        />
      ) : (
        <LocationsWorkspace
          view={managerViewFromRouteMode(views.locations)}
          onViewChange={view => requestViewChange('locations', view)}
          headerTarget={headerTarget ?? portalTarget}
          initialType={locationTypeTarget}
          onTypeChange={t => onLocationTypeTargetChange?.(t)}
        />
      )}
    </div>
  );
}
