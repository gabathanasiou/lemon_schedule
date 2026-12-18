import type {
  CallTimeSettings, DailyReportBaselineResource, DailyReportResourceActual,
  DailyReportResourceStatus, Project,
} from '../types';
import type { DayView } from './dayViewModel';
import { computeElementCallChain, getCallTimeSettings } from './callTimes';
import { dayCallContext } from './dayCrew';
import { normalizeTime } from './timeUtils';

/**
 * RM-361 Wave 2b — Daily Production Report called-resources factual model.
 *
 * Pure, React/DOM-free module (worker-safe imports only): roster projection
 * from the canonical DayView, strict sparse normalizers for resource actuals,
 * and a plain variance helper. No overtime, pay, rental, surcharge or delay
 * causality logic lives here — resources are recorded facts only.
 */

export const RESOURCE_STATUSES = ['used', 'unused', 'noShow'] as const;

export type DailyReportResourceField = 'status' | 'stage' | 'released' | 'note';

/** Categories that are never part of the called-resources roster (crew and
 *  cast/background actors have their own report sections). */
const EXCLUDED_RESOURCE_CATEGORIES = new Set(['cast', 'backgroundActors']);

/** Built-in element category order, mirroring `ELEMENT_CATEGORIES` in
 *  `categories.ts` (which imports React/icons and is not worker-safe). Custom
 *  categories follow in `project.customCategories` order. */
const RESOURCE_CATEGORY_ORDER = [
  'set', 'props', 'stunts', 'vehicles', 'wardrobe', 'makeup', 'sfx', 'vfx',
  'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept',
];

const MAX_RESOURCE_NOTE = 500;

/** Stable lookup key for one resource actual: `["category","key"]` JSON. */
export function resourceKey(category: string, key: string): string {
  return JSON.stringify([category, key]);
}

/** Whether a category is tracked on the Daily Report by default/override.
 *  Default is tracked for every category except cast and backgroundActors;
 *  an explicit `resourceTracking[category]` boolean overrides that default.
 *  Custom categories are included. */
export function isResourceTracked(category: string, settings: CallTimeSettings | undefined): boolean {
  const explicit = settings?.resourceTracking?.[category];
  if (typeof explicit === 'boolean') return explicit;
  return !EXCLUDED_RESOURCE_CATEGORIES.has(category);
}

function compareText(a: string, b: string): number {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al < bl) return -1;
  if (al > bl) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function resourceCategoryOrder(project: Project): string[] {
  const out: string[] = [];
  const add = (key: string) => {
    if (key && !EXCLUDED_RESOURCE_CATEGORIES.has(key) && !out.includes(key)) out.push(key);
  };
  for (const key of RESOURCE_CATEGORY_ORDER) add(key);
  for (const custom of project.customCategories || []) add(custom.key);
  return out;
}

function elementCallOverrides(
  day: DayView,
  category: string,
  key: string,
): Record<string, string> | undefined {
  const byCategory = day.meta?.elementCalls?.[category];
  if (!byCategory) return undefined;
  if (byCategory[key]) return byCategory[key] as Record<string, string>;
  const lower = key.toLowerCase();
  for (const candidate of Object.keys(byCategory)) {
    if (candidate.toLowerCase() === lower) return byCategory[candidate] as Record<string, string>;
  }
  return undefined;
}

/**
 * Category-qualified roster of the day's called resources, using the canonical
 * DayView element set (scene elements + day extras, already deduped). Entries
 * with no configured stages are preserved with `plannedStages: {}`. Planned
 * stage clocks are snapshotted from the configured category stage chain,
 * anchored on the element's first-scene call (or day call for extras).
 * Order: configured category order, then name/key. Cast and background actors
 * are always excluded.
 */
export function projectDailyReportResources(
  day: DayView,
  project: Project,
  settings?: CallTimeSettings,
): DailyReportBaselineResource[] {
  const base = getCallTimeSettings(project);
  const resourceTracking = {
    ...(base.resourceTracking || {}),
    ...(settings?.resourceTracking || {}),
  };
  const cfg: CallTimeSettings = settings
    ? {
        stages: settings.stages?.length ? settings.stages : base.stages,
        categoryStages: settings.categoryStages || base.categoryStages,
        ...(Object.keys(resourceTracking).length > 0 ? { resourceTracking } : {}),
      }
    : {
        ...base,
        ...(Object.keys(resourceTracking).length > 0 ? { resourceTracking } : {}),
      };

  const order = resourceCategoryOrder(project);
  const rank = new Map(order.map((key, index) => [key, index]));
  const callCtx = dayCallContext(project, day.meta, day.callTime);

  const byCategory = new Map<string, DailyReportBaselineResource[]>();
  const seen = new Set<string>();

  for (const [category, list] of Object.entries(day.elements || {})) {
    if (EXCLUDED_RESOURCE_CATEGORIES.has(category)) continue;
    if (!isResourceTracked(category, cfg)) continue;
    for (const entry of list || []) {
      const key = String(entry.key ?? '').trim();
      if (!key) continue;
      const dedupeKey = resourceKey(category, key.toLowerCase());
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const stageKeys = cfg.categoryStages?.[category] || [];
      const plannedStages: Record<string, string> = {};
      if (stageKeys.length > 0) {
        const anchor = entry.firstCallTime || day.callTime || '';
        const chain = computeElementCallChain(
          cfg.stages,
          stageKeys,
          anchor,
          elementCallOverrides(day, category, key),
          callCtx,
        );
        const stageKeySet = new Set(stageKeys);
        for (const stage of cfg.stages) {
          if (!stageKeySet.has(stage.key)) continue;
          const time = chain[stage.key]?.time;
          if (time) plannedStages[stage.key] = time;
        }
      }

      const item: DailyReportBaselineResource = {
        category,
        key,
        name: entry.name || key,
        ...(entry.boardId ? { boardId: entry.boardId } : {}),
        ...(entry.added ? { added: true } : {}),
        plannedStages,
      };
      const bucket = byCategory.get(category);
      if (bucket) bucket.push(item);
      else byCategory.set(category, [item]);
    }
  }

  const categories = [...byCategory.keys()].sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return compareText(a, b);
  });

  const out: DailyReportBaselineResource[] = [];
  for (const category of categories) {
    const list = (byCategory.get(category) || []).slice().sort((a, b) => {
      const byName = compareText(a.name, b.name);
      return byName !== 0 ? byName : compareText(a.key, b.key);
    });
    out.push(...list);
  }
  return out;
}

/** `null` = explicit clear; `undefined` and every non-string are invalid. */
function normalizeAbsoluteClock(raw: unknown): { ok: true; value?: string } | { ok: false } {
  if (raw === null) return { ok: true };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  const time = normalizeTime(trimmed);
  return time ? { ok: true, value: time } : { ok: false };
}

/** `null` = explicit clear; `undefined` and every non-string are invalid. */
function normalizeNoteText(raw: unknown): { ok: true; value?: string } | { ok: false } {
  if (raw === null) return { ok: true };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  return { ok: true, value: trimmed.slice(0, MAX_RESOURCE_NOTE) };
}

/** `null` = explicit clear; `undefined` and every non-string are invalid. */
function normalizeStatusValue(raw: unknown): { ok: true; value?: DailyReportResourceStatus } | { ok: false } {
  if (raw === null) return { ok: true };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  if ((RESOURCE_STATUSES as readonly string[]).includes(trimmed)) {
    return { ok: true, value: trimmed as DailyReportResourceStatus };
  }
  return { ok: false };
}

/**
 * JSON-stable sparse builder: fixed key order (status, stages, released, note)
 * and lexicographically sorted stage keys. Returns null when nothing remains.
 */
function buildResourceActual(input: {
  status?: DailyReportResourceStatus;
  stages?: Record<string, string>;
  released?: string;
  note?: string;
}): DailyReportResourceActual | null {
  const out: DailyReportResourceActual = {};
  if (input.status) out.status = input.status;
  if (input.stages) {
    const stageKeys = Object.keys(input.stages).sort(compareText);
    const stages: Record<string, string> = {};
    for (const key of stageKeys) {
      const time = input.stages[key];
      if (time) stages[key] = time;
    }
    if (Object.keys(stages).length > 0) out.stages = stages;
  }
  if (input.released) out.released = input.released;
  if (input.note) out.note = input.note;
  return Object.keys(out).length > 0 ? out : null;
}

/** Sanitize an existing sparse resource actual into canonical key order.
 *  Invalid stored values are dropped; an empty result is null. */
export function normalizeResourceActual(raw: unknown): DailyReportResourceActual | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Partial<DailyReportResourceActual>;
  const status = normalizeStatusValue(v.status);
  const released = normalizeAbsoluteClock(v.released);
  const note = normalizeNoteText(v.note);

  let stages: Record<string, string> | undefined;
  if (v.stages && typeof v.stages === 'object' && !Array.isArray(v.stages)) {
    const cleaned: Record<string, string> = {};
    for (const [stageKey, rawTime] of Object.entries(v.stages)) {
      const key = String(stageKey ?? '').trim();
      if (!key) continue;
      const clock = normalizeAbsoluteClock(rawTime);
      if (clock.ok && clock.value) cleaned[key] = clock.value;
    }
    if (Object.keys(cleaned).length > 0) stages = cleaned;
  }

  return buildResourceActual({
    status: status.ok ? status.value : undefined,
    stages,
    released: released.ok ? released.value : undefined,
    note: note.ok ? note.value : undefined,
  });
}

/**
 * Normalize one field write on a resource's sparse actual. Matches the
 * `normalizeDailyReportFieldValue` contract:
 *   - `undefined` = invalid write (ignore; no undo entry);
 *   - `null` = clear (field removed; empty resource pruned to null);
 *   - otherwise the next sparse `DailyReportResourceActual` in stable key order.
 * `field` is `'status' | 'stage' | 'released' | 'note'`; `'stage'` requires a
 * non-empty `stageKey`. `null`/blank clears the targeted field. Clocks accept
 * only absolute values (`normalizeTime`); relative expressions are resolved by
 * the UI before storing. Notes are trimmed and capped at 500 chars.
 */
export function normalizeResourceField(
  field: DailyReportResourceField,
  value: unknown,
  stageKey?: string,
  current?: DailyReportResourceActual,
): DailyReportResourceActual | null | undefined {
  const base = normalizeResourceActual(current) || {};
  let status = base.status;
  let stages: Record<string, string> | undefined = base.stages ? { ...base.stages } : undefined;
  let released = base.released;
  let note = base.note;

  if (field === 'stage') {
    const key = typeof stageKey === 'string' ? stageKey.trim() : '';
    if (!key) return undefined;
    if (value === null) {
      if (stages) delete stages[key];
    } else if (typeof value !== 'string') {
      return undefined;
    } else {
      const trimmed = value.trim();
      if (!trimmed) {
        if (stages) delete stages[key];
      } else {
        const time = normalizeTime(trimmed);
        if (!time) return undefined;
        stages = { ...(stages || {}), [key]: time };
      }
    }
    return buildResourceActual({ status, stages, released, note });
  }

  if (field === 'status') {
    const normalized = normalizeStatusValue(value);
    if (!normalized.ok) return undefined;
    status = normalized.value;
    return buildResourceActual({ status, stages, released, note });
  }

  if (field === 'released') {
    const normalized = normalizeAbsoluteClock(value);
    if (!normalized.ok) return undefined;
    released = normalized.value;
    return buildResourceActual({ status, stages, released, note });
  }

  if (field === 'note') {
    const normalized = normalizeNoteText(value);
    if (!normalized.ok) return undefined;
    note = normalized.value;
    return buildResourceActual({ status, stages, released, note });
  }

  return undefined;
}

/**
 * Signed variance in minutes (`actual − planned`) between two absolute clocks
 * within one day. Null when either clock is missing/malformed. A backwards
 * difference larger than 12 hours is treated as crossing midnight (+1440) —
 * otherwise the plain signed difference is kept (no causality inferred).
 */
export function resourceVarianceMinutes(
  planned: string | undefined,
  actual: string | undefined,
): number | null {
  if (typeof planned !== 'string' || typeof actual !== 'string') return null;
  const p = normalizeTime(planned.trim());
  const a = normalizeTime(actual.trim());
  if (!p || !a) return null;
  const [ph, pm] = p.split(':').map(Number);
  const [ah, am] = a.split(':').map(Number);
  const plannedMin = ph * 60 + pm;
  const actualMin = ah * 60 + am;
  let diff = actualMin - plannedMin;
  if (diff < -720) diff += 1440;
  return diff === 0 ? 0 : diff;
}
