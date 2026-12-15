/**
 * Budget help modal content — internal section tabs: Sheet, Cost & Expenses,
 * Library. Shared by `BudgetHelpModal.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * Budget tab, update these cards to reflect them.
 */

import React from 'react';
import { HelpCard, HelpGeneralCard, HelpKbd, HelpRow } from './HelpShell';

export function BudgetSheetSections() {
  return (
    <>
      <HelpGeneralCard />

      <HelpCard title="Budget Sheet">
        <HelpRow keys={<>Summary bar</>} action="One bar: Grand total + ATL/BTL/Post chips (or EFC + variance in Cost Report)" />
        <HelpRow keys={<>Show breakdown</>} action="Scope, export dates, group split and glossary under the summary; toggle to hide" />
        <HelpRow keys={<>On budget</>} action="Variance of exactly zero — shown in the grid, summary, footer and legend" />
        <HelpRow keys={<>Add line</>} action="Adds a line in the selected row’s context and focuses its Description; Shift+Enter does the same from the grid" />
        <HelpRow keys={<>Add menu</>} action="New category, new account, multiple lines and new markup" />
        <HelpRow keys={<>Reports / More</>} action="Pick a report template to Print or Save as design (unique name or explicit replace); More groups Import JSON and CSV/JSON exports" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a line in the focused row’s context (or append when nothing is focused)" />
        <HelpRow keys={<>Right-click row</>} action="Add line…, Edit, Duplicate or Delete; no trash column on the sheet" />
        <HelpRow keys={<>Shift+F10</>} action="Open the row or header context menu (also the ContextMenu key)" />
        <HelpRow keys={<>Delete row</>} action="Alt/Option+Delete deletes the focused line after confirmation; or open details" />
        <HelpRow keys={<>Info lane</>} action="Opens Line details, Edit category, Edit account or Edit markup; works read-only" />
        <HelpRow keys={<>Alt/Option+Enter</>} action="Run the focused cell’s action: info, Σ formula, link/pin or rate lock; chooser if several" />
        <HelpRow keys={<>Enter / Space</>} action="Open details on a heading or non-editable cell; double-click edits a cell" />
        <HelpRow keys={<>Alt/Option+Shift+⏎</>} action="Duplicate the focused line" />
        <HelpRow keys={<>Chevron</>} action="Fold / unfold a band (Enter / Space on the chevron too)" />
        <HelpRow keys={<><HelpKbd>Tab</HelpKbd> / arrows</>} action="Move between cells; typing or Enter/F2 edits, Esc cancels" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy, cut, paste cells (Ctrl on Windows); paste fills the selection" />
        <HelpRow keys={<>Copy table</>} action="View or right-click Copy: visible rows and columns with headers, raw numbers; states scope" />
        <HelpRow keys={<>Copy all data</>} action="Same rows with every data column, including personally hidden ones" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Clear the cell by layer (Formulas); a Description keeps its prior text" />
        <HelpRow keys={<>Spreadsheets</>} action="Quoted TSV keeps multiline cells, quotes, leading-zero IDs and raw amounts for Excel or text" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> / <HelpKbd>⎋</HelpKbd></>} action="Commit / cancel an edit; type, Enter or F2 starts editing" />
        <HelpRow keys={<>Fill handle</>} action="Drag to fill down or across" />
        <HelpRow keys={<>Fringes / Groups</>} action="Comma-separated; unknown names create library entries" />
        <HelpRow keys={<>Cell icons</>} action="Click ⓘ or Alt+Enter for line details; trailing Σ opens the formula, link or pin opens Schedule" />
        <HelpRow keys={<>Money input</>} action="Accepts 1,250.00 or 1.250,00; malformed or ambiguous amounts are rejected" />
        <HelpRow keys={<>Calculated cells</>} action="Quiet blue-grey cells and the ƒ header are computed — read-only, no fill" />
        <HelpRow keys={<>Line dialog</>} action="General, Schedule (grouped source picker), Adjustments, Formulas; errors show on inactive tabs" />
        <HelpRow keys={<>Filter</>} action="Comma tags AND-match; totals stay whole-budget; footer shows shown/total rows" />
        <HelpRow keys={<>Rates to review</>} action="Toggles a filter to lines with zero, formula-zero or invalid rates; click again to clear" />
        <HelpRow keys={<>Rail</>} action="Click to filter; right-click to edit; drag the edge to resize; collapses to icons" />
        <HelpRow keys={<>Collapsed rail</>} action="Auto-collapses when narrow; Hide/Show categories overrides auto until reload" />
        <HelpRow keys={<>Narrow sheet</>} action="Every column stays visible; scroll sideways when the sheet is narrower than the columns" />
        <HelpRow keys={<>Saved widths</>} action="Your widths always win and stay as set; resize any time by dragging a column edge" />
        <HelpRow keys={<>Column edges</>} action="Drag to resize; saved widths win; right-click header → Fit columns to width" />
        <HelpRow keys={<>View bar / View menu</>} action="Manage columns… show, hide, reorder, freeze; presets; Show all restores personal hides; hidden fields stay searchable" />
        <HelpRow keys={<>Preset names</>} action="Built-in names are reserved; a clashing personal preset becomes “Name (personal)”" />
        <HelpRow keys={<>Hidden columns</>} action="Hidden columns keep their data and stay searchable by the filter; in Manage columns… they stay listed muted with visibility checkboxes to bring them back" />
        <HelpRow keys={<>Layout scope</>} action="Column views, order, freeze and presets are personal per grid, saved on this device only — never written to the project or shared" />
        <HelpRow keys={<>Mult (X)</>} action="Plain non-negative (0, 1, 1.5, .5); blank, negative, comma or malformed rejects edit" />
        <HelpRow keys={<>Column labels</>} action="Mult = multiplier of Qty × Rate; Currency = line Rate/Total; totals convert to base" />
      </HelpCard>

      <HelpCard title="Formulas">
        <HelpRow keys={<>Quick start</>} action="Select Qty, type =, choose SHOOT_DAYS (or another line), add + 2, press Enter" />
        <HelpRow keys={<>Follow a line</>} action="Type =@, pick a line (account/search), choose .Qty/.Rate/.Mult/.Total, add + 2, Enter" />
        <HelpRow keys={<>DP example</>} action="DP has 18 live days, pin DP at 20 → Camera shows 22; unpin DP → 20" />
        <HelpRow keys={<>Suggestions</>} action="Open on =: System, Project, This line (LINK_QTY), Lines (@ Reference a line… / Another line’s Qty…), Functions" />
        <HelpRow keys={<>Properties</>} action="Pick .Qty, .Rate, .Mult or .Total with live values; typing . reopens the property list" />
        <HelpRow keys={<>Rate / Total</>} action="Rate is normal major currency; Total is local base incl. percent, cap, rounding (before FX, fringes, markups)" />
        <HelpRow keys={<>Line reference</>} action="In Qty, Rate or Mult: follows the target’s effective property; survives rename; missing → #REF!, loop → #CYCLE!" />
        <HelpRow keys={<>Property errors</>} action="An unknown or unfinished .Property blocks commit with a message until fixed" />
        <HelpRow keys={<>Choose / insert</>} action="↑/↓ choose; Enter or Tab inserts; clicking a line opens its property list instead of committing" />
        <HelpRow keys={<>Formula book</>} action="Book button right of the cell or F1 opens the book (System, Project, This line, Functions) with live values" />
        <HelpRow keys={<>Book keys</>} action="Insert follows the caret without committing; Esc closes book, then property/suggestions, then cancels" />
        <HelpRow keys={<>Commit / cancel</>} action="Enter, Tab or click-away commits; an invalid draft stays open or keeps the previous value" />
        <HelpRow keys={<>Long formulas</>} action="The inline editor widens and wraps up to 6 lines, then scrolls; Enter commits, Shift+Enter stays in the editor" />
        <HelpRow keys={<>Uppercase names</>} action="Symbols save uppercase (shoot_days → SHOOT_DAYS); line names stay as written" />
        <HelpRow keys={<>Type a number</>} action="Single cell: replaces a formula with that number; on a linked Qty it creates or updates the pin" />
        <HelpRow keys={<>Fill formulas</>} action="Selected cells or fill handle copy a formula to eligible cells; one invalid rejects all; refs stay bound" />
        <HelpRow keys={<>Rate units</>} action="Normal money units: =500 → £500 and =250.25 * 2 → £500.50 in the line currency" />
        <HelpRow keys={<>Link vs pin</>} action="Linked Qty follows the schedule; a pin holds a number; a formula wins over both" />
        <HelpRow keys={<>Schedule @</>} action="Type @ on a manual or linked Qty cell (no formula) to pick a schedule source" />
        <HelpRow keys={<>Source picker</>} action="Production days, Cast, Crew, Locations, Elements categories; search; Unlink pinned when linked" />
        <HelpRow keys={<>LINK_QTY</>} action="This line’s live schedule qty in Qty/Rate/Mult; needs a valid schedule source" />
        <HelpRow keys={<>Pins vs lock</>} action="Lock stops edits and pins linked quantities; formulas still recalculate live — totals are not frozen" />
        <HelpRow keys={<>Σ / link / pin</>} action="Hover the icon only: =formula, Following cast 11. VIOLET or Pinned cast 11. VIOLET; no numbers" />
        <HelpRow keys={<>Delete / Backspace</>} action="One press: formula → prior pin/live; next: pin → live, or live link → unlink keeping current Qty; one undo" />
        <HelpRow keys={<>Delete manual cell</>} action="Next Delete resets manual Qty/Rate to 0, Mult to 1; locked cells and rate overrides stay protected" />
        <HelpRow keys={<>#REF!</>} action="Unknown name, missing line or bad .Property — pick an existing name or property" />
        <HelpRow keys={<>#CYCLE!</>} action="Lines or globals refer back to each other — remove one reference in the loop" />
        <HelpRow keys={<>#DIV/0!</>} action="Divide by zero — make the divisor non-zero" />
        <HelpRow keys={<>#VALUE!</>} action="Check syntax or function arguments; Qty and Mult must be 0 or more" />
        <HelpRow keys={<>Errors in totals</>} action="Summary shows Incomplete; reports/print and CSV warn when formula errors exclude lines" />
        <HelpRow keys={<>Read-only fields</>} action="A lock glyph means a formula or rate override; clear overrides in Line details → General" />
      </HelpCard>

      <HelpCard title="Versions & Schedule Review">
        <HelpRow keys={<>Version menu</>} action="New: blank version. Duplicate: clone. Delete moves to Trash" />
        <HelpRow keys={<>Lock / Unlock</>} action="Lock stops edits and pins linked quantities; formulas still recalculate live; Unlock keeps pins" />
        <HelpRow keys={<>Schedule review</>} action="Linked quantities update live; review refreshes stored quantity snapshots, adds missing sources and flags broken links in one undo step — it never changes rates" />
        <HelpRow keys={<>Quantities vs prices</>} action="Freshness shows “Quantities up to date” or “N schedule changes”; rates have their own status — “zero rates to review” is ambiguous (may be intentional free), while formula errors and missing FX are invalid" />
      </HelpCard>
    </>
  );
}

export function BudgetCostSections() {
  return (
    <>
      <HelpCard title="Cost Report">
        <HelpRow keys={<>Reports / More</>} action="Reports holds the Cost Report template (Print, Save as design); More holds Export CSV" />
        <HelpRow keys={<>As of / Period</>} action="As-of sets the cutoff; period narrows Actual only; EFC, variance and % used stay as-of" />
        <HelpRow keys={<>Print / Save design</>} action="Print, PDF and preview use the selected as-of and period; saved designs keep that snapshot" />
        <HelpRow keys={<>Summary bar</>} action="EFC + variance badge (On budget / ↓ under / ↑ over) + chips; Incomplete pill on formula errors" />
        <HelpRow keys={<>Show breakdown</>} action="Budget incl. markups, Actual period/as-of, Committed, ETC, EFC, Variance, terms" />
        <HelpRow keys={<>Variance</>} action="Positive = under (↓), negative = over (↑), zero = On budget; large negatives keep sign" />
        <HelpRow keys={<>Export CSV</>} action="Whole report; appends a scope line with as-of and period and names the file by as-of date" />
        <HelpRow keys={<>ETC / Reason</>} action="The only editable line cells; clear ETC to go back to automatic" />
        <HelpRow keys={<>Right-click line</>} action="Use automatic ETC clears an override" />
        <HelpRow keys={<>Grid keys</>} action="Same keys, filter and collapse as the Budget sheet" />
        <HelpRow keys={<>Narrow report</>} action="Every column stays visible; scroll sideways when the sheet is narrower than the columns" />
        <HelpRow keys={<>View bar</>} action="Personal columns/order/freeze and presets (Manage columns…, Show all, hidden count); saved locally per grid" />
        <HelpRow keys={<>Copy table</>} action="View menu or right-click Copy: current view or all data columns; labels state rows, collapse, focus and scope" />
      </HelpCard>

      <HelpCard title="Expenses">
        <HelpRow keys={<>Filters</>} action="From / To, Status, Method, Account and Day; Reset clears them" />
        <HelpRow keys={<>Filter chips</>} action="Remove one active filter from its chip or reset all" />
        <HelpRow keys={<>CSV menu</>} action="Import CSV, export all, or export filtered when filters are active" />
        <HelpRow keys={<>Import CSV</>} action="Invalid amounts reject the import; unmatched accounts stay Unallocated" />
        <HelpRow keys={<>Ledger row</>} action="Edit inline; the Description cell’s info lane (or Alt+Enter) opens the expense dialog; right-click duplicates" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="A Description cell keeps its prior text; clear descriptions in the expense dialog" />
        <HelpRow keys={<>Expense dialog</>} action="Spend, Allocation and Receipt & Notes tabs; amount and allocation stay in the header" />
        <HelpRow keys={<>Allocation</>} action="Pickers follow the effective line-first account; changing account confirms before clearing a line; unknown accounts/POs are rejected" />
        <HelpRow keys={<>View bar</>} action="Personal columns/order/freeze and presets (Manage columns…, Show all, hidden count); saved locally per grid" />
        <HelpRow keys={<>Copy table</>} action="View menu or right-click Copy: current view or all data columns; headers and scope labels" />
      </HelpCard>
    </>
  );
}

export function BudgetLibrarySections() {
  return (
    <HelpCard title="Library">
      <HelpRow keys={<>Sections</>} action="General, Overtime, Fringes, Groups, Globals, Units, Currencies, Markups — one at a time; remembered" />
      <HelpRow keys={<>Settings</>} action="Base currency, decimals, negatives, fringe posting — saves instantly" />
      <HelpRow keys={<>Overtime</>} action="Crew and Cast policy cards open paid day, tiers, 6th/7th day and notes" />
      <HelpRow keys={<>Tables</>} action="Fringes, Groups, Globals, Units and Currencies use the same grid keys" />
      <HelpRow keys={<>Markups</>} action="Add markup, the sheet info lane or Library row (i) opens the shared editor" />
      <HelpRow keys={<>Delete</>} action="Warns and clears line references (one undo); a used global is not deleted" />
      <HelpRow keys={<>Sync rates</>} action="Fetches ECB rates; hand-edited rates win" />
      <HelpRow keys={<>Globals</>} action="Read-only Schedule cards (5 values) above editable Project globals shared by every version" />
      <HelpRow keys={<>Edit global</>} action="Value accepts a number or =formula inline; result or error at rest; clearing the formula restores the number" />
      <HelpRow keys={<>Formula global</>} action="Schedule values, other Project globals and functions only (no line refs or LINK_QTY); a number clears it" />
      <HelpRow keys={<>Add global</>} action="Add starts a new symbol ready to name; symbols save uppercase and cannot be reserved names" />
      <HelpRow keys={<>Rename global</>} action="Rewrites that name in every formula that uses it; blocked if a locked version uses it" />
      <HelpRow keys={<>Delete global</>} action="Blocked while any line or global formula uses it; the warning lists which versions" />
      <HelpRow keys={<>Global info</>} action="Hover Symbol or Description for formula → result and where-used; no separate view button" />
      <HelpRow keys={<>SHOOT_DAYS</>} action="Production days in the active schedule" />
      <HelpRow keys={<>PREP_DAYS</>} action="Elapsed days from prep start to production start; 0 if dates are unset" />
      <HelpRow keys={<>PREP_WEEKS</>} action="PREP_DAYS ÷ 5, rounded to 1 decimal (not working weeks)" />
      <HelpRow keys={<>POST_WEEKS</>} action="Days from last production day (or production start) to post end ÷ 5, 1 decimal" />
      <HelpRow keys={<>TOTAL_WEEKS</>} action="Full calendar span in weeks ÷ 7 (prep through post), 1 decimal; scheduled days if dates are unset" />
      <HelpRow keys={<>Unset dates</>} action="Missing dates show Dates not set in Schedule cards and count as 0 in formulas" />
      <HelpRow keys={<>Formula book</>} action="Formula book button in Globals, or the book button (or F1) in any formula field and inline cell" />
      <HelpRow keys={<>Groups</>} action="Click a colour swatch to edit the group" />
      <HelpRow keys={<>Switching</>} action="Commit-on-blur: leaving a field or section saves typed values" />
      <HelpRow keys={<>View bar</>} action="Each Library table keeps its own personal columns/order/freeze and presets; hidden fields stay searchable" />
      <HelpRow keys={<>Copy table</>} action="View menu or right-click Copy: current view or all data columns; headers and scope labels" />
    </HelpCard>
  );
}
