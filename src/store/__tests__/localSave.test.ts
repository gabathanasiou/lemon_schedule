import { describe, it, expect } from 'vitest';
import {
  classifyLocalSaveFailure,
  createLocalRevisionTracker,
  hasPendingLocalRevision,
  isLocalProject,
  localFlushDecision,
  noteLocalCommit,
  reanchorLocalRevision,
  recordLocalPersisted,
} from '../localSave';

describe('local revision tracker (roadmap 382)', () => {
  it('marks committed edits pending and clears only after the exact revision is persisted', () => {
    let t = createLocalRevisionTracker();
    t = reanchorLocalRevision(t, 'p1');
    expect(hasPendingLocalRevision(t)).toBe(false);
    expect(localFlushDecision(t, 'p1', {})).toBe('clean');

    t = noteLocalCommit(t, 'p1');
    expect(t.revision).toBe(1);
    expect(hasPendingLocalRevision(t)).toBe(true);
    expect(localFlushDecision(t, 'p1', {})).toBe('write');

    t = recordLocalPersisted(t, 'p1', 1);
    expect(hasPendingLocalRevision(t)).toBe(false);
    expect(localFlushDecision(t, 'p1', {})).toBe('clean');
  });

  it('reanchors on open/LOAD so a freshly loaded project starts clean', () => {
    let t = createLocalRevisionTracker();
    t = noteLocalCommit(t, 'p1');
    t = noteLocalCommit(t, 'p1');
    expect(hasPendingLocalRevision(t)).toBe(true);

    t = reanchorLocalRevision(t, 'p2');
    expect(t.projectId).toBe('p2');
    expect(hasPendingLocalRevision(t)).toBe(false);
    expect(localFlushDecision(t, 'p2', {})).toBe('clean');
  });

  it('ignores stale writes for an old project or an older revision', () => {
    let t = createLocalRevisionTracker();
    t = reanchorLocalRevision(t, 'p1');
    t = noteLocalCommit(t, 'p1');
    t = noteLocalCommit(t, 'p1');

    // A late result for the old project cannot clear p1's pending revision.
    const staleProject = recordLocalPersisted(t, 'p2', 2);
    expect(staleProject).toEqual(t);

    // Persisting revision 1 leaves revision 2 pending; persisting 1 again is a no-op.
    t = recordLocalPersisted(t, 'p1', 1);
    expect(t.persistedRevision).toBe(1);
    expect(hasPendingLocalRevision(t)).toBe(true);
    const regressed = recordLocalPersisted(t, 'p1', 1);
    expect(regressed).toBe(t);

    // A later write cannot mark beyond the current revision.
    t = recordLocalPersisted(t, 'p1', 99);
    expect(t.persistedRevision).toBe(2);
  });

  it('never selects cloud or shared projects for local persistence', () => {
    let t = createLocalRevisionTracker();
    t = reanchorLocalRevision(t, 'cloud');
    t = noteLocalCommit(t, 'cloud');

    expect(isLocalProject({})).toBe(true);
    expect(isLocalProject({ driveFileId: 'drive-1' })).toBe(false);
    expect(isLocalProject({ onlineId: 'online-1' })).toBe(false);
    expect(isLocalProject(null)).toBe(false);
    expect(localFlushDecision(t, 'cloud', { driveFileId: 'drive-1' })).toBe('not-local');
    expect(localFlushDecision(t, 'cloud', { onlineId: 'online-1' })).toBe('not-local');
    expect(localFlushDecision(t, 'p1', null)).toBe('not-local');
  });

  it('separates committed revisions per project and ignores null project commits', () => {
    let t = createLocalRevisionTracker();
    expect(noteLocalCommit(t, null)).toBe(t);
    t = noteLocalCommit(t, 'p1');
    expect(t).toMatchObject({ projectId: 'p1', revision: 1, persistedRevision: 0 });
    t = noteLocalCommit(t, 'p2');
    expect(t).toMatchObject({ projectId: 'p2', revision: 2, persistedRevision: 1 });
    expect(hasPendingLocalRevision(t, 'p1')).toBe(false);
    expect(hasPendingLocalRevision(t, 'p2')).toBe(true);
  });
});

describe('classifyLocalSaveFailure', () => {
  it('recognises quota failures from DOMException-style errors', () => {
    const failure = classifyLocalSaveFailure({ name: 'QuotaExceededError', message: 'The quota has been exceeded.' });
    expect(failure.kind).toBe('quota');
    expect(failure.message).toBeTruthy();
  });

  it('classifies other storage exceptions as write failures with a detail', () => {
    const failure = classifyLocalSaveFailure(new Error('Simulated write failure'));
    expect(failure).toEqual({ kind: 'write', message: 'Simulated write failure' });
    expect(classifyLocalSaveFailure(null)).toEqual({ kind: 'write', message: 'Browser storage write failed' });
  });
});
