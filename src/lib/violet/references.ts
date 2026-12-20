/** Canonical typed references for Violet (RM-497/499/510).
 * Resolves production-day numbers and cast/element Board IDs without guessing.
 */
import type { Project, ProjectElement } from '../../types';
import { ELEMENT_CATEGORIES, getFieldItems, getLabel } from '../categories';
import { boardIdOf, boardLabel, elementMatchId, loadCategoryElements } from '../elements';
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
  cast: 'cast', casts: 'cast', actor: 'cast', actors: 'cast', character: 'cast', characters: 'cast', castmember: 'cast', castmembers: 'cast',
  set: 'set', sets: 'set',
  prop: 'props', props: 'props',
  backgroundactor: 'backgroundActors', backgroundactors: 'backgroundActors', background: 'backgroundActors', extras: 'backgroundActors', extra: 'backgroundActors',
  stunt: 'stunts', stunts: 'stunts',
  vehicle: 'vehicles', vehicles: 'vehicles', car: 'vehicles', cars: 'vehicles',
  wardrobe: 'wardrobe', costumes: 'wardrobe', costume: 'wardrobe',
  makeup: 'makeup', hair: 'makeup', makeupandhair: 'makeup',
  sfx: 'sfx', specialeffect: 'sfx', specialeffects: 'sfx', vfx: 'vfx',
  sound: 'sound', music: 'music', playback: 'music', musicplayback: 'music',
  animal: 'animalsAndWranglers', animals: 'animalsAndWranglers', animalsandwranglers: 'animalsAndWranglers', wrangler: 'animalsAndWranglers', wranglers: 'animalsAndWranglers',
  weapon: 'weapons', weapons: 'weapons', armoury: 'weapons', armory: 'weapons', weaponsarmoury: 'weapons', weaponsarmory: 'weapons',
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

/** Canonical element list for a category, including scene-derived values. */
function elementsIn(project: Project, category: string): ProjectElement[] {
  return loadCategoryElements(project, category);
}

export function toElementReference(project: Project, category: string, element: ProjectElement): ElementReference {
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

function matchesToken(ref: ElementReference, token: string): boolean {
  const raw = token.trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  const idToken = lower.replace(/^#/, '');
  if (ref.boardId && ref.boardId.toLowerCase() === idToken) return true;
  if (ref.key.toLowerCase() === lower) return true;
  if (ref.name && ref.name.toLowerCase() === lower) return true;
  // "2. GEORGE" / "2 GEORGE" display labels
  if (ref.label.toLowerCase() === lower) return true;
  return false;
}

function matchAll(project: Project, categories: string[], token: string): ElementReference[] {
  const seen = new Set<string>();
  const all: ElementReference[] = [];
  for (const cat of categories) {
    for (const e of elementsIn(project, cat)) {
      const ref = toElementReference(project, cat, e);
      const sig = `${ref.category}:${ref.key}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      if (matchesToken(ref, token)) all.push(ref);
    }
  }
  return all;
}

/**
 * Resolve an element reference from an authored capture.
 * `phrase` may be `cast 2`, `cast MARA`, `art dept 3`, `7. GUN`, or a bare
 * name/ID. Matching prefers an exact full-phrase element name first, then the
 * longest category label/alias prefix, so multi-word categories and names
 * starting with category words both resolve. Ambiguous matches are returned
 * for clarification; callers never guess.
 */
export function resolveElementReference(
  project: Project,
  phrase: string,
  options: { category?: string | null } = {},
): ElementResolution {
  const raw = phrase.trim();
  if (!raw) return { kind: 'not_found', message: 'Which cast member or element do you mean?' };

  if (options.category) {
    const category = resolveCategoryWord(project, options.category) || options.category;
    if (category === 'element') {
      const all = matchAll(project, categoriesFor(project, null), raw);
      if (all.length === 1) return { kind: 'resolved', ref: all[0] };
      if (all.length > 1) return { kind: 'ambiguous', options: all };
      return { kind: 'not_found', message: `No element matches “${raw}”.` };
    }
    const exact = matchAll(project, [category], raw);
    if (exact.length === 1) return { kind: 'resolved', ref: exact[0] };
    if (exact.length > 1) return { kind: 'ambiguous', options: exact };
    return { kind: 'not_found', message: `No ${categoryLabel(project, category)} matches “${raw}”.` };
  }

  // 1. A complete bare name/display label always wins over category-prefix
  // splitting (so a cast member named “SET DRESSER” resolves as that name).
  const whole = matchAll(project, categoriesFor(project, null), raw);
  if (whole.length === 1) return { kind: 'resolved', ref: whole[0] };
  if (whole.length > 1) return { kind: 'ambiguous', options: whole };

  // 2. Longest multi-word category label/alias prefix, then the remainder.
  const words = raw.split(/\s+/);
  for (let n = Math.min(words.length - 1, 4); n >= 1; n--) {
    const prefix = words.slice(0, n).join(' ');
    const maybeCategory = resolveCategoryWord(project, prefix);
    if (!maybeCategory) continue;
    const category = maybeCategory === 'element' ? null : maybeCategory;
    const token = words.slice(n).join(' ');
    const wanted = categoriesFor(project, category);
    const exact = matchAll(project, wanted, token);
    if (exact.length === 1) return { kind: 'resolved', ref: exact[0] };
    if (exact.length > 1) return { kind: 'ambiguous', options: exact };
    if (category) {
      return { kind: 'not_found', message: `No ${categoryLabel(project, category)} matches “${token}”.` };
    }
    return { kind: 'not_found', message: `No element matches “${raw}”.` };
  }

  return { kind: 'not_found', message: `No element matches “${raw}”.` };
}

/** Resolve a selected element published by the Element Manager. */
export function resolveSelectedElementReference(
  project: Project,
  selection: { category: string; key: string },
): ElementResolution {
  const category = resolveCategoryWord(project, selection.category) || selection.category;
  const wanted = selection.key.trim();
  if (!wanted) return { kind: 'not_found', message: 'No element is selected.' };
  const elements = elementsIn(project, category);
  const lower = wanted.toLowerCase();
  const match = elements.find(e => {
    const key = elementMatchId(e, category);
    return String(key) === wanted || String(e.id || '') === wanted
      || String(e.name || '').toLowerCase() === lower
      || boardIdOf(e, category) === wanted.replace(/^#/, '');
  });
  if (!match) {
    return { kind: 'not_found', message: `The selected ${categoryLabel(project, category)} is no longer in the project.` };
  }
  return { kind: 'resolved', ref: toElementReference(project, category, match) };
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
