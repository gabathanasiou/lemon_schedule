# Daily Production Report (RM-361)

**Status: read this before touching Daily Report code.** Waves 0–6 are implemented in the integration worktree; Waves 4–6 integration verification is pending. RM-361 stays open; no merge or deployment is authorized. Read [owner decisions](../plans/daily-production-report.md) and [pay and overtime](DAILY-REPORT-PAY.md).

## Mental model

- **One report per production day** (`project.dailyReports`), started explicitly from the current plan. The baseline is immutable; actuals are sparse.
- **Drafts are editable; confirmed revisions are frozen.** Confirm snapshots the review, actuals, terms and calculated results. A correction starts a new draft revision with a required reason and keeps the prior confirmed revision in flat history.
- **One official version per day:** the latest confirmed revision remains the official version while a correction is open. Never count drafts and confirmed versions together.
- **Historical reads never touch live data.** Pay memo, reported-day printing and report fields read captured/frozen rows only. Never post computed overtime to Expenses.

## Source of truth vs derived

**Stored:** `DailyReport` — `id`, `status` (`draft | confirmed`), `revision`, actor `createdAt`, `source` (with optional `productionDayId`), immutable `baseline`, sparse `actuals`, flat `history`, captured `pay` snapshot, `payOverrides`, `correctionReason`, and `confirmation` (`confirmedAt`, optional `reason`, frozen `review.rows`). Project pay terms live in `productionInfo.paySettings`. Saved historical designs store `reportedScope`.

**Derived (never persist or re-derive separately):** `resolveReportPay` / `reportedPayRows`, `reviewDailyReport`, `latestConfirmedReport`, `buildReportedDays`, `buildReportPayMemo`, `evalReportSummary`. Confirmed pay rows come from `confirmation.review.rows`, never recomputed from current actuals, terms or the live plan.

## Invariants (MUST NOT)

1. **Never mutate a confirmed revision or recompute its frozen rows** — corrections move it to `history`; `latestConfirmedReport`/`reportedPayRows` (`src/lib/dailyReportRevisions.ts`) are canonical.
2. **Never confirm with blocking contradictions** — `reviewDailyReport` blocks invalid/conflicting/out-of-shift times; missing or unverified facts are warnings requiring explicit acknowledgement. Confirmation requires the exact current draft, `acknowledged === true`, a valid ISO timestamp and `blocking.length === 0`.
3. **Never let a mutation bypass the draft/revision guard** — actual, resource, pay-override and capture actions require `status === 'draft'`; regeneration is refused on confirmed reports and correction drafts. Pay capture/override edits also require `expectedRevision`.
4. **Never restore a pre-confirmation undo state** — `CONFIRM_DAILY_REPORT`/`CORRECT_DAILY_REPORT` clear local `past`/`future`; the room worker refuses undo across a confirmed/correction boundary or replay loss. Confirmed reports and correction drafts are protected history.
5. **Never write pay terms or computed overtime into Budget or Expenses** — pay edits, agreements and profiles change future captures only; historical snapshots stay fixed. The OT memo is informational and excluded from Actual, Committed, ETC, EFC, variance, prints and Expenses.
6. **Never resolve reported collections from live schedule, crew, pay settings or calendar** — `reportedDays` and its children use captured report data only. Never expose private notes; missing money/time stays labelled, never a confident zero.
7. **Never sum formatted strings** — Wave 6 summaries use the registry's raw `getNumeric`/`numeric` contract only; unknown, unpriced and mixed-currency results are explicit.
8. **Never deploy without matching room code** — new action types are bundled into the worker at deploy time; unknown types are refused.

## Lifecycle and Wave 4 behaviour

- **Review & confirm** (`ReportReviewModal`, `reviewDailyReport`): blocking contradictions include invalid start/finish, meal/extra-break total-vs-interval conflicts, breaks exceeding/outside the shift, deductions exceeding the shift, interruption exceeding meal length and invalid planned minutes. Warnings include missing start/finish, unreported/unknown/unverified meals, missed/short/interrupted meals, missing paid stages, incomplete pay/missing rates, and unreported resource status/stages/release. Confirmation stores the canonical review (including frozen pay `rows`) plus `confirmedAt`; the acknowledgement is tied to the exact report signature and resets on any input change.
- **Confirmed report** is read-only (even for editors): status pill/banner, frozen pay terms, edits/regenerate/capture/agreements disabled. **Correct report** requires a non-empty reason and creates `status: 'draft'`, `revision + 1`, `correctionReason`, with the prior confirmed report appended to flat `history`; its confirmation is dropped from the working draft. Confirming the correction records a new confirmed revision and keeps prior history. `UNDO_REPORT_LOCKED` protects both boundaries in the room worker.
- **History lookup** (`ReportHistoryModal`) opens saved reports and earlier revisions read-only with Back; removed days remain findable. History mode hides print/review/regenerate controls.
- **Templates and print** (`DailyReportPrintMenu`): ordinary **Daily Production Report** is time-only; **Payroll & OT Review** is the explicit financial template. Each prints the exact selected report revision via `reportedScope`; Save as design stores that scope, and saved designs appear only when bound to the exact report id/revision. No live-template fallback.
- **Cost Report memo** (`ReportPayMemo`): opt-in, closed by default, informational. **Confirmed OT memo** shows only each report's latest confirmed revision using frozen rows; **Draft estimates** are a separate nested disclosure from saved drafts (including correction drafts) and are never added to confirmed totals. Both follow Cost Report as-of/period/base currency; unknown amounts and unconverted currencies are excluded from base totals and labelled partial, never zero. Covered duplicate assignments are not counted separately. Never part of cost totals, prints or Expenses.

## Waves 1–3 foundations (still current)

- **Start gate + identity:** explicit Start confirmation freezes the resolved plan into a Draft (`status: 'draft'`, revision 1 additively captured pay snapshot in the reducer); Cancel writes nothing; stale/duplicate starts are refused. Durable `DayMeta.productionDayId` travels with day moves/swaps; clone paths must strip via `stripProductionDayIdsFromRows`. Legacy reports fall back to governing-row + date matching.
- **Regeneration:** `Plan changed → Review changes` / `Regenerate daily report…` never runs automatically; Keep recorded values / Start fresh previews Updated/Added/Removed/Needs review, requires re-review on changes, keeps flat history and retained "No longer scheduled" work. Blocked on confirmed reports and correction drafts until a correction is confirmed.
- **Draft actuals:** sparse day/department/crew/cast actuals, lunch/break facts, grace/factual rest card (no minimum-rest warning built), and Wave 2b called-resource facts (tracking setting, planned stages, sparse actuals, retained removed resources). Inheritance is per field: assignment → department → day (cast: own → day); clearing restores parent.
- **Pay (Wave 3):** profiles/agreements in `productionInfo.paySettings`; captured terms on Start; Budget linked rate only through one unambiguous hour/day line; one assignment engine in `src/lib/budget/assignmentPay.ts`; see [DAILY-REPORT-PAY.md](DAILY-REPORT-PAY.md). Legacy `daybreakMeta.overtime`/stamps/expenses are preserved historical data only; `OvertimeSection`, its posting flow and `OvertimePolicyModal` are removed, with no migration or retroactive repricing.

## Historical reporting (Wave 5)

- **Read model:** `src/lib/reportedDays.ts` `buildReportedDays(project, scope)` resolves `ReportedDay` entries from captured snapshots only: default latest confirmed revision per report; `reportId` + optional `revision` selects an exact revision; `includeDrafts` selects the open draft; `from`/`to` filter report dates. Confirmed days with no frozen rows are omitted/labelled incomplete in memo/reporting; draft rows are captured current data (not frozen).
- **Collections/fields:** top-level `reportedDays`; children `reportedCrew`, `reportedCast`, `reportedResources`, `reportedBreaks`, `reportedDepartments`, `reportedExceptions` (bound only inside a Reported Days repeat). `src/lib/reportedFields.ts` reads frozen/captured items only; partial money/time is labelled (`known · N unpriced`, `Unpriced`, `Incomplete`); no private notes. `reportedTemplates.ts` supplies the two starter designs.
- **Print dialog scope:** designs using reported collections show a **Reported days** card: **Current selection** uses the saved `reportedScope` (may include drafts/earlier revisions, even if the live day moved or was removed); **Date range** uses the latest confirmed revision per reported day in range. `ReportPrint`, `ReportDesigner` and `useReportCtx` pass the reported scope through; `ctx.reportedDays` never falls back to live data. Existing live-collection designs are untouched.
- **Scope limits:** scene progress is parked; report-only notes/private notes and payroll reconciliation are not wired into the templates.

## Summary engine — partial (Wave 6)

- **Implemented pure logic:** `src/lib/reportSummary.ts` provides validated `ReportSummary` descriptors, `composeSummaryToken`/`parseSummaryToken` (`summary.` URI-encoded JSON), `evalReportSummary` with **Sum/Count** over `reportedDays` or child reported collections, optional category/filter, and `parentRows`; business rules return `#VALUE!`, `#REF!`, `Unpriced`, `Mixed currencies` or `known · N unpriced`. `reportTokens.ts` resolves plain/HTML `summary.*` tokens given `summaryRows`/`summaryItem`. `ReportBlock.summaryFooter` is a reserved type only.
- **Not built / pending:** Reports Designer Insert → Summary picker and token picker UI; table-footer builder/rendering and `parentRows` wiring in `ReportBlockView`/print/export; group footers, multi-page aggregated totals, Average/Min/Max/Distinct, free-cell picker. Legacy designs/tokens are unaffected. Treat the feature as **partial**, not shippable UI.

## Data model, actions and modules

- **Types:** `src/types.ts` — `DailyReportStatus = 'draft' | 'confirmed'`; optional `confirmation`, `correctionReason`, `pay`, `payOverrides`; `actuals.cast`; Wave 2b resources; `ProductionInfo.paySettings`; `ReportDesign.reportedScope`; reported collections and `ReportBlock.summaryFooter`.
- **Actions** (`Action` union + `ACTION_TYPES`, mirrored in `tools/mcp/action-schema.json`): `START_DAILY_REPORT`, `SET_DAILY_REPORT_ACTUAL`, `SET_DAILY_REPORT_RESOURCE_ACTUAL`, `REGENERATE_DAILY_REPORT`, Wave 3 `SET_PAY_SETTINGS`/`CAPTURE_REPORT_PAY`/`SET_REPORT_PAY_OVERRIDE`, Wave 4 `CONFIRM_DAILY_REPORT`/`CORRECT_DAILY_REPORT`.
- **Reducers:** `src/store/actions/dailyReport.ts` (start/actual/resource/regenerate, trusted pay capture in reducer), `reportPay.ts` (pay settings/capture/override), `reportRevision.ts` (confirm/correct with deep `projectsEqual` guard, review recheck, undo clear). Worker policy/room undo protection in `workers/rooms/src/room.ts`.
- **Canonical modules:** `src/lib/dailyReport.ts`, `dailyReportIdentity.ts`, `dailyReportRegeneration.ts`, `dailyReportTurnaround.ts`, `dailyReportResources.ts`, `dailyReportReview.ts`, `dailyReportRevisions.ts`, `dailyReportCapturePay.ts`, `dailyReportPay.ts`, `dailyReportRates.ts`, `dailyReportWorked.ts`, `dailyReportPayRegeneration.ts`, `payTypes.ts`, `payProfiles.ts`, `payCastIdentity.ts`, `budget/assignmentPay.ts`, `budget/reportPayMemo.ts`, `reportedDays.ts`, `reportedFields.ts`, `reportedTemplates.ts`, `reportReportedScope.ts`, `reportSummary.ts`.
- **UI:** `src/components/production/day/dailyReport/` (page, lifecycle, review modal, print menu, summaries, crew/cast/resources/turnaround, break facts, regenerate/history/start modals) and `src/components/production/day/pay/` (profiles, agreements, assignment modal, report pay table/section); `src/components/budget/CostReportView.tsx` + `ReportPayMemo.tsx`; reports designer/print/dialog changes.

## Lock, permissions and security

`locked = readOnly || !canEdit` gates Start, edits, confirmation/correction, regeneration, pay terms and Save as design in the UI. Confirmed reports are read-only regardless of edit permission. Captured history is read-only. The reducer itself performs **no permission or version-lock check** — locking is a UI/worker-policy gate; never add an entry point that skips `locked`. Show costs is a display toggle, not access control (shared project readers can read project data). Offline/online viewer browser coverage remains limited; worker viewer refusals are server-side policy checks.

## Verification status and limitations

- **Waves 4–6 integration tests are pending.** Unit tests were added for review, revisions, reported days/fields/templates, report pay memo and summary (`dailyReportReview.test.ts`, `dailyReportRevisions.test.ts`, `reportedDays.test.ts`, `reportedFields.test.ts`, `reportedTemplates.test.ts`, `reportPayMemo.test.ts`, `reportSummary.test.ts`, worker replay/probe sources), but the integrated `npm run lint`, unit suite, Playwright suite and room probe have not been run/verified for this combined working tree. Do not claim pass counts until a fresh run.
- **No deployment:** production room worker is NOT deployed for these actions; `CONFIRM_DAILY_REPORT`, `CORRECT_DAILY_REPORT`, pay actions and earlier Daily Report actions will be rejected by the old production worker until app + `npx wrangler deploy` in `workers/rooms` ship together. Storage cost, offline recovery, Drive/cloud retention and room compatibility for the new data are not separately assessed.
- **Known gaps:** Summary UI/footers are partial (above); scene progress and payroll reconciliation remain separate later decisions; legacy overtime data is not migrated; online viewer browser behavior untested; no Wave 4–6 visual/browser sign-off yet.

## Verification recipe

Run `npm run lint`, `npm run test:unit`, `npx playwright test`, worker rooms typecheck (`npx tsc -p workers/rooms/tsconfig.json --noEmit`) and the local room probe (`workers/rooms/test/daily-report-room-probe.ts`) before claiming integration done. Check confirm/correct undo clearing, frozen reprints, memo confirmed-vs-draft separation, reported-date-range print and partial summary errors.
