/**
 * BudgetHelpModal — the Budget tab's own Help & Shortcuts modal. Its internal
 * tab bar switches between section groups: Shortcuts, Sheet, Formulas, Costs,
 * Library and Dictionary. Shared chrome/primitives live in
 * `../help/HelpShell.tsx`; the responsive wrapping tablist is the shared
 * `ModalTabs` primitive (labels wrap instead of clipping on narrow screens).
 *
 * When adding controls, shortcuts or interactions to the Budget tab, update
 * the matching card in `../help/BudgetHelp.tsx` (and `../help/dictionaryData.ts`
 * for new terms).
 */

import React from 'react';
import { HelpModalShell } from '../help/HelpShell';
import { HelpSearchField, HelpSearchResults, useHelpModalSearch, type HelpOpenTarget } from '../help/HelpSearch';
import {
  BudgetCostSections, BudgetFormulasSections, BudgetLibrarySections,
  BudgetSheetSections, BudgetShortcutsSections,
} from '../help/BudgetHelp';
import { DictionaryHelp } from '../help/DictionaryHelp';
import { ModalTabPanel, ModalTabs } from '../ModalTabs';
import { IS_COARSE } from '../../lib/device';

type BudgetHelpTab = 'shortcuts' | 'sheet' | 'formulas' | 'costs' | 'library' | 'dictionary';

const BUDGET_HELP_TABS: { id: BudgetHelpTab; label: string }[] = [
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'sheet', label: 'Sheet' },
  { id: 'formulas', label: 'Formulas' },
  { id: 'costs', label: 'Costs' },
  { id: 'library', label: 'Settings' },
  { id: 'dictionary', label: 'Dictionary' },
];

const HELP_ID_BASE = 'budget-help';

interface BudgetHelpModalProps {
  open: boolean;
  onClose: () => void;
  target?: HelpOpenTarget | null;
  onTargetConsumed?: () => void;
}

export function BudgetHelpModal({ open, onClose, target, onTargetConsumed }: BudgetHelpModalProps) {
  const [tab, setTab] = React.useState<BudgetHelpTab>('shortcuts');
  const { query, setQuery, hits, highlight, setHighlight } = useHelpModalSearch({
    open, modal: 'Budget', target, onTargetConsumed, onTabChange: id => setTab(id as BudgetHelpTab),
  });
  React.useEffect(() => {
    if (open && !target) {
      setTab('shortcuts');
      setQuery('');
    }
    // Only reset when the modal opens normally; a header search target owns
    // the initial tab for that open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const selectHit = (hit: (typeof hits)[number]) => {
    setTab(hit.tab.toLowerCase() as BudgetHelpTab);
    setQuery('');
    setHighlight({ title: hit.title, body: hit.body, nonce: Date.now() });
  };

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      modalName="Budget"
      scrollKey={query.trim() ? `search:${query}` : `${tab}:${highlight?.nonce || ''}`}
      search={<HelpSearchField query={query} onQueryChange={setQuery} resultCount={hits.length} />}
      tabs={(
        <ModalTabs
          value={tab}
          onChange={v => { setTab(v as BudgetHelpTab); setQuery(''); }}
          options={BUDGET_HELP_TABS}
          ariaLabel="Budget help sections"
          idBase={HELP_ID_BASE}
          mountedPanels={[tab]}
        />
      )}
    >
      {query.trim() ? (
        <HelpSearchResults query={query} hits={hits} onSelect={selectHit} />
      ) : (
        <ModalTabPanel idBase={HELP_ID_BASE} tab={tab} className={IS_COARSE ? 'space-y-4' : 'space-y-3'}>
          {tab === 'shortcuts' ? (
            <BudgetShortcutsSections />
          ) : tab === 'sheet' ? (
            <BudgetSheetSections />
          ) : tab === 'formulas' ? (
            <BudgetFormulasSections />
          ) : tab === 'costs' ? (
            <BudgetCostSections />
          ) : tab === 'library' ? (
            <BudgetLibrarySections />
          ) : (
            <DictionaryHelp groups={['budget', 'reports']} />
          )}
        </ModalTabPanel>
      )}
    </HelpModalShell>
  );
}
