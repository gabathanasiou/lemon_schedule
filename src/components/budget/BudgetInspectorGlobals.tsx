import { useInspectorRows } from './useBudgetLibraryRows';
import { useBudgetGlobalGrid } from './useBudgetGlobalGrid';
import { BudgetLibraryTable } from './BudgetLibraryTable';
import React from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { Project } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { formatFormulaNumber } from '../../lib/budget/formulaEntry';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS } from '../../lib/budget/scheduleSync';
import { systemGlobalInfo } from '../../lib/budget/formulaBook';
import { analyzeBudgetGlobalUsage } from '../../lib/budget/libraryReferences';
import Button from '../Button';
import { InspectorSection } from '../inspector';
import { BudgetGlobalModal, type BudgetGlobalEdit } from './BudgetGlobalModal';

const globalColumns = [
  { key: 'symbol', label: 'Symbol', width: 165, editable: true },
  { key: 'value', label: 'Value', width: 122, editable: true, align: 'right' as const },
];

export interface BudgetInspectorGlobalsProps {
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  /** Switch to the Globals tab and focus a referenced project/system symbol. */
  focusRequest?: { symbol: string; nonce: number } | null;
  onFocusHandled?: () => void;
  /** Return to the Library section instead of opening a second editor. */
  onOpenLibrary: (section: 'globals') => void;
  onCommitGlobalEdit: (globalId: string, edit: BudgetGlobalEdit) => string | null;
}

export function BudgetInspectorGlobals({
  project, model, readOnly, focusRequest, onFocusHandled, onOpenLibrary, onCommitGlobalEdit,
}: BudgetInspectorGlobalsProps) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const units = model.budget.units || [];
  const budgetGlobals = model.budget.globals || [];
  const { globalRows, projectGlobals: entries, systemGlobals, getGlobalEditor, getGlobalFormula, globalRowTooltip, applyGlobalLibraryEdits } = useBudgetGlobalGrid(project, model, readOnly);
  const projectGlobals = React.useMemo(() => entries.map(entry => entry.global), [entries]);
  const [failure, setFailure] = React.useState<{ message: string; nonce: number }>();
  const activeLocked = !!model.version.locked;
  const canEdit = !readOnly && !activeLocked;
  const editDenied = activeLocked
    ? 'Version locked — shared globals can’t be edited here.'
    : readOnly
      ? 'View only — shared globals cannot be edited.'
      : null;
  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const [detailGlobalId, setDetailGlobalId] = React.useState<string | null>(null);
  const detailGlobal = detailGlobalId
    ? projectGlobals.find(global => global.id === detailGlobalId) ?? null
    : null;
  const [referencedId, setReferencedId] = React.useState<string | null>(null);
  const { add, table } = useInspectorRows(model.budget, !canEdit, 'globals', globalRows.length);
  const closeDetail = () => setDetailGlobalId(null);

  // Focus/scroll a referenced global (Line formulas → Globals destination).
  React.useEffect(() => {
    if (!focusRequest) return;
    const upper = focusRequest.symbol.trim().toUpperCase();
    const project = projectGlobals.find(global => global.symbol.trim().toUpperCase() === upper);
    if (project) {
      setReferencedId(project.id);
      onFocusHandled?.();
      return;
    }
    const isSystem = (ADVERTISED_SYSTEM_GLOBAL_KEYS as readonly string[]).includes(upper);
    if (isSystem) {
      if (!scheduleOpen) {
        setScheduleOpen(true);
        return;
      }
      requestAnimationFrame(() => {
        const row = document.querySelector<HTMLElement>(`[data-system-global="${upper}"]`);
        row?.scrollIntoView({ block: 'nearest' });
        row?.focus();
        onFocusHandled?.();
      });
      return;
    }
    onFocusHandled?.();
  }, [focusRequest, projectGlobals, scheduleOpen, onFocusHandled]);

  const restore = React.useMemo(() => {
    const rowIndex = projectGlobals.findIndex(global => global.id === referencedId);
    if (rowIndex < 0) return null;
    const rowKey = `global:${referencedId}`;
    return { token: Date.now(), scroll: { rowIndex, rowKey, offset: 0 }, selection: { rowIndex, rowKey, colKey: 'value' } };
  }, [referencedId, projectGlobals]);
  React.useEffect(() => { if (restore) setReferencedId(null); }, [restore]);

  const scheduleCount = ADVERTISED_SYSTEM_GLOBAL_KEYS.length;

  return (
    <>
      <p className="text-[10.5px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-inspector-globals-scope>
        Shared across all budget versions. Changing a value updates formulas that use it.
      </p>
      {editDenied && (
        <p className="text-[10px] leading-snug text-[color:var(--ui-text-faint)]" data-budget-inspector-edit-denied>
          {editDenied}
        </p>
      )}
      <InspectorSection flat label={`Project globals · ${projectGlobals.length}`} action={canEdit && (
        <Button variant="subtle" theme={kitTheme} onClick={add} data-budget-inspector-new-global>
          <Plus className="size-3.5" aria-hidden="true" /> Add global
        </Button>
      )}>
        {projectGlobals.length === 0 ? (
          <div className="space-y-1 text-[10.5px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-inspector-globals-empty>
            {readOnly ? (
              <p>No project globals. Schedule values are available below.</p>
            ) : (
              <>
                <p>Reuse a number in several formulas. Add CAMERAS with a value of 2, then enter =CAMERAS * SHOOT_DAYS in Qty.</p>
                <p>For starter globals, open Budget Settings → Globals.</p>
              </>
            )}
            <button
              type="button"
              className="text-[10px] font-medium text-[color:var(--ui-text-strong)] underline"
              onClick={() => onOpenLibrary('globals')}
            >
              Manage globals in Settings
            </button>
          </div>
        ) : (
          <BudgetLibraryTable compact hideHeader title="Project globals" scopeKey="globals" columns={globalColumns}
            rows={globalRows} readOnly={!canEdit} getEditor={getGlobalEditor} getFormula={getGlobalFormula}
            rowTooltip={globalRowTooltip} {...table} viewRestore={restore ?? table.viewRestore} cellError={(row, key) => key === 'value' && !!row.error}
            onEdit={setDetailGlobalId}
            error={failure?.message} errorNonce={failure?.nonce} onDismissError={() => setFailure(undefined)}
            onCommit={edits => {
              const message = applyGlobalLibraryEdits(edits);
              setFailure(message ? { message, nonce: Date.now() } : undefined);
            }} />
        )}
      </InspectorSection>

      <InspectorSection flat label="Schedule values">
        <button
          type="button"
          aria-expanded={scheduleOpen}
          onClick={() => setScheduleOpen(open => !open)}
          className="flex min-h-8 w-full items-center gap-1.5 rounded px-0.5 py-0.5 text-left text-[10px] text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] pointer-coarse:min-h-11"
        >
          <ChevronDown className={`h-3 w-3 shrink-0 transition-transform ${scheduleOpen ? '' : '-rotate-90'}`} aria-hidden="true" />
          <span>{scheduleCount} schedule values</span>
          <span className="ml-auto text-[10px] text-[color:var(--ui-text-faint)]">Read-only</span>
        </button>
        {scheduleOpen && (
          <div className="divide-y divide-[var(--ui-border)]" data-budget-inspector-system-values>
            {ADVERTISED_SYSTEM_GLOBAL_KEYS.map(key => {
              const info = systemGlobalInfo(key);
              const error = model.globalErrors[key];
              const missing = systemGlobals.missingDates[key] === true;
              const raw = systemGlobals.values[key];
              const shown = error
                ? error
                : missing
                  ? 'Dates not set'
                  : typeof raw === 'number' && Number.isFinite(raw)
                    ? formatFormulaNumber(raw)
                    : '—';
              return (
                <div
                  key={key}
                  role="listitem"
                  tabIndex={-1}
                  data-system-global={key}
                  data-system-global-missing={!error && missing ? 'true' : undefined}
                  title={missing ? `${info.detail} Set the calendar dates to measure this value.` : info.detail}
                  className="flex items-baseline justify-between gap-2 rounded px-0.5 py-1 text-[10.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
                >
                  <span className="min-w-0 break-words">
                    <code className="select-all font-mono text-[10.5px] text-[color:var(--ui-text-strong)]">{key}</code>
                    <span className="block text-[9.5px] leading-snug text-[color:var(--ui-text-faint)]">{info.label}</span>
                  </span>
                  <span
                    className={`shrink-0 text-right tabular-nums ${error || missing ? 'text-[color:var(--ui-warning-text)]' : 'text-[color:var(--ui-text-strong)]'}`}
                    data-system-global-value
                  >
                    {shown}
                  </span>
                </div>
              );
            })}
            <p className="pt-1 text-[10px] leading-snug text-[color:var(--ui-text-faint)]">
              Live from the schedule and calendar. Manage system definitions in Budget Settings → Globals.
            </p>
          </div>
        )}
      </InspectorSection>

      {detailGlobal && (
        <BudgetGlobalModal
          open
          global={detailGlobal}
          globals={budgetGlobals}
          systemValues={systemGlobals.values}
          values={model.globals}
          errors={model.globalErrors}
          systemMissingDates={systemGlobals.missingDates}
          usage={analyzeBudgetGlobalUsage(model.budget, detailGlobal.id)}
          units={units}
          readOnly={!canEdit}
          onClose={closeDetail}
          onCommitEdit={onCommitGlobalEdit}
        />
      )}
    </>
  );
}

export default BudgetInspectorGlobals;
