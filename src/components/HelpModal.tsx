/**
 * HelpModal - displays all keyboard shortcuts and controls for the schedule stripboard.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the stripboard,
 * update this modal to reflect them. Each section is a category; add new rows as needed.
 * Use Unicode symbols in `<Kbd>` elements for keyboard keys.
 */

import React from 'react';
import { IS_COARSE } from '../lib/device';

const HM_KBD = IS_COARSE ? 'inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-xs font-medium text-[color:var(--ui-input-text)] font-sans' : 'inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-[10px] font-medium text-[color:var(--ui-input-text)] font-sans';
const HM_SECTION_TITLE = IS_COARSE ? 'text-xs' : 'text-[10px]';
const HM_TABLE_CELL = IS_COARSE ? 'text-sm py-2' : 'text-xs py-1.5';
const HM_CONTENT = IS_COARSE ? 'px-7 py-5 space-y-6' : 'px-6 py-4 space-y-5';

import Modal from './Modal';
import { ModalFooter } from './Modal';
import ModalFooterButton from './ModalFooterButton';

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className={HM_KBD}>
    {children}
  </kbd>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <h3 className={`${HM_SECTION_TITLE} font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider border-b border-[color:var(--ui-border)] pb-1.5 mb-2`}>{title}</h3>
    <table className={`w-full ${IS_COARSE ? 'text-sm' : 'text-xs'}`}>
      <tbody>{children}</tbody>
    </table>
  </div>
);

const Row: React.FC<{ keys: React.ReactNode; action: string }> = ({ keys, action }) => (
  <tr className="border-b border-[color:var(--ui-border)] last:border-b-0">
    <td className={`${HM_TABLE_CELL} pr-3 text-[color:var(--ui-text)] whitespace-nowrap align-top w-[130px]`}>{keys}</td>
    <td className={`${HM_TABLE_CELL} text-[color:var(--ui-text-muted)]`}>{action}</td>
  </tr>
);

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export default function HelpModal({ open, onClose }: HelpModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="Stripboard Controls" width="max-w-xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className={`${HM_CONTENT} overflow-y-auto max-h-[65vh]`}>
        <Section title="App Navigation">
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>[</Kbd> / browser back</>} action="Back to the previous tab / sub-tab (browser forward / ⌘] goes the other way). The Day Manager and the Call Sheet editor are separate steps" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>1</Kbd>…<Kbd>7</Kbd></>} action="Jump to a header tab (Breakdown → Reports, left to right)" />
        </Section>

        <Section title="Cell Editing (Edit mode)">
          <Row keys={<>Click a field</>} action="Make that strip editable and open/focus the field (one tap — hover shows which fields are editable)" />
          <Row keys={<><Kbd>⏎</Kbd> Enter</>} action="Commit edit, stay on cell" />
          <Row keys={<><Kbd>⇧</Kbd> + <Kbd>⏎</Kbd></>} action="Commit & jump to same field in next ribbon (selects ribbon)" />
          <Row keys={<><Kbd>⎋</Kbd> Esc</>} action="Cancel edit, revert to original value" />
          <Row keys={<><Kbd>↑</Kbd> <Kbd>↓</Kbd></>} action="Commit & navigate same field up/down (selects ribbon)" />
          <Row keys={<>First keystroke</>} action="Auto-clears duration/call time field on type (clear-on-type)" />
          <Row keys={<>Double-click</>} action="Enter edit mode on note/break text cells" />
        </Section>

        <Section title="Selection">
          <Row keys={<>Click</>} action="Select a single ribbon" />
          <Row keys={<><Kbd>⌘</Kbd> + Click</>} action="Toggle ribbon in/out of multi-selection" />
          <Row keys={<><Kbd>⇧</Kbd> + Click</>} action="Select contiguous range from last clicked ribbon" />
          <Row keys={<>Click + drag</>} action="Marquee select multiple ribbons (empty space)" />
          <Row keys={<><Kbd>⌥</Kbd> + Click</>} action="Start marquee selection from on top of a ribbon" />
          <Row keys={<><Kbd>⌘</Kbd> hold</>} action="Add Mode: disable drag, enable marquee from ribbons, click toggles" />
          <Row keys={<><Kbd>⎋</Kbd> Esc</>} action="Clear all ribbon selections" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>A</Kbd></>} action="Select all ribbons in current context (stripboard or boneyard)" />
        </Section>

        <Section title="Navigation">
          <Row keys={<><Kbd>←</Kbd> <Kbd>→</Kbd></>} action="Switch between the stripboard and the Boneyard sidebar (each pane remembers its selected ribbon, range and scroll position)" />
          <Row keys={<><Kbd>↑</Kbd> <Kbd>↓</Kbd></>} action="Move selection up / down through all ribbons (including day breaks) in the stripboard; in the Boneyard, move through the boneyard" />
          <Row keys={<><Kbd>⇧</Kbd> + <Kbd>↑</Kbd>/<Kbd>↓</Kbd></>} action="Extend / contract selection range within the stripboard or boneyard" />
          <Row keys={<><Kbd>↹</Kbd> Tab / <Kbd>⇧</Kbd> + <Kbd>Tab</Kbd></>} action="Toggle selection between boneyard sidebar ↔ stripboard, restoring each pane's remembered selection and scroll" />
          <Row keys={<><Kbd>⏎</Kbd> Enter</>} action="With 1 ribbon selected: focus duration / call time cell" />
          <Row keys={<><Kbd>⇧</Kbd> + <Kbd>⏎</Kbd></>} action="With 1 note/break selected: focus inline text cell editor" />
        </Section>

        <Section title="Scheduling">
          <Row keys={<><Kbd>0</Kbd> - <Kbd>9</Kbd></>} action="Quick-schedule: type section number for selected boneyard ribbons" />
          <Row keys={<><Kbd>⏎</Kbd> Enter</>} action="Commit digit buffer immediately (during quick-schedule)" />
          <Row keys={<>Drag & drop</>} action="Move ribbons between days or reorder within a day" />
          <Row keys={<><Kbd>⌥</Kbd> + <Kbd>↑</Kbd> / <Kbd>↓</Kbd></>} action="Move the selected ribbon(s) up / down spatially without dragging: reorder within the day/boneyard, crossing into the adjacent production day at a day boundary (multi-selection moves as one block; one undo step; target announced)" />
          <Row keys={<><Kbd>⌥</Kbd> + <Kbd>←</Kbd> / <Kbd>→</Kbd></>} action="Move the selected ribbon(s) across the stripboard ↔ Boneyard boundary: ⌥← unschedules into the boneyard at the matching vertical position; ⌥→ schedules back into the remembered stripboard day/position" />
          <Row keys={<>Day breaks + <Kbd>⌥</Kbd> + <Kbd>↑</Kbd> / <Kbd>↓</Kbd></>} action="A non-pinned day break row is selected with ↑/↓ like other rows; ⌥↑/⌥↓ moves that day boundary through the stripboard visual row order (call time and day details travel with it; sections recompute). The pinned day break never moves and day breaks never move into the boneyard" />
        </Section>

        <Section title="Cut, Paste & Delete">
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>X</Kbd></>} action="Cut selected ribbons to clipboard (send to boneyard with marker)" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>V</Kbd></>} action="Paste clipboard items below selected ribbon (1 ribbon selected)" />
          <Row keys={<><Kbd>⌫</Kbd> Del / <Kbd>⌫</Kbd></>} action="Send to Boneyard (move selected ribbons to boneyard)" />
        </Section>

        <Section title="Breakdown Grid (Glide)">
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>C</Kbd></>} action="Copy selected cells / row / column" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>X</Kbd></>} action="Cut selected cells (copies + clears)" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>V</Kbd></>} action="Paste clipboard contents at the selected cell" />
          <Row keys={<>Right-click / Tap row number</>} action="Context menu: Copy / Cut / Paste / Clear / Insert / Duplicate / Delete" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>⏎</Kbd></>} action="Add a scene at the end of the grid" />
        </Section>

        <Section title="Script — Cut tool">
          <Row keys={<><Kbd>✂</Kbd> Cut menu</>} action="Breakdown toolbar (Script tab): choose Cut scenes to turn on the razor — the pointer becomes scissors and a cut bar snaps to the nearest paragraph (Esc exits). Split Manager… lists split groups" />
          <Row keys={<>Click</>} action="Split the scene at the cut bar (one undo step; the new lettered scene lands in the boneyard)" />
          <Row keys={<><Kbd>⌥</Kbd> + Click</>} action="Open the cut dialog for a custom number / heading / move-tags" />
          <Row keys={<>iPad: drag the bar</>} action="Move the break up/down, then tap Cut (⋯ for the cut dialog)" />
          <Row keys={<>Hover a cut</>} action="Merge the two split scenes back together (one undo step)" />
        </Section>

        <Section title="Script — View & source">
          <Row keys={<>Script menu</>} action="The screenplay name in the toolbar — click for Update script… and the format/scene count" />
          <Row keys={<>View menu</>} action="Toggle Suggestions (wavy hints), the Eighths ruler, and Tags (all highlights)" />
        </Section>

        <Section title="Reports Designer (text blocks)">
          <Row keys={<>Type <Kbd>@</Kbd></>} action="Insert an attribute at the caret — opens the attribute picker (type to filter, ↑/↓ to move, ⏎ to insert)" />
          <Row keys={<>Click a tag</>} action="Select it — ⌫ deletes it, typing replaces it, Bold/Italic apply to it" />
          <Row keys={<>Tag colors</>} action="Each attribute group has its own color (Scene Info, Shooting, Document, …)" />
          <Row keys={<>Named styles</>} action="A style (Heading 1, Body, …) formats the whole block. Bold/Italic then show dimmed — they come from the style, so the rest of the toolbar (Underline, Strikethrough, Color, Link) does the per-word work. Edit or restyle via Style → Edit styles…" />
          <Row keys={<>Color “Default”</>} action="First color swatch clears the color — text shows light in the editor and prints black on paper" />
        </Section>

        <Section title="Touch / iPad">
          <Row keys={<>Swipe</>} action="Scroll - swipe on ribbons, gaps, margins, or day headers" />
          <Row keys={<>Press & hold</>} action="Drag a ribbon - hold still (~200ms) then drag. Drags full multi-selection if tapped item is selected" />
          <Row keys={<>Tap</>} action="Select a single ribbon (deselects any others)" />
          <Row keys={<><Kbd>⊞</Kbd> Select Mode</>} action="Top float bottom-right: tap to enable. Tap ribbons to toggle selection. Drag empty space to marquee. Long-press for context menu" />
          <Row keys={<><Kbd>⌨</Kbd> Keyboard</>} action="Bottom float bottom-right: tap to toggle keyboard input on entity dropdowns and grid cells. Off = picker-only (no soft keyboard popup). Amber = hardware keyboard detected (toggle has no effect)" />
          <Row keys={<>Exit Select Mode</>} action="Long-press any selected ribbon to drag the whole set to a new day" />
          <Row keys={<>Drag edge</>} action="Resize sidebar by dragging the right edge" />
          <Row keys={<>Drag ▸◂</>} action="Resize columns by dragging the divider between any two column headers" />
        </Section>

        <Section title="Calendar">
          <Row keys={<>Scroll</>} action="Vertical scroll shows the whole production; each month is its own block" />
          <Row keys={<>« › ‹ »</>} action="Jump to first / last day, or previous / next month block" />
          <Row keys={<>Today</>} action="Jump to today's week (clamped to the production range)" />
          <Row keys={<>Drag day header</>} action="Swap two days' content and call times: drop on the center of another day. Drop on a day's left or right edge to insert your day before/after it, pushing the other days (call times travel with each day)" />
          <Row keys={<>Drag to bottom bar</>} action="Drop a dragged day on the 'insert at end' bar to append it as the last day" />
          <Row keys={<>Right-click day header</>} action="Mark day as Hold / Travel / Day Off (non-shoot date)" />
          <Row keys={<>Right-click ribbon</>} action="Cut / Paste / Duplicate / Delete / Send to Boneyard (mirrors Schedule tab, no Day Break)" />
          <Row keys={<><Kbd>↑</Kbd> <Kbd>↓</Kbd></>} action="Move selection through the ribbons of the same day cell; ↑ from the first ribbon selects that day's header (↑ again from the header jumps to the last ribbon in the day cell visually above, or announces when none); ↓ from the header returns to its first ribbon; ↓ from the last ribbon crosses to the visually adjacent day cell below (skipping empty cells, or the Boneyard if none); in the Boneyard sidebar, move through the boneyard" />
          <Row keys={<><Kbd>⇧</Kbd> + <Kbd>↑</Kbd>/<Kbd>↓</Kbd></>} action="Extend / contract a contiguous selection range within the same calendar day cell (or within the boneyard)" />
          <Row keys={<><Kbd>←</Kbd> <Kbd>→</Kbd></>} action="Move selection to the visually previous / next day cell (empty days skipped; row position clamped). At the calendar's left edge ← moves selection into the Boneyard sidebar; → from the boneyard returns to the remembered calendar place. With a day header selected, ←/→ move between production day headers" />
          <Row keys={<><Kbd>Tab</Kbd> / <Kbd>⇧</Kbd> + <Kbd>Tab</Kbd></>} action="Switch selection between the Calendar day cells/day header and the Boneyard sidebar when a ribbon or day header is selected, restoring each pane's remembered selection, day header and scroll position (normal Tab is untouched while typing, in a control, menu or dialog)" />
          <Row keys={<>Click / tap day header</>} action="Select that day header with the project's selection colours (drag to move the day; double-click or Enter opens Day Events on the Events section). Click the red violation flag to open Day Events directly on the Conflicts section" />
          <Row keys={<><Kbd>⌥</Kbd> + <Kbd>↑</Kbd> / <Kbd>↓</Kbd></>} action="Move the selected ribbon(s) spatially up / down: reorder within the day cell or boneyard, crossing into the visually adjacent day cell above/below at the edge (or the boneyard when none; one undo step; announced). With a day header selected, swaps it with the visually adjacent production day below/above" />
          <Row keys={<><Kbd>⌥</Kbd> + <Kbd>←</Kbd> / <Kbd>→</Kbd></>} action="Move the selected ribbon(s) to the visually adjacent day cell left/right, inserting at the matching vertical position (⌥← at the left edge unschedules into the Boneyard; ⌥→ from the boneyard schedules into the remembered day cell/position). With a day header selected, moves the whole production day one position earlier/later, carrying its call times, day details and day status/events (one undo step; announced)" />
        </Section>

        <Section title="Boneyard Sidebar">
          <Row keys={<>+ NOTE / + BREAK</>} action="Create new note or break ribbons in Boneyard" />
          <Row keys={<>Sort dropdown</>} action="Sort by Scene #, Script Day, Page Count, Duration, INT/EXT, Day/Night, or any category" />
          <Row keys={<>Collapse</>} action="Collapse sidebar to save space (persisted)" />
          <Row keys={<>Resize edge</>} action="Drag right edge to resize sidebar (200px - 600px)" />
          <Row keys={<><Kbd>↑</Kbd> <Kbd>↓</Kbd></>} action="Move selection up / down through boneyard ribbons (Schedule + Calendar)" />
          <Row keys={<><Kbd>⇧</Kbd> + <Kbd>↑</Kbd>/<Kbd>↓</Kbd></>} action="Extend / contract boneyard selection range (Schedule + Calendar)" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>A</Kbd></>} action="Select all boneyard ribbons (Schedule + Calendar)" />
        </Section>

        <Section title="Mouse">
          <Row keys={<>Double-click note</>} action="Open banner color editor (Edit Banner)" />
          <Row keys={<>Double-click scene</>} action="Open scene in Breakdown tab" />
          <Row keys={<><Kbd>⇧</Kbd> + Double-click scene</>} action="Open scene sheet in a new window" />
          <Row keys={<>Click day header</>} action="Select the day header (drag to move the day; double-click or Enter opens Day Events)" />
          <Row keys={<>Click empty space</>} action="Deselect all rows" />
          <Row keys={<>Trash on day header</>} action="Send all ribbons from that day to boneyard" />
        </Section>

        <Section title="Accessibility & compact targets">
          <Row keys={<>Shortcuts in controls</>} action="Tab, Enter, Delete and Alt+Arrow shortcuts stay inside editable fields, buttons, menus and dialogs — they never move or select ribbons behind a modal" />
          <Row keys={<>Compact target spacing</>} action="Ribbons, calendar cards and small day-header icons keep their compact density as a deliberate WCAG 2.5.8 target-size spacing exception; every action also has a named keyboard equivalent" />
        </Section>

        <Section title="Toolbar">
          <Row keys={<>Day Breaks</>} action="Add day break separators across all days (by duration or pages), or delete all" />
          <Row keys={<>Banners</>} action="Add a NOTE/BREAK banner (custom label + duration) to every day at the top, middle, or bottom; middle can split by ribbons, duration, or pages. Also delete all notes or breaks" />
        </Section>

        <Section title="Context Menu (Right-click)">
          <Row keys={<>Right-click</>} action="Open context menu on a ribbon" />
          <Row keys={<>Add Note / Break / Day Break</>} action="Insert a note, break, or day break ribbon below the target" />
          <Row keys={<>Duplicate</>} action="Clone scene (lettered suffix), note, or break" />
          <Row keys={<>Cut to Buffer</>} action="Cut selected ribbons to clipboard" />
          <Row keys={<>Paste Below</>} action="Paste clipboard ribbons below" />
          <Row keys={<>Change Color</>} action="Edit banner background & text color (notes only)" />
          <Row keys={<>Open Sheet</>} action="Open scene in Breakdown tab (scenes only)" />
          <Row keys={<><Kbd>⇧</Kbd> + Right-click → Open in New Window</>} action="Open scene sheet in a new window (scenes only)" />
          <Row keys={<>Send to Boneyard</>} action="Move the ribbon back to the boneyard" />
          <Row keys={<>On a day break — START OF header</>} action="Open the Day Manager for the day below («START OF DAY N»); the first break's header also opens Set Production Dates" />
          <Row keys={<>On a day break — End of Day footer</>} action="Open the Day Manager for the day above («End of Day N»)" />
          <Row keys={<>Delete</>} action="Permanently delete the ribbon" />
        </Section>

        <Section title="Element Manager">
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>⇧</Kbd> + <Kbd>N</Kbd></>} action="Add a new row" />
          <Row keys={<>Type, then leave the field</>} action="Every edit saves when you finish it — Enter, Tab or clicking away. Nothing to save and no Save button" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>Z</Kbd> / <Kbd>⌘</Kbd> + <Kbd>⇧</Kbd> + <Kbd>Z</Kbd></>} action="Undo / redo the last committed edit (rename, add, delete, Auto-ID) — same as the top Undo/Redo buttons" />
          <Row keys={<>Merging duplicates</>} action="Renaming a row onto an existing name asks before merging — the confirmation lists the affected scenes" />
          <Row keys={<>Day columns</>} action="Start Date, Finish Date and Total Days from the schedule, plus a column per day type — built-ins (Work, Hold, Travel, Day Off) and every custom type from the Calendar's Day Types tab; scroll the table horizontally to see them all" />
        </Section>

        <Section title="Crew Manager">
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>⇧</Kbd> + <Kbd>N</Kbd></>} action="Add a new member row" />
          <Row keys={<>Type, then leave the field</>} action="Every edit saves when you finish it — Enter, Tab or clicking away" />
          <Row keys={<><Kbd>⌘</Kbd> + <Kbd>Z</Kbd> / <Kbd>⌘</Kbd> + <Kbd>⇧</Kbd> + <Kbd>Z</Kbd></>} action="Undo / redo the last committed edit — same as the top Undo/Redo buttons" />
          <Row keys={<>Merging people</>} action="Giving two members in a role the same name asks before merging their contact details into one" />
          <Row keys={<>Deleted members go to Trash</>} action="Restore from the File menu's Trash; a role is recreated automatically if it was deleted" />
        </Section>

        <Section title="Locations Manager & Glide">
          <Row keys={<>Locations Manager</>} action="Type sidebar groups addresses. Each entry has a name, map pin (search + drag the pin), contact details and nearest hospital/police links" />
          <Row keys={<>Glide toggle</>} action="The toolbar's Glide button switches the Locations/Crew sub-tab to its spreadsheet view (and back via Manager)" />
          <Row keys={<>Type cell</>} action="Autocomplete creates a new type as you type; types are managed in the Locations Manager sidebar" />
          <Row keys={<>CSV</>} action="Import / Export Locations CSV from the Edit menu (headers: Name, Type, Address, Contact, Phone, Email)" />
        </Section>

        <Section title="Day Manager (Production → Days)">
          <Row keys={<><Kbd>↑</Kbd> <Kbd>↓</Kbd></>} action="Move through the day list" />
          <Row keys={<>Call field</>} action="Type an absolute time (7:30, 730, 7:30am) or a relative offset (-1h, +30m) — the resolved time shows beside it" />
          <Row keys={<>Copy from day</>} action="Copy a source day's ticked sections (notes, locations, events) into this day — one undo step" />
          <Row keys={<>Pop out</>} action="Open this day in a separate window (desktop)" />
          <Row keys={<>Print call sheet</>} action="Print the day's call sheet using the selected report design" />
          <Row keys={<>Right-click a day</>} action="Calendar day menu → Open Day Manager (or right-click a stripboard day break)" />
        </Section>

        <Section title="Pop-out Windows">
          <Row keys={<><Kbd>⇧</Kbd> + Double-click</>} action="Open scene sheet in a new window (from stripboard, calendar, or Glide grid)" />
          <Row keys={<><Kbd>⇧</Kbd> + Right-click</>} action={'Context menu shows "Open in New Window" instead of "Open Sheet"'} />
          <Row keys={<><Kbd>⇧</Kbd> + Click</>} action="Click sheet header banner to open Schedule in a new window" />
          <Row keys={<>Tab pop-out icon</>} action="Hover tab name and click <Kbd>⇗</Kbd> to open tab in a separate window. Click again to bring back." />
        </Section>

        <div className="text-[10px] text-[color:var(--ui-text-faint)] pt-2 border-t border-[color:var(--ui-border)]">
          <Kbd>⌘</Kbd> = Command (Mac) / Ctrl (Win) · <Kbd>⌥</Kbd> = Option (Mac) / Alt (Win) · <Kbd>⇧</Kbd> = Shift
        </div>
      </div>
    </Modal>
  );
}