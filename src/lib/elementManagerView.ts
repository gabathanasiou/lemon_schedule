import { useCallback, useEffect, useState } from 'react';
import { useSupabaseAuth } from './supabase/auth';

/**
 * Element Manager workspace view preference + shared identity helpers
 * (roadmap 330).
 *
 * The Classic-vs-Glide choice is a per-user, per-project LOCAL preference —
 * never project state, undo or sync. The same helper also names the grid
 * presence scope + 402 column-view grid key and resolves a search jump by
 * stable element identity.
 */

export type ElementManagerView = 'classic' | 'glide';
export const ELEMENT_MANAGER_VIEWS: readonly ElementManagerView[] = ['classic', 'glide'];
export const DEFAULT_ELEMENT_MANAGER_VIEW: ElementManagerView = 'classic';
export const ELEMENT_MANAGER_VIEW_PREF_PREFIX = 'lemon_schedule_element_manager_view_v1';

export interface ElementViewPrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ElementViewPrefStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function isElementManagerView(value: unknown): value is ElementManagerView {
  return value === 'classic' || value === 'glide';
}

export function elementManagerViewPrefKey(userId: string | null | undefined, projectId: string): string {
  return `${ELEMENT_MANAGER_VIEW_PREF_PREFIX}:${userId || 'local'}:${projectId}`;
}

export function readElementManagerViewPref(
  userId: string | null | undefined,
  projectId: string,
  storage: ElementViewPrefStorage | null = defaultStorage(),
): ElementManagerView {
  if (!storage || !projectId) return DEFAULT_ELEMENT_MANAGER_VIEW;
  try {
    const raw = storage.getItem(elementManagerViewPrefKey(userId, projectId));
    return isElementManagerView(raw) ? raw : DEFAULT_ELEMENT_MANAGER_VIEW;
  } catch {
    return DEFAULT_ELEMENT_MANAGER_VIEW;
  }
}

export function writeElementManagerViewPref(
  userId: string | null | undefined,
  projectId: string,
  view: ElementManagerView,
  storage: ElementViewPrefStorage | null = defaultStorage(),
): void {
  if (!storage || !projectId) return;
  try {
    storage.setItem(elementManagerViewPrefKey(userId, projectId), view);
  } catch {
    /* ignore quota / private mode */
  }
}

/** Per-user × project view pref hook (classic default). */
export function useElementManagerView(projectId: string): [ElementManagerView, (view: ElementManagerView) => void] {
  const auth = useSupabaseAuth();
  const userId = auth.account?.id ?? 'local';
  const [view, setViewState] = useState<ElementManagerView>(() => readElementManagerViewPref(userId, projectId));
  const key = elementManagerViewPrefKey(userId, projectId);
  useEffect(() => {
    setViewState(readElementManagerViewPref(userId, projectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const setView = useCallback((next: ElementManagerView) => {
    if (!isElementManagerView(next)) return;
    setViewState(next);
    writeElementManagerViewPref(userId, projectId, next);
  }, [userId, projectId]);
  return [view, setView];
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
