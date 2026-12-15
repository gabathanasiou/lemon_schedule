import type { CustomCategoryDef, Scene } from '../types';
import { getFieldItems } from './categories';
import { boardIdMapFor, compareBoardIds, elementDisplayName } from './elements';
import { filterGlideRows } from './glideFilter';
import { formatPageCount, naturalSortSceneStrings } from './utils';

/**
 * Element Breakdown read model (roadmap 412) — ONE pure builder shared by the
 * on-screen view and the detailed print. It groups scenes by element, counts
 * every scene/page (placed or not) and separates placed scenes from
 * unscheduled work instead of rendering a `?`.
 *
 * Placement is the schedule's own `sceneToSection` map: a scene is placed only
 * when it maps to a section that has a date. Everything else is explicitly
 * "Unscheduled" even though it still counts toward scene count and pages.
 */

export type ElementBreakdownSortKey = 'name' | 'scenes' | 'pages' | 'days' | 'unscheduled';

export interface ElementBreakdownSort {
  key: ElementBreakdownSortKey;
  direction: 'asc' | 'desc';
}

export const DEFAULT_ELEMENT_BREAKDOWN_SORT: ElementBreakdownSort = { key: 'name', direction: 'asc' };

export interface ElementBreakdownProject {
  castMembers?: { id: string; name: string }[];
  breakdownElements?: Record<string, { id: string; name: string; boardId?: string }[]>;
  customCategories?: CustomCategoryDef[];
}

export interface ScenePlacement {
  /** sceneId → section index for scenes placed on the stripboard. */
  sceneToSection: ReadonlyMap<string, number>;
  /** A section without a date cannot place a scene; defaults to always dated. */
  hasSectionDate?: (sectionIndex: number) => boolean;
}

export interface ElementBreakdownPlacement extends ScenePlacement {
  /** Formats a section's day/date label (e.g. "Day 1 (Dec 14)"). */
  formatSectionDate: (sectionIndex: number) => string;
}

export interface ScenePlacementResult {
  placed: boolean;
  /** Dated section index when placed, otherwise null. */
  sectionIndex: number | null;
}

/** ONE placement rule shared by the Element Breakdown read model, the report
 *  element collection and scoped lookups: a scene is placed only when it maps
 *  to a section that has a date. */
export function scenePlacementOf(placement: ScenePlacement, sceneId: string): ScenePlacementResult {
  const mapped = placement.sceneToSection.get(sceneId);
  const placed = mapped != null && (!placement.hasSectionDate || placement.hasSectionDate(mapped));
  return { placed, sectionIndex: placed ? mapped : null };
}

export interface ElementPlacementSummary {
  /** Total scenes in the supplied set (placed + unplaced). */
  sceneCount: number;
  scheduledCount: number;
  unscheduledCount: number;
  /** Unique dated section indices (ascending) — the element's shoot days. */
  sectionIndices: number[];
  shootDayCount: number;
}

/** ONE unscheduled/shoot-day summary over a scene set. The Element Breakdown
 *  read model, `reportData` element counts and scoped report lookups all call
 *  this — never re-derive unscheduled or shoot-day counts separately. */
export function summarizeElementPlacement(
  sceneIds: readonly string[],
  placement: ScenePlacement,
): ElementPlacementSummary {
  let scheduledCount = 0;
  const indices = new Set<number>();
  for (const sceneId of sceneIds) {
    const { placed, sectionIndex } = scenePlacementOf(placement, sceneId);
    if (!placed || sectionIndex == null) continue;
    scheduledCount++;
    indices.add(sectionIndex);
  }
  const sectionIndices = [...indices].sort((a, b) => a - b);
  return {
    sceneCount: sceneIds.length,
    scheduledCount,
    unscheduledCount: sceneIds.length - scheduledCount,
    sectionIndices,
    shootDayCount: sectionIndices.length,
  };
}

export interface ElementBreakdownScene {
  id: string;
  sceneNumber: string;
  set: string;
  intExt: string;
  dayNight: string;
  pageCount: string;
  pageCountDecimal: number;
  pagesLabel: string;
  placed: boolean;
  sectionIndex: number | null;
  dayLabel: string | null;
}

export interface ElementBreakdownRow {
  /** Uppercase scene value — the row's stable identity within the category. */
  key: string;
  rawName: string;
  /** Canonical Board-ID label ("1. GEORGE" / "7. GUN"). */
  name: string;
  boardId: string;
  /** Every scene referencing the element — including unscheduled scenes. */
  sceneCount: number;
  scheduledCount: number;
  unscheduledCount: number;
  pageCountDecimal: number;
  pagesLabel: string;
  /** Unique placed shoot days (section indices), not scene occurrences. */
  shootDayCount: number;
  shootDayLabels: string[];
  shootDaysText: string;
  sceneNumbers: string;
  placementSummary: string;
  /** All referencing scenes in natural scene-number order. */
  scenes: ElementBreakdownScene[];
}

export function buildElementBreakdownRows(input: {
  scenes: readonly Scene[];
  category: string;
  project: ElementBreakdownProject;
  placement: ElementBreakdownPlacement;
}): ElementBreakdownRow[] {
  const { scenes, category, project, placement } = input;
  const { formatSectionDate } = placement;
  const boardIds = boardIdMapFor(project, category);
  const customCategories = project.customCategories;

  const byKey = new Map<string, { rawName: string; scenes: Scene[] }>();
  for (const scene of scenes) {
    const raw = String((scene as any)[category] ?? '');
    const values = getFieldItems(category, raw, customCategories);
    const seenInScene = new Set<string>();
    for (const value of values) {
      const key = value.toUpperCase();
      if (seenInScene.has(key)) continue;
      seenInScene.add(key);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { rawName: value, scenes: [] };
        byKey.set(key, entry);
      }
      entry.scenes.push(scene);
    }
  }

  const rows: ElementBreakdownRow[] = [];
  for (const [key, entry] of byKey) {
    const sortedScenes = [...entry.scenes].sort((a, b) =>
      naturalSortSceneStrings(a.sceneNumber || '', b.sceneNumber || '') || a.id.localeCompare(b.id),
    );
    const sceneRows: ElementBreakdownScene[] = sortedScenes.map(scene => {
      const { placed, sectionIndex } = scenePlacementOf(placement, scene.id);
      const pageCountDecimal = scene.pageCountDecimal || 0;
      return {
        id: scene.id,
        sceneNumber: scene.sceneNumber || '',
        set: scene.set || '',
        intExt: scene.intExt || '',
        dayNight: scene.dayNight || '',
        pageCount: scene.pageCount || '',
        pageCountDecimal,
        pagesLabel: formatPageCount(pageCountDecimal),
        placed,
        sectionIndex,
        dayLabel: placed && sectionIndex != null ? formatSectionDate(sectionIndex) : null,
      };
    });

    const stats = summarizeElementPlacement(sortedScenes.map(scene => scene.id), placement);
    const sectionIndices = stats.sectionIndices;
    const shootDayLabels = sectionIndices.map(index => formatSectionDate(index));
    const pageCountDecimal = sceneRows.reduce((sum, s) => sum + s.pageCountDecimal, 0);
    const scheduledCount = stats.scheduledCount;
    const unscheduledCount = stats.unscheduledCount;
    const boardId = boardIds.get(key.toLowerCase()) || '';

    rows.push({
      key,
      rawName: entry.rawName,
      name: elementDisplayName(project, category, entry.rawName),
      boardId,
      sceneCount: sceneRows.length,
      scheduledCount,
      unscheduledCount,
      pageCountDecimal,
      pagesLabel: formatPageCount(pageCountDecimal),
      shootDayCount: shootDayLabels.length,
      shootDayLabels,
      shootDaysText: shootDayLabels.join(', '),
      sceneNumbers: sceneRows.map(s => s.sceneNumber).filter(Boolean).join(', '),
      placementSummary: describeElementPlacement(sceneRows.length, scheduledCount, unscheduledCount),
      scenes: sceneRows,
    });
  }
  return rows;
}

export function describeElementPlacement(sceneCount: number, scheduledCount: number, unscheduledCount: number): string {
  if (sceneCount === 0) return 'No scenes';
  const scenesWord = sceneCount === 1 ? 'scene' : 'scenes';
  if (unscheduledCount === 0) return `All ${sceneCount} ${scenesWord} scheduled`;
  if (scheduledCount === 0) {
    return `Not on the schedule — ${unscheduledCount} unscheduled ${unscheduledCount === 1 ? 'scene' : 'scenes'}`;
  }
  return `${scheduledCount} of ${sceneCount} scenes scheduled · ${unscheduledCount} unscheduled`;
}

/** Board-ID order (unnumbered last), then natural name. */
function compareElementIdentity(a: ElementBreakdownRow, b: ElementBreakdownRow): number {
  if (a.boardId || b.boardId) {
    if (a.boardId && b.boardId) {
      const byBoard = compareBoardIds(a.boardId, b.boardId);
      if (byBoard !== 0) return byBoard;
    } else {
      return a.boardId ? -1 : 1;
    }
  }
  return naturalSortSceneStrings(a.rawName, b.rawName) || a.key.localeCompare(b.key);
}

export function sortElementBreakdownRows(
  rows: readonly ElementBreakdownRow[],
  sort: ElementBreakdownSort = DEFAULT_ELEMENT_BREAKDOWN_SORT,
): ElementBreakdownRow[] {
  const valueOf = (row: ElementBreakdownRow): number => {
    switch (sort.key) {
      case 'scenes': return row.sceneCount;
      case 'pages': return row.pageCountDecimal;
      case 'days': return row.shootDayCount;
      case 'unscheduled': return row.unscheduledCount;
      default: return 0;
    }
  };
  return [...rows].sort((a, b) => {
    if (sort.key === 'name') {
      const byName = compareElementIdentity(a, b);
      return sort.direction === 'desc' ? -byName : byName;
    }
    const diff = sort.direction === 'desc' ? valueOf(b) - valueOf(a) : valueOf(a) - valueOf(b);
    return diff !== 0 ? diff : compareElementIdentity(a, b);
  });
}

export function elementBreakdownSearchValues(row: ElementBreakdownRow): string[] {
  return [
    row.name,
    row.rawName,
    row.boardId,
    row.key,
    row.sceneNumbers,
    ...row.shootDayLabels,
  ];
}

/** Search within the category: comma tags AND-match the visible identity,
 *  scene numbers and day labels (same matcher as the Glide row filter). */
export function filterElementBreakdownRows(
  rows: readonly ElementBreakdownRow[],
  query: string,
): ElementBreakdownRow[] {
  return filterGlideRows(rows as ElementBreakdownRow[], query, elementBreakdownSearchValues);
}
