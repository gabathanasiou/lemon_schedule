import type { PayAssignment, PayProfile, PayRate, PaySettings } from './payTypes';

/**
 * Starter overtime profiles + persisted-shape guards for Wave 3 pay terms.
 * The guards are the trust boundary for anything read back from storage,
 * Drive or realtime rooms: reject malformed shapes, non-finite or
 * non-monotonic numbers, bad IDs, duplicate profile IDs and dangling profile
 * references instead of letting them reach the calculator.
 */

/** Fresh starter profiles each call so callers can freely edit their copy. */
export function starterPayProfiles(): PayProfile[] {
  return [
    {
      id: 'crew',
      name: 'Crew',
      dayMinutes: 600,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
      ],
      roundMinutes: 1,
      paidBreaks: false,
      startStage: 'call',
    },
    {
      id: 'cast',
      name: 'Cast',
      dayMinutes: 480,
      tiers: [
        { afterMinutes: 480, multiplier: 1.5 },
        { afterMinutes: 600, multiplier: 2 },
      ],
      roundMinutes: 1,
      paidBreaks: false,
      startStage: 'arrival',
    },
  ];
}

type PlainRecord = Record<string, unknown>;

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

/** Plain JSON-like object only (no arrays, null, dates, class instances). */
function isPlainRecord(value: unknown): value is PlainRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Persisted records must not carry prototype-polluting keys. */
function isSafeKey(key: string): boolean {
  return key.length > 0 && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isAbsentOr(value: unknown, valid: (candidate: unknown) => boolean): boolean {
  return value === undefined || valid(value);
}

function isOptionalNonEmptyString(value: unknown): boolean {
  return isAbsentOr(value, isNonEmptyString);
}

function isOptionalString(value: unknown): boolean {
  return isAbsentOr(value, candidate => typeof candidate === 'string');
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function hasOnlyKeys(obj: PlainRecord, allowed: readonly string[]): boolean {
  const keys = Object.keys(obj);
  for (const key of keys) {
    if (!allowed.includes(key) || !isSafeKey(key)) return false;
  }
  return true;
}

const PROFILE_KEYS = [
  'id',
  'name',
  'dayMinutes',
  'guaranteeMinutes',
  'minimumRestMinutes',
  'tiers',
  'roundMinutes',
  'paidBreaks',
  'startStage',
  'retired',
] as const;

const RATE_KEYS = [
  'unit',
  'cents',
  'currency',
  'fx',
  'lineId',
  'versionId',
  'description',
] as const;

const ASSIGNMENT_KEYS = ['profileId', 'rate', 'disposition'] as const;
const SETTINGS_KEYS = ['profiles', 'departments', 'people'] as const;
const TIER_KEYS = ['afterMinutes', 'multiplier'] as const;
const DEFAULT_PROFILE_IDS = ['crew', 'cast'] as const;

function isPayTier(value: unknown): value is PayProfile['tiers'][number] {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, TIER_KEYS)) return false;
  if (!isPositiveInteger(value.afterMinutes)) return false;
  return (
    typeof value.multiplier === 'number' &&
    Number.isFinite(value.multiplier) &&
    value.multiplier >= 1
  );
}

export function isPayProfile(value: unknown): value is PayProfile {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, PROFILE_KEYS)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.name)) return false;
  if (!isPositiveInteger(value.dayMinutes)) return false;
  if (!isAbsentOr(value.guaranteeMinutes, isPositiveInteger)) return false;
  if (!isAbsentOr(value.minimumRestMinutes, isPositiveInteger)) return false;
  // The pay engine prices assignment overtime across non-empty tiers. Overtime
  // cannot begin before the regular day ends; thresholds are strictly
  // increasing so the bands never gap or overlap.
  if (!Array.isArray(value.tiers) || value.tiers.length === 0) return false;
  let previousAfter = value.dayMinutes - 1;
  for (const tier of value.tiers) {
    if (!isPayTier(tier) || tier.afterMinutes <= previousAfter) return false;
    previousAfter = tier.afterMinutes;
  }
  if (!isPositiveInteger(value.roundMinutes)) return false;
  if (typeof value.paidBreaks !== 'boolean') return false;
  if (!isNonEmptyString(value.startStage)) return false;
  if (!isAbsentOr(value.retired, candidate => typeof candidate === 'boolean')) return false;
  return true;
}

export function isPayRate(value: unknown): value is PayRate {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, RATE_KEYS)) return false;
  if (value.unit !== 'hour' && value.unit !== 'day' && value.unit !== 'flat') return false;
  // Explicit zero agreement is valid; negative or fractional cents are not.
  if (!isNonNegativeInteger(value.cents)) return false;
  if (!isNonEmptyString(value.currency)) return false;
  if (
    typeof value.fx !== 'number' ||
    !Number.isFinite(value.fx) ||
    value.fx <= 0
  ) {
    return false;
  }
  if (!isOptionalNonEmptyString(value.lineId)) return false;
  if (!isOptionalNonEmptyString(value.versionId)) return false;
  return isOptionalString(value.description);
}

export function isPayAssignment(value: unknown): value is PayAssignment {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, ASSIGNMENT_KEYS)) return false;
  if (!isOptionalNonEmptyString(value.profileId)) return false;
  if (value.rate !== undefined && !isPayRate(value.rate)) return false;
  if (
    value.disposition !== undefined &&
    value.disposition !== 'separate' &&
    value.disposition !== 'covered'
  ) {
    return false;
  }
  return true;
}

function isProfileMap(value: unknown, allowedProfileIds: ReadonlySet<string>): boolean {
  if (!isPlainRecord(value)) return false;
  for (const key of Object.keys(value)) {
    if (!isSafeKey(key) || key.trim().length === 0) return false;
    const profileId = value[key];
    if (typeof profileId !== 'string' || !allowedProfileIds.has(profileId)) return false;
  }
  return true;
}

function isPersonKey(key: string): boolean {
  const separator = key.indexOf(':');
  if (separator < 0) return false;
  const kind = key.slice(0, separator);
  const id = key.slice(separator + 1);
  return (kind === 'crew' || kind === 'cast') && id.trim().length > 0;
}

export function isPaySettings(value: unknown): value is PaySettings {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, SETTINGS_KEYS)) return false;
  if (!Array.isArray(value.profiles)) return false;
  const profileIds = new Set<string>();
  const activeDefaultIds = new Set<string>();
  for (const profile of value.profiles) {
    if (!isPayProfile(profile) || profileIds.has(profile.id)) return false;
    profileIds.add(profile.id);
    if (
      !profile.retired &&
      (DEFAULT_PROFILE_IDS as readonly string[]).includes(profile.id)
    ) {
      activeDefaultIds.add(profile.id);
    }
  }
  if (DEFAULT_PROFILE_IDS.some(id => !activeDefaultIds.has(id))) return false;
  if (value.departments !== undefined && !isProfileMap(value.departments, profileIds)) {
    return false;
  }
  if (value.people !== undefined) {
    if (!isPlainRecord(value.people)) return false;
    for (const key of Object.keys(value.people)) {
      if (!isSafeKey(key) || !isPersonKey(key)) return false;
      const assignment = value.people[key];
      if (!isPayAssignment(assignment)) return false;
      if (
        assignment.profileId !== undefined &&
        !profileIds.has(assignment.profileId)
      ) {
        return false;
      }
    }
  }
  return true;
}
