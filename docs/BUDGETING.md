# Budgeting & cost tracking — master manual

Status: **phases 1-3 LANDED (2026-10-30, roadmap 334)** — budget authoring, versions, budget reports, expenses/POs, live cost report and crew/cast overtime are built. **Safety/UX batch 396–398 + 406–411 landed (2026-12-14)** — strict money input, linked effective quantity, expense allocation, four peer tabs, tabbed dialogs, focused ledger, Library sections, split freshness/pricing review. **Glide column views (402) + strict X multiplier (396/416) landed** — personal local per-grid columns/presets View bar, `budgetNumber.ts` strict multiplier seam + batch validation. **Responsive priorities + compact summary (407, 2026-12-15) landed** — priority column subset over 402, auto-collapsed rail, one compact summary bar + expandable breakdown, scope footer, `On budget` zero variance, band-heading span fallback. **R4 fixes:** raw spreadsheet whole-table copy + collapse/focus scope disclosure, per-user font-scaled responsive Show-all pref, cost print/CSV scope preservation, legacy personal preset `(personal)` migration. Phase 4 is forward-looking. Market evidence: `docs/BUDGETING-RESEARCH.md`; screens/report block: `docs/BUDGETING-SURFACES.md`; packages: `docs/BUDGETING-PHASES.md`. Read this before adding budget, expense, overtime or budget-report code.

## 1. Decisions (standing)

- **No AI in the app.** No model calls/prompts/generated content/branding; the debug bridge/MCP is the agent seam.
- **Top-level Budget tab** with `Budget` / `Cost Report` / `Expenses` /
  `Library` — all live. Viewers see the project budget (share copy remains).
- **Fixed three levels** — Category (top sheet) → Account (cost report) → Line
  (detail). No arbitrary nesting.
- **Money is integer minor units (cents)**; percentages/quantities are plain numbers; money rounds half-up once at the line boundary; no float dollars. **Typed/pasted/imported money goes through `parseMoneyInput`/`parseMoneyInputs`** (396): `12,50` → 1250 cents, `1.234,56`/`1,234.56` → 123456; malformed (`12O.00`) and single-separator 3-digit ambiguity (`1,250`, `1.234`) are rejected; blank vs explicit zero vs optional clear are distinct; cents round half-up; overflow past `Number.MAX_SAFE_INTEGER` is rejected. Grids/modals validate the whole operation before dispatch — one bad cell rejects it and `BudgetErrorBanner` names the cell(s); CSV `errors` reject the whole import. `parseMoney` is the strict throwing wrapper (blank = 0); new code uses the result APIs.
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
  **Generated lines are live-linked**; pin per line; lock freezes quantities.
- **Budget versions are a third independent axis** (schedule / calendar /
  budget): chart/library shared, only lines per version; Create/Duplicate clone
  copy-on-write.
- **Schedule links are live, with no automatic sync.** `source` lines derive quantity at read time; `qtyOverride` pins it (`rateOverride` is an agent/data seam); a locked version pins linked quantities. **Display and charge the effective qty** (`lib/budget/lineQty.ts`, 397): `budgetQtyState` reads effective qty/mode (formula | linked | pinned | manual) + schedule qty from `computeBudget`; `commitBudgetLineQty` is the ONE write seam — linked lines (following OR pinned) always write `qtyOverride` on every edit, formula lines refuse inert numeric edits (type `=` on a sheet Qty/Rate/X cell to edit its expression inline; the backing value stays untouched), unpin follows the schedule, zero is a real value, locked/no-op/invalid return null. Manual **review sync** (348, §4) only refreshes stored snapshots, adds missing sources and resolves dead links — never changes a rate; **schedule freshness and rate review are separate read models** (`priceReview.ts`, 411, §4).
- **Reports use the Reports Designer engine**: one `budgetTable` leaf + budget
  collections/fields; no second report engine. Modes are `topsheet` /
  `accounts` / `lines` / `costReport` / `comparison`; `hotCost` / `cashflow`
  fall back to `topsheet` until their engines land.
- **Formula input is a small arithmetic evaluator** with safe functions, not
  the rich-text token editor (no `eval`, no cross-line refs). **The editable
  grid is the shared `InlineGlideTable`**; report/print tables are DOM.
- **`NumberInput` is the one numeric primitive**; `MoneyField`/`PercentField`/`MultiplierField` are thin app-level adapters (`components/budget/fields.tsx`) — `MoneyField` is the validated text input over `parseMoneyInput` (inline error, prior amount kept); `parseBudgetQtyInputResult` is the strict qty parser (plain non-negative numbers; negative clamps 0; malformed/blank errors); **`parseBudgetMultiplierInputResult` (396/416) is the strict X parser** (plain non-negative integers/decimals: accepts `0`, `1`, `1.5`, `.5` and surrounding whitespace; rejects blank, negatives, letters, commas, internal spaces, exponents, multiple dots, signs and trailing junk; never transforms). `commitBudgetLineMultiplier` is the ONE multiplier write seam (refuses formula X, locked/read-only and unchanged values); `validateBudgetMultiplierEdits` validates every X cell in a grid batch before dispatch (`BudgetErrorBanner`, nothing changes on failure). The line modal uses `MultiplierField` (label **Multiplier**, same parser + inline error, prior value kept, Escape reverts).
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
  source?; qtyOverride?; rateOverride?; sort;
}
BudgetVersion { id; name; createdAt; updatedAt; lines; settings?; locked?; lockedAt?; note? }
BudgetFringe { id; name; calc: 'percent'|'fixedPerUnit'|'flat'; percent?; amountCents?;
               cutoffCents?; groups?; posting?; color?; notes? }
BudgetGroup { id; name; color?; inBudget?; notes? }
BudgetGlobal { id; symbol; description?; unit?; value?; formula?; system? }
BudgetUnit { id; name; plural; type: 'time'|'quantity'|'flat'|'percent'; hours?; color? }
BudgetCurrency { code; symbol?; rateToBase? }
BudgetMarkup { id; name; kind: 'markup'|'discount'|'charge'|'credit';
               calc: 'percent'|'flat'; percent?; amountCents?;
               appliesTo?; except?; marksUp?; compound?; capCents?; capType?;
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
- **Library deletion is guarded across versions** (`lib/budget/libraryReferences.ts`, 425): active-only line references confirm and clear in the same batch/undo, while removal is blocked (with accurate where-used counts) when it would leave dangling references in inactive/locked/trashed versions, shared `fringe.groups`, or an in-use fallback unit (`unit-flat`); the Library UI also blocks deleting the active base currency or last currency (RM-423 owns the reducer guard). Markups keep their normal all-version delete warning; inactive versions are never rewritten. Deleting a global keeps documented `#REF!` semantics for active formulas but blocks when another version depends on it (including through another global formula).
- **Expense allocation is line-first** (`lib/budget/expenseAllocation.ts`, 398): valid active-version line under an existing account wins, else valid `expense.accountId`, else project Unallocated. Same-account recommit keeps the line (no `lineId` key sent); a different account or explicit Unallocated clears an incompatible line only after confirmation (account-level allocation); unknown pasted/typed account text rejects the whole batch. `resolveExpenseAccount` is shared with the Cost Report and ledger filters (`expenseLedger.ts`).

### Overtime (phase 3, split in item 358)
Project policy (`ProductionInfo.overtime`/`castOvertime`) is edited in Budget →
Library → Overtime. Day data (`DayMeta.overtime` — actuals, overrides, posted
stamp) lives in the Day Manager Overtime section, which shows hours/cost and
posts payroll in one batch. `lib/budget/overtime.ts` is the ONE engine.

## 4. Engine (`src/lib/budget/`)

Pure, framework-free, Vitest-covered. No barrel in phase 1 — modules import
each other directly.

| Module | Responsibility |
| --- | --- |
| `src/types.ts` | Canonical budget shapes (§3) |
| `model.ts` | Factories, defaults, `nextBudgetNumber`, version clone/active/settings, `pruneBudgetVersionTrash`, `migrateBudget` |
| `formula.ts` | Safe tokenizer/parser/evaluator; `#REF!`/`#DIV/0!`/`#VALUE!`/`#CYCLE!`; `formulaSymbols` |
| `libraryReferences.ts` | **ONE Library deletion-safety read model (425)**: cross-version/fringe/fallback/global-dependency/markup reference analysis, active-only cleanup plan, reducer remove guard; never rewrites inactive versions |
| `calc.ts` | **`computeBudget(project)`** — the ONE read model: line maths, fringe/markup application, category/account/grand totals, errors, link counts |
| `fringes.ts` | `roundHalfUp`, fringe applicability/amounts, range bases |
| `scheduleSync.ts` | `computeScheduleQuantities`, `scheduleQtyFor`, `computeSystemGlobals`, `lockBudgetVersion`, the canonical source key/description/account map |
| `diff.ts` | **`computeScheduleBudgetDiff(project, versionId)`** — the ONE review-sync read model: add/update/remove/keep/check rows grouped category → account → department → line, before/after totals, the apply payload; `prioritizeScheduleDiffForReview` puts actionable categories/accounts/departments first |
| `format.ts` | `formatMoney`, strict money input `parseMoneyInput`/`parseMoneyInputs` (+ throwing `parseMoney` wrapper): exact integer cents, no float, blank/zero/clear policies, half-up rounding, overflow rejected, whole-batch failures indexed for cell naming; `formatPercent`, `currencySymbolOf` |
| `lineQty.ts` | **ONE qty seam (397)**: `budgetQtyState` (effective qty/mode/scheduleQty), `commitBudgetLineQty` (linked always writes `qtyOverride`; formula refuses; unpin follows schedule), `parseBudgetQtyInputResult`/`parseBudgetQtyInput` strict plain-number parse (negative clamps 0) |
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
| `responsiveColumns.ts` | **Responsive layer (407)**: `resolveResponsiveColumns` (core never hidden; optional admitted by ascending priority; fit compares font-scaled rendered widths; compact core only if core overflows with no saved CORE widths — foreign/optional saved keys ignored; visible saved widths win and are never rewritten), `shouldAutoCollapseRail`, Show-all pref key/read/write (`lemon_schedule_budget_show_all_columns_<user>_<mode>_<projectId>`, `user` = account id else `local`) |
| `summary.ts` | **Compact summary read models (407)**: `buildBudgetSummaryModel`/`buildCostSummaryModel` — headline, chips, variance badge (`On budget`/`↓ under`/`↑ over`), breakdown lines, scope/export notes, definitions; canonical compute fields only |
| `headerSpan.ts` | **Band-heading span fallback (407/R3)**: `resolveBudgetHeaderLayout`/`resolveCurrentBudgetHeaderLayout` — merged only while `item,qty,unit,rate,x,cur` are contiguous in the resolved visible order, else single heading in the first visible member, blank structural cells; none when all hidden |
| `rates.ts` | Manual FX sync: Frankfurter (keyless ECB) fetch, reciprocal `rateToBase`, `applyRatesToCurrencies`, stamp formatting |
| `formulaBook.ts` | ONE registry for formula autocomplete + the book (system/project globals + safe functions, fragment/insert helpers) |
| `statusTones.ts` | ONE status→tone map for Glide status cells (expense + PO lifecycles) |
| `overtime.ts` | **`computeDayOvertime`** — policy resolution (project → day → dept → person), actual hours, guarantees, tiers, 6th/7th day, crew/cast/department rows, post-to-expenses builder |

Not built yet: binary/MMB import.

### Line maths (exact)

```
qty        = eval(qtyFormula)        // formula wins over source and override
             else line.source ? (line.qtyOverride ?? scheduleQty(source))
                              : (line.qtyOverride ?? line.qty)
rateCents  = eval(rateFormula)       else line.rateOverride ?? line.rateCents
multiplier = eval(multiplierFormula) else line.multiplier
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

- A formula error sets its value to 0 and adds `Qty #REF!` / `Rate #VALUE!` to
  the line's errors; the UI shows the warning, the engine never throws.
- Round only at the line boundary; sum integer cents after.
- `localBaseCents`/`localFringeCents`/`localTotalCents` stay in the line's
  currency; `baseCents`/`fringeCents`/`totalCents` are base cents.
- Account/category totals sum line totals; markups apply after category totals
  (phase-1 UI exposes name/kind/calc/percent/amount/compound only, so markups
  apply to all in-budget categories, base + fringes, non-compound default);
  `grandTotal = in-budget categories + signed markups`.
- Groups with `inBudget: false` are excluded from grand totals and the KPI
  strip, but their computed rows stay visible.
- Every computed line carries `fringes` (id/name/cents/percent), `errors`,
  `linked`, `pinned` and `scheduleQty` so the UI/report can explain a number.
- The sheet and line dialog render `computed.qty` (effective) — never the
  stored `qty` snapshot; an edited linked qty is always `qtyOverride`.

### Fringes (exact)

- **A fringe applies to a line when the line names it (`line.fringes`) OR the
  line shares one of the fringe's groups (`fringe.groups` → `line.groups`).**
- Percent: `roundHalfUp(min(base, cutoffCents ?? base) * percent / 100)`.
- Fixed per unit: `roundHalfUp(amountCents * line.qty * line.multiplier)`.
- Flat: `roundHalfUp(amountCents)` once per line.
- **Fringe ranges**: lines sharing a `fringeRangeId` are summed for the
  percent base; a percent fringe applies ONCE over that range sum, attached to
  the FIRST line (by computed line order), and 0 to the others. Fixed-per-unit
  and flat fringes stay per line. There is no range-editor UI in phase 1; the
  data field and engine are live for imports/agents.
- Posting (`topsheet`/`category`/`account`) is stored and editable in settings,
  but phase-1 totals always show fringes as their own column and roll them into
  account/category totals; posting presentation is a later report refinement.

### Globals / formulas

- Grammar: numbers, `+ - * /`, parentheses, unary minus, global symbols and
  the safe functions `ROUND/MIN/MAX/ABS/CLAMP` (arity-checked). No property
  access, no `{{line.*}}` cross-line references, no `eval`.
- Globals may reference other globals; evaluation is topological; cycles are
  `#CYCLE!`, unknown symbols `#REF!`, division by zero `#DIV/0!`, syntax
  `#VALUE!`. Errors are values + messages, never crashes.
- System globals (read-only, recomputed from the active schedule/calendar):
  `SHOOT_DAYS`, `PREP_DAYS`, `PREP_WEEKS`, `WRAP_DAYS`, `WRAP_WEEKS`,
  `POST_WEEKS`, `TOTAL_WEEKS`. `WRAP_DAYS`/`WRAP_WEEKS` are currently 0 (the
  calendar model has no wrap window); prep/post "weeks" divide days by 5.

### Schedule quantities (`scheduleSync.ts`)

- `computeScheduleQuantities(project)` builds from the SAME canonical day view
  the Day Manager/DOOD use (`computeRowData` + `buildDayViews`): shoot days,
  prep/post days, per-crew-person and per-role production days, cast work days,
  location days (master + key), element days (category + key).
- `scheduleQtyFor(source, quantities)` resolves a line's live quantity. A
  missing target resolves 0 and `calc.ts` adds a warning — never a crash.
- `lockBudgetVersion(project, id)` is PURE and UI-side: it computes the pinned
  map; the reducer applies `LOCK_BUDGET_VERSION`, filling only omitted entries
  from the same canonical resolver (explicit entries, `0` included, win).
  `UNLOCK_BUDGET_VERSION` does not unpin.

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
  entry is omitted; `locked` freezes editing. Omitted `qty`/`keepQty` on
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
- Budget view: **one compact summary bar + Show/Hide breakdown** (Grand total + Whole budget, ATL/BTL/Post chips, Base costs/Fringes/Contingency & markups/group breakdown with % of grand, scope/export notes, glossary definitions; `lib/budget/summary.ts`), category rail (auto-collapses to a 40px icon strip when expanded rail + designed sheet + 8px won't fit; manual Hide/Show categories overrides auto for the session; session width kept), one sheet, slim scope footer (selected category total or whole-budget counts + `Filtered · totals stay whole budget` cue + shown/total rows). Toolbar = primary **Add line**, contextual **Add** menu (category/account/multiple lines/markup), **GlideFilter**, schedule-freshness status (`Quantities up to date` / `N schedule changes`, hidden for manual/blank budgets), pricing-review chip (toggles `#rate-review`) or `Prices complete`, template-first **Reports** menu (Print / Save as design…) and **More** (Import JSON, Export CSV/JSON); shared Budget↔Cost view state (filter, cost as-of/period, sheet scroll/selection) survives the tab switch. **+** quick-add, Shift+Enter in context, count-batched Add line…, view-only band collapse, painted bands, pinned header. **Responsive priorities (407):** canonical `columnLayout.ts` feeds 402 View specs and the responsive selector — Budget core disclosure/item/qty/unit/rate/total, optional Currency(2), Mult(3), Fringes(4), Groups(5); Cost core disclosure/item/budget/actual/efc/variance, optional Committed(2), ETC(3), % Used(4), Reason(5). Core never hides or shrinks text; optional drops by priority; fit math scales saved/designed widths by the spreadsheet font scale; compact core only when core overflows with no saved CORE widths (saved optional/foreign keys never block compacting); visible saved widths win, are never rewritten. Layered over the 402 personal layout (visibility/order/presets/widths untouched); `ResponsiveColumnsNotice` lists hidden columns with **Show all columns**/**Fit to width** (`lemon_schedule_budget_show_all_columns_{user}_{mode}_{projectId}`, account id else `local`, per user/project/sheet; old user-less keys are ignored; the 402 View menu All cannot force width-hidden columns — known limitation). Band heading falls back to a single cell in the first visible member when 402 reorder/hide splits the member run (`headerSpan.ts`). No persistent trailing trash column (10 designed Budget columns): Delete lives in the row modal (info lane/Alt+Enter), right-click row menu and keyboard activation. Both sheets are `InlineGlideTable` with semantic roles (editable / calculated `ƒ` / read-only / structural / action), cell-hover default, version-scoped presence (`budget:detail:<versionId>` / `budget:cost:<versionId>`) and the compact personal View bar (column manager/presets, local only; `glide-column-view:v1:<user>:<project>:<grid>`). Whole-table copy (403) wired on Budget/Cost/Expenses: Copy table copies current visible/collapsed/focused rows and Copy all data includes every data column, including personally hidden and responsive width-hidden ones (`copyAllColumns` on Budget/Cost); `copyFilter` discloses filter, collapsed-band count and category focus on Budget/Cost (filter on Expenses); copied values are raw spreadsheet numbers from `gridRows` (2dp decimal money, signed variance, percent 0–100 one decimal) with `*Display` fields for formatted paint (`On budget` etc.); the locked disclosure lane is labelled `Row disclosure`; Delete/Backspace on descriptions keeps prior text via the host empty-commit guard. The Budget sheet's info action lives in the item/description cell's in-cell action lane (`kitActionFieldCell`; structural headings place it beside the label) — no dedicated info column; Expenses' Description cell carries the same lane; the Library tables keep their dedicated `rowInfo` (i) column.
- Cost Report: peer tab with as-of/period, **compact summary** (EFC headline + variance badge `On budget`/`↓ $ under`/`↑ $ over` + Budget/Actual/% Used chips + Show breakdown: Budget incl. markups, Actual period/as-of, Committed, ETC, EFC, Variance, % Used, scope/period notes, export notes aligned with filename/scope, definitions), expandable category → account → line (same responsive priorities/notice/rail auto-collapse; Variance 124/110; zero variance = `On budget`), inline ETC + reason; as-of tooltip + period note, Reports template-first Print/Save as design, More → Export CSV. **Print/PDF/preview use the selected as-of + period** (`costReportDesign({asOf,from,to,periodLabel})` → block `costAsOf`/`costPeriod` + literal period header; `costReportScopeFromDesign` feeds `buildReportCtx`/`useReportCtx`; saved designs keep the snapshot; Reports Designer canvas live preview still uses default cost context); **Export CSV** keeps columns, appends a trailing `# Scope: As of … · Period: … · EFC/variance/% used stay as of …` line and names the file `…-cost-report-as-of-<as-of>.csv`.
- Expenses: focused ledger (§4b of surfaces) — primary Add expense, collapsed Filters with active chips/reset, CSV menu (import, export all, export filtered), single totals strip + footer row count, actionable empty/filtered states, shared `ExpenseModal` (Spend / Allocation / Receipt & Notes tabs with persistent amount/allocation/PO summary); Day Manager card is the same `ExpensesGrid` filtered by day (no Date column).
- Overtime: Crew card button + `OvertimeModal` (Day/Departments/Crew/Cast, overrides, no-rate warning, **Post to expenses** in one batch); Library → Overtime holds policy cards (read-only still inspects).
- Library: section nav (General, Overtime, Fringes, Groups, Globals, Units, Currencies, Markups), one section at a time + remembered pref (`lemon_schedule_budget_library_section`); shared `InlineGlideTable` with painted pickers; ~30 currencies, derived symbol, **Sync rates**; shared `BudgetMarkupModal` from sheet and Library; `FormulaField` + formula book.
- Dialogs: `ModalTabs` line dialog (General / Schedule / Adjustments / Formulas with persistent context header, badges, footer More/Total/Done); single-page node modal (available rollups, real zeros); `BudgetMarkupModal`.
- Reports: `budgetTable` leaf (five modes incl. Cost Report + Comparison), budget/cost collections/fields, transient prints + Save as design with deterministic unique names/explicit replace.

## 8. Phases

Detailed packages: **`docs/BUDGETING-PHASES.md`**.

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
project/day/dept/person overrides, `OvertimeModal`, hours/cost, post-to-
expenses (one batch), report fields and `overtimeSummary`. Divergences: numeric
cast rates/project presets are data/bridge-editable (cast details keeps the MMS
text rate); no extra version-lock coupling.

**4 — Advanced (each own branch).** Version compare LANDED (`budgetTable` `comparison`, `budgetForVersion`); remaining: cashflow, incentives/credits, currency report, AICP/episodic, approvals/petty cash, MMB import/export.

## 9. Verification & docs
- `npm run lint` + `npm run test:unit` (budget/reportBudget/costReport/budgetSurfaces/diff plus `budgetMoney`, `budgetQty`, `expenseAllocation`, `expenseLedger`, `budgetPriceReview`, `budgetLibrary`, `budgetDialogs`, `budgetReportDesignNames`, `modalTabs`, `budgetResponsive`, `budgetSummary`, `budgetHeaderSpan`); full E2E for logic/data/store changes (rule 7) — `e2e/budget.spec.ts` covers template/persistence, links/lock, review sync, expense → cost report, Day Manager card and grid invariants (10-column Budget sheet).
- Perf: 1,000 lines / 500 expenses; no per-row `useProject()`; read models
  memoized once per surface. Security: viewer read-only, MCP refusal, no
  secrets/receipt blobs. Docs: this file, `BUDGETING-SURFACES.md`,
  `BUDGETING-PHASES.md`, `REPORTS-DESIGNER.md`, `API.md`. Version bump at wrap.

## 10. Relations
`depends on` **315**, **146**+**99** (OT), **157**, **66**, **97**;
`relates to` **333**, **311/248**, **322**, **202**, **172**, **123**, **308**, **230**.
