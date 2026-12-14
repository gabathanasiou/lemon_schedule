import { describe, it, expect } from 'vitest';
import {
  findCalendarCellForRow,
  findHorizontalCalendarTarget,
  horizontalSelectionTarget,
  resolveCalendarSelectionRegion,
  restorePaneSelection,
  scheduledRowIdsInVisualOrder,
  stepVerticalSelection,
  type CalendarNavWeek,
} from '../calendarSelectionNav';

// Two visual weeks of a month: Mon–Sun, with empty days and fillers.
const weeks: CalendarNavWeek[] = [
  [
    null,
    { dateKey: 'd1', rowIds: ['a1', 'a2', 'a3'] },
    { dateKey: 'd2', rowIds: [] },
    { dateKey: 'd3', rowIds: ['b1'] },
    { dateKey: 'd4', rowIds: ['c1', 'c2'] },
    null,
    null,
  ],
  [
    { dateKey: 'd5', rowIds: [] },
    { dateKey: 'd6', rowIds: ['d1'] },
    null,
    null,
    null,
    null,
    null,
  ],
];

describe('calendar selection region resolution', () => {
  it('resolves scheduled and boneyard selections and ignores unknown rows', () => {
    expect(resolveCalendarSelectionRegion(weeks, ['z1'], ['a2'], 'a2')).toMatchObject({
      region: 'scheduled', rowIds: ['a1', 'a2', 'a3'],
    });
    expect(resolveCalendarSelectionRegion(weeks, ['z1'], ['z1'], 'z1')).toEqual({
      region: 'boneyard', rowIds: ['z1'],
    });
    expect(resolveCalendarSelectionRegion(weeks, ['z1'], ['missing'], 'missing')).toBeNull();
    expect(findCalendarCellForRow(weeks, 'b1')).toMatchObject({ weekIndex: 0, colIndex: 3 });
  });
});

describe('stepVerticalSelection', () => {
  const day = ['a1', 'a2', 'a3'];

  it('plain Up/Down stays within the region and clamps at both ends', () => {
    expect(stepVerticalSelection(day, ['a1'], 'a1', 1, false)).toEqual({
      selectedIds: ['a2'], nextAnchorId: 'a2', focusId: 'a2',
    });
    expect(stepVerticalSelection(day, ['a3'], 'a3', 1, false)).toBeNull();
    expect(stepVerticalSelection(day, ['a1'], 'a1', -1, false)).toBeNull();
  });

  it('Shift+Down/Up extends and contracts a range anchored within the region', () => {
    // Anchor a1, extend down twice -> a1..a3; clamps at the end.
    expect(stepVerticalSelection(day, ['a1'], 'a1', 1, true)).toMatchObject({
      selectedIds: ['a1', 'a2'], nextAnchorId: null, focusId: 'a2',
    });
    expect(stepVerticalSelection(day, ['a1', 'a2'], 'a1', 1, true)).toMatchObject({
      selectedIds: ['a1', 'a2', 'a3'], nextAnchorId: null, focusId: 'a3',
    });
    expect(stepVerticalSelection(day, ['a1', 'a2', 'a3'], 'a1', 1, true)).toMatchObject({
      selectedIds: ['a1', 'a2', 'a3'], nextAnchorId: null, focusId: 'a3',
    });
    // Reversing contracts back toward the anchor (Stripboard scrolls to `from`).
    expect(stepVerticalSelection(day, ['a1', 'a2', 'a3'], 'a1', -1, true)).toMatchObject({
      selectedIds: ['a1', 'a2'], nextAnchorId: null, focusId: 'a1',
    });
    expect(stepVerticalSelection(day, ['a1', 'a2'], 'a1', -1, true)).toMatchObject({
      selectedIds: ['a1'], nextAnchorId: null, focusId: 'a1',
    });
    // Never leaks into rows outside this region.
    expect(stepVerticalSelection(day, ['a1', 'a2', 'a3'], 'a1', 1, true)!.selectedIds).toEqual(day);
    // Anchor outside the region selects its first row.
    expect(stepVerticalSelection(day, [], 'other', 1, true)).toEqual({
      selectedIds: ['a1'], nextAnchorId: 'a1', focusId: 'a1',
    });
  });
});

describe('horizontal calendar navigation', () => {
  it('moves to the neighboring day cell, skipping empty cells and wrapping rows', () => {
    const locD1 = findCalendarCellForRow(weeks, 'a1')!;
    // d1 -> right skips empty d2 -> d3
    expect(findHorizontalCalendarTarget(weeks, locD1, 1)!.cell.dateKey).toBe('d3');
    // d3 -> right = d4
    const locD3 = findCalendarCellForRow(weeks, 'b1')!;
    expect(findHorizontalCalendarTarget(weeks, locD3, 1)!.cell.dateKey).toBe('d4');
    // d4 -> right wraps to next week row, skipping fillers and empty d5 -> d6
    const locD4 = findCalendarCellForRow(weeks, 'c1')!;
    expect(findHorizontalCalendarTarget(weeks, locD4, 1)).toMatchObject({
      weekIndex: 1, colIndex: 1, cell: { dateKey: 'd6' },
    });
    // d6 -> left wraps back through empty d5/fillers to d4
    const locD6 = findCalendarCellForRow(weeks, 'd1')!;
    expect(findHorizontalCalendarTarget(weeks, locD6, -1)!.cell.dateKey).toBe('d4');
    // boundaries
    expect(findHorizontalCalendarTarget(weeks, locD1, -1)).toBeNull();
    expect(findHorizontalCalendarTarget(weeks, locD6, 1)).toBeNull();
  });

  it('picks the same row index and clamps to the target day count', () => {
    const locD1 = findCalendarCellForRow(weeks, 'a1')!;
    // d1 row index 2 (a3) -> d3 has 1 row -> clamped to b1
    expect(horizontalSelectionTarget(weeks, locD1, 'a3', 1)).toMatchObject({
      rowId: 'b1', location: { cell: { dateKey: 'd3' } },
    });
    const locD3 = findCalendarCellForRow(weeks, 'b1')!;
    // d3 row index 0 -> d4 row index 0 c1
    expect(horizontalSelectionTarget(weeks, locD3, 'b1', 1)).toMatchObject({ rowId: 'c1' });
  });
});

describe('visual order and pane placement restore', () => {
  it('flattens scheduled rows in visual order', () => {
    expect(scheduledRowIdsInVisualOrder(weeks)).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2', 'd1']);
  });

  it('restores remembered row/range and anchor, dropping removed rows', () => {
    expect(restorePaneSelection({ selectedIds: ['b1'], anchorId: 'b1' }, ['a1', 'a2', 'b1'])).toEqual({
      selectedIds: ['b1'], anchorId: 'b1',
    });
    expect(restorePaneSelection({ selectedIds: ['a1', 'a2', 'a3'], anchorId: 'a1' }, ['a1', 'a2', 'a3', 'b1'])).toEqual({
      selectedIds: ['a1', 'a2', 'a3'], anchorId: 'a1',
    });
    // Removed remembered row drops out; another remembered selected row survives.
    expect(restorePaneSelection({ selectedIds: ['gone', 'a2'], anchorId: 'gone' }, ['a1', 'a2'])).toEqual({
      selectedIds: ['a2'], anchorId: 'a2',
    });
  });

  it('falls back to first target row when nothing is remembered or all remembered rows are gone', () => {
    expect(restorePaneSelection(null, ['z1', 'z2'])).toEqual({ selectedIds: ['z1'], anchorId: 'z1' });
    expect(restorePaneSelection({ selectedIds: ['gone'], anchorId: 'gone' }, ['z1', 'z2'])).toEqual({
      selectedIds: ['z1'], anchorId: 'z1',
    });
    expect(restorePaneSelection({ selectedIds: ['z1'], anchorId: 'z1' }, [])).toBeNull();
  });
});

import {
  dayHeaderSelectionId,
  findCalendarLocationBySection,
  findVerticalCalendarTarget,
  horizontalHeaderTarget,
  parseDayHeaderSelectionId,
  productionCalendarLocations,
  restoreCalendarPanePlace,
} from '../calendarSelectionNav';

// Weeks with production section indices (empty production day d2 has rows []).
const prodWeeks: CalendarNavWeek[] = [
  [
    null,
    { dateKey: 'd1', rowIds: ['a1', 'a2'], sectionIndex: 1 },
    { dateKey: 'd2', rowIds: [], sectionIndex: 2 },
    { dateKey: 'd3', rowIds: ['b1'], sectionIndex: 3 },
  ],
  [
    { dateKey: 'd5', rowIds: [], sectionIndex: null },
    null,
    null,
    { dateKey: 'd7', rowIds: ['c1'], sectionIndex: 4 },
    null,
    null,
    null,
  ],
];

describe('day header selection + navigation', () => {
  it('encodes and resolves a production day header sentinel region', () => {
    const id = dayHeaderSelectionId(3);
    expect(parseDayHeaderSelectionId(id)).toBe(3);
    expect(parseDayHeaderSelectionId('row-id')).toBeNull();
    const region = resolveCalendarSelectionRegion(prodWeeks, ['z1'], [id], id)!;
    expect(region).toMatchObject({
      region: 'scheduled',
      dayHeader: { sectionIndex: 3 },
      location: { weekIndex: 0, colIndex: 3 },
    });
    expect(findCalendarLocationBySection(prodWeeks, 2)).toMatchObject({ weekIndex: 0, colIndex: 2 });
    expect(productionCalendarLocations(prodWeeks).map(l => l.cell.sectionIndex)).toEqual([1, 2, 3, 4]);
  });

  it('moves between visually adjacent production headers including empty days', () => {
    const loc = findCalendarLocationBySection(prodWeeks, 1)!;
    const right = horizontalHeaderTarget(prodWeeks, loc, 1)!;
    expect(right.sectionIndex).toBe(2); // empty production day is selectable as a header
    const right2 = horizontalHeaderTarget(prodWeeks, right.location, 1)!;
    expect(right2.sectionIndex).toBe(3);
    expect(horizontalHeaderTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 3)!, 1)!.sectionIndex).toBe(4);
    expect(horizontalHeaderTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 1)!, -1)).toBeNull();
    expect(horizontalHeaderTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 4)!, 1)).toBeNull();
  });

  it('finds vertically adjacent navigable/production day cells in the same weekday column', () => {
    // d1 col1 -> down: week1 col1 is filler null, week2? none => null
    expect(findVerticalCalendarTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 1)!, 1, 'rows')).toBeNull();
    // d3 col3 -> down to d7 (week1 col3) for both rows and production modes
    expect(findVerticalCalendarTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 3)!, 1, 'rows')!.cell.dateKey).toBe('d7');
    expect(findVerticalCalendarTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 3)!, 1, 'production')!.cell.dateKey).toBe('d7');
    // up from d7 returns d3
    expect(findVerticalCalendarTarget(prodWeeks, findCalendarLocationBySection(prodWeeks, 4)!, -1, 'production')!.cell.sectionIndex).toBe(3);
  });
});

describe('calendar pane restore with day headers', () => {
  it('restores a remembered day header when it still exists, with fallback to rows', () => {
    const id = dayHeaderSelectionId(3);
    expect(restoreCalendarPanePlace(
      { selectedIds: [id], anchorId: id, scrollTop: 40, dayHeaderSection: 3 },
      'scheduled', prodWeeks, ['z1'],
    )).toEqual({ selectedIds: [id], anchorId: id });
    // Removed section falls back to remembered rows then first row
    expect(restoreCalendarPanePlace(
      { selectedIds: [id], anchorId: id, scrollTop: 0, dayHeaderSection: 99 },
      'scheduled', prodWeeks, ['z1'],
    )).toEqual({ selectedIds: ['a1'], anchorId: 'a1' });
    expect(restoreCalendarPanePlace(
      { selectedIds: ['b1'], anchorId: 'b1', scrollTop: 0 },
      'scheduled', prodWeeks, ['z1'],
    )).toEqual({ selectedIds: ['b1'], anchorId: 'b1' });
  });
});
