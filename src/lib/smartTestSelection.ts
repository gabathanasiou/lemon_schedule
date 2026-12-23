// Pure smart-test selection logic (roadmap 393) — shared by
// scripts/smart-test.mjs and Vitest unit tests.
// The CLI imports this typed module: run it through tsx (`tsx scripts/smart-test.mjs`,
// the package.json test:smart script) or Node with native TS type stripping
// (>=22.18 / >=23.6); documents/README Node 20 floors need the tsx path.
// No DOM / no app imports: rule matching, relevance classification, separate
// room/worker check resolution and prior-failure ID mapping live here so the
// selector can be table-tested deterministically.
import { createHash } from 'node:crypto';

export type CheckId = 'worker-types' | 'room-probes';
export interface CheckDef {
  id: CheckId;
  label: string;
  command: string;
  args: string[];
  display: string;
}
/* Separate checks that are NOT part of the default Playwright e2e suite.
   Reported and run explicitly by smart-test — never silently dropped. */
export const CHECKS: Record<CheckId, CheckDef> = {
  'worker-types': {
    id: 'worker-types',
    label: 'worker TypeScript check',
    command: 'npx',
    args: ['tsc', '-p', 'workers/rooms/tsconfig.json', '--noEmit'],
    display: 'npx tsc -p workers/rooms/tsconfig.json --noEmit',
  },
  'room-probes': {
    id: 'room-probes',
    label: 'rooms probes',
    command: 'npx',
    args: ['playwright', 'test', '--config=playwright.rooms.config.ts'],
    display: 'npx playwright test --config=playwright.rooms.config.ts',
  },
};

export type SpecSelection = string[] | 'ALL';
export interface Rule {
  g: string;
  s: SpecSelection;
  c?: CheckId[];
}

// ---- Spec buckets (base names under e2e/, no extension) ----
const REPORT = [
  'report-chrome', 'report-designer-move', 'report-editor-polish',
  'rich-text-editor',
  'report-menu-self-repeat', 'report-page-breaks', 'report-pagination',
  'report-block-gap', 'report-chip-affix', 'report-smart-counts', 'report-collections',
  'report-sun-weather-map', 'report-violations',
  'report-xmlns', 'report-canvas-sampling', 'report-ribbon-samples',
  'report-breakdown-day-gap-look', 'report-table-resize',
  'report-day-types', 'report-filters',
  'report-grid-blocks', 'location-types',
  'call-sheet-day',
  'print-dialog-dropdowns',
];
/* Report output / PDF engine (roadmap 393): the client-side PDF worker + html
   serializer feed report output. Existing output specs assert real Chromium PDF
   bytes/page counts. No e2e spec yet downloads the worker PDF (the PDF owner
   adds that assertion) — add its base name here when it lands. */
const PDF_OUTPUT = ['report-page-breaks', 'report-pagination'];
const RIBBON = [...REPORT, 'ribbon-design-default', 'ribbon-designer-resize', 'ribbon-text-size', 'rules-tab'];
const SCHED = ['keyboard-mode', 'digit-schedule'];
const SHEET = ['scene-sheet-order', 'scene-sheet-cell-layout'];
const CAL = ['calendar-travel-hold', 'day-types', 'production-dates', 'calendar-rule-cards', 'date-picker-initial', 'calendar-view', 'calendar-grow'];
const GLIDE = ['glide-breakdown', 'glide-clipboard', 'glide-first-edit', 'day-times-glide'];
const ELEM = ['element-manager-merge', 'element-manager-day-columns', 'element-events'];
const CAST = ['cast-single-source'];
const NEWCAST = ['new-cast-naming'];
/* EntityDropdown context matrix (regression): the shared primitive's panel
   must commit picks and never leak clicks into its host — Scene Sheet cells,
   popup-window portals and the Glide canvas overlay (stripboard edit mode
   lives in seeded-smoke; modals in day-types/calendar-travel-hold). */
const ENTITY_CTX = ['entity-dropdown-contexts'];
const LINKED = ['linked-elements'];
const CREW = ['crew-glide', 'crew-manager'];
const CREWLINKS = ['crew-links'];
const LOC = ['locations', 'location-types'];
const IMPORT = ['msd-import', 'sex-import', 'cast-single-source', 'script-retention', 'script-update', 'pm-import'];
const PRINT = ['report-pagination', 'report-page-breaks', 'print-dialog-dropdowns'];
const MODAL = ['pen-modal', 'keyboard-mode', 'overlay-morph'];
const TRASH = ['trash-restore'];
/* The shared positioning engine (roadmap 165): app panels must stay inside the
   visual viewport — geometry guarded by the dropdown-positioning spec. */
const DROPDOWN_POS = ['dropdown-positioning'];
/* iPad touch/keyboard/viewport specs (roadmap 69-71). Gated to the webkit iPad
   project (`test.skip` in the spec), so running them via smart-test's default
   config only reports them as skipped — they're the real gate under
   `playwright.ipad.config.ts` (run explicitly). Listed so the mapping documents
   which source files affect iPad behavior. */
const IPAD = ['ipad-touch-scroll', 'ipad-modal-drag-menu'];
/* iPhone WebKit touch audit (roadmaps 331/182). Self-skips outside the
   `playwright.iphone.config.ts` profile; listed so the mapping documents which
   app surfaces the phone spec covers. */
const TOUCH = ['iphone-touch'];
const MANAGERS = [...ELEM, ...CREW, ...LOC];
const BUDGET = ['budget'];
const CANARY = ['seeded-smoke', 'debug-bridge'];
/* Chrome bars (roadmap 264): the app header, every PageToolbar mini tab bar and
   the popout toolbar share the chromeSpacing scale; the rendered-geometry audit
   (`auditChrome()`) is asserted in the seeded-smoke canary, which always runs. */
const CHROME = ['seeded-smoke'];

// ---- Source -> specs map. First match wins per file. s: 'ALL' = full suite. ----
const RULES: Rule[] = [
  // tooling changes don't touch the app
  { g: 'scripts/**', s: [] },
  { g: 'src/lib/smartTestSelection.ts', s: [] },
  // unit tests (vitest) don't affect the e2e selection
  { g: 'src/lib/__tests__/violetCorpus.ts', s: [] },
  { g: 'src/**/*.test.ts', s: [] },
  // core / shared — full suite
  { g: 'src/store/**', s: 'ALL' },
  { g: 'src/lib/daybreakUtils.ts', s: 'ALL' },
  { g: 'src/lib/dayMeta.ts', s: 'ALL' },
  { g: 'src/lib/appNav.ts', s: 'ALL' },
  { g: 'src/lib/containers.ts', s: 'ALL' },
  { g: 'src/lib/useHoverTip.ts', s: TOUCH },
  { g: 'src/components/HoverTooltip.tsx', s: TOUCH },
  { g: 'src/components/DelegatedTooltip.tsx', s: TOUCH },
  { g: 'src/lib/categories.ts', s: 'ALL' },
  { g: 'src/lib/projectCodec.ts', s: 'ALL' },
  { g: 'src/lib/utils.ts', s: 'ALL' },
  { g: 'src/lib/ribbonUtils.ts', s: 'ALL' },
  { g: 'src/lib/useDaybreakSections.ts', s: 'ALL' },
  { g: 'src/lib/persistentStorage.ts', s: 'ALL' },
  { g: 'src/lib/persist.ts', s: 'ALL' },
  { g: 'src/lib/syncManager.ts', s: 'ALL' },
  { g: 'src/lib/googleDrive*.ts', s: 'ALL' },
  { g: 'src/lib/useDriveProjectList.ts', s: 'ALL' },
  { g: 'src/types/**', s: 'ALL' },
  { g: 'src/types.ts', s: 'ALL' },
  { g: 'src/App.tsx', s: 'ALL' },
  { g: 'src/main.tsx', s: 'ALL' },
  // chrome bars + their shared scale (roadmap 264) and the project-chrome
  // palette + browser status-bar tint (265/271) — device-only visuals: no
  // spec reads the class tokens, the `theme-color` meta or the Safari bars, so
  // the always-running seeded-smoke chrome audit is the ceiling. Do NOT raise
  // these to ALL.
  { g: 'src/lib/chromeSpacing.ts', s: CHROME },
  { g: 'src/lib/chromeAudit.ts', s: CHROME },
  { g: 'src/lib/projectTheme.ts', s: CHROME },
  { g: 'src/lib/useStatusBarTheme.ts', s: CHROME },
  { g: 'src/components/AppHeader.tsx', s: [...CHROME, ...TOUCH] },
  // Violet (RM-484–492/493) — local assistant host + pure engine + shared Help index.
  // Logic edits always need the unit suite; these specs cover the budget/day
  // surfaces it reads and the header/modal chrome it sits in.
  { g: 'src/lib/violet/**', s: [...BUDGET, 'day-manager', 'keyboard-mode', ...CHROME] },
  { g: 'src/lib/helpSearch.ts', s: [...BUDGET, ...CHROME] },
  { g: 'src/components/Violet*.tsx', s: [...BUDGET, 'keyboard-mode', ...CHROME] },
  { g: 'src/components/violet/**', s: [...BUDGET, 'keyboard-mode', ...CHROME] },
  { g: 'src/components/violet.css', s: [...BUDGET, 'keyboard-mode', ...CHROME] },
  { g: 'src/components/help/**', s: [...BUDGET, ...CHROME] },
  { g: 'src/components/HelpModal.tsx', s: [...CHROME, ...TOUCH] },
  { g: 'src/components/calendar/CalendarHelpModal.tsx', s: CHROME },
  { g: 'src/components/budget/BudgetHelpModal.tsx', s: CHROME },
  { g: 'src/components/PageToolbar.tsx', s: [...CHROME, ...TOUCH] },
  { g: 'src/lib/useToolbarOverflow.ts', s: [...TOUCH, ...CAL, 'element-manager-merge', 'crew-manager', 'locations'] },
  { g: 'src/components/ToolbarMoreButton.tsx', s: [...BUDGET, ...TOUCH, 'glide-breakdown', 'element-manager-merge', 'crew-manager', 'locations', 'day-manager'] },
  { g: 'src/lib/workspaceSettings.ts', s: [...BUDGET, ...CAL, 'day-manager'] },
  { g: 'src/components/VersionToolbar.tsx', s: CHROME },
  { g: 'src/components/UserPresenceCluster.tsx', s: CHROME },
  { g: 'src/components/UndoRedoButtons.tsx', s: CHROME },
  { g: 'src/components/RoomNote.tsx', s: CHROME },
  { g: 'src/components/SaveIndicator.tsx', s: [...CHROME, ...TOUCH] },
  { g: 'src/components/OnlineConflictBanner.tsx', s: [...CHROME, ...TOUCH] },
  { g: 'src/components/OnlineConflictGuardDialog.tsx', s: [...CHROME, ...TOUCH] },
  // config / harness files — full suite
  { g: 'playwright.iphone.config.ts', s: TOUCH },
  { g: 'package*.json', s: 'ALL' },
  { g: 'vite.config.*', s: 'ALL' },
  // rooms config (roadmap 393): explicit room check — MUST precede the generic
  // playwright*.config.ts ALL rule, or a rooms-config edit silently runs the
  // default suite and skips the rooms probes.
  { g: 'playwright.rooms.config.ts', s: [], c: ['room-probes'] },
  { g: 'playwright*.config.ts', s: 'ALL' },
  { g: 'tsconfig*.json', s: 'ALL' },
  { g: 'index.html', s: 'ALL' },
  // meta CSP policy (roadmap 285) — asserted in the seeded-smoke canary (same
  // ceiling as the chrome bars); index.html / vite.config escalate to ALL.
  { g: 'src/lib/csp.ts', s: ['seeded-smoke'] },
  { g: 'e2e/helpers.ts', s: 'ALL' },
  // report data/fields/budget read models + budget report blocks (roadmap 393):
  // exact rules MUST precede the generic `reports/**` / `report*.ts` globs —
  // first match wins, and the generic rules used to shadow BUDGET.
  { g: 'src/lib/reportBudget.ts', s: [...REPORT, ...BUDGET] },
  { g: 'src/lib/reportData.ts', s: [...REPORT, ...BUDGET] },
  { g: 'src/lib/reportFields.ts', s: [...REPORT, ...BUDGET] },
  { g: 'src/components/reports/ReportBudgetTable.tsx', s: [...REPORT, ...BUDGET] },
  { g: 'src/components/reports/BudgetBlockControls.tsx', s: [...REPORT, ...BUDGET] },
  { g: 'src/components/reports/useSaveReportDesign.ts', s: [...REPORT, ...BUDGET, 'day-manager'] },
  { g: 'src/components/ReportsMenu.tsx', s: [...BUDGET, 'day-manager'] },
  // Daily Production Report — day workspace, frozen reports and cost memo.
  { g: 'src/lib/dailyReport*.ts', s: ['day-manager', 'call-sheet-day', ...BUDGET, ...REPORT] },
  { g: 'src/lib/reported*.ts', s: ['day-manager', ...REPORT, ...BUDGET] },
  { g: 'src/lib/pay*.ts', s: ['day-manager', ...BUDGET] },
  // reports designer + violations
  { g: 'src/components/reports/**', s: REPORT },
  { g: 'src/components/inspector/**', s: REPORT },
  { g: 'src/components/ReportsTab.tsx', s: REPORT },
  { g: 'src/lib/report*.ts', s: REPORT },
  { g: 'src/lib/sunWeatherCache.ts', s: REPORT },
  { g: 'src/lib/useSunWeather.ts', s: REPORT },
  { g: 'src/lib/richText.ts', s: REPORT },
  { g: 'src/lib/rulesEngine.ts', s: REPORT },
  { g: 'src/lib/violation*.ts', s: REPORT },
  { g: 'src/components/Violation*.tsx', s: REPORT },
  { g: 'src/components/DesignTab.tsx', s: RIBBON },
  // client-side PDF engine (roadmap 393) — see PDF_OUTPUT
  { g: 'src/lib/pdf/**', s: PDF_OUTPUT },
  // print
  { g: 'src/components/print/**', s: PRINT },
  { g: 'src/components/Print*.tsx', s: PRINT },
  // ribbon designer + stripboard cell rendering
  { g: 'src/components/ribbon/**', s: RIBBON },
  { g: 'src/components/RibbonTab.tsx', s: RIBBON },
  { g: 'src/components/SortableRibbon.tsx', s: [...RIBBON, ...LINKED, ...TOUCH] },
  { g: 'src/components/RibbonCellText.tsx', s: RIBBON },
  { g: 'src/components/columnResize.tsx', s: RIBBON },
  { g: 'src/lib/ribbon*.ts', s: RIBBON },
  { g: 'src/lib/sceneColors.ts', s: [...RIBBON, ...SCHED] },
  { g: 'src/lib/mergeGroups.ts', s: [...RIBBON, ...ELEM] },
  // shared accessibility helpers (roadmap 391): semantic labels, live
  // announcements, contrast correction and keyboard day moves.
  { g: 'src/lib/a11y*.ts', s: [...SCHED, ...CAL] },
  { g: 'src/lib/keyboardGuards.ts', s: [...SCHED, ...CAL] },
  { g: 'src/lib/contrast.ts', s: [...SCHED, ...CAL, ...RIBBON] },
  { g: 'src/lib/paneSelection.ts', s: [...SCHED, ...CAL] },
  { g: 'src/lib/spatialRowMove.ts', s: [...SCHED, ...CAL] },
  { g: 'src/lib/calendarSelectionNav.ts', s: CAL },
  { g: 'src/lib/calendarDayMove.ts', s: CAL },
  { g: 'src/lib/useDelegatedAriaLabel.ts', s: [...SCHED, ...CAL, ...RIBBON] },
  { g: 'src/components/LiveStatus.tsx', s: [...SCHED, ...CAL] },
  { g: 'src/components/CellInput.tsx', s: [...SCHED, ...RIBBON, ...GLIDE, ...SHEET, ...ENTITY_CTX] },
  { g: 'src/components/DurationKeypad.tsx', s: [...SCHED, ...RIBBON] },
  { g: 'src/components/ScheduleDuration*.tsx', s: [...SCHED, ...RIBBON] },
  { g: 'src/lib/scheduleDurationEdit.ts', s: SCHED },
  // schedule stripboard
  { g: 'src/components/schedule/**', s: SCHED },
  { g: 'src/components/ScheduleTab.tsx', s: SCHED },
  { g: 'src/components/StripBlock.tsx', s: [...SCHED, ...RIBBON] },
  { g: 'src/components/Boneyard*.tsx', s: SCHED },
  { g: 'src/components/StripboardContextMenuContent.tsx', s: SCHED },
  { g: 'src/lib/dndSensors.ts', s: SCHED },
  { g: 'src/lib/useMarquee.tsx', s: [...SCHED, ...CAL] },
  { g: 'src/lib/useStripboardContextMenu.ts', s: SCHED },
  { g: 'src/lib/virtualChunk.ts', s: SCHED },
  { g: 'src/lib/sceneFactory.ts', s: [...SCHED, ...GLIDE] },
  { g: 'src/lib/sceneNumbering.ts', s: [...SHEET, ...GLIDE] },
  { g: 'src/lib/digitSchedule.ts', s: SCHED },
  { g: 'src/lib/useDayClipboard.ts', s: ['glide-clipboard', ...SCHED] },
  { g: 'src/lib/useColumnResize.ts', s: RIBBON },
  { g: 'src/lib/useLongPressMenu.tsx', s: [...SCHED, ...CAL] },
  // calendar + day types
  { g: 'src/components/calendar/**', s: CAL },
  { g: 'src/components/CalendarTab.tsx', s: CAL },
  { g: 'src/components/DateField.tsx', s: [...CAL, ...RIBBON] },
  { g: 'src/components/RulesTab.tsx', s: RIBBON },
  { g: 'src/lib/dayTypes.ts', s: CAL },
  { g: 'src/lib/nonShoot*.ts', s: CAL },
  { g: 'src/lib/places.ts', s: [...CAL, 'report-sun-weather-map'] },
  { g: 'src/lib/timezones.ts', s: CAL },
  { g: 'src/lib/daysOffSync.ts', s: CAL },
  { g: 'src/lib/events.ts', s: CAL },
  { g: 'src/components/DatePicker.tsx', s: [...CAL, ...RIBBON] },
  { g: 'src/components/ColorsTab.tsx', s: RIBBON },
  { g: 'src/components/RibbonEditor.tsx', s: RIBBON },
  { g: 'src/components/RibbonPreview.tsx', s: RIBBON },
  // shared numeric box (kit NumberInput shim) — every number surface consumes it
  { g: 'src/components/LiveNumberInput.tsx', s: RIBBON },
  // glide breakdown (413 config/view helpers + extracted toolbar/context menus)
  { g: 'src/components/BreakdownTabGlide.tsx', s: [...GLIDE, ...LINKED, ...ENTITY_CTX] },
  { g: 'src/components/breakdownGlide/**', s: [...GLIDE, ...LINKED, ...ENTITY_CTX] },
  { g: 'src/lib/breakdownGlide*.ts', s: [...GLIDE, ...LINKED, ...ENTITY_CTX] },
  { g: 'src/components/InlineGlideTable.tsx', s: [...GLIDE, ...BUDGET] },
  // budgeting (roadmap 334) — own spec; store/** already escalates to ALL
  { g: 'src/components/budget/**', s: BUDGET },
  { g: 'src/lib/budget/**', s: BUDGET },
  // shared modal tablist primitive (roadmap 408) — exercised by the Budget
  // line dialog (unit coverage: src/lib/__tests__/modalTabs.test.ts)
  { g: 'src/components/ModalTabs.tsx', s: BUDGET },
  // shared Glide DB shell + the row-filter field also serve crew/locations
  { g: 'src/lib/glideShell.tsx', s: [...GLIDE, ...CREW, 'locations', ...ELEM, ...CAST] },
  { g: 'src/lib/glideFilter.ts', s: [...GLIDE, ...CREW, 'locations'] },
  { g: 'src/components/GlideFilter.tsx', s: [...GLIDE, ...CREW, 'locations'] },
  { g: 'src/lib/glideWorkspaceWidths.ts', s: BUDGET },
  { g: 'src/lib/glideFill.ts', s: [...GLIDE, ...BUDGET, ...CREW, ...LOC, ...ELEM] },
  { g: 'src/lib/glideTheme.ts', s: [...GLIDE, ...BUDGET, ...CREW, ...LOC, ...ELEM] },
  { g: 'src/lib/glide*', s: GLIDE },
  // shared whole-table copy projection + menu (roadmap 403) — every Glide and
  // classic manager surface copies through it.
  { g: 'src/lib/tableCopy.ts', s: [...GLIDE, ...MANAGERS, ...BUDGET] },
  { g: 'src/components/TableCopyMenu.tsx', s: [...GLIDE, ...MANAGERS, ...BUDGET] },
  { g: 'src/lib/useGlidePeerSelection.ts', s: GLIDE },
  { g: 'src/components/SceneSheet*.tsx', s: [...CAST, ...ELEM, ...LINKED, ...SHEET, ...ENTITY_CTX] },
  // pop-out windows: the portaled UI lives in a second document (the entity
  // dropdown's panel target switches to the popup document)
  { g: 'src/components/PopoutWindow.tsx', s: ENTITY_CTX },
  { g: 'src/components/popout/**', s: ENTITY_CTX },
  { g: 'src/components/SceneNumberCollisionGuard.tsx', s: [...SHEET, ...GLIDE] },
  { g: 'src/lib/paletteOps.ts', s: [...GLIDE, ...ELEM] },
  { g: 'src/lib/elements.ts', s: [...ELEM, ...REPORT] },
  { g: 'src/lib/boardIds.ts', s: [...ELEM, ...IMPORT] },
  { g: 'src/lib/castDetails.ts', s: [...ELEM, ...IMPORT, ...REPORT] },
  // new-cast naming modal (shared by stripboard / glide / sheet entity fields)
  { g: 'src/lib/newCastNaming.tsx', s: [...NEWCAST, ...CAST, ...GLIDE, ...SHEET] },
  // element / cast / crew / locations managers (buffered editor managers)
  { g: 'src/components/ElementManager.tsx', s: [...ELEM, ...LINKED, ...CREWLINKS] },
  { g: 'src/lib/elementManagerData.ts', s: [...ELEM, ...LINKED, ...CREWLINKS] },
  { g: 'src/lib/elementGlideConfig.tsx', s: [...ELEM, ...LINKED, ...CREWLINKS, ...CAST] },
  { g: 'src/lib/elementManagerCommit.ts', s: [...ELEM, ...LINKED, ...CREWLINKS, ...CAST] },
  { g: 'src/lib/elementManagerView.ts', s: [...ELEM, ...LINKED, ...CREWLINKS, ...CAST] },
  { g: 'src/lib/elementDayStats.ts', s: ELEM },
  { g: 'src/lib/elementEvents.ts', s: ELEM },
  { g: 'src/lib/elementLinks.ts', s: LINKED },
  { g: 'src/lib/useLinkedEditGuard.ts', s: LINKED },
  { g: 'src/components/rules/ElementPicker.tsx', s: [...RIBBON, ...LINKED] },
  { g: 'src/components/elements/LinkManagerModal.tsx', s: LINKED },
  { g: 'src/components/elements/**', s: ELEM },
  { g: 'src/components/ElementBreakdownView.tsx', s: REPORT },
  { g: 'src/lib/elementBreakdown.ts', s: REPORT },
  { g: 'src/components/CustomOrderSortModal.tsx', s: [...ELEM, ...CREW] },
  { g: 'src/lib/inFlightEdits.ts', s: MANAGERS },
  { g: 'src/lib/textEditing.ts', s: [...MANAGERS, ...REPORT] },
  { g: 'src/components/CastTab.tsx', s: CAST },
  { g: 'src/lib/sceneDuplicates.ts', s: IMPORT },
  { g: 'src/lib/sceneDuplicate.tsx', s: IMPORT },
  { g: 'src/lib/legacyMigration.ts', s: [...CAST, ...IMPORT] },
  { g: 'src/components/CrewGlideTab.tsx', s: CREW },
  { g: 'src/components/CrewManager.tsx', s: CREW },
  { g: 'src/components/crew/**', s: [...CREW, ...CREWLINKS] },
  { g: 'src/components/managers/**', s: MANAGERS },
  { g: 'src/lib/managerWorkspace.ts', s: MANAGERS },
  { g: 'src/lib/managerWorkspaceConfig.ts', s: MANAGERS },
  { g: 'src/lib/crew*.ts', s: [...CREW, ...CREWLINKS] },
  { g: 'src/components/Locations*.tsx', s: LOC },
  { g: 'src/lib/location*', s: LOC },
  { g: 'src/lib/locations.ts', s: LOC },
  // shared location picker modal (locations manager + reports map block)
  { g: 'src/components/location/**', s: [...LOC, 'report-sun-weather-map', ...IPAD] },
  { g: 'src/lib/rowBuffer.ts', s: MANAGERS },
  { g: 'src/lib/managerShell.tsx', s: MANAGERS },
  { g: 'src/lib/managerSearch.ts', s: MANAGERS },
  { g: 'src/lib/managerTable.ts', s: MANAGERS },
  { g: 'src/components/SidebarNav.tsx', s: MANAGERS },
  // day manager (roadmap 98) + day times sheet (roadmap 101)
  // Day Manager weather chip (roadmap 299) — proven by the weather spec
  { g: 'src/components/production/day/DayWeatherChip.tsx', s: ['report-sun-weather-map'] },
  { g: 'src/components/production/day/**', s: ['day-manager', 'day-call-times', 'day-times-glide', 'call-sheet-day', 'report-grid-blocks', ...CREWLINKS, ...BUDGET] },
  { g: 'src/components/ProductionTab.tsx', s: ['day-manager', ...MANAGERS] },
  { g: 'src/lib/dayView.ts', s: ['day-manager'] },
  { g: 'src/lib/dayViewModel.ts', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-grid-blocks'] },
  { g: 'src/lib/dayCrew.ts', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-grid-blocks', 'call-sheet-day'] },
  { g: 'src/lib/callTimes.ts', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-collections', 'report-grid-blocks', 'call-sheet-day'] },
  { g: 'src/lib/callTimeFieldAdapter.ts', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-grid-blocks', 'call-sheet-day'] },
  { g: 'src/components/TimeField.tsx', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-grid-blocks', 'call-sheet-day'] },
  { g: 'src/components/DurationField.tsx', s: ['day-manager'] },
  // import / export
  { g: 'src/lib/import/**', s: IMPORT },
  { g: 'src/lib/script/**', s: IMPORT },
  { g: 'src/lib/scriptTagging.ts', s: IMPORT },
  { g: 'src/lib/scriptAnnotations.ts', s: IMPORT },
  { g: 'src/lib/scriptSceneOps.ts', s: IMPORT },
  { g: 'src/lib/splitGroups.ts', s: IMPORT },
  { g: 'src/lib/scriptIntegrity.ts', s: IMPORT },
  { g: 'src/components/ScriptIntegrityModal.tsx', s: IMPORT },
  { g: 'src/lib/usePaneResize.ts', s: IMPORT },
  { g: 'src/lib/useReportCtx.ts', s: REPORT },
  { g: 'src/components/import/**', s: IMPORT },
  { g: 'src/components/script/**', s: IMPORT },
  { g: 'src/components/ScriptView.tsx', s: IMPORT },
  { g: 'src/components/BreakdownTab.tsx', s: [...GLIDE, ...SHEET, ...ELEM, ...IMPORT] },
  { g: 'src/components/ImportDialog.tsx', s: IMPORT },
  { g: 'src/components/ScriptUpdateModal.tsx', s: IMPORT },
  { g: 'src/components/ProjectManager.tsx', s: 'ALL' },
  { g: 'src/components/DoodsTab.tsx', s: REPORT },
  { g: 'src/components/map/MapPrimitives.tsx', s: ['report-sun-weather-map'] },
  { g: 'src/lib/debugBridge.ts', s: ['debug-bridge', ...CHROME] },
  // agent bridge / MCP read + task-shaped write modules (RM-97)
  { g: 'src/lib/agentBridgeClient.ts', s: ['debug-bridge'] },
  { g: 'src/lib/bridgeBudget.ts', s: ['debug-bridge', ...BUDGET] },
  { g: 'src/lib/bridgeDailyReports.ts', s: ['debug-bridge', 'day-manager', 'call-sheet-day', ...BUDGET] },
  { g: 'src/lib/bridgeDayManager.ts', s: ['debug-bridge', 'day-manager', 'day-call-times', 'day-times-glide', 'call-sheet-day'] },
  { g: 'src/lib/liveDays.ts', s: ['debug-bridge', 'day-manager'] },
  { g: 'e2e/fixtures/**', s: ['msd-import'] },
  // pointer / keyboard / modals
  { g: 'src/lib/device.ts', s: [...MODAL, ...IPAD, ...TOUCH] },
  { g: 'src/components/Modal.tsx', s: [...MODAL, ...IPAD, ...TOUCH] },
  { g: 'src/components/TrashModal.tsx', s: TRASH },
  { g: 'src/components/NewProjectModal.tsx', s: TRASH },
  { g: 'src/components/ProjectManagerBoot.tsx', s: ['seeded-smoke'] },
  { g: 'src/components/ColorField.tsx', s: MODAL },
  { g: 'src/components/KeyboardToggleButton.tsx', s: ['keyboard-mode'] },
  // color rules + shared element pickers (rules tab + colors tab)
  { g: 'src/components/rules/**', s: RIBBON },
  { g: 'src/components/ColorRule*.tsx', s: RIBBON },
  // shared dropdown base + overlay surfaces are app-wide (sheets, glide, stripboard, modals)
  { g: 'src/lib/dropdown*.ts', s: 'ALL' },
  { g: 'src/components/cards/ItemRow.tsx', s: 'ALL' },
  { g: 'src/lib/useDropdownPosition.ts', s: [...MODAL, 'report-chrome', 'print-dialog-dropdowns', ...DROPDOWN_POS] },
  { g: 'src/lib/useKeyboardDismissOnScroll.ts', s: [...MODAL, ...DROPDOWN_POS, 'ipad-touch-scroll'] },
  { g: 'src/lib/useScrolledLeft.ts', s: [...MODAL, 'report-chrome', 'print-dialog-dropdowns'] },
  { g: 'src/lib/doodCells.ts', s: [...REPORT, 'day-call-times', 'report-grid-blocks'] },
  { g: 'src/lib/crewManagerConfig.tsx', s: CREW },
  { g: 'src/components/ProjectCard.tsx', s: ['seeded-smoke'] },
  { g: 'src/components/EntityDropdown.tsx', s: 'ALL' },
  { g: 'src/components/DropdownPanel.tsx', s: 'ALL' },
  { g: 'src/components/DropdownMenu.tsx', s: 'ALL' },
  { g: 'src/components/DropdownSubmenu.tsx', s: 'ALL' },
  { g: 'src/components/ContextMenu.tsx', s: 'ALL' },
  { g: 'src/components/SelectDropdown.tsx', s: 'ALL' },
  { g: 'src/components/AutocompleteDropdown.tsx', s: 'ALL' },
  { g: 'src/lib/overlayMotion.ts', s: 'ALL' },
  // rooms / worker (S4, roadmap 393): the default e2e suite cannot reach these
  // (local Durable Object + wrangler), so route them to explicit SEPARATE
  // checks — worker type-check + the rooms probes config. Relevant changes are
  // never reported as "nothing to run".
  { g: 'src/lib/rooms/**', s: [], c: ['worker-types', 'room-probes'] },
  { g: 'workers/**', s: [], c: ['worker-types', 'room-probes'] },
  { g: 'e2e-rooms/**', s: [], c: ['room-probes'] },
  { g: 'supabase/functions/room-token/**', s: [], c: ['room-probes'] },
  { g: 'tools/rooms-dev.mjs', s: [], c: ['room-probes'] },
  // presence sidecars: verified by the wrangler probe / two-window harness
  { g: 'src/lib/supabase/**', s: [] },
  { g: 'src/components/RemoteDragGhosts.tsx', s: [] },
  { g: 'src/components/HeldItemHint.tsx', s: [] },
  { g: 'src/lib/presencePoint.ts', s: [] },
  { g: 'src/lib/presenceAnchors.ts', s: [] },
  { g: 'src/lib/presenceAutoAnchors.ts', s: [] },
  { g: 'src/lib/glideMotion.ts', s: [] },
  { g: 'src/components/PresenceOverlay.tsx', s: [] },
  // avatar chrome (roadmap 231/245) — rule-7 visual; no spec renders avatars
  // (the suite pins Supabase off, so the cluster/AccountAvatar never mount).
  { g: 'src/components/AccountAvatar.tsx', s: [] },
  { g: 'src/lib/avatarIdentity.ts', s: [] },
  // sharing surfaces (roadmap 254) — online-only: the suite pins Supabase off,
  // so the panel never mounts; verified by supabase/tests/rls_s254.sql + the
  // rule-7 manual pass (inviteTargets has Vitest coverage).
  { g: 'src/components/sharing/**', s: [] },
  { g: 'src/lib/inviteTargets.ts', s: [] },
  // account settings modal (roadmap 256 — profile + team tabs): same story,
  // account-only surface, never mounted with Supabase off.
  { g: 'src/components/AccountSettingsModal.tsx', s: [] },
  // What's New viewer (roadmap 259) — rule-7 visual; the modal shows the
  // bundled CHANGELOG.md (Vitest covers the parser + the real-file seam).
  { g: 'src/components/WhatsNewModal.tsx', s: [] },
  { g: 'src/lib/changelog.ts', s: [] },
  { g: 'CHANGELOG.md', s: [] },
];


// ---- tiny glob: supports `**` (any depth), `*` (within a segment) ----
export function globRe(glob: string): RegExp {
  const parts = glob.split('/');
  const re = parts
    .map(p => {
      if (p === '**') return '(?:[^/]*(?:/[^/]*)*)?';
      return p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    })
    .join('/');
  return new RegExp(`^${re}$`);
}
const COMPILED = RULES.map(({ g, s, c }) => ({ g, re: globRe(g), s, c }));

export function firstMatch(file: string): Rule | null {
  for (const rule of COMPILED) if (rule.re.test(file)) return rule;
  return null;
}

// Only these paths can affect the app / harness under test; docs/scratch/etc
// are ignored.
export function isRelevantFile(f: string): boolean {
  return (
    f.startsWith('src/') || f.startsWith('e2e/') || f.startsWith('e2e-rooms/') ||
    f.startsWith('workers/') || f.startsWith('scripts/') ||
    f.startsWith('supabase/functions/room-token/') || f === 'tools/rooms-dev.mjs' ||
    /^(package(?:-lock)?\.json|vite\.config\.[cm]?[jt]s?$|playwright[\w.-]*\.config\.ts$|tsconfig[\w-]*\.json$|index\.html)$/.test(f)
  );
}

// ---- prior failures (Playwright .last-run.json) ----
/* Playwright writes `failedTests` as opaque IDs `<fileId>-<hash>` where
   fileId = sha1(posix path relative to testDir).slice(0, 20). Older smart-test
   runs also wrote plain file paths (and the audit found the parser expecting
   paths) — both shapes are accepted here. */
export function failedTestsOf(lastRun: unknown): string[] {
  if (!lastRun || typeof lastRun !== 'object') return [];
  const failed = (lastRun as { failedTests?: unknown }).failedTests;
  if (!Array.isArray(failed)) return [];
  return failed.filter((x): x is string => typeof x === 'string' && x.length > 0);
}

export function specFileId(specPath: string): string | null {
  let rel: string;
  if (specPath.startsWith('e2e/')) rel = specPath.slice('e2e/'.length);
  else if (specPath.startsWith('e2e-rooms/')) rel = specPath.slice('e2e-rooms/'.length);
  else return null;
  return createHash('sha1').update(rel).digest('hex').slice(0, 20);
}

const TEST_ID_RE = /^[0-9a-f]{20}-[0-9a-f]{20}$/;
const SPEC_PATH_RE = /((?:e2e|e2e-rooms)\/[\w./-]+\.spec\.ts)/;

export interface ResolvedPriorFailures {
  rawCount: number;
  testIds: Array<{ id: string; file: string }>;
  legacyFiles: string[];
  unresolved: string[];
  /* e2e specs (default suite) + e2e-rooms specs, sorted/deduped */
  files: string[];
  defaultFiles: string[];
  roomFiles: string[];
  defaultTestIds: string[];
  hasLegacyDefaultFailure: boolean;
}

export function resolvePriorFailures(lastRun: unknown, specFiles: string[] = []): ResolvedPriorFailures {
  const raw = failedTestsOf(lastRun);
  const idToFile = new Map<string, string>();
  for (const file of specFiles) {
    const id = specFileId(file);
    if (id) idToFile.set(id, file);
  }
  const testIds: Array<{ id: string; file: string }> = [];
  const legacyFiles: string[] = [];
  const unresolved: string[] = [];
  for (const entry of raw) {
    const trimmed = entry.trim();
    if (TEST_ID_RE.test(trimmed)) {
      const file = idToFile.get(trimmed.slice(0, 20));
      if (file) testIds.push({ id: trimmed, file });
      else unresolved.push(trimmed);
      continue;
    }
    const pathMatch = trimmed.match(SPEC_PATH_RE);
    if (pathMatch) { legacyFiles.push(pathMatch[1]); continue; }
    unresolved.push(trimmed);
  }
  const dedupe = (xs: string[]) => [...new Set(xs)].sort();
  const allFiles = dedupe([...testIds.map(t => t.file), ...legacyFiles]);
  const defaultFiles = allFiles.filter(f => f.startsWith('e2e/'));
  const roomFiles = allFiles.filter(f => f.startsWith('e2e-rooms/'));
  return {
    rawCount: raw.length,
    testIds: testIds.sort((a, b) => a.id.localeCompare(b.id)),
    legacyFiles: dedupe(legacyFiles),
    unresolved: dedupe(unresolved),
    files: allFiles,
    defaultFiles,
    roomFiles,
    defaultTestIds: testIds.filter(t => t.file.startsWith('e2e/')).map(t => t.id),
    hasLegacyDefaultFailure: legacyFiles.some(f => f.startsWith('e2e/')),
  };
}

// ---- selection ----
export interface SelectionInput {
  /* relevant changed files (filtered by isRelevantFile in the CLI) */
  changed: string[];
  /* parsed test-results/.last-run.json (or null/missing) */
  lastRun?: unknown;
  /* known spec paths (e2e/..., e2e-rooms/...) for test-ID -> file mapping */
  specFiles?: string[];
  forceFull?: boolean;
}

export type SelectionMode = 'nothing' | 'full' | 'specs' | 'last-failed' | 'checks';

export interface SelectionResult {
  mode: SelectionMode;
  full: boolean;
  changed: string[];
  /* e2e/ spec paths for positional Playwright filters or --list output */
  specs: string[];
  checks: CheckId[];
  unmatched: string[];
  warnings: string[];
  prior: ResolvedPriorFailures;
}

export function lastRunStatusOf(lastRun: unknown): string | null {
  if (!lastRun || typeof lastRun !== 'object') return null;
  const status = (lastRun as { status?: unknown }).status;
  return typeof status === 'string' ? status : null;
}

/* Small selector-expectations table (kept in sync with
   src/lib/__tests__/smartTestSelection.test.ts):
   file                                   -> outcome
   src/lib/pdf/exportReport.ts            -> report-page-breaks, report-pagination (+canaries)
   src/lib/reportData.ts                  -> REPORT + budget (+canaries)
   src/lib/reportFields.ts                -> REPORT + budget (+canaries)
   src/lib/reportBudget.ts                -> REPORT + budget (+canaries)
   workers/rooms/src/room.ts              -> checks: worker-types, room-probes (+canaries)
   e2e-rooms/room-probes.spec.ts          -> check: room-probes (+canaries)
   supabase/functions/room-token/index.ts -> check: room-probes (+canaries)
   playwright.rooms.config.ts             -> check: room-probes (+canaries), NOT ALL
   src/store/reducer.ts                   -> ALL (full suite)
   forceFull / --full                     -> full suite + union of changed/prior checks
   unmapped src/lib/foo.ts                -> canaries only + unmatched warning
   no changes + no prior failures         -> nothing
   no changes + prior test IDs            -> --last-failed (mapped files listed)
   last-run failed + empty failedTests    -> warning (never silent success) */
export function selectTests(input: SelectionInput): SelectionResult {
  const changed = [...input.changed].sort();
  const prior = resolvePriorFailures(input.lastRun, input.specFiles);
  const warnings: string[] = [];
  if (lastRunStatusOf(input.lastRun) === 'failed' && prior.rawCount === 0) {
    warnings.push('last-run status is "failed" but failedTests is empty — no prior failure entries to rerun.');
  }
  const empty: SelectionResult = {
    mode: 'nothing', full: false, changed, specs: [], checks: [], unmatched: [], warnings, prior,
  };
  if (input.forceFull) {
    const checks = new Set<CheckId>(roomChecksFor(prior));
    for (const file of changed) {
      if (/^e2e\/.+\.spec\.ts$/.test(file)) continue;
      const rule = firstMatch(file);
      for (const check of rule?.c ?? []) checks.add(check);
    }
    return { ...empty, mode: 'full', full: true, checks: orderedChecks(checks) };
  }

  if (changed.length === 0) {
    if (prior.rawCount === 0) return empty;
    const checks = new Set<CheckId>(roomChecksFor(prior));
    // Legacy path entries (or a modern ID fallback) run their mapped spec
    // files; pure modern Playwright IDs use the supported --last-failed flag.
    const useLastFailed = prior.defaultTestIds.length > 0 && !prior.hasLegacyDefaultFailure;
    if (useLastFailed) {
      const checksList = orderedChecks(checks);
      if (prior.defaultFiles.length === 0 && checksList.length > 0) {
        return { ...empty, mode: 'checks', checks: checksList };
      }
      return {
        ...empty,
        mode: 'last-failed',
        specs: [...prior.defaultFiles].sort(),
        checks: checksList,
      };
    }
    if (prior.defaultFiles.length > 0) {
      return {
        ...empty,
        mode: 'specs',
        specs: [...prior.defaultFiles].sort(),
        checks: orderedChecks(checks),
      };
    }
    if (checks.size > 0) {
      return { ...empty, mode: 'checks', checks: orderedChecks(checks) };
    }
    return empty;
  }

  const wanted = new Set<string>(CANARY.map(s => `e2e/${s}.spec.ts`));
  const checks = new Set<CheckId>(roomChecksFor(prior));
  const unmatched: string[] = [];
  let full = false;
  for (const file of changed) {
    if (/^e2e\/.+\.spec\.ts$/.test(file)) { wanted.add(file); continue; }
    const rule = firstMatch(file);
    if (!rule) { unmatched.push(file); continue; }
    if (rule.s === 'ALL') full = true;
    else for (const spec of rule.s) wanted.add(`e2e/${spec}.spec.ts`);
    for (const check of rule.c ?? []) checks.add(check);
  }
  // prior failures are honored alongside changed files (file-level union)
  for (const file of prior.defaultFiles) wanted.add(file);
  if (full) {
    return {
      mode: 'full', full: true, changed, specs: [], unmatched, warnings,
      checks: orderedChecks(checks), prior,
    };
  }
  return {
    mode: 'specs', full: false, changed,
    specs: [...wanted].sort(), unmatched, warnings,
    checks: orderedChecks(checks), prior,
  };
}

const CHECK_ORDER: CheckId[] = ['worker-types', 'room-probes'];
function orderedChecks(checks: Set<CheckId>): CheckId[] {
  return CHECK_ORDER.filter(id => checks.has(id));
}

function roomChecksFor(prior: ResolvedPriorFailures): CheckId[] {
  return prior.roomFiles.length > 0 ? ['room-probes'] : [];
}
