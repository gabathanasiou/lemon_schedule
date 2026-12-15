# Daily Report pay and overtime

Status: RM-361 Waves 3–6 in the integration worktree; integration verification/deployment pending. Read with [Daily Report](DAILY-PRODUCTION-REPORT.md) and the [owner decisions](../plans/daily-production-report.md).

## Follow one assignment

1. Edit **Overtime Profiles** from the report or Budget Library. `ProductionInfo.paySettings` holds project profiles, department selections and individual agreements. These are future-capture defaults only. Retire referenced terms rather than deleting history.
2. Start captures `DailyReport.pay` in the reducer. `dailyReportCapturePay.ts` records the base currency, settings, available stages and Budget sources. An older draft without terms needs explicit capture against a matching live plan. Opening a report never assigns a rate; a correction draft keeps its terms and can override only while it is a draft.
3. `dailyReportRates.ts` uses the effective Budget rate, not line total, from one unambiguous linked hour/day assignment. A role-only link, lump sum, missing FX or ambiguous match needs review. Never interpret cast booking text as money. Version, line, currency and FX belong to the snapshot. Cast Board-ID renames/deletes are guarded via `payCastIdentity.ts`; captured snapshots are never rewritten.
4. `dailyReportPay.ts` resolves assignments by `crew:<slotId>` or `cast:<key>`. A day exception wins over the personal agreement. Department and project profiles supply defaults. A second job needs an explicit decision about separate payment. Never calculate from today's roster for a historical report.
5. `dailyReportWorked.ts` separates gross span, eligible deductions and worked minutes. Crew starts at its own call; cast defaults to Arrival. A missing stage needs a reported start. Unknown unpaid breaks are unresolved. A reported missed meal deducts nothing. Regeneration keeps terms only on retained identities and flags crew swaps/recycled cast IDs.
6. `budget/assignmentPay.ts` prices one assignment. Crew defaults to a 10-hour day with 1.5× after 10 and 2× after 12. Cast defaults to 8/10. The divisor stays independent of the thresholds. No automatic sixth/seventh-day premium. Preserve integer minutes and round the combined amount once to minor units.

| Worked example | Expected result |
|---|---|
| £500/10h guaranteed, 8h worked | £500 |
| 08:00 to 20:45 with 45 verified unpaid minutes | 12h worked, £500 + £150 = £650 |
| £50 hourly, 10h07 worked at exact minutes | £500 + £8.75 = £508.75 |
| No usable rate | Keep time visible and identify missing cost |

## Frozen terms and confirmation (Waves 3–4)

- Draft edits require `status === 'draft'` and the expected revision; pay settings, capture, overrides and actuals reject confirmed reports. Confirm freezes the review and pay rows into `DailyReport.confirmation` (`status: 'confirmed'`); `reportedPayRows` returns frozen rows verbatim and never recomputes them. A correction creates revision + 1 with a mandatory reason, moves the prior confirmed revision to flat history and leaves it as the official version until the correction is confirmed. Confirm/correct clear local undo history; the room worker blocks boundary/replay-loss undo.
- Missing rates, timing or unverified breaks stay warnings in the review, never zero pay. Blocking timing contradictions prevent confirmation.
- **Show costs** is a display toggle, not access control: the default view is time-first (worked, deductions, OT); costs, rates and sources are opt-in on screen. Ordinary production prints omit money; **Payroll & OT Review** is the explicit financial template. Shared project readers can still read project data.
- `budget/reportPayMemo.ts` is informational and separate from cost totals: **Confirmed OT memo** uses only each report's latest confirmed frozen rows; **Draft estimates** (including correction drafts) sit behind a separate disclosure and are never added to confirmed figures. Both follow Cost Report as-of/period/base currency; unknown/unconverted amounts are excluded and labelled partial, never zero. Cover duplicate assignments explicitly (Covered is not counted separately). Never add computed OT to Actual, Committed, ETC, EFC, variance, prints or Expenses. A payroll invoice is entered once through Expenses.
- The old Day Manager editor, `OvertimeSection`, its posting flow and `OvertimePolicyModal` are retired. Preserve legacy overtime metadata, stamps, report reads and existing expenses. Don't copy old entries forward or reinterpret them as new actuals; no migration or retroactive pricing.
- `SET_PAY_SETTINGS`, `CAPTURE_REPORT_PAY`, `SET_REPORT_PAY_OVERRIDE`, `CONFIRM_DAILY_REPORT` and `CORRECT_DAILY_REPORT` flow through the reducer, allowlist and MCP schema. Deploy matching room code before shipping shared edits; **no deployment from this branch**.

## Verification

Waves 4–6 integration tests are pending. After changes run `npm run lint`, `npm run test:unit` and `npx playwright test`; check a crew precall, missing cast Arrival, overnight wrap, interrupted meal, duplicate assignment, profile edit after capture, undo/reload, confirm/correct frozen reprints, memo confirmed-vs-draft separation, reported-date-range printing and untouched expenses. Compare the figures above across the report, reported print rows and Cost Report memo.
