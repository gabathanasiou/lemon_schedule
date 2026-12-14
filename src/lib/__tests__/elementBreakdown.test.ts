import { describe, it, expect } from 'vitest';
import type { Scene } from '../../types';
import { elementDisplayName } from '../elements';
import {
  buildElementBreakdownRows,
  DEFAULT_ELEMENT_BREAKDOWN_SORT,
  describeElementPlacement,
  filterElementBreakdownRows,
  sortElementBreakdownRows,
  type ElementBreakdownPlacement,
  type ElementBreakdownProject,
} from '../elementBreakdown';

function makeScene(over: Partial<Scene> & { id: string; sceneNumber: string }): Scene {
  return {
    scriptDay: '', pageCount: '', pageCountDecimal: 0, intExt: 'INT', set: 'SET',
    location: '', dayNight: 'DAY', description: '', cast: '', notes: '',
    backgroundActors: '', stunts: '', vehicles: '', props: '', wardrobe: '',
    makeup: '', sfx: '', vfx: '', sound: '', music: '', animalsAndWranglers: '',
    weapons: '', greenery: '', artDept: '',
    ...over,
  };
}

function makePlacement(
  sections: Record<string, number>,
  labels: Record<number, string> = { 0: 'Day 1 (Dec 14)', 1: 'Day 2 (Dec 15)', 2: 'Day 3 (Dec 16)' },
  dated: number[] = Object.keys(labels).map(Number),
): ElementBreakdownPlacement {
  return {
    sceneToSection: new Map(Object.entries(sections)),
    formatSectionDate: (index) => labels[index] ?? `Day ${index + 1}`,
    hasSectionDate: (index) => dated.includes(index),
  };
}

const PROPS_PROJECT: ElementBreakdownProject = {
  breakdownElements: {
    props: [
      { id: 'ROPE', name: 'ROPE', boardId: '2' },
      { id: 'GUN', name: 'GUN', boardId: '10' },
      { id: 'BOX', name: 'BOX' }, // unnumbered → last in Board-ID order
    ],
  },
};

describe('buildElementBreakdownRows — placement & unscheduled accounting', () => {
  it('separates scheduled and unscheduled scenes and labels mixed placement', () => {
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', pageCountDecimal: 1.375, pageCount: '1 3/8', props: 'ROPE' }),
      makeScene({ id: 's2', sceneNumber: '2', pageCountDecimal: 0.5, pageCount: '4/8', props: 'ROPE' }),
      makeScene({ id: 's3', sceneNumber: '10', pageCountDecimal: 0.25, pageCount: '2/8', props: 'ROPE, GUN' }),
      makeScene({ id: 's4', sceneNumber: '3', pageCountDecimal: 0.625, pageCount: '5/8', props: 'ROPE' }),
    ];
    const rows = buildElementBreakdownRows({
      scenes,
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({ s1: 0, s2: 0, s3: 2 }),
    });
    const rope = rows.find(r => r.key === 'ROPE')!;
    // s1 + s2 share Day 1 (same-day repeat); s3 is on Day 3; s4 is unplaced.
    expect(rope.sceneCount).toBe(4);
    expect(rope.scheduledCount).toBe(3);
    expect(rope.unscheduledCount).toBe(1);
    expect(rope.shootDayCount).toBe(2);
    expect(rope.shootDayLabels).toEqual(['Day 1 (Dec 14)', 'Day 3 (Dec 16)']);
    expect(rope.shootDaysText).toBe('Day 1 (Dec 14), Day 3 (Dec 16)');
    expect(rope.sceneNumbers).toBe('1, 2, 3, 10');
    expect(rope.placementSummary).toBe('3 of 4 scenes scheduled · 1 unscheduled');
    expect(rope.scenes.map(s => ({ n: s.sceneNumber, placed: s.placed, day: s.dayLabel }))).toEqual([
      { n: '1', placed: true, day: 'Day 1 (Dec 14)' },
      { n: '2', placed: true, day: 'Day 1 (Dec 14)' },
      { n: '3', placed: false, day: null },
      { n: '10', placed: true, day: 'Day 3 (Dec 16)' },
    ]);
  });

  it('counts unplaced scenes toward pages and scene count (fractional eighths)', () => {
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', pageCountDecimal: 1.375, pageCount: '1 3/8', props: 'ROPE' }), // placed
      makeScene({ id: 's2', sceneNumber: '2', pageCountDecimal: 0.25, pageCount: '2/8', props: 'ROPE' }), // placed
      makeScene({ id: 's3', sceneNumber: '3', pageCountDecimal: 0.625, pageCount: '5/8', props: 'ROPE' }), // unplaced
      makeScene({ id: 's4', sceneNumber: '4', pageCountDecimal: 0.5, pageCount: '4/8', props: 'ROPE' }), // unplaced
    ];
    const [rope] = buildElementBreakdownRows({
      scenes,
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({ s1: 0, s2: 1 }),
    });
    expect(rope.sceneCount).toBe(4);
    expect(rope.unscheduledCount).toBe(2);
    // 1.375 + 0.25 + 0.625 + 0.5 = 2.75 → "2 6/8"
    expect(rope.pageCountDecimal).toBeCloseTo(2.75);
    expect(rope.pagesLabel).toBe('2 6/8');
    expect(rope.scenes.find(s => s.id === 's3')!.pagesLabel).toBe('5/8');
  });

  it('explains an entirely unplaced element clearly (no ?)', () => {
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', pageCountDecimal: 0.5, pageCount: '4/8', props: 'BOX' }),
      makeScene({ id: 's2', sceneNumber: '2', pageCountDecimal: 0.25, pageCount: '2/8', props: 'BOX' }),
    ];
    const [box] = buildElementBreakdownRows({
      scenes,
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({}),
    });
    expect(box.scheduledCount).toBe(0);
    expect(box.unscheduledCount).toBe(2);
    expect(box.shootDayCount).toBe(0);
    expect(box.shootDayLabels).toEqual([]);
    expect(box.placementSummary).toBe('Not on the schedule — 2 unscheduled scenes');
    expect(box.placementSummary).toContain('Not on the schedule');
    expect(box.pagesLabel).toBe('6/8');
    expect(box.sceneCount).toBe(2);
    expect(JSON.stringify(box)).not.toContain('"?"');
  });

  it('treats a scene mapped to an undated section as unplaced', () => {
    const scenes = [makeScene({ id: 's1', sceneNumber: '1', props: 'ROPE' })];
    const placement = makePlacement({ s1: 0 }, {}, []);
    const [rope] = buildElementBreakdownRows({ scenes, category: 'props', project: PROPS_PROJECT, placement });
    expect(rope.scheduledCount).toBe(0);
    expect(rope.unscheduledCount).toBe(1);
    expect(rope.placementSummary).toContain('Not on the schedule');
  });

  it('counts unique shoot days with same-day repeats and orders scenes naturally', () => {
    const scenes = [
      makeScene({ id: 's10', sceneNumber: '10', props: 'ROPE' }),
      makeScene({ id: 's2', sceneNumber: '2', props: 'ROPE' }),
      makeScene({ id: 's1', sceneNumber: '1', props: 'ROPE' }),
    ];
    const [rope] = buildElementBreakdownRows({
      scenes,
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({ s1: 0, s2: 0, s10: 0 }, { 0: 'Day 1 (Dec 14)' }, [0]),
    });
    expect(rope.sceneCount).toBe(3);
    expect(rope.shootDayCount).toBe(1);
    expect(rope.shootDayLabels).toEqual(['Day 1 (Dec 14)']);
    expect(rope.sceneNumbers).toBe('1, 2, 10');
  });

  it('returns no rows for an empty category or scenes without values', () => {
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', props: '' }),
      makeScene({ id: 's2', sceneNumber: '2', props: '   ' }),
    ];
    expect(buildElementBreakdownRows({
      scenes,
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({}),
    })).toEqual([]);
    expect(buildElementBreakdownRows({
      scenes: [],
      category: 'props',
      project: PROPS_PROJECT,
      placement: makePlacement({}),
    })).toEqual([]);
  });
});

describe('buildElementBreakdownRows — categories & canonical labels', () => {
  it('resolves cast labels from castMembers (never breakdownElements.cast)', () => {
    const project: ElementBreakdownProject = {
      castMembers: [
        { id: '1', name: 'GEORGE' },
        { id: '2', name: 'MARY' },
      ],
      // A stale mirror must be ignored.
      breakdownElements: { cast: [{ id: '1', name: 'WRONG NAME' }] },
    };
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', cast: '1, 2' }),
      makeScene({ id: 's2', sceneNumber: '2', cast: '1' }),
    ];
    const rows = buildElementBreakdownRows({
      scenes,
      category: 'cast',
      project,
      placement: makePlacement({ s1: 0, s2: 1 }),
    });
    expect(rows.map(r => r.name)).toEqual(['1. GEORGE', '2. MARY']);
    expect(elementDisplayName(project, 'cast', '2')).toBe('2. MARY');
    expect(elementDisplayName({ castMembers: project.castMembers }, 'cast', '99')).toBe('99');
  });

  it('handles high-occurrence cast without losing scenes or days', () => {
    const project: ElementBreakdownProject = { castMembers: [{ id: '1', name: 'LEAD' }] };
    const scenes: Scene[] = [];
    const sections: Record<string, number> = {};
    for (let i = 0; i < 120; i++) {
      const id = `s${i}`;
      scenes.push(makeScene({ id, sceneNumber: String(i + 1), cast: '1', pageCountDecimal: 0.125 }));
      // 12 scenes per shoot day across 10 days.
      sections[id] = Math.floor(i / 12);
    }
    const labels: Record<number, string> = {};
    for (let d = 0; d < 10; d++) labels[d] = `Day ${d + 1} (Dec ${14 + d})`;
    const [lead] = buildElementBreakdownRows({
      scenes,
      category: 'cast',
      project,
      placement: makePlacement(sections, labels),
    });
    expect(lead.name).toBe('1. LEAD');
    expect(lead.sceneCount).toBe(120);
    expect(lead.scheduledCount).toBe(120);
    expect(lead.shootDayCount).toBe(10);
    expect(lead.scenes).toHaveLength(120);
    expect(lead.pagesLabel).toBe('15');
  });

  it('supports non-cast custom categories with their single-value setting', () => {
    const project: ElementBreakdownProject = {
      breakdownElements: {
        unit: [
          { id: 'Main Unit', name: 'Main Unit', boardId: '3' },
          { id: 'Splinter', name: 'Splinter', boardId: '4' },
        ],
      },
      customCategories: [{ key: 'unit', label: 'Unit', icon: 'Tag', multiValue: false }],
    };
    const scenes = [
      makeScene({ id: 's1', sceneNumber: '1', unit: 'Main Unit, Splinter' } as any),
      makeScene({ id: 's2', sceneNumber: '2', unit: 'Main Unit' } as any),
    ];
    const rows = buildElementBreakdownRows({
      scenes,
      category: 'unit',
      project,
      placement: makePlacement({ s1: 0, s2: 0 }),
    });
    // Single-value custom category keeps the whole value as one element; only
    // the exact stored name resolves its Board ID label.
    expect(rows.map(r => r.name).sort()).toEqual(['3. Main Unit', 'Main Unit, Splinter']);
    const mainUnit = rows.find(r => r.key === 'MAIN UNIT')!;
    expect(mainUnit.sceneCount).toBe(1);
    expect(mainUnit.boardId).toBe('3');
    expect(rows.find(r => r.key === 'MAIN UNIT, SPLINTER')!.sceneCount).toBe(1);
  });
});

describe('sortElementBreakdownRows — board order + counts/pages/days', () => {
  const scenes = [
    makeScene({ id: 'a1', sceneNumber: '1', pageCountDecimal: 0.25, props: 'BOX' }),
    makeScene({ id: 'a2', sceneNumber: '2', pageCountDecimal: 0.25, props: 'BOX' }),
    makeScene({ id: 'b1', sceneNumber: '3', pageCountDecimal: 3, props: 'ROPE' }),
    makeScene({ id: 'b2', sceneNumber: '4', pageCountDecimal: 0.5, props: 'ROPE' }),
    makeScene({ id: 'c1', sceneNumber: '5', pageCountDecimal: 1, props: 'GUN' }),
    makeScene({ id: 'c2', sceneNumber: '6', pageCountDecimal: 1, props: 'GUN' }),
    makeScene({ id: 'c3', sceneNumber: '7', pageCountDecimal: 1, props: 'GUN' }),
    makeScene({ id: 'd1', sceneNumber: '9', pageCountDecimal: 0.25, props: 'GUN' }),
    makeScene({ id: 'd2', sceneNumber: '10', pageCountDecimal: 0.25, props: 'ROPE' }),
  ];
  // GUN: board 10, 4 scenes (3 placed on days 0/1; 1 unplaced), 3.25 pgs, 2 days
  // ROPE: board 2, 3 scenes (2 placed on day 0/1; 1 unplaced), 3.75 pgs, 2 days
  // BOX: unnumbered, 2 scenes (2 placed same day 0), 0.5 pgs, 1 day
  const rows = buildElementBreakdownRows({
    scenes,
    category: 'props',
    project: PROPS_PROJECT,
    placement: makePlacement({ a1: 0, a2: 0, b1: 0, b2: 1, c1: 0, c2: 1, c3: 1 }, {}, [0, 1]),
  });

  it('defaults to name sort in Board-ID order (unnumbered last)', () => {
    expect(sortElementBreakdownRows(rows).map(r => r.name)).toEqual(['2. ROPE', '10. GUN', 'BOX']);
    expect(sortElementBreakdownRows(rows).map(r => r.name)).toEqual(
      sortElementBreakdownRows(rows, DEFAULT_ELEMENT_BREAKDOWN_SORT).map(r => r.name),
    );
  });

  it('sorts by scene count with Board-ID tie-breaks', () => {
    const byScenes = sortElementBreakdownRows(rows, { key: 'scenes', direction: 'desc' });
    expect(byScenes.map(r => r.key)).toEqual(['GUN', 'ROPE', 'BOX']);
    expect(sortElementBreakdownRows(rows, { key: 'scenes', direction: 'asc' }).map(r => r.key)).toEqual(['BOX', 'ROPE', 'GUN']);
  });

  it('sorts by fractional pages', () => {
    const byPages = sortElementBreakdownRows(rows, { key: 'pages', direction: 'desc' });
    expect(byPages.map(r => r.key)).toEqual(['ROPE', 'GUN', 'BOX']);
    expect(byPages[0].pagesLabel).toBe('3 6/8');
  });

  it('sorts by unique shoot days (tie-break Board ID order)', () => {
    const byDays = sortElementBreakdownRows(rows, { key: 'days', direction: 'desc' });
    // ROPE & GUN both have 2 unique days → Board ID order puts ROPE (2) before GUN (10)
    expect(byDays.map(r => r.key)).toEqual(['ROPE', 'GUN', 'BOX']);
  });

  it('sorts by unscheduled count', () => {
    const byUnscheduled = sortElementBreakdownRows(rows, { key: 'unscheduled', direction: 'desc' });
    expect(byUnscheduled.map(r => ({ key: r.key, n: r.unscheduledCount }))).toEqual([
      { key: 'ROPE', n: 1 },
      { key: 'GUN', n: 1 },
      { key: 'BOX', n: 0 },
    ]);
  });
});

describe('filterElementBreakdownRows — search within category', () => {
  const rows = buildElementBreakdownRows({
    scenes: [
      makeScene({ id: 's1', sceneNumber: '12', pageCountDecimal: 1, props: 'ROPE' }),
      makeScene({ id: 's2', sceneNumber: '3', pageCountDecimal: 1, props: 'GUN' }),
      makeScene({ id: 's3', sceneNumber: '4', pageCountDecimal: 1, props: 'BOX' }),
    ],
    category: 'props',
    project: PROPS_PROJECT,
    placement: makePlacement({ s1: 0, s2: 1 }),
  });

  it('matches name, board ID, scene numbers and comma-separated tags', () => {
    expect(filterElementBreakdownRows(rows, '').map(r => r.key)).toEqual(['ROPE', 'GUN', 'BOX']);
    expect(filterElementBreakdownRows(rows, 'rope').map(r => r.key)).toEqual(['ROPE']);
    expect(filterElementBreakdownRows(rows, '10').map(r => r.key)).toEqual(['GUN']);
    expect(filterElementBreakdownRows(rows, '12').map(r => r.key)).toEqual(['ROPE']);
    expect(filterElementBreakdownRows(rows, 'gun, 3').map(r => r.key)).toEqual(['GUN']);
    expect(filterElementBreakdownRows(rows, 'gun, 12')).toEqual([]);
    expect(filterElementBreakdownRows(rows, 'no-such-prop')).toEqual([]);
  });
});

describe('describeElementPlacement', () => {
  it('writes clear summaries for all, mixed and unplaced scenes', () => {
    expect(describeElementPlacement(3, 3, 0)).toBe('All 3 scenes scheduled');
    expect(describeElementPlacement(3, 2, 1)).toBe('2 of 3 scenes scheduled · 1 unscheduled');
    expect(describeElementPlacement(1, 0, 1)).toBe('Not on the schedule — 1 unscheduled scene');
    expect(describeElementPlacement(0, 0, 0)).toBe('No scenes');
  });
});
