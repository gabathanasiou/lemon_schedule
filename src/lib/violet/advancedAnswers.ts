/** Batch D answer handlers (RM-506/507/508): budget/report drafts, isolated
 * what-if simulations and the bounded duplicate-schedule workflow. */
import type { Project } from '../../types';
import type { CardAction } from './cards';
import type { DateResolution } from './dates';
import { resolveTime } from './dates';
import type { ElementReference } from './references';
import type { VioletEditRequest } from './plans';
import type { VioletReply, VioletScope } from './types';
import { prepareBudgetDraft } from './budgetDrafts';
import { prepareCallSheetChecklist, prepareDepartmentReportDraft } from './reportDrafts';
import { simulateScenario } from './simulations';
import { scenesByNumber, scenesForElement } from './queries';
import { snapshotSchedule } from './project';
import type { VioletSelection } from './selection';

export interface AdvancedAnswerHost {
  currentScope(): { scope: VioletScope; project: Project | null };
  syncSelection(): VioletSelection;
  getLastDayDate(): string | undefined;
  resolveDateRef(raw: string, options?: { remember?: boolean; thatDay?: string }): DateResolution;
  resolveQueryElement(phrase: string): ElementReference | VioletReply;
  isVioletReply(value: unknown): value is VioletReply;
  answer(text: string, extra?: Partial<VioletReply>): VioletReply;
  unavailable(text: string, extra?: Partial<VioletReply>): VioletReply;
  invalid(text: string, extra?: Partial<VioletReply>): VioletReply;
  issueNavigate(label: string, target: string): CardAction;
  issueOpenCallSheet(label: string, date: string): CardAction;
  issueSimulateReview(label: string, request: VioletEditRequest): CardAction;
  getSceneReferenceIds(ref: string): string[];
  editGate(scope: VioletScope, project: Project | null): string | null;
  proposeEditRequest(request: VioletEditRequest): VioletReply;
  rememberDay(date: string): void;
  nextRequestToken(prefix: string): string;
  nowMs(): number;
}

export function handleBudgetDraft(host: AdvancedAnswerHost, slots: Record<string, string>): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to prepare a budget formula draft.');
  const result = prepareBudgetDraft(project, slots.quantity || '', slots.rate || '');
  if ('message' in result) {
    return host.unavailable(`${result.message} Nothing was changed.`, result.details ? { details: result.details } : {});
  }
  const draft = result.draft;
  const actions = draft.handoffs.map(handoff => host.issueNavigate(handoff.label, handoff.target));
  return host.answer(draft.summary, {
    source: `Budget › ${draft.versionName} · formula draft`,
    details: [...draft.working, ...draft.notes],
    card: {
      kind: 'record',
      title: draft.title,
      facts: draft.facts,
      notes: draft.notes,
      ...(draft.warnings.length ? { warnings: draft.warnings } : {}),
      actions,
    },
  });
}

export function handleCallSheetChecklist(host: AdvancedAnswerHost, rawDate?: string): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to check a day call sheet.');
  let dateRef = (rawDate || '').trim();
  if (!dateRef) {
    const selection = host.syncSelection();
    if (selection.dayDate) dateRef = 'the selected day';
    else if (host.getLastDayDate()) dateRef = 'that day';
  }
  if (!dateRef) return host.invalid('Which day should the call sheet checklist use? Give a day such as Day 2 or a date.');
  const resolved = host.resolveDateRef(dateRef);
  if (resolved.kind !== 'resolved') {
    return host.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day should the call sheet checklist use?');
  }
  const result = prepareCallSheetChecklist(project, resolved.date);
  if ('message' in result) return host.unavailable(result.message);
  const checklist = result.result;
  host.rememberDay(resolved.date);
  const actions = checklist.handoffs
    .map(handoff => handoff.callSheetDate
      ? host.issueOpenCallSheet(handoff.label, handoff.callSheetDate)
      : handoff.target ? host.issueNavigate(handoff.label, handoff.target) : null)
    .filter((action): action is CardAction => !!action);
  return host.answer(checklist.summary, {
    source: `Production › Day Manager › ${checklist.dayLabel} · call sheet checklist`,
    details: checklist.notes,
    card: {
      kind: 'checklist',
      title: checklist.title,
      items: checklist.items,
      notes: checklist.notes,
      ...(checklist.warnings.length ? { warnings: checklist.warnings } : {}),
      actions,
    },
  });
}

export function handleDepartmentReportDraft(host: AdvancedAnswerHost, department: string): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to prepare a department report draft.');
  const result = prepareDepartmentReportDraft(project, department || '');
  if ('message' in result) {
    return host.unavailable(`${result.message} Nothing was changed.`, result.details ? { details: result.details } : {});
  }
  const draft = result.result;
  const actions = draft.handoffs
    .map(handoff => handoff.target ? host.issueNavigate(handoff.label, handoff.target) : null)
    .filter((action): action is CardAction => !!action);
  return host.answer(draft.summary, {
    source: `Reports › Draft › ${draft.department}`,
    details: draft.notes,
    card: {
      kind: 'record',
      title: draft.title,
      facts: draft.facts,
      notes: draft.notes,
      ...(draft.warnings.length ? { warnings: draft.warnings } : {}),
      actions,
    },
  });
}

export function handleSimulation(
  host: AdvancedAnswerHost,
  intent: 'simulate.moveScene' | 'simulate.moveSelected' | 'simulate.setCall' | 'simulate.budgetGlobal',
  slots: Record<string, string>,
): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to run a what-if simulation.');
  let request: VioletEditRequest;
  if (intent === 'simulate.moveScene') {
    const resolved = host.resolveDateRef(slots.date || '');
    if (resolved.kind !== 'resolved') return host.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day should the scene move to?');
    const matches = scenesByNumber(project, slots.number || '');
    request = {
      kind: 'scene.move',
      sceneNumber: matches.length === 1 ? String(matches[0].sceneNumber ?? slots.number ?? '') : (slots.number || ''),
      ...(matches.length === 1 ? { sceneId: matches[0].id } : {}),
      date: resolved.date,
    };
  } else if (intent === 'simulate.moveSelected') {
    const resolved = host.resolveDateRef(slots.date || '');
    if (resolved.kind !== 'resolved') return host.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day should those scenes move to?');
    const sceneIds = host.getSceneReferenceIds(slots.ref || 'selected');
    if (!sceneIds.length) return host.unavailable('No scenes are selected or listed yet. Select scene strips or ask for scenes first, then retry the simulation.');
    request = { kind: 'scene.moveSelected', sceneIds, date: resolved.date };
  } else if (intent === 'simulate.setCall') {
    const resolved = host.resolveDateRef(slots.date || '');
    if (resolved.kind !== 'resolved') return host.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day should the call-time scenario use?');
    const time = resolveTime(slots.time || '');
    if (time.kind !== 'resolved') {
      return host.invalid(time.kind === 'invalid' ? time.message : 'That time is ambiguous; use a 24-hour time such as 07:30 or add AM/PM.');
    }
    request = { kind: 'day.setCall', date: resolved.date, time: time.time };
  } else {
    if (!project.budget) return host.unavailable('This project has no budget to simulate.');
    const symbol = (slots.symbol || '').trim();
    const rawValue = (slots.value || '').trim().replace(/%$/, '');
    const value = Number(rawValue);
    if (!symbol) return host.unavailable('Name a project budget global to simulate.');
    if (!Number.isFinite(value)) return host.invalid('Give a finite number for the budget global scenario.');
    const global = (project.budget.globals || []).find(item =>
      !item.system && item.symbol.trim().toLowerCase() === symbol.toLowerCase());
    if (!global) {
      const available = (project.budget.globals || []).filter(item => !item.system).map(item => item.symbol);
      return host.unavailable(`No project budget global named “${symbol}”.`, {
        details: available.length ? [`Project globals: ${available.join(', ')}`] : ['No project budget globals are defined.'],
      });
    }
    request = { kind: 'budget.setGlobal', globalId: global.id, symbol: global.symbol, value };
  }
  const simulated = simulateScenario(project, request);
  if ('message' in simulated) {
    return host.unavailable(`${simulated.message} Nothing was changed.`, simulated.details ? { details: simulated.details } : {});
  }
  const view = simulated.simulation;
  const { scope } = host.currentScope();
  const gate = host.editGate(scope, project);
  const reviewLabel = view.kind === 'move' ? 'Review move' : view.kind === 'call' ? 'Review call change' : 'Review budget global';
  const actions: CardAction[] = gate ? [] : [host.issueSimulateReview(reviewLabel, view.reviewRequest)];
  const notes = [
    ...view.notes,
    ...view.missingEffects.filter(line => !view.notes.includes(line)),
    ...(gate ? [`Live review unavailable: ${gate}`] : []),
  ];
  return host.answer(view.summary, {
    source: view.source,
    details: [
      ...view.details,
      ...(view.warningsAdded.length ? [`New warnings: ${view.warningsAdded.join('; ')}`] : []),
      ...(view.warningsResolved.length ? [`Resolved warnings: ${view.warningsResolved.join('; ')}`] : []),
      ...view.missingEffects,
    ],
    card: {
      kind: 'collection',
      title: view.title,
      table: {
        columns: [
          { key: 'area', label: 'Area', width: 220 },
          { key: 'before', label: 'Before', width: 240 },
          { key: 'after', label: 'After', width: 240 },
        ],
        rows: view.rows.map(row => ({ id: row.id, cells: { area: row.area, before: row.before, after: row.after } })),
        total: view.rows.length,
        offset: 0,
        empty: 'No differences were produced.',
      },
      notes,
      ...(view.warningsAdded.length ? { warnings: view.warningsAdded.map(message => `New warning: ${message}`) } : {}),
      ...(actions.length ? { actions } : {}),
    },
  });
}

function nextCopyVersionName(project: Project, sourceName: string): string {
  const existing = new Set(project.versions.map(version => version.name.trim().toLowerCase()));
  const base = `${sourceName.trim()} (copy)`;
  if (!existing.has(base.toLowerCase())) return base;
  let n = 2;
  while (existing.has(`${sourceName.trim()} (copy ${n})`.toLowerCase())) n += 1;
  return `${sourceName.trim()} (copy ${n})`;
}

export function handleDuplicateSchedule(host: AdvancedAnswerHost, slots: Record<string, string>): VioletReply {
  const { scope, project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to duplicate a schedule.');
  const gate = host.editGate(scope, project);
  if (gate) return host.unavailable(`${gate} Nothing was changed.`);
  const resolved = host.resolveDateRef(slots.date || '');
  if (resolved.kind !== 'resolved') {
    return host.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day should the resolved scenes move to on the copy?');
  }
  const raw = (slots.scenes || '').trim();
  if (!raw) return host.invalid('Name scenes to move on the copy, or select scene strips first.');
  let sceneIds: string[] = [];
  if (/^selected(?:\s+scenes?)?$/i.test(raw)) {
    sceneIds = host.syncSelection().sceneIds || [];
    if (!sceneIds.length) return host.unavailable('No scenes are selected. Select scene strips first, then retry.');
  } else {
    const castMatch = /^(cast(?:\s+members?)?\s+.+?)(?:'s)?\s+scenes?$/i.exec(raw) || /^(.+?)'s\s+scenes?$/i.exec(raw);
    if (castMatch) {
      const phrase = castMatch[1].trim();
      const ref = host.resolveQueryElement(phrase);
      if (host.isVioletReply(ref)) return ref;
      const snap = snapshotSchedule(project);
      sceneIds = scenesForElement(project, snap, ref).map(info => info.scene.id);
      if (!sceneIds.length) return host.unavailable(`No scenes feature ${ref.label}.`);
    } else {
      const body = raw.replace(/^scenes?\s+/i, '').trim();
      if (!body) return host.invalid('Give scene numbers, such as scenes 2 and 3.');
      // Reject malformed/incomplete lists instead of dropping empty segments.
      const segments = body.split(/\s*(?:,|&|\band\b)\s*/i).map(segment => segment.trim());
      if (segments.some(segment => !segment)) {
        return host.invalid('That scene list is incomplete. Give scene numbers separated by commas or “and”, such as scenes 2 and 3.');
      }
      const tokens = segments.map(token => token.replace(/^#/, '').trim()).filter(Boolean);
      if (!tokens.length) return host.invalid('Give scene numbers, such as scenes 2 and 3.');
      if (tokens.some(token => !/^[A-Za-z0-9.-]+$/.test(token))) {
        return host.invalid('Each item in the scene list must be one scene number or label.');
      }
      const seenTokens = new Set<string>();
      const seen = new Set<string>();
      for (const token of tokens) {
        if (/^\d+$/.test(token) && seenTokens.has(token)) {
          return host.invalid(`Scene ${token} is listed more than once; list each scene once.`);
        }
        seenTokens.add(token);
        const matches = scenesByNumber(project, token);
        if (matches.length === 0) return host.invalid(`No scene is numbered ${token}.`);
        if (matches.length > 1) {
          return host.unavailable(`More than one scene is numbered ${token}. I will not guess which one to move on the copy.`);
        }
        if (!seen.has(matches[0].id)) { seen.add(matches[0].id); sceneIds.push(matches[0].id); }
      }
    }
  }
  const snap = snapshotSchedule(project);
  const sourceVersion = project.versions.find(version => version.id === (snap.versionId || project.activeVersionId))
    || project.versions[0];
  if (!sourceVersion) return host.unavailable('This project has no schedule version to duplicate.');
  const token = host.nextRequestToken('dup');
  const request: VioletEditRequest = {
    kind: 'duplicateSchedule',
    token,
    at: host.nowMs(),
    sourceVersionId: sourceVersion.id,
    newVersionId: `violet-${token}`,
    name: nextCopyVersionName(project, sourceVersion.name),
    sceneIds,
    targetDate: resolved.date,
  };
  return host.proposeEditRequest(request);
}
