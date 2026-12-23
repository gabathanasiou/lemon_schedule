# Agent Context

## Commands
- `npm run dev` — dev server (port 3000). `npm run lint` — `tsc --noEmit` + `scripts/check-doc-budget.mjs` (budgets/roadmap/test hygiene) + `eslint e2e` (`no-floating-promises`). `npm run lint:docs` / `lint:tests` run the pieces alone. `npm run test:unit` — Vitest pure-logic tests. `npm run build` / `npm run preview`.
- **After bumping `@gabriel/ui-kit`**: dev `SyntaxError: Indirectly exported binding name ... not found` = stale Vite pre-bundle — `rm -rf node_modules/.vite-*` and restart (kit ships committed `dist/`).
- `npx playwright test` — E2E against the **production preview build** (`PLAYWRIGHT_DEV=1` = dev server; otherwise auto build + preview on 3001). **Read `docs/TESTING.md`** (strategy, flake policy, `@quarantine`, "was it me?"): retries absorb transient flake; baseline a failing spec with `npm run test:baseline -- e2e/<spec>.spec.ts` — NEVER `git checkout`; past failures `docs/KNOWN-TEST-FAILURES.md`.
- **`npm run test:smart`** (`tsx scripts/smart-test.mjs`; `RULES` in `src/lib/smartTestSelection.ts`) — diff-based E2E subset: maps changed files → specs/checks, runs them + canaries + prior failures; `store/**`, utils, configs and `e2e/helpers.ts` escalate to FULL; worker/room paths run checks. `--list` prints selection; `--full` = full suite + checks. **Extend RULES when adding features** — an unmapped spec is an orphan (`npm run lint` fails); unmapped `src/` runs canaries only.
- Perf/memory harnesses tagged `@perf` are excluded from the default run — run them explicitly: `npx playwright test --config=playwright.perf.config.ts` (dev :3001) / `playwright.perf-prod.config.ts` (preview :4173); see `docs/PERF-DIAGNOSIS.md`.
- Prod builds run agent mode (`LEMON_AGENT=1` via `storageState` in `playwright.config.ts`) so specs read `window.__lemonSchedule` — prefer the bridge over localStorage (sync). Prefer `expect`/`expect.poll`/`waitForFunction` over `waitForTimeout` (true drag/canvas pacing).
- `e2e/helpers.ts`: `ensureProject(page)`, `openSeededProject(page)` (committed `e2e/fixtures/seed.lemon`; `LEMON_SEED_PATH` overrides), `waitForPersistedProject(page, expr)` (persistence under test). **Specs must be seed-agnostic** — resolve cast/dates/elements/counts from the debug bridge (`seedLeadCast`, `seedDayDates`, `seedElement`, `activeCalendar`, `seedTitle`) — never hardcode seed content.
- `DISABLE_HMR=true` — disable HMR/watching (AI Studio).
- `/changelog` — on-demand: writes missing public `CHANGELOG.md` days from git history; never hand-edit it.

## Core Rules (read first — these override convenience)
1. **Think in components & shared modules first.** Reuse existing primitives (`DropdownMenu`, `Modal`, `EntityDropdown`, `PageToolbar`, hooks in `src/lib/`) before writing new UI or logic. When you find yourself writing the second copy of anything (component, helper, class string, literal), extract it into a shared file and use it in both places. Promoting a generic component into `@gabriel/ui-kit` is always allowed — no permission ask; do the kit change, release/tag and pin bump.
2. **No monoliths.** Split files when they grow (~700+ lines): extract presentational JSX and pure logic into focused modules, keep state/refs in the composition root, re-export through a barrel so existing imports keep working. Never grow a file toward a monolith; split proactively at the second related feature.
3. **Narrow scope, no speculative abstractions.** Implement the smallest behavior that satisfies the request. Every new abstraction must map to a stated requirement — remove it if it doesn't. Prefer adapting into an existing pipeline over creating a parallel one.
4. **One source of truth per concern.** Duplicated logic (e.g. the stripboard/copy-paste/context-menu flows) MUST live in one shared module (`src/lib/`, `src/components/*/`) consumed by all views. The domain models below are the canonical answers; do not re-derive them from code.
5. **Complexity reset.** When a second special case would extend the same abstraction, stop, re-read the requirement, and redesign narrower instead of patching.
6. **Small focused commits**, imperative mood, one revertible unit each.
7. **Verify before done.** Always run `npm run lint`. Run full Playwright for logic/data/store/behavior changes; use `npm run test:smart` during work. **Simple isolated follow-up fix? Rerun only affected tests, never the whole suite** (docs/TESTING.md §Targeted reruns). Report gaps. Visual-only changes (styling, labels, ordering, panel opens): no new E2E; give a numbered manual check. Update existing tests first; add only for silent breaks (data loss, wrong values, persistence).
8. **Bump the version when done — do it, don't suggest.** Boot shows `v{package.json version}` (`__APP_VERSION__` via `vite.config.ts`/`appVersion.ts`). Internal/docs = no bump; user-visible feature/fix = candidate: pre-1.0, prefer patch (minor for milestones), bundle at wrap — never per commit, skip if `package.json` already newer. Bump YOURSELF (`npm version`; dirty tree: edit `package.json`, leave the tag) and note it in the done summary.

## Explaining to the User (plain language)
- Speak in real terms ("scene 1. GEORGE in the kitchen" not "a SCENE row"; "the hold list on Jun 3" not "NonShootDate.lists") and play it out ("drag scene 3. DINER onto Jun 4 → call time 7:45 AM since the two scenes before run 2h 15m"). Use seeded "IT'S A WONDERFUL LIFE" examples; ASCII sketches welcome when they clarify.

## Stack & Storage
- React 19 + Vite 6 + Tailwind v4 (`@tailwindcss/vite`). Path alias `@/*` → root. Deploy base `/lemon_schedule/`.
- **Radix pins (roadmap 71)**: keep `@radix-ui/react-dialog` ≥1.1.23 + `@radix-ui/react-dropdown-menu` ≥2.1.24 (single `react-dismissable-layer` ≥1.1.19). The old layer (1.1.12) deferred touch outside-dismissal, leaving a stacked dialog's body locked at `pointer-events:none` on iPad (the Add-Events Cancel freeze). Never bump one without the other (a partial bump forks the shared layer and breaks menus inside modals); never add `.lemon`-seed-specific hardcoded dates to iPad specs.
- State: Context + `useReducer` with undo/redo (`state.present` = active Project; `state.past/future`). Persistence, sync and the memo contract: **read `docs/STORE-AND-SYNC.md`**.
- localStorage: index key `lemon_schedule_project_index`, per-project `lemon_schedule_project_v1_{id}`. Cloud projects (Drive) are NOT in localStorage index (filtered on save).
- Bulk dispatches → wrap in `BATCH_START`/`BATCH_COMMIT` (nestable; outermost commits one undo entry).
- **Collaboration S1–S4 built** — accounts, shared projects, roles/invites, view-only links, teams (254), presence (pointers, follow, highlights, drag ghosts, save ping); `docs/COLLABORATION.md` is the manual (presence: `docs/PRESENCE.md`), `isSupabaseConfigured` the feature flag. `canEdit` (permission) and `readOnly` (connectivity) are separate flags — `locked = readOnly || !canEdit` gates editing surfaces; never overload either. Realtime rooms (S4) are **DEPLOYED** (worker + `room-token` function; dev tokens loopback-only; `docs/STORE-AND-SYNC.md` §Realtime rooms — **new action types need a worker deploy**). Licensing (230) is **planned** — read `docs/LICENSING.md` first.

## Domain Model (canonical — don't re-derive)
Deep dives live in `docs/`: daybreak/section model → `docs/SCHEDULING-STRIPBOARD-DAYBREAKS.md`; day types + calendar axis → `docs/DAY-TYPES-AND-CALENDAR.md`; element/crew links → `docs/ELEMENT-LINKS.md`. The summaries + invariants below are the always-loaded contract.

### Rows & Sections
- `ScheduleRow.type`: `SCENE | BREAK | NOTE | DAYBREAK`. `ScheduleVersion.rows` is the single source of truth for stripboard order.
- **Scene→Row invariant**: every `project.scenes` entry has exactly one SCENE row in every version (`LOAD` runs `ensureAllScenesHaveRows()`; `ADD_SCENE`/`RESTORE_SCENE`/`IMPORT_SCENES` push rows; `DELETE_SCENE` removes them; `NEW_VERSION` seeds them). **Version trash retention**: `pruneVersionTrash` (storage.ts) — 30-day TTL + keep newest 10; pruned on local loads, CLOUD reads (`readDriveProject`), and every delete. **Report-design trash**: same 30-day TTL (`pruneReportTrash`, pruned on local/Drive/online reads); restorable through File → Trash.
- **DAYBREAK rows split the stripboard into sections.** Each renders two visual rows: `SectionFooter` ("End of Day #N", totals — white bg) closes the section above; `Next Day Header` ("START OF DAY N", call-time input — dark header palette) opens the section below. Read `docs/SCHEDULING-STRIPBOARD-DAYBREAKS.md` before touching schedule ordering/insertion.

### Pinned Daybreak (section 0)
Every blank version starts with a pinned DAYBREAK at `containerId: 1, order: 0` (`pinned: true`). It is NOT a production day.
- Only visible when ≥1 other DAYBREAK exists; never draggable/deletable; insertion above it is blocked (index bumped to 1); footer suppressed; doesn't advance `sectionDateMap`/`sectionLabelMap`; excluded from `productionSections`.

### Call Time Model
- The **daybreak above a section** is the source of truth for its base call time: `sectionBaseTime = preceding daybreak's daybreakCallTime`; each row's `computedCallTime = sectionBaseTime + accumulated section elapsed`.
- Editing the "START OF DAY N" input updates the daybreak row's own `daybreakCallTime` (governs the section below).
- Calendar section swap: exchange the `daybreakCallTime` of the daybreaks above each swapped section so call times travel with content (pinned daybreak participates for section 1).

### Day Properties (`daybreakMeta`)
- Per-day properties (master/key locations, notes, day crew, precalls, element call times, added elements, per-day call-sheet zones, weather overrides) live on the **governing DAYBREAK row** as `daybreakMeta` — the daybreak ABOVE it (pinned for Day 1). `src/lib/dayMeta.ts` is the ONE module (`getDayMeta`, `patchDayMeta` → `UPDATE_ROW`, `isEmptyDayMeta`, `daybreakAbove`, `sectionCallTime`, `pruneDayMetaRefs`); nothing reads the raw field.
- Whole-day drags carry the meta with the call time (insert rotation + swap in `useCalendarDrag`; index-0/pinned swaps leave it). Deleting a daybreak with details warns first; bulk daybreak ops restate the consequence.
- **Day Manager = the Production tab's Day Manager sub-tab** (items 103-109: Project Details + Call-Times settings are draggable kit modals in its header — no sub-tabs): one `DayView` read model (`src/lib/dayView.ts`) feeds the page, pop-outs and Copy-from-day; sections are pure props-in/patch-out (never `useProject()`). Day Details = compact overview (date/day/type, timings, master location, weather); breaks/notes + announcements live in the Breaks & Notes card. Events reuse the Calendar's `EventCardView`: a card click edits that event, category/status opens the day editor; empty = one header row + Add-event. Reports resolve a day's location via `getReportLocation` (master → DB-matched scene location → blank).
- **Daily Report (361)**: read `docs/DAILY-PRODUCTION-REPORT.md` + `docs/DAILY-REPORT-PAY.md`. Use captured terms and frozen confirmations. Never post computed OT.
- **Call times (item 99)**: `productionInfo.callTimes` (stages + per-category sets) + `project.crewTemplate`; `src/lib/callTimes.ts` `computeElementCallChain` walks stages backwards from the element's first-scene call (absolute/relative/`@day`/`@dept:` live refs — see `docs/CALL-TIME-EXPRESSIONS.md`; only overrides in `daybreakMeta.elementCalls`). Hosts: Day Manager **Call Times** modal + Call Times/Crew sections. `CrewAddRoleMenu` reaches every role (legacy slot lists never dead-end). Day crew slots: ONE owner `src/lib/dayCrew.ts` (`slotsForDay`/`groupSlotsByDept`/`resolveSlotCall`/`dayCallContext`; `CrewRosterEditor` + `AddCrewMemberModal` shared). Report seams: `crewOfDay`, `elementCallsOfDay` (`call_{stageKey}`), `departmentCallsOfDay`, `locationsOfDay`, `dayNotes`. Crew table `showReportTo` is opt-in.

### Container Model (`src/lib/containers.ts`)
Exactly three containers via `row.containerId`: `null` = Boneyard, `1` = Stripboard, `-1` = Clipboard (invisible cut buffer).
- **Never add more stripboard containers** — sections are DAYBREAK rows, not containerIds.
- Navigation (Tab/Arrows/Cmd+A/Shift+click) is container-scoped with per-container last-selected cursors.
- Use `getContainerBlock(row)` instead of raw `containerId` checks. `containerIdsRef` lists are pre-filtered (no `empty-`/pinned); `lastSelectedRef` tracks per-container cursor.

### Insert Position Rules (daybreak layout)
```
[DAYBREAK 0 pinned] [content 1] [DAYBREAK 1] [content 2] [DAYBREAK 2] ...
```
- Day has rows → target = last row, insert after it. Empty day → row before the closing daybreak. First production day empty → the pinned daybreak. Same logic for drag-drop, context-menu paste/add, and Calendar day-body actions. Banner mid-insertion uses `computeMiddleInsertIndex` (`lib/daybreakUtils.ts`).

### Cast & Entities (STRICT — `cast` is the ONE id-keyed category)
- **`scene.cast` stores comma-separated Board IDs, never names** (`project.castMembers`; compare by `e.id`; EntityDropdown `displayMode="id"`). **All other categories are name-keyed** (`project.breakdownElements[cat]`, scenes store `e.name`). Canonical module `src/lib/elements.ts` — use `isIdKeyed` / `getCategoryElements` / `elementMatchId` / `resolveTypedElementKey`; **MUST NOT** read `breakdownElements.cast`, hand-roll `isCast ? id : name`, or put a name in `scene.cast`. Dropdowns resolve a typed cast name to the member's ID (`resolveTypedElementKey`) — typing "MARY" binds `2. MARY`, never a duplicate blank member; MCP/agents editing scenes MUST pass IDs.
- **Board IDs (257)**: every element has a per-category MMS number — cast's `CastMember.id`, every other category's `ProjectElement.boardId` (numeric string, unique per category). Numbers are LABELS, not references (scenes stay name-keyed; `isIdKeyed` unchanged). Allocation lives in `src/lib/boardIds.ts` / `src/lib/elements.ts` (`boardIdOf`/`nextBoardId`/`isDuplicateBoardId`) — never hand-roll `boardId ?? id`. New elements number after the highest (gaps stay), Auto-ID skips locked rows, duplicate numbers are rejected on commit; `migrateElementBoardIds` backfills blanks on every read path.
- **Cast details (157)**: `CastMember` carries performer/booking fields — `performer` (MMS "Full Name"), `phone`, `email`, `agent`, `agentPhone`, `agentEmail`, `address`, `rate`, `per`, `notes`. ONE registry `src/lib/castDetails.ts` feeds Booking details, report `cast*`/`elementCall*` and MSD import; **never** put performer data on crew or re-derive. `UPDATE_CAST_MEMBER` MERGES (name-only patch never wipes details); cast writes keep them.
- **Element Manager (330/404/434) / Element Breakdown (412)**: Glide-only, no Classic table (`useRowBuffer`; `elementGlideConfig.tsx`/`elementManagerCommit.ts`/`elementManagerView.ts`) + `lib/elementManagerData.ts` / `lib/elementBreakdown.ts` (dated = placed) — see `docs/ELEMENT-MANAGER.md`.
- **Element View (306)**: ONE panel — `ElementViewModal` (Properties / Links / Events), launched from the manager's **View** action. The Links tab (`ElementLinksSection`) is the Link Manager's anchor-card row UI — element categories **plus Crew + Locations**, editable outgoing rows and a read-only "Pulled in by" list; Crew lives in Links. Events/rules live in `ElementEventsSection`; **never** add a second per-element modal. Properties uses the modal recipe: `docs/MODAL-PROPERTY-PANELS.md`. Other launch points are later; custom fields are 307.
- **New cast via entity fields** (stripboard/Glide/Sheet) → shared `addNewElements` (`lib/newCastNaming.tsx`): creates the member BLANK and queues it for the naming modal (mounted in `App.tsx`); the queue takes a prefilled name + an `onCancel` that reverts whatever else the creation commit did (script tagging reverts the whole tag). Save = `UPDATE_CAST_MEMBER` (uppercased, one batch) — a **name-typed** segment (non-numeric, roadmap 228) is flagged: its typed text prefills the NAME, Save re-IDs it to the next free numeric Board ID via `UPDATE_ELEMENT` (the cast rename cascades scenes + script tags), Cancel deletes it. Per-entry undo = `DELETE_CAST_MEMBER`. Never dispatch `ADD_ELEMENT` cast with `name:''` outside it (CastTab's manager-add stays a blank inline row — no modal).
- **Every EntityDropdown auto-creates missing elements** via the `onCreateItem` prop: the component diffs each committed segment against `items` (comma-list in multi/select, whole string in single) and calls the prop for gaps. Wired in the Link Manager (anchor + linked rows), Color Rules conditions, the day/event modals (`EventModal`/`EventAdderModal`) and the Rule Editor cast picker — all route through `addNewElement`. The stripboard/Glide/SceneSheet do NOT pass it (their commit flow already creates), so creation never double-fires.
- Category registry: `ELEMENT_CATEGORIES` in `src/lib/categories.ts` (key/label/multiValue/fdxFallbacks). Add built-ins there only. Use `isMultiValue(field, project.customCategories)` + `getFieldItems(field, value, project.customCategories)`; single-value custom categories keep a comma-containing value whole (404/412) — never raw `split(',')`.
- **Domain dropdowns are grouped, never flat** (2026-10-26): every location picker uses `locationOptions(project)` — the emerald add-new row first, then the Locations DB **grouped by location type**, searching `name` + `group`; keep `sortItems: list => list` so headers never split. Standalone fields use `LocationSearchMenu`; grid/cell editors use the same options through `EntityDropdown`. Every crew picker groups roles by their **department/position** (`crewRoleGroup` / `departmentOrder`). Never hand-build a flat location or role list.

### Scene Strip Colors
`sceneStyle(scene, sceneColors, fallback, rules)` from `lib/sceneColors.ts` (re-exported by `ribbonUtils`). Fallbacks: INT DAY white, EXT DAY `#d7da50`, INT NIGHT `#41a31a`, EXT NIGHT `#005c93`, MORNING `#ff9ca2`, EVENING `#ff9d25`. Text white for INT/EXT NIGHT, black otherwise.

### Day Types & Non-Shoot Status
- **Read `docs/DAY-TYPES-AND-CALENDAR.md` before touching statuses, non-shoot dates, DOODs or event cards.** `project.dayTypes` (`DayTypeDef[]`) is the registry; `NonShootDate.status` stores a **type key**, one write path `SET_DAY_TYPES` → `caseSetDayTypes` prunes keys gone from every calendar version. Work is the default day state and is never markable. Day-card events (`NonShootDate.lists`) count on every surface even without a day status (precedence: status letter → work → card letter → `H` gap). The section date cursor skips statused dates — a section can never sit on one.

### Calendar Versions (item 66 — independent axis)
- **Read `docs/DAY-TYPES-AND-CALENDAR.md` §Calendar Versions.** Calendar data lives in `CalendarVersion` (`project.calendarVersions` + `activeCalendarVersionId`), NOT `ScheduleVersion`: `nonShootDates`, `productionStart`, `prepStart`, `postEnd`, `weeklyDaysOff`. Every calendar-field write goes through `UPDATE_CALENDAR_VERSION` (never `UPDATE_VERSION` with calendar fields — TS enforces); `useProject().activeCalendarVersion` is the one memoized read. No header pickers — schedule picker in the Schedule toolbar, calendar picker in the Calendar tab's PageToolbar.

### Links — elements, crew, locations (roadmaps 44 + 308)
- **Read `docs/ELEMENT-LINKS.md` first.** ONE store `project.links: Link[]` (`anchorKind`/`linkedKind` = `element | crew | department | location`), canonical module `src/lib/links.ts`; legacy `elementLinks`/`crewLinks` migrate on every read path (`migrateProjectLinks`). **Only element→element links propagate into scenes** (`isPropagationLink`) — every `lib/elementLinks.ts` helper filters it; crew/department/location links are associations (`department` = a whole-crew-department tag that covers future joiners). Scene entity-field edits MUST go through `useLinkedEditGuard(links, customCategories, dispatch).tryCommitSceneEdit(scene, updates)` — never raw `UPDATE_SCENE`. Renames/Board-ID changes cascade (`renameElementInLinks`), merges dedupe, deletes keep links. Sets are anchor-only; `notes` is not linkable. Day location suggestions: `linkedLocationsForDay` (`lib/dayView.ts`) → "Linked from <SET>" in the Day Manager pickers (suggestions only, sets only).

### Crew ↔ elements (roadmap 11)
- **Read `docs/ELEMENT-LINKS.md` §Reports + warnings.** `CrewRole.categories` (position → categories, `resolveRoleCategories`) makes crew rule-bearing; crew links are records in the SAME `project.links` (person→element is element-anchored `crew` kind; person→person is `crew → crew`), viewed through `lib/crewLinks.ts` (`crewLinkViews`); dangling-target warnings surface via the `dayWarnings` report field and the Day Manager Crew section.

## UI Primitives (read the docs before building UI)
- **`docs/DESIGN-LANGUAGE.md` is the canonical design booklet — read it before changing ANY UI, and update it in the same commit as a shared-pattern change or ui-kit bump.** `docs/UI-PRIMITIVES.md` is the working summary.
- Reuse kit primitives (`DropdownMenu`, `Modal`+`ModalFooter`, `EntityDropdown`, `Button`, …) — never a second copy. Inspector rows: `src/components/inspector/` (§Inspector & control rows) — never fork. Modal footer = exactly one hero (`ModalFooterButton`), every other button `variant="ghost"`. Floating surfaces use the kit overlay morph (`useOverlayMorph`).
- Hover styles are **un-gated** (iOS tap-to-hover) — never wrap in `(hover: hover)`/`(any-hover: hover)`; pen = finger = touch. **No layout changes on coarse hover/active** (iOS drops the click); geometry uses `fine:` or a delay. **Menu rows act on pointerup** (`coarseItemTap.ts`). Project chrome: ONE identity source `useProjectTheme()` (`src/lib/projectTheme.ts`) — zinc / blue / emerald, no blue checks — published by `ProjectChromeScope` (`src/components/ProjectChromeScope.tsx`, roadmap 311); header/toolbars read `--ui-accent-header-*`/`--ui-tab-*`, `PROJECT_CHROME` is status-bar `barHex` only. Modals map it through `projectModalThemeOf` (accent surface; 333), dialogs via `ProjectDialogProvider`; primaries keep the header step (`identityAccent`).
- **Nested menus are ONE card** (335): parent invisible, child FLIPs via `playRectMorph`, Back morphs it back; accordion is playground-only. **Ghost clicks (338)**: rows act only for their own gesture (`isGhostClick`).
- **App navigation is history-backed** (176, `docs/UI-PRIMITIVES.md` §App Navigation): tabs/sub-tabs (+ Days' Call Sheet and the Day Manager category tabs, `#/production/days/manager/<tab>`; `overview` omitted, `all` explicit) are hash places via `go()` in `App.tsx` — route ALL user navigation through `go` (never raw `setActiveTab`); the mounted surface lags the pill one frame (`useLaggingValue`, 263) — nav/pill/presence urgent.
- **Record search = `SearchMenu`** (morph; `docs/SEARCH-MENU.md`); **create/rename = `MorphActionField`**. **Value pickers = `PickerField`** (adapters; commit on close; bulk hero). **Resting: value trigger, not search input** (`docs/DESIGN-LANGUAGE.md`; `docs/PICKER-FIELD.md`).
- **Modals Studio (374)**: DEV-only `#/lab/modals`, every modal/dialog (`docs/MODALS-STUDIO.md`); MCP `get_lab_state`.

## Store & Sync
- **Read `docs/STORE-AND-SYNC.md`** for the module layout, persistence keys, connectivity probe, Drive text-only upload rules, and the full memo contract.
- Non-negotiables: `readOnly` is driven ONLY by the probe (save failures never flip it); per-row components MUST NOT call `useProject()`; rows are immutable (never mutate a `ComputedRow`); prefer `UPDATE_ROW` over rebuilding row arrays; bulk dispatches wrap in `BATCH_START`/`BATCH_COMMIT`.
- **Editing surfaces commit on blur (roadmap 250/251)** — Enter/Tab/Escape/click-away, never per keystroke and never a Save button; typed-but-uncommitted text registers with `inFlightEdits.ts` so a peer's S3.5 save raises "Changes available" instead of reloading over it.

## Ribbon Cells
- **Read `docs/RIBBON.md`.** ALL cells use `getRibbonCellBaseStyle(...)` — never hardcode cell padding/font/text styles; per-cell size = `ribCellTextSize(master, cell)`; padding/edge/textSize are per-`RibbonDesign` (`SET_RIBBON_*`), thread the master through every renderer; toolbar numeric boxes are `LiveNumberInput`.
- **Editing focus is per-user, display is shared** (roadmap 233): the stripboard shows the shared `activeRibbonId`; the Ribbon Designer edits the per-user pref (`useActiveDesignId`) and never dispatches `SET_ACTIVE_RIBBON`.

## Glide
- Default for viewing/editing lists: `InlineGlideTable`. Read `docs/GLIDE-BREAKDOWN.md` + `docs/GLIDE-DATA-GRID-API.md`. **330, 334, 396–414:** read `docs/BUDGET-GLIDE-DECISIONS.md` first. Fork: `vendor/glide-data-grid/FORK-MANIFEST.json` (never edit node_modules); roles/hover = `lib/glideRoles.ts` (hover default `cell`). Views: kit `GlideViewMenu` + `useGlideColumnView` (`src/lib/glideColumnView.ts`), localStorage `glide-column-view:v1:<user>:<project>:<grid>` only — merged Columns page, hidden rows stay muted w/ checkbox, follow never reveals.

## Budget & Cost Tracking
**Read `docs/BUDGETING.md` + `docs/BUDGETING-SURFACES.md`.** The **Budget tab** = four peer tabs via PageToolbar; money is integer cents; ONE read model per concern (`computeBudget`/`computeCostReport`/`computeDayOvertime`) — never component arithmetic or a second grid; money/qty/multiplier/allocation/review helpers in `lib/budget/` — never re-derive (strict X = `budgetNumber.ts`); live schedule links + reviewed sync; OT policy is project → day → dept → person; `locked = readOnly || !canEdit` + version lock (locked active version refuses content writes in the reducer). Reports use `budgetTable`, never a second engine.

## Print
- `window.print()` on the main window; App early-returns a full-page `PrintSchedule`; `afterprint` restores UI. `@page { size: landscape; margin: 10mm 8mm; }`; inline `<style>`.
- Two-row scene layout (info + description). Row renderers live in `print/PrintRowParts.tsx` (share `PrintRowCtx`); styles in `print/printStyles.ts`.
- For headless print tests, stub `window.print()` or afterprint fires synchronously and the print view never renders.

## Rules Engine (`src/lib/rulesEngine.ts`)
`checkDay()`/`checkAllDays()`/`checkSection()`; rule types: MAX_HOURS, DATE_RESTRICTION, TIME_WINDOW, CAST_CONFLICT, CAST_SCENE_FLAG. Violations show as red Flag icons on day headers + scene strips (Schedule + Calendar).

## Import/Export
Read `docs/IMPORT-EXPORT.md` before any import/export work (the single manual
for the `src/lib/import/` barrel). Key gates to remember: append parsers
CSV/FDX/Fountain → `ImportResult`; **MSD/SEX are NEW-PROJECT-ONLY** (build a
complete `Project` via `importProjectFromData` — no append, no review stage);
`commitImport()` batches dispatches into one undo entry; golden fixtures +
reference parsers live in `tools/` / `e2e/fixtures/`. FDX/Fountain also retain
the screenplay body (`ImportResult.script` → `project.scriptDocument` /
`scriptBaseline` via `src/lib/script/` + `SET_SCRIPT_DOCUMENT`; item 123 Phase 0).
**Script-tab perf: `docs/PERF-DIAGNOSIS.md` §Script tab** — per-scene `sceneSpans`
cache, memoized renderer, `cv-chunk` sections; never re-derive the whole
document, never window-mount the reading surface.

## Pop-out Windows (`PopoutWindow.tsx`)
- Desktop-only (`!IS_COARSE`): tabs/sub-tabs open in separate windows sharing state via `createPortal` (window opened synchronously in the click handler to dodge popup blockers; `cascadePosition()` tiles).
- App.tsx owns `poppedOutTabs`/`poppedOutSubTabs` + window refs; popups render `<VersionToolbar>` (+ decorative single-tab `PageToolbar` for sub-tabs). Scaffolding: `popout/PopoutFrames.tsx` (`PopoutFrame`, `SubTabPopoutFrame`); the Reports category sidebar: `reports/ReportCategorySidebar.tsx`.
- Shift+click / right-click on tabs pop out (gated `!IS_COARSE`); cross-tab navigation skips `setActiveTab` when target is popped out (state still flows via context).
- SceneSheet commits per field (dropdowns dispatch immediately; text inputs buffer in `edits`, flush on blur/navigation) so edits are live across windows.

## Security & Env
- Secrets/tokens MUST come from `import.meta.env.VITE_*` — never literals. `.env` gitignored; `.env.example` placeholders only. New Vite vars go in `.env.example`.
- **CSP (285)**: every build serves the meta policy from `src/lib/csp.ts` (injected by `vite.config.ts`; dev relaxes script-src for react-refresh). A new external origin goes in THERE in the same commit; `frame-ancestors` can't ride a meta tag — `docs/SECURITY.md` §7.
- OAuth token: `useRef` + `sessionStorage` only (never localStorage); exposed via `useGoogleAuth().accessToken`; never log it (log `error?.message` only) or expose in URLs/DOM. A localStorage FLAG (`lemon_google_was_signed_in`) records prior sign-in so fresh tabs can silently restore the GIS session (`prompt:''`) — the token itself never touches localStorage. **Supabase account sessions are the one deliberate localStorage exception** (`src/lib/supabase/client.ts` — decided in docs/COLLABORATION.md §11); this rule guards the Drive token only.
- Don't add `@google/genai`, `dotenv`, or `express`. New deps must be imported by ≥1 source file.
- **Full model, owner checklist + known gaps: `docs/SECURITY.md`; the working review checklist is the `security-review` skill.**

## Agentic Debug Bridge
`window.__lemonSchedule` (`src/lib/debugBridge.ts`, installed in `provider.tsx`) — a read/write window over the store so agents can inspect and drive the app via `page.evaluate()`. **Not a product feature — dev tooling.** Full API + anchors: `help()` on the bridge, `docs/API.md` §Debug bridge; proof: `e2e/debug-bridge.spec.ts`.
- **Gate:** DEV builds always; prod/preview only when `localStorage LEMON_AGENT === '1'`. NEVER expose OAuth token/session through it.
- **Writes go through the SAME `Action` union the UI uses** (`src/store/reducer.ts`): `dispatch(action)` throws on unknown types/shape errors and flushes synchronously (`flushSync`) — reads right after a dispatch are fresh, no wait needed; `undo()/redo()`; `batch(fn)` = one undo entry. UI mutations MUST keep flowing through dispatch — any future feature is agent-reachable automatically.
- **New action types:** add to BOTH the `Action` union AND the `ACTION_TYPES` set ("KEEP IN SYNC").
- **Factories:** `makeBlankScene(partial?)`, `makeBlankProject(title?)`, `newId()` — build valid entities; never hand-craft state (cast referenced by ID, scene→row invariant, pinned daybreak).

### Local MCP bridge (roadmap 97, stage 1)
`tools/mcp/` exposes the open project to MCP clients (opencode / Claude Desktop / Cursor) over loopback (`127.0.0.1:3939`, stdio MCP, Origin+Host checked) — the app connects OUT when the user enables **File → Connect agent bridge** (the toggle is the consent); a second helper instance proxies to the first. Writes are refused when `readOnly` (or viewer `canEdit === false`); schemas are DERIVED (`tools/mcp/actionSchema.mjs`) — never hand-maintain one tool per action. **Local-only for now** — the ship path is a desktop app hosting the UI + MCP server (roadmap 145). Tool inventory, wire protocol, security model: `docs/API.md` — read it before changing the surface.

## Violet (local assistant)
`src/lib/violet/` + `VioletModal.tsx`; docs `VIOLET*.md`. No AI/net. Owned ids; drafts→Review→Apply; preview→confirm→verify; shared edits off (RM-490). Quiet card links + prompt buttons/follow-ups send user text; no Glide card grid; motion/sounds follow their toggles; `/` action palette + rotating starters.

## Help & Shortcuts
Each tab's modal (`HelpModal.tsx`, `budget/BudgetHelpModal.tsx`, `calendar/CalendarHelpModal.tsx`); shared shell/cards in `help/HelpShell.tsx`; content `help/*Help.tsx`, glossary `help/dictionaryData.ts`. `lib/helpSearch.ts` is the ONE index for header/modal Help search, File → Help and MCP `search_help`. Rules: `docs/HELP-MODALS.md`; wiki: `docs/WIKI.md`. **User-visible changes: align Help rows, glossary, wiki and Violet aliases** (checklist: `docs/WIKI.md` §Keeping Help, wiki and Violet aligned).

## Reports Designer
Read `docs/REPORTS-DESIGNER.md` first (three-pillar model: block tree / collection resolver / field registry — one canonical implementation each, never re-derive; token/free-table reference: `docs/REPORTS-TOKENS-AND-TABLES.md`). The designer is under the **Design tab**; the Reports tab (DOODs/Element Breakdown) is separate. Hand-built Element Breakdown + report element counts share `lib/elementBreakdown.ts` (dated section = placed; unplaced still counts pages; `shootDayCount`/`unscheduledSceneCount`; no `?`). **The "Editing:" design pick is a per-user pref** (roadmap 233, `useActiveDesignId`) — contents are project state; the designer never dispatches `SET_ACTIVE_REPORT`. There is NO generic sum/count attribute on blocks — check the field registry before building aggregation. Day grid blocks (`callTimes`/`crewTable`, items 111/112) share `lib/reportGrids.ts` + `ReportGridBlock`/`InteractiveGridBlock` — never fork the table recipe. **The Call Sheet editor is this SAME editor in zone mode** (roadmap 212): `ReportDesigner zone={{…}}` + `zone.renderPage`; never add a second zone designer.

## Roadmap Work
- **One agent per item** — default: current branch, this tree. When several items are in flight the user may hand you a worktree ("another agent is working rn"): load the `parallel-work` skill (worktree setup, merge conflict recipes, ff-only into `main`, the flake-triage ladder). Just ask and the agent works until the item is done.
- **Audit backlog** — "do the next audit item" = 274+ in the audit block.
- Read `AGENTS.md` + domain docs FIRST, implement with focused commits, ask blocking questions via question tool, then **self-review** against canonical models, check for duplication/monoliths and verify per rule 7.
- Then it **updates the docs itself**: loads `write-agent-docs` + `manage-roadmap`, applies the needed `docs/*.md`/AGENTS.md updates, and **closes the roadmap item** — roadmap commits end their subject with `(RM-<id>)` (`manage-roadmap`).

## Requests & Triage (new asks → roadmap)
- **All feature asks funnel into `docs/ROADMAP.md` — no orphan features.** Before work from a user ask (or new item id), dedupe search in order: live `docs/ROADMAP.md` → `docs/ROADMAP-ARCHIVE.md` (completed index) → AGENTS.md + `docs/*.md` → `git log --oneline --grep=<term>` → source code.
- Outcome: **open** → tell the user and run/merge into it (never duplicate); **in-progress** → never parallel; **done** → pointer answer (AGENTS.md/doc section + code path), no new work; overlaps **several** → merge into ONE item; nothing → new numbered item.
- Items that relate to each other carry a `Relations:` line (`depends on` / `merges` / `supersedes` / `blocked by`) so future workers see the graph without re-reading the archive.
- **Doc budgets**: `AGENTS.md` is the always-loaded hub — keep it lean (≤200 lines / 36 KB, enforced by `scripts/check-doc-budget.mjs`); move detail into a `docs/*.md` manual with a summary + MUST-NOT invariants (`write-agent-docs` skill). Per-feature docs ≤ ~200-400 lines; the roadmap archive is index-only. Opt-in pre-commit gate: `npm run hooks:install`.
- **Roadmap hygiene** (load the `manage-roadmap` skill): the live `docs/ROADMAP.md` holds OPEN items only; completed items are one-line rows in `docs/ROADMAP-ARCHIVE.md` (git history). Ids are stable, never reused. `npm run lint` fails if a `[x]` item is left live or an archive id is duplicated. **Parked items are never recommendations** — surface one only when the user names it (`manage-roadmap` §Queries).
