import React, { useRef, useMemo, useCallback, useState, useEffect, useLayoutEffect } from 'react';
import ToolbarDivider from './ToolbarDivider';
import { createPortal } from 'react-dom';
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
import { useProject, DEFAULT_CATEGORY_LABELS, useProjectTheme } from '../store';
import {
  kitGlyphCell,
  controlCellRenderers,
  isControlCell,
  isKitGlyphCell,
  pressControlCell,
} from '@gabriel/ui-kit/glide-controls';
import { projectAccentOf } from '../lib/projectTheme';
import { GlideViewMenu, type GlideColumnSpec } from '@gabriel/ui-kit';
import { useGlideColumnView } from '../lib/glideColumnView';
import { Scene } from '../types';
import { generateUUID, formatPageCount, parsePageCount, clipboardWrite, clipboardRead } from '../lib/utils';
import { useSceneDuplicate } from '../lib/sceneDuplicate';
import {
  Trash2, Copy, CopyPlus, Scissors, ClipboardPaste, Plus, ArrowDown, ArrowUp, ArrowUpDown, Eye, Info, Square, CheckSquare,
  ChevronDown, ZoomIn, ZoomOut, RotateCcw, FileUp, Download, ExternalLink,
} from 'lucide-react';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from './ContextMenu';
import { isMultiValue } from '../lib/categories';
import { boardIdOf, getCategoryElements } from '../lib/elements';
import DropdownMenu from './DropdownMenu';
import Button from './Button';
import { revealMenuTrigger } from './revealMenuTrigger';
import { SceneScriptPane, ScriptPaneToggle, useScriptPanePref } from './script/SceneScriptPane';
import DropdownItem from './DropdownItem';
import DropdownDivider from './DropdownDivider';
import ImportDialog from './ImportDialog';
import DeleteScenesModal from './schedule/DeleteScenesModal';
import { exportBreakdownCSV, parseCSV } from '../lib/import';
import type { ImportResult } from '../lib/import';
import { useDialog } from './Dialog';
import { useSpreadsheetFontSize, SS_FONT_SIZE_DEFAULT, useGlideSmoothScroll, useKeyboardMode } from '../lib/persist';
import { IS_COARSE, useHardwareKeyboard, isTouchLike } from '../lib/device';
import { applyGlideHoverMode, createGlideTheme, DEFAULT_GLIDE_HOVER_MODE, type GlideHoverMode } from '../lib/glideTheme';
import { normalizeGlideHoverMode, stampGlideCellRole } from '../lib/glideRoles';
import { applyGlideHoverTint, GLIDE_HOVER_COLORS, useGlideHoverState } from '../lib/glideHover';
import { EntityDropdown } from './EntityDropdown';
import { usePortalTarget, useCurrentDocument } from '../lib/popoutTarget';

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
import { planPaste } from '../lib/glidePaste';
import { createGlideCellEditor, type GlideColumnEditor, type GlideEditorOptions } from '../lib/glideEditor';
import { useGlidePasteInterception } from '../lib/glidePasteIntercept';
import { useGlideColumnWidths } from '../lib/glideColumns';
import { useDedupeCellCommit } from '../lib/glideEditGuard';
import { useGlideFlash } from '../lib/useGlideFlash';
import { createBlankScene, getNextSceneNumber } from '../lib/sceneFactory';
import { useLinkedEditGuard } from '../lib/useLinkedEditGuard';
import { anchoredKeysFor } from '../lib/elementLinks';
import { registerPresenceGridScope, type PresenceGridScope } from '../lib/presenceResolvers';
import { usePresenceScrollSurface } from '../lib/supabase/usePresenceScrollSurface';
import { useGlidePeerSelection } from '../lib/useGlidePeerSelection';
import { GlidePeerSelectionTags } from './GlidePeerSelectionTags';
import { effectiveGridRange, reconcileGlideSelection, resolveKeyIndex } from '../lib/glideSelection';
import { useSceneNumberCollisionGuard } from './SceneNumberCollisionGuard';
import { useQueueCastNaming, addNewElements } from '../lib/newCastNaming';
import { useGlideFill } from '../lib/glideFill';
import { isWarningSuppressed, suppressWarningFor24h } from '../lib/warnings';
import { filterGlideRows, sceneFilterValues } from '../lib/glideFilter';
import { sceneFilterVocabulary } from '../lib/glideFilterVocabulary';
import { useFollowView } from '../lib/supabase/useFollowView';
import { GlideFilter } from './GlideFilter';
import { TableCopyContextItems, TableCopyDropdownItems } from './TableCopyMenu';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyColumn, type TableCopyInput, type TableCopyScope } from '../lib/tableCopy';

const BREAKDOWN_CATEGORIES = [
  'set', 'backgroundActors', 'stunts', 'vehicles', 'props', 'wardrobe', 'makeup',
  'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept',
];

const BREAKDOWN_LABELS: Record<string, string> = {
  set: 'Set', backgroundActors: 'Background Actors', stunts: 'Stunts', vehicles: 'Vehicles',
  props: 'Props', wardrobe: 'Wardrobe', makeup: 'Makeup & Hair',
  sfx: 'SFX', vfx: 'VFX', sound: 'Sound', music: 'Music',
  animalsAndWranglers: 'Animals & Wranglers', weapons: 'Weapons', greenery: 'Greenery',
  artDept: 'Art Dept',
};

const FIXED_COLS = [
  { key: 'actions', label: '', width: IS_COARSE ? 48 : 36 },
  { key: 'sceneNumber', label: 'Scene #', width: 60 },
  { key: 'pageCount', label: 'Pages', width: 80 },
  { key: 'scriptDay', label: 'Script Day', width: 80 },
  { key: 'intExt', label: 'I/E', width: 80 },
  { key: 'set', label: 'Set', width: 180 },
  { key: 'dayNight', label: 'D/N', width: 90 },
  { key: 'description', label: 'Description', width: 300 },
  { key: 'cast', label: 'Cast', width: 120 },
  { key: 'notes', label: 'Notes', width: 200 },
];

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
  const accent = projectAccentOf(useProjectTheme());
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

  const hiddenSet = useMemo(() => new Set(project.hiddenCategories || []), [project.hiddenCategories]);
  const allBreakdownCategories = useMemo(() => [
    ...BREAKDOWN_CATEGORIES.filter(k => !hiddenSet.has(k)),
    ...(project.customCategories || []).map(c => c.key),
  ], [project.customCategories, hiddenSet]);
  const allBreakdownLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const k of BREAKDOWN_CATEGORIES) labels[k] = project.categoryLabels?.[k] || DEFAULT_CATEGORY_LABELS[k] || BREAKDOWN_LABELS[k] || k;
    for (const c of project.customCategories || []) labels[c.key] = c.label;
    return labels;
  }, [project.customCategories, project.categoryLabels]);

  const [columnWidths, setColumnWidth, resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_cols_${project.id}`);

  const [fontSize, setFontSizeBase] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  const [fontVersion, setFontVersion] = useState(0);
  const setFontSize = useCallback((n: number) => { setFontSizeBase(n); setFontVersion(v => v + 1); }, [setFontSizeBase]);
  const [smoothScroll, setSmoothScroll] = useGlideSmoothScroll();
  const [keyboardMode] = useKeyboardMode();
  const hwKeyboard = useHardwareKeyboard();
  /** Keyboard off + no physical keyboard: text cells are read-only, entity cells become pickers. */
  const kbLocked = IS_COARSE && !hwKeyboard && keyboardMode === 'off';
  const marqueeMode = useMarqueeMode();

  // Managed columns (everything except the fixed trash lane): widths keep
  // their existing storage key; visibility/order/freeze/presets live in the
  // personal Glide column view store (roadmap 402). Breakdown defaults to All.
  const allManagedColumns = useMemo(() => [
    ...FIXED_COLS.filter(c => c.key !== 'actions').map(c => ({ ...c, width: columnWidths[c.key] ?? c.width })),
    ...allBreakdownCategories.filter(k => k !== 'set').map(key => ({
      key, label: allBreakdownLabels[key], width: columnWidths[key] ?? 100,
    })),
  ], [allBreakdownCategories, allBreakdownLabels, columnWidths]);
  const actionsColumn = useMemo(() => {
    const base = FIXED_COLS.find(c => c.key === 'actions')!;
    return { ...base, width: columnWidths.actions ?? base.width };
  }, [columnWidths]);
  const columnSpecs = useMemo<GlideColumnSpec[]>(() => {
    const meta: Record<string, { group: string; identity?: boolean }> = {
      sceneNumber: { group: 'Scene', identity: true },
      pageCount: { group: 'Scene' },
      scriptDay: { group: 'Script' },
      intExt: { group: 'Scene' },
      set: { group: 'Elements' },
      dayNight: { group: 'Scene' },
      description: { group: 'Scene' },
      cast: { group: 'Elements', identity: true },
      notes: { group: 'Notes' },
    };
    return [
      ...FIXED_COLS.filter(c => c.key !== 'actions').map(c => ({
        key: c.key,
        label: c.label || c.key,
        group: meta[c.key]?.group ?? 'Scene',
        identity: meta[c.key]?.identity,
        defaultWidth: c.width,
      })),
      ...allBreakdownCategories.filter(k => k !== 'set').map(key => ({
        key,
        label: allBreakdownLabels[key],
        group: 'Breakdown',
        defaultWidth: 100,
      })),
    ];
  }, [allBreakdownCategories, allBreakdownLabels]);
  const columnView = useGlideColumnView({
    gridKey: 'breakdown-glide',
    projectId: project.id,
    specs: columnSpecs,
    widths: columnWidths,
    setWidths: setAllColumnWidths,
    resetWidths: resetColumnWidths,
  });
  const COLUMNS = useMemo(() => {
    const byKey = new Map(allManagedColumns.map(c => [c.key, c]));
    const visible: typeof allManagedColumns = [];
    for (const key of columnView.resolved.visibleKeys) {
      const col = byKey.get(key);
      if (col) visible.push(col);
    }
    return [actionsColumn, ...visible];
  }, [actionsColumn, allManagedColumns, columnView.resolved.visibleKeys]);

  const COLUMNSRef = useRef(COLUMNS);
  COLUMNSRef.current = COLUMNS;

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
   *  effective order, for the filtered/sorted scene list — never the canvas. */
  const copyViewColumns = useMemo<TableCopyColumn[]>(
    () => COLUMNS.filter(c => c.key !== 'actions').map(c => ({ key: c.key, label: c.label })),
    [COLUMNS],
  );
  const copyAllColumns = useMemo<TableCopyColumn[]>(() => {
    const byKey = new Map(allManagedColumns.map(c => [c.key, c]));
    const ordered: TableCopyColumn[] = [];
    const seen = new Set<string>();
    for (const resolved of columnView.resolved.ordered) {
      const col = byKey.get(resolved.spec.key);
      if (col && !seen.has(col.key)) {
        seen.add(col.key);
        ordered.push({ key: col.key, label: col.label || resolved.spec.label });
      }
    }
    for (const col of allManagedColumns) {
      if (!seen.has(col.key)) {
        seen.add(col.key);
        ordered.push({ key: col.key, label: col.label });
      }
    }
    return ordered;
  }, [allManagedColumns, columnView.resolved.ordered]);
  const copyFiltered = filterQuery.trim().length > 0;
  const copyInput = useMemo<TableCopyInput<Scene>>(() => ({
    rows: scenes,
    viewColumns: copyViewColumns,
    allColumns: copyAllColumns,
    getValue: (scene, key) => String((scene as unknown as Record<string, unknown>)[key] ?? ''),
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

  const glideColumns: GridColumn[] = useMemo(() => {
    const scale = fontSize / SS_FONT_SIZE_DEFAULT;
    return COLUMNS.map(c => {
      const base = { title: c.label, width: Math.round(c.width * scale) };
      if (c.key === 'actions') {
        // The trailing add row must NOT live in the trash column: after the
        // append the new row's trash would sit under the pointer and the same
        // click would delete the row it just created.
        return { ...base, title: '', themeOverride: { textDark: '#ef4444' }, trailingRowOptions: { disabled: true } } as GridColumn;
      }
      if (c.key === 'sceneNumber') {
        // The trailing row's add button lives on the Scene # column; clicking
        // it appends and opens this cell on the new row.
        return { ...base, trailingRowOptions: { hint: 'Add' } } as GridColumn;
      }
      return base as GridColumn;
    });
  }, [COLUMNS, fontSize]);

  /* The action column is painted by the kit's canvas-native control cell
     (`kitGlyphCell` — trash only). Adding rows is the trailing add-row button
     on the Scene # column. No DOM controls, no image preloads. */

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
  const { width: gridWidth, height: gridHeight } = useGlideFill(gridContainerRef);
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
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number; colKey: string; label: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ sceneId: string; sceneNumber: string } | null>(null);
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
  // Every logical column (including a currently hidden project category) so a
  // peer on a hidden category gets the quiet hidden-column hint, never a ring
  // on the neighbouring category column.
  const presenceKnownColKeys = useMemo(
    () => [...new Set([...FIXED_COLS.map(c => c.key), ...Object.keys(allBreakdownLabels), ...COLUMNS.map(c => c.key)])],
    [allBreakdownLabels, COLUMNS],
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
  const hoverState = useGlideHoverState({
    hoverMode,
    gridRef,
    rowCount: scenes.length,
    colCount: COLUMNS.length,
  });
  // A dialog over the grid must never leave a stale hover wash on the trash
  // cell behind it (Delete Scene confirm/cancel — roadmap 416 R2 audit).
  // Clear BOTH our host hover state and Glide's own hover-info/cursor state
  // (the pointer never moves away when a dialog opens under it).
  const clearHover = useCallback(() => {
    hoverState.clearHover();
    gridRef.current?.clearHover();
  }, [hoverState.clearHover]);
  useEffect(() => {
    clearHover();
  }, [deleteConfirm, clearHover]);
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingCSVImport, setPendingCSVImport] = useState<{ result: ImportResult; fileName: string } | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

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
  const flashColKeys = useMemo(() => COLUMNS.filter(c => c.key !== 'actions').map(c => c.key), [COLUMNS]);
  const { mark: markFlash, stamp: flashStamp } = useGlideFlash({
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
    if (index >= 0) onOpenSheet?.(index);
  }, [actualSceneIndex, onOpenSheet]);
  const openSheetInPopoutAt = useCallback((gridRow: number) => {
    const scene = scenesRef.current[gridRow];
    if (!scene) return;
    const index = actualSceneIndex(scene.id);
    if (index >= 0) onOpenSheetInPopout?.(index);
  }, [actualSceneIndex, onOpenSheetInPopout]);
  const readOnlyRef = useRef(locked);
  readOnlyRef.current = locked;
  const selectModeRef = useRef(false);
  selectModeRef.current = marqueeMode === 'tool';
  /** Painted row-action intents (the kit control cells read this at activation
   *  time, so `getCellContent` never needs the handlers declared below it). */
  const controlActionsRef = useRef<{
    remove: (row: number) => void;
  }>({ remove: () => {} });
  /** Deletes one scene through the shared confirmation path (the same one the
   *  actions cell/context menu use). */
  const requestDeleteAt = useCallback((row: number) => {
    if (readOnlyRef.current || selectModeRef.current) return;
    const scene = scenesRef.current[row];
    if (!scene) return;
    if (isWarningSuppressed('lemon_schedule_suppress_delete_warning')) {
      dispatch({ type: 'DELETE_SCENE', payload: scene.id });
    } else {
      setDeleteConfirm({ sceneId: scene.id, sceneNumber: scene.sceneNumber || String(row + 1) });
    }
  }, [dispatch]);
  const projectRef = useRef(project);
  projectRef.current = project;
  const linkGuard = useLinkedEditGuard(project.links, project.customCategories, dispatch);
  const { trySetSceneNumber, modal: sceneNumberCollisionModal } = useSceneNumberCollisionGuard(dispatch, allScenes);
  const { queue } = useQueueCastNaming();
  const allBreakdownLabelsRef = useRef(allBreakdownLabels);
  allBreakdownLabelsRef.current = allBreakdownLabels;
  const gridSelectionRef = useRef(gridSelection);
  gridSelectionRef.current = gridSelection;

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
      const ci = resolveKeyIndex(cols.map(c => c.key), colKey);
      if (ri == null || ci == null || !gridRef.current) return;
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

  const commitEdit = useCallback((sceneId: string, colKey: string, newVal: string, opts?: { cascadeRemovals?: boolean }) => {
    const currentProject = projectRef.current;
    const updates: any = { [colKey]: newVal };
    if (colKey === 'pageCount') {
      if (newVal === '') { updates.pageCount = ''; updates.pageCountDecimal = 0; }
      else { const decimal = parsePageCount(newVal); updates.pageCountDecimal = decimal; updates.pageCount = formatPageCount(decimal); }
    } else if (colKey === 'scriptDay') {
      updates.scriptDay = newVal.replace(/[^0-9]/g, '');
    } else if (colKey === 'set') {
      updates.set = newVal.toUpperCase();
    }
    if (colKey === 'cast' || allBreakdownCategories.includes(colKey)) {
      ensureElements(colKey, newVal);
      const scene = currentProject.scenes.find((s: Scene) => s.id === sceneId);
      if (scene) linkGuard.tryCommitSceneEdit(scene, { [colKey]: updates[colKey] }, opts);
      return;
    }
    dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, ...updates } });
  }, [dispatch, allBreakdownCategories, linkGuard, queue, ensureElements]);

  const getSceneValue = useCallback((scene: Scene, colKey: string): string => {
    if (colKey === 'intExt' || colKey === 'dayNight') return (scene as any)[colKey] || '';
    return String((scene as any)[colKey] ?? '');
  }, []);

  const isEntityCol = useCallback((key: string) =>
    key === 'cast' || key === 'set' || key === 'intExt' || key === 'dayNight' || allBreakdownCategories.includes(key),
  [allBreakdownCategories]);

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
    if (colKey === 'actions') {
      if (locked || selectLock) return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false, themeOverride: { bgCell: '#fef2f2' } }), { columnEditable: false, gridReadOnly: true });
      const n = scene.sceneNumber || String(row + 1);
      // ONE painted action per row: trash. Adding rows is the trailing
      // add-row button, never a plus in a data cell.
      return kitGlyphCell({
        icon: 'trash',
        label: `Delete scene ${n}`,
        tone: 'danger',
        lane: 'full',
        onActivate: () => {
          clearHover();
          controlActionsRef.current.remove(row);
        },
      });
    }
    const val = getSceneValue(scene, colKey);
    const hovered = hoverState.isHovered(col, row);
    const hoverPalette = GLIDE_HOVER_COLORS.light;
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
    const cell = applyGlideHoverTint(
      textCell(val, lockedCell ? { readonly: true, allowOverlay: false } : undefined),
      hovered,
      lockedCell ? hoverPalette.readonly : hoverPalette.editable,
    );
    return withFlash(stampGlideCellRole(cell, {
      columnEditable: !(selectLock || locked),
      gridReadOnly: selectLock || locked,
    }));
  }, [COLUMNS, getSceneValue, isEntityCol, kbLocked, marqueeMode, locked, flashStamp, hoverState.isHovered, clearHover]);

  const dedupeCellCommit = useDedupeCellCommit();
  const dialog = useDialog();

  const onCellEdited = useCallback(([col, row]: Item, newValue: EditableGridCell) => {
    // The trailing add row is Glide's phantom row: its append creates the
    // scene through `onRowAppended`, then the editor lands on the NEW row.
    if (row >= scenesRef.current.length) return;
    const scene = scenesRef.current[row];
    if (!scene) return;
    const colDef = COLUMNS[col];
    if (!colDef || colDef.key === 'actions') return;
    if (newValue.kind === GridCellKind.Text) {
      if (colDef.key === 'sceneNumber') { trySetSceneNumber(scene, newValue.data); return; }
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
            dispatch({ type: 'BATCH_START' });
            for (const r of fillRows) {
              commitEdit(scenesRef.current[r].id, colDef.key, newValue.data, cascadeRemovals ? { cascadeRemovals: true } : undefined);
            }
            dispatch({ type: 'BATCH_COMMIT' });
            markFlash(
              fillRows.map(r => ({ rowKey: scenesRef.current[r].id, colKey: colDef.key })),
              fillRows.map(r => ({ cell: [col, r] as Item })),
            );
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
            }).then(ok => { if (ok) run(cascadeNotes.length > 0); else commitEdit(scene.id, colDef.key, newValue.data); });
          } else if (cascadeNotes.length > 0) {
            void dialog.confirm({
              title: 'Remove linked elements?',
              message: `Removing these anchors will also remove their linked elements: ${cascadeNotes.join('; ')}. The linked elements will be removed from the selected scenes too.`,
              danger: true,
            }).then(ok => { if (ok) run(true); else commitEdit(scene.id, colDef.key, newValue.data); });
          } else {
            run();
          }
          return;
        }
      }
      commitEdit(scene.id, colDef.key, newValue.data);
    }
  }, [COLUMNS, dispatch, commitEdit, dedupeCellCommit, trySetSceneNumber, allBreakdownCategories, project.customCategories, dialog, linkGuard, ensureElements, markFlash]);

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
  }, [intExtOptions, dayNightOptions, setItems, castItems, allBreakdownCategories, allBreakdownLabels, project.customCategories, project.links, breakdownEditorItems]);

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
    if (selectModeRef.current) return false;
    if (!sel.current) return false;
    dispatch({ type: 'BATCH_START' });
    const { range } = sel.current;
    const damageList: { cell: Item }[] = [];
    const flashCells: { rowKey: string; colKey: string }[] = [];
    for (let r = range.y; r < range.y + range.height; r++) {
      if (r >= scenesRef.current.length) continue;
      for (let c = range.x; c < range.x + range.width; c++) {
        const colDef = COLUMNS[c];
        if (!colDef) continue;
        if (colDef.key === 'actions') continue;
        commitEdit(scenesRef.current[r].id, colDef.key, '');
        damageList.push({ cell: [c, r] });
        flashCells.push({ rowKey: scenesRef.current[r].id, colKey: colDef.key });
      }
    }
    dispatch({ type: 'BATCH_COMMIT' });
    setTimeout(() => markFlash(flashCells, damageList), 0);
    return false;
  }, [COLUMNS, commitEdit, dispatch, markFlash]);

  const handlePaste = useCallback((target: Item, values: readonly (readonly string[])[]): boolean => {
    // Select mode claims the paste but does nothing — selection only.
    if (selectModeRef.current) return true;
    syncSelectionLayout();
    const currentScenes = scenesRef.current;
    const sel = gridSelectionRef.current?.current?.range;
    const { editRows, newScenes } = planPaste(target, values, currentScenes, COLUMNS, sel);

    if (editRows.length === 0 && newScenes.length === 0) return false;

    dispatch({ type: 'BATCH_START' });
    for (const s of newScenes) {
      /* A pasted row is a NEW row: its entity cells get the same
         create-missing-elements pass as an edit (cast → member + naming
         modal), never a raw name in scene.cast. */
      for (const c of COLUMNS) {
        if (c.key !== 'actions') ensureElements(c.key, String((s as any)[c.key] ?? ''));
      }
      dispatch({ type: 'ADD_SCENE', payload: s });
    }
    for (const edit of editRows) {
      commitEdit(currentScenes[edit.row].id, edit.colKey, edit.val);
    }
    dispatch({ type: 'BATCH_COMMIT' });
    const damageList: { cell: Item }[] = [];
    const flashCells: { rowKey: string; colKey: string }[] = [];
    for (const edit of editRows) {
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
      for (let i = 0; i < newScenes.length; i++) {
        for (let c = 0; c < COLUMNS.length; c++) {
          if (COLUMNS[c].key === 'actions') continue;
          damageList.push({ cell: [c, currentScenes.length + i] });
          flashCells.push({ rowKey: newScenes[i].id, colKey: COLUMNS[c].key });
        }
      }
    }
    markFlash(flashCells, damageList);
    return false;
  }, [COLUMNS, dispatch, commitEdit, ensureElements, markFlash, syncSelectionLayout]);

  const addScene = useCallback(() => {
    const all = allScenesRef.current;
    const prev = all[all.length - 1];
    const nextNum = prev ? getNextSceneNumber(prev.sceneNumber) : '1';
    dispatch({ type: 'ADD_SCENE', payload: createBlankScene({ sceneNumber: nextNum, containerId: null } as any) });
  }, [dispatch]);
  const insertSceneAt = useCallback((gridIndex: number) => {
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
    dispatch({ type: 'INSERT_SCENE_AT', payload: { index: at, scene: newScene } });
  }, [dispatch]);

  controlActionsRef.current = {
    remove: requestDeleteAt,
  };

  const duplicateSceneAt = useCallback((gridIndex: number) => {
    const original = scenes[gridIndex];
    if (!original) return;
    const actual = allScenes.findIndex(s => s.id === original.id);
    requestSceneDuplicate({ scene: original, onConfirm: (duplicate) => {
      dispatch({ type: 'INSERT_SCENE_AT', payload: { index: actual >= 0 ? actual + 1 : allScenes.length, scene: duplicate } });
    } });
  }, [dispatch, scenes, allScenes, requestSceneDuplicate]);

  const deleteScene = useCallback((id: string) => {
    dispatch({ type: 'DELETE_SCENE', payload: id });
  }, [dispatch]);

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
    if (selectModeRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    const { x, y, width, height } = range;
    const { text, committers } = buildCutPlan(scenes, COLUMNS, { x, y, width, height });
    if (text.length > 0) {
      await clipboardWrite(text);
      dispatch({ type: 'BATCH_START' });
      for (const c of committers) commitEdit(scenes[c.row].id, c.colKey, '');
      dispatch({ type: 'BATCH_COMMIT' });
      const items = committers.map(c => {
        const colIndex = COLUMNS.findIndex(col => col.key === c.colKey);
        return { cell: [Math.max(0, colIndex), c.row] as Item };
      });
      markFlash(committers.map(c => ({ rowKey: scenes[c.row].id, colKey: c.colKey })), items);
    }
    setContextMenu(null);
  }, [scenes, COLUMNS, commitEdit, dispatch, getEffectiveRange, markFlash]);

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
    const pastedRows = text.split(/\r\n|\n|\r/);
    handlePaste(cell, pastedRows.map(r => r.split('\t')));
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
    const pastedRows = text.split(/\r\n|\n|\r/);
    handlePaste([1, scenesRef.current.length] as Item, pastedRows.map(r => r.split('\t')));
    setContextMenu(null);
  }, [handlePaste]);

  const handlePasteAtRow = useCallback(async (row: number) => {
    const text = await clipboardRead();
    if (!text) return;
    const pastedRows = text.split(/\r\n|\n|\r/);
    handlePaste([1, row] as Item, pastedRows.map(r => r.split('\t')));
    setContextMenu(null);
  }, [handlePaste]);

  const handleClear = useCallback(() => {
    if (selectModeRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    dispatch({ type: 'BATCH_START' });
    const { x, y, width, height } = range;
    const damageList: { cell: Item }[] = [];
    const flashCells: { rowKey: string; colKey: string }[] = [];
    for (let r = y; r < y + height; r++) {
      if (r >= scenes.length) continue;
      for (let c = x; c < x + width; c++) {
        const key = COLUMNS[c]?.key;
        if (!key || key === 'actions') continue;
        commitEdit(scenes[r].id, key, '');
        damageList.push({ cell: [c, r] });
        flashCells.push({ rowKey: scenes[r].id, colKey: key });
      }
    }
    dispatch({ type: 'BATCH_COMMIT' });
    setTimeout(() => markFlash(flashCells, damageList), 0);
    setContextMenu(null);
  }, [scenes, COLUMNS, commitEdit, dispatch, getEffectiveRange, markFlash]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isImeConfirm(e) && !selectModeRef.current) {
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
    const penTouch = isTouchLike(lastPointerRef.current);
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
        setContextMenu({ x, y, row, col });
      }
      return;
    }
    if (col >= 0) {
      // Painted control cells own their clicks (add · trash). Repaint once on
      // the next frame so the ~90ms press flash animates even when the action
      // changes no grid data.
      const content = getCellContent(cell);
      if (isControlCell(content)) requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
      return;
    }
    if (e.isDoubleClick) {
      const prev = lastMarkerClickRef.current;
      const sameCell = prev !== null && prev.col === col && prev.row === row;
      lastMarkerClickRef.current = { col, row };
      if (sameCell && !penTouch) {
        // Double-CLICK (mouse) opens the scene sheet. Touch/pen double-taps do
        // not — the context menu's "Open Sheet" is the mobile path.
        if (!IS_COARSE && shiftHeld) {
          openSheetInPopoutAt(row);
        } else {
          openSheetAt(row);
        }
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
      setContextMenu({ x, y, row, col });
    }
  }, [scenes.length, openSheetAt, openSheetInPopoutAt, getCellContent]);

  /** Enter/Space on the painted trash fires it exactly once. */
  const onCellActivated = useCallback((cell: Item) => {
    const content = getCellContent(cell);
    const button = isKitGlyphCell(content) ? content.data : undefined;
    if (!button) {
      // A normal cell activation opens the cell editor.
      if (!readOnlyRef.current) setCellEditing(true);
      return;
    }
    if (readOnlyRef.current) return;
    pressControlCell(cell, button.label);
    button.onActivate?.();
    requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
  }, [getCellContent]);

  const onHeaderContextMenu = useCallback((colIndex: number, e: any) => {
    e.preventDefault();
    if (colIndex === -1) {
      const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
      const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
      setSortMenu({ x, y, colKey: 'sceneNumber', label: 'Scene #' });
      return;
    }
    const colKey = COLUMNS[colIndex]?.key;
    if (!colKey || colKey === 'actions') return;
    const label = COLUMNS[colIndex]?.label || colKey;
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setSortMenu({ x, y, colKey, label });
  }, [COLUMNS]);

  const cleanEmptyRows = useCallback(() => {
    const toDelete: string[] = [];
    for (const s of allScenes) {
      const isEmpty = !s.sceneNumber && !s.set && !s.description && !s.cast && !s.notes && !s.pageCount && !s.intExt && !s.dayNight;
      if (isEmpty) toDelete.push(s.id);
    }
    for (const id of toDelete) dispatch({ type: 'DELETE_SCENE', payload: id });
  }, [allScenes, dispatch]);

  const totalPagesDecimal = useMemo(() => allScenes.reduce((sum, s) => sum + (s.pageCountDecimal || 0), 0), [allScenes]);

  const hasSelection = gridSelection.current?.range !== undefined || gridSelection.rows.length > 0 || gridSelection.columns.length > 0;
  const hasActiveCell = gridSelection.current?.cell !== undefined || gridSelection.rows.length > 0;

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

  const headerContent = (
    <div className="flex items-center justify-end gap-1">
      <GlideFilter
        value={filterQuery}
        onChange={setFilterQuery}
        total={allScenes.length}
        shown={scenes.length}
        placeholder="Filter scenes…"
      />
      <Button variant="primary" cloud={accent} onClick={addScene} disabled={locked} data-presence-anchor="toolbar:glide:add-scene">
        <Plus className="w-3.5 h-3.5 shrink-0" /> Add Scene
      </Button>
      <DropdownMenu open={actionsOpen} onOpenChange={setActionsOpen} width="w-44" theme="light"
        trigger={
          <Button data-presence-anchor="toolbar:glide:edit">
            Edit
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        }
      >
        <DropdownItem onClick={() => { setActionsOpen(false); dispatch({type: 'SORT_SCENES'}); }} icon={<ArrowUpDown className="w-3.5 h-3.5" />} disabled={locked}>
          Sort by #
        </DropdownItem>
        <DropdownItem onClick={() => { setActionsOpen(false); cleanEmptyRows(); }} icon={<RotateCcw className="w-3.5 h-3.5" />} disabled={locked}>
          Clean Empty
        </DropdownItem>
        <DropdownDivider />
        <DropdownItem onClick={() => { setActionsOpen(false); fileInputRef.current?.click(); }} icon={<FileUp className="w-3.5 h-3.5" />} disabled={locked}>
          Import CSV
        </DropdownItem>
        <DropdownItem onClick={() => { setActionsOpen(false); exportBreakdownCSV(project); }} icon={<Download className="w-3.5 h-3.5" />}>
          Export Breakdown to CSV
        </DropdownItem>
      </DropdownMenu>

      <GlideViewMenu
        model={columnView}
        reveal
        align="right"
        theme="light"
        presenceAnchor="toolbar:glide:view"
        extraItems={(
          <>
            <DropdownItem onClick={() => { setFontSize(fontSize + 1.5); }} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
              Bigger
            </DropdownItem>
            <DropdownItem onClick={() => { setFontSize(fontSize - 1.5); }} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
              Smaller
            </DropdownItem>
            <DropdownItem onClick={() => { setFontSize(IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT); }} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
              Reset
            </DropdownItem>
            <DropdownDivider />
            <DropdownItem onClick={() => { setSmoothScroll(!smoothScroll); }} keepOpen icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}>
              Smooth scroll
            </DropdownItem>
            <DropdownDivider />
            <TableCopyDropdownItems summary={copySummary} onCopy={handleCopyTable} group="Copy" />
          </>
        )}
      />

      <DropdownMenu open={infoOpen} onOpenChange={setInfoOpen} width="w-48" theme="light"
        trigger={revealMenuTrigger({
          icon: <Info className="w-3.5 h-3.5 shrink-0" />,
          label: 'Info',
          presenceAnchor: 'toolbar:glide:info',
        })}
      >
        <div className="px-4 py-2.5 text-xs text-[color:var(--ui-text-faint)] space-y-1.5">
          <div className="flex items-center justify-between gap-6">
            <span className="font-medium text-[color:var(--ui-text-faint)] uppercase tracking-wider text-[10px]">Scenes</span>
            <span className="font-semibold text-[color:var(--ui-text-strong)]">{allScenes.length}</span>
          </div>
          <div className="flex items-center justify-between gap-6">
            <span className="font-medium text-[color:var(--ui-text-faint)] uppercase tracking-wider text-[10px]">Pages</span>
            <span className="font-semibold text-[color:var(--ui-text-strong)]">{formatPageCount(totalPagesDecimal)}</span>
          </div>
        </div>
      </DropdownMenu>

      <ToolbarDivider />
      <ScriptPaneToggle open={scriptPane.open} onToggle={() => scriptPane.setOpen(!scriptPane.open)} />
    </div>
  );

  return (
    <div className="flex-1 flex h-full min-h-0 w-full">
    <div className="flex-1 flex flex-col min-h-0 min-w-0">
      {headerTarget ? createPortal(headerContent, headerTarget) : (
        <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0">
          {headerContent}
        </div>
      )}

      {/* Grid */}
      <div
        ref={gridContainerRef}
        data-presence-grid="breakdown-glide"
        data-glide-visible-rows={scenes.length}
        data-glide-total-rows={allScenes.length}
        onPointerLeave={clearHover}
        style={{ position: 'relative', flex: 1, minHeight: 0, touchAction: 'none' }}
      >
        <DataEditor
          key={fontVersion}
          ref={gridRef}
          width={gridWidth}
          height={gridHeight}
          columns={glideColumns}
          rows={scenes.length}
          overscrollY={5 * Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT)}
          trailingRowOptions={{ hint: '' }}
          onRowAppended={addScene}
          getCellContent={getCellContent}
          onCellEdited={onCellEdited}
          getCellsForSelection={true}
          gridSelection={gridSelection}
          onGridSelectionChange={setGridSelection}
          theme={applyGlideHoverMode(createGlideTheme(fontSize), effectiveHoverMode)}
          rowHeight={Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT)}
          headerHeight={headerH}
          onKeyDown={onKeyDown}
          onDelete={onDelete}
          onPaste={handlePaste}
          onColumnResize={onColumnResize}
          onCellContextMenu={onCellContextMenu}
          onCellClicked={onCellClicked}
          onCellActivated={onCellActivated}
          onItemHovered={hoverState.onItemHovered}
          onFinishedEditing={() => setCellEditing(false)}
          customRenderers={controlCellRenderers}
          onHeaderContextMenu={onHeaderContextMenu}
          onVisibleRegionChanged={(range) => {
            const row = scenesRef.current[range.y];
            const col = COLUMNSRef.current[range.x];
            if (row && col) glideAnchorRef.current = { rowKey: row.id, colKey: col.key };
            presenceScroll.notify();
          }}
          provideEditor={provideEditor}
          rowMarkers={{ kind: 'clickable-number', width: IS_COARSE ? 72 : 50, startIndex: 1, theme: { bgCell: '#fafafa', accentLight: '#e8e8ec' } }}
          freezeColumns={1 + columnView.resolved.pinnedCount}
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
        <GlidePeerSelectionTags gridRef={gridRef} selections={peerSelectionRanges} activities={peerSelectionActivities} headerHeight={headerH} />
      </div>

      {/* Context Menu */}
      <ContextMenu open={!!contextMenu} x={contextMenu?.x ?? 0} y={contextMenu?.y ?? 0} onClose={() => setContextMenu(null)}>
        {contextMenu && contextMenu.row < scenes.length && (
          <>
            {contextMenu.col !== undefined && (
              <>
                <ContextMenuItem onClick={handleCopy} icon={<Copy className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection}>Copy</ContextMenuItem>
                <ContextMenuItem onClick={handleCut} icon={<Scissors className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection || locked || marqueeMode === 'tool'}>Cut</ContextMenuItem>
                {contextMenu.col >= 0 ? (
                  <ContextMenuItem onClick={handlePasteFromMenu} icon={<ClipboardPaste className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={!hasActiveCell || locked || marqueeMode === 'tool'}>Paste</ContextMenuItem>
                ) : (
                  <ContextMenuItem onClick={() => handlePasteAtRow(contextMenu.row)} icon={<ClipboardPaste className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={locked || marqueeMode === 'tool'}>Paste</ContextMenuItem>
                )}
                <ContextMenuItem onClick={handleClear} icon={<Trash2 className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection || locked || marqueeMode === 'tool'}>Clear</ContextMenuItem>
                <ContextMenuDivider />
              </>
            )}
            <TableCopyContextItems summary={copySummary} onCopy={handleCopyTable} />
            <ContextMenuDivider />
            <ContextMenuItem onClick={() => { insertSceneAt(contextMenu.row); setContextMenu(null); }} icon={<Plus className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={locked || marqueeMode === 'tool'}>Insert Above</ContextMenuItem>
            <ContextMenuItem onClick={() => { insertSceneAt(contextMenu.row + 1); setContextMenu(null); }} icon={<ArrowDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={locked || marqueeMode === 'tool'}>Insert Below</ContextMenuItem>
            <ContextMenuItem onClick={() => { duplicateSceneAt(contextMenu.row); setContextMenu(null); }} icon={<CopyPlus className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={locked || marqueeMode === 'tool'}>Duplicate</ContextMenuItem>
            <ContextMenuDivider />
            {!IS_COARSE && shiftHeld && onOpenSheetInPopout ? (
              <ContextMenuItem onClick={() => { openSheetInPopoutAt(contextMenu.row); setContextMenu(null); }} icon={<ExternalLink className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}>Open in New Window</ContextMenuItem>
            ) : (
              <ContextMenuItem onClick={() => { openSheetAt(contextMenu.row); setContextMenu(null); }} icon={<Eye className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}>Open Sheet</ContextMenuItem>
            )}
            <ContextMenuDivider />
            <ContextMenuItem
              onClick={() => {
                const range = getEffectiveRange();
                const rowCount = range ? range.height : 1;
                if (rowCount > 1 && range) {
                  const ids = scenes.slice(range.y, range.y + range.height).map(s => s.id);
                  const startScene = scenes[range.y];
                  setDeleteConfirm({ sceneId: ids.join(','), sceneNumber: `${rowCount} scenes` });
                } else {
                  const scene = scenes[contextMenu.row];
                  if (scene) {
                    setDeleteConfirm({ sceneId: scene.id, sceneNumber: scene.sceneNumber || String(contextMenu.row + 1) });
                  }
                }
                setContextMenu(null);
              }}
              variant="danger"
              icon={<Trash2 className="w-3 h-3" />}
              disabled={locked || marqueeMode === 'tool'}
            >
              {(() => {
                const range = getEffectiveRange();
                return range && range.height > 1 ? 'Delete Scenes' : 'Delete Scene';
              })()}
            </ContextMenuItem>
            {contextMenu.col !== undefined && (() => {
              const colKey = COLUMNS[contextMenu.col!]?.key;
              const isElementColumn = colKey && (colKey === 'cast' || colKey === 'set' || allBreakdownCategories.includes(colKey));
              if (!isElementColumn) return null;
              const colLabel = colKey ? (allBreakdownLabels[colKey] || COLUMNS[contextMenu.col!]?.label || colKey) : '';
              return (
                <>
                  <ContextMenuDivider />
                  <ContextMenuItem onClick={() => {
                    openSheetAt(contextMenu.row);
                    setContextMenu(null);
                  }} icon={<Eye className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}>
                    Go to Element Manager → {colLabel}
                  </ContextMenuItem>
                </>
              );
            })()}
          </>
        )}
        {contextMenu && contextMenu.row === scenes.length && (
          <ContextMenuItem onClick={handlePasteToAddRow} icon={<ClipboardPaste className="w-3 h-3 text-[color:var(--ui-text-faint)]" />} disabled={locked}>Paste</ContextMenuItem>
        )}
      </ContextMenu>

      {/* Sort Context Menu */}
      <ContextMenu open={!!sortMenu} x={sortMenu?.x ?? 0} y={sortMenu?.y ?? 0} onClose={() => setSortMenu(null)}>
        {sortMenu && (() => {
          const numericKeys = new Set(['pageCount', 'scriptDay']);
          const isNumeric = numericKeys.has(sortMenu.colKey);
          return (
            <>
              <ContextMenuItem
                onClick={() => { dispatch({ type: 'SORT_SCENES_BY', payload: { key: sortMenu.colKey, direction: 'asc' } }); setSortMenu(null); }}
                icon={<ArrowUp className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Smallest to Largest' : 'Sort A to Z'}
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => { dispatch({ type: 'SORT_SCENES_BY', payload: { key: sortMenu.colKey, direction: 'desc' } }); setSortMenu(null); }}
                icon={<ArrowDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                disabled={locked}
              >
                {isNumeric ? 'Sort Largest to Smallest' : 'Sort Z to A'}
              </ContextMenuItem>
            </>
          );
        })()}
      </ContextMenu>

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
          const ids = deleteConfirm.sceneId.split(',');
          if (ids.length > 1) dispatch({ type: 'BATCH_START' });
          for (const id of ids) deleteScene(id);
          if (ids.length > 1) dispatch({ type: 'BATCH_COMMIT' });
          if (suppressWarning) {
            suppressWarningFor24h('lemon_schedule_suppress_delete_warning');
          }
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
    </div>
  );
}
