import { useCallback, useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CrewRole } from '../../types';
import type { ManagerSavePlan } from '../../lib/managerShell';
import type { GlideShellApi } from '../../lib/glideShell';
import {
  canSwitchWorkspaceView,
  isManagerAllCategory,
  writeManagerWorkspaceViewPref,
  type ManagerWorkspaceArea,
  type WorkspaceView,
} from '../../lib/managerWorkspace';

/** Classic ↔ Glide view switching for a manager workspace (roadmap 405/433):
 *  flushes pending Classic edits, preserves an open merge confirmation, keeps
 *  the selected record by identity and the chosen role/type filter, then asks
 *  the route owner to switch. Also replays selection on external view changes
 *  (history/back-forward/direct hash). */
export function useManagerViewSwitch({
  view,
  currentDocument,
  pendingPlanRef,
  commitEdit,
  applyCategoryKey,
  applyGlideFilter,
  categoriesRef,
  categoryKeyRef,
  glideFilterKeyRef,
  selectedKeyRef,
  selectedCategoryRef,
  setSelectedKeyState,
  glideApiRef,
  area,
  authUserId,
  projectId,
  onViewChange,
}: {
  view: WorkspaceView;
  currentDocument: Document;
  pendingPlanRef: MutableRefObject<{ scope: string; plan: ManagerSavePlan } | null>;
  commitEdit: () => void;
  applyCategoryKey: (key: string) => boolean;
  applyGlideFilter: (key: string) => void;
  categoriesRef: MutableRefObject<CrewRole[]>;
  categoryKeyRef: MutableRefObject<string>;
  glideFilterKeyRef: MutableRefObject<string>;
  selectedKeyRef: MutableRefObject<string | null>;
  selectedCategoryRef: MutableRefObject<string | null>;
  setSelectedKeyState: Dispatch<SetStateAction<string | null>>;
  glideApiRef: MutableRefObject<GlideShellApi | null>;
  area: ManagerWorkspaceArea;
  authUserId: string;
  projectId: string;
  onViewChange: (view: WorkspaceView) => void;
}) {
  const requestViewSwitch = useCallback((
    nextView: WorkspaceView,
    target?: { categoryKey: string; rowKey?: string },
  ) => {
    if (nextView === view) {
      if (target?.categoryKey) {
        if (!applyCategoryKey(target.categoryKey)) return;
        if (nextView === 'glide' && target.rowKey) {
          applyGlideFilter(target.categoryKey);
          selectedKeyRef.current = target.rowKey;
          selectedCategoryRef.current = target.categoryKey;
          requestAnimationFrame(() => glideApiRef.current?.scrollToRowKey(target.rowKey!, { select: true, colKey: 'name' }));
        } else if (nextView === 'classic' && target.rowKey) {
          selectedKeyRef.current = target.rowKey;
          selectedCategoryRef.current = target.categoryKey;
          setSelectedKeyState(target.rowKey);
        }
      }
      return;
    }
    if (!canSwitchWorkspaceView(view, nextView, pendingPlanRef.current !== null)) return;

    if (view === 'classic') {
      const active = currentDocument.activeElement as HTMLElement | null;
      if (active && typeof active.blur === 'function' && active.closest('#portal, table.manager-table')) active.blur();
      commitEdit();
      if (pendingPlanRef.current) return;
    }

    const hasCategory = (key: string | null | undefined): key is string => (
      !!key && categoriesRef.current.some(c => c.key === key)
    );
    let desiredCategory: string;
    if (hasCategory(target?.categoryKey)) {
      desiredCategory = target!.categoryKey;
    } else if (nextView === 'classic') {
      // Keep a chosen role/type filter when switching from Glide. All has no
      // Classic equivalent, so fall back to the selected record's category.
      const filter = glideFilterKeyRef.current;
      if (!isManagerAllCategory(filter) && hasCategory(filter)) desiredCategory = filter;
      else if (hasCategory(selectedCategoryRef.current)) desiredCategory = selectedCategoryRef.current;
      else desiredCategory = categoryKeyRef.current;
    } else {
      desiredCategory = categoryKeyRef.current;
    }
    if (desiredCategory !== categoryKeyRef.current) {
      if (!applyCategoryKey(desiredCategory)) return;
    }
    if (target?.rowKey) {
      selectedKeyRef.current = target.rowKey;
      selectedCategoryRef.current = desiredCategory;
    } else if (selectedKeyRef.current) {
      selectedCategoryRef.current = hasCategory(selectedCategoryRef.current) ? selectedCategoryRef.current : desiredCategory;
    }
    if (nextView === 'classic') setSelectedKeyState(selectedKeyRef.current);
    writeManagerWorkspaceViewPref(area, authUserId, projectId, nextView);
    onViewChange(nextView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    view, currentDocument, pendingPlanRef, commitEdit, applyCategoryKey, applyGlideFilter,
    categoriesRef, categoryKeyRef, glideFilterKeyRef, selectedKeyRef, selectedCategoryRef,
    setSelectedKeyState, glideApiRef, area, authUserId, projectId, onViewChange,
  ]);

  // View prop changes made outside the switcher (history/back-forward/direct
  // route): finish any buffered classic text and restore selection by key.
  const prevViewRef = useRef<WorkspaceView>(view);
  useEffect(() => {
    const prev = prevViewRef.current;
    if (prev === view) return;
    prevViewRef.current = view;
    if (prev === 'classic' && !pendingPlanRef.current) commitEdit();
    if (view === 'classic') {
      setSelectedKeyState(selectedKeyRef.current);
      return;
    }
    if (!selectedKeyRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (selectedKeyRef.current) glideApiRef.current?.scrollToRowKey(selectedKeyRef.current, { select: true, colKey: 'name' });
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  return requestViewSwitch;
}
