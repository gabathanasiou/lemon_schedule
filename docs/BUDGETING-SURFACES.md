# Budgeting — surfaces manual (Budget tab, reports, later phases)

Status: **phase 2 LANDED (2026-10-30, RM 334); safety/UX batch 396–398 + 406–411 (2026-12-14); personal Glide column views (402) + strict X (396/416); compact summary + all columns always visible (407 superseded 2026-12-15); budget formulas (2026-12-15): floating validation, normal-money rate formulas, `LINK_QTY`, line-property refs (`Qty/Rate/Mult/Total`), inline Globals editing, safe global rename/delete, glyph-only tooltips**
— Budget / Cost Report / Expenses / Library are peers, plus the Day Manager card.
Companions: `BUDGETING.md`, `BUDGETING-RESEARCH.md`; this file owns the screens +
`budgetTable` — read it before changing `src/components/budget/`.

## 1. Budget tab — navigation & shell

- `src/lib/appNav.ts`: Budget is an `AppTabId` between Production and Reports (⌘/Ctrl+8). **Four peer places:** Budget (`#/budget`), Cost Report (`#/budget/cost`), Expenses (`#/budget/expenses`), Library (`#/budget/library`); `SUB_TAB_LABELS.budget` covers all.
- `src/components/AppHeader.tsx`: `TAB_ICONS.budget` = Wallet. `src/App.tsx` renders `<BudgetTab subTab onSubTabChange onPrintDesign>` and registers the Budget tab pop-out. All user navigation goes through `go()`; never raw `setActiveTab`. `isPhoneSupportedPlace` excludes Budget (desktop/iPad only).
- `BudgetTab.tsx` is the composition root: one project/`computeBudget` read, version menu, empty state, JSON import (hidden input + replace confirm). It passes `readOnly` and the computed model down; `BudgetView`/`BudgetLibraryView` take the store only for `dispatch`; no row component calls `useProject()`.
- **One toolbar, four peer tabs (406):** `PageToolbar` renders Budget | Cost Report | Expenses | Library as ONE tab strip with one active pill (`SUB_TABS`), plus `BudgetVersionMenu` + `?` **Help & Shortcuts** (`BudgetHelpModal.tsx`, `help/BudgetHelp.tsx`; visible on every sub-tab and empty state) — **no inner `Seg` switch**. `onChange` routes via `onSubTabChange` → `go()`; pop-out switches reuse the history route (if the pop-out changes sub-tab while the main window is elsewhere, shared state only via `setBudgetSubTab`; R2 #10 / 406). Light `ThemeScope`; chrome from `ProjectChromeScope`.
- **Budget ↔ Cost Report share state:** `BudgetView` stays mounted across those modes, keeping row filter, cost as-of/period and sheet anchor (top row + selected cell via `GlideViewState`); Expenses/Library unmount it.
- **Cost Report** (`CostReportGrid.tsx`): same sheet tree/`InlineGlideTable` recipe (same View bar with `item` identity + locked `disclosure` + Reset widths), compact summary bar (EFC headline + variance badge + budget/actual/% chips, expandable), inline ETC + reason, template-first Reports menu and More → Export CSV. **Expenses** (`ExpensesView.tsx`, §4b): focused ledger (`description` identity, View bar with personal columns/presets) + shared `ExpenseModal`. Neither is a second budget engine (they read `computeCostReport`).
- **Empty state** (`BudgetEmptyState.tsx`) is the only trigger when `project.budget === undefined`, any sub-tab: Blank, Feature, From schedule (preview counts, no wizard), Import JSON; notes live links/reviewed sync and visible project state to viewers.

## 2. Budget view (`BudgetView.tsx`, `BudgetGrid.tsx`)

- **Layout (407):** one compact summary bar with expandable breakdown, category rail left, one always-expanded sheet and a slim scope footer (no duplicate totals). Category/account rows are inline bands (grey), line rows white; markup rows sit beneath with signed totals.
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
- **Compact summary (407):** `BudgetKpis.tsx` renders ONE bar (`data-budget-summary`, `data-budget-summary-mode`, `aria-label="Budget summary"` / `"Cost report summary"`) plus Show/Hide breakdown (`data-budget-summary-toggle`, `aria-controls="budget-summary-breakdown"`), replacing KPI tiles/duplicate footer totals; strings only from `lib/budget/summary.ts` over canonical compute fields. **Budget:** Grand total + Whole budget; ATL/BTL/Post chips (+ Other if non-zero); breakdown Base costs, Fringes, Contingency & markups, group names with % of grand, scope/export notes, glossary legend. **Cost:** EFC + Whole cost report; variance badge `data-budget-summary-variance="under|over|on"` (`On budget` / `↓ $ under` / `↑ $ over`); Budget/Actual/% Used chips; breakdown Budget (incl. markups), Actual, Committed, ETC, EFC, Variance, % Used, scope/period notes (`As of … · Period: …`, period narrows Actual only), export notes, definitions. `BudgetScopeFooter` carries only selected category total/variance (or whole counts), `Filtered · totals stay whole budget|cost report` (`data-budget-filtered`) and `X of Y rows shown`.
- **Left rail (339/349/355/407):** "All categories" + one button per category (number, name, % of grand/used, total/EFC, cost variance); click filters the sheet, right-click edits/deletes in Budget; **+ New category** stays. Collapses to a 40px icon rail (session width via `usePaneResize`; **Show/Hide categories** icons). Default `auto` collapses when `workspaceWidth < expandedRailWidth + designedSheetWidth + 8` (`shouldAutoCollapseRail`; Budget 962 / Cost 1150); manual Hide/Show is a sticky session preference until reload; width survives collapse/expand. Every category reachable as a numbered/initialled button with tooltip + aria (`data-budget-rail-item`), plus All categories, expand (`data-budget-rail-expand`) and New category. Attrs: `data-budget-category-rail`, `data-collapsed`, `data-auto-collapsed`, `data-rail-preference="auto|expanded|collapsed"`.
- **One sheet (362/402/407).** Category/account bands, line rows and markups with signed totals; fills page when columns fit, else natural/designed widths + horizontal scroll (12px gutter); drag edges to resize, header → **Fit columns to width**. Copy/paste/fill ride `InlineGlideTable`; band headings **span** Qty→Currency. **All columns always visible:** `columnLayout.ts` (962/1150) feeds 402 View specs; every column renders — width never hides one, no `ResponsiveColumnsNotice`/Show-all pref; `useResponsiveBudgetColumns` returns all, `responsiveColumns.ts` keeps only `shouldAutoCollapseRail`. **Band heading fallback (R3):** `headerSpan.ts` + `BudgetGrid` merge `item, qty, unit, rate, x, cur` while contiguous; if 402 reorder/hide splits them, only FIRST visible member paints `row.item` + info lane, others blank structural cells; hiding all paints none. Tests: `budgetResponsive.test.ts`, `budgetSummary.test.ts`, `budgetHeaderSpan.test.ts`.
- **Column labels (407):** View/header labels are `Mult` (was X) and `Currency`
  (was Cur), with descriptions in `columnLayout.ts` (Mult = multiplier on Qty ×
  Rate; Currency = line Rate/Total currency while band totals convert to base;
  ETC/EFC/Variance etc.); budget groups Sheet / Rate & quantity / Adjustments /
  Totals, cost Sheet / Cost / Forecast.

### Grid columns & editability

| Column | Editable | Notes |
| --- | --- | --- |
| Account / Description | line: description; category/account: number + name | Category/account commit parses `"1200  Producers"` → number + name; a bare name keeps the number; band headings are structural (span Qty→Currency when contiguous; `headerSpan.ts` fallback) |
| Qty | line | Effective `computeBudget` qty. **All row glyphs sit trailing right:** Σ (formula, even when linked / formula wins over pin) or link/pin (Schedule) — click or Alt+Enter opens the action; manual numbers have no glyph; a rate override shows a lock glyph (click → Line details → General). Hover explanation **glyph-only** (over that icon, never cell body) in short source form: formula `=expr`, linked `Following cast 11. VIOLET` / `Following production days`, pinned `Pinned cast 11. VIOLET`. Body edits normally (locked inspect only); linked edits write `qtyOverride` (`commitBudgetLineQty`); typing a number over a formula replaces it atomically (clears formula; linked Qty pins); paste/fill/range clear skip formulas. `parseBudgetQtyInputResult` clamps negatives to zero with floating feedback. Clipboard uses raw value. |
| Unit | line | Painted enum picker over the library units; typed unknown values are ignored |
| Rate | line | Strict `parseMoneyInput` money text (currency symbols/grouping conventions accepted); commits `rateCents` (2dp display); invalid/ambiguous rejects the whole operation. Read-only when `rateFormula` or `rateOverride != null` (effective value displayed; stored formulas open inline with trailing Σ, override-only cells show a lock glyph and open Line details → General; paste/fill/clear skip via the shared `isGlideCellEditable` gate). Rate formulas use normal major money units (`=500` → £500) converted once via `rateMajorToCents`. |
| Mult (was X) | line | Strict non-negative multiplier via `parseBudgetMultiplierInputResult` (accepts `0`, `1`, `1.5`, `.5`, surrounding whitespace; rejects blank, negatives, letters, commas, internal spaces, exponents, multiple dots, signs and trailing junk). Commits through `commitBudgetLineMultiplier` (refuses formula X, locked/read-only, unchanged); read-only when `multiplierFormula` (inline `=` opens its expression; trailing Σ; effective value displayed; paste/fill/clear skip). Header/View label **Mult**; description "Multiplier applied to Qty × Rate" |
| Currency (was Cur) | line | Painted enum picker over the currency codes; displays the symbol + code (`€ EUR`) when not editing. Header/View label **Currency**; line Rate/Total use it, band totals convert to base |
| Fringes | line | Painted entity multi-picker; typed unknown names create library fringes in the SAME batch |
| Groups | line | Painted entity multi-picker with library dots (`glideLabelDots.ts`, `groupDotColor`) beside names even when locked; typed unknown names create library groups in the same batch |
| Total | calculated | The line's LOCAL total (line currency); category/account totals are base; `calculated` role + header `ƒ` cue |

- **Single-cell Delete/Backspace/Clear (429 + formula layers):** one press removes one layer — formula → previous pin/live; pinned → live link; **live linked → unlink keeping current charged Qty as manual**; next Delete on manual Qty/Rate → 0, Mult → 1 (`resetSingleCell`/`BudgetGrid.clearCell`); rate overrides, locked cells and range edits protected; one undo each. **Single-cell numeric replacement** over a formula commits atomically (`replaceFormulaWithNumber`: clears formula, normal numeric/pin semantics — linked Qty pins; rate override protected). **Multi-cell formula input/fill:** a `=` formula over selected Qty/Rate/Mult cells (or fill-handle drag) writes every eligible cell after validating every target — one invalid target rejects the whole fill with one message, no partial writes; protected cells skipped, backing values/pins preserved, **refs stay absolute to the referenced line**, one undo; numeric multi-cell input still range-fills skipping formulas. **Keyboard:** Shift+Enter add in context; Alt/Option+Enter cell action/chooser (info/Σ/link/pin/rate lock); Shift+F10/ContextMenu row/header menu; F1 Formula Book; Alt/Option+Shift+Enter duplicate line; Alt/Option+Delete delete line after confirmation; Delete layers above; Tab/arrows, typing/Enter/F2 edit, Esc cancels; ⌘/Ctrl+C/X/V + Z undo/redo.
- The grid is shared **`InlineGlideTable`** (not a bespoke fork): fill-width columns + natural narrow fallback + resize (362), all columns always visible with horizontal scroll (407 superseded), fill height with `GLIDE_SCROLL_GUTTER` (428), one commit per edit, presence scopes `budget:detail:<versionId>`/`budget:cost:<versionId>` keyed by row key. **Personal column views (402):** View bar opens `GlideViewMenu`/`GlideColumnManagerDialog` (`docs/GLIDE-BREAKDOWN.md` §Column manager) with `item` identity + locked `disclosure`; Cost Report same, Expenses `description`, each Library table own key. Merged Columns page lists hidden rows muted with checkboxes (no Reveal), adds `Save current layout as…`, no undo. Layouts personal per user/project/grid in localStorage `glide-column-view:v1:<user>:<project>:<grid>` (never project/undo/sync; Budget/Cost include version id); Reset widths on Budget/Cost. View bar on Expenses/Library (per-section key) and Day Expenses; other Day Manager grids (Times, Precalls, Crew, Locations, Overtime, Expenses, Call Times) use `viewKey={false}`, no bar. Hidden columns keep data, hide clears selection, row filters search hidden fields; Budget/Cost locked disclosure lane label **Row disclosure**. **Whole-table copy (403):** View menu **Copy** group + context menu — `Copy table (current view)` and `Copy all data columns` (incl. personally hidden via `copyAllColumns`), headers, TSV + HTML, never edit/undo; raw values from `gridRows` (2dp money, signed variance, percent), `*Display` keeps formatted paint; `copyFilter` discloses collapse/focus/category scope. **Delete/Backspace on Budget/Expenses descriptions keeps prior text** via host guard (`value.trim() || current.description`); clear descriptions in the row modal.
- **Inline formulas (419/427):** `=` on editable line Qty/Rate/Mult opens shared `FormulaField` in cell overlay; prefix consumed; existing expressions open on Enter/double-click selected; typed digit starts single-cell numeric replacement (clears formula/pins linked Qty). Editor widens (240–600px), wraps (textarea ≤6 lines then scrolls), portaled to body so Glide never clips it; Enter commits (Shift+Enter no newline); preview shows result + named inputs. **Autocomplete on bare `=`** (kit `SearchMenu`) is categorized/browsable — System, Project, This line (`LINK_QTY`, healthy source only), Lines (account-grouped search by description/account/Qty; `@ Reference a line…` / `Another line’s Qty…`), Functions. **Two-stage `@` picker (Qty/Rate/Mult):** `@`/action → line picker → pick inserts bound `@<Label>.` and opens compact `.Qty/.Rate/.Mult/.Total` list with live values; typing `.` reopens. Properties: Qty = effective qty; Rate = effective rate (normal major units); Mult = effective multiplier; Total = local base major units incl. percent/cap/rounding (before FX/fringes/markups); refs never in globals. Unknown/incomplete property blocks commit; no silent `.Qty`; clicking line opens property list. ↑/↓ choose, Enter/Tab inserts/commits, click-away commits; invalid draft stays open on Enter/Tab; click-away keeps previous value with brief feedback. **Book button** right of cell/modal fields or **F1** opens Formula Book without committing (System/Project/This line/Functions, live values/errors); `Esc` layers book → property/suggestions → cancel. Symbols/functions/property suffixes uppercase on commit; Rate uses `rateMajorToCents`; errors show code at cell + mark totals incomplete, never zero-on-error. Writes touch only the formula field; refs stored `@<lineId>.<Property>`, resolved by `resolveLinePropertyGraph` before filter/sort (`#REF!` missing line/property, `#CYCLE!` loops, dependency errors propagate), survive rename, keep targets on duplicate line, remap on duplicate version, no cross-version links/rebinding; paste/fill skip formulas; locked/read-only never open it.
- **Direct `@` on a Qty cell (schedule link, not formula):** typing `@` on editable manual/linked Qty cell with no Qty formula opens separate `ScheduleLinkField` overlay (never formula suggestions): one searchable kit `SearchMenu` accordion with compact collapsed **Production days / Cast / Crew / Locations / Elements** categories and counts; linked lines pin **Unlink from schedule** + current source first; selecting links/changes/unlinks immediately (Esc cancels; arrows + Enter/Tab navigate). Line modal's Schedule tab uses same grouped source picker design (plus Pin/Unpin + follow preview).
- **Validation & quiet feedback (396/416 + formulas slice):** every rate/qty/X cell and formula draft in a paste/fill/clear/edit batch validates BEFORE dispatch; one invalid/ambiguous/blank value rejects the operation and keeps previous cells/expressions. `validateBudgetMultiplierEdits` rejects a bad X batch; `validateFormulaDraft` refuses invalid formulas (prior value kept); `replaceFormulaWithNumber` commits single-cell replacement. Shared `BudgetFeedback` replaces `BudgetErrorBanner` on BudgetView/Expenses/Cost Report/Library: one floating pointer-events-none card near failing cell/grid (no stale/duplicate across Budget/Cost), auto-dismiss ~4 s, clears on success/Escape, replaced by newer, never steals focus, single sr-only announcement + pop-out clamping; library errors clear on unmount; rejected paste = one summary (“N invalid rates · nothing pasted”). Stored formula errors stay at cell (red code) + line/helper surfaces; affected totals flag incomplete (`totalsIncomplete`/`formulaErrorCount`): Budget/Cost summary bar quiet `Incomplete` pill + breakdown note (“Totals exclude N line(s) with formula errors — fix the flagged cells”), reports/print `Incomplete totals — N line(s) with formula errors` strip, Budget CSV trailing `Notice: Incomplete totals - N line(s) with formula errors; fix flagged formulas` line (healthy CSV unchanged). Modal `MoneyField`/`MultiplierField` keep inline errors; CSV/expense imports reject whole rows with `errors`.
- **Roles & colour (400):** editable cells white surface; **calculated** cells (totals, band fringes/groups, Cost Report money) quiet calculated surface (`#eef3f8`/`#1f2a36`, hover `#e3ebf3`/`#283646`) + `ƒ` header cue; read-only neutral grey; **structural** headings keep their band (no range tint); **action** glyphs (disclosure/info; trash on Expenses/Library) press feedback only. Row `themeOverride.bgCell` (bands; tints keep hue under low-alpha selection wash, v0.2.27) wins; action glyphs stay painted through selection/collapse/keyboard (muted focus outline, no fill handle). Selection/header quiet `bgHeaderHasFocus` + `textDark`. Hover `none|cell|row` — **default `cell`**; `row`/`none` opt-in, `none` keeps focus/clicks/tooltips/touch. Rules: `UI-PRIMITIVES.md` §Glide grids, `DESIGN-LANGUAGE.md`.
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
- **Actions (416/407):** no dedicated info column and **no persistent trailing trash column** (designed Budget sheet 10 columns, e2e asserts 10). Info action is an in-cell lane (`kitActionFieldCell`) inside the Account/Description item cell: category/account merged headings place it immediately after the label (`after-text`, `ACTION_LANE_GAP = 4`, clamped near trailing edge); line rows use the trailing lane in the editable Description cell. Clicking the lane selects that row/cell then opens explicit per-row **inspect/edit** target (`BudgetNodeModal` category/account, `BudgetLineModal` line, `BudgetMarkupModal` markup — never context-menu-first). **Delete paths:** row modal Delete/More (category/account/markup footer Delete; line More → Duplicate/Delete), right-click `rowMenuItems` (Delete, Add line…, Edit, Duplicate), keyboard activation (Alt+Enter/Enter/Space). Separate from the info lane, formula rows carry trailing Σ/link/pin glyphs on the RIGHT (no leading Σ); explanations appear ONLY while hovering that glyph (`tooltipActivation="glyph"` in `InlineGlideTable`), short source-name form (`Following cast 11. VIOLET`, `Pinned cast 11. VIOLET`, `=expression`), never the cell body; rate overrides show a lock glyph. Info lane always painted (quiet at rest, emphasized on hover/selection), announced as `Action: <label>` in ARIA, never copied. Add line: context menu / **Shift+Enter** quick-adds in focused row's context (`onAddRow`, else appends; selection lands on new row); right-click **Add line…** asks a count (1–100) and creates N lines in ONE batch in row's account. Both disabled by `readOnly || version.locked`. Markup rows have info lane + row menu only.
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
  grid's own row list (edits/paste/fill use its indices); summary totals stay
  whole-budget/whole cost report and the scope footer shows
  `Filtered · totals stay whole budget|cost report` (`data-budget-filtered`,
  title explains the row filter) + `X of Y rows shown`. Per-user view state;
  works read-only.
- **Locked/read-only:** `readOnly = !canWrite || version.locked` hides the add
  buttons and context write actions; cells render on the grey disabled surface;
  the in-cell info lane stays and opens the row modal read-only (no Delete).
  The disclosure stays usable; print/export remain.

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
  source summary with Pin/Unpin + Jump to Schedule, stored-vs-effective rate
  with **Reset to stored rate**, active cap/FX override/library FX/missing FX
  explanations and a pin-on-edit warning while following. Schedule: plain
  source labels (missing/element targets called out), source picker
  (shoot days, role/person, cast, locations), Link/Unlink, live qty state
  (following / pinned / formula-wins, effective + schedule count), and a
  follow/unpin preview priced by `computeBudget` (caps/FX/fringes included);
  summary chips show Cap active / FX override. Modal `QtyField` shares the
  sheet's strict parser and inline error; Escape cancels only the field.
  Adjustments: fringe
  checklist showing canonical `computed.fringes[].cents` contribution +
  definition (`—` when not applied), groups multi-select with the group's
  library colour dot beside each label (name always present; purely visual),
  applied fringe total incl. group-derived note. Formulas: `FormulaField` (autocomplete categories + searchable
  formula book, live compact preview/errors, wrapping inline editor) for Qty/Rate/X; Rate formulas use normal
  money units; Qty/Rate/Mult accept `LINK_QTY` (healthy source only) and `@<Line>.Qty|Rate|Mult|Total` refs
  (Rate/Total major units), normalized uppercase on commit; invalid/incomplete property drafts keep the stored
  expression with local feedback; line refs/`LINK_QTY` rejected in globals. Locked/read-only disables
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
  (Yes/No, built-in groups only), notes, Delete. Opened by the Library's
  colour swatch cell.
- **`BudgetMarkupModal`** — the ONE markup editor shared by the sheet (New
  markup / item-cell info lane) and Library → Markups: name, kind, calc, percent or amount
  (validated `MoneyField`), compound, Delete; commits on blur/pick, read-only
  disables writes. Scope/cap fields stay model-only.

## 3. Versions & lock (`BudgetVersionMenu.tsx`)

- Trigger: `Budget: <name>` + lock icon + chevron; the kit `ItemManagerDropdown` (`theme="light"`, label "Budget", minItems 1) with create, rename, duplicate, select, delete and trash restore.
- **Create adds a BLANK version**; **Duplicate clones the active version copy-on-write**. The chart and library are shared across every version.
- Delete moves the version to `versionTrash` (30-day TTL + newest 10); the last version is protected; trash is a modal with Restore per row.
- **Lock:** `BudgetTab` computes the pinned map with `lockBudgetVersion` and dispatches `LOCK_BUDGET_VERSION`; **Unlock does not unpin.** Locked versions hide edits and the reducer refuses content mutations (`isActiveBudgetVersionLocked`: chart/lines/links/pin/library/settings/template/import); version management, expenses/POs, print/export still work. **Lock pins live-linked quantities but is NOT a frozen snapshot:** formulas (`SHOOT_DAYS`, `LINK_QTY`, line refs) still recalculate live and library/global edits from other unlocked versions can affect it — never promise frozen totals or overwrite formulas to fake it. Compare is phase 4.

## 4. Library view (`BudgetLibraryView.tsx`)

- **Section navigation (410):** `BudgetLibraryNav` lists General, Overtime, Fringes, Groups, Globals, Units, Currencies, Markups as a real tablist (counts; roving arrows/Home/End). One section at a time; choice persists in `lemon_schedule_budget_library_section` (default `general`); vertical rail ≥`lg`, horizontal strip below. Switching blurs (commit-on-blur), saves each table's `GlideViewState`, restores incoming scroll/selection; presence scopes `budget:library:<key>`; each table has its own View bar key.
- **General:** budget settings — base currency (new budgets default from project timezone, 354), decimals, negatives and fringe posting as kit dropdowns with one-line explanations (356), plus read-only cost context. Symbol derives from Currencies (341); changing base confirms consequences and atomically rebases usable saved FX (or clears it without a cross) without converting line amounts (423).
- **Overtime (358):** Crew/Cast policy cards (paid day, tiers, 6th/7th day, notes) open `OvertimePolicyModal` → one `SET_PRODUCTION_INFO` write; read-only still opens to inspect. Day Manager records actuals; Cost Report shows the outcome.
- **Fringes / Groups / Units / Currencies / Markups:** one `InlineGlideTable` per section + dedicated `rowInfo` (i) column (these Library tables keep it); in-use fringe/group/unit/currency delete clears active-version references in one confirm/batch. Fringes: name, calc, percent, amount, cutoff, posting, groups. Groups: name, colour swatch (click opens `BudgetGroupModal`), in-budget Yes/No. Units: name, plural, type, hours. Currencies: code, symbol, rate to base (blank missing; base 1 read-only); **Sync rates** fetches keyless ECB rates in ONE batch (failure untouched; hand edits win). Markups open shared **`BudgetMarkupModal`**; read-only except Add/Delete/(i).
- **Library validation and deletion safety (424/425 + globals):** typed cells/pastes validate numbers, cutoffs, groups, symbols and formulas before writing; one bad cell rejects with floating feedback, prior values kept. `commitBudgetGlobalEdits` accepts number or `=formula` (uppercase), rejects blank/malformed/duplicate/reserved symbols (system, functions, `LINK_QTY`) and system rows, dry-running via `evaluateGlobals` (`#REF!`/`#CYCLE!`, dependency errors propagate). Formula edits show result at rest; a number clears formula; one undo. Names/codes unique; base rate non-editable. Other deletes clear active-version refs in one undo only when no inactive/locked/trashed version, shared fringe group or in-use fallback unit depends; else alert with versions/counts. **Project global delete blocks while referenced in any version/trash or another global formula (usage lists versions/lines/examples); rename cascades exact tokens across dependent globals and line formulas in every unlocked version (blocked by locked versions)** (`libraryReferences.ts`). Markups keep the all-version warning; active base/last currency cannot be deleted (reducer guard + alert).
- **Globals:** two groups in one section — read-only **Schedule** cards above editable **Project** globals table (shared by every version). Schedule cards list the 5 advertised globals (`SHOOT_DAYS`, `PREP_DAYS`, `PREP_WEEKS`, `POST_WEEKS`, `TOTAL_WEEKS`; no WRAP) with labels, values (`Dates not set` hints; missing dates → 0, never `#REF!`), `Calculated · read-only` badge, descriptions, copyable identifiers and amber error line; **Formula book** opens `FormulaBookModal` in reference mode (System/Project/context/Functions, live values/errors). Project globals `InlineGlideTable`: Symbol, Description, Value (number or `=formula` via inline `FormulaField`/autocomplete/book; result/error at rest; number clears formula, clearing formula restores backing number; no Formula column/info/view button — hover Symbol/Description shows description/formula → result/usage). Add Global inserts `G<n>` and focuses/selects Symbol; Symbol edits use `RENAME_BUDGET_GLOBAL` cascade; delete uses usage confirm/block. `BudgetGlobalModal` remains for dialog editing; line modal Formula Book includes **This line** (`LINK_QTY` for valid linked lines). Project/system globals accept no line refs or `LINK_QTY`.

## 4b. Cost Report & Expenses views

### Cost Report — peer tab (`CostReportGrid.tsx`)
- Same rail (EFC + variance; auto-collapse/prefs as §2), filter/collapse and **compact summary** (EFC headline + variance badge `On budget` / `↓ $ under` / `↑ $ over` + Budget/Actual/% Used chips + Show breakdown). Shared `InlineGlideTable` over `buildCostRows`: category → account → line bands, account "Unallocated" child, project bucket; columns Budget/Actual/Committed/ETC/EFC/Variance/% Used/Reason (all always visible; horizontal scroll, designed width 1150). Money columns `calculated`; ETC/reason only editable line cells; formula errors surface as incomplete. No second table renderer.
- Toolbar: as-of date (Actual includes expenses on/before it; EFC/variance/% used use this cutoff), period menu, filter/counts, `data-cost-period-note`, **Reports** (Print / Save as design…) and **More → Export CSV**. `computeCostReport(project, { asOf, from, to })` feeds every number; **period narrows Actual only — EFC/variance/% used stay as-of**. **Print/PDF/preview use on-screen scope:** `costReportDesign({ asOf, from, to, periodLabel })` carries `costAsOf`/`costPeriod` (+ literal period header); `costReportScopeFromDesign` feeds `buildReportCtx`/`useReportCtx`; saved designs keep the snapshot; inspector edits As-of/Period. **CSV** appends `# Scope: As of <date> · Period: <label/range or All time> · EFC/variance/% used stay as of <date>`; filename `…-cost-report-as-of-<as-of>.csv`. Out-of-budget categories show "not in budget"; variance is colour + arrow + text (`On budget` at zero; Variance 124/110).
- Line rows edit `ETC` (strict `parseMoneyInput`; blank clears override; malformed/ambiguous rejects whole operation via floating `BudgetFeedback`) and `Reason`; right-click → **Use automatic ETC** clears it. Edits gated by `readOnly || version.locked`; print keeps the DOM report table (never canvas).

### Expenses (`ExpensesView.tsx`, `ExpensesGrid.tsx`, `ExpenseModal.tsx`) — 409
- **Toolbar:** primary **Add expense**; **Filters** toggle (badge count) opens From/To, Status, Method, Account (`SearchMenu`, All/Unallocated leading; matches the effective line-first account via `resolveExpenseAccount`), Day (`DayPickerList`) and Reset; active filters render as removable **chips** + Reset. **CSV** menu: Import CSV…, Export CSV (all), Export filtered CSV (N). Import parses into `BULK_ADD_EXPENSES`; any `errors` row (bad/ambiguous money) rejects the WHOLE import with row/column details; unmatched accounts/POs stay Unallocated/blank.
- **Ledger:** shared `InlineGlideTable` — Date, Description, Account / line, Vendor, Method, Status, Amount, PO. Account distinguishes line allocation (`account › line`), account-only and `Unallocated`; PO shows `No PO`; stale refs warn. Status cells tinted by `statusTones.ts` with label always painted. Description carries the in-cell action lane (`Edit expense`/`View expense`) and opens the modal; trash deletes, right-click mirrors; copy/paste/fill share plumbing; whole-table copy uses View menu Copy + context menu (403) with `copyFilter`; Delete/Backspace on Description keeps prior text (clear in the modal). **One totals strip** (Actual · Committed · Petty cash · This period) + footer row count and Filtered cue. Empty states: no expenses → Add first / Import CSV; no filter match → hidden count + Clear filters.
- **Grid validation (396/398/422):** amount edits use `parseMoneyInput`; account edits resolve label/number/id/Unallocated and PO edits resolve an existing PO number via `expenseAllocation.ts` (`No PO`/blank explicitly clears `poId`; unknown text rejects). One invalid amount, unknown pasted account or unknown pasted PO rejects the whole batch (shared floating `BudgetFeedback` names rows; prior values and PO links kept). The compact personal View bar (Manage columns, presets, Show all, hidden count) sits above the ledger like the other embedded grids. Same-account edits keep the existing line; a different account/clearing confirms first when it would clear a real line allocation (account-level/Unallocated). Only `accountId`/`lineId`/`poId` patches are sent; other fields stay intact.
- **`ExpenseModal`** — ONE editor (Budget + Day Manager): **Spend / Allocation / Receipt & Notes** tabs (`Seg`) + persistent header (amount, allocation chip + account/line summary, PO, stale warning, inactive-tab alerts). Panels stay mounted (`hidden`) so drafts survive; switching blurs (commit-on-blur). Spend: date, `MoneyField` amount, description, vendor, method, status, currency, PO. Allocation: account picker (Unallocated/grouped by category) + line picker (Account only/lines; picking a line pins its account) with preview/confirm before clearing; pickers follow `resolveExpenseAccount` incl. line-only/mismatched legacy rows; opening never writes. Receipt & Notes: http(s) link + notes. Every write is one `UPDATE_EXPENSE` on blur/pick; delete confirms (suppress key); one Done hero; read-only disables writes.

### Day Manager → Expenses
- `dayTabs`/`DAY_TAB_OPTIONS` include `expenses`; registry section `wide: true`, `copyable: false`, `tabs: ['all','overview','expenses']`. Filters `project.expenses` by `dayDate === day.date || dayNumber === day.chronoDay`; **never stores a ledger in `daybreakMeta`**. Summary is count + Actual.
- Card is the SAME `ExpensesGrid` with `hideDate`, `presenceScope="day:<chronoDay>:expenses"`, `fill={false}`, compact `emptyLabel`; **Add expense** quick-adds a row for this day; Description info lane → shared `ExpenseModal` (full tabs; day context). Actual/Committed totals + **Create a budget** CTA remain; read-only hides writes. `DayManagerPage` root-owns `ExpenseModal` (`actions.openExpense`). Copy-from-day never copies expenses; call sheets never print costs by default.

## 5. Reports — `budgetTable` block

### Block + inspector

`ReportBlock.type` includes `'budgetTable'`; it is a project-wide LEAF — top level or inside `columns`, **never inside any repeat** (the commit guard `budgetTableOffenders` rejects it) or a Call Sheet zone. Palette: "Budget Table" first, then the "Budget View" starter (Repeat Categories → Accounts → Lines); `makeReportBlock` defaults `budgetMode: 'topsheet'`.

```ts
budgetMode?: 'topsheet' | 'accounts' | 'lines' | 'costReport' | 'hotCost' | 'cashflow' | 'comparison';
budgetCategories?: string[]; budgetAccounts?: string[];   // unset = all
budgetColumns?: string[];                                  // subset of mode columns
budgetVersionId?: string; budgetCompareVersionId?: string; // comparison
showZero?: boolean; showFringes?: boolean; showNotes?: boolean; showPercent?: boolean;
costAsOf?: string; costPeriod?: { from; to };
```

`BudgetBlockControls.tsx`: Mode Seg, category/account/column checklists, Zero rows / % / Fringes / Notes toggles, As-of/Period, Budget/Compare-to picks; `hotCost`/`cashflow` stay reserved and fall back to `topsheet`.

**Print scope:** `ReportPrintDialog` shows ONE Budget scope card for every budget table/repeat — ATL/BTL/Post, categories, accounts, Library line groups. Print context rebuilds from `computeBudget(project, { filter })` so nested repeats/tables print the same subset/totals. Cost Report tables read the design's `costAsOf`/`costPeriod` (`costReportScopeFromDesign` → `buildReportCtx`/`useReportCtx`); saved designs snapshot those fields + literal period header (edit in budget-table inspector).

### Read model (`src/lib/reportBudget.ts`)

`buildBudgetReport` shapes rows/columns from `computeBudget` (never re-derives money); `budgetReportMode()` is the ONE gate.
- **topsheet** — one category row per category + subtotal/markups/grand; `#`, Account, %, Subtotal, Fringes, Total.
- **accounts** — category header + account rows + totals; `#`, Account, %, Base, Fringes, (Notes), Total.
- **lines** — category/account headers, line rows, account subtotal (>1 line), totals; Account, Description, Qty, Unit, Rate, X, Cur, Fringes, %, (Notes), Total (base).
- **costReport** — `buildCostReportReport` on `computeCostReport`: category/account/line rows + Unallocated; Budget/Actual/Committed/ETC/EFC/Variance/% Used/Reason. `costAsOf`/`costPeriod` narrow Actual only.
- **comparison** — `buildComparisonReport` reads two versions from `ctx.budgetForVersion` (memoized): category/account rows + subtotal/markups/grand with `#`, Account, Original, Budget, Variance (`budget − original`, signed cents), Var % (blank when original 0). Read-only.

`showZero` hides zero rows; `showFringes`/`showPercent` drop columns; `showNotes` adds Notes. Category selection filters all modes; account selection doesn't hide a top-sheet category. `ReportBudgetTable.tsx` renders the shared `.report-table-cols`/`.rm-row` recipe (header repeat + keep-with-next; budget money settings). No budget → hint; print renders nothing. Incomplete totals show a status strip `Incomplete totals — N line(s) with formula errors`.

### Collections + fields (`reportData.ts`, `reportFields.ts`)

Collections: `budgetCategories`, `budgetAccounts`, `budgetLines`, `budgetLinesOfAccount` (child), plus `costReport`, `expenses`, `expensesOfDay` (child of `days`) and `purchaseOrders` — all carry canonical computed totals. Nested Accounts/Lines narrow through the record chain (category → account → line); budget collections gate to top level or own hierarchy; `budgetKinds` filters the field family per level. Budget categories/accounts/lines are `@` reference items (item fields only).

**Custom view:** Repeat Budget Categories → Repeat Budget Accounts → Table Budget Lines (or "Budget View" starter); leaves, so the line table sits inside the accounts repeat; print scope filters apply. Fields: document totals (`budgetGrandTotal/BaseTotal/Atl/Btl/Post/Fringes/Contingency/Net/CostPerShootDay`), item fields (`budgetCategory*`, `budgetAccount*`, `budgetDescription/Qty/Unit/Rate/Multiplier/Currency/LineTotal/LineTotalBase/PercentOfGrand/Notes`), plus `cr*`/`expense*`/`po*` in `docs/REPORTS-DESIGNER.md`. `ctx.budget`/`ctx.costReport` compute ONCE in `buildReportCtx`; `ctx.budgetForVersion` memoizes comparisons.

### Built-in transient prints (`src/lib/budget/reportTemplates.ts`)

`budgetReportDesigns(budget)` returns fresh designs (never seeded): Top Sheet, Account Detail, Budget Health, Cost Report — Budget vs Actual (two versions); the Cost Report tab also offers `costReportDesign(options)` with selected `asOf`/`from`/`to`/`periodLabel` (header `Period: …`, block `costAsOf`/`costPeriod`). The **Reports** menu (`BudgetReportsMenu`, labels via `reportDesignMenuLabel`) sends a template to `ReportPrintDialog` (never `window.print()`) or saves via `ADD_REPORT_DESIGN` (saved designs freeze scope/period). Save as design defaults to a unique name (`reportDesignNames.ts`: `base`, `base (2)`, …); an existing name asks before replacing (`findReportDesignByName`); never silently overwrites. Reports/print carry an `Incomplete totals` strip when formula errors exist.

## 6. Schedule-driven budget (live links + reviewed sync)

- `computeScheduleQuantities` (`lib/budget/scheduleSync.ts`) reads the SAME canonical day model as the Day Manager/DOOD (`computeRowData` + `buildDayViews`): shoot/prep/post days, per-person/per-role crew days, cast days, location days and element days.
- **From schedule** = Feature chart + linked lines (shoot days → 2400; one per working crew person → 2100; one per working cast member → 1400 `N. NAME`; one per used location → 3200). Rates start at zero; the empty-state card previews counts only.
- **Live links (397 + formulas):** a `source` line derives qty at read time; sheet/modal show **effective** qty (`budgetQtyState`; formula wins over pin/live/manual). Editing Qty (or single-cell digit over a formula) writes `qtyOverride` (pinned); formula Qty edits only via `=`; Pin/Unpin freezes/restores following; locked/read-only non-editable; Delete on a live link unlinks keeping charged Qty as manual. Broken committed source is `#REF!`/warning, never zero; `LINK_QTY` needs a healthy source (zero valid) and is this line's live schedule qty before pin/formula; `SHOOT_DAYS` is the whole production; line refs follow the target's effective `Qty/Rate/Mult/Total`. Rate uses `rateCents` (`rateOverride` seam). **No automatic sync**; locking pins linked quantities but formulas still recalculate live. System globals (`=SHOOT_DAYS * 2`): advertised keys finite; missing dates → 0, never `#REF!`; `SHOOT_DAYS` production days; `PREP_DAYS` prepStart→productionStart elapsed days; `PREP_WEEKS` = PREP_DAYS ÷ 5 (1 dp); `POST_WEEKS` = days(last production day or production start → post end) ÷ 5 (1 dp); `TOTAL_WEEKS` = full calendar span (prep/scheduled start → post end/scheduled end) ÷ 7 (1 dp); WRAP keys hidden placeholders.
- **Schedule review (348 + 411):** `computeScheduleBudgetDiff` (`lib/budget/diff.ts`) returns add/update/remove/keep/check rows; the modal prioritizes actionable categories/accounts/departments. Toolbar schedule freshness appears only when relevant — `Quantities up to date` / `N schedule changes` (manual/blank budgets with no links show nothing) — and a separate pricing chip (`N zero rates to review` / `Prices complete`) toggles `#rate-review`; `computeBudgetReviewStatus` (`priceReview.ts`) is the ONE read model behind toolbar/filter/modal. Rates: zero rates are ambiguous and counted; explicit `rateOverride: 0` exempt; formula-zero and invalid (formula error/missing FX) need review; "Show these lines" filters the sheet. Viewing/counting never writes.
- The review modal explains links are live, shows before/after (cost-neutral), lets each group/row apply or stay; Apply refreshes stored snapshots + requested adds/removes only — never rates, chart/library, fringes/globals or manual lines. Locked/read-only/non-active refuse Apply (`buildScheduleDiffApply`; UI disables).

## 7. Later phases (forward-looking — do not treat as built)

- **Phase 2 — Cost Report & Expenses — LANDED.** §4b. PO authoring is action/bridge-only (no PO modal yet).
- **Phase 3 — Overtime — SPLIT (item 358).** Project policy lives in Budget → Library → **Overtime** (crew + cast); the Day Manager's **Overtime** section records actual call/wrap, carries per-department daily-hours/OT-multiplier overrides (same header fields as pre-calls) and shows the crew/cast hours and cost grids, with **Post to expenses** in one batch. The Crew-card button/modal is retired; report fields and copy-from-day are unchanged.
- **Phase 4 — Advanced.** Version compare (+ Original/Variance) — LANDED; cashflow, incentives/credits, currency report, AICP/episodic, approvals/petty-cash, MMB import/export remain; each its own branch.

## 8. UI-kit gaps (actual)

- `NumberInput` is the one numeric primitive (`fields.tsx` adapters: `NumberField`, `MoneyField`, `PercentField`); `ColorField` is reused. No generic `Stat`/`EmptyState`: `SectionTile`/`BudgetEmptyState` stay local.
- Already sufficient: `Button`, `Seg`, `DropdownMenu`/`ItemManagerDropdown`, `Checklist`, `Modal`/`ModalFooter`, `PageToolbar`, `ThemeScope`, `InlineGlideTable` + kit control cells, app glyphs, `SearchMenu`, `DayPickerList`, `GlideFilter`, `FormulaField`; Glide column views/manager = kit `GlideViewMenu` / `GlideColumnManagerDialog` (v0.2.27; merged Columns page + Presets, direct header drag, sticky category headers, colour-aware selection wash, ViewMenu focus restore + manager theme, fork patch 11/12).

## 9. Prefs & state

- Project state: `Budget` + `project.expenses`/`purchaseOrders`. Local view state: focused category/rail menu, modals, row filter, band collapse, cost as-of/period (kept across Budget↔Cost), ledger filters/chips, library section, rail width + preference (auto resumes on reload), summary breakdown. Persisted per-user prefs: `lemon_schedule_budget_library_section`, column widths (`lemon_schedule_glide_cols_budget_<projectId>`/`_cost_`), personal layouts (`glide-column-view:v1:<user>:<project>:<grid>`, local only; Budget/Cost include version id), dialog `suppressKey`s; old responsive Show-all pref keys are retired/ignored.
- The budget is never in a second context/store; `BudgetTab` reads the project once and passes the model/readOnly down. Children take the store only for `dispatch`; no row component calls `useProject()`.
- **Limits (V2):** Call Sheet editor @768px has existing palette/page horizontal overflow (not V2 regression); Reset widths only where the host passes it (Budget, Cost Report, Crew, Locations, Breakdown, Element Manager Glide); descriptions cleared by Delete/Backspace keep prior text; Reports Designer canvas preview of a cost report uses default cost context (print/preview/PDF use design scope); old Show-all keys ignored; lock is not a frozen snapshot.
