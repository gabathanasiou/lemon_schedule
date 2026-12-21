import React from 'react';
import type { Budget, BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup, BudgetUnit } from '../../types';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import { makeBudgetFringe, makeBudgetGlobal, makeBudgetGroup } from '../../lib/budget/model';
import { uniqueGeneratedName, nextGeneratedIdentifier } from '../../lib/budget/libraryInputs';
import { analyzeBudgetLibraryDelete, analyzeBudgetGlobalUsage, planBudgetLibraryDelete } from '../../lib/budget/libraryReferences';
import { useProject } from '../../store';
import { useDialog } from '../Dialog';
import { describeGlobalUsage } from './BudgetLibrarySections';
import type { LibraryTableKey } from './BudgetLibraryTable';
import { confirmBudgetLibraryDelete } from './libraryDeleteDialog';

export function useBudgetLibraryRows(budget: Budget, readOnly: boolean) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const setLibrary = React.useCallback((key: LibraryTableKey, value: BudgetFringe[] | BudgetGroup[] | BudgetGlobal[] | BudgetUnit[] | BudgetCurrency[] | BudgetMarkup[]) => {
    notifyGlideLocalChange();
    switch (key) {
      case 'fringes': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetFringe[] } });
      case 'groups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGroup[] } });
      case 'globals': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGlobal[] } });
      case 'units': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetUnit[] } });
      case 'currencies': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetCurrency[] } });
      case 'markups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetMarkup[] } });
    }
  }, [dispatch]);

  const confirmDelete = React.useCallback(async (key: LibraryTableKey, id: string, name: string): Promise<boolean> => {
    if (readOnly) return false;
    if (key === 'globals') {
      const analysis = analyzeBudgetLibraryDelete(budget, 'globals', id);
      const usage = analysis.globalUsage ?? analyzeBudgetGlobalUsage(budget, id);
      const scope = describeGlobalUsage(usage);
      if (analysis.blocked) {
        await dialog.alert({
          title: `Cannot delete ${name}`,
          message: scope ? `${analysis.message} ${scope}.` : analysis.message,
        });
        return false;
      }
      const ok = await dialog.confirm({
        title: `Delete ${name}?`,
        message: scope ? `${analysis.message} ${scope}.` : analysis.message,
        danger: true,
        suppressKey: 'lemon_schedule_budget_delete_library',
      });
      if (!ok) return false;
    } else if (!(await confirmBudgetLibraryDelete(dialog, budget, key, id, name))) {
      return false;
    }
    const plan = planBudgetLibraryDelete(budget, key, id);
    if (plan.analysis.blocked) return false;
    dispatch({ type: 'BATCH_START' });
    try {
      // Clean active-version references first so the reducer's dangling guard
      // accepts the library removal in this same undo entry (roadmap 425).
      if (plan.lineUpdates.length > 0) {
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: plan.lineUpdates } });
      }
      if (key === 'fringes') {
        setLibrary('fringes', (budget.fringes || []).filter(f => f.id !== id));
      } else if (key === 'groups') {
        setLibrary('groups', (budget.groups || []).filter(g => g.id !== id));
      } else if (key === 'units') {
        setLibrary('units', (budget.units || []).filter(u => u.id !== id));
      } else if (key === 'currencies') {
        setLibrary('currencies', (budget.currencies || []).filter(c => c.code !== id));
      } else if (key === 'globals') {
        // The analysis above blocks deletion while referenced in any version
        // (including inactive/trashed) or by another project global formula.
        setLibrary('globals', (budget.globals || []).filter(g => g.id !== id));
      } else if (key === 'markups') {
        setLibrary('markups', (budget.markups || []).filter(m => m.id !== id));
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return true;
  }, [budget, dialog, dispatch, setLibrary, readOnly]);

  const deleteItemFor = (key: LibraryTableKey) => (id: string) => {
    const name = key === 'fringes' ? (budget.fringes || []).find(f => f.id === id)?.name
      : key === 'groups' ? (budget.groups || []).find(g => g.id === id)?.name
        : key === 'globals' ? (budget.globals || []).find(g => g.id === id)?.symbol
          : key === 'units' ? (budget.units || []).find(u => u.id === id)?.name
            : key === 'currencies' ? id
              : (budget.markups || []).find(m => m.id === id)?.name;
    void confirmDelete(key, id, name || 'item');
  };

  function addRow(key: 'groups' | 'fringes' | 'globals', assign?: (id: string) => void) {
    if (readOnly) return;
    dispatch({ type: 'BATCH_START' });
    try {
      if (key === 'globals') {
        const globals = budget.globals || [];
        const symbol = nextGeneratedIdentifier('G', [...globals.map(g => g.symbol), ...budget.units.map(u => u.name)]);
        const global = makeBudgetGlobal({ symbol, value: 0 });
        setLibrary(key, [...globals, global]);
        return global.id;
      }
      const name = uniqueGeneratedName(key === 'groups' ? 'New Group' : 'New Fringe', budget[key].map(item => item.name));
      if (key === 'groups') {
        const group = makeBudgetGroup({ name });
        setLibrary(key, [...budget.groups, group]);
        assign?.(group.id);
        return group.id;
      }
      const row = makeBudgetFringe({ name });
      setLibrary(key, [...budget.fringes, row]);
      assign?.(row.id);
      return row.id;
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
  }
  return { setLibrary, addRow, deleteItemFor, confirmDelete };
}

/** Focus follows the new id, including in grids that hide built-in sections. */
export function useInspectorRows(budget: Budget, readOnly: boolean, kind: 'groups' | 'fringes' | 'globals', count: number, assign?: (id: string) => void) {
  const { addRow, deleteItemFor } = useBudgetLibraryRows(budget, readOnly);
  const [focus, setFocus] = React.useState<{ token: number; rowKey: string; rowIndex: number }>();
  const viewRestore = React.useMemo(() => {
    if (!focus) return null;
    const { token, rowKey, rowIndex } = focus;
    return { token, scroll: { rowKey, rowIndex, offset: 0 }, selection: { rowKey, rowIndex, colKey: kind === 'globals' ? 'symbol' : 'name' } };
  }, [focus, kind]);
  const add = () => {
    const id = addRow(kind, assign);
    if (id) setFocus({ token: Date.now(), rowKey: kind === 'globals' ? `global:${id}` : id, rowIndex: count });
  };
  return { add, table: { onDelete: deleteItemFor(kind), focusRequest: focus, viewRestore } };
}
