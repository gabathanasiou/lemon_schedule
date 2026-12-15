import React, { useMemo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import SidebarNav, { type SidebarNavRow } from '../SidebarNav';
import type { ManagerShellConfig } from '../../lib/managerShell';
import type { CrewRole } from '../../types';
import { useManagerTableSizes } from '../../lib/managerTable';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { ManagerSearchHit } from '../../lib/managerSearch';
import { MANAGER_ALL_CATEGORY_KEY } from '../../lib/managerWorkspace';

/** Row action buttons stay real buttons for keyboard/tests, but the row's
 *  reveal wrapper disables pointer events until the row is hovered/focused so
 *  hidden icons never intercept a row-selection click. */

/**
 * Category sidebar shared by the Classic and Glide views of a manager
 * workspace (roadmap 405). Same roles/types rows, counts, department groups,
 * add/rename/delete actions and deep record search in both views. Glide adds a
 * leading "All roles" / "All types" row (roadmap 434) that shows everyone.
 */
export default function ManagerWorkspaceSidebar({
  config,
  categories,
  categoryKey,
  countTotal,
  all,
  onSelect,
  onAdd,
  onRename,
  onDelete,
  searchItems,
  onSearchSelect,
  locked,
  drawer = false,
  onCloseSidebar,
}: {
  config: ManagerShellConfig;
  categories: CrewRole[];
  categoryKey: string;
  countTotal: (key: string) => number;
  all?: { label: string; count: number } | null;
  onSelect: (key: string) => void;
  onAdd: () => void;
  onRename: (row: SidebarNavRow) => void;
  onDelete: (key: string) => void;
  searchItems: SearchMenuItem[];
  onSearchSelect: (hit: ManagerSearchHit, query: string) => void;
  locked: boolean;
  drawer?: boolean;
  onCloseSidebar?: () => void;
}) {
  const sizes = useManagerTableSizes();
  const sidebarRows: SidebarNavRow[] = useMemo(() => [
    ...(all ? [{ key: MANAGER_ALL_CATEGORY_KEY, label: all.label, count: all.count }] : []),
    ...categories.map(c => ({ key: c.key, label: c.label, count: countTotal(c.key), group: config.categoryGroup?.(c) })),
  ], [all, categories, config, countTotal]);

  const renderRowActions = (row: SidebarNavRow, active: boolean) => (
    row.key === MANAGER_ALL_CATEGORY_KEY ? null : (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRename(row); }}
        disabled={locked}
        title={`Rename ${config.categorySingular}`}
        aria-label={`Rename ${config.categorySingular}`}
        className="p-0.5 rounded transition-colors hover:bg-[var(--ui-row-hover-bg)] disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <Pencil style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
      </button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onDelete(row.key); }}
        disabled={locked}
        title={`Delete ${config.categorySingular}`}
        aria-label={`Delete ${config.categorySingular}`}
        className={`p-0.5 rounded transition-colors ${active ? 'hover:bg-red-900/50' : 'hover:bg-red-100'} disabled:opacity-30 disabled:cursor-not-allowed`}
      >
        <Trash2 style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-red-400" />
      </button>
    </>
    )
  );

  return (
    <SidebarNav
      title={config.sidebarTitle}
      rows={sidebarRows}
      activeKey={categoryKey}
      onSelect={onSelect}
      onAdd={onAdd}
      addLabel={config.addScopeLabel}
      addDisabled={locked}
      renderRowActions={renderRowActions}
      searchItems={searchItems}
      onSearchSelect={onSearchSelect}
      resizable={!drawer}
      fluid={drawer}
      onClose={drawer ? onCloseSidebar : undefined}
      rowActionsAsSiblings
    />
  );
}
