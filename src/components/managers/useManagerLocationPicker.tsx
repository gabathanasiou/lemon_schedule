import React, { useCallback, useRef, useState } from 'react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { useProject } from '../../store';
import { LocationPickerModal } from '../location/LocationPickerModal';
import { locationFromPick, locationPickUpdates, isAutomaticLocationName } from '../../lib/locations';
import { buildLocationAddressCell } from '../../lib/locationGlide';
import type { PickedLocation } from '../../lib/places';
import type { GlideShellCellContext } from '../../lib/glideShell';

interface PendingLocationPick {
  /** Type the manager's active category had when the picker opened. */
  typeKey: string;
  /** Present when editing an existing location; absent for create. */
  locationId?: string;
  initial: Partial<PickedLocation> | null;
  locationName: string;
}

/**
 * Owns the shared Location Picker for the Locations manager (Classic Add,
 * Glide's address map-pin lane). The picker is the ONE creation/edit path:
 * it opens seeded with the record's name, address and pin (or an empty create
 * form with the active type preselected), and only writes on Confirm — Cancel
 * changes nothing and creates no record. Locked/viewer surfaces cannot open
 * it or commit.
 */
export function useManagerLocationPicker() {
  const { state, dispatch, locked } = useProject();
  const project = state.present;
  const projectRef = useRef(project);
  projectRef.current = project;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const [pending, setPending] = useState<PendingLocationPick | null>(null);

  const open = useCallback((typeKey: string, locationId?: string) => {
    if (lockedRef.current) return;
    const current = projectRef.current;
    const existing = locationId
      ? (current.locations || []).find(l => l.id === locationId)
      : undefined;
    // A stale record id (deleted/not found) is a no-op — never turn an edit
    // into an unexpected create.
    if (locationId && !existing) return;
    if (existing) {
      const initial: Partial<PickedLocation> = {
        ...(existing.lat != null && existing.lng != null ? { lat: existing.lat, lng: existing.lng } : {}),
        ...(existing.address ? { address: existing.address } : {}),
        ...(existing.place ? { place: existing.place } : {}),
      };
      setPending({
        typeKey: existing.type || typeKey,
        locationId: existing.id,
        initial,
        // Automatic/fallback names seed as a suggestion (placeholder), not a
        // typed production name; an explicit name is edited as-is.
        locationName: isAutomaticLocationName(existing) ? '' : existing.name,
      });
      return;
    }
    setPending({ typeKey, locationId: undefined, initial: null, locationName: '' });
  }, []);

  const cancel = useCallback(() => setPending(null), []);

  const confirm = useCallback((picked: PickedLocation, type?: string) => {
    const current = pending;
    setPending(null);
    if (!current || lockedRef.current) return;
    const projectNow = projectRef.current;

    if (current.locationId) {
      const existing = (projectNow.locations || []).find(l => l.id === current.locationId);
      if (!existing) return;
      const updates = locationPickUpdates(picked);
      if (Object.keys(updates).length === 0) return;
      dispatch({ type: 'UPDATE_LOCATION', payload: { id: current.locationId, updates } });
      return;
    }

    const typeKey = (type || current.typeKey || '').trim() || 'set';
    const location = locationFromPick(picked, typeKey);
    const types = projectNow.locationTypes || [];
    if (types.some(t => t.key === typeKey)) {
      dispatch({ type: 'ADD_LOCATION', payload: { location } });
    } else {
      dispatch({ type: 'BATCH_START' });
      dispatch({
        type: 'ADD_LOCATION_TYPE',
        payload: { type: { key: typeKey, label: typeKey === 'set' ? 'Set' : typeKey } },
      });
      dispatch({ type: 'ADD_LOCATION', payload: { location } });
      dispatch({ type: 'BATCH_COMMIT' });
    }
  }, [pending, dispatch]);

  const node = (
    <LocationPickerModal
      open={pending !== null}
      onClose={cancel}
      onConfirm={confirm}
      initial={pending?.initial ?? null}
      locationTypes={project.locationTypes || []}
      defaultType={pending?.typeKey || 'set'}
      editing={!!pending?.locationId}
      locationName={pending?.locationName ?? ''}
    />
  );

  return { node, open };
}

/**
 * Address cell for the Locations Glide grid: inline-editable address text
 * with ONE map-pin lane that opens the shared LocationPickerModal seeded from
 * the row. Inline text edits stay available (double-click/Enter/blur); the
 * pin lane stays live for kbLocked and disables only when truly locked.
 */
export function locationAddressCell(
  ctx: GlideShellCellContext,
  open: (typeKey: string, locationId?: string) => void,
): GridCell | null {
  const { row, colKey, readOnly, locked } = ctx;
  // Hosts may hand this to the whole grid; every other column keeps the
  // shell's default editable cells (Name stays inline-editable).
  if (colKey !== 'address') return null;
  const raw = String(row[colKey] ?? '');
  return buildLocationAddressCell({
    raw,
    labelBase: row.name || raw || row.key,
    readOnly,
    locked,
    onPin: () => open(row.categoryKey, row.key),
  });
}
