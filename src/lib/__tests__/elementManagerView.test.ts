import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ELEMENT_MANAGER_VIEW,
  ELEMENT_MANAGER_VIEW_PREF_PREFIX,
  elementManagerGridKey,
  elementManagerPresenceScope,
  elementManagerViewPrefKey,
  elementManagerWidthStorageKey,
  readElementManagerViewPref,
  resolveSearchFlashKeys,
  resolveSearchJumpIndex,
  resolveSearchJumpKey,
  writeElementManagerViewPref,
  type ElementViewPrefStorage,
} from '../elementManagerView';

function memoryStorage(): ElementViewPrefStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
  };
}

describe('Element Manager view preference (local, per user × project)', () => {
  it('defaults to Classic and persists Classic/Glide per user + project', () => {
    const storage = memoryStorage();
    expect(DEFAULT_ELEMENT_MANAGER_VIEW).toBe('classic');
    expect(readElementManagerViewPref('user-a', 'proj-1', storage)).toBe('classic');

    writeElementManagerViewPref('user-a', 'proj-1', 'glide', storage);
    expect(readElementManagerViewPref('user-a', 'proj-1', storage)).toBe('glide');
    expect(storage.map.get(elementManagerViewPrefKey('user-a', 'proj-1'))).toBe('glide');
    expect(elementManagerViewPrefKey('user-a', 'proj-1')).toBe(`${ELEMENT_MANAGER_VIEW_PREF_PREFIX}:user-a:proj-1`);

    // Another project or user keeps its own scope; never leaks.
    expect(readElementManagerViewPref('user-a', 'proj-2', storage)).toBe('classic');
    expect(readElementManagerViewPref('user-b', 'proj-1', storage)).toBe('classic');
    // Signed-out scope uses `local`.
    expect(elementManagerViewPrefKey(null, 'proj-1')).toBe(`${ELEMENT_MANAGER_VIEW_PREF_PREFIX}:local:proj-1`);
  });

  it('tolerates malformed values and throwing storage', () => {
    const storage = memoryStorage();
    storage.map.set(elementManagerViewPrefKey('u', 'p'), 'garbage');
    expect(readElementManagerViewPref('u', 'p', storage)).toBe('classic');
    const broken: ElementViewPrefStorage = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('quota'); },
    };
    expect(readElementManagerViewPref('u', 'p', broken)).toBe('classic');
    expect(() => writeElementManagerViewPref('u', 'p', 'glide', broken)).not.toThrow();
    expect(readElementManagerViewPref('u', 'p', null)).toBe('classic');
  });
});

describe('Element Manager grid identity', () => {
  it('scopes presence, column layout and widths per category', () => {
    expect(elementManagerGridKey('cast')).toBe('element-manager:cast');
    expect(elementManagerPresenceScope('props')).toBe('element-manager:props');
    expect(elementManagerGridKey('cast')).not.toBe(elementManagerGridKey('props'));
    expect(elementManagerWidthStorageKey('cast')).toBe('element_cast');
  });
});

describe('Element Manager search jump helpers', () => {
  const rowKeys = ['ZIP', 'APPLE', 'BAG', 'CAR'];
  it('picks the first present hit in current display order (stable row keys)', () => {
    expect(resolveSearchJumpIndex(rowKeys, ['BAG', 'CAR'])).toBe(2);
    expect(resolveSearchJumpKey(rowKeys, ['MISSING', 'CAR', 'APPLE'])).toBe('APPLE');
    // Display order wins over the hit order (sorting/search order independent).
    expect(resolveSearchJumpKey(rowKeys, ['CAR', 'APPLE'])).toBe('APPLE');
    expect(resolveSearchJumpKey(rowKeys, ['MISSING'])).toBeNull();
    expect(resolveSearchJumpIndex(rowKeys, [])).toBe(-1);
  });

  it('flashes only hits that exist in the current category rows', () => {
    expect(resolveSearchFlashKeys(rowKeys, ['BAG', 'GONE', 'ZIP'])).toEqual(['BAG', 'ZIP']);
    expect(resolveSearchFlashKeys(rowKeys, ['GONE'])).toEqual([]);
  });
});
