# Daily Production Report — Waves 0–2 verified (RM-361)

**Status: read this before touching Daily Report code.** Waves 0–2 (including
called resources) are verified and committed locally. Roadmap 361 stays
**open** for Waves 3–6. The authoritative plan is
`plans/daily-production-report.md`; unresolved owner decisions in §1/§10
(confirmation/correction, financial visibility, pay/meal/default terms, scene
progress) are **not** encoded here. This manual records what the code does and
does not do; verification counts at the end are confirmed runs only.

## History, inherited and removed work

- **Wave 0 (committed, 91eb351c):** entry-only Daily Report surface, explicit
  Start gate + immutable baseline, sparse Draft actuals with per-field
  inheritance/reset, one edit/undo path, starter print template.
- **Wave 1 (verified, local commit):** durable production-day identity, clone
  protections, guarded Start/actual/regenerate actions, report history lookup,
  read-only captured snapshots, regeneration Keep/Fresh, retained "No longer
  scheduled" crew, two Modals Studio entries.
- **Waves 2a + 2b (verified, local commit):** Wave
  2a factual break details, neutral rest card, relative clock parity, shared
  timing-cell icons/tints/tooltips, grid flash waves and department band; Wave
  2b factual called resources (tracking setting, planned-stage snapshot,
  sparse actuals, strict action, regeneration retention, resources UI).
- **Superseded / removed:** Wave 0's governing-row + source-date match is no
  longer sole identity — anchored reports match by durable `productionDayId`;
  row + date stays the legacy fallback (and reducer duplicate-start check). No
  user-facing Wave 0 feature was removed; legacy `daybreakMeta.overtime`, its
  Overtime card/posting and `OvertimeSection` are **unchanged** — nothing was
  migrated, imported or cut over. The roadmap 361 historical sketch (Crew-card
  OT lens / no posting) is superseded, not implemented by Waves 0–2b.

## What works (Waves 0, 1, 2a and 2b)

- **Entry-only surface** at **Production → Days → Daily Report**
  (`#/production/days/report`), beside Manager / Call Sheet inside the Day
  Manager workspace; no new tab/designer/layout switch, Call Sheet separate
  (142 parked). Day Manager empty state offers History when no live days exist.
- **Unstarted-day empty state:** mostly blank canvas with restrained centered
  day/date and `No daily report yet`; no plan preview card, badges, counts,
  grids, facts, planned rows or fake totals. Day navigation and History stay
  available in the header; `Start daily report` is a primary action centered at
  the bottom and visible without scrolling. Locked users see the same empty
  canvas with Start disabled (same UI gate for offline read-only and viewer
  `!canEdit`; only offline read-only is browser-tested — see Lock and
  permissions). Only a started Draft decodes the captured baseline
  (`dayView`/`dayMeta`/`dayCrew`/`callTimes`) into summary/crew/resources/
  turnaround/cast sections.
- **Explicit Start gate** (kit Modal): plain confirmation `Start a draft for
  <day/date>?` explaining that Start saves current calls, people, resources and
  scenes, later schedule changes won't update this report automatically, and
  actuals start blank. Cancel writes/queues nothing. Start recomputes the
  signature; a plan change while open shows a stale notice and asks again. The
  reducer rechecks the actor-captured snapshot against the live folded project,
  rejects stale or duplicate starts, appends one Draft and anchors durable day
  identity in one atomic action (one undo entry).
- **History lookup** (`ReportHistoryModal`): searches saved reports (including
  removed days) and earlier revisions; selecting opens the captured snapshot
  **read-only** with Back. In captured mode Reports menu, Print/Save-as-design,
  Regenerate and history are hidden (historical print context is later). If
  the live report/day disappears, the page falls back to history/empty state.
- **Plan changed → Review changes / Regenerate daily report…** (Reports menu,
  never automatic): compares saved baseline with live day in
  `RegenerateReportModal`; opening/Cancel writes nothing. Source check shows
  saved vs current day/date/schedule/calendar; moved/ambiguous days require
  explicit verification. Groups **Updated / Added / Removed / Needs review**
  (old → new + outcome); any report/live change while open blocks apply,
  resets confirmations and requires re-review.
  - **Keep recorded values** (default): fresh revision, refreshed source +
    baseline; recorded day/department/assignment/resource facts carry onto
    matching stable identities, never turning revised planned times into
    actuals or transferring a removed/replaced person's hours.
  - **Start fresh**: current plan, blank actuals; explicit checkbox after
    showing how many entries are set aside; prior revision stays in history.
    **Removed crew with recorded work** stay visible under **No longer
    scheduled**, distinct stable key, counted once (unrecorded drop). Apply is
    one undoable revision on the **same report** (`revision + 1`, flat
    `history`, original `id`/`createdAt`/`productionDayId`).
- **Draft actuals** (sparse, project-level): actual general call, wrap, lunch
  (`As planned / 30m / 45m / 1h / Missed` or typed duration), on-duty span;
  crew lens with department wrap/meal overrides and per-assignment
  Start/Finish/Break/On duty; plus Wave 2b called-resource facts
  (status/stage/released/note/variance). Inheritance per field (start defaults
  to captured planned call; wrap/lunch inherit assignment → department → day);
  clearing restores parent; overriding lunch never pins wrap. Time cells share
  trailing source/status icons with icon-only tooltips (no text suffix/amber
  `Exception`; blank muted `Not reported`, no icon); **Break facts** open from
  row info lane / right-click menu.
- **One synchronous edit/undo path**: `SET_DAILY_REPORT_ACTUAL` (resource facts:
  `SET_DAILY_REPORT_RESOURCE_ACTUAL`) patches only the targeted scope/field and
  returns same state on invalid/no-op/stale writes (no empty undo entry);
  participates in undo/redo, local save, project export and debug bridge.
- **Starter print path**: header `Reports ▾` lists the transient **Daily
  Production Report** template (landscape draft/rev, planned vs actual
  day/meals, crew table, notes) plus saved daily-report designs. `Print` opens
  `ReportPrintDialog`; `Save as design…` uses shared save hook; Call Sheet
  untouched.

## Wave 2a — break facts, turnaround facts and timing-cell parity

- **Break facts (`BreakFactsModal`, Modals Studio `daily-report-break-facts`):**
  inline Break stays the fast path; modal expands `DailyReportMealActual` with
  Actual start/end (absolute or relative ± anchored to planned lunch, else
  row/day call; stored absolute `HH:MM`), interrupted + minutes, up to 20
  additional breaks (label, minutes, start, end, note), Reason, optional Note.
  Save uses one `SET_DAILY_REPORT_ACTUAL` (`lunch`, `expectedRevision`);
  Cancel/Escape writes nothing; `Clear break`/`Restore inherited` clear the
  row's own meal; changed meals elsewhere freeze a draft behind Reload latest;
  locked/read-only is view-only; inline outcome edits keep details/note. **No
  worked hours, unpaid deduction, pay, OT, penalties or thresholds.**
- **Factual turnaround rest (`DailyReportTurnaroundCard` /
  `dailyReportTurnaround.ts`):** read-only Draft card compares each crew
  person's latest reported wrap to their earliest planned call on a strictly
  later live day by stable `personId` across roles/dates; duplicate roles
  collapse per person, retained removed crew included, report's own live day
  excluded by canonical identity. Production timezone (browser/UTC fallback)
  uses real DST offsets; cells show `Xh Ym`, `Not reported`, `Unknown`
  (malformed/ambiguous/no later call) or `No later call`; unavailable without
  live `days`. **No minimum-rest threshold, shortfall, warning, penalty, pay
  or OT**; later-day edits only recalculate this live projection.
- **Time-entry parity:** report grids share Day Manager's `InlineGlideTable`/
  theme, source icons/tints/tooltips, change flash (`docs/DESIGN-LANGUAGE.md`
  §Tables) and the one-table department band (`#e8edf5`, stronger label, 34px
  row; department call read-only, wrap/break editable). Clocks accept absolute
  or relative input anchored to row's planned context, store absolute
  `HH:MM`; invalid/missing anchor ignored, clearing removes override; On-duty
  stays gross call→wrap. Call Times: signed (`+2h`, `-1h`) and bare h/m
  (`2h`, `2h30`, `30m`) are relative (negative/bare = **before** next stage,
  positive = after); absolute clocks (`12.30`, `12:30`, `12:30pm`, `730`)
  absolute; final anchor measures from first-scene call. Tooltips say
  `2h before Costume`, `30m after first scene call` or `Custom value`;
  calculated stages show `1h before Arrive`, `30m after On Set` or `First
  scene call`. Editing seed/display, inheritance, reset and undo unchanged.

## Wave 2b — called resources (factual only)

- **Roster & snapshot (`src/lib/dailyReportResources.ts`):** tracked non-cast/
  background categories on the live day via category-qualified roster from
  `day.elements` (scene + extras deduped, custom categories included,
  stage-less entries preserved with `plannedStages: {}`); cast/background
  excluded. Planned stages snapshot at Start from configured category chain
  (element first-scene call, else day call, day element overrides). Stable key
  = `resourceKey(category, key)` = `JSON.stringify([category, key])`.
- **Tracking setting (`CallTimeSettings.resourceTracking`):** optional
  `Record<category, boolean>` in `productionInfo.callTimes`; default tracks
  every category except `cast`/`backgroundActors`, explicit override wins,
  custom categories included. Call Times → Categories has per-category "Track
  on Daily Report" (stage-less trackable categories too; cast/background fixed
  "Not tracked"); no per-day tracking override is built.
- **Schema (`src/types.ts`, additive/optional):**
  `DailyReportBaseline.resources` (`DailyReportBaselineResource`: category,
  key, name, optional boardId/added, `plannedStages`), sparse
  `DailyReportActuals.resources` keyed by `resourceKey`,
  `DailyReportActuals.removedResources` (`DailyReportRemovedResource`).
  `DailyReportResourceActual`: optional `status` (`used | unused | noShow`),
  absolute `HH:MM` `stages`/`released`, `note` (trimmed, 500 chars). Legacy
  reports without resources stay readable.
- **Store action (`SET_DAILY_REPORT_RESOURCE_ACTUAL`):** `{ reportId,
  expectedRevision?, resourceKey, field: 'status' | 'stage' | 'released' |
  'note', stageKey?, value: string | null }`. Strict guards: explicit `value`
  required (missing/non-string rejected, never a clear), revision check,
  baseline-resource only (removed/unknown read-only), stage writes need a
  captured planned stage key, invalid values rejected, same-value or absent
  clear returns exact untouched state (no undo entry). In `Action` +
  `ACTION_TYPES` and MCP schema (138 actions).
- **Regeneration:** compare emits resource rows (add/remove/name/stage) only
  when both baselines carry `resources`, de-duplicated from element rows. Keep
  remaps facts onto still-planned keys and retains removed facts once as
  deterministic `removedResources` read-only metadata (reappearing returns to
  `resources`); fresh clears both; removed resources count as recorded work.
- **UI (`DailyReportResourcesSection.tsx` on `DailyReportPage`
  preview/draft/history):** one shared `InlineGlideTable` per tracked category
  with time-entry parity (anchors: captured planned stage / last planned stage
  / general call; invalid/missing ignored); status Used/Unused/No-show; blank
  muted `Not reported`; override cells share trailing violet custom icon +
  `Custom value` tooltip, planned baseline plain; variance is neutral signed
  delta (`0m`, `+…`, `-…`, or `Not reported`). Locked/captured reports
  read-only; removed resources render read-only under `No longer scheduled`.
  **No pay, OT, rental, surcharge or delay causality.** Worker-safe pure
  helpers live in `src/lib/timeUtils.ts` + `src/lib/ids.ts` (React-free,
  re-exported by `utils.ts`) keeping the room worker module graph pure.

## Identity, ownership and clone protections

- **Stored identity:** optional `DayMeta.productionDayId` on the governing
  DAYBREAK row (pinned for Day 1), plus `report.source.productionDayId`; Start
  anchors the live row lazily with the actor-generated report id.
- **Travels with the day:** calendar rotations/swaps (`daybreakMeta` exchanged
  with day content, pinned included), date changes and undo/redo carry it.
  Deleting a day removes it from live days but not saved reports/history.
- **Survives edits:** `UPDATE_ROW` preserves the anchor via
  `preserveDayMetaProductionDayId`; `patchDayMeta` never writes it;
  `isEmptyDayMeta` treats id-only anchor as real data (warn before delete).
  `dailyReportIdentity.ts`/`dayMeta.ts` are the only writers/strippers.
- **Matching:** anchored reports match only the same durable id (date/row/label
  changes don't break it; a new unanchored day doesn't inherit one). Unanchored
  legacy reports keep governing-row + date (then date + label) fallback.
  Report-day projections (`reportData.ts`) carry `productionDayId` incl. Day 1;
  lookup uses it when supplied and keeps legacy fallback.
- **Clone protections:** `NEW_VERSION` (`cloneFromId`) strips
  `productionDayId` from cloned rows; duplicating a DAYBREAK row strips it;
  Copy-from-day patches via `patchDayMeta` so target keeps its own anchor.
  **Any new duplicate/clone path MUST strip via
  `stripProductionDayIdsFromRows`** — a copied planning row must never host a
  second live day with the same durable identity. Two roles held by one person
  stay separate assignments keyed by baseline `slotId`.

## Store actions and revision lineage

IDs and timestamps are supplied by the actor; the reducer never calls
`Date.now()`/`generateUUID()`. All four actions are in the `Action` union and
`ACTION_TYPES`, and mirrored in `tools/mcp/action-schema.json` (138 actions):

- `START_DAILY_REPORT`: `{ report }`. Rejects duplicate identity (durable
  `productionDayId`, legacy id or governing-row + date), rejects when the
  snapshot no longer matches the live folded project (active schedule/calendar,
  governing row, date, label, section index, baseline), then appends Draft and
  attaches the anchor atomically (one undo entry).
- `SET_DAILY_REPORT_ACTUAL`: `{ reportId, scope, targetId, field, value,
  expectedRevision? }`. `expectedRevision` rejects a write from before a
  regeneration revision bump. Note: ordinary actual edits do **not** bump
  `revision`, so two peers editing different fields are ordered,
  scope-patched and not per-field conflict-detected; regenerations compare the
  whole report.
- `SET_DAILY_REPORT_RESOURCE_ACTUAL`: `{ reportId, resourceKey, field, value,
  stageKey?, expectedRevision? }`. Patches one sparse resource fact on a
  baseline resource; see Wave 2b for strict guards/no-op refusal.
- `REGENERATE_DAILY_REPORT`: `{ reportId, expectedReport, current, mode:
  'keep' | 'fresh' }`. Rejects if the stored report (ignoring `history`)
  differs from `expectedReport`, durable day ids disagree, `current` no longer
  matches the live project, or on no-op. `regenerateDailyReport` keeps
  id/status/createdAt, increments `revision`, refreshes `source` + pristine
  `baseline`, appends previous revision (no nested history) to flat `history`,
  and applies keep remapping or clears actuals for fresh.

**Removed crew/resource retention:** keep mode rewrites recorded crew actuals
for people no longer present (or replaced/ambiguous) under
`removed:<slotId>:<personId>` and marks the retained row `noCall` with a
"No longer scheduled" note (`removedReportCrew` reconstructs rows from flat
history). Removed resources retain facts as `removedResources` metadata +
actual (see Wave 2b). Baselines themselves are never polluted.

## Data model (`src/types.ts`)

- `Project.dailyReports?: DailyReport[]` — optional, no storage migration.
  `DailyReport`: `id`, `status: 'draft'`, `revision`, actor `createdAt`,
  `source` (+ optional `productionDayId`), immutable `baseline`, sparse
  `actuals`, optional flat `history` (prior snapshots, never nested).
- `baseline`: day label/date/chrono day, general call, planned wrap, first
  call, planned lunch (label/time/minutes), breaks, crew assignments (stable
  `slotId`, person, role label/key, department, planned call, note), cast,
  called elements, scenes, locations, day notes, optional Wave 2b `resources`.
- `actuals`: sparse `{ day?, departments?, assignments?, resources?,
  removedResources? }`; day/department/assignment fields are `call`, `wrap`,
  `lunch`, `note` only. `DailyReportMealActual` extends
  `DailyReportBreakDetails`: optional `start`, `end`, `interrupted`,
  `interruptionMinutes`, `additionalBreaks` (`DailyReportExtraBreak`: `id`,
  `label`, `minutes`, `start`, `end`, `note`), `reason`; legacy meals load
  unchanged, normalization bounds text/labels (120/500), minutes (0–1440),
  extra breaks (max 20). `CallTimeSettings.resourceTracking` optional
  additive; Wave 2b resource types above.

## Pure modules and UI files

- `src/lib/dailyReport.ts` — baseline capture, durable-id day lookup + legacy
  fallback, plan signature, meal normalization, inheritance, overnight-safe
  span, sparse writer, report-day fields; `dailyReportIdentity.ts` + `dayMeta.ts`
  — identity read/attach/strip.
- `src/lib/dailyReportRegeneration.ts` — pure `compareDailyReport` (stable
  identity matching for crew, scenes, cast/resources, breaks; review flags;
  names never sole join key) and `regenerateDailyReport` / keep remapping /
  `removedReportCrew`.
- `src/lib/dailyReportTurnaround.ts` — pure turnaround projection.
- `src/lib/dailyReportResources.ts` — pure roster projection, tracking default,
  strict sparse normalizers, stable `resourceKey`, neutral variance helper.
- `src/lib/timeUtils.ts` + `src/lib/ids.ts` — React-free time/UUID helpers
  re-exported by `utils.ts`, worker-module-graph safe.
- `src/store/actions/dailyReport.ts` + `src/store/reducer.ts` — four cases and
  live-snapshot recheck.
- `src/lib/dailyReportTemplate.ts` — starter design/saved-design filter on print
  plumbing; `reportFields.ts` `dailyReport*`; `ReportsMenu.tsx` shared
  template-first menu with optional History/Regenerate; `useSaveReportDesign.ts`.
- `src/components/production/day/dailyReport/`: `DailyReportPage.tsx`
  (unstarted empty state/draft/history, plan-changed banner, regenerate guard),
  `DailyReportSummaryCard.tsx`, `DailyReportCrewSection.tsx`,
  `DailyReportResourcesSection.tsx`, `ReportTimesGrid.tsx`,
  `DailyReportCastResources.tsx`, `DailyReportStartModal.tsx`,
  `RegenerateReportModal.tsx`, `ReportHistoryModal.tsx`, `BreakFactsModal.tsx`,
  `DailyReportTurnaroundCard.tsx`. Modals Studio (`production`):
  `daily-report-regenerate`, `daily-report-history`,
  `daily-report-break-facts`; Call Times settings adds tracking toggles.

## Lock and permissions

`locked = readOnly || !canEdit` from `useProject()` disables Start, makes grids
read-only, makes regenerate inspectable but blocks apply, and marks Save as
design read-only. Captured History snapshots are always read-only. **Offline
read-only lock** is browser-verified (unstarted Start disabled; Draft edits/
paste open no editor and leave actuals/revision unchanged). **Online viewer
(`!canEdit`) browser behavior is not explicitly tested** — it shares the
`locked` UI gate; room-probe viewer refusals are server/worker-policy checks
only. The daily-report reducer cases perform **no permission or version-lock
check** — locking is a UI gate, not a store authorization boundary; never add
an entry point that skips `locked`.

## Stale confirmation and room deployment

- **Stale checks:** the reducer rechecks actor snapshots/revisions against the
  state it folds (local store or room worker); page/modal guards stale
  previews and resets confirmations on changes. No separate server
  revision/epoch service — correctness depends on the worker folding the same
  reducer in the same order.
- **Local room-worker probe passed (Wave 1 scope):**
  `workers/rooms/test/daily-report-room-probe.ts` ran against the real local
  Durable Object and passed **24 checks** (viewer refusals for every RM-361
  action then present; duplicate Start and stale actual/Regenerate/plan-
  snapshot/replayed Regenerate rejected with no revision bump, log row or
  broadcast; welcome snapshot + replay matched). Existing server/client room
  probes passed. Wired into `e2e-rooms/room-probes.spec.ts`. Wave 2b's new
  action has not been separately added to this probe run.
- **Production deployment still required:** `ACTION_TYPES` is bundled into the
  room worker at deploy time and unknown action types are refused. **The
  worker is NOT deployed to production for Waves 0–2** — only local code was
  probed. Until the app release and `npx wrangler deploy` in `workers/rooms`
  ship together, the production worker rejects
  `START_DAILY_REPORT`, `SET_DAILY_REPORT_ACTUAL`,
  `SET_DAILY_REPORT_RESOURCE_ACTUAL` and `REGENERATE_DAILY_REPORT` (and a
  stale worker runs the old reducer for allowed actions). Drive/cloud carry
  `dailyReports` as ordinary project data; offline recovery and retention were
  not separately assessed.

## Wave status and honest limitations (waves 0–6)

Waves follow `plans/daily-production-report.md` §10. Waves 2a and 2b are
implemented (final integrated verification pending the lead's run); Waves 3–6
are **not started**; no claims are made beyond what is listed above.

0. **Owner-approved prototype — delivered as foundation.** Level of sign-off on
   hierarchy/wording and acceptance scenarios remains a product review item;
   Wave 0 commit exists.
1. **Start gate, durable identity, baseline and regeneration — implemented
   and verified (local commit).** Keep carry covers existing actual fields
   (now also resource facts/removed resources); no attendance/progress/
   report-only additions. Department actuals key by department label, so a
   rename does not re-home values. Actual edits don't bump `revision`
   (last-writer ordered, not conflict-flagged). Status stays `draft`. Offline
   lock and Wave 1 room probe verified; online viewer untested, production
   worker deployment outstanding.
2. **Entry, time inheritance, meals, resources, flags — Waves 2a + 2b
   implemented; remainder not started.** Wave 2a: factual break details,
   neutral rest card, relative clock parity, shared icons/tooltips, flash
   waves, department band. Wave 2b: factual called resources only (no per-day
   tracking override). Not built: crew call re-anchoring when day call moves,
   cast Arrival/paid-start profiles, break eligibility/lateness/deductions,
   acknowledgements, attendance/added-on-day rows, flags/penalties, resource
   costing/surcharge or delay causality. On-duty span is gross start→finish;
   no meal deduction (pay/meal treatment unapproved) and no worked-hours/OT/
   cost figures or flags/penalties.
3. **Profiles, rates, OT engine and memo — not started.** No money/rates/
   profiles/OT/Cost Report memo changes; existing overtime engine/posting and
   legacy `daybreakMeta.overtime` stay untouched — Draft actuals are not
   payroll.
4. **Confirmation, corrections, turnaround — not started** (Wave 2a adds only
   the factual rest card). Status stays `draft`; no Confirm report, revision 1
   freeze, correction draft, minimum-rest profile or warning.
5. **Historical print context, two templates, fields, repeaters and common
   totals — not started.** Starter template prints saved day summary/actuals
   via `days` + `dailyReport*`, but crew rows still resolve from live
   `crewOfDay`; moved/vanished days don't reprint faithfully. Next seam is a
   `reportedDays` (and reported crew/cast/resource) collection bound to saved
   snapshots, then cast/resource exceptions, delays, department summaries,
   weekly selection, saved-design editing links, legacy designs/page-break/
   permission checks.
6. **Reusable Summary picker and footers — not started.** Filtered/grouped/
   multi-page totals across free cells, tokens, print and export are not built.

**Later (separate owner decisions):** scene progress and payroll reconciliation.

## Verification results (confirmed)

Confirmed final Wave 1 results (historical; not Wave 2a/2b):

- `npm run lint` exit 0; worker rooms typecheck (`npx tsc -p
  workers/rooms/tsconfig.json --noEmit`) exit 0.
- Full unit suite: **164 files / 1843 tests passed**, incl. **23 RoomClient
  tests**; Wave 0/1 coverage in `dailyReport.test.ts`,
  `dailyReportIdentity.test.ts`, `dailyReportRegeneration.test.ts`,
  `dailyReportWave1.test.ts`.
- Full Playwright: **379 passed, 16 platform-skipped, 0 failed, 0 retries**
  (quarantined Crew Glide add-row excluded per `docs/TESTING.md` /
  `docs/KNOWN-TEST-FAILURES.md` §F; runnable via `--grep @quarantine`).
- Focused **Permanent daily report** browser cases: **4 passed** (offline
  read-only lock, explicit Start/undo, regeneration Keep/Fresh with undo/
  reload, removed-day History/Back); online viewer remains untested.
- Local room-worker probe: **24 checks** passed (Wave 1 scope). Modals Studio
  (`#/lab/modals`) shows `daily-report-regenerate` and `daily-report-history`.

**Waves 2a + 2b final verification (2026-12-15, local commit):** lint exit 0
(only pre-existing doc-cap warnings); worker rooms tsc exit 0; unit **169 files
/ 1,963 tests passed**; full Playwright **376 passed, 16 platform-skipped, 3
flaky retried-pass, 0 failed** (3 workers, port 4307, Crew Glide add-row
quarantined). Logic is covered by focused unit/store tests; no separate browser
test/pass was added for the resources UI or styling.

Still outstanding: **worker deployment** (not done; only local Wave 1 worker
probed; Wave 2b action not in probe), online viewer browser coverage, owner
visual testing, Waves 3–6.
