/**
 * Agent bridge client — the app side of the local MCP WebSocket bridge.
 *
 * The app connects OUT to the helper process (`tools/mcp/lemon-mcp.mjs`) that
 * the AI client spawns; the helper only ever listens on 127.0.0.1. This module
 * owns the wire protocol and the method whitelist; the React glue lives in
 * `useAgentBridge.ts`.
 *
 * Security rules (see docs/API.md):
 * - Never `eval`: the helper can only call the whitelisted methods below.
 * - Never expose the OAuth token/session or the undo history (`getState`).
 * - Writes are refused while the project is read-only and for irreversible /
 *   history-resetting actions (LOAD, EMPTY_TRASH).
 */
import { ACTION_TYPES, type Action } from '../store/reducer';
import { collectElementRegistrations } from './elementRegistration';
import type {
  LemonAgentBridge,
  AgentBridgeAutoDaybreaksParams,
  AgentBridgeDeleteAllDaybreaksParams,
  AgentBridgeMoveRowsParams,
  AgentBridgeInsertRowParams,
  AgentBridgeReorderRowsParams,
  AgentBridgeSortRowsParams,
} from './debugBridge';
import type { AgentBridgeBudgetQuery } from './bridgeBudget';
import type { AgentBridgeDailyReportSelector } from './bridgeDailyReports';
import type { AgentBridgeUpdateDayParams } from './bridgeDayManager';
import type { ReportedScope } from './reportedDays';

export const AGENT_BRIDGE_URL = 'ws://127.0.0.1:3939/?role=app';
export const AGENT_BRIDGE_ENABLED_KEY = 'lemon_agent_bridge_enabled';
/** 24h suppression key for the first-use help modal (see lib/warnings.ts). */
export const AGENT_BRIDGE_HELP_SUPPRESS_KEY = 'lemon_schedule_agent_bridge_help';
export const AGENT_BRIDGE_MAX_ACTIONS = 500;
export const AGENT_BRIDGE_RECONNECT_MS = 2000;
export const AGENT_BRIDGE_PROTOCOL_VERSION = 1;

export type AgentBridgeStatus = 'off' | 'connecting' | 'connected' | 'error';

/** The bridge is a local developer feature for now (roadmap 145 ships it as a
 *  desktop app) — only offer it when the app itself runs on loopback, so
 *  visitors to the hosted site never see a dead menu item. */
export function isAgentBridgeAvailable(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

/** Actions the bridge refuses: LOAD replaces the project + clears history,
 *  EMPTY_TRASH is irreversible. Both stay UI-only. */
export const AGENT_BRIDGE_BLOCKED_ACTIONS = new Set(['LOAD', 'EMPTY_TRASH']);

export class AgentBridgeError extends Error {}

function asActionList(actions: unknown): Action[] {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new AgentBridgeError('Expected a non-empty array of actions.');
  }
  if (actions.length > AGENT_BRIDGE_MAX_ACTIONS) {
    throw new AgentBridgeError(`Too many actions (${actions.length}); max ${AGENT_BRIDGE_MAX_ACTIONS} per call.`);
  }
  for (const action of actions) {
    if (!action || typeof action !== 'object' || typeof (action as Action).type !== 'string') {
      throw new AgentBridgeError('Every action must be an object with a string .type.');
    }
    if (!ACTION_TYPES.has((action as Action).type)) {
      throw new AgentBridgeError(
        `Unknown action type '${(action as Action).type}'. Call get_schema for the full list.`,
      );
    }
    if (AGENT_BRIDGE_BLOCKED_ACTIONS.has((action as Action).type)) {
      throw new AgentBridgeError(`${(action as Action).type} is blocked over the agent bridge — ask the user to use the UI.`);
    }
  }
  return actions as Action[];
}

function assertWritable(bridge: LemonAgentBridge): void {
  const diagnostics = bridge.diagnostics();
  if (diagnostics.readOnly) {
    throw new AgentBridgeError('The project is read-only (offline cloud project); writes are refused.');
  }
  if (diagnostics.canEdit === false) {
    throw new AgentBridgeError('The project is view-only for this member; writes are refused.');
  }
}

/**
 * Validate + dispatch a batch. `atomic` (default) wraps it in one undo entry.
 * Refuses read-only projects (offline cloud) before mutating anything.
 */
export function applyActionsToBridge(
  bridge: LemonAgentBridge,
  actions: unknown,
  atomic = true,
): { applied: number; elementsRegistered?: number } {
  const list = asActionList(actions);
  assertWritable(bridge);
  // Mirror the UI's entity-dropdown flow: new scene element values become
  // Element Manager entries automatically (cast excluded — ID-keyed).
  const registrations = collectElementRegistrations(bridge.getProject(), list).map((r) => ({
    type: 'ADD_ELEMENT' as const,
    payload: r,
  }));
  if (atomic) bridge.dispatch({ type: 'BATCH_START' });
  try {
    for (const action of registrations) bridge.dispatch(action);
    for (const action of list) bridge.dispatch(action);
  } finally {
    if (atomic) bridge.dispatch({ type: 'BATCH_COMMIT' });
  }
  return registrations.length > 0
    ? { applied: list.length, elementsRegistered: registrations.length }
    : { applied: list.length };
}

/**
 * Whitelisted request handler. Unknown methods are rejected; reads return the
 * bridge's deep clones, writes funnel through the one mutation path.
 */
export function createAgentBridgeRequestHandler(
  bridge: LemonAgentBridge,
): (method: string, params?: unknown) => Promise<unknown> {
  return async (method, params) => {
    switch (method) {
      case 'getProject':
        return bridge.getProject();
      case 'getProjectList':
        return bridge.getProjectList();
      case 'getCurrentProjectId':
        return bridge.getCurrentProjectId();
      case 'getVersion':
        return bridge.getVersion((params as { versionId?: string } | undefined)?.versionId ?? null);
      case 'getRows':
        return bridge.getRows((params as { versionId?: string } | undefined)?.versionId ?? null);
      case 'getSceneValues':
        return bridge.getSceneValues();
      case 'getSceneScript':
        return bridge.getSceneScript((params as { sceneNumber?: string } | undefined)?.sceneNumber ?? '');
      case 'getCalendarVersion':
        return bridge.getCalendarVersion();
      case 'getDays':
        return bridge.getDays((params as { versionId?: string } | undefined)?.versionId ?? null);
      case 'getDay':
        return bridge.getDay((params ?? {}) as Parameters<LemonAgentBridge['getDay']>[0]);
      case 'getViolations':
        return bridge.getViolations((params as { versionId?: string } | undefined)?.versionId ?? null);
      case 'getElementStats':
        return bridge.getElementStats((params as { category?: string } | undefined)?.category ?? '');
      case 'getBudget':
        return bridge.getBudget((params ?? null) as AgentBridgeBudgetQuery | null);
      case 'costReportSummary':
        return bridge.costReportSummary((params ?? undefined) as Parameters<LemonAgentBridge['costReportSummary']>[0]);
      case 'overtimeSummary':
        return bridge.overtimeSummary((params ?? undefined) as Parameters<LemonAgentBridge['overtimeSummary']>[0]);
      case 'listDailyReports':
        return bridge.listDailyReports();
      case 'getDailyReport':
        return bridge.getDailyReport((params ?? null) as (AgentBridgeDailyReportSelector & { includeHistory?: boolean }) | null);
      case 'getReportedDays': {
        const p = (params ?? {}) as { scope?: ReportedScope; page?: { offset?: number; limit?: number } };
        return bridge.getReportedDays(p.scope ?? null, p.page ?? null);
      }
      case 'updateDay': {
        assertWritable(bridge);
        return bridge.updateDay((params ?? null) as AgentBridgeUpdateDayParams | null);
      }
      case 'startDailyReport': {
        assertWritable(bridge);
        return bridge.startDailyReport((params ?? null) as Parameters<LemonAgentBridge['startDailyReport']>[0]);
      }
      case 'regenerateDailyReport': {
        assertWritable(bridge);
        return bridge.regenerateDailyReport((params ?? {}) as Parameters<LemonAgentBridge['regenerateDailyReport']>[0]);
      }
      case 'confirmDailyReport': {
        assertWritable(bridge);
        return bridge.confirmDailyReport((params ?? {}) as Parameters<LemonAgentBridge['confirmDailyReport']>[0]);
      }
      case 'correctDailyReport': {
        assertWritable(bridge);
        return bridge.correctDailyReport((params ?? {}) as Parameters<LemonAgentBridge['correctDailyReport']>[0]);
      }
      case 'auditScript':
        return bridge.auditScript();
      case 'repairScript':
        assertWritable(bridge);
        return bridge.repairScript();
      case 'historyDepth':
        return bridge.historyDepth();
      case 'diagnostics':
        return bridge.diagnostics();
      case 'getLabState':
        return bridge.getLabState();
      case 'getLabSurfaces':
        return bridge.getLabSurfaces();
      case 'showLabSurface':
        return bridge.showLabSurface((params ?? {}) as Parameters<LemonAgentBridge['showLabSurface']>[0]);
      case 'auditLabSurfaces':
        return bridge.auditLabSurfaces((params ?? {}) as Parameters<LemonAgentBridge['auditLabSurfaces']>[0]);
      case 'applyActions': {
        const p = (params ?? {}) as { actions?: unknown; atomic?: boolean };
        return applyActionsToBridge(bridge, p.actions, p.atomic !== false);
      }
      case 'makeScene':
        return bridge.makeBlankScene((params as { partial?: Record<string, unknown> } | undefined)?.partial);
      case 'getReportRegistry':
        return bridge.getReportRegistry();
      case 'searchHelp':
        return await bridge.searchHelp((params ?? {}) as { query?: string; tab?: string; limit?: number });
      case 'getReportDesign':
        return bridge.getReportDesign((params as { reportId?: string } | undefined)?.reportId ?? '');
      case 'makeReportBlock':
        return bridge.makeReportBlock((params ?? {}) as Parameters<LemonAgentBridge['makeReportBlock']>[0]);
      case 'autoDaybreaks':
        assertWritable(bridge);
        return bridge.autoDaybreaks((params ?? {}) as AgentBridgeAutoDaybreaksParams);
      case 'deleteAllDaybreaks':
        assertWritable(bridge);
        return bridge.deleteAllDaybreaks((params ?? {}) as AgentBridgeDeleteAllDaybreaksParams);
      case 'moveRows':
        assertWritable(bridge);
        return bridge.moveRows((params ?? {}) as AgentBridgeMoveRowsParams);
      case 'insertRow':
        assertWritable(bridge);
        return bridge.insertRow((params ?? {}) as AgentBridgeInsertRowParams);
      case 'reorderRows':
        assertWritable(bridge);
        return bridge.reorderRows((params ?? {}) as AgentBridgeReorderRowsParams);
      case 'sortRows':
        assertWritable(bridge);
        return bridge.sortRows((params ?? {}) as AgentBridgeSortRowsParams);
      case 'undo':
        assertWritable(bridge);
        bridge.undo();
        return { ok: true };
      case 'redo':
        assertWritable(bridge);
        bridge.redo();
        return { ok: true };
      default:
        throw new AgentBridgeError(`Unknown bridge method '${method}'.`);
    }
  };
}

export interface BridgeRequestMessage {
  v: 1;
  id: number;
  method: string;
  params?: unknown;
}

interface BridgeResponseMessage {
  v: 1;
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

/**
 * Wire protocol: one JSON request/response per frame. Malformed frames are
 * ignored (never crash the app); handler errors come back as `ok:false`.
 */
export function createAgentBridgeProtocol(
  handle: (method: string, params?: unknown) => Promise<unknown>,
  send: (message: BridgeResponseMessage) => void,
): (raw: unknown) => Promise<void> {
  return async (raw) => {
    if (typeof raw !== 'string') return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const req = msg as Partial<BridgeRequestMessage> | null;
    if (
      !req ||
      req.v !== AGENT_BRIDGE_PROTOCOL_VERSION ||
      typeof req.id !== 'number' ||
      typeof req.method !== 'string'
    ) {
      return;
    }
    try {
      const result = await handle(req.method, req.params);
      send({ v: 1, id: req.id, ok: true, result: result === undefined ? null : result });
    } catch (err) {
      send({ v: 1, id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  };
}

/** ISO hello frame sent on connect so the helper can report which project is open. */
export function buildAgentBridgeHello(bridge: LemonAgentBridge) {
  const project = bridge.getProject();
  return {
    v: 1 as const,
    type: 'hello' as const,
    role: 'app' as const,
    appVersion: bridge.version,
    projectId: bridge.getCurrentProjectId(),
    projectTitle: project?.title ?? null,
    readOnly: bridge.diagnostics().readOnly,
  };
}
