import { Project, Scene, ScheduleVersion, CalendarVersion, ScheduleRow, ProjectRule, CastMember, SceneRibbonColumn, SCENE_RIBBON_DEFAULTS, RibbonDesign, RibbonRow, CustomCategoryDef, SceneColorPalette, ColorRule, ReportBlock, ReportPageSetup, CrewRole, CrewPerson, ProductionInfo, ReportTextStyle, ProjectLocation, DayTypeDef, ScriptDocument, ScriptAnnotation, Budget, BudgetCategory, BudgetAccount, BudgetLine, BudgetSettings, BudgetLineSource, Expense, PurchaseOrder, DailyReport, DailyReportMealActual } from '../types';
import type { DailyReportActualScope, DailyReportActualField } from '../lib/dailyReport';
import type { PayAssignment, PaySettings } from '../lib/payTypes';
import type { ReportedScope } from '../lib/reportedDays';
import { caseReportPay } from './actions/reportPay';
import { caseReportRevision } from './actions/reportRevision';
import { generateUUID, makeBlankCalendarVersion } from '../lib/utils';
import { getBrowserTimeZone } from '../lib/timezones';
import { getDefaultRibbonRows, getDefaultColWidths, DEFAULT_COLOR_PALETTE } from '../lib/ribbonUtils';
import { DEFAULT_LOCATION_TYPES, LOCATION_BUILTIN_KEYS } from '../lib/locations';
import { ensurePinnedDaybreak, ensureAllScenesHaveRows } from './rows';
import { migrateCrewNamesToUpper } from '../lib/legacyMigration';
import {
  caseUpdateProject, caseAddScene, caseUpdateScene, caseDeleteScene, caseRestoreScene,
  caseEmptyTrash, caseSortScenes, caseSortScenesBy, caseInsertSceneAt, caseUpdateVersion, caseUpdateRow,
  caseNewVersion, caseDeleteVersion, caseRestoreVersionFromTrash, caseRenameVersion,
  caseSetActiveVersion, caseImportScenes,
  caseUpdateCalendarVersion, caseNewCalendarVersion, caseDeleteCalendarVersion,
  caseRenameCalendarVersion, caseSetActiveCalendarVersion, caseRestoreCalendarVersionFromTrash,
} from './actions/schedule';
import {
  caseAddRule, caseUpdateRule, caseDeleteRule, caseRestoreRuleFromTrash,
  caseAddCastMember, caseUpdateCastMember, caseDeleteCastMember,
  caseAddElement, caseUpdateElement, caseDeleteElement, caseMergeElements, caseRestoreElementFromTrash,
  caseAddCustomCategory, caseRenameCustomCategory, caseUpdateCustomCategory,
  caseDeleteCustomCategory, caseRestoreCategoryFromTrash, caseHideCategory, caseShowCategory,
  caseRestoreHiddenCategory, caseSetCategoryLabel, caseToggleElementLock,
} from './actions/breakdown';
import {
  caseUpdateSceneRibbon, caseAddRibbonDesign, caseUpdateRibbonDesign, caseDeleteRibbonDesign,
  caseRestoreRibbonFromTrash, caseSetRibbonCellPaddingV, caseSetRibbonCellPaddingH,
  caseSetRibbonEdgePadding, caseSetRibbonTextSize, caseRenameRibbonDesign, caseSetActiveRibbon,
  caseSetColorPalette, caseAddColorRule, caseUpdateColorRule, caseDeleteColorRule,
  caseRestoreColorRuleFromTrash, caseReorderColorRules,
} from './actions/design';
import {
  caseAddReportDesign, caseUpdateReportDesign, caseUpdateReportPage, caseUpdateReportPageSetup, caseRenameReportDesign,
  caseSetActiveReport, caseDeleteReportDesign, caseRestoreReportFromTrash,
  caseSetProductionInfo, caseAddCrewRole, caseRenameCrewRole, caseSetCrewRoleCategories, caseDeleteCrewRole,
  caseAddCrewPerson, caseUpdateCrewPerson, caseDeleteCrewPerson, caseReorderCrewPerson,
  caseRestoreCrewPersonFromTrash, caseSortCrewBy,
  caseAddLocationType, caseRenameLocationType, caseDeleteLocationType,
  caseAddLocation, caseUpdateLocation, caseDeleteLocation, caseRestoreLocation, caseSortLocationsBy,
  caseSetReportTextStyles, caseSetDayTypes,
} from './actions/reports';
import { getDefaultReportDesigns } from '../lib/reportTemplates';
import { DEFAULT_CREW_ROLES, reorderCrewRoles } from '../lib/crewCatalog';
import { DEFAULT_DAY_TYPES, DAY_TYPE_BUILTIN_KEYS } from '../lib/dayTypes';
import {
  caseSetScriptDocument, caseUpdateScriptDocument,
  caseAddScriptAnnotation, caseUpdateScriptAnnotation, caseRemoveScriptAnnotation,
} from './actions/script';
import {
  caseAddBudgetCategory, caseUpdateBudgetCategory, caseDeleteBudgetCategory,
  caseAddBudgetAccount, caseUpdateBudgetAccount, caseDeleteBudgetAccount,
  caseAddBudgetLine, caseUpdateBudgetLine, caseDeleteBudgetLine, caseBulkUpdateBudgetLines,
  caseLinkBudgetLine, caseUnlinkBudgetLine, casePinBudgetLine, caseUnpinBudgetLine,
  caseSetBudgetLibrary, caseRenameBudgetGlobal, caseUpdateBudgetSettings, caseApplyBudgetTemplate, caseImportBudget,
  caseNewBudgetVersion, caseRenameBudgetVersion, caseDeleteBudgetVersion,
  caseRestoreBudgetVersionFromTrash, caseSetActiveBudgetVersion,
  caseLockBudgetVersion, caseUnlockBudgetVersion, caseSetBudgetVersionExclusion,
} from './actions/budget';
import type { BudgetLibraryPayload } from './actions/budget';
import type { LocationUpdatesPatch } from './actions/locationUpdates';
import type { CrewPersonUpdatesPatch } from './actions/crewUpdates';
import {
  caseAddExpense, caseUpdateExpense, caseDeleteExpense, caseBulkAddExpenses,
  caseAddPurchaseOrder, caseUpdatePurchaseOrder, caseDeletePurchaseOrder,
} from './actions/cost';
import {
  caseStartDailyReport,
  caseSetDailyReportActual,
  caseSetDailyReportResourceActual,
  caseRegenerateDailyReport,
} from './actions/dailyReport';
import { migrateBudget, migrateCostTracking } from '../lib/budget/model';
import { snapshotSceneFields } from '../lib/script';

export const BUILTIN_SCENE_KEYS = new Set([
  'sceneNumber', 'pageCount', 'pageCountDecimal', 'scriptDay', 'intExt', 'set', 'dayNight',
  'description', 'cast', 'notes', 'backgroundActors', 'stunts', 'vehicles', 'props', 'wardrobe',
  'makeup', 'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept',
]);

export const PROTECTED_CATEGORIES = new Set(['cast', 'set', 'notes']);

export const DEFAULT_CATEGORY_LABELS: Record<string, string> = {
  cast: 'Cast',
  set: 'Sets',
  props: 'Props',
  backgroundActors: 'Background Actors',
  stunts: 'Stunts',
  vehicles: 'Vehicles',
  wardrobe: 'Wardrobe',
  makeup: 'Makeup & Hair',
  sfx: 'SFX',
  vfx: 'VFX',
  sound: 'Sound',
  music: 'Music / Playback',
  animalsAndWranglers: 'Animals & Wranglers',
  weapons: 'Weapons / Armoury',
  greenery: 'Greenery',
  artDept: 'Art Department',
  location: 'Location',
};

export function getSceneFieldValue(scene: Scene, category: string): string {
  if (BUILTIN_SCENE_KEYS.has(category)) {
    return String((scene as any)[category] ?? '');
  }
  return String((scene as any)[category] ?? '');
}

export function makeBlankProject(title = 'Untitled Project'): Project {
  const id = generateUUID();
  const defaultDesign: RibbonDesign = {
    id: generateUUID(),
    name: 'Default',
    colWidths: getDefaultColWidths(),
    rows: getDefaultRibbonRows(),
    createdAt: Date.now(),
    cellPaddingV: 3,
    cellPaddingH: 3,
    edgePadding: 3,
  };
  const defaultReports = getDefaultReportDesigns();
  const defaultReport = defaultReports[0];
  const blankCalendar = makeBlankCalendarVersion('c01');
  return {
    id,
    title,
    draftNumber: '1',
    scenes: [],
    versions: [{
      id,
      name: 'v01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      rows: [{
        id: generateUUID(),
        type: 'DAYBREAK',
        containerId: 1,
        order: 0,
        daybreakLabel: 'DAYBREAK',
        daybreakCallTime: '08:00',
        pinned: true,
      }],
    }],
    activeVersionId: id,
    calendarVersions: [blankCalendar],
    activeCalendarVersionId: blankCalendar.id,
    trash: [],
    versionTrash: [],
    rulesTrash: [],
    colorRulesTrash: [],
    ribbonTrash: [],
    rules: [],
    castMembers: [],
    customCategories: [],
    hiddenCategories: [],
    categoryLabels: {},
    elementsTrash: [],
    categoryTrash: [],
    breakdownElements: {},
    sceneRibbon: SCENE_RIBBON_DEFAULTS,
    ribbonDesigns: [defaultDesign],
    activeRibbonId: defaultDesign.id,
    colorPalette: DEFAULT_COLOR_PALETTE,
    productionInfo: { timezone: getBrowserTimeZone() },
    crewRoles: DEFAULT_CREW_ROLES,
    crew: {},
    crewTrash: [],
    locationTypes: DEFAULT_LOCATION_TYPES,
    locations: [],
    locationsTrash: [],
    dayTypes: DEFAULT_DAY_TYPES,
    reportDesigns: defaultReports,
    activeReportId: defaultReport.id,
    reportTrash: [],
  };
}

export type Action =
  | { type: 'LOAD'; payload: Project }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'BATCH_START' }
  | { type: 'BATCH_COMMIT' }
  | { type: 'UPDATE_PROJECT', payload: Partial<Project> }
  | { type: 'ADD_SCENE', payload: Scene }
  | { type: 'UPDATE_SCENE', payload: Partial<Scene> & { id: string } }
  | { type: 'DELETE_SCENE', payload: string }
  | { type: 'RESTORE_SCENE', payload: string }
  | { type: 'EMPTY_TRASH' }
  | { type: 'RESTORE_VERSION_FROM_TRASH', payload: string }
  | { type: 'SORT_SCENES' }
  | { type: 'SORT_SCENES_BY', payload: { key: string, direction: 'asc' | 'desc' } }
  | { type: 'INSERT_SCENE_AT', payload: { index: number; scene: Scene } }
  | { type: 'UPDATE_VERSION', payload: Partial<ScheduleVersion> & { id: string } }
  | { type: 'UPDATE_ROW', payload: { versionId: string; rowId: string; updates: Partial<ScheduleRow> } }
  | { type: 'NEW_VERSION', payload: { name: string, cloneFromId?: string | null, id?: string } }
  | { type: 'DELETE_VERSION', payload: string }
  | { type: 'RENAME_VERSION', payload: { id: string, name: string } }
  | { type: 'SET_ACTIVE_VERSION', payload: string }
  | { type: 'UPDATE_CALENDAR_VERSION', payload: Partial<CalendarVersion> & { id: string } }
  | { type: 'NEW_CALENDAR_VERSION', payload: { name: string, cloneFromId?: string | null, id?: string } }
  | { type: 'DELETE_CALENDAR_VERSION', payload: string }
  | { type: 'RESTORE_CALENDAR_VERSION_FROM_TRASH', payload: string }
  | { type: 'RENAME_CALENDAR_VERSION', payload: { id: string, name: string } }
  | { type: 'SET_ACTIVE_CALENDAR_VERSION', payload: string }
  | { type: 'IMPORT_SCENES', payload: Scene[] }
  | { type: 'ADD_RULE'; payload: ProjectRule }
  | { type: 'UPDATE_RULE'; payload: ProjectRule }
  | { type: 'DELETE_RULE'; payload: string }
  | { type: 'RESTORE_RULE_FROM_TRASH'; payload: string }
  | { type: 'ADD_CAST_MEMBER'; payload: CastMember }
  | { type: 'UPDATE_CAST_MEMBER'; payload: CastMember }
  | { type: 'DELETE_CAST_MEMBER'; payload: string }
  | { type: 'ADD_CUSTOM_CATEGORY'; payload: CustomCategoryDef }
  | { type: 'UPDATE_CUSTOM_CATEGORY'; payload: { key: string } & Partial<Omit<CustomCategoryDef, 'key'>> }
  | { type: 'RENAME_CUSTOM_CATEGORY'; payload: { key: string; label: string } }
  | { type: 'DELETE_CUSTOM_CATEGORY'; payload: string }
  | { type: 'RESTORE_CATEGORY_FROM_TRASH'; payload: string }
  | { type: 'HIDE_CATEGORY'; payload: string }
  | { type: 'SHOW_CATEGORY'; payload: string }
  | { type: 'RESTORE_HIDDEN_CATEGORY'; payload: string }
  | { type: 'SET_CATEGORY_LABEL'; payload: { key: string; label: string } }
  | { type: 'TOGGLE_ELEMENT_LOCK'; payload: { category: string; id: string } }
  | { type: 'ADD_ELEMENT'; payload: { category: string; element: { id: string; name: string; boardId?: string } } }
  | { type: 'UPDATE_ELEMENT'; payload: { category: string; id: string; updates: { id?: string; name?: string; boardId?: string } } }
  | { type: 'DELETE_ELEMENT'; payload: { category: string; id: string } }
  | { type: 'MERGE_ELEMENTS'; payload: { category: string; renames: { oldName: string; newName: string }[]; removes: { id: string; name: string; toTrash: boolean }[]; adds: { id: string; name: string; boardId?: string }[] } }
  | { type: 'RESTORE_ELEMENT_FROM_TRASH'; payload: string }
  | { type: 'UPDATE_SCENE_RIBBON'; payload: SceneRibbonColumn[] }
  | { type: 'ADD_RIBBON_DESIGN'; payload: { name: string; cloneFromId?: string; rows?: RibbonRow[]; colWidths?: number[]; cellPaddingV?: number; cellPaddingH?: number; edgePadding?: number; textSize?: number; id?: string } }
  | { type: 'UPDATE_RIBBON_DESIGN'; payload: { id: string; rows: RibbonRow[]; colWidths: number[] } }
  | { type: 'DELETE_RIBBON_DESIGN'; payload: string }
  | { type: 'RENAME_RIBBON_DESIGN'; payload: { id: string; name: string } }
  | { type: 'SET_ACTIVE_RIBBON'; payload: string }
  | { type: 'RESTORE_RIBBON_FROM_TRASH'; payload: string }
  | { type: 'SET_RIBBON_CELL_PADDING_V'; payload: { id: string; cellPaddingV: number } }
  | { type: 'SET_RIBBON_CELL_PADDING_H'; payload: { id: string; cellPaddingH: number } }
  | { type: 'SET_RIBBON_EDGE_PADDING'; payload: { id: string; edgePadding: number } }
  | { type: 'SET_RIBBON_TEXT_SIZE'; payload: { id: string; textSize: number } }
  | { type: 'SET_COLOR_PALETTE'; payload: SceneColorPalette }
  | { type: 'ADD_COLOR_RULE'; payload: ColorRule }
  | { type: 'UPDATE_COLOR_RULE'; payload: ColorRule }
  | { type: 'DELETE_COLOR_RULE'; payload: string }
  | { type: 'RESTORE_COLOR_RULE_FROM_TRASH'; payload: string }
  | { type: 'REORDER_COLOR_RULES'; payload: ColorRule[] }
  // Reports Designer + Production Info
  | { type: 'ADD_REPORT_DESIGN'; payload: { name: string; cloneFromId?: string; blocks?: ReportBlock[]; page?: 'portrait' | 'landscape'; pageSetup?: ReportPageSetup; id?: string; header?: ReportBlock[]; footer?: ReportBlock[]; headerSkipFirst?: boolean; footerSkipFirst?: boolean; reportedScope?: ReportedScope | null } }
  | { type: 'UPDATE_REPORT_DESIGN'; payload: { id: string; blocks?: ReportBlock[]; header?: ReportBlock[]; footer?: ReportBlock[]; headerSkipFirst?: boolean; footerSkipFirst?: boolean; reportedScope?: ReportedScope | null } }
  | { type: 'UPDATE_REPORT_PAGE'; payload: { id: string; page: 'portrait' | 'landscape' } }
  | { type: 'UPDATE_REPORT_PAGE_SETUP'; payload: { id: string; pageSetup: ReportPageSetup } }
  | { type: 'RENAME_REPORT_DESIGN'; payload: { id: string; name: string } }
  | { type: 'SET_ACTIVE_REPORT'; payload: string }
  | { type: 'DELETE_REPORT_DESIGN'; payload: string }
  | { type: 'RESTORE_REPORT_FROM_TRASH'; payload: string }
  | { type: 'SET_PRODUCTION_INFO'; payload: Partial<ProductionInfo> }
  | { type: 'SET_REPORT_TEXT_STYLES'; payload: ReportTextStyle[] }
  | { type: 'ADD_CREW_ROLE'; payload: { role: CrewRole } }
  | { type: 'RENAME_CREW_ROLE'; payload: { key: string; label: string } }
  | { type: 'SET_CREW_ROLE_CATEGORIES'; payload: { key: string; categories?: string[] } }
  | { type: 'DELETE_CREW_ROLE'; payload: string }
  | { type: 'ADD_CREW_PERSON'; payload: { role: string; person: CrewPerson } }
  | { type: 'UPDATE_CREW_PERSON'; payload: { role: string; id: string; updates: CrewPersonUpdatesPatch; toRole?: string } }
  | { type: 'DELETE_CREW_PERSON'; payload: { role: string; id: string } }
  | { type: 'REORDER_CREW_PERSON'; payload: { role: string; id: string; dir: -1 | 1 } }
  | { type: 'RESTORE_CREW_PERSON_FROM_TRASH'; payload: string }
  | { type: 'SORT_CREW_BY'; payload: { key: 'role' | 'name' | 'phone' | 'email'; direction: 'asc' | 'desc' } }
  | { type: 'ADD_LOCATION_TYPE'; payload: { type: CrewRole } }
  | { type: 'RENAME_LOCATION_TYPE'; payload: { key: string; label: string } }
  | { type: 'DELETE_LOCATION_TYPE'; payload: string }
  | { type: 'ADD_LOCATION'; payload: { location: ProjectLocation } }
  | { type: 'UPDATE_LOCATION'; payload: { id: string; updates: LocationUpdatesPatch } }
  | { type: 'DELETE_LOCATION'; payload: string }
  | { type: 'RESTORE_LOCATION'; payload: string }
  | { type: 'SORT_LOCATIONS_BY'; payload: { key: 'type' | 'name' | 'address' | 'contactName' | 'phone' | 'email'; direction: 'asc' | 'desc' } }
  | { type: 'SET_DAY_TYPES'; payload: { dayTypes: DayTypeDef[] } }
  | { type: 'SET_SCRIPT_DOCUMENT'; payload: { document: ScriptDocument; baseline?: ScriptDocument } }
  | { type: 'UPDATE_SCRIPT_DOCUMENT'; payload: { document: ScriptDocument } }
  | { type: 'ADD_SCRIPT_ANNOTATION'; payload: { annotation: ScriptAnnotation } }
  | { type: 'UPDATE_SCRIPT_ANNOTATION'; payload: { id: string; updates: Partial<ScriptAnnotation> } }
  | { type: 'REMOVE_SCRIPT_ANNOTATION'; payload: string }
  // Budgeting (roadmap 334)
  | { type: 'ADD_BUDGET_CATEGORY'; payload: BudgetCategory }
  | { type: 'UPDATE_BUDGET_CATEGORY'; payload: { id: string; updates: Partial<BudgetCategory> } }
  | { type: 'DELETE_BUDGET_CATEGORY'; payload: string }
  | { type: 'ADD_BUDGET_ACCOUNT'; payload: BudgetAccount }
  | { type: 'UPDATE_BUDGET_ACCOUNT'; payload: { id: string; updates: Partial<BudgetAccount> } }
  | { type: 'DELETE_BUDGET_ACCOUNT'; payload: { id: string; reassignToId?: string } }
  | { type: 'ADD_BUDGET_LINE'; payload: BudgetLine }
  | { type: 'UPDATE_BUDGET_LINE'; payload: { id: string; updates: Partial<BudgetLine> } }
  | { type: 'DELETE_BUDGET_LINE'; payload: string }
  | { type: 'BULK_UPDATE_BUDGET_LINES'; payload: { updates: { id: string; updates: Partial<BudgetLine> }[] } }
  | { type: 'LINK_BUDGET_LINE'; payload: { lineId: string; source: BudgetLineSource } }
  | { type: 'UNLINK_BUDGET_LINE'; payload: { lineId: string; keepQty?: number } }
  | { type: 'PIN_BUDGET_LINE'; payload: { lineId: string; qty?: number } }
  | { type: 'UNPIN_BUDGET_LINE'; payload: string }
  | { type: 'SET_BUDGET_LIBRARY'; payload: BudgetLibraryPayload }
  | { type: 'RENAME_BUDGET_GLOBAL'; payload: { id: string; symbol: string } }
  | { type: 'UPDATE_BUDGET_SETTINGS'; payload: Partial<BudgetSettings> }
  | { type: 'APPLY_BUDGET_TEMPLATE'; payload: { key: 'blank' | 'feature'; budget?: Budget } }
  | { type: 'IMPORT_BUDGET'; payload: { budget: Budget } }
  | { type: 'NEW_BUDGET_VERSION'; payload: { name: string; cloneFromId?: string | null; id?: string } }
  | { type: 'RENAME_BUDGET_VERSION'; payload: { id: string; name: string } }
  | { type: 'DELETE_BUDGET_VERSION'; payload: string }
  | { type: 'RESTORE_BUDGET_VERSION_FROM_TRASH'; payload: string }
  | { type: 'SET_ACTIVE_BUDGET_VERSION'; payload: string }
  | { type: 'LOCK_BUDGET_VERSION'; payload: { id: string; pinned?: Record<string, number> } }
  | { type: 'UNLOCK_BUDGET_VERSION'; payload: string }
  | { type: 'SET_BUDGET_VERSION_EXCLUSION'; payload: { groupId: string; excluded: boolean; versionId?: string } }
  // Cost tracking (roadmap 334 phase 2)
  | { type: 'ADD_EXPENSE'; payload: Partial<Expense> }
  | { type: 'UPDATE_EXPENSE'; payload: { id: string; updates: Partial<Expense> } }
  | { type: 'DELETE_EXPENSE'; payload: string }
  | { type: 'BULK_ADD_EXPENSES'; payload: Partial<Expense>[] }
  | { type: 'ADD_PURCHASE_ORDER'; payload: Partial<PurchaseOrder> }
  | { type: 'UPDATE_PURCHASE_ORDER'; payload: { id: string; updates: Partial<PurchaseOrder> } }
  | { type: 'DELETE_PURCHASE_ORDER'; payload: string }
  // Daily Production Report (RM-361)
  | { type: 'START_DAILY_REPORT'; payload: { report: DailyReport } }
  | { type: 'CONFIRM_DAILY_REPORT'; payload: { expectedReport: DailyReport; confirmedAt: string; acknowledged: boolean } }
  | { type: 'CORRECT_DAILY_REPORT'; payload: { expectedReport: DailyReport; reason: string } }
  | { type: 'SET_PAY_SETTINGS'; payload: PaySettings }
  | { type: 'CAPTURE_REPORT_PAY'; payload: { reportId: string; expectedRevision: number } }
  | { type: 'SET_REPORT_PAY_OVERRIDE'; payload: {
      reportId: string; expectedRevision: number; key: string; assignment: PayAssignment | null;
    } }
  | { type: 'SET_DAILY_REPORT_ACTUAL'; payload: {
    reportId: string;
    scope: DailyReportActualScope;
    targetId?: string;
    field: DailyReportActualField;
    value: string | DailyReportMealActual | null;
    expectedRevision?: number;
  } }
  | { type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL'; payload: {
    reportId: string;
    expectedRevision?: number;
    resourceKey: string;
    field: 'status' | 'stage' | 'released' | 'note';
    stageKey?: string;
    value: string | null;
  } }
  | { type: 'REGENERATE_DAILY_REPORT'; payload: {
    reportId: string;
    expectedReport: DailyReport;
    current: DailyReport;
    mode: 'keep' | 'fresh';
  } }

/**
 * Runtime mirror of the `Action` union above — consumed by the agentic debug
 * bridge (`window.__lemonSchedule.dispatch`) to reject unknown action types
 * loudly instead of letting the reducer's `default` silently no-op.
 * KEEP IN SYNC with the union: every new action type must be added here too.
 */
export const ACTION_TYPES = new Set<string>([
  'LOAD', 'UNDO', 'REDO', 'BATCH_START', 'BATCH_COMMIT', 'UPDATE_PROJECT',
  'ADD_SCENE', 'UPDATE_SCENE', 'DELETE_SCENE', 'RESTORE_SCENE', 'EMPTY_TRASH',
  'RESTORE_VERSION_FROM_TRASH', 'SORT_SCENES', 'SORT_SCENES_BY', 'INSERT_SCENE_AT',
  'UPDATE_VERSION', 'UPDATE_ROW', 'NEW_VERSION', 'DELETE_VERSION', 'RENAME_VERSION',
  'SET_ACTIVE_VERSION', 'IMPORT_SCENES',
  'UPDATE_CALENDAR_VERSION', 'NEW_CALENDAR_VERSION', 'DELETE_CALENDAR_VERSION',
  'RESTORE_CALENDAR_VERSION_FROM_TRASH',
  'RENAME_CALENDAR_VERSION', 'SET_ACTIVE_CALENDAR_VERSION',
  'ADD_RULE', 'UPDATE_RULE', 'DELETE_RULE', 'RESTORE_RULE_FROM_TRASH',
  'ADD_CAST_MEMBER', 'UPDATE_CAST_MEMBER', 'DELETE_CAST_MEMBER',
  'ADD_CUSTOM_CATEGORY', 'UPDATE_CUSTOM_CATEGORY', 'RENAME_CUSTOM_CATEGORY',
  'DELETE_CUSTOM_CATEGORY', 'RESTORE_CATEGORY_FROM_TRASH', 'HIDE_CATEGORY',
  'SHOW_CATEGORY', 'RESTORE_HIDDEN_CATEGORY', 'SET_CATEGORY_LABEL',
  'TOGGLE_ELEMENT_LOCK',
  'ADD_ELEMENT', 'UPDATE_ELEMENT', 'DELETE_ELEMENT', 'MERGE_ELEMENTS',
  'RESTORE_ELEMENT_FROM_TRASH',
  'UPDATE_SCENE_RIBBON', 'ADD_RIBBON_DESIGN', 'UPDATE_RIBBON_DESIGN',
  'DELETE_RIBBON_DESIGN', 'RENAME_RIBBON_DESIGN', 'SET_ACTIVE_RIBBON',
  'RESTORE_RIBBON_FROM_TRASH', 'SET_RIBBON_CELL_PADDING_V', 'SET_RIBBON_CELL_PADDING_H',
  'SET_RIBBON_EDGE_PADDING', 'SET_RIBBON_TEXT_SIZE', 'SET_COLOR_PALETTE', 'ADD_COLOR_RULE', 'UPDATE_COLOR_RULE',
  'DELETE_COLOR_RULE', 'RESTORE_COLOR_RULE_FROM_TRASH', 'REORDER_COLOR_RULES',
  'ADD_REPORT_DESIGN', 'UPDATE_REPORT_DESIGN', 'UPDATE_REPORT_PAGE', 'UPDATE_REPORT_PAGE_SETUP',
  'RENAME_REPORT_DESIGN', 'SET_ACTIVE_REPORT', 'DELETE_REPORT_DESIGN',
  'RESTORE_REPORT_FROM_TRASH', 'SET_PRODUCTION_INFO', 'SET_REPORT_TEXT_STYLES',
  'ADD_CREW_ROLE', 'RENAME_CREW_ROLE', 'SET_CREW_ROLE_CATEGORIES', 'DELETE_CREW_ROLE',
  'ADD_CREW_PERSON', 'UPDATE_CREW_PERSON', 'DELETE_CREW_PERSON',
  'REORDER_CREW_PERSON', 'RESTORE_CREW_PERSON_FROM_TRASH', 'SORT_CREW_BY',
  'ADD_LOCATION_TYPE', 'RENAME_LOCATION_TYPE', 'DELETE_LOCATION_TYPE',
  'ADD_LOCATION', 'UPDATE_LOCATION', 'DELETE_LOCATION', 'RESTORE_LOCATION',
  'SORT_LOCATIONS_BY',
  'SET_DAY_TYPES',
  'SET_SCRIPT_DOCUMENT', 'UPDATE_SCRIPT_DOCUMENT',
  'ADD_SCRIPT_ANNOTATION', 'UPDATE_SCRIPT_ANNOTATION', 'REMOVE_SCRIPT_ANNOTATION',
  // Budgeting (roadmap 334) — KEEP IN SYNC with the union above.
  'ADD_BUDGET_CATEGORY', 'UPDATE_BUDGET_CATEGORY', 'DELETE_BUDGET_CATEGORY',
  'ADD_BUDGET_ACCOUNT', 'UPDATE_BUDGET_ACCOUNT', 'DELETE_BUDGET_ACCOUNT',
  'ADD_BUDGET_LINE', 'UPDATE_BUDGET_LINE', 'DELETE_BUDGET_LINE', 'BULK_UPDATE_BUDGET_LINES',
  'LINK_BUDGET_LINE', 'UNLINK_BUDGET_LINE', 'PIN_BUDGET_LINE', 'UNPIN_BUDGET_LINE',
  'SET_BUDGET_LIBRARY', 'RENAME_BUDGET_GLOBAL', 'UPDATE_BUDGET_SETTINGS', 'APPLY_BUDGET_TEMPLATE', 'IMPORT_BUDGET',
  'NEW_BUDGET_VERSION', 'RENAME_BUDGET_VERSION', 'DELETE_BUDGET_VERSION',
  'RESTORE_BUDGET_VERSION_FROM_TRASH', 'SET_ACTIVE_BUDGET_VERSION',
  'LOCK_BUDGET_VERSION', 'UNLOCK_BUDGET_VERSION', 'SET_BUDGET_VERSION_EXCLUSION',
  // Cost tracking (roadmap 334 phase 2) — KEEP IN SYNC with the union above.
  'ADD_EXPENSE', 'UPDATE_EXPENSE', 'DELETE_EXPENSE', 'BULK_ADD_EXPENSES',
  'ADD_PURCHASE_ORDER', 'UPDATE_PURCHASE_ORDER', 'DELETE_PURCHASE_ORDER',
  // Daily Production Report (RM-361) — KEEP IN SYNC with the union above.
  'START_DAILY_REPORT', 'SET_DAILY_REPORT_ACTUAL', 'SET_DAILY_REPORT_RESOURCE_ACTUAL',
  'SET_PAY_SETTINGS', 'CAPTURE_REPORT_PAY', 'SET_REPORT_PAY_OVERRIDE',
  'CONFIRM_DAILY_REPORT', 'CORRECT_DAILY_REPORT',
  'REGENERATE_DAILY_REPORT',
]);

export interface State {
  past: Project[];
  present: Project;
  future: Project[];
  _batchDepth: number;
  _batchBase?: Project;
}

export function reducer(state: State, action: Action): State {
  if (action.type === 'LOAD') {
    let p = action.payload;
    if (p.ribbonDesigns) {
      p.ribbonDesigns = p.ribbonDesigns.map((d: any) => {
        if ((d.cellPaddingV === undefined && d.cellPaddingH === undefined) && d.cellPadding !== undefined) {
          return { ...d, cellPaddingV: d.cellPadding, cellPaddingH: 6, cellPadding: undefined };
        }
        return d;
      });
    }
    if (!p.ribbonDesigns || p.ribbonDesigns.length === 0) {
      const defaultDesign: RibbonDesign = {
        id: generateUUID(),
        name: 'Default',
        colWidths: getDefaultColWidths(),
        rows: getDefaultRibbonRows(),
        createdAt: Date.now(),
        cellPaddingV: 3,
        cellPaddingH: 3,
        edgePadding: 3,
      };
      p.ribbonDesigns = [defaultDesign];
      p.activeRibbonId = p.activeRibbonId || defaultDesign.id;
    }
    // Stale activeRibbonId (points to a missing/deleted design) — fall back to
    // the first design so the ribbon designer edits reach a saved design.
    if (!p.activeRibbonId || !p.ribbonDesigns.some((d: any) => d.id === p.activeRibbonId)) {
      p.activeRibbonId = p.ribbonDesigns[0]?.id || '';
    }
    if (p.colorPalette) {
      if (!p.colorPalette.intExtOptions) p.colorPalette.intExtOptions = ['INT', 'EXT', 'INT/EXT'];
      if (!p.colorPalette.dayNightOptions) p.colorPalette.dayNightOptions = ['DAY', 'NIGHT', 'MORNING', 'EVENING'];
      if (!p.colorPalette.dayFooterBg) p.colorPalette.dayFooterBg = '#ffffff';
      if (!p.colorPalette.dayFooterText) p.colorPalette.dayFooterText = '#000000';
    }
    p = ensureAllScenesHaveRows(p);
    // Stale activeVersionId (points to a missing version) — fall back to the
    // first version, the same repair as the ribbon + calendar axes: the
    // Schedule tab and every schedule compute assume the active version
    // exists (a dangling id used to crash ScheduleTab on mount).
    if (!p.activeVersionId || !p.versions.some((v: any) => v.id === p.activeVersionId)) {
      p.activeVersionId = p.versions[0]?.id || '';
    }
    // Crew names are stored UPPERCASE everywhere (cast convention).
    migrateCrewNamesToUpper(p);

    // Calendar versions (item 66): NO migration — the old per-version calendar
    // data (nonShootDates/productionStart/prepStart/postEnd/weeklyDaysOff on
    // ScheduleVersion) is dropped by design (user decision). Old project JSON
    // carries the stale fields; LOAD ignores them. Only bootstrap a blank
    // calendar version so every project opens with a valid active plan.
    if (!p.calendarVersions || p.calendarVersions.length === 0) {
      const blank = makeBlankCalendarVersion('c01');
      p.calendarVersions = [blank];
      p.activeCalendarVersionId = blank.id;
    }
    // Stale activeCalendarVersionId — fall back to the first plan.
    if (!p.activeCalendarVersionId || !p.calendarVersions.some((c: any) => c.id === p.activeCalendarVersionId)) {
      p.activeCalendarVersionId = p.calendarVersions[0]?.id || '';
    }
    p.calendarVersionTrash = p.calendarVersionTrash || [];

    // Reports Designer + Production Info defaults
    p.productionInfo = p.productionInfo || {};
    // Crew roles: built-ins always exist, in OFFICIAL catalog order (above the
    // line, then departments); custom roles follow in stored order.
    p.crewRoles = reorderCrewRoles(p.crewRoles?.length ? p.crewRoles : DEFAULT_CREW_ROLES);
    p.crew = p.crew || {};
    // Flat crew display order (the crew glide): backfill from the current
    // per-role arrays (role order) when a project predates the field.
    if (!p.crewOrder || p.crewOrder.length === 0) {
      p.crewOrder = (p.crewRoles || []).flatMap(r => (p.crew?.[r.key] || []).map(x => x.id));
    }
    p.crewTrash = p.crewTrash || [];
    // Location types: built-ins always exist in DEFAULT order (Set, Unit Base,
    // Hospital, Police Station); built-ins no longer shipped are dropped, custom
    // types follow in stored order. Any location on a dropped built-in type is
    // re-keyed to the first default so it stays visible in the manager.
    {
      const stored = p.locationTypes || [];
      const builtins = DEFAULT_LOCATION_TYPES
        .map(d => stored.find(s => s.key === d.key))
        .filter((d): d is CrewRole => !!d);
      const missing = DEFAULT_LOCATION_TYPES.filter(d => !stored.some(s => s.key === d.key));
      const customs = stored.filter(t => !LOCATION_BUILTIN_KEYS.has(t.key));
      p.locationTypes = [...builtins, ...missing, ...customs];
      if (p.locations && p.locations.length > 0) {
        const keys = new Set(p.locationTypes.map(t => t.key));
        const fallback = p.locationTypes[0]?.key ?? 'other';
        p.locations = p.locations.map(l => keys.has(l.type) ? l : { ...l, type: fallback });
      }
    }
    // Day types: built-ins always exist, in DEFAULT order (work first); custom
    // types follow in stored order. Old projects that predate a built-in get it.
    {
      const stored = p.dayTypes || [];
      const builtins = DEFAULT_DAY_TYPES
        .map(d => stored.find(s => s.key === d.key))
        .filter((d): d is DayTypeDef => !!d);
      const missing = DEFAULT_DAY_TYPES.filter(d => !stored.some(s => s.key === d.key));
      const customs = stored.filter(t => !DAY_TYPE_BUILTIN_KEYS.has(t.key));
      p.dayTypes = [...builtins, ...missing, ...customs];
    }
    p.locations = p.locations || [];
    p.locationsTrash = p.locationsTrash || [];
    p.reportTrash = p.reportTrash || [];
    if (!p.reportDesigns || p.reportDesigns.length === 0) {
      const defaultReports = getDefaultReportDesigns();
      p.reportDesigns = defaultReports;
      p.activeReportId = p.activeReportId || defaultReports[0].id;
    }
    // Stale activeReportId (points to a missing/deleted design) — fall back to
    // the first design so the reports designer edits reach a saved design.
    if (!p.activeReportId || !p.reportDesigns.some(d => d.id === p.activeReportId)) {
      p.activeReportId = p.reportDesigns[0]?.id || '';
    }

    // Retained screenplay body (roadmap 123 Phase 0): a body without a baseline
    // (partial/older write) treats itself as the baseline so item 38 always has
    // a reference to diff against.
    if (p.scriptDocument && !p.scriptBaseline) p.scriptBaseline = p.scriptDocument;
    // Field conflict reference (roadmap 38): projects that predate the snapshot
    // adopt the loaded scenes as the baseline, so edits made from now on are
    // still detectable (the pre-load history is unknowable).
    if (p.scriptDocument && !p.scriptBaselineFields) p.scriptBaselineFields = snapshotSceneFields(p.scenes);
    // Budgeting (roadmap 334): idempotent read normalization on every load path
    // (local/Drive/online/room). NEVER auto-creates a budget.
    migrateBudget(p);
    // Cost tracking (roadmap 334 phase 2): arrays only — expenses/POs are
    // project state; nothing is derived or auto-created on load.
    migrateCostTracking(p);

    return {
      past: [],
      present: {
        ...p,
        colorPalette: p.colorPalette || DEFAULT_COLOR_PALETTE,
        breakdownElements: p.breakdownElements || {},
        customCategories: p.customCategories || [],
        elementsTrash: p.elementsTrash || [],
        categoryTrash: p.categoryTrash || [],
      },
      future: [],
      _batchDepth: 0,
    };
  }

  if (action.type === 'BATCH_START') {
    return { ...state, _batchDepth: state._batchDepth + 1, _batchBase: state._batchBase ?? state.present };
  }

  if (action.type === 'BATCH_COMMIT') {
    // Ignore an unbalanced commit with no open batch.
    if (state._batchDepth <= 0) return state;
    const newDepth = state._batchDepth - 1;
    if (newDepth <= 0) {
      const base = state._batchBase ?? state.present;
      if (base === state.present) {
        return { ...state, _batchDepth: 0, _batchBase: undefined };
      }
      return {
        past: [...state.past, base].slice(-50),
        present: state.present,
        future: [],
        _batchDepth: 0,
      };
    }
    return { ...state, _batchDepth: newDepth };
  }

  if (action.type === 'UNDO') {
    if (state.past.length === 0) return state;
    const previous = state.past[state.past.length - 1];
    const newPast = state.past.slice(0, state.past.length - 1);
    return {
      past: newPast,
      present: previous,
      future: [state.present, ...state.future],
      _batchDepth: 0,
    };
  }

  if (action.type === 'REDO') {
    if (state.future.length === 0) return state;
    const next = state.future[0];
    const newFuture = state.future.slice(1);
    return {
      past: [...state.past, state.present],
      present: next,
      future: newFuture,
      _batchDepth: 0,
    };
  }

  // Helper for applying changes to `present` and pushing to `past`
  const applyChange = (newPresent: Project): State => {
    if (state._batchDepth > 0) {
      return { ...state, present: newPresent };
    }
    return {
      past: [...state.past, state.present].slice(-50),
      present: newPresent,
      future: [],
      _batchDepth: 0,
    };
  };

  switch (action.type) {
    case 'UPDATE_PROJECT': return caseUpdateProject(state, action, applyChange);
    case 'ADD_SCENE': return caseAddScene(state, action, applyChange);
    case 'UPDATE_SCENE': return caseUpdateScene(state, action, applyChange);
    case 'DELETE_SCENE': return caseDeleteScene(state, action, applyChange);
    case 'RESTORE_SCENE': return caseRestoreScene(state, action, applyChange);
    case 'EMPTY_TRASH': return caseEmptyTrash(state, action, applyChange);
    case 'SORT_SCENES': return caseSortScenes(state, action, applyChange);
    case 'SORT_SCENES_BY': return caseSortScenesBy(state, action, applyChange);
    case 'INSERT_SCENE_AT': return caseInsertSceneAt(state, action, applyChange);
    case 'UPDATE_VERSION': return caseUpdateVersion(state, action, applyChange);
    case 'UPDATE_ROW': return caseUpdateRow(state, action, applyChange);
    case 'NEW_VERSION': return caseNewVersion(state, action, applyChange);
    case 'DELETE_VERSION': return caseDeleteVersion(state, action, applyChange);
    case 'RESTORE_VERSION_FROM_TRASH': return caseRestoreVersionFromTrash(state, action, applyChange);
    case 'RENAME_VERSION': return caseRenameVersion(state, action, applyChange);
    case 'SET_ACTIVE_VERSION': return caseSetActiveVersion(state, action, applyChange);
    case 'UPDATE_CALENDAR_VERSION': return caseUpdateCalendarVersion(state, action, applyChange);
    case 'NEW_CALENDAR_VERSION': return caseNewCalendarVersion(state, action, applyChange);
    case 'DELETE_CALENDAR_VERSION': return caseDeleteCalendarVersion(state, action, applyChange);
    case 'RESTORE_CALENDAR_VERSION_FROM_TRASH': return caseRestoreCalendarVersionFromTrash(state, action, applyChange);
    case 'RENAME_CALENDAR_VERSION': return caseRenameCalendarVersion(state, action, applyChange);
    case 'SET_ACTIVE_CALENDAR_VERSION': return caseSetActiveCalendarVersion(state, action, applyChange);
    case 'IMPORT_SCENES': return caseImportScenes(state, action, applyChange);
    case 'ADD_RULE': return caseAddRule(state, action, applyChange);
    case 'UPDATE_RULE': return caseUpdateRule(state, action, applyChange);
    case 'DELETE_RULE': return caseDeleteRule(state, action, applyChange);
    case 'RESTORE_RULE_FROM_TRASH': return caseRestoreRuleFromTrash(state, action, applyChange);
    case 'ADD_CAST_MEMBER': return caseAddCastMember(state, action, applyChange);
    case 'UPDATE_CAST_MEMBER': return caseUpdateCastMember(state, action, applyChange);
    case 'DELETE_CAST_MEMBER': return caseDeleteCastMember(state, action, applyChange);
    case 'ADD_ELEMENT': return caseAddElement(state, action, applyChange);
    case 'UPDATE_ELEMENT': return caseUpdateElement(state, action, applyChange);
    case 'DELETE_ELEMENT': return caseDeleteElement(state, action, applyChange);
    case 'MERGE_ELEMENTS': return caseMergeElements(state, action, applyChange);
    case 'RESTORE_ELEMENT_FROM_TRASH': return caseRestoreElementFromTrash(state, action, applyChange);
    case 'ADD_CUSTOM_CATEGORY': return caseAddCustomCategory(state, action, applyChange);
    case 'RENAME_CUSTOM_CATEGORY': return caseRenameCustomCategory(state, action, applyChange);
    case 'UPDATE_CUSTOM_CATEGORY': return caseUpdateCustomCategory(state, action, applyChange);
    case 'DELETE_CUSTOM_CATEGORY': return caseDeleteCustomCategory(state, action, applyChange);
    case 'RESTORE_CATEGORY_FROM_TRASH': return caseRestoreCategoryFromTrash(state, action, applyChange);
    case 'HIDE_CATEGORY': return caseHideCategory(state, action, applyChange);
    case 'SHOW_CATEGORY': return caseShowCategory(state, action, applyChange);
    case 'RESTORE_HIDDEN_CATEGORY': return caseRestoreHiddenCategory(state, action, applyChange);
    case 'TOGGLE_ELEMENT_LOCK': return caseToggleElementLock(state, action, applyChange);
    case 'SET_CATEGORY_LABEL': return caseSetCategoryLabel(state, action, applyChange);
    case 'UPDATE_SCENE_RIBBON': return caseUpdateSceneRibbon(state, action, applyChange);
    case 'ADD_RIBBON_DESIGN': return caseAddRibbonDesign(state, action, applyChange);
    case 'UPDATE_RIBBON_DESIGN': return caseUpdateRibbonDesign(state, action, applyChange);
    case 'DELETE_RIBBON_DESIGN': return caseDeleteRibbonDesign(state, action, applyChange);
    case 'RESTORE_RIBBON_FROM_TRASH': return caseRestoreRibbonFromTrash(state, action, applyChange);
    case 'SET_RIBBON_CELL_PADDING_V': return caseSetRibbonCellPaddingV(state, action, applyChange);
    case 'SET_RIBBON_CELL_PADDING_H': return caseSetRibbonCellPaddingH(state, action, applyChange);
    case 'SET_RIBBON_EDGE_PADDING': return caseSetRibbonEdgePadding(state, action, applyChange);
    case 'SET_RIBBON_TEXT_SIZE': return caseSetRibbonTextSize(state, action, applyChange);
    case 'RENAME_RIBBON_DESIGN': return caseRenameRibbonDesign(state, action, applyChange);
    case 'SET_ACTIVE_RIBBON': return caseSetActiveRibbon(state, action, applyChange);
    case 'SET_COLOR_PALETTE': return caseSetColorPalette(state, action, applyChange);
    case 'ADD_COLOR_RULE': return caseAddColorRule(state, action, applyChange);
    case 'UPDATE_COLOR_RULE': return caseUpdateColorRule(state, action, applyChange);
    case 'DELETE_COLOR_RULE': return caseDeleteColorRule(state, action, applyChange);
    case 'RESTORE_COLOR_RULE_FROM_TRASH': return caseRestoreColorRuleFromTrash(state, action, applyChange);
    case 'REORDER_COLOR_RULES': return caseReorderColorRules(state, action, applyChange);
    case 'ADD_REPORT_DESIGN': return caseAddReportDesign(state, action, applyChange);
    case 'UPDATE_REPORT_DESIGN': return caseUpdateReportDesign(state, action, applyChange);
    case 'UPDATE_REPORT_PAGE': return caseUpdateReportPage(state, action, applyChange);
    case 'UPDATE_REPORT_PAGE_SETUP': return caseUpdateReportPageSetup(state, action, applyChange);
    case 'RENAME_REPORT_DESIGN': return caseRenameReportDesign(state, action, applyChange);
    case 'SET_ACTIVE_REPORT': return caseSetActiveReport(state, action, applyChange);
    case 'DELETE_REPORT_DESIGN': return caseDeleteReportDesign(state, action, applyChange);
    case 'RESTORE_REPORT_FROM_TRASH': return caseRestoreReportFromTrash(state, action, applyChange);
    case 'SET_PRODUCTION_INFO': return caseSetProductionInfo(state, action, applyChange);
    case 'SET_REPORT_TEXT_STYLES': return caseSetReportTextStyles(state, action, applyChange);
    case 'ADD_CREW_ROLE': return caseAddCrewRole(state, action, applyChange);
    case 'RENAME_CREW_ROLE': return caseRenameCrewRole(state, action, applyChange);
    case 'SET_CREW_ROLE_CATEGORIES': return caseSetCrewRoleCategories(state, action, applyChange);
    case 'DELETE_CREW_ROLE': return caseDeleteCrewRole(state, action, applyChange);
    case 'ADD_CREW_PERSON': return caseAddCrewPerson(state, action, applyChange);
    case 'UPDATE_CREW_PERSON': return caseUpdateCrewPerson(state, action, applyChange);
    case 'DELETE_CREW_PERSON': return caseDeleteCrewPerson(state, action, applyChange);
    case 'REORDER_CREW_PERSON': return caseReorderCrewPerson(state, action, applyChange);
    case 'RESTORE_CREW_PERSON_FROM_TRASH': return caseRestoreCrewPersonFromTrash(state, action, applyChange);
    case 'SORT_CREW_BY': return caseSortCrewBy(state, action, applyChange);
    case 'ADD_LOCATION_TYPE': return caseAddLocationType(state, action, applyChange);
    case 'RENAME_LOCATION_TYPE': return caseRenameLocationType(state, action, applyChange);
    case 'DELETE_LOCATION_TYPE': return caseDeleteLocationType(state, action, applyChange);
    case 'ADD_LOCATION': return caseAddLocation(state, action, applyChange);
    case 'UPDATE_LOCATION': return caseUpdateLocation(state, action, applyChange);
    case 'DELETE_LOCATION': return caseDeleteLocation(state, action, applyChange);
    case 'RESTORE_LOCATION': return caseRestoreLocation(state, action, applyChange);
    case 'SORT_LOCATIONS_BY': return caseSortLocationsBy(state, action, applyChange);
    case 'SET_DAY_TYPES': return caseSetDayTypes(state, action, applyChange);
    case 'SET_SCRIPT_DOCUMENT': return caseSetScriptDocument(state, action, applyChange);
    case 'UPDATE_SCRIPT_DOCUMENT': return caseUpdateScriptDocument(state, action, applyChange);
    case 'ADD_SCRIPT_ANNOTATION': return caseAddScriptAnnotation(state, action, applyChange);
    case 'UPDATE_SCRIPT_ANNOTATION': return caseUpdateScriptAnnotation(state, action, applyChange);
    case 'REMOVE_SCRIPT_ANNOTATION': return caseRemoveScriptAnnotation(state, action, applyChange);
    case 'ADD_BUDGET_CATEGORY': return caseAddBudgetCategory(state, action, applyChange);
    case 'UPDATE_BUDGET_CATEGORY': return caseUpdateBudgetCategory(state, action, applyChange);
    case 'DELETE_BUDGET_CATEGORY': return caseDeleteBudgetCategory(state, action, applyChange);
    case 'ADD_BUDGET_ACCOUNT': return caseAddBudgetAccount(state, action, applyChange);
    case 'UPDATE_BUDGET_ACCOUNT': return caseUpdateBudgetAccount(state, action, applyChange);
    case 'DELETE_BUDGET_ACCOUNT': return caseDeleteBudgetAccount(state, action, applyChange);
    case 'ADD_BUDGET_LINE': return caseAddBudgetLine(state, action, applyChange);
    case 'UPDATE_BUDGET_LINE': return caseUpdateBudgetLine(state, action, applyChange);
    case 'DELETE_BUDGET_LINE': return caseDeleteBudgetLine(state, action, applyChange);
    case 'BULK_UPDATE_BUDGET_LINES': return caseBulkUpdateBudgetLines(state, action, applyChange);
    case 'LINK_BUDGET_LINE': return caseLinkBudgetLine(state, action, applyChange);
    case 'UNLINK_BUDGET_LINE': return caseUnlinkBudgetLine(state, action, applyChange);
    case 'PIN_BUDGET_LINE': return casePinBudgetLine(state, action, applyChange);
    case 'UNPIN_BUDGET_LINE': return caseUnpinBudgetLine(state, action, applyChange);
    case 'SET_BUDGET_LIBRARY': return caseSetBudgetLibrary(state, action, applyChange);
    case 'RENAME_BUDGET_GLOBAL': return caseRenameBudgetGlobal(state, action, applyChange);
    case 'UPDATE_BUDGET_SETTINGS': return caseUpdateBudgetSettings(state, action, applyChange);
    case 'APPLY_BUDGET_TEMPLATE': return caseApplyBudgetTemplate(state, action, applyChange);
    case 'IMPORT_BUDGET': return caseImportBudget(state, action, applyChange);
    case 'NEW_BUDGET_VERSION': return caseNewBudgetVersion(state, action, applyChange);
    case 'RENAME_BUDGET_VERSION': return caseRenameBudgetVersion(state, action, applyChange);
    case 'DELETE_BUDGET_VERSION': return caseDeleteBudgetVersion(state, action, applyChange);
    case 'RESTORE_BUDGET_VERSION_FROM_TRASH': return caseRestoreBudgetVersionFromTrash(state, action, applyChange);
    case 'SET_ACTIVE_BUDGET_VERSION': return caseSetActiveBudgetVersion(state, action, applyChange);
    case 'LOCK_BUDGET_VERSION': return caseLockBudgetVersion(state, action, applyChange);
    case 'UNLOCK_BUDGET_VERSION': return caseUnlockBudgetVersion(state, action, applyChange);
    case 'SET_BUDGET_VERSION_EXCLUSION': return caseSetBudgetVersionExclusion(state, action, applyChange);
    case 'ADD_EXPENSE': return caseAddExpense(state, action, applyChange);
    case 'UPDATE_EXPENSE': return caseUpdateExpense(state, action, applyChange);
    case 'DELETE_EXPENSE': return caseDeleteExpense(state, action, applyChange);
    case 'BULK_ADD_EXPENSES': return caseBulkAddExpenses(state, action, applyChange);
    case 'ADD_PURCHASE_ORDER': return caseAddPurchaseOrder(state, action, applyChange);
    case 'UPDATE_PURCHASE_ORDER': return caseUpdatePurchaseOrder(state, action, applyChange);
    case 'DELETE_PURCHASE_ORDER': return caseDeletePurchaseOrder(state, action, applyChange);
    case 'START_DAILY_REPORT': return caseStartDailyReport(state, action, applyChange);
    case 'CONFIRM_DAILY_REPORT':
    case 'CORRECT_DAILY_REPORT': return caseReportRevision(state, action, applyChange);
    case 'SET_PAY_SETTINGS':
    case 'CAPTURE_REPORT_PAY':
    case 'SET_REPORT_PAY_OVERRIDE': return caseReportPay(state, action, applyChange);
    case 'SET_DAILY_REPORT_ACTUAL': return caseSetDailyReportActual(state, action, applyChange);
    case 'SET_DAILY_REPORT_RESOURCE_ACTUAL': return caseSetDailyReportResourceActual(state, action, applyChange);
    case 'REGENERATE_DAILY_REPORT': return caseRegenerateDailyReport(state, action, applyChange);
    default:
      return state;
  }
}

/* Re-exported for the store's public API; the implementation is a pure leaf
   (elements.ts must not import the store barrel — that cycle can TDZ). */
export { getElementsFromScenes } from '../lib/sceneElements';

