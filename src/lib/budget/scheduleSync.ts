import type { BudgetLine, BudgetLineSource, BudgetUnit, Project } from '../../types';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import { getLabel } from '../categories';
import { buildDayViews } from '../dayViewModel';
import { activeBudgetVersion } from './model';
import { activeLineConversion, convertScheduleQuantity, isFixedFeeLine } from './units';
import {
  ADVERTISED_SYSTEM_GLOBAL_KEYS, PLACEHOLDER_SYSTEM_GLOBAL_KEYS,
  SYSTEM_GLOBAL_DEFS, SYSTEM_GLOBAL_KEYS, systemGlobalDefinition,
  type FormulaLinkQtyState, type SystemGlobalDef,
} from './formula';
export {
  ADVERTISED_SYSTEM_GLOBAL_KEYS, PLACEHOLDER_SYSTEM_GLOBAL_KEYS,
  SYSTEM_GLOBAL_DEFS, SYSTEM_GLOBAL_KEYS, systemGlobalDefinition,
  type SystemGlobalDef,
};

/**
 * Schedule → budget quantities (`docs/BUDGETING.md` §4, `BUDGETING-SURFACES.md`
 * §9). Built from the SAME canonical day views the Day Manager/DOOD read, so a
 * budget can never disagree with the stripboard. Live links have no sync step:
 * `computeBudget` asks this module for the quantity at read time.
 */

export interface ScheduleQuantities {
  shootDays: number;
  prepDays: number;
  postDays: number;
  /** Dates of the first/last production day from the canonical day view
   *  (undefined when no production days exist). */
  firstShootDate?: string;
  lastShootDate?: string;
  /** `${roleKey}\u0000${personId}` → production days that person works. */
  crewPersonDays: Record<string, number>;
  /** roleKey → production days the role is filled (by anyone). */
  crewRoleDays: Record<string, number>;
  /** cast Board ID → production days the member works. */
  castDays: Record<string, number>;
  /** location DB id → production days it is the master or a key location. */
  locationDays: Record<string, number>;
  /** `${category}\u0000${elementKey}` → production days it appears. */
  elementDays: Record<string, number>;
}

const EMPTY: ScheduleQuantities = {
  shootDays: 0, prepDays: 0, postDays: 0,
  crewPersonDays: {}, crewRoleDays: {}, castDays: {}, locationDays: {}, elementDays: {},
};

function parseIso(date: string | undefined): Date | null {
  if (!date) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(d.getTime()) ? d : null;
}

function daysBetween(from: string | undefined, to: string | undefined): number {
  const a = parseIso(from);
  const b = parseIso(to);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000));
}

/** Pure schedule read: the active version's production days and what each
 *  carries. Returns zeros (never throws) for an empty project. */
export function computeScheduleQuantities(project: Project): ScheduleQuantities {
  const version = project.versions.find(v => v.id === project.activeVersionId);
  if (!version) return EMPTY;
  const calendar = project.calendarVersions.find(c => c.id === project.activeCalendarVersionId)
    || project.calendarVersions[0];
  const rows = version.rows
    .filter(r => r.containerId != null && r.containerId !== -1)
    .sort((a, b) => {
      if ((a.containerId || 0) !== (b.containerId || 0)) return (a.containerId || 0) - (b.containerId || 0);
      return a.order - b.order;
    });
  const nonShootSet = buildNonShootSet(calendar?.nonShootDates);
  const startDate = calendar?.productionStart || new Date().toISOString().slice(0, 10);
  const callTimeBase = rows.find(r => r.type === 'DAYBREAK')?.daybreakCallTime || '08:00';
  const { sections, sectionDateMap, computedRows, sectionSums } = computeRowData(
    rows, project.scenes, startDate, nonShootSet, callTimeBase,
  );
  const productionSections = sections.filter(s => !s.isPinned);
  const days = buildDayViews({
    project, sections, productionSections, sectionDateMap, computedRows, sectionSums,
    calendarVersion: calendar,
  });

  const q: ScheduleQuantities = {
    ...EMPTY,
    crewPersonDays: {}, crewRoleDays: {}, castDays: {}, locationDays: {}, elementDays: {},
    shootDays: days.length,
    prepDays: daysBetween(calendar?.prepStart, calendar?.productionStart),
    postDays: daysBetween(days[days.length - 1]?.date || calendar?.productionStart, calendar?.postEnd),
    ...(days.length > 0 ? { firstShootDate: days[0].date, lastShootDate: days[days.length - 1].date } : {}),
  };
  for (const day of days) {
    for (const entry of day.crew) {
      const role = entry.role;
      q.crewRoleDays[role] = (q.crewRoleDays[role] || 0) + 1;
      const key = `${role}\u0000${entry.person.id}`;
      q.crewPersonDays[key] = (q.crewPersonDays[key] || 0) + 1;
    }
    for (const entry of day.cast) q.castDays[entry.key] = (q.castDays[entry.key] || 0) + 1;
    for (const loc of [day.masterLocation, ...day.keyLocations]) {
      if (loc) q.locationDays[loc.id] = (q.locationDays[loc.id] || 0) + 1;
    }
    for (const [category, entries] of Object.entries(day.elements)) {
      for (const entry of entries) {
        const key = `${category}\u0000${entry.key}`;
        q.elementDays[key] = (q.elementDays[key] || 0) + 1;
      }
    }
  }
  return q;
}

/** The quantity a source resolves to today (0 + no crash when the target is
 *  gone — the caller surfaces the warning). */
export function scheduleQtyFor(source: BudgetLineSource | undefined, q: ScheduleQuantities): number {
  if (!source) return 0;
  switch (source.kind) {
    case 'shootDays': return q.shootDays;
    case 'perDay': return q.shootDays;
    case 'crewRole': return source.personId
      ? q.crewPersonDays[`${source.roleKey}\u0000${source.personId}`] || 0
      : q.crewRoleDays[source.roleKey] || 0;
    case 'cast': return q.castDays[source.castId] || 0;
    case 'location': return q.locationDays[source.locationId] || 0;
    case 'element': return q.elementDays[`${source.category}\u0000${source.key}`] || 0;
    default: return 0;
  }
}

/**
 * Identity of a schedule source inside one budget version. Two lines with the
 * same key point at the same schedule fact, so a version holds at most one
 * (the review diff in `diff.ts` uses this to find missing/fresh sources).
 */
export function scheduleSourceKey(source: BudgetLineSource | undefined): string {
  if (!source) return '';
  switch (source.kind) {
    case 'shootDays': return 'shootDays';
    case 'perDay': return 'perDay';
    case 'cast': return `cast:${source.castId}`;
    case 'crewRole': return source.personId ? `crew:${source.roleKey}:${source.personId}` : `role:${source.roleKey}`;
    case 'location': return `loc:${source.locationId}`;
    case 'element': return `el:${source.category}:${source.key}`;
    default: return '';
  }
}

/** Why a linked line no longer resolves — `null` when the target is healthy.
 *  Shared by `calc.ts` (line warning) and the review diff (check state). */
export function scheduleSourceIssue(project: Project, source: BudgetLineSource | undefined): string | null {
  if (!source) return null;
  switch (source.kind) {
    case 'shootDays':
    case 'perDay':
      return null;
    case 'crewRole': {
      const role = project.crewRoles?.find(r => r.key === source.roleKey);
      if (!role) return 'Linked crew role no longer exists';
      if (source.personId) {
        const people = project.crew?.[source.roleKey] || [];
        if (!people.some(p => p.id === source.personId)) return 'Linked crew member no longer exists';
      }
      return null;
    }
    case 'cast':
      return (project.castMembers || []).some(c => c.id === source.castId) ? null : 'Linked cast member no longer exists';
    case 'location':
      return (project.locations || []).some(l => l.id === source.locationId) ? null : 'Linked location no longer exists';
    case 'element': {
      const list = source.category === 'cast'
        ? (project.castMembers || []).map(c => ({ id: c.id, name: c.name }))
        : project.breakdownElements?.[source.category] || [];
      return list.some(e => (e.id === source.key) || (e.name === source.key)) ? null : 'Linked element no longer exists';
    }
    default:
      return null;
  }
}

/** The chart account a generated schedule line belongs in (never creates one —
 *  a missing number is a `check` row in the review diff). Shared with
 *  `templates/fromSchedule.ts` so both paths map sources identically. */
export const SCHEDULE_SOURCE_ACCOUNT: Record<BudgetLineSource['kind'], string> = {
  shootDays: '2400',
  perDay: '2400',
  crewRole: '2100',
  cast: '1400',
  location: '3200',
  element: '2400',
};

/** Generated schedule lines are day quantities. */
export const SCHEDULE_SOURCE_UNIT = 'unit-day';

function sourceElementName(project: Project, category: string, key: string): string | null {
  if (category === 'cast') {
    return (project.castMembers || []).find(member => member.id === key || member.name === key)?.name || null;
  }
  return (project.breakdownElements?.[category] || [])
    .find(element => element.id === key || element.name === key)?.name || null;
}

/** Human description for a generated line — one implementation for the
 *  From-schedule template, the review diff's `add` rows and the line modal.
 *  Missing targets keep a plain label (no raw ids/keys) and element sources
 *  resolve their category + element names. */
export function scheduleSourceDescription(project: Project, source: BudgetLineSource): string {
  switch (source.kind) {
    case 'shootDays': return 'Production days — set operations';
    case 'perDay': return 'Production days';
    case 'crewRole': {
      const role = project.crewRoles?.find(r => r.key === source.roleKey);
      if (!role) return 'Missing crew role';
      if (!source.personId) return `${role.label} — any person`;
      const person = (project.crew?.[source.roleKey] || []).find(p => p.id === source.personId);
      return person ? `${role.label} — ${person.name}` : `${role.label} — missing crew member`;
    }
    case 'cast': {
      const member = (project.castMembers || []).find(c => c.id === source.castId);
      return member ? `${member.id}. ${member.name}` : 'Missing cast member';
    }
    case 'location': {
      const location = (project.locations || []).find(l => l.id === source.locationId);
      return location?.name || 'Missing location';
    }
    case 'element': {
      const label = getLabel(source.category, source.category, project.categoryLabels);
      const name = sourceElementName(project, source.category, source.key);
      return name ? `${label} — ${name}` : `${label} — missing element`;
    }
    default: return 'Schedule line';
  }
}

export interface SystemGlobalsResult {
  /** Every advertised system global as a finite number; missing calendar dates
   *  default to 0 (WRAP placeholders remain absent). */
  values: Record<string, number>;
  /** Informational UI hints: true when a required calendar date/boundary is
   *  not set (the formula value is still 0, never #REF!). */
  missingDates: Record<string, boolean>;
  /** Hidden placeholder keys (never measured). */
  unavailable: string[];
}

function validIsoDate(date: string | undefined): string | undefined {
  return parseIso(date) ? date : undefined;
}

/**
 * Detailed schedule-global read (owner definitions):
 *  - SHOOT_DAYS  production-day count in the active schedule.
 *  - PREP_DAYS   days between prepStart and productionStart when both are set, else 0.
 *  - PREP_WEEKS  round(prepDays / 5, 1).
 *  - POST_WEEKS  days between (last production day, else productionStart) and
 *                postEnd when set, divided by 5 rounded to 1 decimal, else 0.
 *  - TOTAL_WEEKS full active-calendar span from the earliest set boundary
 *                (prepStart, else productionStart, else first scheduled day) to
 *                the latest set boundary (postEnd, else last production day,
 *                else productionStart), divided by 7 rounded to 1 decimal —
 *                prep + production + post; 0 when no span is set.
 *  Advertised globals are always finite numbers; missingDates is hint metadata
 *  only. WRAP_DAYS/WRAP_WEEKS stay hidden/unavailable.
 */
export function computeSystemGlobalsDetailed(project: Project, q: ScheduleQuantities): SystemGlobalsResult {
  const calendar = project.calendarVersions.find(c => c.id === project.activeCalendarVersionId)
    || project.calendarVersions[0];
  const productionStart = validIsoDate(calendar?.productionStart);
  const prepStart = validIsoDate(calendar?.prepStart);
  const postEnd = validIsoDate(calendar?.postEnd);
  const firstShootDate = validIsoDate(q.firstShootDate);
  const lastShootDate = validIsoDate(q.lastShootDate);

  const prepDays = prepStart && productionStart ? daysBetween(prepStart, productionStart) : 0;
  const prepWeeks = Math.round((prepDays / 5) * 10) / 10;

  const postAnchor = lastShootDate || productionStart;
  const postDays = postEnd && postAnchor ? daysBetween(postAnchor, postEnd) : 0;
  const postWeeks = Math.round((postDays / 5) * 10) / 10;

  const spanStart = prepStart || productionStart || firstShootDate;
  const spanEnd = postEnd || lastShootDate || productionStart;
  const totalDays = spanStart && spanEnd ? daysBetween(spanStart, spanEnd) : 0;
  const totalWeeks = Math.round((totalDays / 7) * 10) / 10;

  const values: Record<string, number> = {
    SHOOT_DAYS: q.shootDays,
    PREP_DAYS: prepDays,
    PREP_WEEKS: prepWeeks,
    POST_WEEKS: postWeeks,
    TOTAL_WEEKS: totalWeeks,
  };
  const missingDates: Record<string, boolean> = {};
  if (!(prepStart && productionStart)) {
    missingDates.PREP_DAYS = true;
    missingDates.PREP_WEEKS = true;
  }
  if (!(postEnd && postAnchor)) missingDates.POST_WEEKS = true;
  if (!(spanStart && spanEnd)) missingDates.TOTAL_WEEKS = true;
  return {
    values,
    missingDates,
    unavailable: [...PLACEHOLDER_SYSTEM_GLOBAL_KEYS],
  };
}

/** Read-only system globals (recomputed at read time, never stored stale).
 *  Every advertised global is always a finite number (0 when its calendar
 *  dates are not set); WRAP placeholders remain hidden/absent. */
export function computeSystemGlobals(project: Project, q: ScheduleQuantities): Record<string, number> {
  return computeSystemGlobalsDetailed(project, q).values;
}

/**
 * The ONE line-context helper for LINK_QTY (calc, preview, formula book):
 * the current line's live schedule source quantity before pin or formula.
 * Absent or broken source → `#REF!`; a healthy source's valid zero stays 0.
 */
export function lineLinkQtyContext(
  project: Project,
  line: Pick<BudgetLine, 'source'>,
  quantities: ScheduleQuantities,
): FormulaLinkQtyState {
  if (!line.source) return { offer: false, error: '#REF!' };
  const issue = scheduleSourceIssue(project, line.source);
  if (issue) return { offer: false, error: '#REF!' };
  return {
    offer: true,
    qty: scheduleQtyFor(line.source, quantities),
    sourceDescription: scheduleSourceDescription(project, line.source),
  };
}

/** Whether LINK_QTY is offerable for this line (valid schedule source only). */
export function canOfferLinkQty(
  project: Project,
  line: Pick<BudgetLine, 'source'>,
  quantities: ScheduleQuantities,
): boolean {
  return lineLinkQtyContext(project, line, quantities).offer;
}

export interface LineBaseQtyState {
  qty: number;
  /** `#REF!` when a linked line has no pin and its schedule source is broken. */
  error?: string;
  /** Explanatory detail (e.g. an explicit unit conversion that cannot run). */
  message?: string;
}

/**
 * Base charged quantity/error for a line without a qty formula: a pin always
 * wins (including a pinned line whose source later broke); an unpinned linked
 * line reads the live schedule only when its source target still exists —
 * broken/missing sources are `#REF!`, never a plausible zero. Manual lines
 * use override/stored qty. An explicit, unit-matching conversion converts
 * the live schedule quantity once (package A); pins store charged quantities.
 * Shared by calc, preview and validation.
 */
export function lineBaseQtyState(
  project: Project | undefined,
  line: Pick<BudgetLine, 'source' | 'qtyOverride' | 'qty'> & Partial<Pick<BudgetLine, 'unit' | 'conversion'>>,
  quantities?: ScheduleQuantities,
  units?: readonly BudgetUnit[],
): LineBaseQtyState {
  if (line.source) {
    if (line.qtyOverride != null) return { qty: line.qtyOverride };
    if (!quantities) return { qty: 0 };
    if (project && scheduleSourceIssue(project, line.source)) {
      return { qty: 0, error: '#REF!' };
    }
    const raw = scheduleQtyFor(line.source, quantities);
    const conversion = activeLineConversion(line as BudgetLine);
    if (!conversion || !line.unit) return { qty: raw };
    const converted = convertScheduleQuantity(raw, line as BudgetLine, units ?? project?.budget?.units);
    if (!converted.ok || converted.value == null) {
      return {
        qty: 0,
        error: '#VALUE!',
        message: `Cannot convert the linked quantity: ${converted.error || 'the conversion is unavailable.'}`,
      };
    }
    return { qty: converted.value };
  }
  return { qty: line.qtyOverride ?? line.qty };
}

/** Base charged quantity number (kept for existing callers). */
export function lineBaseQty(
  line: Pick<BudgetLine, 'source' | 'qtyOverride' | 'qty'> & Partial<Pick<BudgetLine, 'unit' | 'conversion'>>,
  quantities?: ScheduleQuantities,
  project?: Project,
): number {
  return lineBaseQtyState(project, line, quantities).qty;
}

/**
 * Approved scenario: compute the pinned quantity for every live-linked line so
 * the version cannot drift after locking. Pure — the reducer receives the map
 * and never computes schedule quantities itself.
 */
export interface LockUnresolvedLine {
  lineId: string;
  description: string;
  message: string;
}

export interface BudgetLockPlan {
  id: string;
  pinned: Record<string, number>;
  /** Live-linked lines whose conversion/source cannot resolve yet. Locking is
   *  refused rather than freezing a fabricated 0 into a permanent pin. */
  unresolved: LockUnresolvedLine[];
}

export function lockBudgetVersion(project: Project, versionId: string): BudgetLockPlan {
  const version = project.budget?.versions.find(v => v.id === versionId);
  const pinned: Record<string, number> = {};
  const unresolved: LockUnresolvedLine[] = [];
  if (version) {
    const quantities = computeScheduleQuantities(project);
    const units = project.budget?.units;
    for (const line of version.lines) {
      if (!line.source || line.qtyOverride != null) continue;
      // Fixed deals and qty-formula lines charge a formula/1, not the base
      // schedule quantity: their dormant base conversion never blocks a lock.
      const dormantBase = isFixedFeeLine(line, units) || !!line.qtyFormula?.trim();
      if (dormantBase) {
        const raw = scheduleQtyFor(line.source, quantities);
        if (activeLineConversion(line)) {
          const converted = convertScheduleQuantity(raw, line, units);
          pinned[line.id] = converted.ok && converted.value != null ? converted.value : raw;
        } else {
          pinned[line.id] = raw;
        }
        continue;
      }
      const base = lineBaseQtyState(project, line, quantities, units);
      if (base.error) {
        unresolved.push({
          lineId: line.id,
          description: line.description || 'Untitled line',
          message: base.message
            || (base.error === '#REF!' ? 'The linked schedule source is missing.' : 'The linked unit conversion is unavailable.'),
        });
        continue;
      }
      pinned[line.id] = base.qty;
    }
  }
  return { id: versionId, pinned, unresolved };
}

export function budgetLineCount(project: Project): number {
  const version = activeBudgetVersion(project.budget);
  return version?.lines.length || 0;
}
