import { describe, it, expect } from 'vitest';
import type { GridSelection } from '@glideapps/glide-data-grid';
import {
  ALL_COLUMNS_PRESET_ID,
  applyGlideColumnPreset,
  emptyGlideColumnStore,
  glideColumnStoreKey,
  glidePresetWidths,
  resolveGlideColumns,
  saveGlideColumnPreset,
  serializeGlideColumnStore,
  type GlideColumnSpec,
  type GlideColumnStore,
} from '@gabriel/ui-kit';
import {
  captureGlideViewLayout,
  nextGlideColumnWidths,
  readGlideColumnViewStore,
  writeGlideColumnViewStore,
  type GlideViewStorage,
} from '../glideColumnView';
import { reconcileGlideSelection, resolveGlideSelection } from '../glideSelection';
import { expandRangeFill, planGridPaste } from '../glidePaste';

/**
 * Roadmap 402 — Lemon's local column-view adapter: scoped localStorage
 * round-trips, width-pref migration/preservation, hidden-column paste/edit
 * guards and 401 selection/known-column integration.
 */

function memoryStorage(): GlideViewStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => { data.set(key, value); },
  };
}

const SPECS: GlideColumnSpec[] = [
  { key: 'scene', label: 'Scene #', group: 'Scene', identity: true },
  { key: 'pages', label: 'Pages', group: 'Scene' },
  { key: 'description', label: 'Description', group: 'Scene', identity: true },
  { key: 'cast', label: 'Cast', group: 'Elements' },
];

function compact(indices: number[]) {
  return {
    length: indices.length,
    *[Symbol.iterator]() {
      yield* [...indices].sort((a, b) => a - b);
    },
  };
}
function selection(parts: { range?: { x: number; y: number; width: number; height: number }; cell?: [number, number] }): GridSelection {
  const range = parts.range;
  return {
    rows: compact([]),
    columns: compact([]),
    current: range ? { cell: parts.cell ?? [range.x, range.y], range, rangeStack: [] } : undefined,
  } as unknown as GridSelection;
}
function wire(anchor: { rowKey: string; colKey: string; rowIndex: number; colIndex: number }, scope = 'breakdown-glide') {
  return { scope, anchor, extent: anchor };
}

describe('local column view store — scope and round-trip', () => {
  it('round-trips a store per user/project/grid/category without cross-talk', () => {
    const storage = memoryStorage();
    const keyA = glideColumnStoreKey({ userId: 'u1', projectId: 'p1', gridKey: 'day:1:times:cast' });
    const keyB = glideColumnStoreKey({ userId: 'u1', projectId: 'p1', gridKey: 'day:1:times:props' });
    const keyC = glideColumnStoreKey({ userId: 'u2', projectId: 'p1', gridKey: 'day:1:times:cast' });
    const keyD = glideColumnStoreKey({ userId: 'u1', projectId: 'p2', gridKey: 'day:1:times:cast' });
    expect(new Set([keyA, keyB, keyC, keyD]).size).toBe(4);

    const resolved = resolveGlideColumns(SPECS, { mode: 'custom', order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: ['scene'] });
    const saved = saveGlideColumnPreset(emptyGlideColumnStore(), 'Key', captureGlideViewLayout(resolved, { scene: 72 }), 'p1');
    const store: GlideColumnStore = {
      ...saved.store,
      layout: { mode: 'custom', order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: ['scene'] },
      activePresetId: 'p1',
    };
    writeGlideColumnViewStore(keyA, store, storage);
    expect(readGlideColumnViewStore(keyA, storage)).toEqual(store);
    // Other scopes stay empty — switching project/user/category never sees this layout.
    expect(readGlideColumnViewStore(keyB, storage)).toEqual(emptyGlideColumnStore());
    expect(readGlideColumnViewStore(keyC, storage)).toEqual(emptyGlideColumnStore());
    expect(readGlideColumnViewStore(keyD, storage)).toEqual(emptyGlideColumnStore());
    expect([...storage.data.keys()]).toEqual([keyA]);
  });

  it('tolerates missing, malformed and foreign JSON', () => {
    const storage = memoryStorage();
    expect(readGlideColumnViewStore('missing', storage)).toEqual(emptyGlideColumnStore());
    storage.setItem('bad', '{not json');
    expect(readGlideColumnViewStore('bad', storage)).toEqual(emptyGlideColumnStore());
    storage.setItem('weird', JSON.stringify({ version: 1, presets: [{ id: 'all', name: 'x' }] }));
    expect(readGlideColumnViewStore('weird', storage)).toEqual(emptyGlideColumnStore());
    expect(readGlideColumnViewStore('', storage)).toEqual(emptyGlideColumnStore());
    expect(readGlideColumnViewStore('x', null)).toEqual(emptyGlideColumnStore());
  });

  it('never touches the legacy width storage keys and captures widths on presets', () => {
    const storage = memoryStorage();
    const legacyWidthKey = 'lemon_schedule_glide_cols_budget_p1';
    const legacyWidths = JSON.stringify({ item: 340, rate: 96, hiddenColumn: 180 });
    storage.setItem(legacyWidthKey, legacyWidths);
    const viewKey = glideColumnStoreKey({ userId: 'local', projectId: 'p1', gridKey: 'budget:detail:v1' });
    const resolved = resolveGlideColumns(SPECS, { mode: 'custom', order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: [] });
    const saved = saveGlideColumnPreset(emptyGlideColumnStore(), 'Wide', captureGlideViewLayout(resolved, { item: 340, rate: 96 }), 'wide');
    writeGlideColumnViewStore(viewKey, saved.store, storage);
    // The legacy width preference is untouched; applying the preset exposes its
    // width snapshot for the host's existing setAllColumnWidths callback.
    expect(storage.getItem(legacyWidthKey)).toBe(legacyWidths);
    const reloaded = readGlideColumnViewStore(viewKey, storage);
    expect(glidePresetWidths(reloaded.presets[0])).toEqual({ item: 340, rate: 96 });
    const applied = applyGlideColumnPreset(reloaded, 'wide', SPECS);
    expect(applied.layout?.widths).toBeUndefined();
    expect(glidePresetWidths(applied.presets[0])).toEqual({ item: 340, rate: 96 });
    // Built-in All leaves widths to the host (no snapshot).
    expect(glidePresetWidths({ ...reloaded.presets[0], builtin: true })).toBeUndefined();
    expect(applyGlideColumnPreset(reloaded, ALL_COLUMNS_PRESET_ID, SPECS).layout?.mode).toBe('all');
  });

  it('keeps hidden-column widths when an inline grid resize freezes visible widths', () => {
    const existing = { item: 340, hiddenColumn: 180 };
    const next = nextGlideColumnWidths(existing, { item: 320, qty: 60, info: 30, actions: 56 }, 'qty', 72, 1.25);
    expect(next).toEqual({ item: 256, hiddenColumn: 180, qty: 58 });
    expect(existing).toEqual({ item: 340, hiddenColumn: 180 });
    // Scaled widths round back to the unscaled stored px.
    expect(nextGlideColumnWidths(undefined, { name: 250 }, 'name', 290, 1.25)).toEqual({ name: 232 });
  });
});

describe('hidden columns never receive writes or clipboard targets', () => {
  const specs = SPECS;
  const hiddenLayout = { mode: 'custom' as const, order: specs.map(s => s.key), visible: ['scene', 'description'], frozen: [] };
  const resolved = resolveGlideColumns(specs, hiddenLayout);
  const visibleCols = resolved.visibleKeys.map(key => ({ key }));

  it('paste and fill only plan edits for visible columns (hidden keys skipped)', () => {
    const plan = planGridPaste([0, 0], [['A', 'B', 'C']], 2, visibleCols, null, raw => raw);
    expect(plan.editRows).toEqual([
      { row: 0, colKey: 'scene', val: 'A' },
      { row: 0, colKey: 'description', val: 'B' },
    ]);
    expect(plan.editRows.some(e => e.colKey === 'pages' || e.colKey === 'cast')).toBe(false);
    const fill = expandRangeFill({ x: 0, y: 0, width: 2, height: 2 }, visibleCols, 'X');
    expect(fill.map(e => e.colKey)).toEqual(['scene', 'description', 'scene', 'description']);
  });

  it('reconcile clears a hidden cursor column and never retargets a neighbour', () => {
    const before = resolved.visibleKeys;
    const nextHidden = resolveGlideColumns(specs, { ...hiddenLayout, visible: ['scene'] });
    // Cursor was on Description (index 1); hiding it clears the selection.
    const sel = selection({ range: { x: 1, y: 0, width: 1, height: 1 }, cell: [1, 0] });
    const cleared = reconcileGlideSelection(sel, { rowKeys: ['r1'], colKeys: before }, { rowKeys: ['r1'], colKeys: nextHidden.visibleKeys });
    expect(cleared.changed).toBe(true);
    expect(cleared.selection).toBeNull();
  });

  it('revealing a hidden column keeps the selected record and column key (moves index)', () => {
    const before = ['scene', 'description'];
    const after = resolveGlideColumns(specs, { mode: 'all', order: [], visible: null, frozen: [] }).visibleKeys; // scene,pages,description,cast
    const sel = selection({ range: { x: 1, y: 1, width: 1, height: 1 }, cell: [1, 1] });
    const moved = reconcileGlideSelection(sel, { rowKeys: ['r1', 'r2'], colKeys: before }, { rowKeys: ['r1', 'r2'], colKeys: after });
    expect(moved.changed).toBe(true);
    expect(moved.selection?.current?.cell).toEqual([2, 1]); // same record row 1, same Description key
    expect(moved.selection?.current?.range).toEqual({ x: 2, y: 1, width: 1, height: 1 });
  });
});

describe('401 peer-selection integration with hidden personal columns', () => {
  it('a peer on a hidden known column gets quiet header activity, never a range', () => {
    const visible = ['scene', 'description'];
    const known = SPECS.map(s => s.key);
    const peer = wire({ rowKey: 's1', colKey: 'pages', rowIndex: 0, colIndex: 1 });
    const resolved = resolveGlideSelection(peer, { rowKeys: ['s1', 's2'], colKeys: visible, knownColKeys: known });
    expect(resolved.range).toBeNull();
    expect(resolved.activity).toEqual({ kind: 'hidden-column', colKeys: ['pages'] });
  });

  it('an unknown column key (removed/renamed) resolves to nothing', () => {
    const peer = wire({ rowKey: 's1', colKey: 'removedCol', rowIndex: 0, colIndex: 1 });
    const resolved = resolveGlideSelection(peer, { rowKeys: ['s1'], colKeys: ['scene', 'description'], knownColKeys: SPECS.map(s => s.key) });
    expect(resolved).toEqual({ range: null, activity: null, fullColumn: false });
  });

  it('a peer on a visible column resolves exactly even when other columns are hidden', () => {
    const peer = wire({ rowKey: 's2', colKey: 'description', rowIndex: 1, colIndex: 2 });
    const resolved = resolveGlideSelection(peer, { rowKeys: ['s1', 's2'], colKeys: ['scene', 'description'], knownColKeys: SPECS.map(s => s.key) });
    expect(resolved.range).toEqual({ x: 1, y: 1, width: 1, height: 1 });
    expect(resolved.activity).toBeNull();
  });
});

describe('preset/layout storage serialization stays per-user', () => {
  it('serializes canonical JSON with the built-in All never stored as personal', () => {
    const saved = saveGlideColumnPreset(emptyGlideColumnStore(), 'Mine', { mode: 'custom', order: ['scene'], visible: ['scene'], frozen: [] }, 'p1');
    const raw = serializeGlideColumnStore(saved.store);
    expect(JSON.parse(raw).presets.map((p: { id: string }) => p.id)).toEqual(['p1']);
    expect(raw).not.toContain('"builtin"');
  });
});
