/**
 * Local-browser save bookkeeping (roadmap 382).
 *
 * Pure helpers for the ONE local write owner in `provider.tsx`. Committed
 * dispatches bump `revision`; a successful localStorage write records the
 * persisted revision for that exact project. Cloud (Drive / online/shared)
 * projects are never selected for a local flush.
 */

export type LocalSaveErrorKind = 'quota' | 'write' | 'missing-meta';

export interface LocalSaveFailure {
  kind: LocalSaveErrorKind;
  /** Short human-readable detail from the browser/storage failure. */
  message: string;
}

export interface LocalSaveResult {
  ok: boolean;
  /** Present when ok is false. */
  failure?: LocalSaveFailure;
}

export type LocalFlushDecision = 'write' | 'clean' | 'cloud' | 'missing-meta';

/** How a LOAD through the guarded/bridge dispatch seam must behave for the
 *  open project: cloud/S3.5 keeps a clean baseline (no echo), a local project
 *  commits its loaded content as a pending revision, and a LOAD for a
 *  different project is rejected so content can never be saved under the
 *  wrong project id or silently dropped. */
export type LocalLoadMode = 'baseline' | 'commit' | 'reject';

export interface LocalRevisionTracker {
  /** The open project whose local revision is being tracked. */
  projectId: string | null;
  /** Latest committed revision. */
  revision: number;
  /** Latest revision durably written to localStorage for `projectId`. */
  persistedRevision: number;
}

export interface LocalMetaLike {
  driveFileId?: string;
  onlineId?: string;
}

export const LOCAL_SAVE_OK: LocalSaveResult = { ok: true };
export const LOCAL_MISSING_META_FAILURE: LocalSaveFailure = {
  kind: 'missing-meta',
  message: 'Project details are unavailable — could not confirm the local save target.',
};

export function createLocalRevisionTracker(): LocalRevisionTracker {
  return { projectId: null, revision: 0, persistedRevision: 0 };
}

/* LOAD always normalizes these catalogs into their canonical built-in order;
   order-only reordering alone is not a user-content change worth rewriting a
   clean stored project for. Missing/added entries still differ after sorting. */
const ORDER_NORMALIZED_KEYS = ['crewRoles', 'locationTypes', 'dayTypes'];

function canonicalLoadContent(value: unknown): string {
  const parsed = typeof value === 'string'
    ? JSON.parse(value)
    : JSON.parse(JSON.stringify(value));
  for (const key of ORDER_NORMALIZED_KEYS) {
    if (Array.isArray(parsed?.[key])) {
      parsed[key].sort((a: any, b: any) => String(a?.key ?? '').localeCompare(String(b?.key ?? '')));
    }
  }
  return JSON.stringify(parsed);
}

/** True when LOAD normalization changed persisted project content (e.g. a
 *  stale activeRibbonId / missing rows / sanitized report markup) rather than
 *  only reordering a normalized catalog. */
export function loadedProjectNeedsPersist(beforeJson: string, loaded: unknown): boolean {
  const afterJson = JSON.stringify(loaded);
  if (beforeJson === afterJson) return false;
  return canonicalLoadContent(beforeJson) !== canonicalLoadContent(loaded);
}

/** Only plain local projects have a localStorage copy. */
export function isLocalProject(meta: LocalMetaLike | null | undefined): boolean {
  return !!meta && !meta.driveFileId && !meta.onlineId;
}

/** An accepted committed action bumps the pending local revision. */
export function noteLocalCommit(tracker: LocalRevisionTracker, projectId: string | null): LocalRevisionTracker {
  if (!projectId) return tracker;
  if (tracker.projectId !== projectId) {
    return { projectId, revision: tracker.revision + 1, persistedRevision: tracker.revision };
  }
  return { ...tracker, revision: tracker.revision + 1 };
}

/** A project switch/open/create/import establishes a clean baseline. */
export function reanchorLocalRevision(
  tracker: LocalRevisionTracker,
  projectId: string | null,
): LocalRevisionTracker {
  if (tracker.projectId === projectId && tracker.persistedRevision === tracker.revision) return tracker;
  return { projectId, revision: tracker.revision, persistedRevision: tracker.revision };
}

/** Record a durable local write. Stale results for another project (or an
 *  older revision) never clear the current project's pending mark. */
export function recordLocalPersisted(
  tracker: LocalRevisionTracker,
  projectId: string,
  revision: number,
): LocalRevisionTracker {
  if (tracker.projectId !== projectId) return tracker;
  if (revision <= tracker.persistedRevision) return tracker;
  return { ...tracker, persistedRevision: Math.min(revision, tracker.revision) };
}

export function hasPendingLocalRevision(
  tracker: LocalRevisionTracker,
  projectId: string | null = tracker.projectId,
): boolean {
  return !!projectId && tracker.projectId === projectId && tracker.revision > tracker.persistedRevision;
}

/** What a flush should do for `projectId`: write the pending local revision,
 *  clean/no project, skip cloud/shared writes, or fail closed when the open
 *  project has no metadata (never report a missing target as saved). */
export function localFlushDecision(
  tracker: LocalRevisionTracker,
  projectId: string | null,
  meta: LocalMetaLike | null | undefined,
): LocalFlushDecision {
  if (!projectId) return 'clean';
  if (!meta) return 'missing-meta';
  if (!isLocalProject(meta)) return 'cloud';
  return hasPendingLocalRevision(tracker, projectId) ? 'write' : 'clean';
}

/** Decide how a guarded/bridge LOAD applies to local persistence. Cloud
 *  projects keep the pre-S382 clean-baseline semantics; a local project's
 *  loaded content becomes a pending committed revision; a mismatched payload
 *  id is rejected. */
export function localLoadMode(
  currentProjectId: string | null,
  meta: LocalMetaLike | null | undefined,
  payloadId: string | null | undefined,
): LocalLoadMode {
  if (!currentProjectId) return 'baseline';
  if (meta && !isLocalProject(meta)) return 'baseline';
  if (!payloadId || payloadId !== currentProjectId) return 'reject';
  return 'commit';
}

/** Normalise a localStorage write exception into the persistent UI failure. */
export function classifyLocalSaveFailure(err: unknown): LocalSaveFailure {
  const e = err as { name?: unknown; message?: unknown; code?: unknown } | null;
  const name = typeof e?.name === 'string' ? e.name : '';
  const code = typeof e?.code === 'number' ? e.code : NaN;
  const raw = typeof e?.message === 'string' ? e.message.trim() : String(err ?? '').trim();
  const quota =
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    name === 'QUOTA_EXCEEDED_ERR' ||
    code === 22 ||
    code === 1014 ||
    /quota/i.test(raw);
  const detail = raw.slice(0, 140);
  return quota
    ? { kind: 'quota', message: detail || 'Storage is full' }
    : { kind: 'write', message: detail || 'Browser storage write failed' };
}
