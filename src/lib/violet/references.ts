/** Canonical typed references for Violet (RM-497/499/510).
 * Resolves production-day numbers and cast/element Board IDs without guessing.
 */
import type { Project, ProjectElement } from '../../types';
import { ELEMENT_CATEGORIES, getFieldItems, getLabel } from '../categories';
import { boardIdOf, boardLabel, elementMatchId } from '../elements';
import type { DayView } from '../dayViewModel';
import type { ScheduleSnapshot } from './project';

export interface ElementReference {
  category: string;
  categoryLabel: string;
  key: string;
  boardId: string;
  name: string;
  label: string;
  element: ProjectElement;
}

export type ElementResolution =
  | { kind: 'resolved'; ref: ElementReference }
  | { kind: 'ambiguous'; options: ElementReference[] }
  | { kind: 'not_found'; message: string };

const CATEGORY_ALIASES: Record<string, string> = {
  cast: 'cast', casts: 'cast', actor: 'cast', actors: 'cast', character: 'cast', characters: 'cast',
  set: 'set', sets: 'set',
  prop: 'props', props: 'props',
  backgroundactor: 'backgroundActors', backgroundactors: 'backgroundActors', background: 'backgroundActors', extras: 'backgroundActors', extra: 'backgroundActors',
  stunt: 'stunts', stunts: 'stunts',
  vehicle: 'vehicles', vehicles: 'vehicles', car: 'vehicles', cars: 'vehicles',
  wardrobe: 'wardrobe', costumes: 'wardrobe', costume: 'wardrobe',
  makeup: 'makeup', hair: 'makeup', makeupandhair: 'makeup',
  sfx: 'sfx', vfx: 'vfx',
  sound: 'sound', music: 'music', playback: 'music',
  animal: 'animalsAndWranglers', animals: 'animalsAndWranglers', wrangler: 'animalsAndWranglers', wranglers: 'animalsAndWranglers',
  weapon: 'weapons', weapons: 'weapons', armoury: 'weapons', armory: 'weapons',
  greenery: 'greenery',
  artdept: 'artDept', artdepartment: 'artDept', art: 'artDept',
  element: 'element', elements: 'element', item: 'element', items: 'element',
};

export function categoryLabel(project: Pick<Project, 'customCategories'>, category: string): string {
  const custom = project.customCategories?.find(c => c.key === category);
  const builtin = ELEMENT_CATEGORIES.find(c => c.key === category);
  return custom?.label || getLabel(category, builtin?.label || category, undefined);
}

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Resolve a category word (singular/plural/label/custom label) to its key. */
export function resolveCategoryWord(project: Pick<Project, 'customCategories'>, word: string): string | null {
  const lower = word.trim().toLowerCase();
  if (!lower) return null;
  if (CATEGORY_ALIASES[compact(lower)]) return CATEGORY_ALIASES[compact(lower)];
  const categories = [
    ...ELEMENT_CATEGORIES.map(c => ({ key: c.key, label: c.label })),
    ...(project.customCategories || []).map(c => ({ key: c.key, label: c.label })),
  ];
  for (const c of categories) {
    if (c.key.toLowerCase() === lower || c.label.toLowerCase() === lower) return c.key;
  }
  // singular/plural label fallback ("Location" vs configured category labels)
  const singular = lower.replace(/s$/, '');
  for (const c of categories) {
    const label = c.label.toLowerCase();
    if (label === lower || label === singular || label.replace(/s$/, '') === singular) return c.key;
  }
  return null;
}

function toRef(project: Project, category: string, element: ProjectElement): ElementReference {
  const boardId = boardIdOf(element, category);
  const name = String(element.name ?? element.id ?? '');
  return {
    category, categoryLabel: categoryLabel(project, category),
    key: elementMatchId(element, category), boardId, name,
    label: boardLabel(boardId, name), element,
  };
}

function categoriesFor(project: Pick<Project, 'customCategories'>, category?: string | null): string[] {
  if (category) return [category];
  return [
    ...ELEMENT_CATEGORIES.map(c => c.key),
    ...(project.customCategories || []).map(c => c.key),
  ];
}

function elementsIn(project: Project, category: string): ProjectElement[] {
  if (category === 'cast') return project.castMembers || [];
  return (project.breakdownElements || {})[category] || [];
}

function matchesToken(ref: ElementReference, token: string): boolean {
  const raw = token.trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  const idToken = lower.replace(/^#/, '');
  if (ref.boardId && ref.boardId.toLowerCase() === idToken) return true;
  if (ref.key.toLowerCase() === lower) return true;
  if (ref.name.toLowerCase() === lower) return true;
  // "2. GEORGE" / "2 GEORGE" display labels
  if (ref.label.toLowerCase() === lower) return true;
  return false;
}

/**
 * Resolve an element reference from an authored capture.
 * `phrase` may be `cast 2`, `cast MARA`, `props 7`, `7. GUN`, or a bare name/ID.
 * Ambiguous matches are returned for clarification; callers never guess.
 */
export function resolveElementReference(
  project: Project,
  phrase: string,
  options: { category?: string | null } = {},
): ElementResolution {
  const raw = phrase.trim();
  if (!raw) return { kind: 'not_found', message: 'Which cast member or element do you mean?' };
  const explicit = /^([A-Za-z][A-Za-z ]*?)\s+(.+)$/.exec(raw);
  let category = options.category ? resolveCategoryWord(project, options.category) : null;
  let token = raw;
  if (explicit) {
    const maybeCategory = resolveCategoryWord(project, explicit[1]);
    if (maybeCategory) {
      category = maybeCategory;
      token = explicit[2].trim();
    }
  }
  // Explicit "cast 2", "cast #2" or "category 2" should never fall back to a
  // bare name across categories, while an explicit unknown category word is
  // tried as a whole name below when no category matched.
  if (category === 'element') category = null;
  const wantedCategories = categoriesFor(project, category);
  if (category) {
    const candidates = elementsIn(project, category).map(e => toRef(project, category, e));
    const exact = candidates.filter(ref => matchesToken(ref, token));
    if (exact.length === 1) return { kind: 'resolved', ref: exact[0] };
    if (exact.length > 1) return { kind: 'ambiguous', options: exact };
    return { kind: 'not_found', message: `No ${categoryLabel(project, category)} matches “${token}”.` };
  }
  const seen = new Set<string>();
  const all: ElementReference[] = [];
  for (const cat of wantedCategories) {
    for (const e of elementsIn(project, cat)) {
      const ref = toRef(project, cat, e);
      const sig = `${ref.category}:${ref.key}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      if (matchesToken(ref, token)) all.push(ref);
    }
  }
  if (all.length === 1) return { kind: 'resolved', ref: all[0] };
  if (all.length > 1) return { kind: 'ambiguous', options: all };
  return { kind: 'not_found', message: `No element matches “${raw}”.` };
}

/** Resolve a production-day reference by canonical chronology (Day 1 = pinned). */
export function resolveDayNumber(snapshot: ScheduleSnapshot, number: number): DayView | undefined {
  if (!Number.isInteger(number) || number < 1) return undefined;
  return snapshot.days.find(day => day.chronoDay === number);
}

export function sceneHasElement(project: Project, scene: Record<string, any>, ref: ElementReference): boolean {
  const raw = String(scene[ref.category] ?? '');
  const items = getFieldItems(ref.category, raw, project.customCategories);
  if (ref.category === 'cast') return items.some(value => value.trim() === ref.key.trim() || value.trim() === ref.boardId);
  return items.some(value => value.trim().toLowerCase() === ref.name.toLowerCase());
}
