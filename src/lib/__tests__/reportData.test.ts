import { describe, it, expect } from 'vitest';
import {
  reportItemKey,
  reportItemLabel,
  applyItemFilter,
  filterItemsByScope,
  flaggedIdsOf,
  sortReportElements,
  todayIso,
  scopedDayItem,
} from '../reportData';

describe('reportItemKey', () => {
  it('uses the right identifier per collection', () => {
    expect(reportItemKey('scenes' as any, { scene: { id: 's1' } } as any)).toBe('s1');
    expect(reportItemKey('days' as any, { section: { index: 2 } } as any)).toBe(2);
    expect(reportItemKey('categories' as any, { key: 'props' } as any)).toBe('props');
    expect(reportItemKey('locations' as any, { id: 'loc1' } as any)).toBe('loc1');
    expect(reportItemKey('departmentCallsOfDay' as any, { key: 'camera' } as any)).toBe('camera');
  });
});

describe('reportItemLabel', () => {
  it('labels days with the chrono day', () => {
    expect(reportItemLabel('days' as any, { chronoDay: 3, date: '2026-08-10' } as any)).toContain('Day 3');
  });
  it('labels crew as "role: name"', () => {
    expect(reportItemLabel('crew' as any, { role: 'Director', name: 'Frank' } as any)).toBe('Director: Frank');
  });
  it('labels elements by name', () => {
    expect(reportItemLabel('elements' as any, { name: 'gun' } as any)).toBe('gun');
  });
});

describe('scopedDayItem (roadmap 380)', () => {
  const ctx = { dayInfos: [{ section: { index: 3 } }, { section: { index: 5 } }] } as any;

  it('returns the one day a print/preview is scoped to', () => {
    expect(scopedDayItem(ctx, { scopes: [{ collection: 'days', include: [5] }] })?.section.index).toBe(5);
    expect(scopedDayItem(ctx, { scopes: [{ collection: 'days', include: ['5'] }] })?.section.index).toBe(5);
  });

  it('returns undefined without exactly one scoped day', () => {
    expect(scopedDayItem(ctx, undefined)).toBeUndefined();
    expect(scopedDayItem(ctx, { scopes: [{ collection: 'days', include: [3, 5] }] })).toBeUndefined();
    expect(scopedDayItem(ctx, { scopes: [{ collection: 'scenes', include: ['s1'] }] })).toBeUndefined();
  });
});

describe('applyItemFilter', () => {
  const items = [{ k: 'a' }, { k: 'b' }, { k: 'c' }] as any;
  const resolve = (it: any) => it.k;

  it('returns all items for a missing or empty filter', () => {
    expect(applyItemFilter(items, undefined, resolve)).toEqual(items);
    expect(applyItemFilter(items, { field: 'k', values: [] } as any, resolve)).toEqual(items);
  });

  it('keeps only items whose resolved value is listed', () => {
    expect(applyItemFilter(items, { field: 'k', values: ['a', 'c'] } as any, resolve)).toEqual([{ k: 'a' }, { k: 'c' }]);
  });
});

describe('filterItemsByScope', () => {
  const scenes = [{ scene: { id: 's1' } }, { scene: { id: 's2' } }, { scene: { id: 's3' } }] as any;
  const crew = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] as any;

  it('includes everything when no matching scope exists', () => {
    expect(filterItemsByScope(scenes, 'scenes' as any, undefined, undefined)).toEqual(scenes);
    expect(filterItemsByScope(scenes, 'scenes' as any, undefined, { scopes: [] } as any)).toEqual(scenes);
  });

  it('filters by item key when the scope matches', () => {
    const filter = { scopes: [{ collection: 'scenes', include: ['s2'] }] } as any;
    expect(filterItemsByScope(scenes, 'scenes' as any, undefined, filter)).toEqual([{ scene: { id: 's2' } }]);
  });

  it('filters crew by resolved index (crew has no stable key)', () => {
    const filter = { scopes: [{ collection: 'crew', include: [0, 2] }] } as any;
    expect(filterItemsByScope(crew, 'crew' as any, undefined, filter)).toEqual([{ id: 'c1' }, { id: 'c3' }]);
  });

  it('applies keyed scopes independently to same-collection repeats', () => {
    const days = [{ section: { index: 0 } }, { section: { index: 1 } }, { section: { index: 2 } }] as any;
    const filter = {
      scopes: [
        { blockId: 'first', collection: 'days', include: [0] },
        { blockId: 'second', collection: 'days', include: [2] },
      ],
    } as any;
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'first')).toEqual([days[0]]);
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'second')).toEqual([days[2]]);
  });

  it('leaves a keyed repeat unfiltered when its all-selected scope is omitted', () => {
    const days = [{ section: { index: 0 } }, { section: { index: 1 } }] as any;
    const filter = { scopes: [{ blockId: 'first', collection: 'days', include: [0] }] } as any;
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'second')).toEqual(days);
  });

  it('still applies an unkeyed scope to keyed repeats (day preview / call-sheet scope)', () => {
    const days = [{ section: { index: 0 } }, { section: { index: 1 } }, { section: { index: 2 } }] as any;
    const filter = { scopes: [{ collection: 'days', include: [1] }] } as any;
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'call-sheet')).toEqual([days[1]]);
  });

  it('prefers a block keyed scope over an unkeyed fallback when both exist', () => {
    const days = [{ section: { index: 0 } }, { section: { index: 1 } }, { section: { index: 2 } }] as any;
    const filter = {
      scopes: [
        { collection: 'days', include: [2] },
        { blockId: 'first', collection: 'days', include: [0] },
      ],
    } as any;
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'first')).toEqual([days[0]]);
    expect(filterItemsByScope(days, 'days' as any, undefined, filter, 'second')).toEqual([days[2]]);
  });

  it('keeps first-match collection behavior for unkeyed callers (tables, item 379)', () => {
    const days = [{ section: { index: 0 } }, { section: { index: 1 } }] as any;
    const filter = {
      scopes: [
        { blockId: 'first', collection: 'days', include: [0] },
        { blockId: 'second', collection: 'days', include: [1] },
      ],
    } as any;
    expect(filterItemsByScope(days, 'days' as any, undefined, filter)).toEqual([days[0]]);
  });
});

describe('flaggedIdsOf', () => {
  it('prefers sceneIds and falls back to the singular sceneId', () => {
    expect(flaggedIdsOf({ sceneIds: ['a', 'b'] } as any)).toEqual(['a', 'b']);
    expect(flaggedIdsOf({ sceneId: 'x' } as any)).toEqual(['x']);
    expect(flaggedIdsOf({} as any)).toEqual([]);
  });
});

describe('sortReportElements', () => {
  const el = (id: string, name: string, boardId?: string) => ({ id, name, boardId });

  it('orders cast by Board ID, numeric-aware', () => {
    const items = [el('10', 'TEN'), el('2', 'TWO'), el('1', 'ONE')];
    expect(sortReportElements(items, 'cast').map(e => e.id)).toEqual(['1', '2', '10']);
  });

  it('orders non-cast categories by Board ID, ties by name', () => {
    const items = [el('a', 'Zulu', '10'), el('b', 'Alpha', '2'), el('c', 'Beta', '2'), el('d', 'Apple', '1')];
    expect(sortReportElements(items, 'props').map(e => e.name)).toEqual(['Apple', 'Alpha', 'Beta', 'Zulu']);
  });

  it('falls back to name order for unnumbered non-cast categories', () => {
    const items = [el('a', 'Prop 10'), el('b', 'prop 2'), el('c', 'Apple')];
    expect(sortReportElements(items, 'props').map(e => e.name)).toEqual(['Apple', 'prop 2', 'Prop 10']);
  });

  it('sorts blank keys last', () => {
    const items = [el('', ''), el('3', 'C'), el('1', 'A')];
    expect(sortReportElements(items, 'cast').map(e => e.id)).toEqual(['1', '3', '']);
    const props = [el('x', 'No number'), el('y', 'Numbered', '4')];
    expect(sortReportElements(props, 'props').map(e => e.name)).toEqual(['Numbered', 'No number']);
  });

  it('does not mutate the input array', () => {
    const items = [el('2', 'B'), el('1', 'A')];
    sortReportElements(items, 'cast');
    expect(items.map(e => e.id)).toEqual(['2', '1']);
  });
});

describe('todayIso', () => {
  it('formats as YYYY-MM-DD', () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
