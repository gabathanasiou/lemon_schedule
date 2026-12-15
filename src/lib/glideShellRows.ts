import type { GridCell, GridSelection, Theme } from '@glideapps/glide-data-grid';
import { GLIDE_HOVER_COLORS } from './glideHover';

/**
 * Manager Glide shell paint helpers (roadmap 433).
 *
 * The full-height manager tables share the Classic tables' row rhythm:
 * `--ui-panel-bg` (#ffffff) on even rows, `--ui-card-bg` (#fafafa) on odd
 * rows, and a neutral hover wash that stays distinct from both. Glide applies
 * `getRowThemeOverride` across every column of a row (frozen, row markers and
 * scrolling cells alike); a cell's own `themeOverride` still wins, so flash
 * and rejected-row bands keep priority and selection keeps its accent blend.
 */

export const GLIDE_MANAGER_ROW_COLORS = {
  even: '#ffffff',
  odd: '#fafafa',
  hoverEditable: '#f1f2f4',
  hoverReadonly: GLIDE_HOVER_COLORS.light.readonly,
} as const;

// Constant objects (never allocated per draw) — getRowThemeOverride runs once
// per cell, so returning a shared reference keeps the paint loop cheap.
const EVEN_ROW_THEME: Partial<Theme> = {
  bgCell: GLIDE_MANAGER_ROW_COLORS.even,
  bgCellMedium: GLIDE_MANAGER_ROW_COLORS.even,
};
const ODD_ROW_THEME: Partial<Theme> = {
  bgCell: GLIDE_MANAGER_ROW_COLORS.odd,
  bgCellMedium: GLIDE_MANAGER_ROW_COLORS.odd,
};

/** Row band for a data row; the trailing add row (index >= count) stays plain. */
export function glideManagerRowTheme(row: number, rowCount: number): Partial<Theme> | undefined {
  if (!Number.isFinite(row) || row < 0 || row >= rowCount) return undefined;
  return row % 2 === 1 ? ODD_ROW_THEME : EVEN_ROW_THEME;
}

/** Hover wash applied to the hovered cell (wins over the row stripe). */
export function glideManagerHoverColor(readOnly: boolean): string {
  return readOnly ? GLIDE_MANAGER_ROW_COLORS.hoverReadonly : GLIDE_MANAGER_ROW_COLORS.hoverEditable;
}

/**
 * Repeated per-row destructive glyphs read neutral at rest (Classic's quiet
 * trash) and keep their danger tone only under the pointer; the label, hit
 * lane, touch target and keyboard activation are kept exactly as supplied.
 */
export function quietDestructiveGlyphs<T extends GridCell>(
  cell: T,
  opts: { hovered?: boolean } = {},
): T {
  if (opts.hovered) return cell;
  const data = (cell as { data?: Record<string, any> }).data;
  if (!data || typeof data !== 'object') return cell;
  if (data.kind === 'kit-glyph') {
    if (data.tone !== 'danger') return cell;
    return { ...cell, data: { ...data, tone: 'neutral' } } as T;
  }
  if (data.kind === 'kit-glyph-group' && Array.isArray(data.buttons)) {
    if (!data.buttons.some((button: any) => button?.tone === 'danger')) return cell;
    return {
      ...cell,
      data: {
        ...data,
        buttons: data.buttons.map((button: any) => (
          button?.tone === 'danger' ? { ...button, tone: 'neutral' } : button
        )),
      },
    } as T;
  }
  if (data.kind === 'kit-action-field' && data.action?.tone === 'danger') {
    return { ...cell, data: { ...data, action: { ...data.action, tone: 'neutral' } } } as T;
  }
  return cell;
}

/**
 * The category key shared by every visible row. A workspace scoped to one
 * sidebar role/type passes it to `createFromAddRow` so Add inherits the active
 * category; a mixed All view (or an empty grid) returns undefined.
 */
export function glideScopedCategoryKey(rows: readonly { categoryKey?: string }[]): string | undefined {
  if (rows.length === 0) return undefined;
  const first = rows[0]?.categoryKey;
  if (!first) return undefined;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]?.categoryKey !== first) return undefined;
  }
  return first;
}

function rangeHasRow(range: { y?: number; height?: number } | null | undefined, row: number): boolean {
  return !!range
    && Number.isFinite(range.y)
    && Number.isFinite(range.height)
    && row >= (range.y as number)
    && row < (range.y as number) + (range.height as number);
}

/**
 * True when `row` is the focused/current row, covered by the active range (or
 * a stacked range), or in the selected-rows set. Used for row-contextual
 * controls that appear on selection (including touch taps).
 */
export function glideRowSelected(selection: GridSelection | null | undefined, row: number): boolean {
  if (!selection || !Number.isFinite(row) || row < 0) return false;
  try {
    if (selection.rows?.hasIndex(row)) return true;
  } catch {
    /* malformed selection — fall through to range checks */
  }
  const current = selection.current;
  if (!current) return false;
  if (current.cell && current.cell[1] === row) return true;
  if (rangeHasRow(current.range, row)) return true;
  return Array.isArray(current.rangeStack) && current.rangeStack.some(range => rangeHasRow(range, row));
}

/** Bounded sorted list of rows with `glideRowSelected` true — repaint diffing. */
export function glideSelectedRowIndices(selection: GridSelection | null | undefined, rowCount: number): number[] {
  if (!selection || rowCount <= 0) return [];
  const out = new Set<number>();
  const addRange = (range: { y?: number; height?: number } | null | undefined) => {
    if (!range || !Number.isFinite(range.y) || !Number.isFinite(range.height)) return;
    const start = Math.max(0, Math.floor(range.y as number));
    const end = Math.min(rowCount - 1, Math.floor((range.y as number) + (range.height as number)) - 1);
    for (let r = start; r <= end; r++) out.add(r);
  };
  try {
    if (selection.rows && selection.rows.length > 0) {
      for (const r of selection.rows as Iterable<number>) {
        if (r >= 0 && r < rowCount) out.add(r);
      }
    }
  } catch {
    /* malformed selection — ranges below still apply */
  }
  const current = selection.current;
  if (current) {
    if (current.cell && current.cell[1] >= 0 && current.cell[1] < rowCount) out.add(current.cell[1]);
    addRange(current.range);
    if (Array.isArray(current.rangeStack)) {
      for (const range of current.rangeStack) addRange(range);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Whole-table copy skips synthetic lanes (row actions, Board ID lock toggle,
 * info/disclosure affordances) in both current-view and all-data scopes — the
 * same projection the toolbar copy uses. Real data columns (including locked
 * identity fields like Board ID) stay copyable with their raw values.
 */
export function isGlideCopySyntheticKey(key: string): boolean {
  return !key
    || key === 'actions'
    || key === 'idLock'
    || key === 'info'
    || key === 'disclosure'
    || /^__(?:actions|info|disclosure)$/.test(key);
}

export function projectGlideCopyColumns(
  columns: readonly { key: string; label: string }[],
): { key: string; label: string }[] {
  return columns
    .filter(col => !isGlideCopySyntheticKey(col.key))
    .map(col => ({ key: col.key, label: col.label }));
}

/**
 * Open a kit picker overlay one frame after the lane click selected its cell.
 * Calling selection + `openCellEditor` in the same native click handler can
 * race when another row/cell was already selected; deferring past the
 * selection render keeps the overlay reliable. Injectable scheduler for tests.
 */
export function deferGlidePickerOpen(
  open: () => void,
  schedule?: (cb: () => void) => void,
): void {
  const run = () => open();
  if (schedule) {
    schedule(run);
    return;
  }
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(run);
    return;
  }
  run();
}

export interface GlideShellReorderSpec {
  key: string;
  group?: string;
  locked?: boolean;
}

/**
 * Header-drag guard for the manager shell. Columns keep stable keys; moves
 * stay within the same zone (frozen/unfrozen) and the same column group, never
 * move the synthetic actions lane, and never touch locked columns. The host's
 * `columnView.reorderColumn` performs the single layout commit (hidden columns
 * keep their relative slots and widths).
 */
export function canReorderGlideShellColumn(
  columns: readonly { key: string }[],
  specs: readonly GlideShellReorderSpec[],
  frozenKeys: readonly string[],
  fromIndex: number,
  toIndex: number,
): boolean {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex === toIndex) return false;
  const from = columns[fromIndex];
  const to = columns[toIndex];
  if (!from || !to || from.key === 'actions' || to.key === 'actions') return false;
  const fromSpec = specs.find(s => s.key === from.key);
  const toSpec = specs.find(s => s.key === to.key);
  if (!fromSpec || !toSpec || fromSpec.locked || toSpec.locked) return false;
  const frozen = new Set(frozenKeys);
  if (frozen.has(from.key) !== frozen.has(to.key)) return false;
  if ((fromSpec.group ?? '') !== (toSpec.group ?? '')) return false;
  return true;
}
