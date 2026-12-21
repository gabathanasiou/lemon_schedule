/** Canonical item resolution, filters and typed aggregates for schema reads. */
import type { Project } from '../../../types';
import { getElementsFor, projectDepartmentItems, type ReportDayInfo, type ReportElementInfo, type ReportSceneInfo } from '../../reportData';
import { flatBudgetLines, type ComputedBudgetLine } from '../../budget/calc';
import { resolveCategoryWord, resolveElementReference, sceneHasElement, type ElementReference } from '../references';
import { ELEMENT_CATEGORIES } from '../../categories';
import type { VioletQueryContext } from './context';
import type { ReadFilter } from './types';
import { sceneTypeEquals } from '../sceneTypes';

export type SubjectKey = 'scenes' | 'days' | 'cast' | 'elements' | 'crew' | 'departments' | 'locations' | 'budgetLines' | 'budget' | 'production';

export function canonicalCategory(project: Project, word: string | undefined): string | undefined {
  if (!word) return undefined;
  const resolved = resolveCategoryWord(project, word);
  if (resolved && resolved !== 'element') return resolved;
  const lower = word.trim().toLowerCase();
  if (lower === 'element' || lower === 'elements') return 'element';
  return resolved || undefined;
}

export function subjectCategory(project: Project, subject: string): string | undefined {
  return canonicalCategory(project, subject);
}

/** Map an authored subject to one canonical collection key. Unknown phrases
 * return null so callers refuse instead of silently answering about props. */
export function canonicalSubjectKey(ctx: VioletQueryContext, subject: string): string | null {
  const key = subject.trim().toLowerCase().replace(/\s+/g, ' ');
  if (['scenes', 'scene'].includes(key)) return 'scenes';
  if (['days', 'day', 'shoot days', 'shoot day'].includes(key)) return 'days';
  if (['cast', 'cast members', 'cast member', 'actors', 'actor'].includes(key)) return 'cast';
  if (['crew', 'crew members', 'crew member', 'crew roster', 'roster'].includes(key)) return 'crew';
  if (['departments', 'department', 'depts'].includes(key)) return 'departments';
  if (['locations', 'location'].includes(key)) return 'locations';
  if (['links', 'link'].includes(key)) return 'links';
  if (['budgetlines', 'budget lines', 'budget line', 'lines', 'line', 'budgetlinesofaccount'].includes(key)) return 'budgetLines';
  if (key === 'budget') return 'budget';
  if (['elements', 'element', 'items'].includes(key)) return 'elements';
  const cat = subjectCategory(ctx.project, subject);
  if (cat) return cat === 'element' ? 'elements' : cat;
  return null;
}

/** Canonical subject name used by the field catalog. */
export function fieldSubjectKey(ctx: VioletQueryContext, subject: string): SubjectKey | null {
  const key = canonicalSubjectKey(ctx, subject);
  if (!key) return null;
  if (key === 'scenes' || key === 'days' || key === 'cast' || key === 'crew' || key === 'departments' || key === 'locations' || key === 'budgetLines' || key === 'budget') return key;
  if (key === 'elements' || key === 'links') return key === 'links' ? null : 'elements';
  const cat = subjectCategory(ctx.project, key);
  if (cat === 'cast') return 'cast';
  if (cat) return 'elements';
  return null;
}

function elementRefForInfo(project: Project, item: ReportElementInfo): ElementReference {
  return {
    category: item.category,
    categoryLabel: item.category,
    key: item.category === 'cast' ? String(item.id) : String(item.name || item.id),
    boardId: item.boardId || '',
    name: item.name || '',
    label: item.boardId ? `${item.boardId}. ${item.name}` : item.name || item.id,
    element: {} as any,
  };
}

/** Project-wide scene metrics for an element/cast item (Reports'
 * ReportElementInfo counts scheduled scenes only; Violet must include
 * Boneyard/unplaced scenes and disclose them). */
export function withProjectElementMetrics(ctx: VioletQueryContext, items: ReportElementInfo[]): any[] {
  return items.map(item => {
    const ref = elementRefForInfo(ctx.project, item);
    const infos = ctx.allSceneInfos.filter(info => sceneHasElement(ctx.project, info.scene, ref));
    const scheduled = infos.filter(info => info.sectionIndex >= 0 && !!info.date).length;
    let pages = 0;
    for (const info of infos) {
      const raw: unknown = info.scene.pageCountDecimal;
      const value = raw == null || raw === '' ? NaN : Number(raw);
      if (Number.isFinite(value)) pages += value;
    }
    return {
      ...item,
      projectSceneCount: infos.length,
      projectScheduledSceneCount: scheduled,
      projectUnplacedSceneCount: infos.length - scheduled,
      projectTotalPages: pages,
    };
  });
}

function allElementItems(ctx: VioletQueryContext): ReportElementInfo[] {
  const cats = [
    ...ELEMENT_CATEGORIES.map(entry => entry.key),
    ...(ctx.project.customCategories || []).map(entry => entry.key),
  ];
  const out: ReportElementInfo[] = [];
  const seen = new Set<string>();
  for (const category of cats) {
    for (const item of getElementsFor(ctx.reportCtx, category)) {
      const sig = `${item.category}:${item.id}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(item);
    }
  }
  return out;
}

/** Resolve canonical items. Returns null for unknown subjects — never falls
 * back to props. Links/locations are explicit collections. */
export function resolveItems(ctx: VioletQueryContext, subject: string, category?: string): any[] | null {
  const key = canonicalSubjectKey(ctx, subject);
  if (!key) return null;
  if (key === 'scenes') return ctx.allSceneInfos;
  if (key === 'days') return ctx.reportCtx.dayInfos;
  if (key === 'cast') return withProjectElementMetrics(ctx, getElementsFor(ctx.reportCtx, 'cast'));
  if (key === 'crew') return ctx.reportCtx.crewItems;
  if (key === 'departments') return projectDepartmentItems(ctx.project);
  if (key === 'locations') return ctx.reportCtx.locationInfos;
  if (key === 'links') return ctx.project.links || [];
  if (key === 'budget') return null;
  if (key === 'budgetLines') {
    return ctx.reportCtx.budget ? flatBudgetLines(ctx.reportCtx.budget) : [];
  }
  if (key === 'elements') {
    const cat = category ? canonicalCategory(ctx.project, category) : undefined;
    if (cat && cat !== 'element') return withProjectElementMetrics(ctx, getElementsFor(ctx.reportCtx, cat));
    return withProjectElementMetrics(ctx, allElementItems(ctx));
  }
  const directCat = canonicalCategory(ctx.project, key);
  if (directCat && directCat !== 'element') return withProjectElementMetrics(ctx, getElementsFor(ctx.reportCtx, directCat));
  if (category) return withProjectElementMetrics(ctx, getElementsFor(ctx.reportCtx, category));
  return withProjectElementMetrics(ctx, allElementItems(ctx));
}

export interface FilterRefError {
  kind: 'not_found' | 'ambiguous';
  phrase: string;
  message: string;
  options?: string[];
}

/** Resolve include/exclude element references before filtering. Unresolved or
 * ambiguous refs are errors — never silently zero/all counts. */
export function validateSceneFilter(ctx: VioletQueryContext, filter: ReadFilter | undefined): FilterRefError | null {
  if (!filter) return null;
  for (const [phrase, label] of [[filter.element, 'include'], [filter.excludeElement, 'exclude']] as const) {
    if (!phrase) continue;
    const resolved = resolveElementReference(ctx.project, phrase);
    if (resolved.kind === 'not_found') {
      return { kind: 'not_found', phrase, message: resolved.message };
    }
    if (resolved.kind === 'ambiguous') {
      return {
        kind: 'ambiguous', phrase,
        message: `“${phrase}” matches more than one element. Name a category with its Board ID.`,
        options: resolved.options.map(option => option.label),
      };
    }
  }
  return null;
}

export function filterSceneInfos(ctx: VioletQueryContext, infos: ReportSceneInfo[], filter: ReadFilter | undefined): ReportSceneInfo[] {
  if (!filter) return infos;
  let elementRef: ReturnType<typeof resolveElementReference> | null = null;
  if (filter.element) elementRef = resolveElementReference(ctx.project, filter.element);
  let excludeRef: ReturnType<typeof resolveElementReference> | null = null;
  if (filter.excludeElement) excludeRef = resolveElementReference(ctx.project, filter.excludeElement);
  return infos.filter(info => {
    const scene = info.scene;
    if (filter.intExt && !sceneTypeEquals(scene.intExt, filter.intExt, 'intExt')) return false;
    if (filter.dayNight && !sceneTypeEquals(scene.dayNight, filter.dayNight, 'dayNight')) return false;
    if (filter.dayDate && (!info.date || info.date !== filter.dayDate)) return false;
    if (filter.missingLocation && String(scene.location || '').trim() !== '') return false;
    if (filter.missingSet && String(scene.set || '').trim() !== '') return false;
    if (filter.unplaced && info.sectionIndex >= 0 && !!info.date) return false;
    if (filter.scheduled && (info.sectionIndex < 0 || !info.date)) return false;
    if (elementRef) {
      if (elementRef.kind !== 'resolved' || !sceneHasElement(ctx.project, scene, elementRef.ref)) return false;
    }
    if (excludeRef) {
      if (excludeRef.kind === 'resolved' && sceneHasElement(ctx.project, scene, excludeRef.ref)) return false;
    }
    return true;
  });
}

export function applyFilter(ctx: VioletQueryContext, subject: string, items: any[], filter: ReadFilter | undefined): any[] {
  if (!filter) return items;
  const key = canonicalSubjectKey(ctx, subject);
  if (key === 'scenes') return filterSceneInfos(ctx, items as ReportSceneInfo[], filter);
  if (key === 'days') {
    if (!filter.dayDate) return items;
    return (items as ReportDayInfo[]).filter(day => day.date === filter.dayDate);
  }
  return items;
}

export interface NumericAggregate {
  value: number | null;
  contributors: number;
  missing: number;
}

export function aggregateNumbers(values: (number | null)[], op: 'sum' | 'min' | 'max' | 'avg'): NumericAggregate {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  const missing = values.length - known.length;
  if (known.length === 0) return { value: null, contributors: 0, missing };
  if (op === 'sum') return { value: known.reduce((sum, value) => sum + value, 0), contributors: known.length, missing };
  if (op === 'min') return { value: Math.min(...known), contributors: known.length, missing };
  if (op === 'max') return { value: Math.max(...known), contributors: known.length, missing };
  return { value: known.reduce((sum, value) => sum + value, 0) / known.length, contributors: known.length, missing };
}

export function budgetLines(ctx: VioletQueryContext): ComputedBudgetLine[] {
  return ctx.reportCtx.budget ? flatBudgetLines(ctx.reportCtx.budget) : [];
}