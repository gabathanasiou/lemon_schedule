# Daily Production Report — Wave 0 prototype, Wave 1 implemented (RM-361)

**Status: read this before touching Daily Report code.** Wave 0 is committed;
Wave 1 is implemented and verified (local commit). Roadmap 361 stays **open**
for Waves 2–6. The authoritative product plan is `plans/daily-production-report.md`;
unresolved owner decisions in §1/§10 (confirmation/correction policy, financial
visibility, pay/meal/default terms, scene progress) are **not** encoded here.
This manual records what the code does and does not do; verification results
listed at the end are only the confirmed runs noted there, not a blanket claim
for every path.

## History, inherited and removed work

- **Wave 0 (committed, 91eb351c):** entry-only Daily Report surface, explicit
  Start gate + immutable baseline, sparse Draft actuals with per-field
  inheritance/reset, one edit/undo path, starter Daily Production Report print
  template. Kept unchanged by Wave 1.
- **Wave 1 (implemented and verified, local commit):** durable production-day
  identity, clone protections, guarded Start/actual/regenerate store actions,
  report history lookup, read-only captured snapshots, regeneration comparison
  with Keep recorded values / Start fresh, retained "No longer scheduled"
  crew, and Modals Studio entries for the two new modals.
- **Superseded / removed:** Wave 0's governing-row + source-date match is no
  longer the sole identity — anchored reports match by durable
  `productionDayId`; row + date remains only as the legacy fallback for Wave 0
  reports. The Wave 0 reducer duplicate-start check likewise now uses the
  durable id with the old row + date fallback. No user-facing Wave 0 feature
  was removed. Legacy `daybreakMeta.overtime`, its Overtime card/posting and
  `OvertimeSection` are **unchanged** — nothing was migrated, imported or cut
  over. The roadmap 361 historical sketch (Crew-card OT lens / no posting) is
  superseded history, not implemented by Waves 0–1.

## What works (Waves 0 + 1)

- **Entry-only surface** at **Production → Days → Daily Report**
  (`#/production/days/report`), beside Manager / Call Sheet inside the Day
  Manager day workspace. No new top-level tab, no embedded designer or layout
  switch. Call Sheet stays separate (roadmap 142 remains parked). A History
  button is also available on the Day Manager empty state when no live days
  exist.
- **Read-only plan preview** from `dayView`/`dayMeta`/`dayCrew`/`callTimes`:
  day summary, planned crew calls by department, captured cast/called elements
  and scenes. Locked users see the preview with Start disabled (same UI gate
  for read-only offline and viewer/`canEdit === false`; only the offline
  read-only path is browser-tested — see Lock and permissions).
- **Explicit Start gate** (kit Modal): shows day, date and source version names.
  Cancel writes nothing, adds no history entry and queues no write. Start
  recomputes the signature before dispatching; a plan change while the dialog
  is open shows a stale notice and asks for a second confirmation. The reducer
  then rechecks the actor-captured snapshot against the live folded project,
  rejects stale or duplicate starts, appends one Draft and anchors the durable
  day identity in the **same** atomic action (one undo entry).
- **History lookup** (`ReportHistoryModal`): searches every saved report
  (including days later removed from the schedule) plus each report's earlier
  revisions. Selecting a row opens that captured snapshot **read-only** with
  Back; in captured History mode the Reports menu, Print/Save-as-design,
  Regenerate and history button are all hidden — the captured view is a
  read-only page with no print path (historical print context remains a later
  wave). If the live report or Day Manager day disappears while open, the page
  falls back to history/empty state rather than inventing a report.
- **Plan changed → Review changes / Regenerate daily report…** (Reports menu,
  never automatic): compares the saved baseline with the current live day and
  opens `RegenerateReportModal`. Opening it makes no changes; Cancel writes
  nothing. Source check shows saved vs current day/date/schedule/calendar;
  moved/ambiguous days require an explicit verification checkbox. Changes are
  grouped **Updated / Added / Removed / Needs review** (old → new + outcome).
  Any change to the report or live snapshot while the modal is open blocks
  apply, resets confirmations and requires re-review.
  - **Keep recorded values** (default): refreshes source + baseline in a new
    draft revision; carries recorded day/department/assignment actuals onto
    matching stable identities (same assignment slot + person), never turns a
    revised planned time into an actual, and never transfers a removed/replaced
    person's hours to a new occupant.
  - **Start fresh**: current plan with blank actuals; requires an explicit
    checkbox after showing how many recorded entries will be set aside; prior
    revision remains in history for recovery.
  - **Removed crew with recorded work** stay visible in a separate **No longer
    scheduled** section in the crew report, keyed under a distinct stable key
    and counted once. Removed rows without recorded work are dropped.
  - Apply is one undoable revision on the **same report** (`revision + 1`,
    flat `history` snapshot, original `id`/`createdAt`/`productionDayId`
    preserved) — not a second production day.
- **Draft actuals** (sparse, project-level): actual general call, wrap, lunch
  (`As planned / 30m / 45m / 1h / Missed` or typed duration), on-duty span;
  crew lens with department wrap/meal overrides and per-assignment
  Start/Finish/Break/On duty. Inheritance is per field (start defaults to
  captured planned call; wrap/lunch inherit assignment → department → day);
  clearing restores the parent; overriding lunch never pins wrap. Sources are
  text (`Planned`, `Exception`, `Day`, `Dept`, `Not reported`) plus amber
  exception text, not colour alone.
- **One synchronous edit/undo path**: every edit dispatches
  `SET_DAILY_REPORT_ACTUAL`; the reducer patches only the targeted scope and
  returns the same state on invalid/no-op/stale writes (no empty undo entry).
  Participates in undo/redo, local save, project export and the debug bridge.
- **Starter print path**: Daily Report header `Reports ▾` lists the transient
  **Daily Production Report** template (landscape draft/rev, planned vs
  actual day/meals, crew table, notes) plus saved daily-report designs. `Print`
  opens the existing `ReportPrintDialog`; `Save as design…` uses the shared
  save hook. Call Sheet is untouched.

## Identity, ownership and clone protections

- **Stored identity:** optional `DayMeta.productionDayId` on the governing
  DAYBREAK row (pinned row for Day 1), plus `report.source.productionDayId`.
  Start anchors the live row lazily with the actor-generated report id.
- **Travels with the day:** because it lives in `daybreakMeta`, calendar day
  rotations/swaps (`daybreakMeta` exchanged with day content, pinned included),
  date changes and undo/redo carry it unchanged. Deleting a day removes it
  from live days but not from saved reports/history.
- **Survives ordinary edits:** `UPDATE_ROW` preserves an existing anchor via
  `preserveDayMetaProductionDayId`; `patchDayMeta` never writes
  `productionDayId`; `isEmptyDayMeta` treats an id-only anchor as real data
  (warn before deleting a day). The identity helpers in
  `src/lib/dailyReportIdentity.ts` / `src/lib/dayMeta.ts` are the only
  writers/strippers.
- **Matching:** an anchored report matches only a live day with the same
  durable id (date/row/label changes do not break it; an unanchored new day
  does not inherit a report). Unanchored legacy reports keep governing-row +
  date (then date + label) fallback. Report-day projections
  (`src/lib/reportData.ts`) carry `productionDayId` from the governing daybreak
  meta, including Day 1 (pinned daybreak); lookup uses it when supplied and
  keeps the legacy fallback for projections without it.
- **Clone protections:** new schedule versions (`NEW_VERSION` with
  `cloneFromId`) strip `productionDayId` from cloned rows; duplicating a
  DAYBREAK row strips it; Copy-from-day patches via `patchDayMeta` so the
  target keeps its own anchor and the source's is never copied. **Any new
  duplicate/clone path MUST strip via `stripProductionDayIdsFromRows`** — a
  copied planning row must never host a second live day with the same
  durable identity. Two roles held by one person stay separate assignments
  keyed by baseline `slotId`.

## Store actions and revision lineage

IDs and timestamps are supplied by the actor; the reducer never calls
`Date.now()`/`generateUUID()`. All three actions are in the `Action` union and
`ACTION_TYPES`, and mirrored in `tools/mcp/action-schema.json`:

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
- `REGENERATE_DAILY_REPORT`: `{ reportId, expectedReport, current, mode:
  'keep' | 'fresh' }`. Rejects if the stored report (ignoring `history`)
  differs from `expectedReport`, if durable day ids disagree, if `current`
  no longer matches the live folded project, or on no-op. `regenerateDailyReport`
  (`src/lib/dailyReportRegeneration.ts`) keeps the same id/status/createdAt,
  increments `revision`, refreshes `source` + pristine `baseline`, appends the
  previous revision (without nesting history) to flat `history`, and applies
  keep remapping or clears actuals for fresh.

**Removed crew retention:** keep mode rewrites recorded actuals for crew no
longer present (or replaced/ambiguous) under
`removed:<slotId>:<personId>` and marks the retained row `noCall` with a
"No longer scheduled" note; `removedReportCrew` reconstructs these rows from
the flat history snapshots. The baseline itself is never polluted.

## Data model (`src/types.ts`)

- `Project.dailyReports?: DailyReport[]` — optional; existing projects load
  unchanged, no storage migration.
- `DailyReport`: `id`, `status: 'draft'`, `revision`, actor `createdAt`,
  `source` (+ optional `productionDayId`), immutable `baseline`, sparse
  `actuals`, optional flat `history` (prior revision snapshots, never nested).
- `baseline`: day label/date/chrono day, general call, planned wrap, first
  call, planned lunch (label/time/minutes), breaks, crew assignments (stable
  baseline `slotId`, person, role label/key, department, planned call, note),
  cast, called elements, scenes, locations, day notes.
- `actuals`: sparse `{ day?, departments?, assignments? }` with `call`, `wrap`,
  `lunch`, `note` only.

## Pure modules and UI files

- `src/lib/dailyReport.ts` — baseline capture, durable-id day lookup with
  legacy fallback, plan signature, meal normalization, inheritance
  (`resolveDailyReportCrew`/`resolveDailyReportDay`), overnight-safe span,
  sparse actual writer and report-day fields.
- `src/lib/dailyReportIdentity.ts` + `dayMeta.ts` — identity read/attach/strip.
- `src/lib/dailyReportRegeneration.ts` — pure `compareDailyReport` (stable
  identity matching for crew, scenes, cast/resources, breaks; review flags
  for duplicates, replacements, moved assignments, split roles, moved dates;
  names never the sole join key) and `regenerateDailyReport` / keep remapping /
  `removedReportCrew`.
- `src/store/actions/dailyReport.ts` + `src/store/reducer.ts` — the three cases
  and live-snapshot recheck.
- `src/lib/dailyReportTemplate.ts` — transient starter design and saved-design
  filter on existing print plumbing; `reportFields.ts` `dailyReport*` fields.
- `src/components/ReportsMenu.tsx` — shared template-first Reports menu with
  optional History / Regenerate items; `useSaveReportDesign.ts`.
- `src/components/production/day/dailyReport/`: `DailyReportPage.tsx`
  (preview/draft/history composition, plan-changed banner, regenerate guard),
  `DailyReportSummaryCard.tsx`, `DailyReportCrewSection.tsx` (shared preview +
  report lens + removed-crew section), `ReportTimesGrid.tsx`,
  `DailyReportCastResources.tsx`, `DailyReportStartModal.tsx`,
  `RegenerateReportModal.tsx`, `ReportHistoryModal.tsx`. The two new modals are
  registered in Modals Studio (`production` group:
  `daily-report-regenerate`, `daily-report-history`).

## Lock and permissions

`locked = readOnly || !canEdit` comes from `useProject()`: it disables Start,
makes grids read-only, makes the regenerate modal inspectable (view-only
notice) while blocking apply, and marks Save as design read-only. Captured
History snapshots are always read-only regardless of lock. **Offline
read-only lock** browser behavior is verified: preview shows "View only —
starting and editing are locked." with Start disabled; a Draft shows "View
only — editing is locked." and cell edit/paste attempts open no editor and
leave actuals and revision unchanged. **Online viewer (`!canEdit`) browser
behavior is not explicitly tested** — it shares the `locked` UI gate, but no
browser test exercises that flag; the room probe's viewer refusals are
server/worker-policy checks only. The daily-report reducer cases themselves
perform **no permission or version-lock check** — as with other schedule
content actions, locking is a UI gate, not a store authorization boundary; do
not add a new entry point that skips `locked`.

## Stale confirmation and room deployment

- **Stale checks:** the reducer rechecks actor snapshots/revisions against the
  project state it is folding (local store or room worker); the page/modal
  additionally guards stale previews and resets confirmations when the report
  or live plan changes. This is not a separate server revision/epoch service —
  correctness depends on the worker folding the same reducer in the same order.
- **Local room-worker probe passed:** `workers/rooms/test/daily-report-room-probe.ts`
  ran against the real local Durable Object and passed **24 checks**: viewer
  refusals for every RM-361 action; duplicate Start and stale
  actual/Regenerate/plan-snapshot/replayed Regenerate rejected with no revision
  bump, no log row and no broadcast; accepted editor actions folded and a
  fresh welcome's snapshot + replay matched. Existing server/client room probes
  also passed. The probe is wired into `e2e-rooms/room-probes.spec.ts`.
- **Production deployment still required:** `ACTION_TYPES` is bundled into the
  room worker at deploy time and the worker refuses unknown action types.
  **The worker is NOT deployed to production for Wave 0 or Wave 1** — only the
  local worker code was probed. Until the app release and `npx wrangler deploy`
  in `workers/rooms` ship together, the production worker will reject
  `START_DAILY_REPORT`, `SET_DAILY_REPORT_ACTUAL` and
  `REGENERATE_DAILY_REPORT`, and a stale worker would run the old reducer for
  allowed actions. Drive/cloud projects carry `dailyReports` as ordinary
  project data; offline recovery and retention were not separately assessed.

## Wave status and honest limitations (waves 0–6)

Waves follow `plans/daily-production-report.md` §10. Waves 2–6 are **not
started**; no claims are made beyond what is listed above.

0. **Owner-approved prototype — delivered as foundation.** Level of sign-off on
   hierarchy/wording and acceptance scenarios remains a product review item;
   Wave 0 commit exists.
1. **Start gate, durable identity, baseline and regeneration — implemented
   and verified (local commit).** Implemented as described above. Outstanding within this wave:
   keep-mode carry covers only the actual fields that exist (day/department/
   assignment call/wrap/lunch/note); there are no attendance, progress or
   report-only additions yet. Department actuals are keyed by department label,
   so a renamed department does not re-home recorded department values.
   Actual edits do not bump `revision`, so concurrent edits to separate fields
   are last-writer ordered rather than conflict-flagged. No confirmation flow
   exists yet (status is always `draft`). Confirmed verification scope is
   listed at the end: offline read-only lock browser behavior and the local
   Durable Object room probe (including server-side viewer refusals) are
   verified; online viewer (`!canEdit`) browser behavior is not explicitly
   tested, and production room-worker deployment is still outstanding.
2. **Entry, time inheritance, meals, resources, flags — not started.** Crew
   call re-anchoring when day call moves, cast Arrival/paid-start profiles,
   explicit break intervals, additional breaks, notes/acknowledgements,
   vehicles/equipment actual stages, attendance/added-on-day rows are not
   built. On-duty span is gross start→finish; no meal deduction because
   pay/meal treatment is not approved. No worked-hours/OT/cost figures or
   flags/penalties are invented.
3. **Profiles, rates, OT engine and memo — not started.** No money, rates,
   profiles, OT or Cost Report memo changes. Existing overtime engine/posting
   and legacy `daybreakMeta.overtime` are preserved untouched; do not treat
   Draft actuals as payroll.
4. **Confirmation, corrections, turnaround — not started.** Status stays
   `draft`; no Confirm report, revision 1 freeze, correction draft or
   turnaround warning. These await owner decisions.
5. **Historical print context, two templates, fields, repeaters and common
   totals — not started.** The starter template prints saved day summary/
   actuals via `days` + `dailyReport*` fields, but crew rows still resolve from
   live `crewOfDay`; a moved/vanished day does not yet reprint faithfully.
   The next seam is a `reportedDays` (and reported crew/cast/resource)
   collection bound to saved snapshots, then cast/resource exceptions, delays,
   department summaries, weekly selection, saved-design editing links and
   legacy designs/page-break/permission checks.
6. **Reusable Summary picker and footers — not started.** Filtered, grouped,
   multi-page totals across free cells, tokens, print and export are not built.

**Later (separate owner decisions):** scene progress and payroll
reconciliation.

## Verification results (confirmed)

Confirmed final Wave 1 results:

- `npm run lint` — exit 0 (typecheck, doc-budget/roadmap/e2e hygiene, eslint;
  only pre-existing oversized-manual warnings).
- Worker rooms typecheck: `npx tsc -p workers/rooms/tsconfig.json --noEmit` —
  exit 0.
- Full unit suite: **164 files / 1843 tests passed**, including **23
  RoomClient tests** (`src/lib/__tests__/roomClient.test.ts`). Wave-specific
  coverage includes `src/lib/__tests__/dailyReport.test.ts` (Wave 0 baseline,
  inheritance/reset, meals, span, legacy overtime), `dailyReportIdentity.test.ts`
  (anchoring, legacy matching, rotations/swaps/deletion, `UPDATE_ROW`/
  `patchDayMeta` preservation, clone stripping, report-day projections
  carrying `productionDayId` including Day 1), `dailyReportRegeneration.test.ts`
  (comparison flags, legacy Wave 0 regenerate with replacements/removed crew
  and actuals, repeated keep history, removed crew retention), and
  `src/store/__tests__/dailyReportWave1.test.ts` (guarded start,
  expectedRevision, keep/fresh reducer, repeated keep across undo/redo,
  reducer calendar swap/insert identity, stale report/plan rejection,
  deterministic worker replay).
- Final full Playwright on settled source with `PLAYWRIGHT_WORKERS=3` and port
  4307: **379 passed, 16 platform-skipped, 0 failed, 0 retries**. The
  quarantined Crew Glide add-row test
  (`e2e/crew-glide.spec.ts` · `add via add-row, create roles in cells, sort,
  go-to-manager, CSV round trip`) is excluded from the default run per
  documented policy — registry entry in `docs/TESTING.md`, known-failure entry
  in `docs/KNOWN-TEST-FAILURES.md` §F — and remains explicitly runnable with
  `npx playwright test --grep @quarantine`.
- Focused **Permanent daily report** browser cases: **4 passed** — offline
  read-only lock (preview Start disabled; Draft edits/paste blocked with
  actuals/revision unchanged), explicit Start/undo (cancel/no-op clean),
  regeneration Keep/Fresh with undo/reload, and removed-day History/Back
  without writes. Online viewer (`!canEdit`) browser behavior remains
  explicitly untested.
- Local room-worker probe against the **real Durable Object** passed **24
  checks** (`workers/rooms/test/daily-report-room-probe.ts`, wired into
  `e2e-rooms/room-probes.spec.ts`): server-side viewer refusals; duplicate
  Start and stale actual/Regenerate/plan-snapshot/replayed Regenerate rejected
  with no revision bump, broadcast or log row; fresh welcome snapshot + replay
  matched. Existing server/client room probes also passed.
- Manual/visual: Modals Studio `#/lab/modals` surfaces
  `daily-report-regenerate` and `daily-report-history`.

Still outstanding: **production room worker deployment** (not done; only the
local worker code was probed), online viewer (`!canEdit`) browser coverage, and
Waves 2–6.
