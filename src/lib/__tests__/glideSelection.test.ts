import { describe, it, expect } from 'vitest';
import type { GridSelection } from '@glideapps/glide-data-grid';
import { budgetGridPresenceScope, collapsedRowAnchorLookup } from '../budget/gridRows';
import {
  adoptGlideCachedSelection,
  effectiveGridRange,
  indexOfKey,
  isGlideSelectionInBounds,
  peerSelectionPublishDecision,
  reconcileGlideSelection,
  resolveFollowScrollTarget,
  resolveGlideCachedScopeSelection,
  resolveGlideScopeSelection,
  resolveGlideSelection,
  resolveKeyIndex,
  resolveSelectionRange,
  selectionRangeToWire,
  withAlpha,
  type GlideCachedSelection,
  type GlideSelectionLayout,
} from '../glideSelection';

/**
 * Roadmap 234 — the selection geometry shared by every Glide surface; roadmap
 * 401 — exact resolution by stable keys across different layouts (never a
 * neighbouring cell), hidden-target quiet activity, range suppression and
 * local selection reconciliation. The canvas/DOM halves are manual checks;
 * everything pure lands here.
 */

describe('resolveGlideScopeSelection — logical grid identity change (R1 #3)', () => {
  it('adopts the new scope cache (or empty) and never carries the old selection', () => {
    const oldSel = { label: 'day-1-selection' };
    const newSel = { label: 'day-2-selection' };
    const cache = new Map<string, { label: string }>([[ 'day:1', oldSel ], [ 'day:2', newSel ]]);
    const empty = { label: 'empty' };
    const agedOut = resolveGlideScopeSelection('day:1', 'day:2', oldSel, cache, empty);
    expect(agedOut.changed).toBe(true);
    expect(agedOut.state.selectionKey).toBe('day:2');
    expect(agedOut.state.selection).toBe(newSel);
    const fresh = resolveGlideScopeSelection('day:1', 'day:3', oldSel, cache, empty);
    expect(fresh.changed).toBe(true);
    expect(fresh.state.selection).toBe(empty);
    const same = resolveGlideScopeSelection('day:1', 'day:1', oldSel, cache, empty);
    expect(same.changed).toBe(false);
    expect(same.state.selection).toBe(oldSel);
    const cleared = resolveGlideScopeSelection('day:1', '', oldSel, cache, empty);
    expect(cleared.changed).toBe(true);
    expect(cleared.state.selection).toBe(empty);
  });
});

describe('keyed selection cache restore (roadmap 416 R2)', () => {
  const empty = selection({});
  const cachedRow = (row: number, col: number): GridSelection => selection({ range: { x: col, y: row, width: 1, height: 1 } });

  it('remaps a reordered row by key instead of trusting the old index', () => {
    const cache: GlideCachedSelection = {
      selection: cachedRow(1, 1),
      rowKeys: ['r1', 'r2', 'r3'],
      colKeys: ['c1', 'c2'],
    };
    // r2 moved from index 1 to index 0: the selection follows r2, not row 1 (now r1).
    const restored = adoptGlideCachedSelection(cache, { rowKeys: ['r2', 'r1', 'r3'], colKeys: ['c1', 'c2'] }, empty);
    expect(restored.current?.cell).toEqual([1, 0]);
    expect(restored.current?.range).toEqual({ x: 1, y: 0, width: 1, height: 1 });
  });

  it('clears when the cached row was deleted (never retargets a neighbour)', () => {
    const cache: GlideCachedSelection = {
      selection: cachedRow(1, 1),
      rowKeys: ['r1', 'r2', 'r3'],
      colKeys: ['c1', 'c2'],
    };
    const restored = adoptGlideCachedSelection(cache, { rowKeys: ['r1', 'r3'], colKeys: ['c1', 'c2'] }, empty);
    expect(restored).toBe(empty);
  });

  it('clears when the cached column was hidden/removed', () => {
    const cache: GlideCachedSelection = {
      selection: cachedRow(0, 1),
      rowKeys: ['r1', 'r2'],
      colKeys: ['c1', 'c2'],
    };
    const restored = adoptGlideCachedSelection(cache, { rowKeys: ['r1', 'r2'], colKeys: ['c1'] }, empty);
    expect(restored).toBe(empty);
  });

  it('reconciles a cached collapsed-descendant row to its visible heading', () => {
    const cache: GlideCachedSelection = {
      selection: cachedRow(1, 0),
      rowKeys: ['cat:1', 'line:1'],
      colKeys: ['item'],
    };
    const restored = adoptGlideCachedSelection(
      cache,
      { rowKeys: ['cat:1'], colKeys: ['item'] },
      empty,
      key => (key === 'line:1' ? 'cat:1' : null),
    );
    expect(restored.current?.cell).toEqual([0, 0]);
  });

  it('handles a legacy cache without keys gracefully (in-bounds kept, out-of-bounds cleared)', () => {
    const inBounds = cachedRow(1, 1);
    expect(adoptGlideCachedSelection(inBounds, { rowKeys: ['r1', 'r2'], colKeys: ['c1', 'c2'] }, empty)).toBe(inBounds);
    expect(adoptGlideCachedSelection(cachedRow(3, 0), { rowKeys: ['r1', 'r2'], colKeys: ['c1', 'c2'] }, empty)).toBe(empty);
    expect(isGlideSelectionInBounds(cachedRow(0, 2), 2, 2)).toBe(false);
    expect(isGlideSelectionInBounds(cachedRow(0, 1), 2, 2)).toBe(true);
  });

  it('scope adoption uses the keyed cache for the NEW scope', () => {
    const cache = new Map<string, GlideCachedSelection>([
      ['v1', { selection: cachedRow(1, 1), rowKeys: ['r1', 'r2'], colKeys: ['c1', 'c2'] }],
      ['v2', { selection: cachedRow(0, 1), rowKeys: ['r2', 'r1'], colKeys: ['c1', 'c2'] }],
    ]);
    const out = resolveGlideCachedScopeSelection(
      'v1', 'v2', cachedRow(1, 1), cache, empty,
      { rowKeys: ['r2', 'r1'], colKeys: ['c1', 'c2'] },
    );
    expect(out.changed).toBe(true);
    expect(out.state.selectionKey).toBe('v2');
    // v2's cached cell was r2/c2 at index 0,0? Its own key snapshot maps by key.
    expect(out.state.selection.current?.cell).toEqual([1, 0]);
  });
});

describe('peerSelectionPublishDecision (roadmap 416 R2)', () => {
  it('publishes immediately on a scope change even when the layout keys also changed', () => {
    const prev = { scope: 'day:1', layoutSig: 'a|b' };
    const changed = peerSelectionPublishDecision(prev, 'day:2', 'c|d');
    expect(changed.publish).toBe(true);
    expect(changed.next).toEqual({ scope: 'day:2', layoutSig: 'c|d' });
  });

  it('defers one render for a same-scope layout change, then publishes', () => {
    const prev = { scope: 'day:1', layoutSig: 'a|b' };
    const deferred = peerSelectionPublishDecision(prev, 'day:1', 'a|b|c');
    expect(deferred.publish).toBe(false);
    const next = peerSelectionPublishDecision(deferred.next, 'day:1', 'a|b|c');
    expect(next.publish).toBe(true);
  });

  it('publishes on same-scope same-layout selection changes', () => {
    expect(peerSelectionPublishDecision({ scope: 'day:1', layoutSig: 'x' }, 'day:1', 'x').publish).toBe(true);
    expect(peerSelectionPublishDecision(null, 'day:1', 'x').publish).toBe(true);
  });

  it('resets the layout guard while disabled so off→on with a changed layout publishes (R3 #6)', () => {
    const initial = peerSelectionPublishDecision(null, 'day:1', 'a|b');
    expect(initial.publish).toBe(true);
    const disabled = peerSelectionPublishDecision(initial.next, undefined, 'a|b');
    expect(disabled).toEqual({ publish: false, next: null });
    // Re-enabled same scope, CHANGED layout keys: must publish immediately.
    const reenabled = peerSelectionPublishDecision(disabled.next, 'day:1', 'a|b|c');
    expect(reenabled.publish).toBe(true);
    expect(reenabled.next).toEqual({ scope: 'day:1', layoutSig: 'a|b|c' });
    // Empty scope string behaves the same as undefined/null.
    expect(peerSelectionPublishDecision(initial.next, '', 'x')).toEqual({ publish: false, next: null });
  });
});

describe('resolveFollowScrollTarget — hidden leader column keeps the row in view (R3 #2)', () => {
  it('resolves an exact visible row + column by key', () => {
    expect(resolveFollowScrollTarget(['r1', 'r2'], ['actions', 'name', 'phone'], 'r2|phone'))
      .toEqual({ rowIndex: 1, colIndex: 2 });
  });

  it('keeps the row scrolling and clamps to the first visible data column when the leader column is hidden', () => {
    // Leader is on `role`; follower hid `role` but still sees actions + name/phone.
    expect(resolveFollowScrollTarget(['r1', 'r2'], ['actions', 'name', 'phone'], 'r2|role'))
      .toEqual({ rowIndex: 1, colIndex: 1 });
    // Inline grid without synthetic lanes clamps to index 0.
    expect(resolveFollowScrollTarget(['r1'], ['name', 'phone'], 'r1|role'))
      .toEqual({ rowIndex: 0, colIndex: 0 });
  });

  it('never retargets a missing/filtered row', () => {
    expect(resolveFollowScrollTarget(['r1', 'r2'], ['name'], 'gone|name')).toBeNull();
    expect(resolveFollowScrollTarget([], ['name'], 'r1|name')).toBeNull();
    expect(resolveFollowScrollTarget(['r1'], [], 'r1|name')).toBeNull();
  });
});

/** Minimal CompactSelection stand-in (sorted iterable) for the node env. */
function compact(indices: number[]) {
  return {
    length: indices.length,
    *[Symbol.iterator]() {
      yield* [...indices].sort((a, b) => a - b);
    },
  };
}

function selection(parts: {
  range?: { x: number; y: number; width: number; height: number };
  rows?: number[];
  columns?: number[];
  cell?: [number, number];
}): GridSelection {
  const range = parts.range;
  const current = range
    ? {
        cell: parts.cell ?? [range.x, range.y],
        range,
        rangeStack: [],
      }
    : undefined;
  return { rows: compact(parts.rows ?? []), columns: compact(parts.columns ?? []), current } as unknown as GridSelection;
}

function compactArray(sel: { [Symbol.iterator](): Iterator<number> }): number[] {
  return [...sel].sort((a, b) => a - b);
}

const ALL_ROWS = [
  'cat:story', 'acc:writers', 'line:story-editor', 'line:producer',
  'acc:producers', 'line:producers',
];
const ALL_COLS = [
  'disclosure', 'item', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups', 'total',
];

function ref(rowKey: string, colKey: string, rowIndex: number, colIndex: number) {
  return { rowKey, colKey, rowIndex, colIndex };
}

function wire(
  anchor: ReturnType<typeof ref>,
  extent: ReturnType<typeof ref> = anchor,
  scope = 'budget:detail:v1',
) {
  return { scope, anchor, extent };
}

describe('effectiveGridRange', () => {
  it('returns the active range as-is', () => {
    expect(effectiveGridRange(selection({ range: { x: 2, y: 1, width: 3, height: 2 } }), 10, 8))
      .toEqual({ x: 2, y: 1, width: 3, height: 2 });
  });

  it('turns a row selection into a full-width bounding rectangle', () => {
    expect(effectiveGridRange(selection({ rows: [2, 3, 5] }), 10, 8))
      .toEqual({ x: 0, y: 2, width: 8, height: 4 });
  });

  it('turns a column selection into a full-height bounding rectangle', () => {
    expect(effectiveGridRange(selection({ columns: [1, 2] }), 10, 8))
      .toEqual({ x: 1, y: 0, width: 2, height: 10 });
  });

  it('is null for an empty selection, a zero-size range, or a missing selection', () => {
    expect(effectiveGridRange(selection({}), 10, 8)).toBeNull();
    expect(effectiveGridRange(selection({ range: { x: 0, y: 0, width: 0, height: 0 } }), 10, 8)).toBeNull();
    expect(effectiveGridRange(null, 10, 8)).toBeNull();
    expect(effectiveGridRange(undefined, 10, 8)).toBeNull();
  });

  it('ignores selected rows/columns outside the data (spare rows)', () => {
    expect(effectiveGridRange(selection({ rows: [3, 4] }), 4, 6)).toEqual({ x: 0, y: 3, width: 6, height: 1 });
  });
});

describe('indexOfKey / resolveKeyIndex (roadmap 401 — no neighbour fallback)', () => {
  it('resolves a present key strictly, ignoring the sender index', () => {
    expect(indexOfKey(['a', 'b', 'c'], 'b', 99)).toBe(1);
    expect(resolveKeyIndex(['a', 'b', 'c'], 'b')).toBe(1);
  });

  it('NEVER falls back to a nearby index when a known key is missing', () => {
    expect(indexOfKey(['a', 'b', 'c'], 'zz', 1)).toBeNull();
    expect(indexOfKey(['a', 'b', 'c'], 'zz', -5)).toBeNull();
    expect(indexOfKey(['a', 'b', 'c'], 'zz', 99)).toBeNull();
    expect(indexOfKey(['a', 'b', 'c'], 'zz', 1.9)).toBeNull();
    expect(resolveKeyIndex(['a', 'b', 'c'], 'zz')).toBeNull();
  });

  it('allows the positional fallback ONLY for genuinely unkeyed data on both sides', () => {
    // Legacy wire record with empty keys + a positional local grid.
    expect(indexOfKey(['0', '1', '2'], '', 1)).toBe(1);
    expect(indexOfKey(['0', '1', '2'], '', -5)).toBe(0);
    expect(indexOfKey(['0', '1', '2'], '', 99)).toBe(2);
    expect(indexOfKey(['0', '1', '2'], '', 1.9)).toBe(1);
    // A keyed local grid never guesses a neighbour for an unkeyed/old frame.
    expect(indexOfKey(['a', 'b', 'c'], '', 1)).toBeNull();
    // A non-empty key that is missing on a positional grid is still missing.
    expect(indexOfKey(['0', '1', '2'], 'zz', 1)).toBeNull();
  });

  it('is null without any keys to resolve into', () => {
    expect(indexOfKey([], 'a', 0)).toBeNull();
    expect(indexOfKey([], '', 0)).toBeNull();
    expect(resolveKeyIndex([], 'a')).toBeNull();
  });
});

describe('selectionRangeToWire', () => {
  const rows = ['r0', 'r1', 'r2'];
  const cols = ['c0', 'c1', 'c2', 'c3'];

  it('encodes both corners with keys + indices', () => {
    expect(selectionRangeToWire('g', { x: 1, y: 0, width: 2, height: 3 }, rows, cols)).toEqual({
      scope: 'g',
      anchor: { rowKey: 'r0', colKey: 'c1', rowIndex: 0, colIndex: 1 },
      extent: { rowKey: 'r2', colKey: 'c2', rowIndex: 2, colIndex: 2 },
    });
  });

  it('clamps to real cells — the spare rows are never broadcast', () => {
    expect(selectionRangeToWire('g', { x: 0, y: 1, width: 9, height: 9 }, rows, cols)).toEqual({
      scope: 'g',
      anchor: { rowKey: 'r1', colKey: 'c0', rowIndex: 1, colIndex: 0 },
      extent: { rowKey: 'r2', colKey: 'c3', rowIndex: 2, colIndex: 3 },
    });
  });

  it('carries the cell-editor flag only when set', () => {
    expect(selectionRangeToWire('g', { x: 0, y: 0, width: 1, height: 1 }, rows, cols)).not.toHaveProperty('editing');
    expect(selectionRangeToWire('g', { x: 0, y: 0, width: 1, height: 1 }, rows, cols, true)).toMatchObject({ editing: true });
  });

  it('is null when the range starts past the data or there is no data', () => {
    expect(selectionRangeToWire('g', { x: 0, y: 3, width: 1, height: 1 }, rows, cols)).toBeNull();
    expect(selectionRangeToWire('g', { x: 0, y: 0, width: 0, height: 1 }, rows, cols)).toBeNull();
    expect(selectionRangeToWire('g', { x: 0, y: 0, width: 1, height: 1 }, [], cols)).toBeNull();
  });
});

describe('resolveSelectionRange (roadmap 401 exact layout matrix)', () => {
  it('resolves by key, not by the sender index (same data, same layout)', () => {
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'rate', 2, 4)),
      ALL_ROWS,
      ALL_COLS,
    )).toEqual({ x: 4, y: 2, width: 1, height: 1 });
  });

  it('same data with different ROW order resolves the same line and field', () => {
    const rowOrder = ['line:producers', 'acc:producers', 'line:producer', 'line:story-editor', 'acc:writers', 'cat:story'];
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'rate', 2, 4)),
      rowOrder,
      ALL_COLS,
    )).toEqual({ x: 4, y: 3, width: 1, height: 1 });
  });

  it('same data with different COLUMN order resolves the Rate key, not index 4', () => {
    const colOrder = ['disclosure', 'item', 'total', 'rate', 'qty', 'unit', 'x', 'cur', 'fringes', 'groups'];
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'rate', 2, 4)),
      ALL_ROWS,
      colOrder,
    )).toEqual({ x: 3, y: 2, width: 1, height: 1 });
  });

  it('hiding the selected row (filtered/deleted) gives no target and no neighbour', () => {
    const rowsWithoutStoryLine = ['cat:story', 'acc:writers', 'line:producer', 'acc:producers', 'line:producers'];
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'rate', 2, 4)),
      rowsWithoutStoryLine,
      ALL_COLS,
    )).toBeNull();
  });

  it('hiding Rate gives NO ring and never lands on Total; reports quiet hidden-column activity', () => {
    const colsWithoutRate = ALL_COLS.filter(k => k !== 'rate');
    const layout: GlideSelectionLayout = {
      rowKeys: ALL_ROWS,
      colKeys: colsWithoutRate,
      knownColKeys: ALL_COLS,
    };
    const resolved = resolveGlideSelection(wire(ref('line:story-editor', 'rate', 2, 4)), layout);
    expect(resolved.range).toBeNull();
    expect(resolved.activity).toEqual({ kind: 'hidden-column', colKeys: ['rate'] });
    // Without hidden-column awareness it still never falls back onto Total.
    expect(resolveSelectionRange(wire(ref('line:story-editor', 'rate', 2, 4)), ALL_ROWS, colsWithoutRate)).toBeNull();
  });

  it('a collapsed account shows activity on its heading, never a ring on Producers', () => {
    // The receiver collapsed "Writers" (`acc:writers`) so `line:story-editor`
    // is not in the visible row list; Producers/its line remain visible.
    const visibleRows = ['cat:story', 'acc:writers', 'acc:producers', 'line:producers'];
    const layout: GlideSelectionLayout = {
      rowKeys: visibleRows,
      colKeys: ALL_COLS,
      collapsedRowAnchor: key => (key === 'line:story-editor' ? 'acc:writers' : null),
    };
    const resolved = resolveGlideSelection(wire(ref('line:story-editor', 'rate', 2, 4)), layout);
    expect(resolved.range).toBeNull();
    expect(resolved.activity).toEqual({ kind: 'collapsed-row', row: 1, rowKey: 'acc:writers' });
    expect(resolved.activity).not.toMatchObject({ row: 3 }); // Producers line row
  });

  it('a collapsed category maps a hidden account/line to the category heading', () => {
    const visibleRows = ['cat:story', 'acc:producers', 'line:producers'];
    const layout: GlideSelectionLayout = {
      rowKeys: visibleRows,
      colKeys: ALL_COLS,
      collapsedRowAnchor: key => (key === 'line:story-editor' || key === 'acc:writers' ? 'cat:story' : null),
    };
    const resolved = resolveGlideSelection(wire(ref('line:story-editor', 'rate', 2, 4)), layout);
    expect(resolved.range).toBeNull();
    expect(resolved.activity).toEqual({ kind: 'collapsed-row', row: 0, rowKey: 'cat:story' });
  });

  it('a filtered-out row has no collapse anchor → no target at all', () => {
    const layout: GlideSelectionLayout = {
      rowKeys: ['cat:story', 'acc:producers', 'line:producers'],
      colKeys: ALL_COLS,
      collapsedRowAnchor: () => null,
    };
    expect(resolveGlideSelection(wire(ref('line:story-editor', 'rate', 2, 4)), layout))
      .toEqual({ range: null, activity: null, fullColumn: false });
  });

  it('different budget version / category / preset keys (unknown row or column) give no target', () => {
    // Another version has a different line id; another preset lacks the column.
    expect(resolveSelectionRange(
      wire(ref('line:other-version', 'rate', 2, 4), undefined, 'budget:detail:v2'),
      ALL_ROWS,
      ALL_COLS,
    )).toBeNull();
    const layout: GlideSelectionLayout = {
      rowKeys: ALL_ROWS,
      colKeys: ALL_COLS.filter(k => k !== 'extras'),
      knownColKeys: ALL_COLS,
      collapsedRowAnchor: () => null,
    };
    expect(resolveGlideSelection(wire(ref('line:story-editor', 'extras', 2, 4)), layout))
      .toEqual({ range: null, activity: null, fullColumn: false });
  });

  it('normalizes an inverted (bottom-right → top-left) range drag', () => {
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'total', 2, 9), ref('cat:story', 'disclosure', 0, 0)),
      ALL_ROWS.slice(0, 3),
      ALL_COLS,
    )).toEqual({ x: 0, y: 0, width: 10, height: 3 });
  });

  it('a range corner hidden by a collapsed ancestor is suppressed (never clamped)', () => {
    const visibleRows = ['cat:story', 'acc:writers', 'acc:producers', 'line:producers'];
    const layout: GlideSelectionLayout = {
      rowKeys: visibleRows,
      colKeys: ALL_COLS,
      collapsedRowAnchor: key => (key === 'line:producer' ? 'acc:producers' : null),
    };
    const resolved = resolveGlideSelection(
      wire(ref('line:story-editor', 'rate', 2, 4), ref('line:producer', 'total', 3, 9)),
      layout,
    );
    expect(resolved.range).toBeNull();
    expect(resolved.activity).toEqual({ kind: 'collapsed-row', row: 2, rowKey: 'acc:producers' });
  });

  it('a range whose corner is missing entirely is suppressed (no partial rectangle)', () => {
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'rate', 2, 4), ref('line:deleted', 'total', 3, 9)),
      ALL_ROWS,
      ALL_COLS,
    )).toBeNull();
  });

  it('range with hidden middle columns resolves to the exact visible intersection', () => {
    // Sender selected item..total (9 columns); receiver hides qty/unit/x/cur/
    // fringes/groups so the visible corners are item + total → 4 visible cols.
    const visibleCols = ['disclosure', 'item', 'rate', 'total'];
    expect(resolveSelectionRange(
      wire(ref('line:story-editor', 'item', 2, 1), ref('line:story-editor', 'total', 2, 9)),
      ALL_ROWS,
      visibleCols,
    )).toEqual({ x: 1, y: 2, width: 3, height: 1 });
  });

  it('range reordered so an UNSELECTED column sits between the corners is suppressed', () => {
    // Sender had [item, rate, total] and selected item..rate (2 cols).
    // Receiver order [item, total, rate]: bounding box would include total,
    // which the peer never selected → suppress instead of over-highlighting.
    const sender = wire(ref('line:story-editor', 'item', 2, 1), ref('line:story-editor', 'rate', 2, 2));
    const reordered = ['item', 'total', 'rate'];
    expect(resolveSelectionRange(sender, ['line:story-editor'], reordered)).toBeNull();
    // Same corners with no extra in between resolve exactly.
    expect(resolveSelectionRange(sender, ['line:story-editor'], ['item', 'rate', 'total']))
      .toEqual({ x: 0, y: 0, width: 2, height: 1 });
  });

  it('flags full-column activity for a quiet header mark', () => {
    const rows = ['r1', 'r2', 'r3'];
    const resolved = resolveGlideSelection(wire(ref('r1', 'rate', 0, 2), ref('r3', 'rate', 2, 2)), {
      rowKeys: rows,
      colKeys: ALL_COLS,
    });
    expect(resolved.range).toEqual({ x: 4, y: 0, width: 1, height: 3 });
    expect(resolved.fullColumn).toBe(true);
  });

  it('legacy unkeyed wire falls back ONLY when both sides are genuinely unkeyed', () => {
    const legacy = wire(ref('', '', 1, 2), ref('', '', 2, 2));
    // Positional local grid (no stable keys): positional fallback is safe.
    expect(resolveSelectionRange(legacy, ['0', '1', '2'], ['0', '1', '2', '3']))
      .toEqual({ x: 2, y: 1, width: 1, height: 2 });
    // Keyed local grid: old unkeyed frame produces NO target (never a false cell).
    expect(resolveSelectionRange(legacy, ['r0', 'r1', 'r2'], ['c0', 'c1', 'c2', 'c3'])).toBeNull();
    // Empty local grid / missing data stays null.
    expect(resolveSelectionRange(legacy, [], ['c0'])).toBeNull();
  });
});

describe('reconcileGlideSelection (local selection after layout changes)', () => {
  const prev = { rowKeys: ALL_ROWS, colKeys: ALL_COLS };

  const summary = (sel: GridSelection | null) => {
    if (!sel) return null;
    const cur = sel.current;
    return {
      cell: cur?.cell,
      range: cur?.range,
      rows: compactArray(sel.rows),
      columns: compactArray(sel.columns),
    };
  };

  it('keeps the same selection when nothing changed (changed: false)', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 1, height: 1 } });
    const result = reconcileGlideSelection(sel, prev, { rowKeys: ALL_ROWS, colKeys: ALL_COLS });
    expect(result.changed).toBe(false);
    expect(result.selection).toBe(sel);
  });

  it('follows the selected key through row AND column reorder', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 1, height: 1 } }); // story editor / rate
    const nextRows = ['line:producers', 'line:story-editor', 'cat:story'];
    const nextCols = ['total', 'rate', 'item', 'disclosure'];
    const result = reconcileGlideSelection(sel, prev, { rowKeys: nextRows, colKeys: nextCols });
    expect(result.changed).toBe(true);
    expect(summary(result.selection)).toMatchObject({
      cell: [1, 1],
      range: { x: 1, y: 1, width: 1, height: 1 },
    });
  });

  it('CLEARS the selection when the selected column is hidden (never retargets to Total)', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 1, height: 1 } }); // rate
    const nextCols = ALL_COLS.filter(k => k !== 'rate');
    const result = reconcileGlideSelection(sel, prev, { rowKeys: ALL_ROWS, colKeys: nextCols });
    expect(result).toEqual({ changed: true, selection: null });
  });

  it('CLEARS the selection when the selected row is filtered out or deleted', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 1, height: 1 } }); // story editor
    const nextRows = ALL_ROWS.filter(k => k !== 'line:story-editor');
    const result = reconcileGlideSelection(sel, prev, {
      rowKeys: nextRows,
      colKeys: ALL_COLS,
      collapsedRowAnchor: () => null,
    });
    expect(result).toEqual({ changed: true, selection: null });
  });

  it('moves focus to the collapsed heading (single cell) instead of a sibling row', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 1, height: 1 } }); // story editor / rate
    const nextRows = ['cat:story', 'acc:writers', 'acc:producers', 'line:producers'];
    const result = reconcileGlideSelection(sel, prev, {
      rowKeys: nextRows,
      colKeys: ALL_COLS,
      collapsedRowAnchor: key => (key === 'line:story-editor' ? 'acc:writers' : null),
    });
    expect(summary(result.selection)).toMatchObject({
      cell: [4, 1],
      range: { x: 4, y: 1, width: 1, height: 1 },
      rows: [],
    });
  });

  it('clears a multi-cell range when any selected column is hidden', () => {
    const sel = selection({ range: { x: 4, y: 2, width: 3, height: 1 } }); // rate..cur
    const result = reconcileGlideSelection(sel, prev, {
      rowKeys: ALL_ROWS,
      colKeys: ALL_COLS.filter(k => k !== 'rate'),
    });
    expect(result).toEqual({ changed: true, selection: null });
  });

  it('clears a range reorder that would include an unselected column between corners', () => {
    const localPrevCols = ['item', 'rate', 'total'];
    const sel = selection({ range: { x: 0, y: 0, width: 2, height: 1 } }); // item..rate
    const result = reconcileGlideSelection(sel, { rowKeys: ['r1'], colKeys: localPrevCols }, {
      rowKeys: ['r1'],
      colKeys: ['item', 'total', 'rate'],
    });
    expect(result).toEqual({ changed: true, selection: null });
  });

  it('re-maps a range when rows/columns merely reorder without adding cells between', () => {
    const localPrevCols = ['item', 'rate', 'total'];
    const sel = selection({ range: { x: 0, y: 0, width: 2, height: 1 } }); // item..rate
    const result = reconcileGlideSelection(sel, { rowKeys: ['r1'], colKeys: localPrevCols }, {
      rowKeys: ['r1'],
      colKeys: ['disclosure', 'rate', 'item'],
    });
    expect(summary(result.selection)).toMatchObject({
      range: { x: 1, y: 0, width: 2, height: 1 },
      cell: [2, 0],
    });
  });

  it('reconciles row/column selections by key and clears hidden targets', () => {
    const rowSel = selection({ rows: [2] });
    const moved = reconcileGlideSelection(rowSel, prev, {
      rowKeys: ['line:story-editor', 'cat:story', 'acc:writers'],
      colKeys: ALL_COLS,
    });
    expect(compactArray(moved.selection!.rows)).toEqual([0]);
    const cleared = reconcileGlideSelection(selection({ columns: [4] }), prev, {
      rowKeys: ALL_ROWS,
      colKeys: ALL_COLS.filter(k => k !== 'rate'),
    });
    expect(cleared).toEqual({ changed: true, selection: null });
  });
});

describe('collapsedRowAnchorLookup (Budget/Cost adapter data, roadmap 401)', () => {
  const base = { hasChildren: '', searchText: '', item: '' };
  const rows = [
    { ...base, key: 'cat:c1', kind: 'category', id: 'c1', catId: 'c1', accId: '' },
    { ...base, key: 'acc:a1', kind: 'account', id: 'a1', catId: 'c1', accId: 'a1' },
    { ...base, key: 'line:l1', kind: 'line', id: 'l1', catId: 'c1', accId: 'a1' },
    { ...base, key: 'acc:a2', kind: 'account', id: 'a2', catId: 'c1', accId: 'a2' },
    { ...base, key: 'unalloc:a2', kind: 'unallocated', id: '', catId: 'c1', accId: 'a2' },
  ] as any[];

  it('maps a hidden child to its collapsed account heading; filtered/missing rows get no anchor', () => {
    const lookup = collapsedRowAnchorLookup(rows, new Set(), new Set(['a1']));
    expect(lookup('line:l1')).toBe('acc:a1');
    expect(lookup('unalloc:a2')).toBeNull(); // a2 is not collapsed
    expect(lookup('acc:a1')).toBeNull();
    expect(lookup('line:filtered-out')).toBeNull();
  });

  it('version-scopes the Budget/Cost presence surfaces (duplicate versions share line ids)', () => {
    expect(budgetGridPresenceScope('detail', 'v2')).toBe('budget:detail:v2');
    expect(budgetGridPresenceScope('cost', 'v2')).toBe('budget:cost:v2');
    expect(budgetGridPresenceScope('detail', 'v1')).not.toBe(budgetGridPresenceScope('detail', 'v2'));
    expect(budgetGridPresenceScope('detail', 'v1')).not.toBe(budgetGridPresenceScope('cost', 'v1'));
  });

  it('a collapsed category wins over a nested collapsed account and maps accounts too', () => {
    const lookup = collapsedRowAnchorLookup(rows, new Set(['c1']), new Set(['a1']));
    expect(lookup('line:l1')).toBe('cat:c1');
    expect(lookup('acc:a1')).toBe('cat:c1');
    expect(lookup('cat:c1')).toBeNull();
  });
});

describe('withAlpha', () => {
  it('converts 6- and 3-digit hex to rgba', () => {
    expect(withAlpha('#4f46e5', 0.16)).toBe('rgba(79, 70, 229, 0.16)');
    expect(withAlpha('#fff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(withAlpha('  #000000 ', 1)).toBe('rgba(0, 0, 0, 1)');
  });

  it('clamps the alpha and passes non-hex colours through', () => {
    expect(withAlpha('#0f766e', 9)).toBe('rgba(15, 118, 110, 1)');
    expect(withAlpha('#0f766e', -1)).toBe('rgba(15, 118, 110, 0)');
    expect(withAlpha('rgba(1,2,3,0.4)', 0.5)).toBe('rgba(1,2,3,0.4)');
    expect(withAlpha('#12345', 0.5)).toBe('#12345');
  });
});
