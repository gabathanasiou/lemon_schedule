/**
 * Pure keyboard-navigation helpers for the Calendar strips view (roadmap 391).
 * The grid mirrors what CalendarTab renders: one array per visual week row,
 * seven column slots per row, `null` for filler/blank slots, and only cells
 * that contain rendered ribbons are navigable destinations.
 */
export interface CalendarNavCell {
  dateKey: string;
  rowIds: string[];
}

export type CalendarNavSlot = CalendarNavCell | null;
export type CalendarNavWeek = CalendarNavSlot[];

export interface CalendarNavCellLocation {
  weekIndex: number;
  colIndex: number;
  cell: CalendarNavCell;
}

export interface CalendarSelectionRegion {
  region: 'boneyard' | 'scheduled';
  rowIds: string[];
  location?: CalendarNavCellLocation;
}

export interface VerticalSelectionResult {
  selectedIds: string[];
  /** Set when the anchor (lastClickedId) should move; null keeps the anchor (range extension). */
  nextAnchorId: string | null;
  focusId: string;
}

export function findCalendarCellForRow(
  weeks: readonly CalendarNavWeek[],
  rowId: string,
): CalendarNavCellLocation | null {
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      if (slot && slot.rowIds.includes(rowId)) {
        return { weekIndex, colIndex, cell: slot };
      }
    }
  }
  return null;
}

/** Resolve whether the current selection lives in the boneyard or a calendar day cell. */
export function resolveCalendarSelectionRegion(
  weeks: readonly CalendarNavWeek[],
  boneyardIds: readonly string[],
  selectedIds: readonly string[],
  anchorId: string | null,
): CalendarSelectionRegion | null {
  if (selectedIds.length === 0) return null;
  const boneyardSet = new Set(boneyardIds);
  const selectedSet = new Set(selectedIds);

  const resolveOne = (id: string | null): CalendarSelectionRegion | null => {
    if (!id) return null;
    if (boneyardSet.has(id)) return { region: 'boneyard', rowIds: [...boneyardIds] };
    const location = findCalendarCellForRow(weeks, id);
    if (location) return { region: 'scheduled', rowIds: [...location.cell.rowIds], location };
    return null;
  };

  if (anchorId && selectedSet.has(anchorId)) {
    const anchored = resolveOne(anchorId);
    if (anchored) return anchored;
  }
  for (const id of selectedIds) {
    const found = resolveOne(id);
    if (found) return found;
  }
  return resolveOne(anchorId);
}

export function scheduledRowIdsInVisualOrder(weeks: readonly CalendarNavWeek[]): string[] {
  const ids: string[] = [];
  for (const week of weeks) {
    for (const slot of week) {
      if (slot && slot.rowIds.length > 0) ids.push(...slot.rowIds);
    }
  }
  return ids;
}

/**
 * Plain Up/Down and Shift+Up/Down over one region list, matching the
 * stripboard's semantics exactly: plain clamps at the ends and moves the
 * anchor; Shift keeps the anchor and extends/contracts a contiguous range
 * (collapsing back toward the anchor when reversing direction).
 */
export function stepVerticalSelection(
  rowIds: readonly string[],
  selectedIds: readonly string[],
  anchorId: string | null,
  direction: -1 | 1,
  extend: boolean,
): VerticalSelectionResult | null {
  if (rowIds.length === 0) return null;
  const isDown = direction > 0;
  const currentIds = selectedIds.filter(id => rowIds.includes(id));

  if (extend) {
    const anchorIdx = anchorId ? rowIds.indexOf(anchorId) : -1;
    if (anchorIdx === -1) {
      return { selectedIds: [rowIds[0]], nextAnchorId: rowIds[0], focusId: rowIds[0] };
    }
    const indices = currentIds.map(id => rowIds.indexOf(id)).filter(idx => idx >= 0);
    let from: number;
    let to: number;
    if (indices.length === 0) {
      from = anchorIdx;
      to = isDown
        ? Math.min(anchorIdx + 1, rowIds.length - 1)
        : Math.max(anchorIdx - 1, 0);
    } else {
      const minIdx = Math.min(...indices);
      const maxIdx = Math.max(...indices);
      if (isDown) {
        if (minIdx < anchorIdx) { from = minIdx + 1; to = maxIdx; }
        else { from = anchorIdx; to = Math.min(maxIdx + 1, rowIds.length - 1); }
      } else {
        if (maxIdx > anchorIdx) { from = minIdx; to = maxIdx - 1; }
        else { from = Math.max(minIdx - 1, 0); to = anchorIdx; }
      }
    }
    return {
      selectedIds: rowIds.slice(from, to + 1),
      nextAnchorId: null,
      focusId: rowIds[isDown ? to : from],
    };
  }

  if (currentIds.length === 0) {
    return { selectedIds: [rowIds[0]], nextAnchorId: rowIds[0], focusId: rowIds[0] };
  }
  const refId = anchorId && currentIds.includes(anchorId)
    ? anchorId
    : (isDown ? currentIds[currentIds.length - 1] : currentIds[0]);
  const idx = rowIds.indexOf(refId);
  if (idx === -1) return null;
  if (isDown && idx < rowIds.length - 1) {
    const next = rowIds[idx + 1];
    return { selectedIds: [next], nextAnchorId: next, focusId: next };
  }
  if (!isDown && idx > 0) {
    const prev = rowIds[idx - 1];
    return { selectedIds: [prev], nextAnchorId: prev, focusId: prev };
  }
  return null;
}

/** Next navigable calendar cell in visual reading order (skips empty days/fillers). */
export function findHorizontalCalendarTarget(
  weeks: readonly CalendarNavWeek[],
  location: CalendarNavCellLocation,
  direction: -1 | 1,
): CalendarNavCellLocation | null {
  const navigable: CalendarNavCellLocation[] = [];
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      if (slot && slot.rowIds.length > 0) {
        navigable.push({ weekIndex, colIndex, cell: slot });
      }
    }
  }
  const currentIdx = navigable.findIndex(item =>
    item.weekIndex === location.weekIndex && item.colIndex === location.colIndex,
  ) >= 0
    ? navigable.findIndex(item => item.weekIndex === location.weekIndex && item.colIndex === location.colIndex)
    : navigable.findIndex(item => item.cell.dateKey === location.cell.dateKey);
  if (currentIdx === -1) return null;
  const target = navigable[currentIdx + direction];
  return target ?? null;
}

/** Horizontal Left/Right selection: neighbor day, same row index clamped to its count. */
export function horizontalSelectionTarget(
  weeks: readonly CalendarNavWeek[],
  location: CalendarNavCellLocation,
  currentRowId: string,
  direction: -1 | 1,
): { rowId: string; location: CalendarNavCellLocation } | null {
  const currentIndex = location.cell.rowIds.indexOf(currentRowId);
  const rowIndex = currentIndex >= 0 ? currentIndex : 0;
  const target = findHorizontalCalendarTarget(weeks, location, direction);
  if (!target || target.cell.rowIds.length === 0) return null;
  const clamped = Math.min(rowIndex, target.cell.rowIds.length - 1);
  return { rowId: target.cell.rowIds[clamped], location: target };
}

/** Remembered selection + scroll place for one calendar pane (day cells or boneyard). */
export interface CalendarPanePlace {
  selectedIds: string[];
  anchorId: string | null;
  scrollTop: number;
}

export interface RestoredPaneSelection {
  selectedIds: string[];
  anchorId: string;
}

/**
 * Restore a pane's remembered selection/anchor. Rows that no longer exist are
 * dropped; if nothing remembered remains (or there was no memory) fall back to
 * the pane's first row. Returns null when the target pane has no rows at all.
 */
export function restorePaneSelection(
  remembered: Pick<CalendarPanePlace, 'selectedIds' | 'anchorId'> | null | undefined,
  targetIds: readonly string[],
): RestoredPaneSelection | null {
  if (targetIds.length === 0) return null;
  const targetSet = new Set(targetIds);
  const selected = remembered ? remembered.selectedIds.filter(id => targetSet.has(id)) : [];
  if (selected.length === 0) {
    return { selectedIds: [targetIds[0]], anchorId: targetIds[0] };
  }
  const anchor = remembered?.anchorId && targetSet.has(remembered.anchorId)
    ? remembered.anchorId
    : selected[0];
  return { selectedIds: selected, anchorId: anchor };
}
