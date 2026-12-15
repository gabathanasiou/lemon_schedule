import { describe, expect, it } from 'vitest';
import {
  elementManagerGridKey,
  elementManagerPresenceScope,
  elementManagerWidthStorageKey,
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

