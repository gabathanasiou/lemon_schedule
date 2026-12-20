/** Edit plans for Violet — every preview is recomputed from live project state. */
import type { Project } from '../../types';
import type { Action } from '../../store/reducer';
import { moveRowBlockToSection } from '../spatialRowMove';
import { dayHeading, displayTime, findDay, governingDaybreak, nonShootOn, snapshotSchedule, type ScheduleSnapshot } from './project';
import { formatDateKey } from './dates';
import { rowLabel, sceneLabel as formatSceneLabel } from '../a11yLabels';

export type VioletEditRequest =
  | { kind: 'day.setCall'; date: string; time: string }
  | { kind: 'scene.move'; sceneNumber: string; date: string };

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
  const matches = (project.scenes || []).filter(s => String(s.sceneNumber ?? '').trim().toLowerCase() === wanted);
  if (matches.length === 0) return { ok: false, message: `I could not find scene ${request.sceneNumber} in this project.` };
  if (matches.length > 1) {
    return {
      ok: false,
      message: `More than one scene is numbered ${request.sceneNumber}. I will not guess which one to move.`,
      details: matches.map(s => `${formatSceneLabel(s)}: ${s.description || s.id}`),
    };
  }
  const scene = matches[0];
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

  return {
    ok: true,
    plan: {
      request,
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

/** Build a fresh preview plan from the live project; no mutation here. */
export function buildPlan(request: VioletEditRequest, project: Project, heldRowIds?: ReadonlySet<string>): PlanResult {
  if (request.kind === 'day.setCall') return planDaySetCall(request, project, heldRowIds);
  return planSceneMove(request, project, heldRowIds);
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
