import type { GlideColumnLayout, GlideColumnSpec } from '@gabriel/ui-kit';
import type { Project } from '../types';
import { ELEMENT_CATEGORIES, getLabel } from './categories';
import type { GlideBuiltinColumnPreset } from './glideColumnView';

/**
 * Glide Breakdown column catalog + built-in views (roadmap 413).
 *
 * ONE pure config module: fixed scene columns, the category registry order
 * with explicit exclusions (cast/set already have fixed columns — the legacy
 * `breakdownElements.cast` mirror is never a column), project hidden-category
 * filtering, manager group labels and the built-in presets (All is the kit's
 * live 402 layout; Essential/Cast/Art Department/Wardrobe/Locations are
 * resolved against the currently available specs so hidden project categories
 * are never resurrected and new custom categories appear in All).
 */

export interface BreakdownColumnDef {
  key: string;
  label: string;
  width: number;
  group: string;
  identity?: boolean;
  description?: string;
}

export interface BreakdownCatalog {
  /** Visible element categories in registry order, then visible customs. */
  categories: string[];
  labels: Record<string, string>;
  /** 402 column specs for available fields (hidden categories excluded). */
  specs: GlideColumnSpec[];
  /** Fixed scene columns + category columns, with default widths. */
  columns: BreakdownColumnDef[];
  /** Every fixed column key (the Essential view). */
  fixedKeys: string[];
}

/** Fixed scene columns in their stable order. `location` is the scene's
 *  location field (see the Locations preset); it is a scene field, not a
 *  registry element category. */
export const BREAKDOWN_FIXED_COLUMNS: readonly BreakdownColumnDef[] = [
  {
    key: 'sceneNumber',
    label: 'Scene #',
    width: 60,
    group: 'Scene',
    identity: true,
    description: 'Scene number from the breakdown (not the sheet row number).',
  },
  { key: 'pageCount', label: 'Pages', width: 80, group: 'Scene' },
  { key: 'scriptDay', label: 'Script Day', width: 80, group: 'Script' },
  { key: 'intExt', label: 'I/E', width: 80, group: 'Scene' },
  { key: 'set', label: 'Set', width: 180, group: 'Scene', identity: true },
  { key: 'location', label: 'Location', width: 180, group: 'Scene' },
  { key: 'dayNight', label: 'D/N', width: 90, group: 'Scene' },
  { key: 'description', label: 'Description', width: 300, group: 'Scene', identity: true },
  { key: 'cast', label: 'Cast', width: 120, group: 'Elements', identity: true },
  { key: 'notes', label: 'Notes', width: 200, group: 'Notes' },
];

/**
 * Registry categories represented by fixed columns — excluded from the
 * category list so Cast/Set never appear twice (cast is id-keyed; scenes
 * reference it by Board ID, and `breakdownElements.cast` is a legacy mirror).
 */
export const BREAKDOWN_EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set(['cast', 'set']);

/** Manager checklist group labels for departmental categories (explicit). */
export const BREAKDOWN_CATEGORY_GROUPS: Readonly<Record<string, string>> = {
  artDept: 'Art Department',
  props: 'Art Department',
  greenery: 'Art Department',
  wardrobe: 'Wardrobe',
  makeup: 'Wardrobe',
};

/**
 * Explicit department categories for the built-in department views. Category
 * names come from the registry (`ELEMENT_CATEGORIES`), ordered by the registry
 * too — only the grouping/exclusions live here.
 */
export const BREAKDOWN_DEPARTMENT_CATEGORIES = {
  artDepartment: ['artDept', 'props', 'greenery'],
  wardrobe: ['wardrobe', 'makeup'],
  locations: [] as string[], // location is the fixed scene field below
} as const;

function registryIndex(): Map<string, number> {
  return new Map(ELEMENT_CATEGORIES.map((category, index) => [category.key, index]));
}

/** Sort category keys in the registry's canonical order (unknowns last). */
export function orderBreakdownCategories(keys: readonly string[]): string[] {
  const index = registryIndex();
  return [...keys].sort((a, b) => {
    const ia = index.get(a);
    const ib = index.get(b);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return keys.indexOf(a) - keys.indexOf(b);
  });
}

const REGISTRY_BY_KEY = new Map(ELEMENT_CATEGORIES.map(category => [category.key, category]));

/** Build the available column catalog for a project (pure — no mutations). */
export function buildBreakdownCatalog(
  project: Pick<Project, 'hiddenCategories' | 'customCategories' | 'categoryLabels'>,
): BreakdownCatalog {
  const hidden = new Set(project.hiddenCategories || []);
  const labels: Record<string, string> = {};

  for (const column of BREAKDOWN_FIXED_COLUMNS) {
    labels[column.key] = project.categoryLabels?.[column.key]
      || column.label;
  }

  const categories: string[] = [];
  for (const category of ELEMENT_CATEGORIES) {
    if (BREAKDOWN_EXCLUDED_CATEGORIES.has(category.key)) continue;
    if (hidden.has(category.key)) continue;
    categories.push(category.key);
    labels[category.key] = getLabel(category.key, category.label, project.categoryLabels);
  }
  for (const custom of project.customCategories || []) {
    const key = String(custom.key || '').trim();
    if (!key || hidden.has(key)) continue;
    if (categories.includes(key) || BREAKDOWN_FIXED_COLUMNS.some(c => c.key === key)) continue;
    categories.push(key);
    labels[key] = custom.label || key;
  }

  const specs: GlideColumnSpec[] = [];
  const columns: BreakdownColumnDef[] = [];
  for (const column of BREAKDOWN_FIXED_COLUMNS) {
    const label = labels[column.key] || column.label;
    columns.push({ ...column, label });
    specs.push({
      key: column.key,
      label,
      group: column.group,
      identity: column.identity,
      defaultWidth: column.width,
      description: column.description,
    });
  }
  for (const key of categories) {
    const label = labels[key] || key;
    const custom = !REGISTRY_BY_KEY.has(key);
    const group = custom ? 'Custom' : (BREAKDOWN_CATEGORY_GROUPS[key] || 'Breakdown');
    columns.push({ key, label, width: 100, group });
    specs.push({ key, label, group, defaultWidth: 100 });
  }

  return {
    categories,
    labels,
    specs,
    columns,
    fixedKeys: BREAKDOWN_FIXED_COLUMNS.map(column => column.key),
  };
}

const SCENE_CONTEXT_KEYS = ['sceneNumber', 'intExt', 'set', 'dayNight', 'description'] as const;

function departmentKeys(keys: readonly string[]): string[] {
  return orderBreakdownCategories(keys).filter(key => REGISTRY_BY_KEY.has(key));
}

/**
 * Built-in Breakdown views, in menu order after the kit's live All view.
 * Every id/name is stable; keys are stable field keys (never positions). The
 * hook resolves each definition against current specs, so project-hidden
 * categories drop out and personal layouts/project data are never touched.
 */
export const BREAKDOWN_BUILTIN_PRESETS: readonly GlideBuiltinColumnPreset[] = [
  {
    id: 'essential',
    name: 'Essential',
    keys: BREAKDOWN_FIXED_COLUMNS.map(column => column.key),
    frozen: ['sceneNumber'],
  },
  {
    id: 'cast',
    name: 'Cast',
    keys: ['sceneNumber', 'intExt', 'set', 'dayNight', 'description', 'cast'],
    frozen: ['sceneNumber'],
  },
  {
    id: 'art-dept',
    name: 'Art Department',
    keys: [...SCENE_CONTEXT_KEYS, ...departmentKeys(BREAKDOWN_DEPARTMENT_CATEGORIES.artDepartment)],
    frozen: ['sceneNumber'],
  },
  {
    id: 'wardrobe',
    name: 'Wardrobe',
    keys: [...SCENE_CONTEXT_KEYS, ...departmentKeys(BREAKDOWN_DEPARTMENT_CATEGORIES.wardrobe)],
    frozen: ['sceneNumber'],
  },
  {
    id: 'locations',
    name: 'Locations',
    keys: ['sceneNumber', 'intExt', 'set', 'location', 'dayNight', 'description'],
    frozen: ['sceneNumber'],
  },
];

/** Default All layout for Breakdown: live All fields with Scene # pinned. */
export const BREAKDOWN_DEFAULT_LAYOUT: GlideColumnLayout = {
  mode: 'all',
  order: [],
  visible: null,
  frozen: ['sceneNumber'],
};

/** Resolve the current column specs for a project (convenience for hosts). */
export function breakdownColumnSpecs(
  project: Pick<Project, 'hiddenCategories' | 'customCategories' | 'categoryLabels'>,
): GlideColumnSpec[] {
  return buildBreakdownCatalog(project).specs;
}
