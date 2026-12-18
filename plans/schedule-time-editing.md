# Schedule time editing · Astra plan · RM-479

## Stripboard: calculate once

Keep the existing stripboard. Open the kit's compact floating field **every time**
a desktop duration is edited. Match the cell baseline, type size and width. Use a
quiet outline and panel fill. Grow horizontally for long calculations, clamped to
the viewport. Never change strip height or move the other duration cells.

```
Selected scenes             While typing +20
12  KITCHEN      00:45      12  KITCHEN     [+20│] [01:05]
13  STREET       01:10      13  STREET             [01:30]
14  OFFICE       00:30      14  OFFICE             [00:50]
15  DINER        00:40      15  DINER               00:40
```

Each affected duration gets its own small search-match highlight. Use a stronger
outline on the current scene. At tight widths put the active preview beside the
input on the available side. No results panel or explanatory sentence. Reserve
a compact count for offscreen changes; give assistive technology a polite summary.
Pin cues to row IDs during scroll. Clear immediately on cancel; commit without a flash
of old values. No pulsing, layout animation or scroll jumps.

- Keep the current mobile duration window and fast keypad. Add access to relative
  maths there; preserve focus, safe areas and the selected set. Never stack editors.
- Snapshot selected scene IDs and start values when editing a selected duration.
  Editing outside the selection targets only that scene. Ignore notes, breaks and
  daybreaks. Do not apply a relative change repeatedly as the draft changes.
- `+20` and `+20m` add twenty minutes individually. `-15m`, `*2`, `/2`, `+10%`
  use each scene's own minutes. Plain duration replaces all. Preserve existing
  shorthand for absolute entries. Reuse 476/477 parsing, precision and rounding.
- Evaluate transient arithmetic only. Persist **minutes only**. Never save a formula,
  link or dependency graph on strips. Downstream calls continue to derive from the
  governing daybreak and elapsed durations. No direct writes to computed call times.
- Enter or valid blur applies once through existing duration edits in one undo batch.
  Escape cancels everything. Reject negative/invalid results, stale or deleted targets
  and permission changes atomically. Highlight failures in place. No silent clamping.

## Day Manager: live call expressions

Reuse the same field and token picker for `TimeField`, department precalls and
element call stages. Display the resolved clock at rest, with a quiet formula cue.

```
Camera call      06:30  ƒ
Editing          [Crew call] − 30m       → 06:30
Pickup           [Camera · Call time] − 20m
```

Crew call 07:00 → 08:00 moves Camera to 07:30 and pickup to 07:10. Keep simple
absolute times and current relative offsets compatible. Distinguish a one-time
clock adjustment from a live reference by explicit token insertion or `=` mode.
Show next/previous day offset when crossing midnight. Clock minus duration yields
a clock; reject adding two clocks. A missing source must never silently become midnight.

Extend `src/lib/callTimes.ts` (`resolveCallExpression`, `computeElementCallChain`)
and the canonical Day Manager read model. Keep stable department/stage IDs and
readable labels. Store only authored overrides via `dayMeta.ts`. Before implementing
cross-department links, specify scope, backward-compatible storage, copy-to-day mapping
and cycle detection. Show the offending path and retain the last valid override on failure.
Reports, pop-outs and Day Manager must agree. No formula engine in a component.

## Rollout

1. Reuse the 477 date/time adapters in kit v0.2.32 (`glide/dateTimeEntry`),
   particularly its per-target typed maths plans, alongside 476. Prove single duration,
   then mixed selection previews, keyboard, mobile, one undo and redo.
2. Integrate 433 tokens and 471 suggestions with existing 99 offsets. Then enable
   cross-department references after cycle and missing-source handling is verified.
3. Test midnight, long durations, zero, invalid division, locked/view-only/offline,
   concurrent changes, offscreen selections, moved days, copy and print parity.


## Verification log — 2026-12-18

- Automated: unit (`callTimes.test.ts`, `scheduleDurationEdit.test.ts`, `dayCrew.test.ts`), `e2e/digit-schedule.spec.ts` (strip preview/undo/cancel/invalid/stale/untouched/keyboard, touch keypad Chromium coarse + WebKit, offscreen selection `+N offscreen` count + clear-on-scroll-back, offline lock read-only/no editor), `e2e/day-call-times.spec.ts` (live reference chain, token picker, cross-midnight ±1d, cycle/missing rejection with path, template graph validation on both surfaces, offline read-only values/no overlays, copy-from-day + moved-day parity with Call Sheet preview), plus Day Times/report-grid/call-sheet suites. All targeted + full runs recorded in the wave verification commit/review.
- Manual-only (not claimed as automated): physical-device touch pass for safe-area insets and native software-keyboard behavior. View-only UI shares the same `locked = readOnly || !canEdit` gate exercised by the offline lock round-trip; viewer write rejection stays covered by existing collaboration unit/room probes.
