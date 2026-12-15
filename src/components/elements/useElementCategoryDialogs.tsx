import React, { useCallback, useState } from 'react';
import { useProject } from '../../store';
import { AddCustomCategoryModal, EditBuiltinLabelModal, EditCustomCategoryModal } from './CategoryModals';
import type { SidebarNavRow } from '../SidebarNav';

/**
 * Element Manager category add/rename/hide-modals state (roadmap 330 split
 * from the composition root). Owns the Add Custom / Edit Custom / Edit
 * Built-in label dialogs and their dispatches; the root renders `nodes` and
 * routes the sidebar add/pencil actions to `openAdd` / `editCategory`.
 */
export function useElementCategoryDialogs({ switchCategory }: { switchCategory: (key: string) => void }) {
  const { state, dispatch } = useProject();
  const project = state.present;
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [showEditCustom, setShowEditCustom] = useState(false);
  const [showEditBuiltin, setShowEditBuiltin] = useState(false);
  const [editCatKey, setEditCatKey] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('Tag');
  const [newCatMultiValue, setNewCatMultiValue] = useState(true);

  const openAdd = useCallback(() => {
    setShowAddCustom(true);
    setNewCatName('');
    setNewCatIcon('Tag');
  }, []);
  const editCategory = (row: SidebarNavRow, isCustom: boolean) => {
    if (isCustom) {
      const cat = project.customCategories.find(c => c.key === row.key);
      setEditCatKey(row.key);
      setNewCatName(cat?.label || row.label);
      setNewCatIcon(cat?.icon || 'Tag');
      setNewCatMultiValue(cat?.multiValue ?? true);
      setShowEditCustom(true);
    } else {
      setEditCatKey(row.key);
      setNewCatName(row.label);
      setNewCatIcon('');
      setShowEditBuiltin(true);
    }
  };

  function updateBuiltinLabel() {
    if (!newCatName.trim()) return;
    dispatch({ type: 'SET_CATEGORY_LABEL', payload: { key: editCatKey, label: newCatName.trim() } });
    setShowEditBuiltin(false);
  }
  function createCustomCategory() {
    if (!newCatName.trim()) return;
    const slug = newCatName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const key = `_cat_${slug}`;
    dispatch({ type: 'ADD_CUSTOM_CATEGORY', payload: { key, label: newCatName.trim(), icon: newCatIcon, multiValue: newCatMultiValue } });
    setShowAddCustom(false);
    switchCategory(key);
  }
  function updateCustomCategory() {
    if (!newCatName.trim()) return;
    dispatch({ type: 'UPDATE_CUSTOM_CATEGORY', payload: { key: editCatKey, label: newCatName.trim(), icon: newCatIcon, multiValue: newCatMultiValue } });
    setShowEditCustom(false);
  }

  const nodes = (
    <>
      <AddCustomCategoryModal
        open={showAddCustom}
        onClose={() => setShowAddCustom(false)}
        name={newCatName}
        onNameChange={setNewCatName}
        catIcon={newCatIcon}
        onIconChange={setNewCatIcon}
        multiValue={newCatMultiValue}
        onMultiValueChange={setNewCatMultiValue}
        onSubmit={createCustomCategory}
      />
      <EditCustomCategoryModal
        open={showEditCustom}
        onClose={() => setShowEditCustom(false)}
        name={newCatName}
        onNameChange={setNewCatName}
        catIcon={newCatIcon}
        onIconChange={setNewCatIcon}
        multiValue={newCatMultiValue}
        onMultiValueChange={setNewCatMultiValue}
        onSubmit={updateCustomCategory}
      />
      <EditBuiltinLabelModal
        open={showEditBuiltin}
        onClose={() => setShowEditBuiltin(false)}
        name={newCatName}
        onNameChange={setNewCatName}
        onSubmit={updateBuiltinLabel}
      />
    </>
  );

  return { openAdd, editCategory, nodes };
}
