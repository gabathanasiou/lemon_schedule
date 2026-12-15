import { describe, expect, it } from 'vitest';
import { CompactSelection, type GridSelection } from '@glideapps/glide-data-grid';
import {
  canReorderGlideShellColumn,
  deferGlidePickerOpen,
  glideManagerHoverColor,
  glideManagerRowTheme,
  glideRowSelected,
  glideScopedCategoryKey,
  glideSelectedRowIndices,
  isGlideCopySyntheticKey,
  projectGlideCopyColumns,
  quietDestructiveGlyphs,
} from '../glideShellRows';

function selection(parts: {
  rows?: number[];
  cell?: [number, number];
  range?: { x: number; y: number; width: number; height: number };
  rangeStack?: { x: number; y: number; width: number; height: number }[];
}): GridSelection {
  let rows = CompactSelection.empty();
  for (const r of parts.rows ?? []) rows = rows.add(r);
  return {
    columns: CompactSelection.empty(),
    rows,
    current: parts.cell || parts.range
      ? {
          cell: parts.cell ?? ([parts.range!.x, parts.range!.y] as [number, number]),
          range: parts.range ?? { x: parts.cell![0], y: parts.cell![1], width: 1, height: 1 },
          rangeStack: parts.rangeStack ?? [],
        }
      : undefined,
  } as GridSelection;
}

describe('glideShellRows — row paint', () => {
  it('stripes data rows white / subtle neutral and leaves the trailing row plain', () => {
    expect(glideManagerRowTheme(0, 3)?.bgCell).toBe('#ffffff');
    expect(glideManagerRowTheme(1, 3)?.bgCell).toBe('#fafafa');
    expect(glideManagerRowTheme(2, 3)?.bgCell).toBe('#ffffff');
    expect(glideManagerRowTheme(3, 3)).toBeUndefined();
    expect(glideManagerRowTheme(-1, 3)).toBeUndefined();
  });

  it('keeps hover distinct from both stripe colours', () => {
    expect(glideManagerHoverColor(false)).toBe('#f1f2f4');
    expect(glideManagerHoverColor(true)).toBe('#e4e4e7');
  });

  it('quietens destructive glyphs at rest while preserving labels and activation', () => {
    let fired = 0;
    const trash: any = {
      kind: 'custom',
      data: { kind: 'kit-glyph', icon: 'trash', label: 'Delete Bailey', tone: 'danger', onActivate: () => { fired += 1; } },
    };
    const rest = quietDestructiveGlyphs(trash) as any;
    expect(rest.data.tone).toBe('neutral');
    expect(rest.data.label).toBe('Delete Bailey');
    rest.data.onActivate();
    expect(fired).toBe(1);
    // Under the pointer the danger tone stays.
    expect((quietDestructiveGlyphs(trash, { hovered: true }) as any).data.tone).toBe('danger');

    const group: any = {
      kind: 'custom',
      data: {
        kind: 'kit-glyph-group',
        buttons: [
          { icon: 'info', label: 'View Bailey', tone: 'neutral' },
          { icon: 'trash', label: 'Delete Bailey', tone: 'danger' },
        ],
      },
    };
    expect((quietDestructiveGlyphs(group) as any).data.buttons.map((b: any) => b.tone)).toEqual(['neutral', 'neutral']);
    // Original cell is untouched (no mutation).
    expect(group.data.buttons[1].tone).toBe('danger');

    const field: any = {
      kind: 'custom',
      data: { kind: 'kit-action-field', value: '12 Main St', action: { icon: 'pin', label: 'Pin', tone: 'danger' } },
    };
    expect((quietDestructiveGlyphs(field) as any).data.action.tone).toBe('neutral');
  });
});

describe('glideShellRows — row selection context', () => {
  it('is true for the focused row, selected rows and any covered range', () => {
    const focused = selection({ cell: [2, 3] });
    expect(glideRowSelected(focused, 3)).toBe(true);
    expect(glideRowSelected(focused, 2)).toBe(false);

    const ranged = selection({ range: { x: 1, y: 2, width: 2, height: 3 } });
    expect(glideRowSelected(ranged, 2)).toBe(true);
    expect(glideRowSelected(ranged, 4)).toBe(true);
    expect(glideRowSelected(ranged, 5)).toBe(false);

    const stacked = selection({ cell: [0, 6], rangeStack: [{ x: 0, y: 1, width: 1, height: 1 }] });
    expect(glideRowSelected(stacked, 1)).toBe(true);

    const rowSelected = selection({ rows: [5] });
    expect(glideRowSelected(rowSelected, 5)).toBe(true);
    expect(glideRowSelected(rowSelected, 4)).toBe(false);
    expect(glideRowSelected(undefined, 0)).toBe(false);
  });

  it('lists bounded selected rows for repaint diffing', () => {
    const ranged = selection({ range: { x: 0, y: 1, width: 1, height: 3 }, rows: [5, 99] });
    expect(glideSelectedRowIndices(ranged, 6)).toEqual([1, 2, 3, 5]);
    expect(glideSelectedRowIndices(undefined, 6)).toEqual([]);
  });
});

describe('glideShellRows — drag guard and scoped add', () => {
  const columns = [
    { key: 'actions' },
    { key: 'name' },
    { key: 'phone' },
    { key: 'email' },
    { key: 'role' },
  ];
  const specs = [
    { key: 'name', group: 'Person', locked: false },
    { key: 'phone', group: 'Contact' },
    { key: 'email', group: 'Contact' },
    { key: 'role', group: 'Role' },
  ];

  it('allows same-zone, same-group moves between visible keys only', () => {
    expect(canReorderGlideShellColumn(columns, specs, [], 2, 3)).toBe(true); // phone ↔ email
    expect(canReorderGlideShellColumn(columns, specs, [], 3, 2)).toBe(true);
    // Cross-group, actions lane, locked/self/out-of-range are rejected.
    expect(canReorderGlideShellColumn(columns, specs, [], 2, 4)).toBe(false);
    expect(canReorderGlideShellColumn(columns, specs, [], 1, 2)).toBe(false);
    expect(canReorderGlideShellColumn(columns, specs, [], 0, 2)).toBe(false);
    expect(canReorderGlideShellColumn(columns, specs, [], 2, 2)).toBe(false);
    expect(canReorderGlideShellColumn(columns, specs, [], 2, 9)).toBe(false);
    expect(canReorderGlideShellColumn(columns, [{ ...specs[0], locked: true }, ...specs.slice(1)], [], 1, 2)).toBe(false);
  });

  it('rejects moves between frozen and unfrozen zones', () => {
    expect(canReorderGlideShellColumn(columns, specs, ['phone'], 2, 3)).toBe(false);
    expect(canReorderGlideShellColumn(columns, specs, ['phone'], 3, 2)).toBe(false);
  });

  it('derives the scoped category only when every visible row shares one', () => {
    expect(glideScopedCategoryKey([{ categoryKey: 'a' }, { categoryKey: 'a' }])).toBe('a');
    expect(glideScopedCategoryKey([{ categoryKey: 'a' }, { categoryKey: 'b' }])).toBeUndefined();
    expect(glideScopedCategoryKey([])).toBeUndefined();
  });

  it('defers picker overlay opening to the scheduled frame after selection', () => {
    let scheduled: (() => void) | null = null;
    let opened = 0;
    deferGlidePickerOpen(() => { opened += 1; }, cb => { scheduled = cb; });
    expect(opened).toBe(0);
    expect(typeof scheduled).toBe('function');
    scheduled!();
    expect(opened).toBe(1);
  });

  it('whole-table copy projection skips synthetic action/lock/info lanes but keeps data columns', () => {
    for (const key of ['actions', 'idLock', 'info', 'disclosure', '__actions', '__info', '']) {
      expect(isGlideCopySyntheticKey(key)).toBe(true);
    }
    for (const key of ['boardId', 'name', 'occ', 'day_work', 'startDate']) {
      expect(isGlideCopySyntheticKey(key)).toBe(false);
    }
    const cols = [
      { key: 'actions', label: '' },
      { key: 'boardId', label: 'Board ID' },
      { key: 'idLock', label: 'Lock' },
      { key: 'name', label: 'Name' },
      { key: 'startDate', label: 'Start' },
    ];
    expect(projectGlideCopyColumns(cols)).toEqual([
      { key: 'boardId', label: 'Board ID' },
      { key: 'name', label: 'Name' },
      { key: 'startDate', label: 'Start' },
    ]);
  });
});
