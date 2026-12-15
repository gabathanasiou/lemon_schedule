import React from 'react';
import { LocationsWorkspace, type LocationsWorkspaceProps } from './location/LocationsWorkspace';

/** Legacy Glide entry point — now the same unified Locations workspace. */
export function LocationsGlideTab(props: LocationsWorkspaceProps) {
  return <LocationsWorkspace {...props} />;
}
