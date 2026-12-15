import type { CrewRole, Project, ProjectLocation } from '../types';
import type { PickedLocation } from './locationTypes';
import { generateUUID } from './utils';

// Locations database — a flat list of places, each with a type (from
// `project.locationTypes`), an address + map pin, contact details and
// nearest-facility links. Scenes/days will reference these by stable id later.

export const DEFAULT_LOCATION_TYPES: CrewRole[] = [
  { key: 'set', label: 'Set', builtin: true },
  { key: 'unitBase', label: 'Unit Base', builtin: true },
  { key: 'hospital', label: 'Hospital', builtin: true },
  { key: 'policeStation', label: 'Police Station', builtin: true },
];

export const LOCATION_BUILTIN_KEYS = new Set(DEFAULT_LOCATION_TYPES.map(t => t.key));

export function slugifyTypeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || generateUUID().slice(0, 8);
}

/**
 * Resolves a type cell value (label or typed text) to a type key:
 * exact label match first, then slug match, else a fresh slug for a NEW type.
 * Returns null for empty input.
 */
export function resolveTypeKey(text: string, types: CrewRole[]): string | null {
  const t = text.trim();
  if (!t) return null;
  const byLabel = types.find(x => x.label.toLowerCase() === t.toLowerCase());
  if (byLabel) return byLabel.key;
  const slug = slugifyTypeLabel(t);
  const bySlug = types.find(x => x.key === slug);
  return bySlug ? bySlug.key : slug;
}

export function typeLabelOf(location: ProjectLocation, types: CrewRole[]): string {
  return types.find(t => t.key === location.type)?.label || location.type;
}

/** Best-effort split of a Nominatim display_name ("…, Westminster, London
 *  SW1A 2JR, United Kingdom") into street/city/postcode. Display-only —
 *  structured parts stored by the picker always win. Shared by the report
 *  location seam and the map/link label helpers. */
export function partsFromPlace(place: string): { address?: string; city?: string; postcode?: string; country?: string } {
  const segs = place.split(',').map(s => s.trim()).filter(Boolean);
  if (segs.length < 2) return {};
  const country = segs.pop() || '';
  const cityPost = segs.pop() || '';
  const m = cityPost.match(/\s*([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/);
  const out: { address?: string; city?: string; postcode?: string; country?: string } = {};
  if (m) {
    out.postcode = m[1];
    out.city = cityPost.slice(0, cityPost.length - m[1].length).trim();
  } else if (cityPost) {
    out.city = cityPost;
  }
  const address = segs.join(', ');
  if (address) out.address = address;
  if (country) out.country = country;
  return out;
}

/** A location's display identity: name, falling back to address → place → pin
 *  ("lat, lng"). Shared by the Locations Manager, the scene-sheet Location
 *  picker and the nearest-facility cells — never re-derived. */
export function resolvedLocationName(
  name?: string | null,
  address?: string | null,
  place?: string | null,
  lat?: string | number | null,
  lng?: string | number | null,
): string {
  const n = (name || '').trim();
  if (n) return n;
  const a = (address || '').trim();
  if (a) return a;
  const p = (place || '').trim();
  if (p) return p;
  if (lat != null && lat !== '' && lng != null && lng !== '') return `${lat}, ${lng}`;
  return '';
}

/** Suggested production name from map fields: a short meaningful place label
 *  (e.g. "Big Ben" from "Big Ben, Bridge Street, …") when available; a numeric
 *  street address is preserved when the place starts with a number; otherwise
 *  address → coordinates. Shared by the picker placeholder and pick mappings. */
export function suggestedLocationName(
  address?: string | null,
  place?: string | null,
  lat?: string | number | null,
  lng?: string | number | null,
): string {
  const addr = (address || '').trim();
  const fullPlace = (place || '').trim();
  const first = fullPlace.split(',')[0]?.trim() || '';
  if (first) {
    if (/^\d/.test(first)) return /^\d/.test(addr) ? addr : first;
    if (/\p{L}/u.test(first)) return first;
  }
  if (addr) return addr;
  if (lat != null && lat !== '' && lng != null && lng !== '') return `${lat}, ${lng}`;
  return '';
}

/** True when a saved location's name is automatic rather than user-custom:
 *  blank, or equal to the picker's actual automatic suggestion. Raw address /
 *  full-place equality is NOT enough — a deliberately typed production name
 *  may match those and must stay put when the address changes. */
export function isAutomaticLocationName(location: Partial<ProjectLocation>): boolean {
  const name = (location.name || '').trim();
  if (!name) return true;
  const suggestion = suggestedLocationName(location.address, location.place, location.lat, location.lng);
  return !!suggestion && name.toLowerCase() === suggestion.toLowerCase();
}

/** Final inline Name value on commit: a non-blank draft wins; a cleared draft
 *  resolves to the shared suggestion, or keeps the current name when there is
 *  nothing to suggest (so clearing never blanks/deletes the row). */
export function resolveLocationNameDraft(draft: string, location: Partial<ProjectLocation>): string {
  const value = draft.replace(/\n/g, ' ');
  if (value.trim()) return value;
  return suggestedLocationName(location.address, location.place, location.lat, location.lng)
    || location.name
    || '';
}

/** Compact CLOSED-STATE location label: the main street/place name only —
 *  first comma segment, leading street number removed (no city/postcode/
 *  country). The picker panel still shows the full record. */
export function shortLocationLabel(label: string): string {
  const first = (label || '').split(',')[0]?.trim() || '';
  const withoutNumber = first.replace(/^\d+[A-Za-z]?\s+/, '').trim();
  return withoutNumber || first;
}

/** A Locations-DB id → display name ('' when missing/dangling). One lookup for
 *  the crew "Report to" board, report items and any other id-keyed surface. */
export function locationLabelById(project: Project, id?: string): string {
  const loc = id ? (project.locations || []).find(l => l.id === id) : undefined;
  return loc ? resolvedLocationName(loc.name, loc.address, loc.place, loc.lat, loc.lng) : '';
}

/** Trimmed picker fields shared by creation and edits. A pick without BOTH
 *  coordinates carries no pin (a text-only confirm never invents one). */
function pickedLocationFields(picked: PickedLocation) {
  const hasPin = picked.lat != null && picked.lng != null;
  const address = picked.address?.trim() || undefined;
  const place = picked.place?.trim() || undefined;
  const typedName = (picked.name || '').trim();
  return {
    name: typedName || suggestedLocationName(address, place, hasPin ? picked.lat : undefined, hasPin ? picked.lng : undefined),
    address,
    place,
    hasPin,
  };
}

/** Builds a Locations-DB entry from the picker's confirm result — the ONE
 *  creation mapping shared by the day Locations section and the crew "Report
 *  to" picker. A typed production name wins; a blank one uses the shared
 *  suggestedLocationName (short place label → address → coordinates), never a
 *  placeholder record. */
export function locationFromPick(picked: PickedLocation, type = 'set'): ProjectLocation {
  const fields = pickedLocationFields(picked);
  const coords = fields.hasPin ? { lat: picked.lat, lng: picked.lng } : {};
  return {
    id: generateUUID(),
    name: fields.name,
    type,
    address: fields.address,
    place: fields.place,
    ...coords,
  };
}

/** Field updates for editing an EXISTING location from the picker's confirm
 *  result. Includes explicit lat/lng (undefined when the pick has no pin) so
 *  a pin-less save clears a stale pin instead of keeping the old coordinates.
 *  The patch serializes those clears as null/'' — JSON drops undefined keys,
 *  and UPDATE_LOCATION merges with spread, so serialized room actions would
 *  otherwise resurrect the old coords/place. */
export function locationPickUpdates(picked: PickedLocation): Partial<ProjectLocation> {
  const fields = pickedLocationFields(picked);
  const updates: Partial<ProjectLocation> = {
    name: fields.name,
    address: fields.address,
    place: fields.place,
    lat: fields.hasPin ? picked.lat : undefined,
    lng: fields.hasPin ? picked.lng : undefined,
  };
  Object.defineProperty(updates, 'toJSON', {
    enumerable: false,
    value: () => ({
      ...updates,
      ...(fields.address === undefined ? { address: null } : {}),
      ...(fields.place === undefined ? { place: '' } : {}),
      ...(fields.hasPin ? {} : { lat: null, lng: null }),
    }),
  });
  return updates;
}
