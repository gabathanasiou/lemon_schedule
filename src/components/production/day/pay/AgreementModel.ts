import type { Project } from '../../../../types';
import type { PayAssignment, PayProfile, PayRate, PaySettings } from '../../../../lib/payTypes';
import { isPaySettings, starterPayProfiles } from '../../../../lib/payProfiles';
import { budgetPayRates } from '../../../../lib/dailyReportRates';
import { boardLabel } from '../../../../lib/elements';
import { departmentOrder } from '../../../../lib/dayCrew';
import { crewRoleGroup } from '../../../../lib/crewCatalog';

/**
 * RM-361 wave 3 — pure read/write helpers for the project-level pay
 * agreements manager (plan §7). Department and individual overrides live in
 * `settings.departments[dept]` and `settings.people['crew:<personId>' |
 * 'cast:<boardId>']`. Nothing here captures snapshots, touches Budget or
 * rewrites historical report terms.
 */

export type AgreementKind = 'department' | 'crew' | 'cast';

export interface AgreementTarget {
  /** Picker/settings-safe identity: `department:<name>`, `crew:<id>`, `cast:<id>`. */
  id: string;
  kind: AgreementKind;
  /** The key inside `settings.departments` or `settings.people`. */
  settingsKey: string;
  label: string;
  detail: string;
  groupKey: string;
  /** Crew/cast identity for linked-Budget lookup and roster matching. */
  personId?: string;
  /** First listed crew role (label/detail). */
  roleKey?: string;
  /** Every crew role the person holds — an individual's linked Budget line
   *  counts whichever of their roles it is linked under. */
  roleKeys?: string[];
  dept?: string;
  /** True when the settings key no longer matches anyone in the project roster. */
  stale?: boolean;
}

export const DEPARTMENTS_GROUP = '__departments';
export const CAST_GROUP = '__cast';
export const STALE_GROUP = '__stale';
const crewGroupKey = (dept: string) => `crew-dept:${dept}`;

export function crewPersonKey(personId: string): string {
  return `crew:${personId}`;
}

export function castPersonKey(castId: string): string {
  return `cast:${castId}`;
}

/** Every assignable department or person, grouped for the searchable picker. */
export function buildAgreementTargets(project: Project, settings: PaySettings): AgreementTarget[] {
  const targets: AgreementTarget[] = [];

  const extraDepts = Object.keys(settings.departments || {});
  for (const dept of departmentOrder(project, extraDepts)) {
    targets.push({
      id: `department:${dept}`,
      kind: 'department',
      settingsKey: dept,
      label: dept,
      detail: 'Department',
      groupKey: DEPARTMENTS_GROUP,
      dept,
    });
  }

  const seenPeople = new Set<string>();
  const crewTargetsByKey = new Map<string, AgreementTarget>();
  const crewDepts: string[] = [];
  for (const role of project.crewRoles || []) {
    const dept = crewRoleGroup(role);
    for (const person of project.crew?.[role.key] || []) {
      if (!person?.id) continue;
      const key = crewPersonKey(person.id);
      if (seenPeople.has(key)) {
        const existing = crewTargetsByKey.get(key);
        if (existing && role.key && !existing.roleKeys?.includes(role.key)) {
          existing.roleKeys = [...(existing.roleKeys || []), role.key];
        }
        continue;
      }
      seenPeople.add(key);
      if (!crewDepts.includes(dept)) crewDepts.push(dept);
      const target: AgreementTarget = {
        id: key,
        kind: 'crew',
        settingsKey: key,
        label: person.name || 'Unnamed crew',
        detail: `${role.label || role.key} · ${dept}`,
        groupKey: crewGroupKey(dept),
        personId: person.id,
        roleKey: role.key,
        roleKeys: role.key ? [role.key] : [],
        dept,
      };
      crewTargetsByKey.set(key, target);
      targets.push(target);
    }
  }

  for (const member of project.castMembers || []) {
    const id = String(member?.id ?? '').trim();
    if (!id) continue;
    const key = castPersonKey(id);
    if (seenPeople.has(key)) continue;
    seenPeople.add(key);
    targets.push({
      id: key,
      kind: 'cast',
      settingsKey: key,
      label: boardLabel(id, member.name || 'Unnamed cast'),
      detail: `Cast · Board ID ${id}`,
      groupKey: CAST_GROUP,
      personId: id,
    });
  }

  // Keep orphaned settings visible so they can be cleared to inherit rather
  // than silently disappearing from the manager.
  for (const key of Object.keys(settings.people || {})) {
    if (seenPeople.has(key)) continue;
    const kind: AgreementKind = key.startsWith('cast:') ? 'cast' : 'crew';
    targets.push({
      id: key,
      kind,
      settingsKey: key,
      label: key.slice(key.indexOf(':') + 1) || key,
      detail: 'Not in project roster',
      groupKey: STALE_GROUP,
      personId: key.slice(key.indexOf(':') + 1),
      stale: true,
    });
  }

  return [...targets.filter(t => t.groupKey === DEPARTMENTS_GROUP),
    ...crewDepts.flatMap(dept => targets.filter(t => t.groupKey === crewGroupKey(dept))),
    ...targets.filter(t => t.groupKey === CAST_GROUP),
    ...targets.filter(t => t.groupKey === STALE_GROUP)];
}

export function groupLabelOf(target: AgreementTarget): string {
  if (target.groupKey === DEPARTMENTS_GROUP) return 'Departments';
  if (target.groupKey === CAST_GROUP) return 'Cast';
  if (target.groupKey === STALE_GROUP) return 'Not in roster';
  return target.groupKey.slice('crew-dept:'.length);
}

export function findProfile(settings: PaySettings, id: string | undefined): PayProfile | undefined {
  if (!id) return undefined;
  return settings.profiles.find(profile => profile.id === id);
}

export function defaultProfileOf(settings: PaySettings, kind: 'crew' | 'cast'): PayProfile {
  const starter = starterPayProfiles();
  return findProfile(settings, kind)
    ?? starter.find(profile => profile.id === kind)
    ?? starter[kind === 'crew' ? 0 : 1];
}

export function activeProfiles(settings: PaySettings): PayProfile[] {
  return settings.profiles.filter(profile => !profile.retired);
}

/** The profile a target actually uses today (assignment → department → default). */
export function resolvedProfileOf(settings: PaySettings, target: AgreementTarget): {
  profile: PayProfile;
  source: string;
} {
  if (target.kind === 'department') {
    const assigned = findProfile(settings, settings.departments?.[target.settingsKey]);
    if (assigned) return { profile: assigned, source: 'Department agreement' };
    return { profile: defaultProfileOf(settings, 'crew'), source: 'Crew default' };
  }
  const assignment = settings.people?.[target.settingsKey];
  const individual = findProfile(settings, assignment?.profileId);
  if (individual) return { profile: individual, source: 'Individual agreement' };
  if (target.kind === 'crew') {
    const dept = target.dept;
    const department = dept ? findProfile(settings, settings.departments?.[dept]) : undefined;
    if (department) return { profile: department, source: `Department default (${dept})` };
    return { profile: defaultProfileOf(settings, 'crew'), source: 'Crew default' };
  }
  return { profile: defaultProfileOf(settings, 'cast'), source: 'Cast default' };
}

export function currentProfileIdOf(settings: PaySettings, target: AgreementTarget): string | undefined {
  if (target.kind === 'department') return settings.departments?.[target.settingsKey];
  return settings.people?.[target.settingsKey]?.profileId;
}

export function currentRateOf(settings: PaySettings, target: AgreementTarget): PayRate | undefined {
  if (target.kind === 'department') return undefined;
  return settings.people?.[target.settingsKey]?.rate;
}

function cleanAssignment(assignment: PayAssignment): PayAssignment | undefined {
  const next: PayAssignment = {};
  if (assignment.profileId) next.profileId = assignment.profileId;
  if (assignment.rate) next.rate = assignment.rate;
  if (assignment.disposition) next.disposition = assignment.disposition;
  return Object.keys(next).length > 0 ? next : undefined;
}

function withPeople(settings: PaySettings, people: Record<string, PayAssignment>): PaySettings {
  const next: PaySettings = { ...settings };
  if (Object.keys(people).length > 0) next.people = people;
  else delete next.people;
  return next;
}

/** Set or clear one department's overtime profile (null clears to inherit). */
export function setDepartmentProfile(
  settings: PaySettings,
  dept: string,
  profileId: string | null,
): PaySettings {
  const departments = { ...(settings.departments || {}) };
  if (profileId) departments[dept] = profileId;
  else delete departments[dept];
  const next: PaySettings = { ...settings };
  if (Object.keys(departments).length > 0) next.departments = departments;
  else delete next.departments;
  return next;
}

/** Set or clear one person's overtime profile (null clears to inherit). */
export function setPersonProfile(
  settings: PaySettings,
  key: string,
  profileId: string | null,
): PaySettings {
  const existing = settings.people?.[key] || {};
  const updated: PayAssignment = { ...existing };
  if (profileId) updated.profileId = profileId;
  else delete updated.profileId;
  const cleaned = cleanAssignment(updated);
  const people = { ...(settings.people || {}) };
  if (cleaned) people[key] = cleaned;
  else delete people[key];
  return withPeople(settings, people);
}

/** Set or clear one person's explicit agreement rate (null clears to linked Budget). */
export function setPersonRate(
  settings: PaySettings,
  key: string,
  rate: PayRate | null,
): PaySettings {
  const existing = settings.people?.[key] || {};
  const updated: PayAssignment = { ...existing };
  if (rate) updated.rate = rate;
  else delete updated.rate;
  const cleaned = cleanAssignment(updated);
  const people = { ...(settings.people || {}) };
  if (cleaned) people[key] = cleaned;
  else delete people[key];
  return withPeople(settings, people);
}

/** Validate a candidate settings object before it reaches the store action. */
export function isValidAgreementSettings(settings: PaySettings): boolean {
  return isPaySettings(settings);
}

export function baseCurrencyOf(project: Project): string {
  const code = project.budget?.settings?.currency;
  return typeof code === 'string' && code.trim() ? code.trim().toUpperCase() : 'USD';
}

export function currencyOptionsFor(project: Project, extra?: string): { v: string; l: string }[] {
  const base = baseCurrencyOf(project);
  const linked = String(extra || '').trim().toUpperCase();
  const codes: string[] = [base];
  const add = (raw: string | undefined) => {
    const code = String(raw || '').trim().toUpperCase();
    if (code && !codes.includes(code)) codes.push(code);
  };
  for (const currency of project.budget?.currencies || []) add(currency.code);
  add(linked);
  return codes.map(code => ({
    v: code,
    l: code === base ? `${code} (base)` : code === linked ? `${code} (Budget)` : code,
  }));
}

/** Linked Budget rate lookup for one individual target (never for departments). */
export function linkedBudgetRateOf(
  project: Project,
  target: AgreementTarget,
): { rate?: PayRate; issue?: string } | null {
  if (target.kind === 'department' || target.stale || !target.personId) return null;
  const lookup = budgetPayRates(project);
  return target.kind === 'crew'
    ? lookup('crew', target.personId, target.roleKeys?.length ? target.roleKeys : target.roleKey)
    : lookup('cast', target.personId);
}

/** Default rate seeded by "Add personal rate": base currency, FX 1, explicit 0. */
export function defaultPersonalRate(project: Project, linked?: PayRate): PayRate {
  return {
    unit: linked?.unit ?? 'day',
    cents: 0,
    currency: baseCurrencyOf(project),
    fx: 1,
  };
}
