import { useCallback, useEffect, useState } from 'react';
import { useSupabaseAuth } from './supabase/auth';

/**
 * Shared manager workspace primitives (roadmaps 330 + 405).
 *
 * The Classic/Glide view choice is a per-user, per-project, per-area LOCAL
 * preference — never project state, undo or sync. The same helpers also
 * resolve search jumps / selection by stable record identity across the
 * classic editable table and the Glide grid. Domain rules stay in each
 * manager's config; only the workspace mechanics live here.
 */

export type WorkspaceView = 'classic' | 'glide';
export const WORKSPACE_VIEWS: readonly WorkspaceView[] = ['classic', 'glide'];
export const DEFAULT_WORKSPACE_VIEW: WorkspaceView = 'classic';

export interface WorkspacePrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): WorkspacePrefStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function isWorkspaceView(value: unknown): value is WorkspaceView {
  return value === 'classic' || value === 'glide';
}

/** Pref key. `area` scopes a multi-area app (crew/locations) under one
 *  prefix; omitted preserves the single-area element-manager key format. */
export function workspaceViewPrefKey(
  prefix: string,
  userId: string | null | undefined,
  projectId: string,
  area?: string | null,
): string {
  const user = userId || 'local';
  return area ? `${prefix}:${area}:${user}:${projectId}` : `${prefix}:${user}:${projectId}`;
}

export function readWorkspaceViewPref(
  prefix: string,
  userId: string | null | undefined,
  projectId: string,
  storage: WorkspacePrefStorage | null = defaultStorage(),
  area?: string | null,
  fallback: WorkspaceView = DEFAULT_WORKSPACE_VIEW,
): WorkspaceView {
  if (!storage || !projectId) return fallback;
  try {
    const raw = storage.getItem(workspaceViewPrefKey(prefix, userId, projectId, area));
    return isWorkspaceView(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
}

export function writeWorkspaceViewPref(
  prefix: string,
  userId: string | null | undefined,
  projectId: string,
  view: WorkspaceView,
  storage: WorkspacePrefStorage | null = defaultStorage(),
  area?: string | null,
): void {
  if (!storage || !projectId || !isWorkspaceView(view)) return;
  try {
    storage.setItem(workspaceViewPrefKey(prefix, userId, projectId, area), view);
  } catch {
    /* ignore quota / private mode */
  }
}

/** Per-user × project (× area) view pref hook (classic default). */
export function useWorkspaceViewPreference(
  prefix: string,
  area: string | null,
  projectId: string,
): [WorkspaceView, (view: WorkspaceView) => void] {
  const auth = useSupabaseAuth();
  const userId = auth.account?.id ?? 'local';
  const key = workspaceViewPrefKey(prefix, userId, projectId, area);
  const read = useCallback(
    () => readWorkspaceViewPref(prefix, userId, projectId, defaultStorage(), area),
    [prefix, userId, projectId, area],
  );
  const [view, setViewState] = useState<WorkspaceView>(read);
  useEffect(() => {
    setViewState(read());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const setView = useCallback((next: WorkspaceView) => {
    if (!isWorkspaceView(next)) return;
    setViewState(next);
    writeWorkspaceViewPref(prefix, userId, projectId, next, defaultStorage(), area);
  }, [prefix, userId, projectId, area]);
  return [view, setView];
}

// ---- Crew / Locations manager workspace -------------------------------------

export type ManagerWorkspaceArea = 'crew' | 'locations';
export const MANAGER_WORKSPACE_VIEW_PREF_PREFIX = 'lemon_schedule_manager_view_v1';

export function managerWorkspaceViewPrefKey(
  area: ManagerWorkspaceArea,
  userId: string | null | undefined,
  projectId: string,
): string {
  return workspaceViewPrefKey(MANAGER_WORKSPACE_VIEW_PREF_PREFIX, userId, projectId, area);
}

export function readManagerWorkspaceViewPref(
  area: ManagerWorkspaceArea,
  userId: string | null | undefined,
  projectId: string,
  storage: WorkspacePrefStorage | null = defaultStorage(),
): WorkspaceView {
  return readWorkspaceViewPref(MANAGER_WORKSPACE_VIEW_PREF_PREFIX, userId, projectId, storage, area, DEFAULT_WORKSPACE_VIEW);
}

export function writeManagerWorkspaceViewPref(
  area: ManagerWorkspaceArea,
  userId: string | null | undefined,
  projectId: string,
  view: WorkspaceView,
  storage: WorkspacePrefStorage | null = defaultStorage(),
): void {
  writeWorkspaceViewPref(MANAGER_WORKSPACE_VIEW_PREF_PREFIX, userId, projectId, view, storage, area);
}

/** Route modes are `manager | glide`; workspace views are `classic | glide`. */
export function managerViewFromRouteMode(mode: unknown): WorkspaceView {
  return mode === 'glide' ? 'glide' : 'classic';
}

export function routeModeFromManagerView(view: WorkspaceView): 'manager' | 'glide' {
  return view === 'glide' ? 'glide' : 'manager';
}

export function useManagerWorkspaceViewPreference(
  area: ManagerWorkspaceArea,
  projectId: string,
): [WorkspaceView, (view: WorkspaceView) => void] {
  return useWorkspaceViewPreference(MANAGER_WORKSPACE_VIEW_PREF_PREFIX, area, projectId);
}

// ---- Shared selection / navigation helpers ---------------------------------

/** Pick a valid category key: the requested one when it exists, else the
 *  first available category, else ''. */
export function normalizeWorkspaceCategory<T extends string | { key: string }>(
  available: readonly T[],
  requested: string | null | undefined,
  fallback?: string,
): string {
  const keys = available.map(c => (typeof c === 'string' ? c : c.key));
  if (requested && keys.includes(requested)) return requested;
  if (fallback && keys.includes(fallback)) return fallback;
  return keys[0] ?? '';
}

/** Selected record key when it still exists in the given rows; otherwise null. */
export function resolveWorkspaceSelection(rows: readonly { key: string }[], wanted: string | null | undefined): string | null {
  if (!wanted) return null;
  return rows.some(r => r.key === wanted) ? wanted : null;
}

/** Stable row-key lookup for selection / category resolution. */
export function indexWorkspaceRowsByKey<T extends { key: string }>(rows: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) map.set(row.key, row);
  return map;
}

/** A view switch is allowed when the target differs and no merge confirmation
 *  owns the commit right now. */
export function canSwitchWorkspaceView(current: WorkspaceView, next: WorkspaceView, pendingMerge: boolean): boolean {
  return next !== current && !pendingMerge;
}

/** Index of the first row in `rowKeys` matching any search-hit row key, in
 *  display order; -1 when none of the hits are on the current rows. */
export function resolveSearchJumpIndex(rowKeys: readonly string[], wantedKeys: readonly string[]): number {
  if (wantedKeys.length === 0) return -1;
  const wanted = new Set(wantedKeys);
  for (let i = 0; i < rowKeys.length; i++) {
    if (wanted.has(rowKeys[i])) return i;
  }
  return -1;
}

/** The row key a search jump should scroll to (first hit in current display
 *  order), or null when nothing matches. */
export function resolveSearchJumpKey(rowKeys: readonly string[], wantedKeys: readonly string[]): string | null {
  const index = resolveSearchJumpIndex(rowKeys, wantedKeys);
  return index >= 0 ? rowKeys[index] : null;
}

/** Keys of search hits that exist in the current rows — the rows that flash. */
export function resolveSearchFlashKeys(rowKeys: readonly string[], wantedKeys: readonly string[]): string[] {
  const present = new Set(rowKeys);
  return wantedKeys.filter(key => present.has(key));
}

/** The exact row a search hit must focus: the clicked record when it is on the
 *  current rows, falling back to the first matching hit in display order. Other
 *  hits stay secondary (flash only) so two similar matches never steal focus. */
export function resolveExactSearchTargetKey(
  rowKeys: readonly string[],
  clickedKey: string | null | undefined,
  matchKeys: readonly string[],
): string | null {
  if (clickedKey && rowKeys.includes(clickedKey)) return clickedKey;
  return resolveSearchJumpKey(rowKeys, matchKeys);
}

// ---- Manager category scope (All roles / All types + Glide filter/sort) -----

/** Pseudo-category key for the sidebar's "All roles" / "All types" row. It is
 *  view state only — never passed to a row-buffer scope or project action. */
export const MANAGER_ALL_CATEGORY_KEY = '__all__';

export function isManagerAllCategory(key: string | null | undefined): boolean {
  return key === MANAGER_ALL_CATEGORY_KEY;
}

export function managerAllCategoryLabel(categoryPlural: string): string {
  return `All ${categoryPlural}`;
}

/** Glide rows for the active sidebar filter: All (or no filter) shows every
 *  category; a category key shows only that role/type. Display-only. */
export function filterManagerGlideRows<T extends { categoryKey: string }>(
  rows: readonly T[],
  filterKey: string | null | undefined,
): T[] {
  if (!filterKey || isManagerAllCategory(filterKey)) return [...rows];
  return rows.filter(row => row.categoryKey === filterKey);
}

export interface ManagerGlideSort {
  key: string;
  direction: 'asc' | 'desc';
}

/** Local table sort (never writes project order). Empty values sort last in
 *  both directions; ties keep their existing stable order. */
export function sortManagerGlideRows<T extends Record<string, string>>(
  rows: readonly T[],
  sort: ManagerGlideSort | null | undefined,
): T[] {
  if (!sort?.key) return [...rows];
  const sign = sort.direction === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const av = String(a.row[sort.key] ?? '').trim();
      const bv = String(b.row[sort.key] ?? '').trim();
      if (!av && !bv) return a.index - b.index;
      if (!av) return 1;
      if (!bv) return -1;
      const cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp * sign : a.index - b.index;
    })
    .map(entry => entry.row);
}

/** Persisted-free local sort next state: choosing the active column toggles
 *  the direction; choosing a new column starts ascending. */
export function nextManagerSortState(
  current: ManagerGlideSort | null | undefined,
  key: string,
  direction?: 'asc' | 'desc',
): ManagerGlideSort {
  if (direction) return { key, direction };
  if (current?.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  return { key, direction: 'asc' };
}

/** The grid root selector for one manager Glide surface. */
export function managerGlideGridSelector(presenceScope: string): string {
  return `[data-presence-grid="${presenceScope.replace(/"/g, '\\"')}"]`;
}

/** Focusable grid element inside the OWNER document (pop-outs render into
 *  their own document, never the opener's `document`). */
export function findManagerGlideFocusTarget(
  doc: Document | null | undefined,
  presenceScope: string,
): HTMLElement | null {
  const grid = doc?.querySelector<HTMLElement>(managerGlideGridSelector(presenceScope));
  return grid?.querySelector<HTMLElement>('[tabindex="0"]') ?? null;
}
