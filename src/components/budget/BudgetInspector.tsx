import React from 'react';
import { Check, ChevronDown, Info, Plus, X } from 'lucide-react';
import { inputCls, useKitTheme } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGlobal, BudgetGroup, BudgetUnit, Project } from '../../types';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { formulaDisplayExpression, formulaSerializeExpression, formulaSymbols } from '../../lib/budget/formula';
import { isImeConfirm } from '../../lib/keys';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import { combinedGroupSubtotalCents, planBudgetGroupToggle } from '../../lib/budget/groups';
import { formatMoney } from '../../lib/budget/format';
import { makeBudgetGlobal } from '../../lib/budget/model';
import { uniqueGeneratedName, commitBudgetGlobalEdits, globalSymbolValidationError, isLibraryCommitError, isSystemBudgetGlobal } from '../../lib/budget/libraryInputs';
import { BUDGET_LIBRARY_SECTIONS, type BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import { GroupColorDot } from './GroupColorDot';
import Button from '../Button';
import Checkbox from '../Checkbox';
import DropdownItem from '../DropdownItem';
import DropdownMenu from '../DropdownMenu';
import Modal from '../Modal';
import Seg from '../Seg';
import { InspectorSection, InspectorSurfaceContext } from '../inspector';
import { DockedInspectorPresence } from '../inspector/InspectorPresence';
import {
  BudgetCreateModal, BudgetFringeFormModal, BudgetGroupFormModal, GroupQuickCreateRow,
  type BudgetCreateRequest,
} from './BudgetEntityForms';
import type { BudgetGlobalEdit } from './BudgetGlobalModal';

type InspectorTab = 'line' | 'version';
const INSPECTOR_TAB_STORAGE_KEY = 'lemon_schedule_budget_inspector_tab';
const INSPECTOR_LIBRARY_SECTIONS: BudgetLibrarySectionId[] = ['general', 'overtime', 'fringes', 'groups', 'globals', 'units', 'currencies', 'markups'];
const inputClsForInspector = inputCls('md');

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
  onDeleteGlobal: (globalId: string) => void;
}

function signedMoney(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  const abs = formatMoney(Math.abs(cents), settings);
  return cents > 0 ? `+${abs}` : cents < 0 ? `−${abs}` : formatMoney(0, settings);
}

function fringeRateLabel(fringe: BudgetFringe, units: readonly BudgetUnit[], settings: Parameters<typeof formatMoney>[1]): string {
  if (fringe.calc === 'percent') return `${fringe.percent ?? 0}%`;
  const amount = formatMoney(fringe.amountCents ?? 0, settings);
  if (fringe.calc === 'flat') return `${amount} flat`;
  const basis = units.find(unit => unit.id === fringe.basisUnit)?.name;
  return `${amount} per ${basis || 'line unit'}`;
}

function formatGlobalValue(value: number): string {
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function resolveInitialTab(): InspectorTab {
  try {
    const stored = localStorage.getItem(INSPECTOR_TAB_STORAGE_KEY);
    if (stored === 'line') return 'line';
    if (stored === 'version' || stored === 'groups') return 'version';
    if (stored === 'fringes') return 'line';
  } catch { /* ignore */ }
  return 'line';
}

function InspectorInfoButton({
  label, title, disabled, onClick,
}: {
  label: string;
  title: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="inspector-edit-lane inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
    >
      <Info className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  );
}

function InlineGlobalRow({
  global, model, units, readOnly, onCommitGlobalEdit,
}: {
  global: BudgetGlobal;
  model: BudgetModel;
  units: readonly BudgetUnit[];
  readOnly: boolean;
  onCommitGlobalEdit: (globalId: string, edit: BudgetGlobalEdit) => string | null;
}) {
  const unitBindings = React.useMemo(
    () => formulaDisplayExpression('', undefined, { units }).bindings,
    [units],
  );
  const displayFormula = global.formula ? formulaDisplayExpression(global.formula, undefined, { units }).display : '';
  const valueText = global.formula ? `=${displayFormula}` : String(global.value ?? 0);
  const [symbolDraft, setSymbolDraft] = React.useState(global.symbol);
  const [valueDraft, setValueDraft] = React.useState(valueText);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => { setSymbolDraft(global.symbol); }, [global.symbol]);
  React.useEffect(() => { setValueDraft(valueText); }, [valueText]);
  const dirtyRef = React.useRef(false);
  dirtyRef.current = symbolDraft !== global.symbol || valueDraft !== valueText;
  React.useEffect(() => registerInFlightEdits(() => dirtyRef.current), []);
  const commit = (colKey: 'symbol' | 'value', draft: string) => {
    if (readOnly) return;
    const current = colKey === 'symbol' ? global.symbol : valueText;
    if (draft.trim() === current.trim()) return;
    let value = draft;
    if (colKey === 'value') {
      const formulaText = draft.trim();
      if (formulaText.startsWith('=') && formulaText.slice(1).trim()) {
        const serialized = formulaSerializeExpression(formulaText.slice(1).trim(), unitBindings);
        if ('error' in serialized) {
          setError(serialized.error);
          setValueDraft(valueText);
          return;
        }
        value = `=${serialized.expression}`;
      }
    }
    const message = onCommitGlobalEdit(global.id, { colKey, value });
    if (message) {
      setError(message);
      if (colKey === 'symbol') setSymbolDraft(global.symbol);
      else setValueDraft(valueText);
      return;
    }
    setError(null);
  };
  const evaluated = model.globals[global.symbol];
  const evalError = model.globalErrors[global.symbol];
  const resultTitle = evalError
    ? `Error ${evalError}`
    : `Evaluated: ${evaluated !== undefined ? formatGlobalValue(evaluated) : '—'}`;
  return (
    <div className="flex flex-col gap-0.5 py-1 first:pt-0 last:pb-0" data-budget-inspector-global={global.id}>
      <div className="flex items-center gap-1">
        <input
          className={`${inputClsForInspector} min-w-0 flex-1 text-[11px] font-medium uppercase`}
          value={symbolDraft}
          onChange={event => { setSymbolDraft(event.target.value); setError(null); }}
          onBlur={() => commit('symbol', symbolDraft)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !isImeConfirm(event)) { event.preventDefault(); (event.target as HTMLInputElement).blur(); }
            else if (event.key === 'Escape') { event.preventDefault(); setSymbolDraft(global.symbol); setError(null); }
          }}
          disabled={readOnly}
          aria-label={`Global symbol ${global.symbol}`}
          spellCheck={false}
        />
        <input
          className={`${inputClsForInspector} w-[92px] shrink-0 text-right text-[10px] tabular-nums`}
          value={valueDraft}
          onChange={event => { setValueDraft(event.target.value); setError(null); }}
          onBlur={() => commit('value', valueDraft)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !isImeConfirm(event)) { event.preventDefault(); (event.target as HTMLInputElement).blur(); }
            else if (event.key === 'Escape') { event.preventDefault(); setValueDraft(valueText); setError(null); }
          }}
          disabled={readOnly}
          aria-label={`Global value ${global.symbol}`}
          title={`${resultTitle} — enter a number or =formula`}
          spellCheck={false}
        />
      </div>
      {error
        ? <p className="text-[10px] leading-snug text-rose-600" role="alert" data-budget-global-inline-error>{error}</p>
        : global.formula && <p className="truncate text-right text-[9.5px] tabular-nums text-[color:var(--ui-text-faint)]" title={resultTitle}>{evalError ? `Error ${evalError}` : `= ${evaluated !== undefined ? formatGlobalValue(evaluated) : '—'}`}</p>}
    </div>
  );
}

function InspectorContent({
  project, model, readOnly, selectedLine, tab, onTabChange, onOpenLibrary, onClose,
  onSetGroupExcluded, onSetLibraryGroups, onSetLibraryFringes, onAssignLineGroups, onAssignLineFringes,
  onCreateGlobal, onCommitGlobalEdit,
}: Omit<BudgetInspectorProps, 'open' | 'narrow'> & {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
}) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const infoDisabled = readOnly || !!model.version.locked;
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const unitBindings = React.useMemo(
    () => formulaDisplayExpression('', undefined, { units }).bindings,
    [units],
  );
  const selectedDependencyNames = selectedLine ? excludedDependencyLineNames(model, selectedLine) : [];
  const [pendingCreate, setPendingCreate] = React.useState<BudgetCreateRequest | null>(null);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingFringeId, setEditingFringeId] = React.useState<string | null>(null);
  const [quickGroupOpen, setQuickGroupOpen] = React.useState(false);
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const [quickGlobalOpen, setQuickGlobalOpen] = React.useState(false);
  const [globalSymbol, setGlobalSymbol] = React.useState('');
  const [globalValue, setGlobalValue] = React.useState('');
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const quickDirtyRef = React.useRef(false);
  quickDirtyRef.current = (quickGlobalOpen && (globalSymbol.trim() !== '' || globalValue.trim() !== '')) || quickGroupOpen;
  React.useEffect(() => registerInFlightEdits(() => quickDirtyRef.current), []);

  const plans = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof planBudgetGroupToggle>>();
    for (const summary of model.groupSummaries) {
      map.set(summary.id, planBudgetGroupToggle(project, summary.id, model.version.id));
    }
    return map;
  }, [project, model]);

  const selectedLineId = selectedLine?.line.id;
  const selectedLineGroups = selectedLine?.line.groups || [];
  const selectedLineFringes = selectedLine?.line.fringes || [];
  const selectedGroupMatching = React.useMemo(() => {
    const result = new Set<string>();
    if (!selectedLine) return result;
    for (const summary of model.groupSummaries) {
      if (summary.rollupKind) {
        if (summary.rollupKind === selectedLine.category.group) result.add(summary.id);
      } else if (selectedLineGroups.includes(summary.id)) result.add(summary.id);
    }
    return result;
  }, [model.groupSummaries, selectedLine, selectedLineGroups]);

  const versionFringeTotals = React.useMemo(() => {
    const map = new Map<string, { cents: number; lines: number }>();
    for (const cat of model.categories) {
      for (const acc of cat.accounts) {
        for (const line of acc.lines) {
          if (!line.included) continue;
          for (const item of line.fringes) {
            const current = map.get(item.id) || { cents: 0, lines: 0 };
            current.cents += item.cents;
            current.lines += 1;
            map.set(item.id, current);
          }
        }
      }
    }
    return map;
  }, [model]);

  const sectionSummaries = React.useMemo(
    () => model.groupSummaries.filter(summary => summary.kind === 'section'),
    [model.groupSummaries],
  );
  const customSummaries = React.useMemo(
    () => model.groupSummaries.filter(summary => summary.kind === 'custom'),
    [model.groupSummaries],
  );

  const selectedCombinedSubtotal = selectedLineGroups.length > 0
    ? combinedGroupSubtotalCents(model, selectedLineGroups).subtotalCents
    : 0;
  const fringeContributionForLine = (fringe: BudgetFringe): { cents: number; sourceLabel: string } | null => {
    if (!selectedLine) return null;
    const item = selectedLine.fringes.find(entry => entry.id === fringe.id);
    if (!item) return null;
    const direct = selectedLineFringes.includes(fringe.id);
    const matchedGroupNames = (fringe.groups || [])
      .filter(id => selectedLineGroups.includes(id))
      .map(id => groups.find(group => group.id === id)?.name)
      .filter((name): name is string => !!name);
    const viaLabel = matchedGroupNames.length > 0 ? `via ${matchedGroupNames.join(', ')}` : 'via group';
    if (direct && matchedGroupNames.length > 0) return { cents: item.cents, sourceLabel: `direct · also ${viaLabel}` };
    if (direct) return { cents: item.cents, sourceLabel: 'direct' };
    return { cents: item.cents, sourceLabel: viaLabel };
  };
  const editingGroup = editingGroupId ? groups.find(group => group.id === editingGroupId) : undefined;
  const editingFringe = editingFringeId ? fringes.find(fringe => fringe.id === editingFringeId) : undefined;
  const globalList = (model.budget.globals || []).filter(global => !isSystemBudgetGlobal(global));

  const submitNewGlobal = () => {
    if (readOnly) return;
    const requested = globalSymbol.trim().toUpperCase();
    if (!requested) { setGlobalError('Enter a global symbol.'); return; }
    const symbolFailure = globalSymbolValidationError(requested);
    if (symbolFailure) { setGlobalError(symbolFailure); return; }
    if (globalList.some(global => global.symbol.trim().toUpperCase() === requested)) {
      setGlobalError(`Another global already uses “${requested}”.`);
      return;
    }
    const unitCollision = units.find(unit => unit.name.trim().toUpperCase() === requested);
    if (unitCollision) { setGlobalError(`A unit already uses “${unitCollision.name}”.`); return; }
    const created = makeBudgetGlobal({ symbol: requested, value: 0 });
    let valueInput = globalValue.trim() || '0';
    if (valueInput.startsWith('=') && valueInput.slice(1).trim()) {
      const serialized = formulaSerializeExpression(valueInput.slice(1).trim(), unitBindings);
      if ('error' in serialized) { setGlobalError(serialized.error); return; }
      valueInput = `=${serialized.expression}`;
    }
    const result = commitBudgetGlobalEdits(
      [...globalList, created],
      [{ row: globalList.length, colKey: 'value', value: valueInput }],
      { units },
    );
    if (isLibraryCommitError(result)) { setGlobalError(result.error); return; }
    const saved = result.value[result.value.length - 1];
    setGlobalError(null);
    setGlobalSymbol('');
    setGlobalValue('');
    setQuickGlobalOpen(false);
    onCreateGlobal(saved);
  };

  // Assigned groups / fringes first so the selected line's context wins.
  const lineCustomGroups = React.useMemo(() => {
    return model.groupSummaries
      .filter(summary => summary.kind === 'custom')
      .slice()
      .sort((a, b) => Number(selectedGroupMatching.has(b.id)) - Number(selectedGroupMatching.has(a.id)));
  }, [model.groupSummaries, selectedGroupMatching]);
  const sortedFringes = React.useMemo(() => (
    fringes.slice().sort((a, b) => Number(selectedLineFringes.includes(b.id)) - Number(selectedLineFringes.includes(a.id)))
  ), [fringes, selectedLineFringes]);

  const formulaRows = React.useMemo(() => {
    if (!selectedLine) return [] as { label: string; formula: string }[];
    const line = selectedLine.line;
    const rows: { label: string; formula: string }[] = [];
    if (line.qtyFormula) rows.push({ label: 'Qty', formula: line.qtyFormula });
    if (line.rateFormula) rows.push({ label: 'Rate', formula: line.rateFormula });
    if (line.multiplierFormula) rows.push({ label: 'Mult', formula: line.multiplierFormula });
    return rows;
  }, [selectedLine]);

  const formulaGlobals = React.useMemo(() => {
    if (!selectedLine) return [] as { symbol: string; value: string }[];
    const symbols = new Set<string>();
    for (const row of formulaRows) {
      for (const symbol of formulaSymbols(row.formula)) {
        const upper = symbol.toUpperCase();
        if (upper === 'LINK_QTY' || upper === 'CELL' || upper === 'ME') continue;
        if (model.globals[symbol] !== undefined || model.globals[upper] !== undefined) symbols.add(upper);
      }
    }
    return [...symbols].map(symbol => {
      const global = (model.budget.globals || []).find(item => item.symbol.toUpperCase() === symbol);
      const value = model.globals[symbol] ?? (global ? model.globals[global.symbol] : undefined);
      return value !== undefined ? { symbol, value: formatGlobalValue(value) } : null;
    }).filter((item): item is { symbol: string; value: string } => !!item);
  }, [selectedLine, formulaRows, model.globals, model.budget.globals]);

  const toggleSelectedGroup = (groupId: string, checked: boolean) => {
    if (!selectedLineId) return;
    const next = checked
      ? [...new Set([...selectedLineGroups, groupId])]
      : selectedLineGroups.filter(id => id !== groupId);
    onAssignLineGroups(selectedLineId, next);
  };
  const toggleSelectedFringe = (fringeId: string, checked: boolean) => {
    if (!selectedLineId) return;
    const next = checked
      ? [...new Set([...selectedLineFringes, fringeId])]
      : selectedLineFringes.filter(id => id !== fringeId);
    onAssignLineFringes(selectedLineId, next);
  };

  return (
    <div className="flex flex-col gap-3 min-h-0" data-budget-inspector-content>
      <div className="sticky top-0 z-10 -mx-3 flex items-center gap-2 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2">
        <div className="min-w-0 flex-1">
          <Seg
            variant="track"
            value={tab}
            options={[{ v: 'line', l: 'Line' }, { v: 'version', l: 'Version' }]}
            onChange={value => onTabChange(value as InspectorTab)}
          />
        </div>
        <DropdownMenu
          open={libraryOpen}
          onOpenChange={setLibraryOpen}
          width="w-44"
          theme={kitTheme}
          trigger={
            <Button
              variant="outline"
              theme={kitTheme}
              aria-label="Open Library section"
              title="Open a shared Library section"
              data-budget-inspector-library
            >
              Library <ChevronDown className="w-3 h-3" aria-hidden="true" />
            </Button>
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
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {tab === 'line' && (
        !selectedLine ? (
          <p className="text-[11px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-inspector-empty>
            Select a line in the sheet to see its details, formula globals and assignments.
          </p>
        ) : (
          <>
            <div className="space-y-1.5" data-budget-inspector-selected-line>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[color:var(--ui-text-strong)]" title={selectedLine.line.description}>
                  {selectedLine.line.description || 'Untitled line'}
                </span>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">
                  {formatMoney(selectedLine.totalCents, { ...settings, currencySymbol: selectedLine.currencySymbol })}
                </span>
              </div>
              <div className="text-[10px] text-[color:var(--ui-text-muted)]">
                {selectedLine.included
                  ? (selectedLineGroups.length > 0 ? `Included · groups subtotal ${formatMoney(selectedCombinedSubtotal, settings)}` : 'Included in this version')
                  : `Estimate ${formatMoney(selectedLine.totalCents, { ...settings, currencySymbol: selectedLine.currencySymbol })} · £0 included${selectedLine.exclusionReasons.length ? ` · ${selectedLine.exclusionReasons.join(' · ')}` : ''}`}
              </div>
              <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[10.5px] leading-snug">
                <span className="text-right text-[color:var(--ui-text-muted)]">Account</span>
                <span className="min-w-0 truncate text-[color:var(--ui-text-strong)]" title={`${selectedLine.category.number} ${selectedLine.category.name} / ${selectedLine.account.number} ${selectedLine.account.name}`}>
                  {[selectedLine.category.number, selectedLine.category.name].filter(Boolean).join(' ')} / {[selectedLine.account.number, selectedLine.account.name].filter(Boolean).join(' ')}
                </span>
                <span className="text-right text-[color:var(--ui-text-muted)]">Unit</span>
                <span className="truncate text-[color:var(--ui-text-strong)]">{units.find(unit => unit.id === selectedLine.line.unit)?.name || selectedLine.line.unit}</span>
                <span className="text-right text-[color:var(--ui-text-muted)]">Currency</span>
                <span className="truncate text-[color:var(--ui-text-strong)]">
                  {currencies.find(currency => currency.code === selectedLine.currency)?.symbol ? `${currencies.find(currency => currency.code === selectedLine.currency)?.symbol} ` : ''}{selectedLine.currency}
                </span>
              </div>
              {formulaRows.length > 0 && (
                <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[10.5px] leading-snug" data-budget-inspector-formulas>
                  {formulaRows.map(row => (
                    <React.Fragment key={row.label}>
                      <span className="text-right text-[color:var(--ui-text-muted)]">{row.label} ƒ</span>
                      <span className="min-w-0 break-words font-mono text-[10px] text-[color:var(--ui-text-strong)]">{row.formula}</span>
                    </React.Fragment>
                  ))}
                  {formulaGlobals.length > 0 && (
                    <>
                      <span className="text-right text-[color:var(--ui-text-muted)]">Globals</span>
                      <span className="min-w-0 break-words text-[color:var(--ui-text-strong)]" data-budget-inspector-globals>
                        {formulaGlobals.map(item => `${item.symbol} = ${item.value}`).join(' · ')}
                      </span>
                    </>
                  )}
                </div>
              )}
              {selectedDependencyNames.length > 0 && (
                <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] leading-snug text-amber-800" data-budget-inspector-dependency>
                  Uses excluded totals from {selectedDependencyNames.join(', ')}. Those values stay effective while excluded.
                </div>
              )}
            </div>

            <InspectorSection label="Groups">
              {lineCustomGroups.length === 0 ? (
                <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No custom groups in the Library yet.</p>
              ) : (
                <div className="divide-y divide-[var(--ui-border)]" role="list" aria-label="Groups on the selected line">
                  {lineCustomGroups.map(summary => {
                    const group = groups.find(item => item.id === summary.id) || { id: summary.id, name: summary.name, color: summary.color };
                    const onLine = selectedGroupMatching.has(summary.id);
                    return (
                      <div
                        key={summary.id}
                        role="listitem"
                        className="group flex items-center gap-2 py-1 first:pt-0 last:pb-0"
                        data-budget-inspector-line-group={summary.id}
                      >
                        <Checkbox
                          variant="plain"
                          checked={onLine}
                          disabled={readOnly}
                          onChange={checked => toggleSelectedGroup(summary.id, checked)}
                          label={<span className="sr-only">Assign {summary.name} to this line</span>}
                        />
                        <GroupColorDot color={group.color} />
                        <span className="min-w-0 flex-1 truncate text-[11px] text-[color:var(--ui-text-strong)]" title={summary.name}>{summary.name}</span>
                        <InspectorInfoButton
                          label={`Edit shared group ${summary.name}`}
                          title="Edit shared group (changes affect every version)"
                          disabled={infoDisabled}
                          onClick={() => setEditingGroupId(summary.id)}
                        />
                        {summary.excluded && (
                          <span className="shrink-0 text-[10px] text-[color:var(--ui-text-muted)]" title="This group is excluded in the current version">Excluded</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {quickGroupOpen ? (
                <GroupQuickCreateRow
                  groups={groups}
                  readOnly={readOnly}
                  onCreate={group => {
                    onSetLibraryGroups([...groups, group]);
                    if (selectedLineId) onAssignLineGroups(selectedLineId, [...new Set([...selectedLineGroups, group.id])]);
                    setQuickGroupOpen(false);
                  }}
                  onCancel={() => setQuickGroupOpen(false)}
                />
              ) : (
                <div>
                  <Button
                    variant="outline"
                    theme={kitTheme}
                    disabled={readOnly}
                    onClick={() => setQuickGroupOpen(true)}
                    data-budget-inspector-new-group-line
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New group
                  </Button>
                </div>
              )}
            </InspectorSection>

            <InspectorSection label="Fringes">
              {sortedFringes.length === 0 ? (
                <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No fringes in the shared Library yet.</p>
              ) : (
                <div className="divide-y divide-[var(--ui-border)]" role="list" aria-label="Budget fringes">
                  {sortedFringes.map(fringe => {
                    const contribution = fringeContributionForLine(fringe);
                    const onLine = selectedLineFringes.includes(fringe.id);
                    return (
                      <div
                        key={fringe.id}
                        role="listitem"
                        className="group flex flex-col gap-0.5 py-1 first:pt-0 last:pb-0"
                        data-budget-inspector-fringe={fringe.id}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Checkbox
                            variant="plain"
                            checked={onLine}
                            disabled={readOnly}
                            onChange={checked => toggleSelectedFringe(fringe.id, checked)}
                            label={<span className="sr-only">Assign {fringe.name} to this line</span>}
                          />
                          <GroupColorDot color={fringe.color} />
                          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[color:var(--ui-text-strong)]" title={fringe.name}>{fringe.name}</span>
                          <InspectorInfoButton
                            label={`Edit shared fringe ${fringe.name}`}
                            title="Edit shared fringe rate and cap"
                            disabled={infoDisabled}
                            onClick={() => setEditingFringeId(fringe.id)}
                          />
                          <span className="shrink-0 text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" title={fringeRateLabel(fringe, units, settings)}>
                            {fringeRateLabel(fringe, units, settings)}
                          </span>
                        </div>
                        {contribution && (
                          <div className="flex items-center justify-end gap-2 pl-6">
                            <span className="max-w-[80%] truncate text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" data-budget-inspector-impact title={!selectedLine?.included ? 'Excluded lines are not counted in version totals' : undefined}>
                              {selectedLine?.included
                                ? `${formatMoney(contribution.cents, { ...settings, currencySymbol: selectedLine.currencySymbol })} · ${contribution.sourceLabel}`
                                : 'Excluded · not counted'}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div>
                <Button
                  variant="outline"
                  theme={kitTheme}
                  disabled={readOnly}
                  onClick={() => setPendingCreate({
                    groupNames: [],
                    fringeNames: [uniqueGeneratedName('New Fringe', fringes.map(fringe => fringe.name))],
                  })}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New fringe
                </Button>
              </div>
            </InspectorSection>
          </>
        )
      )}

      {tab === 'version' && (
        <>
          {(model.excludedSpendCents !== 0 || model.excludedSpendLineIds.length > 0 || model.excludedSpendAccountIds.length > 0) && (
            <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10.5px] leading-snug text-amber-800" data-budget-inspector-spend-warning>
              Excluded items carry {formatMoney(model.excludedSpendCents, settings)} recorded spend — visible in Cost Report.
            </div>
          )}

          <InspectorSection label={`Included in ${model.version.name}`}>
            {[{ label: 'Sections', list: sectionSummaries }, { label: 'Groups', list: customSummaries }]
              .filter(part => part.list.length > 0)
              .map(part => (
                <div key={part.label} className="space-y-1" role="list" aria-label={`Budget ${part.label.toLowerCase()}`}>
                  <div className="text-[9px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">{part.label}</div>
                  <div className="divide-y divide-[var(--ui-border)]">
                    {part.list.map(summary => {
                      const group = groups.find(item => item.id === summary.id) || { id: summary.id, name: summary.name, color: summary.color };
                      const plan = plans.get(summary.id);
                      const disabled = readOnly || !!plan?.locked;
                      const delta = plan?.deltaGrandTotalCents ?? 0;
                      const amountTitle = summary.excluded
                        ? (summary.toggleLineCount > 0 && plan
                          ? `Excluded from ${model.version.name} · Restoring adds ${signedMoney(delta, settings)}`
                          : `Excluded from ${model.version.name}`)
                        : `Subtotal in ${model.version.name}`;
                      return (
                        <div
                          key={summary.id}
                          role="listitem"
                          className={`group flex items-center gap-1.5 py-1.5 first:pt-0 last:pb-0 ${summary.excluded ? 'opacity-80' : ''}`}
                          data-budget-inspector-group={summary.id}
                          data-excluded={summary.excluded ? '1' : ''}
                        >
                          <Checkbox
                            variant="plain"
                            checked={!summary.excluded}
                            disabled={disabled}
                            onChange={checked => onSetGroupExcluded(summary.id, !checked)}
                            label={<span className="sr-only">Include {summary.name} in {model.version.name}</span>}
                          />
                          <GroupColorDot color={group.color} />
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-[color:var(--ui-text-strong)]" title={summary.name}>
                            {summary.name}
                          </span>
                          <InspectorInfoButton
                            label={`Edit shared group ${summary.name}`}
                            title="Edit shared group (changes affect every version)"
                            disabled={infoDisabled}
                            onClick={() => setEditingGroupId(summary.id)}
                          />
                          <span className="max-w-[48%] shrink-0 truncate text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" data-budget-inspector-impact title={amountTitle}>
                            {summary.excluded ? (
                              summary.toggleLineCount > 0 && plan
                                ? <>Restore {signedMoney(delta, settings)}</>
                                : <>Excluded</>
                            ) : (
                              formatMoney(summary.subtotalCents, settings)
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            {quickGroupOpen ? (
              <GroupQuickCreateRow
                groups={groups}
                readOnly={readOnly}
                onCreate={group => {
                  onSetLibraryGroups([...groups, group]);
                  setQuickGroupOpen(false);
                }}
                onCancel={() => setQuickGroupOpen(false)}
              />
            ) : (
              <div>
                <Button
                  variant="outline"
                  theme={kitTheme}
                  disabled={readOnly}
                  onClick={() => setQuickGroupOpen(true)}
                  data-budget-inspector-new-group
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New group
                </Button>
              </div>
            )}
          </InspectorSection>

          {versionFringeTotals.size > 0 && (
            <InspectorSection label={`Fringes in ${model.version.name}`}>
              <div className="divide-y divide-[var(--ui-border)]">
                {fringes.map(fringe => {
                  const total = versionFringeTotals.get(fringe.id);
                  if (!total || total.cents === 0) return null;
                  return (
                    <div key={fringe.id} className="flex items-baseline justify-between gap-2 py-1 first:pt-0 last:pb-0" data-budget-inspector-fringe-total={fringe.id}>
                      <span className="min-w-0 truncate text-[11px] text-[color:var(--ui-text-strong)]" title={fringe.name}>{fringe.name}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">{formatMoney(total.cents, settings)}</span>
                    </div>
                  );
                })}
              </div>
            </InspectorSection>
          )}

          <InspectorSection label="Shared globals">
            {globalList.length === 0 ? (
              <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No project globals yet.</p>
            ) : (
              <div className="divide-y divide-[var(--ui-border)]" data-budget-inspector-globals-list>
                {globalList.map(global => (
                  <InlineGlobalRow
                    key={global.id}
                    global={global}
                    model={model}
                    units={units}
                    readOnly={readOnly}
                    onCommitGlobalEdit={onCommitGlobalEdit}
                  />
                ))}
              </div>
            )}
            {quickGlobalOpen ? (
              <div className="space-y-1" data-budget-global-quick-create>
                <div className="flex items-center gap-1.5">
                  <input
                    className={`${inputClsForInspector} min-w-0 flex-1`}
                    value={globalSymbol}
                    onChange={event => { setGlobalSymbol(event.target.value); setGlobalError(null); }}
                    placeholder="Symbol"
                    aria-label="New global symbol"
                    aria-invalid={!!globalError}
                    disabled={readOnly}
                    autoFocus
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !isImeConfirm(event)) { event.preventDefault(); submitNewGlobal(); }
                      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setQuickGlobalOpen(false); setGlobalError(null); }
                    }}
                  />
                  <input
                    className={`${inputClsForInspector} min-w-0 w-24`}
                    value={globalValue}
                    onChange={event => { setGlobalValue(event.target.value); setGlobalError(null); }}
                    placeholder="Value / =formula"
                    aria-label="New global value"
                    disabled={readOnly}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && !isImeConfirm(event)) { event.preventDefault(); submitNewGlobal(); }
                      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setQuickGlobalOpen(false); setGlobalError(null); }
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Create global"
                    title="Create global (Enter)"
                    disabled={readOnly}
                    onClick={submitNewGlobal}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[color:var(--ui-border)] text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-card-hover)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel new global"
                    title="Cancel (Esc)"
                    onClick={() => { setQuickGlobalOpen(false); setGlobalError(null); }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {globalError && <p className="text-[10px] text-rose-600" role="alert" data-budget-global-quick-error>{globalError}</p>}
              </div>
            ) : (
              <div>
                <Button
                  variant="outline"
                  theme={kitTheme}
                  disabled={readOnly}
                  onClick={() => setQuickGlobalOpen(true)}
                  data-budget-inspector-new-global
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add global
                </Button>
              </div>
            )}
          </InspectorSection>

          <InspectorSection label="Adjustments">
            {model.markups.length === 0 ? (
              <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No adjustments or credits.</p>
            ) : (
              <div className="divide-y divide-[var(--ui-border)]">
                {model.markups.map(row => (
                  <div key={row.markup.id} className="flex items-baseline justify-between gap-2 py-1 first:pt-0 last:pb-0" data-budget-inspector-markup={row.markup.id}>
                    <span className="min-w-0 truncate text-[11px] text-[color:var(--ui-text-strong)]" title={row.markup.name}>
                      {row.markup.name}
                      {row.incentive && <span className="ml-1 text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">est.</span>}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">{signedMoney(row.sign * row.cents, settings)}</span>
                  </div>
                ))}
              </div>
            )}
          </InspectorSection>
        </>
      )}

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
 *  focused; Version owns version-wide inclusion and adjustments; shared
 *  definitions stay in Library (direct section menu). */
export function BudgetInspector(props: BudgetInspectorProps) {
  const { open, narrow, onClose } = props;
  const [tab, setTab] = React.useState<InspectorTab>(resolveInitialTab);
  React.useEffect(() => {
    if (open) setTab(resolveInitialTab());
  }, [open]);
  const changeTab = (next: InspectorTab) => {
    setTab(next);
    try { localStorage.setItem(INSPECTOR_TAB_STORAGE_KEY, next); } catch { /* ignore */ }
  };
  const effectiveTab: InspectorTab = narrow && !props.selectedLine ? 'version' : tab;
  const content = (withClose: boolean) => (
    <InspectorSurfaceContext.Provider value="panel">
      <InspectorContent
        {...props}
        tab={effectiveTab}
        onTabChange={changeTab}
        onClose={withClose ? onClose : undefined}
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
      >
        <div className="px-4 py-3 max-h-[min(70vh,600px)] overflow-y-auto scrollbar-custom" data-budget-inspector="overlay">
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
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-custom">
        <div className="px-3 pb-3">
          {content(true)}
        </div>
      </div>
    </DockedInspectorPresence>
  );
}
