import { describe, expect, it } from 'vitest';
import {
  elementManagerGridKey,
  elementManagerPresenceScope,
  elementManagerWidthStorageKey,
  nextElementColumnViewStep,
  resolveSearchFlashKeys,
  resolveSearchJumpIndex,
  resolveSearchJumpKey,
  resolveSearchJumpTarget,
} from '../elementManagerView';

describe('Element Manager grid identity (Glide only)', () => {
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
    expect(resolveSearchJumpKey(rowKeys, ['CAR', 'APPLE'])).toBe('APPLE');
    expect(resolveSearchJumpKey(rowKeys, ['MISSING'])).toBeNull();
    expect(resolveSearchJumpIndex(rowKeys, [])).toBe(-1);
  });

  it('flashes only hits that exist in the current category rows', () => {
    expect(resolveSearchFlashKeys(rowKeys, ['BAG', 'GONE', 'ZIP'])).toEqual(['BAG', 'ZIP']);
    expect(resolveSearchFlashKeys(rowKeys, ['GONE'])).toEqual([]);
  });

  it('focuses the exact clicked search result (never another match) and flashes every match including the target', () => {
    const rows = ['GEORGE', 'MARY', 'MARY2'];
    expect(resolveSearchJumpTarget(rows, 'MARY', ['GEORGE', 'MARY', 'MARY2'])).toBe('MARY');
    expect(resolveSearchJumpTarget(rows, 'MARY2', ['GEORGE', 'MARY', 'MARY2'])).toBe('MARY2');
    // Clicked record is stale/deleted: the shared helper falls back to the
    // first matching row in display order.
    expect(resolveSearchJumpTarget(rows, 'GONE', ['GEORGE', 'MARY'])).toBe('GEORGE');
    expect(resolveSearchJumpTarget(rows, 'GONE', ['MISSING'])).toBeNull();
    // Legacy callers without a clicked key fall back to display order.
    expect(resolveSearchJumpTarget(rows, null, ['MARY2', 'MARY'])).toBe('MARY');
    // The selected target visibly flashes too (like Classic) while the other
    // matches flash as secondary feedback.
    expect(resolveSearchFlashKeys(rows, ['GEORGE', 'MARY', 'MARY2'])).toEqual(['GEORGE', 'MARY', 'MARY2']);
  });
});

describe('Element column-view layout stepping', () => {
  it('reveals missing keys, hides extras, then moves into the target order', () => {
    expect(nextElementColumnViewStep(['name', 'boardId', 'occ'], ['boardId', 'name'])).toEqual({ kind: 'hide', key: 'occ' });
    expect(nextElementColumnViewStep(['occ'], ['boardId', 'name'])).toEqual({ kind: 'reveal', keys: ['boardId', 'name'] });
    expect(nextElementColumnViewStep(['name', 'boardId'], ['boardId', 'name', 'occ'])).toEqual({ kind: 'reveal', keys: ['occ'] });
    expect(nextElementColumnViewStep(['name', 'boardId', 'occ'], ['boardId', 'name', 'occ'])).toEqual({ kind: 'move', key: 'boardId', direction: -1 });
    expect(nextElementColumnViewStep(['boardId', 'occ', 'name'], ['boardId', 'name', 'occ'])).toEqual({ kind: 'move', key: 'name', direction: -1 });
    expect(nextElementColumnViewStep(['boardId', 'name', 'occ'], ['boardId', 'name', 'occ'])).toBeNull();
  });

  it('unfreezes a blocking identity column instead of issuing a no-op move', () => {
    // Freeze Name only, click Summary where Lock/Board ID lead Name: the old
    // stepper asked for a boardId move that moveColumn silently no-oped
    // (leaving a stale target for later manual changes).
    const current = ['name', 'boardId', 'idLock', 'occ'];
    const target = ['boardId', 'idLock', 'name', 'occ'];
    expect(nextElementColumnViewStep(current, target, { frozenKeys: ['name'] })).toEqual({ kind: 'unfreeze', key: 'name' });
    // Once unfrozen the move is legal within the unfrozen zone.
    expect(nextElementColumnViewStep(current, target, { frozenKeys: [] })).toEqual({ kind: 'move', key: 'boardId', direction: -1 });
    // A locked target-order impossibility returns null so the controller clears
    // its target rather than retrying/hijacking manual column changes.
    expect(nextElementColumnViewStep(['boardId', 'name'], ['name', 'boardId'], { lockedKeys: ['boardId'] })).toBeNull();
  });
});
