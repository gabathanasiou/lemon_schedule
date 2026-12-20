/** Isolated read-only what-if scenarios (RM-507).
 *
 * A scenario runs one reviewed pure operation on a cloned project (the same
 * reducer action a live plan would dispatch) and returns a labelled diff.
 * Nothing touches the live project, versions, history, persistence or
 * presence; Review asks the session for a fresh live preview. */
import type { Project } from '../../types';
import { reducer, type Action } from '../../store/reducer';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import { formatMoneyExact, formatNumber } from './calculate';
import { buildPlan, type VioletEditRequest } from './plans';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { formatDateKey } from './dates';
import { sceneLabel } from '../a11yLabels';

export interface SimulationRow {
  id: string;
  area: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface SimulationView {
  kind: 'move' | 'call' | 'budgetGlobal';
  title: string;
  summary: string;
  rows: SimulationRow[];
  warningsAdded: string[];
  warningsResolved: string[];
  missingEffects: string[];
  notes: string[];
  details: string[];
  source: string;
  reviewRequest: VioletEditRequest;
}

export type SimulationResult =
  | { ok: true; simulation: SimulationView }
  | { ok: false; message: string; details?: string[] };

function cloneProject(project: Project): Project {
  if (typeof structuredClone === 'function') return structuredClone(project);
  return JSON.parse(JSON.stringify(project)) as Project;
}

/** Apply one ordinary Action to an isolated copy; the caller's project is never touched. */
export function applyActionIsolated(project: Project, action: Action): Project {
  const cloned = cloneProject(project);
  let state = { past: [], present: cloned, future: [], _batchDepth: 0 } as never;
  state = reducer(state, action) as never;
  return (state as unknown as { present: Project }).present;
}

function displayWrap(wrap: string | undefined): string {
  return wrap ? displayTime(wrap) : 'Missing';
}

function castText(day: ReturnType<typeof findDay>): string {
  if (!day || !day.cast.length) return 'None';
  return day.cast.map(entry => `${entry.boardId ? `${entry.boardId}. ` : ''}${entry.name}`).join(', ');
}

function castCallsText(day: ReturnType<typeof findDay>): string {
  if (!day || !day.cast.length) return 'None';
  return day.cast.map(entry => `${entry.name} @ ${entry.firstCallTime ? displayTime(entry.firstCallTime) : 'Missing'}`).join('; ');
}

function sceneCallsText(day: ReturnType<typeof findDay>): string {
  if (!day || !day.scenes.length) return 'None';
  return day.scenes.map(entry =>
    `${entry.scene ? sceneLabel(entry.scene) : entry.row.id} @ ${displayTime(entry.callTime)}`).join('; ');
}

function sceneListText(day: ReturnType<typeof findDay>): string {
  if (!day || !day.scenes.length) return 'None';
  return day.scenes.map(entry => entry.scene ? sceneLabel(entry.scene) : entry.row.id).join('; ');
}

function warningsText(day: ReturnType<typeof findDay>): string {
  if (!day || !day.violations.length) return 'None';
  return day.violations.map(violation => violation.message).join('; ');
}

function affectedDates(project: Project, request: VioletEditRequest): string[] {
  const snap = snapshotSchedule(project);
  if (request.kind === 'day.setCall') return [request.date];
  if (request.kind === 'scene.move') {
    const scene = (project.scenes || []).find(item =>
      String(item.sceneNumber ?? '').trim().toLowerCase() === request.sceneNumber.trim().toLowerCase());
    const source = scene ? snap.days.find(day => day.scenes.some(entry => entry.scene?.id === scene.id)) : undefined;
    return [...new Set([source?.date, request.date].filter((date): date is string => !!date))].sort();
  }
  if (request.kind === 'scene.moveSelected') {
    const dates = new Set<string>([request.date]);
    for (const sceneId of request.sceneIds) {
      const source = snap.days.find(day => day.scenes.some(entry => entry.scene?.id === sceneId));
      if (source?.date) dates.add(source.date);
    }
    return [...dates].sort();
  }
  return [];
}

function dayRows(date: string, project: Project, after: Project): { rows: SimulationRow[]; newWarnings: string[]; resolvedWarnings: string[] } {
  const beforeDay = findDay(snapshotSchedule(project), date);
  const afterDay = findDay(snapshotSchedule(after), date);
  const label = beforeDay || afterDay ? dayHeading((beforeDay || afterDay)!) : formatDateKey(date);
  const add = (area: string, before: string, afterValue: string): SimulationRow => ({
    id: `${date}:${area}`,
    area: `${label} · ${area}`,
    before,
    after: afterValue,
    changed: before !== afterValue,
  });
  const beforeWarnings = new Set((beforeDay?.violations || []).map(v => v.message));
  const afterWarnings = new Set((afterDay?.violations || []).map(v => v.message));
  return {
    rows: [
      add('call', displayTime(beforeDay?.callTime || '08:00'), displayTime(afterDay?.callTime || '08:00')),
      add('wrap', displayWrap(beforeDay?.wrap), displayWrap(afterDay?.wrap)),
      add('scenes', sceneListText(beforeDay), sceneListText(afterDay)),
      add('cast', castText(beforeDay), castText(afterDay)),
      add('calls', castCallsText(beforeDay), castCallsText(afterDay)),
      add('scene calls', sceneCallsText(beforeDay), sceneCallsText(afterDay)),
      add('warnings', warningsText(beforeDay), warningsText(afterDay)),
    ],
    newWarnings: [...afterWarnings].filter(message => !beforeWarnings.has(message)).map(message => `${label}: ${message}`),
    resolvedWarnings: [...beforeWarnings].filter(message => !afterWarnings.has(message)).map(message => `${label}: ${message}`),
  };
}

function budgetGlobalSimulation(project: Project, request: VioletEditRequest, action: Action): SimulationResult {
  if (request.kind !== 'budget.setGlobal') return { ok: false, message: 'Not a budget global scenario.' };
  const beforeModel = computeBudget(project);
  const afterProject = applyActionIsolated(project, action);
  const afterModel = computeBudget(afterProject);
  if (!beforeModel || !afterModel) return { ok: false, message: 'This project has no budget version to simulate.' };
  const collectErrors = (model: NonNullable<ReturnType<typeof computeBudget>>): string[] => {
    const out = model.errors.map(error => error.message);
    for (const [key, message] of Object.entries(model.globalErrors || {})) out.push(`${key}: ${message}`);
    for (const line of flatBudgetLines(model)) {
      for (const message of line.errors) out.push(`${line.line.description || 'Line'}: ${message}`);
    }
    return [...new Set(out)];
  };
  const beforeErrors = collectErrors(beforeModel);
  const afterErrors = collectErrors(afterModel);
  const beforeGlobal = (project.budget?.globals || []).find(global => global.id === request.globalId);
  const afterGlobal = (afterProject.budget?.globals || []).find(global => global.id === request.globalId);
  const symbol = (afterGlobal?.symbol || beforeGlobal?.symbol || request.symbol).trim();
  const money = (cents: number) => formatMoneyExact(cents, afterModel.settings);
  const rows: SimulationRow[] = [
    {
      id: 'global', area: `Global ${symbol}`,
      before: formatNumber(beforeModel.globals[symbol.toUpperCase()] ?? beforeGlobal?.value ?? 0),
      after: formatNumber(afterModel.globals[symbol.toUpperCase()] ?? afterGlobal?.value ?? request.value),
      changed: true,
    },
    {
      id: 'net', area: 'Net estimate',
      before: money(beforeModel.totals.netTotalCents),
      after: money(afterModel.totals.netTotalCents),
      changed: beforeModel.totals.netTotalCents !== afterModel.totals.netTotalCents,
    },
    {
      id: 'gross', area: 'Gross estimate',
      before: money(beforeModel.totals.grossTotalCents),
      after: money(afterModel.totals.grossTotalCents),
      changed: beforeModel.totals.grossTotalCents !== afterModel.totals.grossTotalCents,
    },
    {
      id: 'formulaErrors', area: 'Formula errors',
      before: `${beforeModel.formulaErrorCount} line${beforeModel.formulaErrorCount === 1 ? '' : 's'}`,
      after: `${afterModel.formulaErrorCount} line${afterModel.formulaErrorCount === 1 ? '' : 's'}`,
      changed: beforeModel.formulaErrorCount !== afterModel.formulaErrorCount,
    },
  ];
  return {
    ok: true,
    simulation: {
      kind: 'budgetGlobal',
      title: `What-if simulation · budget global ${symbol}`,
      summary: `Simulated ${symbol}: ${rows[0].before} → ${rows[0].after}; net estimate ${rows[1].before} → ${rows[1].after}. Read-only — Review opens a fresh live proposal.`,
      rows,
      warningsAdded: afterErrors.filter(message => !beforeErrors.includes(message)),
      warningsResolved: beforeErrors.filter(message => !afterErrors.includes(message)),
      missingEffects: [
        'Expenses, approvals and payments are not simulated.',
        'Schedule rows, Daily Reports and exports are not simulated.',
      ],
      notes: [
        'Simulation only: the project, budget globals, versions, undo history, persistence and presence are unchanged.',
        'Budget version must be unlocked to confirm a live global change; locked versions are refused on Review.',
      ],
      details: [
        `Global: ${symbol} = ${rows[0].before} → ${rows[0].after}`,
        `Net estimate: ${rows[1].before} → ${rows[1].after}`,
      ],
      source: `Simulation · read-only · ${beforeModel.version.name}`,
      reviewRequest: request,
    },
  };
}

/** Run one read-only scenario on an isolated clone; never dispatches. */
export function simulateScenario(project: Project, request: VioletEditRequest): SimulationResult {
  const planned = buildPlan(request, project);
  if ('message' in planned) return { ok: false, message: planned.message, details: planned.details };
  const plan = planned.plan;
  if (request.kind === 'budget.setGlobal') return budgetGlobalSimulation(project, plan.request, plan.action);
  if (request.kind !== 'day.setCall' && request.kind !== 'scene.move' && request.kind !== 'scene.moveSelected') {
    return { ok: false, message: 'Only move, call-time and budget-global scenarios are supported.' };
  }
  const after = applyActionIsolated(project, plan.action);
  const dates = affectedDates(project, plan.request);
  const rows: SimulationRow[] = [];
  const warningsAdded: string[] = [];
  const warningsResolved: string[] = [];
  for (const date of dates) {
    const day = dayRows(date, project, after);
    rows.push(...day.rows);
    warningsAdded.push(...day.newWarnings);
    warningsResolved.push(...day.resolvedWarnings);
  }
  const kind = request.kind === 'day.setCall' ? 'call' : 'move';
  const missingEffects = kind === 'move'
    ? [
        'Crew calls, budget quantities/Daily Reports and undo history are not simulated.',
        'Presence and persistence are untouched.',
      ]
    : [
        'Budget quantities, Daily Reports and undo history are not simulated.',
        'Rule warnings come from configured project rules only.',
        'Presence and persistence are untouched.',
      ];
  return {
    ok: true,
    simulation: {
      kind,
      title: `What-if simulation · ${plan.summary.replace(/\?$/, '')}`,
      summary: `Read-only simulation: ${plan.summary.replace(/\?$/, '')}. Nothing was changed; Review opens a fresh live proposal.`,
      rows,
      warningsAdded,
      warningsResolved,
      missingEffects,
      notes: [
        'Simulation only: the project, versions, undo history, persistence and presence are unchanged.',
        ...missingEffects,
      ],
      details: rows.filter(row => row.changed).map(row => `${row.area}: ${row.before} → ${row.after}`),
      source: `Simulation · read-only · ${snapshotSchedule(project).versionName}`,
      reviewRequest: plan.request,
    },
  };
}
