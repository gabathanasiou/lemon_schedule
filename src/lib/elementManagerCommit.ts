import type { Project } from '../types';
import { getFieldItems } from './categories';
import { CAST_DETAIL_FIELDS, castDetailsOf } from './castDetails';
import type { CommitResult } from './rowBuffer';
import type { ElementManagerRow } from './elementManagerData';

/**
 * Element Manager commit mechanics (roadmap 250/257, extracted for 330).
 *
 * Both manager views feed the SAME `useRowBuffer`, which calls these pure-ish
 * diff/commit helpers on a finished field edit. They own merge detection,
 * Board-ID edits, cast Detail patches and the Auto-ID contract — never fork
 * them per view.
 */

export interface MergeInfo {
  sourceNames: string[];
  targetName: string;
  sceneNumbers: string[];
}

export interface CategoryDiff {
  renames: { oldName: string; newName: string }[];
  removes: { id: string; name: string; toTrash: boolean }[];
  adds: { key: string; id: string; name: string; boardId: string }[];
  /** Board ID edits on surviving rows (kept separate from name merges). */
  boardIds: { id: string; name: string; boardId: string }[];
  merges: MergeInfo[];
}

type Dispatch = (action: any) => void;

function collectSceneNumbers(project: Pick<Project, 'scenes' | 'customCategories'>, name: string, cat: string, out: Set<string>) {
  const lower = name.trim().toLowerCase();
  project.scenes.forEach((s, i) => {
    const val = (s as any)[cat];
    if (!val) return;
    if (getFieldItems(cat, val, project.customCategories).some(x => x.toLowerCase() === lower)) {
      out.add(s.sceneNumber || String(i + 1));
    }
  });
}

/**
 * Diffs the edited rows against STORE TRUTH for one category and produces an
 * atomic edit set. Merge semantics (non-cast, name-keyed):
 * - rows that end up with the same name collapse into one element
 * - renamed names are remapped in every scene at once (swaps stay correct)
 * - removed rows whose name still exists elsewhere are absorbed (no trash)
 * - truly removed rows are deleted and pushed to trash
 */
export function computeCategoryDiff(
  project: Pick<Project, 'scenes' | 'customCategories'>,
  cat: string,
  snap: ElementManagerRow[],
  current: ElementManagerRow[],
): CategoryDiff {
  const snapByKey = new Map<string, ElementManagerRow>(snap.map(r => [r.key, r]));
  const snapByName = new Map<string, ElementManagerRow>(snap.map(r => [r.name.trim().toLowerCase(), r]));

  const renames: { oldName: string; newName: string }[] = [];
  const removes: { id: string; name: string; toTrash: boolean }[] = [];
  const adds: { key: string; id: string; name: string; boardId: string }[] = [];
  const merges: MergeInfo[] = [];

  const groups = new Map<string, ElementManagerRow[]>();
  for (const r of current) {
    const name = (r.name || r.id).trim().toLowerCase();
    if (!name) continue;
    const g = groups.get(name);
    if (g) g.push(r);
    else groups.set(name, [r]);
  }

  const handled = new Set<string>();

  for (const [name, group] of groups) {
    if (group.length <= 1) continue;
    // Only a collision THIS commit caused (or joined) asks to merge: a name
    // must have changed, or a new row must have joined the name. A plain
    // Board-ID edit or Auto-ID never hijacks a pre-existing case-variant
    // pair (car / CAR) into a merge dialog (roadmap 250/257).
    const nameChanged = group.some(r => {
      const s = snapByKey.get(r.key);
      if (!s) return true;
      // Exact comparison: a case-only rename (FISHING BOAT → fishing boat)
      // still needs the merge confirmation.
      return s.name.trim() !== (r.name || r.id).trim();
    });
    if (!nameChanged) continue;
    const target = group.find(r => snapByKey.get(r.key)?.name.trim().toLowerCase() === name)
      || group.find(r => snapByKey.has(r.key))
      || group[0];
    const targetSnap = snapByKey.get(target.key);
    const sourceNames: string[] = [];
    const sceneNums = new Set<string>();
    for (const r of group) {
      if (r.key === target.key) continue;
      const s = snapByKey.get(r.key);
      if (s) {
        removes.push({ id: s.id, name: s.name, toTrash: false });
        if (s.name.trim().toLowerCase() !== name) {
          renames.push({ oldName: s.name, newName: target.name.trim() });
          collectSceneNumbers(project, s.name, cat, sceneNums);
        }
        sourceNames.push(s.name);
      }
      handled.add(r.key);
    }
    if (targetSnap && targetSnap.name.trim().toLowerCase() !== name) {
      renames.push({ oldName: targetSnap.name, newName: target.name.trim() });
      sourceNames.push(targetSnap.name);
      collectSceneNumbers(project, targetSnap.name, cat, sceneNums);
    }
    handled.add(target.key);
    if (sourceNames.length > 0) {
      merges.push({ sourceNames, targetName: target.name.trim(), sceneNumbers: [...sceneNums] });
    }
  }

  const claimed = new Set<string>();
  const boardIds: { id: string; name: string; boardId: string }[] = [];
  for (const r of current) {
    if (handled.has(r.key)) continue;
    const s = snapByKey.get(r.key);
    const name = (r.name || r.id).trim().toLowerCase();
    if (s) {
      if (!name) {
        removes.push({ id: s.id, name: s.name, toTrash: true });
        continue;
      }
      // Board IDs are labels independent of the name merge below; keep the
      // edit on the stable element id. `name` rides along so the update can
      // materialize a scene-derived (never-stored) element.
      if ((r.boardId || '') !== (s.boardId || '')) {
        boardIds.push({ id: s.id, name: r.name || s.name, boardId: r.boardId });
      }
      if (s.name.trim().toLowerCase() !== name) {
        renames.push({ oldName: s.name, newName: r.name.trim() });
        if (snapByName.has(name)) {
          const sceneNums = new Set<string>();
          collectSceneNumbers(project, s.name, cat, sceneNums);
          merges.push({ sourceNames: [s.name], targetName: r.name.trim(), sceneNumbers: [...sceneNums] });
        }
      }
    } else {
      const match = snapByName.get(name);
      if (match) claimed.add(match.key);
      else if (r.name.trim()) adds.push({ key: r.key, id: r.name.trim(), name: r.name.trim(), boardId: r.boardId });
    }
  }

  const renameOld = new Set(renames.map(rn => rn.oldName.trim().toLowerCase()));
  const renameNew = new Set(renames.map(rn => rn.newName.trim().toLowerCase()));
  const curNames = new Set(current.map(r => (r.name || r.id).trim().toLowerCase()).filter(Boolean));
  for (const s of snap) {
    if (current.some(r => r.key === s.key)) continue;
    const lower = s.name.trim().toLowerCase();
    if (claimed.has(s.key)) continue;
    if (renameOld.has(lower) || renameNew.has(lower)) continue;
    if (curNames.has(lower)) {
      removes.push({ id: s.id, name: s.name, toTrash: false });
      continue;
    }
    removes.push({ id: s.id, name: s.name, toTrash: true });
  }

  return { renames, removes, adds, boardIds, merges };
}

/** Dispatch one finished edit set (renames/removes/adds + Board ID edits) as ONE batch. */
export function applyCategoryDiff(dispatch: Dispatch, cat: string, d: CategoryDiff): CommitResult {
  const hasMerge = d.renames.length > 0 || d.removes.length > 0 || d.adds.length > 0;
  if (!hasMerge && d.boardIds.length === 0) return { status: 'none' };
  dispatch({ type: 'BATCH_START' });
  // Board-ID edits go FIRST by stable element id: a merge below can remove a
  // source row, and that row's number must die with it.
  for (const u of d.boardIds) {
    dispatch({ type: 'UPDATE_ELEMENT', payload: { category: cat, id: u.id, updates: { name: u.name, boardId: u.boardId } } });
  }
  if (hasMerge) {
    dispatch({
      type: 'MERGE_ELEMENTS',
      payload: { category: cat, renames: d.renames, removes: d.removes, adds: d.adds.map(a => ({ id: a.id, name: a.name, boardId: a.boardId })) },
    });
  }
  dispatch({ type: 'BATCH_COMMIT' });
  return { status: 'committed' };
}

/**
 * Cast members are ID-keyed (scenes store numeric ids) — committed with plain
 * ADD/UPDATE/DELETE dispatches, no name-based merging. A new row left without
 * a Board ID is assigned the next free one (the Auto-ID contract): cast
 * members are keyed by id, so several blank-id members would collide and the
 * second ADD would overwrite the first (roadmap 250). A new row whose name
 * matches a stored member recovers that member's Board ID instead.
 */
export function commitCastRows(dispatch: Dispatch, snap: ElementManagerRow[], current: ElementManagerRow[]): CommitResult {
  const snapMap = new Map<string, ElementManagerRow>(snap.map(r => [r.key, r]));
  const rowMap = new Map<string, ElementManagerRow>(current.map(r => [r.key, r]));
  /** Cast details as a payload patch — all keys, blanks included, so clearing
   *  a field persists (the reducer merges). */
  const castPayload = (row: ElementManagerRow) => ({ id: row.id, name: row.name, ...castDetailsOf(row) });
  const detailPatch = (row: ElementManagerRow) => {
    const out: Record<string, string> = {};
    for (const f of CAST_DETAIL_FIELDS) {
      const v = (row[f.key] || '').trim();
      if (v) out[f.key] = v;
    }
    return out;
  };
  const detailsChanged = (a: ElementManagerRow, b: ElementManagerRow) =>
    CAST_DETAIL_FIELDS.some(f => (a[f.key] || '') !== (b[f.key] || ''));
  const hasDetails = (row: ElementManagerRow) => CAST_DETAIL_FIELDS.some(f => !!(row[f.key] || '').trim());
  // Next free numeric Board ID across the store AND the rows being committed.
  const usedIds = new Set<string>();
  for (const s of snap) usedIds.add(String(s.id));
  for (const r of current) if (r.id.trim()) usedIds.add(r.id.trim());
  let maxNumeric = 0;
  for (const id of usedIds) {
    const n = parseInt(id, 10);
    if (!isNaN(n)) maxNumeric = Math.max(maxNumeric, n);
  }
  let nextId = maxNumeric + 1;
  const allocateId = () => {
    while (usedIds.has(String(nextId))) nextId++;
    const id = String(nextId);
    usedIds.add(id);
    return id;
  };
  let dispatched = false;
  // One finished edit = one undo entry: every cast change lands in ONE batch.
  const run = (fn: () => void) => {
    if (!dispatched) { dispatched = true; dispatch({ type: 'BATCH_START' }); }
    fn();
  };
  for (const row of current) {
    const orig = snapMap.get(row.key);
    if (!orig) {
      const match = snap.find(s => s.name.toLowerCase() === row.name.toLowerCase());
      if (match) {
        run(() => dispatch({ type: 'UPDATE_ELEMENT', payload: { category: 'cast', id: match.id, updates: { id: row.id, name: row.name } } }));
        if (hasDetails(row)) {
          const resolvedId = row.id.trim() || match.id;
          run(() => dispatch({ type: 'UPDATE_CAST_MEMBER', payload: castPayload({ ...row, id: resolvedId }) }));
        }
        snapMap.delete(match.key);
      } else if (row.name.trim() || row.id.trim()) {
        const id = row.id.trim() || allocateId();
        run(() => dispatch({ type: 'ADD_ELEMENT', payload: { category: 'cast', element: { id, name: row.name, ...detailPatch(row) } } }));
      }
    } else {
      if (orig.id !== row.id || orig.name !== row.name) {
        run(() => dispatch({ type: 'UPDATE_ELEMENT', payload: { category: 'cast', id: orig.id, updates: { id: row.id, name: row.name } } }));
      }
      if (detailsChanged(orig, row)) {
        run(() => dispatch({ type: 'UPDATE_CAST_MEMBER', payload: castPayload(row) }));
      }
    }
  }
  for (const orig of snap) {
    if (!rowMap.has(orig.key)) {
      run(() => dispatch({ type: 'DELETE_ELEMENT', payload: { category: 'cast', id: orig.id } }));
    }
  }
  if (dispatched) {
    dispatch({ type: 'BATCH_COMMIT' });
    return { status: 'committed' };
  }
  return { status: 'none' };
}
