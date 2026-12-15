import React from 'react';
import { CrewWorkspace, type CrewWorkspaceProps } from './crew/CrewWorkspace';

/** Legacy Glide entry point — now the same unified Crew workspace. */
export function CrewGlideTab(props: CrewWorkspaceProps) {
  return <CrewWorkspace {...props} />;
}
