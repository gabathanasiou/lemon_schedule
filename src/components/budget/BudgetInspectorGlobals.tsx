import React from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { inputCls, useKitTheme } from '@gabriel/ui-kit';
import type { BudgetGlobal, BudgetUnit, Project } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { formatFormulaNumber } from '../../lib/budget/formulaEntry';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS, computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { buildFormulaBook, systemGlobalInfo } from '../../lib/budget/formulaBook';
import { formulaDisplayExpression, formulaErrorMessage, formulaSerializeExpression } from '../../lib/budget/formula';
import { makeBudgetGlobal } from '../../lib/budget/model';
import {
  commitBudgetGlobalEdits, globalSymbolValidationError, isLibraryCommitError, isSystemBudgetGlobal,
} from '../../lib/budget/libraryInputs';
import { analyzeBudgetGlobalUsage } from '../../lib/budget/libraryReferences';
import { isImeConfirm } from '../../lib/keys';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import Button from '../Button';
import { InspectorSection } from '../inspector';
import { FormulaField } from './FormulaField';
import { BudgetGlobalModal, type BudgetGlobalEdit } from './BudgetGlobalModal';
import { InspectorInfoButton } from './InspectorInfoButton';
import {
  GLOBAL_VALUE_PLACEHOLDER, describeGlobalUsage, globalDisplayValue, previewGlobalFormulaDraft,
} from './BudgetLibrarySections';

const inputClsForInspector = inputCls('md');

export interface BudgetInspectorGlobalsProps {
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  /** Switch to the Globals tab and focus a referenced project/system symbol. */
  focusRequest?: { symbol: string; nonce: number } | null;
  onFocusHandled?: () => void;
  /** Return to the Library section instead of opening a second editor. */
  onOpenLibrary: (section: 'globals') => void;
  onCreateGlobal: (global: BudgetGlobal) => void;
  onCommitGlobalEdit: (globalId: string, edit: BudgetGlobalEdit) => string | null;
}

interface GlobalsRowProps {
  global: BudgetGlobal;
  projectGlobals: readonly BudgetGlobal[];
  model: BudgetModel;
  systemValues: Record<string, number>;
  systemMissingDates: Record<string, boolean>;
  units: readonly BudgetUnit[];
  canEdit: boolean;
  onCommitGlobalEdit: (globalId: string, edit: BudgetGlobalEdit) => string | null;
  onOpenDetails: (global: BudgetGlobal, trigger: HTMLElement | null) => void;
}

function GlobalsRow({
  global, projectGlobals, model, systemValues, systemMissingDates, units,
  canEdit, onCommitGlobalEdit, onOpenDetails,
}: GlobalsRowProps) {
  const display = globalDisplayValue(global, model.globals, model.globalErrors, systemMissingDates);
  const formula = String(global.formula ?? '').trim();
  const displayFormula = formula ? formulaDisplayExpression(formula, undefined, { units }).display : '';
  const [editing, setEditing] = React.useState(false);
  const [rejectedDraft, setRejectedDraft] = React.useState<string | null>(null);
  const [commitError, setCommitError] = React.useState<string | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const infoRef = React.useRef<HTMLButtonElement>(null);
  const editorRef = React.useRef<HTMLDivElement>(null);
  const keepOpenRef = React.useRef(false);
  const rawSeed = formula ? `=${formula}` : String(global.value ?? 0);

  // Activating a row focuses its single editor (never a hover-only affordance).
  React.useEffect(() => {
    if (!editing) return undefined;
    const frame = requestAnimationFrame(() => {
      const input = editorRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
      if (!input) return;
      input.focus();
      input.select?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  // A mid-draft lock/read-only flip refuses the draft and returns to at-rest.
  React.useEffect(() => {
    if (!canEdit && editing) {
      setEditing(false);
      setRejectedDraft(null);
      setCommitError(null);
    }
  }, [canEdit, editing]);

  const entries = React.useMemo(() => (
    editing
      ? buildFormulaBook({
        system: systemValues,
        globals: [...projectGlobals],
        values: model.globals,
        errors: model.globalErrors,
        excludeSymbol: global.symbol,
        systemMissingDates,
        units: [...units],
      })
      : []
  ), [editing, global.symbol, projectGlobals, systemValues, systemMissingDates, units, model.globals, model.globalErrors]);

  const preview = React.useMemo(() => (
    editing
      ? (draft: string) => previewGlobalFormulaDraft(draft, {
        global,
        globals: [...projectGlobals],
        systemValues,
        systemMissingDates,
        units: [...units],
      })
      : undefined
  ), [editing, global, projectGlobals, systemValues, systemMissingDates, units]);

  const focusTrigger = () => {
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
      triggerRef.current?.scrollIntoView({ block: 'nearest' });
    });
  };

  const finishEditing = (focus: boolean) => {
    setEditing(false);
    setRejectedDraft(null);
    setCommitError(null);
    keepOpenRef.current = false;
    if (focus) focusTrigger();
  };

  const commit = (raw: string) => {
    if (!canEdit) return;
    keepOpenRef.current = false;
    const trimmed = raw.trim();
    // Clearing a plain value restores the previous number; clearing an
    // expression deliberately clears the formula (the backing number returns).
    let edit: BudgetGlobalEdit | null = null;
    if (!trimmed) {
      if (formula) edit = { colKey: 'formula', value: '' };
      else {
        finishEditing(true);
        return;
      }
    } else {
      edit = { colKey: 'value', value: trimmed };
    }
    const error = onCommitGlobalEdit(global.id, edit);
    if (error) {
      keepOpenRef.current = true;
      setCommitError(error);
      setRejectedDraft(raw);
      return;
    }
    finishEditing(true);
  };

  const label = global.symbol.trim().toUpperCase() || global.symbol;
  const rowLabel = `Global ${label}`;
  return (
    <div
      className="flex flex-col gap-0.5 py-1 first:pt-0 last:pb-0"
      data-budget-inspector-global={global.id}
      data-budget-inspector-global-symbol={label}
    >
      <div className={`flex min-h-8 items-center gap-1.5 pointer-coarse:min-h-11 ${editing ? 'items-start' : ''}`}>
        <button
          type="button"
          ref={triggerRef}
          data-global-result-trigger={global.id}
          data-budget-inspector-global-result
          aria-disabled={!canEdit ? true : undefined}
          aria-label={editing
            ? `Editing value for ${global.symbol}`
            : canEdit
              ? `Edit value for ${global.symbol}, currently ${display.text}`
              : `${global.symbol}, ${display.text}`}
          title={display.error
            ? `Error ${display.error}: ${formulaErrorMessage(display.error)}`
            : canEdit
              ? `${rowLabel} — activate to edit the value`
              : `${rowLabel} — evaluated result`}
          onClick={() => {
            if (!canEdit) return;
            setCommitError(null);
            setRejectedDraft(null);
            setEditing(true);
          }}
          className={`flex min-w-0 flex-1 items-center justify-between gap-2 self-stretch rounded px-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)] ${canEdit ? 'hover:bg-[var(--ui-item-hover-bg)]' : 'cursor-default'}`}
        >
          <span className="min-w-0 break-words font-mono text-[11px] font-medium uppercase text-[color:var(--ui-text-strong)]" title={global.symbol}>
            {global.symbol}
          </span>
          <span
            className={`shrink-0 text-right text-[11px] font-semibold tabular-nums ${display.error || display.missingDates ? 'text-[color:var(--ui-warning-text)]' : 'text-[color:var(--ui-text-strong)]'}`}
          >
            {display.text}
          </span>
        </button>
        <InspectorInfoButton
          ref={infoRef}
          label={`Open details for ${global.symbol}`}
          title={`Open details for ${global.symbol}`}
          onClick={() => onOpenDetails(global, infoRef.current)}
          testId={`details-${global.id}`}
        />
      </div>
      {!editing && (formula || global.description || display.error || display.missingDates) && (
        <div className="flex flex-col gap-0.5 text-[10px] leading-snug text-[color:var(--ui-text-muted)]">
          {display.error ? (
            <p role="alert" className="text-[color:var(--ui-danger-text)]" data-budget-global-inline-error>
              Error {display.error} — {formulaErrorMessage(display.error)}
            </p>
          ) : display.missingDates ? (
            <p data-budget-global-missing-dates>Dates not set. Formulas use 0 until dates are set.</p>
          ) : null}
          {formula ? (
            <p className="break-words font-mono" title={`=${formula}`}>= {displayFormula}</p>
          ) : global.description ? (
            <p className="break-words">{global.description}</p>
          ) : null}
        </div>
      )}
      {editing && (
        <div
          ref={editorRef}
          className="space-y-1 rounded border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-1.5"
          data-budget-inspector-global-editor={global.id}
          onBlur={event => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            const related = event.relatedTarget as Element | null;
            if (related?.closest?.('[role="dialog"], [data-formula-popover], .ui-menu')) return;
            if (keepOpenRef.current) return;
            finishEditing(false);
          }}
          onKeyDownCapture={event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            finishEditing(true);
          }}
        >
          <FormulaField
            value={rejectedDraft ?? rawSeed}
            onCommit={commit}
            entries={entries}
            readOnly={!canEdit}
            ariaLabel={`Value for ${global.symbol}`}
            placeholder={GLOBAL_VALUE_PLACEHOLDER}
            preserveEntryPrefix
            units={units}
            preview={preview}
          />
          <p className="text-[10px] leading-snug text-[color:var(--ui-text-faint)]">
            {formula ? 'A number replaces the formula.' : 'Enter a number or =formula.'}
          </p>
          {commitError && (
            <div className="flex items-start justify-between gap-2">
              <p className="text-[10px] leading-snug text-[color:var(--ui-danger-text)]" role="alert" data-budget-global-inline-error>
                Not saved. {commitError} Last value: {display.text}.
              </p>
              <button
                type="button"
                className="shrink-0 text-[10px] font-medium text-[color:var(--ui-text-strong)] underline"
                onClick={() => finishEditing(true)}
              >
                Revert
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function BudgetInspectorGlobals({
  project, model, readOnly, focusRequest, onFocusHandled, onOpenLibrary, onCreateGlobal, onCommitGlobalEdit,
}: BudgetInspectorGlobalsProps) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const units = model.budget.units || [];
  const budgetGlobals = model.budget.globals || [];
  const projectGlobals = React.useMemo(
    () => budgetGlobals.filter(global => !isSystemBudgetGlobal(global)),
    [budgetGlobals],
  );
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  const activeLocked = !!model.version.locked;
  const canEdit = !readOnly && !activeLocked;
  const editDenied = activeLocked
    ? 'Version locked — shared globals can’t be edited here.'
    : readOnly
      ? 'View only — shared globals cannot be edited.'
      : null;
  const unitBindings = React.useMemo(
    () => formulaDisplayExpression('', undefined, { units }).bindings,
    [units],
  );

  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const [detailGlobalId, setDetailGlobalId] = React.useState<string | null>(null);
  const detailGlobal = detailGlobalId
    ? projectGlobals.find(global => global.id === detailGlobalId) ?? null
    : null;
  const [detailTrigger, setDetailTrigger] = React.useState<HTMLElement | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [newSymbol, setNewSymbol] = React.useState('');
  const [newValue, setNewValue] = React.useState('');
  const [newError, setNewError] = React.useState<string | null>(null);
  const [createdId, setCreatedId] = React.useState<string | null>(null);
  const symbolInputRef = React.useRef<HTMLInputElement>(null);
  const valueInputRef = React.useRef<HTMLInputElement>(null);
  const addButtonRef = React.useRef<HTMLSpanElement>(null);
  const dirtyRef = React.useRef(false);
  dirtyRef.current = adding && (newSymbol.trim() !== '' || newValue.trim() !== '');
  React.useEffect(() => registerInFlightEdits(() => dirtyRef.current), []);

  // Detail modal closes back to its trigger (focus restoration).
  const closeDetail = () => {
    setDetailGlobalId(null);
    const trigger = detailTrigger;
    setDetailTrigger(null);
    if (trigger) requestAnimationFrame(() => trigger.focus());
  };

  const openDetail = (global: BudgetGlobal, trigger: HTMLElement | null) => {
    setDetailTrigger(trigger);
    setDetailGlobalId(global.id);
  };

  const closeAdd = (focusTrigger = true) => {
    setAdding(false);
    setNewSymbol('');
    setNewValue('');
    setNewError(null);
    if (focusTrigger) requestAnimationFrame(() => addButtonRef.current?.querySelector('button')?.focus());
  };

  const submitNewGlobal = () => {
    if (!canEdit) return;
    const requested = newSymbol.trim().toUpperCase();
    if (!requested) { setNewError('Enter a global symbol.'); return; }
    const symbolFailure = globalSymbolValidationError(requested);
    if (symbolFailure) { setNewError(symbolFailure); return; }
    if (projectGlobals.some(global => global.symbol.trim().toUpperCase() === requested)) {
      setNewError(`Another global already uses “${requested}”.`);
      return;
    }
    const unitCollision = units.find(unit => unit.name.trim().toUpperCase() === requested);
    if (unitCollision) { setNewError(`A unit already uses “${unitCollision.name}”.`); return; }
    const rawValue = newValue.trim();
    if (!rawValue) { setNewError('Enter a value. Use 0 for zero.'); return; }
    let valueInput = rawValue;
    if (valueInput.startsWith('=') && valueInput.slice(1).trim()) {
      const serialized = formulaSerializeExpression(valueInput.slice(1).trim(), unitBindings);
      if ('error' in serialized) { setNewError(serialized.error); return; }
      valueInput = `=${serialized.expression}`;
    }
    const created = makeBudgetGlobal({ symbol: requested, value: 0 });
    const result = commitBudgetGlobalEdits(
      [...projectGlobals, created],
      [{ row: projectGlobals.length, colKey: 'value', value: valueInput }],
      { units },
    );
    if (isLibraryCommitError(result)) { setNewError(result.error); return; }
    const saved = result.value[result.value.length - 1];
    setNewError(null);
    setAdding(false);
    setNewSymbol('');
    setNewValue('');
    onCreateGlobal(saved);
    setCreatedId(saved.id);
  };

  // Focus/scroll a referenced global (Line formulas → Globals destination).
  React.useEffect(() => {
    if (!focusRequest) return;
    const upper = focusRequest.symbol.trim().toUpperCase();
    const project = projectGlobals.find(global => global.symbol.trim().toUpperCase() === upper);
    if (project) {
      setCreatedId(project.id);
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

  // Focus/scroll a newly created row's value trigger after the parent writes it.
  React.useEffect(() => {
    if (!createdId) return;
    const target = window.requestAnimationFrame(() => {
      const button = document.querySelector<HTMLElement>(`[data-global-result-trigger="${createdId}"]`);
      if (!button) return;
      button.scrollIntoView({ block: 'nearest' });
      button.focus();
      setCreatedId(null);
    });
    return () => window.cancelAnimationFrame(target);
  }, [createdId, projectGlobals]);

  // Focus the symbol input when opening Add global (keyboard-friendly).
  React.useEffect(() => {
    if (adding) symbolInputRef.current?.focus();
  }, [adding]);

  const scheduleCount = ADVERTISED_SYSTEM_GLOBAL_KEYS.length;
  const newPreview = React.useMemo(() => {
    if (!adding || !newValue.trim()) return null;
    const raw = newValue.trim();
    if (!raw.startsWith('=')) {
      const n = Number(raw);
      return Number.isFinite(n) ? `Result: ${formatFormulaNumber(n)}` : null;
    }
    const symbol = newSymbol.trim().toUpperCase() || 'NEW_GLOBAL';
    const preview = previewGlobalFormulaDraft(raw, {
      global: { id: '__new__', symbol },
      globals: [...projectGlobals, { id: '__new__', symbol, value: 0 } as BudgetGlobal],
      systemValues: systemGlobals.values,
      systemMissingDates: systemGlobals.missingDates,
      units: [...units],
    });
    if (!preview) return null;
    return preview.error ? `Preview: ${preview.error}` : `Result: ${preview.result}`;
  }, [adding, newValue, newSymbol, projectGlobals, systemGlobals, units]);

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
      <InspectorSection label="Project globals">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">
            {projectGlobals.length} {projectGlobals.length === 1 ? 'global' : 'globals'}
          </span>
          {canEdit && !adding && (
            <span ref={addButtonRef} className="inline-flex">
              <Button
                variant="outline"
                theme={kitTheme}
                disabled={!canEdit}
                onClick={() => { setNewError(null); setAdding(true); }}
                data-budget-inspector-new-global
                aria-label="Add global"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add global
              </Button>
            </span>
          )}
        </div>
        {projectGlobals.length === 0 ? (
          <div className="space-y-1 text-[10.5px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-inspector-globals-empty>
            {readOnly ? (
              <p>No project globals. Schedule values are available below.</p>
            ) : (
              <>
                <p>Reuse a number in several formulas. Add CAMERAS with a value of 2, then enter =CAMERAS * SHOOT_DAYS in Qty.</p>
                <p>For starter globals, open Library → Globals.</p>
              </>
            )}
            <button
              type="button"
              className="text-[10px] font-medium text-[color:var(--ui-text-strong)] underline"
              onClick={() => onOpenLibrary('globals')}
            >
              Manage globals in Library
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--ui-border)]" data-budget-inspector-globals-list>
            {projectGlobals.map(global => (
              <GlobalsRow
                key={global.id}
                global={global}
                projectGlobals={projectGlobals}
                model={model}
                systemValues={systemGlobals.values}
                systemMissingDates={systemGlobals.missingDates}
                units={units}
                canEdit={canEdit}
                onCommitGlobalEdit={onCommitGlobalEdit}
                onOpenDetails={openDetail}
              />
            ))}
          </div>
        )}
        {adding && canEdit && (
          <div className="space-y-1.5 rounded border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-1.5" data-budget-global-quick-create>
            <div className="flex items-center gap-1.5">
              <input
                ref={symbolInputRef}
                className={`${inputClsForInspector} min-w-0 flex-1 text-[11px] uppercase`}
                value={newSymbol}
                onChange={event => { setNewSymbol(event.target.value); setNewError(null); }}
                placeholder="Symbol"
                aria-label="New global symbol"
                aria-invalid={!!newError}
                spellCheck={false}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !isImeConfirm(event)) {
                    event.preventDefault();
                    valueInputRef.current?.focus();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    closeAdd();
                  }
                }}
              />
              <input
                ref={valueInputRef}
                className={`${inputClsForInspector} min-w-0 w-24 text-[11px]`}
                value={newValue}
                onChange={event => { setNewValue(event.target.value); setNewError(null); }}
                placeholder="Value / =formula"
                aria-label="New global value"
                aria-invalid={!!newError}
                spellCheck={false}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !isImeConfirm(event)) {
                    event.preventDefault();
                    submitNewGlobal();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    closeAdd();
                  }
                }}
              />
            </div>
            <p className="text-[10px] text-[color:var(--ui-text-faint)]" data-budget-global-quick-preview>
              {newPreview ?? 'Number or =formula. Enter a value; use 0 for zero.'}
            </p>
            {newError && (
              <p className="text-[10px] leading-snug text-[color:var(--ui-danger-text)]" role="alert" data-budget-global-quick-error>
                {newError}
              </p>
            )}
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                aria-label="Cancel new global"
                title="Cancel (Esc)"
                onClick={() => closeAdd()}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Create global"
                title="Add global (Enter)"
                onClick={submitNewGlobal}
                className="inline-flex h-7 items-center gap-1 rounded border border-[color:var(--ui-border)] px-2 text-[10.5px] font-medium text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" /> Add global
              </button>
            </div>
          </div>
        )}
      </InspectorSection>

      <InspectorSection label="Schedule values">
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
              Live from the schedule and calendar. Manage system definitions in Library → Globals.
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
