import type { ReportCollection } from '../types';
import type { ReportCtx } from './reportData';
import { resolveCollection } from './reportData';
import type { ReportFieldDef } from './reportFields';
import { fieldValueSafe } from './reportLookup';
import { formatMoney, currencySymbolOf } from './budget/format';
import { formatDuration } from './utils';

/**
 * RM-361 Wave 6 — reusable report summaries (Sum / Count) over reported
 * collections, a table's filtered rows or the current reported day.
 *
 * One typed evaluator for tokens and table footers. It reads raw numeric
 * values (`getNumeric`) from the field registry — never formatted strings —
 * and never resolves tokens recursively, so it cannot form a cycle.
 */

export const SUMMARY_TOKEN_PREFIX = 'summary.';
const MAX_TOKEN_LENGTH = 4096;

export type SummaryOp = 'sum' | 'count';
export type SummaryScope =
  | { kind: 'parentRows' }
  | {
      kind: 'collection';
      collection: ReportCollection;
      category?: string;
      filter?: { field: string; values: string[] };
    };

export interface ReportSummary {
  op: SummaryOp;
  field?: string;
  scope: SummaryScope;
}

export interface SummaryResult {
  text: string;
  value: number | null;
  known: number;
  unpriced: number;
  incomplete?: number;
}

/** Fields get these from the field registry (other agent lands the types). */
type NumericFieldDef = ReportFieldDef & {
  numeric?: 'minutes' | 'cents' | 'number';
  getNumeric?: (ctx: ReportCtx, item: any, aux?: any) => number | null;
  getCurrency?: (ctx: ReportCtx, item: any, aux?: any) => string | undefined;
  summaryExcluded?: (ctx: ReportCtx, item: any, aux?: any) => boolean;
  summaryUnpriced?: (ctx: ReportCtx, item: any, aux?: any) => number;
  summaryIncomplete?: (ctx: ReportCtx, item: any, aux?: any) => number;
};

/** Only historical reported collections can be summarised. */
export const REPORTED_SUMMARY_COLLECTIONS: ReadonlySet<string> = new Set([
  'reportedDays', 'reportedCrew', 'reportedCast', 'reportedResources',
  'reportedBreaks', 'reportedDepartments', 'reportedExceptions',
]);

const CHILD_REPORTED_COLLECTIONS: ReadonlySet<string> = new Set([
  'reportedCrew', 'reportedCast', 'reportedResources',
  'reportedBreaks', 'reportedDepartments', 'reportedExceptions',
]);

const ERROR_VALUE: SummaryResult = { text: '#VALUE!', value: null, known: 0, unpriced: 0 };
const ERROR_REF: SummaryResult = { text: '#REF!', value: null, known: 0, unpriced: 0 };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Validate + normalise an untrusted descriptor. Returns null on anything
 *  malformed (unknown op/collection, bad filter, missing Sum field). */
export function normalizeReportSummary(raw: unknown): ReportSummary | null {
  if (!isPlainObject(raw)) return null;
  if (raw.op !== 'sum' && raw.op !== 'count') return null;
  const op = raw.op;
  let field: string | undefined;
  if (op === 'sum') {
    if (typeof raw.field !== 'string' || !raw.field.trim()) return null;
    field = raw.field.trim();
  } else if (typeof raw.field === 'string' && raw.field.trim()) {
    // Count counts rows; a field is not meaningful and is dropped.
    field = undefined;
  }
  const s = raw.scope;
  if (!isPlainObject(s)) return null;
  if (s.kind === 'parentRows') return { op, ...(field ? { field } : {}), scope: { kind: 'parentRows' } };
  if (s.kind !== 'collection') return null;
  if (typeof s.collection !== 'string' || !REPORTED_SUMMARY_COLLECTIONS.has(s.collection)) return null;
  const scope: SummaryScope = {
    kind: 'collection',
    collection: s.collection as ReportCollection,
  };
  if (typeof s.category === 'string' && s.category.trim()) scope.category = s.category.trim();
  if (s.filter !== undefined) {
    if (!isPlainObject(s.filter)) return null;
    if (typeof s.filter.field !== 'string' || !s.filter.field.trim()) return null;
    if (!Array.isArray(s.filter.values) || !s.filter.values.every(v => typeof v === 'string')) return null;
    scope.filter = { field: s.filter.field.trim(), values: [...s.filter.values] };
  }
  return { op, ...(field ? { field } : {}), scope };
}

/** Canonical `{{summary.<encoded>}}` token for a descriptor. Throws when the
 *  descriptor is invalid so the picker never stores a broken reference. */
export function composeSummaryToken(spec: ReportSummary): string {
  const normalized = normalizeReportSummary(spec);
  if (!normalized) throw new Error('Invalid report summary');
  return `${SUMMARY_TOKEN_PREFIX}${encodeURIComponent(JSON.stringify(normalized))}`;
}

/** Parse a summary token body (without `{{ }}`). Null for non-summary tokens
 *  and for malformed/unknown descriptors — never evaluates stored text. */
export function parseSummaryToken(raw: string): ReportSummary | null {
  if (typeof raw !== 'string' || !raw.startsWith(SUMMARY_TOKEN_PREFIX)) return null;
  if (raw.length > MAX_TOKEN_LENGTH) return null;
  const encoded = raw.slice(SUMMARY_TOKEN_PREFIX.length);
  if (!encoded) return null;
  try {
    return normalizeReportSummary(JSON.parse(decodeURIComponent(encoded)));
  } catch {
    return null;
  }
}

function isReportedDayItem(item: any): boolean {
  return !!item && typeof item === 'object'
    && !!item.report && typeof item.report === 'object'
    && typeof item.label === 'string';
}

function sumResult(spec: ReportSummary, fieldMap: Record<string, ReportFieldDef>, ctx: ReportCtx, rows: any[]): SummaryResult {
  if (!spec.field) return ERROR_VALUE;
  const def = fieldMap[spec.field] as NumericFieldDef | undefined;
  if (!def || typeof def.getNumeric !== 'function' || !def.numeric) return ERROR_VALUE;
  const unit = def.numeric;
  if (unit !== 'minutes' && unit !== 'cents' && unit !== 'number') return ERROR_VALUE;

  let total = 0;
  let known = 0;
  let unpriced = 0;
  let incomplete = 0;
  const currencies = new Set<string>();
  for (const row of rows) {
    try {
      if (def.summaryExcluded?.(ctx, row, undefined)) continue;
    } catch {
      // A broken exclusion check must not crash the summary; treat normally.
    }
    let extraUnpriced = 0;
    let extraIncomplete = 0;
    try {
      const n = def.summaryUnpriced?.(ctx, row, undefined);
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) extraUnpriced = Math.floor(n);
    } catch {
      extraUnpriced = 0;
    }
    try {
      const n = def.summaryIncomplete?.(ctx, row, undefined);
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) extraIncomplete = Math.floor(n);
    } catch {
      extraIncomplete = 0;
    }
    let value: number | null = null;
    try {
      value = def.getNumeric(ctx, row, undefined);
    } catch {
      value = null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      unpriced += 1;
      continue;
    }
    known += 1;
    total += value;
    unpriced += extraUnpriced;
    incomplete += extraIncomplete;
    if (unit === 'cents') {
      let currency: string | undefined;
      try {
        currency = def.getCurrency?.(ctx, row, undefined);
      } catch {
        currency = undefined;
      }
      const code = (currency || ctx.project?.budget?.settings?.currency || 'USD').trim().toUpperCase();
      currencies.add(code);
    }
  }
  if (unit === 'cents' && currencies.size > 1) {
    return { text: 'Mixed currencies', value: null, known: 0, unpriced: 0 };
  }
  if (known === 0 && unpriced === 0) {
    // No contributing rows (or every row excluded, e.g. covered duplicates):
    // never present an empty selection as a confident zero amount.
    return { text: '—', value: null, known: 0, unpriced: 0, ...(incomplete > 0 ? { incomplete } : {}) };
  }
  if (known === 0 && unpriced > 0) {
    return { text: 'Unpriced', value: null, known: 0, unpriced, ...(incomplete > 0 ? { incomplete } : {}) };
  }
  const currency = [...currencies][0];
  let formatted: string;
  if (unit === 'minutes') formatted = formatDuration(total);
  else if (unit === 'cents') {
    const code = currency || ctx.project?.budget?.settings?.currency || 'USD';
    const symbol = currencySymbolOf(code, ctx.project?.budget?.currencies || [], code);
    const settings = ctx.project?.budget?.settings;
    formatted = formatMoney(total, { ...(settings || {}), currency: code, currencySymbol: symbol }, { decimals: 2, symbol });
  } else formatted = String(total);
  const notes: string[] = [];
  if (unpriced > 0) notes.push(`${unpriced} unpriced`);
  if (incomplete > 0) notes.push(`${incomplete} incomplete`);
  const text = notes.length ? `${formatted} known · ${notes.join(' · ')}` : formatted;
  return { text, value: total, known, unpriced, ...(incomplete > 0 ? { incomplete } : {}) };
}

/** Evaluate one summary against reported rows only. `parentRows` backs the
 *  `parentRows` scope (a table footer's filtered rows). `parentItem` is the
 *  current reported day for child collections. Formatted strings are never
 *  parsed, and no token content is evaluated as code. */
export function evalReportSummary(
  ctx: ReportCtx,
  fieldMap: Record<string, ReportFieldDef>,
  spec: ReportSummary,
  parentRows?: any[],
  parentItem?: any,
): SummaryResult {
  const normalized = normalizeReportSummary(spec);
  if (!normalized) return ERROR_VALUE;
  let rows: any[];
  if (normalized.scope.kind === 'parentRows') {
    if (!Array.isArray(parentRows)) return ERROR_REF;
    rows = parentRows;
  } else {
    const scope = normalized.scope;
    if (!REPORTED_SUMMARY_COLLECTIONS.has(scope.collection)) return ERROR_VALUE;
    if (CHILD_REPORTED_COLLECTIONS.has(scope.collection) && !isReportedDayItem(parentItem)) return ERROR_REF;
    rows = resolveCollection(ctx, scope.collection, scope.category, parentItem, undefined);
    if (scope.filter && scope.filter.values.length > 0) {
      const { field, values } = scope.filter;
      const departmentFilter = field === 'department' || field === 'dept';
      const def = fieldMap[field];
      if (!def && !departmentFilter) return ERROR_VALUE;
      rows = rows.filter(row => {
        let raw: unknown;
        if (def) {
          try {
            raw = fieldValueSafe(def, ctx, row, undefined);
          } catch {
            raw = '';
          }
        } else {
          raw = row?.dept ?? row?.department ?? '';
        }
        const text = raw == null ? '' : String(raw);
        if (departmentFilter) {
          const needle = text.trim().toLowerCase();
          return values.some(v => v.trim().toLowerCase() === needle);
        }
        return values.includes(text);
      });
    }
  }
  if (normalized.op === 'count') {
    const count = rows.length;
    return { text: String(count), value: count, known: count, unpriced: 0 };
  }
  return sumResult(normalized, fieldMap, ctx, rows);
}
