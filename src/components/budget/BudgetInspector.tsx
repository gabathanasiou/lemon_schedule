import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGlobal, BudgetGroup, Project } from '../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../lib/budget/calc';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import { uniqueGeneratedName } from '../../lib/budget/libraryInputs';
import { BUDGET_LIBRARY_SECTIONS, type BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import DropdownItem from '../DropdownItem';
import DropdownMenu from '../DropdownMenu';
import Modal from '../Modal';
import { InspectorSeg, InspectorSurfaceContext } from '../inspector';
import { BudgetInspectorGlobals } from './BudgetInspectorGlobals';
import { BudgetInspectorLine } from './BudgetInspectorLine';
import { BudgetInspectorVersion } from './BudgetInspectorVersion';
import { DockedInspectorPresence } from '../inspector/InspectorPresence';
import {
  BudgetCreateModal, BudgetFringeFormModal, BudgetGroupFormModal,
  type BudgetCreateRequest,
} from './BudgetEntityForms';
import type { BudgetGlobalEdit } from './BudgetGlobalModal';

type InspectorTab = 'line' | 'version' | 'globals';
export interface InspectorGlobalFocus { symbol: string; nonce: number; }
const INSPECTOR_TAB_STORAGE_KEY = 'lemon_schedule_budget_inspector_tab';
const INSPECTOR_LIBRARY_SECTIONS: BudgetLibrarySectionId[] = ['general', 'overtime', 'fringes', 'groups', 'globals', 'units', 'currencies', 'markups'];

export interface BudgetInspectorProps {
  open: boolean;
  narrow: boolean;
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
  onCreateGlobal: (global: BudgetGlobal) => void;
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
 * Library routing, shared modal/draft ownership and narrow overlay vs docked
 * presence. The Line/Version/Globals bodies are focused props-in components
 * (BudgetInspectorLine / BudgetInspectorVersion / BudgetInspectorGlobals) over
 * the same canonical budget model — never a second calculation or editor.
 */
function InspectorContent({
  project, model, readOnly, selectedLine, tab, onTabChange, onOpenLibrary, onClose, narrow,
  onSetGroupExcluded, onSetLibraryGroups, onSetLibraryFringes, onAssignLineGroups, onAssignLineFringes,
  onCreateGlobal, onCommitGlobalEdit, focusGlobal, onFocusGlobalHandled, onInspectGlobal,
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
  const selectedLineId = selectedLine?.line.id;
  const [pendingCreate, setPendingCreate] = React.useState<BudgetCreateRequest | null>(null);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingFringeId, setEditingFringeId] = React.useState<string | null>(null);
  const [quickGroupLineOpen, setQuickGroupLineOpen] = React.useState(false);
  const [quickGroupVersionOpen, setQuickGroupVersionOpen] = React.useState(false);
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const quickDirtyRef = React.useRef(false);
  quickDirtyRef.current = quickGroupLineOpen || quickGroupVersionOpen;
  React.useEffect(() => registerInFlightEdits(() => quickDirtyRef.current), []);
  React.useEffect(() => {
    setQuickGroupLineOpen(false);
  }, [selectedLineId]);
  const editingGroup = editingGroupId ? groups.find(group => group.id === editingGroupId) : undefined;
  const editingFringe = editingFringeId ? fringes.find(fringe => fringe.id === editingFringeId) : undefined;

  return (
    <div
      className={narrow ? 'flex min-h-0 flex-col' : 'flex min-h-0 flex-1 flex-col'}
      data-budget-inspector-content
    >
      <div
        className={`${narrow ? 'sticky top-0 z-10 px-4' : 'shrink-0 px-3'} flex items-center gap-2 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] py-2`}
      >
        <InspectorSeg
          label="Inspector view"
          value={tab}
          options={[{ v: 'line', l: 'Line' }, { v: 'version', l: 'Version' }, { v: 'globals', l: 'Globals' }]}
          onChange={value => onTabChange(value as InspectorTab)}
        />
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
            title="Collapse inspector"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)] pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className={narrow ? 'flex flex-col gap-3 px-4 py-3' : 'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto scrollbar-custom px-3 pb-3'}>
      {tab === 'line' && (
        <BudgetInspectorLine
          project={project}
          model={model}
          readOnly={readOnly}
          selectedLine={selectedLine}
          narrow={narrow}
          onClose={onClose}
          onInspectGlobal={onInspectGlobal}
          onSetLibraryGroups={onSetLibraryGroups}
          onAssignLineGroups={onAssignLineGroups}
          onAssignLineFringes={onAssignLineFringes}
          onEditGroup={setEditingGroupId}
          onEditFringe={setEditingFringeId}
          onStartNewFringe={() => setPendingCreate({
            groupNames: [],
            fringeNames: [uniqueGeneratedName('New Fringe', fringes.map(fringe => fringe.name))],
          })}
          quickGroupOpen={quickGroupLineOpen}
          onQuickGroupOpenChange={setQuickGroupLineOpen}
        />
      )}

      {tab === 'version' && (
        <BudgetInspectorVersion
          project={project}
          model={model}
          readOnly={readOnly}
          onSetGroupExcluded={onSetGroupExcluded}
          onSetLibraryGroups={onSetLibraryGroups}
          quickGroupOpen={quickGroupVersionOpen}
          onQuickGroupOpenChange={setQuickGroupVersionOpen}
          onEditGroup={setEditingGroupId}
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
          onCreateGlobal={onCreateGlobal}
          onCommitGlobalEdit={onCommitGlobalEdit}
        />
      )}
      </div>

      <BudgetCreateModal
        open={!!pendingCreate}
        request={pendingCreate}
        groups={groups}
        fringes={fringes}
        units={units}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly}
        onCancel={() => setPendingCreate(null)}
        onConfirm={({ groups: createdGroups, fringes: createdFringes }) => {
          setPendingCreate(null);
          if (createdGroups.length > 0) onSetLibraryGroups([...groups, ...createdGroups]);
          if (createdFringes.length > 0) onSetLibraryFringes([...fringes, ...createdFringes]);
        }}
      />
      {editingGroup && (
        <BudgetGroupFormModal
          open
          group={editingGroup}
          groups={groups}
          readOnly={readOnly}
          onClose={() => setEditingGroupId(null)}
          onSave={patch => {
            onSetLibraryGroups(groups.map(group => (group.id === editingGroup.id ? { ...group, ...patch } : group)));
            setEditingGroupId(null);
          }}
        />
      )}
      {editingFringe && (
        <BudgetFringeFormModal
          open
          fringe={editingFringe}
          fringes={fringes}
          units={units}
          settingsPosting={settings.fringePosting}
          readOnly={readOnly}
          onClose={() => setEditingFringeId(null)}
          onSave={patch => {
            onSetLibraryFringes(fringes.map(fringe => (fringe.id === editingFringe.id ? { ...fringe, ...patch, id: fringe.id } : fringe)));
            setEditingFringeId(null);
          }}
        />
      )}
    </div>
  );
}

/** Optional sheet-side inspector. Desktop = collapsible/animated right panel;
 *  narrow = the same content in the shared modal overlay. Line is selection-
 *  focused; Version owns inclusion and adjustments; Globals is the peer
 *  shared-value destination (formula inputs every version uses). */
export function BudgetInspector(props: BudgetInspectorProps) {
  const { open, narrow, onClose } = props;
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
  const content = (withClose: boolean) => (
    <InspectorSurfaceContext.Provider value="panel">
      <InspectorContent
        {...props}
        tab={tab}
        onTabChange={changeTab}
        onClose={withClose ? onClose : undefined}
        focusGlobal={focusGlobal}
        onFocusGlobalHandled={() => setFocusGlobal(null)}
        onInspectGlobal={inspectGlobal}
      />
    </InspectorSurfaceContext.Provider>
  );
  if (narrow) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Budget inspector"
        width="max-w-md"
        footer={null}
        fit="visible-if-needed"
      >
        <div data-budget-inspector="overlay">
          {content(false)}
        </div>
      </Modal>
    );
  }
  return (
    <DockedInspectorPresence
      open={open}
      id="budget-inspector"
      ariaLabel="Budget inspector"
      dataAttrs={{ 'data-budget-inspector': 'side' }}
      className="w-[300px] shrink-0 border-l border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] flex flex-col min-h-0"
    >
      {content(true)}
    </DockedInspectorPresence>
  );
}
