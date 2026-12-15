import type { Budget } from '../../types';
import {
  analyzeBudgetLibraryDelete, type BudgetLibraryDeleteAnalysis, type BudgetLibraryDeleteKey,
} from '../../lib/budget/libraryReferences';
import { activeBudgetVersion, budgetVersionSettings } from '../../lib/budget/model';

export interface LibraryDeleteDialogApi {
  confirm: (options: { title: string; message?: string; danger?: boolean; suppressKey?: string }) => Promise<boolean>;
  alert: (options: { title: string; message?: string }) => Promise<void>;
}

/**
 * Shared confirm/blocked dialog for Library deletions (roadmap 425): active
 * base and last currency blockers plus the reference analysis. Returns the
 * allowed analysis, or null when blocked/cancelled.
 */
export async function confirmBudgetLibraryDelete(
  dialog: LibraryDeleteDialogApi,
  budget: Budget,
  key: BudgetLibraryDeleteKey,
  id: string,
  name: string,
  suppressKey = 'lemon_schedule_budget_delete_library',
): Promise<BudgetLibraryDeleteAnalysis | null> {
  if (key === 'currencies') {
    const active = activeBudgetVersion(budget);
    const base = ((active ? budgetVersionSettings(budget, active) : budget.settings).currency || 'USD').toUpperCase();
    if (id.toUpperCase() === base) {
      await dialog.alert({
        title: `Cannot delete ${id}`,
        message: 'It is the active base currency. Choose another base currency before deleting it.',
      });
      return null;
    }
    if ((budget.currencies || []).length <= 1) {
      await dialog.alert({
        title: 'Cannot delete the last currency',
        message: 'A budget needs at least one currency.',
      });
      return null;
    }
  }
  const analysis = analyzeBudgetLibraryDelete(budget, key, id);
  if (analysis.blocked) {
    await dialog.alert({ title: `Cannot delete ${name}`, message: analysis.message });
    return null;
  }
  const ok = await dialog.confirm({
    title: `Delete ${name}?`,
    message: analysis.message,
    danger: true,
    suppressKey,
  });
  return ok ? analysis : null;
}
