import { Project, ReportBlock, ScheduleVersion, ScheduleRow } from '../types';
import { generateUUID } from './utils';
import { crewPeopleById } from './dayCrew';
import { nextBoardId } from './boardIds';

export interface LegacyMigrationResult {
  project: Project;
  migrated: boolean;
  dayCount: number;
  versionCount: number;
}

export function isLegacyVersion(v: ScheduleVersion): boolean {
  if ((v as any).dayMeta) return true;
  for (const r of v.rows || []) {
    if ('shootDay' in r && !('containerId' in r)) return true;
  }
  return false;
}

/**
 * Legacy-project conversion for cast: pre-refactor saves kept a mirror of the
 * cast roster in `breakdownElements.cast` alongside `castMembers`. If the
 * mirror holds members that `castMembers` lacks (or castMembers is missing
 * entirely), those names would be lost when the mirror is stripped. Merge the
 * mirror into castMembers by id (castMembers wins on conflict), then drop the
 * mirror so the file is normalized to the single-source shape.
 */
export function migrateLegacyCastMirror(project: Project): void {
  const breakdown = (project as any).breakdownElements as Record<string, unknown> | undefined;
  const mirror = breakdown?.cast;
  if (!Array.isArray(mirror) || mirror.length === 0) return;
  const members = project.castMembers || [];
  const byId = new Map(members.map(m => [m.id, m]));
  for (const e of mirror) {
    const el = e as { id?: unknown; name?: unknown } | null;
    if (!el || el.id == null) continue;
    const id = String(el.id);
    if (!byId.has(id)) {
      byId.set(id, { id, name: typeof el.name === 'string' ? el.name : '' });
    }
  }
  project.castMembers = [...byId.values()];
  if (breakdown) delete breakdown.cast;
}

function migrateLegacyVersion(v: ScheduleVersion): ScheduleVersion {
  if (!isLegacyVersion(v)) return v;

  const dayMeta = (v as any).dayMeta || {};

  const unscheduledRows: ScheduleRow[] = [];
  const dayGroups = new Map<number, ScheduleRow[]>();

  for (const r of v.rows || []) {
    const sd = (r as any).shootDay;
    if (sd == null) {
      unscheduledRows.push(r);
    } else {
      const group = dayGroups.get(sd) || [];
      group.push(r);
      dayGroups.set(sd, group);
    }
  }

  const sortedShootDays = Array.from(dayGroups.keys()).sort((a, b) => a - b);

  // Build new rows array: unscheduled (containerId null), then container 1 with daybreaks
  const newRows: ScheduleRow[] = [];

  // 1. Unscheduled rows: remove shootDay, set containerId null, renumber order
  unscheduledRows
    .sort((a, b) => a.order - b.order)
    .forEach((r, i) => {
      const cleaned = { ...r };
      delete (cleaned as any).shootDay;
      cleaned.containerId = null;
      cleaned.order = i;
      newRows.push(cleaned);
    });

  if (sortedShootDays.length === 0) {
    delete (v as any).dayMeta;
    delete (v as any).legacy;
    return { ...v, rows: newRows };
  }

  // 2. Container 1: start with pinned DAYBREAK using first shootDay's metadata
  const firstDay = sortedShootDays[0];
  const firstMeta = dayMeta[String(firstDay)] || {};
  const firstCallTime = firstMeta.unitCall || '08:00';
  const firstDate = firstMeta.date || '';

  const pinnedDaybreak: ScheduleRow = {
    id: generateUUID(),
    type: 'DAYBREAK',
    containerId: 1,
    order: 0,
    daybreakLabel: 'DAYBREAK',
    daybreakCallTime: firstCallTime,
    daybreakDate: firstDate,
    pinned: true,
  };
  newRows.push(pinnedDaybreak);

  // 3. First shootDay's rows at order 1, 2, 3, ...
  let order = 1;
  const firstGroup = dayGroups.get(firstDay) || [];
  firstGroup.sort((a, b) => a.order - b.order).forEach(r => {
    const cleaned = { ...r };
    delete (cleaned as any).shootDay;
    cleaned.containerId = 1;
    cleaned.order = order++;
    newRows.push(cleaned);
  });

  // 4. For each subsequent shootDay: non-pinned DAYBREAK then that day's rows
  for (let i = 1; i < sortedShootDays.length; i++) {
    const day = sortedShootDays[i];
    const meta = dayMeta[String(day)] || {};
    const callTime = meta.unitCall || '08:00';
    const date = meta.date || '';

    const daybreak: ScheduleRow = {
      id: generateUUID(),
      type: 'DAYBREAK',
      containerId: 1,
      order: order++,
      daybreakLabel: 'DAYBREAK',
      daybreakCallTime: callTime,
      daybreakDate: date,
      pinned: false,
    };
    newRows.push(daybreak);

    const group = dayGroups.get(day) || [];
    group.sort((a, b) => a.order - b.order).forEach(r => {
      const cleaned = { ...r };
      delete (cleaned as any).shootDay;
      cleaned.containerId = 1;
      cleaned.order = order++;
      newRows.push(cleaned);
    });
  }

  // 5. Trailing DAYBREAK to close the last section
  newRows.push({
    id: generateUUID(),
    type: 'DAYBREAK',
    containerId: 1,
    order: order++,
    daybreakLabel: 'DAYBREAK',
    daybreakCallTime: '',
    daybreakDate: '',
    pinned: false,
  });

  delete (v as any).dayMeta;
  delete (v as any).legacy;

  return { ...v, rows: newRows };
}

/**
 * Crew person names are stored UPPERCASE (the cast convention). Older projects
 * carry mixed-case names — normalize them so every surface (Call Times crew
 * tables, roster dropdowns, reports, CSVs) reads consistently. Idempotent;
 * runs on local load AND cloud reads.
 */
export function migrateCrewNamesToUpper(project: Project): void {
  if (!project.crew) return;
  for (const role of Object.keys(project.crew)) {
    const list = project.crew[role];
    if (!Array.isArray(list)) continue;
    for (const person of list) {
      const name = person?.name;
      if (typeof name === 'string' && name !== name.toUpperCase()) person.name = name.toUpperCase();
    }
  }
}

/**
 * Item 146: convert legacy person-keyed day crew (`crewIds`/`crewCalls`) and the
 * usual-crew template (`crewTemplate.crewIds`) into slot lists
 * (`crewSlots` / `crewTemplate.slots`). Idempotent; returns true when anything
 * changed. Runs on local load AND cloud reads — the notice-free companion to
 * `migrateLegacyProject` (crew migration is not a "legacy project" event).
 */
export function migrateCrewSlots(project: Project): boolean {
  let changed = false;
  const byId = crewPeopleById(project);

  for (const v of project.versions || []) {
    for (const row of v.rows || []) {
      const meta = row.daybreakMeta;
      if (!meta) continue;
      const hasLegacy = !!(meta.crewIds?.length || meta.crewCalls?.length);
      if (meta.crewSlots) {
        // Already materialized — just drop any legacy leftovers.
        if (hasLegacy) {
          delete meta.crewIds;
          delete meta.crewCalls;
          changed = true;
        }
        continue;
      }
      if (!hasLegacy) continue;
      const ids = meta.crewIds && meta.crewIds.length > 0 ? meta.crewIds : [...byId.keys()];
      const callById = new Map((meta.crewCalls || []).map(c => [c.personId, c.callTime]));
      const slots = ids.flatMap(pid => {
        const entry = byId.get(pid);
        if (!entry) return [];
        const call = callById.get(pid);
        return [{ id: generateUUID(), role: entry.roleKey, personId: pid, ...(call ? { callTime: call } : {}) }];
      });
      if (slots.length > 0) meta.crewSlots = slots;
      delete meta.crewIds;
      delete meta.crewCalls;
      changed = true;
    }
  }

  const template = project.crewTemplate;
  if (template?.crewIds) {
    if (!template.slots) {
      const slots = template.crewIds.flatMap(pid => {
        const entry = byId.get(pid);
        return entry ? [{ id: generateUUID(), role: entry.roleKey, personId: pid }] : [];
      });
      if (slots.length > 0) template.slots = slots;
    }
    delete template.crewIds;
    changed = true;
  }

  return changed;
}

/**
 * Roadmap 257: backfill per-category Board IDs on projects saved before the
 * field existed. Blanks get the next number continuing after the highest
 * (stored order); existing numbers are never changed, so this is idempotent.
 * Cast needs nothing — `CastMember.id` is its Board ID.
 *
 * Runs on every read path (local load, `.lemon` import, Drive, online) — the
 * notice-free companion to `migrateLegacyProject`.
 */
export function migrateElementBoardIds(project: Project): boolean {
  let changed = false;
  const categories = project.breakdownElements || {};
  for (const [category, list] of Object.entries(categories)) {
    if (category === 'cast' || !Array.isArray(list)) continue;
    const used = list.map(e => e.boardId || '');
    for (const el of list) {
      if (String(el.boardId || '').trim()) continue;
      el.boardId = nextBoardId(used);
      used.push(el.boardId);
      changed = true;
    }
  }
  return changed;
}

export function migrateLegacyProject(project: Project): LegacyMigrationResult {
  let migrated = false;
  let versionCount = 0;
  let dayCount = 0;

  if (!project.versions) return { project, migrated: false, dayCount: 0, versionCount: 0 };

  for (let i = 0; i < project.versions.length; i++) {
    if (isLegacyVersion(project.versions[i])) {
      migrated = true;
      versionCount++;
      const dayMeta = (project.versions[i] as any).dayMeta || {};
      dayCount = Math.max(dayCount, Object.keys(dayMeta).length);
      project.versions[i] = migrateLegacyVersion(project.versions[i]);
    }
  }

  if (project.versionTrash) {
    for (let i = 0; i < project.versionTrash.length; i++) {
      if (isLegacyVersion(project.versionTrash[i].version)) {
        migrated = true;
        versionCount++;
        project.versionTrash[i].version = migrateLegacyVersion(project.versionTrash[i].version);
      }
    }
  }

  return { project, migrated, dayCount, versionCount };
}

/**
 * Item 160 follow-on: the old Call Sheet template carried a `<link>` block
 * under the weather line (`{{locationName}}` → `{{locationMapLink}}`). Link
 * blocks are no longer offered; the weather line already names the location.
 * Remove that legacy location-link block on every read path so existing
 * projects stop printing the raw token. Other link blocks (imports/custom)
 * are preserved.
 */
export function migrateLegacyLocationLinks(project: Project): boolean {
  const isLegacyLocationLink = (block: ReportBlock) =>
    block.type === 'link'
    && (block.text === '{{locationName}}' || block.url === '{{locationMapLink}}');

  let changed = false;
  const clean = (blocks: ReportBlock[] | undefined): ReportBlock[] | undefined => {
    if (!blocks) return blocks;
    const out: ReportBlock[] = [];
    for (const block of blocks) {
      if (isLegacyLocationLink(block)) { changed = true; continue; }
      let next = block;
      if (block.children) {
        const children = clean(block.children);
        if (children !== block.children) next = { ...next, children };
      }
      if (block.titleBlock) {
        const title = clean([block.titleBlock]);
        if (title?.[0] !== block.titleBlock) next = { ...next, titleBlock: title?.[0] };
      }
      out.push(next);
    }
    return out;
  };

  for (const design of project.reportDesigns || []) {
    design.blocks = clean(design.blocks) || [];
    design.header = clean(design.header);
    design.footer = clean(design.footer);
  }
  return changed;
}
