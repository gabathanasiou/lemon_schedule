import type { ScheduleRow } from '../types';
import { moveRows } from './scheduleOps';

export interface DaySectionLike {
  index: number;
  rows: ScheduleRow[];
  daybreakRow?: ScheduleRow;
  label?: string;
  isPinned?: boolean;
}

export interface MoveToAdjacentDayResult {
  rows: ScheduleRow[];
  movedIds: string[];
  targetIndex: number;
  targetLabel: string;
}

/**
 * Keyboard-accessible equivalent of dragging rows to another day: moves the
 * selected stripboard rows into the previous/next production section, placing
 * them at the end of that day (before its closing daybreak). Reuses the
 * canonical `moveRows` splice so fractional ordering and untouched-row
 * identity stay identical to the drag path.
 */
export function moveRowsToAdjacentDay(
  rows: ScheduleRow[],
  rowIds: Iterable<string>,
  direction: -1 | 1,
  sections: DaySectionLike[],
  blockedIds?: ReadonlySet<string>,
): MoveToAdjacentDayResult | null {
  const requested = [...new Set(rowIds)];
  if (requested.length === 0) return null;

  const byId = new Map(rows.map(r => [r.id, r]));
  const movable = requested.filter(id => {
    const row = byId.get(id);
    return !!row
      && row.type !== 'DAYBREAK'
      && !row.pinned
      && row.containerId === 1
      && !blockedIds?.has(id);
  });
  if (movable.length === 0) return null;

  const orderedSections = [...sections].sort((a, b) => a.index - b.index);
  const primarySectionPos = orderedSections.findIndex(s => s.rows.some(r => r.id === movable[0]));
  if (primarySectionPos === -1) return null;

  let targetPos = primarySectionPos + direction;
  while (targetPos >= 0 && targetPos < orderedSections.length && orderedSections[targetPos].isPinned) {
    targetPos += direction;
  }
  if (targetPos < 0 || targetPos >= orderedSections.length) return null;
  const target = orderedSections[targetPos];
  if (!target.daybreakRow) return null;

  const nextRows = moveRows(rows, { rowIds: movable, beforeRowId: target.daybreakRow.id });
  const label = target.label?.trim() || `Day ${target.index}`;
  return {
    rows: nextRows,
    movedIds: movable,
    targetIndex: target.index,
    targetLabel: label,
  };
}
