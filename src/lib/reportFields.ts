import { Project, ReportBlock, RuleViolation, DayMeta, Expense, PurchaseOrder } from '../types';
import { ELEMENT_CATEGORIES, getLabel, isMultiValue } from './categories';
import { formatDateCustom, formatDayList, formatDuration, formatPageCount, DayFormatMode } from './utils';
import { dayTypeLabelForDate, getDayTypes, codeForType, dayTypeForDate } from './dayTypes';
import { getStatusesWithLists } from './nonShootHelpers';
import { sunWeatherFieldValue, reportLocationLabel, reportLocationLinkLabel, reportLocationLink, hasMapPin, MapLinkKind, type ReportLocation } from './reportWeather';
import {
  ReportCtx, ReportSceneInfo, ReportDayInfo, ReportElementInfo, ReportElementCallItem, ReportDepartmentCallItem, ReportDepartmentInfo, ReportCategoryInfo, ReportCrewItem, ReportViolationTypeInfo, flaggedIdsOf,
  ReportLocationInfo, ReportLocationTypeInfo, ReportDayTypeInfo, ReportCollectionItem, locationsOfItem, pickLocation, resolveCollection, reportItemKey, reportItemLabel, reportSceneInfoFor, crewLinkWarningsForReportDay, getElementsFor,
  ReportBudgetAccountItem, ReportBudgetCategoryItem, ancestorSceneScope,
} from './reportData';
import { boardLabel, elementMatchId } from './elements';
import type { ComputedBudgetLine } from './budget/calc';
import { expenseAccountLabel, summarizeExpenses, expensesOfDay as expensesForDay, type CostRow } from './budget/costReport';
import { formatMoney, formatPercent } from './budget/format';
import { crewPeopleById, dayDepartments, deptPrecallExpr, groupSlotsByDept, roleLabelOf, rolesForDept, slotsForDay } from './dayCrew';
import { getCallTimeSettings } from './callTimes';
import { fieldValueSafe } from './reportLookup';
import { findDailyReportForReportDay, formatDailyReportCapturedAt, resolveDailyReportDay } from './dailyReport';
import { REPORTED_FIELDS } from './reportedFields';

// Single field registry for the Reports Designer. Attributes only exist in the
// context where they make sense — the palette, token picker and table pickers
// all filter by scope (see getFieldsForScope). Every get() is guarded at the
// value boundary (item type mismatch → ''), never crash.
//
// Display vocabulary:
//  - `separator` → a divider rendered before the field inside its submenu
//  - scope 'smart' → universal contextual fields (see SMART_FIELDS).

export interface ReportFieldDef {
  key: string;
  label: string;
  group: string;
  scope: 'scenes' | 'elements' | 'cast' | 'categories' | 'document' | 'days' | 'crew' | 'departments' | 'production' | 'project' | 'smart' | 'violationTypes' | 'locations' | 'locationTypes' | 'dayTypes' | 'elementCallsOfDay' | 'departmentCallsOfDay' | 'budget' | 'costReport' | 'expenses' | 'purchaseOrders' | 'reportedDays' | 'reportedCrew' | 'reportedCast' | 'reportedResources' | 'reportedBreaks' | 'reportedDepartments' | 'reportedExceptions';
  align?: 'left' | 'center' | 'right';
  defaultWidth?: number;
  multiValue?: boolean;  // value is a comma-separated list → per-item affixes apply
  /** The value is money (integer cents) — table-shaped surfaces right-align it
   *  by default (docs/BUDGETING-SURFACES.md §8). */
  money?: boolean;
  /** The value is a structured day list ({day, iso}) — the toolbar's day-format
   *  dropdown applies to fields carrying this marker (dynamic per-type day lists
   *  register it in addition to the static `DAY_LIST_FIELD_KEYS` base). */
  dayList?: boolean;
  separator?: boolean;   // render a divider before this field inside its submenu
  /** The value is a link — text blocks and table cells render it as a
   *  clickable anchor. 'url' = the value is the href; 'mailto'/'tel' wrap it
   *  in mailto:/tel: (no label changes, no icons). */
  link?: boolean;
  linkKind?: 'url' | 'mailto' | 'tel';
  /** Anchor text for url link fields (defaults to the URL). */
  linkLabel?: (ctx: ReportCtx, item?: any) => string;
  /** Budget item fields: which budget item kinds can read this field. Unset =
   *  document-level total (top-level text only). */
  budgetKinds?: ('category' | 'account' | 'line')[];
  /** Offer this budget field at the top-level document too (a dual
   *  document/item field such as per-line fringes). */
  budgetDocument?: boolean;
  /** Raw numeric value contract for typed aggregators (Wave 6 summaries):
   *  minutes / integer cents / plain number. Unset = not summable. */
  numeric?: 'minutes' | 'cents' | 'number';
  /** Raw numeric value in `numeric` units, or null when missing/unknown. */
  getNumeric?: (ctx: ReportCtx, item?: any, aux?: FieldAux) => number | null;
  /** ISO currency of a `cents` field's raw value (undefined when unknown). */
  getCurrency?: (ctx: ReportCtx, item?: any, aux?: FieldAux) => string | undefined;
  /** Summary-only: a row excluded from totals entirely (e.g. a covered
   *  duplicate pay row) rather than counted as unpriced. */
  summaryExcluded?: (ctx: ReportCtx, item?: any, aux?: FieldAux) => boolean;
  /** Summary-only: extra unpriced/unknown contributors carried by a known
   *  partial value (e.g. a partially priced reported day's missing rates). */
  summaryUnpriced?: (ctx: ReportCtx, item?: any, aux?: FieldAux) => number;
  /** Summary-only: incomplete (non-rate) contributors carried by a partial value. */
  summaryIncomplete?: (ctx: ReportCtx, item?: any, aux?: FieldAux) => number;
  get: (ctx: ReportCtx, item?: any, aux?: FieldAux) => string;
}

/** Render-time context for document fields (counter index, page numbers…). */
export interface FieldAux {
  index?: number;                  // 0-based iteration index (nearest repeat/table)
  pageIndex?: number;              // 0-based page
  pageCount?: number;
  counterStart?: number;           // from the iterating block
  pageSize?: 'portrait' | 'landscape';
  dayFormat?: DayFormatMode;       // from the block's day-list display mode
  sceneScope?: Set<string> | null; // Lego ancestor intersection — smart fields AND scoped lookup targets resolve within it
  /** The ancestor intersection WITHOUT the current item itself. Fields that
   *  describe the item's own membership (a category's Element List) narrow to
   *  the outer day/scene context instead of the item's whole scene union. */
  outerSceneScope?: Set<string> | null;
  locationChoice?: string;         // block-level "Show location" pick: a location TYPE key
  dayDate?: string;                // nearest in-scope DAY's date (location rows inside a day repeat)
  /** Per-day call-sheet content overriding every `callSheetEdit` zone in the
   *  design (item 10) — the host supplies the selected day's stored blocks. */
  callSheetBlocks?: ReportBlock[];
  /** Nearest enclosing ReportedDay item — lets child-collection summaries
   *  resolve inside nested repeats beneath a Reported Days repeat. */
  reportedDay?: any;
}

const s = (v: unknown): string => (v == null ? '' : String(v));

/**
 * The render-time aux every surface shares (roadmap 380) — canvas, preview and
 * print. Block-level overrides ride on top of the host aux; the Lego ancestor
 * scopes and the nearest in-scope DAY date are derived in ONE place, so a
 * scoped token renders the same value everywhere. Never re-derive this in a
 * host (`ReportBlockView` and the designer's repeat titles both call it).
 */
export function blockAuxFor(
  ctx: ReportCtx,
  block: ReportBlock,
  item: ReportCollectionItem | undefined,
  ancestors: ReportCollectionItem[] | undefined,
  aux?: FieldAux,
): FieldAux {
  const isReportedDayItem = (value: unknown): boolean => {
    const candidate = value as { report?: unknown; rows?: unknown; date?: unknown } | undefined;
    return !!candidate && typeof candidate === 'object'
      && !!candidate.report && typeof candidate.report === 'object'
      && Array.isArray(candidate.rows) && typeof candidate.date === 'string';
  };
  const reportedDay = (isReportedDayItem(item) ? item : undefined)
    ?? ancestors?.find(isReportedDayItem)
    ?? aux?.reportedDay;
  return {
    ...aux,
    counterStart: block.counterStart ?? aux?.counterStart,
    dayFormat: block.dayFormat ?? aux?.dayFormat,
    sceneScope: ancestorSceneScope(ctx, ancestors),
    // Lego scope ABOVE the item itself — membership fields (a category's
    // Element List) narrow to the outer day/scene chain, not the item's own
    // scene union.
    outerSceneScope: ancestorSceneScope(ctx, ancestors?.filter(a => a !== item)),
    locationChoice: block.locationChoice ?? aux?.locationChoice,
    dayDate: aux?.dayDate ?? (ancestors?.find(a => typeof (a as any).section?.index === 'number') as any)?.date,
    ...(reportedDay ? { reportedDay } : {}),
  };
}

/** The project's global date format (Production tab) — source of truth for report dates. */
const dateKey = (ctx: ReportCtx) => ctx.project.productionInfo?.dateFormat;


function keyPerson(ctx: ReportCtx, roleKey: string): string {
  return (ctx.project.crew?.[roleKey] || []).map(p => p.name).join(', ');
}

function sceneCast(ctx: ReportCtx, ids: string): string {
  return ids.split(',').map(x => x.trim()).filter(Boolean)
    .map(id => ctx.castNames.get(id) || id)
    .join(', ');
}

// ---- scenes ------------------------------------------------------------------

const SCENE_FIELDS: ReportFieldDef[] = [
  { key: 'sceneNumber', label: 'Scene #', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 8, get: (_c, it: ReportSceneInfo) => s(it.scene.sceneNumber) },
  { key: 'sceneLabel', label: 'Scene', group: 'Scene Info', scope: 'scenes', defaultWidth: 10, get: (_c, it: ReportSceneInfo) => `Scene ${s(it.scene.sceneNumber)}` },
  { key: 'sheetNumber', label: 'Sheet #', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 8, get: (_c, it: ReportSceneInfo) => s(it.sheetNumber) },
  { key: 'scriptDay', label: 'Script Day', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 9, get: (_c, it: ReportSceneInfo) => s(it.scene.scriptDay) },
  { key: 'intExt', label: 'Int/Ext', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 7, get: (_c, it: ReportSceneInfo) => s(it.scene.intExt) },
  { key: 'set', label: 'Set', group: 'Scene Info', scope: 'scenes', defaultWidth: 20, get: (_c, it: ReportSceneInfo) => s(it.scene.set) },
  { key: 'dayNight', label: 'Day/Night', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 8, get: (_c, it: ReportSceneInfo) => s(it.scene.dayNight) },
  { key: 'pageCount', label: 'Page Count', group: 'Scene Info', scope: 'scenes', align: 'center', defaultWidth: 8, get: (_c, it: ReportSceneInfo) => formatPageCount(it.scene.pageCountDecimal || 0) },
  { key: 'description', label: 'Description', group: 'Scene Info', scope: 'scenes', defaultWidth: 30, get: (_c, it: ReportSceneInfo) => s(it.scene.description) },
  { key: 'notes', label: 'Notes', group: 'Scene Info', scope: 'scenes', defaultWidth: 22, get: (_c, it: ReportSceneInfo) => s(it.scene.notes) },
  { key: 'callTime', label: 'Call Time', group: 'Shooting', scope: 'scenes', defaultWidth: 8, get: (_c, it: ReportSceneInfo) => s(it.callTime) },
  { key: 'day', label: 'Day', group: 'Shooting', scope: 'scenes', align: 'center', defaultWidth: 6, get: (_c, it: ReportSceneInfo) => s(it.chronoDay || '') },
  { key: 'date', label: 'Date', group: 'Shooting', scope: 'scenes', defaultWidth: 12, get: (ctx, it: ReportSceneInfo) => formatDateCustom(it.date, dateKey(ctx)) },
  { key: 'cast', label: 'Cast Members List', group: 'Breakdown', scope: 'scenes', multiValue: true, defaultWidth: 18, get: (ctx, it: ReportSceneInfo) => sceneCast(ctx, it.scene.cast) },
  { key: 'backgroundActors', label: 'Background Actors List', group: 'Breakdown', scope: 'scenes', multiValue: true, defaultWidth: 14, get: (_c, it: ReportSceneInfo) => s(it.scene.backgroundActors) },
];

// ---- elements & cast (cast identity fields merge into the Elements submenu;
// the six cast duplicates of element fields were removed) -----------------------

const ELEMENT_FIELDS: ReportFieldDef[] = [
  { key: 'elementBoardId', label: 'Board ID', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 6, get: (_c, it: ReportElementInfo) => s(it.boardId) },
  { key: 'elementName', label: 'Name', group: 'Elements', scope: 'elements', defaultWidth: 20, get: (_c, it: ReportElementInfo) => s(it.name) },
  { key: 'elementCategory', label: 'Category', group: 'Elements', scope: 'elements', defaultWidth: 14, get: (_c, it: ReportElementInfo) => s(it.category) },
  { key: 'sceneCount', label: 'Scene Count', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 10, separator: true, get: (_c, it: ReportElementInfo) => s(it.sceneCount) },
  { key: 'attachedScenes', label: 'Attached Scenes List', group: 'Elements', scope: 'elements', multiValue: true, defaultWidth: 16, get: (_c, it: ReportElementInfo) => s(it.attachedScenes) },
  { key: 'totalPages', label: 'Total Pages', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 10, get: (_c, it: ReportElementInfo) => formatPageCount(it.totalPages) },
  { key: 'shootDayCount', label: 'Shoot Days', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 9, get: (_c, it: ReportElementInfo) => s(it.shootDayCount) },
  { key: 'unscheduledSceneCount', label: 'Unscheduled Scenes', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 12, get: (_c, it: ReportElementInfo) => s(it.unscheduledSceneCount) },
  { key: 'workDayList', label: 'Work Days List', group: 'Elements', scope: 'elements', multiValue: true, defaultWidth: 22, separator: true, get: (ctx, it: ReportElementInfo, aux) => formatDayList(it.workDayList, aux?.dayFormat, dateKey(ctx)) },
  { key: 'totalWorkDays', label: 'Total Work Days', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 9, get: (_c, it: ReportElementInfo) => s(it.workDays) },
  { key: 'holdDayList', label: 'Hold Days List', group: 'Elements', scope: 'elements', multiValue: true, defaultWidth: 22, get: (ctx, it: ReportElementInfo, aux) => formatDayList(it.holdDayList, aux?.dayFormat, dateKey(ctx)) },
  { key: 'totalHoldDays', label: 'Total Hold Days', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 9, get: (_c, it: ReportElementInfo) => s(it.holdDays) },
  { key: 'travelDayList', label: 'Travel Days List', group: 'Elements', scope: 'elements', multiValue: true, defaultWidth: 22, get: (ctx, it: ReportElementInfo, aux) => formatDayList(it.travelDayList, aux?.dayFormat, dateKey(ctx)) },
  { key: 'totalTravelDays', label: 'Total Travel Days', group: 'Elements', scope: 'elements', align: 'center', defaultWidth: 9, get: (_c, it: ReportElementInfo) => s(it.travelDays) },
  { key: 'workStart', label: 'Work Start', group: 'Elements', scope: 'elements', defaultWidth: 12, separator: true, get: (ctx, it: ReportElementInfo) => formatDateCustom(it.startDate || '', dateKey(ctx)) },
  { key: 'workFinish', label: 'Work Finish', group: 'Elements', scope: 'elements', defaultWidth: 12, get: (ctx, it: ReportElementInfo) => formatDateCustom(it.finishDate || '', dateKey(ctx)) },
  { key: 'linkedCrew', label: 'Linked Crew', group: 'Elements', scope: 'elements', defaultWidth: 22, get: (_c, it: ReportElementInfo) => s(it.linkedCrew || '') },
];

// Cast identity + performer/booking details (roadmap 157) — everything else
// duplicates the element fields above.
const CAST_FIELDS: ReportFieldDef[] = [
  { key: 'id', label: 'Cast ID', group: 'Cast & Talent', scope: 'cast', align: 'center', defaultWidth: 6, get: (_c, it: ReportElementInfo) => s(it.id) },
  { key: 'castIdName', label: 'Cast ID & Name', group: 'Cast & Talent', scope: 'cast', defaultWidth: 22, get: (_c, it: ReportElementInfo) => s(`${it.id}. ${it.name}`) },
  { key: 'castPerformer', label: 'Artiste', group: 'Cast & Talent', scope: 'cast', defaultWidth: 20, get: (_c, it: ReportElementInfo) => s(it.details?.performer || '') },
  { key: 'castPhone', label: 'Phone', group: 'Cast & Talent', scope: 'cast', defaultWidth: 14, get: (_c, it: ReportElementInfo) => s(it.details?.phone || '') },
  { key: 'castEmail', label: 'Email', group: 'Cast & Talent', scope: 'cast', defaultWidth: 20, get: (_c, it: ReportElementInfo) => s(it.details?.email || '') },
  { key: 'castAgent', label: 'Agent', group: 'Cast & Talent', scope: 'cast', defaultWidth: 20, get: (_c, it: ReportElementInfo) => s(it.details?.agent || '') },
  { key: 'castAgentPhone', label: 'Agent Ph', group: 'Cast & Talent', scope: 'cast', defaultWidth: 14, get: (_c, it: ReportElementInfo) => s(it.details?.agentPhone || '') },
  { key: 'castAgentEmail', label: 'Agent Email', group: 'Cast & Talent', scope: 'cast', defaultWidth: 20, get: (_c, it: ReportElementInfo) => s(it.details?.agentEmail || '') },
  { key: 'castAddress', label: 'Address', group: 'Cast & Talent', scope: 'cast', defaultWidth: 24, get: (_c, it: ReportElementInfo) => s(it.details?.address || '') },
  { key: 'castRate', label: 'Rate', group: 'Cast & Talent', scope: 'cast', align: 'center', defaultWidth: 9, get: (_c, it: ReportElementInfo) => s(it.details?.rate || '') },
  { key: 'castPer', label: 'Per', group: 'Cast & Talent', scope: 'cast', align: 'center', defaultWidth: 7, get: (_c, it: ReportElementInfo) => s(it.details?.per || '') },
  // Phase 3 — numeric cast pay basis (the free-text rate/per above stay MMS-facing).
  { key: 'castRateCents', label: 'Rate (numeric)', group: 'Cast & Talent', scope: 'cast', align: 'right', money: true, defaultWidth: 10, get: (ctx, it: ReportElementInfo) => budgetMoney(ctx, it.rateCents) },
  { key: 'castRateUnit', label: 'Rate Unit', group: 'Cast & Talent', scope: 'cast', defaultWidth: 8, get: (_c, it: ReportElementInfo) => s(it.rateUnit || '') },
  { key: 'castGuaranteeHours', label: 'Guarantee', group: 'Cast & Talent', scope: 'cast', align: 'right', defaultWidth: 8, get: (_c, it: ReportElementInfo) => String(it.guaranteeHours ?? '') },
  { key: 'castNotes', label: 'Notes', group: 'Cast & Talent', scope: 'cast', defaultWidth: 24, get: (_c, it: ReportElementInfo) => s(it.details?.notes || '') },
];

// ---- categories (one item per element category) ------------------------------

/** A category's element labels. Top level = the full catalogue (`info.items`);
 *  a day/scene chain lists only the elements present there (a scene's props,
 *  not the whole catalog — the category's OWN scenes are its membership, not a
 *  Lego constraint). `scheduledOnly` additionally drops elements with no
 *  stripboard scene row (roadmap 381) and always prints Board-ID order. */
function categoryElementList(ctx: ReportCtx, info: ReportCategoryInfo, aux: FieldAux | undefined, scheduledOnly: boolean): string {
  const scope = aux?.outerSceneScope;
  if (scope == null && !scheduledOnly) return info.items.join(', ');
  const present = new Set<string>();
  if (scope != null) {
    for (const si of ctx.sceneInfos) {
      if (!scope.has(si.scene.id)) continue;
      for (const v of ctx.sceneFieldItems(si.scene, info.key)) present.add(v.trim().toLowerCase());
    }
  }
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const e of getElementsFor(ctx, info.key)) {
    if (scheduledOnly && e.sceneIds.length === 0) continue;
    const match = elementMatchId(e, info.key).toLowerCase();
    if (scope != null && !present.has(match)) continue;
    if (seen.has(match)) continue;
    seen.add(match);
    labels.push(boardLabel(e.boardId, e.name));
  }
  return labels.join(', ');
}

const CATEGORY_FIELDS: ReportFieldDef[] = [
  { key: 'categoryLabel', label: 'Category Name', group: 'Categories', scope: 'categories', defaultWidth: 20, get: (_c, it: ReportCategoryInfo) => s(it.label) },
  { key: 'categoryItems', label: 'Element List', group: 'Categories', scope: 'categories', multiValue: true, defaultWidth: 30, separator: true, get: (ctx, it: ReportCategoryInfo, aux) => categoryElementList(ctx, it, aux, false) },
  { key: 'categoryScheduledItems', label: 'Element List (scheduled)', group: 'Categories', scope: 'categories', multiValue: true, defaultWidth: 30, separator: true, get: (ctx, it: ReportCategoryInfo, aux) => categoryElementList(ctx, it, aux, true) },
  { key: 'categoryElementCount', label: 'Element Count', group: 'Categories', scope: 'categories', align: 'center', defaultWidth: 10, separator: true, get: (_c, it: ReportCategoryInfo) => s(it.elementCount) },
  { key: 'categorySceneCount', label: 'Scene Count', group: 'Categories', scope: 'categories', align: 'center', defaultWidth: 10, get: (_c, it: ReportCategoryInfo) => s(it.sceneCount) },
  { key: 'categoryOccurrences', label: 'Total Occurrences', group: 'Categories', scope: 'categories', align: 'center', defaultWidth: 12, get: (_c, it: ReportCategoryInfo) => s(it.occurrences) },
];

// ---- document (counter, pages, print metadata) -------------------------------

const DOCUMENT_FIELDS: ReportFieldDef[] = [
  { key: 'counter', label: 'Counter', group: 'Document', scope: 'document', align: 'center', defaultWidth: 8, get: (_c, _it, aux) => s((aux?.index ?? 0) + (aux?.counterStart ?? 1)) },
  { key: 'pageNumber', label: 'Page Number', group: 'Document', scope: 'document', align: 'center', defaultWidth: 8, get: (_c, _it, aux) => s((aux?.pageIndex ?? 0) + 1) },
  { key: 'pageCount', label: 'Total Pages (report)', group: 'Document', scope: 'document', align: 'center', defaultWidth: 8, get: (_c, _it, aux) => s(aux?.pageCount ?? '') },
  { key: 'printDate', label: 'Print Date', group: 'Document', scope: 'document', defaultWidth: 12, get: (ctx) => formatDateCustom(new Date().toISOString().slice(0, 10), dateKey(ctx)) },
  { key: 'pageSize', label: 'Page Size', group: 'Document', scope: 'document', defaultWidth: 12, get: (_c, _it, aux) => aux?.pageSize ? (aux.pageSize === 'portrait' ? 'A4 Portrait' : 'A4 Landscape') : '' },
];

// ---- days --------------------------------------------------------------------

const DAY_FIELDS: ReportFieldDef[] = [
  { key: 'dayNumber', label: 'Day #', group: 'Days', scope: 'days', align: 'center', defaultWidth: 7, get: (_c, it: ReportDayInfo) => s(it.chronoDay) },
  { key: 'dayLabel', label: 'Day Label', group: 'Days', scope: 'days', defaultWidth: 12, get: (_c, it: ReportDayInfo) => s(it.label) },
  { key: 'dayType', label: 'Day Type', group: 'Days', scope: 'days', defaultWidth: 14, get: (ctx, it: ReportDayInfo) => s(dayTypeLabelForDate(ctx.project, ctx.calendarVersion.nonShootDates, it.date)) },
  { key: 'dayCode', label: 'Day Type Code', group: 'Days', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => s(dayCodeForDate(ctx, it.date, it.sceneCount > 0)) },
  { key: 'dayTypeEvents', label: 'Event Types', group: 'Days', scope: 'days', multiValue: true, defaultWidth: 18, get: (ctx, it: ReportDayInfo) => dayTypeEventsForDate(ctx, it.date) },
  { key: 'dayDate', label: 'Date', group: 'Days', scope: 'days', defaultWidth: 16, separator: true, get: (ctx, it: ReportDayInfo) => formatDateCustom(it.date, dateKey(ctx)) },
  { key: 'dayCallTime', label: 'Call Time', group: 'Days', scope: 'days', defaultWidth: 9, get: (_c, it: ReportDayInfo) => s(it.callTime) },
  { key: 'dayEnd', label: 'End Time', group: 'Days', scope: 'days', defaultWidth: 9, get: (_c, it: ReportDayInfo) => s(it.endTime) },
  { key: 'dayNotes', label: 'Day Notes', group: 'Days', scope: 'days', defaultWidth: 26, get: (_c, it: ReportDayInfo) => s(it.note || '') },
  { key: 'dayBreakList', label: 'Break List', group: 'Days', scope: 'days', defaultWidth: 24, get: (_c, it: ReportDayInfo) => (it.breaks || []).filter(b => b.include).map(b => `${b.label}${b.time ? ` ${b.time}` : ''}`).join(', ') },
  { key: 'dayNoteList', label: 'Note List', group: 'Days', scope: 'days', defaultWidth: 24, get: (_c, it: ReportDayInfo) => (it.notes || []).filter(n => n.include).map(n => `${n.text}${n.time ? ` ${n.time}` : ''}`).join(', ') },
  { key: 'dayTotalPages', label: 'Total Pages', group: 'Days', scope: 'days', align: 'center', defaultWidth: 9, separator: true, get: (_c, it: ReportDayInfo) => formatPageCount(it.totalPages) },
  { key: 'daySceneCount', label: 'Scene Count', group: 'Days', scope: 'days', align: 'center', defaultWidth: 9, get: (_c, it: ReportDayInfo) => s(it.sceneCount) },
  { key: 'dayFirstScene', label: 'First Scene', group: 'Days', scope: 'days', align: 'center', defaultWidth: 8, separator: true, get: (_c, it: ReportDayInfo) => s(it.firstScene) },
  { key: 'dayLastScene', label: 'Last Scene', group: 'Days', scope: 'days', align: 'center', defaultWidth: 8, get: (_c, it: ReportDayInfo) => s(it.lastScene) },
  { key: 'dayWarnings', label: 'Warnings', group: 'Days', scope: 'days', multiValue: true, defaultWidth: 26, get: (ctx, it: ReportDayInfo) => crewLinkWarningsForReportDay(ctx, it).map(w => w.message).join('; ') },
  // RM-361 Wave 0 — Daily Production Report snapshot fields (report first;
  // planned columns fall back to the live plan, actuals stay blank without one).
  { key: 'dailyReportStatus', label: 'Report Status', group: 'Daily Report', scope: 'days', defaultWidth: 12, separator: true, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    return report ? `${report.status === 'draft' ? 'Draft' : report.status} · rev ${report.revision}` : 'No report';
  } },
  { key: 'dailyReportPlanSource', label: 'Plan Source', group: 'Daily Report', scope: 'days', defaultWidth: 28, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    if (!report) return '';
    const v = report.source.scheduleVersionName || report.source.scheduleVersionId;
    const c = report.source.calendarVersionName || report.source.calendarVersionId;
    return `${v}${c ? ` · ${c}` : ''} · captured ${formatDailyReportCapturedAt(report.createdAt)}`;
  } },
  { key: 'dailyReportDayLabel', label: 'Report Day', group: 'Daily Report', scope: 'days', defaultWidth: 10, get: (ctx, it: ReportDayInfo) => s(findDailyReportForReportDay(ctx.project, it)?.baseline.dayLabel || it.label) },
  { key: 'dailyReportDayDate', label: 'Report Date', group: 'Daily Report', scope: 'days', defaultWidth: 14, get: (ctx, it: ReportDayInfo) => formatDateCustom(findDailyReportForReportDay(ctx.project, it)?.baseline.date || it.date, dateKey(ctx)) },
  { key: 'dailyReportGeneralCall', label: 'Planned Call', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => s(findDailyReportForReportDay(ctx.project, it)?.baseline.generalCall ?? it.callTime) },
  { key: 'dailyReportPlannedWrap', label: 'Planned Wrap', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => s(findDailyReportForReportDay(ctx.project, it)?.baseline.plannedWrap ?? it.endTime) },
  { key: 'dailyReportPlannedLunch', label: 'Planned Lunch', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    if (!report || report.baseline.plannedLunchMin == null) return '';
    return formatDuration(report.baseline.plannedLunchMin);
  } },
  { key: 'dailyReportActualCall', label: 'Actual Call', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    return report ? s(resolveDailyReportDay(report).actualCall || '') : '';
  } },
  { key: 'dailyReportActualWrap', label: 'Actual Wrap', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    return report ? s(resolveDailyReportDay(report).actualWrap || '') : '';
  } },
  { key: 'dailyReportActualLunch', label: 'Actual Lunch', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 10, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    return report ? s(resolveDailyReportDay(report).lunch?.label || '') : '';
  } },
  { key: 'dailyReportActualSpan', label: 'Actual On-duty Span', group: 'Daily Report', scope: 'days', align: 'center', defaultWidth: 10, get: (ctx, it: ReportDayInfo) => {
    const report = findDailyReportForReportDay(ctx.project, it);
    return report ? s(resolveDailyReportDay(report).spanLabel || '') : '';
  } },
  { key: 'dailyReportNotes', label: 'Report Notes', group: 'Daily Report', scope: 'days', defaultWidth: 26, get: (ctx, it: ReportDayInfo) => s(findDailyReportForReportDay(ctx.project, it)?.baseline.notes || '') },
];

/** The day's DOOD cell letter (deriveDood precedence): the status letter wins,
 *  a shooting day is Work (`W` — work wins over cards), a non-shooting
 *  production day falls back to its covering card type's code. */
function dayCodeForDate(ctx: ReportCtx, date: string, isShooting: boolean): string {
  const entry = (ctx.calendarVersion.nonShootDates || []).find(n => n.date === date);
  if (entry?.status) return codeForType(ctx.project.dayTypes, entry.status);
  if (isShooting) return 'W';
  const type = dayTypeForDate(ctx.project, ctx.calendarVersion.nonShootDates, date);
  return type ? codeForType(ctx.project.dayTypes, type.key) : '';
}

/** ALL types on the day — the status plus every card group, in manager order
 *  (multi-type days print fully, not just the covering type). */
function dayTypeEventsForDate(ctx: ReportCtx, date: string): string {
  const entry = (ctx.calendarVersion.nonShootDates || []).find(n => n.date === date);
  const keys = new Set<string>();
  if (entry?.status) keys.add(entry.status);
  for (const k of getStatusesWithLists(entry)) keys.add(k);
  return getDayTypes(ctx.project).filter(t => keys.has(t.key)).map(t => t.label).join(', ');
}

// ---- day types (scope 'dayTypes' — the Day Type Breakdown rollup) -------------
// One item per registry day type (label/code/color/count/days). `dayTypesOfElement`
// items share the same shape, so the same registry entries cover both scopes
// (fieldsForScope maps the child scope onto 'dayTypes').

const DAY_TYPE_FIELDS: ReportFieldDef[] = [
  { key: 'dayTypeLabel', label: 'Day Type', group: 'Day Types', scope: 'dayTypes', defaultWidth: 14, get: (_c, it: ReportDayTypeInfo) => s(it.label) },
  { key: 'dayTypeCode', label: 'Code', group: 'Day Types', scope: 'dayTypes', align: 'center', defaultWidth: 6, separator: true, get: (_c, it: ReportDayTypeInfo) => s(it.code) },
  { key: 'dayTypeColor', label: 'Color', group: 'Day Types', scope: 'dayTypes', defaultWidth: 8, get: (_c, it: ReportDayTypeInfo) => s(it.color || '') },
  { key: 'dayTypeDayCount', label: 'Total Days', group: 'Day Types', scope: 'dayTypes', align: 'center', defaultWidth: 8, separator: true, get: (_c, it: ReportDayTypeInfo) => s(it.dayCount) },
  { key: 'dayTypeDays', label: 'Days List', group: 'Day Types', scope: 'dayTypes', multiValue: true, dayList: true, defaultWidth: 24, get: (ctx, it: ReportDayTypeInfo, aux) => formatDayList(it.dayEntries, aux?.dayFormat, dateKey(ctx)) },
];

// ---- crew --------------------------------------------------------------------

const CREW_FIELDS: ReportFieldDef[] = [
  { key: 'role', label: 'Role', group: 'Crew', scope: 'crew', defaultWidth: 18, get: (_c, it: ReportCrewItem) => s(it.role) },
  { key: 'crewName', label: 'Name', group: 'Crew', scope: 'crew', defaultWidth: 18, get: (_c, it: ReportCrewItem) => s(it.name) },
  { key: 'crewDepartment', label: 'Department', group: 'Crew', scope: 'crew', defaultWidth: 12, get: (_c, it: ReportCrewItem) => s(it.department || '') },
  { key: 'phone', label: 'Phone', group: 'Crew', scope: 'crew', defaultWidth: 14, link: true, linkKind: 'tel', get: (_c, it: ReportCrewItem) => s(it.phone) },
  { key: 'email', label: 'Email', group: 'Crew', scope: 'crew', defaultWidth: 20, link: true, linkKind: 'mailto', get: (_c, it: ReportCrewItem) => s(it.email) },
  { key: 'crewCallTime', label: 'Call Time', group: 'Crew', scope: 'crew', align: 'center', defaultWidth: 9, get: (_c, it: ReportCrewItem) => s(it.callTime || '') },
  { key: 'reportTo', label: 'Report To', group: 'Crew', scope: 'crew', defaultWidth: 16, get: (_c, it: ReportCrewItem) => s(it.reportTo || '') },
  { key: 'linkedElements', label: 'Linked Elements', group: 'Crew', scope: 'crew', defaultWidth: 22, get: (_c, it: ReportCrewItem) => s(it.linkedElements || '') },
  { key: 'crewLinkedCrew', label: 'Linked Crew', group: 'Crew', scope: 'crew', defaultWidth: 22, get: (_c, it: ReportCrewItem) => s(it.linkedCrew || '') },
  // Phase 3 overtime — every number comes from the engine's crewOfDay item.
  { key: 'crewRate', label: 'Rate', group: 'Crew', scope: 'crew', align: 'right', money: true, defaultWidth: 10, get: (ctx, it: ReportCrewItem) => budgetMoney(ctx, it.rateCents) },
  { key: 'crewRateUnit', label: 'Rate Unit', group: 'Crew', scope: 'crew', defaultWidth: 8, get: (_c, it: ReportCrewItem) => s(it.rateUnit || '') },
  { key: 'crewHours', label: 'Hours', group: 'Crew', scope: 'crew', align: 'right', defaultWidth: 8, get: (_c, it: ReportCrewItem) => String(it.crewHours ?? '') },
  { key: 'crewOtHours', label: 'OT Hours', group: 'Crew', scope: 'crew', align: 'right', defaultWidth: 8, get: (_c, it: ReportCrewItem) => String(it.otHours ?? '') },
  { key: 'crewOtCost', label: 'OT Cost', group: 'Crew', scope: 'crew', align: 'right', money: true, defaultWidth: 10, get: (ctx, it: ReportCrewItem) => budgetMoney(ctx, it.otCostCents) },
  { key: 'crewDayCost', label: 'Day Cost', group: 'Crew', scope: 'crew', align: 'right', money: true, defaultWidth: 10, get: (ctx, it: ReportCrewItem) => budgetMoney(ctx, it.dayCostCents) },
  // RM-361 Wave 0 — Daily Report resolved crew actuals (crewOfDay items).
  { key: 'dailyReportCrewCall', label: 'Report Start', group: 'Daily Report', scope: 'crew', align: 'center', defaultWidth: 9, separator: true, get: (_c, it: ReportCrewItem) => s(it.dailyReportCall || '') },
  { key: 'dailyReportCrewWrap', label: 'Report Finish', group: 'Daily Report', scope: 'crew', align: 'center', defaultWidth: 9, get: (_c, it: ReportCrewItem) => s(it.dailyReportWrap || '') },
  { key: 'dailyReportCrewBreak', label: 'Report Break', group: 'Daily Report', scope: 'crew', align: 'center', defaultWidth: 12, get: (_c, it: ReportCrewItem) => s(it.dailyReportBreak || '') },
  { key: 'dailyReportCrewSpan', label: 'Report On-duty', group: 'Daily Report', scope: 'crew', align: 'center', defaultWidth: 10, get: (_c, it: ReportCrewItem) => s(it.dailyReportSpan || '') },
];

// ---- day call times (item 99 contextual collections) -------------------------
// elementCallsOfDay = the elements working a day with their resolved call chain;
// departmentCallsOfDay = the day's crew departments with the precall resolved
// against the general call. Stage columns are generated from the project's
// Call Times settings (same dynamic-fields pattern as the day-type columns).

const ELEMENT_CALL_FIELDS: ReportFieldDef[] = [
  { key: 'elementCallId', label: 'Board ID', group: 'Call Times', scope: 'elementCallsOfDay', align: 'center', defaultWidth: 6, get: (_c, it: ReportElementCallItem) => s(it.boardId || '') },
  { key: 'elementCallName', label: 'Name', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 22, get: (_c, it: ReportElementCallItem) => s(it.name) },
  { key: 'elementCallArtiste', label: 'Artiste', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 20, get: (_c, it: ReportElementCallItem) => s(it.details?.performer || '') },
  { key: 'elementCallPhone', label: 'Phone', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 14, get: (_c, it: ReportElementCallItem) => s(it.details?.phone || '') },
  { key: 'elementCallEmail', label: 'Email', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 20, get: (_c, it: ReportElementCallItem) => s(it.details?.email || '') },
  { key: 'elementCallAgent', label: 'Agent', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 20, get: (_c, it: ReportElementCallItem) => s(it.details?.agent || '') },
  { key: 'elementCallAgentPhone', label: 'Agent Ph', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 14, get: (_c, it: ReportElementCallItem) => s(it.details?.agentPhone || '') },
  { key: 'elementCallAgentEmail', label: 'Agent Email', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 20, get: (_c, it: ReportElementCallItem) => s(it.details?.agentEmail || '') },
  { key: 'elementCallCategory', label: 'Category', group: 'Call Times', scope: 'elementCallsOfDay', defaultWidth: 12, get: (_c, it: ReportElementCallItem) => s(it.category) },
  { key: 'elementCallCode', label: 'SWF', group: 'Call Times', scope: 'elementCallsOfDay', align: 'center', defaultWidth: 6, get: (_c, it: ReportElementCallItem) => s(it.code) },
  { key: 'elementCallFirstScene', label: 'First Scene', group: 'Call Times', scope: 'elementCallsOfDay', align: 'center', defaultWidth: 8, get: (_c, it: ReportElementCallItem) => s(it.firstScene) },
];

const DEPARTMENT_CALL_FIELDS: ReportFieldDef[] = [
  { key: 'departmentLabel', label: 'Department', group: 'Call Times', scope: 'departmentCallsOfDay', defaultWidth: 22, get: (_c, it: ReportDepartmentCallItem) => s(it.label) },
  { key: 'departmentCallTime', label: 'Call Time', group: 'Call Times', scope: 'departmentCallsOfDay', align: 'center', defaultWidth: 10, get: (_c, it: ReportDepartmentCallItem) => s(it.callTime || '') },
  { key: 'deptOtHours', label: 'OT Hours', group: 'Call Times', scope: 'departmentCallsOfDay', align: 'right', defaultWidth: 8, get: (_c, it: ReportDepartmentCallItem) => String(it.otHours ?? '') },
  { key: 'deptOtCost', label: 'OT Cost', group: 'Call Times', scope: 'departmentCallsOfDay', align: 'right', money: true, defaultWidth: 10, get: (ctx, it: ReportDepartmentCallItem) => budgetMoney(ctx, it.otCostCents) },
];

// ---- departments (base collection, roadmap 220) ------------------------------
// ONE project-level list; the day-dependent fields resolve through the nearest
// day ancestor (`aux.dayDate`) using the SAME dayCrew/dayDepartments pool as
// the precalls block and the crew grids — never a second roster.

function dayOfAux(ctx: ReportCtx, aux?: FieldAux): ReportDayInfo | undefined {
  const date = aux?.dayDate;
  return date ? ctx.dayInfos.find(d => d.date === date) : undefined;
}

function dayMetaOf(day: ReportDayInfo): DayMeta {
  return { crewSlots: day.crewSlots, excludedCrewDepts: day.excludedCrewDepts, departmentPrecalls: day.departmentPrecalls };
}

/** The department's people: the DAY's assigned slots inside a day repeat (so a
 *  swapped or fitting-only person shows), else the project roster for the
 *  department's roles. Deduped by person; role = the one they fill that day. */
function departmentPeople(ctx: ReportCtx, dept: string, day?: ReportDayInfo): { name: string; roleKey: string }[] {
  const out: { name: string; roleKey: string }[] = [];
  const seen = new Set<string>();
  if (day) {
    const meta = dayMetaOf(day);
    const group = groupSlotsByDept(ctx.project, meta, slotsForDay(ctx.project, meta), day.callTime).find(g => g.dept === dept);
    const byId = crewPeopleById(ctx.project);
    for (const slot of group?.slots || []) {
      if (!slot.personId || seen.has(slot.personId)) continue;
      const entry = byId.get(slot.personId);
      if (!entry) continue;
      seen.add(slot.personId);
      out.push({ name: entry.person.name, roleKey: slot.role });
    }
    return out;
  }
  for (const role of rolesForDept(ctx.project, dept)) {
    for (const person of ctx.project.crew?.[role.key] || []) {
      if (seen.has(person.id)) continue;
      seen.add(person.id);
      out.push({ name: person.name, roleKey: role.key });
    }
  }
  return out;
}

/** Effective pre-call expression + resolved call: the day's (pre-call resolved
 *  against its call) inside a day repeat; the template expression and a blank
 *  call outside one. */
function departmentScheduleInfo(ctx: ReportCtx, dept: string, aux?: FieldAux): { precall: string; call: string } {
  const day = dayOfAux(ctx, aux);
  if (!day) return { precall: deptPrecallExpr(ctx.project, {}, dept), call: '' };
  const info = dayDepartments(ctx.project, dayMetaOf(day), day.callTime).find(d => d.dept === dept);
  return { precall: info?.precall || '', call: info?.deptCall || '' };
}

const DEPARTMENT_FIELDS: ReportFieldDef[] = [
  { key: 'deptLabel', label: 'Department', group: 'Departments', scope: 'departments', defaultWidth: 22, get: (_c, it: ReportDepartmentInfo) => s(it.label) },
  { key: 'deptPrecall', label: 'Pre-call', group: 'Departments', scope: 'departments', defaultWidth: 18, get: (ctx, it: ReportDepartmentInfo, aux) => s(departmentScheduleInfo(ctx, it.key, aux).precall) },
  { key: 'deptCall', label: 'Call', group: 'Departments', scope: 'departments', align: 'center', defaultWidth: 10, get: (ctx, it: ReportDepartmentInfo, aux) => s(departmentScheduleInfo(ctx, it.key, aux).call) },
  { key: 'deptCrewCount', label: 'Crew Count', group: 'Departments', scope: 'departments', align: 'center', defaultWidth: 9, get: (ctx, it: ReportDepartmentInfo, aux) => s(departmentPeople(ctx, it.key, dayOfAux(ctx, aux)).length) },
  { key: 'deptCrew', label: 'Crew', group: 'Departments', scope: 'departments', multiValue: true, defaultWidth: 28, get: (ctx, it: ReportDepartmentInfo, aux) => departmentPeople(ctx, it.key, dayOfAux(ctx, aux)).map(p => p.name).join(', ') },
  { key: 'deptCrewRoles', label: 'Crew (roles)', group: 'Departments', scope: 'departments', multiValue: true, defaultWidth: 34, get: (ctx, it: ReportDepartmentInfo, aux) => departmentPeople(ctx, it.key, dayOfAux(ctx, aux)).map(p => `${p.name} (${roleLabelOf(ctx.project, p.roleKey)})`).join(', ') },
];

/** One resolved call-time column per configured stage (settings-driven, like
 *  the day-type element columns) — `call_{stageKey}`. */
function buildCallStageFields(project: Project, existingKeys: Set<string>): ReportFieldDef[] {
  const out: ReportFieldDef[] = [];
  for (const st of getCallTimeSettings(project).stages) {
    const key = `call_${st.key}`;
    if (existingKeys.has(key)) continue;
    out.push({
      key, label: st.label, group: 'Call Times', scope: 'elementCallsOfDay', align: 'center', defaultWidth: 9,
      get: (_c, it: ReportElementCallItem) => s(it.callTimes[st.key]?.time || ''),
    });
  }
  return out;
}

// ---- production & project (static) ------------------------------------------
// Production dates are DERIVED from the schedule (single source of truth) —
// first/last production day + the aggregates below. No manual start/wrap fields.

const PRODUCTION_FIELDS: ReportFieldDef[] = [
  { key: 'company', label: 'Company', group: 'Production', scope: 'production', defaultWidth: 18, get: (ctx) => s(ctx.project.productionInfo?.company) },
  { key: 'studio', label: 'Studio', group: 'Production', scope: 'production', defaultWidth: 18, get: (ctx) => s(ctx.project.productionInfo?.studio) },
  { key: 'productionOffice', label: 'Production Office', group: 'Production', scope: 'production', defaultWidth: 18, get: (ctx) => s(ctx.project.productionInfo?.productionOffice) },
  { key: 'address', label: 'Address', group: 'Production', scope: 'production', defaultWidth: 18, get: (ctx) => s(ctx.project.productionInfo?.address) },
  { key: 'prodPhone', label: 'Phone', group: 'Production', scope: 'production', defaultWidth: 14, link: true, linkKind: 'tel', get: (ctx) => s(ctx.project.productionInfo?.phone) },
  { key: 'prodEmail', label: 'Email', group: 'Production', scope: 'production', defaultWidth: 18, link: true, linkKind: 'mailto', get: (ctx) => s(ctx.project.productionInfo?.email) },
  { key: 'firstProductionDay', label: 'First Production Day', group: 'Production', scope: 'production', defaultWidth: 12, separator: true, get: (ctx) => formatDateCustom(ctx.totals.firstDay, dateKey(ctx)) },
  { key: 'lastProductionDay', label: 'Last Production Day', group: 'Production', scope: 'production', defaultWidth: 12, get: (ctx) => formatDateCustom(ctx.totals.lastDay, dateKey(ctx)) },
  { key: 'totalShootDays', label: 'Total Shoot Days', group: 'Production', scope: 'production', align: 'center', defaultWidth: 9, separator: true, get: (ctx) => s(ctx.totals.shootDays) },
  { key: 'totalShootTime', label: 'Total Shoot Time', group: 'Production', scope: 'production', defaultWidth: 10, get: (ctx) => formatDuration(ctx.totals.shootMin) },
  { key: 'totalBreakTime', label: 'Total Break Time', group: 'Production', scope: 'production', defaultWidth: 10, get: (ctx) => formatDuration(ctx.totals.breakMin) },
  { key: 'schedulePages', label: 'Total Pages (schedule)', group: 'Production', scope: 'production', align: 'center', defaultWidth: 10, get: (ctx) => formatPageCount(ctx.totals.pages) },
  { key: 'totalScenes', label: 'Total Scenes', group: 'Production', scope: 'production', align: 'center', defaultWidth: 9, get: (ctx) => s(ctx.totals.scenes) },
  { key: 'director', label: 'Director', group: 'Key Positions', scope: 'production', defaultWidth: 16, get: (ctx) => keyPerson(ctx, 'director') },
  { key: 'producer', label: 'Producer', group: 'Key Positions', scope: 'production', defaultWidth: 16, get: (ctx) => keyPerson(ctx, 'producer') },
  { key: 'lineProducer', label: 'Line Producer', group: 'Key Positions', scope: 'production', defaultWidth: 16, get: (ctx) => keyPerson(ctx, 'lineProducer') },
  { key: 'firstAD', label: '1st AD', group: 'Key Positions', scope: 'production', defaultWidth: 16, get: (ctx) => keyPerson(ctx, 'firstAD') },
  { key: 'upm', label: 'UPM', group: 'Key Positions', scope: 'production', defaultWidth: 16, get: (ctx) => keyPerson(ctx, 'upm') },
];

const PROJECT_FIELDS: ReportFieldDef[] = [
  { key: 'title', label: 'Title', group: 'Project', scope: 'project', defaultWidth: 18, get: (ctx) => s(ctx.project.title) },
  { key: 'version', label: 'Schedule Version', group: 'Project', scope: 'project', defaultWidth: 10, get: (ctx) => s(ctx.version.name) },
  { key: 'draftNumber', label: 'Draft #', group: 'Project', scope: 'project', defaultWidth: 8, get: (ctx) => s(ctx.project.draftNumber) },
];

// ---- violation types (one item per rule type) --------------------------------

const VIOLATION_TYPE_FIELDS: ReportFieldDef[] = [
  { key: 'violationType', label: 'Type', group: 'Violations', scope: 'violationTypes', defaultWidth: 16, get: (_c, it: ReportViolationTypeInfo) => s(it.label) },
  { key: 'violationTypeCount', label: 'Violation Count', group: 'Violations', scope: 'violationTypes', align: 'center', defaultWidth: 10, separator: true, get: (_c, it: ReportViolationTypeInfo) => s(it.count) },
  { key: 'violationTypeMessages', label: 'Violation Details', group: 'Violations', scope: 'violationTypes', defaultWidth: 40, get: (_c, it: ReportViolationTypeInfo) => it.messages.join('; ') },
];

// ---- sun & weather (location-aware — same locationsOfItem seam) ----------------
// Scope 'locations' (+ admitted in day contexts): weather is computed for the
// resolved location (day → the day seam; location item → its pin) on the in-
// scope day. The date comes from the item when it's a day, else the nearest
// day ancestor — a locations table inside a days repeat shows that day's
// weather at each location. No day in scope → empty until one is.

const SUN_WEATHER_FIELDS: ReportFieldDef[] = [
  { key: 'sunrise', label: 'Sunrise', group: 'Sun & Weather', scope: 'locations', align: 'center', defaultWidth: 9, get: (ctx, it, aux) => sunWeatherFieldValue(ctx, it, aux, 'sunrise') },
  { key: 'sunset', label: 'Sunset', group: 'Sun & Weather', scope: 'locations', align: 'center', defaultWidth: 9, get: (ctx, it, aux) => sunWeatherFieldValue(ctx, it, aux, 'sunset') },
  { key: 'tempHigh', label: 'High Temp', group: 'Sun & Weather', scope: 'locations', align: 'center', defaultWidth: 8, get: (ctx, it, aux) => sunWeatherFieldValue(ctx, it, aux, 'tempHigh') },
  { key: 'tempLow', label: 'Low Temp', group: 'Sun & Weather', scope: 'locations', align: 'center', defaultWidth: 8, get: (ctx, it, aux) => sunWeatherFieldValue(ctx, it, aux, 'tempLow') },
  { key: 'weather', label: 'Weather', group: 'Sun & Weather', scope: 'locations', defaultWidth: 20, get: (ctx, it, aux) => sunWeatherFieldValue(ctx, it, aux, 'weather') },
];

// ---- location (merged family — one source of truth, per-item dispatch) -------
// Scope 'locations' (+ admitted in day contexts): a location-DB item reads its
// own entry; anything else (a day today) resolves through the locationsOfItem
// seam (London stub until the Location Manager wiring lands). Single-valued
// fields render the FIRST location — no joined lists; a per-block
// `locationChoice` (type key) picks another when a day has several. The old
// dayLocation* keys are gone (no migration per user decision).

const locPart = (
  ctx: ReportCtx,
  it: any,
  aux: FieldAux | undefined,
  part: (loc: ReportLocation) => string,
  dbPart: (info: ReportLocationInfo) => string,
): string => {
  const loc = pickLocation(ctx, it, aux?.locationChoice);
  if (!loc) return '';
  return loc.info ? dbPart(loc.info) : part(loc);
};

const mapLinkField = (kind: MapLinkKind, key: string, label: string): ReportFieldDef => ({
  key, label, group: 'Location', scope: 'locations', link: true, defaultWidth: 20,
  get: (ctx, it, aux) => {
    const loc = pickLocation(ctx, it, aux?.locationChoice);
    if (!loc) return '';
    if (loc.info) {
      const { lat, lng } = loc.info;
      if (lat == null || lng == null) return '';
      // No pin AND no address/place → a link would point at 0,0 (null island).
      if (!hasMapPin(loc) && !loc.info.place && !loc.info.address) return '';
      return reportLocationLink(kind, { lat, lng, place: loc.info.place, address: loc.info.address, timezone: loc.timezone });
    }
    if (!hasMapPin(loc) && !loc.address && !loc.place) return '';
    return reportLocationLink(kind, loc);
  },
  linkLabel: (ctx, it) => {
    const loc = pickLocation(ctx, it);
    if (!loc) return '';
    return loc.info ? loc.info.name : reportLocationLinkLabel(loc);
  },
});

const LOCATION_FIELDS: ReportFieldDef[] = [
  { key: 'locationName', label: 'Name', group: 'Location', scope: 'locations', defaultWidth: 22, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => reportLocationLabel(loc), info => info.name) },
  { key: 'locationType', label: 'Type', group: 'Location', scope: 'locations', defaultWidth: 12, get: (ctx, it, aux) => locPart(ctx, it, aux, () => '', info => info.typeLabel) },
  { key: 'locationAddress', label: 'Street Address', group: 'Location', scope: 'locations', defaultWidth: 24, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => loc.address || '', info => info.address || '') },
  { key: 'locationPlace', label: 'Place', group: 'Location', scope: 'locations', defaultWidth: 24, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => loc.place || '', info => info.place || '') },
  { key: 'locationCity', label: 'City', group: 'Location', scope: 'locations', defaultWidth: 12, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => loc.city || '', () => '') },
  { key: 'locationPostcode', label: 'Postcode', group: 'Location', scope: 'locations', defaultWidth: 10, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => loc.postcode || '', () => '') },
  { key: 'locationCountry', label: 'Country', group: 'Location', scope: 'locations', defaultWidth: 14, get: (ctx, it, aux) => locPart(ctx, it, aux, loc => loc.country || '', () => '') },
  { key: 'locationContact', label: 'Contact', group: 'Location', scope: 'locations', defaultWidth: 14, get: (ctx, it, aux) => locPart(ctx, it, aux, () => '', info => info.contactName || '') },
  { key: 'locationPhone', label: 'Phone', group: 'Location', scope: 'locations', link: true, linkKind: 'tel', defaultWidth: 14, get: (ctx, it, aux) => locPart(ctx, it, aux, () => '', info => info.phone || '') },
  { key: 'locationEmail', label: 'Email', group: 'Location', scope: 'locations', link: true, linkKind: 'mailto', defaultWidth: 18, get: (ctx, it, aux) => locPart(ctx, it, aux, () => '', info => info.email || '') },
  { key: 'locationNotes', label: 'Notes', group: 'Location', scope: 'locations', defaultWidth: 26, get: (ctx, it, aux) => locPart(ctx, it, aux, () => '', info => info.notes || '') },
  mapLinkField('google', 'locationMapLink', 'Map Link (Google Maps)'),
  mapLinkField('apple', 'locationMapLinkApple', 'Map Link (Apple Maps)'),
  mapLinkField('citymapper', 'locationMapLinkCitymapper', 'Map Link (Citymapper)'),
];

// ---- location types (locationTypes items — the typed-parent rollup) ----------

const LOCATION_TYPE_FIELDS: ReportFieldDef[] = [
  { key: 'locationTypeLabel', label: 'Type', group: 'Location', scope: 'locationTypes', defaultWidth: 20, get: (_c, it: ReportLocationTypeInfo) => s(it.label) },
  { key: 'locationTypeCount', label: 'Location Count', group: 'Location', scope: 'locationTypes', align: 'center', defaultWidth: 10, separator: true, get: (_c, it: ReportLocationTypeInfo) => s(it.count) },
];

// ---- smart (universal contextual attributes) ----------------------------------
// One field that resolves by the item it sits in: top level → whole production,
// day → that day, scene → its day, element/cast → its scenes, category → its
// scenes. Picker labels carry a context clue ("Shoot Time (of this scene)").

const SMART_PARENT_NOUNS: Record<string, string> = {
  scenes: 'scene', scenesOfDay: 'scene', scenesOfElement: 'scene', scenesOfCast: 'scene', elementsOfScene: 'scene',
  days: 'day', daysOfCast: 'day',
  elements: 'element', elementsOfCategory: 'element',
  categories: 'category',
  cast: 'cast member',
  crew: 'crew member',
};

/** Context clue for a smart field's label given the iterating collection. */
export function smartFieldLabel(base: string, parentCollection?: string | null): string {
  const noun = parentCollection ? SMART_PARENT_NOUNS[parentCollection] : undefined;
  return noun ? `${base} (of this ${noun})` : `${base} (production)`;
}

function smartScenesOf(ctx: ReportCtx, it: any, scope?: Set<string> | null): ReportSceneInfo[] {
  const within = (list: ReportSceneInfo[]) => (scope && scope.size > 0) ? list.filter(si => scope.has(si.scene.id)) : list;
  if (it.scene) return within([it as ReportSceneInfo]);
  if (typeof it.section?.index === 'number') return within(ctx.sceneInfos.filter(si => si.sectionIndex === it.section.index));
  if (typeof it.key === 'string' && it.label !== undefined && Array.isArray(it.items)) {
    return within(ctx.sceneInfos.filter(si => ctx.sceneFieldItems(si.scene, it.key).length > 0));
  }
  // Element/cast items carry a category or sceneIds — guard both so a
  // locations-DB item (id + name + type, no scene data) can't be mistaken for
  // an element by the smart fields.
  if (typeof it.id !== 'undefined' && typeof it.name !== 'undefined' && (typeof it.category === 'string' || Array.isArray(it.sceneIds))) {
    const ids = new Set(it.sceneIds || []);
    const byId = ids.size > 0
      ? ctx.sceneInfos.filter(si => ids.has(si.scene.id))
      : ctx.sceneInfos.filter(si => ctx.sceneFieldItems(si.scene, it.category || 'props').some(v => v.toLowerCase() === (it.name || '').toLowerCase()));
    return within(byId);
  }
  return [];
}

/** The day a smart field stands for: day item → itself, scene item → its day. */
function smartDayOf(ctx: ReportCtx, it: any): ReportDayInfo | undefined {
  if (typeof it.section?.index === 'number') return ctx.dayInfos.find(d => d.section.index === it.section.index);
  if (it.scene) return ctx.dayInfos.find(d => d.section.index === (it as ReportSceneInfo).sectionIndex);
  return undefined;
}

/**
 * Distinct elements across the given scenes (all element categories; cast
 * counts by ID). Used by the smart Element Count field — the count is the
 * number of unique element values actually present in those scenes.
 */
function distinctElementsIn(ctx: ReportCtx, scenes: ReportSceneInfo[]): number {
  const hidden = new Set(ctx.project.hiddenCategories || []);
  const cats = [
    ...ELEMENT_CATEGORIES.filter(c => !hidden.has(c.key)).map(c => c.key),
    ...(ctx.project.customCategories || []).filter(c => !hidden.has(c.key)).map(c => c.key),
  ];
  const seen = new Set<string>();
  for (const si of scenes) {
    for (const cat of cats) {
      for (const v of ctx.sceneFieldItems(si.scene, cat)) {
        const k = v.trim().toLowerCase();
        if (k) seen.add(k);
      }
    }
  }
  return seen.size;
}

/**
 * Violations standing behind a smart context: scene → its own; day → the
 * section's; element/cast/category → every violation flagging at least one of
 * its scenes (Lego-scoped via the ancestor intersection). Deduped by ruleId.
 */
function violationsOf(ctx: ReportCtx, it: any, scope?: Set<string> | null): RuleViolation[] {
  if (it.scene) return ctx.sceneViolations.get((it as ReportSceneInfo).scene.id) || [];
  const day = smartDayOf(ctx, it);
  if (day) return ctx.sectionViolations.get(day.section.index) || [];
  const ids = new Set(smartScenesOf(ctx, it, scope).map(si => si.scene.id));
  if (ids.size === 0) return [];
  const seen = new Set<string>();
  const out: RuleViolation[] = [];
  for (const [, list] of ctx.sectionViolations) {
    for (const v of list) {
      if (!seen.has(v.ruleId) && flaggedIdsOf(v).some(id => ids.has(id))) {
        seen.add(v.ruleId);
        out.push(v);
      }
    }
  }
  return out;
}

function allViolations(ctx: ReportCtx): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const [, list] of ctx.sectionViolations) out.push(...list);
  return out;
}

// Smart semantics are "the current item's own value", Lego-composed:
//   top level  → whole production
//   day        → that day's total
//   scene      → the scene's own duration/pages (break → its day's break)
//   element/cast → its scenes (scoped to the ancestor chain)
//   category   → its scenes (scoped to the ancestor chain)

const SMART_FIELDS: ReportFieldDef[] = [
  {
    key: 'shootTime', label: 'Shoot Time', group: 'Smart', scope: 'smart', defaultWidth: 10,
    get: (ctx, it, aux) => {
      if (!it) return formatDuration(ctx.totals.shootMin);
      if (it.scene) return formatDuration((it as ReportSceneInfo).durationMin);
      const day = smartDayOf(ctx, it);
      if (day) return formatDuration(day.shootMin);
      const scenes = smartScenesOf(ctx, it, aux?.sceneScope);
      return scenes.length ? formatDuration(scenes.reduce((sum, si) => sum + si.durationMin, 0)) : '';
    },
  },
  {
    key: 'breakTime', label: 'Break Time', group: 'Smart', scope: 'smart', defaultWidth: 10,
    get: (ctx, it, aux) => {
      if (!it) return formatDuration(ctx.totals.breakMin);
      const day = smartDayOf(ctx, it);
      if (day) return formatDuration(day.breakMin);
      const sections = new Set(smartScenesOf(ctx, it, aux?.sceneScope).map(si => si.sectionIndex));
      return sections.size
        ? formatDuration(ctx.dayInfos.reduce((sum, d) => sections.has(d.section.index) ? sum + d.breakMin : sum, 0))
        : '';
    },
  },
  {
    key: 'smartPages', label: 'Total Pages', group: 'Smart', scope: 'smart', align: 'center', defaultWidth: 10,
    get: (ctx, it, aux) => {
      if (!it) return formatPageCount(ctx.totals.pages);
      if (it.scene) return formatPageCount((it as ReportSceneInfo).scene.pageCountDecimal || 0);
      const day = smartDayOf(ctx, it);
      if (day) return formatPageCount(day.totalPages);
      const scenes = smartScenesOf(ctx, it, aux?.sceneScope);
      return scenes.length ? formatPageCount(scenes.reduce((sum, si) => sum + (si.scene.pageCountDecimal || 0), 0)) : '';
    },
  },
  {
    key: 'smartElementCount', label: 'Element Count', group: 'Smart', scope: 'smart', align: 'center', defaultWidth: 8,
    get: (ctx, it, aux) => {
      if (!it) return s(distinctElementsIn(ctx, ctx.sceneInfos));
      if (it.scene) return s(distinctElementsIn(ctx, [it as ReportSceneInfo]));
      const day = smartDayOf(ctx, it);
      if (day) return s(distinctElementsIn(ctx, ctx.sceneInfos.filter(si => si.sectionIndex === day.section.index)));
      if (typeof it.key === 'string' && it.label !== undefined && Array.isArray(it.items)) {
        const seen = new Set<string>();
        for (const si of smartScenesOf(ctx, it, aux?.sceneScope)) {
          for (const v of ctx.sceneFieldItems(si.scene, it.key)) {
            const k = v.trim().toLowerCase();
            if (k) seen.add(k);
          }
        }
        return s(seen.size);
      }
      return s(1); // element/cast item → itself
    },
  },
  {
    key: 'smartSceneCount', label: 'Scene Count', group: 'Smart', scope: 'smart', align: 'center', defaultWidth: 8,
    get: (ctx, it, aux) => {
      if (!it) return s(ctx.totals.scenes);
      if (it.scene) return s(1);
      const day = smartDayOf(ctx, it);
      if (day) return s(day.sceneCount);
      return s(smartScenesOf(ctx, it, aux?.sceneScope).length);
    },
  },
  {
    key: 'smartViolationCount', label: 'Violation Count', group: 'Smart', scope: 'smart', align: 'center', defaultWidth: 8,
    get: (ctx, it, aux) => {
      if (!it) return s(ctx.totalViolations);
      return s(violationsOf(ctx, it, aux?.sceneScope).length);
    },
  },
  {
    // Plain (NOT multiValue) — violation messages contain commas and
    // applyItemAffixes would split them apart.
    key: 'smartViolations', label: 'Violation Details', group: 'Smart', scope: 'smart', defaultWidth: 40,
    get: (ctx, it, aux) => {
      const list = it ? violationsOf(ctx, it, aux?.sceneScope) : allViolations(ctx);
      return list.map(v => v.message).join('; ');
    },
  },
];

// ---- budget (roadmap 334) ----------------------------------------------------
// ONE field family for the budget report collections (`budgetCategories` /
// `budgetAccounts` / `budgetLines` / `budgetLinesOfAccount`) plus the
// document-wide totals used by the cover / Budget Health templates. Every get
// reads `ctx.budget` (the canonical computeBudget read model) and blanks when
// the project has no budget — never crashes, never does budget arithmetic
// beyond a display ratio.

function budgetLineItem(it: any): ComputedBudgetLine | undefined {
  return it && it.line && it.account && it.category && typeof it.totalCents === 'number'
    ? it as ComputedBudgetLine
    : undefined;
}

function budgetAccountItem(it: any): ReportBudgetAccountItem | undefined {
  return it && it.account && it.totals && !it.line ? it as ReportBudgetAccountItem : undefined;
}

function budgetCategoryItem(it: any): ReportBudgetCategoryItem | undefined {
  return it && it.category && it.totals && !it.account ? it as ReportBudgetCategoryItem : undefined;
}

function budgetMoney(ctx: ReportCtx, cents: number | undefined, symbol?: string): string {
  // Wrong-context fields (a line field read on a category, an item field at
  // top level) must blank, not print a formatted zero.
  if (!ctx.budget || cents == null) return '';
  return formatMoney(cents, symbol ? { ...ctx.budget.settings, currencySymbol: symbol } : ctx.budget.settings);
}

function budgetPercent(ctx: ReportCtx, cents: number | undefined): string {
  const grand = ctx.budget?.totals.grandTotalCents || 0;
  return grand === 0 ? formatPercent(0, 1) : formatPercent(((cents || 0) / grand) * 100, 1);
}

function budgetEntryOf(it: any): { number: string; name: string; notes?: string } {
  const line = budgetLineItem(it);
  if (line) return { number: line.account.number, name: line.account.name, notes: line.account.notes };
  const account = budgetAccountItem(it);
  if (account) return { number: account.account.number, name: account.account.name, notes: account.account.notes };
  const category = budgetCategoryItem(it);
  if (category) return { number: category.category.number, name: category.category.name, notes: category.category.notes };
  return { number: '', name: '' };
}

const BUDGET_FIELDS: ReportFieldDef[] = [
  // Document-wide totals (cover text, Budget Health).
  { key: 'budgetGrandTotal', label: 'Grand Total', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 14, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.grandTotalCents) },
  { key: 'budgetBaseTotal', label: 'Subtotal (base)', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 14, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.baseCents) },
  { key: 'budgetAtl', label: 'Above the Line', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, separator: true, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.byGroup.atl) },
  { key: 'budgetBtl', label: 'Below the Line', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.byGroup.btl) },
  { key: 'budgetPost', label: 'Post Production', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.byGroup.post) },
  { key: 'budgetFringes', label: 'Fringes', group: 'Budget', scope: 'budget', budgetKinds: ['line'], budgetDocument: true, align: 'right', money: true, multiValue: true, defaultWidth: 12, separator: true, get: (ctx, it) => {
    const line = budgetLineItem(it);
    // Per-line use prints the applied fringe names; document use prints the
    // budget's fringe total (one field, context-aware like the smart family).
    if (line) return line.fringes.map(f => f.name).join(', ');
    return budgetMoney(ctx, ctx.budget?.totals.fringeCents);
  } },
  { key: 'budgetFringeTotal', label: 'Fringe Total', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], align: 'right', money: true, defaultWidth: 12, get: (ctx, it) => {
    const line = budgetLineItem(it);
    if (line) return budgetMoney(ctx, line.fringeCents);
    const account = budgetAccountItem(it);
    if (account) return budgetMoney(ctx, account.totals.fringeCents);
    return budgetMoney(ctx, budgetCategoryItem(it)?.totals.fringeCents);
  } },
  { key: 'budgetContingency', label: 'Contingency & Markups', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.ordinaryAdjustmentCents ?? ctx.budget?.totals.markupCents) },
  { key: 'budgetGrossTotal', label: 'Gross Budget', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 14, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.grossTotalCents) },
  { key: 'budgetEstimatedIncentives', label: 'Estimated Incentives', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 14, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.estimatedIncentiveCents) },
  { key: 'budgetNet', label: 'Net', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, get: (ctx) => budgetMoney(ctx, ctx.budget?.totals.netTotalCents ?? ctx.budget?.totals.grandTotalCents) },
  { key: 'budgetCostPerShootDay', label: 'Cost per Shoot Day', group: 'Budget', scope: 'budget', align: 'right', money: true, defaultWidth: 12, get: (ctx) => {
    const days = ctx.totals.shootDays;
    const grand = ctx.budget?.totals.grandTotalCents;
    return days > 0 && grand != null ? budgetMoney(ctx, Math.round(grand / days)) : '';
  } },
  // Per-item fields (budget category/account/line collections).
  { key: 'budgetCategoryNumber', label: 'Category #', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], align: 'center', defaultWidth: 8, get: (_c, it) => {
    const line = budgetLineItem(it);
    if (line) return s(line.category.number);
    const account = budgetAccountItem(it);
    if (account) return s(account.category.number);
    const category = budgetCategoryItem(it);
    return s(category?.category.number);
  } },
  { key: 'budgetCategoryName', label: 'Category', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], defaultWidth: 22, get: (_c, it) => {
    const line = budgetLineItem(it);
    if (line) return s(line.category.name);
    const account = budgetAccountItem(it);
    if (account) return s(account.category.name);
    return s(budgetCategoryItem(it)?.category.name);
  } },
  { key: 'budgetAccountNumber', label: 'Account #', group: 'Budget Items', scope: 'budget', budgetKinds: ['account', 'line'], align: 'center', defaultWidth: 8, get: (_c, it) => s(budgetEntryOf(it).number) },
  { key: 'budgetAccountName', label: 'Account', group: 'Budget Items', scope: 'budget', budgetKinds: ['account', 'line'], defaultWidth: 24, get: (_c, it) => s(budgetEntryOf(it).name) },
  { key: 'budgetDescription', label: 'Description', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], defaultWidth: 28, get: (_c, it) => {
    const line = budgetLineItem(it);
    if (line) return s(line.line.description);
    const account = budgetAccountItem(it);
    if (account) return s(account.account.name);
    return s(budgetCategoryItem(it)?.category.name);
  } },
  { key: 'budgetQty', label: 'Qty', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], align: 'right', defaultWidth: 6, get: (_c, it) => {
    const line = budgetLineItem(it);
    return line ? s(line.qty) : '';
  } },
  { key: 'budgetUnit', label: 'Unit', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], align: 'center', defaultWidth: 7, get: (ctx, it) => {
    const line = budgetLineItem(it);
    if (!line) return '';
    const unit = (ctx.budget?.budget.units || []).find(u => u.id === line.line.unit);
    return s(unit?.name || line.line.unit);
  } },
  { key: 'budgetRate', label: 'Rate', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], align: 'right', money: true, defaultWidth: 10, get: (ctx, it) => {
    const line = budgetLineItem(it);
    return line ? budgetMoney(ctx, line.rateCents, line.currencySymbol) : '';
  } },
  { key: 'budgetMultiplier', label: 'Multiplier', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], align: 'right', defaultWidth: 7, get: (_c, it) => {
    const line = budgetLineItem(it);
    return line ? s(line.multiplier) : '';
  } },
  { key: 'budgetCurrency', label: 'Currency', group: 'Budget Items', scope: 'budget', budgetKinds: ['line'], align: 'center', defaultWidth: 7, get: (_c, it) => {
    const line = budgetLineItem(it);
    return line ? s(line.currency) : '';
  } },
  { key: 'budgetLineTotal', label: 'Total', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], align: 'right', money: true, defaultWidth: 12, separator: true, get: (ctx, it) => {
    const line = budgetLineItem(it);
    if (line) return budgetMoney(ctx, line.totalCents);
    const account = budgetAccountItem(it);
    if (account) return budgetMoney(ctx, account.totals.totalCents);
    return budgetMoney(ctx, budgetCategoryItem(it)?.totals.totalCents);
  } },
  { key: 'budgetLineTotalBase', label: 'Total (base)', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], align: 'right', money: true, defaultWidth: 12, get: (ctx, it) => {
    const line = budgetLineItem(it);
    if (line) return budgetMoney(ctx, line.baseCents);
    const account = budgetAccountItem(it);
    if (account) return budgetMoney(ctx, account.totals.baseCents);
    return budgetMoney(ctx, budgetCategoryItem(it)?.totals.baseCents);
  } },
  { key: 'budgetPercentOfGrand', label: '% of Grand Total', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], align: 'right', defaultWidth: 10, get: (ctx, it) => {
    const line = budgetLineItem(it);
    if (line) return budgetPercent(ctx, line.totalCents);
    const account = budgetAccountItem(it);
    if (account) return budgetPercent(ctx, account.totals.totalCents);
    const category = budgetCategoryItem(it);
    return category ? formatPercent(category.totals.percentOfGrand, 1) : '';
  } },
  { key: 'budgetNotes', label: 'Notes', group: 'Budget Items', scope: 'budget', budgetKinds: ['category', 'account', 'line'], defaultWidth: 24, get: (_c, it) => {
    const line = budgetLineItem(it);
    if (line) return s(line.line.notes || '');
    return s(budgetEntryOf(it).notes || '');
  } },
];

// ---- cost tracking (roadmap 334 phase 2) ------------------------------------

/** Type guards: the collections resolve to raw project objects, so the field
 *  family checks shape rather than trusting the item's source block. */
function costRowItem(it: any): CostRow | undefined {
  return it && typeof it.key === 'string' && typeof it.efcCents === 'number' ? it as CostRow : undefined;
}

function expenseItem(it: any): Expense | undefined {
  return it && typeof it.date === 'string' && typeof it.amountCents === 'number' && typeof it.status === 'string' ? it as Expense : undefined;
}

function purchaseOrderItem(it: any): PurchaseOrder | undefined {
  return it && typeof it.number === 'string' && typeof it.amountCents === 'number' && typeof it.status === 'string' ? it as PurchaseOrder : undefined;
}

function poAccountLabel(ctx: ReportCtx, po: PurchaseOrder): string {
  const account = (ctx.project.budget?.accounts || []).find(a => a.id === po.accountId);
  return account ? `${account.number} ${account.name}`.trim() : '';
}

const COST_FIELDS: ReportFieldDef[] = [
  // Cost report document totals (cover / summary text).
  { key: 'crBudgetTotal', label: 'Cost Report Budget', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 12, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.budgetCents) },
  { key: 'crActualTotal', label: 'Actual', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 12, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.actualCents) },
  { key: 'crCommittedTotal', label: 'Committed', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 12, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.committedCents) },
  { key: 'crEtcTotal', label: 'ETC', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 10, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.etcCents) },
  { key: 'crEfcTotal', label: 'EFC', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 12, separator: true, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.efcCents) },
  { key: 'crVarianceTotal', label: 'Variance', group: 'Cost Report', scope: 'costReport', align: 'right', money: true, defaultWidth: 12, get: ctx => budgetMoney(ctx, ctx.costReport?.totals.varianceCents) },
  { key: 'crPercentUsedTotal', label: '% Used', group: 'Cost Report', scope: 'costReport', align: 'right', defaultWidth: 8, get: ctx => ctx.costReport ? formatPercent(ctx.costReport.totals.percentUsed, 1) : '' },
  { key: 'crAsOf', label: 'As Of', group: 'Cost Report', scope: 'costReport', defaultWidth: 10, get: ctx => s(ctx.costReport?.asOf) },
  // Cost report rows (category / account / line / Unallocated).
  { key: 'crNumber', label: 'Account #', group: 'Cost Report Items', scope: 'costReport', align: 'center', defaultWidth: 8, get: (_c, it) => s(costRowItem(it)?.number) },
  { key: 'crName', label: 'Account / Description', group: 'Cost Report Items', scope: 'costReport', defaultWidth: 26, get: (_c, it) => s(costRowItem(it)?.name) },
  { key: 'crKind', label: 'Row Type', group: 'Cost Report Items', scope: 'costReport', defaultWidth: 10, get: (_c, it) => s(costRowItem(it)?.kind) },
  { key: 'crBudget', label: 'Budget', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.budgetCents) },
  { key: 'crActual', label: 'Actual', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.actualCents) },
  { key: 'crActualAsOf', label: 'Actual (as of)', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.actualAsOfCents) },
  { key: 'crCommitted', label: 'Committed', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.committedCents) },
  { key: 'crEtc', label: 'ETC', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 10, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.etcCents) },
  { key: 'crEfc', label: 'EFC', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.efcCents) },
  { key: 'crVariance', label: 'Variance', group: 'Cost Report Items', scope: 'costReport', align: 'right', money: true, defaultWidth: 11, separator: true, get: (ctx, it) => budgetMoney(ctx, costRowItem(it)?.varianceCents) },
  { key: 'crPercentUsed', label: '% Used', group: 'Cost Report Items', scope: 'costReport', align: 'right', defaultWidth: 8, get: (_c, it) => {
    const row = costRowItem(it);
    return row ? formatPercent(row.percentUsed, 1) : '';
  } },
  { key: 'crReason', label: 'ETC Reason', group: 'Cost Report Items', scope: 'costReport', defaultWidth: 22, get: (_c, it) => s(costRowItem(it)?.etcReason) },

  // Expenses.
  { key: 'expenseDate', label: 'Date', group: 'Expenses', scope: 'expenses', defaultWidth: 10, get: (_c, it) => s(expenseItem(it)?.date) },
  { key: 'expenseDescription', label: 'Description', group: 'Expenses', scope: 'expenses', defaultWidth: 26, get: (_c, it) => s(expenseItem(it)?.description) },
  { key: 'expenseAccount', label: 'Account', group: 'Expenses', scope: 'expenses', defaultWidth: 20, get: (ctx, it) => {
    const expense = expenseItem(it);
    return expense ? expenseAccountLabel(ctx.project, expense) : '';
  } },
  { key: 'expenseVendor', label: 'Vendor', group: 'Expenses', scope: 'expenses', defaultWidth: 18, get: (_c, it) => s(expenseItem(it)?.vendor) },
  { key: 'expenseAmount', label: 'Amount', group: 'Expenses', scope: 'expenses', align: 'right', money: true, defaultWidth: 11, separator: true, get: (ctx, it) => budgetMoney(ctx, expenseItem(it)?.amountCents) },
  { key: 'expenseStatus', label: 'Status', group: 'Expenses', scope: 'expenses', defaultWidth: 10, get: (_c, it) => s(expenseItem(it)?.status) },
  { key: 'expenseMethod', label: 'Method', group: 'Expenses', scope: 'expenses', defaultWidth: 10, get: (_c, it) => s(expenseItem(it)?.method) },
  { key: 'expensePo', label: 'PO', group: 'Expenses', scope: 'expenses', defaultWidth: 10, get: (ctx, it) => {
    const expense = expenseItem(it);
    const po = expense?.poId ? (ctx.project.purchaseOrders || []).find(p => p.id === expense.poId) : undefined;
    return s(po?.number);
  } },
  { key: 'expenseCurrency', label: 'Currency', group: 'Expenses', scope: 'expenses', defaultWidth: 8, get: (_c, it) => s(expenseItem(it)?.currency) },
  { key: 'expenseDay', label: 'Day', group: 'Expenses', scope: 'expenses', defaultWidth: 8, get: (_c, it) => {
    const expense = expenseItem(it);
    if (!expense) return '';
    return expense.dayNumber != null ? String(expense.dayNumber) : s(expense.dayDate);
  } },
  { key: 'expenseNotes', label: 'Notes', group: 'Expenses', scope: 'expenses', defaultWidth: 22, get: (_c, it) => s(expenseItem(it)?.notes) },
  { key: 'expenseReceiptUrl', label: 'Receipt', group: 'Expenses', scope: 'expenses', defaultWidth: 18, link: true, linkKind: 'url', get: (_c, it) => s(expenseItem(it)?.receiptUrl) },

  // Purchase orders.
  { key: 'poNumber', label: 'PO #', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 10, get: (_c, it) => s(purchaseOrderItem(it)?.number) },
  { key: 'poVendor', label: 'Vendor', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 18, get: (_c, it) => s(purchaseOrderItem(it)?.vendor) },
  { key: 'poDescription', label: 'Description', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 24, get: (_c, it) => s(purchaseOrderItem(it)?.description) },
  { key: 'poIssuedDate', label: 'Issued', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 10, get: (_c, it) => s(purchaseOrderItem(it)?.issuedDate) },
  { key: 'poAccount', label: 'Account', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 20, get: (ctx, it) => {
    const po = purchaseOrderItem(it);
    return po ? poAccountLabel(ctx, po) : '';
  } },
  { key: 'poAmount', label: 'Amount', group: 'Purchase Orders', scope: 'purchaseOrders', align: 'right', money: true, defaultWidth: 11, separator: true, get: (ctx, it) => budgetMoney(ctx, purchaseOrderItem(it)?.amountCents) },
  { key: 'poStatus', label: 'Status', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 10, get: (_c, it) => s(purchaseOrderItem(it)?.status) },
  { key: 'poNotes', label: 'Notes', group: 'Purchase Orders', scope: 'purchaseOrders', defaultWidth: 22, get: (_c, it) => s(purchaseOrderItem(it)?.notes) },

  // Day rollups (inside a days repeat / table).
  { key: 'dayExpenseTotal', label: 'Expenses', group: 'Day Costs', scope: 'days', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => {
    const day = it as ReportDayInfo;
    if (!day || typeof day.date !== 'string') return '';
    const summary = summarizeExpenses(expensesForDay(ctx.project, { date: day.date, chronoDay: day.chronoDay }));
    return budgetMoney(ctx, summary.plannedCents + summary.committedCents + summary.actualCents);
  } },
  { key: 'dayActualTotal', label: 'Actual', group: 'Day Costs', scope: 'days', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => {
    const day = it as ReportDayInfo;
    if (!day || typeof day.date !== 'string') return '';
    const summary = summarizeExpenses(expensesForDay(ctx.project, { date: day.date, chronoDay: day.chronoDay }));
    return budgetMoney(ctx, summary.actualCents);
  } },
  { key: 'dayCommittedTotal', label: 'Committed', group: 'Day Costs', scope: 'days', align: 'right', money: true, defaultWidth: 11, get: (ctx, it) => {
    const day = it as ReportDayInfo;
    if (!day || typeof day.date !== 'string') return '';
    const summary = summarizeExpenses(expensesForDay(ctx.project, { date: day.date, chronoDay: day.chronoDay }));
    return budgetMoney(ctx, summary.committedCents);
  } },
];

// ---- registry ----------------------------------------------------------------

function buildCategorySceneFields(project: Project): ReportFieldDef[] {
  const out: ReportFieldDef[] = [];
  const hidden = new Set(project.hiddenCategories || []);
  const baseKeys = new Set(SCENE_FIELDS.map(f => f.key));
  const listLabel = (label: string, multi: boolean) => `${label}${multi ? ' List' : ''}`;
  for (const cat of ELEMENT_CATEGORIES) {
    if (cat.key === 'cast' || cat.key === 'set' || baseKeys.has(cat.key) || hidden.has(cat.key)) continue;
    out.push({
      key: cat.key,
      label: listLabel(getLabel(cat.key, cat.label, project.categoryLabels), isMultiValue(cat.key, project.customCategories)),
      group: 'Breakdown',
      scope: 'scenes',
      multiValue: isMultiValue(cat.key, project.customCategories),
      defaultWidth: 16,
      get: (_c, it: ReportSceneInfo) => s((it.scene as any)[cat.key]),
    });
  }
  for (const c of project.customCategories || []) {
    if (hidden.has(c.key)) continue;
    out.push({
      key: c.key,
      label: listLabel(c.label, isMultiValue(c.key, project.customCategories)),
      group: 'Breakdown',
      scope: 'scenes',
      multiValue: isMultiValue(c.key, project.customCategories),
      defaultWidth: 16,
      get: (_c, it: ReportSceneInfo) => s((it.scene as any)[c.key]),
    });
  }
  return out;
}

/**
 * Per-type element columns — one `Total {Type} Days` + `{Type} Day List` pair
 * per CUSTOM day type (work/hold/travel already have the built-in trio; Day
 * Off and non-attachable types can't carry elements). Gated to types actually
 * in use (≥1 statused/carded day in the ACTIVE calendar version) so defined-
 * but-unused types never clutter the pickers — re-marking a day re-adds the
 * field automatically. Values come from the element's `typeDayLists`
 * (computeElementStats → isElementMarked, status + cards). Keys are deduped
 * against every already-registered field so a type slug can never collide.
 */
function buildDayTypeElementFields(project: Project, existingKeys: Set<string>): ReportFieldDef[] {
  const out: ReportFieldDef[] = [];
  const activeCal = project.calendarVersions?.find(c => c.id === project.activeCalendarVersionId) || project.calendarVersions?.[0];
  const dates = activeCal?.nonShootDates || [];
  const inUse = (key: string) => dates.some(n => n.status === key || getStatusesWithLists(n).includes(key));
  const cap = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);
  for (const t of getDayTypes(project)) {
    if (t.key === 'work' || t.key === 'hold' || t.key === 'travel') continue;
    if (t.attachable === false) continue;
    if (!inUse(t.key)) continue;
    const totalKey = `total${cap(t.key)}Days`;
    const listKey = `${t.key}DayList`;
    if (existingKeys.has(totalKey) || existingKeys.has(listKey)) continue;
    out.push({
      key: totalKey, label: `Total ${t.label} Days`, group: 'Day Types', scope: 'elements', align: 'center', defaultWidth: 9, separator: true,
      get: (_c, it: ReportElementInfo) => s(it.typeDayLists?.[t.key]?.length || 0),
    });
    out.push({
      key: listKey, label: `${t.label} Day List`, group: 'Day Types', scope: 'elements', multiValue: true, dayList: true, defaultWidth: 24,
      get: (ctx, it: ReportElementInfo, aux) => formatDayList(it.typeDayLists?.[t.key] || [], aux?.dayFormat, dateKey(ctx)),
    });
  }
  return out;
}

export function getReportFieldDefs(project: Project): ReportFieldDef[] {
  const base = [
    ...SCENE_FIELDS,
    ...buildCategorySceneFields(project),
    ...ELEMENT_FIELDS,
    ...CAST_FIELDS,
    ...CATEGORY_FIELDS,
    ...VIOLATION_TYPE_FIELDS,
    ...DOCUMENT_FIELDS,
    ...DAY_FIELDS,
    ...DAY_TYPE_FIELDS,
    ...SUN_WEATHER_FIELDS,
    ...LOCATION_FIELDS,
    ...LOCATION_TYPE_FIELDS,
    ...CREW_FIELDS,
    ...DEPARTMENT_FIELDS,
    ...ELEMENT_CALL_FIELDS,
    ...DEPARTMENT_CALL_FIELDS,
    ...PRODUCTION_FIELDS,
    ...PROJECT_FIELDS,
    ...BUDGET_FIELDS,
    ...COST_FIELDS,
    ...REPORTED_FIELDS,
    ...SMART_FIELDS,
  ];
  const existing = new Set(base.map(f => f.key));
  return [...base, ...buildCallStageFields(project, existing), ...buildDayTypeElementFields(project, existing)];
}

/**
 * Legacy keys from before the attribute overhaul — resolve to their renamed
 * replacements so saved designs keep rendering. Aliases never shadow a real key.
 */
const LEGACY_FIELD_ALIASES: Record<string, string> = {
  shootDays: 'workDayList',
  workDays: 'totalWorkDays',
  holdDays: 'totalHoldDays',
  travelDays: 'totalTravelDays',
  startDate: 'workStart',
  finishDate: 'workFinish',
  castName: 'elementName',
  castWorkDays: 'totalWorkDays',
  castHoldDays: 'totalHoldDays',
  castTravelDays: 'totalTravelDays',
  castStartDate: 'workStart',
  castFinishDate: 'workFinish',
  dayShoot: 'shootTime',
  dayBreak: 'breakTime',
  duration: 'shootTime', // scene duration == smart Shoot Time for a scene item
};

export function getReportFieldMap(project: Project): Record<string, ReportFieldDef> {
  const map = Object.fromEntries(getReportFieldDefs(project).map(f => [f.key, f]));
  for (const [legacy, target] of Object.entries(LEGACY_FIELD_ALIASES)) {
    if (!map[legacy] && map[target]) map[legacy] = map[target];
  }
  return map;
}


export function reportFieldValueByKey(ctx: ReportCtx, fieldMap: Record<string, ReportFieldDef>, key: string, item: any, aux?: FieldAux): string {
  const def = fieldMap[key];
  if (!def) return '';
  return fieldValueSafe(def, ctx, item, aux);
}


/** Search-by-label-or-key shared by the palette search box and the text
 *  editor's token autocomplete — one source of truth for field filtering. */
export function searchReportFields(fields: ReportFieldDef[], query: string): ReportFieldDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return fields;
  // Matches the label, the key AND the GROUP name — typing `document` (or
  // `crew`, `breakdown`, …) lists every attribute of that group. Group names
  // only surface fields already in scope, so this can't re-introduce
  // suggestions that don't resolve where the caret is.
  return fields.filter(f =>
    f.label.toLowerCase().includes(q)
    || f.key.toLowerCase().includes(q)
    || f.group.toLowerCase().includes(q),
  );
}


/** Day-list field keys — the toolbar's day-format dropdown applies to these. */
export const DAY_LIST_FIELD_KEYS = new Set(['workDayList', 'holdDayList', 'travelDayList']);

// ---- token vocabulary (moved to reportTokens.ts / reportLookup.ts, roadmap 190) --
// Re-exported through this module (the ONE import site for report consumers) so
// existing `from '../lib/reportFields'` imports keep working unchanged.
export {
  applyItemAffixes, TOKEN_RE, parseToken, composeTokenKey,
  resolveReportTokens, resolveReportTokensHtml,
  fieldChipColor, tokenChipCss, tokenTagCss,
  decodeHtmlEntities,
  parseCellRefKey, composeCellRefKey, composeRelativeCellRefKey, cellRefTarget,
  cellRefChipMeta, cellRefAttributeItems, cellRefChain,
} from './reportTokens';
export type {
  TokenItemOpts, TokenResolveOptions, ChipColor,
  CellRefKey, CellRefContext, CellRefTarget, CellRefEditorInfo, CellRefChipMeta, CellRefAttributeItem,
} from './reportTokens';
export {
  ITEM_SCOPES, LOOKUP_PREFIX,
  composeLookupKey, parseLookupKey, elementLookupKey, splitElementLookupKey, lookupIdentityField,
  composeLookupPathKey, parseLookupPath, lookupTargetItem, referenceOffer, lookupReferenceLabel,
  buildLookupTokens, lookupAttributeFields, fieldsForScope, fieldScopeFor, GLOBAL_FIELD_SCOPES, isGlobalField,
  CHILD_NAVIGATION_ENABLED,
} from './reportLookup';
export type {
  LookupTokenItem, LookupDayRef, LookupNavHop, LookupPath, ParsedLookupKey, ReferenceOffer, ReferenceOfferChild,
} from './reportLookup';
