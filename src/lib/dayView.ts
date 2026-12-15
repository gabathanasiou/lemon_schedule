import { useMemo } from 'react';
import { useProject } from '../store';
import { CalendarVersion, CrewPerson, CustomCategoryDef, DayMeta, NonShootDate, Project, ProjectLocation, RuleViolation, ScheduleRow, Scene } from '../types';
import { useDaybreakSections, ComputedRow, SectionInfo, SectionSums } from './useDaybreakSections';
import { daybreakAbove, getDayMeta, sectionCallTime } from './dayMeta';
import { ELEMENT_CATEGORIES, getFieldItems } from './categories';
import { boardIdOf, getCategoryElements, elementMatchId } from './elements';
import { getNonShootEntryMap, isElementMarked } from './nonShootHelpers';
import { computeSectionViolationMap } from './rulesEngine';
import { codeForType } from './dayTypes';
import { groupSlotsByDept, resolveSlotCall, slotsForDay, type DayCrewGroup } from './dayCrew';
import { dayLocationRefs } from './dayLocations';
import { getElementOutgoingLinks } from './links';

/**
 * Canonical read model for ONE production day (D7). The page, the pop-out, the
 * copy modal and future quick-edit surfaces all consume the same `DayView`
 * assembled here — sections never re-derive from the store.
 */

export interface DaySceneEntry {
  row: ComputedRow;
  scene?: Scene;
  callTime: string;
}

export interface DayElementEntry {
  category: string;
  /** Element key: cast = Board ID, others = name (`elementMatchId`). */
  key: string;
  name: string;
  /** The category's Board ID (roadmap 305) — the Day Manager / call-sheet ID
   *  column for every category, not just cast. */
  boardId?: string;
  /** The performer's name (cast only, roadmap 157) — the call sheet's
   *  "Artiste" column; the character stays in `name`. */
  performer?: string;
  /** 1-based position of the first scene the element appears in. */
  firstScene: number;
  firstCallTime: string;
  /** The element's day-state code (SWF column): status/card code, else `W`. */
  code: string;
  /** DOOD-style letter for THIS day relative to the schedule: S (first work
   *  day), W (in the middle), F (last), or combos (SW / WF / SWF) — derived
   *  from the element's scene-work span across the active stripboard. Empty
   *  when the element doesn't work this day. */
  dood: string;
  /** Item 164: the element was ADDED to this day by hand (a fitting) and has
   *  no scheduled scene — `firstScene` is 0, `dood` is blank, and its call
   *  chain anchors on the day's base call. */
  added?: boolean;
}

export interface DayBreakEntry {
  row: ComputedRow;
  label: string;
  duration: number;
  time: string;
}

export interface DayNoteEntry {
  row: ComputedRow;
  text: string;
  time: string;
  color?: string;
}

export interface DayCrewEntry {
  person: CrewPerson;
  /** Crew role key. */
  role: string;
  /** Stable slot id (item 146) — the call lives on the SLOT, not the person. */
  slotId: string;
  dept: string;
  /** Stored call override expression, if any. */
  callTime?: string;
  /** Explicitly no call (blank on the call sheet). */
  noCall?: boolean;
  note?: string;
  /** The resolved call (override anchored on the dept call, else the dept call). */
  resolvedCall: string;
}

export interface DayLocationRef {
  id: string;
  name: string;
  type: string;
  location: ProjectLocation;
}

export interface DayView {
  sectionIndex: number;
  /** 1-based production day number (pinned section = 0). */
  chronoDay: number;
  date: string;
  label: string;
  daybreakRow?: ScheduleRow;
  meta: DayMeta;
  callTime: string;
  /** Earliest computed call time on the day (first call). */
  firstCall: string;
  wrap: string;
  status?: string;
  event?: NonShootDate;
  scenes: DaySceneEntry[];
  breaks: DayBreakEntry[];
  notes: DayNoteEntry[];
  cast: DayElementEntry[];
  /** category key → elements appearing that day (cast excluded). */
  elements: Record<string, DayElementEntry[]>;
  sceneLocations: string[];
  masterLocation?: ProjectLocation;
  keyLocations: ProjectLocation[];
  /** Item 146 — assigned, non-excluded slots (flat). */
  crew: DayCrewEntry[];
  /** Item 146 — every slot grouped by department (editor + call sheet). */
  crewGroups: DayCrewGroup[];
  violations: RuleViolation[];
  sums: SectionSums;
}

function resolveName(key: string, category: string, project: any): string {
  if (category === 'cast') {
    // Plain name — callers format the Board ID prefix themselves (it must not
    // be duplicated next to the ID column).
    const el = (project.castMembers || []).find((m: any) => m.id === key);
    return el ? el.name : key;
  }
  const el = getCategoryElements(project, category).find((e: any) => elementMatchId(e, category) === key);
  return el?.name || key;
}

/** The element's Board ID for a scene-referenced key (roadmap 305) — cast's id,
 *  every other category's stored number; cast keeps the key so an unstored
 *  member still shows its number (mirrors the old cast-only behavior). */
function resolveBoardId(key: string, category: string, project: any): string {
  if (category === 'cast') return key;
  const el = getCategoryElements(project, category).find((e: any) => elementMatchId(e, category).toLowerCase() === key.toLowerCase());
  return el ? boardIdOf(el, category) : '';
}

function categoryKeysOf(scene: Scene, category: string, customCategories?: CustomCategoryDef[]): string[] {
  const raw = (scene as any)[category];
  if (typeof raw !== 'string') return [];
  return getFieldItems(category, raw, customCategories);
}

/** Dedupe key for a day's element set — cast ids are exact, names are
 *  case-insensitive (item 164's added elements share the same set). */
function dayElementKey(category: string, key: string): string {
  return `${category}\u0000${category === 'cast' ? key : key.toLowerCase()}`;
}

/** The element's day-state code for the SWF column: a status/card code when
 *  marked (manager order), else `W` (it appears in a scene that day). */
function elementDayCode(project: any, event: NonShootDate | undefined, category: string, key: string): string {
  const defs = project.dayTypes || [];
  if (event?.status) return codeForType(defs, event.status);
  for (const t of defs) {
    if (isElementMarked(event, t.key, category, key)) return codeForType(defs, t.key);
  }
  return 'W';
}

/** The already-computed stripboard inputs {@link buildDayViews} needs. */
export interface DayViewInputs {
  project: Project;
  sections: SectionInfo[];
  productionSections: SectionInfo[];
  sectionDateMap: Map<number, string>;
  computedRows: ComputedRow[];
  sectionSums: Map<number, SectionSums>;
  calendarVersion?: CalendarVersion;
}

/**
 * Pure assembly of every production day once — the whole computation behind
 * {@link useDayViews}, reachable without React so it can be unit-tested from
 * the seed's computed sections. The hook memoizes this on its inputs.
 */
export function buildDayViews(input: DayViewInputs): DayView[] {
  const { project, sections, productionSections, sectionDateMap, computedRows, sectionSums, calendarVersion } = input;
  const nonShootByDate = getNonShootEntryMap(calendarVersion?.nonShootDates);
  const computedById = new Map<string, ComputedRow>();
  for (const r of computedRows) computedById.set(r.id, r);
  const castMembers = project.castMembers || [];
  const crewRoles = project.crewRoles || [];
  const crewMap = project.crew || {};
  const crewPersonById = new Map<string, CrewPerson>();
  for (const role of crewRoles) for (const person of crewMap[role.key] || []) crewPersonById.set(person.id, person);
  const locations = project.locations || [];
  const locationById = new Map(locations.map(l => [l.id, l]));

  const violationMap = computeSectionViolationMap(
    calendarVersion ? (project.versions.find(v => v.id === project.activeVersionId)?.rows || []) : [],
    sections,
    sectionDateMap,
    project.rules || [],
    project.scenes,
    castMembers,
  );

  const customCategoryKeys = (project.customCategories || []).map(c => c.key);
  const categoryKeys = [...ELEMENT_CATEGORIES.map(c => c.key), ...customCategoryKeys].filter(k => k !== 'cast');

  // Work-date span per element across the SCHEDULE (chronological sections)
  // — drives the DOOD start/work/finish letter shown for a single day
  // (roadmap 107). A date counts when the element appears in a scene that
  // production day.
  const elemWorkDates = new Map<string, string[]>();
  for (const s of productionSections) {
    const wDate = sectionDateMap.get(s.index);
    if (!wDate) continue;
    for (const row of s.rows) {
      if (row.type !== 'SCENE' || !row.sceneId) continue;
      const scene = project.scenes.find(sc => sc.id === row.sceneId);
      if (!scene) continue;
      for (const category of ['cast', ...categoryKeys]) {
        for (const key of categoryKeysOf(scene, category, project.customCategories)) {
          const mk = `${category}\u0000${key}`;
          const arr = elemWorkDates.get(mk);
          if (arr) { if (arr[arr.length - 1] !== wDate) arr.push(wDate); }
          else elemWorkDates.set(mk, [wDate]);
        }
      }
    }
  }
  const doodFor = (date: string, dates?: string[]): string => {
    if (!date || !dates || dates.length === 0) return '';
    if (dates.length === 1) return date === dates[0] ? 'SWF' : '';
    if (date === dates[0]) return 'SW';
    if (date === dates[dates.length - 1]) return 'WF';
    return dates.includes(date) ? 'W' : '';
  };

  const out: DayView[] = [];
  for (const s of productionSections) {
    const date = sectionDateMap.get(s.index) || '';
    const governingDaybreak = daybreakAbove(sections, s.index);
    const meta = getDayMeta(governingDaybreak);
    const event = nonShootByDate.get(date);

    const sceneEntries: DaySceneEntry[] = [];
    let sceneNo = 0;
    for (const row of s.rows) {
      if (row.type !== 'SCENE' || !row.sceneId) continue;
      sceneNo++;
      const scene = project.scenes.find(sc => sc.id === row.sceneId);
      const computed = computedById.get(row.id);
      sceneEntries.push({ row: computed || (row as ComputedRow), scene, callTime: computed?.computedCallTime || '' });
    }

    const breaks: DayBreakEntry[] = [];
    const notes: DayNoteEntry[] = [];
    for (const row of s.rows) {
      const computed = computedById.get(row.id);
      const time = computed?.computedCallTime || '';
      if (row.type === 'BREAK') {
        breaks.push({ row: computed || (row as ComputedRow), label: row.breakLabel || 'Break', duration: row.breakDuration || 0, time });
      } else if (row.type === 'NOTE') {
        notes.push({ row: computed || (row as ComputedRow), text: row.noteText || '', time, color: row.noteColor });
      }
    }

    const callTime = sectionCallTime(sections, s.index);

    const seen = new Map<string, DayElementEntry>();
    const cast: DayElementEntry[] = [];
    const elements: Record<string, DayElementEntry[]> = {};
    sceneEntries.forEach((entry, idx) => {
      if (!entry.scene) return;
      for (const category of ['cast', ...categoryKeys]) {
        for (const key of categoryKeysOf(entry.scene, category, project.customCategories)) {
          const mapKey = dayElementKey(category, key);
          if (seen.has(mapKey)) continue;
          const item: DayElementEntry = {
            category,
            key,
            name: resolveName(key, category, project),
            boardId: resolveBoardId(key, category, project) || undefined,
            performer: category === 'cast'
              ? ((project.castMembers || []).find(m => m.id === key)?.performer || '')
              : undefined,
            firstScene: idx + 1,
            firstCallTime: entry.callTime,
            code: elementDayCode(project, event, category, key),
            dood: doodFor(date, elemWorkDates.get(`${category}\u0000${key}`)),
          };
          seen.set(mapKey, item);
          if (category === 'cast') cast.push(item);
          else (elements[category] ||= []).push(item);
        }
      }
    });

    // Item 164 — elements added to this day with no scheduled scene (a fitting,
    // an agency day). Stored on the governing daybreak; rendered in the same
    // category lists so the Call Times grids and the call sheet see ONE set.
    for (const [category, keys] of Object.entries(meta.extraElements || {})) {
      for (const raw of keys || []) {
        const typed = (raw || '').trim();
        if (!typed) continue;
        const element = category === 'cast'
          ? (project.castMembers || []).find(m => m.id === typed)
          : getCategoryElements(project, category).find(e => elementMatchId(e, category).toLowerCase() === typed.toLowerCase());
        // A stale reference to a deleted element never renders a phantom row.
        if (!element) continue;
        const key = elementMatchId(element, category);
        const mapKey = dayElementKey(category, key);
        if (seen.has(mapKey)) continue;
        const item: DayElementEntry = {
          category,
          key,
          name: resolveName(key, category, project),
          boardId: resolveBoardId(key, category, project) || undefined,
          performer: category === 'cast' ? ((element as any).performer || '') : undefined,
          firstScene: 0,
          firstCallTime: callTime,
          code: elementDayCode(project, event, category, key),
          dood: '',
          added: true,
        };
        seen.set(mapKey, item);
        if (category === 'cast') cast.push(item);
        else (elements[category] ||= []).push(item);
      }
    }

    const sceneLocations: string[] = [];
    for (const entry of sceneEntries) {
      const loc = entry.scene?.location?.trim();
      if (loc && !sceneLocations.includes(loc)) sceneLocations.push(loc);
    }

    const masterLocation = meta.locationId ? locationById.get(meta.locationId) : undefined;
    // Item 156 follow-up: the master is a POINTER into the ordered list — the
    // key list is every attached location except the master.
    const keyLocations = dayLocationRefs(meta)
      .filter(ref => !ref.isMaster)
      .map(ref => locationById.get(ref.id))
      .filter(Boolean) as ProjectLocation[];

    const crewGroups = groupSlotsByDept(project, meta, slotsForDay(project, meta), callTime);
    const crew: DayCrewEntry[] = [];
    for (const group of crewGroups) {
      if (group.excluded) continue;
      for (const slot of group.slots) {
        if (!slot.personId) continue;
        const person = crewPersonById.get(slot.personId);
        if (!person) continue;
        crew.push({
          person,
          role: slot.role,
          slotId: slot.id,
          dept: group.dept,
          callTime: slot.callTime,
          noCall: slot.noCall,
          note: slot.note,
          resolvedCall: resolveSlotCall(slot, group.precall, callTime),
        });
      }
    }

    const firstCall = sceneEntries.reduce((min, e) => (e.callTime && (!min || e.callTime < min) ? e.callTime : min), '');

    out.push({
      sectionIndex: s.index,
      chronoDay: s.chronoDay,
      date,
      label: s.label,
      // The GOVERNING daybreak (above the section) — its call time + meta
      // drive this day. `s.daybreakRow` is the closing one.
      daybreakRow: daybreakAbove(sections, s.index) || s.daybreakRow,
      meta,
      callTime,
      firstCall: firstCall || callTime,
      wrap: s.sums.endTime,
      status: event?.status,
      event,
      scenes: sceneEntries,
      breaks,
      notes,
      cast,
      elements,
      sceneLocations,
      masterLocation,
      keyLocations,
      crew,
      crewGroups,
      violations: violationMap.get(date) || [],
      sums: sectionSums.get(s.index) || s.sums,
    });
  }
  return out;
}

/** Memoized React consumer of {@link buildDayViews}: the Day Manager page, its
 *  pop-out and the Copy-from-day modal all read from here. */
export function useDayViews(): { days: DayView[]; byIndex: Map<number, DayView> } {
  const { state } = useProject();
  const project = state.present;
  const { sections, productionSections, sectionDateMap, computedRows, sectionSums } = useDaybreakSections();
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  const nonShootDates = activeCalendarVersion?.nonShootDates;

  const days = useMemo(
    () => buildDayViews({ project, sections, productionSections, sectionDateMap, computedRows, sectionSums, calendarVersion: activeCalendarVersion }),
    [productionSections, sections, sectionDateMap, computedRows, sectionSums, nonShootDates, project, activeCalendarVersion],
  );

  const byIndex = useMemo(() => new Map(days.map(d => [d.sectionIndex, d])), [days]);
  return { days, byIndex };
}

/** The daybreak above a production section — re-exported so callers building
 *  meta patches don't import both modules. */
export { daybreakAbove };


/** Locations linked from the day's SET elements (roadmap 309) — suggestions
 *  for the day's location pickers. Nothing is attached automatically. */
export interface LinkedDayLocation {
  location: ProjectLocation;
  /** Display name of the set element that owns the link. */
  fromSet: string;
}

export function linkedLocationsForDay(project: Project, day: DayView): LinkedDayLocation[] {
  const sets = day.elements['set'] || [];
  if (sets.length === 0) return [];
  const byId = new Map((project.locations || []).map(l => [l.id, l]));
  const out: LinkedDayLocation[] = [];
  const seen = new Set<string>();
  for (const set of sets) {
    for (const link of getElementOutgoingLinks(project.links, 'set', set.key, 'location')) {
      if (seen.has(link.linkedValue)) continue;
      const location = byId.get(link.linkedValue);
      if (!location) continue;
      seen.add(link.linkedValue);
      out.push({ location, fromSet: set.name || set.key });
    }
  }
  return out;
}
