import type { GridCell } from '@glideapps/glide-data-grid';
import { ACTION_LANE, controlCellRenderers } from '@gabriel/ui-kit/glide-controls';
import type { Project, ProjectLocation, CrewRole } from '../types';
import { generateUUID } from './utils';
import {
  multiActionFieldCell,
  multiActionFieldRenderer,
  type MultiActionGlyphButton,
} from './glideCells';
import { resolveTypeKey, typeLabelOf, resolvedLocationName } from './locations';
import type { GlideRow, GlideCsvImport } from './glideShell';
import Papa from 'papaparse';

/** True for the pin-only address cell (a kit action-field-shaped cell whose
 *  one trailing action is painted by the app multi-action field renderer). */
function isLocationPinCell(cell: unknown): boolean {
  const data = (cell as { data?: { kind?: string; lemonLocationPin?: boolean } } | null | undefined)?.data;
  return data?.kind === 'kit-action-field' && data.lemonLocationPin === true;
}

// The shell only mounts the kit's control renderers, so enable the existing
// app multi-action renderer for this one pin-lane cell (no custom renderer /
// no wrapper: the same renderer the other grids use, widened for this marker).
{
  const renderer = multiActionFieldRenderer as any;
  if (!renderer.__lemonLocationPinAware) {
    const baseMatch = renderer.isMatch;
    renderer.isMatch = (cell: unknown) => baseMatch(cell) || isLocationPinCell(cell);
    renderer.__lemonLocationPinAware = true;
  }
  const list = controlCellRenderers as unknown as any[];
  if (!list.includes(renderer)) list.unshift(renderer);
}

/** Builds the Locations Glide address cell: inline-editable address text +
 *  ONE map-pin action lane opening the shared LocationPickerModal. Locked
 *  hides the lane; read-only keeps the lane live but disables text editing
 *  (kbLocked iPad behavior). */
export function buildLocationAddressCell(opts: {
  raw: string;
  labelBase: string;
  readOnly: boolean;
  locked: boolean;
  onPin: () => void;
}): GridCell {
  const { raw, labelBase, readOnly, locked, onPin } = opts;
  const actions: MultiActionGlyphButton[] = locked
    ? []
    : [{ icon: 'pin', label: `Find ${labelBase} on map`, tone: 'neutral', onActivate: onPin }];
  const base = multiActionFieldCell({
    value: raw,
    displayValue: raw,
    placeholder: 'Set address…',
    readonly: readOnly,
    allowOverlay: !readOnly,
    actions,
    lane: ACTION_LANE,
    actionPlacement: 'trailing',
  });
  // Keep the cell's data.kind = 'kit-action-field' so the shell's editor seed,
  // blur/Enter text extraction and clear paths work (the multi-action renderer
  // draws the pin lane from data.actions/lane/actionPlacement).
  const cell = {
    ...base,
    data: { ...base.data, kind: 'kit-action-field', lemonLocationPin: true },
  };
  return cell as unknown as GridCell;
}

/** Location type change plan for one record: the target key + the type to
 *  create when the typed label names a new one. Null when unresolvable or
 *  unchanged. Shared by the Glide type cell editor and its lane dropdown. */
export function resolveLocationTypeChange(
  label: string,
  currentTypeKey: string,
  types: CrewRole[],
): { typeKey: string; newType?: CrewRole } | null {
  const key = resolveTypeKey(label, types);
  if (!key || key === currentTypeKey) return null;
  if (types.some(t => t.key === key)) return { typeKey: key };
  return { typeKey: key, newType: { key, label: label.trim() || key } };
}

/** Dispatches one record's type change (creating a new type in the same batch
 *  when needed). ONE mapping for inline edits, add-row creation and dropdown
 *  picks. */
export function commitLocationTypeChange(
  dispatch: (action: any) => void,
  locationId: string,
  currentTypeKey: string,
  label: string,
  project: Project,
): boolean {
  const types = project.locationTypes || [];
  const change = resolveLocationTypeChange(label, currentTypeKey, types);
  if (!change) return false;
  if (change.newType) {
    dispatch({ type: 'BATCH_START' });
    dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: change.newType } });
    dispatch({ type: 'UPDATE_LOCATION', payload: { id: locationId, updates: { type: change.typeKey } } });
    dispatch({ type: 'BATCH_COMMIT' });
  } else {
    dispatch({ type: 'UPDATE_LOCATION', payload: { id: locationId, updates: { type: change.typeKey } } });
  }
  return true;
}

/** Flattens the locations store into grid rows in catalog order. */
export function buildLocationRows(project: Project): GlideRow[] {
  const types = project.locationTypes || [];
  return (project.locations || []).map(l => {
    const label = typeLabelOf(l, types);
    return {
      key: l.id,
      categoryKey: l.type,
      categoryLabel: label,
      type: label,
      // Blank stored names resolve address → place → pin, same as Classic.
      name: resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng),
      address: l.address || '',
      contactName: l.contactName || '',
      phone: l.phone || '',
      email: l.email || '',
      notes: l.notes || '',
    };
  });
}

// ---- CSV import / export -----------------------------------------------------

export interface LocationCsvRow {
  typeLabel: string;
  name: string;
  address: string;
  contactName: string;
  phone: string;
  email: string;
}

export interface LocationCsvImportResult {
  rows: LocationCsvRow[];
  newTypes: { key: string; label: string }[];
  skipped: number;
}

const csvHeaders = ['Name', 'Type', 'Address', 'Contact', 'Phone', 'Email'];

/** Parses a locations CSV (headers: Name, Type, Address, Contact, Phone, Email). */
export async function parseLocationsCSV(file: File, types: CrewRole[]): Promise<LocationCsvImportResult> {
  const text = await file.text();
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  const rows: LocationCsvRow[] = [];
  const newTypes: { key: string; label: string }[] = [];
  let skipped = 0;
  const knownKeys = new Set(types.map(t => t.key));
  for (const row of parsed.data) {
    const name = (row['Name'] ?? row['name'] ?? '').trim();
    const typeLabel = (row['Type'] ?? row['type'] ?? '').trim();
    if (!name || !typeLabel) {
      skipped++;
      continue;
    }
    const key = resolveTypeKey(typeLabel, types);
    if (key && !knownKeys.has(key)) {
      knownKeys.add(key);
      newTypes.push({ key, label: typeLabel });
    }
    rows.push({
      typeLabel,
      name,
      address: (row['Address'] ?? row['address'] ?? '').trim(),
      contactName: (row['Contact'] ?? row['contact'] ?? '').trim(),
      phone: (row['Phone'] ?? row['phone'] ?? '').trim(),
      email: (row['Email'] ?? row['email'] ?? '').trim(),
    });
  }
  return { rows, newTypes, skipped };
}

/**
 * Commits a parsed locations CSV in ONE batch: unknown types are created, then
 * each row merges by type + name (details updated with non-empty values only)
 * or is added as a new location.
 */
export function commitLocationsImport(
  dispatch: (action: any) => void,
  result: LocationCsvImportResult,
  project: Project,
): { added: number; updated: number } {
  const allTypes = [...(project.locationTypes || []), ...result.newTypes];
  let added = 0;
  let updated = 0;
  // Working set (type → name → location) so rows referencing an earlier
  // row's name in the same import merge against it, not just the store.
  const byType = new Map<string, Map<string, ProjectLocation>>();
  for (const l of project.locations || []) {
    const m = byType.get(l.type) || new Map();
    m.set(l.name.trim().toLowerCase(), l);
    byType.set(l.type, m);
  }
  dispatch({ type: 'BATCH_START' });
  for (const nt of result.newTypes) {
    dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: nt } });
  }
  for (const r of result.rows) {
    const typeKey = resolveTypeKey(r.typeLabel, allTypes);
    if (!typeKey) continue;
    const m = byType.get(typeKey) || new Map();
    const existing = m.get(r.name.toLowerCase());
    if (existing) {
      const updates: Partial<ProjectLocation> = {};
      if (r.address && (existing.address || '') !== r.address) {
        updates.address = r.address;
        // A new CSV address invalidates the old place/pin.
        updates.lat = undefined;
        updates.lng = undefined;
        updates.place = undefined;
      }
      if (r.contactName && (existing.contactName || '') !== r.contactName) updates.contactName = r.contactName;
      if (r.phone && (existing.phone || '') !== r.phone) updates.phone = r.phone;
      if (r.email && (existing.email || '') !== r.email) updates.email = r.email;
      Object.assign(existing, updates);
      if (Object.keys(updates).length > 0) {
        dispatch({ type: 'UPDATE_LOCATION', payload: { id: existing.id, updates } });
        updated++;
      }
    } else {
      const location: ProjectLocation = {
        id: generateUUID(),
        name: r.name,
        type: typeKey,
        address: r.address || undefined,
        contactName: r.contactName || undefined,
        phone: r.phone || undefined,
        email: r.email || undefined,
      };
      m.set(r.name.toLowerCase(), location);
      byType.set(typeKey, m);
      dispatch({ type: 'ADD_LOCATION', payload: { location } });
      added++;
    }
  }
  dispatch({ type: 'BATCH_COMMIT' });
  return { added, updated };
}

/** Downloads the locations list as a CSV. */
export function exportLocationsCSV(project: Project): void {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [csvHeaders.join(',')];
  const types = project.locationTypes || [];
  for (const l of project.locations || []) {
    lines.push([
      resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng),
      typeLabelOf(l, types),
      l.address || '',
      l.contactName || '',
      l.phone || '',
      l.email || '',
    ].map(esc).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.title || 'Locations'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
