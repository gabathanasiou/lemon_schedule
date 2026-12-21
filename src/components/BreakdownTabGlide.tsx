import React, { useRef, useMemo, useCallback, useState, useEffect, useLayoutEffect } from 'react';
import { isImeConfirm } from '../lib/keys';
import DataEditor, {
  GridCellKind,
  type GridCell,
  type GridColumn,
  type Item,
  type GridSelection,
  type EditableGridCell,
  type DataEditorRef,
  CompactSelection,
} from '@glideapps/glide-data-grid';
import '@glideapps/glide-data-grid/dist/index.css';
import { useProject } from '../store';
import { GlideColumnManagerDialog, ThemeScope } from '@gabriel/ui-kit';
import { useGlideColumnView } from '../lib/glideColumnView';
import { Scene } from '../types';
import { formatPageCount, parsePageCount, clipboardWrite, clipboardRead } from '../lib/utils';
import { useSceneDuplicate } from '../lib/sceneDuplicate';
import { isMultiValue } from '../lib/categories';
import { boardIdOf, getCategoryElements } from '../lib/elements';
import { SceneScriptPane, useScriptPanePref } from './script/SceneScriptPane';
import ImportDialog from './ImportDialog';
import DeleteScenesModal from './schedule/DeleteScenesModal';
import { exportBreakdownCSV, parseCSV } from '../lib/import';
import type { ImportResult } from '../lib/import';
import { useDialog } from './Dialog';
import { useSpreadsheetFontSize, SS_FONT_SIZE_DEFAULT, useGlideSmoothScroll, useKeyboardMode } from '../lib/persist';
import { IS_COARSE, useHardwareKeyboard, isTouchLike } from '../lib/device';
import { applyGlideHoverMode, createGlideTheme, DEFAULT_GLIDE_HOVER_MODE, type GlideHoverMode } from '../lib/glideTheme';
import { normalizeGlideHoverMode, resolveGlideCellRole, stampGlideCellRole } from '../lib/glideRoles';
import { applyGlideHoverTint, GLIDE_HOVER_COLORS, useGlideHoverState } from '../lib/glideHover';
import { usePortalTarget, useCurrentDocument } from '../lib/popoutTarget';
import { resolvedLocationName } from '../lib/locations';
import { BREAKDOWN_BUILTIN_PRESETS, BREAKDOWN_DEFAULT_LAYOUT, buildBreakdownCatalog } from '../lib/breakdownGlideConfig';
import {
  BREAKDOWN_DESC_WRAP_STORAGE_KEY,
  breakdownCopyColumns,
  breakdownCopyValue,
  describeBreakdownFilter,
  isBreakdownSceneEmpty,
  resolveFollowColumnIndex,
  selectedBreakdownRows,
  wrappedBreakdownRowHeight,
} from '../lib/breakdownGlideView';
import { BreakdownGlideToolbar, BreakdownGlideFilterBanner, BreakdownGlideStatusBar } from './breakdownGlide/BreakdownGlideToolbar';
import { BreakdownGlideContextMenus, type BreakdownHeaderMenuState } from './breakdownGlide/BreakdownGlideContextMenus';
import Button from './Button';
import { sceneLabel } from '../lib/a11yLabels';

/* Preload Glide's lazy overlay-editor chunk at app boot (this module is
   statically imported by App). The overlay editor is React.lazy()-loaded by
   Glide — on the FIRST edit after a fresh page load the chunk is fetched
   async, and every keystroke typed while it's in flight is swallowed (the grid
   re-opens the editor per keystroke with a single-key replace, so only the
   last one survives). Warm it here so the first edit never suspends. Resolved
   via the @glide-overlay-editor alias (vite.config.ts) — the same module Glide
   lazy()s, so Rollup emits ONE chunk. */
void import('@glide-overlay-editor');
import { useMarqueeMode, getMarqueeMode } from '../lib/useLongPressMenu';
import { textCell, buildCopyText, buildCutPlan } from '../lib/glideCells';
import { planPaste, parseGlideClipboardTSV } from '../lib/glidePaste';
import { createGlideCellEditor, type GlideColumnEditor, type GlideEditorOptions } from '../lib/glideEditor';
import { useGlidePasteInterception } from '../lib/glidePasteIntercept';
import { useGlideColumnWidths } from '../lib/glideColumns';
import { useDedupeCellCommit } from '../lib/glideEditGuard';
import { useGlideFlash } from '../lib/useGlideFlash';
import type { GlideFlashCell } from '../lib/glideFlash';
import { createBlankScene, getNextSceneNumber } from '../lib/sceneFactory';
import { useLinkedEditGuard, type SceneEditPreview } from '../lib/useLinkedEditGuard';
import { anchoredKeysFor } from '../lib/elementLinks';
import { registerPresenceGridScope, type PresenceGridScope } from '../lib/presenceResolvers';
import { usePresenceScrollSurface } from '../lib/supabase/usePresenceScrollSurface';
import { useGlidePeerSelection } from '../lib/useGlidePeerSelection';
import { useGlideOutsideDeselect } from '../lib/useGlideOutsideDeselect';
import { GlidePeerSelectionTags } from './GlidePeerSelectionTags';
import { effectiveGridRange, reconcileGlideSelection, resolveKeyIndex } from '../lib/glideSelection';
import { useSceneNumberCollisionGuard } from './SceneNumberCollisionGuard';
import { useQueueCastNaming, addNewElements } from '../lib/newCastNaming';
import { useGlideFill } from '../lib/glideFill';
import { isWarningSuppressed, suppressWarningFor24h } from '../lib/warnings';
import { filterGlideRows, sceneFilterValues } from '../lib/glideFilter';
import { sceneFilterVocabulary } from '../lib/glideFilterVocabulary';
import { useFollowView } from '../lib/supabase/useFollowView';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyColumn, type TableCopyInput, type TableCopyScope } from '../lib/tableCopy';

interface BulkSceneEdit {
  scene: Scene;
  colKey: string;
  val: string;
}

/** Element pickers list in Board-ID order (unnumbered last, then name). */
function sortByBoardId(list: { id: string; name: string; boardId?: string }[]) {
  return [...list].sort((a, b) => {
    const na = parseInt(a.boardId ?? '', 10);
    const nb = parseInt(b.boardId ?? '', 10);
    const aHas = Number.isFinite(na);
    const bHas = Number.isFinite(nb);
    if (aHas && bHas && na !== nb) return na - nb;
    if (aHas !== bHas) return aHas ? -1 : 1;
    return (a.name || a.id).localeCompare(b.name || b.id, undefined, { numeric: true });
  });
}

export function GlideBreakdownTab({
  onOpenSheet,
  onOpenSheetInPopout,
  headerTarget,
  hoverMode = DEFAULT_GLIDE_HOVER_MODE,
}: {
  onOpenSheet?: (rowIndex: number) => void;
  onOpenSheetInPopout?: (rowIndex: number) => void;
  headerTarget?: HTMLElement | null;
  /** Decorative hover policy (`none` | `cell` | `row`). */
  hoverMode?: GlideHoverMode;
}) {
  const { state, dispatch, locked } = useProject();
  const effectiveHoverMode = normalizeGlideHoverMode(hoverMode);
  const { request: requestSceneDuplicate } = useSceneDuplicate();
  const project = state.present;
  const allScenes = project.scenes;
  const [filterQuery, setFilterQuery] = useState('');
  // The row filter mirrors while following (view state, never project data).
  // Typing your own filter does NOT end follow — the leader's next view sync
  // wins, the same rule as scrolling.
  const filterRef = useRef(filterQuery);
  filterRef.current = filterQuery;
  useFollowView({
    place: { tab: 'breakdown', sub: 'glide' },
    fields: [{ key: 'glideFilter', value: filterQuery }],
    apply: view => {
      const next = view.glideFilter ?? '';
      if (next === filterRef.current) return;
      setFilterQuery(next);
    },
  });

  // A project switch must never leave a stale hidden filter applied. Filters
  // stay display-only view state (roadmap 172) — never project data.
  const filterProjectRef = useRef(project.id);
  useEffect(() => {
    if (filterProjectRef.current === project.id) return;
    filterProjectRef.current = project.id;
    setFilterQuery('');
  }, [project.id]);

  // Column catalog (roadmap 413): registry order + explicit exclusions
  // (cast/set already fixed; no duplicate cast), hidden project categories
  // excluded, custom categories appended and always available in All.
  const catalog = useMemo(() => buildBreakdownCatalog({
    hiddenCategories: project.hiddenCategories,
    customCategories: project.customCategories,
    categoryLabels: project.categoryLabels,
  }), [project.hiddenCategories, project.customCategories, project.categoryLabels]);
  const allBreakdownCategories = catalog.categories;
  const allBreakdownLabels = catalog.labels;

  const [columnWidths, setColumnWidth, resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_cols_${project.id}`);

  const [fontSize, setFontSizeBase] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  const [fontVersion, setFontVersion] = useState(0);
  const setFontSize = useCallback((n: number) => { setFontSizeBase(n); setFontVersion(v => v + 1); }, [setFontSizeBase]);
  const [smoothScroll, setSmoothScroll] = useGlideSmoothScroll();
  const [keyboardMode] = useKeyboardMode();
  const hwKeyboard = useHardwareKeyboard();
  /** Keyboard off + no physical keyboard: text cells are read-only, entity cells become pickers. */
  const kbLocked = IS_COARSE && !hwKeyboard && keyboardMode === 'off';
  const kbLockedRef = useRef(kbLocked);
  kbLockedRef.current = kbLocked;
  const marqueeMode = useMarqueeMode();
  const [wrapDescriptions, setWrapDescriptions] = useState<boolean>(() => {
    try { return localStorage.getItem(BREAKDOWN_DESC_WRAP_STORAGE_KEY) === 'true'; } catch { return false; }
  });
  const [wrapGridVersion, setWrapGridVersion] = useState(0);
  useEffect(() => {
    try { localStorage.setItem(BREAKDOWN_DESC_WRAP_STORAGE_KEY, String(wrapDescriptions)); } catch { /* ignore */ }
  }, [wrapDescriptions]);
  const toggleWrapDescriptions = useCallback(() => {
    setWrapDescriptions(v => !v);
    setWrapGridVersion(v => v + 1);
  }, []);

  // Widths keep their existing storage key; visibility/order/freeze/presets
  // live in the personal Glide column view store (roadmap 402). Breakdown
  // defaults to live All with Scene # pinned; the 413 built-in views sit
  // between All and the user's personal presets.
  const allManagedColumns = useMemo(() => catalog.columns.map(c => ({
    key: c.key,
    label: c.label,
    width: columnWidths[c.key] ?? c.width,
  })), [catalog.columns, columnWidths]);
  const columnSpecs = catalog.specs;
  const allLogicalColumnKeysRef = useRef<string[]>([]);
  allLogicalColumnKeysRef.current = columnSpecs.map(spec => spec.key);
  const columnView = useGlideColumnView({
    gridKey: 'breakdown-glide',
    projectId: project.id,
    specs: columnSpecs,
    widths: columnWidths,
    setWidths: setAllColumnWidths,
    resetWidths: resetColumnWidths,
    defaultLayout: BREAKDOWN_DEFAULT_LAYOUT,
    builtinPresets: BREAKDOWN_BUILTIN_PRESETS,
  });
  const COLUMNS = useMemo(() => {
    const byKey = new Map(allManagedColumns.map(c => [c.key, c]));
    const visible: typeof allManagedColumns = [];
    for (const key of columnView.resolved.visibleKeys) {
      const col = byKey.get(key);
      if (col) visible.push(col);
    }
    return visible;
  }, [allManagedColumns, columnView.resolved.visibleKeys]);

  const COLUMNSRef = useRef(COLUMNS);
  COLUMNSRef.current = COLUMNS;
  const gridColumnKeysRef = useRef<string[]>([]);
  gridColumnKeysRef.current = COLUMNS.map(c => c.key);
  const columnViewRef = useRef(columnView);
  columnViewRef.current = columnView;
  /** Direct grid-header drag: map rendered visible indices ↔ stable keys and
   *  allow moves only inside one zone (locked columns fixed; frozen vs
   *  unfrozen never cross). Hidden columns are not rendered and stay in their
   *  saved order slots via the kit reorder actually applied on drop. */
  const resolveGridColumnMove = useCallback((fromIndex: number, toIndex: number) => {
    const keys = gridColumnKeysRef.current;
    const fromKey = keys[fromIndex];
    const toKey = keys[toIndex];
    if (!fromKey || !toKey || fromKey === toKey) return null;
    const view = columnViewRef.current;
    const { resolved, specs } = view;
    const fromSpec = specs.find(spec => spec.key === fromKey);
    const toSpec = specs.find(spec => spec.key === toKey);
    if (!fromSpec || !toSpec || fromSpec.locked || toSpec.locked) return null;
    const visible = new Set(resolved.visibleKeys);
    if (!visible.has(fromKey) || !visible.has(toKey)) return null;
    if (resolved.lockedKeys.includes(fromKey) || resolved.lockedKeys.includes(toKey)) return null;
    const fromFrozen = resolved.frozenKeys.includes(fromKey);
    const toFrozen = resolved.frozenKeys.includes(toKey);
    if (fromFrozen !== toFrozen) return null;
    return { fromKey, toKey };
  }, []);
  const onGridColumnProposeMove = useCallback((fromIndex: number, toIndex: number) => (
    resolveGridColumnMove(fromIndex, toIndex) !== null
  ), [resolveGridColumnMove]);
  const onGridColumnMoved = useCallback((fromIndex: number, toIndex: number) => {
    const move = resolveGridColumnMove(fromIndex, toIndex);
    if (!move) return;
    columnViewRef.current.reorderColumn?.(move.fromKey, move.toKey);
  }, [resolveGridColumnMove]);

  /* Roadmap 172 — display-only row filter. Every GRID callback indexes this
     list, so editing / copy / paste / delete / presence act on the visible
     rows; project data, the add row and the manager datalists keep using the
     full scene list. Cell values are matched as DISPLAYED (cast shows the
     member's name next to the Board ID). */
  const castNameById = useMemo(
    () => new Map((project.castMembers || []).map(m => [m.id, m.name])),
    [project.castMembers],
  );
  // Smart tags: the project's own I/E + D/N palette, cast/element database,
  // locations and any legacy scene values. Exact matches are whole words;
  // everything else stays substring (roadmap 172).
  const filterVocabulary = useMemo(() => sceneFilterVocabulary(project), [project]);
  const scenes = useMemo(() => filterGlideRows(allScenes, filterQuery, scene =>
    // EVERY scene field, not just the on-screen columns — hidden/custom
    // categories, script-page/sheet numbers and the scene location too; the
    // script fragment is excluded (roadmap 172).
    sceneFilterValues(scene as unknown as Record<string, unknown>, castNameById),
    { wholeWordTags: filterVocabulary },
  ), [allScenes, filterQuery, castNameById, filterVocabulary]);

  /** Whole-table copy (roadmap 403): current-view columns in view order, and
   *  every permitted data column (including personally hidden categories) in
   *  effective order, for the filtered/sorted scene list — never the canvas.
   *  Keys are real scene fields only: no row marker, no action/synthetic lane
   *  (Scene # copies the raw stored scene number, never the sheet row). */
  const copyLabelByKey = useMemo(() => new Map(allManagedColumns.map(c => [c.key, c.label])), [allManagedColumns]);
  const copyViewColumns = useMemo<TableCopyColumn[]>(
    () => breakdownCopyColumns(COLUMNS.map(c => c.key), key => copyLabelByKey.get(key) || key),
    [COLUMNS, copyLabelByKey],
  );
  const copyAllColumns = useMemo<TableCopyColumn[]>(() => {
    const orderedKeys = columnView.resolved.ordered.map(r => r.spec.key);
    const seen = new Set(orderedKeys);
    for (const col of allManagedColumns) {
      if (!seen.has(col.key)) { seen.add(col.key); orderedKeys.push(col.key); }
    }
    return breakdownCopyColumns(orderedKeys, key => copyLabelByKey.get(key) || key);
  }, [allManagedColumns, columnView.resolved.ordered, copyLabelByKey]);
  const copyFiltered = filterQuery.trim().length > 0;
  const copyInput = useMemo<TableCopyInput<Scene>>(() => ({
    rows: scenes,
    viewColumns: copyViewColumns,
    allColumns: copyAllColumns,
    getValue: (scene, key) => breakdownCopyValue(scene as unknown as Record<string, unknown>, key),
    filtered: copyFiltered,
    totalRowCount: allScenes.length,
  }), [scenes, copyViewColumns, copyAllColumns, copyFiltered, allScenes.length]);
  const copySummary = useMemo(() => summarizeTableCopy(copyInput), [copyInput]);

  useEffect(() => {
    localStorage.setItem(`lemon_schedule_glide_cols_${project.id}`, JSON.stringify(columnWidths));
  }, [project.id, columnWidths]);

  const onColumnResize = useCallback((_col: any, w: number, ci: number) => {
    const key = COLUMNSRef.current[ci]?.key;
    if (!key) return;
    const scale = fontSize / SS_FONT_SIZE_DEFAULT;
    setColumnWidth(key, Math.round(w / scale));
  }, [fontSize, setColumnWidth]);

  /** Trailing add row + row-creation actions exist only when the grid is
   *  writable (not connectivity/viewer-locked and not Select mode). */
  const canAppendRows = !locked && marqueeMode !== 'tool';
  const glideColumns: GridColumn[] = useMemo(() => {
    const scale = fontSize / SS_FONT_SIZE_DEFAULT;
    return COLUMNS.map(c => {
      const base = { title: c.label, width: Math.round(c.width * scale) };
      if (c.key === 'sceneNumber' && canAppendRows) {
        // The trailing row's add button lives on the Scene # column; clicking
        // it appends and opens this cell on the new row. Adding rows never
        // lives in an action lane (the add button would sit under the pointer
        // of a follow-up click).
        return { ...base, trailingRowOptions: { hint: 'Add' } } as GridColumn;
      }
      return base as GridColumn;
    });
  }, [COLUMNS, fontSize, canAppendRows]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; row: number; col?: number } | null>(null);
  const handleCopyTable = useCallback((scope: TableCopyScope) => {
    setContextMenu(null);
    void copyTableToClipboard(copyInput, scope);
  }, [copyInput]);
  /** Last row-marker click, to disambiguate Glide's time-based isDoubleClick (it
   *  flags two taps anywhere in the grid within ~1s as a double-click even on
   *  different cells, which would wrongly open the scene sheet). */
  const lastMarkerClickRef = useRef<{ col: number; row: number } | null>(null);
  /** Glide computes isTouch from pointerType === 'touch' only, so Apple Pencil
   *  (pointerType 'pen') arrives as a "mouse" click. Track the real pointer so
   *  pencil taps behave like finger taps. */
  const lastPointerRef = useRef<string>('touch');
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const { width: gridWidth, height: gridHeight, corners } = useGlideFill(gridContainerRef);
  const touchDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchDownCellRef = useRef<{ col: number; row: number } | null>(null);
  const lastTouchTapRef = useRef<{ time: number; col: number; row: number } | null>(null);
  useEffect(() => {
    // Touch/pen selection parity with mouse:
    // - Mouse drags anchor on the PRESSED cell (Glide calls handleSelect at
    //   pointerdown). Touch defers selection to release, so without help a
    //   finger drag would grow from the previous selection's anchor and a
    //   "tap" with slight movement would spawn a phantom range. Anchor
    //   current at the pressed cell ourselves — mouse parity, and it keeps
    //   double-tap edit working (Glide's activation check needs current).
    // - When Select mode is OFF, drop the anchor once the finger really
    //   moves (>5px = a drag, not a tap) so no range can be grown. Select
    //   mode's whole purpose is finger drag-selection, so the anchor stays.
    // - A second tap on the same cell within Glide's touch double-click
    //   window is an edit attempt: leave the anchor alone even if the press
    //   jiggles, or the activation check finds no current and double-tap
    //   never opens the editor.
    const isOnGrid = (t: EventTarget | null) => !!gridContainerRef.current?.contains(t as Node);
    const onDown = (e: PointerEvent) => {
      lastPointerRef.current = e.pointerType;
      if (!isTouchLike(e.pointerType) || !isOnGrid(e.target)) return;
      const loc = gridRef.current?.getMouseArgsForPosition(e.clientX, e.clientY, e)?.location;
      const col = loc?.[0] ?? -2;
      const row = loc?.[1] ?? -2;
      const isDataCell = col >= 1 && row >= 0 && row < scenesRef.current.length;
      touchDownCellRef.current = isDataCell ? { col, row } : null;
      const prevTap = lastTouchTapRef.current;
      const doubleTapAttempt = prevTap !== null && Date.now() - prevTap.time < 1000 && prevTap.col === col && prevTap.row === row;
      touchDownPosRef.current = doubleTapAttempt ? null : { x: e.clientX, y: e.clientY };
      if (isDataCell) {
        setGridSelection(prev => {
          const c = prev.current;
          if (c && c.cell[0] === col && c.cell[1] === row && c.range.width === 1 && c.range.height === 1) return prev;
          return { ...prev, current: { cell: [col, row], range: { x: col, y: row, width: 1, height: 1 }, rangeStack: [] } };
        });
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!isTouchLike(e.pointerType) || getMarqueeMode() === 'tool' || !isOnGrid(e.target)) return;
      const down = touchDownPosRef.current;
      if (!down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) return;
      touchDownPosRef.current = null;
      setGridSelection(prev => (prev.current !== undefined ? { ...prev, current: undefined } : prev));
    };
    const onUp = () => {
      touchDownPosRef.current = null;
      const cell = touchDownCellRef.current;
      touchDownCellRef.current = null;
      if (cell) lastTouchTapRef.current = { time: Date.now(), col: cell.col, row: cell.row };
    };
    const onCancel = () => {
      touchDownPosRef.current = null;
      touchDownCellRef.current = null;
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
    };
  }, []);

  // Select mode = frozen canvas: block wheel/trackpad scrolling over the grid
  // so the only thing a drag can do is select. (Touch pans are already
  // disabled by the wrapper's touchAction: none.)
  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (getMarqueeMode() !== 'tool') return;
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions);
  }, []);

  const [shiftHeld, setShiftHeld] = useState(false);
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftHeld(true); };
    const onUp = (e: KeyboardEvent) => { if (e.key === 'Shift') setShiftHeld(false); };
    const onBlur = () => setShiftHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  const [headerMenu, setHeaderMenu] = useState<BreakdownHeaderMenuState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ sceneId: string; sceneNumber: string } | null>(null);
  const [pendingCSVImport, setPendingCSVImport] = useState<{ result: ImportResult; fileName: string } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [columnManagerOpen, setColumnManagerOpen] = useState(false);
  const [gridSelection, setGridSelection] = useState<GridSelection>({
    columns: CompactSelection.empty(),
    rows: CompactSelection.empty(),
  });
  const [cellEditing, setCellEditing] = useState(false);
  const headerH = Math.round(36 * fontSize / SS_FONT_SIZE_DEFAULT);
  const scriptPane = useScriptPanePref('glide');
  // The pane follows the grid's active cell (first row of the selection).
  const activeRow = gridSelection.current?.cell?.[1];
  const activeSceneNumber = activeRow != null && activeRow >= 0 && activeRow < scenes.length ? scenes[activeRow].sceneNumber : undefined;
  // Peer selections (roadmap 234): this instance publishes its own selection
  // and paints the peers' ones via Glide's native highlight regions. Every
  // mounted instance does this with its own geometry, so a peer's selection
  // shows in the main grid AND in a popped-out/portalled one.
  const presenceRowKeys = useMemo(() => scenes.map(s => s.id), [scenes]);
  const presenceColKeys = useMemo(() => COLUMNS.map(c => c.key), [COLUMNS]);
  // Every logical available column (personally hidden ones included) so a
  // peer on a hidden column gets the quiet hidden-column hint, never a ring on
  // the neighbouring column.
  const presenceKnownColKeys = useMemo(
    () => [...new Set([...columnSpecs.map(spec => spec.key), ...COLUMNS.map(c => c.key)])],
    [columnSpecs, COLUMNS],
  );
  const { ranges: peerSelectionRanges, activities: peerSelectionActivities } = useGlidePeerSelection({
    scope: 'breakdown-glide',
    selection: gridSelection,
    rowKeys: presenceRowKeys,
    colKeys: presenceColKeys,
    knownColKeys: presenceKnownColKeys,
    editing: cellEditing,
  });
  const gridRef = useRef<DataEditorRef>(null);
  /** Shift+Enter quick-insert: move the selection onto the freshly inserted
   *  scene once its dispatch lands in the visible rows (same contract as
   *  InlineGlideTable's pending quick-add key). */
  const pendingAddedSceneRef = useRef<{ sceneId: string; col: number } | null>(null);
  const menusStateRef = useRef({ contextMenu, headerMenu, moreOpen });
  menusStateRef.current = { contextMenu, headerMenu, moreOpen };
  const escapeReturnRef = useRef(false);
  // Row-order identity: filter/delete/reorder must clear a stationary pointer's
  // hover so it never tints a different record at the same index.
  const rowOrderSignature = useMemo(() => scenes.map(s => s.id).join('\u0001'), [scenes]);
  const hoverState = useGlideHoverState({
    hoverMode,
    gridRef,
    rowCount: scenes.length,
    colCount: COLUMNS.length,
    rowSignature: rowOrderSignature,
  });
  // A dialog/menu over the grid must never leave a stale hover wash behind it.
  // Clear BOTH our host hover state and Glide's own hover-info/cursor state
  // (the pointer never moves away when an overlay opens under it).
  const clearHover = useCallback(() => {
    hoverState.clearHover();
    gridRef.current?.clearHover();
  }, [hoverState.clearHover]);
  useEffect(() => {
    clearHover();
  }, [contextMenu, headerMenu, moreOpen, columnManagerOpen, pendingCSVImport, deleteConfirm, clearHover]);
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
  // Escape closes a Breakdown menu and returns keyboard focus to the grid:
  // context menus get focus here directly; toolbar View/More menus would let
  // Radix restore focus to their trigger, so while an Escape close is settling
  // a capture-phase focusin on those triggers hands focus back to the grid
  // (normal click/item focus restoration to the trigger stays untouched). A
  // submenu consumes Escape first while its root stays open — the polling
  // check waits for the whole menu tree to finish closing.
  useEffect(() => {
    const doc = currentDocument;
    const TOOLBAR_MENU_TRIGGER =
      '[data-testid="breakdown-view-menu"] button, [data-presence-anchor="toolbar:glide:more"]';
    let escapeReturnTimer = 0;
    const clearEscapeReturn = () => {
      escapeReturnRef.current = false;
      if (escapeReturnTimer) { window.clearTimeout(escapeReturnTimer); escapeReturnTimer = 0; }
    };
    const menusOpen = () => {
      const m = menusStateRef.current;
      if (m.contextMenu || m.headerMenu || m.moreOpen) return true;
      return !!doc.querySelector(
        '[data-testid="breakdown-view-menu"] [data-state="open"], [data-presence-anchor="toolbar:glide:more"][data-state="open"]',
      );
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!escapeReturnRef.current) return;
      const target = e.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      if (!target.closest(TOOLBAR_MENU_TRIGGER)) return;
      gridRef.current?.focus();
    };
    const onPointerDown = () => clearEscapeReturn();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') {
        // A non-Escape key ends the post-Escape window (e.g. Enter on a row
        // keeps the normal trigger focus restoration).
        if (escapeReturnRef.current) clearEscapeReturn();
        return;
      }
      if (!menusOpen()) return;
      escapeReturnRef.current = true;
      if (escapeReturnTimer) window.clearTimeout(escapeReturnTimer);
      escapeReturnTimer = window.setTimeout(clearEscapeReturn, 1500);
      let tries = 0;
      const check = () => {
        if (menusOpen()) {
          tries += 1;
          if (tries <= 70) window.setTimeout(check, 16);
          return;
        }
        gridRef.current?.focus();
      };
      window.setTimeout(check, 0);
    };
    doc.addEventListener('focusin', onFocusIn, true);
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearEscapeReturn();
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown, true);
    };
  }, [currentDocument]);
  // The kit's GlideViewMenu (View menu + its Manage-columns dialog) owns its
  // open state and has no open callback, so clear the grid hover wash on any
  // interaction with the toolbar View menu wrapper. (A future kit
  // `onOpenChange` prop can replace this DOM capture.)
  useEffect(() => {
    const doc = currentDocument;
    const onViewMenuInteraction = (e: Event) => {
      const target = e.target as { closest?: (selector: string) => unknown } | null;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-testid="breakdown-view-menu"]')) clearHover();
    };
    doc.addEventListener('pointerdown', onViewMenuInteraction, true);
    doc.addEventListener('click', onViewMenuInteraction, true);
    doc.addEventListener('keydown', onViewMenuInteraction, true);
    return () => {
      doc.removeEventListener('pointerdown', onViewMenuInteraction, true);
      doc.removeEventListener('click', onViewMenuInteraction, true);
      doc.removeEventListener('keydown', onViewMenuInteraction, true);
    };
  }, [currentDocument, clearHover]);
  const portalRef = useRef<HTMLElement | null>(null);
  useEffect(() => { portalRef.current = portalTarget ?? document.getElementById('portal'); }, [portalTarget]);
  const gridPortalRef = useRef<HTMLElement | null>(null);
  useEffect(() => { gridPortalRef.current = portalTarget ? portalTarget.querySelector('#portal') : document.getElementById('portal'); }, [portalTarget]);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    if (!gridRef.current) return;
    const all: { cell: Item }[] = [];
    for (let r = 0; r < scenes.length + 1; r++)
      for (let c = 0; c < COLUMNS.length; c++)
        all.push({ cell: [c, r] });
    setTimeout(() => gridRef.current?.updateCells(all), 0);
  }, [scenes, COLUMNS, kbLocked]);

  // Shift+Enter quick-insert: land the selection on the new scene after the
  // dispatch updates visible rows. A filtered-out new scene clears the pending
  // target instead of jumping later when the filter changes.
  useEffect(() => {
    const pending = pendingAddedSceneRef.current;
    if (!pending) return;
    const row = scenes.findIndex(s => s.id === pending.sceneId);
    if (row < 0) {
      if (allScenes.some(s => s.id === pending.sceneId)) pendingAddedSceneRef.current = null;
      return;
    }
    pendingAddedSceneRef.current = null;
    const col = Math.max(0, Math.min(pending.col, COLUMNS.length - 1));
    const cell: Item = [col, row];
    setGridSelection({
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: { cell, range: { x: col, y: row, width: 1, height: 1 }, rangeStack: [] },
    });
    gridRef.current?.scrollTo?.(col, row);
  }, [scenes, allScenes, COLUMNS]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const setItems = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of allScenes) {
      const v = s.set.trim().toUpperCase();
      if (v) map.set(v, v);
    }
    for (const e of project.breakdownElements?.set || []) {
      const v = e.name.toUpperCase();
      if (v) map.set(v, v);
    }
    const boardIds = new Map<string, string>();
    for (const e of getCategoryElements(project, 'set')) {
      const id = boardIdOf(e, 'set');
      if (id) boardIds.set(e.name.toUpperCase(), id);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name, boardId: boardIds.get(id) }));
  }, [allScenes, project.breakdownElements, project]);

  const locationItems = useMemo(() => {
    const seen = new Set<string>();
    const out: { id: string; name: string }[] = [];
    for (const l of project.locations || []) {
      const name = resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng).trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ id: name, name });
    }
    for (const s of allScenes) {
      const name = String(s.location || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ id: name, name });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [project.locations, allScenes]);

  const castItems = useMemo(() => {
    const seen = new Set<string>();
    const items: { id: string; name: string; boardId?: string }[] = [];
    for (const e of project.castMembers || []) {
      if (e.id && !seen.has(e.id)) { items.push({ id: e.id, name: e.name, boardId: e.id }); seen.add(e.id); }
    }
    for (const sc of allScenes) {
      for (const v of (sc.cast || '').split(',').map(x => x.trim()).filter(Boolean)) {
        if (!seen.has(v)) { items.push({ id: v, name: '', boardId: v }); seen.add(v); }
      }
    }
    return items;
  }, [allScenes, project.castMembers]);

  const breakdownEditorItems = useMemo(() => {
    const map = new Map<string, { id: string; name: string; boardId?: string }[]>();
    for (const key of allBreakdownCategories) {
      map.set(key, getCategoryElements(project, key).map(e => ({ id: e.id, name: e.name, boardId: boardIdOf(e, key) })));
    }
    return map;
  }, [project, allBreakdownCategories]);

  const intExtOptions = useMemo(() =>
    project.colorPalette?.intExtOptions || ['INT', 'EXT', 'D/E', 'EXT/INT'],
  [project.colorPalette]);

  const dayNightOptions = useMemo(() =>
    project.colorPalette?.dayNightOptions || ['DAY', 'NIGHT', 'MORNING', 'EVENING'],
  [project.colorPalette]);

  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const allScenesRef = useRef(allScenes);
  allScenesRef.current = allScenes;
  /** Roadmap 364 — changed-cell flash. Local commits mark the exact cells they
   *  wrote; peer edits (room actions / S3.5 reloads) diff the visible rows. */
  const flashColKeys = useMemo(() => COLUMNS.map(c => c.key), [COLUMNS]);
  const { mark: markFlash, stamp: flashStamp, notifyLocal: notifyLocalFlash } = useGlideFlash({
    version: scenes,
    snapshot: () => scenesRef.current.map(s => ({
      key: s.id,
      values: Object.fromEntries(flashColKeys.map(key => [key, String((s as any)[key] ?? '')])),
    })),
    colKeys: flashColKeys,
    repaint: cells => gridRef.current?.updateCells(cells),
    toItem: (rowKey, colKey) => {
      const row = scenesRef.current.findIndex(s => s.id === rowKey);
      const col = COLUMNS.findIndex(c => c.key === colKey);
      return row >= 0 && col >= 0 ? [col, row] as Item : null;
    },
  });
  /** A grid row → the scene's index in the project (SceneSheet / pop-outs take
   *  the project index, never the filtered one). */
  const actualSceneIndex = useCallback((sceneId: string) =>
    allScenesRef.current.findIndex(s => s.id === sceneId), []);
  const openSheetAt = useCallback((gridRow: number) => {
    const scene = scenesRef.current[gridRow];
    if (!scene) return;
    const index = actualSceneIndex(scene.id);
    if (index >= 0) {
      clearHover();
      onOpenSheet?.(index);
    }
  }, [actualSceneIndex, onOpenSheet, clearHover]);
  const openSheetInPopoutAt = useCallback((gridRow: number) => {
    const scene = scenesRef.current[gridRow];
    if (!scene) return;
    const index = actualSceneIndex(scene.id);
    if (index >= 0) {
      clearHover();
      onOpenSheetInPopout?.(index);
    }
  }, [actualSceneIndex, onOpenSheetInPopout, clearHover]);
  /** Shift+double-click opens the sheet in a new window on desktop. */
  const openRowSheet = useCallback((gridRow: number) => {
    if (!IS_COARSE && shiftHeld) openSheetInPopoutAt(gridRow);
    else openSheetAt(gridRow);
  }, [shiftHeld, openSheetAt, openSheetInPopoutAt]);
  const readOnlyRef = useRef(locked);
  readOnlyRef.current = locked;
  const selectModeRef = useRef(false);
  selectModeRef.current = marqueeMode === 'tool';
  /** Deletes explicit scene ids as ONE undo entry (multi-scene deletes batch).
   *  Contextual delete/actions never bypass read-only/selection locks. */
  const performDeleteIds = useCallback((ids: string[], suppressWarning = false) => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return;
    notifyLocalFlash();
    if (unique.length > 1) dispatch({ type: 'BATCH_START' });
    for (const id of unique) dispatch({ type: 'DELETE_SCENE', payload: id });
    if (unique.length > 1) dispatch({ type: 'BATCH_COMMIT' });
    if (suppressWarning) suppressWarningFor24h('lemon_schedule_suppress_delete_warning');
  }, [dispatch, notifyLocalFlash]);
  /** Deletes one or more visible rows through the shared confirmation path
   *  (context menu, toolbar selection action and keyboard menu). */
  const requestDeleteRows = useCallback((rows: number[]) => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const valid = [...new Set(rows)]
      .filter(row => Number.isInteger(row) && row >= 0 && row < scenesRef.current.length)
      .sort((a, b) => a - b);
    if (valid.length === 0) return;
    const rowScenes = valid.map(row => scenesRef.current[row]);
    const ids = rowScenes.map(scene => scene.id);
    if (isWarningSuppressed('lemon_schedule_suppress_delete_warning')) {
      performDeleteIds(ids);
      return;
    }
    if (ids.length === 1) {
      setDeleteConfirm({
        sceneId: ids[0],
        sceneNumber: rowScenes[0].sceneNumber || String(valid[0] + 1),
      });
    } else {
      setDeleteConfirm({ sceneId: ids.join(','), sceneNumber: `${ids.length} scenes` });
    }
  }, [performDeleteIds]);
  const projectRef = useRef(project);
  projectRef.current = project;
  /** Pending single guarded edit's direct-cell exclusions. The guard's
   *  dispatch wrapper broadcasts the local signal right before the actual
   *  dispatch (which may wait on an async confirm), never before the prompt;
   *  cancel/reject clears it without notifying. */
  const guardFlashRef = useRef<readonly GlideFlashCell[] | null>(null);
  const guardedDispatch = useCallback((action: any) => {
    const exclude = guardFlashRef.current;
    if (exclude !== null) {
      guardFlashRef.current = null;
      notifyLocalFlash([...exclude]);
    }
    dispatch(action);
  }, [dispatch, notifyLocalFlash]);
  const linkGuard = useLinkedEditGuard(project.links, project.customCategories, guardedDispatch);
  const dialog = useDialog();
  const { trySetSceneNumber, modal: sceneNumberCollisionModal } = useSceneNumberCollisionGuard(dispatch, allScenes, notifyLocalFlash);
  const { queue } = useQueueCastNaming();
  const allBreakdownLabelsRef = useRef(allBreakdownLabels);
  allBreakdownLabelsRef.current = allBreakdownLabels;
  const gridSelectionRef = useRef(gridSelection);
  gridSelectionRef.current = gridSelection;
  const clearSelectionFromOutside = useCallback(() => {
    const sel = gridSelectionRef.current;
    if (!sel.current && sel.rows.length === 0 && sel.columns.length === 0) return;
    const empty = { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
    gridSelectionRef.current = empty;
    setGridSelection(empty);
    setContextMenu(null);
    setHeaderMenu(null);
  }, []);
  useGlideOutsideDeselect({
    rootRef: gridContainerRef,
    document: currentDocument,
    overlayOpen: cellEditing || !!contextMenu || !!headerMenu,
    onClear: clearSelectionFromOutside,
  });
  // Roadmap 401 — reconcile the local selection by stable scene/column key
  // when rows or columns change (reorder, scene delete, project category
  // visibility): surviving keys move; missing/deleted/hidden clears (never a
  // neighbour). The filter effect above still explicitly clears on query
  // change, preserving the existing filter contract.
  const prevSelectionLayoutRef = useRef<{ rowKeys: string[]; colKeys: string[] } | null>(null);
  const prevFilterQueryRef = useRef(filterQuery);
  /** Reconcile the local selection with the visible row/column keys. Called
   *  from the layout effect AND synchronously before clipboard/fill/paste so
   *  hiding the cursor column clears the target instead of retargeting. */
  const syncSelectionLayout = useCallback(() => {
    const prev = prevSelectionLayoutRef.current;
    const next = { rowKeys: [...presenceRowKeys], colKeys: [...presenceColKeys] };
    prevSelectionLayoutRef.current = next;
    // Row indices change with the filter — explicitly clear the selection
    // (before paint, clipboard actions and peer rebroadcast) instead of
    // leaving it pointing at different scenes.
    const filterChanged = prevFilterQueryRef.current !== filterQuery;
    prevFilterQueryRef.current = filterQuery;
    if (filterChanged) {
      const cleared = { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
      gridSelectionRef.current = cleared;
      setGridSelection(cleared);
      return;
    }
    if (!prev) return;
    const prevSig = `${prev.rowKeys.join('\u0001')}\u0002${prev.colKeys.join('\u0001')}`;
    const nextSig = `${next.rowKeys.join('\u0001')}\u0002${next.colKeys.join('\u0001')}`;
    if (prevSig === nextSig) return;
    const result = reconcileGlideSelection(gridSelectionRef.current, prev, next);
    if (!result.changed) return;
    const nextSel = result.selection ?? { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
    gridSelectionRef.current = nextSel;
    setGridSelection(nextSel);
  }, [presenceRowKeys, presenceColKeys, filterQuery]);
  useLayoutEffect(() => {
    syncSelectionLayout();
  }, [syncSelectionLayout]);

  // Presence (S3): expose this grid to the live-pointer system. The sender
  // maps a pointer to a cell (scene id + column key); the receiver maps that
  // cell back with its OWN scroll/column widths (`getBounds`) — never pixels.
  useEffect(() => {
    const scope: PresenceGridScope = {
      probe: (x, y) => {
        const args = gridRef.current?.getMouseArgsForPosition(x, y);
        if (!args || args.kind !== 'cell') return null;
        const [col, row] = args.location;
        const scene = scenesRef.current[row];
        const colDef = COLUMNSRef.current[col];
        if (!scene || !colDef) return null;
        const { x: bx, y: by, width: bw, height: bh } = args.bounds;
        const fx = bw > 0 ? Math.min(Math.max((x - bx) / bw, 0), 1) : 0.5;
        const fy = bh > 0 ? Math.min(Math.max((y - by) / bh, 0), 1) : 0.5;
        return { rowKey: scene.id, colKey: colDef.key, rowIndex: row, colIndex: col, fx, fy };
      },
      locate: ({ rowKey, colKey }) => {
        const rows = scenesRef.current;
        const cols = COLUMNSRef.current;
        if (rows.length === 0 || cols.length === 0) return null;
        // Exact stable keys only — filtered/deleted row or hidden column hides
        // the pointer (hide-don't-fake, roadmap 401) instead of landing on a
        // neighbouring cell.
        const ri = resolveKeyIndex(rows.map(s => s.id), rowKey);
        const ci = resolveKeyIndex(cols.map(c => c.key), colKey);
        if (ri == null || ci == null) return null;
        const rect = gridRef.current?.getBounds(ci, ri);
        if (!rect) return null;
        // A cell scrolled out of the grid's own visible area (e.g. under the
        // sticky header / off the frozen column) must NOT paint a pointer over
        // unrelated chrome — hide it (user decision: hide off-screen).
        const container = gridContainerRef.current;
        if (container) {
          const cb = container.getBoundingClientRect();
          const overlapX = Math.min(rect.x + rect.width, cb.right) - Math.max(rect.x, cb.left);
          const overlapY = Math.min(rect.y + rect.height, cb.bottom) - Math.max(rect.y, cb.top);
          if (overlapX < 6 || overlapY < 6) return null;
        }
        return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
      },
    };
    return registerPresenceGridScope('breakdown-glide', scope);
  }, []);

  // Follow completeness (roadmap 229, docs/PRESENCE.md): mirror the grid
  // scroll — the first visible cell (scene id + column key, never pixels).
  // Your own scroll never ends follow (user decision 2026-10-12).
  const glideAnchorRef = useRef<{ rowKey: string; colKey: string } | null>(null);
  const presenceScroll = usePresenceScrollSurface({
    surface: 'glide',
    sample: () => (glideAnchorRef.current
      ? { key: `${glideAnchorRef.current.rowKey}|${glideAnchorRef.current.colKey}`, off: 0 }
      : null),
    apply: (sample) => {
      const [rowKey, colKey] = sample.key.split('|');
      const rows = scenesRef.current;
      const cols = COLUMNSRef.current;
      const ri = resolveKeyIndex(rows.map(s => s.id), rowKey);
      if (ri == null || !gridRef.current) return;
      // Follow never mutates the personal layout: if the leader's column is
      // hidden locally the row still scrolls and the column clamps to the
      // nearest visible column in canonical order (first visible fallback).
      const ci = resolveFollowColumnIndex(
        cols.map(c => c.key),
        colKey,
        allLogicalColumnKeysRef.current,
      );
      if (ci == null) return;
      gridRef.current.scrollTo(ci, ri, 'both', 0, 0, { vAlign: 'start', hAlign: 'start' });
    },
  });

  /* Creates the elements a committed entity value references but that don't
     exist yet — the SAME seam the add row and paste-created rows use, so a
     cast NAME can never land in a brand-new row unguarded (the naming modal
     fires for every Glide path). */
  const ensureElements = useCallback((colKey: string, value: string) => {
    if (colKey === 'cast' || allBreakdownCategories.includes(colKey)) {
      addNewElements(
        dispatch,
        queue,
        colKey,
        value,
        getCategoryElements(projectRef.current, colKey),
        projectRef.current.customCategories,
      );
    }
  }, [allBreakdownCategories, dispatch, queue]);

  const isGuardedColumn = useCallback((colKey: string) =>
    colKey === 'cast' || allBreakdownCategories.includes(colKey),
  [allBreakdownCategories]);

  /** Normalized scene field updates for one committed column value (page
   *  counts, script-day digits, uppercase sets). */
  const sceneUpdatesFor = useCallback((colKey: string, newVal: string): Record<string, any> => {
    const updates: any = { [colKey]: newVal };
    if (colKey === 'pageCount') {
      if (newVal === '') { updates.pageCount = ''; updates.pageCountDecimal = 0; }
      else { const decimal = parsePageCount(newVal); updates.pageCountDecimal = decimal; updates.pageCount = formatPageCount(decimal); }
    } else if (colKey === 'scriptDay') {
      updates.scriptDay = newVal.replace(/[^0-9]/g, '');
    } else if (colKey === 'set') {
      updates.set = newVal.toUpperCase();
    }
    return updates;
  }, []);

  const isEntityCol = useCallback((key: string) =>
    key === 'cast' || key === 'set' || key === 'location' || key === 'intExt' || key === 'dayNight' || allBreakdownCategories.includes(key),
  [allBreakdownCategories]);
  const isEntityColRef = useRef(isEntityCol);
  isEntityColRef.current = isEntityCol;
  /** Per-cell write gate for Delete/Cut/Paste/Clear: respects connectivity/
   *  viewer lock, Select mode and the keyboard-off coarse lock (text cells
   *  read-only, entity pickers still editable) — never a parallel write path. */
  const isColumnWritable = useCallback((colKey: string): boolean => {
    if (readOnlyRef.current || selectModeRef.current) return false;
    if (kbLockedRef.current && !isEntityColRef.current(colKey)) return false;
    return true;
  }, []);

  /**
   * Applies many scene edits as ONE undo entry. Guarded element columns
   * (cast + breakdown categories) pre-collect every linked-anchor removal for
   * the WHOLE operation with `collectRemovals`, show ONE confirm, then apply
   * every edit (cascade inline) inside a single BATCH_START/BATCH_COMMIT —
   * never a per-cell guard dialog after the batch committed. Cancel leaves
   * every cell/row untouched; mixed plain/guarded cells and pasted new rows
   * share the same batch. Returns false when cancelled or nothing was applied.
   */
  const applyBulkEdits = useCallback(async (
    edits: BulkSceneEdit[],
    opts?: {
      newScenes?: Scene[];
      beforeCommit?: () => Promise<void> | void;
      /** Direct-cell flash + local derived arm, run right before the batch
       *  dispatches (so the next rows render can diff). */
      flash?: () => void;
    },
  ): Promise<boolean> => {
    if (readOnlyRef.current || selectModeRef.current) return false;
    const writableEdits = edits.filter(edit => isColumnWritable(edit.colKey));
    const writableNewScenes = kbLockedRef.current ? [] : (opts?.newScenes ?? []);
    if (writableEdits.length === 0 && writableNewScenes.length === 0) return false;

    type Group = { scene: Scene; edits: BulkSceneEdit[]; guarded: boolean };
    const groups = new Map<string, Group>();
    for (const edit of writableEdits) {
      let group = groups.get(edit.scene.id);
      if (!group) {
        group = { scene: edit.scene, edits: [], guarded: false };
        groups.set(edit.scene.id, group);
      }
      group.edits.push(edit);
      if (isGuardedColumn(edit.colKey)) group.guarded = true;
    }
    const updatesForGroup = (group: Group): Record<string, any> => {
      const updates: Record<string, any> = {};
      for (const edit of group.edits) Object.assign(updates, sceneUpdatesFor(edit.colKey, edit.val));
      return updates;
    };
    const previews: SceneEditPreview[] = [];
    for (const group of groups.values()) {
      if (!group.guarded) continue;
      previews.push({ scene: group.scene, updates: updatesForGroup(group) });
    }
    const cascadeNotes = previews.length > 0 ? linkGuard.collectRemovals(previews) : [];
    if (cascadeNotes.length > 0) {
      const ok = await dialog.confirm({
        title: 'Remove linked elements?',
        message: `Removing these anchors will also remove their linked elements: ${cascadeNotes.join('; ')}. The linked elements will be removed from the selected scenes too.`,
        danger: true,
      });
      if (!ok) return false;
    }
    if (opts?.beforeCommit) await opts.beforeCommit();
    opts?.flash?.();

    dispatch({ type: 'BATCH_START' });
    for (const scene of writableNewScenes) {
      /* A pasted row is a NEW row: its entity cells get the same
         create-missing-elements pass as an edit (cast → member + naming
         modal), never a raw name in scene.cast. */
      for (const c of COLUMNS) {
        ensureElements(c.key, String((scene as any)[c.key] ?? ''));
      }
      dispatch({ type: 'ADD_SCENE', payload: scene });
    }
    for (const group of groups.values()) {
      const updates = updatesForGroup(group);
      for (const edit of group.edits) {
        if (!isGuardedColumn(edit.colKey)) continue;
        const value = updates[edit.colKey];
        ensureElements(edit.colKey, String(value ?? edit.val));
      }
      if (group.guarded) {
        // cascadeRemovals makes the guard dispatch synchronously here instead
        // of opening its own dialog after the batch; removals were confirmed
        // once above for the whole operation.
        void linkGuard.tryCommitSceneEdit(group.scene, updates, { cascadeRemovals: true });
      } else {
        dispatch({ type: 'UPDATE_SCENE', payload: { id: group.scene.id, ...updates } });
      }
    }
    dispatch({ type: 'BATCH_COMMIT' });
    return true;
  }, [COLUMNS, dispatch, dialog, ensureElements, isColumnWritable, isGuardedColumn, linkGuard, sceneUpdatesFor]);

  const commitEdit = useCallback((
    sceneId: string,
    colKey: string,
    newVal: string,
    opts?: { cascadeRemovals?: boolean; notify?: readonly GlideFlashCell[] },
  ) => {
    const currentProject = projectRef.current;
    const updates = sceneUpdatesFor(colKey, newVal);
    if (isGuardedColumn(colKey)) {
      ensureElements(colKey, newVal);
      const scene = currentProject.scenes.find((s: Scene) => s.id === sceneId);
      if (scene) {
        const notify = opts?.notify;
        if (notify) guardFlashRef.current = notify;
        const guardOpts = opts?.cascadeRemovals ? { cascadeRemovals: true } : undefined;
        void linkGuard.tryCommitSceneEdit(scene, { [colKey]: updates[colKey] }, guardOpts).then(ok => {
          // A cancelled/rejected confirm never dispatches: drop the pending
          // exclusions so they cannot leak into a later guarded dispatch.
          if (!ok && notify && guardFlashRef.current === notify) guardFlashRef.current = null;
        }, () => {
          if (notify && guardFlashRef.current === notify) guardFlashRef.current = null;
        });
      }
      return;
    }
    if (opts?.notify) notifyLocalFlash(opts.notify);
    dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, ...updates } });
  }, [dispatch, sceneUpdatesFor, isGuardedColumn, linkGuard, queue, ensureElements, notifyLocalFlash]);

  /** Single-cell edit: no direct flash (typing needs no echo), but arm derived
   *  cells on every grid with this direct cell excluded here. Guarded columns
   *  defer the signal until the guard actually dispatches (confirm-accepted). */
  const commitSingleEdit = useCallback((sceneId: string, colKey: string, newVal: string) => {
    commitEdit(sceneId, colKey, newVal, { notify: [{ rowKey: sceneId, colKey }] });
  }, [commitEdit]);

  const getSceneValue = useCallback((scene: Scene, colKey: string): string => {
    if (colKey === 'intExt' || colKey === 'dayNight') return (scene as any)[colKey] || '';
    return String((scene as any)[colKey] ?? '');
  }, []);

  const getCellContent = useCallback(([col, row]: Item): GridCell => {
    const scene = scenesRef.current[row];
    // Select mode = selection only: lock every cell so no overlay editor can
    // open (double-tap, Enter, editOnType) and paste has no writable target.
    const selectLock = marqueeMode === 'tool';
    const colDef = COLUMNS[col];
    if (!scene) {
      // The trailing add row is painted by Glide (it is NOT a data cell).
      return stampGlideCellRole({ kind: GridCellKind.Text, data: '', displayData: '', allowOverlay: false, readonly: true, style: 'faded', glideRole: 'read-only' } as GridCell, { columnEditable: false, gridReadOnly: true });
    }
    if (!colDef) return stampGlideCellRole(textCell('', { readonly: true }), { columnEditable: false, gridReadOnly: true });
    const colKey = colDef.key;
    const val = getSceneValue(scene, colKey);
    const hovered = hoverState.isHovered(col, row);
    const hoverPalette = GLIDE_HOVER_COLORS.light;
    const gridLocked = selectLock || locked;
    // Roadmap 364: a freshly changed cell carries Glide's `lastUpdated` stamp
    // while the fade runs; the cell's own theme/flags stay untouched.
    const withFlash = (cell: GridCell): GridCell => {
      const stamp = flashStamp(scene.id, colKey);
      return stamp === undefined ? cell : { ...cell, lastUpdated: stamp };
    };
    if (colKey === 'cast') {
      const members = projectRef.current.castMembers || [];
      const displayValue = val
        ? val.split(',').map((id: string) => {
            const trimmed = id.trim();
            if (!trimmed) return '';
            const member = members.find((m: any) => m.id === trimmed);
            return member ? `${member.id}. ${member.name || trimmed}` : trimmed;
          }).filter(Boolean).join(', ')
        : '';
      const castCell = applyGlideHoverTint(
        textCell(val, selectLock || locked ? { displayData: displayValue, readonly: true, allowOverlay: false } : { displayData: displayValue }),
        hovered,
        selectLock || locked ? hoverPalette.readonly : hoverPalette.editable,
      );
      return withFlash(stampGlideCellRole(castCell, {
        columnEditable: !(selectLock || locked),
        gridReadOnly: selectLock || locked,
      }));
    }
    const lockedCell = selectLock || locked || (kbLocked && !isEntityCol(colKey));
    const cellOpts: Partial<{ readonly: boolean; allowOverlay: boolean; allowWrapping: boolean }> = {};
    if (lockedCell) { cellOpts.readonly = true; cellOpts.allowOverlay = false; }
    if (wrapDescriptions && colKey === 'description') cellOpts.allowWrapping = true;
    const cell = applyGlideHoverTint(
      textCell(val, cellOpts),
      hovered,
      lockedCell ? hoverPalette.readonly : hoverPalette.editable,
    );
    return withFlash(stampGlideCellRole(cell, {
      columnEditable: !(selectLock || locked),
      gridReadOnly: selectLock || locked,
    }));
  }, [COLUMNS, getSceneValue, isEntityCol, kbLocked, marqueeMode, locked, flashStamp, hoverState.isHovered, wrapDescriptions]);

  const dedupeCellCommit = useDedupeCellCommit();

  const onCellEdited = useCallback(([col, row]: Item, newValue: EditableGridCell) => {
    // Connectivity/viewer lock + Select mode + kb-locked text cells: a cell
    // edit commit is a no-op (Glide can still deliver a pending editor commit
    // after the lock flipped).
    if (readOnlyRef.current || selectModeRef.current) return;
    // The trailing add row is Glide's phantom row: its append creates the
    // scene through `onRowAppended`, then the editor lands on the NEW row.
    if (row >= scenesRef.current.length) return;
    const scene = scenesRef.current[row];
    if (!scene) return;
    const colDef = COLUMNS[col];
    if (!colDef || colDef.key === 'actions') return;
    if (!isColumnWritable(colDef.key)) return;
    if (newValue.kind === GridCellKind.Text) {
      if (colDef.key === 'sceneNumber') {
        // The collision guard notifies only when it actually dispatches (free
        // number now or accepted swap), excluding both directly edited cells.
        trySetSceneNumber(scene, newValue.data);
        return;
      }
      // Glide fires onCellEdited twice per overlay commit (the editor's own
      // commit + the overlay close). Editing a row is idempotent, but with the
      // range confirm (roadmap 144) a duplicate fire AFTER a cancel re-reads a
      // stale value and re-opens the dialog — dedupe existing-row commits too.
      if (!dedupeCellCommit(`${row}:${colDef.key}:${newValue.data}`)) return;
      // A commit that only re-states the cell's stored value is a no-op — never
      // start a range fill (or the confirm) for it.
      const normalized = colDef.key === 'set' ? newValue.data.toUpperCase() : newValue.data;
      const storedNow = String((scene as any)[colDef.key] ?? '');
      if (storedNow === normalized) return;
      // Range fill (roadmap 139/144): a single edit committed while a multi-cell
      // selection is active writes that value down the SAME column — VERTICAL
      // only. The columns are different kinds, so an entity value (Set, Cast, a
      // category) never leaks sideways into I/E or Description.
      const range = gridSelectionRef.current?.current?.range;
      if (range && range.height > 1 && col >= range.x && col < range.x + range.width) {
        const fillRows: number[] = [];
        for (let r = range.y; r < range.y + range.height; r++) {
          if (r < scenesRef.current.length) fillRows.push(r);
        }
        if (fillRows.length > 1) {
          const run = (cascadeRemovals = false) => {
            // Mark (which broadcasts the local diff) BEFORE the commit renders.
            markFlash(
              fillRows.map(r => ({ rowKey: scenesRef.current[r].id, colKey: colDef.key })),
              fillRows.map(r => ({ cell: [col, r] as Item })),
            );
            dispatch({ type: 'BATCH_START' });
            for (const r of fillRows) {
              commitEdit(scenesRef.current[r].id, colDef.key, newValue.data, cascadeRemovals ? { cascadeRemovals: true } : undefined);
            }
            dispatch({ type: 'BATCH_COMMIT' });
          };
          // A multi-value column (a comma list per scene) replaces every
          // selected scene's list — confirm before nuking them. Cancel keeps the
          // edit on just the cell you changed.
          const guarded = colDef.key === 'cast' || allBreakdownCategories.includes(colDef.key);
          const isMulti = guarded && isMultiValue(colDef.key, project.customCategories);
          // Element links (roadmap 44/180): anchors this fill removes would
          // cascade their linked elements out. Preview the WHOLE selection once
          // and fold it into the same confirm, then run the batch with the
          // cascade inline — one prompt and one undo entry, instead of the
          // guard's per-row dialog dispatching outside the batch.
          const cascadeNotes = guarded
            ? linkGuard.collectRemovals(fillRows.map(r => ({ scene: scenesRef.current[r], updates: { [colDef.key]: newValue.data } })))
            : [];
          const cascadeNote = cascadeNotes.length > 0
            ? ` Linked elements will also be removed: ${cascadeNotes.join('; ')}.`
            : '';
          if (isMulti) {
            void dialog.confirm({
              title: `Replace ${colDef.label} in ${fillRows.length} scenes?`,
              message: `This replaces the existing ${colDef.label} in ${fillRows.length} scenes with “${newValue.data}”.${cascadeNote}`,
              danger: true,
            }).then(ok => { if (ok) run(cascadeNotes.length > 0); else commitSingleEdit(scene.id, colDef.key, newValue.data); });
          } else if (cascadeNotes.length > 0) {
            void dialog.confirm({
              title: 'Remove linked elements?',
              message: `Removing these anchors will also remove their linked elements: ${cascadeNotes.join('; ')}. The linked elements will be removed from the selected scenes too.`,
              danger: true,
            }).then(ok => { if (ok) run(true); else commitSingleEdit(scene.id, colDef.key, newValue.data); });
          } else {
            run();
          }
          return;
        }
      }
      commitSingleEdit(scene.id, colDef.key, newValue.data);
    }
  }, [COLUMNS, dispatch, commitEdit, commitSingleEdit, dedupeCellCommit, trySetSceneNumber, allBreakdownCategories, project.customCategories, dialog, linkGuard, ensureElements, markFlash]);

  const glideEditors = useMemo<Record<string, GlideColumnEditor>>(() => {
    const anchoredByCategory = new Map<string, Set<string>>();
    for (const cat of new Set((project.links || []).map(l => l.anchorCategory))) {
      anchoredByCategory.set(cat, anchoredKeysFor(project.links, cat));
    }
    const anchored = (cat: string) => anchoredByCategory.get(cat);
    const editors: Record<string, GlideColumnEditor> = {
      intExt: { kind: 'entity', mode: 'single', displayMode: 'name', items: intExtOptions.map(v => ({ id: v, name: v })), placeholder: 'INT, EXT, D/E...', keepAlphabetical: true, allowFreeText: false },
      dayNight: { kind: 'entity', mode: 'single', displayMode: 'name', items: dayNightOptions.map(v => ({ id: v, name: v })), placeholder: 'DAY, NIGHT, MORNING...', keepAlphabetical: true, allowFreeText: false },
      set: { kind: 'entity', mode: 'single', uppercase: true, sortItems: sortByBoardId, items: setItems, placeholder: 'Set', anchoredKeys: anchored('set') },
      location: { kind: 'entity', mode: 'single', keepAlphabetical: true, items: locationItems, placeholder: 'Location' },
      cast: {
        kind: 'entity', mode: 'multi', displayMode: 'id', items: castItems, placeholder: 'Cast', anchoredKeys: anchored('cast'), sortItems: sortByBoardId,
        renderItem: (item: any, _sel: any) => (<><span className="text-[color:var(--ui-text-faint)] shrink-0">{item.id}.</span><span className="truncate flex-1">{item.name && item.name !== item.id ? item.name : '\u2014'}</span></>),
      },
    };
    for (const cat of allBreakdownCategories) {
      if (cat === 'set' || cat === 'cast') continue;
      editors[cat] = {
        kind: 'entity',
        mode: isMultiValue(cat, project.customCategories) ? 'multi' : 'single',
        items: breakdownEditorItems.get(cat) || [],
        placeholder: allBreakdownLabels[cat] || cat,
        anchoredKeys: anchored(cat),
        sortItems: sortByBoardId,
      };
    }
    return editors;
  }, [intExtOptions, dayNightOptions, setItems, locationItems, castItems, allBreakdownCategories, allBreakdownLabels, project.customCategories, project.links, breakdownEditorItems]);

  // ONE stable provideEditor for the grid's lifetime — the current config
  // travels through a ref, so re-renders can never recreate the editor
  // components and remount an open overlay (in-progress typing survives).
  const editorOptsRef = useRef<GlideEditorOptions | null>(null);
  editorOptsRef.current = {
    readOnlyRef,
    columns: COLUMNS,
    getValue: (row: number, colKey: string) => String(scenesRef.current[row]?.[colKey] ?? ''),
    editors: glideEditors,
    portalRef,
  };
  const provideEditor = useMemo(() => createGlideCellEditor(() => editorOptsRef.current), []);

  const onDelete = useCallback((sel: GridSelection): boolean => {
    // Connectivity/viewer lock + Select mode: Delete/Backspace must be a no-op.
    // DataGrid invokes host onDelete even on read-only cells, so gate HERE
    // before any commitEdit can dispatch a scene edit.
    if (readOnlyRef.current || selectModeRef.current) return false;
    // Column-only selection must never become a sheet-wide cell delete.
    if (sel.columns.length > 0) return false;
    if (!sel.current) return false;
    const { range } = sel.current;
    const planned: { row: number; col: number; sceneId: string; colKey: string }[] = [];
    for (let r = range.y; r < range.y + range.height; r++) {
      if (r >= scenesRef.current.length) continue;
      for (let c = range.x; c < range.x + range.width; c++) {
        const colDef = COLUMNS[c];
        if (!colDef) continue;
        if (!isColumnWritable(colDef.key)) continue;
        planned.push({ row: r, col: c, sceneId: scenesRef.current[r].id, colKey: colDef.key });
      }
    }
    if (planned.length === 0) return false;
    const edits: BulkSceneEdit[] = planned.map(plan => ({
      scene: scenesRef.current[plan.row],
      colKey: plan.colKey,
      val: '',
    }));
    void applyBulkEdits(edits, {
      flash: () => {
        const damageList = planned.map(plan => ({ cell: [plan.col, plan.row] as Item }));
        const flashCells = planned.map(plan => ({ rowKey: plan.sceneId, colKey: plan.colKey }));
        markFlash(flashCells, damageList);
      },
    });
    return false;
  }, [COLUMNS, applyBulkEdits, markFlash, isColumnWritable]);

  const handlePaste = useCallback((target: Item, values: readonly (readonly string[])[]): boolean => {
    // Select mode / locked projects claim the paste but do nothing.
    if (readOnlyRef.current || selectModeRef.current) return true;
    syncSelectionLayout();
    const currentScenes = scenesRef.current;
    const sel = gridSelectionRef.current?.current?.range;
    const { editRows, newScenes } = planPaste(target, values, currentScenes, COLUMNS, sel);
    // Per-cell editability gate (kbLocked text cells stay locked; entity
    // pickers keep working). A locked/kbLocked paste never writes a text cell.
    const writableEditRows = editRows.filter(edit => isColumnWritable(edit.colKey));
    const writableNewScenes = kbLockedRef.current ? [] : newScenes;

    if (writableEditRows.length === 0 && writableNewScenes.length === 0) return true;

    const edits: BulkSceneEdit[] = writableEditRows.map(edit => ({
      scene: currentScenes[edit.row],
      colKey: edit.colKey,
      val: edit.val,
    }));
    void applyBulkEdits(edits, {
      newScenes: writableNewScenes,
      flash: () => {
        const damageList: { cell: Item }[] = [];
        const flashCells: { rowKey: string; colKey: string }[] = [];
        for (const edit of writableEditRows) {
          for (let c = 0; c < COLUMNS.length; c++) {
            if (COLUMNS[c].key === edit.colKey) {
              damageList.push({ cell: [c, edit.row] });
              flashCells.push({ rowKey: currentScenes[edit.row].id, colKey: edit.colKey });
              break;
            }
          }
        }
        // New rows are appended: flash every pasted cell on them too (skip while a
        // row filter is active — the new row may not be on screen and the visible
        // index would point at a different scene).
        if (scenesRef.current.length === allScenesRef.current.length) {
          for (let i = 0; i < writableNewScenes.length; i++) {
            for (let c = 0; c < COLUMNS.length; c++) {
              damageList.push({ cell: [c, currentScenes.length + i] });
              flashCells.push({ rowKey: writableNewScenes[i].id, colKey: COLUMNS[c].key });
            }
          }
        }
        markFlash(flashCells, damageList);
      },
    });
    return false;
  }, [COLUMNS, applyBulkEdits, markFlash, syncSelectionLayout, isColumnWritable]);

  const addScene = useCallback(() => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const all = allScenesRef.current;
    const prev = all[all.length - 1];
    const nextNum = prev ? getNextSceneNumber(prev.sceneNumber) : '1';
    notifyLocalFlash();
    dispatch({ type: 'ADD_SCENE', payload: createBlankScene({ sceneNumber: nextNum, containerId: null } as any) });
  }, [dispatch, notifyLocalFlash]);
  const insertSceneAt = useCallback((gridIndex: number): string | null => {
    if (readOnlyRef.current || selectModeRef.current) return null;
    // Insert BEFORE the visible row at `gridIndex` (Below passes +1). Map the
    // anchor back to the project list so a filtered view inserts in the right
    // place; past the last visible row appends.
    const visible = scenesRef.current;
    const anchor = gridIndex < visible.length ? visible[gridIndex] : null;
    const all = allScenesRef.current;
    const found = anchor ? all.findIndex(s => s.id === anchor.id) : all.length;
    const at = found < 0 ? all.length : found;
    const prev = all[at - 1];
    const nextNum = prev ? getNextSceneNumber(prev.sceneNumber) : '1';
    const newScene: Scene = createBlankScene({ sceneNumber: nextNum } as any);
    notifyLocalFlash();
    dispatch({ type: 'INSERT_SCENE_AT', payload: { index: at, scene: newScene } });
    return newScene.id;
  }, [dispatch, notifyLocalFlash]);

  const duplicateSceneAt = useCallback((gridIndex: number) => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const original = scenes[gridIndex];
    if (!original) return;
    const actual = allScenes.findIndex(s => s.id === original.id);
    requestSceneDuplicate({ scene: original, onConfirm: (duplicate) => {
      if (readOnlyRef.current || selectModeRef.current) return;
      notifyLocalFlash();
      dispatch({ type: 'INSERT_SCENE_AT', payload: { index: actual >= 0 ? actual + 1 : allScenes.length, scene: duplicate } });
    } });
  }, [dispatch, scenes, allScenes, requestSceneDuplicate, notifyLocalFlash]);

  const getEffectiveRange = useCallback((): { x: number; y: number; width: number; height: number } | null => {
    syncSelectionLayout();
    return effectiveGridRange(gridSelectionRef.current, scenes.length, COLUMNS.length);
  }, [syncSelectionLayout, scenes.length, COLUMNS.length]);

  const handleCopy = useCallback(async () => {
    const range = getEffectiveRange();
    if (!range) return;
    const { x, y, width, height } = range;
    const text = buildCopyText(scenes, COLUMNS, { x, y, width, height });
    if (text.length > 0) await clipboardWrite(text);
    setContextMenu(null);
  }, [scenes, COLUMNS, getEffectiveRange]);

  const handleCut = useCallback(async () => {
    if (readOnlyRef.current || selectModeRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    const { x, y, width, height } = range;
    const { text, committers } = buildCutPlan(scenes, COLUMNS, { x, y, width, height });
    const writableCommitters = committers.filter(c => isColumnWritable(c.colKey));
    setContextMenu(null);
    if (text.length === 0 || writableCommitters.length === 0) return;
    const edits: BulkSceneEdit[] = writableCommitters.map(c => ({
      scene: scenes[c.row],
      colKey: c.colKey,
      val: '',
    }));
    const applied = await applyBulkEdits(edits, {
      // Write the clipboard only after any linked-removal confirm so a
      // cancelled cut leaves both cells and clipboard unchanged.
      beforeCommit: () => clipboardWrite(text),
      flash: () => {
        const items = writableCommitters.map(c => {
          const colIndex = COLUMNS.findIndex(col => col.key === c.colKey);
          return { cell: [Math.max(0, colIndex), c.row] as Item };
        });
        markFlash(writableCommitters.map(c => ({ rowKey: scenes[c.row].id, colKey: c.colKey })), items);
      },
    });
    if (!applied) return;
  }, [scenes, COLUMNS, applyBulkEdits, getEffectiveRange, markFlash, isColumnWritable]);

  const getPasteTarget = useCallback((): Item | null => {
    syncSelectionLayout();
    const sel = gridSelectionRef.current;
    let cell = sel.current?.cell;
    if (!cell && sel.rows.length > 0) {
      for (let i = 0; i < scenesRef.current.length; i++) {
        if (sel.rows.hasIndex(i)) { cell = [0, i] as Item; break; }
      }
    }
    return cell ?? null;
  }, [syncSelectionLayout]);

  const pasteTextAtSelection = useCallback((text: string) => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const cell = getPasteTarget();
    if (!cell) return;
    handlePaste(cell, parseGlideClipboardTSV(text));
  }, [getPasteTarget, handlePaste]);

  const handlePasteFromMenu = useCallback(async () => {
    const text = await clipboardRead();
    if (!text) return;
    pasteTextAtSelection(text);
    setContextMenu(null);
  }, [pasteTextAtSelection]);

  const handlePasteToAddRow = useCallback(async () => {
    const text = await clipboardRead();
    if (!text) return;
    handlePaste([0, scenesRef.current.length] as Item, parseGlideClipboardTSV(text));
    setContextMenu(null);
  }, [handlePaste]);

  const handlePasteAtRow = useCallback(async (row: number) => {
    const text = await clipboardRead();
    if (!text) return;
    handlePaste([0, row] as Item, parseGlideClipboardTSV(text));
    setContextMenu(null);
  }, [handlePaste]);

  const handleClear = useCallback(() => {
    if (readOnlyRef.current || selectModeRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    const { x, y, width, height } = range;
    const currentScenes = scenesRef.current;
    const planned: { row: number; col: number; sceneId: string; key: string }[] = [];
    for (let r = y; r < y + height; r++) {
      if (r >= currentScenes.length) continue;
      for (let c = x; c < x + width; c++) {
        const key = COLUMNS[c]?.key;
        if (!key || !isColumnWritable(key)) continue;
        planned.push({ row: r, col: c, sceneId: currentScenes[r].id, key });
      }
    }
    setContextMenu(null);
    if (planned.length === 0) return;
    const edits: BulkSceneEdit[] = planned.map(plan => ({
      scene: currentScenes[plan.row],
      colKey: plan.key,
      val: '',
    }));
    void applyBulkEdits(edits, {
      flash: () => {
        const damageList = planned.map(plan => ({ cell: [plan.col, plan.row] as Item }));
        const flashCells = planned.map(plan => ({ rowKey: plan.sceneId, colKey: plan.key }));
        markFlash(flashCells, damageList);
      },
    });
  }, [COLUMNS, applyBulkEdits, getEffectiveRange, markFlash, isColumnWritable]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isImeConfirm(e) && !readOnlyRef.current && !selectModeRef.current) {
      e.preventDefault();
      addScene();
    }
  }, [addScene]);

  // Physical keyboard (Cmd/Ctrl+C/X/V). iOS Safari won't give the grid canvas
  // real keyboard focus from a touch tap (activeElement stays on a button), so
  // Glide's window copy/paste handlers — which check document.activeElement
  // inside the grid — never run and the shortcuts do nothing. Drive the same
  // handlers the context menu uses from document-level listeners instead.
  // (Arrow-key navigation / shift+arrow selection is handled in onCellClicked:
  // the grid is focused explicitly on clicks/taps.)
  const clipboardShortcutsRef = useRef<{
    copy: () => void;
    cut: () => void;
    paste: () => void;
  }>({ copy: () => {}, cut: () => {}, paste: () => {} });
  clipboardShortcutsRef.current = { copy: handleCopy, cut: handleCut, paste: handlePasteFromMenu };
  useGlidePasteInterception(pasteTextAtSelection);

  useEffect(() => {
    const doc = currentDocument;
    const isEditableTarget = (t: EventTarget | null) => {
      if (!(t instanceof HTMLElement)) return false;
      return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'c' && key !== 'x' && key !== 'v') return;
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const h = clipboardShortcutsRef.current;
      if (key === 'c') h.copy();
      else if (key === 'x') { if (!readOnlyRef.current) h.cut(); }
      // V: preventDefault so the browser's own paste event never fires (it
      // would land twice — Glide's async clipboard read also pastes). We read
      // the clipboard ourselves; the window-capture interceptor still handles
      // paste gestures that don't go through a keydown (menu-bar Paste, etc).
      else if (key === 'v') void h.paste();
    };
    doc.addEventListener('keydown', onKeyDown, true);
    return () => {
      doc.removeEventListener('keydown', onKeyDown, true);
    };
  }, [currentDocument]);

  const onCellContextMenu = useCallback((cell: Item, e: any) => {
    e.preventDefault();
    const [col, row] = cell;
    if (row < 0 || row > scenes.length) return;
    if (col < 0 && row < scenes.length) {
      const savedRows = gridSelectionRef.current?.rows;
      const rowIsSelected = savedRows?.hasIndex(row);
      const effectiveRows = rowIsSelected ? savedRows! : CompactSelection.fromSingleSelection(row);
      const selectedRowCount = effectiveRows.length;
      const firstSelectedRow = effectiveRows.first() ?? row;
      setTimeout(() => {
        setGridSelection({
          columns: CompactSelection.empty(),
          rows: effectiveRows,
          current: {
            cell: [0, row] as Item,
            range: { x: 0, y: firstSelectedRow, width: COLUMNS.length, height: selectedRowCount },
            rangeStack: [],
          },
        });
      }, 0);
    }
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setContextMenu({ x, y, row, col });
  }, [scenes.length, COLUMNS.length]);

  const onCellClicked = useCallback((cell: Item, e: any) => {
    const [col, row] = cell;
    // Glide's own event carries `isTouch` (touchstart/pointerType touch) — use
    // it alongside our pointer tracker so touch-deletion context menus work
    // even when a platform/webview synthesizes touch events without a
    // window-level pointerdown first.
    const penTouch = Boolean(e?.isTouch) || isTouchLike(lastPointerRef.current);
    if (row < 0 || row > scenes.length) return;
    if (IS_COARSE || penTouch) {
      // iPadOS doesn't focus the grid canvas from a click/tap (activeElement
      // stays on a button), so Glide's canvas keydown handler — arrows,
      // shift+arrow multi-select, Home/End, Delete — never runs. Focus the
      // grid explicitly so hardware-keyboard selection matches desktop.
      gridRef.current?.focus();
    }
    if (row === scenes.length) {
      if (col < 0 && (penTouch || e.button === 2)) {
        const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
        const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
        const menu = { x, y, row, col };
        // A touch tap is followed by compatibility mouse/click events in some
        // webviews/Chromium; defer the menu one tick so those events cannot
        // immediately dismiss the freshly mounted Radix menu.
        if (penTouch) window.setTimeout(() => setContextMenu(menu), 0);
        else setContextMenu(menu);
      }
      return;
    }
    if (col >= 0) {
      // Data cells keep Glide's normal double-click activation: editable cells
      // (including Scene #) open their overlay editor, read-only cells stay inert.
      return;
    }
    if (e.isDoubleClick) {
      const prev = lastMarkerClickRef.current;
      const sameCell = prev !== null && prev.col === col && prev.row === row;
      lastMarkerClickRef.current = { col, row };
      if (sameCell && !penTouch) {
        // Double-CLICK (mouse) opens the scene sheet. Touch/pen double-taps do
        // not — the context menu's "Open Sheet" is the mobile path.
        openRowSheet(row);
        return;
      }
      // Spurious cross-cell double-click (Glide only checks timing) or a
      // touch/pen double-tap: fall through as a single tap on the marker.
    } else {
      lastMarkerClickRef.current = { col, row };
    }
    // Glide accumulates row markers on touch regardless of rowSelectionMode —
    // when not in Select Mode, replace the selection with just this row.
    if (penTouch && marqueeMode === 'off') {
      setGridSelection({
        rows: CompactSelection.fromSingleSelection(row),
        columns: CompactSelection.empty(),
        current: {
          cell: [0, row] as Item,
          range: { x: 0, y: row, width: COLUMNS.length, height: 1 },
          rangeStack: [],
        },
      });
    }
    if (penTouch || e.button === 2) {
      const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
      const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
      const menu = { x, y, row, col };
      if (penTouch) window.setTimeout(() => setContextMenu(menu), 0);
      else setContextMenu(menu);
    }
  }, [scenes.length, openRowSheet, getCellContent]);

  /** Enter/Space activation follows the SHARED role rules: editable cells arm
   *  the editor only when they actually allow an overlay;
   *  read-only/Select-mode cells stay inert (no stale cellEditing state). */
  const onCellActivated = useCallback((cell: Item) => {
    const content = getCellContent(cell);
    const selectLock = selectModeRef.current;
    const gridReadOnly = readOnlyRef.current || selectLock;
    const role = resolveGlideCellRole(content as any, {
      columnEditable: !gridReadOnly,
      gridReadOnly,
    });
    if (role === 'editable') {
      setCellEditing(true);
    }
  }, [getCellContent]);

  const onHeaderContextMenu = useCallback((colIndex: number, e: any) => {
    e.preventDefault();
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    if (colIndex === -1) {
      setHeaderMenu({ x, y, colKey: 'sceneNumber', label: 'Scene #', columnKey: null });
      return;
    }
    const colKey = COLUMNS[colIndex]?.key;
    if (!colKey) return;
    const label = COLUMNS[colIndex]?.label || colKey;
    setHeaderMenu({ x, y, colKey, label, columnKey: colKey });
  }, [COLUMNS]);

  /* Header-menu column actions are personal view state (localStorage only),
     so they stay available while the project is locked/view-only. */
  const headerCanHideColumn = useMemo(() => {
    const key = headerMenu?.columnKey;
    if (!key) return false;
    const spec = columnView.specs.find(s => s.key === key);
    if (!spec || spec.locked) return false;
    return columnView.resolved.visibleKeys.length > 1 && columnView.resolved.visibleKeys.includes(key);
  }, [headerMenu?.columnKey, columnView.specs, columnView.resolved]);
  const handleHideColumn = useCallback((colKey: string) => {
    columnView.toggleColumn(colKey, false);
  }, [columnView]);
  const handleShowAllColumns = useCallback(() => {
    columnView.showAll();
  }, [columnView]);
  const handleManageColumns = useCallback(() => {
    setColumnManagerOpen(true);
  }, []);

  const cleanEmptyRows = useCallback(() => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const currentProject = projectRef.current;
    const context = {
      customCategories: currentProject.customCategories,
      breakdownElements: currentProject.breakdownElements,
      categoryLabels: currentProject.categoryLabels,
    };
    const toDelete = allScenesRef.current
      .filter(scene => isBreakdownSceneEmpty(scene as unknown as Record<string, unknown>, context))
      .map(scene => scene.id);
    if (toDelete.length === 0) return;
    void dialog.confirm({
      title: toDelete.length === 1 ? 'Delete empty scene?' : `Delete ${toDelete.length} empty scenes?`,
      message: toDelete.length === 1
        ? 'This scene has no breakdown data. Deleting it can be undone.'
        : `These ${toDelete.length} scenes have no breakdown data. Deleting them can be undone.`,
      danger: true,
    }).then(ok => { if (ok) performDeleteIds(toDelete); });
  }, [dialog, performDeleteIds]);

  const hasSelection = gridSelection.current?.range !== undefined || gridSelection.rows.length > 0 || gridSelection.columns.length > 0;
  const hasActiveCell = gridSelection.current?.cell !== undefined || gridSelection.rows.length > 0;
  const selectedRows = useMemo(() => selectedBreakdownRows(gridSelection, scenes.length), [gridSelection, scenes.length]);
  const handleDeleteFromContext = useCallback((row: number) => {
    // Only an explicit current range or the clicked row supplies rows — never
    // effectiveGridRange, whose column fallback expands to every scene.
    const range = gridSelectionRef.current?.current?.range;
    if (range && range.height > 1) {
      requestDeleteRows(Array.from({ length: range.height }, (_, i) => range.y + i));
    } else {
      requestDeleteRows([row]);
    }
  }, [requestDeleteRows]);

  const filterCue = useMemo(() => describeBreakdownFilter({
    query: filterQuery,
    shown: scenes.length,
    total: allScenes.length,
    hiddenColumns: columnView.resolved.hiddenCount,
  }), [filterQuery, scenes.length, allScenes.length, columnView.resolved.hiddenCount]);

  const baseRowHeight = Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT);
  const descriptionColumnWidth = useMemo(() => {
    const col = COLUMNS.find(c => c.key === 'description');
    return col ? Math.round(col.width * fontSize / SS_FONT_SIZE_DEFAULT) : 0;
  }, [COLUMNS, fontSize]);
  const rowHeightFor = useCallback((row: number) => {
    if (!wrapDescriptions || !descriptionColumnWidth) return baseRowHeight;
    const scene = scenesRef.current[row];
    if (!scene) return baseRowHeight;
    return wrappedBreakdownRowHeight(scene.description || '', {
      baseRowHeight,
      columnWidthPx: descriptionColumnWidth,
      fontSize,
    });
  }, [wrapDescriptions, descriptionColumnWidth, baseRowHeight, fontSize]);

  const openContextMenuAtSelection = useCallback(() => {
    const sel = gridSelectionRef.current;
    let col = sel.current?.cell?.[0];
    let row = sel.current?.cell?.[1];
    if (row == null) {
      const rows = selectedBreakdownRows(sel, scenesRef.current.length);
      if (rows.length > 0) {
        row = rows[0];
        col = col ?? 0;
      }
    }
    if (row == null || row < 0 || row >= scenesRef.current.length) return;
    const colIndex = col != null && col >= 0 && col < COLUMNSRef.current.length ? col : 0;
    const rect = gridRef.current?.getBounds(colIndex, row);
    if (!rect) return;
    setContextMenu({ x: rect.x + Math.min(24, rect.width / 2), y: rect.y + rect.height, row, col: colIndex });
  }, []);

  /** Quick-work keyboard contract (aligned with InlineGlideTable/Budget):
   *  Shift+Enter inserts a scene below the selected row (appends when nothing
   *  is selected); Option/Alt+Delete enters the existing confirmed delete flow
   *  for the selected scene(s); Alt+Enter opens the Scene Sheet; Shift+F10 /
   *  ContextMenu opens the row menu. Typing in editors/pickers never triggers
   *  these, repeats are ignored, and lock/Select guards stay in the existing
   *  actions. Ordinary Delete/Backspace still falls through to Glide's cell
   *  clear (`onDelete`). */
  const onGridKeyDownCapture = useCallback((e: React.KeyboardEvent) => {
    const target = e.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="menu"], [role="listbox"], [role="combobox"]')) return;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      e.stopPropagation();
      openContextMenuAtSelection();
      return;
    }
    if (e.key === 'Enter' && !isImeConfirm(e) && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || readOnlyRef.current || selectModeRef.current) return;
      const sel = gridSelectionRef.current;
      const rows = selectedBreakdownRows(sel, scenesRef.current.length);
      const row = rows.length > 0 ? rows[rows.length - 1] : null;
      if (row != null) {
        const col = sel?.current?.cell?.[0] ?? 0;
        const id = insertSceneAt(row + 1);
        if (id) pendingAddedSceneRef.current = { sceneId: id, col };
      } else addScene();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || readOnlyRef.current || selectModeRef.current) return;
      const rows = selectedBreakdownRows(gridSelectionRef.current, scenesRef.current.length);
      if (rows.length > 0) requestDeleteRows(rows);
      return;
    }
    if (e.key === 'Enter' && e.altKey && !e.metaKey && !e.ctrlKey && !isImeConfirm(e)) {
      const sel = gridSelectionRef.current;
      let row = sel?.current?.cell?.[1];
      if (row == null) {
        const rows = selectedBreakdownRows(sel, scenesRef.current.length);
        row = rows[0];
      }
      if (row == null || row < 0 || row >= scenesRef.current.length) return;
      e.preventDefault();
      e.stopPropagation();
      openRowSheet(row);
    }
  }, [openContextMenuAtSelection, openRowSheet, insertSceneAt, addScene, requestDeleteRows]);

  const handleCSVFile = useCallback(async (file: File) => {
    try {
      const result = await parseCSV(file, project.castMembers || [], project.customCategories || [], project.categoryLabels || {});
      if (result.scenes.length === 0 && result.unknownCategories.length === 0) return;
      setPendingCSVImport({ result, fileName: file.name });
    } catch (_) {
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [project.castMembers, project.customCategories, project.categoryLabels]);

  return (
    // The grid/View menu/column-manager dialog are always the light Breakdown
    // surface — including in a standalone pop-out window, where BreakdownTab's
    // outer ThemeScope is not mounted (V2: dark dialog over the light grid).
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex h-full min-h-0 w-full">
    <div className="flex-1 flex flex-col min-h-0 min-w-0">
      <BreakdownGlideToolbar
        headerTarget={headerTarget}
        filterQuery={filterQuery}
        onFilterChange={setFilterQuery}
        totalScenes={allScenes.length}
        shownScenes={scenes.length}
        locked={locked}
        columnView={columnView}
        fontSize={fontSize}
        fontDefault={IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT}
        onFontSize={setFontSize}
        smoothScroll={smoothScroll}
        onToggleSmoothScroll={() => setSmoothScroll(!smoothScroll)}
        wrapDescriptions={wrapDescriptions}
        onToggleWrapDescriptions={toggleWrapDescriptions}
        copySummary={copySummary}
        onCopyTable={handleCopyTable}
        moreOpen={moreOpen}
        onMoreOpenChange={setMoreOpen}
        onSortByNumber={() => dispatch({ type: 'SORT_SCENES' })}
        onCleanEmpty={cleanEmptyRows}
        onImportCSV={() => fileInputRef.current?.click()}
        onExportCSV={() => exportBreakdownCSV(project)}
        scriptPaneOpen={scriptPane.open}
        onToggleScriptPane={() => scriptPane.setOpen(!scriptPane.open)}
      />

      <BreakdownGlideFilterBanner cue={filterCue} onClear={() => setFilterQuery('')} />

      {/* Grid */}
      <div
        ref={gridContainerRef}
        data-presence-grid="breakdown-glide"
        data-glide-visible-rows={scenes.length}
        data-glide-total-rows={allScenes.length}
        data-glide-visible-columns={COLUMNS.map(c => c.key).join(',')}
        data-glide-filtered={filterCue.active ? 'true' : 'false'}
        data-glide-hidden-columns={columnView.resolved.hiddenCount}
        data-glide-wrap-descriptions={wrapDescriptions ? 'true' : 'false'}
        onPointerLeave={clearHover}
        onKeyDownCapture={onGridKeyDownCapture}
        style={{ position: 'relative', flex: 1, minHeight: 0, touchAction: 'none' }}
      >
        <DataEditor
          key={`${fontVersion}:${wrapGridVersion}`}
          ref={gridRef}
          width={gridWidth}
          height={gridHeight}
          columns={glideColumns}
          rows={scenes.length}
          overscrollY={5 * Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT)}
          trailingRowOptions={canAppendRows ? { hint: '' } : undefined}
          onRowAppended={canAppendRows ? addScene : undefined}
          getCellContent={getCellContent}
          onCellEdited={onCellEdited}
          getCellsForSelection={true}
          gridSelection={gridSelection}
          onGridSelectionChange={setGridSelection}
          theme={applyGlideHoverMode(createGlideTheme(fontSize), effectiveHoverMode, corners)}
          rowHeight={wrapDescriptions && descriptionColumnWidth > 0 ? rowHeightFor : baseRowHeight}
          headerHeight={headerH}
          onKeyDown={onKeyDown}
          onDelete={onDelete}
          onPaste={handlePaste}
          onColumnResize={onColumnResize}
          onColumnMoved={onGridColumnMoved}
          onColumnProposeMove={onGridColumnProposeMove}
          onCellContextMenu={onCellContextMenu}
          onCellClicked={onCellClicked}
          onCellActivated={onCellActivated}
          onItemHovered={hoverState.onItemHovered}
          onFinishedEditing={() => setCellEditing(false)}
          onHeaderContextMenu={onHeaderContextMenu}
          onVisibleRegionChanged={(range) => {
            const row = scenesRef.current[range.y];
            const col = COLUMNSRef.current[range.x];
            if (row && col) glideAnchorRef.current = { rowKey: row.id, colKey: col.key };
            presenceScroll.notify();
          }}
          provideEditor={provideEditor}
          rowMarkers={{
            kind: 'clickable-number',
            width: IS_COARSE ? 72 : 50,
            startIndex: 1,
            theme: { bgCell: '#f1f2f4', textLight: '#64748b', accentLight: '#e4e4e7' },
            headerTheme: { bgHeader: '#eceef1', bgHeaderHovered: '#e4e4e7', bgHeaderHasFocus: '#e4e4e7' },
          }}
          freezeColumns={columnView.resolved.pinnedCount}
          editOnType
          rangeSelect={IS_COARSE && !(hwKeyboard || marqueeMode === 'tool') ? "cell" : "rect"}
          cellActivationBehavior="double-click"
          rowSelectionMode={marqueeMode === 'tool' ? 'multi' : 'single'}
          smoothScrollX={smoothScroll}
          smoothScrollY={smoothScroll}
          portalElementRef={gridPortalRef}
          readonly={locked}
          {...({ experimental: { eventTarget: currentDocument } } as any)}
        />
        {allScenes.length === 0 && (
          <div
            data-glide-empty-state
            className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-4 text-center"
          >
            <div className="text-xs text-[color:var(--ui-text-faint)]">No scenes yet</div>
            <div className="pointer-events-auto">
              <Button
                variant="primary"
                onClick={addScene}
                disabled={!canAppendRows || locked}
                data-glide-empty-add
              >
                Add Scene
              </Button>
            </div>
          </div>
        )}
        <GlidePeerSelectionTags gridRef={gridRef} selections={peerSelectionRanges} activities={peerSelectionActivities} headerHeight={headerH} />
      </div>

      <BreakdownGlideStatusBar cue={filterCue} />

      <BreakdownGlideContextMenus
        contextMenu={contextMenu}
        onCloseContextMenu={() => setContextMenu(null)}
        sceneCount={scenes.length}
        sceneTitle={contextMenu && contextMenu.row < scenes.length ? sceneLabel(scenes[contextMenu.row]) : null}
        locked={locked}
        selectMode={marqueeMode === 'tool'}
        hasSelection={hasSelection}
        hasActiveCell={hasActiveCell}
        copySummary={copySummary}
        onCopy={handleCopy}
        onCut={handleCut}
        onClear={handleClear}
        onPasteFromMenu={handlePasteFromMenu}
        onPasteAtRow={handlePasteAtRow}
        onPasteToAddRow={handlePasteToAddRow}
        onCopyTable={handleCopyTable}
        onAddScene={addScene}
        onInsertAbove={insertSceneAt}
        onInsertBelow={(row) => insertSceneAt(row + 1)}
        onDuplicate={duplicateSceneAt}
        onOpenSheet={openSheetAt}
        onOpenSheetInPopout={openSheetInPopoutAt}
        showPopout={!IS_COARSE && shiftHeld && !!onOpenSheetInPopout}
        deleteLabel={selectedRows.length > 1 ? 'Delete Scenes' : 'Delete Scene'}
        onDeleteFromContext={handleDeleteFromContext}
        headerMenu={headerMenu}
        onCloseHeaderMenu={() => setHeaderMenu(null)}
        onSort={(key, direction) => dispatch({ type: 'SORT_SCENES_BY', payload: { key, direction } })}
        canHideColumn={headerCanHideColumn}
        onHideColumn={handleHideColumn}
        onManageColumns={handleManageColumns}
        showAllColumns={columnView.resolved.hiddenCount > 0}
        onShowAllColumns={handleShowAllColumns}
      />

      <GlideColumnManagerDialog
        open={columnManagerOpen}
        onClose={() => setColumnManagerOpen(false)}
        model={columnView}
        theme="light"
      />

      <input ref={fileInputRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleCSVFile(f); }} />
      {pendingCSVImport && <ImportDialog initialResult={pendingCSVImport.result} initialFileName={pendingCSVImport.fileName} fileFilter=".csv" onClose={() => setPendingCSVImport(null)} />}

      {/* Delete Confirmation Modal */}
      <DeleteScenesModal
        open={!!deleteConfirm}
        label={deleteConfirm?.sceneNumber ?? ''}
        plural={deleteConfirm?.sceneId.includes(',') ?? false}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={(suppressWarning) => {
          if (!deleteConfirm) return;
          performDeleteIds(deleteConfirm.sceneId.split(','), suppressWarning);
          setDeleteConfirm(null);
        }}
      />
      {sceneNumberCollisionModal}
    </div>
      <SceneScriptPane
        sceneNumber={activeSceneNumber}
        open={scriptPane.open}
        width={scriptPane.width}
        onWidthChange={scriptPane.setWidth}
      />
    </ThemeScope>
  );
}
