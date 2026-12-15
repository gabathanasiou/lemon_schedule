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
  { id: 'library', label: 'Library' },
  { id: 'dictionary', label: 'Dictionary' },
];

const HELP_ID_BASE = 'budget-help';

interface BudgetHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function BudgetHelpModal({ open, onClose }: BudgetHelpModalProps) {
  const [tab, setTab] = React.useState<BudgetHelpTab>('shortcuts');
  React.useEffect(() => {
    if (open) setTab('shortcuts');
  }, [open]);

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      scrollKey={tab}
      tabs={(
        <ModalTabs
          value={tab}
          onChange={v => setTab(v as BudgetHelpTab)}
          options={BUDGET_HELP_TABS}
          ariaLabel="Budget help sections"
          idBase={HELP_ID_BASE}
          mountedPanels={[tab]}
        />
      )}
    >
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
    </HelpModalShell>
  );
}
