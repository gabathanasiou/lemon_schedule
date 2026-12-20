/** Pure read queries for Violet (RM-497–499/510). All inputs come from
 * canonical project state/snapshot; nothing here mutates or renders React. */
import type { Link, Project, Scene } from '../../types';
import type { DayView } from '../dayViewModel';
import { boardIdOf, boardLabel, elementMatchId } from '../elements';
import { getElementIncomingLinks, getElementOutgoingLinks, isPropagationLink } from '../links';
import type { ScheduleSnapshot } from './project';
import { categoryLabel, sceneHasElement, type ElementReference } from './references';

export interface SceneInfo {
  scene: Scene;
  day?: DayView;
  scheduled: boolean;
  callTime?: string;
}

export interface SceneFilter {
  intExt?: string;
  dayNight?: string;
  withElement?: ElementReference;
  withoutLocation?: boolean;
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
    if (filter.intExt && String(scene.intExt || '').toUpperCase() !== filter.intExt.toUpperCase()) return false;
    if (filter.dayNight && String(scene.dayNight || '').toUpperCase() !== filter.dayNight.toUpperCase()) return false;
    if (filter.withoutLocation && String(scene.location || '').trim() !== '') return false;
    if (filter.withElement && !sceneHasElement(project, scene, filter.withElement)) return false;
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
    if (day.cast.some(entry => entry.key === ref.key || entry.boardId === ref.boardId)) return true;
    if (ref.category !== 'cast') {
      const entries = day.elements[ref.category] || [];
      if (entries.some(entry => entry.key.toLowerCase() === ref.key.toLowerCase() || entry.boardId === ref.boardId)) return true;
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

function elementLabelByKey(project: Project, category: string, value: string): { label: string; dangling: boolean } {
  const list = category === 'cast' ? (project.castMembers || []) : ((project.breakdownElements || {})[category] || []);
  const match = list.find(element =>
    String(elementMatchId(element, category)).toLowerCase() === value.toLowerCase()
    || String(boardIdOf(element, category)).toLowerCase() === value.toLowerCase());
  if (!match) return { label: value || 'Unknown element', dangling: true };
  const name = String(match.name ?? match.id ?? value);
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
  if (kind === 'department') return { label: `${value} (Department)`, dangling: false };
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
