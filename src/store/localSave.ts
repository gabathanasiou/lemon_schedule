/**
 * Local-browser save bookkeeping (roadmap 382).
 *
 * Pure helpers for the ONE local write owner in `provider.tsx`. Committed
 * dispatches bump `revision`; a successful localStorage write records the
 * persisted revision for that exact project. Cloud (Drive / online/shared)
 * projects are never selected for a local flush.
 */

export type LocalSaveErrorKind = 'quota' | 'write';

export interface LocalSaveFailure {
  kind: LocalSaveErrorKind;
  /** Short human-readable detail from the browser/storage failure. */
  message: string;
}

export type LocalSaveResult =
  | { ok: true }
  | { ok: false; failure: LocalSaveFailure };

export type LocalFlushDecision = 'write' | 'clean' | 'not-local';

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

export function createLocalRevisionTracker(): LocalRevisionTracker {
  return { projectId: null, revision: 0, persistedRevision: 0 };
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

/** A LOAD/open/create/import establishes a clean baseline for the project. */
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
 *  nothing (clean / untracked), or never persist a cloud/shared project. */
export function localFlushDecision(
  tracker: LocalRevisionTracker,
  projectId: string | null,
  meta: LocalMetaLike | null | undefined,
): LocalFlushDecision {
  if (!projectId || !isLocalProject(meta)) return 'not-local';
  return hasPendingLocalRevision(tracker, projectId) ? 'write' : 'clean';
}

/** Normalise a localStorage write exception into the persistent UI failure. */
export function classifyLocalSaveFailure(err: unknown): LocalSaveFailure {
  const e = err as { name?: unknown; message?: unknown } | null;
  const name = typeof e?.name === 'string' ? e.name : '';
  const raw = typeof e?.message === 'string' ? e.message.trim() : String(err ?? '').trim();
  const quota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(raw);
  const detail = raw.slice(0, 140);
  return quota
    ? { kind: 'quota', message: detail || 'Storage is full' }
    : { kind: 'write', message: detail || 'Browser storage write failed' };
}
