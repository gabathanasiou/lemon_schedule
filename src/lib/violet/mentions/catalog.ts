/** Headless mention catalog built from canonical project models + the Reports
 * field registry (RM-517/522). No React, no raw user token execution. */
import type { Project } from '../../../types';
import { ELEMENT_CATEGORIES } from '../../categories';
import { loadCategoryElements, elementMatchId, boardIdOf, boardLabel } from '../../elements';
import { departmentOrder } from '../../dayCrew';
import { activeBudgetVersion } from '../../budget/model';
import { dayHeading, displayTime } from '../project';
import { buildVioletQueryContext, type VioletQueryContext } from '../query/context';
import { fieldsForSubject, type ScopedField } from '../query/fieldCatalog';
import { categoryLabel } from '../references';
import type { MentionFieldSuggestion, MentionNamespace, MentionSuggestion } from './types';

function elementNamespace(category: string): MentionNamespace {
  if (category === 'cast') return 'cast';
  if (category === 'props') return 'prop';
  if (category === 'set') return 'set';
  return 'element';
}

function duplicateValues(values: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key));
}

function uniqueTokenValue(preferred: string, id: string, duplicates: Set<string>): string {
  return duplicates.has(preferred.trim().toLowerCase()) ? id : preferred;
}

export function buildMentionCatalog(input: Project | VioletQueryContext): MentionSuggestion[] {
  const ctx: VioletQueryContext = 'reportCtx' in input ? input : buildVioletQueryContext(input);
  const project = ctx.project;
  const out: MentionSuggestion[] = [];

  for (const day of ctx.snap.days) {
    out.push({
      namespace: 'day',
      kind: 'day',
      id: day.date,
      label: dayHeading(day),
      token: `@day:${day.chronoDay}`,
      group: 'Days',
      detail: `${displayTime(day.callTime)} call · ${day.scenes.filter(entry => !!entry.scene).length} scenes`,
      extra: { dayNumber: String(day.chronoDay), date: day.date },
    });
  }
  const numberCounts = new Map<string, number>();
  for (const scene of project.scenes || []) {
    const number = String(scene.sceneNumber || '').trim();
    if (number) numberCounts.set(number, (numberCounts.get(number) || 0) + 1);
  }
  for (const scene of project.scenes || []) {
    const label = `Scene ${scene.sceneNumber || '?'}. ${scene.set || scene.description || scene.intExt || 'Untitled'}`;
    const number = String(scene.sceneNumber || '').trim();
    const duplicateNumber = !!number && (numberCounts.get(number) || 0) > 1;
    out.push({
      namespace: 'scene',
      kind: 'scene',
      id: scene.id,
      label,
      token: `@scene:${duplicateNumber || !number ? scene.id : number}`,
      group: 'Scenes',
      detail: [scene.intExt, scene.dayNight, scene.location].filter(Boolean).join(' · '),
      extra: { sceneNumber: String(scene.sceneNumber || '') },
    });
  }
  const categories = [
    ...ELEMENT_CATEGORIES.map(category => category.key),
    ...(project.customCategories || []).map(category => category.key),
  ];
  const seenCategories = new Set<string>();
  for (const category of categories) {
    if (seenCategories.has(category) || category === 'set') continue;
    seenCategories.add(category);
    const elements = loadCategoryElements(project, category);
    const duplicateBoardIds = duplicateValues(elements.map(element => boardIdOf(element, category)));
    for (const element of elements) {
      const name = String(element.name ?? element.id ?? '');
      const boardId = boardIdOf(element, category);
      const id = String(elementMatchId(element, category));
      const ns = elementNamespace(category);
      const tokenValue = uniqueTokenValue(boardId || id, boardId || id, duplicateBoardIds);
      out.push({
        namespace: ns,
        kind: 'element',
        id,
        label: boardLabel(boardId, name),
        token: ns === 'element' ? `@element:${category}:${tokenValue}` : `@${ns}:${tokenValue}`,
        group: categoryLabel(project, category),
        category,
        detail: categoryLabel(project, category),
      });
    }
  }
  const setElements = loadCategoryElements(project, 'set');
  const duplicateSetBoards = duplicateValues(setElements.map(element => boardIdOf(element, 'set')));
  for (const element of setElements) {
    const name = String(element.name ?? element.id ?? '');
    const boardId = boardIdOf(element, 'set');
    const id = String(elementMatchId(element, 'set'));
    out.push({
      namespace: 'set',
      kind: 'element',
      id,
      label: boardLabel(boardId, name),
      token: `@set:${uniqueTokenValue(boardId || id, boardId || id, duplicateSetBoards)}`,
      group: 'Sets',
      category: 'set',
      detail: 'Set',
    });
  }
  const peopleSeen = new Set<string>();
  const allPeople: { roleKey: string; person: { id: string; name: string; roleLabel?: string } }[] = [];
  for (const [roleKey, people] of Object.entries(project.crew || {})) {
    const role = (project.crewRoles || []).find(item => item.key === roleKey);
    for (const person of Array.isArray(people) ? people : []) {
      if (peopleSeen.has(person.id)) continue;
      peopleSeen.add(person.id);
      allPeople.push({ roleKey, person: { ...person, roleLabel: role?.label || roleKey } });
    }
  }
  const duplicateCrewNames = duplicateValues(allPeople.map(entry => String(entry.person.name || '')));
  for (const { roleKey, person } of allPeople) {
    out.push({
      namespace: 'crew',
      kind: 'crew',
      id: person.id,
      label: person.name,
      token: `@crew:${uniqueTokenValue(String(person.name || person.id), person.id, duplicateCrewNames)}`,
      group: 'Crew',
      detail: person.roleLabel || roleKey,
    });
  }
  const duplicateRoleLabels = duplicateValues((project.crewRoles || []).map(role => role.label));
  for (const role of project.crewRoles || []) {
    out.push({
      namespace: 'role',
      kind: 'role',
      id: role.key,
      label: role.label,
      token: `@role:${uniqueTokenValue(role.label, role.key, duplicateRoleLabels)}`,
      group: 'Roles',
      detail: role.department || '',
    });
  }
  for (const department of departmentOrder(project)) {
    if (!department) continue;
    out.push({
      namespace: 'dept',
      kind: 'department',
      id: department,
      label: department,
      token: `@dept:${department}`,
      group: 'Departments',
      detail: 'Crew department',
    });
  }
  const duplicateLocationNames = duplicateValues((project.locations || []).map(location => String(location.name || location.id)));
  for (const location of project.locations || []) {
    const preferred = String(location.name || location.id);
    out.push({
      namespace: 'location',
      kind: 'location',
      id: location.id,
      label: location.name || location.id,
      token: `@location:${uniqueTokenValue(preferred, location.id, duplicateLocationNames)}`,
      group: 'Locations',
      detail: location.type || '',
    });
  }
  if (project.budget) {
    const version = activeBudgetVersion(project.budget);
    if (version) {
      const duplicateLineLabels = duplicateValues((version.lines || []).map(line => String(line.description || line.id)));
      for (const line of version.lines || []) {
        const preferred = String(line.description || line.id);
        out.push({
          namespace: 'line',
          kind: 'budgetLine',
          id: line.id,
          label: line.description || line.id,
          token: `@line:${uniqueTokenValue(preferred, line.id, duplicateLineLabels)}`,
          group: 'Budget lines',
          detail: version.name,
          extra: { versionId: version.id },
        });
      }
      const duplicateAccountNames = duplicateValues((project.budget.accounts || []).map(account => String(account.name || account.id)));
      for (const account of project.budget.accounts || []) {
        const preferred = String(account.name || account.id);
        out.push({
          namespace: 'account',
          kind: 'budgetAccount',
          id: account.id,
          label: `${account.number || ''} ${account.name}`.trim(),
          token: `@account:${uniqueTokenValue(preferred, account.id, duplicateAccountNames)}`,
          group: 'Budget accounts',
          detail: version.name,
        });
      }
      const duplicateGlobals = duplicateValues((project.budget.globals || []).map(global => String(global.symbol || global.id)));
      for (const global of project.budget.globals || []) {
        const preferred = String(global.symbol || global.id);
        out.push({
          namespace: 'global',
          kind: 'global',
          id: global.id,
          label: global.symbol,
          token: `@global:${uniqueTokenValue(preferred, global.id, duplicateGlobals)}`,
          group: 'Budget globals',
          detail: global.system ? 'System global' : 'Project global',
        });
      }
    }
  }
  return out;
}

/** Field suggestions after a bound subject mention (disclosure-filtered). */
export function fieldsForMentionSubject(ctx: VioletQueryContext, kind: string, category?: string): MentionFieldSuggestion[] {
  let scoped: ScopedField[] = [];
  switch (kind) {
    case 'day': scoped = fieldsForSubject(ctx, 'days'); break;
    case 'scene': scoped = fieldsForSubject(ctx, 'scenes'); break;
    case 'cast': scoped = fieldsForSubject(ctx, 'cast'); break;
    case 'element':
      scoped = category === 'cast'
        ? fieldsForSubject(ctx, 'cast')
        : fieldsForSubject(ctx, 'elements', category);
      break;
    case 'crew': scoped = fieldsForSubject(ctx, 'crew'); break;
    case 'department': scoped = fieldsForSubject(ctx, 'departments'); break;
    case 'location': scoped = fieldsForSubject(ctx, 'locations'); break;
    case 'budgetLine': scoped = fieldsForSubject(ctx, 'budgetLines'); break;
    case 'budgetAccount': scoped = fieldsForSubject(ctx, 'budget'); break;
    case 'global': scoped = fieldsForSubject(ctx, 'production'); break;
    default: scoped = fieldsForSubject(ctx, 'production'); break;
  }
  return scoped.map(field => ({ scope: field.scope, key: field.key, label: field.label, group: field.group, scopedId: field.id }));
}

export function fieldMentionSuggestions(ctx: VioletQueryContext): MentionSuggestion[] {
  const seen = new Set<string>();
  const out: MentionSuggestion[] = [];
  const subjects = ['scenes', 'days', 'cast', 'crew', 'departments', 'locations', 'budgetLines', 'production'] as const;
  for (const subject of subjects) {
    for (const field of fieldsForSubject(ctx, subject)) {
      if (seen.has(field.id)) continue;
      seen.add(field.id);
      out.push({
        namespace: 'field',
        kind: 'field',
        id: field.id,
        label: field.label,
        token: `@field:${field.scope}.${field.key}`,
        group: `Fields · ${field.group} (${field.scope})`,
        detail: field.scope,
        extra: { scope: field.scope, key: field.key },
      });
    }
  }
  return out;
}

