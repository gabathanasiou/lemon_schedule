import { describe, expect, it, vi } from 'vitest';
import { MAX_QUEUED_ACTIONS, RoomClient, type WebSocketLike } from '../rooms/roomClient';
import { makeBlankProject, reducer, type Action } from '../../store/reducer';
import { deserializeProject, serializeProject } from '../projectCodec';
import { projectsEqual } from '../rooms/projectCompare';
import { ROOM_REDO_BLOCKED } from '../rooms/roomNotes';
import { encodeRoomMessage, type RoomServerMessage } from '../rooms/protocol';
import type { Project } from '../../types';

const PROJECT_BLOB = serializeProject(makeBlankProject('Room client test'));

function applyAction(project: Project, action: Action): Project {
  return reducer({ past: [], present: project, future: [], _batchDepth: 0 }, action).present;
}

class FakeSocket implements WebSocketLike {
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.onclose?.();
    }
  }

  receive(msg: RoomServerMessage): void {
    this.onmessage?.({ data: encodeRoomMessage(msg) });
  }

  receiveRaw(raw: string): void {
    this.onmessage?.({ data: raw });
  }

  lastSent(): any {
    return JSON.parse(this.sent[this.sent.length - 1]);
  }
}

function makeClient(overrides: Record<string, unknown> = {}) {
  const sockets: FakeSocket[] = [];
  const events: string[] = [];
  const client = new RoomClient({
    url: 'ws://room.test/room/p-1',
    projectId: 'p-1',
    getToken: async () => 'tok-1',
    getInitProject: () => PROJECT_BLOB,
    onWelcome: (w) => events.push(`welcome:${w.rev}:${w.role}`),
    onRemote: (r) => events.push(`remote:${r.actionId}`),
    onRejected: (id, reason) => events.push(`rejected:${id}:${reason}`),
    onError: (m) => events.push(`error:${m}`),
    onStatus: (s) => events.push(`status:${s}`),
    onReplayQueued: (a) => events.push(`replay:${a.type}`),
    onPendingChange: (i) => events.push(`queue:${i.pending}:${i.dropped}`),
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    backoffMs: [10],
    ...overrides,
  } as ConstructorParameters<typeof RoomClient>[0]);
  return { client, sockets, events };
}

/** start() + wait for the socket, open it, and deliver a welcome. */
async function openClient(client: RoomClient, sockets: FakeSocket[], rev = 3) {
  client.start();
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  sockets[0].onopen?.();
  await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));
  sockets[0].receive({
    t: 'welcome',
    userId: 'u-1',
    role: 'editor',
    rev,
    project: PROJECT_BLOB,
    replay: [],
  });
  await vi.waitFor(() => expect(client.getStatus()).toBe('open'));
}

/** Stateful client harness for ordering regressions: tracks the optimistic
 *  local project and the simulated room project through RoomClient callbacks. */
function makeStateHarness() {
  const normalize = (project: Project) => applyAction(project, { type: 'LOAD', payload: project });
  const initial = normalize(deserializeProject(PROJECT_BLOB));
  let local = normalize(deserializeProject(PROJECT_BLOB));
  let room = initial;
  const replays: string[] = [];
  const remotes: string[] = [];
  const rejected: string[] = [];
  const errors: string[] = [];
  const { client, sockets } = makeClient({
    onWelcome: (w: { project: Project; replay: Array<{ action: Action }> }) => {
      // Mirrors provider loadBaseline: a welcome dispatches LOAD (normalizes).
      local = normalize(w.project);
      for (const entry of w.replay) local = applyAction(local, entry.action);
    },
    onReplayQueued: (action: Action) => {
      replays.push(action.type);
      local = applyAction(local, action);
    },
    onRemote: (r: { actionId: string; action: Action }) => {
      remotes.push(r.actionId);
      local = applyAction(local, r.action);
    },
    onRejected: (id: string, reason: string) => rejected.push(`${id}:${reason}`),
    onError: (m: string) => errors.push(m),
  });
  return {
    client, sockets, replays, remotes, rejected, errors,
    get local() { return local; },
    set local(value: Project) { local = value; },
    get room() { return room; },
    set room(value: Project) { room = value; },
  };
}

describe('RoomClient', () => {
  it('connects, says hello with a fresh token, and opens on welcome', async () => {
    const { client, sockets, events } = makeClient();
    await openClient(client, sockets);
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ t: 'hello', token: 'tok-1', projectId: 'p-1' });
    expect(events).toContain('status:connecting');
    expect(events).toContain('status:syncing');
    expect(events).toContain('welcome:3:editor');
  });

  it('queues actions before the handshake and replays them in order after the welcome', async () => {
    const { client, sockets, events } = makeClient();
    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    // Not open yet — buffered, never sent (the room closes unauthenticated sockets).
    expect(client.sendAction('early-1', { type: 'BATCH_START' })).toBe(true);
    expect(client.sendAction('early-2', { type: 'BATCH_COMMIT' })).toBe(true);
    expect(sockets[0].sent).toHaveLength(0);
    expect(client.getQueueInfo()).toEqual({ pending: 2, dropped: 0 });

    sockets[0].onopen?.();
    await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    await vi.waitFor(() => expect(client.getStatus()).toBe('open'));

    // The buffer re-applies locally (onReplayQueued) and replays IN ORDER, then drains.
    expect(events).toContain('replay:BATCH_START');
    expect(events).toContain('replay:BATCH_COMMIT');
    expect(sockets[0].sent.slice(1).map((s) => JSON.parse(s))).toEqual([
      { t: 'act', actionId: 'early-1', action: { type: 'BATCH_START' } },
      { t: 'act', actionId: 'early-2', action: { type: 'BATCH_COMMIT' } },
    ]);
    expect(events).toContain('queue:0:0');
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });

    // While open an action streams immediately (nothing buffered).
    expect(client.sendAction('a-1', { type: 'BATCH_START' })).toBe(true);
    expect(sockets[0].lastSent()).toEqual({ t: 'act', actionId: 'a-1', action: { type: 'BATCH_START' } });

    // Own echo: already applied optimistically — never forwarded.
    sockets[0].receive({ t: 'remote', rev: 1, userId: 'u-1', actionId: 'a-1', action: { type: 'BATCH_START' } });
    expect(events).not.toContain('remote:a-1');

    // A peer's action is applied.
    sockets[0].receive({ t: 'remote', rev: 2, userId: 'u-2', actionId: 'b-1', action: { type: 'BATCH_COMMIT' } });
    expect(events).toContain('remote:b-1');
  });

  it('drops the OLDEST buffered actions past the cap and surfaces the drops', async () => {
    const { client, sockets } = makeClient();
    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    for (let i = 0; i <= MAX_QUEUED_ACTIONS; i++) client.sendAction(`q-${i}`, { type: 'BATCH_COMMIT' });
    expect(client.getQueueInfo()).toEqual({ pending: MAX_QUEUED_ACTIONS, dropped: 1 });

    sockets[0].onopen?.();
    await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    await vi.waitFor(() => expect(client.getStatus()).toBe('open'));
    // q-0 was the drop; everything after it replayed in order.
    const acts = sockets[0].sent.slice(1).map((s) => JSON.parse(s));
    expect(acts).toHaveLength(MAX_QUEUED_ACTIONS);
    expect(acts[0]).toEqual({ t: 'act', actionId: 'q-1', action: { type: 'BATCH_COMMIT' } });
    expect(acts[acts.length - 1].actionId).toBe(`q-${MAX_QUEUED_ACTIONS}`);
    // A drained buffer resets the drop warning.
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });
  });

  it('clears the buffer on stop — a project switch never bleeds edits', async () => {
    const { client, sockets } = makeClient();
    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    client.sendAction('q-1', { type: 'BATCH_START' });
    expect(client.getQueueInfo().pending).toBe(1);
    client.stop();
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });

    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
    sockets[1].onopen?.();
    await vi.waitFor(() => expect(sockets[1].sent).toHaveLength(1));
    sockets[1].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    await vi.waitFor(() => expect(client.getStatus()).toBe('open'));
    expect(sockets[1].sent).toHaveLength(1); // hello only — the old buffer is gone
  });

  it('drops the buffer when OUR init seeded the room (the blob already carries it)', async () => {
    const { client, sockets, events } = makeClient();
    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    client.sendAction('q-1', { type: 'UPDATE_PROJECT', payload: {} } as Action);
    sockets[0].onopen?.();
    await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));
    sockets[0].receive({ t: 'needInit' });
    expect(sockets[0].lastSent()).toEqual({ t: 'init', project: PROJECT_BLOB });
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    await vi.waitFor(() => expect(client.getStatus()).toBe('open'));
    // No act replay (ADD_* would duplicate what the init contains), buffer dropped.
    expect(sockets[0].sent).toHaveLength(2);
    expect(events).not.toContain('replay:UPDATE_PROJECT');
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });
  });

  it('keeps unflushed actions buffered when a write fails mid-flush', async () => {
    const sockets: FakeSocket[] = [];
    let failSends = false;
    const { client, events } = makeClient({
      createSocket: (url: string) => {
        const socket = new FakeSocket(url);
        const send = socket.send.bind(socket);
        socket.send = (data: string) => {
          if (failSends) throw new Error('socket closed');
          send(data);
        };
        sockets.push(socket);
        return socket;
      },
    });
    client.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    client.sendAction('q-1', { type: 'BATCH_START' });
    client.sendAction('q-2', { type: 'BATCH_COMMIT' });
    sockets[0].onopen?.();
    await vi.waitFor(() => expect(sockets[0].sent).toHaveLength(1));
    failSends = true; // the socket dies as the welcome lands
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    expect(client.getQueueInfo()).toEqual({ pending: 2, dropped: 0 });
    // q-1 was re-applied locally before its failed write; q-2 was never reached.
    expect(events).toContain('replay:BATCH_START');
    expect(events).not.toContain('replay:BATCH_COMMIT');

    // Reconnect: the same instance retries the whole buffer in order.
    failSends = false;
    sockets[0].onclose?.();
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
    sockets[1].onopen?.();
    await vi.waitFor(() => expect(sockets[1].sent).toHaveLength(1));
    sockets[1].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
    await vi.waitFor(() => expect(client.getStatus()).toBe('open'));
    expect(events).toContain('replay:BATCH_COMMIT');
    expect(sockets[1].sent.slice(1).map((s) => JSON.parse(s).actionId)).toEqual(['q-1', 'q-2']);
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });
  });

  it('seeds an empty room when asked, and stays quiet when it may not', async () => {
    const { client, sockets } = makeClient();
    await openClient(client, sockets);
    sockets[0].receive({ t: 'needInit' });
    expect(sockets[0].lastSent()).toEqual({ t: 'init', project: PROJECT_BLOB });

    const { client: viewer, sockets: viewerSockets } = makeClient({ getInitProject: () => null });
    await openClient(viewer, viewerSockets);
    const before = viewerSockets[0].sent.length;
    viewerSockets[0].receive({ t: 'needInit' });
    expect(viewerSockets[0].sent).toHaveLength(before);
  });

  it('sends per-user undo/redo only while open', async () => {
    const { client, sockets } = makeClient();
    // Nothing may be sent before the handshake (the room closes unauthenticated sockets).
    expect(client.sendUndo()).toBe(false);
    expect(client.sendRedo()).toBe(false);
    await openClient(client, sockets);

    expect(client.sendUndo()).toBe(true);
    expect(sockets[0].lastSent()).toEqual({ t: 'undo' });
    expect(client.sendRedo()).toBe(true);
    expect(sockets[0].lastSent()).toEqual({ t: 'redo' });

    client.stop();
    expect(client.sendUndo()).toBe(false);
    expect(client.sendRedo()).toBe(false);
  });

  it('forwards the room\u2019s per-user undo availability', async () => {
    const states: Array<{ canUndo: boolean; canRedo: boolean }> = [];
    const { client, sockets } = makeClient({ onUndoState: (s: { canUndo: boolean; canRedo: boolean }) => states.push(s) });
    await openClient(client, sockets);
    sockets[0].receive({ t: 'undoState', canUndo: true, canRedo: false });
    sockets[0].receive({ t: 'undoState', canUndo: true, canRedo: true });
    expect(states).toEqual([{ canUndo: true, canRedo: false }, { canUndo: true, canRedo: true }]);
  });

  it('heals a rejection with a resync', async () => {
    const { client, sockets, events } = makeClient();
    await openClient(client, sockets);
    client.sendAction('a-2', { type: 'UPDATE_PROJECT', payload: {} } as Action);
    sockets[0].receive({ t: 'rejected', actionId: 'a-2', reason: 'view-only' });
    expect(events).toContain('rejected:a-2:view-only');
    expect(sockets[0].lastSent()).toEqual({ t: 'sync' });

    // A rejection that isn't ours is just an error signal.
    sockets[0].receive({ t: 'rejected', actionId: 'zzz', reason: 'nope' });
    expect(events).toContain('error:room rejected: nope');
  });

  it('queues an optimistic edit made during a rejection resync and converges without loss or duplicate', async () => {
    let local = deserializeProject(PROJECT_BLOB);
    let room = deserializeProject(PROJECT_BLOB);
    const replays: string[] = [];
    const remotes: string[] = [];
    const rejected: string[] = [];
    const { client, sockets } = makeClient({
      onWelcome: (w: { project: Project; replay: Array<{ action: Action }> }) => {
        local = w.project;
        for (const entry of w.replay) local = applyAction(local, entry.action);
      },
      onReplayQueued: (action: Action) => {
        replays.push(action.type);
        local = applyAction(local, action);
      },
      onRemote: (r: { actionId: string; action: Action }) => {
        remotes.push(r.actionId);
        local = applyAction(local, r.action);
      },
      onRejected: (id: string, reason: string) => rejected.push(`${id}:${reason}`),
    });
    await openClient(client, sockets, 3);

    // 1. A stale action is applied optimistically (a no-op locally) and sent.
    //    The real room rejects a reducer no-op as 'apply failed'.
    const staleAction: Action = { type: 'DELETE_SCENE', payload: 'missing-scene' };
    local = applyAction(local, staleAction);
    expect(client.sendAction('stale-1', staleAction)).toBe(true);
    expect(sockets[0].lastSent()).toEqual({ t: 'act', actionId: 'stale-1', action: staleAction });
    sockets[0].receive({ t: 'rejected', actionId: 'stale-1', reason: 'apply failed' });
    expect(rejected).toEqual(['stale-1:apply failed']);
    expect(sockets[0].lastSent()).toEqual({ t: 'sync' });

    // 2. The actor makes another edit before the sync welcome returns. It is
    //    applied optimistically locally, but MUST NOT be sent ahead of the
    //    room's snapshot (the welcome would not contain it).
    const sendsAtReject = sockets[0].sent.length;
    const nextAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Edit after rejected no-op' } };
    local = applyAction(local, nextAction);
    expect(client.sendAction('edit-2', nextAction)).toBe(true);
    expect(sockets[0].sent).toHaveLength(sendsAtReject);
    expect(client.getQueueInfo()).toEqual({ pending: 1, dropped: 0 });

    // 3. The sync welcome arrives: baseline reset, then the queued edit is
    //    re-applied locally and sent once AFTER the snapshot.
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 3, project: serializeProject(room), replay: [] });
    expect(replays).toEqual(['UPDATE_PROJECT']);
    expect(local.title).toBe('Edit after rejected no-op');
    const afterWelcome = sockets[0].sent.slice(sendsAtReject).map((s) => JSON.parse(s));
    expect(afterWelcome).toEqual([{ t: 'act', actionId: 'edit-2', action: nextAction }]);
    expect(client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });

    // 4. The room accepts edit-2 at rev 4 and echoes it; our own echo is
    //    deduped but the local state already kept the edit.
    room = applyAction(room, nextAction);
    sockets[0].receive({ t: 'remote', rev: 4, userId: 'u-1', actionId: 'edit-2', action: nextAction });
    expect(remotes).not.toContain('edit-2');
    expect(local.title).toBe('Edit after rejected no-op');

    // 5. The next peer delta still lands contiguously (no gap/resync loop) and
    //    client + room end in exactly the same state.
    const peerAction: Action = { type: 'UPDATE_PROJECT', payload: { draftNumber: '9' } };
    room = applyAction(room, peerAction);
    sockets[0].receive({ t: 'remote', rev: 5, userId: 'u-2', actionId: 'peer-1', action: peerAction });
    expect(remotes).toContain('peer-1');
    expect(projectsEqual(local, room)).toBe(true);

    const sent = sockets[0].sent.map((s) => JSON.parse(s));
    expect(sent.filter((m) => m.t === 'act' && m.actionId === 'edit-2')).toHaveLength(1);
    expect(sent.filter((m) => m.t === 'sync')).toHaveLength(1);
  });

  it('queues undo behind an edit made during a rejection resync (server order stays edit then undo)', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);

    // Prior accepted action gives the room an undo unit.
    const priorAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Prior action' } };
    h.local = applyAction(h.local, priorAction);
    expect(h.client.sendAction('prior-1', priorAction)).toBe(true);
    h.room = applyAction(h.room, priorAction);
    h.sockets[0].receive({ t: 'remote', rev: 4, userId: 'u-1', actionId: 'prior-1', action: priorAction });

    // Rejected no-op triggers a forced sync.
    const staleAction: Action = { type: 'DELETE_SCENE', payload: 'missing-scene' };
    h.local = applyAction(h.local, staleAction);
    expect(h.client.sendAction('stale-1', staleAction)).toBe(true);
    h.sockets[0].receive({ t: 'rejected', actionId: 'stale-1', reason: 'apply failed' });
    expect(h.sockets[0].lastSent()).toEqual({ t: 'sync' });

    // Edit then undo both happen before the sync welcome returns.
    const sendsAtSync = h.sockets[0].sent.length;
    const editAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Queued edit' } };
    h.local = applyAction(h.local, editAction);
    expect(h.client.sendAction('edit-2', editAction)).toBe(true);
    expect(h.client.sendUndo()).toBe(true);
    expect(h.sockets[0].sent).toHaveLength(sendsAtSync);
    expect(h.client.getQueueInfo()).toEqual({ pending: 2, dropped: 0 });

    // Welcome carries the snapshot BEFORE both commands; flush sends them in
    // invocation order (edit then undo), not undo ahead of the queued edit.
    h.sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 4, project: serializeProject(h.room), replay: [] });
    expect(h.sockets[0].sent.slice(sendsAtSync).map((s) => JSON.parse(s))).toEqual([
      { t: 'act', actionId: 'edit-2', action: editAction },
      { t: 'undo' },
    ]);
    expect(h.local.title).toBe('Queued edit');
    expect(h.client.getQueueInfo()).toEqual({ pending: 0, dropped: 0 });

    // Room accepts the edit (rev 5 echo), then undo removes that latest unit
    // and broadcasts the rebased LOAD (rev 6).
    const beforeEdit = h.room;
    h.room = applyAction(h.room, editAction);
    h.sockets[0].receive({ t: 'remote', rev: 5, userId: 'u-1', actionId: 'edit-2', action: editAction });
    expect(h.remotes).not.toContain('edit-2');
    h.room = beforeEdit;
    h.sockets[0].receive({
      t: 'remote', rev: 6, userId: 'u-1', actionId: 'undo-load-1',
      action: { type: 'LOAD', payload: h.room },
    });
    expect(h.remotes).toContain('undo-load-1');
    expect(h.local.title).toBe('Prior action');
    expect(projectsEqual(h.local, h.room)).toBe(true);
  });

  it('reapplies a queued edit that follows a queued undo after the undo LOAD baseline', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);
    const initial = h.room;

    const priorAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Prior action' } };
    h.local = applyAction(h.local, priorAction);
    expect(h.client.sendAction('prior-1', priorAction)).toBe(true);
    h.room = applyAction(h.room, priorAction);
    h.sockets[0].receive({ t: 'remote', rev: 4, userId: 'u-1', actionId: 'prior-1', action: priorAction });

    const staleAction: Action = { type: 'DELETE_SCENE', payload: 'missing-scene' };
    h.local = applyAction(h.local, staleAction);
    expect(h.client.sendAction('stale-1', staleAction)).toBe(true);
    h.sockets[0].receive({ t: 'rejected', actionId: 'stale-1', reason: 'apply failed' });

    const sendsAtSync = h.sockets[0].sent.length;
    expect(h.client.sendUndo()).toBe(true);
    const editAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Edit after undo' } };
    h.local = applyAction(h.local, editAction);
    expect(h.client.sendAction('edit-2', editAction)).toBe(true);
    expect(h.sockets[0].sent).toHaveLength(sendsAtSync);
    expect(h.client.getQueueInfo()).toEqual({ pending: 2, dropped: 0 });

    h.sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 4, project: serializeProject(h.room), replay: [] });
    expect(h.sockets[0].sent.slice(sendsAtSync).map((s) => JSON.parse(s))).toEqual([
      { t: 'undo' },
      { t: 'act', actionId: 'edit-2', action: editAction },
    ]);

    // Room processes undo first: LOAD removes prior action. The queued edit's
    // own echo has not arrived yet, so the client must reapply its optimistic
    // edit on top of the undo baseline (and still dedupe the later echo).
    h.room = initial;
    h.sockets[0].receive({
      t: 'remote', rev: 5, userId: 'u-1', actionId: 'undo-load-1',
      action: { type: 'LOAD', payload: h.room },
    });
    expect(h.local.title).toBe('Edit after undo');
    h.room = applyAction(h.room, editAction);
    h.sockets[0].receive({ t: 'remote', rev: 6, userId: 'u-1', actionId: 'edit-2', action: editAction });
    expect(h.remotes).not.toContain('edit-2');
    expect(h.local.title).toBe('Edit after undo');
    expect(h.replays.filter((type) => type === 'UPDATE_PROJECT')).toHaveLength(2);
    expect(projectsEqual(h.local, h.room)).toBe(true);
  });

  it('drops stale pending own actions on reconnect so an accepted action is not replayed by a later undo LOAD', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);
    const baseline = h.room;
    const addCategory: Action = {
      type: 'ADD_CUSTOM_CATEGORY',
      payload: { key: 'custom-a', label: 'Custom A', icon: 'tag' },
    };
    h.local = applyAction(h.local, addCategory);
    expect(h.local.customCategories).toHaveLength(1);
    expect(h.client.sendAction('add-cat-1', addCategory)).toBe(true);

    // The room accepted it (its snapshot will carry it), but the echo is lost
    // when the socket drops.
    h.room = applyAction(h.room, addCategory);
    expect(h.room.customCategories).toHaveLength(1);
    h.sockets[0].onclose?.();
    await vi.waitFor(() => expect(h.sockets).toHaveLength(2));
    h.sockets[1].onopen?.();
    await vi.waitFor(() => expect(h.sockets[1].sent).toHaveLength(1));
    h.sockets[1].receive({
      t: 'welcome', userId: 'u-1', role: 'editor', rev: 4,
      project: serializeProject(h.room), replay: [],
    });
    expect(h.local.customCategories).toHaveLength(1);

    // A later undo LOAD rolls the room back to the pre-action baseline. The
    // old action must NOT be replayed locally (ADD_* is not idempotent).
    h.sockets[1].receive({
      t: 'remote', rev: 5, userId: 'u-1', actionId: 'undo-1',
      action: { type: 'LOAD', payload: baseline },
    });
    expect(h.replays).not.toContain('ADD_CUSTOM_CATEGORY');
    expect(h.local.customCategories).toHaveLength(0);
    expect(projectsEqual(h.local, baseline)).toBe(true);
  });

  it('does not replay an unaccepted action lost across a reconnect and later undo LOAD', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);
    const baseline = h.room;
    const addCategory: Action = {
      type: 'ADD_CUSTOM_CATEGORY',
      payload: { key: 'custom-b', label: 'Custom B', icon: 'tag' },
    };
    h.local = applyAction(h.local, addCategory);
    expect(h.local.customCategories).toHaveLength(1);
    expect(h.client.sendAction('add-cat-2', addCategory)).toBe(true);

    // Socket drops before the room accepts the action; the reconnect welcome
    // is the authoritative baseline (without the category).
    h.sockets[0].onclose?.();
    await vi.waitFor(() => expect(h.sockets).toHaveLength(2));
    h.sockets[1].onopen?.();
    await vi.waitFor(() => expect(h.sockets[1].sent).toHaveLength(1));
    h.sockets[1].receive({
      t: 'welcome', userId: 'u-1', role: 'editor', rev: 3,
      project: serializeProject(h.room), replay: [],
    });
    expect(h.local.customCategories).toHaveLength(0);

    h.sockets[1].receive({
      t: 'remote', rev: 4, userId: 'u-1', actionId: 'undo-1',
      action: { type: 'LOAD', payload: baseline },
    });
    expect(h.replays).not.toContain('ADD_CUSTOM_CATEGORY');
    expect(h.local.customCategories).toHaveLength(0);
    expect(projectsEqual(h.local, baseline)).toBe(true);
  });

  it('clears pending own actions on stop so a later connection and undo LOAD never replay them', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);
    const baseline = h.room;
    const addCategory: Action = {
      type: 'ADD_CUSTOM_CATEGORY',
      payload: { key: 'custom-c', label: 'Custom C', icon: 'tag' },
    };
    h.local = applyAction(h.local, addCategory);
    expect(h.client.sendAction('add-cat-3', addCategory)).toBe(true);
    h.room = applyAction(h.room, addCategory);

    h.client.stop();
    expect(h.client.getStatus()).toBe('closed');
    h.client.start();
    await vi.waitFor(() => expect(h.sockets).toHaveLength(2));
    h.sockets[1].onopen?.();
    await vi.waitFor(() => expect(h.sockets[1].sent).toHaveLength(1));
    h.sockets[1].receive({
      t: 'welcome', userId: 'u-1', role: 'editor', rev: 4,
      project: serializeProject(h.room), replay: [],
    });
    expect(h.local.customCategories).toHaveLength(1);

    h.sockets[1].receive({
      t: 'remote', rev: 5, userId: 'u-1', actionId: 'undo-1',
      action: { type: 'LOAD', payload: baseline },
    });
    expect(h.replays).not.toContain('ADD_CUSTOM_CATEGORY');
    expect(h.local.customCategories).toHaveLength(0);
    expect(projectsEqual(h.local, baseline)).toBe(true);
  });

  it('queues redo behind an edit made during a rejection resync and converges on the room result', async () => {
    const h = makeStateHarness();
    await openClient(h.client, h.sockets, 3);
    const initial = h.room;

    // Accepted action, then normal undo so the caller has a redo unit.
    const priorAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Undoable action' } };
    h.local = applyAction(h.local, priorAction);
    expect(h.client.sendAction('prior-1', priorAction)).toBe(true);
    h.room = applyAction(h.room, priorAction);
    h.sockets[0].receive({ t: 'remote', rev: 4, userId: 'u-1', actionId: 'prior-1', action: priorAction });
    expect(h.client.sendUndo()).toBe(true);
    expect(h.sockets[0].lastSent()).toEqual({ t: 'undo' });
    h.room = initial;
    h.sockets[0].receive({
      t: 'remote', rev: 5, userId: 'u-1', actionId: 'undo-load-1',
      action: { type: 'LOAD', payload: h.room },
    });
    expect(projectsEqual(h.local, h.room)).toBe(true);

    // Rejected no-op triggers sync; edit then redo both occur before welcome.
    const staleAction: Action = { type: 'DELETE_SCENE', payload: 'missing-scene' };
    h.local = applyAction(h.local, staleAction);
    expect(h.client.sendAction('stale-1', staleAction)).toBe(true);
    h.sockets[0].receive({ t: 'rejected', actionId: 'stale-1', reason: 'apply failed' });
    expect(h.sockets[0].lastSent()).toEqual({ t: 'sync' });

    const sendsAtSync = h.sockets[0].sent.length;
    const editAction: Action = { type: 'UPDATE_PROJECT', payload: { title: 'Queued edit' } };
    h.local = applyAction(h.local, editAction);
    expect(h.client.sendAction('edit-2', editAction)).toBe(true);
    expect(h.client.sendRedo()).toBe(true);
    expect(h.sockets[0].sent).toHaveLength(sendsAtSync);
    expect(h.client.getQueueInfo()).toEqual({ pending: 2, dropped: 0 });

    h.sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 5, project: serializeProject(h.room), replay: [] });
    expect(h.sockets[0].sent.slice(sendsAtSync).map((s) => JSON.parse(s))).toEqual([
      { t: 'act', actionId: 'edit-2', action: editAction },
      { t: 'redo' },
    ]);
    expect(h.local.title).toBe('Queued edit');

    // Room applies the edit at rev 6; redo is then refused because the room
    // moved on (fresh echo dedupes, no remote action overwrites the edit).
    h.room = applyAction(h.room, editAction);
    h.sockets[0].receive({ t: 'remote', rev: 6, userId: 'u-1', actionId: 'edit-2', action: editAction });
    h.sockets[0].receive({ t: 'error', message: ROOM_REDO_BLOCKED });
    expect(h.remotes).not.toContain('edit-2');
    expect(h.errors).toContain(ROOM_REDO_BLOCKED);
    expect(h.local.title).toBe('Queued edit');
    expect(projectsEqual(h.local, h.room)).toBe(true);
  });

  it('ignores malformed messages', async () => {
    const { client, sockets, events } = makeClient();
    await openClient(client, sockets);
    sockets[0].receiveRaw('not json');
    expect(events).toContain('error:malformed room message');
    expect(client.getStatus()).toBe('open');
  });

  it('reconnects with backoff after a dropped socket, then stops when told', async () => {
    vi.useFakeTimers();
    try {
      const { client, sockets, events } = makeClient();
      client.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(sockets).toHaveLength(1);
      sockets[0].onopen?.();
      await vi.advanceTimersByTimeAsync(0);
      sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
      await vi.advanceTimersByTimeAsync(0);
      expect(client.getStatus()).toBe('open');

      sockets[0].onclose?.();
      expect(events).toContain('status:reconnecting');
      await vi.advanceTimersByTimeAsync(10);
      expect(sockets).toHaveLength(2);
      sockets[1].onopen?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(JSON.parse(sockets[1].sent[0]).t).toBe('hello');

      client.stop();
      expect(client.getStatus()).toBe('closed');
      await vi.advanceTimersByTimeAsync(1000);
      expect(sockets).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-syncs on a rev gap instead of applying a delta to the wrong base', async () => {
    const { client, sockets, events } = makeClient();
    await openClient(client, sockets, 5);
    // Contiguous peer action applies.
    sockets[0].receive({ t: 'remote', rev: 6, userId: 'u-2', actionId: 'b-1', action: { type: 'BATCH_COMMIT' } });
    expect(events).toContain('remote:b-1');
    // A skip (8 after 6) means we missed rev 7 — never apply it, ask for a snapshot.
    sockets[0].receive({ t: 'remote', rev: 8, userId: 'u-2', actionId: 'b-2', action: { type: 'BATCH_COMMIT' } });
    expect(events).not.toContain('remote:b-2');
    expect(sockets[0].lastSent()).toEqual({ t: 'sync' });
    // Further gaps do not spam the room while the sync is in flight…
    const sent = sockets[0].sent.length;
    sockets[0].receive({ t: 'remote', rev: 9, userId: 'u-2', actionId: 'b-3', action: { type: 'BATCH_COMMIT' } });
    expect(sockets[0].sent).toHaveLength(sent);
    // …and the welcome re-anchors, so the next contiguous delta applies again.
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 9, project: PROJECT_BLOB, replay: [] });
    sockets[0].receive({ t: 'remote', rev: 10, userId: 'u-2', actionId: 'b-4', action: { type: 'BATCH_COMMIT' } });
    expect(events).toContain('remote:b-4');
  });

  it("treats an undo's welcome as the new rev anchor (no false gap after it)", async () => {
    const { client, sockets, events } = makeClient();
    await openClient(client, sockets, 3);
    sockets[0].receive({ t: 'remote', rev: 4, userId: 'u-2', actionId: 'b-1', action: { type: 'BATCH_COMMIT' } });
    // An undo commits its rebased snapshot as the NEXT rev, then re-welcomes.
    sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 5, project: PROJECT_BLOB, replay: [] });
    sockets[0].receive({ t: 'remote', rev: 6, userId: 'u-2', actionId: 'b-2', action: { type: 'BATCH_COMMIT' } });
    expect(events).toContain('remote:b-2');
    expect(sockets[0].sent.some((s) => JSON.parse(s).t === 'sync')).toBe(false);
  });

  it('retries a failed token fetch on the reconnect backoff (one note per outage)', async () => {
    vi.useFakeTimers();
    try {
      const { client, sockets, events } = makeClient({
        getToken: async () => {
          throw new Error('not signed in');
        },
      });
      client.start();
      await vi.advanceTimersByTimeAsync(0);
      // NOT terminal: the token fetch is part of connecting, so it rides the
      // same backoff as a dropped socket (the deployed pass hit a transient
      // 401 that used to kill the room for the rest of the session).
      expect(client.getStatus()).toBe('reconnecting');
      expect(sockets).toHaveLength(0);
      expect(events).toContain('error:could not obtain a room token: not signed in');

      // The note does not repeat on every retry — the badge carries the state…
      await vi.advanceTimersByTimeAsync(10);
      await vi.advanceTimersByTimeAsync(10);
      expect(events.filter((e) => e.startsWith('error:could not obtain'))).toHaveLength(1);

      // …and stop() ends the retry loop.
      client.stop();
      expect(client.getStatus()).toBe('closed');
      await vi.advanceTimersByTimeAsync(1000);
      expect(sockets).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('connects after a TRANSIENT token failure without a reload', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const { client, sockets, events } = makeClient({
        getToken: async () => {
          calls += 1;
          if (calls === 1) throw new Error('room token request failed (503)');
          return 'tok-2';
        },
      });
      client.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(sockets).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(10);
      expect(sockets).toHaveLength(1);
      sockets[0].onopen?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(JSON.parse(sockets[0].sent[0]).t).toBe('hello');

      sockets[0].receive({ t: 'welcome', userId: 'u-1', role: 'editor', rev: 0, project: PROJECT_BLOB, replay: [] });
      await vi.advanceTimersByTimeAsync(0);
      expect(client.getStatus()).toBe('open');
      // Recovery clears the note latch: a LATER outage notes again.
      expect(events.filter((e) => e.startsWith('error:could not obtain'))).toHaveLength(1);
      client.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
