import React from 'react';
import type { CustomCell, CustomRenderer, GridCell } from '@glideapps/glide-data-grid';
import { GridCellKind, drawTextCell } from '@glideapps/glide-data-grid';
import {
  ACTION_LANE, ACTION_LANE_GAP, PRESS_MS,
  actionFieldLaneGeometry, isActionFieldLaneHit, isKitActionFieldCell,
  type ActionFieldPlacement, type GlideCellRole, type KitGlyphButton, type KitGlyphIcon, type KitGlyphTone,
} from '@gabriel/ui-kit/glide-controls';
import { escapeTableCopyField } from './tableCopy';
import { isSourceStatusIcon, multiGlyphPath, multiIsDark, multiToneColor, multiToneWash } from './glideCellGlyphs';
export { sourceStatusTheme } from './glideCellGlyphs';
export type { SourceStatusTheme } from './glideCellGlyphs';

/** Builds a plain text Glide grid cell. */
export function textCell(data: string, opts?: Partial<{ readonly: boolean; displayData: string; allowOverlay: boolean; allowWrapping: boolean; align: 'left' | 'right' | 'center'; cursor?: React.CSSProperties['cursor']; themeOverride?: { bgCell?: string; textDark?: string; textMedium?: string; textLight?: string }; selectionRange?: number | readonly [number, number]; span: readonly [number, number]; role: GlideCellRole; selectable: boolean }>): GridCell {
  return {
    kind: GridCellKind.Text,
    data,
    displayData: opts?.displayData ?? data,
    allowOverlay: opts?.allowOverlay ?? true,
    readonly: opts?.readonly ?? false,
    ...(opts?.allowWrapping ? { allowWrapping: true } : {}),
    contentAlign: opts?.align,
    cursor: opts?.cursor,
    themeOverride: opts?.themeOverride,
    selectionRange: opts?.selectionRange,
    span: opts?.span,
    ...(opts?.role ? { glideRole: opts.role } : {}),
    ...(opts?.selectable !== undefined ? { selectable: opts.selectable } : {}),
  } as GridCell;
}

/**
 * Builds a cell whose EDITOR opens on `editValue` fully selected. The overlay
 * editor seeds from the cell's `data` (never `displayData`), so resolved-value
 * grids — a call time computed from the stage chain, a crew call resolved from
 * a precall — must put the displayed text in `data` to be visible when editing.
 * `displayData` still drives the rendered (computed) text. Typing replaces the
 * whole value, the `CellInput` `clearOnType` model; the caller must ignore an
 * unchanged commit so no spurious override is stored.
 */
export function seededTextCell(editValue: string, opts?: Parameters<typeof textCell>[1]): GridCell {
  return textCell(editValue, {
    ...opts,
    selectionRange: editValue.length > 0 ? ([0, editValue.length] as const) : undefined,
  });
}

/**
 * True when a commit must be ignored: it only re-states what the editor was
 * seeded with — the stored override, the default expression (`-1h` lead /
 * department precall) or the resolved time — or clears an already-empty cell.
 * Without this, Enter/blur on a seeded cell would pin a spurious override.
 */
export function isSeededNoop(prior: string, seed: string, value: string): boolean {
  const v = value.trim();
  if (v === '') return !prior;
  return v === (prior || seed).trim();
}

export interface GlideColumnDef {
  key: string;
  label: string;
  width: number;
}

/** Synthetic lanes that are never clipboard data (row actions, the trailing
 *  (i), the budget band disclosure). Copy/cut skip them so a pasted block
 *  never carries an empty leading/trailing tab. */
const SYNTHETIC_COLUMN_KEYS = new Set(['actions', 'info', 'disclosure']);

/**
 * Serializes the selection range into tab-separated clipboard text. Rows are
 * flat objects read by column key. `valueAt` optionally supplies a cell's
 * clipboard representation — used for stored formulas (`=expression`) where
 * the raw row holds only the computed number.
 */
export function buildCopyText(
  rows: any[],
  columns: GlideColumnDef[],
  range: { x: number; y: number; width: number; height: number },
  isSelectable?: (row: number, colIndex: number) => boolean,
  valueAt?: (row: number, colIndex: number, colKey: string) => string | undefined,
): string {
  const { x, y, width, height } = range;
  const lines: string[] = [];
  for (let r = y; r < y + height; r++) {
    if (r >= rows.length) break;
    const cols: string[] = [];
    for (let c = x; c < x + width; c++) {
      const key = columns[c]?.key;
      if (!key || SYNTHETIC_COLUMN_KEYS.has(key)) continue;
      const selectable = isSelectable ? isSelectable(r, c) : true;
      const override = valueAt?.(r, c, key);
      const value = override !== undefined ? override : String((rows[r] as any)?.[key] ?? '');
      cols.push(selectable ? escapeTableCopyField(value) : '');
    }
    lines.push(cols.join('\t'));
  }
  return lines.join('\n');
}

export interface CutCommit {
  row: number;
  colKey: string;
}

/** Builds clipboard text + the cells to clear for a cut operation. */
export function buildCutPlan(rows: any[], columns: readonly GlideColumnDef[], range: { x: number; y: number; width: number; height: number }, isSelectable?: (row: number, colIndex: number) => boolean): { text: string; committers: CutCommit[] } {
  const { x, y, width, height } = range;
  const lines: string[] = [];
  const committers: CutCommit[] = [];
  for (let r = y; r < y + height; r++) {
    if (r >= rows.length) continue;
    const cols: string[] = [];
    for (let c = x; c < x + width; c++) {
      const key = columns[c]?.key;
      if (!key || SYNTHETIC_COLUMN_KEYS.has(key)) continue;
      const selectable = isSelectable ? isSelectable(r, c) : true;
      cols.push(selectable ? escapeTableCopyField(String((rows[r] as any)[key] ?? '')) : '');
      if (selectable) committers.push({ row: r, colKey: key });
    }
    lines.push(cols.join('\t'));
  }
  return { text: lines.join('\n'), committers };
}

export interface GlideClearColumn extends GlideColumnDef {
  kind?: string;
  clearable?: boolean;
}

export interface GlideClearCell {
  row: number;
  colKey: string;
  colIndex: number;
  rowKey: string;
}

/**
 * Cut plan gated by the grid lock/read-only flag: a locked grid copies
 * nothing and clears nothing (the shell's one batch never starts). Category
 * columns are required, so they stay in the copied text but never clear.
 */
export function planGlideCut(
  rows: any[],
  columns: readonly GlideClearColumn[],
  range: { x: number; y: number; width: number; height: number },
  readOnly = false,
): { text: string; committers: CutCommit[] } {
  if (readOnly) return { text: '', committers: [] };
  const plan = buildCutPlan(rows, columns, range);
  const clearable = new Set(
    columns
      .filter(col => col.key !== 'actions' && col.kind !== 'category' && col.kind !== 'computed' && col.clearable !== false)
      .map(col => col.key),
  );
  return { text: plan.text, committers: plan.committers.filter(c => clearable.has(c.colKey)) };
}

/**
 * Clear/Delete plan for the shell: one entry per writable cell in the range.
 * A locked grid clears nothing; synthetic actions, category columns (required)
 * and `clearable: false` fields are skipped. The shell commits this plan in a
 * single batch, and Glide's own delete pass is suppressed (onDelete -> false).
 */
export function planGlideClear(
  rows: readonly { key?: string }[],
  columns: readonly GlideClearColumn[],
  range: { x: number; y: number; width: number; height: number },
  readOnly = false,
): GlideClearCell[] {
  if (readOnly) return [];
  const out: GlideClearCell[] = [];
  for (let r = range.y; r < range.y + range.height; r++) {
    const row = rows[r];
    if (!row) continue;
    for (let c = range.x; c < range.x + range.width; c++) {
      const col = columns[c];
      if (!col || col.key === 'actions' || col.kind === 'category' || col.kind === 'computed' || col.clearable === false) continue;
      out.push({ row: r, colKey: col.key, colIndex: c, rowKey: String(row.key ?? r) });
    }
  }
  return out;
}


// ---- app glyph: an info (i) button ----------------------------------------
// The kit's glyph cells cover plus/trash/chevron/check; row editors that look
// like navigation (category/account/line details) need an info affordance, not
// a chevron (which reads as collapse/expand). ONE shared custom cell + renderer.

export interface InfoGlyphCellData {
  kind: 'lemon-info';
  label: string;
  onActivate?: () => void;
}

export type InfoGlyphCell = CustomCell<InfoGlyphCellData>;

export function infoGlyphCell(data: Omit<InfoGlyphCellData, 'kind'>): InfoGlyphCell {
  return {
    kind: GridCellKind.Custom,
    data: { kind: 'lemon-info', ...data },
    copyData: data.label,
    allowOverlay: false,
    readonly: false,
    glideRole: 'action',
  } as InfoGlyphCell;
}

export const infoGlyphRenderer: CustomRenderer<InfoGlyphCell> = {
  kind: GridCellKind.Custom,
  isMatch: (cell): cell is InfoGlyphCell => (cell.data as { kind?: string } | undefined)?.kind === 'lemon-info',
  needsHover: true,
  needsHoverPosition: true,
  draw: (args, cell) => {
    const { ctx, rect, theme, hoverAmount } = args;
    const radius = Math.max(6, Math.min(8.5, rect.height / 2 - 5));
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    if (hoverAmount > 0) {
      ctx.save();
      ctx.globalAlpha = 0.14 * hoverAmount;
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.strokeStyle = theme.textMedium;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = theme.textMedium;
    ctx.font = `600 ${Math.round(radius * 1.45)}px ${theme.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('i', cx, cy + 0.5);
    ctx.restore();
    args.overrideCursor?.('pointer');
    void cell;
  },
  onSelect: ({ preventDefault }) => {
    // Action controls get pressed feedback, not a persistent data rectangle.
    preventDefault();
  },
  onClick: ({ cell, preventDefault }) => {
    cell.data.onActivate?.();
    preventDefault();
    return undefined;
  },
};


// ---- app glyph: a disclosure chevron --------------------------------------
// Category/account bands collapse their children in place (roadmap 340). A
// canvas-native chevron points RIGHT when collapsed and DOWN when expanded —
// the kit's glyph cells have no expanded state, so this is the ONE shared app
// glyph for a disclosure toggle (never DOM inside a cell).

export interface DisclosureCellData {
  kind: 'lemon-disclosure';
  expanded: boolean;
  label: string;
  onActivate?: () => void;
}

export type DisclosureCell = CustomCell<DisclosureCellData>;

export function disclosureGlyphCell(data: Omit<DisclosureCellData, 'kind'>): DisclosureCell {
  return {
    kind: GridCellKind.Custom,
    data: { kind: 'lemon-disclosure', ...data },
    // The disclosure cell lives in a synthetic `disclosure` column (excluded
    // from copy/cut), but Glide's hidden aria mirror reads `copyData` for
    // Custom cells — expose the accessible label so screen readers announce
    // "Collapse/Expand <heading>" instead of only "Action".
    copyData: data.label,
    allowOverlay: false,
    readonly: true,
    glideRole: 'action',
  } as DisclosureCell;
}

export const disclosureGlyphRenderer: CustomRenderer<DisclosureCell> = {
  kind: GridCellKind.Custom,
  isMatch: (cell): cell is DisclosureCell => (cell.data as { kind?: string } | undefined)?.kind === 'lemon-disclosure',
  needsHover: true,
  draw: (args, cell) => {
    const { ctx, rect, theme, hoverAmount } = args;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    if (hoverAmount > 0) {
      ctx.save();
      ctx.globalAlpha = 0.12 * hoverAmount;
      ctx.fillStyle = theme.accentColor;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(8, rect.height / 2 - 3), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const size = Math.max(7, Math.min(11, rect.height - 12));
    ctx.save();
    ctx.translate(cx, cy);
    if (cell.data.expanded) ctx.rotate(Math.PI / 2);
    ctx.strokeStyle = theme.textMedium;
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.22, -size * 0.5);
    ctx.lineTo(size * 0.28, 0);
    ctx.lineTo(-size * 0.22, size * 0.5);
    ctx.stroke();
    ctx.restore();
    args.overrideCursor?.('pointer');
  },
  onSelect: ({ preventDefault }) => {
    preventDefault();
  },
  onClick: ({ cell, preventDefault }) => {
    cell.data.onActivate?.();
    preventDefault();
    return undefined;
  },
};


// ---- app glyph: a live colour swatch --------------------------------------
// Library colour cells render the ACTUAL hex as a swatch; clicking it opens
// the entity's editor (where the shared ColorField does the picking). A bare
// hex text cell looked like an editable string, not a colour.

export interface ColorSwatchCellData {
  kind: 'lemon-color';
  color: string;
  label: string;
  onActivate?: () => void;
}

export type ColorSwatchCell = CustomCell<ColorSwatchCellData>;

export function colorSwatchCell(data: Omit<ColorSwatchCellData, 'kind'>): ColorSwatchCell {
  return {
    kind: GridCellKind.Custom,
    data: { kind: 'lemon-color', ...data },
    copyData: data.color,
    allowOverlay: false,
    readonly: false,
    glideRole: 'editable',
  } as ColorSwatchCell;
}

export const colorSwatchRenderer: CustomRenderer<ColorSwatchCell> = {
  kind: GridCellKind.Custom,
  isMatch: (cell): cell is ColorSwatchCell => (cell.data as { kind?: string } | undefined)?.kind === 'lemon-color',
  needsHover: true,
  needsHoverPosition: true,
  draw: (args, cell) => {
    const { ctx, rect, theme, hoverAmount, hoverX } = args;
    const h = Math.max(12, Math.min(18, rect.height - 10));
    const w = Math.max(24, Math.min(54, rect.width - 18));
    const x = rect.x + 8;
    const y = rect.y + (rect.height - h) / 2;
    const overBox = hoverX !== undefined && hoverX >= 8 && hoverX <= 8 + w;
    if (overBox && hoverAmount > 0) {
      ctx.save();
      ctx.globalAlpha = 0.1 * hoverAmount;
      ctx.fillStyle = theme.accentColor;
      ctx.fillRect(x - 3, y - 2, w + 6, h + 4);
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    const r = 3;
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fillStyle = cell.data.color || theme.bgCell;
    ctx.fill();
    ctx.strokeStyle = theme.borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
    // Hex value beside the box — still canvas, never a DOM cell.
    ctx.fillStyle = theme.textMedium;
    ctx.font = `500 ${Math.min(11, Math.round(rect.height * 0.42))}px ${theme.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cell.data.color || '—', x + w + 7, y + h / 2);
    ctx.restore();
    if (overBox) args.overrideCursor?.('pointer');
  },
  // ONLY the colour box is the colour-editor hotspot. Clicking the rest of the
  // cell selects it normally (copy/paste/right-click stay available).
  onClick: ({ cell, posX, bounds, preventDefault }) => {
    const w = Math.max(24, Math.min(54, bounds.width - 18));
    if (posX >= 8 && posX <= 8 + w) {
      cell.data.onActivate?.();
      preventDefault();
    }
    return undefined;
  },
};


// ---- app glyph: multi-action editable field cell ---------------------------
// A clean app-side companion to the kit's `kitActionFieldCell` (roadmap 421).
// The kit's single-action field cannot express a state mark + an action lane
// (or several action glyphs) while remaining an editable text value. Actions
// share fixed-width lanes on either side of the cell; a status mark is a
// separate non-interactive icon on the leading or trailing edge.

/** Shared source/status marks (plan/schedule, department, day, custom, calculated). */
export type SourceStatusIcon = 'plan' | 'department' | 'day' | 'custom' | 'calculated';

/** Kit glyphs plus the app's schedule/quantity state marks. */
export type MultiActionGlyphIcon = KitGlyphIcon | 'link' | 'pin' | 'formula' | 'open' | SourceStatusIcon;

/** Named tones for source/status marks. */
export type SourceStatusTone = 'neutral' | 'blue' | 'amber' | 'violet';

/** Tones for the app's state/status marks; kit tones stay compatible. */
export type MultiActionFieldTone = KitGlyphTone | SourceStatusTone;

/** Placement of the non-interactive state/status icon inside the cell. */
export type MultiActionStatePlacement = 'leading' | 'trailing';

/** Default tone per source/status icon when the caller omits one. */
export const SOURCE_STATUS_TONES: Record<SourceStatusIcon, MultiActionFieldTone> = {
  plan: 'neutral',
  department: 'blue',
  day: 'amber',
  custom: 'violet',
  calculated: 'neutral',
};

export interface MultiActionGlyphButton extends Omit<KitGlyphButton, 'icon'> {
  icon: MultiActionGlyphIcon;
}

/** Non-interactive status mark inside the editable body. The label is folded
 *  into the cell's accessible name (`glideActionLabel`), never colour-only. */
export interface MultiActionFieldState {
  icon?: MultiActionGlyphIcon;
  label: string;
  tone?: MultiActionFieldTone;
}

export interface MultiActionFieldCellData {
  kind: 'lemon-multi-action-field';
  placement: 'leading' | 'trailing';
  value: string;
  displayValue?: string;
  placeholder?: string;
  state?: MultiActionFieldState;
  /** Default `'leading'` preserves existing callers; source cells pass
   *  `'trailing'` to place the status mark on the right edge. */
  statePlacement: MultiActionStatePlacement;
  actions: MultiActionGlyphButton[];
  /** Width of ONE action lane (default `ACTION_LANE`). */
  lane: number;
  actionPlacement?: ActionFieldPlacement;
}

export type MultiActionFieldCell = CustomCell<MultiActionFieldCellData>;

export interface MultiActionFieldCellOptions {
  placement?: MultiActionFieldCellData['placement'];
  value: string;
  displayValue?: string;
  placeholder?: string;
  align?: 'left' | 'center' | 'right';
  readonly?: boolean;
  allowOverlay?: boolean;
  role?: GlideCellRole;
  span?: readonly [number, number];
  cursor?: React.CSSProperties['cursor'];
  themeOverride?: {
    bgCell?: string;
    bgCellMedium?: string;
    textDark?: string;
    textMedium?: string;
    textLight?: string;
  };
  state?: MultiActionFieldState;
  /** Default `'leading'`; source cells pass `'trailing'` (right-edge icon). */
  statePlacement?: MultiActionStatePlacement;
  actions?: MultiActionGlyphButton[];
  lane?: number;
  actionPlacement?: ActionFieldPlacement;
}

export function multiActionFieldCell(opts: MultiActionFieldCellOptions): MultiActionFieldCell {
  const { align, readonly = false, allowOverlay, role, span, cursor, themeOverride, state, statePlacement, actions = [], ...rest } = opts;
  const copyData = rest.value;
  const actionLabel = [
    ...(state?.label ? [state.label] : []),
    ...actions.map(action => action.label),
  ].join(' / ');
  return {
    kind: GridCellKind.Custom,
    allowOverlay: allowOverlay ?? !readonly,
    readonly,
    copyData,
    contentAlign: align,
    cursor,
    themeOverride,
    ...(span ? { span } : {}),
    ...(role ? { glideRole: role } : {}),
    ...(actionLabel ? { glideActionLabel: actionLabel } : {}),
    data: {
      kind: 'lemon-multi-action-field',
      placement: opts.placement ?? 'trailing',
      value: rest.value,
      ...(rest.displayValue !== undefined ? { displayValue: rest.displayValue } : {}),
      ...(rest.placeholder !== undefined ? { placeholder: rest.placeholder } : {}),
      ...(state ? { state } : {}),
      statePlacement: statePlacement ?? 'leading',
      actions,
      lane: opts.lane ?? ACTION_LANE,
      actionPlacement: opts.actionPlacement ?? (role === 'structural' ? 'after-text' : 'trailing'),
    },
  } as MultiActionFieldCell;
}

export function isMultiActionFieldCell(cell: unknown): cell is MultiActionFieldCell {
  return (cell as { data?: { kind?: string } } | null | undefined)?.data?.kind === 'lemon-multi-action-field';
}

/** The edited text of a multi-action field cell (never the action lanes). */
export function multiActionFieldCellText(cell: unknown): string | undefined {
  return isMultiActionFieldCell(cell) ? cell.data.value : undefined;
}

/** Delete/Backspace clears the value and keeps state + actions intact. */
export function clearMultiActionFieldCell<T extends MultiActionFieldCell>(cell: T): T {
  return {
    ...cell,
    copyData: '',
    data: { ...cell.data, value: '', displayValue: '' },
  } as T;
}

/** Select the cell first, then run each action's callback (the shared
 *  "select then act" contract used by the kit action field). */
export function wrapMultiActionFieldActivation<T extends MultiActionFieldCell>(cell: T, beforeActivate: () => void): T {
  if (!cell.data.actions.length) return cell;
  return {
    ...cell,
    data: {
      ...cell.data,
      actions: cell.data.actions.map(action => ({
        ...action,
        onActivate: () => { beforeActivate(); action.onActivate?.(); },
      })),
    },
  } as T;
}

const MULTI_PRESS = new Map<string, number>();
const multiPressKey = (row: number, label: string) => `${label}#${row}`;

function multiPressAmount(row: number, label: string, frameTime: number, requestAnimationFrame: (cb: () => void) => void): number {
  const key = multiPressKey(row, label);
  const started = MULTI_PRESS.get(key);
  if (started === undefined) return 0;
  const elapsed = frameTime - started;
  if (elapsed >= PRESS_MS || elapsed < -1000) {
    MULTI_PRESS.delete(key);
    return 0;
  }
  requestAnimationFrame(() => {});
  return 1 - Math.max(0, elapsed) / PRESS_MS;
}

/** Geometry of the action-glyph lane(s) inside a multi-action field cell.
 *  Shared by the renderer's hover/click logic and host hover hit-testing
 *  (e.g. icon-only tooltips) so both agree on the exact glyph rectangle. */
export interface MultiActionFieldLaneGeometry {
  lane: number;
  start: number;
  reserved: number;
  end: number;
  /** Action under `x` (cell-local), or -1 when outside every glyph lane. */
  index: number;
}

// Even with a narrow saved width, a click in the middle edits the value.
export function multiActionFieldLaneGeometry(
  data: MultiActionFieldCellData,
  width: number,
  x?: number,
): MultiActionFieldLaneGeometry {
  const lane = Math.min(data.lane, Math.floor(width * 0.4 / Math.max(1, data.actions.length)));
  const reserved = lane * data.actions.length;
  const start = data.placement === 'trailing' ? width - reserved : 0;
  const end = start + reserved;
  // Inclusive right edge matches the kit's action-lane hit-test and tooltips
  // at the cell boundary; the computed index clamps to the last action.
  const index = data.actions.length > 0 && lane > 0 && x !== undefined && x >= start && x <= end
    ? Math.min(data.actions.length - 1, Math.max(0, Math.floor((x - start) / lane)))
    : -1;
  return { lane, start, reserved, end, index };
}

/** True when cell-local `localX` lands on any painted glyph lane of a
 *  multi-action field cell. */
export function isMultiActionGlyphHit(cell: MultiActionFieldCell, cellWidth: number, localX: number): boolean {
  return multiActionFieldLaneGeometry(cell.data, cellWidth, localX).index >= 0;
}

/** Generic glyph-lane hit-test for both app multi-action field cells and the
 *  kit's action-field cells (info/disclosure lanes). `textWidth` is only
 *  needed for kit `after-text` lanes, whose position follows the label. */
export function isGlideCellGlyphHit(
  cell: unknown,
  cellWidth: number,
  localX: number,
  textWidth = 0,
): boolean {
  if (isMultiActionFieldCell(cell)) return isMultiActionFieldLaneHit(cell, localX, cellWidth, { textWidth });
  if (isKitActionFieldCell(cell) && cell.data.action) {
    const placement = cell.data.actionPlacement ?? 'trailing';
    const lane = cell.data.lane ?? ACTION_LANE;
    return isActionFieldLaneHit(localX, cellWidth, lane, placement, textWidth, {
      padding: 8,
      gap: ACTION_LANE_GAP,
    });
  }
  return false;
}

let multiMeasureCtx: CanvasRenderingContext2D | null | undefined;
function multiMeasureText(theme: any, text: string): number {
  if (!text) return 0;
  if (typeof document === 'undefined') return 0;
  if (multiMeasureCtx === undefined) multiMeasureCtx = document.createElement('canvas').getContext('2d');
  if (!multiMeasureCtx) return 0;
  multiMeasureCtx.font = theme?.baseFontFull ?? `${theme?.baseFontStyle ?? ''} ${theme?.fontFamily ?? ''}`;
  return multiMeasureCtx.measureText(text).width;
}

/** True when `localX` (cell-local px) is over one of a multi-action field
 *  cell's action lanes — the same geometry `multiActionFieldRenderer` draws
 *  and hit-tests. "Trailing" is the right-edge lane; "after-text" sits after
 *  the measured label. Cells without actions have no action lane. */
export function isMultiActionFieldLaneHit(
  cell: MultiActionFieldCell,
  localX: number,
  width: number,
  opts?: { theme?: any; textWidth?: number; padding?: number },
): boolean {
  const actions = cell.data.actions ?? [];
  if (actions.length === 0) return false;
  const laneWidth = cell.data.lane ?? ACTION_LANE;
  const totalLane = actions.length * laneWidth;
  if (!(totalLane > 0) || !(width > 0) || !Number.isFinite(localX)) return false;
  if (cell.data.actionPlacement === 'after-text') {
    const shownValue = cell.data.displayValue !== undefined ? cell.data.displayValue : cell.data.value;
    const shown = shownValue || cell.data.placeholder || '';
    const textWidth = Math.max(0, opts?.textWidth ?? multiMeasureText(opts?.theme, shown));
    const padding = opts?.padding ?? (opts?.theme as any)?.cellHorizontalPadding ?? 8;
    return isActionFieldLaneHit(localX, width, totalLane, 'after-text', textWidth, {
      padding,
      gap: ACTION_LANE_GAP,
    });
  }
  return multiActionFieldLaneGeometry(cell.data, width, localX).index >= 0;
}

/** Trailing state/status icon lane — same 24px lane sense as action lanes. */
export const STATE_STATUS_LANE = ACTION_LANE;

/** Effective state-icon placement. A trailing state icon reserves the right
 *  lane only when no action lanes exist; with actions it keeps the legacy
 *  leading placement so the two never overlap. */
export function multiActionStatePlacement(cell: MultiActionFieldCell): MultiActionStatePlacement | null {
  if (!cell.data.state?.icon) return null;
  if (cell.data.statePlacement === 'trailing' && (cell.data.actions?.length ?? 0) === 0) return 'trailing';
  return 'leading';
}

/** Tone for a state mark — explicit tone wins, otherwise the shared source
 *  icon default (plan neutral, department blue, day amber, custom violet). */
export function multiActionStateTone(state: MultiActionFieldState | undefined): MultiActionFieldTone | undefined {
  if (!state) return undefined;
  if (state.tone) return state.tone;
  return state.icon && isSourceStatusIcon(state.icon) ? SOURCE_STATUS_TONES[state.icon] : undefined;
}

interface MultiActionStateIconBox {
  x: number;
  y: number;
  size: number;
  placement: MultiActionStatePlacement;
}

function multiActionStateIconBox(cell: MultiActionFieldCell, width: number, height: number): MultiActionStateIconBox | null {
  const placement = multiActionStatePlacement(cell);
  if (!placement || !(width > 0) || !(height > 0)) return null;
  const size = Math.max(8, Math.min(11, height - 16));
  const y = (height - size) / 2;
  if (placement === 'trailing') {
    const lane = actionFieldLaneGeometry(width, STATE_STATUS_LANE, 'trailing', 0);
    return { x: lane.laneStart + (lane.laneWidth - size) / 2, y, size, placement };
  }
  const padLeft = Math.min(4, Math.max(2, width * 0.05));
  return { x: padLeft, y, size, placement };
}

/** True when `localX` (cell-local px) is over the painted state/status icon
 *  itself — not the surrounding cell text body. Matches the renderer's
 *  leading/trailing icon geometry. */
export function isMultiActionStateIconHit(
  cell: MultiActionFieldCell,
  width: number,
  height: number,
  localX: number,
): boolean {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(localX)) return false;
  const box = multiActionStateIconBox(cell, width, height);
  if (!box) return false;
  return localX >= box.x && localX <= box.x + box.size;
}

export const multiActionFieldRenderer: CustomRenderer<MultiActionFieldCell> = {
  kind: GridCellKind.Custom,
  isMatch: (cell): cell is MultiActionFieldCell => isMultiActionFieldCell(cell),
  needsHover: true,
  needsHoverPosition: true,
  draw: (args, cell) => {
    const { ctx, rect, theme, hoverX } = args;
    const data = cell.data;
    const dark = multiIsDark(theme as any);
    const { actions } = data;
    const shownValue = data.displayValue ?? data.value;
    const shown = shownValue || data.placeholder || '';
    const state = data.state;
    const stateBox = multiActionStateIconBox(cell, rect.width, rect.height);
    const stateTrailing = stateBox?.placement === 'trailing';
    const stateSize = stateBox?.size ?? 0;
    const stateLane = stateTrailing
      ? actionFieldLaneGeometry(rect.width, STATE_STATUS_LANE, 'trailing', 0)
      : null;
    const padLeft = Math.min(4, Math.max(2, rect.width * 0.05));
    const padRight = 2;
    const afterText = data.actionPlacement === 'after-text';
    let laneWidth: number;
    let start: number;
    let reserved: number;
    let hoverIndex: number;
    let bodyRight = stateLane ? stateLane.bodyWidth : rect.width;
    if (afterText) {
      const textWidth = actions.length > 0 ? multiMeasureText(theme, shown) : 0;
      const pad = (theme as any).cellHorizontalPadding ?? 8;
      const totalLane = actions.length * (data.lane ?? ACTION_LANE);
      const geom = actions.length > 0
        ? actionFieldLaneGeometry(rect.width, totalLane, 'after-text', textWidth, { padding: pad, gap: ACTION_LANE_GAP })
        : { laneStart: rect.width, laneWidth: 0, bodyWidth: rect.width };
      laneWidth = data.lane ?? ACTION_LANE;
      start = geom.laneStart;
      reserved = 0;
      bodyRight = Math.min(bodyRight, geom.bodyWidth);
      const laneHit = hoverX !== undefined && actions.length > 0 && isActionFieldLaneHit(
        hoverX, rect.width, totalLane, 'after-text', textWidth,
        { padding: pad, gap: ACTION_LANE_GAP },
      );
      hoverIndex = laneHit
        ? Math.min(actions.length - 1, Math.max(0, Math.floor((hoverX! - geom.laneStart) / laneWidth)))
        : -1;
    } else {
      const geom = multiActionFieldLaneGeometry(data, rect.width, hoverX);
      laneWidth = geom.lane;
      start = geom.start;
      reserved = geom.reserved;
      hoverIndex = geom.index;
      bodyRight = Math.min(bodyRight, rect.width - geom.reserved);
    }
    const actionLeft = !afterText && data.placement === 'leading' ? reserved : 0;
    const actionRight = !afterText && data.placement === 'trailing' ? reserved : 0;
    const stateLeftInset = stateBox ? padLeft + (stateTrailing ? 0 : stateSize + 1) : 0;
    const bodyWidth = Math.max(0, bodyRight - actionLeft);
    const rightPad = cell.contentAlign === 'right' ? theme.cellHorizontalPadding : padRight;
    const textLeft = actionLeft + stateLeftInset;
    const textRect = {
      ...rect,
      x: rect.x + textLeft,
      width: Math.max(0, bodyWidth - textLeft - rightPad),
    };

    if (state?.icon && stateBox) {
      const color = multiToneColor(multiActionStateTone(state), theme, dark, !!args.highlighted);
      multiGlyphPath(ctx, state.icon, rect.x + stateBox.x, rect.y + stateBox.y, stateBox.size, color);
    }
    if (textRect.width > 0 && (shownValue || data.placeholder)) {
      const isPlaceholder = !shownValue;
      const bodyTheme = {
        ...theme,
        cellHorizontalPadding: 0,
        ...(isPlaceholder ? { textDark: theme.textLight } : {}),
      } as any;
      ctx.save();
      ctx.font = theme.baseFontFull ?? `${theme.baseFontStyle} ${theme.fontFamily}`;
      // Short quantities stay under the header as the source changes. Long
      // values can use all the space on the side opposite the icon.
      if (!stateBox && cell.contentAlign === 'center' && ctx.measureText(shown).width + 4 <= rect.width - 2 * reserved) {
        textRect.x = rect.x + reserved;
        textRect.width = Math.max(0, rect.width - 2 * reserved);
      }
      ctx.beginPath();
      ctx.rect(textRect.x, textRect.y, textRect.width, textRect.height);
      ctx.clip();
      drawTextCell({ ctx, rect: textRect, theme: bodyTheme } as any, shown, cell.contentAlign as any);
      ctx.restore();
    }

    const hoverEnabled = (theme as any).glideHoverMode !== 'none';
    actions.forEach((action, index) => {
      const bx = rect.x + start + index * laneWidth;
      const buttonRect = { x: bx, y: rect.y, width: laneWidth, height: rect.height };
      const hovered = hoverEnabled && hoverIndex === index;
      const keyboardFocus = hoverEnabled && !!args.highlighted && hoverIndex < 0 && index === 0;
      const emphasized = hovered || keyboardFocus;
      const press = multiPressAmount(args.row, action.label, args.frameTime, args.requestAnimationFrame);
      if (emphasized) {
        ctx.save();
        ctx.fillStyle = action.hoverBg ?? multiToneWash(action.tone, theme, dark);
        ctx.fillRect(buttonRect.x + 1, buttonRect.y + 1, buttonRect.width - 2, buttonRect.height - 2);
        ctx.restore();
      }
      if (press > 0) {
        ctx.save();
        ctx.globalAlpha = (dark ? 0.16 : 0.1) * press;
        ctx.fillStyle = dark ? '#ffffff' : '#000000';
        ctx.fillRect(buttonRect.x + 1, buttonRect.y + 1, buttonRect.width - 2, buttonRect.height - 2);
        ctx.restore();
      }
      const size = Math.min(15, rect.height - 4);
      multiGlyphPath(
        ctx, action.icon,
        buttonRect.x + (buttonRect.width - size) / 2,
        rect.y + (rect.height - size) / 2,
        size,
        multiToneColor(action.tone, theme, dark, emphasized),
      );
    });
    if (hoverX !== undefined) args.overrideCursor?.(hoverIndex >= 0 ? 'pointer' : 'default');
  },
  onClick: ({ cell, posX, bounds, preventDefault, location, theme }) => {
    const data = cell.data;
    const actions = data.actions ?? [];
    if (actions.length === 0) return undefined;
    let index = -1;
    if (data.actionPlacement === 'after-text') {
      const laneWidth = data.lane ?? ACTION_LANE;
      const totalLane = actions.length * laneWidth;
      const shownValue = data.displayValue !== undefined ? data.displayValue : data.value;
      const shown = shownValue || data.placeholder || '';
      const textWidth = multiMeasureText(theme, shown);
      const pad = (theme as any)?.cellHorizontalPadding ?? 8;
      if (isActionFieldLaneHit(posX, bounds.width, totalLane, 'after-text', textWidth, { padding: pad, gap: ACTION_LANE_GAP })) {
        const geom = actionFieldLaneGeometry(bounds.width, totalLane, 'after-text', textWidth, { padding: pad, gap: ACTION_LANE_GAP });
        index = Math.min(actions.length - 1, Math.max(0, Math.floor((posX - geom.laneStart) / laneWidth)));
      }
    } else {
      index = multiActionFieldLaneGeometry(data, bounds.width, posX).index;
    }
    const action = actions[index];
    if (!action) return undefined;
    MULTI_PRESS.set(multiPressKey(location?.[1] ?? 0, action.label), performance.now());
    action.onActivate?.();
    preventDefault();
    return undefined;
  },
  onDelete: cell => clearMultiActionFieldCell(cell),
};
