/** Edit plans for Violet — every preview is recomputed from live project state. */
import type { LinkKind, Project, ScheduleRow } from '../../types';
import type { Action } from '../../store/reducer';
import { moveRowBlockToSection } from '../spatialRowMove';
import { insertRow } from '../scheduleOps';
import { dayHeading, displayTime, findDay, governingDaybreak, nonShootOn, snapshotSchedule, type ScheduleSnapshot } from './project';
import { formatDateKey } from './dates';
import { formatDuration } from '../timeUtils';
import { rowLabel, sceneLabel as formatSceneLabel } from '../a11yLabels';
import { validateCrewRoleDraft } from './drafts';
import { buildDraftPlan } from './draftPlans';
import { buildDuplicateSchedulePlan } from './duplicateSchedule';

export type VioletEditRequest =
  | { kind: 'day.setCall'; date: string; time: string }
  | { kind: 'scene.move'; sceneNumber: string; date: string; sceneId?: string }
  | { kind: 'scene.moveSelected'; sceneIds: string[]; date: string }
  | { kind: 'day.addNote'; date: string; text: string }
  | { kind: 'day.addBreak'; date: string; minutes: number; label?: string }
  | { kind: 'scene.setDuration'; sceneNumber: string; minutes: number }
  | { kind: 'crewRole.create'; label: string; department?: string }
  | { kind: 'cast.create'; name: string; rate?: string; per?: string }
  | { kind: 'cast.bookingTerms'; castId: string; rate: string; per: string }
  | { kind: 'link.add'; id: string; anchorKind: LinkKind; anchorCategory?: string; anchorKey: string; anchorLabel: string; linkedKind: LinkKind; linkedCategory?: string; linkedKey: string; linkedLabel: string }
  | { kind: 'rule.add'; id: string; castId: string; date: string }
  | { kind: 'day.setLocation'; date: string; locationId: string }
  | { kind: 'day.setAnnouncement'; date: string; text: string }
  | { kind: 'crew.assignRole'; personId: string; fromRole: string; toRole: string }
  | { kind: 'budget.setGlobal'; globalId: string; symbol: string; value: number }
  | {
      kind: 'duplicateSchedule';
      token: string;
      at: number;
      sourceVersionId: string;
      newVersionId: string;
      name: string;
      sceneIds: string[];
      targetDate: string;
    };

export interface VioletPlan {
  request: VioletEditRequest;
  action: Action;
  summary: string;
  details: string[];
  warnings: string[];
  source: string;
  verify: (projectAfter: Project | null) => boolean;
}

export type PlanResult = { ok: true; plan: VioletPlan } | { ok: false; message: string; details?: string[] };

function baseDetails(project: Project, snap: ScheduleSnapshot): string[] {
  return [
    `Project: ${project.title || 'Untitled'}`,
    `Schedule version: ${snap.versionName}`,
    `Calendar version: ${snap.calendarVersionName}`,
  ];
}

function planDaySetCall(
  request: Extract<VioletEditRequest, { kind: 'day.setCall' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  const day = findDay(snap, request.date);
  if (!day) {
    const nonShoot = nonShootOn(project, request.date);
    if (nonShoot) return { ok: false, message: `${formatDateKey(request.date)} is marked “${nonShoot.label}” — it is not a shooting day.` };
    return { ok: false, message: `No scheduled day falls on ${formatDateKey(request.date)}.` };
  }
  const governing = governingDaybreak(snap, day.sectionIndex);
  if (!governing) return { ok: false, message: `${dayHeading(day)} has no day separator to update.` };
  const section = snap.sections[day.sectionIndex];
  if (heldRowIds && (heldRowIds.has(governing.id) || section?.rows.some(r => heldRowIds.has(r.id)))) {
    return { ok: false, message: 'Someone is dragging or editing this day right now. Try again once they finish.' };
  }
  // The governing daybreak (pinned for Day 1) owns the day's call; never
  // borrow the closing daybreak as a fallback when the governing row is blank.
  const before = governing.daybreakCallTime || '08:00';
  if (before === request.time) {
    return { ok: false, message: `${dayHeading(day)} already has a ${displayTime(before)} day call.` };
  }
  const action: Action = {
    type: 'UPDATE_ROW',
    payload: { versionId: snap.versionId, rowId: governing.id, updates: { daybreakCallTime: request.time } },
  };
  return {
    ok: true,
    plan: {
      request,
      action,
      summary: `Change the day call for ${dayHeading(day)} from ${displayTime(before)} to ${displayTime(request.time)}?`,
      details: [
        ...baseDetails(project, snap),
        `Day call: ${displayTime(before)} → ${displayTime(request.time)}`,
        'Scene call times in this day follow the new start. Only the day call changes.',
      ],
      warnings: [],
      source: `Production › Day Manager › ${dayHeading(day)}`,
      verify: after => {
        if (!after) return false;
        const next = snapshotSchedule(after);
        const nextDay = findDay(next, request.date);
        if (!nextDay || nextDay.callTime !== request.time) return false;
        const nextGoverning = governingDaybreak(next, nextDay.sectionIndex);
        return nextGoverning?.id === governing.id && nextGoverning.daybreakCallTime === request.time;
      },
    },
  };
}

function planSceneMove(
  request: Extract<VioletEditRequest, { kind: 'scene.move' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  const version = project.versions.find(v => v.id === snap.versionId);
  if (!version) return { ok: false, message: 'The active schedule version is unavailable.' };
  const wanted = request.sceneNumber.trim().toLowerCase();
  let scene: Project['scenes'][number] | undefined;
  if (request.sceneId) {
    scene = (project.scenes || []).find(candidate => candidate.id === request.sceneId);
    if (!scene) return { ok: false, message: `I could not find scene ${request.sceneNumber} in this project.` };
  } else {
    const matches = (project.scenes || []).filter(s => String(s.sceneNumber ?? '').trim().toLowerCase() === wanted);
    if (matches.length === 0) return { ok: false, message: `I could not find scene ${request.sceneNumber} in this project.` };
    if (matches.length > 1) {
      return {
        ok: false,
        message: `More than one scene is numbered ${request.sceneNumber}. I will not guess which one to move.`,
        details: matches.map(s => `${formatSceneLabel(s)}: ${s.description || s.id}`),
      };
    }
    scene = matches[0];
  }
  const sceneRows = version.rows.filter(r => r.type === 'SCENE' && r.sceneId === scene.id);
  if (sceneRows.length !== 1) return { ok: false, message: `Scene ${scene.sceneNumber} does not have exactly one stripboard row.` };
  const row = sceneRows[0];
  if (row.containerId == null || row.containerId === -1) {
    return { ok: false, message: `Scene ${scene.sceneNumber} is not on the stripboard yet. Schedule it from the Boneyard first.` };
  }
  const targetDay = findDay(snap, request.date);
  if (!targetDay) {
    const nonShoot = nonShootOn(project, request.date);
    if (nonShoot) return { ok: false, message: `${formatDateKey(request.date)} is marked “${nonShoot.label}” — it is not a shoot day.` };
    return { ok: false, message: `No existing shoot day falls on ${formatDateKey(request.date)}. I will not create a new day.` };
  }
  const targetSection = snap.productionSections.find(s => s.index === targetDay.sectionIndex && !s.isPinned);
  if (!targetSection) return { ok: false, message: `${dayHeading(targetDay)} is not an editable shoot day.` };
  const sourceDay = snap.days.find(d => d.scenes.some(s => s.scene.id === scene.id));
  if (sourceDay?.date === request.date) {
    return { ok: false, message: `Scene ${scene.sceneNumber} is already scheduled on ${dayHeading(targetDay)}.` };
  }
  if (heldRowIds && (heldRowIds.has(row.id) || targetSection.rows.some(r => heldRowIds.has(r.id)))) {
    return { ok: false, message: 'Someone is dragging or editing this scene or destination day right now. Try again once they finish.' };
  }
  const result = moveRowBlockToSection(version.rows, [row.id], snap.productionSections, targetSection.index, targetSection.rows.length, heldRowIds);
  if (!result) return { ok: false, message: `Scene ${scene.sceneNumber} could not be moved. It may be held or not movable.` };

  const beforeLabel = sourceDay ? dayHeading(sourceDay) : 'Boneyard';
  const sceneLabel = formatSceneLabel(scene);
  const changedProject: Project = {
    ...project,
    versions: project.versions.map(v => v.id === version.id ? { ...v, rows: result.rows } : v),
  };
  const afterSnap = snapshotSchedule(changedProject);
  const targetAfter = findDay(afterSnap, request.date);
  const beforeWarnings = new Set((targetDay.violations || []).map(v => v.message));
  const warnings = (targetAfter?.violations || []).filter(v => !beforeWarnings.has(v.message)).map(v => `New rule warning: ${v.message}`);
  const existingWarnings = targetDay.violations?.length ? [`Existing rule warnings on the destination: ${targetDay.violations.length}`] : [];

  const normalizedRequest: Extract<VioletEditRequest, { kind: 'scene.move' }> = {
    ...request,
    sceneNumber: String(scene.sceneNumber ?? request.sceneNumber),
  };
  return {
    ok: true,
    plan: {
      request: normalizedRequest,
      action: { type: 'UPDATE_VERSION', payload: { id: version.id, rows: result.rows } },
      summary: `Move ${sceneLabel} from ${beforeLabel} to the end of ${dayHeading(targetDay)}?`,
      details: [
        ...baseDetails(project, snap),
        `From: ${beforeLabel}`,
        `To: ${dayHeading(targetDay)} · append at the end`,
        ...existingWarnings,
      ],
      warnings,
      source: `Calendar / Schedule · ${snap.versionName}`,
      verify: after => {
        if (!after) return false;
        const next = snapshotSchedule(after);
        const nextVersion = after.versions.find(v => v.id === version.id);
        if (!nextVersion) return false;
        const rows = nextVersion.rows.filter(r => r.type === 'SCENE' && r.sceneId === scene.id);
        if (rows.length !== 1 || rows[0].id !== row.id || rows[0].containerId == null || rows[0].containerId === -1) return false;
        const target = next.productionSections.find(s => s.index === targetDay.sectionIndex);
        if (!target || !target.rows.some(r => r.id === row.id)) return false;
        // The committed version must equal the previewed rows exactly (order,
        // daybreaks, day metadata) — not merely contain the moved scene.
        if (nextVersion.rows.length !== result.rows.length) return false;
        return nextVersion.rows.every((candidate, index) => JSON.stringify(candidate) === JSON.stringify(result.rows[index]));
      },
    },
  };
}

function planSelectedMove(
  request: Extract<VioletEditRequest, { kind: 'scene.moveSelected' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  const version = project.versions.find(v => v.id === snap.versionId);
  if (!version) return { ok: false, message: 'The active schedule version is unavailable.' };
  const sceneIds = [...new Set(request.sceneIds)];
  if (!sceneIds.length) return { ok: false, message: 'Select one or more scene strips first.' };
  const targetDay = findDay(snap, request.date);
  if (!targetDay) {
    const nonShoot = nonShootOn(project, request.date);
    if (nonShoot) return { ok: false, message: `${formatDateKey(request.date)} is marked “${nonShoot.label}” — it is not a shoot day.` };
    return { ok: false, message: `No existing shoot day falls on ${formatDateKey(request.date)}. I will not create a new day.` };
  }
  const targetSection = snap.productionSections.find(s => s.index === targetDay.sectionIndex && !s.isPinned);
  if (!targetSection) return { ok: false, message: `${dayHeading(targetDay)} is not an editable shoot day.` };
  const targetRowIds = new Set(targetSection.rows.map(row => row.id));
  const sceneById = new Map(project.scenes.map(scene => [scene.id, scene]));
  const problems: string[] = [];
  const selected: { sceneId: string; row: ScheduleRow; sourceDay?: ReturnType<typeof findDay> }[] = [];
  for (const sceneId of sceneIds) {
    const scene = sceneById.get(sceneId);
    if (!scene) { problems.push(`${sceneId} is no longer in the project.`); continue; }
    const label = formatSceneLabel(scene);
    const rows = version.rows.filter(row => row.type === 'SCENE' && row.sceneId === sceneId);
    if (rows.length !== 1) {
      problems.push(`${label} does not have exactly one stripboard row.`);
      continue;
    }
    const row = rows[0];
    if (row.containerId == null || row.containerId === -1) {
      problems.push(`${label} is not on the stripboard yet.`);
      continue;
    }
    if (targetRowIds.has(row.id)) {
      problems.push(`${label} is already scheduled on ${dayHeading(targetDay)}.`);
      continue;
    }
    if (heldRowIds?.has(row.id)) {
      problems.push(`${label} is held by another edit right now.`);
      continue;
    }
    const sourceDay = snap.days.find(day => day.scenes.some(entry => entry.scene.id === sceneId));
    selected.push({ sceneId, row, sourceDay });
  }
  if (problems.length) {
    return { ok: false, message: 'Those scenes cannot all be moved, so nothing would change.', details: problems };
  }
  if (heldRowIds && targetSection.rows.some(row => heldRowIds.has(row.id))) {
    return { ok: false, message: 'Someone is dragging or editing the destination day right now. Try again once they finish.' };
  }
  const ordered = selected.slice().sort((a, b) =>
    (Number(a.row.containerId || 0) - Number(b.row.containerId || 0)) || (a.row.order - b.row.order));
  const orderedIds = ordered.map(item => item.row.id);
  const result = moveRowBlockToSection(version.rows, orderedIds, snap.productionSections, targetSection.index, targetSection.rows.length, heldRowIds);
  if (!result || result.movedIds.length !== orderedIds.length) {
    return { ok: false, message: 'The selected scenes could not be moved. They may be held or not movable.' };
  }
  const changedProject: Project = {
    ...project,
    versions: project.versions.map(v => v.id === version.id ? { ...v, rows: result.rows } : v),
  };
  const afterSnap = snapshotSchedule(changedProject);
  const targetAfter = findDay(afterSnap, request.date);
  const beforeWarnings = new Set((targetDay.violations || []).map(v => v.message));
  const warnings = (targetAfter?.violations || [])
    .filter(v => !beforeWarnings.has(v.message))
    .map(v => `New rule warning: ${v.message}`);
  const existingWarnings = targetDay.violations?.length ? [`Existing rule warnings on the destination: ${targetDay.violations.length}`] : [];
  const sources = [...new Set(selected.map(item => item.sourceDay ? dayHeading(item.sourceDay) : 'Boneyard'))];
  const labels = selected.map(item => formatSceneLabel(sceneById.get(item.sceneId)!));
  const affectedDates = [...new Set([
    ...selected.map(item => item.sourceDay?.date).filter((date): date is string => !!date),
    request.date,
  ])].sort();
  const callWrapLines = affectedDates.map(date => {
    const beforeDay = findDay(snap, date);
    const afterDay = findDay(afterSnap, date);
    if (!beforeDay && !afterDay) return null;
    const heading = dayHeading((beforeDay || afterDay)!);
    const beforeCall = beforeDay?.callTime || '08:00';
    const afterCall = afterDay?.callTime || beforeCall;
    const callText = beforeCall === afterCall
      ? `call ${displayTime(afterCall)}`
      : `call ${displayTime(beforeCall)} → ${displayTime(afterCall)}`;
    const beforeWrap = beforeDay?.wrap || '';
    const afterWrap = afterDay?.wrap || '';
    const wrapText = beforeWrap === afterWrap
      ? `wrap ${afterWrap ? displayTime(afterWrap) : 'Missing'}`
      : `wrap ${beforeWrap ? displayTime(beforeWrap) : 'Missing'} → ${afterWrap ? displayTime(afterWrap) : 'Missing'}`;
    return `${heading}: ${callText} · ${wrapText}`;
  }).filter((line): line is string => !!line);
  return {
    ok: true,
    plan: {
      request: { ...request, sceneIds: ordered.map(item => item.sceneId) },
      action: { type: 'UPDATE_VERSION', payload: { id: version.id, rows: result.rows } },
      summary: `Move ${selected.length} scene${selected.length === 1 ? '' : 's'} from ${sources.join(', ')} to the end of ${dayHeading(targetDay)}?`,
      details: [
        ...baseDetails(project, snap),
        `Scenes: ${labels.join(', ')}`,
        `From: ${sources.join(', ')}`,
        `To: ${dayHeading(targetDay)} · append at the end`,
        ...callWrapLines.map(line => `Calls: ${line}`),
        'Scene content, cast, links and day metadata are unchanged; only row placement moves.',
        ...existingWarnings,
      ],
      warnings,
      source: `Schedule / Calendar · ${snap.versionName}`,
      verify: after => {
        if (!after) return false;
        const next = snapshotSchedule(after);
        const nextVersion = after.versions.find(v => v.id === version.id);
        if (!nextVersion) return false;
        if (nextVersion.rows.length !== result.rows.length) return false;
        if (!nextVersion.rows.every((candidate, index) => JSON.stringify(candidate) === JSON.stringify(result.rows[index]))) return false;
        const target = next.productionSections.find(s => s.index === targetDay.sectionIndex);
        if (!target) return false;
        return orderedIds.every(id => target.rows.some(row => row.id === id));
      },
    },
  };
}

function shortHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function uniqueRowId(rows: readonly ScheduleRow[], base: string): string {
  if (!rows.some(row => row.id === base)) return base;
  let n = 2;
  while (rows.some(row => row.id === `${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function planDayRowInsert(
  kind: 'note' | 'break',
  request: Extract<VioletEditRequest, { kind: 'day.addNote' | 'day.addBreak' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  const version = project.versions.find(v => v.id === snap.versionId);
  if (!version) return { ok: false, message: 'The active schedule version is unavailable.' };
  const day = findDay(snap, request.date);
  if (!day) {
    const nonShoot = nonShootOn(project, request.date);
    if (nonShoot) return { ok: false, message: `${formatDateKey(request.date)} is marked “${nonShoot.label}” — it is not a shooting day.` };
    return { ok: false, message: `No scheduled day falls on ${formatDateKey(request.date)}.` };
  }
  const section = snap.productionSections.find(s => s.index === day.sectionIndex && !s.isPinned);
  if (!section) return { ok: false, message: `${dayHeading(day)} is not an editable shoot day.` };
  if (heldRowIds && (
    (section.daybreakRow && heldRowIds.has(section.daybreakRow.id))
    || section.rows.some(row => heldRowIds.has(row.id))
  )) {
    return { ok: false, message: 'Someone is dragging or editing this day right now. Try again once they finish.' };
  }
  let newRow: ScheduleRow;
  let labelLine: string;
  if (kind === 'note') {
    const text = request.kind === 'day.addNote' ? request.text.trim() : '';
    if (!text) return { ok: false, message: 'Say what the note should say.' };
    if (text.length > 200) return { ok: false, message: 'Keep day notes under 200 characters.' };
    const baseId = `violet-note-${day.date}-${shortHash(text)}`;
    newRow = {
      id: uniqueRowId(version.rows, baseId),
      type: 'NOTE',
      containerId: 1,
      order: 0,
      noteText: text,
    };
    labelLine = `Note: ${text}`;
  } else {
    const minutes = request.kind === 'day.addBreak' ? request.minutes : 0;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) {
      return { ok: false, message: 'Give a break duration between 1 and 480 minutes.' };
    }
    const rawLabel = request.kind === 'day.addBreak' ? (request.label || 'BREAK').trim() : 'BREAK';
    if (rawLabel.length > 30) return { ok: false, message: 'Keep the break label under 30 characters.' };
    const label = rawLabel.toUpperCase();
    const baseId = `violet-break-${day.date}-${minutes}-${shortHash(label)}`;
    newRow = {
      id: uniqueRowId(version.rows, baseId),
      type: 'BREAK',
      containerId: 1,
      order: 0,
      breakLabel: label,
      breakDuration: minutes,
    };
    labelLine = `Break: ${label} · ${formatDuration(minutes)}`;
  }
  const last = section.rows[section.rows.length - 1];
  const rows = section.daybreakRow
    ? insertRow(version.rows, { row: newRow, beforeRowId: section.daybreakRow.id })
    : last
      ? insertRow(version.rows, { row: newRow, afterRowId: last.id })
      : insertRow(version.rows, { row: newRow });
  if (!rows.some(row => row.id === newRow.id)) return { ok: false, message: 'The new row could not be placed on the stripboard.' };
  const changedProject: Project = {
    ...project,
    versions: project.versions.map(v => v.id === version.id ? { ...v, rows } : v),
  };
  const afterSnap = snapshotSchedule(changedProject);
  const afterDay = findDay(afterSnap, request.date);
  const afterWrap = afterDay?.wrap || '';
  const wrapNote = afterWrap && afterWrap !== day.wrap
    ? [`Day wrap: ${day.wrap ? displayTime(day.wrap) : 'Missing'} → ${displayTime(afterWrap)}`]
    : [];
  return {
    ok: true,
    plan: {
      request,
      action: { type: 'UPDATE_VERSION', payload: { id: version.id, rows } },
      summary: kind === 'note'
        ? `Add a note to the end of ${dayHeading(day)}?`
        : `Add a ${formatDuration(request.kind === 'day.addBreak' ? request.minutes : 0)} break to the end of ${dayHeading(day)}?`,
      details: [
        ...baseDetails(project, snap),
        `Day: ${dayHeading(day)}`,
        labelLine,
        ...wrapNote,
      ],
      warnings: [],
      source: `Production › Day Manager › ${dayHeading(day)}`,
      verify: after => {
        if (!after) return false;
        const nextVersion = after.versions.find(v => v.id === version.id);
        if (!nextVersion || nextVersion.rows.length !== rows.length) return false;
        if (!nextVersion.rows.every((candidate, index) => JSON.stringify(candidate) === JSON.stringify(rows[index]))) return false;
        const nextDay = findDay(snapshotSchedule(after), request.date);
        if (!nextDay) return false;
        if (kind === 'note') {
          return nextDay.notes.some(note => note.row.id === newRow.id && note.text === newRow.noteText);
        }
        return nextDay.breaks.some(item => item.row.id === newRow.id && item.label === newRow.breakLabel && item.duration === newRow.breakDuration);
      },
    },
  };
}

function planSceneDuration(
  request: Extract<VioletEditRequest, { kind: 'scene.setDuration' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const snap = snapshotSchedule(project);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  const version = project.versions.find(v => v.id === snap.versionId);
  if (!version) return { ok: false, message: 'The active schedule version is unavailable.' };
  if (!Number.isInteger(request.minutes) || request.minutes < 1 || request.minutes > 1440) {
    return { ok: false, message: 'Give a scene duration between 1 and 1440 minutes.' };
  }
  const wanted = request.sceneNumber.trim().toLowerCase();
  const matches = (project.scenes || []).filter(scene => String(scene.sceneNumber ?? '').trim().toLowerCase() === wanted);
  if (!matches.length) return { ok: false, message: `I could not find scene ${request.sceneNumber} in this project.` };
  if (matches.length > 1) {
    return {
      ok: false,
      message: `More than one scene is numbered ${request.sceneNumber}. I will not guess which one to change.`,
      details: matches.map(scene => `${formatSceneLabel(scene)}: ${scene.description || scene.id}`),
    };
  }
  const scene = matches[0];
  const rows = version.rows.filter(row => row.type === 'SCENE' && row.sceneId === scene.id);
  if (rows.length !== 1) return { ok: false, message: `Scene ${scene.sceneNumber} does not have exactly one stripboard row.` };
  const row = rows[0];
  if (row.containerId == null || row.containerId === -1) {
    return { ok: false, message: `Scene ${scene.sceneNumber} is not on the stripboard yet.` };
  }
  if (heldRowIds?.has(row.id)) {
    return { ok: false, message: 'Someone is dragging or editing this scene right now. Try again once they finish.' };
  }
  const before = row.estimatedDuration || 0;
  if (before === request.minutes) {
    return { ok: false, message: `${formatSceneLabel(scene)} already has a ${formatDuration(request.minutes)} duration.` };
  }
  const action: Action = {
    type: 'UPDATE_ROW',
    payload: { versionId: version.id, rowId: row.id, updates: { estimatedDuration: request.minutes } },
  };
  const beforeDay = snap.days.find(day => day.scenes.some(entry => entry.scene.id === scene.id));
  const changedProject: Project = {
    ...project,
    versions: project.versions.map(v => v.id === version.id
      ? { ...v, rows: v.rows.map(candidate => candidate.id === row.id ? { ...candidate, estimatedDuration: request.minutes } : candidate) }
      : v),
  };
  const afterSnap = snapshotSchedule(changedProject);
  const afterDay = beforeDay ? findDay(afterSnap, beforeDay.date) : undefined;
  const wrapNote = beforeDay && afterDay && beforeDay.wrap !== afterDay.wrap
    ? [`Day wrap: ${beforeDay.wrap ? displayTime(beforeDay.wrap) : 'Missing'} → ${afterDay.wrap ? displayTime(afterDay.wrap) : 'Missing'}`]
    : [];
  const beforeWarnings = new Set((beforeDay?.violations || []).map(v => v.message));
  const newWarnings = (afterDay?.violations || [])
    .filter(v => !beforeWarnings.has(v.message))
    .map(v => `New rule warning: ${v.message}`);
  const existingWarnings = (beforeDay?.violations || []).length
    ? [`Existing rule warnings on this day: ${beforeDay!.violations.length}`]
    : [];
  return {
    ok: true,
    plan: {
      request,
      action,
      summary: `Change ${formatSceneLabel(scene)} duration from ${formatDuration(before)} to ${formatDuration(request.minutes)}?`,
      details: [
        ...baseDetails(project, snap),
        `Scene: ${formatSceneLabel(scene)}`,
        `Duration: ${before ? formatDuration(before) : 'Missing'} → ${formatDuration(request.minutes)}`,
        ...wrapNote,
        ...existingWarnings,
        'Scene content, cast, links and other rows are unchanged.',
      ],
      warnings: newWarnings,
      source: `Schedule / Breakdown › ${snap.versionName}`,
      verify: after => {
        if (!after) return false;
        const nextVersion = after.versions.find(v => v.id === version.id);
        const nextRow = nextVersion?.rows.find(candidate => candidate.id === row.id);
        return !!nextRow && nextRow.estimatedDuration === request.minutes;
      },
    },
  };
}

function planCrewRoleCreate(
  request: Extract<VioletEditRequest, { kind: 'crewRole.create' }>,
  project: Project,
): PlanResult {
  const checked = validateCrewRoleDraft(project, request.label, request.department);
  if ('message' in checked) return { ok: false, message: checked.message, details: checked.details };
  const role = {
    key: checked.key,
    label: checked.label,
    ...(checked.department ? { department: checked.department } : {}),
  };
  const beforeCount = (project.crewRoles || []).length;
  return {
    ok: true,
    plan: {
      request: { kind: 'crewRole.create', label: checked.label, ...(checked.department ? { department: checked.department } : {}) },
      action: { type: 'ADD_CREW_ROLE', payload: { role } },
      summary: `Create crew role “${checked.label}”${checked.department ? ` in ${checked.department}` : ''}?`,
      details: [
        `Project: ${project.title || 'Untitled'}`,
        `Role: ${checked.label}`,
        `Key: ${checked.key}`,
        `Department: ${checked.department || 'Other'}`,
        'Duplicate role names and keys were checked against the live crew roster. Nothing else changes.',
      ],
      warnings: [],
      source: 'Production › Crew Manager',
      verify: after => {
        if (!after) return false;
        const roles = after.crewRoles || [];
        if (roles.length !== beforeCount + 1) return false;
        const created = roles.filter(item => item.key === checked.key);
        if (created.length !== 1) return false;
        const item = created[0];
        return item.label === checked.label && (item.department || '') === (checked.department || '');
      },
    },
  };
}

/** Build a fresh preview plan from the live project; no mutation here. */
export function buildPlan(request: VioletEditRequest, project: Project, heldRowIds?: ReadonlySet<string>): PlanResult {
  if (request.kind === 'day.setCall') return planDaySetCall(request, project, heldRowIds);
  if (request.kind === 'scene.move') return planSceneMove(request, project, heldRowIds);
  if (request.kind === 'scene.moveSelected') return planSelectedMove(request, project, heldRowIds);
  if (request.kind === 'day.addNote') return planDayRowInsert('note', request, project, heldRowIds);
  if (request.kind === 'day.addBreak') return planDayRowInsert('break', request, project, heldRowIds);
  if (request.kind === 'scene.setDuration') return planSceneDuration(request, project, heldRowIds);
  if (request.kind === 'crewRole.create') return planCrewRoleCreate(request, project);
  if (request.kind === 'duplicateSchedule') return buildDuplicateSchedulePlan(request, project, heldRowIds);
  return buildDraftPlan(request, project, heldRowIds) ?? { ok: false, message: 'I cannot prepare that change.' };
}

/** Semantic equality of two live plans (same request, action, values, warnings). */
export function samePlan(a: VioletPlan, b: VioletPlan): boolean {
  return JSON.stringify({
    request: a.request, action: a.action, summary: a.summary, details: a.details, warnings: a.warnings,
  }) === JSON.stringify({
    request: b.request, action: b.action, summary: b.summary, details: b.details, warnings: b.warnings,
  });
}

/** A readable label for the moved/referenced row; handy in tests and errors. */
export function planRowLabel(project: Project, rowId: string): string {
  const version = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  const row = version?.rows.find(r => r.id === rowId);
  return row ? rowLabel(row, project.scenes) : 'Row';
}
