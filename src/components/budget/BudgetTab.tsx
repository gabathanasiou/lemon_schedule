import React from 'react';
import { ChartColumn, Settings, Receipt, Wallet } from 'lucide-react';
import Button from '../Button';
import Modal from '../Modal';
import { ThemeScope } from '@gabriel/ui-kit';
import type { ReportDesign } from '../../types';
import { useProject } from '../../store';
import { computeBudget } from '../../lib/budget/calc';
import {
  activeBudgetVersion, makeBlankBudget,
} from '../../lib/budget/model';
import { buildBudgetFromSchedule } from '../../lib/budget/templates/fromSchedule';
import { templateBudget } from '../../lib/budget/templates';
import { defaultBudgetSettingsForProject } from '../../lib/budget/currencyDefaults';
import { generateUUID } from '../../lib/utils';
import { lockBudgetVersion } from '../../lib/budget/scheduleSync';
import { isBudgetJsonParseError, parseBudgetJsonResult } from '../../lib/budget/export';
import { useDialog } from '../Dialog';
import PageToolbar from '../PageToolbar';
import { BudgetVersionMenu } from './BudgetVersionMenu';
import { BudgetHelpModal } from './BudgetHelpModal';
import type { HelpOpenTarget } from '../help/HelpSearch';
import { HelpButton } from '../help/HelpShell';
import { BudgetEmptyState } from './BudgetEmptyState';
import type { BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import { BudgetView } from './BudgetView';
import { BudgetLibraryView } from './BudgetLibraryView';
import { ExpensesView } from './ExpensesView';

export type BudgetSubTab = 'budget' | 'cost' | 'expenses' | 'library';

/** The legacy library route opens Settings over the current working page. */
const SUB_TABS = [
  { id: 'budget' as const, label: 'Budget', icon: <Wallet className="w-3.5 h-3.5" /> },
  { id: 'cost' as const, label: 'Cost Report', icon: <ChartColumn className="w-3.5 h-3.5" /> },
  { id: 'expenses' as const, label: 'Expenses', icon: <Receipt className="w-3.5 h-3.5" /> },
];

/**
 * Budget tab root (roadmap 334 phase 1): one project read, sub-tab routing,
 * version menu and the empty state. The authoring grid/library are pure
 * props-in surfaces — they never call `useProject()` per row.
 */
export default function BudgetTab({
  subTab, onSubTabChange, onPrintDesign, helpTarget, onHelpTargetSeen,
}: {
  subTab: BudgetSubTab;
  onSubTabChange: (tab: BudgetSubTab) => void;
  onPrintDesign?: (design: ReportDesign) => void;
  helpTarget?: HelpOpenTarget | null;
  onHelpTargetSeen?: () => void;
}) {
  const { state, dispatch, readOnly, canEdit } = useProject();
  const [showHelp, setShowHelp] = React.useState(false);
  React.useEffect(() => {
    if (helpTarget?.modal === 'Budget') setShowHelp(true);
  }, [helpTarget]);
  const dialog = useDialog();
  const project = state.present;
  const model = React.useMemo(() => computeBudget(project), [project]);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const canWrite = !readOnly && canEdit;
  const version = project.budget ? activeBudgetVersion(project.budget) : undefined;
  const versionLocked = !!version?.locked;
  const locked = !canWrite || versionLocked;
  const settingsOpen = subTab === 'library';
  const previousPage = React.useRef<Exclude<BudgetSubTab, 'library'>>('budget');
  const [requestedSection, setRequestedSection] = React.useState<BudgetLibrarySectionId>();
  React.useLayoutEffect(() => {
    if (subTab !== 'library') {
      previousPage.current = subTab;
      setRequestedSection(undefined);
    }
  }, [subTab]);
  const page = settingsOpen ? previousPage.current : subTab;

  const importBudgetFile = async (file: File) => {
    const text = await file.text();
    const parsedResult = parseBudgetJsonResult(text);
    if (isBudgetJsonParseError(parsedResult)) {
      await dialog.alert({ title: 'Could not read this budget', message: parsedResult.error });
      return;
    }
    if (project.budget) {
      const ok = await dialog.confirm({
        title: 'Replace the current budget?',
        message: 'The imported budget replaces the chart, library and all versions. Undo is available.',
        danger: true,
      });
      if (!ok) return;
    }
    dispatch({ type: 'IMPORT_BUDGET', payload: { budget: parsedResult.budget } });
    onSubTabChange('budget');
  };

  const lockVersion = async () => {
    if (!project.budget || !version) return;
    const plan = lockBudgetVersion(project, version.id);
    if (plan.unresolved.length > 0) {
      await dialog.alert({
        title: `Cannot lock ${version.name} yet`,
        message: `Fix these linked quantities first so locking cannot freeze a wrong amount: ${plan.unresolved.map(item => `${item.description}: ${item.message}`).join(' ')}`,
      });
      return;
    }
    const ok = await dialog.confirm({
      title: `Lock ${version.name}?`,
      message: 'Locking freezes editing and pins every line that follows the schedule, so an approved budget cannot drift. Unlocking will not remove those pins.',
    });
    if (!ok) return;
    dispatch({ type: 'LOCK_BUDGET_VERSION', payload: { id: plan.id, pinned: plan.pinned } });
  };

  const unlockVersion = async () => {
    if (!version) return;
    const ok = await dialog.confirm({
      title: `Unlock ${version.name}?`,
      message: 'Editing is re-enabled. Lines pinned when the version was locked stay pinned.',
    });
    if (!ok) return;
    dispatch({ type: 'UNLOCK_BUDGET_VERSION', payload: version.id });
  };

  const versionMenu = project.budget && version ? (
    <BudgetVersionMenu
      budget={project.budget}
      activeVersion={version}
      locked={versionLocked}
      canEdit={canWrite}
      onSelect={(id) => dispatch({ type: 'SET_ACTIVE_BUDGET_VERSION', payload: id })}
      onCreate={() => dispatch({ type: 'NEW_BUDGET_VERSION', payload: { id: generateUUID(), name: `v${String((project.budget?.versions.length || 0) + 1).padStart(2, '0')}`, cloneFromId: null } })}
      onRename={(id, name) => dispatch({ type: 'RENAME_BUDGET_VERSION', payload: { id, name } })}
      onDuplicate={(id) => {
        const source = project.budget?.versions.find(v => v.id === id);
        dispatch({ type: 'NEW_BUDGET_VERSION', payload: { id: generateUUID(), name: `${source?.name || 'Version'} Copy`, cloneFromId: id } });
      }}
      onDelete={async (id) => {
        if (!project.budget || project.budget.versions.length <= 1) return;
        const ok = await dialog.confirm({ title: 'Delete this budget version?', message: 'It moves to the budget version trash and can be restored.', danger: true, suppressKey: 'lemon_schedule_budget_delete_version' });
        if (ok) dispatch({ type: 'DELETE_BUDGET_VERSION', payload: id });
      }}
      onRestore={(id) => dispatch({ type: 'RESTORE_BUDGET_VERSION_FROM_TRASH', payload: id })}
      onLock={() => { void lockVersion(); }}
      onUnlock={() => { void unlockVersion(); }}
    />
  ) : null;

  return (
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[var(--ui-panel-bg)] text-[color:var(--ui-text-strong)]">
      <PageToolbar
        tabs={SUB_TABS}
        activeTab={page}
        onChange={(id) => onSubTabChange(id as BudgetSubTab)}
        rightContent={
          <>
            {versionMenu}
            {model && version && <Button icon={<Settings className="size-3.5" />}
              data-presence-anchor="toolbar:budget:settings" title="Budget Settings"
              onClick={() => onSubTabChange('library')}>Settings</Button>}
            <HelpButton onClick={() => setShowHelp(true)} anchor="toolbar:budget:help" />
          </>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importBudgetFile(file);
          if (fileRef.current) fileRef.current.value = '';
        }}
      />

      {!model || !project.budget || !version ? (
        <BudgetEmptyState
          project={project}
          readOnly={!canWrite}
          onTemplate={(key) => dispatch({ type: 'APPLY_BUDGET_TEMPLATE', payload: { key, budget: templateBudget(key, defaultBudgetSettingsForProject(project)) } })}
          onFromSchedule={() => dispatch({ type: 'IMPORT_BUDGET', payload: { budget: buildBudgetFromSchedule(project) } })}
          onImport={() => fileRef.current?.click()}
        />
      ) : page === 'expenses' ? (
        <ExpensesView project={project} readOnly={!canWrite} />
      ) : (
        <BudgetView
          model={model}
          project={project}
          readOnly={locked}
          onPrintDesign={onPrintDesign}
          mode={page === 'cost' ? 'cost' : 'budget'}
          onOpenLibrary={(section) => {
            setRequestedSection(section);
            onSubTabChange('library');
          }}
        />
      )}
      {settingsOpen && model && version && (
        <Modal open title="Budget Settings" width="max-w-6xl" onClose={() => onSubTabChange(page)}>
          <div className="flex min-w-0 h-[min(76dvh,48rem)]">
            <BudgetLibraryView model={model} project={project} readOnly={locked} initialSection={requestedSection} />
          </div>
        </Modal>
      )}
      <BudgetHelpModal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        target={helpTarget?.modal === 'Budget' ? helpTarget : null}
        onTargetConsumed={onHelpTargetSeen}
      />
    </ThemeScope>
  );
}
