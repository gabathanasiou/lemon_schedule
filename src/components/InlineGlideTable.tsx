import { createPortal } from 'react-dom';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isImeConfirm } from '../lib/keys';
import DataEditor, {
  GridCellKind,
  type GridCell,
  type GridColumn,
  type Item,
  type GridSelection,
  type Rectangle,
  type EditableGridCell,
  type DataEditorRef,
  type DataEditorProps,
  CompactSelection,
} from '@glideapps/glide-data-grid';
import '@glideapps/glide-data-grid/dist/index.css';
import { ClipboardPaste, Copy, Scissors, Trash2 } from 'lucide-react';
import { useSpreadsheetFontSize, SS_FONT_SIZE_DEFAULT, useGlideSmoothScroll } from '../lib/persist';
import {
  glideColumnListSignature,
  nextGlideColumnWidths,
  orderGlideCopyColumns,
  resolveGlideInlineViewKey,
  resolveGlideSelectionCacheKey,
  useGlideColumnView,
} from '../lib/glideColumnView';
import { useProject } from '../store';
import { IS_COARSE } from '../lib/device';
import { applyGlideHoverMode, createGlideTheme, DEFAULT_GLIDE_HOVER_MODE, type GlideHoverMode } from '../lib/glideTheme';
import { GlideViewMenu, remapGlideSpan, useKitTheme, type GlideColumnSpec } from '@gabriel/ui-kit';
import {
  isGlideCellEditable,
  isGlideCellHovered,
  isGlideCellSelectable,
  normalizeGlideHoverMode,
  resolveGlideCellRole,
  stampGlideCellRole,
  withGlideCellRole,
  type GlideCellRole,
} from '../lib/glideRoles';
import {
  kitGlyphCell,
  kitGlyphGroupCell,
  kitPickerCell,
  controlCellRenderers,
  actionFieldCellText,
  isControlCell,
  isKitActionFieldCell,
  isKitGlyphCell,
  isKitGlyphGroupCell,
  pressControlCell,
  withGlideRoleSurface,
  wrapActionFieldActivation,
} from '@gabriel/ui-kit/glide-controls';
import { GLIDE_SCROLL_GUTTER, useGlideFill } from '../lib/glideFill';
import { drawLabelDots, type CellLabels } from '../lib/glideLabelDots';
import { textCell, buildCopyText, buildCutPlan, infoGlyphCell, infoGlyphRenderer, colorSwatchRenderer, disclosureGlyphRenderer, multiActionFieldRenderer, isMultiActionFieldCell, isMultiActionFieldLaneHit, isMultiActionStateIconHit, multiActionFieldCellText, wrapMultiActionFieldActivation, isGlideCellGlyphHit, type MultiActionGlyphButton } from '../lib/glideCells';
import { expandRangeFill, parseGlideClipboardTSV, planGridPaste, type PasteEdit } from '../lib/glidePaste';
import { useGlidePasteInterception } from '../lib/glidePasteIntercept';
import { createGlideCellEditor, formulaCommitValue, scheduleLinkCommitValue, useGlideEscapeCancel, type GlideColumnEditor, type GlideEditorOptions } from '../lib/glideEditor';
import { isInlineArithmeticText } from '../lib/relativeExpression';
import type { BudgetLineSource } from '../types';
import { usePortalTarget, useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { useGlidePeerSelection } from '../lib/useGlidePeerSelection';
import { useGlideOutsideDeselect } from '../lib/useGlideOutsideDeselect';
import { snapshotGlideRows } from '../lib/glideFlash';
import { useGlideFlash } from '../lib/useGlideFlash';
import { usePresenceScrollSurface } from '../lib/supabase/usePresenceScrollSurface';
import { registerPresenceGridScope, type PresenceGridScope } from '../lib/presenceResolvers';
import { GlidePeerSelectionTags } from './GlidePeerSelectionTags';
import {
  adoptGlideCachedSelection,
  effectiveGridRange,
  reconcileGlideSelection,
  resolveFollowScrollTarget,
  resolveGlideCachedScopeSelection,
  resolveKeyIndex,
  type GlideCachedSelection,
} from '../lib/glideSelection';
import { clipboardRead, clipboardWrite } from '../lib/utils';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from './ContextMenu';
import { CellActionChooser } from './CellActionChooser';
import { FloatingTooltip } from './FloatingTooltip';
import DropdownDivider from './DropdownDivider';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyColumn, type TableCopyInput, type TableCopyScope } from '../lib/tableCopy';
import {
  parentKeyForRow, resolveGlideScrollAnchor, resolveGlideViewRestore,
  type GlideViewRestore, type GlideViewState,
} from '../lib/glideViewState';

/**
 * Inline Glide table — a compact, self-sizing spreadsheet embedded in a page
 * card (the Day Times grids are the first consumer; manager pages can reuse
 * it). It owns the generic grid mechanics so callers only supply data + cell
 * rendering:
 *  - columns auto-fit the card width (no horizontal scroll),
 *  - the grid is exactly as tall as its rows (no vertical scroll, no wheel
 *    trapping), with `overflow: hidden` on the scroller,
 *  - overlay editing, multi-cell selection, fill-down, copy/cut/paste/clear
 *    (each operation commits ONCE via `onCommit`),
 *  - centered column headers to match centered cells.
 *
 * Caller contract: `getCellContent` renders one cell; `onCommit` applies a
 * whole operation's edits in one go (one undo entry); `editableKeys` lists the
 * writable columns (paste/cut/clear/fill skip everything else).
 */
export interface InlineGlideColumn {
  key: string;
  label: string;
  /** Preferred width — scaled to fit the card. */
  width: number;
  align?: 'left' | 'center' | 'right';
  /** Semantic column role hint — `calculated` paints the header ƒ cue. */
  role?: GlideCellRole;
  /** Manager checklist group heading (default 'Columns'). */
  group?: string;
  /** Identity field that may be frozen to the leading edge. Defaults to the
   *  first non-locked column when no column sets it explicitly. */
  identity?: boolean;
  /** Structural column: always visible, pinned leading, never reordered. */
  locked?: boolean;
  /** Default visibility outside All (defaults to true). */
  defaultVisible?: boolean;
  /** Optional searchable description for the column manager. */
  description?: string;
}

export interface InlineGlideEdit {
  row: number;
  colKey: string;
  value: string;
  /** Present for an inline formula-overlay commit (expression without the
   *  entry prefix). Formula commits skip numeric text parsing; paste/fill/clear
   *  never set it and keep their shared role + validation gates. */
  formula?: string;
  /** Structured schedule-link choice from the Qty `@` overlay: a canonical
   *  BudgetLineSource to link/change source, or 'unlink'. Never text input. */
  scheduleLink?: BudgetLineSource | 'unlink';
  /** Range clear: host applies its canonical single-cell reset defaults. */
  reset?: boolean;
  /** Picker commit in the stable-id key space (known ids + raw create text);
   *  paste/fill/clear never set it. */
  valueKind?: 'id';
}

/** Viewport-coordinate rectangle of a grid cell / grid surface. */
export interface InlineGlideCellRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Host anchor resolver: finds a logical cell's current viewport rect (or the
 *  whole grid surface as a fallback). Row keys follow `presenceRowKey` /
 *  `row.key`; column keys are the logical column keys (hidden columns resolve
 *  to null). Re-evaluated on demand so floating feedback follows scroll and
 *  resize. */
export interface InlineGlideCellAnchor {
  cell: (rowKey: string, colKey: string) => InlineGlideCellRect | null;
  grid: () => InlineGlideCellRect | null;
}

/** One trailing per-row action (drawn as a glyph in the actions column). */
export interface InlineGlideRowAction {
  key: string;
  title: string;
  icon: 'plus' | 'trash' | 'chevron' | 'info';
  onClick: () => void;
}

export interface InlineGlideTableProps {
  cellLabels?: CellLabels;
  columns: InlineGlideColumn[];
  /** Full available column list for "Copy all data columns" when `columns`
   *  is a responsive/width-filtered subset (Budget / Cost Report, R3 #3).
   *  Ordered by the 402 personal layout where known; view copy still uses
   *  only the columns rendered in `columns`. */
  copyAllColumns?: readonly InlineGlideColumn[];
  /** Flat row objects keyed by column key. */
  rows: Record<string, string>[];
  getCellContent: (col: InlineGlideColumn, row: Record<string, string>, rowIndex: number) => GridCell;
  /** Applies a whole operation's edits (one call per edit/paste/fill/clear). */
  onCommit: (edits: InlineGlideEdit[]) => void;
  /** Column keys that accept writes. */
  editableKeys: Set<string>;
  readOnly?: boolean;
  /** Theme factory (defaults to the standard Glide theme). */
  createTheme?: (fontSize: number) => ReturnType<typeof createGlideTheme>;
  /** Decorative hover policy: `none` | `cell` | `row` (default `cell`). Off
   *  removes only hover paint — focus, clicks, tooltips and touch still work. */
  hoverMode?: GlideHoverMode;
  /** Empty-state text when `rows` is empty. */
  emptyLabel?: string;
  /** Base row/header heights at an 11px font (scaled with the font size). */
  baseRowHeight?: number;
  baseHeaderHeight?: number;
  /** Wrap header titles onto multiple lines inside their column (clipped to
   *  the cell) instead of Glide's single-line draw. Pair with a taller
   *  `baseHeaderHeight` — used by the horizontal precalls grid where the
   *  column titles ARE the department names. */
  wrapHeaders?: boolean;
  /** DOM data attribute for tests/scoping (e.g. `data-day-times-glide`). */
  dataAttr?: string;
  /** Optional category on the same wrapper (test geometry: cast grids carry
   *  the Artiste column). */
  dataCategory?: string;
  /** Extra context-menu items shown when the HEADER is right-clicked. Return
   *  `ContextMenuItem`s; call `close()` to dismiss the menu. Omit for the
   *  default (cell-only) context menu. */
  headerMenuItems?: (close: () => void) => React.ReactNode;
  /** Optional per-cell hover tooltip (item 115). Content is host-supplied; the
   *  shared grid owns the hover/positioning. The hovered column key is passed
   *  as the third argument. Return `null` to skip a cell. */
  rowTooltip?: (row: Record<string, string>, rowIndex: number, colKey: string) => React.ReactNode;
  /** Optional icon-only tooltip for multi-action cells. Shows only while the
   *  pointer is over the cell's state/status icon or action lane; wins over
   *  `rowTooltip` over those icons. Return `null` to skip a cell. */
  iconTooltip?: (row: Record<string, string>, rowIndex: number, colKey: string) => React.ReactNode;
  /** When the hover tooltip appears: `cell` (default — anywhere over the
   *  cell) or `glyph` (only while the pointer is over the cell's painted
   *  action glyph lane, e.g. Budget's formula Σ / link / pin icons). */
  tooltipActivation?: 'cell' | 'glyph';
  /** Registers a resolver for cell/grid viewport rects (used by hosts to
   *  anchor floating feedback near a rejected cell). Called with the resolver
   *  on mount and `null` on unmount — pass a stable callback. */
  onRegisterCellAnchor?: (anchor: InlineGlideCellAnchor | null) => void;
  /** Optional sticky ancestor rows (RM-472): returns data row indexes to pin
   *  under the column headers for the current top visible row. */
  stickyRowAncestors?: (topRow: number, totalRows: number) => readonly number[];
  /** Optional smooth push-out lookup (RM-472): given a pinned row, top row and
   *  total rows, return the next sibling row that pushes it up as it arrives. */
  stickyRowPush?: (pinnedRow: number, topRow: number, totalRows: number) => number | null | undefined;
  /** Optional Glide highlight regions passed straight to the grid. */
  highlightRegions?: DataEditorProps['highlightRegions'];
  /** Fires when the glyph-only hover target changes (visible row/col indexes),
   *  and with `null` when it clears, including on pointer leave. */
  onGlyphHover?: (cell: { row: number; col: number } | null) => void;
  /** Fires with the hovered row index (null when leaving the rows) — lets the
   *  host drive a cross-surface highlight (Call Sheet scene strips). */
  onRowHover?: (rowIndex: number | null) => void;
  /** Fires when a cell overlay editor opens/closes (hosts can register
   *  in-flight dirty state while typed cell text has not committed yet). */
  onEditingChange?: (editing: boolean) => void;
  /** Optional inline dropdown editors per column key. */
  editors?: Record<string, GlideColumnEditor>;
  /** Optional per-(row,column) editor — wins over `editors`. Use when the
   *  editor's options depend on the row (e.g. a crew slot's person list). */
  getEditor?: (row: number, colKey: string, multiSelected?: boolean) => GlideColumnEditor | undefined | null;
  /** Optional stored formula for a cell; range copy writes `=expression` so
   *  pasting onto another formula-capable cell keeps the formula (RM-433). */
  getFormula?: (row: number, colKey: string) => string | null | undefined;
  /** Optional trailing actions column: shows each row's action glyphs and
   *  dispatches the one clicked. `info` renders the shared (i) glyph. */
  rowActions?: (rowIndex: number) => InlineGlideRowAction[];
  /** Optional leading glyph column (drawn before the trailing actions): the
   *  shared (i) "edit/inspect" affordance, so destructive actions can stay in
   *  their own persistent trash column. */
  rowInfo?: (rowIndex: number) => { title: string; onClick: () => void } | null;
  /** Right-click menu items for a data row (rendered above the generic
   *  copy/paste items). Return `null` to fall back to the generic menu. */
  rowMenuItems?: (rowIndex: number, close: () => void) => React.ReactNode;
  /** Shift+Enter quick-add (roadmap 337): creates a row in the focused row's
   *  context (`null` = no focused row → the host appends) with no modal. Return
   *  the NEW row's `key` so the grid can move the selection/caret onto it once
   *  the host's rows update. Omit to leave Shift+Enter to Glide. */
  onAddRow?: (rowIndex: number | null) => string | null | void;
  /** Cell-scoped key shortcut (roadmap 340): return `true` to consume the key
   *  (arrows on a tree/disclosure cell), `false` to let Glide navigate. */
  onCellKeyDown?: (rowIndex: number, colKey: string, key: string) => boolean;
  /** Host-specific reset for a single non-formula cell, never cut or paste. */
  onClearCell?: (rowIndex: number, colKey: string) => boolean;
  /** Alt/Option+Shift+Enter: duplicate the focused row. Host decides whether
   *  the row kind is duplicable; called only outside inputs/menus, not
   *  read-only, and never on key repeat. */
  onDuplicateRow?: (rowIndex: number) => void;
  /** Alt/Option+Delete (or Backspace on Mac keyboards): delete the focused
   *  row through the host's normal confirmation flow. Same guards as duplicate. */
  onDeleteRow?: (rowIndex: number) => void;
  /** Optional per-row band theme (budget category/account rows, roadmap 343):
   *  paints EVERY cell — data + the trailing info/actions lanes — and wins over
   *  the read-only disabled tint. Hover keeps the band (no punched holes). */
  rowThemeOverride?: (rowIndex: number) => { bgCell?: string; textDark?: string; textMedium?: string; textLight?: string } | undefined;
  /** `content` (default) = the grid is exactly as tall as its rows; `fill` =
   *  the grid fills its measured container and scrolls its rows INSIDE Glide,
   *  keeping the column header pinned (the Budget sheet, roadmap 343). */
  heightMode?: 'content' | 'fill';
  /** Column sizing. `fit` (default) distributes the caller's preferred widths
   *  to the card, so the table never scrolls sideways. `natural` keeps them and
   *  lets the grid scroll horizontally. `fill` (Budget / Cost) grows the
   *  designed widths to the page when they fit, and falls back to `natural` +
   *  horizontal scroll when the window is narrower than the sheet. */
  columnSizing?: 'fit' | 'natural' | 'fill';
  /** Persisted per-column widths (unscaled px — the `useGlideColumnWidths`
   *  shape). Non-empty = the user has taken control: these win over the sizing
   *  mode and the sheet scrolls when they exceed the viewport. */
  columnWidths?: Record<string, number>;
  /** Fires while the user drags a column boundary with the COMPLETE unscaled
   *  width map — the first drag freezes the current fill instead of snapping
   *  the other columns back to their design widths. Omit to disable resize. */
  onColumnWidthsChange?: (widths: Record<string, number>) => void;
  /** Presence scope (roadmap 234): the stable id of THIS logical table shared
   *  by every client (e.g. `day:3:times:cast`). Every mounted instance — main
   *  window, popped-out sheet, portalled canvas — publishes its own selection
   *  and paints peers' ones under it. Omit for grids that must not participate
   *  (e.g. modal-owned template editors). */
  presenceScope?: string;
  /** Row keys for presence; defaults to `row.key`, then the row index. Keys
   *  must be stable across clients (they survive client-side reordering). */
  presenceRowKey?: (row: Record<string, string>, index: number) => string;
  /** Every logical column key this grid knows, including columns hidden by a
   *  personal layout / view (roadmap 401). Defaults to the visible columns. */
  knownColumnKeys?: readonly string[];
  /** A row hidden by a collapsed ancestor → that heading's visible row key
   *  (roadmap 401). Return null for filtered/deleted/unknown rows. */
  presenceCollapsedRowAnchor?: ((rowKey: string) => string | null) | null;
  /** Restore a shared sheet anchor after a view switch (roadmap 349). The
   *  token is consumed once; rows/columns resolve independently by key. */
  viewRestore?: GlideViewRestore | null;
  /** Reports the top visible row + current cell so the host can carry the
   *  viewport/selection across two grids of the same sheet. */
  onViewChange?: (state: GlideViewState) => void;
  /** Logical grid key for the personal column layout / View menu (roadmap
   *  402); defaults to `presenceScope || dataAttr`. Pass `false` to disable
   *  (modal-owned template grids). Category/day/version belong in the key. */
  viewKey?: string | false | null;
  /** Optional host toolbar slot: when provided (even before it mounts), the
   *  personal View/columns menu portals into that toolbar node instead of
   *  rendering its own separate row above the grid. */
  viewMenuPortalTarget?: HTMLElement | null;
  /** Full-page host capability (roadmap 439): opt in to the personal column
   *  layout, View bar/manager and column hiding/reordering. Nested/mini grids
   *  default false — no layout store is read or written (stale saved hides or
   *  order never apply), no View bar/keyboard column controls appear, and cell
   *  editing, widths/sizing, selection and copy/paste stay unchanged. */
  configurableColumns?: boolean;
  /** Optional explicit local selection-cache key (defaults to the resolved
   *  view key, then presenceScope, then dataAttr). Lets a grid keep per-section
   *  selection memory when the View menu is disabled (viewKey={false}). */
  selectionKey?: string;
  /** Optional selector for a host surface that should keep this grid's
   *  selection when clicked (e.g. the Budget inspector dock). */
  selectionKeepSelector?: string;
  /** Explicit column specs for the manager (groups/identity/locked/etc.);
   *  derived from `columns` when omitted. */
  columnSpecs?: readonly GlideColumnSpec[];
  /** Clears saved column widths (`useGlideColumnWidths.resetColumnWidths`);
   *  enables Reset widths + preset width snapshots. */
  onResetColumnWidths?: () => void;
  /** Filter/collapse/focus disclosure for whole-table copy labels (group 403).
   *  The grid receives rows the host already filtered/collapsed/focused; pass
   *  the unfiltered total, hidden-collapse count and category-focus label so
   *  the Copy table menu states its scope honestly. */
  copyFilter?: {
    filtered?: boolean;
    totalRowCount?: number;
    hiddenByCollapse?: number;
    focusLabel?: string;
    focusTotalRowCount?: number;
  };
  /** Optional undo-batch wrapper for host-dispatched range cell resets. */
  onBeginRangeBatch?: () => void;
  onEndRangeBatch?: () => void;
  /** Displayed value for flash-diff snapshots (defaults to the raw `row[colKey]`).
   *  Pass this when cells display computed/resolved text so only visible value
   *  changes flash, not raw expression churn. */
  flashValue?: (row: Record<string, string>, rowIndex: number, colKey: string) => string;
}

const DEFAULT_ROW_HEIGHT = 28;
const DEFAULT_HEADER_HEIGHT = 30;

/** Local selection memory per logical grid (roadmap 315): the Day Manager
 *  category tabs unmount their sections, so a Glide grid's selected cell/range
 *  would reset when you switch away and back. Key by the stable presence scope
 *  (or the data attr for grids without one); restore on remount. Ephemeral and
 *  per window — never project state, never published. */
const SELECTION_CACHE = new Map<string, GlideCachedSelection>();
const EMPTY_SELECTION: GridSelection = {
  columns: CompactSelection.empty(),
  rows: CompactSelection.empty(),
};
/** Synthetic trailing row-actions column (key `actions` — skipped by copy/cut). */
const ACTIONS_COLUMN: InlineGlideColumn = { key: 'actions', label: '', width: 56 };
/** Synthetic leading info column (key `info` — skipped by copy/cut). */
const INFO_COLUMN: InlineGlideColumn = { key: 'info', label: '', width: 30 };
/** Stable identity for the "no presence scope" key lists (memo deps). */
const NO_KEYS: string[] = [];

/** Cell-label width for kit `after-text` action-lane hit-testing (matches the
 *  grid theme's base font). Lazy single canvas; never called without a label. */
let cellTextMeasureCtx: CanvasRenderingContext2D | null | undefined;
function measureGlideTextWidth(text: string, fontSize: number): number {
  if (!text || typeof document === 'undefined') return 0;
  if (cellTextMeasureCtx === undefined) cellTextMeasureCtx = document.createElement('canvas').getContext('2d');
  if (!cellTextMeasureCtx) return 0;
  cellTextMeasureCtx.font = `${fontSize}px Inter, Roboto, -apple-system, BlinkMacSystemFont, avenir next, avenir, segoe ui, helvetica neue, helvetica, Ubuntu, noto, arial, sans-serif`;
  return cellTextMeasureCtx.measureText(text).width;
}

export const InlineGlideTable: React.FC<InlineGlideTableProps> = ({
  columns: columnsProp,
  copyAllColumns: copyAllColumnsProp,
  rows,
  getCellContent,
  cellLabels,
  onCommit,
  editableKeys,
  readOnly,
  createTheme = createGlideTheme,
  hoverMode = DEFAULT_GLIDE_HOVER_MODE,
  emptyLabel,
  baseRowHeight = DEFAULT_ROW_HEIGHT,
  baseHeaderHeight = DEFAULT_HEADER_HEIGHT,
  wrapHeaders,
  dataAttr,
  dataCategory,
  headerMenuItems,
  rowMenuItems,
  onAddRow,
  onCellKeyDown,
  onClearCell,
  onDuplicateRow,
  onDeleteRow,
  rowTooltip,
  iconTooltip,
  flashValue,
  tooltipActivation = 'cell',
  onRegisterCellAnchor,
  stickyRowAncestors,
  stickyRowPush,
  highlightRegions,
  onGlyphHover,
  onRowHover,
  onBeginRangeBatch,
  onEndRangeBatch,
  onEditingChange,
  editors,
  getEditor,
  getFormula,
  rowActions,
  rowInfo,
  rowThemeOverride,
  heightMode = 'content',
  columnSizing = 'fit',
  columnWidths,
  onColumnWidthsChange,
  presenceScope,
  presenceRowKey,
  knownColumnKeys,
  presenceCollapsedRowAnchor = null,
  viewRestore,
  onViewChange,
  viewKey,
  configurableColumns = false,
  viewMenuPortalTarget,
  selectionKey: explicitSelectionKey,
  selectionKeepSelector,
  columnSpecs: columnSpecsProp,
  onResetColumnWidths,
  copyFilter,
}) => {
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  /** Stable row identity — ONE key for presence, flash diffs and peer marks. */
  const rowKeyFor = useCallback((row: Record<string, string>, index: number) =>
    presenceRowKey?.(row, index) ?? row.key ?? String(index), [presenceRowKey]);
  const readOnlyRef = useRef(!!readOnly);
  readOnlyRef.current = !!readOnly;
  const onAddRowRef = useRef(onAddRow);
  onAddRowRef.current = onAddRow;
  const onCellKeyDownRef = useRef(onCellKeyDown);
  onCellKeyDownRef.current = onCellKeyDown;
  const rowThemeRef = useRef(rowThemeOverride);
  rowThemeRef.current = rowThemeOverride;
  /** The row key Shift+Enter just created — the selection moves there once the
   *  host's rows include it (the dispatch lands on the next render). */
  const pendingAddKeyRef = useRef<string | null>(null);

  // Personal column layout (roadmap 402): one shared hook + kit View menu /
  // manager for every embedded grid. The logical key defaults to the presence
  // scope (already includes day/category/version) or the data attribute.
  const { state: projectState } = useProject();
  const projectId = projectState.present.id;
  const resolvedViewKey = configurableColumns === true
    ? resolveGlideInlineViewKey(viewKey, presenceScope, dataAttr)
    : '';
  // Callers often pass a literal columns array per render; keep the previous
  // array when its content is unchanged so the column view, rendered COLUMNS
  // and full-grid damage effect stay stable across unrelated parent renders
  // (R3 #3).
  const columnsSignature = glideColumnListSignature(columnsProp);
  const stableColumnsRef = useRef({ signature: columnsSignature, columns: columnsProp });
  if (stableColumnsRef.current.signature !== columnsSignature) {
    stableColumnsRef.current = { signature: columnsSignature, columns: columnsProp };
  }
  const columns = stableColumnsRef.current.columns;
  const copyAllSignature = copyAllColumnsProp ? glideColumnListSignature(copyAllColumnsProp) : '';
  const stableCopyAllRef = useRef({ signature: copyAllSignature, columns: copyAllColumnsProp });
  if (copyAllColumnsProp && stableCopyAllRef.current.signature !== copyAllSignature) {
    stableCopyAllRef.current = { signature: copyAllSignature, columns: copyAllColumnsProp };
  }
  const copyAllSource = copyAllColumnsProp ? stableCopyAllRef.current.columns! : columns;
  const columnSpecsSignature = columnSpecsProp ? glideColumnListSignature(columnSpecsProp) : '';
  const stableSpecsRef = useRef({ signature: columnSpecsSignature, specs: columnSpecsProp });
  if (columnSpecsProp && stableSpecsRef.current.signature !== columnSpecsSignature) {
    stableSpecsRef.current = { signature: columnSpecsSignature, specs: columnSpecsProp };
  }
  const columnSpecs = columnSpecsProp ? stableSpecsRef.current.specs : columnSpecsProp;
  const derivedColumnSpecs = useMemo<GlideColumnSpec[]>(() => {
    if (columnSpecs) return columnSpecs.map(spec => ({ ...spec }));
    const firstUnlocked = columns.find(c => !c.locked && c.key !== 'actions' && c.key !== 'info')?.key;
    return columns
      .filter(c => c.key !== 'actions' && c.key !== 'info')
      .map(c => ({
        key: c.key,
        label: c.label || c.key,
        group: c.group ?? 'Columns',
        identity: c.identity ?? (!c.locked && c.key === firstUnlocked),
        locked: c.locked ?? false,
        defaultWidth: c.width,
        defaultVisible: c.defaultVisible,
        description: c.description,
      }));
  }, [columnSpecs, columns]);
  const columnView = useGlideColumnView({
    enabled: !!resolvedViewKey,
    gridKey: resolvedViewKey,
    projectId,
    specs: derivedColumnSpecs,
    widths: columnWidths,
    setWidths: onColumnWidthsChange,
    resetWidths: onResetColumnWidths,
  });
  /** Visible columns in personal order. Hidden columns stay in the data model
   *  (rows keyed by column key) — only render/edit/copy/paste columns change. */
  const viewColumns = useMemo<InlineGlideColumn[]>(() => {
    if (!resolvedViewKey) return columns;
    const byKey = new Map(columns.map(c => [c.key, c]));
    const out: InlineGlideColumn[] = [];
    for (const key of columnView.resolved.visibleKeys) {
      const col = byKey.get(key);
      if (col) out.push(col);
    }
    return out;
  }, [columns, resolvedViewKey, columnView.resolved.visibleKeys]);
  const originalColumnKeys = useMemo(() => columns.map(c => c.key), [columns]);
  const visibleColumnKeys = useMemo(() => viewColumns.map(c => c.key), [viewColumns]);
  /** Whole-table copy (roadmap 403): current-view columns in view order and
   *  every permitted data column (including personally hidden ones) in
   *  effective order. Rows are the host's current filtered/sorted list. */
  const copyViewColumns = useMemo<TableCopyColumn[]>(
    () => viewColumns.map(c => ({ key: c.key, label: c.label })),
    [viewColumns],
  );
  const copyAllColumns = useMemo<TableCopyColumn[]>(() => {
    const layoutOrder = resolvedViewKey && derivedColumnSpecs.length > 0
      ? columnView.resolved.ordered.map(resolved => ({
          key: resolved.spec.key,
          label: resolved.spec.label,
        }))
      : null;
    return orderGlideCopyColumns(copyAllSource, layoutOrder);
  }, [copyAllSource, resolvedViewKey, derivedColumnSpecs.length, columnView.resolved.ordered]);
  // The grid fills the card: measure the wrapper and distribute the columns so
  // the table never scrolls sideways. The second column absorbs the rounding
  // remainder, so the widths always sum to exactly the available width.
  const { ref: gridSizeRef, width: gridWidth, corners } = useGlideFill<HTMLDivElement>();
  const rightGutter = heightMode === 'fill' ? GLIDE_SCROLL_GUTTER : 0;

  const [fontSize] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  // Every Glide grid shares ONE smooth-scroll pref (default on).
  const [smoothScroll] = useGlideSmoothScroll();
  const rowH = Math.round((baseRowHeight * fontSize) / SS_FONT_SIZE_DEFAULT);
  const headerH = Math.round((baseHeaderHeight * fontSize) / SS_FONT_SIZE_DEFAULT);

  /** `heightMode="fill"` measures the container so Glide scrolls its own rows
   *  (the pinned-header sheet). Content mode stays exactly as tall as rows. */
  const [fillHeight, setFillHeight] = useState(0);
  useEffect(() => {
    if (heightMode !== 'fill') return;
    const el = gridSizeRef.current;
    if (!el) return;
    const measure = () => setFillHeight(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [heightMode, gridSizeRef]);

  const hasRowInfo = !!rowInfo;
  const hasRowActions = !!rowActions;
  const COLUMNS = useMemo(() => {
    const total = viewColumns.reduce((s, c) => s + c.width, 0);
    const trailingWidth = (hasRowInfo ? INFO_COLUMN.width : 0) + (hasRowActions ? ACTIONS_COLUMN.width : 0);
    const withTrailing = (list: InlineGlideColumn[]) => [
      ...list,
      ...(hasRowInfo ? [INFO_COLUMN] : []),
      ...(hasRowActions ? [ACTIONS_COLUMN] : []),
    ];
    // Saved widths are stored unscaled (the Breakdown contract) — the font
    // size preference scales them, never the designed widths.
    const widthScale = fontSize / SS_FONT_SIZE_DEFAULT;
    const saved = columnWidths || {};
    const hasSaved = viewColumns.some(c => saved[c.key] != null);
    if (hasSaved) {
      return withTrailing(viewColumns.map(c => ({
        ...c,
        width: saved[c.key] != null ? Math.max(40, Math.round(saved[c.key] * widthScale)) : Math.round(c.width * widthScale),
      })));
    }
    if (columnSizing === 'natural') return withTrailing(viewColumns);
    if (!gridWidth || gridWidth <= 0 || total <= 0) return withTrailing(viewColumns);
    const target = Math.max(120, Math.floor(gridWidth) - rightGutter - 1) - trailingWidth;
    // `fill` grows the designed sheet to the page, but never shaves columns
    // below their designed width: a narrow window keeps natural + x-scroll.
    if (columnSizing === 'fill' && target < total) return withTrailing(viewColumns);
    const flexIdx = Math.min(1, viewColumns.length - 1);
    const widths = viewColumns.map(c => Math.max(40, Math.floor((c.width / total) * target)));
    let sum = widths.reduce((s, w) => s + w, 0);
    if (flexIdx >= 0) {
      if (sum > target) widths[flexIdx] = Math.max(40, widths[flexIdx] - (sum - target));
      sum = widths.reduce((s, w) => s + w, 0);
      if (sum < target) widths[flexIdx] += target - sum;
    }
    const out = viewColumns.map((c, i) => ({ ...c, width: widths[i] }));
    if (hasRowInfo) out.push(INFO_COLUMN);
    if (hasRowActions) out.push(ACTIONS_COLUMN);
    return out;
  }, [viewColumns, gridWidth, rightGutter, hasRowActions, hasRowInfo, columnSizing, columnWidths, fontSize]);

  /** Glide's native header drag → the host persists the WHOLE map, so the
   *  first drag freezes the current fill instead of collapsing the other
   *  columns back to their designed widths. */
  const handleColumnResize = useCallback((_column: GridColumn, newSize: number, colIndex: number) => {
    if (!onColumnWidthsChange) return;
    const key = COLUMNS[colIndex]?.key;
    if (!key || key === INFO_COLUMN.key || key === ACTIONS_COLUMN.key) return;
    const widthScale = fontSize / SS_FONT_SIZE_DEFAULT;
    // Freeze the visible rendered widths but keep saved widths of HIDDEN
    // columns (the legacy width map is the single source for resets/presets).
    const rendered: Record<string, number> = {};
    for (const c of COLUMNS) {
      if (c.key === INFO_COLUMN.key || c.key === ACTIONS_COLUMN.key) continue;
      rendered[c.key] = c.width;
    }
    onColumnWidthsChange(nextGlideColumnWidths(columnWidths, rendered, key, newSize, widthScale));
  }, [COLUMNS, columnWidths, onColumnWidthsChange, fontSize]);

  const columnsWidth = COLUMNS.reduce((s, c) => s + c.width, 0);
  /** Horizontal scroll: natural sheets always, and any sheet whose saved
   *  widths (or a too-narrow window) exceed the measured container. */
  const scrollX = columnSizing === 'natural' || (!!gridWidth && columnsWidth + rightGutter > gridWidth);

  const glideColumns: GridColumn[] = useMemo(
    () => COLUMNS.map(c => ({
      title: c.label.toUpperCase(),
      width: c.width,
      ...(c.role ? { glideRole: c.role } : {}),
    })),
    [COLUMNS],
  );

  const contentHeight = headerH + rows.length * rowH;
  const gridHeight = heightMode === 'fill' ? Math.max(headerH + rowH, fillHeight) : contentHeight;

  // Glide caches cells on its canvas — a data/column change (add/remove rows,
  // resize) only repaints after an explicit full-grid damage pass. Without this
  // the grid looks stale until the next interaction (the reported "right-click
  // suddenly renders it").
  useEffect(() => {
    if (!gridRef.current) return;
    const damage: { cell: Item }[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < COLUMNS.length; c++) damage.push({ cell: [c, r] });
    }
    const id = setTimeout(() => gridRef.current?.updateCells(damage), 0);
    return () => clearTimeout(id);
  }, [rows, COLUMNS]);

  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const gridPortalRef = useRef<HTMLElement | null>(null);
  // Glide portals cell editors (and their dropdown panels) into
  // `gridPortalRef.current`. The shared `#portal` sits at z-9999 — BELOW modal
  // content (z-10000) — so a grid rendered INSIDE a modal (Call Times → Crew
  // template) opened its editors behind the dialog: invisible and unclickable.
  // Those grids get their own body-level, viewport-anchored layer at the
  // in-modal popover depth (the `.ui-menu` 10001 tier) instead.
  useEffect(() => {
    const doc = currentDocument ?? document;
    const inModal = !!wrapperRef.current?.closest('[role="dialog"]');
    if (!inModal) {
      gridPortalRef.current = portalTarget ? portalTarget.querySelector('#portal') : doc.getElementById('portal');
      return;
    }
    const layer = doc.createElement('div');
    layer.setAttribute('data-glide-overlay-layer', '');
    // Radix modal mode sets `pointer-events: none` on <body>; re-enable on the
    // layer (a 0×0 fixed anchor, so it never blocks clicks itself).
    layer.style.cssText = 'position:fixed;left:0;top:0;z-index:10001;pointer-events:auto';
    // The dialog's focus scope (Radix FocusScope) listens for focusin/focusout
    // on the document and yanks focus back inside the dialog whenever it lands
    // outside — the layer is outside by construction, so every keystroke would
    // be stolen back to the grid (edit-on-type then re-opened the cell editor
    // per key: "only one character sticks"). Focus events inside the layer stay
    // inside it (React's own delegated listeners live ON the layer and still
    // run), and a capture guard below covers the focusout fired on the dialog
    // element itself when focus moves INTO the layer.
    const swallow = (e: FocusEvent) => e.stopPropagation();
    layer.addEventListener('focusin', swallow);
    layer.addEventListener('focusout', swallow);
    const onDocFocusOut = (e: FocusEvent) => {
      const related = e.relatedTarget as Node | null;
      if (related && layer.contains(related)) e.stopPropagation();
    };
    doc.addEventListener('focusout', onDocFocusOut, true);
    doc.body.appendChild(layer);
    gridPortalRef.current = layer;
    return () => {
      doc.removeEventListener('focusout', onDocFocusOut, true);
      layer.remove();
      gridPortalRef.current = null;
    };
  }, [portalTarget, currentDocument]);

  // Inline dropdown editors (crew slot person/call) AND the default aligned
  // text editor for centered/right columns (item 223): the provider is ALWAYS
  // supplied — with no per-column config it only kicks in for non-left columns
  // (left cells keep Glide's own editor untouched). Column offset 0: this grid
  // has no row-marker column, so Glide's reported col IS the data col.
  // ONE stable provideEditor for the grid's lifetime — the current config
  // travels through a ref, so parent re-renders (new callback identities) can
  // never recreate the editor components and remount an open overlay.
  const editorOptsRef = useRef<GlideEditorOptions | null>(null);
  editorOptsRef.current = {
    readOnlyRef,
    columns: COLUMNS,
    getValue: (row, colKey) => String(rowsRef.current[row]?.[colKey] ?? ''),
    editors,
    getEditor: (row: number, colKey: string) => {
      const current = gridSelectionRef.current.current;
      const range = current?.range;
      const multiSelected = !!(current && (current.rangeStack.length > 0 || (range && range.width * range.height > 1)));
      return getEditor?.(row, colKey, multiSelected);
    },
    portalRef: gridPortalRef,
    columnOffset: 0,
  };
  const provideEditor = useMemo(() => createGlideCellEditor(() => editorOptsRef.current), []);
  // Escape cancels the open cell edit without closing an enclosing modal.
  const escapeCancel = useGlideEscapeCancel();

  const gridRef = useRef<DataEditorRef>(null);
  // Cell/grid viewport-rect resolver for host feedback anchoring. Refs keep it
  // stable across data churn; Glide's getBounds already returns viewport coords.
  const anchorColumnsRef = useRef(COLUMNS);
  anchorColumnsRef.current = COLUMNS;
  const anchorRowKeyForRef = useRef(rowKeyFor);
  anchorRowKeyForRef.current = rowKeyFor;
  const cellAnchorResolver = useMemo<InlineGlideCellAnchor>(() => ({
    cell: (rowKey, colKey) => {
      const ci = anchorColumnsRef.current.findIndex(column => column.key === colKey);
      const ri = rowsRef.current.findIndex((row, index) => anchorRowKeyForRef.current(row, index) === rowKey);
      if (ci < 0 || ri < 0) return null;
      const bounds = gridRef.current?.getBounds(ci, ri);
      if (!bounds) return null;
      return { left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height };
    },
    grid: () => {
      const rect = gridSizeRef.current?.getBoundingClientRect();
      return rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
    },
  }), []);
  useEffect(() => {
    if (!onRegisterCellAnchor) return;
    onRegisterCellAnchor(cellAnchorResolver);
    return () => onRegisterCellAnchor(null);
  }, [onRegisterCellAnchor, cellAnchorResolver]);
  const drawCell = useMemo(() => cellLabels && drawLabelDots(COLUMNS, cellLabels), [COLUMNS, cellLabels]);
  /** Roadmap 364 — changed-cell flash: local batch edits mark the cells they
   *  wrote; peer edits diff the visible rows. */
  const flashColKeys = useMemo(
    () => COLUMNS.filter(c => c.key !== 'info' && c.key !== 'actions').map(c => c.key),
    [COLUMNS],
  );
  const { mark: markFlash, stamp: flashStamp, tone: flashTone, flashDuration, notifyLocal: notifyLocalFlash } = useGlideFlash({
    version: rows,
    snapshot: () => snapshotGlideRows(rowsRef.current, rowKeyFor, flashColKeys, flashValue),
    colKeys: flashColKeys,
    repaint: cells => gridRef.current?.updateCells(cells),
    toItem: (rowKey, colKey) => {
      const row = rowsRef.current.findIndex((r, i) => rowKeyFor(r, i) === rowKey);
      const col = COLUMNS.findIndex(c => c.key === colKey);
      return row >= 0 && col >= 0 ? [col, row] as Item : null;
    },
  });
  const selectionKey = resolveGlideSelectionCacheKey({
    selectionKey: explicitSelectionKey,
    viewKey,
    presenceScope,
    dataAttr,
  });
  // Layout changes (roadmap 401, extending 400's row reconciliation):
  // collapse/expand/filter/delete/reorder rows AND hide/reorder/restore
  // columns follow the selected cell by STABLE KEY. A surviving key moves to
  // its new index; a collapsed descendant moves focus to its collapsed
  // heading (one cell — the roadmap 400 behaviour); a filtered/deleted row or
  // hidden column CLEARS the selection instead of retargeting copy/paste/fill
  // to a neighbour. Runs in a layout effect so the ref used by clipboard
  // actions is already reconciled before the next event/paint.
  const rowKeysForSelection = useMemo(
    () => rows.map((r, i) => rowKeyFor(r, i)),
    [rows, rowKeyFor],
  );
  const columnKeysForSelection = useMemo(
    () => COLUMNS.map(c => c.key),
    [COLUMNS],
  );
  const selectionLayoutKeys = useMemo(
    () => ({ rowKeys: rowKeysForSelection, colKeys: columnKeysForSelection }),
    [rowKeysForSelection, columnKeysForSelection],
  );
  /** Cache the selection WITH the keys it was made under (roadmap 416 R2):
   *  a remount/scope restore reconciles by key instead of trusting indices. */
  const cacheSelection = useCallback((selection: GridSelection) => {
    if (!selectionKey) return;
    SELECTION_CACHE.set(selectionKey, { selection, ...selectionLayoutKeys });
  }, [selectionKey, selectionLayoutKeys]);
  const [gridSelection, setGridSelection] = useState<GridSelection>(() => (
    selectionKey
      ? adoptGlideCachedSelection(SELECTION_CACHE.get(selectionKey), selectionLayoutKeys, EMPTY_SELECTION, presenceCollapsedRowAnchor)
      : EMPTY_SELECTION
  ));
  // A cell editor is a LOCAL overlay: peers draw a thicker selection border and
  // hide this user's pointer while it is open.
  const [cellEditing, setCellEditing] = useState(false);
  const editingChangeRef = useRef(onEditingChange);
  editingChangeRef.current = onEditingChange;
  useEffect(() => {
    editingChangeRef.current?.(cellEditing);
  }, [cellEditing]);
  useEffect(() => () => { editingChangeRef.current?.(false); }, []);
  // A different day/table is a different logical grid — adopt its cached
  // selection instead of carrying the old one across. Render-phase sync so
  // the peer-selection publisher never sees the old grid's cell under the new
  // scope (e.g. a duplicate Budget version with the same line ids). The ref is
  // updated synchronously with the cache adoption: the layout effect below
  // runs against the NEW grid's selection, never the previous grid's, so the
  // row-key remap can never pollute the new scope's cache (R1 #3). The cached
  // selection is reconciled against the CURRENT keys (roadmap 416 R2) so a
  // stale cache after delete/reorder can never retarget copy/fill/paste.
  const gridSelectionRef = useRef(gridSelection);
  const [syncedSelectionKey, setSyncedSelectionKey] = useState(selectionKey);
  const adopted = resolveGlideCachedScopeSelection(
    syncedSelectionKey,
    selectionKey,
    gridSelection,
    SELECTION_CACHE,
    EMPTY_SELECTION,
    selectionLayoutKeys,
    presenceCollapsedRowAnchor,
  );
  if (adopted.changed) {
    setSyncedSelectionKey(adopted.state.selectionKey);
    gridSelectionRef.current = adopted.state.selection;
    setGridSelection(adopted.state.selection);
  } else {
    gridSelectionRef.current = gridSelection;
  }
  const prevSelectionLayoutRef = useRef<{ rowKeys: string[]; colKeys: string[] } | null>(null);
  const prevSelectionKeyRef = useRef(selectionKey);
  /** Reconcile the local selection against the current visible row/column
   *  keys. Cheap no-op when the layout signature is unchanged; called from
   *  the layout effect AND synchronously before clipboard/fill/paste so a
   *  cursor on a hidden column can never target a surviving neighbour. */
  const syncSelectionWithLayout = useCallback(() => {
    const prev = prevSelectionLayoutRef.current;
    if (!prev) {
      prevSelectionLayoutRef.current = { rowKeys: rowKeysForSelection, colKeys: columnKeysForSelection };
      return;
    }
    const prevSig = `${prev.rowKeys.join('\u0001')}\u0002${prev.colKeys.join('\u0001')}`;
    const nextSig = `${rowKeysForSelection.join('\u0001')}\u0002${columnKeysForSelection.join('\u0001')}`;
    if (prevSig === nextSig) return;
    prevSelectionLayoutRef.current = { rowKeys: rowKeysForSelection, colKeys: columnKeysForSelection };
    const result = reconcileGlideSelection(gridSelectionRef.current, prev, {
      rowKeys: rowKeysForSelection,
      colKeys: columnKeysForSelection,
      collapsedRowAnchor: presenceCollapsedRowAnchor,
    });
    if (!result.changed) return;
    const nextSel = result.selection ?? {
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
    };
    gridSelectionRef.current = nextSel;
    setGridSelection(nextSel);
    cacheSelection(nextSel);
  }, [rowKeysForSelection, columnKeysForSelection, cacheSelection, presenceCollapsedRowAnchor]);
  useLayoutEffect(() => {
    if (prevSelectionKeyRef.current !== selectionKey) {
      // A different logical table/dashboard: the scope effect adopts its own
      // cached selection; never reconcile the old table's cell into it. Cache
      // the reconciled/adopted result under its keys for the next restore.
      prevSelectionKeyRef.current = selectionKey;
      prevSelectionLayoutRef.current = { rowKeys: rowKeysForSelection, colKeys: columnKeysForSelection };
      cacheSelection(gridSelectionRef.current);
      return;
    }
    syncSelectionWithLayout();
  }, [selectionKey, rowKeysForSelection, columnKeysForSelection, syncSelectionWithLayout, cacheSelection]);
  // Normalize the cache on mount too (a legacy/out-of-bounds cached entry is
  // replaced by its validated/reconciled selection under the current keys).
  useLayoutEffect(() => {
    cacheSelection(gridSelectionRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cross-view continuity (roadmap 349): report the top visible row + current
  // cell so the host can restore them in the other view of the same sheet.
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const scrollTopRef = useRef(0);
  const rowHRef = useRef(rowH);
  rowHRef.current = rowH;
  const stickyRowAncestorsRef = useRef(stickyRowAncestors);
  stickyRowAncestorsRef.current = stickyRowAncestors;
  const columnsRef = useRef(COLUMNS);
  columnsRef.current = COLUMNS;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;

  // Follow completeness for EVERY inline Glide grid (Budget, Day Manager, Call
  // Sheet): publish the top-left visible cell under this grid's presence scope
  // and apply a followed peer's sample to the same grid. Per-scope surface keys
  // keep simultaneously mounted grids independent. The scroll API has no DOM
  // scroll event to hook reliably (Glide owns the canvas scroller), so the
  // DataEditor's `onVisibleRegionChanged` below is the notify seam.
  const visibleRegionRef = useRef<{ x: number; y: number } | null>(null);
  const presenceScroll = usePresenceScrollSurface({
    surface: presenceScope ?? 'glide',
    enabled: !!presenceScope,
    sample: () => {
      const list = rowsRef.current;
      if (list.length === 0) return null;
      const vr = visibleRegionRef.current;
      const rowHeight = Math.max(1, rowHRef.current);
      const scrollTop = Math.max(0, scrollerRef.current?.scrollTop ?? scrollTopRef.current);
      const rowIndex = Math.max(0, Math.min(list.length - 1, vr?.y ?? Math.floor(scrollTop / rowHeight)));
      const colIndex = Math.max(0, Math.min(columnsRef.current.length - 1, vr?.x ?? 0));
      const row = list[rowIndex];
      return { key: `${rowKeyFor(row, rowIndex)}|${columnsRef.current[colIndex]?.key ?? ''}`, off: 0 };
    },
    apply: (sample) => {
      if (!gridRef.current) return;
      const list = rowsRef.current;
      const rowKeys = list.map((row, index) => rowKeyFor(row, index));
      const target = resolveFollowScrollTarget(rowKeys, columnsRef.current.map(c => c.key), sample.key);
      // Filtered/deleted row (not visible): no target. A hidden leader column
      // keeps the row in view and clamps to the first visible data column.
      if (!target) return;
      gridRef.current.scrollTo(target.colIndex, target.rowIndex, 'both', 0, 0, { vAlign: 'start', hAlign: 'start' });
    },
  });

  const emitViewChange = useCallback(() => {
    const callback = onViewChangeRef.current;
    const list = rowsRef.current;
    if (!callback || list.length === 0) return;
    const rowHeight = Math.max(1, rowHRef.current);
    const scrollTop = Math.max(0, scrollerRef.current?.scrollTop ?? scrollTopRef.current);
    scrollTopRef.current = scrollTop;
    // Sticky ancestor headers (RM-472): anchor the first row visible below
    // the pinned band; restore inverts the same pinned-stack height.
    const scroll = resolveGlideScrollAnchor(list, scrollTop, rowHeight, stickyRowAncestorsRef.current);
    if (!scroll) return;
    const cell = gridSelectionRef.current?.current?.cell;
    const selectedRow = cell ? list[cell[1]] : undefined;
    const selectedCol = cell ? columnsRef.current[cell[0]]?.key : undefined;
    callback({
      scroll,
      selection: selectedRow && selectedCol
        ? {
            rowKey: selectedRow.key ?? String(cell![1]),
            rowIndex: cell![1],
            parentKey: parentKeyForRow(selectedRow),
            colKey: selectedCol,
          }
        : null,
    });
  }, []);

  // Attach to Glide's scroller once it exists; MutationObserver covers the
  // first frame and any full remount of the editor body.
  useEffect(() => {
    const root = wrapperRef.current;
    if (!root) return;
    let el: HTMLDivElement | null = null;
    // Deliberately synchronous: the host only stores the anchor in a ref, and
    // the last scroll must be visible before the user can click the view
    // switch (a rAF throttle could leave a stale anchor on the way out).
    const onScroll = () => {
      if (!el) return;
      const scrollTop = Math.max(0, scrollerRef.current?.scrollTop ?? scrollTopRef.current);
      scrollTopRef.current = scrollTop;
      emitViewChange();
      presenceScroll.notify();
    };
    const bind = (next: HTMLDivElement | null) => {
      if (el === next) return;
      if (el) el.removeEventListener('scroll', onScroll);
      el = next;
      scrollerRef.current = next;
      if (next) {
        scrollTopRef.current = next.scrollTop;
        next.addEventListener('scroll', onScroll, { passive: true });
      }
    };
    const find = () => bind(root.querySelector('.dvn-scroller') as HTMLDivElement | null);
    find();
    const observer = new MutationObserver(find);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      bind(null);
    };
  }, [emitViewChange, presenceScroll.notify]);

  // Report the initial/after-render state (and any row-set change) so a switch
  // immediately after mount still has an anchor.
  useEffect(() => {
    emitViewChange();
  }, [rows, emitViewChange]);

  // Restore the shared anchor once per switch token. Selection and scroll are
  // applied separately: the viewport is rebuilt from the top-row key, not the
  // selected row, so scrolling away from the selection survives the switch.
  const restoredViewTokenRef = useRef<number | null>(null);
  useEffect(() => {
    if (!viewRestore || restoredViewTokenRef.current === viewRestore.token) return;
    if (rows.length === 0) return;
    // A fill-mode grid has no scrollable height until it has measured; a
    // scrollTop set before that is clamped to 0 and silently lost.
    if (heightMode === 'fill' && fillHeight <= 0) return;
    const target = resolveGlideViewRestore(viewRestore, rows, COLUMNS, rowH, stickyRowAncestors);
    if (!target) return;
    restoredViewTokenRef.current = viewRestore.token;
    const selection: GridSelection = {
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: {
        cell: [target.colIndex, target.rowIndex],
        range: { x: target.colIndex, y: target.rowIndex, width: 1, height: 1 },
        rangeStack: [],
      },
    };
    gridSelectionRef.current = selection;
    setGridSelection(selection);
    cacheSelection(selection);
    scrollTopRef.current = target.scrollTop;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      // Two frames: let Glide finish mounting its scroller and apply the
      // selection's own scroll before we set the exact offset.
      const scroller = scrollerRef.current
        ?? (wrapperRef.current?.querySelector('.dvn-scroller') as HTMLDivElement | null);
      if (gridRef.current?.scrollTo) {
        gridRef.current.scrollTo(0, { amount: target.scrollTop, unit: 'px' }, 'vertical', 0, 0, { behavior: 'auto' });
      }
      if (scroller) scroller.scrollTop = target.scrollTop;
      emitViewChange();
    }));
  }, [viewRestore, rows, COLUMNS, rowH, heightMode, fillHeight, selectionKey, emitViewChange, stickyRowAncestors]);

  // Shift+Enter quick-add (roadmap 337): move the selection onto the row the
  // host just created, once its dispatch lands in `rows`. The first EDITABLE
  // data column is the natural landing cell; typing then opens its editor
  // (`editOnType`) with no modal.
  useEffect(() => {
    const key = pendingAddKeyRef.current;
    if (!key) return;
    const rowIndex = rows.findIndex(r => r.key === key);
    if (rowIndex < 0) return;
    pendingAddKeyRef.current = null;
    const col = Math.max(0, COLUMNS.findIndex(c => editableKeys.has(c.key)));
    const cell: Item = [col, rowIndex];
    setGridSelection({
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: { cell, range: { x: col, y: rowIndex, width: 1, height: 1 }, rangeStack: [] },
    });
    gridRef.current?.scrollTo?.(col, rowIndex);
  }, [rows, COLUMNS, editableKeys]);
  // Peer selections (roadmap 234, exact layout resolution roadmap 401) — see
  // the props' docs. Inert without a scope.
  const presenceRowKeys = useMemo(
    () => (presenceScope ? rows.map((r, i) => presenceRowKey?.(r, i) ?? r.key ?? String(i)) : NO_KEYS),
    [presenceScope, rows, presenceRowKey],
  );
  const presenceColKeys = useMemo(
    () => (presenceScope ? COLUMNS.map(c => c.key) : NO_KEYS),
    [presenceScope, COLUMNS],
  );
  // Every logical column key this grid knows (visible + hidden + host-provided
  // static keys) feeds peer-selection resolution: a peer selecting a hidden
  // column shows quiet header activity, never a false ring (roadmap 401).
  const hasHiddenAwareness = !!knownColumnKeys || (!!resolvedViewKey && derivedColumnSpecs.length > 0);
  const presenceKnownColKeys = useMemo(() => {
    if (!hasHiddenAwareness) return null;
    const keys = new Set<string>();
    for (const key of knownColumnKeys ?? []) keys.add(key);
    for (const spec of derivedColumnSpecs) keys.add(spec.key);
    for (const col of COLUMNS) keys.add(col.key);
    return [...keys];
  }, [hasHiddenAwareness, knownColumnKeys, derivedColumnSpecs, COLUMNS]);
  const { ranges: peerSelectionRanges, activities: peerSelectionActivities } = useGlidePeerSelection({
    scope: presenceScope,
    selection: gridSelection,
    rowKeys: presenceRowKeys,
    colKeys: presenceColKeys,
    knownColKeys: presenceKnownColKeys,
    collapsedRowAnchor: presenceCollapsedRowAnchor,
    editing: cellEditing,
  });
  // Live-pointer grid scope (roadmap 236): the pointer chain probes THIS grid
  // under the presence scope and the receiver locates the cell with its own
  // scroll/column widths — the same recipe as the Glide Breakdown. Keys travel
  // through a ref so the registered scope never re-registers on data churn.
  const presenceKeysRef = useRef({ rows: presenceRowKeys, cols: presenceColKeys });
  presenceKeysRef.current = { rows: presenceRowKeys, cols: presenceColKeys };
  useEffect(() => {
    if (!presenceScope) return;
    const scope: PresenceGridScope = {
      probe: (x, y) => {
        const args = gridRef.current?.getMouseArgsForPosition(x, y);
        if (!args || args.kind !== 'cell') return null;
        const [col, row] = args.location;
        const { rows, cols } = presenceKeysRef.current;
        const rowKey = rows[row];
        const colKey = cols[col];
        if (rowKey == null || colKey == null) return null;
        const { x: bx, y: by, width: bw, height: bh } = args.bounds;
        const fx = bw > 0 ? Math.min(Math.max((x - bx) / bw, 0), 1) : 0.5;
        const fy = bh > 0 ? Math.min(Math.max((y - by) / bh, 0), 1) : 0.5;
        return { rowKey, colKey, rowIndex: row, colIndex: col, fx, fy };
      },
      locate: ({ rowKey, colKey }) => {
        const { rows, cols } = presenceKeysRef.current;
        if (rows.length === 0 || cols.length === 0) return null;
        // Exact stable keys only — a hidden/filtered cell hides the pointer
        // instead of painting it on a neighbouring cell (roadmap 401).
        const ri = resolveKeyIndex(rows, rowKey);
        const ci = resolveKeyIndex(cols, colKey);
        if (ri == null || ci == null) return null;
        const rect = gridRef.current?.getBounds(ci, ri);
        if (!rect) return null;
        return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
      },
    };
    return registerPresenceGridScope(presenceScope, scope);
  }, [presenceScope]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; row: number; col: number; header?: boolean } | null>(null);
  const [actionChooser, setActionChooser] = useState<{
    cell: Item;
    actions: MultiActionGlyphButton[];
    anchor: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const [tooltip, setTooltip] = useState<{ row: number; col: number; source: 'row' | 'icon' } | null>(null);
  const [tooltipAnchor, setTooltipAnchor] = useState<{ x: number; y: number } | null>(null);
  const tooltipStateRef = useRef<{ row: number; col: number; source: 'row' | 'icon' } | null>(null);
  const showTooltip = useCallback((cell: { row: number; col: number }, anchor: { x: number; y: number }, source: 'row' | 'icon') => {
    const prev = tooltipStateRef.current;
    if (prev?.row === cell.row && prev?.col === cell.col && prev?.source === source) return;
    const next = { row: cell.row, col: cell.col, source };
    tooltipStateRef.current = next;
    setTooltip(next);
    setTooltipAnchor(anchor);
  }, []);
  const hideTooltip = useCallback(() => {
    if (tooltipStateRef.current === null) return;
    tooltipStateRef.current = null;
    setTooltip(null);
    setTooltipAnchor(null);
  }, []);
  const rowTooltipRef = useRef(rowTooltip);
  rowTooltipRef.current = rowTooltip;
  const tooltipActivationRef = useRef(tooltipActivation);
  tooltipActivationRef.current = tooltipActivation;
  const iconTooltipRef = useRef(iconTooltip);
  iconTooltipRef.current = iconTooltip;
  const onGlyphHoverRef = useRef(onGlyphHover);
  onGlyphHoverRef.current = onGlyphHover;
  const glyphHoverRef = useRef<{ row: number; col: number } | null>(null);
  const emitGlyphHover = useCallback((cell: { row: number; col: number } | null) => {
    const prev = glyphHoverRef.current;
    if (prev?.row === cell?.row && prev?.col === cell?.col) return;
    glyphHoverRef.current = cell;
    onGlyphHoverRef.current?.(cell);
  }, []);
  const showGlyphTooltip = useCallback((row: number, col: number, x: number, y: number) => {
    const current = tooltipStateRef.current;
    if (!(current && current.row === row && current.col === col && current.source === 'row')) {
      showTooltip({ row, col }, { x, y }, 'row');
    }
    emitGlyphHover({ row, col });
  }, [emitGlyphHover, showTooltip]);
  const clearGlyphTooltip = useCallback(() => {
    emitGlyphHover(null);
    hideTooltip();
  }, [emitGlyphHover, hideTooltip]);
  const onRowHoverRef = useRef(onRowHover);
  onRowHoverRef.current = onRowHover;
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = cellEditing || !!contextMenu;

  // Editing or opening a context menu dismisses any hover tooltip; the pointer
  // may never leave the grid in those flows.
  useEffect(() => {
    if (!cellEditing && !contextMenu) return;
    hideTooltip();
  }, [cellEditing, contextMenu, hideTooltip]);

  // Track the cursor (capture phase, so it beats Glide's canvas handler) and
  // seed the tooltip there — it then follows the pointer smoothly with no
  // first-frame jump from the cell anchor.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const getCellRef = useRef<((cell: Item) => GridCell) | null>(null);
  const gridThemeRef = useRef<ReturnType<typeof applyGlideHoverMode> | null>(null);

  /** Viewport position of a grid-relative cell rect (fallback for touch taps). */
  const anchorFor = useCallback((t: { bx: number; by: number; bw: number }) => {
    const rect = gridSizeRef.current?.getBoundingClientRect();
    return { x: (rect?.left ?? 0) + t.bx + t.bw / 2, y: (rect?.top ?? 0) + t.by };
  }, [gridSizeRef]);

  // Hover/affordance model: EDITABLE cells are the INPUT surface — plain white
  // (the grid's own background) at rest, so they read like a field. READ-ONLY
  // cells are the DISABLED surface — a neutral grey at rest, a touch deeper on
  // the hovered row. A caller's own `themeOverride.bgCell` (budget category/
  // account bands) wins over the disabled tint. Repaint just the two affected
  // rows on hover change.
  const gridMode = useKitTheme()?.mode ?? 'light';
  const effectiveHoverMode = normalizeGlideHoverMode(hoverMode);
  const gridTheme = applyGlideHoverMode(createTheme(fontSize), effectiveHoverMode, corners);
  gridThemeRef.current = gridTheme;
  const EDITABLE_HOVER_BG = gridMode === 'dark' ? '#1f1f22' : '#fbfbfc';
  const READONLY_BG = gridMode === 'dark' ? '#1c1c1f' : '#f4f4f5';
  const READONLY_HOVER_BG = gridMode === 'dark' ? '#27272a' : '#e4e4e7';
  const CALCULATED_BG = gridMode === 'dark' ? '#1f2a36' : '#eef3f8';
  const CALCULATED_HOVER_BG = gridMode === 'dark' ? '#283646' : '#e3ebf3';
  const hoveredCellRef = useRef<{ col: number; row: number } | null>(null);

  /** Multi-action field cells only show a tooltip while the pointer is over
   *  their actual state/status icon or action lane; Glide calls onItemHovered
   *  only when the cell changes, so pointer moves within the cell are
   *  evaluated here. State updates happen only when the tooltip target flips. */
  const syncMultiActionTooltipAtPointer = useCallback((clientX: number, clientY: number) => {
    if (overlayOpenRef.current) return;
    if (tooltipActivationRef.current === 'glyph' && !iconTooltipRef.current) return;
    if (!rowTooltipRef.current && !iconTooltipRef.current) return;
    const hovered = hoveredCellRef.current;
    if (!hovered) return;
    const cell = getCellRef.current?.([hovered.col, hovered.row]);
    if (!cell || !isMultiActionFieldCell(cell)) return;
    const bounds = gridRef.current?.getBounds(hovered.col, hovered.row);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      hideTooltip();
      return;
    }
    const localX = clientX - bounds.x;
    const localY = clientY - bounds.y;
    if (localX < 0 || localX > bounds.width || localY < 0 || localY > bounds.height) {
      hideTooltip();
      return;
    }
    const actions = cell.data.actions?.length ?? 0;
    const stateOnly = actions === 0;
    const onStateIcon = isMultiActionStateIconHit(cell, bounds.width, bounds.height, localX);
    const onActionLane = isMultiActionFieldLaneHit(cell, localX, bounds.width, { theme: gridThemeRef.current ?? undefined });
    // Over an icon, iconTooltip wins when supplied. State-only cells (no
    // action lanes) keep whole-cell rowTooltip behavior for existing callers;
    // cells with action lanes keep their stricter lane-gated behavior.
    let source: 'row' | 'icon' | null = null;
    if (iconTooltipRef.current && (onStateIcon || onActionLane)) source = 'icon';
    else if (onActionLane && rowTooltipRef.current) source = 'row';
    else if (stateOnly && rowTooltipRef.current) source = 'row';
    if (!source) {
      hideTooltip();
      return;
    }
    const visible = tooltipStateRef.current;
    if (visible?.row === hovered.row && visible?.col === hovered.col && visible?.source === source) return;
    showTooltip(hovered, { x: clientX, y: clientY }, source);
  }, [hideTooltip, showTooltip]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const handler = (e: PointerEvent) => {
      pointerRef.current = { x: e.clientX, y: e.clientY };
      syncMultiActionTooltipAtPointer(e.clientX, e.clientY);
    };
    el.addEventListener('pointermove', handler, true);
    return () => el.removeEventListener('pointermove', handler, true);
  }, [syncMultiActionTooltipAtPointer]);

  const onItemHovered = useCallback((args: any) => {
    const loc = args?.kind === 'cell' && Array.isArray(args.location) ? args.location : null;
    const rawRow = loc && Number.isInteger(loc[1]) && loc[1] >= 0 && loc[1] < rowsRef.current.length ? loc[1] : null;
    const rawCol = loc && Number.isInteger(loc[0]) ? loc[0] : null;
    const nextCell = rawRow != null && rawCol != null && rawCol >= 0 && rawCol < COLUMNS.length
      ? { col: rawCol, row: rawRow }
      : null;
    const row = nextCell?.row ?? null;
    const prevCell = hoveredCellRef.current;
    if (prevCell?.col === nextCell?.col && prevCell?.row === nextCell?.row) return;
    const rowChanged = (prevCell?.row ?? null) !== row;
    hoveredCellRef.current = nextCell;

    // Cell/row-hover tooltip (item 115) + host row-hover mirror: these are NOT
    // decorative hover paint, so they keep working when hoverMode is 'none'.
    if (tooltipActivationRef.current === 'glyph') {
      // Glyph-only row hints are driven by the pointermove hit-test below,
      // which knows whether the pointer is on the action lane; leaving the
      // rows dismisses any active hint immediately.
      if (nextCell == null) clearGlyphTooltip();
    } else if ((rowTooltipRef.current || iconTooltipRef.current) && !overlayOpenRef.current) {
      if (nextCell == null) {
        hideTooltip();
      } else {
        const cell = getCellRef.current?.([nextCell.col, nextCell.row]);
        const multiAction = !!cell && isMultiActionFieldCell(cell);
        const actions = multiAction ? cell!.data.actions?.length ?? 0 : 0;
        // Cells with action lanes are lane-gated and decided on pointermove.
        // State-only cells (no actions) retain whole-cell rowTooltip behavior
        // when a rowTooltip is supplied; iconTooltip overrides it on the icon.
        if (multiAction && !(actions === 0 && rowTooltipRef.current)) {
          hideTooltip();
        } else if (rowTooltipRef.current) {
          const b = args?.bounds;
          showTooltip(nextCell, pointerRef.current ?? anchorFor({ bx: b?.x ?? 0, by: b?.y ?? 0, bw: b?.width ?? 0 }), 'row');
        } else {
          hideTooltip();
        }
      }
    }
    if (rowChanged) onRowHoverRef.current?.(row);
    // Even without hover tint, entering/leaving a cell reveals/hides its ⓘ.
    const damage = new Map<string, { cell: Item }>();
    const addCell = (col: number, rowIndex: number) => {
      if (col >= 0 && col < COLUMNS.length && rowIndex >= 0) {
        damage.set(`${col}:${rowIndex}`, { cell: [col, rowIndex] });
      }
    };
    if (effectiveHoverMode !== 'row' || !rowChanged) {
      if (prevCell) addCell(prevCell.col, prevCell.row);
      if (nextCell) addCell(nextCell.col, nextCell.row);
    } else {
      const rowsToRepaint = new Set<number>();
      if (prevCell) rowsToRepaint.add(prevCell.row);
      if (nextCell) rowsToRepaint.add(nextCell.row);
      for (const rowIndex of rowsToRepaint) for (let c = 0; c < COLUMNS.length; c++) addCell(c, rowIndex);
    }
    if (damage.size) gridRef.current?.updateCells([...damage.values()]);
  }, [COLUMNS.length, anchorFor, effectiveHoverMode, clearGlyphTooltip, hideTooltip, showTooltip]);

  /** Repaint the whole grid when the hover policy changes (stale washes). */
  useEffect(() => {
    hoveredCellRef.current = null;
    if (!gridRef.current) return;
    const damage: { cell: Item }[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < COLUMNS.length; c++) damage.push({ cell: [c, r] });
    }
    if (damage.length) gridRef.current.updateCells(damage);
  }, [effectiveHoverMode, rows.length, COLUMNS.length]);

  const getCellContentRef = useRef(getCellContent);
  getCellContentRef.current = getCellContent;
  const cellSelectableAt = useCallback((rowIndex: number, colIndex: number): boolean => {
    const colDef = COLUMNS[colIndex];
    const rowObj = rowsRef.current[rowIndex];
    if (!colDef || !rowObj) return true;
    return isGlideCellSelectable(getCellContentRef.current(colDef, rowObj, rowIndex) as { selectable?: boolean } | null);
  }, [COLUMNS]);
  const copyColumnByKey = useMemo(() => {
    const map = new Map(viewColumns.map(c => [c.key, c]));
    for (const c of copyAllSource) if (!map.has(c.key)) map.set(c.key, c);
    for (const c of columns) if (!map.has(c.key)) map.set(c.key, c);
    return map;
  }, [viewColumns, copyAllSource, columns]);
  const copyInput = useMemo<TableCopyInput<Record<string, string>>>(() => ({
    rows,
    viewColumns: copyViewColumns,
    allColumns: copyAllColumns,
    // Stored raw value first (IDs, numeric amounts, multiline text); when the
    // stored cell is empty, fall back to the cell's display/computed text so
    // calculated columns (e.g. resolved call times) are not blank.
    getValue: (row, key, rowIndex) => {
      const col = copyColumnByKey.get(key);
      const cell = col ? getCellContentRef.current(col, row, rowIndex) as any : null;
      // Roadmap 463: inert cells copy as blank aligned slots.
      if (cell && !isGlideCellSelectable(cell)) return '';
      const raw = row?.[key] ?? '';
      if (raw !== '') return raw;
      if (!col || !cell) return '';
      if (cell.kind === GridCellKind.Text) return String(cell.displayData ?? cell.data ?? '');
      return cell.copyData != null ? String(cell.copyData) : '';
    },
    filtered: copyFilter?.filtered,
    totalRowCount: copyFilter?.totalRowCount,
    hiddenByCollapse: copyFilter?.hiddenByCollapse,
    focusLabel: copyFilter?.focusLabel,
    focusTotalRowCount: copyFilter?.focusTotalRowCount,
  }), [rows, copyViewColumns, copyAllColumns, copyColumnByKey, copyFilter?.filtered, copyFilter?.totalRowCount, copyFilter?.hiddenByCollapse, copyFilter?.focusLabel, copyFilter?.focusTotalRowCount]);
  const copySummary = useMemo(() => summarizeTableCopy(copyInput), [copyInput]);

  /** Select one cell (used by in-cell action lanes + keyboard activation):
   *  updates the controlled selection + ref + cache before the host action
   *  runs, so a modal opens "from" that row/cell and focus returns to it. */
  const selectGridCell = useCallback((row: number, colIndex: number) => {
    if (row < 0 || colIndex < 0 || colIndex >= COLUMNS.length) return;
    const next: GridSelection = {
      columns: CompactSelection.empty(),
      rows: CompactSelection.empty(),
      current: {
        cell: [colIndex, row],
        range: { x: colIndex, y: row, width: 1, height: 1 },
        rangeStack: [],
      },
    };
    gridSelectionRef.current = next;
    setGridSelection(next);
    cacheSelection(next);
    gridRef.current?.focus();
    emitViewChange();
  }, [COLUMNS.length, cacheSelection, emitViewChange]);

  const getCell = useCallback(([col, row]: Item): GridCell => {
    const colDef = COLUMNS[col];
    const r = rowsRef.current[row];
    if (!colDef || !r) return stampGlideCellRole(textCell('', { readonly: true, allowOverlay: false }), { columnEditable: false, gridReadOnly: true });
    // A row band (budget category/account) covers EVERY lane, including the
    // trailing info/actions glyphs, so no disabled-grey hole appears
    // (roadmap 343). A cell's own themeOverride still wins over the band.
    const band = rowThemeRef.current?.(row);
    const withBand = (cell: GridCell): GridCell => band
      ? { ...cell, themeOverride: { ...band, ...((cell as any).themeOverride || {}) } }
      : cell;
    const gridReadOnly = !!readOnlyRef.current;
    if (colDef.key === 'info') {
      const info = rowInfo?.(row);
      if (gridReadOnly || !info) return stampGlideCellRole(withBand(textCell('', { readonly: true, allowOverlay: false, selectable: false })), { columnEditable: false, gridReadOnly: true });
      return stampGlideCellRole(withBand(infoGlyphCell({ label: info.title, onActivate: info.onClick })), { columnEditable: false, gridReadOnly });
    }
    if (colDef.key === 'actions') {
      // Painted row actions — the kit's canvas-native control cells. A lone
      // (i) action is the shared app glyph (details/inspect, NOT a chevron,
      // which reads as collapse/expand). Empty/disabled lanes are inert: no
      // dead focus stop or selection target (RM-463).
      const actions = rowActions?.(row) ?? [];
      if (gridReadOnly || actions.length === 0) return stampGlideCellRole(withBand(textCell('', { readonly: true, allowOverlay: false, selectable: false })), { columnEditable: false, gridReadOnly: true });
      if (actions.length === 1 && actions[0].icon === 'info') {
        return stampGlideCellRole(withBand(infoGlyphCell({ label: actions[0].title, onActivate: actions[0].onClick })), { columnEditable: false, gridReadOnly });
      }
      const kitActions = actions.filter(action => action.icon !== 'info');
      if (kitActions.length === 0) return stampGlideCellRole(withBand(textCell('', { readonly: true, allowOverlay: false, selectable: false })), { columnEditable: false, gridReadOnly: true });
      const buttons = kitActions.map(action => ({
        icon: action.icon as 'plus' | 'trash' | 'chevron',
        label: action.title,
        tone: action.icon === 'trash' ? ('danger' as const) : action.icon === 'chevron' || action.icon === 'info' ? ('neutral' as const) : ('accent' as const),
        onActivate: action.onClick,
      }));
      return stampGlideCellRole(withBand(buttons.length > 1
        ? kitGlyphGroupCell({ lane: 'full', buttons })
        : kitGlyphCell({ lane: 'full', ...buttons[0] })), { columnEditable: false, gridReadOnly });
    }
    let cell = withBand(getCellContent(colDef, r, row));
    // Merged heading spans arrive in the host's ORIGINAL column-index space;
    // remap them into the personal visible order (hidden -> compressed; a
    // non-member moved between members drops the merge to plain cells).
    if ((cell as { span?: readonly [number, number] }).span) {
      const span = (cell as { span?: readonly [number, number] }).span;
      const remapped = remapGlideSpan(span, originalColumnKeys, visibleColumnKeys);
      if (remapped && (remapped[0] !== span![0] || remapped[1] !== span![1])) {
        cell = { ...cell, span: remapped } as GridCell;
      } else if (!remapped) {
        const { span: _dropped, ...rest } = cell as GridCell & { span?: readonly [number, number] };
        cell = rest as GridCell;
      }
    }
    if (isKitActionFieldCell(cell) && cell.data.action) {
      // Shared contract: an action-lane click selects this row/cell FIRST, then
      // opens its details (the modal's opener / focus fallback is the grid).
      // A merged span selects its FIRST column (the Account / Description cell).
      const selectCol = cell.span ? cell.span[0] : col;
      const endCol = cell.span?.[1] ?? col;
      const hover = hoveredCellRef.current;
      const selected = gridSelectionRef.current.current?.cell;
      const showInfo = (hover?.row === row && hover.col >= selectCol && hover.col <= endCol)
        || (selected?.[1] === row && selected[0] >= selectCol && selected[0] <= endCol);
      // Remove the hit target along with the glyph. Keep the kit field, its
      // editor and its accessible action description even when idle.
      cell = cell.data.action.icon === 'info' && !showInfo
        ? { ...cell, data: { ...cell.data, action: undefined } }
        : wrapActionFieldActivation(cell, () => selectGridCell(row, selectCol));
    }
    if (isMultiActionFieldCell(cell) && cell.data.actions?.length) {
      // Same select-then-act contract for the app multi-action field cell.
      const selectCol = cell.span ? cell.span[0] : col;
      cell = wrapMultiActionFieldActivation(cell, () => selectGridCell(row, selectCol)) as GridCell;
    }
    const columnEditable = editableKeys.has(colDef.key);
    const roleCtx = { columnEditable, gridReadOnly };
    // Roadmap 364: a changed cell carries Glide's fade stamp; theme/bands and
    // the cell's own flags stay untouched.
    const flash = (c: GridCell): GridCell => {
      const rowKey = rowKeyFor(r, row);
      const stamp = flashStamp(rowKey, colDef.key);
      if (stamp === undefined) return c;
      const duration = flashDuration(rowKey, colDef.key);
      const timed = { ...c, lastUpdated: stamp, ...(duration ? { flashDuration: duration } : {}) };
      // Numeric direction: cost reduced = calm green, increased = red.
      const direction = flashTone(rowKey, colDef.key);
      if (!direction) return timed as GridCell;
      const flashBg = direction === 'up'
        ? (gridMode === 'dark' ? '#7f1d1d' : '#fecaca')
        : (gridMode === 'dark' ? '#14532d' : '#bbf7d0');
      const existing = (c as { themeOverride?: Record<string, unknown> }).themeOverride;
      return { ...timed, themeOverride: { ...existing, bgSearchResult: flashBg } } as GridCell;
    };
    const hoveredAt = hoveredCellRef.current;
    const hovered = isGlideCellHovered(
      effectiveHoverMode,
      hoveredAt ? [hoveredAt.col, hoveredAt.row] : null,
      col,
      row,
    );
    const initialRole = resolveGlideCellRole(cell as any, roleCtx);
    // Picker columns (entity/enum editors) carry the kit's chevron lane so the
    // dropdown affordance is visible without opening the cell. Only editable
    // columns get the affordance — a locked/read-only cell never looks editable.
    let surface: GridCell = cell;
    if (initialRole === 'editable') {
      const editorCfg = getEditor?.(row, colDef.key) ?? editors?.[colDef.key];
      if (editorCfg && (editorCfg.kind === 'entity' || editorCfg.kind === 'enum') && (cell as any).kind === GridCellKind.Text) {
        surface = kitPickerCell({
          value: String((cell as any).displayData ?? (cell as any).data ?? ''),
          seedValue: String((editorCfg as any).seedValue ?? r[colDef.key] ?? ''),
          label: `${colDef.label} for row ${row + 1}`,
          placeholder: '—',
          onOpen: () => gridRef.current?.openCellEditor(col, row),
        }) as GridCell;
      }
    }
    const role = resolveGlideCellRole(surface as any, roleCtx);
    // A formula cell is calculated for writes/paste/fill (explicit role), but
    // its overlay opens the inline formula editor (roadmap 419) — keep that
    // opt-in allowOverlay rather than stripping it like other non-editable
    // cells. Locked/read-only grids never get the opt-in.
    const overlayEditorCfg = getEditor?.(row, colDef.key) ?? editors?.[colDef.key];
    const formulaOverlay = !gridReadOnly
      && overlayEditorCfg?.kind === 'formula'
      && (surface as { allowOverlay?: boolean }).allowOverlay === true;
    // The fill handle copies raw grid cells from getCellContent: tag formula
    // cells with their stored expression so dragging a formula copies the
    // formula (not its painted number) to eligible formula targets.
    const formulaFillMarker = editableKeys.has(colDef.key) && overlayEditorCfg?.kind === 'formula'
      ? overlayEditorCfg.formula
      : undefined;
    const withFormulaFillMarker = (out: GridCell): GridCell => formulaFillMarker
      ? ({ ...out, formulaExpression: formulaFillMarker } as unknown as GridCell)
      : out;
    // Non-editable roles (read-only/calculated/structural/action) never open
    // the overlay editor — a double-click must not show a disabled textarea
    // with the raw stored value (roadmap 416 R2 visual audit).
    const overlaySafe: GridCell = role !== 'editable' && !formulaOverlay && (surface as { allowOverlay?: boolean }).allowOverlay !== false
      ? ({ ...surface, allowOverlay: false } as GridCell)
      : surface;
    const stamped: GridCell = withGlideCellRole(overlaySafe, role);
    const own = (stamped as any).themeOverride?.bgCell as string | undefined;
    const hasOwnBg = !!own || !!band?.bgCell;
    /* Automatic role/hover surfaces carry the kit marker (`glideRoleBg`):
       selection keeps the opaque accentLight tint. Deliberate caller tints
       (hasOwnBg) bypass this and wash under selection instead. */
    const withBg = (bg: string): GridCell => flash(withGlideRoleSurface(stamped, bg) as GridCell);
    if (role === 'editable') {
      // Editable inputs stay white at rest (the grid's own bg — the "field"
      // surface); a near-white hover repaint keeps the row responsive. A
      // caller-tinted editable cell (the status cells, roadmap 345) keeps its
      // tint at rest AND on hover.
      if (hasOwnBg) return withFormulaFillMarker(flash(stamped));
      return withFormulaFillMarker(hovered ? withBg(EDITABLE_HOVER_BG) : flash(stamped));
    }
    if (role === 'calculated') {
      // Quiet persistent surface even idle/unfocused; a band/own tint wins.
      if (hasOwnBg) return withFormulaFillMarker(flash(stamped));
      return withFormulaFillMarker(withBg(hovered ? CALCULATED_HOVER_BG : CALCULATED_BG));
    }
    if (role === 'read-only') {
      // Read-only = disabled: neutral grey at rest, a touch deeper on hover,
      // unless the caller supplied its own band colour.
      if (hasOwnBg) return withFormulaFillMarker(flash(stamped));
      return withFormulaFillMarker(withBg(hovered ? READONLY_HOVER_BG : READONLY_BG));
    }
    // Structural / action: preserve bands, no disabled tint, no data wash.
    return withFormulaFillMarker(flash(stamped));
  }, [COLUMNS, originalColumnKeys, visibleColumnKeys, getCellContent, getEditor, editors, rowActions, rowInfo, selectGridCell, EDITABLE_HOVER_BG, READONLY_BG, READONLY_HOVER_BG, CALCULATED_BG, CALCULATED_HOVER_BG, flashStamp, flashTone, flashDuration, gridMode, rowKeyFor, effectiveHoverMode, editableKeys]);
  getCellRef.current = getCell;

  // Glyph-only hover explanations (Budget formulas / pins / links): the hint
  // follows the pointer only while it sits on a painted action-glyph lane;
  // moving into the cell body hides it until the glyph is re-entered. Other
  // grids keep the default full-cell `rowTooltip` activation untouched.
  useEffect(() => {
    if (tooltipActivation !== 'glyph') return;
    const el = wrapperRef.current;
    if (!el) return;
    const handler = (e: PointerEvent) => {
      const grid = gridRef.current;
      if (!grid) { clearGlyphTooltip(); return; }
      const args = grid.getMouseArgsForPosition(e.clientX, e.clientY);
      if (!args || args.kind !== 'cell') { clearGlyphTooltip(); return; }
      const [col, row] = args.location;
      const colDef = COLUMNS[col];
      const rowData = rowsRef.current[row];
      if (!colDef || !rowData || !rowTooltipRef.current) { clearGlyphTooltip(); return; }
      const content = getCell([col, row]);
      let textWidth = 0;
      if (isKitActionFieldCell(content) && content.data.action && (content.data.actionPlacement ?? 'trailing') === 'after-text') {
        const label = content.data.displayValue ?? content.data.value ?? content.data.placeholder ?? '';
        textWidth = measureGlideTextWidth(label, fontSize);
      }
      if (!isGlideCellGlyphHit(content, args.bounds.width, args.localEventX, textWidth)) {
        clearGlyphTooltip();
        return;
      }
      if (!rowTooltipRef.current(rowData, row, colDef.key)) {
        clearGlyphTooltip();
        return;
      }
      showGlyphTooltip(row, col, e.clientX, e.clientY);
    };
    el.addEventListener('pointermove', handler, true);
    return () => el.removeEventListener('pointermove', handler, true);
  }, [tooltipActivation, getCell, fontSize, clearGlyphTooltip, showGlyphTooltip]);

  // Editing, context menus and grid scrolling/resizing move the cell away
  // from the pointer — dismiss the glyph hint until an icon is re-entered.
  useEffect(() => {
    if (tooltipActivation !== 'glyph') return;
    if (cellEditing || contextMenu) clearGlyphTooltip();
  }, [tooltipActivation, cellEditing, contextMenu, clearGlyphTooltip]);
  useEffect(() => {
    if (tooltipActivation !== 'glyph') return;
    clearGlyphTooltip();
  }, [tooltipActivation, gridSelection, clearGlyphTooltip]);
  useEffect(() => {
    if (tooltipActivation !== 'glyph' || !currentWindow) return;
    const hide = () => clearGlyphTooltip();
    currentWindow.addEventListener('scroll', hide, true);
    currentWindow.addEventListener('resize', hide);
    return () => {
      currentWindow.removeEventListener('scroll', hide, true);
      currentWindow.removeEventListener('resize', hide);
    };
  }, [tooltipActivation, currentWindow, clearGlyphTooltip]);


  /** Glide draws header text left-aligned only; repaint centered columns so
   *  each title lines up with its (centered) cells. `wrapHeaders` wraps the
   *  title into the column (word-wrapped, clipped to the cell) — the canvas
   *  never wraps on its own. */
  const drawHeader = useCallback((args: any, drawContent: () => void) => {
    drawContent();
    const { ctx, rect, column, columnIndex, theme } = args;
    const colDef = COLUMNS[columnIndex];
    if (!colDef) return;
    const centered = (colDef.align ?? 'left') === 'center';
    if (!centered && !wrapHeaders) return;
    ctx.save();
    ctx.fillStyle = theme.bgHeader;
    ctx.fillRect(rect.x + 1, rect.y, rect.width - 2, rect.height);
    if (args.isSelected || args.hasSelectedCell) {
      ctx.fillStyle = theme.bgHeaderHasFocus;
      ctx.fillRect(rect.x + 1, rect.y, rect.width - 2, rect.height);
    }
    if (args.hoverAmount > 0) {
      ctx.globalAlpha = args.hoverAmount;
      ctx.fillStyle = theme.bgHeaderHovered;
      ctx.fillRect(rect.x + 1, rect.y, rect.width - 2, rect.height);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = args.isSelected || args.hasSelectedCell
      ? theme.textDark
      : theme.textHeader;
    ctx.textAlign = centered ? 'center' : 'left';
    ctx.textBaseline = 'middle';
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    const x = centered ? rect.x + rect.width / 2 : rect.x + 6;
    if (!wrapHeaders) {
      ctx.fillText(String(column.title), x, rect.y + rect.height / 2);
    } else {
      const lines: string[] = [];
      let line = '';
      const maxW = rect.width - 8;
      for (const word of String(column.title).split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width <= maxW) { line = next; continue; }
        if (line) { lines.push(line); line = ''; }
        // A single word wider than the column hard-splits by characters —
        // the same last resort as the static table's CSS `break-word`.
        let chunk = '';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk + ch).width > maxW) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        }
        line = chunk;
      }
      if (line) lines.push(line);
      const lh = Math.min(14, rect.height / Math.max(1, lines.length));
      const startY = rect.y + rect.height / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => ctx.fillText(l, x, startY + i * lh));
    }
    ctx.restore();
  }, [COLUMNS, wrapHeaders]);

  /** Every editor close (Enter/Tab/Escape/click-away) clears the editing flag
   *  before the shared escape/cancel seam runs. */
  const onFinishedEditingTracked = useCallback((...args: Parameters<typeof escapeCancel.onFinishedEditing>) => {
    setCellEditing(false);
    escapeCancel.onFinishedEditing(...args);
  }, [escapeCancel]);

  /** Painted control cells + in-cell action lanes own their clicks; repaint so
   *  the press flash runs. */
  const onCellClicked = useCallback((cell: Item) => {
    const content = getCell(cell);
    if (!isControlCell(content) && !isKitActionFieldCell(content) && !isMultiActionFieldCell(content)) return;
    // A merged span is painted from its first column; damage that cell so a
    // lane press flash on a later span column actually repaints the glyph.
    const isFieldCell = isKitActionFieldCell(content) || isMultiActionFieldCell(content);
    const target: Item = isFieldCell && content.span
      ? [content.span[0], cell[1]]
      : cell;
    requestAnimationFrame(() => gridRef.current?.updateCells([{ cell: target }]));
  }, [getCell]);

  /** Enter/Space on a painted control or app glyph fires it once. The custom
   *  canvas cells (info, colour swatch, pencil picker) are REAL grid cells, so
   *  keyboard activation must match their pointer behaviour. */
  const onCellActivated = useCallback((cell: Item) => {
    const content = getCell(cell);
    const [actCol, actRow] = cell;
    const actColDef = COLUMNS[actCol];
    const actRowObj = rowsRef.current[actRow];
    const raw = actColDef && actRowObj ? getCellContentRef.current(actColDef, actRowObj, actRow) : null;
    if (!isGlideCellSelectable(raw as { selectable?: boolean } | null)) return;
    const role = raw
      ? resolveGlideCellRole(raw as any, {
          columnEditable: editableKeys.has(actColDef!.key),
          gridReadOnly: !!readOnlyRef.current,
        })
      : 'read-only';
    const formulaOverlay = !readOnlyRef.current
      && actColDef
      && getEditor?.(actRow, actColDef.key)?.kind === 'formula'
      && (raw as { allowOverlay?: boolean } | null)?.allowOverlay === true;
    // A normal editable cell activation opens the cell editor (double-click or
    // edit-on-type); controls/actions/calculated/read-only cells open their own
    // affordance instead and never arm the editing indicator. An editable
    // formula cell opens the inline formula editor (roadmap 419).
    if ((role === 'editable' || formulaOverlay) && !isControlCell(content)) setCellEditing(true);
    // A non-editable action-field cell (structural heading / locked / markup)
    // opens its details on Enter/Space/double-click — details viewing is a
    // read-only-safe operation, so it stays live when the grid is locked. An
    // editable description keeps Enter/double-click for text editing; use
    // Alt+Enter (or its lane click) for details.
    if (isKitActionFieldCell(content) && role !== 'editable' && content.data.action) {
      pressControlCell(cell, content.data.action.label);
      content.data.action.onActivate?.();
      requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
      return;
    }
    // App multi-action field: non-editable/locked cells and locked formula
    // cells fire their primary action on Enter/Space/double-click. An editable
    // formula cell keeps Enter for the inline formula editor (roadmap 419).
    if (isMultiActionFieldCell(content) && role !== 'editable' && !formulaOverlay && content.data.actions?.length) {
      const action = content.data.actions[0];
      pressControlCell(cell, action.label);
      action.onActivate?.();
      requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
      return;
    }
    const data = (content as any).data as { kind?: string; onActivate?: () => void; onOpen?: () => void } | undefined;
    // View-only toggles (the budget band disclosure) stay live in read-only.
    if (data?.kind === 'lemon-disclosure') {
      data.onActivate?.();
      return;
    }
    if (!readOnlyRef.current && data) {
      if (data.kind === 'lemon-info') {
        data.onActivate?.();
        return;
      }
    }
    const button = isKitGlyphGroupCell(content)
      ? content.data.buttons[0]
      : isKitGlyphCell(content)
        ? content.data
        : undefined;
    if (!button || readOnlyRef.current) {
      escapeCancel.onCellActivated();
      return;
    }
    pressControlCell(cell, button.label);
    button.onActivate?.();
    requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
  }, [getCell, escapeCancel, COLUMNS, editableKeys, getEditor]);

  /** Applies a set of edits as ONE commit — a whole paste/fill/clear is one
   *  undo entry for the caller. `flash` marks the exact cells the batch wrote
   *  (single-cell typing stays unmarked — your own keystroke needs no echo). */
  const applyEdits = useCallback((
    edits: (PasteEdit & { formula?: string; scheduleLink?: BudgetLineSource | 'unlink'; reset?: boolean; valueKind?: 'id' })[],
    flash = false,
    allowFormulaNumericReplacement = false,
  ) => {
    if (readOnlyRef.current) return;
    const out: InlineGlideEdit[] = [];
    for (const edit of edits) {
      if (!editableKeys.has(edit.colKey)) continue;
      const rowObj = rowsRef.current[edit.row];
      if (!rowObj) continue;
      const colDef = COLUMNS.find(c => c.key === edit.colKey);
      if (!colDef) continue;
      // Shared role gate: paste/fill/cut/clear never write through structural,
      // action, calculated or read-only cells (e.g. budget band rows).
      const raw = getCellContentRef.current(colDef, rowObj, edit.row);
      const rawAny = raw as { allowOverlay?: boolean; readonly?: boolean; selectable?: boolean };
      // Roadmap 463: inert cells are never write targets (paste/fill/cut/clear).
      if (!isGlideCellSelectable(rawAny)) continue;
      if (edit.scheduleLink !== undefined) {
        // Only a cell configured with the schedule-link overlay may receive a
        // structured link choice; same writable/overlay role gate as formulas.
        const editorCfg = getEditor?.(edit.row, edit.colKey) ?? editors?.[edit.colKey];
        if (editorCfg?.kind !== 'formula' || !editorCfg.scheduleLink) continue;
        const role = resolveGlideCellRole(raw as any, { columnEditable: true, gridReadOnly: false });
        const allowed = role === 'editable'
          || ((role === 'calculated' || role === 'read-only') && rawAny.allowOverlay === true && rawAny.readonly !== true);
        if (!allowed) continue;
        out.push({ row: edit.row, colKey: edit.colKey, value: '', scheduleLink: edit.scheduleLink });
        continue;
      }
      if (edit.formula !== undefined) {
        // Formula commits are explicit opt-in: only a cell configured with a
        // formula editor can receive one. Allow editable cells and calculated
        // formula cells that opted into the overlay, never locked/read-only ones.
        const editorCfg = getEditor?.(edit.row, edit.colKey) ?? editors?.[edit.colKey];
        if (editorCfg?.kind !== 'formula') continue;
        const role = resolveGlideCellRole(raw as any, { columnEditable: true, gridReadOnly: false });
        const allowed = role === 'editable'
          || ((role === 'calculated' || role === 'read-only') && rawAny.allowOverlay === true && rawAny.readonly !== true);
        if (!allowed) continue;
        out.push({ row: edit.row, colKey: edit.colKey, value: '', formula: edit.formula });
        continue;
      }
      // Clipboard/fill text starting with `=` on a formula-capable cell is a
      // structured formula draft (the same shape the inline overlay commits),
      // not numeric text. Non-formula columns keep the literal text.
      if (!edit.reset && edit.val.trim().startsWith('=')) {
        const editorCfg = getEditor?.(edit.row, edit.colKey) ?? editors?.[edit.colKey];
        if (editorCfg?.kind === 'formula') {
          const role = resolveGlideCellRole(raw as any, { columnEditable: true, gridReadOnly: false });
          const allowed = role === 'editable'
            || ((role === 'calculated' || role === 'read-only') && rawAny.allowOverlay === true && rawAny.readonly !== true);
          if (!allowed) continue;
          out.push({ row: edit.row, colKey: edit.colKey, value: '', formula: edit.val.trim().replace(/^=/, '').trim() });
          continue;
        }
      }
      // Narrow numeric-replacement allowance: typing a number over an existing
      // formula cell emits a plain Text edit (no formulaExpression marker). It
      // is only accepted for a SINGLE-cell edit on a configured formula-editor
      // cell that is still writable (never locked/read-only, never paste/fill).
      const formulaNumericReplacement = allowFormulaNumericReplacement
        && edit.val.trim() !== ''
        && getEditor?.(edit.row, edit.colKey)?.kind === 'formula'
        && rawAny.allowOverlay === true
        && rawAny.readonly !== true;
      if (!isGlideCellEditable(raw as any, { columnEditable: true, gridReadOnly: false }) && !formulaNumericReplacement) continue;
      out.push({
        row: edit.row,
        colKey: edit.colKey,
        value: edit.val,
        ...(edit.reset ? { reset: true } : {}),
        ...(edit.valueKind ? { valueKind: edit.valueKind } : {}),
      });
    }
    if (out.length > 0) {
      const items: { cell: Item }[] = [];
      const cells: { rowKey: string; colKey: string }[] = [];
      for (const edit of out) {
        const col = COLUMNS.findIndex(c => c.key === edit.colKey);
        const rowObj = rowsRef.current[edit.row];
        if (col < 0 || !rowObj) continue;
        items.push({ cell: [col, edit.row] });
        cells.push({ rowKey: rowKeyFor(rowObj, edit.row), colKey: edit.colKey });
      }
      // Multi-cell batches (range fill, paste, fill, cut, range clear) mark
      // their directly written cells (like Breakdown range fill) and broadcast
      // the derived diff. Single-cell edits/resets stay calm directly while
      // other cells whose displayed values change ripple in propagation order.
      if (flash && cells.length > 0) {
        markFlash(cells, items);
      } else {
        notifyLocalFlash(cells);
      }
      onCommit(out);
    }
  }, [COLUMNS, editableKeys, onCommit, markFlash, rowKeyFor, getCellContent, getEditor, editors, notifyLocalFlash]);

  const getEffectiveRange = useCallback((): { x: number; y: number; width: number; height: number } | null => {
    // A hidden cursor column is cleared BEFORE any copy/cut/clear/fill runs —
    // never retarget the action to the neighbouring visible column.
    syncSelectionWithLayout();
    return effectiveGridRange(gridSelectionRef.current, rows.length, COLUMNS.length);
  }, [rows.length, COLUMNS.length, syncSelectionWithLayout]);

  const onCellsEdited = useCallback((edits: readonly { location: Item; value: EditableGridCell }[]) => {
    if (readOnlyRef.current) return false;
    // Action-field cells stay CUSTOM while typing; their payload carries the
    // edited text (never the action lane).
    const editText = (value: EditableGridCell): string | null => {
      if (value.kind === GridCellKind.Text) return value.data;
      const actionText = actionFieldCellText(value);
      if (actionText !== undefined) return actionText;
      const multiText = multiActionFieldCellText(value);
      if (multiText !== undefined) return multiText;
      return null;
    };
    const range = getEffectiveRange();
    /** A writable formula-capable cell: configured formula editor, editable
     *  column, opt-in overlay on the raw cell, not structural/read-only. */
    const formulaTargetAt = (rowIndex: number, colIndex: number): string | null => {
      const colKey = COLUMNS[colIndex]?.key;
      if (!colKey || !editableKeys.has(colKey)) return null;
      const rowObj = rowsRef.current[rowIndex];
      if (!rowObj) return null;
      const cfg = getEditor?.(rowIndex, colKey) ?? editors?.[colKey];
      if (!cfg || cfg.kind !== 'formula') return null;
      const raw = getCellContentRef.current(COLUMNS[colIndex], rowObj, rowIndex) as { allowOverlay?: boolean; readonly?: boolean } | null;
      if (!raw || raw.allowOverlay !== true || raw.readonly === true) return null;
      const role = resolveGlideCellRole(raw as any, { columnEditable: true, gridReadOnly: false });
      return role === 'editable' || role === 'calculated' || role === 'read-only' ? colKey : null;
    };

    const singleEdit = edits.length === 1 ? edits[0] : null;
    const singleLink = singleEdit ? scheduleLinkCommitValue(singleEdit.value) : undefined;
    if (singleEdit && singleLink !== undefined) {
      // Structured schedule-link choice from the Qty `@` overlay: never a text
      // value, never range-filled; host applies LINK/UNLINK in one batch.
      const colKey = COLUMNS[singleEdit.location[0]]?.key || '';
      applyEdits([{ row: singleEdit.location[1], colKey, val: '', scheduleLink: singleLink }], false);
      return true;
    }
    const singleFormula = singleEdit ? formulaCommitValue(singleEdit.value) : undefined;
    const firstText = singleFormula === undefined && singleEdit ? editText(singleEdit.value) : null;

    // Multi-cell formula input: a committed formula (or `=` entry) with a
    // multi-cell selection is applied to EVERY eligible formula-capable cell
    // in the effective selection, including the anchor. The same absolute
    // expression is sent to each target (no relative row shifting); the host
    // pre-validates every target before writing (atomic batch, one undo).
    if (singleEdit && singleFormula !== undefined) {
      if (range && range.width * range.height > 1) {
        const expanded: (PasteEdit & { formula?: string })[] = [];
        for (let r = range.y; r < range.y + range.height; r++) {
          for (let c = range.x; c < range.x + range.width; c++) {
            const colKey = formulaTargetAt(r, c);
            if (colKey) expanded.push({ row: r, colKey, val: '', formula: singleFormula });
          }
        }
        if (expanded.length > 0) {
          applyEdits(expanded, true);
          return true;
        }
      }
      const row = singleEdit.location[1];
      const colIndex = singleEdit.location[0];
      const colKey = COLUMNS[colIndex]?.key || '';
      if (formulaTargetAt(row, colIndex)) {
        // Math adjustment / absolute math (marked drafts) flash the edited cell too.
        const mathCommit = singleFormula.startsWith('\u0001') || singleFormula.startsWith('\u0002');
        applyEdits([{ row, colKey, val: '', formula: singleFormula }], mathCommit);
      }
      return true;
    }

    const mappedEdits: (PasteEdit & { formula?: string; scheduleLink?: BudgetLineSource | 'unlink'; valueKind?: 'id' })[] = [];
    for (const e of edits) {
      const row = e.location[1];
      const colIndex = e.location[0];
      const colKey = COLUMNS[colIndex]?.key || '';
      const scheduleLink = scheduleLinkCommitValue(e.value);
      if (scheduleLink !== undefined) {
        mappedEdits.push({ row, colKey, val: '', scheduleLink });
        continue;
      }
      const formula = formulaCommitValue(e.value);
      if (formula !== undefined) {
        // Fill-handle formula copies / multi-cell formula edits: only actual
        // formula-capable targets receive the expression; non-formula columns
        // and protected override cells are skipped.
        if (!formulaTargetAt(row, colIndex)) continue;
        mappedEdits.push({ row, colKey, val: '', formula });
        continue;
      }
      const valueKind = (e.value as { valueKind?: 'id' }).valueKind;
      mappedEdits.push({
        row,
        colKey,
        val: editText(e.value) ?? (e.value.kind === GridCellKind.Boolean ? String(e.value.data) : ''),
        ...(valueKind ? { valueKind } : {}),
      });
    }
    if (mappedEdits.length === 0) return true;

    // Numeric replacement is SINGLE-CELL ONLY. For a multi-cell selection keep
    // range-fill semantics: spread the value across writable cells and let the
    // role gate skip formula/calculated cells (never overwrite them).
    const singleCellSelection = !range || (range.width === 1 && range.height === 1);
    const singleColKey = singleEdit ? COLUMNS[singleEdit.location[0]]?.key : undefined;
    const singleEditorCfg = singleEdit && singleColKey
      ? (getEditor?.(singleEdit.location[1], singleColKey) ?? editors?.[singleColKey])
      : undefined;
    const singleFormulaNumericReplacement = singleEdit !== null
      && singleFormula === undefined
      && singleCellSelection
      && firstText !== null
      && firstText.trim() !== ''
      && singleEditorCfg?.kind === 'formula'
      && !!singleEditorCfg.formula;
    if (firstText !== null && range && range.width * range.height > 1) {
      const singleValueKind = singleEdit ? (singleEdit.value as { valueKind?: 'id' }).valueKind : undefined;
      const spread = expandRangeFill(range, COLUMNS, firstText).map(edit => (
        singleValueKind ? { ...edit, valueKind: singleValueKind } : edit
      ));
      if (spread.length > 1) {
        // Typing a plain number over a selected numeric range replaces any
        // formula in those cells with the number (single-cell behaviour
        // extended to the whole selection); paste/fill still protect formulas.
        applyEdits(spread, true, singleEditorCfg?.kind === 'formula');
        return true;
      }
    }
    const inlineMathCommit = singleEditorCfg?.kind === 'formula'
      && firstText !== null
      && isInlineArithmeticText(firstText);
    applyEdits(mappedEdits, edits.length > 1 || inlineMathCommit, singleFormulaNumericReplacement);
    return true;
  }, [COLUMNS, editableKeys, applyEdits, getEffectiveRange, getEditor, editors]);

  const handlePaste = useCallback((target: Item, values: readonly (readonly string[])[]) => {
    if (readOnlyRef.current) return false;
    syncSelectionWithLayout();
    const plan = planGridPaste<null>(
      target,
      values,
      rowsRef.current.length,
      COLUMNS,
      gridSelectionRef.current?.current?.range,
      () => null,
    );
    applyEdits(plan.editRows, true);
    // Returning false stops Glide from also applying the paste itself.
    return false;
  }, [COLUMNS, applyEdits, syncSelectionWithLayout]);

  const handleCopy = useCallback(async () => {
    const range = getEffectiveRange();
    if (!range) return;
    const text = buildCopyText(rows, COLUMNS, range, cellSelectableAt, (rowIndex, _colIndex, key) => {
      const formula = getFormula?.(rowIndex, key);
      if (formula == null) return undefined;
      const trimmed = String(formula).trim();
      return trimmed ? `=${trimmed.replace(/^=/, '').trim()}` : undefined;
    });
    if (text.length > 0) await clipboardWrite(text);
    setContextMenu(null);
  }, [rows, COLUMNS, cellSelectableAt, getEffectiveRange, getFormula]);

  /** Whole-table copy (roadmap 403): reads the host's rows directly (never the
   *  canvas/DOM), writes TSV + HTML, and performs no store edits/undo entry. */
  const handleCopyTable = useCallback((scope: TableCopyScope) => {
    setContextMenu(null);
    void copyTableToClipboard(copyInput, scope);
  }, [copyInput]);

  const handleCut = useCallback(async () => {
    if (readOnlyRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    const { text, committers } = buildCutPlan(rows, COLUMNS, range, cellSelectableAt);
    if (text.length > 0) {
      await clipboardWrite(text);
      applyEdits(committers.map(c => ({ ...c, val: '' })), true);
    }
    setContextMenu(null);
  }, [rows, COLUMNS, applyEdits, cellSelectableAt, getEffectiveRange]);

  // Only a deliberate single-cell clear removes an expression. Cut, paste
  // and range edits still skip calculated cells.
  const resetSingleCell = useCallback((range: Rectangle) => {
    if (readOnlyRef.current || range.width !== 1 || range.height !== 1) return false;
    const colKey = COLUMNS[range.x]?.key;
    if (!colKey) return false;
    const cellAt = rowsRef.current[range.y] ? getCellContentRef.current(COLUMNS[range.x], rowsRef.current[range.y], range.y) : null;
    if (!isGlideCellSelectable(cellAt as { selectable?: boolean } | null)) return true;
    const editor = getEditor?.(range.y, colKey);
    if (editor?.kind === 'formula' && editor.formula) {
      applyEdits([{ row: range.y, colKey, val: '', formula: '' }], false);
      return true;
    }
    return onClearCell?.(range.y, colKey) ?? false;
  }, [COLUMNS, getEditor, applyEdits, onClearCell]);

  const handleClear = useCallback(() => {
    if (readOnlyRef.current) { setContextMenu(null); return; }
    const range = getEffectiveRange();
    if (!range) return;
    if (resetSingleCell(range)) { setContextMenu(null); return; }
    if (onClearCell) {
      // Per-cell criteria for range Clear/Delete (Qty peels formula → pin/link
      // → manual 0 on repeated presses), grouped in ONE undo batch. The
      // selected reset cells themselves flash too.
      const flashCells: { rowKey: string; colKey: string }[] = [];
      const flashItems: { cell: Item }[] = [];
      for (let r = range.y; r < range.y + range.height; r++) {
        const rowObj = rowsRef.current[r];
        if (!rowObj) continue;
        for (let c = range.x; c < range.x + range.width; c++) {
          const key = COLUMNS[c]?.key;
          if (!key || !editableKeys.has(key)) continue;
          if (!cellSelectableAt(r, c)) continue;
          flashCells.push({ rowKey: rowKeyFor(rowObj, r), colKey: key });
          flashItems.push({ cell: [c, r] as Item });
        }
      }
      onBeginRangeBatch?.();
      try {
        for (let r = range.y; r < range.y + range.height; r++) {
          for (let c = range.x; c < range.x + range.width; c++) {
            resetSingleCell({ x: c, y: r, width: 1, height: 1 });
          }
        }
      } finally {
        onEndRangeBatch?.();
      }
      if (flashCells.length > 0) markFlash(flashCells, flashItems);
      setContextMenu(null);
      return;
    }
    const edits: (PasteEdit & { formula?: string; reset?: boolean })[] = [];
    for (let r = range.y; r < range.y + range.height; r++) {
      for (let c = range.x; c < range.x + range.width; c++) {
        const key = COLUMNS[c]?.key;
        if (!key || !editableKeys.has(key)) continue;
        const editor = getEditor?.(r, key);
        if (editor?.kind === 'formula' && editor.formula) edits.push({ row: r, colKey: key, val: '', formula: '' });
        else edits.push({ row: r, colKey: key, val: '', reset: true });
      }
    }
    applyEdits(edits, true);
    setContextMenu(null);
  }, [COLUMNS, editableKeys, applyEdits, cellSelectableAt, getEffectiveRange, getEditor, markFlash, onBeginRangeBatch, onClearCell, onEndRangeBatch, resetSingleCell]);

  const getPasteTarget = useCallback((): Item | null => {
    syncSelectionWithLayout();
    const sel = gridSelectionRef.current;
    let cell = sel.current?.cell;
    if (!cell && sel.rows.length > 0) {
      for (let i = 0; i < rowsRef.current.length; i++) {
        if (sel.rows.hasIndex(i)) { cell = [0, i] as Item; break; }
      }
    }
    return cell ?? null;
  }, [syncSelectionWithLayout]);

  const pasteTextAtSelection = useCallback((text: string) => {
    if (readOnlyRef.current) return;
    const cell = getPasteTarget();
    if (!cell) return;
    handlePaste(cell, parseGlideClipboardTSV(text));
  }, [getPasteTarget, handlePaste]);

  const handlePasteFromMenu = useCallback(async () => {
    const text = await clipboardRead();
    if (text) pasteTextAtSelection(text);
    setContextMenu(null);
  }, [pasteTextAtSelection]);

  // Several inline grids can retain selections on one page. Only the last
  // grid interacted with owns clipboard shortcuts, including on touch where
  // the canvas may not retain DOM focus.
  const ownsClipboard = useRef(false);
  const pasteInActiveGrid = useCallback((text: string) => {
    if (ownsClipboard.current && currentDocument === document) pasteTextAtSelection(text);
  }, [currentDocument, pasteTextAtSelection]);
  useGlidePasteInterception(pasteInActiveGrid);

  // Physical keyboard (Cmd/Ctrl+C/X/V) — the grid canvas doesn't always hold
  // real focus (iPad), so drive the same handlers the context menu uses.
  const clipboardShortcutsRef = useRef<{ copy: () => void; cut: () => void; paste: () => void }>({
    copy: () => {}, cut: () => {}, paste: () => {},
  });
  clipboardShortcutsRef.current = { copy: handleCopy, cut: handleCut, paste: handlePasteFromMenu };

  useEffect(() => {
    const doc = currentDocument;
    const trackOwner = (e: Event) => {
      if (e.target === doc.body && e.type === 'focusin') return;
      ownsClipboard.current = !!wrapperRef.current?.contains(e.target as Node);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsClipboard.current) return;
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'c' && key !== 'x' && key !== 'v') return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      e.stopPropagation();
      const h = clipboardShortcutsRef.current;
      if (key === 'c') void h.copy();
      else if (key === 'x') h.cut();
      else void h.paste();
    };
    doc.addEventListener('pointerdown', trackOwner, true);
    doc.addEventListener('focusin', trackOwner, true);
    doc.addEventListener('keydown', onKeyDown, true);
    return () => {
      doc.removeEventListener('pointerdown', trackOwner, true);
      doc.removeEventListener('focusin', trackOwner, true);
      doc.removeEventListener('keydown', onKeyDown, true);
    };
  }, [currentDocument]);

  const onCellContextMenu = useCallback((cell: Item, e: any) => {
    e.preventDefault();
    const [col, row] = cell;
    if (row < 0 || row >= rowsRef.current.length) return;
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setContextMenu({ x, y, row, col });
  }, []);

  /** Header right-click → the caller's settings menu (when supplied). */
  const onHeaderContextMenu = useCallback((col: number, e: any) => {
    if (!headerMenuItems) return;
    e.preventDefault?.();
    const x = (e.bounds?.x ?? 0) + (e.localEventX ?? 0);
    const y = (e.bounds?.y ?? 0) + (e.localEventY ?? 0);
    setContextMenu({ x, y, row: -1, col, header: true });
  }, [headerMenuItems]);

  const hasSelection = gridSelection.current?.range !== undefined || gridSelection.rows.length > 0 || gridSelection.columns.length > 0;
  const onGridSelectionChange = useCallback((sel: GridSelection) => {
    gridSelectionRef.current = sel;
    setGridSelection(sel);
    cacheSelection(sel);
    emitViewChange();
  }, [cacheSelection, emitViewChange]);
  const clearSelectionFromOutside = useCallback(() => {
    const sel = gridSelectionRef.current;
    if (!sel.current && sel.rows.length === 0 && sel.columns.length === 0) return;
    hideTooltip();
    clearGlyphTooltip();
    setContextMenu(null);
    setActionChooser(null);
    onGridSelectionChange(EMPTY_SELECTION);
  }, [clearGlyphTooltip, hideTooltip, onGridSelectionChange]);
  const isSelectionOwnedTarget = useCallback((target: Element) => (
    !!selectionKeepSelector && !!target.closest(selectionKeepSelector)
  ), [selectionKeepSelector]);
  useGlideOutsideDeselect({
    rootRef: wrapperRef,
    document: currentDocument,
    isOwnedTarget: isSelectionOwnedTarget,
    overlayOpen: cellEditing || !!contextMenu || !!actionChooser,
    onClear: clearSelectionFromOutside,
  });

  /** Keyboard context-menu anchor: viewport coords from Glide's cell bounds. */
  const openCellContextMenuAt = useCallback((cell: Item) => {
    const [col, row] = cell;
    const bounds = gridRef.current?.getBounds(col, row);
    const fallback = gridSizeRef.current?.getBoundingClientRect();
    const x = bounds ? bounds.x + Math.min(18, bounds.width / 2) : (fallback?.left ?? 0) + 12;
    const y = bounds ? bounds.y + Math.min(Math.max(2, bounds.height - 2), 18) : (fallback?.top ?? 0) + 12;
    setContextMenu({ x, y, row, col });
  }, [gridSizeRef]);

  const openHeaderContextMenuAt = useCallback((col: number): boolean => {
    if (!headerMenuItems) return false;
    const bounds = gridRef.current?.getBounds(col, -1);
    const fallback = gridSizeRef.current?.getBoundingClientRect();
    const x = bounds ? bounds.x + Math.min(24, bounds.width / 2) : (fallback?.left ?? 0) + 12;
    const y = bounds ? bounds.y + bounds.height - 2 : (fallback?.top ?? 0) + headerH - 2;
    setContextMenu({ x, y, row: -1, col, header: true });
    return true;
  }, [headerMenuItems, headerH, gridSizeRef]);

  const selectionRowIndex = useCallback((): number | null => {
    const sel = gridSelectionRef.current;
    const cell = sel.current?.cell;
    if (cell) return cell[1];
    if (sel.rows.length > 0) {
      for (let i = 0; i < rowsRef.current.length; i++) {
        if (sel.rows.hasIndex(i)) return i;
      }
    }
    return null;
  }, []);

  const closeActionChooser = useCallback((restoreFocus: boolean) => {
    setActionChooser(null);
    if (restoreFocus) gridRef.current?.focus();
  }, []);

  const tooltipContent = tooltip && !cellEditing && !contextMenu && rows[tooltip.row] && COLUMNS[tooltip.col]
    ? tooltip.source === 'icon'
      ? iconTooltip?.(rows[tooltip.row], tooltip.row, COLUMNS[tooltip.col].key)
      : rowTooltip?.(rows[tooltip.row], tooltip.row, COLUMNS[tooltip.col].key)
    : null;

  return (
    <div
      ref={wrapperRef}
      className={`inline-glide-table${heightMode === 'fill' ? ' inline-glide-table--scroll flex-1 min-h-0 flex flex-col' : ''}${scrollX ? ' inline-glide-table--x-scroll' : ''}`}
      {...(dataAttr ? { [dataAttr]: '' } : {})}
      {...(dataCategory ? { 'data-category': dataCategory } : {})}
      data-column-widths={JSON.stringify(COLUMNS.map(c => c.width))}
      data-presence-grid={presenceScope}
      onKeyDownCapture={(e) => {
        // Never hijack typing / picker menus / contenteditable surfaces.
        const eventTarget = e.target as Element | null;
        if (eventTarget?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="menu"], [role="listbox"]')) return;
        const selection = gridSelectionRef.current.current;

        // Keyboard context menu: Shift+F10 / ContextMenu key opens the SAME
        // row/header menu as right-click, anchored to the selected cell.
        if (((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu' || e.key === 'Apps') &&
            !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          const sel = gridSelectionRef.current;
          if (sel.columns.length > 0 && headerMenuItems) {
            openHeaderContextMenuAt(sel.columns.first() ?? 0);
            return;
          }
          const cell = sel.current?.cell;
          if (cell) {
            openCellContextMenuAt(cell);
            return;
          }
          if (sel.rows.length > 0) {
            const row = selectionRowIndex();
            if (row != null) openCellContextMenuAt([0, row]);
            return;
          }
          if (sel.columns.length > 0) openHeaderContextMenuAt(sel.columns.first() ?? 0);
          return;
        }

        // Alt/Option+Shift+Enter = duplicate the focused row (never on repeat /
        // read-only; host decides whether the row kind is duplicable).
        if (e.key === 'Enter' && !isImeConfirm(e) && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat || readOnlyRef.current) return;
          const row = selectionRowIndex();
          if (row != null) onDuplicateRow?.(row);
          return;
        }

        // Alt/Option+Delete (Backspace on Mac "Delete" keys) = delete the
        // focused row through the host's confirmation flow; never on repeat.
        if ((e.key === 'Delete' || e.key === 'Backspace') && e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat || readOnlyRef.current) return;
          const row = selectionRowIndex();
          if (row != null) onDeleteRow?.(row);
          return;
        }

        if ((e.key === 'Delete' || e.key === 'Backspace') &&
            !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && selection) {
          const range = getEffectiveRange();
          if (!range) return;
          const multi = selection.rangeStack.length > 0 || range.width * range.height > 1;
          if (multi) {
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat || readOnlyRef.current) return;
            handleClear();
            return;
          }
          if (e.repeat || resetSingleCell(selection.range)) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        // Alt+Enter (Option+Enter) on an action-field cell opens its in-cell
        // action (details) without stealing plain Enter/double-click/type-to-
        // edit from the text editor. A cell with MULTIPLE painted actions opens
        // a small keyboard chooser instead of silently firing the first.
        if (e.key === 'Enter' && !isImeConfirm(e) && e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          const sel = gridSelectionRef.current?.current?.cell;
          if (sel) {
            const content = getCell(sel);
            if (isKitActionFieldCell(content) && content.data.action) {
              e.preventDefault();
              e.stopPropagation();
              content.data.action.onActivate?.();
              requestAnimationFrame(() => gridRef.current?.updateCells([{ cell: sel }]));
              return;
            }
            if (isMultiActionFieldCell(content) && content.data.actions?.length) {
              e.preventDefault();
              e.stopPropagation();
              const actions = content.data.actions;
              if (actions.length === 1) {
                pressControlCell(sel, actions[0].label);
                actions[0].onActivate?.();
                requestAnimationFrame(() => gridRef.current?.updateCells([{ cell: sel }]));
              } else {
                const bounds = gridRef.current?.getBounds(sel[0], sel[1]);
                const fallback = gridSizeRef.current?.getBoundingClientRect();
                const anchor = bounds
                  ? { left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }
                  : { left: fallback?.left ?? 0, top: fallback?.top ?? 0, width: 1, height: 1 };
                setContextMenu(null);
                setActionChooser({ cell: sel, actions, anchor });
              }
              return;
            }
          }
        }
        // Shift+Enter = quick-add (roadmap 337). Captured BEFORE Glide's
        // activate-cell handler so plain Enter keeps committing/activating and
        // the modified chord never opens an editor first.
        if (e.key === 'Enter' && !isImeConfirm(e) && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
          const add = onAddRowRef.current;
          if (!add || readOnlyRef.current) return;
          e.preventDefault();
          e.stopPropagation();
          const row = gridSelectionRef.current?.current?.cell?.[1] ?? -1;
          const key = add(row >= 0 && row < rowsRef.current.length ? row : null);
          if (typeof key === 'string' && key) pendingAddKeyRef.current = key;
          return;
        }
        // Host key shortcuts on the CURRENT cell (band disclosure arrows).
        const shortcut = onCellKeyDownRef.current;
        const cell = gridSelectionRef.current?.current?.cell;
        if (!shortcut || !cell || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const colKey = COLUMNS[cell[0]]?.key;
        if (colKey && shortcut(cell[1], colKey, e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onPointerLeave={() => {
        // Moving onto a floating chrome (block editor / palette) that sits over
        // the grid must dismiss the tooltip — Glide's canvas never sees that
        // pointerleave, so clear here.
        hideTooltip();
        clearGlyphTooltip();
        const prev = hoveredCellRef.current;
        if (prev != null) {
          hoveredCellRef.current = null;
          const damage: { cell: Item }[] = [];
          if (effectiveHoverMode !== 'row') damage.push({ cell: [prev.col, prev.row] });
          else for (let c = 0; c < COLUMNS.length; c++) damage.push({ cell: [c, prev.row] });
          gridRef.current?.updateCells(damage);
          onRowHoverRef.current?.(null);
        }
      }}
    >
      {resolvedViewKey && derivedColumnSpecs.length > 0 && (() => {
        const viewMenu = (
          <GlideViewMenu
            model={columnView}
            compact
            align="right"
          />
        );
        if (viewMenuPortalTarget !== undefined) {
          return viewMenuPortalTarget ? createPortal(viewMenu, viewMenuPortalTarget) : null;
        }
        return (
          <div className="flex shrink-0 items-center justify-end px-2 pt-1" data-glide-view-bar>
            {viewMenu}
          </div>
        );
      })()}
      <div ref={gridSizeRef} className={`relative ${heightMode === 'fill' ? 'flex-1 min-h-0' : ''}`} style={{ touchAction: 'none' }}>
        {/* Auto-fit columns to the card is THIS module's job (COLUMNS above).
            Glide's defaults (min 50 / max 500 per column) would re-clamp our
            scaled widths — a dominant Name column over 500px gets capped and
            the columns no longer sum to the card width, painting a blank
            "extra column" on the right. Pass through our own bounds so the fit
            is authoritative and the table always fills exactly. Mount the
            DataEditor only once a width is measured so it never first paints
            at content width (wrong sizing + phantom scrollbars). */}
        {rows.length === 0 && emptyLabel ? (
          // Keep the measured container mounted for the empty state: rows can
          // arrive later (bridge/peer/collaborator), and an unmounted ref would
          // never attach the width observer (the grid stuck at zero width).
          <div className="px-2.5 py-6 text-center text-xs text-[color:var(--ui-text-faint)]">{emptyLabel}</div>
        ) : gridWidth && gridWidth > 0 ? (
          <DataEditor
            ref={gridRef}
            width={gridWidth}
            height={gridHeight}
            columns={glideColumns}
            rows={rows.length}
            getCellContent={getCell}
            drawCell={drawCell}
            onCellsEdited={onCellsEdited}
            onPaste={handlePaste}
            provideEditor={provideEditor}
            onFinishedEditing={onFinishedEditingTracked}
            onCellActivated={onCellActivated}
            customRenderers={[...controlCellRenderers, infoGlyphRenderer, colorSwatchRenderer, disclosureGlyphRenderer, multiActionFieldRenderer]}
            getCellsForSelection={true}
            getStickyRowAncestors={stickyRowAncestors}
            getStickyRowPush={stickyRowPush}
            gridSelection={gridSelection}
            onGridSelectionChange={onGridSelectionChange}
            theme={gridTheme}
            rowHeight={rowH}
            headerHeight={headerH}
            drawHeader={drawHeader}
            onCellClicked={onCellClicked}
            onItemHovered={onItemHovered}
            onCellContextMenu={onCellContextMenu}
            onHeaderContextMenu={onHeaderContextMenu}
            onColumnResize={onColumnWidthsChange ? handleColumnResize : undefined}
            onVisibleRegionChanged={(range) => {
              visibleRegionRef.current = { x: range.x, y: range.y };
              presenceScroll.notify();
            }}
            editOnType
            smoothScrollX={smoothScroll}
            smoothScrollY={smoothScroll}
            rangeSelect="rect"
            cellActivationBehavior="double-click"
            rowSelectionMode="single"
            fillHandle
            portalElementRef={gridPortalRef}
            readonly={!!readOnly}
            minColumnWidth={1}
            maxColumnWidth={10000}
            freezeColumns={resolvedViewKey ? columnView.resolved.pinnedCount : 0}
            highlightRegions={highlightRegions}
            {...({ experimental: { eventTarget: currentDocument, paddingRight: rightGutter } } as any)}
          />
        ) : (
          <div style={{ height: gridHeight }} />
        )}
        <GlidePeerSelectionTags gridRef={gridRef} selections={peerSelectionRanges} activities={peerSelectionActivities} headerHeight={headerH} />
      </div>

      <ContextMenu open={!!contextMenu} x={contextMenu?.x ?? 0} y={contextMenu?.y ?? 0} onClose={() => setContextMenu(null)}>
        {contextMenu && contextMenu.header && headerMenuItems ? (
          headerMenuItems(() => setContextMenu(null))
        ) : contextMenu ? (
          <>
            {rowMenuItems && contextMenu.row >= 0 && (
              <>
                {rowMenuItems(contextMenu.row, () => setContextMenu(null))}
                <ContextMenuDivider />
              </>
            )}
            <ContextMenuItem onClick={() => void handleCopy()} icon={<Copy className="w-3.5 h-3.5" />} disabled={!hasSelection}>
              Copy
            </ContextMenuItem>
            <ContextMenuItem onClick={() => void handlePasteFromMenu()} icon={<ClipboardPaste className="w-3.5 h-3.5" />} disabled={readOnly}>
              Paste
            </ContextMenuItem>
            <ContextMenuItem onClick={handleClear} icon={<Trash2 className="w-3.5 h-3.5 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection || readOnly}>
              Clear
            </ContextMenuItem>
            <ContextMenuDivider />
            <ContextMenuItem onClick={handleCut} icon={<Scissors className="w-3.5 h-3.5 text-[color:var(--ui-text-faint)]" />} disabled={!hasSelection || readOnly}>
              Cut
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenu>

      {actionChooser && (
        <CellActionChooser
          anchor={actionChooser.anchor}
          actions={actionChooser.actions.map((action, index) => ({
            id: `${index}:${action.label}`,
            label: action.label,
            onSelect: () => {
              const cell = actionChooser.cell;
              setActionChooser(null);
              pressControlCell(cell, action.label);
              action.onActivate?.();
              requestAnimationFrame(() => gridRef.current?.updateCells([{ cell }]));
            },
          }))}
          onClose={closeActionChooser}
        />
      )}

      {tooltipContent && tooltipAnchor && (
        <FloatingTooltip open anchor={tooltipAnchor}>
          {tooltip && tooltip.source === 'icon' ? (
            <div className="max-w-xs break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1 text-xs text-[var(--ui-tooltip-text)] shadow">
              {tooltipContent}
            </div>
          ) : tooltipContent}
        </FloatingTooltip>
      )}
    </div>
  );
};

export default InlineGlideTable;
