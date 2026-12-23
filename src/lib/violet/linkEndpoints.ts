/** Typed link endpoints for Violet link drafts (RM-542). Resolves elements,
 * crew people, locations and departments; canonicalizes direction to the
 * links model (elements own element/crew/department/location associations,
 * crew owns person→person links). Pure reads — no writes here. */
import type { Link, LinkKind, Project } from '../../types';
import { elementMatchId, loadCategoryElements } from '../elements';
import { crewTargetItems, locationTargetItems } from '../linkTargets';
import { isPropagationLink, linkSignature } from '../links';
import { projectDepartments } from '../dayCrew';
import { categoryLabel, resolveCategoryWord, resolveElementReference, toElementReference } from './references';

export interface LinkElementEndpoint {
  kind: 'element';
  category: string;
  categoryLabel: string;
  /** Canonical elementMatchId (cast Board ID, otherwise name). */
  value: string;
  label: string;
}

export interface LinkCrewEndpoint {
  kind: 'crew';
  value: string;
  label: string;
}

export interface LinkLocationEndpoint {
  kind: 'location';
  value: string;
  label: string;
}

export interface LinkDepartmentEndpoint {
  kind: 'department';
  value: string;
  label: string;
}

export type LinkEndpoint =
  | LinkElementEndpoint
  | LinkCrewEndpoint
  | LinkLocationEndpoint
  | LinkDepartmentEndpoint;

export type LinkEndpointResolution =
  | { kind: 'resolved'; endpoint: LinkEndpoint }
  | { kind: 'ambiguous'; options: LinkEndpoint[] }
  | { kind: 'category'; category: string; label: string; elements: LinkElementEndpoint[] }
  | { kind: 'not_found'; message: string };

function elementEndpointFromRef(ref: ReturnType<typeof toElementReference>): LinkElementEndpoint {
  return {
    kind: 'element',
    category: ref.category,
    categoryLabel: ref.categoryLabel,
    value: ref.key,
    label: ref.label,
  };
}

function allCategoryElements(project: Project, category: string): LinkElementEndpoint[] {
  return loadCategoryElements(project, category).map(element =>
    elementEndpointFromRef(toElementReference(project, category, element)));
}

function tokenMatch(name: string, id: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (id.toLowerCase() === q || name.toLowerCase() === q) return true;
  if (q.length < 2) return false;
  const compactName = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const compactQuery = q.replace(/[^a-z0-9]/g, '');
  if (compactQuery && compactName.startsWith(compactQuery)) return true;
  return name.toLowerCase().split(/\s+/).some(word => word.startsWith(q));
}

function matchPeople(list: { id: string; name: string }[], query: string): LinkEndpoint[] {
  const exact = list.filter(item => item.id.toLowerCase() === query.toLowerCase() || item.name.toLowerCase() === query.toLowerCase());
  if (exact.length) return exact.map(item => ({ kind: 'crew' as const, value: item.id, label: item.name }));
  return list.filter(item => tokenMatch(item.name, item.id, query))
    .map(item => ({ kind: 'crew' as const, value: item.id, label: item.name }));
}

function matchLocations(list: { id: string; name: string }[], query: string): LinkEndpoint[] {
  const exact = list.filter(item => item.id.toLowerCase() === query.toLowerCase() || item.name.toLowerCase() === query.toLowerCase());
  if (exact.length) return exact.map(item => ({ kind: 'location' as const, value: item.id, label: item.name }));
  return list.filter(item => tokenMatch(item.name, item.id, query))
    .map(item => ({ kind: 'location' as const, value: item.id, label: item.name }));
}

function resolveCrew(project: Project, query: string): LinkEndpointResolution {
  const matches = matchPeople(crewTargetItems(project), query);
  if (matches.length === 1) return { kind: 'resolved', endpoint: matches[0] };
  if (matches.length > 1) return { kind: 'ambiguous', options: matches };
  return { kind: 'not_found', message: `No crew member matches “${query}”.` };
}

function resolveLocation(project: Project, query: string): LinkEndpointResolution {
  const matches = matchLocations(locationTargetItems(project), query);
  if (matches.length === 1) return { kind: 'resolved', endpoint: matches[0] };
  if (matches.length > 1) return { kind: 'ambiguous', options: matches };
  return { kind: 'not_found', message: `No location matches “${query}”.` };
}

function resolveDepartment(project: Project, query: string): LinkEndpointResolution {
  const q = query.trim().toLowerCase();
  const departments = projectDepartments(project);
  const exact = departments.filter(dept => dept.toLowerCase() === q);
  const partial = exact.length ? exact : q.length >= 3
    ? departments.filter(dept => dept.toLowerCase().replace(/&/g, 'and').split(/\s+/).some(word => word.startsWith(q)))
    : [];
  if (partial.length === 1) return { kind: 'resolved', endpoint: { kind: 'department', value: partial[0], label: partial[0] } };
  if (partial.length > 1) return { kind: 'ambiguous', options: partial.map(name => ({ kind: 'department' as const, value: name, label: name })) };
  return { kind: 'not_found', message: `No department matches “${query}”.` };
}

/** Resolve one authored link endpoint phrase. */
export function resolveLinkEndpoint(project: Project, rawPhrase: string): LinkEndpointResolution {
  const raw = rawPhrase.trim();
  if (!raw) return { kind: 'not_found', message: 'Which element, crew member, location or department do you mean?' };

  const prefixed = /^(crew|location|department|dept)[:\s]+(.+)$/i.exec(raw);
  if (prefixed) {
    const target = prefixed[2].trim();
    if (/^crew$/i.test(prefixed[1])) return resolveCrew(project, target);
    if (/^location$/i.test(prefixed[1])) return resolveLocation(project, target);
    return resolveDepartment(project, target);
  }

  const element = resolveElementReference(project, raw);
  if (element.kind === 'resolved') return { kind: 'resolved', endpoint: elementEndpointFromRef(element.ref) };
  if (element.kind === 'ambiguous') {
    return { kind: 'ambiguous', options: element.options.map(elementEndpointFromRef) };
  }
  const elementMessage = element.message.startsWith('No element matches') ? null : element.message;

  const category = resolveCategoryWord(project, raw);
  if (category && category !== 'element') {
    const elements = allCategoryElements(project, category);
    const label = categoryLabel(project, category);
    if (elements.length) return { kind: 'category', category, label, elements };
    return { kind: 'not_found', message: `No ${label} elements exist yet.` };
  }

  const crew = resolveCrew(project, raw);
  if (crew.kind !== 'not_found') return crew;
  const location = resolveLocation(project, raw);
  if (location.kind !== 'not_found') return location;
  const department = resolveDepartment(project, raw);
  if (department.kind !== 'not_found') return department;

  return { kind: 'not_found', message: elementMessage || `No element, crew member, location or department matches “${raw}”.` };
}

/** Rebuild an endpoint from stored link/request fields; null when gone. */
export function findLinkEndpoint(
  project: Project,
  kind: LinkKind,
  category: string | undefined,
  value: string,
): LinkEndpoint | null {
  if (kind === 'element') {
    if (!category || !value) return null;
    const wanted = String(value);
    const elements = loadCategoryElements(project, category);
    const match = elements.find(element => {
      const key = elementMatchId(element, category);
      return category === 'cast' ? String(key) === wanted : String(key).toLowerCase() === wanted.toLowerCase();
    });
    if (!match) return null;
    return elementEndpointFromRef(toElementReference(project, category, match));
  }
  if (kind === 'crew') {
    const person = crewTargetItems(project).find(item => item.id === value);
    return person ? { kind: 'crew', value: person.id, label: person.name } : null;
  }
  if (kind === 'location') {
    const location = locationTargetItems(project).find(item => item.id === value);
    return location ? { kind: 'location', value: location.id, label: location.name } : null;
  }
  const department = projectDepartments(project).find(dept => dept.toLowerCase() === value.toLowerCase());
  return department ? { kind: 'department', value: department, label: department } : null;
}

function sameEndpoint(a: LinkEndpoint, b: LinkEndpoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'element' && b.kind === 'element') {
    return a.category === b.category && (a.category === 'cast' ? a.value === b.value : a.value.toLowerCase() === b.value.toLowerCase());
  }
  return a.value.toLowerCase() === b.value.toLowerCase();
}

export type CanonicalLinkPair =
  | { ok: true; anchor: LinkEndpoint; linked: LinkEndpoint; reversed: boolean }
  | { ok: false; message: string; details?: string[] };

/** Canonical direction for one new link. */
export function canonicalLinkEndpoints(project: Project, a: LinkEndpoint, b: LinkEndpoint): CanonicalLinkPair {
  if (sameEndpoint(a, b)) return { ok: false, message: `Cannot link ${a.label} to itself.` };
  let anchor: LinkEndpoint;
  let linked: LinkEndpoint;
  let reversed = false;
  if (a.kind === 'element' && b.kind === 'element') {
    anchor = a; linked = b;
  } else if (a.kind === 'element') {
    anchor = a; linked = b;
  } else if (b.kind === 'element') {
    anchor = b; linked = a; reversed = true;
  } else if (a.kind === 'crew' && b.kind === 'crew') {
    anchor = a; linked = b;
  } else {
    return {
      ok: false,
      message: `Links start from an element (to elements, crew, departments or locations) or from one crew member to another.`,
      details: ['Try an element such as cast 1 or prop GUN as one side of the link.'],
    };
  }
  if (linked.kind === 'element' && linked.category === 'set') {
    return {
      ok: false,
      message: 'Sets can own links but cannot be a link target. Choose another element as the linked target.',
      details: ['Link endpoints: a set may be the anchor only; target cast, props, crew, department or location records instead.'],
    };
  }
  // Touch project only for type narrowing in future; canonicalization is pure.
  void project;
  return { ok: true, anchor, linked, reversed };
}

function endpointFields(anchor: LinkEndpoint, linked: LinkEndpoint): Pick<
  Link,
  'anchorKind' | 'anchorCategory' | 'anchorValue' | 'linkedKind' | 'linkedCategory' | 'linkedValue'
> {
  return {
    anchorKind: anchor.kind,
    ...(anchor.kind === 'element' ? { anchorCategory: anchor.category } : {}),
    anchorValue: anchor.value,
    linkedKind: linked.kind,
    ...(linked.kind === 'element' ? { linkedCategory: linked.category } : {}),
    linkedValue: linked.value,
  };
}

/** Duplicate + propagation warnings for a canonical link pair. */
export function checkLinkDraft(
  project: Project,
  anchor: LinkEndpoint,
  linked: LinkEndpoint,
): { ok: true; warnings: string[]; reversed: boolean } | { ok: false; message: string; details?: string[] } {
  const canonical = canonicalLinkEndpoints(project, anchor, linked);
  if ('message' in canonical) return { ok: false, message: canonical.message, ...(canonical.details ? { details: canonical.details } : {}) };
  const candidate: Link = { id: 'draft', ...endpointFields(canonical.anchor, canonical.linked) };
  const existing = project.links || [];
  const duplicate = existing.find(link => linkSignature(link) === linkSignature(candidate));
  if (duplicate) {
    return {
      ok: false,
      message: `That link already exists: ${canonical.anchor.label} → ${canonical.linked.label}.`,
      details: [`Existing link id: ${duplicate.id}`],
    };
  }
  const reverseExists = canonical.anchor.kind === 'element' && canonical.linked.kind === 'element'
    && existing.some(link => link.anchorKind === 'element' && link.linkedKind === 'element' && linkSignature(link) === linkSignature({
      id: 'reverse',
      anchorKind: 'element', anchorCategory: canonical.linked.kind === 'element' ? canonical.linked.category : undefined,
      anchorValue: canonical.linked.value,
      linkedKind: 'element', linkedCategory: canonical.anchor.kind === 'element' ? canonical.anchor.category : undefined,
      linkedValue: canonical.anchor.value,
    }));
  const warnings = [
    ...(isPropagationLink(candidate) ? ['Element → element links can propagate scene elements; review the change in the Link Manager before saving.'] : []),
    ...(reverseExists ? [`A reverse link already exists (${canonical.linked.label} → ${canonical.anchor.label}); links are directional.`] : []),
  ];
  return { ok: true, warnings, reversed: canonical.reversed };
}

/** Human-readable authored phrase used by editable link draft fields. */
export function linkEndpointPhrase(endpoint: LinkEndpoint): string {
  switch (endpoint.kind) {
    case 'element':
      return `${endpoint.category} ${endpoint.value}`;
    case 'crew':
      return `crew ${endpoint.label}`;
    case 'location':
      return `location ${endpoint.label}`;
    case 'department':
      return `department ${endpoint.label}`;
  }
}

/** Request/link fields for a canonical pair (labels included for review). */
export function linkDraftRequestFields(anchor: LinkEndpoint, linked: LinkEndpoint) {
  return {
    anchorKind: anchor.kind,
    ...(anchor.kind === 'element' ? { anchorCategory: anchor.category } : {}),
    anchorKey: anchor.value,
    anchorLabel: anchor.label,
    linkedKind: linked.kind,
    ...(linked.kind === 'element' ? { linkedCategory: linked.category } : {}),
    linkedKey: linked.value,
    linkedLabel: linked.label,
  };
}
