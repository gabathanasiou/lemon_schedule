/**
 * Schedule help modal content — internal section tabs: Editing, Moving,
 * Scheduling, Tools. Shared by `HelpModal.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * stripboard, update these cards to reflect them.
 */

import React from 'react';
import { HelpCard, HelpGeneralCard, HelpKbd, HelpRow } from './HelpShell';

export function ScheduleEditingSections() {
  return (
    <>
      <HelpGeneralCard />

      <HelpCard title="Cell Editing (Edit mode)">
        <HelpRow keys={<>Edit, then click a field</>} action="Makes that strip editable and opens the field" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Commit, stay on the cell" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Commit, go to the same field in the next ribbon" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab</>} action="Next field; after the last field, the next ribbon" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Cancel and revert the edit" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Commit and move to the same field up / down" />
        <HelpRow keys={<>First keystroke</>} action="Clears duration and call-time fields" />
      </HelpCard>

      <HelpCard title="Selection">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + Click</>} action="Toggle a ribbon in or out of the selection" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Click</>} action="Select a range from the last clicked ribbon" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + Click</>} action="Start a marquee on top of a ribbon" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> hold</>} action="Add Mode: click toggles, drag marquees" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>A</HelpKbd></>} action="Select all in the stripboard or Boneyard" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Clear the selection" />
      </HelpCard>

      <HelpCard title="Cut, Paste & Delete">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>X</HelpKbd></>} action="Cut to the buffer (sends to the Boneyard)" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>V</HelpKbd></>} action="Paste below the selected ribbon" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Stripboard: send to Boneyard. Boneyard: schedule back" />
      </HelpCard>
    </>
  );
}

export function ScheduleMovingSections() {
  return (
    <>
      <HelpCard title="Navigation">
        <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd></>} action="Switch between stripboard and Boneyard" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move through ribbons (including day breaks)" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>↑</HelpKbd>/<HelpKbd>↓</HelpKbd></>} action="Extend or contract the selection" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Tab</HelpKbd></>} action="Toggle stripboard ↔ Boneyard, restoring each pane’s place" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="One ribbon selected: focus its duration / call time" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="One note or break selected: focus its text" />
      </HelpCard>

      <HelpCard title="Mouse & Context">
        <HelpRow keys={<>Double-click scene</>} action="Open it in Breakdown" />
        <HelpRow keys={<>Double-click note</>} action="Edit Banner colours and text" />
        <HelpRow keys={<>Right-click START OF</>} action="Open that day’s Day Manager (first break also: Set Production Dates)" />
        <HelpRow keys={<>Right-click End of Day</>} action="Open the Day Manager above" />
      </HelpCard>

      <HelpCard title="Touch / iPad">
        <HelpRow keys={<>Press &amp; hold</>} action="Drag a ribbon (drags the whole selection if it is selected)" />
        <HelpRow keys={<><HelpKbd>⊞</HelpKbd> Select Mode</>} action="Tap to toggle ribbons; drag empty space to marquee" />
        <HelpRow keys={<><HelpKbd>⌨</HelpKbd> Keyboard</>} action="Toggle typing on dropdowns and grid cells; amber = hardware keyboard" />
        <HelpRow keys={<>Drag edges</>} action="Resize the sidebar or column dividers" />
      </HelpCard>

      <HelpCard title="Pop-out Windows">
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Double-click</>} action="Open a scene sheet in a new window" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Right-click</>} action="Menu offers Open in New Window" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Click sheet header</>} action="Open Schedule in a new window" />
        <HelpRow keys={<>Tab ⇗ icon</>} action="Hover a tab and click ⇗ to pop it out; click again to bring it back" />
      </HelpCard>
    </>
  );
}

export function ScheduleSchedulingSections() {
  return (
    <>
      <HelpCard title="Scheduling">
        <HelpRow keys={<><HelpKbd>0</HelpKbd>–<HelpKbd>9</HelpKbd></>} action="Type a day number for selected Boneyard ribbons" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Commit the day number now" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move selection up / down across days (one undo step)" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>←</HelpKbd> / <HelpKbd>→</HelpKbd></>} action="Move across Stripboard ↔ Boneyard (⌥← unschedules, ⌥→ schedules back)" />
        <HelpRow keys={<>Day break + <HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move the day boundary — call time and details travel; the pinned break stays" />
      </HelpCard>

      <HelpCard title="Toolbar">
        <HelpRow keys={<>Day Breaks</>} action="Add or delete day-break separators across all days" />
        <HelpRow keys={<>Banners</>} action="Add or delete NOTE / BREAK banners on every day" />
      </HelpCard>
    </>
  );
}

export function ScheduleToolsSections() {
  return (
    <>
      <HelpCard title="Breakdown Grid">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy, cut, paste cells; quoted TSV keeps multiline cells and quotes" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a scene at the end (blocked when locked or in Select mode)" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a scene below the selected scene (blocked when locked or in Select mode)" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>Delete</HelpKbd></>} action="Delete the focused scene after the same confirmation as the row menu" />
        <HelpRow keys={<>Right-click row / <HelpKbd>⇧</HelpKbd>+F10</>} action="Menu naming the scene: Open Scene Sheet, Insert › (above/below), duplicate, delete, copy/paste/clear, Copy table" />
        <HelpRow keys={<>Right-click column header</>} action="Sort, Hide “Column”, Manage columns…, and Show all columns when columns are hidden (personal, works for viewers)" />
        <HelpRow keys={<>Drag column header</>} action="Move a column onto another to reorder it; pinned/frozen columns stay in their group, hidden columns keep their slots and widths" />
        <HelpRow keys={<>Toolbar</>} action="Filter, View, More and Script pane; no Add Scene or Delete button" />
        <HelpRow keys={<>Contextual delete</>} action="Select rows, then the scene/row menu; touch: tap row marker" />
        <HelpRow keys={<>Column selection</>} action="Selecting whole columns never deletes or clears rows" />
        <HelpRow keys={<>Locked / Select</>} action="Add, insert, duplicate, Shift+Enter, Alt+Delete and Cmd+Enter are blocked; trailing add row hides" />
        <HelpRow keys={<>View menu</>} action="Manage columns…, Column views, Wrap descriptions, Display (Bigger/Smaller/Reset zoom, Smooth scroll)" />
        <HelpRow keys={<>All columns</>} action="Live built-in view: every scene and category field, new customs included" />
        <HelpRow keys={<>Presets</>} action="Essential, Cast, Art Department, Wardrobe, Locations; personal presets stay on this device" />
        <HelpRow keys={<>Preset names</>} action="Built-in names are reserved; a clashing personal preset becomes “Name (personal)”" />
        <HelpRow keys={<>Hidden fields</>} action="Hide from a column header or Manage columns…; restore with Show all columns. Hidden columns stay searchable by filter" />
        <HelpRow keys={<>Wrap descriptions</>} action="Wraps long Description cells and grows row heights (saved on this device)" />
        <HelpRow keys={<>Row # vs Scene #</>} action="Row # is sheet position; Scene # is the scene number — titles and copy use Scene #" />
        <HelpRow keys={<>Open Scene Sheet</>} action="Alt+Enter on the selection or the row menu; double-click Scene # edits the scene number" />
        <HelpRow keys={<>More menu</>} action="Copy table, Import / Export, Sort by scene number, Remove empty scenes…" />
        <HelpRow keys={<>Remove empty scenes…</>} action="Confirms first, then deletes scenes with no data across every field and custom category" />
        <HelpRow keys={<>Status bar</>} action="Filter state, hidden columns; legend: Row # = sheet position · Scene # = scene number" />
        <HelpRow keys={<>Copy table</>} action="More → Copy table or right-click Copy: current view columns with headers; menu states scope" />
        <HelpRow keys={<>Copy all data</>} action="Same rows with every data column, including personally hidden and width-hidden ones" />
      </HelpCard>

      <HelpCard title="Script — Cut Tool">
        <HelpRow keys={<><HelpKbd>✂</HelpKbd> Cut scenes</>} action="Turns on the razor; Esc exits. Split Manager… lists splits" />
        <HelpRow keys={<>Click</>} action="Split at the bar (new lettered scene goes to Boneyard)" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + Click</>} action="Open the cut dialog (custom number, heading, move-tags)" />
        <HelpRow keys={<>iPad</>} action="Drag the bar, then tap Cut (⋯ for the dialog)" />
        <HelpRow keys={<>Hover a cut</>} action="Merge the two scenes back (one undo step)" />
      </HelpCard>

      <HelpCard title="Script — View & Source">
        <HelpRow keys={<>Script menu</>} action="Update script…, format and scene count" />
        <HelpRow keys={<>View menu</>} action="Toggle Suggestions, Eighths ruler and Tags" />
      </HelpCard>

      <HelpCard title="Reports Designer">
        <HelpRow keys={<>Type <HelpKbd>@</HelpKbd></>} action="Insert an attribute at the caret" />
        <HelpRow keys={<>Click a tag</>} action="Select it — ⌫ deletes it, typing replaces it" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> / Delete</>} action="Remove the selected block or table column" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move the selected block up / down" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd></>} action="Duplicate the selected block" />
        <HelpRow keys={<>Named styles</>} action="Format the whole block; edit via Style → Edit styles…" />
        <HelpRow keys={<>Color “Default”</>} action="Clears the colour — prints black" />
        <HelpRow keys={<>Reported days</>} action="Reported Days collection with crew, cast, resources, breaks, departments and exceptions" />
        <HelpRow keys={<>Reported fields</>} action="Read captured or frozen report data only — never live schedule, crew, pay or private notes" />
        <HelpRow keys={<>Reported scope</>} action="Print dialog: Current selection uses saved scope; Date range uses latest confirmed per day" />
        <HelpRow keys={<>Summary</>} action="Sum / Count over reported days, child reported collections or a table’s displayed rows — insert into text, free-table cells and collection-table footers; preview matches print" />
      </HelpCard>

      <HelpCard title="Element Manager">
        <HelpRow keys={<>Add row</>} action="The grid’s trailing add row adds an element and focuses its Name — quick typing keeps selection when the row commits; there is no top Add button" />
        <HelpRow keys={<>Glide-only grid</>} action="The Classic table and view switch are gone; the full-height grid is the Element Manager (no row-number gutter)" />
        <HelpRow keys={<>Toolbar</>} action="Sort ▾ (local order), Copy ▾, View ▾, ⋯ (Links and Auto-ID)" />
        <HelpRow keys={<>Merging duplicates</>} action="Renaming onto an existing name asks first and lists affected scenes; resolve the prompt before continuing" />
        <HelpRow keys={<>Columns</>} action="Lock, Board ID, Name, Scenes, Work Days, Total Days, Start, Finish — Lock is a narrow toggle column immediately before Board ID" />
        <HelpRow keys={<>Board ID lock</>} action="Click the Lock column: Auto-ID skips that Board ID only; the rest of the row stays editable" />
        <HelpRow keys={<>View menu</>} action="Manage columns…, Column views, Display (Bigger/Smaller/Reset zoom, Smooth scroll); named built-ins Summary, Booking details (cast) and Day counts live under Column views and Presets" />
        <HelpRow keys={<>View lane on Name</>} action="Hover, select or focus a row to show the info lane beside its Name — click it or press Alt+Enter to open the Element View (read-only keeps it live on active rows)" />
        <HelpRow keys={<>Delete</>} action="Quiet trash in the leading actions lane (red only on hover); multi-row delete is one undo; read-only hides Delete" />
        <HelpRow keys={<>Soft keyboard off</>} action="Typing pauses; Lock, View and Delete lanes stay live (only true read-only disables them)" />
        <HelpRow keys={<>Search</>} action="Search focuses the exact record you click and switches category; every match flashes red then the selected row keeps its tint" />
        <HelpRow keys={<>Paste</>} action="Board ID clashes reject the whole paste and flash the cell; Board-ID-only pasted rows are kept" />
        <HelpRow keys={<>Type then Enter</>} action="Commits the single-key edit with its typed value, then moves down one row" />
        <HelpRow keys={<>Copy table</>} action="Toolbar Copy ▾: current view or all data columns with headers and quoted TSV; skips the Lock and Delete lanes" />
      </HelpCard>

      <HelpCard title="Crew Manager">
        <HelpRow keys={<>Toolbar</>} action="Add Member · Classic|Glide · Sort · Copy · View · ⋯ (Links and Import / Export). When space is tight, find Sort, Copy and View in ⋯." />
        <HelpRow keys={<>Filters</>} action="Sidebar search plus the All roles row are the filters — there is no top Filter or Info control; choosing a role filters the grid and keeps the scope when switching views" />
        <HelpRow keys={<>Remembered view</>} action="Crew reopens in the last view you used for this project on this device" />
        <HelpRow keys={<>Sort</>} action="Sort menus sort the table locally only (empty values last); they never rewrite project order" />
        <HelpRow keys={<>Role Categories</>} action="Element categories for the whole role — applies to everyone in that role" />
        <HelpRow keys={<>Pay columns</>} action="Glide starts contact-first (Name, Role, Phone, Email, Role Categories) and hides Rate, Per and Guarantee by default — turn them on in View → Manage columns…. Per is a single-select Hour, Day or Flat picker; invalid pay text reverts to the saved value" />
        <HelpRow keys={<>Cell dropdowns</>} action="Every dropdown-capable Glide column uses the one shared inline picker (same as Report to and Crew Role): click the cell or its chevron lane for the single anchored dropdown/list; typing, Enter and Escape still work — no custom popovers" />
        <HelpRow keys={<>Narrow screens</>} action="Toolbar keeps the sidebar toggle, Add and Classic|Glide visible and folds Sort, Copy and View into More; the sidebar opens as a drawer" />
        <HelpRow keys={<>Switching views</>} action="Pending edits commit first; a merge prompt blocks switching until resolved" />
        <HelpRow keys={<>Merging people</>} action="Same name in a role asks before merging contacts" />
        <HelpRow keys={<>Links</>} action="Open linked people, positions and elements from More → Links in both views" />
        <HelpRow keys={<>Trash</>} action="Restore deleted members from File → Trash" />
        <HelpRow keys={<>Copy table</>} action="Toolbar Copy ▾: current view or all data columns with headers, ready for spreadsheets" />
      </HelpCard>

      <HelpCard title="Locations Manager">
        <HelpRow keys={<>Toolbar</>} action="Add Location · Classic|Glide · Sort · Copy · View · ⋯ (Import / Export). When space is tight, find Sort, Copy and View in ⋯." />
        <HelpRow keys={<>Add Location</>} action="Opens the shared Location Picker with the active type preselected: type a production name, pick an address or drag the map pin. Cancel creates nothing" />
        <HelpRow keys={<>Filters</>} action="Sidebar search plus the All types row are the filters — no top Filter or Info control; choosing a type filters the grid and keeps the scope when switching views" />
        <HelpRow keys={<>Remembered view</>} action="Locations reopens in the last view you used for this project on this device" />
        <HelpRow keys={<>Address cell</>} action="Inline-editable text plus one map-pin action opening the shared Location Picker modal seeded from the row — address search, place, map pin and name all happen in that modal; no suggestions popover in the grid" />
        <HelpRow keys={<>Location name</>} action="Your own name wins; blank uses a suggestion from the place or address. Changing the address clears the old pin and place unless you tick Keep existing pin; an automatic name follows the new address" />
        <HelpRow keys={<>Clearing Name</>} action="Reverts to the suggested name — a saved location never loses its identity" />
        <HelpRow keys={<>Type cell</>} action="Uses the same shared single-select inline dropdown: choose an existing type or type a new one. Manage types in the sidebar's Types list" />
        <HelpRow keys={<>Notes</>} action="Glide shows a Notes column for location notes (searchable by filter)" />
        <HelpRow keys={<>CSV</>} action="More → Import / Export (Name, Type, Address, Contact, Phone, Email); a changed CSV address clears the old pin" />
        <HelpRow keys={<>Switching views</>} action="Pending edits commit first before the table swaps" />
        <HelpRow keys={<>View menu</>} action="Manage columns…, Column views, Show all, Reset order/widths, Display (zoom, Smooth scroll); layout is personal per grid on this device" />
        <HelpRow keys={<>Hidden columns</>} action="Hidden fields stay searchable by the filter; hide from a column header or Manage columns… and restore with Show all columns" />
        <HelpRow keys={<>Copy table</>} action="Toolbar Copy ▾: current view or all data columns with headers and scope" />
      </HelpCard>

      <HelpCard title="Day Manager">
        <HelpRow keys={<>Call field</>} action="Type 7:30, 730 or 7:30am — or -1h / +30m offsets" />
        <HelpRow keys={<>Settings</>} action="Edit Production Details, Call Times, Pay agreements and Overtime profiles." />
        <HelpRow keys={<>⋯ → Copy from day</>} action="Copy ticked sections into this day (one undo step). On desktop, use ⋯ → Pop out to open the day separately." />
        <HelpRow keys={<>Pop out / Print</>} action="Open in a window or print the call sheet" />
        <HelpRow keys={<>Embedded grids</>} action="Times, Precalls, Crew and Locations grids are embedded without a View bar or personal column layout" />
        <HelpRow keys={<>Expenses grid</>} action="Keeps personal columns and presets from its View bar" />
        <HelpRow keys={<>Copy table</>} action="Right-click Copy (or the View bar copy on Expenses): current view or all data columns with headers and scope" />
        <HelpRow keys={<>Daily Report</>} action="Preview today's plan, open its Draft or view a confirmed report; Call Sheet stays separate" />
        <HelpRow keys={<>Start report</>} action="Freeze today's plan as the Draft baseline (one undo step)" />
        <HelpRow keys={<>Actuals</>} action="Enter wrap and break on the Actual row. A department can override either, then a person can override their department. Clear to inherit again." />
        <HelpRow keys={<>Clock shortcuts</>} action="Try +30m, 18:00 − 15m or @Start + 10h in Wrap. Type @ to pick a time. The report records the resulting clock." />
        <HelpRow keys={<>Break duration</>} action="Enter 45m, 1h 15m or +10m. Choose No break for zero minutes or Missed for a missed meal." />
        <HelpRow keys={<>CWD</>} action="Continuous working day: a running meal stays on the clock. Additional unpaid breaks are still deducted." />
        <HelpRow keys={<>Elements</>} action="Expand Elements for planned calls, status, actual stages and release times." />
        <HelpRow keys={<>Cast actuals</>} action="Cast start is reported or captured Arrival; finish and break inherit from the day" />
        <HelpRow keys={<>Report options (…)</>} action="Open Payroll &amp; overtime, Turnaround, Pay agreements or Overtime profiles. Worked time and OT appear beside each person." />
        <HelpRow keys={<>Show costs</>} action="Adds rate, OT cost and total with sources; ordinary production prints omit money" />
        <HelpRow keys={<>Pay profiles</>} action="Crew and Cast defaults plus custom profiles: tiers, rounding, paid start, breaks" />
        <HelpRow keys={<>Agreements</>} action="Department and individual profiles plus optional personal hour / day / flat rate" />
        <HelpRow keys={<>Pay row</>} action="Pencil edits the day exception; chevron shows breakdown, rate source and issues" />
        <HelpRow keys={<>Day exception</>} action="Profile, rate or duplicate job for this report only; Clear returns to inherited" />
        <HelpRow keys={<>Duplicate job</>} action="When one person holds two roles today, pick Separate pay on the paying role and Covered on the other; Covered alone stays flagged" />
        <HelpRow keys={<>Capture pay</>} action="Older draft without a snapshot: capture current profiles and rates onto it" />
        <HelpRow keys={<>Paid start</>} action="Crew starts at slot call including precall; cast at Arrival unless reported" />
        <HelpRow keys={<>Missing facts</>} action="Missing rate, start, wrap or meal is flagged — never treated as zero or unpaid" />
        <HelpRow keys={<>Pay limits</>} action="Draft estimates only — confirm freezes a snapshot; never posts to Expenses; Budget untouched" />
        <HelpRow keys={<>Review</>} action="Check contradictions and missing information, acknowledge warnings, then confirm the report." />
        <HelpRow keys={<>Missing facts in Pay</>} action="Each person’s issue is written beside the row without hovering; Show costs stays opt-in; Missing is unresolved, never zero" />
        <HelpRow keys={<>Pay agreements</>} action="Empty state starts with Choose department or person; department profiles and personal rates remain future-capture defaults" />
        <HelpRow keys={<>Confirm report</>} action="Freeze actuals, terms and results as Confirmed; clears local undo history" />
        <HelpRow keys={<>Correct report</>} action="Confirmed report: enter a reason to open a correction draft; old revision stays official" />
        <HelpRow keys={<>Frozen revisions</>} action="Confirmed reports reprint frozen pay rows; later edits never recalculate them" />
        <HelpRow keys={<>OT memo</>} action="Cost Report memo: confirmed and draft estimates separate, never in totals or prints" />
        <HelpRow keys={<>Print menu</>} action="Daily Production Report (time only) or Payroll &amp; OT Review (money) prints one revision" />
        <HelpRow keys={<>Saved designs</>} action="Listed under Reports only when bound to this exact report revision" />
        <HelpRow keys={<>History</>} action="Search saved reports and earlier revisions; opens read-only" />
        <HelpRow keys={<>Plan changed</>} action="Review changes, then keep recorded values or start fresh; locked on confirmed reports" />
        <HelpRow keys={<>Regenerate</>} action="Open the comparison from Reports menu; locked on confirmed or correction drafts" />
        <HelpRow keys={<>No longer scheduled</>} action="Removed crew with recorded work stay listed on the report" />
        <HelpRow keys={<>Locked / Viewer</>} action="View only can inspect review, history and comparisons; not edit or confirm" />      </HelpCard>
    </>
  );
}
