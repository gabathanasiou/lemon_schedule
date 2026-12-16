import type {
  DailyReport,
  DailyReportActualFields,
  DailyReportActuals,
  DailyReportBaseline,
  DailyReportBaselineBreak,
  DailyReportBaselineCrew,
  DailyReportBaselineElement,
  DailyReportBaselineResource,
  DailyReportBaselineScene,
  DailyReportRemovedCast,
  DailyReportRemovedResource,
  DailyReportResourceActual,
} from '../types';
import { normalizeResourceActual, resourceKey } from './dailyReportResources';
import {
  carryPayOverrides,
  carryPayTerms,
  removedCastPayCarries,
  removedCastRetainedKey,
} from './dailyReportPayRegeneration';
import type { PayAssignment } from './payTypes';

export {
  payIdentityMismatches,
  retainedPayKeys,
  carryPayTerms,
  mergeRegeneratedPay,
  removedCastRetainedKey,
  removedCastAssignmentKey,
  removedCastPayCarries,
  type PayIdentityMismatch,
} from './dailyReportPayRegeneration';

/**
 * RM-361 Daily Production Report — Wave 1 pure regeneration model.
 *
 * Compares a saved report baseline with a freshly captured current baseline,
 * and builds the next draft revision. No DOM, no store, no clock/uuid calls.
 * The actor supplies `current` (createDailyReport with the latest day/source/
 * timestamp); this module only preserves identity and remaps recorded work.
 */

export type RegenerationMode = 'keep' | 'fresh';

export interface DailyReportChange {
  kind: 'updated' | 'added' | 'removed' | 'review';
  label: string;
  before: string;
  after: string;
  outcome: string;
}

export interface DailyReportComparison {
  changes: DailyReportChange[];
  recordedCount: number;
}

/** Store-owned augmentation kept structural so this module stays pure. */
type DailyReportWithLineage = DailyReport & {
  history?: Omit<DailyReport, 'history'>[];
};

export const REMOVED_CREW_NOTE = 'No longer scheduled';
const REMOVED_SLOT_PREFIX = 'removed:';
const UNKNOWN_REMOVED_SUFFIX = ':unknown';

function cloneValue<T>(value: T): T {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function cleanFields(fields: DailyReportActualFields | undefined): DailyReportActualFields | undefined {
  if (!fields || typeof fields !== 'object') return undefined;
  const out: DailyReportActualFields = {};
  if (typeof fields.call === 'string' && fields.call.trim()) out.call = fields.call;
  if (typeof fields.wrap === 'string' && fields.wrap.trim()) out.wrap = fields.wrap;
  if (fields.lunch) out.lunch = cloneValue(fields.lunch);
  if (typeof fields.note === 'string' && fields.note.trim()) out.note = fields.note;
  return Object.keys(out).length ? out : undefined;
}

function cleanPlannedStages(stages: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!stages || typeof stages !== 'object' || Array.isArray(stages)) return undefined;
  const out: Record<string, string> = {};
  for (const stageKey of Object.keys(stages).sort()) {
    const key = String(stageKey ?? '').trim();
    const value = stages[stageKey];
    if (!key || typeof value !== 'string') continue;
    const time = value.trim();
    if (time) out[key] = time;
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanRemovedResources(list: DailyReportRemovedResource[] | undefined): DailyReportRemovedResource[] {
  if (!Array.isArray(list)) return [];
  const byKey = new Map<string, DailyReportRemovedResource>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const category = typeof raw.category === 'string' ? raw.category.trim() : '';
    const key = typeof raw.key === 'string' ? raw.key.trim() : '';
    if (!category || !key) continue;
    const qualified = resourceKey(category, key);
    if (byKey.has(qualified)) continue;
    const actual = normalizeResourceActual(raw.actual);
    if (!actual) continue;
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : key;
    const boardId = typeof raw.boardId === 'string' && raw.boardId.trim() ? raw.boardId.trim() : undefined;
    const plannedStages = cleanPlannedStages(raw.plannedStages);
    const entry: DailyReportRemovedResource = {
      category,
      key,
      name,
      ...(boardId ? { boardId } : {}),
      ...(plannedStages ? { plannedStages } : {}),
      actual,
    };
    byKey.set(qualified, entry);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => entry);
}

function cleanRemovedCast(list: DailyReportRemovedCast[] | undefined): DailyReportRemovedCast[] {
  if (!Array.isArray(list)) return [];
  const byKey = new Map<string, DailyReportRemovedCast>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const key = typeof raw.key === 'string' ? raw.key.trim() : '';
    if (!key) continue;
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : key;
    const actual = cleanFields(raw.actual);
    if (!actual) continue;
    const retainedKey = removedCastRetainedKey({ key, name });
    if (byKey.has(retainedKey)) continue;
    const boardId = typeof raw.boardId === 'string' && raw.boardId.trim() ? raw.boardId.trim() : undefined;
    const plannedCall = typeof raw.plannedCall === 'string' ? raw.plannedCall.trim() : '';
    const category = typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : 'cast';
    const entry: DailyReportRemovedCast = {
      category,
      key,
      name,
      ...(boardId ? { boardId } : {}),
      plannedCall,
      ...(raw.added ? { added: true } : {}),
      actual,
    };
    byKey.set(retainedKey, entry);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => entry);
}

function cleanActuals(actuals: DailyReportActuals | undefined): DailyReportActuals {
  const out: DailyReportActuals = {};
  if (!actuals) return out;
  const cast: Record<string, DailyReportActualFields> = {};
  for (const [key, fields] of Object.entries(actuals.cast || {})) {
    if (!key) continue;
    const clean = cleanFields(fields);
    if (clean) cast[key] = clean;
  }
  if (Object.keys(cast).length) out.cast = cast;
  const removedCast = cleanRemovedCast(actuals.removedCast);
  if (removedCast.length) out.removedCast = removedCast;
  const day = cleanFields(actuals.day);
  if (day) out.day = day;
  const departments: Record<string, DailyReportActualFields> = {};
  for (const [key, fields] of Object.entries(actuals.departments || {})) {
    const clean = cleanFields(fields);
    if (clean) departments[key] = clean;
  }
  if (Object.keys(departments).length) out.departments = departments;
  const assignments: Record<string, DailyReportActualFields> = {};
  for (const [key, fields] of Object.entries(actuals.assignments || {})) {
    const clean = cleanFields(fields);
    if (clean) assignments[key] = clean;
  }
  if (Object.keys(assignments).length) out.assignments = assignments;
  const resources: Record<string, DailyReportResourceActual> = {};
  for (const key of Object.keys(actuals.resources || {}).sort()) {
    if (!key) continue;
    const clean = normalizeResourceActual(actuals.resources?.[key]);
    if (clean) resources[key] = clean;
  }
  if (Object.keys(resources).length) out.resources = resources;
  const removedResources = cleanRemovedResources(actuals.removedResources);
  if (removedResources.length) out.removedResources = removedResources;
  return out;
}

/** One recorded scope entry (day / department / assignment / cast / resource) = one entry. */
function recordedEntryCount(actuals: DailyReportActuals | undefined): number {
  const clean = cleanActuals(actuals);
  let count = clean.day ? 1 : 0;
  count += Object.keys(clean.cast || {}).length;
  count += (clean.removedCast || []).length;
  count += Object.keys(clean.departments || {}).length;
  count += Object.keys(clean.assignments || {}).length;
  count += Object.keys(clean.resources || {}).length;
  count += (clean.removedResources || []).length;
  return count;
}

function hasRecordedFields(fields: DailyReportActualFields | undefined): boolean {
  return !!cleanFields(fields);
}

/** Stable, distinct key for a removed person's recorded assignment. */
function retainedCrewSlotId(slotId: string, personId: string): string {
  return `${REMOVED_SLOT_PREFIX}${slotId}:${personId}`;
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

function mergeFields(
  map: Record<string, DailyReportActualFields>,
  key: string,
  fields: DailyReportActualFields,
): void {
  const existing = map[key];
  map[key] = existing ? { ...existing, ...cloneValue(fields) } : cloneValue(fields);
}

function snapshotRevision(report: DailyReportWithLineage): Omit<DailyReport, 'history'> {
  const copy: Record<string, unknown> = { ...report };
  delete copy.history;
  return cloneValue(copy) as Omit<DailyReport, 'history'>;
}

function parseResourceKey(key: string): { category: string; key: string } | null {
  try {
    const parsed = JSON.parse(key);
    if (
      Array.isArray(parsed)
      && parsed.length === 2
      && typeof parsed[0] === 'string'
      && typeof parsed[1] === 'string'
      && parsed[0]
      && parsed[1]
    ) {
      return { category: parsed[0], key: parsed[1] };
    }
  } catch {
    // Malformed legacy key — ignored below.
  }
  return null;
}

/** Keep-mode resource remap: recorded facts for resources still in the new
 *  baseline stay keyed by their qualified key; facts for resources no longer
 *  planned are retained once as deterministic removedResources metadata +
 *  fact (never nested history). Facts previously retained also carry forward
 *  (or return to `resources` when the resource reappears in the plan). */
function carryResources(
  report: DailyReport,
  oldActuals: DailyReportActuals,
  nextBaseline: DailyReportBaseline,
): { resources?: Record<string, DailyReportResourceActual>; removedResources?: DailyReportRemovedResource[] } {
  const oldBaselineByKey = new Map<string, DailyReportBaselineResource>();
  for (const resource of report.baseline?.resources || []) {
    if (!resource || typeof resource.category !== 'string' || typeof resource.key !== 'string') continue;
    const key = resourceKey(resource.category, resource.key);
    if (!oldBaselineByKey.has(key)) oldBaselineByKey.set(key, resource);
  }
  const newKeys = new Set<string>();
  for (const resource of nextBaseline.resources || []) {
    if (!resource || typeof resource.category !== 'string' || typeof resource.key !== 'string') continue;
    newKeys.add(resourceKey(resource.category, resource.key));
  }
  const removedByKey = new Map<string, DailyReportRemovedResource>();
  for (const entry of oldActuals.removedResources || []) {
    const key = resourceKey(entry.category, entry.key);
    if (!removedByKey.has(key)) removedByKey.set(key, entry);
  }

  // Collect prior recorded facts (active + already-retained), one per key.
  const facts = new Map<string, DailyReportResourceActual>();
  for (const [key, actual] of Object.entries(oldActuals.resources || {})) {
    if (!key || !actual) continue;
    facts.set(key, cloneValue(actual));
  }
  for (const [key, entry] of removedByKey) {
    if (!facts.has(key) && entry.actual) facts.set(key, cloneValue(entry.actual));
  }

  const resources: Record<string, DailyReportResourceActual> = {};
  const removed: DailyReportRemovedResource[] = [];
  for (const key of [...facts.keys()].sort()) {
    const actual = facts.get(key)!;
    if (newKeys.has(key)) {
      resources[key] = cloneValue(actual);
      continue;
    }
    const oldResource = oldBaselineByKey.get(key);
    const priorRemoved = removedByKey.get(key);
    let category = '';
    let resourceId = '';
    let name = '';
    let boardId: string | undefined;
    let plannedStages: Record<string, string> | undefined;
    if (oldResource) {
      category = oldResource.category;
      resourceId = oldResource.key;
      name = oldResource.name;
      boardId = oldResource.boardId;
      plannedStages = oldResource.plannedStages;
    } else if (priorRemoved) {
      category = priorRemoved.category;
      resourceId = priorRemoved.key;
      name = priorRemoved.name;
      boardId = priorRemoved.boardId;
      plannedStages = priorRemoved.plannedStages;
    } else {
      // Orphan legacy actual with no baseline metadata: recover the qualified
      // identity from the key so its recorded facts are never dropped.
      const parsed = parseResourceKey(key);
      if (!parsed) continue;
      category = parsed.category;
      resourceId = parsed.key;
      name = parsed.key;
    }
    const cleanStages = cleanPlannedStages(plannedStages);
    const cleanBoard = typeof boardId === 'string' && boardId.trim() ? boardId.trim() : undefined;
    const entry: DailyReportRemovedResource = {
      category,
      key: resourceId,
      name: typeof name === 'string' && name.trim() ? name.trim() : resourceId,
      ...(cleanBoard ? { boardId: cleanBoard } : {}),
      ...(cleanStages ? { plannedStages: cleanStages } : {}),
      actual: cloneValue(actual),
    };
    removed.push(entry);
  }

  const out: {
    resources?: Record<string, DailyReportResourceActual>;
    removedResources?: DailyReportRemovedResource[];
  } = {};
  if (Object.keys(resources).length) out.resources = resources;
  if (removed.length) out.removedResources = removed;
  return out;
}

/** Keep-mode cast actuals: preserve recorded fields for the same cast identity
 *  (key + captured name); removed/replaced cast with recorded work stay in
 *  `removedCast` under their original metadata, never on a recycled Board ID. */
function carryCastState(
  report: DailyReport,
  currentBaseline: DailyReportBaseline,
): { cast?: Record<string, DailyReportActualFields>; removedCast?: DailyReportRemovedCast[] } {
  const active: Record<string, DailyReportActualFields> = {};
  const removed = new Map<string, DailyReportRemovedCast>();
  const oldCast = report.baseline?.cast || [];
  const newCast = currentBaseline.cast || [];
  const newByKey = groupBy(newCast, cast => cast.key);

  const rememberRemoved = (element: DailyReportBaselineElement, fields: DailyReportActualFields) => {
    const name = typeof element.name === 'string' && element.name.trim() ? element.name.trim() : element.key;
    const id = removedCastRetainedKey({ key: element.key, name });
    if (removed.has(id)) return;
    removed.set(id, {
      category: element.category || 'cast',
      key: element.key,
      name,
      ...(element.boardId ? { boardId: element.boardId } : {}),
      plannedCall: element.plannedCall || '',
      ...(element.added ? { added: true } : {}),
      actual: cloneValue(fields),
    });
  };

  for (const [rawKey, rawFields] of Object.entries(report.actuals?.cast || {})) {
    if (!rawKey) continue;
    const fields = cleanFields(rawFields);
    if (!fields) continue;
    const directKey = oldCast.some(cast => cast.key === rawKey)
      ? rawKey
      : rawKey.startsWith('cast:')
        ? rawKey.slice('cast:'.length)
        : rawKey;
    const oldList = oldCast.filter(cast => cast.key === directKey);
    if (oldList.length !== 1) continue;
    const oldElement = oldList[0];
    const newList = newByKey.get(directKey) || [];
    if (newList.length === 1 && newList[0].name === oldElement.name) {
      mergeFields(active, directKey, fields);
    } else {
      rememberRemoved(oldElement, fields);
    }
  }

  for (const entry of cleanRemovedCast(report.actuals?.removedCast)) {
    const id = removedCastRetainedKey(entry);
    const newList = newByKey.get(entry.key) || [];
    if (newList.length === 1 && newList[0].name === entry.name) {
      // The same cast identity returned to the live plan: restore its recorded
      // work to the active key (still once, never alongside a removed row).
      if (!active[entry.key]) active[entry.key] = cloneValue(entry.actual);
      continue;
    }
    if (!removed.has(id)) {
      removed.set(id, {
        category: entry.category,
        key: entry.key,
        name: entry.name,
        ...(entry.boardId ? { boardId: entry.boardId } : {}),
        plannedCall: entry.plannedCall,
        ...(entry.added ? { added: true } : {}),
        actual: cloneValue(entry.actual),
      });
    }
  }

  const removedList = [...removed.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => entry);
  return {
    ...(Object.keys(active).length ? { cast: active } : {}),
    ...(removedList.length ? { removedCast: removedList } : {}),
  };
}

/** Removed cast with recorded work, reconstructed from the retained actuals
 *  metadata. Entries whose exact identity is active again are excluded. */
export function removedReportCast(report: DailyReport): DailyReportRemovedCast[] {
  const active = report.baseline?.cast || [];
  return cleanRemovedCast(report.actuals?.removedCast).filter(entry => {
    const sameKey = active.filter(cast => cast.key === entry.key);
    return !(sameKey.length === 1 && sameKey[0].name === entry.name);
  });
}

/** Remap recorded actuals onto the current plan (keep mode). Sparse explicit
 *  values stay sparse: nothing inherited is materialised into an actual, and
 *  a replacement never receives the previous person's values. */
function carryActuals(report: DailyReport, currentBaseline: DailyReportBaseline): DailyReportActuals {
  const old = cleanActuals(report.actuals);
  const out: DailyReportActuals = {};
  if (old.day) out.day = cloneValue(old.day);
  if (old.departments && Object.keys(old.departments).length) {
    out.departments = cloneValue(old.departments);
  }

  const assignments: Record<string, DailyReportActualFields> = {};
  const oldCrewBySlot = groupBy(report.baseline.crew || [], crew => crew.slotId);
  const newCrewBySlot = groupBy(currentBaseline.crew || [], crew => crew.slotId);
  const newSlots = new Set((currentBaseline.crew || []).map(crew => crew.slotId));

  // Map retained keys back to their owner using all recorded snapshots, so a
  // person who returns to the same active assignment gets their OWN fields
  // restored instead of staying hidden under a removed key.
  const retainedOwners = new Map<string, { slotId: string; personId: string }>();
  const rememberOwner = (crew: DailyReportBaselineCrew) => {
    if (!crew.slotId || !crew.personId || crew.slotId.startsWith(REMOVED_SLOT_PREFIX)) return;
    retainedOwners.set(retainedCrewSlotId(crew.slotId, crew.personId), {
      slotId: crew.slotId,
      personId: crew.personId,
    });
  };
  for (const crew of report.baseline.crew || []) rememberOwner(crew);
  for (const snapshot of (report as DailyReportWithLineage).history || []) {
    for (const crew of snapshot.baseline?.crew || []) rememberOwner(crew);
  }

  for (const [key, fields] of Object.entries(old.assignments || {})) {
    if (!fields) continue;
    if (key.startsWith(REMOVED_SLOT_PREFIX)) {
      const owner = retainedOwners.get(key);
      if (owner) {
        const activeList = newCrewBySlot.get(owner.slotId) || [];
        if (activeList.length === 1 && activeList[0].personId === owner.personId) {
          // Same person is active in the same assignment again: restore their
          // own recorded fields to the active identity (no duplicate key).
          mergeFields(assignments, owner.slotId, fields);
          continue;
        }
      }
      // Otherwise keep the removed assignment under the same stable key.
      const safeKey = newSlots.has(key) ? `${REMOVED_SLOT_PREFIX}${key}` : key;
      mergeFields(assignments, safeKey, fields);
      continue;
    }
    const oldCrewList = oldCrewBySlot.get(key) || [];
    const oldCrew = oldCrewList.length === 1 ? oldCrewList[0] : undefined;
    if (oldCrew) {
      const newCrewList = newCrewBySlot.get(key) || [];
      if (newCrewList.length === 1 && newCrewList[0].personId === oldCrew.personId) {
        // Same assignment identity + same person: keep explicit actuals in place.
        mergeFields(assignments, key, fields);
      } else {
        // Removed, replaced, or ambiguous: retain with the original person only.
        const retainedKey = retainedCrewSlotId(oldCrew.slotId, oldCrew.personId);
        mergeFields(assignments, retainedKey, fields);
      }
    } else {
      const newCrewList = newCrewBySlot.get(key) || [];
      if (newCrewList.length === 0) {
        // Report-only / orphan assignment not colliding with a current slot.
        mergeFields(assignments, key, fields);
      } else {
        // Slot reused but no baseline crew metadata to identify the owner:
        // never attach it to the new occupant.
        mergeFields(assignments, `${REMOVED_SLOT_PREFIX}${key}${UNKNOWN_REMOVED_SUFFIX}`, fields);
      }
    }
  }

  if (Object.keys(assignments).length) out.assignments = assignments;
  const carriedResources = carryResources(report, old, currentBaseline);
  if (carriedResources.resources) out.resources = carriedResources.resources;
  if (carriedResources.removedResources) out.removedResources = carriedResources.removedResources;
  return out;
}

function markRemovedCrew(crew: DailyReportBaselineCrew, retainedSlotId: string): DailyReportBaselineCrew {
  const existingNote = (crew.note || '').trim();
  const note = existingNote.includes(REMOVED_CREW_NOTE)
    ? existingNote
    : existingNote
      ? `${existingNote} · ${REMOVED_CREW_NOTE}`
      : REMOVED_CREW_NOTE;
  return {
    ...cloneValue(crew),
    slotId: retainedSlotId,
    noCall: true,
    note,
  };
}

/**
 * Crew rows retained from prior revisions because they had recorded work and
 * are no longer in the current baseline. The baseline itself stays pristine;
 * these are reconstructed from the flat history snapshots and the distinct
 * retained assignment keys, and marked "No longer scheduled" with `noCall`.
 */
export function removedReportCrew(report: DailyReport): DailyReportBaselineCrew[] {
  const r = report as DailyReportWithLineage;
  const actuals = cleanActuals(r.actuals);
  const assignments = actuals.assignments || {};
  const baselineCrew = r.baseline?.crew || [];
  const removed: DailyReportBaselineCrew[] = [];
  const seen = new Set<string>();
  const history = r.history || [];

  // Newest snapshot first: if the same person/slot changed department, role
  // or label before removal, the most recent captured metadata wins.
  for (let i = history.length - 1; i >= 0; i--) {
    const snapshot = history[i];
    for (const crew of snapshot.baseline?.crew || []) {
      const retainedKey = crew.slotId.startsWith(REMOVED_SLOT_PREFIX)
        ? crew.slotId
        : retainedCrewSlotId(crew.slotId, crew.personId);
      if (!hasRecordedFields(assignments[retainedKey]) || seen.has(retainedKey)) continue;
      const stillScheduled = baselineCrew.some(current =>
        current.slotId === crew.slotId && current.personId === crew.personId);
      if (stillScheduled) continue;
      seen.add(retainedKey);
      removed.push(markRemovedCrew(crew, retainedKey));
    }
  }
  return removed;
}

/**
 * Build the next draft revision on the SAME report identity.
 * - Original `id`, `createdAt`, `productionDayId` and status are preserved.
 * - `revision` increments; the previous revision is appended (flat, no nested
 *   history) to `history` for both modes.
 * - `source` and `baseline` come from `current` (latest day/source/timestamp)
 *   and the baseline is cloned pristine.
 * - `keep` carries recorded actuals onto matching stable identities; removed
 *   crew with recorded work are retained under distinct stable keys.
 * - `fresh` clears actuals but still retains the prior revision in history.
 */
export function regenerateDailyReport(
  report: DailyReport,
  current: DailyReport,
  mode: RegenerationMode,
): DailyReport {
  const oldReport = report as DailyReportWithLineage;
  const nextBaseline = cloneValue(current.baseline);
  const history = [
    ...(oldReport.history || []).map(snapshot => cloneValue(snapshot)),
    snapshotRevision(oldReport),
  ];
  const actuals = mode === 'keep' ? carryActuals(report, nextBaseline) : {};
  if (mode === 'keep') {
    const castState = carryCastState(report, nextBaseline);
    if (castState.cast) actuals.cast = castState.cast;
    if (castState.removedCast) actuals.removedCast = castState.removedCast;
  }
  const priorRemovedCast = cleanRemovedCast(report.actuals?.removedCast);
  const nextRemovedCast = cleanRemovedCast(actuals.removedCast);
  const castCarries = mode === 'keep'
    ? removedCastPayCarries(priorRemovedCast, nextRemovedCast, nextBaseline)
    : { removed: [], restored: [] };
  let payOverrides = mode === 'keep' ? carryPayOverrides(report, nextBaseline) : undefined;
  if (mode === 'keep' && report.payOverrides) {
    const combined: Record<string, PayAssignment> = { ...(payOverrides || {}) };
    if (actuals.assignments) {
      const historySnapshots = (oldReport.history || []) as DailyReportWithLineage[];
      const oldCrew = [
        ...(report.baseline?.crew || []),
        ...historySnapshots.slice().reverse().flatMap(snapshot => snapshot.baseline?.crew || []),
      ];
      for (const [key, assignment] of Object.entries(report.payOverrides)) {
        if (!assignment || typeof assignment !== 'object' || combined[key]) continue;
        if (!key.startsWith('crew:')) continue;
        const slot = key.slice('crew:'.length);
        let retainedKey = slot.startsWith(REMOVED_SLOT_PREFIX) ? slot : '';
        if (!retainedKey) {
          const owners = new Set(oldCrew.filter(crew => crew.slotId === slot).map(crew => crew.personId));
          if (owners.size === 1) {
            const personId = [...owners][0];
            const candidate = retainedCrewSlotId(slot, personId);
            if (actuals.assignments[candidate]) retainedKey = candidate;
          }
        }
        if (!retainedKey || !actuals.assignments[retainedKey]) continue;
        combined[`crew:${retainedKey}`] = cloneValue(assignment);
      }
    }
    const pickOverride = (keys: readonly string[]): PayAssignment | undefined => {
      for (const key of keys) {
        const assignment = report.payOverrides?.[key];
        if (assignment && typeof assignment === 'object') return assignment;
      }
      return undefined;
    };
    for (const carry of [...castCarries.removed, ...castCarries.restored]) {
      if (combined[carry.toKey]) continue;
      const assignment = pickOverride(carry.fromKeys);
      if (assignment) combined[carry.toKey] = cloneValue(assignment);
    }
    if (Object.keys(combined).length > 0) payOverrides = combined;
  }
  const pay = mode === 'keep'
    ? carryPayTerms(oldReport.pay, report.baseline, nextBaseline, nextRemovedCast, priorRemovedCast)
    : undefined;
  const source = cloneValue(current.source);
  // The stable production-day identity is preserved from the original report;
  // the current snapshot supplies the refreshed provenance fields only.
  const productionDayId = oldReport.source?.productionDayId || current.source?.productionDayId;
  if (productionDayId) source.productionDayId = productionDayId;
  else delete source.productionDayId;
  const next: DailyReportWithLineage = {
    id: report.id,
    status: report.status || 'draft',
    revision: (report.revision || 1) + 1,
    createdAt: report.createdAt,
    source,
    baseline: nextBaseline,
    actuals,
    history,
  };
  if (payOverrides) next.payOverrides = payOverrides;
  if (pay) next.pay = pay;
  return next;
}

function crewSummary(crew: DailyReportBaselineCrew): string {
  return `${crew.name} · ${crew.plannedCall || '—'}`;
}

function elementSummary(element: DailyReportBaselineElement): string {
  return `${element.name} · ${element.plannedCall || '—'}`;
}

function sceneSummary(scene: DailyReportBaselineScene): string {
  return `Scene ${scene.sceneNumber} · ${scene.callTime || '—'}`;
}

function breakSummary(entry: DailyReportBaselineBreak): string {
  return `${entry.label} · ${entry.durationMin}m · ${entry.time || '—'}`;
}

function elementLabel(prefix: 'Cast' | 'Resource', element: DailyReportBaselineElement): string {
  return prefix === 'Cast'
    ? `Cast · ${element.name}`
    : `Resource · ${element.category} · ${element.name}`;
}

function elementIdentitySummary(element: DailyReportBaselineElement): string {
  const board = (element.boardId || (element.category === 'cast' ? element.key : '') || '').trim();
  const identity = board ? `Board ${board}` : `key ${element.key || '—'}`;
  return `${element.name || '—'} · ${element.plannedCall || '—'} · ${identity}`;
}

type ElementPairClass =
  | { kind: 'exact' }
  | { kind: 'ambig'; reason: 'identity' | 'nameOnly' }
  | null;

/** Classify a candidate pair WITHOUT trusting a mutable Board ID or a mutable
 *  name alone. Confident matches require both the stable-looking identity and
 *  the captured label to agree; anything renamed or recycled is needs review. */
function classifyElementPair(
  old: DailyReportBaselineElement,
  next: DailyReportBaselineElement,
): ElementPairClass {
  if (old.category !== next.category) return null;
  const oldName = (old.name || '').trim();
  const newName = (next.name || '').trim();
  const nameSame = oldName === newName;
  const oldKey = (old.key || '').trim();
  const newKey = (next.key || '').trim();
  const keySame = oldKey === newKey;
  const oldBoard = (old.boardId || '').trim();
  const newBoard = (next.boardId || '').trim();
  const boardSame = !!oldBoard && !!newBoard && oldBoard === newBoard;

  if (old.category === 'cast') {
    // Cast key is the displayed Board ID; add the captured name so a recycled
    // Board ID with a different performer name is never silently matched.
    if (keySame && nameSame) return { kind: 'exact' };
    if (keySame || nameSame || boardSame) return { kind: 'ambig', reason: 'identity' };
    return null;
  }

  const keySameCI = oldKey.toLowerCase() === newKey.toLowerCase();
  const fieldsSame = (old.plannedCall || '') === (next.plannedCall || '')
    && !!old.added === !!next.added;
  if (boardSame && keySameCI && nameSame) return { kind: 'exact' };
  // No Board ID on either side: an unchanged row is a safe no-op; any change
  // in planned fields is only a name match, so it needs review.
  if (!oldBoard && !newBoard && keySameCI && nameSame) {
    return fieldsSame ? { kind: 'exact' } : { kind: 'ambig', reason: 'nameOnly' };
  }
  if (boardSame || keySameCI || nameSame) return { kind: 'ambig', reason: 'identity' };
  return null;
}

function pushIdentityReview(
  prefix: 'Cast' | 'Resource',
  old: DailyReportBaselineElement,
  next: DailyReportBaselineElement,
  reason: 'identity' | 'nameOnly',
  changes: DailyReportChange[],
): void {
  const namePart = old.name === next.name ? old.name : `${old.name} → ${next.name}`;
  changes.push({
    kind: 'review',
    label: `${prefix} identity · ${namePart}`,
    before: elementIdentitySummary(old),
    after: elementIdentitySummary(next),
    outcome: reason === 'nameOnly'
      ? 'Review — matched by name only (no Board ID on both sides); verify identity before applying'
      : 'Review — name or Board ID renamed/reassigned or recycled; verify identity before applying',
  });
}

function compareElements(
  prefix: 'Cast' | 'Resource',
  oldElements: DailyReportBaselineElement[],
  newElements: DailyReportBaselineElement[],
  changes: DailyReportChange[],
): void {
  const oldList = oldElements || [];
  const newList = newElements || [];
  const usedNew = new Set<number>();

  for (const old of oldList) {
    const exact: number[] = [];
    const ambig: { index: number; reason: 'identity' | 'nameOnly' }[] = [];
    newList.forEach((next, index) => {
      if (usedNew.has(index)) return;
      const classified = classifyElementPair(old, next);
      if (!classified) return;
      if (classified.kind === 'exact') exact.push(index);
      else ambig.push({ index, reason: classified.reason });
    });

    if (exact.length === 1) {
      usedNew.add(exact[0]);
      compareElementPair(prefix, old, newList[exact[0]], changes);
      continue;
    }
    if (exact.length > 1) {
      // Duplicate identical identities: one review only, never duplicate rows.
      for (const index of exact) usedNew.add(index);
      changes.push({
        kind: 'review',
        label: `${prefix} identity duplicate · ${old.name}`,
        before: elementIdentitySummary(old),
        after: exact.map(index => elementIdentitySummary(newList[index])).join('; '),
        outcome: 'Review — duplicate resource identity; verify the match before applying',
      });
      continue;
    }
    if (ambig.length > 0) {
      const picked = ambig[0];
      usedNew.add(picked.index);
      pushIdentityReview(prefix, old, newList[picked.index], picked.reason, changes);
      continue;
    }
    changes.push({
      kind: 'removed',
      label: elementLabel(prefix, old),
      before: elementSummary(old),
      after: '',
      outcome: 'Removed — no longer scheduled in the current plan',
    });
  }

  newList.forEach((added, index) => {
    if (usedNew.has(index)) return;
    changes.push({
      kind: 'added',
      label: elementLabel(prefix, added),
      before: '',
      after: elementSummary(added),
      outcome: 'Added — starts unreported',
    });
  });
}

function compareElementPair(
  prefix: 'Cast' | 'Resource',
  old: DailyReportBaselineElement,
  next: DailyReportBaselineElement,
  changes: DailyReportChange[],
): void {
  if ((old.plannedCall || '') !== (next.plannedCall || '')) {
    changes.push({
      kind: 'updated',
      label: `${prefix} call · ${next.name}`,
      before: old.plannedCall || '',
      after: next.plannedCall || '',
      outcome: 'Updated plan — recorded actuals are not rewritten',
    });
  }
  if (!!old.added !== !!next.added) {
    changes.push({
      kind: 'updated',
      label: `${prefix} added on day · ${next.name}`,
      before: old.added ? 'Yes' : 'No',
      after: next.added ? 'Yes' : 'No',
      outcome: 'Updated plan — matched by stable identity',
    });
  }
}

function resourceSummary(resource: DailyReportBaselineResource): string {
  const stages = Object.keys(resource.plannedStages || {})
    .sort()
    .map(key => `${key} ${resource.plannedStages[key]}`)
    .join(', ');
  return `${resource.name || resource.key || '—'} · ${stages || 'no planned stages'}`;
}

function recordedResourceActual(report: DailyReport, key: string): DailyReportResourceActual | null {
  const direct = report.actuals?.resources?.[key];
  if (direct) {
    const clean = normalizeResourceActual(direct);
    if (clean) return clean;
  }
  const removed = report.actuals?.removedResources || [];
  for (const entry of removed) {
    if (resourceKey(entry.category, entry.key) !== key) continue;
    const clean = normalizeResourceActual(entry.actual);
    if (clean) return clean;
  }
  return null;
}

function compareResources(
  report: DailyReport,
  oldBaseline: DailyReportBaseline,
  nextBaseline: DailyReportBaseline,
  changes: DailyReportChange[],
): void {
  // Resource comparison has one canonical seam. Legacy baselines without a
  // tracked resources snapshot must not invent rows from legacy elements.
  if (!Array.isArray(oldBaseline.resources) || !Array.isArray(nextBaseline.resources)) return;
  const oldMap = new Map<string, DailyReportBaselineResource>();
  for (const resource of oldBaseline.resources) {
    if (!resource || typeof resource.category !== 'string' || typeof resource.key !== 'string') continue;
    const key = resourceKey(resource.category, resource.key);
    if (!oldMap.has(key)) oldMap.set(key, resource);
  }
  const newMap = new Map<string, DailyReportBaselineResource>();
  for (const resource of nextBaseline.resources) {
    if (!resource || typeof resource.category !== 'string' || typeof resource.key !== 'string') continue;
    const key = resourceKey(resource.category, resource.key);
    if (!newMap.has(key)) newMap.set(key, resource);
  }

  for (const [key, oldResource] of oldMap) {
    const nextResource = newMap.get(key);
    const label = `Resource · ${oldResource.category} · ${oldResource.name || oldResource.key}`;
    if (!nextResource) {
      const actual = recordedResourceActual(report, key);
      const statusNote = actual?.status ? `recorded status "${actual.status}" and ` : '';
      changes.push({
        kind: 'removed',
        label,
        before: resourceSummary(oldResource),
        after: '',
        outcome: actual
          ? `Removed — ${statusNote}recorded resource facts stay as removed on keep; recorded actuals are not rewritten`
          : 'Removed — no recorded resource facts',
      });
      continue;
    }

    const oldName = oldResource.name || '';
    const newName = nextResource.name || '';
    if (oldName !== newName) {
      changes.push({
        kind: 'updated',
        label: `Resource name · ${nextResource.category} · ${oldName || oldResource.key} → ${newName || nextResource.key}`,
        before: oldName,
        after: newName,
        outcome: 'Updated plan — matched by stable resource key; recorded resource actuals are not rewritten',
      });
    }

    const oldStages = oldResource.plannedStages || {};
    const newStages = nextResource.plannedStages || {};
    const stageKeys = [...new Set([...Object.keys(oldStages), ...Object.keys(newStages)])].sort();
    for (const stageKey of stageKeys) {
      const oldTime = oldStages[stageKey] || '';
      const newTime = newStages[stageKey] || '';
      if (oldTime === newTime) continue;
      const labelText = `Resource stage · ${nextResource.category} · ${nextResource.name || nextResource.key} · ${stageKey}`;
      const outcome = !oldTime
        ? 'Updated plan — planned stage added; recorded resource actuals are not rewritten'
        : !newTime
          ? 'Updated plan — planned stage removed; recorded resource actuals are not rewritten'
          : 'Updated plan — recorded resource actuals are not rewritten; a revised planned stage never becomes an actual';
      changes.push({
        kind: 'updated',
        label: labelText,
        before: oldTime,
        after: newTime,
        outcome,
      });
    }
  }

  for (const [key, added] of newMap) {
    if (oldMap.has(key)) continue;
    changes.push({
      kind: 'added',
      label: `Resource · ${added.category} · ${added.name || added.key}`,
      before: '',
      after: resourceSummary(added),
      outcome: 'Added — starts unreported',
    });
  }
}

function compareScenes(
  oldScenes: DailyReportBaselineScene[],
  newScenes: DailyReportBaselineScene[],
  changes: DailyReportChange[],
): void {
  const sceneKey = (scene: DailyReportBaselineScene) =>
    scene.sceneId ? `scene:${scene.sceneId}` : `row:${scene.rowId}`;
  const oldMap = groupBy(oldScenes || [], sceneKey);
  const newMap = groupBy(newScenes || [], sceneKey);
  const matchedNew = new Set<DailyReportBaselineScene>();

  for (const [key, oldList] of oldMap) {
    if (oldList.length > 1) {
      changes.push({
        kind: 'review',
        label: `Scene identity · ${oldList[0].sceneNumber}`,
        before: oldList.map(s => s.sceneNumber).join(', '),
        after: (newMap.get(key) || []).map(s => s.sceneNumber).join(', '),
        outcome: 'Review — duplicate scene identity; verify the match before applying',
      });
    }
    for (const old of oldList) {
      const newList = newMap.get(key) || [];
      if (newList.length !== 1 || oldList.length > 1) continue;
      const next = newList[0];
      matchedNew.add(next);
      if (old.sceneNumber !== next.sceneNumber) {
        changes.push({
          kind: 'updated',
          label: `Scene number · ${old.sceneNumber}`,
          before: old.sceneNumber,
          after: next.sceneNumber,
          outcome: 'Updated plan — matched by stable scene identity',
        });
      }
      if ((old.callTime || '') !== (next.callTime || '')) {
        changes.push({
          kind: 'updated',
          label: `Scene call · ${next.sceneNumber}`,
          before: old.callTime || '',
          after: next.callTime || '',
          outcome: 'Updated plan — recorded progress stays with the original baseline',
        });
      }
      if ((old.durationMin || 0) !== (next.durationMin || 0)) {
        changes.push({
          kind: 'updated',
          label: `Scene duration · ${next.sceneNumber}`,
          before: `${old.durationMin || 0}m`,
          after: `${next.durationMin || 0}m`,
          outcome: 'Updated plan — recorded progress stays with the original baseline',
        });
      }
      if (old.pages !== next.pages) {
        changes.push({
          kind: 'updated',
          label: `Scene pages · ${next.sceneNumber}`,
          before: old.pages != null ? String(old.pages) : '',
          after: next.pages != null ? String(next.pages) : '',
          outcome: 'Updated plan — recorded progress stays with the original baseline',
        });
      }
    }
  }

  for (const [key, newList] of newMap) {
    for (const added of newList) {
      if (matchedNew.has(added)) continue;
      const conflict = (oldScenes || []).find(old =>
        old.sceneNumber === added.sceneNumber && sceneKey(old) !== key);
      if (conflict) {
        changes.push({
          kind: 'review',
          label: `Scene conflict · ${added.sceneNumber}`,
          before: sceneKey(conflict),
          after: sceneKey(added),
          outcome: 'Review — same scene number with different stable identity; not matched automatically',
        });
      }
      changes.push({
        kind: 'added',
        label: `Scene · ${added.sceneNumber}`,
        before: '',
        after: sceneSummary(added),
        outcome: 'Added — starts unreported',
      });
    }
  }

  for (const [key, oldList] of oldMap) {
    if (newMap.has(key)) continue;
    for (const removed of oldList) {
      changes.push({
        kind: 'removed',
        label: `Scene · ${removed.sceneNumber}`,
        before: sceneSummary(removed),
        after: '',
        outcome: 'Removed — scene removed from the current plan; the original baseline keeps it',
      });
    }
  }
}

function compareBreaks(
  oldBreaks: DailyReportBaselineBreak[],
  newBreaks: DailyReportBaselineBreak[],
  changes: DailyReportChange[],
): void {
  const oldMap = groupBy(oldBreaks || [], entry => entry.id);
  const newMap = groupBy(newBreaks || [], entry => entry.id);

  for (const [id, oldList] of oldMap) {
    if (oldList.length > 1) {
      changes.push({
        kind: 'review',
        label: `Break identity · ${oldList[0].label}`,
        before: oldList.map(b => b.label).join(', '),
        after: (newMap.get(id) || []).map(b => b.label).join(', '),
        outcome: 'Review — duplicate break identity; verify the match before applying',
      });
    }
    for (const old of oldList) {
      const newList = newMap.get(id) || [];
      if (newList.length !== 1 || oldList.length > 1) continue;
      const next = newList[0];
      if (old.label !== next.label) {
        changes.push({
          kind: 'updated',
          label: `Break · ${old.label}`,
          before: old.label,
          after: next.label,
          outcome: 'Updated plan — recorded break actuals stay',
        });
      }
      if ((old.time || '') !== (next.time || '')) {
        changes.push({
          kind: 'updated',
          label: `Break time · ${next.label}`,
          before: old.time || '',
          after: next.time || '',
          outcome: 'Updated plan — recorded break actuals stay',
        });
      }
      if ((old.durationMin || 0) !== (next.durationMin || 0)) {
        changes.push({
          kind: 'updated',
          label: `Break duration · ${next.label}`,
          before: `${old.durationMin || 0}m`,
          after: `${next.durationMin || 0}m`,
          outcome: 'Updated plan — recorded break actuals stay',
        });
      }
      if (!!old.isLunch !== !!next.isLunch) {
        changes.push({
          kind: 'updated',
          label: `Break type · ${next.label}`,
          before: old.isLunch ? 'Meal' : 'Break',
          after: next.isLunch ? 'Meal' : 'Break',
          outcome: 'Updated plan — recorded break actuals stay',
        });
      }
    }
  }

  for (const [id, newList] of newMap) {
    if (oldMap.has(id)) continue;
    for (const added of newList) {
      changes.push({
        kind: 'added',
        label: `Break · ${added.label}`,
        before: '',
        after: breakSummary(added),
        outcome: 'Added — planned break; not treated as taken',
      });
    }
  }

  for (const [id, oldList] of oldMap) {
    if (newMap.has(id)) continue;
    for (const removed of oldList) {
      changes.push({
        kind: 'removed',
        label: `Break · ${removed.label}`,
        before: breakSummary(removed),
        after: '',
        outcome: 'Removed — break removed from the current plan; recorded meal actuals stay',
      });
    }
  }
}

function compareDayFields(
  oldBaseline: DailyReportBaseline,
  next: DailyReportBaseline,
  changes: DailyReportChange[],
): void {
  if (oldBaseline.date !== next.date) {
    changes.push({
      kind: 'review',
      label: 'Day · Date',
      before: oldBaseline.date || '',
      after: next.date || '',
      outcome: 'Review — the day moved or its date changed; verify the source day before applying',
    });
  }
  if (oldBaseline.dayLabel !== next.dayLabel) {
    changes.push({
      kind: 'updated',
      label: 'Day · Label',
      before: oldBaseline.dayLabel || '',
      after: next.dayLabel || '',
      outcome: 'Updated plan — original captured label remains in history',
    });
  }
  if ((oldBaseline.chronoDay || 0) !== (next.chronoDay || 0)) {
    changes.push({
      kind: 'updated',
      label: 'Day · Day number',
      before: String(oldBaseline.chronoDay ?? ''),
      after: String(next.chronoDay ?? ''),
      outcome: 'Updated plan — stable report identity is preserved',
    });
  }
  const callOutcome = 'Updated plan — recorded actuals are kept; planned times do not become actuals';
  if ((oldBaseline.generalCall || '') !== (next.generalCall || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · General call',
      before: oldBaseline.generalCall || '',
      after: next.generalCall || '',
      outcome: callOutcome,
    });
  }
  if ((oldBaseline.plannedWrap || '') !== (next.plannedWrap || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · Planned wrap',
      before: oldBaseline.plannedWrap || '',
      after: next.plannedWrap || '',
      outcome: callOutcome,
    });
  }
  if ((oldBaseline.firstCall || '') !== (next.firstCall || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · First call',
      before: oldBaseline.firstCall || '',
      after: next.firstCall || '',
      outcome: callOutcome,
    });
  }
  if ((oldBaseline.plannedLunchMin ?? -1) !== (next.plannedLunchMin ?? -1)) {
    changes.push({
      kind: 'updated',
      label: 'Day · Planned lunch duration',
      before: oldBaseline.plannedLunchMin != null ? `${oldBaseline.plannedLunchMin}m` : '',
      after: next.plannedLunchMin != null ? `${next.plannedLunchMin}m` : '',
      outcome: 'Updated plan — recorded meal actuals are kept',
    });
  }
  if ((oldBaseline.plannedLunchLabel || '') !== (next.plannedLunchLabel || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · Planned lunch',
      before: oldBaseline.plannedLunchLabel || '',
      after: next.plannedLunchLabel || '',
      outcome: 'Updated plan — recorded meal actuals are kept',
    });
  }
  if ((oldBaseline.plannedLunchTime || '') !== (next.plannedLunchTime || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · Planned lunch time',
      before: oldBaseline.plannedLunchTime || '',
      after: next.plannedLunchTime || '',
      outcome: 'Updated plan — recorded meal actuals are kept',
    });
  }
  if ((oldBaseline.notes || '') !== (next.notes || '')) {
    const oldNote = oldBaseline.notes || '';
    const newNote = next.notes || '';
    changes.push({
      kind: oldNote && !newNote ? 'removed' : !oldNote && newNote ? 'added' : 'updated',
      label: 'Day · Notes',
      before: oldNote,
      after: newNote,
      outcome: 'Updated plan — report notes recorded on the draft are kept separately',
    });
  }
  if ((oldBaseline.locations?.master || '') !== (next.locations?.master || '')) {
    changes.push({
      kind: 'updated',
      label: 'Day · Master location',
      before: oldBaseline.locations?.master || '',
      after: next.locations?.master || '',
      outcome: 'Updated plan — historical baseline keeps the original location snapshot',
    });
  }
  const oldKeys = (oldBaseline.locations?.keys || []).join(', ');
  const newKeys = (next.locations?.keys || []).join(', ');
  if (oldKeys !== newKeys) {
    changes.push({
      kind: 'updated',
      label: 'Day · Key locations',
      before: oldKeys,
      after: newKeys,
      outcome: 'Updated plan — historical baseline keeps the original location snapshot',
    });
  }
}

function compareCrew(
  report: DailyReport,
  oldBaseline: DailyReportBaseline,
  next: DailyReportBaseline,
  changes: DailyReportChange[],
): void {
  const oldCrew = oldBaseline.crew || [];
  const nextCrew = next.crew || [];
  const oldBySlot = groupBy(oldCrew, crew => crew.slotId);
  const newBySlot = groupBy(nextCrew, crew => crew.slotId);
  const newByPerson = groupBy(nextCrew, crew => crew.personId);
  const matchedNew = new Set<DailyReportBaselineCrew>();
  const actualAssignments = report.actuals?.assignments || {};

  const dayActual = cleanFields(report.actuals?.day);
  const dayInheritedTiming = !!(dayActual?.wrap?.trim() || dayActual?.lunch);
  const inheritedTimingOnly = (crew: DailyReportBaselineCrew) => {
    const deptActual = cleanFields(report.actuals?.departments?.[crew.dept]);
    return dayInheritedTiming || !!(deptActual?.wrap?.trim() || deptActual?.lunch);
  };
  const recordedFor = (crew: DailyReportBaselineCrew) => hasRecordedFields(actualAssignments[crew.slotId]);
  const removedOutcome = (crew: DailyReportBaselineCrew) => recordedFor(crew)
    ? `Removed — recorded work kept as ${REMOVED_CREW_NOTE} under a distinct key`
    : inheritedTimingOnly(crew)
      ? 'Removed — no personal actuals; inherited day/department timing is not personal work'
      : 'Removed — no personal actuals';
  const pushRemoved = (crew: DailyReportBaselineCrew) => {
    changes.push({
      kind: 'removed',
      label: `Crew · ${crew.dept} · ${crew.roleLabel}`,
      before: crewSummary(crew),
      after: '',
      outcome: removedOutcome(crew),
    });
  };
  const pushAdded = (crew: DailyReportBaselineCrew) => {
    changes.push({
      kind: 'added',
      label: `Crew · ${crew.dept} · ${crew.roleLabel}`,
      before: '',
      after: crewSummary(crew),
      outcome: `Added — ${crew.name} starts unreported`,
    });
  };

  // Duplicate assignment identities are ambiguous; flag and avoid auto-transfer.
  const ambiguousSlots = new Set<string>();
  for (const [slotId, list] of [...oldBySlot, ...newBySlot]) {
    if (list.length > 1) ambiguousSlots.add(slotId);
  }
  for (const slotId of ambiguousSlots) {
    const oldList = oldBySlot.get(slotId) || [];
    const newList = newBySlot.get(slotId) || [];
    changes.push({
      kind: 'review',
      label: `Ambiguous assignment · ${slotId}`,
      before: oldList.map(c => c.name).join(', '),
      after: newList.map(c => c.name).join(', '),
      outcome: 'Review — duplicate assignment identity; no recorded work is transferred automatically',
    });
  }

  for (const [slotId, oldList] of oldBySlot) {
    if (oldList.length !== 1 || ambiguousSlots.has(slotId)) continue;
    const old = oldList[0];
    const newList = newBySlot.get(slotId) || [];
    if (newList.length !== 1) continue;
    const nextCrew = newList[0];
    matchedNew.add(nextCrew);
    if (nextCrew.personId === old.personId) {
      compareCrewPair(old, nextCrew, actualAssignments, changes);
    } else {
      // Slot replacement: keep the old person's personal work (if any), start
      // the replacement blank; inherited-only timing is never personal work.
      pushRemoved(old);
      pushAdded(nextCrew);
      const replacementOutcome = recordedFor(old)
        ? `Review — replacement; ${old.name} keeps recorded work as ${REMOVED_CREW_NOTE} and ${nextCrew.name} starts unreported`
        : inheritedTimingOnly(old)
          ? `Review — replacement; ${old.name} has no personal actuals (inherited day/department timing is not personal work) and ${nextCrew.name} starts unreported`
          : `Review — replacement; ${old.name} has no personal actuals and ${nextCrew.name} starts unreported`;
      changes.push({
        kind: 'review',
        label: `Replacement · ${nextCrew.dept} · ${nextCrew.roleLabel}`,
        before: old.name,
        after: nextCrew.name,
        outcome: replacementOutcome,
      });
    }
  }

  // Old assignments whose slot is gone (removed person or moved assignment).
  for (const [slotId, oldList] of oldBySlot) {
    if (ambiguousSlots.has(slotId)) {
      for (const old of oldList) pushRemoved(old);
      continue;
    }
    const newList = newBySlot.get(slotId) || [];
    if (newList.length === 1) continue; // handled above
    for (const old of oldList) {
      pushRemoved(old);
      const movedTo = (newByPerson.get(old.personId) || []).filter(c => c.slotId !== old.slotId);
      if (movedTo.length) {
        changes.push({
          kind: 'review',
          label: `Assignment moved · ${old.name}`,
          before: `${old.roleLabel} · ${old.dept} (${old.slotId})`,
          after: movedTo.map(c => `${c.roleLabel} · ${c.dept} (${c.slotId})`).join(', '),
          outcome: 'Review — assignment identity changed; recorded work is not transferred automatically',
        });
      }
    }
  }

  // New assignments not paired with the same assignment + person.
  for (const crew of nextCrew) {
    if (matchedNew.has(crew)) continue;
    if (ambiguousSlots.has(crew.slotId)) {
      pushAdded(crew);
      continue;
    }
    const replaced = oldBySlot.get(crew.slotId)?.length === 1;
    if (replaced) continue; // already emitted in the replacement pair
    pushAdded(crew);
  }

  // Split roles: one person holding several assignments — flag for review.
  const splitSeen = new Set<string>();
  const oldByPerson = groupBy(oldCrew, crew => crew.personId);
  for (const crewList of newByPerson.values()) {
    if (crewList.length <= 1) continue;
    const personId = crewList[0].personId;
    if (splitSeen.has(personId)) continue;
    splitSeen.add(personId);
    const oldRoles = (oldByPerson.get(personId) || []).map(c => `${c.roleLabel} · ${c.dept}`);
    const newRoles = crewList.map(c => `${c.roleLabel} · ${c.dept}`);
    changes.push({
      kind: 'review',
      label: `Split roles · ${crewList[0].name}`,
      before: oldRoles.join('; '),
      after: newRoles.join('; '),
      outcome: 'Review — one person holds multiple assignments; each assignment keeps its own hours',
    });
  }
}

function compareCrewPair(
  old: DailyReportBaselineCrew,
  next: DailyReportBaselineCrew,
  actualAssignments: Record<string, DailyReportActualFields>,
  changes: DailyReportChange[],
): void {
  if (old.name !== next.name) {
    changes.push({
      kind: 'updated',
      label: `Crew name · ${next.name}`,
      before: old.name,
      after: next.name,
      outcome: 'Updated — matched by stable person id',
    });
  }
  if ((old.plannedCall || '') !== (next.plannedCall || '')) {
    const explicitCall = cleanFields(actualAssignments[old.slotId])?.call;
    changes.push({
      kind: 'updated',
      label: `Call · ${old.name} (${old.dept} · ${old.roleLabel})`,
      before: old.plannedCall || '',
      after: next.plannedCall || '',
      outcome: explicitCall
        ? `Updated plan — explicit actual call ${explicitCall} stays`
        : 'Updated plan — actual stays unreported/inherited; the revised scheduled time is not an actual',
    });
  }
  if (old.dept !== next.dept) {
    changes.push({
      kind: 'review',
      label: `Department · ${old.name}`,
      before: old.dept,
      after: next.dept,
      outcome: 'Review — department changed; inherited department times change, explicit assignment values stay',
    });
  }
  if (old.roleKey !== next.roleKey || old.roleLabel !== next.roleLabel) {
    changes.push({
      kind: 'review',
      label: `Role · ${old.name}`,
      before: `${old.roleLabel} (${old.roleKey})`,
      after: `${next.roleLabel} (${next.roleKey})`,
      outcome: 'Review — role changed on the same assignment; recorded actuals stay with this assignment',
    });
  }
  if (!!old.noCall !== !!next.noCall) {
    changes.push({
      kind: 'updated',
      label: `No call · ${old.name}`,
      before: old.noCall ? 'Yes' : 'No',
      after: next.noCall ? 'Yes' : 'No',
      outcome: 'Updated plan — recorded actuals stay',
    });
  }
  if ((old.note || '') !== (next.note || '')) {
    changes.push({
      kind: 'updated',
      label: `Crew note · ${old.name}`,
      before: old.note || '',
      after: next.note || '',
      outcome: 'Updated plan note — draft report notes stay separate',
    });
  }
}

/**
 * Preview-only comparison of the saved baseline against the current baseline.
 * Inert: no writes, no normalization, no automatic matching by name/position.
 */
export function compareDailyReport(
  report: DailyReport,
  baseline: DailyReportBaseline,
): DailyReportComparison {
  const changes: DailyReportChange[] = [];
  compareDayFields(report.baseline, baseline, changes);
  compareBreaks(report.baseline.breaks || [], baseline.breaks || [], changes);
  compareCrew(report, report.baseline, baseline, changes);
  compareElements('Cast', report.baseline.cast || [], baseline.cast || [], changes);
  compareResources(report, report.baseline, baseline, changes);
  compareScenes(report.baseline.scenes || [], baseline.scenes || [], changes);
  return {
    changes,
    recordedCount: recordedEntryCount(report.actuals),
  };
}
