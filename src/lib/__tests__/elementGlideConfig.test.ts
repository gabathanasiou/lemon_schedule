import { describe, expect, it } from 'vitest';
import {
  ELEMENT_COLUMN_LABELS,
  ELEMENT_GLIDE_ACTIONS_KEY,
  ELEMENT_GLIDE_BOARD_ID_KEY,
  ELEMENT_GLIDE_FINISH_KEY,
  ELEMENT_GLIDE_FLASH_BG,
  ELEMENT_GLIDE_LOCK_KEY,
  ELEMENT_GLIDE_NAME_KEY,
  ELEMENT_GLIDE_OCC_KEY,
  ELEMENT_GLIDE_SELECTED_BG,
  ELEMENT_GLIDE_START_KEY,
  ELEMENT_GLIDE_TOTAL_DAYS_KEY,
  ELEMENT_GLIDE_WIDTHS,
  buildElementGlideBuiltinPresets,
  buildElementGlideColumnDefs,
  buildElementGlideConfig,
  buildElementGlideCopyColumns,
  buildElementGlideNamedViews,
  elementGlideDefaultPresetId,
  buildElementGlideRows,
  elementDayTypeColumnLabel,
  elementGlideDayKey,
  elementGlideDefaultColumnKeys,
  elementGlideDisplayValue,
  elementGlideNamedPresetId,
  isElementGlideComputedKey,
  isElementGlideEditableKey,
  isElementGlideSyntheticKey,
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

describe('Element Manager Glide columns (roadmap 434)', () => {
  it('defaults to Board ID, Lock, Name, Scenes, Work Days, Total Days, Start, Finish; hides cast Details + other day stats', () => {
    const defs = buildElementGlideColumnDefs('cast', DAY_TYPES);
    const byKey = new Map(defs.map(d => [d.key, d]));
    expect(defs[0].key).toBe(ELEMENT_GLIDE_ACTIONS_KEY);
    expect(byKey.get(ELEMENT_GLIDE_BOARD_ID_KEY)).toMatchObject({ label: 'Board ID', identity: true, priority: 1, width: ELEMENT_GLIDE_WIDTHS.boardId });
    expect(byKey.get(ELEMENT_GLIDE_LOCK_KEY)).toMatchObject({
      label: 'Lock',
      locked: true,
      kind: 'computed',
      width: ELEMENT_GLIDE_WIDTHS.lock,
    });
    expect(byKey.get(ELEMENT_GLIDE_LOCK_KEY)?.description).toContain('Auto-ID');
    expect(byKey.get(ELEMENT_GLIDE_NAME_KEY)).toMatchObject({ label: 'Name', priority: 1, width: ELEMENT_GLIDE_WIDTHS.name });
    expect(ELEMENT_GLIDE_WIDTHS.boardId).toBeLessThan(90);
    expect(ELEMENT_GLIDE_WIDTHS.name).toBeLessThan(220);
    expect(byKey.get(ELEMENT_GLIDE_OCC_KEY)).toMatchObject({ label: 'Scenes' });
    expect(byKey.get(ELEMENT_GLIDE_START_KEY)).toMatchObject({ label: 'Start' });
    expect(byKey.get(ELEMENT_GLIDE_FINISH_KEY)).toMatchObject({ label: 'Finish' });
    expect(byKey.get(elementGlideDayKey('work'))).toMatchObject({ label: 'Work Days', defaultVisible: true });
    expect(byKey.get(elementGlideDayKey('hold'))?.defaultVisible).toBe(false);
    expect(byKey.get(ELEMENT_GLIDE_TOTAL_DAYS_KEY)?.defaultVisible).not.toBe(false);
    expect(byKey.get('performer')?.defaultVisible).toBe(false);
    expect(byKey.get('performer')?.label).toBe('Artiste');
    expect(byKey.get('performer')?.group).toBe('Booking details');
    // Default visible order (locked Board ID + Lock are always shown leading).
    const visible = defs.filter(d => d.key !== ELEMENT_GLIDE_ACTIONS_KEY && (d.locked || d.defaultVisible !== false));
    expect(visible.map(d => d.key)).toEqual([
      ELEMENT_GLIDE_BOARD_ID_KEY, ELEMENT_GLIDE_LOCK_KEY, ELEMENT_GLIDE_NAME_KEY, ELEMENT_GLIDE_OCC_KEY,
      elementGlideDayKey('work'), ELEMENT_GLIDE_TOTAL_DAYS_KEY, ELEMENT_GLIDE_START_KEY, ELEMENT_GLIDE_FINISH_KEY,
    ]);
    expect(elementGlideDefaultColumnKeys(DAY_TYPES)).toEqual(visible.map(d => d.key));
    expect(elementDayTypeColumnLabel({ key: 'hold', label: 'Hold' })).toBe('Hold');
    expect(ELEMENT_COLUMN_LABELS.workDays).toBe('Work Days');
    expect(isElementGlideSyntheticKey(ELEMENT_GLIDE_LOCK_KEY)).toBe(true);
    expect(isElementGlideSyntheticKey(ELEMENT_GLIDE_BOARD_ID_KEY)).toBe(false);
  });

  it('offers Summary, Booking details (cast only) and Day counts named views with locked leading keys', () => {
    const castViews = buildElementGlideNamedViews('cast', DAY_TYPES);
    expect(castViews.map(v => v.name)).toEqual(['Summary', 'Booking details', 'Day counts']);
    expect(castViews[0].keys).toEqual(elementGlideDefaultColumnKeys(DAY_TYPES));
    expect(castViews[1].keys).toEqual([
      'boardId', 'idLock', 'name', 'performer', 'phone', 'email', 'agent', 'agentPhone', 'agentEmail', 'address', 'rate', 'per', 'notes',
    ]);
    expect(castViews[2].keys).toEqual(['boardId', 'idLock', 'name', 'totalDays', 'day_work', 'day_hold', 'day_travel']);
    expect(buildElementGlideNamedViews('props', DAY_TYPES).map(v => v.name)).toEqual(['Summary', 'Day counts']);
    expect(elementGlideNamedPresetId('booking-details')).toBe('element-named-booking-details');
  });

  it('projects named views onto the shared built-in preset contract and default Summary only when columns start hidden', () => {
    const builtins = buildElementGlideBuiltinPresets('cast', DAY_TYPES);
    expect(builtins.map(p => ({ id: p.id, name: p.name }))).toEqual([
      { id: 'element-named-summary', name: 'Summary' },
      { id: 'element-named-booking-details', name: 'Booking details' },
      { id: 'element-named-day-counts', name: 'Day counts' },
    ]);
    expect(builtins[0].keys).toEqual(buildElementGlideNamedViews('cast', DAY_TYPES)[0].keys);
    expect(buildElementGlideBuiltinPresets('props', DAY_TYPES).map(p => p.id))
      .toEqual(['element-named-summary', 'element-named-day-counts']);
    // Cast booking details + non-work day counts are hidden by default -> Summary leads.
    expect(elementGlideDefaultPresetId(buildElementGlideColumnDefs('cast', DAY_TYPES))).toBe('element-named-summary');
    // With only the work day type and no cast-only fields, All equals Summary.
    expect(elementGlideDefaultPresetId(buildElementGlideColumnDefs('props', [{ key: 'work', label: 'Work' }])))
      .toBeNull();
    // Built-in presets are synthesized through the shared shell config.
    const config = buildElementGlideConfig({
      category: 'cast', categoryLabel: 'Cast', dayTypes: DAY_TYPES,
      columnDefs: buildElementGlideColumnDefs('cast', DAY_TYPES),
      rows: [], dayStats: new Map(), lockedIds: new Set(), flashKeys: new Set(), rejectedKey: null, locked: false,
      onCellEdit: () => {}, onToggleLock: () => {}, onOpenView: () => {}, onDeleteRow: () => {},
      onAddRow: () => {}, onPaste: () => {}, renderToolbar: () => null,
    });
    expect(config.builtinPresets?.map(p => p.id)).toEqual(builtins.map(p => p.id));
    expect(config.defaultPresetId).toBe('element-named-summary');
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
    expect(isElementGlideEditableKey(ELEMENT_GLIDE_LOCK_KEY)).toBe(false);
    expect(isElementGlideEditableKey('performer')).toBe(true);
  });

  it('orders priorities by essentiality (ID/Lock/Name → Scenes/work → dates → remaining stats/details)', () => {
    const castDefs = buildElementGlideColumnDefs('cast', DAY_TYPES);
    const priority = (key: string) => castDefs.find(d => d.key === key)?.priority;
    expect(priority(ELEMENT_GLIDE_BOARD_ID_KEY)).toBe(1);
    expect(priority(ELEMENT_GLIDE_LOCK_KEY)).toBe(1);
    expect(priority(ELEMENT_GLIDE_NAME_KEY)).toBe(1);
    expect(priority(ELEMENT_GLIDE_OCC_KEY)).toBe(2);
    expect(priority(elementGlideDayKey('work'))).toBe(2);
    expect(priority(ELEMENT_GLIDE_START_KEY)).toBe(3);
    expect(priority(ELEMENT_GLIDE_FINISH_KEY)).toBe(3);
    expect(priority(ELEMENT_GLIDE_TOTAL_DAYS_KEY)).toBe(3);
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
    expect(built[ELEMENT_GLIDE_BOARD_ID_KEY]).toBe('1');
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
    expect(elementGlideDisplayValue(ELEMENT_GLIDE_TOTAL_DAYS_KEY, '7')).toBe('7');
  });

  it('projects whole-table copy over data columns only (Lock and Delete lanes skipped)', () => {
    const defs = buildElementGlideColumnDefs('cast', DAY_TYPES);
    const visible = ['boardId', 'idLock', 'name', 'occ', 'day_work', 'totalDays', 'startDate', 'finishDate'];
    const ordered = defs.filter(d => d.key !== 'actions').map(d => d.key);
    const copy = buildElementGlideCopyColumns(defs, visible, ordered);
    expect(copy.view.map(c => c.key)).toEqual(['boardId', 'name', 'occ', 'day_work', 'totalDays', 'startDate', 'finishDate']);
    expect(copy.view.map(c => c.label)).toEqual(['Board ID', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);
    expect(copy.view.some(c => c.label === 'Artiste' || c.label === 'Lock')).toBe(false);
    expect(copy.all.some(c => c.label === 'Artiste')).toBe(true);
    expect(copy.all.some(c => c.key === ELEMENT_GLIDE_LOCK_KEY || c.key === ELEMENT_GLIDE_ACTIONS_KEY)).toBe(false);
    expect(copy.all.map(c => c.key)).toEqual([
      'boardId', 'name', 'performer', 'phone', 'email', 'agent', 'agentPhone', 'agentEmail', 'address', 'rate', 'per', 'notes',
      'occ', 'day_work', 'day_hold', 'day_travel', 'totalDays', 'startDate', 'finishDate',
    ]);
  });
});

describe('Element Manager Glide config cells + read-only', () => {
  function makeConfig(opts: { readOnly?: boolean; lockedIds?: Set<string>; rejectedKey?: string | null; selectedRowKey?: string | null } = {}) {
    const r = row();
    const dayTypes = DAY_TYPES as any;
    const rows = [r];
    const stats = new Map<string, ElementDayStats>([['GEORGE', { startDate: '2026-08-03', finishDate: '2026-08-09', workDays: 5, totalDays: 6, statusCounts: {} }]]);
    const calls = { edit: [] as any[], lock: [] as string[], view: [] as string[], del: [] as string[], add: 0 };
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
      selectedRowKey: opts.selectedRowKey ?? null,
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
  const ctx = (
    rowData: any,
    colKey: string,
    colDef: any,
    readOnly = false,
    extra: { locked?: boolean; kbLocked?: boolean; rowHovered?: boolean; rowSelected?: boolean; rowActive?: boolean; hovered?: boolean } = {},
  ) => {
    const locked = extra.locked ?? readOnly;
    const kbLocked = extra.kbLocked ?? false;
    const rowHovered = extra.rowHovered ?? false;
    const rowSelected = extra.rowSelected ?? false;
    return {
      row: rowData, rowIndex: 0, colDef, colKey, colIndex: 0, project: {} as any,
      readOnly: locked || kbLocked, locked, kbLocked,
      hovered: extra.hovered ?? false,
      rowHovered, rowSelected, rowActive: extra.rowActive ?? (rowHovered || rowSelected),
    };
  };

  it('renders computed day stats as calculated, Board ID as plain editable text and Lock as its own glyph column', () => {
    const { config, rows, calls } = makeConfig();
    const defs = config.columnDefs;
    const g = rows[0];
    expect(config.rowMarkers).toBe(false);
    const occCell: any = config.renderCell?.(ctx(g, 'occ', defs.find(d => d.key === 'occ')!));
    expect(occCell.readonly).toBe(true);
    expect(occCell.allowOverlay).toBe(false);
    expect(occCell.glideRole).toBe('calculated');
    expect(occCell.displayData).toBe('4');

    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!));
    expect(boardCell.data).toBe('1');
    expect(boardCell.readonly).toBe(false);
    expect(boardCell.allowOverlay).toBe(true);
    expect(boardCell.copyData).toBeUndefined();

    const lockCell: any = config.renderCell?.(ctx(g, 'idLock', defs.find(d => d.key === 'idLock')!));
    expect(lockCell.data.kind).toBe('kit-glyph');
    expect(lockCell.data.icon).toBe('lock');
    expect(lockCell.data.tone).toBe('accent');
    expect(lockCell.data.label).toContain('Unlock Board ID GEORGE');
    expect(lockCell.data.label).toContain('Auto-ID skips this ID');
    lockCell.data.onActivate();
    expect(calls.lock).toEqual(['GEORGE']);
    // Lock column is not copied as data.
    expect(buildElementGlideCopyColumns(defs, ['boardId', 'idLock', 'name'], ['boardId', 'idLock', 'name']).all.map(c => c.key)).toEqual(['boardId', 'name']);
  });

  it('renders the Name info lane only when the row is hovered, selected or active; read-only activation stays live', () => {
    const { config, rows, calls } = makeConfig();
    const defs = config.columnDefs;
    const g = rows[0];
    const nameDef = defs.find(d => d.key === 'name')!;
    const resting: any = config.renderCell?.(ctx(g, 'name', nameDef));
    expect(resting.data.kind).toBe('kit-action-field');
    expect(resting.data.action).toBeUndefined();
    expect(resting.copyData).toBe('GEORGE');
    expect(resting.data.value).toBe('GEORGE');

    const hovered: any = config.renderCell?.(ctx(g, 'name', nameDef, false, { rowHovered: true }));
    expect(hovered.data.action.icon).toBe('info');
    expect(hovered.data.action.label).toBe('View GEORGE');
    hovered.data.action.onActivate();
    expect(calls.view).toEqual(['GEORGE']);

    const selected: any = config.renderCell?.(ctx(g, 'name', nameDef, false, { rowSelected: true }));
    expect(selected.data.action.label).toBe('View GEORGE');
    const active: any = config.renderCell?.(ctx(g, 'name', nameDef, false, { rowActive: true }));
    expect(active.data.action.label).toBe('View GEORGE');

    // Read-only: glyph reveals on the selected row and View still activates.
    const readOnlySelected: any = config.renderCell?.(ctx(g, 'name', nameDef, true, { rowSelected: true }));
    expect(readOnlySelected.readonly).toBe(true);
    expect(typeof readOnlySelected.data.action.onActivate).toBe('function');
    readOnlySelected.data.action.onActivate();
    expect(calls.view).toEqual(['GEORGE', 'GEORGE']);
    const readOnlyRest: any = config.renderCell?.(ctx(g, 'name', nameDef, true));
    expect(readOnlyRest.data.action).toBeUndefined();
  });

  it('lock glyph toggles, unlocked is neutral, rejected Board ID cell paints red and selected rows keep a persistent tint', () => {
    const r = row();
    const dayTypes = DAY_TYPES as any;
    const locked: string[] = [];
    const config = buildElementGlideConfig({
      category: 'cast', categoryLabel: 'Cast', dayTypes,
      columnDefs: buildElementGlideColumnDefs('cast', dayTypes),
      rows: [r], dayStats: new Map(), lockedIds: new Set(), flashKeys: new Set(), rejectedKey: r.key, selectedRowKey: r.key, locked: false,
      onCellEdit: () => {}, onToggleLock: key => locked.push(key), onOpenView: () => {}, onDeleteRow: () => {},
      onAddRow: () => {}, onPaste: () => {}, renderToolbar: () => null,
    });
    const g = config.buildRows({} as any)[0];
    const lockCell: any = config.renderCell?.(ctx(g, 'idLock', config.columnDefs.find(d => d.key === 'idLock')!));
    expect(lockCell.data.icon).toBe('unlock');
    expect(lockCell.data.tone).toBe('neutral');
    expect(lockCell.data.label).toContain('skip this ID during Auto-ID');
    lockCell.data.onActivate();
    expect(locked).toEqual(['GEORGE']);
    // Rejected Board ID cell is red; other cells on the selected row keep the persistent tint.
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', config.columnDefs.find(d => d.key === 'boardId')!));
    expect(boardCell.themeOverride?.bgCell).toBe(ELEMENT_GLIDE_FLASH_BG);
    const nameCell: any = config.renderCell?.(ctx(g, 'name', config.columnDefs.find(d => d.key === 'name')!));
    expect(nameCell.themeOverride?.bgCell).toBe(ELEMENT_GLIDE_SELECTED_BG);
    const occCell: any = config.renderCell?.(ctx(g, 'occ', config.columnDefs.find(d => d.key === 'occ')!));
    expect(occCell.themeOverride?.bgCell).toBe(ELEMENT_GLIDE_SELECTED_BG);
  });

  it('search flash overrides the selected tint while live, then the selected row tint remains', () => {
    const r = row();
    const dayTypes = DAY_TYPES as any;
    const visual = { flashKeys: new Set([r.key]), rejectedKey: null, lockedIds: new Set<string>(), selectedRowKey: r.key };
    const config = buildElementGlideConfig({
      category: 'cast', categoryLabel: 'Cast', dayTypes,
      columnDefs: buildElementGlideColumnDefs('cast', dayTypes),
      rows: [r], dayStats: new Map(), lockedIds: new Set(), flashKeys: new Set(), rejectedKey: null,
      getVisualState: () => visual, locked: false,
      onCellEdit: () => {}, onToggleLock: () => {}, onOpenView: () => {}, onDeleteRow: () => {},
      onAddRow: () => {}, onPaste: () => {}, renderToolbar: () => null,
    });
    const g = config.buildRows({} as any)[0];
    const nameDef = config.columnDefs.find(d => d.key === 'name')!;
    expect((config.renderCell?.(ctx(g, 'name', nameDef)) as any).themeOverride?.bgCell).toBe(ELEMENT_GLIDE_FLASH_BG);
    visual.flashKeys = new Set();
    expect((config.renderCell?.(ctx(g, 'name', nameDef)) as any).themeOverride?.bgCell).toBe(ELEMENT_GLIDE_SELECTED_BG);
  });

  it('read-only locks edits, keeps lock state inert, hides Delete and keeps the selected-row View action live', () => {
    const { config, rows } = makeConfig({ readOnly: true });
    const g = rows[0];
    const defs = config.columnDefs;
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!, true));
    expect(boardCell.readonly).toBe(true);
    expect(boardCell.allowOverlay).toBe(false);
    const lockCell: any = config.renderCell?.(ctx(g, 'idLock', defs.find(d => d.key === 'idLock')!, true));
    expect(lockCell.readonly).toBe(true);
    expect(lockCell.allowOverlay).toBe(false);
    expect(lockCell.data.onActivate).toBeUndefined();
    const actions: any = config.renderCell?.(ctx(g, 'actions', defs.find(d => d.key === 'actions')!, true));
    expect(actions.readonly).toBe(true);
    expect(actions.allowOverlay).toBe(false);
    expect(actions.data?.kind).toBeUndefined();
    const nameCell: any = config.renderCell?.(ctx(g, 'name', defs.find(d => d.key === 'name')!, true, { rowSelected: true }));
    expect(nameCell.readonly).toBe(true);
    expect(nameCell.allowOverlay).toBe(false);
    expect(typeof nameCell.data.action.onActivate).toBe('function');
    // Config write entry points are inert while locked.
    config.commitEdit(() => {}, g, 'name', 'NEW', {} as any);
    config.deleteRow(() => {}, g);
    config.createFromAddRow(() => {}, 'boardId', '', {} as any);
  });

  it('kbLocked (iPad keyboard off) disables text overlays but keeps lock, Delete and revealed View live', () => {
    const { config, rows, calls } = makeConfig({ readOnly: false });
    const g = rows[0];
    const defs = config.columnDefs;
    const boardCell: any = config.renderCell?.(ctx(g, 'boardId', defs.find(d => d.key === 'boardId')!, false, { kbLocked: true }));
    expect(boardCell.readonly).toBe(true);
    expect(boardCell.allowOverlay).toBe(false);
    const lockCell: any = config.renderCell?.(ctx(g, 'idLock', defs.find(d => d.key === 'idLock')!, false, { kbLocked: true }));
    expect(typeof lockCell.data.onActivate).toBe('function');
    lockCell.data.onActivate();
    expect(calls.lock).toEqual(['GEORGE']);
    const nameCell: any = config.renderCell?.(ctx(g, 'name', defs.find(d => d.key === 'name')!, false, { kbLocked: true, rowSelected: true }));
    expect(nameCell.readonly).toBe(true);
    expect(nameCell.allowOverlay).toBe(false);
    nameCell.data.action.onActivate();
    expect(calls.view).toEqual(['GEORGE']);
    const actions: any = config.renderCell?.(ctx(g, 'actions', defs.find(d => d.key === 'actions')!, false, { kbLocked: true }));
    expect(actions.data.kind).toBe('kit-glyph');
    expect(actions.data.icon).toBe('trash');
    actions.data.onActivate();
    expect(calls.del).toEqual(['GEORGE']);
  });

  it('delete action is quiet at rest, danger on hover, and Copy skips synthetic columns', () => {
    const { config, rows } = makeConfig({ readOnly: false });
    const g = rows[0];
    const actionsDef = config.columnDefs.find(d => d.key === 'actions')!;
    const actions: any = config.renderCell?.(ctx(g, 'actions', actionsDef));
    expect(actions.data.kind).toBe('kit-glyph');
    expect(actions.data.label).toBe('Delete GEORGE');
    expect(actions.data.tone).toBe('neutral');
    const hoverActions: any = config.renderCell?.(ctx(g, 'actions', actionsDef, false, { hovered: true }));
    expect(hoverActions.data.tone).toBe('danger');
    expect(config.canRangeFill?.('boardId')).toBe(false);
    expect(config.canRangeFill?.('idLock')).toBe(false);
    expect(config.canRangeFill?.('performer')).toBe(true);
  });
});
