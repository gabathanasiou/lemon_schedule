# Master request for Astra — Budget, formulas, Glide, agents review + overtime redesign

You are working in the Lemon Schedule repo (`lemon_schedule`). Start by reading
`AGENTS.md` and the budget/design manuals it points to (`docs/BUDGETING.md`,
`docs/BUDGETING-SURFACES.md`, `docs/BUDGET-GLIDE-DECISIONS.md`,
`docs/DESIGN-LANGUAGE.md`, `docs/UI-PRIMITIVES.md`, `docs/TESTING.md`, plus
roadmap items 334, 361 and 396–415). **Investigate first — verify everything
against the current code yourself; don't take this brief's assumptions as
findings.**

The following is my request list. Treat A–F as work to investigate, plan and
deliver (following the repo's roadmap process — check for an existing open item
before creating one). Treat **G (Expenses / Overtime) as investigation and
discussion only**: I want your proposed design and your questions before any
implementation.

## A. Formula system — revamp and enhance

The formula experience needs to be genuinely good, not just present:

- **Autocomplete** everywhere formulas are typed (Budget line Qty/Rate/X,
  globals, Library, and the Glide grid itself). Check what exists today
  (`FormulaField`, `formulaBook`, caret suggestions) and where it falls short.
- **Glide**: formulas should be authored/inspected comfortably in the budget
  sheet, not only in modals. Investigate how editing a formula directly in a
  Glide cell should work.
- **Pressing `=` in a Budget cell should start formula editing** — like a
  spreadsheet. Work out the cleanest way to enter/commit/cancel it, how it
  interacts with the existing cell editor, paste, undo and calculated cells.
- Review the formula language/registry as a whole: symbols, descriptions,
  discoverability, the formula book, errors (`#REF!`, `#CYCLE!`, etc.), live
  result display, and whether line references or more functions are worth
  proposing (separate proposal from the UX work if it's a bigger change).
- Keep the existing arithmetic engine/rounding/integer-cent semantics intact
  unless a change is explicitly justified.

## B. Linked quantity — visible link affordance in Budget cells

When a line's Quantity is linked to the schedule (or another source), the
budget cell should show a small **link icon inside the cell**, styled like the
little dropdown/chevron/disclosure glyph already used in the sheet. Pressing it
should do something useful — investigate what the right interaction is (e.g.
open the source/schedule info, show schedule qty vs override, offer
follow/pin/unlink). Keep it consistent with the effective-quantity rules and
the pin/follow/locked semantics from items 397/411.

## C. Double-click editing / info affordance

Audit every Budget surface for this gap: can I double-click a **category name,
account name, or description** to edit it? Right now I apparently can't.
Review the category rail, account/category header rows, Glide cells, line
description, and the line/node dialogs, and establish one consistent rule:
double-click edits where the value is editable inline, or opens the
details/info dialog where that's the right surface; provide a clear
keyboard/action path too. No inert double-click targets and no accidental dead
zones.

## D. Review all recently merged agent work

Several agents have landed changes (budget navigation 406, line/account/category
dialogs 408, expenses ledger 409, linked quantity 397, expense allocation 398,
money parsing 396, element manager 404, element breakdown 412, and the
budget-glide integration branches). **Review all of that work** against:

- the roadmap requirements and stated intent,
- the design standards and shared primitives (`docs/DESIGN-LANGUAGE.md`,
  `docs/UI-PRIMITIVES.md` — no duplicated logic, no monoliths, reuse kit
  components),
- correctness (data loss, silent money errors, undo, persistence, locks,
  permissions, keyboard/touch, pop-outs),
- tests and docs updated where behavior changed.

Fix what is clearly broken or inconsistent; list anything that needs my decision
or larger rework instead of quietly rewriting it.

## E. Budget Library — check it looks good and works

Go through the whole Library (`BudgetLibraryView` and every section and editor:
General, Overtime, Fringes, Groups, Globals, Units, Currencies, Markups +
their dialogs/modals). Check visual quality, alignment, spacing, light/dark,
narrow widths, empty states, whether every control actually saves/persists,
calculates correctly, respects version lock and read-only/viewer permissions.
It should feel polished and coherent — item 410 is open for its navigation, so
align with that.

## F. Group colors — what are they for?

The budget groups define colors (`DEFAULT_BUDGET_GROUPS` and the Groups
editor), but the colors aren't displayed anywhere in the product. Either give
them a real, visible purpose (chips/badges in the line modal, Groups column,
sheet rows, Library, reports — whatever is most useful) or clean up the dead
data. Investigate where group colors would genuinely help the user
distinguish ATL/BTL/Post/Other/custom groups, propose the best placement, and
implement it if it's clear.

## G. Expenses + Overtime — investigate, redesign, then discuss with me

**Do not implement yet. I want your findings, a concrete design proposal, and
your questions first.**

The current overtime implementation (posted as expenses, separate overtime
section/table/modal, 6th/7th-day multipliers, etc. — see roadmap 358/361 and
`lib/budget/overtime.ts`) does not match what I want.

What I'm after, in real life: production coordinators report at the end of each
day how the day went. The Crew card/table should have **two modes**:

1. **Calls / Timings** — today's existing crew call sheet view.
2. **Report** — end-of-day wrap reporting: overall day wrap time, per-department
   finish/wrap time, with all roles in the department inheriting the department
   time, and the ability to override an individual person's time. It should show
   hours worked, OT hours, and OT cost.

Same UX pattern as the existing call-times/resources inheritance: department
time is inherited, a person can be overridden, and the day has an overall wrap.
No separate overtime table, no duplicate crew list, no mandatory expense
posting just to record OT.

Investigate and answer:

- Best data model for per-day wrap actuals and overrides without a parallel
  overtime table (reuse/extend existing day meta/daybreak meta and the ONE
  overtime engine, or replace it if justified).
- How OT computes from actual wrap vs call, policy/rates/guarantees (crew and
  cast), department/person overrides, and what stays editable in the grid.
- **How OT connects to the Budget:** does it appear in the Budget/Cost Report as
  computed OT, actual expense, or a memo figure? How does it link to every crew
  person/cast member and their Budget-side cost/rate? How are real payroll
  amounts handled without double counting, and how does it show in the sheet /
  reports?
- How this supersedes or changes roadmap 361 and the 358 legacy surfaces.
- Files/components to remove, change or add, and what happens to existing
  project data (migration/copy-day/reports).

Come back with a written proposal (and open questions / decision points) before
touching code for G.

## H. Budget Glide — cell types and editability must make sense

Audit every cell in the Budget Glide sheet so its appearance matches its actual
behavior:

- Some cells (e.g. account/category/line rows) are selectable and get the blue
  selection rectangle, looking just like editable cells, but typing does
  nothing. Pressing Enter opens an editor, yet the edit doesn't save. That is
  confusing and wrong.
- Establish clear cell roles — editable, calculated, read-only, structural
  (headers/rollups/account lines), action (disclosure/info/trash) — and make
  selection, focus, the pop-out editor, typing, Enter, paste and the blue
  outline behave according to role. Non-editable or structural cells must not
  present an inert editor (or must be clearly non-editable and not accept
  Enter-to-edit / never appear to save); editable cells must save reliably.
- Investigate whether the root cause is our cell-role rules in the sheet/theme
  or a Glide fork limitation (editor/activation handling for structural rows),
  and if the fork needs a fix, follow roadmap 399's one-reproducible-patch path
  — don't patch `node_modules` or fork independently. Coordinate with roadmap
  item 400 (semantic cell roles + shared selection) and 397 (linked/pinned
  quantity cells must still look actionable).
- Verify across merged headings, collapsed accounts, rolled-up totals, locked
  versions and viewer/read-only state; check keyboard, touch and multi-select.
  Add coverage where a silent non-saving edit is plausible.

## I. Budget lines & line details — audit the model and the design

Audit the whole line model and line-detail design (not only the recent
dialog changes):

- The **data model** for budget lines and their details — what fields exist,
  which are derived vs stored (quantity source/override/pin, formulas, rates,
  overrides, multipliers, fringes, groups, currency, notes, schedule links),
  defaults, migrations, factories, and whether the model is coherent, minimal
  and matches how the UI presents it. Flag dead/duplicated fields or things
  that should be one source of truth.
- The **UX/UI design** of lines and line details — the Glide row, the line
  modal's tabs/panels (General, Schedule, Adjustments, Formulas), account and
  category dialogs, and how a line is read at a glance vs edited. Is the
  hierarchy clear? Are derived vs editable values obvious? Are headings,
  summaries and totals consistent?
- **Especially how linking looks and works**: schedule linkage, linked
  quantity, pin/follow/unlink, source display, schedule impact, and any other
  line links — is it immediately clear from the UI what a value is linked to,
  whether it's live/pinned/overridden, and what editing it will do? Check the
  sheet, the modal, tooltips/info affordances, locked state, and reports; make
  it obvious and consistent rather than hidden state. Remove or redesign
  anything ambiguous.

Propose and implement fixes where the intent is clear; list anything that
needs a design decision.

## J. In-cell action buttons — hover reveal and multiple actions per cell

In the Budget Glide sheet I added an **information button inside account and
description cells** — but it's visible at all times. Audit this:

- It should only be visible on **mouse hover** (and on the highlighted/focused
  cell — including keyboard focus/touch equivalent where hover doesn't exist),
  not permanently cluttering every row. Investigate whether this is a Glide
  limitation and, if so, whether our fork can implement hover-revealed in-cell
  actions cleanly. Follow roadmap 399's patch path if a fork change is needed;
  coordinate with 400 (cell roles, hover policy, action cells).
- Check whether the current Glide/breakdown setup supports **multiple
  different buttons/actions inside a cell** — e.g. info, trash/delete, link,
  or other icons living in the same cell (and across different cells). If it
  only supports one action today, investigate extending the cell model so
  several distinct actions can coexist per cell with clear hit targets,
  tooltips/labels, disabled/locked states, no layout jump on reveal, and no
  interference with editing, selection, double-click, drag/shift-range,
  right-click or scroll. Hover must not change layout or steal the click
  (iOS/coarse touch rules).
- Verify keyboard, touch (no hover), locked/read-only, peer presence, and
  narrow widths; manual visual checks plus targeted coverage where a click
  could hit the wrong action.

## Working rules

Follow `AGENTS.md` throughout: read the relevant manuals before editing, reuse
existing primitives, one source of truth, no monoliths, no speculative
abstractions, `npm run lint` before claiming done, full Playwright suite for
logic/data/store changes, manual numbered checks for purely visual items, update
affected docs + help content, and follow the roadmap/commit conventions
(`RM-<id>` in commit subjects, close items properly). Use worktrees/branches as
needed and keep the user updated when a decision blocks you.
