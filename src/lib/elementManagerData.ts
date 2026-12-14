import type { CustomCategoryDef, Project } from '../types';
import { compareBoardIds } from './boardIds';
import { CAST_DETAIL_FIELDS, castDetailsOf, type CastDetailKey, type CastDetails } from './castDetails';
import { isMultiValue } from './categories';
import { boardIdOf, countOccurrences, elementKey, loadCategoryElements } from './elements';
import type { ManagerSearchRecord } from './managerSearch';

/**
 * Pure row/sort/search helpers for the Element Manager (roadmap 404).
 *
 * The manager's sort indicator and its row order share ONE comparator here —
 * never a cast-only sort in `loadRows`. Comparators are category-independent
 * (they read each row's resolved `boardId`, or the host's live field resolver
 * for cast's editable `id`) so switching category cannot leak a stale comparator.
 */

export type ElementSortMode = 'id' | 'name' | 'occurrences';

export interface SortableElementRow {
  key: string;
  id: string;
  name: string;
  boardId: string;
  occ: number;
}

export type ElementManagerRow = SortableElementRow & Record<CastDetailKey, string>;

/** Cast keeps Board ID order by default (roadmap 257); other categories sort by name. */
export function defaultElementSortMode(category: string): ElementSortMode {
  return category === 'cast' ? 'id' : 'name';
}

function displayName(row: SortableElementRow): string {
  return row.name || row.id;
}

function compareByName(a: SortableElementRow, b: SortableElementRow): number {
  return displayName(a).toLowerCase().localeCompare(displayName(b).toLowerCase())
    || displayName(a).localeCompare(displayName(b))
    || a.id.localeCompare(b.id)
    || a.key.localeCompare(b.key);
}

function compareById(
  a: SortableElementRow,
  b: SortableElementRow,
  boardIdOfRow: (row: SortableElementRow) => string,
): number {
  return compareBoardIds(boardIdOfRow(a), boardIdOfRow(b))
    || a.id.localeCompare(b.id)
    || a.key.localeCompare(b.key);
}

function compareByOccurrences(a: SortableElementRow, b: SortableElementRow): number {
  return (b.occ - a.occ) || compareByName(a, b);
}

/** `boardIdOfRow` lets a host point at a live editable field (the cast manager's
 *  Board ID cell edits `id`, not the snapshot `boardId`) — defaults to `row.boardId`. */
export function compareElementRows(
  mode: ElementSortMode,
  a: SortableElementRow,
  b: SortableElementRow,
  boardIdOfRow: (row: SortableElementRow) => string = row => row.boardId,
): number {
  if (mode === 'id') return compareById(a, b, boardIdOfRow);
  if (mode === 'occurrences') return compareByOccurrences(a, b);
  return compareByName(a, b);
}

export function sortElementRows<T extends SortableElementRow>(
  rows: readonly T[],
  mode: ElementSortMode,
  boardIdOfRow?: (row: SortableElementRow) => string,
): T[] {
  return [...rows].sort((a, b) => compareElementRows(mode, a, b, boardIdOfRow));
}

/** The category-relevant slice of the scenes — equal signatures mean occurrence
 *  counts (and scene-derived elements) cannot have changed. */
export function sceneCategorySignature(
  scenes: readonly unknown[] | undefined,
  category: string,
  customCategories?: CustomCategoryDef[],
): string {
  // The parsing mode is part of the slice: toggling a custom category's
  // multiValue setting changes counts even when the scene text is unchanged.
  const mode = isMultiValue(category, customCategories) ? 'multi' : 'single';
  if (!scenes || scenes.length === 0) return `0|${mode}`;
  return `${mode}|${scenes.map(scene => String((scene as Record<string, unknown>)?.[category] ?? '')).join('\u001f')}`;
}

export interface OccurrenceCounter {
  /** Counts for `category`, recomputed only when that category's scene values
   *  or single/multi-value setting change. */
  countsFor: (
    project: Pick<Project, 'scenes'> & { customCategories?: CustomCategoryDef[] },
    category: string,
  ) => Map<string, number>;
}

/** Small per-project memo around `countOccurrences`: unrelated edits (scene
 *  description, schedule rows, other categories) never rebuild a category's counts. */
export function createOccurrenceCounter(): OccurrenceCounter {
  const cache = new Map<string, { signature: string; counts: Map<string, number> }>();
  return {
    countsFor(project, category) {
      const scenes = project.scenes || [];
      const signature = sceneCategorySignature(scenes, category, project.customCategories);
      const hit = cache.get(category);
      if (hit && hit.signature === signature) return hit.counts;
      const counts = countOccurrences(scenes, category, category === 'cast', project.customCategories);
      cache.set(category, { signature, counts });
      return counts;
    },
  };
}

/** Build one category's rows (store order) from the store + occurrence counts. */
export function buildElementRows(
  project: Pick<Project, 'scenes' | 'castMembers' | 'breakdownElements' | 'customCategories'>,
  category: string,
  counts: Map<string, number>,
): ElementManagerRow[] {
  return loadCategoryElements(project, category).map(e => ({
    key: elementKey(e),
    id: e.id,
    name: e.name,
    boardId: boardIdOf(e, category),
    occ: counts.get((category === 'cast' ? e.id : e.name).toLowerCase()) || 0,
    ...castDetailsOf(category === 'cast' ? (e as unknown as CastDetails) : null),
  }));
}

export interface SearchCategory {
  key: string;
  isCustom: boolean;
}

/** Deep-search records for every element in every category (roadmap 172/305) —
 *  built straight from the elements so search never pays for occurrence counts
 *  across every category. */
export function buildElementSearchRecords(
  project: Pick<Project, 'scenes' | 'castMembers' | 'breakdownElements' | 'customCategories'>,
  categories: readonly SearchCategory[],
  categoryLabelOf: (key: string, isCustom: boolean) => string,
): ManagerSearchRecord[] {
  const out: ManagerSearchRecord[] = [];
  const castById = new Map((project.castMembers || []).map(m => [m.id, m]));
  for (const { key, isCustom } of categories) {
    const categoryLabel = categoryLabelOf(key, isCustom);
    for (const e of loadCategoryElements(project, key)) {
      // `loadCategoryElements` trims cast to id/name — read the performer
      // details from the cast member itself.
      const details = key === 'cast' ? (castById.get(e.id) as Partial<CastDetails> | undefined) : undefined;
      const rawBoardId = boardIdOf(e, key);
      const boardId = rawBoardId.trim();
      const name = (e.name || '').trim() || e.id || elementKey(e);
      const fields = [
        { key: 'boardId', label: 'Board ID', value: rawBoardId || '' },
        { key: 'name', label: 'Name', value: e.name || '' },
        ...(key === 'cast'
          ? CAST_DETAIL_FIELDS.map(f => ({ key: f.key, label: f.label, value: String(details?.[f.key] || '') }))
          : []),
      ];
      // Board IDs are part of an element's identity — "1. BOB" (roadmap 305).
      // The detail is the artiste for cast, never "Board ID: n" (the kit
      // matches detail text, so the label would match every row).
      const performer = key === 'cast' ? String(details?.performer || '').trim() : '';
      out.push({
        categoryKey: key,
        categoryLabel,
        rowKey: elementKey(e),
        label: boardId && name !== boardId ? `${boardId}. ${name}` : name,
        detail: performer || undefined,
        fields,
      });
    }
  }
  return out;
}
