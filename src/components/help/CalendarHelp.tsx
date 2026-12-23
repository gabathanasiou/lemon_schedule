/**
 * Calendar help modal content — internal section tabs: Strips, Events. Shared
 * by `CalendarHelpModal.tsx`.
 *
 * IMPORTANT: When adding new controls, shortcuts, or interactions to the
 * Calendar tab, update these cards to reflect them.
 */

import React from 'react';
import { HelpCard, HelpGeneralCard, HelpKbd, HelpRow } from './HelpShell';

export function CalendarStripsSections() {
  return (
    <>
      <HelpGeneralCard />

      <HelpCard title="Strips Navigation">
        <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd></>} action="Previous / next day cell (← at the edge enters the Boneyard)" />
        <HelpRow keys={<><HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move through ribbons; ↑ from the first selects the day header" />
        <HelpRow keys={<><HelpKbd>↓</HelpKbd> from last ribbon</>} action="Jump to the next production day’s header" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>↑</HelpKbd>/<HelpKbd>↓</HelpKbd></>} action="Extend or contract the selection" />
        <HelpRow keys={<><HelpKbd>↹</HelpKbd> Tab / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Tab</HelpKbd></>} action="Toggle between Calendar and Boneyard" />
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>A</HelpKbd></>} action="Select all Boneyard ribbons" />
        <HelpRow keys={<><HelpKbd>⎋</HelpKbd> Esc</>} action="Clear the selection" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>↑</HelpKbd> / <HelpKbd>↓</HelpKbd></>} action="Move ribbons across day cells; on a day header, swap days" />
        <HelpRow keys={<><HelpKbd>⌥</HelpKbd> + <HelpKbd>←</HelpKbd> / <HelpKbd>→</HelpKbd></>} action="Move ribbons to the adjacent day; on a day header, move the whole day" />
      </HelpCard>

      <HelpCard title="Cut, Paste & Open">
        <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>X</HelpKbd> / <HelpKbd>V</HelpKbd></>} action="Cut and paste ribbons (same clipboard as Schedule)" />
        <HelpRow keys={<><HelpKbd>⌫</HelpKbd> Delete / Backspace</>} action="Same as Schedule: to Boneyard, or back to the stripboard" />
        <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Open the scene in Breakdown, a note’s banner or the selected day’s events" />
        <HelpRow keys={<><HelpKbd>⇧</HelpKbd> + <HelpKbd>⏎</HelpKbd></>} action="Open the scene in a new window" />
      </HelpCard>

      <HelpCard title="Day Headers & Dragging">
        <HelpRow keys={<>Drag day header</>} action="Centre: swap days. Left / right edge: insert before / after" />
        <HelpRow keys={<>Double-click / Enter</>} action="Open that day’s events" />
        <HelpRow keys={<>Right-click day header</>} action="Day type, Open Day Manager, Add Events…, Manage Travel/Hold…, Clear Status" />
        <HelpRow keys={<>Red flag</>} action="Open that day’s Conflicts" />
        <HelpRow keys={<>“Double click to set up”</>} action="Edit Travel / Hold details" />
      </HelpCard>

      <HelpCard title="Toolbar">
        <HelpRow keys={<>Month arrows + Today</>} action="Previous / next month, or today’s week" />
        <HelpRow keys={<>Strips | Events</>} action="Switch calendars" />
        <HelpRow keys={<>Filter</>} action="Strips: Breaks &amp; Notes, Conflicts. Events: day and rule types" />
        <HelpRow keys={<>View</>} action="Display field and Expand Day Cells" />
        <HelpRow keys={<>Settings → Production Dates</>} action="Set the production window and weekly days off" />
        <HelpRow keys={<>Settings → Day Types</>} action="Manage custom day types and see which dates use each type" />
        <HelpRow keys={<>Calendar picker</>} action="Create, rename, duplicate or delete calendar versions" />
      </HelpCard>
    </>
  );
}

export function CalendarEventsSections() {
  return (
    <HelpCard title="Events View">
      <HelpRow keys={<><HelpKbd>←</HelpKbd> <HelpKbd>→</HelpKbd> <HelpKbd>↑</HelpKbd> <HelpKbd>↓</HelpKbd></>} action="Move across event cards; ⇧ extends; ⌘A selects all; Esc clears" />
      <HelpRow keys={<><HelpKbd>⏎</HelpKbd> Enter</>} action="Open that day’s events" />
      <HelpRow keys={<>Double-click a card</>} action="Single-element events open their editor; others open the day’s events" />
      <HelpRow keys={<>Right-click a rule card</>} action="Remove from this day" />
    </HelpCard>
  );
}
