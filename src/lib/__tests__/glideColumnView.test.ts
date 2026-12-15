import { describe, it, expect } from 'vitest';
import type { GridSelection } from '@glideapps/glide-data-grid';
import {
  activeGlideColumnPresetId,
  ALL_COLUMNS_PRESET_ID,
  applyGlideColumnPreset,
  emptyGlideColumnStore,
  glideColumnStoreKey,
  glidePresetWidths,
  resolveGlideColumns,
  saveGlideColumnPreset,
  serializeGlideColumnStore,
  snapshotGlideColumnLayout,
  type GlideColumnSpec,
  type GlideColumnPreset,
  type GlideColumnStore,
} from '@gabriel/ui-kit';
import {
  captureGlideViewLayout,
  glideColumnListSignature,
  glideViewPresetList,
  hostBuiltinPresetNames,
  migratePresetNameConflicts,
  nextGlideColumnWidths,
  orderGlideCopyColumns,
  readGlideColumnViewStore,
  resolveConfigurableGlideViewKey,
  resolveGlideInlineViewKey,
  resolveGlideMenuActivePresetId,
  resolveGlideSelectionCacheKey,
  resolveGlideActivePresetId,
  resolvePersonalPresetName,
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

describe('column content signature — inline array identity does not churn the view (R3 #3)', () => {
  it('treats equal content in fresh arrays as identical and reflects any field change', () => {
    const a = [{ key: 'name', label: 'Name', width: 120, group: 'A' }];
    const b = [{ key: 'name', label: 'Name', width: 120, group: 'A' }];
    const c = [{ key: 'name', label: 'Name', width: 140, group: 'A' }];
    expect(glideColumnListSignature(a)).toBe(glideColumnListSignature(b));
    expect(glideColumnListSignature(a)).not.toBe(glideColumnListSignature(c));
    expect(glideColumnListSignature(SPECS)).toBe(glideColumnListSignature(SPECS.map(s => ({ ...s }))));
  });
});

describe('selection cache key + viewKey=false behavior (R3 #5)', () => {
  it('scopes per viewKey so modal crew-roster department grids never share a cache', () => {
    expect(resolveGlideSelectionCacheKey({ viewKey: 'crew-roster:Camera', dataAttr: 'data-crew-roster-glide' }))
      .not.toBe(resolveGlideSelectionCacheKey({ viewKey: 'crew-roster:Grip', dataAttr: 'data-crew-roster-glide' }));
    expect(resolveGlideSelectionCacheKey({ viewKey: undefined, presenceScope: 'day:1:crew:Camera', dataAttr: 'x' }))
      .toBe('day:1:crew:Camera');
    expect(resolveGlideSelectionCacheKey({ viewKey: undefined, dataAttr: 'data-day-times-glide' }))
      .toBe('data-day-times-glide');
  });

  it('viewKey=false disables the view key but keeps presence/data attr fallback and explicit selectionKey', () => {
    expect(resolveGlideInlineViewKey(false, 'presence', 'data-x')).toBe('');
    expect(resolveGlideInlineViewKey(null, 'presence', 'data-x')).toBe('');
    expect(resolveGlideInlineViewKey(undefined, 'presence', 'data-x')).toBe('presence');
    expect(resolveGlideInlineViewKey('custom', 'presence', 'data-x')).toBe('custom');
    expect(resolveGlideSelectionCacheKey({ viewKey: false, presenceScope: 'presence', dataAttr: 'data-x' }))
      .toBe('presence');
    expect(resolveGlideSelectionCacheKey({ viewKey: false, dataAttr: 'data-x' })).toBe('data-x');
    expect(resolveGlideSelectionCacheKey({ viewKey: false, selectionKey: 'crew-roster:Camera', dataAttr: 'data-x' }))
      .toBe('crew-roster:Camera');
    expect(resolveGlideSelectionCacheKey({ viewKey: false })).toBe('');
  });
});

describe('column-management capability gate (roadmap 439)', () => {
  it('gives nested/mini grids no view key unless the host explicitly opts in', () => {
    // Undefined/false host capability: no store scope even when presence/data
    // attributes or an old viewKey are present (stale saved hides never leak).
    expect(resolveConfigurableGlideViewKey(undefined, undefined, 'day:1:times:cast', 'data-day-times')).toBe('');
    expect(resolveConfigurableGlideViewKey(false, 'custom', 'presence', 'data-x')).toBe('');
    // Opted-in full-page grid keeps the existing view-key resolution.
    expect(resolveConfigurableGlideViewKey(true, undefined, 'budget:detail:v1', 'data-x')).toBe('budget:detail:v1');
    expect(resolveConfigurableGlideViewKey(true, 'custom', 'presence', 'data-x')).toBe('custom');
    // Explicit viewKey=false still disables even for an opted-in host.
    expect(resolveConfigurableGlideViewKey(true, false, 'presence', 'data-x')).toBe('');
  });
});

describe('copy-all column projection with responsive-hidden columns (R3 #3)', () => {
  const full = [
    { key: 'disclosure', label: '' },
    { key: 'item', label: 'Account / Description' },
    { key: 'qty', label: 'Qty' },
    { key: 'rate', label: 'Rate' },
    { key: 'fringes', label: 'Fringes' },
    { key: 'total', label: 'Total' },
  ];

  it('keeps every available column (including responsive-hidden ones) in 402 layout order', () => {
    // Personal layout order: item, total, qty, rate, fringes, disclosure; all hidden ones still copy.
    const layoutOrder = [
      { key: 'item', label: 'Account / Description' },
      { key: 'total', label: 'Total' },
      { key: 'qty', label: 'Qty' },
      { key: 'rate', label: 'Rate' },
      { key: 'fringes', label: 'Fringes' },
      { key: 'disclosure', label: '' },
    ];
    expect(orderGlideCopyColumns(full, layoutOrder).map(c => c.key))
      .toEqual(['item', 'total', 'qty', 'rate', 'fringes', 'disclosure']);
    expect(orderGlideCopyColumns(full, layoutOrder).map(c => c.label))
      .toEqual(['Account / Description', 'Total', 'Qty', 'Rate', 'Fringes', 'disclosure']);
    // Layout specs that lack a newly added source key append it rather than dropping it.
    const partialOrder = [{ key: 'total', label: 'Total' }, { key: 'item', label: 'Account / Description' }];
    expect(orderGlideCopyColumns(full, partialOrder).map(c => c.key))
      .toEqual(['total', 'item', 'disclosure', 'qty', 'rate', 'fringes']);
  });

  it('without a personal layout preserves source order and dedupes', () => {
    expect(orderGlideCopyColumns(full, null).map(c => c.key))
      .toEqual(['disclosure', 'item', 'qty', 'rate', 'fringes', 'total']);
    expect(orderGlideCopyColumns([...full, { key: 'qty', label: 'Dup' }], null).map(c => c.key))
      .toEqual(['disclosure', 'item', 'qty', 'rate', 'fringes', 'total']);
  });
});

describe('legacy personal preset name collisions with host built-ins (R4 #17)', () => {
  const builtinNames = hostBuiltinPresetNames([
    { id: 'essential', name: 'Essential', keys: ['scene'] },
    { id: 'all', name: 'Should be skipped', keys: ['scene'] },
  ]);
  const snapshot = snapshotGlideColumnLayout(
    resolveGlideColumns(SPECS, { mode: 'custom', order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: [] }),
    { scene: 80 },
  );

  it('collects valid host built-in names only', () => {
    expect([...builtinNames]).toEqual(['essential']);
  });

  it('reserves All by id and name and drops duplicate/blank host built-ins', () => {
    const names = hostBuiltinPresetNames([
      { id: 'all', name: 'All columns', keys: ['scene'] },
      { id: 'renamed-all', name: 'all columns', keys: ['scene'] },
      { id: 'essential', name: 'Essential', keys: ['scene'] },
      { id: 'essential-dup', name: 'essential', keys: ['scene'] },
      { id: 'blank', name: '  ', keys: ['scene'] },
    ]);
    expect([...names]).toEqual(['essential']);
  });

  it('builds one menu preset list: All first exactly once, then built-ins and personal presets', () => {
    const layout = snapshotGlideColumnLayout(resolveGlideColumns(SPECS, null));
    const list = glideViewPresetList([
      { id: 'all', name: 'Duplicate All id', layout },
      { id: 'sneaky-all', name: 'All columns', layout },
      { id: 'host', name: 'Host view', builtin: true, layout },
      { id: 'host', name: 'Host view dup id', builtin: true, layout },
      { id: 'host-dup-name', name: 'host view', builtin: true, layout },
      { id: 'mine', name: 'Mine', layout },
    ]);
    expect(list.map(p => p.id)).toEqual([ALL_COLUMNS_PRESET_ID, 'host', 'mine']);
    expect(list.filter(p => p.name === 'All columns')).toHaveLength(1);
    expect(list[0].builtin).toBe(true);
  });

  it('resolves the menu check id from the shared active preset with the kit All fallback', () => {
    const all = resolveGlideColumns(SPECS, null);
    expect(resolveGlideMenuActivePresetId({ activePresetId: null, resolved: all })).toBe(ALL_COLUMNS_PRESET_ID);
    expect(resolveGlideMenuActivePresetId({ activePresetId: 'host', resolved: all })).toBe('host');
    const hidden = resolveGlideColumns(SPECS, { mode: 'custom', order: SPECS.map(s => s.key), visible: ['scene'], frozen: [] });
    expect(resolveGlideMenuActivePresetId({ activePresetId: null, resolved: hidden })).toBeNull();
  });

  it('renames colliding personal presets on load while preserving valid names, ids and layouts', () => {
    const store: GlideColumnStore = {
      ...emptyGlideColumnStore(),
      presets: [
        { id: 'p-legacy', name: 'Essential', layout: snapshot },
        { id: 'p-personal', name: 'Essential (personal)', layout: snapshot },
        { id: 'p-mine', name: 'Mine', layout: snapshot },
      ],
      activePresetId: 'p-legacy',
    };
    const migrated = migratePresetNameConflicts(store, builtinNames);
    expect(migrated.changed).toBe(true);
    expect(migrated.renamed.map(r => [r.id, r.from, r.to])).toEqual([
      ['p-legacy', 'Essential', 'Essential (personal 2)'],
    ]);
    expect(migrated.store.presets.map(p => [p.id, p.name])).toEqual([
      ['p-legacy', 'Essential (personal 2)'],
      ['p-personal', 'Essential (personal)'],
      ['p-mine', 'Mine'],
    ]);
    expect(migrated.store.presets.map(p => p.layout)).toEqual([snapshot, snapshot, snapshot]);
    expect(migrated.store.activePresetId).toBe('p-legacy');
    // Displayed list (built-ins + personal) has unique names.
    const displayedNames = ['Essential', ...migrated.store.presets.map(p => p.name)].map(n => n.toLowerCase());
    expect(new Set(displayedNames).size).toBe(displayedNames.length);
    // Idempotent: a second migration changes nothing.
    const again = migratePresetNameConflicts(migrated.store, builtinNames);
    expect(again.changed).toBe(false);
    expect(again.store).toBe(migrated.store);
  });

  it('disambiguates save names that collide with a built-in instead of silently failing', () => {
    expect(resolvePersonalPresetName('Essential', builtinNames)).toBe('Essential (personal)');
    expect(resolvePersonalPresetName('essential', builtinNames)).toBe('essential (personal)');
    expect(resolvePersonalPresetName('Mine', builtinNames)).toBe('Mine');
    // Saving the resolved name updates/adds a distinct personal preset, never a duplicate.
    const saved = saveGlideColumnPreset(emptyGlideColumnStore(), resolvePersonalPresetName('Essential', builtinNames), snapshot, 'p-new');
    expect(saved.preset?.name).toBe('Essential (personal)');
    const displayedNames = ['Essential', ...saved.store.presets.map(p => p.name)].map(n => n.toLowerCase());
    expect(new Set(displayedNames).size).toBe(displayedNames.length);
    const updated = saveGlideColumnPreset(saved.store, resolvePersonalPresetName('Essential', builtinNames), snapshot, 'p-other');
    expect(updated.store.presets).toHaveLength(1);
    expect(updated.store.presets[0].id).toBe('p-new');
  });

  it('leaves non-colliding stores untouched (same reference)', () => {
    const store: GlideColumnStore = {
      ...emptyGlideColumnStore(),
      presets: [{ id: 'p-mine', name: 'Mine', layout: snapshot }],
    };
    const result = migratePresetNameConflicts(store, builtinNames);
    expect(result.changed).toBe(false);
    expect(result.renamed).toEqual([]);
    expect(result.store).toBe(store);
  });
});

describe('explicit preset wins ties with identical columns', () => {
  const layout = { mode: 'custom' as const, order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: [] };
  const snapshot = snapshotGlideColumnLayout(resolveGlideColumns(SPECS, layout), { scene: 80, description: 300 });
  const resolved = resolveGlideColumns(SPECS, snapshot);
  const widths = { scene: 80, description: 300 };

  it('keeps the explicitly chosen personal preset active when another has the same layout and widths', () => {
    const first: GlideColumnPreset = { id: 'p-first', name: 'First', layout: snapshot };
    const second: GlideColumnPreset = { id: 'p-second', name: 'Second', layout: snapshot };
    const base = { resolved, widths, specs: SPECS, personalPresets: [first, second] };
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'p-second' })).toBe('p-second');
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'p-first' })).toBe('p-first');
    // Without an explicit choice the first matching personal preset is derived.
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: null })).toBe('p-first');
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'missing' })).toBe('p-first');
    // Width divergence still stops the explicit preset reading active.
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'p-second', widths: { scene: 120, description: 300 } })).toBeNull();
  });

  it('keeps an explicitly chosen host view active over an identical personal preset (and vice versa)', () => {
    const personal: GlideColumnPreset = { id: 'p-mine', name: 'Mine', layout: snapshot };
    const host: GlideColumnPreset = { id: 'host-view', name: 'Host view', builtin: true, layout: { ...snapshot } };
    const base = { resolved, widths, specs: SPECS, personalPresets: [personal], extraPresets: [host] };
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'host-view' })).toBe('host-view');
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: 'p-mine' })).toBe('p-mine');
    // Without explicit choice the personal preset derives first, then the host signature.
    expect(resolveGlideActivePresetId({ ...base, explicitPresetId: null })).toBe('p-mine');
    expect(resolveGlideActivePresetId({ ...base, personalPresets: [], explicitPresetId: null })).toBe('host-view');
  });

  it('keeps explicit All active over a matching preset and returns to All when explicit All no longer matches', () => {
    const allResolved = resolveGlideColumns(SPECS, null);
    expect(resolveGlideActivePresetId({
      resolved: allResolved,
      widths: {},
      specs: SPECS,
      personalPresets: [],
      explicitPresetId: ALL_COLUMNS_PRESET_ID,
    })).toBe(ALL_COLUMNS_PRESET_ID);
    expect(resolveGlideActivePresetId({
      resolved,
      widths,
      specs: SPECS,
      personalPresets: [],
      explicitPresetId: ALL_COLUMNS_PRESET_ID,
    })).toBeNull();
  });
});

describe('active preset derives from live layout + widths (R3 #4)', () => {
  it('does not keep a saved preset active when the committed layout is All, or after width/layout divergence', () => {
    const hidden = { mode: 'custom' as const, order: SPECS.map(s => s.key), visible: ['scene', 'description'], frozen: [] };
    const resolvedHidden = resolveGlideColumns(SPECS, hidden);
    const snapshot = snapshotGlideColumnLayout(resolvedHidden, { scene: 80, description: 300 });
    const saved = saveGlideColumnPreset(emptyGlideColumnStore(), 'Wide', snapshot, 'wide').store;
    const applied = applyGlideColumnPreset(saved, 'wide', SPECS);
    const resolved = resolveGlideColumns(SPECS, applied.layout);
    expect(activeGlideColumnPresetId(resolved, saved.presets, SPECS, { scene: 80, description: 300 })).toBe('wide');
    // Host width resize -> diverged.
    expect(activeGlideColumnPresetId(resolved, saved.presets, SPECS, { scene: 80, description: 360 })).toBeNull();
    // Layout divergence -> null.
    const revealed = resolveGlideColumns(SPECS, { ...hidden, visible: ['scene', 'pages', 'description'] });
    expect(activeGlideColumnPresetId(revealed, saved.presets, SPECS, { scene: 80, description: 300 })).toBeNull();
    // Saving while the committed layout is All leaves built-in All active, not the new preset.
    const all = resolveGlideColumns(SPECS, null);
    const fromAll = saveGlideColumnPreset(emptyGlideColumnStore(), 'Snapshot', snapshotGlideColumnLayout(all, undefined), 'snap').store;
    expect(activeGlideColumnPresetId(all, fromAll.presets, SPECS, undefined)).toBe(ALL_COLUMNS_PRESET_ID);
  });
});
