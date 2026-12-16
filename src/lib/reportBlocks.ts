import { ReportBlock, ReportCollection, ReportColumn, ReportCustomRow, ReportDesign, ReportTableColumn } from '../types';
import type { RibbonPrintOptions } from './reportData';
import { generateUUID } from './utils';
import { normalizeColWidths } from './ribbonDefaults';
import { insertMergeRow, removeMergeRow, remapMergesForColumns } from './reportTableMerges';
import { fieldScopeFor } from './reportLookup';

// Immutable tree helpers for report design block lists. Contract: findBlock
// returns `parent: null` for root-level blocks (never the root array) — root
// inserts/moves splice the root array; nested ones updateBlock the parent.

let _n = 0;
export function blockId(): string {
  _n += 1;
  return `b${Date.now().toString(36)}${_n}`;
}

/**
 * Splits a design's top-level blocks into pages at each `pageBreak` block.
 * Leading breaks are no-ops; consecutive breaks produce blank pages; a
 * trailing break is dropped. Nested pageBreak blocks are left in place.
 */
export function paginateBlocks(blocks: ReportBlock[]): ReportBlock[][] {
  const pages: ReportBlock[][] = [];
  let current: ReportBlock[] = [];
  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      if (current.length > 0 || pages.length > 0) {
        pages.push(current);
        current = [];
      }
      continue;
    }
    current.push(b);
  }
  if (current.length > 0) pages.push(current);
  return pages.length > 0 ? pages : [current];
}

/**
 * Every ribbon block in a design — top-level AND nested (repeat/columns/
 * callSheetEdit children, header/footer). Print options apply per block id.
 */
export function collectRibbonBlocks(list: ReportBlock[] | undefined, out: ReportBlock[] = []): ReportBlock[] {
  if (!list) return out;
  for (const b of list) {
    if (b.type === 'ribbon') out.push(b);
    if (b.type === 'repeat' || b.type === 'callSheetEdit' || b.type === 'relative') collectRibbonBlocks(b.children, out);
    if (b.type === 'columns') for (const c of b.cols || []) collectRibbonBlocks(c.blocks, out);
  }
  return out;
}

/** The view-only "Times" aid (item 114): force call times + durations visible
 *  on EVERY ribbon block of a design, preserving each block's other flags.
 *  Never saved, never printed — the canvas renders it through
 *  `ReportBlockView`'s `ribbonOverrides`, exactly like the Call Sheet editor. */
export function ribbonTimeOverrides(blocks: ReportBlock[] | undefined): Record<string, RibbonPrintOptions> {
  const out: Record<string, RibbonPrintOptions> = {};
  for (const b of collectRibbonBlocks(blocks)) {
    out[b.id] = {
      ribbonId: b.ribbonId,
      showCallTimes: true,
      showDurations: true,
      showNotes: b.ribbonNotes !== false,
      showBreaks: b.ribbonBreaks === true,
      showDayBreaks: b.ribbonDayBreaks === true || b.ribbonHeaders === true,
    };
  }
  return out;
}

/** Every block type the designer can create (the palette vocabulary). Mirrors
 *  the `ReportBlock['type']` union — one runtime list for callers that need to
 *  enumerate it (the agent/MCP registry read). */
export const REPORT_BLOCK_TYPES: ReportBlock['type'][] = [
  'text', 'field', 'repeat', 'table', 'columns', 'ribbon', 'pageBreak', 'spacer',
  'image', 'map', 'link', 'callSheetEdit', 'relative', 'callTimes', 'crewTable', 'precalls', 'budgetTable',
];

/** Starter columns for the budget hierarchy (roadmap 363): a table over
 *  Budget Lines should arrive usable, not with two blank columns. */
export function budgetDefaultColumns(collection: ReportCollection): ReportTableColumn[] | null {
  const col = (field: string, width: number, align?: 'left' | 'center' | 'right'): ReportTableColumn => ({ id: blockId(), field, width, ...(align ? { align } : {}) });
  switch (collection) {
    case 'budgetCategories':
      return [col('budgetCategoryNumber', 15, 'center'), col('budgetCategoryName', 55), col('budgetLineTotal', 30, 'right')];
    case 'budgetAccounts':
      return [col('budgetCategoryNumber', 15, 'center'), col('budgetAccountNumber', 15, 'center'), col('budgetAccountName', 40), col('budgetLineTotal', 30, 'right')];
    case 'budgetLines': case 'budgetLinesOfAccount':
      return [
        col('budgetDescription', 50),
        col('budgetQty', 8, 'right'),
        col('budgetUnit', 8, 'center'),
        col('budgetRate', 14, 'right'),
        col('budgetMultiplier', 6, 'right'),
        col('budgetLineTotal', 14, 'right'),
      ];
    default:
      return null;
  }
}

export function makeReportBlock(type: ReportBlock['type'], partial: Partial<ReportBlock> = {}): ReportBlock {  const base: ReportBlock = { id: blockId(), type };
  switch (type) {
    case 'text': base.text = partial.text ?? ''; break;
    case 'field': base.field = partial.field ?? undefined; break;
    case 'repeat': base.collection = partial.collection ?? 'scenes'; base.children = []; base.gap = partial.gap ?? 8; break;
    case 'table': {
      const collection = partial.collection ?? 'scenes';
      base.collection = collection;
      base.columns = partial.columns ?? budgetDefaultColumns(collection) ?? [
        { id: blockId(), field: '', width: 50 },
        { id: blockId(), field: '', width: 50 },
      ];
      base.showHeader = true;
      break;
    }
    case 'columns': base.cols = []; break;
    case 'ribbon': break;
    case 'spacer': base.height = partial.height ?? 16; base.spacerThickness = partial.spacerThickness ?? 1; break;
    case 'image': break;
    case 'map': base.mapHeight = partial.mapHeight ?? 240; base.mapZoom = partial.mapZoom ?? 15; break;
    case 'link': base.text = partial.text ?? 'Open in Maps'; base.url = partial.url ?? '{{locationMapLink}}'; break;
    case 'callSheetEdit': base.children = []; break;
    case 'relative': base.children = []; base.relativeOffset = partial.relativeOffset ?? 1; base.relativeCount = partial.relativeCount ?? 1; break;
    // Day-scoped grids (items 111/112/159): fixed-column tables over the day
    // call-sheet collections. `collection` is the seam key.
    case 'callTimes': base.collection = partial.collection ?? 'elementCallsOfDay'; break;
    case 'crewTable': base.collection = partial.collection ?? 'crewOfDay'; break;
    case 'precalls':
      base.collection = partial.collection ?? 'departmentCallsOfDay';
      base.precallsAll = partial.precallsAll ?? false;
      base.precallsLayout = partial.precallsLayout ?? 'horizontal';
      break;
    // Budget report table (roadmap 334): leaf block over the budget read
    // model. Phase 1 defaults — a top sheet with fringes and % of grand.
    case 'budgetTable':
      base.budgetMode = partial.budgetMode ?? 'topsheet';
      base.showZero = partial.showZero ?? false;
      base.showFringes = partial.showFringes ?? true;
      base.showNotes = partial.showNotes ?? false;
      base.showPercent = partial.showPercent ?? true;
      break;
    default: break;
  }
  return { ...base, ...partial, id: base.id, type };
}

export function cloneBlock(b: ReportBlock): ReportBlock {
  return JSON.parse(JSON.stringify(b));
}

export interface Found { block: ReportBlock; parent: ReportBlock[] | null; index: number; depth: number; }

export function findBlock(blocks: ReportBlock[], id: string, depth = 0, isRoot = true): Found | null {
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].id === id) return { block: blocks[i], parent: isRoot ? null : blocks, index: i, depth };
    if (blocks[i].children?.length) {
      const f = findBlock(blocks[i].children!, id, depth + 1, false);
      if (f) return f;
    }
    if (blocks[i].type === 'columns' && blocks[i].cols) {
      for (const col of blocks[i].cols) {
        const f = findBlock(col.blocks || [], id, depth + 1, false);
        if (f) return f;
      }
    }
  }
  return null;
}

function mapTree(blocks: ReportBlock[], id: string, fn: (b: ReportBlock) => ReportBlock): ReportBlock[] {
  return blocks.map(b => {
    if (b.id === id) return fn(b);
    let next = b;
    if (b.children?.length) next = { ...next, children: mapTree(b.children, id, fn) };
    if (b.type === 'columns' && b.cols) {
      next = { ...next, cols: b.cols.map(c => ({ ...c, blocks: mapTree(c.blocks || [], id, fn) })) };
    }
    return next;
  });
}

/** The block owning the list that contains `id` (repeat/relative → children; columns → cols[i].blocks). */
export interface ListOwner { blockId: string; colIndex?: number; }

export function listOwnerOf(blocks: ReportBlock[], id: string): ListOwner | null {
  for (const b of blocks) {
    if (b.children?.some(c => c.id === id)) return { blockId: b.id };
    if (b.children?.length) {
      const o = listOwnerOf(b.children, id);
      if (o) return o;
    }
    if (b.type === 'columns' && b.cols) {
      for (let i = 0; i < b.cols.length; i++) {
        if ((b.cols[i].blocks || []).some(x => x.id === id)) return { blockId: b.id, colIndex: i };
        const o = listOwnerOf(b.cols[i].blocks || [], id);
        if (o) return o;
      }
    }
  }
  return null;
}

export function updateBlock(blocks: ReportBlock[], id: string, patch: Partial<ReportBlock>): ReportBlock[] {
  return mapTree(blocks, id, b => ({ ...b, ...patch }));
}

function updateList(blocks: ReportBlock[], owner: ListOwner, list: ReportBlock[]): ReportBlock[] {
  return mapTree(blocks, owner.blockId, b => {
    if (owner.colIndex !== undefined && b.type === 'columns' && b.cols) {
      return { ...b, cols: b.cols.map((c, i) => (i === owner.colIndex ? { ...c, blocks: list } : c)) };
    }
    return { ...b, children: list };
  });
}

function insertInArray(arr: ReportBlock[], index: number, b: ReportBlock): ReportBlock[] {
  return [...arr.slice(0, index), b, ...arr.slice(index)];
}

function insertSibling(blocks: ReportBlock[], f: Found, b: ReportBlock, index: number): ReportBlock[] {
  if (f.parent === null) return insertInArray(blocks, Math.min(index, blocks.length), b);
  const newList = insertInArray(f.parent, Math.min(index, f.parent.length), b);
  const owner = listOwnerOf(blocks, f.block.id);
  if (!owner) return blocks;
  return updateList(blocks, owner, newList);
}

export function insertAfter(blocks: ReportBlock[], id: string | null, b: ReportBlock): ReportBlock[] {
  if (!id) return [...blocks, b];
  const f = findBlock(blocks, id);
  if (!f) return blocks;
  return insertSibling(blocks, f, b, f.index + 1);
}

export function insertBefore(blocks: ReportBlock[], id: string | null, b: ReportBlock): ReportBlock[] {
  if (!id) return [b, ...blocks];
  const f = findBlock(blocks, id);
  if (!f) return blocks;
  return insertSibling(blocks, f, b, f.index);
}

export function insertInto(blocks: ReportBlock[], id: string | null, b: ReportBlock): ReportBlock[] {
  if (!id) return [...blocks, b];
  const f = findBlock(blocks, id);
  if (!f) return blocks;
  // Only repeat/relative render children — a table (collection or free) is a
  // LEAF surface, so an insert aimed at one lands as its sibling. Descending
  // into a table would append to a `children` list no renderer ever reads
  // (invisible, persisted orphan blocks).
  if (f.block.type === 'repeat' || f.block.type === 'relative') {
    return updateBlock(blocks, id, { children: [...(f.block.children || []), b] });
  }
  return insertSibling(blocks, f, b, f.index + 1);
}

/** True when a design renders per-day content — a `days`/`daysOfCast` repeat
 *  or a `callSheetEdit` zone anywhere in the tree. Gates the Reports Designer's
 *  day picker (roadmap 198): the day the canvas/preview resolve against. */
export function designIsDayScoped(blocks: ReportBlock[]): boolean {
  for (const b of blocks) {
    if (b.type === 'callSheetEdit') return true;
    if (b.collection === 'days' || b.collection === 'daysOfCast') return true;
    if (b.children?.length && designIsDayScoped(b.children)) return true;
    if (b.type === 'columns' && b.cols) {
      for (const c of b.cols) if (designIsDayScoped(c.blocks || [])) return true;
    }
  }
  return false;
}

/** The first `callSheetEdit` zone anywhere in the tree (the per-day editable
 *  region of a call-sheet template — item 10). */
export function findCallSheetZone(blocks: ReportBlock[]): ReportBlock | undefined {
  for (const b of blocks) {
    if (b.type === 'callSheetEdit') return b;
    if (b.children?.length) {
      const hit = findCallSheetZone(b.children);
      if (hit) return hit;
    }
    if (b.type === 'columns' && b.cols) {
      for (const c of b.cols) {
        const hit = findCallSheetZone(c.blocks || []);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}

/** The design's zone across ALL regions (body, header, footer) — the zone is
 *  honored wherever it sits (item 213). */
export function findDesignCallSheetZone(design: ReportDesign): ReportBlock | undefined {
  return findCallSheetZone([...(design.header || []), ...(design.blocks || []), ...(design.footer || [])]);
}

/** How many per-day edit zones a block tree holds. A design may host ONE
 *  editable zone — the day editor swaps exactly that block for the live
 *  canvas; every other zone would duplicate the day's content (roadmap 212). */
export function countCallSheetZones(blocks: ReportBlock[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.type === 'callSheetEdit') n += 1;
    if (b.children?.length) n += countCallSheetZones(b.children);
    if (b.type === 'columns' && b.cols) {
      for (const c of b.cols) n += countCallSheetZones(c.blocks || []);
    }
  }
  return n;
}

export function removeBlock(blocks: ReportBlock[], id: string): ReportBlock[] {
  const f = findBlock(blocks, id);
  if (!f) return blocks;
  if (f.parent === null) return blocks.filter(b => b.id !== id);
  const list = f.parent.filter(b => b.id !== id);
  const owner = listOwnerOf(blocks, id);
  if (!owner) return blocks;
  return updateList(blocks, owner, list);
}

export function duplicateBlock(blocks: ReportBlock[], id: string): ReportBlock[] {
  return duplicateBlockWithId(blocks, id).blocks;
}

/** Duplicate `id`'s block after it, ALSO returning the copy's id so callers
 *  can select the new block (roadmap 204 — the designer selects the copy). */
export function duplicateBlockWithId(blocks: ReportBlock[], id: string): { blocks: ReportBlock[]; newId: string | null } {
  const f = findBlock(blocks, id);
  if (!f) return { blocks, newId: null };
  const copy = { ...cloneBlock(f.block), id: blockId() };
  return { blocks: insertSibling(blocks, f, copy, f.index + 1), newId: copy.id };
}

export function moveBlock(blocks: ReportBlock[], id: string, dir: -1 | 1): ReportBlock[] {
  const f = findBlock(blocks, id);
  if (!f) return blocks;
  const limit = f.parent ? f.parent.length : blocks.length;
  const target = f.index + dir;
  if (target < 0 || target >= limit) return blocks;
  if (f.parent === null) {
    const arr = [...blocks];
    const [b] = arr.splice(f.index, 1);
    arr.splice(target, 0, b);
    return arr;
  }
  const arr = [...f.parent];
  const [b] = arr.splice(f.index, 1);
  arr.splice(target, 0, b);
  const owner = listOwnerOf(blocks, id);
  if (!owner) return blocks;
  return updateList(blocks, owner, arr);
}

export function moveBlockTo(blocks: ReportBlock[], moveId: string, targetId: string, pos: 'before' | 'after'): ReportBlock[] {
  if (moveId === targetId) return blocks;
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  const next = removeBlock(blocks, moveId);
  if (findBlock(next, targetId)) {
    return pos === 'before' ? insertBefore(next, targetId, fm.block) : insertAfter(next, targetId, fm.block);
  }
  return blocks;
}

/** Notion Alt+drag: inserts a clone of `moveId` at the target, keeping the original. */
export function duplicateBlockTo(blocks: ReportBlock[], moveId: string, targetId: string, pos: 'before' | 'after'): ReportBlock[] {
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  const copy = { ...cloneBlock(fm.block), id: blockId() };
  return pos === 'before' ? insertBefore(blocks, targetId, copy) : insertAfter(blocks, targetId, copy);
}

/** Appends a block into a specific column of a columns block. */
export function appendToColumn(blocks: ReportBlock[], columnsId: string, colIndex: number, b: ReportBlock): ReportBlock[] {
  return mapTree(blocks, columnsId, blk => {
    if (blk.type !== 'columns' || !blk.cols) return blk;
    return { ...blk, cols: blk.cols.map((c, i) => (i === colIndex ? { ...c, blocks: [...(c.blocks || []), b] } : c)) };
  });
}

/** Moves a block from anywhere into a specific column (removes it from its old list). */
export function moveIntoColumn(blocks: ReportBlock[], moveId: string, columnsId: string, colIndex: number): ReportBlock[] {
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  const next = removeBlock(blocks, moveId);
  return appendToColumn(next, columnsId, colIndex, fm.block);
}

/** Moves a block from anywhere into a container's children (repeat/relative). */
export function moveIntoChildren(blocks: ReportBlock[], moveId: string, containerId: string): ReportBlock[] {
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  const next = removeBlock(blocks, moveId);
  return insertInto(next, containerId, fm.block);
}

// ---- column ops (columns block) ----------------------------------------------
/** Normalizes the given width weights to percentages summing to 100. */
function rescaleWidths(cols: ReportColumn[], weights: number[]): ReportColumn[] {
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  return cols.map((c, i) => ({ ...c, width: Math.round(((weights[i] ?? 0) / total) * 10000) / 100 }));
}

function mapColumns(blocks: ReportBlock[], colsId: string, fn: (cols: ReportColumn[]) => ReportColumn[]): ReportBlock[] {
  return mapTree(blocks, colsId, b => {
    if (b.type !== 'columns' || !b.cols) return b;
    return { ...b, cols: fn(b.cols) };
  });
}

/** Inserts a new column at `colIndex` containing `b`; existing widths shrink proportionally. */
export function insertColumnAt(blocks: ReportBlock[], colsId: string, colIndex: number, b: ReportBlock): ReportBlock[] {
  return mapColumns(blocks, colsId, cols => {
    const n = cols.length;
    const index = Math.max(0, Math.min(colIndex, n));
    const avg = n > 0 ? cols.reduce((a, c) => a + c.width, 0) / n : 50;
    const next = [...cols];
    next.splice(index, 0, { id: blockId(), width: avg, blocks: [b] });
    return rescaleWidths(next, next.map(c => c.width));
  });
}

/** Removes the column at `colIndex` (and its contents — Notion behavior). No-op when 1 column remains. */
export function removeColumnAt(blocks: ReportBlock[], colsId: string, colIndex: number): ReportBlock[] {
  return mapColumns(blocks, colsId, cols => {
    if (cols.length <= 1) return cols;
    const next = cols.filter((_, i) => i !== colIndex);
    return rescaleWidths(next, next.map(c => c.width));
  });
}

/** Reorders a columns-block column from `from` to `to`; widths stay normalized. */
export function moveColumnAt(blocks: ReportBlock[], colsId: string, from: number, to: number): ReportBlock[] {
  return mapColumns(blocks, colsId, cols => {
    if (from === to || from < 0 || to < 0 || from >= cols.length || to >= cols.length) return cols;
    const next = [...cols];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    return rescaleWidths(next, next.map(c => c.width));
  });
}

/** Moves a block from anywhere into a brand-new column at `colIndex`. */
export function moveIntoNewColumn(blocks: ReportBlock[], moveId: string, colsId: string, colIndex: number): ReportBlock[] {
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  const next = removeBlock(blocks, moveId);
  if (!findBlock(next, colsId)) return blocks;
  return insertColumnAt(next, colsId, colIndex, fm.block);
}

/** Alt+drag: clones a block into a brand-new column at `colIndex`, keeping the original. */
export function duplicateIntoNewColumn(blocks: ReportBlock[], moveId: string, colsId: string, colIndex: number): ReportBlock[] {
  const fm = findBlock(blocks, moveId);
  if (!fm) return blocks;
  return insertColumnAt(blocks, colsId, colIndex, cloneBlock(fm.block));
}

// ---- table column ops (columns-mode tables) -----------------------------------
// Canvas column editing mirrors the columns block: click a column to select it,
// reorder by dragging the header, insert/delete at any index. Widths are
// re-normalized to sum to 100 on every structural change.

function mapTableColumns(blocks: ReportBlock[], tableId: string, fn: (cols: ReportTableColumn[]) => ReportTableColumn[], movedFrom?: number): ReportBlock[] {
  return mapTree(blocks, tableId, b => {
    if (b.type !== 'table') return b;
    const prev = b.columns || [];
    const next = fn(prev);
    if (next === prev) return b;
    const indexById = new Map(prev.map((c, i) => [c.id, i]));
    // Summary footer cells are positional like free-table cells (RM-361
    // Wave 6): keep each value under its column through insert/remove/reorder;
    // a new column starts blank and trailing blanks collapse.
    let summaryFooter = b.summaryFooter;
    if (summaryFooter?.cells?.length) {
      const cells = next.map(c => summaryFooter!.cells[indexById.get(c.id) ?? -1] ?? '');
      while (cells.length > 0) {
        const last = cells[cells.length - 1];
        if (typeof last === 'string' && last.trim() === '') cells.pop();
        else break;
      }
      summaryFooter = cells.length > 0 ? { ...summaryFooter, cells } : undefined;
    }
    const { summaryFooter: _dropFooter, ...withoutFooter } = b;
    const base = summaryFooter
      ? { ...withoutFooter, columns: next, summaryFooter }
      : { ...withoutFooter, columns: next };
    if (!b.custom) return base;
    // Free-table rows store cells positionally: remap by column ID so a value
    // follows its column through inserts, removes and reorders (a fresh
    // column contributes an empty cell). Merged-cell rectangles follow the
    // same rule — any edit that cuts one drops it (roadmap 189).
    return {
      ...base,
      customRows: (b.customRows || []).map(r => ({
        ...r,
        cells: next.map(c => r.cells[indexById.get(c.id) ?? -1] ?? ''),
      })),
      cellMerges: remapMergesForColumns(prev, next, b.cellMerges, movedFrom),
    };
  });
}

/** Reorders a table column from `from` to `to`; widths stay normalized. */
export function moveTableColumn(blocks: ReportBlock[], tableId: string, from: number, to: number): ReportBlock[] {
  return mapTableColumns(blocks, tableId, cols => {
    if (from === to || from < 0 || to < 0 || from >= cols.length || to >= cols.length) return cols;
    const next = [...cols];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    return next;
  }, from);
}

/** Inserts an (empty-field) column at `index`; existing widths shrink proportionally. */
export function insertTableColumnAt(blocks: ReportBlock[], tableId: string, index: number, column?: ReportTableColumn): ReportBlock[] {
  return mapTableColumns(blocks, tableId, cols => {
    const i = Math.max(0, Math.min(index, cols.length));
    const avg = cols.length > 0 ? cols.reduce((a, c) => a + c.width, 0) / cols.length : 50;
    const next = [...cols];
    next.splice(i, 0, column || { id: blockId(), field: '', width: avg });
    return normalizeColWidths(next.map(c => c.width)).map((w, j) => ({ ...next[j], width: w }));
  });
}

/** Removes the column at `index`; no-op when only one column remains. */
export function removeTableColumnAt(blocks: ReportBlock[], tableId: string, index: number): ReportBlock[] {
  return mapTableColumns(blocks, tableId, cols => {
    if (cols.length <= 1) return cols;
    const next = cols.filter((_, i) => i !== index);
    return normalizeColWidths(next.map(c => c.width)).map((w, j) => ({ ...next[j], width: w }));
  });
}

/** Free-table row insert (roadmap 189): drops any vertical merge the insert
 *  cuts open, so no half-rectangles survive. */
export function insertCustomRowAt(blocks: ReportBlock[], tableId: string, index: number, row: ReportCustomRow): ReportBlock[] {
  return mapTree(blocks, tableId, b => {
    if (b.type !== 'table' || !b.custom) return b;
    const rows = b.customRows || [];
    const i = Math.max(0, Math.min(index, rows.length));
    return {
      ...b,
      customRows: [...rows.slice(0, i), row, ...rows.slice(i)],
      cellMerges: insertMergeRow(rows, b.cellMerges, i),
    };
  });
}

/** Free-table row delete (roadmap 189): every merge covering the row drops;
 *  no-op when only one row remains. */
export function removeCustomRowAt(blocks: ReportBlock[], tableId: string, index: number): ReportBlock[] {
  return mapTree(blocks, tableId, b => {
    if (b.type !== 'table' || !b.custom) return b;
    const rows = b.customRows || [];
    if (rows.length <= 1) return b;
    return {
      ...b,
      customRows: rows.filter((_, i) => i !== index),
      cellMerges: removeMergeRow(rows, b.cellMerges, index),
    };
  });
}

// ---- collection context ------------------------------------------------------

export const COLLECTION_LABELS: Record<string, string> = {
  scenes: 'Scenes',
  days: 'Days',
  cast: 'Cast',
  elements: 'Elements',
  categories: 'Categories',
  crew: 'Crew',
  departments: 'Departments',
  violationTypes: 'Violation Types',
  locations: 'Locations',
  locationTypes: 'Location Types',
  dayTypes: 'Day Types',
  scenesOfDay: 'Scenes (of this day)',
  scenesOfElement: 'Scenes (of this element)',
  scenesOfCast: 'Scenes (of this cast member)',
  daysOfCast: 'Days (of this cast member)',
  elementsOfCategory: 'Elements (of this category)',
  elementsOfScene: 'Elements (of this scene)',
  locationsOfType: 'Locations (of this type)',
  dayTypesOfElement: 'Day Types (of this element)',
  crewOfDay: 'Crew (of this day)',
  elementCallsOfDay: 'Element Calls (of this day)',
  departmentCallsOfDay: 'Department Calls (of this day)',
  locationsOfDay: 'Locations (of this day)',
  // Budget report collections (roadmap 334).
  budgetCategories: 'Budget Categories',
  budgetAccounts: 'Budget Accounts',
  budgetLines: 'Budget Lines',
  budgetLinesOfAccount: 'Budget Lines (of this account)',
  // Cost tracking (roadmap 334 phase 2).
  costReport: 'Cost Report',
  expenses: 'Expenses',
  expensesOfDay: 'Expenses (of this day)',
  purchaseOrders: 'Purchase Orders',
  // Daily Production Report historical print (RM-361 Wave 5).
  reportedDays: 'Reported Days',
  reportedCrew: 'Reported Crew (of this day)',
  reportedCast: 'Reported Cast (of this day)',
  reportedResources: 'Reported Resources (of this day)',
  reportedBreaks: 'Reported Breaks (of this day)',
  reportedDepartments: 'Reported Departments (of this day)',
  reportedExceptions: 'Reported Exceptions (of this day)',
};

export const COLLECTION_ORDER: ReportCollection[] = ['scenes', 'days', 'dayTypes', 'cast', 'elements', 'categories', 'crew', 'departments', 'violationTypes', 'locations', 'locationTypes', 'budgetCategories', 'budgetAccounts', 'budgetLines', 'costReport', 'expenses', 'purchaseOrders', 'reportedDays', 'scenesOfDay', 'crewOfDay', 'elementCallsOfDay', 'departmentCallsOfDay', 'locationsOfDay', 'expensesOfDay', 'budgetLinesOfAccount', 'scenesOfElement', 'scenesOfCast', 'daysOfCast', 'elementsOfCategory', 'elementsOfScene', 'locationsOfType', 'dayTypesOfElement', 'reportedCrew', 'reportedCast', 'reportedResources', 'reportedBreaks', 'reportedDepartments', 'reportedExceptions'];

/** Historical reported-day child collections (RM-361 Wave 5) — only inside a
 *  Reported Days repeat, bound to that historical day item. */
export const REPORTED_CHILD_COLLECTIONS = new Set<ReportCollection>([
  'reportedCrew', 'reportedCast', 'reportedResources', 'reportedBreaks', 'reportedDepartments', 'reportedExceptions',
]);

/** Budget-tab collections — rendered under one `Budget` group header in the
 *  repeat/table "over" pickers so the schedule and cost options never read as
 *  one flat list (roadmap 363). `budgetLinesOfAccount` is a contextual child
 *  and stays ungrouped (it only appears inside a Budget Accounts repeat). */
export const BUDGET_COLLECTIONS = new Set<ReportCollection>([
  'budgetCategories', 'budgetAccounts', 'budgetLines', 'costReport', 'expenses', 'purchaseOrders',
]);

/** Nested collections allowed inside a budget-tab parent. The budget hierarchy
 *  is a direct record chain — unrelated databases would print a flat list per
 *  item with no scoping. */
const BUDGET_PARENT_CHILDREN: Partial<Record<ReportCollection, ReportCollection[]>> = {
  budgetCategories: ['budgetAccounts', 'budgetLines'],
  budgetAccounts: ['budgetLinesOfAccount', 'budgetLines'],
  budgetLines: [],
  budgetLinesOfAccount: [],
  costReport: [],
  expenses: [],
  purchaseOrders: [],
};

function isBudgetParent(collection: ReportCollection | undefined): boolean {
  return !!collection && (BUDGET_COLLECTIONS.has(collection) || collection === 'budgetLinesOfAccount');
}

/** Collections whose print scope is the unified Budget panel (categories /
 *  accounts / line groups) instead of a per-repeat item checklist. */
export const BUDGET_PRINT_COLLECTIONS = new Set<ReportCollection>([
  'budgetCategories', 'budgetAccounts', 'budgetLines', 'budgetLinesOfAccount', 'costReport',
]);
export function isBudgetPrintCollection(collection: ReportCollection | undefined): boolean {
  return !!collection && BUDGET_PRINT_COLLECTIONS.has(collection);
}

/** Every budget block in a design (top level, repeats/relative, columns,
 *  header/footer) — the print dialog's one Budget scope card covers all of
 *  them. Budget tables are included even though they are leaves. */
export function collectBudgetBlocks(list: ReportBlock[] | undefined, out: ReportBlock[] = []): ReportBlock[] {
  if (!list) return out;
  for (const b of list) {
    if (b.type === 'budgetTable' || ((b.type === 'repeat' || b.type === 'table') && isBudgetPrintCollection(b.collection))) out.push(b);
    if (b.children?.length) collectBudgetBlocks(b.children, out);
    if (b.type === 'columns') for (const col of b.cols || []) collectBudgetBlocks(col.blocks || [], out);
  }
  return out;
}

export function validCollections(parentCollection?: ReportCollection): ReportCollection[] {
  return COLLECTION_ORDER.filter(c => {
    if (parentCollection && isBudgetParent(parentCollection)) {
      return (BUDGET_PARENT_CHILDREN[parentCollection] || []).includes(c);
    }
    // Budget databases are top-level views or budget-hierarchy children only.
    if (parentCollection && BUDGET_COLLECTIONS.has(c)) return false;
    if (c === 'scenesOfDay' || c === 'crewOfDay' || c === 'elementCallsOfDay' || c === 'departmentCallsOfDay' || c === 'locationsOfDay' || c === 'expensesOfDay') return parentCollection === 'days';
    if (c === 'scenesOfElement') return parentCollection === 'elements' || parentCollection === 'elementsOfCategory';
    if (c === 'scenesOfCast' || c === 'daysOfCast') return parentCollection === 'cast';
    if (c === 'elementsOfCategory') return parentCollection === 'categories';
    if (c === 'elementsOfScene') return parentCollection === 'scenes';
    if (c === 'locationsOfType') return parentCollection === 'locationTypes';
    if (c === 'dayTypesOfElement') return parentCollection === 'elements' || parentCollection === 'cast';
    if (c === 'budgetLinesOfAccount') return parentCollection === 'budgetAccounts';
    if (c === 'reportedDays') return !parentCollection;
    if (REPORTED_CHILD_COLLECTIONS.has(c)) return parentCollection === 'reportedDays';
    return true;
  });
}

/**
 * Typed parent collections — a `parent` item has a `key` and its contextual
 * child collection lists the items sharing that key (categories → elements,
 * locationTypes → locations). New databases plug in here + a
 * `resolveCollection` branch + ctx data; the menus/defaults/labels pipeline
 * is shared (roadmap 6).
 */
export const TYPED_PARENT_COLLECTIONS: { parent: ReportCollection; child: ReportCollection }[] = [
  { parent: 'categories', child: 'elementsOfCategory' },
  { parent: 'locationTypes', child: 'locationsOfType' },
  { parent: 'budgetCategories', child: 'budgetAccounts' },
  { parent: 'budgetAccounts', child: 'budgetLinesOfAccount' },
];

/**
 * True when a nested repeat/table over `collection` inside a parent of
 * `parentCollection` would be self-redundant — iterating the parent's own item
 * type ("days of this day", "scenes of this scene", "crew of this crew
 * member"). `parentCategory` is the parent block's own category (elements
 * parents) and `category` the candidate category of an `elements` selection.
 * Self-redundant base collections are HIDDEN from the nested menus; the
 * parent's own category under element/cast-item parents is GRAYED OUT instead
 * (CollectionMenu `disabledCategories` — the `elements` entry itself stays).
 * Kept on purpose: `categories` under `categories` (≈ all categories in the
 * parent's scenes) and `violationTypes` under `violationTypes`.
 */
export function isSelfRepeat(
  parent: ReportCollection | undefined,
  collection: ReportCollection,
  parentCategory?: string,
  category?: string,
): boolean {
  if (!parent) return false;
  // day-item parents (days, daysOfCast)
  if (collection === 'days') return parent === 'days' || parent === 'daysOfCast';
  // scene-item parents (scenes, scenesOfDay, scenesOfElement, scenesOfCast)
  if (collection === 'scenes') {
    return parent === 'scenes' || parent === 'scenesOfDay' || parent === 'scenesOfElement' || parent === 'scenesOfCast';
  }
  // crew under crew
  if (collection === 'crew') return parent === 'crew';
  // flat databases under their own item type ("locations of this location")
  if (collection === 'locations') return parent === 'locations' || parent === 'locationsOfType';
  // typed parents: repeating the type collection inside itself is nonsense
  if (collection === 'locationTypes') return parent === 'locationTypes';
  if (collection === 'dayTypes') return parent === 'dayTypes' || parent === 'dayTypesOfElement';
  // budget database (roadmap 334): one level per collection, no self repeats
  if (collection === 'budgetCategories') return parent === 'budgetCategories';
  if (collection === 'budgetAccounts') return parent === 'budgetAccounts';
  if (collection === 'budgetLines') return parent === 'budgetLines' || parent === 'budgetLinesOfAccount';
  // cost tracking (roadmap 334 phase 2)
  if (collection === 'expenses') return parent === 'expenses' || parent === 'expensesOfDay';
  if (collection === 'costReport') return parent === 'costReport';
  if (collection === 'purchaseOrders') return parent === 'purchaseOrders';
  if (collection === 'reportedDays') return parent === 'reportedDays';
  if (REPORTED_CHILD_COLLECTIONS.has(collection)) return parent === collection;
  // Elements submenu: the parent's own category under element/cast-item parents
  if (collection === 'elements') {
    if ((parent === 'elements' || parent === 'elementsOfCategory') && category !== undefined && category === parentCategory) return true;
    if ((parent === 'cast' || parent === 'scenesOfCast') && category === 'cast') return true;
  }
  return false;
}

/** Contextual sub-collections available for a table nested in a parent repeat. */
export function contextualCollectionsFor(parentCollection?: ReportCollection): ReportCollection[] {
  const typed = TYPED_PARENT_COLLECTIONS.find(t => t.parent === parentCollection);
  if (typed) return [typed.child];
  if (parentCollection === 'days') return ['scenesOfDay', 'crewOfDay', 'elementCallsOfDay', 'departmentCallsOfDay', 'locationsOfDay', 'expensesOfDay'];
  if (parentCollection === 'reportedDays') return ['reportedCrew', 'reportedCast', 'reportedResources', 'reportedBreaks', 'reportedDepartments', 'reportedExceptions'];
  if (parentCollection === 'elements') return ['scenesOfElement', 'dayTypesOfElement'];
  if (parentCollection === 'cast') return ['scenesOfCast', 'daysOfCast', 'dayTypesOfElement'];
  if (parentCollection === 'scenes') return ['elementsOfScene'];
  return [];
}

/** Patch for a collection pick: `collection` alone would leave the block's
 *  old `category` in place (updateBlock spreads — it never deletes absent
 *  keys), so a category-less pick must clear it explicitly. */
export function collectionPickPatch(c: ReportCollection, cat?: string): Partial<ReportBlock> {
  return cat ? { collection: c, category: cat } : { collection: c, category: undefined };
}

/**
 * Repeat "Repeat over" menu collections — contextual variants first, then the
 * base collections minus self-redundant picks (isSelfRepeat). The block's own
 * effective current collection is ALWAYS re-included (if it was filtered out)
 * so existing self-repeat designs stay editable and keep rendering (no
 * migration). `cast` is never listed here — it's reached via the Elements
 * submenu in CollectionMenu.
 */
export function repeatMenuCollections(
  current: ReportCollection | undefined,
  parentCollection: ReportCollection | undefined,
  parentCategory: string | undefined,
): ReportCollection[] {
  const effective = current || 'scenes';
  const contextual = contextualCollectionsFor(parentCollection);
  const list = [
    ...contextual,
    ...baseValidCollections(parentCollection).filter(c => !contextual.includes(c) && c !== 'cast' && !isSelfRepeat(parentCollection, c, parentCategory)),
  ];
  if (effective !== 'cast' && !list.includes(effective)) list.push(effective);
  return list;
}

/** Table "Table over" menu collections — contextual children first (so a
 *  nested table's default is visible + ticked), then base collections. */
export function tableMenuCollections(block: ReportBlock, parentCollection?: ReportCollection, parentCategory?: string): ReportCollection[] {
  if (!parentCollection) return baseValidCollections().filter(c => c !== 'cast');
  const contextual = contextualCollectionsFor(parentCollection);
  const collections: ReportCollection[] = [...contextual];
  const preserved = block.collection && !contextual.includes(block.collection) && !baseValidCollections(parentCollection).includes(block.collection) && block.collection !== 'scenes' && block.collection !== 'cast'
    ? block.collection
    : null;
  if (preserved) collections.push(preserved);
  for (const c of baseValidCollections(parentCollection)) {
    if (c !== 'cast' && !isSelfRepeat(parentCollection, c, parentCategory) && !collections.includes(c)) collections.push(c);
  }
  return collections;
}

/** Categories grayed out in the Elements submenu for a parent repeat — the
 *  parent's own category is a self-repeat (the current value is exempted by
 *  CollectionMenuItems). Shared by the chrome pickers and the context menu. */
export function selfRepeatDisabledCategories(
  parentCollection: ReportCollection | undefined,
  parentCategory: string | undefined,
  categoryKeys: { key: string }[],
): string[] {
  return categoryKeys.filter(({ key }) => isSelfRepeat(parentCollection, 'elements', parentCategory, key)).map(({ key }) => key);
}

export const CONTEXTUAL_COLLECTIONS = new Set(['scenesOfDay', 'crewOfDay', 'elementCallsOfDay', 'departmentCallsOfDay', 'locationsOfDay', 'expensesOfDay', 'scenesOfElement', 'scenesOfCast', 'daysOfCast', 'elementsOfCategory', 'elementsOfScene', 'locationsOfType', 'dayTypesOfElement', 'budgetLinesOfAccount', ...REPORTED_CHILD_COLLECTIONS]);

/** Collections with NO Lego scene-rule — the "Only … in this …" scope checkbox
 *  is hidden for them and ancestor scoping is a no-op. Crew is scopable since
 *  roadmap 11 (position → categories: "only crew in this day"). */
export const NON_SCOPABLE_COLLECTIONS = new Set(['crewOfDay', 'locations', 'locationTypes', 'departmentCallsOfDay', 'departments', 'locationsOfDay', 'budgetCategories', 'budgetAccounts', 'budgetLines', 'budgetLinesOfAccount', 'costReport', 'expenses', 'expensesOfDay', 'purchaseOrders', 'reportedDays', ...REPORTED_CHILD_COLLECTIONS]);

/**
 * Menu options: BASE collections only — the contextual variants ("Scenes (of
 * this day)", …) are implied by the Lego scope checkbox, not listed.
 */
export function baseValidCollections(parentCollection?: ReportCollection): ReportCollection[] {
  return validCollections(parentCollection).filter(c => !CONTEXTUAL_COLLECTIONS.has(c));
}

/** Singular noun for a parent collection — used in "of this {noun}" labels. */
export function parentNoun(parentCollection?: ReportCollection): string {
  switch (parentCollection) {
    case 'days': case 'daysOfCast': return 'day';
    case 'scenes': case 'scenesOfDay': case 'scenesOfElement': case 'scenesOfCast': case 'elementsOfScene': return 'scene';
    case 'elements': case 'elementsOfCategory': return 'element';
    case 'categories': return 'category';
    case 'cast': return 'cast member';
    case 'crew': case 'crewOfDay': return 'crew member';
    case 'departments': return 'department';
    case 'violationTypes': return 'violation type';
    case 'locations': case 'locationsOfType': return 'location';
    case 'locationTypes': return 'location type';
    case 'dayTypes': case 'dayTypesOfElement': return 'day type';
    case 'budgetCategories': return 'category';
    case 'budgetAccounts': return 'account';
    case 'budgetLines': case 'budgetLinesOfAccount': return 'budget line';
    case 'reportedDays': return 'reported day';
    default: return 'item';
  }
}

/**
 * Display label for a nested block: surfaces Lego scoping so it's obvious the
 * repeater is scoped to its parent ("Scenes (of this day)", "Categories (of
 * this scene)", …). Already-contextual labels pass through unchanged. Crew is
 * rule-bearing since roadmap 11 (position → categories), so crew parents are
 * no longer exempt.
 */
export function scopedCollectionLabel(effective: string, parentCollection?: ReportCollection, scoped = true): string {
  const base = COLLECTION_LABELS[effective] || effective;
  if (!parentCollection || !scoped || base.includes('(of this')) return base;
  return `${base} (of this ${parentNoun(parentCollection)})`;
}

/**
 * The collection a table iterates. Standalone tables use their own `collection`.
 * Tables nested in a repeat auto-resolve the contextual sub-collection of the
 * parent (scenes of this day/element/cast member, or days of the cast member)
 * when the table still has the default `scenes` collection — an explicitly set
 * collection (e.g. a crew table inside a days repeat) is always respected.
 * Falls back to the parent collection itself for per-item spec mode (scenes/crew).
 */
export function tableItemCollection(block: ReportBlock, parentCollection?: ReportCollection): ReportCollection {
  if (!parentCollection) return block.collection || 'scenes';
  const contextual = contextualCollectionsFor(parentCollection);
  if (block.collection && contextual.includes(block.collection)) return block.collection;
  if (block.collection && block.collection !== 'scenes') return block.collection;
  return contextual[0] || parentCollection;
}

/**
 * Summary tables of a repeat (`docs/REPORTS-LEGO-CONTEXT.md` §4): a same-
 * collection table nested in an `elementsOfCategory` repeat renders ONCE per
 * category, not once per element. `columns` is a layout-only wrapper, so a
 * summary table inside it keeps the summary semantics — the WHOLE columns
 * child moves to the once area with it.
 *
 * Returns the ids of the top-level children that belong to the once area,
 * plus every summary-table/columns id inside them, so a renderer can mark the
 * nested table itself (`onceTable`). The ONE detection used by the renderer
 * (`ReportRepeatView`) and the designer canvas.
 */
export function summaryTableIds(children: ReportBlock[] | undefined, collection: ReportCollection | undefined): Set<string> {
  const ids = new Set<string>();
  if (collection !== 'elementsOfCategory') return ids;
  const isSummary = (b: ReportBlock) => b.type === 'table' && tableItemCollection(b, collection) === collection;
  const scan = (b: ReportBlock): boolean => {
    if (isSummary(b)) { ids.add(b.id); return true; }
    if (b.type !== 'columns') return false;
    let found = false;
    for (const col of b.cols || []) for (const cb of col.blocks || []) found = scan(cb) || found;
    if (found) ids.add(b.id);
    return found;
  };
  for (const cb of children || []) scan(cb);
  return ids;
}

/** The field scope for a table's attribute list (column/row field options) —
 *  the block's EFFECTIVE item collection (`tableItemCollection`: contextual
 *  defaults resolved, explicit picks respected) mapped through the ONE
 *  collection→field-scope registry (`fieldScopeFor`, `reportLookup.ts`). A
 *  table explicitly over Days under a Scenes repeat offers day fields; the
 *  default elements-of-scene table offers element fields. */
export function tableFieldScope(block: ReportBlock, parentCollection?: ReportCollection): string | undefined {
  const collection = tableItemCollection(block, parentCollection);
  /* Budget collections share one `budget` field scope, but the picker needs
     the RAW level (categories/accounts/lines) so `fieldsForScope` can filter
     the one family to the fields that level can read. */
  if (BUDGET_COLLECTIONS.has(collection as ReportCollection) || collection === 'budgetLinesOfAccount') return collection;
  return fieldScopeFor(collection);
}

/** Human label for where a nested table gets its rows. */
export function tableOverLabel(parentCollection?: ReportCollection): string {
  if (!parentCollection) return '';
  const contextual = contextualCollectionsFor(parentCollection);
  if (contextual.length > 0) return COLLECTION_LABELS[contextual[0]] || '';
  return `Per-item — ${COLLECTION_LABELS[parentCollection] || parentCollection} fields`;
}

/** Blocks that support the optional title (item 140): table-shaped blocks,
 *  the repeat (section heading) and image/map (caption below). */
const TITLED_BLOCK_TYPES = new Set(['table', 'callTimes', 'crewTable', 'precalls', 'budgetTable', 'repeat', 'image', 'map']);
export function supportsTitle(type: ReportBlock['type']): boolean {
  return TITLED_BLOCK_TYPES.has(type);
}

/** Block types whose title can repeat on every pagination fragment — only
 *  blocks that actually split across pages (a caption never does). */
export function titleRepeatable(type: ReportBlock['type']): boolean {
  return type === 'table' || type === 'callTimes' || type === 'crewTable' || type === 'precalls' || type === 'budgetTable' || type === 'repeat';
}

/** The default title text a block seeds with (item 140): grid blocks use their
 *  palette names, tables their collection label, a repeat its collection
 *  heading; a caption (image/map) starts blank. */
export function reportTitleAutoLabel(block: ReportBlock, parentCollection?: ReportCollection): string {
  if (block.type === 'callTimes') return 'Call Times';
  if (block.type === 'crewTable') return 'Crew Table';
  if (block.type === 'precalls') return 'Precalls';
  if (block.type === 'budgetTable') return 'Budget';
  if (block.type === 'image' || block.type === 'map') return '';
  if (block.type === 'repeat') return scopedCollectionLabel(block.collection || 'scenes', parentCollection, block.scopedToParent !== false);
  if (parentCollection) {
    const over = tableOverLabel(parentCollection);
    if (over) return over;
  }
  return scopedCollectionLabel(tableItemCollection(block, parentCollection), parentCollection, block.scopedToParent !== false);
}

/** Default identity header field per collection (rows-mode matrix headers). */
export function defaultIdentityField(collection?: ReportCollection): string {
  switch (collection) {
    case 'scenes': case 'scenesOfDay': case 'scenesOfElement': case 'scenesOfCast': return 'sceneNumber';
    case 'days': case 'daysOfCast': return 'dayNumber';
    case 'cast': case 'elements': return 'elementName';
    case 'elementsOfCategory': return 'elementName';
    case 'elementsOfScene': return 'elementName';
    case 'categories': return 'categoryLabel';
    case 'crew': case 'crewOfDay': return 'crewName';
    case 'departments': return 'deptLabel';
    case 'elementCallsOfDay': return 'elementCallName';
    case 'departmentCallsOfDay': return 'departmentLabel';
    case 'locationsOfDay': return 'locationName';
    case 'violationTypes': return 'violationType';
    case 'dayTypes': case 'dayTypesOfElement': return 'dayTypeLabel';
    case 'budgetCategories': return 'budgetCategoryName';
    case 'budgetAccounts': return 'budgetAccountName';
    case 'budgetLines': case 'budgetLinesOfAccount': return 'budgetDescription';
    case 'costReport': return 'crName';
    case 'expenses': case 'expensesOfDay': return 'expenseDescription';
    case 'purchaseOrders': return 'poNumber';
    default: return 'title';
  }
}

export function parentCollectionOf(blocks: ReportBlock[], id: string, ctx?: ReportCollection): ReportCollection | undefined {
  for (const b of blocks) {
    if (b.children?.some(c => c.id === id)) return b.collection || ctx;
    if (b.children?.length) {
      const pc = parentCollectionOf(b.children, id, b.collection || ctx);
      if (pc) return pc;
    }
    if (b.type === 'columns' && b.cols) {
      for (const col of b.cols) {
        if ((col.blocks || []).some(x => x.id === id)) return ctx;
        const pc = parentCollectionOf(col.blocks || [], id, ctx);
        if (pc) return pc;
      }
    }
  }
  return undefined;
}

/** The element category of the repeat/table owning `id` ('elements'/'cast' collections only). */
export function parentCategoryOf(blocks: ReportBlock[], id: string, ctx?: string): string | undefined {
  for (const b of blocks) {
    const cat = (b.collection === 'elements' || b.collection === 'cast') ? b.category : ctx;
    if (b.children?.some(c => c.id === id)) return cat;
    if (b.children?.length) {
      const pc = parentCategoryOf(b.children, id, cat);
      if (pc !== undefined) return pc;
    }
    if (b.type === 'columns' && b.cols) {
      for (const col of b.cols) {
        if ((col.blocks || []).some(x => x.id === id)) return cat;
        const pc = parentCategoryOf(col.blocks || [], id, cat);
        if (pc !== undefined) return pc;
      }
    }
  }
  return undefined;
}

/** The collection an insertion at `id` (or root) would live in. */
export function insertScopeFor(blocks: ReportBlock[], id: string | null): ReportCollection | null {
  if (!id) return null;
  const f = findBlock(blocks, id);
  if (!f) return null;
  // A repeat's children live in its collection; every other block inserts as a
  // SIBLING, so the scope is its parent's (tables are leaves — never descend).
  if (f.block.type === 'repeat') return f.block.collection || null;
  return parentCollectionOf(blocks, id) || null;
}

/** True when the block lives inside a columns block's column (columns can't nest). */
export function insideColumnsBlock(blocks: ReportBlock[], id: string): boolean {
  for (const b of blocks) {
    if (b.type === 'columns' && b.cols) {
      if (b.cols.some(c => (c.blocks || []).some(x => x.id === id))) return true;
      for (const c of b.cols) {
        if (insideColumnsBlock(c.blocks || [], id)) return true;
      }
    }
    if (b.children?.some(c => c.id === id)) return insideColumnsBlock(b.children, id);
    if (b.children?.length && insideColumnsBlock(b.children, id)) return true;
  }
  return false;
}

/** The day-scoped grid blocks (items 111/112/159) — valid only inside a
 *  Repeat over Days (any `days` context through the collection→scope map). */
export const DAY_GRID_BLOCK_TYPES = new Set<ReportBlock['type']>(['callTimes', 'crewTable', 'precalls']);

export function isDayGridBlock(type: ReportBlock['type']): boolean {
  return DAY_GRID_BLOCK_TYPES.has(type);
}

/**
 * Ids → type of every day-grid block (items 111/112/159) sitting OUTSIDE a days
 * context in a block list — the COMMIT-time invariant for drags/moves (palette
 * inserts use `blockAllowedIn`; a drag of an EXISTING grid out of the days
 * repeat must be refused too). Ancestor collections follow `insertScopeFor`:
 * a repeat supplies its collection to its children, columns pass the ambient
 * context through. Empty = valid.
 */
export function dayGridOffenders(blocks: ReportBlock[], parentCollection?: ReportCollection): Map<string, ReportBlock['type']> {
  const out = new Map<string, ReportBlock['type']>();
  for (const b of blocks) {
    if (isDayGridBlock(b.type) && fieldScopeFor(parentCollection) !== 'days') out.set(b.id, b.type);
    if (b.children?.length) {
      for (const [id, type] of dayGridOffenders(b.children, b.collection || parentCollection)) out.set(id, type);
    }
    if (b.type === 'columns' && b.cols) {
      for (const col of b.cols) {
        for (const [id, type] of dayGridOffenders(col.blocks || [], parentCollection)) out.set(id, type);
      }
    }
  }
  return out;
}

/** `budgetTable` is project-wide: it must never repeat per item. The commit
 *  safety net behind drags/moves (the insert paths keep the palette enabled
 *  and explain the rule). */
export function budgetTableOffenders(blocks: ReportBlock[], inRepeat = false): Map<string, ReportBlock['type']> {
  const out = new Map<string, ReportBlock['type']>();
  for (const b of blocks) {
    if (b.type === 'budgetTable' && inRepeat) out.set(b.id, b.type);
    const childInRepeat = inRepeat || b.type === 'repeat' || b.type === 'relative';
    if (b.children?.length) {
      for (const [id, type] of budgetTableOffenders(b.children, childInRepeat)) out.set(id, type);
    }
    if (b.type === 'columns' && b.cols) {
      for (const col of b.cols) {
        for (const [id, type] of budgetTableOffenders(col.blocks || [], inRepeat)) out.set(id, type);
      }
    }
  }
  return out;
}

/** Placement context beyond the collection scope. */
export interface BlockPlacementOptions {
  /** Editing the per-day call-sheet zone (roadmap 212): day-grid blocks live
   *  only at TEMPLATE level (the day page renders them live there); the zone
   *  renders them read-only, and a second/nested zone would duplicate the
   *  day's content. */
  callSheetZone?: boolean;
}

/** Whether a block type can be placed in the given context. The palette keeps
 *  EVERY block enabled — a disallowed drop/click explains where the block can
 *  go (`blockPlacementHint`) instead of silently disabling the palette item. */
export function blockAllowedIn(
  type: ReportBlock['type'],
  insertScope?: ReportCollection | null,
  insideColumns?: boolean,
  opts?: BlockPlacementOptions,
): boolean {
  // Columns can't nest inside a columns block's column.
  if (type === 'columns' && insideColumns) return false;
  // Advance needs a current item — only inside a repeat/relative context.
  if (type === 'relative' && !insertScope) return false;
  // Day-scoped grids (items 111/112/159) only make sense inside a days repeat —
  // any day context (days, daysOfCast) through the ONE collection→scope map.
  if (isDayGridBlock(type) && fieldScopeFor(insertScope) !== 'days') return false;
  // The budget table is project-wide (phase 1 modes), never per-day.
  if (type === 'budgetTable' && fieldScopeFor(insertScope) === 'days') return false;
  if (opts?.callSheetZone) {
    // The zone is day-scoped content: a grid/budget block there would render read-only.
    if (isDayGridBlock(type) || type === 'budgetTable') return false;
    // One zone per design — nesting another would duplicate the day's page.
    if (type === 'callSheetEdit') return false;
  }
  return true;
}

/** Where a disallowed block type is allowed (dialog message). */
export function blockPlacementHint(type: ReportBlock['type'], opts?: BlockPlacementOptions): string {
  if (type === 'columns') return 'Columns can’t be nested inside another Columns block — drop it outside the columns.';
  if (type === 'relative') return 'Advance needs a repeating block — put it inside a Repeat (or another Advance).';
  if (opts?.callSheetZone && isDayGridBlock(type)) {
    return 'This block only works as a template block — add it in Design → Reports Designer, inside the Days repeat. In the per-day edit zone it would render read-only.';
  }
  if (opts?.callSheetZone && type === 'budgetTable') {
    return 'The Budget Table prints the project budget, not a day — add it in Design → Reports Designer at template level.';
  }
  if (opts?.callSheetZone && type === 'callSheetEdit') {
    return 'A call sheet has one edit zone — edit the existing zone’s blocks instead.';
  }
  if (isDayGridBlock(type)) return 'This block only works inside a Repeat over Days.';
  if (type === 'budgetTable') return 'The Budget Table prints the whole project budget — put it at top level (or inside Columns), not inside a Repeat.';
  return 'This block isn’t allowed here.';
}

/**
 * Notion-style wrap: replaces `targetId` with a 2-column columns block
 * containing `[dropped, target]` (side 'left') or `[target, dropped]`
 * (side 'right'). If `moveId` is given, that block is removed from its
 * original location first (drag of an existing block).
 */
export function wrapWithColumns(
  blocks: ReportBlock[],
  targetId: string,
  dropped: ReportBlock,
  side: 'left' | 'right',
  moveId?: string,
): ReportBlock[] {
  if (moveId === targetId) return blocks;
  let next = blocks;
  if (moveId) {
    next = removeBlock(blocks, moveId);
    if (findBlock(next, targetId) === null) return blocks;
  }
  const f = findBlock(next, targetId);
  if (!f) return blocks;
  const target = f.block;
  const colsBlock: ReportBlock = {
    id: blockId(),
    type: 'columns',
    cols: side === 'left'
      ? [
          { id: blockId(), width: 50, blocks: [cloneBlock(dropped)] },
          { id: blockId(), width: 50, blocks: [cloneBlock(target)] },
        ]
      : [
          { id: blockId(), width: 50, blocks: [cloneBlock(target)] },
          { id: blockId(), width: 50, blocks: [cloneBlock(dropped)] },
        ],
  };
  if (f.parent === null) return next.map(b => (b.id === targetId ? colsBlock : b));
  const owner = listOwnerOf(next, targetId);
  if (!owner) return next;
  return updateList(next, owner, f.parent.map(b => (b.id === targetId ? colsBlock : b)));
}

export { generateUUID };
