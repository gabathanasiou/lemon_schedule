import { describe, it, expect } from 'vitest';
import {
  ALL_COLUMNS_PRESET_ID,
  resolveGlideColumns,
  type GlideColumnSpec,
} from '@gabriel/ui-kit';
import {
  BREAKDOWN_BUILTIN_PRESETS,
  BREAKDOWN_DEFAULT_LAYOUT,
  BREAKDOWN_DEPARTMENT_CATEGORIES,
  BREAKDOWN_EXCLUDED_CATEGORIES,
  BREAKDOWN_FIXED_COLUMNS,
  buildBreakdownCatalog,
} from '../breakdownGlideConfig';
import { resolveColumnPresetLayout } from '../glideColumnView';
import {
  BREAKDOWN_ROW_MARKER_LEGEND,
  breakdownCopyColumns,
  breakdownCopyValue,
  describeBreakdownFilter,
  estimateWrappedLineCount,
  isBreakdownSceneEmpty,
  resolveFollowColumnIndex,
  sceneReferenceLabel,
  selectedBreakdownRows,
  wrappedBreakdownRowHeight,
} from '../breakdownGlideView';
import { buildTableCopyModel } from '../tableCopy';
import { ELEMENT_CATEGORIES } from '../categories';

function project(overrides: Partial<{ hiddenCategories: string[]; customCategories: any[]; categoryLabels: Record<string, string> }> = {}) {
  return {
    hiddenCategories: [],
    customCategories: [],
    categoryLabels: {},
    ...overrides,
  };
}

const SCENE = {
  id: 's1',
  sceneNumber: '007',
  pageCount: '1 2/8',
  scriptDay: '1',
  intExt: 'INT',
  set: 'KITCHEN',
  location: 'MAIN STREET',
  dayNight: 'DAY',
  description: 'Line one\nLine two',
  cast: '2',
  notes: '',
  props: 'LAMP',
  wardrobe: 'COAT',
  artDept: 'PAINTING',
  smokeTest: 'CUSTOM VALUE',
};

describe('Glide Breakdown catalog (roadmap 413)', () => {
  it('uses the category registry order with cast/set excluded and no duplicate cast', () => {
    const catalog = buildBreakdownCatalog(project());
    expect(catalog.fixedKeys).toEqual(BREAKDOWN_FIXED_COLUMNS.map(c => c.key));
    expect(catalog.fixedKeys).toEqual([
      'sceneNumber', 'pageCount', 'scriptDay', 'intExt', 'set', 'location', 'dayNight', 'description', 'cast', 'notes',
    ]);
    const registryOrder = ELEMENT_CATEGORIES
      .map(c => c.key)
      .filter(k => !BREAKDOWN_EXCLUDED_CATEGORIES.has(k));
    expect(BREAKDOWN_EXCLUDED_CATEGORIES.has('cast')).toBe(true);
    expect(BREAKDOWN_EXCLUDED_CATEGORIES.has('set')).toBe(true);
    expect(catalog.categories).toEqual(registryOrder);
    expect(catalog.categories).not.toContain('cast');
    expect(catalog.categories).not.toContain('set');
    // cast + set each appear exactly once across all columns/specs.
    expect(catalog.specs.filter(s => s.key === 'cast')).toHaveLength(1);
    expect(catalog.specs.filter(s => s.key === 'set')).toHaveLength(1);
    expect(catalog.columns.filter(c => c.key === 'cast')).toHaveLength(1);
    // Labels come from the registry (e.g. Art Department / Weapons / Armoury).
    expect(catalog.labels.artDept).toBe('Art Department');
    expect(catalog.labels.weapons).toBe('Weapons / Armoury');
    expect(catalog.specs.find(s => s.key === 'artDept')?.group).toBe('Art Department');
    expect(catalog.specs.find(s => s.key === 'props')?.group).toBe('Art Department');
    expect(catalog.specs.find(s => s.key === 'wardrobe')?.group).toBe('Wardrobe');
    expect(catalog.specs.find(s => s.key === 'makeup')?.group).toBe('Wardrobe');
  });

  it('includes visible custom categories at the end and honours category label overrides', () => {
    const catalog = buildBreakdownCatalog(project({
      customCategories: [{ key: 'smokeTest', label: 'Smoke Test', multiValue: true }],
      categoryLabels: { props: 'Set Dressing', set: 'Sets Custom' },
    }));
    expect(catalog.categories[catalog.categories.length - 1]).toBe('smokeTest');
    expect(catalog.labels.smokeTest).toBe('Smoke Test');
    expect(catalog.labels.props).toBe('Set Dressing');
    expect(catalog.labels.set).toBe('Sets Custom');
    expect(catalog.specs.find(s => s.key === 'smokeTest')?.group).toBe('Custom');
  });

  it('never resurrects hidden project categories (built-in or custom)', () => {
    const catalog = buildBreakdownCatalog(project({
      hiddenCategories: ['wardrobe', 'smokeTest'],
      customCategories: [
        { key: 'smokeTest', label: 'Smoke Test', multiValue: true },
        { key: 'vehicles2', label: 'Vehicles 2', multiValue: true },
      ],
    }));
    expect(catalog.categories).not.toContain('wardrobe');
    expect(catalog.categories).not.toContain('smokeTest');
    expect(catalog.categories).toContain('vehicles2');
    expect(catalog.specs.some(s => s.key === 'wardrobe')).toBe(false);
    // A built-in preset resolving against these specs drops the hidden category.
    const wardrobeDef = BREAKDOWN_BUILTIN_PRESETS.find(p => p.id === 'wardrobe')!;
    const layout = resolveColumnPresetLayout(wardrobeDef, catalog.specs);
    expect(layout.visible).not.toContain('wardrobe');
    expect(layout.visible).toContain('makeup');
    expect(layout.order).not.toContain('wardrobe');
  });

  it('All is live: custom categories appear automatically in the resolved All layout', () => {
    const catalog = buildBreakdownCatalog(project({
      customCategories: [{ key: 'smokeTest', label: 'Smoke Test', multiValue: true }],
    }));
    const resolved = resolveGlideColumns(catalog.specs, BREAKDOWN_DEFAULT_LAYOUT);
    expect(resolved.layout.mode).toBe('all');
    expect(resolved.visibleKeys).toContain('smokeTest');
    expect(resolved.visibleKeys).toContain('location');
    expect(resolved.visibleKeys).toContain('sceneNumber');
    expect(resolved.hiddenCount).toBe(0);
    // Scene # stays a pinnable identity field but is not frozen by default.
    expect(resolved.frozenKeys).toEqual([]);
    expect(resolved.visibleKeys[0]).toBe('sceneNumber');
    // Only an explicit saved pin freezes it — saved layouts are not mutated.
    const saved = { ...BREAKDOWN_DEFAULT_LAYOUT, frozen: ['sceneNumber'] };
    expect(resolveGlideColumns(catalog.specs, saved).frozenKeys).toEqual(['sceneNumber']);
    expect(saved.frozen).toEqual(['sceneNumber']);
  });
});

describe('Glide Breakdown built-in presets (roadmap 413)', () => {
  const catalog = buildBreakdownCatalog(project({
    customCategories: [{ key: 'smokeTest', label: 'Smoke Test', multiValue: true }],
  }));
  const resolve = (id: string, specs: GlideColumnSpec[] = catalog.specs) => {
    const def = BREAKDOWN_BUILTIN_PRESETS.find(p => p.id === id)!;
    return resolveGlideColumns(specs, resolveColumnPresetLayout(def, specs));
  };

  it('exposes the stable built-in view list in menu order', () => {
    expect(BREAKDOWN_BUILTIN_PRESETS.map(p => ({ id: p.id, name: p.name }))).toEqual([
      { id: 'essential', name: 'Essential' },
      { id: 'cast', name: 'Cast' },
      { id: 'art-dept', name: 'Art Department' },
      { id: 'wardrobe', name: 'Wardrobe' },
      { id: 'locations', name: 'Locations' },
    ]);
    expect(BREAKDOWN_BUILTIN_PRESETS.some(p => p.id === ALL_COLUMNS_PRESET_ID)).toBe(false);
    // Built-in views never pin Scene # for the user.
    for (const def of BREAKDOWN_BUILTIN_PRESETS) {
      expect(resolve(def.id).frozenKeys).toEqual([]);
    }
  });

  it('Essential = fixed scene columns only, without freezing Scene #', () => {
    const r = resolve('essential');
    expect(r.visibleKeys).toEqual(catalog.fixedKeys);
    expect(r.frozenKeys).toEqual([]);
    expect(r.hiddenKeys).toContain('props');
    expect(r.hiddenKeys).toContain('smokeTest');
  });

  it('Cast contains the cast column exactly once (never the legacy mirror)', () => {
    const r = resolve('cast');
    expect(r.visibleKeys.filter(k => k === 'cast')).toHaveLength(1);
    expect(r.visibleKeys).toEqual(['sceneNumber', 'intExt', 'set', 'dayNight', 'description', 'cast']);
    // The legacy breakdownElements.cast mirror is not a spec at all.
    expect(catalog.specs.some(s => s.key === 'breakdownElements.cast')).toBe(false);
  });

  it('Art Department / Wardrobe / Locations select explicit registry groups in registry order', () => {
    const art = resolve('art-dept');
    for (const key of ['artDept', 'props', 'greenery']) expect(art.visibleKeys).toContain(key);
    expect(art.visibleKeys).not.toContain('wardrobe');
    expect(art.visibleKeys).not.toContain('vehicles');
    // props (2) precedes greenery (14) precedes artDept (15) in the registry.
    expect(art.visibleKeys.slice(-3)).toEqual(['props', 'greenery', 'artDept']);
    expect([...BREAKDOWN_DEPARTMENT_CATEGORIES.artDepartment].sort()).toEqual(['artDept', 'greenery', 'props']);

    const wardrobe = resolve('wardrobe');
    expect(wardrobe.visibleKeys).toContain('wardrobe');
    expect(wardrobe.visibleKeys).toContain('makeup');
    expect(wardrobe.visibleKeys).not.toContain('props');
    expect(wardrobe.visibleKeys.slice(-2)).toEqual(['wardrobe', 'makeup']);

    const locations = resolve('locations');
    expect(locations.visibleKeys).toEqual(['sceneNumber', 'intExt', 'set', 'location', 'dayNight', 'description']);
    expect(locations.visibleKeys).not.toContain('props');
  });

  it('drops unknown/unavailable keys and never resolves to an empty view', () => {
    const specs = catalog.specs;
    const withUnknown = resolveColumnPresetLayout({
      id: 'test', name: 'Test', keys: ['sceneNumber', 'doesNotExist', 'cast', 'cast'], frozen: ['sceneNumber', 'doesNotExist'],
    }, specs);
    expect(withUnknown.visible).toEqual(['sceneNumber', 'cast']);
    expect(withUnknown.frozen).toEqual(['sceneNumber']);
    expect(withUnknown.order.slice(0, 2)).toEqual(['sceneNumber', 'cast']);

    const fallback = resolveColumnPresetLayout({ id: 'test', name: 'Test', keys: ['gone'] }, specs);
    expect(fallback.visible).toEqual([specs[0].key]);

    const noIdentity = resolveColumnPresetLayout({
      id: 'test', name: 'Test', keys: ['sceneNumber', 'pageCount'], frozen: ['pageCount'],
    }, specs);
    expect(noIdentity.frozen).toEqual([]); // pageCount is not an identity field
  });

  it('applies a preset over a custom layout independent of hidden specs', () => {
    const hiddenSpecs = catalog.specs.filter(s => s.key !== 'wardrobe');
    const r = resolve('wardrobe', hiddenSpecs);
    expect(r.specs.some(s => s.key === 'wardrobe')).toBe(false);
    expect(r.visibleKeys).toEqual(['sceneNumber', 'intExt', 'set', 'dayNight', 'description', 'makeup']);
    expect(r.hiddenCount).toBe(hiddenSpecs.length - r.visibleKeys.length);
  });

  it('resolveColumnPresetLayout can keep hidden fields in their spec slots', () => {
    const specs: GlideColumnSpec[] = [
      { key: 'a', label: 'A', identity: true },
      { key: 'hidden1', label: 'Hidden 1' },
      { key: 'b', label: 'B' },
      { key: 'hidden2', label: 'Hidden 2' },
    ];
    const layout = resolveColumnPresetLayout({
      id: 'summary', name: 'Summary', keys: ['a', 'b'], keepSpecOrder: true,
    }, specs);
    expect(layout.order).toEqual(['a', 'hidden1', 'b', 'hidden2']);
    expect(layout.visible).toEqual(['a', 'b']);
    expect(resolveGlideColumns(specs, layout).visibleKeys).toEqual(['a', 'b']);
  });
});

describe('row-marker vs scene-number wording', () => {
  it('labels row markers as sheet position and Scene # as the scene number', () => {
    expect(BREAKDOWN_ROW_MARKER_LEGEND).toContain('sheet position');
    expect(BREAKDOWN_ROW_MARKER_LEGEND).toContain('Scene #');
    expect(sceneReferenceLabel({ sceneNumber: '12A' }, 0)).toBe('scene 12A');
    expect(sceneReferenceLabel({ sceneNumber: '' }, 2)).toBe('row 3');
  });
});

describe('filter state cue', () => {
  it('describes inactive and active filter state with rows, hidden columns and clear label', () => {
    const idle = describeBreakdownFilter({ query: '  ', shown: 176, total: 176, hiddenColumns: 2 });
    expect(idle.active).toBe(false);
    expect(idle.banner).toBeNull();
    expect(idle.rowSummary).toBe('176 scenes');
    expect(idle.status).toBe('176 scenes · 2 hidden columns');
    expect(idle.empty).toBe(false);

    const filtered = describeBreakdownFilter({ query: 'night', shown: 12, total: 176, hiddenColumns: 1 });
    expect(filtered.active).toBe(true);
    expect(filtered.query).toBe('night');
    expect(filtered.rowSummary).toBe('12 of 176 scenes');
    expect(filtered.banner).toContain('Filter “night”');
    expect(filtered.banner).toContain('12 of 176 scenes');
    expect(filtered.status).toBe('Filtered · 12 of 176 scenes · 1 hidden column');
    expect(filtered.clearLabel).toBe('Clear filter');
    expect(filtered.empty).toBe(false);

    const none = describeBreakdownFilter({ query: 'zzzz', shown: 0, total: 1 });
    expect(none.empty).toBe(true);
    expect(none.banner).toContain('no matches');
    expect(none.rowSummary).toBe('0 of 1 scene');
  });
});

describe('wrapped description sizing', () => {
  it('estimates more lines as the column narrows or text grows', () => {
    const text = 'A long description that wraps across several lines in a narrow column';
    expect(estimateWrappedLineCount('', 300, 11)).toBe(1);
    expect(estimateWrappedLineCount('short', 300, 11)).toBe(1);
    const wide = estimateWrappedLineCount(text, 300, 11);
    const narrow = estimateWrappedLineCount(text, 90, 11);
    expect(narrow).toBeGreaterThan(wide);
    expect(estimateWrappedLineCount('one\ntwo\nthree', 300, 11)).toBe(3);
    expect(estimateWrappedLineCount('AB'.repeat(60), 80, 11)).toBeGreaterThan(1);
  });

  it('never shrinks a row below the base height', () => {
    expect(wrappedBreakdownRowHeight('short', { baseRowHeight: 34, columnWidthPx: 300, fontSize: 11 })).toBe(34);
    const tall = wrappedBreakdownRowHeight('A long description that wraps across several lines in a narrow column', {
      baseRowHeight: 34, columnWidthPx: 90, fontSize: 11,
    });
    expect(tall).toBeGreaterThan(34);
    expect(wrappedBreakdownRowHeight('short', { baseRowHeight: 34, columnWidthPx: 0, fontSize: 11 })).toBe(34);
  });
});

describe('contextual selection rows, follow fallback and table copy', () => {
  const rows = (indices: number[]) => ({
    length: indices.length,
    hasIndex: (i: number) => indices.includes(i),
    first: () => indices[0] ?? undefined,
    *[Symbol.iterator]() { yield* indices; },
  });

  it('collects scene rows from ranges and row markers, never from a column-only selection', () => {
    const rangeSel = {
      current: { cell: [1, 1] as [number, number], range: { x: 1, y: 1, width: 2, height: 2 }, rangeStack: [] },
      rows: rows([]),
      columns: rows([]),
    };
    expect(selectedBreakdownRows(rangeSel as any, 10)).toEqual([1, 2]);
    const rowSel = { current: undefined, rows: rows([0, 3]), columns: rows([]) };
    expect(selectedBreakdownRows(rowSel as any, 10)).toEqual([0, 3]);
    // A column header selects the column for copy/clear, never all scene rows
    // for the contextual row-delete action (R4 #16).
    const colSel = { current: undefined, rows: rows([]), columns: rows([0]) };
    expect(selectedBreakdownRows(colSel as any, 3)).toEqual([]);
    expect(selectedBreakdownRows({ current: undefined, rows: rows([]), columns: rows([0, 2]) } as any, 3)).toEqual([]);
    expect(selectedBreakdownRows(null, 5)).toEqual([]);
  });

  it('Clean Empty is scene-wide: any built-in, breakdown or custom field keeps the scene', () => {
    const blank: Record<string, unknown> = {
      id: 's1',
      sceneNumber: '',
      pageCount: '',
      pageCountDecimal: 0,
      scriptDay: '',
      intExt: '',
      set: '',
      location: '',
      dayNight: '',
      description: '',
      cast: '',
      notes: '',
      backgroundActors: '',
      stunts: '',
      vehicles: '',
      props: '',
      wardrobe: '',
      makeup: '',
      sfx: '',
      vfx: '',
      sound: '',
      music: '',
      animalsAndWranglers: '',
      weapons: '',
      greenery: '',
      artDept: '',
    };
    expect(isBreakdownSceneEmpty(blank)).toBe(true);
    // Identity/internal metadata alone never counts as content.
    expect(isBreakdownSceneEmpty({ ...blank, ghostOf: 'x', duplicateOf: 'y', duplicateKind: 'split', cutAnchor: 'z' })).toBe(true);
    // Previously omitted built-in fields now keep their scene.
    for (const [key, value] of [
      ['props', 'LAMP'],
      ['backgroundActors', 'CROWD'],
      ['stunts', 'FALL'],
      ['vehicles', 'CAR'],
      ['scriptDay', '4'],
      ['sheetNumber', '12'],
      ['scriptPageNumbers', '21-24'],
      ['description', 'Action'],
      ['sceneNumber', '7'],
      ['notes', 'note'],
      ['cast', '1'],
      ['pageCount', '1 2/8'],
      ['pageCountDecimal', 1.25],
    ] as const) {
      expect(isBreakdownSceneEmpty({ ...blank, [key]: value }), key).toBe(false);
    }
    // Custom/breakdown element keys known to the project are checked too.
    expect(isBreakdownSceneEmpty(
      { ...blank, smokeTest: 'CUSTOM' },
      { customCategories: [{ key: 'smokeTest' }], breakdownElements: { props: [] }, categoryLabels: {} },
    )).toBe(false);
    expect(isBreakdownSceneEmpty(
      { ...blank, props: 'LAMP' },
      { customCategories: [{ key: 'smokeTest' }], breakdownElements: { props: [] } },
    )).toBe(false);
    expect(isBreakdownSceneEmpty(
      { ...blank, scriptDay: '2', props: 'LAMP' },
      { customCategories: [{ key: 'smokeTest' }], breakdownElements: { props: [] } },
    )).toBe(false);
  });

  it('follow column fallback clamps a hidden column to the nearest visible one', () => {
    const visible = ['sceneNumber', 'set', 'description', 'cast'];
    const known = ['sceneNumber', 'pageCount', 'intExt', 'set', 'location', 'dayNight', 'description', 'cast'];
    expect(resolveFollowColumnIndex(visible, 'description', known)).toBe(2);
    // Hidden 'intExt' (index 2) is closer to 'set' (index 3 in known → visible 1) than to sceneNumber (0).
    expect(resolveFollowColumnIndex(visible, 'intExt', known)).toBe(1);
    // Unknown key falls back to the first visible column; empty grid → null.
    expect(resolveFollowColumnIndex(visible, 'nope', known)).toBe(0);
    expect(resolveFollowColumnIndex([], 'set', known)).toBeNull();
  });

  it('whole-table copy uses data columns only — never row markers, actions or synthetic lanes', () => {
    const catalog = buildBreakdownCatalog(project({
      customCategories: [{ key: 'smokeTest', label: 'Smoke Test', multiValue: true }],
    }));
    const labelOf = (key: string) => catalog.labels[key] || key;
    const keys = ['sceneNumber', 'actions', 'rowMarker', 'description', 'cast', 'location', 'smokeTest', 'description'];
    const columns = breakdownCopyColumns(keys, labelOf);
    expect(columns.map(c => c.key)).toEqual(['sceneNumber', 'description', 'cast', 'location', 'smokeTest']);
    expect(columns.some(c => c.label === '')).toBe(false);

    // Scene # copies the stored scene number ("007"), not the sheet row marker.
    expect(breakdownCopyValue(SCENE, 'sceneNumber')).toBe('007');
    expect(breakdownCopyValue(SCENE, 'smokeTest')).toBe('CUSTOM VALUE');
    expect(breakdownCopyValue(SCENE, 'missing')).toBe('');
    const model = buildTableCopyModel({
      rows: [SCENE],
      viewColumns: columns,
      allColumns: columns,
      getValue: (row, key) => breakdownCopyValue(row as any, key),
    }, 'view');
    expect(model.headers).toEqual(['Scene #', 'Description', 'Cast', 'Location', 'Smoke Test']);
    expect(model.headers).not.toContain('');
    expect(model.rows[0][0]).toBe('007');
    expect(model.rows[0][1]).toBe('Line one\nLine two');
  });
});
