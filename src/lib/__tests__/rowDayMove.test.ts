import { describe, it, expect } from 'vitest';
import type { ScheduleRow } from '../../types';
import { moveRowsToAdjacentDay, type DaySectionLike } from '../rowDayMove';

const row = (id: string, over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id, type: 'SCENE', containerId: 1, order: 0, ...over,
});
const pinned = (): ScheduleRow => ({ id: 'pinned', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true, daybreakCallTime: '08:00' });
const daybreak = (id: string, label = ''): ScheduleRow => ({ id, type: 'DAYBREAK', containerId: 1, order: 0, daybreakLabel: label, daybreakCallTime: '08:00' });

function fixture() {
  const rows = [
    pinned(),
    row('a', { order: 1 }),
    row('b', { order: 2 }),
    daybreak('d1', 'End of Day 1'),
    row('c', { order: 4 }),
    daybreak('d2', 'End of Day 2'),
  ].map((r, i) => ({ ...r, order: i }));
  const byId = new Map(rows.map(r => [r.id, r]));
  const sections: DaySectionLike[] = [
    { index: 0, rows: [], daybreakRow: rows[0], label: '', isPinned: true },
    { index: 1, rows: [byId.get('a')!, byId.get('b')!], daybreakRow: byId.get('d1')!, label: 'Day 1' },
    { index: 2, rows: [byId.get('c')!], daybreakRow: byId.get('d2')!, label: 'Day 2' },
  ];
  return { rows, sections };
}

describe('moveRowsToAdjacentDay', () => {
  it('moves a row to the end of the next production day before its closing daybreak', () => {
    const { rows, sections } = fixture();
    const res = moveRowsToAdjacentDay(rows, ['a'], 1, sections)!;
    const ids = res.rows.map(r => r.id);
    expect(res.targetLabel).toBe('Day 2');
    expect(res.movedIds).toEqual(['a']);
    expect(ids.indexOf('c')).toBeLessThan(ids.indexOf('a'));
    expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('d2'));
    // untouched rows keep their identity (stripboard memo contract)
    expect(res.rows.find(r => r.id === 'c')).toBe(rows.find(r => r.id === 'c'));
    // input rows are never mutated
    expect(rows.find(r => r.id === 'a')!.order).toBe(1);
  });

  it('moves a row back to the previous day', () => {
    const { rows, sections } = fixture();
    const res = moveRowsToAdjacentDay(rows, ['c'], -1, sections)!;
    const ids = res.rows.map(r => r.id);
    expect(res.targetLabel).toBe('Day 1');
    expect(ids.indexOf('b')).toBeLessThan(ids.indexOf('c'));
    expect(ids.indexOf('c')).toBeLessThan(ids.indexOf('d1'));
  });

  it('returns null at the boundaries and for skipped pinned sections', () => {
    const { rows, sections } = fixture();
    expect(moveRowsToAdjacentDay(rows, ['a'], -1, sections)).toBeNull();
    expect(moveRowsToAdjacentDay(rows, ['c'], 1, sections)).toBeNull();
  });

  it('ignores daybreaks, pinned rows and blocked/held rows', () => {
    const { rows, sections } = fixture();
    expect(moveRowsToAdjacentDay(rows, ['d1'], 1, sections)).toBeNull();
    expect(moveRowsToAdjacentDay(rows, ['pinned'], 1, sections)).toBeNull();
    expect(moveRowsToAdjacentDay(rows, ['a'], 1, sections, new Set(['a']))).toBeNull();
  });

  it('moves multiple selected rows preserving their relative order', () => {
    const { rows, sections } = fixture();
    const res = moveRowsToAdjacentDay(rows, ['a', 'b'], 1, sections)!;
    const ids = res.rows.map(r => r.id);
    expect(res.movedIds).toEqual(['a', 'b']);
    expect(ids.indexOf('c')).toBeLessThan(ids.indexOf('a'));
    expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('b'));
    expect(ids.indexOf('b')).toBeLessThan(ids.indexOf('d2'));
  });
});
