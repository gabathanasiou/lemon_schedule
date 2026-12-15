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
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a line in the focused row’s account (or append to the sheet)" />
        <HelpRow keys={<>Right-click row</>} action="Add line…, Edit, Duplicate or Delete; no trash column on the sheet" />
        <HelpRow keys={<>Delete row</>} action="Right-click → Delete, or open row details → Delete (no trash column)" />
        <HelpRow keys={<>Info lane</>} action="Opens Line details, Edit category, Edit account or Edit markup; works read-only" />
        <HelpRow keys={<>Alt+Enter / Enter</>} action="Open the selected cell’s details: Alt+Enter on an editable line (Option+Enter), Enter or Space on a heading" />
        <HelpRow keys={<>Chevron</>} action="Fold / unfold a band (Enter / Space on the chevron too)" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy, cut, paste cells; paste fills the selection" />
        <HelpRow keys={<>Copy table</>} action="View or right-click Copy: visible rows and columns with headers, raw numbers; states scope" />
        <HelpRow keys={<>Copy all data</>} action="Same rows with every data column, including personally hidden and width-hidden ones" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="A Description cell keeps its prior text; clear descriptions in the row dialog" />
        <HelpRow keys={<>Spreadsheets</>} action="Quoted TSV keeps multiline cells, quotes, leading-zero IDs and raw amounts for Excel or text" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> / <HelpKbd>⎋</HelpKbd></>} action="Commit / cancel an edit; type or double-click to edit" />
        <HelpRow keys={<>Fill handle</>} action="Drag to fill down or across" />
        <HelpRow keys={<>Fringes / Groups</>} action="Comma-separated; unknown names create library entries" />
        <HelpRow keys={<>Cell icons</>} action="Hover or select a description to reveal ⓘ. Click a link or pin for Schedule, or Σ for Formulas. Alt+Enter opens the selected cell’s action" />
        <HelpRow keys={<>Money input</>} action="Accepts 1,250.00 or 1.250,00; malformed or ambiguous amounts are rejected" />
        <HelpRow keys={<>Calculated cells</>} action="Quiet blue-grey cells and the ƒ header are computed — read-only, no fill" />
        <HelpRow keys={<>Line dialog</>} action="General, Schedule, Adjustments and Formulas tabs; errors show on inactive tabs" />
        <HelpRow keys={<>Filter</>} action="Comma tags AND-match; totals stay whole-budget; footer shows shown/total rows" />
        <HelpRow keys={<>Rates to review</>} action="Toggles a filter to lines with zero, formula-zero or invalid rates; click again to clear" />
        <HelpRow keys={<>Rail</>} action="Click to filter; right-click to edit; drag the edge to resize; collapses to icons" />
        <HelpRow keys={<>Collapsed rail</>} action="Auto-collapses when narrow; Hide/Show categories overrides auto until reload" />
        <HelpRow keys={<>Narrow sheet</>} action="Optional columns hide first; core columns and Total/Variance stay visible" />
        <HelpRow keys={<>Show all columns</>} action="Notice above the sheet lists hidden columns; Show all columns or Fit to width; saved per user and sheet" />
        <HelpRow keys={<>Saved widths</>} action="Your widths always win and stay as set; only saved core widths skip compact sizing" />
        <HelpRow keys={<>Width-hidden columns</>} action="Use the notice’s Show all columns; View menu Show all can't force them" />
        <HelpRow keys={<>Column edges</>} action="Drag to resize; saved widths win; right-click header → Fit columns to width" />
        <HelpRow keys={<>View bar / View menu</>} action="Manage columns… show, hide, reorder, freeze; presets; Show all restores personal hides" />
        <HelpRow keys={<>Preset names</>} action="Built-in names are reserved; a clashing personal preset becomes “Name (personal)”" />
        <HelpRow keys={<>Hidden columns</>} action="Hidden columns keep their data and stay searchable by the filter; search hidden fields in Manage columns… and Reveal to bring them back" />
        <HelpRow keys={<>Layout scope</>} action="Column views, order, freeze and presets are personal per grid, saved on this device only — never written to the project or shared" />
        <HelpRow keys={<>Mult (X)</>} action="Plain non-negative (0, 1, 1.5, .5); blank, negative, comma or malformed rejects edit" />
        <HelpRow keys={<>Column labels</>} action="Mult = multiplier of Qty × Rate; Currency = line Rate/Total; totals convert to base" />
      </HelpCard>

      <HelpCard title="Formulas">
        <HelpRow keys={<>Formula field</>} action="Type to filter; ↑/↓ choose, Enter or Tab inserts, Esc dismisses" />
        <HelpRow keys={<>Commit / revert</>} action="Enter or leaving the field commits; Esc reverts" />
        <HelpRow keys={<>Sheet formulas</>} action="Type = on Qty, Rate or Mult, including after Enter. Enter/Tab/click-away commits; Esc cancels." />
        <HelpRow keys={<>Delete / Backspace</>} action="One selected cell: remove its formula first. A pin fixes Qty until you delete the pin to follow the schedule again. Live counts stay linked. Manual Qty and Rate reset to 0, Mult to 1." />
        <HelpRow keys={<>Formula book</>} action="Book icon lists globals and functions with live values; insertion follows the caret" />
      </HelpCard>

      <HelpCard title="Versions & Schedule Review">
        <HelpRow keys={<>Version menu</>} action="New: blank version. Duplicate: clone. Delete moves to Trash" />
        <HelpRow keys={<>Lock / Unlock</>} action="Lock freezes editing and pins linked quantities; Unlock keeps the pins" />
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
        <HelpRow keys={<>Summary bar</>} action="EFC + variance badge (On budget / ↓ under / ↑ over) + Budget, Actual, % Used chips" />
        <HelpRow keys={<>Show breakdown</>} action="Budget incl. markups, Actual period/as-of, Committed, ETC, EFC, Variance, terms" />
        <HelpRow keys={<>Variance</>} action="Positive = under (↓), negative = over (↑), zero = On budget; large negatives keep sign" />
        <HelpRow keys={<>Export CSV</>} action="Whole report; appends a scope line with as-of and period and names the file by as-of date" />
        <HelpRow keys={<>ETC / Reason</>} action="The only editable line cells; clear ETC to go back to automatic" />
        <HelpRow keys={<>Right-click line</>} action="Use automatic ETC clears an override" />
        <HelpRow keys={<>Grid keys</>} action="Same keys, filter, collapse and responsive columns as the Budget sheet" />
        <HelpRow keys={<>Responsive columns</>} action="Core Budget/Actual/EFC/Variance stay; Committed, ETC, % Used, Reason drop first" />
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
      <HelpRow keys={<>Delete</>} action="Warns and clears references from lines (one undo step)" />
      <HelpRow keys={<>Sync rates</>} action="Fetches ECB rates; hand-edited rates win" />
      <HelpRow keys={<>Globals</>} action="(i) opens formulas; System values are read-only and identifiers select to copy" />
      <HelpRow keys={<>Formula book</>} action="Globals button, or the book icon in any formula field" />
      <HelpRow keys={<>Groups</>} action="Click a colour swatch to edit the group" />
      <HelpRow keys={<>Switching</>} action="Commit-on-blur: leaving a field or section saves typed values" />
      <HelpRow keys={<>View bar</>} action="Each Library table keeps its own personal columns/order/freeze and presets; hidden fields stay searchable" />
      <HelpRow keys={<>Copy table</>} action="View menu or right-click Copy: current view or all data columns; headers and scope labels" />
    </HelpCard>
  );
}
