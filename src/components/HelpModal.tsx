/**
 * HelpModal — the Schedule tab's own Help & Shortcuts modal. Its internal Seg
 * tab bar switches between section groups: Editing, Moving, Scheduling, Tools
 * and Dictionary. Each tab keeps its OWN help modal; shared chrome/primitives
 * live in `help/HelpShell.tsx`.
 *
 * When adding controls, shortcuts or interactions to the stripboard, update
 * the matching card in `help/ScheduleHelp.tsx` (and `help/dictionaryData.ts`
 * for new terms).
 */

import React from 'react';
import { HelpModalShell, HelpTabBar } from './help/HelpShell';
import { ScheduleEditingSections, ScheduleMovingSections, ScheduleSchedulingSections, ScheduleToolsSections } from './help/ScheduleHelp';
import { DictionaryHelp } from './help/DictionaryHelp';

export type ScheduleHelpTab = 'editing' | 'moving' | 'scheduling' | 'tools' | 'dictionary';

const SCHEDULE_HELP_TABS: { v: ScheduleHelpTab; l: string }[] = [
  { v: 'editing', l: 'Editing' },
  { v: 'moving', l: 'Moving' },
  { v: 'scheduling', l: 'Scheduling' },
  { v: 'tools', l: 'Tools' },
  { v: 'dictionary', l: 'Dictionary' },
];

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export default function HelpModal({ open, onClose }: HelpModalProps) {
  const [tab, setTab] = React.useState<ScheduleHelpTab>('editing');
  React.useEffect(() => {
    if (open) setTab('editing');
  }, [open]);

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      scrollKey={tab}
      tabs={<HelpTabBar value={tab} options={SCHEDULE_HELP_TABS} onChange={v => setTab(v as ScheduleHelpTab)} ariaLabel="Schedule help sections" />}
    >
      {tab === 'editing' ? (
        <ScheduleEditingSections />
      ) : tab === 'moving' ? (
        <ScheduleMovingSections />
      ) : tab === 'scheduling' ? (
        <ScheduleSchedulingSections />
      ) : tab === 'tools' ? (
        <ScheduleToolsSections />
      ) : (
        <DictionaryHelp groups={['schedule', 'reports']} />
      )}
    </HelpModalShell>
  );
}
