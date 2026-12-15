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
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy, cut, paste cells" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a scene at the end" />
        <HelpRow keys={<>Right-click row number</>} action="Copy, Paste, Clear, Insert, Duplicate, Delete" />
        <HelpRow keys={<>View menu</>} action="Manage columns… (show/hide, order, freeze, presets, Show all, hidden count); hidden columns stay searchable by the filter" />
        <HelpRow keys={<>Hidden fields</>} action="Search hidden fields inside Manage columns… and Reveal; column layouts/presets are personal per grid on this device" />
        <HelpRow keys={<>Copy table</>} action="View or right-click Copy: current view columns with headers; menu states row and filter scope" />
        <HelpRow keys={<>Copy all data</>} action="Same rows with every data column, including personally hidden ones; pastes into spreadsheets" />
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
        <HelpRow keys={<>Merging duplicates</>} action="Renaming onto an existing name asks first and lists affected scenes" />
        <HelpRow keys={<>Day columns</>} action="Dates, total days and one column per day type" />
        <HelpRow keys={<>Copy table</>} action="Toolbar Copy ▾: current view or all data columns (cast Details included) with headers" />
      </HelpCard>

      <HelpCard title="Crew Manager">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>N</HelpKbd></>} action="Add a member" />
        <HelpRow keys={<>Merging people</>} action="Same name in a role asks before merging contacts" />
        <HelpRow keys={<>Trash</>} action="Restore deleted members from File → Trash" />
        <HelpRow keys={<>Copy table</>} action="Toolbar Copy ▾: current view or all data columns with headers, ready for spreadsheets" />
      </HelpCard>

      <HelpCard title="Locations & Glide">
        <HelpRow keys={<>Glide toggle</>} action="Switch Locations / Crew between manager and spreadsheet" />
        <HelpRow keys={<>Type cell</>} action="Autocomplete creates new types; manage them in the manager sidebar" />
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
      </HelpCard>
    </>
  );
}
