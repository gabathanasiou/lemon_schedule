# Lemon Schedule: product and engineering review

12 December 2026 · v0.6.16 · local `main` at `9d3f447d`, two commits ahead of `origin/main`

**Keep building on this architecture.** The scheduling model, editing history and shared calculations give Lemon a sound foundation. Most changes can stay local to one feature. The difficult changes are the ones that cross storage modes, screen sizes or runtime boundaries. Those are also where I found the most consequential problems.

**My release judgment:** suitable for continued development and supervised trials. Before a crew depends on Lemon as its only schedule, fix the local reload loss and make call times readable on phones. Before promising shared project recovery, demonstrate a restore. I would spend the next maintenance cycle on those outcomes rather than a rewrite or a new visual system.

## Scorecard

These are engineering judgments, not certification scores. **Strong** means the design held up in the sample. **Mixed** means it works well in one context but needs care in another. **Needs work** means a reproduced issue or missing evidence affects a core task.

| Area | Judgment | Deciding evidence |
|---|---|---|
| Domain model and structure | Strong | A single schedule order, shared day calculations, separate budget and cost models, common reducer for client and rooms |
| Maintainability | Mixed | Frequent edits concentrate in large files. A browser type dependency breaks the worker check. |
| Product and workflow fit | Strong for experienced desktop users | Scene identity and strip colors carry between planning views. Budget creation starts with real schedule counts. |
| Data durability | Needs work | An accepted scene edit disappeared on immediate browser reload. |
| Services | Mixed | Explicit write ownership and retries, but a weaker fallback conflict policy and insufficient evidence of recovery |
| Visual design | Strong on desktop, mixed on phone | Clear day hierarchy and consistent controls. Critical time and scene information clips at 390 px. |
| Accessibility | Needs work | Repeated unnamed fields, nested controls, small targets and low contrast |
| Documentation | Strong reference, mixed onboarding | Good explanations of invariants. Setup and test claims disagree with executable configuration. |
| Delivery workflow | Mixed | Fast unit feedback and thoughtful browser testing. The standard checks miss a failing service boundary. |

## 1. What can go wrong for a crew

### High: reloading can discard a committed local edit

**Reproduced in the production preview.** I opened an isolated copy of the fixture, dispatched `UPDATE_SCENE` through the app's debug bridge, and read the new description back from the active project. I reloaded immediately. The new text was gone. I repeated the edit, waited 1.1 seconds and reloaded. That edit survived. Both trials used the same browser storage without reseeding on reload. This isolates persistence from typing, blur and field validation.

`src/store/provider.tsx:858–864,1009–1037` schedules the local write after 500 ms. The app's own Close Project command flushes first (`:1511–1520`), but browser reload bypasses it. A separate risk: the flush catches failure and returns no success result (`:1151–1161`). The caller still closes. The header checks *previously known* errors before the flush (`src/components/AppHeader.tsx:200–211`). I did not simulate a full disk.

**Fix first.** Give local writes one owner with a dirty revision and an explicit success result. Flush pending local work on page hide or visibility loss where possible. Keep the project open if an explicit close fails. Offer an export of the current in-memory copy. For abrupt termination, measure the cost of a small durable edit journal before relying on lifecycle events alone.

**Acceptance:** a committed description survives immediate reload and project switching. A forced write failure leaves the user with the edited scene, a persistent explanation and a working export. Test these with a real field commit as well as the store. Preserve the rule that local flushes never write cloud projects.

### High for on-set use: the phone hides the time people need

At 390 × 844 in touch Chromium, the app sensibly opened Schedule with fewer tabs and no page-wide horizontal overflow. The Day 1 and Day 2 call times showed `0… CALL` where desktop showed `08:00`. Several scene rows showed “Scene” without the number, and the floating controls covered part of the rightmost notes. A crew member can see the day, yet still has to guess when or where to report.

Start at `src/components/ribbon/SortableRowDaybreak.tsx:219–238,303–312` and the scene layout in `src/components/SortableRibbon.tsx`. Reserve space for time and scene number before optional labels. Move secondary detail to an expanded row. Test 320, 390 and 430 CSS px, larger text, a three-digit scene with a suffix, and a real iPhone. This is a task failure in emulation, not a claim about every device.

### High for shared work: define what a successful save guarantees

| Path | What works | Remaining concern |
|---|---|---|
| Local | Compressed project storage, legacy reads, explicit close flush | Reload window above. Non-quota save exceptions only log at `src/store/provider.tsx:1013–1020`. |
| Google Drive | Encoded text uploads, bounded retries, recreation on missing file (`src/lib/googleDriveStorage.ts:118–139`) | PATCH replaces the document. Verify that two tabs and a recreated file cannot leave the user editing an unexpected copy. |
| Supabase without a room | First write checks the expected revision | `src/lib/supabase/onlineProjects.ts:115–129` fetches only the new revision and retries the old payload. A second writer can overwrite the first writer's changes. |
| Realtime room | Shared reducer, revisioned actions, snapshots and one writer even during disconnect (`workers/rooms/src/room.ts:1–30`, `src/store/provider.tsx:884–896`) | Client and worker releases must understand the same actions. Rehearse reconnect and mixed versions. Room history alone does not establish recovery after deletion. |

The Supabase finding is a **code-path risk**, not a reproduced cloud incident. It applies when no room transport owns the project. For example, one editor changes a call time while another edits a note on an older copy. The retry can save the note with the old time. Preserve both copies on conflict and require review or a verified merge. Test with two independent clients and rooms disabled.

For operations, the repository still lists restore testing and failure alerts as open work (`docs/ROADMAP.md:854–873,899–906`). I could not verify live backup settings or alert delivery. Define acceptable lost work and recovery time with the owner. Restore a disposable project, verify scene order, membership and the latest acknowledged edit, and record elapsed time. Confirm which copy wins when room history and the restored database differ. Send a simulated failed-save alert to the person expected to respond.

## 2. Where maintenance costs accumulate

The strongest design choice is keeping production facts out of the screens. `src/lib/daybreakUtils.ts:133` calculates sections and dates. `src/lib/dayMeta.ts:44` reads the day's properties. Budget, cost reporting and overtime each have a calculation entry point (`src/lib/budget/calc.ts:236`, `costReport.ts:163`, `overtime.ts:289`). A change to the meaning of a shooting day has a place to live. Keep those boundaries.

I counted **732 tracked TypeScript/TSX files and 139,072 physical lines under `src/`**, including tests, comments and blanks. **30 files reach 700 lines**, the project's own review threshold. Size alone is a poor reason to split a file. The better signal is how often people have to reopen it for unrelated work.

| File | Lines | Touches in last 200 commits affecting `src/` | First useful boundary |
|---|---:|---:|---|
| `src/components/reports/blockControls.tsx` | 1,840 | 18 | Separate content, styles and outline at the existing exports on lines 798, 1489 and 1673. |
| `src/App.tsx` | 1,632 | 18 | Separate history and pop-out coordination. Keep one navigation command. |
| `src/components/BreakdownTabGlide.tsx` | 1,489 | 17 | Isolate grid event translation from scene edits. Keep shared edit guards. |
| `src/lib/reportData.ts` | 1,804 | 15 | Keep one resolver API. Move collection-specific work behind it as that area changes. |

**Start with `src/store/provider.tsx` (1,706 lines)** because the observed save failure gives the refactor a measurable purpose. Autosave, retry, manual retry and immediate flush follow separate paths (`:496`, `:858`, `:1151`, `:1526`). Extract local persistence first. Capture current behavior before changing cloud ownership. Avoid a broad state-management migration.

**The worker check fails today.** `npx tsc -p workers/rooms/tsconfig.json --noEmit` produced six errors in `src/lib/places.ts:110,128,130,152,181,209`. Five concern `unknown` response data and one concerns Vite's `import.meta.env`. TypeScript's `--explainFiles` traces `room.ts → reducer.ts → locations.ts → places.ts`. The last link is a type-only import of `PickedLocation`. This proves a type-check boundary problem, not that the worker runs the browser location client. Move the shared type into a runtime-neutral module and check both targets. Root `tsconfig.json:33` excludes workers and edge functions.

**Type safety:** the root config does not enable strict null checking. A diagnostic run with `--strictNullChecks` reported 225 errors across the root project, including tests. That is a migration estimate, not 225 known defects. Start with persistence and calculation modules. Check omitted fields and empty results before widening the rule.

**Startup:** Vite produced a 4,182.93 kB main JavaScript chunk (1,221.20 kB gzip). `src/App.tsx:11–38` imports many major screens eagerly. Measure cold open to first editable scene on a midrange phone, then try loading an infrequent designer on demand. Compare first-open and first-tab timings. Keep the intentional grid preload until measurements justify changing it. Bundle size alone says nothing conclusive about field performance.

## 3. Interface and usability

**What to keep.** The black header, selected tab and second toolbar distinguish “where I am” from “what I can do.” On the sample schedule, the dark day header, colored scene strips, brown breaks and white totals make the sequence easy to scan. Calendar preserves the visual vocabulary. Budget's Blank, Feature and From schedule options explain the consequences of starting each way (`src/components/budget/BudgetEmptyState.tsx:29`). Use that same approach when introducing unfamiliar workflows.

**What to change.** The desktop project opened in “Glide Breakdown.” Glide names the implementation. “Scene table” better predicts what the user will see next to “Sheet” and “Script.” The name appears in both `src/lib/appNav.ts:56` and `src/components/BreakdownTab.tsx:51,70`. Keep one display label. On Schedule, give the flag count a visible “Violations” label when space permits. For failed saves, replace the tooltip-only storage warning (`src/components/SaveIndicator.tsx:241–254`) with an announced, persistent status and recovery action.

### Accessibility evidence

axe-core 4.14.1, WCAG A/AA tags through 2.2, Chromium at 1366 × 820, default sample state. Counts refer to flagged DOM nodes per rule. One shared component can create hundreds of instances. They are neither unique defects nor a compliance percentage.

| Screen | Automated findings |
|---|---|
| Project Manager / Glide Breakdown | No flagged rules in the sampled states. Canvas cell usability still needs manual testing. |
| Schedule | 260 labels, 218 nested interactive controls, 24 contrast, 20 target size, 1 visible-label/name mismatch |
| Calendar | 25 contrast, 77 target size |
| Budget start | 2 contrast |

Review these shared paths first:

- `src/components/SortableRibbon.tsx:551,827`: the sortable wrapper receives button semantics around form controls. Give dragging a separate named handle. Name editable fields with scene and column context. Render read-only values as text where practical. Check keyboard operation and name/role/value (WCAG 2.1.1, 4.1.2).
- `src/components/schedule/ScheduleToolbar.tsx:209–212`: the accessible name “View All Violations” omits the displayed count. Expose “30 Violations” for that sample and update it dynamically (2.5.3).
- `src/components/CalendarTab.tsx:1000`: the 12 px Calendar label used `#a1a1aa` on white, about 2.56:1 against a 4.5:1 normal-text minimum (1.4.3). Test the shared faint text token on every project theme.
- `src/components/DurationKeypad.tsx:234`, `src/components/calendar/SceneCard.tsx:75`: check hit areas and spacing against the 24 CSS px target criterion and its exceptions (2.5.8). Preserve compact strips by providing larger equivalent controls where needed.

**Manual acceptance pass:** 1. Open a project using only the keyboard. 2. Locate a scene and change its duration. 3. Move it to another day without dragging. 4. Confirm a screen reader announces the scene, field, new day and save result. 5. Repeat the call-time lookup at 200% zoom and on a phone. Record where focus goes after each edit. These checks are still outstanding.

## 4. Documentation and delivery

The domain manuals explain why fragile rules exist. `docs/STORE-AND-SYNC.md`, `docs/SCHEDULING-STRIPBOARD-DAYBREAKS.md` and `docs/TESTING.md` are valuable starting points. The testing guide distinguishes visible polish from silent data failures and provides a baseline procedure for flaky failures. The fixture and debug bridge made the reload experiment practical.

`npm run lint` passed with three non-blocking manual-size warnings (`API.md`, `COLLABORATION.md`, `REPORTS-DESIGNER.md`). The always-loaded `AGENTS.md` has only 15 bytes left under its 36,000-byte cap. Move examples and historical context into the relevant manuals before adding more rules. The browser suite also sits at its 72-spec file cap, with zero orphaned specs. Extend existing persistence coverage first.

The entry points drift faster than the manuals:

| Claim | Evidence and correction |
|---|---|
| `README.md:18` says CI builds on Node 20 and there is no backend. | `.github/workflows/deploy.yml:26–33` uses Node 24 with npm 11 for lockfile compatibility. Document that tested toolchain and distinguish local use from optional hosted services. |
| `README.md:143` says 280 tests in 70 specs. | Default Playwright discovery returned 307 tests in 71 files. Link to the list command instead of freezing a count. |
| `docs/STORE-AND-SYNC.md:18` says 59 action types. | `src/store/reducer.ts:314` lists 133 uppercase action names. Refer to the registry and check agreement with the union automatically. |

Give new contributors a short path: install with the tested Node version, run a local fixture, trace one scene change through the reducer and persistence, then find the relevant manual. Give production users a separate one-page guide to local, Drive and shared saves, backup export and recovery. A crew member should not need to read a store manual to understand where yesterday's work lives.

**Workflow judgment:** the local process is well designed for a single owner. The Pages workflow installs and builds on pushes to `main`; it does not run the test suite. Root lint type-checks the app, checks repository rules and runs ESLint on the browser tests (`package.json:12`). The separate worker failure shows why the scope of each check matters. Record the exact commit and results for app, worker and relevant room probes when shipping shared changes. Include compatible worker/client versions and rollback order. Keep the fast unit suite and reserve browser tests for failures a visual check would miss.

## 5. Dead code, dependencies and duplication

**There is removable code, mostly leftovers from earlier interfaces.** The biggest cost is that a maintainer can fix an old component and see no change in the product. These findings do not explain the main bundle size. Unreachable components may already be absent from production.

### Five likely retired modules

I traced imports across tracked `src/` TypeScript files using TypeScript's `preProcessFile`, then checked names and paths in source, tests, tools and build configuration. These five files total **730 lines** by `wc -l`. I found no executable consumer. They are high-confidence cleanup candidates, pending a clean build and relevant behavior checks after removal.

| Candidate | Lines | Check before removal |
|---|---:|---|
| `src/components/CastTab.tsx:16` | 276 | Breakdown mounts `ElementManager` at `src/components/BreakdownTab.tsx:114`. Verify adding, renaming and renumbering cast there. This old screen is the only source import of `react-spreadsheet`. |
| `src/components/DropdownPanel.tsx:52` | 194 | Its name survives in comments. Verify outside-click and touch dismissal in the current menu components. |
| `src/components/RibbonEditor.tsx:33` | 122 | Verify editing and saving a ribbon in the current designer. |
| `src/components/RibbonPreview.tsx:10` | 103 | Verify preview, schedule and print still agree on a custom ribbon. |
| `src/lib/useDayClipboard.ts:27` | 35 | Verify day copy/paste in Schedule and Calendar, including undo. |

All five have paths in `scripts/smart-test.mjs:180,196–197,242,314`. These select tests, not runtime code. Run those checks explicitly before retiring the mappings. The DEV modal lab reads source as raw strings (`src/lab/modals/capabilities.ts:65–69`), which can make an unused component look reachable to a scanner. Conversely, `src/lib/pdf/pdfWorker.ts` has no ordinary importer but **is live** via `new Worker(new URL(...))` in `src/lib/pdf/exportReport.ts:42`.

### Unused declarations and packages

`npx tsc --noEmit --noUnusedLocals --noUnusedParameters` reported **448 diagnostics across 178 files under `src/`**. Classifying each location by its enclosing TypeScript declaration gave 302 import diagnostics, 84 variable diagnostics, 60 parameter diagnostics and 2 function diagnostics. A diagnostic can cover an entire import. This is not a count of removable functions.

- **Start with imports.** `src/components/RibbonTab.tsx` accounts for 57 diagnostics and `src/App.tsx` for 34. Examples: obsolete toolbar imports at `src/App.tsx:44–49` and unused icons at `src/components/RibbonTab.tsx:20–23`. Preserve any required module side effects.
- **Then inspect unused state and callbacks.** Both halves of `betweenDrop` at `RibbonTab.tsx:112` and the local `insertColumnAt` callback at `:265–278` are unused. The similarly named report editor function is live. `cellDrag` is unread, but its setter is passed down at `:786`. Verify drag behavior before removing that state.
- **Dependency candidates:** Knip flagged `motion`, `uuid` and `zustand` (`package.json:65,75,77`). I found no package imports in tracked application/tool code and no other package declaring them as a dependency or peer in the lockfile. Check `@types/uuid` alongside `uuid`, and `react-spreadsheet` only after removing `CastTab`. Validate a clean install, production build and app checks before merging.
- **Keep required peers.** The UI kit declares Tiptap, Radix and Floating UI peers. Glide depends on packages such as Lodash and Marked. A missing direct app import does not make those expendable.

**Why I did not use Knip's raw totals:** the default report includes dedicated Playwright configs and vendored files. It also flags exported names used locally (`summaryLabel` at `DateField.tsx:49,104`) or through a default export (`DelegatedTooltip` in `ReportDesigner.tsx:47,1024`). Removing an unnecessary `export` and deleting the implementation are different decisions.

### Duplication

`jscpd src --min-lines 15 --min-tokens 120` found **34 matches, 714 duplicated lines (0.51%)** across 669 scanned files. This narrow scan suggests modest literal duplication. It cannot detect independently written versions of the same business rule.

The best extraction is the pointer-distance and area tie-break logic at `src/components/CalendarTab.tsx:233–251` and `src/components/ScheduleTab.tsx:549–568`. Share ranking and fallback, keep each view's target filters local, and check a drop near two overlapping targets. A second candidate is print dialog setup (`src/components/print/DoodDialog.tsx:223` and `ElementBreakdownDialog.tsx:84`). Leave repeated test setup alone when it makes each example easier to understand.

**Cleanup order:** remove unused imports in focused batches, retire disconnected modules with their stale mappings, then remove verified dependencies in a separate change. Track new unused declarations against the baseline rather than blocking unrelated work on all 448. No code or packages were removed during this review.

## 6. Recommended sequence

| Order | Outcome | Evidence to close |
|---|---|---|
| 1 | Protect local work | Immediate reload, forced write failure and project switch all preserve the edit or provide a recoverable copy. |
| 2 | Make the schedule readable and operable | Full time and scene number on phone. Keyboard and screen-reader task pass. Repeat the same axe scan. |
| 3 | Restore confidence in service changes | Worker type-check passes. Two-writer conflict test preserves both edits. Restore and alert drills have dated results. |
| 4 | Reduce maintenance cost during normal work | Correct setup docs, extract one frequently changed responsibility at a time, compare cold-start measurements before and after splitting. |

## Scope and benchmarks

This is a sampled review of the local checkout. I inspected code, commit frequency, documentation and workflows, built the production app, ran the unit suite (**1,167 passed in 114 files**), listed browser tests, and exercised the committed fixture in isolated headless Chromium. I reviewed screenshots of Breakdown, Schedule, Calendar, Budget and the phone schedule. I did not run the full browser suite, use real assistive technology, interview crew, connect to live cloud projects, verify deployed settings or measure production uptime. No conclusion here certifies accessibility or service availability.

Criteria: [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) for modularity, changeability, testability and recoverability; [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) for interface checks; [Nielsen's usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) for feedback, recognition and error recovery; [Google SRE monitoring guidance](https://sre.google/sre-book/monitoring-distributed-systems/) for actionable service signals; [Diátaxis](https://diataxis.fr/) for the distinction between tutorials, procedures, reference and explanation. Priorities are my judgment about disruption to a working production.
