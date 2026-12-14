#!/usr/bin/env node
// Smart E2E selector — runs only the Playwright specs your changes can touch.
//
//   npm run test:smart            # run affected specs (passed to Playwright as file filters)
//   npm run test:smart -- --list  # just print the selection, don't run
//   SMART_BASE=origin/main npm run test:smart   # diff against a branch instead of HEAD
//   npm run test:smart -- --full  # always run the entire suite
//
// How it works:
//  1. Collect changed files (git working tree vs $BASE, incl. untracked/staged).
//  2. Every changed file is looked up in the RULES map below (source -> specs).
//     - A rule marked 'ALL' (core state/store/config/shared libs) forces the full suite.
//     - A spec file change pulls in exactly that spec.
//     - An UNMAPPED src change cannot be attributed, so only the tab-spanning canaries
//       run, with a loud warning asking you to either add a mapping rule or run
//       `npm run test:full` before you're done. (Core files MUST be in the ALL list —
//       if you can't name the specs a change could hit, that change is core.)
//  3. Canaries (seeded-smoke, debug-bridge) + last-run failures are always included.
//
// The rule map is a judgment call by nature — extend it as features grow. Never
// second-guess the ALL entries; when in doubt, run the full suite.

import { execSync, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.SMART_BASE || 'HEAD';
const E2E = join(ROOT, 'e2e');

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
const RULES = [
  // tooling changes don't touch the app
  { g: 'scripts/**', s: [] },
  // unit tests (vitest) don't affect the e2e selection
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
  { g: 'src/components/PageToolbar.tsx', s: [...CHROME, ...TOUCH] },
  { g: 'src/components/VersionToolbar.tsx', s: CHROME },
  { g: 'src/components/UserPresenceCluster.tsx', s: CHROME },
  { g: 'src/components/UndoRedoButtons.tsx', s: CHROME },
  { g: 'src/components/RoomNote.tsx', s: CHROME },
  { g: 'src/components/SaveIndicator.tsx', s: [...CHROME, ...TOUCH] },
  // config / harness files — full suite
  { g: 'playwright.iphone.config.ts', s: TOUCH },
  { g: 'package*.json', s: 'ALL' },
  { g: 'vite.config.*', s: 'ALL' },
  { g: 'playwright*.config.ts', s: 'ALL' },
  { g: 'tsconfig*.json', s: 'ALL' },
  { g: 'index.html', s: 'ALL' },
  // meta CSP policy (roadmap 285) — asserted in the seeded-smoke canary (same
  // ceiling as the chrome bars); index.html / vite.config escalate to ALL.
  { g: 'src/lib/csp.ts', s: ['seeded-smoke'] },
  { g: 'e2e/helpers.ts', s: 'ALL' },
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
  // print
  { g: 'src/components/print/**', s: PRINT },
  { g: 'src/components/Print*.tsx', s: PRINT },
  // client-side PDF export pipeline (serializer, worker, images, glyph guard, ribbon geometry)
  { g: 'src/lib/pdf/**', s: PRINT },
  // ribbon designer + stripboard cell rendering
  { g: 'src/components/ribbon/**', s: RIBBON },
  { g: 'src/components/RibbonTab.tsx', s: RIBBON },
  { g: 'src/components/SortableRibbon.tsx', s: [...RIBBON, ...LINKED, ...TOUCH] },
  { g: 'src/components/RibbonCellText.tsx', s: RIBBON },
  { g: 'src/components/columnResize.tsx', s: RIBBON },
  { g: 'src/lib/ribbon*.ts', s: RIBBON },
  { g: 'src/lib/sceneColors.ts', s: [...RIBBON, ...SCHED] },
  { g: 'src/lib/mergeGroups.ts', s: [...RIBBON, ...ELEM] },
  // schedule stripboard
  { g: 'src/components/schedule/**', s: SCHED },
  { g: 'src/components/ScheduleTab.tsx', s: SCHED },
  { g: 'src/components/StripBlock.tsx', s: [...SCHED, ...RIBBON] },
  { g: 'src/components/Boneyard*.tsx', s: SCHED },
  { g: 'src/components/StripboardContextMenuContent.tsx', s: SCHED },
  { g: 'src/lib/dndSensors.ts', s: SCHED },
  { g: 'src/lib/useMarquee.tsx', s: SCHED },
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
  // glide breakdown
  { g: 'src/components/BreakdownTabGlide.tsx', s: [...GLIDE, ...LINKED, ...ENTITY_CTX] },
  { g: 'src/components/InlineGlideTable.tsx', s: [...GLIDE, ...BUDGET] },
  // budgeting (roadmap 334) — own spec; store/** already escalates to ALL
  { g: 'src/components/budget/**', s: BUDGET },
  { g: 'src/lib/budget/**', s: BUDGET },
  { g: 'src/lib/reportBudget.ts', s: BUDGET },
  { g: 'src/lib/reportData.ts', s: [...REPORT, ...BUDGET] },
  { g: 'src/lib/reportFields.ts', s: [...REPORT, ...BUDGET] },
  { g: 'src/components/reports/ReportBudgetTable.tsx', s: BUDGET },
  { g: 'src/components/reports/BudgetBlockControls.tsx', s: BUDGET },
  // shared Glide DB shell + the row-filter field also serve crew/locations
  { g: 'src/lib/glideShell.tsx', s: [...GLIDE, ...CREW, 'locations'] },
  { g: 'src/lib/glideFilter.ts', s: [...GLIDE, ...CREW, 'locations'] },
  { g: 'src/components/GlideFilter.tsx', s: [...GLIDE, ...CREW, 'locations'] },
  { g: 'src/lib/glide*', s: GLIDE },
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
  { g: 'src/lib/elementDayStats.ts', s: ELEM },
  { g: 'src/lib/elementEvents.ts', s: ELEM },
  { g: 'src/lib/elementLinks.ts', s: LINKED },
  { g: 'src/lib/useLinkedEditGuard.ts', s: LINKED },
  { g: 'src/components/rules/ElementPicker.tsx', s: [...RIBBON, ...LINKED] },
  { g: 'src/components/elements/LinkManagerModal.tsx', s: LINKED },
  { g: 'src/components/elements/**', s: ELEM },
  { g: 'src/components/ElementBreakdownView.tsx', s: REPORT },
  { g: 'src/components/CustomOrderSortModal.tsx', s: [...ELEM, ...CREW] },
  { g: 'src/lib/inFlightEdits.ts', s: MANAGERS },
  { g: 'src/lib/textEditing.ts', s: [...MANAGERS, ...REPORT] },
  { g: 'src/components/CastTab.tsx', s: CAST },
  { g: 'src/lib/sceneDuplicates.ts', s: IMPORT },
  { g: 'src/lib/sceneDuplicate.tsx', s: IMPORT },
  { g: 'src/lib/legacyMigration.ts', s: [...CAST, ...IMPORT] },
  { g: 'src/components/CrewGlideTab.tsx', s: CREW },
  { g: 'src/components/CrewManager.tsx', s: CREW },
  { g: 'src/components/crew/**', s: CREWLINKS },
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
  { g: 'src/lib/callTimes.ts', s: ['day-manager', 'day-call-times', 'day-times-glide', 'report-collections'] },
  { g: 'src/components/TimeField.tsx', s: ['day-manager'] },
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
  { g: 'src/components/AppHeader.tsx', s: 'ALL' },
  { g: 'src/components/PageToolbar.tsx', s: 'ALL' },
  { g: 'src/components/DoodsTab.tsx', s: REPORT },
  { g: 'src/components/map/MapPrimitives.tsx', s: ['report-sun-weather-map'] },
  { g: 'src/lib/debugBridge.ts', s: ['debug-bridge'] },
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
  // rooms (S4) + their presence sidecars: verified by the wrangler probe
  // (`workers/rooms/test/room-probe.ts`) and the two-window harness
  // (`workers/rooms/test/two-window-repro.mjs`) — the e2e suite cannot reach
  // them (local Durable Object + two real accounts), so no spec mapping.
  { g: 'src/lib/rooms/**', s: [] },
  { g: 'src/components/RoomNote.tsx', s: [] },
  { g: 'src/lib/supabase/**', s: [] },
  { g: 'src/components/RemoteDragGhosts.tsx', s: [] },
  { g: 'src/components/HeldItemHint.tsx', s: [] },
  { g: 'src/lib/presencePoint.ts', s: [] },
  { g: 'src/lib/presenceAnchors.ts', s: [] },
  { g: 'src/lib/presenceAutoAnchors.ts', s: [] },
  { g: 'src/lib/glideMotion.ts', s: [] },
  { g: 'src/components/PresenceOverlay.tsx', s: [] },
  { g: 'src/components/UserPresenceCluster.tsx', s: [] },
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
function globRe(glob) {
  const parts = glob.split('/');
  const re = parts
    .map(p => {
      if (p === '**') return '(?:[^/]*(?:/[^/]*)*)?';
      return p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    })
    .join('/');
  return new RegExp(`^${re}$`);
}
const compiled = RULES.map(({ g, s }) => ({ re: globRe(g), s }));

function firstMatch(file) {
  for (const { re, s } of compiled) if (re.test(file)) return s;
  return null;
}

// ---- collect changed files (working tree vs BASE, incl. untracked) ----
function gitOut(args) {
  try { return execSync(`git ${args}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); }
  catch { return ''; }
}
// only these paths can affect the app under test; docs/scratch/etc are ignored
function isRelevant(f) {
  return (
    f.startsWith('src/') || f.startsWith('e2e/') || f.startsWith('scripts/') ||
    /^(package(?:-lock)?\.json|vite\.config\.[cm]?[jt]s?$|playwright[\w-]*\.config\.ts$|tsconfig[\w-]*\.json$|index\.html)$/.test(f)
  );
}
function changedFiles() {
  const files = new Set();
  for (const line of gitOut(`diff --name-only ${BASE}`).split('\n')) if (line.trim()) files.add(line.trim());
  for (const line of gitOut(`ls-files --others --exclude-standard`).split('\n')) if (line.trim()) files.add(line.trim());
  return [...files].filter(isRelevant).sort();
}

function execInherit(bin, args) {
  try { execFileSync(bin, args, { cwd: ROOT, stdio: 'inherit' }); process.exit(0); }
  catch (e) { process.exit(typeof e.status === 'number' ? e.status : 1); }
}

function run(sel, listOnly) {
  if (listOnly) {
    console.log(sel && sel.length ? sel.join('\n') : '(full suite)');
    return;
  }
  if (!sel) {
    console.log('running FULL suite');
    execInherit('npx', ['playwright', 'test']);
  }
  console.log(`running ${sel.length} spec(s):`);
  console.log(sel.map(s => '  ' + s).join('\n'));
  // Spec paths as Playwright positional filters. NOT `--test-list`, which
  // expects test IDs (`file:line:title`) and silently matches nothing for a
  // bare `e2e/x.spec.ts` line — the selection used to run 0 tests.
  execInherit('npx', ['playwright', 'test', ...sel]);
}

function main() {
  const listOnly = process.argv.includes('--list');
  const forceFull = process.argv.includes('--full');
  const changed = changedFiles();
  if (forceFull) { console.log('--full: running entire suite'); run(null, false); process.exit(0); }
  if (changed.length === 0) {
    console.log(`no changes since ${BASE} — nothing to run. Use --full.`);
    process.exit(0);
  }

  const wanted = new Set(CANARY.map(s => `e2e/${s}.spec.ts`));
  const matched = [], unmatched = [];
  let full = false;
  for (const file of changed) {
    if (/^e2e\/.+\.spec\.ts$/.test(file)) { matched.push(file); wanted.add(file); continue; }
    const s = firstMatch(file);
    if (s === 'ALL') { full = true; break; }
    if (s) { matched.push(file); s.forEach(spec => wanted.add(`e2e/${spec}.spec.ts`)); }
    else unmatched.push(file);
  }

  // last-run failures are always retried
  try {
    const lr = JSON.parse(readFileSync(join(ROOT, 'test-results/.last-run.json'), 'utf8'));
    for (const t of lr.failedTests ?? []) {
      const m = String(t).match(/^(?:\[[^\]]+\]\s*›\s*)?(e2e\/[\w\-]+\.spec\.ts)/);
      if (m) wanted.add(m[1]);
    }
  } catch {}

  if (full) {
    console.log(`core/config change detected — running FULL suite.`);
    run(null, listOnly);
    process.exit(0);
  }
  if (unmatched.length) {
    console.warn('\nUNMAPPED changes (cannot attribute to specs) — running canaries only:');
    for (const f of unmatched) console.warn('  ' + f);
    console.warn('Add a mapping rule in scripts/smart-test.mjs, or run `npm run test:full` before done.\n');
  }
  console.log(`smart selection from ${BASE} (${changed.length} changed):`);
  for (const f of changed) console.log('  - ' + f);
  run([...wanted].sort(), listOnly);
}

main();
