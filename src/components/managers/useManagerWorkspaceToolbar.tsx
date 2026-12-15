import React, { useMemo, useState } from 'react';
import type { CrewRole, Project } from '../../types';
import type { GlideShellConfig } from '../../lib/glideShell';
import type { ManagerShellConfig } from '../../lib/managerShell';
import type { ProjectAccent } from '../../lib/projectTheme';
import { isManagerAllCategory, type WorkspaceView } from '../../lib/managerWorkspace';
import { CrewLinkManagerModal } from '../crew/CrewLinkManagerModal';
import {
  type ManagerAddAction, type ManagerImportExportAction, type ManagerLinksAction,
} from './ManagerToolbarControls';
import { useManagerCsvImport } from './useManagerCsvImport';

/** Shared toolbar actions/nodes for the Crew/Locations workspace (roadmap 433):
 *  CSV import/export, Crew Links modal, scoped Add action and the common
 *  toolbar props consumed by both the Classic and Glide unified toolbars. */
export function useManagerWorkspaceToolbar({
  area,
  manager,
  baseGlide,
  project,
  dispatch,
  locked,
  accent,
  view,
  categoryKey,
  glideFilterKey,
  categories,
  openAdd,
  addGlideCrewRow,
  viewSwitcher,
  narrow,
  sidebarOpen,
  onToggleSidebar,
}: {
  area: 'crew' | 'locations';
  manager: ManagerShellConfig;
  baseGlide: GlideShellConfig;
  project: Project;
  dispatch: (action: any) => void;
  locked: boolean;
  accent: ProjectAccent;
  view: WorkspaceView;
  categoryKey: string;
  glideFilterKey: string;
  categories: CrewRole[];
  openAdd: () => void;
  addGlideCrewRow: (categoryOverride?: string) => void;
  viewSwitcher: React.ReactNode;
  narrow: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}) {
  const [linksOpen, setLinksOpen] = useState(false);
  const csv = useManagerCsvImport({ config: baseGlide, project, dispatch, locked });

  const importExport = useMemo<ManagerImportExportAction>(() => ({
    importLabel: csv.importLabel,
    exportLabel: csv.exportLabel,
    onImport: csv.requestImport,
    onExport: csv.exportCsv,
    importDisabled: locked,
  }), [csv.importLabel, csv.exportLabel, csv.requestImport, csv.exportCsv, locked]);

  const linksAction = useMemo<ManagerLinksAction | null>(() => (
    area === 'crew'
      ? { label: 'Links', onOpen: () => setLinksOpen(true), disabled: locked }
      : null
  ), [area, locked]);

  const addDisabled = locked || categories.length === 0
    || (view === 'classic'
      ? !categories.some(c => c.key === categoryKey)
      : (!isManagerAllCategory(glideFilterKey) && !categories.some(c => c.key === glideFilterKey)));

  const addAction = useMemo<ManagerAddAction>(() => ({
    label: `Add ${manager.addNoun}`,
    accent,
    disabled: addDisabled,
    onClick: openAdd,
    pickCategories: area === 'crew' && view === 'glide' && isManagerAllCategory(glideFilterKey)
      ? categories.map(c => ({ key: c.key, label: c.label }))
      : null,
    onPickCategory: area === 'crew' ? (key: string) => addGlideCrewRow(key) : undefined,
  }), [manager.addNoun, accent, addDisabled, openAdd, area, view, glideFilterKey, categories, addGlideCrewRow]);

  const commonToolbar = useMemo(() => ({
    importExport,
    links: linksAction,
    add: addAction,
    viewSwitcher,
    narrow,
    sidebarOpen,
    sidebarTitle: manager.sidebarTitle,
    onToggleSidebar,
  }), [importExport, linksAction, addAction, viewSwitcher, narrow, sidebarOpen, manager.sidebarTitle, onToggleSidebar]);

  return {
    commonToolbar,
    csvNode: csv.node,
    linksNode: linksOpen && area === 'crew'
      ? <CrewLinkManagerModal onClose={() => setLinksOpen(false)} />
      : null,
  };
}
