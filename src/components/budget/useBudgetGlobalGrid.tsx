import React from 'react';
import type { Budget, BudgetGlobal, BudgetVersion, Project } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { activeBudgetVersion } from '../../lib/budget/model';
import { commitBudgetGlobalEdits, isLibraryCommitError, isSystemBudgetGlobal, type LibraryCellEdit } from '../../lib/budget/libraryInputs';
import { analyzeBudgetGlobalUsage, planBudgetGlobalRename, type BudgetGlobalRenamePlan } from '../../lib/budget/libraryReferences';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import type { InlineGlideEdit } from '../InlineGlideTable';
import type { LibraryRow } from './BudgetLibraryTable';
import { describeGlobalUsage, globalDisplayValue, previewGlobalFormulaDraft } from './BudgetLibrarySections';
import { computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { useProject } from '../../store';
import { buildFormulaBook, type FormulaBookEntry } from '../../lib/budget/formulaBook';
import { formulaErrorMessage } from '../../lib/budget/formula';
/** Apply a validated global-rename plan to a working budget (mirrors the
 *  reducer's exact-token cascade) so the rest of a multi-cell batch validates
 *  against the renamed globals before anything is dispatched. */
function applyGlobalRenamePlan(budget: Budget, plan: BudgetGlobalRenamePlan): Budget {
  if (!plan.ok) return budget;
  const updatesById = new Map(plan.versionUpdates.map(update => [update.versionId, update]));
  const applyVersion = (version: BudgetVersion): BudgetVersion => {
    const update = updatesById.get(version.id);
    if (!update || update.updates.length === 0) return version;
    const byLine = new Map(update.updates.map(item => [item.id, item.updates]));
    return {
      ...version,
      lines: (version.lines || []).map(line => (
        byLine.has(line.id) ? { ...line, ...byLine.get(line.id)!, id: line.id } : line
      )),
    };
  };
  return {
    ...budget,
    globals: plan.globals,
    versions: (budget.versions || []).map(applyVersion),
    versionTrash: (budget.versionTrash || []).map(item => {
      const update = updatesById.get(item.version.id);
      if (!update || update.updates.length === 0) return item;
      return { ...item, version: applyVersion(item.version) };
    }),
  };
}

export function useBudgetGlobalGrid(project: Project, model: BudgetModel, readOnly: boolean) {
  const { dispatch } = useProject();
  const budget = model.budget;
  /** Measured schedule globals + missing-date metadata (never fake zeros). */
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  /** Project globals shown in the editable table (system rows live in the
   *  read-only Schedule section, classified by the one system registry). */
  const projectGlobals = React.useMemo(
    () => (budget.globals || [])
      .map((global, index) => ({ global, index }))
      .filter(entry => !isSystemBudgetGlobal(entry.global)),
    [budget.globals],
  );
  const formulaBookOptions = React.useMemo(() => ({
    system: systemGlobals.values,
    globals: budget.globals || [],
    values: model.globals,
    errors: model.globalErrors,
    systemMissingDates: systemGlobals.missingDates,
    units: budget.units || [],
  }), [
    systemGlobals.values, systemGlobals.missingDates,
    budget.globals, model.globals, model.globalErrors, budget.units,
  ]);

  const formulaBookEntries = React.useMemo(
    () => buildFormulaBook(formulaBookOptions),
    [formulaBookOptions],
  );
  // Each editor excludes its own symbol. Build only the books actually opened.
  const globalEntriesById = React.useMemo(() => new Map<string, FormulaBookEntry[]>(), [formulaBookOptions]);
  // ---- globals -------------------------------------------------------------
  const globalRows: LibraryRow[] = projectGlobals.map(({ global }) => {
    const display = globalDisplayValue(global, model.globals, model.globalErrors, systemGlobals.missingDates);
    return {
      key: `global:${global.id}`,
      id: global.id,
      symbol: global.symbol,
      description: global.description || '',
      value: display.text,
      error: display.error ? '1' : '',
    };
  });

  /** Validate + apply a global edit batch. Symbol changes take the safe
   *  rename cascade (`planBudgetGlobalRename` → `RENAME_BUDGET_GLOBAL`);
   *  description/value/formula edits go through `commitBudgetGlobalEdits`
   *  on the renamed working set. Returns the rejection reason or null. */
  const applyGlobalLibraryEdits = React.useCallback((edits: InlineGlideEdit[]): string | null => {
    if (readOnly) return 'This budget is read-only.';
    const active = activeBudgetVersion(budget);
    if (active?.locked) return 'The active budget version is locked — unlock it before editing shared globals.';
    const mapped: LibraryCellEdit[] = [];
    for (const edit of edits) {
      const entry = projectGlobals[edit.row];
      if (!entry) continue;
      if (edit.colKey === 'value' && edit.formula !== undefined) {
        // Inline formula overlay commit: an empty expression is a deliberate
        // clear of the stored formula (the backing number is restored).
        if (!edit.formula.trim()) mapped.push({ row: entry.index, colKey: 'formula', value: '' });
        else mapped.push({ row: entry.index, colKey: 'value', value: `=${edit.formula}` });
      } else {
        mapped.push({ row: entry.index, colKey: edit.colKey, value: edit.value });
      }
    }
    if (mapped.length === 0) return null;
    const symbolEdits = mapped.filter(edit => edit.colKey === 'symbol');
    const otherEdits = mapped.filter(edit => edit.colKey !== 'symbol');

    let workingBudget = budget;
    const renameSteps: Array<{ id: string; symbol: string }> = [];
    for (const edit of symbolEdits) {
      const target = workingBudget.globals?.[edit.row];
      if (!target) continue;
      const requestedKey = edit.value.trim().toUpperCase();
      const unitCollision = (budget.units || []).find(unit => unit.name.trim().toUpperCase() === requestedKey);
      if (unitCollision) return `Symbol “${edit.value}” rejected for “${target.symbol}”: A unit already uses “${unitCollision.name}”. Choose another name so formulas stay unambiguous.`;
      const plan = planBudgetGlobalRename(workingBudget, target.id, edit.value);
      if (!plan.ok) return plan.reason || 'Rename blocked.';
      if (plan.changedGlobalCount === 0 && plan.changedLineCount === 0) continue;
      renameSteps.push({ id: plan.globalId, symbol: plan.to });
      workingBudget = applyGlobalRenamePlan(workingBudget, plan);
    }

    let finalGlobals: BudgetGlobal[] | null = null;
    if (otherEdits.length > 0) {
      const result = commitBudgetGlobalEdits(workingBudget.globals || [], otherEdits, { units: budget.units || [] });
      if (isLibraryCommitError(result)) return result.error;
      finalGlobals = result.value;
    }
    if (renameSteps.length === 0 && !finalGlobals) return null;
    dispatch({ type: 'BATCH_START' });
    try {
      for (const step of renameSteps) {
        dispatch({ type: 'RENAME_BUDGET_GLOBAL', payload: { id: step.id, symbol: step.symbol } });
      }
      if (finalGlobals) {
        notifyGlideLocalChange();
        dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: finalGlobals } });
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return null;
  }, [budget, dispatch, projectGlobals, readOnly]);
  const globalUsageText = React.useMemo(() => new Map<string, string | null>(), [budget]);

  /** Minimal hover info on the actual Symbol/Description cells — no extra
   *  info column or per-row view button. */
  const globalRowTooltip = React.useCallback((_row: Record<string, string>, rowIndex: number, colKey: string) => {
    if (colKey !== 'symbol' && colKey !== 'description') return null;
    const entry = projectGlobals[rowIndex];
    if (!entry) return null;
    const { global } = entry;
    const display = globalDisplayValue(global, model.globals, model.globalErrors, systemGlobals.missingDates);
    const formula = global.formula?.trim();
    if (!globalUsageText.has(global.id)) {
      globalUsageText.set(global.id, describeGlobalUsage(analyzeBudgetGlobalUsage(budget, global.id)));
    }
    const usage = globalUsageText.get(global.id);
    if (!usage && !display.error && !formula) return null;
    return (
      <div data-global-hover-info className="max-w-xs space-y-0.5 text-[11px] leading-snug">
        <p className="font-semibold">{global.symbol}</p>
        {global.description ? <p>{global.description}</p> : null}
        {display.error ? (
          <p className="text-rose-600">Error {display.error}: {formulaErrorMessage(display.error)}</p>
        ) : formula ? (
          <p className="font-sans">={formula} → {display.text}</p>
        ) : null}
        {usage ? <p className="opacity-80">{usage}</p> : null}
      </div>
    );
  }, [projectGlobals, model.globals, model.globalErrors, systemGlobals.missingDates, globalUsageText, budget]);

  const getGlobalEditor = React.useCallback((rowIndex: number, colKey: string) => {
    if (readOnly) return null;
    // Text editor wrapper keeps the edit-on-type seed in the editor (the
    // Symbol cell of a freshly added global accepts naming immediately).
    if (colKey === 'symbol' || colKey === 'description') return { kind: 'text' as const };
    if (colKey !== 'value') return null;
    const entry = projectGlobals[rowIndex];
    if (!entry) return null;
    const global = entry.global;
    let entries = globalEntriesById.get(global.id);
    if (!entries) {
      entries = buildFormulaBook({ ...formulaBookOptions, excludeSymbol: global.symbol });
      globalEntriesById.set(global.id, entries);
    }
    return {
      kind: 'formula' as const,
      formula: global.formula?.trim() || undefined,
      entries,
      ariaLabel: `Value for ${global.symbol}`,
      placeholder: 'SHOOT_DAYS + 2',
      units: budget.units || [],
      preview: (draft: string) => previewGlobalFormulaDraft(draft, {
        global,
        globals: budget.globals || [],
        systemValues: systemGlobals.values,
        systemMissingDates: systemGlobals.missingDates,
        units: budget.units || [],
      }),
    };
  }, [readOnly, projectGlobals, globalEntriesById, formulaBookOptions, budget.globals, systemGlobals, budget.units]);

  /** Stored formula for range copy on Value cells (works even in read-only). */
  const getGlobalFormula = React.useCallback((rowIndex: number, colKey: string) => {
    if (colKey !== 'value') return undefined;
    return projectGlobals[rowIndex]?.global.formula?.trim() || undefined;
  }, [projectGlobals]);

  return { globalRows, projectGlobals, systemGlobals, formulaBookEntries, getGlobalEditor, getGlobalFormula, globalRowTooltip, applyGlobalLibraryEdits };
}
