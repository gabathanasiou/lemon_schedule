import React from 'react';
import DatabaseManagerWorkspace from '../managers/DatabaseManagerWorkspace';
import { crewWorkspaceConfig } from '../../lib/crewWorkspace';
import type { WorkspaceView } from '../../lib/managerWorkspace';

export interface CrewWorkspaceProps {
  view: WorkspaceView;
  onViewChange: (view: WorkspaceView) => void;
  headerTarget?: HTMLElement | null;
  initialRole?: string | null;
  onRoleChange?: (role: string) => void;
}

/** Unified Crew workspace (roadmap 405): classic Manager table + Glide grid. */
export function CrewWorkspace({ view, onViewChange, headerTarget, initialRole, onRoleChange }: CrewWorkspaceProps) {
  return (
    <DatabaseManagerWorkspace
      config={crewWorkspaceConfig}
      view={view}
      onViewChange={onViewChange}
      headerTarget={headerTarget}
      initialCategory={initialRole}
      onCategoryChange={onRoleChange}
    />
  );
}
