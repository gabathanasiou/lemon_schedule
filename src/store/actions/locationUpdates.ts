import type { ProjectLocation } from '../../types';
import type { Action } from '../reducer';

export interface LocationNearbyPatch {
  hospitalId?: string | null;
  policeId?: string | null;
}

/**
 * Wire-safe UPDATE_LOCATION patch. `null` (and `''` for optional strings) is
 * the serializable CLEAR sentinel: JSON drops `undefined` keys, so a clear
 * must travel explicitly — otherwise a peer/replay would keep the stale value.
 */
export type LocationUpdatesPatch = {
  [K in keyof ProjectLocation]?: K extends 'nearby'
    ? LocationNearbyPatch | null
    : ProjectLocation[K] | null;
};

const OPTIONAL_LOCATION_KEYS = new Set([
  'address',
  'place',
  'lat',
  'lng',
  'contactName',
  'phone',
  'email',
  'notes',
  'nearby',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convert every `undefined` clear in an UPDATE_LOCATION patch into an explicit
 * `null` sentinel BEFORE the local apply and room transport. Covers every
 * dispatch surface (picker, Classic manager, Glide, CSV import, bridge) when
 * called at the shared dispatch boundary. Returns the same action when there
 * is nothing to make wire-safe.
 */
export function normalizeLocationUpdateAction(action: Action): Action {
  if (action.type !== 'UPDATE_LOCATION') return action;
  let changed = false;
  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(action.payload.updates)) {
    if (value === undefined) {
      updates[key] = null;
      changed = true;
      continue;
    }
    if (key === 'nearby' && isRecord(value)) {
      let nearbyChanged = false;
      const nearby: Record<string, unknown> = {};
      for (const [nearbyKey, nearbyValue] of Object.entries(value)) {
        if (nearbyValue === undefined) {
          nearby[nearbyKey] = null;
          nearbyChanged = true;
        } else {
          nearby[nearbyKey] = nearbyValue;
        }
      }
      if (nearbyChanged) changed = true;
      updates[key] = nearbyChanged ? nearby : value;
      continue;
    }
    updates[key] = value;
  }
  if (!changed) return action;
  return {
    ...action,
    payload: { ...action.payload, updates: updates as LocationUpdatesPatch },
  };
}

/**
 * Apply an UPDATE_LOCATION patch. Optional fields clear on `null` / `undefined`
 * / `''`; `nearby` drops cleared child ids and removes itself when empty.
 * Required identity fields (id/name/type) are never wiped by a null sentinel.
 */
export function applyLocationUpdates(location: ProjectLocation, updates: LocationUpdatesPatch): ProjectLocation {
  const next: Record<string, unknown> = { ...location };
  for (const [key, value] of Object.entries(updates as Record<string, unknown>)) {
    const clear = value === undefined || value === null || value === '';
    if (key === 'nearby') {
      if (isRecord(value)) {
        const nearby: Record<string, unknown> = {};
        for (const [nearbyKey, nearbyValue] of Object.entries(value)) {
          if (nearbyValue === undefined || nearbyValue === null || nearbyValue === '') continue;
          nearby[nearbyKey] = nearbyValue;
        }
        if (Object.keys(nearby).length > 0) next.nearby = nearby;
        else delete next.nearby;
      } else if (clear) {
        delete next.nearby;
      } else {
        next.nearby = value;
      }
      continue;
    }
    if (clear) {
      if (OPTIONAL_LOCATION_KEYS.has(key)) delete next[key];
      continue;
    }
    next[key] = value;
  }
  return next as unknown as ProjectLocation;
}
