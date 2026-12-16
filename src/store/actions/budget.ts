import type {
  Budget, BudgetAccount, BudgetCategory, BudgetCurrency, BudgetFringe,
  BudgetFringeRange, BudgetGlobal, BudgetGroup, BudgetLine,
  BudgetMarkup, BudgetSettings, BudgetUnit, BudgetVersion, BudgetVersionTrashItem, Project,
} from '../../types';
import type { Action, State } from '../reducer';
import { budgetGroupRollup, cloneBudgetVersion, nextBudgetNumber, pruneBudgetVersionTrash } from '../../lib/budget/model';
import { templateBudget } from '../../lib/budget/templates';
import { defaultBudgetSettingsForProject } from '../../lib/budget/currencyDefaults';
import { planBaseCurrencySwitch } from '../../lib/budget/currencySwitch';
import {
  isBudgetLibraryRemovalSafe, planBudgetGlobalRename, removedBudgetLibraryIds,
} from '../../lib/budget/libraryReferences';
import { computeBudget, flatBudgetLines } from '../../lib/budget/calc';
import { lockBudgetVersion } from '../../lib/budget/scheduleSync';
import { propagateCastPayStaleLinks } from '../../lib/payCastIdentity';

export type ApplyChange = (p: Project) => State;

export type BudgetLibraryKey = 'fringes' | 'groups' | 'globals' | 'units' | 'currencies' | 'markups' | 'fringeRanges';
export type BudgetLibraryPayload =
  | { key: 'fringes'; value: BudgetFringe[] }
  | { key: 'groups'; value: BudgetGroup[] }
  | { key: 'globals'; value: BudgetGlobal[] }
  | { key: 'units'; value: BudgetUnit[] }
  | { key: 'currencies'; value: BudgetCurrency[] }
  | { key: 'markups'; value: BudgetMarkup[] }
  | { key: 'fringeRanges'; value: BudgetFringeRange[] };

function stamp(budget: Budget): Budget {
  return { ...budget, updatedAt: Date.now() };
}

function withBudget(state: State, applyChange: ApplyChange, fn: (b: Budget) => Budget): State {
  const budget = state.present.budget;
  if (!budget) return state;
  return applyChange({ ...state.present, budget: stamp(fn(budget)) });
}

function activeVersion(budget: Budget): BudgetVersion | undefined {
  return budget.versions.find(v => v.id === budget.activeVersionId) || budget.versions[0];
}

/** A locked active version is frozen: content mutations are refused at the
 *  reducer as defense-in-depth (the UI/stores hide those surfaces too). Lock
 *  management (lock/unlock, switch, rename, duplicate, delete, restore) stays
 *  allowed so the version can still be managed. */
export function isActiveBudgetVersionLocked(state: State): boolean {
  const budget = state.present.budget;
  if (!budget) return false;
  return !!activeVersion(budget)?.locked;
}

function withActiveVersion(state: State, applyChange: ApplyChange, fn: (v: BudgetVersion) => BudgetVersion): State {
  if (isActiveBudgetVersionLocked(state)) return state;
  return withBudget(state, applyChange, b => {
    const active = activeVersion(b);
    if (!active) return b;
    return {
      ...b,
      versions: b.versions.map(v => (v.id === active.id ? { ...fn(v), updatedAt: Date.now() } : v)),
    };
  });
}

function updateActiveLines(state: State, applyChange: ApplyChange, fn: (lines: BudgetLine[]) => BudgetLine[]): State {
  return withActiveVersion(state, applyChange, v => ({ ...v, lines: fn(v.lines || []) }));
}

/** Canonical effective quantity for one line (roadmap 420). The single lookup
 *  used when an action omits its optional snapshot payload, so reducer replay,
 *  bridge and outgoing room actions agree with `computeBudget`. */
function canonicalLineQty(project: Project, versionId: string, lineId: string): number | undefined {
  const model = computeBudget(project, { versionId });
  if (!model) return undefined;
  return flatBudgetLines(model).find(item => item.line.id === lineId)?.qty;
}

/**
 * Resolve a budget snapshot action's optional payload ONCE for both the reducer
 * and outbound room transport (roadmap 420). Returns the action with explicit
 * canonical values, or null for unsupported no-ops (omitted PIN on manual /
 * formula / already-pinned / missing lines, or omitted UNLINK on a missing
 * line). Explicit entries (including `0`) and complete lock maps are untouched.
 * A stale room worker still runs the old reducer fallbacks, so new clients send
 * completed payloads instead.
 */
export function normalizeBudgetSnapshotAction(project: Project, action: Action): Action | null {
  switch (action.type) {
    case 'UNLINK_BUDGET_LINE': {
      const { lineId, keepQty } = action.payload;
      if (keepQty != null) return action;
      const version = project.budget ? activeVersion(project.budget) : undefined;
      const line = version?.lines?.find(l => l.id === lineId);
      if (!version || !line) return null;
      const qty = canonicalLineQty(project, version.id, lineId) ?? line.qtyOverride ?? line.qty;
      return { ...action, payload: { ...action.payload, keepQty: qty } };
    }
    case 'PIN_BUDGET_LINE': {
      const { lineId, qty } = action.payload;
      if (qty != null) return action;
      const version = project.budget ? activeVersion(project.budget) : undefined;
      const line = version?.lines?.find(l => l.id === lineId);
      if (!version || !line) return null;
      // The UI only offers Pin on linked non-formula lines; existing pins and
      // formula/manual lines are unsupported no-ops for an omitted snapshot.
      if (line.qtyOverride != null || !line.source || line.qtyFormula) return null;
      const nextQty = canonicalLineQty(project, version.id, lineId);
      if (nextQty == null) return null;
      return { ...action, payload: { ...action.payload, qty: nextQty } };
    }
    case 'LOCK_BUDGET_VERSION': {
      const { id, pinned } = action.payload;
      const version = project.budget?.versions.find(v => v.id === id);
      if (!version) return action;
      const explicit = pinned ?? {};
      let canonical: Record<string, number> | undefined;
      let next: Record<string, number> | null = null;
      for (const line of version.lines || []) {
        if (!line.source || line.qtyOverride != null) continue;
        const own = Object.prototype.hasOwnProperty.call(explicit, line.id) ? explicit[line.id] : undefined;
        if (own != null) {
          if (next) next[line.id] = own;
          continue;
        }
        if (!canonical) canonical = lockBudgetVersion(project, id).pinned;
        const fallback = canonical[line.id];
        if (fallback != null) {
          if (!next) next = { ...explicit };
          next[line.id] = fallback;
        }
      }
      return next ? { ...action, payload: { ...action.payload, pinned: next } } : action;
    }
    default:
      return action;
  }
}

// ---- chart of accounts -------------------------------------------------------

export function caseAddBudgetCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_BUDGET_CATEGORY') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  return withBudget(state, applyChange, b => {
    const category: BudgetCategory = {
      ...action.payload,
      number: action.payload.number || nextBudgetNumber(b.categories.map(c => c.number)),
      sort: action.payload.sort ?? b.categories.length,
    };
    return { ...b, categories: [...b.categories, category] };
  });
}

export function caseUpdateBudgetCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_BUDGET_CATEGORY') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const { id, updates } = action.payload;
  return withBudget(state, applyChange, b => ({
    ...b,
    categories: b.categories.map(c => (c.id === id ? { ...c, ...updates, id } : c)),
  }));
}

export function caseDeleteBudgetCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_BUDGET_CATEGORY') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const id = action.payload;
  return withBudget(state, applyChange, b => {
    const accountIds = new Set(b.accounts.filter(a => a.categoryId === id).map(a => a.id));
    return {
      ...b,
      categories: b.categories.filter(c => c.id !== id),
      accounts: b.accounts.filter(a => a.categoryId !== id),
      versions: b.versions.map(v => ({
        ...v,
        lines: v.lines.filter(l => !accountIds.has(l.accountId)),
      })),
    };
  });
}

export function caseAddBudgetAccount(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_BUDGET_ACCOUNT') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  return withBudget(state, applyChange, b => {
    const siblings = b.accounts.filter(a => a.categoryId === action.payload.categoryId);
    const account: BudgetAccount = {
      ...action.payload,
      number: action.payload.number || nextBudgetNumber(siblings.map(a => a.number)),
      sort: action.payload.sort ?? siblings.length,
    };
    return { ...b, accounts: [...b.accounts, account] };
  });
}

export function caseUpdateBudgetAccount(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_BUDGET_ACCOUNT') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const { id, updates } = action.payload;
  return withBudget(state, applyChange, b => ({
    ...b,
    accounts: b.accounts.map(a => (a.id === id ? { ...a, ...updates, id } : a)),
  }));
}

/** Deleting an account either reassigns its lines to another account or
 *  deletes them explicitly — lines are never left orphaned. */
export function caseDeleteBudgetAccount(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_BUDGET_ACCOUNT') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const { id, reassignToId } = action.payload;
  return withBudget(state, applyChange, b => {
    const target = reassignToId && reassignToId !== id && b.accounts.some(a => a.id === reassignToId)
      ? reassignToId
      : null;
    return {
      ...b,
      accounts: b.accounts.filter(a => a.id !== id),
      versions: b.versions.map(v => ({
        ...v,
        lines: target
          ? v.lines.map(l => (l.accountId === id ? { ...l, accountId: target } : l))
          : v.lines.filter(l => l.accountId !== id),
      })),
    };
  });
}

// ---- lines -------------------------------------------------------------------

export function caseAddBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_BUDGET_LINE') return state;
  return updateActiveLines(state, applyChange, lines => {
    const line: BudgetLine = {
      ...action.payload,
      sort: action.payload.sort ?? lines.filter(l => l.accountId === action.payload.accountId).length,
    };
    return [...lines, line];
  });
}

export function caseUpdateBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_BUDGET_LINE') return state;
  const { id, updates } = action.payload;
  return updateActiveLines(state, applyChange, lines =>
    lines.map(l => (l.id === id ? { ...l, ...updates, id } : l)));
}

export function caseDeleteBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_BUDGET_LINE') return state;
  return updateActiveLines(state, applyChange, lines => lines.filter(l => l.id !== action.payload));
}

/** Paste/fill/apply-fringe: every line edit lands as ONE undo entry. */
export function caseBulkUpdateBudgetLines(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'BULK_UPDATE_BUDGET_LINES') return state;
  const byId = new Map(action.payload.updates.map(u => [u.id, u.updates]));
  if (byId.size === 0) return state;
  return updateActiveLines(state, applyChange, lines =>
    lines.map(l => (byId.has(l.id) ? { ...l, ...byId.get(l.id)!, id: l.id } : l)));
}

export function caseLinkBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'LINK_BUDGET_LINE') return state;
  const { lineId, source } = action.payload;
  return updateActiveLines(state, applyChange, lines => lines.map(l =>
    l.id === lineId ? { ...l, source, qtyOverride: undefined, conversion: undefined, rateOverride: l.rateOverride } : l));
}

export function caseUnlinkBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UNLINK_BUDGET_LINE') return state;
  const normalized = normalizeBudgetSnapshotAction(state.present, action);
  if (!normalized || normalized.type !== 'UNLINK_BUDGET_LINE') return state;
  const { lineId, keepQty } = normalized.payload;
  return updateActiveLines(state, applyChange, lines => lines.map(l => {
    if (l.id !== lineId) return l;
    const qty = keepQty ?? l.qtyOverride ?? l.qty;
    return { ...l, source: undefined, qtyOverride: undefined, conversion: undefined, qty };
  }));
}

export function casePinBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'PIN_BUDGET_LINE') return state;
  const normalized = normalizeBudgetSnapshotAction(state.present, action);
  if (!normalized || normalized.type !== 'PIN_BUDGET_LINE') return state;
  const { lineId, qty } = normalized.payload;
  return updateActiveLines(state, applyChange, lines => lines.map(l =>
    l.id === lineId ? { ...l, qtyOverride: qty ?? l.qtyOverride ?? l.qty } : l));
}

export function caseUnpinBudgetLine(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UNPIN_BUDGET_LINE') return state;
  const lineId = action.payload;
  return updateActiveLines(state, applyChange, lines => lines.map(l =>
    l.id === lineId ? { ...l, qtyOverride: undefined } : l));
}

// ---- library & settings ------------------------------------------------------

export function caseSetBudgetLibrary(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_BUDGET_LIBRARY') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const payload = action.payload;
  // Roadmap 425 — defense-in-depth: a library removal that would leave any
  // reference dangling (inactive/locked version, shared fringe, fallback unit,
  // or a definition dependency) is refused. The UI cleans active references in
  // the same batch first; globals keep their documented #REF! semantics.
  if (payload.key !== 'fringeRanges') {
    const budget = state.present.budget;
    if (!budget) return state;
    const key = payload.key;
    const removed = removedBudgetLibraryIds(budget, key, payload.value);
    if (removed.some(id => !isBudgetLibraryRemovalSafe(budget, key, id))) return state;
  }
  if (payload.key === 'currencies') {
    const baseKey = (state.present.budget?.settings.currency || 'USD').toUpperCase();
    if (payload.value.length === 0) return state;
    const baseRow = payload.value.find(c => c.code.toUpperCase() === baseKey);
    // Base identity is always 1; deleting it or changing its rate is refused.
    if (!baseRow || baseRow.rateToBase !== 1) return state;
  }
  return withBudget(state, applyChange, b => {
    switch (payload.key) {
      case 'fringes': return { ...b, fringes: payload.value };
      case 'groups': return { ...b, groups: payload.value };
      case 'globals': return { ...b, globals: payload.value };
      case 'units': return { ...b, units: payload.value };
      case 'currencies': return { ...b, currencies: payload.value };
      case 'markups': return { ...b, markups: payload.value };
      case 'fringeRanges': return { ...b, fringeRanges: payload.value };
      default: return b;
    }
  });
}

/** Exact-token project-global rename cascade (project globals + referencing
 *  line formulas in all versions) as ONE undo entry. Uses the pure rename
 *  planner; blocked when locked/invalid/duplicate or touching a locked version. */
export function caseRenameBudgetGlobal(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_BUDGET_GLOBAL') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const budget = state.present.budget;
  if (!budget) return state;
  const { id, symbol } = action.payload;
  const plan = planBudgetGlobalRename(budget, id, symbol);
  if (!plan.ok) return state;
  if (plan.changedGlobalCount === 0 && plan.changedLineCount === 0) return state;
  return withBudget(state, applyChange, b => {
    const updateById = new Map(plan.versionUpdates.map(update => [update.versionId, update]));
    const applyVersion = (version: BudgetVersion): BudgetVersion => {
      const update = updateById.get(version.id);
      if (!update || update.updates.length === 0) return version;
      const byLine = new Map(update.updates.map(item => [item.id, item.updates]));
      return {
        ...version,
        updatedAt: Date.now(),
        lines: version.lines.map(line => (
          byLine.has(line.id) ? { ...line, ...byLine.get(line.id)!, id: line.id } : line
        )),
      };
    };
    return {
      ...b,
      globals: plan.globals,
      versions: b.versions.map(applyVersion),
      versionTrash: (b.versionTrash || []).map(item => {
        const update = updateById.get(item.version.id);
        if (!update || update.updates.length === 0) return item;
        return { ...item, version: applyVersion(item.version) };
      }),
    };
  });
}

export function caseUpdateBudgetSettings(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_BUDGET_SETTINGS') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const updates: Partial<BudgetSettings> = action.payload;
  return withBudget(state, applyChange, b => {
    const current = b.settings.currency || 'USD';
    const nextCurrency = updates.currency ?? current;
    if (nextCurrency.toUpperCase() === current.toUpperCase()) {
      return { ...b, settings: { ...b.settings, ...updates } };
    }
    // Never relabel old-base rates under a new base: rebase known FX or clear
    // them when no reliable cross exists. Line amounts are untouched (RM-423).
    // Reducer behavior change on an EXISTING action: app + room worker must
    // release together (a stale worker won't rebase; docs/STORE-AND-SYNC.md).
    const lines = (b.versions || []).flatMap(v => v.lines || []);
    const plan = planBaseCurrencySwitch(b.currencies || [], lines, current, nextCurrency);
    return {
      ...b,
      currencies: plan.currencies,
      settings: {
        ...b.settings,
        ...updates,
        currency: plan.to,
        currencySymbol: plan.toSymbol,
        ratesSyncedAt: undefined,
      },
    };
  });
}

export function caseApplyBudgetTemplate(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'APPLY_BUDGET_TEMPLATE') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  // A template generates ids — the ACTOR builds it once and ships the whole
  // budget. Rebuilding it from `key` on every room client would give each
  // peer different category/account/line ids (edits then target nothing).
  // The fallback still applies the project-timezone currency default (item 354).
  const template = action.payload.budget
    ?? templateBudget(action.payload.key, defaultBudgetSettingsForProject(state.present));
  return applyChange({ ...state.present, budget: template });
}

export function caseImportBudget(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'IMPORT_BUDGET') return state;
  if (isActiveBudgetVersionLocked(state)) return state;
  const budget = action.payload.budget;
  if (!budget || !Array.isArray(budget.versions) || budget.versions.length === 0) return state;
  return applyChange({ ...state.present, budget });
}

// ---- versions ----------------------------------------------------------------

export function caseNewBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'NEW_BUDGET_VERSION') return state;
  const { name, cloneFromId, id } = action.payload;
  const budget = state.present.budget;
  if (!budget) return state;
  const sourceVersionId = cloneFromId ?? budget.activeVersionId;
  const { version, budgetPatch } = cloneBudgetVersion(budget, name, cloneFromId ?? budget.activeVersionId, id);
  // A duplicated version keeps line ids and cast sources: carry stale-link
  // markers to the new version id so a retired ID cannot price in the copy.
  const markers = propagateCastPayStaleLinks(
    sourceVersionId,
    version.id,
    version.lines,
    state.present.castPayStaleLinks,
  );
  return applyChange({
    ...state.present,
    budget: stamp({ ...budget, ...budgetPatch }),
    ...(markers ? { castPayStaleLinks: markers } : {}),
  });
}

export function caseRenameBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_BUDGET_VERSION') return state;
  const { id, name } = action.payload;
  const trimmed = name.trim() || 'Budget';
  return withBudget(state, applyChange, b => ({
    ...b,
    versions: b.versions.map(v => (v.id === id ? { ...v, name: trimmed, updatedAt: Date.now() } : v)),
  }));
}

export function caseDeleteBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_BUDGET_VERSION') return state;
  const id = action.payload;
  return withBudget(state, applyChange, b => {
    if (b.versions.length <= 1) return b;
    const version = b.versions.find(v => v.id === id);
    if (!version) return b;
    const trashItem: BudgetVersionTrashItem = { version, deletedAt: Date.now() };
    const versions = b.versions.filter(v => v.id !== id);
    return {
      ...b,
      versions,
      activeVersionId: b.activeVersionId === id ? versions[0].id : b.activeVersionId,
      versionTrash: pruneBudgetVersionTrash([...(b.versionTrash || []), trashItem]),
    };
  });
}

export function caseRestoreBudgetVersionFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_BUDGET_VERSION_FROM_TRASH') return state;
  const id = action.payload;
  return withBudget(state, applyChange, b => {
    const item = (b.versionTrash || []).find(t => t.version.id === id);
    if (!item) return b;
    const exists = b.versions.some(v => v.id === id);
    return {
      ...b,
      versions: exists ? b.versions : [...b.versions, item.version],
      activeVersionId: exists ? b.activeVersionId : item.version.id,
      versionTrash: (b.versionTrash || []).filter(t => t.version.id !== id),
    };
  });
}

export function caseSetActiveBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_ACTIVE_BUDGET_VERSION') return state;
  const id = action.payload;
  return withBudget(state, applyChange, b => (
    b.versions.some(v => v.id === id) ? { ...b, activeVersionId: id } : b
  ));
}

/** Lock pins every live-linked quantity the UI computed from the schedule.
 *  Missing entries (and an omitted `pinned` map) fall back to the same pure
 *  canonical resolver the UI uses, so bridge/replay locks freeze the total too. */
export function caseLockBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'LOCK_BUDGET_VERSION') return state;
  const normalized = normalizeBudgetSnapshotAction(state.present, action);
  if (!normalized || normalized.type !== 'LOCK_BUDGET_VERSION') return state;
  const { id, pinned } = normalized.payload;
  // Never freeze a fabricated 0 from a broken conversion/source: the version
  // can only lock once every live-linked quantity resolves (a real 0 still pins 0).
  if (lockBudgetVersion(state.present, id).unresolved.length > 0) return state;
  return withBudget(state, applyChange, b => ({
    ...b,
    versions: b.versions.map(v => {
      if (v.id !== id) return v;
      const lines = pinned
        ? v.lines.map(l => (
          l.source && l.qtyOverride == null && pinned[l.id] != null
            ? { ...l, qtyOverride: pinned[l.id] }
            : l
        ))
        : v.lines;
      return { ...v, lines, locked: true, lockedAt: Date.now(), updatedAt: Date.now() };
    }),
  }));
}

/** Unlocking re-enables editing but never silently unpins quantities. */
export function caseUnlockBudgetVersion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UNLOCK_BUDGET_VERSION') return state;
  const id = action.payload;
  return withBudget(state, applyChange, b => ({
    ...b,
    versions: b.versions.map(v => (v.id === id ? { ...v, locked: false, lockedAt: undefined, updatedAt: Date.now() } : v)),
  }));
}

/** Package D (RM-426): toggle a group's inclusion for ONE budget version.
 *  Built-in groups excl/exclude their section rollup; custom groups exclude
 *  their tagged lines (any exclusion wins). Locked versions refuse. */
export function caseSetBudgetVersionExclusion(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_BUDGET_VERSION_EXCLUSION') return state;
  const budget = state.present.budget;
  if (!budget) return state;
  const active = activeVersion(budget);
  const versionId = action.payload.versionId ?? active?.id;
  if (!versionId) return state;
  const version = budget.versions.find(v => v.id === versionId);
  if (!version || version.locked) return state;
  const group = (budget.groups || []).find(g => g.id === action.payload.groupId);
  if (!group) return state;
  const rollup = budgetGroupRollup(group.id);
  return withBudget(state, applyChange, b => ({
    ...b,
    versions: b.versions.map(v => {
      if (v.id !== versionId) return v;
      if (rollup) {
        const set = new Set(v.excludedSections || []);
        if (action.payload.excluded) set.add(rollup);
        else set.delete(rollup);
        return { ...v, excludedSections: [...set], updatedAt: Date.now() };
      }
      const set = new Set(v.excludedGroups || []);
      if (action.payload.excluded) set.add(group.id);
      else set.delete(group.id);
      return { ...v, excludedGroups: [...set], updatedAt: Date.now() };
    }),
  }));
}
