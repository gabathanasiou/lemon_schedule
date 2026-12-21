import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import { clipboardWrite, clipboardRead } from './utils';
import { ChevronDown, FileUp, Download, ZoomIn, ZoomOut, RotateCcw, CheckSquare, Square, Copy, Scissors, ClipboardPaste, Trash2, ArrowUp, ArrowDown, Eye, EyeOff, Columns3, Monitor } from 'lucide-react';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from '../components/ContextMenu';
import DropdownMenu from '../components/DropdownMenu';
import DropdownItem from '../components/DropdownItem';
import DropdownDivider from '../components/DropdownDivider';
import CsvImportConfirmModal from '../components/import/CsvImportConfirmModal';
import { useDialog } from '../components/Dialog';
import { useSpreadsheetFontSize, SS_FONT_SIZE_DEFAULT, useGlideSmoothScroll, useKeyboardMode } from './persist';import { IS_COARSE, useHardwareKeyboard, isTouchLike } from './device';
import { applyGlideHoverMode, createGlideTheme, DEFAULT_GLIDE_HOVER_MODE, type GlideHoverMode } from './glideTheme';
import { normalizeGlideHoverMode, stampGlideCellRole } from './glideRoles';
import { applyGlideHoverTint, useGlideHoverState } from './glideHover';
import { usePortalTarget, useCurrentDocument } from './popoutTarget';
import { textCell, buildCopyText, planGlideCut, planGlideClear } from './glideCells';
import { createGlideCellEditor, type GlideColumnEditor, type GlideEditorOptions } from './glideEditor';
import { useGlidePasteInterception } from './glidePasteIntercept';
import { useGlideColumnWidths } from './glideColumns';
import { useDedupeCellCommit } from './glideEditGuard';
import { parseGlideClipboardTSV, planGridPaste, type PasteEdit, type PasteColumn, type PasteRange } from './glidePaste';
import { useGlideFill } from './glideFill';
import { useGlideFlash } from './useGlideFlash';
import { isImeConfirm } from './keys';
import { useGlidePeerSelection } from './useGlidePeerSelection';
import { useGlideOutsideDeselect } from './useGlideOutsideDeselect';
import { usePresenceScrollSurface } from './supabase/usePresenceScrollSurface';
import { GlidePeerSelectionTags } from '../components/GlidePeerSelectionTags';
import { registerPresenceGridScope, type PresenceGridScope } from './presenceResolvers';
import { useFollowView } from './supabase/useFollowView';
import type { AppPlace } from './appNav';
import { effectiveGridRange, reconcileGlideSelection, resolveFollowScrollTarget, resolveKeyIndex } from './glideSelection';
import Button from '../components/Button';
import { GlideColumnManagerDialog, GlideViewMenu, type GlideColumnSpec } from '@gabriel/ui-kit';
import DropdownSubmenu from '../components/DropdownSubmenu';
import {
  canReorderGlideShellColumn,
  deferGlidePickerOpen,
  glideManagerHoverColor,
  glideManagerRowTheme,
  glideRowSelected,
  glideScopedCategoryKey,
  glideSelectedRowIndices,
  isGlideCopySyntheticKey,
  projectGlideCopyColumns,
  quietDestructiveGlyphs,
} from './glideShellRows';
import { resolveConfigurableGlideViewKey, useGlideColumnView, type GlideBuiltinColumnPreset } from './glideColumnView';
import { TableCopyContextItems, TableCopyDropdownItems } from '../components/TableCopyMenu';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyColumn, type TableCopyInput, type TableCopyScope } from './tableCopy';
import {
  kitGlyphCell,
  kitPickerCell,
  controlCellRenderers,
  actionFieldCellText,
  CONTROL_LANE,
  isControlCell,
  isControlHit,
  isKitActionFieldCell,
  isKitGlyphCell,
  isKitGlyphGroupCell,
  isKitPickerCell,
  pressControlCell,
  wrapActionFieldActivation,
} from '@gabriel/ui-kit/glide-controls';
import { filterGlideRows } from './glideFilter';
import type { Project } from '../types';

// ---- Generic database "glide" grid shell ------------------------------------
//
// One DataEditor spreadsheet engine shared by every flat database view (crew,
// locations, future DBs). All database-specific behavior (row building, cell
// commits, category creation, paste, CSV, sort, delete) lives in a config
// object; this shell owns the grid state, keyboard, menus and rendering.

export interface GlideColumnDef {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'center' | 'right';
  /** category columns are autocomplete dropdowns that create new categories.
   *  computed columns are read-only derived values (never edited/copied as
   *  edit targets). */
  kind?: 'text' | 'category' | 'computed';
  /** Category columns: allow committing a typed value that is not in the
   *  catalogue (the "Add …" row). Defaults true; crew roles are a fixed
   *  catalogue (new roles come from the Crew Manager), location types can be
   *  created from the grid. */
  allowFreeText?: boolean;
  /** false disables Clear for the column (category columns are required). */
  clearable?: boolean;
  placeholder?: string;
  /** Comma-list column: a range fill replaces each row's whole list, so it
   *  confirms first (roadmap 144). */
  multiValue?: boolean;
  /** Item 147 — when present, the column edits as a multi-select entity
   *  dropdown over these items (labels); the committed value stays the
   *  comma-joined label list. */
  entityItems?: (project: Project) => { id: string; name: string }[];
  /** Text columns: force typed values UPPERCASE live (e.g. crew names). */
  uppercase?: boolean;
  /** Column manager group heading (roadmap 402). */
  group?: string;
  /** Identity field that may be frozen; defaults to the first non-actions column. */
  identity?: boolean;
  /** Structural column: always visible, pinned leading, never reordered. */
  locked?: boolean;
  /** Default visibility outside All (defaults true). */
  defaultVisible?: boolean;
  /** Column manager priority hint (lower = more essential). */
  priority?: number;
  /** Optional searchable column description (402 manager). */
  description?: string;
}

/** Context for a host-supplied cell renderer (roadmap 330 Element Manager). */
export interface GlideShellCellContext {
  row: GlideRow;
  rowIndex: number;
  colDef: GlideColumnDef;
  colKey: string;
  colIndex: number;
  project: Project;
  /** Effective editability (`locked || kbLocked`) for text editing/overlays. */
  readOnly: boolean;
  /** True when the grid itself is locked/read-only (reader/viewer). Action
   *  lanes (lock/unlock, View, Delete) stay live when only `kbLocked` is set
   *  (iPad soft keyboard off) — `locked` alone disables them. */
  locked: boolean;
  /** Coarse/keyboard-locked grids refuse text/overlay edits only. */
  kbLocked: boolean;
  hovered: boolean;
  /** True when the pointer is anywhere on this cell's row (always supplied by
   *  the shell; optional so lightweight host/test fixtures stay compatible). */
  rowHovered?: boolean;
  /** True when this row is selected, in the active/stacked range, or focused. */
  rowSelected?: boolean;
  /** Convenience = rowHovered || rowSelected (reveal per-row contextual actions). */
  rowActive?: boolean;
}

/** Toolbar context for hosts that render their own header controls inside the
 *  shared full-height shell (keeps the View menu + copy menu wired). */
export interface GlideShellToolbarContext {
  columnView: ReturnType<typeof useGlideColumnView>;
  copySummary: ReturnType<typeof summarizeTableCopy>;
  handleCopyTable: (scope: TableCopyScope) => void;
  fontSize: number;
  setFontSize: (n: number) => void;
  smoothScroll: boolean;
  setSmoothScroll: (v: boolean) => void;
  allRows: GlideRow[];
  rows: GlideRow[];
}

/** Imperative helpers for search jumps / shared selection by record identity. */
export interface GlideShellApi {
  scrollToRowKey(rowKey: string, opts?: { select?: boolean; colKey?: string }): boolean;
  selectRowKey(rowKey: string, colKey?: string): boolean;
}

/** A flat grid row. `categoryKey`/`categoryLabel` anchor the category column
 *  (role/type); the config also stores the category label under the category
 *  column's key so copy/cut/paste read it like any other field. */
export interface GlideRow extends Record<string, string> {
  key: string;
  categoryKey: string;
  categoryLabel: string;
}

export interface GlideCategory {
  key: string;
  label: string;
  /** Accordion group (crew role department). Categories without a group open
   *  as a flat list. */
  group?: string;
}

export interface GlidePasteNewRow {
  categoryKey: string | null;
  categoryLabel: string;
  values: Record<string, string>;
}

export interface GlidePastePlan {
  editRows: PasteEdit[];
  newRows: GlidePasteNewRow[];
}

export interface GlideCsvImport {
  count: number;
  newCategories: { key: string; label: string }[];
}

export interface GlideInfoCount {
  label: string;
  count: number;
}

export interface GlideShellConfig {
  /** Storage-key fragment for per-database column widths, e.g. 'crew'. */
  widthStorageKey: string;
  /** Decorative hover policy for this grid (`none` | `cell` | `row`). */
  hoverMode?: GlideHoverMode;
  /** Presence scope (roadmap 234): the stable id of this logical grid shared
   *  by every client (`crew-glide`, `locations-glide`) — peer selections
   *  publish/render per instance under it. */
  presenceScope: string;
  /** Full-page host capability (roadmap 439): opt in to the personal column
   *  view, Columns manager, header column actions and direct header drag.
   *  Defaults false so embedded/nested shells never expose column management
   *  or read stale personal layouts. */
  configurableColumns?: boolean;
  /** Host built-in column views between All and personal presets (shared by
   *  the View menu and Columns dialog, resolved live against available specs). */
  builtinPresets?: readonly GlideBuiltinColumnPreset[];
  /** Host built-in preset used as the default layout before a personal layout
   *  is stored (e.g. Element Manager's Summary default). */
  defaultPresetId?: string | null;
  /** Show the frozen row-number gutter (default true). False omits Glide's
   *  rowMarkers prop entirely (rowMarkerOffset 0) — e.g. Element Manager. */
  rowMarkers?: boolean;
  /** Alias for `rowMarkers: false` (explicit hide form). */
  hideRowNumbers?: boolean;
  /** Follow place (roadmap 229/172): the App place this grid is the view of,
   *  so the row filter mirrors while following. */
  followPlace: Pick<AppPlace, 'tab' | 'sub' | 'mode'>;
  columnDefs: GlideColumnDef[];
  buildRows(project: Project): GlideRow[];
  categories(project: Project): GlideCategory[];
  resolveCategoryKey(text: string, categories: GlideCategory[]): string | null;
  commitEdit(dispatch: (action: any) => void, row: GlideRow, colKey: string, newVal: string, project: Project): void;
  /** Trailing-add-row creation. The optional fifth `categoryKey` is the
   *  workspace's active role/type when the grid is scoped to one sidebar
   *  category (undefined in the mixed All view / empty grid). */
  createFromAddRow(dispatch: (action: any) => void, colKey: string, val: string, project: Project, categoryKey?: string): void;
  planPaste(target: Item, values: readonly (readonly string[])[], rows: GlideRow[], columns: PasteColumn[], selection: PasteRange | null | undefined, project: Project): GlidePastePlan;
  commitPaste(dispatch: (action: any) => void, plan: GlidePastePlan, rows: GlideRow[], project: Project): void;
  deleteRow(dispatch: (action: any) => void, row: GlideRow): void;
  /** Optional multi-row delete (one batch/undo). When absent the shell falls
   *  back to calling deleteRow per row. */
  deleteRows?: (dispatch: (action: any) => void, rows: GlideRow[]) => void;
  sortAction(dispatch: (action: any) => void, key: string, direction: 'asc' | 'desc'): void;
  parseCSV(file: File, project: Project): Promise<GlideCsvImport>;
  commitImport(dispatch: (action: any) => void, result: GlideCsvImport, project: Project): void;
  exportCSV(project: Project): void;
  labels: {
    infoTitle: string;
    infoCounts(rows: GlideRow[], project: Project): GlideInfoCount[];
    importTitle: string;
    importNoun: string;
    importSummary: string;
    exportNoun: string;
    goToManager(row: GlideRow): string;
  };
  /** Optional extra header actions (item 148 — Crew Glide → Links). */
  renderHeaderActions?: (ctx: { dispatch: (action: any) => void; readOnly: boolean; project: Project }) => React.ReactNode;
  /** External dependency for `buildRows` (e.g. a buffered manager's live rows). */
  rowsVersion?: unknown;
  /** Custom painted/text cell renderer (Element Manager: Board ID lock lane,
   *  computed day stats, View/Delete glyphs, read-only states). */
  renderCell?: (ctx: GlideShellCellContext) => GridCell | null | undefined;
  /** Host-owned toolbar (rendered in the same header portal as the default
   *  Edit/View chrome). */
  renderToolbar?: (ctx: GlideShellToolbarContext) => React.ReactNode;
  /** Extra controls appended inside the default header chrome (e.g. the
   *  manager workspace Classic/Glide switcher). Ignored with renderToolbar. */
  extraHeader?: React.ReactNode;
  /** Disable the shell's own GlideFilter follow publisher (host owns follow). */
  disableFollow?: boolean;
  /** Disable the header right-click sort actions (host has its own Sort menu).
   *  Personal column actions (Hide column / Manage columns / Show all) stay
   *  available. */
  disableHeaderSort?: boolean;
  /** Restrict vertical range fill to safe columns (e.g. never spread Board IDs). */
  canRangeFill?: (colKey: string) => boolean;
  /** Called when the grid's selected row changes (shared record selection).
   *  The row is supplied so workspaces can sync the active category. */
  onSelectionRowKeyChange?: (rowKey: string | null, row?: GlideRow | null) => void;
}


export const GlideGridShell: React.FC<{
  config: GlideShellConfig;
  headerTarget?: HTMLElement | null;
  onGoToManager?: (categoryKey: string, rowKey?: string) => void;
  apiRef?: React.MutableRefObject<GlideShellApi | null>;
  /** Pure repaint trigger (flash/rejection/lock visuals painted from live
   *  refs without rebuilding the grid config). */
  repaintToken?: unknown;
}> = ({ config, headerTarget, onGoToManager, apiRef, repaintToken }) => {
  const { state, dispatch, locked } = useProject();
  const currentDocument = useCurrentDocument();
  const project = state.present;
  const effectiveHoverMode = normalizeGlideHoverMode(config.hoverMode ?? DEFAULT_GLIDE_HOVER_MODE);
  const showRowMarkers = config.rowMarkers !== false && !config.hideRowNumbers;
  const configurableColumns = config.configurableColumns === true;
  const configurableViewKey = resolveConfigurableGlideViewKey(configurableColumns, undefined, config.presenceScope);

  const categories = useMemo(() => config.categories(project), [config, project]);
  const allRows = useMemo(() => config.buildRows(project), [config, project, config.rowsVersion]);
  /** Roadmap 172 — the grid indexes THIS list everywhere; filtering is
   *  display-only, so `allRows` stays the full dataset (e.g. search jump and
   *  selection) and the project itself is never rewritten. */
  const [filterQuery, setFilterQuery] = useState('');
  const rows = useMemo(
    () => filterGlideRows(allRows, filterQuery, row =>
      config.columnDefs
        .filter(c => c.key !== 'actions')
        .map(c => (c.kind === 'category' ? row.categoryLabel : String(row[c.key] ?? '')))
    ),
    [allRows, filterQuery, config.columnDefs],
  );
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const allRowsRef = useRef(allRows);
  allRowsRef.current = allRows;
  // The row filter is view state, not project data: a follower mirrors the
  // leader's query through the shared follow seam. Typing your own filter does
  // NOT end follow (same rule as scrolling) — the leader's next view sync wins.
  const filterRef = useRef(filterQuery);
  filterRef.current = filterQuery;
  useFollowView({
    place: config.followPlace,
    fields: [{ key: 'glideFilter', value: filterQuery }],
    enabled: !config.disableFollow,
    apply: view => {
      const next = view.glideFilter ?? '';
      if (next === filterRef.current) return;
      setFilterQuery(next);
    },
  });
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const readOnlyRef = useRef(locked);
  readOnlyRef.current = locked;
  const projectRef = useRef(project);
  projectRef.current = project;

  const portalTarget = usePortalTarget();
  const gridPortalRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    gridPortalRef.current = portalTarget ? portalTarget.querySelector('#portal') : document.getElementById('portal');
  }, [portalTarget]);

  // glide sizes to its CONTENT when width/height are omitted — a sparse grid
  // would shrink instead of filling the container. Measure the wrapper and
  // hand the size back to the DataEditor explicitly.
  const { ref: gridSizeRef, width: gridWidth, height: gridHeight, corners } = useGlideFill<HTMLDivElement>();

  const [columnWidths, setColumnWidth, resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_${config.widthStorageKey}_cols_${project.id}`);
  const [fontSize, setFontSizeBase] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  const [fontVersion, setFontVersion] = useState(0);
  const setFontSize = useCallback((n: number) => { setFontSizeBase(n); setFontVersion(v => v + 1); }, [setFontSizeBase]);
  const [smoothScroll, setSmoothScroll] = useGlideSmoothScroll();
  const [keyboardMode] = useKeyboardMode();
  const hwKeyboard = useHardwareKeyboard();
  const kbLocked = IS_COARSE && !hwKeyboard && keyboardMode === 'off';

  // Personal column view (roadmap 402): managed columns exclude the fixed
  // actions/trash lane; visibility/order/freeze/presets are stored per
  // user × project × grid, widths remain in the existing width prefs key.
  const allManagedColumns = useMemo(
    () => config.columnDefs.filter(c => c.key !== 'actions').map(c => ({ ...c, width: columnWidths[c.key] ?? c.width })),
    [config.columnDefs, columnWidths],
  );
  const actionsColumn = useMemo(() => {
    const base = config.columnDefs.find(c => c.key === 'actions');
    return base ? { ...base, width: columnWidths.actions ?? base.width } : null;
  }, [config.columnDefs, columnWidths]);
  const columnSpecs = useMemo<GlideColumnSpec[]>(() => {
    const managed = config.columnDefs.filter(c => c.key !== 'actions');
    const firstIdentity = managed.find(c => c.identity !== false)?.key;
    return managed.map(c => ({
      key: c.key,
      label: c.label || c.key,
      group: c.group ?? 'Columns',
      identity: c.identity ?? c.key === firstIdentity,
      locked: c.locked ?? false,
      defaultWidth: c.width,
      defaultVisible: c.defaultVisible,
      priority: c.priority,
      description: c.description,
    }));
  }, [config.columnDefs]);
  const columnView = useGlideColumnView({
    enabled: configurableColumns,
    gridKey: configurableViewKey,
    projectId: project.id,
    specs: columnSpecs,
    widths: columnWidths,
    setWidths: setAllColumnWidths,
    resetWidths: resetColumnWidths,
    defaultPresetId: config.defaultPresetId,
    builtinPresets: config.builtinPresets,
  });
  const COLUMNS = useMemo(() => {
    const byKey = new Map(allManagedColumns.map(c => [c.key, c]));
    const visible: typeof allManagedColumns = [];
    for (const key of columnView.resolved.visibleKeys) {
      const col = byKey.get(key);
      if (col) visible.push(col);
    }
    return actionsColumn ? [actionsColumn, ...visible] : visible;
  }, [actionsColumn, allManagedColumns, columnView.resolved.visibleKeys]);
  const COLUMNSRef = useRef(COLUMNS);
  COLUMNSRef.current = COLUMNS;

  /** Whole-table copy (roadmap 403): current-view columns in view order, and
   *  every permitted data column (including hidden ones) in effective order —
   *  the filtered row list above, never DOM/DOM-rendered rows. */
  const copyViewColumns = useMemo<TableCopyColumn[]>(
    () => projectGlideCopyColumns(COLUMNS),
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
        if (!isGlideCopySyntheticKey(col.key)) {
          ordered.push({ key: col.key, label: col.label || resolved.spec.label });
        }
      }
    }
    for (const col of allManagedColumns) {
      if (!seen.has(col.key)) {
        seen.add(col.key);
        if (!isGlideCopySyntheticKey(col.key)) {
          ordered.push({ key: col.key, label: col.label });
        }
      }
    }
    return ordered;
  }, [allManagedColumns, columnView.resolved.ordered]);
  const copyFiltered = filterQuery.trim().length > 0;
  const copyInput = useMemo<TableCopyInput<GlideRow>>(() => ({
    rows,
    viewColumns: copyViewColumns,
    allColumns: copyAllColumns,
    getValue: (row, key) => row?.[key] ?? '',
    filtered: copyFiltered,
    totalRowCount: allRows.length,
  }), [rows, copyViewColumns, copyAllColumns, copyFiltered, allRows.length]);
  const copySummary = useMemo(() => summarizeTableCopy(copyInput), [copyInput]);
  const handleCopyTable = useCallback((scope: TableCopyScope) => {
    setContextMenu(null);
    void copyTableToClipboard(copyInput, scope);
  }, [copyInput]);

  const glideColumns: GridColumn[] = useMemo(() => {
    const scale = fontSize / SS_FONT_SIZE_DEFAULT;
    const firstEditable = COLUMNS.find(c => c.key !== 'actions')?.key;
    return COLUMNS.map(c => {
      const base = { title: c.label, width: Math.round(c.width * scale) };
      if (c.key === 'actions') {
        // The trailing add row must not sit in the trash column.
        return {
          ...base,
          title: '',
          trailingRowOptions: { disabled: true },
        } as GridColumn;
      }
      if (c.key === firstEditable) {
        return { ...base, trailingRowOptions: { hint: 'Add' } } as GridColumn;
      }
      return base as GridColumn;
    });
  }, [COLUMNS, fontSize]);

  const onColumnResize = useCallback((_col: any, w: number, ci: number) => {
    const key = COLUMNSRef.current[ci]?.key;
    if (!key) return;
    const scale = fontSize / SS_FONT_SIZE_DEFAULT;
    setColumnWidth(key, Math.round(w / scale));
  }, [fontSize, setColumnWidth]);

  // Direct header drag: stable visible column keys; same-zone/pinned/locked/
  // group guards via propose; columnView.reorderColumn commits the layout once
  // (hidden columns keep their relative order and widths).
  const columnDragStateRef = useRef({
    enabled: configurableColumns,
    columns: COLUMNS,
    specs: columnView.resolved.specs,
    frozenKeys: columnView.resolved.frozenKeys,
    reorderColumn: columnView.reorderColumn,
  });
  columnDragStateRef.current = {
    enabled: configurableColumns,
    columns: COLUMNS,
    specs: columnView.resolved.specs,
    frozenKeys: columnView.resolved.frozenKeys,
    reorderColumn: columnView.reorderColumn,
  };
  const canMoveColumn = useCallback((fromIndex: number, toIndex: number): boolean => {
    const state = columnDragStateRef.current;
    if (!state.enabled) return false;
    return canReorderGlideShellColumn(state.columns, state.specs, state.frozenKeys, fromIndex, toIndex);
  }, []);
  const onColumnProposeMove = useCallback((fromIndex: number, toIndex: number) => canMoveColumn(fromIndex, toIndex), [canMoveColumn]);
  const onColumnMoved = useCallback((fromIndex: number, toIndex: number) => {
    if (!canMoveColumn(fromIndex, toIndex)) return;
    const state = columnDragStateRef.current;
    const from = state.columns[fromIndex];
    const to = state.columns[toIndex];
    if (!from || !to) return;
    state.reorderColumn?.(from.key, to.key);
  }, [canMoveColumn]);

  const [gridSelection, setGridSelection] = useState<GridSelection>({
    columns: CompactSelection.empty(),
    rows: CompactSelection.empty(),
  });
  const [cellEditing, setCellEditing] = useState(false);
  const headerH = Math.round(36 * fontSize / SS_FONT_SIZE_DEFAULT);
  const gridRef = useRef<DataEditorRef>(null);
  /** Timestamp of the last overlay editor close. Glide's grid marks ANY
   *  pointerup followed by another within 500ms as a double-click — including
   *  the panel-option pointerup that closed a picker — so a quick body click
   *  after choosing an option must not re-open the picker. */
  const lastEditorCloseAtRef = useRef(0);
  const rowKeySignature = useMemo(() => rows.map(r => r.key).join('\u0001'), [rows]);
  const hoverState = useGlideHoverState({
    hoverMode: effectiveHoverMode,
    gridRef,
    rowCount: rows.length,
    colCount: COLUMNS.length,
    rowSignature: rowKeySignature,
  });
  /** Repaint every cell of one row (row-contextual glyphs / hover mirror). */
  const damageRowCells = useCallback((row: number | null) => {
    if (row == null || row < 0 || row >= rowsRef.current.length) return;
    const colCount = COLUMNSRef.current.length;
    if (colCount <= 0) return;
    const damage: { cell: Item }[] = [];
    for (let c = 0; c < colCount; c++) damage.push({ cell: [c, row] as Item });
    gridRef.current?.updateCells(damage);
  }, []);
  const hoveredRowRef = useRef<number | null>(null);
  /** Clear the host hover wash AND Glide's own hover-info/cursor state. */
  const clearHover = useCallback(() => {
    const prevRow = hoveredRowRef.current;
    hoveredRowRef.current = null;
    hoverState.clearHover();
    gridRef.current?.clearHover();
    if (prevRow != null) damageRowCells(prevRow);
  }, [hoverState.clearHover, damageRowCells]);
  /** Hover policy paint + whole-row hover mirror for row-contextual cells. */
  const onItemHovered = useCallback((args: any) => {
    hoverState.onItemHovered(args);
    const loc = args?.location;
    const row = args?.kind === 'cell' && loc && loc[1] >= 0 && loc[1] < rowsRef.current.length ? loc[1] : null;
    const prev = hoveredRowRef.current;
    if (prev === row) return;
    hoveredRowRef.current = row;
    if (prev != null) damageRowCells(prev);
    if (row != null) damageRowCells(row);
  }, [hoverState.onItemHovered, damageRowCells]);
  /** Roadmap 364 — changed-cell flash: local batch edits mark the cells they
   *  wrote; peer edits diff the visible rows. */
  const flashColKeys = useMemo(
    () => COLUMNS.filter(c => c.key !== 'actions').map(c => c.key),
    [COLUMNS],
  );
  const { mark: markFlash, stamp: flashStamp, notifyLocal: notifyLocalFlash } = useGlideFlash({
    version: rows,
    snapshot: () => rowsRef.current.map(row => ({
      key: row.key,
      values: Object.fromEntries(flashColKeys.map(key => [key, String(row[key] ?? '')])),
    })),
    colKeys: flashColKeys,
    repaint: cells => gridRef.current?.updateCells(cells),
    toItem: (rowKey, colKey) => {
      const row = rowsRef.current.findIndex(r => r.key === rowKey);
      const col = COLUMNS.findIndex(c => c.key === colKey);
      return row >= 0 && col >= 0 ? [col, row] as Item : null;
    },
  });
  const gridSelectionRef = useRef(gridSelection);
  gridSelectionRef.current = gridSelection;
  /** Select one cell (in-cell action lanes select their row/cell FIRST, then
   *  run the action — same contract as InlineGlideTable/Breakdown). */
  const selectGridCell = useCallback((row: number, col: number) => {
    if (row < 0 || col < 0 || col >= COLUMNSRef.current.length) return;
    const next: GridSelection = {
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: {
        cell: [col, row] as Item,
        range: { x: col, y: row, width: 1, height: 1 },
        rangeStack: [],
      },
    };
    gridSelectionRef.current = next;
    setGridSelection(next);
    gridRef.current?.focus();
  }, []);

  // Row indices change when the filter changes — clear the selection before
  // paint/clipboard/rebroadcast instead of leaving it pointing at different
  // records.
  useLayoutEffect(() => {
    const cleared = { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
    gridSelectionRef.current = cleared;
    setGridSelection(cleared);
  }, [filterQuery]);

  // Peer selections (roadmap 234) — every mounted instance publishes its own
  // selection and paints the peers' ones under `config.presenceScope`.
  const presenceRowKeys = useMemo(() => rows.map(r => r.key), [rows]);
  const presenceColKeys = useMemo(() => COLUMNS.map(c => c.key), [COLUMNS]);
  // Known keys include hidden personal columns so a peer on a hidden field
  // gets quiet header activity instead of a ring on a neighbour (roadmap 401).
  const presenceKnownColKeys = useMemo(
    () => [...new Set([...config.columnDefs.map(c => c.key), ...COLUMNS.map(c => c.key)])],
    [config.columnDefs, COLUMNS],
  );
  const { ranges: peerSelectionRanges, activities: peerSelectionActivities } = useGlidePeerSelection({
    scope: config.presenceScope,
    selection: gridSelection,
    rowKeys: presenceRowKeys,
    colKeys: presenceColKeys,
    knownColKeys: presenceKnownColKeys,
    editing: cellEditing,
  });

  // Roadmap 401 — reconcile the local selection by stable row/column key when
  // rows or columns change (reorder/sort, delete row, column visibility):
  // surviving keys move; missing/hidden clears rather than retargeting.
  const prevSelectionLayoutRef = useRef<{ rowKeys: string[]; colKeys: string[] } | null>(null);
  const syncSelectionLayout = useCallback(() => {
    const prev = prevSelectionLayoutRef.current;
    const next = { rowKeys: presenceRowKeys, colKeys: presenceColKeys };
    prevSelectionLayoutRef.current = next;
    if (!prev) return;
    const prevSig = `${prev.rowKeys.join('\u0001')}\u0002${prev.colKeys.join('\u0001')}`;
    const nextSig = `${next.rowKeys.join('\u0001')}\u0002${next.colKeys.join('\u0001')}`;
    if (prevSig === nextSig) return;
    const result = reconcileGlideSelection(gridSelectionRef.current, prev, next);
    if (!result.changed) return;
    const nextSel = result.selection ?? { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
    gridSelectionRef.current = nextSel;
    setGridSelection(nextSel);
  }, [presenceRowKeys, presenceColKeys]);
  useLayoutEffect(() => {
    syncSelectionLayout();
  }, [syncSelectionLayout]);


  // Follow completeness (docs/PRESENCE.md): mirror this grid's top-left
  // visible cell under its own presence scope, so following a colleague who is
  // scrolling Crew/Locations lands on the same rows. Rows/columns travel by
  // stable key, never pixels.
  const visibleRegionRef = useRef<{ x: number; y: number } | null>(null);
  const presenceScroll = usePresenceScrollSurface({
    surface: config.presenceScope,
    sample: () => {
      const list = rowsRef.current;
      if (list.length === 0) return null;
      const vr = visibleRegionRef.current;
      const rowIndex = Math.max(0, Math.min(list.length - 1, vr?.y ?? 0));
      const colIndex = Math.max(0, Math.min(COLUMNSRef.current.length - 1, vr?.x ?? 0));
      return { key: `${list[rowIndex].key}|${COLUMNSRef.current[colIndex]?.key ?? ''}`, off: 0 };
    },
    apply: (sample) => {
      if (!gridRef.current) return;
      const target = resolveFollowScrollTarget(
        rowsRef.current.map(r => r.key),
        COLUMNSRef.current.map(c => c.key),
        sample.key,
      );
      // Hidden leader column: the row still scrolls; the column clamps to the
      // first visible data column without mutating the personal layout.
      if (!target) return;
      gridRef.current.scrollTo(target.colIndex, target.rowIndex, 'both', 0, 0, { vAlign: 'start', hAlign: 'start' });
    },
  });

  // Live-pointer grid scope (roadmap 236): the pointer chain probes THIS grid
  // (same recipe as InlineGlideTable / the Glide Breakdown) and the receiver
  // locates the cell with its own scroll and column widths.
  useEffect(() => {
    const scope: PresenceGridScope = {
      probe: (x, y) => {
        const args = gridRef.current?.getMouseArgsForPosition(x, y);
        if (!args || args.kind !== 'cell') return null;
        const [col, row] = args.location;
        const r = rowsRef.current[row];
        const colDef = COLUMNSRef.current[col];
        if (!r || !colDef) return null;
        const { x: bx, y: by, width: bw, height: bh } = args.bounds;
        const fx = bw > 0 ? Math.min(Math.max((x - bx) / bw, 0), 1) : 0.5;
        const fy = bh > 0 ? Math.min(Math.max((y - by) / bh, 0), 1) : 0.5;
        return { rowKey: r.key, colKey: colDef.key, rowIndex: row, colIndex: col, fx, fy };
      },
      locate: ({ rowKey, colKey }) => {
        const rows = rowsRef.current;
        const cols = COLUMNSRef.current;
        if (rows.length === 0 || cols.length === 0) return null;
        // Exact stable keys only — filtered/deleted row or hidden column hides
        // the pointer instead of landing on a neighbouring cell.
        const ri = resolveKeyIndex(rows.map(r => r.key), rowKey);
        const ci = resolveKeyIndex(cols.map(c => c.key), colKey);
        if (ri == null || ci == null) return null;
        const rect = gridRef.current?.getBounds(ci, ri);
        if (!rect) return null;
        // A cell scrolled out of the grid's own visible area must NOT paint a
        // pointer over unrelated chrome — hide it (hide-don't-fake).
        const container = gridSizeRef.current;
        if (container) {
          const cb = container.getBoundingClientRect();
          const overlapX = Math.min(rect.x + rect.width, cb.right) - Math.max(rect.x, cb.left);
          const overlapY = Math.min(rect.y + rect.height, cb.bottom) - Math.max(rect.y, cb.top);
          if (overlapX < 6 || overlapY < 6) return null;
        }
        return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
      },
    };
    return registerPresenceGridScope(config.presenceScope, scope);
  }, [config.presenceScope]);

  // Full repaint when the underlying data or columns change (Glide caches cells).
  useEffect(() => {
    gridRef.current?.updateCells(
      Array.from({ length: rows.length + 1 }, (_, r) =>
        Array.from({ length: COLUMNS.length }, (_, c) => ({ cell: [c, r] as Item }))
      ).flat()
    );
  }, [rows, COLUMNS, config.rowsVersion, repaintToken]);

  const categoryItems = useMemo(
    () => categories.map(c => ({ id: c.label, name: c.label, group: c.group })),
    [categories],
  );

  const glideEditors = useMemo<Record<string, GlideColumnEditor>>(() => {
    const editors: Record<string, GlideColumnEditor> = {};
    for (const c of config.columnDefs) {
      if (c.kind === 'category') {
        // Crew roles are grouped by department → accordion picker. Flat
        // categories (location types) stay open.
        editors[c.key] = {
          kind: 'entity',
          mode: 'single',
          displayMode: 'name',
          items: categoryItems,
          placeholder: c.placeholder || c.label,
          keepAlphabetical: true,
          browse: categoryItems.some(i => i.group) ? 'accordion' : 'open',
          allowFreeText: c.allowFreeText ?? true,
        };
      } else if (c.entityItems) {
        // Item 147 — entity autocomplete. `multiValue` columns (e.g. a crew
        // role's element categories) commit a comma-joined label list; single-
        // value columns (e.g. Per: Hour/Day/Flat) open a single-choice picker.
        // The catalogue is fixed: no "Add …" create row.
        editors[c.key] = { kind: 'entity', mode: c.multiValue ? 'multi' : 'single', displayMode: 'name', items: c.entityItems(project), placeholder: c.placeholder || c.label, allowFreeText: false };
      } else if (c.uppercase) {
        editors[c.key] = { kind: 'text', uppercase: true, placeholder: c.placeholder || c.label };
      }
    }
    return editors;
  }, [config.columnDefs, categoryItems, project]);

  // ONE stable provideEditor for the grid's lifetime — the current config
  // travels through a ref, so re-renders can never recreate the editor
  // components and remount an open overlay (in-progress typing survives).
  const editorOptsRef = useRef<GlideEditorOptions | null>(null);
  editorOptsRef.current = {
    readOnlyRef,
    columns: COLUMNS,
    getValue: (row: number, colKey: string) => String(rowsRef.current[row]?.[colKey] ?? ''),
    editors: glideEditors,
    portalRef: gridPortalRef,
    columnOffset: showRowMarkers ? 1 : 0,
  };
  const provideEditor = useMemo(() => createGlideCellEditor(() => editorOptsRef.current), []);

  /** Classic-matched alternating rows, shared across frozen + scrolling cells. */
  const getRowThemeOverride = useCallback(
    (row: number) => glideManagerRowTheme(row, rowsRef.current.length),
    [],
  );

  const getCellContent = useCallback(([col, row]: Item): GridCell => {
    const colDef = COLUMNSRef.current[col];
    if (!colDef) return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false }), { columnEditable: false, gridReadOnly: true });
    if (row >= rowsRef.current.length) {
      // The trailing add row is painted by Glide, not a data cell.
      return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false }), { columnEditable: false, gridReadOnly: true });
    }
    const r = rowsRef.current[row];
    if (!r) return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false }), { columnEditable: false, gridReadOnly: true });
    const readonlyCell = kbLocked || locked;
    const hovered = hoverState.isHovered(col, row);
    const rowHovered = hoveredRowRef.current === row;
    const rowSelected = glideRowSelected(gridSelectionRef.current, row);
    const rowActive = rowHovered || rowSelected;
    const finish = (cell: GridCell, columnEditable: boolean): GridCell => {
      const stamped = stampGlideCellRole(cell, { columnEditable, gridReadOnly: readonlyCell });
      const stamp = flashStamp(r.key, colDef.key);
      return stamp === undefined ? stamped : { ...stamped, lastUpdated: stamp };
    };
    const columnEditable = colDef.key !== 'actions' && colDef.kind !== 'computed' && !readonlyCell;
    const columnEditor = glideEditors[colDef.key];
    const canPick = columnEditable && (columnEditor?.kind === 'entity' || columnEditor?.kind === 'enum');
    /** Entity/enum text cells carry the kit picker chevron lane; single click
     *  on the lane opens the same overlay editor as double-click/Enter. */
    const pickerFromText = (source: GridCell): GridCell => {
      if (!canPick || source.kind !== GridCellKind.Text) return source;
      const src = source as any;
      if (src.readonly === true) return source;
      const value = String(src.displayData ?? src.data ?? '');
      const editorSeed = columnEditor && 'seedValue' in (columnEditor as any)
        ? (columnEditor as any).seedValue
        : undefined;
      const seed = editorSeed ?? r[colDef.key] ?? '';
      const actionLabel = `${colDef.label} for ${r.name || row + 1}`;
      const picker = kitPickerCell({
        value,
        seedValue: String(seed),
        label: actionLabel,
        placeholder: '—',
        align: colDef.align,
        onOpen: () => {
          if (readOnlyRef.current) return;
          // Select the cell first, then open the overlay after that selection
          // render settles: calling selectGridCell + openCellEditor in the
          // same native click handler can race when another cell/row was
          // already selected, leaving the overlay unopened.
          selectGridCell(row, col);
          deferGlidePickerOpen(() => {
            if (readOnlyRef.current) return;
            gridRef.current?.openCellEditor(col, row);
          });
        },
      }) as any;
      // The a11y grid mirror reads copyData as the cell's text — keep the
      // displayed value there, and announce the picker label as its action.
      const normalized = { ...picker, copyData: value, glideActionLabel: actionLabel };
      return (src.themeOverride ? { ...normalized, themeOverride: src.themeOverride } : normalized) as GridCell;
    };
    if (config.renderCell) {
      let custom = config.renderCell({
        row: r, rowIndex: row, colDef, colKey: colDef.key, colIndex: col, project,
        readOnly: readonlyCell, locked, kbLocked, hovered,
        rowHovered, rowSelected, rowActive,
      });
      if (custom) {
        // Repeated destructive glyphs sit neutral at rest; labels/lanes stay.
        custom = quietDestructiveGlyphs(custom, { hovered });
        // Action-field lanes select their cell FIRST, then run the action.
        if (isKitActionFieldCell(custom) && custom.data.action) {
          custom = wrapActionFieldActivation(custom, () => selectGridCell(row, col)) as GridCell;
        } else if (isKitGlyphCell(custom) && custom.data.onActivate) {
          const original = custom.data;
          custom = {
            ...custom,
            data: { ...original, onActivate: () => { selectGridCell(row, col); original.onActivate?.(); } },
          } as GridCell;
        } else if (isKitGlyphGroupCell(custom)) {
          const original = custom.data;
          custom = {
            ...custom,
            data: {
              ...original,
              buttons: original.buttons.map((b: any) => (b.onActivate
                ? { ...b, onActivate: () => { selectGridCell(row, col); b.onActivate?.(); } }
                : b)),
            },
          } as GridCell;
        } else if (isKitPickerCell(custom)) {
          const picker = custom as any;
          if (readonlyCell || !columnEditable) {
            // Locked/read-only grids degrade a host picker cell to plain text:
            // no chevron, no overlay, no hidden edit affordance.
            const data = picker.data ?? {};
            custom = textCell(String(data.value ?? ''), {
              readonly: true,
              allowOverlay: false,
              align: picker.contentAlign,
              themeOverride: picker.themeOverride,
            });
          } else {
            const originalOpen = picker.data?.onOpen;
            const shown = String(picker.data?.value ?? '');
            const actionLabel = picker.data?.label ? String(picker.data.label) : '';
            custom = {
              ...picker,
              copyData: shown,
              ...(actionLabel ? { glideActionLabel: picker.glideActionLabel ?? actionLabel } : {}),
              data: {
                ...picker.data,
                onOpen: () => {
                  if (readOnlyRef.current) return;
                  selectGridCell(row, col);
                  if (originalOpen) {
                    originalOpen();
                    return;
                  }
                  deferGlidePickerOpen(() => {
                    if (readOnlyRef.current) return;
                    gridRef.current?.openCellEditor(col, row);
                  });
                },
              },
            } as GridCell;
          }
        } else {
          // Host Text cells over an entity/enum column get the same picker
          // affordance; existing kitPicker/action-field cells are untouched.
          custom = pickerFromText(custom);
        }
        // Hover stays visible over the row stripe; a host's own cell band
        // (flash / rejected row) wins because applyGlideHoverTint skips it.
        custom = applyGlideHoverTint(custom, hovered, glideManagerHoverColor(readonlyCell));
        return finish(custom, columnEditable);
      }
    }
    if (colDef.key === 'actions') {
      if (readOnlyRef.current) return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false }), { columnEditable: false, gridReadOnly: true });
      const label = r.categoryLabel || r.key;
      return kitGlyphCell({
        icon: 'trash',
        label: `Delete ${label}`,
        tone: hovered ? 'danger' : 'neutral',
        lane: 'full',
        onActivate: () => {
          selectGridCell(row, col);
          clearHover();
          notifyLocalFlash();
          config.deleteRow(dispatch, r);
        },
      });
    }
    const raw = String(r[colDef.key] ?? '');
    const textSurface = pickerFromText(textCell(raw, {
      displayData: colDef.kind === 'category' ? r.categoryLabel : raw,
      readonly: readonlyCell,
      allowOverlay: !readonlyCell,
      align: colDef.align,
    }));
    const cell = applyGlideHoverTint(
      textSurface,
      hovered,
      glideManagerHoverColor(readonlyCell),
    );
    const stamped = finish(cell, !readonlyCell && colDef.kind !== 'computed');
    return stamped;
  }, [kbLocked, locked, config, dispatch, flashStamp, glideEditors, hoverState.isHovered, clearHover, project, selectGridCell, notifyLocalFlash]);

  // Selection repaint: row-contextual custom cells reveal/hide on the active
  // row/range; damage only rows whose selected state changed.
  const prevSelectedRowsRef = useRef<number[]>([]);
  useEffect(() => {
    const next = glideSelectedRowIndices(gridSelection, rowsRef.current.length);
    const prev = prevSelectedRowsRef.current;
    prevSelectedRowsRef.current = next;
    if (prev.length === 0 && next.length === 0) return;
    const prevSet = new Set(prev);
    const nextSet = new Set(next);
    const changed: number[] = [];
    for (const r of next) if (!prevSet.has(r)) changed.push(r);
    for (const r of prev) if (!nextSet.has(r)) changed.push(r);
    if (changed.length === 0) return;
    const colCount = COLUMNSRef.current.length;
    const rowCount = rowsRef.current.length;
    const damage: { cell: Item }[] = [];
    for (const r of changed) {
      if (r < 0 || r >= rowCount) continue;
      for (let c = 0; c < colCount; c++) damage.push({ cell: [c, r] as Item });
    }
    if (damage.length) gridRef.current?.updateCells(damage);
  }, [gridSelection, rows.length]);

  const commitEdit = useCallback((rowIdx: number, colKey: string, newVal: string) => {
    if (readOnlyRef.current) return;
    const r = rowsRef.current[rowIdx];
    if (!r) return;
    config.commitEdit(dispatch, r, colKey, newVal, projectRef.current);
  }, [config, dispatch]);

  /** Trailing add-row button: append a blank row; Glide opens the clicked
   *  cell on the new row (same native flow as the Breakdown/playground). */
  const addRow = useCallback(() => {
    if (readOnlyRef.current) return;
    const firstKey = config.columnDefs.find(c => c.key !== 'actions')?.key;
    if (firstKey) {
      notifyLocalFlash();
      const categoryKey = glideScopedCategoryKey(rowsRef.current);
      config.createFromAddRow(dispatch, firstKey, '', projectRef.current, categoryKey);
    }
  }, [config, dispatch, notifyLocalFlash]);

  /** Single-cell edit: no direct flash (typing needs no echo), but arm the
   *  local derived diff on every grid with this cell excluded here. */
  const commitSingleEdit = useCallback((rowIdx: number, colKey: string, value: string) => {
    const r = rowsRef.current[rowIdx];
    if (!r) return;
    notifyLocalFlash([{ rowKey: r.key, colKey }]);
    commitEdit(rowIdx, colKey, value);
  }, [commitEdit, notifyLocalFlash]);

  const dedupeCellCommit = useDedupeCellCommit();
  const dialog = useDialog();

  const onCellEdited = useCallback(([col, row]: Item, newValue: EditableGridCell) => {
    if (readOnlyRef.current) return;
    const colDef = COLUMNS[col];
    if (!colDef || colDef.key === 'actions' || colDef.kind === 'computed') return;
    if (row >= rowsRef.current.length) return;
    // Action-field cells stay CUSTOM while typing; their payload carries the
    // edited text (never the action lane).
    const text = newValue.kind === GridCellKind.Text
      ? newValue.data
      : actionFieldCellText(newValue);
    if (text === null || text === undefined) return;
    // Range fill (roadmap 139/144): a single edit committed while a multi-cell
    // selection is active writes that value down the SAME column — VERTICAL
    // only, since flat DBs mix column kinds (a Role never leaks into Phone).
    // The add row is exempt; one batch = one undo entry.
    const range = gridSelectionRef.current?.current?.range;
    const canFill = !config.canRangeFill || config.canRangeFill(colDef.key);
    if (canFill && range && range.height > 1 && col >= range.x && col < range.x + range.width) {
      const fillRows: number[] = [];
      for (let r = range.y; r < range.y + range.height; r++) {
        if (r < rowsRef.current.length) fillRows.push(r);
      }
      if (fillRows.length > 1) {
        const run = () => {
          // Arm derived diff + direct flash BEFORE the commit renders.
          markFlash(
            fillRows.map(r => ({ rowKey: rowsRef.current[r].key, colKey: colDef.key })),
            fillRows.map(r => ({ cell: [COLUMNS.findIndex(c => c.key === colDef.key), r] as Item })),
          );
          dispatch({ type: 'BATCH_START' });
          for (const r of fillRows) commitEdit(r, colDef.key, text);
          dispatch({ type: 'BATCH_COMMIT' });
        };
        // A comma-list column replaces every selected row's list — confirm
        // before nuking them. Cancel keeps the edit on just the edited row.
        if (colDef.multiValue) {
          void dialog.confirm({
            title: `Replace ${colDef.label} in ${fillRows.length} rows?`,
            message: `This replaces the existing ${colDef.label} in ${fillRows.length} rows with “${text}”.`,
            danger: true,
          }).then(ok => { if (ok) run(); else commitSingleEdit(row, colDef.key, text); });
        } else {
          run();
        }
        return;
      }
    }
    commitSingleEdit(row, colDef.key, text);
  }, [COLUMNS, commitEdit, commitSingleEdit, dedupeCellCommit, dispatch, dialog, markFlash, config]);

  const handlePaste = useCallback((target: Item, values: readonly (readonly string[])[]) => {
    if (readOnlyRef.current) return;
    syncSelectionLayout();
    const selection = gridSelectionRef.current?.current?.range ?? null;
    const rawPlan = config.planPaste(target, values, rowsRef.current, COLUMNS, selection, projectRef.current);
    const editableColKeys = new Set(COLUMNS.filter(c => c.key !== 'actions' && c.kind !== 'computed').map(c => c.key));
    const plan = {
      ...rawPlan,
      editRows: rawPlan.editRows.filter(e => editableColKeys.has(e.colKey)),
    };
    if (plan.editRows.length === 0 && plan.newRows.length === 0) return;
    // Mark BEFORE the paste dispatches so every grid arms the derived diff.
    markFlash(
      plan.editRows.map(e => ({ rowKey: rowsRef.current[e.row].key, colKey: e.colKey })),
      plan.editRows.map(e => {
        const colIndex = COLUMNS.findIndex(c => c.key === e.colKey);
        return { cell: [Math.max(0, colIndex), e.row] as Item };
      }),
    );
    config.commitPaste(dispatch, plan, rowsRef.current, projectRef.current);
  }, [COLUMNS, config, dispatch, markFlash, syncSelectionLayout]);

  const getEffectiveRange = useCallback((): { x: number; y: number; width: number; height: number } | null => {
    syncSelectionLayout();
    return effectiveGridRange(gridSelectionRef.current, rows.length, COLUMNS.length);
  }, [syncSelectionLayout, rows.length, COLUMNS.length]);

  const handleCopy = useCallback(async () => {
    const range = getEffectiveRange();
    if (!range) return;
    const text = buildCopyText(rows, COLUMNS, range);
    if (text.length > 0) await clipboardWrite(text);
    setContextMenu(null);
  }, [rows, COLUMNS, getEffectiveRange]);

  const handleCut = useCallback(async () => {
    if (readOnlyRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    const { text, committers } = planGlideCut(rows, COLUMNS, range, readOnlyRef.current);
    if (text.length > 0) {
      await clipboardWrite(text);
      // A locked grid must not write even if the lock lands while awaiting
      // the clipboard write.
      if (readOnlyRef.current) { setContextMenu(null); return; }
      if (committers.length > 0) {
        markFlash(
          committers.map(c => ({ rowKey: rows[c.row].key, colKey: c.colKey })),
          committers.map(c => {
            const colIndex = COLUMNS.findIndex(col => col.key === c.colKey);
            return { cell: [Math.max(0, colIndex), c.row] as Item };
          }),
        );
        dispatch({ type: 'BATCH_START' });
        for (const c of committers) commitEdit(c.row, c.colKey, '');
        dispatch({ type: 'BATCH_COMMIT' });
      }
    }
    setContextMenu(null);
  }, [rows, COLUMNS, commitEdit, dispatch, getEffectiveRange, markFlash]);

  const getPasteTarget = useCallback((): Item | null => {
    syncSelectionLayout();
    const sel = gridSelectionRef.current;
    let cell = sel.current?.cell;
    if (!cell && sel.rows.length > 0) {
      for (let i = 0; i < rowsRef.current.length; i++) {
        if (sel.rows.hasIndex(i)) { cell = [0, i] as Item; break; }
      }
    }
    return cell ?? null;
  }, [syncSelectionLayout]);

  const pasteTextAtSelection = useCallback((text: string) => {
    if (readOnlyRef.current) return;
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

  useGlidePasteInterception(pasteTextAtSelection);

  /**
   * Clear the selection as ONE batch. Also wired as Glide's `onDelete` (Delete
   * key + native cut event): Glide treats a non-boolean result as "I'll delete
   * it myself" and runs `deleteRange` → `onCellEdited` per cell outside our
   * batch, double-committing every cleared cell (extra undo entries + peer
   * echoes). We own the single batched commit and ALWAYS return `false` so
   * Glide's own delete pass never runs — including when locked (no writes).
   */
  const handleClear = useCallback((): boolean => {
    if (readOnlyRef.current) { setContextMenu(null); return false; }
    const range = getEffectiveRange();
    if (!range) { setContextMenu(null); return false; }
    const cells = planGlideClear(rows, COLUMNS, range, readOnlyRef.current);
    if (cells.length === 0) { setContextMenu(null); return false; }
    markFlash(
      cells.map(c => ({ rowKey: c.rowKey, colKey: c.colKey })),
      cells.map(c => ({ cell: [c.colIndex, c.row] as Item })),
    );
    dispatch({ type: 'BATCH_START' });
    for (const c of cells) commitEdit(c.row, c.colKey, '');
    dispatch({ type: 'BATCH_COMMIT' });
    setContextMenu(null);
    return false;
  }, [rows, COLUMNS, commitEdit, dispatch, getEffectiveRange, markFlash]);

  const deleteSelectedRows = useCallback(() => {
    if (readOnlyRef.current) { setContextMenu(null); return; }
    const rowsToDelete: number[] = [];
    if (gridSelectionRef.current?.current?.range) {
      const { y, height } = gridSelectionRef.current.current.range;
      for (let i = y; i < y + height; i++) rowsToDelete.push(i);
    } else {
      for (let i = 0; i < rowsRef.current.length; i++) {
        if (gridSelectionRef.current.rows.hasIndex(i)) rowsToDelete.push(i);
      }
    }
    const valid = rowsToDelete.filter(i => i < rowsRef.current.length);
    if (valid.length === 0) return;
    const targets = valid.map(i => rowsRef.current[i]).filter((r): r is GlideRow => !!r);
    notifyLocalFlash();
    dispatch({ type: 'BATCH_START' });
    if (config.deleteRows) {
      config.deleteRows(dispatch, targets);
    } else {
      for (const r of targets) config.deleteRow(dispatch, r);
    }
    dispatch({ type: 'BATCH_COMMIT' });
    setContextMenu(null);
  }, [config, dispatch, notifyLocalFlash]);

  // Physical keyboard (Cmd/Ctrl+C/X/V) — same rationale as the scenes glide.
  const clipboardShortcutsRef = useRef<{ copy: () => void; cut: () => void; paste: () => void }>({ copy: () => {}, cut: () => {}, paste: () => {} });
  clipboardShortcutsRef.current = { copy: handleCopy, cut: handleCut, paste: handlePasteFromMenu };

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
      else if (key === 'v') void h.paste();
    };
    doc.addEventListener('keydown', onKeyDown, true);
    return () => doc.removeEventListener('keydown', onKeyDown, true);
  }, [currentDocument]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; row: number; col?: number } | null>(null);
  const clearSelectionFromOutside = useCallback(() => {
    const sel = gridSelectionRef.current;
    if (!sel.current && sel.rows.length === 0 && sel.columns.length === 0) return;
    const empty = { columns: CompactSelection.empty(), rows: CompactSelection.empty() };
    gridSelectionRef.current = empty;
    setGridSelection(empty);
    setContextMenu(null);
  }, []);
  useGlideOutsideDeselect({
    rootRef: gridSizeRef,
    document: currentDocument,
    overlayOpen: cellEditing || !!contextMenu,
    onClear: clearSelectionFromOutside,
  });
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number; colKey: string; label: string } | null>(null);
  const [columnManagerOpen, setColumnManagerOpen] = useState(false);

  const onHeaderContextMenu = useCallback((colIndex: number, e: any) => {
    if (!configurableColumns && config.disableHeaderSort) return;
    e.preventDefault();
    const colKey = COLUMNS[colIndex]?.key;
    if (!colKey || colKey === 'actions') return;
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setSortMenu({ x, y, colKey, label: COLUMNS[colIndex]?.label || colKey });
  }, [COLUMNS, configurableColumns, config.disableHeaderSort]);

  const onCellContextMenu = useCallback((cell: Item, e: any) => {
    e.preventDefault();
    const [col, row] = cell;
    if (row < 0 || row > rows.length) return;
    if (col < 0 && row < rows.length) {
      setGridSelection({
        rows: CompactSelection.fromSingleSelection(row),
        columns: CompactSelection.empty(),
        current: { cell: [1, row] as Item, range: { x: 1, y: row, width: COLUMNS.length - 1, height: 1 }, rangeStack: [] },
      });
    }
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setContextMenu({ x, y, row, col });
  }, [rows.length, COLUMNS.length]);

  const onCellClicked = useCallback((cell: Item, e: any) => {
    const [col, row] = cell;
    if (row < 0 || row > rows.length) return;
    if (col >= 0 && row < rows.length) {
      const content = getCellContent(cell);
      // A picker overlay closes on the option's pointerup; Glide's 500ms
      // pointerup double-click heuristic would otherwise treat the next body
      // click as a double-click and immediately re-open the overlay. Suppress
      // that activation (the click still selects the cell on pointerdown);
      // a real lane click still opens the picker via the control renderer.
      if (
        e?.isDoubleClick === true
        && performance.now() - lastEditorCloseAtRef.current < 500
        && isKitPickerCell(content)
      ) {
        const laneHit = typeof e.localEventX === 'number'
          && typeof e.bounds?.width === 'number'
          && isControlHit(e.localEventX, e.bounds.width, CONTROL_LANE);
        if (!laneHit) {
          e.preventDefault?.();
          return;
        }
      }
      // Painted control cells own their clicks; repaint for the press flash.
      if (isControlCell(content)) requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
      return;
    }
    if (row === rows.length) return;
    if (col < 0) {
      // Row marker: select the row (pen/touch right-click opens the context menu).
      if (isTouchLike(e.pointerType) || e.button === 2) {
        const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
        const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
        setContextMenu({ x, y, row, col });
      }
      setGridSelection({
        rows: CompactSelection.fromSingleSelection(row),
        columns: CompactSelection.empty(),
        current: { cell: [1, row] as Item, range: { x: 1, y: row, width: COLUMNS.length - 1, height: 1 }, rangeStack: [] },
      });
      gridRef.current?.focus();
    }
  }, [rows.length, COLUMNS.length, getCellContent]);

  /** Enter/Space on a painted row action fires it once. */
  const onCellActivated = useCallback((cell: Item) => {
    const content = getCellContent(cell);
    if (isKitActionFieldCell(content)) {
      const editable = content.glideRole === 'editable' && !readOnlyRef.current;
      if (editable) {
        setCellEditing(true);
        return;
      }
      if (content.data.action?.onActivate) {
        pressControlCell(cell, content.data.action.label);
        content.data.action.onActivate();
        requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
      }
      return;
    }
    const button = isKitGlyphGroupCell(content)
      ? content.data.buttons[0]
      : isKitGlyphCell(content)
        ? content.data
        : undefined;
    if (!button) {
      // A normal cell activation opens the cell editor.
      if (!readOnlyRef.current) setCellEditing(true);
      return;
    }
    pressControlCell(cell, button.label);
    button.onActivate?.();
    requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
  }, [getCellContent]);

  /** Imperative scroll/select by stable row key (search jump + shared record
   *  selection across the classic table and Glide view). */
  const selectRowKey = useCallback((rowKey: string, colKey?: string): boolean => {
    const rowIndex = rowsRef.current.findIndex(r => r.key === rowKey);
    if (rowIndex < 0) return false;
    const cols = COLUMNSRef.current;
    let ci = colKey ? cols.findIndex(c => c.key === colKey) : cols.findIndex(c => c.key !== 'actions');
    if (ci < 0) ci = Math.max(0, cols.findIndex(c => c.key !== 'actions'));
    if (ci < 0) return false;
    const sel: GridSelection = {
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: { cell: [ci, rowIndex] as Item, range: { x: ci, y: rowIndex, width: 1, height: 1 }, rangeStack: [] },
    };
    gridSelectionRef.current = sel;
    setGridSelection(sel);
    return true;
  }, []);
  /** A scroll/select requested before the mounted grid has measured (e.g. a
   *  search jump that just switched category and remounted the shell) is
   *  replayed over a few frames once the grid has a real width/height. */
  const pendingScrollRef = useRef<{ rowKey: string; select?: boolean; colKey?: string } | null>(null);
  const scrollSeqRef = useRef(0);
  const applyScrollRequest = useCallback((req: { rowKey: string; select?: boolean; colKey?: string }): boolean => {
    const rowIndex = rowsRef.current.findIndex(r => r.key === req.rowKey);
    if (rowIndex < 0) return false;
    const cols = COLUMNSRef.current;
    let ci = req.colKey ? cols.findIndex(c => c.key === req.colKey) : cols.findIndex(c => c.key !== 'actions');
    if (ci < 0) ci = 0;
    if (gridRef.current) gridRef.current.scrollTo(ci, rowIndex, 'vertical', 0, 0, { vAlign: 'center' });
    if (req.select) selectRowKey(req.rowKey, req.colKey);
    return true;
  }, [selectRowKey]);
  const scheduleScrollRequest = useCallback((req: { rowKey: string; select?: boolean; colKey?: string }) => {
    const seq = ++scrollSeqRef.current;
    let frames = 0;
    const run = () => {
      if (scrollSeqRef.current !== seq) return;
      if (!rowsRef.current.some(r => r.key === req.rowKey)) return;
      applyScrollRequest(req);
      frames += 1;
      if (frames < 8) requestAnimationFrame(run);
    };
    requestAnimationFrame(run);
  }, [applyScrollRequest]);
  const scrollToRowKey = useCallback((rowKey: string, opts?: { select?: boolean; colKey?: string }): boolean => {
    const req = { rowKey, select: opts?.select, colKey: opts?.colKey };
    const present = rowsRef.current.some(r => r.key === rowKey);
    if (!present) {
      if (!allRowsRef.current.some(r => r.key === rowKey)) return false;
      // Hidden by the active view filter: reveal it first (search jump), then
      // replay the scroll/selection once the row list updates.
      filterRef.current = '';
      setFilterQuery('');
    }
    pendingScrollRef.current = req;
    if (present && gridWidth && gridHeight) {
      pendingScrollRef.current = null;
      scheduleScrollRequest(req);
    }
    return true;
  }, [scheduleScrollRequest, gridWidth, gridHeight]);
  useEffect(() => {
    if (!gridWidth || !gridHeight) return;
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;
    scheduleScrollRequest(pending);
  }, [gridWidth, gridHeight, rows, COLUMNS, scheduleScrollRequest]);
  if (apiRef) apiRef.current = { scrollToRowKey, selectRowKey };

  // Publish the selected row's stable key (shared selection by record identity).
  const onSelectionRowKeyChange = config.onSelectionRowKeyChange;
  useEffect(() => {
    if (!onSelectionRowKeyChange) return;
    let rowKey: string | null = null;
    let row: GlideRow | null = null;
    const cell = gridSelection.current?.cell;
    if (cell && cell[1] >= 0 && cell[1] < rows.length) {
      row = rows[cell[1]] ?? null;
      rowKey = row?.key ?? null;
    } else if (gridSelection.rows.length > 0) {
      for (let i = 0; i < rows.length; i++) {
        if (gridSelection.rows.hasIndex(i)) { row = rows[i] ?? null; rowKey = row?.key ?? null; break; }
      }
    }
    onSelectionRowKeyChange(rowKey, row);
  }, [gridSelection, rows, onSelectionRowKeyChange]);

  const hasSelection = gridSelection.current?.range !== undefined || gridSelection.rows.length > 0 || gridSelection.columns.length > 0;

  // ---- CSV import / export ---------------------------------------------------

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{ result: GlideCsvImport; fileName: string } | null>(null);

  const handleCSVFile = useCallback(async (file: File) => {
    try {
      const result = await config.parseCSV(file, projectRef.current);
      if (result.count === 0) return;
      setPendingImport({ result, fileName: file.name });
    } catch (_) {
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [config]);

  const [actionsOpen, setActionsOpen] = useState(false);
  // Menus/dialogs over the grid clear any stale hover wash (roadmap 416 R2).
  useEffect(() => {
    clearHover();
  }, [contextMenu, sortMenu, columnManagerOpen, actionsOpen, pendingImport, clearHover]);
  // Escape closes a header/toolbar menu and returns keyboard focus to the
  // grid (a submenu consumes Escape first while its root stays open; the
  // polling check waits for the whole menu tree to finish closing).
  const menusStateRef = useRef({ contextMenu, sortMenu, columnManagerOpen, actionsOpen });
  menusStateRef.current = { contextMenu, sortMenu, columnManagerOpen, actionsOpen };
  useEffect(() => {
    const doc = currentDocument;
    const viewAnchor = `toolbar:${config.presenceScope}:view`;
    const menusOpen = () => {
      const m = menusStateRef.current;
      if (m.contextMenu || m.sortMenu || m.columnManagerOpen || m.actionsOpen) return true;
      return !!doc.querySelector(
        `[data-presence-anchor="${viewAnchor}"][data-state="open"], [data-presence-anchor="${viewAnchor}"] [data-state="open"], [data-presence-anchor="${viewAnchor}"][aria-expanded="true"]`,
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !menusOpen()) return;
      let tries = 0;
      const check = () => {
        if (menusOpen()) {
          tries += 1;
          if (tries <= 20) window.setTimeout(check, 16);
          return;
        }
        gridRef.current?.focus();
      };
      window.setTimeout(check, 0);
    };
    doc.addEventListener('keydown', onKeyDown, true);
    return () => doc.removeEventListener('keydown', onKeyDown, true);
  }, [currentDocument, config.presenceScope]);

  const headerActions = config.renderHeaderActions?.({ dispatch, readOnly: locked, project });

  const toolbarCtx: GlideShellToolbarContext = {
    columnView, copySummary, handleCopyTable, fontSize, setFontSize, smoothScroll, setSmoothScroll, allRows, rows,
  };
  const defaultHeaderContent = (
    <div className="flex items-center justify-end gap-1">
      {headerActions}
      <DropdownMenu open={actionsOpen} onOpenChange={setActionsOpen} width="w-52" theme="light"
        trigger={
          <Button>
            Edit
            <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
          </Button>
        }
      >
        <DropdownItem onClick={() => { setActionsOpen(false); fileInputRef.current?.click(); }} icon={<FileUp className="w-3.5 h-3.5" />} disabled={locked}>
          Import {config.labels.importTitle.replace(/^Import\s+/, '')} CSV
        </DropdownItem>
        <DropdownDivider />
        <DropdownItem onClick={() => { setActionsOpen(false); config.exportCSV(project); }} icon={<Download className="w-3.5 h-3.5" />}>
          Export {config.labels.exportNoun} to CSV
        </DropdownItem>
      </DropdownMenu>

      {configurableColumns && (
        <GlideViewMenu
          model={columnView}
          reveal
          align="right"
          theme="light"
          presenceAnchor={`toolbar:${config.presenceScope}:view`}
          extraItems={(
            <>
              <DropdownSubmenu id="glide-shell-display" label="Display" icon={<Monitor className="w-3.5 h-3.5 shrink-0" />} width="w-48">
                <DropdownItem onClick={() => setFontSize(fontSize + 1.5)} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
                  Bigger
                </DropdownItem>
                <DropdownItem onClick={() => setFontSize(fontSize - 1.5)} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
                  Smaller
                </DropdownItem>
                <DropdownItem onClick={() => setFontSize(IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT)} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
                  Reset
                </DropdownItem>
                <DropdownDivider />
                <DropdownItem onClick={() => setSmoothScroll(!smoothScroll)} keepOpen icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}>
                  Smooth scroll
                </DropdownItem>
              </DropdownSubmenu>
              <DropdownDivider />
              <TableCopyDropdownItems summary={copySummary} onCopy={handleCopyTable} group="Copy" />
            </>
          )}
        />
      )}

      {config.extraHeader}
    </div>
  );
  const headerContent = config.renderToolbar ? <>{config.renderToolbar(toolbarCtx)}</> : defaultHeaderContent;

  return (
    <div
      className="flex-1 flex flex-col min-h-0 w-full"
      onKeyDownCapture={(e) => {
        // Alt+Enter (Option+Enter) on an editable action-field cell fires its
        // in-cell action (Board ID lock) without stealing plain Enter.
        if (e.key === 'Enter' && !isImeConfirm(e) && e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          const sel = gridSelectionRef.current?.current?.cell;
          if (sel) {
            const content = getCellContent(sel);
            if (isKitActionFieldCell(content) && content.data.action?.onActivate) {
              e.preventDefault();
              e.stopPropagation();
              pressControlCell(sel, content.data.action.label);
              content.data.action.onActivate();
              requestAnimationFrame(() => gridRef.current?.updateCells([{ cell: sel }]));
            }
          }
        }
      }}
    >
      <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleCSVFile(f); }} />
      {headerTarget ? createPortal(
        <div style={{ display: 'contents' }} onPointerDownCapture={clearHover}>{headerContent}</div>,
        headerTarget,
      ) : (
        <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0" onPointerDownCapture={clearHover}>
          {headerContent}
        </div>
      )}

      {/* Grid */}
      <div
        ref={gridSizeRef}
        data-presence-grid={config.presenceScope}
        data-glide-visible-rows={rows.length}
        data-glide-total-rows={allRows.length}
        onPointerLeave={clearHover}
        style={{ position: 'relative', flex: 1, minHeight: 0, touchAction: 'none' }}
      >
        <DataEditor
          key={fontVersion}
          ref={gridRef}
          width={gridWidth}
          height={gridHeight}
          columns={glideColumns}
          rows={rows.length}
          overscrollY={5 * Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT)}
          trailingRowOptions={{ hint: '' }}
          onRowAppended={addRow}
          getCellContent={getCellContent}
          onCellEdited={onCellEdited}
          getCellsForSelection={true}
          gridSelection={gridSelection}
          onGridSelectionChange={setGridSelection}
          onCellEditingStarted={() => setCellEditing(true)}
          onCellEditingStopped={() => { lastEditorCloseAtRef.current = performance.now(); setCellEditing(false); }}
          onVisibleRegionChanged={(range) => {
            visibleRegionRef.current = { x: range.x, y: range.y };
            presenceScroll.notify();
          }}
          theme={applyGlideHoverMode(createGlideTheme(fontSize), effectiveHoverMode, corners)}
          getRowThemeOverride={getRowThemeOverride}
          rowHeight={Math.round(34 * fontSize / SS_FONT_SIZE_DEFAULT)}
          headerHeight={headerH}
          onDelete={handleClear}
          onPaste={handlePaste}
          onColumnResize={onColumnResize}
          onColumnProposeMove={configurableColumns ? onColumnProposeMove : undefined}
          onColumnMoved={configurableColumns ? onColumnMoved : undefined}
          onCellContextMenu={onCellContextMenu}
          onCellClicked={onCellClicked}
          onCellActivated={onCellActivated}
          onItemHovered={onItemHovered}
          onFinishedEditing={() => { lastEditorCloseAtRef.current = performance.now(); setCellEditing(false); }}
          customRenderers={controlCellRenderers}
          onHeaderContextMenu={onHeaderContextMenu}
          provideEditor={provideEditor}
          {...(showRowMarkers ? {
            rowMarkers: { kind: 'clickable-number' as const, width: IS_COARSE ? 72 : 50, startIndex: 1, theme: { accentLight: '#e8e8ec' } },
          } : {})}
          freezeColumns={1 + (configurableColumns ? columnView.resolved.pinnedCount : 0)}
          editOnType
          rangeSelect={IS_COARSE && !hwKeyboard ? "cell" : "rect"}
          cellActivationBehavior="double-click"
          rowSelectionMode="single"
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
        {contextMenu && contextMenu.row < rows.length && (
          <>
            <ContextMenuItem onClick={() => void handleCopy()} icon={<Copy className="w-3.5 h-3.5" />}>
              Copy
            </ContextMenuItem>
            <ContextMenuItem onClick={() => void handleCut()} icon={<Scissors className="w-3.5 h-3.5" />} disabled={locked}>
              Cut
            </ContextMenuItem>
            <ContextMenuItem onClick={() => void handlePasteFromMenu()} icon={<ClipboardPaste className="w-3.5 h-3.5" />} disabled={locked}>
              Paste
            </ContextMenuItem>
            <ContextMenuItem onClick={handleClear} icon={<Trash2 className="w-3.5 h-3.5 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection || locked}>
              Clear
            </ContextMenuItem>
            <ContextMenuDivider />
            <TableCopyContextItems summary={copySummary} onCopy={handleCopyTable} />
            <ContextMenuDivider />
            {(() => {
              const row = rowsRef.current[contextMenu.row];
              if (!row) return null;
              if (!onGoToManager) return null;
              return (
                <ContextMenuItem
                  onClick={() => { onGoToManager(row.categoryKey, row.key); setContextMenu(null); }}
                  icon={<Eye className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                >
                  {config.labels.goToManager(row)}
                </ContextMenuItem>
              );
            })()}
            <ContextMenuDivider />
            <ContextMenuItem onClick={deleteSelectedRows} icon={<Trash2 className="w-3.5 h-3.5" />} variant="danger">
              Delete Row{gridSelectionRef.current.rows.length > 1 ? 's' : ''}
            </ContextMenuItem>
          </>
        )}
      </ContextMenu>

      {/* Header Context Menu — sort (when the host allows it) + personal
          column actions on opted-in full-page grids only (roadmap 439). */}
      <ContextMenu open={!!sortMenu} x={sortMenu?.x ?? 0} y={sortMenu?.y ?? 0} onClose={() => setSortMenu(null)} label={configurableColumns ? 'Column options' : undefined}>
        {sortMenu && (() => {
          const spec = configurableColumns ? columnView.resolved.specs.find(s => s.key === sortMenu.colKey) : undefined;
          const canHide = !!spec
            && !spec.locked
            && columnView.resolved.visibleKeys.length > 1
            && columnView.resolved.visibleKeys.includes(sortMenu.colKey);
          const hasHidden = configurableColumns && columnView.resolved.hiddenCount > 0;
          return (
            <>
              {!config.disableHeaderSort && (
                <>
                  <ContextMenuItem
                    onClick={() => {
                      config.sortAction(dispatch, sortMenu.colKey, 'asc');
                      notifyLocalFlash();
                      setSortMenu(null);
                    }}
                    icon={<ArrowUp className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                    disabled={locked}
                  >
                    Sort A to Z
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => {
                      config.sortAction(dispatch, sortMenu.colKey, 'desc');
                      notifyLocalFlash();
                      setSortMenu(null);
                    }}
                    icon={<ArrowDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                    disabled={locked}
                  >
                    Sort Z to A
                  </ContextMenuItem>
                  {configurableColumns && <ContextMenuDivider />}
                </>
              )}
              {configurableColumns && spec && (
                <ContextMenuItem
                  onClick={() => { if (canHide) columnView.toggleColumn(sortMenu.colKey, false); setSortMenu(null); }}
                  icon={<EyeOff className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                  disabled={!canHide}
                >
                  Hide “{sortMenu.label}”
                </ContextMenuItem>
              )}
              {configurableColumns && (
                <>
                  <ContextMenuItem
                    onClick={() => { setSortMenu(null); setColumnManagerOpen(true); }}
                    icon={<Columns3 className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                  >
                    Manage columns…
                  </ContextMenuItem>
                  {hasHidden && (
                    <ContextMenuItem
                      onClick={() => { columnView.showAll(); setSortMenu(null); }}
                      icon={<Eye className="w-3 h-3 text-[color:var(--ui-text-faint)]" />}
                    >
                      Show all columns
                    </ContextMenuItem>
                  )}
                </>
              )}
            </>
          );
        })()}
      </ContextMenu>

      {configurableColumns && (
        <GlideColumnManagerDialog
          open={columnManagerOpen}
          onClose={() => setColumnManagerOpen(false)}
          model={columnView}
          theme="light"
        />
      )}

      {/* CSV import review */}
      <CsvImportConfirmModal
        open={!!pendingImport}
        title={config.labels.importTitle}
        result={pendingImport?.result ?? null}
        fileName={pendingImport?.fileName ?? ''}
        importNoun={config.labels.importNoun}
        importSummary={config.labels.importSummary}
        onClose={() => setPendingImport(null)}
        onImport={() => {
          if (!pendingImport) return;
          config.commitImport(dispatch, pendingImport.result, project);
          notifyLocalFlash();
          setPendingImport(null);
        }}
      />
    </div>
  );
};

/** Default category-aware paste planner — the common case for category DBs. */
export function buildCategoryPastePlan<R extends GlidePasteNewRow>(
  target: Item,
  values: readonly (readonly string[])[],
  rows: GlideRow[],
  columns: PasteColumn[],
  selection: PasteRange | null | undefined,
  buildNewRow: (raw: Record<string, string>) => R,
): GlidePastePlan {
  const plan = planGridPaste<R>(target, values, rows.length, columns, selection, buildNewRow);
  return { editRows: plan.editRows, newRows: plan.newRows };
}
