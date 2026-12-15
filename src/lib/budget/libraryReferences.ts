import type { Budget, BudgetGlobal, BudgetLine } from '../../types';
import { activeBudgetVersion } from './model';
import { formulaSymbols } from './formula';

/**
 * Budget Library deletion safety (roadmap 425) — ONE pure read model shared
 * by the UI confirm helper and the reducer's dangling-removal guard. Chart/
 * library objects are shared across versions; an allowed delete may clean the
 * active version only, while inactive/locked/trashed references, shared fringe
 * groups, fallback-unit references and cross-version formula dependencies block
 * before any version is rewritten. Markups keep their global all-version delete
 * warning and globals keep the documented active-formula `#REF!` semantics.
 */

export type BudgetLibraryDeleteKey = 'fringes' | 'groups' | 'globals' | 'units' | 'currencies' | 'markups';
export const BUDGET_FALLBACK_UNIT_ID = 'unit-flat';

export interface BudgetLibraryDeleteAnalysis {
  blocked: boolean;
  message: string;
  /** Active-version lines/formulas affected by the delete. */
  activeCount: number;
  /** Stored active references left (reducer dangling guard). */
  activeStoredCount: number;
}

export interface BudgetLibraryDeletePlan {
  analysis: BudgetLibraryDeleteAnalysis;
  lineUpdates: Array<{ id: string; updates: Partial<BudgetLine> }>;
}

type UseKey = 'fringes' | 'groups' | 'units' | 'currencies';
interface VersionUse { name: string; locked: boolean; trashed: boolean; count: number }

const upper = (value: unknown) => String(value ?? '').trim().toUpperCase();
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const joinAnd = (parts: string[]) => parts.length <= 1
  ? parts[0] || ''
  : parts.length === 2
    ? `${parts[0]} and ${parts[1]}`
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

function versionUses(budget: Budget, activeId: string | undefined, count: (lines: BudgetLine[]) => number): VersionUse[] {
  const uses: VersionUse[] = [];
  const push = (name: string, locked: boolean, trashed: boolean, lines: BudgetLine[]) => {
    const n = count(lines);
    if (n > 0) uses.push({ name, locked, trashed, count: n });
  };
  for (const version of budget.versions || []) {
    if (version.id !== activeId) push(version.name, !!version.locked, false, version.lines || []);
  }
  for (const item of budget.versionTrash || []) {
    push(item.version.name, !!item.version.locked, true, item.version.lines || []);
  }
  return uses;
}

function versionLabel(use: VersionUse): string {
  if (use.trashed) return `${use.name} (in trash${use.locked ? ', locked' : ''})`;
  return use.locked ? `${use.name} (locked)` : `${use.name} (inactive)`;
}

function versionSummary(uses: VersionUse[], one: string, many: string): string {
  return joinAnd(uses.map(use => `${plural(use.count, one, many)} in ${versionLabel(use)}`));
}

function lineRef(key: UseKey, id: string, line: BudgetLine, fringeGroups?: string[]): boolean {
  switch (key) {
    case 'fringes':
      return (line.fringes || []).includes(id)
        || (!!fringeGroups?.length && (line.groups || []).some(groupId => fringeGroups.includes(groupId)));
    case 'groups': return (line.groups || []).includes(id);
    case 'units': return line.unit === id;
    case 'currencies': return line.currency === id;
  }
}

function globalSymbols(globals: BudgetGlobal[], id: string): Set<string> {
  const symbol = upper(globals.find(global => global.id === id)?.symbol);
  const affected = new Set<string>(symbol ? [symbol] : []);
  if (!symbol) return affected;
  const definitions = globals.filter(global =>
    global.id !== id && !global.system && !!global.symbol && !!global.formula?.trim());
  for (let changed = true; changed;) {
    changed = false;
    for (const global of definitions) {
      const candidate = upper(global.symbol);
      if (!affected.has(candidate) && formulaSymbols(global.formula).some(ref => affected.has(upper(ref)))) {
        affected.add(candidate);
        changed = true;
      }
    }
  }
  return affected;
}

function countFormulaRefs(lines: BudgetLine[], symbols: Set<string>): number {
  let count = 0;
  if (symbols.size === 0) return count;
  for (const line of lines) {
    for (const expr of [line.qtyFormula, line.rateFormula, line.multiplierFormula]) {
      if (expr?.trim() && formulaSymbols(expr).some(symbol => symbols.has(upper(symbol)))) count++;
    }
  }
  return count;
}

function unitFallbackTarget(budget: Budget, removingId: string): string | undefined {
  if (removingId === BUDGET_FALLBACK_UNIT_ID) return undefined;
  const units = budget.units || [];
  if (units.some(unit => unit.id === BUDGET_FALLBACK_UNIT_ID)) return BUDGET_FALLBACK_UNIT_ID;
  return (units.find(unit => unit.id !== removingId && unit.type === 'flat')
    || units.find(unit => unit.id !== removingId))?.id;
}

function result(blocked: boolean, message: string, activeCount: number, activeStoredCount = 0): BudgetLibraryDeleteAnalysis {
  return { blocked, message, activeCount, activeStoredCount };
}

export function analyzeBudgetLibraryDelete(
  budget: Budget,
  key: BudgetLibraryDeleteKey,
  id: string,
): BudgetLibraryDeleteAnalysis {
  if (key === 'markups') {
    return result(false, 'The markup will be removed from the budget totals in every version. Undo is available.', 0);
  }
  const active = activeBudgetVersion(budget);
  const activeLines = active?.lines || [];
  if (key === 'globals') {
    const affected = globalSymbols(budget.globals || [], id);
    const activeCount = countFormulaRefs(activeLines, affected);
    const other = versionUses(budget, active?.id, lines => countFormulaRefs(lines, affected));
    if (other.length > 0) {
      return result(true, `Referenced by ${versionSummary(other, 'formula', 'formulas')}. Deleting it would change those versions' calculations, so it was not deleted.`, activeCount);
    }
    return result(false, activeCount > 0
      ? `Used by ${plural(activeCount, 'formula', 'formulas')} in the active version — ${activeCount === 1 ? 'that formula will' : 'those formulas will'} show #REF!. Undo is available.`
      : 'Undo is available.', activeCount);
  }

  const typedKey = key as UseKey;
  const fringe = key === 'fringes' ? (budget.fringes || []).find(item => item.id === id) : undefined;
  const countLines = (lines: BudgetLine[]) => key === 'fringes' && !fringe
    ? 0
    : lines.filter(line => lineRef(typedKey, id, line, fringe?.groups)).length;
  const activeCount = countLines(activeLines);
  const activeStoredCount = activeLines.filter(line => {
    if (key === 'fringes') return (line.fringes || []).includes(id);
    return lineRef(typedKey, id, line);
  }).length;
  const other = versionUses(budget, active?.id, countLines);
  const noun = key === 'fringes' ? 'fringe' : key === 'groups' ? 'group' : key === 'units' ? 'unit' : 'currency';

  if (key === 'groups') {
    const fringes = (budget.fringes || []).filter(item => (item.groups || []).includes(id));
    const parts: string[] = [];
    if (fringes.length > 0) {
      parts.push(`${plural(fringes.length, 'shared fringe', 'shared fringes')} (${fringes.map(item => item.name || 'Untitled fringe').join(', ')})`);
    }
    if (other.length > 0) parts.push(versionSummary(other, 'line', 'lines'));
    if (parts.length > 0) {
      return result(true, `Used by ${joinAnd(parts)}. Deleting this group would leave references dangling, so it was not deleted.`, activeCount, activeStoredCount);
    }
  } else if (other.length > 0) {
    return result(true, `Used by ${versionSummary(other, 'line', 'lines')}. Deleting this ${noun} would leave dangling references there, so it was not deleted.`, activeCount, activeStoredCount);
  }

  if (key === 'units') {
    const fallback = id === BUDGET_FALLBACK_UNIT_ID && activeCount > 0;
    if (fallback) {
      const name = (budget.units || []).find(unit => unit.id === id)?.name || 'Flat';
      return result(true, `“${name}” is the fallback unit for new lines and when another unit is deleted (used by ${plural(activeCount, 'line', 'lines')} in the active version). It was not deleted.`, activeCount, activeStoredCount);
    }
    if (activeCount > 0 && !unitFallbackTarget(budget, id)) {
      return result(true, 'The fallback unit (Flat) is missing from the library, so active lines using this unit cannot be safely reassigned. It was not deleted.', activeCount, activeStoredCount);
    }
  }

  return result(false, activeCount > 0
    ? `Used by ${plural(activeCount, 'line', 'lines')} — those references will be cleared. Undo is available.`
    : 'Undo is available.', activeCount, activeStoredCount);
}

export function planBudgetLibraryDelete(
  budget: Budget,
  key: BudgetLibraryDeleteKey,
  id: string,
): BudgetLibraryDeletePlan {
  const analysis = analyzeBudgetLibraryDelete(budget, key, id);
  const lineUpdates: BudgetLibraryDeletePlan['lineUpdates'] = [];
  if (!analysis.blocked) {
    const lines = activeBudgetVersion(budget)?.lines || [];
    if (key === 'fringes') {
      for (const line of lines) {
        if ((line.fringes || []).includes(id)) {
          lineUpdates.push({ id: line.id, updates: { fringes: (line.fringes || []).filter(itemId => itemId !== id) } });
        }
      }
    } else if (key === 'groups') {
      for (const line of lines) {
        if ((line.groups || []).includes(id)) {
          lineUpdates.push({ id: line.id, updates: { groups: (line.groups || []).filter(itemId => itemId !== id) } });
        }
      }
    } else if (key === 'units') {
      const fallback = unitFallbackTarget(budget, id) || BUDGET_FALLBACK_UNIT_ID;
      for (const line of lines) if (line.unit === id) lineUpdates.push({ id: line.id, updates: { unit: fallback } });
    } else if (key === 'currencies') {
      for (const line of lines) if (line.currency === id) lineUpdates.push({ id: line.id, updates: { currency: undefined } });
    }
  }
  return { analysis, lineUpdates };
}

function libraryArray(budget: Budget, key: BudgetLibraryDeleteKey): unknown[] {
  switch (key) {
    case 'fringes': return budget.fringes || [];
    case 'groups': return budget.groups || [];
    case 'globals': return budget.globals || [];
    case 'units': return budget.units || [];
    case 'currencies': return budget.currencies || [];
    case 'markups': return budget.markups || [];
  }
}

/** Safe id/code accessor: currencies use `code`, every other Library item uses `id`. */
function budgetLibraryItemId(key: BudgetLibraryDeleteKey, item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const raw = key === 'currencies'
    ? (item as { code?: unknown }).code
    : (item as { id?: unknown }).id;
  return typeof raw === 'string' ? raw : '';
}

/** Ids/codes removed from a Library array (the reducer's dangling guard). */
export function removedBudgetLibraryIds(
  budget: Budget,
  key: BudgetLibraryDeleteKey,
  nextValue: ReadonlyArray<unknown>,
): string[] {
  const nextIds = new Set(nextValue.map(item => budgetLibraryItemId(key, item)).filter(Boolean));
  return libraryArray(budget, key)
    .map(item => budgetLibraryItemId(key, item))
    .filter(id => id && !nextIds.has(id));
}

/** Reducer guard: active-only references must be cleaned first (the UI does
 *  so in the same batch); globals keep `#REF!` semantics and markups keep
 *  their global delete warning. */
export function isBudgetLibraryRemovalSafe(budget: Budget, key: BudgetLibraryDeleteKey, id: string): boolean {
  const analysis = analyzeBudgetLibraryDelete(budget, key, id);
  if (analysis.blocked) return false;
  return key === 'globals' || key === 'markups' || analysis.activeStoredCount === 0;
}
