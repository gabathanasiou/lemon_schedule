/**
 * Cross-view continuity for the shared `InlineGlideTable` (roadmap 349).
 *
 * The Budget sheet and its Cost Report mode render different row sets (Cost
 * adds Unallocated rows; Budget adds markup rows) and different columns. To
 * switch views without losing your place, we anchor both the viewport and the
 * selection to stable row keys:
 *
 * - `scroll` is the TOP VISIBLE row + the pixel offset into that row.
 * - `selection` is the current cell's row key + column key.
 *
 * On restore each anchor resolves independently: exact row key → its nearest
 * parent (a line → its account, an account → its category) → the same visible
 * index clamped. The scroll is then rebuilt in target pixels, so the row the
 * user was looking at stays at the same height in the window.
 */

export interface GlideViewRow {
  /** The shared grid always supplies one; optional keeps this helper
   *  structurally compatible with `Record<string, string>` rows. */
  key?: string;
  /** Budget/cost row kind when the grid provides one. */
  kind?: string;
  catId?: string;
  accId?: string;
}

export interface GlideViewColumn {
  key: string;
}

export interface GlideScrollAnchor {
  rowKey: string;
  /** Visible row index at the top edge (after collapse/filter). */
  rowIndex: number;
  /** Parent row key for the fallback (line → `acc:<id>`, account → `cat:<id>`). */
  parentKey?: string;
  /** Pixels scrolled past the top row (0 … rowHeight − 1). */
  offset: number;
  /** `top`: anchor is the raw top body row (including a pinned row); restore
   *  keeps its index/offset. `below`: anchor is the first row visible below
   *  the sticky band; restore subtracts the target band height. Omitted is
   *  treated as `below`. */
  pinMode?: 'top' | 'below';
}

export interface GlideSelectionAnchor {
  rowKey: string;
  rowIndex: number;
  parentKey?: string;
  colKey: string;
}

export interface GlideViewState {
  scroll: GlideScrollAnchor;
  selection: GlideSelectionAnchor | null;
}

export interface GlideViewRestore extends GlideViewState {
  /** A new token per view switch; the grid consumes each token once. */
  token: number;
}

export interface GlideRestoreTarget {
  rowIndex: number;
  colIndex: number;
  scrollTop: number;
}

/** The nearest row above a line/account, used when the exact row is missing. */
export function parentKeyForRow(row: GlideViewRow): string | undefined {
  if (row.kind === 'category' || row.kind === 'markup') return undefined;
  if (row.kind === 'account') return row.catId ? `cat:${row.catId}` : undefined;
  if (row.kind === 'line' || row.kind === 'unallocated') {
    if (row.accId) return `acc:${row.accId}`;
    return row.catId ? `cat:${row.catId}` : undefined;
  }
  // Key-prefix fallback for grids that do not carry a row kind.
  if (row.key.startsWith('acc:')) return row.catId ? `cat:${row.catId}` : undefined;
  if (row.key.startsWith('line:') || row.key.startsWith('unalloc:')) {
    if (row.accId) return `acc:${row.accId}`;
    return row.catId ? `cat:${row.catId}` : undefined;
  }
  return undefined;
}

function pinnedRowIndexes(
  rows: readonly GlideViewRow[],
  topRow: number,
  stickyRowAncestors?: (topRow: number, totalRows: number) => readonly number[],
): Set<number> {
  const pinned = stickyRowAncestors?.(topRow, rows.length) ?? [];
  return new Set(pinned.filter(index => Number.isInteger(index) && index >= 0 && index < rows.length));
}

/** Emit the scroll anchor for the top body row, or the first row visible below
 *  the sticky band when the raw top row is covered by pinned ancestors. The
 *  `pinMode` tells restore which interpretation to invert. */
export function resolveGlideScrollAnchor(
  rows: readonly GlideViewRow[],
  scrollTop: number,
  rowHeight: number,
  stickyRowAncestors?: (topRow: number, totalRows: number) => readonly number[],
): GlideScrollAnchor | null {
  if (rows.length === 0) return null;
  const safeTop = Math.max(0, scrollTop);
  const rh = Math.max(1, rowHeight);
  const rawTop = Math.max(0, Math.min(rows.length - 1, Math.floor(safeTop / rh)));
  const rawOffset = Math.max(0, Math.min(rh - 1, safeTop - rawTop * rh));
  const pinned = pinnedRowIndexes(rows, rawTop, stickyRowAncestors);
  if (pinned.size === 0 || pinned.has(rawTop)) {
    const top = rows[rawTop];
    return {
      rowKey: top.key ?? String(rawTop),
      rowIndex: rawTop,
      parentKey: parentKeyForRow(top),
      offset: rawOffset,
      pinMode: 'top',
    };
  }
  const effectiveScroll = safeTop + pinned.size * rh;
  const topIndex = Math.max(0, Math.min(rows.length - 1, Math.floor(effectiveScroll / rh)));
  const offset = Math.max(0, Math.min(rh - 1, effectiveScroll - topIndex * rh));
  const top = rows[topIndex];
  return {
    rowKey: top.key ?? String(topIndex),
    rowIndex: topIndex,
    parentKey: parentKeyForRow(top),
    offset,
    pinMode: 'below',
  };
}

function resolveRowIndex(
  rows: GlideViewRow[],
  anchor: Pick<GlideScrollAnchor, 'rowKey' | 'rowIndex' | 'parentKey'>,
): number {
  if (rows.length === 0) return -1;
  const exact = rows.findIndex(row => row.key === anchor.rowKey);
  if (exact >= 0) return exact;
  if (anchor.parentKey) {
    const parent = rows.findIndex(row => row.key === anchor.parentKey);
    if (parent >= 0) return parent;
  }
  return Math.max(0, Math.min(rows.length - 1, anchor.rowIndex));
}

/** Resolve one anchor to a row/column/scroll position in the target grid. */
export function resolveGlideViewRestore(
  view: GlideViewRestore,
  rows: GlideViewRow[],
  columns: GlideViewColumn[],
  rowHeight: number,
  stickyRowAncestors?: (topRow: number, totalRows: number) => readonly number[],
): GlideRestoreTarget | null {
  if (rows.length === 0 || columns.length === 0) return null;

  const scrollIndex = resolveRowIndex(rows, view.scroll);
  const selectionIndex = view.selection
    ? resolveRowIndex(rows, view.selection)
    : scrollIndex;

  const preferred = view.selection?.colKey || 'item';
  let colIndex = columns.findIndex(column => column.key === preferred);
  if (colIndex < 0) colIndex = columns.findIndex(column => column.key === 'item');
  if (colIndex < 0) colIndex = Math.max(0, columns.findIndex(column => column.key !== 'disclosure'));

  const offset = Math.max(0, Math.min(Math.max(0, rowHeight - 1), view.scroll.offset));
  // A raw-top anchor (including a pinned category/account row, or a view with
  // no sticky band) restores at its own index/offset. A below-band anchor
  // solves for the target's raw top row whose pinned stack sits `n` rows above
  // the anchor (uniform row height), so the same visible row stays below the
  // band and a non-sticky target (Cost) keeps it at the top.
  let pinnedHeight = 0;
  if (view.scroll.pinMode !== 'top' && stickyRowAncestors) {
    let resolved = false;
    for (let n = 0; n <= scrollIndex; n++) {
      const rawTop = scrollIndex - n;
      if (pinnedRowIndexes(rows, rawTop, stickyRowAncestors).size === n) {
        pinnedHeight = n * rowHeight;
        resolved = true;
        break;
      }
    }
    if (!resolved) {
      const pinned = pinnedRowIndexes(rows, scrollIndex, stickyRowAncestors);
      pinnedHeight = (pinned.has(scrollIndex) ? 0 : pinned.size) * rowHeight;
    }
  }
  return {
    rowIndex: selectionIndex,
    colIndex,
    scrollTop: Math.max(0, scrollIndex * rowHeight + offset - pinnedHeight),
  };
}
