import { Project, ScheduleVersion, CalendarVersion, Scene, ScheduleRow, NonShootDate, ReportCollection, ReportBlock, ReportDesign, CastMember, CrewPerson, RuleViolation, ProjectLocation, DayCrewCall, DayCrewSlot, DayMeta, DayOvertime, DayWeatherOverride, ElementCallTimes, BudgetAccount, BudgetCategory, Expense, PurchaseOrder } from '../types';
import type { ReportPayRow } from './dailyReportPay';
import {
  buildReportedDays,
  reportedBreaksOf,
  reportedCastOf,
  reportedCrewOf,
  reportedDepartmentsOf,
  reportedExceptionsOf,
  reportedResourcesOf,
  type ReportedBreak,
  type ReportedDay,
  type ReportedDepartment,
  type ReportedException,
  type ReportedResource,
} from './reportedDays';
import { computeBudget, flatBudgetLines, type BudgetFilter, type BudgetModel, type ComputedBudgetAccount, type ComputedBudgetCategory, type ComputedBudgetLine } from './budget/calc';
import { computeCostReport, expensesOfDay as expensesForDay, flatCostRows, type CostReportModel, type CostRow } from './budget/costReport';
import { computeDayOvertime, type OvertimeDayResult } from './budget/overtime';
import { resolveRoleCategories } from './crewCatalog';
import { linkedElementLabelsForPerson, linkedCrewNamesForPerson, linkedCrewNamesForElement, crewLinkWarnings, targetLabelForLink, crewNameMap, elementLabelForLink, CrewLinkWarning } from './crewLinks';
import { crewIdsForDepartment } from './linkTargets';
import { computeElementCallChain, getCallTimeSettings, ResolvedCall } from './callTimes';
import { crewPeopleById, dayCallContext, dayDepartments, departmentOfRole, groupSlotsByDept, projectDepartments, reportToIdForDay, resolveSlotCall, resolveSlotReportToId, rolesForDept, roleLabelOf, slotsForDay } from './dayCrew';
import { SectionInfo, ComputedRow } from './daybreakUtils';
import { productionDayIdOfMeta, sectionCallTime } from './dayMeta';
import { loadCategoryElements, elementMatchId, boardIdOf, boardLabel, compareBoardIds } from './elements';
import { summarizeElementPlacement, scenePlacementOf, type ScenePlacement } from './elementBreakdown';
import { castDetailsOf, type CastDetails } from './castDetails';
import { ELEMENT_CATEGORIES, getFieldItems, getLabel } from './categories';
import { deriveDood, DoodTotals } from './nonShootStats';
import { formatDateShort, naturalSortSceneStrings } from './utils';
import { computeViolationIndex, violationTypeLabel } from './violations';
import { typeLabelOf, resolvedLocationName, locationLabelById, partsFromPlace } from './locations';
import { getDayTypes, codeForType } from './dayTypes';
import { getStatusesWithLists, isElementMarked } from './nonShootHelpers';
import { getBrowserTimeZone } from './timezones';
import type { ReportLocation } from './reportWeather';
import { findDailyReportForReportDay, resolveDailyReportCrew } from './dailyReport';

// ---- the location seam (shared by the report location attributes, the map
// block and sun/weather) --------------------------------------------------------
//
// Roadmap 6/9: `locationsOfItem` is the plural primitive — "the locations this
// item stands for". A locations-DB item resolves to itself; anything else (a
// day today) resolves through `getReportLocation`, which will route to the
// day's derived/attached locations (from its scenes, future attachments) when
// the Location Manager wiring lands. Single-valued consumers show the FIRST
// location; multi-location items get a per-block "Show location" picker.

/** The location a report day/scene resolves to (item 98 — the London stub is
 *  gone). Resolution order: the day's master location from `daybreakMeta` →
 *  the first scene location matched to the Locations DB (by name or address) →
 *  an empty location (fields render blank rather than a fake address). */
export function getReportLocation(ctx: ReportCtx, item?: any): ReportLocation {
  const tz = ctx.project.productionInfo?.timezone || getBrowserTimeZone();
  const locs = ctx.project.locations || [];
  const toReport = (l: ProjectLocation): ReportLocation => {
    const parsed = partsFromPlace(l.place || '');
    return {
      lat: Number(l.lat) || 0,
      lng: Number(l.lng) || 0,
      place: (l.place || resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng)) || undefined,
      address: l.address || parsed.address,
      city: parsed.city,
      postcode: parsed.postcode,
      country: parsed.country,
      timezone: tz,
      typeKey: l.type,
    };
  };
  const master = item?.locationId ? locs.find(l => l.id === item.locationId) : undefined;
  if (master) return toReport(master);
  const names: string[] = item?.sceneLocations
    || (item?.scene?.location ? [item.scene.location] : []);
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    const hit = locs.find(l =>
      (l.name || '').trim().toLowerCase() === key
      || (l.address || '').trim().toLowerCase() === key);
    if (hit) return toReport(hit);
  }
  return { lat: 0, lng: 0, timezone: tz };
}

/** True when the item is a locations-DB entry (ReportLocationInfo shape). */
export function isLocationItem(it: any): it is ReportLocationInfo {
  return !!it && typeof it.id === 'string' && typeof it.name === 'string' && typeof it.type === 'string' && typeof it.typeLabel === 'string';
}

/** The locations an item stands for (plural — a day may have several later).
 *  Location DB items resolve to themselves; days resolve via getReportLocation.
 *  Consumers render the first location; `locationChoice` (a type key) picks
 *  another when several exist. */
export function locationsOfItem(ctx: ReportCtx, item: any): ReportLocation[] {
  if (isLocationItem(item)) {
    return [{
      lat: item.lat ?? 0,
      lng: item.lng ?? 0,
      place: item.place,
      address: item.address,
      timezone: ctx.project.productionInfo?.timezone || getBrowserTimeZone(),
      info: item,
      typeKey: item.type,
    }];
  }
  const loc = getReportLocation(ctx, item);
  // No master/DB-matched location → render nothing (fields show blank) rather
  // than a placeholder address.
  return (loc.place || loc.address) ? [loc] : [];
}

/** The location an item's attribute renders: first by default, else the one
 *  whose type key matches `locationChoice` (per-block "Show location" picker). */
export function pickLocation(ctx: ReportCtx, item: any, locationChoice?: string): ReportLocation | undefined {
  const locs = locationsOfItem(ctx, item);
  if (locs.length === 0) return undefined;
  if (locs.length > 1 && locationChoice) {
    const hit = locs.find(l => l.typeKey === locationChoice);
    if (hit) return hit;
  }
  return locs[0];
}

/** Locations a report design expects: every pinned locations-DB entry the
 *  design iterates (a top-level or nested `locations` / `locationsOfType`
 *  repeat or table). Powers weather prefetch for location scopes. */
export function designLocationsIn(ctx: ReportCtx, design: ReportDesign): ReportLocationInfo[] {
  const refs = new Set<ReportLocationInfo>();
  const walk = (list: ReportBlock[] | undefined) => {
    if (!list) return;
    for (const b of list) {
      if (b.collection === 'locations') {
        // Flat locations blocks carry the type filter (block.category).
        const byType = b.category
          ? ctx.locationInfos.filter(l => l.type === b.category)
          : ctx.locationInfos;
        for (const l of byType) refs.add(l);
      } else if (b.collection === 'locationsOfType') {
        // Per-type tables have NO type picker (roadmap 6) — the parent
        // locationTypes repeat picks per-type at render time, so every pin
        // must warm for the weather fields inside (roadmap 31).
        for (const l of ctx.locationInfos) refs.add(l);
      }
      if (b.type === 'columns') for (const c of b.cols || []) walk(c.blocks);
      if (b.children) walk(b.children);
    }
  };
  walk(design.blocks);
  walk(design.header);
  walk(design.footer);
  return Array.from(refs);
}

// Collection resolvers for the Reports Designer.
// ALL day/section/date/call-time data comes from the canonical daybreak
// computation (useDaybreakSections / computeRowData) — this module only
// derives report-shaped projections on top of it, never re-derives the
// schedule. DOOD aggregates reuse nonShootStats (same engine as the DOOD
// printout). Trailing content after the last daybreak is intentionally
// skipped (v1).

export interface ReportSceneInfo {
  scene: Scene;
  /** The stripboard row when the scene is scheduled; absent for off-board
   *  scenes (lookup shells) — no scene field reads it. */
  row?: ScheduleRow;
  sectionIndex: number;
  chronoDay: number;
  date: string;
  callTime: string;
  durationMin: number;
  sheetNumber: number; // position in the glide breakdown (scenes-array index + 1)
}

export interface ReportDayInfo {
  section: SectionInfo;
  chronoDay: number;
  date: string;
  callTime: string;
  endTime: string;
  totalPages: number;
  shootMin: number;
  breakMin: number;
  label: string;
  sceneCount: number;
  firstScene: string;
  lastScene: string;
  /** Governing daybreak row id (RM-361 Daily Report lookup). */
  governingRowId?: string;
  /** Durable live production-day identity from the governing daybreak meta
   *  (RM-361 Daily Report lookup) — strict match across day moves/swaps. */
  productionDayId?: string;
  /** Master location from `daybreakMeta` (item 98) — the day's report location. */
  locationId?: string;
  /** Key locations from `daybreakMeta` (item 98), ordered. */
  locationIds?: string[];
  /** Distinct scene locations (free-text names), for the DB-matched fallback. */
  sceneLocations?: string[];
  /** Day notes / announcements from `daybreakMeta` (item 99 `dayNotes` field). */
  note?: string;
  /** Manual sun/weather from `daybreakMeta` (roadmap 301) — the report fields
   *  and the Day Manager chip/Details resolve through this. */
  weatherOverride?: DayWeatherOverride;
  /** Day crew (crew person ids; empty = full roster / usual-crew template).
   *  @deprecated item 146 — superseded by `crewSlots`. */
  crewIds?: string[];
  /** @deprecated item 146 — superseded by `crewSlots`. */
  crewCalls?: DayCrewCall[];
  /** Item 146 — the day's crew roster as slots (undefined = inherit template). */
  crewSlots?: DayCrewSlot[];
  /** Item 146 — departments excluded from this day's call sheet. */
  excludedCrewDepts?: string[];
  /** Item 146 — day-level department pre-call overrides. */
  departmentPrecalls?: Record<string, string>;
  /** Item 156 — day-level "Report to" location id (whole crew). */
  reportToId?: string;
  /** Item 156 — day-level department "Report to" location ids. */
  departmentReportTo?: Record<string, string>;
  /** Per-element call overrides from `daybreakMeta` (item 99 elementCallsOfDay). */
  elementCalls?: Record<string, Record<string, ElementCallTimes>>;
  /** Item 164 — elements added to the day with no scheduled scene. */
  extraElements?: Record<string, string[]>;
  /** The day's breaks/notes with their call-sheet inclusion flag. */
  breaks?: { label: string; time: string; include: boolean }[];
  notes?: { text: string; time: string; include: boolean }[];
  /** Phase 3 — the day's overtime settings (actual times, policy, overrides). */
  overtime?: DayOvertime;
}

export interface ReportElementInfo {
  id: string;
  name: string;
  category: string;
  /** The category's Board ID (roadmap 305) — every category, not just cast. */
  boardId: string;
  /** Scheduled (stripboard) scenes referencing the element. */
  sceneCount: number;
  attachedScenes: string;
  sceneIds: string[];
  totalPages: number;
  /** Project scenes referencing the element that are NOT placed on a dated
   *  section (roadmap 412 — Element Breakdown parity: off-board scenes AND
   *  scenes in undated sections). `sceneCount`/`totalPages` stay the scheduled
   *  dated-stripboard set (`sceneIds`); this exposes the unplaced work alongside. */
  unscheduledSceneCount: number;
  /** Unique scheduled shoot days (sections) containing the element. */
  shootDayCount: number;
  workDayList: { day: number; iso: string }[];
  holdDayList: { day: number; iso: string }[];
  travelDayList: { day: number; iso: string }[];
  workDays: number;
  holdDays: number;
  travelDays: number;
  startDate: string | null;
  finishDate: string | null;
  /** Custom day-type attachment dates: type key → the element's days (status
   *  OR card — the same `isElementMarked` scan the Element Manager's columns
   *  use). Non-production dates get `day: -1` (no chrono day) so the
   *  day-list fields render them as bare dates. Built-in work/hold/travel
   *  stay on the trio above (deriveDood); custom types surface here. */
  typeDayLists?: Record<string, { day: number; iso: string }[]>;
  /** Crew members explicitly linked to this element (roadmap 11) — comma list
   *  of names. */
  linkedCrew?: string;
  /** Cast performer/booking details (roadmap 157) — cast items only. */
  details?: CastDetails;
  /** Cast numeric pay basis (phase 3) — cast items only. */
  rateCents?: number;
  rateUnit?: 'hour' | 'day' | 'flat';
  guaranteeHours?: number;
}

/** One day type, as a repeat/table item of the 'dayTypes' collection — the
 *  "Day Type Breakdown" rollup. `days`/`dayCount` follow the events-count-
 *  everywhere rule (status + cards); the Work built-in is the production's
 *  shooting days (Work is the default state, never a stored status). */
export interface ReportDayTypeInfo {
  key: string;
  label: string;
  color?: string;
  code: string;       // DOOD letter (codeForType)
  dayCount: number;
  days: string[];
  dayEntries: { day: number; iso: string }[];
}

/** Production-wide aggregates (group 'Production' — the whole schedule). */
export interface ReportProductionTotals {
  shootDays: number;
  shootMin: number;
  breakMin: number;
  pages: number;
  scenes: number;
  firstDay: string;
  lastDay: string;
}

export interface ReportCrewItem {
  /** Stable role key (project.crewRoles) + person id — item 100 filters/lookups. */
  roleKey: string;
  id: string;
  role: string;
  name: string;
  phone?: string;
  email?: string;
  /** Resolved day call time (crewOfDay only — override or department precall). */
  callTime?: string;
  /** Resolved "Report to" (crewOfDay only, item 156): slot → department →
   *  everyone default. */
  reportTo?: string;
  /** Department (crewOfDay only, item 146) — for department-grouped tables. */
  department?: string;
  /** Stable day slot id (RM-361 assignment identity). */
  slotId?: string;
  /** RM-361 Daily Report resolved actuals (crewOfDay only; blank without report). */
  dailyReportCall?: string;
  dailyReportWrap?: string;
  dailyReportBreak?: string;
  dailyReportSpan?: string;
  /** Elements this person is explicitly linked to (roadmap 11) — comma list of
   *  display names ("1. FISHERMAN"). */
  linkedElements?: string;
  /** Crew people this person is explicitly linked to (roadmap 11) — comma list
   *  of names. */
  linkedCrew?: string;
  /** Phase 3 — the canonical overtime model for this crew person's day. */
  rateCents?: number;
  rateUnit?: 'hour' | 'day' | 'flat';
  crewHours?: number;
  otHours?: number;
  otCostCents?: number;
  dayCostCents?: number;
}

/** One element appearing on a day, as a repeat/table item of the contextual
 *  `elementCallsOfDay` collection (item 99). Carries the element's resolved
 *  call chain (on-set anchored to its first scene, earlier stages walked
 *  backwards through `computeElementCallChain`). */
export interface ReportElementCallItem {
  /** Element key: cast = Board ID, others = name (`elementMatchId`). */
  id: string;
  name: string;
  category: string;
  /** The category's Board ID (roadmap 305) — the call-sheet "Board ID"
   *  column for every staged category. */
  boardId?: string;
  /** Day-state code (status/card letter, else `W`). */
  code: string;
  /** First scene number the element appears in (the on-set anchor). Blank for
   *  an element added to the day with no scheduled scene (item 164). */
  firstScene: string;
  /** stage key → resolved call (override or computed). */
  callTimes: Record<string, ResolvedCall>;
  /** Cast performer/booking details (roadmap 157) — cast items only. */
  details?: CastDetails;
  /** Cast numeric pay basis (phase 3) — cast items only. */
  rateCents?: number;
  rateUnit?: 'hour' | 'day' | 'flat';
  guaranteeHours?: number;
}

/** One crew department on a day, as a repeat/table item of the contextual
 *  `departmentCallsOfDay` collection (item 99). `callTime` is the project
 *  precall resolved against the day's general call. */
export interface ReportDepartmentCallItem {
  key: string;
  label: string;
  callTime?: string;
  otHours?: number;
  otCostCents?: number;
}

/** One project department, as an item of the BASE `departments` collection
 *  (roadmap 220). The item is deliberately day-free: its fields resolve the
 *  pre-call / call / crew through the nearest day ancestor, so the same item
 *  works in a project-level table and inside a Days repeat. `key` is the
 *  department name (the one pool key used by dayCrew). */
export interface ReportDepartmentInfo {
  key: string;
  label: string;
}

/**
 * The departments a project actually carries — one with crew in the pool or a
 * template pre-call (a blank project lists nothing, not 12 empty rows). ONE
 * source for the base `departments` collection AND the `@Camera` lookup list.
 */
export function projectDepartmentItems(project: Project): ReportDepartmentInfo[] {
  const precalls = project.crewTemplate?.departmentPrecalls || {};
  return projectDepartments(project)
    .filter(dept => !!precalls[dept] || rolesForDept(project, dept).some(role => (project.crew?.[role.key] || []).length > 0))
    .map(dept => ({ key: dept, label: dept }));
}


/** One element category, as a repeat/table item of the 'categories' collection. */
export interface ReportCategoryInfo {
  key: string;
  label: string;
  elementCount: number;
  sceneCount: number;
  occurrences: number;
  items: string[]; // display names of every element, for the Items attribute
}

/**
 * Budget report collection items (roadmap 334, `budgetCategories` /
 * `budgetAccounts` / `budgetLines` / `budgetLinesOfAccount`). The totals stay
 * the canonical `computeBudget` objects — reports never re-derive money.
 */
export interface ReportBudgetCategoryItem {
  category: BudgetCategory;
  totals: ComputedBudgetCategory;
}

export interface ReportBudgetAccountItem {
  category: BudgetCategory;
  account: BudgetAccount;
  totals: ComputedBudgetAccount;
}

/** One rule type, as a repeat/table item of the 'violationTypes' collection. */
export interface ReportViolationTypeInfo {
  type: string;
  label: string;
  count: number;
  messages: string[];
  violations: RuleViolation[]; // for Lego scoping — never a field value
}

/** One location from the locations DB, as a repeat/table item of the
 *  'locations' / 'locationsOfType' collections. */
export interface ReportLocationInfo {
  id: string;
  name: string;
  type: string;      // key into project.locationTypes
  typeLabel: string;
  address?: string;
  place?: string;
  lat?: number;
  lng?: number;
  contactName?: string;
  phone?: string;
  email?: string;
  notes?: string;
}

/** One location type, as a repeat/table item of the 'locationTypes'
 *  collection. No scene data — not a rule-bearing ancestor. */
export interface ReportLocationTypeInfo {
  key: string;
  label: string;
  count: number;     // locations of this type
}

/** Canonical daybreak output consumed by the reports (from useDaybreakSections). */
export interface ReportDaybreakData {
  sections: SectionInfo[];
  computedRows: ComputedRow[];
}

/** One collection's print scope: which items to include. [] = include NOTHING. */
export interface ReportScope {
  collection: ReportCollection;
  category?: string;                // for elements
  include: (string | number)[];     // reportItemKey values
  /** Dialog repeat block this scope belongs to. Keyed scopes apply only to
   *  that repeat block; unkeyed scopes keep the legacy collection fallback
   *  (day previews, tests, call-sheet zones). */
  blockId?: string;
}

/**
 * Print scope selection for custom reports (header Print → Custom Reports).
 * Only scopes the user explicitly limited appear here — a missing scope for a
 * collection (or for a keyed repeat block) means "include everything".
 */
export interface ReportScopeFilter {
  scopes: ReportScope[];
  /** Print-time budget scope (categories/accounts/groups). The print context
   *  is rebuilt from a filtered `computeBudget` model, so nested budget
   *  repeats and budgetTable blocks agree on the same totals. */
  budget?: BudgetFilter;
}

/** Print-time overrides for ONE ribbon block (custom report print dialog).
 *  Every field defaults to the block's own property — the overrides only
 *  change what the print run renders, never the design. */
export interface RibbonPrintOptions {
  ribbonId?: string;                  // override block.ribbonId
  cellBorders?: 'none' | 'vertical' | 'horizontal' | 'both';
  showCallTimes?: boolean;            // override ribbonCallTimes
  showDurations?: boolean;            // override ribbonDurations
  showNotes?: boolean;                // override ribbonNotes (default true)
  showBreaks?: boolean;               // override ribbonBreaks
  showDayBreaks?: boolean;            // override ribbonDayBreaks
}

/** Custom-report print options: per-block ribbon overrides (keyed by block
 *  id — only blocks the user touched appear) + a page-size override. */
export interface ReportPrintOptions {
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  page?: 'portrait' | 'landscape';    // override the design's page size
}

/** Stable identity key of a report item within its collection. */
export function reportItemKey(collection: ReportCollection, item: ReportCollectionItem): string | number {
  switch (collection) {
    case 'scenes': return (item as ReportSceneInfo).scene.id;
    case 'days': case 'daysOfCast': return (item as ReportDayInfo).section.index;
    case 'dayTypes': case 'dayTypesOfElement': return (item as ReportDayTypeInfo).key;
    case 'cast': case 'elements': case 'elementsOfCategory': {
      const el = item as ReportElementInfo;
      return elementMatchId(el, el.category || 'props');
    }
    case 'categories': return (item as ReportCategoryInfo).key;
    case 'locations': case 'locationsOfType': case 'locationsOfDay': return (item as ReportLocationInfo).id;
    case 'locationTypes': return (item as ReportLocationTypeInfo).key;
    case 'crewOfDay': return (item as ReportCrewItem).id;
    case 'elementCallsOfDay': return (item as ReportElementCallItem).id;
    case 'departmentCallsOfDay': return (item as ReportDepartmentCallItem).key;
    case 'departments': return (item as ReportDepartmentInfo).key;
    case 'budgetCategories': return (item as ReportBudgetCategoryItem).category.id;
    case 'budgetAccounts': return (item as ReportBudgetAccountItem).account.id;
    case 'budgetLines': case 'budgetLinesOfAccount': return (item as ComputedBudgetLine).line.id;
    case 'costReport': return (item as CostRow).key;
    case 'expenses': case 'expensesOfDay': return (item as Expense).id;
    case 'purchaseOrders': return (item as PurchaseOrder).id;
    case 'reportedDays': {
      const day = item as ReportedDay;
      return `${day.report.id || ''}:${day.report.revision ?? ''}`;
    }
    case 'reportedCrew': case 'reportedCast': return (item as ReportPayRow).key;
    case 'reportedResources': return (item as ReportedResource).id;
    case 'reportedBreaks': return (item as ReportedBreak).id;
    case 'reportedDepartments': return (item as ReportedDepartment).key;
    case 'reportedExceptions': return (item as ReportedException).id;
    default: return 0;
  }
}

/** One scene as a report item: the scheduled info when it is on the board,
 *  else a schedule-less shell — a scene reference may target ANY project
 *  scene, with its day/call-time fields blank when it isn't scheduled. */
export function reportSceneInfoFor(ctx: ReportCtx, sceneId: string): ReportSceneInfo | null {
  const scheduled = ctx.sceneInfos.find(si => si.scene.id === sceneId);
  if (scheduled) return scheduled;
  const idx = ctx.project.scenes.findIndex(s => s.id === sceneId);
  if (idx < 0) return null;
  return {
    scene: ctx.project.scenes[idx],
    sectionIndex: -1,
    chronoDay: 0,
    date: '',
    callTime: '',
    durationMin: 0,
    sheetNumber: idx + 1,
  };
}

/** Human label for one collection item — shared by the print dialog's
 *  checklists and the relative block's resolved-target preview. */
export function reportItemLabel(collection: ReportCollection, it: ReportCollectionItem): string {
  switch (collection) {
    case 'scenes': case 'scenesOfDay': case 'scenesOfElement': case 'scenesOfCast':
      return `${(it as ReportSceneInfo).scene.sceneNumber} · ${(it as ReportSceneInfo).scene.set || (it as ReportSceneInfo).scene.description || (it as ReportSceneInfo).scene.intExt || ''}`.replace(/ · $/, '');
    case 'days': case 'daysOfCast': return `Day ${(it as ReportDayInfo).chronoDay} (${formatDateShort((it as ReportDayInfo).date)})`;
    case 'cast': case 'elements': case 'elementsOfCategory': case 'elementsOfScene': {
      const el = it as ReportElementInfo;
      return boardLabel(el.boardId, el.name);
    }
    case 'categories': return (it as ReportCategoryInfo).label;
    case 'crew': case 'crewOfDay': return `${(it as ReportCrewItem).role}: ${(it as ReportCrewItem).name}`;
    case 'elementCallsOfDay': {
      const el = it as ReportElementCallItem;
      return boardLabel(el.boardId, el.name);
    }
    case 'departmentCallsOfDay': return (it as ReportDepartmentCallItem).label;
    case 'departments': return (it as ReportDepartmentInfo).label;
    case 'violationTypes': return (it as ReportViolationTypeInfo).label;
    case 'locations': case 'locationsOfType': case 'locationsOfDay': return (it as ReportLocationInfo).name;
    case 'locationTypes': return (it as ReportLocationTypeInfo).label;
    case 'dayTypes': case 'dayTypesOfElement': return (it as ReportDayTypeInfo).label;
    case 'budgetCategories': {
      const c = it as ReportBudgetCategoryItem;
      return `${c.category.number} ${c.category.name}`.trim();
    }
    case 'budgetAccounts': {
      const a = it as ReportBudgetAccountItem;
      return `${a.account.number} ${a.account.name}`.trim();
    }
    case 'budgetLines': case 'budgetLinesOfAccount': return (it as ComputedBudgetLine).line.description || (it as ComputedBudgetLine).line.id;
    case 'costReport': {
      const row = it as CostRow;
      return `${row.number} ${row.name}`.trim();
    }
    case 'expenses': case 'expensesOfDay': {
      const expense = it as Expense;
      return `${expense.date} · ${expense.description}`;
    }
    case 'purchaseOrders': {
      const po = it as PurchaseOrder;
      return `${po.number}${po.vendor ? ` · ${po.vendor}` : ''}`;
    }
    case 'reportedDays': {
      const day = it as ReportedDay;
      return day.label || day.date;
    }
    case 'reportedCrew': case 'reportedCast': {
      const row = it as ReportPayRow;
      return `${row.role || 'Crew'}: ${row.name || row.key}`;
    }
    case 'reportedResources': {
      const resource = it as ReportedResource;
      return resource.name || resource.key;
    }
    case 'reportedBreaks': return (it as ReportedBreak).label;
    case 'reportedDepartments': return (it as ReportedDepartment).label;
    case 'reportedExceptions': return (it as ReportedException).message;
    default: return '';
  }
}

/**
 * Applies a block's `itemFilter` (item 100) — keep items whose `field` value is
 * one of `values`. Runs beside `filterItemsByScope` in the repeat/table views so
 * designer, preview and print agree. `resolveValue` is the field registry's
 * value getter (kept out of this module to avoid a reportData→reportFields
 * import cycle).
 */
export function applyItemFilter(
  items: ReportCollectionItem[],
  filter: ReportBlock['itemFilter'],
  resolveValue: (item: ReportCollectionItem, field: string) => string,
): ReportCollectionItem[] {
  if (!filter || !filter.field || !filter.values || filter.values.length === 0) return items;
  const set = new Set(filter.values);
  return items.filter(it => set.has(resolveValue(it, filter.field)));
}

/**
 * Applies the print scope for `collection`/`category` — only when that scope
 * is explicitly present in the filter (missing scope = include everything).
 * Crew has no stable key — filtered by position in the resolved list.
 *
 * `blockId` identifies a keyed repeat block: it uses only its own keyed scope,
 * or an unkeyed scope as the legacy fallback (day previews/call-sheet hosts).
 * It never borrows another block's keyed scope: an omitted scope means this
 * repeat is unfiltered (all items selected). Without `blockId` (unkeyed callers
 * such as tables — item 379) the original first collection/category match is
 * preserved.
 */
export function filterItemsByScope(
  items: ReportCollectionItem[],
  collection: ReportCollection | undefined,
  category: string | undefined,
  scopeFilter: ReportScopeFilter | undefined,
  blockId?: string,
): ReportCollectionItem[] {
  if (!scopeFilter || !collection) return items;
  const matches = scopeFilter.scopes.filter(s =>
    s.collection === collection && (s.category ?? undefined) === (category ?? undefined));
  const scope = blockId != null
    ? matches.find(s => s.blockId === blockId) ?? matches.find(s => s.blockId == null)
    : matches[0];
  if (!scope) return items;
  const set = new Set(scope.include.map(String));
  return items.filter((it, i) => {
    if (collection === 'crew') return set.has(String(i));
    return set.has(String(reportItemKey(collection, it)));
  });
}

/** The ONE production day a print/preview is scoped to (`days` include with a
 *  single entry) — the call-sheet host's page day. Hosts use it so header/
 *  footer and per-day zone content resolve the SAME day tokens Edit shows
 *  (roadmap 380). A multi-day selection returns undefined (one zone can't pick
 *  a day). */
export function scopedDayItem(ctx: ReportCtx, scopeFilter?: ReportScopeFilter): ReportDayInfo | undefined {
  const daysScope = scopeFilter?.scopes.find(s => s.collection === 'days');
  if (!daysScope || daysScope.include.length !== 1) return undefined;
  const sectionIndex = Number(daysScope.include[0]);
  return ctx.dayInfos.find(d => d.section.index === sectionIndex);
}

// ---- Lego context: scopedToParent --------------------------------------------
//
// A nested repeat/table can scope its collection to the parent's context
// ("only categories of this day", "only elements of this scene", ...). Every
// rule reduces to the same primitive: which SCENES does the parent item stand
// for. crew has no scene association — it stays global.

/** Scene ids a RuleViolation flags (sceneIds with sceneId fallback). */
export function flaggedIdsOf(v: RuleViolation): string[] {
  return v.sceneIds || (v.sceneId ? [v.sceneId] : []);
}

/** A `categories` repeat item (typed-parent shape). Label is display-only —
 *  classify on the membership shape so a category without one still resolves. */
function isCategoryItem(item: ReportCollectionItem | undefined): boolean {
  const any = item as any;
  return !!any && typeof any.key === 'string' && Array.isArray(any.items);
}

export function parentScenesOf(ctx: ReportCtx, parentItem: ReportCollectionItem | undefined): ReportSceneInfo[] {
  if (!parentItem) return [];
  const any = parentItem as any;
  if (any.scene) return [parentItem as ReportSceneInfo];                       // scene (or a scenes-of-* item)
  if (typeof any.section?.index === 'number') {                                 // day
    return ctx.sceneInfos.filter(si => si.sectionIndex === any.section.index);
  }
  if (Array.isArray(any.violations)) {                                          // violation type → its flagged scenes
    const ids = new Set<string>();
    for (const v of any.violations as RuleViolation[]) for (const id of flaggedIdsOf(v)) ids.add(id);
    return ctx.sceneInfos.filter(si => ids.has(si.scene.id));
  }
  if (isCategoryItem(parentItem)) {                                             // category
    return ctx.sceneInfos.filter(si => ctx.sceneFieldItems(si.scene, any.key).length > 0);
  }
  if (typeof any.roleKey === 'string') {                                        // crew member (position → categories)
    const role = (ctx.project.crewRoles || []).find(r => r.key === any.roleKey);
    const cats = role ? resolveRoleCategories(role) : [];
    if (cats.length === 0) return [];
    return ctx.sceneInfos.filter(si => cats.some(cat => ctx.sceneFieldItems(si.scene, cat).length > 0));
  }
  if (typeof any.id !== 'undefined' && typeof any.name !== 'undefined') {       // element / cast member
    const cat = any.category || 'props';
    const match = elementMatchId(any, cat).toLowerCase();
    return ctx.sceneInfos.filter(si => ctx.sceneFieldItems(si.scene, cat).some(v => v.toLowerCase() === match));
  }
  return [];
}

/** All element category keys (built-in + custom, minus hidden). */
function allCategoryKeysOf(project: Project): string[] {
  const hidden = new Set(project.hiddenCategories || []);
  const keys = ELEMENT_CATEGORIES.map(c => c.key);
  for (const c of project.customCategories || []) if (!keys.includes(c.key)) keys.push(c.key);
  return keys.filter(k => !hidden.has(k));
}

/** Elements attached to a single scene — optionally limited to one category. */
function elementsOfSceneFor(ctx: ReportCtx, scene: Scene, category?: string): ReportElementInfo[] {
  const keys = category ? [category] : allCategoryKeysOf(ctx.project);
  const out: ReportElementInfo[] = [];
  for (const key of keys) {
    const items = ctx.sceneFieldItems(scene, key);
    if (items.length === 0) continue;
    for (const e of getElementsFor(ctx, key)) {
      const match = elementMatchId(e, key).toLowerCase();
      if (items.some(v => v.toLowerCase() === match) && !out.some(x => x.id === e.id && x.category === key)) out.push(e);
    }
  }
  return out;
}

export interface ReportCtx {
  project: Project;
  version: ScheduleVersion;
  /** Active calendar plan — production window + day statuses/events
   *  (item 66: calendar data is versioned independently of the schedule). */
  calendarVersion: CalendarVersion;
  sceneInfos: ReportSceneInfo[];
  /** ONE placement map (scene → dated section) shared by element counts and
   *  scoped lookups — scenes in undated sections are unscheduled. */
  scenePlacement: ScenePlacement;
  dayInfos: ReportDayInfo[];
  categoryInfos: ReportCategoryInfo[];
  dayTypeInfos: ReportDayTypeInfo[];
  castNames: Map<string, string>;
  elementsCache: Map<string, ReportElementInfo[]>;
  crewItems: ReportCrewItem[];
  locationInfos: ReportLocationInfo[];
  locationTypeInfos: ReportLocationTypeInfo[];
  totals: ReportProductionTotals;
  sectionViolations: Map<number, RuleViolation[]>;
  sceneViolations: Map<string, RuleViolation[]>;
  totalViolations: number;
  sceneFieldItems: (scene: Scene, category: string) => string[];
  /** Canonical computed rows by raw row id (call times, daybreak halves,
   *  elapsed captions) — for static note/break/daybreak rendering. */
  computedByRowId: Map<string, ComputedRow>;
  /** The project's budget read model (roadmap 334), computed ONCE here from
   *  `computeBudget` — budget report blocks/fields never do budget arithmetic. */
  budget?: BudgetModel;
  /** Lazy read of another budget version for the comparison block (phase 4) —
   *  memoized per context; read-only, never changes the active version. */
  budgetForVersion?: (versionId: string) => BudgetModel | undefined;
  /** The cost read model (roadmap 334 phase 2), computed ONCE from
   *  `computeCostReport` — cost report collections/fields read these numbers. */
  costReport?: CostReportModel;
  /** Overtime per production day (phase 3) — computed ONCE from the engine. */
  overtimeByDay?: Map<number, OvertimeDayResult>;
  /** Historical reported days (RM-361 Wave 5). When absent, the canonical
   *  resolver builds them lazily ONCE per context from captured report data. */
  reportedDays?: ReportedDay[];
}

/** Per-context lazy cache for the default reported-day read model. */
const reportedDaysCache = new WeakMap<ReportCtx, ReportedDay[]>();

/** Historical reported days for this context: explicit `ctx.reportedDays`
 *  (e.g. scoped from a design) or one lazy `buildReportedDays(project)` read.
 *  Never resolves live schedule/crew data. */
export function reportedDaysOf(ctx: ReportCtx): ReportedDay[] {
  if (ctx.reportedDays) return ctx.reportedDays;
  let cached = reportedDaysCache.get(ctx);
  if (!cached) {
    cached = buildReportedDays(ctx.project);
    reportedDaysCache.set(ctx, cached);
  }
  return cached;
}

function reportedDayItemOf(item: any): ReportedDay | undefined {
  return item && item.report && Array.isArray(item.rows) && typeof item.date === 'string'
    ? item as ReportedDay
    : undefined;
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Cost Report scope carried by a print design (roadmap 407): the budgetTable
 *  block's `costAsOf`/`costPeriod` define the printed report's as-of date and
 *  period so print/PDF context tokens and the table agree. */
export interface CostReportScope {
  asOf?: string;
  from?: string;
  to?: string;
}

function findCostScopeBlock(blocks: readonly ReportBlock[] | undefined): ReportBlock | undefined {
  if (!blocks) return undefined;
  for (const block of blocks) {
    if (
      block.type === 'budgetTable' && block.budgetMode === 'costReport'
      && (block.costAsOf || block.costPeriod?.from || block.costPeriod?.to)
    ) return block;
    const child = findCostScopeBlock(block.children);
    if (child) return child;
  }
  return undefined;
}

/** Extract the printed Cost Report as-of/period from a design's costReport
 *  budgetTable block (top-level/header/footer/nested). Undefined = defaults. */
export function costReportScopeFromDesign(design: ReportDesign | null | undefined): CostReportScope | undefined {
  if (!design) return undefined;
  const block = findCostScopeBlock(design.blocks)
    ?? findCostScopeBlock(design.header)
    ?? findCostScopeBlock(design.footer);
  if (!block) return undefined;
  const scope: CostReportScope = {
    ...(block.costAsOf ? { asOf: block.costAsOf } : {}),
    ...(block.costPeriod?.from ? { from: block.costPeriod.from } : {}),
    ...(block.costPeriod?.to ? { to: block.costPeriod.to } : {}),
  };
  return scope.asOf || scope.from || scope.to ? scope : undefined;
}

export function buildReportCtx(
  project: Project,
  version: ScheduleVersion,
  calendarVersion: CalendarVersion,
  daybreak: ReportDaybreakData,
  budgetFilter?: BudgetFilter,
  costScope?: CostReportScope,
  reportedDays?: ReportedDay[],
): ReportCtx {
  const { sections, computedRows } = daybreak;

  const sectionIndexByRowId = new Map<string, number>();
  for (const s of sections) {
    for (const r of s.rows) sectionIndexByRowId.set(r.id, s.index);
  }
  const sectionsByIndex = new Map<number, SectionInfo>();
  for (const s of sections) sectionsByIndex.set(s.index, s);

  // Placement map for the Element Breakdown parity rule: a scene is placed
  // only when its row maps to a section with a date.
  const sceneToSection = new Map<string, number>();
  for (const s of sections) {
    for (const r of s.rows) {
      if (r.type === 'SCENE' && r.sceneId) sceneToSection.set(r.sceneId, s.index);
    }
  }
  const scenePlacement: ScenePlacement = {
    sceneToSection,
    hasSectionDate: (index) => !!sectionsByIndex.get(index)?.date,
  };

  // stripboard order → per-scene computed info (callTime = computed, not raw)
  const sceneInfos: ReportSceneInfo[] = [];
  for (const cr of computedRows) {
    if (cr.type !== 'SCENE' || !cr.sceneId) continue;
    const sectionIndex = sectionIndexByRowId.get(cr.id);
    const section = sectionIndex !== undefined ? sectionsByIndex.get(sectionIndex) : undefined;
    if (!section) continue; // trailing content after the last daybreak — skipped
    const scene = project.scenes.find(s => s.id === cr.sceneId);
    if (!scene) continue;
    sceneInfos.push({
      scene,
      row: cr,
      sectionIndex,
      chronoDay: section.chronoDay,
      date: section.date,
      callTime: cr.computedCallTime,
      durationMin: cr.estimatedDuration || 0,
      sheetNumber: project.scenes.findIndex(s => s.id === scene.id) + 1,
    });
  }

  const computedByRowId = new Map<string, ComputedRow>();
  for (const cr of computedRows) computedByRowId.set(cr.id, cr);

  // production days — base call = the daybreak ABOVE the section
  const dayInfos: ReportDayInfo[] = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.isPinned) continue;
    const sceneNums = s.rows
      .filter(r => r.type === 'SCENE' && r.sceneId)
      .map(r => project.scenes.find(sc => sc.id === r.sceneId)?.sceneNumber)
      .filter(Boolean) as string[];
    const gov = sections[i - 1]?.daybreakRow;
    const sceneLocations: string[] = [];
    const breaks: { label: string; time: string; include: boolean }[] = [];
    const notes: { text: string; time: string; include: boolean }[] = [];
    const includeBreaks = gov?.daybreakMeta?.includeBreaks;
    const includeNotes = gov?.daybreakMeta?.includeNotes;
    for (const r of s.rows) {
      if (r.type === 'BREAK') {
        breaks.push({ label: r.breakLabel || 'Break', time: computedByRowId.get(r.id)?.computedCallTime || '', include: !includeBreaks || includeBreaks.includes(r.id) });
      } else if (r.type === 'NOTE') {
        notes.push({ text: r.noteText || '', time: computedByRowId.get(r.id)?.computedCallTime || '', include: !includeNotes || includeNotes.includes(r.id) });
      } else if (r.type === 'SCENE' && r.sceneId) {
        const loc = project.scenes.find(sc => sc.id === r.sceneId)?.location?.trim();
        if (loc && !sceneLocations.includes(loc)) sceneLocations.push(loc);
      }
    }
    dayInfos.push({
      section: s,
      chronoDay: s.chronoDay,
      date: s.date,
      callTime: sectionCallTime(sections, i),
      endTime: s.sums.endTime,
      totalPages: s.sums.pages,
      shootMin: s.sums.shoot,
      breakMin: s.sums.break,
      label: s.label,
      sceneCount: sceneNums.length,
      firstScene: sceneNums[0] || '',
      lastScene: sceneNums[sceneNums.length - 1] || '',
      governingRowId: gov?.id,
      productionDayId: productionDayIdOfMeta(gov?.daybreakMeta),
      locationId: gov?.daybreakMeta?.locationId,
      locationIds: gov?.daybreakMeta?.locationIds,
      sceneLocations,
      note: gov?.daybreakMeta?.note,
      weatherOverride: gov?.daybreakMeta?.weatherOverride,
      crewIds: gov?.daybreakMeta?.crewIds,
      crewCalls: gov?.daybreakMeta?.crewCalls,
      crewSlots: gov?.daybreakMeta?.crewSlots,
      excludedCrewDepts: gov?.daybreakMeta?.excludedCrewDepts,
      departmentPrecalls: gov?.daybreakMeta?.departmentPrecalls,
      reportToId: gov?.daybreakMeta?.reportToId,
      departmentReportTo: gov?.daybreakMeta?.departmentReportTo,
      elementCalls: gov?.daybreakMeta?.elementCalls,
      extraElements: gov?.daybreakMeta?.extraElements,
      overtime: gov?.daybreakMeta?.overtime,
      breaks,
      notes,
    });
  }

  // Phase 3 — ONE overtime model per production day. Crew comes from the same
  // canonical slot groups as `crewOfDay`; cast from the day's scenes.
  const overtimeByDay = new Map<number, OvertimeDayResult>();
  {
    const people = crewPeopleById(project);
    for (const day of dayInfos) {
      const meta: DayMeta = {
        crewSlots: day.crewSlots,
        excludedCrewDepts: day.excludedCrewDepts,
        departmentPrecalls: day.departmentPrecalls,
        reportToId: day.reportToId,
        departmentReportTo: day.departmentReportTo,
        crewIds: day.crewIds,
        crewCalls: day.crewCalls,
        overtime: day.overtime,
      };
      const groups = groupSlotsByDept(project, meta, slotsForDay(project, meta), day.callTime);
      const crew: { personId: string; name: string; roleKey: string; role: string; dept: string }[] = [];
      for (const group of groups) {
        if (group.excluded) continue;
        for (const slot of group.slots) {
          if (!slot.personId) continue;
          const entry = people.get(slot.personId);
          if (!entry) continue;
          crew.push({ personId: slot.personId, name: entry.person.name, roleKey: slot.role, role: roleLabelOf(project, slot.role), dept: group.dept });
        }
      }
      const castSeen = new Set<string>();
      const cast: { castId: string; name: string }[] = [];
      for (const si of sceneInfos) {
        if (si.sectionIndex !== day.section.index) continue;
        for (const raw of getFieldItems('cast', si.scene.cast)) {
          const id = raw.trim();
          if (!id || castSeen.has(id)) continue;
          castSeen.add(id);
          const member = project.castMembers.find(m => m.id === id);
          cast.push({ castId: id, name: member?.name || id });
        }
      }
      overtimeByDay.set(day.section.index, computeDayOvertime(project, {
        sectionIndex: day.section.index,
        chronoDay: day.chronoDay,
        date: day.date,
        callTime: day.callTime,
        wrap: day.endTime,
        crew,
        cast,
        meta,
      }));
    }
  }

  // Day Type Breakdown rollup — one item per registry type. Work = the
  // production's shooting days (the default state, never stored); every other
  // type counts its statused days AND its card days (events count everywhere).
  const chronoByDate = new Map(dayInfos.map(d => [d.date, d.chronoDay]));
  const dayEntriesOf = (dates: string[]): { day: number; iso: string }[] =>
    dates.map(iso => ({ iso, day: chronoByDate.get(iso) ?? -1 }));
  const nonShootByDate = new Map<string, NonShootDate>((calendarVersion.nonShootDates || []).map(n => [n.date, n]));
  const dayTypeInfos: ReportDayTypeInfo[] = [];
  for (const t of getDayTypes(project)) {
    let days: string[];
    if (t.key === 'work') {
      days = dayInfos.map(d => d.date);
    } else {
      days = [];
      for (const [date, entry] of nonShootByDate) {
        if (entry.status === t.key || getStatusesWithLists(entry).includes(t.key)) days.push(date);
      }
      days.sort();
    }
    dayTypeInfos.push({
      key: t.key,
      label: t.label,
      color: t.color,
      code: codeForType(project.dayTypes, t.key),
      dayCount: days.length,
      days,
      dayEntries: dayEntriesOf(days),
    });
  }

  const castNames = new Map<string, string>();
  for (const m of project.castMembers || []) castNames.set(m.id, m.name);

  // element categories — built-in + custom, minus app-hidden. Counts are
  // scene-based (same fields the stripboard/DOOD read), elements via the
  // canonical stored∪scene-derived merge. Empty categories are NOT dropped
  // here — per-block skipEmptyCategories decides that at resolve time.
  const hidden = new Set(project.hiddenCategories || []);
  const categoryInfos: ReportCategoryInfo[] = [];
  const seenCategoryKeys = new Set<string>();
  for (const c of ELEMENT_CATEGORIES) {
    if (!hidden.has(c.key) && !seenCategoryKeys.has(c.key)) {
      seenCategoryKeys.add(c.key);
      categoryInfos.push({
        key: c.key,
        label: getLabel(c.key, c.label, project.categoryLabels),
        elementCount: 0, sceneCount: 0, occurrences: 0, items: [],
      });
    }
  }
  for (const c of project.customCategories || []) {
    if (!hidden.has(c.key) && !seenCategoryKeys.has(c.key)) {
      seenCategoryKeys.add(c.key);
      categoryInfos.push({ key: c.key, label: c.label, elementCount: 0, sceneCount: 0, occurrences: 0, items: [] });
    }
  }
  for (const info of categoryInfos) {
    const elements = loadCategoryElements(project, info.key);
    info.elementCount = elements.length;
    info.items = elements.map(e => boardLabel(boardIdOf(e, info.key), info.key === 'cast' ? (castNames.get(e.id) || e.name || e.id) : (e.name || e.id)));
    for (const si of sceneInfos) {
      const items = getFieldItems(info.key, String((si.scene as any)[info.key] ?? ''), project.customCategories);
      if (items.length > 0) info.sceneCount++;
      info.occurrences += items.length;
    }
  }

  const crewItems: ReportCrewItem[] = [];
  for (const role of project.crewRoles || []) {
    const people: CrewPerson[] = project.crew?.[role.key] || [];
    for (const p of people) {
      crewItems.push({
        roleKey: role.key,
        id: p.id,
        role: role.label,
        name: p.name,
        phone: p.phone,
        email: p.email,
        linkedElements: linkedElementLabelsForPerson(project, p.id) || undefined,
        linkedCrew: linkedCrewNamesForPerson(project, p.id) || undefined,
      });
    }
  }

  // locations DB — flat list + per-type rollup. Types come from the project's
  // locationTypes (label-based, like crew roles).
  const locationTypes = project.locationTypes || [];
  const locationInfos: ReportLocationInfo[] = (project.locations || []).map(l => ({
    id: l.id,
    name: l.name,
    type: l.type,
    typeLabel: typeLabelOf(l, locationTypes),
    address: l.address,
    place: l.place,
    lat: l.lat,
    lng: l.lng,
    contactName: l.contactName,
    phone: l.phone,
    email: l.email,
    notes: l.notes,
  }));
  const locationTypeInfos: ReportLocationTypeInfo[] = locationTypes.map(t => ({
    key: t.key,
    label: t.label,
    count: 0,
  }));
  for (const info of locationTypeInfos) {
    info.count = locationInfos.filter(l => l.type === info.key).length;
  }

  const totals: ReportProductionTotals = {
    shootDays: dayInfos.length,
    shootMin: dayInfos.reduce((sum, d) => sum + d.shootMin, 0),
    breakMin: dayInfos.reduce((sum, d) => sum + d.breakMin, 0),
    pages: dayInfos.reduce((sum, d) => sum + d.totalPages, 0),
    scenes: sceneInfos.length,
    firstDay: dayInfos[0]?.date || calendarVersion.productionStart || todayIso(),
    lastDay: dayInfos[dayInfos.length - 1]?.date || calendarVersion.productionStart || todayIso(),
  };

  const { sectionViolations, sceneViolations, totalViolations } = computeViolationIndex(project, sections);
  // ONE budget computation per report context (`computeBudget` is pure); the
  // cost model reuses it instead of re-deriving the chart. A print budget
  // scope rebuilds the model filtered, so every budget block agrees on totals.
  const budget = computeBudget(project, budgetFilter ? { filter: budgetFilter } : undefined) ?? undefined;
  // Comparison mode may read any two versions; memoise each distinct version
  // in this context so a block never re-runs the engine per render.
  const budgetByVersion = new Map<string, BudgetModel | undefined>();
  if (budget) budgetByVersion.set(budget.version.id, budget);
  const budgetForVersion = (versionId: string): BudgetModel | undefined => {
    if (budgetByVersion.has(versionId)) return budgetByVersion.get(versionId);
    const exists = !!project.budget?.versions.some(v => v.id === versionId);
    // Guard the engine's active-version fallback: a missing compare id must
    // render a hint, never a silent self-comparison.
    const model = exists ? computeBudget(project, { versionId, ...(budgetFilter ? { filter: budgetFilter } : {}) }) ?? undefined : undefined;
    budgetByVersion.set(versionId, model);
    return model;
  };

  return {
    project,
    version,
    calendarVersion,
    sceneInfos,
    scenePlacement,
    dayInfos,
    categoryInfos,
    dayTypeInfos,
    castNames,
    elementsCache: new Map(),
    crewItems,
    locationInfos,
    locationTypeInfos,
    totals,
    sectionViolations,
    sceneViolations,
    totalViolations,
    sceneFieldItems: (scene, category) => getFieldItems(category, String((scene as any)[category] ?? ''), project.customCategories),
    computedByRowId,
    budget,
    budgetForVersion,
    // ONE cost computation, reused by every cost report block/field. A printed
    // design's as-of/period scope feeds the same options as the Cost Report tab.
    costReport: computeCostReport(project, {
      budget: budget ?? null,
      ...(costScope?.asOf ? { asOf: costScope.asOf } : {}),
      ...(costScope?.from ? { from: costScope.from } : {}),
      ...(costScope?.to ? { to: costScope.to } : {}),
    }) ?? undefined,
    // ONE overtime computation per day, reused by the crew/day/department fields.
    overtimeByDay,
    ...(reportedDays ? { reportedDays } : {}),
  };
}

export function getElementsFor(ctx: ReportCtx, category: string): ReportElementInfo[] {
  let out = ctx.elementsCache.get(category);
  if (!out) {
    out = buildElementsFor(ctx, category);
    ctx.elementsCache.set(category, out);
  }
  return out;
}

/** Canonical report order for an element collection (roadmap 305): every
 *  category sorts by its Board ID (numeric) — cast's id, `boardId` otherwise —
 *  with ties by name (numeric-aware) and unnumbered elements last. Shared by
 *  every surface that iterates elements (tables, repeats);
 *  `EntityDropdown`/pickers keep their own order. */
export function sortReportElements<T extends { id: string; name: string; boardId?: string }>(elements: T[], category: string): T[] {
  return [...elements].sort((a, b) => {
    const ab = boardIdOf(a, category);
    const bb = boardIdOf(b, category);
    const byBoard = (ab ? 0 : 1) - (bb ? 0 : 1) || (ab && bb ? compareBoardIds(ab, bb) : 0);
    if (byBoard !== 0) return byBoard;
    return naturalSortSceneStrings(a.name || a.id || '', b.name || b.id || '');
  });
}

function buildElementsFor(ctx: ReportCtx, category: string): ReportElementInfo[] {
  const { project } = ctx;
  const elements = sortReportElements(loadCategoryElements(project, category), category);
  const { totals, typeDayDates } = computeElementStats(ctx, category, elements);
  const matchId = (e: { id: string; name: string }) => elementMatchId(e, category);
  const chronoByDate = new Map(ctx.dayInfos.map(d => [d.date, d.chronoDay]));
  const toDayEntries = (list: string[]) => list
    .map(iso => ({ iso, day: chronoByDate.get(iso) ?? 0 }))
    .filter(e => e.day > 0);
  // Custom-type dates keep non-production (statused) days — `day: -1` renders
  // them as bare dates in the day-list fields (formatDayList).
  const toTypeDayEntries = (list: string[]) => list
    .map(iso => ({ iso, day: chronoByDate.get(iso) ?? -1 }));
  const out: ReportElementInfo[] = [];
  for (const e of elements) {
    const matchLower = matchId(e).toLowerCase();
    const matchingScenes = project.scenes.filter(scene =>
      ctx.sceneFieldItems(scene, category).some(v => v.toLowerCase() === matchLower)
    );
    // ONE placement rule (Element Breakdown parity): placed = mapped to a
    // DATED section; undated sections and off-board scenes are unscheduled.
    const placementStats = summarizeElementPlacement(matchingScenes.map(scene => scene.id), ctx.scenePlacement);
    const scheduledIds = new Set(matchingScenes
      .filter(scene => scenePlacementOf(ctx.scenePlacement, scene.id).placed)
      .map(scene => scene.id));
    const scenesOf = ctx.sceneInfos.filter(si =>
      scheduledIds.has(si.scene.id)
      && ctx.sceneFieldItems(si.scene, category).some(v => v.toLowerCase() === matchLower)
    );
    const unscheduledSceneCount = placementStats.unscheduledCount;
    const shootDayCount = placementStats.shootDayCount;
    const key = matchId(e);
    const t = totals.get(key);
    const typeDayLists: Record<string, { day: number; iso: string }[]> = {};
    for (const [k, dates] of Object.entries(typeDayDates.get(key) || {})) {
      typeDayLists[k] = toTypeDayEntries(dates);
    }
    const cast = category === 'cast' ? (e as CastMember) : undefined;
    out.push({
      id: e.id,
      name: category === 'cast' ? ctx.castNames.get(e.id) || e.id : e.name,
      category,
      ...(cast ? { rateCents: cast.rateCents, rateUnit: cast.rateUnit, guaranteeHours: cast.guaranteeHours } : {}),
      boardId: boardIdOf(e, category),
      sceneCount: scenesOf.length,
      attachedScenes: scenesOf.map(si => si.scene.sceneNumber).join(', '),
      sceneIds: scenesOf.map(si => si.scene.id),
      totalPages: scenesOf.reduce((sum, si) => sum + (si.scene.pageCountDecimal || 0), 0),
      unscheduledSceneCount,
      shootDayCount,
      workDayList: toDayEntries(t?.workDayList || []),
      holdDayList: toDayEntries(t?.holdDayList || []),
      travelDayList: toDayEntries(t?.travelDayList || []),
      workDays: t?.workDays ?? 0,
      holdDays: t?.holdDays ?? 0,
      travelDays: t?.travelDays ?? 0,
      startDate: t?.startDate ?? null,
      finishDate: t?.finishDate ?? null,
      typeDayLists,
      linkedCrew: linkedCrewNamesForElement(project, category, key) || undefined,
      details: category === 'cast' ? castDetailsOf(e as CastDetails) : undefined,
    });
  }
  return out;
}

function computeElementStats(
  ctx: ReportCtx,
  category: string,
  elements: { id: string; name: string }[],
): { totals: Map<string, DoodTotals>; typeDayDates: Map<string, Record<string, string[]>> } {
  const isCast = category === 'cast';
  const matchKey = (e: { id: string; name: string }) => elementMatchId(e, category);
  const idToName = new Map<string, string>();
  for (const e of elements) idToName.set(matchKey(e).toLowerCase(), e.name);
  const typeCodes = new Map<string, string>();
  for (const t of getDayTypes(ctx.project)) typeCodes.set(t.key, codeForType(ctx.project.dayTypes, t.key));
  const { totals } = deriveDood(
    ctx.project.scenes,
    ctx.version.rows,
    ctx.calendarVersion.productionStart || todayIso(),
    ctx.calendarVersion.nonShootDates || [],
    elements.map(matchKey),
    ctx.dayInfos.map(d => d.section.index),
    true,
    category,
    isCast ? ctx.castNames : undefined,
    isCast ? undefined : idToName,
    typeCodes,
    undefined,
    ctx.project.customCategories,
  );
  return { totals, typeDayDates: perElementTypeDayDates(ctx, category, elements, matchKey) };
}

/**
 * Per-element day-type attachment dates — the events model (status OR card
 * per `isElementMarked`, the same scan the Element Manager's day columns and
 * the element events manager use). Unlike deriveDood's card-on-production-day
 * cells, this covers statused (non-production) days too — a cast member on a
 * Travel status day gets that travel date. Keyed by element match key.
 */
function perElementTypeDayDates(
  ctx: ReportCtx,
  category: string,
  elements: { id: string; name: string }[],
  matchKey: (e: { id: string; name: string }) => string,
): Map<string, Record<string, string[]>> {
  const out = new Map<string, Record<string, string[]>>();
  const known = new Set(getDayTypes(ctx.project).map(t => t.key));
  for (const entry of ctx.calendarVersion.nonShootDates || []) {
    const active = new Set<string>();
    if (entry.status && known.has(entry.status)) active.add(entry.status);
    for (const k of getStatusesWithLists(entry)) if (known.has(k)) active.add(k);
    if (active.size === 0) continue;
    for (const e of elements) {
      const refKey = matchKey(e);
      for (const k of active) {
        if (isElementMarked(entry, k, category, refKey)) {
          let m = out.get(refKey);
          if (!m) { m = {}; out.set(refKey, m); }
          (m[k] = m[k] || []).push(entry.date);
        }
      }
    }
  }
  return out;
}

/** The element's day-state code for the call-sheet SWF column: status letter →
 *  a card type's letter (manager order) → `W` when it works that day. */
function elementDayCode(ctx: ReportCtx, day: ReportDayInfo | undefined, category: string, key: string): string {
  const entry = day?.date ? (ctx.calendarVersion.nonShootDates || []).find(n => n.date === day.date) : undefined;
  if (entry?.status) return codeForType(ctx.project.dayTypes, entry.status);
  for (const t of getDayTypes(ctx.project)) {
    if (isElementMarked(entry, t.key, category, key)) return codeForType(ctx.project.dayTypes, t.key);
  }
  return 'W';
}

export type ReportCollectionItem =
  | ReportSceneInfo
  | ReportDayInfo
  | ReportElementInfo
  | ReportElementCallItem
  | ReportDepartmentCallItem
  | ReportDepartmentInfo
  | ReportCategoryInfo
  | ReportCrewItem
  | ReportViolationTypeInfo
  | ReportLocationInfo
  | ReportLocationTypeInfo
  | ReportDayTypeInfo
  | ReportBudgetCategoryItem
  | ReportBudgetAccountItem
  | ComputedBudgetLine
  | CostRow
  | Expense
  | PurchaseOrder
  | ReportPayRow
  | ReportedDay
  | ReportedResource
  | ReportedBreak
  | ReportedDepartment
  | ReportedException;

/** The DAY item behind a repeat/table parent, when one is in scope — the same
 *  shape check the renderer uses for `aux.dayDate` (a day item carries a
 *  computed `section` with an index; scenes carry `sectionIndex`). */
function dayItemOf(item: unknown): ReportDayInfo | undefined {
  const day = item as ReportDayInfo | undefined;
  return day && typeof (day as any).section?.index === 'number' && typeof (day as any).date === 'string' ? day : undefined;
}

export function resolveCollection(
  ctx: ReportCtx,
  collection: ReportCollection | undefined,
  category: string | undefined,
  parentItem: any,
  parentCategory?: string,
): ReportCollectionItem[] {
  switch (collection) {
    case 'scenes': return ctx.sceneInfos;
    case 'days': return ctx.dayInfos;
    case 'dayTypes': return ctx.dayTypeInfos;
    case 'departments': {
      // Base collection (roadmap 220): the project's departments. Inside a day
      // repeat it narrows to THAT day's departments (same pool/order/exclusion
      // rules as the precalls block) so a day table never lists a department
      // that isn't working; the project list is the project-level database.
      const day = dayItemOf(parentItem);
      if (!day) return projectDepartmentItems(ctx.project);
      const meta: DayMeta = { crewSlots: day.crewSlots, excludedCrewDepts: day.excludedCrewDepts, departmentPrecalls: day.departmentPrecalls, reportToId: day.reportToId, departmentReportTo: day.departmentReportTo };
      return dayDepartments(ctx.project, meta, day.callTime)
        .filter(d => !d.excluded)
        .map(d => ({ key: d.dept, label: d.dept }));
    }
    case 'dayTypesOfElement': {
      // The day types THIS element has days in — derived from the parent
      // element's attachment dates (status OR card; never re-derived).
      const el = parentItem as ReportElementInfo | undefined;
      if (!el) return [];
      const byKey = ctx.dayTypeInfos.reduce<Record<string, ReportDayTypeInfo>>((m, i) => { m[i.key] = i; return m; }, {});
      const out: ReportDayTypeInfo[] = [];
      for (const [key, entries] of Object.entries(el.typeDayLists || {})) {
        if (entries.length === 0) continue;
        const def = byKey[key];
        out.push({
          key,
          label: def?.label || key,
          color: def?.color,
          code: def?.code || key,
          dayCount: entries.length,
          days: entries.map(e => e.iso),
          dayEntries: entries,
        });
      }
      return out;
    }
    case 'cast': return getElementsFor(ctx, 'cast');
    case 'elements': return getElementsFor(ctx, category || 'props');
    case 'categories': return ctx.categoryInfos;
    case 'crew': return ctx.crewItems;
    case 'crewOfDay': {
      const day = parentItem as ReportDayInfo | undefined;
      if (!day) return [];
      const meta: DayMeta = {
        crewSlots: day.crewSlots,
        excludedCrewDepts: day.excludedCrewDepts,
        departmentPrecalls: day.departmentPrecalls,
        reportToId: day.reportToId,
        departmentReportTo: day.departmentReportTo,
        crewIds: day.crewIds,
        crewCalls: day.crewCalls,
      };
      const groups = groupSlotsByDept(ctx.project, meta, slotsForDay(ctx.project, meta), day.callTime);
      const crewCallCtx = dayCallContext(ctx.project, meta, day.callTime, groups.map(g => g.dept));
      const byPerson = new Map(ctx.crewItems.map(c => [c.id, c]));
      const byId = crewPeopleById(ctx.project);
      const dayReportToId = reportToIdForDay(ctx.project, meta);
      const out: ReportCrewItem[] = [];
      const overtimeDay = ctx.overtimeByDay?.get(day.section.index);
      const otByPerson = new Map((overtimeDay?.crew || []).map(r => [r.id, r]));
      const dailyReport = findDailyReportForReportDay(ctx.project, day);
      for (const group of groups) {
        if (group.excluded) continue;
        for (const slot of group.slots) {
          if (!slot.personId) continue;
          const entry = byId.get(slot.personId);
          if (!entry) continue;
          const base = byPerson.get(slot.personId);
          const ot = otByPerson.get(slot.personId);
          const baselineCrew = dailyReport
            ? (dailyReport.baseline.crew.find(c => c.slotId === slot.id)
              || dailyReport.baseline.crew.find(c => c.personId === slot.personId && c.dept === group.dept))
            : undefined;
          const actual = dailyReport && baselineCrew ? resolveDailyReportCrew(dailyReport, baselineCrew) : null;
          out.push({
            rateCents: ot?.rateCents,
            rateUnit: ot?.rateUnit,
            crewHours: ot?.hours,
            otHours: ot?.otHours,
            otCostCents: ot?.otCostCents,
            dayCostCents: ot?.dayCostCents,
            roleKey: slot.role,
            id: slot.personId,
            slotId: slot.id,
            role: base?.role || slot.role,
            name: entry.person.name,
            phone: base?.phone ?? entry.person.phone,
            email: base?.email ?? entry.person.email,
            department: group.dept,
            dailyReportCall: actual?.callTime || undefined,
            dailyReportWrap: actual?.wrapTime || undefined,
            dailyReportBreak: actual?.lunch?.label || undefined,
            dailyReportSpan: actual?.spanLabel || undefined,
            linkedElements: base?.linkedElements,
            linkedCrew: base?.linkedCrew,
            // Slot override anchored on the department call (item 146).
            callTime: resolveSlotCall(slot, group.precall, day.callTime, crewCallCtx),
            // Item 156: slot → department → everyone default (location id → name).
            reportTo: locationLabelById(ctx.project, resolveSlotReportToId(slot, group.reportToId, dayReportToId)) || undefined,
          });
        }
      }
      return out;
    }
    case 'elementCallsOfDay': {
      const day = parentItem as ReportDayInfo | undefined;
      if (!day) return [];
      const settings = getCallTimeSettings(ctx.project);
      const sceneInfos = ctx.sceneInfos.filter(si => si.sectionIndex === day.section.index);
      const meta: DayMeta = { crewSlots: day.crewSlots, excludedCrewDepts: day.excludedCrewDepts, departmentPrecalls: day.departmentPrecalls, reportToId: day.reportToId, departmentReportTo: day.departmentReportTo };
      const callCtx = dayCallContext(ctx.project, meta, day.callTime);
      const seen = new Set<string>();
      const out: ReportElementCallItem[] = [];
      /** Dedupe key across the scene set AND the day's added elements. */
      const elementKeyOf = (cat: string, key: string) => `${cat}\u0000${cat === 'cast' ? key : key.toLowerCase()}`;
      const categories = ['cast', ...allCategoryKeysOf(ctx.project).filter(k => k !== 'cast')];
      for (const cat of categories) {
        const stageKeys = settings.categoryStages[cat] || [];
        if (stageKeys.length === 0) continue;
        for (const si of sceneInfos) {
          for (const raw of ctx.sceneFieldItems(si.scene, cat)) {
            const match = raw.trim().toLowerCase();
            if (!match) continue;
            const el = getElementsFor(ctx, cat).find(e => elementMatchId(e, cat).toLowerCase() === match);
            if (!el) continue;
            const key = elementMatchId(el, cat);
            if (seen.has(elementKeyOf(cat, key))) continue;
            seen.add(elementKeyOf(cat, key));
            const overrides = day.elementCalls?.[cat]?.[key];
            out.push({
              id: key,
              name: el.name,
              category: cat,
              boardId: boardIdOf(el, cat) || undefined,
              code: elementDayCode(ctx, day, cat, key),
              firstScene: si.scene.sceneNumber,
              callTimes: computeElementCallChain(settings.stages, stageKeys, si.callTime, overrides, callCtx),
              details: cat === 'cast' ? el.details : undefined,
            });
          }
        }
        // Item 164 — elements added to the day with no scheduled scene. Their
        // call chain anchors on the day's base call (the daybreak above it).
        for (const raw of day.extraElements?.[cat] || []) {
          const typed = (raw || '').trim().toLowerCase();
          if (!typed) continue;
          const el = getElementsFor(ctx, cat).find(e => elementMatchId(e, cat).toLowerCase() === typed);
          if (!el) continue;
          const key = elementMatchId(el, cat);
          if (seen.has(elementKeyOf(cat, key))) continue;
          seen.add(elementKeyOf(cat, key));
          const overrides = day.elementCalls?.[cat]?.[key];
          out.push({
            id: key,
            name: el.name,
            category: cat,
            boardId: boardIdOf(el, cat) || undefined,
            code: elementDayCode(ctx, day, cat, key),
            firstScene: '',
            callTimes: computeElementCallChain(settings.stages, stageKeys, day.callTime, overrides, callCtx),
            details: cat === 'cast' ? el.details : undefined,
          });
        }
      }
      return out;
    }
    case 'departmentCallsOfDay': {
      const day = parentItem as ReportDayInfo | undefined;
      if (!day) return [];
      // ONE department pool (dayCrew.dayDepartments). The generic collection's
      // semantics stay as before: departments with a person on the day plus
      // every pre-call-bearing department; `callTime` is blank when no pre-call
      // exists (day-excluded departments drop out). The precalls GRID block's
      // All mode fills the general call itself (reportGrids).
      const crew = resolveCollection(ctx, 'crewOfDay', undefined, day, undefined) as ReportCrewItem[];
      const crewDepts = new Set(crew.map(c => c.department || departmentOfRole(ctx.project, c.roleKey)).filter(Boolean));
      const meta: DayMeta = { crewSlots: day.crewSlots, excludedCrewDepts: day.excludedCrewDepts, departmentPrecalls: day.departmentPrecalls, reportToId: day.reportToId, departmentReportTo: day.departmentReportTo };
      const overtimeDay = ctx.overtimeByDay?.get(day.section.index);
      return dayDepartments(ctx.project, meta, day.callTime)
        .filter(d => !d.excluded && (crewDepts.has(d.dept) || d.precall))
        .map(d => {
          const ot = overtimeDay?.departments.find(row => row.department === d.dept);
          return { key: d.dept, label: d.dept, callTime: (d.precall && d.deptCall) || undefined, otHours: ot?.otHours, otCostCents: ot?.otCostCents };
        });
    }
    case 'locationsOfDay': {
      const day = parentItem as ReportDayInfo | undefined;
      if (!day) return [];
      const out: ReportLocationInfo[] = [];
      const push = (id?: string) => {
        if (!id) return;
        const loc = ctx.locationInfos.find(l => l.id === id);
        if (loc && !out.some(x => x.id === loc.id)) out.push(loc);
      };
      push(day.locationId);
      for (const id of day.locationIds || []) push(id);
      for (const name of day.sceneLocations || []) {
        const key = name.trim().toLowerCase();
        if (!key) continue;
        const hit = ctx.locationInfos.find(l => (l.name || '').trim().toLowerCase() === key || (l.address || '').trim().toLowerCase() === key);
        if (hit && !out.some(x => x.id === hit.id)) out.push(hit);
      }
      return out;
    }
    case 'locations': {
      // Type filter (block.category) — "only the unit bases" etc. 'props' is
      // the CollectionMenu's display default for "all types", never a real
      // location type key, so it must not filter.
      const list = ctx.locationInfos;
      return category && category !== 'props' ? list.filter(l => l.type === category) : list;
    }
    case 'locationTypes': return ctx.locationTypeInfos;
    case 'locationsOfType': {
      const type = parentItem as ReportLocationTypeInfo | undefined;
      if (!type) return [];
      return ctx.locationInfos.filter(l => l.type === type.key);
    }
    case 'scenesOfDay': {
      const day = parentItem as ReportDayInfo | undefined;
      if (!day) return [];
      return ctx.sceneInfos.filter(si => si.sectionIndex === day.section.index);
    }
    case 'scenesOfElement': {
      const el = parentItem as ReportElementInfo | undefined;
      const cat = parentCategory || el?.category || 'props';
      if (!el) return [];
      const match = elementMatchId(el, cat).toLowerCase();
      return ctx.sceneInfos.filter(si =>
        ctx.sceneFieldItems(si.scene, cat).some(v => v.toLowerCase() === match)
      );
    }
    case 'scenesOfCast': {
      const member = parentItem as ReportElementInfo | undefined;
      if (!member) return [];
      const match = member.id.toLowerCase();
      return ctx.sceneInfos.filter(si =>
        ctx.sceneFieldItems(si.scene, 'cast').some(v => v.toLowerCase() === match)
      );
    }
    case 'daysOfCast': {
      const member = parentItem as ReportElementInfo | undefined;
      if (!member) return [];
      const match = member.id.toLowerCase();
      const dayIdx = new Set(
        ctx.sceneInfos
          .filter(si => ctx.sceneFieldItems(si.scene, 'cast').some(v => v.toLowerCase() === match))
          .map(si => si.sectionIndex),
      );
      return ctx.dayInfos.filter(d => dayIdx.has(d.section.index));
    }
    case 'elementsOfCategory': {
      const cat = parentItem as ReportCategoryInfo | undefined;
      if (!cat) return [];
      return getElementsFor(ctx, cat.key);
    }
    case 'elementsOfScene': {
      const scene = (parentItem as ReportSceneInfo | undefined)?.scene;
      if (!scene) return [];
      return elementsOfSceneFor(ctx, scene, category);
    }
    case 'violationTypes': {
      // One item per rule type, in first-appearance (section) order.
      const byType = new Map<string, ReportViolationTypeInfo>();
      for (const d of ctx.dayInfos) {
        const list = ctx.sectionViolations.get(d.section.index);
        if (!list) continue;
        for (const v of list) {
          let info = byType.get(v.ruleType);
          if (!info) {
            info = { type: v.ruleType, label: violationTypeLabel(v.ruleType), count: 0, messages: [], violations: [] };
            byType.set(v.ruleType, info);
          }
          info.count++;
          info.messages.push(v.message);
          info.violations.push(v);
        }
      }
      return Array.from(byType.values());
    }
    case 'budgetCategories': {
      const model = ctx.budget;
      if (!model) return [];
      return model.categories.map(totals => ({ category: totals.category, totals }));
    }
    case 'budgetAccounts': {
      const model = ctx.budget;
      if (!model) return [];
      return model.categories.flatMap(c => c.accounts.map(totals => ({
        category: totals.category,
        account: totals.account,
        totals,
      })));
    }
    case 'budgetLines': return ctx.budget ? flatBudgetLines(ctx.budget) : [];
    case 'budgetLinesOfAccount': {
      const account = parentItem as ReportBudgetAccountItem | undefined;
      return account?.totals?.lines ?? [];
    }
    case 'costReport': return ctx.costReport ? flatCostRows(ctx.costReport) : [];
    case 'expenses': return ctx.project.expenses || [];
    case 'expensesOfDay': {
      const day = dayItemOf(parentItem);
      if (!day) return [];
      return expensesForDay(ctx.project, { date: day.date, chronoDay: day.chronoDay });
    }
    case 'purchaseOrders': return ctx.project.purchaseOrders || [];
    case 'reportedDays': return reportedDaysOf(ctx);
    case 'reportedCrew': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedCrewOf(day) : [];
    }
    case 'reportedCast': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedCastOf(day) : [];
    }
    case 'reportedResources': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedResourcesOf(day) : [];
    }
    case 'reportedBreaks': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedBreaksOf(day) : [];
    }
    case 'reportedDepartments': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedDepartmentsOf(day) : [];
    }
    case 'reportedExceptions': {
      const day = reportedDayItemOf(parentItem);
      return day ? reportedExceptionsOf(day) : [];
    }
    default: return [];
  }
}

/**
 * Dangling crew-link warnings for one report day (roadmap 11): crew working the
 * day whose linked target (another crew person or an element) isn't on the day.
 * Shared by the `dayWarnings` report field and the Day Manager crew section.
 */
export function crewLinkWarningsForReportDay(ctx: ReportCtx, day: ReportDayInfo): CrewLinkWarning[] {
  const crew = resolveCollection(ctx, 'crewOfDay', undefined, day, undefined) as ReportCrewItem[];
  const dayCrewIds = new Set(crew.map(c => c.id));
  const present = new Set<string>();
  for (const si of ctx.sceneInfos.filter(s => s.sectionIndex === day.section.index)) {
    for (const cat of allCategoryKeysOf(ctx.project)) {
      for (const v of ctx.sceneFieldItems(si.scene, cat)) present.add(`${cat}|${v.toLowerCase()}`);
    }
  }
  const byId = crewNameMap(ctx.project);
  return crewLinkWarnings({
    links: ctx.project.links,
    dayCrewIds,
    crewName: id => byId.get(id),
    targetLabel: link => targetLabelForLink(ctx.project, link),
    isElementOnDay: (cat, key) => present.has(`${cat}|${key.toLowerCase()}`),
    peopleInDept: dept => crewIdsForDepartment(ctx.project, dept),
    elementLabel: (cat, key) => elementLabelForLink(ctx.project, { id: '', personId: '', category: cat, elementKey: key }),
  });
}

/**
 * Block-aware collection resolution: applies the block's own filters for the
 * 'categories' collection (skip-empty — on unless explicitly off — and the
 * excluded list), plus the Lego scoping rule (scopedToParent — on unless
 * explicitly off): the collection is reduced to items that live in EVERY
 * rule-bearing ancestor's scenes (intersection — "this person's scenes on
 * this day"). Crew ancestors are rule-bearing through their position→category
 * mapping (roadmap 11). Every renderer resolves through here so the designer,
 * preview and page expansion all agree.
 */
/**
 * "Skip empty" registry — which repeat/table collections can skip items that
 * have no children (typed-parent rollups: categories → elementCount,
 * locationTypes → count). Default is ON (`skipEmptyCategories !== false`),
 * per-block opt-out via the block chrome checkbox. New databases (roadmap 6
 * typed-parent pattern) register here + their item's count field; the
 * resolveCollectionItems filter and the "Filters" checkbox follow.
 */
export const SKIP_EMPTY_TEST: Partial<Record<ReportCollection, (item: ReportCollectionItem) => boolean>> = {
  categories: (c: any) => c.elementCount > 0,
  locationTypes: (t: any) => (t as ReportLocationTypeInfo).count > 0,
  dayTypes: (t: any) => (t as ReportDayTypeInfo).dayCount > 0,
  // Budget hierarchy: hide empty bands like the budgetTable's showZero=false.
  // A zero-rate line still counts as a line (the item exists, it just costs 0).
  // The repeat ITEM is `{ category|account, totals }`, so the children hang off
  // `totals` — never off the item itself.
  budgetCategories: (c: any) => (c.totals?.accounts || []).some((a: any) => (a.lines || []).length > 0),
  budgetAccounts: (a: any) => (a.totals?.lines || []).length > 0,
};

export const SKIP_EMPTY_LABEL: Partial<Record<ReportCollection, string>> = {
  categories: 'Skip categories with no elements',
  locationTypes: 'Skip types with no locations',
  dayTypes: 'Skip types with no days',
  budgetCategories: 'Skip categories with no lines',
  budgetAccounts: 'Skip accounts with no lines',
};

/** Shape of a budget report item (category/account/line all carry `category`,
 *  so the specific child identifies the kind). */
function budgetItemKindOf(item: any): 'category' | 'account' | 'line' | null {
  if (!item) return null;
  if (item.line && item.account) return 'line';
  if (item.account) return 'account';
  if (item.category && item.totals) return 'category';
  return null;
}

export function resolveCollectionItems(
  ctx: ReportCtx,
  collection: ReportCollection | undefined,
  category: string | undefined,
  parentItem: any,
  parentCategory: string | undefined,
  block?: ReportBlock,
  ancestors?: ReportCollectionItem[],
): ReportCollectionItem[] {
  let items = resolveCollection(ctx, collection, category, parentItem, parentCategory);
  if (block && block.scopedToParent !== false && collection && ancestors && ancestors.length > 0) {
    /* Budget hierarchy (roadmap 363): categories → accounts → lines is a direct
       record relation, not a scene intersection. A nested account/line
       collection narrows to the NEAREST budget ancestor (ancestors are
       nearest-first), so a table over Budget Accounts inside a Budget
       Categories repeat only shows that category's accounts. */
    const budgetAncestor = ancestors.find(a => budgetItemKindOf(a) !== null);
    const budgetKind = budgetItemKindOf(budgetAncestor);
    if (collection === 'budgetAccounts' && budgetKind === 'category') {
      items = items.filter((a: any) => a.category?.id === (budgetAncestor as any).category?.id);
    } else if (collection === 'budgetLines') {
      if (budgetKind === 'account') {
        items = items.filter((l: any) => l.account?.id === (budgetAncestor as any).account?.id);
      } else if (budgetKind === 'category') {
        items = items.filter((l: any) => l.category?.id === (budgetAncestor as any).category?.id);
      }
    }
    /* Typed-parent membership is a direct relation, not a scene intersection:
       a category's `elementsOfCategory` rows are its elements — including the
       ones not placed on the board yet. Intersecting them with the category's
       OWN scene union dropped every unused element from element lists. Outer
       ancestors (day/scene) still scope normally. */
    const typedParent = collection === 'elementsOfCategory'
      ? ancestors.find(a => isCategoryItem(a))
      : undefined;
    const sceneSets = ancestors
      .filter(a => a !== typedParent)
      .filter(a => ruleBearingAncestor(a))
      .map(a => parentScenesOf(ctx, a));
    if (sceneSets.length > 0) {
      const inAllSets = (si: ReportSceneInfo) => sceneSets.every(set => set.some(s => s.scene.id === si.scene.id));
      switch (collection) {
        case 'scenes': case 'scenesOfDay': case 'scenesOfElement': case 'scenesOfCast': {
          items = items.filter((it: any) => inAllSets(it));
          break;
        }
        case 'days': case 'daysOfCast': {
          items = items.filter((it: any) => sceneSets.every(set => set.some(s => s.sectionIndex === it.section.index)));
          break;
        }
        case 'categories': {
          items = items.filter((c: any) => sceneSets.every(set => set.some(si => ctx.sceneFieldItems(si.scene, c.key).length > 0)));
          break;
        }
        case 'cast': case 'elements': case 'elementsOfCategory': case 'elementsOfScene': {
          items = items.filter((e: any) => {
            const cat = collection === 'cast' ? 'cast' : (e.category || category || 'props');
            const match = elementMatchId(e, cat).toLowerCase();
            return sceneSets.every(set => set.some(si => ctx.sceneFieldItems(si.scene, cat).some(v => v.toLowerCase() === match)));
          });
          break;
        }
        case 'violationTypes': {
          const idInSet = (id: string) => sceneSets.every(set => set.some(si => si.scene.id === id));
          items = items.filter((t: any) => t.violations?.some((v: RuleViolation) => flaggedIdsOf(v).some(idInSet)));
          break;
        }
        case 'dayTypes': case 'dayTypesOfElement': {
          // Keep a type when EVERY ancestor set has a scene on one of its days
          // ("this element's rehearsal days on this day" — same shape as the
          // `days` filter, keyed by the item's dates instead of its section).
          items = items.filter((t: any) => sceneSets.every(set => (t.days as string[] || []).some(d => set.some(si => si.date === d))));
          break;
        }
        case 'crew': {
          /* Day context = the day's assigned crew (crewOfDay), not a
             position→category guess — category-less roles (producer, ADs,
             camera…) used to vanish from every call sheet. Without a day
             ancestor, crew keeps its roadmap-11 scene rule. */
          const dayAncestor = ancestors.find(a => typeof (a as any).section?.index === 'number') as ReportDayInfo | undefined;
          if (dayAncestor) {
            const dayIds = new Set((resolveCollection(ctx, 'crewOfDay', undefined, dayAncestor, undefined) as ReportCrewItem[]).map(c => c.id));
            items = items.filter((c: any) => dayIds.has(c.id));
          } else {
            items = items.filter((c: any) => {
              const scenes = parentScenesOf(ctx, c);
              return scenes.length > 0 && sceneSets.every(set => scenes.some(si => set.some(s => s.scene.id === si.scene.id)));
            });
          }
          break;
        }
        /* crewOfDay is already day-scoped (NON_SCOPABLE) — ancestor scoping
           would re-filter it by role categories and empty the table. */
        case 'crewOfDay': break;
        default: break; // locations etc. — no scoping rule
      }
    }
  }
  // Block filters apply LAST — to the global OR the scoped list. "Skip empty"
  // is registered per collection (typed-parent rollups — categories → elements,
  // locationTypes → locations — carry their child count on the item info; a
  // future database plugs in here + its resolveCollection branch and both the
  // filter and the block-chrome checkbox light up automatically).
  if (block && collection) {
    // "Only scheduled elements" (roadmap 381): keep elements with ≥1 scene row
    // on the stripboard. Element-list collections only; the full catalogue
    // stays the default.
    if (block.scheduledOnly && (collection === 'elements' || collection === 'elementsOfCategory' || collection === 'cast')) {
      items = items.filter(it => ((it as ReportElementInfo).sceneIds?.length ?? 0) > 0);
    }
    const skipEmpty = SKIP_EMPTY_TEST[collection];
    if (skipEmpty && block.skipEmptyCategories !== false) {
      items = items.filter(it => skipEmpty(it));
    }
    if (collection === 'categories') {
      const excluded = new Set(block.excludedCategories || []);
      if (excluded.size > 0) {
        items = items.filter((c: any) => !excluded.has(c.key));
      }
    }
  }
  return items;
}

/** Ancestors with a scoping rule (anything except locations — no scene data).
 *  Crew is rule-bearing through its position→category mapping (roadmap 11);
 *  element/cast items are distinguished from location items by
 *  `category`/`sceneIds` (locations carry neither). */
export function ruleBearingAncestor(a: ReportCollectionItem): boolean {
  const any = a as any;
  return !!any.scene
    || typeof any.section?.index === 'number'
    || typeof any.roleKey === 'string'                                                 // crew member (position → categories)
    || (typeof any.key === 'string' && Array.isArray(any.items))                       // category
    || Array.isArray(any.violations)                                                   // violation type
    || (typeof any.id !== 'undefined' && (typeof any.category === 'string' || Array.isArray(any.sceneIds))); // element / cast member
}

/**
 * Relative block resolution (roadmap 27) — a mini-repeater over the PARENT
 * repeat's post-scope resolved list: `parentList.slice(idx + offset, idx +
 * offset + count)` where `idx` is the current item's index in that list.
 * `parentItems`/`itemIndex` come from the parent repeat/relative view (exact);
 * the fallback (fragment rendering of a top-level repeat) resolves the parent
 * list from the ancestor chain — ancestors[0] is the current item, ancestors[1]
 * the parent repeat's own parent item.
 */
export function resolveRelativeItems(
  ctx: ReportCtx,
  block: ReportBlock,
  parentCollection: ReportCollection | undefined,
  parentCategory: string | undefined,
  scopeFilter: ReportScopeFilter | undefined,
  parentItems: ReportCollectionItem[] | undefined,
  item: ReportCollectionItem | undefined,
  itemIndex: number | undefined,
  ancestors: ReportCollectionItem[] | undefined,
): ReportCollectionItem[] {
  const offset = block.relativeOffset ?? 1;
  const count = Math.max(1, block.relativeCount ?? 1);
  /** The grandparent item the parent repeat itself was scoped to. */
  const parentItem = ancestors && ancestors.length > 1 ? ancestors[1] : undefined;
  const rankIn = (list: ReportCollectionItem[]): number =>
    item && parentCollection
      ? list.findIndex(it => it === item || reportItemKey(parentCollection, it) === reportItemKey(parentCollection, item))
      : -1;
  let list = parentItems;
  if (!list && parentCollection) {
    const base = resolveCollectionItems(ctx, parentCollection, parentCategory, parentItem, parentCategory, undefined, parentItem ? ancestors?.slice(1) : undefined);
    list = filterItemsByScope(base, parentCollection, parentCollection === 'elements' ? parentCategory : undefined, scopeFilter);
  }
  list = list || [];
  let idx = itemIndex;
  if (idx === undefined && item && list.length > 0 && parentCollection) {
    idx = rankIn(list);
    if (idx < 0) idx = 0;
  }
  if (idx === undefined) return [];
  const sliced = list.slice(idx + offset, idx + offset + count);
  if (sliced.length > 0 || !item || !parentCollection) return sliced;
  // The parent list is a SCOPED view — the call sheet's day scope filters the
  // `days` repeat to the printed day, so a +1 Advance would have no next day
  // and silently vanished from preview/print while the unscoped editor canvas
  // still showed it. Re-resolve against the UNSCOPED list and locate the
  // current item there (last day → still empty: there is no advance).
  const base = resolveCollectionItems(ctx, parentCollection, parentCategory, parentItem, parentCategory, undefined, parentItem ? ancestors?.slice(1) : undefined);
  const full = filterItemsByScope(base, parentCollection, parentCollection === 'elements' ? parentCategory : undefined, undefined);
  const fullIdx = rankIn(full);
  return fullIdx >= 0 ? full.slice(fullIdx + offset, fullIdx + offset + count) : sliced;
}

/**
 * The SCENES a block's ancestor chain stands for (Lego intersection of every
 * rule-bearing ancestor's scenes — same primitive resolveCollectionItems uses
 * for row scoping). Smart fields apply this to stay composable in nested
 * repeats: an element's Shoot Time inside a day→category chain only sums its
 * scenes within that day. null = no scoping (top level).
 */
export function ancestorSceneScope(ctx: ReportCtx, ancestors?: ReportCollectionItem[]): Set<string> | null {
  if (!ancestors || ancestors.length === 0) return null;
  const sceneSets = ancestors.filter(ruleBearingAncestor).map(a => parentScenesOf(ctx, a));
  if (sceneSets.length === 0) return null;
  const ids = new Set(sceneSets[0].map(s => s.scene.id));
  for (const set of sceneSets.slice(1)) {
    const keep = new Set(set.map(s => s.scene.id));
    for (const id of [...ids]) {
      if (!keep.has(id)) ids.delete(id);
    }
  }
  return ids;
}
