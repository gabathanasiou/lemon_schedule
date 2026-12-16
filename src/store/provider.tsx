import React, { createContext, useContext, useEffect, useReducer, useCallback, useState, useRef, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { CalendarVersion, Project } from '../types';
import { generateUUID } from '../lib/utils';
import { useGoogleAuth } from '../lib/googleDriveAuth';
import { useSupabaseAuth } from '../lib/supabase/auth';
import { isSupabaseConfigured } from '../lib/supabase/client';
import { listOnlineProjects, uploadProjectOnline, readOnlineProject, saveOnlineProject, renameOnlineProject, deleteOnlineProject, isOnlineSaveConflictError, type OnlineSaveConflictError } from '../lib/supabase/onlineProjects';
import { getMyRole, type CollaboratorRole } from '../lib/supabase/sharing';
import { getPresenceDiagnostics, notifyLocalSave } from '../lib/supabase/presenceChannel';
import { pushProjectAndUpdateIndex, removeFromDrive } from '../lib/syncManager';
import { readDriveProject, removeFromDriveIndex, formatDriveError } from '../lib/googleDriveStorage';
import { migrateLegacyProject, migrateLegacyCastMirror, migrateElementBoardIds, LegacyMigrationResult } from '../lib/legacyMigration';
import { migrateProjectLinks } from '../lib/links';
import { hasInFlightEdits } from '../lib/inFlightEdits';
import { useRoomTransport } from '../lib/rooms/useRoomTransport';
import { fetchRoomToken } from '../lib/rooms/tokenClient';
import { ROOM_NOTE_MS } from '../lib/rooms/roomNotes';
import { roomsConfigured, roomsUrl, usesDevRoomTokens } from '../lib/rooms/roomsEnv';
import type { RoomQueueInfo, RoomStatus } from '../lib/rooms/roomClient';
import type { RoomRole } from '../lib/rooms/protocol';
import { serializeProject } from '../lib/projectCodec';
import { remapCopiedReportSources } from '../lib/dailyReportIdentity';
import { projectThemeOf, type ProjectTheme } from '../lib/projectTheme';
import { sanitizeProjectReportHtml } from '../lib/reportSanitize';
import {
  LEGACY_KEY,
  INDEX_KEY,
  ProjectMeta,
  getProjectStorageKey,
  saveProjectToStorage,
  loadProjectListFromStorage,
  saveProjectListToStorage,
  loadProjectFromStorage,
  setPendingLegacyMigrationNotice,
  consumePendingLegacyMigrationNotice,
  rememberLastProject,
  readLastProject,
  clearLastProject,
} from './storage';
import { Action, State, reducer, makeBlankProject } from './reducer';
import { normalizeBudgetSnapshotAction } from './actions/budget';
import { normalizeLocationUpdateAction } from './actions/locationUpdates';
import { installAgentBridge, notifyAgentBridge } from '../lib/debugBridge';
import { notifyGlideLocalChange, notifyGlidePeerChange } from '../lib/glideFlash';
import {
  classifyLocalSaveFailure,
  createLocalRevisionTracker,
  isLocalProject,
  loadedProjectNeedsPersist,
  LOCAL_MISSING_META_FAILURE,
  LOCAL_SAVE_OK,
  localFlushDecision,
  localLoadMode,
  noteLocalCommit,
  reanchorLocalRevision,
  recordLocalPersisted,
  type LocalRevisionTracker,
  type LocalSaveFailure,
  type LocalSaveResult,
} from './localSave';
import {
  classifyOnlineSaveFailure,
  conflictFromError,
  isConflictForProject,
  isStaleOnlineConflictError,
  isStaleOnlineSaveContext,
  needsOnlineConflictDiscardGuard,
  onlineBlobSaveGate,
  onlineConflictReducer,
  type OnlineConflict,
  type OnlineConflictAction,
  type OnlineConflictDiscardReason,
} from './onlineConflict';
import { OnlineSaveQueue, type OnlineSaveOutcome, type OnlineSaveStep, type OnlineSaveTrigger } from './onlineSaveQueue';

// Friendly message + the raw error text (diagnostic gold for sync failures —
// e.g. Safari's "Load failed" vs a Drive 429 vs an expired token).
function driveErrorDetail(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '').trim();
  const friendly = formatDriveError(err);
  return raw && raw !== friendly ? `${friendly} (${raw.slice(0, 100)})` : friendly;
}

export interface ProjectContextType {
  state: State;
  dispatch: React.Dispatch<Action>;
  /** The ONE undo/redo affordance (keyboard, header + popout toolbar buttons,
   *  popout windows): element-manager local history first, then the room for a
   *  shared project, else the local transcript. Never a local-only undo on a
   *  shared project — that diverges this window from its peers. */
  undo: () => boolean;
  redo: () => boolean;
  /** The room's per-USER undo/redo availability (a live room + something to
   *  undo/redo for this user) — the second enablement source for the buttons. */
  canRoomUndo: boolean;
  canRoomRedo: boolean;
  /** Local-transcript availability for the buttons — false on a shared project
   *  (its transcript holds peer edits too; the room owns that history). */
  canLocalUndo: boolean;
  canLocalRedo: boolean;
  /** The S4 room transport status for the open shared project (roadmap 239) —
   *  'open' = live editing; any other value on a shared project means the
   *  room is connecting/unreachable (the header badge reflects it). */
  roomStatus: RoomStatus;
  /** The room's offline buffer (roadmap 239 stage 2): edits accepted while the
   *  room is not open are queued and replayed after the next welcome. */
  roomPending: RoomQueueInfo;
  /** The room's latest advisory message (roadmap 242) — a blocked undo, an
   *  empty stack, a refusal. Shown as ONE transient note near the header
   *  undo/redo buttons; never blocks editing. */
  roomNote: { id: number; message: string } | null;
  /** The active calendar version (production window + day statuses/events) —
   *  drives every calendar surface AND the stripboard's dates. Independent of
   *  the active schedule version (item 66). */
  activeCalendarVersion: CalendarVersion | undefined;
  projectList: ProjectMeta[];
  currentProjectId: string | null;
  initialized: boolean;
  /** Connectivity lock — driven ONLY by the probe/auth events (see the
   *  connectivity model in docs/STORE-AND-SYNC.md). Never carries permission
   *  meaning. */
  readOnly: boolean;
  /** Permission flag (roadmap 229 S2): false when the signed-in user is a
   *  view-only member of the open shared project. Independent of `readOnly`. */
  canEdit: boolean;
  /** The editing gate for UI surfaces: `readOnly || !canEdit`. Use it on
   *  write affordances; keep the two source flags separate. */
  locked: boolean;
  /** Resolves null when the current project's pending local save failed (the
   *  open project is retained; callers must not treat it as a new project), or
   *  'cancelled' when the shared-save conflict discard guard was cancelled. */
  createProject: (title?: string, cloud?: boolean) => Promise<string | null | 'cancelled'>;
  /** Resolves false when the switch was aborted (e.g. a failed local flush, a
   *  stale/superseded open, or a missing local project) — callers must not
   *  close UI or consume tokens as if the switch succeeded. */
  openProject: (id: string, cloudDriveFileId?: string, onlineId?: string) => Promise<boolean>;
  deleteProject: (id: string, cloudDriveFileId?: string) => Promise<void>;
  renameProject: (id: string, title: string, driveFileId?: string) => void;
  /** Resolves false when the duplicate could not be created (failed local
   *  flush/write, read failure, or upload failure). */
  duplicateProject: (id: string, cloudDriveFileId?: string) => Promise<boolean>;
  /** Returns null when the import was aborted (failed local flush/write), or
   *  'cancelled' when the shared-save conflict discard guard was cancelled. */
  importProjectFromData: (data: Project) => Promise<string | null | 'cancelled'>;
  /** Explicit retry for a failed local save (banner recovery action). */
  retryLocalSave: () => boolean;
  /** Persist a standalone local copy AND its index entry atomically without
   *  touching the open project's save-error state (used by Move to Local).
   *  Rolls back the new blob if the index write fails. */
  saveLocalCopyWithIndex: (id: string, project: Project, meta: ProjectMeta) => LocalSaveResult;
  updateProjectMeta: (id: string, updates: Partial<ProjectMeta>) => void;
  registerPostSaveHandler: (handler: ((project: Project) => Promise<void>) | null) => void;
  driveSaveError: boolean;
  driveErrorMsg: string | null;
  driveRetryPending: boolean;
  storageQuotaError: boolean;
  /** Local-browser save failure for the open local project (quota or any
   *  other write failure). Persistent until a save succeeds; never flips
   *  readOnly/connectivity (roadmap 382). */
  localSaveError: LocalSaveFailure | null;
  /** Shared (Supabase) projects for the Project Manager's Shared tab —
   *  session state only, never persisted to the local index. */
  onlineProjects: ProjectMeta[];
  onlineLoading: boolean;
  onlineError: string | null;
  refetchOnlineProjects: () => void;
  /** Copy a project online (Collaborate) — the online copy becomes its
   *  synced identity; the offline original is left untouched. */
  collaborateProject: (id: string) => Promise<void>;
  /** S3.5: a peer saved while this client has unsaved edits — show the
   *  "Changes available · Reload" chip (never auto-applied). */
  onlineChangesAvailable: boolean;
  /** S3.5: a peer's save ping landed at `revision` (from presence). */
  applyPeerSave: (revision: number) => void;
  /** S3.5: re-read + LOAD the open shared project (the reload chip action). */
  reloadOnlineProject: () => Promise<void>;
  /** Roadmap 383: unresolved shared-save conflict — a newer server revision
   *  exists and the local copy was NOT uploaded. Automatic whole-blob saves
   *  are paused; both copies stay available for export/review. */
  onlineConflict: OnlineConflict | null;
  /** Explicit conflict recovery: re-read + LOAD the latest server copy,
   *  replacing the local edits only after the user confirms. Server untouched. */
  loadLatestOnlineVersion: () => Promise<boolean>;
  /** Re-read the latest server snapshot for the conflict banner (never writes). */
  refreshOnlineConflict: () => Promise<boolean>;
  /** Pending discard guard requested by a project-switching action when an
   *  unresolved conflict holds local-only edits. */
  conflictDiscardRequest: { id: number; reason: OnlineConflictDiscardReason } | null;
  resolveOnlineConflictDiscard: (id: number, confirmed: boolean) => void;
  /** S3 access push: the server told us our role changed (`null` = revoked).
   *  Applies the gate immediately and returns the PREVIOUS role (so the
   *  caller can phrase the message). RLS stays the enforcement point. */
  applyAccessPush: (role: CollaboratorRole | null) => CollaboratorRole | null;
  retryDriveSync: () => Promise<void>;
  retryConnectivity: () => Promise<boolean>;
  /** Returns false when a pending local save failed or the shared-save
   *  conflict discard guard was cancelled — the project stays open. */
  closeProject: (reason?: OnlineConflictDiscardReason) => Promise<boolean>;
  consumeLegacyMigrationNotice: () => LegacyMigrationResult | null;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [projectList, setProjectList] = useState<ProjectMeta[]>(() => loadProjectListFromStorage());
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const auth = useGoogleAuth();
  const driveFileIdRef = useRef<string | undefined>(undefined);
  const [driveSaveError, setDriveSaveError] = useState(false);
  const [driveErrorMsg, setDriveErrorMsg] = useState<string | null>(null);
  const [driveRetryPending, setDriveRetryPending] = useState(false);
  const [storageQuotaError, setStorageQuotaError] = useState(false);
  const [localSaveError, setLocalSaveError] = useState<LocalSaveFailure | null>(null);

  const blank = makeBlankProject();

  const [state, dispatch] = useReducer(reducer, {
    past: [],
    present: blank,
    future: [],
    _batchDepth: 0,
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const presentRef = useRef(state.present);
  presentRef.current = state.present;

  // Offline detection - block cloud project mutations when offline; local projects keep working
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [realOnline, setRealOnline] = useState(navigator.onLine);
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const lastSaveFailedRef = useRef(false);
  const projectListRef = useRef(projectList);
  projectListRef.current = projectList;
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;
  const localRevisionRef = useRef<LocalRevisionTracker>(createLocalRevisionTracker());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Monotonic ticket for in-flight project switches (cloud reads are async):
   *  a newer switch/create/import/close makes the older completion stale. */
  const openRequestSeqRef = useRef(0);
  const authStateRef = useRef({ isSignedIn: auth.isSignedIn, needsReauth: auth.needsReauth });
  authStateRef.current = { isSignedIn: auth.isSignedIn, needsReauth: auth.needsReauth };
  const probeRef = useRef<() => Promise<boolean>>(async () => false);

  // ---- Online projects (roadmap 229 S1, docs/COLLABORATION.md) --------------
  // The online copy's optimistic-concurrency counter lives in a ref — the
  // save pipeline bumps it per accepted write (server-side rooms replace
  // this at S4).
  const sbAuth = useSupabaseAuth();
  const onlineRevisionRef = useRef(0);
  // Generation of the loaded server copy: bumped by every LOAD (project
  // switch, explicit open/reload, Load latest, peer/room baseline). In-flight
  // save completions from an older generation are ignored (roadmap 383).
  const onlineEpochRef = useRef(0);
  // Serialized whole-blob save queue (one in-flight save per client, coalesced
  // follow-up) — created lazily after the step runner is defined.
  const onlineSaveQueueRef = useRef<OnlineSaveQueue | null>(null);
  const runOnlineSaveStepRef = useRef<OnlineSaveStep>(async () => 'skipped');
  const conflictDiscardSeqRef = useRef(0);
  const conflictDiscardIdRef = useRef<number | null>(null);
  const conflictDiscardResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [conflictDiscardRequest, setConflictDiscardRequest] = useState<{ id: number; reason: OnlineConflictDiscardReason } | null>(null);
  const sbAccountRef = useRef(sbAuth.account);
  sbAccountRef.current = sbAuth.account;
  const [onlineProjects, setOnlineProjects] = useState<ProjectMeta[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const onlineProjectsRef = useRef(onlineProjects);
  onlineProjectsRef.current = onlineProjects;

  // The caller's membership role on the OPEN shared project (S2). Keyed by
  // project id so a stale role can never leak onto the next project. Null =
  // unknown (local/Drive project, or a role fetch that failed) — the server
  // still enforces on every write; only a resolved 'viewer' locks editing.
  const [onlineRole, setOnlineRole] = useState<{ projectId: string; role: CollaboratorRole } | null>(null);
  // S3.5: set when a peer's save ping lands while we have unsaved edits — the
  // SaveIndicator shows the "Changes available · Reload" chip. Never auto-applies.
  const [onlineChangesAvailable, setOnlineChangesAvailable] = useState(false);
  const onlineChangesAvailableRef = useRef(false);
  onlineChangesAvailableRef.current = onlineChangesAvailable;
  // Roadmap 383: whole-blob save conflict state (shared projects without a
  // room). The ref mirrors state synchronously so the save pipeline gates on
  // it immediately — before React commits the next render.
  const [onlineConflict, setOnlineConflict] = useState<OnlineConflict | null>(null);
  const onlineConflictRef = useRef<OnlineConflict | null>(null);
  const dispatchOnlineConflict = useCallback((action: OnlineConflictAction): OnlineConflict | null => {
    const next = onlineConflictReducer(onlineConflictRef.current, action);
    if (next !== onlineConflictRef.current) {
      onlineConflictRef.current = next;
      setOnlineConflict(next);
    }
    return next;
  }, []);
  /** Ask the dialog bridge (inside ProjectDialogProvider) to confirm discarding
   *  an unresolved conflict before replacing/closing the open project. */
  const requestConflictDiscard = useCallback((reason: OnlineConflictDiscardReason): Promise<boolean> => {
    if (!needsOnlineConflictDiscardGuard(onlineConflictRef.current, currentProjectIdRef.current)) {
      return Promise.resolve(true);
    }
    if (conflictDiscardIdRef.current != null) return Promise.resolve(false);
    const id = ++conflictDiscardSeqRef.current;
    conflictDiscardIdRef.current = id;
    return new Promise<boolean>(resolve => {
      conflictDiscardResolverRef.current = resolve;
      setConflictDiscardRequest({ id, reason });
    });
  }, []);
  const resolveOnlineConflictDiscard = useCallback((id: number, confirmed: boolean) => {
    if (conflictDiscardIdRef.current !== id) return;
    conflictDiscardIdRef.current = null;
    const resolve = conflictDiscardResolverRef.current;
    conflictDiscardResolverRef.current = null;
    setConflictDiscardRequest(null);
    resolve?.(confirmed);
  }, []);
  // S3.5's clean/dirty gate: every accepted write dispatch bumps the change
  // counter; LOADs and successful online saves re-anchor the baseline. A
  // counter (not object identity) because the reducer returns fresh objects
  // for every action — including LOAD (ensureAllScenesHaveRows spreads).
  const changeCounterRef = useRef(0);
  const persistedAtCounterRef = useRef(0);
  /** LOAD + re-anchor the persisted baseline (open/reload/peer apply/import). */
  const loadBaseline = useCallback((project: Project) => {
    onlineEpochRef.current += 1;
    persistedAtCounterRef.current = changeCounterRef.current;
    // Roadmap 274: the single decode entrance (local, Drive, online, room
    // welcome) strips stored report markup before it becomes state. Identity
    // for projects without report designs.
    dispatch({ type: 'LOAD', payload: sanitizeProjectReportHtml(project) });
  }, []);
  const currentMetaForRole = projectList.find(p => p.id === currentProjectId);
  const currentOnlineRole: CollaboratorRole | null =
    currentMetaForRole?.onlineId && onlineRole?.projectId === currentProjectId ? onlineRole.role : null;
  const canEdit = currentOnlineRole !== 'viewer';
  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;
  const onlineRoleRef = useRef<CollaboratorRole | null>(currentOnlineRole);
  onlineRoleRef.current = currentOnlineRole;

  // ── S4 room transport (stage 1: actions + sync; per-user undo is the next
  // unit). One socket for the open shared project; hooked into the write path
  // (guardedDispatch sends, welcome/remote apply) and the save pipeline below.
  const currentOnlineId = currentMetaForRole?.onlineId ?? null;
  const sbUserId = sbAuth.account?.id ?? null;
  // The identity the ROOM sees for this window (from the accepted welcome) —
  // a diagnostic, since per-user undo is per ROOM user: two windows sharing a
  // roomUserId share one undo history by design (same account), and two
  // accounts must show two different ids.
  const roomIdentityRef = useRef<{ userId: string; role: RoomRole } | null>(null);
  // Per-USER room undo/redo availability, pushed by the room (join, own action,
  // undo, redo) — enables/disables the header buttons for THIS user only.
  const [roomUndoState, setRoomUndoState] = useState({ canUndo: false, canRedo: false });
  // The room's offline buffer (roadmap 239 stage 2) — edits accepted while the
  // room is not open queue in the client and replay after the next welcome.
  const [roomQueue, setRoomQueue] = useState<RoomQueueInfo>({ pending: 0, dropped: 0 });
  // Roadmap 242: every room error becomes ONE transient note near the header
  // undo/redo buttons (blocked undo/redo, empty stacks, refusals). Advisory —
  // never blocks editing; the `id` re-arms the auto-hide on repeats.
  const [roomNote, setRoomNote] = useState<{ id: number; message: string } | null>(null);
  const roomNoteSeqRef = useRef(0);
  const roomNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showRoomNote = useCallback((message: string) => {
    roomNoteSeqRef.current += 1;
    setRoomNote({ id: roomNoteSeqRef.current, message });
    if (roomNoteTimerRef.current) clearTimeout(roomNoteTimerRef.current);
    roomNoteTimerRef.current = setTimeout(() => setRoomNote(null), ROOM_NOTE_MS);
  }, []);
  const showRoomNoteRef = useRef(showRoomNote);
  showRoomNoteRef.current = showRoomNote;
  useEffect(() => {
    roomIdentityRef.current = null;
    setRoomUndoState({ canUndo: false, canRedo: false });
    setRoomQueue({ pending: 0, dropped: 0 });
    setRoomNote(null);
  }, [currentOnlineId, sbUserId]);
  useEffect(() => () => {
    if (roomNoteTimerRef.current) clearTimeout(roomNoteTimerRef.current);
  }, []);
  const { clientRef: roomClientRef, status: roomStatus } = useRoomTransport({
    onlineId: currentOnlineId,
    userId: sbUserId,
    getToken: async (projectId) => {
      // `dev:` tokens are LOOPBACK-ONLY (DEV_AUTH lives in the local worker's
      // .dev.vars). A dev build pointed at the DEPLOYED worker (VITE_ROOMS_URL)
      // is a real-server test — real accounts, real tokens, HMR included — so
      // it mints through the function like any production client.
      if (usesDevRoomTokens(roomsUrl(), import.meta.env.DEV)) {
        return `dev:${sbUserId}:${onlineRoleRef.current ?? 'editor'}`;
      }
      return fetchRoomToken(projectId);
    },
    getInitProject: () => (canEditRef.current ? serializeProject(presentRef.current) : null),
    onWelcome: (welcome) => {
      // The room's snapshot is the truth while connected: rebaseline, then fold
      // the replay as REMOTE applies — raw dispatch, never counted as local
      // changes, never pushed back (the room already has them).
      roomIdentityRef.current = { userId: welcome.userId, role: welcome.role };
      loadBaseline(welcome.project);
      for (const entry of welcome.replay) {
        dispatch(entry.action);
        notifyAgentBridge(entry.action);
      }
    },
    onUndoState: (state) => setRoomUndoState(state),
    onReplayQueued: (action) => {
      // Roadmap 239 stage 2: the welcome reset the state to the room's
      // snapshot; re-apply the buffered edit locally so the UI never flashes
      // it away, then streamAction sends it right after (its echo is deduped
      // like every optimistic local apply).
      dispatch(action);
      notifyAgentBridge(action);
    },
    onPendingChange: (info) => setRoomQueue(prev =>
      prev.pending === info.pending && prev.dropped === info.dropped ? prev : info),
    onRemote: (remote) => {
      // A peer's room undo arrives as a normal update carrying the rebased
      // state as a `LOAD` action — re-anchor the persisted baseline instead of
      // counting it as a local change (it is never pushed back; the room owns
      // the log). Everything else folds through the plain dispatch path.
      if (remote.action.type === 'LOAD') loadBaseline(remote.action.payload);
      else {
        dispatch(remote.action);
        // Glide grids flash the cells a peer actually changed (roadmap 364).
        // A peer undo arrives as LOAD (rebaseline) — structural, no flash.
        notifyGlidePeerChange();
      }
      notifyAgentBridge(remote.action);
    },
    onError: (message) => {
      console.warn('[rooms]', message);
      // Roadmap 242: room errors are advisory UI now (blocked undo, empty
      // stacks, refusals) — the ONE transient note near the undo/redo buttons.
      showRoomNoteRef.current(message);
    },
    onRejected: (reason) => {
      // The optimistic apply is about to be rolled back by the forced re-sync.
      // Never let that read as "the button did nothing": in practice this is a
      // stale room worker (its bundled ACTION_TYPES predates the action).
      console.warn('[rooms] action rejected:', reason);
      showRoomNoteRef.current(`That edit was refused by the live session (${reason}) — update the room worker, then try again.`);
    },
  });
  const roomStatusRef = useRef<RoomStatus>('closed');
  roomStatusRef.current = roomStatus;
  const roomQueueRef = useRef(roomQueue);
  roomQueueRef.current = roomQueue;
  /** True while the room owns this project's writes (connected / reconnecting). */
  const roomActive = useCallback(() => roomStatusRef.current !== 'closed', []);
  /** True while a room transport is MOUNTED for this project (any status):
   *  the room's action log + offline buffer are then the ONE write path — the
   *  Supabase blob must never be pushed while a room owns the project (a stale
   *  whole-blob save would diverge from the room's action log and the room's
   *  next welcome/undo would drop it — roadmap 239). Shared projects WITHOUT a
   *  transport (rooms not configured / signed out) keep the pre-S4 blob path,
   *  now conflict-preserving (roadmap 383). */
  const roomOwnsProject = useCallback(() => roomClientRef.current != null, []);

  /** Re-read the open shared project's role (focus + after a permission-ish
   *  save failure): a demotion locks the UI, a revocation locks it AND
   *  surfaces the reason (role changes take effect on the next request). */
  const recheckOnlineRole = useCallback(async () => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId || !sbAccountRef.current) return;
    try {
      const role = await getMyRole(meta.onlineId);
      if (role) {
        setOnlineRole({ projectId: meta.id, role });
      } else {
        // Membership row gone (revoked): lock — the server rejects the next write anyway.
        setOnlineRole({ projectId: meta.id, role: 'viewer' });
        setDriveErrorMsg('You no longer have access to this shared project.');
        setDriveSaveError(true);
      }
    } catch {
      // Transient — keep the current role.
    }
  }, []);

  /**
   * S3.5 — a peer's whole-blob save landed at `remoteRevision`. When this
   * client has NO unsaved changes it silently re-reads and applies (LOAD
   * clears history — acceptable while clean); with local edits — committed or
   * still in flight (a manager field / Report Designer text being typed,
   * `inFlightEdits`) — it only raises the "Changes available · Reload" flag:
   * local edits are never clobbered (without a room a later save conflicts
   * instead of overwriting — roadmap 383). Saves are the peers' own; revisions
   * are monotonic so out-of-order reads can't regress.
   */
  const applyPeerSave = useCallback(async (remoteRevision: number) => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId || !sbAccountRef.current) return;
    // S4: while the room owns the writes, peer save pings are moot — the room
    // broadcasts every accepted edit, a blob reload would only regress state.
    if (roomActive()) return;
    if (!(remoteRevision > onlineRevisionRef.current)) return;
    try {
      const fresh = await readOnlineProject(meta.onlineId);
      if (currentProjectIdRef.current !== meta.id) return;
      // Roadmap 383: an unresolved conflict already keeps the local edits and
      // pauses saves; a peer ping only refreshes the latest server snapshot for
      // review — it never clobbers local work or clears the conflict.
      if (onlineConflictRef.current?.projectId === meta.id) {
        dispatchOnlineConflict({
          type: 'SNAPSHOT_REFRESHED',
          projectId: meta.id,
          currentRevision: fresh.revision,
          serverProject: fresh.project,
        });
        setOnlineChangesAvailable(false);
        return;
      }
      if (!(fresh.revision > onlineRevisionRef.current)) return; // resolved meanwhile
      if (changeCounterRef.current === persistedAtCounterRef.current && !hasInFlightEdits()) {
        onlineRevisionRef.current = fresh.revision;
        setOnlineChangesAvailable(false);
        // Grids diff their visible rows after the reload and flash the changes.
        notifyGlidePeerChange();
        loadBaseline(fresh.project);
      } else {
        setOnlineChangesAvailable(true);
      }
    } catch (e) {
      // Leave both the flag and the local state alone — the next open/reload
      // (or the peer's next ping) re-reads from the server.
      console.warn('[presence] could not re-read the peer save:', e);
    }
  }, [loadBaseline, dispatchOnlineConflict]);

  /** The explicit "Changes available · Reload" action: re-read + LOAD the open
   *  project, discarding local unsaved edits (the user chose to). Also the
   *  explicit server-copy reload that resolves a roadmap-383 conflict. */
  const reloadOnlineProject = useCallback(async () => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId || !sbAccountRef.current) return;
    try {
      const fresh = await readOnlineProject(meta.onlineId);
      if (currentProjectIdRef.current !== meta.id) return;
      onlineRevisionRef.current = fresh.revision;
      setOnlineChangesAvailable(false);
      dispatchOnlineConflict({ type: 'CLEARED', projectId: meta.id });
      notifyGlidePeerChange();
      loadBaseline(fresh.project);
    } catch (e: any) {
      console.warn('[presence] reload failed:', e);
      if (onlineConflictRef.current?.projectId === meta.id) {
        dispatchOnlineConflict({
          type: 'SNAPSHOT_FAILED',
          projectId: meta.id,
          message: e?.message || 'Could not reload the shared project.',
        });
      }
      setDriveErrorMsg(e?.message || 'Could not reload the shared project.');
    }
  }, [loadBaseline, dispatchOnlineConflict]);

  // The S3.5 offer and the unresolved conflict are per project — clear them
  // whenever the open project changes (a conflict also clears on an explicit
  // "Load latest" / server reload, never automatically while local is unsaved).
  useEffect(() => {
    setOnlineChangesAvailable(false);
    dispatchOnlineConflict({ type: 'PROJECT_CHANGED', projectId: currentProjectId });
  }, [currentProjectId, dispatchOnlineConflict]);

  // The local revision tracker follows the actually-open project id (the
  // localStorage key, which can differ from a freshly-generated import id).
  // A project-change is a clean baseline; a retained project keeps its pending
  // revision and failure banner (its id did not change).
  useEffect(() => {
    // A project switch starts from a clean baseline unless the open path
    // already marked the newly loaded local project pending (normalized LOAD
    // content — e.g. activeRibbonId repair — must still persist).
    if (localRevisionRef.current.projectId !== currentProjectId) {
      localRevisionRef.current = reanchorLocalRevision(localRevisionRef.current, currentProjectId);
    }
    setLocalSaveError(null);
    setStorageQuotaError(false);
  }, [currentProjectId]);

  // Drive / online / shared projects own their writes — drop any local pending
  // mark when the open project becomes cloud-owned (collaborate / move to Drive).
  useEffect(() => {
    const meta = projectList.find(p => p.id === currentProjectId);
    if (!currentProjectId || !meta || (!meta.driveFileId && !meta.onlineId)) return;
    const tracker = localRevisionRef.current;
    if (tracker.projectId === currentProjectId && tracker.revision > tracker.persistedRevision) {
      localRevisionRef.current = reanchorLocalRevision(tracker, currentProjectId);
    }
    setLocalSaveError(prev => (prev ? null : prev));
    setStorageQuotaError(prev => (prev ? false : prev));
  }, [currentProjectId, projectList]);

  /**
   * S3 access push (user request 2026-10-12): the server broadcasts role
   * changes and revocations on the presence channel. Apply them immediately —
   * a demoted editor locks now, a revoked member is locked here and the caller
   * kicks them out (closes the project). No-op for anything but the open
   * shared project; returns the previous role for the message.
   */
  const applyAccessPush = useCallback((role: CollaboratorRole | null): CollaboratorRole | null => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId) return null;
    const previous = onlineRoleRef.current;
    if (role) {
      setOnlineRole({ projectId: meta.id, role });
    } else {
      setOnlineRole({ projectId: meta.id, role: 'viewer' });
      setDriveErrorMsg('You no longer have access to this shared project.');
      setDriveSaveError(true);
    }
    return previous;
  }, []);

  const refetchOnlineProjects = useCallback(() => {
    if (!sbAuth.account) {
      setOnlineProjects([]);
      setOnlineError(null);
      setOnlineLoading(false);
      return;
    }
    setOnlineLoading(true);
    listOnlineProjects()
      .then(metas => {
        setOnlineProjects(metas);
        setOnlineError(null);
      })
      .catch((e: any) => setOnlineError(e?.message || 'Failed to load online projects'))
      .finally(() => setOnlineLoading(false));
  }, [sbAuth.account]);

  useEffect(() => { refetchOnlineProjects(); }, [refetchOnlineProjects]);

  // The OPEN shared project's row in the Shared catalog mirrors the open
  // DOCUMENT's title (roadmap 249/253): a peer's rename arrives as a room
  // action (or an undo / welcome `LOAD`), the header updates instantly — and
  // the Project Manager's row for that project must not lag behind it, nor
  // may a fetch that resolved just before the rename push overwrite it back.
  // Runs whenever either side changes; the equality guard stops the loop.
  useEffect(() => {
    if (!currentOnlineId) return;
    setOnlineProjects(prev => {
      const idx = prev.findIndex(p => p.onlineId === currentOnlineId);
      if (idx < 0 || prev[idx].title === state.present.title) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], title: state.present.title };
      return next;
    });
  }, [currentOnlineId, state.present.title, onlineProjects]);

  // Live connectivity/sync snapshot for the agent bridge diagnostics()
  const connStateRef = useRef({
    isOnline: navigator.onLine,
    realOnline: navigator.onLine,
    driveSaveError: false,
    driveRetryPending: false,
    driveErrorMsg: null as string | null,
  });
  connStateRef.current = { isOnline, realOnline, driveSaveError, driveRetryPending, driveErrorMsg };
  const syncDiagRef = useRef({
    lastProbeAt: 0,
    lastProbeOk: true,
    lastProbeError: null as string | null,
    saveRetryCount: 0,
    lastPayloadBytes: 0,
  });

  const MAX_SAVE_RETRIES = 4;
  const retryCountRef = useRef(0);

  /** Record a typed shared-save conflict: keep the local state untouched,
   *  pause the save pipeline, stay out of the transient/permission surfaces
   *  (no retry spinner, no retry timer, no offline/viewer lock). */
  const handleOnlineConflict = useCallback((projectId: string, err: OnlineSaveConflictError): OnlineConflict | null => {
    if (currentProjectIdRef.current !== projectId) return null;
    // A conflict based on an older revision than the server copy currently
    // loaded is stale (e.g. an in-flight save overtaken by Load latest).
    if (isStaleOnlineConflictError(err, onlineRevisionRef.current)) return null;
    const conflict = conflictFromError(projectId, err);
    if (!conflict) return null;
    dispatchOnlineConflict({ type: 'DETECTED', conflict });
    setOnlineChangesAvailable(false);
    setDriveSaveError(false);
    setDriveErrorMsg(null);
    setDriveRetryPending(false);
    retryCountRef.current = 0;
    syncDiagRef.current.saveRetryCount = 0;
    return conflict;
  }, [dispatchOnlineConflict]);

  /** Re-read the latest server copy for an unresolved conflict (read-only). */
  const refreshOnlineConflictSnapshot = useCallback(async (projectId: string, onlineId: string): Promise<boolean> => {
    if (onlineConflictRef.current?.projectId !== projectId) return false;
    try {
      const fresh = await readOnlineProject(onlineId);
      if (currentProjectIdRef.current !== projectId) return false;
      if (onlineConflictRef.current?.projectId !== projectId) return false;
      dispatchOnlineConflict({
        type: 'SNAPSHOT_REFRESHED',
        projectId,
        currentRevision: fresh.revision,
        serverProject: fresh.project,
      });
      return true;
    } catch (e: any) {
      if (currentProjectIdRef.current !== projectId) return false;
      if (onlineConflictRef.current?.projectId !== projectId) return false;
      dispatchOnlineConflict({
        type: 'SNAPSHOT_FAILED',
        projectId,
        message: e?.message || 'Could not read the latest shared copy.',
      });
      return false;
    }
  }, [dispatchOnlineConflict]);

  /** Context action: re-read the latest server snapshot for the open conflict. */
  const refreshOnlineConflict = useCallback(async (): Promise<boolean> => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId) return false;
    return refreshOnlineConflictSnapshot(meta.id, meta.onlineId);
  }, [refreshOnlineConflictSnapshot]);

  /** Explicit conflict resolution: replace the local copy with the latest
   *  server version (the caller confirmed). Clears the conflict only after a
   *  successful read; the server is never touched. */
  const loadLatestOnlineVersion = useCallback(async (): Promise<boolean> => {
    const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    if (!meta?.onlineId || !sbAccountRef.current) return false;
    try {
      const fresh = await readOnlineProject(meta.onlineId);
      if (currentProjectIdRef.current !== meta.id) return false;
      onlineRevisionRef.current = fresh.revision;
      setOnlineChangesAvailable(false);
      dispatchOnlineConflict({ type: 'CLEARED', projectId: meta.id });
      notifyGlidePeerChange();
      loadBaseline(fresh.project);
      return true;
    } catch (e: any) {
      console.warn('[shared] could not load the latest server copy:', e);
      if (currentProjectIdRef.current === meta.id) {
        dispatchOnlineConflict({
          type: 'SNAPSHOT_FAILED',
          projectId: meta.id,
          message: e?.message || 'Could not read the latest shared copy.',
        });
      }
      return false;
    }
  }, [dispatchOnlineConflict, loadBaseline]);

  // Bounded auto-retry for transient network-level save failures (Safari
  // dropping the upload mid-flight, flaky Wi-Fi, Google edge blips,
  // ad-blocker interference that stalls uploads ~25% of the time). Each
  // retry is a fresh connection — the failure mode self-heals. Exponential
  // backoff 2s/4s/8s/16s; every save attempt gets a fresh budget (the reset
  // lives at the top of the save effect), so a bad episode can never exhaust
  // retries for later edits. Retries chain until the budget runs out: the
  // header keeps its loading spinner while `driveRetryPending` is true and
  // only flips to the red `driveSaveError` state once the budget is spent.
  const scheduleSaveRetry = useCallback(() => {
    if (retryCountRef.current >= MAX_SAVE_RETRIES) {
      // Budget exhausted — the failure is terminal, surface the red state.
      setDriveRetryPending(false);
      setDriveSaveError(true);
      return;
    }
    const attempt = ++retryCountRef.current;
    syncDiagRef.current.saveRetryCount = retryCountRef.current;
    setDriveRetryPending(true);
    setTimeout(() => {
      const meta = projectListRef.current.find(p => p.id === currentProjectIdRef.current);
      if (meta?.onlineId) {
        if (!sbAccountRef.current) {
          setDriveRetryPending(false);
          setDriveSaveError(true);
          return;
        }
        // Roadmap 383: an unresolved conflict pauses ALL whole-blob writes —
        // never push a stale payload from a retry timer (and never reschedule).
        if (isConflictForProject(onlineConflictRef.current, meta.id)) {
          setDriveRetryPending(false);
          return;
        }
        if (roomOwnsProject()) {
          setDriveRetryPending(false);
          return;
        }
        console.warn(`[sync] save retry ${attempt}/${MAX_SAVE_RETRIES}… (online)`);
        // Route through the ONE serialized online save queue: a retry timer
        // never launches a concurrent whole-blob write next to an in-flight
        // autosave/manual save — it coalesces behind it (roadmap 383).
        void onlineSaveQueueRef.current?.request('retry').catch((err) => {
          console.error('Online save retry failed:', err);
          setDriveErrorMsg(driveErrorDetail(err));
          scheduleSaveRetry();
        });
        return;
      }
      const token = sessionStorage.getItem('lemon_google_token');
      if (!token || !meta?.driveFileId) {
        setDriveRetryPending(false);
        setDriveSaveError(true);
        return;
      }
      console.warn(`[sync] save retry ${attempt}/${MAX_SAVE_RETRIES}…`);
      pushProjectAndUpdateIndex(token, { ...presentRef.current }, meta.driveFileId)
        .then(() => {
          setDriveSaveError(false);
          setDriveErrorMsg(null);
          lastSaveFailedRef.current = false;
          setRealOnline(true);
          retryCountRef.current = 0;
          syncDiagRef.current.saveRetryCount = 0;
          setDriveRetryPending(false);
        })
        .catch((err2: any) => {
          console.error('Drive save retry failed:', err2);
          setDriveErrorMsg(driveErrorDetail(err2));
          scheduleSaveRetry();
        });
    }, Math.pow(2, attempt) * 2000);
  }, []);

  /** ONE serialized whole-blob save step for the open shared project (roadmap
   *  383 follow-up). All online write triggers (autosave, retry timer, manual
   *  retry) run through `onlineSaveQueueRef` so at most one save is in flight;
   *  an edit during a slow save queues ONE follow-up that reads the fresh
   *  revision and latest local snapshot. Stale completions from before an
   *  explicit server reload / project switch are ignored. */
  const runOnlineSaveStep = useCallback(async (trigger: OnlineSaveTrigger): Promise<OnlineSaveOutcome> => {
    const projectId = currentProjectIdRef.current;
    if (!projectId) return 'skipped';
    const meta = projectListRef.current.find(p => p.id === projectId);
    if (!meta?.onlineId) return 'skipped';
    const clean = changeCounterRef.current === persistedAtCounterRef.current;
    const gate = onlineBlobSaveGate({
      canEdit: canEditRef.current,
      roomOwnsProject: roomOwnsProject(),
      conflictProjectId: onlineConflictRef.current?.projectId ?? null,
      projectId,
      clean,
      // Auto-save respects connectivity/account before attempting; retry and
      // manual callers already checked the account and let the request hit
      // the network (preserving transient retry semantics).
      signedIn: trigger === 'auto' ? !!sbAccountRef.current : true,
      online: trigger === 'auto' ? isOnlineRef.current : true,
    });
    if (gate === 'conflict') {
      if (trigger === 'retry') setDriveRetryPending(false);
      return 'conflict';
    }
    if (gate !== 'write') {
      if (gate === 'offline') {
        lastSaveFailedRef.current = true;
        setRealOnline(false);
        setDriveSaveError(true);
        setDriveErrorMsg(sbAccountRef.current ? 'No internet connection' : 'Sign in to save this shared project');
        setDriveRetryPending(false);
        return 'offline';
      }
      if (trigger === 'retry') setDriveRetryPending(false);
      return 'skipped';
    }
    if (!sbAccountRef.current) {
      lastSaveFailedRef.current = true;
      setDriveSaveError(true);
      setDriveRetryPending(false);
      setDriveErrorMsg('Sign in to save this shared project');
      return 'offline';
    }

    const epoch = onlineEpochRef.current;
    const project = presentRef.current;
    const expectedRevision = onlineRevisionRef.current;
    const counterAtSave = changeCounterRef.current;
    try {
      const nextRevision = await saveOnlineProject(meta.onlineId, project, expectedRevision);
      if (isStaleOnlineSaveContext({
        requestEpoch: epoch,
        currentEpoch: onlineEpochRef.current,
        requestProjectId: projectId,
        currentProjectId: currentProjectIdRef.current,
      })) {
        // An explicit reload / Load latest / project switch happened while
        // this save was in flight — never let its completion overwrite the
        // freshly loaded baseline. If the stale request still committed a
        // newer revision on the SAME open project (reload read the old row
        // before this write landed), advance the revision ref so the next
        // save starts from the real server revision instead of self-
        // conflicting. A project switch is ignored (fresh open rereads).
        if (currentProjectIdRef.current === projectId && nextRevision > onlineRevisionRef.current) {
          onlineRevisionRef.current = nextRevision;
          notifyLocalSave(nextRevision);
        }
        return 'stale';
      }
      onlineRevisionRef.current = nextRevision;
      persistedAtCounterRef.current = counterAtSave;
      setOnlineChangesAvailable(false);
      notifyLocalSave(nextRevision);
      lastSaveFailedRef.current = false;
      setRealOnline(true);
      setProjectList(prev => {
        if (!prev.some(p => p.id === projectId)) return prev;
        const updated = prev.map(p =>
          p.id === projectId
            ? { ...p, title: project.title, lastModified: Date.now() }
            : p
        );
        saveProjectListToStorage(updated);
        return updated;
      });
      setDriveSaveError(false);
      setDriveErrorMsg(null);
      setDriveRetryPending(false);
      retryCountRef.current = 0;
      syncDiagRef.current.saveRetryCount = 0;
      return 'saved';
    } catch (err: any) {
      if (isStaleOnlineSaveContext({
        requestEpoch: epoch,
        currentEpoch: onlineEpochRef.current,
        requestProjectId: projectId,
        currentProjectId: currentProjectIdRef.current,
      })) {
        // Stale failure from before a reload/switch — ignore (do not
        // re-enter conflict or surface errors on the fresh copy). Non-terminal
        // so any queued follow-up still runs for the new state.
        return 'stale';
      }
      if (isOnlineSaveConflictError(err)) {
        if (isStaleOnlineConflictError(err, onlineRevisionRef.current)) return 'stale';
        console.error('Online save conflict:', err);
        handleOnlineConflict(projectId, err);
        return 'conflict';
      }
      if (classifyOnlineSaveFailure(err) === 'permission') {
        // Demoted/revoked mid-session — same explicit permission path as
        // before (re-read role, lock view-only, no conflict, no retry).
        console.error('Online save permission failure:', err);
        void recheckOnlineRole();
        setDriveErrorMsg('View only — you do not have permission to save this shared project.');
        lastSaveFailedRef.current = true;
        setDriveRetryPending(false);
        setDriveSaveError(true);
        return 'permission';
      }
      console.error('Online save failed:', err);
      setDriveErrorMsg(driveErrorDetail(err));
      lastSaveFailedRef.current = true;
      if (trigger === 'manual') {
        setDriveSaveError(true);
        setDriveRetryPending(false);
        return 'transient';
      }
      scheduleSaveRetry();
      return 'transient';
    }
  }, [scheduleSaveRetry, handleOnlineConflict, recheckOnlineRole, roomOwnsProject]);
  runOnlineSaveStepRef.current = runOnlineSaveStep;
  if (!onlineSaveQueueRef.current) {
    onlineSaveQueueRef.current = new OnlineSaveQueue((trigger) => runOnlineSaveStepRef.current(trigger));
  }

  // Proactive connectivity probe - the browser `offline` event is slow/unreliable (Wi-Fi
  // drops can leave navigator.onLine true for a long time), so ping Google on a
  // 10s interval plus key events. Auth state wins over probe results: an HTTP
  // response (even 401/403) proves the network is up, but never unlocks editing
  // while the session is signed out or expired. Uses the no-auth captive-portal
  // endpoint (204) — no 401 console spam and no token involvement.
  useEffect(() => {
    const currentMeta = () => projectListRef.current.find(p => p.id === currentProjectIdRef.current);
    const isCloudContext = () => !!currentMeta()?.driveFileId || !!currentMeta()?.onlineId || authStateRef.current.isSignedIn || !!sbAccountRef.current;
    const probe = async (): Promise<boolean> => {
      if (!isCloudContext()) return true;
      try {
        // Any HTTP response (200/401/403/204/429/5xx…) proves the network is up —
        // only a thrown fetch (no response) means offline. Never classify a
        // Drive API hiccup as "no internet" (that locks the project and drops
        // edits while the connection is actually fine).
        // gstatic/generate_204 is Google's captive-portal endpoint: no auth,
        // always 204, and `no-cors` keeps the fetch opaque-but-resolving so
        // CORS can never turn a healthy network into an "offline" verdict.
        await fetch('https://www.gstatic.com/generate_204', {
          method: 'HEAD',
          mode: 'no-cors',
          cache: 'no-store',
        });
        syncDiagRef.current.lastProbeAt = Date.now();
        syncDiagRef.current.lastProbeOk = true;
        syncDiagRef.current.lastProbeError = null;
        setIsOnline(true);
        lastSaveFailedRef.current = false;
        const meta = currentMeta();
        if (meta?.onlineId) {
          if (sbAccountRef.current) setRealOnline(true);
        } else if (meta?.driveFileId && authStateRef.current.isSignedIn && !authStateRef.current.needsReauth) {
          setRealOnline(true);
        }
        return meta?.onlineId
          ? !!sbAccountRef.current
          : !meta?.driveFileId || (authStateRef.current.isSignedIn && !authStateRef.current.needsReauth);
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        syncDiagRef.current.lastProbeAt = Date.now();
        syncDiagRef.current.lastProbeOk = false;
        syncDiagRef.current.lastProbeError = detail;
        console.warn('[connectivity] probe failed:', detail);
        setIsOnline(false);
        if (currentMeta()?.driveFileId || currentMeta()?.onlineId) setRealOnline(false);
        lastSaveFailedRef.current = true;
        return false;
      }
    };
    probeRef.current = probe;
    const onOffline = () => {
      setIsOnline(false);
      if (currentMeta()?.driveFileId || currentMeta()?.onlineId) setRealOnline(false);
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      void probe();
      // A demotion/promotion/revoke applies on the next request; picking it
      // up on focus keeps the UI honest without polling.
      void recheckOnlineRole();
    };
    const conn = (navigator as any).connection;
    conn?.addEventListener?.('change', probe);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', probe);
    window.addEventListener('online', probe);
    window.addEventListener('offline', onOffline);
    probe();
    // The 10 s cadence is for a visible tab only (audit P13): a backgrounded
    // iPad must not keep waking the radio. Returning to the tab probes at once
    // (onVisibility above), so the lock state is never a tick behind.
    const interval = setInterval(() => {
      if (!document.hidden) void probe();
    }, 10_000);
    return () => {
      clearInterval(interval);
      conn?.removeEventListener?.('change', probe);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', probe);
      window.removeEventListener('online', probe);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  const isCurrentCloudProject = useCallback(() => {
    const meta = projectListRef.current.find(p => p.id === currentProjectId);
    return !!meta?.driveFileId || !!meta?.onlineId;
  }, [currentProjectId]);
  /** View-only members of a shared project: every write dispatch is dropped
   *  (the server rejects them too — this only keeps the client honest). */
  const isCurrentOnlineProject = useCallback(() => {
    return !!projectListRef.current.find(p => p.id === currentProjectIdRef.current)?.onlineId;
  }, []);
  const guardedDispatch = useCallback((rawAction: Action, opts?: { notify?: boolean }): boolean => {
    // Complete omitted budget snapshot payloads BEFORE the local apply and room
    // send: a stale room worker still runs the old fallbacks, so it, the
    // broadcast and this client all apply the same explicit values. Unsupported
    // omitted no-ops are skipped at both boundaries.
    const budgetSafeAction = normalizeBudgetSnapshotAction(presentRef.current, rawAction);
    if (!budgetSafeAction) return false;
    // UPDATE_LOCATION clears arrive as `undefined` keys; JSON (room send /
    // worker log) drops them, so turn them into explicit null sentinels before
    // the local apply and sendAction so peers and replay clear the same fields.
    const action = normalizeLocationUpdateAction(budgetSafeAction);
    if (action.type !== 'LOAD') {
      if (!realOnline && isCurrentCloudProject()) return false;
      if (isCurrentOnlineProject() && !canEditRef.current) return false;
      changeCounterRef.current++;
      const projectId = currentProjectIdRef.current;
      const meta = projectId ? projectListRef.current.find(p => p.id === projectId) : undefined;
      // Cloud/shared projects never get a local pending mark. Local projects
      // AND missing-meta projects fail closed by tracking the revision (the
      // flush then surfaces missing-meta instead of silently losing it).
      if (projectId && !(meta && !isLocalProject(meta))) {
        localRevisionRef.current = noteLocalCommit(localRevisionRef.current, projectId);
      }
    } else {
      const projectId = currentProjectIdRef.current;
      const meta = projectId ? projectListRef.current.find(p => p.id === projectId) : undefined;
      const mode = localLoadMode(projectId, meta, action.payload?.id);
      if (mode === 'reject') {
        throw new Error(
          `Cannot LOAD project ${action.payload?.id ?? '(missing id)'} while ${projectId} is open`,
        );
      }
      // Cloud/shared LOADs keep the clean persisted baseline (no S3.5 echo).
      persistedAtCounterRef.current = changeCounterRef.current;
      // A local guarded/bridge LOAD replaces committed content: mark a pending
      // revision so the single local-save owner persists the loaded state.
      if (mode === 'commit' && projectId) {
        localRevisionRef.current = noteLocalCommit(localRevisionRef.current, projectId);
      }
    }
    dispatch(action);
    // S4: every accepted local edit streams to the room (optimistic local apply
    // above; the room is the ordering authority). LOAD/UNDO/REDO match the
    // room's own refuse-set — undo becomes a room operation in the per-user
    // undo unit, so it is deliberately not sent yet.
    if (action.type !== 'LOAD' && action.type !== 'UNDO' && action.type !== 'REDO') {
      roomClientRef.current?.sendAction(generateUUID(), action);
    }
    // Roadmap 296: every ACCEPTED dispatch through this seam notifies onAction
    // subscribers — UI edits used to be silent. The bridge path opts out and
    // notifies itself after its flushSync, so listeners that read state see
    // the committed action.
    if (opts?.notify !== false) notifyAgentBridge(action);
    return true;
  }, [realOnline, isCurrentCloudProject, isCurrentOnlineProject]);

  /**
   * The ONE undo/redo routing for EVERY affordance — Cmd+Z / Cmd+Shift+Z, the
   * header + popout-toolbar buttons, and popout windows: for a SHARED project
   * the room (per-user undo), else the local transcript. A shared project NEVER
   * falls back to the local transcript: that UNDO is deliberately not
   * transported (`guardedDispatch` excludes it), so it would revert this window
   * alone and silently diverge it from every peer — the "undo lands on me but
   * not my peer" report. Returns true when the affordance ran (or warned).
   *
   * Roadmap 250/251: every edit is dispatched when it finishes (commit on
   * blur), so there is no surface-local history to consult first — undo
   * granularity is one committed edit.
   */
  const undo = useCallback((): boolean => {
    if (isCurrentOnlineProject()) {
      if (!roomClientRef.current?.sendUndo()) {
        console.warn('[rooms] undo unavailable — the shared project is not connected to the room');
        showRoomNoteRef.current('Undo needs a live room connection');
      }
      return true;
    }
    notifyGlideLocalChange();
    guardedDispatch({ type: 'UNDO' });
    return true;
  }, [guardedDispatch, isCurrentOnlineProject]);
  const redo = useCallback((): boolean => {
    if (isCurrentOnlineProject()) {
      if (!roomClientRef.current?.sendRedo()) {
        console.warn('[rooms] redo unavailable — the shared project is not connected to the room');
        showRoomNoteRef.current('Redo needs a live room connection');
      }
      return true;
    }
    notifyGlideLocalChange();
    guardedDispatch({ type: 'REDO' });
    return true;
  }, [guardedDispatch, isCurrentOnlineProject]);
  /** The room's per-USER availability, gated by a LIVE room (open only — while
   *  the room is connecting/unreachable the buttons are refused: there is
   *  nothing to rebase, and the offline buffer holds edits, never undo) and
   *  write permission. */
  const roomCanUndoRedo = !!currentOnlineId && roomStatus === 'open' && canEdit;
  const canRoomUndo = roomCanUndoRedo && roomUndoState.canUndo;
  const canRoomRedo = roomCanUndoRedo && roomUndoState.canRedo;
  /**
   * The LOCAL transcript only backs undo/redo on a LOCAL/Drive project. On a
   * shared project the transcript also accumulates PEER edits (every `remote`
   * folds through the reducer), so a transcript undo would revert someone
   * else's work in this window alone — the buttons must ignore it there (the
   * unsaved element-manager history stays valid for both kinds).
   */
  const canLocalUndo = !currentOnlineId && state.past.length > 0;
  const canLocalRedo = !currentOnlineId && state.future.length > 0;

  // Agentic debug bridge (dev builds or localStorage LEMON_AGENT=1): exposes
  // state reads + dispatch as window.__lemonSchedule — see AGENTS.md.
  // Notify the bridge of every action (it no-ops when uninstalled).
  const bridgeDispatch = useCallback((action: Action) => {
    // LOAD replaces the whole project and normally bypasses the edit gates
    // for app boot/sync; the debug/agent bridge must never use it to bypass
    // read-only/viewer sessions.
    if (action.type === 'LOAD' && (!connStateRef.current.realOnline || !canEditRef.current)) {
      throw new Error('[lemon bridge] LOAD is refused while the project is read-only or view-only');
    }
    // flushSync: agent dispatches must be visible to an immediately-following
    // getState() read (React would otherwise batch the update to the next
    // render, making same-tick dispatch→read pairs return stale state).
    let applied = false;
    flushSync(() => { applied = guardedDispatch(action, { notify: false }); });
    if (!applied) throw new Error('[lemon bridge] dispatch refused — the project is read-only or view-only');
    notifyAgentBridge(action);
  }, [guardedDispatch]);

  useEffect(() => {
    const uninstall = installAgentBridge({
      getState: () => stateRef.current,
      getProject: () => stateRef.current.present,
      dispatch: (action) => bridgeDispatch(action),
      getProjectList: () => projectListRef.current,
      getCurrentProjectId: () => currentProjectIdRef.current,
      getConnectivity: () => ({
        ...connStateRef.current,
        ...syncDiagRef.current,
        signedIn: authStateRef.current.isSignedIn,
        needsReauth: authStateRef.current.needsReauth,
        projectIsCloud: !!projectListRef.current.find(p => p.id === currentProjectIdRef.current)?.driveFileId,
        supabaseConfigured: isSupabaseConfigured,
        supabaseSignedIn: !!sbAccountRef.current,
        projectIsOnline: !!projectListRef.current.find(p => p.id === currentProjectIdRef.current)?.onlineId,
        onlineProjectCount: onlineProjectsRef.current.length,
        navigatorOnLine: navigator.onLine,
        readOnly: !connStateRef.current.realOnline,
        onlineRole: onlineRoleRef.current,
        canEdit: canEditRef.current,
        editLocked: !canEditRef.current || !connStateRef.current.realOnline,
        presence: getPresenceDiagnostics(),
        onlineChangesAvailable: onlineChangesAvailableRef.current,
        onlineConflict: onlineConflictRef.current
          ? {
              projectId: onlineConflictRef.current.projectId,
              expectedRevision: onlineConflictRef.current.expectedRevision,
              currentRevision: onlineConflictRef.current.currentRevision,
              hasServerCopy: !!onlineConflictRef.current.serverProject,
              serverFetchError: onlineConflictRef.current.serverFetchError,
            }
          : null,
        roomsConfigured: roomsConfigured(),
        roomStatus: roomStatusRef.current,
        roomPending: roomQueueRef.current,
        roomUserId: roomIdentityRef.current?.userId ?? null,
        roomRole: roomIdentityRef.current?.role ?? null,
      }),
      simulateOnlineConflict: (params) => {
        const projectId = currentProjectIdRef.current;
        if (!projectId) return false;
        if (!params) {
          dispatchOnlineConflict({ type: 'CLEARED', projectId });
          return true;
        }
        const expectedRevision = params.expectedRevision ?? onlineRevisionRef.current;
        dispatchOnlineConflict({
          type: 'DETECTED',
          conflict: {
            projectId,
            expectedRevision,
            currentRevision: 'currentRevision' in params ? (params.currentRevision ?? null) : expectedRevision + 1,
            serverProject: 'serverProject' in params ? (params.serverProject ?? null) : { ...presentRef.current },
            serverFetchError: params.serverFetchError ?? null,
            detectedAt: Date.now(),
          },
        });
        setDriveSaveError(false);
        setDriveErrorMsg(null);
        setDriveRetryPending(false);
        return true;
      },
    });
    return uninstall;
  }, [bridgeDispatch, dispatchOnlineConflict]);

  // On mount: migrate legacy data or load project list (no auto-open)
  useEffect(() => {
    const legacyData = localStorage.getItem(LEGACY_KEY);
    if (legacyData) {
      try {
        const parsed = JSON.parse(legacyData);
        if (parsed.scenes && parsed.versions) {
          const id = generateUUID();
          for (const v of parsed.versions || []) {
            for (const r of v.rows || []) {
              if (r.type === 'DAYBREAK' && r.daybreakCallTime == null) {
                r.daybreakCallTime = '08:00';
              }
            }
          }
          const migrationResult = migrateLegacyProject(parsed);
          migrateLegacyCastMirror(migrationResult.project);
          migrateElementBoardIds(migrationResult.project);
          migrateProjectLinks(migrationResult.project);
          if (migrationResult.migrated) {
            setPendingLegacyMigrationNotice(migrationResult);
          }
          saveProjectToStorage(id, migrationResult.project);
          localStorage.removeItem(LEGACY_KEY);
          const meta: ProjectMeta = { id, title: migrationResult.project.title || 'Project', lastModified: Date.now(), createdAt: Date.now() };
          saveProjectListToStorage([meta]);
          setProjectList([meta]);
          loadBaseline(migrationResult.project);
          setCurrentProjectId(id);
          setInitialized(true);
          return;
        }
      } catch (e) {
        console.error("Failed to migrate legacy project", e);
      }
    }

    const list = loadProjectListFromStorage();
    if (list.length > 0) {
      setProjectList(list);
    }

    const validIds = new Set(list.map(p => p.id));
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('lemon_schedule_') && key !== INDEX_KEY) {
        const m = key.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
        if (m && !validIds.has(m[0])) localStorage.removeItem(key);
      }
    }

    setInitialized(true);
  }, []);

  const postSaveHandlerRef = useRef<((project: Project) => Promise<void>) | null>(null);
  const registerPostSaveHandler = useCallback((handler: ((project: Project) => Promise<void>) | null) => {
    postSaveHandlerRef.current = handler;
  }, []);

  /**
   * The ONE local-save owner (roadmap 382): debounced autosave, lifecycle
   * flushes (visibility/pagehide/beforeunload), explicit close, project
   * switches/open/create/duplicate/import and manual flushes all call this
   * and share its result. Only plain local projects are ever written; cloud
   * (Drive / online / room-owned) projects are `not-local` and skipped.
   * Writes are synchronous localStorage writes of the latest committed state
   * (never uncommitted in-flight text), and only when a committed revision is
   * still pending.
   */
  const showLocalSaveFailure = useCallback((failure: LocalSaveFailure) => {
    setStorageQuotaError(failure.kind === 'quota');
    setLocalSaveError(failure);
    if (failure.kind === 'quota') console.error('localStorage quota exceeded - project not saved');
    else console.error('localStorage save failed:', failure.message);
  }, []);

  const recordLocalSaveFailure = useCallback((err: unknown): LocalSaveFailure => {
    const failure = classifyLocalSaveFailure(err);
    showLocalSaveFailure(failure);
    return failure;
  }, [showLocalSaveFailure]);

  const clearLocalSaveFailure = useCallback(() => {
    setLocalSaveError(prev => (prev ? null : prev));
    setStorageQuotaError(prev => (prev ? false : prev));
  }, []);

  /** Write a standalone copy blob without touching the open project's
   *  save-error state (copy failures belong to the calling flow). */
  const writeLocalCopyBlob = useCallback((id: string, project: Project): LocalSaveResult => {
    try {
      saveProjectToStorage(id, project);
      return LOCAL_SAVE_OK;
    } catch (e) {
      return { ok: false, failure: classifyLocalSaveFailure(e) };
    }
  }, []);

  const writeLocalCopyIndex = useCallback((list: ProjectMeta[]): LocalSaveResult => {
    try {
      saveProjectListToStorage(list);
      return LOCAL_SAVE_OK;
    } catch (e) {
      return { ok: false, failure: classifyLocalSaveFailure(e) };
    }
  }, []);

  const flushLocalProject = useCallback((): LocalSaveResult => {
    const projectId = currentProjectIdRef.current;
    if (!projectId) return LOCAL_SAVE_OK;
    const meta = projectListRef.current.find(p => p.id === projectId);
    const decision = localFlushDecision(localRevisionRef.current, projectId, meta);
    if (decision === 'cloud') {
      // Cloud projects own their writes; clear any stale local-panel error.
      clearLocalSaveFailure();
      return LOCAL_SAVE_OK;
    }
    if (decision === 'missing-meta') {
      // Fail closed: the open project has no metadata, so we cannot confirm a
      // local save target — never report success over possible data loss.
      setStorageQuotaError(false);
      setLocalSaveError(LOCAL_MISSING_META_FAILURE);
      return { ok: false, failure: LOCAL_MISSING_META_FAILURE };
    }
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (decision === 'clean') {
      clearLocalSaveFailure();
      return LOCAL_SAVE_OK;
    }

    const project = presentRef.current;
    const revision = localRevisionRef.current.revision;
    try {
      saveProjectToStorage(projectId, project);
    } catch (e) {
      const failure = recordLocalSaveFailure(e);
      return { ok: false, failure };
    }

    // Keep the index in sync synchronously too: lifecycle flushes (pagehide)
    // cannot rely on a queued React update landing before the page unloads.
    // Only mark the revision persisted once BOTH blob and index are durable —
    // an index failure stays pending so retry re-attempts and close/switch
    // cannot silently report the project saved.
    if (projectListRef.current.some(p => p.id === projectId)) {
      const updated = projectListRef.current.map(p =>
        p.id === projectId ? { ...p, title: project.title, lastModified: Date.now() } : p
      );
      const indexWrite = writeLocalCopyIndex(updated);
      if (!indexWrite.ok) {
        const failure = indexWrite.failure || classifyLocalSaveFailure(new Error('Local project index write failed'));
        showLocalSaveFailure(failure);
        return { ok: false, failure };
      }
      projectListRef.current = updated;
      setProjectList(updated);
    }
    localRevisionRef.current = recordLocalPersisted(localRevisionRef.current, projectId, revision);
    clearLocalSaveFailure();
    postSaveHandlerRef.current?.(project).catch(() => {});
    return LOCAL_SAVE_OK;
  }, [clearLocalSaveFailure, recordLocalSaveFailure, showLocalSaveFailure, writeLocalCopyIndex]);

  const retryLocalSave = useCallback((): boolean => flushLocalProject().ok, [flushLocalProject]);

  const saveLocalCopyWithIndex = useCallback((id: string, project: Project, meta: ProjectMeta): LocalSaveResult => {
    const key = getProjectStorageKey(id);
    let previousRaw: string | null = null;
    try { previousRaw = localStorage.getItem(key); } catch { /* ignore */ }
    const blob = writeLocalCopyBlob(id, project);
    if (!blob.ok) return blob;
    const existing = projectListRef.current.some(p => p.id === id);
    const updated = existing
      ? projectListRef.current.map(p => (p.id === id ? { ...p, ...meta, id } : p))
      : [...projectListRef.current, meta];
    const indexWrite = writeLocalCopyIndex(updated);
    if (!indexWrite.ok) {
      // Roll back the new blob so a failed index write cannot leave a stray
      // local copy (and never proceed to delete the Drive original).
      try {
        if (previousRaw == null) localStorage.removeItem(key);
        else localStorage.setItem(key, previousRaw);
      } catch { /* best-effort rollback */ }
      return indexWrite;
    }
    projectListRef.current = updated;
    setProjectList(updated);
    if (id === currentProjectIdRef.current && 'driveFileId' in meta) {
      driveFileIdRef.current = meta.driveFileId;
    }
    return LOCAL_SAVE_OK;
  }, [writeLocalCopyBlob, writeLocalCopyIndex]);

  // Flush pending local work when the page loses visibility or unloads — the
  // same owner/result the autosave timer and explicit close/switch use.
  useEffect(() => {
    const flush = () => { flushLocalProject(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    const onPageHide = () => { flush(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const result = flushLocalProject();
      const unresolvedConflict = isConflictForProject(onlineConflictRef.current, currentProjectIdRef.current);
      if (!result.ok || unresolvedConflict) {
        // A failed local save (or an unresolved shared-save conflict holding
        // in-memory local edits) must not leave silently: trigger the
        // browser's leave confirmation. Clean local saves and healthy cloud
        // projects resolve ok (never prompt).
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushLocalProject]);

  // Consolidated save pipeline - localStorage for local projects, Drive for cloud projects
  const saveProjectRef = useRef(state.present);
  saveProjectRef.current = state.present;

  useEffect(() => {
    if (!currentProjectId) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const targetProjectId = currentProjectId;
    saveTimerRef.current = setTimeout(async () => {
      saveTimerRef.current = null;
      // Stale timer from a project we already switched away from: never let it
      // write anything for the old (or new) project.
      if (currentProjectIdRef.current !== targetProjectId) return;
      const project = saveProjectRef.current;
      const meta = projectListRef.current.find(p => p.id === targetProjectId);
      const isCloud = !!meta?.driveFileId;
      const isOnlineProject = !!meta?.onlineId;

      // Fresh retry budget per save attempt: retryCountRef must not carry over
      // between episodes, or one bad episode exhausts it permanently and every
      // later failure saves without retrying (sticky red cloud).
      retryCountRef.current = 0;

      if (isOnlineProject) {
        // Online projects save the whole blob to Supabase (S1) — the source
        // of truth is the online copy; the offline file is not written.
        // All online writes go through ONE serialized save queue (roadmap 383
        // follow-up): view-only / room-owned / unresolved-conflict / clean
        // gates and the save/outcome handling live in `runOnlineSaveStep`.
        // An edit during a slow in-flight save coalesces into one follow-up
        // pass that reads the fresh revision instead of racing it.
        void onlineSaveQueueRef.current?.request('auto').catch((err) => {
          console.error('Online save failed:', err);
          setDriveErrorMsg(driveErrorDetail(err));
          scheduleSaveRetry();
        });
      } else if (isCloud) {
        if (skipSaveRef.current) { skipSaveRef.current = false; return; }
        if (auth.isSignedIn && auth.accessToken && isOnline && meta?.driveFileId) {
          try {
            // Diagnostic: payload size drives upload fragility (Safari drops big
            // multipart bodies mid-flight more often than small ones).
            syncDiagRef.current.lastPayloadBytes = new Blob([JSON.stringify(project)]).size;
            const newFileId = await pushProjectAndUpdateIndex(
              auth.accessToken, project, meta.driveFileId,
            );
            driveFileIdRef.current = newFileId;
            lastSaveFailedRef.current = false;
            setRealOnline(true);
            setProjectList(prev => {
              const updated = prev.map(p =>
                p.id === currentProjectId
                  ? { ...p, title: project.title, driveFileId: newFileId, lastModified: Date.now() }
                  : p
              );
              saveProjectListToStorage(updated);
              return updated;
            });
            setDriveSaveError(false);
            setDriveErrorMsg(null);
            setDriveRetryPending(false);
            retryCountRef.current = 0;
          } catch (err: any) {
            console.error('Drive save failed:', err);
            setDriveErrorMsg(driveErrorDetail(err));
            if (err?.message?.includes('401')) {
              auth.refreshToken();
              setTimeout(async () => {
                try {
                  const token = sessionStorage.getItem('lemon_google_token');
                  if (token && meta?.driveFileId) {
                    await pushProjectAndUpdateIndex(token, project, meta.driveFileId);
                    setDriveSaveError(false);
                    setDriveErrorMsg(null);
                    lastSaveFailedRef.current = false;
                    setRealOnline(true);
                    retryCountRef.current = 0;
                  }
                } catch {
                  // Give up - user can manually retry
                }
              }, 2000);
              setDriveSaveError(true);
              setDriveRetryPending(false);
            } else {
              // A failed Drive write is NOT "offline" — the network can be fine
              // while Google hiccups or Safari drops the upload mid-flight
              // ("The network connection was lost"). Bounded auto-retries
              // self-heal transient drops on a fresh connection; the probe
              // independently detects real disconnects. Don't flip the header
              // red here — scheduleSaveRetry keeps the spinner going and only
              // surfaces `driveSaveError` once the retry budget is exhausted.
              lastSaveFailedRef.current = true;
              scheduleSaveRetry();
            }
          }
        } else {
          lastSaveFailedRef.current = true;
          setRealOnline(false);
          setDriveSaveError(true);
          setDriveRetryPending(false);
        }
      } else {
        flushLocalProject();
      }
    }, 500);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [state.present, currentProjectId, auth.isSignedIn, auth.accessToken, isOnline, sbAuth.account, flushLocalProject]);

  // Clear sync errors and force a fresh sync when the user re-authenticates
  // Also block editing when the user signs out while editing a cloud project
  const prevSignedInRef = useRef(auth.isSignedIn);
  useEffect(() => {
    const meta = projectListRef.current.find(p => p.id === currentProjectId);
    if (auth.isSignedIn && !prevSignedInRef.current) {
      if (meta?.driveFileId) {
        setDriveSaveError(false);
        setDriveErrorMsg(null);
      }
    } else if (!auth.isSignedIn && prevSignedInRef.current) {
      if (meta?.driveFileId) {
        setRealOnline(false);
        setDriveSaveError(true);
        setDriveRetryPending(false);
      }
    }
    prevSignedInRef.current = auth.isSignedIn;
  }, [auth.isSignedIn, currentProjectId]);

  // Online projects need the Supabase session: signing out locks editing and
  // surfaces the reason; signing back in clears it (the probe re-verifies).
  const prevSbAccountRef = useRef(sbAuth.account);
  useEffect(() => {
    const meta = projectListRef.current.find(p => p.id === currentProjectId);
    if (meta?.onlineId) {
      if (!sbAuth.account) {
        setRealOnline(false);
        setDriveSaveError(true);
        setDriveErrorMsg('Sign in to keep editing this shared project');
        setDriveRetryPending(false);
      } else if (!prevSbAccountRef.current) {
        setDriveSaveError(false);
        setDriveErrorMsg(null);
      }
    }
    prevSbAccountRef.current = sbAuth.account;
  }, [sbAuth.account, currentProjectId]);

  // When the token becomes invalid (silent refresh failed), block editing
  const prevNeedsReauthRef = useRef(auth.needsReauth);
  useEffect(() => {
    const meta = projectListRef.current.find(p => p.id === currentProjectId);
    if (!meta?.driveFileId) return;
    if (auth.needsReauth && !prevNeedsReauthRef.current) {
      setRealOnline(false);
      setDriveSaveError(true);
      setDriveRetryPending(false);
    } else if (!auth.needsReauth && prevNeedsReauthRef.current) {
      setDriveSaveError(false);
      setDriveErrorMsg(null);
    }
    prevNeedsReauthRef.current = auth.needsReauth;
  }, [auth.needsReauth, currentProjectId]);

  // Catch-up sync when reconnecting; immediately lock cloud projects when going offline
  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    if (isOnline && !prevOnlineRef.current) {
      const meta = projectListRef.current.find(p => p.id === currentProjectId);
      if (meta?.driveFileId && driveSaveError) {
        const token = sessionStorage.getItem('lemon_google_token');
        if (token) {
          pushProjectAndUpdateIndex(token, { ...presentRef.current }, meta.driveFileId)
            .then(() => { setDriveSaveError(false); setDriveErrorMsg(null); lastSaveFailedRef.current = false; setRealOnline(true); })
            .catch(() => {});
        }
      }
    } else if (!isOnline && prevOnlineRef.current) {
      const meta = projectListRef.current.find(p => p.id === currentProjectId);
      if (meta?.driveFileId) {
        setRealOnline(false);
        setDriveSaveError(true);
        setDriveRetryPending(false);
        lastSaveFailedRef.current = true;
      }
    }
    prevOnlineRef.current = isOnline;
  }, [isOnline, currentProjectId, driveSaveError]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!currentProjectId) return;
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;
      // Shift makes e.key uppercase ('Z'), so normalize BEFORE comparing — the
      // old `e.key === 'z' && e.shiftKey` branch was unreachable on real
      // keyboards (roadmap 238).
      const key = e.key.toLowerCase();
      // The room owns undo for a connected shared project: per-user undo is a
      // ROOM operation (rebase) — a local transcript UNDO would diverge from
      // the room's log. Local behaviour is unchanged when no room is active.
      // The element manager's unsaved edits stay local-first.
      if (cmdOrCtrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if (cmdOrCtrl && key === 'z' && e.shiftKey) {
        e.preventDefault();
        redo();
      }
      if (cmdOrCtrl && key === 's') {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentProjectId, undo, redo]);

  // Shared local flush result for every explicit switch/close/open/import and
  // manual flush (local projects only — cloud/shared are skipped by the owner).
  const flushCurrentProject = useCallback((): LocalSaveResult => flushLocalProject(), [flushLocalProject]);

  // Guard to skip the save-pipeline push right after creating a cloud project
  const skipSaveRef = useRef(false);

  const createProject = useCallback(async (title?: string, cloud?: boolean): Promise<string | null | 'cancelled'> => {
    if (!(await requestConflictDiscard('create-project'))) return 'cancelled';
    if (!flushCurrentProject().ok) return null;
    const newProject = makeBlankProject(title);
    const id = newProject.id;

    if (cloud && auth.isSignedIn && auth.accessToken) {
      const requestId = ++openRequestSeqRef.current;
      const token = auth.accessToken;
      try {
        const newFileId = await pushProjectAndUpdateIndex(token, newProject);
        // Best-effort cleanup of a just-uploaded Drive file if this create
        // aborted after the upload (stale request or failed re-flush).
        const abortUploadedCloudCreate = async (): Promise<null> => {
          try { await removeFromDrive(token, newFileId); } catch (e) { console.error('Failed to remove orphan Drive file:', e); }
          try { await removeFromDriveIndex(token, id); } catch (e) { console.error('Failed to remove orphan Drive index entry:', e); }
          return null;
        };
        if (openRequestSeqRef.current !== requestId) return await abortUploadedCloudCreate();
        // Edits committed while the upload was in flight must still flush
        // before the switch away from the current project.
        if (!flushCurrentProject().ok) return await abortUploadedCloudCreate();
        const meta: ProjectMeta = {
          id, title: newProject.title, lastModified: Date.now(), createdAt: Date.now(),
          driveFileId: newFileId,
        };
        setProjectList(prev => { const u = [...prev, meta]; return u; });
        loadBaseline(newProject);
        setCurrentProjectId(id);
        driveFileIdRef.current = newFileId;
        skipSaveRef.current = true;
        return id;
      } catch (e) {
        console.error('Failed to upload new project to Drive:', e);
      }
    }

    if (!flushCurrentProject().ok) return null;
    const meta: ProjectMeta = { id, title: newProject.title, lastModified: Date.now(), createdAt: Date.now() };
    const write = saveLocalCopyWithIndex(id, newProject, meta);
    if (!write.ok) return null;
    openRequestSeqRef.current++;
    loadBaseline(newProject);
    setCurrentProjectId(id);
    return id;
  }, [flushCurrentProject, saveLocalCopyWithIndex, auth.isSignedIn, auth.accessToken, requestConflictDiscard]);

  const openProject = useCallback(async (id: string, cloudDriveFileId?: string, onlineId?: string): Promise<boolean> => {
    // Roadmap 383: switching/reloading a project while a shared-save conflict
    // holds local-only edits asks first — Cancel retains project + conflict.
    if (!(await requestConflictDiscard('open-project'))) return false;
    if (!flushCurrentProject().ok) return false;
    const meta = projectList.find(p => p.id === id) ?? onlineProjects.find(p => p.id === id);
    const driveFileId = meta?.driveFileId || cloudDriveFileId;
    const resolvedOnlineId = meta?.onlineId || onlineId;

    if (resolvedOnlineId) {
      // Online project: read the blob from Supabase (RLS 404s for non-members)
      // and the caller's membership role (S2) — editing gates off for viewers
      // from the project's first render.
      const requestId = ++openRequestSeqRef.current;
      try {
        const [{ project, revision }, myRole] = await Promise.all([
          readOnlineProject(resolvedOnlineId),
          getMyRole(resolvedOnlineId).catch(() => null),
        ]);
        if (openRequestSeqRef.current !== requestId) return false;
        // Edits committed during the await must be saved before switching;
        // a failed local flush aborts the switch and keeps the project open.
        if (!flushCurrentProject().ok) return false;
        onlineRevisionRef.current = revision;
        setOnlineRole(myRole ? { projectId: project.id, role: myRole } : null);
        setProjectList(prev => {
          if (prev.find(p => p.id === project.id)) {
            return prev.map(p => p.id === project.id ? { ...p, onlineId: resolvedOnlineId } : p);
          }
          return [...prev, {
            id: project.id,
            title: project.title,
            lastModified: Date.now(),
            createdAt: Date.now(),
            onlineId: resolvedOnlineId,
          }];
        });
        // Explicit open/reload of the server copy resolves any conflict for
        // this project (including reopening the SAME project id).
        dispatchOnlineConflict({ type: 'CLEARED', projectId: project.id });
        loadBaseline(project);
        setCurrentProjectId(project.id);
        return true;
      } catch (e) {
        if (openRequestSeqRef.current !== requestId) return false;
        console.error('Failed to open online project:', e);
        throw e;
      }
    }

    if (driveFileId && auth.accessToken) {
      const requestId = ++openRequestSeqRef.current;
      try {
        const project = await readDriveProject(auth.accessToken, driveFileId);
        if (openRequestSeqRef.current !== requestId) return false;
        // Same race guard as the online path: flush edits committed while the
        // Drive read was in flight, and abort on failure.
        if (!flushCurrentProject().ok) return false;
        if (meta && meta.title !== project.title) {
          project.title = meta.title;
        }
        setProjectList(prev => {
          if (prev.find(p => p.id === project.id)) return prev;
          return [...prev, {
            id: project.id,
            title: project.title,
            lastModified: Date.now(),
            createdAt: Date.now(),
            driveFileId,
          }];
        });
        loadBaseline(project);
        setCurrentProjectId(project.id);
        driveFileIdRef.current = driveFileId;
        return true;
      } catch (e) {
        if (openRequestSeqRef.current !== requestId) return false;
        console.error('Failed to open cloud project:', e);
        throw e;
      }
    } else {
      const project = loadProjectFromStorage(id);
      if (!project) return false;
      openRequestSeqRef.current++;
      // LOAD normalization (stale activeRibbonId / row repair / codec defaults)
      // must persist for local projects, as the pre-382 debounced save did —
      // but only when it actually changed the stored content.
      const beforeJson = JSON.stringify(project);
      const loaded = reducer(
        { past: [], present: project, future: [], _batchDepth: 0 },
        { type: 'LOAD', payload: sanitizeProjectReportHtml(project) },
      ).present;
      const normalizedChanged = loadedProjectNeedsPersist(beforeJson, loaded);
      if (normalizedChanged) {
        // Persist LOAD normalization immediately (pre-382 behaviour without
        // leaving a delayed clean-baseline write hanging after open). If the
        // write fails, queue the revision so the shared owner retries/surfaces.
        try {
          saveProjectToStorage(id, loaded);
        } catch (e) {
          localRevisionRef.current = noteLocalCommit(localRevisionRef.current, id);
          const failure = classifyLocalSaveFailure(e);
          setStorageQuotaError(failure.kind === 'quota');
          setLocalSaveError(failure);
        }
      }
      loadBaseline(loaded);
      setCurrentProjectId(id);
      return true;
    }
  }, [flushCurrentProject, auth.accessToken, projectList, onlineProjects, requestConflictDiscard]);

  // Remember the last successfully-opened project (roadmap 178) so a refresh
  // can auto-open it within the TTL — local and cloud alike.
  useEffect(() => {
    if (!currentProjectId) return;
    const meta = projectList.find(p => p.id === currentProjectId);
    // An online identity wins: never record a stale Drive id alongside it
    // (the offline/Drive copies are detached from this project's identity).
    const driveId = meta?.onlineId ? undefined : (meta?.driveFileId ?? driveFileIdRef.current);
    rememberLastProject(currentProjectId, driveId, meta?.onlineId);
  }, [currentProjectId, projectList]);

  // Boot auto-open (once per app load): the last project when it was loaded in
  // the past hour. Cloud projects wait for the silent GIS session restore.
  const autoOpenTriedRef = useRef(false);
  useEffect(() => {
    if (!initialized || currentProjectId || autoOpenTriedRef.current) return;
    const rec = readLastProject();
    if (!rec) return;
    if (rec.onlineId) {
      if (!sbAuth.account) return; // wait for the restored Supabase session
      autoOpenTriedRef.current = true;
      void openProject(rec.id, undefined, rec.onlineId).catch(() => {});
      return;
    }
    if (rec.driveFileId) {
      if (!auth.isSignedIn || !auth.accessToken) return; // wait for the silent restore
      autoOpenTriedRef.current = true;
      void openProject(rec.id, rec.driveFileId).catch(() => {});
      return;
    }
    autoOpenTriedRef.current = true;
    void openProject(rec.id).catch(() => {});
  }, [initialized, currentProjectId, auth.isSignedIn, auth.accessToken, openProject, sbAuth.account]);

  const deleteProject = useCallback(async (id: string, cloudDriveFileId?: string) => {
    // Deleting the open project discards its unresolved conflict local copy —
    // ask first (deleting another project leaves the open conflict untouched).
    if (id === currentProjectIdRef.current && !(await requestConflictDiscard('delete-project'))) return;
    const meta = projectList.find(p => p.id === id) ?? onlineProjects.find(p => p.id === id);
    const driveFileId = meta?.driveFileId || cloudDriveFileId;

    if (meta?.onlineId) {
      // Owner-only at the server; failures throw so the caller can surface
      // them (the project stays listed until the server confirms the delete).
      await deleteOnlineProject(meta.onlineId);
      setOnlineProjects(prev => prev.filter(p => p.id !== id));
    }

    if (driveFileId && auth.isSignedIn && auth.accessToken) {
      try {
        await removeFromDrive(auth.accessToken, driveFileId);
        await removeFromDriveIndex(auth.accessToken, id);
      } catch (e) {
        console.error('Failed to delete project from Drive:', e);
      }
    }

    if (!driveFileId) {
      localStorage.removeItem(getProjectStorageKey(id));
    }

    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.includes(id)) localStorage.removeItem(key);
    }

    const currentIndex = loadProjectListFromStorage();
    const remaining = currentIndex.filter(p => p.id !== id);
    saveProjectListToStorage(remaining);
    setProjectList(prev => prev.filter(p => p.id !== id));

    if (currentProjectId === id) {
      openRequestSeqRef.current++;
      onlineEpochRef.current += 1;
      clearLastProject();
      setCurrentProjectId(null);
    }
  }, [currentProjectId, openProject, projectList, onlineProjects, auth.isSignedIn, auth.accessToken, requestConflictDiscard]);

  const renameProject = useCallback((id: string, title: string, driveFileId?: string) => {
    if (currentProjectId === id) {
      // `guardedDispatch`, NOT the raw reducer dispatch: the title is project
      // data and must ride the SAME write path as every other edit — for a
      // shared project that means the room transport (a raw dispatch applied
      // the rename in THIS window only and never reached peers — the
      // "rename doesn't sync between users" report, roadmap 253).
      guardedDispatch({ type: 'UPDATE_PROJECT', payload: { title } });
    }
    let existingMeta: ProjectMeta | undefined;
    setProjectList(prev => {
      const idx = prev.findIndex(p => p.id === id);
      if (idx >= 0) {
        existingMeta = prev[idx];
        const updated = [...prev];
        updated[idx] = { ...updated[idx], title };
        saveProjectListToStorage(updated);
        return updated;
      }
      if (!driveFileId) return prev;
      const updated = [...prev, { id, title, lastModified: Date.now(), createdAt: Date.now(), driveFileId }];
      saveProjectListToStorage(updated);
      return updated;
    });
    const meta = projectList.find(p => p.id === id) ?? onlineProjects.find(p => p.id === id);
    if (meta?.onlineId && sbAuth.account) {
      // Push the title straight to the ROW — for the OPEN project too: its next
      // whole-blob save is NOT guaranteed (the room transport owns the writes
      // while mounted, so there are no blob saves at all; without a room the
      // save debounce can still lose to a reload/close), and online entries are
      // dropped from the persisted project list — the row title is what the
      // Project Manager's Shared list shows after any reload. Refresh the list
      // so the manager reflects the rename immediately.
      renameOnlineProject(meta.onlineId, title)
        .then(() => refetchOnlineProjects())
        .catch(e => console.error('Failed to push rename online:', e));
    }
    if (driveFileId && auth.accessToken) {
      if (currentProjectId === id) {
        pushProjectAndUpdateIndex(auth.accessToken, { ...presentRef.current, title }, driveFileId)
          .catch(e => console.error('Failed to push rename to Drive:', e));
      } else {
        readDriveProject(auth.accessToken, driveFileId)
          .then(project => {
            project.title = title;
            pushProjectAndUpdateIndex(auth.accessToken, project, driveFileId)
              .catch(e => console.error('Failed to push rename to Drive:', e));
          })
          .catch(e => console.error('Failed to read project for rename:', e));
      }
    }
  }, [currentProjectId, auth.accessToken, projectList, onlineProjects, sbAuth.account, refetchOnlineProjects, guardedDispatch]);

  const duplicateProject = useCallback(async (id: string, cloudDriveFileId?: string): Promise<boolean> => {
    const meta = projectList.find(p => p.id === id) ?? onlineProjects.find(p => p.id === id);
    const driveFileId = meta?.driveFileId || cloudDriveFileId;
    if (!meta && !driveFileId) return false;

    // The original comes from wherever the project actually lives — the copy
    // comes back to the same place.
    let original: Project | null = null;
    let sourceOnline = false;
    if (meta?.onlineId) {
      try {
        original = (await readOnlineProject(meta.onlineId)).project;
        sourceOnline = true;
      } catch (e) {
        console.error('[duplicate] failed to read online project:', e);
        return false;
      }
    } else if (driveFileId && auth.accessToken) {
      try {
        original = await readDriveProject(auth.accessToken, driveFileId);
      } catch (e) {
        console.error('[duplicate] failed to read cloud project:', e);
        return false;
      }
    } else if (!driveFileId) {
      original = id === currentProjectId ? state.present : loadProjectFromStorage(id);
    }
    if (!original) return false;

    if (!flushCurrentProject().ok) return false;
    const newId = generateUUID();
    const versionIds = new Map<string, string>();
    const rowIds = new Map<string, string>();
    const copiedVersions = original.versions.map(v => {
      const nextVersionId = generateUUID();
      versionIds.set(v.id, nextVersionId);
      return {
        ...v,
        id: nextVersionId,
        rows: v.rows.map(r => {
          const nextRowId = generateUUID();
          rowIds.set(r.id, nextRowId);
          return { ...r, id: nextRowId };
        }),
      };
    });
    const withReports = remapCopiedReportSources(original, versionIds, rowIds);
    const newProject: Project = {
      ...withReports,
      id: newId,
      title: `${original.title} Copy`,
      versions: copiedVersions,
      ribbonDesigns: original.ribbonDesigns || [],
      activeRibbonId: original.activeRibbonId || '',
    };

    if (sourceOnline) {
      try {
        await uploadProjectOnline(newProject);
        refetchOnlineProjects();
        return true;
      } catch (e) {
        console.error('[duplicate] failed to upload online copy:', e);
        return false;
      }
    } else if (driveFileId && auth.accessToken) {
      try {
        const newFileId = await pushProjectAndUpdateIndex(auth.accessToken, newProject);
        const newMeta: ProjectMeta = { id: newId, title: newProject.title, lastModified: Date.now(), createdAt: Date.now(), driveFileId: newFileId };
        setProjectList(prev => [...prev, newMeta]);
        return true;
      } catch (e) {
        console.error('[duplicate] failed to upload Drive copy:', e);
        return false;
      }
    } else {
      const newMeta: ProjectMeta = { id: newId, title: newProject.title, lastModified: Date.now(), createdAt: Date.now() };
      const write = saveLocalCopyWithIndex(newId, newProject, newMeta);
      if (!write.ok) return false;
      return true;
    }
  }, [flushCurrentProject, saveLocalCopyWithIndex, currentProjectId, state.present, projectList, onlineProjects, auth.accessToken, refetchOnlineProjects]);

  const importProjectFromData = useCallback(async (data: Project): Promise<string | null | 'cancelled'> => {
    if (!(await requestConflictDiscard('import-project'))) return 'cancelled';
    if (!flushCurrentProject().ok) return null;
    const id = generateUUID();
    const migrationResult = migrateLegacyProject(data);
    migrateLegacyCastMirror(migrationResult.project);
    migrateElementBoardIds(migrationResult.project);
    migrateProjectLinks(migrationResult.project);
    const meta: ProjectMeta = { id, title: migrationResult.project.title || 'Imported Project', lastModified: Date.now(), createdAt: Date.now() };
    const write = saveLocalCopyWithIndex(id, migrationResult.project, meta);
    if (!write.ok) return null;
    if (migrationResult.migrated) {
      setPendingLegacyMigrationNotice(migrationResult);
    }
    openRequestSeqRef.current++;
    loadBaseline(migrationResult.project);
    setCurrentProjectId(id);
    return id;
  }, [flushCurrentProject, saveLocalCopyWithIndex, requestConflictDiscard]);

  const updateProjectMeta = useCallback((id: string, updates: Partial<ProjectMeta>) => {
    setProjectList(prev => {
      const idx = prev.findIndex(p => p.id === id);
      let updated: ProjectMeta[];
      if (idx >= 0) {
        updated = prev.map(p => p.id === id ? { ...p, ...updates } : p);
      } else {
        // Upsert: a Drive-only project (not in the localStorage index, e.g. after
        // a reload) must be added when it comes back local (move-to-local), or it
        // would vanish from the index entirely.
        const base: ProjectMeta = {
          id,
          title: updates.title || 'Project',
          lastModified: updates.lastModified ?? Date.now(),
          createdAt: updates.createdAt ?? Date.now(),
        };
        updated = [...prev, { ...base, ...updates }];
      }
      try {
        saveProjectListToStorage(updated);
      } catch (e) {
        // Index persistence for metadata-only updates must never throw from a
        // state updater; data-changing flows use saveLocalCopyWithIndex/rollback.
        console.error('Failed to update local project index:', e);
      }
      return updated;
    });
    if (id === currentProjectId && 'driveFileId' in updates) {
      driveFileIdRef.current = updates.driveFileId;
    }
  }, [currentProjectId]);

  const closeProject = useCallback(async (reason: OnlineConflictDiscardReason = 'close-project'): Promise<boolean> => {
    // Roadmap 383: an unresolved shared-save conflict holds local-only edits —
    // closing only after an explicit confirmation (Cancel retains everything).
    if (!(await requestConflictDiscard(reason))) return false;
    // Shared local-save owner (roadmap 382): if the pending local revision
    // cannot be persisted (quota or any other write failure), RETAIN the open
    // project — keep currentProjectId and last-project intact, keep the
    // persistent failure/export surface visible — never close over the loss.
    if (!flushCurrentProject().ok) return false;
    openRequestSeqRef.current++;
    onlineEpochRef.current += 1;
    clearLastProject();
    localRevisionRef.current = reanchorLocalRevision(localRevisionRef.current, null);
    setLocalSaveError(null);
    setStorageQuotaError(false);
    setCurrentProjectId(null);
    return true;
  }, [flushCurrentProject, requestConflictDiscard]);

  const retryConnectivity = useCallback(async (): Promise<boolean> => {
    return probeRef.current();
  }, []);

  const retryDriveSync = useCallback(async () => {
    if (!currentProjectId) return;
    const meta = projectList.find(p => p.id === currentProjectId);
    if (meta?.onlineId) {
      if (!sbAuth.account) return;
      if (!canEditRef.current) return;
      // Roadmap 383: a manual retry while a conflict is unresolved must NEVER
      // push the stale payload — re-read the latest server copy to refresh the
      // conflict for review and keep saving paused.
      if (isConflictForProject(onlineConflictRef.current, meta.id)) {
        await refreshOnlineConflictSnapshot(meta.id, meta.onlineId);
        setDriveRetryPending(false);
        return;
      }
      // Manual retry shares the serialized save queue with autosave/retry
      // timers — never launches a concurrent whole-blob write.
      let outcome: OnlineSaveOutcome | undefined;
      try {
        outcome = await onlineSaveQueueRef.current?.request('manual');
      } catch (err) {
        console.error('Online save retry failed:', err);
        setDriveErrorMsg(driveErrorDetail(err));
        setDriveSaveError(true);
        setDriveRetryPending(false);
        return;
      }
      if (outcome === 'skipped' || outcome === 'stale') setDriveRetryPending(false);
      return;
    }
    if (!meta?.driveFileId) return;
    const token = sessionStorage.getItem('lemon_google_token') ?? auth.accessToken;
    if (!token) return;
    try {
      await pushProjectAndUpdateIndex(token, { ...presentRef.current }, meta.driveFileId);
      setDriveSaveError(false);
      setDriveErrorMsg(null);
      lastSaveFailedRef.current = false;
      setRealOnline(true);
      setDriveRetryPending(false);
      retryCountRef.current = 0;
      syncDiagRef.current.saveRetryCount = 0;
    } catch (err: any) {
      setDriveErrorMsg(driveErrorDetail(err));
      if (err?.message?.includes('401')) {
        auth.refreshToken();
        setTimeout(async () => {
          try {
            const token = sessionStorage.getItem('lemon_google_token');
            if (token && meta?.driveFileId) {
              await pushProjectAndUpdateIndex(token, { ...presentRef.current }, meta.driveFileId);
              setDriveSaveError(false);
              setDriveErrorMsg(null);
              lastSaveFailedRef.current = false;
              setRealOnline(true);
              setDriveRetryPending(false);
              retryCountRef.current = 0;
              syncDiagRef.current.saveRetryCount = 0;
            }
          } catch (err2: any) {
            setDriveErrorMsg(driveErrorDetail(err2));
            setDriveSaveError(true);
          }
        }, 2000);
      } else {
        // Same as the save pipeline: a failed retry is not proof of being
        // offline — keep editing and let the probe classify connectivity.
        lastSaveFailedRef.current = true;
      }
      setDriveSaveError(true);
      setDriveRetryPending(false);
    }
  }, [currentProjectId, auth.accessToken, projectList, sbAuth.account, refreshOnlineConflictSnapshot]);

  /** The Collaborate action (docs/COLLABORATION.md §1): copy a project to the
   *  online workspace and make the online copy its synced identity. The
   *  offline file (and any Drive file) stays untouched on its own. */
  const collaborateProject = useCallback(async (id: string): Promise<void> => {
    if (!sbAuth.account) throw new Error('Sign in to collaborate.');
    const project = id === currentProjectIdRef.current
      ? { ...presentRef.current }
      : loadProjectFromStorage(id);
    if (!project) throw new Error('Could not load the project.');
    await uploadProjectOnline(project);
    onlineRevisionRef.current = 0;
    // The uploaded copy is the persisted baseline for the clean/dirty gate.
    persistedAtCounterRef.current = changeCounterRef.current;
    if (id === currentProjectIdRef.current) {
      // The project is now cloud-owned; no pending local write may follow it.
      localRevisionRef.current = reanchorLocalRevision(localRevisionRef.current, id);
      setLocalSaveError(null);
      setStorageQuotaError(false);
    }
    // The caller owns the copy it just uploaded.
    setOnlineRole({ projectId: id, role: 'owner' });
    setProjectList(prev => {
      const exists = prev.find(p => p.id === id);
      const updated = exists
        ? prev.map(p => p.id === id ? { ...p, onlineId: id, driveFileId: undefined } : p)
        : [...prev, { id, title: project.title, lastModified: Date.now(), createdAt: Date.now(), onlineId: id }];
      saveProjectListToStorage(updated);
      return updated;
    });
    refetchOnlineProjects();
  }, [sbAuth.account, refetchOnlineProjects]);

  const consumeLegacyMigrationNotice = useCallback((): LegacyMigrationResult | null => {
    return consumePendingLegacyMigrationNotice();
  }, []);

  const contextValue = useMemo(() => ({
    state,
    dispatch: guardedDispatch,
    undo,
    redo,
    canRoomUndo,
    canRoomRedo,
    canLocalUndo,
    canLocalRedo,
    roomStatus,
    roomPending: roomQueue,
    roomNote,
    activeCalendarVersion: state.present.calendarVersions.find(v => v.id === state.present.activeCalendarVersionId),
    projectList,
    currentProjectId,
    initialized,
    readOnly: !realOnline,
    canEdit,
    locked: !realOnline || !canEdit,
    createProject,
    openProject,
    deleteProject,
    renameProject,
    duplicateProject,
    importProjectFromData,
    retryLocalSave,
    saveLocalCopyWithIndex,
    updateProjectMeta,
    registerPostSaveHandler,
    driveSaveError,
    driveErrorMsg,
    driveRetryPending,
    storageQuotaError,
    localSaveError,
    onlineProjects,
    onlineLoading,
    onlineError,
    refetchOnlineProjects,
    collaborateProject,
    onlineChangesAvailable,
    applyPeerSave,
    reloadOnlineProject,
    onlineConflict,
    loadLatestOnlineVersion,
    refreshOnlineConflict,
    conflictDiscardRequest,
    resolveOnlineConflictDiscard,
    applyAccessPush,
    retryDriveSync,
    retryConnectivity,
    closeProject,
    consumeLegacyMigrationNotice,
  }), [state, guardedDispatch, undo, redo, canRoomUndo, canRoomRedo, canLocalUndo, canLocalRedo, roomStatus, roomQueue, roomNote, projectList, currentProjectId, initialized, realOnline, canEdit, createProject, openProject, deleteProject, renameProject, duplicateProject, importProjectFromData, retryLocalSave, saveLocalCopyWithIndex, updateProjectMeta, registerPostSaveHandler, driveSaveError, driveErrorMsg, driveRetryPending, storageQuotaError, localSaveError, onlineProjects, onlineLoading, onlineError, refetchOnlineProjects, collaborateProject, onlineChangesAvailable, applyPeerSave, reloadOnlineProject, onlineConflict, loadLatestOnlineVersion, refreshOnlineConflict, conflictDiscardRequest, resolveOnlineConflictDiscard, applyAccessPush, retryDriveSync, retryConnectivity, closeProject, consumeLegacyMigrationNotice]);

  return (
    <ProjectContext.Provider value={contextValue}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const context = useContext(ProjectContext);
  if (!context) throw new Error("useProject must be used within ProjectProvider");
  return context;
}

/** Is the open project SHARED (S1 onlineId)? The semantic predicate (chrome
 *  colors come from `useProjectTheme()`). */
export function useIsOnlineProject(): boolean {
  const { projectList, currentProjectId } = useProject();
  return projectThemeOf(projectList.find(p => p.id === currentProjectId)) === 'shared';
}

/** The open project's chrome theme (roadmap 248): local zinc / Drive blue /
 *  shared emerald. ONE source for every colored-chrome surface — derive
 *  colors through `lib/projectTheme` (tokens + kit accent values), never from
 *  ad-hoc `isCloud` checks. */
export function useProjectTheme(): ProjectTheme {
  const { projectList, currentProjectId } = useProject();
  return projectThemeOf(projectList.find(p => p.id === currentProjectId));
}
