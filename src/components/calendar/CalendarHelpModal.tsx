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
import { HelpSearchField, HelpSearchResults, useHelpModalSearch, type HelpOpenTarget } from '../help/HelpSearch';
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
  target?: HelpOpenTarget | null;
  onTargetConsumed?: () => void;
}

export function CalendarHelpModal({ open, onClose, target, onTargetConsumed }: CalendarHelpModalProps) {
  const [tab, setTab] = React.useState<CalendarHelpTab>('strips');
  const { query, setQuery, hits, highlight, setHighlight } = useHelpModalSearch({
    open, modal: 'Calendar', target, onTargetConsumed, onTabChange: id => setTab(id as CalendarHelpTab),
  });
  React.useEffect(() => {
    if (open && !target) {
      setTab('strips');
      setQuery('');
    }
    // Only reset when the modal opens normally; a header search target owns
    // the initial tab for that open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const selectHit = (hit: (typeof hits)[number]) => {
    setTab(hit.tab.toLowerCase() as CalendarHelpTab);
    setQuery('');
    setHighlight({ title: hit.title, body: hit.body, nonce: Date.now() });
  };

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      modalName="Calendar"
      scrollKey={query.trim() ? `search:${query}` : `${tab}:${highlight?.nonce || ''}`}
      search={<HelpSearchField query={query} onQueryChange={setQuery} resultCount={hits.length} />}
      tabs={<HelpTabBar value={tab} options={CALENDAR_HELP_TABS} onChange={v => { setTab(v as CalendarHelpTab); setQuery(''); }} ariaLabel="Calendar help sections" />}
    >
      {query.trim() ? (
        <HelpSearchResults query={query} hits={hits} onSelect={selectHit} />
      ) : tab === 'strips' ? (
        <CalendarStripsSections />
      ) : tab === 'events' ? (
        <CalendarEventsSections />
      ) : (
        <DictionaryHelp groups={['schedule', 'reports']} />
      )}
    </HelpModalShell>
  );
}
