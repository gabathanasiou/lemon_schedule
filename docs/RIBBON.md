# Ribbon Cells — Agent Manual

Status: **read this before touching ribbon rendering (stripboard, print, designer canvas/preview,
reports ribbon block) or the Ribbon Designer.** `src/lib/ribbonUtils.ts` is the single source for
cell styling — never hardcode cell padding/font/text styles.

## Cell styling

- ALL ribbon cells MUST use `getRibbonCellBaseStyle(cell, cellPaddingV?, cellPaddingH?, span?,
  textSize?)` — never hardcode cell padding/font/text styles. Effective per-cell size =
  `ribCellTextSize(master, cell)` (master `RibbonDesign.textSize`, default 14 for new designs; legacy
  unset = 8pt rendering; `RibbonCell.textSizeOffset` −8…+8). All renderers (stripboard, print,
  designer canvas/preview, reports ribbon block) thread the master through; `SET_RIBBON_TEXT_SIZE`
  setter.
- `span` is the **row span only** — `span N` on `gridRow` plus the `RibbonCellText` clamp. A
  side-by-side merge (same field in adjacent columns, item 152) is a WIDER SINGLE-ROW cell: pass
  `span 1` to `getRibbonCellBaseStyle`/`RibbonCellText` and the horizontal span only to `gridColumn`.
  Its wrap/truncation/overflow flags come from the merge LEAD (leftmost cell; style edits propagate
  to siblings via `mergeSiblingIds`). Mixing the axes makes an h-merge render like a stacked cell
  (2-line clamp, `0px` vertical padding) — the `ReportRibbonView` bug fixed by roadmap 152.
- Scene cell padding `cellPaddingV/H ?? 3`; banner pad `getNoteBreakPad(cellPaddingV, rowCount)` =
  `cellPaddingV * N + 6 * (N-1)` (matches scene height). `edgePadding` (default 3) applies to the
  outer ribbon container only.
- Padding/edge/textSize stored per `RibbonDesign`; setters `SET_RIBBON_CELL_PADDING_V/H`,
  `SET_RIBBON_EDGE_PADDING`, `SET_RIBBON_TEXT_SIZE`. Pass through ScheduleTab → StripBlock →
  SortableRibbon, PrintSchedule/DaySection, PrintDialog, RibbonTab. RibbonToolbar numeric boxes are
  the kit `NumberInput` (v0.1.99, app shim `LiveNumberInput`: free-typed draft, commit clamps on
  change, Enter/blur finalize, Escape reverts, chevron steppers + mouse drag-scrub) —
  never a clamped controlled input.

## View mode & borders

- View mode (`useViewMode`, `lemon_schedule_view_mode`): portrait 730px / landscape 1060px / full
  null. Cell borders (`useCellBorders`, `lemon_schedule_cell_borders`): none|vertical|horizontal|both
  via `getCellBorderProps(borders, textColor, isLastInRow, isLastRow)` (one-sided only).

## Ribbon designer (`RibbonTab`)

- Designs in `project.ribbonDesigns`; live preview uses `PREVIEW_SAMPLES` +
  merge groups. The cell context menu re-targets via `elementFromPoint` behind a
  `pointer-events: none` backdrop.
- **Editing focus vs display (roadmap 233)**: the designer's "Editing:" pick is the per-user pref
  `lemon_schedule_ribbon_active_design` (`useActiveDesignId`, `src/lib/persist.ts`) — two collaborators
  edit two layouts without switching each other, and the designer never dispatches `SET_ACTIVE_RIBBON`.
  The stripboard's DISPLAY layout stays the shared `project.activeRibbonId` (Schedule toolbar → View →
  Ribbon Layout; one document look for the team, and the schedule-print default). A user who never picked
  edits the displayed layout (the pref falls back to `activeRibbonId`, then the first design).

## Duration cells (RM-479)

- Duration cells (`estimatedDuration` / `breakDuration` on scene, note and break
  rows) render `ScheduleDurationCell`: at rest a focusable value (`↑` for an unset
  scene duration); focus/click opens the shared `ScheduleDurationEditProvider`
  overlay instead of editing in place. Desktop uses the kit `FormulaInput`
  anchored at the cell (same font/height/width, grows horizontally clamped to the
  viewport) with portal preview cues pinned by `data-row-id`; touch uses
  `DurationKeypadSurface` (relative `+ − × ÷ %` keys, once-only commit).
- Selection snapshots come from the provider: a selected SCENE row edits every
  selected SCENE row; notes/breaks/daybreaks never join a range; an unselected
  row edits only itself. With scene rows selected, plain Enter opens the anchor
  scene's duration editor and snapshots every selected SCENE row, so Enter
  commits the whole selection together. `planScheduleDurationEdit` (`lib/scheduleDurationEdit.ts`)
  uses the kit duration adapter: `+20`/`+20m`/`-15m`/`*2`/`/2`/`+10%` apply per
  scene, plain entries replace, blank clears; only minutes are stored. Enter /
  valid blur commits one atomic `UPDATE_ROW` batch (one undo entry); Escape
  cancels; stale/locked/missing targets reject atomically and highlight failures.
  An untouched prefilled editor shows no previews/cues/announcements and
  dismisses on Enter/blur/backdrop/Tab without writing; typing the anchor value
  explicitly still replaces the selected scenes. Plain desktop ArrowUp / ArrowDown
  (and Shift+Enter for down) commit a valid draft once and move to the adjacent
  duration cell, opening its editor and moving the row selection with it; an
  untouched cell navigates without writing, an invalid draft stays on the
  failing row, and the first/last cell keeps its editor open instead of dropping
  focus. Shift+Arrow, Alt+Arrow and modifier arrows stay native text selection /
  caret movement; held-key repeat does not advance rows.
- Mobile: `DurationKeypad` default trigger remains for other durations; its
  surface is shared, adds a visible Cancel, first-key replacement of the
  prefilled draft, once-only commits (no per-key store writes), and the
  pointerdown scrim/actions swallow the trailing ghost click so closing never
  selects the row underneath.
