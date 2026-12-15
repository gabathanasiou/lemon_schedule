import React from 'react';
import { ChevronDown, Copy, Table2 } from 'lucide-react';
import DropdownMenu from './DropdownMenu';
import DropdownItem from './DropdownItem';
import Button from './Button';
import { ContextMenuItem } from './ContextMenu';
import {
  copyTableTrailing,
  formatCopyTableLabel,
  type TableCopyScope,
  type TableCopySummary,
} from '../lib/tableCopy';

/**
 * Shared whole-table copy UI (roadmap 403) — used inside the Glide View menus,
 * the Glide cell context menus and the classic manager toolbars, so every
 * surface has the same two explicit actions and disclosure.
 */

export interface TableCopyMenuProps {
  summary: TableCopySummary;
  onCopy: (scope: TableCopyScope) => void | Promise<void>;
  /** Disable both actions (e.g. while a host has no grid yet). */
  disabled?: boolean;
  /** Optional section heading inside a shared menu (View menu) — omitted for
   *  the standalone Copy menu where the heading would be redundant. */
  group?: string;
}

const SCOPE_LABEL: Record<TableCopyScope, string> = {
  view: 'Copy table (current view)',
  all: 'Copy all data columns',
};

function CopyScopeIcon({ scope }: { scope: TableCopyScope }) {
  return scope === 'view'
    ? <Copy className="w-3.5 h-3.5 shrink-0" />
    : <Table2 className="w-3.5 h-3.5 shrink-0" />;
}

/** Dropdown rows for the kit `GlideViewMenu` `extraItems` slot (and any other
 *  DropdownMenu). */
export function TableCopyDropdownItems({ summary, onCopy, disabled, group }: TableCopyMenuProps) {
  const scopeItem = (scope: TableCopyScope) => {
    const full = formatCopyTableLabel(scope, summary);
    const trailing = copyTableTrailing(scope, summary);
    return (
      <DropdownItem
        key={scope}
        group={group}
        onClick={() => { void onCopy(scope); }}
        disabled={disabled}
        icon={<CopyScopeIcon scope={scope} />}
        trailing={(
          <span
            data-copy-table-count={scope}
            title={full}
            className="max-w-[9rem] truncate text-[10px] tabular-nums text-[color:var(--ui-text-faint)]"
          >
            {trailing}
          </span>
        )}
      >
        {SCOPE_LABEL[scope]}
      </DropdownItem>
    );
  };
  return <>{scopeItem('view')}{scopeItem('all')}</>;
}

/** Context-menu variant (same labels, scope disclosure and icons). */
export function TableCopyContextItems({ summary, onCopy, disabled }: TableCopyMenuProps) {
  const scopeItem = (scope: TableCopyScope) => (
    <ContextMenuItem
      key={scope}
      onClick={() => { void onCopy(scope); }}
      disabled={disabled}
      icon={<CopyScopeIcon scope={scope} />}
      trailing={(
        <span
          data-copy-table-count={scope}
          title={formatCopyTableLabel(scope, summary)}
          className="ml-3 max-w-[9rem] truncate text-[10px] tabular-nums text-[color:var(--ui-text-faint)]"
        >
          {copyTableTrailing(scope, summary)}
        </span>
      )}
    >
      {SCOPE_LABEL[scope]}
    </ContextMenuItem>
  );
  return <>{scopeItem('view')}{scopeItem('all')}</>;
}

/** Classic manager toolbar menu: a plain `Copy ▾` button opening the two
 *  actions (keyboard + touch reachable, not hover-only). */
export function TableCopyMenuButton({ summary, onCopy, disabled }: TableCopyMenuProps) {
  const [open, setOpen] = React.useState(false);
  const run = (scope: TableCopyScope) => {
    setOpen(false);
    void onCopy(scope);
  };
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-72"
      theme="light"
      trigger={(
        <Button data-copy-table-trigger>
          <Copy className="w-3.5 h-3.5 shrink-0" /> Copy
          <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
        </Button>
      )}
    >
      <TableCopyDropdownItems summary={summary} onCopy={run} disabled={disabled} />
    </DropdownMenu>
  );
}
