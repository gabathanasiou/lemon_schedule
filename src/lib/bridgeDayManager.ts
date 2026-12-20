import type { Action } from '../store/reducer';
import type { DayMeta, Project } from '../types';
import { getDayMeta, patchDayMeta } from './dayMeta';
import { computeLiveDayViews } from './liveDays';

/**
 * Agent-bridge Day Manager write: `update_day` (RM-97).
 *
 * Day details live on the governing DAYBREAK row (`daybreakMeta` via
 * `patchDayMeta`; base call time via the row's `daybreakCallTime`). A raw
 * UPDATE_ROW would replace the whole meta bundle, so this task-shaped wrapper
 * exists to validate field names/types, merge per field, allow explicit clears
 * (`null`) and protect the durable `productionDayId` identity. Everything else
 * the Day Manager shows is read by `get_days` / `get_day`; expenses, events and
 * calendar statuses stay on `apply_actions`.
 */

export interface AgentBridgeUpdateDayMetaPatch {
  locationId?: string | null;
  locationIds?: string[] | null;
  note?: string | null;
  weatherOverride?: DayMeta['weatherOverride'] | null;
  crewSlots?: DayMeta['crewSlots'] | null;
  excludedCrewDepts?: string[] | null;
  departmentPrecalls?: Record<string, string> | null;
  reportToId?: string | null;
  departmentReportTo?: Record<string, string> | null;
  elementCalls?: DayMeta['elementCalls'] | null;
  extraElements?: DayMeta['extraElements'] | null;
  includeBreaks?: string[] | null;
  includeNotes?: string[] | null;
}

export interface AgentBridgeUpdateDayParams {
  versionId?: string | null;
  sectionIndex?: number;
  chronoDay?: number;
  date?: string;
  /** Governing DAYBREAK row base call time, "HH:MM". */
  callTime?: string;
  /** Per-field day meta patch; `null` clears that field. */
  meta?: AgentBridgeUpdateDayMetaPatch;
}

export interface AgentBridgeUpdateDayResult {
  applied: true;
  versionId: string;
  sectionIndex: number;
  chronoDay: number;
  date: string;
  /** Read-back general call time from the governing daybreak row. */
  callTime: string;
  /** Field paths actually changed by this call. */
  changed: string[];
}

type MetaFieldKind = 'string' | 'string[]' | 'object' | 'array';

/** Current DayMeta planning fields an agent may patch through update_day.
 *  `productionDayId` (report identity), `callSheets` (zone editor) and legacy
 *  `overtime` are deliberately excluded. */
const META_FIELDS: Readonly<Record<string, MetaFieldKind>> = {
  locationId: 'string',
  locationIds: 'string[]',
  note: 'string',
  weatherOverride: 'object',
  crewSlots: 'array',
  excludedCrewDepts: 'string[]',
  departmentPrecalls: 'object',
  reportToId: 'string',
  departmentReportTo: 'object',
  elementCalls: 'object',
  extraElements: 'object',
  includeBreaks: 'string[]',
  includeNotes: 'string[]',
};

const RESERVED_META_KEYS: Readonly<Record<string, string>> = {
  productionDayId: 'productionDayId is owned by Daily Report identity and cannot be written through update_day.',
  callSheets: 'callSheets are per-day call-sheet zone blocks; edit them in the call-sheet editor (or apply_actions UPDATE_ROW) instead.',
  overtime: 'overtime is retired legacy metadata; use the Daily Report tools instead.',
};

const CALL_TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validateMetaValue(key: string, kind: MetaFieldKind, value: unknown): string | null {
  if (value === null) return null;
  if (kind === 'string' && typeof value !== 'string') return `meta.${key} must be a string or null.`;
  if (kind === 'string[]' && (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))) {
    return `meta.${key} must be an array of strings or null.`;
  }
  if (kind === 'object' && !isPlainObject(value)) return `meta.${key} must be an object or null.`;
  if (kind === 'array' && !Array.isArray(value)) return `meta.${key} must be an array or null.`;
  return null;
}

export interface AgentBridgeUpdateDayStore {
  getProject: () => Project;
  dispatch: (action: Action) => void;
}

function resolveDay(project: Project, params: AgentBridgeUpdateDayParams) {
  const ctx = computeLiveDayViews(project, params.versionId);
  if (!ctx) return null;
  const { sectionIndex, chronoDay, date } = params;
  const day = sectionIndex != null
    ? ctx.days.find((d) => d.sectionIndex === sectionIndex)
    : chronoDay != null
      ? ctx.days.find((d) => d.chronoDay === chronoDay)
      : date
        ? ctx.days.find((d) => d.date === date)
        : undefined;
  return day ? { ctx, day } : null;
}

/**
 * Patch one production day's day-manager fields (meta + base call time) and
 * return the read-back result. One undo entry when both kinds change.
 */
export function updateDay(store: AgentBridgeUpdateDayStore, params: AgentBridgeUpdateDayParams | null | undefined): AgentBridgeUpdateDayResult {
  const p = params ?? {};
  if (p.sectionIndex == null && p.chronoDay == null && !p.date) {
    throw new Error('update_day needs one of sectionIndex, chronoDay or date. Read get_days for valid days.');
  }
  const hasCallTime = p.callTime !== undefined;
  if (hasCallTime) {
    if (typeof p.callTime !== 'string' || !CALL_TIME_RE.test(p.callTime)) {
      throw new Error(`update_day.callTime must be a 24h "HH:MM" string (got ${JSON.stringify(p.callTime)}).`);
    }
  }
  const metaInput = p.meta;
  if (metaInput !== undefined && !isPlainObject(metaInput)) {
    throw new Error('update_day.meta must be an object keyed by DayMeta field name (null clears a field).');
  }
  const metaEntries = metaInput ? Object.entries(metaInput) : [];
  if (!hasCallTime && metaEntries.length === 0) {
    throw new Error('update_day needs at least one of callTime or meta (non-empty).');
  }
  for (const [key, value] of metaEntries) {
    if (Object.hasOwn(RESERVED_META_KEYS, key)) throw new Error(RESERVED_META_KEYS[key]);
    if (!Object.hasOwn(META_FIELDS, key)) {
      throw new Error(`Unknown update_day.meta field '${key}'. Allowed: ${Object.keys(META_FIELDS).join(', ')}.`);
    }
    const bad = validateMetaValue(key, META_FIELDS[key], value);
    if (bad) throw new Error(bad);
  }

  const project = store.getProject();
  if (p.versionId && !project.versions.some((v) => v.id === p.versionId)) {
    throw new Error(`Unknown versionId '${p.versionId}'. Read get_versions for valid schedule versions.`);
  }
  const resolved = resolveDay(project, p);
  if (!resolved) {
    const sel = p.sectionIndex != null ? `sectionIndex ${p.sectionIndex}` : p.chronoDay != null ? `chronoDay ${p.chronoDay}` : `date '${p.date}'`;
    throw new Error(`Day not found for ${sel}. Read get_days for valid days.`);
  }
  const { ctx, day } = resolved;
  const row = day.daybreakRow;
  if (!row) {
    throw new Error(`Day ${day.label} (${day.date}) has no governing daybreak row to write.`);
  }

  const rowMeta = getDayMeta(row);
  // Only dispatch fields that actually differ (no silent no-op undo entries).
  const effectiveMeta = metaEntries.filter(([key, value]) => {
    const currentValue = (rowMeta as Record<string, unknown>)[key];
    if (value === null) return Object.hasOwn(rowMeta, key);
    return currentValue === undefined || JSON.stringify(currentValue) !== JSON.stringify(value);
  });
  const callChanged = hasCallTime && (row.daybreakCallTime || '') !== p.callTime;
  if (!callChanged && effectiveMeta.length === 0) {
    throw new Error('update_day would make no change: the day already matches the requested callTime/meta values.');
  }

  const clearKeys: string[] = [];
  const setPatch: Partial<DayMeta> = {};
  for (const [key, value] of effectiveMeta) {
    if (value === null) clearKeys.push(key);
    else (setPatch as Record<string, unknown>)[key] = value;
  }
  // Cleared base → patchDayMeta merges the set values on top (one UPDATE_ROW).
  const clearedBase: DayMeta = { ...rowMeta };
  for (const key of clearKeys) delete (clearedBase as Record<string, unknown>)[key];

  const batch = callChanged && effectiveMeta.length > 0;
  if (batch) store.dispatch({ type: 'BATCH_START' });
  try {
    if (effectiveMeta.length > 0) {
      patchDayMeta(store.dispatch as never, ctx.version.id, { id: row.id, daybreakMeta: clearedBase }, setPatch);
    }
    if (callChanged) {
      store.dispatch({
        type: 'UPDATE_ROW',
        payload: { versionId: ctx.version.id, rowId: row.id, updates: { daybreakCallTime: p.callTime } },
      });
    }
  } finally {
    if (batch) store.dispatch({ type: 'BATCH_COMMIT' });
  }

  // Read-back verification: confirm the governing row now carries every change.
  const afterProc = store.getProject();
  const afterResolved = resolveDay(afterProc, p);
  const afterRow = afterResolved?.day.daybreakRow;
  if (!afterResolved || !afterRow) {
    throw new Error(`update_day could not read back the day after writing. Re-read get_days and get_day to reconcile.`);
  }
  const afterMeta = getDayMeta(afterRow);
  const changed: string[] = [];
  if (callChanged) {
    if ((afterRow.daybreakCallTime || '') !== p.callTime) {
      throw new Error(`update_day callTime write did not stick (expected ${p.callTime}, read back ${afterRow.daybreakCallTime || 'empty'}). Re-read get_day and reconcile.`);
    }
    changed.push('callTime');
  }
  for (const [key, value] of effectiveMeta) {
    if (value === null) {
      if (Object.hasOwn(afterMeta, key)) {
        throw new Error(`update_day could not clear meta.${key}. Re-read get_day and reconcile.`);
      }
    } else if (JSON.stringify((afterMeta as Record<string, unknown>)[key]) !== JSON.stringify(value)) {
      throw new Error(`update_day meta.${key} write did not stick. Re-read get_day and reconcile.`);
    }
    changed.push(`meta.${key}`);
  }
  return {
    applied: true,
    versionId: afterResolved.ctx.version.id,
    sectionIndex: day.sectionIndex,
    chronoDay: day.chronoDay,
    date: day.date,
    callTime: afterRow.daybreakCallTime || '',
    changed,
  };
}
