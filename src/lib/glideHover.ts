import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { DataEditorRef, GridCell, Item, Theme } from '@glideapps/glide-data-grid';
import { withGlideRoleSurface } from '@gabriel/ui-kit/glide-controls';
import {
  isGlideCellHovered,
  normalizeGlideHoverMode,
  type GlideHoverMode,
} from './glideRoles';

/**
 * Shared Glide hover paint model for the raw-`DataEditor` surfaces (Breakdown
 * and the database Glide shell) — roadmap 416 R2. `hoverMode` is honoured
 * consistently with `InlineGlideTable`/`GlideSheet`: `cell` washes the hovered
 * cell, `row` washes the hovered row, `none` paints nothing (focus, clicks,
 * tooltips and touch keep working). The hook tracks the hovered cell, damages
 * only the affected cell(s)/row(s) and exposes `isHovered(col, row)` for the
 * host's `getCellContent` to tint role surfaces.
 */

export interface GlideHoveredCell {
  col: number;
  row: number;
}

export const GLIDE_HOVER_COLORS = {
  light: { editable: '#fbfbfc', readonly: '#e4e4e7', calculated: '#e3ebf3' },
  dark: { editable: '#1f1f22', readonly: '#27272a', calculated: '#283646' },
} as const;

/** Cells to repaint when the hovered target changes under the policy. */
export function glideHoverDamageCells(
  prev: GlideHoveredCell | null,
  next: GlideHoveredCell | null,
  mode: GlideHoverMode | undefined | null,
  colCount: number,
): Item[] {
  const policy = normalizeGlideHoverMode(mode);
  if (policy === 'none' || colCount <= 0) return [];
  const out = new Map<string, Item>();
  const add = (col: number, row: number) => {
    if (col >= 0 && col < colCount && row >= 0) out.set(`${col}:${row}`, [col, row]);
  };
  if (policy === 'cell') {
    if (prev) add(prev.col, prev.row);
    if (next) add(next.col, next.row);
  } else {
    const rows = new Set<number>();
    if (prev) rows.add(prev.row);
    if (next) rows.add(next.row);
    for (const row of rows) for (let col = 0; col < colCount; col++) add(col, row);
  }
  return [...out.values()];
}

/** Apply the hover wash to a text cell without overriding a caller's own band
 *  tint (budget/status colours keep their surface). */
export function applyGlideHoverTint(cell: GridCell, hovered: boolean, bg: string | undefined): GridCell {
  if (!hovered || !bg) return cell;
  const cellTheme = (cell as { themeOverride?: Partial<Theme> }).themeOverride;
  if (cellTheme?.bgCell) return cell;
  // Automatic hover surface, not a deliberate tint: keep the legacy opaque
  // selection tint (the fork washes only unmarked tints).
  return withGlideRoleSurface(cell, bg) as GridCell;
}

export interface GlideHoverState {
  effectiveHoverMode: GlideHoverMode;
  hoveredCellRef: React.MutableRefObject<GlideHoveredCell | null>;
  isHovered: (col: number, row: number) => boolean;
  onItemHovered: (args: any) => void;
  clearHover: () => void;
}

/** Cells that need repainting to strip a stale hover wash after a layout
 *  change: only the previously hovered cell/row, clipped to the new bounds.
 *  Never allocates a full rows × cols grid. */
export function glideHoverResetCells(
  prev: GlideHoveredCell | null,
  mode: GlideHoverMode | undefined | null,
  rowCount: number,
  colCount: number,
): Item[] {
  if (!prev || rowCount <= 0 || colCount <= 0) return [];
  return glideHoverDamageCells(prev, null, mode, colCount)
    .filter(([c, r]) => c >= 0 && c < colCount && r >= 0 && r < rowCount);
}

export function useGlideHoverState(opts: {
  hoverMode?: GlideHoverMode | null;
  gridRef: React.RefObject<DataEditorRef | null>;
  rowCount: number;
  colCount: number;
  /** Optional identity of the row order/keys — when it changes (filter,
   *  delete, reorder) a stationary pointer must not tint a different record. */
  rowSignature?: string;
}): GlideHoverState {
  const { hoverMode, gridRef, rowCount, colCount, rowSignature = '' } = opts;
  const effectiveHoverMode = normalizeGlideHoverMode(hoverMode);
  const hoveredCellRef = useRef<GlideHoveredCell | null>(null);
  const rowCountRef = useRef(rowCount);
  rowCountRef.current = rowCount;
  const colCountRef = useRef(colCount);
  colCountRef.current = colCount;

  const damage = useCallback((cells: Item[]) => {
    if (cells.length === 0) return;
    gridRef.current?.updateCells(cells.map(cell => ({ cell })));
  }, [gridRef]);

  const setHovered = useCallback((next: GlideHoveredCell | null) => {
    const prev = hoveredCellRef.current;
    if (prev?.col === next?.col && prev?.row === next?.row) return;
    hoveredCellRef.current = next;
    damage(glideHoverDamageCells(prev, next, effectiveHoverMode, colCountRef.current));
  }, [damage, effectiveHoverMode]);

  const onItemHovered = useCallback((args: any) => {
    const loc = args?.location;
    const row = args?.kind === 'cell' && loc && loc[1] >= 0 && loc[1] < rowCountRef.current ? loc[1] : null;
    const col = args?.kind === 'cell' && loc ? loc[0] : null;
    setHovered(row == null || col == null ? null : { col, row });
  }, [setHovered]);

  const clearHover = useCallback(() => setHovered(null), [setHovered]);

  // Hover policy change / row-count / column-count / row-order change: clear
  // the hovered target and repaint ONLY the cells that could still carry its
  // wash (the old hovered cell under `cell`, or that row under `row`). The
  // first render (mount) only initializes — no full-grid damage allocation.
  const layoutKeyRef = useRef({
    mode: effectiveHoverMode,
    rows: rowCount,
    cols: colCount,
    signature: rowSignature,
    mounted: false,
  });
  useEffect(() => {
    const prevLayout = layoutKeyRef.current;
    layoutKeyRef.current = {
      mode: effectiveHoverMode,
      rows: rowCount,
      cols: colCount,
      signature: rowSignature,
      mounted: true,
    };
    if (!prevLayout.mounted) {
      hoveredCellRef.current = null;
      return;
    }
    const prevHover = hoveredCellRef.current;
    hoveredCellRef.current = null;
    if (!prevHover) return;
    const changed = prevLayout.mode !== effectiveHoverMode
      || prevLayout.rows !== rowCount
      || prevLayout.cols !== colCount
      || prevLayout.signature !== rowSignature;
    if (!changed) return;
    damage(glideHoverResetCells(prevHover, prevLayout.mode, rowCount, colCount));
  }, [effectiveHoverMode, rowCount, colCount, rowSignature, damage]);

  const isHovered = useCallback((col: number, row: number) => isGlideCellHovered(
    effectiveHoverMode,
    hoveredCellRef.current ? [hoveredCellRef.current.col, hoveredCellRef.current.row] : null,
    col,
    row,
  ), [effectiveHoverMode]);

  return useMemo<GlideHoverState>(() => ({
    effectiveHoverMode,
    hoveredCellRef,
    isHovered,
    onItemHovered,
    clearHover,
  }), [effectiveHoverMode, isHovered, onItemHovered, clearHover]);
}
