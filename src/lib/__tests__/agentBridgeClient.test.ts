import { describe, it, expect, vi } from 'vitest';
import type { LemonAgentBridge } from '../debugBridge';
import {
  AGENT_BRIDGE_MAX_ACTIONS,
  createAgentBridgeProtocol,
  createAgentBridgeRequestHandler,
  applyActionsToBridge,
} from '../agentBridgeClient';
import type { Action } from '../../store/reducer';

function fakeBridge(overrides: Partial<LemonAgentBridge> = {}) {
  const dispatch = vi.fn();
  const undo = vi.fn();
  const redo = vi.fn();
  const bridge = {
    version: '1.0.0',
    help: () => [],
    isInstalled: () => true,
    getState: () => ({}) as never,
    getProject: () => ({ title: 'Test' }) as never,
    getProjectList: () => [],
    getCurrentProjectId: () => 'p1',
    getVersion: () => null,
    getCalendarVersion: () => null,
    getRows: () => ({ rows: [], sections: [] }) as never,
    getSceneValues: () => ({ columns: [], rows: [] }),
    getSceneScript: () => null,
    diagnostics: () => ({ readOnly: false }) as never,
    decodeProject: () => ({}) as never,
    auditScript: () => ({}) as never,
    repairScript: () => ({}) as never,
    dispatch,
    undo,
    redo,
    pastCount: () => 0,
    futureCount: () => 0,
    batch: (fn: () => void) => fn(),
    onAction: () => () => {},
    makeBlankScene: () => ({ id: 'scene-1' }) as never,
    makeBlankProject: () => ({}) as never,
    newId: () => 'x',
    ...overrides,
  } as unknown as LemonAgentBridge;
  return { bridge, dispatch, undo, redo };
}

describe('applyActionsToBridge', () => {
  it('wraps an atomic batch in one undo entry', () => {
    const { bridge, dispatch } = fakeBridge();
    const result = applyActionsToBridge(bridge, [
      { type: 'UPDATE_ROW', payload: {} },
      { type: 'UNDO' },
    ] as Action[]);
    expect(result).toEqual({ applied: 2 });
    expect(dispatch.mock.calls.map((c) => c[0].type)).toEqual(['BATCH_START', 'UPDATE_ROW', 'UNDO', 'BATCH_COMMIT']);
  });

  it('can skip the batch wrapper', () => {
    const { bridge, dispatch } = fakeBridge();
    applyActionsToBridge(bridge, [{ type: 'UNDO' }] as Action[], false);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('refuses LOAD / EMPTY_TRASH and unknown types before mutating', () => {
    const { bridge, dispatch } = fakeBridge();
    expect(() => applyActionsToBridge(bridge, [{ type: 'LOAD', payload: {} }] as Action[])).toThrow(/blocked/);
    expect(() => applyActionsToBridge(bridge, [{ type: 'EMPTY_TRASH' }] as Action[])).toThrow(/blocked/);
    expect(() => applyActionsToBridge(bridge, [{ type: 'NOT_REAL' }] as unknown as Action[])).toThrow(/Unknown action type/);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('refuses read-only projects', () => {
    const { bridge, dispatch } = fakeBridge({ diagnostics: () => ({ readOnly: true }) as never });
    expect(() => applyActionsToBridge(bridge, [{ type: 'UNDO' }] as Action[])).toThrow(/read-only/);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('refuses writes for view-only shared projects across apply/undo/redo', async () => {
    const { bridge, dispatch, undo, redo } = fakeBridge({
      diagnostics: () => ({ readOnly: false, canEdit: false }) as never,
    });
    expect(() => applyActionsToBridge(bridge, [{ type: 'UNDO' }] as Action[])).toThrow(/view-only/);
    expect(dispatch).not.toHaveBeenCalled();
    const handle = createAgentBridgeRequestHandler(bridge);
    await expect(handle('undo')).rejects.toThrow(/view-only/);
    await expect(handle('redo')).rejects.toThrow(/view-only/);
    await expect(handle('repairScript')).rejects.toThrow(/view-only/);
    expect(undo).not.toHaveBeenCalled();
    expect(redo).not.toHaveBeenCalled();
  });

  it('caps batch size', () => {
    const { bridge } = fakeBridge();
    const actions = Array.from({ length: AGENT_BRIDGE_MAX_ACTIONS + 1 }, () => ({ type: 'UNDO' })) as Action[];
    expect(() => applyActionsToBridge(bridge, actions)).toThrow(/Too many actions/);
  });

  it('auto-registers new scene element values as Element Manager entries', () => {
    const { bridge, dispatch } = fakeBridge({
      getProject: () =>
        ({ title: 'T', breakdownElements: { props: [{ id: 'GUN', name: 'GUN' }] }, customCategories: [] }) as never,
    });
    const result = applyActionsToBridge(bridge, [
      { type: 'UPDATE_SCENE', payload: { id: 's1', props: 'GUN, STATUE', wardrobe: 'RUBBER SOLES' } },
    ] as Action[]);
    expect(result).toEqual({ applied: 1, elementsRegistered: 2 });
    const types = dispatch.mock.calls.map((c) => c[0].type);
    expect(types).toEqual(['BATCH_START', 'ADD_ELEMENT', 'ADD_ELEMENT', 'UPDATE_SCENE', 'BATCH_COMMIT']);
    const adds = dispatch.mock.calls.map((c) => c[0]).filter((a) => a.type === 'ADD_ELEMENT');
    expect(adds.map((a) => a.payload.element.name).sort()).toEqual(['RUBBER SOLES', 'STATUE']);
  });
});

describe('createAgentBridgeRequestHandler', () => {
  it('routes whitelisted reads and writes', async () => {
    const { bridge, undo } = fakeBridge();
    const handle = createAgentBridgeRequestHandler(bridge);
    expect(await handle('getCurrentProjectId')).toBe('p1');
    expect(await handle('undo')).toEqual({ ok: true });
    expect(undo).toHaveBeenCalledTimes(1);
    expect(await handle('applyActions', { actions: [{ type: 'UNDO' }], atomic: false })).toEqual({ applied: 1 });
  });

  it('routes searchHelp through the shared bridge method', async () => {
    const searchHelp = vi.fn().mockResolvedValue([{ title: 'Add line below', modal: 'Budget', tab: 'Sheet' }]);
    const { bridge } = fakeBridge({ searchHelp } as never);
    const handle = createAgentBridgeRequestHandler(bridge);
    const params = { query: 'add line below', tab: 'budget', limit: 3 };
    await expect(handle('searchHelp', params)).resolves.toEqual([{ title: 'Add line below', modal: 'Budget', tab: 'Sheet' }]);
    expect(searchHelp).toHaveBeenCalledWith(params);
  });

  it('passes the scene number through getSceneScript', async () => {
    const getSceneScript = vi.fn(() => ({ sceneNumber: '23A' }) as never);
    const { bridge } = fakeBridge({ getSceneScript });
    const handle = createAgentBridgeRequestHandler(bridge);
    expect(await handle('getSceneScript', { sceneNumber: '23A' })).toEqual({ sceneNumber: '23A' });
    expect(getSceneScript).toHaveBeenCalledWith('23A');
  });

  it('rejects unknown methods', async () => {
    const { bridge } = fakeBridge();
    const handle = createAgentBridgeRequestHandler(bridge);
    await expect(handle('eval')).rejects.toThrow(/Unknown bridge method/);
  });

  it('routes schedule ops and refuses them on read-only projects', async () => {
    const moveRows = vi.fn(() => ({ applied: true, versionId: 'v1', rowCount: 3 }));
    const { bridge } = fakeBridge({ moveRows });
    const handle = createAgentBridgeRequestHandler(bridge);
    await expect(handle('moveRows', { rowIds: ['a'], toContainer: 'boneyard' }))
      .resolves.toEqual({ applied: true, versionId: 'v1', rowCount: 3 });
    expect(moveRows).toHaveBeenCalledWith({ rowIds: ['a'], toContainer: 'boneyard' });

    const readOnly = fakeBridge({ diagnostics: () => ({ readOnly: true }) as never });
    const roHandle = createAgentBridgeRequestHandler(readOnly.bridge);
    await expect(roHandle('deleteAllDaybreaks', {})).rejects.toThrow(/read-only/);
    await expect(roHandle('sortRows', { criteria: [{ key: 'set' }] })).rejects.toThrow(/read-only/);
  });
});

describe('createAgentBridgeRequestHandler — budget / daily report / day manager', () => {
  it('routes the new read methods without requiring edit permission', async () => {
    const getBudget = vi.fn((q: unknown) => ({ query: q }) as never);
    const costReportSummary = vi.fn((q: unknown) => ({ cost: q }) as never);
    const overtimeSummary = vi.fn((q: unknown) => ({ ot: q }) as never);
    const listDailyReports = vi.fn(() => ({ reports: [] }) as never);
    const getDailyReport = vi.fn((q: unknown) => ({ view: q }) as never);
    const getReportedDays = vi.fn((scope: unknown, page: unknown) => ({ scope, page }) as never);
    const { bridge } = fakeBridge({
      diagnostics: () => ({ readOnly: true, canEdit: false }) as never,
      getBudget,
      costReportSummary,
      overtimeSummary,
      listDailyReports,
      getDailyReport,
      getReportedDays,
    });
    const handle = createAgentBridgeRequestHandler(bridge);
    await expect(handle('getBudget', { detail: 'lines', lineLimit: 10 })).resolves.toEqual({ query: { detail: 'lines', lineLimit: 10 } });
    expect(getBudget).toHaveBeenCalledWith({ detail: 'lines', lineLimit: 10 });
    await expect(handle('costReportSummary', { asOf: '2026-09-01', offset: 0, limit: 200 })).resolves.toEqual({ cost: { asOf: '2026-09-01', offset: 0, limit: 200 } });
    await expect(handle('overtimeSummary', { dayNumber: 2 })).resolves.toEqual({ ot: { dayNumber: 2 } });
    await expect(handle('listDailyReports')).resolves.toEqual({ reports: [] });
    await expect(handle('getDailyReport', { reportId: 'r1', includeHistory: true })).resolves.toEqual({ view: { reportId: 'r1', includeHistory: true } });
    await expect(handle('getReportedDays', { scope: { from: '2026-09-01' }, page: { limit: 10 } }))
      .resolves.toEqual({ scope: { from: '2026-09-01' }, page: { limit: 10 } });
    expect(getReportedDays).toHaveBeenCalledWith({ from: '2026-09-01' }, { limit: 10 });
  });

  it('refuses the new task-shaped writes on read-only and view-only projects', async () => {
    for (const diagnostics of [{ readOnly: true }, { readOnly: false, canEdit: false }]) {
      const updateDay = vi.fn();
      const startDailyReport = vi.fn();
      const regenerateDailyReport = vi.fn();
      const confirmDailyReport = vi.fn();
      const correctDailyReport = vi.fn();
      const { bridge } = fakeBridge({
        diagnostics: () => diagnostics as never,
        updateDay,
        startDailyReport,
        regenerateDailyReport,
        confirmDailyReport,
        correctDailyReport,
      });
      const handle = createAgentBridgeRequestHandler(bridge);
      await expect(handle('updateDay', { chronoDay: 1, callTime: '08:00' })).rejects.toThrow(/read-only|view-only/);
      await expect(handle('startDailyReport', { chronoDay: 1 })).rejects.toThrow(/read-only|view-only/);
      await expect(handle('regenerateDailyReport', { reportId: 'r1', mode: 'keep' })).rejects.toThrow(/read-only|view-only/);
      await expect(handle('confirmDailyReport', { reportId: 'r1', acknowledged: true })).rejects.toThrow(/read-only|view-only/);
      await expect(handle('correctDailyReport', { reportId: 'r1', reason: 'fix' })).rejects.toThrow(/read-only|view-only/);
      expect(updateDay).not.toHaveBeenCalled();
      expect(startDailyReport).not.toHaveBeenCalled();
      expect(regenerateDailyReport).not.toHaveBeenCalled();
      expect(confirmDailyReport).not.toHaveBeenCalled();
      expect(correctDailyReport).not.toHaveBeenCalled();
    }
  });

  it('routes the new task-shaped writes when editable', async () => {
    const startDailyReport = vi.fn((p: unknown) => ({ started: p }) as never);
    const confirmDailyReport = vi.fn((p: unknown) => ({ confirmed: p }) as never);
    const updateDay = vi.fn((p: unknown) => ({ day: p }) as never);
    const { bridge } = fakeBridge({ startDailyReport, confirmDailyReport, updateDay });
    const handle = createAgentBridgeRequestHandler(bridge);
    await expect(handle('startDailyReport', { chronoDay: 1 })).resolves.toEqual({ started: { chronoDay: 1 } });
    await expect(handle('confirmDailyReport', { reportId: 'r1', acknowledged: true })).resolves.toEqual({ confirmed: { reportId: 'r1', acknowledged: true } });
    await expect(handle('updateDay', { chronoDay: 1, meta: { note: 'x' } })).resolves.toEqual({ day: { chronoDay: 1, meta: { note: 'x' } } });
  });
});

describe('createAgentBridgeProtocol', () => {
  it('answers requests, ignores junk, reports handler errors', async () => {
    const sent: unknown[] = [];
    const protocol = createAgentBridgeProtocol(
      async (method) => {
        if (method === 'boom') throw new Error('nope');
        return { method };
      },
      (message) => sent.push(message),
    );
    await protocol(JSON.stringify({ v: 1, id: 1, method: 'getProject' }));
    await protocol('{ not json');
    await protocol(JSON.stringify({ v: 2, id: 9, method: 'getProject' }));
    await protocol(JSON.stringify({ v: 1, id: 2, method: 'boom' }));
    expect(sent).toEqual([
      { v: 1, id: 1, ok: true, result: { method: 'getProject' } },
      { v: 1, id: 2, ok: false, error: 'nope' },
    ]);
  });
});
