/** Shared crew card facts: department, rate label and schedule lookup. */
import type { CrewPerson, CrewRole, Project } from '../../types';
import { computeBudget } from '../budget/calc';
import { defaultBudgetSettingsForProject } from '../budget/currencyDefaults';
import { crewRoleGroup } from '../crewCatalog';
import { formatMoneyExact } from './calculate';
import type { DayView } from '../dayViewModel';

export function crewDepartmentLabel(project: Project, role: CrewRole | undefined): string {
  if (!role) return 'Other';
  return crewRoleGroup(role) || role.department || 'Other';
}

export function crewRateLabel(project: Project, person: Pick<CrewPerson, 'rateCents' | 'rateUnit'>): string | null {
  if (person.rateCents == null || !Number.isFinite(person.rateCents)) return null;
  const settings = computeBudget(project)?.settings ?? defaultBudgetSettingsForProject(project);
  const suffix = person.rateUnit === 'hour' ? '/hr' : person.rateUnit === 'flat' ? ' flat' : '/day';
  return `${formatMoneyExact(person.rateCents, settings)}${suffix}`;
}


/** Normalize a role phrase/label so 1st AD ↔ First Assistant Director ↔ firstAD. */
export function roleMatchKey(value: string): string {
  let text = value.trim().toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  text = text
    .replace(/^first/, '1st')
    .replace(/^second/, '2nd')
    .replace(/^third/, '3rd')
    .replace(/\bfirst\b/g, '1st')
    .replace(/\bsecond\b/g, '2nd')
    .replace(/\bthird\b/g, '3rd');
  text = text
    .replace(/\b(1st|2nd|3rd)\s+(?:assistant\s+)?director\b/g, '$1 ad')
    .replace(/\b(1st|2nd|3rd)\s+(?:assistant\s+)?camera\b/g, '$1 ac')
    .replace(/\bdirector\s+of\s+photography\b/g, 'dop')
    .replace(/\b(?:dp|dop)\b/g, 'dop')
    .replace(/\bproduction\s+manager\b/g, 'pm');
  return text.replace(/[^a-z0-9]/g, '');
}

export function findCrewRole(project: Project, phrase: string): CrewRole | null {
  const wanted = roleMatchKey(phrase.replace(/^the\s+/i, ''));
  if (!wanted) return null;
  return (project.crewRoles || []).find(role =>
    roleMatchKey(role.label) === wanted || roleMatchKey(role.key) === wanted) ?? null;
}

export function findCrewPerson(project: Project, personId: string, roleKey?: string): { person: CrewPerson; role?: CrewRole } | null {
  const keys = roleKey ? [roleKey, ...Object.keys(project.crew || {}).filter(key => key !== roleKey)] : Object.keys(project.crew || {});
  for (const key of keys) {
    const person = (project.crew?.[key] || []).find(item => String(item.id) === String(personId));
    if (person) return { person, role: (project.crewRoles || []).find(role => role.key === key) };
  }
  return null;
}

/** Find one crew person (or role) and the shoot days they work. Used by
 *  “Which days is <crew name> working?” and role follow-up chips. */
export function crewWorkingDays(
  project: Project,
  snap: { days: DayView[] },
  phrase: string,
): { label: string; days: DayView[] } | null {
  const wanted = phrase.trim().replace(/^(?:the\s+)?crew(?:\s+member)?\s+/i, '').replace(/^the\s+/i, '').trim().toLowerCase();
  if (!wanted) return null;
  const roles = project.crewRoles || [];
  const role = findCrewRole(project, wanted);
  if (role) {
    const personIds = new Set((project.crew?.[role.key] || []).map(person => String(person.id)));
    const days = snap.days.filter(day => day.crew.some(slot =>
      !slot.noCall && (slot.role === role.key || personIds.has(String(slot.person.id)))));
    return { label: role.label, days };
  }
  const people: { id: string; name: string; roleLabel: string }[] = [];
  for (const [roleKey, list] of Object.entries(project.crew || {})) {
    const roleDef = roles.find(candidate => candidate.key === roleKey);
    for (const person of Array.isArray(list) ? list : []) {
      people.push({ id: String(person.id), name: person.name || '', roleLabel: roleDef?.label || roleKey });
    }
  }
  const exact = people.filter(person => person.name.toLowerCase() === wanted || person.id.toLowerCase() === wanted);
  const matches = exact.length ? exact : people.filter(person => {
    const name = person.name.toLowerCase();
    return name.startsWith(wanted) || name.split(/\s+/).some(word => word.startsWith(wanted));
  });
  if (matches.length !== 1) return null;
  const person = matches[0];
  const days = snap.days.filter(day => day.crew.some(slot => !slot.noCall && String(slot.person.id) === person.id));
  return { label: person.name, days };
}
