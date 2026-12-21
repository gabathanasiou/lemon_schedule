import { InspectorAssignments } from './InspectorAssignments';
import React from 'react';
import type { BudgetGlobal, BudgetGroup, Project } from '../../types';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { buildFormulaLineRefLabels, formulaDisplayExpression, formulaSymbols } from '../../lib/budget/formula';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS, computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { buildFormulaLineRefTargets } from '../../lib/budget/formulaLinePicker';
import { combinedGroupSubtotalCents } from '../../lib/budget/groups';
import { fringeAssignment } from '../../lib/budget/fringes';
import { formatMoney } from '../../lib/budget/format';
import { isSystemBudgetGlobal } from '../../lib/budget/libraryInputs';
import { globalDisplayValue } from './BudgetLibrarySections';

export interface BudgetInspectorLineProps {
  assignmentsOnly?: boolean;
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  selectedLine?: ComputedBudgetLine | null;
  onSetLibraryFringes: (fringes: BudgetModel['budget']['fringes']) => void;
  onInspectGlobal: (symbol: string) => void;
  onSetLibraryGroups: (groups: BudgetGroup[]) => void;
  onAssignLineGroups: (lineId: string, groups: string[]) => void;
  onAssignLineFringes: (lineId: string, fringes: string[]) => void;
  onEditGroup: (groupId: string) => void;
  onEditFringe: (fringeId: string) => void;
}

/**
 * Budget Inspector — Line destination (RM-450 extraction). Pure props-in body
 * over the canonical budget model: selected line summary, resolved formulas
 * and references, dependency warning, line Groups and Fringes assignments.
 * Draft/modal identity stays in the inspector shell.
 */
export function BudgetInspectorLine({
  assignmentsOnly, project, model, readOnly, selectedLine, onSetLibraryFringes, onInspectGlobal,
  onSetLibraryGroups, onAssignLineGroups, onAssignLineFringes, onEditGroup, onEditFringe,
}: BudgetInspectorLineProps) {
  const settings = model.settings;
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  const selectedLineId = selectedLine?.line.id;
  const selectedDependencyNames = !assignmentsOnly && selectedLine ? excludedDependencyLineNames(model, selectedLine) : [];
  const selectedLineGroups = selectedLine?.line.groups || [];
  const selectedLineFringes = selectedLine?.line.fringes || [];
  const selectedCombinedSubtotal = !assignmentsOnly && selectedLineGroups.length > 0
    ? combinedGroupSubtotalCents(model, selectedLineGroups).subtotalCents
    : 0;
  const formulaRows = React.useMemo(() => {
    if (assignmentsOnly || !selectedLine) return [] as { label: string; formula: string }[];
    const line = selectedLine.line;
    const rows: { label: string; formula: string }[] = [];
    if (line.qtyFormula) rows.push({ label: 'Qty', formula: line.qtyFormula });
    if (line.rateFormula) rows.push({ label: 'Rate', formula: line.rateFormula });
    if (line.multiplierFormula) rows.push({ label: 'Mult', formula: line.multiplierFormula });
    return rows;
  }, [assignmentsOnly, selectedLine]);

  const hasReferences = formulaRows.some(row => row.formula.includes('@'));
  const lineRefLabels = React.useMemo(() => {
    if (!hasReferences) return undefined;
    const accounts = new Map(model.budget.accounts.map(account => [account.id, account]));
    return buildFormulaLineRefLabels(buildFormulaLineRefTargets(model.version.lines, accounts));
  }, [hasReferences, model.version.lines, model.budget.accounts]);

  const formulaGlobals = React.useMemo(() => {
    if (!selectedLine) return [] as Array<{
      symbol: string;
      text: string;
      title?: string;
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
          symbol, text: display.text, kind: 'system' as const,
          ...(display.error ? { error: display.error } : {}),
          ...(display.missingDates ? { missing: true } : {}),
        };
      }
      if (budgetGlobal) {
        const display = globalDisplayValue(budgetGlobal, model.globals, model.globalErrors, systemGlobals.missingDates);
        return {
          symbol, text: display.text, kind: 'project' as const,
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
      </div>
    );
  }

  return (
    <>
      {!assignmentsOnly && <div className="space-y-1.5" data-budget-inspector-selected-line>
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 flex-1 break-words text-sm font-semibold text-[color:var(--ui-text-strong)]">
            {selectedLine.line.description || 'Untitled line'}
          </span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-[color:var(--ui-text-strong)]" data-budget-inspector-line-total>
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
        <div className="flex items-baseline justify-between gap-3 text-[11px] text-[color:var(--ui-text-muted)]">
          <span className="truncate" title={`${selectedLine.category.number} ${selectedLine.category.name} / ${selectedLine.account.number} ${selectedLine.account.name}`}>
            {selectedLine.account.number} {selectedLine.account.name}
          </span>
          <span className="shrink-0">{units.find(unit => unit.id === selectedLine.line.unit)?.name || selectedLine.line.unit} · {selectedLine.currency}</span>
        </div>
        {formulaRows.length > 0 && (
          <div className="grid grid-cols-[60px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[10.5px] leading-snug" data-budget-inspector-formulas>
            {formulaRows.map(row => (
              <React.Fragment key={row.label}>
                <span className="text-[color:var(--ui-text-muted)]">{row.label} ƒ</span>
                <span className="min-w-0 break-words font-mono text-[10px] text-[color:var(--ui-text-strong)]" data-budget-inspector-formula={row.label}>
                  {formulaDisplayExpression(row.formula, lineRefLabels, { units }).display}
                </span>
              </React.Fragment>
            ))}
            {formulaGlobals.length > 0 && (
              <>
                <span className="text-[color:var(--ui-text-muted)]">Used here</span>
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
      </div>}

      <InspectorAssignments model={model} readOnly={readOnly} line={selectedLine} kind="groups"
          onSet={onSetLibraryGroups} onToggle={toggleSelectedGroup} onEdit={onEditGroup} />
      <InspectorAssignments model={model} readOnly={readOnly} line={selectedLine} kind="fringes"
          onSet={onSetLibraryFringes} onToggle={toggleSelectedFringe} onEdit={onEditFringe} />
    </>
  );
}
