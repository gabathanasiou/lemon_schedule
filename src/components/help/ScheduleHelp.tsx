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
        <HelpRow keys={<>Right-click row / <HelpKbd>⇧</HelpKbd>+F10</>} action="Menu: copy, paste, clear, insert, duplicate, delete, Open Scene Sheet" />
        <HelpRow keys={<>Contextual delete</>} action="Select rows, then toolbar Delete, More menu or row menu; touch: tap row marker" />
        <HelpRow keys={<>Column selection</>} action="Selecting whole columns never deletes or clears rows" />
        <HelpRow keys={<>Locked / Select</>} action="Add, insert, duplicate and Cmd+Enter are blocked; trailing add row hides" />
        <HelpRow keys={<>View menu</>} action="Columns and presets, Bigger/Smaller/Reset zoom, Smooth scroll, Wrap descriptions, Copy table" />
        <HelpRow keys={<>All columns</>} action="Live built-in view: every scene and category field, new customs included" />
        <HelpRow keys={<>Presets</>} action="Essential, Cast, Art Department, Wardrobe, Locations; personal presets stay on this device" />
        <HelpRow keys={<>Preset names</>} action="Built-in names are reserved; a clashing personal preset becomes “Name (personal)”" />
        <HelpRow keys={<>Hidden fields</>} action="Search hidden fields inside Manage columns… and Reveal; hidden columns stay searchable by filter" />
        <HelpRow keys={<>Wrap descriptions</>} action="Wraps long Description cells and grows row heights (saved on this device)" />
        <HelpRow keys={<>Row # vs Scene #</>} action="Row # is sheet position; Scene # is the scene number — titles and copy use Scene #" />
        <HelpRow keys={<>Scene details lane</>} action="Click the info lane in Scene # or press Alt+Enter to open scene details" />
        <HelpRow keys={<>More menu</>} action="Info totals, open/insert/duplicate/delete, Sort by #, Clean Empty, CSV import/export" />
        <HelpRow keys={<>Clean Empty</>} action="Confirms first, then deletes scenes with no data across every field and custom category" />
        <HelpRow keys={<>Status bar</>} action="Filter state, hidden columns; legend: Row # = sheet position · Scene # = scene number" />
        <HelpRow keys={<>Copy table</>} action="View or right-click Copy: current view columns with headers; menu states scope" />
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
      </HelpCard>

      <HelpCard title="Element Manager">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>N</HelpKbd></>} action="Add a row" />
        <HelpRow keys={<>Classic / Glide</>} action="Toolbar switch between the Classic table (default) and the full-height Glide grid over the same rows; remembered per user and project on this device" />
        <HelpRow keys={<>Merging duplicates</>} action="Renaming onto an existing name asks first and lists affected scenes; resolve the prompt before switching views" />
        <HelpRow keys={<>Day columns</>} action="Dates, occurrences and one column per day type; in Glide they are calculated and read-only" />
        <HelpRow keys={<>Board ID lock</>} action="Padlock on a Board ID (classic button, or the Glide cell’s lock lane / Alt+Enter) keeps Auto-ID from renumbering it" />
        <HelpRow keys={<>Glide columns</>} action="Board ID, Name, Occ, dates and work days show by default; cast booking details, Total Days and other day counts via View → Manage columns… / Show all" />
        <HelpRow keys={<>Glide View / Delete</>} action="Actions column: info opens the Element View, trash deletes (multi-row delete is one undo; View only read-only)" />
        <HelpRow keys={<>Soft keyboard off</>} action="Typing pauses; lock, View and Delete lanes stay live (only true read-only disables them)" />
        <HelpRow keys={<>Cast details</>} action="Classic: Details button. Glide: reveal Booking details columns in the View menu (layouts and Details toggle are saved separately)" />
        <HelpRow keys={<>Search</>} action="Search jumps to the element, switches category, selects it in Classic and Glide and flashes matches" />
        <HelpRow keys={<>Paste</>} action="Board ID clashes reject the whole paste and flash the cell; Board-ID-only pasted rows are kept" />
        <HelpRow keys={<>Type then Enter</>} action="Commits the single-key edit with its typed value, then moves down one row" />
        <HelpRow keys={<>Copy table</>} action="Both views: current view or all data columns (cast details in all data) with headers and quoted TSV; Glide follows its column order and visibility" />
      </HelpCard>

      <HelpCard title="Crew Manager">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>N</HelpKbd></>} action="Add a member" />
        <HelpRow keys={<>Classic / Glide</>} action="Toolbar switch between the Classic table (default) and the Glide grid over the same members" />
        <HelpRow keys={<>Remembered view</>} action="Crew reopens in the last view you used for this project on this device" />
        <HelpRow keys={<>Sidebar & search</>} action="Roles and search work in both views; clicking a role in Glide jumps to its first member" />
        <HelpRow keys={<>Switching views</>} action="Pending edits commit first; a merge prompt blocks switching until resolved" />
        <HelpRow keys={<>Merging people</>} action="Same name in a role asks before merging contacts" />
        <HelpRow keys={<>Links</>} action="Open linked people, positions and elements from the toolbar in both views" />
        <HelpRow keys={<>Trash</>} action="Restore deleted members from File → Trash" />
        <HelpRow keys={<>Copy table</>} action="Both views: current view or all data columns with headers, ready for spreadsheets" />
      </HelpCard>

      <HelpCard title="Locations Manager">
        <HelpRow keys={<>Classic / Glide</>} action="Toolbar switch between the Classic table (default) and the Glide grid over the same locations" />
        <HelpRow keys={<>Remembered view</>} action="Locations reopens in the last view you used for this project on this device" />
        <HelpRow keys={<>Sidebar & search</>} action="Types and search work in both views; clicking a type in Glide jumps to its first location" />
        <HelpRow keys={<>Switching views</>} action="Pending edits commit first before the table swaps" />
        <HelpRow keys={<>Type cell</>} action="Autocomplete creates new types; manage them in the sidebar's Types list" />
        <HelpRow keys={<>CSV</>} action="Import / export from Edit (Name, Type, Address, Contact, Phone, Email)" />
        <HelpRow keys={<>View menu</>} action="Manage columns…, Show all, personal presets and Reset order/widths; layout is personal per grid on this device" />
        <HelpRow keys={<>Hidden columns</>} action="Hidden fields stay searchable by the filter; reveal from Manage columns… search (Reveal hidden matches)" />
        <HelpRow keys={<>Copy table</>} action="View menu or Copy ▾: current view or all data columns with headers and scope" />
      </HelpCard>

      <HelpCard title="Day Manager">
        <HelpRow keys={<>Call field</>} action="Type 7:30, 730 or 7:30am — or -1h / +30m offsets" />
        <HelpRow keys={<>Copy from day</>} action="Copy ticked sections into this day (one undo step)" />
        <HelpRow keys={<>Pop out / Print</>} action="Open in a window or print the call sheet" />
        <HelpRow keys={<>Grid View bar</>} action="Times, Precalls, Crew, Locations, Overtime, Expenses and Call Sheet grids each keep personal columns/presets" />
        <HelpRow keys={<>Copy table</>} action="Grid View bar or right-click Copy: current view or all data columns with headers and scope" />
        <HelpRow keys={<>Daily Report</>} action="Preview today's plan or open its Draft; Call Sheet stays separate" />
        <HelpRow keys={<>Start report</>} action="Freeze today's plan as the Draft baseline (one undo step)" />
        <HelpRow keys={<>Actuals</>} action="Edit day and crew times; clear an exception to inherit again" />
        <HelpRow keys={<>History</>} action="Search saved reports and earlier revisions; opens read-only" />
        <HelpRow keys={<>Plan changed</>} action="Review changes, then keep recorded values or start fresh" />
        <HelpRow keys={<>Regenerate</>} action="Open the same comparison from the Reports menu at any time" />
        <HelpRow keys={<>No longer scheduled</>} action="Removed crew with recorded work stay listed on the report" />
        <HelpRow keys={<>Locked / Viewer</>} action="View only can inspect preview, history and comparisons; not edit" />
      </HelpCard>
    </>
  );
}
