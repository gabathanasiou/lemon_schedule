import { describe, it, expect, vi } from 'vitest';
import { TOOL_DEFS, callTool } from '../../../tools/mcp/tools.mjs';

function fakeCtx(connected = true) {
  const callApp = vi.fn(async (method: string, params?: unknown) => ({ method, params }));
  return {
    ctx: {
      callApp,
      isAppConnected: () => connected,
      appInfo: () => ({ projectTitle: 'T' }),
    },
    callApp,
  };
}

function tool(name: string) {
  return TOOL_DEFS.find((t: { name: string }) => t.name === name);
}

describe('MCP tool surface — budget / daily report / day manager', () => {
  it('defines the new tools with unique names, descriptions and strict object schemas', () => {
    const names = TOOL_DEFS.map((t: { name: string }) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [
      'get_budget', 'get_cost_report', 'get_overtime',
      'list_daily_reports', 'get_daily_report', 'get_reported_days',
      'update_day', 'start_daily_report', 'regenerate_daily_report', 'confirm_daily_report', 'correct_daily_report',
    ]) {
      const def = tool(name);
      expect(def, name).toBeTruthy();
      expect(def.description.length).toBeGreaterThan(40);
      expect(def.inputSchema.type).toBe('object');
      expect(def.inputSchema.additionalProperties).toBe(false);
    }
  });

  it('get_budget passes a validated query and rejects incoherent args', async () => {
    const { ctx, callApp } = fakeCtx();
    await callTool('get_budget', {}, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getBudget', { detail: 'summary' });

    await callTool('get_budget', {
      detail: 'lines', categoryId: 'c1', lineOffset: 5, lineLimit: 25, includeLibrary: true,
    }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getBudget', {
      detail: 'lines', categoryId: 'c1', lineOffset: 5, lineLimit: 25, includeLibrary: true,
    });

    await callTool('get_budget', { includeExpenses: true, expenseLimit: 10 }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getBudget', {
      detail: 'summary', includeExpenses: true, expenseOffset: 0, expenseLimit: 10,
    });

    await expect(callTool('get_budget', { categoryId: 'c1' }, ctx)).rejects.toThrow(/require detail:'lines'/);
    await expect(callTool('get_budget', { detail: 'lines', lineLimit: 501 }, ctx)).rejects.toThrow(/between 1 and 500/);
    await expect(callTool('get_budget', { detail: 'bogus' }, ctx)).rejects.toThrow(/must be 'summary' or 'lines'/);
    await expect(callTool('get_budget', { expenseLimit: 5 }, ctx)).rejects.toThrow(/require includeExpenses:true/);
  });

  it('get_cost_report and get_overtime validate and route', async () => {
    const { ctx, callApp } = fakeCtx();
    await callTool('get_cost_report', { asOf: '2026-09-01', from: '2026-09-01', to: '2026-09-30' }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('costReportSummary', {
      offset: 0, limit: 200, asOf: '2026-09-01', from: '2026-09-01', to: '2026-09-30',
    });
    await expect(callTool('get_cost_report', { limit: 501 }, ctx)).rejects.toThrow(/between 1 and 500/);
    await expect(callTool('get_cost_report', { offset: -1 }, ctx)).rejects.toThrow(/between 0 and/);

    await callTool('get_overtime', { dayNumber: 3 }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('overtimeSummary', { dayNumber: 3 });
    await expect(callTool('get_overtime', { dayNumber: 0 }, ctx)).rejects.toThrow(/between 1 and/);
  });

  it('daily report reads validate their selectors and shape the wire params', async () => {
    const { ctx, callApp } = fakeCtx();
    await callTool('list_daily_reports', {}, ctx);
    expect(callApp).toHaveBeenLastCalledWith('listDailyReports');

    await expect(callTool('get_daily_report', {}, ctx)).rejects.toThrow(/needs one of reportId/);
    await callTool('get_daily_report', { reportId: 'r1', includeHistory: true }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getDailyReport', { reportId: 'r1', includeHistory: true });
    await callTool('get_daily_report', { chronoDay: 2 }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getDailyReport', { chronoDay: 2 });

    await callTool('get_reported_days', { from: '2026-09-01', includeDrafts: true, limit: 10 }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('getReportedDays', {
      scope: { from: '2026-09-01', includeDrafts: true },
      page: { offset: 0, limit: 10 },
    });
    await expect(callTool('get_reported_days', { revision: 2 }, ctx)).rejects.toThrow(/revision requires reportId/);
    await expect(callTool('get_reported_days', { limit: 400 }, ctx)).rejects.toThrow(/between 1 and 365/);
  });

  it('task-shaped writes validate and route (app remains the write gate)', async () => {
    const { ctx, callApp } = fakeCtx();
    await expect(callTool('update_day', {}, ctx)).rejects.toThrow(/needs one of sectionIndex/);
    await expect(callTool('update_day', { chronoDay: 1 }, ctx)).rejects.toThrow(/at least one of callTime or meta/);
    await callTool('update_day', { chronoDay: 1, callTime: '07:30', meta: { note: 'x', locationId: null } }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('updateDay', {
      chronoDay: 1, callTime: '07:30', meta: { note: 'x', locationId: null },
    });

    await expect(callTool('start_daily_report', {}, ctx)).rejects.toThrow(/needs one of sectionIndex/);
    await callTool('start_daily_report', { sectionIndex: 1 }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('startDailyReport', { sectionIndex: 1 });

    await expect(callTool('regenerate_daily_report', { reportId: 'r1', mode: 'other' }, ctx)).rejects.toThrow(/mode 'keep' or 'fresh'/);
    await callTool('regenerate_daily_report', { reportId: 'r1', mode: 'keep' }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('regenerateDailyReport', { reportId: 'r1', mode: 'keep' });

    await expect(callTool('confirm_daily_report', { reportId: 'r1' }, ctx)).rejects.toThrow(/acknowledged: true/);
    await callTool('confirm_daily_report', { reportId: 'r1', acknowledged: true }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('confirmDailyReport', { reportId: 'r1', acknowledged: true });
    await callTool('confirm_daily_report', { reportId: 'r1', acknowledged: true, confirmedAt: '2026-12-20T18:30:00.000Z' }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('confirmDailyReport', {
      reportId: 'r1', acknowledged: true, confirmedAt: '2026-12-20T18:30:00.000Z',
    });

    await expect(callTool('correct_daily_report', { reportId: 'r1', reason: '  ' }, ctx)).rejects.toThrow(/non-empty string/);
    await callTool('correct_daily_report', { reportId: 'r1', reason: 'fix wrap' }, ctx);
    expect(callApp).toHaveBeenLastCalledWith('correctDailyReport', { reportId: 'r1', reason: 'fix wrap' });
  });

  it('requires a connected app for the new tools', async () => {
    const { ctx } = fakeCtx(false);
    await expect(callTool('get_budget', {}, ctx)).rejects.toThrow(/not connected/);
    await expect(callTool('list_daily_reports', {}, ctx)).rejects.toThrow(/not connected/);
    await expect(callTool('update_day', { chronoDay: 1, callTime: '08:00' }, ctx)).rejects.toThrow(/not connected/);
  });
});
