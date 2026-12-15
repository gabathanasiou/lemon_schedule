import React from 'react';
import DatabaseManagerWorkspace from '../managers/DatabaseManagerWorkspace';
import { locationWorkspaceConfig } from '../../lib/locationWorkspace';
import type { WorkspaceView } from '../../lib/managerWorkspace';

export interface LocationsWorkspaceProps {
  view: WorkspaceView;
  onViewChange: (view: WorkspaceView) => void;
  headerTarget?: HTMLElement | null;
  initialType?: string | null;
  onTypeChange?: (type: string) => void;
}

/** Unified Locations workspace (roadmap 405): classic Manager table + Glide grid. */
export function LocationsWorkspace({ view, onViewChange, headerTarget, initialType, onTypeChange }: LocationsWorkspaceProps) {
  return (
    <DatabaseManagerWorkspace
      config={locationWorkspaceConfig}
      view={view}
      onViewChange={onViewChange}
      headerTarget={headerTarget}
      initialCategory={initialType}
      onCategoryChange={onTypeChange}
    />
  );
}
