import React from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGlobal, BudgetGroup, BudgetUnit, Project } from '../../types';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { buildFormulaLineRefLabels, formulaDisplayExpression, formulaSymbols } from '../../lib/budget/formula';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS, computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { isImeConfirm } from '../../lib/keys';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import { combinedGroupSubtotalCents, planBudgetGroupToggle } from '../../lib/budget/groups';
import { formatMoney } from '../../lib/budget/format';
import { uniqueGeneratedName, isSystemBudgetGlobal } from '../../lib/budget/libraryInputs';
import { BUDGET_LIBRARY_SECTIONS, type BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import { GroupColorDot } from './GroupColorDot';
import Button from '../Button';
import Checkbox from '../Checkbox';
import DropdownItem from '../DropdownItem';
import DropdownMenu from '../DropdownMenu';
import Modal from '../Modal';
import Seg from '../Seg';
import { InspectorSection, InspectorSurfaceContext } from '../inspector';
import { BudgetInspectorGlobals } from './BudgetInspectorGlobals';
import { InspectorInfoButton } from './InspectorInfoButton';
import { globalDisplayValue } from './BudgetLibrarySections';
import { DockedInspectorPresence } from '../inspector/InspectorPresence';
import {
  BudgetCreateModal, BudgetFringeFormModal, BudgetGroupFormModal, GroupQuickCreateRow,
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
    if (stored === 'line' || stored === 'fringes') return 'line';
    if (stored === 'version' || stored === 'groups') return 'version';
    if (stored === 'globals') return 'globals';
  } catch { /* ignore */ }
  return 'line';
}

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
  const infoDisabled = readOnly || !!model.version.locked;
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const selectedDependencyNames = selectedLine ? excludedDependencyLineNames(model, selectedLine) : [];
  const [pendingCreate, setPendingCreate] = React.useState<BudgetCreateRequest | null>(null);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingFringeId, setEditingFringeId] = React.useState<string | null>(null);
  const [quickGroupLineOpen, setQuickGroupLineOpen] = React.useState(false);
  const [quickGroupVersionOpen, setQuickGroupVersionOpen] = React.useState(false);
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const quickDirtyRef = React.useRef(false);
  quickDirtyRef.current = quickGroupLineOpen || quickGroupVersionOpen;
  React.useEffect(() => registerInFlightEdits(() => quickDirtyRef.current), []);
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );

  const plans = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof planBudgetGroupToggle>>();
    for (const summary of model.groupSummaries) {
      map.set(summary.id, planBudgetGroupToggle(project, summary.id, model.version.id));
    }
    return map;
  }, [project, model]);

  const selectedLineId = selectedLine?.line.id;
  React.useEffect(() => {
    setQuickGroupLineOpen(false);
  }, [selectedLineId]);
  const lineRefLabels = React.useMemo(() => buildFormulaLineRefLabels(
    model.version.lines.map(line => {
      const account = model.budget.accounts.find(item => item.id === line.accountId);
      return {
        id: line.id,
        description: line.description || 'Untitled line',
        ...(account?.number ? { accountNumber: account.number } : {}),
        ...(account?.name ? { accountName: account.name } : {}),
      };
    }),
  ), [model.version.lines, model.budget.accounts]);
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
            if (item.cents === 0) continue;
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
    if (!selectedLine) return [] as Array<{
      symbol: string;
      text: string;
      title: string;
      kind: 'system' | 'project' | 'unknown';
      error?: string;
      missing?: boolean;
    }>;
    const seen = new Set<string>();
    const symbols: string[] = [];
    for (const row of formulaRows) {
      for (const symbol of formulaSymbols(row.formula)) {
        const upper = symbol.toUpperCase();
        if (upper === 'LINK_QTY' || upper === 'CELL' || upper === 'ME' || seen.has(upper)) continue;
        seen.add(upper);
        symbols.push(upper);
      }
    }
    return symbols.map(symbol => {
      const isSystem = (ADVERTISED_SYSTEM_GLOBAL_KEYS as readonly string[]).includes(symbol);
      const budgetGlobal = (model.budget.globals || []).find(global =>
        !isSystemBudgetGlobal(global) && global.symbol.trim().toUpperCase() === symbol);
      if (isSystem) {
        const display = globalDisplayValue(
          { id: symbol, symbol, system: true, value: 0 } as BudgetGlobal,
          model.globals, model.globalErrors, systemGlobals.missingDates,
        );
        return {
          symbol, text: display.text, title: `Schedule value: ${symbol}`, kind: 'system' as const,
          ...(display.error ? { error: display.error } : {}),
          ...(display.missingDates ? { missing: true } : {}),
        };
      }
      if (budgetGlobal) {
        const display = globalDisplayValue(budgetGlobal, model.globals, model.globalErrors, systemGlobals.missingDates);
        return {
          symbol, text: display.text, title: `Project global: ${symbol}`, kind: 'project' as const,
          ...(display.error ? { error: display.error } : {}),
          ...(display.missingDates ? { missing: true } : {}),
        };
      }
      return {
        symbol, text: '#REF!', title: `Unknown symbol: ${symbol}`, kind: 'unknown' as const, error: 'Unknown symbol',
      };
    });
  }, [selectedLine, formulaRows, model.globals, model.globalErrors, model.budget.globals, systemGlobals]);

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
            options={[{ v: 'line', l: 'Line' }, { v: 'version', l: 'Version' }, { v: 'globals', l: 'Globals' }]}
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
          <div className="space-y-1.5" data-budget-inspector-empty>
            <p className="text-[11px] leading-snug text-[color:var(--ui-text-muted)]">
              Select a budget line to see its costs and assignments.
            </p>
            {narrow && (
              <Button variant="outline" theme={kitTheme} onClick={onClose}>
                Close and select a line
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="space-y-1.5" data-budget-inspector-selected-line>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 flex-1 break-words text-xs font-semibold text-[color:var(--ui-text-strong)]" title={selectedLine.line.description}>
                  {selectedLine.line.description || 'Untitled line'}
                </span>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]" data-budget-inspector-line-total>
                  {formatMoney(selectedLine.totalCents, settings)}
                </span>
              </div>
              {selectedLine.currency && selectedLine.currency !== settings.currency && (
                <div className="text-[10px] text-[color:var(--ui-text-muted)]" data-budget-inspector-line-original>
                  Original {formatMoney(selectedLine.localTotalCents, { ...settings, currencySymbol: selectedLine.currencySymbol }, { showCode: true, code: selectedLine.currency })}
                </div>
              )}
              <div className="text-[10px] text-[color:var(--ui-text-muted)]">
                {selectedLine.included
                  ? (selectedLineGroups.length > 0 ? `Included · groups subtotal ${formatMoney(selectedCombinedSubtotal, settings)}` : 'Included in this version')
                  : `Estimate ${formatMoney(selectedLine.totalCents, settings)} · ${formatMoney(0, settings)} included${selectedLine.exclusionReasons.length ? ` · ${selectedLine.exclusionReasons.join(' · ')}` : ''}`}
              </div>
              {selectedLine.errors.length > 0 && (
                <div role="alert" className="rounded border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-2 py-1 text-[10px] leading-snug text-[color:var(--ui-danger-text)]" data-budget-inspector-line-errors>
                  {selectedLine.errors.map((message, index) => <p key={index}>{message}</p>)}
                </div>
              )}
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
                      <span className="min-w-0 break-words font-mono text-[10px] text-[color:var(--ui-text-strong)]" title={row.formula} data-budget-inspector-formula={row.label}>
                        {formulaDisplayExpression(row.formula, lineRefLabels, { units }).display}
                      </span>
                    </React.Fragment>
                  ))}
                  {formulaGlobals.length > 0 && (
                    <>
                      <span className="text-right text-[color:var(--ui-text-muted)]">Used here</span>
                      <span className="min-w-0 break-words text-[10px] leading-relaxed text-[color:var(--ui-text-strong)]" data-budget-inspector-globals>
                        {formulaGlobals.map((item, index) => (
                          <React.Fragment key={item.symbol}>
                            {index > 0 && <span className="text-[color:var(--ui-text-faint)]"> · </span>}
                            {item.kind === 'unknown' ? (
                              <span title={item.title} className="text-[color:var(--ui-danger-text)]">{item.symbol} = {item.text}</span>
                            ) : (
                              <button
                                type="button"
                                data-budget-inspector-global-ref={item.symbol}
                                title={item.title}
                                onClick={() => onInspectGlobal(item.symbol)}
                                className="inline rounded px-0.5 font-medium underline decoration-dotted underline-offset-2 hover:bg-[var(--ui-item-hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
                              >
                                {item.symbol} = {item.text}{item.kind === 'system' ? ' · Schedule' : ''}
                              </button>
                            )}
                          </React.Fragment>
                        ))}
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
              {quickGroupLineOpen ? (
                <GroupQuickCreateRow
                  groups={groups}
                  readOnly={readOnly}
                  onCreate={group => {
                    onSetLibraryGroups([...groups, group]);
                    if (selectedLineId) onAssignLineGroups(selectedLineId, [...new Set([...selectedLineGroups, group.id])]);
                    setQuickGroupLineOpen(false);
                  }}
                  onCancel={() => setQuickGroupLineOpen(false)}
                />
              ) : (
                <div>
                  <Button
                    variant="outline"
                    theme={kitTheme}
                    disabled={readOnly}
                    onClick={() => setQuickGroupLineOpen(true)}
                    data-budget-inspector-new-group-line
                    title="Create a custom group and assign it to this line"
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
                                ? `${formatMoney(contribution.cents, settings)} · ${contribution.sourceLabel}`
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
            {quickGroupVersionOpen ? (
              <GroupQuickCreateRow
                groups={groups}
                readOnly={readOnly}
                onCreate={group => {
                  onSetLibraryGroups([...groups, group]);
                  setQuickGroupVersionOpen(false);
                }}
                onCancel={() => setQuickGroupVersionOpen(false)}
              />
            ) : (
              <div>
                <Button
                  variant="outline"
                  theme={kitTheme}
                  disabled={readOnly}
                  onClick={() => setQuickGroupVersionOpen(true)}
                  data-budget-inspector-new-group
                  title="Create a library group (not assigned to a line)"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New group
                </Button>
              </div>
            )}
          </InspectorSection>

          {fringes.length > 0 && (
            <InspectorSection label={`Fringes in ${model.version.name}`}>
              {versionFringeTotals.size === 0 ? (
                <p className="text-[10.5px] text-[color:var(--ui-text-muted)]" data-budget-inspector-fringes-empty>No fringe costs included.</p>
              ) : (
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
              )}
            </InspectorSection>
          )}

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
