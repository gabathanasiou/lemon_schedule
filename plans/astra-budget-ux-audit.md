# Budget and production workflow audit

**Status: initial A–J assessment complete; fixes and verification in progress, 15 December 2026.** Baseline: `feature/budget-glide-integration`
at `ab7ad319`, UI-kit 0.2.23, local production preview on port 3010. Use disposable
projects only. Findings refer to this build; 402/403/407 and the 416 review are
concurrent work. Recheck affected findings before assigning fixes.

## A — Formula authoring

**P0, reproduced independently by two browser reviewers.** Budget → line
description info → Formulas → Qty/Rate/X, or Library → Globals → project
global info → Formula. Type `SH`: there is no suggestion panel in the DOM.
The separate book opens, but its Insert appends at the end rather than the caret.

- RM-417: `FormulaField` requires `pos` to mount; `useDropdownPosition` needs a
  mounted panel to set `pos`. Invisible matches still handle keys. `2` + Enter
  becomes `2SHOOT_DAYS`; blur saves an error and zero total. Enter also corrupts
  `SHOOT_DAYS * 100`. Escape can close the whole line dialog. Fix both visibility
  and acceptance. Test the saved expression, not just the appearance of a list.
- RM-418: `=` opens a plain sheet editor. Qty and Rate reject expressions but X
  strips operators: `=1+0.1` stores **10.1**, `=SHOOT` stores **0**. Reject invalid
  numeric input before writing any part of an edit or paste.
- Next: `=` on eligible Qty, Rate or X should open the same formula authoring
  experience preselected to that field. Store expressions without the entry
  prefix. Show the draft result/error before blur and mark errors in the sheet
  instead of presenting `#REF!` as a plausible zero. Globals must show evaluated
  values: a test global referencing `SHOOT_DAYS` displayed its stored zero instead
  of 30. Preserve integer-cent calculations. Defer line references until identity,
  cycle, deletion and version semantics are agreed.

**Lead verification:** in Chromium I entered `SHOOT_DAYS * 2` in Rate. Enter
produced `SHOOT_DAYS * 2SHOOT_DAYS`; Enter again stored that text, changed the
line total from 6,000 cents to 0, and displayed `Rate #VALUE!`. The preview image
with `SH` typed also says “Live result” and “No formula errors” for the previous
value. Distinguish saved values from the draft. A separate units problem:
`SHOOT_DAYS * 100` with 30 days gives 3,000 **minor units** (£30), while a normal
Rate entry of 3000 means £3,000. Show the formula unit and formatted result at
the field. Do not silently reinterpret existing expressions.

## B, C and I — reading and editing lines

- **Sheet:** changing a following Qty from 30 to 12 correctly pinned the value;
  revising to 14 and unpinning restored 30. The sheet never explained the pin.
  Show a persistent, accessible source indicator distinct from transient actions.
  Open Schedule directly with schedule count, charged Qty, difference, and
  Follow/Pin/Unlink. Warn before editing a following value. Show formula ownership.
- **Dialogs:** General can silently clamp negatives or revert fractional Qty;
  use the sheet's explicit validation. For `rateOverride`, show stored and
  effective rates and provide reset. Explain caps and FX overrides when active.
  Existing element links can show raw internal keys. Reuse `scheduleSourceDescription`
  and distinguish missing targets from manual lines. Don't delete legacy fields
  without compatibility evidence.
- **Actions:** direct bridge `PIN_BUDGET_LINE` with no quantity pinned a stale
  stored 1 instead of a live 30, dropping 15,000 to 500. The UI passes the correct
  amount. Check omitted unlink and lock payloads in reducer tests before changing
  defaults. Don't conflate bridge behavior with clicks.
- **Navigation:** sheet heading double-click opened account/category details;
  line description double-click edited text. Category rail did not open details.
  Formula Qty opened a disabled editor. Category details showed Budget alone
  despite an actual expense; the cost model is only built in Cost Report mode.
  Decide whether to load costs on demand or keep a budget-only summary.

**Visual review at 1280 × 800:** the sheet does have a toolbar-level “1 invalid
price” signal. The offending row still looks like any zero, and the only reason
the test rows are distinguishable is their deliberately descriptive names. Keep
state visible beside the amount; reveal actions on hover or focus. In contrast,
Schedule repeats the pin in the header, tab, Live Quantity, Impact and explanatory
copy. Replace the repetition with one comparison and a consequence: “Using 14
days · £7,000. Follow 30 shoot days → £15,000 (+£8,000).” Calculate the preview
through the budget engine, including caps, FX and adjustments. Keep Unlink
separate and explain that it retains the charged quantity. The category dialog
has a useful compact layout; its Color field is distinct from Library group color.

## C, H and J — Glide interaction audit

**Blocker:** on the baseline, typing `Hello` into a Budget description saved
`Ho`. Expenses descriptions also dropped keystrokes. Pasting a whole string
worked, so a test that calls `fill()` alone misses this. The custom action-field
editor reuses its opening key instead of the evolving value. The other session
independently reproduced this and owns the shared editor fix under 416. Retest
typing, replacing, deleting, tabbing, reopening, undo and reload in both grids.
The other session is also fixing X parsing; reconcile with 418 before integrating.

| Target | Actual | Acceptance rule |
| --- | --- | --- |
| Category/account bands | One grey outline, no fill handle; Enter, Space and double-click opened details. Collapse kept focus on the heading. | Keep this behavior. |
| Category rail | Double-click toggled the filter twice. | Open details without changing the filter; offer a keyboard action. |
| Editable line | Enter/double-click started editing; Alt+Enter opened details. | Preserve all typed characters. |
| Formula, calculated and locked cells | Enter/double-click opened disabled textareas in Budget and Cost Report. Grey outline, but the same blue fill as editable cells. | Allow selection and copy, suppress edit overlays. Use distinct fill. Formula inspection should open the relevant details. |
| Cost Report line | Double-click did nothing. | Provide line details or an explicit jump to Budget. |

**Implementation boundary:** check the app's `textCell` overlay default first.
Read-only doesn't imply `allowOverlay: false` today. Preserve deliberate
inspection and copy paths elsewhere. Resolve any remaining fork issue via 399.

**Action lane:** the info glyph is painted at rest; hover mainly changes its
background. The kit supports one action on text, multiple buttons only in
glyph-only cells, where keyboard activation targets the first. Reserve fixed
space, reveal actions on cell hover or keyboard/touch focus and keep hidden
actions from intercepting taps. Structural focus needs an explicit signal.
Add independent labels, disabled states, hit areas and keyboard access for
multiple actions in the shared kit. Don't hide link state along with actions.
Touch emulation at 1024 and horizontal scroll at 768 preserved info access;
physical iPad, peer presence and mixed drag/range interactions remain unverified.

## D — integration review

The preview combines delivered and in-flight items. Retest against the final
integration; outstanding close-out, versioning and temporary verification files
in the other session are not product defects.

| Area | Browser evidence | Follow-up |
| --- | --- | --- |
| Money (396) | `12O.00` rejected, `12,50` and `1.234,56` stored as 1250 and 123456 cents. | Cover malformed grid paste and reload, including X (418). |
| Allocation (398/409) | Same-account edit kept line; moving accounts offered cancellation and confirmation. Ledger and Cost Report agreed. | With stale account 1200 and a valid line under 1100, Allocation summary showed 1100 but picker showed 1200. Use `resolveExpenseAccount` for selected values, checkmarks and line choices, including line-only data. No write on open. |
| Element Manager (404/412) | Sort/search and a single-value custom name containing a comma worked. Repeating the same prop twice in one scene produced Occ 2 vs Scenes 1. | Clarify occurrences versus distinct scenes. Compare the same population before claiming a mismatch: unused elements aren't scene references. Check `y` versus `Y` deduplication without merging data. |

**Confirmed PO loss:** pasting `BOGUS PO` over an existing `PO-1001` via
Cmd+V silently removed the expense's PO link. Undo restored it. The PO record
itself survived. Reject unknown nonempty references atomically; keep an explicit
No PO choice. Visually the ledger already labels account-only and unallocated
rows well. On the Allocation tab the summary, status card and sentence repeat
1100 while the account picker contradicts them with 1200. One reliable summary
and an accurate picker are preferable to another explanatory paragraph.

**Source-only risks:** expense CSV carries account but no line identity and
resolves labels across versions. Decide whether to guarantee round-tripping or
label the format account-only. Removing a selected day may leave a filter chip
without a predicate. Verify stale filters before changes.

**Limits:** the integration reviewer reported 1,523 passing unit tests. Local
offline simulation is not a cloud viewer test. Real permissions, shared sessions,
pop-outs and physical iPad behavior need separate verification. A transient
untracked verification spec in the other worktree interfered with its lint gate;
run the acceptance checks on an isolated tree.

## E and F — Library and group colors

The reviewer exercised all eight sections, saved edits and reloaded the local
project. Section navigation and count badges worked at 1440, 1024 and 768;
version lock blocked edits. Rate sync success/failure were simulated. The
shipped combination is a light page with dark editors, not two page themes.

| Section | Finding and disposition |
| --- | --- |
| General | Decimal/negative formatting persisted. Changing base relabels existing FX rates (423). Fringe posting promises layout changes without a corresponding renderer; confirm intent before exposing that control. |
| Overtime | Typed 1.7 became 1 and 6.5 hours became 6. The kit input calls `parseInt` despite fractional steps. Record as a defect under 361; do not change policy without approval. |
| Fringes | Bad money was rejected, but `12abc` in percentage became 12. Validate the entire input (424). |
| Groups | Deleting a group from a copy left its original version and fringe pointing to the absent group (425). Excluded did not affect totals. See 426 below. |
| Globals | Inline Value edits can change a stored number while a formula continues driving totals. Show the computed value and an explicit switch to manual (419). Deleting G1 then adding after G2 produced duplicate G2 (424). |
| Units | Non-numeric hours can become NaN. Protect fallback unit references and handle multiple edits on one row. |
| Currencies | In a fresh GBP budget USD 100 contributed £100 with no warning. Deleting the base left a missing picker entry. Invalid rates displayed NaN then became null on reload. Generated currency codes can collide (423–425). |
| Markups | Opening Add immediately applied a 10% markup; closing kept it. Start new markups neutral and make the financial effect explicit. |

**Follow-up browser checks:** pasting two name/plural pairs into Units updated
both singular names but neither plural. With v01 locked and Copy active, deleting
Above the Line removed the group from the catalog and Copy (1,210 → 1,100), but
not from v01 or its fringe. v01 still totalled 1,210 via a dangling group with
no warning. Do not silently “clean up” locked references by repricing v01.

**Visual review:** the 768-wide Fringes layout fits, but shows both Percent and
Amount as plausible active values even when Calc is Percent. Mark which drives
the result. The Globals screenshot itself shows Shoot days 30, `SHOOT_DAYS * 2`
and Value 500; the displayed number contradicts the calculation.

**Group colors:** retain the Library swatch and put a dot beside each group
label in Adjustments and Groups cells. Avoid full-row tints that compete with
selection, errors or multiple memberships. Distinguish Library tags (`grp-atl`)
from category buckets (`atl`). Their current mismatch makes the Excluded
control misleading. Changing totals requires a decision on multiple memberships
and whether exclusions affect a line or a category.

## Call Times and Crew — visual review, 1280 × 800

The same day's three screens give three different answers to “when did GEORGE
start?” Call Times shows Pickup 06:45, Arrive 07:45, HMU 08:15, Costume 09:15 and
On Set 09:45. Overtime uses 08:00. Settings explains how to count backwards but
never shows those resulting times. A schedule anchor is not necessarily a paid start.

- **Use the available space.** At this width `P`, `ARR`, `COST` and `ONSET` have
  room for Pickup, Arrive, Costume and On Set. `COST` is especially misleading
  alongside Expenses. `DayTimesGlide` prefers `abbrev` while `CallTimesSettingsModal`
  edits the label. Confirm naming with the user under RM-174 before changing it.
- **Show consequences before editing.** Preview the five resolved times beside
  the leads for one named example. Mark the anchor row explicitly. On focus show
  e.g. “Pickup 06:45 · 1h before Arrive 07:45”; offer “Use default” for overrides.
  Avoid relying on amber text or asking users to discover that clearing resets.
  Move the unexplained `7:30 · 730 · -1h` examples beside the active editor.
- **Prioritize the work.** Crew repeats the same crew/department count twice.
  Six red trash icons stand out more than any call time. The separate OT card
  sits below the first screen and reorders departments (Camera before Production).
  Keep one roster and order, keep destructive actions discoverable but quieter,
  and put the mode switch where the repeated count is now.
- The settings modal uses a dark surface over a light page. This is consistent
  with the kit's modal pattern; the stronger problem is that editable stage names
  look like static labels and changing a lead gives no visible time preview.

## G — Crew reporting and overtime (RM-361, discussion only)

### Observed in the browser

- **Repeat posting doubles Actual.** In a rated test day, Post created nine
  payroll expenses totalling £1,950. Confirming Post again left 18 and £3,900
  Actual. Both batches were unallocated. The footnote warns about another batch
  but the action remains available. One missing rate instead blocks the whole day.
- **A later call is lost.** For 08:00–20:00, all nine people showed 12 hours.
  GEORGE’s first call was 09:45. If that's the paid start, an eight-hour day
  yields 2h15 OT, not 4h. Confirm which call stage is payable before changing this.
- **The screen asks for policy when the coordinator needs to record a finish.**
  Crew and Overtime are separate lists. Department controls change the paid day
  and multiplier; there's nowhere to record Camera wrapping later than Lighting.
  The policy hint isn't a link. A list of missing rates sends users elsewhere;
  cast booking text and numeric pay data are different fields.
- Before posting there was no computed OT figure on the Cost Report despite the
  policy dialog's promise. Flat pay showed OT hours and zero OT cost without a reason.

### Independent engine check

`src/lib/budget/overtime.ts` uses one duration for crew and cast. Calling
`computeOvertimeCost` with the default crew tiers, `dailyHours: 8`, multiplier 1,
£20/hour and ten hours worked returned **2 OT hours, £0 OT**. At twelve hours it
returned **4 OT hours, £60 OT**. The first tier still starts at hour ten. Decide
whether tiers move with the threshold or whether the gap is intentional; never
silently label hours as payable OT while leaving them unpriced. Check `dayCostCents`
separately: it counts straight time for OT hours as well as the tier amount.

### Proposal to review before any implementation

1. One Crew card, **Calls / Report**, same department order and assignments.
   Enter day wrap once. Override department wrap, then individual exceptions.
   Show the effective time and its source; clearing an override restores inheritance.
   Example: day 20:00, Camera 21:00, one assistant 19:30. Moving the day to
   20:30 changes neither Camera nor the assistant. Clearing Camera restores 20:30.
2. Store sparse actuals on the existing governing daybreak, alongside existing
   OT policy overrides. Resolve wrap individual → department → day. Show scheduled
   wrap as a preview until reported; don't accrue a forecast as an actual.
   Resolve calls from the roster and cast call chain, with explicit actuals taking
   precedence. Keep the planned call sheet intact. Handle overnight work.
3. Keep one computation for grid, reports and budget. Show Call, Wrap, Worked,
   OT hours and OT cost; expose Rate/Per and guarantee in context. Missing rate
   means **Set rate**, not zero. Show a partial-total indicator. Use a stable
   assignment identity for overrides; flag people in multiple roles for review
   before counting two paid shifts. Cast Board ID changes must carry references.
4. Default to a linked Budget line's rate when it is a usable pay rate, with
   an explicit switch to the person's agreed deal. Keep the two rates distinct.
   Match by cast or crew source, never by name. If multiple lines match, show the
   cost once at day level until explicitly allocated. Show **Computed OT** as a
   period/as-of memo in Cost Report and exports, outside Actual, ETC, EFC and
   variance. Payroll invoices alone enter Actual. Remove posting and automatic
   sixth/seventh-day multipliers under 361, subject to approval.
5. Preserve historical expenses and posting provenance; never delete or reverse
   suspected duplicates automatically. Keep existing day actuals and policy
   overrides. Copy planning settings by default, actuals only by explicit choice,
   never posting history. Agree historical recalculation before migration.
6. Implementation boundary if approved: fold `OvertimeSection` into `CrewSection`
   via `daySectionRegistry`, reuse `CrewRosterEditor` grouping, update `dayCrew`,
   `overtime`, `OvertimePolicyModal`, numeric cast pay editing, `costReport` and
   report fields including cast. Test clearing inheritance, overnight work, two
   roles, missing pay, policy changes, undo, legacy projects, copy-day, permissions,
   locks and payroll reconciliation.

### Coordinator walkthrough — proposed, awaiting agreement

**Report what happened once.** Start from the planned calls and lunch, clearly
marked as suggestions. Enter wrap and actual break duration, then correct only
exceptions. Never silently deduct scheduled lunch or treat a blank as zero.

| Scope | Call | Wrap | Actual lunch | Worked if lunch unpaid | OT after 10h |
| --- | --- | --- | --- | --- | --- |
| Day defaults | 08:00 | 20:00 | 45m (planned 60m) | 11h15 | 1h15 |
| Camera | 08:00 | 20:00 | Missed · 0m | 12h | 2h |
| One assistant in Camera | 08:00 | 20:00 | Interrupted · 20m taken | 11h40 | 1h40 |

These are inheritance examples, not three totals to add. Each assignment counts
once. Wrap, breaks, call and profile inherit independently. Clear only the field
that should inherit again. `Interrupted` describes what happened, not whether
those minutes are deductible. Example assumes all minutes taken are deductible.

- **Fast path:** As planned / 30m / 45m / 60m / Missed / Other. Record an
  interruption separately, with an optional note. Expand a break to enter exact
  intervals or add another break. Do not double deduct a total and its intervals.
  Where a rule needs first-break timing, request the missing time; don't guess.
  Exclude people outside the interval when times are known.
- **Flags:** distinguish short vs plan, missed, interrupted, late (if known),
  unconfirmed, missing rate and ambiguous assignment. Group shared exceptions
  by department with affected names, rather than a warning per row. Correct the
  report or acknowledge with note. Preserve the facts even after review. A flag
  alone never creates an expense or implies a contractual penalty.
- **Profiles:** open from Crew → Report next to the active profile; manage the
  same records in production settings. Library may link there. Start with Crew
  and Cast defaults. Assign at department or person level; show inherited source.
  Profiles set paid start (e.g. Arrive for cast, resolved call for crew), break
  deductions, guarantee, day-rate divisor, tier thresholds, rounding and explicit
  treatment of missed/interrupted meals. If a stage is unavailable, prompt.
  Show a worked example before applying. Keep individual actual-start correction
  separate from changing the scheduled call.
- **Rates:** show source, version, unit and currency. Require a choice if there
  are multiple matching lines or a lump sum with no hourly/day basis. No automatic
  two-way writes. Save the resolved terms with a confirmed day so switching
  budget versions or editing a profile cannot reprice history silently. Provide
  an explicit reviewed correction if approved. Don't copy actuals to a new day
  by default.
- **Forecast:** start with computed OT as a memo. If payroll matching is later
  supported, only unbooked OT absent from the existing estimate may increase
  expected final spend. Example: 600 incremental OT estimated, 400 matched
  payroll already in Actual → at most 200 additional forecast, not 600. Never
  infer the OT portion from an entire payroll invoice.

### Daily Production Report and Reports Designer — design proposal only

**One source, three uses.** Enter actuals in Day Manager, publish a day or range
through Reports Designer, and read the same operational estimate in Cost Report.
The call sheet stays the plan. Recording a late finish must not move the next
scheduled call; show the resulting rest interval as an exception instead.

**Screen contract**

| Job | Existing component | Interaction |
| --- | --- | --- |
| Switch between Calls and Report | `Seg` track in Crew | Keep day, roster order, department folds and scroll anchor. No duplicate crew grid. |
| Record wrap and lunch | `TimeField`, `DurationField`, `DropdownMenu` | Absolute finish, actual minutes, quick choices including missed. Show planned value separately. Unknown is not zero. |
| Record an exception | `InlineGlideTable` in existing department groups | Edit in place. Inherited source and reset available on focus and touch; notes and extra intervals only on request. |
| Find a budget line, person or profile | `SearchMenu` with expandable trigger | Button/value morphs into a focused search box; grouped results show account, version, unit and rate, or profile terms. Escape restores the trigger. |
| Apply to a subset | `PickerField` multi-select | Draft selection; one Apply naming the affected count. Preserve individual exceptions unless explicitly reset. |
| Maintain profiles | `ItemManagerDropdown` in Production settings, like Budget versions | Create, rename, duplicate, retire; selection here edits a profile, not its assignment. Open the same settings from Report. Retain referenced profiles. |
| Edit terms | Project-themed `Modal`, shared inspector rows, validated decimal inputs | Show one worked shift and its cost. Preview affected assignments; never silently reprice confirmed days. |
| Review issues and print | Existing day warning pattern, `DropdownMenu` for reports | Navigate to affected rows. Preview this day by default; choose a range or edit design explicitly. |

**Print contract:** use existing `days` repeat and scoped tables via
`reportData.ts`, `reportFields.ts`, `reportBlocks.ts` and `reportTemplates.ts`.
Expose attributes for scalar facts, collections for variable-length rows,
and starter designs for immediate printing. Never parse the UI or embed a
second costing engine. Keep old field keys and scheduled meanings intact.

- **Day:** date, unit/day number, report status/revision, scheduled and actual
  call/wrap, planned and actual meal minutes, exceptions count, notes, total
  OT person-hours and costs with missing-rate count. Distinguish elapsed day
  duration from summed person-hours. Unreported actuals are blank, not planned.
- **Existing children:** extend `departmentCallsOfDay` and `crewOfDay` with actual
  times, deducted minutes, worked time, exceptions and profile. Reuse `crewHours`,
  `crewOtHours`, `crewOtCost`, `deptOtHours`, `deptOtCost` where their meanings
  match. Use cast-filtered `elementCallsOfDay` if it covers every reported cast
  assignment, including non-scene work; otherwise add a dedicated cast child.
  Group crew by department rather than assuming `crewOfDay` nests under departments.
- **New children if needed:** `breaksOfDay` for individual intervals and
  `exceptionsOfDay` for grouped issues, affected scope, notes and review status.
  A shared missed meal should print once with the affected people, not 100 times.
- **Daily Production Report:** one section per day; timing and meals, departments,
  cast/crew exceptions, notes. No rates, costs or private payroll notes by default.
  Add planned versus completed scenes, pages, delays and pickups only after actual
  progress is captured; never print scheduled work as completed.
- **Payroll Review:** separate opt-in design with assignment, paid start, wrap,
  deducted breaks, regular/OT hours, rate source, tier amounts and missing terms.
  Template defaults are not access controls. Settle financial visibility and export
  permissions before distributing payroll details.

**Resources beyond cast and crew.** Use the existing Call Times category
configuration for vehicles, equipment, animals and custom elements. Include
scene-derived and manually added items once each. Current `elementCallsOfDay`
skips categories without configured stages, even when Day Manager shows a
first-scene time. Keep that scheduled collection compatible. A reportable
resource must remain visible if it has actuals but no stage chain, including
after a schedule change. Use one shared day roster lookup across the UI and
report resolver; preserve category-qualified identities across renames.

- Keep planned stages separate from recorded arrival, ready and release/return.
  Example: picture car due 08:00, arrived 08:15, ready 08:40, released 17:10.
  Show planned vs actual, late/unused/early release and notes. Do not infer
  production delay or billable time from lateness alone.
- Offer **Track on report** by category with a day-specific exception. Show only
  tracked resources in a compact group alongside the day's Call Times. Use
  `SearchMenu` for Add and `PickerField` for bulk category assignment. Keep
  ordinary set dressing out of the daily checklist unless explicitly selected.
- Give Reports Designer a day-scoped resource table/repeater with category,
  name, Board ID, planned stages, actual arrival/ready/release, variance and
  notes. Reuse existing call attributes. A vehicle and its driver are distinct;
  no automatic labor OT, meal rules or rental charges for an object.

**Design gate:** prototype one normal day and one difficult day (late wrap,
interrupted meal, absent rate, same person in two roles). Review at 1440/1024/768,
keyboard and touch, with 150 people and long departments. Verify a multi-page
print with repeated headers, a partial day, overnight shifts and a corrected day.
Do not implement until owner approves.

**Decisions:** release scope (time report vs full progress report), day confirmation
and revision policy, financial visibility. Confirm proposed pay defaults using a
worked example before implementation; leave automatic payroll reconciliation for later.

### Day history and report totals

**Three views, same selected day.** Day Manager holds the evolving plan. Call
Sheet is the communication sent to cast and crew, with numbered issues. Daily
Report compares actuals to a named plan revision. Keep the Manager usable
without either document. Crew → Report and a future review view read the same
actuals. One edit path; never infer history by rendering today's schedule.

**Capture at issue or start, not just at wrap.** Issuing a call sheet freezes
that revision's facts and the document as issued. Starting a report references
the applicable issue or captures the current plan explicitly if there was none.
If only a later plan is available, mark the baseline as reconstructed. Allow
later issues to be compared without replacing the original. Do not silently
rebaseline an open day or replace completed work on reschedule.

Preserve a stable production-day identity across renumbering, swaps, version
changes and rescheduling. A date, mutable day number or daybreak alone is not
a historical key. Keep the governing daybreak for live day details, but retain
issued/confirmed records independently of current rows and schedule trash.
Include day identity, unit, original date, revision and relevant stable scene and
assignment references plus the display facts needed to reproduce history.
Review lifecycle and storage costs before implementation; no whole-project copies.

**Progress example:** Day 12 planned scenes 14 and 15. Scene 14 completed;
15 partly shot, 16 added and completed. Day 12 retains those facts when 15
moves to Day 13. Report partial work as a dated contribution against the same
scene identity. Never sum the full page count for 15 twice. Carry-forward is a
reviewed scheduling action; no automatic second scene row or calendar edit.
Record first, reconcile remaining work later. Do not add percentages unless
the coordinator can supply meaningful measurements.

**Report totals:** expose common computed fields first, then a reusable
Summary picker in Free Table cells, text tokens and table footers. Use the
existing field registry and resolver, not spreadsheet cell coordinates. Example:
Sum → Crew of this day → OT cost. A table footer follows that table's filters
and groups; a free cell names its scope (this day, specific filtered table or
the selected report period). Make the scope visible in the designer. Aggregate
numeric cents, minutes or eighths before formatting, never printed strings.
Never add currencies without a common conversion basis. Keep zero, missing and
unreported distinct. Sum leaf assignments OR their day totals, never both;
pagination and repeated headers must not multiply results. Use recorded reports
for historical period totals, not only current scheduled days. Verify reprints,
corrections, filter changes, multiple units and partial payroll data.
