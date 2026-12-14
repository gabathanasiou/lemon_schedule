import { describe, it, expect } from 'vitest';
import type { NonShootDate, ScheduleRow } from '../../types';
import { moveProductionDay, type CalendarDaySection } from '../calendarDayMove';

const pinned = (): ScheduleRow => ({
  id: 'pinned', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true,
  daybreakCallTime: '08:00', daybreakMeta: { notes: 'pinned meta' } as any,
});
const daybreak = (id: string, callTime: string, note: string): ScheduleRow => ({
  id, type: 'DAYBREAK', containerId: 1, order: 0,
  daybreakCallTime: callTime, daybreakMeta: { notes: note } as any,
});
const row = (id: string, order: number, over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id, type: 'SCENE', containerId: 1, order, ...over,
});

function fixture() {
  const rows = [
    pinned(),
    row('a', 1), row('b', 2),
    daybreak('d1', '09:00', 'Day 1 meta'),
    row('c', 4),
    daybreak('d2', '10:00', 'Day 2 meta'),
    row('z', 6, { containerId: null }),
  ].map((r, i) => ({ ...r, order: i }));
  const byId = new Map(rows.map(r => [r.id, r]));
  const sections: CalendarDaySection[] = [
    { index: 0, rows: [], daybreakRow: rows[0], isPinned: true, label: '' },
    { index: 1, rows: [byId.get('a')!, byId.get('b')!], daybreakRow: byId.get('d1')!, label: 'Day 1' },
    { index: 2, rows: [byId.get('c')!], daybreakRow: byId.get('d2')!, label: 'Day 2' },
  ];
  const sectionDateMap = new Map<number, string>([[0, '2026-01-01'], [1, '2026-01-01'], [2, '2026-01-02']]);
  const nonShootDates: NonShootDate[] = [
    { date: '2026-01-01', status: 'hold' },
    { date: '2026-01-02', status: 'travel' },
  ];
  return { rows, sections, sectionDateMap, nonShootDates };
}

const scheduledOrder = (rows: ScheduleRow[]) =>
  rows.filter(r => r.containerId === 1).sort((a, b) => a.order - b.order).map(r => r.id);
const sectionContents = (rows: ScheduleRow[]) => {
  const out: string[][] = [[]];
  for (const r of rows.filter(x => x.containerId === 1).sort((a, b) => a.order - b.order)) {
    if (r.type === 'DAYBREAK') out.push([]);
    else out[out.length - 1].push(r.id);
  }
  return out;
};

describe('moveProductionDay insert', () => {
  it('moves a day one position later preserving content order and daybreaks', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = fixture();
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates,
      sourceIndex: 1, targetIndex: 2, mode: 'insert-after',
    })!;
    expect(res).not.toBeNull();
    expect(res.targetIndex).toBe(2);
    expect(scheduledOrder(res.rows)).toEqual(['pinned', 'c', 'd2', 'a', 'b', 'd1']);
    // boneyard row untouched
    expect(res.rows.find(r => r.id === 'z')!.containerId).toBeNull();
    // call times/meta travel with their day content
    expect(res.rows.find(r => r.id === 'pinned')!.daybreakCallTime).toBe('09:00');
    expect(res.rows.find(r => r.id === 'd2')!.daybreakCallTime).toBe('08:00');
    expect((res.rows.find(r => r.id === 'd2')!.daybreakMeta as any).notes).toBe('pinned meta');
    // statuses swap across the affected dates
    expect(res.nonShootDates).toEqual([
      { date: '2026-01-01', status: 'travel' },
      { date: '2026-01-02', status: 'hold' },
    ]);
    // original input rows untouched
    expect(rows.find(r => r.id === 'pinned')!.daybreakCallTime).toBe('08:00');
  });

  it('returns null for no-op inserts and pinned moves', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = fixture();
    expect(moveProductionDay({ rows, sections, sectionDateMap, nonShootDates, sourceIndex: 1, targetIndex: 2, mode: 'insert-before' })).toBeNull();
    expect(moveProductionDay({ rows, sections, sectionDateMap, nonShootDates, sourceIndex: 0, targetIndex: 1, mode: 'insert-before' })).toBeNull();
    expect(moveProductionDay({ rows, sections, sectionDateMap, nonShootDates, sourceIndex: 1, targetIndex: 0, mode: 'swap' })).toBeNull();
  });
});

describe('moveProductionDay swap', () => {
  it('swaps two day cells, call times, day properties and date status mappings', () => {
    const { rows, sections, sectionDateMap, nonShootDates } = fixture();
    const res = moveProductionDay({
      rows, sections, sectionDateMap, nonShootDates,
      sourceIndex: 1, targetIndex: 2, mode: 'swap',
    })!;
    expect(res).not.toBeNull();
    expect(res.targetIndex).toBe(2);
    expect(sectionContents(res.rows)).toEqual([[], ['c'], ['a', 'b'], []]);
    // call time + meta exchange between the governing daybreaks
    expect(res.rows.find(r => r.id === 'pinned')!.daybreakCallTime).toBe('09:00');
    expect(res.rows.find(r => r.id === 'd1')!.daybreakCallTime).toBe('08:00');
    expect((res.rows.find(r => r.id === 'd1')!.daybreakMeta as any).notes).toBe('pinned meta');
    expect(res.nonShootDates).toEqual([
      { date: '2026-01-01', status: 'travel' },
      { date: '2026-01-02', status: 'hold' },
    ]);
  });
});
