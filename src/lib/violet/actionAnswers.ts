/** Batch C answer handlers extracted from VioletSession (RM-503/505 repair):
 * workspace selection/filter/clear/ack feedback, capabilities, cleanup checks
 * and draft handoffs. Everything here reads live host state; nothing dispatches. */
import type { Project } from '../../types';
import type { AppPlace } from '../appNav';
import type { CardAction } from './cards';
import { capabilitiesForScope, enabledCapabilityExamples, VIOLET_LEVEL_LABELS } from './capabilities';
import { duplicateIdentities, unusedElements, type VioletDraftView } from './drafts';
import type { DateResolution } from './dates';
import { formatDateKey } from './dates';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { sceneLabel } from '../a11yLabels';
import type { VioletSelection } from './selection';
import {
  clearVioletSceneFilter, countSceneRowsForFilter, getVioletWorkspaceSnapshot, requestVioletSceneSelection,
  selectSceneRows, setVioletSceneFilter, summarizeHiddenScenes,
} from './workspace';
import type { VioletReply, VioletScope } from './types';

export interface ActionAnswerHost {
  currentScope(): { scope: VioletScope; project: Project | null };
  answer(text: string, extra?: Partial<VioletReply>): VioletReply;
  unavailable(text: string, extra?: Partial<VioletReply>): VioletReply;
  invalid(text: string, extra?: Partial<VioletReply>): VioletReply;
  reply(reply: VioletReply): VioletReply;
  syncSelection(): VioletSelection;
  getLastSceneResult(): { ids: string[]; label: string } | undefined;
  resolveDateRef(raw: string): DateResolution;
  rememberDay(date: string): void;
  answerNoDay(project: Project, date: string): VioletReply;
  dayActions(date: string): CardAction[];
  hasInFlightEdits(): boolean;
  getHeldRowIds(): ReadonlySet<string> | undefined;
  navigate(place: AppPlace): void;
  issueNavigate(label: string, target: string): CardAction;
  issueClearWorkspace(label: string, target: 'selection' | 'filter' | 'all'): CardAction;
  getPendingSelectionRequestId(): string | null;
  setPendingSelectionRequestId(id: string | null): void;
  getLastWorkspaceAckKey(): string | null;
  setLastWorkspaceAckKey(key: string): void;
}

export function answerDraftHandoff(host: ActionAnswerHost, draft: VioletDraftView, extraWarnings: string[] = []): VioletReply {
  const { scope } = host.currentScope();
  const warnings = [
    ...extraWarnings,
    ...draft.warnings,
    ...(scope.shared && scope.canEdit ? ['Shared-project edits stay disabled (RM-490); the owning editor will enforce its own guard.'] : []),
  ];
  const actions: CardAction[] = draft.handoff
    ? [host.issueNavigate(draft.handoff.label, draft.handoff.target)]
    : [];
  return host.answer(draft.summary, {
    source: `Draft › ${draft.title}`,
    card: {
      kind: 'record',
      title: draft.title,
      facts: draft.fields.map(field => ({ id: field.id, label: field.label, value: field.value })),
      notes: ['In-memory draft only; nothing has been created, saved or posted.'],
      ...(warnings.length ? { warnings } : {}),
      ...(actions.length ? { actions } : {}),
    },
  });
}

export function answerCleanup(host: ActionAnswerHost): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to check duplicates and unused elements.');
  const duplicates = duplicateIdentities(project);
  const unused = unusedElements(project);
  const rows = [
    ...duplicates.map(row => ({
      id: row.id,
      cells: {
        kind: `Duplicate ${row.kind.toLowerCase()}`,
        category: row.categoryLabel,
        target: row.value,
        detail: row.members,
      },
    })),
    ...unused.map(row => ({
      id: row.id,
      cells: {
        kind: 'Unused element',
        category: row.categoryLabel,
        target: row.label,
        detail: `Board ID ${row.boardId} · no scene, day, budget or link reference`,
      },
    })),
  ];
  const text = rows.length
    ? `${duplicates.length} duplicate identit${duplicates.length === 1 ? 'y' : 'ies'} and ${unused.length} unused element${unused.length === 1 ? '' : 's'} found.`
    : 'No duplicate identities or unused elements were found.';
  return host.answer(text, {
    source: `Breakdown › Cleanup check › ${project.title || 'project'}`,
    details: [
      `${duplicates.length} duplicate identit${duplicates.length === 1 ? 'y' : 'ies'}; ${unused.length} unused element${unused.length === 1 ? '' : 's'}.`,
      'Read-only check: merges and removals stay in the Element Manager with its own confirmation.',
    ],
    card: {
      kind: 'collection',
      title: 'Duplicate and unused element check',
      table: {
        columns: [
          { key: 'kind', label: 'Check', width: 150 },
          { key: 'category', label: 'Category', width: 120 },
          { key: 'target', label: 'Element / identity', width: 210 },
          { key: 'detail', label: 'Details', width: 280 },
        ],
        rows, total: rows.length, offset: 0, empty: 'No duplicate identities or unused elements were found.',
      },
      notes: ['Read-only check; destructive merges and removals are owned by the Element Manager workflow.'],
      actions: [host.issueNavigate('Open Element Manager', 'element manager')],
    },
  });
}

export function answerCapabilities(host: ActionAnswerHost, scope: VioletScope): VioletReply {
  const entries = capabilitiesForScope(scope);
  const canEditHere = !scope.shared && !scope.readOnly && scope.canEdit;
  const text = canEditHere
    ? 'I answer from the open project, open allowed views, prepare editable drafts and preview guarded local changes. Every action has an explicit level.'
    : scope.shared
      ? 'I can answer, open allowed views and prepare handoffs. Shared-project edits stay disabled until the multiplayer safety checks ship.'
      : 'I can answer, open allowed views and prepare handoffs. Direct edits stay disabled on this read-only project.';
  const items = entries.map(entry => {
    const cap = entry.capability;
    const status = entry.enabled
      ? ''
      : cap.handoffOnly ? 'Handled by its owning editor. ' : `Unavailable: ${entry.reason || 'disabled'} `;
    return {
      id: cap.id,
      label: `${VIOLET_LEVEL_LABELS[cap.level]} — ${cap.label}`,
      detail: `${status}${cap.description} Example: ${cap.examples[0]}`,
      ok: entry.enabled || !!cap.handoffOnly,
    };
  });
  const notes = [
    'Level 0 reads never change data; level 1 changes only the current view; level 2 prepares a draft or handoff; level 3 previews and verifies one local change; level 4 stays in its dedicated workflow.',
    ...(scope.shared ? ['Shared-project edits remain blocked by RM-490.'] : []),
    ...(!scope.shared && (scope.readOnly || !scope.canEdit) ? ['This project is read-only or view-only; edit actions are hidden/disabled.'] : []),
  ];
  return host.answer(text, {
    source: 'Violet capabilities',
    card: { kind: 'checklist', title: 'Capabilities and action levels', items, notes },
    examples: enabledCapabilityExamples(scope, 20),
  });
}

export function selectLastScenes(host: ActionAnswerHost): VioletReply {
  const { project, scope } = host.currentScope();
  if (!project) return host.unavailable('Open a project to select scenes.');
  const last = host.getLastSceneResult();
  if (!last || last.ids.length === 0) {
    return host.unavailable('Ask for scenes first (for example “Show their scenes” or “Which scenes is cast 1 in?”), then say “Select those scenes”.');
  }
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return host.unavailable('This project has no active schedule version.');
  if (host.hasInFlightEdits()) {
    return host.unavailable('An edit is still being typed in the app. Commit or cancel it first. Nothing was selected.');
  }
  const workspace = getVioletWorkspaceSnapshot();
  const activeFilter = workspace.filter
    && workspace.filter.projectId === project.id && workspace.filter.versionId === snap.versionId
    ? workspace.filter.sceneIds
    : null;
  const planned = selectSceneRows(snap.rows, project.scenes, last.ids, {
    heldRowIds: host.getHeldRowIds(),
    filterSceneIds: activeFilter,
  });
  const hiddenNotes = summarizeHiddenScenes(planned.hidden);
  if (planned.sceneIds.length === 0) {
    return host.unavailable('None of those scenes can be selected in the active Schedule view. Nothing was selected.', {
      details: hiddenNotes.length ? hiddenNotes : ['No matching stripboard rows were found.'],
    });
  }
  const request = requestVioletSceneSelection({
    projectId: project.id,
    versionId: snap.versionId,
    sceneIds: planned.sceneIds,
    label: last.label,
  });
  host.setPendingSelectionRequestId(request.id);
  if (scope.activeTab !== 'schedule') host.navigate({ tab: 'schedule' });
  const hiddenCount = planned.hidden.reduce((sum, bucket) => sum + bucket.sceneIds.length, 0);
  const shownLabels = planned.sceneIds
    .map(id => project.scenes.find(scene => scene.id === id))
    .filter((scene): scene is NonNullable<typeof scene> => !!scene)
    .map(scene => sceneLabel(scene));
  const text = hiddenCount
    ? `Selecting ${planned.sceneIds.length} of ${planned.sceneIds.length + hiddenCount} matching scene${planned.sceneIds.length + hiddenCount === 1 ? '' : 's'} on ${snap.versionName}; ${hiddenCount} hidden.`
    : `Selecting ${planned.sceneIds.length} scene${planned.sceneIds.length === 1 ? '' : 's'} on ${snap.versionName}.`;
  const items = [
    {
      id: 'selected',
      label: `Selected ${planned.sceneIds.length} scene${planned.sceneIds.length === 1 ? '' : 's'}`,
      detail: shownLabels.slice(0, 5).join('; ') + (shownLabels.length > 5 ? `; …and ${shownLabels.length - 5} more` : ''),
      ok: true,
    },
    ...planned.hidden.map((bucket, index) => ({
      id: `hidden-${index}`,
      label: `${bucket.reason} (${bucket.sceneIds.length})`,
      detail: bucket.labels.slice(0, 5).join('; '),
      ok: false,
    })),
  ];
  return host.answer(text, {
    source: `Schedule › ${snap.versionName} · temporary view selection`,
    card: {
      kind: 'checklist',
      title: 'Scene selection request',
      items,
      notes: [
        'Temporary view selection only; no project data or version changed.',
        'The Schedule view re-checks these keys when it mounts; changed rows are omitted and reported.',
      ],
      actions: [host.issueClearWorkspace('Clear selection', 'selection')],
    },
    ...(hiddenNotes.length ? { details: hiddenNotes } : {}),
  });
}

export function filterLastScenes(host: ActionAnswerHost, preferSelection = false): VioletReply {
  const { project, scope } = host.currentScope();
  if (!project) return host.unavailable('Open a project to filter scenes.');
  if (host.hasInFlightEdits()) {
    return host.unavailable('An edit is still being typed in the app. Commit or cancel it first. Nothing was changed.');
  }
  const selection = host.syncSelection();
  const last = host.getLastSceneResult();
  const selected = selection.sceneIds?.length
    ? { ids: selection.sceneIds, label: 'selected scenes' }
    : null;
  let source: { ids: string[]; label: string } | null;
  if (preferSelection) {
    if (!selected) {
      return host.unavailable('No scene strips are selected. Select scene strips first, or ask for scenes and say “Filter schedule to those scenes”.');
    }
    source = selected;
  } else {
    source = last && last.ids.length ? { ids: last.ids, label: last.label } : selected;
  }
  if (!source) {
    return host.unavailable('Ask for scenes or select scene strips first, then say “Filter schedule to those scenes”.');
  }
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return host.unavailable('This project has no active schedule version.');
  const existing = new Set(project.scenes.map(scene => scene.id));
  const valid = source.ids.filter(id => existing.has(id));
  const stale = source.ids.length - valid.length;
  if (!valid.length) {
    return host.unavailable('None of those scenes are still in the active project. Nothing was changed.');
  }
  setVioletSceneFilter({
    projectId: project.id,
    versionId: snap.versionId,
    label: source.label,
    sceneIds: valid,
  });
  if (scope.activeTab !== 'schedule') host.navigate({ tab: 'schedule' });
  const counts = countSceneRowsForFilter(snap.rows, valid);
  const hidden = counts.hidden;
  const text = hidden
    ? `Filtered ${snap.versionName} to ${counts.shown} of ${counts.total} scene rows; ${hidden} hidden.`
    : `Filtered ${snap.versionName} to ${counts.shown} scene row${counts.shown === 1 ? '' : 's'}.`;
  return host.answer(text, {
    source: `Schedule › ${snap.versionName} · temporary view filter`,
    details: [
      ...(stale ? [`${stale} matching scene${stale === 1 ? ' is' : 's are'} no longer in the active project.`] : []),
      'Temporary filter only; project rows and versions are unchanged.',
    ],
    card: {
      kind: 'checklist',
      title: 'Temporary schedule filter',
      items: [
        { id: 'shown', label: `${counts.shown} shown`, detail: valid.length ? `${valid.length} matching scene${valid.length === 1 ? '' : 's'} requested` : '', ok: true },
        { id: 'hidden', label: `${hidden} hidden`, detail: `${counts.total} scene rows in ${snap.versionName}`, ok: hidden === 0 },
        ...(stale ? [{ id: 'stale', label: `${stale} no longer in project`, detail: 'Removed matches were left out.', ok: false }] : []),
      ],
      notes: ['Clear the filter from the Schedule banner or say “Clear filter”.'],
      actions: [host.issueClearWorkspace('Clear filter', 'filter')],
    },
  });
}

export function clearWorkspace(host: ActionAnswerHost, target: 'selection' | 'filter' | 'all'): VioletReply {
  const { project } = host.currentScope();
  if (host.hasInFlightEdits()) {
    return host.unavailable('An edit is still being typed in the app. Commit or cancel it first. Nothing was changed.');
  }
  const selection = host.syncSelection();
  const workspace = getVioletWorkspaceSnapshot();
  const cleared: string[] = [];
  if (target === 'filter' || target === 'all') {
    if (workspace.filter) {
      clearVioletSceneFilter();
      cleared.push('filter');
    }
  }
  if (target === 'selection' || target === 'all') {
    const hasSelectionRequest = !!workspace.pendingSelection;
    const hasSelection = !!(selection.sceneIds && selection.sceneIds.length);
    if (project && (hasSelection || hasSelectionRequest)) {
      const snap = snapshotSchedule(project);
      if (snap.versionId) {
        requestVioletSceneSelection({
          projectId: project.id,
          versionId: snap.versionId,
          sceneIds: [],
          clear: true,
          label: 'Clear selection',
        });
        host.setPendingSelectionRequestId(null);
        cleared.push('selection');
      }
    }
  }
  if (!cleared.length) {
    return host.answer('No Violet selection or filter is active. Nothing was changed.', { source: 'Workspace view' });
  }
  const what = cleared.length === 2 ? 'selection and filter' : cleared[0];
  return host.answer(`Cleared the ${what}. No project data was changed.`, {
    source: 'Workspace view',
    details: ['View-only change; no project rows, versions or history were touched.'],
  });
}

export function openDayByDate(host: ActionAnswerHost, rawDate?: string): VioletReply {
  const { project } = host.currentScope();
  if (!project) return host.unavailable('Open a project to open a day.');
  const res = host.resolveDateRef(rawDate || 'that day');
  if (res.kind !== 'resolved') return host.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?');
  const snap = snapshotSchedule(project);
  const day = findDay(snap, res.date);
  if (!day) return host.answerNoDay(project, res.date);
  host.rememberDay(day.date);
  const place: AppPlace = { tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex };
  host.navigate(place);
  return host.answer(`Opening ${dayHeading(day)}.`, {
    source: `Production › Day Manager › ${dayHeading(day)}`,
    navigation: { kind: 'internal', place },
    card: {
      kind: 'record',
      title: dayHeading(day),
      facts: [
        { id: 'date', label: 'Date', value: formatDateKey(day.date) },
        { id: 'call', label: 'Day call', value: displayTime(day.callTime) },
        { id: 'scenes', label: 'Scenes', value: String(day.scenes.length) },
      ],
      actions: host.dayActions(day.date),
    },
  });
}

/** Consume a Schedule-view selection acknowledgement once and report partial
 * or hidden matches/refusals in the transcript. */
export function syncWorkspaceAck(host: ActionAnswerHost): VioletReply | null {
  const workspace = getVioletWorkspaceSnapshot();
  const ack = workspace.lastSelectionAck;
  if (!ack) return null;
  const ackKey = `${ack.requestId}:${ack.appliedAt}`;
  if (host.getLastWorkspaceAckKey() === ackKey) return null;
  const requestId = host.getPendingSelectionRequestId();
  if (!requestId || ack.requestId !== requestId) {
    if (requestId && ack.requestId !== requestId) host.setLastWorkspaceAckKey(ackKey);
    return null;
  }
  const { project } = host.currentScope();
  const snap = project ? snapshotSchedule(project) : null;
  if (!project || !snap || ack.projectId !== project.id || ack.versionId !== snap.versionId) return null;
  host.setLastWorkspaceAckKey(ackKey);
  host.setPendingSelectionRequestId(null);
  if (ack.clear) return null;
  const applied = [...new Set(ack.appliedSceneIds)];
  const hidden = ack.hidden;
  const hiddenCount = hidden.reduce((sum, bucket) => sum + bucket.sceneIds.length, 0);
  const total = applied.length + hiddenCount;
  const hiddenDetails = summarizeHiddenScenes(hidden);
  const labelsFor = (ids: string[]) => ids
    .map(id => project.scenes.find(scene => scene.id === id))
    .filter((scene): scene is NonNullable<typeof scene> => !!scene)
    .map(scene => sceneLabel(scene));
  const appliedLabels = labelsFor(applied);
  const items = [
    ...(applied.length ? [{
      id: 'applied',
      label: `Selected ${applied.length} scene${applied.length === 1 ? '' : 's'}`,
      detail: appliedLabels.slice(0, 5).join('; ') + (appliedLabels.length > 5 ? `; …and ${appliedLabels.length - 5} more` : ''),
      ok: true,
    }] : []),
    ...hidden.map((bucket, index) => ({
      id: `hidden-${index}`,
      label: `${bucket.reason} (${bucket.sceneIds.length})`,
      detail: bucket.labels.slice(0, 5).join('; '),
      ok: false,
    })),
  ];
  const source = `Schedule › ${snap.versionName} · selection check`;
  if (applied.length === 0) {
    return host.reply({
      kind: 'unavailable',
      text: hidden.length
        ? 'The Schedule view could not select those scenes; nothing was selected.'
        : 'The Schedule view did not select any scenes.',
      details: hiddenDetails.length ? hiddenDetails : undefined,
      source,
      card: hidden.length ? {
        kind: 'checklist',
        title: 'Selection not applied',
        items,
        notes: ['Temporary view selection only; no project data or version changed. Commit or cancel the blocking edit and ask again.'],
      } : undefined,
    });
  }
  const text = hiddenCount
    ? `Schedule view selected ${applied.length} of ${total} matching scene${total === 1 ? '' : 's'}; ${hiddenCount} hidden.`
    : `Schedule view confirmed ${applied.length} selected scene${applied.length === 1 ? '' : 's'}.`;
  return host.reply({
    kind: 'answer',
    text,
    details: hiddenDetails.length ? hiddenDetails : undefined,
    source,
    card: {
      kind: 'checklist',
      title: 'Schedule selection confirmed',
      items,
      notes: ['Temporary view selection only; no project data or version changed.'],
    },
  });
}
