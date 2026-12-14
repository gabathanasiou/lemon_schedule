/**
 * BudgetHelpModal — the Budget tab's Help & Shortcuts modal (Budget, Cost
 * Report, Expenses and Library). Shared chrome/primitives live in
 * `../help/HelpShell.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * Budget tab, update this modal to reflect them.
 */

import React from 'react';
import { HelpGeneralSection, HelpKbd, HelpModalShell, HelpRow, HelpSection } from '../help/HelpShell';

interface BudgetHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function BudgetHelpModal({ open, onClose }: BudgetHelpModalProps) {
  return (
    <HelpModalShell open={open} onClose={onClose}>
      <HelpGeneralSection />

      <HelpSection title="Budget sheet">
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a line in the focused row's context (category → its first account, account / line → that account), or append to the sheet — selection lands on the new row" />
        <HelpRow keys={<>Right-click a row</>} action="Category: Add line… (asks 1–100, one undo step) / Edit / Add account / Delete. Account: Add line… / Edit / Delete. Line: Line details / Duplicate / Delete. Below: Copy, Paste, Clear, Cut" />
        <HelpRow keys={<><HelpKbd>(i)</HelpKbd> column</>} action="Open the row editor — Line details, Edit category, Edit account (Enter / Space on the glyph does the same)" />
        <HelpRow keys={<>Disclosure chevron</>} action="Click, or press Enter / Space on it, to fold or unfold a category / account; totals stay. Picking a category in the rail unfolds every band" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy / cut / paste cells — paste expands over the selection; drag the fill handle to fill down or across" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> / <HelpKbd>⎋</HelpKbd></>} action="Commit / cancel a cell edit; type or double-click a cell to start editing" />
        <HelpRow keys={<>Fringes / Groups cells</>} action="Comma-separated names; typing an unknown name creates the library entry. The fringe picker shows each fringe's contribution to that line" />
        <HelpRow keys={<>Linked Qty</>} action="Editing Qty on a schedule-linked line pins it (override); Pin / Unpin lives in Line details" />
        <HelpRow keys={<>Filter box</>} action="Comma-separated tags AND-match across category, account, line, unit, currency, fringe, group and notes. Display-only — totals stay whole-budget and the footer shows “Filtered”" />
        <HelpRow keys={<>Category rail</>} action="Click filters the sheet; right-click a category for Edit / Add account / Delete / New category; drag the edge to resize or collapse it to icons" />
        <HelpRow keys={<>Column boundaries</>} action="Drag a header divider to resize columns; right-click a header → Fit columns to width" />
      </HelpSection>

      <HelpSection title="Line details & formulas">
        <HelpRow keys={<>Line details <HelpKbd>(i)</HelpKbd></>} action="Schedule link (pin / unpin), unit and currency pickers, notes, fringes checklist, groups, and Qty / Rate / X formula overrides" />
        <HelpRow keys={<>Formula field</>} action="Type to filter symbols and functions; ↑/↓ choose, Enter or Tab inserts, Esc dismisses. Enter or leaving the field commits; Esc reverts" />
        <HelpRow keys={<>Formula book</>} action="The book icon opens the searchable list of system and project globals plus functions (ROUND, MIN, MAX, ABS, CLAMP) with live values; Insert appends at the end" />
      </HelpSection>

      <HelpSection title="Versions & schedule review">
        <HelpRow keys={<>Version menu</>} action="New adds a blank version; Duplicate clones the active version; rename or delete (moves to Trash; the last version is protected)" />
        <HelpRow keys={<>Lock / Unlock</>} action="Lock freezes editing and pins every line that follows the schedule; Unlock re-enables editing but keeps those pins" />
        <HelpRow keys={<>Schedule review button</>} action="“N updates from the schedule” opens the reviewed sync — tick what to apply. Apply updates stored snapshots in one undo step; rates, chart, library and globals are never touched (live links already compute quantity at read time)" />
      </HelpSection>

      <HelpSection title="Cost Report">
        <HelpRow keys={<>As-of + period</>} action="The period narrows Actual only — EFC, variance and % used stay as of the as-of date" />
        <HelpRow keys={<>ETC / Reason</>} action="The only editable line cells. Typing ETC overrides the estimate; leave ETC empty to go back to automatic — or right-click an overridden line → Use automatic ETC" />
        <HelpRow keys={<>Grid keys</>} action="Same selection, copy / paste, disclosure and filter behaviour as the Budget sheet; the rail shows EFC, % used and variance" />
      </HelpSection>

      <HelpSection title="Expenses">
        <HelpRow keys={<>Filters</>} action="From / To, Status, Method, Account search and production Day narrow the ledger; Clear resets them. Footer totals follow the filtered list" />
        <HelpRow keys={<>Import CSV</>} action="Creates ledger rows; unmatched accounts and POs are left blank, already-reported rows are skipped" />
        <HelpRow keys={<>Ledger row</>} action="Edit cells inline; the (i) glyph opens the full expense editor; trash deletes; right-click also offers Duplicate" />
      </HelpSection>

      <HelpSection title="Library">
        <HelpRow keys={<>Budget settings</>} action="Base currency, decimals, negatives and fringe posting save as you pick them — no Save button" />
        <HelpRow keys={<>Overtime</>} action="Crew and Cast policy cards open the policy editor; the Day Manager records actuals and the Cost Report shows the outcome" />
        <HelpRow keys={<>Editable tables</>} action="Fringes, Groups, Globals, Units, Currencies and Markups use the same grid keys; each card has its own Add button. A delete warns and clears references from lines in the same undo step" />
        <HelpRow keys={<>Currencies / Sync rates</>} action="Currencies start collapsed. A blank rate is a missing rate; Sync rates fetches the keyless ECB feed (Frankfurter) — hand-edited rates win" />
        <HelpRow keys={<>Globals & groups</>} action="A global's (i) glyph opens its editor with the formula field; the System values card is read-only. A group's colour swatch opens the group editor" />
      </HelpSection>
    </HelpModalShell>
  );
}
