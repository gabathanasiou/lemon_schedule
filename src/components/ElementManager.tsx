import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useProject } from '../store';
import { clearVioletSelection, setVioletSelection } from '../lib/violet/selection';
import { useDialog } from './Dialog';
import { ELEMENT_CATEGORIES, getLabel } from '../lib/categories';
import { loadCategoryElements, elementKey, boardIdOf, isDuplicateBoardId, nextBoardId } from '../lib/elements';
import { canonicalBoardId } from '../lib/boardIds';
import { CAST_DETAIL_FIELDS, castDetailsOf } from '../lib/castDetails';
import { computeElementDayStats } from '../lib/elementDayStats';
import { buildElementRows, buildElementSearchRecords, compareElementRows, createOccurrenceCounter, defaultElementSortMode, sceneCategorySignature, sortElementRows, type ElementManagerRow, type ElementSortMode } from '../lib/elementManagerData';
import { getDayTypes } from '../lib/dayTypes';
import { useRowBuffer } from '../lib/rowBuffer';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import { searchMenuContent, ThemeScope } from '@gabriel/ui-kit';
import type { ManagerSearchHit, ManagerSearchRecord } from '../lib/managerSearch';
import { useFollowView } from '../lib/supabase/useFollowView';
import { MergeRowsModal } from './elements/MergeRowsModal';
import { LinkManagerModal } from './elements/LinkManagerModal';
import { ElementViewModal } from './elements/ElementViewModal';
import ElementManagerGlideView from './elements/ElementManagerGlideView';
import ElementManagerHeader from './elements/ElementManagerHeader';
import ElementManagerSidebar from './elements/ElementManagerSidebar';
import { useElementCategoryDialogs } from './elements/useElementCategoryDialogs';
import {
  buildElementGlideBuiltinPresets,
  buildElementGlideColumnDefs,
  buildElementGlideConfig,
} from '../lib/elementGlideConfig';
import {
  elementManagerPresenceScope,
  resolveSearchFlashKeys,
  resolveSearchJumpTarget,
} from '../lib/elementManagerView';
import { applyCategoryDiff, commitCastRows, computeCategoryDiff, resolveElementGlidePaste, sanitizeElementGlideColumnValue, type CategoryDiff } from '../lib/elementManagerCommit';
import type { GlideShellApi } from '../lib/glideShell';
import { useCurrentDocument } from '../lib/popoutTarget';
import { focusElementManagerGlideCanvas } from '../lib/elementManagerFocus';

type LocalRow = ElementManagerRow;

interface MergeInfo {
  sourceNames: string[];
  targetName: string;
  sceneNumbers: string[];
}

interface QuickAddFollow {
  category: string;
  key: string;
  name: string;
  boardId: string;
  handled: boolean;
  /** Set by a commit of this tracked row; re-focus the canvas once the
   *  post-commit render settles. */
  focusAfterCommit?: boolean;
}

/**
 * Element Manager composition root (roadmaps 330, 434) — Glide only.
 *
 * ONE manager workspace owns the category/search state, the shared
 * `useRowBuffer` write engine, validation/merge confirmation, dialogs,
 * selection, quick-add follow and the single Glide grid config. Classic table
 * / view switching was removed (roadmap 434).
 */
export function ElementManager({ initialCategory, onCategoryChange, headerTarget }: { initialCategory?: string; onCategoryChange?: (cat: string) => void; headerTarget?: HTMLElement | null }) {
  const { state, dispatch, locked } = useProject();
  const dialog = useDialog();
  const currentDocument = useCurrentDocument();
  const project = state.present;

  const [category, setCategory] = useState(initialCategory || 'cast');
  const isCast = category === 'cast';
  const isSet = category === 'set';
  /** Shared record selection by stable element key. The ref mirrors the
   *  callback without triggering renders; the state paints the persistent
   *  selected-row highlight (search/selection feedback). */
  const selectedKeyRef = useRef<string | null>(null);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  useEffect(() => {
    if (selectedRowKey) setVioletSelection({ element: { category, key: selectedRowKey } }, 'element-manager');
    else setVioletSelection(null, 'element-manager');
    return () => clearVioletSelection('element-manager');
  }, [selectedRowKey, category]);
  const glideApiRef = useRef<GlideShellApi | null>(null);
  /** Keys present before a trailing + Add click; finds the new local row. */
  const pendingAddTrackRef = useRef<Set<string> | null>(null);
  /** Follows a quick-added row across its first commit (the store assigns a
   *  new stable key), so selection + edit-on-type survive the key change. */
  const quickAddRef = useRef<QuickAddFollow | null>(null);
  const quickAddMissTimerRef = useRef<number | null>(null);

  // Occurrence counts memoized per category slice (roadmap 404).
  const occurrenceCounter = useMemo(() => createOccurrenceCounter(), [project.id]);
  const sceneSignature = useMemo(
    () => sceneCategorySignature(project.scenes, category, project.customCategories),
    [project.scenes, category, project.customCategories],
  );
  const categoryElementsDep = isCast ? project.castMembers : project.breakdownElements?.[category];
  const reloadDeps = useMemo(
    () => [sceneSignature, categoryElementsDep, project.customCategories],
    [sceneSignature, categoryElementsDep, project.customCategories],
  );

  function loadRows(cat: string): LocalRow[] {
    const rows = buildElementRows(project, cat, occurrenceCounter.countsFor(project, cat));
    // Cast snapshots keep Board ID order (diff dispatch order); displayed order
    // is always applied by the row-buffer sort.
    return cat === 'cast' ? sortElementRows(rows, 'id') : rows;
  }

  const [mergeDialog, setMergeDialog] = useState<{ label: string; merges: MergeInfo[] } | null>(null);
  const pendingDiffRef = useRef<{ cat: string; diff: CategoryDiff } | null>(null);
  const [showLinks, setShowLinks] = useState(false);
  const [viewTarget, setViewTarget] = useState<{ key: string } | null>(null);

  const [sortMode, setSortMode] = useState<ElementSortMode>(() => defaultElementSortMode(category));
  /** The scope the live sort mode belongs to — read by `sortForScope`. */
  const sortModeRef = useRef<{ scope: string; mode: ElementSortMode }>({
    scope: category,
    mode: defaultElementSortMode(category),
  });

  // Safety net for a category change that did not go through switchCategoryRaw.
  useEffect(() => {
    if (sortModeRef.current.scope === category) return;
    const mode = defaultElementSortMode(category);
    sortModeRef.current = { scope: category, mode };
    setSortMode(mode);
  }, [category]);

  const sortForScope = useCallback((scopeKey: string) => {
    const current = sortModeRef.current;
    const mode = current.scope === scopeKey ? current.mode : defaultElementSortMode(scopeKey);
    const boardIdOfRow = scopeKey === 'cast' ? (r: LocalRow) => r.id : undefined;
    return (a: LocalRow, b: LocalRow) => compareElementRows(mode, a, b, boardIdOfRow);
  }, []);

  // The commit flow is manager-specific (diff + merge confirmation); the hook
  // calls it on every finished field edit (Enter / Tab / Glide commit).
  const commitRef = useRef<(cat: string, current: LocalRow[]) => { status: 'committed' | 'pending' | 'none' }>(() => ({ status: 'none' }));

  const buf = useRowBuffer<LocalRow>({
    projectId: project.id,
    scope: category,
    loadRows,
    makeBlankRow: () => ({ key: String(Date.now()), id: '', name: '', boardId: '', occ: 0, ...castDetailsOf(null) }),
    fieldsPerRow: c => (c === 'cast' ? ['id', 'name', ...CAST_DETAIL_FIELDS.map(f => f.key)] : ['boardId', 'name']),
    reloadDeps,
    sortForScope,
    commit: (cat, current) => commitRef.current(cat, current),
    hasPendingConfirmation: () => pendingDiffRef.current !== null,
    hasContent: r => !!(r.name.trim() || r.id.trim()),
  });
  const { rows } = buf;
  const liveRowsRef = useRef<LocalRow[]>(rows);
  liveRowsRef.current = rows;

  // Roadmap 257: duplicate numbers are rejected on commit (the edit does not
  // land; the cell reverts and flashes). Numbers stay unique per category.
  const [rejectedKey, setRejectedKey] = useState<string | null>(null);
  const rejectTimer = useRef<number | null>(null);
  const flashReject = useCallback((key: string) => {
    setRejectedKey(key);
    if (rejectTimer.current != null) window.clearTimeout(rejectTimer.current);
    rejectTimer.current = window.setTimeout(() => setRejectedKey(null), 800);
  }, []);
  useEffect(() => () => {
    if (rejectTimer.current != null) window.clearTimeout(rejectTimer.current);
  }, []);

  /**
   * Shared Glide cell write through the buffer: sanitises/normalises values,
   * rejects duplicate Board IDs (reverts + flashes) and feeds `useRowBuffer`
   * (its commit diff/merge flow stays the one engine).
   */
  const applyGlideCellEdit = useCallback((rowKey: string, colKey: string, rawValue: string): boolean => {
    if (locked) return false;
    const sanitized = sanitizeElementGlideColumnValue(colKey, rawValue, { isCast, isSet });
    if (!sanitized) return false;
    if (colKey === 'boardId' && sanitized.value.trim()) {
      const elems = loadCategoryElements(project, category);
      if (isDuplicateBoardId(elems, category, sanitized.value, rowKey)) {
        flashReject(rowKey);
        return false;
      }
      const wanted = canonicalBoardId(sanitized.value);
      const liveDup = wanted
        ? buf.getRows().some(r => r.key !== rowKey && canonicalBoardId(isCast ? r.id : r.boardId) === wanted)
        : false;
      if (liveDup) {
        flashReject(rowKey);
        return false;
      }
    }
    buf.updateRow(rowKey, sanitized.field, sanitized.value);
    return true;
  }, [locked, project, category, isCast, isSet, buf, flashReject]);

  const commitGlideCell = useCallback((rowKey: string, colKey: string, value: string) => {
    if (locked) return;
    applyGlideCellEdit(rowKey, colKey, value);
  }, [locked, applyGlideCellEdit]);

  /** Paste / multi-cell edit plan → the same buffer (one commit / undo entry).
   *  Board ID uniqueness is validated atomically against the live rows and
   *  in-batch (a conflicting paste is rejected whole + flashes the row);
   *  Board-ID-only pasted rows are kept. */
  const applyGlidePaste = useCallback((edits: { rowKey: string; colKey: string; value: string }[], newRows: Record<string, string>[]) => {
    if (locked || pendingDiffRef.current) return;
    const liveRows = buf.getRows();
    const liveKeys = new Set(liveRows.map(r => r.key));
    const extraBoardIds = loadCategoryElements(project, category)
      .filter(e => !liveKeys.has(elementKey(e)))
      .map(e => boardIdOf(e, category));
    const stamp = Date.now();
    const resolution = resolveElementGlidePaste({
      isCast,
      isSet,
      liveRows,
      edits,
      newRows,
      extraBoardIds,
      newRowKey: idx => `__glide_paste_${stamp}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    });
    if (resolution.rejected) {
      const key = resolution.rejectedRowKeys[0];
      if (key) flashReject(key);
      return;
    }
    for (const e of resolution.edits) buf.updateRow(e.rowKey, e.field, e.value);
    if (resolution.newRows.length > 0) buf.appendNewRows(resolution.newRows);
    else if (resolution.edits.length > 0) buf.commitEdit();
  }, [locked, project, category, buf, isCast, isSet, flashReject]);

  const toggleLock = useCallback((key: string) => {
    dispatch({ type: 'TOGGLE_ELEMENT_LOCK', payload: { category, id: key } });
  }, [dispatch, category]);
  const openView = useCallback((key: string) => setViewTarget({ key }), []);
  const deleteRow = useCallback((key: string) => buf.deleteRow(key), [buf.deleteRow]);
  const addRow = useCallback(() => {
    if (locked || pendingDiffRef.current) return;
    pendingAddTrackRef.current = new Set(buf.getRows().map(r => r.key));
    buf.addNew();
  }, [locked, buf.getRows, buf.addNew]);
  const openLinks = useCallback(() => setShowLinks(true), []);
  const handleSelectionRowKey = useCallback((key: string | null) => {
    selectedKeyRef.current = key;
    setSelectedRowKey(key);
  }, []);

  /** Select the row's Name cell once (no repeated select churn) and put real
   *  keyboard focus on the grid canvas so edit-on-type works immediately.
   *  Uses the current document so pop-outs target their own grid/canvas. */
  const focusGlideRowName = useCallback((rowKey: string, forceFocus = false) => {
    glideApiRef.current?.scrollToRowKey(rowKey, { select: false, colKey: 'name' });
    let attempts = 0;
    const select = () => {
      if (glideApiRef.current?.selectRowKey(rowKey, 'name')) {
        // Let the selection render commit before moving real keyboard focus,
        // so the very first edit-on-type key sees the selected cell.
        currentDocument.defaultView?.requestAnimationFrame(() =>
          focusElementManagerGlideCanvas(currentDocument, category, { force: forceFocus, frames: 18 }),
        );
        return;
      }
      attempts += 1;
      if (attempts <= 10) currentDocument.defaultView?.requestAnimationFrame(select);
    };
    select();
  }, [category, currentDocument]);

  // Follow (roadmap 243): the selected category mirrors through the shared
  // registration — category keys are project data, so a key this client does
  // not have is ignored.
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const allCategoryKeysRef = useRef<{ key: string; isCustom: boolean; isHidden: boolean }[]>([]);
  const switchCategoryRaw = useCallback((newCat: string) => {
    // A merge confirmation from just-blurred field owns the commit — a
    // switch that raced the blur would desync the sidebar from the buffer.
    if (pendingDiffRef.current) return;
    if (newCat !== categoryRef.current) {
      const mode = defaultElementSortMode(newCat);
      sortModeRef.current = { scope: newCat, mode };
      setSortMode(mode);
      selectedKeyRef.current = null;
      setSelectedRowKey(null);
    }
    buf.switchScope(newCat);
    setCategory(newCat);
    onCategoryChange?.(newCat);
  }, [buf.switchScope, onCategoryChange]);
  const follow = useFollowView({
    place: { tab: 'breakdown', sub: 'elements' },
    fields: [{ key: 'managerCategory', value: category }],
    apply: (nextView) => {
      const key = nextView.managerCategory;
      if (!key || key === categoryRef.current) return;
      if (!allCategoryKeysRef.current.some(c => c.key === key)) return;
      switchCategoryRaw(key);
    },
  });
  const switchCategory = useCallback((newCat: string) => {
    // A category click is a view-changing click: it ends follow (S3 rule).
    follow.noteUserChange();
    switchCategoryRaw(newCat);
  }, [follow, switchCategoryRaw]);
  const categoryDialogs = useElementCategoryDialogs({ switchCategory });

  // External category prop (e.g. a pop-out) switches through the same buffer path.
  useEffect(() => {
    if (initialCategory && initialCategory !== categoryRef.current) switchCategoryRaw(initialCategory);
  }, [initialCategory, switchCategoryRaw]);

  const applySort = useCallback((mode: ElementSortMode) => {
    const scope = categoryRef.current;
    sortModeRef.current = { scope, mode };
    setSortMode(mode);
    const boardIdOfRow = scope === 'cast' ? (r: LocalRow) => r.id : undefined;
    buf.sortRows((a, b) => compareElementRows(mode, a, b, boardIdOfRow));
  }, [buf.sortRows]);

  /** One finished field edit: diff against store truth; a same-name collision
   *  hands over to the merge confirmation. */
  const commitCategory = useCallback((cat: string, current: LocalRow[]): { status: 'committed' | 'pending' | 'none' } => {
    const quick = quickAddRef.current;
    let quickRow = false;
    if (quick && quick.category === cat) {
      const row = current.find(r => r.key === quick.key);
      if (row) {
        // Snapshot the committed identity before the buffer swaps the local
        // key for the store row's stable key.
        quick.name = row.name || '';
        quick.boardId = (cat === 'cast' ? row.id : row.boardId) || '';
        quickRow = true;
      }
    }
    const snap = loadRows(cat);
    if (cat === 'cast') {
      const result = commitCastRows(dispatch, snap, current);
      if (quickRow && result.status === 'committed') quick!.focusAfterCommit = true;
      return result;
    }
    const d = computeCategoryDiff(project, cat, snap, current);
    if (d.merges.length > 0) {
      pendingDiffRef.current = { cat, diff: d };
      setMergeDialog({ label: getLabel(cat, ELEMENT_CATEGORIES.find(c => c.key === cat)?.label || cat, project.categoryLabels), merges: d.merges });
      return { status: 'pending' };
    }
    const result = applyCategoryDiff(dispatch, cat, d);
    if (quickRow && result.status === 'committed') quick!.focusAfterCommit = true;
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, dispatch]);
  commitRef.current = commitCategory;

  const hiddenSet = useMemo(() => new Set(project.hiddenCategories || []), [project.hiddenCategories]);
  const lockedIds = useMemo(() => new Set((project.lockedElementIds || {})[category] || []), [project.lockedElementIds, category]);
  const [pendingSearchJump, setPendingSearchJump] = useState<{ categoryKey: string; clickedKey: string; rowKeys: string[] } | null>(null);
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(new Set());

  const dayTypes = useMemo(() => getDayTypes(project), [project.dayTypes]);
  const dayStats = useMemo(() => computeElementDayStats(project, category), [project.versions, project.activeVersionId, project.calendarVersions, project.activeCalendarVersionId, project.scenes, project.castMembers, project.breakdownElements, project.customCategories, project.dayTypes, category]); // eslint-disable-line react-hooks/exhaustive-deps

  const allCategoryKeys = useMemo(() => {
    const keys: { key: string; isCustom: boolean; isHidden: boolean }[] = [];
    for (const c of ELEMENT_CATEGORIES) {
      keys.push({ key: c.key, isCustom: false, isHidden: hiddenSet.has(c.key) });
    }
    for (const c of project.customCategories) {
      if (!hiddenSet.has(c.key)) keys.push({ key: c.key, isCustom: true, isHidden: false });
    }
    return keys;
  }, [project.customCategories, hiddenSet]);

  // Sidebar totals once per store change (the active category uses live buffered rows).
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const { key } of allCategoryKeys) totals.set(key, loadCategoryElements(project, key).length);
    return totals;
  }, [allCategoryKeys, project.scenes, project.breakdownElements, project.castMembers, project.customCategories]); // eslint-disable-line react-hooks/exhaustive-deps
  function countTotal(cat: string): number {
    if (cat === category) return rows.length;
    return categoryTotals.get(cat) ?? 0;
  }
  // The follow applier (registered once) reads the live key list through a ref.
  allCategoryKeysRef.current = allCategoryKeys;

  const categoryLabelOf = useCallback((key: string, isCustom: boolean) => (
    isCustom
      ? project.customCategories.find(c => c.key === key)?.label || key
      : getLabel(key, ELEMENT_CATEGORIES.find(c => c.key === key)?.label || key, project.categoryLabels)
  ), [project.customCategories, project.categoryLabels]);
  const currentCategoryLabel = categoryLabelOf(category, (project.customCategories || []).some(c => c.key === category));

  /** Roadmap 172 — every element in every category, searchable. Built from the
   *  elements directly (no occurrence counting) and keyed to the slices it reads. */
  const searchRecords = useMemo<ManagerSearchRecord[]>(
    () => buildElementSearchRecords({ scenes: project.scenes, castMembers: project.castMembers, breakdownElements: project.breakdownElements, customCategories: project.customCategories }, allCategoryKeys, categoryLabelOf),
    [allCategoryKeys, categoryLabelOf, project.scenes, project.breakdownElements, project.castMembers, project.customCategories],
  );

  const searchItems = useMemo<SearchMenuItem[]>(() => searchRecords.map(record => ({
    id: `${record.categoryKey}::${record.rowKey}`,
    label: record.label,
    group: record.categoryKey,
    fields: record.fields.map(field => ({ label: field.label, value: field.value })),
    detail: record.detail,
  })), [searchRecords]);

  const searchGroups = useMemo(
    () => allCategoryKeys.map(({ key, isCustom }) => ({ key, label: categoryLabelOf(key, isCustom) })),
    [allCategoryKeys, categoryLabelOf],
  );

  const jumpToSearchHit = useCallback((hit: ManagerSearchHit, query: string) => {
    // Same matcher the kit SearchMenu used — see managerShell's jump.
    const rowKeys = searchMenuContent(searchItems, searchGroups, query).hits
      .filter(h => h.item.group === hit.categoryKey)
      .map(h => h.item.id.slice(hit.categoryKey.length + 2));
    setPendingSearchJump({ categoryKey: hit.categoryKey, clickedKey: hit.rowKey, rowKeys });
    switchCategory(hit.categoryKey);
  }, [searchItems, searchGroups, switchCategory]);

  // Focus the EXACT clicked record; every matching row (the selected target
  // included, like Classic) visibly flashes, while the selected row keeps a
  // persistent accent tint after the flash clears.
  useEffect(() => {
    if (!pendingSearchJump || category !== pendingSearchJump.categoryKey) return;
    const rowKeys = rows.map(r => r.key);
    const targetKey = resolveSearchJumpTarget(rowKeys, pendingSearchJump.clickedKey, pendingSearchJump.rowKeys);
    if (!targetKey) {
      // No current row matches (e.g. stale hit / deleted row): drop the pending
      // jump so clearing a filter later never fires a surprise jump/flash.
      setPendingSearchJump(null);
      return;
    }
    const flash = resolveSearchFlashKeys(rowKeys, pendingSearchJump.rowKeys);
    // Glide: reveals a row hidden by the active view filter, then selects it.
    glideApiRef.current?.scrollToRowKey(targetKey, { select: true, colKey: 'name' });
    setFlashKeys(new Set(flash));
    setPendingSearchJump(null);
  }, [pendingSearchJump, category, rows]);

  // Trailing + Add row: track the local row so its first commit can keep
  // selection + edit-on-type on the committed record's stable key.
  useEffect(() => {
    const before = pendingAddTrackRef.current;
    if (!before) return;
    const added = rows.find(r => !before.has(r.key));
    if (!added) return;
    pendingAddTrackRef.current = null;
    if (quickAddMissTimerRef.current != null) {
      window.clearTimeout(quickAddMissTimerRef.current);
      quickAddMissTimerRef.current = null;
    }
    quickAddRef.current = {
      category,
      key: added.key,
      name: added.name || '',
      boardId: (category === 'cast' ? added.id : added.boardId) || '',
      handled: false,
    };
  }, [rows, category]);

  // Quick-add commit: the store assigns the new row its stable key. Follow the
  // row to that key (selection + focus) so the user can keep typing without
  // clicking or reselecting; never steal focus if they moved elsewhere.
  useEffect(() => {
    const quick = quickAddRef.current;
    if (!quick) return;
    if (quick.category !== category) {
      quickAddRef.current = null;
      if (quickAddMissTimerRef.current != null) {
        window.clearTimeout(quickAddMissTimerRef.current);
        quickAddMissTimerRef.current = null;
      }
      return;
    }
    const temp = rows.find(r => r.key === quick.key);
    if (temp) {
      quick.name = temp.name || '';
      quick.boardId = (category === 'cast' ? temp.id : temp.boardId) || '';
      if (quick.focusAfterCommit) {
        quick.focusAfterCommit = false;
        if (selectedKeyRef.current === quick.key) {
          focusElementManagerGlideCanvas(currentDocument, category, { frames: 18 });
        }
      }
      return;
    }
    if (selectedKeyRef.current && selectedKeyRef.current !== quick.key) {
      quickAddRef.current = null;
      return;
    }
    const wantedName = quick.name.trim().toUpperCase();
    const wantedBoard = quick.boardId.trim();
    if (!wantedName && !wantedBoard) {
      quickAddRef.current = null;
      return;
    }
    if (quick.handled) {
      quickAddRef.current = null;
      return;
    }
    const boardIdOfRow = (r: LocalRow) => (category === 'cast' ? r.id : r.boardId) || '';
    const replacement = rows.find(r => r.key !== quick.key && (
      (wantedName && (r.name || '').trim().toUpperCase() === wantedName)
      || (wantedBoard && boardIdOfRow(r).trim() === wantedBoard)
    ));
    if (!replacement) {
      // The store reload lands on a following render; if the row was simply
      // deleted, drop the tracker shortly instead of holding it indefinitely.
      if (quickAddMissTimerRef.current == null) {
        quickAddMissTimerRef.current = window.setTimeout(() => {
          quickAddMissTimerRef.current = null;
          if (quickAddRef.current === quick && !liveRowsRef.current.some(r => r.key === quick.key)) {
            quickAddRef.current = null;
          }
        }, 600);
      }
      return;
    }
    if (quickAddMissTimerRef.current != null) {
      window.clearTimeout(quickAddMissTimerRef.current);
      quickAddMissTimerRef.current = null;
    }
    quick.key = replacement.key;
    quick.handled = true;
    quick.focusAfterCommit = false;
    quick.name = replacement.name || quick.name;
    quick.boardId = boardIdOfRow(replacement) || quick.boardId;
    selectedKeyRef.current = replacement.key;
    setSelectedRowKey(replacement.key);
    focusGlideRowName(replacement.key);
  }, [rows, category, currentDocument, focusGlideRowName]);

  useEffect(() => () => {
    if (quickAddMissTimerRef.current != null) window.clearTimeout(quickAddMissTimerRef.current);
  }, []);

  useEffect(() => {
    if (flashKeys.size === 0) return;
    const t = setTimeout(() => setFlashKeys(new Set()), 1400);
    return () => clearTimeout(t);
  }, [flashKeys]);

  const autoId = useCallback(async () => {
    const ok = await dialog.confirm({
      title: `Auto-ID ${getLabel(category, 'elements', project.categoryLabels)}?`,
      message: 'Auto-ID assigns sequential Board IDs (continuing after the highest existing one) to elements with an empty Board ID. Locked Board IDs are never changed.',
      suppressKey: 'lemon_schedule_dnwa_auto_id',
    });
    if (!ok) return;
    buf.applyRows(prev => {
      const used = prev.map(r => (isCast ? r.id : r.boardId)).filter(Boolean);
      return prev.map(r => {
        const value = isCast ? r.id : r.boardId;
        if (value.trim() || lockedIds.has(r.key)) return r;
        const id = nextBoardId(used);
        used.push(id);
        return { ...r, [isCast ? 'id' : 'boardId']: id };
      });
    });
  }, [dialog, category, project.categoryLabels, isCast, lockedIds, buf.applyRows]);

  const glideColumnDefs = useMemo(() => buildElementGlideColumnDefs(category, dayTypes), [category, dayTypes]);
  const glideBuiltinPresets = useMemo(() => buildElementGlideBuiltinPresets(category, dayTypes), [category, dayTypes]);
  // Flash/rejection/lock/selection visuals are read through this live ref by
  // the cell renderer and painted via `repaintToken` — never by rebuilding the
  // grid config (which would churn DataEditor props while an editor is open).
  const glideVisualRef = useRef({ flashKeys, rejectedKey, lockedIds, selectedRowKey });
  glideVisualRef.current = { flashKeys, rejectedKey, lockedIds, selectedRowKey };
  const glideVisualToken = `${rejectedKey ?? ''}|${selectedRowKey ?? ''}|${[...flashKeys].join(',')}|${[...lockedIds].join(',')}`;
  const glideConfig = useMemo(() => buildElementGlideConfig({
    category,
    categoryLabel: currentCategoryLabel,
    dayTypes,
    columnDefs: glideColumnDefs,
    builtinPresets: glideBuiltinPresets,
    rows,
    dayStats,
    lockedIds,
    flashKeys,
    rejectedKey,
    selectedRowKey,
    getVisualState: () => glideVisualRef.current,
    locked,
    onCellEdit: (rowKey, colKey, value) => commitGlideCell(rowKey, colKey, value),
    onToggleLock: toggleLock,
    onOpenView: openView,
    onDeleteRow: deleteRow,
    onDeleteRows: buf.deleteRows,
    onAddRow: addRow,
    onPaste: applyGlidePaste,
    onSelectionRowKeyChange: handleSelectionRowKey,
    renderToolbar: (ctx) => (
      <ElementManagerHeader
        locked={locked}
        linksDisabled={locked}
        onOpenLinks={openLinks}
        sortMode={sortMode}
        onSort={applySort}
        onAutoId={() => { void autoId(); }}
        glideChrome={{
          columnView: ctx.columnView,
          fontSize: ctx.fontSize,
          setFontSize: ctx.setFontSize,
          smoothScroll: ctx.smoothScroll,
          setSmoothScroll: ctx.setSmoothScroll,
          presenceScope: elementManagerPresenceScope(category),
          columnDefs: glideColumnDefs,
          copyRows: ctx.rows,
          copyAllRows: ctx.allRows,
        }}
      />
    ),
  }), [
    category, currentCategoryLabel, dayTypes, glideColumnDefs, glideBuiltinPresets, rows, dayStats,
    locked, commitGlideCell, toggleLock, openView, deleteRow, buf.deleteRows, addRow, applyGlidePaste,
    handleSelectionRowKey, sortMode, applySort, autoId, openLinks,
  ]);

  return (
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex overflow-hidden">
      <ElementManagerSidebar
        project={project}
        category={category}
        allCategoryKeys={allCategoryKeys}
        categoryLabelOf={categoryLabelOf}
        countTotal={countTotal}
        searchItems={searchItems}
        onSearchSelect={jumpToSearchHit}
        onSelectCategory={switchCategory}
        onAddCustom={categoryDialogs.openAdd}
        onEditCategory={categoryDialogs.editCategory}
        isMergePending={() => pendingDiffRef.current !== null}
      />

      <div className="flex-1 flex flex-col h-full bg-[var(--ui-card-band)] overflow-hidden">
        <div className="flex flex-col h-full px-4 py-4 gap-3">
          <div className="flex-1 overflow-hidden rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm min-h-0 flex flex-col">
            <ElementManagerGlideView
              key={category}
              config={glideConfig}
              headerTarget={headerTarget}
              apiRef={glideApiRef}
              repaintToken={glideVisualToken}
            />
          </div>
        </div>

        {/* Merge confirmation dialog */}
        {mergeDialog && (
          <MergeRowsModal
            title="Merge Elements"
            intro="The following elements now share a name. Merging collapses each set into a single element and updates every scene that references them."
            groups={[{
              label: mergeDialog.label,
              merges: mergeDialog.merges.map(m => ({
                sourceNames: m.sourceNames,
                targetName: m.targetName,
                summary: `${m.sceneNumbers.length} ${m.sceneNumbers.length === 1 ? 'scene' : 'scenes'}`,
                detailLines: m.sceneNumbers.length > 0 ? [`Scenes: ${m.sceneNumbers.join(', ')}`] : undefined,
              })),
            }]}
            onCancel={() => {
              pendingDiffRef.current = null;
              setMergeDialog(null);
              buf.revertUncommitted();
            }}
            onConfirm={() => {
              const pending = pendingDiffRef.current;
              pendingDiffRef.current = null;
              setMergeDialog(null);
              if (pending) {
                // The diff is resolved either way — a merge that dispatches
                // nothing (a duplicate name carrying no new details) still
                // absorbs its local-only row.
                applyCategoryDiff(dispatch, pending.cat, pending.diff);
                buf.settleCommit();
              }
            }}
          />
        )}

        {categoryDialogs.nodes}

        {showLinks && (
          <LinkManagerModal
            initialAnchorCategory={category}
            onClose={() => setShowLinks(false)}
          />
        )}
        {viewTarget && (
          <ElementViewModal
            category={category}
            rowKey={viewTarget.key}
            onClose={() => setViewTarget(null)}
          />
        )}
      </div>
    </ThemeScope>
  );
}
