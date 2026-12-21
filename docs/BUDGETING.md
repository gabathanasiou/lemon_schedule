# Budgeting & cost tracking — master manual

Status: **RM-334, phases 1 to 3 and version comparison shipped.** This manual describes current calculations and storage. Read [Budget V1](../plans/budget-v1.md) first for remaining scope, decisions, release checks and parked requests. See [surfaces](BUDGETING-SURFACES.md) for controls and [cell math](CELL-MATH.md) for formula entry.

## 1. Decisions (standing)

- **No AI in the app.** No model calls/prompts/generated content/branding; the debug bridge/MCP is the agent seam.
- **Top-level Budget tab** with `Budget` / `Cost Report` / `Expenses` /
  `Library` — all live. Viewers see the project budget (share copy remains).
- **Fixed three levels** — Category (top sheet) → Account (cost report) → Line
  (detail). No arbitrary nesting.
- **Money is integer minor units (cents)**; percentages/quantities plain numbers; half-up rounding once at the line boundary; no float dollars. **Typed/pasted/imported money goes through `parseMoneyInput`/`parseMoneyInputs`** (396): `12,50` → 1250 cents, `1.234,56`/`1,234.56` → 123456; malformed (`12O.00`) and single-separator 3-digit ambiguity (`1,250`, `1.234`) are rejected; blank/zero/clear distinct; overflow past `Number.MAX_SAFE_INTEGER` rejected. Grids/modals validate the whole operation before dispatch — one bad cell rejects it with one shared floating `BudgetFeedback` message near the cell (no layout shift, ~4 s, Esc dismisses; stored formula errors stay in the cell); CSV `errors` reject the whole import. `parseMoney` throws (blank = 0); new code uses result APIs.
- **Per-line currency from day one.** Base currency + symbol in settings, a
  currency table, a per-line currency and optional `fxRate`; line amounts
  display in their currency, account/category/grand totals convert to base.
  A missing rate is a warning and contributes 0 — never a silent 1:1.
  **A NEW budget's base currency follows the project timezone** (item 354:
  `currencyForTimeZone`; existing budgets are never migrated — Library overrides).
  **Base identity (RM-423):** only the chosen base defaults to 1; switching base requires
  confirmation, rebases usable saved FX without rounding (old base implied 1) or clears rates when
  no cross exists, and never converts line amounts or guesses legacy saved `USD=1` rows. Base/last
  currency deletion and non-1 base rates are refused at the reducer. Settings/library are shared
  across versions: an active locked version refuses these writes, but changing them from another
  unlocked version still affects locked versions.
- **Templates:** Blank, Feature and From schedule. Commercial/AICP stay later.
  **Generated lines are live-linked**; pin per line; lock stops edits and pins
  linked quantities, but formulas (e.g. `SHOOT_DAYS`, `LINK_QTY`, line refs)
  still recalculate live — lock is not a frozen financial snapshot.
- **Budget versions are a third independent axis** (schedule / calendar /
  budget): chart/library shared, lines and scenario exclusions per version; Create/Duplicate clone
  copy-on-write. **Package D (RM-426 option A):** each version stores
  `excludedSections` (ATL/BTL/Post/Other rollups) and `excludedGroups` (custom
  tag ids); any exclusion wins (a custom group never restores an excluded
  section). Legacy shared built-in `group.inBudget: false` exclusions migrate
  into every version once; explicit empty arrays survive reload; duplicating a
  version copies exclusions, blank versions start included. Exclusion changes go
  through `SET_BUDGET_VERSION_EXCLUSION` (locked versions refuse; new action type
  needs the room worker redeployed for realtime rooms). Library owns group
  definitions/colours only — inclusion is NOT editable from the shared Library;
  it lives in Inspector → Version (Sections and custom Groups are distinct).
  Excluded lines stay visible and muted with reasons (`included`,
  `exclusionReasons`); included-only account/category/grand totals, fringe
  ranges, cutoffs, markup bases and markups recompute through `computeBudget`.
  Line refs stay bound to excluded source lines' effective values and are
  disclosed (`excludedDependencyLineIds` / `excludedReferenceDependencies`,
  named via `excludedDependencyLineNames` in the sheet total tooltip, inspector
  selected-line card and line dialog). Recorded spend on excluded lines is
  flagged (`recordedSpendCents`, `excludedWithSpend`,
  `excludedSpendCents`/`excludedSpendLineIds`/`excludedSpendAccountIds`) using
  the signed Cost Report basis (actual/paid + non-PO committed + open/partial
  PO remaining; refunds reduce; activity tracked separately so fully refunded
  lines still flag); line-detail prints and Budget CSV omit excluded lines so
  rows reconcile with included totals. Cost Report keeps
  actuals/commitments/EFC visible with budget 0 on excluded lines (variance
  flags overspend), never hiding invoices. Scenario read models live in
  `groups.ts` (`groupSummaries`, `planBudgetGroupToggle`,
  `combinedGroupSubtotalCents` — overlapping lines count once).
- **Schedule links are live, with no automatic sync.** `source` lines derive quantity at read time; `qtyOverride` pins it (`rateOverride` is an agent/data seam); locked versions pin linked quantities. **Display and charge the effective qty** (`lib/budget/lineQty.ts`, 397): `budgetQtyState` reads effective qty/mode (formula | linked | pinned | manual) + schedule qty from `computeBudget`; `commitBudgetLineQty` is the ONE write seam — linked lines (following OR pinned) always write `qtyOverride` on every edit, formula lines refuse inert numeric edits (type `=` on a sheet Qty/Rate/X cell; typing a number replaces the formula atomically via `replaceFormulaWithNumber`, clearing it and pinning a linked Qty; backing value untouched), unpin follows schedule, zero is a real value, locked/no-op/invalid return null. Delete on a live linked Qty unlinks keeping the charged qty as manual. Manual **review sync** (348, §4) only refreshes stored snapshots, adds missing sources and resolves dead links — never rates; **schedule freshness and rate review are separate read models** (`priceReview.ts`, 411, §4).
- **Reports use the Reports Designer engine**: one `budgetTable` leaf + budget
  collections/fields; no second report engine. Modes are `topsheet` /
  `accounts` / `lines` / `costReport` / `comparison`; `hotCost` / `cashflow`
  fall back to `topsheet` until their engines land.
- **Formula input is a small safe arithmetic evaluator** with safe functions
  (ROUND/MIN/MAX/ABS/CLAMP), `LINK_QTY` (this line's live schedule qty) and
  line references `@<lineId>.<Property>` (`Qty|Rate|Mult|Total`, usable in
  Qty/Rate/Mult formulas, never in globals) — not the rich-text token editor,
  no `eval`, no JS evaluation. **The editable grid is the shared
  `InlineGlideTable`**; report/print tables are DOM. Typing `@` on a manual/linked Qty cell (no formula) opens the separate schedule-source picker.
- **`NumberInput` is the one numeric primitive**; `MoneyField`/`PercentField`/`MultiplierField` are thin app adapters (`components/budget/fields.tsx`) — `MoneyField` uses `parseMoneyInput` (inline error, prior kept); `parseBudgetQtyInputResult` is the strict qty parser (non-negative plain numbers; negative clamps 0; malformed/blank error); **`parseBudgetMultiplierInputResult` (396/416) is the strict X parser** (accepts `0`, `1`, `1.5`, `.5`, surrounding whitespace; rejects blank, negatives, letters, commas, internal spaces, exponents, multiple dots, signs, trailing junk; never transforms). `commitBudgetLineMultiplier` is the ONE X write seam (refuses formula X/locked/read-only/unchanged); `validateBudgetMultiplierEdits` validates every X cell before dispatch (floating `BudgetFeedback`, nothing changes on failure). Line modal `MultiplierField` (**Multiplier**, same parser/inline error, Escape reverts).
- **Budget is project state** — undoable, synced, shared, in `.lemon`. A
  viewer or shared file sees it; do not claim secrecy (§6).

## 2. Vision — "the budget that knows your schedule"

Lemon already owns the stripboard, calendar, DOOD, crew roster, calls,
locations, elements and report designer. The loop we own:

```
stripboard/DOOD/crew roster ─► Budget ─► Reports (Top Sheet, Account Detail, Cost Report, prints)
        (quantities, rates, OT)  │ budget vs actual
        Day Manager expenses + overtime ─► Cost Report (Actual · Committed · ETC · EFC · Variance)
```

Phases 1-3 cover the loop; phase 4 is advanced (compare, cashflow, incentives).
**Non-goals (v1):** payroll processing, bank payments, cards, receipt storage,
tax filing, AI, MMB binary import, episodic amortization, AICP bid forms.

## 3. Domain model (shipped)

Canonical types live in `src/types.ts` (no parallel budget types). Additions
are optional — projects without a budget need no migration.

```ts
Project.budget?: Budget;              // undefined until the user creates one
Budget {
  categories; accounts;               // shared chart of accounts
  fringes; fringeRanges; groups; globals; units; currencies; markups; settings;
  versions; activeVersionId; versionTrash?; createdAt?; updatedAt?;
}
BudgetLine {
  id; accountId; description; kind?;
  qty; unit; rateCents; multiplier;                       // money in cents
  qtyFormula?; rateFormula?; multiplierFormula?;
  currency?; fxRate?;
  fringes?; fringeRangeId?; groups?;
  locationId?; setId?; phase?; startDate?; endDate?; capCents?; notes?;
  etcCents?; etcReason?; approvedOverageCents?; original?; // reserved for phase 2/4
  source?; qtyOverride?; rateOverride?;
  fixedFee?;                                              // A: new fixed deals (missing = legacy)
  conversion?: { fromUnit; toUnit };                      // A: explicit linked-unit conversion
  sort;
}
BudgetVersion { id; name; createdAt; updatedAt; lines; settings?; locked?; lockedAt?; note? }
BudgetFringe { id; name; calc: 'percent'|'fixedPerUnit'|'flat'; percent?; amountCents?;
               cutoffCents?; basisUnit?; groups?; posting?; color?; notes? }
BudgetGroup { id; name; color?; inBudget?; notes? }
BudgetGlobal { id; symbol; description?; unit?; value?; formula?; system? }
BudgetUnit { id; name; plural; type: 'time'|'quantity'|'flat'|'percent'; hours?; color? }
// Default units: Day 10h, Week 50h, Hour 1h, Month 200h, Each, Flat, Allow, %.
// Existing budgets receive missing Month/Each once (unitsVersion marker); edits survive.
BudgetCurrency { code; symbol?; rateToBase? }
BudgetMarkup { id; name; kind: 'markup'|'discount'|'charge'|'credit';
               calc: 'percent'|'flat'; percent?; amountCents?;
               appliesTo?: { all?; categories?; accounts?; groups? }; except?;
               marksUp?; compound?; estimatedIncentive?; capCents?; capType?;
               discountPercent?; sort }
BudgetSettings { currency; currencySymbol?; decimals: 0|2; negativeStyle?;
                 fringePosting?; ratesSyncedAt?; templateKey?; locked?; notes? }

// Cost tracking (phase 2) — project state, never a per-day ledger.
Project.expenses?: Expense[];         // filters by dayDate/dayNumber in Day Manager
Project.purchaseOrders?: PurchaseOrder[];
Expense { id; date; description; accountId?; lineId?; vendor?;
          amountCents; currency?; method; status; poId?; receiptUrl?;
          notes?; dayDate?; dayNumber?; createdAt?; updatedAt? }
PurchaseOrder { id; number; vendor?; description?; issuedDate?;
                accountId?; lineId?; amountCents; status; notes? }
// status: planned | committed | actual | paid | void
// method: card | cash | cheque | transfer | payroll | pettyCash | other
// PO status: open | partial | received | cancelled
```

Defaults (`lib/budget/model.ts`): units Day/Week/Hour/Flat/Allow/%, currencies
USD (rate 1), EUR and GBP (no default rate), four groups (ATL/BTL/Post/Other),
settings USD / symbol `$` / whole units / minus negatives / topsheet posting.

### Invariants
- A line belongs to one account; an account to one category. `number` is a
  label, not a reference; ids stay stable. New numbers follow the highest.
- Deleting an account either reassigns its lines (`reassignToId`) or deletes
  them explicitly; never orphan. Deleting a category deletes its accounts and
  their lines in every version.
- All money fields are cents; never store a float dollar amount. Line totals
  are computed in the line's currency and converted to base cents.
- The chart/library is shared by every version. A version's `lines` array is
  the only per-version data; never clone the chart per version.
- `makeBlankProject` never creates a budget; `migrateBudget` normalizes arrays
  and defaults on every LOAD but never auto-creates one.
- **A locked active version is frozen at the reducer too** (`isActiveBudgetVersionLocked`, `store/actions/budget.ts`): budget content mutations (chart, lines/links/pin, library, settings, template/import) are refused as defense-in-depth; version management (lock/unlock, select, create/rename/duplicate/delete/restore) stays allowed.
- **Library deletion is guarded across versions** (`lib/budget/libraryReferences.ts`, 425): active-only line references confirm and clear in the same batch/undo, while removal is blocked (with accurate where-used counts) when it would leave dangling references in inactive/locked/trashed versions, shared `fringe.groups`, or an in-use fallback unit (`unit-flat`); the Library UI also blocks deleting the active base currency or last currency (RM-423 owns the reducer guard). Markups keep their normal all-version delete warning; inactive versions are never rewritten. Deleting a project global is blocked while any line formula (active, inactive or trashed versions) or another global formula uses it; the confirm names the versions/usage. Renaming a project global applies an exact-token cascade to dependent globals and line formulas in every unlocked version (one undo) and is blocked if a locked version references it.
- **Expense allocation is line-first** (`lib/budget/expenseAllocation.ts`, 398): valid active-version line under an existing account wins, else valid `expense.accountId`, else project Unallocated. Same-account recommit keeps the line (no `lineId` key sent); a different account or explicit Unallocated clears an incompatible line only after confirmation (account-level allocation); unknown pasted/typed account text rejects the whole batch. `resolveExpenseAccount` is shared with the Cost Report and ledger filters (`expenseLedger.ts`).

### Overtime (RM-361)
Read [Daily Report pay](DAILY-REPORT-PAY.md). Preserve legacy policies, `DayMeta.overtime`
and posted expenses. New reports use captured terms; computed OT never posts expenses.

## 4. Engine (`src/lib/budget/`)

Pure, framework-free, Vitest-covered. No barrel in phase 1 — modules import
each other directly.

| Module | Responsibility |
| --- | --- |
| `src/types.ts` | Canonical budget shapes (§3) |
| `model.ts` | Factories, defaults, `nextBudgetNumber`, version clone/active/settings, `pruneBudgetVersionTrash`, `migrateBudget` |
| `formula.ts` | Safe tokenizer/parser/evaluator; `#REF!`/`#DIV/0!`/`#VALUE!`/`#CYCLE!`; `formulaSymbols`; system/context registries (`SYSTEM_GLOBAL_DEFS`, `LINK_QTY`, `FORMULA_FUNCTIONS`); token-aware `normalizeFormulaExpression`/`renameFormulaSymbol`; line-ref label/display/serialize for `@<lineId>.<Property>` (`Qty|Rate|Mult|Total`; `buildFormulaLineRefLabels`, `formulaDisplayExpression`, `formulaSerializeExpression`, unknown/incomplete property rejection); `resolveLinePropertyGraph` (iterative memoized effective Qty/Rate/Mult/Total property graph over line+property nodes, cycle/error propagation) + `findLineRefCycle`; `rateMajorToCents`; `evaluateGlobals` (error propagation, reserved names) |
| `formulaLinePicker.ts` | Pure two-stage `@` picker helpers: line-query/property-query detection, account-grouped line entries (`@Label.` stage-1 insert), compact `.Qty/.Rate/.Mult/.Total` property suggestions with live values, property edit/re-pick completion and display→canonical serialization (`serializeFormulaLineDisplay`, `@ Reference a line…` / `Another line’s Qty…` actions) |
| `libraryReferences.ts` | **ONE Library deletion-safety read model (425)**: cross-version/fringe/fallback/global-dependency/markup reference analysis, active-only cleanup plan, reducer remove guard; never rewrites inactive versions. Also global where-used (`analyzeBudgetGlobalUsage`) and exact-token rename cascade (`planBudgetGlobalRename`, blocked by locked versions) |
| `libraryInputs.ts` | Pure Library grid/global validation: strict decimals/money, symbol rules (unique uppercase, reserved system/function/`LINK_QTY`), `commitBudgetGlobalEdits` (number or `=formula`, replacing a formula with a number clears it), atomic batch dry-run via `evaluateGlobals` |
| `starterGlobals.ts` | **Budget V1 package B**: 8 optional producer-assumption definitions (`CREW`, `DAILIES`, `CAST`, `EXTRAS`, `GUESTS`, `MEALS_PER_DAY`, `PER_DIEM`, `OT_MULT`), collision preview (`planStarterGlobals`), strict value parsing (`parseStarterGlobalValue`) and atomic additions builder (skip existing symbols, never overwrite or duplicate) |
| `calc.ts` | **`computeBudget(project)`** — the ONE read model: line maths, fringe/markup application, category/account/grand totals, errors, link counts, `totalsIncomplete`/`formulaErrorCount`/`formulaErrorLineIds` for formula errors (incl. propagated refs/LINK_QTY/domain errors) |
| `fringes.ts` | `roundHalfUp`, fringe applicability/amounts, range bases |
| `scheduleSync.ts` | `computeScheduleQuantities`, `scheduleQtyFor`, `computeSystemGlobals`/`computeSystemGlobalsDetailed` (advertised globals always finite; missing dates 0 + hint), `lineLinkQtyContext`/`canOfferLinkQty` (LINK_QTY context), `lineBaseQtyState`, `lockBudgetVersion`, the canonical source key/description/account map |
| `diff.ts` | **`computeScheduleBudgetDiff(project, versionId)`** — the ONE review-sync read model: add/update/remove/keep/check rows grouped category → account → department → line, before/after totals, the apply payload; `prioritizeScheduleDiffForReview` puts actionable categories/accounts/departments first |
| `format.ts` | `formatMoney`, strict money input `parseMoneyInput`/`parseMoneyInputs` (+ throwing `parseMoney` wrapper): exact integer cents, no float, blank/zero/clear policies, half-up rounding, overflow rejected, whole-batch failures indexed for cell naming; `formatPercent`, `currencySymbolOf` |
| `lineQty.ts` | **ONE qty seam (397)**: `budgetQtyState` (effective qty/mode/scheduleQty), `commitBudgetLineQty` (linked always writes `qtyOverride`; formula refuses; unpin follows schedule), `parseBudgetQtyInputResult`/`parseBudgetQtyInput` strict plain-number parse (negative clamps 0) |
| `formulaEntry.ts` | **ONE line-formula validation/preview/write seam** (`validateFormulaDraft`, `previewFormulaDraft`, `commitFormulaToLine`, `replaceFormulaWithNumber`): same evaluator, globals, line-property graph, `LINK_QTY` context and `rateMajorToCents` conversion as `calc.ts`; normalizes symbols on commit; property refs allowed in Qty/Rate/Mult formulas, rejected in globals |
| `budgetNumber.ts` | **ONE multiplier seam (396/416)**: `parseBudgetMultiplierInputResult`/`parseBudgetMultiplierInput` strict non-negative plain-number parse (blank/negative/malformed errors), `commitBudgetLineMultiplier` (refuses formula X/locked/readOnly/unchanged), `validateBudgetMultiplierEdits` batch validation (names input/line, rejects whole batch) |
| `expenseAllocation.ts` | **ONE allocation module (398)**: `resolveExpenseAccount` line-first (shared by costReport + ledger filters), `resolveExpenseAccountInput`, `planExpenseAccountChange`/`planExpenseLineChange`/`planExpenseAccountBatch` (same account keeps line; different/Unallocated clears after confirm; unknown account rejects whole batch; patches only `accountId`/`lineId`) |
| `priceReview.ts` | **ONE review-status read model (411)**: `computeBudgetReviewStatus`, `classifyLinePrice`, `pricingReviewLabel`/`Breakdown`, `RATE_REVIEW_FILTER_TAG` (`#rate-review`), `add/remove/toggleFilterTag`; pure, never writes |
| `lineDialog.ts` / `nodeDialog.ts` | Line dialog tab badges/summary chips + error-to-tab routing; node rollup metric filtering (real zeros stay, unavailable metrics omitted) |
| `reportDesignNames.ts` | Deterministic unique save-design names (`base`, `base (2)`…), menu label shortening, explicit replace-target lookup |
| `expenseLedger.ts` | Pure ledger filters (`filterExpenseLedger`/`matchesExpenseFilters` — account filter uses `resolveExpenseAccount`), filter chips/clear helpers, `expenseAllocationSummary` (Unallocated/account-only/line + stale-ref warnings + `No PO`) |
| `templates/index.ts` | `templateBudget('blank'|'feature')`, feature chart, 10% contingency markup |
| `templates/fromSchedule.ts` | Preview counts + `buildBudgetFromSchedule` |
| `reportTemplates.ts` | Five transient `ReportDesign`s (Top Sheet, Account Detail, Budget Health, Cost Report, Version Comparison when two versions exist) |
| `export.ts` | CSV + lossless JSON export, JSON import/parse, filename, cost-report CSV |
| `expenseCsv.ts` | Expense CSV export + tolerant import (aliases, unmatched → Unallocated) |
| `costReport.ts` | **`computeCostReport(project, {asOf, from, to})`** — the ONE cost read model: Actual/Committed/ETC/EFC/Variance/% used rows + expense/day rollups; posts expenses through `resolveExpenseAccount` |
| `gridRows.ts` | Budget sheet rows (`buildBudgetRows`, accepts the shared `reviewStatus` for the `#rate-review` tag) + display-only filter (`filterBudgetRows`) + collapse (`collapseBudgetRows`) + `collapsedRowAnchorLookup`/`budgetGridPresenceScope` (version-scoped presence) + `varianceLabel` (`On budget` for zero) — never a component-side matcher |
| `columnLayout.ts` | **ONE Budget/Cost column layout + priority model (407)**: keys, labels (Mult, Currency), designed/compact widths, groups, descriptions, `CORE_PRIORITY_MAX = 1`, designed sheet widths (962/1150), 402 View specs (`glideColumnSpecsFromLayout`) |
| `responsiveColumns.ts` | Rail auto-collapse threshold only (`shouldAutoCollapseRail`); sheet columns always stay visible (horizontal scroll when narrow), superseding the 407 responsive subset/Show-all pref |
| `summary.ts` | **Compact summary read models (407)**: `buildBudgetSummaryModel`/`buildCostSummaryModel` — headline, chips, variance badge (`On budget`/`↓ under`/`↑ over`), quiet `Incomplete` warning (label, count, title) when formula errors exclude lines from totals, breakdown lines, scope/export notes, definitions; canonical compute fields only |
| `headerSpan.ts` | **Band-heading span fallback (407/R3)**: `resolveBudgetHeaderLayout`/`resolveCurrentBudgetHeaderLayout` — merged only while `item,qty,unit,rate,x,cur` are contiguous in the resolved visible order, else single heading in the first visible member, blank structural cells; none when all hidden |
| `rates.ts` | Manual FX sync: Frankfurter (keyless ECB) fetch, reciprocal `rateToBase`, `applyRatesToCurrencies`, stamp formatting |
| `formulaBook.ts` | ONE registry for formula autocomplete + the book (system/project globals, line context `LINK_QTY`, safe functions; live values/errors/missing-date hints; fragment/insert helpers) |
| `statusTones.ts` | ONE status→tone map for Glide status cells (expense + PO lifecycles) |
| `overtime.ts` | **`computeDayOvertime`** — policy resolution (project → day → dept → person), actual hours, guarantees, tiers, 6th/7th day, crew/cast/department rows, post-to-expenses builder |

Not built yet: binary/MMB import.

### Line maths (exact)

```
qty        = fixed-fee line (fixedFee === true && unit type flat) ? 1
             : qtyFormula (refs/LINK_QTY) else
               line.source ? (qtyOverride ?? convert(scheduleQty, conversion))
                           : (qtyOverride ?? qty)
multiplier = fixed-fee line ? 1 : multiplierFormula else line.multiplier
rateMajor  = eval(rateFormula)          // NORMAL money units: =500 -> 500
rateCents  = rateFormula ? rateMajorToCents(rateMajor) // x100, roundHalfUp once
             : line.rateOverride ?? line.rateCents
rawBase    = unit.type === 'percent'
             ? qty * rateCents * multiplier / 100
             : qty * rateCents * multiplier
localBase  = rawBase capped by line.capCents when set   // roundHalfUp at this boundary
fx         = line.fxRate > 0 ? line.fxRate
             : same currency ? 1
             : currency.rateToBase > 0 ? currency.rateToBase
             : 0 + "Missing FX rate" warning
baseCents  = roundHalfUp(localBase * fx)
fringeCents= roundHalfUp(localFringeCents * fx)
totalCents = baseCents + fringeCents
```

- **Package A pricing:** `fixedFee` alone marks new Flat/Allow deals (Rate charged once; Qty/Mult inactive and read 1 in formulas/refs/export; edits refused; dormant Qty/Mult formulas ignored for charging and dependency disclosure). Legacy lines without the flag keep multiplying exactly as saved, including duplicates/import/restore. `planFixedFeeConversion` previews switching an existing line: Rate becomes today's line subtotal before fringes, rate formula/override replaced, dormant Qty/Mult inputs kept but inactive. Linked lines convert schedule days to a time unit only through `conversion` after a before/after confirmation (`quantity × source hours ÷ target hours`, full precision; `planScheduleUnitConversion`); missing/zero/incompatible units explain and never fall back to 1:1. `unitChangePatch` clears conversion on label change and resets dormant inputs when leaving a fixed fee. Hours edits in Library confirm affected conversions, fringe bases and formulas (`unitHoursDependencies`); changing a unit's Flat-vs-other type is refused while fixed-fee deals reference it across any version/trash (`commitBudgetUnitEdits` guard). Locking (`lockBudgetVersion`/`LOCK_BUDGET_VERSION`) refuses while any charged linked conversion/source cannot resolve (real zero still pins 0) instead of freezing a fabricated 0 pin. Hours/zero/incompatible failures on fixed-per-unit fringe conversion mark totals incomplete.

- **Rate formulas use normal major currency units** (`=500` → £500, `=250.25 * 2` → £500.50); `rateMajorToCents` converts once at the shared money boundary (same conversion for preview, line dialog, sheet, totals, Cost Report, reports and exports). The old cents-based rate formulas are superseded — no compatibility mode/migration; old expressions now mean major units.
- **Line properties:** `resolveLinePropertyGraph` resolves each line's four effective properties in the requested version BEFORE filtering/sorting, iterative/memoized over `(lineId, property)` nodes: **Qty** = formula else pin/live/manual; **Rate** = `rateFormula` in normal major units via `rateMajorToCents` else override/stored; **Mult** = `multiplierFormula` else stored; **Total** = the line's local base total in normal major units of the line (unit/percent × Qty × Rate × Mult, cap and half-up rounding included; before FX, fringes and markups). `@<lineId>.<Property>` is legal in Qty/Rate/Mult formulas and follows the target's effective property; dependencies are line+property nodes, so cycles across any properties are `#CYCLE!`, missing lines/properties `#REF!`, and dependency errors propagate. Project globals never accept line refs or `LINK_QTY`.
- **Errors propagate, not zero-on-error:** a formula error sets the charged field to 0 for display and adds `Qty #REF!` / `Rate #VALUE!` / `X #VALUE!` to line errors; dependents (line refs across any property, global formulas) receive the same error instead of a plausible zero; `calc.ts` marks the line and sets `model.totalsIncomplete = true`, `formulaErrorCount` and `formulaErrorLineIds`. Surfaces: Budget/Cost summary bar shows a quiet `Incomplete` pill + breakdown note (“Totals exclude N line(s) with formula errors — fix the flagged cells”); reports/print show an `Incomplete totals — N line(s) with formula errors` strip; Budget CSV appends a trailing `Notice: Incomplete totals - N line(s) with formula errors; fix flagged formulas` line (healthy CSV unchanged). Never a valid-looking total. Errors are values + messages, never thrown.
- Round only at the line boundary; sum integer cents after.
- `localBaseCents`/`localFringeCents`/`localTotalCents` stay in the line's
  currency; `baseCents`/`fringeCents`/`totalCents` are base cents.
- Account/category totals sum included line totals. **Package E (RM-334):**
  markups operate on INCLUDED lines in base currency; scope matches ANY
  selected category/account/group (custom line tag id or built-in section kind),
  counts each line once, respects `except`, and an explicit empty/missing scope
  contributes zero with an explanation — never reverts to whole budget. Scoped
  flat amounts apply once when the scope matches; new scoped adjustments are
  non-compounding in V1. Legacy whole-budget compounding is preserved.
  **Estimated incentives** are Credit rows with `estimatedIncentive: true`
  (ordinary credits keep legacy treatment until deliberately reclassified):
  `subtotal = included base + fringes`; `grossTotal = subtotal + ordinary
  adjustments`; `estimatedIncentive = signed sum of incentive rows`;
  `netTotal = grossTotal + estimatedIncentive`; `grandTotal = netTotal`,
  `markupCents = all signed adjustments` (existing fields keep their meaning).
  Estimated incentives never feed their own or another adjustment's base.
  Cost Report Budget/EFC/variance compare actual spend against **gross**
  (`grossTotalCents`), never against estimated incentives (no expense/receipt/
  commitment is created). Gross, estimated incentives and net are reconciled in
  summary/KPIs, print report rows, comparison, report fields
  (`budgetGrossTotal`, `budgetEstimatedIncentives`, `budgetNet`,
  `budgetGrandTotal` = net), Budget CSV (signed ordinary adjustment rows and a
  resulting Grand total whenever nonzero ordinary adjustments exist; gross /
  estimated incentives / net rows for incentive budgets; otherwise unchanged)
  and JSON round-trip; Cost Report summary/CSV label the gross spend basis.
- Package D: excluded categories/lines contribute 0 to account/category/grand
  totals/KPIs; excluded rows remain visible and muted with a reason. Group
  `inBudget` on the shared group is legacy-migration input only.
- Every computed line carries `fringes` (id/name/cents/percent), `errors`,
  `linked`, `pinned` and `scheduleQty` so the UI/report can explain a number.
- The sheet and line dialog render `computed.qty` (effective) — never the
  stored `qty` snapshot; an edited linked qty is always `qtyOverride`.

### Fringes (exact)

- **A fringe applies to a line when the line names it (`line.fringes`) OR the line shares one of the fringe's groups (`fringe.groups` → `line.groups`).** `fringeAssignment` is the ONE direct/group/applied read model for pickers, checklists and inspectors; every surface displays the applied fringes (direct + group-derived) while picker commits store only explicit direct memberships (`directFringeSelection`) so group-derived assignments stay implicit. Percent: `roundHalfUp(min(base, cutoffCents ?? base) * percent / 100)`; fixed per unit: `roundHalfUp(amountCents * effectiveQty * effectiveMult converted to basisUnit)` when a time `basisUnit` is set (effective Qty×Mult, fixed-fee = 1×1; conversion failure contributes 0 + line error), else legacy `roundHalfUp(amountCents * line.qty * line.multiplier)` (fixed-fee = 1); flat: `roundHalfUp(amountCents)` once per line. Example: €2/hour basis on five Day (10h) units = 50h × €2 = €100.
- **Fringe ranges:** lines sharing a `fringeRangeId` are summed for the percent base; a percent fringe applies ONCE over that range sum, attached to the FIRST line (by computed line order), and 0 to the others; fixed/flat stay per line. No range-editor UI (data field live for imports/agents). Posting (`topsheet`/`category`/`account`) is stored/editable, but totals always show fringes as their own column and roll into account/category totals.

### Globals / formulas

- Grammar: numbers, `+ - * /`, parentheses, unary minus, global symbols, safe functions `ROUND/MIN/MAX/ABS/CLAMP/CEIL` (arity-checked), unit-aware `HOURS(unit)` and `CONVERT(value, fromUnit, toUnit)` (unit args are stable `@<unitId>.Unit` refs displayed as current unit names: `HOURS(Day)`, `CONVERT(LINK_QTY, Day, Hour)`; missing/non-time/zero-hours units explain errors and never 1:1), `LINK_QTY` and line references `@<lineId>.<Property>` where property is `Qty|Rate|Mult|Total` (Qty/Rate/Mult formulas only; canonical suffix case-insensitive input normalized to `Qty|Rate|Mult|Total`). No arbitrary property access, no JS `eval`. Unit names may not collide with globals/reserved symbols; referenced units cannot be deleted (`libraryReferences.ts`).
- Errors: unknown symbol/deleted line/`LINK_QTY` without a valid source → `#REF!`; circular dependency → `#CYCLE!`; division by zero → `#DIV/0!`; syntax/arity/non-finite/negative Qty or Mult → `#VALUE!`. Project globals may reference other globals; a failed dependency's error propagates and its symbol is absent from `values` (never used as 0 downstream). All errors are values + messages, never crashes.
- **System globals** (`SYSTEM_GLOBAL_DEFS`; read-only, recomputed from the active schedule/calendar; advertised keys only — `WRAP_DAYS`/`WRAP_WEEKS` are hidden placeholders until a wrap window exists). Advertised globals always resolve to finite numbers; **missing calendar dates → 0, never `#REF!`/absent** (missing-date hints are informational):
  - `SHOOT_DAYS` = production-day count in the active schedule.
  - `PREP_DAYS` = elapsed calendar days `prepStart`→`productionStart` when both set, else 0 (not working days); `PREP_WEEKS` = `round(PREP_DAYS / 5, 1)`.
  - `POST_WEEKS` = `round(days(last production day or productionStart → postEnd) / 5, 1)` when anchors are set, else 0 (no `POST_DAYS` global is advertised).
  - `TOTAL_WEEKS` = full active-calendar span in weeks, `round(days / 7, 1)`: start = `prepStart` else `productionStart` else earliest scheduled production-day date; end = `postEnd` else last scheduled production-day date else `productionStart`; includes prep + production + post; 0 with no boundaries.
- **`LINK_QTY`** (reserved context symbol; `lineLinkQtyContext`, Qty/Rate/Mult on this line only, never a project global): this line's live schedule quantity before pin or formula; requires a valid schedule source — healthy zero stays 0, absent/broken source gives `#REF!` (never a plausible zero). Precedence: formula > pin > live/manual. To fix a quote, clear the formula then type Qty on the linked line (a pin holds it); a shared fixed assumption is a numeric project global.
- **Line references:** stored canonically as `@<lineId>.<Property>` inside `qtyFormula`/`rateFormula`/`multiplierFormula` (`Qty|Rate|Mult|Total`; `Rate` = target effective rate in normal major currency units; `Total` = target local base major units incl. percent/cap/rounding, before FX/fringes/markups; never names/labels, no cross-version links, never in project/system globals). Display renders `@<Line Label>.<Property>` via `buildFormulaLineRefLabels`/`formulaDisplayExpression`; `formulaSerializeExpression`/`serializeFormulaLineDisplay` map back to ids and reject edited/unknown/incomplete ref text (no silent `.Qty` default, no silent rebinding; incomplete `@Label.` or `@Label.Foo` blocks commit with a message). `resolveLinePropertyGraph` resolves line+property nodes in the requested version BEFORE filtering/sorting, iterative/memoized; missing target/property → `#REF!`, direct/indirect cycle across any properties → `#CYCLE!`, dependency error propagates; `findLineRefCycle` rejects a new cycle before commit. Lifecycle: line ids are stable (rename/move preserves), duplicating a line keeps its targets, duplicating a version remaps refs to the copied lines, deleting the target leaves a repairable `#REF!`; clipboard is values-only; paste/fill/clear skip formula cells; multi-cell formula commit/fill validates every target first (one invalid target rejects the whole fill, no partial writes; refs remain absolute to their bound line) and one edit/fill = one undo. Picker UI is `formulaLinePicker.ts`: two-stage `@` (account-grouped searchable line picker → compact `.Qty/.Rate/.Mult/.Total` property list with current values; typing `.` reopens); grouped menu also offers `@ Reference a line…` / `Another line’s Qty…`; manual `@<knownLineId>.<Property>` tokens bind by id only.
- **Commit/validation:** symbol/function tokens normalize to uppercase on commit (`shoot_days` → `SHOOT_DAYS`, `max(...)` → `MAX(...)`, property suffixes → `Qty|Rate|Mult|Total`) while numbers, labels and descriptions stay verbatim; reserved system/function/`LINK_QTY` names, case-insensitive duplicates, line refs and `LINK_QTY` in project globals are rejected. `formulaEntry.ts` is the ONE line validation/preview/write seam; `libraryInputs.ts` validates globals atomically (number or `=formula`, replacing a formula with a number clears it, clearing the formula restores the stored number). Library → Globals shows the inline-edited Project globals table first and a collapsible read-only Schedule values table for the 5 advertised system globals (values or `Dates not set` hints) below (Sym/Description/Value; Value opens the shared formula editor/autocomplete/book; hover Symbol/Description shows formula → result and where-used; no separate info/view column). **Add starter globals** (`starterGlobals.ts` + `StarterGlobalsModal.tsx`) offers the 8 optional producer assumptions: `CREW`, `DAILIES`, `CAST`, `EXTRAS`, `GUESTS` (people per day; core crew excludes additional dailies) and `MEALS_PER_DAY`, `PER_DIEM`, `OT_MULT` (no contractual defaults), each with editable starting values. The chooser previews case-insensitive symbol collisions as skipped, never overwrites or duplicates an existing definition, and adds all chosen entries in one Library write/undo. Shared globals can also be added/edited inline in Inspector → Version → Shared globals; both surfaces use the same validation/collision/rename rules. Project-global rename cascades exact tokens across dependent globals and line formulas in every unlocked version in one undo (blocked when a locked version would be rewritten); delete is blocked while any version/trash line formula or global formula uses it (`libraryReferences.ts`).

### Schedule quantities (`scheduleSync.ts`)

- `computeScheduleQuantities(project)` builds from the SAME canonical day view
  the Day Manager/DOOD use (`computeRowData` + `buildDayViews`): shoot days,
  prep/post days, per-crew-person and per-role production days, cast work days,
  location days (master + key), element days (category + key).
- `scheduleQtyFor(source, quantities)` resolves a line's live quantity; `lineBaseQtyState` keeps a pin winning, treats a broken linked source as `#REF!` (never 0) and manual lines as override/qty; `lineLinkQtyContext` is the ONE `LINK_QTY` state (offer only for a healthy source, zero valid, broken → `#REF!`); `lockBudgetVersion(project, id)` is PURE and UI-side (the reducer fills omitted entries from the same resolver; `UNLOCK_BUDGET_VERSION` does not unpin).

### Freshness vs pricing (`priceReview.ts`, roadmap 411)
`computeBudgetReviewStatus(project, versionId?, { model?, diff?, quantities? })` returns `{ schedule, pricing, reviews }` (pure, read-only — viewing/counting never dispatches). **Schedule freshness** (`schedule`): linked snapshots vs the schedule; hidden when irrelevant (manual/blank budget with no links and nothing to add); label `Quantities up to date` or `N schedule changes` (plus `· N to check`; check-only label otherwise). **Pricing review** (`pricing`): stored zero rates count as `N zero rates to review` (ambiguous — may be intentional free, never "missing"); `explicit-zero` (`rateOverride: 0`) is exempt; `formula-zero` and `invalid` (formula error or missing FX) count as needs-review with their own labels/breakdown. `needsReviewLineIds` drives the `#rate-review` row-filter tag; sheet/toolbar/modal all read this one model. No new persisted flags.

### Review sync (`diff.ts`, roadmap 348)

A reviewed diff, not a live-link replacement. `computeScheduleBudgetDiff`
classifies every linked line and every working source:

- `add` — a working crew person/cast member/location/shoot-day with no line
  yet; mapped to the existing chart account (2400/2100/1400/3200) at rate 0.
  Never creates an account.
- `update` — a live line whose **stored** `qty` snapshot drifted from the
  schedule (the sheet already shows the live value; the review refreshes the
  snapshot so exports/unlinks see the right number).
- `remove` — the source now counts 0. Off by default.
- `keep` — pinned or qty-formula lines; never written.
- `check` — a missing account mapping or a stale target; informational, fix the
  line/chart first.

Grouped category → account → department (crew) → line; the modal presents `prioritizeScheduleDiffForReview` (actionable categories/accounts/departments first; keep/check rows after) and a separate **Rates** section fed by `priceReview.ts` (breakdown, "Show these lines" applies `#rate-review` and closes; viewing writes nothing). `totalRows` is add+update+remove+check; keep rows are deliberate. Apply is ONE `BATCH_START`/`BATCH_COMMIT` (`BULK_UPDATE_BUDGET_LINES` + adds + explicit deletes); `buildScheduleDiffApply` refuses a locked or non-active version; read-only disables Apply — locked/non-active/read-only can inspect but never write. Money summary is cost-neutral by construction (links live; adds rate 0).

### Cost report maths (`costReport.ts`)

```
actual    = Σ expenses status actual|paid, date ≤ asOf
committed = Σ committed expenses WITHOUT a poId
            + Σ open/partial PO remaining
etc       = line.etcCents ?? max(0, budget − actual − committed)
efc       = actual + committed + etc
variance  = budget + approvedOverage − efc
% used    = (actual + committed) / (budget + approvedOverage)
```

- Expense `amountCents` is base-currency cents; `currency` is a payment label
  and is never FX-converted in phase 2.
- Allocation is **line-first** via `resolveExpenseAccount` (shared with ledger filters/summaries): a valid active-version `lineId` under an existing account rolls into that line; else valid `accountId` rolls into the account's **Unallocated** child; else one project-level Unallocated row. Stale ids degrade exactly like that and surface a warning; an unknown allocation is never silently re-pointed by a paste (`expenseAllocation.ts`).
- A `from`/`to` period narrows only the DISPLAYED Actual; EFC, variance and
  % used stay as-of. Void expenses never count; totals exclude out-of-budget
  categories while their rows remain visible.

## 5. Store & sync

### Actions (shipped; in `src/store/actions/budget.ts`, wired in `reducer.ts`)

```
ADD/UPDATE/DELETE_BUDGET_CATEGORY
ADD/UPDATE/DELETE_BUDGET_ACCOUNT            // DELETE payload { id, reassignToId? }
ADD/UPDATE/DELETE_BUDGET_LINE
BULK_UPDATE_BUDGET_LINES                    // { updates: [{ id, updates }] } — one undo
LINK_BUDGET_LINE { lineId, source } / UNLINK_BUDGET_LINE { lineId, keepQty? }
PIN_BUDGET_LINE { lineId, qty? }    / UNPIN_BUDGET_LINE (lineId)
SET_BUDGET_LIBRARY { key, value }            // fringes|groups|globals|units|currencies|markups|fringeRanges
RENAME_BUDGET_GLOBAL { id, symbol }          // exact-token cascade (globals + all unlocked versions)
UPDATE_BUDGET_SETTINGS { ...Partial<BudgetSettings> }
APPLY_BUDGET_TEMPLATE { key: 'blank'|'feature', id? }
IMPORT_BUDGET { budget }                     // replaces chart/library/versions; one undo

NEW_BUDGET_VERSION { name, cloneFromId?, id? }
RENAME_BUDGET_VERSION { id, name }
DELETE_BUDGET_VERSION (id)                   // moves to versionTrash; last version protected
RESTORE_BUDGET_VERSION_FROM_TRASH (id)
SET_ACTIVE_BUDGET_VERSION (id)
LOCK_BUDGET_VERSION { id, pinned? } / UNLOCK_BUDGET_VERSION (id)

ADD/UPDATE/DELETE_EXPENSE            // UPDATE { id, updates }
BULK_ADD_EXPENSES (Expense[])       // CSV/OT posting — one undo
ADD/UPDATE/DELETE_PURCHASE_ORDER    // UPDATE { id, updates }
```

- Every type is in BOTH the `Action` union and `ACTION_TYPES` ("KEEP IN
  SYNC"). Bulk UI operations wrap `BATCH_START`/`BATCH_COMMIT` so a paste or a
  fringe apply is one undo entry.
- `NEW_BUDGET_VERSION` copies `cloneFromId`'s line array by reference
  (copy-on-write); an omitted/null id creates a BLANK version. The chart/library
  is never cloned. `LOCK_BUDGET_VERSION` pins only live-linked lines using the
  UI-computed map, falling back to the same pure resolver when the map or an
  entry is omitted; `locked` stops content edits. **Lock is not a frozen
  financial snapshot:** pins hold live-linked quantities, but formulas
  (`SHOOT_DAYS`, `LINK_QTY`, line refs) still recalculate live; do not promise
  immutable totals. `RENAME_BUDGET_GLOBAL` applies the exact-token rename plan
  (blocked by locked versions); formula cells store canonical `@<lineId>.Qty`. Omitted `qty`/`keepQty` on
  `PIN_BUDGET_LINE`/`UNLINK_BUDGET_LINE` derive the canonical effective quantity
  (never the stale stored `qty`), preserving explicit zero, existing pins and
  formula precedence; `guardedDispatch` completes those payloads before room
  transport so stale workers receive the same explicit snapshots
  (STORE-AND-SYNC §Realtime rooms).
- `migrateBudget` + `migrateCostTracking` run in `LOAD` (local/Drive/online/
  room): fill arrays/defaults, repair activeVersion, prune `versionTrash`
  (30-day TTL + newest 10). Never auto-creates a budget or expense.
- Expenses/POs are project arrays; Day Manager filters by `dayDate`/`dayNumber` and never stores a ledger in `daybreakMeta`. `ADD_PURCHASE_ORDER` allocates `PO-####` when no number is supplied. Allocation writes send only `accountId`/`lineId` patches from `expenseAllocation.ts` plans (one `UPDATE_EXPENSE` per row, batches wrapped by the view).
- Persistence is plain JSON — no `projectCodec` change. Undo is the normal
  reducer history (50 states); room cases are pure/DOM-free. PO editing is
  action/bridge-only in phase 2; the expense modal links an existing PO.

## 6. Security & permissions
- Budget is project state; a viewer or shared `.lemon` sees it. **Do not claim
  secrecy.**
- `locked = readOnly || !canEdit` (plus `version.locked`) gates every write;
  the bridge/MCP refuses writes for viewers. Test it.
- No bank/SSN/card numbers or receipt blobs in state; `receiptUrl` is a link
  only. Sharing must say "Viewers can see the budget" before a view-only link;
  a UI hide toggle is not security.
- True producer-only privacy needs a separate Supabase document/RLS or
  encryption whose key is not shared to viewers — a separate architecture call.
- Run the security-review relevance check when touching sharing/roles/room
  writes; never auto-run the full audit.

## 7. Surfaces (summary — manual: `docs/BUDGETING-SURFACES.md`)

- Budget tab (⌘8) between Production and Reports; **four peer tabs** Budget / Cost Report / Expenses / Library via one PageToolbar pill strip; hash places (`#/budget`, `#/budget/cost`, `#/budget/expenses`, `#/budget/library`) via `go()`, including pop-out switches. Phone unsupported.
- Budget view: **one compact summary bar + Show/Hide breakdown** (`lib/budget/summary.ts`: Grand total, ATL/BTL/Post chips, quiet `Incomplete` pill + breakdown note on formula errors, Base/Fringes/Contingency & markups/group % of grand, scope/export notes, glossary), auto-collapsing category rail (40px icon strip if rail+sheet+8px won't fit; manual override), one sheet, slim scope footer (selected category/whole counts + `Filtered · totals stay whole budget` + shown/total). Toolbar: **Add line**, contextual **Add** (category/account/multiple lines/markup), **GlideFilter**, freshness (`Quantities up to date`/`N schedule changes`), pricing (`#rate-review`/`Prices complete`), **Reports**, **More** (Import JSON, Export CSV/JSON); Budget↔Cost keeps filter/as-of/period/scroll/selection. **+** quick-add, Shift+Enter, batched Add line…, view-only collapse, painted bands, pinned header. Formula editor: two-stage `@` line→property picker, grouped menu, trailing Book/F1, wraps ≤6 lines then scrolls; direct `@` on an editable Qty cell (even with a stored Qty formula, which the chosen link clears) opens `ScheduleLinkField` (Production days/Cast/Crew/Locations plus per-element-type accordion categories, no header totals, search, Unlink when linked); Delete layers formula → pin/live → live link unlink keeping charged Qty manual → manual default; keyboard chords Shift+Enter, Alt/Option+Enter, Shift+F10/ContextMenu, F1, Alt/Option+Shift+Enter, Alt/Option+Delete, Tab/arrows/Enter/F2/Esc + ⌘/Ctrl variants. **All columns always visible:** full `columnLayout.ts` renders at every width (no responsive priority hiding/notice/Show-all pref); `InlineGlideTable` scrolls horizontally when narrow. 402 personal View bar still hides/reorders/freezes. Band heading falls back to a single cell in first visible member when 402 splits the run (`headerSpan.ts`). No persistent trailing trash column (10 designed columns): Delete lives in row modal (info lane/Alt+Enter), right-click menu and keyboard. Both sheets use `InlineGlideTable` with semantic roles (editable / calculated `ƒ` / read-only / structural / action), cell-hover default, version-scoped presence (`budget:detail:<versionId>`/`budget:cost:<versionId>`) and personal View bar (manager/presets, local-only; `glide-column-view:v1:<user>:<project>:<grid>`). Whole-table copy (403) on Budget/Cost/Expenses: Copy table copies current visible/collapsed/focused rows; Copy all data includes every data column incl. personally hidden (`copyAllColumns` on Budget/Cost); `copyFilter` discloses filter/collapse/category focus (Budget/Cost; filter on Expenses); copied values are raw `gridRows` numbers (2dp money, signed variance, percent 0–100 one decimal); `*Display` keeps formatted paint (`On budget` etc.); the locked disclosure lane is labelled `Row disclosure`; single-cell Clear defaults (RM-442): line Description/Groups/Fringes empty, Unit Day or first library unit, Rate 0 (override protected), X/Mult 1; Qty layered reset; formula/structural/locked/read-only untouched; expense descriptions keep prior text (host guard). Budget sheet info lane lives in item/description cell (`kitActionFieldCell`; structural headings beside label) — no dedicated info column; Expenses' Description same; other Library tables keep `rowInfo` (i) (Globals uses hover info on Symbol/Description).
- Cost Report: peer tab with as-of/period, **compact summary** (EFC + variance badge `On budget`/`↓ $ under`/`↑ $ over` + Budget/Actual/% Used chips; `Incomplete` pill on formula errors; breakdown Budget incl. markups, Actual, Committed, ETC, EFC, Variance, % Used, scope/period/export notes, definitions), expandable category → account → line (rail auto-collapse, all columns visible + horizontal scroll; Variance 124/110; zero = `On budget`), inline ETC + reason, as-of tooltip + period note, Reports Print/Save as design, **Export CSV**. **Print/PDF/preview use the selected as-of + period** (`costReportDesign` → `costAsOf`/`costPeriod` + literal period header; `costReportScopeFromDesign` feeds `buildReportCtx`/`useReportCtx`; saved designs snapshot scope; canvas preview still default cost context); **CSV** appends `# Scope: As of … · Period: … · EFC/variance/% used stay as of …` and names `…-cost-report-as-of-<as-of>.csv`.
- Expenses: focused ledger (§4b of surfaces) — primary Add expense, collapsed Filters with active chips/reset, CSV menu (import, export all, export filtered), single totals strip + footer row count, actionable empty/filtered states, shared `ExpenseModal` (Spend / Allocation / Receipt & Notes tabs with persistent amount/allocation/PO summary); Day Manager card is the same `ExpensesGrid` filtered by day (no Date column).
- Overtime: Library → Overtime and [Daily Report](DAILY-PRODUCTION-REPORT.md) share profiles. Estimates stay separate from actuals.
- Library manages shared definitions through General, Overtime, Fringes, Groups, Globals, Units, Currencies and Markups (grouped Setup/Definitions nav, one section at a time + remembered pref `lemon_schedule_budget_library_section`). Section selection and column preferences are personal; definitions are shared and scenario inclusion belongs to each budget version; version-specific amounts shown in Library come from the canonical budget read model. Tables are shared `InlineGlideTable`s with painted pickers, trailing trash delete actions plus a hover/selected (i) action lane beside the Name for rows with a shared editor (Fringes, Groups, Markups; same in-cell action contract as the sheet), and quiet empty states; simple definitions are created inline as draft rows (**+ Fringe** requires an explicit calculation and rate — numeric zero is valid, blank is not; **+ Currency** requires a unique 3-letter code before creation; Groups/Units draft Name first; Escape discards without a write). Fringe draft values are explicit and pasted dependent cells update in one batch (only calc-applicable fields are saved); Units hours are editable only for time units; **Sync rates** fetches keyless ECB rates in one batch; Markups is an adjustment ledger with signed Effect and Line cost / Gross / Estimated incentives / Net estimate reconciliation, backed by the shared `BudgetMarkupModal`. **Globals**: editable Project globals first (number or `=formula`, evaluated result at rest; line refs/`LINK_QTY` rejected; rename cascades, delete blocked while used) with collapsible read-only Schedule values below and the Formula Book browser. Budget/Cost/Library grid validation uses the shared floating `BudgetFeedback`; formula errors show their code at the cell; summary pill, report/print strip and CSV Notice cover incomplete totals.
- Dialogs (440): `BudgetLineModal` line inspector — **two tabs General / Adjustments** (persistent header, badges, footer More/Total/Done); General: description, Qty/Rate/Mult (`=` or Σ edits formulas in place), inline **schedule source** (Link/Unlink, Pin/Unpin, follow preview), rate/cap/FX notes; Adjustments: fringes/groups/applied total. `FormulaBookModal` adds a **reference signal guide** (`@Line.Property` refs, `LINK_QTY`, globals, functions, errors); node modal; `BudgetMarkupModal`.
- Reports: `budgetTable` leaf (five modes incl. Cost Report + Comparison), budget/cost collections/fields, transient prints + Save as design with deterministic unique names/explicit replace.

## 8. Phases

**1 — Budget authoring, versions & reports — LANDED (2026-10-30).** Model +
shared chart/library, versions + trash + lock, Budget tab, shared grid,
Blank/Feature/From-schedule templates, fringes/globals/groups/units/markups,
per-line currency + fx/base totals, live links, `budgetTable` + fields/
collections, three prints, CSV/JSON export + JSON import. Divergences: no
`{{line.*}}` refs; fringe ranges apply once over the range sum; lock pins links
and unlock does not unpin; Create = blank, Duplicate = clone; JSON-only import;
fringe range and markup scope/cap stay model-only.

**2 — Cost tracking — LANDED (2026-10-30).** Expenses/POs, Cost Report,
Expenses ledger + shared ExpenseModal, Day Manager card, Actual/Committed/ETC/
EFC/variance, cost collections/fields, cost mode + print + CSV. Divergences:
PO authoring is action/bridge-only; no approval workflow.

**3 — Overtime — LANDED (2026-10-30).** Crew + cast rates/guarantees,
project/day/dept/person overrides, Day Manager Overtime, hours/cost, post-to-
expenses (one batch), report fields and `overtimeSummary`. Divergences: numeric
cast rates/project presets are data/bridge-editable (cast details keeps the MMS
text rate); no extra version-lock coupling.

**4 — Advanced.** Version comparison shipped (`budgetTable` `comparison`, `budgetForVersion`). [Original packages](BUDGETING-PHASES.md) are historical. See [Budget V1](../plans/budget-v1.md) for the release boundary.

## 9. Verification & docs
- `npm run lint` + `npm run test:unit` (budget/reportBudget/costReport/budgetSurfaces/diff plus `budgetMoney`, `budgetQty`, `budgetFormulas`, `budgetFormulaEntry`, `budgetLibrary`, `budgetLibraryInputs`, `budgetLibraryReferences`, `expenseAllocation`, `expenseLedger`, `budgetPriceReview`, `budgetDialogs`, `budgetReportDesignNames`, `modalTabs`, `budgetResponsive`, `budgetSummary`, `budgetHeaderSpan`); full E2E for logic/data/store changes (rule 7) — `e2e/budget.spec.ts` covers template/persistence, links/lock, review sync, expense → cost report, Day Manager card and grid invariants (10-column Budget sheet).
- Perf: 1,000 lines / 500 expenses; no per-row `useProject()`; read models
  memoized once per surface. Security: viewer read-only, MCP refusal, no
  secrets/receipt blobs. Docs: this file, `BUDGETING-SURFACES.md`,
  `BUDGETING-PHASES.md`, `REPORTS-DESIGNER.md`, `API.md`. Version bump at wrap.

## 10. Relations
`depends on` **315**, **146**+**99** (OT), **157**, **66**, **97**;
`relates to` **333**, **311/248**, **322**, **202**, **172**, **123**, **308**, **230**.

- **Cell math (2026-12-15):** see [`CELL-MATH.md`](CELL-MATH.md) — Formula (`=`), Math adjustment (`+ − × ÷`), Absolute Math (`==`), inline arithmetic cells, pure-literal formulas collapsing to numbers, multi-cell and undo/flash rules.
