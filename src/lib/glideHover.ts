import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { DataEditorRef, GridCell, Item, Theme } from '@glideapps/glide-data-grid';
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
  return {
    ...cell,
    themeOverride: {
      ...(cellTheme ?? {}),
      bgCell: bg,
      bgCellMedium: bg,
    },
  } as GridCell;
}

export interface GlideHoverState {
  effectiveHoverMode: GlideHoverMode;
  hoveredCellRef: React.MutableRefObject<GlideHoveredCell | null>;
  isHovered: (col: number, row: number) => boolean;
  onItemHovered: (args: any) => void;
  clearHover: () => void;
}

export function useGlideHoverState(opts: {
  hoverMode?: GlideHoverMode | null;
  gridRef: React.RefObject<DataEditorRef | null>;
  rowCount: number;
  colCount: number;
}): GlideHoverState {
  const { hoverMode, gridRef, rowCount, colCount } = opts;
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

  // Hover policy change / row-count change: clear the hovered target and
  // repaint the grid so stale washes never survive a policy switch.
  useEffect(() => {
    hoveredCellRef.current = null;
    const cells: Item[] = [];
    for (let r = 0; r < rowCountRef.current; r++) {
      for (let c = 0; c < colCountRef.current; c++) cells.push([c, r]);
    }
    damage(cells);
  }, [effectiveHoverMode, damage]);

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
