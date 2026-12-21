/**
 * Budget help modal content — internal section tabs: Shortcuts, Sheet,
 * Formulas, Costs and Library. Shared by `BudgetHelpModal.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * Budget tab, update these cards to reflect them.
 */

import React from 'react';
import { HelpCard, HelpGeneralCard, HelpKbd, HelpRow } from './HelpShell';

export function BudgetShortcutsSections() {
  return (
    <>
      <HelpCard title="Move and edit">
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd> <HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd></>} action="Move between the cells in the grid" />
        <HelpRow keys={<><HelpKbd>Tab</HelpKbd> / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Tab</HelpKbd></>} action="Move to the next or previous cell" />
        <HelpRow keys={<><HelpKbd>Enter</HelpKbd> / <HelpKbd>F2</HelpKbd> / typing</>} action="Start editing the selected cell" />
        <HelpRow keys={<><HelpKbd>Enter</HelpKbd> (editor)</>} action="Save the edit and close the field" />
        <HelpRow keys={<><HelpKbd>Tab</HelpKbd> (editor)</>} action="Save the edit and move to the next cell" />
        <HelpRow keys={<><HelpKbd>Esc</HelpKbd></>} action="Cancel the edit; close a suggestion list or book first" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> / <HelpKbd>Alt</HelpKbd> + <HelpKbd>Enter</HelpKbd> / <HelpKbd>F2</HelpKbd> (picker)</>} action="Edit the highlighted shared fringe or group without selecting it" />
        <HelpRow keys={<><HelpKbd>Enter</HelpKbd> / <HelpKbd>Space</HelpKbd></>} action="Open details on a heading or locked cell" />
        <HelpRow keys={<>Double-click</>} action="Edit a cell or open details on a heading" />
        <HelpRow keys={<><HelpKbd>⌘/Ctrl</HelpKbd> + <HelpKbd>C / X / V</HelpKbd></>} action="Copy, cut or paste cells; paste fills the selection" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Remove the formula, then the pin, then the schedule link." />
      </HelpCard>

      <HelpCard title="Lines">
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>Enter</HelpKbd></>} action="Add a line below the selected line" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> / <HelpKbd>Alt</HelpKbd> + <HelpKbd>Delete</HelpKbd></>} action="Delete the line and keep the same column on the next or previous line" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> / <HelpKbd>Alt</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>Enter</HelpKbd></>} action="Duplicate the selected line" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> / <HelpKbd>Alt</HelpKbd> + <HelpKbd>Enter</HelpKbd></>} action="Run the cell’s action — details, formula, link or rate" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>F10</HelpKbd> / Menu</>} action="Open the row or column menu" />
      </HelpCard>

      <HelpCard title="Formulas">
        <HelpRow keys={<><HelpKbd>=</HelpKbd></>} action="Start a formula in Qty, Rate or Mult" />
        <HelpRow keys={<><HelpKbd>@</HelpKbd> in Qty</>} action="Link the Qty cell to a schedule quantity" />
        <HelpRow keys={<><HelpKbd>@</HelpKbd> in formula</>} action="Reference another line’s Qty, Rate, Mult or Total" />
        <HelpRow keys={<><HelpKbd>F1</HelpKbd></>} action="Open the Formula Book" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd> (editor)</>} action="Move through the formula suggestions" />
        <HelpRow keys={<><HelpKbd>Enter</HelpKbd> / <HelpKbd>Tab</HelpKbd> (editor)</>} action="Insert the highlighted suggestion" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>Enter</HelpKbd> (editor)</>} action="Keep typing a long formula without saving" />
        <HelpRow keys={<><HelpKbd>/2</HelpKbd> in Mult</>} action="Use 1 ÷ n as the multiplier — /2 gives 0.5×" />
        <HelpRow keys={<><HelpKbd>*2</HelpKbd> in Mult</>} action="Use n as the multiplier — *2 gives 2×" />
        <HelpRow keys={<>+ − × ÷</>} action="Start a math adjustment: +10 adds to the cell’s current value" />
        <HelpRow keys={<><HelpKbd>Enter</HelpKbd> / <HelpKbd>F2</HelpKbd></>} action="Edit a cell; with a value typed, + − × ÷ opens Math adjustment too" />
        <HelpRow keys={<><HelpKbd>=</HelpKbd> then <HelpKbd>=</HelpKbd></>} action="Absolute math: old value → expression, Replace with result (green); Backspace at start returns to Formula" />
        <HelpRow keys={<>500/2+500</>} action="Inline arithmetic resolves to one value; ranges fill every cell; Enter stays on the cell" />
        <HelpRow keys={<>Mode badge</>} action="Click the = badge to toggle Formula ↔ Math adjustment" />
        <HelpRow keys={<><HelpKbd>CELL</HelpKbd> / <HelpKbd>ME</HelpKbd></>} action="Current cell’s value in math/replace expressions; formulas snapshot it as a number on commit" />
      </HelpCard>

      <HelpGeneralCard />
    </>
  );
}

export function BudgetSheetSections() {
  return (
    <>
      <HelpCard title="What the numbers mean">
        <HelpRow keys={<>Qty</>} action="Quantity being charged; follows the schedule, a pin or a formula" />
        <HelpRow keys={<>Rate</>} action="Price per unit in the line currency" />
        <HelpRow keys={<>Mult</>} action="Multiplies Qty × Rate; 1.5 means time and a half" />
        <HelpRow keys={<>Currency</>} action="Line currency for Rate and Total; band totals convert to base" />
        <HelpRow keys={<>Total</>} action="Calculated line total in its currency, including fringes" />
        <HelpRow keys={<>Fringes</>} action="Percent, per-unit or flat costs added on top of the line; a per-unit fringe can charge on its own time unit" />
        <HelpRow keys={<>Fringe / group info lane</>} action="In the Fringes or Groups cell picker, hover a row (or use Alt+Enter / F2) to edit that shared definition without changing the line selection. Cancel keeps the picker draft; rollup groups are not editable from the picker." />
        <HelpRow keys={<>Fixed fee</>} action="Flat / Allow deal charged once; Qty and Mult stay 1. Legacy Flat/Allow lines keep their saved multiplication" />
        <HelpRow keys={<>Converted linked Qty</>} action="Explicitly converts schedule days into a time unit (days × source hours ÷ target hours); never inferred" />
        <HelpRow keys={<>Groups</>} action="Tags that add group fringes and collect lines in reports; include or exclude them per version" />
        <HelpRow keys={<>Band totals</>} action="Account and category totals in the base currency, including fringes" />
        <HelpRow keys={<>Calculated</>} action="Blue-grey cells and the ƒ header are read-only and never fill" />
        <HelpRow keys={<>Σ icon</>} action="Formula drives this value; hover Σ to see the formula with line names" />
        <HelpRow keys={<>Link / pin icon</>} action="Shows Qty following the schedule or holding a pinned quantity" />
        <HelpRow keys={<>Rate lock</>} action="Rate is set by a formula or fixed rate; edit it in Line details" />
        <HelpRow keys={<>Money</>} action="Accepts 1,250.00 or 1.250,00; unclear amounts are rejected" />
        <HelpRow keys={<>Qty input</>} action="Negatives become 0; letters and malformed numbers are rejected" />
        <HelpRow keys={<>Mult input</>} action="Plain non-negative numbers; /2 gives 0.5× and *2 gives 2×" />
        <HelpRow keys={<>Missing FX</>} action="Warns when a currency has no rate and counts its value as 0" />
        <HelpRow keys={<>Manual clear</>} action="Clearing a manual Qty or Rate sets 0; Mult becomes 1" />
      </HelpCard>

      <HelpCard title="Sheet controls">
        <HelpRow keys={<>Summary bar</>} action="Net estimate with gross and estimated incentives when a credit is an estimated incentive; otherwise Grand total and group shares" />
        <HelpRow keys={<>Show breakdown</>} action="Shows base costs, fringes, ordinary adjustments, gross, estimated incentives, net, group shares and scope notes" />
        <HelpRow keys={<>Inspector</>} action="Optional side panel: Line shows the selected line, formula globals, Groups and Fringes with that line’s own cost; Version shows section/group inclusion, Shared globals and adjustments. Library opens any shared section. Categories collapses while it is open; narrow screens open Version when no line is selected." />
        <HelpRow keys={<>Excluded lines</>} action="Excluded rows stay visible and muted with an Excluded status and a ⊘ total glyph; the row tooltip and Line details show the estimate, £0 included, reason and any recorded spend. Cost Report keeps actuals legible." />
        <HelpRow keys={<>New group</>} action="In Library use + Group: type a name, then Add group. In Inspector → New group: type a name and press Enter (Line also assigns it to the selected line). Colour and notes stay in Edit." />
        <HelpRow keys={<>Shared globals</>} action="Add or edit a number or =formula in Inspector → Version → Shared globals or Library → Globals. Changes affect every budget version." />
        <HelpRow keys={<>Add line</>} action="Adds a line near the selected row and focuses Description" />
        <HelpRow keys={<>Add menu</>} action="New category, new account, multiple lines or new markup" />
        <HelpRow keys={<>Add line below</>} action="Inserts a new line directly below the clicked line in its account" />
        <HelpRow keys={<>Right-click row</>} action="Opens Line details, Add line below, Duplicate and Delete" />
        <HelpRow keys={<>Reports</>} action="Choose a template, then Print or Save as design" />
        <HelpRow keys={<>Save as design</>} action="Asks before replacing a name; saved designs keep their scope" />
        <HelpRow keys={<>More</>} action="Import JSON, or export the budget as CSV or JSON. CSV exports the active version’s lines plus summary rows — ordinary adjustments and Grand total when they change money, or gross/estimated incentives/net for estimated-incentive budgets; JSON keeps the full budget, chart, library and all versions." />
        <HelpRow keys={<>Legend</>} action="ATL/BTL/Post/Other are budget sections; Mult applies to Qty × Rate; line Rate/Total stay in the line currency while band totals convert to base; fringes apply per line and adjustments after category totals." />
        <HelpRow keys={<>Filter</>} action="Comma tags match all terms; totals stay whole budget; footer counts rows" />
        <HelpRow keys={<>Fill handle</>} action="Drag to copy values or formulas into nearby cells" />
        <HelpRow keys={<>Collapse band</>} action="Click the chevron to fold a category or account; totals stay" />
        <HelpRow keys={<>Rail</>} action="Click to filter, right-click to edit, drag the edge to resize" />
        <HelpRow keys={<>Collapsed rail</>} action="Hides when narrow; Show/Hide categories wins until reload" />
      </HelpCard>

      <HelpCard title="Line details">
        <HelpRow keys={<>Row info icon</>} action="Opens Line details; edits categories, accounts and markups too" />
        <HelpRow keys={<>Line details</>} action="General and Adjustments tabs; works read-only to inspect the line" />
        <HelpRow keys={<>General</>} action="Edit Description, Qty, Rate, Mult, Unit, Currency and Notes" />
        <HelpRow keys={<>Formulas in General</>} action="Type = or click Σ on Qty, Rate or Mult to edit that field’s formula" />
        <HelpRow keys={<>Schedule source</>} action="Pick production days, crew, cast or locations for Qty to follow" />
        <HelpRow keys={<>Pin / Unpin</>} action="Freezes the schedule quantity; Unpin follows the schedule again" />
        <HelpRow keys={<>Rate reset</>} action="Reset returns a changed rate to the saved line rate" />
        <HelpRow keys={<>Adjustments</>} action="Second tab: pick fringes and groups for this line" />
        <HelpRow keys={<>Fringe costs</>} action="Each fringe shows its cost on this line; the total sits above" />
        <HelpRow keys={<>Warnings</>} action="Category, account and warnings stay visible as you switch tabs" />
        <HelpRow keys={<>Line total</>} action="The line total stays in the footer while you edit" />
      </HelpCard>

      <HelpCard title="Layout & columns">
        <HelpRow keys={<>Column edges</>} action="Drag a column edge to resize; saved widths stay as set" />
        <HelpRow keys={<>Fit columns</>} action="Right-click a column header → Fit columns to width" />
        <HelpRow keys={<>View menu</>} action="Show, hide, reorder or freeze columns in Manage columns…" />
        <HelpRow keys={<>Presets</>} action="Apply a layout or save your own with Save current layout as…" />
        <HelpRow keys={<>Reset widths</>} action="Reset widths returns columns to their default sizes" />
        <HelpRow keys={<>Hidden columns</>} action="Keep their data and stay searchable; show them in Manage columns…" />
        <HelpRow keys={<>Personal layout</>} action="Columns, widths and presets stay on this device only" />
        <HelpRow keys={<>Narrow sheet</>} action="All columns stay visible; scroll sideways when space runs out" />
        <HelpRow keys={<>Clipboard</>} action="Raw numbers and quoted text paste cleanly into Excel" />
        <HelpRow keys={<>Read-only</>} action="Locked or view-only rows grey out; details, folding, print and export still work" />
      </HelpCard>

      <HelpCard title="Versions & schedule">
        <HelpRow keys={<>Version menu</>} action="Switch, rename, duplicate, create or delete budget versions" />
        <HelpRow keys={<>New version</>} action="Starts blank with the same shared chart and Library" />
        <HelpRow keys={<>Duplicate version</>} action="Copies the current version’s lines and formulas" />
        <HelpRow keys={<>Delete version</>} action="Moves it to trash; the last remaining version is protected" />
        <HelpRow keys={<>Version trash</>} action="Restore deleted versions; keeps the newest ten for 30 days" />
        <HelpRow keys={<>Shared chart</>} action="Categories, accounts and Library are shared by every version" />
        <HelpRow keys={<>Lock</>} action="Stops edits and pins linked quantities; formulas still recalculate live" />
        <HelpRow keys={<>Unlock</>} action="Allows edits again; pinned quantities stay pinned" />
        <HelpRow keys={<>Not frozen</>} action="Locked versions still follow formulas and shared Library changes" />
        <HelpRow keys={<>Schedule changes</>} action="Shows Quantities up to date or N schedule changes; opens the review" />
        <HelpRow keys={<>Review</>} action="Refreshes saved quantities, adds missing sources and flags broken links" />
        <HelpRow keys={<>Apply review</>} action="Applies ticked changes as one undo; never changes rates, chart or manual lines" />
        <HelpRow keys={<>Rates review</>} action="Lists zero, formula-zero and invalid rates; Show these lines filters the sheet" />
        <HelpRow keys={<>Zero rates</>} action="May be intentional — free work; formula errors and missing FX need fixing" />
        <HelpRow keys={<>Locked review</>} action="Read-only and locked versions can view the review but cannot apply it" />
      </HelpCard>

      <HelpCard title="Starting a budget">
        <HelpRow keys={<>Blank</>} action="Starts an empty chart for your own categories and lines" />
        <HelpRow keys={<>Feature</>} action="Standard feature-film chart with ATL, BTL, Post and contingency" />
        <HelpRow keys={<>From schedule</>} action="Linked lines for shoot days, crew, cast and locations; rates start at 0" />
        <HelpRow keys={<>Import JSON</>} action="Loads a saved budget file; asks before replacing the current budget" />
      </HelpCard>

    </>
  );
}

export function BudgetFormulasSections() {
  return (
    <>
      <HelpCard title="Worked example">
        <HelpRow keys={<>Camera line</>} action="Camera Qty = @Director of Photography.Qty + 2 shows 20 when DP has 18 days" />
        <HelpRow keys={<>Pin DP</>} action="DP holds a pinned quantity of 20; Camera updates to 22" />
        <HelpRow keys={<>Unpin DP</>} action="DP follows the schedule again at 18; Camera returns to 20" />
      </HelpCard>

      <HelpCard title="References">
        <HelpRow keys={<>Formula</>} action="Start with =; use numbers, names, @Line.Property, + - * / and brackets" />
        <HelpRow keys={<>HOURS / CONVERT</>} action="HOURS(Day) returns the Unit’s hours; CONVERT(value, Day, Hour) converts once using stored unit identities" />
        <HelpRow keys={<>CEIL</>} action="Rounds up to a whole number, e.g. =CEIL(LINK_QTY / 5) counts whole five-day blocks" />
        <HelpRow keys={<>Unit errors</>} action="Missing, non-time or zero-hours units explain the failure and mark totals incomplete; never a 1:1 fallback" />
        <HelpRow keys={<>Line reference</>} action="Adds another line’s Qty, Rate, Mult or Total to this formula" />
        <HelpRow keys={<>Default property</>} action="Picking a line chooses the column’s value first: Qty, Rate or Mult" />
        <HelpRow keys={<>Other properties</>} action="Pick .Qty, .Rate, .Mult or .Total; type . to reopen the list" />
        <HelpRow keys={<>Qty / Rate</>} action="Qty is the target’s quantity; Rate is its price per unit" />
        <HelpRow keys={<>Mult / Total</>} action="Total = Qty × Rate × Mult with any cap, before FX, fringes and markups" />
        <HelpRow keys={<>Rename</>} action="References follow the line when its description changes" />
        <HelpRow keys={<>Missing reference</>} action="Shows #REF! when the line or property is gone; pick a valid one" />
        <HelpRow keys={<>Reference guide</>} action="Explains references, properties, functions and error fixes" />
        <HelpRow keys={<>LINK_QTY</>} action="Uses this line’s schedule quantity; needs a valid schedule source" />
        <HelpRow keys={<>Link vs pin</>} action="A formula wins over a pinned quantity; a pin wins over schedule quantity" />
        <HelpRow keys={<>Uppercase names</>} action="Symbols and suffixes save in capitals; line names stay as written" />
        <HelpRow keys={<>Type a number</>} action="Replaces a formula with that number; on a linked Qty it pins" />
        <HelpRow keys={<>Fill formulas</>} action="Copies to selected cells or the fill handle; one bad value stops all" />
        <HelpRow keys={<>Paste values</>} action="Leaves formula cells untouched; clear the formula first" />
        <HelpRow keys={<>Line copies</>} action="Duplicated lines keep their references; copied versions point at their copy" />
        <HelpRow keys={<>Σ tooltip</>} action="Hover Σ to see the formula with line names, e.g. =@Director of Photography.Total" />
        <HelpRow keys={<>Formula colours</>} action="Hover Σ or edit: each reference and its cell share one colour; missing stay plain" />
        <HelpRow keys={<>Formula book</>} action="Searchable browser: Functions, Globals, Schedule, Units, References and Errors. ↑↓ selects, Enter inserts or copies, Esc closes." />
        <HelpRow keys={<>Book insert</>} action="Adds the chosen entry at the cursor without saving the cell" />
        <HelpRow keys={<>Long formulas</>} action="The editor widens and wraps; text scrolls after six lines" />
      </HelpCard>

      <HelpCard title="Schedule quantity">
        <HelpRow keys={<>Schedule source</>} action="Production days, crew, cast, locations or elements a line can follow" />
        <HelpRow keys={<>Schedule quantity</>} action="Live quantity from that source; updates as the plan changes" />
        <HelpRow keys={<>Source picker</>} action="Search production days, crew, cast, locations and elements" />
        <HelpRow keys={<>Pinned quantity</>} action="Holds a number instead of schedule quantity; Unpin follows again" />
        <HelpRow keys={<>Editing linked Qty</>} action="Typing a number stores it as the pinned quantity" />
        <HelpRow keys={<>Unlink</>} action="Stops following the schedule and keeps the current quantity as a number" />
        <HelpRow keys={<>Missing source</>} action="Shows #REF! and a warning; relink the line or unlink it" />
        <HelpRow keys={<>Formula wins</>} action="A Qty formula beats a pinned quantity; a pin beats schedule quantity" />
      </HelpCard>

      <HelpCard title="Errors & recovery">
        <HelpRow keys={<>#REF!</>} action="Unknown name, missing reference or no schedule source; fix that reference" />
        <HelpRow keys={<>#CYCLE!</>} action="References loop back to this line; remove one link in the loop" />
        <HelpRow keys={<>#DIV/0!</>} action="Division by zero; change the divisor" />
        <HelpRow keys={<>#VALUE!</>} action="Check syntax and arguments; Qty and Mult cannot be negative" />
        <HelpRow keys={<>Property errors</>} action="An unfinished or unknown .Property blocks saving with a message" />
        <HelpRow keys={<>Invalid draft</>} action="Stays open for fixing, or keeps the previous value on click away" />
        <HelpRow keys={<>Incomplete totals</>} action="Formula errors exclude lines from totals; fix the flagged cells" />
        <HelpRow keys={<>Reports and CSV</>} action="Warn when totals are incomplete; Budget CSV adds a notice line" />
        <HelpRow keys={<>Locked cell</>} action="Clear the formula or fixed rate in Line details → General" />
        <HelpRow keys={<>Range errors</>} action="One invalid value rejects the whole paste or fill; nothing changes" />
        <HelpRow keys={<>Clear a formula</>} action="Removing the formula returns the pin or schedule quantity" />
        <HelpRow keys={<>Stored errors</>} action="Bad formulas keep their error code on the cell and in Line details" />
      </HelpCard>
    </>
  );
}

export function BudgetCostSections() {
  return (
    <>
      <HelpCard title="Cost Report">
        <HelpRow keys={<>As of</>} action="Cutoff for Actual; EFC, variance and % used use the same date" />
        <HelpRow keys={<>Period</>} action="Narrows Actual only; EFC, variance and % used stay as of" />
        <HelpRow keys={<>Filter</>} action="Comma tags match all terms; totals stay whole report; footer counts rows" />
        <HelpRow keys={<>Reports</>} action="Same report templates, Print and Save as design as the Budget sheet" />
        <HelpRow keys={<>Print / Save design</>} action="Print, PDF and preview use the chosen as-of date and period" />
        <HelpRow keys={<>More</>} action="Export CSV writes the whole report with an as-of and period scope line" />
        <HelpRow keys={<>Budget (gross)</>} action="Gross budget: included costs plus ordinary adjustments; estimated incentives are excluded and shown below gross" />
        <HelpRow keys={<>Estimated incentives</>} action="Expected credits shown below gross only; never in Budget, EFC, variance, Actual, Committed, prints or Expenses" />
        <HelpRow keys={<>Actual</>} action="Money spent up to the as-of date; Period can narrow it" />
        <HelpRow keys={<>Committed</>} action="Committed expenses plus open purchase order balances" />
        <HelpRow keys={<>ETC</>} action="Estimate to Complete: remaining cost; blank means automatic" />
        <HelpRow keys={<>EFC</>} action="Estimate at Completion: Actual as of + Committed + ETC" />
        <HelpRow keys={<>Variance</>} action="Budget minus EFC: positive is under, negative is over, zero is On budget" />
        <HelpRow keys={<>On budget</>} action="Variance of exactly zero; shown in rows, summary and legend" />
        <HelpRow keys={<>% Used</>} action="Actual as of plus Committed, divided by Budget" />
        <HelpRow keys={<>Reason</>} action="Explains why a line’s ETC differs from the automatic figure" />
        <HelpRow keys={<>Summary bar</>} action="EFC, variance badge, Budget / Actual / % Used chips and Incomplete on errors" />
        <HelpRow keys={<>OT memo</>} action="Opt-in memo below the sheet; informational only, closed by default" />
        <HelpRow keys={<>Confirmed memo</>} action="Latest confirmed revision per report, frozen rows only — corrections never change it" />
        <HelpRow keys={<>Draft estimates</>} action="Separate nested disclosure from saved drafts, including correction drafts" />
        <HelpRow keys={<>Memo totals</>} action="Never added to Actual, Committed, ETC, EFC, variance, prints or Expenses" />
        <HelpRow keys={<>Memo scope</>} action="Follows the Cost Report as-of date, period and base currency" />
        <HelpRow keys={<>Memo incomplete</>} action="Unknown or unconverted amounts stay missing, never zero; partial totals are labelled" />
        <HelpRow keys={<>Show breakdown</>} action="Opens Budget, Actual, Committed, ETC, EFC, Variance, % Used and scope notes" />
        <HelpRow keys={<>Edit cells</>} action="ETC and Reason are the only editable line cells" />
        <HelpRow keys={<>Clear ETC</>} action="Clear ETC to return to the automatic estimate" />
        <HelpRow keys={<>Automatic ETC</>} action="Right-click a line and choose Use automatic ETC" />
        <HelpRow keys={<>Unallocated</>} action="Expenses with no matching account appear on their own row" />
        <HelpRow keys={<>Not in budget</>} action="Categories outside the budget stay listed and are labelled" />
        <HelpRow keys={<>Grid controls</>} action="Same shortcuts, filter, folding, layout and table copy as the Budget sheet" />
      </HelpCard>

      <HelpCard title="Expenses">
        <HelpRow keys={<>Add expense</>} action="Adds an expense and opens it for editing" />
        <HelpRow keys={<>Filters</>} action="From / To, Status, Method, Account and Day; Reset clears them" />
        <HelpRow keys={<>Filter chips</>} action="Each active filter appears as a chip you can remove" />
        <HelpRow keys={<>CSV menu</>} action="Import CSV, export all, or export filtered when filters are active" />
        <HelpRow keys={<>Import CSV</>} action="One bad amount rejects the whole file; unmatched accounts stay Unallocated" />
        <HelpRow keys={<>Ledger</>} action="Date, Description, Account / line, Vendor, Method, Status, Amount and PO" />
        <HelpRow keys={<>Edit expense</>} action="Click the info icon in Description, or right-click for duplicate and delete" />
        <HelpRow keys={<>Description clearing</>} action="Clearing Description in the grid keeps the old text; clear it in the dialog" />
        <HelpRow keys={<>Expense dialog</>} action="Spend, Allocation and Receipt & Notes; alerts point to the tab that needs a fix" />
        <HelpRow keys={<>Expense header</>} action="Amount, allocation and PO stay visible on every tab" />
        <HelpRow keys={<>Spend tab</>} action="Date, amount, description, vendor, method, status, currency and PO" />
        <HelpRow keys={<>Allocation</>} action="Pick an account and line, or Account only; Unallocated has no account" />
        <HelpRow keys={<>Changing account</>} action="Confirms before clearing a line allocation; amount and PO stay intact" />
        <HelpRow keys={<>Receipt & Notes</>} action="A full http or https receipt link and notes; files are never uploaded" />
        <HelpRow keys={<>Bad values</>} action="Unknown accounts, POs or bad amounts are rejected; previous values stay" />
        <HelpRow keys={<>Ledger totals</>} action="Actual, Committed, Petty cash and This period; footer counts rows" />
        <HelpRow keys={<>Shared ledger</>} action="Day Manager shares this ledger; add day payroll or costs as ordinary expenses" />
        <HelpRow keys={<>Layout & copy</>} action="Same personal columns, presets, layout and table copy as the Budget sheet" />
        <HelpRow keys={<>Read-only</>} action="Add, edit and delete are hidden; every expense stays viewable" />
      </HelpCard>
    </>
  );
}

export function BudgetLibrarySections() {
  return (
    <>
      <HelpCard title="Sections & settings">
        <HelpRow keys={<>Sections</>} action="General, Overtime, Fringes, Groups, Globals, Units, Currencies and Markups" />
        <HelpRow keys={<>Remembered</>} action="Library reopens on the section you used last on this device" />
        <HelpRow keys={<>Shared</>} action="Definitions are shared across versions; version inclusion and calculated effects belong to each budget version" />
        <HelpRow keys={<>Settings</>} action="Base currency, decimals, negatives and fringe posting save on pick" />
        <HelpRow keys={<>Base currency</>} action="Sets the currency for totals; changing it asks first" />
        <HelpRow keys={<>Rebase</>} action="Changing base rebases usable saved rates without changing line amounts" />
        <HelpRow keys={<>Negatives</>} action="Show negative amounts with a minus sign or in parentheses" />
        <HelpRow keys={<>Fringe posting</>} action="Top sheet combines fringes at the top; Category or Account posts them inside bands" />
        <HelpRow keys={<>Overtime</>} action="Crew and Cast summaries open the shared Overtime profiles manager; confirmed reports keep their saved terms" />
        <HelpRow keys={<>Pay profiles</>} action="Defaults and custom profiles: paid day, guarantee, start stage, tiers, rounding, breaks" />
        <HelpRow keys={<>Profile edits</>} action="Commit on blur for future calculations; retire keeps references and never rewrites snapshots" />
        <HelpRow keys={<>Switching sections</>} action="Saves typed values before showing the next section" />
      </HelpCard>

      <HelpCard title="Library tables">
        <HelpRow keys={<>Fringes</>} action="Choose a calculation and enter an explicit rate — 0 is valid, blank is not. Fixed per unit can use a time basis; optional cutoff, posting and groups." />
        <HelpRow keys={<>Groups</>} action="Sections are built-in category rollups; Groups are assignable tags. Edit names and colours here; change inclusion in Inspector → Version." />
        <HelpRow keys={<>Group colour</>} action="Click the colour swatch to edit the group" />
        <HelpRow keys={<>Units</>} action="Set Hours per unit for time conversions; Hours is editable only for Time units. Renaming preserves formula references; changing hours asks first." />
        <HelpRow keys={<>Currencies</>} action="Enter a unique 3-letter code and how much one unit is worth in the base currency; the base rate is fixed at 1 and missing rates stay explicit." />
        <HelpRow keys={<>Sync rates</>} action="Fetches daily ECB rates; hand-edited rates win" />
        <HelpRow keys={<>Markups</>} action="Adjustment ledger: treatment, rate, scope, basis and signed Effect. Estimated incentives appear below gross; open a row to edit details." />
        <HelpRow keys={<>Add a row</>} action="+ Fringe, + Group, + Unit and + Currency add a draft row in the table. Fill required cells, then Add — Escape discards without saving." />
        <HelpRow keys={<>Delete</>} action="Trailing trash (or right-click) confirms first and clears active-version references in one undo" />
        <HelpRow keys={<>Edit details (i)</>} action="Hover or select the Name cell in Library to open its editor (read-only fields still open for inspection). In the Inspector, hover/focus a Groups/Fringes or Included row to reveal (i) — always visible on touch; disabled when read-only or the version is locked." />
        <HelpRow keys={<>Protected delete</>} action="Blocked if another version, locked version, shared group or fallback unit needs it" />
        <HelpRow keys={<>Validation</>} action="Bad numbers, symbols or cutoffs are rejected; prior values stay" />
        <HelpRow keys={<>View bar</>} action="Each table keeps its own personal columns, order, freeze and presets" />
        <HelpRow keys={<>Hidden columns</>} action="Stay searchable; tick them in Manage columns… to show them again" />
      </HelpCard>

      <HelpCard title="Globals">
        <HelpRow keys={<>Layout</>} action="Editable Project globals first; collapsible read-only Schedule values below. Formula book lists both." />
        <HelpRow keys={<>Schedule values</>} action="Live from the active schedule and calendar; read-only" />
        <HelpRow keys={<>SHOOT_DAYS</>} action="Production days in the active schedule" />
        <HelpRow keys={<>PREP_DAYS</>} action="Elapsed days from prep start to production start; 0 if unset" />
        <HelpRow keys={<>PREP_WEEKS</>} action="Prep days divided by 5, rounded to one decimal" />
        <HelpRow keys={<>POST_WEEKS</>} action="Days from last shoot day or production start to post end ÷ 5, one decimal" />
        <HelpRow keys={<>TOTAL_WEEKS</>} action="Whole prep-to-post calendar span ÷ 7, one decimal" />
        <HelpRow keys={<>Dates not set</>} action="Schedule values say Dates not set and count as 0 in formulas" />
        <HelpRow keys={<>Project values</>} action="Your own shared symbols that every version can use" />
        <HelpRow keys={<>Edit value</>} action="Type a number or =formula; result or error shows at rest" />
        <HelpRow keys={<>Clear formula</>} action="A number removes the formula; clearing it restores the stored number" />
        <HelpRow keys={<>Limits</>} action="Use schedule values, other Project values and functions only" />
        <HelpRow keys={<>Reserved names</>} action="Names save uppercase and cannot repeat or use reserved words" />
        <HelpRow keys={<>Add global</>} action="Adds a project global row ready to name; Inspector → Version → Shared globals edits the same values" />
        <HelpRow keys={<>Starter globals…</>} action="Pick optional assumptions, edit values; existing symbols are skipped; one undo removes them" />
        <HelpRow keys={<>Rename global</>} action="Updates every formula using it; blocked if a locked version uses it" />
        <HelpRow keys={<>Delete global</>} action="Blocked while any line or global formula uses it; shows where" />
        <HelpRow keys={<>Hover info</>} action="Hover Symbol or Description for formula, result and where used" />
      </HelpCard>
    </>
  );
}
