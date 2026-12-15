import type { Project } from '../types';
import { getFieldItems } from './categories';
import { CAST_DETAIL_FIELDS, castDetailsOf } from './castDetails';
import { canonicalBoardId } from './boardIds';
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

/** Sanitize one editable Element Manager Glide column value (Board ID digits,
 *  cast/set names uppercased, single-line details). Null when not editable. */
export function sanitizeElementGlideColumnValue(
  colKey: string,
  rawValue: string,
  opts: { isCast: boolean; isSet: boolean },
): { field: string; value: string } | null {
  if (colKey === 'boardId') {
    return { field: opts.isCast ? 'id' : 'boardId', value: rawValue.replace(/[^0-9]/g, '') };
  }
  if (colKey === 'name') {
    return {
      field: 'name',
      value: opts.isCast || opts.isSet ? rawValue.toUpperCase() : rawValue.replace(/\n/g, ' '),
    };
  }
  if (CAST_DETAIL_FIELDS.some(f => f.key === colKey)) {
    return { field: colKey, value: rawValue.replace(/\n/g, ' ') };
  }
  return null;
}

export interface ElementGlidePasteEdit {
  rowKey: string;
  colKey: string;
  value: string;
}

export interface ElementGlidePasteResolution {
  /** True when at least one Board ID conflict rejected the whole paste. */
  rejected: boolean;
  /** Existing-row cell writes (already sanitized), applied in order. */
  edits: { rowKey: string; field: string; value: string }[];
  /** New local rows that carry content (Board ID or name). */
  newRows: ElementManagerRow[];
  /** Existing row keys to flash red (edited row first, then existing owners). */
  rejectedRowKeys: string[];
}

/**
 * Validate + resolve one Element Manager Glide paste atomically.
 *
 * Board IDs are unique per category (roadmap 257): the final state of the
 * paste (all existing edits + new rows together) is checked against itself
 * and live/store owners. A conflict rejects the WHOLE paste (no partial write
 * → every edited cell reverts) and reports the rows to flash. New-row content
 * checks the category's Board ID field too (`boardId` for non-cast rows, `id`
 * for cast), so a Board-ID-only pasted row is never silently dropped.
 */
export function resolveElementGlidePaste(opts: {
  isCast: boolean;
  isSet: boolean;
  liveRows: readonly ElementManagerRow[];
  edits: readonly ElementGlidePasteEdit[];
  newRows: readonly Record<string, string>[];
  /** Board IDs owned by store elements that are not in `liveRows` (safety
   *  against a not-yet-reloaded store snapshot). */
  extraBoardIds?: readonly string[];
  newRowKey: (index: number) => string;
}): ElementGlidePasteResolution {
  const { isCast, isSet, liveRows, edits, newRows, extraBoardIds = [], newRowKey } = opts;
  const boardIdOfRow = (r: ElementManagerRow) => (isCast ? r.id : r.boardId);
  const working = new Map<string, ElementManagerRow>();
  for (const r of liveRows) working.set(r.key, { ...r });
  const originalCanon = new Map<string, string>();
  for (const r of liveRows) originalCanon.set(r.key, canonicalBoardId(boardIdOfRow(r)));

  const resolvedEdits: { rowKey: string; field: string; value: string }[] = [];
  const boardChanged = new Set<string>();
  for (const edit of edits) {
    const row = working.get(edit.rowKey);
    if (!row) continue;
    const sanitized = sanitizeElementGlideColumnValue(edit.colKey, edit.value, { isCast, isSet });
    if (!sanitized) continue;
    (row as unknown as Record<string, string>)[sanitized.field] = sanitized.value;
    resolvedEdits.push({ rowKey: edit.rowKey, ...sanitized });
    if (edit.colKey === 'boardId') boardChanged.add(edit.rowKey);
  }

  const madeRows: ElementManagerRow[] = [];
  for (let idx = 0; idx < newRows.length; idx++) {
    const raw = newRows[idx] ?? {};
    const row: ElementManagerRow = {
      key: newRowKey(idx), id: '', name: '', boardId: '', occ: 0, ...castDetailsOf(null),
    };
    for (const [colKey, rawVal] of Object.entries(raw)) {
      const sanitized = sanitizeElementGlideColumnValue(colKey, String(rawVal ?? ''), { isCast, isSet });
      if (!sanitized) continue;
      (row as unknown as Record<string, string>)[sanitized.field] = sanitized.value;
    }
    // A Board-ID-only non-cast row (or id-only cast row) still carries content.
    if (row.name.trim() || boardIdOfRow(row).trim()) madeRows.push(row);
  }

  // Final Board ID ownership counts (existing rows + pasted new rows + owners
  // not currently in the live buffer).
  const counts = new Map<string, number>();
  const addCount = (canon: string) => {
    if (!canon) return;
    counts.set(canon, (counts.get(canon) || 0) + 1);
  };
  for (const row of working.values()) addCount(canonicalBoardId(boardIdOfRow(row)));
  for (const row of madeRows) addCount(canonicalBoardId(boardIdOfRow(row)));
  for (const id of extraBoardIds) addCount(canonicalBoardId(id));

  const candidates: { key: string; canon: string }[] = [];
  for (const key of boardChanged) {
    const row = working.get(key);
    if (!row) continue;
    const canon = canonicalBoardId(boardIdOfRow(row));
    if (canon && canon !== originalCanon.get(key)) candidates.push({ key, canon });
  }
  for (const row of madeRows) {
    const canon = canonicalBoardId(boardIdOfRow(row));
    if (canon) candidates.push({ key: row.key, canon });
  }
  const conflictCanons = new Set<string>();
  for (const candidate of candidates) {
    if ((counts.get(candidate.canon) || 0) > 1) conflictCanons.add(candidate.canon);
  }
  if (conflictCanons.size > 0) {
    const rejected: string[] = [];
    const addRejected = (key: string) => { if (!rejected.includes(key)) rejected.push(key); };
    // Edited existing rows first (the cell the user pasted into).
    for (const c of candidates) if (working.has(c.key) && conflictCanons.has(c.canon)) addRejected(c.key);
    // Then the existing owners of any conflicting number (useful flash target
    // when a pasted NEW row collides with an existing element).
    for (const row of working.values()) {
      const canon = canonicalBoardId(boardIdOfRow(row));
      if (canon && conflictCanons.has(canon)) addRejected(row.key);
    }
    return { rejected: true, edits: [], newRows: [], rejectedRowKeys: rejected };
  }

  return { rejected: false, edits: resolvedEdits, newRows: madeRows, rejectedRowKeys: [] };
}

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
