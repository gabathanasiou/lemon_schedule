/** Canonical item resolution, filters and typed aggregates for schema reads. */
import type { Project } from '../../../types';
import { getElementsFor, projectDepartmentItems, type ReportDayInfo, type ReportElementInfo, type ReportSceneInfo } from '../../reportData';
import { flatBudgetLines, type ComputedBudgetLine } from '../../budget/calc';
import { resolveCategoryWord, resolveElementReference, sceneHasElement } from '../references';
import { ELEMENT_CATEGORIES } from '../../categories';
import type { VioletQueryContext } from './context';
import type { ReadFilter } from './types';

export type SubjectKey = 'scenes' | 'days' | 'cast' | 'elements' | 'crew' | 'departments' | 'locations' | 'budgetLines';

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

export function resolveItems(ctx: VioletQueryContext, subject: string, category?: string): any[] {
  const key = subject.toLowerCase();
  if (key === 'scenes') return ctx.allSceneInfos;
  if (key === 'days') return ctx.reportCtx.dayInfos;
  if (key === 'cast') return getElementsFor(ctx.reportCtx, 'cast');
  if (key === 'crew') return ctx.reportCtx.crewItems;
  if (key === 'departments') return projectDepartmentItems(ctx.project);
  if (key === 'locations') return ctx.reportCtx.locationInfos;
  if (key === 'budgetlines' || key === 'budgetlinesofaccount' || key === 'lines') {
    return ctx.reportCtx.budget ? flatBudgetLines(ctx.reportCtx.budget) : [];
  }
  const cat = category || subjectCategory(ctx.project, subject) || 'props';
  if (cat === 'element') {
    const cats = [
      ...ELEMENT_CATEGORIES.map(entry => entry.key),
      ...(ctx.project.customCategories || []).map(entry => entry.key),
    ];
    const out: ReportElementInfo[] = [];
    const seen = new Set<string>();
    for (const one of cats) {
      for (const item of getElementsFor(ctx.reportCtx, one)) {
        const sig = `${item.category}:${item.id}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push(item);
      }
    }
    return out;
  }
  return getElementsFor(ctx.reportCtx, cat);
}

export function filterSceneInfos(ctx: VioletQueryContext, infos: ReportSceneInfo[], filter: ReadFilter | undefined): ReportSceneInfo[] {
  if (!filter) return infos;
  let elementRef: ReturnType<typeof resolveElementReference> | null = null;
  if (filter.element) elementRef = resolveElementReference(ctx.project, filter.element);
  let excludeRef: ReturnType<typeof resolveElementReference> | null = null;
  if (filter.excludeElement) excludeRef = resolveElementReference(ctx.project, filter.excludeElement);
  return infos.filter(info => {
    const scene = info.scene;
    if (filter.intExt && String(scene.intExt || '').toUpperCase() !== filter.intExt) return false;
    if (filter.dayNight && String(scene.dayNight || '').toUpperCase() !== filter.dayNight.toUpperCase()) return false;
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
  const key = subject.toLowerCase();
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

export function countElementScenes(ctx: VioletQueryContext, elementPhrase: string): { refLabel: string; scheduled: number; unplaced: number; total: number; days: string[] } | null {
  const resolved = resolveElementReference(ctx.project, elementPhrase);
  if (resolved.kind !== 'resolved') return null;
  const ref = resolved.ref;
  const infos = ctx.allSceneInfos.filter(info => sceneHasElement(ctx.project, info.scene, ref));
  const scheduled = infos.filter(info => info.sectionIndex >= 0 && !!info.date);
  const days = [...new Set(scheduled.map(info => info.date))].sort();
  return {
    refLabel: ref.label,
    scheduled: scheduled.length,
    unplaced: infos.length - scheduled.length,
    total: infos.length,
    days,
  };
}

export function budgetLines(ctx: VioletQueryContext): ComputedBudgetLine[] {
  return ctx.reportCtx.budget ? flatBudgetLines(ctx.reportCtx.budget) : [];
}
