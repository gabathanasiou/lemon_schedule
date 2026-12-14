import {
  restorePaneSelection,
  type PanePlace,
  type RestoredPaneSelection,
} from './paneSelection';

export { restorePaneSelection };
export type { RestoredPaneSelection };

/**
 * Pure keyboard-navigation helpers for the Calendar strips view (roadmap 391).
 * The grid mirrors what CalendarTab renders: one array per visual week row,
 * seven column slots per row, `null` for filler/blank slots, and only cells
 * that contain rendered ribbons are navigable row destinations. Production
 * day cells (even empty ones) are navigable day-header destinations.
 */
export interface CalendarNavCell {
  dateKey: string;
  rowIds: string[];
  /** Production section index (actual section.index) for a production day header. */
  sectionIndex?: number | null;
}

export type CalendarNavSlot = CalendarNavCell | null;
export type CalendarNavWeek = CalendarNavSlot[];

export interface CalendarNavCellLocation {
  weekIndex: number;
  colIndex: number;
  cell: CalendarNavCell;
}

export const DAY_HEADER_SELECTION_PREFIX = 'day-header:';

/** Selection sentinel for a Calendar production-day header (not a real row id). */
export function dayHeaderSelectionId(sectionIndex: number): string {
  return `${DAY_HEADER_SELECTION_PREFIX}${sectionIndex}`;
}

export function parseDayHeaderSelectionId(id: string | null | undefined): number | null {
  if (!id || !id.startsWith(DAY_HEADER_SELECTION_PREFIX)) return null;
  const n = Number(id.slice(DAY_HEADER_SELECTION_PREFIX.length));
  return Number.isInteger(n) ? n : null;
}

export interface CalendarSelectionRegion {
  region: 'boneyard' | 'scheduled';
  rowIds: string[];
  location?: CalendarNavCellLocation;
  /** Present when the selection is a production day header. */
  dayHeader?: { sectionIndex: number; location: CalendarNavCellLocation };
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

export function findCalendarLocationBySection(
  weeks: readonly CalendarNavWeek[],
  sectionIndex: number,
): CalendarNavCellLocation | null {
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      if (slot && slot.sectionIndex === sectionIndex) {
        return { weekIndex, colIndex, cell: slot };
      }
    }
  }
  return null;
}

export function findCalendarLocationByDateKey(
  weeks: readonly CalendarNavWeek[],
  dateKey: string,
): CalendarNavCellLocation | null {
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      if (slot && slot.dateKey === dateKey) {
        return { weekIndex, colIndex, cell: slot };
      }
    }
  }
  return null;
}

/** Resolve whether the current selection lives in the boneyard, a day cell, or a day header. */
export function resolveCalendarSelectionRegion(
  weeks: readonly CalendarNavWeek[],
  boneyardIds: readonly string[],
  selectedIds: readonly string[],
  anchorId: string | null,
): CalendarSelectionRegion | null {
  if (selectedIds.length === 0) return null;
  const boneyardSet = new Set(boneyardIds);
  const selectedSet = new Set(selectedIds);

  const headerOf = (id: string | null): CalendarSelectionRegion | null => {
    const sectionIndex = parseDayHeaderSelectionId(id);
    if (sectionIndex == null) return null;
    const location = findCalendarLocationBySection(weeks, sectionIndex);
    if (!location) return null;
    return {
      region: 'scheduled',
      rowIds: [...location.cell.rowIds],
      location,
      dayHeader: { sectionIndex, location },
    };
  };

  const resolveOne = (id: string | null): CalendarSelectionRegion | null => {
    if (!id) return null;
    const header = headerOf(id);
    if (header) return header;
    if (boneyardSet.has(id)) return { region: 'boneyard', rowIds: [...boneyardIds] };
    const location = findCalendarCellForRow(weeks, id);
    if (location) return { region: 'scheduled', rowIds: [...location.cell.rowIds], location };
    return null;
  };

  const headerCandidate = selectedIds.find(id => parseDayHeaderSelectionId(id) != null);
  if (headerCandidate) {
    const header = headerOf(headerCandidate);
    if (header) return header;
  }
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

/** Production day cells in visual reading order (including empty production days). */
export function productionCalendarLocations(weeks: readonly CalendarNavWeek[]): CalendarNavCellLocation[] {
  const out: CalendarNavCellLocation[] = [];
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      if (slot && slot.sectionIndex != null) out.push({ weekIndex, colIndex, cell: slot });
    }
  }
  return out;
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

/**
 * Next navigable calendar cell in visual reading order, skipping empty days
 * and filler slots. With mode 'rows' only cells that contain ribbons count;
 * with mode 'production' every production day cell (even empty) counts.
 */
export function findHorizontalCalendarTarget(
  weeks: readonly CalendarNavWeek[],
  location: CalendarNavCellLocation,
  direction: -1 | 1,
  mode: 'rows' | 'production' = 'rows',
): CalendarNavCellLocation | null {
  const navigable: CalendarNavCellLocation[] = [];
  for (let weekIndex = 0; weekIndex < weeks.length; weekIndex++) {
    const week = weeks[weekIndex];
    for (let colIndex = 0; colIndex < week.length; colIndex++) {
      const slot = week[colIndex];
      const ok = slot && (mode === 'rows' ? slot.rowIds.length > 0 : slot.sectionIndex != null);
      if (slot && ok) navigable.push({ weekIndex, colIndex, cell: slot });
    }
  }
  let currentIdx = navigable.findIndex(item =>
    item.weekIndex === location.weekIndex && item.colIndex === location.colIndex,
  );
  if (currentIdx === -1) {
    currentIdx = navigable.findIndex(item => item.cell.dateKey === location.cell.dateKey);
  }
  if (currentIdx === -1) return null;
  return navigable[currentIdx + direction] ?? null;
}

/** Vertically adjacent calendar cell in the same weekday column (skipping fillers/empty cells). */
export function findVerticalCalendarTarget(
  weeks: readonly CalendarNavWeek[],
  location: CalendarNavCellLocation,
  direction: -1 | 1,
  mode: 'rows' | 'production' = 'rows',
): CalendarNavCellLocation | null {
  for (let weekIndex = location.weekIndex + direction; weekIndex >= 0 && weekIndex < weeks.length; weekIndex += direction) {
    const week = weeks[weekIndex];
    const slot = week[location.colIndex];
    if (!slot) continue;
    if (mode === 'rows' ? slot.rowIds.length > 0 : slot.sectionIndex != null) {
      return { weekIndex, colIndex: location.colIndex, cell: slot };
    }
  }
  return null;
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
  const target = findHorizontalCalendarTarget(weeks, location, direction, 'rows');
  if (!target || target.cell.rowIds.length === 0) return null;
  const clamped = Math.min(rowIndex, target.cell.rowIds.length - 1);
  return { rowId: target.cell.rowIds[clamped], location: target };
}

/** Horizontal Left/Right on a day header: adjacent production day header cell. */
export function horizontalHeaderTarget(
  weeks: readonly CalendarNavWeek[],
  location: CalendarNavCellLocation,
  direction: -1 | 1,
): { sectionIndex: number; location: CalendarNavCellLocation } | null {
  const target = findHorizontalCalendarTarget(weeks, location, direction, 'production');
  if (!target || target.cell.sectionIndex == null) return null;
  return { sectionIndex: target.cell.sectionIndex, location: target };
}

/** Remembered selection + scroll place for one calendar pane (day cells or boneyard). */
export interface CalendarPanePlace extends PanePlace {
  /** Remembered Calendar day header selection (production section index). */
  dayHeaderSection?: number | null;
  /** Remembered day cell date + insertion row index (for Alt+Right return from boneyard). */
  dateKey?: string | null;
  rowIndex?: number | null;
}

export type CalendarPaneMemory = {
  scheduled: CalendarPanePlace | null;
  boneyard: CalendarPanePlace | null;
};

/**
 * Restore a calendar pane's remembered place. The scheduled pane restores a
 * remembered day header when that production day still exists; otherwise it
 * restores remembered rows, falling back to the pane's first row (or first
 * production day header when there are no rows at all).
 */
export function restoreCalendarPanePlace(
  remembered: CalendarPanePlace | null | undefined,
  targetPane: 'scheduled' | 'boneyard',
  weeks: readonly CalendarNavWeek[],
  boneyardIds: readonly string[],
): RestoredPaneSelection | null {
  if (targetPane === 'boneyard') {
    return restorePaneSelection(remembered, boneyardIds);
  }
  if (remembered?.dayHeaderSection != null) {
    const section = remembered.dayHeaderSection;
    if (findCalendarLocationBySection(weeks, section)) {
      const id = dayHeaderSelectionId(section);
      return { selectedIds: [id], anchorId: id };
    }
  }
  const scheduledIds = scheduledRowIdsInVisualOrder(weeks);
  const restored = restorePaneSelection(remembered, scheduledIds);
  if (restored) return restored;
  const firstProd = productionCalendarLocations(weeks)[0];
  if (firstProd && firstProd.cell.sectionIndex != null) {
    const id = dayHeaderSelectionId(firstProd.cell.sectionIndex);
    return { selectedIds: [id], anchorId: id };
  }
  return null;
}
