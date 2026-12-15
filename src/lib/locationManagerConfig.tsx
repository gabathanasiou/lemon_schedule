import React, { useEffect, useRef, useState } from 'react';
import type { Project, ProjectLocation } from '../types';
import { generateUUID } from './utils';
import {
  resolveTypeKey,
  typeLabelOf,
  resolvedLocationName as resolvedName,
  isAutomaticLocationName,
  locationPickUpdates,
  resolveLocationNameDraft,
} from './locations';
import { LocationPickerModal } from '../components/location/LocationPickerModal';
import { type PickedLocation } from './places';
import DropdownMenu from '../components/DropdownMenu';
import DropdownItem from '../components/DropdownItem';
import { Check, ChevronDown } from 'lucide-react';
import { MT_INPUT, useManagerTableSizes } from './managerTable';
import {
  computeManagerDiff,
  type ManagerRow,
  type ManagerShellConfig,
  type ManagerSavePlan,
} from './managerShell';

const numOrUndef = (v: string | undefined): number | undefined => {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

function buildLocationRows(project: Project, type: string): ManagerRow[] {
  return (project.locations || []).filter(l => l.type === type).map(l => ({
    key: l.id,
    id: l.id,
    // Identity = the RESOLVED name (display + rename diff + delete-on-blank):
    // a blank stored name falls back to address → place → pin. Locations never
    // merge (canMerge false), so identical identities are always distinct rows.
    name: resolvedName(l.name, l.address, l.place, l.lat, l.lng),
    address: l.address || '',
    place: l.place || '',
    lat: l.lat != null ? String(l.lat) : '',
    lng: l.lng != null ? String(l.lng) : '',
    contactName: l.contactName || '',
    phone: l.phone || '',
    email: l.email || '',
    notes: l.notes || '',
    nearbyHospital: l.nearby?.hospitalId || '',
    nearbyPolice: l.nearby?.policeId || '',
  }));
}

function toLocation(row: ManagerRow, type: string): ProjectLocation {
  return {
    id: row.id || generateUUID(),
    name: resolvedName(row.name, row.address, row.place, row.lat, row.lng) || '',
    type,
    address: row.address || undefined,
    place: row.place || undefined,
    lat: numOrUndef(row.lat),
    lng: numOrUndef(row.lng),
    contactName: row.contactName || undefined,
    phone: row.phone || undefined,
    email: row.email || undefined,
    notes: row.notes || undefined,
    nearby: {
      hospitalId: row.nearbyHospital || undefined,
      policeId: row.nearbyPolice || undefined,
    },
  };
}

function commitLocationPlan(dispatch: (action: any) => void, plan: ManagerSavePlan, type: string, project: Project) {
  for (const id of plan.removes) dispatch({ type: 'DELETE_LOCATION', payload: id });
  for (const row of plan.adds) dispatch({ type: 'ADD_LOCATION', payload: { location: toLocation(row, type) } });
  for (const u of plan.updates) {
    const existing = (project.locations || []).find(l => l.id === u.id);
    const patch: Record<string, any> = {};
    for (const [k, v] of Object.entries(u.updates)) {
      if (k === 'nearbyHospital' || k === 'nearbyPolice') continue;
      if (k === 'lat' || k === 'lng') {
        patch[k] = numOrUndef(v);
      } else if (k === 'name' && !(v || '').trim()) {
        // A blank identity is never stored — resolve from the row's other fields.
        const src = { ...existing, ...u.updates };
        patch[k] = resolvedName(src.name, src.address, src.place, src.lat, src.lng) || undefined;
      } else if (v === '') {
        patch[k] = undefined;
      } else {
        patch[k] = v;
      }
    }
    // Persist the resolved name for still-blank rows (name falls back to
    // address → place → pin). Locations never merge, so an identical identity
    // on another row is fine — the rows stay distinct.
    if (existing && !(existing.name || '').trim() && !('name' in u.updates)) {
      const src = { ...existing, ...u.updates };
      const resolved = resolvedName(src.name, src.address, src.place, src.lat, src.lng);
      if (resolved) patch.name = resolved;
    }
    if ('nearbyHospital' in u.updates || 'nearbyPolice' in u.updates) {
      patch.nearby = {
        hospitalId: 'nearbyHospital' in u.updates ? (u.updates.nearbyHospital || undefined) : existing?.nearby?.hospitalId,
        policeId: 'nearbyPolice' in u.updates ? (u.updates.nearbyPolice || undefined) : existing?.nearby?.policeId,
      };
    }
    dispatch({ type: 'UPDATE_LOCATION', payload: { id: u.id, updates: patch } });
  }
}

/** Inline Name cell: local draft, commits on blur / Enter, reverts on Escape.
 *  Clearing the identity never blanks a saved row (the manager diff deletes
 *  blank identities): on commit a blank draft resolves to the shared automatic
 *  suggestion, or keeps the current name when there is nothing to resolve from. */
const LocationNameCell: React.FC<{ row: ManagerRow; update: (f: string, v: string) => void; readOnly: boolean }> = ({ row, update, readOnly }) => {
  const sizes = useManagerTableSizes();
  const committed = row.name || '';
  const [draft, setDraft] = useState(committed);
  const draftRef = useRef(committed);
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) {
      draftRef.current = committed;
      setDraft(committed);
    }
  }, [committed]);
  const commitDraft = () => {
    focusedRef.current = false;
    const next = resolveLocationNameDraft(draftRef.current, {
      name: committed,
      address: row.address || undefined,
      place: row.place || undefined,
      lat: numOrUndef(row.lat),
      lng: numOrUndef(row.lng),
    });
    draftRef.current = next;
    setDraft(next);
    if (next !== committed) update('name', next);
  };
  return (
    <textarea
      rows={1}
      data-manager-name=""
      aria-label="Name"
      value={draft}
      placeholder="Name"
      readOnly={readOnly}
      onFocus={() => { focusedRef.current = true; }}
      onChange={e => {
        const value = e.target.value.replace(/\n/g, ' ');
        draftRef.current = value;
        setDraft(value);
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          draftRef.current = committed;
          setDraft(committed);
          focusedRef.current = false;
          e.currentTarget.blur();
        }
      }}
      onBlur={commitDraft}
      style={sizes.input}
      className={`${MT_INPUT} [field-sizing:content] resize-none overflow-hidden leading-snug align-middle`}
    />
  );
};

const nameField = (row: ManagerRow, update: (f: string, v: string) => void, readOnly: boolean) => (
  <LocationNameCell row={row} update={update} readOnly={readOnly} />
);

/** An address cell: opens the shared location modal; buffered through flat row fields. */
const AddressCell: React.FC<{ row: ManagerRow; update: (f: string, v: string) => void; readOnly: boolean }> = ({ row, update, readOnly }) => {
  const [open, setOpen] = useState(false);
  const hasPin = row.lat !== '' && row.lng !== '';
  const label = row.address || row.place || (hasPin ? `${row.lat}, ${row.lng}` : 'Set address…');
  const automaticName = isAutomaticLocationName({
    name: row.name,
    address: row.address || undefined,
    place: row.place || undefined,
    lat: numOrUndef(row.lat),
    lng: numOrUndef(row.lng),
  });
  // Seed the modal from the row even without a pin — an imported/type-only
  // location still opens with its address written (the map starts at the
  // default center until a pin is placed).
  const initial = hasPin
    ? { lat: Number(row.lat), lng: Number(row.lng), place: row.place || undefined, address: row.address || undefined }
    : (row.place || row.address)
      ? { place: row.place || undefined, address: row.address || undefined }
      : null;
  const apply = (loc: PickedLocation) => {
    // The shared picker patch resolves the name (typed → suggestedLocationName)
    // and includes explicit blank lat/lng on a pin-less save so a replaced
    // address never keeps a stale pin. Never stamp the map's default center.
    const updates = locationPickUpdates(loc);
    update('name', updates.name || '');
    update('place', updates.place || '');
    update('address', updates.address || '');
    update('lat', updates.lat != null ? String(updates.lat) : '');
    update('lng', updates.lng != null ? String(updates.lng) : '');
  };
  return (
    <>
      <button
        type="button"
        disabled={readOnly}
        onClick={() => setOpen(true)}
        title="Set address"
        className="w-full text-left bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] rounded-md px-2 py-1 text-xs text-[color:var(--ui-text)] hover:border-[color:var(--ui-border-strong)] transition-colors disabled:opacity-40"
      >
        {label}
      </button>
      <LocationPickerModal
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={loc => { apply(loc); setOpen(false); }}
        initial={initial}
        locationName={automaticName ? '' : (row.name || '')}
        editing
      />
    </>
  );
};

const addressField = (row: ManagerRow, update: (f: string, v: string) => void, readOnly: boolean) => (
  <AddressCell row={row} update={update} readOnly={readOnly} />
);

/** A "nearest facility" cell: kit dropdown picking another location row of the given type. */
const NearbyCell: React.FC<{
  kind: 'hospital' | 'police';
  row: ManagerRow;
  update: (f: string, v: string) => void;
  readOnly: boolean;
  project: Project;
}> = ({ kind, row, update, readOnly, project }) => {
  const [open, setOpen] = useState(false);
  const typeKey = kind === 'hospital' ? 'hospital' : 'policeStation';
  const key = kind === 'hospital' ? 'nearbyHospital' : 'nearbyPolice';
  const options = (project.locations || []).filter(l => l.type === typeKey && l.id !== row.key);
  const current = row[key] || '';
  const currentLoc = current ? (project.locations || []).find(l => l.id === current) : undefined;
  const currentLabel = currentLoc
    ? resolvedName(currentLoc.name, currentLoc.address, currentLoc.place, currentLoc.lat, currentLoc.lng)
    : '';
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-56"
      theme="light"
      trigger={
        <button
          type="button"
          disabled={readOnly}
          title={`Set nearest ${typeKey === 'hospital' ? 'hospital' : 'police station'}`}
          className="w-full flex items-center justify-between gap-1 text-left bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] rounded-md px-2 py-1 text-xs text-[color:var(--ui-text)] hover:border-[color:var(--ui-border-strong)] transition-colors disabled:opacity-40"
        >
          <span className="truncate">{currentLabel || '—'}</span>
          <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
        </button>
      }
    >
      <DropdownItem onClick={() => update(key, '')} icon={!current ? <Check className="w-3.5 h-3.5" /> : undefined}>
        —
      </DropdownItem>
      {options.map(l => (
        <DropdownItem key={l.id} onClick={() => update(key, l.id)} icon={current === l.id ? <Check className="w-3.5 h-3.5" /> : undefined}>
          {resolvedName(l.name, l.address, l.place, l.lat, l.lng)}
        </DropdownItem>
      ))}
      {current && !options.some(l => l.id === current) && (
        <DropdownItem onClick={() => update(key, current)} icon={<Check className="w-3.5 h-3.5" />}>
          {currentLabel || '…'}
        </DropdownItem>
      )}
    </DropdownMenu>
  );
};

/** A "nearest facility" dropdown: picks another location row of the given type. */
const nearbyField = (kind: 'hospital' | 'police') => (row: ManagerRow, update: (f: string, v: string) => void, readOnly: boolean, ctx: { project: Project }) => (
  <NearbyCell kind={kind} row={row} update={update} readOnly={readOnly} project={ctx.project} />
);

export const locationManagerConfig: ManagerShellConfig = {
  title: 'Locations',
  nounSingular: 'location',
  nounPlural: 'locations',
  addNoun: 'Location',
  categorySingular: 'type',
  categoryPlural: 'types',
  sidebarTitle: 'Types',
  addScopeLabel: 'Add Type',
  renameScopeLabel: 'Rename Type',
  mergeTitle: 'Merge Locations',
  mergeIntro: 'The following locations now share a name within this type. Merging collapses each set into a single location and combines their details.',
  mergeSummary: 'details combined',
  fields: [
    { key: 'name', label: 'Name', width: 'min-w-44 max-w-56', render: nameField },
    { key: 'address', label: 'Address', width: 'min-w-56', render: addressField },
    { key: 'contactName', label: 'Contact', width: 'min-w-36' },
    { key: 'phone', label: 'Phone', width: 'min-w-32' },
    { key: 'email', label: 'Email', width: 'min-w-48' },
    { key: 'notes', label: 'Notes', width: 'min-w-40' },
    { key: 'nearbyHospital', label: 'Nearest Hospital', width: 'min-w-40', render: nearbyField('hospital') },
    { key: 'nearbyPolice', label: 'Nearest Police', width: 'min-w-40', render: nearbyField('police') },
  ],
  mergeableFields: ['address', 'place', 'lat', 'lng', 'contactName', 'phone', 'email', 'notes', 'nearbyHospital', 'nearbyPolice'],
  categories: project => project.locationTypes || [],
  addCategory(dispatch, label, categories) {
    const trimmed = label.trim();
    if (!trimmed) return null;
    const key = resolveTypeKey(trimmed, categories);
    if (!key || categories.some(t => t.key === key)) return null;
    dispatch({ type: 'ADD_LOCATION_TYPE', payload: { type: { key, label: trimmed } } });
    return key;
  },
  renameCategory(dispatch, key, label) {
    dispatch({ type: 'RENAME_LOCATION_TYPE', payload: { key, label } });
  },
  deleteCategoryConfirm(category, itemCount) {
    return {
      title: `Delete "${category.label}"?`,
      message: itemCount > 0
        ? `This type has ${itemCount} location${itemCount !== 1 ? 's' : ''}. Removing it also removes them from the locations list.`
        : 'This type will be removed from the catalog.',
      suppressKey: 'lemon_schedule_dnwa_delete_location_type',
    };
  },
  deleteCategory(dispatch, key) {
    dispatch({ type: 'DELETE_LOCATION_TYPE', payload: key });
  },
  loadRows: buildLocationRows,
  makeBlankRow: () => ({ key: String(Date.now()), id: '', name: '', address: '', place: '', lat: '', lng: '', contactName: '', phone: '', email: '', notes: '', nearbyHospital: '', nearbyPolice: '' }),
  commitPlan: commitLocationPlan,
  canMerge: false,
  sortModes: [
    { key: 'name', label: 'By Name', comparator: (a, b) => resolvedName(a.name, a.address, a.place, a.lat, a.lng).toLowerCase().localeCompare(resolvedName(b.name, b.address, b.place, b.lat, b.lng).toLowerCase()) },
    { key: 'address', label: 'By Address', comparator: (a, b) => (a.address || resolvedName(a.name, a.address, a.place, a.lat, a.lng)).toLowerCase().localeCompare((b.address || resolvedName(b.name, b.address, b.place, b.lat, b.lng)).toLowerCase()) },
    { key: 'phone', label: 'By Phone', comparator: (a, b) => (a.phone || resolvedName(a.name, a.address, a.place, a.lat, a.lng)).toLowerCase().localeCompare((b.phone || resolvedName(b.name, b.address, b.place, b.lat, b.lng)).toLowerCase()) },
  ],
};

export { computeManagerDiff, typeLabelOf };
