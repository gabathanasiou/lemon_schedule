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
import { HelpSearchField, HelpSearchResults, useHelpModalSearch, type HelpOpenTarget } from './help/HelpSearch';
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
  target?: HelpOpenTarget | null;
  onTargetConsumed?: () => void;
}

export default function HelpModal({ open, onClose, target, onTargetConsumed }: HelpModalProps) {
  const [tab, setTab] = React.useState<ScheduleHelpTab>('editing');
  const { query, setQuery, hits, highlight, setHighlight } = useHelpModalSearch({
    open, modal: 'Schedule', target, onTargetConsumed, onTabChange: id => setTab(id as ScheduleHelpTab),
  });
  React.useEffect(() => {
    if (open && !target) {
      setTab('editing');
      setQuery('');
    }
    // Only reset when the modal opens normally; a header search target owns
    // the initial tab for that open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const selectHit = (hit: (typeof hits)[number]) => {
    setTab(hit.tab.toLowerCase() as ScheduleHelpTab);
    setQuery('');
    setHighlight({ title: hit.title, body: hit.body, nonce: Date.now() });
  };

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      modalName="Schedule"
      scrollKey={query.trim() ? `search:${query}` : `${tab}:${highlight?.nonce || ''}`}
      search={<HelpSearchField query={query} onQueryChange={setQuery} resultCount={hits.length} />}
      tabs={<HelpTabBar value={tab} options={SCHEDULE_HELP_TABS} onChange={v => { setTab(v as ScheduleHelpTab); setQuery(''); }} ariaLabel="Schedule help sections" />}
    >
      {query.trim() ? (
        <HelpSearchResults query={query} hits={hits} onSelect={selectHit} />
      ) : tab === 'editing' ? (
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
