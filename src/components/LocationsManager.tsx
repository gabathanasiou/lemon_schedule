import React from 'react';
import { useProject } from '../store';
import { LocationsWorkspace } from './location/LocationsWorkspace';
import { useManagerWorkspaceViewPreference } from '../lib/managerWorkspace';

/** Legacy classic manager entry point — now renders the unified Locations workspace. */
export function LocationsManager({ headerTarget, initialType, onTypeChange }: { headerTarget?: HTMLElement | null; initialType?: string | null; onTypeChange?: (type: string) => void }) {
  const { state } = useProject();
  const [view, setView] = useManagerWorkspaceViewPreference('locations', state.present.id);
  return <LocationsWorkspace view={view} onViewChange={setView} headerTarget={headerTarget} initialType={initialType} onTypeChange={onTypeChange} />;
}
