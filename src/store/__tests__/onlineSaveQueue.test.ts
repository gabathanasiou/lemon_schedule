import { describe, expect, it } from 'vitest';
import { OnlineSaveConflictError } from '../../lib/supabase/onlineProjects';
import { OnlineSaveQueue, type OnlineSaveOutcome, type OnlineSaveTrigger } from '../onlineSaveQueue';
import { isStaleOnlineConflictError, isStaleOnlineSaveContext, onlineBlobSaveGate } from '../onlineConflict';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/**
 * Roadmap 383 follow-up — overlapping same-client saves serialize and coalesce
 * into one follow-up pass instead of racing the same expected revision.
 */
describe('OnlineSaveQueue serialization', () => {
  it('serializes two edits during a slow in-flight save: sequential revisions, no self-conflict, final server has latest local data', async () => {
    let local = { description: 'v0' };
    let server = { revision: 0, project: { ...local } };
    let persistedRevision = 0;
    let persistedCounter = 0;
    let changeCounter = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let conflict: OnlineSaveConflictError | null = null;
    const calls: { expected: number; description: string }[] = [];
    const firstStarted = deferred();
    const firstRelease = deferred();
    const secondStarted = deferred();
    const secondRelease = deferred();
    let callIndex = 0;

    const save = async (project: { description: string }, expectedRevision: number) => {
      const index = callIndex++;
      calls.push({ expected: expectedRevision, description: project.description });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (index === 0) { firstStarted.resolve(); await firstRelease.promise; }
        else if (index === 1) { secondStarted.resolve(); await secondRelease.promise; }
        if (expectedRevision !== server.revision) {
          throw new OnlineSaveConflictError({
            expectedRevision,
            currentRevision: server.revision,
            serverProject: server.project as any,
            serverFetchError: null,
          });
        }
        server = { revision: expectedRevision + 1, project: { ...project } };
        return server.revision;
      } finally {
        inFlight -= 1;
      }
    };

    const queue = new OnlineSaveQueue(async () => {
      if (changeCounter === persistedCounter) return 'skipped';
      const expected = persistedRevision;
      const project = { ...local };
      const counter = changeCounter;
      try {
        const next = await save(project, expected);
        persistedRevision = next;
        persistedCounter = counter;
        return 'saved';
      } catch (e) {
        if (e instanceof OnlineSaveConflictError) { conflict = e; return 'conflict'; }
        return 'transient';
      }
    });

    // Edit 1 starts save 1 at revision 0 (slow).
    local = { description: 'v1' };
    changeCounter = 1;
    const first = queue.request('auto');
    await firstStarted.promise;
    expect(calls).toEqual([{ expected: 0, description: 'v1' }]);
    expect(queue.busy).toBe(true);
    expect(queue.queued).toBe(false);

    // Edit 2 arrives while save 1 is still in flight — it must NOT launch a
    // concurrent save at the old revision; it coalesces into one follow-up.
    local = { description: 'v2' };
    changeCounter = 2;
    const second = queue.request('auto');
    expect(queue.queued).toBe(true);
    expect(calls).toHaveLength(1);

    firstRelease.resolve();
    await secondStarted.promise;
    expect(calls).toEqual([
      { expected: 0, description: 'v1' },
      { expected: 1, description: 'v2' },
    ]);
    expect(maxInFlight).toBe(1);
    expect(conflict).toBeNull();

    secondRelease.resolve();
    const [outcome1, outcome2] = await Promise.all([first, second]);
    expect([outcome1, outcome2]).toEqual(['saved', 'saved']);
    expect(conflict).toBeNull();
    expect(server).toEqual({ revision: 2, project: { description: 'v2' } });
    expect(persistedRevision).toBe(2);
    expect(persistedCounter).toBe(2);
    expect(maxInFlight).toBe(1);
  });

  it('coalesces multiple queued requests into ONE follow-up and gives manual priority', async () => {
    const triggers: OnlineSaveTrigger[] = [];
    let active = 0;
    let maxActive = 0;
    const gate = deferred();
    const queue = new OnlineSaveQueue(async (trigger) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      triggers.push(trigger);
      try {
        if (triggers.length === 1) await gate.promise;
        return 'saved';
      } finally {
        active -= 1;
      }
    });
    const a = queue.request('auto');
    const b = queue.request('retry');
    const c = queue.request('manual');
    const d = queue.request('auto');
    gate.resolve();
    const outcomes = await Promise.all([a, b, c, d]);
    expect(triggers).toEqual(['auto', 'manual']);
    expect(outcomes).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect(maxActive).toBe(1);
  });

  it('queues a retry-timer request behind an in-flight autosave without concurrent writes', async () => {
    const triggers: OnlineSaveTrigger[] = [];
    let active = 0;
    let maxActive = 0;
    const gate = deferred();
    const queue = new OnlineSaveQueue(async (trigger) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      triggers.push(trigger);
      try {
        if (triggers.length === 1) await gate.promise;
        return 'saved';
      } finally {
        active -= 1;
      }
    });
    const auto = queue.request('auto');
    const retry = queue.request('retry');
    expect(triggers).toEqual(['auto']);
    gate.resolve();
    const [a, b] = await Promise.all([auto, retry]);
    expect(triggers).toEqual(['auto', 'retry']);
    expect([a, b]).toEqual(['saved', 'saved']);
    expect(maxActive).toBe(1);
  });

  it('stops the coalesced follow-up after a conflict and resolves waiters with conflict', async () => {
    const triggers: OnlineSaveTrigger[] = [];
    const gate = deferred();
    const queue = new OnlineSaveQueue(async (trigger) => {
      triggers.push(trigger);
      if (triggers.length === 1) { await gate.promise; return 'saved'; }
      return 'conflict';
    });
    const first = queue.request('auto');
    const second = queue.request('retry');
    gate.resolve();
    const [o1, o2] = await Promise.all([first, second]);
    expect(triggers).toEqual(['auto', 'retry']);
    expect([o1, o2]).toEqual(['conflict', 'conflict']);
    expect(queue.busy).toBe(false);
    expect(queue.queued).toBe(false);
  });

  it('does not launch a write while a conflict gate is unresolved (manual retry refuses)', async () => {
    let writes = 0;
    const queue = new OnlineSaveQueue(async () => {
      const gate = onlineBlobSaveGate({
        canEdit: true,
        roomOwnsProject: false,
        conflictProjectId: 'p1',
        projectId: 'p1',
        clean: false,
        signedIn: true,
        online: true,
      });
      if (gate !== 'write') return 'conflict';
      writes += 1;
      return 'saved';
    });
    const outcome = await queue.request('manual');
    expect(outcome).toBe('conflict');
    expect(writes).toBe(0);
  });

  it('ignores a stale conflict error after Load latest/reload (epoch + revision guard), preserving the fresh server copy', async () => {
    let epoch = 0;
    let local = { description: 'local edit' };
    let server = { revision: 0, project: { description: 'base' } };
    let onlineRevision = 0;
    let conflict: OnlineSaveConflictError | null = null;
    const started = deferred();
    const release = deferred();

    const queue = new OnlineSaveQueue(async () => {
      const requestEpoch = epoch;
      const requestProjectId = 'p1';
      const expectedRevision = onlineRevision;
      started.resolve();
      await release.promise;
      try {
        // Server moved to revision 1 while this request was in flight.
        if (server.revision !== expectedRevision) {
          throw new OnlineSaveConflictError({
            expectedRevision,
            currentRevision: server.revision,
            serverProject: server.project as any,
            serverFetchError: null,
          });
        }
        return 'saved';
      } catch (err) {
        if (isStaleOnlineSaveContext({
          requestEpoch,
          currentEpoch: epoch,
          requestProjectId,
          currentProjectId: 'p1',
        })) {
          return 'skipped';
        }
        if (err instanceof OnlineSaveConflictError) {
          if (isStaleOnlineConflictError(err, onlineRevision)) return 'skipped';
          conflict = err;
          return 'conflict';
        }
        throw err;
      }
    });

    const pending = queue.request('auto');
    await started.promise;

    // User explicitly loads the latest server copy (Load latest / reload).
    server = { revision: 1, project: { description: 'server A' } };
    local = { description: 'server A' };
    onlineRevision = 1;
    epoch += 1; // loadBaseline bumps the generation
    conflict = null;

    release.resolve();
    const outcome = await pending;
    expect(outcome).toBe('skipped');
    expect(conflict).toBeNull();
    expect(local).toEqual({ description: 'server A' });
    expect(server).toEqual({ revision: 1, project: { description: 'server A' } });
  });
});
