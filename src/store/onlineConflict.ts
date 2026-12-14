/**
 * Shared-project save conflicts (roadmap 383).
 *
 * Pure helpers/holder for the provider's conflict state and save gating.
 * Without a realtime room a shared project saves its whole blob with an
 * optimistic revision check. A revision mismatch now preserves BOTH copies
 * (server + local in memory): automatic whole-blob saves pause while the
 * conflict is unresolved, retries never push the stale payload, and only an
 * explicit "Load latest" / project change clears the conflict.
 */
import type { Project } from '../types';
import {
  isOnlineSaveConflictError,
  isOnlineSavePermissionError,
} from '../lib/supabase/onlineProjects';

export interface OnlineConflict {
  /** Open project document id (the localStorage/provider project id). */
  projectId: string;
  /** Revision the local copy was based on. */
  expectedRevision: number;
  /** Latest server revision observed at conflict time (null if unreadable). */
  currentRevision: number | null;
  /** Latest server project snapshot at conflict time (null if unreadable). */
  serverProject: Project | null;
  /** Error detail when the latest server copy could not be read. */
  serverFetchError: string | null;
  /** Wall-clock ms when the conflict was detected. */
  detectedAt: number;
}

export type OnlineConflictAction =
  | { type: 'DETECTED'; conflict: OnlineConflict }
  | { type: 'SNAPSHOT_REFRESHED'; projectId: string; currentRevision: number; serverProject: Project }
  | { type: 'SNAPSHOT_FAILED'; projectId: string; message: string }
  | { type: 'CLEARED'; projectId?: string }
  | { type: 'PROJECT_CHANGED'; projectId: string | null };

export function onlineConflictReducer(
  state: OnlineConflict | null,
  action: OnlineConflictAction,
): OnlineConflict | null {
  switch (action.type) {
    case 'DETECTED':
      return action.conflict;
    case 'SNAPSHOT_REFRESHED':
      if (!state || state.projectId !== action.projectId) return state;
      return {
        ...state,
        currentRevision: action.currentRevision,
        serverProject: action.serverProject,
        serverFetchError: null,
      };
    case 'SNAPSHOT_FAILED':
      if (!state || state.projectId !== action.projectId) return state;
      return { ...state, serverFetchError: action.message };
    case 'CLEARED':
      if (!state) return state;
      if (action.projectId && state.projectId !== action.projectId) return state;
      return null;
    case 'PROJECT_CHANGED':
      if (!state) return state;
      return state.projectId === action.projectId ? state : null;
    default:
      return state;
  }
}

/** Build the persistent conflict state from a typed save conflict error. */
export function conflictFromError(
  projectId: string,
  err: unknown,
  now: number = Date.now(),
): OnlineConflict | null {
  if (!isOnlineSaveConflictError(err)) return null;
  return {
    projectId,
    expectedRevision: err.expectedRevision,
    currentRevision: err.currentRevision,
    serverProject: err.serverProject,
    serverFetchError: err.serverFetchError,
    detectedAt: now,
  };
}

export function isConflictForProject(
  conflict: OnlineConflict | null,
  projectId: string | null,
): boolean {
  return !!conflict && !!projectId && conflict.projectId === projectId;
}

export type OnlineBlobSaveDecision = 'write' | 'conflict' | 'room' | 'viewer' | 'clean' | 'offline';

/**
 * Whether the automatic whole-blob save may run for the open shared project.
 * Order mirrors the pre-383 pipeline (viewer → room-owned → clean → offline),
 * with the unresolved conflict gate before any write: even fresh local edits
 * must not overwrite the newer server copy.
 */
export function onlineBlobSaveGate(args: {
  canEdit: boolean;
  roomOwnsProject: boolean;
  conflictProjectId: string | null;
  projectId: string;
  clean: boolean;
  signedIn: boolean;
  online: boolean;
}): OnlineBlobSaveDecision {
  if (!args.canEdit) return 'viewer';
  if (args.roomOwnsProject) return 'room';
  if (args.conflictProjectId && args.conflictProjectId === args.projectId) return 'conflict';
  if (args.clean) return 'clean';
  if (!args.signedIn || !args.online) return 'offline';
  return 'write';
}

export type OnlineSaveFailureKind = 'conflict' | 'permission' | 'transient';

/** Online save errors are separated into three classes: a typed revision
 *  conflict (never retried, never treated as permission), a permission/RLS
 *  rejection (locks the shared project), or a transient failure (retry). */
export function classifyOnlineSaveFailure(err: unknown): OnlineSaveFailureKind {
  if (isOnlineSaveConflictError(err)) return 'conflict';
  if (isOnlineSavePermissionError(err)) return 'permission';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /permission|row-level security|42501|no longer have access|not authorized/i.test(msg)
    ? 'permission'
    : 'transient';
}

/** A save outcome/error is stale once a newer server copy was explicitly
 *  loaded (project change / reload / Load latest / open). Its in-flight
 *  completion must neither re-enter conflict nor overwrite the fresh state. */
export function isStaleOnlineSaveContext(args: {
  requestEpoch: number;
  currentEpoch: number;
  requestProjectId: string;
  currentProjectId: string | null;
}): boolean {
  return args.requestEpoch !== args.currentEpoch || args.requestProjectId !== args.currentProjectId;
}

/** A conflict error whose expected revision is older than the revision the
 *  client has already loaded is stale — ignore it instead of re-detecting a
 *  conflict on a freshly loaded server copy. */
export function isStaleOnlineConflictError(
  err: { expectedRevision: number },
  currentRevision: number,
): boolean {
  return err.expectedRevision < currentRevision;
}

export type OnlineConflictDiscardReason =
  | 'open-project'
  | 'create-project'
  | 'import-project'
  | 'close-project'
  | 'delete-project'
  | 'sign-out';

export interface OnlineConflictDiscardCopy {
  title: string;
  message: string;
}

/** Confirmation copy for discarding an unresolved shared-save conflict when
 *  switching/creating/importing/closing/deleting/signing out (roadmap 383). */
export function onlineConflictDiscardCopy(reason: OnlineConflictDiscardReason): OnlineConflictDiscardCopy {
  const base = 'A newer shared version was saved and your local changes weren’t uploaded. Export your copy first if you want to keep those local changes.';
  switch (reason) {
    case 'open-project':
      return { title: 'Switch projects?', message: `${base} Switching now will discard this local copy.` };
    case 'create-project':
      return { title: 'Create a new project?', message: `${base} Creating a new project now will discard this local copy.` };
    case 'import-project':
      return { title: 'Import a project?', message: `${base} Importing now will discard this local copy.` };
    case 'close-project':
      return { title: 'Close project?', message: `${base} Closing now will discard this local copy.` };
    case 'delete-project':
      return { title: 'Delete project?', message: `${base} Deleting this project will discard this local copy.` };
    case 'sign-out':
      return { title: 'Sign out?', message: `${base} Signing out now will discard this local copy.` };
  }
}

/** Pure guard predicate: does an action that replaces/closes the open project
 *  need the discard confirmation? True only for an unresolved conflict on the
 *  CURRENT project (callers deleting a different project skip the guard). */
export function needsOnlineConflictDiscardGuard(
  conflict: OnlineConflict | null,
  currentProjectId: string | null,
): boolean {
  return isConflictForProject(conflict, currentProjectId);
}
