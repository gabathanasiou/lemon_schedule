import { describe, it, expect } from 'vitest';
import type { ScheduleRow } from '../../types';
import {
  moveRowBlockToBoneyard,
  moveRowBlockToSection,
  moveRowBlockToStripboard,
  orderMovableSelection,
  reorderRowBlock,
  rowMoveAnnouncement,
  type SpatialSection,
} from '../spatialRowMove';

const row = (id: string, over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id, type: 'SCENE', containerId: 1, order: 0, ...over,
});
const pinned = (): ScheduleRow => ({ id: 'pinned', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true });
const daybreak = (id: string): ScheduleRow => ({
  id, type: 'DAYBREAK', containerId: 1, order: 0, daybreakCallTime: '08:00',
});

function fixture() {
  const rows = [
    pinned(),
    row('a', { order: 1 }), row('b', { order: 2 }), row('c', { order: 3 }),
    daybreak('d1'),
    row('d', { order: 5 }), row('e', { order: 6 }),
    daybreak('d2'),
    row('z1', { containerId: null, order: 8 }),
    row('z2', { containerId: null, order: 9 }),
  ].map((r, i) => ({ ...r, order: i }));
  const byId = new Map(rows.map(r => [r.id, r]));
  const sections: SpatialSection[] = [
    { index: 0, rows: [], daybreakRow: rows[0], isPinned: true, label: '' },
    { index: 1, rows: [byId.get('a')!, byId.get('b')!, byId.get('c')!], daybreakRow: byId.get('d1')!, label: 'Day 1' },
    { index: 2, rows: [byId.get('d')!, byId.get('e')!], daybreakRow: byId.get('d2')!, label: 'Day 2' },
  ];
  const stripIds = rows.filter(r => r.containerId === 1).map(r => r.id);
  const boneyardIds = ['z1', 'z2'];
  return { rows, sections, stripIds, boneyardIds };
}
const stripContent = (rows: ScheduleRow[]) =>
  rows.filter(r => r.containerId === 1 && r.type !== 'DAYBREAK').sort((a, b) => a.order - b.order).map(r => r.id);
const fullStrip = (rows: ScheduleRow[]) =>
  rows.filter(r => r.containerId === 1).sort((a, b) => a.order - b.order).map(r => r.id);

describe('orderMovableSelection', () => {
  it('orders selected movable rows by visual order and skips daybreaks, pinned and blocked rows', () => {
    const { rows, stripIds } = fixture();
    expect(orderMovableSelection(rows, ['c', 'pinned', 'd1', 'a', 'missing'], stripIds)).toEqual(['a', 'c']);
    expect(orderMovableSelection(rows, ['a', 'b'], stripIds, new Set(['a']))).toEqual(['b']);
  });
});

describe('reorderRowBlock - stripboard', () => {
  it('reorders within a day and clamps at day/pinned edges', () => {
    const { rows, stripIds } = fixture();
    const down = reorderRowBlock(rows, stripIds, ['b'], 1, 'stripboard')!;
    expect(stripContent(down.rows)).toEqual(['a', 'c', 'b', 'd', 'e']);
    const up = reorderRowBlock(rows, stripIds, ['c'], -1, 'stripboard')!;
    expect(stripContent(up.rows)).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(reorderRowBlock(rows, stripIds, ['a'], -1, 'stripboard')).toBeNull();
  });

  it('crosses daybreak boundaries moving into the adjacent day', () => {
    const { rows, stripIds } = fixture();
    // c (last of Day 1) down crosses d1 into the top of Day 2.
    const down = reorderRowBlock(rows, stripIds, ['c'], 1, 'stripboard')!;
    expect(fullStrip(down.rows)).toEqual(['pinned', 'a', 'b', 'd1', 'c', 'd', 'e', 'd2']);
    // d (first of Day 2) up crosses d1 into the end of Day 1.
    const up = reorderRowBlock(rows, stripIds, ['d'], -1, 'stripboard')!;
    expect(fullStrip(up.rows)).toEqual(['pinned', 'a', 'b', 'c', 'd', 'd1', 'e', 'd2']);
    // e (last of final day) cannot cross the trailing closing daybreak.
    expect(reorderRowBlock(rows, stripIds, ['e'], 1, 'stripboard')).toBeNull();
  });

  it('preserves multi-row block order and honours held/blocked rows', () => {
    const { rows, stripIds } = fixture();
    const down = reorderRowBlock(rows, stripIds, ['a', 'b'], 1, 'stripboard')!;
    expect(down.movedIds).toEqual(['a', 'b']);
    expect(stripContent(down.rows)).toEqual(['c', 'a', 'b', 'd', 'e']);
    expect(reorderRowBlock(rows, stripIds, ['b'], 1, 'stripboard', new Set(['b']))).toBeNull();
    const partial = reorderRowBlock(rows, stripIds, ['a', 'b'], 1, 'stripboard', new Set(['b']))!;
    expect(partial.movedIds).toEqual(['a']);
    expect(stripContent(partial.rows)).toEqual(['b', 'a', 'c', 'd', 'e']);
  });
});

describe('reorderRowBlock - section and boneyard', () => {
  it('reorders inside a calendar day cell and clamps at the day edge', () => {
    const rows = [
      ...['a', 'b', 'c'].map((id, i) => row(id, { order: i })),
      row('db', { type: 'DAYBREAK', order: 3 }),
    ];
    const secIds = ['a', 'b', 'c'];
    const res = reorderRowBlock(rows, secIds, ['b'], 1, 'section', undefined, 'db')!;
    const sorted = res.rows.sort((x, y) => x.order - y.order).map(r => r.id);
    expect(sorted).toEqual(['a', 'c', 'b', 'db']);
    expect(reorderRowBlock(rows, secIds, ['a'], -1, 'section', undefined, 'db')).toBeNull();
    expect(reorderRowBlock(rows, secIds, ['c'], 1, 'section', undefined, 'db')).toBeNull();
  });

  it('reorders inside the boneyard and ignores daybreaks', () => {
    const { rows, boneyardIds } = fixture();
    const res = reorderRowBlock(rows, boneyardIds, ['z1'], 1, 'boneyard')!;
    expect(res.rows.filter(r => r.containerId === null).sort((a, b) => a.order - b.order).map(r => r.id)).toEqual(['z2', 'z1']);
    expect(reorderRowBlock(rows, boneyardIds, ['z1'], -1, 'boneyard')).toBeNull();
    expect(reorderRowBlock(rows, boneyardIds, ['d1'], 1, 'boneyard')).toBeNull();
  });
});

describe('moveRowBlockToSectionAt', () => {
  it('inserts rows at a clamped visual index in another day and preserves daybreaks', () => {
    const { rows, sections } = fixture();
    const res = moveRowBlockToSection(rows, ['a', 'b'], sections, 2, 1)!;
    expect(res.movedIds).toEqual(['a', 'b']);
    expect(res.targetLabel).toBe('Day 2');
    expect(stripContent(res.rows)).toEqual(['c', 'd', 'a', 'b', 'e']);
    const top = moveRowBlockToSection(rows, ['c'], sections, 2, 0)!;
    expect(stripContent(top.rows)).toEqual(['a', 'b', 'c', 'd', 'e']);
    const end = moveRowBlockToSection(rows, ['a'], sections, 2, 99)!;
    expect(stripContent(end.rows)).toEqual(['b', 'c', 'd', 'e', 'a']);
    expect(res.rows.filter(r => r.type === 'DAYBREAK').map(r => r.id)).toEqual(['pinned', 'd1', 'd2']);
  });

  it('moves boneyard rows into a section and ignores pinned/daybreak/held rows', () => {
    const { rows, sections } = fixture();
    const res = moveRowBlockToSection(rows, ['z1'], sections, 1, 0)!;
    expect(res.rows.find(r => r.id === 'z1')!.containerId).toBe(1);
    expect(stripContent(res.rows)).toEqual(['z1', 'a', 'b', 'c', 'd', 'e']);
    expect(moveRowBlockToSection(rows, ['pinned'], sections, 1, 0)).toBeNull();
    expect(moveRowBlockToSection(rows, ['d1'], sections, 1, 0)).toBeNull();
    expect(moveRowBlockToSection(rows, ['a'], sections, 1, 0, new Set(['a']))).toBeNull();
  });
});

describe('moveRowBlockToBoneyard / moveRowBlockToStripboard', () => {
  it('unschedules selected rows into the boneyard at a clamped index', () => {
    const { rows, boneyardIds } = fixture();
    const res = moveRowBlockToBoneyard(rows, ['b'], boneyardIds, 0)!;
    expect(res.rows.find(r => r.id === 'b')!.containerId).toBeNull();
    expect(res.rows.filter(r => r.containerId === null).sort((a, b) => a.order - b.order).map(r => r.id)).toEqual(['b', 'z1', 'z2']);
    const end = moveRowBlockToBoneyard(rows, ['a', 'c'], boneyardIds, 99)!;
    expect(end.rows.filter(r => r.containerId === null).sort((a, b) => a.order - b.order).map(r => r.id)).toEqual(['z1', 'z2', 'a', 'c']);
    expect(stripContent(end.rows)).toEqual(['b', 'd', 'e']);
  });

  it('schedules boneyard rows back onto the stripboard at a remembered index without crossing pinned', () => {
    const { rows, stripIds } = fixture();
    const res = moveRowBlockToStripboard(rows, ['z1', 'z2'], stripIds, 2)!;
    expect(res.rows.filter(r => r.id === 'z1' || r.id === 'z2').every(r => r.containerId === 1)).toBe(true);
    expect(stripContent(res.rows)).toEqual(['a', 'z1', 'z2', 'b', 'c', 'd', 'e']);
    const top = moveRowBlockToStripboard(rows, ['z2'], stripIds, 0)!;
    const strip = top.rows.filter(r => r.containerId === 1).sort((a, b) => a.order - b.order);
    expect(strip[0].id).toBe('pinned');
    expect(stripContent(top.rows)[0]).toBe('z2');
  });
});

describe('rowMoveAnnouncement', () => {
  const rows = [row('a'), row('b', { containerId: null }), row('c', { type: 'NOTE', noteText: 'hello' })];
  it('describes the moved target with count and position', () => {
    expect(rowMoveAnnouncement({ rows, scenes: [], movedIds: ['a'], target: { kind: 'section', label: 'Day 2' } }))
      .toBe('Moved Scene to Day 2.');
    expect(rowMoveAnnouncement({ rows, scenes: [], movedIds: ['b'], target: { kind: 'boneyard', position: 1 } }))
      .toBe('Moved Scene to Boneyard at position 2.');
    expect(rowMoveAnnouncement({ rows, scenes: [], movedIds: ['c'], target: { kind: 'within', label: 'Day 1', direction: 'down', position: 2 } }))
      .toBe('Moved Note: hello down within Day 1, position 3.');
    expect(rowMoveAnnouncement({ rows, scenes: [], movedIds: ['a', 'b'], target: { kind: 'section', label: 'Day 2' } }))
      .toBe('Moved 2 ribbons to Day 2.');
  });
});

import { splitSections } from '../daybreakUtils';

describe('daybreak keyboard movement (stripboard boundary)', () => {
  it('moves a non-pinned daybreak up/down one visual row, preserving its call time/meta and recomputing sections', () => {
    const { rows, stripIds } = fixture();
    const withMeta = rows.map(r => r.id === 'd1'
      ? ({ ...r, daybreakCallTime: '09:30', daybreakMeta: { note: 'D1 META' } } as ScheduleRow)
      : r);
    const strip = (r: ScheduleRow[]) => r.filter(x => x.containerId === 1).sort((a, b) => a.order - b.order);

    const up = reorderRowBlock(withMeta, stripIds, ['d1'], -1, 'stripboard', undefined, undefined, true)!;
    expect(strip(up.rows).map(r => r.id)).toEqual(['pinned', 'a', 'b', 'd1', 'c', 'd', 'e', 'd2']);
    const movedUp = up.rows.find(r => r.id === 'd1')!;
    expect(movedUp.daybreakCallTime).toBe('09:30');
    expect((movedUp.daybreakMeta as any).note).toBe('D1 META');
    // d1 now closes Day 1 after a,b; c,d,e belong to the next section.
    const secsUp = splitSections(strip(up.rows));
    expect(secsUp.map(s => s.rows.map(r => r.id))).toEqual([[], ['a', 'b'], ['c', 'd', 'e']]);

    const down = reorderRowBlock(withMeta, stripIds, ['d1'], 1, 'stripboard', undefined, undefined, true)!;
    expect(strip(down.rows).map(r => r.id)).toEqual(['pinned', 'a', 'b', 'c', 'd', 'd1', 'e', 'd2']);
    const movedDown = down.rows.find(r => r.id === 'd1')!;
    expect(movedDown.daybreakCallTime).toBe('09:30');
    expect((movedDown.daybreakMeta as any).note).toBe('D1 META');
    const secsDown = splitSections(strip(down.rows));
    expect(secsDown.map(s => s.rows.map(r => r.id))).toEqual([[], ['a', 'b', 'c', 'd'], ['e']]);
  });

  it('never moves the pinned daybreak or crosses above it', () => {
    const pinnedRow = pinned();
    const d1 = { ...daybreak('d1'), order: 1 } as ScheduleRow;
    const c = row('c', { order: 2 });
    const d2 = { ...daybreak('d2'), order: 3 } as ScheduleRow;
    const rows = [pinnedRow, d1, c, d2];
    const stripIds = rows.map(r => r.id);
    expect(reorderRowBlock(rows, stripIds, ['pinned'], 1, 'stripboard', undefined, undefined, true)).toBeNull();
    expect(reorderRowBlock(rows, stripIds, ['d1'], -1, 'stripboard', undefined, undefined, true)).toBeNull();
    const down = reorderRowBlock(rows, stripIds, ['d1'], 1, 'stripboard', undefined, undefined, true)!;
    expect(down.rows.filter(r => r.containerId === 1).sort((a, b) => a.order - b.order).map(r => r.id))
      .toEqual(['pinned', 'c', 'd1', 'd2']);
  });
});
