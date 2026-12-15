import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { useDialog } from '@gabriel/ui-kit';
import type { Project, CrewRole } from '../../types';
import type { ManagerShellConfig } from '../../lib/managerShell';
import { isManagerAllCategory } from '../../lib/managerWorkspace';

type ConfirmDialogHandle = ReturnType<typeof useDialog>;

/** Add/delete role or location-type actions for a manager workspace. Deleting
 *  the active category falls back to the first remaining one and keeps the
 *  Glide filter valid (All stays All). */
export function useManagerCategoryAdmin({
  manager,
  categories,
  project,
  dispatch,
  dialog,
  newCategoryGroup,
  onCategoryChange,
  switchScope,
  setCategoryKey,
  applyGlideFilter,
  categoryKeyRef,
  glideFilterKeyRef,
  selectedKeyRef,
  selectedCategoryRef,
  setSelectedKeyState,
}: {
  manager: ManagerShellConfig;
  categories: CrewRole[];
  project: Project;
  dispatch: (action: any) => void;
  dialog: ConfirmDialogHandle;
  newCategoryGroup: string;
  onCategoryChange?: (key: string) => void;
  switchScope: (key: string) => void;
  setCategoryKey: Dispatch<SetStateAction<string>>;
  applyGlideFilter: (key: string) => void;
  categoryKeyRef: MutableRefObject<string>;
  glideFilterKeyRef: MutableRefObject<string>;
  selectedKeyRef: MutableRefObject<string | null>;
  selectedCategoryRef: MutableRefObject<string | null>;
  setSelectedKeyState: Dispatch<SetStateAction<string | null>>;
}) {
  const addCategory = useCallback((label: string): string | null => {
    const key = manager.addCategory(dispatch, label, categories, newCategoryGroup);
    if (key) onCategoryChange?.(key);
    return key;
  }, [manager, dispatch, categories, newCategoryGroup, onCategoryChange]);

  const deleteCategory = useCallback(async (key: string) => {
    const itemCount = manager.loadRows(project, key).length;
    const cat = categories.find(c => c.key === key) || { key, label: key };
    const conf = manager.deleteCategoryConfirm(cat, itemCount);
    const ok = await dialog.confirm({ ...conf });
    if (!ok) return;
    manager.deleteCategory(dispatch, key);
    const remaining = categories.filter(c => c.key !== key);
    if (!isManagerAllCategory(glideFilterKeyRef.current)
      && !remaining.some(c => c.key === glideFilterKeyRef.current)) {
      const next = remaining[0]?.key || '';
      if (next) applyGlideFilter(next);
    }
    if (categoryKeyRef.current === key) {
      const nextKey = remaining[0]?.key || '';
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
      categoryKeyRef.current = nextKey;
      setCategoryKey(nextKey);
      switchScope(nextKey);
      if (nextKey) onCategoryChange?.(nextKey);
    }
  }, [
    manager, project, categories, dialog, dispatch, glideFilterKeyRef, applyGlideFilter,
    categoryKeyRef, selectedKeyRef, selectedCategoryRef, setSelectedKeyState, setCategoryKey,
    switchScope, onCategoryChange,
  ]);

  return { addCategory, deleteCategory };
}
