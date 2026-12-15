import { locationManagerConfig } from './locationManagerConfig';
import { locationGlideConfig } from './locationGlideConfig';
import type { ManagerWorkspaceConfig } from './managerWorkspaceConfig';

/** Unified Locations workspace (roadmap 405): classic Manager table + Glide grid. */
export const locationWorkspaceConfig: ManagerWorkspaceConfig = {
  area: 'locations',
  presenceSub: 'locations',
  viewLabel: 'Locations table view',
  manager: locationManagerConfig,
  glide: locationGlideConfig,
};
