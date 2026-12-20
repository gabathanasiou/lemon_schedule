/** Bounded reviewed duplicate-schedule workflow (RM-508).
 *
 * One bounded plan: duplicate a schedule version with fresh temporary row
 * identifiers (production-day anchors stripped), move a resolved set of scenes
 * on the copy, check conflicts, then publish the copy with ONE atomic
 * `UPDATE_PROJECT` action (one undo entry). The original version is never
 * mutated; failure injection seams let tests prove that every pre-publish
 * failure leaves no partial effect. */
import type { Project, ScheduleRow, ScheduleVersion } from '../../types';
import type { Action } from '../../store/reducer';
import { moveRowBlockToSection } from '../spatialRowMove';
import { stripProductionDayIdsFromRows } from '../dailyReportIdentity';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { formatDateKey } from './dates';
import { sceneLabel } from '../a11yLabels';
import type { PlanResult, VioletEditRequest } from './plans';

export type DuplicateStep = 'clone' | 'move' | 'conflicts' | 'publish' | 'verify';
export interface DuplicatePlanHooks {
  failAt?: DuplicateStep;
}

function injected(step: DuplicateStep, hooks?: DuplicatePlanHooks): PlanResult | null {
  if (hooks?.failAt === step) {
    return { ok: false, message: `Injected failure at ${step}; nothing was changed.` };
  }
  return null;
}

function copyRowIds(project: Project, token: string): (oldId: string) => string {
  const used = new Set<string>();
  for (const version of project.versions) for (const row of version.rows) used.add(row.id);
  const map = new Map<string, string>();
  let next = 1;
  return (oldId: string) => {
    const existing = map.get(oldId);
    if (existing) return existing;
    let id = `vi-${token}-${next}`;
    while (used.has(id)) { next += 1; id = `vi-${token}-${next}`; }
    next += 1;
    used.add(id);
    map.set(oldId, id);
    return id;
  };
}

function sceneDisplay(project: Project, sceneId: string): string {
  const scene = (project.scenes || []).find(item => item.id === sceneId);
  return scene ? sceneLabel(scene) : sceneId;
}

function warningsOnDate(project: Project, date: string): string[] {
  const day = findDay(snapshotSchedule(project), date);
  return (day?.violations || []).map(violation => violation.message);
}

export function buildDuplicateSchedulePlan(
  request: Extract<VioletEditRequest, { kind: 'duplicateSchedule' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
  hooks?: DuplicatePlanHooks,
): PlanResult {
  const source = project.versions.find(version => version.id === request.sourceVersionId);
  if (!source) return { ok: false, message: 'The source schedule version no longer exists.' };
  if (!request.sceneIds.length) return { ok: false, message: 'Name at least one scene to move on the copy.' };
  if (project.versions.some(version => version.id === request.newVersionId)) {
    return { ok: false, message: 'That duplicate version already exists. Start a fresh preview.' };
  }
  if (project.versions.some(version => version.name.trim().toLowerCase() === request.name.trim().toLowerCase())) {
    return { ok: false, message: `A schedule version named “${request.name}” already exists; start a fresh preview.` };
  }
  const snap = snapshotSchedule(project);
  const targetDay = findDay(snap, request.targetDate);
  if (!targetDay) {
    return { ok: false, message: `No shoot day falls on ${formatDateKey(request.targetDate)}. I will not create a new day.` };
  }
  // Independent snapshots captured before any clone/move work so verification
  // can catch in-place mutation of the original versions or the rest of the
  // project (not just compare object references to themselves).
  const sourceSnapshot = JSON.stringify(source);
  const versionSnapshots = project.versions.map(version => ({ id: version.id, json: JSON.stringify(version) }));
  const restSnapshot = JSON.stringify({ ...project, versions: [], activeVersionId: '' });
  const targetSection = snap.productionSections.find(section => section.index === targetDay.sectionIndex && !section.isPinned);
  if (!targetSection) return { ok: false, message: `${dayHeading(targetDay)} is not an editable shoot day.` };
  if (heldRowIds && targetSection.rows.some(row => heldRowIds.has(row.id))) {
    return { ok: false, message: 'Someone is dragging or editing the destination day right now. Try again once they finish.' };
  }
  const sourceById = new Map(source.rows.map(row => [row.id, row]));
  const sceneIds = [...new Set(request.sceneIds)];
  const selectedRows: ScheduleRow[] = [];
  const problems: string[] = [];
  for (const sceneId of sceneIds) {
    const scene = (project.scenes || []).find(item => item.id === sceneId);
    if (!scene) { problems.push(`${sceneId} is no longer in the project.`); continue; }
    const label = sceneLabel(scene);
    const matches = source.rows.filter(row => row.type === 'SCENE' && row.sceneId === sceneId);
    if (matches.length !== 1) { problems.push(`${label} does not have exactly one stripboard row.`); continue; }
    const row = matches[0];
    if (row.containerId == null || row.containerId === -1) {
      problems.push(`${label} is not on the stripboard in ${source.name}.`);
      continue;
    }
    if (heldRowIds?.has(row.id)) {
      problems.push(`${label} is held by another edit right now.`);
      continue;
    }
    selectedRows.push(sourceById.get(row.id)!);
  }
  if (problems.length) {
    return { ok: false, message: 'The resolved scenes cannot all be moved on the copy, so nothing would change.', details: problems };
  }

  // 1. Clone the source version with fresh temporary row IDs (canonical clone semantics).
  const nextRowId = copyRowIds(project, request.token);
  const clonedRows: ScheduleRow[] = stripProductionDayIdsFromRows(source.rows).map(row => ({
    ...row,
    id: nextRowId(row.id),
  }));
  const failedClone = injected('clone', hooks);
  if (failedClone) return failedClone;
  const oldToNew = new Map(source.rows.map((row, index) => [row.id, clonedRows[index].id]));
  const orderedSourceRows = selectedRows.slice().sort((a, b) =>
    (Number(a.containerId || 0) - Number(b.containerId || 0)) || (a.order - b.order));
  const orderedCopyIds = orderedSourceRows.map(row => oldToNew.get(row.id)!);
  const copyVersion: ScheduleVersion = {
    ...source,
    id: request.newVersionId,
    name: request.name,
    createdAt: request.at,
    updatedAt: request.at,
    rows: clonedRows,
  };
  const copyProjectBeforeMove: Project = {
    ...project,
    versions: [...project.versions, copyVersion],
    activeVersionId: copyVersion.id,
  };
  const copySnap = snapshotSchedule(copyProjectBeforeMove, { versionId: copyVersion.id });
  const copyTarget = copySnap.productionSections.find(section => section.index === targetDay.sectionIndex && !section.isPinned);
  if (!copyTarget) return { ok: false, message: `${dayHeading(targetDay)} is not an editable shoot day.` };
  const targetCopyRowIds = new Set(copyTarget.rows.map(row => row.id));
  const alreadyOnTarget = orderedSourceRows.filter(row => targetCopyRowIds.has(oldToNew.get(row.id)!));
  if (alreadyOnTarget.length) {
    return {
      ok: false,
      message: 'Some resolved scenes are already scheduled on the target day, so nothing would change.',
      details: alreadyOnTarget.map(row => `${sceneDisplay(project, row.sceneId || '')} is already on ${dayHeading(targetDay)}.`),
    };
  }

  // 2. Move the resolved scenes on the isolated copy.
  const moved = moveRowBlockToSection(
    clonedRows,
    orderedCopyIds,
    copySnap.productionSections,
    copyTarget.index,
    copyTarget.rows.length,
  );
  if (!moved || moved.movedIds.length !== orderedCopyIds.length) {
    return { ok: false, message: 'The resolved scenes could not be moved on the copy; nothing was changed.' };
  }
  const failedMove = injected('move', hooks);
  if (failedMove) return failedMove;
  const finalCopyVersion: ScheduleVersion = { ...copyVersion, rows: moved.rows };
  const finalCopySnapshot = JSON.stringify(finalCopyVersion);
  const afterProject: Project = {
    ...project,
    versions: [...project.versions, finalCopyVersion],
    activeVersionId: finalCopyVersion.id,
  };

  // 3. Check conflicts on the copy before publishing anything.
  const beforeWarnings = new Set(warningsOnDate(copyProjectBeforeMove, request.targetDate));
  const afterWarnings = warningsOnDate(afterProject, request.targetDate);
  const newWarnings = afterWarnings.filter(message => !beforeWarnings.has(message)).map(message => `New rule warning: ${message}`);
  const existingWarnings = beforeWarnings.size ? [`Existing rule warnings on the destination: ${beforeWarnings.size}`] : [];
  const failedConflicts = injected('conflicts', hooks);
  if (failedConflicts) return failedConflicts;

  const afterSnap = snapshotSchedule(afterProject, { versionId: finalCopyVersion.id });
  const dayExtra = (beforeDay: ReturnType<typeof findDay>, afterDay: ReturnType<typeof findDay>) => {
    if (!beforeDay || !afterDay) return [] as string[];
    const lines: string[] = [];
    if (beforeDay.wrap !== afterDay.wrap) {
      lines.push(`Copy ${dayHeading(afterDay)} wrap: ${beforeDay.wrap ? displayTime(beforeDay.wrap) : 'Missing'} → ${afterDay.wrap ? displayTime(afterDay.wrap) : 'Missing'}`);
    }
    return lines;
  };
  const affectedDates = [...new Set([
    ...(orderedSourceRows.length
      ? selectedRows.map(row => snap.days.find(day => day.scenes.some(entry => entry.scene?.id === row.sceneId))?.date).filter((date): date is string => !!date)
      : []),
    request.targetDate,
  ])].sort();
  const copyDeltas = affectedDates.flatMap(date =>
    dayExtra(findDay(copySnap, date), findDay(afterSnap, date)));
  const labels = orderedSourceRows.map(row => sceneDisplay(project, row.sceneId || ''));
  const action: Action = {
    type: 'UPDATE_PROJECT',
    payload: { versions: [...project.versions, finalCopyVersion], activeVersionId: finalCopyVersion.id },
  };
  const plan = {
    request: { ...request, sceneIds: orderedSourceRows.map(row => row.sceneId!) },
    action,
    summary: `Duplicate ${source.name} as ${request.name}, move ${labels.length} scene${labels.length === 1 ? '' : 's'} to ${dayHeading(targetDay)} on the copy, and check conflicts?`,
    details: [
      `Project: ${project.title || 'Untitled'}`,
      `1. Duplicate: ${source.name} → ${request.name} (${clonedRows.length} rows cloned with temporary IDs; production-day anchors stripped).`,
      `2. Move on the copy: ${labels.join(', ')} → end of ${dayHeading(targetDay)}.`,
      `3. Conflicts on the copy: ${newWarnings.length} new rule warning${newWarnings.length === 1 ? '' : 's'}${beforeWarnings.size ? `; ${beforeWarnings.size} existing` : ''}.`,
      `4. Publish atomically: ${request.name} becomes the active schedule; original ${source.name} stays unchanged.`,
      ...copyDeltas,
      ...existingWarnings,
      'Only this bounded duplicate + move workflow runs; no other edits or command chains are included.',
    ],
    warnings: newWarnings,
    source: `Schedule › Versions · ${source.name}`,
    verify: after => {
      if (!after) return false;
      if (after.versions.length !== versionSnapshots.length + 1) return false;
      const originalAfter = after.versions.find(version => version.id === source.id);
      if (!originalAfter || JSON.stringify(originalAfter) !== sourceSnapshot) return false;
      for (const snapshot of versionSnapshots) {
        if (snapshot.id === source.id) continue;
        const sameAfter = after.versions.find(item => item.id === snapshot.id);
        if (!sameAfter || JSON.stringify(sameAfter) !== snapshot.json) return false;
      }
      const copyAfter = after.versions.find(version => version.id === finalCopyVersion.id);
      if (!copyAfter || JSON.stringify(copyAfter) !== finalCopySnapshot) return false;
      if (after.activeVersionId !== finalCopyVersion.id) return false;
      const restAfter = { ...after, versions: [], activeVersionId: '' };
      if (JSON.stringify(restAfter) !== restSnapshot) return false;
      const nextSnap = snapshotSchedule(after);
      const nextDay = findDay(nextSnap, request.targetDate);
      return !!nextDay
        && orderedSourceRows.every(row => nextDay.scenes.some(entry => entry.scene?.id === row.sceneId))
        && nextDay.scenes.length === (findDay(snapshotSchedule(copyProjectBeforeMove, { versionId: copyVersion.id }), request.targetDate)?.scenes.length || 0) + orderedSourceRows.length;
    },
  };
  const failedPublish = injected('publish', hooks);
  if (failedPublish) return failedPublish;
  const failedVerify = injected('verify', hooks);
  if (failedVerify) return failedVerify;
  return { ok: true, plan };
}
