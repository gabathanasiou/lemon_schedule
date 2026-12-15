import React, { useMemo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import SidebarNav, { type SidebarNavRow } from '../SidebarNav';
import type { ManagerShellConfig } from '../../lib/managerShell';
import type { CrewRole } from '../../types';
import { useManagerTableSizes } from '../../lib/managerTable';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { ManagerSearchHit } from '../../lib/managerSearch';

/**
 * Category sidebar shared by the Classic and Glide views of a manager
 * workspace (roadmap 405). Same roles/types rows, counts, department groups,
 * add/rename/delete actions and deep record search in both views.
 */
export default function ManagerWorkspaceSidebar({
  config,
  categories,
  categoryKey,
  countTotal,
  onSelect,
  onAdd,
  onRename,
  onDelete,
  searchItems,
  onSearchSelect,
  locked,
}: {
  config: ManagerShellConfig;
  categories: CrewRole[];
  categoryKey: string;
  countTotal: (key: string) => number;
  onSelect: (key: string) => void;
  onAdd: () => void;
  onRename: (row: SidebarNavRow) => void;
  onDelete: (key: string) => void;
  searchItems: SearchMenuItem[];
  onSearchSelect: (hit: ManagerSearchHit, query: string) => void;
  locked: boolean;
}) {
  const sizes = useManagerTableSizes();
  const sidebarRows: SidebarNavRow[] = useMemo(
    () => categories.map(c => ({ key: c.key, label: c.label, count: countTotal(c.key), group: config.categoryGroup?.(c) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categories, config, countTotal],
  );

  const renderRowActions = (row: SidebarNavRow, active: boolean) => (
    <>
      <button
        onClick={(e) => { e.stopPropagation(); onRename(row); }}
        disabled={locked}
        title={`Rename ${config.categorySingular}`}
        className="p-0.5 rounded transition-colors hover:bg-[var(--ui-row-hover-bg)] disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <Pencil style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(row.key); }}
        disabled={locked}
        title={`Delete ${config.categorySingular}`}
        className={`p-0.5 rounded transition-colors ${active ? 'hover:bg-red-900/50' : 'hover:bg-red-100'} disabled:opacity-30 disabled:cursor-not-allowed`}
      >
        <Trash2 style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-red-400" />
      </button>
    </>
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
    />
  );
}
