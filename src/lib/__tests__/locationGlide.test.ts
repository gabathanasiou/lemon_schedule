import { describe, it, expect } from 'vitest';
import type { Item } from '@glideapps/glide-data-grid';
import type { Project, ProjectLocation } from '../../types';
import {
  buildLocationRows,
  parseLocationsCSV,
  commitLocationsImport,
  commitLocationTypeChange,
  buildLocationAddressCell,
} from '../locationGlide';
import { locationGlideConfig } from '../locationGlideConfig';
import { filterGlideRows } from '../glideFilter';

const TYPES = [
  { key: 'set', label: 'Set' },
  { key: 'hospital', label: 'Hospital' },
];

function projectWith(locations: ProjectLocation[]): Project {
  return { id: 'p1', title: 'Test', locationTypes: TYPES, locations } as unknown as Project;
}

function actionLog() {
  const actions: any[] = [];
  return { actions, dispatch: (a: any) => actions.push(a) };
}

const fullLocation = (over: Partial<ProjectLocation> = {}): ProjectLocation => ({
  id: 'loc-1',
  name: 'Bailey House',
  type: 'set',
  address: '12 Main Street',
  place: 'Bailey House, London',
  lat: 51.5,
  lng: -0.12,
  notes: 'Gate code 221',
  ...over,
});

describe('locationGlide — rows, columns and edits (RM-433)', () => {
  it('exposes Notes and resolves blank names from address → place → pin', () => {
    const project = projectWith([
      fullLocation(),
      fullLocation({ id: 'loc-addr', name: '', address: '10 First St', place: '', lat: undefined, lng: undefined, notes: '' }),
      fullLocation({ id: 'loc-place', name: '', address: '', place: 'The Old Mill', lat: undefined, lng: undefined, notes: '' }),
      fullLocation({ id: 'loc-pin', name: '', address: '', place: '', lat: 51.1, lng: -0.2, notes: '' }),
    ]);
    const rows = buildLocationRows(project);
    expect(rows.map(r => r.name)).toEqual(['Bailey House', '10 First St', 'The Old Mill', '51.1, -0.2']);
    expect(rows[0].notes).toBe('Gate code 221');
    expect(rows[1].notes).toBe('');
    // Notes participates in the Glide row search (same expression as shell).
    const filtered = filterGlideRows(rows, 'Gate code 221', row =>
      locationGlideConfig.columnDefs
        .filter(c => c.key !== 'actions')
        .map(c => (c.kind === 'category' ? row.categoryLabel : String(row[c.key] ?? ''))),
    );
    expect(filtered.map(r => r.key)).toEqual(['loc-1']);
    const defs = locationGlideConfig.columnDefs;
    const notes = defs.find(d => d.key === 'notes');
    expect(notes?.label).toBe('Notes');
    expect(notes?.kind).toBeUndefined();
    const name = defs.find(d => d.key === 'name');
    expect(name?.kind).toBeUndefined(); // inline name remains editable
    expect(name?.identity).toBe(true);
  });

  it('edits notes and name inline, and drops place/pin when the address text is replaced', () => {
    const explicit = fullLocation({ name: 'Production HQ', place: '' });
    const row = buildLocationRows(projectWith([explicit]))[0];
    const project = projectWith([explicit]);

    const notes = actionLog();
    locationGlideConfig.commitEdit(notes.dispatch, row, 'notes', 'Call ahead', project);
    expect(notes.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { notes: 'Call ahead' } } },
    ]);

    const name = actionLog();
    locationGlideConfig.commitEdit(name.dispatch, row, 'name', 'Dinner Set', project);
    expect(name.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { name: 'Dinner Set' } } },
    ]);

    const address = actionLog();
    locationGlideConfig.commitEdit(address.dispatch, row, 'address', '30 New Road', project);
    const updates = address.actions[0].payload.updates;
    expect(updates.address).toBe('30 New Road');
    expect(updates).toHaveProperty('lat', undefined);
    expect(updates).toHaveProperty('lng', undefined);
    expect(updates).toHaveProperty('place', undefined);

    // Pasting the same address is not a replacement — keep its pin.
    const same = actionLog();
    locationGlideConfig.commitEdit(same.dispatch, row, 'address', '12 Main Street', project);
    expect(same.actions[0].payload.updates).toEqual({ address: '12 Main Street' });
  });

  it('clearing Name reverts to the suggestion, and rejects clearing when there is no fallback', () => {
    // A place label's leading segment wins over the street address
    // ("Bailey House, London" → "Bailey House").
    const placeProject = projectWith([
      fullLocation({ name: 'Production HQ', place: 'Bailey House, London' }),
    ]);
    const placeRow = buildLocationRows(placeProject)[0];
    const placeLog = actionLog();
    locationGlideConfig.commitEdit(placeLog.dispatch, placeRow, 'name', '   ', placeProject);
    expect(placeLog.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { name: 'Bailey House' } } },
    ]);

    // With no place, the street address is the suggestion.
    const project = projectWith([fullLocation({ name: 'Production HQ', place: '' })]);
    const row = buildLocationRows(project)[0];
    const log = actionLog();
    locationGlideConfig.commitEdit(log.dispatch, row, 'name', '   ', project);
    expect(log.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { name: '12 Main Street' } } },
    ]);

    const bareLocation = fullLocation({
      id: 'loc-bare', name: 'Only Name', address: '', place: '', lat: undefined, lng: undefined,
    });
    const bare = projectWith([bareLocation]);
    const bareRow = buildLocationRows(bare)[0];
    const rejected = actionLog();
    locationGlideConfig.commitEdit(rejected.dispatch, bareRow, 'name', '', bare);
    expect(rejected.actions).toEqual([]);
  });

  it('an automatic name follows an address edit; an explicit production name stays put', () => {
    const auto = projectWith([fullLocation({
      id: 'loc-auto', name: '', address: '10 First St', place: '', lat: undefined, lng: undefined,
    })]);
    const autoRow = buildLocationRows(auto)[0];
    expect(autoRow.name).toBe('10 First St');
    const log = actionLog();
    locationGlideConfig.commitEdit(log.dispatch, autoRow, 'address', '20 Second St', auto);
    const updates = log.actions[0].payload.updates;
    expect(updates).toMatchObject({ address: '20 Second St', name: '20 Second St' });
    expect(updates).toHaveProperty('lat', undefined);
    expect(updates).toHaveProperty('place', undefined);

    // A stored name equal to the suggestion is still automatic: both the
    // address-based suggestion and the place-segment suggestion ("Bailey
    // House, London" → "Bailey House").
    const storedAuto = projectWith([fullLocation({
      id: 'loc-auto2', name: '10 First St', address: '10 First St', place: '', lat: undefined, lng: undefined,
    })]);
    const storedRow = buildLocationRows(storedAuto)[0];
    const log2 = actionLog();
    locationGlideConfig.commitEdit(log2.dispatch, storedRow, 'address', '22 Third St', storedAuto);
    expect(log2.actions[0].payload.updates.name).toBe('22 Third St');

    const placeAuto = projectWith([fullLocation({
      id: 'loc-auto3', name: 'Bailey House', address: '12 Main Street', place: 'Bailey House, London',
    })]);
    const placeRow = buildLocationRows(placeAuto)[0];
    const logPlace = actionLog();
    locationGlideConfig.commitEdit(logPlace.dispatch, placeRow, 'address', '30 New Road', placeAuto);
    expect(logPlace.actions[0].payload.updates).toMatchObject({
      address: '30 New Road',
      name: '30 New Road',
    });
    expect(logPlace.actions[0].payload.updates).toHaveProperty('place', undefined);

    // An explicit custom name does not follow the address.
    const explicit = projectWith([fullLocation({ id: 'loc-exp', name: 'Production HQ', place: 'Bailey House, London' })]);
    const explicitRow = buildLocationRows(explicit)[0];
    const log3 = actionLog();
    locationGlideConfig.commitEdit(log3.dispatch, explicitRow, 'address', '30 New Road', explicit);
    expect(log3.actions[0].payload.updates.name).toBeUndefined();
  });

  it('pasted address follows an automatic name, while a pasted explicit name wins over the address', () => {
    const auto = projectWith([fullLocation({
      id: 'loc-auto', name: '', address: '10 First St', place: '', lat: undefined, lng: undefined,
    })]);
    const autoRows = buildLocationRows(auto);
    const autoPlan = locationGlideConfig.planPaste(
      [2, 0] as Item,
      [['55 Moved Ave']],
      autoRows,
      [{ key: 'actions' }, { key: 'name' }, { key: 'address' }],
      null,
      auto,
    );
    const log = actionLog();
    locationGlideConfig.commitPaste(log.dispatch, autoPlan, autoRows, auto);
    expect(log.actions.find(a => a.type === 'UPDATE_LOCATION').payload.updates).toMatchObject({
      address: '55 Moved Ave',
      name: '55 Moved Ave',
    });

    const explicit = projectWith([fullLocation({ name: 'Production HQ', place: '' })]);
    const explicitRows = buildLocationRows(explicit);
    const plan = locationGlideConfig.planPaste(
      [1, 0] as Item,
      [['Pasted Name', 'Set', '77 New Rd']],
      explicitRows,
      [{ key: 'actions' }, { key: 'name' }, { key: 'type' }, { key: 'address' }],
      null,
      explicit,
    );
    const log2 = actionLog();
    locationGlideConfig.commitPaste(log2.dispatch, plan, explicitRows, explicit);
    const updates = log2.actions.filter(a => a.type === 'UPDATE_LOCATION').map(a => a.payload.updates);
    expect(updates[0]).toEqual({ name: 'Pasted Name' });
    expect(updates[1]).toMatchObject({ address: '77 New Rd' });
    expect(updates[1].name).toBeUndefined();
  });

  it('pasting an empty Name reverts to the suggestion (never deletes) and rejects clearing without fallback', () => {
    const project = projectWith([fullLocation({ name: 'Production HQ', place: '' })]);
    const rows = buildLocationRows(project);
    const plan = locationGlideConfig.planPaste(
      [1, 0] as Item,
      [['']],
      rows,
      [{ key: 'actions' }, { key: 'name' }],
      null,
      project,
    );
    expect(plan.editRows).toEqual([{ row: 0, colKey: 'name', val: '' }]);
    const log = actionLog();
    locationGlideConfig.commitPaste(log.dispatch, plan, rows, project);
    expect(log.actions.filter(a => a.type === 'UPDATE_LOCATION')).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { name: '12 Main Street' } } },
    ]);
    expect(log.actions.some(a => a.type === 'DELETE_LOCATION')).toBe(false);

    const bare = projectWith([fullLocation({
      id: 'loc-bare', name: 'Only Name', address: '', place: '', lat: undefined, lng: undefined,
    })]);
    const bareRows = buildLocationRows(bare);
    const barePlan = locationGlideConfig.planPaste(
      [1, 0] as Item,
      [['']],
      bareRows,
      [{ key: 'actions' }, { key: 'name' }],
      null,
      bare,
    );
    const bareLog = actionLog();
    locationGlideConfig.commitPaste(bareLog.dispatch, barePlan, bareRows, bare);
    expect(bareLog.actions).toEqual([]);
  });

  it('createFromAddRow inherits the optional fifth active type, falling back to the first type', () => {
    const project = projectWith([]);

    const active = actionLog();
    (locationGlideConfig.createFromAddRow as any)(active.dispatch, 'name', 'Ward 9', project, 'hospital');
    expect(active.actions.map(a => a.type)).toEqual(['BATCH_START', 'ADD_LOCATION', 'BATCH_COMMIT']);
    const activeLoc = active.actions[1].payload.location;
    expect(activeLoc).toMatchObject({ type: 'hospital', name: 'Ward 9' });

    const fallback = actionLog();
    locationGlideConfig.createFromAddRow(fallback.dispatch, 'name', 'Backlot', project);
    expect(fallback.actions[1].payload.location).toMatchObject({ type: 'set', name: 'Backlot' });

    const unknown = actionLog();
    (locationGlideConfig.createFromAddRow as any)(unknown.dispatch, 'name', 'Backlot', project, 'missing');
    expect(unknown.actions[1].payload.location).toMatchObject({ type: 'set', name: 'Backlot' });

    const typed = actionLog();
    (locationGlideConfig.createFromAddRow as any)(typed.dispatch, 'type', 'Hospital', project, 'set');
    expect(typed.actions[1].payload.location).toMatchObject({ type: 'hospital', name: '' });

    const notes = actionLog();
    (locationGlideConfig.createFromAddRow as any)(notes.dispatch, 'notes', 'Use side door', project, 'hospital');
    expect(notes.actions[1].payload.location).toMatchObject({ type: 'hospital', notes: 'Use side door' });
  });

  it('paste includes Notes and clears stale pins when an address is pasted over a row', () => {
    const project = projectWith([fullLocation()]);
    const rows = buildLocationRows(project);
    const columns = [
      { key: 'actions' },
      { key: 'name' },
      { key: 'address' },
      { key: 'notes' },
    ];

    const plan = locationGlideConfig.planPaste(
      [2, 0] as Item,
      [['99 Relocated Ave']],
      rows,
      columns,
      null,
      project,
    );
    expect(plan.editRows).toEqual([{ row: 0, colKey: 'address', val: '99 Relocated Ave' }]);
    const log = actionLog();
    locationGlideConfig.commitPaste(log.dispatch, plan, rows, project);
    const update = log.actions.find(a => a.type === 'UPDATE_LOCATION');
    expect(update.payload.updates).toMatchObject({ address: '99 Relocated Ave' });
    expect(update.payload.updates).toHaveProperty('lat', undefined);
    expect(update.payload.updates).toHaveProperty('lng', undefined);
    expect(update.payload.updates).toHaveProperty('place', undefined);

    // Pasted new row carries notes through.
    const newPlan = locationGlideConfig.planPaste(
      [1, rows.length] as Item,
      [['Pasted Lot', 'Set', '5 Park Rd', 'Bring keys']],
      rows,
      [
        { key: 'actions' },
        { key: 'name' },
        { key: 'type' },
        { key: 'address' },
        { key: 'notes' },
      ],
      null,
      project,
    );
    expect(newPlan.newRows[0]).toMatchObject({
      categoryKey: 'set',
      values: { name: 'Pasted Lot', address: '5 Park Rd', notes: 'Bring keys' },
    });
    const log2 = actionLog();
    locationGlideConfig.commitPaste(log2.dispatch, newPlan, rows, project);
    const added = log2.actions.find(a => a.type === 'ADD_LOCATION');
    expect(added.payload.location).toMatchObject({
      type: 'set',
      name: 'Pasted Lot',
      address: '5 Park Rd',
      notes: 'Bring keys',
    });
  });

  it('Type uses the standard category editor (no custom renderCell) and commits existing/new types', () => {
    // No custom picker/menu cell: the shell wraps the category column in the
    // shared kitPickerCell chevron with the standard entity overlay editor.
    expect(locationGlideConfig.renderCell).toBeUndefined();
    const typeDef = locationGlideConfig.columnDefs.find(d => d.key === 'type')!;
    expect(typeDef.kind).toBe('category');
    expect(typeDef.allowFreeText).not.toBe(false);

    const project = projectWith([fullLocation()]);
    const row = buildLocationRows(project)[0];

    const existing = actionLog();
    locationGlideConfig.commitEdit(existing.dispatch, row, 'type', 'Hospital', project);
    expect(existing.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { type: 'hospital' } } },
    ]);

    const fresh = actionLog();
    locationGlideConfig.commitEdit(fresh.dispatch, row, 'type', 'ZZZ New Type', project);
    expect(fresh.actions).toEqual([
      { type: 'BATCH_START' },
      { type: 'ADD_LOCATION_TYPE', payload: { type: { key: 'zzznewtype', label: 'ZZZ New Type' } } },
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { type: 'zzznewtype' } } },
      { type: 'BATCH_COMMIT' },
    ]);
  });

  it('Type change mapping creates new types only when needed and skips unchanged labels', () => {
    const project = projectWith([]);
    const same = actionLog();
    expect(commitLocationTypeChange(same.dispatch, 'loc-1', 'set', 'Set', project)).toBe(false);
    expect(same.actions).toEqual([]);

    const existing = actionLog();
    expect(commitLocationTypeChange(existing.dispatch, 'loc-1', 'set', 'Hospital', project)).toBe(true);
    expect(existing.actions).toEqual([
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { type: 'hospital' } } },
    ]);

    const fresh = actionLog();
    expect(commitLocationTypeChange(fresh.dispatch, 'loc-1', 'set', 'ZZZ New Type', project)).toBe(true);
    expect(fresh.actions).toEqual([
      { type: 'BATCH_START' },
      { type: 'ADD_LOCATION_TYPE', payload: { type: { key: 'zzznewtype', label: 'ZZZ New Type' } } },
      { type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates: { type: 'zzznewtype' } } },
      { type: 'BATCH_COMMIT' },
    ]);
  });

  it('address cell carries inline text plus ONE map-pin lane, with locked/read-only guards', () => {
    const calls: string[] = [];
    const cell: any = buildLocationAddressCell({
      raw: '12 Main Street',
      labelBase: 'Bailey House',
      readOnly: false,
      locked: false,
      onPin: () => calls.push('pin'),
    });
    expect(cell.data.kind).toBe('kit-action-field');
    expect(cell.data.value).toBe('12 Main Street');
    expect(cell.readonly).toBe(false);
    expect(cell.allowOverlay).toBe(true);
    expect(cell.data.actions.map((a: any) => a.icon)).toEqual(['pin']);
    expect(cell.data.actions[0].label).toBe('Find Bailey House on map');
    expect(cell.glideActionLabel).toBe('Find Bailey House on map');
    cell.data.actions[0].onActivate();
    expect(calls).toEqual(['pin']);

    // Read-only (kbLocked) keeps the pin lane live but disables text editing;
    // truly locked hides the lane.
    const readOnly: any = buildLocationAddressCell({
      raw: '12 Main Street', labelBase: 'Bailey House', readOnly: true, locked: false,
      onPin: () => {},
    });
    expect(readOnly.readonly).toBe(true);
    expect(readOnly.allowOverlay).toBe(false);
    expect(readOnly.data.actions.map((a: any) => a.icon)).toEqual(['pin']);
    const locked: any = buildLocationAddressCell({
      raw: '12 Main Street', labelBase: 'Bailey House', readOnly: true, locked: true,
      onPin: () => {},
    });
    expect(locked.readonly).toBe(true);
    expect(locked.data.actions).toEqual([]);
  });

  it('keeps the CSV schema six columns and clears pins when an import replaces an address', async () => {
    const file = {
      text: async () => 'Name,Type,Address,Contact,Phone,Email\nBailey House,Set,99 New Rd,,555-0001,',
    } as unknown as File;
    const parsed = await parseLocationsCSV(file, TYPES);
    expect(parsed.rows).toEqual([{
      typeLabel: 'Set',
      name: 'Bailey House',
      address: '99 New Rd',
      contactName: '',
      phone: '555-0001',
      email: '',
    }]);
    expect(Object.keys(parsed.rows[0]).sort()).toEqual(
      ['address', 'contactName', 'email', 'name', 'phone', 'typeLabel'],
    );

    const project = projectWith([fullLocation()]);
    const log = actionLog();
    const result = commitLocationsImport(log.dispatch, {
      rows: parsed.rows,
      newTypes: [],
      skipped: 0,
    }, project);
    expect(result).toEqual({ added: 0, updated: 1 });
    const update = log.actions.find(a => a.type === 'UPDATE_LOCATION');
    expect(update.payload.updates.address).toBe('99 New Rd');
    expect(update.payload.updates).toHaveProperty('lat', undefined);
    expect(update.payload.updates).toHaveProperty('lng', undefined);
    expect(update.payload.updates).toHaveProperty('place', undefined);
    // CSV stays contact-only — notes never ride the import/export schema.
    expect(update.payload.updates).not.toHaveProperty('notes');
  });
});
