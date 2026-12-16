import type {
  DailyReport,
  DailyReportBaseline,
  DailyReportBaselineCrew,
  DailyReportBaselineElement,
  DailyReportRemovedCast,
} from '../types';
import type { CapturedPay, PayAssignment, PaySettings } from './payTypes';

/**
 * RM-361 Wave 3 — pay-specific Daily Report regeneration logic.
 *
 * Pure and store-free: identity-retained pay/governance carry between a saved
 * report baseline and a refreshed baseline, mismatch flags for crew swaps /
 * mutable cast ID reuse, and settings minimization. The store reducer supplies
 * the fresh trusted capture; this module never reads the live project.
 */

function cloneValue<T>(value: T): T {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/** One stable crew assignment identity retained when the same slot is still
 *  held by the same person (unique on both sides). */
function crewIdentityRetained(
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  slotId: string,
): boolean {
  const oldList = (oldBaseline.crew || []).filter(crew => crew.slotId === slotId);
  if (oldList.length !== 1) return false;
  const newList = (newBaseline.crew || []).filter(crew => crew.slotId === slotId);
  if (newList.length !== 1) return false;
  return oldList[0].personId === newList[0].personId;
}

/** One stable cast identity retained only when the same Board ID key still
 *  carries the same captured name (a recycled Board ID is a different person). */
export function castIdentityRetained(
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  key: string,
): boolean {
  const oldList = (oldBaseline.cast || []).filter(cast => cast.key === key);
  if (oldList.length !== 1) return false;
  const newList = (newBaseline.cast || []).filter(cast => cast.key === key);
  if (newList.length !== 1) return false;
  return oldList[0].name === newList[0].name;
}

/** Stable synthetic identity for recorded cast work kept after removal. The
 *  captured Board ID + name pair survives repeated regenerations and cannot
 *  collide with a recycled live Board ID. */
export function removedCastRetainedKey(cast: Pick<DailyReportBaselineElement, 'key' | 'name'>): string {
  return `removed:${encodeURIComponent(cast.key)}:${encodeURIComponent(cast.name || '')}`;
}

/** Assignment and person key for a removed cast row in pay rows/snapshots. */
export function removedCastAssignmentKey(cast: Pick<DailyReportBaselineElement, 'key' | 'name'>): string {
  return `cast:${removedCastRetainedKey(cast)}`;
}

function pickStored<T>(map: Record<string, T> | undefined, keys: readonly string[]): T | undefined {
  if (!map) return undefined;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
    const value = map[key];
    if (value !== undefined) return value;
  }
  return undefined;
}

function uniqueKeys(keys: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export interface RemovedCastPayCarry {
  /** Assignment/person key on the refreshed report. */
  toKey: string;
  /** Stored snapshot keys to read, in priority order. */
  fromKeys: string[];
}

/**
 * Map frozen pay keys for cast identities that stay removed or return to the
 * refreshed baseline. The old synthetic retained key is checked first so a
 * recycled Board ID can never lend its current terms to the removed person.
 */
export function removedCastPayCarries(
  priorRemovedCast: readonly DailyReportRemovedCast[] = [],
  removedCast: readonly DailyReportRemovedCast[] = [],
  newBaseline: DailyReportBaseline | undefined,
): { removed: RemovedCastPayCarry[]; restored: RemovedCastPayCarry[] } {
  const removed = removedCast.map(entry => ({
    toKey: removedCastAssignmentKey(entry),
    fromKeys: uniqueKeys([removedCastAssignmentKey(entry), `cast:${entry.key}`]),
  }));
  const removedIds = new Set(removedCast.map(entry => removedCastRetainedKey(entry)));
  const activeCast = newBaseline?.cast || [];
  const restored: RemovedCastPayCarry[] = [];
  for (const entry of priorRemovedCast) {
    if (removedIds.has(removedCastRetainedKey(entry))) continue;
    const matches = activeCast.filter(cast => cast.key === entry.key);
    if (matches.length !== 1 || matches[0].name !== entry.name) continue;
    const toKey = `cast:${entry.key}`;
    restored.push({
      toKey,
      fromKeys: uniqueKeys([removedCastAssignmentKey(entry), toKey]),
    });
  }
  return { removed, restored };
}

export interface PayIdentityMismatch {
  /** Assignment key (`crew:<slotId>` / `cast:<key>`). */
  key: string;
  kind: 'crew' | 'cast';
  oldName: string;
  newName: string;
  oldPersonKey: string;
  newPersonKey: string;
}

/** Same assignment key, different person: a crew slot swapped occupants or a
 *  mutable cast Board ID was reused. Never infer the saved identity still
 *  matches — callers must flag these instead of carrying old terms. */
export function payIdentityMismatches(
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
): Map<string, PayIdentityMismatch> {
  const mismatches = new Map<string, PayIdentityMismatch>();
  const oldSlots = new Set((oldBaseline.crew || []).map(crew => crew.slotId));
  for (const slotId of oldSlots) {
    if (!slotId) continue;
    const oldList = (oldBaseline.crew || []).filter(crew => crew.slotId === slotId);
    const newList = (newBaseline.crew || []).filter(crew => crew.slotId === slotId);
    if (oldList.length !== 1 || newList.length !== 1) continue;
    const oldCrew = oldList[0];
    const newCrew = newList[0];
    if (oldCrew.personId === newCrew.personId) continue;
    mismatches.set(`crew:${slotId}`, {
      key: `crew:${slotId}`,
      kind: 'crew',
      oldName: oldCrew.name || oldCrew.personId,
      newName: newCrew.name || newCrew.personId,
      oldPersonKey: `crew:${oldCrew.personId}`,
      newPersonKey: `crew:${newCrew.personId}`,
    });
  }
  const oldCastKeys = new Set((oldBaseline.cast || []).map(cast => cast.key));
  for (const key of oldCastKeys) {
    if (!key) continue;
    const oldList = (oldBaseline.cast || []).filter(cast => cast.key === key);
    const newList = (newBaseline.cast || []).filter(cast => cast.key === key);
    if (oldList.length !== 1 || newList.length !== 1) continue;
    const oldCast = oldList[0];
    const newCast = newList[0];
    if (oldCast.name === newCast.name) continue;
    mismatches.set(`cast:${key}`, {
      key: `cast:${key}`,
      kind: 'cast',
      oldName: oldCast.name || key,
      newName: newCast.name || key,
      oldPersonKey: `cast:${key}`,
      newPersonKey: `cast:${key}`,
    });
  }
  return mismatches;
}

function mismatchIssue(mismatch: PayIdentityMismatch): string {
  const kind = mismatch.kind === 'crew' ? 'crew slot' : 'cast ID';
  return `Pay identity mismatch — saved ${kind} terms belonged to ${mismatch.oldName}, now ${mismatch.newName}; review terms`;
}

function mismatchPersonKeys(mismatches: Map<string, PayIdentityMismatch>): Set<string> {
  const keys = new Set<string>();
  for (const mismatch of mismatches.values()) {
    keys.add(mismatch.oldPersonKey);
    keys.add(mismatch.newPersonKey);
  }
  return keys;
}

function baselinePersonKeys(baseline: DailyReportBaseline): Set<string> {
  const keys = new Set<string>();
  for (const crew of baseline.crew || []) keys.add(`crew:${crew.personId}`);
  for (const cast of baseline.cast || []) keys.add(`cast:${cast.key}`);
  return keys;
}

function personIdentityRetained(
  key: string,
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
): boolean {
  if (key.startsWith('crew:')) {
    const personId = key.slice('crew:'.length);
    return (oldBaseline.crew || []).some(crew => crew.personId === personId)
      && (newBaseline.crew || []).some(crew => crew.personId === personId);
  }
  if (key.startsWith('cast:')) {
    return castIdentityRetained(oldBaseline, newBaseline, key.slice('cast:'.length));
  }
  return false;
}

/** Filter a stored settings snapshot to the new report's population, keeping
 *  stored context only for stable retained identities. */
interface RemovedCrewPayKey {
  toKey: string;
  fromKey: string;
  personKey: string;
  dept: string;
}

function removedCrewPayKeys(removed: readonly DailyReportBaselineCrew[]): RemovedCrewPayKey[] {
  return removed.map(crew => {
    const slot = crew.slotId || '';
    const prefix = 'removed:';
    const suffix = `:${crew.personId || ''}`;
    let fromKey = '';
    if (slot.startsWith(prefix) && slot.endsWith(suffix)) {
      const oldSlot = slot.slice(prefix.length, slot.length - suffix.length);
      if (oldSlot) fromKey = `crew:${oldSlot}`;
    }
    return {
      toKey: `crew:${slot}`,
      fromKey,
      personKey: `crew:${crew.personId}`,
      dept: crew.dept || '',
    };
  });
}

function filterStoredSettings(
  settings: PaySettings | undefined,
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  mismatches: Map<string, PayIdentityMismatch>,
  removedCrew: readonly DailyReportBaselineCrew[] = [],
  castCarries: { removed: RemovedCastPayCarry[]; restored: RemovedCastPayCarry[] } = { removed: [], restored: [] },
): PaySettings {
  const stored = settings || { profiles: [] };
  const blockedPeople = mismatchPersonKeys(mismatches);
  const removedInfo = removedCrewPayKeys(removedCrew);
  const removedPeople = new Set(removedInfo.map(info => info.personKey));
  const removedCastByTo = new Map(castCarries.removed.map(carry => [carry.toKey, carry]));
  const restoredCastByTo = new Map(castCarries.restored.map(carry => [carry.toKey, carry]));
  const newDepts = new Set([
    ...(newBaseline.crew || []).map(crew => crew.dept),
    ...removedInfo.map(info => info.dept),
  ].filter(Boolean));
  const departments: Record<string, string> = {};
  for (const [dept, profileId] of Object.entries(stored.departments || {})) {
    if (newDepts.has(dept)) departments[dept] = profileId;
  }
  const people: NonNullable<PaySettings['people']> = {};
  const keys = new Set([
    ...baselinePersonKeys(newBaseline),
    ...removedPeople,
    ...removedCastByTo.keys(),
  ]);
  for (const key of keys) {
    const isRemovedPerson = removedPeople.has(key);
    const removedCast = removedCastByTo.get(key);
    const restoredCast = restoredCastByTo.get(key);
    if (blockedPeople.has(key) && !isRemovedPerson && !removedCast) continue;
    if (!isRemovedPerson && !removedCast && !restoredCast && !personIdentityRetained(key, oldBaseline, newBaseline)) continue;
    const assignment = removedCast
      ? pickStored(stored.people, removedCast.fromKeys)
      : restoredCast
        ? pickStored(stored.people, restoredCast.fromKeys)
        : stored.people?.[key];
    if (assignment && typeof assignment === 'object') people[key] = cloneValue(assignment);
  }
  return {
    profiles: cloneValue(stored.profiles || []),
    ...(Object.keys(departments).length > 0 ? { departments } : {}),
    ...(Object.keys(people).length > 0 ? { people } : {}),
  };
}

function mergeKeepSettings(
  stored: PaySettings | undefined,
  fresh: PaySettings,
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  mismatches: Map<string, PayIdentityMismatch>,
  removedCrew: readonly DailyReportBaselineCrew[] = [],
  castCarries: { removed: RemovedCastPayCarry[]; restored: RemovedCastPayCarry[] } = { removed: [], restored: [] },
): PaySettings {
  const base = filterStoredSettings(
    stored,
    oldBaseline,
    newBaseline,
    mismatches,
    removedCrew,
    castCarries,
  );
  const blockedPeople = mismatchPersonKeys(mismatches);
  const removedInfo = removedCrewPayKeys(removedCrew);
  const profiles = base.profiles.map(profile => cloneValue(profile));
  const seenProfiles = new Set(profiles.map(profile => profile.id));
  for (const profile of fresh.profiles || []) {
    if (!seenProfiles.has(profile.id)) {
      profiles.push(cloneValue(profile));
      seenProfiles.add(profile.id);
    }
  }
  const newDepts = new Set([
    ...(newBaseline.crew || []).map(crew => crew.dept),
    ...removedInfo.map(info => info.dept),
  ].filter(Boolean));
  const departments: Record<string, string> = { ...(base.departments || {}) };
  for (const dept of newDepts) {
    if (departments[dept] !== undefined) continue;
    const freshProfile = fresh.departments?.[dept];
    if (freshProfile !== undefined) departments[dept] = freshProfile;
  }
  const people: NonNullable<PaySettings['people']> = { ...(base.people || {}) };
  for (const key of baselinePersonKeys(newBaseline)) {
    if (blockedPeople.has(key) || people[key]) continue;
    if (personIdentityRetained(key, oldBaseline, newBaseline)) continue;
    const assignment = fresh.people?.[key];
    if (assignment && typeof assignment === 'object') people[key] = cloneValue(assignment);
  }
  // Retained removed crew with recorded work keep their earlier individual
  // agreements even when their old slot was reused by a replacement.
  for (const info of removedInfo) {
    if (people[info.personKey]) continue;
    const assignment = stored?.people?.[info.personKey];
    if (assignment && typeof assignment === 'object') people[info.personKey] = cloneValue(assignment);
  }
  // Removed cast with recorded work keep their frozen individual agreement
  // under the synthetic retained key; returning cast copy it back from there.
  for (const carry of castCarries.removed) {
    if (people[carry.toKey]) continue;
    const assignment = pickStored(stored?.people, carry.fromKeys);
    if (assignment && typeof assignment === 'object') people[carry.toKey] = cloneValue(assignment);
  }
  return {
    profiles,
    ...(Object.keys(departments).length > 0 ? { departments } : {}),
    ...(Object.keys(people).length > 0 ? { people } : {}),
  };
}

function freshSettingsWithMismatchGuard(
  fresh: PaySettings,
  mismatches: Map<string, PayIdentityMismatch>,
): PaySettings {
  const clone = cloneValue(fresh);
  const blocked = mismatchPersonKeys(mismatches);
  if (clone.people) {
    for (const key of Object.keys(clone.people)) {
      if (blocked.has(key)) delete clone.people[key];
    }
    if (Object.keys(clone.people).length === 0) delete clone.people;
  }
  return clone;
}

/** Pay source / override keys retained by stable identity in keep mode. */
export function retainedPayKeys(
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
): Set<string> {
  const keys = new Set<string>();
  const oldSlots = new Set((oldBaseline.crew || []).map(crew => crew.slotId));
  for (const slotId of oldSlots) {
    if (slotId && crewIdentityRetained(oldBaseline, newBaseline, slotId)) {
      keys.add(`crew:${slotId}`);
    }
  }
  const oldCast = new Set((oldBaseline.cast || []).map(cast => cast.key));
  for (const key of oldCast) {
    if (key && castIdentityRetained(oldBaseline, newBaseline, key)) {
      keys.add(`cast:${key}`);
    }
  }
  return keys;
}

/** Keep-mode pay overrides: only overrides for identities still present in
 *  the refreshed baseline survive; replacements/recycled keys start clean. */
export function carryPayOverrides(
  report: DailyReport,
  currentBaseline: DailyReportBaseline,
): Record<string, PayAssignment> | undefined {
  const old = report.payOverrides;
  if (!old || typeof old !== 'object') return undefined;
  const out: Record<string, PayAssignment> = {};
  for (const [key, assignment] of Object.entries(old)) {
    if (!assignment || typeof assignment !== 'object') continue;
    let retained = false;
    if (key.startsWith('crew:')) {
      retained = crewIdentityRetained(report.baseline, currentBaseline, key.slice('crew:'.length));
    } else if (key.startsWith('cast:')) {
      retained = castIdentityRetained(report.baseline, currentBaseline, key.slice('cast:'.length));
    }
    if (!retained) continue;
    out[key] = cloneValue(assignment);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Pure keep-mode carry of captured pay sources for retained identities. New
 *  identities are filled in by the store reducer from the trusted project
 *  capture (never from an actor payload). Removed cast with recorded work keep
 *  their frozen sources/settings under the synthetic retained key; a cast that
 *  returns to the refreshed baseline moves those frozen terms back. */
export function carryPayTerms(
  pay: CapturedPay | undefined,
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  removedCast: readonly DailyReportRemovedCast[] = [],
  priorRemovedCast: readonly DailyReportRemovedCast[] = [],
): CapturedPay | undefined {
  if (!pay) return undefined;
  const retained = retainedPayKeys(oldBaseline, newBaseline);
  const mismatches = payIdentityMismatches(oldBaseline, newBaseline);
  const castCarries = removedCastPayCarries(priorRemovedCast, removedCast, newBaseline);
  const sources: CapturedPay['sources'] = {};
  for (const key of Object.keys(pay.sources || {})) {
    if (!retained.has(key)) continue;
    const source = pay.sources[key];
    if (source) sources[key] = cloneValue(source);
  }
  for (const carry of castCarries.restored) {
    if (sources[carry.toKey]) continue;
    const source = pickStored(pay.sources, carry.fromKeys);
    if (source) sources[carry.toKey] = cloneValue(source);
  }
  for (const carry of castCarries.removed) {
    if (sources[carry.toKey]) continue;
    const source = pickStored(pay.sources, carry.fromKeys);
    if (source) sources[carry.toKey] = cloneValue(source);
  }
  return {
    currency: pay.currency,
    settings: filterStoredSettings(
      pay.settings,
      oldBaseline,
      newBaseline,
      mismatches,
      [],
      castCarries,
    ),
    sources,
  };
}

/**
 * Merge a fresh trusted project capture with the prior report's frozen pay:
 * keep mode freezes terms/settings for retained identities and uses fresh
 * terms for new identities; fresh mode uses the new capture throughout.
 * Identity mismatches (crew swap / mutable cast ID reuse) flag the source and
 * drop that person's inherited personal terms instead of inferring a match.
 * Removed crew/cast with recorded work keep their frozen terms under synthetic
 * keys; returning cast recover their frozen terms from the synthetic key.
 */
export function mergeRegeneratedPay(
  storedPay: CapturedPay | undefined,
  freshPay: CapturedPay,
  oldBaseline: DailyReportBaseline,
  newBaseline: DailyReportBaseline,
  mode: 'keep' | 'fresh',
  removedCrew: readonly DailyReportBaselineCrew[] = [],
  removedCast: readonly DailyReportRemovedCast[] = [],
  priorRemovedCast: readonly DailyReportRemovedCast[] = [],
): CapturedPay {
  const mismatches = payIdentityMismatches(oldBaseline, newBaseline);
  if (mode === 'fresh' || !storedPay) {
    const fresh = cloneValue(freshPay);
    for (const [key, mismatch] of mismatches) {
      const source = fresh.sources?.[key];
      fresh.sources[key] = {
        ...(source?.stages ? { stages: cloneValue(source.stages) } : {}),
        issue: mismatchIssue(mismatch),
      };
    }
    fresh.settings = freshSettingsWithMismatchGuard(fresh.settings, mismatches);
    return fresh;
  }
  const retained = retainedPayKeys(oldBaseline, newBaseline);
  const castCarries = removedCastPayCarries(priorRemovedCast, removedCast, newBaseline);
  const restoredCastByTo = new Map(castCarries.restored.map(carry => [carry.toKey, carry]));
  const sources: CapturedPay['sources'] = {};
  for (const key of Object.keys(freshPay.sources || {})) {
    const mismatch = mismatches.get(key);
    if (mismatch) {
      const source = freshPay.sources[key];
      sources[key] = {
        ...(source?.stages ? { stages: cloneValue(source.stages) } : {}),
        issue: mismatchIssue(mismatch),
      };
      continue;
    }
    const restored = restoredCastByTo.get(key);
    const frozen = retained.has(key)
      ? storedPay.sources?.[key]
      : restored
        ? pickStored(storedPay.sources, restored.fromKeys)
        : undefined;
    const source = frozen || freshPay.sources[key];
    if (source) sources[key] = cloneValue(source);
  }
  for (const key of Object.keys(storedPay.sources || {})) {
    if (!retained.has(key) || sources[key]) continue;
    const source = storedPay.sources[key];
    if (source) sources[key] = cloneValue(source);
  }
  for (const info of removedCrewPayKeys(removedCrew)) {
    if (sources[info.toKey]) continue;
    const source = storedPay.sources?.[info.toKey]
      ?? (info.fromKey ? storedPay.sources?.[info.fromKey] : undefined);
    if (source) sources[info.toKey] = cloneValue(source);
  }
  for (const carry of castCarries.removed) {
    if (sources[carry.toKey]) continue;
    const source = pickStored(storedPay.sources, carry.fromKeys);
    if (source) sources[carry.toKey] = cloneValue(source);
  }
  return {
    currency: storedPay.currency,
    settings: mergeKeepSettings(
      storedPay.settings,
      freshPay.settings,
      oldBaseline,
      newBaseline,
      mismatches,
      removedCrew,
      castCarries,
    ),
    sources,
  };
}

