/**
 * CalendarHelpModal — the Calendar tab's own Help & Shortcuts modal. Its
 * internal Seg tab bar switches between section groups: Strips, Events and
 * Dictionary. Shared chrome/primitives live in `../help/HelpShell.tsx`.
 *
 * When adding controls, shortcuts or interactions to the Calendar tab, update
 * the matching card in `../help/CalendarHelp.tsx` (and
 * `../help/dictionaryData.ts` for new terms).
 */

import React from 'react';
import { HelpModalShell, HelpTabBar } from '../help/HelpShell';
import { CalendarEventsSections, CalendarStripsSections } from '../help/CalendarHelp';
import { DictionaryHelp } from '../help/DictionaryHelp';

type CalendarHelpTab = 'strips' | 'events' | 'dictionary';

const CALENDAR_HELP_TABS: { v: CalendarHelpTab; l: string }[] = [
  { v: 'strips', l: 'Strips' },
  { v: 'events', l: 'Events' },
  { v: 'dictionary', l: 'Dictionary' },
];

interface CalendarHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function CalendarHelpModal({ open, onClose }: CalendarHelpModalProps) {
  const [tab, setTab] = React.useState<CalendarHelpTab>('strips');
  React.useEffect(() => {
    if (open) setTab('strips');
  }, [open]);

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      scrollKey={tab}
      tabs={<HelpTabBar value={tab} options={CALENDAR_HELP_TABS} onChange={v => setTab(v as CalendarHelpTab)} ariaLabel="Calendar help sections" />}
    >
      {tab === 'strips' ? (
        <CalendarStripsSections />
      ) : tab === 'events' ? (
        <CalendarEventsSections />
      ) : (
        <DictionaryHelp groups={['schedule', 'reports']} />
      )}
    </HelpModalShell>
  );
}
