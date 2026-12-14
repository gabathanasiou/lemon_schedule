/**
 * HelpModal — the Schedule tab's Help & Shortcuts modal: stripboard keys and
 * controls, plus the app-wide surfaces without their own help button.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * stripboard, update this modal to reflect them. Each section is a category;
 * add new rows as needed. Use Unicode symbols in `<HelpKbd>` for keys.
 */

import React from 'react';
import { HelpGeneralSection, HelpKbd, HelpModalShell, HelpRow, HelpSection } from './help/HelpShell';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export default function HelpModal({ open, onClose }: HelpModalProps) {
  return (
    <HelpModalShell open={open} onClose={onClose}>
      <HelpGeneralSection />

      <HelpSection title="Cell Editing (Edit mode)">
        <HelpRow keys={<>Edit toggle, then click a ribbon or field</>} action="Make that strip editable and open / focus the field" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Commit edit, stay on the cell" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Commit and jump to the same field in the next ribbon" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab</>} action="Next field in the strip; after the last field, the next ribbon" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Cancel edit, revert to the original value" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Commit and navigate the same field up / down" />
        <HelpRow keys={<>First keystroke</>} action="Duration and call time fields clear on type" />
      </HelpSection>

      <HelpSection title="Selection">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + Click</>} action="Toggle a ribbon in / out of the selection" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Click</>} action="Select the contiguous range from the last clicked ribbon" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + Click</>} action="Start a marquee selection from on top of a ribbon" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> hold</>} action="Add Mode: disables drag, turns click into a toggle, and starts a marquee from ribbons" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>A</HelpKbd></>} action="Select all ribbons in the current context (stripboard or Boneyard)" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Clear the selection" />
      </HelpSection>

      <HelpSection title="Navigation">
        <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd></>} action="Switch between the stripboard and the Boneyard sidebar (each pane remembers its selection and scroll)" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move through ribbons in the stripboard (including day breaks) or in the Boneyard" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>↑</HelpKbd>/<HelpKbd>↓</HelpKbd></>} action="Extend / contract the selection range" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Tab</HelpKbd></>} action="Toggle selection between Boneyard ↔ stripboard, restoring each pane's remembered place and scroll" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="With 1 ribbon selected: focus its duration / call-time cell" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="With 1 note / break selected: focus its inline text cell" />
      </HelpSection>

      <HelpSection title="Scheduling">
        <HelpRow keys={<><HelpKbd>0</HelpKbd>–<HelpKbd>9</HelpKbd></>} action="Quick-schedule: type a day's section number for the selected Boneyard ribbons" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Commit the digit buffer immediately" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move selected ribbon(s) up / down spatially — reorder within the day or cross into the adjacent production day (multi-selection moves as one block, one undo step)" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>←</HelpKbd> / <HelpKbd>→</HelpKbd></>} action="Move selected ribbon(s) across the stripboard ↔ Boneyard boundary: ⌥← unschedules at the matching position; ⌥→ schedules back into the remembered place" />
        <HelpRow keys={<>Day break + <HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move the day boundary through the stripboard (call time and day details travel with it; the pinned day break never moves and day breaks never enter the Boneyard)" />
      </HelpSection>

      <HelpSection title="Cut, Paste & Delete">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>X</HelpKbd></>} action="Cut selected ribbons to the buffer (sends them to the Boneyard with a marker)" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>V</HelpKbd></>} action="Paste items below the selected ribbon (1 selected)" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Stripboard: send the selection to the Boneyard. Boneyard: schedule it back onto the stripboard" />
      </HelpSection>

      <HelpSection title="Mouse & Context">
        <HelpRow keys={<>Double-click scene</>} action="Open the scene in Breakdown" />
        <HelpRow keys={<>Double-click note</>} action="Edit Banner (background and text colour, note text)" />
        <HelpRow keys={<>Right-click a day break</>} action="On the START OF header: open the Day Manager for that day (the first break also offers Set Production Dates). On the End of Day footer: open the Day Manager for the day above" />
      </HelpSection>

      <HelpSection title="Touch / iPad">
        <HelpRow keys={<>Press &amp; hold</>} action="Drag a ribbon: hold still (~200ms), then drag (drags the whole selection if the tapped ribbon is selected)" />
        <HelpRow keys={<><HelpKbd>⊞</HelpKbd> Select Mode</>} action="Top float: tap ribbons to toggle selection, drag empty space for a marquee, long-press for the context menu" />
        <HelpRow keys={<><HelpKbd>⌨</HelpKbd> Keyboard</>} action="Bottom float: toggle keyboard input on entity dropdowns and grid cells. Off = picker-only; amber = hardware keyboard detected" />
        <HelpRow keys={<>Long-press a selected ribbon</>} action="Drag the whole selected set to a new day" />
        <HelpRow keys={<>Drag sidebar / column edges</>} action="Resize the sidebar or the column dividers" />
      </HelpSection>

      <HelpSection title="Toolbar">
        <HelpRow keys={<>Day Breaks</>} action="Add day-break separators across all days (by duration or pages), or delete all" />
        <HelpRow keys={<>Banners</>} action="Add a NOTE / BREAK banner to every day at the top, middle or bottom; also delete all notes or breaks" />
      </HelpSection>

      <HelpSection title="Breakdown Grid (Glide)">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd> / <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Copy / cut / paste cells (paste fills the selection)" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Add a scene at the end of the grid" />
        <HelpRow keys={<>Right-click / tap row number</>} action="Row menu: Copy / Paste / Clear / Insert / Duplicate / Delete" />
      </HelpSection>

      <HelpSection title="Script — Cut tool">
        <HelpRow keys={<><HelpKbd>✂</HelpKbd> Cut menu</>} action="Breakdown toolbar (Script tab): choose Cut scenes to turn on the razor — a cut bar snaps to the nearest paragraph (Esc exits). Split Manager… lists split groups" />
        <HelpRow keys={<>Click</>} action="Split the scene at the cut bar (one undo step; the new lettered scene lands in the Boneyard)" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + Click</>} action="Open the cut dialog for a custom number / heading / move-tags" />
        <HelpRow keys={<>iPad: drag the bar</>} action="Move the break up / down, then tap Cut (⋯ for the cut dialog)" />
        <HelpRow keys={<>Hover a cut</>} action="Merge the two split scenes back together (one undo step)" />
      </HelpSection>

      <HelpSection title="Script — View & source">
        <HelpRow keys={<>Script menu</>} action="The screenplay name in the toolbar — Update script… and the format / scene count" />
        <HelpRow keys={<>View menu</>} action="Toggle Suggestions, the Eighths ruler and Tags" />
      </HelpSection>

      <HelpSection title="Reports Designer (text blocks)">
        <HelpRow keys={<>Type <HelpKbd>@</HelpKbd></>} action="Insert an attribute at the caret — type to filter, ↑/↓ to move, ⏎ to insert" />
        <HelpRow keys={<>Click a tag</>} action="Select it — ⌫ deletes it, typing replaces it" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> / Delete</>} action="Remove the selected block or table column" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move the selected block up / down" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>C</HelpKbd></>} action="Duplicate the selected block" />
        <HelpRow keys={<>Named styles</>} action="A style formats the whole block; Bold / Italic dim because they come from the style. Edit via Style → Edit styles…" />
        <HelpRow keys={<>Color “Default”</>} action="First swatch clears the colour — light in the editor, black on paper" />
      </HelpSection>

      <HelpSection title="Element Manager">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>N</HelpKbd></>} action="Add a new row" />
        <HelpRow keys={<>Merging duplicates</>} action="Renaming a row onto an existing name asks before merging — the confirmation lists the affected scenes" />
        <HelpRow keys={<>Day columns</>} action="Start Date, Finish Date and Total Days from the schedule, plus a column per day type (built-ins and custom types from Calendar → Day Types); scroll horizontally" />
      </HelpSection>

      <HelpSection title="Crew Manager">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>N</HelpKbd></>} action="Add a new member row" />
        <HelpRow keys={<>Merging people</>} action="Giving two members in a role the same name asks before merging their contact details into one" />
        <HelpRow keys={<>Deleted members go to Trash</>} action="Restore from File → Trash; a role is recreated automatically if it was deleted" />
      </HelpSection>

      <HelpSection title="Locations Manager & Glide">
        <HelpRow keys={<>Locations Manager</>} action="The Locations tab's type sidebar groups addresses. Each entry has a name, map pin (search + drag), contact details and nearest hospital / police links" />
        <HelpRow keys={<>Glide toggle</>} action="The toolbar's Glide button switches Locations / Crew between the manager and its spreadsheet view (and back via Manager)" />
        <HelpRow keys={<>Type cell</>} action="Autocomplete creates a new type as you type; manage types in the Locations Manager sidebar" />
        <HelpRow keys={<>CSV</>} action="Import / export Locations CSV from the Edit menu (headers: Name, Type, Address, Contact, Phone, Email)" />
      </HelpSection>

      <HelpSection title="Day Manager (Production → Days)">
        <HelpRow keys={<>Call field</>} action="Type an absolute time (7:30, 730, 7:30am) or a relative offset (-1h, +30m) — the resolved time shows beside it" />
        <HelpRow keys={<>Copy from day</>} action="Copy a source day's ticked sections (notes, locations, events) into this day — one undo step" />
        <HelpRow keys={<>Pop out / Print call sheet</>} action="Open the day in a separate window (desktop) or print it using the selected report design" />
      </HelpSection>

      <HelpSection title="Pop-out Windows">
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Double-click</>} action="Open a scene sheet in a new window (from stripboard, calendar or Glide)" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Right-click</>} action="Context menu shows “Open in New Window” instead of “Open Sheet”" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + Click sheet header</>} action="Open Schedule in a new window" />
        <HelpRow keys={<>Tab pop-out icon</>} action="Hover a tab name and click ⇗ to open the tab in its own window; click again to bring it back (desktop)" />
      </HelpSection>
    </HelpModalShell>
  );
}
