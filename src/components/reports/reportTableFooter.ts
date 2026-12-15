import type { ReportBlock } from '../../types';
import type { ReportCtx, ReportCollectionItem } from '../../lib/reportData';
import type { ReportFieldDef } from '../../lib/reportFields';
import { evalReportSummary } from '../../lib/reportSummary';

// Collection-table summary footer (RM-361 Wave 6). The footer sits under the
// table's last pagination fragment and evaluates against the FULL filtered row
// set (before pagination) — never page subtotals.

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
