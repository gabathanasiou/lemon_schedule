# Workspace navigation, settings and Glide — decision plan (RM-531–540)

**Status (2026-12-23):** RM-531 and RM-532 in progress; RM-533–539 planned;
RM-540 parked. The first implementation slice is committed in `f4c1eef2`.

**Goal:** make Lemon Schedule simpler to navigate and operate. Workspaces should
have consistent, responsive toolbars; fewer permanent controls; one discoverable
home for settings; Glide tables that fit their real space; and clean dropdown
exits. Keep the completed Daily Report redesign (RM-528–530), including its
simple, expandable Changes preview with no grid or table.

This plan records the agreed direction behind `docs/ROADMAP.md` items 531–540.
The roadmap remains the status tracker; this document explains the choices and
their boundaries.

## Principles

- **Simplicity and discoverability first.** Avoid duplicate commands, competing
  Settings/More menus and toolbars that stay visible without earning their space.
- **One action, one obvious home.** If a command moves for narrow widths, remove it
  from its wide position instead of showing it twice. Hide More when it is empty.
- **Adapt to the space the workspace actually has** — its container, pop-out and
  sidebar state — not only the browser viewport width.
- **Preserve operational context.** Navigation, the primary action, active
  filters, alerts/warnings and version/lock state must remain available while
  secondary commands fold away.
- **Reuse the shared kit and existing models.** Use the kit's overlays, animated
  submenu replacement and Back behaviour; keep one settings catalogue and one
  renderer per surface. No parallel menu implementations.
- **Navigation never changes production data.** Opening Settings must not write
  project state. Existing undo/redo, locks, persistence and pop-outs still apply.
- **Visual-only changes are verified by looking**, with numbered manual checks
  rather than new E2E specs. Regression tests cover silent data/behaviour breaks.

## Decision register

### 531 · Shared toolbar overflow and fixed ellipsis

- Use one toolbar convention where it applies:
  **navigation and primary action → Filter → View → Reports → Settings → ⋯**.
  Omit controls that do not apply to a workspace.
- Measure the available toolbar width. Collapse labels first, then move
  lower-priority commands into one trailing `⋯` menu. Use nested submenus where a
  destination needs them.
- Never introduce a second toolbar row, horizontal toolbar scrolling or a command
  shown in both the toolbar and `⋯`.
- The overflow trigger is always an **icon-only vertical/horizontal ellipsis**
  (`⋯`). It must not morph into the word “More” on hover, focus or open. Keep an
  accessible name and tooltip, and keep the trigger geometry fixed while open.
- Moving a command into `⋯` preserves its enabled/locked state, checked state,
  presence anchor, keyboard focus and return focus. Use the kit's existing
  submenu presentation, including the touch/coarse Back replacement.
- Keep the separate viewport-driven mobile sidebar drawer; do not confuse it with
  toolbar overflow.

**Implementation:** `ToolbarMoreButton` now provides the fixed trigger and is
adopted in Budget, Cost Report, Crew/Locations, Element Manager, Glide Breakdown
and Daily Report. `useToolbarOverflow` folds manager Sort/Copy/View into `⋯` when
the bar runs out of space. Still open: the general `PageToolbar` priority/overflow
mechanism, focus handling, pop-out coverage, the fast-pointer path across the gap
to a left-opening nested submenu (observed at 390px in Element Manager →
`⋯` → Sort → By Name; touch and continuous mouse travel work), and rollout to the
remaining workspaces with 539.

### 532 · Shared settings destinations

- Export a typed catalogue of stable workspace and section IDs plus labels from
  `src/lib/workspaceSettings.ts`. Local menus, direct section links and the future
  app-header menu all consume that catalogue. Do not maintain a second list.
- The host where the destination is opened owns the callback, the correct project
  and pop-out/window, and edit-permission/lock checks. `settingsCommands` only
  binds commands a host offers; omitted handlers stay unavailable.
- Keep View, Filter, output/export and one-off actions out of Settings. Settings
  means configuration/editor destinations only.
- Deep links and direct section entry must open the intended section without
  changing project data and must restore focus on close where applicable.
- The master app-header Settings dropdown is deliberately deferred to 540; the
  catalogue is exported now so that dropdown does not create another command list.

**Implementation:** Budget reuses `BUDGET_LIBRARY_SECTIONS`; Calendar exposes
Production Dates and Day Types; Production exposes Production Details, Call Times,
Pay Agreements and Overtime Profiles. Budget Inspector, Calendar labels, the Day
Manager empty-state actions and Daily Report options consume the catalogue. Still
open: direct section opening for every destination as the modal hosts land, plus
the legacy-link migrations required by 536 and 537.

### 533 · Glide — responsive widths and blue workspace selection

- Fit Glide grids to the actual available viewport after scrollbars, fixed action
  lanes and sidebar resizing. Let description columns absorb spare width before
  the grid needs to scroll.
- Protect monetary totals and numeric minimum widths. Respect user-saved column
  widths, hidden columns, column presets, zoom and Fit reset. A saved-width grid
  must still fit intelligently rather than refusing to adapt.
- Keep rows compact at 28px and headers at 30px, adding height only where content
  wraps.
- Restore restrained blue selection cues (ring, range, header) in full Glide
  workspaces while keeping embedded tables neutral, single-cell inline headers
  quiet and meaningful cell tints legible.
- Verify Budget totals, Breakdown, Crew/Locations/Element managers and compact
  inline tables.

### 534 · Picker exits — no jumps during Glide editor teardown

- Investigate the shared close path rather than patching individual grids.
  Previous verification only proved that transition events fired; it did not
  prove a visually smooth exit. Capture and inspect actual frames during teardown.
- Test selection, Escape, outside click, Tab and immediate reopen; detached
  anchors, list scroll, theme and geometry on the close clone; interrupted opens
  and reduced motion.
- Fix at the kit/shared owner, release the kit version, then verify ordinary
  dropdowns, Budget `@` pickers and Glide cell editors in Lemon. Related to 462.

### 535 · Budget — one toolbar and one left sidebar

- Move Budget, Cost Report and Expenses working actions into the mini tab bar.
  Keep version/lock state, alerts and relevant date controls available.
- Combine the separate Categories and Inspector areas into one collapsible,
  resizable left sidebar with an explicit Categories/Inspector switch. Retain
  category scroll, filter and selection state; keep the Inspector updated as lines
  change without automatically switching the user's view.
- Preserve keyboard editing, narrow-screen use, pop-outs and visibility of the
  Total. Depends on 531 and 533; follows 406, 464 and 526.

### 536 · Budget Settings modal replaces Library

- Keep Budget, Cost Report and Expenses as pages and keep Budget Settings as a
  large modal. Rehouse the existing Library sections: General, Overtime, Fringes,
  Groups, Globals, Units, Currencies and Markups.
- Open directly from the Inspector and definition links. Preserve drafts, nested
  editors, lock checks, selected line and scroll position on return.
- Migrate legacy `#/budget/library` parsing, persisted history, Help, Violet,
  presence/follow and whole-window Budget pop-outs. The Library tab is superseded.
- Verify old and new entry points, undo and section persistence. Depends on 532;
  coordinates with 535.

### 537 · Calendar — one toolbar and Day Types in Settings

- Remove the redundant Calendar/Day Types strip. Preserve version, date
  navigation, Today, Strips/Events and filter state within reach.
- Open Day Types and Production Dates from Calendar Settings. Preserve day-type
  editing, deletion warnings, locks and whole-Calendar pop-outs.
- Migrate legacy `#/calendar/dayTypes` handling across URL parsing, saved history,
  presence/follow, Help and Violet. Retire the standalone Day Types pop-out.
- Verify Back, deep links and calendar data. Depends on 531 and 532; follows
  66 and 176.

### 538 · Production — separate settings from day actions

- Keep Day Manager, Crew and Locations as pages.
- Group Production Details, Call Times, Pay Agreements and Overtime Profiles under
  Production Settings, with contextual shortcuts where a day/report needs them.
- Keep copying, pop-out, payroll, turnaround and printing with the relevant day
  or report actions. Preserve review, conflicts, day selection, read-only history
  and the active view across resizing and pop-outs.
- Depends on 531 and 532; follows 528. Do not undo the Daily Report redesign.

### 539 · Remaining workspaces

- Apply the shared toolbar overflow, ordering and labels to Schedule, Breakdown,
  Design, Reports, Crew and Locations. Keep Rules as a searchable page.
- Do not add menus or toolbars to sparse pages that do not need them.
- Audit every command at desktop, tablet and phone widths, including pop-outs,
  touch Back, keyboard access, Help and active-state cues. Depends on 531 and 532;
  coordinates with 535, 537 and 538.
- **Crew, Locations and Rules remain full pages**, as agreed — they are not
  folded into Settings.

### 540 · App header master Settings dropdown — parked

- Only when requested, expose the existing settings catalogue in the app header
  and open the requested section even from another page.
- Verify window ownership, permissions, focus return and unavailable destinations.
- No second command list. Depends on 532, 536, 537 and 538.

## Order and dependencies

1. Finish foundations **531** (overflow model) and **532** (catalogue/entry
   points), including the open gaps noted above.
2. Land **533** sizing/selection because 535 relies on it. **534** picker exits
   can proceed independently through the UI kit.
3. **535** Budget sidebar and **536** Budget Settings, then **537** Calendar and
   **538** Production settings.
4. Roll out **539** to the remaining workspaces.
5. **540** stays parked until explicitly requested.

Kit-level fixes belong in `../ui-kit` and ship as a released primitive, then the
Lemon dependency is bumped and verified. Vendored Glide changes keep the fork
drift/parity checks (see `docs/TESTING.md`).

## Guardrails and non-goals

- No changes to production data, calculations or pay rules as part of navigation
  or settings moves.
- No duplicate controls, no second settings list, no second per-element or zone
  modal/designer, and no permanent toolbar for commands that do not need one.
- Keep Daily Report's simple expandable Changes preview — do not replace it with a
  read-only Glide table again.
- Do not make small embedded Glide tables look like full workspaces, and do not
  lose user column widths/presets.
- Do not show an empty More menu; do not leave a moved command active in two
  places; do not hide lock, version, warning or active-filter state.
- Legacy deep links and pop-outs for moved destinations must keep working or
  normalize to their new location, including history, follow/presence, Help and
  Violet.

## Verification and handoff

- Follow `AGENTS.md` rule 7 and `docs/TESTING.md`: run `npm run lint` for every
  change; run full Playwright verification for initial logic/behaviour changes;
  after a simple isolated fix, rerun only the affected cases and report gaps.
  Keep the targeted-rerun rule consistent with the UI kit and custom Glide fork.
- For visual-only changes (layout, labels, ordering, panel opening), provide a
  numbered manual check instead of adding E2E tests. Verify wide → narrow → wide,
  touch/coarse Back, keyboard focus return, pop-outs, reduced motion and
  two-window/presence cases where relevant.
- For Glide sizing/selection, check Budget totals, Breakdown, managers and compact
  inline tables; preserve saved widths, hidden columns, zoom and Fit reset.
- For picker exits, inspect actual captured frames at close/teardown; passing
  transition listeners alone is not evidence.
- For settings moves, exercise old and new links, reload/Back, undo/redo,
  read-only/permission states, and confirm opening a destination changes no
  project data. Update Help, design docs, smart-test rules and roadmap/archive in
  the same focused commits.

## Current snapshot

| Item | State | Next |
|---|---|---|
| 531 | `[~]` First slice committed | General `PageToolbar` overflow and priority; focus/pop-out checks; fast nested pointer path; then rollout with 539 |
| 532 | `[~]` Catalogue and first bindings committed | Direct section opening as 535–538 hosts land; complete legacy-link migration |
| 533 | `[ ]` | Responsive fill/minimum widths + blue workspace selection |
| 534 | `[ ]` | Frame-level teardown diagnosis; fix shared close clone in kit |
| 535 | `[ ]` | Budget mini-tab actions + shared collapsible sidebar |
| 536 | `[ ]` | Budget Settings modal + Library link migration |
| 537 | `[ ]` | Calendar single toolbar + Day Types in Settings |
| 538 | `[ ]` | Production Settings group + contextual day actions |
| 539 | `[ ]` | Remaining workspace toolbar migration |
| 540 | `[ ]` parked | Only when the master app-header Settings dropdown is requested |

**Related docs:** `docs/DESIGN-LANGUAGE.md`, `docs/UI-PRIMITIVES.md`,
`docs/ELEMENT-MANAGER.md`, `docs/GLIDE-BREAKDOWN.md`, `docs/GLIDE-DATA-GRID-API.md`,
`docs/BUDGETING-SURFACES.md`, `docs/TESTING.md`, `docs/ROADMAP.md`.
