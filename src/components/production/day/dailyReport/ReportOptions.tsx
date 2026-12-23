import React, { useState } from 'react';
import { Handshake, Moon, Timer, Wallet } from 'lucide-react';
import DropdownMenu from '../../../DropdownMenu';
import DropdownItem from '../../../DropdownItem';
import DropdownDivider from '../../../DropdownDivider';
import ToolbarMoreButton from '../../../ToolbarMoreButton';
import { settingsCommands } from '../../../../lib/workspaceSettings';

export function ReportOptions({ payroll, rest, agreements, profiles }: {
  payroll?: () => void;
  rest?: () => void;
  agreements?: () => void;
  profiles?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const settings = settingsCommands('production', { agreements, profiles });
  if (!payroll && !rest && !settings.length) return null;
  const select = (action: () => void) => { setOpen(false); action(); };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} theme="light" width="w-56"
      trigger={<ToolbarMoreButton theme="light" variant="subtle" aria-label="Report options" />}>
      {payroll && <DropdownItem icon={<Wallet className="size-3.5" />} onClick={() => select(payroll)}>Payroll &amp; overtime…</DropdownItem>}
      {rest && <DropdownItem icon={<Moon className="size-3.5" />} onClick={() => select(rest)}>Turnaround…</DropdownItem>}
      {(payroll || rest) && settings.length > 0 && <DropdownDivider />}
      {settings.map(command => {
        const Icon = command.id === 'agreements' ? Handshake : Timer;
        return <DropdownItem key={command.id} icon={<Icon className="size-3.5" />} onClick={() => select(command.open)}>{command.label}…</DropdownItem>;
      })}
    </DropdownMenu>
  );
}
