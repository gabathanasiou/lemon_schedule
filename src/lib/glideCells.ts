import React from 'react';
import type { CustomCell, CustomRenderer, GridCell } from '@glideapps/glide-data-grid';
import { GridCellKind, drawTextCell } from '@glideapps/glide-data-grid';
import {
  ACTION_LANE, ACTION_LANE_GAP, PRESS_MS,
  actionFieldLaneGeometry, isActionFieldLaneHit,
  type ActionFieldPlacement, type GlideCellRole, type KitGlyphButton, type KitGlyphIcon, type KitGlyphTone,
} from '@gabriel/ui-kit/glide-controls';
import { escapeTableCopyField } from './tableCopy';
import { multiGlyphPath, multiIsDark, multiToneColor, multiToneWash } from './glideCellGlyphs';

/** Builds a plain text Glide grid cell. */
export function textCell(data: string, opts?: Partial<{ readonly: boolean; displayData: string; allowOverlay: boolean; allowWrapping: boolean; align: 'left' | 'right' | 'center'; cursor?: React.CSSProperties['cursor']; themeOverride?: { bgCell?: string; textDark?: string; textMedium?: string; textLight?: string }; selectionRange?: number | readonly [number, number]; span: readonly [number, number]; role: GlideCellRole }>): GridCell {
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

/** Serializes the selection range into tab-separated clipboard text. Rows are flat objects read by column key. */
export function buildCopyText(rows: any[], columns: GlideColumnDef[], range: { x: number; y: number; width: number; height: number }): string {
  const { x, y, width, height } = range;
  const lines: string[] = [];
  for (let r = y; r < y + height; r++) {
    if (r >= rows.length) break;
    const cols: string[] = [];
    for (let c = x; c < x + width; c++) {
      const key = columns[c]?.key;
      if (!key || SYNTHETIC_COLUMN_KEYS.has(key)) continue;
      cols.push(escapeTableCopyField(String((rows[r] as any)[key] ?? '')));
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
export function buildCutPlan(rows: any[], columns: readonly GlideColumnDef[], range: { x: number; y: number; width: number; height: number }): { text: string; committers: CutCommit[] } {
  const { x, y, width, height } = range;
  const lines: string[] = [];
  const committers: CutCommit[] = [];
  for (let r = y; r < y + height; r++) {
    if (r >= rows.length) continue;
    const cols: string[] = [];
    for (let c = x; c < x + width; c++) {
      const key = columns[c]?.key;
      if (!key || SYNTHETIC_COLUMN_KEYS.has(key)) continue;
      cols.push(escapeTableCopyField(String((rows[r] as any)[key] ?? '')));
      committers.push({ row: r, colKey: key });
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
// (or several action glyphs) while remaining an editable text value. This
// cell keeps the same contracts — editable body, painted glyphs, copyData =
// text value only, lane clicks act + select first, Delete clears text and
// keeps the glyphs — and reuses the kit's glyph types + lane geometry helpers.

/** Kit glyphs plus the app's schedule/quantity state marks. */
export type MultiActionGlyphIcon = KitGlyphIcon | 'link' | 'pin' | 'formula' | 'open';

export interface MultiActionGlyphButton extends Omit<KitGlyphButton, 'icon'> {
  icon: MultiActionGlyphIcon;
}

/** The leading mark can inspect the state without entering the text editor. */
export interface MultiActionFieldState {
  icon?: MultiActionGlyphIcon;
  label: string;
  tone?: KitGlyphTone;
  inspect?: { label: string; run: () => void };
}

export interface MultiActionFieldCellData {
  kind: 'lemon-multi-action-field';
  value: string;
  displayValue?: string;
  placeholder?: string;
  state?: MultiActionFieldState;
  actions: MultiActionGlyphButton[];
  /** Width of ONE action lane (default `ACTION_LANE`). */
  lane: number;
  actionPlacement: ActionFieldPlacement;
}

export type MultiActionFieldCell = CustomCell<MultiActionFieldCellData>;

export interface MultiActionFieldCellOptions {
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
  actions?: MultiActionGlyphButton[];
  lane?: number;
  actionPlacement?: ActionFieldPlacement;
}

export function multiActionFieldCell(opts: MultiActionFieldCellOptions): MultiActionFieldCell {
  const { align, readonly = false, allowOverlay, role, span, cursor, themeOverride, state, actions = [], ...rest } = opts;
  const shown = rest.displayValue ?? rest.value ?? rest.placeholder ?? '';
  // Clipboard data is the edited value ONLY (never the state/action prose).
  // Accessible descriptions carry the state + action labels through the
  // grid's ARIA mirror instead.
  const copyData = shown;
  const actionLabel = [
    ...(state?.label ? [state.label] : []),
    ...actions.map(action => action.label),
    ...(state?.inspect ? [state.inspect.label] : []),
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
      value: rest.value,
      ...(rest.displayValue !== undefined ? { displayValue: rest.displayValue } : {}),
      ...(rest.placeholder !== undefined ? { placeholder: rest.placeholder } : {}),
      ...(state ? { state } : {}),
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
  const state = cell.data.state;
  const inspect = state?.inspect;
  if (!cell.data.actions?.length && !inspect) return cell;
  return {
    ...cell,
    data: {
      ...cell.data,
      state: inspect && state ? {
        ...state, inspect: { ...inspect, run: () => { beforeActivate(); inspect.run(); } },
      } : state,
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

let multiMeasureCtx: CanvasRenderingContext2D | null | undefined;
function multiMeasureText(theme: any, text: string): number {
  if (!text) return 0;
  if (typeof document === 'undefined') return 0;
  if (multiMeasureCtx === undefined) multiMeasureCtx = document.createElement('canvas').getContext('2d');
  if (!multiMeasureCtx) return 0;
  multiMeasureCtx.font = theme.baseFontFull ?? `${theme.baseFontStyle} ${theme.fontFamily}`;
  return multiMeasureCtx.measureText(text).width;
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
    const actions = data.actions ?? [];
    const laneWidth = data.lane ?? ACTION_LANE;
    const totalLane = actions.length * laneWidth;
    const placement = data.actionPlacement ?? 'trailing';
    const shownValue = data.displayValue !== undefined ? data.displayValue : data.value;
    const shown = shownValue || data.placeholder || '';
    const textWidth = placement === 'after-text' ? multiMeasureText(theme, shown) : 0;
    const pad = placement === 'after-text' ? ((theme as any).cellHorizontalPadding ?? 8) : 0;
    const geom = totalLane > 0
      ? actionFieldLaneGeometry(rect.width, totalLane, placement, textWidth, { padding: pad, gap: ACTION_LANE_GAP })
      : { laneStart: rect.width, laneWidth: 0, bodyWidth: rect.width };
    const bodyWidth = geom.bodyWidth;
    const state = data.state;
    const stateSize = Math.min(15, rect.height - 4);
    const textLeft = state?.icon ? ACTION_LANE : 2;
    const stateHit = !!state?.inspect && hoverX !== undefined && hoverX < Math.min(textLeft, bodyWidth);
    const textRect = {
      x: rect.x + textLeft,
      y: rect.y,
      width: Math.max(0, bodyWidth - textLeft - 2),
      height: rect.height,
    };

    if (state?.icon) {
      const color = multiToneColor(state.tone, theme, dark, stateHit || !!args.highlighted);
      multiGlyphPath(ctx, state.icon, rect.x + (textLeft - stateSize) / 2, rect.y + (rect.height - stateSize) / 2, stateSize, color);
    }
    if (textRect.width > 0 && (shownValue || data.placeholder)) {
      const isPlaceholder = !shownValue;
      const bodyTheme = {
        ...theme,
        cellHorizontalPadding: 0,
        ...(isPlaceholder ? { textDark: theme.textLight } : {}),
      } as any;
      ctx.save();
      ctx.beginPath();
      ctx.rect(textRect.x, textRect.y, textRect.width, textRect.height);
      ctx.clip();
      ctx.font = theme.baseFontFull ?? `${theme.baseFontStyle} ${theme.fontFamily}`;
      drawTextCell({ ctx, rect: textRect, theme: bodyTheme } as any, shown, cell.contentAlign as any);
      ctx.restore();
    }

    if (actions.length === 0) {
      if (hoverX !== undefined) args.overrideCursor?.('default');
      return;
    }
    const laneX = rect.x + geom.laneStart;
    const laneHit = hoverX !== undefined && isActionFieldLaneHit(
      hoverX, rect.width, totalLane, placement, textWidth,
      { padding: pad, gap: ACTION_LANE_GAP },
    );
    const hoverIndex = laneHit
      ? Math.min(actions.length - 1, Math.max(0, Math.floor((hoverX! - geom.laneStart) / laneWidth)))
      : -1;
    const hoverEnabled = (theme as any).glideHoverMode !== 'none';
    actions.forEach((action, index) => {
      const bx = laneX + index * laneWidth;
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
      const size = Math.max(10, Math.min(14, rect.height - 14));
      multiGlyphPath(
        ctx, action.icon,
        buttonRect.x + (buttonRect.width - size) / 2,
        rect.y + (rect.height - size) / 2,
        size,
        multiToneColor(action.tone, theme, dark, emphasized),
      );
    });
    if (hoverX !== undefined) args.overrideCursor?.(laneHit || stateHit ? 'pointer' : 'default');
  },
  onClick: ({ cell, posX, bounds, preventDefault, location, theme }) => {
    const data = cell.data;
    const actions = data.actions ?? [];
    if (actions.length === 0) return undefined;
    const laneWidth = data.lane ?? ACTION_LANE;
    const totalLane = actions.length * laneWidth;
    const placement = data.actionPlacement ?? 'trailing';
    const shownValue = data.displayValue !== undefined ? data.displayValue : data.value;
    const shown = shownValue || data.placeholder || '';
    const textWidth = placement === 'after-text' ? multiMeasureText(theme, shown) : 0;
    const pad = placement === 'after-text' ? ((theme as any).cellHorizontalPadding ?? 8) : 0;
    const hit = isActionFieldLaneHit(
      posX, bounds.width, totalLane, placement, textWidth,
      { padding: pad, gap: ACTION_LANE_GAP },
    );
    if (!hit) {
      if (posX < ACTION_LANE && data.state?.inspect) {
        data.state.inspect.run();
        preventDefault();
      }
      return undefined;
    }
    const geom = actionFieldLaneGeometry(bounds.width, totalLane, placement, textWidth, { padding: pad, gap: ACTION_LANE_GAP });
    const index = Math.min(actions.length - 1, Math.max(0, Math.floor((posX - geom.laneStart) / laneWidth)));
    const action = actions[index];
    MULTI_PRESS.set(multiPressKey(location?.[1] ?? 0, action.label), performance.now());
    action.onActivate?.();
    preventDefault();
    return undefined;
  },
  onDelete: cell => clearMultiActionFieldCell(cell),
};
