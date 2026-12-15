import { CompactSelection, type GridSelection } from '@glideapps/glide-data-grid';
import type { PresenceGridSelection } from './supabase/presence';

/**
 * Grid-selection geometry shared by every Glide surface (roadmap 234, exact
 * across layouts roadmap 401) — the ONE place the local `GridSelection` →
 * rectangle conversion, the wire encode/decode for peer selections, the
 * layout reconciliation for local selections and the colour helper live. Pure:
 * the Vitest home is `src/lib/__tests__/glideSelection.test.ts`.
 *
 * Ranges are always in GRID/data coordinates (what `getCellContent` and
 * `onGridSelectionChange` use) — renderers must not add the row-marker offset
 * themselves; Glide shifts `highlightRegions` internally.
 *
 * Resolution rules (roadmap 401, docs/BUDGET-GLIDE-DECISIONS.md §Multiplayer):
 * - Known targets resolve by STABLE row + column KEY, within the caller's
 *   scope (the hook filters by `scope`, which includes version/category where
 *   that is part of the logical grid).
 * - A non-empty key that is absent locally NEVER falls back to the sender's
 *   index (no neighbour substitution). A missing row might be hidden by a
 *   collapsed ancestor (`collapsedRowAnchor` → quiet activity marker on that
 *   heading) or filtered/deleted (no target). A column absent from the visible
 *   list but present in `knownColKeys` is hidden (quiet header hint, no ring);
 *   an unknown column gets nothing.
 * - Ranges resolve both corners by key. The receiver's visible span must not
 *   cover MORE cells than the sender selected (that would include local rows/
 *   columns the peer did not select — suppress). A shorter span is the exact
 *   visible intersection (hidden/collapsed middle cells omitted) and is safe.
 * - Legacy positional fallback is restricted to genuinely unkeyed wire data
 *   AND a genuinely unkeyed (positional) local key list; old wire records
 *   without keys therefore never land on a keyed local grid. The wire format
 *   itself is unchanged (`PresenceGridRef` already requires non-empty keys at
 *   parse; empty-key frames are dropped there).
 */

export interface GridRange {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `CompactSelection` → the selected indices (bounded by `count`). */
function compactIndices(selection: { [Symbol.iterator](): Iterator<number> }, count: number): number[] {
  const out: number[] = [];
  for (const i of selection) {
    if (i >= 0 && i < count) out.push(i);
  }
  return out;
}

/**
 * The effective rectangle of a selection: the active range when there is one,
 * else the bounding box of the selected rows (all columns) or columns (all
 * rows). This is what copy/cut/clear and the peer-selection broadcast both
 * operate on — one conversion, never per-surface copies.
 */
export function effectiveGridRange(
  selection: GridSelection | null | undefined,
  rowCount: number,
  colCount: number,
): GridRange | null {
  if (!selection) return null;
  const current = selection.current?.range;
  if (current && current.width > 0 && current.height > 0) {
    return { x: current.x, y: current.y, width: current.width, height: current.height };
  }
  if (selection.rows.length > 0) {
    const rows = compactIndices(selection.rows, rowCount);
    if (rows.length === 0) return null;
    const first = rows[0];
    const last = rows[rows.length - 1];
    return { x: 0, y: first, width: colCount, height: last - first + 1 };
  }
  if (selection.columns.length > 0) {
    const cols = compactIndices(selection.columns, colCount);
    if (cols.length === 0) return null;
    const first = cols[0];
    const last = cols[cols.length - 1];
    return { x: first, y: 0, width: last - first + 1, height: rowCount };
  }
  return null;
}

/** Strict key lookup: returns the local index or `null` — NEVER a fallback. */
export function resolveKeyIndex(keys: readonly string[], key: string): number | null {
  if (keys.length === 0 || !key) return null;
  const i = keys.indexOf(key);
  return i >= 0 ? i : null;
}

/**
 * Resolve a followed peer's scroll sample (`rowKey|colKey`) against THIS
 * client's visible keys. Rows stay strict: a hidden/filtered row has no
 * target (never scroll to a neighbouring record). Columns: when the leader's
 * column is hidden by a personal layout (402), the ROW must still come into
 * view — clamp to the first visible data column (skipping synthetic `actions`/
 * `info` lanes) instead of skipping the whole scroll. The follower's personal
 * layout is never mutated (follow never reveals hidden columns).
 */
export function resolveFollowScrollTarget(
  rowKeys: readonly string[],
  colKeys: readonly string[],
  sampleKey: string,
): { rowIndex: number; colIndex: number } | null {
  if (rowKeys.length === 0 || colKeys.length === 0) return null;
  const sep = sampleKey.indexOf('|');
  const rowKey = sep >= 0 ? sampleKey.slice(0, sep) : sampleKey;
  const colKey = sep >= 0 ? sampleKey.slice(sep + 1) : '';
  const rowIndex = resolveKeyIndex(rowKeys, rowKey);
  if (rowIndex == null) return null;
  const exactCol = resolveKeyIndex(colKeys, colKey);
  if (exactCol != null) return { rowIndex, colIndex: exactCol };
  const firstData = colKeys.findIndex(key => key !== 'actions' && key !== 'info');
  return { rowIndex, colIndex: firstData >= 0 ? firstData : 0 };
}

/** A genuinely unkeyed grid uses index strings ("0", "1", …) or blanks. */
function isPositionalKeys(keys: readonly string[]): boolean {
  if (keys.length === 0) return false;
  return keys.every((k, i) => k === String(i) || k === '');
}

/**
 * Resolve a wire key to a local index, STRICTLY:
 * - a non-empty key resolves only when present (missing → `null`);
 * - empty/legacy wire keys use the sender's index ONLY when BOTH sides are
 *   genuinely unkeyed (local keys are positional) — a keyed local grid never
 *   guesses a neighbour for an old/malformed frame.
 */
export function indexOfKey(keys: readonly string[], key: string, fallbackIndex: number): number | null {
  if (keys.length === 0) return null;
  if (key) return resolveKeyIndex(keys, key);
  if (!isPositionalKeys(keys)) return null;
  const fallback = Number.isFinite(fallbackIndex) ? Math.trunc(fallbackIndex) : 0;
  return Math.min(Math.max(fallback, 0), keys.length - 1);
}

/**
 * Our rectangle → the wire selection: keys for both corners (the robust half)
 * plus our indices (diagnostic / legacy positional fallback only). Ranges are
 * clamped to real cells — the spare/add rows of a grid are never broadcast.
 */
export function selectionRangeToWire(
  scope: string,
  range: GridRange,
  rowKeys: string[],
  colKeys: string[],
  editing = false,
): PresenceGridSelection | null {
  const maxY = rowKeys.length - 1;
  const maxX = colKeys.length - 1;
  if (maxY < 0 || maxX < 0) return null;
  const clamp = (v: number, max: number) => Math.min(Math.max(Math.trunc(v), 0), max);
  const x1 = clamp(range.x, maxX);
  const y1 = clamp(range.y, maxY);
  const x2 = clamp(range.x + range.width - 1, maxX);
  const y2 = clamp(range.y + range.height - 1, maxY);
  if (range.width <= 0 || range.height <= 0 || range.x > maxX || range.y > maxY) return null;
  return {
    scope,
    anchor: { rowKey: rowKeys[y1], colKey: colKeys[x1], rowIndex: y1, colIndex: x1 },
    extent: { rowKey: rowKeys[y2], colKey: colKeys[x2], rowIndex: y2, colIndex: x2 },
    ...(editing ? { editing: true } : {}),
  };
}

/** The local layout facts a peer selection is resolved against. */
export interface GlideSelectionLayout {
  /** Visible row keys in local grid order. */
  rowKeys: readonly string[];
  /** Visible column keys in local grid order. */
  colKeys: readonly string[];
  /** Every logical column key this grid knows, visible or hidden. Defaults
   *  to `colKeys` (no hidden-column awareness). */
  knownColKeys?: readonly string[] | null;
  /** A row key hidden by a collapsed heading → that heading's visible key.
   *  Return `null` for a filtered/deleted/unknown row (no activity marker). */
  collapsedRowAnchor?: ((rowKey: string) => string | null) | null;
}

/** Quiet peer activity when the exact target is not a visible cell. */
export type GlideSelectionActivity =
  | { kind: 'collapsed-row'; row: number; rowKey: string }
  | { kind: 'hidden-column'; colKeys: string[] };

export interface ResolvedGlideSelection {
  /** Visible cell rectangle, or null when hidden/missing/ambiguous. */
  range: GridRange | null;
  /** Quiet hint for a hidden column / collapsed ancestor; never a ring on a
   *  neighbouring cell. */
  activity: GlideSelectionActivity | null;
  /** The resolved range covers every visible row (column-selection activity
   *  gets a quiet header mark in the renderer). */
  fullColumn: boolean;
}

interface CornerResolution {
  colIndex: number | null;
  colHidden: boolean;
  rowIndex: number | null;
  rowCollapsedAnchor: number | null;
  rowCollapsedKey: string | null;
}

function resolveCorner(
  ref: { rowKey: string; colKey: string; rowIndex: number; colIndex: number },
  layout: GlideSelectionLayout,
): CornerResolution {
  const colStrict = resolveKeyIndex(layout.colKeys, ref.colKey);
  let colIndex = colStrict;
  let colHidden = false;
  if (colIndex == null) {
    if (ref.colKey && (layout.knownColKeys ?? []).includes(ref.colKey)) {
      colHidden = true;
    } else if (!ref.colKey) {
      colIndex = indexOfKey(layout.colKeys, '', ref.colIndex);
    }
  }

  let rowIndex = resolveKeyIndex(layout.rowKeys, ref.rowKey);
  let rowCollapsedAnchor: number | null = null;
  let rowCollapsedKey: string | null = null;
  if (rowIndex == null) {
    if (ref.rowKey) {
      const anchorKey = layout.collapsedRowAnchor?.(ref.rowKey) ?? null;
      if (anchorKey) {
        const ai = resolveKeyIndex(layout.rowKeys, anchorKey);
        if (ai != null) {
          rowCollapsedAnchor = ai;
          rowCollapsedKey = anchorKey;
        }
      }
    } else {
      rowIndex = indexOfKey(layout.rowKeys, '', ref.rowIndex);
    }
  }
  return { colIndex, colHidden, rowIndex, rowCollapsedAnchor, rowCollapsedKey };
}

/**
 * Resolve a peer's wire selection against THIS client's layout. The result
 * is either an exact visible range, or a quiet activity hint, or nothing.
 */
export function resolveGlideSelection(
  selection: PresenceGridSelection,
  layout: GlideSelectionLayout,
): ResolvedGlideSelection {
  const none: ResolvedGlideSelection = { range: null, activity: null, fullColumn: false };
  const { rowKeys, colKeys } = layout;
  if (rowKeys.length === 0 || colKeys.length === 0) return none;

  const a = resolveCorner(selection.anchor, layout);
  const e = resolveCorner(selection.extent, layout);

  const rowsResolvable = (a.rowIndex != null || a.rowCollapsedAnchor != null)
    && (e.rowIndex != null || e.rowCollapsedAnchor != null);
  const colsResolvable = a.colIndex != null && e.colIndex != null;

  const hiddenCols: string[] = [];
  if (a.colHidden && selection.anchor.colKey && !hiddenCols.includes(selection.anchor.colKey)) hiddenCols.push(selection.anchor.colKey);
  if (e.colHidden && selection.extent.colKey && !hiddenCols.includes(selection.extent.colKey)) hiddenCols.push(selection.extent.colKey);
  if (hiddenCols.length > 0 && rowsResolvable) {
    return { range: null, activity: { kind: 'hidden-column', colKeys: hiddenCols }, fullColumn: false };
  }

  const collapsedAnchor = a.rowCollapsedAnchor ?? e.rowCollapsedAnchor;
  const collapsedKey = a.rowCollapsedKey ?? e.rowCollapsedKey;
  if (collapsedAnchor != null && collapsedKey && colsResolvable) {
    return {
      range: null,
      activity: { kind: 'collapsed-row', row: collapsedAnchor, rowKey: collapsedKey },
      fullColumn: false,
    };
  }

  if (a.colIndex == null || e.colIndex == null || a.rowIndex == null || e.rowIndex == null) {
    return none;
  }

  const x1 = Math.min(a.colIndex, e.colIndex);
  const x2 = Math.max(a.colIndex, e.colIndex);
  const y1 = Math.min(a.rowIndex, e.rowIndex);
  const y2 = Math.max(a.rowIndex, e.rowIndex);
  const localColSpan = x2 - x1 + 1;
  const localRowSpan = y2 - y1 + 1;
  // Sender's selection is contiguous in their visible grid; its span is the
  // number of cells they actually selected on that axis. A larger local span
  // would include local rows/columns the peer never selected → ambiguous.
  const senderColSpan = Math.abs(selection.extent.colIndex - selection.anchor.colIndex) + 1;
  const senderRowSpan = Math.abs(selection.extent.rowIndex - selection.anchor.rowIndex) + 1;
  if (localColSpan > senderColSpan || localRowSpan > senderRowSpan) return none;

  return {
    range: { x: x1, y: y1, width: localColSpan, height: localRowSpan },
    activity: null,
    fullColumn: rowKeys.length > 1 && localRowSpan >= rowKeys.length,
  };
}

/** A peer's wire selection → this client's rectangle (exact keys only; null
 *  when hidden/missing/ambiguous — never clamped to a neighbour). */
export function resolveSelectionRange(
  selection: PresenceGridSelection,
  rowKeys: readonly string[],
  colKeys: readonly string[],
): GridRange | null {
  return resolveGlideSelection(selection, { rowKeys, colKeys }).range;
}

// ---- Local selection reconciliation (layout changes, roadmap 401) ----------

export interface GlideKeyLayout {
  rowKeys: readonly string[];
  colKeys: readonly string[];
  collapsedRowAnchor?: ((rowKey: string) => string | null) | null;
}

export interface GlideSelectionReconcile {
  changed: boolean;
  /** The new selection; `null` = clear the selection (hidden/missing target). */
  selection: GridSelection | null;
}

function buildCompact(indices: number[]): CompactSelection {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  let out = CompactSelection.empty();
  for (const i of sorted) out = out.add(i);
  return out;
}

function sameIndices(compact: CompactSelection, indices: number[]): boolean {
  const cur: number[] = [];
  for (const i of compact) cur.push(i);
  const next = [...new Set(indices)].sort((a, b) => a - b);
  if (cur.length !== next.length) return false;
  return cur.every((v, i) => v === next[i]);
}

function mapSelectedIndices(
  prevKeys: readonly string[],
  selected: number[],
  next: GlideKeyLayout,
  axis: 'row' | 'col',
): number[] | null {
  const nextKeys = axis === 'row' ? next.rowKeys : next.colKeys;
  const out: number[] = [];
  for (const idx of selected) {
    const key = prevKeys[idx];
    if (key == null) return null;
    const direct = resolveKeyIndex(nextKeys, key);
    if (direct != null) { out.push(direct); continue; }
    if (axis === 'row') {
      const anchor = next.collapsedRowAnchor?.(key) ?? null;
      const ai = anchor ? resolveKeyIndex(nextKeys, anchor) : null;
      if (ai != null) { out.push(ai); continue; }
    }
    return null;
  }
  return out;
}

function mappedRange(
  mappedRows: number[],
  mappedCols: number[],
  expectedRows: number,
  expectedCols: number,
): GridRange | null {
  const uniqueRows = new Set(mappedRows);
  const uniqueCols = new Set(mappedCols);
  if (uniqueRows.size !== expectedRows || uniqueCols.size !== expectedCols) return null;
  const ys = [...uniqueRows];
  const xs = [...uniqueCols];
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  // Reordering must not pull unselected rows/columns into the rectangle.
  if (maxY - minY + 1 !== expectedRows || maxX - minX + 1 !== expectedCols) return null;
  return { x: minX, y: minY, width: expectedCols, height: expectedRows };
}

/**
 * Re-anchor a local GridSelection after a layout change (hide/reorder column,
 * collapse/filter/reorder row, project category visibility change) by stable
 * key, so the selection/copy/paste/fill never silently target another record:
 * - selected row/column keys that survive move to their new indices;
 * - a hidden/missing column, filtered or deleted row CLEARS the selection;
 * - a row hidden by collapsing its ancestor moves focus to that collapsed
 *   heading as a single cell (the roadmap 400 "retain meaningful focus"
 *   behaviour, now restricted to a real collapse — never a neighbour rename);
 * - a reorder that would make the rectangle include an unselected cell
 *   clears instead of expanding.
 *
 * `changed === false` means keep the current selection object untouched.
 */
export function reconcileGlideSelection(
  selection: GridSelection | null | undefined,
  prev: { rowKeys: readonly string[]; colKeys: readonly string[] },
  next: GlideKeyLayout,
): GlideSelectionReconcile {
  if (!selection) return { changed: false, selection: selection ?? null };
  const cur = selection.current;
  const prevRows = prev.rowKeys;
  const prevCols = prev.colKeys;

  const selectedRowIdx = compactIndices(selection.rows, prevRows.length);
  const selectedColIdx = compactIndices(selection.columns, prevCols.length);
  const hasRowSel = selection.rows.length > 0;
  const hasColSel = selection.columns.length > 0;

  // Row/column selections (no active cell).
  const mapRowSel = () => mapSelectedIndices(prevRows, selectedRowIdx, next, 'row');
  const mapColSel = () => mapSelectedIndices(prevCols, selectedColIdx, next, 'col');

  if (!cur) {
    let nextRows = selectedRowIdx;
    let nextCols = selectedColIdx;
    let changed = false;
    if (hasRowSel) {
      const mapped = mapRowSel();
      if (mapped == null) return { changed: true, selection: null };
      if (!sameIndices(selection.rows, mapped)) changed = true;
      nextRows = mapped;
    }
    if (hasColSel) {
      const mapped = mapColSel();
      if (mapped == null) return { changed: true, selection: null };
      if (!sameIndices(selection.columns, mapped)) changed = true;
      nextCols = mapped;
    }
    if (!changed) return { changed: false, selection };
    return {
      changed: true,
      selection: {
        columns: hasColSel ? buildCompact(nextCols) : CompactSelection.empty(),
        rows: hasRowSel ? buildCompact(nextRows) : CompactSelection.empty(),
      },
    };
  }

  const rawRange = cur.range && cur.range.width > 0 && cur.range.height > 0
    ? cur.range
    : { x: cur.cell[0], y: cur.cell[1], width: 1, height: 1 };
  if (rawRange.x < 0 || rawRange.y < 0) return { changed: true, selection: null };
  const rowKeysSel: string[] = [];
  for (let y = rawRange.y; y < rawRange.y + rawRange.height; y++) {
    const key = prevRows[y];
    if (key == null) return { changed: true, selection: null };
    rowKeysSel.push(key);
  }
  const colKeysSel: string[] = [];
  for (let x = rawRange.x; x < rawRange.x + rawRange.width; x++) {
    const key = prevCols[x];
    if (key == null) return { changed: true, selection: null };
    colKeysSel.push(key);
  }

  // Columns: every selected column must remain visible; a hidden/removed
  // column clears (never retarget to the next visible column).
  const mappedCols: number[] = [];
  for (const key of colKeysSel) {
    const i = resolveKeyIndex(next.colKeys, key);
    if (i == null) return { changed: true, selection: null };
    mappedCols.push(i);
  }

  // Rows: a surviving key moves; a collapsed descendant maps to its visible
  // collapsed heading; a filtered/deleted row clears.
  const mappedRows: number[] = [];
  let hadCollapse = false;
  const collapsedAnchors: number[] = [];
  for (const key of rowKeysSel) {
    const i = resolveKeyIndex(next.rowKeys, key);
    if (i != null) { mappedRows.push(i); continue; }
    const anchorKey = next.collapsedRowAnchor?.(key) ?? null;
    const ai = anchorKey ? resolveKeyIndex(next.rowKeys, anchorKey) : null;
    if (ai == null) return { changed: true, selection: null };
    hadCollapse = true;
    mappedRows.push(ai);
    collapsedAnchors.push(ai);
  }

  // Remap any row/column selections that ride along with the active cell.
  let nextRowSel = selectedRowIdx;
  let nextColSel = selectedColIdx;
  let rowSelChanged = false;
  let colSelChanged = false;
  if (hasRowSel) {
    const mapped = mapRowSel();
    if (mapped == null) return { changed: true, selection: null };
    rowSelChanged = !sameIndices(selection.rows, mapped);
    nextRowSel = mapped;
  }
  if (hasColSel) {
    const mapped = mapColSel();
    if (mapped == null) return { changed: true, selection: null };
    colSelChanged = !sameIndices(selection.columns, mapped);
    nextColSel = mapped;
  }

  const relCellCol = Math.min(Math.max(cur.cell[0] - rawRange.x, 0), rawRange.width - 1);
  const relCellRow = Math.min(Math.max(cur.cell[1] - rawRange.y, 0), rawRange.height - 1);
  const currentColKey = colKeysSel[relCellCol];
  const currentRowKey = rowKeysSel[relCellRow];
  const mappedCurrentCol = resolveKeyIndex(next.colKeys, currentColKey);
  if (mappedCurrentCol == null) return { changed: true, selection: null };

  if (hadCollapse) {
    // Retain meaningful focus on the collapsed heading (single cell, the
    // current column) — roadmap 400, never a sibling record.
    let anchorRow = collapsedAnchors[0];
    const currentDirect = resolveKeyIndex(next.rowKeys, currentRowKey);
    if (currentDirect != null) anchorRow = currentDirect;
    else {
      const anchorKey = next.collapsedRowAnchor?.(currentRowKey) ?? null;
      const ai = anchorKey ? resolveKeyIndex(next.rowKeys, anchorKey) : null;
      if (ai != null) anchorRow = ai;
    }
    const same = cur.range != null
      && cur.cell[0] === mappedCurrentCol && cur.cell[1] === anchorRow
      && cur.range.x === mappedCurrentCol && cur.range.y === anchorRow
      && cur.range.width === 1 && cur.range.height === 1
      && (cur.rangeStack?.length ?? 0) === 0
      && !rowSelChanged && !colSelChanged;
    if (same) return { changed: false, selection };
    return {
      changed: true,
      selection: {
        columns: hasColSel ? buildCompact(nextColSel) : CompactSelection.empty(),
        rows: CompactSelection.empty(),
        current: {
          cell: [mappedCurrentCol, anchorRow],
          range: { x: mappedCurrentCol, y: anchorRow, width: 1, height: 1 },
          rangeStack: [],
        },
      },
    };
  }

  const range = mappedRange(mappedRows, mappedCols, rowKeysSel.length, colKeysSel.length);
  if (!range) return { changed: true, selection: null };
  const mappedCurrentRow = mappedRows[relCellRow];
  if (mappedCurrentRow == null) return { changed: true, selection: null };

  const same = cur.range != null
    && cur.cell[0] === mappedCurrentCol && cur.cell[1] === mappedCurrentRow
    && cur.range.x === range.x && cur.range.y === range.y
    && cur.range.width === range.width && cur.range.height === range.height
    && (cur.rangeStack?.length ?? 0) === 0
    && !rowSelChanged && !colSelChanged
    && (hasRowSel ? selection.rows.length > 0 : selection.rows.length === 0)
    && (hasColSel ? selection.columns.length > 0 : selection.columns.length === 0);
  if (same) return { changed: false, selection };

  return {
    changed: true,
    selection: {
      columns: hasColSel ? buildCompact(nextColSel) : CompactSelection.empty(),
      rows: hasRowSel ? buildCompact(nextRowSel) : CompactSelection.empty(),
      current: {
        cell: [mappedCurrentCol, mappedCurrentRow],
        range,
        rangeStack: [],
      },
    },
  };
}

/**
 * Logical-grid identity change (roadmap 416 / R1 #3): when `selectionKey`
 * changes (another day/table/dashboard), the new grid adopts its OWN cached
 * selection (or empty) — never the previous grid's selection. The caller must
 * write the returned selection to its selection ref synchronously so the
 * row/column layout reconciliation effect never remaps the old grid's cell
 * into the new grid's rows (which polluted the new cache).
 */
export interface GlideScopeSelection<T> {
  selectionKey: string;
  selection: T;
}

export function resolveGlideScopeSelection<T>(
  prevKey: string,
  nextKey: string,
  currentSelection: T,
  cache: { get(key: string): T | undefined },
  empty: T,
): { changed: boolean; state: GlideScopeSelection<T> } {
  if (prevKey === nextKey) {
    return { changed: false, state: { selectionKey: nextKey, selection: currentSelection } };
  }
  const next = nextKey ? cache.get(nextKey) ?? empty : empty;
  return { changed: true, state: { selectionKey: nextKey, selection: next } };
}

/** A cached per-window selection WITH the row/column keys it was made under
 *  (roadmap 416 R2): restoring by index alone can land on a different line
 *  after a delete/reorder, so scope adoption reconciles by key first. */
export interface GlideCachedSelection {
  selection: GridSelection;
  rowKeys?: readonly string[];
  colKeys?: readonly string[];
}

function isCachedSelectionEntry(value: GlideCachedSelection | GridSelection): value is GlideCachedSelection {
  return (value as GlideCachedSelection).selection !== undefined;
}

/** Bounds check for a cached selection without key snapshots (legacy entry):
 *  anything pointing outside the current grid clears instead of clamping. */
export function isGlideSelectionInBounds(
  selection: GridSelection | null | undefined,
  rowCount: number,
  colCount: number,
): boolean {
  if (!selection) return true;
  const inRows = (i: number) => Number.isInteger(i) && i >= 0 && i < rowCount;
  const inCols = (i: number) => Number.isInteger(i) && i >= 0 && i < colCount;
  for (const i of selection.rows) if (!inRows(i)) return false;
  for (const i of selection.columns) if (!inCols(i)) return false;
  const cur = selection.current;
  if (cur) {
    const r = cur.range;
    if (!r || r.width <= 0 || r.height <= 0) return false;
    if (!inCols(r.x) || !inRows(r.y) || !inCols(r.x + r.width - 1) || !inRows(r.y + r.height - 1)) return false;
    if (!Array.isArray(cur.cell) || cur.cell.length < 2 || !inCols(cur.cell[0]) || !inRows(cur.cell[1])) return false;
  }
  return true;
}

/** Validate/reconcile a cached selection against the CURRENT layout keys.
 *  - Cached WITH key snapshots: follow surviving row/column keys (reorder
 *    remaps, collapsed descendant maps to its heading, deleted/hidden
 *    clears) via `reconcileGlideSelection` — never target a neighbouring row.
 *  - Legacy/no keys: keep only when every selected index is in bounds.
 *  - No cache: empty selection. */
export function adoptGlideCachedSelection(
  cached: GlideCachedSelection | GridSelection | null | undefined,
  current: { rowKeys: readonly string[]; colKeys: readonly string[] },
  empty: GridSelection,
  collapsedRowAnchor?: ((rowKey: string) => string | null) | null,
): GridSelection {
  if (!cached) return empty;
  const entry: GlideCachedSelection = isCachedSelectionEntry(cached) ? cached : { selection: cached };
  const selection = entry.selection;
  if (!selection) return empty;
  if (entry.rowKeys && entry.colKeys) {
    const result = reconcileGlideSelection(selection, { rowKeys: entry.rowKeys, colKeys: entry.colKeys }, {
      rowKeys: current.rowKeys,
      colKeys: current.colKeys,
      collapsedRowAnchor,
    });
    if (!result.changed) return selection;
    return result.selection ?? empty;
  }
  return isGlideSelectionInBounds(selection, current.rowKeys.length, current.colKeys.length) ? selection : empty;
}

/** Scope change adoption using the keyed cache (see `adoptGlideCachedSelection`). */
export function resolveGlideCachedScopeSelection(
  prevKey: string,
  nextKey: string,
  currentSelection: GridSelection,
  cache: { get(key: string): GlideCachedSelection | undefined },
  empty: GridSelection,
  current: { rowKeys: readonly string[]; colKeys: readonly string[] },
  collapsedRowAnchor?: ((rowKey: string) => string | null) | null,
): { changed: boolean; state: GlideScopeSelection<GridSelection> } {
  if (prevKey === nextKey) {
    return { changed: false, state: { selectionKey: nextKey, selection: currentSelection } };
  }
  const entry = nextKey ? cache.get(nextKey) : undefined;
  const next = adoptGlideCachedSelection(entry, current, empty, collapsedRowAnchor);
  return { changed: true, state: { selectionKey: nextKey, selection: next } };
}

/**
 * Peer-selection publish decision on a layout/scope change (roadmap 416 R2):
 * a same-scope layout change defers one render so the grid can reconcile the
 * selection first; a SCOPE change must publish immediately (the new grid's
 * cached selection was adopted render-phase) — the old layout guard skipped
 * this when the scope changed together with its rows/columns. A disabled grid
 * (`scope` falsy) resets the guard (`next: null`) so re-enabling the same
 * scope with a CHANGED layout publishes right away instead of being swallowed
 * by the stale pre-disable layout signature (R3 follow-up).
 */
export function peerSelectionPublishDecision(
  prev: { scope: string; layoutSig: string } | null,
  scope: string | null | undefined,
  layoutSig: string,
): { publish: boolean; next: { scope: string; layoutSig: string } | null } {
  if (!scope) return { publish: false, next: null };
  const next = { scope, layoutSig };
  if (prev === null) return { publish: true, next };
  if (prev.scope !== scope) return { publish: true, next };
  if (prev.layoutSig !== layoutSig) return { publish: false, next };
  return { publish: true, next };
}

/** `#rgb` / `#rrggbb` → `rgba(…)`; anything else passes through untouched. */
export function withAlpha(color: string, alpha: number): string {
  let hex = color.trim();
  if (!hex.startsWith('#')) return color;
  hex = hex.slice(1);
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  if (hex.length !== 6 || !/^[0-9a-f]{6}$/i.test(hex)) return color;
  const n = parseInt(hex, 16);
  const a = Math.min(Math.max(alpha, 0), 1);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
