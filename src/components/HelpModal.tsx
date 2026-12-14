/**
 * HelpModal — the ONE tabbed Help & Shortcuts modal (Schedule, Calendar,
 * Budget, Dictionary). Every `?` button opens it on its own tab
 * (`initialTab`), and the Seg tab bar switches between them in place.
 *
 * Shared chrome/primitives live in `help/HelpShell.tsx`; each tab's content
 * lives in `help/*Help.tsx`. When adding controls, shortcuts or interactions
 * to a tab, update that tab's content module (and the shared General section
 * for app-wide shortcuts).
 */

import React from 'react';
import Seg from './Seg';
import { HelpModalShell } from './help/HelpShell';
import { ScheduleHelpSections } from './help/ScheduleHelp';
import { CalendarHelpSections } from './help/CalendarHelp';
import { BudgetHelpSections } from './help/BudgetHelp';
import { DictionaryHelpSections } from './help/DictionaryHelp';

export type HelpTab = 'schedule' | 'calendar' | 'budget' | 'dictionary';

export const HELP_TABS: { v: HelpTab; l: string }[] = [
  { v: 'schedule', l: 'Schedule' },
  { v: 'calendar', l: 'Calendar' },
  { v: 'budget', l: 'Budget' },
  { v: 'dictionary', l: 'Dictionary' },
];

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  /** Tab shown when the modal opens — each toolbar's `?` passes its own. */
  initialTab?: HelpTab;
}

export default function HelpModal({ open, onClose, initialTab = 'schedule' }: HelpModalProps) {
  const [tab, setTab] = React.useState<HelpTab>(initialTab);
  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      scrollKey={tab}
      tabs={
        <Seg
          variant="track"
          stretch
          tablist
          ariaLabel="Help sections"
          value={tab}
          options={HELP_TABS}
          onChange={v => setTab(v as HelpTab)}
        />
      }
    >
      {tab === 'schedule' ? (
        <ScheduleHelpSections />
      ) : tab === 'calendar' ? (
        <CalendarHelpSections />
      ) : tab === 'budget' ? (
        <BudgetHelpSections />
      ) : (
        <DictionaryHelpSections />
      )}
    </HelpModalShell>
  );
}
