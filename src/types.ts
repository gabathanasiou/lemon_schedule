export type IntExt = string;
export type DayNight = string;
export type RowType = 'SCENE' | 'BREAK' | 'NOTE' | 'DAYBREAK';

export interface Scene {
  id: string;
  ghostOf?: string;
  /** Parent scene this was duplicated from (roadmap 132 Part D) — records the
   *  relationship for the copy badge / Split Manager (E). */
  duplicateOf?: string;
  /** How it was duplicated: `split` (renumbered + body copied), `coverage`
   *  (same number, schedule-only, "copy" badge), or absent (plain duplicate). */
  duplicateKind?: 'split' | 'coverage';
  /** Content anchor of a CUT fragment (roadmap 132 Part E): the first non-empty
   *  tail block text. Content-based (never a raw offset) so it survives imports
   *  and `scriptBaseline` rotation. */
  cutAnchor?: string;
  sceneNumber: string;
  /** MMS sheet number (BreakdownSheetMgr order by number = script order;
   *  the glide breakdown positions match it). */
  sheetNumber?: string;
  /** Script page range the scene occupies (e.g. "21-24"); imported from MSD,
   *  kept for future full-FDX import/render support. */
  scriptPageNumbers?: string;
  pageCount: string;
  pageCountDecimal: number;
  scriptDay: string;
  intExt: IntExt;
  set: string;
  location: string;
  dayNight: DayNight;
  description: string;
  cast: string;
  notes: string;
  backgroundActors: string;
  stunts: string;
  vehicles: string;
  props: string;
  wardrobe: string;
  makeup: string;
  sfx: string;
  vfx: string;
  sound: string;
  music: string;
  animalsAndWranglers: string;
  weapons: string;
  greenery: string;
  artDept: string;
}

/** Retained screenplay body (roadmap 123 Phase 0). Blocks are compact
 *  `[type, text]` tuples so the body persists without duplicating Scene data;
 *  parsers are the single writer. `project.scriptDocument` is the current
 *  body, `project.scriptBaseline` the last imported one (item 38 conflicts /
 *  one-step restore). */
export type ScriptFormat = 'fdx' | 'fountain';

export type ScriptBlockType =
  | 'heading'
  | 'action'
  | 'character'
  | 'parenthetical'
  | 'dialogue'
  /** Dual dialogue columns (Fountain `dual_dialogue` / FDX dual). */
  | 'dual_left'
  | 'dual_right'
  | 'transition'
  | 'shot'
  | 'page_break';

/** Inline formatting run within a screenplay block. Blocks stay compact
 *  `[type, text]`; the optional third element carries styled runs only when the
 *  source had inline bold/italic/underline (FDX `<Text Style>` / Fountain
 *  `**bold**` `*italic*` `_underline_`). `text` is always the full plain text. */
export interface ScriptInline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type ScriptBlock = [ScriptBlockType, string, ScriptInline[]?];

export interface ScriptScene {
  sceneNumber: string;
  /** Script page the scene starts on (FDX <Page> marker), when known. */
  scriptPage?: string;
  blocks: ScriptBlock[];
}

export type ScriptTitlePage = Record<string, string>;

/** A tag on a span of a scene's retained screenplay body (roadmap 123 Phase 2 /
 *  132 Part B). The span is identity-anchored: `sceneId` survives renumbering,
 *  `blockIndex` + character offsets locate the text, and `text` keeps the exact
 *  wording for the "Script: …" display and future re-anchoring. `elementKey`
 *  follows the domain rule — cast is id-keyed, every other category name-keyed.
 *  `recognized` marks a span seen in an imported FDX tag but not yet committed
 *  (rendered dotted until committed). */
export interface ScriptAnnotation {
  id: string;
  sceneId: string;
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  category: string;
  elementKey: string;
  recognized?: boolean;
}

/** A recognised tag emitted by an import parser (roadmap 132 Part B): the same
 *  span data as `ScriptAnnotation` but keyed by scene NUMBER (no live scene id
 *  yet). `commitImport` resolves it to a scene and writes a `ScriptAnnotation`
 *  with `recognized: true` (rendered dotted until committed). */
export interface ScriptAnnotationSeed {
  sceneNumber: string;
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  category: string;
  elementKey: string;
}

/** A scene's diffable field values captured at the last accepted script import
 *  (roadmap 38 conflict reference). `diffScripts` compares it against the live
 *  scene so an in-app edit is flagged ("was: …") before an incoming screenplay
 *  overwrites it. Only string fields + the page count are kept — never the id
 *  (matched scenes keep their identity; a rename must not read as a change). */
export interface SceneFieldSnapshot {
  sceneNumber: string;
  fields: Record<string, string>;
  pageCountDecimal?: number;
}

export interface ScriptDocument {
  format: ScriptFormat;
  /** Imported file name — the visible "which script version" marker in the
   *  Script tab; refreshed on every import/update. */
  name?: string;
  titlePage?: ScriptTitlePage;
  scenes: ScriptScene[];
}

/** Per-element call times (item 99). Absolute (`7:30`) or relative (`-1h`,
 *  `+30m` — relative to the NEXT stage). Optional 1st-AD helper: only stored
 *  values are overrides; everything else is computed from settings + schedule. */
export interface ElementCallTimes {
  pickup?: string;
  arrive?: string;
  hmua?: string;
  costume?: string;
  onSet?: string;
  note?: string;
}

/** A crew member attached to a specific day, with an optional call-time
 *  override. The person's stable id references `project.crew`.
 *  @deprecated item 146 — superseded by {@link DayCrewSlot}; kept only so the
 *  migration can read old saves. New writes go to `DayMeta.crewSlots`. */
export interface DayCrewCall {
  personId: string;
  callTime?: string;
  note?: string;
}

/** One crew slot on a day (or in the project crew template) — a role with an
 *  optional assigned person and an optional call override. The call travels
 *  with the SLOT, not the person, so switching the assigned person keeps it.
 *  The ONE owner of the read/write helpers is `src/lib/dayCrew.ts`. */
export interface DayCrewSlot {
  id: string;
  /** Crew role key (`project.crewRoles`). */
  role: string;
  /** Assigned crew person id; undefined = unfilled slot. */
  personId?: string;
  /** Call override (absolute `7:30` or relative `-1h`), anchored on the
   *  DEPARTMENT call (the dept pre-call resolved against the day call). */
  callTime?: string;
  /** Explicitly no call — wins over the department / day call (blank box). */
  noCall?: boolean;
  /** Who/where this crew member reports to (item 156) — a Locations-DB id
   *  (`project.locations`). Overrides the department default, which overrides
   *  the everyone default; resolve via `resolveSlotReportToId`. */
  reportToId?: string;
  /** Optional free note carried to the call sheet. */
  note?: string;
}

/** Manual weather for one production day (roadmap 301). Blank fields fall
 *  back to the fetched value, so ticking the override does not force retyping
 *  every value. `enabled: false` keeps the typed values but shows the API. */
export interface DayWeatherOverride {
  enabled: boolean;
  sunrise?: string;
  sunset?: string;
  weather?: string;
  tempMin?: number | null;
  tempMax?: number | null;
}

/** Day properties stored on the governing DAYBREAK row (D4). Everything here
 *  governs the section BELOW the daybreak, matching `daybreakCallTime`.
 *  Nothing should read these fields raw — go through `src/lib/dayMeta.ts`. */
export interface DayMeta {
  /** Master location (Locations DB id). */
  locationId?: string;
  /** Key locations (DB ids, ordered). */
  locationIds?: string[];
  /** Day notes / announcements (fed to call sheets). */
  note?: string;
  /** Manual sun/weather for this day (roadmap 301) — wins over the API at
   *  render time; blank fields fall back to the fetched value. */
  weatherOverride?: DayWeatherOverride;
  /** Day crew (crew person ids). Empty/undefined = full roster.
   *  @deprecated item 146 — superseded by `crewSlots`. */
  crewIds?: string[];
  /** Per-person call overrides / notes for this day (item 99).
   *  @deprecated item 146 — superseded by `crewSlots`. */
  crewCalls?: DayCrewCall[];
  /** Item 146: the day's crew roster as department/role slots. Undefined =
   *  inherit the project crew template (which itself derives from the roster
   *  when unset). */
  crewSlots?: DayCrewSlot[];
  /** Item 146: departments excluded from this day's call sheet. */
  excludedCrewDepts?: string[];
  /** Department key → call-time expression (absolute or relative). */
  departmentPrecalls?: Record<string, string>;
  /** Item 156: day-wide "Report to" override — a Locations-DB id
   *  (`project.locations`). Blank = the project crew template's default. */
  reportToId?: string;
  /** Item 156: department key → "Report to" location id for this day. Blank /
   *  missing keys fall back to the template's department defaults. */
  departmentReportTo?: Record<string, string>;
  /** category → element key → call times (item 99). */
  elementCalls?: Record<string, Record<string, ElementCallTimes>>;
  /** Item 164: elements added to this day with no scheduled scene — a fitting,
   *  an agency day. `category → keys` in the SAME key space as `elementCalls`
   *  (cast = Board IDs, every other category = names). The day read model
   *  (`dayView`) and the `elementCallsOfDay` report resolver merge these into
   *  the day's element set, so the grid and the call sheet never diverge. */
  extraElements?: Record<string, string[]>;
  /** Report design id → per-day callSheetEdit zone blocks (item 10). */
  callSheets?: Record<string, ReportBlock[]>;
  /** Break/NOTE row ids ticked for call-sheet inclusion (default: all). */
  includeBreaks?: string[];
  includeNotes?: string[];
  /** Phase 3 (roadmap 334): actual times, policy overrides and the posted
   *  expense ids for this day's overtime. */
  overtime?: DayOvertime;
  /** RM-361: durable production-day identity, anchored lazily on Start
   *  (`report.source.productionDayId`). Travels with this day's meta; never
   *  copied by day-copy or version cloning. */
  productionDayId?: string;
}

export interface ScheduleRow {
  id: string;
  type: RowType;
  containerId: number | null;
  order: number;
  
  // SCENE specific
  sceneId?: string;
  estimatedDuration?: number; // minutes
  descriptionOverride?: string; // If edited purely on schedule
  
  // BREAK specific
  breakLabel?: string;
  breakDuration?: number; // minutes
  isTimed?: boolean;
  
  // NOTE specific
  noteText?: string;
  noteColor?: string;
  noteTextColor?: string;

  // DAYBREAK specific
  daybreakLabel?: string;
  daybreakCallTime?: string;
  daybreakDate?: string;
  /** Day properties; governs the section BELOW this row (same convention as
   *  `daybreakCallTime`). Access via `src/lib/dayMeta.ts`. */
  daybreakMeta?: DayMeta;

  pinned?: boolean;
}

export interface DayTypeDef {
  key: string;
  label: string;
  /** Calendar/DOOD chip color (inline style; built-ins fall back to class defaults). */
  color?: string;
  /** Status icon (Lucide name, `CUSTOM_ICON_OPTIONS` vocabulary). Built-ins
   *  have implicit icons (hold→Pause, travel→Plane, holiday→Sun). */
  icon?: string;
  /** Whether cast/elements can be attached to days of this type (like
   *  travel/hold). Built-ins: hold + travel yes, holiday no. */
  attachable?: boolean;
  /** Whether the type can be explicitly marked on calendar days. Built-in
   *  "Work" is the default state of every shooting day — never marked
   *  (marking would skip the date from the schedule). */
  markable?: boolean;
  /** Built-in types (hold/travel/holiday): keys locked, label/color editable. */
  builtin?: boolean;
}

export interface NonShootDate {
  date: string; // YYYY-MM-DD
  /** Day-type key (see `Project.dayTypes`; built-ins: hold/travel/holiday). */
  status?: string;
  /** Set by the Production Dates modal's days-off sync: this Day Off status
   *  was created from the weekly pattern. Only pattern-created entries are
   *  ever removed when a weekday is unchecked — hand-made statuses and event
   *  cards always survive. STICKY: entry updates that don't mention it keep
   *  the existing flag (see `upsertNonShootDate`), so a generated day off
   *  cycled through other statuses stays generated. */
  pattern?: boolean;
  /** Type key → category → element keys attached that day (cast = IDs, other
   *  categories = names; `'*'` = whole category). `travel`/`hold` lists were
   *  folded into `lists.travel`/`lists.hold` by the LOAD migration. */
  lists?: Record<string, Record<string, string[]>>;
  /** Per-element notes: type key → category → element key → note text
   *  (element keys follow `elementMatchId`: cast = IDs, others = names;
   *  `'*'` = whole category). ONE note per element — each element's card
   *  carries its own ("FISHERMAN's travel: from Singapore"). */
  comments?: Record<string, Record<string, Record<string, string>>>;
}

export interface ScheduleVersion {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  rows: ScheduleRow[];
  legacy?: boolean;
}

/** An independent calendar plan: production window + day statuses/events.
 *  The stripboard's section dates/call times derive from the ACTIVE calendar
 *  version (the date cursor skips statused dates), so switching calendar
 *  versions shifts the schedule's dates. Schedule versions and calendar
 *  versions are independent axes (item 66). */
export interface CalendarVersion {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  nonShootDates?: NonShootDate[];
  productionStart?: string;
  /** Production window (MMS-style): prep starts before production; post end
   *  closes the window. The calendar range spans prepStart..postEnd. */
  prepStart?: string;
  postEnd?: string;
  /** Weekly days-off pattern, Mon=0..Sun=6 — materialized via the Production
   *  Dates modal's Apply Days Off. */
  weeklyDaysOff?: number[];
}

export interface TrashItem {
  scene: Scene;
  deletedAt: number;
  versionName: string;
}

export interface VersionTrashItem {
  version: ScheduleVersion;
  deletedAt: number;
}

export interface CalendarVersionTrashItem {
  version: CalendarVersion;
  deletedAt: number;
}

export interface RuleTrashItem {
  rule: ProjectRule;
  deletedAt: number;
}

export interface RibbonTrashItem {
  design: RibbonDesign;
  deletedAt: number;
}

export interface ColorRuleTrashItem {
  rule: ColorRule;
  deletedAt: number;
}

export type ProjectRule =
  | { id: string; type: 'MAX_HOURS'; castId: string; maxHours: number; dates?: string[] }
  | { id: string; type: 'DATE_RESTRICTION'; castId: string; dates: string[] }
  | { id: string; type: 'TIME_WINDOW'; castId: string; dates: string[]; windowStart?: string; windowEnd?: string }
  | { id: string; type: 'CAST_CONFLICT'; castIds: string[]; conflictCastIds: string[] }
  | { id: string; type: 'CAST_SCENE_FLAG'; castIds: string[] }

export type RuleType = ProjectRule['type'];

export interface RuleViolation {
  ruleId: string;
  ruleType: 'MAX_HOURS' | 'DATE_RESTRICTION' | 'TIME_WINDOW' | 'CAST_CONFLICT' | 'CAST_SCENE_FLAG';
  castId?: string;
  message: string;
  detail?: string;
  containerId?: number;
  sceneId?: string;
  sceneIds?: string[];
}

export interface SceneColorEntry {
  intExt: string;
  dayNight: string;
  background: string;
  text: string;
}

export interface ColorRuleCondition {
  category: string;
  elementId: string;
}

export type ColorOverride =
  | { type: 'single'; background: string; text: string }
  | { type: 'matrix'; sceneColors: SceneColorEntry[] };

export interface ColorRule {
  id: string;
  name: string;
  enabled: boolean;
  conditions: ColorRuleCondition[];
  override: ColorOverride;
}

export interface SceneColorPalette {
  intExtOptions: string[];
  dayNightOptions: string[];
  sceneColors: SceneColorEntry[];
  colorRules?: ColorRule[];
  selectedStripBg: string;
  selectedStripText: string;
  dayHeaderBg: string;
  dayHeaderText: string;
  dayFooterBg: string;
  dayFooterText: string;
  noteBg: string;
  noteText: string;
  fallbackStripBg?: string;
  fallbackStripText?: string;
}

/** Raw → canonical heading-value mappings (roadmap 127). Added values live in
 *  `colorPalette.intExtOptions`/`dayNightOptions` (the Colors tab source of
 *  truth); this only records values the user MAPS to an existing one. */
export interface HeadingAliases {
  intExt?: Record<string, string>;
  dayNight?: Record<string, string>;
}

export interface CastMember {
  id: string;
  name: string;
  /** Performer + booking details (roadmap 157) — the MMS Cast Members
   *  properties, all optional so older projects need no migration.
   *  `performer` is MMS "Full Name"; `email` is a Lemon addition (MMS has no
   *  email); `per` is MMS "Per" (rate basis). */
  performer?: string;
  phone?: string;
  email?: string;
  agent?: string;
  agentPhone?: string;
  /** Agent email — the agent block mirrors the performer contact block. */
  agentEmail?: string;
  address?: string;
  rate?: string;
  per?: string;
  /** Phase 3 (roadmap 334) — numeric pay basis for overtime. `rate`/`per`
   *  stay the MMS display/import fields; these are the computed source. */
  rateCents?: number;
  rateUnit?: 'hour' | 'day' | 'flat';
  guaranteeHours?: number;
  overtime?: OvertimePersonSettings;
  notes?: string;
}

export interface ProjectElement {
  /** Stable registry key (initialised to the name at creation, kept across
   *  renames). Scenes reference non-cast categories by NAME, not this id. */
  id: string;
  name: string;
  /** MMS-style Board ID — numeric string, unique per category, 1-based
   *  (roadmap 257). A label, never a reference: scenes keep referencing
   *  non-cast categories by name. Cast's Board ID is `CastMember.id` and is
   *  never duplicated here. */
  boardId?: string;
}

/** One-way anchor→linked element link (roadmap 44) — LEGACY shape, migrated
 *  into `Project.links` on load (roadmap 308). New writes use `Link`. */
export interface ElementLink {
  id: string;
  anchorCategory: string;
  anchorValue: string;
  linkedCategory: string;
  linkedValue: string;
}

/** What a unified link side points at (roadmap 308). */
export type LinkKind = 'element' | 'crew' | 'department' | 'location';

/**
 * Unified association (roadmap 308) — ONE store for element rules, crew
 * attachments, whole-department coverage and location links. Values are
 * `elementMatchId` for elements (cast = Board ID, others = name), person ids
 * for crew, a DEPARTMENT NAME for `department` (everyone in it, including
 * future joiners) and location ids for locations. ONLY `element → element`
 * links propagate into scenes; the other kinds are associations. Canonical
 * direction: the element owns its element/crew/department/location links; crew
 * owns person→person links.
 */
export interface Link {
  id: string;
  anchorKind: LinkKind;
  /** Element category when `anchorKind === 'element'`. */
  anchorCategory?: string;
  anchorValue: string;
  linkedKind: LinkKind;
  /** Element category when `linkedKind === 'element'`. */
  linkedCategory?: string;
  linkedValue: string;
}

export interface CustomCategoryDef {
  key: string;
  label: string;
  icon: string;
  multiValue?: boolean;
}

export interface ElementTrashItem {
  category: string;
  element: ProjectElement;
  deletedAt: number;
}

export interface CategoryTrashItem {
  category: CustomCategoryDef;
  elements: ProjectElement[];
  sceneValues: Record<string, string>;
  deletedAt: number;
}

export interface CrewTrashItem {
  person: CrewPerson;
  role: string;
  roleLabel: string;
  deletedAt: number;
}

// Legacy single-row ribbon column (kept for migration)
export interface SceneRibbonColumn {
  key: string;
  width: number;
}

export const SCENE_RIBBON_DEFAULTS: SceneRibbonColumn[] = [
  { key: 'sceneNumber', width: 40 },
  { key: 'duration', width: 40 },
  { key: 'intExt', width: 40 },
  { key: 'set', width: 200 },
  { key: 'dayNight', width: 75 },
  { key: 'cast', width: 50 },
  { key: 'pageCount', width: 50 },
];

// Multi-row ribbon design (new)
export interface RibbonCell {
  id: string;
  field: string;          // 'sceneNumber' | 'set' | 'cast' | '' for spacer | 'text'
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  truncation?: boolean;   // false = disable text truncation (show full content)
  overflowVisible?: boolean; // text overflows cell bounds without wrapping
  prefix?: string;
  suffix?: string;
  textContent?: string;   // for 'text' type static cells
  textSizeOffset?: number; // px offset vs the design's master textSize (−8…+8); 0/unset = master
}

export interface RibbonRow {
  id: string;
  name: string;
  cells: RibbonCell[];
}

export interface RibbonDesign {
  id: string;
  name: string;
  colWidths: number[];    // global column widths shared by all rows (percentages summing to 100)
  rows: RibbonRow[];
  createdAt: number;
  cellPaddingV?: number;
  cellPaddingH?: number;
  edgePadding?: number;
  textSize?: number;      // master text size in px (default 14 for new designs); unset = legacy 8pt
}

// ---- Reports Designer -------------------------------------------------------

export interface CrewPerson {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  /** Phase 3 (roadmap 334) — pay basis. `rateCents` is per `rateUnit`; hourly
   *  overtime derives from a day rate ÷ the policy's daily hours. */
  rateCents?: number;
  rateUnit?: 'hour' | 'day' | 'flat';
  guaranteeHours?: number;
  overtime?: OvertimePersonSettings;
}

export interface CrewRole {
  key: string;
  label: string;
  builtin?: boolean;
  /** Department section (crew manager sidebar grouping) for custom roles;
   *  built-ins derive theirs from the crew catalog. Omitted/empty → "Other". */
  department?: string;
  /** Element categories this position works with (roadmap 11) — feeds report
   *  and rule scoping. `undefined` = the catalog default for a built-in role
   *  (`DEFAULT_ROLE_CATEGORIES`); `[]` = explicitly none. Always resolve via
   *  `resolveRoleCategories` — never read the raw field. */
  categories?: string[];
}

/** Crew person ↔ target link (roadmap 11) — one-way, anchor = the crew person.
 *  `elementKey` is `elementMatchId` space (cast = Board ID, others = name).
 *  `category` may be the reserved `CREW_LINK_TARGET` ('crew') to link to
 *  ANOTHER crew person instead of an element — `elementKey` is then the target
 *  person id. A parallel model to `ElementLink` (whose sides are category+value
 *  pairs); never overload `elementLinks`. Helpers in `lib/crewLinks.ts`. */
export interface CrewLink {
  id: string;
  personId: string;
  category: string;
  elementKey: string;
}

export interface ProjectLocationNearby {
  /** Location DB id of the nearest hospital / police station (links, not text). */
  hospitalId?: string;
  policeId?: string;
}

export interface ProjectLocation {
  /** Stable uuid — scenes/days will reference locations by this id later. */
  id: string;
  name: string;
  /** Key into `project.locationTypes` (label-based, like crew roles). */
  type: string;
  address?: string;
  /** Human geocode label (e.g. Nominatim display_name). */
  place?: string;
  lat?: number;
  lng?: number;
  contactName?: string;
  phone?: string;
  email?: string;
  notes?: string;
  /** Nearest-facility references into the same locations DB. */
  nearby?: ProjectLocationNearby;
}

export interface LocationTrashItem {
  location: ProjectLocation;
  deletedAt: number;
  /** The type's human label at delete time — restore re-creates a deleted
   *  type with this, not the slug (roadmap 31). */
  typeLabel?: string;
}

/** One call-time stage (item 99). Stages are ordered earliest→latest; the LAST
 *  stage is the anchor (On Set) computed from the element's first scene. */
export interface CallStageDef {
  key: string;
  label: string;
  /** Short column header (P, Arr, HMU, Cost, OnSet). */
  abbrev?: string;
  /** Default lead expression relative to the NEXT (later) stage: `-1h`, `-45m`. */
  lead?: string;
}

export interface CallTimeSettings {
  stages: CallStageDef[];
  /** category key → stage keys that apply (defaults: cast = all,
   *  backgroundActors = arrive + onSet). */
  categoryStages: Record<string, string[]>;
  /** RM-361: explicit per-category "Track on Daily Report" overrides
   *  (category key → boolean). Absent = default: tracked except cast and
   *  backgroundActors. Additive/legacy-safe. */
  resourceTracking?: Record<string, boolean>;
}

/** Project-level crew template (item 99, rebuilt by item 146): the default
 *  day arrangement. `slots` is the full department/role/person arrangement
 *  every day inherits until it is customized; `departmentPrecalls` are the
 *  project default department anchors; `excludedCrewDepts` are whole
 *  departments omitted from every call sheet by default. When `slots` is
 *  unset it derives from the roster (one slot per role, first person). */
export interface CrewTemplate {
  /** @deprecated item 146 — superseded by `slots`. */
  crewIds?: string[];
  slots?: DayCrewSlot[];
  excludedCrewDepts?: string[];
  departmentPrecalls?: Record<string, string>;
  /** Item 156: project default "Report to" location id for every crew member. */
  reportToId?: string;
  /** Item 156: department key → default "Report to" location id (overridden
   *  per slot, and per day through `DayMeta.departmentReportTo`). */
  departmentReportTo?: Record<string, string>;
}

export interface ProductionInfo {
  paySettings?: import('./lib/payTypes').PaySettings;
  company?: string;
  studio?: string;
  productionOffice?: string;
  address?: string;
  phone?: string;
  email?: string;
  startDate?: string;
  wrapDate?: string;   // auto-computed from last section date (read-only display)
  dateFormat?: string; // global report date format (Production tab) — source of truth
  timezone?: string;   // IANA id (e.g. 'Europe/London'); empty = browser default
  /** Optional 1st-AD call-time helper settings (item 99). */
  callTimes?: CallTimeSettings;
  /** Phase 3 (roadmap 334): the project default overtime policy for crew and
   *  the separate cast preset. Editable data — no hardcoded union rules. */
  overtime?: OvertimePolicy;
  castOvertime?: OvertimePolicy;
}

export type ReportCollection =
  | 'scenes' | 'days' | 'cast' | 'elements' | 'categories' | 'crew' | 'departments' | 'violationTypes' | 'locations' | 'locationTypes'
  | 'scenesOfDay' | 'scenesOfElement' | 'scenesOfCast' | 'daysOfCast' | 'elementsOfCategory' | 'elementsOfScene' | 'locationsOfType'
  | 'dayTypes' | 'dayTypesOfElement' | 'crewOfDay' | 'elementCallsOfDay' | 'departmentCallsOfDay' | 'locationsOfDay'
  // Budgeting (roadmap 334 phase 1)
  | 'budgetCategories' | 'budgetAccounts' | 'budgetLines' | 'budgetLinesOfAccount'
  // Cost tracking (roadmap 334 phase 2)
  | 'costReport' | 'expenses' | 'expensesOfDay' | 'purchaseOrders'
  // Daily Production Report historical print (RM-361 Wave 5)
  | 'reportedDays' | 'reportedCrew' | 'reportedCast' | 'reportedResources'
  | 'reportedBreaks' | 'reportedDepartments' | 'reportedExceptions';

export type EmptyBehavior = 'show' | 'hideText' | 'hideBlock';
export type RepeatAxis = 'rows' | 'columns';

export interface ReportTableColumn {
  id: string;
  field: string;
  width: number;        // %, sums to 100
  align?: 'left' | 'center' | 'right';
  bold?: boolean;       // per-column cell style
  italic?: boolean;
  skipEmpty?: boolean;  // hide rows where this column's cell is empty
  /** Free-table mode: the column header text (falls back to `field`). */
  label?: string;
}

/** One literal row of a free table (item 10): rich-text cells (may
 *  contain `{{field}}` / lookup tokens), one per `columns` entry. */
export interface ReportCustomRow {
  id: string;
  cells: string[];
  /** Designer-set row height (px) from the row-resize grip — applied as
   *  min-height in designer, preview and print. Unset = content height. */
  height?: number;
}

/** One merged-cell rectangle in a free table (roadmap 189). Anchored by
 *  stable row + column ids (`rowId: 'header'` = the header band); covered
 *  cells are DERIVED — never stored. `colSpan`/`rowSpan` count cells. */
export interface ReportCellMerge {
  rowId: string;
  colId: string;
  colSpan: number;
  rowSpan: number;
}

/** Per-cell typography override on a free table (roadmap 189), keyed by
 *  `${rowId}:${colId}` on `ReportBlock.cellStyles`. Unset fields fall back to
 *  the column/table defaults. Column remaps keep the key valid (colId is
 *  stable); "reset cells" clears the entries. */
export interface ReportCellStyle {
  fontFamily?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  /** Paragraph style: id of a `project.reportTextStyles` entry. */
  textStyle?: string;
}

export interface ReportTableRow {
  id: string;
  cells: { id: string; field: string; align?: 'left' | 'center' | 'right' }[];
}

export interface ReportColumn {
  id: string;
  width: number;        // %, sums to 100
  blocks: ReportBlock[];
}

export interface ReportBlock {
  id: string;
  type: 'text' | 'field' | 'repeat' | 'table' | 'columns' | 'ribbon' | 'pageBreak' | 'spacer' | 'image' | 'map' | 'link' | 'callSheetEdit' | 'relative' | 'callTimes' | 'crewTable' | 'precalls' | 'budgetTable';
  // text / field
  text?: string;                 // static text; may contain {{key}} tokens
  url?: string;                  // link block: href (may contain {{key}} tokens)
  field?: string;                // empty = "Select field…" state
  prefix?: string;
  suffix?: string;
  itemPrefix?: string;           // per-item affixes for multi-value attributes
  itemSuffix?: string;
  itemSeparator?: string;
  dayFormat?: 'dayNumDate' | 'dayNum' | 'date'; // day-list display mode (Work/Hold/Travel Days)
  emptyBehavior?: EmptyBehavior;
  // repeat
  collection?: ReportCollection;
  category?: string;             // for 'elements' / 'elementsOfScene'
  skipEmptyCategories?: boolean; // for 'categories' — on unless explicitly off
  excludedCategories?: string[]; // for 'categories' — categories to omit
  counterStart?: number;         // 0 or 1 — where the Document Counter starts
  scopedToParent?: boolean;      // nested repeats/tables: only items in the parent's context — on unless explicitly off
  /** Element repeats/tables (elements / elementsOfCategory / cast): list ONLY
   *  elements with ≥1 stripboard scene row ("Only scheduled elements",
   *  roadmap 381). Off by default — the full catalogue stays the default. */
  scheduledOnly?: boolean;
  /** Filter rows to items whose `field` value is one of `values` (item 100).
   *  Applies to repeats/tables in the shared resolution path. */
  itemFilter?: { field: string; values: string[] };
  children?: ReportBlock[];
  gap?: number;                  // pt between repeated items
  // relative (next/previous-item context shifter — mini-repeater)
  relativeOffset?: number;       // +1 = next item, -1 = previous
  relativeCount?: number;        // how many items to stack (default 1)
  /** "Show location" pick: the TYPE key of the location an item's location
   *  attributes render (roadmap 6/9). Unset = the item's FIRST location. */
  locationChoice?: string;
  // precalls grid (item 159)
  /** Precalls block: include departments with no pre-call (showing their
   *  effective call) — off = only departments carrying a pre-call. */
  precallsAll?: boolean;
  /** Precalls block, `precallsAll` mode: include only these departments
   *  (undefined = every department on the day). */
  precallsDepts?: string[];
  /** Precalls block: one column per department with a single call row
   *  (default) or one department per row. */
  precallsLayout?: 'vertical' | 'horizontal';
  // table (repeat + table shape)
  repeatAxis?: RepeatAxis;
  colWidths?: number[];          // rows-mode, % summing to 100
  tableRows?: ReportTableRow[];  // rows-mode: multiple design rows per item
  /** Free-table mode (item 10): literal rows × columns, every cell a
   *  rich-text cell with `@` tokens. Overrides collection resolution. */
  custom?: boolean;
  customRows?: ReportCustomRow[];
  /** Free table: merged-cell rectangles (roadmap 189) — horizontal and/or
   *  vertical spans anchored by row/column ids. */
  cellMerges?: ReportCellMerge[];
  /** Free table: per-cell typography overrides keyed `rowId:colId` (roadmap
   *  189) — reset clears them back to the column/table defaults. */
  cellStyles?: Record<string, ReportCellStyle>;
  showHeader?: boolean;
  /** Wave 6: table footer cells (typed summaries or literal text), built by
   *  the separate footer builder — absent on existing designs. */
  summaryFooter?: { cells: (import('./lib/reportSummary').ReportSummary | string)[] };
  showBorders?: boolean;          // table cell borders — on unless explicitly off
  skipEmptyRows?: boolean;        // hide items whose cells are all/partly empty
  headerField?: string;          // columns-mode: item identity row
  /** Optional title rendered top-left ABOVE the table (roadmap 140) for
   *  table / callTimes / crewTable / precalls — a REAL text block (same renderer, same
   *  chrome controls, default centered). Off unless `showTitle`. */
  titleBlock?: ReportBlock;
  showTitle?: boolean;
  titleRepeat?: boolean;         // repeat the title on every pagination fragment
  /** Crew table (roadmap 298): repeat the column header at the top of every
   *  pagination fragment. Default ON — only an explicit `false` turns it off. */
  repeatHeader?: boolean;
  /** Crew table (item 156): print the optional "Report To" column. Off unless
   *  explicitly on — existing crew tables keep their five fixed columns. */
  showReportTo?: boolean;
  // budgetTable (roadmap 334) — budget/cost report print table
  budgetMode?: 'topsheet' | 'accounts' | 'lines' | 'costReport' | 'hotCost' | 'cashflow' | 'comparison';
  budgetCategories?: string[];   // selected category ids; unset = all
  budgetAccounts?: string[];     // selected account ids; unset = all
  budgetColumns?: string[];      // subset of the mode's columns
  /** comparison mode: the two budget versions to compare (read-only). Unset
   *  primary = the active version. Block-level so a saved design prints the
   *  same pair; never changes `activeVersionId`. */
  budgetVersionId?: string;
  budgetCompareVersionId?: string;
  showZero?: boolean;
  showFringes?: boolean;
  showNotes?: boolean;
  showPercent?: boolean;
  costAsOf?: string;             // ISO; unset = print date
  costPeriod?: { from: string; to: string };
  axis?: 'columns' | 'rows';     // attributes as columns (default) or rows (matrix)
  columns?: ReportTableColumn[]; // simple column defs (field/align/width) — canonical table model
  // columns (Notion-style)
  cols?: ReportColumn[];
  // ribbon
  ribbonId?: string;
  ribbonCallTimes?: boolean;  // show call-time cells in strips + daybreak CALL/end time — off unless explicitly on
  ribbonDurations?: boolean;  // show duration cells in strips + footer shoot/break — off unless explicitly on
  ribbonNotes?: boolean;      // show NOTE rows — on unless explicitly off
  ribbonBreaks?: boolean;     // show BREAK rows — off unless explicitly on
  ribbonDayBreaks?: boolean;  // daybreak halves (START OF DAY / End of Day) — off unless explicitly on
  ribbonHeaders?: boolean;    // legacy alias of ribbonDayBreaks (read-only fallback)
  // style
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  paddingV?: number;
  paddingH?: number;
  textStyle?: string;              // id of a project.reportTextStyles entry (linked style)
  /** Background fill (hex) for text/field blocks — auto text color follows
   *  the background's relative luminance (roadmap 28). */
  background?: string;
  /** Full-box border for text/field/title blocks (default off). The colour,
   *  width and corner radius fall back to the legacy 1px default. */
  border?: boolean;
  borderColor?: string;            // outline colour; unset = REPORT_BORDER_COLOR
  borderWidth?: number;            // px; unset = 1
  borderRadius?: number;           // px; unset = 0
  // spacer
  height?: number;
  spacerStyle?: 'none' | 'black' | 'line' | 'dotted';
  spacerThickness?: number;      // px; line style only
  // image
  imageDataUrl?: string;         // attached image (data URL, embedded in the design)
  imageWidth?: number;           // percent of the content width; unset/100 = full width
  imageHeight?: number;          // px; unset = natural aspect ratio at the chosen width
  imageFit?: 'contain' | 'cover' | 'fill'; // only meaningful with imageHeight
  imageAlign?: 'left' | 'center' | 'right'; // box position in the content width; unset = left
  imageAnchorY?: 'top' | 'center' | 'bottom'; // content anchor (object-position Y); unset = center
  // map
  mapLat?: number;
  mapLng?: number;
  mapPlace?: string;             // full display string (reverse-geocoded)
  mapAddress?: string;           // structured parts — drive the address bar format
  mapCity?: string;
  mapPostcode?: string;
  mapCountry?: string;
  mapHeight?: number;            // px
  mapZoom?: number;
  mapOpenLink?: 'none' | 'google' | 'apple' | 'citymapper'; // "open in maps" link
  mapInheritLocation?: boolean;  // resolve via getReportLocation(ctx, item) instead of own pin
}

export type ReportPaperSize = 'A4' | 'Letter' | 'Legal' | 'A3';

export interface ReportPageMargins {
  top: number;    // mm
  right: number;  // mm
  bottom: number; // mm
  left: number;   // mm
}

/** Per-design page geometry (item 160). Persisted on ReportDesign; all reads
 *  go through `designPageSetup()` in lib/reportPage.ts. */
export interface ReportPageSetup {
  size: ReportPaperSize;
  orientation: 'portrait' | 'landscape';
  margins: ReportPageMargins;
  /** Percent; 100 = 1:1. Clamped 50–200. */
  scale: number;
}

export interface ReportDesign {
  id: string;
  name: string;
  createdAt: number;
  /** Legacy orientation mirror — still written for old readers; never read
   *  directly. All reads go through `designPageSetup()`. */
  page: 'portrait' | 'landscape';
  /** Lazy migration: absent = legacy defaults. */
  pageSetup?: ReportPageSetup;
  blocks: ReportBlock[];
  header?: ReportBlock[];        // rendered at the top of every page
  footer?: ReportBlock[];        // rendered at the bottom of every page
  headerSkipFirst?: boolean;     // hide the header on page 1
  footerSkipFirst?: boolean;     // hide the footer on page 1
  /** Historical scope for `reported*` collections (RM-361 Wave 5). */
  reportedScope?: import('./lib/reportedDays').ReportedScope;
}

/** Reports-designer display mode (roadmap 203). Fields = chips/keys everywhere
 *  with single-click editing; Values = the final look, double-click/tap-again
 *  to edit. Designer-only — preview and print always render values. */
export type ReportViewMode = 'fields' | 'values';

/** Named text style (Word/Pages-like): blocks link to one via `textStyle`. */
export interface ReportTextStyle {
  id: string;
  name: string;
  fontSize: number;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
}

/** Named block-surface preset (fill + outline + padding). Presets are COPIED
 *  onto the block — changing a preset never restyles existing blocks. */
export interface ReportBlockStyle {
  id: string;
  name: string;
  background?: string;
  border?: boolean;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  paddingV?: number;
  paddingH?: number;
}

export interface ReportTrashItem {
  design: ReportDesign;
  deletedAt: number;
}

// ---- Budgeting (roadmap 334) -------------------------------------------------
// Canonical model: `docs/BUDGETING.md` §3. Money is ALWAYS integer minor units
// (cents); percentages/quantities are plain numbers. The chart of accounts and
// library are shared across versions; only line values are per version.

export type MoneyCents = number;
export type BudgetGroupKind = 'atl' | 'btl' | 'post' | 'other';
export type BudgetLineKind = 'labor' | 'purchase' | 'rental' | 'allowance' | 'flat';

export interface BudgetCategory {
  id: string;
  number: string;
  name: string;
  group: BudgetGroupKind;
  sort: number;
  color?: string;
  notes?: string;
  locked?: boolean;
}

export interface BudgetAccount {
  id: string;
  categoryId: string;
  number: string;
  name: string;
  sort: number;
  notes?: string;
  locked?: boolean;
}

/** A schedule-derived quantity source. The line's quantity is computed at read
 *  time from the active schedule/calendar unless `qtyOverride` pins it. */
export type BudgetLineSource =
  | { kind: 'shootDays'; label?: string }
  | { kind: 'crewRole'; roleKey: string; personId?: string }
  | { kind: 'cast'; castId: string }
  | { kind: 'location'; locationId: string }
  | { kind: 'element'; category: string; key: string }
  | { kind: 'perDay'; method?: string };

export interface BudgetLine {
  id: string;
  accountId: string;
  description: string;
  kind?: BudgetLineKind;
  qty: number;
  unit: string;
  rateCents: MoneyCents;
  multiplier: number;
  qtyFormula?: string;
  rateFormula?: string;
  multiplierFormula?: string;
  currency?: string;
  fxRate?: number;
  fringes?: string[];
  fringeRangeId?: string;
  groups?: string[];
  locationId?: string;
  setId?: string;
  phase?: 'prep' | 'shoot' | 'wrap' | 'post';
  startDate?: string;
  endDate?: string;
  capCents?: MoneyCents;
  notes?: string;
  etcCents?: MoneyCents;
  etcReason?: string;
  approvedOverageCents?: MoneyCents;
  original?: { qty: number; rateCents: MoneyCents; multiplier: number; totalCents: MoneyCents };
  /** Schedule link: quantity/rate derive from the schedule unless pinned. */
  source?: BudgetLineSource;
  qtyOverride?: number;
  rateOverride?: MoneyCents;
  /** Package A: new fixed deals charge Rate once (Qty/Mult inactive = 1).
   *  Missing/false = legacy Flat/Allow multiplication, preserved verbatim. */
  fixedFee?: boolean;
  /** Package A: explicit conversion from a linked schedule's source unit into
   *  this line's unit (only applies while unit === toUnit). */
  conversion?: { fromUnit: string; toUnit: string };
  sort: number;
}

export interface BudgetVersion {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  lines: BudgetLine[];
  /** Package D (RM-426 option A): version-specific exclusions. Any exclusion
   *  wins; omitted legacy arrays are migrated once from shared built-in group
   *  exclusions. An explicit empty array stays empty on reload. */
  excludedSections?: BudgetGroupKind[];
  excludedGroups?: string[];
  /** Per-version overrides for settings (currency/fringe posting); unset = Budget.settings. */
  settings?: Partial<BudgetSettings>;
  /** Approved scenario: editing is frozen and linked quantities are pinned. */
  locked?: boolean;
  lockedAt?: number;
  note?: string;
}

export interface BudgetVersionTrashItem {
  version: BudgetVersion;
  deletedAt: number;
}

export interface BudgetFringe {
  id: string;
  name: string;
  calc: 'percent' | 'fixedPerUnit' | 'flat';
  percent?: number;
  amountCents?: MoneyCents;
  cutoffCents?: MoneyCents;
  /** Package A: optional time-unit basis for a fixed-per-unit fringe
   *  (converts effective Qty × Mult into this unit once). Unset = legacy
   *  per-line-unit rule. */
  basisUnit?: string;
  groups?: string[];
  posting?: 'topsheet' | 'category' | 'account';
  color?: string;
  notes?: string;
}

export interface BudgetGroup {
  id: string;
  name: string;
  color?: string;
  /** false = excluded from totals (MMB InBT off). */
  inBudget?: boolean;
  notes?: string;
}

/** Lines sharing a fringeRangeId form one cutoff range (MMB fringe range). */
export interface BudgetFringeRange {
  id: string;
  name: string;
}

export interface BudgetGlobal {
  id: string;
  symbol: string;
  description?: string;
  unit?: string;
  value?: number;
  formula?: string;
  system?: boolean;
}

export interface BudgetUnit {
  id: string;
  name: string;
  plural: string;
  type: 'time' | 'quantity' | 'flat' | 'percent';
  hours?: number;
  color?: string;
}

export interface BudgetCurrency {
  code: string;
  symbol?: string;
  rateToBase?: number;
}

export interface BudgetMarkup {
  id: string;
  name: string;
  kind: 'markup' | 'discount' | 'charge' | 'credit';
  calc: 'percent' | 'flat';
  percent?: number;
  amountCents?: MoneyCents;
  /** Scope: omitted/{all:true} = whole budget. Restricted scopes match lines
   *  by any selected category/account/group (custom tag id or built-in section
   *  kind); an explicit empty scope contributes zero, never whole budget. */
  appliesTo?: { all?: boolean; categories?: string[]; accounts?: string[]; groups?: string[] };
  except?: { categories?: string[]; accounts?: string[]; groups?: string[] };
  marksUp?: 'base' | 'fringes' | 'both';
  compound?: boolean;
  /** Credits only (package E): true = estimated incentive shown below gross;
   *  omitted/false preserves legacy ordinary credit treatment. */
  estimatedIncentive?: boolean;
  capCents?: MoneyCents;
  capType?: 'none' | 'qualifiedSpend' | 'credit';
  discountPercent?: number;
  sort: number;
}

export interface BudgetSettings {
  currency: string;
  currencySymbol?: string;
  decimals: 0 | 2;
  negativeStyle?: 'minus' | 'parentheses';
  fringePosting?: 'topsheet' | 'category' | 'account';
  /** Last successful manual "Sync rates" fetch (ISO timestamp, roadmap 341). */
  ratesSyncedAt?: string;
  templateKey?: string;
  locked?: boolean;
  notes?: string;
}

// ---- Overtime (roadmap 334 phase 3) ----------------------------------------

/** One overtime band: hours beyond `afterHours` are paid at `multiplier`. */
export interface OvertimeTier {
  afterHours: number;
  multiplier: number;
  label?: string;
}

/** Editable overtime policy (no hardcoded union rules — these are data). */
export interface OvertimePolicy {
  /** Paid hours before overtime starts (also the day-rate hourly basis). */
  dailyHours?: number;
  /** Ascending tiers; an omitted policy uses the 10h/1.5x + 12h/2x preset. */
  tiers?: OvertimeTier[];
  /** Multipliers applied to every OT hour on the 6th/7th consecutive work day. */
  sixthDayMultiplier?: number;
  seventhDayMultiplier?: number;
  notes?: string;
}

/** Per-person pay settings (crew or cast) — merged over the resolved policy. */
export interface OvertimePersonSettings {
  dailyHours?: number;
  /** Scales every OT multiplier for this person (1 = policy as-is). */
  multiplier?: number;
  guaranteeHours?: number;
}

/** A day-level override for one department or person. */
export interface OvertimeOverride {
  target: 'department' | 'person';
  /** Department name or crew/cast person id. */
  targetId: string;
  dailyHours?: number;
  tiers?: OvertimeTier[];
  multiplier?: number;
  note?: string;
}

/** `DayMeta.overtime` — actual times, overrides and the post-to-expenses stamp. */
export interface DayOvertime {
  policy?: OvertimePolicy;
  overrides?: OvertimeOverride[];
  /** Actual call/wrap expressions (`HH:MM`, relative, etc.). Blank = scheduled. */
  actualCall?: string;
  actualWrap?: string;
  postedAt?: string;
  postedExpenseIds?: string[];
}

// ---- Daily Production Report (RM-361, Wave 0 prototype) --------------------
// Project-level durable records keyed by generated report IDs. Draft actuals
// are sparse; the baseline is captured once when the coordinator confirms
// Start daily report. Legacy `DayMeta.overtime` stays untouched alongside this
// model until the migration/import wave is approved.

export type DailyReportStatus = 'draft' | 'confirmed';
/** CWD = continuous working day. A running meal has no unpaid deduction. */
export type DailyReportMealKind = 'asPlanned' | 'minutes' | 'missed' | 'cwd';

/** Optional factual detail for an additional break taken in the day. */
export interface DailyReportExtraBreak {
  id: string;
  label?: string;
  minutes?: number;
  start?: string;
  end?: string;
  note?: string;
}

/** Optional factual break details recorded alongside the meal outcome.
 *  Purely descriptive — no pay/OT/worked-hour treatment is inferred here. */
export interface DailyReportBreakDetails {
  start?: string;
  end?: string;
  interrupted?: boolean;
  interruptionMinutes?: number;
  additionalBreaks?: DailyReportExtraBreak[];
  reason?: string;
}

/** Reported lunch/meal outcome. Blank/undefined = not reported (never zero). */
export interface DailyReportMealActual extends DailyReportBreakDetails {
  kind: DailyReportMealKind;
  /** Total break minutes when `kind === 'minutes'`. */
  minutes?: number;
  note?: string;
}

/** True when a meal carries any factual break detail beyond kind/minutes/note. */
export function hasDailyReportBreakDetails(meal: DailyReportMealActual | null | undefined): boolean {
  if (!meal || typeof meal !== 'object') return false;
  if (typeof meal.start === 'string' && meal.start.trim()) return true;
  if (typeof meal.end === 'string' && meal.end.trim()) return true;
  if (meal.interrupted === true) return true;
  if (typeof meal.interruptionMinutes === 'number' && Number.isFinite(meal.interruptionMinutes)) return true;
  if (Array.isArray(meal.additionalBreaks) && meal.additionalBreaks.length > 0) return true;
  if (typeof meal.reason === 'string' && meal.reason.trim()) return true;
  return false;
}

/** Sparse actuals at one scope (day / department / assignment). Fields inherit
 *  per-field: assignment → department → day for wrap and shared meals. */
export interface DailyReportActualFields {
  /** Actual clock time `HH:MM` (absolute only). */
  call?: string;
  wrap?: string;
  lunch?: DailyReportMealActual;
  note?: string;
}

/** One called resource captured on the report baseline (vehicles, equipment,
 *  props, custom categories — never cast/background actors). Category stays
 *  attached at capture so historical rows survive renames/deletions. */
export interface DailyReportBaselineResource {
  category: string;
  key: string;
  name: string;
  boardId?: string;
  added?: boolean;
  /** Planned absolute `HH:MM` clocks keyed by configured stage key. Empty
   *  when the category has no configured stages (the row is still kept). */
  plannedStages: Record<string, string>;
}

export type DailyReportResourceStatus = 'used' | 'unused' | 'noShow';

/** Sparse factual actuals for one called resource. Purely descriptive — no
 *  pay, rental, surcharge or delay-causality treatment is inferred here. */
export interface DailyReportResourceActual {
  status?: DailyReportResourceStatus;
  /** Actual absolute `HH:MM` clocks keyed by stage key. */
  stages?: Record<string, string>;
  /** Actual release/return/collection clock `HH:MM`. */
  released?: string;
  note?: string;
}

/** A baseline resource no longer on the live plan whose recorded actuals stay
 *  visible ("No longer scheduled") and are counted once. */
export interface DailyReportRemovedResource {
  category: string;
  key: string;
  name: string;
  boardId?: string;
  plannedStages?: Record<string, string>;
  actual: DailyReportResourceActual;
}

/** A baseline cast member no longer on the live plan whose recorded actuals
 *  stay visible ("No longer scheduled") and are counted once. */
export interface DailyReportRemovedCast {
  category: string;
  key: string;
  name: string;
  boardId?: string;
  plannedCall: string;
  added?: boolean;
  actual: DailyReportActualFields;
}

export interface DailyReportActuals {
  cast?: Record<string, DailyReportActualFields>;
  /** RM-361: cast removed from the live plan after capture whose recorded work stays visible. */
  removedCast?: DailyReportRemovedCast[];
  day?: DailyReportActualFields;
  departments?: Record<string, DailyReportActualFields>;
  /** Keyed by baseline assignment `slotId` — one person can hold two roles. */
  assignments?: Record<string, DailyReportActualFields>;
  /** RM-361 Wave 2b: resource actuals keyed by `resourceKey(category, key)`. */
  resources?: Record<string, DailyReportResourceActual>;
  /** RM-361 Wave 2b: resources removed from the live plan after capture. */
  removedResources?: DailyReportRemovedResource[];
}

export interface DailyReportBaselineCrew {
  slotId: string;
  personId: string;
  name: string;
  roleKey: string;
  roleLabel: string;
  dept: string;
  plannedCall: string;
  noCall?: boolean;
  note?: string;
}

export interface DailyReportBaselineElement {
  category: string;
  key: string;
  name: string;
  boardId?: string;
  plannedCall: string;
  added?: boolean;
}

export interface DailyReportBaselineBreak {
  id: string;
  label: string;
  durationMin: number;
  time: string;
  isLunch: boolean;
}

export interface DailyReportBaselineScene {
  rowId: string;
  sceneId: string;
  sceneNumber: string;
  callTime: string;
  durationMin: number;
  pages?: number;
}

/** Immutable plan snapshot captured by Start daily report. */
export interface DailyReportBaseline {
  dayLabel: string;
  date: string;
  chronoDay: number;
  generalCall: string;
  plannedWrap: string;
  firstCall: string;
  plannedLunchMin?: number;
  plannedLunchLabel?: string;
  plannedLunchTime?: string;
  breaks: DailyReportBaselineBreak[];
  crew: DailyReportBaselineCrew[];
  cast: DailyReportBaselineElement[];
  elements: DailyReportBaselineElement[];
  /** RM-361 Wave 2b: tracked called resources with planned stage snapshots. */
  resources?: DailyReportBaselineResource[];
  scenes: DailyReportBaselineScene[];
  locations: { master?: string; keys: string[] };
  notes?: string;
}

/** Provenance of the captured plan (source IDs are references, not identity). */
export interface DailyReportSource {
  scheduleVersionId: string;
  scheduleVersionName?: string;
  calendarVersionId: string;
  calendarVersionName?: string;
  governingRowId?: string;
  /** RM-361: stable live production-day identity (anchored on DayMeta). */
  productionDayId?: string;
  sectionIndex: number;
  date: string;
  dayLabel: string;
}

export interface DailyReport {
  confirmation?: import('./lib/dailyReportReview').ReportConfirmation;
  correctionReason?: string;
  pay?: import('./lib/payTypes').CapturedPay;
  payOverrides?: Record<string, import('./lib/payTypes').PayAssignment>;
  id: string;
  status: DailyReportStatus;
  revision: number;
  createdAt: string;
  source: DailyReportSource;
  baseline: DailyReportBaseline;
  actuals: DailyReportActuals;
  /** RM-361: retained prior revisions (regeneration lineage) — never nested. */
  history?: Omit<DailyReport, 'history'>[];
}

// ---- Cost tracking (roadmap 334 phase 2) ------------------------------------
// Expenses and purchase orders are PROJECT state (`Project.expenses` /
// `Project.purchaseOrders`), never a per-day ledger: the Day Manager filters by
// `dayDate`/`dayNumber`. Money is integer cents. Canonical plan:
// `docs/BUDGETING.md` §3, surfaces: `docs/BUDGETING-SURFACES.md` §7.
//
//   planned   — expected, not yet committed
//   committed — a PO/invoice is out; counts as Committed spend
//   actual    — invoiced/received; counts as Actual spend
//   paid      — money left the account; still Actual
//   void      — cancelled; never counts

export type ExpenseStatus = 'planned' | 'committed' | 'actual' | 'paid' | 'void';
export type ExpenseMethod = 'card' | 'cash' | 'cheque' | 'transfer' | 'payroll' | 'pettyCash' | 'other';
export type PurchaseOrderStatus = 'open' | 'partial' | 'received' | 'cancelled';

export interface Expense {
  id: string;
  /** ISO `YYYY-MM-DD` — the invoice/posting date (drives as-of + period). */
  date: string;
  description: string;
  /** Budget account; unset = project-level "Unallocated". */
  accountId?: string;
  /** Optional budget line within the account; unset at account level =
   *  the account's "Unallocated" child in the cost report. */
  lineId?: string;
  vendor?: string;
  amountCents: MoneyCents;
  currency?: string;
  method: ExpenseMethod;
  status: ExpenseStatus;
  poId?: string;
  /** Linked receipt — a URL only; never store an image/blob in state. */
  receiptUrl?: string;
  notes?: string;
  /** Production-day attribution (either key; the Day Manager matches both). */
  dayDate?: string;
  dayNumber?: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface PurchaseOrder {
  id: string;
  /** Human PO number ("PO-1042"); a label, never a reference. */
  number: string;
  vendor?: string;
  description?: string;
  issuedDate?: string;
  accountId?: string;
  lineId?: string;
  amountCents: MoneyCents;
  status: PurchaseOrderStatus;
  notes?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface Budget {
  /** Shared across every version — the non-duplication boundary. */
  categories: BudgetCategory[];
  accounts: BudgetAccount[];
  fringes: BudgetFringe[];
  fringeRanges?: BudgetFringeRange[];
  groups: BudgetGroup[];
  globals: BudgetGlobal[];
  units: BudgetUnit[];
  currencies: BudgetCurrency[];
  markups: BudgetMarkup[];
  settings: BudgetSettings;
  versions: BudgetVersion[];
  activeVersionId: string;
  versionTrash?: BudgetVersionTrashItem[];
  /** One-time Library seed marker (package A added Month/Each defaults). */
  unitsVersion?: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface Project {
  id: string;
  title: string;
  draftNumber: string;
  scenes: Scene[];
  versions: ScheduleVersion[];
  activeVersionId: string;
  /** Independent calendar plans (production window + day statuses/events) —
   *  item 66. The active calendar version drives the stripboard's dates and
   *  every calendar surface. */
  calendarVersions: CalendarVersion[];
  activeCalendarVersionId: string;
  trash: TrashItem[];
  versionTrash: VersionTrashItem[];
  /** Deleted calendar plans (item 66) — same retention as version trash
   *  (30-day TTL + newest 10), so the project file never bloats. */
  calendarVersionTrash?: CalendarVersionTrashItem[];
  rulesTrash: RuleTrashItem[];
  colorRulesTrash: ColorRuleTrashItem[];
  ribbonTrash: RibbonTrashItem[];
  rules: ProjectRule[];
  castMembers: CastMember[];
  customCategories: CustomCategoryDef[];
  hiddenCategories: string[];
  /** Per-category element locks (cast = Board IDs) protected from Auto-ID renumbering. */
  lockedElementIds?: Record<string, string[]>;
  categoryLabels: Record<string, string>;
  elementsTrash: ElementTrashItem[];
  categoryTrash: CategoryTrashItem[];
  breakdownElements: Record<string, ProjectElement[]>;
  sceneRibbon: SceneRibbonColumn[];
  ribbonDesigns: RibbonDesign[];
  activeRibbonId: string;
  colorPalette?: SceneColorPalette;
  // Reports Designer + Production Info
  productionInfo?: ProductionInfo;
  /** Usual-crew template for the Day Manager's crew section (item 99). */
  crewTemplate?: CrewTemplate;
  crewRoles?: CrewRole[];
  crew?: Record<string, CrewPerson[]>;
  /** Flat display order of crew member ids across all roles — the crew glide
   *  renders in this order (insertion order by default) instead of grouping by
   *  role; manual sorts rewrite it. */
  crewOrder?: string[];
  crewTrash?: CrewTrashItem[];
  locationTypes?: CrewRole[];
  locations?: ProjectLocation[];
  locationsTrash?: LocationTrashItem[];
  /**
   * Custom day types (calendar day statuses). Built-ins present unless
   *  untouched (old projects fall back via `getDayTypes` in lib/dayTypes). */
  dayTypes?: DayTypeDef[];
  /** Unified links (roadmap 308) — elements, crew and locations in ONE store.
   *  See `lib/links.ts`; only element→element links propagate into scenes. */
  links?: Link[];
  /** LEGACY element links — migrated into `links` on load (roadmap 308). */
  elementLinks?: ElementLink[];
  /** LEGACY crew links (roadmap 11) — migrated into `links` on load. */
  crewLinks?: CrewLink[];
  reportDesigns?: ReportDesign[];
  /** RM-361 Daily Production Report records (project-level, undoable, synced). */
  dailyReports?: DailyReport[];
  /** Budget version + line key → retired Board ID. Never reuse its rate for a new performer. */
  castPayStaleLinks?: Record<string, string>;
  activeReportId?: string;
  reportTrash?: ReportTrashItem[];
  reportTextStyles?: ReportTextStyle[];
  /** Named block-surface presets (roadmap 372) — applied by copying values. */
  reportBlockStyles?: ReportBlockStyle[];
  /** Retained screenplay body (roadmap 123 Phase 0) — see ScriptDocument. */
  scriptDocument?: ScriptDocument;
  /** The last imported screenplay (roadmap 123 Phase 0): the reference for
   *  item 38 conflict detection and one-step restore. */
  scriptBaseline?: ScriptDocument;
  /** Scene field values as of the last accepted script import (roadmap 38) —
   *  the conflict reference for fields (the body's own baseline is
   *  `scriptBaseline`). See `SceneFieldSnapshot`. */
  scriptBaselineFields?: SceneFieldSnapshot[];
  /** Identity-anchored tags on the retained screenplay body (roadmap 123
   *  Phase 2 / 132 Part B). See `ScriptAnnotation`. */
  scriptAnnotations?: ScriptAnnotation[];
  /** Custom/localized INT-EXT & day-night value mappings (roadmap 127). */
  headingAliases?: HeadingAliases;
  /** Budgeting & cost tracking (roadmap 334) — undefined until created. */
  budget?: Budget;
  /** Cost tracking (roadmap 334 phase 2) — project-level expenses/POs. */
  expenses?: Expense[];
  purchaseOrders?: PurchaseOrder[];
}
