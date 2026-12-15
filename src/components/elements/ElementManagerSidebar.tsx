import React from 'react';
import { Pencil, Eye, EyeOff, Trash2 } from 'lucide-react';
import { useProject, PROTECTED_CATEGORIES } from '../../store';
import { useDialog } from '../Dialog';
import SidebarNav, { SidebarNavRow } from '../SidebarNav';
import { CAT_ICONS, getCustomIcon } from '../../lib/categories';
import type { Project } from '../../types';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { ManagerSearchHit } from '../../lib/managerSearch';
import { useManagerTableSizes } from '../../lib/managerTable';

export interface ElementSidebarCategoryKey {
  key: string;
  isCustom: boolean;
  isHidden: boolean;
}

export interface ElementManagerSidebarProps {
  project: Project;
  category: string;
  allCategoryKeys: ElementSidebarCategoryKey[];
  categoryLabelOf: (key: string, isCustom: boolean) => string;
  countTotal: (key: string) => number;
  searchItems: SearchMenuItem[];
  onSearchSelect: (hit: ManagerSearchHit, query: string) => void;
  onSelectCategory: (key: string) => void;
  onAddCustom: () => void;
  onEditCategory: (row: SidebarNavRow, isCustom: boolean) => void;
  isMergePending: () => boolean;
}

/**
 * Element Manager category sidebar + row actions (roadmap 330 split from the
 * composition root). Keeps the existing SidebarNav, category search DOM and
 * edit/hide/unhide/delete actions intact across both manager views.
 */
export default function ElementManagerSidebar({
  project,
  category,
  allCategoryKeys,
  categoryLabelOf,
  countTotal,
  searchItems,
  onSearchSelect,
  onSelectCategory,
  onAddCustom,
  onEditCategory,
  isMergePending,
}: ElementManagerSidebarProps) {
  const { dispatch, locked } = useProject();
  const dialog = useDialog();
  const sizes = useManagerTableSizes();

  const renderRowActions = (row: SidebarNavRow, active: boolean) => {
    const key = row.key;
    const isCustom = key.startsWith('_cat_');
    const isHidden = !!row.dimmed;
    const isProtected = PROTECTED_CATEGORIES.has(key);
    const showHideToggle = !isCustom && !isProtected;
    const showDelete = isCustom;
    const hoverCls = active ? 'hover:bg-white/10' : 'hover:bg-black/10';
    // Inner actions are spans (role=button), NOT <button>s — they live inside
    // the row's own <button> and nested buttons are invalid HTML.
    const actionCls = (extra: string) => `row-action-hit p-0.5 rounded transition-colors cursor-pointer select-none ${extra} ${locked ? 'opacity-30 cursor-not-allowed pointer-events-none' : ''}`;
    return (
      <>
        <span
          role="button"
          tabIndex={-1}
          aria-disabled={locked}
          onClick={(e) => {
            e.stopPropagation();
            if (locked) return;
            onEditCategory(row, isCustom);
          }}
          className={actionCls(hoverCls)}
        >
          <Pencil style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
        </span>
        {showHideToggle && !isHidden && (
          <span
            role="button"
            tabIndex={-1}
            aria-disabled={locked}
            onClick={async (e) => {
              e.stopPropagation();
              if (locked) return;
              const ok = await dialog.confirm({ title: `Hide "${row.label}"?`, message: 'Category will be hidden from all views.', danger: true, suppressKey: 'lemon_schedule_dnwa_hide_category' });
              if (ok) {
                dispatch({ type: 'HIDE_CATEGORY', payload: key });
                if (category === key) onSelectCategory('cast');
              }
            }}
            className={actionCls(hoverCls)}
          >
            <EyeOff style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
          </span>
        )}
        {showHideToggle && isHidden && (
          <span
            role="button"
            tabIndex={-1}
            aria-disabled={locked}
            onClick={(e) => {
              e.stopPropagation();
              if (locked) return;
              dispatch({ type: 'SHOW_CATEGORY', payload: key });
            }}
            className={actionCls(hoverCls)}
            title="Unhide category"
          >
            <Eye style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
          </span>
        )}
        {showDelete && (
          <span
            role="button"
            tabIndex={-1}
            aria-disabled={locked}
            onClick={async (e) => {
              e.stopPropagation();
              if (locked) return;
              if (isMergePending()) return; // a merge confirmation owns the commit
              const ok = await dialog.confirm({ title: `Delete "${row.label}"?`, message: 'Category and all its data will be permanently deleted.', danger: true, suppressKey: 'lemon_schedule_dnwa_delete_category' });
              if (ok) {
                dispatch({ type: 'DELETE_CUSTOM_CATEGORY', payload: key });
                if (category === key) onSelectCategory('cast');
              }
            }}
            className={actionCls(active ? 'hover:bg-red-900/50' : 'hover:bg-red-100')}
          >
            <Trash2 style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-red-400" />
          </span>
        )}
      </>
    );
  };

  return (
    <SidebarNav
      title="Categories"
      rows={allCategoryKeys.map(({ key, isCustom, isHidden }) => ({
        key,
        label: categoryLabelOf(key, isCustom),
        icon: isCustom ? getCustomIcon(project.customCategories.find(c => c.key === key)?.icon || 'Tag') : CAT_ICONS[key],
        dimmed: isHidden,
        italic: !isCustom && !!project.categoryLabels?.[key],
        count: countTotal(key),
      }))}
      activeKey={category}
      onSelect={onSelectCategory}
      onAdd={onAddCustom}
      addLabel="Add Custom"
      addDisabled={locked}
      renderRowActions={renderRowActions}
      searchItems={searchItems}
      onSearchSelect={onSearchSelect}
    />
  );
}
