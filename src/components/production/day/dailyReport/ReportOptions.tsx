import React, { useState } from 'react';
import { Ellipsis, Handshake, Moon, Timer, Wallet } from 'lucide-react';
import DropdownMenu from '../../../DropdownMenu';
import DropdownItem from '../../../DropdownItem';
import DropdownDivider from '../../../DropdownDivider';
import Button from '../../../Button';

export function ReportOptions({ payroll, rest, agreements, profiles }: {
  payroll?: () => void;
  rest?: () => void;
  agreements?: () => void;
  profiles?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const select = (action: () => void) => { setOpen(false); action(); };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} theme="light" width="w-56"
      trigger={<Button theme="light" variant="subtle" aria-label="Report options" title="Report options"
        icon={<Ellipsis className="size-4" />} />}>
      {payroll && <DropdownItem icon={<Wallet className="size-3.5" />} onClick={() => select(payroll)}>Payroll &amp; overtime…</DropdownItem>}
      {rest && <DropdownItem icon={<Moon className="size-3.5" />} onClick={() => select(rest)}>Turnaround…</DropdownItem>}
      {payroll && agreements && <DropdownDivider />}
      {agreements && <DropdownItem icon={<Handshake className="size-3.5" />} onClick={() => select(agreements)}>Pay agreements…</DropdownItem>}
      {profiles && <DropdownItem icon={<Timer className="size-3.5" />} onClick={() => select(profiles)}>Overtime profiles…</DropdownItem>}
    </DropdownMenu>
  );
}
