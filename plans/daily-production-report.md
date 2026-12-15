# Daily Production Report — Day Manager, actuals, overtime and reporting

**15 December 2026 · RM-361.** Waves 0 to 2 shipped locally. Wave 3 approved for
an isolated branch only; no merge or deployment. This supersedes the earlier
audit sketch and roadmap options. Keep 142 parked.

### Wave 3 owner decisions (take precedence over earlier proposals below)

- Crew starts at the slot call including precalls. Cast starts at Arrival.
  A profile can select another stage. Individual reported start wins. Deduct
  verified unpaid break time only. Flag unknowns and missed meals, no penalty.
- Guarantee the negotiated day. Crew starts at 10h with 1.5× after 10h and
  2× after 12h; cast 8h with 1.5× after 8h and 2× after 10h. Hourly pays
  worked time unless guaranteed. Flat pays once per assignment without OT.
  Exact minutes by default, configurable rounding, one money rounding per
  assignment, independent divisor and thresholds, no automatic 6th/7th premium.
- £500/10h pays £500 at 8h and £650 at 12h. Seven extra minutes at
  £50/h × 1.5 cost £8.75. Resolve duplicate assignments explicitly.
- Day exception > individual > department > project. Use one clear linked
  person-specific hourly/day Budget rate or explicit agreement. Capture the
  source and terms for history. Never write back to Budget.
- Show time first, opt in to costs. Ordinary production prints omit money.
  Shared project readers can still access project data.
- Retire the old editor and Post to Expenses. Preserve historical data and
  existing payments. No replacement legacy editor or retroactive pricing.
  Draft estimates stay separate from confirmed OT and every ledger total.
  Confirmation and printing follow the engine checkpoint.

### Waves 4 to 6 owner decision

Editors can confirm after explicitly reviewing missing facts, including missing
rates. Block contradictory times. Disclose unpriced work separately from known
subtotals. Freeze the report, terms and calculations on confirmation. Require a
reason to start a correction, retain each revision and count only the latest
confirmed version in totals, including while a correction is open. Use these
records for historical and weekly printing. Scene progress stays parked.

## 1. Product decisions

The coordinator should be able to report a normal day for 150 people by confirming
the day's actual times and meals. Only exceptions should require individual edits.
Tomorrow's revised stripboard must never rewrite what was planned or achieved today.

| Surface | Purpose | What it owns |
| --- | --- | --- |
| **Day Manager** | Organize the working day | Live schedule-derived details, calls, crew, locations, scenes, breaks, resources and notes. Keep and improve this workspace. |
| **Call Sheet** | Tell people what is planned | Existing call-sheet design, daily content and distribution. Remains a separate document. |
| **Daily Report** | Record what happened against the plan | Entry screen using the Day Manager card language. **No Entry/Document switch, embedded designer or second layout editor.** |
| **Reports Designer** | Decide how to present the data | Reusable project designs, fields, tables, repeaters, summaries, preview and print. |

**The historical boundary is confirming Start Daily Report.** Before the first
write, the coordinator explicitly confirms the plan to keep. Merely opening,
printing, editing a call sheet, changing a date or reaching midnight does not
create history. Issuing a call sheet is not a prerequisite. Starting the report
and later confirming its actuals are two different actions.

**Owner direction:** keep these jobs distinct; use a native entry screen and
Budget-style print menu; include crew, cast and other called elements; model
break exceptions and turnaround; prefer a Budget rate with an individual option;
make terms configurable. Preserve historical comparisons. Discuss detailed scene
progress before building it.

Apply the owner decisions above. Treat worked examples as tests of the
configurable starter terms, not universal employment rules.

## 2. Navigation and first-use flow

Keep the existing Production → Day Manager destination, day selector, project
chrome and history-backed navigation. Next to Manager and Call Sheet, offer
**Daily Report** for the same day. Preserve the selected day and each view's
scroll/focus when switching. On a narrow screen use the existing compact
navigation pattern. No new top-level tab. Support deep links and existing pop-outs.

1. Open Daily Report. Show a read-only preview of today's plan and its source
   (shoot date, day label, unit if present, schedule/calendar versions). If a
   report already exists, open it. Never auto-create another on version switch.
2. **Start daily report** opens a kit confirmation:

   > **Keep today's plan and start reporting?**\
   > Day 12 · 15 Dec · Main Unit · Schedule v03\
   > This saves the current calls, people, resources and scenes for comparison.
   > Later schedule changes won't change that record.\
   > **Cancel** · **Start report**

   The first attempted edit from another entry point must pass the same gate.
   Cancel leaves no data, history entry or queued write. Check the source revision
   again on confirmation; if a peer changed it, refresh the preview and ask again.
3. In one atomic action save the baseline and create a **Draft**. Capture what
   the coordinator actually saw. If starting late, label the capture time and
   source honestly. Do not claim the plan is the original issued call sheet.
4. Edit actuals. Follow Lemon's commit-on-blur/picker conventions, undo and sync;
   no Save button per field. A proposed **Use planned times** shortcut must list
   what it fills, fill only unreported values, and never overwrite exceptions.
5. **Review** shows missing facts and exceptions with jump-to-row links. Missing
   rates must not block recording hours. If costs are incomplete, show a known
   subtotal and the missing count, never an apparently final zero.
6. Proposed **Confirm report** freezes the actuals, applied terms and calculated
   results as revision 1. A deliberate correction creates a new draft referencing
   that revision; retain the previous confirmed version and reason. No silent
   recalculation of confirmed history. Draft print is clearly marked Draft.

### Regenerate from the current day

When the live plan changes, offer **Plan changed → Review changes** and keep
**Regenerate daily report…** in the report menu. Never regenerate automatically.
Show the source date, unit and version, then compare the report's saved plan
with the current day. If the day moved or the match is ambiguous, require the
coordinator to verify the source. Opening this comparison makes no changes.

Offer two choices:

- **Keep recorded values** (default). Refresh the plan in a new draft revision.
  Carry over actual times, attendance, exceptions, notes, progress, report-only
  additions and explicit agreements. Keep the distinction between inherited
  and explicit values. Don't turn a revised scheduled time into an actual.
- **Start fresh.** Use the current plan with blank actuals and no report-only
  changes. Show how many entries will be set aside and require explicit
  confirmation. Keep the previous revision available for recovery.

**Preview before applying:** group changes into Updated, Added, Removed and
Needs review. Show old → new values and the proposed outcome. Match by stable
assignment, scene, resource and break identity, never by name or position.
New rows start unreported, even if the day was previously marked complete.
Removed rows with recorded work stay visible as **No longer scheduled**;
retain their actuals and count them once. Flag replacements, split roles,
changed inheritance and conflicting matches for review. Never transfer one
person's hours to a replacement. Keep agreed pay terms; show any resulting
changes to hours, costs and warnings before applying.

Example: Anna's planned call moves from 08:00 to 09:00. Her recorded 08:10
arrival stays 08:10. Theo replaces Ben, who worked two hours: Theo starts
blank, Ben keeps his two hours. The original plan remains available alongside
the revised comparison. **Cancel** leaves the report exactly as it was.

Apply as one undoable revision on the same report, not another production day.
Recheck both the plan and report revision before writing; refresh the preview
if either changed. Preserve prior drafts and the original baseline. A confirmed
report requires the correction flow; its last confirmed revision remains the
one used for official totals until the replacement is confirmed. Never count
both revisions or change an earlier reprint.

## 3. Entry screen and interaction design

```text
Production / Day Manager       ‹ Day 12 · 15 Dec ›   Manager | Call Sheet | Daily Report

Daily report   Draft     Plan: v03 · captured 07:15       Reports ▾   Review day
──────────────────────────────────────────────────────────────────────────────────
Day summary              Planned       Actual
General call               08:00        08:00       42 crew · 6 cast · 3 vehicles
Wrap                       19:00        20:00       3 exceptions · 2 missing rates
Lunch                      60 min       45 min ▾    + Add break

▾ Crew                                   [ Find person… ]      Profile: Crew ▾
  ▾ Camera · 8                Wrap 20:30      Lunch Missed ⚑      14h 30m OT
    Role          Person      Start    Finish    Break    Worked    OT      Cost
    Operator      Anna        08:00    20:30      —       12:30    2:30     …
    1st AC        Theo        08:00    19:00     30m      10:30    0:30     …
  ▸ Lighting · 12             Wrap 20:00      Lunch 45m
▸ Cast                       6 reported
▸ Vehicles & resources       1 late arrival
▸ Exceptions & delays        3 to review
▸ Production notes
▸ Progress                   Later phase; not a placeholder at release
```

Illustrative data only. The top strip shows **elapsed day duration** separately
from **summed person-hours**. Default columns prioritize recording time. Financial
columns are optional, permission-aware and available in a cost view of the same
rows. Keep the coordinator's tab order logical and headers visible on a long day.

- Reuse the Day Manager registry, section shells and roster grouping. **One
  reporting component**: Daily Report shows the report lens. Crew's proposed
  Calls / Report `Seg` may expose that same lens in Manager or take the user to
  the matching Daily Report section. Never maintain two drafts or two rosters.
  The Daily Report itself always opens in entry mode.
- Retain department order and role context. Search by person, role or department,
  collapse groups and filter to exceptions/unreported. Selecting an exception
  expands its parent, scrolls to it and focuses the relevant field.
- Distinguish **planned**, **inherited actual**, **explicit actual**, **not
  reported**, **didn't work** and **unknown rate** with text and accessible
  labels, not color alone. Show “From Camera · 20:30” on focus. A visible
  “Use department time” reset clears just that override.
- Keep scheduled and actual times visible together where decisions are made.
  An actual clock editor starts with a clock, never an unexplained `-1h`.
  Explain abbreviated stages; show resulting times beside leads in settings.
  Show next-day wraps with `+1 day`, including on touch and print.
- Late arrivals, replacements and extra resources are actual rows marked
  **Added on day**. An absence retains the planned row, with no paid hours
  inferred. Report-only changes do not reschedule, edit the issued sheet or
  overwrite a person's standing deal.

### Native UI-kit contract

| Task | Reuse | Rules |
| --- | --- | --- |
| Navigation and modes | `PageToolbar`, kit `Seg` track, `go()` | Preserve route/history, day and focus. Avoid nested mode switches. |
| Find person, profile, linked rate or resource | `SearchMenu` with expandable trigger | The button/value **morphs into the focused search textbox**; one search, grouped results, Escape restores trigger. Rate results show account, version, person, amount, currency and basis. |
| Assign values to several people/categories | `PickerField` | Draft multi-selection; one Apply with count, one undo; preserve existing exceptions by default. |
| Manage OT profiles | `ItemManagerDropdown` like `BudgetVersionMenu`, `MorphActionField` where appropriate | Create, duplicate, rename, select for editing, retire. Selecting for editing never assigns a profile to the day. |
| Set clock/duration | Existing `TimeField` in absolute mode, `DurationField` | Touch keypad, validation, inherited source, clear/reset. Do not use integer-only number fields for rates or hours. |
| Meal presets, row actions and print | Kit `DropdownMenu` | Quick choices, keyboard access and existing nested-card morph. No extra search input or hover-only path. |
| Roster and resources | `CrewRosterEditor` grouping, `InlineGlideTable`, shared cell roles | No editor for calculated cells; copy permitted. Distinct focus, touch actions, no jump on hover. |
| Profile rules and exception detail | Project-themed `Modal`, `ModalFooter`, shared inspector rows | One primary action. Reuse kit theme, focus management and overlay morph. No modal per person for ordinary edits. |
| Long-list filtering | `MorphSearchField` / existing filters | Filtering visible rows differs from selecting a record. |

Use the canonical design manuals and shared primitives, not replicas. Review
1440/1024/768 widths, touch, keyboard, long labels, 150 people, empty states,
locked/viewer inspection and pop-outs before approving a prototype.

## 4. Historical identity and data ownership

**Live planning remains unchanged.** `ScheduleVersion.rows` owns ordering;
the governing DAYBREAK above a section owns live `daybreakMeta`, pinned for
Day 1. Reuse `dayView`, `dayMeta`, `dayCrew`, `callTimes` and the existing
overtime engine to resolve the plan. No additional stripboard containers,
duplicate scenes or parallel overtime ledger.

**Proposed durable record:** project-level daily reports keyed by generated
report IDs, with a stable production-day association and optional unit. Use
source schedule version, calendar version, governing row ID, original date and
day label as provenance, not the sole identity. A mutable row ID, chrono day,
date or active version alone cannot survive all swaps, deletions and copies.
Validate this design against real day-rotation behavior before writing schema.

| Part | Persist | Never infer later from |
| --- | --- | --- |
| Identity | Report/day IDs, unit if present, creation time, source IDs, display date/day label, status, revision | Current schedule position or date alone |
| Immutable plan | Resolved calls/stages, scheduled breaks/wrap, roster and assignments, resources, locations, scenes and planned page eighths, names/labels needed for reprint | Current crew template, cast names, script revision or live call chain |
| Draft actuals | Sparse day/department/assignment changes, attendance, break facts, resource events, exceptions, additions, notes | Planned values standing in for actuals |
| Terms | Explicit rate source, budget version/line, agreed overrides, unit/currency/FX basis, profile version and applicable terms | Whichever budget happens to be active at print time |
| Confirmed revision | Resolved facts, calculation inputs and result breakdown, missing information, confirmation metadata and correction lineage | A future formula engine, revised terms or current schedule |

Only capture necessary facts, not a full project copy per day. Keep references
for navigation **and** display snapshots for deleted/renamed records. Stable
assignment IDs distinguish two roles held by one person; detect double counting.
Preserve Board ID as displayed at capture, never use a mutable cast Board ID or
element name alone to join historical rows. Live cast still uses Board IDs and
other elements their canonical keys.

### Schedule changes after capture

- Move a scene to tomorrow: keep it in today's baseline; tomorrow's live plan
  changes. Show an optional **Plan changed** comparison; accepting an addition
  or recording a cancellation never replaces the original plan.
- Reorder, swap, renumber or delete days, including Day 1: retain report and
  original label. Resolve explicit links; ambiguous matches require a user choice.
  Provide a report history lookup even when the original day no longer exists.
- Duplicate a schedule/calendar or copy a day: copy planning settings only by
  default. Never clone actual hours, payroll, confirmations or posted stamps.
  No second report just because the active schedule changed. Distinct units can
  have separate reports for the same date.
- Standard edits use narrow store actions, undo and sync. Generate IDs and times
  on the actor, never independently in replay. Atomically guard duplicate starts
  and stale confirmation; concurrent edits to separate people must not replace
  the whole day's actuals. Preserve in-flight edits and locked/viewer rules.
- Assess storage cost, retention, offline recovery, Drive/cloud import/export
  and room compatibility. New actions need union, allowlist, bridge, worker
  tests and coordinated deployment. No deployment during planning.

## 5. Recording time, lunch and exceptions

**Inheritance is per field.** Person → department → reported day actual for
wrap and shared meals. Clearing returns to the parent. Overriding lunch never
pins wrap. Scheduled times are suggestions until explicitly adopted. A changed
general call must not erase a camera precall or a cast member's distinct arrival.

**Paid start:** default crew to resolved slot call including precall; cast to
Arrival if present. Profiles choose Pickup / Arrive / HMU / On Set / another
configured stage. A reported individual start wins. If the chosen stage is
absent, request a start rather than silently using day call. Separate the
operational time from the contract's paid start. Keep original planning data.

**Break UX:** show scheduled lunch beside **As planned / 30m / 45m / 60m /
Missed / Other**. Allow total minutes without demanding a timesheet. Expand for
actual start/end, interruption, additional breaks, reason and optional note.
Record paid/unpaid treatment via profile, independently of whether a break
occurred. Do not infer a scheduled hour was taken. Unknown is not zero.

- Day: 08:00–20:00, lunch planned 60m, actually 45m → 11h15 worked if unpaid.
- Camera missed lunch → 12h worked. Flag Camera once with affected names.
- One assistant took 20m interrupted → 11h40 if all 20m deductible. Resetting
  that person restores Camera's missed lunch, not the day's 45m.
- Do not deduct a break outside someone's shift, overlap two deductions or
  count a total and intervals twice. If a duration alone cannot establish
  eligibility or lateness, request the interval or mark it unverified.

**Flags, not automatic penalties:** missed/short/interrupted/late meal, missing
wrap, conflicting times, early departure, unreported person, extra hours,
missing or ambiguous pay, incomplete resource report, rest shortfall. Group
shared issues, distinguish missing facts from warnings, show trigger and affected
people, jump to correct or acknowledge with a note. Do not suppress the fact
when acknowledged. A flag alone never creates an expense.

**Turnaround:** compare the last reported release to the next applicable paid
call for the same person, across roles and dates, using production timezone and
explicit overnight offsets. Example 23:30 → 06:00 = 6h30 rest, 4h30 short of
an illustrative 11h profile. Show live warning on tomorrow's plan. Recalculate
the warning if tomorrow changes without rewriting today's confirmed facts.
No next call means unknown, not a violation. Check DST and multiple units.

## 6. Vehicles, equipment and other called elements

Reuse category stages, first-scene calls and manually added day elements.
In Call Times category defaults offer **Track on Daily Report** and allow a
one-day addition. Default to relevant called categories; never require checking
every prop. Include custom categories. Use a shared category-qualified roster;
deduplicate scene and extra elements, preserve entries without configured stages.

Example: picture car due 08:00 → arrived 08:15 → ready 08:40 → released 17:10.
Show scheduled and actual stages, variance, unused/no-show, notes and relevant
flags. Equipment may use delivery/collection, a location access/handback. No
assumption that a late arrival caused an equal production delay. A vehicle and
driver are separate. No personnel overtime on an object. Rental surcharges are
a future commercial feature, not implicit labor calculations.

## 7. Profiles, pay and Budget

**Production settings → Overtime Profiles**, reachable from the Report header.
Library can link to the same manager, not a competing policy editor. Provide
Crew and Cast starting profiles and a flat deal example. Use the kit manager
for maintenance; the searchable assignment control is separate.

Proposed editor sections: **General** (paid start, guarantee, rate basis),
**Overtime** (thresholds, multipliers, rounding), **Breaks** (deductions and
review flags), **Turnaround** (minimum rest). Show a live worked example and
affected people before a change. Retire referenced terms instead of deleting
history. Profile source is visible at each level. Proposed order: project
default → department → individual agreement → explicit day exception.
Preserve legitimate existing project/day/department/person exceptions during
migration; settle conflicts between old and new precedence explicitly.

**Rate source:** default to one unambiguous linked Budget line with a usable
hour/day basis; allow an explicit individual agreement instead. Show both amounts,
unit, currency, version and source. Selecting a different basis does not rewrite
the estimate or silently update the person's profile. Explicit “copy rate” can
be considered later. Never infer a rate from a line total, multiple candidates,
role-only links with several people, lump sums or free-text booking data.
Do not equate missing with intentionally unpaid. Preserve cast MMS fields.

**One engine** in `src/lib/budget/overtime.ts` for screen, Cost Report, print and
exports. Calculate each paid assignment separately, then aggregate. Use integer
minutes and money in minor units; separate gross span, deductions, worked minutes,
paid guarantee, regular time, OT bands, additional compensation and full cost.
Make rounding point explicit. Never charge straight time twice for OT minutes.

Worked proposal: £500 per 10-hour day, 08:00–20:45, 45m unpaid → 12h worked.
£50 hourly equivalent × 2h × 1.5 = £150 OT; £650 total. No automatic sixth/
seventh-day multiplier. Configurable tier thresholds must cover the whole OT
interval without gaps/overlaps. Changing a threshold must not silently change
the negotiated day-rate divisor. Show “Flat deal” rather than unexplained zero.

**Cost Report:** first release shows **Computed OT** as a separate memo scoped
to confirmed reports in the selected period/as-of date. Show draft/partial
estimates separately. Exclude from Actual, Committed, ETC, EFC and variance.
Remove Post to Expenses. A genuine payroll invoice enters Actual through Expenses
once. Show linked-line attribution only where unambiguous; unmatched costs count
once at day level. Never add linked and aggregate totals together. Keep earlier
posted payroll expenses and provenance intact; flag possible duplicates for review.

Later, only with explicit reconciliation: if £600 extra OT is estimated and
£400 is matched to actual payroll, at most £200 remains for forecast, and only
if not already included in ETC. Never offset a whole payroll invoice by guesswork.

## 8. Print, project templates and Reports Designer totals

**Daily Report → Reports ▾ → choose template → Print / Save as design**, following
`src/components/budget/BudgetReportsMenu.tsx`. Include applicable saved project
designs and open them in the existing Designer for editing. Use existing preview,
print, pagination and export plumbing. Default to this report/revision, allow a
selected date range and unit. No requirement to design a template before printing.

Two starter templates:

1. **Daily Production Report** — header, status/revision, planned vs actual
   times, meals, department summaries, cast/resource exceptions, delays, notes
   and later scene progress. No individual pay or private notes by default.
2. **Payroll & OT Review** — paid start, release, deductions, payable hours,
   agreements, tiers, currency, costs and missing rates. Financial visibility
   needs actual permission and export enforcement; hiding columns isn't access control.

Use `reportData.ts` collection resolution, `reportFields.ts` field registry,
`reportBlocks.ts`, `reportTemplates.ts`, `reportGrids.ts` and the existing block
tree. Preserve scheduled field meanings. A historical report must resolve even
when the live `days` list has changed. Provide a **reported days** source or
equivalent explicit historical context; reuse existing day children only when
bound to that context. Never silently fall back to current crew or schedule.

```text
Repeat: Reported days (selected period and unit, one chosen revision per day)
  Header: day · date · unit · status · plan revision · report revision
  Free Table: planned / actual / variance
  Departments table: wrap, meal, headcount, OT person-hours
  Crew table grouped by department; optional subtotals
  Cast table · Resource table · Breaks · Exceptions · Notes
  Later: planned scenes and actual work
Period summary outside repeat
```

Expose scalar attributes for day totals, actuals and variance. Reuse existing
`crewOfDay`, `departmentCallsOfDay`, `elementCallsOfDay` fields where meanings
match. The latter currently skips categories without stages; cover manually
reported resources and cast with no scheduled scene. Add scoped collections for
break intervals and grouped exceptions. Add resource/cast/work collections if
existing collections cannot represent the report's historical population.
Include ready-to-insert **Total OT hours / Total OT cost / Missing rates** fields.

### Reusable Summary control, not a spreadsheet inside Free Table

Today the designer has predefined smart totals, no generic block aggregate.
Build common fields first. Next offer **Insert → Summary** in Free Table cells,
text tokens and table footers using the same typed evaluator and picker.

- Choose **Sum → Crew of this reported day → OT cost**. Show scope, optional
  department filter, units and a preview. For a table footer use that table's
  filtered rows; for group footers use the group. For a free cell explicitly
  choose this day, current group, a referenced table or report selection.
- First operations: Sum and Count; later Average, Min, Max and Distinct Count
  where meaningful. Permit numeric fields only for Sum, never clock times,
  strings or formatted currency. Use raw minutes, cents and page eighths.
- Sum across all matching rows before pagination. Never add printed page
  subtotals, repeated headers or a department plus its member rows. Example:
  Camera £375 + Sound £75 = day £450. Camera-only filter → £375. Missing rates
  → “£375 known · 1 unpriced”. Do not combine currencies without a conversion basis.
- A weekly total uses one selected revision per report, not every correction.
  Separate people, assignments and person-hours. Preserve old saved designs.
  Keep period totals independent of what a user collapsed in the entry screen.

## 9. Production progress — separate decision before implementation

Keep **planned scope**, **work performed** and **remaining scheduling decisions**
distinct. Day 12 planned scenes 14, 15 and 16. Scene 14 finished, 15 partially
shot, 16 rained off, 21 added. Tomorrow the AD reschedules 15 and 16. Day 12
must still display all three planned scenes plus 21 as additional.

Proposed states: Completed / Partial / Not shot, plus an independent Additional
marker. Optional completed pages in eighths, reason and notes. A partial scene
can have contributions on multiple days against one scene identity. Three planned
pages minus 1⅜ completed leaves 1⅝, not a full three pages tomorrow. Record
unknown progress honestly. Avoid duplicate page counts on pickups or reshoots.

Offer **Review remaining work** for the AD. No automatic new scene, second
SCENE row, stripboard move or silent script revision. Before building, decide
how to handle split scenes, revised scripts, reshoots, multiple units and pages
that cannot reasonably be measured. No shot management implied.

## 10. Migration, delivery and release gates

**Baseline evidence** in `plans/astra-budget-ux-audit.md`: one duration applied
to everyone, unpriced tier gaps, repeated posting double-counts Actual, decimal
policy entries truncated, missing numeric cast pay and weak override visibility.
Treat these as explicit regression cases. Do not fix G piecemeal before decisions.

- Read `AGENTS.md`, `docs/{BUDGETING,BUDGETING-SURFACES,STORE-AND-SYNC,
  SCHEDULING-STRIPBOARD-DAYBREAKS,DAY-TYPES-AND-CALENDAR,REPORTS-DESIGNER,
  REPORTS-TOKENS-AND-TABLES,DESIGN-LANGUAGE,UI-PRIMITIVES,TESTING}.md`
  and relevant kit manuals. Check live integrations and roadmap before work.
- Today actuals live in `DayMeta.overtime` and `OvertimeSection` is standalone.
  Preserve legacy actuals, overrides, historical policies, posting stamps and
  expenses. Offer explicit review/import of legacy data with provenance; never
  invent a historical plan or retroactively apply new rules. Stop writing legacy
  actuals after cutover; do not leave two editable authorities. Keep policies
  needed to explain old calculations. Protect restored/trashed versions.
- Transition `src/components/production/day/{DayManagerPage,daySectionRegistry,
  CrewRosterEditor,CopyDayModal}` and `sections/{CrewSection,CallTimesSection,
  OvertimeSection}`. Replace the legacy OT card, posting dialog and expense
  generator only after compatibility is proven. Reuse `OvertimePolicyModal`
  concepts, `dayMeta.ts`, `dayCrew.ts`, `dayView.ts`, `callTimes.ts`, Budget
  schedule links, `costReport.ts` and the existing Reports Designer. Never remove
  generic expense actions required by legitimate expenses.

| Wave | Deliverable | Acceptance before advancing |
| --- | --- | --- |
| 0 | Owner-approved prototype using disposable data | Normal day, missed meal, late vehicle, two roles, unpriced cast, narrow screen; approve hierarchy and wording. |
| 1 | Start gate, durable identity, baseline and regeneration | Cancel no writes; start once; test both regeneration choices, replacements, removed work, undo, day swaps, deletion, reload and peer races. |
| 2 | Entry, time inheritance, meals, resources, flags | Normal day requires no per-person typing; exceptions/reset, overnight, missing starts and touch all work. |
| 3 | Profiles, rates, OT engine and memo | Owner-approved math, decimals, guarantees, tiers, flat pay, duplicate roles, incomplete rates, no posting or double count. |
| 4 | Confirmation, corrections, turnaround | Frozen reprints and explicit revisions; tomorrow's call changes live rest warnings only. |
| 5 | Two templates, fields, repeaters and common totals | Print one day and weekly selection; legacy designs, page breaks, scoped costs and permissions verified. |
| 6 | Reusable Summary picker and footers | Filtered, grouped, multi-page totals agree across free cells, tokens, print and export. |
| Later | Scene progress and payroll reconciliation | Separate owner decisions; do not block the first useful daily report. |

Keep one writer per shared seam. Split into linked roadmap packages at approval;
do not dispatch a swarm against overlapping files. Verify with Vitest for money,
time and history; browser tests for silent writes, undo, persistence, print and
permissions; manual visual review for spacing and touch; full lint, suite and
room checks before release. Include real legacy and high-volume projects.

**Resume here:** follow the wave gates and decisions at the top. Progress
tracking and payroll reconciliation need separate owner decisions.
