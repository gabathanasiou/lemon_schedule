import { clipboardWrite } from './utils';

/**
 * Whole-table copy projection (roadmap 403) — ONE pure model shared by every
 * Glide grid (`InlineGlideTable`, `GlideGridShell`, `BreakdownTabGlide`,
 * Element Manager) and the Crew/Locations manager workspace
 * (`DatabaseManagerWorkspace`).
 *
 * Distinct from range selection copy (Cmd/Ctrl+C), which stays a plain TSV
 * block of the selected cells with no headers. Here:
 *  - `view` copies the heading + data cells of the CURRENT view columns in
 *    their current order (personal layout visibility/order included), for the
 *    rows the host supplies (filtered + sorted, including virtualised ones —
 *    nothing reads the DOM/canvas);
 *  - `all` copies every permitted data column (including columns hidden by the
 *    personal layout), in the same row scope.
 *
 * Synthetic/action lanes (`actions`, `info`, `disclosure`, row markers) and
 * restricted columns are never copied; phantom/add rows are skipped. Values
 * come straight from the caller's raw data (IDs, numeric strings, multiline
 * text), never from formatted cell display text.
 */

export type TableCopyScope = 'view' | 'all';
export type TableCopyValue = string | number | null | undefined;

export interface TableCopyColumn {
  key: string;
  label: string;
}

export interface TableCopyInput<Row> {
  /** Rows in current view order (already filtered/sorted by the host). */
  rows: readonly Row[];
  /** Columns visible in the current view, in current view order. */
  viewColumns: readonly TableCopyColumn[];
  /** Every permitted data column in effective order, including hidden ones. */
  allColumns?: readonly TableCopyColumn[];
  /** Raw cell accessor — return unformatted stored data. `rowIndex` is the
   *  row's index in `rows` (for hosts that resolve computed cell fallbacks). */
  getValue: (row: Row, columnKey: string, rowIndex: number) => TableCopyValue;
  /** Extra column keys to treat as synthetic/action lanes. */
  syntheticKeys?: readonly string[];
  /** Columns the current user may not read (permissions/restricted data). */
  isRestrictedColumn?: (key: string) => boolean;
  /** Skip trailing add/phantom rows. */
  isPhantomRow?: (row: Row, index: number) => boolean;
  /** Filter disclosure only — rows are never re-filtered here. */
  filtered?: boolean;
  /** Total rows before the active filter (label disclosure). */
  totalRowCount?: number;
  /** Rows omitted by collapsed bands/groups in the current view (label
   *  disclosure — they are already absent from `rows`). */
  hiddenByCollapse?: number;
  /** Category/record focus label when the host row list is narrowed to one
   *  category (e.g. "1000 ATL"). */
  focusLabel?: string;
  /** Total rows in the unfocused sheet, to disclose the focus scope. */
  focusTotalRowCount?: number;
}

/** Column keys that are action/structural lanes, never data (row actions,
 *  trailing (i), budget band disclosure, row markers/selection). */
export const SYNTHETIC_TABLE_COLUMN_KEYS: ReadonlySet<string> = new Set([
  'actions',
  'info',
  'disclosure',
  '__actions',
  '__info',
  '__disclosure',
  'rowMarker',
  '__rowMarker',
  'marker',
  'select',
  'addRow',
  '__add',
]);

function isSyntheticKey(key: string, extra?: readonly string[]): boolean {
  if (!key) return true;
  if (SYNTHETIC_TABLE_COLUMN_KEYS.has(key)) return true;
  return !!extra?.includes(key);
}

/** Resolve the copyable columns for a scope (deduped, synthetic/restricted
 *  excluded, order preserved). Pure — also used for menu counts. */
export function resolveTableCopyColumns<Row>(
  input: Pick<TableCopyInput<Row>, 'viewColumns' | 'allColumns' | 'syntheticKeys' | 'isRestrictedColumn'>,
  scope: TableCopyScope,
): TableCopyColumn[] {
  const source = scope === 'all' ? (input.allColumns ?? input.viewColumns) : input.viewColumns;
  const seen = new Set<string>();
  const out: TableCopyColumn[] = [];
  for (const col of source) {
    if (!col || !col.key) continue;
    if (isSyntheticKey(col.key, input.syntheticKeys)) continue;
    if (input.isRestrictedColumn?.(col.key)) continue;
    if (seen.has(col.key)) continue;
    seen.add(col.key);
    out.push({ key: col.key, label: col.label });
  }
  return out;
}

/** Count copyable rows (phantom/add rows excluded). */
export function countTableCopyRows<Row>(
  rows: readonly Row[],
  isPhantomRow?: (row: Row, index: number) => boolean,
): number {
  if (!isPhantomRow) return rows.length;
  let n = 0;
  for (let i = 0; i < rows.length; i++) {
    if (!isPhantomRow(rows[i], i)) n++;
  }
  return n;
}

export interface TableCopySummary {
  rowCount: number;
  viewColumnCount: number;
  allColumnCount: number;
  hiddenColumnCount: number;
  filtered: boolean;
  totalRowCount?: number;
  hiddenByCollapse?: number;
  focusLabel?: string;
  focusTotalRowCount?: number;
  viewLabel: string;
  allLabel: string;
}

/** Cheap menu/summary data (no cell projection) — labels disclose filter,
 *  collapse and category-focus scope, row count, column count and hidden
 *  column count. */
export function summarizeTableCopy<Row>(input: TableCopyInput<Row>): TableCopySummary {
  const viewColumns = resolveTableCopyColumns(input, 'view');
  const allColumns = resolveTableCopyColumns(input, 'all');
  const viewKeys = new Set(viewColumns.map(c => c.key));
  const hiddenColumnCount = allColumns.filter(c => !viewKeys.has(c.key)).length;
  const rowCount = countTableCopyRows(input.rows, input.isPhantomRow);
  const filtered = !!input.filtered;
  const totalRowCount = input.totalRowCount;
  const hiddenByCollapse = input.hiddenByCollapse && input.hiddenByCollapse > 0 ? input.hiddenByCollapse : undefined;
  const focusLabel = input.focusLabel?.trim() || undefined;
  const focusTotalRowCount = input.focusTotalRowCount;
  const base = {
    rowCount,
    viewColumnCount: viewColumns.length,
    allColumnCount: allColumns.length,
    hiddenColumnCount,
    filtered,
    ...(totalRowCount !== undefined ? { totalRowCount } : {}),
    ...(hiddenByCollapse !== undefined ? { hiddenByCollapse } : {}),
    ...(focusLabel !== undefined ? { focusLabel } : {}),
    ...(focusTotalRowCount !== undefined ? { focusTotalRowCount } : {}),
  };
  return {
    ...base,
    viewLabel: formatCopyTableLabel('view', base),
    allLabel: formatCopyTableLabel('all', base),
  };
}

export interface CopyTableLabelInput {
  rowCount: number;
  viewColumnCount: number;
  allColumnCount: number;
  hiddenColumnCount: number;
  filtered?: boolean;
  totalRowCount?: number;
  hiddenByCollapse?: number;
  focusLabel?: string;
  focusTotalRowCount?: number;
}

/** Explicit scope labels for the Copy table menu entries. */
export function formatCopyTableLabel(scope: TableCopyScope, input: CopyTableLabelInput): string {
  const singular = input.rowCount === 1 && (input.totalRowCount === undefined || input.totalRowCount === 1);
  const rowWord = singular ? 'row' : 'rows';
  const hidden = input.hiddenByCollapse && input.hiddenByCollapse > 0 ? input.hiddenByCollapse : 0;
  const focus = input.focusLabel?.trim() || '';
  const extraScope = hidden > 0 || !!focus;
  let rowPhrase: string;
  if (!extraScope) {
    rowPhrase = input.filtered
      ? (input.totalRowCount !== undefined
        ? `${input.rowCount} of ${input.totalRowCount} filtered ${rowWord}`
        : `${input.rowCount} filtered ${rowWord}`)
      : `${input.rowCount} ${rowWord}`;
  } else if (hidden > 0) {
    rowPhrase = input.filtered
      ? (input.totalRowCount !== undefined
        ? `${input.rowCount} ${rowWord} copied (${input.rowCount + hidden} of ${input.totalRowCount} rows match filter, ${hidden} hidden in collapsed bands)`
        : `${input.rowCount} ${rowWord} copied (${input.rowCount + hidden} filtered, ${hidden} hidden in collapsed bands)`)
      : `${input.rowCount} ${rowWord} copied, ${hidden} hidden in collapsed bands`;
  } else {
    rowPhrase = input.filtered
      ? (input.totalRowCount !== undefined
        ? `${input.rowCount} of ${input.totalRowCount} filtered ${rowWord}`
        : `${input.rowCount} filtered ${rowWord}`)
      : `${input.rowCount} ${rowWord}`;
  }
  if (focus) {
    const focusCount = input.totalRowCount ?? input.rowCount + hidden;
    rowPhrase += input.focusTotalRowCount !== undefined
      ? ` · category focus: ${focus} (${focusCount} of ${input.focusTotalRowCount} rows)`
      : ` · category focus: ${focus}`;
  }
  if (scope === 'view') {
    const colWord = input.viewColumnCount === 1 ? 'column' : 'columns';
    return `Copy table (current view) — ${rowPhrase}, ${input.viewColumnCount} ${colWord}`;
  }
  const colWord = input.allColumnCount === 1 ? 'column' : 'columns';
  const hiddenCols = input.hiddenColumnCount > 0
    ? ` (${input.hiddenColumnCount} hidden in view)`
    : '';
  return `Copy all data columns — ${rowPhrase}, ${input.allColumnCount} ${colWord}${hiddenCols}`;
}

/** Compact trailing disclosure for menu rows (row/filter/collapse/focus scope
 *  + column/hidden counts) — the full sentence lives in
 *  `formatCopyTableLabel` (title). */
export function copyTableTrailing(
  scope: TableCopyScope,
  input: Pick<CopyTableLabelInput, 'rowCount' | 'viewColumnCount' | 'allColumnCount' | 'hiddenColumnCount' | 'filtered' | 'totalRowCount' | 'hiddenByCollapse' | 'focusLabel' | 'focusTotalRowCount'>,
): string {
  const hidden = input.hiddenByCollapse && input.hiddenByCollapse > 0 ? input.hiddenByCollapse : 0;
  const focus = input.focusLabel?.trim() || '';
  let rowPhrase: string;
  if (hidden > 0 && input.filtered && input.totalRowCount !== undefined) {
    rowPhrase = `${input.rowCount + hidden} of ${input.totalRowCount} filtered · ${hidden} collapsed`;
  } else if (hidden > 0) {
    rowPhrase = `${input.rowCount} ${input.rowCount === 1 ? 'row' : 'rows'} · ${hidden} collapsed`;
  } else {
    rowPhrase = input.filtered
      ? (input.totalRowCount !== undefined
        ? `${input.rowCount} of ${input.totalRowCount} filtered`
        : `${input.rowCount} filtered`)
      : `${input.rowCount} ${input.rowCount === 1 ? 'row' : 'rows'}`;
  }
  if (focus) rowPhrase += ` · focus ${focus}`;
  if (scope === 'view') {
    const cols = input.viewColumnCount === 1 ? 'col' : 'cols';
    return `${rowPhrase} · ${input.viewColumnCount} ${cols}`;
  }
  const cols = input.allColumnCount === 1 ? 'col' : 'cols';
  const hiddenCols = input.hiddenColumnCount > 0 ? ` · ${input.hiddenColumnCount} hidden` : '';
  return `${rowPhrase} · ${input.allColumnCount} ${cols}${hiddenCols}`;
}

function cellText(value: TableCopyValue): string {
  if (value == null) return '';
  return typeof value === 'string' ? value : String(value);
}

export interface TableCopyModel {
  scope: TableCopyScope;
  headers: string[];
  /** Cell text rows (raw values as strings). */
  rows: string[][];
  rowCount: number;
  columnCount: number;
  hiddenColumnCount: number;
  filtered: boolean;
  totalRowCount?: number;
  hiddenByCollapse?: number;
  focusLabel?: string;
  focusTotalRowCount?: number;
  /** RFC-4180-style TSV clipboard text with headers. */
  tsv: string;
  /** HTML `<table>` clipboard flavor. */
  html: string;
}

/** Project the table into headers + raw cell text for one scope. */
export function buildTableCopyModel<Row>(
  input: TableCopyInput<Row>,
  scope: TableCopyScope,
): TableCopyModel {
  const viewColumns = resolveTableCopyColumns(input, 'view');
  const allResolved = resolveTableCopyColumns(input, 'all');
  const columns = scope === 'all' ? allResolved : viewColumns;
  const viewKeys = new Set(viewColumns.map(c => c.key));
  const hiddenColumnCount = allResolved.filter(c => !viewKeys.has(c.key)).length;
  const headers = columns.map(c => c.label);
  const rows: string[][] = [];
  for (let i = 0; i < input.rows.length; i++) {
    const row = input.rows[i];
    if (input.isPhantomRow?.(row, i)) continue;
    rows.push(columns.map(col => cellText(input.getValue(row, col.key, i))));
  }
  const filtered = !!input.filtered;
  const totalRowCount = input.totalRowCount;
  const hiddenByCollapse = input.hiddenByCollapse && input.hiddenByCollapse > 0 ? input.hiddenByCollapse : undefined;
  const focusLabel = input.focusLabel?.trim() || undefined;
  const focusTotalRowCount = input.focusTotalRowCount;
  return {
    scope,
    headers,
    rows,
    rowCount: rows.length,
    columnCount: columns.length,
    hiddenColumnCount,
    filtered,
    ...(totalRowCount !== undefined ? { totalRowCount } : {}),
    ...(hiddenByCollapse !== undefined ? { hiddenByCollapse } : {}),
    ...(focusLabel !== undefined ? { focusLabel } : {}),
    ...(focusTotalRowCount !== undefined ? { focusTotalRowCount } : {}),
    tsv: tableCopyToTSV(headers, rows),
    html: tableCopyToHTML(headers, rows),
  };
}

/** Escape one TSV field. Fields containing tab/CR/LF/quote are quoted with
 *  doubled quotes; everything else stays byte-for-byte raw (leading zeros,
 *  numeric strings, IDs and multiline text round-trip unchanged). */
export function escapeTableCopyField(value: string): string {
  if (/[\t\r\n"]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Plain-text TSV table with a header row (header always emitted, even for an
 *  empty table). */
export function tableCopyToTSV(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [headers.map(escapeTableCopyField).join('\t')];
  for (const row of rows) lines.push(row.map(escapeTableCopyField).join('\t'));
  return lines.join('\n');
}

export function escapeTableCopyHTML(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Leading-zero / numeric code (007, 01234): mark the HTML cell as text so
 *  spreadsheet importers keep the zeros instead of coercing a number. */
function isLeadingZeroCode(value: string): boolean {
  return /^[+-]?0\d/.test(value);
}

function htmlCell(tag: 'td' | 'th', value: string, opts?: { leadingZeroText?: boolean }): string {
  const styles: string[] = [];
  if (value.includes('\n')) styles.push('white-space:pre-wrap');
  if (opts?.leadingZeroText && isLeadingZeroCode(value)) styles.push("mso-number-format:'\\@'");
  const style = styles.length > 0 ? ` style="${styles.join(';')}"` : '';
  return `<${tag}${style}>${escapeTableCopyHTML(value)}</${tag}>`;
}

/** HTML table clipboard flavor (Excel / Numbers / Google Sheets). */
export function tableCopyToHTML(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const head = `<thead><tr>${headers.map(h => htmlCell('th', h)).join('')}</tr></thead>`;
  const body = rows
    .map(row => `<tr>${row.map(cell => htmlCell('td', cell, { leadingZeroText: true })).join('')}</tr>`)
    .join('');
  return `<table border="1" cellspacing="0" cellpadding="4">${head}<tbody>${body}</tbody></table>`;
}

/** Build a scope's model and write it to the clipboard (TSV + HTML flavor). */
export async function copyTableToClipboard<Row>(
  input: TableCopyInput<Row>,
  scope: TableCopyScope,
): Promise<TableCopyModel> {
  const model = buildTableCopyModel(input, scope);
  await clipboardWrite(model.tsv, { html: model.html });
  return model;
}
