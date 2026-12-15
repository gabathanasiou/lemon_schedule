import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useProject } from '../store';
import { useDialog } from './Dialog';
import { ELEMENT_CATEGORIES, getLabel } from '../lib/categories';
import { loadCategoryElements, elementKey, boardIdOf, isDuplicateBoardId, nextBoardId } from '../lib/elements';
import { canonicalBoardId } from '../lib/boardIds';
import { CAST_DETAIL_FIELDS, castDetailsOf, useCastDetailsOpen } from '../lib/castDetails';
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
import ElementManagerClassicTable from './elements/ElementManagerClassicTable';
import ElementManagerGlideView from './elements/ElementManagerGlideView';
import ElementManagerHeader, { ElementGlideViewMenu } from './elements/ElementManagerHeader';
import ElementManagerSidebar from './elements/ElementManagerSidebar';
import { useElementCategoryDialogs } from './elements/useElementCategoryDialogs';
import {
  buildElementClassicCopyColumns,
  buildElementGlideColumnDefs,
  buildElementGlideConfig,
  isElementGlideCastDetailKey,
  isElementGlideEditableKey,
} from '../lib/elementGlideConfig';
import {
  elementManagerPresenceScope,
  resolveSearchFlashKeys,
  resolveSearchJumpKey,
  useElementManagerView,
  type ElementManagerView,
} from '../lib/elementManagerView';
import { applyCategoryDiff, commitCastRows, computeCategoryDiff, type CategoryDiff } from '../lib/elementManagerCommit';
import type { GlideShellApi } from '../lib/glideShell';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyInput, type TableCopyScope } from '../lib/tableCopy';

type LocalRow = ElementManagerRow;

interface MergeInfo {
  sourceNames: string[];
  targetName: string;
  sceneNumbers: string[];
}

/**
 * Element Manager composition root (roadmap 330).
 *
 * ONE manager workspace owns the category/search state, the shared
 * `useRowBuffer` write engine, validation/merge confirmation, dialogs and the
 * remembered Classic/Glide view preference. The classic editable table and
 * the full-height kit Glide view are peer renderers over the same rows,
 * selection and commit flow (split into `elements/` modules).
 */
export function ElementManager({ initialCategory, onCategoryChange, headerTarget }: { initialCategory?: string; onCategoryChange?: (cat: string) => void; headerTarget?: HTMLElement | null }) {
  const { state, dispatch, locked } = useProject();
  const dialog = useDialog();
  const project = state.present;

  const [category, setCategory] = useState(initialCategory || 'cast');
  const isCast = category === 'cast';
  const isSet = category === 'set';
  const [view, setView] = useElementManagerView(project.id);
  // Shared record selection by stable element key. The Glide grid updates the
  // ref only (selection feedback must not re-render the manager while a cell
  // overlay editor is open); the classic table keeps React state for its
  // selected-row attribute. Switching views syncs state from the ref.
  const selectedKeyRef = useRef<string | null>(null);
  const [selectedKey, setSelectedKeyState] = useState<string | null>(null);
  const selectClassicRow = useCallback((key: string | null) => {
    selectedKeyRef.current = key;
    setSelectedKeyState(key);
  }, []);
  const glideApiRef = useRef<GlideShellApi | null>(null);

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
  /** Cast performer/booking columns are hidden by default (roadmap 157). */
  const [castDetailsOpen, setCastDetailsOpen] = useCastDetailsOpen();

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
  // calls it on every finished field edit (blur / Enter / Tab / Glide commit).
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

  /** Board ID shown/edited in the first column: cast's id, else `boardId`. */
  const boardIdValue = (r: LocalRow) => (isCast ? r.id : r.boardId);
  const boardIdField = (): 'id' | 'boardId' => (isCast ? 'id' : 'boardId');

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

  /** Blur guard for the Classic Board ID cell — false = rejected (cell reverted). */
  const guardBoardId = (row: LocalRow): boolean => {
    const value = boardIdValue(row).trim();
    if (!value) return true;
    const elems = loadCategoryElements(project, category);
    if (!isDuplicateBoardId(elems, category, value, row.key)) return true;
    const storedEl = elems.find(e => elementKey(e) === row.key);
    flashReject(row.key);
    buf.updateRow(row.key, boardIdField(), storedEl ? boardIdOf(storedEl, category) : '');
    return false;
  };

  /**
   * Shared Glide cell write through the SAME buffer: sanitises/normalises like
   * the classic inputs, rejects duplicate Board IDs (reverts + flashes) and
   * feeds `useRowBuffer` (its commit diff/merge flow stays the one engine).
   */
  const applyGlideCellEdit = useCallback((rowKey: string, colKey: string, rawValue: string): boolean => {
    if (locked) return false;
    let field: string;
    let value = rawValue;
    if (colKey === 'boardId') {
      field = isCast ? 'id' : 'boardId';
      value = rawValue.replace(/[^0-9]/g, '');
      if (value.trim()) {
        const elems = loadCategoryElements(project, category);
        if (isDuplicateBoardId(elems, category, value, rowKey)) {
          flashReject(rowKey);
          return false;
        }
        const wanted = canonicalBoardId(value);
        const liveDup = wanted
          ? buf.getRows().some(r => r.key !== rowKey && canonicalBoardId(isCast ? r.id : r.boardId) === wanted)
          : false;
        if (liveDup) {
          flashReject(rowKey);
          return false;
        }
      }
    } else if (colKey === 'name') {
      field = 'name';
      value = isCast || isSet ? rawValue.toUpperCase() : rawValue.replace(/\n/g, ' ');
    } else if (isElementGlideCastDetailKey(colKey)) {
      field = colKey;
      value = rawValue.replace(/\n/g, ' ');
    } else {
      return false;
    }
    buf.updateRow(rowKey, field, value);
    return true;
  }, [locked, project, category, isCast, isSet, buf, flashReject]);

  const commitGlideCell = useCallback((rowKey: string, colKey: string, value: string) => {
    if (locked) return;
    applyGlideCellEdit(rowKey, colKey, value);
  }, [locked, applyGlideCellEdit]);

  /** Paste / multi-cell edit plan → the same buffer (one commit / undo entry).
   *  New pasted rows append locally and commit through the normal diff. */
  const applyGlidePaste = useCallback((edits: { rowKey: string; colKey: string; value: string }[], newRows: Record<string, string>[]) => {
    if (locked || pendingDiffRef.current) return;
    for (const e of edits) applyGlideCellEdit(e.rowKey, e.colKey, e.value);
    if (newRows.length > 0) {
      const stamp = Date.now();
      const added: LocalRow[] = [];
      newRows.forEach((raw, idx) => {
        const row: LocalRow = {
          key: `__glide_paste_${stamp}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
          id: '', name: '', boardId: '', occ: 0, ...castDetailsOf(null),
        };
        for (const [colKey, rawVal] of Object.entries(raw)) {
          if (!isElementGlideEditableKey(colKey)) continue;
          const str = String(rawVal ?? '');
          if (colKey === 'boardId') {
            const val = str.replace(/[^0-9]/g, '');
            if (isCast) row.id = val; else row.boardId = val;
          } else if (colKey === 'name') {
            row.name = isCast || isSet ? str.toUpperCase() : str.replace(/\n/g, ' ');
          } else {
            (row as unknown as Record<string, string>)[colKey] = str.replace(/\n/g, ' ');
          }
        }
        if (row.name.trim() || row.id.trim()) added.push(row);
      });
      if (added.length > 0) buf.applyRows(prev => [...prev, ...added]);
      else if (edits.length > 0) buf.commitEdit();
    } else if (edits.length > 0) {
      buf.commitEdit();
    }
  }, [locked, applyGlideCellEdit, buf, isCast, isSet]);

  const toggleLock = useCallback((key: string) => {
    dispatch({ type: 'TOGGLE_ELEMENT_LOCK', payload: { category, id: key } });
  }, [dispatch, category]);
  const openView = useCallback((key: string) => setViewTarget({ key }), []);
  const deleteRow = useCallback((key: string) => buf.deleteRow(key), [buf.deleteRow]);
  const addRow = useCallback(() => buf.addNew(), [buf.addNew]);
  const openLinks = useCallback(() => setShowLinks(true), []);
  const handleSelectionRowKey = useCallback((key: string | null) => {
    if (key) selectedKeyRef.current = key;
  }, []);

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
      setSelectedKeyState(null);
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
    const snap = loadRows(cat);
    if (cat === 'cast') return commitCastRows(dispatch, snap, current);
    const d = computeCategoryDiff(project, cat, snap, current);
    if (d.merges.length > 0) {
      pendingDiffRef.current = { cat, diff: d };
      setMergeDialog({ label: getLabel(cat, ELEMENT_CATEGORIES.find(c => c.key === cat)?.label || cat, project.categoryLabels), merges: d.merges });
      return { status: 'pending' };
    }
    return applyCategoryDiff(dispatch, cat, d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, dispatch]);
  commitRef.current = commitCategory;

  const hiddenSet = useMemo(() => new Set(project.hiddenCategories || []), [project.hiddenCategories]);
  const lockedIds = useMemo(() => new Set((project.lockedElementIds || {})[category] || []), [project.lockedElementIds, category]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pendingSearchJump, setPendingSearchJump] = useState<{ categoryKey: string; rowKeys: string[] } | null>(null);
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(new Set());

  const dayTypes = useMemo(() => getDayTypes(project), [project.dayTypes]);
  const dayStats = useMemo(() => computeElementDayStats(project, category), [project.versions, project.activeVersionId, project.calendarVersions, project.activeCalendarVersionId, project.scenes, project.castMembers, project.breakdownElements, project.customCategories, project.dayTypes, category]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whole-table copy (roadmap 403) — the classic Element Manager's current
  // visible columns (cast details are hidden unless expanded) and all data
  // columns (cast details included) in the current sorted order. The Glide
  // view's shell copy reads the same raw row values via its 402 layout.
  const classicCopyColumns = useMemo(
    () => buildElementClassicCopyColumns(isCast, castDetailsOpen, dayTypes),
    [isCast, castDetailsOpen, dayTypes],
  );
  const classicCopyInput = useMemo<TableCopyInput<LocalRow>>(() => ({
    rows,
    viewColumns: classicCopyColumns.view,
    allColumns: classicCopyColumns.all,
    getValue: (row, key) => {
      if (key === '__boardId') return boardIdValue(row);
      if (key === '__occ') return String(row.occ ?? '');
      if (key === '__startDate') return dayStats.get(row.key)?.startDate ?? '';
      if (key === '__finishDate') return dayStats.get(row.key)?.finishDate ?? '';
      if (key === '__totalDays') return String(dayStats.get(row.key)?.totalDays ?? 0);
      if (key.startsWith('__day_')) {
        const typeKey = key.slice('__day_'.length);
        const st = dayStats.get(row.key);
        return String(typeKey === 'work' ? (st?.workDays ?? 0) : (st?.statusCounts[typeKey] ?? 0));
      }
      return String((row as unknown as Record<string, unknown>)[key] ?? '');
    },
    isPhantomRow: row =>
      !String(row.name ?? '').trim()
      && !String(boardIdValue(row) ?? '').trim()
      && !CAST_DETAIL_FIELDS.some(f => String((row as unknown as Record<string, unknown>)[f.key] ?? '').trim()),
  }), [rows, classicCopyColumns, dayStats, isCast, category]); // eslint-disable-line react-hooks/exhaustive-deps
  const classicCopySummary = useMemo(() => summarizeTableCopy(classicCopyInput), [classicCopyInput]);
  const handleClassicCopyTable = useCallback((scope: TableCopyScope) => {
    void copyTableToClipboard(classicCopyInput, scope);
  }, [classicCopyInput]);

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
    setPendingSearchJump({ categoryKey: hit.categoryKey, rowKeys });
    switchCategory(hit.categoryKey);
  }, [searchItems, searchGroups, switchCategory]);

  // Scroll only the first match into view; flash every matching row. Classic
  // scrolls its DOM row; Glide scrolls/selects by stable row key and paints the
  // flash through the cell theme override.
  useEffect(() => {
    if (!pendingSearchJump || category !== pendingSearchJump.categoryKey) return;
    const rowKeys = rows.map(r => r.key);
    const flash = resolveSearchFlashKeys(rowKeys, pendingSearchJump.rowKeys);
    if (flash.length === 0) return;
    const firstKey = resolveSearchJumpKey(rowKeys, pendingSearchJump.rowKeys);
    if (view === 'classic') {
      const container = scrollRef.current;
      if (!container) return;
      const trs = Array.from(container.querySelectorAll<HTMLElement>('[data-manager-row]'));
      const els = pendingSearchJump.rowKeys
        .map(key => trs.find(el => el.dataset.managerRow === key))
        .filter((el): el is HTMLElement => !!el);
      if (els.length === 0) return;
      els[0].scrollIntoView({ block: 'center' });
    } else if (firstKey) {
      glideApiRef.current?.scrollToRowKey(firstKey, { select: true, colKey: 'name' });
    }
    setFlashKeys(new Set(flash));
    setPendingSearchJump(null);
  }, [pendingSearchJump, category, rows, view]);

  useEffect(() => {
    if (flashKeys.size === 0) return;
    const t = setTimeout(() => setFlashKeys(new Set()), 1400);
    return () => clearTimeout(t);
  }, [flashKeys]);

  // Restore the shared selected record by identity when entering the Glide view.
  useEffect(() => {
    if (view !== 'glide' || !selectedKeyRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (selectedKeyRef.current) glideApiRef.current?.scrollToRowKey(selectedKeyRef.current, { select: true, colKey: 'name' });
    });
    return () => cancelAnimationFrame(raf);
  }, [view, category]);

  /** Switch Classic ↔ Glide: finish pending edits first, keep a pending merge
   *  confirmation intact (it owns the commit until resolved). */
  const switchView = useCallback((next: ElementManagerView) => {
    if (next === view) return;
    if (pendingDiffRef.current) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && typeof active.blur === 'function' && active.closest('#portal, table.manager-table')) {
      active.blur();
    }
    buf.commitEdit();
    if (pendingDiffRef.current) return;
    if (next === 'classic') setSelectedKeyState(selectedKeyRef.current);
    setView(next);
  }, [view, buf, setView]);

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
  // Flash/rejection/lock visuals are read through this live ref by the cell
  // renderer and painted via `repaintToken` — never by rebuilding the grid
  // config (which would churn DataEditor props while an editor is open).
  const glideVisualRef = useRef({ flashKeys, rejectedKey, lockedIds });
  glideVisualRef.current = { flashKeys, rejectedKey, lockedIds };
  const glideVisualToken = `${rejectedKey ?? ''}|${[...flashKeys].join(',')}|${[...lockedIds].join(',')}`;
  const glideConfig = useMemo(() => buildElementGlideConfig({
    category,
    categoryLabel: currentCategoryLabel,
    dayTypes,
    columnDefs: glideColumnDefs,
    rows,
    dayStats,
    lockedIds,
    flashKeys,
    rejectedKey,
    getVisualState: () => glideVisualRef.current,
    locked,
    onCellEdit: (rowKey, colKey, value) => commitGlideCell(rowKey, colKey, value),
    onToggleLock: toggleLock,
    onOpenView: openView,
    onDeleteRow: deleteRow,
    onAddRow: addRow,
    onPaste: applyGlidePaste,
    onSelectionRowKeyChange: handleSelectionRowKey,
    renderToolbar: (ctx) => (
      <ElementManagerHeader
        view="glide"
        onViewChange={switchView}
        locked={locked}
        linksDisabled={locked}
        onOpenLinks={openLinks}
        sortMode={sortMode}
        onSort={applySort}
        copySummary={ctx.copySummary}
        onCopyTable={ctx.handleCopyTable}
        isCast={isCast}
        showDetailsButton={false}
        castDetailsOpen={castDetailsOpen}
        onToggleCastDetails={() => {}}
        onAutoId={() => { void autoId(); }}
        viewMenu={<ElementGlideViewMenu ctx={ctx} presenceScope={elementManagerPresenceScope(category)} />}
      />
    ),
  }), [
    category, currentCategoryLabel, dayTypes, glideColumnDefs, rows, dayStats,
    locked, commitGlideCell, toggleLock, openView, deleteRow, addRow, applyGlidePaste,
    handleSelectionRowKey, switchView, openLinks, sortMode, applySort, isCast, castDetailsOpen, autoId,
  ]);

  const classicHeader = (
    <ElementManagerHeader
      view="classic"
      onViewChange={switchView}
      locked={locked}
      linksDisabled={locked}
      onOpenLinks={openLinks}
      sortMode={sortMode}
      onSort={applySort}
      copySummary={classicCopySummary}
      onCopyTable={handleClassicCopyTable}
      isCast={isCast}
      showDetailsButton={isCast}
      castDetailsOpen={castDetailsOpen}
      onToggleCastDetails={() => setCastDetailsOpen(!castDetailsOpen)}
      onAutoId={() => { void autoId(); }}
    />
  );

  const actionBar = (
    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm flex-wrap shrink-0">
      {classicHeader}
    </div>
  );

  return (
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex overflow-hidden">
      {view === 'classic' && headerTarget ? createPortal(classicHeader, headerTarget) : null}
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
        {view === 'classic' && !headerTarget && actionBar}
        <div className="flex flex-col h-full px-4 py-4 gap-3">
          <div className="flex-1 overflow-hidden rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm min-h-0 flex flex-col">
            {view === 'classic' ? (
              <ElementManagerClassicTable
                category={category}
                isCast={isCast}
                isSet={isSet}
                categoryLabel={currentCategoryLabel}
                addLabel={`Add ${getLabel(category, 'element', project.categoryLabels)}`}
                rows={rows}
                dayStats={dayStats}
                dayTypes={dayTypes}
                castDetailsOpen={castDetailsOpen}
                locked={locked}
                lockedIds={lockedIds}
                rejectedKey={rejectedKey}
                flashKeys={flashKeys}
                selectedKey={selectedKey}
                onSelectRow={selectClassicRow}
                scrollRef={scrollRef}
                updateRow={buf.updateRow}
                commitEdit={buf.commitEdit}
                registerInput={buf.registerInput}
                noteFocus={buf.noteFocus}
                focusNext={buf.focusNext}
                deleteRow={buf.deleteRow}
                toggleLock={toggleLock}
                openView={openView}
                addNew={addRow}
                guardBoardId={guardBoardId}
              />
            ) : (
              <ElementManagerGlideView
                key={category}
                config={glideConfig}
                headerTarget={headerTarget}
                apiRef={glideApiRef}
                repaintToken={glideVisualToken}
              />
            )}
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
