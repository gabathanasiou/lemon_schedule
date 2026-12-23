# Budget, Glide and manager design decisions

Status: agreed direction, 2026-12-14. Read before **330, 334 or 396–414**.
This records what to preserve and why. It does **not** claim the changes have shipped.

## Start here

1. Find your number in the index below. Read its section and the corresponding
   [roadmap](ROADMAP.md) entry for dependencies, files and acceptance checks.
   `rg -n '^## 400\.' docs/ROADMAP.md` finds item 400; substitute your number.
   If absent, check [the archive](ROADMAP-ARCHIVE.md). Do not restart completed
   work or take an item another agent owns.
2. Read [AGENTS.md](../AGENTS.md) and [Design Language](DESIGN-LANGUAGE.md).
   The roadmap owns sequencing and status. The domain manuals describe the
   current implementation. This record owns the design choices across items.
3. If choosing the first task, start with **396** for Budget or **399** for
   Glide. Coordinate one writer for the shared grid runtime at a time. Build
   shared behaviour before adapting individual screens.

| Roadmap | Decision and scope |
|---|---|
| 334 | [Budget](#budget): keep the calculation engines; simplify the workflow |
| 396 | [Money](#financial-correctness): reject ambiguous or invalid amounts |
| 397 | [Linked quantity](#financial-correctness): display and charge the same value |
| 398 | [Allocation](#financial-correctness): retain compatible expense links |
| 399 | [Fork](#shared-glide-runtime): one reproducible runtime across kit and app |
| 400 | [Selection](#selection-and-hover): cell roles, quiet headers, optional hover |
| 401 | [Multiplayer](#multiplayer): exact targets across different layouts |
| 402 | [Views](#views-and-copying): personal column manager and presets |
| 403 | [Copying](#views-and-copying): fast editing and whole-table copy in both modes |
| 404 | [Elements](#managers-and-breakdown): truthful sorting and efficient search |
| 330 | [Element Manager](#managers-and-breakdown): add Glide alongside Classic — **superseded by 434: Element Manager is Glide-only; Crew/Locations keep Classic/Glide** |
| 405 | [Crew and Locations](#managers-and-breakdown): shared workspace, both views |
| 406 | [Budget navigation](#budget): four peer tabs and fewer competing actions |
| 407 | [Budget and Cost Report](#budget): keep totals and variance in reach |
| 408 | [Line and node dialogs](#budget-dialogs): tabs only where density warrants |
| 409 | [Expenses](#budget-dialogs): focused ledger and quick entry |
| 410 | [Library](#budget): one settings section at a time |
| 411 | [Pricing](#financial-correctness): separate sync status from rate review |
| 412 | [Element Breakdown report](#managers-and-breakdown): summary plus full detail |
| 413 | [Glide Breakdown](#managers-and-breakdown): All by default, optional presets |
| 414 | [Schedule](#schedule): reproduce separately before changing the stripboard |
| 416 | [Selection and hover](#selection-and-hover): in-cell actions, keyboard-visible glyphs, cell hover default |

## Shared Glide runtime

Read [Glide Breakdown](GLIDE-BREAKDOWN.md) and [Glide API](GLIDE-DATA-GRID-API.md).
At audit time, Lemon and the sibling UI kit had identical `vendor/glide-data-grid`
builds. `vite.config.ts:141–147` selects the app's patched runtime and overlay.
The sibling `../glide-data-grid` checkout is not a proven replacement for
those patches. Compare against `vendor/glide-data-grid/README.md` before rebuilding.

- **Fork:** canvas painting, span geometry, hit tests and editor positioning.
  Prefer existing hooks; change the fork only where those hooks fall short.
  Keep runtime, types, CSS and the kit's DOM overlay compatible. Never patch
  `node_modules` or maintain independent fixes in the two vendor copies.
- **Kit:** reusable cell roles, visual tokens, hover options and controls.
  **App:** domain editability, row and column identities, preferences and presence.
  Share behaviour across full-page and embedded grids without forcing them
  into one sizing model. Preserve the separate DOM-grid experiment (327).

## Selection and hover

The local outline tells me what I can do. A peer outline tells me who is there.
Use the same capability rules for paint, keyboard, paste and fill. Start at
`src/lib/glideTheme.ts:4` and `src/components/InlineGlideTable.tsx:795–832`.

| State | Required treatment |
|---|---|
| Editable | Clear, thin focus outline. Keep the existing pop-out editor and **same** outline weight during editing. |
| Calculated | Subtle persistent surface even when idle; add a non-colour cue such as a labelled calculated header. |
| Read-only or locked | Muted, legible focus. Still navigable, selectable and copyable; no invalid fill affordance. |
| Linked with override | Identify the source but retain the editable cue where an override is allowed. |
| Hover | Consistent and optional per grid. Support off, cell and row; **default to cell** across all Glide grids, with row hover opt-in per surface. Off must preserve focus, clicks, tooltips and touch. |
| Column or range | Readable header, quiet tint and clear perimeter. Keep Shift selection, resize, fit and context actions. |
| Structural or action | Preserve category bands. One outline for a directly focused merged heading. Disclosure, info and trash get press feedback, not a persistent data rectangle; keyboard selection/navigation must keep these glyphs visible. Action affordances belong inside the cell where practical (e.g. the always-painted, quiet-at-rest in-cell info lane in the name/description cell; click selects the cell/row and opens details), so no dedicated (i) column in the Budget sheet. |

**Regression case:** select Rate with Story & Rights expanded, then collapsed.
The merged heading spans Description through Currency. It must not turn into
a blue slab, show a second inner ring or leave a fill handle on the arrow.
Retain meaningful focus after collapse. Preserve scene colours, error cues and
short change flashes; don't use hover as the only way to discover an action.

## Multiplayer

Read [Presence](PRESENCE.md). `src/lib/glideSelection.ts:70,109` illustrates
the positional fallback that caused the audit failure. Resolve a known target
by stable keys in the correct grid, version and category. **Never substitute
a neighbouring cell** when a key disappears. Reconcile local selection before
clipboard actions or rebroadcast. Keep peer identity independent of local locks.

| Peer edits Story editor → Rate | What the other person should see |
|---|---|
| Same data, different order | Outline on the same line and field, in the peer's colour |
| Account collapsed | Optional activity marker on Story & Rights; never a ring on Producers |
| Rate hidden | Hidden activity hint or no ring; never a ring on Total |
| Filtered, deleted or different version | No false target; suppress ambiguous ranges |

Use coloured borders, editing names/dots and distinguish overlapping peers.
Avoid peer background fills. Following can temporarily reveal a target; restore
the user's layout on exit. Verify with two clients, not just the resolver.

## Views and copying

- **All columns** is permanent and one action away. Default to All in Glide
  Breakdown. Personal layouts must not change project category visibility,
  other users' layouts or undo history. Store preferences per user, project
  and grid/category; use field keys, never display positions.
- One View menu and searchable, grouped Manage Columns dialog: visibility,
  ordering, frozen identity, reset widths/order, Show all and named presets.
  Show hidden count. Include new available fields in All. **Superseded by 434:**
  the Manage Columns dialog is one merged Columns page + Presets list — hidden
  rows stay listed in place muted and are re-checked via visibility checkboxes
  (no Reveal buttons); drag reorder commits once via `reorderColumn`. Keep zoom,
  row sizing and scrolling.
- Copy selection stays conventional. **Copy table** includes headers and all
  matching rows, including offscreen rows, in view order. State filter scope.
  Offer all permitted data columns separately; never copy buttons, phantom
  rows or restricted fields. Keep multiline text, IDs and numeric values usable
  in spreadsheets and text editors. Preserve keyboard speed and one-step undo.

## Managers and Breakdown

- One workspace, **both existing table and Glide experiences**. Do not
  retire the fast table, classic editing or experimental implementation.
  Share search, category, commands, details and validation. Switch by record
  identity, finish pending field edits, preserve pending merges and remember
  the view. Keep existing routes, pop-outs and whole-table copying.
  **Superseded by 434 for Element Manager:** that manager is Glide-only (Classic
  table removed); Crew/Locations keep both Classic and Glide views. The merged
  Columns page covers all Glide managers.
- **Elements:** fix the sort indicator before migration. By Name must not
  accompany ZIP, APPLE, BAG in that order (`src/components/ElementManager.tsx:69–101`).
  Preserve Board ID locks, Auto-ID, cast ID references, duplicate rejection,
  merge confirmation, wrapping names, booking details, custom fields, links
  and events. Default to ID, name, scenes, work days, first/last and View.
  Keep every day statistic available. Measure search before optimising.
- **Crew and Locations:** retain department/role relationships, types,
  addresses, grouped pickers and detail actions. Share grid behaviour, not
  business rules. See `src/components/ProductionTab.tsx:158–166`.
- **Glide Breakdown:** All, Essential, Cast, Art Department, Wardrobe,
  Locations and personal views. Distinguish row numbers from scene numbers.
  Keep fast Add Scene, expandable descriptions and accessible contextual
  delete; remove repetitive red icons. Preserve picker typing and linked fill.
- **Element Breakdown report:** compact counts for scenes, pages, unique days
  and unscheduled scenes. Expand one or all; retain detailed print, search
  and sort. Unplaced scenes still count toward pages. Explain mixed placement
  rather than showing `?` (`src/components/ElementBreakdownView.tsx:73–83,157`).

## Financial correctness

Read [Budgeting](BUDGETING.md) and [Budget surfaces](BUDGETING-SURFACES.md).
Keep money in integer cents. Store inputs and explicit overrides; derive
amounts from `computeBudget` and `computeCostReport`, never UI arithmetic.

| Audit example | Acceptance rule |
|---|---|
| `12,50` became £1,250; `12O.00` became zero | Accept unambiguous decimal conventions; reject malformed or ambiguous input and retain the prior value. Distinguish clear from zero. |
| 30 shoot days × £500 showed Qty 1 | Show 30 and £15,000. Pin 12 → £6,000; change to 14 → £7,000; follow again → live count. |
| Recommitting the same expense account removed its line | Preserve compatible links. Explain incompatible changes before reassignment. Reject unknown pasted accounts. |
| 54 schedule lines, £0, “Up to date” | Report schedule freshness separately from rates needing review. Zero is not proof of a missing price. |

Audit entry points: `src/lib/budget/format.ts:53`, `src/lib/budget/calc.ts:292`,
`src/components/budget/BudgetLineModal.tsx:144` and
`src/components/budget/ExpensesGrid.tsx:120`. Apply the same validation to
grid, modal, paste and import. Preserve locks and intentional zero values.

## Budget

- **Budget / Cost Report / Expenses / Library** are peers. Preserve hashes,
  scroll, version, lock and shared sheet state. Group Add, Reports and file
  actions. Make line entry obvious and focus the description. Choose a template
  once for print/save; repeated saves must not silently duplicate or overwrite.
- **Budget and Cost Report:** at 1024px the audit measured 816px for a
  1034px sheet. Adapt the rail and secondary columns first. Keep description,
  total or variance and details reachable. Use one compact summary with
  expandable breakdown; retain distinct scoped totals. Explain abbreviations,
  date cutoff versus period and export scope. Zero variance means On budget.
- **Library:** General, Overtime, Fringes, Groups, Globals, Units, Currencies
  and Markups. One section at a time. Retain formula identifiers, accessible
  advanced options and the same markup editor from sheet and Library.

## Budget dialogs

| Surface | Decision |
|---|---|
| Line | General (effective inputs and notes), Schedule (source and pin), Adjustments (fringes and groups), Formulas (book, results and errors). Persistent context, total and Done; secondary Duplicate/Delete. |
| Account / Category | Single page. Keep useful rollups, real zeros and quick-add; omit unavailable metrics. |
| Expense | Spend, Allocation, Receipt & Notes. Keep amount, allocation summary and shortcut visible. Ordinary spend entry should not require visiting every tab. |
| Ledger | Primary Add expense, active filter chips/reset, grouped CSV, one totals strip and footer count. Keep the Day Manager date context. |

Keep double-click for cell editing and an explicit keyboard-accessible details
action. Commit on blur and tab switch; expose errors on inactive tabs. Test
nested pickers and linked, formula-driven and locked examples at 768px height.

## Schedule

The main stripboard is not a Glide grid (`src/components/ScheduleTab.tsx:1657–1659`).
The reported header issue was **not confirmed there**. Reproduce the exact
surface and gesture first. Route embedded Glide cases to 400. Preserve strip
colours, multi-row selection, keyboard focus, peer indicators and drag feedback.

## Verification and handoff

1. Follow the item's checks and [Testing](TESTING.md#targeted-reruns). Run `npm run lint`
   and production-preview Playwright for logic changes. After a simple isolated
   follow-up fix, rerun only affected cases.
2. Verify visual changes manually at 1440, 1024 and 768px, light/dark,
   keyboard and touch. Check pop-outs and two clients where applicable.
3. Record observed results and remaining gaps. Update the relevant manual,
   design rules, help card and glossary. Archive only the delivered item.
   Keep this decision record discoverable after roadmap entries retire.
