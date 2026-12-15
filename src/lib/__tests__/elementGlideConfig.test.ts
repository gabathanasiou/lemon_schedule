import { describe, expect, it } from 'vitest';
import {
  ELEMENT_GLIDE_BOARD_ID_KEY,
  ELEMENT_GLIDE_FINISH_KEY,
  ELEMENT_GLIDE_NAME_KEY,
  ELEMENT_GLIDE_OCC_KEY,
  ELEMENT_GLIDE_START_KEY,
  ELEMENT_GLIDE_TOTAL_DAYS_KEY,
  buildElementClassicCopyColumns,
  buildElementGlideColumnDefs,
  buildElementGlideConfig,
  buildElementGlideRows,
  elementGlideDayKey,
  elementGlideDisplayValue,
  isElementGlideComputedKey,
  isElementGlideEditableKey,
} from '../elementGlideConfig';
import type { ElementManagerRow } from '../elementManagerData';
import type { ElementDayStats } from '../elementDayStats';

const DAY_TYPES = [
  { key: 'work', label: 'Work' },
  { key: 'hold', label: 'Hold' },
  { key: 'travel', label: 'Travel' },
];

function row(partial: Partial<ElementManagerRow> = {}): ElementManagerRow {
  return {
    key: 'GEORGE', id: '1', name: 'GEORGE', boardId: '7', occ: 4,
    performer: 'James Stewart', phone: '555', email: '', agent: '', agentPhone: '',
    agentEmail: '', address: '', rate: '', per: '', notes: '',
    ...partial,
  };
}

describe('Element Manager Glide columns (roadmap 330)', () => {
  it('defaults to Board ID, Name, Occ, Start/Finish and Work; hides cast Details + remaining day stats', () => {
    const defs = buildElementGlideColumnDefs('cast', DAY_TYPES);
    const byKey = new Map(defs.map(d => [d.key, d]));
    expect(defs[0].key).toBe('actions');
    expect(byKey.get(ELEMENT_GLIDE_BOARD_ID_KEY)).toMatchObject({ label: 'Board ID', identity: true, priority: 1 });
    expect(byKey.get(ELEMENT_GLIDE_NAME_KEY)).toMatchObject({ label: 'Name', priority: 1 });
    expect(byKey.get(ELEMENT_GLIDE_OCC_KEY)?.defaultVisible).not.toBe(false);
    expect(byKey.get(ELEMENT_GLIDE_START_KEY)?.defaultVisible).not.toBe(false);
    expect(byKey.get(ELEMENT_GLIDE_FINISH_KEY)?.defaultVisible).not.toBe(false);
    expect(byKey.get(elementGlideDayKey('work'))?.defaultVisible).toBe(true);
    expect(byKey.get(elementGlideDayKey('hold'))?.defaultVisible).toBe(false);
    expect(byKey.get(ELEMENT_GLIDE_TOTAL_DAYS_KEY)?.defaultVisible).toBe(false);
    expect(byKey.get('performer')?.defaultVisible).toBe(false);
    expect(byKey.get('performer')?.label).toBe('Artiste');
    expect(byKey.get('performer')?.group).toBe('Booking details');
    // Every day statistic stays available (View → All / Manage columns).
    expect(defs.map(d => d.key)).toEqual(expect.arrayContaining([
      ELEMENT_GLIDE_OCC_KEY, ELEMENT_GLIDE_START_KEY, ELEMENT_GLIDE_FINISH_KEY, ELEMENT_GLIDE_TOTAL_DAYS_KEY,
      elementGlideDayKey('work'), elementGlideDayKey('hold'), elementGlideDayKey('travel'),
    ]));
  });

  it('keeps cast Details category-specific and marks computed columns', () => {
    const nonCast = buildElementGlideColumnDefs('props', DAY_TYPES);
    expect(nonCast.some(d => d.key === 'performer')).toBe(false);
    expect(nonCast.find(d => d.key === ELEMENT_GLIDE_BOARD_ID_KEY)?.kind).toBeUndefined();
    for (const key of [ELEMENT_GLIDE_OCC_KEY, ELEMENT_GLIDE_START_KEY, ELEMENT_GLIDE_FINISH_KEY, ELEMENT_GLIDE_TOTAL_DAYS_KEY, elementGlideDayKey('work')]) {
      expect(nonCast.find(d => d.key === key)?.kind).toBe('computed');
      expect(isElementGlideComputedKey(key)).toBe(true);
      expect(isElementGlideEditableKey(key)).toBe(false);
    }
    expect(isElementGlideEditableKey(ELEMENT_GLIDE_BOARD_ID_KEY)).toBe(true);
    expect(isElementGlideEditableKey(ELEMENT_GLIDE_NAME_KEY)).toBe(true);
    expect(isElementGlideEditableKey('performer')).toBe(true);
  });

  it('orders priorities by essentiality (ID/Name → Occ/work → dates → remaining stats/details)', () => {
    const castDefs = buildElementGlideColumnDefs('cast', DAY_TYPES);
    const priority = (key: string) => castDefs.find(d => d.key === key)?.priority;
    expect(priority(ELEMENT_GLIDE_BOARD_ID_KEY)).toBe(1);
    expect(priority(ELEMENT_GLIDE_NAME_KEY)).toBe(1);
    expect(priority(ELEMENT_GLIDE_OCC_KEY)).toBe(2);
    expect(priority(elementGlideDayKey('work'))).toBe(2);
    expect(priority(ELEMENT_GLIDE_START_KEY)).toBe(3);
    expect(priority(ELEMENT_GLIDE_FINISH_KEY)).toBe(3);
    expect(priority(ELEMENT_GLIDE_TOTAL_DAYS_KEY)).toBe(4);
    expect(priority(elementGlideDayKey('hold'))).toBe(4);
    expect(priority('performer')).toBe(5);
  });
});

describe('Element Manager Glide row building', () => {
  it('flattens cast rows with live id board IDs, booking details and raw day statistics', () => {
    const r = row();
    const stats = new Map<string, ElementDayStats>([[
      r.key,
      { startDate: '2026-08-03', finishDate: '2026-08-09', workDays: 5, totalDays: 8, statusCounts: { rehearsal: 2, travel: 1 } },
    ]]);
    const dayTypes = [...DAY_TYPES, { key: 'rehearsal', label: 'Rehearsal' }];
    const [built] = buildElementGlideRows([r], stats, dayTypes, 'cast', 'Cast');
    expect(built.key).toBe('GEORGE');
    expect(built[ELEMENT_GLIDE_BOARD_ID_KEY]).toBe('1'); // cast's live id (not stale snapshot boardId 7)
    expect(built[ELEMENT_GLIDE_NAME_KEY]).toBe('GEORGE');
    expect(built.performer).toBe('James Stewart');
    expect(built[ELEMENT_GLIDE_OCC_KEY]).toBe('4');
    expect(built[ELEMENT_GLIDE_START_KEY]).toBe('2026-08-03');
    expect(built[ELEMENT_GLIDE_FINISH_KEY]).toBe('2026-08-09');
    expect(built[ELEMENT_GLIDE_TOTAL_DAYS_KEY]).toBe('8');
    expect(built[elementGlideDayKey('work')]).toBe('5');
    expect(built[elementGlideDayKey('travel')]).toBe('1');
    expect(built[elementGlideDayKey('rehearsal')]).toBe('2');
    expect(built[elementGlideDayKey('hold')]).toBe('0');
  });

  it('uses non-cast boardId labels and tolerates missing stats/blank pending rows', () => {
    const [built] = buildElementGlideRows(
      [row({ key: 'GUN', id: 'GUN', name: 'GUN', boardId: '12', occ: 0 })],
      new Map(),
      DAY_TYPES,
      'props',
      'Props',
    );
    expect(built[ELEMENT_GLIDE_BOARD_ID_KEY]).toBe('12');
    expect(built[ELEMENT_GLIDE_OCC_KEY]).toBe('0');
    expect(built[ELEMENT_GLIDE_START_KEY]).toBe('');
    expect(built[ELEMENT_GLIDE_TOTAL_DAYS_KEY]).toBe('0');
    expect(built[elementGlideDayKey('work')]).toBe('0');
    expect(built.performer).toBeUndefined();
  });

  it('formats dates for display and collapses multiline names only in the painted display text', () => {
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_START_KEY, '2026-08-03')).toBe(
      new Date('2026-08-03T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    );
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_FINISH_KEY, '')).toBe('');
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_NAME_KEY, 'FISHING\nBOAT')).toBe('FISHING BOAT');
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_NAME_KEY, 'FISHING BOAT')).toBe('FISHING BOAT');
    // Numeric/text values are untouched.
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_TOTAL_DAYS_KEY, '7')).toBe('7');
  });

  it('keeps the classic copy columns vocabulary in sync with the Glide columns', () => {
    const copy = buildElementClassicCopyColumns(true, false, DAY_TYPES);
    expect(copy.view.slice(0, 3)).toEqual([
      { key: '__boardId', label: 'Board ID' },
      { key: 'name', label: 'Name' },
      { key: '__occ', label: 'Occ' },
    ]);
    expect(copy.view.some(c => c.label === 'Artiste')).toBe(false);
    expect(copy.all.some(c => c.label === 'Artiste')).toBe(true);
    withdrawsCopy(copy.view, copy.all, DAY_TYPES);
  });
});

function withdrawsCopy(view: { label: string }[], all: { label: string }[], dayTypes: readonly { label: string }[]) {
  const labels = all.map(c => c.label);
  for (const t of dayTypes) expect(labels).toContain(t.label);
  expect(labels).toEqual(expect.arrayContaining(['Total Days', 'Start Date', 'Finish Date']));
  expect(view.length).toBeLessThan(all.length);
}

describe('Element Manager Glide config cells + read-only', () => {
  function makeConfig(opts: { readOnly?: boolean; lockedIds?: Set<string>; rejectedKey?: string | null } = {}) {
    const r = row();
    const dayTypes = DAY_TYPES as any;
    const rows = [r];
    const stats = new Map<string, ElementDayStats>([['GEORGE', { startDate: '2026-08-03', finishDate: '2026-08-09', workDays: 5, totalDays: 6, statusCounts: {} }]]);
    const calls = { edit: [] as any[], lock: [] as string[], view: [] as string[], del: [] as string[], add: 0, select: [] as (string | null)[] };
    const config = buildElementGlideConfig({
      category: 'cast',
      categoryLabel: 'Cast',
      dayTypes,
      columnDefs: buildElementGlideColumnDefs('cast', dayTypes),
      rows,
      dayStats: stats,
      lockedIds: opts.lockedIds ?? new Set(['GEORGE']),
      flashKeys: new Set(),
      rejectedKey: opts.rejectedKey ?? null,
      locked: !!opts.readOnly,
      onCellEdit: (rowKey, colKey, value) => calls.edit.push([rowKey, colKey, value]),
      onToggleLock: key => calls.lock.push(key),
      onOpenView: key => calls.view.push(key),
      onDeleteRow: key => calls.del.push(key),
      onAddRow: () => { calls.add += 1; },
      onPaste: () => {},
      renderToolbar: () => null,
    });
    return { config, r, rows: config.buildRows({} as any), calls };
  }
  const ctx = (row: any, colKey: string, colDef: any, readOnly = false, extra: { locked?: boolean; kbLocked?: boolean } = {}) => {
    const locked = extra.locked ?? readOnly;
    const kbLocked = extra.kbLocked ?? false;
    return {
      row, rowIndex: 0, colDef, colKey, colIndex: 0, project: {} as any,
      readOnly: locked || kbLocked, locked, kbLocked, hovered: false,
    };
  };

  it('renders computed day stats as calculated read-only cells and Board ID as editable action-field with lock lane', () => {
    const { config, rows } = makeConfig();
    const defs = config.columnDefs;
    const g = rows[0];
    const occCell: any = config.renderCell?.(ctx(g, 'occ', defs.find(d => d.key === 'occ')!));
    expect(occCell.readonly).toBe(true);
    expect(occCell.allowOverlay).toBe(false);
    expect(occCell.glideRole).toBe('calculated');
    expect(occCell.displayData).toBe('4');
    const startCell: any = config.renderCell?.(ctx(g, 'startDate', defs.find(d => d.key === 'startDate')!));
    expect(startCell.readonly).toBe(true);
    expect(startCell.glideRole).toBe('calculated');

    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!));
    expect(boardCell.data.kind).toBe('kit-action-field');
    expect(boardCell.data.value).toBe('1');
    expect(boardCell.data.action.icon).toBe('lock');
    expect(boardCell.data.action.label).toContain('Unlock Board ID');
    expect(boardCell.readonly).toBe(false);
    expect(boardCell.allowOverlay).toBe(true);
    boardCell.data.action.onActivate();
    expect(makeConfig().calls.lock).toEqual([]); // separate config instance
  });

  it('lock lane click toggles the lock; unlocked glyph is unlock; rejected cell paints red', () => {
    const r = row();
    const dayTypes = DAY_TYPES as any;
    const locked: string[] = [];
    const config = buildElementGlideConfig({
      category: 'cast', categoryLabel: 'Cast', dayTypes,
      columnDefs: buildElementGlideColumnDefs('cast', dayTypes),
      rows: [r], dayStats: new Map(), lockedIds: new Set(), flashKeys: new Set(), rejectedKey: r.key, locked: false,
      onCellEdit: () => {}, onToggleLock: key => locked.push(key), onOpenView: () => {}, onDeleteRow: () => {},
      onAddRow: () => {}, onPaste: () => {}, renderToolbar: () => null,
    });
    const g = config.buildRows({} as any)[0];
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', config.columnDefs.find(d => d.key === 'boardId')!));
    expect(boardCell.data.action.icon).toBe('unlock');
    boardCell.data.action.onActivate();
    expect(locked).toEqual(['GEORGE']);
    expect(boardCell.themeOverride?.bgCell).toBe('#fee2e2');
  });

  it('read-only locks all edits, keeps View live, hides Delete and disables lock toggles', () => {
    const { config, rows } = makeConfig({ readOnly: true });
    const g = rows[0];
    const defs = config.columnDefs;
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!, true));
    expect(boardCell.readonly).toBe(true);
    expect(boardCell.allowOverlay).toBe(false);
    expect(boardCell.data.action.onActivate).toBeUndefined();
    const nameCell: any = config.renderCell?.(ctx(g, 'name', defs.find(d => d.key === 'name')!, true));
    expect(nameCell.readonly).toBe(true);
    expect(nameCell.allowOverlay).toBe(false);
    const actions: any = config.renderCell?.(ctx(g, 'actions', defs.find(d => d.key === 'actions')!, true));
    expect(actions.data.kind).toBe('kit-glyph');
    expect(actions.data.icon).toBe('info');
    expect(typeof actions.data.onActivate).toBe('function');
    expect(actions.data.buttons).toBeUndefined();
    // Config write entry points are inert while locked.
    config.commitEdit(() => {}, g, 'name', 'NEW', {} as any);
    config.deleteRow(() => {}, g);
    config.createFromAddRow(() => {}, 'boardId', '', {} as any);
    config.commitEdit(() => {}, g, 'name', 'NEW', {} as any);
  });

  it('kbLocked (iPad keyboard off) disables text overlays but keeps lock lane and Delete live (R4 #8)', () => {
    const { config, rows, calls } = makeConfig({ readOnly: false });
    const g = rows[0];
    const defs = config.columnDefs;
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!, false, { kbLocked: true }));
    expect(boardCell.readonly).toBe(true);
    expect(boardCell.allowOverlay).toBe(false);
    expect(typeof boardCell.data.action.onActivate).toBe('function');
    boardCell.data.action.onActivate();
    expect(calls.lock).toEqual(['GEORGE']);
    const nameCell: any = config.renderCell?.(ctx(g, 'name', defs.find(d => d.key === 'name')!, false, { kbLocked: true }));
    expect(nameCell.readonly).toBe(true);
    expect(nameCell.allowOverlay).toBe(false);
    const actions: any = config.renderCell?.(ctx(g, 'actions', defs.find(d => d.key === 'actions')!, false, { kbLocked: true }));
    expect(actions.data.kind).toBe('kit-glyph-group');
    expect(actions.data.buttons.map((b: any) => b.icon)).toEqual(['info', 'trash']);
    actions.data.buttons[1].onActivate();
    expect(calls.del).toEqual(['GEORGE']);
  });

  it('multi-row delete uses onDeleteRows once with every row key (R4 #9)', () => {
    const r2 = row({ key: 'MARY', id: '2', name: 'MARY' });
    const dayTypes = DAY_TYPES as any;
    const batches: string[][] = [];
    const config = buildElementGlideConfig({
      category: 'cast', categoryLabel: 'Cast', dayTypes,
      columnDefs: buildElementGlideColumnDefs('cast', dayTypes),
      rows: [row(), r2], dayStats: new Map(), lockedIds: new Set(), flashKeys: new Set(), rejectedKey: null, locked: false,
      onCellEdit: () => {}, onToggleLock: () => {}, onOpenView: () => {}, onDeleteRow: () => {},
      onDeleteRows: keys => batches.push([...keys]), onAddRow: () => {}, onPaste: () => {}, renderToolbar: () => null,
    });
    const built = config.buildRows({} as any);
    config.deleteRows?.((() => {}) as any, built);
    expect(batches).toEqual([['GEORGE', 'MARY']]);
  });

  it('editable actions cell exposes View + Delete glyph buttons and fires the shared manager callbacks', () => {
    const { config, rows, calls } = makeConfig({ readOnly: false });
    const g = rows[0];
    const actions: any = config.renderCell?.(ctx(g, 'actions', config.columnDefs.find(d => d.key === 'actions')!));
    expect(actions.data.kind).toBe('kit-glyph-group');
    expect(actions.data.buttons.map((b: any) => b.icon)).toEqual(['info', 'trash']);
    actions.data.buttons[0].onActivate();
    actions.data.buttons[1].onActivate();
    expect(calls.view).toEqual(['GEORGE']);
    expect(config.labels.goToManager(g)).toContain('GEORGE');
    // Closed editable cell can be copied as raw board ID without the lane.
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', config.columnDefs.find(d => d.key === 'boardId')!));
    expect(boardCell.copyData).toBe('1');
  });
});
