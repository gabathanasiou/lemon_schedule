import type {
  Budget, BudgetLine, BudgetVersion, ProductionInfo, Project,
} from '../types';
import type { PayAssignment, PaySettings } from './payTypes';

/**
 * RM-361 Wave 3 — cast Board-ID identity maintenance for live pay terms.
 *
 * A cast Board ID is mutable (Element Manager / Element Properties rename it),
 * and a deleted ID can later be reused by a brand-new member. Project-level
 * pay agreements (`productionInfo.paySettings.people['cast:<id>']`) and
 * linked Budget cast sources (`source: { kind: 'cast', castId }`) key on that
 * mutable ID, so they must follow a rename and must not be inherited by a
 * recycled ID.
 *
 * Budget versions are financial records: we never unlink lines or rewrite
 * their quantities/amounts here (unlinking with a stored qty can silently
 * reprice a line and breaks LINK_QTY). Locked versions are preserved exactly.
 * Instead, a narrow project-level marker (`castPayStaleLinks`) records which
 * Budget line's cast source has become stale, and `budgetPayRates` ignores
 * those links for live pay eligibility even if the Board ID is recycled.
 * The marker lives outside Budget versions, so it is not a version edit.
 *
 * Captured Daily Report snapshots (`dailyReports`, including `pay`,
 * `payOverrides` and `history`) are immutable history and are never touched.
 */

/** Canonical settings key for one cast member's individual pay agreement. */
export function castPayKey(castId: string): string {
  return `cast:${castId}`;
}

export type CastPayIdentityChange =
  | { kind: 'rename'; fromId: string; toId: string }
  | { kind: 'delete'; id: string }
  /** A new cast identity took this Board ID (e.g. a recycled ID). */
  | { kind: 'create'; id: string };

export interface CastPayIdentityConflict {
  area: 'people' | 'budget';
  castId: string;
  versionId?: string;
  message: string;
}

export interface CastPayIdentityResult {
  project: Project;
  /** Ambiguous target collisions that were resolved without overwriting the
   *  existing person's terms / Budget link. */
  conflicts: CastPayIdentityConflict[];
  /** Locked Budget versions left untouched so frozen financial history is not
   *  silently rewritten. */
  preservedLockedVersionIds: string[];
}

function castSourceId(line: BudgetLine): string | undefined {
  return line.source?.kind === 'cast' ? line.source.castId : undefined;
}

/** Stable key for one Budget line inside one version (line ids may repeat
 *  across duplicated versions). */
export function castPayLineKey(versionId: string, lineId: string): string {
  return `${versionId}\u0000${lineId}`;
}

/**
 * True when this Budget line's cast source no longer represents the live
 * person currently holding that Board ID (deleted identity, or locked link
 * whose cast member was renamed away). Used by `budgetPayRates` so a stale
 * link can never transfer its rate to a recycled cast Board ID.
 */
export function isStaleCastPayLine(
  project: Project,
  versionId: string,
  line: BudgetLine,
): boolean {
  const castId = castSourceId(line);
  if (!castId) return false;
  const markers = project.castPayStaleLinks;
  if (!markers || typeof markers !== 'object') return false;
  return markers[castPayLineKey(versionId, line.id)] === castId;
}

/**
 * Copy stale cast-link markers from a source version to a newly duplicated
 * version. Duplicated lines keep their line ids and cast sources; without the
 * target-version keys a stale locked link could price a recycled Board ID in
 * the copy.
 */
export function propagateCastPayStaleLinks(
  sourceVersionId: string,
  targetVersionId: string,
  lines: readonly BudgetLine[],
  markers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!markers) return undefined;
  let next: Record<string, string> | undefined;
  for (const line of lines) {
    const castId = castSourceId(line);
    if (!castId) continue;
    if (markers[castPayLineKey(sourceVersionId, line.id)] !== castId) continue;
    if (!next) next = { ...markers };
    next[castPayLineKey(targetVersionId, line.id)] = castId;
  }
  return next;
}

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

function withPeople(settings: PaySettings, people: Record<string, PayAssignment>): PaySettings {
  const next: PaySettings = { ...settings };
  if (Object.keys(people).length > 0) next.people = people;
  else delete next.people;
  return next;
}

function clearCastPeople(settings: PaySettings, castId: string): PaySettings | undefined {
  const people = settings.people;
  if (!people || typeof people !== 'object') return undefined;
  const key = castPayKey(castId);
  if (!hasOwn(people, key)) return undefined;
  const nextPeople = { ...people };
  delete nextPeople[key];
  return withPeople(settings, nextPeople);
}

function rekeyCastPeople(
  settings: PaySettings,
  fromId: string,
  toId: string,
  conflicts: CastPayIdentityConflict[],
): PaySettings | undefined {
  const people = settings.people;
  if (!people || typeof people !== 'object') return undefined;
  const fromKey = castPayKey(fromId);
  if (!hasOwn(people, fromKey)) return undefined;
  const toKey = castPayKey(toId);
  const nextPeople = { ...people };
  const assignment = nextPeople[fromKey];
  delete nextPeople[fromKey];
  if (hasOwn(people, toKey)) {
    // Never let a renamed person's agreement overwrite the existing target
    // holder's terms. The old key still goes away so a recycled ID cannot
    // inherit it later.
    conflicts.push({
      area: 'people',
      castId: toId,
      message: `Board ID ${fromId} renamed to ${toId}, which already has a pay agreement; kept the existing ${toKey} agreement.`,
    });
  } else {
    nextPeople[toKey] = assignment;
  }
  return withPeople(settings, nextPeople);
}

function markStaleLine(
  markers: Record<string, string>,
  versionId: string,
  line: BudgetLine,
  castId: string,
): boolean {
  const key = castPayLineKey(versionId, line.id);
  if (markers[key] === castId) return false;
  markers[key] = castId;
  return true;
}

/**
 * Deletion/create leaves every Budget version byte-identical (including
 * locked history and LINK_QTY links) and only marks its cast source stale.
 */
function markRetiredCastSources(
  budget: Budget,
  castId: string,
  markers: Record<string, string>,
  preservedLocked: Set<string>,
): boolean {
  let changed = false;
  const visit = (version: BudgetVersion): void => {
    const matching = (version.lines || []).filter(line => castSourceId(line) === castId);
    if (matching.length === 0) return;
    if (version.locked) preservedLocked.add(version.id);
    for (const line of matching) {
      if (markStaleLine(markers, version.id, line, castId)) changed = true;
    }
  };
  for (const version of budget.versions || []) visit(version);
  for (const item of budget.versionTrash || []) visit(item.version);
  return changed;
}

/**
 * Rename: non-locked versions follow the new Board ID in their source
 * (`castId` only — qty formulas / LINK_QTY stay linked and amounts unchanged).
 * Locked versions stay exactly as stored; their old-ID source is marked stale
 * so a later recycled ID can never match its rate. If the target ID already
 * owns a cast Budget line, the old line is left untouched and marked stale
 * instead of colliding into an ambiguous/transferred deal.
 */
function followRenamedCastInBudget(
  budget: Budget,
  fromId: string,
  toId: string,
  markStale: (versionId: string, line: BudgetLine, castId: string) => void,
  isStaleLine: (versionId: string, line: BudgetLine) => boolean,
  conflicts: CastPayIdentityConflict[],
  preservedLocked: Set<string>,
): Budget | undefined {
  let changed = false;

  const rewriteVersion = (version: BudgetVersion): BudgetVersion | undefined => {
    const lines = version.lines || [];
    // Already-stale links belong to retired identities: neither follow the
    // rename (which would revive them as live) nor occupy the target ID.
    const matching = lines.filter(line => castSourceId(line) === fromId && !isStaleLine(version.id, line));
    if (matching.length === 0) return undefined;

    if (version.locked) {
      preservedLocked.add(version.id);
      for (const line of matching) markStale(version.id, line, fromId);
      return undefined;
    }

    const targetOccupied = lines.some(line => castSourceId(line) === toId && !isStaleLine(version.id, line));
    if (targetOccupied) {
      conflicts.push({
        area: 'budget',
        castId: toId,
        versionId: version.id,
        message: `Board ID ${fromId} renamed to ${toId}, which already has a linked Budget cast line; left the old line stale rather than transferring its rate.`,
      });
      for (const line of matching) markStale(version.id, line, fromId);
      return undefined;
    }

    let versionChanged = false;
    const liveIds = new Set(matching.map(line => line.id));
    const nextLines = lines.map(line => {
      if (!liveIds.has(line.id)) return line;
      versionChanged = true;
      return {
        ...line,
        source: {
          ...(line.source as { kind: 'cast'; castId: string }),
          castId: toId,
        },
      };
    });
    return versionChanged ? { ...version, lines: nextLines } : undefined;
  };

  const versions = (budget.versions || []).map(version => {
    const next = rewriteVersion(version);
    if (!next) return version;
    changed = true;
    return next;
  });

  let versionTrash = budget.versionTrash;
  if (versionTrash && versionTrash.length > 0) {
    let trashChanged = false;
    const nextTrash = versionTrash.map(item => {
      const nextVersion = rewriteVersion(item.version);
      if (!nextVersion) return item;
      trashChanged = true;
      return { ...item, version: nextVersion };
    });
    if (trashChanged) {
      versionTrash = nextTrash;
      changed = true;
    }
  }

  if (!changed) return undefined;
  return {
    ...budget,
    versions,
    ...(versionTrash ? { versionTrash } : {}),
  };
}

/**
 * Reconcile live cast-linked pay terms for a Board-ID identity change.
 * Pure: returns new project objects only for the touched slices, leaves
 * captured Daily Reports and locked Budget versions untouched, and never
 * unlinks or reprices Budget lines.
 */
export function reconcileCastPayIdentity(
  project: Project,
  change: CastPayIdentityChange,
): CastPayIdentityResult {
  const conflicts: CastPayIdentityConflict[] = [];
  const preservedLocked = new Set<string>();
  let next = project;

  const settings = project.productionInfo?.paySettings;
  const castIdForPeople = change.kind === 'rename' ? change.fromId : change.id;
  if (settings && castIdForPeople) {
    let nextSettings: PaySettings | undefined;
    if (change.kind === 'rename') {
      if (change.toId && change.toId !== change.fromId) {
        nextSettings = rekeyCastPeople(settings, change.fromId, change.toId, conflicts);
      }
    } else {
      nextSettings = clearCastPeople(settings, change.id);
    }
    if (nextSettings) {
      next = {
        ...next,
        productionInfo: {
          ...(next.productionInfo || {}),
          paySettings: nextSettings,
        } as ProductionInfo,
      };
    }
  }

  const existingMarkers = project.castPayStaleLinks;
  const markers: Record<string, string> = existingMarkers && typeof existingMarkers === 'object'
    ? { ...existingMarkers }
    : {};
  let markersChanged = false;
  const markStale = (versionId: string, line: BudgetLine, castId: string): void => {
    if (markStaleLine(markers, versionId, line, castId)) markersChanged = true;
  };
  let budget: Budget | undefined;

  if (project.budget) {
    if (change.kind === 'rename') {
      if (change.fromId && change.toId && change.fromId !== change.toId) {
        budget = followRenamedCastInBudget(
          project.budget,
          change.fromId,
          change.toId,
          markStale,
          (versionId, line) => {
            const castId = castSourceId(line);
            return !!castId && markers[castPayLineKey(versionId, line.id)] === castId;
          },
          conflicts,
          preservedLocked,
        );
      }
    } else if (change.id) {
      if (markRetiredCastSources(project.budget, change.id, markers, preservedLocked)) {
        markersChanged = true;
      }
    }
  }

  if (budget) next = { ...next, budget };
  if (markersChanged) {
    next = { ...next, castPayStaleLinks: markers };
  }

  return {
    project: next,
    conflicts,
    preservedLockedVersionIds: [...preservedLocked],
  };
}
