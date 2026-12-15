import { CORE_PRIORITY_MAX } from './columnLayout';

/**
 * Roadmap 407 — pure responsive column selection layered on top of the 402
 * personal layout:
 *
 * - The 402 layout still decides which columns are *eligible* (hidden columns
 *   stay hidden, order/presets/widths untouched). This layer decides which of
 *   the eligible columns fit at the current measured width.
 * - Core columns (priority <= 1) are always visible. Optional columns are
 *   considered in ascending priority order; the first that does not fit stops
 *   the scan, so the least essential columns drop first.
 * - If even the core set overflows, the core columns fall back to readable
 *   compact widths (never a smaller font). Saved user widths are never
 *   compacted or overwritten — the sheet scrolls instead, preserving the
 *   user's explicit choice.
 * - `forceAll` is the explicit "Show all columns" override: all eligible
 *   columns render at their chosen widths and the sheet scrolls sideways.
 *   It is persisted per user/project/sheet and never mutates the 402 store or
 *   the saved width map.
 */
export interface ResponsiveColumnInput {
  key: string;
  width: number;
  compactWidth?: number;
  priority: number;
}

export interface ResponsiveColumnChoice<T> {
  column: T;
  /** Width handed to the renderer (saved → compact → designed). */
  width: number;
}

export interface ResponsiveColumnsResult<T> {
  visible: ResponsiveColumnChoice<T>[];
  hidden: T[];
  /** True when core columns were tightened to fit (never with saved widths). */
  compacted: boolean;
  /** False until the container has been measured — all columns render. */
  measured: boolean;
  forced: boolean;
}

export interface ResolveResponsiveColumnsOptions<T extends ResponsiveColumnInput> {
  columns: readonly T[];
  availableWidth: number;
  /** Saved per-column widths (unscaled px). Any saved widths disable compacting. */
  savedWidths?: Record<string, number> | null;
  /** Explicit user override from the "Show all columns" action. */
  forceAll?: boolean;
  coreMaxPriority?: number;
  /** Rounding/border guard so fill never tippers into horizontal scroll. */
  safety?: number;
}

const MIN_COLUMN_WIDTH = 40;

function savedWidthOf(saved: Record<string, number>, key: string): number | null {
  const raw = saved[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return Math.max(MIN_COLUMN_WIDTH, Math.round(raw));
}

export function resolveResponsiveColumns<T extends ResponsiveColumnInput>({
  columns,
  availableWidth,
  savedWidths = null,
  forceAll = false,
  coreMaxPriority = CORE_PRIORITY_MAX,
  safety = 2,
}: ResolveResponsiveColumnsOptions<T>): ResponsiveColumnsResult<T> {
  const saved = savedWidths && Object.keys(savedWidths).length > 0 ? savedWidths : null;
  const widthOf = (column: T, compact = false): number => {
    const savedWidth = saved ? savedWidthOf(saved, column.key) : null;
    if (savedWidth != null) return savedWidth;
    if (compact) return column.compactWidth ?? column.width;
    return column.width;
  };
  const measured = Number.isFinite(availableWidth) && availableWidth > 0;
  const all: ResponsiveColumnChoice<T>[] = columns.map(column => ({ column, width: widthOf(column) }));
  if (!measured) {
    return { visible: all, hidden: [], compacted: false, measured: false, forced: false };
  }
  if (forceAll) {
    return { visible: all, hidden: [], compacted: false, measured: true, forced: true };
  }

  const budget = Math.max(0, Math.floor(availableWidth) - safety);
  const isCore = (column: T) => column.priority <= coreMaxPriority;
  const core = columns.filter(isCore);
  const optional = columns
    .filter(column => !isCore(column))
    .slice()
    .sort((a, b) => a.priority - b.priority || columns.indexOf(a) - columns.indexOf(b));

  const coreDesired = core.reduce((sum, column) => sum + widthOf(column), 0);
  if (coreDesired <= budget) {
    let used = coreDesired;
    const included = new Set<string>();
    let blocked = false;
    for (const column of optional) {
      const width = widthOf(column);
      if (!blocked && used + width <= budget) {
        included.add(column.key);
        used += width;
      } else {
        // Priority cutoff: once an optional column does not fit, less
        // essential columns stay hidden too (predictable, explainable).
        blocked = true;
      }
    }
    const visible: ResponsiveColumnChoice<T>[] = [];
    const hidden: T[] = [];
    for (const column of columns) {
      if (isCore(column) || included.has(column.key)) visible.push({ column, width: widthOf(column) });
      else hidden.push(column);
    }
    return { visible, hidden, compacted: false, measured: true, forced: false };
  }

  // Core overflows at designed widths. Fall back to readable compact widths
  // only when the user has NOT set widths (saved widths are respected as-is).
  const canCompact = !saved;
  const coreChoice = (compact: boolean): ResponsiveColumnChoice<T>[] =>
    core.map(column => ({ column, width: widthOf(column, compact) }));
  const hidden = columns.filter(column => !isCore(column));
  // Compacting is still the best fallback when even it overflows: the core
  // columns stay at their tightest readable widths and the sheet scrolls.
  return {
    visible: coreChoice(canCompact),
    hidden,
    compacted: canCompact,
    measured: true,
    forced: false,
  };
}

export const RAIL_AUTO_COLLAPSE_CUSHION = 8;

/**
 * Adapt the category rail before squeezing the sheet: when the workspace is
 * narrower than the expanded rail plus the designed sheet width (plus a small
 * cushion), the rail auto-collapses to its compact icon strip. Manual
 * collapse/expand always wins over this in the component.
 */
export function shouldAutoCollapseRail(
  workspaceWidth: number,
  expandedRailWidth: number,
  sheetFullWidth: number,
  cushion = RAIL_AUTO_COLLAPSE_CUSHION,
): boolean {
  if (!Number.isFinite(workspaceWidth) || workspaceWidth <= 0) return false;
  const needed = expandedRailWidth + sheetFullWidth + cushion;
  return workspaceWidth < needed;
}

export const SHOW_ALL_COLUMNS_STORAGE_PREFIX = 'lemon_schedule_budget_show_all_columns';

export function showAllColumnsStorageKey(mode: 'budget' | 'cost', projectId: string): string {
  return `${SHOW_ALL_COLUMNS_STORAGE_PREFIX}_${mode}_${projectId}`;
}

export interface ResponsivePrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ResponsivePrefStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readShowAllColumnsPreference(
  storageKey: string,
  storage: ResponsivePrefStorage | null = defaultStorage(),
): boolean {
  if (!storageKey || !storage) return false;
  try {
    return storage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function writeShowAllColumnsPreference(
  storageKey: string,
  value: boolean,
  storage: ResponsivePrefStorage | null = defaultStorage(),
): void {
  if (!storageKey || !storage) return;
  try {
    storage.setItem(storageKey, value ? '1' : '0');
  } catch {
    /* quota / disabled storage — session state still holds */
  }
}
