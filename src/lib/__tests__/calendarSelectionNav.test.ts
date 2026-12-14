import { describe, it, expect } from 'vitest';
import {
  findCalendarCellForRow,
  findHorizontalCalendarTarget,
  horizontalSelectionTarget,
  resolveCalendarSelectionRegion,
  scheduledRowIdsInVisualOrder,
  stepVerticalSelection,
  tabSwitchRowId,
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

describe('tab switching and visual order', () => {
  it('flattens scheduled rows in visual order and toggles with the boneyard', () => {
    expect(scheduledRowIdsInVisualOrder(weeks)).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2', 'd1']);
    // Scheduled -> boneyard (forward first, backward last).
    expect(tabSwitchRowId(weeks, ['z1', 'z2'], ['a2'], 'a2', false)).toBe('z1');
    expect(tabSwitchRowId(weeks, ['z1', 'z2'], ['a2'], 'a2', true)).toBe('z2');
    // Boneyard -> scheduled (forward first, backward last).
    expect(tabSwitchRowId(weeks, ['z1', 'z2'], ['z1'], 'z1', false)).toBe('a1');
    expect(tabSwitchRowId(weeks, ['z1', 'z2'], ['z2'], 'z2', true)).toBe('d1');
  });

  it('returns null when there is no selection context or the target region is empty', () => {
    expect(tabSwitchRowId(weeks, ['z1'], [], null, false)).toBeNull();
    expect(tabSwitchRowId(weeks, [], ['a1'], 'a1', false)).toBeNull();
    const noScheduled: CalendarNavWeek[] = [[{ dateKey: 'd1', rowIds: [] }]];
    expect(tabSwitchRowId(noScheduled, ['z1'], ['z1'], 'z1', false)).toBeNull();
  });
});
