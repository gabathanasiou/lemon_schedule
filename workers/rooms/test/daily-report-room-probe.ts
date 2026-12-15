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

async function main(): Promise<void> {
  if (!process.env.ROOM_URL && isLoopbackRoomsUrl(BASE)) {
    const ready = await ensureRoomsWorker({ port: PORT });
    if (!ready.ok) throw new Error(`room worker unavailable: ${ready.error}`);
  }
  const health = await fetch(`${BASE}/health`);
  if (!health.ok) throw new Error(`room worker unhealthy at ${BASE} (${health.status})`);

  check('RM-361 actions are on the room allowlist',
    isRoomActionAllowed('START_DAILY_REPORT')
    && isRoomActionAllowed('SET_DAILY_REPORT_ACTUAL')
    && isRoomActionAllowed('REGENERATE_DAILY_REPORT'));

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
