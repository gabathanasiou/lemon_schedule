import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_VIEW,
  MANAGER_ALL_CATEGORY_KEY,
  MANAGER_WORKSPACE_VIEW_PREF_PREFIX,
  canSwitchWorkspaceView,
  filterManagerGlideRows,
  findManagerGlideFocusTarget,
  managerGlideGridSelector,
  indexWorkspaceRowsByKey,
  isManagerAllCategory,
  isWorkspaceView,
  managerAllCategoryLabel,
  managerViewFromRouteMode,
  managerWorkspaceViewPrefKey,
  nextManagerSortState,
  normalizeWorkspaceCategory,
  readManagerWorkspaceViewPref,
  readWorkspaceViewPref,
  resolveExactSearchTargetKey,
  resolveSearchFlashKeys,
  resolveSearchJumpIndex,
  resolveSearchJumpKey,
  resolveWorkspaceSelection,
  routeModeFromManagerView,
  sortManagerGlideRows,
  workspaceViewPrefKey,
  writeManagerWorkspaceViewPref,
  writeWorkspaceViewPref,
  type WorkspacePrefStorage,
} from '../managerWorkspace';

function memoryStorage(): WorkspacePrefStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
  };
}

describe('shared workspace view preference (local, per user × project × area)', () => {
  it('defaults to Classic and persists per area + user + project without leaking', () => {
    const storage = memoryStorage();
    expect(DEFAULT_WORKSPACE_VIEW).toBe('classic');
    expect(readManagerWorkspaceViewPref('crew', 'user-a', 'proj-1', storage)).toBe('classic');

    writeManagerWorkspaceViewPref('crew', 'user-a', 'proj-1', 'glide', storage);
    expect(readManagerWorkspaceViewPref('crew', 'user-a', 'proj-1', storage)).toBe('glide');
    expect(storage.map.get(managerWorkspaceViewPrefKey('crew', 'user-a', 'proj-1'))).toBe('glide');
    expect(managerWorkspaceViewPrefKey('crew', 'user-a', 'proj-1'))
      .toBe(`${MANAGER_WORKSPACE_VIEW_PREF_PREFIX}:crew:user-a:proj-1`);

    // Locations keeps its own preference; other users/projects stay independent.
    expect(readManagerWorkspaceViewPref('locations', 'user-a', 'proj-1', storage)).toBe('classic');
    writeManagerWorkspaceViewPref('locations', 'user-a', 'proj-1', 'glide', storage);
    expect(readManagerWorkspaceViewPref('locations', 'user-a', 'proj-1', storage)).toBe('glide');
    expect(readManagerWorkspaceViewPref('crew', 'user-a', 'proj-2', storage)).toBe('classic');
    expect(readManagerWorkspaceViewPref('crew', 'user-b', 'proj-1', storage)).toBe('classic');
    // Signed-out scope uses `local`.
    expect(managerWorkspaceViewPrefKey('crew', null, 'proj-1'))
      .toBe(`${MANAGER_WORKSPACE_VIEW_PREF_PREFIX}:crew:local:proj-1`);
  });

  it('supports the single-area key format and tolerates malformed / throwing storage', () => {
    const storage = memoryStorage();
    expect(workspaceViewPrefKey('pref', 'u', 'p')).toBe('pref:u:p');
    expect(workspaceViewPrefKey('pref', null, 'p', 'crew')).toBe('pref:crew:local:p');
    writeWorkspaceViewPref('pref', 'u', 'p', 'glide', storage);
    expect(readWorkspaceViewPref('pref', 'u', 'p', storage)).toBe('glide');
    storage.map.set('pref:u:p', 'garbage');
    expect(readWorkspaceViewPref('pref', 'u', 'p', storage)).toBe('classic');
    expect(isWorkspaceView('manager')).toBe(false);
    expect(isWorkspaceView('glide')).toBe(true);

    const broken: WorkspacePrefStorage = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('quota'); },
    };
    expect(readManagerWorkspaceViewPref('crew', 'u', 'p', broken)).toBe('classic');
    expect(() => writeManagerWorkspaceViewPref('crew', 'u', 'p', 'glide', broken)).not.toThrow();
    expect(readManagerWorkspaceViewPref('crew', 'u', 'p', null)).toBe('classic');
  });
});

describe('workspace route mode mapping', () => {
  it('maps manager/glide route modes to classic/glide workspace views', () => {
    expect(managerViewFromRouteMode('glide')).toBe('glide');
    expect(managerViewFromRouteMode('manager')).toBe('classic');
    expect(managerViewFromRouteMode(undefined)).toBe('classic');
    expect(managerViewFromRouteMode('nonsense')).toBe('classic');
    expect(routeModeFromManagerView('classic')).toBe('manager');
    expect(routeModeFromManagerView('glide')).toBe('glide');
  });
});

describe('workspace category + selection helpers', () => {
  it('normalizes a requested category to a valid key', () => {
    const cats = [{ key: 'producer' }, { key: 'director' }];
    expect(normalizeWorkspaceCategory(cats, 'director')).toBe('director');
    expect(normalizeWorkspaceCategory(cats, 'missing')).toBe('producer');
    expect(normalizeWorkspaceCategory(cats, null, 'director')).toBe('director');
    expect(normalizeWorkspaceCategory(['a', 'b'], 'b')).toBe('b');
    expect(normalizeWorkspaceCategory([], 'x')).toBe('');
  });

  it('resolves selected record identity against current rows and indexes rows by key', () => {
    const rows = [{ key: 'p1', name: 'ALICE' }, { key: 'p2', name: 'BOB' }];
    expect(resolveWorkspaceSelection(rows, 'p2')).toBe('p2');
    expect(resolveWorkspaceSelection(rows, 'gone')).toBeNull();
    expect(resolveWorkspaceSelection(rows, null)).toBeNull();
    const map = indexWorkspaceRowsByKey(rows);
    expect(map.get('p1')?.name).toBe('ALICE');
    expect(map.get('gone')).toBeUndefined();
  });

  it('allows a view switch only to a different view with no pending merge', () => {
    expect(canSwitchWorkspaceView('classic', 'glide', false)).toBe(true);
    expect(canSwitchWorkspaceView('classic', 'glide', true)).toBe(false);
    expect(canSwitchWorkspaceView('glide', 'glide', false)).toBe(false);
  });
});

describe('workspace search jump helpers', () => {
  const rowKeys = ['ZIP', 'APPLE', 'BAG', 'CAR'];
  it('picks the first present hit in display order by stable row key', () => {
    expect(resolveSearchJumpIndex(rowKeys, ['BAG', 'CAR'])).toBe(2);
    expect(resolveSearchJumpKey(rowKeys, ['MISSING', 'CAR', 'APPLE'])).toBe('APPLE');
    expect(resolveSearchJumpKey(rowKeys, ['MISSING'])).toBeNull();
    expect(resolveSearchJumpIndex(rowKeys, [])).toBe(-1);
    expect(resolveSearchFlashKeys(rowKeys, ['BAG', 'GONE', 'ZIP'])).toEqual(['BAG', 'ZIP']);
  });

  it('focuses the exact clicked record even when another hit appears earlier', () => {
    expect(resolveExactSearchTargetKey(rowKeys, 'CAR', ['APPLE', 'CAR'])).toBe('CAR');
    // A stale/missing clicked row falls back to the first present match.
    expect(resolveExactSearchTargetKey(rowKeys, 'GONE', ['APPLE', 'CAR'])).toBe('APPLE');
    expect(resolveExactSearchTargetKey(rowKeys, null, ['MISSING'])).toBeNull();
  });
});

describe('manager All category + local Glide filter/sort', () => {
  const rows = [
    { key: 'a', categoryKey: 'producer', name: 'b', phone: '2' },
    { key: 'b', categoryKey: 'director', name: 'A', phone: '' },
    { key: 'c', categoryKey: 'producer', name: 'C', phone: '1' },
  ];

  it('labels and detects the All pseudo-category', () => {
    expect(MANAGER_ALL_CATEGORY_KEY).toBe('__all__');
    expect(isManagerAllCategory(MANAGER_ALL_CATEGORY_KEY)).toBe(true);
    expect(isManagerAllCategory('producer')).toBe(false);
    expect(isManagerAllCategory(null)).toBe(false);
    expect(managerAllCategoryLabel('roles')).toBe('All roles');
    expect(managerAllCategoryLabel('types')).toBe('All types');
  });

  it('filters Glide rows to the selected category and restores everyone for All', () => {
    expect(filterManagerGlideRows(rows, 'producer').map(r => r.key)).toEqual(['a', 'c']);
    expect(filterManagerGlideRows(rows, MANAGER_ALL_CATEGORY_KEY).map(r => r.key)).toEqual(['a', 'b', 'c']);
    expect(filterManagerGlideRows(rows, null).map(r => r.key)).toEqual(['a', 'b', 'c']);
    expect(filterManagerGlideRows(rows, 'missing')).toEqual([]);
  });

  it('sorts locally with direction, empty values last and stable ties', () => {
    expect(sortManagerGlideRows(rows, null).map(r => r.key)).toEqual(['a', 'b', 'c']);
    expect(sortManagerGlideRows(rows, { key: 'name', direction: 'asc' }).map(r => r.key)).toEqual(['b', 'a', 'c']);
    expect(sortManagerGlideRows(rows, { key: 'name', direction: 'desc' }).map(r => r.key)).toEqual(['c', 'a', 'b']);
    // Phone: '1' < '2', empty last in both directions.
    expect(sortManagerGlideRows(rows, { key: 'phone', direction: 'asc' }).map(r => r.key)).toEqual(['c', 'a', 'b']);
    expect(sortManagerGlideRows(rows, { key: 'phone', direction: 'desc' }).map(r => r.key)).toEqual(['a', 'c', 'b']);
    // Input order is never mutated.
    expect(rows.map(r => r.key)).toEqual(['a', 'b', 'c']);
  });

  it('toggles direction for the active column and starts new columns ascending', () => {
    expect(nextManagerSortState(null, 'name')).toEqual({ key: 'name', direction: 'asc' });
    expect(nextManagerSortState({ key: 'name', direction: 'asc' }, 'name')).toEqual({ key: 'name', direction: 'desc' });
    expect(nextManagerSortState({ key: 'name', direction: 'desc' }, 'name')).toEqual({ key: 'name', direction: 'asc' });
    expect(nextManagerSortState({ key: 'name', direction: 'desc' }, 'phone')).toEqual({ key: 'phone', direction: 'asc' });
    expect(nextManagerSortState(null, 'name', 'desc')).toEqual({ key: 'name', direction: 'desc' });
  });

  it('resolves the Glide focus target from the supplied owner document (pop-outs)', () => {
    const target = { focus() {} } as unknown as HTMLElement;
    const grid = { querySelector: (sel: string) => (sel === '[tabindex="0"]' ? target : null) };
    const calls: string[] = [];
    const ownerDoc = {
      querySelector: (sel: string) => {
        calls.push(sel);
        return grid;
      },
    } as unknown as Document;
    expect(managerGlideGridSelector('crew-glide')).toBe('[data-presence-grid="crew-glide"]');
    expect(findManagerGlideFocusTarget(ownerDoc, 'crew-glide')).toBe(target);
    expect(calls).toEqual(['[data-presence-grid="crew-glide"]']);
    expect(findManagerGlideFocusTarget(null, 'crew-glide')).toBeNull();
  });
});
