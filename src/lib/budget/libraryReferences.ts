import type { Budget, BudgetGlobal, BudgetLine, BudgetVersion } from '../../types';
import { activeBudgetVersion } from './model';
import { formulaSymbols, renameFormulaSymbol } from './formula';
import { globalSymbolValidationError, isSystemBudgetGlobal } from './libraryInputs';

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
  /** Where-used summary for global deletions (versions/examples/dependents). */
  globalUsage?: BudgetGlobalUsageSummary;
}

export interface BudgetGlobalUsageVersion {
  versionId: string;
  name: string;
  active: boolean;
  locked: boolean;
  trashed: boolean;
  /** Number of formula expressions referencing the global (directly or indirectly). */
  formulaCount: number;
  /** Number of distinct lines carrying those formulas. */
  lineCount: number;
  examples: string[];
}

export interface BudgetGlobalUsageSummary {
  globalId: string;
  symbol: string;
  dependentGlobals: Array<{ id: string; symbol: string; formula: string }>;
  versions: BudgetGlobalUsageVersion[];
  totalFormulaRefs: number;
  totalLineRefs: number;
  examples: string[];
}

export interface BudgetGlobalRenameLineUpdate {
  id: string;
  updates: Partial<BudgetLine>;
}

export interface BudgetGlobalRenameVersionUpdate {
  versionId: string;
  name: string;
  trashed: boolean;
  locked: boolean;
  updates: BudgetGlobalRenameLineUpdate[];
}

export interface BudgetGlobalRenamePlan {
  ok: boolean;
  reason?: string;
  globalId: string;
  from: string;
  to: string;
  globals: BudgetGlobal[];
  versionUpdates: BudgetGlobalRenameVersionUpdate[];
  changedGlobalCount: number;
  changedLineCount: number;
  usage: BudgetGlobalUsageSummary;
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

function findGlobal(globals: BudgetGlobal[], idOrSymbol: string): BudgetGlobal | undefined {
  const needle = String(idOrSymbol ?? '').trim();
  if (!needle) return undefined;
  return globals.find(global => global.id === needle)
    || globals.find(global => upper(global.symbol) === upper(needle));
}

function globalSymbols(globals: BudgetGlobal[], id: string): Set<string> {
  const target = globals.find(global => global.id === id);
  const symbol = upper(target?.symbol);
  const affected = new Set<string>(symbol ? [symbol] : []);
  if (!symbol || !target) return affected;
  const definitions = globals.filter(global =>
    global.id !== target.id && !global.system && !!global.symbol && !!global.formula?.trim());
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

function emptyGlobalUsage(globalId = '', symbol = ''): BudgetGlobalUsageSummary {
  return {
    globalId,
    symbol,
    dependentGlobals: [],
    versions: [],
    totalFormulaRefs: 0,
    totalLineRefs: 0,
    examples: [],
  };
}

function usageVersionLabel(version: BudgetGlobalUsageVersion): string {
  if (version.trashed) return `${version.name} (in trash${version.locked ? ', locked' : ''})`;
  if (version.active) return `${version.name} (active${version.locked ? ', locked' : ''})`;
  if (version.locked) return `${version.name} (locked)`;
  return `${version.name} (inactive)`;
}

/** Where-used read model for one project global: every version (active,
 *  inactive and trashed) plus indirect global-formula dependents and examples.
 *  Line-reference tokens (`@id.Qty`) are ignored by `formulaSymbols`. */
export function analyzeBudgetGlobalUsage(budget: Budget, idOrSymbol: string): BudgetGlobalUsageSummary {
  const globals = budget.globals || [];
  const target = findGlobal(globals, idOrSymbol);
  if (!target) return emptyGlobalUsage();
  const affected = globalSymbols(globals, target.id);
  const dependentGlobals = globals
    .filter(global => global.id !== target.id && !isSystemBudgetGlobal(global) && !!global.formula?.trim() && affected.has(upper(global.symbol)))
    .map(global => ({ id: global.id, symbol: upper(global.symbol), formula: global.formula || '' }));
  const versions: BudgetGlobalUsageVersion[] = [];
  const seen = new Set<string>();
  const collect = (
    version: { id: string; name?: string; locked?: boolean; lines?: BudgetLine[] },
    meta: { active: boolean; trashed: boolean },
  ) => {
    if (!version || seen.has(version.id)) return;
    seen.add(version.id);
    let formulaCount = 0;
    const lineIds = new Set<string>();
    const examples: string[] = [];
    for (const line of version.lines || []) {
      const fields: Array<[keyof BudgetLine, string]> = [
        ['qtyFormula', 'Qty'], ['rateFormula', 'Rate'], ['multiplierFormula', 'X'],
      ];
      for (const [field, label] of fields) {
        const expr = line[field];
        if (typeof expr !== 'string' || !expr.trim()) continue;
        if (!formulaSymbols(expr).some(symbol => affected.has(upper(symbol)))) continue;
        formulaCount++;
        lineIds.add(line.id);
        if (examples.length < 3) examples.push(`${line.description || 'Untitled line'} (${label} formula)`);
      }
    }
    if (formulaCount === 0) return;
    versions.push({
      versionId: version.id,
      name: version.name || 'Budget',
      active: meta.active,
      locked: !!version.locked,
      trashed: meta.trashed,
      formulaCount,
      lineCount: lineIds.size,
      examples,
    });
  };
  for (const version of budget.versions || []) {
    collect(version, { active: version.id === budget.activeVersionId, trashed: false });
  }
  for (const item of budget.versionTrash || []) {
    collect(item.version, { active: false, trashed: true });
  }
  const examples: string[] = [];
  for (const version of versions) {
    for (const example of version.examples) {
      if (examples.length >= 5) break;
      if (!examples.includes(example)) examples.push(example);
    }
  }
  return {
    globalId: target.id,
    symbol: upper(target.symbol),
    dependentGlobals,
    versions,
    totalFormulaRefs: versions.reduce((sum, version) => sum + version.formulaCount, 0),
    totalLineRefs: versions.reduce((sum, version) => sum + version.lineCount, 0),
    examples,
  };
}

/**
 * Plan an exact-token rename of one project global: renames its symbol and
 * rewrites the old symbol token in every project global's formula and every
 * referencing line formula across all versions (active/inactive/trashed).
 * Blocked with a reason when it would touch a locked version, the active
 * version is locked, the symbol is invalid/reserved/duplicate, or the target
 * is a system row. Pure — never mutates `budget`.
 */
export function planBudgetGlobalRename(
  budget: Budget,
  globalIdOrSymbol: string,
  nextSymbol: string,
): BudgetGlobalRenamePlan {
  const globals = budget.globals || [];
  const target = findGlobal(globals, globalIdOrSymbol);
  const to = upper(nextSymbol);
  const from = upper(target?.symbol);
  const usage = target ? analyzeBudgetGlobalUsage(budget, target.id) : emptyGlobalUsage();
  const base = {
    globalId: target?.id || '',
    from,
    to,
    globals: globals.map(global => ({ ...global })),
    versionUpdates: [] as BudgetGlobalRenameVersionUpdate[],
    changedGlobalCount: 0,
    changedLineCount: 0,
    usage,
  };
  const blocked = (reason: string): BudgetGlobalRenamePlan => ({ ...base, ok: false, reason });
  if (!target) return blocked('Global not found.');
  if (isSystemBudgetGlobal(target)) return blocked('System values are read-only and cannot be renamed.');
  if (!to) return blocked('Enter a symbol.');
  if (target.symbol === to) return { ...base, ok: true };
  const symbolError = globalSymbolValidationError(to);
  if (symbolError) return blocked(symbolError);
  const duplicate = globals.find(global => global.id !== target.id && upper(global.symbol) === to);
  if (duplicate) return blocked(`Symbol “${to}” is already used by another global.`);
  const unitCollision = (budget.units || []).find(unit => unit.name.trim().toUpperCase() === to);
  if (unitCollision) {
    return blocked(`Symbol “${to}” is already used by a unit. Choose another name so formulas stay unambiguous.`);
  }
  const active = activeBudgetVersion(budget);
  if (active?.locked) {
    return blocked('The active budget version is locked — unlock it before renaming a shared global.');
  }

  let changedGlobalCount = 0;
  const nextGlobals = globals.map(global => {
    if (isSystemBudgetGlobal(global)) return global;
    let changed = false;
    const next: BudgetGlobal = { ...global };
    if (global.id === target.id) {
      next.symbol = to;
      if (global.symbol !== to) changed = true;
    }
    if (global.formula) {
      const renamed = renameFormulaSymbol(global.formula, from, to);
      if (renamed !== global.formula) {
        next.formula = renamed;
        changed = true;
      }
    }
    if (!changed) return global;
    changedGlobalCount++;
    return next;
  });

  const versionUpdates: BudgetGlobalRenameVersionUpdate[] = [];
  const lockBlocks: string[] = [];
  let changedLineCount = 0;
  const planVersion = (
    version: { id: string; name?: string; locked?: boolean; lines?: BudgetLine[] },
    meta: { active: boolean; trashed: boolean },
  ) => {
    const updates: BudgetGlobalRenameLineUpdate[] = [];
    for (const line of version.lines || []) {
      const patch: Partial<BudgetLine> = {};
      for (const field of ['qtyFormula', 'rateFormula', 'multiplierFormula'] as const) {
        const expr = line[field];
        if (typeof expr !== 'string' || !expr.trim()) continue;
        const renamed = renameFormulaSymbol(expr, from, to);
        if (renamed !== expr) patch[field] = renamed;
      }
      if (Object.keys(patch).length > 0) updates.push({ id: line.id, updates: patch });
    }
    if (updates.length === 0) return;
    if (version.locked) {
      const where = meta.trashed ? ' (in trash)' : meta.active ? '' : '';
      lockBlocks.push(`${version.name || 'Budget'}${where}`);
      return;
    }
    changedLineCount += updates.length;
    versionUpdates.push({
      versionId: version.id,
      name: version.name || 'Budget',
      trashed: meta.trashed,
      locked: false,
      updates,
    });
  };
  for (const version of budget.versions || []) {
    planVersion(version, { active: version.id === budget.activeVersionId, trashed: false });
  }
  for (const item of budget.versionTrash || []) {
    planVersion(item.version, { active: false, trashed: true });
  }
  if (lockBlocks.length > 0) {
    return blocked(`Cannot rename “${from}”: referenced in locked ${lockBlocks.length === 1 ? 'version' : 'versions'} ${lockBlocks.map(name => `“${name}”`).join(', ')}. Unlock or duplicate it first.`);
  }

  return {
    ...base,
    ok: true,
    globals: nextGlobals,
    versionUpdates,
    changedGlobalCount,
    changedLineCount,
  };
}

function unitFallbackTarget(budget: Budget, removingId: string): string | undefined {
  if (removingId === BUDGET_FALLBACK_UNIT_ID) return undefined;
  const units = budget.units || [];
  if (units.some(unit => unit.id === BUDGET_FALLBACK_UNIT_ID)) return BUDGET_FALLBACK_UNIT_ID;
  return (units.find(unit => unit.id !== removingId && unit.type === 'flat')
    || units.find(unit => unit.id !== removingId))?.id;
}

function result(
  blocked: boolean,
  message: string,
  activeCount: number,
  activeStoredCount = 0,
  globalUsage?: BudgetGlobalUsageSummary,
): BudgetLibraryDeleteAnalysis {
  return { blocked, message, activeCount, activeStoredCount, ...(globalUsage ? { globalUsage } : {}) };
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
    const usage = analyzeBudgetGlobalUsage(budget, id);
    const activeCount = usage.versions.find(version => version.active)?.formulaCount ?? 0;
    const parts = usage.versions.map(version =>
      `${plural(version.formulaCount, 'formula', 'formulas')} in ${usageVersionLabel(version)}`);
    if (usage.dependentGlobals.length > 0) {
      parts.push(`${plural(usage.dependentGlobals.length, 'global formula', 'global formulas')} (${usage.dependentGlobals.map(global => global.symbol || global.id).join(', ')})`);
    }
    if (parts.length > 0) {
      return result(
        true,
        `Referenced by ${joinAnd(parts)}. Deleting it would break those formulas, so it was not deleted.`,
        activeCount,
        0,
        usage,
      );
    }
    return result(false, 'Undo is available.', 0, 0, usage);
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

  if (key === 'units') {
    // Package A/C references: conversions, per-unit fringe bases and HOURS()/
    // CONVERT() unit refs in globals or line formulas (all versions + trash).
    // These are shared calculations, never silently rewritten by a delete.
    const unitToken = `@${id}.Unit`.toLowerCase();
    const parts: string[] = [];
    const basisFringes = (budget.fringes || []).filter(item => item.calc === 'fixedPerUnit' && item.basisUnit === id);
    if (basisFringes.length > 0) {
      parts.push(`${plural(basisFringes.length, 'fringe', 'fringes')} (${basisFringes.map(item => item.name || 'Untitled fringe').join(', ')})`);
    }
    let conversionCount = 0;
    let formulaCount = 0;
    const scan = (version: BudgetVersion) => {
      for (const line of version.lines || []) {
        if (line.conversion && (line.conversion.fromUnit === id || line.conversion.toUnit === id)) conversionCount++;
        if ([line.qtyFormula, line.rateFormula, line.multiplierFormula].some(expr => String(expr ?? '').toLowerCase().includes(unitToken))) formulaCount++;
      }
    };
    for (const version of budget.versions || []) scan(version);
    for (const item of budget.versionTrash || []) scan(item.version);
    const globalFormulaCount = (budget.globals || []).filter(global => String(global.formula ?? '').toLowerCase().includes(unitToken)).length;
    if (conversionCount > 0) parts.push(plural(conversionCount, 'linked quantity conversion', 'linked quantity conversions'));
    if (formulaCount > 0) parts.push(`${plural(formulaCount, 'line formula', 'line formulas')} using HOURS()/CONVERT()`);
    if (globalFormulaCount > 0) parts.push(`${plural(globalFormulaCount, 'global formula', 'global formulas')} using HOURS()/CONVERT()`);
    if (parts.length > 0) {
      return result(true, `Referenced by ${joinAnd(parts)}. Deleting this unit would break those calculations, so it was not deleted.`, activeCount, activeStoredCount);
    }
  }

  if (key === 'groups') {
    const fringes = (budget.fringes || []).filter(item => (item.groups || []).includes(id));
    const parts: string[] = [];
    if (fringes.length > 0) {
      parts.push(`${plural(fringes.length, 'shared fringe', 'shared fringes')} (${fringes.map(item => item.name || 'Untitled fringe').join(', ')})`);
    }
    // Package D: group exclusions are version-specific; deleting a group
    // referenced by any version/trash exclusion would leave a dangling id.
    const excludedUses = [
      ...(budget.versions || []).map(version => ({ version, trashed: false })),
      ...(budget.versionTrash || []).map(item => ({ version: item.version, trashed: true })),
    ].filter(({ version }) => (version.excludedGroups || []).includes(id));
    if (excludedUses.length > 0) {
      parts.push(joinAnd(excludedUses.map(({ version, trashed }) => `exclusions in ${trashed ? `${version.name} (in trash)` : version.name}`)));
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
      const fallbackUnit = (budget.units || []).find(unit => unit.id === fallback);
      const fallbackIsFlat = fallbackUnit ? fallbackUnit.type === 'flat' : (fallback === BUDGET_FALLBACK_UNIT_ID);
      for (const line of lines) {
        if (line.unit === id) {
          lineUpdates.push({
            id: line.id,
            updates: {
              unit: fallback,
              ...(line.conversion ? { conversion: undefined } : {}),
              ...(!fallbackIsFlat && line.fixedFee ? { fixedFee: undefined } : {}),
            },
          });
        }
      }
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
  return key === 'markups' || analysis.activeStoredCount === 0;
}
