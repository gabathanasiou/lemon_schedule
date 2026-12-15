import type { Item } from '@glideapps/glide-data-grid';
import type { Project, ProjectLocation } from '../types';
import { generateUUID } from './utils';
import type { PasteColumn, PasteRange } from './glidePaste';
import {
  buildCategoryPastePlan,
  type GlideRow,
  type GlideCategory,
  type GlidePastePlan,
  type GlideCsvImport,
  type GlideShellConfig,
} from './glideShell';
import { resolveTypeKey, isAutomaticLocationName, suggestedLocationName } from './locations';
import {
  parseLocationsCSV,
  commitLocationsImport,
  exportLocationsCSV,
  buildLocationRows,
  resolveLocationTypeChange,
  commitLocationTypeChange,
  type LocationCsvImportResult,
} from './locationGlide';

const locationTypesOf = (project: Project): GlideCategory[] => (project.locationTypes || []).map(t => ({ key: t.key, label: t.label }));

/** Builds the field patch for one non-type edit against the current record
 *  (so pasted name+address cells on one row compose in order). Returns null
 *  when the edit is rejected (e.g. clearing a name with no fallback).
 *  - Replacing the address without the picker drops the old place/pin; an
 *    automatic name follows the new address.
 *  - Clearing Name reverts to the suggestion; with no fallback it is rejected. */
function buildLocationEditUpdates(
  existing: ProjectLocation | undefined,
  row: GlideRow,
  colKey: string,
  newVal: string,
): Partial<ProjectLocation> | null {
  const updates: Partial<ProjectLocation> = {};
  if (colKey === 'name') {
    const trimmed = newVal.trim();
    if (!trimmed) {
      const suggestion = suggestedLocationName(
        existing?.address ?? row.address,
        existing?.place,
        existing?.lat,
        existing?.lng,
      );
      if (!suggestion) return null;
      updates.name = suggestion;
    } else {
      updates.name = trimmed;
    }
    return updates;
  }
  if (colKey === 'address') {
    const prevAddress = existing?.address ?? row.address ?? '';
    updates.address = newVal;
    if (prevAddress.trim() !== newVal.trim()) {
      updates.lat = undefined;
      updates.lng = undefined;
      updates.place = undefined;
      const isAuto = existing
        ? isAutomaticLocationName(existing)
        : isAutomaticLocationName({ name: row.name, address: row.address });
      if (isAuto) {
        const suggestion = suggestedLocationName(newVal || undefined);
        if (suggestion) updates.name = suggestion;
      }
    }
    return updates;
  }
  (updates as any)[colKey] = newVal;
  return updates;
}

/** Patches one location's field, or moves it to another type. */
function commitLocationEdit(dispatch: (action: any) => void, row: GlideRow, colKey: string, newVal: string, project: Project) {
  const existing = (project.locations || []).find(l => l.id === row.key);
  if (colKey === 'type') {
    commitLocationTypeChange(dispatch, row.key, existing?.type ?? row.categoryKey, newVal, project);
    return;
  }
  // Normalize a nullish clear payload to '' so clearing Name always reaches
  // the suggestion fallback (never deletes or throws).
  const updates = buildLocationEditUpdates(existing, row, colKey, newVal ?? '');
  if (!updates) return;
  dispatch({ type: 'UPDATE_LOCATION', payload: { id: row.key, updates } });
}

/** Creates a new location from the add-row cell. The optional fifth argument is
 *  the active manager type (so Add inherits the sidebar's type); when omitted or
 *  unknown the first type is the fallback. */
function createLocationFromAddRow(
  dispatch: (action: any) => void,
  colKey: string,
  val: string,
  project: Project,
  categoryKey?: string,
) {
  const types = locationTypesOf(project);
  let typeKey: string | null = null;
  let newTypeLabel = '';
  if (colKey === 'type') {
    typeKey = resolveTypeKey(val, types);
    newTypeLabel = val.trim();
  } else {
    const active = categoryKey ? types.find(t => t.key === categoryKey)?.key : undefined;
    typeKey = active || types[0]?.key || null;
  }
  if (!typeKey) return;
  dispatch({ type: 'BATCH_START' });
  if (!types.some(t => t.key === typeKey)) {
    dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: { key: typeKey, label: newTypeLabel || typeKey } } });
  }
  const location: ProjectLocation = {
    id: generateUUID(),
    type: typeKey,
    name: colKey === 'name' ? val : '',
  };
  if (colKey === 'address') location.address = val;
  if (colKey === 'contactName') location.contactName = val;
  if (colKey === 'phone') location.phone = val;
  if (colKey === 'email') location.email = val;
  if (colKey === 'notes') location.notes = val;
  dispatch({ type: 'ADD_LOCATION', payload: { location } });
  dispatch({ type: 'BATCH_COMMIT' });
}

function planLocationPaste(
  target: Item,
  values: readonly (readonly string[])[],
  rows: GlideRow[],
  columns: PasteColumn[],
  selection: PasteRange | null | undefined,
  project: Project,
): GlidePastePlan {
  const types = locationTypesOf(project);
  return buildCategoryPastePlan(target, values, rows, columns, selection, raw => ({
    categoryKey: resolveTypeKey(raw.type || '', types),
    categoryLabel: (raw.type || '').trim(),
    values: { name: (raw.name || '').trim(), address: raw.address || '', contactName: raw.contactName || '', phone: raw.phone || '', email: raw.email || '', notes: raw.notes || '' },
  }));
}

/** Commits a pasted plan in one batch: types are created, locations added, cells patched. */
function commitLocationPaste(dispatch: (action: any) => void, plan: GlidePastePlan, rows: GlideRow[], project: Project) {
  const newRows = plan.newRows.filter(nr => nr.categoryKey);
  if (plan.editRows.length === 0 && newRows.length === 0) return;
  // Working copy so multiple pasted cells on one row compose (a pasted Name
  // survives a pasted Address; an automatic name follows the new address).
  // Compute the valid edits BEFORE opening a batch so an all-rejected clear
  // (e.g. empty Name with no fallback) creates no no-op undo entry.
  const working = new Map<string, ProjectLocation>();
  for (const l of project.locations || []) working.set(l.id, l);
  const editOps: (() => void)[] = [];
  const types = locationTypesOf(project);
  for (const e of plan.editRows) {
    const r = rows[e.row];
    if (!r) continue;
    const current = working.get(r.key);
    if (e.colKey === 'type') {
      const currentType = current?.type ?? r.categoryKey;
      if (resolveLocationTypeChange(e.val, currentType, types)) {
        editOps.push(() => commitLocationTypeChange(dispatch, r.key, currentType, e.val, project));
      }
      continue;
    }
    const updates = buildLocationEditUpdates(current, r, e.colKey, e.val ?? '');
    if (!updates) continue;
    if (current) working.set(r.key, { ...current, ...updates });
    editOps.push(() => dispatch({ type: 'UPDATE_LOCATION', payload: { id: r.key, updates } }));
  }
  if (newRows.length === 0 && editOps.length === 0) return;
  dispatch({ type: 'BATCH_START' });
  const newTypeKeys = new Set<string>();
  for (const nr of newRows) {
    if (!types.some(t => t.key === nr.categoryKey) && !newTypeKeys.has(nr.categoryKey!)) {
      newTypeKeys.add(nr.categoryKey!);
      dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: { key: nr.categoryKey, label: nr.categoryLabel || nr.categoryKey } } });
    }
  }
  for (const nr of newRows) {
    const location: ProjectLocation = {
      id: generateUUID(),
      name: nr.values.name,
      type: nr.categoryKey!,
    };
    if (nr.values.address) location.address = nr.values.address;
    if (nr.values.contactName) location.contactName = nr.values.contactName;
    if (nr.values.phone) location.phone = nr.values.phone;
    if (nr.values.email) location.email = nr.values.email;
    if (nr.values.notes) location.notes = nr.values.notes;
    dispatch({ type: 'ADD_LOCATION', payload: { location } });
  }
  for (const op of editOps) op();
  dispatch({ type: 'BATCH_COMMIT' });
}

function deleteLocationRow(dispatch: (action: any) => void, row: GlideRow) {
  dispatch({ type: 'DELETE_LOCATION', payload: row.key });
}

export const locationGlideConfig: GlideShellConfig = {
  widthStorageKey: 'locations',
  presenceScope: 'locations-glide',
  configurableColumns: true,
  followPlace: { tab: 'production', sub: 'locations', mode: 'glide' },
  columnDefs: [
    { key: 'actions', label: '', width: 36 },
    { key: 'name', label: 'Name', width: 200, group: 'Location', identity: true },
    { key: 'type', label: 'Type', width: 140, kind: 'category', clearable: false, placeholder: 'Type', group: 'Location' },
    { key: 'address', label: 'Address', width: 220, group: 'Location' },
    { key: 'contactName', label: 'Contact', width: 140, group: 'Contact' },
    { key: 'phone', label: 'Phone', width: 120, align: 'right', group: 'Contact' },
    { key: 'email', label: 'Email', width: 200, group: 'Contact' },
    { key: 'notes', label: 'Notes', width: 200 },
  ],
  buildRows: buildLocationRows,
  categories: locationTypesOf,
  resolveCategoryKey: (text, categories) => resolveTypeKey(text, categories),
  commitEdit: commitLocationEdit,
  createFromAddRow: createLocationFromAddRow,
  planPaste: planLocationPaste,
  commitPaste: commitLocationPaste,
  deleteRow: deleteLocationRow,
  sortAction: (dispatch, key, direction) => dispatch({ type: 'SORT_LOCATIONS_BY', payload: { key, direction } }),
  async parseCSV(file, project) {
    const r = await parseLocationsCSV(file, project.locationTypes || []);
    return { ...r, count: r.rows.length, newCategories: r.newTypes };
  },
  commitImport(dispatch, result, project) {
    commitLocationsImport(dispatch, result as unknown as LocationCsvImportResult, project);
  },
  exportCSV: exportLocationsCSV,
  labels: {
    infoTitle: 'Locations',
    infoCounts(rows, project) {
      return [
        { label: 'Locations', count: rows.length },
        { label: 'Types', count: (project.locationTypes || []).length },
      ];
    },
    importTitle: 'Import Locations CSV',
    importNoun: 'locations',
    importSummary: 'Locations matching an existing type + name have their details updated (non-empty values only); everyone else is added.',
    exportNoun: 'Locations',
    goToManager: row => `Go to Locations Manager → ${row.categoryLabel}`,
  },
};
