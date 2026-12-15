# Budgeting — surfaces manual (Budget tab, reports, later phases)

Status: **phase 2 LANDED (2026-10-30, roadmap 334); safety/UX batch 396–398 + 406–411 (2026-12-14); personal Glide column views (402) + strict X multiplier (396/416)**
— Budget / Cost Report / Expenses / Library are peers, plus the Day Manager
card. Companions: `BUDGETING.md`, `BUDGETING-RESEARCH.md`; this file owns the
screens + `budgetTable` — read it before changing `src/components/budget/`.

## 1. Budget tab — navigation & shell

- `src/lib/appNav.ts`: Budget is an `AppTabId` between Production and Reports (⌘/Ctrl+8). **Four peer places:** Budget (`#/budget`), Cost Report (`#/budget/cost`), Expenses (`#/budget/expenses`), Library (`#/budget/library`); `SUB_TAB_LABELS.budget` covers all.
- `src/components/AppHeader.tsx`: `TAB_ICONS.budget` = Wallet. `src/App.tsx` renders `<BudgetTab subTab onSubTabChange onPrintDesign>` and registers the Budget tab pop-out. All user navigation goes through `go()`; never raw `setActiveTab`. `isPhoneSupportedPlace` excludes Budget (desktop/iPad only).
- `BudgetTab.tsx` is the composition root: one project/`computeBudget` read, version menu, empty state, JSON import (hidden input + replace confirm). It passes `readOnly` and the computed model down; `BudgetView`/`BudgetLibraryView` take the store only for `dispatch`; no row component calls `useProject()`.
- **One toolbar, four peer tabs (406):** `PageToolbar` renders Budget | Cost Report | Expenses | Library as ONE tab strip with one active pill (`SUB_TABS`), plus `BudgetVersionMenu` + `?` **Help & Shortcuts** (`BudgetHelpModal.tsx`, `help/BudgetHelp.tsx`; visible on every sub-tab and the empty state) — **no inner `Seg` switch**. `onChange` routes through `onSubTabChange` → `go()`; pop-out switches use the same history-backed route, except when the pop-out changes sub-tab while the main window is on another tab: then it updates shared state only (`setBudgetSubTab`) so it never pulls the main window onto the Budget placeholder or rewrites its history (R2 #10 / 406). Light `ThemeScope`; chrome from `ProjectChromeScope`.
- **Budget ↔ Cost Report share state:** `BudgetView` stays mounted across those two modes and keeps the row filter, cost as-of/period and the sheet anchor (top visible row + selected cell via `GlideViewState`, keyed restore through the shared view-state resolver); switching Budget↔Cost Report preserves them (Expenses/Library unmount the view).
- **Cost Report** (`CostReportGrid.tsx`): same sheet tree/`InlineGlideTable` recipe (same View bar with `item` identity + locked `disclosure` + Reset widths), cost KPI strip, inline ETC + reason, template-first Reports menu and More → Export CSV. **Expenses** (`ExpensesView.tsx`, §4b): focused ledger (`description` identity, View bar with personal columns/presets) + shared `ExpenseModal`. Neither is a second budget engine (they read `computeCostReport`).
- **Empty state** (`BudgetEmptyState.tsx`) is the only trigger when `project.budget === undefined`, regardless of sub-tab: Blank, Feature, From schedule, Import JSON, and the "live links / reviewed sync" note. From schedule previews counts, not a wizard. The disclosure says budgets are project state and visible to viewers.

## 2. Budget view (`BudgetView.tsx`, `BudgetGrid.tsx`)

- **Layout:** KPI strip, category rail on the left, one always-expanded sheet in
  the centre and a footer totals line. Category and account rows are inline
  bands (grey), line rows white; markup rows sit beneath with signed totals.
- **Toolbar (406 + 411):** primary **Add line** + contextual **Add** menu (New
  category, New account submenu per category, Add multiple lines…, New markup);
  shared **GlideFilter**; the **schedule-freshness** button (only when
  `reviewStatus.schedule.relevant` — hidden for manual/blank budgets with no
  links; shows `Quantities up to date` / `N schedule changes` / check count and
  opens the review); the **pricing-review** chip (a count like `54 zero rates to
  review` that toggles `#rate-review` on the row filter, or a quiet `Prices
  complete` label); template-first **Reports** menu (`BudgetReportsMenu`: one
  submenu per built-in template → Print / Save as design…) and **More** (Import
  JSON…, Export CSV, Export JSON) as icon-first reveal buttons. Linked summary,
  separate Print/Save/Export/Import buttons and header/toolbar Category/Add
  Markup are gone. No automatic sync, no Templates menu after creation
  (templates live in the empty state). Personal columns/order/freeze/presets live
  in the shared compact Glide View bar (`data-glide-view-bar`), not the toolbar.
- **KPI strip:** Grand total, ATL, BTL, Post, Fringes, Contingency via
  `formatMoney(model.settings)`; `SectionTile` stays view-local.
- **Left rail:** "All categories" + one button per category (number, name, % of
  grand, total). Clicking filters the sheet (local state); right-click edits a
  category/account or deletes (roadmap 339). **+ New category** stays in the
  rail. Item 355: collapse to a 40px icon rail + drag-resize (shared
  `usePaneResize`, session-only width) — the `SidebarNav` mechanics.
- **One sheet.** Category/account bands, line rows and markups with signed
  totals. Item 362: fills the page when the designed columns fit, else designed
  widths + scroll; drag boundaries to resize, header → **Fit columns to width**.
  Copy/paste/fill ride `InlineGlideTable`; labels **span** Qty→Cur.

### Grid columns & editability

| Column | Editable | Notes |
| --- | --- | --- |
| Account / Description | line: description; category/account: number + name | Category/account commit parses `"1200  Producers"` → number + name; a bare name keeps the number; band headings are structural (span Qty→Cur) |
| Qty | line | Displays the effective qty from `computeBudget`; linked lines (following or pinned) always write `qtyOverride` on every edit (`commitBudgetLineQty`), unlinked write `qty`; formula qty is read-only; locked shows the effective value non-editable. Strict plain-number parse (`parseBudgetQtyInputResult`); negative clamps 0 |
| Unit | line | Painted enum picker over the library units; typed unknown values are ignored |
| Rate | line | Strict `parseMoneyInput` money text (currency symbols/grouping conventions accepted); commits `rateCents` (2dp display); invalid/ambiguous rejects the whole operation. Read-only when `rateFormula` or `rateOverride != null` (effective value still displayed; paste/fill/clear skip via the shared `isGlideCellEditable` gate) |
| X | line | Strict non-negative multiplier via `parseBudgetMultiplierInputResult` (accepts `0`, `1`, `1.5`, `.5`, surrounding whitespace; rejects blank, negatives, letters, commas, internal spaces, exponents, multiple dots, signs and trailing junk). Commits through `commitBudgetLineMultiplier` (refuses formula X, locked/read-only, unchanged); read-only when `multiplierFormula` (effective value displayed; paste/fill/clear skip) |
| Cur | line | Painted enum picker over the currency codes; displays the symbol + code (`€ EUR`) when not editing |
| Fringes | line | Painted entity multi-picker; typed unknown names create library fringes in the SAME batch |
| Groups | line | Painted entity multi-picker; typed unknown names create library groups in the same batch |
| Total | calculated | The line's LOCAL total (line currency); category/account totals are base; `calculated` role + header `ƒ` cue |

- The grid is the shared **`InlineGlideTable`**, not a bespoke Glide fork:
  fill-width columns with a natural narrow fallback + user resize (item 362),
  fill height, one commit per edit, presence scope `budget:detail:<versionId>`
  keyed by row key (Cost Report `budget:cost:<versionId>` — versions share line
  ids, so the version is part of the scope). **Personal column views (402):**
  the compact View bar opens `GlideViewMenu`/`GlideColumnManagerDialog` (see
  `docs/GLIDE-BREAKDOWN.md` §Column manager) with `item` identity + locked
  `disclosure`; Cost Report has the same, Expenses uses `description` identity,
  and each Library table keeps its own key. Layouts are personal per user/project/grid in localStorage
  `glide-column-view:v1:<user>:<project>:<grid>` (never project state/undo/sync); Reset widths is wired on Budget/Cost. The same compact View bar covers Expenses (`description` identity), each Library table (per-section key) and the Day Manager grids (Times, Precalls, Crew, Locations, Overtime, Expenses, Call Sheet) — hidden columns keep their data, hide the cursor clears selection, row filters still search hidden fields. **Whole-table copy (403):** every Budget-tab grid carries the shared View menu **Copy** group and context-menu copy — `Copy table (current view)` and `Copy all data columns` copy the host's current rows (incl. virtualised ones) with headers and scope disclosure, TSV + HTML, never an edit/undo; `copyFilter` scope metadata wiring for host filters is a follow-up.
- **Validation (396/416):** every rate/qty/X cell in a paste/fill/clear batch
  is validated BEFORE any dispatch; one invalid/ambiguous/blank value rejects
  the whole operation, leaves the previous cells intact, and `BudgetErrorBanner`
  names the first bad cell + how many were rejected. `validateBudgetMultiplierEdits` rejects a bad X batch
  naming the input/line; no dispatch occurs. The modal `MoneyField` and `MultiplierField` use the same validated
  parsers with inline error (Escape reverts, prior value kept); CSV/expense imports reject whole rows with `errors`.
- **Roles & colour (400):** editable cells are the white input surface at rest
  (near-white hover); **calculated** cells (totals, band fringes/groups, Cost
  Report money columns) use the quiet persistent calculated surface (`#eef3f8`
  light / `#1f2a36` dark; hover `#e3ebf3` / `#283646`) and a `ƒ` header cue;
  read-only cells are the neutral grey disabled surface; **structural** band
  headings preserve the band and never take range tint; **action** glyphs
  (disclosure/info/trash) get press feedback only (no data rectangle/fill).
  A row's own `themeOverride.bgCell` (category/account bands) wins over role
  tints. Action glyphs (disclosure/info/trash) stay painted through
  selection/collapse/keyboard navigation; a keyboard-focused action cell gets
  a muted visible outline (no data fill/fill handle). Selection/header uses the
  quiet `bgHeaderHasFocus` + `textDark` contrast rule (no blue slab) and
  non-editable cells get muted focus/no fill handle. Hover policy
  `none|cell|row` — **default `cell`** across all Glide grids (`row`/`none`
  opt-in per grid; `none` keeps focus, clicks, tooltips and touch). Full rules:
  `docs/UI-PRIMITIVES.md` §Glide grids, `docs/DESIGN-LANGUAGE.md`.
- **Peer selection (401):** exact key resolution only (no neighbour fallback);
  collapsed-row descendants show quiet activity on the collapsed heading,
  hidden known columns a quiet header activity, filtered/deleted/other-version
  targets nothing — never a ring on a neighbouring cell. See
  `docs/PRESENCE.md` §Peer selection highlights.
- **Painted pickers:** unit/currency/fringe/group cells render through the kit
  `kitPickerCell` chevron lane and open the SAME overlay editor a double-click
  opens. No DOM picker per cell. The Fringes picker is a per-row `getEditor`
  config (roadmap 338): each item's subtitle is the canonical
  `computeBudget → computedLine.fringes[].cents` contribution plus the library
  definition (`+ $1,200 · 10%`), `—` when not applied; the line modal's
  Fringes checklist shows the same `secondary`. Never re-derive fringe maths.
- **Overlay geometry (roadmap 347):** every Glide cell editor (this sheet,
  Library, Expenses, Day Times, Crew, Breakdown) uses Glide's cell padding —
  no `disablePadding` picker overlay — so the popout text sits at the cell's
  own margins/size/alignment.
- **Actions (416):** no dedicated info column — the info action is an in-cell
  lane (`kitActionFieldCell`) inside the Account / Description item cell.
  Category/account merged headings place the lane immediately beside the label
  (`after-text`, `ACTION_LANE_GAP = 4`, clamped near the trailing edge for long
  labels); line rows use the trailing lane in the editable Description cell.
  Clicking the lane selects that row/cell first (span headings select the span's
  first column) then opens the row's **inspect/edit** target — category/account
  → `BudgetNodeModal`, line → `BudgetLineModal`, markup → `BudgetMarkupModal`
  (roadmap 335: the target is explicit per row kind, NEVER "the first
  context-menu action"). Keyboard: **Alt+Enter** (Option+Enter) opens details
  on editable action-field cells; non-editable structural/locked cells open on
  Enter/Space/double-click. The lane is always painted (quiet at rest,
  emphasized on hover/selection), announced as `Action: <label>` in the ARIA
  mirror, and never copied as data (text editing, type-to-edit, double-click,
  paste/fill/copy/cut/undo unchanged). Right-click (`rowMenuItems`) still lists
  the row actions above the generic copy/paste items. Adding a line is the
  context menu / **Shift+Enter** (quick-adds in the focused row's context via
  `InlineGlideTable.onAddRow`, or appends when nothing is focused; selection
  lands on the new row). Right-click **Add line…** asks a count (1–100) and
  creates N lines in ONE batch (`BATCH_START`/`BATCH_COMMIT`) in the row's
  account. Both are disabled by `readOnly || version.locked`. The trash column
  (`rowActions`) deletes category/account/line/markup after a confirm.
  Markup rows have the info lane + trash only.
- **Collapse/expand (roadmap 340):** a leading canvas disclosure glyph
  (`disclosureGlyphCell`) folds a category's accounts+lines or an account's
  lines; totals stay. It is drawn ONLY when the band has child rows and stays
  visible through selection/collapse/keyboard navigation (muted focus outline
  when focused). Click the glyph or press Enter on it to toggle — view-only,
  survives tab switches, works read-only; arrow keys keep navigating normally.
  **Picking a category in the rail (or All / adding one) unfolds every band.**
  Copy/cut skip it.
- **Bands & header (roadmap 343):** `rowThemeOverride` paints EVERY cell of a
  category/account band — data and the trailing actions lane — with the band
  colour; hover (default cell) never punches a grey hole. The sheet runs
  `heightMode="fill"` so Glide scrolls its rows under a pinned column header.
- **Row filter (roadmap 342):** the toolbar's shared `GlideFilter`
  (`MorphSearchField`) filters the sheet display-only; comma tags AND over
  category/account/line text (unit, currency, fringe/group names, notes). Bands
  survive when a child matches and rows never reorder. The filtered list is the
  grid's own row list (edits/paste/fill use its indices); totals/KPIs stay
  whole-budget and the footer shows a **Filtered** cue. Per-user view state;
  works read-only.
- **Locked/read-only:** `readOnly = !canWrite || version.locked` hides the add
  buttons, trash and context write actions; cells render on the grey disabled
  surface; the in-cell info lane stays and opens the row modal read-only. The
  disclosure stays usable; print/export remain.

### Modals (408 — `docs/MODALS-STUDIO.md` scenarios)

- **`BudgetLineModal`** — **persistent context header** (category › account
  path, summary chips for effective qty mode / active formulas / rate override /
  adjustment count, and every canonical computed error) above **`ModalTabs`**
  (General / Schedule / Adjustments / Formulas; roving arrows/Home/End, only
  the mounted panel gets `aria-controls`; error/override badges stay visible on
  inactive tabs) and a **persistent footer** (More menu → Duplicate / Delete,
  line total, Done hero). Tab switches blur the focused field first so its
  commit lands before the panel unmounts; every write commits on blur/pick, no
  Save button. General: description, effective qty/rate/multiplier (formula or
  override → read-only with explanatory note; multiplier is `MultiplierField`,
  label **Multiplier**, strict X parser + inline error), unit/currency pickers, notes,
  source summary with Pin/Unpin + Jump to Schedule. Schedule: source picker
  (shoot days, role/person, cast, locations), Link/Unlink, live qty state
  (following / pinned / formula-wins, effective + schedule count), impact
  metrics (effective qty, schedule count, line/base total). Adjustments: fringe
  checklist showing canonical `computed.fringes[].cents` contribution +
  definition (`—` when not applied), groups multi-select, applied fringe total
  incl. group-derived note. Formulas: `FormulaField` (autocomplete + searchable
  formula book) for Qty/Rate/X + live result/errors. Locked/read-only disables
  every field and action (Done remains); the reducer refuses locked writes.
- **`ScheduleReviewModal`** (348 + 411) — reviewed sync with a **Rates** section
  (label + breakdown, "Show these lines" closes and applies the `#rate-review`
  sheet filter), freshness line (in-sync / need attention / pinned or formula),
  Budget now / After review / Change tiles (`No cost change`), category/account
  select-alls and prioritized actionable rows grouped category → account →
  department (`prioritizeScheduleDiffForReview`; applicable checkboxes,
  keep/check labelled non-applicable). Viewing never writes. One hero applies
  the selection as ONE batch/undo; read-only disables Apply; locked/non-active
  versions refuse in the pure builder.
- **`BudgetNodeModal`** — single page: available rollup metrics only
  (`nodeDialog.ts`; real $0 stays, unavailable metrics omitted), number, name,
  notes, category group + colour (`ColorField`), footer Delete separated on the
  left plus Add account/line + Done. Number is a label; ids stay stable.
- **`BudgetGroupModal`** — group name, colour (`ColorField`), In budget
  (Yes/No), notes, Delete. Opened by the Library's colour swatch cell.
- **`BudgetMarkupModal`** — the ONE markup editor shared by the sheet (New
  markup / item-cell info lane) and Library → Markups: name, kind, calc, percent or amount
  (validated `MoneyField`), compound, Delete; commits on blur/pick, read-only
  disables writes. Scope/cap fields stay model-only.

## 3. Versions & lock (`BudgetVersionMenu.tsx`)

- Trigger: `Budget: <name>` + lock icon + chevron; the kit
  `ItemManagerDropdown` (`theme="light"`, label "Budget", minItems 1) with
  create, rename, duplicate, select, delete and trash restore.
- **Create adds a BLANK version**; **Duplicate clones the active version
  copy-on-write**. The chart and library are shared across every version.
- Delete moves the version to `versionTrash` (30-day TTL + newest 10); the
  last version is protected; trash is a modal with Restore per row.
- **Lock:** lock/unlock button; `BudgetTab` computes the pinned map with
  `lockBudgetVersion` and dispatches `LOCK_BUDGET_VERSION`. **Unlock does not
  unpin.** A locked version hides budget editing and the reducer refuses budget
  content mutations (`isActiveBudgetVersionLocked`: chart/lines/links/pin/
  library/settings/template/import); version management (select/create/rename/
  duplicate/delete/restore, lock/unlock), expenses/POs, printing and export
  still work. Compare is phase 4.

## 4. Library view (`BudgetLibraryView.tsx`)

- **Section navigation (410):** `BudgetLibraryNav` lists General, Overtime, Fringes, Groups, Globals, Units, Currencies, Markups as a real tablist (counts; roving arrow/Home/End). ONE section is mounted at a time; the choice persists per user/device in `lemon_schedule_budget_library_section` (default `general`; stale/invalid falls back). Vertical rail from `lg` (≥1024), contained horizontal strip below `lg` (e.g. 768). Switching blurs the focused field first (commit-on-blur), saves each table's `GlideViewState` and restores the incoming table's scroll/selection. Tables carry presence scopes `budget:library:<key>` and each has its own personal column layout/View bar key.
- **General:** budget settings — base currency (new budgets default from project timezone, 354), decimals, negatives and fringe posting as kit dropdowns with one-line explanations (356), plus a read-only cost-context line. Symbol derives from Currencies (341).
- **Overtime (358):** Crew/Cast policy cards (paid day, tiers, 6th/7th day, notes) open `OvertimePolicyModal` → one `SET_PRODUCTION_INFO` write; read-only still opens to inspect. Day Manager records actuals; Cost Report shows the outcome.
- **Fringes / Groups / Units / Currencies / Markups:** one `InlineGlideTable` per section with add button and the dedicated `rowInfo` (i) column (Budget Library tables intentionally keep it), delete confirm (in-use fringe/group/unit/currency clears its reference from active-version lines in the same confirm/batch). Fringes: name, calc (Percent/Fixed per unit/Flat), percent, amount, cutoff, posting, groups picker (range-id stays model-only). Groups: name, colour swatch cell (canvas `colorSwatchCell`, no DOM cell; click opens `BudgetGroupModal` where `ColorField` picks), in-budget Yes/No. Units: name, plural, type (Time/Quantity/Flat/Percent), hours. Currencies: code, symbol, rate to base (blank = missing; capped `h-80` scroller within section); **Sync rates** fetches keyless ECB Frankfurter `.dev/v1` (base = 1, reciprocal `rateToBase`), writes rates + `ratesSyncedAt` in ONE batch (failure leaves rates untouched; hand editing wins; per-line `fxRate` untouched). Markups rows open shared **`BudgetMarkupModal`** (shared with the sheet); table is read-only except Add/Delete/(i). Deleting an in-use definition states "Used by N lines — those references will be cleared" (no where-used jump); deletes undoable.
- **Globals:** System values card above the table — readable labels, subdued calculated values, a text `Calculated · read-only` badge, amber error line, selectable/copyable formula identifiers; **Formula book** opens `FormulaBookModal` in reference mode (`showInsert=false`). Globals table: symbol, description, value, formula (read-only); row (i) opens `BudgetGlobalModal` with shared `FormulaField` (346).

## 4b. Cost Report & Expenses views

### Cost Report — peer tab (`CostReportGrid.tsx`)
- Same rail (EFC + variance), filter/collapse and cost KPI strip (Budget, Actual, Committed, EFC, Variance, % Used). Shared `InlineGlideTable` over `buildCostRows`: category → account → line bands, account "Unallocated" child, project bucket; Budget/Actual/Committed/ETC/EFC/Variance/% Used/Reason columns. Money columns are `calculated`; ETC/reason are the only editable line cells. No second table renderer.
- Toolbar: as-of date, period menu, filter/counts context, **Reports** template-first menu (Cost Report template → Print / Save as design…) and **More → Export CSV**. `computeCostReport(project, { asOf, from, to })` feeds every number; **period narrows Actual only — EFC/variance/% used stay as-of**. Out-of-budget categories show a "not in budget" cue; variance is colour + arrow + text.
- Line rows edit `ETC` (strict `parseMoneyInput`; blank clears override; malformed/ambiguous rejects whole operation via `BudgetErrorBanner`) and `Reason`; right-click → **Use automatic ETC** clears it. Edits gated by `readOnly || version.locked`; print keeps the DOM report table (never canvas).

### Expenses (`ExpensesView.tsx`, `ExpensesGrid.tsx`, `ExpenseModal.tsx`) — 409
- **Toolbar:** primary **Add expense**; **Filters** toggle (badge count) opens a collapsed panel with From/To, Status, Method, Account (`SearchMenu` with All/Unallocated leading actions; matches the **effective line-first account** via `resolveExpenseAccount`, same as the Cost Report), Day (`DayPickerList`) and Reset; active filters render as removable **chips** + Reset. **CSV** menu groups Import CSV…, Export CSV (all) and (when filtered) Export filtered CSV (N). CSV import parses into `BULK_ADD_EXPENSES`; any `errors` row (bad/ambiguous money) rejects the WHOLE import with row/column details; unmatched accounts/POs stay Unallocated/blank.
- **Ledger:** shared `InlineGlideTable` — Date, Description, Account / line, Vendor, Method, Status, Amount, PO. Account cell distinguishes line allocation (`account › line`), account-only (`account (account only)`) and `Unallocated`; PO shows `No PO`; stale refs surface a warning. Status cells tinted by `statusTones.ts` with label always painted. The Description cell carries the in-cell action lane (`Edit expense`, or `View expense` when read-only) and opens the modal; trash deletes, right-click mirrors; copy/paste/fill share plumbing; whole-table copy uses the shared View menu Copy group and context menu (roadmap 403). **One totals strip** (Actual · Committed · Petty cash · This period with row hint) + **footer row count** ("N of M expenses") and Filtered cue. Empty states are actionable: no expenses → Add first / Import CSV; no filter match → hidden count + Clear filters.
- **Grid validation (396/398):** amount edits use `parseMoneyInput`; account edits resolve label/number/id/Unallocated via `expenseAllocation.ts`. One invalid amount/unknown pasted account rejects the whole batch (`BudgetErrorBanner` names rows; prior values kept). The compact personal View bar (Manage columns, presets, Show all, hidden count) sits above the ledger like the other embedded grids. Same-account edits keep the existing line; a different account/clearing confirms first when it would clear a real line allocation (account-level/Unallocated). Only `accountId`/`lineId` patches are sent; other fields stay intact.
- **`ExpenseModal`** — ONE editor (Budget + Day Manager): **Spend / Allocation / Receipt & Notes** tabs (`Seg` tablist) + **persistent header** (amount, allocation shortcut chip with badge + account/line summary jumping to Allocation, PO label, stale-allocation warning, inactive-tab validation alerts `Fix on Spend` / `Open Receipt & Notes`). Panels stay mounted (`hidden`) so drafts survive switches; switching blurs the focused field (commit-on-blur). Spend: date, amount (`MoneyField` validated), description, vendor, method, status, currency, PO (incl. No purchase order). Allocation: status card + account picker (Unallocated / accounts grouped by category) + line picker (Account only (no line) / lines; picking a line pins its account) with consequence preview/confirm before clearing a line. Receipt & Notes: http(s)-only link (`Open receipt`) + notes. Every write is one `UPDATE_EXPENSE` on blur/pick; delete confirms with persistent suppress key; one Done hero; read-only disables every write.

### Day Manager → Expenses
- `dayTabs`/`DAY_TAB_OPTIONS` include `expenses`; registry section `wide: true`, `copyable: false`, `tabs: ['all','overview','expenses']`. Filters `project.expenses` by `dayDate === day.date || dayNumber === day.chronoDay`; **never stores a ledger in `daybreakMeta`**. Summary is count + Actual.
- Card is the SAME `ExpensesGrid` with `hideDate` (day known), `presenceScope="day:<chronoDay>:expenses"`, `fill={false}`, compact `emptyLabel`; **Add expense** quick-adds an editable row attributed to this day without opening the modal; the Description cell's info lane → shared `ExpenseModal` (full tabs; day context from the row). Actual/Committed totals + **Create a budget** CTA remain; read-only hides every write. `DayManagerPage` root-owns `ExpenseModal` (`actions.openExpense`). Copy-from-day never copies expenses; call sheets never print costs by default.

## 5. Reports — `budgetTable` block

### Block + inspector

`ReportBlock.type` includes `'budgetTable'`; it is a project-wide LEAF — top
level or inside `columns`, **never inside any repeat** (the commit guard
`budgetTableOffenders` rejects it) or a Call Sheet zone. Palette: "Budget Table"
first, then the "Budget View" starter (Repeat Categories → Accounts → Lines);
`makeReportBlock` defaults `budgetMode: 'topsheet'`.

```ts
budgetMode?: 'topsheet' | 'accounts' | 'lines' | 'costReport' | 'hotCost' | 'cashflow' | 'comparison';
budgetCategories?: string[]; budgetAccounts?: string[];   // unset = all
budgetColumns?: string[];                                  // subset of mode columns
budgetVersionId?: string; budgetCompareVersionId?: string; // comparison
showZero?: boolean; showFringes?: boolean; showNotes?: boolean; showPercent?: boolean;
costAsOf?: string; costPeriod?: { from; to };
```

`BudgetBlockControls.tsx`: Mode Seg, category/account/column checklists, Zero
rows / % / Fringes / Notes toggles, As-of/Period, Budget/Compare-to picks;
`hotCost`/`cashflow` stay reserved and fall back to `topsheet`.

**Print scope:** `ReportPrintDialog` shows ONE Budget scope card for every
budget table/repeat — ATL/BTL/Post, categories, accounts, Library line groups.
The print context rebuilds from `computeBudget(project, { filter })`, so nested
repeats and tables print the same subset and recomputed totals (markups too).

### Read model (`src/lib/reportBudget.ts`)

`buildBudgetReport` shapes rows/columns from `computeBudget` (never re-derives money); `budgetReportMode()` is the ONE gate.
- **topsheet** — one category row per category + subtotal/markups/grand; `#`, Account, %, Subtotal, Fringes, Total.
- **accounts** — category header + account rows + totals; `#`, Account, %, Base, Fringes, (Notes), Total.
- **lines** — category/account headers, line rows, account subtotal (>1 line), totals; Account, Description, Qty, Unit, Rate, X, Cur, Fringes, %, (Notes), Total (base).
- **costReport** — `buildCostReportReport` on `computeCostReport`: category/
  account/line rows + Unallocated; Budget/Actual/Committed/ETC/EFC/Variance/
  % Used/Reason. `costAsOf`/`costPeriod` narrow Actual only.
- **comparison** — `buildComparisonReport(primary, original, options)` reads two
  versions from `ctx.budgetForVersion` (memoized): category/account rows +
  subtotal/markups/grand with `#`, Account, Original, Budget, Variance
  (`budget − original`, signed cents), Var % (blank when original 0). Read-only.

`showZero` hides zero rows; `showFringes`/`showPercent` drop columns; `showNotes`
adds Notes. Category selection filters all modes; account selection does not hide
a top-sheet category. `ReportBudgetTable.tsx` renders the shared
`.report-table-cols`/`.rm-row` recipe (header repeat + keep-with-next; budget
money settings). No budget → designer hint; print renders nothing (compare hints).

### Collections + fields (`reportData.ts`, `reportFields.ts`)

Collections: `budgetCategories`, `budgetAccounts`, `budgetLines`,
`budgetLinesOfAccount` (child), plus `costReport`, `expenses`, `expensesOfDay`
(child of `days`) and `purchaseOrders` — all carry canonical computed totals.
Nested Accounts/Lines narrow through the record chain (category → account →
line); budget collections are gated to the top level or their own hierarchy,
and `budgetKinds` filters the one field family per level. Budget categories/
accounts/lines are also `@` reference items (stage 2 offers only item fields).

**Custom view:** Repeat Budget Categories → Repeat Budget Accounts → Table
Budget Lines (or the "Budget View" starter). Tables are leaves, so the line
table sits INSIDE the accounts repeat; print groups/lines filters apply.
Fields: document totals (`budgetGrandTotal/BaseTotal/Atl/Btl/Post/Fringes/
Contingency/Net/CostPerShootDay`), per-level item fields (`budgetCategory*`,
`budgetAccount*`, `budgetDescription/Qty/Unit/Rate/Multiplier/Currency/
LineTotal/LineTotalBase/PercentOfGrand/Notes`), plus `cr*`/`expense*`/`po*` in
`docs/REPORTS-DESIGNER.md`. `ctx.budget`/`ctx.costReport` compute ONCE in
`buildReportCtx`; `ctx.budgetForVersion` memoizes comparisons.

### Built-in transient prints (`src/lib/budget/reportTemplates.ts`)

`budgetReportDesigns(budget)` returns fresh designs (never seeded): Top Sheet,
Account Detail, Budget Health, Cost Report — Budget vs Actual and Version
Comparison (two versions); the Cost Report tab also offers `costReportDesign()`.
The toolbar's template-first **Reports** menu (`BudgetReportsMenu`, menu labels
shortened by `reportDesignMenuLabel`) passes a template to `ReportPrintDialog`
(never `window.print()`) or saves it via `ADD_REPORT_DESIGN`. Save as design
defaults to a deterministic unique name (`reportDesignNames.ts`:
`uniqueReportDesignName` → `base`, `base (2)`, …), and typing an existing name
asks before replacing that explicit target (`findReportDesignByName`); it never
silently duplicates or overwrites.

## 6. Schedule-driven budget (live links + reviewed sync)

- `computeScheduleQuantities` (`lib/budget/scheduleSync.ts`) reads the SAME
  canonical day model as the Day Manager/DOOD (`computeRowData` + `buildDayViews`):
  shoot/prep/post days, per-person/per-role crew days, cast days, location days
  and element days.
- **From schedule** = Feature chart + linked lines (shoot days → 2400; one per
  working crew person → 2100; one per working cast member → 1400 `N. NAME`; one
  per used location → 3200). Rates start at zero; the empty-state card previews
  counts only.
- **Live links (397):** a `source` line derives quantity at read time; the sheet
  and modal display the **effective** qty (`budgetQtyState` mode formula/linked/
  pinned/manual + live schedule count). Editing Qty ALWAYS writes `qtyOverride`
  (pinned), including a second/third edit (updating the pin); formula Qty is
  read-only; Pin/Unpin freezes/restores following the schedule; locked/read-only
  shows the effective value non-editable and refuses writes. A missing target is
  0 + an amber warning. Rate is stored `rateCents` (`rateOverride` stays a
  data/agent seam). **There is no automatic sync**; locking a version pins
  linked quantities. System globals work without generation (`=SHOOT_DAYS * 2`);
  `WRAP_DAYS`/`WRAP_WEEKS` are 0, prep/post weeks divide days by 5.
- **Schedule review (348 + 411):** `computeScheduleBudgetDiff` (`lib/budget/
  diff.ts`) returns add/update/remove/keep/check rows; the modal prioritizes
  actionable categories/accounts/departments first. The toolbar shows schedule
  freshness only when relevant — `Quantities up to date` or `N schedule changes`
  (manual/blank budgets with no links show nothing) — and a separate pricing
  chip (`N zero rates to review` / `Prices complete`) toggles the `#rate-review`
  sheet filter. `computeBudgetReviewStatus` (`priceReview.ts`) is the ONE read
  model behind toolbar, filter, modal. Rates section: zero rates are ambiguous
  (may be intentional free) and counted for review; explicit `rateOverride: 0`
  is exempt; formula-zero and invalid (formula error/missing FX) count as
  needs-review; "Show these lines" closes the modal and filters the sheet.
  Viewing/counting never writes.
- The review modal explains links are already live, shows before/after
  (cost-neutral) and lets each group or row apply or stay. Apply refreshes
  stored snapshots + requested adds + explicit removes only — never rates,
  chart/library, fringes/globals or manual lines. Locked/read-only/non-active
  versions can inspect but refuse Apply (`buildScheduleDiffApply` refuses locked/
  non-active; UI disables Apply when read-only).

## 7. Later phases (forward-looking — do not treat as built)

- **Phase 2 — Cost Report & Expenses — LANDED.** §4b. PO authoring is
  action/bridge-only (no PO modal yet).
- **Phase 3 — Overtime — SPLIT (item 358).** Project policy lives in Budget →
  Library → **Overtime** (crew + cast); the Day Manager's **Overtime** section
  records actual call/wrap, carries per-department daily-hours/OT-multiplier
  overrides (same header fields as pre-calls) and shows the crew/cast hours and
  cost grids, with **Post to expenses** in one batch. The Crew-card button/modal
  is retired; report fields and copy-from-day are unchanged.
- **Phase 4 — Advanced.** Version compare (+ Original/Variance) — LANDED;
  cashflow, incentives/credits, currency report, AICP/episodic, approvals/
  petty-cash, MMB import/export remain; each its own branch.

## 8. UI-kit gaps (actual)

- `NumberInput` is the one numeric primitive (`fields.tsx` adapters:
  `NumberField`, `MoneyField`, `PercentField`); `ColorField` is reused. No
  generic `Stat`/`EmptyState`: `SectionTile`/`BudgetEmptyState` stay local.
- Already sufficient: `Button`, `Seg`, `DropdownMenu`/`ItemManagerDropdown`,
  `Checklist`, `Modal`/`ModalFooter`, `PageToolbar`, `ThemeScope`,
  `InlineGlideTable` + kit control cells, app glyphs, `SearchMenu`,
  `DayPickerList`, `GlideFilter`, `FormulaField`; Glide column views/manager =
  kit `GlideViewMenu` / `GlideColumnManagerDialog` (v0.2.24, consumed).

## 9. Prefs & state

- Project state: the entire `Budget` + `project.expenses`/`purchaseOrders`.
  Local view state: focused category/rail menu, open modals, row filter, band
  collapse, cost as-of/period (kept in `BudgetView` across Budget↔Cost), ledger
  filters/chips, library section. Persisted per-user prefs: library section
  `lemon_schedule_budget_library_section`, per-project column widths
  (`lemon_schedule_glide_cols_budget_<projectId>` / `_cost_`), personal column
  layouts (`glide-column-view:v1:<user>:<project>:<grid>`, local only) and dialog
  `suppressKey`s.
- The budget is never in a second context/store; `BudgetTab` reads the project
  once and passes the model/readOnly down. Children take the store only for
  `dispatch`; no row component calls `useProject()`.
