# Call-Time Expressions — Live References (RM-479)

Status: **read this before changing call-time parsing, TimeField, Day Manager
precalls/stage cells, or the `elementCallsOfDay`/`departmentCallsOfDay`/`crewOfDay`
report seams.** Pure engine: `src/lib/callTimes.ts`; day graph builder:
`src/lib/dayCrew.ts` (`dayCallContext`); shared field: `TimeField.tsx`;
Glide editor: `glideEditor.tsx` (`kind: 'callTime'`).

## Scope

Live call references stay **same-day**: the day's general call (`@day`), a
department's resolved call (`@dept:<departmentId>`), and any crew-slot or
element-stage override can reference them with `+`/`-` elapsed durations.
Cross-day references are out of scope. Department IDs are the existing stable
department names in `departmentOrder(project)`; stage IDs remain the configured
`CallStageDef.key` / category stage lists (`project.productionInfo.callTimes`).

## Backward-compatible storage

- Only authored overrides are stored: `daybreakMeta.departmentPrecalls`,
  `daybreakMeta.elementCalls`, `DayCrewSlot.callTime`, and
  `crewTemplate.departmentPrecalls`. Nothing computed is persisted.
- Legacy expressions stay byte-for-byte unchanged: absolute clocks
  (`7:30`, `730`, `7:30am`), signed/bare relative offsets (`-1h`, `+30m`,
  `2h`), and clear-on-blank behavior.
- Live references are canonical tokens inside the same string:
  - `@day` — the governing daybreak's general call.
  - `@dept:<encoded id>` — a department's resolved pre-call call.
  - Department IDs are URI-encoded with every character outside
    `[A-Za-z0-9_.~%]` escaped as `%XX`, so spaces, `&`, `/`, `-` and `+` never
    split an expression. `deptCallToken` / `callRefOptions` own the format.
- **Readable labels never enter storage.** `formatCallExpressionDisplay`
  renders Budget-style `@Crew call` / `@Camera` tokens while editing;
  `serializeCallExpressionDisplay` maps them back through the current option
  snapshot, extended with raw canonical `@day` / `@dept:` tokens. A leading `=`
  entry marker is accepted in the edit buffer and stripped before storage. The
  picker keeps the friendlier `Crew call` / `Camera · Call time` row labels.
- Legacy zero/invalid text tolerance is preserved for plain department precalls
  that fail structurally (old `garbage` values fall back to the day call), but
  structured/reference failures **never** fall back silently. `setElementCall`
  validates syntax with `isValidTimeExpression` and clears unparseable input.

## Grammar & arithmetic

- `@day`, `@dept:Camera`, `@day - 30m`, `@dept:Camera - 20m`,
  `@day + 1h 15m`, `7:30 - 30m` resolve to a clock; durations use the kit 477
  parser (`parseDurationInput`) and clock shifts use the kit `addClockMinutes`
  carry (`+1`/`-1` day offset across midnight).
- A plain absolute clock is still a fixed one-time value; a relative offset
  stays relative to its existing anchor (next stage / day call / first scene
  call). Live references require explicit token insertion (or a token
  expression draft) and remain live.
- A clock ± duration yields a clock. Two clocks in one expression reject with
  `two-clocks`; dates/calendar units are rejected; negative durations and
  division/multiplication don't apply to clocks. Stripboard durations use the
  separate `planScheduleDurationEdit` (kit duration adapter, §Duration).
- Missing references (`missing-source`) include the path when nested
  (`Camera → Missing`). Cycles reject with the full path
  (`Camera → Production → Camera`). Neither ever resolves to midnight, and a
  UI validation failure leaves the last valid stored override untouched
  (`resolveDepartmentDraft` validates against a candidate full department
  graph before commit).

## Resolution & read-model parity

- `resolveCallTimeExpression(raw, { anchor, context })` — single expression,
  returns `{ status: 'clock' | 'relative' | 'empty' | 'error', time?, dayOffset?,
  issue?, refs? }`. `resolveCallExpression(raw, anchor, context?)` is the legacy
  string wrapper (`''` on empty/error).
- `resolveDepartmentCalls(precalls, dayCall, departments?)` — resolves the full
  pre-call dependency graph with cycle/missing detection. Each entry carries
  `time`, `source`, `expr`, optional `dayOffset`, optional `issue`.
- `dayCallContext(project, meta, dayCall, extraDepartments?)` — the ONE
  day-level graph builder (known departments in display order, effective
  template/day precalls, resolved map). `groupSlotsByDept`, `dayDepartments`,
  `dayViewModel` crew entries, `reportData.crewOfDay/elementCallsOfDay/
  departmentCallsOfDay`, `dailyReportResources`, and `dailyReportCapturePay`
  all consume it, so Day Manager, Call Sheet edit/preview, reports and pop-outs
  agree.
- `computeElementCallChain(stages, stageKeys, anchor, overrides, context?)`
  accepts the same `CallRefContext`; a stage override may be a legacy
  absolute/relative expression or a live reference clock expression. `issue`
  marks invalid stages; earlier relative stages report no valid time instead of
  inventing one. Computed stage results carry `dayOffset` only when nonzero.
- A missing day call, unknown department, cycle, two-clock expression or
  malformed reference is surfaced as `issue` on the resolved stage/department
  (shown in the TimeField error slot / Glide icon tooltip). The last valid
  override remains stored.

## Copy-to-day mapping

Copy-from-day (`CopyDayModal` → `daySectionRegistry.extract`) copies the
overrides verbatim: `departmentPrecalls` with the Crew section and
`elementCalls` with the Call Times section. Because tokens name same-day
sources, a copied expression re-resolves against the **target day's** general
call and department graph; if the target lacks a referenced department/precall
the issue appears in place (never midnight). `crewSlots` copy their slot
`callTime` strings the same way.

## UI surfaces

- **TimeField** (Day Details general call, department precalls, template
  precalls, crew calls, standalone time forms): thin shell over the shared kit
  `FormulaInput` + `FormulaBrowserDialog`. Displays the resolved clock at rest
  and a `+1d`/`-1d` badge (title Next/Previous day) when crossing midnight;
  there is no `ƒ` formula cue, no field book button and no override dot. Focus
  swaps to Budget-style `@` tokens (`@Crew call`, `@Camera`); typing `@` or a
  plain label fragment (`cam`, `crew`) opens the grouped suggestion list,
  F1 opens the reference browser, and the preview popover shows
  `→ clock [±offset]` or the issue message (including the offending path). A
  day-overridden crew pre-call renders its value text (and empty `-`
  placeholder) in the amber override colour (`dayTimesCellColors(mode).override`,
  passed as `overrideColor`).
  Invalid drafts reject and leave the last valid value. Glide call cells open
  as a normal plain cell editor; typing `=` opens the blue formula box (`=`
  prefix), a leading operator opens the amber math box with the cell's current
  clock as ghost and the caret after the operator (adjusts the current clock and
  stores the resulting fixed clock), and `==` opens the green absolute/replace
  mode (base ghost →). Inline boxes size to their content and grow with text.
  `resolveExpression` lets department precalls validate a candidate against the
  full graph; `resolveDepartmentDraft` does that check.
  Project-template precalls use `validateTemplateDepartmentDraft` with a
  neutral placeholder clock only for structural validation (cycles, missing
  departments, two clocks, malformed text) — no shoot date is required and no
  concrete time is stored or previewed; template crew-slot calls use
  `validateTemplateSlotCallDraft` the same way (so relative defaults like `+2h`
  commit and display structurally). Both reject invalid candidates and keep the
  previous value.
  Clearing a day-level department pre-call returns the department to the
  normal day call: blank prunes the day override when the template has no
  pre-call, or stores an explicit none (`''`) when the template does, so the
  day never re-inherits the template pre-call. The Crew pre-call field shows
  `-` when a department has no pre-call (at rest and while editing); a day
  override of the template paints the value amber. Every day
  read (`deptPrecallExpr`, `dayCallContext`, `dayDepartments`, grids, reports)
  resolves `''` as the day call and `hasDeptPrecallOverride` distinguishes an
  explicit none from no day entry.
- **Glide `kind: 'callTime'`**: `DayTimesGlide` late-stage element call cells,
  `PrecallsGlide` department cells and `CrewRosterEditor` call cells share the
  same TimeField + token picker and commit through the same store paths; cells
  display resolved clocks, `+1d`/`-1d`, and `!` with an issue tooltip when
  resolution fails.
- **Stripboard durations (same roadmap)**: `ScheduleDurationEditProvider` owns
  one floating editor (kit `FormulaInput` desktop / shared
  `DurationKeypadSurface` touch), snapshots selected SCENE rows (notes/breaks/
  daybreaks excluded; editing an unselected row targets only it), and previews
  edits as fixed cues pinned to row IDs without changing row height. Plan:
  `planScheduleDurationEdit` over the kit duration adapter (`+20`, `+20m`,
  `-15m`, `*2`, `/2`, `+10%`, plain replace, blank clear); only minutes are
  persisted, Enter/valid blur commits one atomic undo batch, Escape clears
  everything immediately. Stale targets/deleted rows/locked projects reject
  atomically; failures highlight in place. An untouched prefilled field shows
  no preview/cue/announcement and Enter, blur, backdrop or Tab dismisses without
  writing (typing the anchor value explicitly still replaces the selection).
  Mobile keypad keeps the existing bottom sheet, adds relative operator keys,
  a visible Cancel action, first-key replacement of the prefilled draft and
  once-only commits; pointerdown surfaces swallow the trailing ghost click so
  closing never selects an underlying row.

## Verification gates

- Unit: `src/lib/__tests__/callTimes.test.ts` (legacy compatibility, per-target
  maths, percentage rounding, midnight carry, two-clock/negative/zero-divisor
  rejection, cycle/missing paths, token encode/display round-trip) and
  `src/lib/__tests__/scheduleDurationEdit.test.ts`; `dayCrew.test.ts`.
- E2E: `e2e/digit-schedule.spec.ts` (strip selection previews, one undo, cancel,
  invalid/stale atomicity, unselected row, untouched dismissal/explicit same
  value, keyboard, and touch keypad first-key replacement/visible Cancel/
  untouched backdrop on Chromium coarse-pointer + WebKit touch) and
  `e2e/day-call-times.spec.ts` (day call → Camera pre-call → Pickup stage live
  propagation, token picker, cross-midnight ±1d, cycle/missing rejection keeps
  last valid override, template cycle/missing rejection on both template
  surfaces); `day-times-glide`, `report-grid-blocks`, `call-sheet-day` cover
  edited cells/call-sheet parity.
- Remaining verification before closing RM-479: physical-device touch pass
  (safe areas/keyboard), locked/view-only/offline UI round-trip,
  offscreen-selection count assertions, moved-day and print/copy parity
  snapshots.
