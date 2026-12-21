/** Pure in-memory draft and handoff views for Violet (RM-505). Drafts never
 * mutate the project; the owning editor owns saving, while crew-role drafts
 * may be promoted to the separately guarded plan pipeline. */
import type { Project } from '../../types';
import { ELEMENT_CATEGORIES, getFieldItems } from '../categories';
import { boardLabel, boardIdOf, elementMatchId, loadCategoryElements } from '../elements';
import { CREW_DEPARTMENT_NAMES, crewRoleGroup, slugifyCrewRoleLabel } from '../crewCatalog';
import { isPropagationLink, linkSignature } from '../links';
import { categoryLabel } from './references';
import { isRedactedRate } from './money';
import type { ElementReference } from './references';
import { linksForElement } from './queries';

export interface VioletDraftField {
  id: string;
  label: string;
  value: string;
  hint?: string;
}

export interface VioletDraftView {
  kind: 'crewRole' | 'booking' | 'link' | 'rule';
  title: string;
  summary: string;
  fields: VioletDraftField[];
  warnings: string[];
  handoff?: { label: string; target: string };
}

export type DraftResult = { ok: true; draft: VioletDraftView } | { ok: false; message: string; details?: string[] };

export interface CrewRoleDraft {
  ok: true;
  label: string;
  key: string;
  department?: string;
}
export type CrewRoleResult = CrewRoleDraft | { ok: false; message: string; details?: string[] };

/** Validate one crew-role draft without changing project state. */
export function validateCrewRoleDraft(project: Project, rawLabel: string, rawDepartment?: string): CrewRoleResult {
  const label = String(rawLabel || '').trim();
  if (!label) return { ok: false, message: 'Give the crew role a name.' };
  if (label.length > 80) return { ok: false, message: 'Keep crew role names under 80 characters.' };
  const key = slugifyCrewRoleLabel(label);
  if (!key) return { ok: false, message: 'Use letters or numbers in the crew role name.' };
  const roles = project.crewRoles || [];
  const duplicate = roles.find(role =>
    role.key === key || role.label.trim().toLowerCase() === label.toLowerCase());
  if (duplicate) {
    return { ok: false, message: `A crew role named “${duplicate.label}” already exists.`, details: [`Existing key: ${duplicate.key}`] };
  }
  const departmentText = String(rawDepartment || '').trim();
  let department: string | undefined;
  if (departmentText) {
    const available = [...new Set([
      ...CREW_DEPARTMENT_NAMES,
      ...roles.map(role => crewRoleGroup(role)),
    ])].filter(name => name && name !== 'Other');
    const match = available.find(name => name.toLowerCase() === departmentText.toLowerCase());
    if (!match) {
      return {
        ok: false,
        message: `“${departmentText}” is not a known crew department.`,
        details: [`Available departments: ${available.join(', ')}`],
      };
    }
    if (match !== 'Other') department = match;
  }
  return { ok: true, label, key, ...(department ? { department } : {}) };
}

export function draftCrewRole(project: Project, rawLabel: string, rawDepartment?: string): DraftResult {
  const checked = validateCrewRoleDraft(project, rawLabel, rawDepartment);
  if ('message' in checked) return checked;
  return {
    ok: true,
    draft: {
      kind: 'crewRole',
      title: `New crew role · ${checked.label}`,
      summary: `Crew role draft for ${checked.label}; nothing has been created.`,
      fields: [
        { id: 'label', label: 'Role name', value: checked.label },
        { id: 'key', label: 'Role key', value: checked.key },
        { id: 'department', label: 'Department', value: checked.department || 'Other' },
        { id: 'categories', label: 'Element categories', value: 'Not set here — edit in Crew Manager' },
      ],
      warnings: [],
      handoff: { label: 'Open Crew Manager', target: 'crew' },
    },
  };
}

export function draftBookingTerms(project: Project, ref: ElementReference, proposedTerms?: string): DraftResult {
  if (ref.category !== 'cast') {
    return { ok: false, message: `Booking terms apply to cast members; ${ref.label} is a ${ref.categoryLabel}.` };
  }
  const member = (project.castMembers || []).find(item => String(item.id) === String(ref.key));
  if (!member) return { ok: false, message: `${ref.label} is no longer in the cast roster.` };
  const terms = String(proposedTerms || '').trim();
  if (terms.length > 120) return { ok: false, message: 'Keep booking terms under 120 characters.' };
  const warnings: string[] = [
    'Draft only: the cast booking editor saves changes; Violet does not post pay or change rates here.',
  ];
  if (!terms) warnings.push('No proposed terms were typed; the current recorded terms are shown.');
  return {
    ok: true,
    draft: {
      kind: 'booking',
      title: `Booking terms · ${ref.label}`,
      summary: `Booking terms draft for ${ref.label}; nothing has been changed.`,
      fields: [
        { id: 'cast', label: 'Cast', value: ref.label },
        { id: 'boardId', label: 'Board ID', value: member.id },
        { id: 'rate', label: 'Current rate', value: isRedactedRate(member.rate, member.per) ? 'Redacted' : member.rate || 'Unset' },
        { id: 'per', label: 'Current per', value: isRedactedRate(member.rate, member.per) ? 'Redacted' : member.per || 'Unset' },
        ...(terms ? [{ id: 'proposed', label: 'Proposed terms', value: terms, hint: 'Enter in the cast booking editor after checking' }] : []),
      ],
      warnings,
      handoff: { label: 'Open Element Manager', target: 'element manager' },
    },
  };
}

export function draftLinkedReview(project: Project, ref: ElementReference): DraftResult {
  const links = linksForElement(project, ref);
  const outgoing = links.filter(link => link.direction === 'out');
  const incoming = links.filter(link => link.direction === 'in');
  const propagating = links.filter(link => link.propagation);
  const dangling = links.filter(link => link.dangling);
  const warnings = [
    ...dangling.map(link => `Dangling link target: ${link.target}`),
    ...(propagating.length
      ? [`${propagating.length} element → element link${propagating.length === 1 ? '' : 's'} propagate into scenes.`]
      : []),
    'Review only: links are changed in the Element Manager / Link Manager.',
  ];
  return {
    ok: true,
    draft: {
      kind: 'link',
      title: `Linked-element review · ${ref.label}`,
      summary: `${links.length} link${links.length === 1 ? '' : 's'} involve ${ref.label}; nothing was changed.`,
      fields: [
        { id: 'element', label: 'Element', value: `${ref.label} (${ref.categoryLabel})` },
        { id: 'outgoing', label: 'Outgoing', value: String(outgoing.length) },
        { id: 'incoming', label: 'Incoming', value: String(incoming.length) },
        { id: 'propagating', label: 'Scene-propagating', value: String(propagating.length) },
        { id: 'associations', label: 'Associations', value: String(links.length - propagating.length) },
        ...(links.length
          ? [{
              id: 'links',
              label: 'Links',
              value: links.slice(0, 6).map(link => `${link.direction === 'out' ? '→' : '←'} ${link.target} (${link.propagation ? 'propagates' : 'association'})`).join('; ')
                + (links.length > 6 ? `; …and ${links.length - 6} more` : ''),
            }]
          : []),
      ],
      warnings,
      handoff: { label: 'Open Element Manager', target: 'element manager' },
    },
  };
}

export function draftLink(project: Project, anchor: ElementReference, linked: ElementReference): DraftResult {
  if (anchor.category === linked.category && anchor.key.toLowerCase() === linked.key.toLowerCase()) {
    return { ok: false, message: 'Cannot link an element to itself.' };
  }
  if (linked.category === 'set') {
    return {
      ok: false,
      message: 'Sets can own links but cannot be a link target. Choose another element as the linked target.',
      details: ['Link endpoints: a set may be the anchor only; target cast, props, crew, department or location records instead.'],
    };
  }
  const candidate = {
    id: 'draft',
    anchorKind: 'element' as const,
    anchorCategory: anchor.category,
    anchorValue: anchor.key,
    linkedKind: 'element' as const,
    linkedCategory: linked.category,
    linkedValue: linked.key,
  };
  const signature = linkSignature(candidate);
  const reverseSignature = linkSignature({
    ...candidate,
    anchorKind: 'element', anchorCategory: linked.category, anchorValue: linked.key,
    linkedKind: 'element', linkedCategory: anchor.category, linkedValue: anchor.key,
  });
  const existing = (project.links || []).filter(link => link.anchorKind === 'element' && link.linkedKind === 'element');
  const duplicate = existing.find(link => linkSignature(link) === signature);
  if (duplicate) {
    return {
      ok: false,
      message: `That link already exists: ${anchor.label} → ${linked.label}.`,
      details: [`Existing link id: ${duplicate.id}`],
    };
  }
  const reverseExists = existing.some(link => linkSignature(link) === reverseSignature);
  const warnings = [
    ...(isPropagationLink(candidate) ? ['Element → element links can propagate scene elements; review the change in the Link Manager before saving.'] : []),
    ...(reverseExists ? [`A reverse link already exists (${linked.label} → ${anchor.label}); links are directional.`] : []),
    'Draft only: saving links stays in the Element Manager / Link Manager.',
  ];
  return {
    ok: true,
    draft: {
      kind: 'link',
      title: `Link draft · ${anchor.label} → ${linked.label}`,
      summary: `Prepared a link draft from ${anchor.label} to ${linked.label}; nothing was saved.`,
      fields: [
        { id: 'anchor', label: 'Anchor', value: `${anchor.label} (${anchor.categoryLabel})` },
        { id: 'linked', label: 'Linked', value: `${linked.label} (${linked.categoryLabel})` },
        { id: 'effect', label: 'Effect', value: isPropagationLink(candidate) ? 'Propagates into scenes' : 'Association' },
        { id: 'duplicate', label: 'Duplicate identity', value: 'No exact duplicate found' },
      ],
      warnings,
      handoff: { label: 'Open Element Manager', target: 'element manager' },
    },
  };
}

export function draftRule(project: Project, ref: ElementReference, date?: string): DraftResult {
  if (ref.category !== 'cast') {
    return { ok: false, message: `Availability rules target cast members; ${ref.label} is a ${ref.categoryLabel}.` };
  }
  const member = (project.castMembers || []).find(item => String(item.id) === String(ref.key));
  if (!member) return { ok: false, message: `${ref.label} is no longer in the cast roster.` };
  return {
    ok: true,
    draft: {
      kind: 'rule',
      title: `Availability rule draft · ${ref.label}`,
      summary: `Prepared an availability rule handoff for ${ref.label}; no rule was created.`,
      fields: [
        { id: 'ruleType', label: 'Rule type', value: 'Date restriction / availability' },
        { id: 'cast', label: 'Cast', value: ref.label },
        { id: 'boardId', label: 'Board ID', value: member.id },
        { id: 'date', label: 'Date', value: date || 'Not set yet' },
        { id: 'effect', label: 'Effect', value: 'Draft only — nothing is blocked' },
      ],
      warnings: [
        'Availability rules are created in the Rules editor after its own validation.',
      ],
      handoff: { label: 'Open Rules', target: 'rules' },
    },
  };
}

export interface DuplicateIdentityRow {
  id: string;
  category: string;
  categoryLabel: string;
  kind: 'Name' | 'Board ID';
  value: string;
  members: string;
}

export interface UnusedElementRow {
  id: string;
  category: string;
  categoryLabel: string;
  boardId: string;
  label: string;
}

function categoriesFor(project: Project): string[] {
  return [...ELEMENT_CATEGORIES.map(category => category.key), ...(project.customCategories || []).map(category => category.key)];
}

export function duplicateIdentities(project: Project): DuplicateIdentityRow[] {
  const rows: DuplicateIdentityRow[] = [];
  for (const category of categoriesFor(project)) {
    const elements = loadCategoryElements(project, category);
    const label = categoryLabel(project, category);
    const byName = new Map<string, string[]>();
    const byBoard = new Map<string, string[]>();
    for (const element of elements) {
      const name = String(element.name ?? element.id ?? '').trim();
      const nameKey = name.toLowerCase();
      if (nameKey) byName.set(nameKey, [...(byName.get(nameKey) || []), boardLabel(boardIdOf(element, category), name)]);
      const boardId = boardIdOf(element, category);
      if (boardId) byBoard.set(boardId, [...(byBoard.get(boardId) || []), boardLabel(boardId, name)]);
    }
    for (const [nameKey, members] of byName) {
      if (members.length > 1) {
        rows.push({
          id: `${category}:name:${nameKey}`, category, categoryLabel: label, kind: 'Name',
          value: nameKey, members: members.join('; '),
        });
      }
    }
    if (category !== 'cast') {
      for (const [boardId, members] of byBoard) {
        if (members.length > 1) {
          rows.push({
            id: `${category}:board:${boardId}`, category, categoryLabel: label, kind: 'Board ID',
            value: boardId, members: members.join('; '),
          });
        }
      }
    }
  }
  return rows.sort((a, b) => a.category.localeCompare(b.category) || a.kind.localeCompare(b.kind) || a.value.localeCompare(b.value));
}

export function unusedElements(project: Project): UnusedElementRow[] {
  const referenced = new Map<string, Set<string>>();
  const addRef = (category: string, value: unknown) => {
    if (typeof value !== 'string') return;
    const key = category === 'cast' ? value.trim() : value.trim().toLowerCase();
    if (!key) return;
    const set = referenced.get(category) || new Set<string>();
    set.add(key);
    referenced.set(category, set);
  };
  for (const scene of project.scenes || []) {
    for (const category of categoriesFor(project)) {
      const raw = (scene as unknown as Record<string, unknown>)[category];
      for (const value of getFieldItems(category, typeof raw === 'string' ? raw : '', project.customCategories)) {
        addRef(category, value);
      }
    }
  }
  for (const version of project.versions || []) {
    for (const row of version.rows || []) {
      const extra = row.daybreakMeta?.extraElements;
      if (!extra) continue;
      for (const [category, values] of Object.entries(extra)) {
        for (const value of values || []) addRef(category, String(value));
      }
      const calls = row.daybreakMeta?.elementCalls;
      if (calls) {
        for (const [category, entries] of Object.entries(calls)) {
          for (const key of Object.keys(entries || {})) addRef(category, key);
        }
      }
    }
  }
  for (const link of project.links || []) {
    if (link.anchorKind === 'element' && link.anchorCategory) addRef(link.anchorCategory, link.anchorValue);
    if (link.linkedKind === 'element' && link.linkedCategory) addRef(link.linkedCategory, link.linkedValue);
  }
  // Schedule linked budget lines (cast / element sources, legacy set ids) are
  // live references too — never call an element unused while a line bills it.
  for (const version of project.budget?.versions || []) {
    for (const line of version.lines || []) {
      const source = line.source;
      if (source?.kind === 'cast' && source.castId) addRef('cast', source.castId);
      else if (source?.kind === 'element' && source.category && source.key) addRef(source.category, String(source.key));
      if (line.setId) addRef('set', String(line.setId));
    }
  }
  const rows: UnusedElementRow[] = [];
  for (const category of categoriesFor(project)) {
    const label = categoryLabel(project, category);
    const used = referenced.get(category) || new Set<string>();
    for (const element of loadCategoryElements(project, category)) {
      const rawName = String(element.name ?? element.id ?? '');
      const key = elementMatchId(element, category);
      const matchable = [rawName.trim().toLowerCase(), key.trim().toLowerCase(), String(element.id || '').trim().toLowerCase(), String(boardIdOf(element, category)).trim().toLowerCase()];
      if (category === 'cast') {
        const id = String(element.id);
        if (used.has(id)) continue;
      } else if (matchable.some(value => value && used.has(value))) {
        continue;
      }
      rows.push({
        id: `${category}:${key}`,
        category,
        categoryLabel: label,
        boardId: boardIdOf(element, category) || '—',
        label: boardLabel(boardIdOf(element, category), rawName),
      });
    }
  }
  return rows.sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
}
