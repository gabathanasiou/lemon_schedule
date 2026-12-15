import type { GridSelection } from '@glideapps/glide-data-grid';
import { SYNTHETIC_TABLE_COLUMN_KEYS, type TableCopyColumn } from './tableCopy';

/**
 * Pure view helpers for the Glide Breakdown (roadmap 413): row-marker vs
 * scene-number wording, unmistakable filter state, wrapped-description row
 * heights, contextual selection rows, whole-table copy columns and follow
 * fallback for hidden columns. No React / DOM / store imports.
 */

/** Always-visible legend explaining the left gutter numbers vs Scene #. */
export const BREAKDOWN_ROW_MARKER_LEGEND = 'Row # = sheet position · Scene # = scene number';

/** Legible name for one scene in confirmation/action copy — falls back to the
 *  sheet row position when the scene has no number. */
export function sceneReferenceLabel(scene: { sceneNumber?: string } | null | undefined, rowIndex: number): string {
  const number = String(scene?.sceneNumber ?? '').trim();
  return number ? `scene ${number}` : `row ${rowIndex + 1}`;
}

/** Accessible label for the in-cell Scene # details lane. */
export function openSceneDetailsActionLabel(
  scene: { sceneNumber?: string } | null | undefined,
  rowIndex: number,
): string {
  return `Open details for ${sceneReferenceLabel(scene, rowIndex)}`;
}

/** Accessible label for the toolbar/contextual delete action. */
export function deleteScenesActionLabel(rowCount: number): string {
  return rowCount > 1 ? `Delete ${rowCount} selected scenes` : 'Delete selected scene';
}

export interface BreakdownFilterCueInput {
  query: string;
  shown: number;
  total: number;
  hiddenColumns?: number;
}

export interface BreakdownFilterCue {
  active: boolean;
  query: string;
  shown: number;
  total: number;
  hiddenColumns: number;
  /** "12 of 176 scenes" when filtered, else "176 scenes". */
  rowSummary: string;
  /** Banner sentence when a filter is active; null otherwise. */
  banner: string | null;
  /** Compact status-bar summary (filter state + hidden column count). */
  status: string;
  clearLabel: string;
  empty: boolean;
}

/** One source of truth for the filter banner, count and hidden-column cue. */
export function describeBreakdownFilter(input: BreakdownFilterCueInput): BreakdownFilterCue {
  const query = String(input.query ?? '').trim();
  const active = query.length > 0;
  const shown = Math.max(0, Math.trunc(Number(input.shown) || 0));
  const total = Math.max(0, Math.trunc(Number(input.total) || 0));
  const hiddenColumns = Math.max(0, Math.trunc(Number(input.hiddenColumns) || 0));
  const sceneWord = total === 1 ? 'scene' : 'scenes';
  const rowSummary = active ? `${shown} of ${total} ${sceneWord}` : `${total} ${sceneWord}`;
  const hiddenNote = hiddenColumns > 0
    ? `${hiddenColumns} hidden column${hiddenColumns === 1 ? '' : 's'}`
    : '';
  const banner = active
    ? `Filter “${query}” — showing ${shown} of ${total} ${sceneWord}${shown === 0 ? ' · no matches' : ''}`
    : null;
  const statusParts = [
    active ? `Filtered · ${rowSummary}` : rowSummary,
    ...(hiddenNote ? [hiddenNote] : []),
  ];
  return {
    active,
    query,
    shown,
    total,
    hiddenColumns,
    rowSummary,
    banner,
    status: statusParts.join(' · '),
    clearLabel: 'Clear filter',
    empty: active && shown === 0,
  };
}

/** Per-user preference for expanded/wrapped descriptions (local only). */
export const BREAKDOWN_DESC_WRAP_STORAGE_KEY = 'lemon_schedule_glide_breakdown_wrap_descriptions';

/**
 * Estimate the number of wrapped lines a description occupies in a column of
 * `columnWidthPx` at `fontSize`. Pure greedy word-wrap with a conservative
 * average glyph width; long unbroken tokens hard-wrap. Never returns < 1.
 */
export function estimateWrappedLineCount(
  text: string,
  columnWidthPx: number,
  fontSize: number,
): number {
  const raw = String(text ?? '');
  const width = Math.max(24, Number(columnWidthPx) || 0);
  const safeFont = Math.max(8, Number(fontSize) || 11);
  const maxChars = Math.max(1, Math.floor((width - 16) / (safeFont * 0.56)));
  let lines = 0;
  for (const paragraph of raw.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines += 1;
      continue;
    }
    let paraLines = 1;
    let current = 0;
    for (const word of words) {
      const len = word.length;
      if (len > maxChars) {
        if (current > 0) {
          paraLines += 1;
          current = 0;
        }
        paraLines += Math.floor((len - 1) / maxChars);
        current = (len - 1) % maxChars + 1;
        continue;
      }
      if (current === 0) current = len;
      else if (current + 1 + len <= maxChars) current += 1 + len;
      else {
        paraLines += 1;
        current = len;
      }
    }
    lines += paraLines;
  }
  return Math.max(1, lines);
}

export interface WrappedRowHeightOptions {
  baseRowHeight: number;
  columnWidthPx: number;
  fontSize: number;
}

/** Row height for a wrapped description (never shorter than the base row). */
export function wrappedBreakdownRowHeight(text: string, opts: WrappedRowHeightOptions): number {
  const base = Math.max(1, Math.round(opts.baseRowHeight));
  if (!(opts.columnWidthPx > 0)) return base;
  const lines = estimateWrappedLineCount(text, opts.columnWidthPx, opts.fontSize);
  const lineHeight = Math.max(8, opts.fontSize) * 1.4;
  return Math.max(base, Math.ceil(lines * lineHeight + 8));
}

/**
 * Scene grid rows covered by the current selection (for contextual delete /
 * row actions). Uses the current range plus any selected row markers; a
 * column-only selection covers NO scene rows (a column header click must never
 * turn a row Delete action into "delete every scene"). Result is sorted and
 * deduped.
 */
export function selectedBreakdownRows(
  selection: Pick<GridSelection, 'current' | 'rows' | 'columns'> | null | undefined,
  rowCount: number,
): number[] {
  if (!selection || rowCount <= 0) return [];
  const out = new Set<number>();
  const add = (row: number) => {
    if (Number.isInteger(row) && row >= 0 && row < rowCount) out.add(row);
  };
  const range = selection.current?.range;
  if (range) {
    for (let r = range.y; r < range.y + range.height; r++) add(r);
  }
  const rows = selection.rows as unknown as { length?: number; [Symbol.iterator]?: () => Iterator<number> } | undefined;
  if (rows && typeof rows[Symbol.iterator] === 'function') {
    for (const row of rows as unknown as Iterable<number>) add(row);
  }
  return [...out].sort((a, b) => a - b);
}

/** Scene fields that identify/relate a scene but are not user breakdown data. */
const SCENE_NON_CONTENT_KEYS = new Set([
  'id',
  'ghostOf',
  'duplicateOf',
  'duplicateKind',
  'cutAnchor',
]);

/** True when a scene field value carries any breakdown content. Empty strings,
 *  zero (the blank pageCountDecimal default), null/undefined and empty arrays/
 *  objects are empty; any other value counts as data. */
function sceneFieldHasContent(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : false;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

export interface BreakdownSceneEmptinessContext {
  customCategories?: readonly { key?: string }[];
  breakdownElements?: Record<string, unknown>;
  categoryLabels?: Record<string, unknown>;
}

/**
 * Generic "Clean Empty" predicate: a scene is empty only when EVERY non-
 * identifier key — every built-in/custom field stored on the scene plus the
 * project's custom-category / breakdown-element / label keys — has no content.
 * Never whitelist a subset of built-ins: any new category or custom field
 * (props, background actors, sheet/script page numbers, time, ...) keeps the
 * scene.
 */
export function isBreakdownSceneEmpty(
  scene: Record<string, unknown> | null | undefined,
  context?: BreakdownSceneEmptinessContext,
): boolean {
  if (!scene) return true;
  const keys = new Set<string>(Object.keys(scene));
  for (const custom of context?.customCategories ?? []) {
    if (custom?.key) keys.add(custom.key);
  }
  for (const key of Object.keys(context?.breakdownElements ?? {})) keys.add(key);
  for (const key of Object.keys(context?.categoryLabels ?? {})) keys.add(key);
  for (const key of keys) {
    if (SCENE_NON_CONTENT_KEYS.has(key)) continue;
    if (sceneFieldHasContent(scene[key])) return false;
  }
  return true;
}

/** Whole-table copy columns from field keys (synthetic lanes/row markers are
 *  never data columns and are filtered out here as a second guard). */
export function breakdownCopyColumns(
  keys: readonly string[],
  labelOf: (key: string) => string,
): TableCopyColumn[] {
  const seen = new Set<string>();
  const out: TableCopyColumn[] = [];
  for (const key of keys) {
    if (!key || SYNTHETIC_TABLE_COLUMN_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: labelOf(key) || key });
  }
  return out;
}

/** Raw stored scene value for whole-table copy (Scene # data, never the row
 *  marker or a display-formatted cell). */
export function breakdownCopyValue(scene: Record<string, unknown> | null | undefined, key: string): string {
  const value = scene?.[key];
  if (value == null) return '';
  return typeof value === 'string' ? value : String(value);
}

/**
 * Follow scroll target column: exact visible key when present; when the
 * leader's column is hidden locally, clamp to the nearest visible column in
 * canonical order (ties prefer the first visible); unknown keys fall back to
 * the first visible column. Never mutates the personal layout.
 */
export function resolveFollowColumnIndex(
  visibleKeys: readonly string[],
  targetKey: string,
  knownKeys?: readonly string[] | null,
): number | null {
  if (visibleKeys.length === 0) return null;
  const exact = visibleKeys.indexOf(targetKey);
  if (exact >= 0) return exact;
  if (knownKeys && knownKeys.length > 0) {
    const targetIndex = knownKeys.indexOf(targetKey);
    if (targetIndex >= 0) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < visibleKeys.length; i++) {
        const knownIndex = knownKeys.indexOf(visibleKeys[i]);
        if (knownIndex < 0) continue;
        const dist = Math.abs(knownIndex - targetIndex);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
      return best;
    }
  }
  return 0;
}
