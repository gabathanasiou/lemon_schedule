import { describe, expect, it } from 'vitest';
import { buildElementBreakdownRows } from '../elementBreakdown';
import {
  buildElementRows,
  buildElementSearchRecords,
  compareElementRows,
  createOccurrenceCounter,
  defaultElementSortMode,
  sceneCategorySignature,
  sortElementRows,
  type ElementManagerRow,
} from '../elementManagerData';

function rows(pairs: Array<[string, string, string, number]>): ElementManagerRow[] {
  return pairs.map(([id, name, boardId, occ]) => ({
    key: id,
    id,
    name,
    boardId,
    occ,
    performer: '',
    phone: '',
    email: '',
    agent: '',
    agentPhone: '',
    agentEmail: '',
    address: '',
    rate: '',
    per: '',
    notes: '',
  }));
}

describe('Element Manager truthful sort', () => {
  const zipAppleBag = rows([
    ['ZIP', 'ZIP', '1', 0],
    ['APPLE', 'APPLE', '2', 3],
    ['BAG', 'BAG', '3', 1],
  ]);

  it('sorts non-cast rows alphabetically under the default By Name mode', () => {
    expect(defaultElementSortMode('vehicles')).toBe('name');
    expect(sortElementRows(zipAppleBag, 'name').map(r => r.name)).toEqual(['APPLE', 'BAG', 'ZIP']);
  });

  it('cast defaults to Board ID order; every category uses the resolved boardId', () => {
    expect(defaultElementSortMode('cast')).toBe('id');
    const cast = rows([
      ['10', 'ZIP', '10', 0],
      ['2', 'APPLE', '2', 0],
      ['7', 'BAG', '7', 0],
    ]);
    expect(sortElementRows(cast, 'id').map(r => r.name)).toEqual(['APPLE', 'BAG', 'ZIP']);
    // A cast row being edited locally has a stale boardId snapshot — the host
    // passes its live id resolver so the order stays truthful before commit.
    const editing = rows([['9', 'ZIP', '10', 0], ['1', 'APPLE', '2', 0], ['5', 'BAG', '7', 0]]);
    expect(sortElementRows(editing, 'id', r => r.id).map(r => r.name)).toEqual(['APPLE', 'BAG', 'ZIP']);

    // Same comparator works after a category switch: it reads row.boardId, not
    // a cast-only closure.
    const vehicles = rows([
      ['Z', 'ZIP', '10', 0],
      ['A', 'APPLE', '2', 0],
      ['B', 'BAG', '7', 0],
    ]);
    expect(sortElementRows(vehicles, 'id').map(r => r.name)).toEqual(['APPLE', 'BAG', 'ZIP']);
    // Blanks sort last, stably by id/key.
    const unnumbered = rows([
      ['C', 'CAR', '', 0],
      ['A', 'APPLE', '4', 0],
      ['B', 'BOAT', '', 0],
    ]);
    expect(sortElementRows(unnumbered, 'id').map(r => r.name)).toEqual(['APPLE', 'BOAT', 'CAR']);
  });

  it('sorts occurrences descending with alphabetical ties', () => {
    const occ = rows([
      ['zip', 'ZIP', '', 1],
      ['apple', 'APPLE', '', 5],
      ['bag', 'BAG', '', 5],
      ['cat', 'cat', '', 0],
    ]);
    expect(sortElementRows(occ, 'occurrences').map(r => r.name)).toEqual(['APPLE', 'BAG', 'ZIP', 'cat']);
    expect(compareElementRows('occurrences', occ[1], occ[2])).toBeLessThan(0);
  });

  it('keeps ties deterministic and preserves pending rows through a sort', () => {
    const withPending = rows([
      ['zzz', 'SAME', '', 0],
      ['aaa', 'same', '', 0],
      ['bbb', 'BETA', '', 0],
      ['__pending__', '', '', 0],
    ]);
    const first = sortElementRows(withPending, 'name').map(r => r.key);
    const second = sortElementRows([...withPending].reverse(), 'name').map(r => r.key);
    expect(first).toEqual(second);
    expect(first).toContain('__pending__');
    expect(first).toHaveLength(withPending.length);
  });

  it('builds the golden ZIP APPLE BAG rows with their real counts, then sorts truthfully', () => {
    const project: any = {
      scenes: [],
      castMembers: [],
      breakdownElements: {
        vehicles: [
          { id: 'ZIP', name: 'ZIP', boardId: '1' },
          { id: 'APPLE', name: 'APPLE', boardId: '2' },
          { id: 'BAG', name: 'BAG', boardId: '3' },
        ],
      },
    };
    const counts = new Map([['zip', 0], ['apple', 4], ['bag', 2]]);
    const built = buildElementRows(project, 'vehicles', counts);
    expect(built.map(r => [r.name, r.boardId, r.occ])).toEqual([
      ['ZIP', '1', 0], ['APPLE', '2', 4], ['BAG', '3', 2],
    ]);
    // The old bug showed "By Name" over ZIP, APPLE, BAG.
    expect(sortElementRows(built, defaultElementSortMode('vehicles')).map(r => r.name))
      .toEqual(['APPLE', 'BAG', 'ZIP']);
    expect(sortElementRows(built, 'occurrences').map(r => r.name))
      .toEqual(['APPLE', 'BAG', 'ZIP']);
  });
});

describe('Element Manager occurrence memoization', () => {
  it('returns the same counts for unrelated scene changes and recomputes for real ones', () => {
    const counter = createOccurrenceCounter();
    const scenes: any[] = [
      { id: 's1', cast: '1', props: 'GUN, ROPE', description: 'one' },
      { id: 's2', cast: '1, 2', props: 'GUN', description: 'two' },
    ];
    const propsFirst = counter.countsFor({ scenes }, 'props');
    expect(propsFirst.get('gun')).toBe(2);
    expect(propsFirst.get('rope')).toBe(1);

    // Description-only edit: new array identity, same category slice → cached map.
    const descriptionEdit = scenes.map(s => ({ ...s, description: `${s.description}!` }));
    const propsAgain = counter.countsFor({ scenes: descriptionEdit }, 'props');
    expect(propsAgain).toBe(propsFirst);

    // Cast counts are memoized independently of props.
    const castFirst = counter.countsFor({ scenes }, 'cast');
    expect(castFirst.get('1')).toBe(2);
    expect(counter.countsFor({ scenes: descriptionEdit }, 'cast')).toBe(castFirst);

    // A real category change recomputes only that category.
    const propsEdit = scenes.map(s => (s.id === 's1' ? { ...s, props: 'GUN, ROPE, MAP' } : s));
    const propsChanged = counter.countsFor({ scenes: propsEdit }, 'props');
    expect(propsChanged).not.toBe(propsFirst);
    expect(propsChanged.get('map')).toBe(1);
    expect(counter.countsFor({ scenes: propsEdit }, 'cast')).toBe(castFirst);
    expect(sceneCategorySignature(scenes, 'props')).not.toBe(sceneCategorySignature(propsEdit, 'props'));
  });
});

describe('Element Manager single-value custom categories', () => {
  it('agrees with element breakdown and recomputes when multiValue is toggled', () => {
    const scenes: any[] = [
      { id: 's1', unit: 'Main Unit, Splinter' },
      { id: 's2', unit: 'Main Unit' },
    ];
    const single = [{ key: 'unit', label: 'Unit', icon: 'Tag', multiValue: false }];
    const multi = [{ key: 'unit', label: 'Unit', icon: 'Tag', multiValue: true }];
    const stored = { unit: [{ id: 'Main Unit, Splinter', name: 'Main Unit, Splinter', boardId: '3' }, { id: 'Main Unit', name: 'Main Unit', boardId: '4' }] };
    const counter = createOccurrenceCounter();

    const singleCounts = counter.countsFor({ scenes, customCategories: single }, 'unit');
    expect([...singleCounts.entries()]).toEqual([['main unit, splinter', 1], ['main unit', 1]]);
    const singleRows = buildElementRows({ scenes, breakdownElements: stored, customCategories: single } as any, 'unit', singleCounts);
    expect(singleRows.find(r => r.name === 'Main Unit, Splinter')!.occ).toBe(1);

    const singleBreakdown = buildElementBreakdownRows({
      scenes,
      category: 'unit',
      project: { breakdownElements: stored, customCategories: single },
      placement: { sceneToSection: new Map([['s1', 0], ['s2', 0]]), formatSectionDate: () => 'Day 1' },
    });
    expect(singleBreakdown.map(r => [r.key, r.sceneCount])).toEqual([
      ['MAIN UNIT, SPLINTER', 1],
      ['MAIN UNIT', 1],
    ]);

    // Same scenes + same mode must stay cached; flipping multiValue must not.
    const sameRef = counter.countsFor({ scenes: scenes.map(s => ({ ...s, description: 'edit' })), customCategories: single }, 'unit');
    expect(sameRef).toBe(singleCounts);
    expect(sceneCategorySignature(scenes, 'unit', single)).not.toBe(sceneCategorySignature(scenes, 'unit', multi));

    const multiCounts = counter.countsFor({ scenes, customCategories: multi }, 'unit');
    expect(multiCounts).not.toBe(singleCounts);
    expect([...multiCounts.entries()]).toEqual([['main unit', 2], ['splinter', 1]]);
    const multiBreakdown = buildElementBreakdownRows({
      scenes,
      category: 'unit',
      project: { breakdownElements: stored, customCategories: multi },
      placement: { sceneToSection: new Map([['s1', 0], ['s2', 0]]), formatSectionDate: () => 'Day 1' },
    });
    expect(multiBreakdown.map(r => [r.key, r.sceneCount])).toEqual([
      ['MAIN UNIT', 2],
      ['SPLINTER', 1],
    ]);
  });
});

describe('Element Manager search records', () => {
  it('builds the same labelled records across categories without occurrence counts', () => {
    const project: any = {
      scenes: [
        { id: 's1', cast: '1', props: 'GUN' },
      ],
      castMembers: [
        { id: '1', name: 'george', performer: 'James Stewart' },
      ],
      breakdownElements: {
        props: [{ id: 'GUN', name: 'GUN', boardId: '7' }],
      },
      customCategories: [],
    };
    const categories = [
      { key: 'cast', isCustom: false },
      { key: 'props', isCustom: false },
    ];
    const labels = (key: string) => (key === 'cast' ? 'Cast' : 'Props');
    const records = buildElementSearchRecords(project, categories, labels);
    expect(records.map(r => [r.categoryKey, r.rowKey, r.label, r.detail])).toEqual([
      ['cast', '1', '1. GEORGE', 'James Stewart'],
      ['props', 'GUN', '7. GUN', undefined],
    ]);
    // Scene-derived prop value (GUN) is deduped against the stored element.
    expect(records).toHaveLength(2);
    expect(records[0].fields.find(f => f.key === 'performer')?.value).toBe('James Stewart');
  });
});
