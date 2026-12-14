import { describe, expect, it } from 'vitest';
import { OnlineSaveConflictError, OnlineSavePermissionError } from '../../lib/supabase/onlineProjects';
import { makeBlankProject } from '../reducer';
import {
  classifyOnlineSaveFailure,
  conflictFromError,
  isConflictForProject,
  isStaleOnlineConflictError,
  isStaleOnlineSaveContext,
  needsOnlineConflictDiscardGuard,
  onlineBlobSaveGate,
  onlineConflictDiscardCopy,
  onlineConflictReducer,
  type OnlineConflict,
  type OnlineConflictDiscardReason,
} from '../onlineConflict';

const project = makeBlankProject('Server copy');

function conflict(overrides: Partial<OnlineConflict> = {}): OnlineConflict {
  return {
    projectId: 'p1',
    expectedRevision: 2,
    currentRevision: 3,
    serverProject: project,
    serverFetchError: null,
    detectedAt: 1000,
    ...overrides,
  };
}

describe('onlineConflictReducer (roadmap 383)', () => {
  it('records a conflict, refreshes its server snapshot, and clears only on explicit resolution/project change', () => {
    let state = onlineConflictReducer(null, { type: 'DETECTED', conflict: conflict() });
    expect(state?.projectId).toBe('p1');
    expect(state?.expectedRevision).toBe(2);
    expect(state?.currentRevision).toBe(3);

    // A peer's later save refreshes the server snapshot without touching the
    // conflict's expected revision or detectedAt.
    state = onlineConflictReducer(state, {
      type: 'SNAPSHOT_REFRESHED',
      projectId: 'p1',
      currentRevision: 5,
      serverProject: project,
    });
    expect(state).toMatchObject({ expectedRevision: 2, currentRevision: 5, serverFetchError: null, detectedAt: 1000 });

    // A snapshot failure keeps the previous server copy and records the detail.
    state = onlineConflictReducer(state, { type: 'SNAPSHOT_FAILED', projectId: 'p1', message: 'offline' });
    expect(state?.currentRevision).toBe(5);
    expect(state?.serverProject).toBe(project);
    expect(state?.serverFetchError).toBe('offline');

    // Actions for another project are ignored.
    expect(onlineConflictReducer(state, { type: 'SNAPSHOT_FAILED', projectId: 'other', message: 'x' })).toBe(state);
    expect(onlineConflictReducer(state, { type: 'CLEARED', projectId: 'other' })).toBe(state);

    // Explicit "Load latest" clears the current project's conflict.
    expect(onlineConflictReducer(state, { type: 'CLEARED', projectId: 'p1' })).toBeNull();

    // Switching projects clears it too (switching away and back is already null).
    expect(onlineConflictReducer(state, { type: 'PROJECT_CHANGED', projectId: 'p2' })).toBeNull();
    expect(onlineConflictReducer(state, { type: 'PROJECT_CHANGED', projectId: null })).toBeNull();
    // Same project id is not a switch.
    expect(onlineConflictReducer(state, { type: 'PROJECT_CHANGED', projectId: 'p1' })).toBe(state);
  });

  it('converts a typed save conflict error into persistent state and ignores other errors', () => {
    const err = new OnlineSaveConflictError({
      expectedRevision: 1,
      currentRevision: 2,
      serverProject: project,
      serverFetchError: null,
    });
    const state = conflictFromError('p1', err, 42);
    expect(state).toEqual({
      projectId: 'p1',
      expectedRevision: 1,
      currentRevision: 2,
      serverProject: project,
      serverFetchError: null,
      detectedAt: 42,
    });
    expect(conflictFromError('p1', new Error('permission denied'))).toBeNull();
    expect(isConflictForProject(state, 'p1')).toBe(true);
    expect(isConflictForProject(state, 'p2')).toBe(false);
    expect(isConflictForProject(null, 'p1')).toBe(false);
  });
});

describe('onlineBlobSaveGate (roadmap 383)', () => {
  const base = {
    canEdit: true,
    roomOwnsProject: false,
    conflictProjectId: null as string | null,
    projectId: 'p1',
    clean: false,
    signedIn: true,
    online: true,
  };

  it('pauses all whole-blob saves while the project has an unresolved conflict (even with fresh edits)', () => {
    expect(onlineBlobSaveGate({ ...base, conflictProjectId: 'p1' })).toBe('conflict');
    expect(onlineBlobSaveGate({ ...base, conflictProjectId: 'p1', clean: true })).toBe('conflict');
    // A conflict on another project does not block this one.
    expect(onlineBlobSaveGate({ ...base, conflictProjectId: 'p2' })).toBe('write');
  });

  it('keeps the room-owned and viewer skips unchanged', () => {
    expect(onlineBlobSaveGate({ ...base, roomOwnsProject: true })).toBe('room');
    expect(onlineBlobSaveGate({ ...base, roomOwnsProject: true, conflictProjectId: 'p1' })).toBe('room');
    expect(onlineBlobSaveGate({ ...base, canEdit: false })).toBe('viewer');
    expect(onlineBlobSaveGate({ ...base, canEdit: false, conflictProjectId: 'p1' })).toBe('viewer');
  });

  it('keeps clean, offline and signed-out behavior', () => {
    expect(onlineBlobSaveGate({ ...base, clean: true })).toBe('clean');
    expect(onlineBlobSaveGate({ ...base, clean: true, online: false })).toBe('clean');
    expect(onlineBlobSaveGate({ ...base, online: false })).toBe('offline');
    expect(onlineBlobSaveGate({ ...base, signedIn: false })).toBe('offline');
    expect(onlineBlobSaveGate(base)).toBe('write');
  });
});

describe('classifyOnlineSaveFailure (roadmap 383)', () => {
  it('separates conflicts from permission and transient failures', () => {
    const conflictErr = new OnlineSaveConflictError({
      expectedRevision: 0,
      currentRevision: 1,
      serverProject: project,
      serverFetchError: null,
    });
    expect(classifyOnlineSaveFailure(conflictErr)).toBe('conflict');
    expect(classifyOnlineSaveFailure(new OnlineSavePermissionError())).toBe('permission');
    expect(classifyOnlineSaveFailure(new Error('You do not have permission to save this shared project.'))).toBe('permission');
    expect(classifyOnlineSaveFailure(new Error('new row violates row-level security policy'))).toBe('permission');
    expect(classifyOnlineSaveFailure(new Error('You no longer have access to this shared project.'))).toBe('permission');
    expect(classifyOnlineSaveFailure(new Error('Failed to fetch'))).toBe('transient');
  });
});

describe('stale conflict and discard-guard helpers (roadmap 383 follow-up)', () => {
  it('flags an outcome stale on epoch mismatch or project switch, but not for the same context', () => {
    expect(isStaleOnlineSaveContext({ requestEpoch: 1, currentEpoch: 1, requestProjectId: 'p1', currentProjectId: 'p1' })).toBe(false);
    // Explicit reload / Load latest advanced the generation.
    expect(isStaleOnlineSaveContext({ requestEpoch: 1, currentEpoch: 2, requestProjectId: 'p1', currentProjectId: 'p1' })).toBe(true);
    // Project switched away.
    expect(isStaleOnlineSaveContext({ requestEpoch: 1, currentEpoch: 1, requestProjectId: 'p1', currentProjectId: 'p2' })).toBe(true);
    expect(isStaleOnlineSaveContext({ requestEpoch: 1, currentEpoch: 1, requestProjectId: 'p1', currentProjectId: null })).toBe(true);
  });

  it('flags a conflict error based on an older revision than the loaded server copy', () => {
    expect(isStaleOnlineConflictError({ expectedRevision: 2 }, 4)).toBe(true);
    expect(isStaleOnlineConflictError({ expectedRevision: 4 }, 4)).toBe(false);
    // A real newer conflict (expected revision ahead / equal) is never masked.
    expect(isStaleOnlineConflictError({ expectedRevision: 4 }, 2)).toBe(false);
  });

  it('requires the discard guard only when the unresolved conflict belongs to the open project', () => {
    const state = conflict({ projectId: 'p1' });
    expect(needsOnlineConflictDiscardGuard(state, 'p1')).toBe(true);
    expect(needsOnlineConflictDiscardGuard(state, 'p2')).toBe(false);
    expect(needsOnlineConflictDiscardGuard(null, 'p1')).toBe(false);
  });

  it('provides specific confirmation copy for every discard action', () => {
    const reasons: OnlineConflictDiscardReason[] = [
      'open-project', 'create-project', 'import-project', 'close-project', 'delete-project', 'sign-out',
    ];
    for (const reason of reasons) {
      const copy = onlineConflictDiscardCopy(reason);
      expect(copy.title.length).toBeGreaterThan(0);
      expect(copy.message).toMatch(/newer shared version/i);
      expect(copy.message).toMatch(/discard this local copy/i);
      expect(copy.message).toMatch(/export your copy/i);
    }
    expect(onlineConflictDiscardCopy('sign-out').title).toBe('Sign out?');
    expect(onlineConflictDiscardCopy('open-project').title).toBe('Switch projects?');
  });
});
