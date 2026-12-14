import React, { useState } from 'react';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import Button from '../Button';

export interface BudgetAction {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  disabled?: boolean;
}

/**
 * A grouped action menu for the Budget/Cost Report toolbars (roadmaps 363 +
 * 406): More → Import/Export and other grouped actions share one icon-first
 * trigger whose label reveals on hover / keyboard focus / while its menu is
 * open. Glyphs follow the action icon canon (`Download`, `FileUp`).
 */
export function BudgetMenuButton({
  icon, label, actions, width = 'w-56', disabled, title,
}: {
  icon: React.ReactNode;
  label: string;
  actions: BudgetAction[];
  width?: string;
  disabled?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width={width}
      theme="light"
      trigger={
        <Button
          theme="light"
          icon={icon}
          collapse
          revealOnHover
          aria-label={label}
          disabled={disabled}
          title={title ?? label}
        >
          {label}
        </Button>
      }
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
