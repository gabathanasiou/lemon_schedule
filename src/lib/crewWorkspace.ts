import { crewManagerConfig } from './crewManagerConfig';
import { crewGlideConfig } from './crewGlideConfig';
import type { ManagerWorkspaceConfig } from './managerWorkspaceConfig';

/** Unified Crew workspace (roadmap 405): classic Manager table + Glide grid. */
export const crewWorkspaceConfig: ManagerWorkspaceConfig = {
  area: 'crew',
  presenceSub: 'crew',
  viewLabel: 'Crew table view',
  manager: crewManagerConfig,
  glide: crewGlideConfig,
};
