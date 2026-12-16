/**
 * Local S4 room probe for RM-361 Daily Report actions — runs against the REAL
 * Durable Object (`wrangler dev`), not a copied reducer fold.
 *
 *   ROOM_URL=http://127.0.0.1:<port> npx tsx workers/rooms/test/daily-report-room-probe.ts
 *
 * Without ROOM_URL it falls back to the shared launcher on ROOMS_PORT
 * (tools/rooms-dev.mjs), like room-probe.ts. The probe creates its own fresh
 * room id, so repeated runs never collide with existing DO state.
 *
 * Proves:
 * - editor start / actual / regenerate / plan-shift actions are accepted and
 *   folded by the real room, and a fresh welcome's snapshot + replay matches;
 * - viewer writes for every RM-361 action are rejected `view-only`;
 * - reducer no-ops (duplicate Start, stale expectedRevision, stale
 *   expectedReport, stale plan snapshot, replayed Regenerate) are REJECTED
 *   without a rev bump, log row, or broadcast;
 * - accepted operations keep the actor's local fold and the room converged.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { reducer, type Action, type State } from '../../../src/store/reducer';
import {
  encodeRoomMessage,
  parseRoomServerMessage,
  type RoomClientMessage,
  type RoomServerMessage,
} from '../../../src/lib/rooms/protocol';
import { deserializeProject, serializeProject } from '../../../src/lib/projectCodec';
import { isRoomActionAllowed } from '../../../src/lib/rooms/policy';
import { ensureRoomsWorker, isLoopbackRoomsUrl } from '../../../tools/rooms-dev.mjs';
import { createDailyReport } from '../../../src/lib/dailyReport';
import { buildNonShootSet, computeRowData } from '../../../src/lib/daybreakUtils';
import { buildDayViews } from '../../../src/lib/dayViewModel';
import type { DailyReport, Project } from '../../../src/types';

const PORT = Number(process.env.ROOMS_PORT || 8787);
const BASE = process.env.ROOM_URL ?? `http://127.0.0.1:${PORT}`;
const PROJECT_ID = process.env.DAILY_REPORT_PROBE_ID
  ?? `daily-report-probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const WS_URL = BASE.replace(/^http/, 'ws') + `/room/${PROJECT_ID}`;
const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));
const UNDO_REPORT_LOCKED = "Can't undo — confirmed reports and corrections are protected";

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) {
    console.log(`  ok  ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${label}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  }
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

function applyOne(project: Project, action: Action): Project {
  return reducer(stateOf(project), action).present;
}

function buildDays(project: Project) {
  const version = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  const calendar = (project.calendarVersions || []).find(c => c.id === project.activeCalendarVersionId)
    || project.calendarVersions[0];
  const containerRows = version.rows
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const firstDaybreak = containerRows.find(r => r.type === 'DAYBREAK');
  const { sections, computedRows, sectionDateMap, sectionSums } = computeRowData(
    containerRows,
    project.scenes,
    calendar?.productionStart || '2026-01-01',
    buildNonShootSet(calendar?.nonShootDates),
    firstDaybreak?.daybreakCallTime,
  );
  const days = buildDayViews({
    project,
    sections,
    productionSections: sections.filter(s => !s.isPinned),
    sectionDateMap,
    computedRows,
    sectionSums,
    calendarVersion: calendar,
  });
  return { days, version, calendar };
}

function snapshot(project: Project, id: string, createdAt: string): DailyReport {
  const built = buildDays(project);
  return createDailyReport(project, built.days[0], {
    id,
    createdAt,
    activeVersion: built.version,
    activeCalendarVersion: built.calendar,
  });
}

class Client {
  private ws: WebSocket;
  private messages: RoomServerMessage[] = [];
  private waiters: Array<{ pred: (m: RoomServerMessage) => boolean; resolve: (m: RoomServerMessage) => void }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data: WebSocket.RawData) => {
      const msg = parseRoomServerMessage(String(data));
      this.messages.push(msg ?? ({ t: 'error', message: `unparseable: ${String(data)}` } as RoomServerMessage));
      const last = this.messages[this.messages.length - 1];
      const idx = this.waiters.findIndex(w => w.pred(last));
      if (idx >= 0) {
        const [waiter] = this.waiters.splice(idx, 1);
        waiter.resolve(last);
      }
    });
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }

  send(msg: RoomClientMessage): void {
    this.ws.send(encodeRoomMessage(msg));
  }

  mark(): number {
    return this.messages.length;
  }

  since(mark: number): RoomServerMessage[] {
    return this.messages.slice(mark);
  }

  waitFor(pred: (m: RoomServerMessage) => boolean, timeoutMs = 10_000): Promise<RoomServerMessage> {
    const existing = this.messages.find(pred);
    if (existing) return Promise.resolve(existing);
    return this.waitForNext(pred, timeoutMs);
  }

  waitForAfter(mark: number, pred: (m: RoomServerMessage) => boolean, timeoutMs = 10_000): Promise<RoomServerMessage> {
    const existing = this.messages.slice(mark).find(pred);
    if (existing) return Promise.resolve(existing);
    return this.waitForNext(pred, timeoutMs);
  }

  private waitForNext(pred: (m: RoomServerMessage) => boolean, timeoutMs: number): Promise<RoomServerMessage> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w.resolve !== wrapped);
        reject(new Error('timeout waiting for next message'));
      }, timeoutMs);
      const wrapped = (m: RoomServerMessage) => {
        clearTimeout(timer);
        resolve(m);
      };
      this.waiters.push({ pred, resolve: wrapped });
    });
  }

  close(): void {
    this.ws.close();
  }
}

async function connectReader(projectId = PROJECT_ID): Promise<{ client: Client; welcome: RoomServerMessage }> {
  const client = new Client(BASE.replace(/^http/, 'ws') + `/room/${projectId}`);
  await client.open();
  client.send({ t: 'hello', token: 'dev:reader:viewer', projectId });
  const welcome = await client.waitFor(m => m.t === 'welcome');
  return { client, welcome };
}

async function roomInfo(projectId: string): Promise<{ rev: number; initialized: boolean }> {
  const client = new Client(BASE.replace(/^http/, 'ws') + `/room/${projectId}`);
  await client.open();
  client.send({ t: 'hello', token: 'dev:reader:viewer', projectId });
  const msg = await client.waitFor(m => m.t === 'welcome' || m.t === 'needInit');
  client.close();
  return msg.t === 'welcome' ? { rev: msg.rev, initialized: true } : { rev: 0, initialized: false };
}

function foldWelcome(welcome: RoomServerMessage): Project | null {
  if (welcome.t !== 'welcome') return null;
  let project = deserializeProject(welcome.project);
  for (const row of welcome.replay) project = applyOne(project, row.action);
  return project;
}

async function expectRejected(
  client: Client,
  actionId: string,
  action: Action,
  label: string,
  expectedReason?: string,
): Promise<void> {
  const mark = client.mark();
  client.send({ t: 'act', actionId, action });
  const rejected = await client.waitForAfter(mark, m => m.t === 'rejected' && m.actionId === actionId);
  // handleMessage pushes undoState right after the accept/reject path; waiting
  // for it lets us assert no broadcast arrived for this action.
  const undoState = await client.waitForAfter(mark, m => m.t === 'undoState');
  const broadcasts = client.since(mark).filter(m => m.t === 'remote');
  check(
    `${label} rejected without broadcast`,
    rejected.t === 'rejected'
      && (!expectedReason || rejected.reason === expectedReason)
      && undoState.t === 'undoState'
      && broadcasts.length === 0,
    { rejected, broadcasts },
  );
}

async function expectUndoProtected(
  client: Client,
  projectId: string,
  expectedRev: number,
  label: string,
): Promise<void> {
  const mark = client.mark();
  client.send({ t: 'undo' });
  const error = await client.waitForAfter(mark, m => m.t === 'error');
  const undoState = await client.waitForAfter(mark, m => m.t === 'undoState');
  // Ignore a peer's earlier accepted broadcast that may still be in flight when
  // the mark is taken; a refused undo must never broadcast a NEW rev.
  const broadcasts = client.since(mark).filter(m => m.t === 'remote' && m.rev > expectedRev);
  const info = await roomInfo(projectId);
  check(
    label,
    error.t === 'error'
      && error.message === UNDO_REPORT_LOCKED
      && undoState.t === 'undoState'
      && broadcasts.length === 0
      && info.rev === expectedRev,
    { error, broadcasts, info },
  );
}

async function main(): Promise<void> {
  if (!process.env.ROOM_URL && isLoopbackRoomsUrl(BASE)) {
    const ready = await ensureRoomsWorker({ port: PORT });
    if (!ready.ok) throw new Error(`room worker unavailable: ${ready.error}`);
  }
  const health = await fetch(`${BASE}/health`);
  if (!health.ok) throw new Error(`room worker unhealthy at ${BASE} (${health.status})`);

  const RM361_ACTIONS = [
    'START_DAILY_REPORT', 'SET_DAILY_REPORT_ACTUAL', 'SET_DAILY_REPORT_RESOURCE_ACTUAL',
    'REGENERATE_DAILY_REPORT', 'SET_PAY_SETTINGS', 'CAPTURE_REPORT_PAY',
    'SET_REPORT_PAY_OVERRIDE', 'CONFIRM_DAILY_REPORT', 'CORRECT_DAILY_REPORT',
  ] as const;
  check('all RM-361 actions are on the room allowlist',
    RM361_ACTIONS.every(type => isRoomActionAllowed(type)));

  const project = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  const startReport = snapshot(project, 'room-dr-1', '2026-12-15T07:15:00.000Z');
  const startAction: Action = { type: 'START_DAILY_REPORT', payload: { report: startReport } };

  const editor = new Client(WS_URL);
  await editor.open();
  editor.send({ t: 'hello', token: 'dev:alice:editor', projectId: PROJECT_ID });
  await editor.waitFor(m => m.t === 'needInit');
  editor.send({ t: 'init', project: serializeProject(project) });
  await editor.waitFor(m => m.t === 'welcome');

  const viewer = new Client(WS_URL);
  await viewer.open();
  viewer.send({ t: 'hello', token: 'dev:carol:viewer', projectId: PROJECT_ID });
  await viewer.waitFor(m => m.t === 'welcome');

  // --- viewer refusal for each RM-361 action --------------------------------
  const viewerStart: Action = {
    type: 'START_DAILY_REPORT',
    payload: { report: snapshot(project, 'room-viewer', '2026-12-15T07:20:00.000Z') },
  };
  await expectRejected(viewer, 'v-start', viewerStart, 'viewer START_DAILY_REPORT', 'view-only');
  await expectRejected(
    viewer,
    'v-actual',
    { type: 'SET_DAILY_REPORT_ACTUAL', payload: { reportId: 'room-dr-1', scope: 'day', field: 'wrap', value: '20:00', expectedRevision: 1 } },
    'viewer SET_DAILY_REPORT_ACTUAL',
    'view-only',
  );
  await expectRejected(
    viewer,
    'v-regenerate',
    { type: 'REGENERATE_DAILY_REPORT', payload: { reportId: 'room-dr-1', expectedReport: startReport, current: startReport, mode: 'keep' } },
    'viewer REGENERATE_DAILY_REPORT',
    'view-only',
  );
  const moreViewerWrites: Array<[string, Action]> = [
    ['v-resource', { type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL', payload: { reportId: 'room-dr-1', resourceKey: 'vehicles:van', field: 'status', value: 'used' } }],
    ['v-pay-settings', { type: 'SET_PAY_SETTINGS', payload: { profiles: [] } as any }],
    ['v-capture-pay', { type: 'CAPTURE_REPORT_PAY', payload: { reportId: 'room-dr-1', expectedRevision: 1 } }],
    ['v-pay-override', { type: 'SET_REPORT_PAY_OVERRIDE', payload: { reportId: 'room-dr-1', expectedRevision: 1, key: 'crew:s1', assignment: { profileId: 'crew' } } }],
    ['v-confirm', { type: 'CONFIRM_DAILY_REPORT', payload: { expectedReport: startReport, confirmedAt: '2026-12-15T07:30:00.000Z', acknowledged: true } }],
    ['v-correct', { type: 'CORRECT_DAILY_REPORT', payload: { expectedReport: startReport, reason: 'Fix wrap' } }],
  ];
  for (const [actionId, action] of moreViewerWrites) {
    await expectRejected(viewer, actionId, action, `viewer ${action.type}`, 'view-only');
  }
  check('viewer refusals left the room at rev 0', (await roomInfo(PROJECT_ID)).rev === 0);

  // --- accepted Start via the real Durable Object ---------------------------
  let mark = editor.mark();
  editor.send({ t: 'act', actionId: 'dr-start-1', action: startAction });
  const startRemote = await editor.waitForAfter(mark, m => m.t === 'remote' && m.actionId === 'dr-start-1');
  await viewer.waitFor(m => m.t === 'remote' && m.actionId === 'dr-start-1');
  check(
    'editor START_DAILY_REPORT accepted at rev 1 and broadcast',
    startRemote.t === 'remote' && startRemote.rev === 1 && startRemote.action.type === 'START_DAILY_REPORT',
    startRemote,
  );
  let folded = applyOne(project, startAction);
  check(
    'started report anchors production-day id on the live row',
    folded.dailyReports?.[0]?.id === 'room-dr-1'
      && folded.versions[0].rows.some(r => r.daybreakMeta?.productionDayId === 'room-dr-1'),
  );

  // --- duplicate Start is a no-op: rejected, no log/rev/broadcast -----------
  await expectRejected(
    editor,
    'dr-start-dup',
    {
      type: 'START_DAILY_REPORT',
      payload: { report: snapshot(project, 'room-dr-2', '2026-12-15T07:18:00.000Z') },
    },
    'duplicate START_DAILY_REPORT',
    'apply failed',
  );
  check('duplicate start did not bump head rev', (await roomInfo(PROJECT_ID)).rev === 1);

  // --- actual write with expectedRevision ------------------------------------
  const actualAction: Action = {
    type: 'SET_DAILY_REPORT_ACTUAL',
    payload: { reportId: 'room-dr-1', scope: 'day', field: 'wrap', value: '20:30', expectedRevision: 1 },
  };
  mark = editor.mark();
  editor.send({ t: 'act', actionId: 'dr-actual-1', action: actualAction });
  const actualRemote = await editor.waitForAfter(mark, m => m.t === 'remote' && m.actionId === 'dr-actual-1');
  await viewer.waitFor(m => m.t === 'remote' && m.actionId === 'dr-actual-1');
  check(
    'editor SET_DAILY_REPORT_ACTUAL accepted at rev 2',
    actualRemote.t === 'remote' && actualRemote.rev === 2,
    actualRemote,
  );
  folded = applyOne(folded, actualAction);
  check('accepted actual is folded into the report', folded.dailyReports?.[0]?.actuals.day?.wrap === '20:30');

  await expectRejected(
    editor,
    'dr-actual-stale',
    {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: 'room-dr-1', scope: 'day', field: 'wrap', value: '21:00', expectedRevision: 2 },
    },
    'stale SET_DAILY_REPORT_ACTUAL expectedRevision',
    'apply failed',
  );
  check('stale actual left head rev at 2', (await roomInfo(PROJECT_ID)).rev === 2);

  // --- shift the live plan through the room so Regenerate has a real delta --
  const built = buildDays(folded);
  const liveDay = built.days[0];
  const daybreakRowId = liveDay.daybreakRow?.id ?? '';
  const currentCall = liveDay.daybreakRow?.daybreakCallTime || '08:00';
  const shiftAction: Action = {
    type: 'UPDATE_ROW',
    payload: {
      versionId: built.version.id,
      rowId: daybreakRowId,
      updates: { daybreakCallTime: currentCall === '09:15' ? '09:30' : '09:15' },
    },
  };
  mark = editor.mark();
  editor.send({ t: 'act', actionId: 'dr-shift', action: shiftAction });
  const shiftRemote = await editor.waitForAfter(mark, m => m.t === 'remote' && m.actionId === 'dr-shift');
  await viewer.waitFor(m => m.t === 'remote' && m.actionId === 'dr-shift');
  check(
    'plan shift accepted at rev 3',
    shiftRemote.t === 'remote' && shiftRemote.rev === 3,
    shiftRemote,
  );
  folded = applyOne(folded, shiftAction);
  const prior = folded.dailyReports![0];
  const { history: _omitted, ...expectedNoHistory } = prior;
  const shiftedDay = buildDays(folded).days[0];
  const currentSnapshot = createDailyReport(folded, shiftedDay, {
    id: prior.id,
    createdAt: prior.createdAt,
    activeVersion: buildDays(folded).version,
    activeCalendarVersion: buildDays(folded).calendar,
  });
  const staleCurrentSnapshot = snapshot(project, prior.id, prior.createdAt);

  // Stale expectedReport (actor did not see the accepted actual? here a peer's
  // report state differs) — reducer no-op must be refused.
  await expectRejected(
    editor,
    'dr-regen-stale-report',
    {
      type: 'REGENERATE_DAILY_REPORT',
      payload: {
        reportId: prior.id,
        expectedReport: { ...expectedNoHistory, actuals: { day: { wrap: '19:00' } } },
        current: currentSnapshot,
        mode: 'keep',
      },
    },
    'stale REGENERATE_DAILY_REPORT expectedReport',
    'apply failed',
  );
  // Stale live snapshot (captured before the plan shift) — refused too.
  await expectRejected(
    editor,
    'dr-regen-stale-plan',
    {
      type: 'REGENERATE_DAILY_REPORT',
      payload: {
        reportId: prior.id,
        expectedReport: expectedNoHistory,
        current: staleCurrentSnapshot,
        mode: 'keep',
      },
    },
    'stale REGENERATE_DAILY_REPORT plan snapshot',
    'apply failed',
  );
  check('stale regenerations left head rev at 3', (await roomInfo(PROJECT_ID)).rev === 3);

  // Valid regenerate -> revision 2.
  const regenAction: Action = {
    type: 'REGENERATE_DAILY_REPORT',
    payload: { reportId: prior.id, expectedReport: expectedNoHistory, current: currentSnapshot, mode: 'keep' },
  };
  mark = editor.mark();
  editor.send({ t: 'act', actionId: 'dr-regen-1', action: regenAction });
  const regenRemote = await editor.waitForAfter(mark, m => m.t === 'remote' && m.actionId === 'dr-regen-1');
  await viewer.waitFor(m => m.t === 'remote' && m.actionId === 'dr-regen-1');
  check(
    'editor REGENERATE_DAILY_REPORT accepted at rev 4',
    regenRemote.t === 'remote' && regenRemote.rev === 4,
    regenRemote,
  );
  folded = applyOne(folded, regenAction);
  const regenerated = folded.dailyReports![0];
  check(
    'regenerated report keeps identity, bumps revision, carries actual + history',
    regenerated.id === prior.id
      && regenerated.createdAt === prior.createdAt
      && regenerated.revision === 2
      && regenerated.actuals.day?.wrap === '20:30'
      && regenerated.history?.length === 1
      && regenerated.history[0].revision === 1,
    regenerated,
  );

  // Replaying the same Regenerate is now stale — rejected, no rev bump.
  await expectRejected(
    editor,
    'dr-regen-dup',
    regenAction,
    'replayed REGENERATE_DAILY_REPORT',
    'apply failed',
  );
  // Actual captured before the regeneration bump is stale too.
  await expectRejected(
    editor,
    'dr-actual-old-rev',
    {
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: { reportId: prior.id, scope: 'day', field: 'call', value: '08:05', expectedRevision: 1 },
    },
    'stale expectedRevision after regeneration',
    'apply failed',
  );
  check('post-regeneration no-ops left head rev at 4', (await roomInfo(PROJECT_ID)).rev === 4);

  // --- room snapshot + replay match the actor's deterministic fold -----------
  const { client: reader, welcome } = await connectReader();
  const foldedWelcome = foldWelcome(welcome);
  const replayTypes = welcome.t === 'welcome' ? welcome.replay.map(r => r.action.type) : [];
  check(
    'fresh welcome is at rev 4 with only the 4 accepted actions',
    welcome.t === 'welcome'
      && welcome.rev === 4
      && replayTypes.join(',') === 'START_DAILY_REPORT,SET_DAILY_REPORT_ACTUAL,UPDATE_ROW,REGENERATE_DAILY_REPORT',
    replayTypes,
  );
  check(
    'welcome replay fold matches the actor dailyReports exactly',
    JSON.stringify(foldedWelcome?.dailyReports) === JSON.stringify(folded.dailyReports),
    foldedWelcome?.dailyReports,
  );

  // --- undo protection: confirmation/correction boundaries, batches, replay loss
  const sendAccepted = async (
    client: Client,
    actionId: string,
    action: Action,
    expectedRev: number,
  ): Promise<void> => {
    const markAt = client.mark();
    client.send({ t: 'act', actionId, action });
    const remote = await client.waitForAfter(markAt, m => m.t === 'remote' && m.actionId === actionId);
    check(
      `${actionId} accepted at rev ${expectedRev}`,
      remote.t === 'remote' && remote.rev === expectedRev,
      remote,
    );
  };

  // U1: confirmed/correction boundaries; safe undo inside a correction draft
  // and unrelated undo stay available; boundary rows remain replayable.
  const UNDO_ROOM = `${PROJECT_ID}-undo`;
  const UNDO_WS_URL = BASE.replace(/^http/, 'ws') + `/room/${UNDO_ROOM}`;
  const undoSeed = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  const undoAlice = new Client(UNDO_WS_URL);
  await undoAlice.open();
  undoAlice.send({ t: 'hello', token: 'dev:alice:editor', projectId: UNDO_ROOM });
  await undoAlice.waitFor(m => m.t === 'needInit');
  undoAlice.send({ t: 'init', project: serializeProject(undoSeed) });
  await undoAlice.waitFor(m => m.t === 'welcome');
  const undoBob = new Client(UNDO_WS_URL);
  await undoBob.open();
  undoBob.send({ t: 'hello', token: 'dev:bob:editor', projectId: UNDO_ROOM });
  await undoBob.waitFor(m => m.t === 'welcome');

  const undoStartAction: Action = {
    type: 'START_DAILY_REPORT',
    payload: { report: snapshot(undoSeed, 'undo-dr-1', '2026-12-15T07:15:00.000Z') },
  };
  await sendAccepted(undoAlice, 'u-start', undoStartAction, 1);
  let undoState = applyOne(undoSeed, undoStartAction);
  const undoWrapAction: Action = {
    type: 'SET_DAILY_REPORT_ACTUAL',
    payload: {
      reportId: 'undo-dr-1', scope: 'day', field: 'wrap', value: '20:30', expectedRevision: 1,
    },
  };
  await sendAccepted(undoAlice, 'u-wrap', undoWrapAction, 2);
  undoState = applyOne(undoState, undoWrapAction);
  const undoConfirmAction: Action = {
    type: 'CONFIRM_DAILY_REPORT',
    payload: {
      expectedReport: undoState.dailyReports![0],
      confirmedAt: '2026-12-15T18:00:00.000Z',
      acknowledged: true,
    },
  };
  await sendAccepted(undoBob, 'u-confirm', undoConfirmAction, 3);
  undoState = applyOne(undoState, undoConfirmAction);
  check('undo room: Bob confirmation accepted', undoState.dailyReports?.[0]?.status === 'confirmed');
  await expectUndoProtected(
    undoAlice,
    UNDO_ROOM,
    3,
    'Alice undo of a pre-confirmation edit is refused (peer confirmation protected)',
  );
  await expectUndoProtected(
    undoBob,
    UNDO_ROOM,
    3,
    'Bob undo of the confirmation itself is refused',
  );

  const undoCorrectAction: Action = {
    type: 'CORRECT_DAILY_REPORT',
    payload: { expectedReport: undoState.dailyReports![0], reason: 'Fix wrap' },
  };
  await sendAccepted(undoBob, 'u-correct', undoCorrectAction, 4);
  undoState = applyOne(undoState, undoCorrectAction);
  await expectUndoProtected(
    undoBob,
    UNDO_ROOM,
    4,
    'Bob undo of the correction itself is refused',
  );
  await expectUndoProtected(
    undoAlice,
    UNDO_ROOM,
    4,
    'Alice undo of an earlier edit is refused after the correction boundary',
  );

  const undoCallAction: Action = {
    type: 'SET_DAILY_REPORT_ACTUAL',
    payload: {
      reportId: 'undo-dr-1', scope: 'day', field: 'call', value: '08:10', expectedRevision: 2,
    },
  };
  await sendAccepted(undoBob, 'u-call', undoCallAction, 5);
  undoState = applyOne(undoState, undoCallAction);
  const safeUndoMark = undoBob.mark();
  undoBob.send({ t: 'undo' });
  const safeUndo = await undoBob.waitForAfter(safeUndoMark, m => m.t === 'remote' && m.rev === 6);
  const safeUndoState = safeUndo.t === 'remote' && safeUndo.action.type === 'LOAD'
    ? safeUndo.action.payload
    : null;
  const safeDraft = safeUndoState?.dailyReports?.[0];
  check(
    'undo inside an open correction draft is allowed and keeps the correction boundary',
    safeDraft?.status === 'draft'
      && safeDraft.revision === 2
      && safeDraft.correctionReason === 'Fix wrap'
      && safeDraft.history?.length === 1
      && safeDraft.history[0].status === 'confirmed'
      && safeDraft.actuals.day?.wrap === '20:30'
      && safeDraft.actuals.day?.call === undefined,
    safeDraft,
  );

  const unrelatedTitle: Action = {
    type: 'UPDATE_PROJECT',
    payload: { title: 'Unrelated undo title' },
  };
  await sendAccepted(undoAlice, 'u-title', unrelatedTitle, 7);
  const titleUndoMark = undoAlice.mark();
  undoAlice.send({ t: 'undo' });
  const titleUndo = await undoAlice.waitForAfter(titleUndoMark, m => m.t === 'remote' && m.rev === 8);
  const titleUndoState = titleUndo.t === 'remote' && titleUndo.action.type === 'LOAD'
    ? titleUndo.action.payload
    : null;
  check(
    'unrelated undo is preserved while a correction draft is protected',
    titleUndoState?.title === undoSeed.title
      && titleUndoState?.dailyReports?.[0]?.status === 'draft'
      && titleUndoState?.dailyReports?.[0]?.revision === 2
      && titleUndoState?.dailyReports?.[0]?.correctionReason === 'Fix wrap'
      && titleUndoState?.dailyReports?.[0]?.history?.[0]?.status === 'confirmed',
    { title: titleUndoState?.title, report: titleUndoState?.dailyReports?.[0] },
  );

  const { client: undoReader, welcome: undoWelcome } = await connectReader(UNDO_ROOM);
  const undoSnapshot = foldWelcome(undoWelcome);
  check(
    'protected undo refusals kept boundary rows replayable in the welcome snapshot',
    undoSnapshot?.dailyReports?.[0]?.status === 'draft'
      && undoSnapshot?.dailyReports?.[0]?.revision === 2
      && undoSnapshot?.dailyReports?.[0]?.correctionReason === 'Fix wrap'
      && undoSnapshot?.dailyReports?.[0]?.history?.[0]?.status === 'confirmed',
    undoSnapshot?.dailyReports?.[0],
  );
  undoAlice.close();
  undoBob.close();
  undoReader.close();

  // U2: a whole batch is protected when it contains confirmation or correction.
  const BATCH_ROOM = `${PROJECT_ID}-undo-batch`;
  const BATCH_WS_URL = BASE.replace(/^http/, 'ws') + `/room/${BATCH_ROOM}`;
  const batchSeed = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  const batchAlice = new Client(BATCH_WS_URL);
  await batchAlice.open();
  batchAlice.send({ t: 'hello', token: 'dev:alice:editor', projectId: BATCH_ROOM });
  await batchAlice.waitFor(m => m.t === 'needInit');
  batchAlice.send({ t: 'init', project: serializeProject(batchSeed) });
  await batchAlice.waitFor(m => m.t === 'welcome');

  const batchStartAction: Action = {
    type: 'START_DAILY_REPORT',
    payload: { report: snapshot(batchSeed, 'undo-batch-1', '2026-12-15T07:20:00.000Z') },
  };
  await sendAccepted(batchAlice, 'b-start', batchStartAction, 1);
  let batchState = applyOne(batchSeed, batchStartAction);
  await sendAccepted(batchAlice, 'b-confirm-open', { type: 'BATCH_START' }, 2);
  const batchConfirmAction: Action = {
    type: 'CONFIRM_DAILY_REPORT',
    payload: {
      expectedReport: batchState.dailyReports![0],
      confirmedAt: '2026-12-15T18:10:00.000Z',
      acknowledged: true,
    },
  };
  await sendAccepted(batchAlice, 'b-confirm', batchConfirmAction, 3);
  batchState = applyOne(batchState, batchConfirmAction);
  await sendAccepted(batchAlice, 'b-confirm-close', { type: 'BATCH_COMMIT' }, 4);
  await expectUndoProtected(
    batchAlice,
    BATCH_ROOM,
    4,
    'batch containing a confirmation cannot be undone',
  );

  await sendAccepted(batchAlice, 'b-correct-open', { type: 'BATCH_START' }, 5);
  const batchCorrectAction: Action = {
    type: 'CORRECT_DAILY_REPORT',
    payload: { expectedReport: batchState.dailyReports![0], reason: 'Batch correction' },
  };
  await sendAccepted(batchAlice, 'b-correct', batchCorrectAction, 6);
  batchState = applyOne(batchState, batchCorrectAction);
  const batchEditAction: Action = {
    type: 'SET_DAILY_REPORT_ACTUAL',
    payload: {
      reportId: 'undo-batch-1', scope: 'day', field: 'call', value: '08:15', expectedRevision: 2,
    },
  };
  await sendAccepted(batchAlice, 'b-correct-edit', batchEditAction, 7);
  batchState = applyOne(batchState, batchEditAction);
  await sendAccepted(batchAlice, 'b-correct-close', { type: 'BATCH_COMMIT' }, 8);
  await expectUndoProtected(
    batchAlice,
    BATCH_ROOM,
    8,
    'batch containing a correction cannot be undone',
  );
  const { client: batchReader, welcome: batchWelcome } = await connectReader(BATCH_ROOM);
  const batchSnapshot = foldWelcome(batchWelcome);
  check(
    'batch boundary refusals preserved the exact correction draft',
    JSON.stringify(batchSnapshot?.dailyReports) === JSON.stringify(batchState.dailyReports),
    batchSnapshot?.dailyReports,
  );
  batchAlice.close();
  batchReader.close();

  // U3: peer replay loss without any confirmed/correction boundary is refused.
  const DEP_ROOM = `${PROJECT_ID}-undo-dep`;
  const DEP_WS_URL = BASE.replace(/^http/, 'ws') + `/room/${DEP_ROOM}`;
  const depSeed = JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
  const depAlice = new Client(DEP_WS_URL);
  await depAlice.open();
  depAlice.send({ t: 'hello', token: 'dev:alice:editor', projectId: DEP_ROOM });
  await depAlice.waitFor(m => m.t === 'needInit');
  depAlice.send({ t: 'init', project: serializeProject(depSeed) });
  await depAlice.waitFor(m => m.t === 'welcome');
  const depBob = new Client(DEP_WS_URL);
  await depBob.open();
  depBob.send({ t: 'hello', token: 'dev:bob:editor', projectId: DEP_ROOM });
  await depBob.waitFor(m => m.t === 'welcome');

  const depStartAction: Action = {
    type: 'START_DAILY_REPORT',
    payload: { report: snapshot(depSeed, 'undo-dep-1', '2026-12-15T07:25:00.000Z') },
  };
  await sendAccepted(depAlice, 'd-start', depStartAction, 1);
  let depState = applyOne(depSeed, depStartAction);
  const depWrapAction: Action = {
    type: 'SET_DAILY_REPORT_ACTUAL',
    payload: {
      reportId: 'undo-dep-1', scope: 'day', field: 'wrap', value: '20:30', expectedRevision: 1,
    },
  };
  await sendAccepted(depAlice, 'd-wrap', depWrapAction, 2);
  depState = applyOne(depState, depWrapAction);
  const depBuilt = buildDays(depState);
  const depDay = depBuilt.days[0];
  const depRowId = depDay.daybreakRow?.id ?? '';
  const depCall = depDay.daybreakRow?.daybreakCallTime || '08:00';
  const depShiftAction: Action = {
    type: 'UPDATE_ROW',
    payload: {
      versionId: depBuilt.version.id,
      rowId: depRowId,
      updates: { daybreakCallTime: depCall === '09:15' ? '09:30' : '09:15' },
    },
  };
  await sendAccepted(depBob, 'd-shift', depShiftAction, 3);
  depState = applyOne(depState, depShiftAction);
  const depPrior = depState.dailyReports![0];
  const { history: _depHistory, ...depExpected } = depPrior;
  const depBuiltAfter = buildDays(depState);
  const depCurrent = createDailyReport(depState, depBuiltAfter.days[0], {
    id: depPrior.id,
    createdAt: depPrior.createdAt,
    activeVersion: depBuiltAfter.version,
    activeCalendarVersion: depBuiltAfter.calendar,
  });
  const depRegenAction: Action = {
    type: 'REGENERATE_DAILY_REPORT',
    payload: { reportId: depPrior.id, expectedReport: depExpected, current: depCurrent, mode: 'keep' },
  };
  await sendAccepted(depBob, 'd-regen', depRegenAction, 4);
  depState = applyOne(depState, depRegenAction);
  await expectUndoProtected(
    depAlice,
    DEP_ROOM,
    4,
    'undo of an earlier edit is refused when peer regeneration replay would be lost',
  );
  const { client: depReader, welcome: depWelcome } = await connectReader(DEP_ROOM);
  const depSnapshot = foldWelcome(depWelcome);
  check(
    'peer regeneration survived the refused replay-loss undo',
    JSON.stringify(depSnapshot?.dailyReports) === JSON.stringify(depState.dailyReports)
      && depSnapshot?.dailyReports?.[0]?.revision === 2
      && depSnapshot?.dailyReports?.[0]?.actuals.day?.wrap === '20:30',
    depSnapshot?.dailyReports,
  );
  depAlice.close();
  depBob.close();
  depReader.close();

  editor.close();
  viewer.close();
  reader.close();
  console.log(failures === 0 ? '\nDAILY REPORT ROOM PROBE PASSED' : `\nDAILY REPORT ROOM PROBE FAILED — ${failures} failure(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => {
  console.error('daily-report room probe crashed:', err);
  process.exit(1);
});
