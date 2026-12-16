# Budget UI independent review — RM-334 / RM-446

**Verdict: must fix before accepting 0.7.10.** The ledger can describe an adjustment as covering the whole budget when it covers nothing. Inspector edits also bypass safeguards used by Library. I found no evidence that the ledger itself changes the calculated totals.

Reviewed `feature/361-wave3-pay`, `c1177d5d..d01c60b1` (`67e17ab7`, `d01c60b1`). Findings below are source-confirmed; repro steps are for verification, not claims of browser execution. Component paths are relative to `src/components/budget/` unless otherwise specified.

## Confirmed defects, ranked

### High

1. **The ledger misstates adjustment coverage.** `BudgetLibraryView.tsx:962–990`, `BudgetMarkupModal.tsx:75–78,168,194`; compare `src/lib/budget/calc.ts:226–243,268–318`. Switch a percentage credit to Selected groups, leave none checked and close. The engine explicitly returns zero with an empty-scope explanation; the ledger falls back to **Whole budget**. Missing account/category targets also disappear, and `except` restrictions are never shown. A producer cannot distinguish an unconfigured rebate from a whole-budget rebate. Reserve “Whole budget” for unrestricted rows, list exceptions, preserve missing targets and surface the computed explanation. Cover empty, missing, excluded and mixed scopes alongside a normal incentive.

2. **A peer save can overwrite uncommitted Inspector edits.** `BudgetInspector.tsx:87–101,116–135`, `src/store/provider.tsx:517`, `src/lib/inFlightEdits.ts:1–20`. Start editing a shared value without blurring on an otherwise clean S3.5 client. Have a peer save a different value for that global. The new inputs register no pending edit; the clean reload can proceed and the prop-sync effect replaces the draft. Register dirty symbol/value and quick-create drafts with the shared registry, clearing on commit, cancel and unmount. Include pending Library drafts (`BudgetLibraryView.tsx:255,356–403`) in the same protection. Verify that a peer save offers Reload and retains local text.

### Medium

3. **Inspector rename allows a unit/global collision.** `BudgetView.tsx:1553–1564`, `BudgetLibraryView.tsx:620–630`, `src/lib/budget/libraryReferences.ts:275–287`, `src/store/actions/budget.ts:341–349`. Rename a project global to `DAY` with the Day unit present. Library and Inspector creation reject it; Inspector rename and the reducer use a planner that checks other globals but not units. It can cascade the ambiguous symbol through dependent formulas. Move the case-insensitive unit check into the rename planner and assert rejection with no history or reference changes.

4. **Shared globals expose internal unit references and reject the advertised spelling.** `BudgetInspector.tsx:87,254–262`, `BudgetView.tsx:1567–1574`, `src/lib/budget/libraryInputs.ts:445–455,489–504`, `src/lib/budget/formula.ts:225–232`. Create `=HOURS(Day)` in Library and inspect it in Version. The input renders stored `=HOURS(@unit-day.Unit)`; entering the friendly form directly goes to normalization and evaluation without binding `Day` to a unit token. Use the same display/serialization path as `FormulaField.tsx:251–256,304–311` for both create and edit. Verify a unit rename, `CONVERT`, and undo.

5. **Formula Book offers Insert when insertion silently fails or produces an invalid formula.** `FormulaBookModal.tsx:198–214,401–405,428–432`, `FormulaField.tsx:911–921`, `src/lib/budget/formulaBook.ts:245–263`. Select Each or Flat in a numeric position: the field returns early but the modal closes. Inside `HOURS(…)` it allows those same non-time units. A zero-hour time unit has a truthy `"0 h per …"` string, so it lacks `entry.error` and can become `HOURS(...)` despite being invalid. Carry typed unit eligibility from the registry, require positive finite hours for conversions, explain unavailable actions and close only after successful insertion. Keep the accepted automatic wrapper for valid time units.

6. **Pasting dependent draft cells silently drops values.** `src/components/InlineGlideTable.tsx:1793–1810,1858–1860,2020–2033`, `BudgetLibraryView.tsx:1128–1136,1251`. Paste `Time<Tab>8` starting at Type in a new Quantity unit. Hours is evaluated against the old row and filtered out; the resulting Time draft can be added with no hours. Likewise `Percent<Tab>12` on a blank fringe drops 12. Validate dependent cells against the proposed row in one batch, or reject the paste explicitly. Check that Add persists exactly the pasted values in one undo and Discard writes nothing.

7. **Starting another draft silently discards the first.** `BudgetLibraryTable.tsx:230`, `BudgetLibraryView.tsx:330–340,356–365`. Fill a fringe draft, then click the still-enabled header **+ Fringe** instead of the lower **Add fringe**. `setDraft` replaces every entered field; changing section also clears it. Disable the duplicate action or refocus the current row. Preserve dirty drafts across section changes or make discard explicit. No undo can recover this local text.

8. **IME confirmation can execute actions.** `FormulaBookModal.tsx:448–475`, `BudgetInspector.tsx:120,133,702,714`. A composition-confirming Enter with `isComposing=false`, `keyCode=229` reaches Insert/Copy; Inspector Enter handlers blur or create even during active composition. Use the shared `isImeConfirm` (`src/lib/keys.ts:19`, as in `FormulaField.tsx:1004–1030`). Verify both composition event shapes leave the editor open and project untouched until a separate Enter.

9. **Keyboard selection is not exposed on the focused control.** `FormulaBookModal.tsx:567–580,615–622,645–651`. Search retains focus while arrows move selection, but `aria-activedescendant` belongs to the unfocused, non-tabbable listbox. A screen-reader user can execute a result without hearing it. Give search combobox semantics, associate it with the listbox and publish the active option on search, or transfer focus to a keyboard-operable listbox. Check selection announcements after filtering and at zero matches.

### Low

10. **Help and manuals give conflicting instructions.** `src/components/help/BudgetHelp.tsx:89` says Enter creates a Library group; `BudgetLibraryView.tsx:562–577` requires **Add group** after cell editing. `docs/BUDGETING-SURFACES.md:144,151` describes Schedule values both below and above project globals. Lines 147–148 promise coloured scope dots and an ellipsis; `BudgetLibraryView.tsx:967` uses a text bullet and `src/components/InlineGlideTable.tsx:1435` maps menu to a chevron. Correct the instructions, retain the starter-global guidance, and align the affordances with the stated design.

## Scope questions and remaining risks

- **Confirm two changes outside the stated redesign.** `src/lib/budget/model.ts:180` and `BudgetView.tsx:382,400,426,449,480,563` change new lines from Flat to Day, affecting fixed-fee versus multiplied pricing. Confirm the intended default and behavior if Day was deleted. `src/components/InlineGlideTable.tsx:2424–2441,2508–2531` removes whole-table copy from shared View and context menus; `src/components/breakdownGlide/BreakdownGlideContextMenus.tsx` also loses copy entries. Confirm replacement access for non-Budget users or scope the removal to Budget. Selection copy is a different operation.
- **Search selection:** `FormulaBookModal.tsx:354–376,571–576` retains the previous selection if still matched, even when an exact match ranks above it. Decide whether typing should always select the top hit before Enter. A desktop still cannot establish keyboard intent.
- **Coverage:** `e2e/budget.spec.ts:2078–2112` checks initial fringe/currency draft counts and cancellation, not successful creation, explicit zero, duplicate codes, dependent paste or one-step undo. The changed Inspector test exercises a numeric global; it does not prove unit binding or collision safety. Add data assertions to the existing flows for the silent failures above.

## Evidence and owner checks

Inspected the range stat and targeted diffs/source for the shared grid, Budget grid and Line details, Library tables and draft handlers, globals planner/reducer, markup engine, Inspector and presence wrapper, Formula Book/field, tests and documentation. Compared the design brief’s status and accepted deviations with `docs/BUDGETING.md`, `docs/BUDGETING-SURFACES.md`, `docs/DESIGN-LANGUAGE.md`, `BudgetHelp.tsx` and `plans/budget-v1.md`. Reviewed all 14 supplied `/tmp/ui5-*.png` desktop captures as a reduced contact sheet: closed sheet, both Inspector tabs, General, Fringes and Groups with/without drafts, Globals, Markups, currency draft, Units, Book and search. These show layout and initial focus, not interaction or calculation correctness. No independent run logs inspected; no app interactions, test runs or full suite. Prior check summaries in the plan are not verification of this range.

Source trace: the ledger uses signed computed cents and gross/incentive/net totals; Line reads the selected line’s fringe items, Version filters excluded lines and reads the inclusion plan delta. Library global edits retain indexed mapping, rename batching and usage-aware delete analysis. `BudgetTab.tsx:57–60,167–174` passes the combined lock. Excluded tooltip and Line details both format the local estimate, zero included and recorded base-currency spend. Verify these edge cases live:

1. Add an explicit 0% fringe and a zero flat amount, reject blanks, try duplicate `usd` and invalid currency rates, then exercise Groups and Units. Check Name/Code focus, Escape inside an editor versus on the grid, Discard, Add and one undo. Repeat locked and view-only.
2. Assign one fringe directly and via a group to one of two lines. Check one contribution, remove direct membership, then exclude overlapping groups. Compare each Restore delta to the actual net change with a capped incentive. Check an excluded foreign-currency line with spend in tooltip, Line details and Cost Report.
3. Rename a used global across versions, including a locked dependent version; inspect delete usage and undo. Collapse Schedule values. Test keyboard-only Book search, copy/paste, insertion at the caret and IME with a screen reader.
4. Below 1024px with no selection, verify Version opens and the Line control does not appear actionable if unavailable. On desktop close and immediately reopen; verify toggle focus, no tab stops in the leaving dock, and both reduced-motion and morph opt-out paths.


---

## Worker resolution (2026-12-16, follow-up to d01c60b1)

All confirmed findings addressed; owner follow-up also restored the trailing red trash delete action and added a hover/selected (i) action lane beside Name for Fringes/Groups/Markups (opening their shared editor modals; right-click records Edit/Delete).

1. **Ledger coverage:** `BudgetLibraryView` now labels scoped empty scopes `No groups selected`, keeps missing category/account/group targets, lists `except …` restrictions and shows the canonical computed explanation on hover; `Whole budget` is reserved for unrestricted rows.
2. **Peer-save protection:** `registerInFlightEdits` checkers added to Inspector inline global rows, Inspector quick globals/groups, `GroupQuickCreateRow`, and any open Library draft (`BudgetLibraryView`).
3. **Global rename collision:** `planBudgetGlobalRename` rejects case-insensitive unit-name collisions (covers Inspector + reducer); unit test added.
4. **Shared global formulas:** Inspector rows display friendly unit names via `formulaDisplayExpression(..., { units })` and serialize edits/quick-create formulas through `formulaSerializeExpression`; `=HOURS(Day)` round-trips to the canonical unit token.
5. **Formula Book units:** `formulaBook.ts` carries typed `unitType`/`unitHoursValid` (zero/invalid hours → `#VALUE!` error; non-time units ineligible); Insert is hidden for ineligible units and `FormulaField.applySuggestion` returns `false` so the book stays open when insertion is a no-op; unit tests added.
6. **Dependent draft paste:** Fringe/Unit drafts accept passed-through dependent cells (Hours stays read-only only for saved non-time units); validation uses the proposed draft values.
7. **Single draft:** `addDisabled` disables all creation actions while a draft is open; switching sections preserves the draft until Add or Discard; Escape only discards in the draft's section.
8. **IME:** shared `isImeConfirm` used in Formula Book keyboard handling, Inspector inline/quick create inputs and `GroupQuickCreateRow`/draft fields.
9. **A11y:** Formula Book search is a combobox owning `aria-activedescendant`, controls the listbox id, announces result count politely, and typing selects the top-ranked match.
10. **Docs/Help:** corrected group-creation wording, removed duplicate stale Globals copy and row-menu/ellipsis claims, documented trash + hover/selected (i) lane, in-flight/draft rules and formula eligibility; saved design brief notes the owner decision.

**Verification:** `npm run lint` exit 0; `npm run test:unit` 2438 passed; budget E2E 43 passed (including the new draft no-write test); full `PLAYWRIGHT_PORT=3007 npx playwright test` 418 passed, 16 skipped, 1 flaky retried pass (`e2e/new-cast-naming.spec.ts:171` Glide new rows cast guard), 0 failed. Screenshots `/tmp/ui6-library-groups.png`, `/tmp/ui6-library-fringes.png`, `/tmp/ui6-library-markups.png` (trash + hover (i) lane) and edit-modal captures; earlier `/tmp/ui5-*.png`.

**Scope questions confirmed:** new Budget lines default to Day (owner-requested earlier); whole-table copy removal from Glide menus is the owner-requested global change, retained.
