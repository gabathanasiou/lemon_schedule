/**
 * BudgetHelpModal — the Budget tab's own Help & Shortcuts modal. Its internal
 * Seg tab bar switches between section groups: Sheet, Cost & Expenses,
 * Library and Dictionary. Shared chrome/primitives live in
 * `../help/HelpShell.tsx`.
 *
 * When adding controls, shortcuts or interactions to the Budget tab, update
 * the matching card in `../help/BudgetHelp.tsx` (and `../help/dictionaryData.ts`
 * for new terms).
 */

import React from 'react';
import { HelpModalShell, HelpTabBar } from '../help/HelpShell';
import { BudgetCostSections, BudgetLibrarySections, BudgetSheetSections } from '../help/BudgetHelp';
import { DictionaryHelp } from '../help/DictionaryHelp';

type BudgetHelpTab = 'sheet' | 'cost' | 'library' | 'dictionary';

const BUDGET_HELP_TABS: { v: BudgetHelpTab; l: string }[] = [
  { v: 'sheet', l: 'Sheet' },
  { v: 'cost', l: 'Cost & Expenses' },
  { v: 'library', l: 'Library' },
  { v: 'dictionary', l: 'Dictionary' },
];

interface BudgetHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function BudgetHelpModal({ open, onClose }: BudgetHelpModalProps) {
  const [tab, setTab] = React.useState<BudgetHelpTab>('sheet');
  React.useEffect(() => {
    if (open) setTab('sheet');
  }, [open]);

  return (
    <HelpModalShell
      open={open}
      onClose={onClose}
      scrollKey={tab}
      tabs={<HelpTabBar value={tab} options={BUDGET_HELP_TABS} onChange={v => setTab(v as BudgetHelpTab)} ariaLabel="Budget help sections" />}
    >
      {tab === 'sheet' ? (
        <BudgetSheetSections />
      ) : tab === 'cost' ? (
        <BudgetCostSections />
      ) : tab === 'library' ? (
        <BudgetLibrarySections />
      ) : (
        <DictionaryHelp groups={['budget', 'reports']} />
      )}
    </HelpModalShell>
  );
}
