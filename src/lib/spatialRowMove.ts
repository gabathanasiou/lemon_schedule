import type { Scene, ScheduleRow } from '../types';
import { moveRows } from './scheduleOps';
import { rowLabel } from './a11yLabels';

export interface SpatialSection {
  index: number;
  rows: ScheduleRow[];
  daybreakRow?: ScheduleRow;
  label?: string;
  isPinned?: boolean;
}

export interface SpatialReorderResult {
  rows: ScheduleRow[];
  movedIds: string[];
  /** Position of the moved block inside the target list after the move. */
  position: number;
}

export interface SpatialSectionMoveResult {
  rows: ScheduleRow[];
  movedIds: string[];
  targetIndex: number;
  targetLabel: string;
  insertIndex: number;
}

export interface SpatialBoneyardMoveResult {
  rows: ScheduleRow[];
  movedIds: string[];
  insertIndex: number;
}

/** Rows a keyboard move may touch: never daybreaks, pinned, clipboard, or held. */
export function isMovableRow(
  row: ScheduleRow | undefined,
  blockedIds?: ReadonlySet<string>,
  allowDaybreaks = false,
): row is ScheduleRow {
  if (!row) return false;
  if (row.pinned) return false;
  if (row.type === 'DAYBREAK' && !allowDaybreaks) return false;
  if (row.containerId === -1) return false;
  if (blockedIds?.has(row.id)) return false;
  return true;
}

/** Selected movables in the visual order of `visualOrderIds`. */
export function orderMovableSelection(
  rows: readonly ScheduleRow[],
  selectedIds: readonly string[],
  visualOrderIds: readonly string[],
  blockedIds?: ReadonlySet<string>,
  allowDaybreaks = false,
): string[] {
  const selected = new Set(selectedIds);
  const byId = new Map(rows.map(r => [r.id, r]));
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of visualOrderIds) {
    if (!selected.has(id) || seen.has(id)) continue;
    if (isMovableRow(byId.get(id), blockedIds, allowDaybreaks)) {
      ordered.push(id);
      seen.add(id);
    }
  }
  return ordered;
}

function movableSet(
  rows: readonly ScheduleRow[],
  selectedIds: readonly string[],
  blockedIds?: ReadonlySet<string>,
  allowDaybreaks = false,
): Set<string> {
  const byId = new Map(rows.map(r => [r.id, r]));
  const set = new Set<string>();
  for (const id of selectedIds) {
    if (set.has(id)) continue;
    if (isMovableRow(byId.get(id), blockedIds, allowDaybreaks)) set.add(id);
  }
  return set;
}

/**
 * Move the selected block one step up/down inside one ordered visual list.
 * - `stripboard`: `orderIds` is the full visual stripboard list including
 *   pinned/daybreak rows. Crossing a daybreak moves a row into the adjacent
 *   day (before/after the daybreak); the pinned daybreak and a trailing
 *   closing daybreak are never crossed.
 * - `section`: `orderIds` is a calendar day cell's rows (closingAnchorId is
 *   that day's closing daybreak row). Edges return null — callers handle edge
 *   crossing to the adjacent day cell / boneyard.
 * - `boneyard`: `orderIds` is the boneyard list; rows stay in the boneyard.
 */
export function reorderRowBlock(
  rows: ScheduleRow[],
  orderIds: readonly string[],
  selectedIds: readonly string[],
  direction: -1 | 1,
  kind: 'stripboard' | 'section' | 'boneyard',
  blockedIds?: ReadonlySet<string>,
  closingAnchorId?: string,
  allowDaybreaks = false,
): SpatialReorderResult | null {
  const movable = movableSet(rows, selectedIds, blockedIds, allowDaybreaks);
  const selectedInOrder = orderIds.filter(id => movable.has(id));
  if (selectedInOrder.length === 0) return null;
  const byId = new Map(rows.map(r => [r.id, r]));

  const firstSelectedIdx = orderIds.indexOf(selectedInOrder[0]);
  if (firstSelectedIdx === -1) return null;
  const remaining = orderIds.filter(id => !movable.has(id));
  let unselectedBefore = 0;
  for (let i = 0; i < firstSelectedIdx; i++) {
    if (!movable.has(orderIds[i])) unselectedBefore++;
  }

  const insertIndex = direction > 0 ? unselectedBefore + 1 : unselectedBefore - 1;
  if (direction > 0 ? unselectedBefore >= remaining.length : unselectedBefore <= 0) return null;
  if (insertIndex < 0) return null;

  let beforeRowId: string | undefined;
  let afterRowId: string | undefined;
  let toContainer: 'boneyard' | undefined;

  if (kind === 'stripboard') {
    if (direction > 0) {
      if (insertIndex >= remaining.length) {
        const lastId = remaining[remaining.length - 1];
        const last = lastId ? byId.get(lastId) : undefined;
        if (!last || last.type === 'DAYBREAK') return null;
        afterRowId = last.id;
      } else {
        const anchorId = remaining[insertIndex];
        const anchor = byId.get(anchorId);
        if (!anchor || anchor.pinned) return null;
        beforeRowId = anchorId;
      }
    } else {
      const anchorId = remaining[insertIndex];
      const anchor = anchorId ? byId.get(anchorId) : undefined;
      if (!anchor || anchor.pinned) return null;
      beforeRowId = anchorId;
    }
  } else if (kind === 'section') {
    if (insertIndex < remaining.length) beforeRowId = remaining[insertIndex];
    else if (closingAnchorId) beforeRowId = closingAnchorId;
    else return null;
  } else {
    toContainer = 'boneyard';
    if (insertIndex < remaining.length) beforeRowId = remaining[insertIndex];
    else {
      const lastId = remaining[remaining.length - 1];
      if (!lastId) return null;
      afterRowId = lastId;
    }
  }

  const nextRows = moveRows(rows, {
    rowIds: selectedInOrder,
    ...(beforeRowId ? { beforeRowId } : {}),
    ...(afterRowId ? { afterRowId } : {}),
    ...(toContainer ? { toContainer } : {}),
  });
  return { rows: nextRows, movedIds: selectedInOrder, position: insertIndex };
}

/** Insert the selected block into a production section at a clamped index. */
export function moveRowBlockToSection(
  rows: ScheduleRow[],
  selectedIds: readonly string[],
  sections: readonly SpatialSection[],
  targetSectionIndex: number,
  insertIndex: number,
  blockedIds?: ReadonlySet<string>,
): SpatialSectionMoveResult | null {
  const movable = movableSet(rows, selectedIds, blockedIds);
  const movableIds = selectedIds.filter(id => movable.has(id));
  if (movableIds.length === 0) return null;
  const target = sections.find(s => s.index === targetSectionIndex);
  if (!target || target.isPinned) return null;
  const byId = new Map(rows.map(r => [r.id, r]));

  const targetIds = target.rows
    .map(r => r.id)
    .filter(id => !movable.has(id) && byId.has(id));
  const idx = Math.max(0, Math.min(insertIndex, targetIds.length));
  let beforeRowId: string | undefined;
  let afterRowId: string | undefined;
  if (idx < targetIds.length) {
    beforeRowId = targetIds[idx];
  } else if (target.daybreakRow) {
    beforeRowId = target.daybreakRow.id;
  } else if (targetIds.length > 0) {
    afterRowId = targetIds[targetIds.length - 1];
  } else {
    return null;
  }

  const nextRows = moveRows(rows, {
    rowIds: movableIds,
    ...(beforeRowId ? { beforeRowId } : {}),
    ...(afterRowId ? { afterRowId } : {}),
  });
  return {
    rows: nextRows,
    movedIds: movableIds,
    targetIndex: target.index,
    targetLabel: target.label?.trim() || `Day ${target.index}`,
    insertIndex: idx,
  };
}

/** Unschedule selected rows into the boneyard at a clamped visual index. */
export function moveRowBlockToBoneyard(
  rows: ScheduleRow[],
  selectedIds: readonly string[],
  boneyardOrderIds: readonly string[],
  insertIndex?: number,
  blockedIds?: ReadonlySet<string>,
): SpatialBoneyardMoveResult | null {
  const movable = movableSet(rows, selectedIds, blockedIds);
  const movableIds = selectedIds.filter(id => movable.has(id));
  if (movableIds.length === 0) return null;
  const remaining = boneyardOrderIds.filter(id => !movable.has(id) && rows.some(r => r.id === id));
  const idx = Math.max(0, Math.min(insertIndex ?? remaining.length, remaining.length));

  let beforeRowId: string | undefined;
  let afterRowId: string | undefined;
  if (idx < remaining.length) beforeRowId = remaining[idx];
  else if (remaining.length > 0) afterRowId = remaining[remaining.length - 1];

  const nextRows = moveRows(rows, {
    rowIds: movableIds,
    toContainer: 'boneyard',
    ...(beforeRowId ? { beforeRowId } : {}),
    ...(afterRowId ? { afterRowId } : {}),
  });
  return { rows: nextRows, movedIds: movableIds, insertIndex: idx };
}

/** Schedule/move selected rows onto the stripboard at a clamped visual index. */
export function moveRowBlockToStripboard(
  rows: ScheduleRow[],
  selectedIds: readonly string[],
  stripOrderIds: readonly string[],
  insertIndex: number,
  blockedIds?: ReadonlySet<string>,
): SpatialBoneyardMoveResult | null {
  const movable = movableSet(rows, selectedIds, blockedIds);
  const movableIds = selectedIds.filter(id => movable.has(id));
  if (movableIds.length === 0) return null;
  const byId = new Map(rows.map(r => [r.id, r]));
  const remaining = stripOrderIds.filter(id => !movable.has(id) && byId.has(id));
  const minIndex = remaining[0] && byId.get(remaining[0])?.pinned ? 1 : 0;
  const idx = Math.max(minIndex, Math.min(insertIndex, remaining.length));

  let beforeRowId: string | undefined;
  let afterRowId: string | undefined;
  if (idx < remaining.length) beforeRowId = remaining[idx];
  else if (remaining.length > 0) afterRowId = remaining[remaining.length - 1];

  const nextRows = moveRows(rows, {
    rowIds: movableIds,
    ...(beforeRowId ? { beforeRowId } : {}),
    ...(afterRowId ? { afterRowId } : {}),
    ...(beforeRowId || afterRowId ? {} : { toContainer: 'stripboard' as const }),
  });
  return { rows: nextRows, movedIds: movableIds, insertIndex: idx };
}

export type RowMoveTarget =
  | { kind: 'section'; label: string; position?: number }
  | { kind: 'boneyard'; position?: number }
  | { kind: 'within'; label: string; direction: 'up' | 'down'; position?: number };

/** Human live-region message for a spatial row move. */
export function rowMoveAnnouncement(args: {
  rows: readonly ScheduleRow[];
  scenes: readonly Scene[];
  movedIds: readonly string[];
  target: RowMoveTarget;
}): string {
  const { rows, scenes, movedIds, target } = args;
  const primary = rows.find(r => r.id === movedIds[0]);
  const label = primary ? rowLabel(primary, scenes) : 'Ribbon';
  const count = movedIds.length;
  const subject = count === 1 ? label : `${count} ribbons`;
  if (target.kind === 'boneyard') {
    const pos = target.position != null ? ` at position ${target.position + 1}` : '';
    return `Moved ${subject} to Boneyard${pos}.`;
  }
  if (target.kind === 'within') {
    const pos = target.position != null ? `, position ${target.position + 1}` : '';
    return `Moved ${subject} ${target.direction} within ${target.label}${pos}.`;
  }
  const pos = target.position != null ? `, position ${target.position + 1}` : '';
  return `Moved ${subject} to ${target.label}${pos}.`;
}
