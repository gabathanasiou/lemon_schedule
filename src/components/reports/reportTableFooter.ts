import type { ReportBlock, ReportCollection } from '../../types';
import type { ReportCtx, ReportCollectionItem, ReportScopeFilter } from '../../lib/reportData';
import { applyItemFilter, filterItemsByScope, resolveCollectionItems } from '../../lib/reportData';
import { reportFieldValueByKey, type FieldAux, type ReportFieldDef } from '../../lib/reportFields';
import { evalReportSummary } from '../../lib/reportSummary';
import { tableItemCollection } from '../../lib/reportBlocks';

// Collection-table summary footer (RM-361 Wave 6). The footer sits under the
// table's last pagination fragment and evaluates against the FULL displayed row
// set (after itemFilter + skip-empty, before pagination) — never page subtotals.
// `resolveCollectionTableRows` is the ONE row-resolution pass shared by the
// renderer and the designer's footer preview so both agree on those rows.

export interface CollectionTableRows {
  itemCollection: ReportCollection;
  isPerItem: boolean;
  filtered: ReportCollectionItem[];
  shown: ReportCollectionItem[];
}

export function resolveCollectionTableRows(args: {
  block: ReportBlock;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  item?: ReportCollectionItem;
  parentCollection?: ReportCollection;
  parentCategory?: string;
  scopeFilter?: ReportScopeFilter;
  aux?: FieldAux;
  ancestors?: ReportCollectionItem[];
  onceTable?: boolean;
}): CollectionTableRows {
  const {
    block, ctx, fieldMap, item, parentCollection, parentCategory,
    scopeFilter, aux, ancestors, onceTable,
  } = args;
  const nested = !!parentCollection;
  const itemCollection = tableItemCollection(block, parentCollection);
  // Per-item only when the effective collection IS the parent item type
  // (crew parents, same-collection tables). An EXPLICIT different collection
  // under a contextual-less parent must resolve normally.
  const isPerItem = nested && itemCollection === parentCollection && !onceTable;
  // Element tables filter by element category; location tables by location
  // type (the flat DB's `block.category`). Same key, two registries.
  const categoryFilter = itemCollection === 'elements' || itemCollection === 'elementsOfScene' || itemCollection === 'locations'
    ? block.category
    : undefined;
  const items = isPerItem
    ? (item ? [item] : [])
    : (resolveCollectionItems(ctx, itemCollection, categoryFilter, item, parentCategory, block, ancestors) as ReportCollectionItem[]);
  // Per-item rows were already scoped by the parent repeat — the print
  // inclusion list must not re-filter the one-item array by position.
  const scoped = isPerItem ? items : filterItemsByScope(items, itemCollection, itemCollection === 'elements' ? block.category : undefined, scopeFilter);
  // Table rows are ITEMS of the iterating block, not the block's own item: a
  // category row's Element List narrows to the block's Lego scene scope.
  const scopeAux = aux ? { ...aux, outerSceneScope: aux.sceneScope } : aux;
  const filtered = applyItemFilter(scoped, block.itemFilter, (it, field) => String(reportFieldValueByKey(ctx, fieldMap, field, it, scopeAux) ?? ''));
  const attributes = block.columns || [];
  const skipCols = attributes.some(c => c.skipEmpty);
  const shown = (block.skipEmptyRows || skipCols)
    ? filtered.filter((it: any) => attributes.every(c => {
      const def = fieldMap[c.field];
      if (def?.scope === 'document') return true;
      if (!c.skipEmpty && !block.skipEmptyRows) return true;
      // Same row aux the cell will render with — a scoped list must be
      // skipped exactly when the scoped VALUE is empty (roadmap 380).
      return reportFieldValueByKey(ctx, fieldMap, c.field, it, scopeAux).trim() !== '';
    }))
    : filtered;
  return { itemCollection, isPerItem, filtered, shown };
}

/** Footer cells resolved to display strings, aligned with the table columns. */
export function resolveTableFooterCells(
  block: ReportBlock,
  ctx: ReportCtx,
  fieldMap: Record<string, ReportFieldDef>,
  filteredRows: ReportCollectionItem[],
  parentItem?: ReportCollectionItem,
): string[] | null {
  if (block.custom || (block.axis ?? 'columns') !== 'columns') return null;
  const cells = block.summaryFooter?.cells;
  if (!Array.isArray(cells) || cells.length === 0) return null;
  const attributes = block.columns || [];
  if (attributes.length === 0) return null;
  return attributes.map((_, ci) => {
    const cell = cells[ci];
    if (cell == null) return '';
    if (typeof cell === 'string') return cell;
    return evalReportSummary(ctx, fieldMap, cell, filteredRows, parentItem).text;
  });
}

/** Whether the table should show a footer row at all. */
export function hasTableFooter(block: ReportBlock): boolean {
  if (block.custom || (block.axis ?? 'columns') !== 'columns') return false;
  const cells = block.summaryFooter?.cells;
  return Array.isArray(cells) && cells.length > 0 && (block.columns || []).length > 0;
}
