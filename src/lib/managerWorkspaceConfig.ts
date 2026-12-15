import type { ManagerShellConfig } from './managerShell';
import type { GlideShellConfig } from './glideShell';
import type { ManagerWorkspaceArea } from './managerWorkspace';

/**
 * One database manager workspace (roadmap 405): the classic editable manager
 * config + the fast Glide shell config for the same records. Business rules
 * stay in each config; the workspace composition root owns only shared view
 * prefs, selection, search and pending-edit handling.
 */
export interface ManagerWorkspaceConfig {
  area: ManagerWorkspaceArea;
  /** Production presence sub-tab for the classic category follow. */
  presenceSub: string;
  /** Accessible label for the Classic/Glide switcher. */
  viewLabel: string;
  manager: ManagerShellConfig;
  glide: GlideShellConfig;
}
