# Lemon Budget V1: release plan and scope

**Status: open, updated 16 December 2026.** This is the source of truth for what ships under [RM-334](../docs/ROADMAP.md#334-budgeting--cost-tracking--master-plan-big). A–E, RM-426 and RM-446 are landed with automated reconciliation; F's producer walkthrough and the room-worker deploy remain open. The [budget manual](../docs/BUDGETING.md) describes current behaviour. Earlier phase lists and [market research](../docs/BUDGETING-RESEARCH.md) are background, not release commitments.

**Release goal:** A producer can price a shoot before hiring anyone, revise the estimate as the schedule changes, compare options, track spend and hand someone a budget they can reconcile. When the [release checks](#release-checks) pass, put V1 in producers' hands. Stop adding scope until a production shows us what broke or what they couldn't do.

| Decision | V1 boundary |
|---|---|
| What does Lemon know? | Offer schedule facts where the source is clear. Let the producer enter assumptions, including dailies, guests and people yet to be hired. |
| How simple is a line? | Five days at €400 still takes a quantity, unit and rate. No schedule, agreement, formula or setup wizard required. |
| Where does new work appear? | Existing sheet, line inspector, Library, Formula Book and reports. No new mandatory columns or separate scenario, catering or tax manager. |
| What can wait? | [Daily Report work](#daily-report-and-actuals) has its own release. [Parked requests](#parked-until-a-production-needs-them) carry no V1 deadline. |

## What already works

Keep these paths working. The gaps in the right column explain why the remaining work exists.

| Area | Available today | Limit today |
|---|---|---|
| Estimates | Blank, Feature and From Schedule budgets. Categories, accounts, lines, versions, duplication, trash, lock and comparison reports. | The chart and Library are shared. Lock pins linked quantities, but live formulas and shared inputs can still change totals. |
| Schedule | Link a line to production days, a crew role/person, cast, location or element. Pin, unlink or review changes. | Links supply counts of days or assignments. Generated rates start at zero. Selecting Hour doesn't turn five days into fifty hours. |
| Formulas | Qty, Rate and Mult accept arithmetic, globals, `LINK_QTY`, line references and `ROUND`, `MIN`, `MAX`, `ABS`, `CLAMP`. Preview, errors, Formula Book and [cell math](../docs/CELL-MATH.md) exist. | No Library time conversion. No direct access to individual paid hours. |
| Units and fringes | Editable unit definitions, percent maths, percentage cutoffs, flat and per-unit fringes, direct or group assignment. | Hours are stored but unused in costing. Flat and Allow multiply like ordinary lines. A per-unit fringe counts the line's units. |
| Groups | Built-in Above the Line, Below the Line, Post and Other sections can be excluded. Custom line tags support multiple memberships, filters, fringe assignment and print scope. | Sheet filters keep whole-budget totals. Custom tags don't yet switch costs on or off. |
| Adjustments | Flat and percentage markups, charges, discounts and credits, plus compounding. Per-line currency and base-currency totals. | No custom line-tag targeting in the editor. Credits reduce the grand total used by Cost Report. |
| Cost tracking | Expenses, allocations, commitments, remaining cost estimates, forecasts, variance, day entry, cost reports, print, CSV and budget JSON. | Purchase order data and linking exist. Full PO authoring requires the bridge. Expense currency labels don't convert payments. |

## Remaining work in delivery order

These are work packages within RM-334, not new roadmap numbers. RM-426 owns the group decision in D. Update this table when a package passes its checks, with a link to the shipped contract or commit. The proposed V1 cut keeps the five existing automatic globals and adds three formula operations. The longer lists from early planning are parked below.

| Order | Package | Depends on | Status |
|---|---|---|---|
| A | Units, fixed fees and fringes | Agree how old lines open | Landed (2026-12-16) — `src/lib/budget/unitConversion.ts`, `units.ts`, `fixedFee.ts`, `fixedFee`/`conversion` line flags; Month 200 h + Each seeded once in `migrateBudget` |
| B | Producer assumptions | Existing Globals | Landed (2026-12-16) — `src/lib/budget/starterGlobals.ts`, `src/components/budget/StarterGlobalsModal.tsx`; Library → Globals **Add starter globals** |
| C | Essential formula tools | A for time conversion | Landed (2026-12-16) — `CEIL`, `HOURS(@unit.Unit)`, `CONVERT(value, @from.Unit, @to.Unit)` in `formula.ts`/`formulaEntry.ts`/`formulaBook.ts`; stable unit ids, rename-safe display |
| D | Group scenarios and subtotals | RM-426 approved | Landed (2026-12-16) — version `excludedSections`/`excludedGroups` (any exclusion wins; legacy sections migrate once; explicit empty preserved), `SET_BUDGET_VERSION_EXCLUSION`, `groupSummaries`/`planBudgetGroupToggle`/`combinedGroupSubtotalCents` in `groups.ts`, muted excluded rows with reasons + recorded-spend flags, Cost Report keeps actuals visible; room worker deploy needed for the new action type |
| E | Targeted adjustments and estimated credits | D for included lines | Landed (2026-12-16) — line-scoped markups (`appliesTo.groups` custom tags/any-match/empty-scope zero), `estimatedIncentive` credit flag, gross/estimated/net totals in `calc.ts`, Cost Report gross basis; `BudgetMarkupModal` scope/treatment + effect preview |
| F | Reconcile reports, verify old projects and run a producer walkthrough | A through E | In progress (2026-12-16) — summary/KPIs, print report rows, comparison, report fields and CSV/JSON reconciled (excluded lines omitted from line-detail prints/CSV); automated checks green; producer walkthrough pending owner evidence |

**Money decisions.** Owner approved A, D and E on 2026-12-16. Implementation and reconciliation remain open.

| Package | Approved rule | Why it matters |
|---|---|---|
| A | Preserve existing Flat/Allow lines exactly. Apply fixed-fee rules to new fixed deals and explicit conversions only. | A saved `3 × €1,000` must never reopen as €1,000. |
| D | **Approved 2026-12-16, option A:** any exclusion wins. Both built-in sections and custom groups have version-specific inclusion settings. | Trying a cheaper cut must leave the original version intact. |
| E | Track new estimated incentives below gross. Compare actual spend against gross. Preserve the treatment of existing credits until deliberately reclassified. | A promised rebate must not create a false production overrun or change old reports on open. |

### A. Price by the unit the producer agreed

1. Keep Hour (1h), Day (10h) and Week (50h). Offer Month (200h as an editable estimating convention) and Each. Keep Flat, Allow and %. Respect each project's definitions. A month on a contract may follow a calendar instead.
2. Let a producer enter `2 Months × €6,000 = €12,000` directly. On a linked line show the source unit beside the charged quantity. If they differ, offer an explicit conversion with a before/after price. Never infer a conversion from a label change or a person's name.
3. Convert compatible time units using `quantity × source hours ÷ target hours`. Keep precision until the money boundary. Missing, zero or incompatible units must explain why conversion is unavailable. Never fall back to 1:1. Show which estimates depend on an hours edit before applying it across the shared Library.
4. New Flat and Allow deals charge Rate once before fringes. Qty and Mult are inactive and effectively 1, including paste, fill, formula references and export. Use Each for repeated fixed-price purchases. Retain the existing percentage calculation.
5. When switching an existing line to a fixed deal, show the effect on links, pins, formulas and total. Offer to keep the existing total as a fixed amount or cancel. Do not silently discard inputs. Preserve legacy behaviour through reopen, duplicate, trash/restore and import, including old lines with apparently harmless `1 × 1` formulas.
6. Let a fixed-per-unit fringe name its own time unit. Convert effective Qty × Mult once. An unspecified basis keeps today's per-line-unit rule. Percent, cutoff, range and once-per-line fringe behaviour stay intact.

**Check:** With a 10h Day, five linked days at €40/hour give 50 hours and €2,000. A sixth day gives €2,400. A €2/hour fringe on five Day units adds €100. A €30,000 Flat director fee stays €30,000. Three vehicles at €1,000 Each cost €3,000.

### B. Keep headcounts in the producer's hands

Add **Add starter globals** to Library → Globals. Let the producer choose individual entries, edit the values and skip the whole set. Preview symbol collisions and skip existing definitions. Never overwrite an assumption or add a second copy. One undo removes the additions.

| Optional symbols | Meaning |
|---|---|
| `CREW`, `DAILIES`, `CAST`, `EXTRAS`, `GUESTS` | Estimated people per day. Core crew excludes additional dailies. |
| `MEALS_PER_DAY`, `PER_DIEM`, `OT_MULT` | Meals per person, allowance per eligible person-day and estimated overtime multiplier. No contractual defaults. |

Keep the five live schedule globals: `SHOOT_DAYS`, `PREP_DAYS`, `PREP_WEEKS`, `POST_WEEKS`, `TOTAL_WEEKS`. Explain date assumptions and missing inputs in the existing picker. Keep hours per unit in the Library. Producers can define a different assumption for a particular deal.

**Check:** A producer enters 35 crew, 3 dailies, 6 cast, 4 extras and 2 guests. They define `PEOPLE = CREW + DAILIES + CAST + EXTRAS + GUESTS`. Catering Qty `=PEOPLE * SHOOT_DAYS`, Mult `=MEALS_PER_DAY`, Rate €15 gives €7,500 for five days and two meals. Ten extra visitors on Wednesday cost another €300 on a separate line. No roster edits needed. Before scheduling, use a manual day estimate instead of `SHOOT_DAYS`.

### C. Add the smallest useful set of formula tools

Start with these three operations. The examples describe the intended editor display. Use the existing picker and stable unit identities so a rename cannot change a formula's meaning.

| Proposed expression | Result |
|---|---|
| `=HOURS(Day)` | 10 using this project's Day definition. |
| `=CONVERT(LINK_QTY, Day, Hour)` | 50 for five scheduled days. This is the same conversion as A, never a second multiplier. |
| `=CEIL(LINK_QTY / 5)` | Two whole five-day blocks for six workdays. This doesn't count calendar weeks. |

Expose descriptions, units, current values and errors in autocomplete, Formula Book and preview. Keep the existing manual number path. Protect referenced units on deletion and handle name collisions with globals. Invalid references must flag incomplete totals in all outputs. Defer more functions until an actual estimate needs them.

**Check:** Rename Day and reopen the budget. The hour example still returns 50. A broken link explains the failure. A valid zero-day link returns zero. A formula referencing the converted line's Qty reads 50, not five or 500.

### D. Make a cheaper version without deleting lines

Use [RM-426](../docs/ROADMAP.md#426-budget--show-group-colors-and-clarify-exclusion-semantics--p1) for this work. Group colours already exist. Share definitions and colours, not inclusion decisions. On upgrade preserve every version's existing totals by carrying legacy shared section exclusions into each version once; custom groups start included. An explicitly empty exclusion set must stay empty on reload. Test a legacy excluded section, restore it in one copy and verify the original stays excluded.

| Action | Effect |
|---|---|
| Filter the sheet | Change visible rows only. Keep whole-budget totals. |
| Print a selection | Recompute the requested report scope. Leave the saved estimate alone. |
| Exclude a custom group | Change the selected version's estimate. Keep excluded lines visible, muted and recoverable, with a reason. |

Show a group's subtotal before general markups and the effect of toggling it. A line can appear in several group subtotals. Count it once in a combined selection or budget. A custom group can't bring back an excluded section. Copy exclusions when duplicating a version, then let the versions diverge. Guard deletion of referenced groups and respect locks.

Recompute included fringe ranges, caps and percentage bases after exclusions. Keep line references bound to the source line's effective values even when excluded; disclose that dependency. Flag any excluded line with recorded spend. Never delete, move or hide an invoice to make a scenario balance.

**Check:** Main unit €100,000, drone €5,000 tagged Optional and Aerial, pickup day €12,000 tagged Optional. Filtering Optional leaves €117,000. Excluding it gives €100,000. Excluding Aerial too still gives €100,000. Restoring Optional alone gives €112,000. Undo and reopen both versions.

### E. Estimate a rebate without building a tax service

Extend Library → Markups. Default to the existing whole-budget scope. Offer selected custom groups for markups, charges, discounts and credits. Show the matching line count, qualifying amount, treatment of fringes, rate and signed result before applying. The producer decides which lines qualify and enters the rate.

- Use included lines in base currency. Match any selected tag, count each line once and respect existing account/category limits. Report a missing target instead of reverting to the whole budget.
- Apply a scoped flat amount once when the scope matches, never once per tag. An empty scope contributes zero with an explanation. Keep new scoped adjustments non-compounding in V1. Preserve existing whole-budget compounding.
- Distinguish ordinary cost reductions from an **estimated incentive** within Credit. Show gross after ordinary adjustments, then estimated incentives and net. Don't deduct the same credit twice or feed it back into its own base. No tax rules, application forms or automatic eligibility.

**Check with one production:** No other adjustments or fringes in this example.

| Figure | Calculation | Amount |
|---|---|---:|
| Gross production budget | All included costs | €1,000,000 |
| Eligible spend | Lines tagged Rebate Eligible, already inside gross | €600,000 |
| Estimated credit | 30% of eligible spend | −€180,000 |
| Net estimated cost | Gross less estimated credit | €820,000 |

The production still budgets €1,000,000 of spend. With €1,000,000 forecast spend and no approved overage, the proposed Cost Report shows zero variance. No €180,000 receipt, expense or commitment appears. Excluding €100,000 of eligible work gives €900,000 gross, €150,000 credit and €750,000 net.

### F. Reconcile every output

Use the same version, selection and currency for comparisons. Show gross, estimated credits and net wherever a budget total is presented, with a compact single total when no estimated incentive exists. Label the spend basis in Cost Report. Check the sheet, summary, comparison, print preview, saved designs, report fields, CSV and JSON round-trip. Document what existing total fields mean before changing or adding any field.

Keep one source for each calculation. Store inputs, stable references and version choices. Derive the results. These are the starting points in the current code:

| Concern | Canonical implementation |
|---|---|
| Units and live quantities | `src/lib/budget/model.ts:28`, `src/lib/budget/scheduleSync.ts:66` and `:270` |
| Formula functions, effective line properties and validation | `src/lib/budget/formula.ts:31` and `:785`, `src/lib/budget/formulaEntry.ts:398` |
| Fringes, scope and totals | `src/lib/budget/fringes.ts:34`, `src/lib/budget/calc.ts:174` and `:246` |
| Library deletion and Cost Report basis | `src/lib/budget/libraryReferences.ts:381`, `src/lib/budget/costReport.ts:379` |

Keep money in integer minor units. Use the existing rounding, FX, error and undo paths. No component or exporter calculates its own totals. Follow the [surface contracts](../docs/BUDGETING-SURFACES.md) for edits and the [store manual](../docs/STORE-AND-SYNC.md) for shared writes.

## Daily Report and actuals

**RM-361 runs separately.** [Daily Report today](../docs/DAILY-PRODUCTION-REPORT.md) records draft timing facts. On-duty span alone doesn't establish paid hours. The legacy Day Manager Overtime tool still has its own posting path. Budget V1 must not add another.

| Question | Owner |
|---|---|
| What should we allow for overtime? | Budget: ordinary estimate line, assumed hours, rate and multiplier. |
| How much overtime did someone earn? | [RM-361 Wave 3](daily-production-report.md): proposed agreement profiles, guarantees, deductions and overtime bands. Use a single unambiguous linked hour/day rate or explicit agreement. Confirmation and corrections follow in Wave 4. |
| Where will computed overtime appear? | Planned separate Cost Report memo for confirmed reports. Keep drafts distinct. The planned cutover retires legacy posting and preserves earlier entries. |
| What did we actually spend? | Enter the genuine payroll expense once in Expenses. Computed overtime alone must never change Actual, Committed, remaining cost, forecast or variance. |
| What about per diems? | Budget eligible person-days × agreed allowance. Record real payments through Expenses. Automatic entitlement is outside the current Daily Report plan. |

## Parked until a production needs them

These are examples of requests that would justify a fresh decision. No package starts automatically after F. Ask for the real estimate, agreement or report, the current workaround and the expected number or output. Check whether existing inputs already solve it. If a gap remains, record the decision and link a scoped roadmap item here.

| Parked work | Use in V1 | Reopen when a producer shows… |
|---|---|---|
| Automatic crew/cast counts, peaks, person-days, background and catering tools | Globals plus exception lines | Daily lists where vacancies, double roles, visitors or background quantities make estimates impractical. |
| More schedule globals and direct schedule queries | Existing day links and explicit assumptions | A recurring need for scheduled hours, shoot weeks, post/total days, scenes, pages or locations with clear counting rules. |
| `FLOOR`, `IF`, comparisons, group-total formulas, additional multiplier columns | Existing arithmetic, line references, `CEIL` and separate lines | A real calculation that stays awkward or error-prone after A through E. Formula chips remain a separate non-blocking RM-433 request. |
| Rental calendars, three-day weeks, monthly proration, automatic per diems and rate packs | Manual quantities, estimating conversions, ordinary lines | A deal whose billed periods or entitlements depend on dates or exceptions. Coordinate pay terms with RM-361. |
| Fringe package editor, range controls, complex adjustment stacking | Assign fringes directly or through groups | A payroll breakdown needing shared caps or negotiated bundles the existing editor can't express. |
| Jurisdiction packs, statutory eligibility, uplifts, caps, claims and tax reports | Producer-selected eligible groups and estimated credit | A named programme, rules, example calculation and required application output, plus someone to maintain them. |
| Cashflow, holdbacks, financing, separate currency reports and actuals conversion | Base-currency cost tracking and exported detail | A dated funding schedule or accounting reconciliation that the current report can't produce. |
| Immutable approvals, revisions, multi-phase budgets and producer-only access | Versions, comparison and dated exports. Viewers can read the budget. | A signed baseline, access requirement or delivery process that needs stronger guarantees than locking. |
| PO authoring and approvals, petty cash, payroll import/reconciliation, payments | Expense ledger, existing PO links and manual actuals | A production accountant's recurring transaction flow or required audit trail. |
| Movie Magic interchange, AICP bids, episodic allocation and specialist templates | Feature or blank chart, CSV, JSON and designed reports | A required exchange file, agency form or episode allocation with a sample to verify against. |

## Release checks

1. **Start blank.** Price an unnamed gaffer and a fixed director. Build catering with a manual day count. A producer must be able to explain each amount without setting up a schedule.
2. **Connect the schedule.** Switch to a live source, change the day count, pin and unlink. Check A to C, including units, zero, broken links, preview, undo and reopen.
3. **Compare options.** Duplicate the budget and run D and E. Check overlapping groups, actual spend on an excluded line, scoped print, mixed currencies, rounding and the gross/net totals across F.
4. **Open an older production.** Compare line, fringe, adjustment, grand and cost totals before and after load, save, import and restore. Include legacy Flat/Allow formulas, inactive and locked versions, shared Library edits and trash. No unexplained repricing.
5. **Verify normal use.** Check keyboard, touch, paste, fill, clear, bulk undo, viewer and lock restrictions, shared edits and a 1,000-line budget. Update Help, Dictionary, Formula Book and the current-behaviour manuals.
6. **Record evidence before closing RM-334.** For implementation run `npm run lint`, `npm run test:unit` and `npx playwright test` per [testing policy](../docs/TESTING.md). Cover silent money and persistence failures in tests. Record numbered visual checks, a producer walkthrough and any unresolved discrepancies here. Close only after the numbers reconcile.

### Release record

| Evidence | Result or link |
|---|---|
| Owner decisions for A, D and E | Approved 2026-12-16 |
| Verified build, automated checks and legacy project reconciliation | 2026-12-16 tree on `feature/361-wave3-pay` (Budget fixes committed `0fa109b3`): `npm run lint` green; `npm run test:unit` 207 files / 2437 tests passed; full `PLAYWRIGHT_PORT=3007 npx playwright test` 434 tests: 417 passed, 16 skipped, 1 flaky retried pass (`budget.spec.ts:39` description type-to-edit focus), 0 failed; adversarial non-fast DeepSeek review findings fixed; combined Astra review findings fixed (lock conversion refusal, fixedFee flag/unit type guard, signed excluded spend, dependency disclosure, pay-warning dedupe, CSV ordinary adjustments) plus bounded multi-paste follow-up fixes (atomic fixed-fee/invalid enum batches, renamed creation replay, clipboard formulas, membership dedupe) and batch-aware formula cycle/feedback hardening; covered in `src/lib/__tests__/budgetUnitsFormulas.test.ts`, `budgetGroupScenarios.test.ts`, `budgetExport.test.ts`, `dailyReportReview.test.ts`, `budgetCreation.test.ts`, `budgetScopedCredits.test.ts`, `budgetReconciliation.test.ts`, `e2e/budget.spec.ts`. Version 0.7.9. **UI design pass (2026-12-16, [plans/budget-ui-design-pass.md](budget-ui-design-pass.md)):** Formula Book rebuilt as a three-pane searchable browser (Units included, References/Errors searchable, Copy syntax in Library, Insert in formula fields, narrow picker); Library flattened into the Setup/Definitions + header + table workspace with inline pending drafts (explicit fringe calculation/rate, editable unique currency code before commit, Groups/Units drafts, Escape discard), markup adjustment ledger with gross/net reconciliation, project globals first + collapsible Schedule table, compact General with live preview, aligned Overtime, Units hours only for Time, row menu instead of trash, missing-rate cells; Inspector compact sticky header, Groups/Sections separation, Shared globals, line-only fringe contribution with named group source, inline New group on Line, narrow Version fallback, `⊘` excluded total + Line details note, motion opt-out/inert; docs/Help updated. Verification after UI pass (`67e17ab7`): `npm run lint` exit 0; `npm run test:unit` 2437 passed; full `PLAYWRIGHT_PORT=3007 npx playwright test` 419 passed, 16 skipped, 0 failed (new E2E: Library inline drafts never persist incomplete rows; 42 budget tests green); screenshots `/tmp/ui5-*.png`. **Independent review + owner follow-up (`d82430a6`):** fresh Astra Low review report `plans/budget-ui-independent-review.md` (all 10 findings resolved: ledger scope truth, in-flight edit protection, unit-collision rename guard, friendly unit formulas in Inspector globals, typed Formula Book unit eligibility, dependent draft paste, single-draft guard/drafts preserved, IME guards, combobox a11y, docs/Help); owner decision restored trailing red trash icons and added hover/selected (i) action lanes beside Name for Fringes/Groups/Markups (edit modals). Re-verification: lint 0; unit 2438 passed; budget E2E 43 passed; full `PLAYWRIGHT_PORT=3007 npx playwright test` 418 passed, 16 skipped, 1 flaky retried pass (`e2e/new-cast-naming.spec.ts:171`), 0 failed; screenshots `/tmp/ui6-*.png`. Version 0.7.10. |
| Producer walkthrough, including printed estimate and Cost Report | Pending — needs owner/producer confirmation with evidence; not marked passed |
| Release decision and outstanding issues | Open — room worker deploy required for `SET_BUDGET_VERSION_EXCLUSION`; see handover |

### 446 inspector / 445 MCP status

- **RM-446** implemented alongside D/E and closed on the roadmap: optional collapsible Budget inspector (Groups/Fringes, version-wide inclusion vs selected-line membership, subtotal/net preview, shared Library edit labels, overlay on narrow screens), shared group/fringe create/edit forms in sheet pickers, inspector and Library, explicit fringe calculation/value (no silent 0%), unknown paste review together, Globals created in both Library and Inspector (same validation after UI pass), one-batch create+attach undo; no sliders. E2E covers both inspector creation and the sheet picker unknown-name confirm/Cancel flow.
- **UI design pass** (owner-requested Astra reviews + saved brief): see `plans/budget-ui-design-pass.md` and ROADMAP 334; implemented in the 2026-12-16 UI batch with screenshots `/tmp/ui5-*.png`.
- **RM-445** (2026-12-16): Astra review report saved at `plans/mcp-review-445.md`; fresh-agent disposable-project exercise succeeded for cast Board IDs (`1`/`2`) + tagging scene 1 and saved `MCP Exercise Report` with nested `days → scenesOfDay` repeat/scoped fields (formula/arithmetic unsupported; no render tool; read-back proves structure only). Verified fixes landed: corrected `create-cast-members` skill + new `author-report-designs` skill, MCP conventions/API/README alignment, `make_report_block` live-registry types incl. `budgetTable`, derived schema + `ReportCellMerge`/`ReportCellStyle`/`ReportPageSetup` (144 actions/59 entities). Still open: report validator + token composer + bounded render/eval probe, full reachable-type closure + plural schema lookup, app-side scoped reads, controlled before/after multi-day/undo/reload experiment (see report).

### Manual checks before release (eyes-on, not automated)

1. Budget sheet → paste an unknown Fringe name into a line: the create modal opens, Cancel leaves no row change, Create attaches once and a single Undo removes both.
2. Budget sheet → select a line → open the Inspector: version inclusion and selected-line membership read as separate controls; narrow width shows the same content in an overlay; dark theme buttons and warning copy stay legible.
3. Budget → Adjustments: a Credit marked as an estimated incentive previews gross, estimated incentives and net; the sheet summary and Cost Report label the gross spend basis.
4. Daily Report → Review & confirm: the header reads “Day 1”, contradictions appear first with the close-and-correct action, warnings group by cause with counts and names, and the acknowledgement stays explicit.
5. Daily Report → Pay: a missing-facts row shows its issue inline without hover; Costs remains opt-in; Pay agreements empty state offers Choose department or person.
6. Print a line-detail budget and export CSV from a version with an excluded group: excluded lines are absent and category/account/total rows reconcile.
