import {
  DEFAULT_WORKSPACE_VIEW,
  WORKSPACE_VIEWS,
  isWorkspaceView,
  readWorkspaceViewPref,
  useWorkspaceViewPreference,
  workspaceViewPrefKey,
  writeWorkspaceViewPref,
  type WorkspacePrefStorage,
  type WorkspaceView,
} from './managerWorkspace';

/**
 * Element Manager workspace view preference + shared identity helpers
 * (roadmap 330), delegating the generic preference/search-jump mechanics to
 * the shared manager workspace module (roadmap 405).
 *
 * The Classic-vs-Glide choice is a per-user, per-project LOCAL preference —
 * never project state, undo or sync. The same helper also names the grid
 * presence scope + 402 column-view grid key and resolves a search jump by
 * stable element identity.
 */

export type ElementManagerView = WorkspaceView;
export const ELEMENT_MANAGER_VIEWS: readonly ElementManagerView[] = WORKSPACE_VIEWS;
export const DEFAULT_ELEMENT_MANAGER_VIEW: ElementManagerView = DEFAULT_WORKSPACE_VIEW;
export const ELEMENT_MANAGER_VIEW_PREF_PREFIX = 'lemon_schedule_element_manager_view_v1';

export type ElementViewPrefStorage = WorkspacePrefStorage;

export function isElementManagerView(value: unknown): value is ElementManagerView {
  return isWorkspaceView(value);
}

export function elementManagerViewPrefKey(userId: string | null | undefined, projectId: string): string {
  return workspaceViewPrefKey(ELEMENT_MANAGER_VIEW_PREF_PREFIX, userId, projectId);
}

export function readElementManagerViewPref(
  userId: string | null | undefined,
  projectId: string,
  storage: ElementViewPrefStorage | null = (() => {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
  })(),
): ElementManagerView {
  return readWorkspaceViewPref(ELEMENT_MANAGER_VIEW_PREF_PREFIX, userId, projectId, storage, null, DEFAULT_ELEMENT_MANAGER_VIEW);
}

export function writeElementManagerViewPref(
  userId: string | null | undefined,
  projectId: string,
  view: ElementManagerView,
  storage: ElementViewPrefStorage | null = (() => {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
  })(),
): void {
  writeWorkspaceViewPref(ELEMENT_MANAGER_VIEW_PREF_PREFIX, userId, projectId, view, storage);
}

/** Per-user × project view pref hook (classic default). */
export function useElementManagerView(projectId: string): [ElementManagerView, (view: ElementManagerView) => void] {
  return useWorkspaceViewPreference(ELEMENT_MANAGER_VIEW_PREF_PREFIX, null, projectId);
}

/** Logical Grid identity for peer selection / 402 column view — one per
 *  category so each category remembers its own personal layout and peers on
 *  another category never paint on this grid. */
export function elementManagerGridKey(category: string): string {
  return `element-manager:${category}`;
}

export function elementManagerPresenceScope(category: string): string {
  return `element-manager:${category}`;
}

/** Width storage fragment for `useGlideColumnWidths` (category-scoped). */
export function elementManagerWidthStorageKey(category: string): string {
  return `element_${category}`;
}

export { resolveSearchJumpIndex, resolveSearchJumpKey, resolveSearchFlashKeys } from './managerWorkspace';
