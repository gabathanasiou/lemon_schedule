/**
 * CalendarHelpModal — the Calendar tab's Help & Shortcuts modal (Strips and
 * Events views). Shared chrome/primitives live in `../help/HelpShell.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * Calendar tab, update this modal to reflect them.
 */

import React from 'react';
import { HelpGeneralSection, HelpKbd, HelpModalShell, HelpRow, HelpSection } from '../help/HelpShell';

interface CalendarHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function CalendarHelpModal({ open, onClose }: CalendarHelpModalProps) {
  return (
    <HelpModalShell open={open} onClose={onClose}>
      <HelpGeneralSection />

      <HelpSection title="Calendar — Strips view">
        <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd></>} action="Move selection to the previous / next day cell (empty days skipped). ← at the left edge moves into the Boneyard; → returns to the remembered place" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move through the ribbons of the day cell; ↑ from the first ribbon selects the day header; ↓ from the last ribbon jumps to the next production day's header (or the Boneyard when none below); ↑ from a header jumps to the ribbon above, ↓ returns to its first ribbon" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>↑</HelpKbd>/<HelpKbd>↓</HelpKbd></>} action="Extend / contract the selection within the day cell (or the Boneyard)" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Tab</HelpKbd></>} action="Toggle selection between Calendar and the Boneyard sidebar, restoring each side's remembered place and scroll" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>A</HelpKbd></>} action="Select all Boneyard ribbons" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Clear the selection" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move selected ribbon(s) up / down spatially, crossing into the adjacent day cell at the edge (or the Boneyard when none). With a day header selected, swaps it with the adjacent production day" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>←</HelpKbd> / <HelpKbd>→</HelpKbd></>} action="Move selected ribbon(s) to the adjacent day cell left / right, inserting at the matching position (⌥← at the left edge unschedules into the Boneyard; ⌥→ schedules back). With a day header selected, moves the whole production day — call times, details, status and events travel with it" />
      </HelpSection>

      <HelpSection title="Cut, paste & open">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>X</HelpKbd> / <HelpKbd>⌘</HelpKbd> + <HelpKbd>V</HelpKbd></>} action="Cut and paste ribbons — the same clipboard as the Schedule tab" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Calendar: send selected ribbons to the Boneyard. Boneyard: schedule them back onto the stripboard" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="With 1 ribbon selected: open the scene in Breakdown (⇧⏎ opens it in a new window) or edit a note's banner. With a day header selected: open that day's events" />
      </HelpSection>

      <HelpSection title="Day headers & dragging">
        <HelpRow keys={<>Drag day header</>} action="Drop on another day's centre to swap the two days' content and call times; drop on its left or right edge to insert before / after, pushing the other days — call times travel with each day" />
        <HelpRow keys={<>Double-click / Enter day header</>} action="Open that day's events (Events for that day)" />
        <HelpRow keys={<>Right-click day header</>} action="Set a day type (Hold, Travel, Day Off, custom…), Open Day Manager, Add Events…, Manage Travel/Hold…, Clear Status" />
        <HelpRow keys={<>Click the red flag</>} action="Open that day's Conflicts" />
        <HelpRow keys={<>“Double click to set up”</>} action="On a Travel / Hold day: double-click to edit its travel/hold details" />
      </HelpSection>

      <HelpSection title="Events view">
        <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd> <HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move across event cards and chips; ⇧ + arrows extends the range; ⌘A selects all; Esc clears" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="With 1 event selected: open that day's events" />
        <HelpRow keys={<>Double-click a card</>} action="A single-element event opens its editor; status, category and rule cards open that day's events" />
      </HelpSection>

      <HelpSection title="Toolbar">
        <HelpRow keys={<>Month arrows + Today</>} action="Jump to the previous / next month block, or today's week (clamped to the production range)" />
        <HelpRow keys={<>Strips | Events</>} action="Switch between the stripboard calendar and the events calendar" />
        <HelpRow keys={<>Filter</>} action="Strips: Breaks & Notes, Conflicts. Events: event day types and rule types" />
        <HelpRow keys={<>View</>} action="Display Field and Expand Day Cells (Strips)" />
        <HelpRow keys={<>Production Dates / Calendar picker</>} action="Set the production window; the Calendar picker manages calendar versions (new, rename, duplicate, delete). Day Types is its own sub-tab" />
      </HelpSection>
    </HelpModalShell>
  );
}
