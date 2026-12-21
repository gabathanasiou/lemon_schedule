/** Pure read queries for Violet (RM-497–499/510). All inputs come from
 * canonical project state/snapshot; nothing here mutates or renders React. */
import type { Link, Project, Scene } from '../../types';
import type { DayView } from '../dayViewModel';
import { boardIdOf, boardLabel, elementMatchId, loadCategoryElements } from '../elements';
import { getElementIncomingLinks, getElementOutgoingLinks, isPropagationLink } from '../links';
import { crewRoleGroup } from '../crewCatalog';
import { departmentOrder } from '../dayCrew';
import type { ScheduleSnapshot } from './project';
import { categoryLabel, sceneHasElement, toElementReference, type ElementReference } from './references';
import { sceneTypeEquals, type SceneTypeKind } from './sceneTypes';

export interface SceneInfo {
  scene: Scene;
  day?: DayView;
  scheduled: boolean;
  callTime?: string;
}

export interface SceneFilter {
  intExt?: string;
  dayNight?: string;
  dayDate?: string;
  scheduled?: boolean;
  unplaced?: boolean;
  withElement?: ElementReference;
  excludeElement?: ElementReference;
  withoutLocation?: boolean;
  withoutSet?: boolean;
}

/** All project scenes in stable order: scheduled appearances then unplaced. */
export function sceneInfos(project: Project, snapshot: ScheduleSnapshot): SceneInfo[] {
  const byId = new Map(project.scenes.map(scene => [scene.id, scene]));
  const seen = new Set<string>();
  const out: SceneInfo[] = [];
  for (const day of snapshot.days) {
    for (const entry of day.scenes) {
      if (!entry.scene) continue;
      seen.add(entry.scene.id);
      const scene = byId.get(entry.scene.id) || entry.scene;
      out.push({ scene, day, scheduled: true, callTime: entry.callTime });
    }
  }
  for (const scene of project.scenes) {
    if (!seen.has(scene.id)) out.push({ scene, scheduled: false });
  }
  return out;
}

export function filterScenes(project: Project, snapshot: ScheduleSnapshot, filter: SceneFilter): SceneInfo[] {
  return sceneInfos(project, snapshot).filter(info => {
    const scene = info.scene;
    if (filter.intExt && !sceneTypeEquals(scene.intExt, filter.intExt, 'intExt' as SceneTypeKind)) return false;
    if (filter.dayNight && !sceneTypeEquals(scene.dayNight, filter.dayNight, 'dayNight' as SceneTypeKind)) return false;
    if (filter.dayDate && info.day?.date !== filter.dayDate) return false;
    if (filter.scheduled && !info.scheduled) return false;
    if (filter.unplaced && info.scheduled) return false;
    if (filter.withoutLocation && String(scene.location || '').trim() !== '') return false;
    if (filter.withoutSet && String(scene.set || '').trim() !== '') return false;
    if (filter.withElement && !sceneHasElement(project, scene, filter.withElement)) return false;
    if (filter.excludeElement && sceneHasElement(project, scene, filter.excludeElement)) return false;
    return true;
  });
}

export function scenesForElement(project: Project, snapshot: ScheduleSnapshot, ref: ElementReference): SceneInfo[] {
  return sceneInfos(project, snapshot).filter(info => sceneHasElement(project, info.scene, ref));
}

export function sharedScenes(project: Project, snapshot: ScheduleSnapshot, refs: ElementReference[]): SceneInfo[] {
  if (refs.length < 2) return [];
  return sceneInfos(project, snapshot).filter(info => refs.every(ref => sceneHasElement(project, info.scene, ref)));
}

export function daysForElement(project: Project, snapshot: ScheduleSnapshot, ref: ElementReference): DayView[] {
  return snapshot.days.filter(day => {
    if (ref.category === 'cast') {
      if (day.cast.some(entry => entry.key === ref.key || entry.boardId === ref.boardId)) return true;
    } else {
      const entries = day.elements[ref.category] || [];
      if (entries.some(entry => entry.key.toLowerCase() === ref.key.toLowerCase() || (ref.boardId && entry.boardId === ref.boardId))) return true;
    }
    return day.scenes.some(entry => entry.scene && sceneHasElement(project, entry.scene, ref));
  });
}

export function scenesForDay(project: Project, day: DayView): SceneInfo[] {
  return day.scenes.filter(entry => !!entry.scene).map(entry => {
    const scene = project.scenes.find(s => s.id === entry.scene!.id) || entry.scene!;
    return { scene, day, scheduled: true, callTime: entry.callTime };
  });
}

export function scenesByNumber(project: Project, sceneNumber: string): Scene[] {
  const wanted = sceneNumber.trim().toLowerCase();
  return project.scenes.filter(scene => String(scene.sceneNumber ?? '').trim().toLowerCase() === wanted);
}

export interface LinkRow {
  id: string;
  direction: 'out' | 'in';
  kind: string;
  target: string;
  propagation: boolean;
  dangling: boolean;
}

function crewNameById(project: Project, id: string): string {
  for (const people of Object.values(project.crew || {})) {
    if (!Array.isArray(people)) continue;
    const found = people.find(person => String(person?.id) === id);
    if (found) return String(found.name || id);
  }
  return id;
}

/** Canonical element lookup including scene-derived values (no raw cast branch). */
function elementLabelByKey(project: Project, category: string, value: string): { label: string; dangling: boolean } {
  const wanted = String(value ?? '').trim();
  const list = loadCategoryElements(project, category);
  const match = list.find(element =>
    String(elementMatchId(element, category)).toLowerCase() === wanted.toLowerCase()
    || String(boardIdOf(element, category)).toLowerCase() === wanted.replace(/^#/, '').toLowerCase());
  if (!match) return { label: wanted || 'Unknown element', dangling: true };
  const name = String(match.name ?? match.id ?? wanted);
  return { label: boardLabel(boardIdOf(match, category), name), dangling: false };
}

function linkTargetLabel(project: Project, link: Link, side: 'anchor' | 'linked'): { label: string; dangling: boolean } {
  const kind = side === 'anchor' ? link.anchorKind : link.linkedKind;
  const category = side === 'anchor' ? link.anchorCategory : link.linkedCategory;
  const value = side === 'anchor' ? link.anchorValue : link.linkedValue;
  if (kind === 'element') {
    const cat = category || 'cast';
    const out = elementLabelByKey(project, cat, value);
    return { label: `${out.label} (${categoryLabel(project, cat)})`, dangling: out.dangling };
  }
  if (kind === 'crew') return { label: `${crewNameById(project, value)} (Crew)`, dangling: !Object.values(project.crew || {}).some(list => Array.isArray(list) && list.some(p => String(p?.id) === value)) };
  if (kind === 'department') {
    const wanted = String(value || '').trim();
    const resolution = resolveDepartmentName(project, wanted);
    return { label: `${wanted || 'Unknown'} (Department)`, dangling: resolution.kind !== 'resolved' };
  }
  const loc = (project.locations || []).find(l => l.id === value);
  return { label: `${loc?.name || value} (Location)`, dangling: !loc };
}

export function linksForElement(project: Project, ref: ElementReference): LinkRow[] {
  const rows: LinkRow[] = [];
  const outgoing = getElementOutgoingLinks(project.links, ref.category, ref.key);
  const incoming = getElementIncomingLinks(project.links, ref.category, ref.key);
  for (const link of outgoing) {
    const target = linkTargetLabel(project, link, 'linked');
    rows.push({
      id: link.id, direction: 'out', kind: link.linkedKind, target: target.label,
      propagation: isPropagationLink(link), dangling: target.dangling,
    });
  }
  for (const link of incoming) {
    const source = linkTargetLabel(project, link, 'anchor');
    rows.push({
      id: link.id, direction: 'in', kind: link.anchorKind, target: source.label,
      propagation: isPropagationLink(link), dangling: source.dangling,
    });
  }
  return rows;
}

/** Read-only removal impact: what links reference/are owned by this element. */
export function removalImpact(project: Project, ref: ElementReference): { incoming: LinkRow[]; outgoing: LinkRow[] } {
  const all = linksForElement(project, ref);
  return { incoming: all.filter(row => row.direction === 'in'), outgoing: all.filter(row => row.direction === 'out') };
}

export interface BrokenLinkRow {
  id: string;
  side: 'anchor' | 'linked';
  target: string;
  kind: string;
}

/** Project links whose element/crew/location side no longer resolves. */
export function brokenLinks(project: Project): BrokenLinkRow[] {
  const rows: BrokenLinkRow[] = [];
  for (const link of project.links || []) {
    for (const side of ['anchor', 'linked'] as const) {
      const kind = side === 'anchor' ? link.anchorKind : link.linkedKind;
      const category = side === 'anchor' ? link.anchorCategory : link.linkedCategory;
      const value = side === 'anchor' ? link.anchorValue : link.linkedValue;
      const target = linkTargetLabel(project, link, side);
      if (!target.dangling) continue;
      rows.push({ id: link.id, side, target: target.label, kind: kind || category || 'link' });
    }
  }
  return rows;
}

export interface LocationRevisit {
  location: string;
  dates: string[];
  scenes: number;
}

/** Locations whose scheduled scenes fall on more than one distinct shoot day. */
export function locationRevisits(project: Project, snapshot: ScheduleSnapshot): LocationRevisit[] {
  const groups = new Map<string, { location: string; dates: Set<string>; scenes: number }>();
  for (const info of sceneInfos(project, snapshot)) {
    if (!info.scheduled || !info.day) continue;
    const location = String(info.scene.location || '').trim();
    if (!location) continue;
    const key = location.toLowerCase();
    const group = groups.get(key) || { location, dates: new Set<string>(), scenes: 0 };
    group.dates.add(info.day.date);
    group.scenes += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter(group => group.dates.size > 1)
    .map(group => ({ location: group.location, dates: [...group.dates].sort(), scenes: group.scenes }))
    .sort((a, b) => b.dates.length - a.dates.length || a.location.localeCompare(b.location));
}

export type DepartmentResolution =
  | { kind: 'resolved'; name: string }
  | { kind: 'ambiguous'; matches: string[] }
  | { kind: 'not_found' };

function normalizeDepartment(value: string): string {
  return value.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
}

/** Resolve a crew department phrase against canonical department groups. */
export function resolveDepartmentName(project: Project, phrase: string): DepartmentResolution {
  const cleaned = normalizeDepartment(
    phrase.trim().replace(/^the\s+/i, '').replace(/\s+(?:department|dept)\s*$/i, ''),
  );
  if (!cleaned) return { kind: 'not_found' };
  const departments = departmentOrder(project);
  const exact = departments.filter(name => normalizeDepartment(name) === cleaned);
  if (exact.length === 1) return { kind: 'resolved', name: exact[0] };
  // Word-prefix only (never arbitrary substring: “cast” must not match “Casting”).
  const partial = cleaned.length >= 3
    ? departments.filter(name => normalizeDepartment(name).split(/\s+/).some(word => word.startsWith(cleaned) || (cleaned.length >= 4 && normalizeDepartment(name).startsWith(`${cleaned} `))))
    : [];
  if (partial.length === 1) return { kind: 'resolved', name: partial[0] };
  if (partial.length > 1) return { kind: 'ambiguous', matches: partial };
  return { kind: 'not_found' };
}

export interface DepartmentCrewRow {
  personId: string;
  name: string;
  roleKey: string;
  role: string;
  email?: string;
  phone?: string;
}

/** People in one crew department, in roster order. */
export function crewForDepartment(project: Project, department: string): DepartmentCrewRow[] {
  const rows: DepartmentCrewRow[] = [];
  for (const role of project.crewRoles || []) {
    if (crewRoleGroup(role) !== department) continue;
    for (const person of project.crew?.[role.key] || []) {
      rows.push({
        personId: person.id,
        name: person.name,
        roleKey: role.key,
        role: role.label || role.key,
        ...(person.email ? { email: person.email } : {}),
        ...(person.phone ? { phone: person.phone } : {}),
      });
    }
  }
  return rows;
}

/** Element links tagged with a department (associations, never propagation). */
export function departmentAssociationLinks(project: Project, department: string): { id: string; label: string; dangling: boolean }[] {
  const wanted = department.trim().toLowerCase();
  return (project.links || [])
    .filter(link => link.anchorKind === 'element' && link.linkedKind === 'department'
      && String(link.linkedValue || '').trim().toLowerCase() === wanted)
    .map(link => {
      const category = link.anchorCategory || 'cast';
      const out = elementLabelByKey(project, category, link.anchorValue);
      return { id: link.id, label: `${out.label} (${categoryLabel(project, category)})`, dangling: out.dangling };
    });
}

export interface ElementRankRow {
  ref: ElementReference;
  scenes: number;
  scheduledScenes: number;
  days: number;
}

/** Rank elements in the given categories by scene count (stable tie-break). */
export function rankElementsByScenes(
  project: Project,
  snapshot: ScheduleSnapshot,
  categories: string[],
  order: 'most' | 'fewest' = 'most',
): ElementRankRow[] {
  const infos = sceneInfos(project, snapshot);
  const seen = new Set<string>();
  const rows: ElementRankRow[] = [];
  for (const category of categories) {
    for (const element of loadCategoryElements(project, category)) {
      const ref = toElementReference(project, category, element);
      const sig = `${ref.category}:${ref.key}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      let scenes = 0;
      let scheduledScenes = 0;
      const dates = new Set<string>();
      for (const info of infos) {
        if (!sceneHasElement(project, info.scene, ref)) continue;
        scenes += 1;
        if (info.scheduled) {
          scheduledScenes += 1;
          if (info.day) dates.add(info.day.date);
        }
      }
      for (const day of snapshot.days) {
        if (dates.has(day.date)) continue;
        if (ref.category === 'cast') {
          if (day.cast.some(entry => entry.key === ref.key || entry.boardId === ref.boardId)) dates.add(day.date);
        } else if ((day.elements[ref.category] || []).some(entry =>
          entry.key.toLowerCase() === ref.key.toLowerCase()
          || (ref.boardId && entry.boardId === ref.boardId))) {
          dates.add(day.date);
        }
      }
      rows.push({ ref, scenes, scheduledScenes, days: dates.size });
    }
  }
  const dir = order === 'fewest' ? 1 : -1;
  return rows.sort((a, b) =>
    (a.scenes - b.scenes) * dir
    || (a.days - b.days) * dir
    || a.ref.label.localeCompare(b.ref.label)
    || a.ref.category.localeCompare(b.ref.category));
}

export interface DaySceneCount {
  day: DayView;
  scenes: number;
  cast: number;
  crew: number;
}

/** Group scheduled scene counts per production day (chronological). */
export function daySceneCounts(snapshot: ScheduleSnapshot): DaySceneCount[] {
  return snapshot.days.map(day => ({
    day,
    scenes: day.scenes.filter(entry => !!entry.scene).length,
    cast: day.cast.length,
    crew: day.crew.filter(entry => !entry.noCall).length,
  }));
}
