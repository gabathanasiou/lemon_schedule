import type { Dispatch } from 'react';
import type { DayCrewCall, DayMeta, ScheduleRow } from '../types';

/**
 * Canonical owner of `ScheduleRow.daybreakMeta` (D6). Day properties live on
 * the GOVERNING DAYBREAK row — the daybreak above a section, exactly like
 * `daybreakCallTime` (D4). Nothing reads the raw field; every access, write
 * and empty-check goes through this module so the storage convention has one
 * home. The shape itself lives in `types.ts`.
 */

export const EMPTY_DAY_META: DayMeta = {};

/** Minimal section shape `daybreakAbove` needs (SectionInfo satisfies it). */
export interface DaySectionLike {
  index: number;
  isPinned?: boolean;
  daybreakRow?: ScheduleRow;
}

/**
 * The daybreak row that governs the section at `index` — the daybreak ABOVE
 * it (the pinned daybreak for the first production day). This is the one row
 * that carries the day's call time AND `daybreakMeta`. Consolidates the two
 * ad-hoc copies that used to live in `reportData.ts` and `violations.ts`.
 */
export function daybreakAbove(sections: DaySectionLike[], index: number): ScheduleRow | undefined {
  return sections[index - 1]?.daybreakRow;
}

/**
 * Base call time of the section at `index`: the governing daybreak's call
 * time, falling back to the section's own closing daybreak, then `fallback`.
 * One source for the `above?.daybreakCallTime || own?.daybreakCallTime || '08:00'`
 * recipe.
 */
export function sectionCallTime(sections: DaySectionLike[], index: number, fallback = '08:00'): string {
  const above = daybreakAbove(sections, index);
  const own = sections[index]?.daybreakRow;
  return above?.daybreakCallTime || own?.daybreakCallTime || fallback;
}

/** The day properties for a row (never undefined; `EMPTY_DAY_META` otherwise). */
export function getDayMeta(row?: ScheduleRow | null): DayMeta {
  return row?.daybreakMeta ?? EMPTY_DAY_META;
}

/** Follow or clear cast Board-ID references in this day's call overrides and
 *  added-element lists. Returns the same object when nothing changes. */
export function cascadeCastInDayMeta(
  meta: DayMeta,
  fromId: string,
  toId?: string,
): DayMeta | undefined {
  const from = String(fromId || '').trim();
  if (!from || !meta || typeof meta !== 'object') return meta;
  const target = toId === undefined ? undefined : String(toId || '').trim();
  let next = meta;
  let changed = false;

  const castCalls = meta.elementCalls?.cast;
  if (castCalls && Object.prototype.hasOwnProperty.call(castCalls, from)) {
    const calls = { ...castCalls };
    const value = calls[from];
    delete calls[from];
    if (target && !Object.prototype.hasOwnProperty.call(calls, target)) calls[target] = value;
    const elementCalls = { ...(meta.elementCalls || {}) };
    if (Object.keys(calls).length > 0) elementCalls.cast = calls;
    else delete elementCalls.cast;
    next = {
      ...next,
      ...(Object.keys(elementCalls).length > 0 ? { elementCalls } : { elementCalls: undefined }),
    };
    changed = true;
  }

  const extras = meta.extraElements?.cast;
  if (Array.isArray(extras) && extras.some(key => String(key).toLowerCase() === from.toLowerCase())) {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const key of extras) {
      const text = String(key);
      const replaces = text.toLowerCase() === from.toLowerCase();
      if (replaces && !target) continue;
      const mapped = replaces ? target! : text;
      const norm = mapped.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      list.push(mapped);
    }
    const extraElements = { ...(meta.extraElements || {}) };
    if (list.length > 0) extraElements.cast = list;
    else delete extraElements.cast;
    next = {
      ...next,
      ...(Object.keys(extraElements).length > 0 ? { extraElements } : { extraElements: undefined }),
    };
    changed = true;
  }

  if (!changed) return meta;
  const cleaned = Object.fromEntries(
    Object.entries(next).filter(([, value]) => value !== undefined),
  ) as DayMeta;
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

/** Canonical read of the durable production-day anchor (trimmed id or undefined). */
export function productionDayIdOfMeta(meta?: Pick<DayMeta, 'productionDayId'> | null): string | undefined {
  const raw = meta?.productionDayId;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed || undefined;
}

/** Immutable meta with the production-day anchor set (identity writer). */
export function withProductionDayId(meta: DayMeta | undefined, id: string): DayMeta {
  return { ...(meta || {}), productionDayId: id };
}

/** Immutable meta with only the durable anchor removed; returns undefined
 *  when no planning properties remain. */
export function withoutProductionDayId(meta: DayMeta): DayMeta | undefined {
  if (!('productionDayId' in meta)) return meta;
  const { productionDayId: _dropped, ...rest } = meta;
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/**
 * Ordinary day-meta replacement/clearing must never drop an existing
 * production-day anchor. Preserves the previous id onto the incoming meta
 * (even when incoming is empty/undefined or tries to set a different id).
 */
export function preserveDayMetaProductionDayId(
  previous: DayMeta | undefined,
  incoming: DayMeta | undefined,
): DayMeta | undefined {
  const anchor = productionDayIdOfMeta(previous);
  if (!anchor) return incoming;
  if (productionDayIdOfMeta(incoming) === anchor) return incoming;
  return { ...(incoming || {}), productionDayId: anchor };
}

/** True when a day carries NO user data — the delete warning and bulk-op copy
 *  only fire for days that would actually lose something. */
export function isEmptyDayMeta(meta?: DayMeta | null): boolean {
  if (!meta) return true;
  // An id-only anchor is still durable report history — never treat it as empty.
  if (productionDayIdOfMeta(meta)) return false;
  if (meta.locationId) return false;
  if (meta.locationIds && meta.locationIds.length > 0) return false;
  if (meta.note && meta.note.trim()) return false;
  // Manual weather counts even while disabled — the typed values would be lost.
  if (meta.weatherOverride) return false;
  if (meta.crewIds && meta.crewIds.length > 0) return false;
  if (meta.crewSlots && meta.crewSlots.length > 0) return false;
  if (meta.excludedCrewDepts && meta.excludedCrewDepts.length > 0) return false;
  if (meta.departmentPrecalls && Object.keys(meta.departmentPrecalls).length > 0) return false;
  if (meta.reportToId) return false;
  if (meta.departmentReportTo && Object.keys(meta.departmentReportTo).length > 0) return false;
  if (meta.elementCalls) {
    for (const category of Object.keys(meta.elementCalls)) {
      if (Object.keys(meta.elementCalls[category] || {}).length > 0) return false;
    }
  }
  if (meta.extraElements) {
    for (const category of Object.keys(meta.extraElements)) {
      if ((meta.extraElements[category] || []).length > 0) return false;
    }
  }
  if (meta.callSheets && Object.keys(meta.callSheets).length > 0) return false;
  if (meta.overtime) return false;
  return true;
}

/**
 * Writes a `daybreakMeta` patch through `UPDATE_ROW` (single-row — preferred
 * over rebuilding the version's rows). `row` supplies both the id and the
 * current meta so the patch merges instead of replacing the whole bundle.
 */
export function patchDayMeta(
  dispatch: Dispatch<any>,
  versionId: string,
  row: Pick<ScheduleRow, 'id' | 'daybreakMeta'>,
  patch: Partial<DayMeta>,
): void {
  // Ordinary planning edits clear/patch planning fields only; the durable
  // production-day anchor is owned by the identity helpers and stays intact.
  const { productionDayId: _identity, ...planningPatch } = patch;
  dispatch({
    type: 'UPDATE_ROW',
    payload: {
      versionId,
      rowId: row.id,
      updates: { daybreakMeta: { ...row.daybreakMeta, ...planningPatch } },
    },
  });
}

/**
 * Immutably sets (or clears, when `raw` is blank) one crew person's call-time
 * override. Returns `undefined` when the list would be empty. The Crew grid's
 * single write path.
 */
export function setCrewCall(
  crewCalls: DayCrewCall[] | undefined,
  personId: string,
  raw: string,
): DayCrewCall[] | undefined {
  const calls = [...(crewCalls || [])];
  const idx = calls.findIndex(c => c.personId === personId);
  const value = raw.trim();
  if (idx >= 0) {
    if (value) calls[idx] = { ...calls[idx], callTime: value };
    else {
      const next = { ...calls[idx] };
      delete next.callTime;
      if (!next.note) calls.splice(idx, 1);
      else calls[idx] = next;
    }
  } else if (value) {
    calls.push({ personId, callTime: value });
  }
  return calls.length ? calls : undefined;
}

/**
 * Item 164: immutably adds/removes one element key to the day's extras.
 * Returns `undefined` when the map would be empty, so `patchMeta` can clear
 * the field outright. The Call Times add menu and its row menu are the only
 * writers — the key space matches `elementCalls` (cast ids, other names).
 */
export function setDayExtraElement(
  extras: DayMeta['extraElements'],
  category: string,
  key: string,
  present: boolean,
): DayMeta['extraElements'] {
  const next: Record<string, string[]> = { ...(extras || {}) };
  const list = [...(next[category] || [])];
  const idx = list.findIndex(k => k === key || k.toLowerCase() === key.toLowerCase());
  if (present) {
    if (idx < 0) list.push(key);
  } else if (idx >= 0) {
    list.splice(idx, 1);
  }
  if (list.length) next[category] = list;
  else delete next[category];
  return Object.keys(next).length ? next : undefined;
}

export interface DayMetaRefSets {
  crewIds?: Set<string>;
  locationIds?: Set<string>;
}

/**
 * Drops day-meta references to deleted crew people / locations. Returns the
 * same object when nothing dangles so callers can cheaply skip a dispatch.
 */
export function pruneDayMetaRefs(meta: DayMeta, valid: DayMetaRefSets): DayMeta {
  let next = meta;
  if (meta.crewIds && valid.crewIds) {
    const kept = meta.crewIds.filter(id => valid.crewIds!.has(id));
    if (kept.length !== meta.crewIds.length) next = { ...next, crewIds: kept };
  }
  if (meta.crewSlots && valid.crewIds) {
    let changed = false;
    const slots = meta.crewSlots.map(slot => {
      if (slot.personId && !valid.crewIds!.has(slot.personId)) {
        changed = true;
        const { personId: _dropped, ...rest } = slot;
        return rest;
      }
      return slot;
    });
    if (changed) next = { ...next, crewSlots: slots };
  }
  if (meta.locationId && valid.locationIds && !valid.locationIds.has(meta.locationId)) {
    const { locationId: _dropped, ...rest } = next;
    next = rest;
  }
  if (meta.locationIds && valid.locationIds) {
    const kept = meta.locationIds.filter(id => valid.locationIds!.has(id));
    if (kept.length !== meta.locationIds.length) next = { ...next, locationIds: kept };
  }
  // Item 156: "Report to" references the same Locations DB — drop dangling ids.
  if (valid.locationIds) {
    if (meta.reportToId && !valid.locationIds.has(meta.reportToId)) {
      const { reportToId: _dropped, ...rest } = next;
      next = rest;
    }
    if (meta.departmentReportTo) {
      const kept: Record<string, string> = {};
      let changed = false;
      for (const [dept, id] of Object.entries(meta.departmentReportTo)) {
        if (valid.locationIds.has(id)) kept[dept] = id;
        else changed = true;
      }
      if (changed) next = { ...next, departmentReportTo: Object.keys(kept).length ? kept : undefined };
    }
  }
  return next;
}
