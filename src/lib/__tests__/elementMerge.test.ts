import { describe, it, expect } from 'vitest';
import { reducer } from '../../store/reducer';
import type { Action, State } from '../../store/reducer';

// Reducer-level coverage of the Element Manager's buffered save (MERGE_ELEMENTS).
// The UI diff builder (`computeCategoryDiff`) turns buffered row edits into
// `{ renames, removes, adds }`; these tests pin the semantics so the e2e spec
// only needs to prove the UI save path. Fixture mirrors the controlled dataset
// in e2e/element-manager-merge.spec.ts.

const VEHICLES = ['FISHING BOAT', 'fishing boat', 'boat', 'ship', 'car', 'CAR'];

function makeProject(): any {
  const scenes = Array.from({ length: 16 }, (_, i) => {
    let vehicles = '';
    if (i < 3) vehicles = 'fishing boat';
    else if (i < 8) vehicles = 'boat';
    else if (i === 8) vehicles = 'ship';
    else if (i === 9) vehicles = 'car';
    else if (i === 10) vehicles = 'CAR';
    return { id: `s${i}`, sceneNumber: String(i + 1), cast: '', vehicles, props: i < 15 ? 'gun' : '' };
  });
  return {
    scenes,
    breakdownElements: {
      vehicles: VEHICLES.map(v => ({ id: v, name: v })),
      props: [{ id: 'gun', name: 'gun' }],
    },
    elementsTrash: [],
  };
}

function init(): State {
  return { past: [], present: makeProject(), future: [], _batchDepth: 0 };
}

const merge = (state: State, payload: any): State =>
  reducer(state, { type: 'MERGE_ELEMENTS', payload } as Action);

const vehicleNames = (p: any): string[] => (p.breakdownElements?.vehicles || []).map((e: any) => e.name);

function sceneCounts(p: any, field = 'vehicles'): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of p.scenes) {
    for (const item of String(s[field] || '').split(',').map((x: string) => x.trim().toLowerCase()).filter(Boolean)) {
      counts[item] = (counts[item] || 0) + 1;
    }
  }
  return counts;
}

describe('MERGE_ELEMENTS', () => {
  it('renames into an existing element name and collapses to one entry', () => {
    const s = merge(init(), { category: 'vehicles', renames: [{ oldName: 'FISHING BOAT', newName: 'fishing boat' }], removes: [], adds: [] });
    const names = vehicleNames(s.present).map(n => n.toLowerCase());
    expect(names.filter(n => n === 'fishing boat')).toHaveLength(1);
    expect(sceneCounts(s.present)['fishing boat']).toBe(3);
  });

  it('renames into a scene-only name and rewrites the scenes', () => {
    const s = merge(init(), { category: 'vehicles', renames: [{ oldName: 'fishing boat', newName: 'boat' }], removes: [], adds: [] });
    const counts = sceneCounts(s.present);
    expect(counts['boat']).toBe(8); // 5 original + 3 renamed
    expect(counts['fishing boat']).toBeUndefined();
  });

  it('merges both case-duplicates into the same new name', () => {
    const s = merge(init(), {
      category: 'vehicles',
      renames: [{ oldName: 'fishing boat', newName: 'ski boat' }, { oldName: 'FISHING BOAT', newName: 'ski boat' }],
      removes: [],
      adds: [],
    });
    expect(vehicleNames(s.present).filter(n => n === 'ski boat')).toHaveLength(1);
    expect(vehicleNames(s.present).some(n => n.toLowerCase() === 'fishing boat')).toBe(false);
    expect(sceneCounts(s.present)['ski boat']).toBe(3);
  });

  it('a plain unique rename keeps the scene values', () => {
    const s = merge(init(), { category: 'props', renames: [{ oldName: 'gun', newName: 'cannon' }], removes: [], adds: [] });
    expect((s.present.breakdownElements.props || []).map((e: any) => e.name)).toContain('cannon');
    const counts = sceneCounts(s.present, 'props');
    expect(counts['cannon']).toBe(15);
    expect(counts['gun']).toBeUndefined();
  });

  it('removing a case-duplicate leaves the surviving scenes untouched and does not trash it', () => {
    const s = merge(init(), {
      category: 'vehicles',
      renames: [],
      removes: [{ id: 'FISHING BOAT', name: 'FISHING BOAT', toTrash: false }],
      adds: [],
    });
    expect(vehicleNames(s.present)).not.toContain('FISHING BOAT');
    expect(vehicleNames(s.present)).toContain('fishing boat');
    expect(sceneCounts(s.present)['fishing boat']).toBe(3);
    expect((s.present.elementsTrash || []).filter((t: any) => t.category === 'vehicles')).toHaveLength(0);
  });

  it('removing a unique element drops it from scenes and pushes it to trash', () => {
    const s = merge(init(), {
      category: 'vehicles',
      renames: [],
      removes: [{ id: 'ship', name: 'ship', toTrash: true }],
      adds: [],
    });
    expect(vehicleNames(s.present)).not.toContain('ship');
    expect(sceneCounts(s.present)['ship']).toBeUndefined();
    expect((s.present.elementsTrash || []).filter((t: any) => t.category === 'vehicles' && t.element.id === 'ship')).toHaveLength(1);
  });

  it('swapping two names keeps the scene values distinct (atomic rename)', () => {
    const s = merge(init(), {
      category: 'vehicles',
      renames: [{ oldName: 'boat', newName: 'fishing boat' }, { oldName: 'fishing boat', newName: 'boat' }],
      removes: [],
      adds: [],
    });
    const counts = sceneCounts(s.present);
    expect(counts['boat']).toBe(3); // former fishing-boat scenes
    expect(counts['fishing boat']).toBe(5); // former boat scenes
  });

  it('a no-op merge leaves the list untouched (pre-existing pairs stay distinct)', () => {
    const s = merge(init(), { category: 'vehicles', renames: [], removes: [], adds: [] });
    expect(vehicleNames(s.present)).toEqual(VEHICLES);
  });

  it('an unrelated rename leaves pre-existing case-variant pairs distinct', () => {
    const s = merge(init(), { category: 'vehicles', renames: [{ oldName: 'ship', newName: 'schooner' }], removes: [], adds: [] });
    const names = vehicleNames(s.present);
    expect(names).toContain('schooner');
    expect(names.filter(n => n.toLowerCase() === 'car')).toEqual(['car', 'CAR']);
    expect(names.filter(n => n.toLowerCase() === 'fishing boat')).toEqual(['FISHING BOAT', 'fishing boat']);
  });

  it('a batched save is ONE undo entry that restores elements and scenes', () => {
    const s0 = init();
    let s = reducer(s0, { type: 'BATCH_START' } as Action);
    s = merge(s, { category: 'vehicles', renames: [{ oldName: 'fishing boat', newName: 'boat' }], removes: [], adds: [] });
    s = merge(s, { category: 'props', renames: [{ oldName: 'gun', newName: 'cannon' }], removes: [], adds: [] });
    s = reducer(s, { type: 'BATCH_COMMIT' } as Action);
    expect(s.past).toHaveLength(1);

    const undone = reducer(s, { type: 'UNDO' } as Action);
    expect(vehicleNames(undone.present)).toEqual(vehicleNames(s0.present));
    expect(sceneCounts(undone.present)).toEqual(sceneCounts(s0.present));
    expect((undone.present.breakdownElements.props || []).map((e: any) => e.name)).toEqual(['gun']);
  });
});

/** Roadmap 257 — Board IDs flow through every element write path. */
describe('Board IDs', () => {
  const numbered = (): State => ({
    past: [],
    future: [],
    _batchDepth: 0,
    present: {
      scenes: [],
      breakdownElements: {
        props: [
          { id: 'gun', name: 'gun', boardId: '3' },
          { id: 'torch', name: 'torch', boardId: '7' },
        ],
      },
      elementsTrash: [],
    } as any,
  });

  it('ADD_ELEMENT numbers a new element after the highest', () => {
    const s = reducer(numbered(), { type: 'ADD_ELEMENT', payload: { category: 'props', element: { id: 'lamp', name: 'lamp' } } } as Action);
    expect(s.present.breakdownElements.props.find((e: any) => e.id === 'lamp').boardId).toBe('8');
  });

  it('MERGE_ELEMENTS adds get numbers and renames keep the number', () => {
    const s = merge(numbered(), {
      category: 'props',
      renames: [{ oldName: 'gun', newName: 'pistol' }],
      removes: [],
      adds: [{ id: 'lamp', name: 'lamp' }],
    });
    const byId = new Map(s.present.breakdownElements.props.map((e: any) => [e.id, e]));
    expect(byId.get('gun')).toMatchObject({ name: 'pistol', boardId: '3' });
    expect((byId.get('lamp') as any).boardId).toBe('8');
  });

  it('delete keeps the number in trash; restore brings it back', () => {
    let s = reducer(numbered(), { type: 'DELETE_ELEMENT', payload: { category: 'props', id: 'torch' } } as Action);
    expect(s.present.elementsTrash[0].element.boardId).toBe('7');
    s = reducer(s, { type: 'RESTORE_ELEMENT_FROM_TRASH', payload: 'torch' } as Action);
    expect(s.present.breakdownElements.props.find((e: any) => e.id === 'torch').boardId).toBe('7');
  });

  it('restoring a pre-257 element assigns the next free number', () => {
    const s0 = numbered();
    s0.present.elementsTrash = [{ category: 'props', element: { id: 'old', name: 'old' }, deletedAt: 1 }];
    const s = reducer(s0, { type: 'RESTORE_ELEMENT_FROM_TRASH', payload: 'old' } as Action);
    expect(s.present.breakdownElements.props.find((e: any) => e.id === 'old').boardId).toBe('8');
  });
});

/** Roadmap 157 — performer details must survive every cast write path. */
describe('cast details', () => {
  const castState = (): State => ({
    past: [],
    future: [],
    _batchDepth: 0,
    present: {
      scenes: [{ id: 's1', sceneNumber: '1', cast: '1' }],
      castMembers: [{ id: '1', name: 'GEORGE', performer: 'James Stewart', phone: '213-555-2345' }],
      breakdownElements: {},
      elementsTrash: [],
    } as any,
  });

  it('UPDATE_CAST_MEMBER merges, so a name-only patch keeps the details', () => {
    const s = reducer(castState(), { type: 'UPDATE_CAST_MEMBER', payload: { id: '1', name: 'GEORGE BAILEY' } } as Action);
    expect(s.present.castMembers[0]).toMatchObject({
      name: 'GEORGE BAILEY',
      performer: 'James Stewart',
      phone: '213-555-2345',
    });
  });

  it('a Board ID change through UPDATE_ELEMENT keeps the details', () => {
    const s = reducer(castState(), { type: 'UPDATE_ELEMENT', payload: { category: 'cast', id: '1', updates: { id: '7' } } } as Action);
    expect(s.present.castMembers[0]).toMatchObject({ id: '7', performer: 'James Stewart' });
    expect(s.present.scenes[0].cast).toBe('7');
  });

  it('delete → trash → restore keeps the details', () => {
    let s = reducer(castState(), { type: 'DELETE_ELEMENT', payload: { category: 'cast', id: '1' } } as Action);
    expect(s.present.elementsTrash[0].element).toMatchObject({ performer: 'James Stewart' });
    s = reducer(s, { type: 'RESTORE_ELEMENT_FROM_TRASH', payload: '1' } as Action);
    expect(s.present.castMembers[0]).toMatchObject({ performer: 'James Stewart', phone: '213-555-2345' });
  });
});

/** R2 #5 follow-up — element actions must honour single-value custom categories. */
describe('element actions with custom categories', () => {
  const UNIT = 'Main Unit, Splinter';
  const custom = (multiValue: boolean) => [{ key: 'unit', label: 'Unit', icon: 'Tag', multiValue }];

  const stateFor = (multiValue: boolean, scenes: any[], elements: any[]): State => ({
    past: [],
    future: [],
    _batchDepth: 0,
    present: {
      scenes,
      breakdownElements: { unit: elements },
      elementsTrash: [],
      customCategories: custom(multiValue),
      scriptAnnotations: [],
      links: [],
    } as any,
  });

  it('UPDATE_ELEMENT derives the scene-only single-value element without splitting, then renames whole', () => {
    const s0 = stateFor(false, [
      { id: 's1', sceneNumber: '1', cast: '', unit: UNIT },
    ], []);
    const s = reducer(s0, {
      type: 'UPDATE_ELEMENT',
      payload: { category: 'unit', id: UNIT, updates: { name: 'Stage B, Rig 2' } },
    } as Action);
    expect(s.present.breakdownElements.unit).toHaveLength(1);
    expect(s.present.breakdownElements.unit[0]).toMatchObject({ id: UNIT, name: 'Stage B, Rig 2' });
    expect((s.present.scenes.find((x: any) => x.id === 's1') as any).unit).toBe('Stage B, Rig 2');
  });

  it('DELETE_ELEMENT removes the whole single-value value, leaving its comma intact elsewhere', () => {
    const s0 = stateFor(false, [
      { id: 's1', sceneNumber: '1', cast: '', unit: UNIT },
      { id: 's2', sceneNumber: '2', cast: '', unit: 'Other' },
    ], [{ id: UNIT, name: UNIT, boardId: '1' }]);
    const s = reducer(s0, { type: 'DELETE_ELEMENT', payload: { category: 'unit', id: UNIT } } as Action);
    expect((s.present.scenes.find((x: any) => x.id === 's1') as any).unit).toBe('');
    expect((s.present.scenes.find((x: any) => x.id === 's2') as any).unit).toBe('Other');
    expect(s.present.breakdownElements.unit).toHaveLength(0);
  });

  it('MERGE_ELEMENTS renames/removes single-value values whole, never splitting the comma', () => {
    const s0 = stateFor(false, [
      { id: 's1', sceneNumber: '1', cast: '', unit: UNIT },
      { id: 's2', sceneNumber: '2', cast: '', unit: 'Main Unit' },
    ], [
      { id: 'Main Unit', name: 'Main Unit', boardId: '1' },
      { id: UNIT, name: UNIT, boardId: '2' },
    ]);
    const s = reducer(s0, {
      type: 'MERGE_ELEMENTS',
      payload: {
        category: 'unit',
        renames: [{ oldName: UNIT, newName: 'Stage B, Rig' }],
        removes: [{ id: 'Main Unit', name: 'Main Unit', toTrash: false }],
        adds: [],
      },
    } as Action);
    expect((s.present.scenes.find((x: any) => x.id === 's1') as any).unit).toBe('Stage B, Rig');
    expect((s.present.scenes.find((x: any) => x.id === 's2') as any).unit).toBe('');
    expect(s.present.breakdownElements.unit.map((e: any) => e.name)).toEqual(['Stage B, Rig']);
  });

  it('multi-value custom categories still split on commas for rename/delete/merge', () => {
    const s0 = stateFor(true, [
      { id: 's1', sceneNumber: '1', cast: '', unit: 'Alpha, Beta' },
    ], [
      { id: 'Alpha', name: 'Alpha', boardId: '1' },
      { id: 'Beta', name: 'Beta', boardId: '2' },
    ]);
    const renamed = reducer(s0, {
      type: 'MERGE_ELEMENTS',
      payload: {
        category: 'unit',
        renames: [{ oldName: 'Alpha', newName: 'Gamma' }],
        removes: [],
        adds: [],
      },
    } as Action);
    expect((renamed.present.scenes[0] as any).unit).toBe('Gamma, Beta');

    const deleted = reducer(s0, { type: 'DELETE_ELEMENT', payload: { category: 'unit', id: 'Alpha' } } as Action);
    expect((deleted.present.scenes[0] as any).unit).toBe('Beta');
  });
});
