import {
  Action,
  State,
  reducer,
  makeBlankProject,
  getSceneFieldValue,
  BUILTIN_SCENE_KEYS,
  ACTION_TYPES,
} from '../store/reducer';
import { computeRowData, buildNonShootSet } from './daybreakUtils';
import {
  autoDaybreaks as computeAutoDaybreaks,
  deleteAllDaybreaks as computeDeleteAllDaybreaks,
  insertRow as computeInsertRow,
  moveRows as computeMoveRows,
  setStripboardOrder as computeSetStripboardOrder,
  sortRows as computeSortRows,
  type AutoDaybreaksOptions,
  type InsertRowOptions,
  type MoveRowsOptions,
  type SortRowsOptions,
} from './scheduleOps';
import { createBlankScene } from './sceneFactory';
import { makeBlankBudget, makeBudgetLine, makeBudgetVersion, makeExpense, makePurchaseOrder } from './budget/model';
import { computeBudget } from './budget/calc';
import { computeCostReport, flatCostRows } from './budget/costReport';
import { buildBudgetSnapshot, type AgentBridgeBudget, type AgentBridgeBudgetQuery } from './bridgeBudget';
import {
  listDailyReportsSnapshot,
  getDailyReportSnapshot,
  getReportedDaysSnapshot,
  startDailyReport,
  regenerateDailyReport,
  confirmDailyReport,
  correctDailyReport,
  type AgentBridgeDailyReportsList,
  type AgentBridgeDailyReportSummary,
  type AgentBridgeDailyReportView,
  type AgentBridgeDailyReportSelector,
  type AgentBridgeReportedDays,
  type AgentBridgeDailyReportStore,
} from './bridgeDailyReports';
import { updateDay, type AgentBridgeUpdateDayParams, type AgentBridgeUpdateDayResult } from './bridgeDayManager';
import type { ReportedScope } from './reportedDays';
import { computeLiveDayViews } from './liveDays';
import { deserializeProject } from './projectCodec';
import {
  getLabState, getLabControls,
  type LabAuditOptions, type LabAuditResult, type LabShowOptions, type LabStateSnapshot, type LabSurfaceSummary,
} from './labState';
import type { PresenceDiagnostics } from './supabase/presenceChannel';
import type { PresenceAnchor } from './supabase/presence';
import { probeAnchorAt } from './presenceAnchors';
import { auditChrome, type ChromeAuditViolation } from './chromeAudit';
import { auditScriptMap, repairScriptMap, type RepairResult, type ScriptIntegrityReport } from './scriptIntegrity';
import type { HelpSearchHit } from './helpSearch';
import { formatSceneHeading, normalizeSceneNumber, scriptSceneOf } from './script';
import {
  REPORT_BLOCK_TYPES,
  COLLECTION_LABELS,
  COLLECTION_ORDER,
  CONTEXTUAL_COLLECTIONS,
  NON_SCOPABLE_COLLECTIONS,
  TYPED_PARENT_COLLECTIONS,
  makeReportBlock as createReportBlock,
} from './reportBlocks';
import { getReportFieldDefs } from './reportFields';
import type { DayView } from './dayView';
import { computeDayOvertime, overtimeDayFromView } from './budget/overtime';
import { computeViolationIndex } from './violations';
import { computeElementDayStats } from './elementDayStats';
import { generateUUID } from './utils';
import type { Project, Scene, CalendarVersion, CustomCategoryDef, ScriptBlock, ScheduleRow, ReportBlock, ReportDesign, Budget, BudgetLine, BudgetVersion, Expense, PurchaseOrder } from '../types';
import type { ProjectMeta } from '../store/storage';

/**
 * Agentic debug bridge — a read/write window over the store for AI agents,
 * exposed as `window.__lemonSchedule`. See AGENTS.md "Agentic Debug Bridge".
 *
 * Design rules (AGENTS.md):
 * - Writes go through the SAME dispatch the UI uses (never re-implemented logic).
 * - Reads reuse the canonical computed paths (computeRowData / getSceneFieldValue).
 * - Secrets (OAuth token, session) are never exposed.
 * - Gated: dev builds always; prod/preview only with localStorage `LEMON_AGENT=1`.
 */

export interface AgentBridgeConnectivitySnapshot {
  isOnline: boolean;
  realOnline: boolean;
  driveSaveError: boolean;
  driveRetryPending: boolean;
  driveErrorMsg: string | null;
  lastProbeAt: number;
  lastProbeOk: boolean;
  lastProbeError: string | null;
  saveRetryCount: number;
  lastPayloadBytes: number;
  signedIn: boolean;
  needsReauth: boolean;
  projectIsCloud: boolean;
  /** Online (Supabase) collaboration snapshot — roadmap 229 S1. */
  supabaseConfigured: boolean;
  supabaseSignedIn: boolean;
  projectIsOnline: boolean;
  onlineProjectCount: number;
  navigatorOnLine: boolean;
  readOnly: boolean;
  /** False for a view-only member of the open shared project. */
  canEdit: boolean;
  /** S3 presence channel snapshot (active project only). */
  presence: PresenceDiagnostics;
  /** S3.5 — a peer save is waiting behind unsaved local edits. */
  onlineChangesAvailable: boolean;
  /** Roadmap 383 — unresolved shared-save conflict (summary; server copy is
   *  kept in provider state for review/export). */
  onlineConflict: {
    projectId: string;
    expectedRevision: number;
    currentRevision: number | null;
    hasServerCopy: boolean;
    serverFetchError: string | null;
  } | null;
}

export interface AgentBridgeOnlineConflictParams {
  expectedRevision?: number;
  currentRevision?: number | null;
  serverProject?: Project;
  serverFetchError?: string | null;
}

interface AgentBridgeApi {
  getState: () => State;
  getProject: () => Project;
  dispatch: (action: Action) => void;
  getProjectList: () => ProjectMeta[];
  getCurrentProjectId: () => string | null;
  getConnectivity: () => AgentBridgeConnectivitySnapshot;
  /** Dev-tooling seam: inject/clear the roadmap-383 conflict state for UI
   *  evidence (no Supabase configured in the default e2e suite). */
  simulateOnlineConflict?: (params: AgentBridgeOnlineConflictParams | null) => boolean;
}

export interface AgentBridgeRowSnapshot {
  id: string;
  type: string;
  order: number;
  isDaybreak: boolean;
  daybreakCallTime?: string;
  estimatedDuration?: number;
  breakDuration?: number;
  sceneId?: string;
  computedCallTime?: string;
  computedElapsed?: number;
  computedDayElapsed?: number;
  daybreakLabel?: string;
  daybreakDate?: string;
  sectionTotal?: number;
  sectionEndTime?: string;
}

export interface AgentBridgeSectionsSnapshot {
  index: number;
  label: string;
  date: string;
  chronoDay: number;
  isPinned: boolean;
  rows: string[];
  sums: { total: number; pages: number; shoot: number; break: number; endTime: string };
}

export interface AgentBridgeSceneSnapshot {
  id: string;
  sceneNumber: string;
  values: Record<string, string>;
}

/** One scene's breakdown row + its retained screenplay body (or null when the
 *  scene number is unknown). `blocks` reuse the canonical `ScriptBlock` shape. */
export interface AgentBridgeSceneScriptSnapshot {
  sceneNumber: string;
  sceneId: string | null;
  heading: string | null;
  scriptPage?: string;
  blocks: ScriptBlock[];
  scene: Scene | null;
}

export interface AgentBridgeScheduleOpResult {
  applied: boolean;
  versionId: string;
  rowCount: number;
  /** Present for auto-daybreak: number of daybreaks after the split. */
  daybreaks?: number;
}

export interface AgentBridgeAutoDaybreaksParams extends AutoDaybreaksOptions {
  versionId?: string | null;
}

export interface AgentBridgeMoveRowsParams extends MoveRowsOptions {
  versionId?: string | null;
}

export interface AgentBridgeReorderRowsParams {
  versionId?: string | null;
  /** Full stripboard order (a permutation of its current rows, daybreaks included). */
  orderedRowIds: string[];
}

export interface AgentBridgeInsertRowParams extends Omit<InsertRowOptions, 'row'> {
  versionId?: string | null;
  /** Row to insert; `id` is generated when omitted (containerId/order are set by the op). */
  row: Partial<ScheduleRow> & { type: ScheduleRow['type'] };
}

export interface AgentBridgeSortRowsParams extends SortRowsOptions {
  versionId?: string | null;
}

export interface AgentBridgeDeleteAllDaybreaksParams {
  versionId?: string | null;
}

/** Serializable Reports-Designer vocabulary (the builder's dictionary). */
export interface AgentBridgeReportRegistry {  collections: {
    key: string;
    label: string;
    /** Contextual child (only valid inside its parent repeat/table). */
    contextual: boolean;
    /** Respects the Lego scope filter (repeat/relative); false = always all. */
    scoped: boolean;
    /** Typed-parent child collection (e.g. elementsOfCategory ← categories). */
    typedChildOf: string | null;
  }[];
  fields: {
    key: string;
    label: string;
    group: string;
    scope: string;
    multiValue?: boolean;
    dayList?: boolean;
    link?: boolean;
    defaultWidth?: number;
  }[];
  blockTypes: string[];
}

/** One production day's headline numbers (full detail via getDay). */
export interface AgentBridgeDayOverview {
  sectionIndex: number;
  chronoDay: number;
  date: string;
  label: string;
  callTime: string;
  firstCall: string;
  wrap: string;
  status: string | null;
  sceneCount: number;
  castCount: number;
  elementCount: number;
  locations: string[];
  masterLocation: string | null;
  note: string | null;
  violationCount: number;
  sums: { total: number; pages: number; shoot: number; break: number; endTime: string };
}

export interface AgentBridgeElementStats {
  key: string;
  startDate?: string;
  finishDate?: string;
  workDays: number;
  totalDays: number;
  statusCounts: Record<string, number>;
}

/** Cost-tracking read seam (roadmap 334 phase 2): totals + one row per
 *  category/account/line, exactly as `computeCostReport` derives them. */
export interface AgentBridgeCostSummary {
  asOf: string;
  from?: string;
  to?: string;
  periodApplied: boolean;
  versionId: string;
  expenseCount: number;
  purchaseOrderCount: number;
  totals: {
    budgetCents: number;
    approvedOverageCents: number;
    actualCents: number;
    actualAsOfCents: number;
    committedCents: number;
    etcCents: number;
    efcCents: number;
    varianceCents: number;
    percentUsed: number;
  };
  rows: {
    key: string;
    kind: string;
    depth: number;
    number: string;
    name: string;
    budgetCents: number;
    actualCents: number;
    actualAsOfCents: number;
    committedCents: number;
    etcCents: number;
    efcCents: number;
    varianceCents: number;
    percentUsed: number;
    etcReason?: string;
    inBudget: boolean;
  }[];
  /** Full flat row count before the optional `offset`/`limit` page. */
  rowCount: number;
  offset: number;
  limit: number | null;
  nextOffset: number | null;
}

export interface LemonAgentBridge {
  version: string;
  help: () => string[];
  isInstalled: () => boolean;
  getState: () => State;
  getProject: () => Project;
  getProjectList: () => ProjectMeta[];
  getCurrentProjectId: () => string | null;
  getVersion: (versionId?: string | null) => { id: string; name: string; calendarVersionId?: string; calendarVersionName?: string } | null;
  getCalendarVersion: () => CalendarVersion | null;
  getRows: (versionId?: string | null) => {
    projectId: string;
    versionId: string;
    rows: AgentBridgeRowSnapshot[];
    sections: AgentBridgeSectionsSnapshot[];
  };
  getSceneValues: () => { columns: string[]; rows: AgentBridgeSceneSnapshot[] };
  getSceneScript: (sceneNumber: string) => AgentBridgeSceneScriptSnapshot | null;
  diagnostics: () => AgentBridgeConnectivitySnapshot;
  simulateOnlineConflict: (params?: AgentBridgeOnlineConflictParams | null) => boolean;
  decodeProject: (raw: string) => Project;
  auditScript: () => ScriptIntegrityReport;
  repairScript: () => RepairResult;
  autoDaybreaks: (params: AgentBridgeAutoDaybreaksParams) => AgentBridgeScheduleOpResult;
  deleteAllDaybreaks: (params?: AgentBridgeDeleteAllDaybreaksParams) => AgentBridgeScheduleOpResult;
  moveRows: (params: AgentBridgeMoveRowsParams) => AgentBridgeScheduleOpResult;
  insertRow: (params: AgentBridgeInsertRowParams) => AgentBridgeScheduleOpResult;
  reorderRows: (params: AgentBridgeReorderRowsParams) => AgentBridgeScheduleOpResult;
  sortRows: (params: AgentBridgeSortRowsParams) => AgentBridgeScheduleOpResult;
  dispatch: (action: Action) => void;
  undo: () => void;
  redo: () => void;
  pastCount: () => number;
  futureCount: () => number;
  batch: (fn: () => void) => void;
  onAction: (cb: (action: Action) => void) => () => void;
  makeBlankScene: (partial?: Partial<Scene>) => Scene;
  makeBlankProject: (title?: string) => Project;
  makeBlankBudget: (name?: string) => Budget;
  makeBudgetVersion: (partial: Partial<BudgetVersion> & { name: string }) => BudgetVersion;
  makeBudgetLine: (partial: Partial<BudgetLine> & { accountId: string }) => BudgetLine;
  makeExpense: (partial?: Partial<Expense>) => Expense;
  makePurchaseOrder: (partial?: Partial<PurchaseOrder> & { number?: string }) => PurchaseOrder;
  /** Cost-tracking read seam (roadmap 334 phase 2) — as-of/period totals. */
  costReportSummary: (options?: { asOf?: string; from?: string; to?: string; offset?: number; limit?: number }) => AgentBridgeCostSummary | null;
  /** Overtime read seam (roadmap 334 phase 3): one entry per production day. */
  overtimeSummary: (options?: { versionId?: string | null; dayNumber?: number }) => {
    sectionIndex: number;
    chronoDay: number;
    date: string;
    workDayNumber: number;
    dayMultiplier: number;
    hours: number;
    otHours: number;
    costCents: number;
    noRate: string[];
  }[] | null;
  /** Projected computed budget read (`computeBudget`): rollup sheet by default,
   *  opt-in paginated lines/library/expenses. Null = the project has no budget. */
  getBudget: (query?: AgentBridgeBudgetQuery | null) => AgentBridgeBudget | null;
  /** Active-version totals + counts — the agent read seam for budgeting. */
  budgetSummary: () => {
    versionId: string;
    versionName: string;
    locked: boolean;
    versions: { id: string; name: string; lineCount: number; locked: boolean }[];
    categories: number;
    accounts: number;
    lines: number;
    linkedLines: number;
    pinnedLines: number;
    lineItems: {
      id: string; description: string; qty: number; rateCents: number;
      multiplier: number; totalCents: number; currency: string;
      linked: boolean; pinned: boolean;
    }[];
    totals: {
      baseCents: number; fringeCents: number; markupCents: number; grandTotalCents: number;
      grossTotalCents: number; estimatedIncentiveCents: number; netTotalCents: number;
    };
    errors: string[];
  } | null;
  getReportRegistry: () => AgentBridgeReportRegistry;
  /** Shared Help/Dictionary/Formula Book search (RM-415). Read-only; no project needed. */
  searchHelp: (params?: { query?: string; tab?: string; limit?: number }) => Promise<HelpSearchHit[]>;
  getReportDesign: (reportId: string) => ReportDesign | null;
  makeReportBlock: (params: Partial<ReportBlock> & { type: ReportBlock['type'] }) => ReportBlock;
  getDays: (versionId?: string | null) => {
    projectId: string;
    versionId: string;
    calendarVersionId: string | null;
    days: AgentBridgeDayOverview[];
  };
  getDay: (params?: { versionId?: string | null; sectionIndex?: number; chronoDay?: number; date?: string } | null) => DayView | null;
  getViolations: (versionId?: string | null) => {
    total: number;
    byDay: { sectionIndex: number; chronoDay: number; date: string; label: string; violations: unknown[] }[];
    byScene: { sceneId: string; violations: unknown[] }[];
  };
  getElementStats: (category: string) => { category: string; elements: AgentBridgeElementStats[] };
  /** Daily Production Report reads (RM-361): summaries, one current revision +
   *  canonical review, and paginated historical reported-day summaries. */
  listDailyReports: () => AgentBridgeDailyReportsList;
  getDailyReport: (
    params?: AgentBridgeDailyReportSelector & { includeHistory?: boolean } | null,
  ) => AgentBridgeDailyReportView | null;
  getReportedDays: (
    scope?: ReportedScope | null,
    page?: { offset?: number; limit?: number } | null,
  ) => AgentBridgeReportedDays;
  /** Task-shaped Daily Report lifecycle writes (reuse createDailyReport /
   *  reviewDailyReport; verify by read-back and throw on refusal). */
  startDailyReport: (params?: { sectionIndex?: number; chronoDay?: number; date?: string } | null) => AgentBridgeDailyReportSummary;
  regenerateDailyReport: (params: { reportId: string; mode: 'keep' | 'fresh' }) => AgentBridgeDailyReportSummary;
  confirmDailyReport: (params: { reportId: string; acknowledged: boolean; confirmedAt?: string }) => AgentBridgeDailyReportSummary;
  correctDailyReport: (params: { reportId: string; reason: string }) => AgentBridgeDailyReportSummary;
  /** Task-shaped Day Manager write: validated per-field daybreakMeta merge +
   *  base call time on the governing daybreak row (one undo entry). */
  updateDay: (params: AgentBridgeUpdateDayParams | null) => AgentBridgeUpdateDayResult;
  /** Presence anchor inspector (roadmap 236): the cursor anchor that WOULD be
   *  published for a viewport point — hover a surface and audit its coverage. */
  presenceAnchorAt: (x: number, y: number) => PresenceAnchor;
  /** Modals Studio (roadmap 374): the DEV-only preview's active surface, or
   *  null when the studio isn't open. Read-only; never project state. */
  getLabState: () => LabStateSnapshot | null;
  /** Modals Studio surface index (ids + capabilities) for the agent. */
  getLabSurfaces: () => LabSurfaceSummary[];
  /** Drive the studio: switch surface and preview theme/width/scale. */
  showLabSurface: (params: LabShowOptions & { surfaceId: string }) => boolean;
  /** DOM contrast audit of the studio's surfaces (default: the current one). */
  auditLabSurfaces: (params?: LabAuditOptions) => Promise<LabAuditResult | null>;
  /** Chrome symmetry audit (roadmap 264): every rendered `data-chrome-bar`
   *  checked against the shared spacing scale. Empty array = clean. */
  auditChrome: () => ChromeAuditViolation[];
  historyDepth: () => { past: number; future: number };
  newId: () => string;
}

declare global {
  interface Window {
    __lemonSchedule?: LemonAgentBridge;
    __lemonScheduleDebug?: { throwOnDispatchError?: boolean };
  }
}

export const AGENT_BRIDGE_VERSION = '1.0.0';
export const AGENT_MODE_LOCALSTORAGE_KEY = 'LEMON_AGENT';

export function isAgentModeEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AGENT_MODE_LOCALSTORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

let installed: {
  api: AgentBridgeApi;
  listeners: Set<(action: Action) => void>;
  bridge: LemonAgentBridge;
} | null = null;

/**
 * Called by ProjectProvider once on mount. Replaces any previous bridge and
 * returns an uninstall function (production/dev-mode remount safe).
 *
 * The bridge object is ALWAYS installed in-module so the local WebSocket agent
 * bridge client (src/lib/agentBridgeClient.ts) can reach it on any build —
 * `window.__lemonSchedule` stays gated (DEV or LEMON_AGENT=1) as before.
 */
export function installAgentBridge(api: AgentBridgeApi): () => void {
  const bridge: LemonAgentBridge = buildBridge();
  installed = { api, listeners: new Set(), bridge };
  const exposeOnWindow = isAgentModeEnabled();
  if (exposeOnWindow) window.__lemonSchedule = bridge;
  return () => {
    if (exposeOnWindow && window.__lemonSchedule === bridge) delete window.__lemonSchedule;
    if (installed?.api === api) installed = null;
  };
}

/**
 * Internal accessor for the installed bridge (never null while the provider is
 * mounted). Consumed by the agent bridge WS client; NOT a window global unless
 * the agent-mode gate is on.
 */
export function getAgentBridge(): LemonAgentBridge | null {
  return installed?.bridge ?? null;
}

/** Called by ProjectProvider after every dispatch (bridge no-ops when uninstalled). */
export function notifyAgentBridge(action: Action): void {
  installed?.listeners.forEach((cb) => {
    try {
      cb(action);
    } catch {
      // listener errors must not break the app
    }
  });
}

function buildBridge(): LemonAgentBridge {
  const api = () => installed!.api;

  const help = (): string[] => [
    'Agentic debug bridge v' + AGENT_BRIDGE_VERSION + ' — read/write window over the app store.',
    'Gate: DEV builds always; prod/preview when localStorage LEMON_AGENT=1.',
    '',
    'Reads (all data is deep-cloned — mutate freely):',
    '  getState()                   → { past, present, future, _batchDepth, _batchBase } (full store)',
    '  getProject()                 → active Project (shorthand for getState().present)',
    '  getProjectList()             → localStorage project index (name/id/driveFileId)',
    '  getCurrentProjectId()        → selected project id or null',
    '  getVersion(versionId?)       → active (or given) schedule version meta (rows only; calendar data lives in calendar versions)',
    '  getRows(versionId?)          → computed stripboard rows in order + sections (call times, daybreaks, sums) — dates from the ACTIVE calendar version',
    '  getDays(versionId?)          → production days overview (date, call/first call/wrap, scene+cast counts, locations, sums, violation count)',
    '  getDay({sectionIndex|chronoDay|date}) → ONE day fully resolved: scenes + call times, cast/elements (DOOD codes), crew, locations, notes, breaks, violations, sums',
    '  getViolations(versionId?)    → rules violations across the schedule (by day + by scene)',
    '  getElementStats(category)    → per-element work/finish/total days + day-type counts (cast, props, …)',
    '  getBudget({versionId?,detail?,categoryId?,accountId?,lineOffset?,lineLimit?,includeLibrary?,includeExpenses?,expenseOffset?,expenseLimit?}) → projected computed budget (summary rollups by default; lines/library/expenses opt-in + paginated); null = no budget',
    '  listDailyReports()           → daily report summaries (status/revision/date/latest confirmed, no bodies)',
    '  getDailyReport({reportId|date|chronoDay|sectionIndex, includeHistory?}) → one report current revision + canonical review (frozen for confirmed, live for drafts) + planChanged; history opt-in',
    '  getReportedDays(scope?, {offset?,limit?}) → paginated compact historical reported-day summaries (captured/frozen data only)',
    '  historyDepth()               → { past, future } undo/redo stack depth',
    '  getCalendarVersion()         → active calendar version meta (production window + nonShootDates)',
    '  getSceneValues()             → Glide grid truth: every scene, every column value (canvas is opaque to the DOM)',
    '  getSceneScript(num)          → ONE scene: breakdown row + retained screenplay blocks (matched by scene number; null if unknown)',
    '  decodeProject(raw)           → decode a persisted localStorage/Drive project string (gzip/base64 OR legacy plain JSON)',
    '  diagnostics()                → connectivity/sync snapshot (probe result, Drive save error, payload size, retries, readOnly)',
    '  simulateOnlineConflict(params|null) → DEV/test seam: inject or clear the shared-save conflict state (roadmap 383 UI evidence)',
    '  presenceAnchorAt(x, y)       → the cursor anchor that WOULD be published at a viewport point (pointer-anchor coverage inspector)',
    '  auditChrome()                → chrome bar geometry vs the 16/8 spacing scale (roadmap 264); [] = every bar aligned',
    '  auditScript()                → project↔scriptDocument integrity report (duplicate numbers, orphan/dangling bodies, missing rows)',
    '  getLabState()                → Modals Studio (roadmap 374): the active modal/dialog surface + selected entity, or null when the studio is closed',
    '  getLabSurfaces()             → studio surface index: id/title/group/kind/capabilities (dropdown, tabs, segmented, …)',
    '  showLabSurface({surfaceId,theme?,width?,scale?}) → drive the studio preview; false for an unknown id',
    '  auditLabSurfaces({surfaceIds?|group?,theme?,restore?}) → DOM contrast audit of the open modal(s); returns structured issues',
    '  pastCount() / futureCount()  → undo/redo stack depths',
    '',
    'Writes (same Action union the UI uses; see src/store/reducer.ts — ~95 types):',
    '  dispatch(action)             → apply any store action; throws with a helpful prefix on invalid/shape errors',
    '  repairScript()               → repair the script map (renumber/prune/rows) in ONE batch; returns counts',
    '  autoDaybreaks({mode,threshold,notesAction?,breaksAction?}) → re-split the stripboard into days (duration|pages); drops existing daybreaks',
    '  deleteAllDaybreaks()         → remove every non-pinned daybreak (day details go too)',
    '  moveRows({rowIds,toContainer?,beforeRowId?,afterRowId?,toIndex?}) → move rows within/between the stripboard and boneyard',
    '  insertRow({row,container?,beforeRowId?,afterRowId?,toIndex?}) → insert a NOTE/BREAK/DAYBREAK row (row needs an id — use newId())',
    '  reorderRows({orderedRowIds}) → set the stripboard order explicitly (full permutation incl. daybreaks)',
    '  sortRows({criteria:[{key,direction?}],customOrders?}) → hierarchical scene sort (set → day/night → INT/EXT …); drops daybreaks',
    '  batch(fn)                    → wrap multiple dispatches in BATCH_START/BATCH_COMMIT (one undo entry)',
    '  updateDay({versionId?,sectionIndex|chronoDay|date, callTime?, meta?}) → patch Day Manager fields on the governing DAYBREAK row (validated meta fields; null clears; one undo entry)',
    '  startDailyReport({sectionIndex|chronoDay|date}) → create the draft from the live day (canonical createDailyReport + immutable baseline)',
    '  regenerateDailyReport({reportId,mode:"keep"|"fresh"}) → rebuild a draft from the live plan (blocked on confirmed/correction drafts)',
    '  confirmDailyReport({reportId,acknowledged:true,confirmedAt?}) → confirm a draft (review must have no blocking issues; clears undo history)',
    '  correctDailyReport({reportId,reason}) → open revision+1 draft correction from a confirmed report (clears undo history)',
    '  undo() / redo()              → step the history stacks (NOTE: LOAD resets history)',
    '',
    'Observation:',
    '  onAction(cb)                 → subscribe to every dispatched action; returns an unsubscribe fn',
    '',
    'Factories (build valid entities without hand-crafting ids/fields):',
    '  makeBlankScene(partial?)     → complete Scene with a fresh id',
    '  makeBlankProject(title?)     → complete blank Project (pinned daybreak, default design/reports)',
    '  makeBlankBudget(name?)       → empty Budget (one version + default library)',
    '  makeBudgetVersion({name})    → BudgetVersion with a fresh id',
    '  makeBudgetLine({accountId})  → BudgetLine with a fresh id',
    '  makeExpense(partial?)        → Expense with a fresh id (money in cents)',
    '  makePurchaseOrder(partial?)  → PurchaseOrder with a fresh id',
    '  budgetSummary()              → active-version totals/link counts/errors (null = no budget; summary shape)',
    '  costReportSummary({asOf,from,to,offset?,limit?}) → budget vs actual/committed/ETC/EFC/variance totals + paginated rows (null = no budget)',
    '  overtimeSummary({versionId?,dayNumber?}) → per-day hours/OT hours/cost + no-rate names',
    '  makeReportBlock({type,...})  → valid ReportBlock (block types via getReportRegistry)',
    '  newId()                      → fresh uuid',
    '',
    'Reports Designer:',
    '  getReportRegistry()          → collections + field registry + block types (the builder dictionary)',
    '  getReportDesign(reportId)    → one design (blocks/header/footer); new projects seed templates incl. a Call Sheet',
    '  searchHelp({query,tab?,limit?}) → shared Help/Dictionary/Formula Book search (no project needed; read-only)',
    '',
    'Invariants to respect: every scene needs a SCENE row (ADD_SCENE creates one); cast referenced by ID;',
    'the daybreak above a section owns its base call time. Prefer dispatches over hand-editing state.',
  ];

  const getRows = (versionId?: string | null) => {    const project = api().getProject();
    const version = project.versions.find((v) => v.id === (versionId || project.activeVersionId)) || project.versions[0];
    if (!version) return { projectId: project.id, versionId: '', rows: [], sections: [] };
    const calendarVersion = project.calendarVersions.find((v) => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
    const { computedRows, sections } = computeRowData(
      version.rows,
      project.scenes,
      calendarVersion?.productionStart,
      buildNonShootSet(calendarVersion?.nonShootDates),
    );
    return {
      projectId: project.id,
      versionId: version.id,
      rows: computedRows.map((r) => deepClone(r) as unknown as AgentBridgeRowSnapshot),
      sections: sections.map((s) => ({
        index: s.index,
        label: s.label,
        date: s.date,
        chronoDay: s.chronoDay,
        isPinned: s.isPinned,
        rows: s.rows.map((r) => r.id),
        sums: { ...s.sums },
      })),
    };
  };

  /** Canonical day read-model pipeline (shared pure module — also used by the
   *  Daily Report and Day Manager bridge ops). */
  const computeDayViewsFor = (versionId?: string | null) => computeLiveDayViews(api().getProject(), versionId);

  const getDays = (versionId?: string | null) => {
    const ctx = computeDayViewsFor(versionId);
    if (!ctx) return { projectId: api().getProject().id, versionId: '', calendarVersionId: null, days: [] };
    return {
      projectId: ctx.project.id,
      versionId: ctx.version.id,
      calendarVersionId: ctx.calendarVersion?.id ?? null,
      days: ctx.days.map((d) => ({
        sectionIndex: d.sectionIndex,
        chronoDay: d.chronoDay,
        date: d.date,
        label: d.label,
        callTime: d.callTime,
        firstCall: d.firstCall,
        wrap: d.wrap,
        status: d.status ?? null,
        sceneCount: d.scenes.length,
        castCount: d.cast.length,
        elementCount: Object.values(d.elements).reduce((n, arr) => n + arr.length, 0),
        locations: [...d.sceneLocations],
        masterLocation: d.masterLocation?.name ?? null,
        note: d.meta?.note ?? null,
        violationCount: d.violations.length,
        sums: { ...d.sums },
      })),
    };
  };

  const getDay = (params?: { versionId?: string | null; sectionIndex?: number; chronoDay?: number; date?: string } | null) => {
    const ctx = computeDayViewsFor(params?.versionId);
    if (!ctx) return null;
    const { sectionIndex, chronoDay, date } = params ?? {};
    const day = sectionIndex != null
      ? ctx.days.find((d) => d.sectionIndex === sectionIndex)
      : chronoDay != null
        ? ctx.days.find((d) => d.chronoDay === chronoDay)
        : date
          ? ctx.days.find((d) => d.date === date)
          : undefined;
    return day ? deepClone(day) : null;
  };

  const getViolations = (versionId?: string | null) => {
    const ctx = computeDayViewsFor(versionId);
    if (!ctx) return { total: 0, byDay: [], byScene: [] };
    const index = computeViolationIndex(ctx.project, ctx.productionSections);
    const byDay = ctx.days
      .filter((d) => d.violations.length > 0)
      .map((d) => ({
        sectionIndex: d.sectionIndex,
        chronoDay: d.chronoDay,
        date: d.date,
        label: d.label,
        violations: deepClone(d.violations) as unknown[],
      }));
    const byScene = [...index.sceneViolations.entries()].map(([sceneId, violations]) => ({
      sceneId,
      violations: deepClone(violations) as unknown[],
    }));
    return { total: index.totalViolations, byDay, byScene };
  };

  const getSceneValues = () => {
    const project = api().getProject();
    const customKeys = (project.customCategories || []).map((c: CustomCategoryDef) => c.key);
    const columns = [...BUILTIN_SCENE_KEYS, ...customKeys];
    return {
      columns,
      rows: project.scenes.map((s) => ({
        id: s.id,
        sceneNumber: s.sceneNumber,
        values: Object.fromEntries(columns.map((k) => [k, getSceneFieldValue(s, k)])),
      })),
    };
  };

  const getSceneScript = (sceneNumber: string): AgentBridgeSceneScriptSnapshot | null => {
    const wanted = typeof sceneNumber === 'string' ? sceneNumber.trim() : '';
    if (!wanted) throw new Error('[lemon bridge] getSceneScript requires a sceneNumber');
    const project = api().getProject();
    const target = normalizeSceneNumber(wanted);
    const scene = project.scenes.find((s) => normalizeSceneNumber(s.sceneNumber) === target) ?? null;
    const scriptScene = scriptSceneOf(project.scriptDocument, wanted);
    if (!scene && !scriptScene) return null;
    const snapshot: AgentBridgeSceneScriptSnapshot = {
      sceneNumber: scene?.sceneNumber ?? scriptScene!.sceneNumber,
      sceneId: scene?.id ?? null,
      heading: scene ? formatSceneHeading(scene.intExt, scene.set, scene.dayNight) : null,
      blocks: scriptScene?.blocks ?? [],
      scene,
    };
    if (scriptScene?.scriptPage) snapshot.scriptPage = scriptScene.scriptPage;
    return deepClone(snapshot);
  };

  const dispatch = (action: Action) => {
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
      throw new Error('[lemon bridge] dispatch expects an Action object with a string .type');
    }
    if (!ACTION_TYPES.has(action.type)) {
      throw new Error(
        `[lemon bridge] unknown action type '${action.type}'. Known types: ${[...ACTION_TYPES].join(', ')}`,
      );
    }
    try {
      api().dispatch(action);
    } catch (err) {
      throw new Error(`[lemon bridge] dispatch ${action.type} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const resolveVersion = (versionId?: string | null) => {
    const project = api().getProject();
    const version = project.versions.find((v) => v.id === (versionId || project.activeVersionId)) || project.versions[0];
    if (!version) throw new Error('[lemon bridge] no schedule version to edit');
    return { project, version };
  };

  /** Store seam for task-shaped bridge ops (fresh read + the validated dispatch). */
  const reportStore = (): AgentBridgeDailyReportStore => ({
    getProject: () => api().getProject(),
    dispatch,
  });

  const scheduleOpResult = (versionId: string, rows: ScheduleRow[]): AgentBridgeScheduleOpResult => ({
    applied: true,
    versionId,
    rowCount: rows.length,
    daybreaks: rows.filter((r) => r.type === 'DAYBREAK').length,
  });

  return {
    version: AGENT_BRIDGE_VERSION,
    help,
    isInstalled: () => !!installed,
    getState: () => deepClone(api().getState()),
    getProject: () => deepClone(api().getProject()),
    getProjectList: () => deepClone(api().getProjectList()),
    getCurrentProjectId: () => api().getCurrentProjectId(),
    getVersion: (versionId?: string | null) => {
      const project = api().getProject();
      const version = project.versions.find((v) => v.id === (versionId || project.activeVersionId)) || project.versions[0];
      const calendarVersion = project.calendarVersions.find((v) => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
      return version
        ? { id: version.id, name: version.name, calendarVersionId: calendarVersion?.id, calendarVersionName: calendarVersion?.name }
        : null;
    },
    getCalendarVersion: () => {
      const project = api().getProject();
      const v = project.calendarVersions.find((c) => c.id === project.activeCalendarVersionId) || project.calendarVersions[0] || null;
      return v ? deepClone(v) : null;
    },
    getRows,
    getSceneValues,
    getDays,
    getDay,
    getViolations,
    getElementStats: (category: string) => {
      if (!category) throw new Error('[lemon bridge] getElementStats needs a category key (e.g. cast, props).');
      const stats = computeElementDayStats(api().getProject(), category);
      return {
        category,
        elements: [...stats.entries()].map(([key, s]) => ({ key, ...deepClone(s) })),
      };
    },
    listDailyReports: () => deepClone(listDailyReportsSnapshot(api().getProject())),
    getDailyReport: (params) => {
      if (!params) return null;
      const { includeHistory, ...selector } = params;
      return deepClone(getDailyReportSnapshot(api().getProject(), selector, { includeHistory: includeHistory === true }));
    },
    getReportedDays: (scope, page) => deepClone(getReportedDaysSnapshot(api().getProject(), scope, page)),
    startDailyReport: (params) =>
      deepClone(startDailyReport(reportStore(), params, { newId: generateUUID, now: () => new Date().toISOString() })),
    regenerateDailyReport: (params) =>
      deepClone(regenerateDailyReport(reportStore(), params, { newId: generateUUID, now: () => new Date().toISOString() })),
    confirmDailyReport: (params) =>
      deepClone(confirmDailyReport(reportStore(), params, { newId: generateUUID, now: () => new Date().toISOString() })),
    correctDailyReport: (params) =>
      deepClone(correctDailyReport(reportStore(), params, { newId: generateUUID, now: () => new Date().toISOString() })),
    updateDay: (params) => deepClone(updateDay(reportStore(), params)),
    historyDepth: () => ({ past: api().getState().past.length, future: api().getState().future.length }),
    getSceneScript,
    decodeProject: (raw: string) => deserializeProject(raw),
    diagnostics: () => deepClone(api().getConnectivity()),
    simulateOnlineConflict: (params) => {
      const fn = api().simulateOnlineConflict;
      if (!fn) throw new Error('[lemon bridge] simulateOnlineConflict is not available');
      return fn(params ?? null);
    },
    getLabState: () => deepClone(getLabState()),
    getLabSurfaces: () => deepClone(getLabControls()?.list() ?? []),
    showLabSurface: (params) => getLabControls()?.show(params.surfaceId, { theme: params.theme, width: params.width, scale: params.scale }) ?? false,
    auditLabSurfaces: (params) => getLabControls()?.audit(params) ?? Promise.resolve(null),
    auditScript: () => deepClone(auditScriptMap(api().getProject())),
    repairScript: () => repairScriptMap(dispatch, api().getProject()),
    autoDaybreaks: (params: AgentBridgeAutoDaybreaksParams) => {
      const { project, version } = resolveVersion(params.versionId);
      const rows = computeAutoDaybreaks(
        version.rows,
        project.scenes,
        {
          mode: params.mode,
          threshold: params.threshold,
          notesAction: params.notesAction ?? 'boneyard',
          breaksAction: params.breaksAction ?? 'boneyard',
        },
        generateUUID,
      );
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    deleteAllDaybreaks: (params?: AgentBridgeDeleteAllDaybreaksParams) => {
      const { version } = resolveVersion(params?.versionId);
      const rows = computeDeleteAllDaybreaks(version.rows);
      if (rows.length === version.rows.length) return { applied: false, versionId: version.id, rowCount: rows.length };
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    moveRows: (params: AgentBridgeMoveRowsParams) => {
      const { version } = resolveVersion(params.versionId);
      const rows = computeMoveRows(version.rows, params);
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    insertRow: (params: AgentBridgeInsertRowParams) => {
      const { version } = resolveVersion(params.versionId);
      const row: ScheduleRow = {
        id: params.row.id ?? generateUUID(),
        type: params.row.type,
        containerId: null,
        order: 0,
        ...params.row,
      };
      const rows = computeInsertRow(version.rows, { ...params, row });
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    reorderRows: (params: AgentBridgeReorderRowsParams) => {
      const { version } = resolveVersion(params.versionId);
      const rows = computeSetStripboardOrder(version.rows, params.orderedRowIds);
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    sortRows: (params: AgentBridgeSortRowsParams) => {
      const { project, version } = resolveVersion(params.versionId);
      const rows = computeSortRows(version.rows, project.scenes, params);
      dispatch({ type: 'UPDATE_VERSION', payload: { id: version.id, rows } });
      return scheduleOpResult(version.id, rows);
    },
    dispatch,
    undo: () => dispatch({ type: 'UNDO' }),
    redo: () => dispatch({ type: 'REDO' }),
    pastCount: () => api().getState().past.length,
    futureCount: () => api().getState().future.length,
    batch: (fn: () => void) => {
      dispatch({ type: 'BATCH_START' });
      try {
        fn();
      } finally {
        dispatch({ type: 'BATCH_COMMIT' });
      }
    },
    onAction: (cb: (action: Action) => void) => {
      if (!installed) return () => {};
      installed.listeners.add(cb);
      return () => installed?.listeners.delete(cb);
    },
    makeBlankScene: (partial?: Partial<Scene>) => createBlankScene(partial),
    makeBlankProject: (title?: string) => makeBlankProject(title),
    makeBlankBudget: (name?: string) => makeBlankBudget(name),
    makeBudgetVersion: (partial: Partial<BudgetVersion> & { name: string }) => makeBudgetVersion(partial),
    makeBudgetLine: (partial: Partial<BudgetLine> & { accountId: string }) => makeBudgetLine(partial),
    getBudget: (query?: AgentBridgeBudgetQuery | null) => deepClone(buildBudgetSnapshot(api().getProject(), query ?? null)),
    budgetSummary: () => {
      const project = api().getProject();
      const model = computeBudget(project);
      if (!model) return null;
      return deepClone({
        versionId: model.version.id,
        versionName: model.version.name,
        locked: !!model.version.locked,
        versions: (project.budget?.versions || []).map(v => ({
          id: v.id,
          name: v.name,
          lineCount: v.lines.length,
          locked: !!v.locked,
        })),
        categories: model.categories.length,
        accounts: model.categories.reduce((s, c) => s + c.accounts.length, 0),
        lines: model.lineCount,
        linkedLines: model.linkedLineCount,
        pinnedLines: model.pinnedLineCount,
        lineItems: model.categories.flatMap(c => c.accounts).flatMap(a => a.lines).map(l => ({
          id: l.line.id,
          description: l.line.description,
          qty: l.qty,
          rateCents: l.rateCents,
          multiplier: l.multiplier,
          totalCents: l.totalCents,
          currency: l.currency,
          linked: l.linked,
          pinned: l.pinned,
        })),
        totals: {
          baseCents: model.totals.baseCents,
          fringeCents: model.totals.fringeCents,
          markupCents: model.totals.markupCents,
          grandTotalCents: model.totals.grandTotalCents,
          grossTotalCents: model.totals.grossTotalCents,
          estimatedIncentiveCents: model.totals.estimatedIncentiveCents,
          netTotalCents: model.totals.netTotalCents,
        },
        errors: model.errors.map(e => e.message),
      });
    },
    overtimeSummary: (options?: { versionId?: string | null; dayNumber?: number }) => {
      const ctx = computeDayViewsFor(options?.versionId);
      if (!ctx) return null;
      const days = ctx.days.filter(day => day.chronoDay > 0 && (!options?.dayNumber || day.chronoDay === options.dayNumber));
      return deepClone(days.map(day => {
        const result = computeDayOvertime(ctx.project, overtimeDayFromView(ctx.project, day));
        return {
          sectionIndex: result.sectionIndex,
          chronoDay: result.chronoDay,
          date: result.date,
          workDayNumber: result.workDayNumber,
          dayMultiplier: result.dayMultiplier,
          hours: result.hours,
          otHours: result.totalOtHours,
          costCents: result.totalCostCents,
          noRate: result.noRate,
        };
      }));
    },
    makeExpense: (partial?: Partial<Expense>) => deepClone(makeExpense(partial ?? {})),
    makePurchaseOrder: (partial?: Partial<PurchaseOrder> & { number?: string }) => deepClone(makePurchaseOrder(partial ?? {})),
    costReportSummary: (options?: { asOf?: string; from?: string; to?: string; offset?: number; limit?: number }) => {
      const opts = options ?? {};
      const model = computeCostReport(api().getProject(), { asOf: opts.asOf, from: opts.from, to: opts.to });
      if (!model) return null;
      const allRows = flatCostRows(model);
      const offset = Number.isFinite(opts.offset) ? Math.max(0, Math.floor(opts.offset as number)) : 0;
      const limit = Number.isFinite(opts.limit) && (opts.limit as number) > 0 ? Math.floor(opts.limit as number) : null;
      const pageRows = limit == null ? allRows.slice(offset) : allRows.slice(offset, offset + limit);
      const nextOffset = limit != null && offset + pageRows.length < allRows.length ? offset + pageRows.length : null;
      return deepClone<AgentBridgeCostSummary>({
        asOf: model.asOf,
        ...(model.from ? { from: model.from } : {}),
        ...(model.to ? { to: model.to } : {}),
        periodApplied: model.periodApplied,
        versionId: model.versionId,
        expenseCount: model.expenseCount,
        purchaseOrderCount: model.purchaseOrderCount,
        totals: {
          budgetCents: model.totals.budgetCents,
          approvedOverageCents: model.totals.approvedOverageCents,
          actualCents: model.totals.actualCents,
          actualAsOfCents: model.totals.actualAsOfCents,
          committedCents: model.totals.committedCents,
          etcCents: model.totals.etcCents,
          efcCents: model.totals.efcCents,
          varianceCents: model.totals.varianceCents,
          percentUsed: model.totals.percentUsed,
        },
        rows: pageRows.map(row => ({
          key: row.key,
          kind: row.kind,
          depth: row.depth,
          number: row.number,
          name: row.name,
          budgetCents: row.budgetCents,
          actualCents: row.actualCents,
          actualAsOfCents: row.actualAsOfCents,
          committedCents: row.committedCents,
          etcCents: row.etcCents,
          efcCents: row.efcCents,
          varianceCents: row.varianceCents,
          percentUsed: row.percentUsed,
          ...(row.etcReason ? { etcReason: row.etcReason } : {}),
          inBudget: row.inBudget,
        })),
        rowCount: allRows.length,
        offset,
        limit,
        nextOffset,
      });
    },
    searchHelp: async (params) => {
      const query = typeof params?.query === 'string' ? params.query.trim() : '';
      if (!query) throw new Error('[lemon bridge] searchHelp needs a non-empty query.');
      const tab = typeof params?.tab === 'string' ? params.tab.toLowerCase() : '';
      const limit = typeof params?.limit === 'number' ? params.limit : undefined;
      // Lazy import keeps the debug bridge free of the React Help components.
      const { helpModalForTab, searchHelp } = await import('./helpSearch');
      const modal = tab ? helpModalForTab(tab) : undefined;
      return deepClone(searchHelp(query, {
        ...(modal ? { modal } : {}),
        ...(limit != null ? { limit } : {}),
      }));
    },
    getReportRegistry: () => {
      const project = api().getProject();
      const typedByChild = new Map(TYPED_PARENT_COLLECTIONS.map((t) => [t.child as string, t.parent as string]));
      return deepClone<AgentBridgeReportRegistry>({
        collections: COLLECTION_ORDER.map((key) => ({
          key,
          label: COLLECTION_LABELS[key] ?? key,
          contextual: CONTEXTUAL_COLLECTIONS.has(key),
          scoped: !NON_SCOPABLE_COLLECTIONS.has(key),
          typedChildOf: typedByChild.get(key) ?? null,
        })),
        fields: getReportFieldDefs(project).map((f) => ({
          key: f.key,
          label: f.label,
          group: f.group,
          scope: f.scope,
          ...(f.multiValue ? { multiValue: true } : {}),
          ...(f.dayList ? { dayList: true } : {}),
          ...(f.link ? { link: true } : {}),
          ...(f.defaultWidth != null ? { defaultWidth: f.defaultWidth } : {}),
        })),
        blockTypes: [...REPORT_BLOCK_TYPES],
      });
    },
    getReportDesign: (reportId: string) => {
      const design = api().getProject().reportDesigns.find((d) => d.id === reportId);
      return design ? deepClone(design) : null;
    },
    makeReportBlock: (params: Partial<ReportBlock> & { type: ReportBlock['type'] }) => {
      if (!params || !params.type) throw new Error('[lemon bridge] makeReportBlock needs a block type.');
      const { type, ...partial } = params;
      return deepClone(createReportBlock(type, partial));
    },
    presenceAnchorAt: (x: number, y: number) => probeAnchorAt(x, y),
    auditChrome: () => auditChrome(),
    newId: () => generateUUID(),
  };
}