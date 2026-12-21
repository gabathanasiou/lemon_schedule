/** One lazy request-scoped context for schema-backed Violet reads (RM-517). */
import type { Project, ScheduleVersion, CalendarVersion } from '../../../types';
import { buildReportCtx, getElementsFor, reportSceneInfoFor, type ReportCtx, type ReportSceneInfo } from '../../reportData';
import { getReportFieldDefs, type ReportFieldDef } from '../../reportFields';
import { snapshotSchedule, type ScheduleSnapshot } from '../project';

export interface VioletQueryContext {
  project: Project;
  snap: ScheduleSnapshot;
  version: ScheduleVersion;
  calendarVersion: CalendarVersion;
  reportCtx: ReportCtx;
  fields: ReportFieldDef[];
  /** Scope-qualified identity → definition (pageCount exists in two scopes). */
  fieldByScopedId: Map<string, ReportFieldDef>;
  fieldsByScope: Map<string, ReportFieldDef[]>;
  allSceneInfos: ReportSceneInfo[];
  sceneInfoById: Map<string, ReportSceneInfo>;
}

export function scopedFieldId(scope: string, key: string): string {
  return `${scope}:${key}`;
}

export function buildVioletQueryContext(project: Project): VioletQueryContext {
  const snap = snapshotSchedule(project);
  const version = project.versions.find(candidate => candidate.id === snap.versionId) || project.versions[0];
  const calendarVersion = project.calendarVersions.find(candidate => candidate.id === snap.calendarVersionId) || project.calendarVersions[0];
  const reportCtx = buildReportCtx(project, version, calendarVersion, {
    sections: snap.sections,
    computedRows: snap.computedRows,
  });
  const fields = getReportFieldDefs(project);
  const fieldByScopedId = new Map<string, ReportFieldDef>();
  const fieldsByScope = new Map<string, ReportFieldDef[]>();
  for (const field of fields) {
    const id = scopedFieldId(field.scope, field.key);
    if (!fieldByScopedId.has(id)) fieldByScopedId.set(id, field);
    const list = fieldsByScope.get(field.scope) || [];
    list.push(field);
    fieldsByScope.set(field.scope, list);
  }
  // Project-wide scene infos: scheduled stripboard order first, then Boneyard/
  // off-board scenes (reports' `scenes` collection is scheduled-only).
  const seen = new Set<string>();
  const allSceneInfos: ReportSceneInfo[] = [];
  for (const info of reportCtx.sceneInfos) {
    seen.add(info.scene.id);
    allSceneInfos.push(info);
  }
  for (const scene of project.scenes || []) {
    if (seen.has(scene.id)) continue;
    const info = reportSceneInfoFor(reportCtx, scene.id);
    if (info) allSceneInfos.push(info);
  }
  const sceneInfoById = new Map(allSceneInfos.map(info => [info.scene.id, info]));
  // Materialise element caches once; getElementsFor is registry-cached on ctx.
  getElementsFor(reportCtx, 'cast');
  return {
    project, snap, version, calendarVersion, reportCtx, fields, fieldByScopedId, fieldsByScope,
    allSceneInfos, sceneInfoById,
  };
}
