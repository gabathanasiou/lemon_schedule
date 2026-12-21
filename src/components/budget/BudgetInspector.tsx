import { BudgetLinePanel } from './BudgetLinePanel';
import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { Seg, useKitTheme } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGroup, Project } from '../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../lib/budget/calc';
import { BUDGET_LIBRARY_SECTIONS, type BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import DropdownItem from '../DropdownItem';
import DropdownMenu from '../DropdownMenu';
import { InspectorSurfaceContext } from '../inspector';
import { BudgetInspectorGlobals } from './BudgetInspectorGlobals';
import { BudgetInspectorLine } from './BudgetInspectorLine';
import { BudgetInspectorVersion } from './BudgetInspectorVersion';
import { DockedInspectorPresence } from '../inspector/InspectorPresence';
import { BudgetDefinitionEditor, type BudgetDefinitionTarget } from './BudgetDefinitionEditor';
import type { BudgetGlobalEdit } from './BudgetGlobalModal';

type InspectorTab = 'line' | 'version' | 'globals';
export interface InspectorGlobalFocus { symbol: string; nonce: number; }
const INSPECTOR_TAB_STORAGE_KEY = 'lemon_schedule_budget_inspector_tab';
const INSPECTOR_LIBRARY_SECTIONS: BudgetLibrarySectionId[] = ['general', 'overtime', 'fringes', 'groups', 'globals', 'units', 'currencies', 'markups'];

export interface BudgetInspectorProps {
  open: boolean;
  editor?: Omit<React.ComponentProps<typeof BudgetLinePanel>, 'adjustments' | 'project' | 'model' | 'readOnly'>;
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  selectedLine?: ComputedBudgetLine | null;
  onClose: () => void;
  onOpenLibrary: (section: BudgetLibrarySectionId) => void;
  onSetGroupExcluded: (groupId: string, excluded: boolean) => void;
  onSetLibraryGroups: (groups: BudgetGroup[]) => void;
  onSetLibraryFringes: (fringes: BudgetFringe[]) => void;
  onAssignLineGroups: (lineId: string, groups: string[]) => void;
  onAssignLineFringes: (lineId: string, fringes: string[]) => void;
  onCommitGlobalEdit: (globalId: string, edit: BudgetGlobalEdit) => string | null;
}

function resolveInitialTab(): InspectorTab {
  try {
    const stored = localStorage.getItem(INSPECTOR_TAB_STORAGE_KEY);
    if (stored === 'line' || stored === 'fringes') return 'line';
    if (stored === 'version' || stored === 'groups') return 'version';
    if (stored === 'globals') return 'globals';
  } catch { /* ignore */ }
  return 'line';
}

/**
 * Budget Inspector shell (RM-450): mode/tab routing, sticky destination header,
 * Library routing, shared definition editing and docked
 * presence. The Line/Version/Globals bodies are focused props-in components
 * (BudgetInspectorLine / BudgetInspectorVersion / BudgetInspectorGlobals) over
 * the same canonical budget model — never a second calculation or editor.
 */
function InspectorContent({
  editor, project, model, readOnly, selectedLine, tab, onTabChange, onOpenLibrary, onClose,
  onSetGroupExcluded, onSetLibraryGroups, onSetLibraryFringes, onAssignLineGroups, onAssignLineFringes,
  onCommitGlobalEdit, focusGlobal, onFocusGlobalHandled, onInspectGlobal,
}: Omit<BudgetInspectorProps, 'open'> & {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  focusGlobal: InspectorGlobalFocus | null;
  onFocusGlobalHandled: () => void;
  onInspectGlobal: (symbol: string) => void;
}) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const [editingDefinition, setEditingDefinition] = React.useState<BudgetDefinitionTarget | null>(null);
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const lineContent = (
        <BudgetInspectorLine
          assignmentsOnly={!!editor}
          project={project}
          model={model}
          readOnly={readOnly}
          selectedLine={selectedLine}
          onSetLibraryFringes={onSetLibraryFringes}
          onInspectGlobal={onInspectGlobal}
          onSetLibraryGroups={onSetLibraryGroups}
          onAssignLineGroups={onAssignLineGroups}
          onAssignLineFringes={onAssignLineFringes}
          onEditGroup={id => setEditingDefinition({ kind: 'group', id })}
          onEditFringe={id => setEditingDefinition({ kind: 'fringe', id })}
        />
  );
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-budget-inspector-content
    >
      {editor ? (
        <BudgetLinePanel {...editor} model={model} project={project} readOnly={readOnly} adjustments={lineContent} />
      ) : <>
      <div
        className={`shrink-0 px-3 flex items-center gap-2 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] py-2`}
      >
        <div className="min-w-0 flex-1"><Seg stretch
          ariaLabel="Inspector view"
          value={tab}
          options={[{ v: 'line', l: 'Line' }, { v: 'version', l: 'Version' }, { v: 'globals', l: 'Globals' }]}
          onChange={value => onTabChange(value as InspectorTab)}
        /></div>
        <DropdownMenu
          open={libraryOpen}
          onOpenChange={setLibraryOpen}
          width="w-44"
          theme={kitTheme}
          trigger={
            <button
              type="button"
              aria-label="Open Library section"
              title="Open a shared Library section"
              data-budget-inspector-library
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)] pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          }
        >
          {INSPECTOR_LIBRARY_SECTIONS.map(id => (
            <DropdownItem
              key={id}
              onClick={() => { setLibraryOpen(false); onOpenLibrary(id); }}
              data-inspector-library-item={id}
            >
              {BUDGET_LIBRARY_SECTIONS.find(section => section.id === id)?.label || id}
            </DropdownItem>
          ))}
        </DropdownMenu>
        {onClose && (
          <button
            type="button"
            aria-label="Close inspector"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)] pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto scrollbar-custom p-3 [&>section]:shrink-0">
      {tab === 'line' && lineContent}

      {tab === 'version' && (
        <BudgetInspectorVersion
          project={project}
          model={model}
          readOnly={readOnly}
          onEditFringe={id => setEditingDefinition({ kind: 'fringe', id })}
          onSetLibraryFringes={onSetLibraryFringes}
          onSetGroupExcluded={onSetGroupExcluded}
          onSetLibraryGroups={onSetLibraryGroups}
          onEditGroup={id => setEditingDefinition({ kind: 'group', id })}
        />
      )}

      {tab === 'globals' && (
        <BudgetInspectorGlobals
          project={project}
          model={model}
          readOnly={readOnly}
          focusRequest={focusGlobal}
          onFocusHandled={onFocusGlobalHandled}
          onOpenLibrary={section => onOpenLibrary(section)}
          onCommitGlobalEdit={onCommitGlobalEdit}
        />
      )}
      </div>

      </>}
      <BudgetDefinitionEditor
        target={editingDefinition}
        fringes={fringes}
        groups={groups}
        units={units}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly || !!model.version.locked}
        onClose={() => setEditingDefinition(null)}
        onSaveFringe={(id, patch) => {
          onSetLibraryFringes(fringes.map(fringe => (fringe.id === id ? { ...fringe, ...patch, id: fringe.id } : fringe)));
          setEditingDefinition(null);
        }}
        onSaveGroup={(id, patch) => {
          onSetLibraryGroups(groups.map(group => (group.id === id ? { ...group, ...patch } : group)));
          setEditingDefinition(null);
        }}
      />
    </div>
  );
}

export function BudgetInspector(props: BudgetInspectorProps) {
  const { open } = props;
  const [tab, setTab] = React.useState<InspectorTab>(resolveInitialTab);
  const [focusGlobal, setFocusGlobal] = React.useState<InspectorGlobalFocus | null>(null);
  React.useEffect(() => {
    if (open) {
      setTab(resolveInitialTab());
      setFocusGlobal(null);
    }
  }, [open]);
  const changeTab = (next: InspectorTab) => {
    setTab(next);
    try { localStorage.setItem(INSPECTOR_TAB_STORAGE_KEY, next); } catch { /* ignore */ }
  };
  const inspectGlobal = (symbol: string) => {
    setFocusGlobal({ symbol, nonce: Date.now() });
    changeTab('globals');
  };
  return (
    <DockedInspectorPresence
      open={open}
      id="budget-inspector"
      ariaLabel="Budget inspector"
      dataAttrs={{ 'data-budget-inspector': 'side' }}
      className="w-[380px] @max-[560px]/budget-workspace:w-full shrink-0 border-l border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] flex flex-col min-h-0"
    >
      <InspectorSurfaceContext.Provider value="panel">
        <InspectorContent {...props} tab={tab} onTabChange={changeTab} focusGlobal={focusGlobal}
          onFocusGlobalHandled={() => setFocusGlobal(null)} onInspectGlobal={inspectGlobal} />
      </InspectorSurfaceContext.Provider>
    </DockedInspectorPresence>
  );
}
