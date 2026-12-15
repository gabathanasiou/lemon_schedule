import React from 'react';
import { useProject } from '../store';
import { CrewWorkspace } from './crew/CrewWorkspace';
import { useManagerWorkspaceViewPreference } from '../lib/managerWorkspace';

/** Legacy classic manager entry point — now renders the unified Crew workspace. */
export function CrewManager({ headerTarget, initialRole, onRoleChange }: { headerTarget?: HTMLElement | null; initialRole?: string | null; onRoleChange?: (role: string) => void }) {
  const { state } = useProject();
  const [view, setView] = useManagerWorkspaceViewPreference('crew', state.present.id);
  return <CrewWorkspace view={view} onViewChange={setView} headerTarget={headerTarget} initialRole={initialRole} onRoleChange={onRoleChange} />;
}
