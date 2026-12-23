import React, { useState } from 'react';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import ToolbarMoreButton from '../ToolbarMoreButton';

export interface BudgetAction {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  disabled?: boolean;
}

/** Budget and Cost Report share the same overflow menu. */
export function BudgetMenuButton({
  actions, width = 'w-56', title,
}: {
  actions: BudgetAction[];
  width?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width={width}
      theme="light"
      trigger={<ToolbarMoreButton theme="light" title={title} />}
    >
      {actions.map(action => (
        <DropdownItem
          key={action.label}
          icon={action.icon}
          disabled={action.disabled}
          onClick={() => { setOpen(false); action.onClick(); }}
        >
          {action.label}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );
}
