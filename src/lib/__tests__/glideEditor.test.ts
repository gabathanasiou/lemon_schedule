import { describe, it, expect } from 'vitest';
import { GridCellKind } from '@glideapps/glide-data-grid';
import { resolveTextEnterCommit } from '../glideEditor';

/**
 * R4 #2 — the stock TextCellEntry editor commits on Enter with the editor's
 * current value when edit-on-type seeded a character WITHOUT firing onChange
 * (`committedCell()` is undefined), while still preferring a real onChange
 * commit (fast Fill→Enter stale tempValue fix) and ignoring untouched opens.
 */
describe('glideEditor — resolveTextEnterCommit', () => {
  const committed = { kind: GridCellKind.Text, data: 'typed', displayData: 'typed' };

  it('prefers the onChange-committed cell (fast fill + enter)', () => {
    expect(resolveTextEnterCommit(committed, { openedByKey: false, currentVal: 'stale', storedValue: 'old' })).toBe(committed);
    expect(resolveTextEnterCommit(committed, { openedByKey: true, currentVal: 'stale', storedValue: 'old' })).toBe(committed);
  });

  it('commits the seeded character on a single-key edit + Enter when no onChange fired', () => {
    const cell = resolveTextEnterCommit(undefined, { openedByKey: true, currentVal: '7', storedValue: '' }) as any;
    expect(cell).toEqual({ kind: GridCellKind.Text, data: '7', displayData: '7', allowOverlay: true });
    const replaced = resolveTextEnterCommit(undefined, { openedByKey: true, currentVal: '12', storedValue: '1' }) as any;
    expect(replaced.data).toBe('12');
  });

  it('commits a changed current value even without an initialValue seed', () => {
    const cell = resolveTextEnterCommit(undefined, { openedByKey: false, currentVal: 'expensive', storedValue: 'cheap' }) as any;
    expect(cell).toEqual({ kind: GridCellKind.Text, data: 'expensive', displayData: 'expensive', allowOverlay: true });
  });

  it('does not commit an untouched plain open (double-click + Enter)', () => {
    expect(resolveTextEnterCommit(undefined, { openedByKey: false, currentVal: 'same', storedValue: 'same' })).toBeUndefined();
  });
});
