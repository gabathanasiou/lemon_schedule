import type React from 'react';
import type { CrewRole, Project } from '../types';

// ---- Generic commit-on-blur database manager: pure config + diff engine -----
//
// One manager engine shared by every database (crew, locations). The classic
// editable table and the unified Classic/Glide workspace live in
// `components/managers/` (roadmaps 330 + 405); this module owns the
// database-specific config contract and the name-keyed buffered diff
// (commit-on-blur + merge confirmation + deletes).

export interface ManagerRow extends Record<string, string> {
  key: string;
  id: string;
}

export interface ManagerFieldDef {
  key: string;
  label: string;
  width?: string;
  /** Plain text inputs: force typed values UPPERCASE live (e.g. crew names). */
  uppercase?: boolean;
  /** Omit for a plain text input; supply for richer editors (e.g. the address LocationPickerModal). */
  render?: (row: ManagerRow, update: (field: string, val: string) => void, readOnly: boolean, ctx: { project: Project }) => React.ReactNode;
}

export interface ManagerSavePlan {
  updates: { id: string; updates: Record<string, string> }[];
  adds: ManagerRow[];
  removes: string[];
  merges: { sourceNames: string[]; targetName: string }[];
  /** Buffered row keys absorbed by merges (new rows with no store id). */
  dropKeys: string[];
}

export interface ManagerSortMode {
  key: string;
  label: string;
  comparator: (a: ManagerRow, b: ManagerRow) => number;
}

export interface ManagerShellConfig {
  title: string;
  nounSingular: string;
  nounPlural: string;
  addNoun: string;
  categorySingular: string;
  categoryPlural: string;
  sidebarTitle: string;
  addScopeLabel: string;
  renameScopeLabel: string;
  mergeTitle: string;
  mergeIntro: string;
  mergeSummary: string;
  /** First field is the merge identity (name). */
  fields: ManagerFieldDef[];
  mergeableFields: string[];
  /** Same-name rows merge on save (crew). Set false when identical names are
   *  legitimately distinct records (locations) — no merge dialog, no absorb. */
  canMerge?: boolean;
  categories(project: Project): CrewRole[];
  /** Optional section header per category (e.g. crew departments). */
  categoryGroup?(category: CrewRole): string | undefined;
  /** Optional section (department) picker for the add-category modal. */
  categoryGroupOptions?: string[];
  addCategory(dispatch: (action: any) => void, label: string, categories: CrewRole[], group?: string): string | null;
  renameCategory(dispatch: (action: any) => void, key: string, label: string): void;
  deleteCategoryConfirm(category: CrewRole, itemCount: number): { title: string; message: string; suppressKey: string };
  deleteCategory(dispatch: (action: any) => void, key: string): void;
  loadRows(project: Project, categoryKey: string): ManagerRow[];
  makeBlankRow(): ManagerRow;
  commitPlan(dispatch: (action: any) => void, plan: ManagerSavePlan, categoryKey: string, project: Project): void;
  sortModes: ManagerSortMode[];
  /** Optional extra header/toolbar actions (roadmap 11: Crew Manager → Links). */
  renderHeaderActions?: (ctx: { dispatch: (action: any) => void; readOnly: boolean; project: Project }) => React.ReactNode;
}

/** Name-keyed buffered diff (mirrors the crew manager's merge semantics):
 *  rows ending on the same name merge into one record; mergeable fields prefer
 *  non-empty values; blanked/removed rows delete to the database trash.
 *  `canMerge` (default true) switches the merge machinery off entirely — e.g.
 *  locations: same-named rows are distinct records and always save as-is. */
export function computeManagerDiff(snap: ManagerRow[], current: ManagerRow[], identityField: string, mergeableFields: string[], canMerge = true, editedKey?: string): ManagerSavePlan {
  const snapByKey = new Map<string, ManagerRow>(snap.map(r => [r.key, r]));
  const snapByIdentity = canMerge
    ? new Map<string, ManagerRow>(snap.map(r => [r[identityField].trim().toLowerCase(), r]))
    : null;

  const updates: ManagerSavePlan['updates'] = [];
  const adds: ManagerRow[] = [];
  const removes: string[] = [];
  const merges: ManagerSavePlan['merges'] = [];
  const dropKeys: string[] = [];
  const handled = new Set<string>();

  if (canMerge) {
    const groups = new Map<string, ManagerRow[]>();
    for (const r of current) {
      const name = r[identityField].trim().toLowerCase();
      if (!name) continue;
      const g = groups.get(name);
      if (g) g.push(r);
      else groups.set(name, [r]);
    }

    for (const [name, group] of groups) {
      if (group.length <= 1) continue;
      // Only the collision THIS edit caused (or joined) asks to merge —
      // pre-existing same-name rows must not hijack an unrelated edit.
      if (editedKey !== undefined && !group.some(r => r.key === editedKey)) continue;
      const target = group.find(r => snapByKey.get(r.key)?.name.trim().toLowerCase() === name)
        || group.find(r => snapByKey.has(r.key))
        || group[0];
      const merged: Record<string, string> = {};
      for (const f of mergeableFields) merged[f] = target[f] || '';
      const sourceNames: string[] = [];
      for (const r of group) {
        if (r.key === target.key) continue;
        const s = snapByKey.get(r.key);
        if (s) {
          removes.push(s.id);
          sourceNames.push(s[identityField]);
        } else {
          sourceNames.push(r[identityField]);
          dropKeys.push(r.key);
        }
        for (const f of mergeableFields) if (!merged[f] && r[f]) merged[f] = r[f];
        handled.add(r.key);
      }
      handled.add(target.key);
      const tSnap = snapByKey.get(target.key);
      if (tSnap) {
        const u: Record<string, string> = {};
        if (tSnap[identityField] !== target[identityField].trim()) u[identityField] = target[identityField].trim();
        for (const f of mergeableFields) if ((tSnap[f] || '') !== (merged[f] || '')) u[f] = merged[f] || '';
        if (Object.keys(u).length > 0) updates.push({ id: tSnap.id, updates: u });
      } else {
        adds.push({ ...target, [identityField]: target[identityField].trim(), ...merged });
      }
      merges.push({ sourceNames, targetName: target[identityField].trim() });
    }
  }

  for (const r of current) {
    if (handled.has(r.key)) continue;
    const s = snapByKey.get(r.key);
    const name = r[identityField].trim().toLowerCase();
    if (s) {
      if (!name) {
        removes.push(s.id);
        continue;
      }
      const u: Record<string, string> = {};
      if (s[identityField] !== r[identityField].trim()) u[identityField] = r[identityField].trim();
      for (const f of mergeableFields) if ((s[f] || '') !== (r[f] || '')) u[f] = r[f] || '';
      if (Object.keys(u).length > 0) updates.push({ id: s.id, updates: u });
    } else if (name) {
      if (!canMerge || !snapByIdentity) {
        adds.push({ ...r, [identityField]: r[identityField].trim() });
        continue;
      }
      const match = snapByIdentity.get(name);
      if (match) {
        // New row duplicates an existing record's name → absorb its details.
        const u: Record<string, string> = {};
        for (const f of mergeableFields) if (!(match[f] || '') && r[f]) u[f] = r[f];
        if (Object.keys(u).length > 0) updates.push({ id: match.id, updates: u });
        merges.push({ sourceNames: [r[identityField].trim()], targetName: match[identityField] });
        dropKeys.push(r.key);
      } else {
        adds.push({ ...r, [identityField]: r[identityField].trim() });
      }
    }
  }

  for (const s of snap) {
    if (!current.some(r => r.key === s.key)) removes.push(s.id);
  }

  return { updates, adds, removes, merges, dropKeys };
}
