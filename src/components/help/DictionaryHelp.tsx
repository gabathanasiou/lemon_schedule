/**
 * Dictionary tab for the Help & Shortcuts modal: plain-language definitions of
 * the terms used across the Schedule, Calendar, Budget and Reports surfaces.
 *
 * Keep entries short, film-plain and accurate to the canonical docs
 * (`docs/BUDGETING.md`, `docs/DAY-TYPES-AND-CALENDAR.md`, `AGENTS.md`).
 */

import React from 'react';
import { HelpRow, HelpSection } from './HelpShell';

export function DictionaryHelpSections() {
  return (
    <>
      <p className="text-xs text-[color:var(--ui-text-muted)]">
        Plain-language definitions for the terms used across the app.
      </p>

      <HelpSection title="Schedule & Calendar">
        <HelpRow keys={<>Stripboard</>} action="The main schedule: scene, note and break ribbons in shooting order, split into shooting days by day breaks" />
        <HelpRow keys={<>Ribbon</>} action="One row on the stripboard — a scene, note, break or day break" />
        <HelpRow keys={<>Boneyard</>} action="The sidebar of unscheduled ribbons. Drag them onto a day, or select them and type a day number to quick-schedule" />
        <HelpRow keys={<>Day break</>} action="The divider that starts a shooting day; it carries that day's call time and day details (locations, crew, events)" />
        <HelpRow keys={<>Section</>} action="One shooting day's block of rows between two day breaks" />
        <HelpRow keys={<>Call time</>} action="When a shooting day starts. A ribbon's computed call time is the day's start plus the durations of the ribbons above it" />
        <HelpRow keys={<>Day type</>} action="A day's status: Work (default, never marked), Hold, Travel, Day Off, or a custom type from Calendar → Day Types. A statused date is a non-shoot date — the section date cursor skips it" />
        <HelpRow keys={<>Schedule version</>} action="A saved cut of the stripboard order. Switch or manage versions with the Schedule picker in the Schedule toolbar" />
        <HelpRow keys={<>Calendar version</>} action="An independent saved calendar — production window, non-shoot dates and events. Switch or manage versions with the Calendar picker in the Calendar tab" />
        <HelpRow keys={<>Scene split</>} action="A cut scene gets a letter suffix (12A, 12B); the new lettered scene lands in the Boneyard" />
        <HelpRow keys={<>Board ID</>} action="The number a cast member or element carries in its category (e.g. “2. MARY”). Scenes reference cast by Board ID; other categories are referenced by name" />
        <HelpRow keys={<>Element</>} action="Anything tracked in the breakdown — cast, sets, props, wardrobe, vehicles, SFX, custom categories…" />
        <HelpRow keys={<>Link</>} action="A stored relationship between elements, crew, departments or locations. Only element → element links propagate into scenes" />
      </HelpSection>

      <HelpSection title="Budget & Cost">
        <HelpRow keys={<>Budget version</>} action="A saved cut of the budget lines and settings. The chart and Library are shared across versions; Lock freezes a version" />
        <HelpRow keys={<>Budget chart</>} action="The budget tree: categories group accounts; accounts hold lines. Shared by every budget version" />
        <HelpRow keys={<>Line</>} action="One cost row — description, qty, unit, rate, X (multiplier), currency, fringes and groups" />
        <HelpRow keys={<>Qty × Rate × X</>} action="Quantity × rate (cost per unit) × multiplier = the line's base cost. Totals roll up through account, category and grand total" />
        <HelpRow keys={<>Fringe</>} action="A cost added on top of a line — a percentage, a fixed amount per unit, or a flat amount (e.g. payroll taxes, pension)" />
        <HelpRow keys={<>Markup</>} action="A signed adjustment after category totals — markup, discount, charge or credit. “Contingency” is the usual markup slot" />
        <HelpRow keys={<>Linked line</>} action="A line whose quantity is read live from the schedule. Editing its Qty pins the value (an override); Pin / Unpin lives in Line details" />
        <HelpRow keys={<>Pin</>} action="Freezes a linked line's quantity so schedule changes stop moving it. Locking a budget version pins every linked line; Unlock keeps the pins" />
        <HelpRow keys={<>Actual</>} action="Money already spent: expenses with status actual or paid, dated up to the as-of date" />
        <HelpRow keys={<>Committed</>} action="Money already committed: committed expenses without a PO, plus the open remainder of purchase orders" />
        <HelpRow keys={<>ETC</>} action="Estimate to Complete — cost still expected on a line. Automatic: max(0, budget − actual − committed); or a manual override (clear it to go back to automatic)" />
        <HelpRow keys={<>EFC</>} action="Estimate at Final Cost — the forecast: actual + committed + ETC" />
        <HelpRow keys={<>Variance</>} action="Budget (plus any approved overage) minus EFC — positive means under budget" />
        <HelpRow keys={<>% Used</>} action="(Actual + Committed) ÷ budget (plus approved overage)" />
        <HelpRow keys={<>Formula</>} action="A plain expression for a Qty / Rate / X override or a global: system and project globals plus ROUND, MIN, MAX, ABS and CLAMP" />
        <HelpRow keys={<>System global</>} action="A read-only value computed from the active schedule and calendar — e.g. SHOOT_DAYS, PREP_DAYS, POST_WEEKS" />
        <HelpRow keys={<>Project global</>} action="Your own named formula value (Library → Globals) that other formulas can reference" />
        <HelpRow keys={<>Schedule review</>} action="The manual, reviewed sync that refreshes stored quantities from the schedule. Nothing syncs automatically — live links already compute quantity at read time" />
        <HelpRow keys={<>Overtime policy</>} action="Project rules for overtime (paid day, tiers, 6th/7th day) in Library → Overtime; the Day Manager records actuals and posts them to expenses" />
      </HelpSection>

      <HelpSection title="Reports & App">
        <HelpRow keys={<>Breakdown</>} action="The Sheet / Glide grid listing every scene and its elements; the Script tab holds the screenplay" />
        <HelpRow keys={<>Report design</>} action="A saved report layout (blocks, tables, fields, page setup) built in Design → Reports Designer" />
        <HelpRow keys={<>Call sheet</>} action="The printable day sheet. The Call Sheet editor is the Reports Designer in zone mode, using the active design" />
        <HelpRow keys={<>DOOD</>} action="Day Out of Days — the Reports tab grid showing which days each element works, derived from day types and events" />
        <HelpRow keys={<>Violation</>} action="A Rules-tab rule broken on a day or scene; the red flag opens its details" />
        <HelpRow keys={<>Edit mode</>} action="The Schedule toolbar toggle that makes ribbon fields editable. Outside it, clicking a ribbon just selects it" />
        <HelpRow keys={<>Presence</>} action="Live cursors, coloured outlines and rings showing where collaborators are; a peer-held ribbon or day can't be grabbed while they drag it" />
        <HelpRow keys={<>Undo step</>} action="Every change is one undo entry; bulk actions (paste / fill, schedule review, copy-from-day, quick-add) apply as a single step" />
      </HelpSection>
    </>
  );
}
