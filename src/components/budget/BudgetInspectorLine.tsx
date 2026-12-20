import React from 'react';
import { Plus } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { BudgetGlobal, BudgetGroup, BudgetUnit, Project } from '../../types';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { buildFormulaLineRefLabels, formulaDisplayExpression, formulaSymbols } from '../../lib/budget/formula';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS, computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { combinedGroupSubtotalCents } from '../../lib/budget/groups';
import { fringeAssignment } from '../../lib/budget/fringes';
import { formatMoney } from '../../lib/budget/format';
import { isSystemBudgetGlobal } from '../../lib/budget/libraryInputs';
import { GroupColorDot } from './GroupColorDot';
import Button from '../Button';
import Checkbox from '../Checkbox';
import { InspectorSection } from '../inspector';
import { InspectorInfoButton } from './InspectorInfoButton';
import { globalDisplayValue } from './BudgetLibrarySections';
import { GroupQuickCreateRow } from './BudgetEntityForms';

export interface BudgetInspectorLineProps {
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  selectedLine?: ComputedBudgetLine | null;
  narrow: boolean;
  onClose: () => void;
  onInspectGlobal: (symbol: string) => void;
  onSetLibraryGroups: (groups: BudgetGroup[]) => void;
  onAssignLineGroups: (lineId: string, groups: string[]) => void;
  onAssignLineFringes: (lineId: string, fringes: string[]) => void;
  onEditGroup: (groupId: string) => void;
  onEditFringe: (fringeId: string) => void;
  onStartNewFringe: () => void;
  quickGroupOpen: boolean;
  onQuickGroupOpenChange: (open: boolean) => void;
}

function fringeRateLabel(fringe: BudgetModel['budget']['fringes'][number], units: readonly BudgetUnit[], settings: Parameters<typeof formatMoney>[1]): string {
  if (fringe.calc === 'percent') return `${fringe.percent ?? 0}%`;
  const amount = formatMoney(fringe.amountCents ?? 0, settings);
  if (fringe.calc === 'flat') return `${amount} flat`;
  const basis = units.find(unit => unit.id === fringe.basisUnit)?.name;
  return `${amount} per ${basis || 'line unit'}`;
}

/**
 * Budget Inspector — Line destination (RM-450 extraction). Pure props-in body
 * over the canonical budget model: selected line summary, resolved formulas
 * and references, dependency warning, line Groups and Fringes assignments.
 * Draft/modal identity stays in the inspector shell.
 */
export function BudgetInspectorLine({
  project, model, readOnly, selectedLine, narrow, onClose, onInspectGlobal,
  onSetLibraryGroups, onAssignLineGroups, onAssignLineFringes, onEditGroup, onEditFringe,
  onStartNewFringe, quickGroupOpen, onQuickGroupOpenChange,
}: BudgetInspectorLineProps) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const infoDisabled = readOnly || !!model.version.locked;
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  const selectedLineId = selectedLine?.line.id;
  const selectedDependencyNames = selectedLine ? excludedDependencyLineNames(model, selectedLine) : [];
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
  /** Applied fringes from the canonical computed line (direct + group-derived). */
  const appliedFringeIds = React.useMemo(
    () => new Set((selectedLine?.fringes || []).map(item => item.id)),
    [selectedLine],
  );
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
  const selectedCombinedSubtotal = selectedLineGroups.length > 0
    ? combinedGroupSubtotalCents(model, selectedLineGroups).subtotalCents
    : 0;
  const fringeContributionForLine = (fringe: { id: string; groups?: string[] }): { cents: number; sourceLabel: string } | null => {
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
  const lineCustomGroups = React.useMemo(() => (
    model.groupSummaries
      .filter(summary => summary.kind === 'custom')
      .slice()
      .sort((a, b) => Number(selectedGroupMatching.has(b.id)) - Number(selectedGroupMatching.has(a.id)))
  ), [model.groupSummaries, selectedGroupMatching]);
  const sortedFringes = React.useMemo(() => (
    fringes.slice().sort((a, b) => Number(appliedFringeIds.has(b.id)) - Number(appliedFringeIds.has(a.id)))
  ), [fringes, appliedFringeIds]);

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
    if (!selectedLineId || !selectedLine) return;
    const fringe = fringes.find(item => item.id === fringeId);
    // Group-derived fringes stay checked; their group owns them.
    if (fringe && fringeAssignment(fringe, selectedLine.line).groupIds.length > 0) return;
    const next = checked
      ? [...new Set([...selectedLineFringes, fringeId])]
      : selectedLineFringes.filter(id => id !== fringeId);
    onAssignLineFringes(selectedLineId, next);
  };

  if (!selectedLine) {
    return (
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
    );
  }

  return (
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
          <div role="alert" className="rounded border border-[color:var(--ui-danger-border)] bg-[var(--ui-danger-bg)] px-2 py-1 text-[10px] leading-snug text-[color:var(--ui-danger-text)]" data-budget-inspector-line-errors>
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
          <div className="rounded border border-[color:var(--ui-warning-border)] bg-[var(--ui-warning-bg)] px-2 py-1 text-[10px] leading-snug text-[color:var(--ui-warning-text)]" data-budget-inspector-dependency>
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
                    onClick={() => onEditGroup(summary.id)}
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
              onQuickGroupOpenChange(false);
            }}
            onCancel={() => onQuickGroupOpenChange(false)}
          />
        ) : (
          <div>
            <Button
              variant="outline"
              theme={kitTheme}
              disabled={readOnly}
              onClick={() => onQuickGroupOpenChange(true)}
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
              const assignment = fringeAssignment(fringe, selectedLine.line);
              const onLine = appliedFringeIds.has(fringe.id);
              const viaGroup = assignment.groupIds.length > 0;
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
                      disabled={readOnly || viaGroup}
                      onChange={checked => toggleSelectedFringe(fringe.id, checked)}
                      label={<span className="sr-only">{viaGroup ? `${fringe.name} applies automatically through group` : `${onLine ? 'Remove' : 'Assign'} ${fringe.name} ${onLine ? 'from' : 'to'} this line`}</span>}
                    />
                    <GroupColorDot color={fringe.color} />
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[color:var(--ui-text-strong)]" title={fringe.name}>{fringe.name}</span>
                    <InspectorInfoButton
                      label={`Edit shared fringe ${fringe.name}`}
                      title="Edit shared fringe rate and cap"
                      disabled={infoDisabled}
                      onClick={() => onEditFringe(fringe.id)}
                    />
                    <span className="shrink-0 text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" title={fringeRateLabel(fringe, units, settings)}>
                      {fringeRateLabel(fringe, units, settings)}
                    </span>
                  </div>
                  {contribution && (
                    <div className="flex items-center justify-end gap-2 pl-6">
                      <span className="max-w-[80%] truncate text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" data-budget-inspector-impact title={!selectedLine.included ? 'Excluded lines are not counted in version totals' : undefined}>
                        {selectedLine.included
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
            onClick={onStartNewFringe}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New fringe
          </Button>
        </div>
      </InspectorSection>
    </>
  );
}
