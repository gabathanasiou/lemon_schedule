import type { FormulaBrowserEntryAction, FormulaCatalogEntry, FormulaTone } from '@gabriel/ui-kit';
import type { FormulaBookEntry, FormulaBookKind } from '../../lib/budget/formulaBook';
import { formatFormulaNumber } from '../../lib/budget/formulaEntry';

/**
 * Budget's formula reference content mapped onto the shared kit
 * `FormulaBrowserDialog` (`variant="book"`). The registry stays
 * `lib/budget/formulaBook.ts`; this module only builds the catalog entries
 * (rows, summaries, actions, copy text, guide/error rows) and the
 * showInsert/readOnly action policy. Rendering, search, categories, keyboard
 * navigation and the details pane belong to the kit.
 */

export type BookCategory = 'all' | 'functions' | 'globals' | 'schedule' | 'units' | 'references' | 'errors';
type ItemCategory = Exclude<BookCategory, 'all'>;

export const FORMULA_BOOK_ALL_LABEL = 'All';
export const FORMULA_BOOK_CATEGORY_ORDER: readonly ItemCategory[] = [
  'functions', 'globals', 'schedule', 'units', 'references', 'errors',
];
export const FORMULA_BOOK_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  functions: 'Functions',
  globals: 'Globals',
  schedule: 'Schedule',
  units: 'Units',
  references: 'References',
  errors: 'Errors',
};

const FORMULA_ERROR_FIXES: Record<string, string> = {
  '#REF!': 'Choose an existing line and property, or correct the symbol name.',
  '#CYCLE!': 'Formulas refer back to each other. Remove one reference from the loop.',
  '#DIV/0!': 'Change the number you’re dividing by. It can’t be zero.',
  '#VALUE!': 'Check brackets, commas, numbers and function argument counts. Qty and Mult must be 0 or more; Rate must be a valid amount.',
};

function formulaErrorFix(code: string | undefined): string | undefined {
  return code ? FORMULA_ERROR_FIXES[code] : undefined;
}

interface GuideRow {
  id: string;
  key: string;
  detail: string;
  example?: string;
  keywords?: string;
  referenceAction?: boolean;
}

const REFERENCE_GUIDE_ROWS: GuideRow[] = [
  {
    id: 'equals',
    key: '=',
    detail: 'Start a formula in Qty, Rate or Multiplier.',
    example: '=SHOOT_DAYS * 2',
    keywords: 'equals start formula begin expression',
  },
  {
    id: 'operators',
    key: '+ - * / ( )',
    detail: 'Use parentheses to group calculations and commas between arguments.',
    example: '=(SHOOT_DAYS + 2) * 1.5',
    keywords: 'operators arithmetic add subtract multiply divide brackets parentheses comma unary minus negative',
  },
  {
    id: 'reference-line',
    key: 'Reference another line',
    detail: 'Type @, choose a line, then select a property. Line formulas only.',
    example: '=@Camera hire.Rate * 2',
    keywords: 'reference another line @ =@ picker line property .Qty .Rate .Mult .Total',
    referenceAction: true,
  },
  {
    id: 'property-qty',
    key: '.Qty',
    detail: 'charged quantity',
    keywords: '@ @line.Qty @.Qty qty quantity charged',
  },
  {
    id: 'property-rate',
    key: '.Rate',
    detail: 'rate in the line’s currency',
    keywords: '@ @line.Rate @.Rate rate price currency',
  },
  {
    id: 'property-mult',
    key: '.Mult',
    detail: 'multiplier',
    keywords: '@ @line.Mult @.Mult mult multiplier x',
  },
  {
    id: 'property-total',
    key: '.Total',
    detail: 'line amount before fringes and currency conversion',
    keywords: '@ @line.Total @.Total total line amount before fringes fx currency conversion',
  },
  {
    id: 'grid-at',
    key: '@ in a Qty cell · =@ in a formula',
    detail: 'In a Qty cell, @ links a schedule source. In a formula field, =@ references another line.',
    keywords: '@ =@ qty grid cell schedule source link formula difference',
  },
];

const LIVE_SCHEDULE_KEYWORDS = 'LINK_QTY link_qty link qty live schedule quantity unavailable source pin formula charged';

function unitHoursSummary(entry: FormulaBookEntry): string {
  const match = /^(\d+(?:\.\d+)?)\s*h per/i.exec(entry.detail);
  if (match) return `${match[1]}h`;
  if (entry.error) return entry.error;
  return 'Unit';
}

function formatResult(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return formatFormulaNumber(value);
}

function categoryOfKind(kind: FormulaBookKind): ItemCategory {
  switch (kind) {
    case 'function': return 'functions';
    case 'project': return 'globals';
    case 'system': return 'schedule';
    case 'unit': return 'units';
    default: return 'references';
  }
}

interface BookItem {
  /** Stable row identity (`system:PREP_DAYS`, `context:LINK_QTY`, …). */
  id: string;
  category: ItemCategory;
  /** Monospace identifier shown in the list (`ROUND(…)`, `CREW`). */
  title: string;
  summary: string;
  summaryTone?: FormulaTone;
  detail: string;
  example?: string;
  /** Evaluated value / error / missing-date line in details. */
  result?: { text: string; tone: FormulaTone };
  entry?: FormulaBookEntry;
  action: FormulaBrowserEntryAction;
  copyText?: string;
  keywords?: string;
}

export interface FormulaBookCatalog {
  entries: FormulaCatalogEntry[];
  /** Original registry entry for each insertable catalog key. */
  sourceByKey: ReadonlyMap<string, FormulaBookEntry>;
}

/** True when the line context exposes the live `LINK_QTY` symbol (the static
 *  guide row then stays hidden). */
export function hasLinkQtyEntry(entries: readonly FormulaBookEntry[]): boolean {
  return entries.some(entry => entry.kind === 'context' && entry.key.toUpperCase() === 'LINK_QTY');
}

function buildBookItems(
  entries: readonly FormulaBookEntry[],
  hasLinkQty: boolean,
  hasReferenceLine: boolean,
): BookItem[] {
  const items: BookItem[] = [];
  for (const entry of entries) {
    const category = categoryOfKind(entry.kind);
    if (entry.kind === 'function') {
      items.push({
        id: `function:${entry.key}`,
        category,
        title: `${entry.key}(…)`,
        summary: entry.detail,
        detail: entry.detail,
        ...(entry.example ? { example: entry.example } : {}),
        entry,
        action: 'insert',
        copyText: entry.insert,
      });
      continue;
    }
    if (entry.kind === 'system' || entry.kind === 'project') {
      const err = entry.error ? formulaErrorFix(entry.error) : undefined;
      const result = entry.error
        ? { text: `Error ${entry.error}${err ? ` — ${err}` : ''}`, tone: 'error' as const }
        : entry.missing
          ? { text: 'Dates not set — value is 0', tone: 'warning' as const }
          : { text: `= ${formatResult(entry.value)}`, tone: 'normal' as const };
      items.push({
        id: `${entry.kind}:${entry.key}`,
        category,
        title: entry.key,
        summary: entry.error ? entry.error : entry.missing ? 'Dates not set' : formatResult(entry.value),
        summaryTone: entry.error ? 'error' : entry.missing ? 'warning' : 'normal',
        detail: entry.detail.replace(/\s*Error #\w+!\.?$/, '').replace(/\s*Calendar dates are not set; value is 0\.?$/, ''),
        result,
        entry,
        action: 'insert',
        copyText: entry.insert,
      });
      continue;
    }
    if (entry.kind === 'unit') {
      const result = entry.error
        ? { text: `Error ${entry.error}`, tone: 'error' as const }
        : undefined;
      items.push({
        id: `unit:${entry.label}`,
        category,
        title: entry.label,
        summary: entry.error ? entry.error : unitHoursSummary(entry),
        summaryTone: entry.error ? 'error' : 'normal',
        detail: entry.detail,
        ...(entry.example ? { example: entry.example } : {}),
        ...(result ? { result } : {}),
        entry,
        action: entry.unitType === 'time' && entry.unitHoursValid === true ? 'insert' : 'none',
        copyText: entry.insert,
      });
      continue;
    }
    // Context (LINK_QTY) and any line entries are line/formula references.
    const label = entry.kind === 'context' ? 'LINK_QTY' : entry.key;
    items.push({
      id: `${entry.kind}:${entry.key}`,
      category: 'references',
      title: label,
      summary: entry.kind === 'context'
        ? (entry.value !== undefined ? formatResult(entry.value) : 'Live')
        : (entry.kind === 'line' ? (entry.account || 'Line') : 'Reference'),
      detail: entry.kind === 'context'
        ? `${entry.detail} Different from the charged @line.Qty.`
        : entry.detail,
      ...(entry.error ? { result: { text: `Error ${entry.error}`, tone: 'error' as const } } : {}),
      entry,
      action: entry.kind === 'context' ? 'insert' : (hasReferenceLine ? 'reference-line' : 'copy'),
      copyText: entry.insert,
    });
  }

  for (const row of REFERENCE_GUIDE_ROWS) {
    items.push({
      id: `reference:${row.id}`,
      category: 'references',
      title: row.key,
      summary: '',
      detail: row.detail,
      ...(row.example ? { example: row.example } : {}),
      action: row.referenceAction ? 'reference-line' : 'copy',
      copyText: row.id === 'reference-line' ? '@' : row.id === 'grid-at' ? '@' : row.key,
      ...(row.keywords ? { keywords: row.keywords } : {}),
    });
  }
  if (!hasLinkQty) {
    items.push({
      id: 'reference:live-schedule',
      category: 'references',
      title: 'Live schedule quantity',
      summary: 'Unavailable',
      summaryTone: 'warning',
      detail: hasReferenceLine
        ? 'Link this line to the schedule to use its live count.'
        : 'Live schedule quantity is available only in linked line formulas.',
      action: 'copy',
      keywords: LIVE_SCHEDULE_KEYWORDS,
    });
  }
  for (const [code, detail] of Object.entries(FORMULA_ERROR_FIXES)) {
    items.push({
      id: `error:${code}`,
      category: 'errors',
      title: code,
      summary: '',
      detail,
      action: 'none',
      keywords: `error errors fix ${code} ${detail}`,
    });
  }
  return items;
}

/** Search-only fields the kit catalog schema has no column for (line id,
 *  account and current quantity) fold into `keywords`. */
function searchKeywords(item: BookItem): string | undefined {
  const extras = item.entry
    ? [
        item.entry.lineId,
        item.entry.account,
        typeof item.entry.qty === 'number' ? String(item.entry.qty) : '',
      ]
    : [];
  const joined = [item.keywords, ...extras].filter(Boolean).join(' ').trim();
  return joined || undefined;
}

function toCatalogEntry(item: BookItem): FormulaCatalogEntry {
  const keywords = searchKeywords(item);
  return {
    key: item.id,
    kind: item.entry?.kind ?? item.category,
    category: item.category,
    label: item.title,
    ...(item.entry?.insert ? { insert: item.entry.insert } : {}),
    detail: item.detail,
    ...(item.example ? { example: item.example } : {}),
    ...(keywords ? { keywords } : {}),
    summary: item.summary,
    summaryTone: item.summaryTone ?? 'normal',
    ...(item.result ? { result: item.result } : {}),
    action: item.action,
    ...(item.copyText ? { copyText: item.copyText } : {}),
  };
}

/**
 * Build the shared kit book catalog from Budget's formula registry plus the
 * reference guide / error rows. `hasReferenceLine` mirrors the old authoring
 * face (a host-supplied `onReferenceLine`), independent of `showInsert`.
 */
export function buildFormulaBookCatalog(
  entries: readonly FormulaBookEntry[],
  options: { hasReferenceLine?: boolean } = {},
): FormulaBookCatalog {
  const hasLinkQty = hasLinkQtyEntry(entries);
  const sourceByKey = new Map<string, FormulaBookEntry>();
  const catalog: FormulaCatalogEntry[] = [];
  for (const item of buildBookItems(entries, hasLinkQty, options.hasReferenceLine === true)) {
    if (item.entry) sourceByKey.set(item.id, item.entry);
    catalog.push(toCatalogEntry(item));
  }
  return { entries: catalog, sourceByKey };
}

/**
 * Budget's action policy on top of the kit's row actions:
 * - insert hosts: insert for source entries, `reference-line` only when the
 *   host offers `onReferenceLine`; copy-only rows stay inert.
 * - copy syntax hosts (`showInsert={false}`): copy exactly the rows that carry
 *   `copyText` (units/guide/line/context/function/global rows), never the
 *   static error rows or the unavailable live-schedule row.
 */
export function formulaBookEntryAction(
  entry: Pick<FormulaCatalogEntry, 'action' | 'copyText'>,
  options: { showInsert?: boolean; canReferenceLine?: boolean } = {},
): FormulaBrowserEntryAction {
  if (options.showInsert === false) return entry.copyText ? 'copy' : 'none';
  if (entry.action === 'insert') return 'insert';
  if (entry.action === 'reference-line') return options.canReferenceLine ? 'reference-line' : 'none';
  return 'none';
}
