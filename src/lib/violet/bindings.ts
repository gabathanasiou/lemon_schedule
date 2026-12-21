/** Scope-bound subject references (RM-513).
 *
 * One canonical identity model for selection/follow-up subjects and for the
 * typed mention bindings built in RM-517/522. A ref is only usable in the
 * project/scope that captured it and while its live target still exists. */
import type { Project } from '../../types';
import { loadCategoryElements, elementMatchId } from '../elements';
import { findDay, snapshotSchedule } from './project';
import { departmentOrder } from '../dayCrew';
import { activeBudgetVersion } from '../budget/model';
import { getReportFieldDefs } from '../reportFields';
import { isFieldDisclosed } from './query/disclosure';

const SYNTHETIC_DISCLOSED_FIELDS = new Set([
  'scenes:location', 'scenes:castCount',
  'days:hours', 'days:hoursText', 'days:location', 'days:conflicts', 'days:dateLabel',
]);

export type SubjectRefKind =
  | 'day' | 'scene' | 'element' | 'crew' | 'role' | 'department'
  | 'location' | 'budgetLine' | 'budgetAccount' | 'global' | 'field';

export interface VioletSubjectRef {
  kind: SubjectRefKind;
  /** Stable target identity (scene id, day date, cast Board ID, role key, etc.). */
  id: string;
  label: string;
  projectId: string;
  scopeKey: string;
  category?: string;
  /** Optional extra identity (day section, budget version id, field scope/key). */
  extra?: Record<string, string>;
}

export function captureSubjectRef(
  ref: Omit<VioletSubjectRef, 'projectId' | 'scopeKey'>,
  project: Project,
  scopeKey: string,
): VioletSubjectRef {
  return { ...ref, projectId: project.id || '', scopeKey };
}

export type SubjectRefCheck =
  | { ok: true; label: string }
  | { ok: false; reason: string };

/** Revalidate a bound reference against the live project and current scope. */
export function validateSubjectRef(project: Project | null, scopeKey: string, ref: VioletSubjectRef): SubjectRefCheck {
  if (!project) return { ok: false, reason: 'Open a project to use that reference.' };
  if (ref.scopeKey !== scopeKey || ref.projectId !== (project.id || '')) {
    return { ok: false, reason: 'That reference belongs to another project or view. Choose it again.' };
  }
  if (ref.kind === 'day') {
    const day = findDay(snapshotSchedule(project), ref.id);
    return day ? { ok: true, label: ref.label || `Day ${day.chronoDay}` } : { ok: false, reason: 'That shoot day is no longer in the active schedule.' };
  }
  if (ref.kind === 'scene') {
    const matches = (project.scenes || []).filter(candidate => candidate.id === ref.id);
    if (matches.length > 1) return { ok: false, reason: 'That scene id is ambiguous. Choose it again.' };
    return matches.length === 1 ? { ok: true, label: ref.label } : { ok: false, reason: 'That scene is no longer in the project.' };
  }
  if (ref.kind === 'element') {
    const category = ref.category || 'cast';
    const elements = loadCategoryElements(project, category);
    const found = elements.some(element => String(category === 'cast' ? element.id : elementMatchId(element, category)) === String(ref.id));
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That element is no longer in the project.' };
  }
  if (ref.kind === 'crew') {
    const found = Object.values(project.crew || {}).some(list => Array.isArray(list) && list.some(person => person.id === ref.id));
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That crew person is no longer in the roster.' };
  }
  if (ref.kind === 'role') {
    const found = (project.crewRoles || []).some(role => role.key === ref.id);
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That crew role no longer exists.' };
  }
  if (ref.kind === 'location') {
    const found = (project.locations || []).some(location => location.id === ref.id);
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That location is no longer in the project.' };
  }
  if (ref.kind === 'budgetLine') {
    const version = project.budget ? activeBudgetVersion(project.budget) : undefined;
    if (!version) return { ok: false, reason: 'That budget version is no longer active. Choose the line again.' };
    if (ref.extra?.versionId && ref.extra.versionId !== version.id) {
      return { ok: false, reason: 'That budget line belongs to another budget version. Choose it again.' };
    }
    const found = (version.lines || []).some(line => line.id === ref.id);
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That budget line is no longer in the active budget version.' };
  }
  if (ref.kind === 'budgetAccount') {
    const found = (project.budget?.accounts || []).some(account => account.id === ref.id);
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That budget account no longer exists.' };
  }
  if (ref.kind === 'global') {
    const found = (project.budget?.globals || []).some(global => global.id === ref.id || global.symbol === ref.id);
    return found ? { ok: true, label: ref.label } : { ok: false, reason: 'That budget global no longer exists.' };
  }
  if (ref.kind === 'department') {
    const resolution = departmentOrder(project).some(name => name.toLowerCase() === ref.id.toLowerCase());
    return resolution ? { ok: true, label: ref.label } : { ok: false, reason: 'That crew department no longer exists.' };
  }
  if (ref.kind === 'field') {
    const scoped = ref.id.trim();
    const split = /^([^:]+):(.+)$/.exec(scoped);
    if (!split) {
      const defs = getReportFieldDefs(project).filter(field => field.key === scoped);
      const synthetic = [...SYNTHETIC_DISCLOSED_FIELDS].filter(id => id.endsWith(`:${scoped}`));
      if (defs.length === 1 && synthetic.length === 0) {
        if (!isFieldDisclosed(defs[0])) return { ok: false, reason: 'That field is not available for reads.' };
        return { ok: true, label: ref.label || defs[0].label };
      }
      if (defs.length === 0 && synthetic.length === 1) return { ok: true, label: ref.label || scoped };
      return { ok: false, reason: 'Use a scope-qualified field reference such as scenes.pageCount.' };
    }
    const [, scope, key] = split;
    if ((ref.extra?.scope && ref.extra.scope !== scope) || (ref.extra?.key && ref.extra.key !== key)) {
      return { ok: false, reason: 'That field reference is no longer valid. Choose it again.' };
    }
    if (SYNTHETIC_DISCLOSED_FIELDS.has(scoped)) return { ok: true, label: ref.label || key };
    const def = getReportFieldDefs(project).find(field => field.scope === scope && field.key === key);
    if (!def) return { ok: false, reason: 'That field is no longer in this project.' };
    if (!isFieldDisclosed(def)) return { ok: false, reason: 'That field is not available for reads.' };
    return { ok: true, label: ref.label || def.label };
  }
  return { ok: false, reason: 'Unsupported subject reference.' };
}
