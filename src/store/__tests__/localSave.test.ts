import { describe, it, expect } from 'vitest';
import {
  classifyLocalSaveFailure,
  createLocalRevisionTracker,
  hasPendingLocalRevision,
  isLocalProject,
  loadedProjectNeedsPersist,
  LOCAL_MISSING_META_FAILURE,
  localFlushDecision,
  localLoadMode,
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
    expect(localFlushDecision(t, 'cloud', { driveFileId: 'drive-1' })).toBe('cloud');
    expect(localFlushDecision(t, 'cloud', { onlineId: 'online-1' })).toBe('cloud');
    expect(localFlushDecision(t, 'p1', null)).toBe('missing-meta');
    expect(localFlushDecision(t, null, null)).toBe('clean');
    expect(LOCAL_MISSING_META_FAILURE.kind).toBe('missing-meta');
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

describe('localLoadMode (guarded/bridge LOAD semantics)', () => {
  it('commits local loaded content under the current project id', () => {
    expect(localLoadMode('p1', {}, 'p1')).toBe('commit');
    // Missing meta stays fail-closed (still pending, flush will fail visibly).
    expect(localLoadMode('p1', undefined, 'p1')).toBe('commit');
  });

  it('rejects a LOAD whose payload belongs to a different project', () => {
    expect(localLoadMode('p1', {}, 'p2')).toBe('reject');
    expect(localLoadMode('p1', {}, null)).toBe('reject');
    expect(localLoadMode('p1', undefined, 'p2')).toBe('reject');
  });

  it('keeps cloud/shared LOADs as a clean baseline (no echo) and no-project loads baseline', () => {
    expect(localLoadMode('cloud', { driveFileId: 'd1' }, 'cloud')).toBe('baseline');
    expect(localLoadMode('online', { onlineId: 'o1' }, 'other')).toBe('baseline');
    expect(localLoadMode(null, {}, 'p1')).toBe('baseline');
  });
});

describe('loadedProjectNeedsPersist (roadmap 382)', () => {
  it('ignores catalog order-only normalization', () => {
    const before = JSON.stringify({ id: 'p', crewRoles: [{ key: 'b' }, { key: 'a' }], name: 'X' });
    const loaded = { id: 'p', crewRoles: [{ key: 'a' }, { key: 'b' }], name: 'X' };
    expect(loadedProjectNeedsPersist(before, loaded)).toBe(false);
  });

  it('detects real LOAD repairs such as a stale activeRibbonId', () => {
    const before = JSON.stringify({ id: 'p', activeRibbonId: 'gone', ribbonDesigns: [{ id: 'design-1' }] });
    const loaded = { id: 'p', activeRibbonId: 'design-1', ribbonDesigns: [{ id: 'design-1' }] };
    expect(loadedProjectNeedsPersist(before, loaded)).toBe(true);
  });

  it('detects missing catalog entries even after sorting', () => {
    const before = JSON.stringify({ id: 'p', dayTypes: [{ key: 'work' }] });
    const loaded = { id: 'p', dayTypes: [{ key: 'work' }, { key: 'hold' }] };
    expect(loadedProjectNeedsPersist(before, loaded)).toBe(true);
  });
});

describe('classifyLocalSaveFailure', () => {
  it('recognises quota failures from DOMException-style names and messages', () => {
    const byName = classifyLocalSaveFailure({ name: 'QuotaExceededError', message: 'The quota has been exceeded.' });
    expect(byName.kind).toBe('quota');
    expect(byName.message).toBeTruthy();
    expect(classifyLocalSaveFailure({ name: 'NS_ERROR_DOM_QUOTA_REACHED', message: '' }).kind).toBe('quota');
    expect(classifyLocalSaveFailure({ name: 'QUOTA_EXCEEDED_ERR', message: '' }).kind).toBe('quota');
    expect(classifyLocalSaveFailure({ message: 'quota hit' }).kind).toBe('quota');
  });

  it('recognises legacy DOMException numeric quota codes 22 and 1014', () => {
    expect(classifyLocalSaveFailure({ name: 'DOMException', code: 22, message: 'Storage limit' }).kind).toBe('quota');
    expect(classifyLocalSaveFailure({ name: 'Error', code: 1014, message: 'Reached' }).kind).toBe('quota');
  });

  it('classifies other storage exceptions as write failures with a detail', () => {
    const failure = classifyLocalSaveFailure(new Error('Simulated write failure'));
    expect(failure).toEqual({ kind: 'write', message: 'Simulated write failure' });
    expect(classifyLocalSaveFailure(null)).toEqual({ kind: 'write', message: 'Browser storage write failed' });
  });
});
