import React from 'react';
import { Seg } from '@gabriel/ui-kit';
import type { WorkspaceView } from '../../lib/managerWorkspace';

/**
 * Shared Classic/Glide segmented switcher for the unified manager workspaces
 * (roadmaps 330 + 405). Purely presentational: the composition root owns
 * flushing pending edits, preserving selection/merges, the local view pref
 * and the route/history change.
 */
export default function WorkspaceViewSwitcher({
  area,
  viewLabel,
  view,
  onViewChange,
}: {
  area: string;
  viewLabel: string;
  view: WorkspaceView;
  onViewChange: (view: WorkspaceView) => void;
}) {
  return (
    <Seg
      variant="track"
      dense
      value={view}
      ariaLabel={viewLabel}
      options={[
        {
          v: 'classic',
          l: 'Classic',
          title: `${viewLabel.replace(/ table view$/, '')} classic table view`,
          ariaLabel: 'Classic view',
          dataProps: { 'data-presence-anchor': `toolbar:${area}:view-classic` },
        },
        {
          v: 'glide',
          l: 'Glide',
          title: `${viewLabel.replace(/ table view$/, '')} Glide view`,
          ariaLabel: 'Glide view',
          dataProps: { 'data-presence-anchor': `toolbar:${area}:view-glide` },
        },
      ]}
      onChange={next => onViewChange(next === 'glide' ? 'glide' : 'classic')}
    />
  );
}
