# Glide Breakdown — Agent Manual

Status: **read this before touching the Glide breakdown grid (`BreakdownTabGlide.tsx`) or
`InlineGlideTable`.** These are hard-won gotchas; the canvas is opaque to the DOM and does not
auto-repaint.

Upstream API: `docs/GLIDE-DATA-GRID-API.md`. Feature catalogue + storybook tour:
`docs/GLIDE-FEATURE-CATALOGUE.md`.

## Kit runtime + painted control cells (experiment branch `experiment/kit-glide`)

- **One grid runtime (roadmap 399):** every grid resolves `@glideapps/glide-data-grid` to the kit's vendored fork
  (`vendor/glide-data-grid`, aliased in `vite.config.ts` + `tsconfig.json`). The npm package stays in
  `package.json` for the kit's peer contract, but NOTHING resolves to it. The fork carries the DOM
  cells, same-frame scroll paint and content-space bounds from kit `docs/GLIDE.md`. The kit tree
  (`ui-kit/vendor/glide-data-grid`) is the authoritative baseline; Lemon's vendor directory is a
  byte-identical distribution target verified by `FORK-MANIFEST.json` (hashes + patch markers).
  Patches 1–8 are DOM cells/scroll paint/content bounds/editor chrome/header range/source maps/
  zero-height header/openCellEditor offset; **patch 9** re-arms `mountedRef` in `useDebouncedMemo`
  so React StrictMode dev double-mount keeps the hidden a11y `#glide-cell-*` table alive; **patch 10**
  (roadmaps 400/416) paints semantic roles/calculated cues/muted focus/no fill handle outside editable cells/quiet headers/hover policy, keeps a muted keyboard focus outline on action cells (no data fill/fill handle), expands custom-renderer click/select bounds + local X to a merged span so an action lane at the label/span edge hit-tests where painted, and announces `Action: <label>` from `glideActionLabel` in the hidden ARIA mirror (see below). Never maintain independent fixes in the two vendor copies, edit `node_modules`, or overwrite the vendored build from a stock upstream checkout (`vendor/glide-data-grid/README.md` explains why a clean rebuild is not parity-proven).
- **Drift tooling (kit-side):** `scripts/glide-fork-drift.mjs` lives in the **ui-kit** repo
  (`--check` = ui-kit `npm run lint:glide`; `--verify <lemon-checkout>` checks Lemon's copy;
  `--sync <lemon-checkout>` copies the verified manifest/fork into Lemon; `--update-hashes` is for
  a deliberate patch refresh). Lemon has no separate copy of the script — its manifest/README are
  synced from the kit, and never hand-edit a vendored file without updating the manifest via the
  kit workflow.
- **Row actions are painted, not DOM:** `kitGlyphCell` from
  `@gabriel/ui-kit/glide-controls` (the lean subpath; it keeps Glide EXTERNAL so the app owns the one
  runtime). The Breakdown's action column is **trash only**; adding a row is Glide's **trailing
  phantom row** (the add button lives on the Scene # column, never the trash column — otherwise the
  new row's trash lands under the pointer and the same click deletes it). Pressing that add button
  appends and Glide opens the Scene # editor on the new row (native `onRowAppended`, no manual
  scroll); `overscrollY` leaves the playground's space under the last row. The **Crew and Locations
  Glide pages use the same phantom trailing row** (add button on the first editable column,
  `onRowAppended` creates the blank entity and Glide opens the clicked cell); `InlineGlideTable` and
  `GlideGridShell` row actions use the same painted cells.
- **The Breakdown has NO picker chevrons:** its entity columns are plain text cells (double-click /
  type opens the app editor). `InlineGlideTable` wraps entity/enum cells in `kitPickerCell` so the
  crew tables (Person, Report To) and the Day Manager Locations grid show the dropdown chevron.
  I/E and D/N use the app entity picker (`allowFreeText: false`) — the kit PickerField panel, not the
  old AutocompleteDropdown, so it matches the playground.
- **Crew Glide category pickers:** the Role column is an **accordion grouped by department**
  (`crewRoleGroup` + `departmentOrder`) over a **fixed catalogue** — no "Add …" row; new roles come
  from the Crew Manager. The Element Categories multi-select is also fixed (`allowFreeText: false`) —
  typing an unknown category shows "No matches". Location type categories stay flat and can still be
  created from the grid.
- **Strict pickers only commit catalogue values.** The typed key that OPENS a Glide cell is a search
  seed, not a value: the editor commits only what the picker committed, so click-away drops unknown
  text (before this, Glide's seeded temp value committed the first typed key — `q` replaced EXT).
  Multi cells keep "first key replaces"; a STRICT multi keeps its committed values when the typed key
  matches nothing, so a stray key can't clear Element Categories. A lowercased stored value
  ("night") highlights its catalogue row (NIGHT) on open and Enter commits/normalises it, never the
  first row (DAY).
- **Kit dependency:** `@gabriel/ui-kit` is the released **v0.2.24** GitHub tag (`./glide-controls` built with Glide external; `package.json` pins `github:gabathanasiou/ui-kit#v0.2.24`). The kit `glide-controls` entry publishes the semantic role/hover helpers (`GLIDE_CELL_ROLES`, `GLIDE_HOVER_MODES`, `DEFAULT_GLIDE_HOVER_MODE = 'cell'`, `normalizeGlideHoverMode`, `glideHoverIsActive`, `isGlideCellHovered`, `resolveGlideCellRole`, `isGlideCellEditable`, `glideRoleAcceptsWrites`, `glideRoleShowsDataFocus`, `glideRoleAllowsFill`, `glideRoleDescription`, `withGlideCellRole`, `glideCellRoleOf`, `withGlideHoverMode`, `remapGlideSelectionAfterRows`) and the in-cell action lane (`kitActionFieldCell`, `isKitActionFieldCell`, `wrapActionFieldActivation`, `actionFieldCellText`, `clearActionFieldCell`, `ACTION_LANE`, `ACTION_LANE_GAP`, `actionFieldLaneGeometry`, `isActionFieldLaneHit`). The root also exports the shared column model + UI (`GlideViewMenu`, `GlideColumnManagerDialog`, `resolveGlideColumns`, `glideColumnStoreKey`, `remapGlideSpan`, caller helpers — see the 402 section below) from v0.2.24. The kit playground (`#glide`) demonstrates cell hover default, the in-cell info lane and the column manager on its own `GlideSheet`. Kit manuals live in the ui-kit repo (`docs/GLIDE.md`, `docs/GLIDE-API.md`) — read only, never edit from this repo.
- **Verify:** `e2e/glide-breakdown`, `crew-glide`, `day-times-glide`, `locations`,
  `glide-clipboard`, `glide-first-edit` (the last one catches the type-to-open first-key swallow);
  budget/expense dialog/role work runs through `e2e/budget.spec.ts`.

## Semantic cell roles & hover (roadmap 400)

ONE model drives paint, keyboard, writes and fill across every wrapper:

- **Kit role helpers → Lemon adapter** `src/lib/glideRoles.ts` (thin re-export of `@gabriel/ui-kit/glide-controls`; `stampGlideCellRole`, `isWritableGlideCell`). Roles: `editable | calculated | read-only | structural | action`, derived by `resolveGlideCellRole(cell, { columnEditable, gridReadOnly })` from the SAME editability rules as writes, plus explicit cell roles (`textCell({ role })`, `kitGlyphCell`, app glyphs). **Explicit non-editable roles win BEFORE any writable check**: `structural`/`action`/`calculated`/`read-only` are returned as-is even in a writable column or locked view; only explicit `editable` or an unstamped cell defers to column + grid-readonly + cell-readonly rules. `InlineGlideTable`, `GlideShell` and `BreakdownTabGlide` stamp every cell; `applyEdits`/paste/fill/cut/clear gate on `isGlideCellEditable`, so structural headings/calculated/read-only/action cells never accept writes. App glyphs (`infoGlyphCell`, `disclosureGlyphCell` in `lib/glideCells.ts`) carry `action`; a disclosure/info/trash cell gets press feedback only (no persistent selection rectangle), while keyboard navigation can still reach it. Action glyphs stay painted through selection/collapse/keyboard navigation; a keyboard-focused action cell keeps ONE muted visible focus outline.
- **Paint** (fork patch 10 reads `cell.glideRole` / column `glideRole`): editable white input (hover near-white); calculated quiet persistent surface (`#eef3f8`/`#1f2a36`, hover `#e3ebf3`/`#283646`) + header `ƒ` cue on a `calculated` column + ARIA description (`Calculated value`); read-only neutral grey with muted focus (`textMedium`) and no fill handle; structural bands preserved with ONE outline around a directly focused merged heading and no range tint; action press-only + muted keyboard focus outline (no data fill/fill handle). `InlineGlideTable` keeps the role palette per `gridMode` (`dark`/`light`) and still lets caller bands win.
- **Header contrast**: selected/covered column headers paint quiet `bgHeaderHasFocus` + `textDark` (no bright accent slab or same-colour title); a range's header tint matches the range.
- **Hover policy**: `hoverMode?: 'none' | 'cell' | 'row'` on `GlideSheet`, `InlineGlideTable`, `GlideShellConfig` and `BreakdownTabGlide`; `normalizeGlideHoverMode` guards unknown values and `applyGlideHoverMode` (`lib/glideTheme.ts`) writes `theme.glideHoverMode` from kit `withGlideHoverMode`. **Default is `cell`** (`DEFAULT_GLIDE_HOVER_MODE`); `row` and `none` remain explicit per-grid opt-ins. `none` suppresses only decorative hover paint (focus, clicks/activation, tooltips, host `onRowHover`, touch keep working). The raw `DataEditor` surfaces (Breakdown, Crew/Locations shell) honour the same policy through `lib/glideHover.ts` (`useGlideHoverState`, `applyGlideHoverTint`, `GLIDE_HOVER_COLORS`) and clear stale hover on pointer leave, menus/dialogs and row deletion (delete confirm, context menu, import) so no wash lingers under an overlay.
- **Lemon adapters/surfaces**: `lib/glideCells.ts` `textCell` accepts `role`; `BudgetGrid` marks band headings `structural`, band fringes/groups `calculated` and the Total column `calculated`, and puts the row info action in the Account/Description item cell's in-cell lane (`kitActionFieldCell`; header spans `structural` with `after-text` placement, line rows trailing); `ExpensesGrid` puts the same lane in the Description cell (`Edit expense` / read-only `View expense`); `BudgetLibraryTable` keeps its dedicated `rowInfo` (i) column; `CostReportGrid` marks all money columns `calculated`; `InlineGlideTable` resolves every cell/action lane; `glideShell` and `BreakdownTabGlide` stamp cells and forward hover mode; the Day Manager Overtime grids use `createDayTimesTheme` (via `InlineGlideTable.createTheme`) so their palette matches Day Times. Changing a cell's role still goes through the shared resolver — never paint editability locally.

### In-cell action lane (roadmap 416)

- **Kit cell:** `kitActionFieldCell({ value, displayValue?, placeholder?, align?, readonly?, allowOverlay?, role?, span?, cursor?, themeOverride?, action?, lane?, actionPlacement? })` returns a `CustomCell` (`data.kind = 'kit-action-field'`) whose body paints exactly like the plain text cell (clipped before the lane) plus ONE painted action glyph. `ACTION_LANE = 24`; `actionPlacement: 'trailing' | 'after-text'` defaults to `after-text` when `role: 'structural'`, else `trailing`. After-text places the lane `ACTION_LANE_GAP = 4` px after the measured (truncated) label, clamped to the trailing edge for long labels; draw and click share `actionFieldLaneGeometry(width, lane, placement, textWidth, opts)` / `isActionFieldLaneHit(...)`. The glyph is always painted (quiet at rest, emphasized on hover/selection). `copyData`/value are text only — the lane is never clipboard data. `readonly` defaults `allowOverlay` to `!readonly`; an explicit `role` stamps `glideRole`.
- **Activation contract:** a body click selects/edits; only a lane hit calls `action.onActivate` (press flash + `preventDefault`). Hosts wrap the cell with `wrapActionFieldActivation(cell, selectCell)` so the lane selects that row/cell FIRST (a merged span selects `span[0]`), then opens details (focus returns to the grid). On a merged span, return the SAME action-field cell for every column in the span — fork `rendererSpanArgs` expands renderer click/select bounds and local X to the full span so the lane hit-tests where it is painted. Keyboard: **Alt+Enter** (Option+Enter) on an editable action-field cell runs the action (plain Enter/double-click/type-to-edit stay text editing); Enter/Space/double-click on a non-editable structural/locked action-field cell runs it (details viewing is read-only-safe). The hidden ARIA mirror announces `Action: <label>` from `glideActionLabel`.
- **Editing a painted cell (Lemon `glideEditor.tsx` gotcha):** `provideEditor` treats a kit action-field cell as an editable text cell seeded with `data.value`; while the overlay is open it keeps the temp cell on the SAME custom kind (`customField`/`customPicker`) so it never remounts mid-keystroke, but the COMMITTED value is always a plain `GridCellKind.Text` cell; the host then reads the committed text via `actionFieldCellText(cell)` (`InlineGlideTable` unwraps it before routing `onCommit`). The editor snapshots its activation config ONCE per mounted session and reads the live temp `cellValue.data.value` after the first onChange, so a parent re-render while editing a Description action cell never resets typed text to the first key. Painted picker cells follow the same plain-Text commit rule; this is the fix for the painted-picker/day-call-times regression where switching Custom→Text on the first key remounted the overlay.
- **Action-field R2 contracts:** Delete/Backspace clears an editable action-field cell via `clearActionFieldCell` (empty value/display/copy, action/lane/placement kept); long painted labels ellipsize with `…` before the lane; lane hit-testing measures the label from cell + theme on demand; merged-span hover coordinates/bounds expand to the whole span; non-editable roles (read-only/calculated/structural/action) always force `allowOverlay: false` so double-click never opens a disabled overlay; the disclosure cell's `copyData` is its label so the ARIA mirror announces `Collapse/Expand <heading>`. Read-only sheets keep action lanes active (inspect) while non-editable cells stay overlay-free.
- **Lemon hosts:** `BudgetGrid` puts the row info action in the `item` cell (category/account merged heading spans with `role: 'structural'`, line rows editable Description with trailing lane, markup rows trailing lane) — `infoForRow` targets `BudgetNodeModal` / `BudgetLineModal` / `BudgetMarkupModal` explicitly by row kind and stays available read-only (modals open read-only); `ExpensesGrid` uses the Description cell lane (label `Edit expense` / read-only `View expense`) → `ExpenseModal`. There is NO dedicated info column on the Budget sheet or Expenses ledger; `InlineGlideTable` still supports `rowInfo` (dedicated trailing (i) column via `infoGlyphCell`) and `BudgetLibraryTable` intentionally uses it. `BudgetGrid` rate/x cells are read-only when their formula/override makes the stored value inert (`rateFormula`/`rateOverride != null`, `multiplierFormula`) — effective values still display, and paste/fill/clear skip them through the shared `isGlideCellEditable` gate. `BudgetGrid` read-only keeps the info lane and disclosure live.

## Glide breakdown grid (`src/components/BreakdownTabGlide.tsx`)

- **No grid-level `readonly`.** `<DataEditor readonly={locked}>` is not a Glide prop and is ignored; each cell carries the real `readonly` / `allowOverlay` flags. Never rely on the grid prop to lock a surface.
- **`provideEditor` gets RAW indices (+1 row marker offset)** — `dataCol = col - 1`; every other
  callback gets adjusted 0-based indices. Always use `COLUMNS[col].key`, never hardcoded indices.
- **`onFinishedEditing` MUST receive the latest value the EDITOR committed** (the `latestRef` wrapper set by `onChange`) — calling it empty = cancel/discard. The typed key that OPENED a cell (Glide's edit-on-type seed) is a search query, NOT a value: strict pickers reject it, and a text cell's seed is committed only for the text editor itself (range fill relies on it).
- **Element pickers list in Board-ID order** (`sortByBoardId`): Set, Cast and every category column sort by the per-category number (unnumbered last, then name). Cast uses its id as the number. `intExt`/`dayNight` stay alphabetical (palette values, not elements).
- **Uppercase text editors keep the caret in place**: the controlled input is re-rendered with the uppercased value, which would park the caret at the end — `glideEditor.tsx` remembers the selection and restores it, and the type-to-open seed renders/commits in the column's case.
- Canvas doesn't auto-repaint: bulk ops → `gridRef.current?.updateCells(damageList)` in
  `setTimeout(0)`; undo/redo → full-grid `updateCells` effect on `scenes`.
- All bulk ops wrap dispatches in `BATCH_START`/`BATCH_COMMIT`.
- Glide `Rectangle` bounds are exclusive — iterate with `<`, never `<=`.
- Row markers: `clickable-number`, `startIndex: 1`. Row-click selection doesn't set `current.range` — synthesize from `gridSelection.rows`.
- Context menu position = `bounds.x + localEventX`, `bounds.y + localEventY`; always
  `preventDefault()`.
- `drawCell` for the actions column (red trash icon, preloaded via `new Image()` data URL).
- **The overlay editor is `React.lazy()`-loaded (a separate PROD chunk) — `void import('@glide-overlay-editor')` at the top of this file preloads it at boot** (roadmap 63): without it the FIRST edit after a fresh page load suspends while the chunk fetches and swallows every keystroke ("MARY" → "Y"; dev can't reproduce). The alias lives in `vite.config.ts` + a tsconfig path. Do NOT remove the preload as "unused" — it's the fix, and Rollup dedupes it onto Glide's own chunk.

## `InlineGlideTable` (`src/components/InlineGlideTable.tsx`)

- The shared compact grid for page cards (Day Manager Call Times + Crew): `columnSizing` is `fit` (default — scale the caller's widths to the card), `natural` (designed widths + horizontal scroll) or `fill` (Budget/Cost — use the page width when the designed columns fit; a narrow window falls back to natural + scroll). Pass `columnWidths` + `onColumnWidthsChange` to persist user-dragged boundaries (`useGlideColumnWidths`); the first drag freezes the WHOLE rendered map so the other columns never snap back. The grid is content-height with no scrollbars; cells paint by semantic role (editable white input / calculated quiet surface / read-only neutral grey, caller bands win) and hover defaults to `cell` (row/none opt-in), and each edit/paste/fill/clear commits ONCE via `onCommit`. The wrapper exposes `data-column-widths` (rendered px) for geometry tests.
- Same repaint gotcha — a full-grid `updateCells` effect on `rows`/`COLUMNS` (without it the canvas
  looks stale until an interaction). Reuse it for manager pages instead of forking a grid.
- Optional `rowTooltip`/`onRowHover` drive the Call Sheet editor's first-scene hover tooltip +
  ribbon strip highlight (`SceneHighlightContext`, `reports/sceneHighlight.tsx`); the tooltip follows
  the cursor and dismisses on `pointerleave` (floating chromes).
- **Computed cells seed the editor** (roadmap 141). Glide's text editor seeds from the cell's raw
  `data`, never `displayData` — so a cell whose value is COMPUTED used to open blank. Use
  `seededTextCell(seed, { displayData })` (`src/lib/glideCells.ts`): it puts the seed in `data` and
  sets `selectionRange` so the overlay opens with it fully selected (type replaces it). Seed order =
  stored override → the DEFAULT expression that produced the value (a stage `lead` like `-1h`, a
  department precall like `-30m`) → the resolved time (`DayTimesGlide` / `CrewTableGlide`). Guard the
  commit with `isSeededNoop(prior, seed, value)` before writing an override, or Enter/blur on an
  unchanged cell pins a spurious override.
- **Range fill** (roadmap 139/144): committing a single edit while a multi-cell selection is active
  writes that value as ONE commit. `expandRangeFill` (`src/lib/glidePaste.ts`) builds the edits;
  `InlineGlideTable.onCellsEdited` expands them across the selection and `editableKeys` is the
  compatibility filter (read-only IDs / names / `actions` skipped). The two whole-grid engines fill
  only the EDITED COLUMN — VERTICAL, never sideways — because their columns are different kinds, so
  an entity value (Set, Cast, Role, a category) can never leak into I/E or Phone:
  `BreakdownTabGlide.onCellEdited` (also exempts scene numbers) and `GlideGridShell`
  (`src/lib/glideShell.tsx` — Crew Glide / Locations Glide, also exempts the add row). Both wrap the
  per-row `commitEdit` calls in `BATCH_START`/`BATCH_COMMIT`; new elements/categories/roles dedupe,
  so filling a brand-new value creates ONE item (and one cast-naming modal).
- **NEW rows run the element guard too** (roadmap 255): `BreakdownTabGlide.ensureElements` calls the
  shared `addNewElements` (`src/lib/newCastNaming.tsx`) for an existing row's edit AND for the rows
  the ADD ROW and a PASTE create — a cast NAME typed into the add row used to land raw in
  `scene.cast` with no member and no naming modal. Never dispatch `ADD_SCENE` with entity values
  without it; the stripboard and Scene Sheet commit paths call the same helper, so cast rules live
  in exactly one place. `addNewElements` takes `project.customCategories` so a single-value custom
  category value containing a comma stays one element (F3; never split it).
- **Multi-value confirm** (roadmap 144): a comma-list column (`isMultiValue(...)` in the scenes grid;
  a `multiValue` flag on the shell column — crew *Element Categories*) REPLACES every selected row's
  whole list, so a >1-row spread opens `useDialog().confirm` first (`danger`, no suppress): Confirm
  runs the batch, Cancel keeps the edit on just the edited cell. Single-value entity columns
  (Set / I/E / D/N, Role, Type) fill directly. Paste is NOT confirmed (a 2D block is fuzzier) — the
  fill handle copies the same value, so its outcome is unchanged. **Element links fold into this ONE
  confirm** (roadmap 180): `useLinkedEditGuard.collectRemovals` previews the linked elements the
  fill's removed anchors would cascade out, the message lists them, and the batch runs with
  `{ cascadeRemovals: true }` so the guard applies the cascade INLINE — one prompt and one undo entry
  (never a per-row guard dialog dispatching outside the batch). A single-value fill that would remove
  linked anchors gets the same one-shot prompt before running.
- **ONE stable `provideEditor` per grid lifetime** (roadmap 149): build it with
  `createGlideCellEditor(() => optsRef.current)` from a ref, never as a `useMemo` on config
  identities. Recreating the callback recreated the cached editor components → Glide remounted the
  OPEN overlay on every parent re-render (Shift's `setShiftHeld`, keystrokes via state) and typing
  reset to the seed. Call sites: `InlineGlideTable`, `BreakdownTabGlide`, `glideShell`.
- **Double-click activation vs. the editor's outside-close** (roadmap 180): Glide's permissive
  double-click detection (any two mouseups <500ms apart) can activate the editor on the FIRST mouseup
  of a double-click, so the second mousedown lands just after the EntityDropdown mounted and would
  close it (outside `pointerdown`) or blur-commit it. `useDropdown` (`src/lib/dropdown.ts`) tracks the
  opening pointerdown and swallows an outside press that is within a few px of it inside the
  double-click window (`DOUBLE_CLICK_MS`/`DOUBLE_CLICK_SLOP_PX`) — both the close and the default
  focus change — so the gesture never dismisses the editor it opened. Fast clicks elsewhere are
  untouched. Without this the grid is dead to double-click edits after an edit + dialog (typing/Enter
  still worked, which is how the e2e caught it).
- **`kind: 'time'` editors** (roadmap 301 sweep): call-time / precall / crew-call columns
  pass `{ kind: 'time' }` (`DayTimesGlide` stage keys, `PrecallsGlide` editable keys,
  `CrewRosterEditor` `call`). Desktop keeps Glide's stock `TextCellEntry` (the same
  textarea + seeded selection + alignment contract); touch opens the shared
  `TimeKeypad` (`src/components/TimeKeypad.tsx`, also used by `TimeField`) instead of the
  OS keyboard. The keypad renders into the grid's `#portal` and carries
  `click-outside-ignore`, so Glide's `ClickOutsideContainer` does not close the cell
  overlay on the first key; commit writes through the normal `onFinishedEditing` path.
- **`kind: 'text'` editors** (crew Glide Name, `uppercase: true` via `GlideColumnDef.uppercase`):
  a plain input, because Glide's built-in editor is unavailable to custom columns. It focuses on
  mount, selects the value when the overlay was opened on the stored value, uppercases live per
  keystroke, and re-takes focus on blur (Glide's a11y cell can steal it right after opening, e.g.
  the trailing add row). Enter commits like the entity dropdown (canvas keeps focus, arrows
  keep navigating) instead of Glide's clip region moving the selection to the a11y cell.
- **The overlay text matches the cell's alignment** (item 223): `contentAlign` is canvas-draw-only
  and Glide's stock TextCell editor ignores it, so centered/right cells used to edit left-aligned.
  `createGlideCellEditor` now styles the overlay: a configured `kind:'text'` editor inherits the
  column's `align` on its input, and a centered/right column with NO configured editor gets Glide's
  own `TextCellEntry` re-wrapped with `style={{ textAlign }}` (`cfg: null` in the per-column editor
  box) — the stock textarea, the `seededTextCell` selection (`validatedSelection`) and the
  `#portal textarea` contract all stay intact. Left columns keep the untouched default editor, so
  `InlineGlideTable` ALWAYS supplies `provideEditor` (its opts ref is never null).
- **Grids INSIDE a modal get their own overlay layer** (roadmap 155): the shared `#portal` sits at
  z-9999, BELOW modal content (z-10000), so a cell editor in a modal (Call Times → Crew template)
  rendered invisible/unclickable. `InlineGlideTable` creates a `[data-glide-overlay-layer]` element
  (fixed 0,0, z-10001, pointer-events re-enabled — Radix modal mode sets body `pointer-events:none`)
  and `stopPropagation`s its own focus events, plus a document-capture guard for the focusout fired
  on the dialog when focus moves INTO the layer — Radix's FocusScope otherwise yanks focus back on
  every keystroke (edit-on-type re-opened the cell per key: "only one character sticks").
  `useEscapeCapture` (`src/lib/dropdown.ts`) listens on the WINDOW capture phase so a dropdown's Esc
  always beats the dialog's document listener, regardless of mount order. The Glide editors pass
  `onEscape` into EntityDropdown/AutocompleteDropdown (`createGlideCellEditor`): one Esc closes the
  dropdown AND cancels the whole cell-edit overlay (`onFinishedEditing(undefined, [0,0])` — no
  commit), so the edit popout never lingers.
- **Smooth scroll is the default on every Glide grid.** `useGlideSmoothScroll`
  (`src/lib/persist.ts`, localStorage `lemon_schedule_glide_smooth_scroll`)
  defaults to ON on every device; the Breakdown/Crew/Locations View menus toggle
  it and `InlineGlideTable` (Budget, Cost Report, Day Manager, Library,
  Expenses) follows the same pref, so all grids scroll identically. Never
  hardcode per-grid motion.
- **One overlay geometry for every grid (roadmap 347).** `createGlideCellEditor` returns picker
  editors in Glide's NORMAL padded cell box (no `disablePadding`), so the popout trigger/text sits at
  the same margins/size/alignment as the canvas cell — the Budget sheet, Cost Report, Library,
  Expenses, Day Times, Crew and Breakdown all share it. A picker cell that needs alignment passes the column's
  `align` through as `textAlign`; never a per-grid overlay style.
- **View continuity (roadmap 349).** Optional `onViewChange` reports the top visible row + current
  cell, and `viewRestore` reapplies them after a view switch. Row/column keys resolve through
  `lib/glideViewState.ts` (exact → parent → nearest index; scroll stays pixel-exact). Used by the
  Budget ↔ Cost Report switch.
- **Sheet layout props (roadmaps 337/340/343).** `heightMode="fill"` measures its container and lets
  Glide scroll rows INSIDE the grid, keeping the column header pinned (the Budget sheet); the default
  `content` keeps the old content-height card. `rowThemeOverride(row)` paints a band across every
  cell including the trailing actions lane. `onAddRow(rowIndex)` backs Shift+Enter quick-add
  (shift+enter is captured before Glide's activate-cell handler; the host returns the new row's key
  and the grid moves the selection there). `onCellKeyDown(row, colKey, key)` lets a host consume a key
  on the current cell (Left/Right toggles a band disclosure). Canvas app glyphs:
  `infoGlyphCell` (inspect/edit, dedicated info columns), `disclosureGlyphCell` (expanded/collapsed
  chevron), registered by `InlineGlideTable`; in-cell action lanes use the kit `kitActionFieldCell`
  (`controlCellRenderers`) — no DOM inside cells. `InlineGlideTable` wraps every host action-field
  cell with select-before-act (`wrapActionFieldActivation`; span headings select the first column)
  and handles Alt+Enter in its keydown capture, while non-editable action-field cells activate
  through `onCellActivated` (Enter/Space/double-click).

## Row filter (roadmap 172)

Every Glide page has one row filter in its toolbar — `GlideFilter`
(`src/components/GlideFilter.tsx`) wrapping the kit **`MorphSearchField`**: a
`Filter` button that morphs into the text field. The term survives collapsing
(click into the grid and the toolbar stays compact with the filter applied and a
`shown / total` count); Escape clears + collapses; click-away only collapses.
While active the collapsed button **names the term** and swaps its magnifier for
a funnel (no accent tint); the expanded field's leading icon matches.

- **Semantics**: comma-separated tags, ALL must match (AND), case-insensitive —
  the same `parseSearchTags` as the manager search. The Breakdown matches
  **EVERY scene field** (`sceneFilterValues`, `src/lib/glideFilter.ts`), not
  just the columns currently on screen: hidden/custom breakdown categories,
  sheet/script-page numbers, the scene location, unit/sequence, etc. Only
  internal ids and the script-anchored `cutAnchor` are excluded — "everything
  except the actual script". Cast contributes `id name` so the displayed Board
  ID + performer name both search. Rows are never reordered.
- **Smart tags** (`src/lib/glideFilterVocabulary.ts`): a tag that exactly equals
  a project value is matched as a **WHOLE WORD**, not a substring. The
  vocabulary is DERIVED, never a literal list:
  - Colors: `colorPalette.intExtOptions` / `dayNightOptions` and the scene-colour
    matrix values (+ any I/E or D/N value actually used on a scene, for legacy
    imports).
  - Database: every cast member and breakdown-element name (all categories,
    including custom ones).
  - Locations: the Locations DB names.
  Everything else stays SUBSTRING, so partial names/sets still work. On the
  seed: `INT` → 77 (the real INT scenes; not the 126 rows "into"/"point" would
  add), `night` → 77 (not "Overnight"), `day` → 69 (one genuine standalone
  "day"), while `drug` → 8 (DRUGSTORE) and `main street` → 8 (both sets).
  Comma tags classify individually, then AND (`int, night` → 36). Crew and
  Locations Glide keep substring matching — their rows are name lists where
  partial typing is the point.
- **Display-only**: `allRows`/`allScenes` still feed Info counts, CSV export
  and the project; the grid indexes the FILTERED list everywhere
  (`rowsRef`/`scenesRef`). Editing, range fill, copy/cut/paste, delete and peer
  selections therefore act on the visible row objects — no stale-index edits.
  A new/pasted row may not match the active filter; it appears when the filter
  clears (never silently mutated to fit).
- **Breakdown specifics**: grid row → project index goes through
  `actualSceneIndex` for the Scene Sheet / pop-out (`openSheetAt`), and
  Insert/Duplicate map the visible anchor back into `project.scenes`.
  Data-list dropdowns (`setItems`, `castItems`) and the scene-number collision
  guard use the FULL list, never the filtered one.
- **Presence**: a peer row filtered out locally hides its highlight — never
  clamp it onto a different visible row.
- **Multiplayer**: filters are per-user view state, published as
  `PresenceView.glideFilter` through `useFollowView`. While following someone,
  your matching Glide page mirrors their query (and clears when they clear
  it); typing your own re-syncs on the leader's next view change. Filters never
  enter project data. See `docs/PRESENCE.md` §Follow.
- **Verify**: `src/lib/__tests__/glideFilter.test.ts` (tags/AND/display values,
  smart vocabulary + whole-word matching) + `e2e/glide-breakdown.spec.ts` and
  `e2e/crew-glide.spec.ts` "row filter" cases (counts change, smart term stays
  below the substring count, clearing restores, project ids unchanged).

## Peer selection highlights (roadmaps 234 + 401)

Every Glide grid participates in peer-selection presence through ONE shared seam — never per-surface
copies:

- **`useGlidePeerSelection({ scope, selection, rowKeys, colKeys, knownColKeys?, collapsedRowAnchor?,
  editing })`** (`src/lib/useGlidePeerSelection.ts`) publishes this instance's selection (throttled/
  idle-skipped `selection` broadcast; wire format unchanged) and resolves peers on the same scope
  into `GlidePeerSelectionTags` (peer-colour border; name tag + editing dots only while they edit).
  **No background fill.** Geometry/pure helpers live in `src/lib/glideSelection.ts`:
  `effectiveGridRange` (also copy/cut/clear), `selectionRangeToWire`, `resolveGlideSelection` (returns
  `{ range, activity, fullColumn }`), `resolveKeyIndex`/`indexOfKey`, `reconcileGlideSelection`.
- **Exact key resolution (401):** known targets resolve by stable row + column KEY only — a missing key
  NEVER falls back to the sender's index/neighbour. Legacy positional fallback is restricted to genuinely
  unkeyed wire frames AND a genuinely positional local key list. A range resolves both corners by key and
  must be an exact visible span (or the exact visible intersection); if the receiver's span would cover
  more cells than the sender selected, suppress it. A missing row hidden by a collapsed ancestor maps to a
  quiet activity marker on that heading (`collapsedRowAnchorLookup` in `lib/budget/gridRows.ts`); a known
  hidden column (`knownColKeys`) gets a quiet header activity/dot; filtered/deleted rows, unknown columns
  and different versions produce nothing. `fullColumn` adds a quiet header tick/mark.
- **Local reconciliation:** `reconcileGlideSelection` runs on layout changes (collapse/filter/reorder/
  hide column) BEFORE clipboard actions and rebroadcast — surviving keys move, a hidden/filtered/deleted
  target clears, a collapsed descendant focuses the collapsed heading (single cell, never a sibling),
  and a reorder that would expand the rectangle clears. The hook skips publishing on the frame the
  layout keys changed, so peers never see a transient wrong cell, but a SCOPE change publishes
  immediately (`peerSelectionPublishDecision`) because the grid adopts the new scope's selection
  render-phase. **Scope identity + keyed cache (416 R1/R2):** `InlineGlideTable` caches the selection
  together with its row/column keys (`GlideCachedSelection`); on remount/scope adoption
  `adoptGlideCachedSelection`/`resolveGlideCachedScopeSelection` reconcile it by key (surviving keys
  move, hidden/deleted/filtered clears, collapsed descendant maps to its heading, a legacy keyless entry
  stays only if wholly in bounds). The old grid's cell never remaps into or pollutes the new scope's
  cache (Day Manager day switch, duplicate Budget versions).
- **Overlapping peers** keep every colour visible: identical rectangles nest their rings by 2px and
  stack name tags above one another; hidden-column activities render as per-peer dots in the header.
- **`scope` names the LOGICAL grid, never the instance** — `breakdown-glide`, `crew-glide`,
  `locations-glide`, `day:<sectionIndex>:times:<category>`, `day:<sectionIndex>:crew:<dept>`,
  `callsheet:<sectionIndex>:…`, **`budget:detail:<versionId>` / `budget:cost:<versionId>`** (version-scoped:
  duplicate versions share line ids), `budget:expenses`, `budget:library:<key>`, `day:<chronoDay>:expenses`.
  It must match across clients; place identity in the scope keeps highlights off other days/versions.
- **Every mounted instance renders its own border/tag with its own geometry** (differing scroll/column
  widths/font scale; pop-out/portalled canvases); any instance publishes (newest window wins per user).
- **Lifecycle**: deselect, `window.blur`, hidden document and unmount publish the clear edge; only the
  last non-empty owner may clear. A closed window's selection is pruned by clientId on the next sync.
- **Opt-out**: omit `presenceScope` (`InlineGlideTable`) / `GlideShellConfig.presenceScope` (required
  there) for modal-owned grids; every PAGE-level Glide grid carries a scope.
- Ranges are GRID/data coordinates; never add the row-marker offset yourself.
- **Scroll follow** rides the same scope: publish top-left visible cell; apply a followed peer's sample
  through `DataEditorRef.scrollTo` (keys, never pixels).
- Verify: pure helpers are Vitest (`src/lib/__tests__/glideSelection.test.ts`, `presence.test.ts`); the
  two-window harness (`workers/rooms/test/two-window-repro.mjs`, selection section) checks the protocol
  and geometry; **two-client physical/hardware verification is still outstanding** (carry forward in
  presence). The visual look is a rule-7 manual pass (docs/PRESENCE.md).
- DOM surfaces (stripboard rows, Calendar cards, Report Designer blocks/columns, Ribbon Designer
  cells — stage 2) ride the SAME `selection` frame with item ids and `PeerItemOutlines` — see
  docs/PRESENCE.md §Peer selection highlights (DOM surfaces).

## Column manager, View menu & personal presets (roadmap 402)

- **Kit model + UI (v0.2.24, published & pinned):** pure `src/glide/columns.ts` / `columnStore.ts` + root exports `GlideViewMenu` / `GlideColumnManagerDialog`, `resolveGlideColumns`, `defaultGlideColumnLayout`, `snapshotGlideColumnLayout`, `searchGlideColumns` / `groupGlideColumns`, `remapGlideSpan`, `glideColumnStoreKey`, and the preset helpers. `GlideColumnSpec { key, label, group?, identity?, locked?, defaultWidth?, priority?, defaultVisible?, description? }` uses stable field keys, never display positions. `GlideColumnLayout { mode: 'all' | 'custom', order, visible, frozen, widths? }`; `GlideColumnStore { version: 1, layout, activePresetId, presets }`. Layout: **All** is live (newly added available fields appear automatically); **custom** snapshots keys and lists fields added later as hidden until revealed. Unknown/removed saved keys are ignored/dropped; hidden project categories never enter `specs`; `locked` structural fields stay visible/leading, `frozen` identity fields form the leading visible prefix, and the last visible field cannot be hidden (zero-visible/corrupt layouts fall back to the grid default; `defaultGlideColumnLayout` respects `defaultVisible`). Actions: `toggle/reveal/showAll/move/freeze/reset` + preset `save/rename/delete/apply` (duplicate name updates in place; presets snapshot widths; built-in All is synthesized, never stored).
- **Menu + dialog:** `GlideViewMenu` renders the View trigger/dropdown (Manage columns… + hidden count, Show all, Reset order & widths, built-in All + personal presets, then host `extraItems` — zoom/smooth scroll on Breakdown/Crew/Locations) and owns `GlideColumnManagerDialog`: **Columns / Order / Presets** tabs, searchable grouped checklist including hidden fields with **Reveal** / **Reveal N hidden matches** (keyboard Arrow/Home/End; reveal preserves the selected record by stable key), frozen/always-shown zones with pin toggles + move up/down, hidden count, **Show all / Reset order / Reset widths**, and preset save/apply/inline rename/delete. `remapGlideSpan(span, originalKeys, visibleKeys)` remaps merged spans into visible order and drops the merge when a non-member moved between members.
- **Local scope:** `glideColumnStoreKey` → `glide-column-view:v1:<user>:<project>:<grid>` (signed-in account id else `local`; category/day/version folded into `gridKey`) — localStorage ONLY, never project state, undo or sync. Switching project/user/grid loads that scope's store; it never writes the old layout across.
- **Lemon adapter:** `src/lib/glideColumnView.ts` `useGlideColumnView` (user × project × grid). Existing width prefs stay in `useGlideColumnWidths` / `lemon_schedule_glide_cols_*` / `lemon_schedule_glide_<key>_cols_<projectId>` (untouched); hidden widths survive another column's drag; presets capture/restore widths through the host's width callback; Reset widths appears only where the host passes a reset callback (Breakdown, Crew, Locations, Budget, Cost Report) — other embedded grids keep existing width behavior.
- **Wired surfaces:** Breakdown (`gridKey: 'breakdown-glide'`, default **All**, synthetic `actions` lane, fixed + available project categories incl. customs, hidden categories never enter specs, `freezeColumns = 1 + pinnedCount`); Crew/Locations shells (`crew-glide` / `locations-glide`, identity `name`, synthetic actions lane); embedded `InlineGlideTable` grids with a compact View bar (`data-glide-view-bar`): Budget (`item` identity + locked `disclosure`), Cost Report (same), Expenses (`description` identity), Library tables (per section key), Day Manager Times/Precalls/Crew/Locations/Overtime/Expenses (`viewKey` defaults to `presenceScope || dataAttr`; pass `false` to disable). Visible columns drive render/edit/copy/paste/fill/cut/clear; hidden columns stay in row data; hiding the cursor column clears that selection (never retargets a neighbour); peer selection gets visible keys + all logical `knownColKeys`; row filters still search hidden data fields; host spans remap via `remapGlideSpan`. **Budget/Cost responsive subset (407):** the 402 layout stays the eligibility/order/width source; the grids pass only the responsive-visible subset as `columns` (plus all specs via `columnSpecs`) and show `ResponsiveColumnsNotice` above the sheet — width-hidden columns are absent from render/copy/paste, never removed from the 402 store or width map; Show all/Fit to width persists in `lemon_schedule_budget_show_all_columns_{mode}_{projectId}` (see `docs/BUDGETING-SURFACES.md` §2). The 402 View menu Show all cannot force width-hidden columns (known limitation). Budget band-heading spans resolve against the current 402 layout (`lib/budget/headerSpan.ts`): merged only while members stay contiguous, else one heading cell in the first visible member + blank structural cells.
- **Follow & hidden columns (decision):** follow NEVER temporarily reveals a hidden column/target and never mutates the user's personal layout; a peer on a known hidden column shows quiet header activity (never a ring on a neighbour); follow scroll skips a hidden target via strict key lookup (never scrolls a neighbouring column).
- **Scope note:** roadmap 413 (Breakdown Essential/Cast/Art/Wardrobe/Locations presets) is NOT built — 402 ships built-in All + personal presets only.

## Whole-table copy (roadmap 403)

- **ONE pure projection** `src/lib/tableCopy.ts`: `buildTableCopyModel(input, 'view' | 'all')` /
  `resolveTableCopyColumns` / `summarizeTableCopy` / `formatCopyTableLabel` / `copyTableTrailing`,
  and `copyTableToClipboard` (writes both flavors). Linear, no DOM/canvas reads — hosts pass the
  current rows (including virtualised offscreen ones) and raw `getValue` accessors; unit-tested in
  `src/lib/__tests__/tableCopy.test.ts`.
- **Scopes:** `view` = visible columns in current view order (personal layout order included);
  `all` = every permitted data column in effective order INCLUDING personally hidden columns;
  on Budget/Cost both scopes are limited to the responsive-visible props (width-hidden columns are omitted — known follow-up, 407); both use the host's current visible/collapsed rows (Budget/Cost pass the text-filtered/collapsed list). Synthetic/action lanes (`actions`, `info`, `disclosure`, row
  markers/select, host `syntheticKeys`), restricted columns (`isRestrictedColumn`) and phantom/add
  rows (`isPhantomRow`) are never copied; duplicate column keys dedupe. Collapsed/hidden rows are
  never silently added — copy only ever sees the rows the host supplies. Values are raw stored
  first (IDs, numeric strings, multiline text); only an empty raw cell falls back to the
  computed/display text (e.g. resolved call times).
- **Disclosure + labels:** menu rows state scope — row count, filter scope (`N of M filtered`),
  column count and `N hidden`; the full sentence lives in the row `title`. `InlineGlideTable`
  accepts optional `copyFilter?: { filtered?, totalRowCount? }` so hosts whose filter lives outside
  the grid disclose scope honestly — wired on Budget and Cost Report (`{ filtered: Boolean(filter.trim()), totalRowCount: allRows.length }`); ExpensesGrid `copyFilter` is still a follow-up; Breakdown and Crew/Locations shells pass filter state directly.
- **Clipboard:** TSV (header row always, even for an empty table; RFC-4180 quoting for
  tabs/CR/LF/quotes) + HTML `<table>` (escaped, `white-space:pre-wrap` for multiline cells,
  `mso-number-format:'\@'` for leading-zero codes). `clipboardWrite(text, { html? })`
  (`src/lib/utils.ts`) tries ClipboardItem (both flavors) → copy-event override → plain text;
  text-only callers are unchanged. Excel/Numbers/Sheets keep leading zeros, amounts and multiline
  cells; plain-text editors get clean TSV.
- **ONE shared UI** `src/components/TableCopyMenu.tsx`: `TableCopyDropdownItems` (Glide View menu
  `Copy` group), `TableCopyContextItems` (cell/row/header context menus), `TableCopyMenuButton`
  (classic manager toolbar `Copy ▾`). Wired in `InlineGlideTable` (Budget, Cost, Expenses, Library,
  Day Manager grids), `GlideShell` (Crew/Locations), `BreakdownTabGlide`, classic `ElementManager`
  (cast Details are in `all`, hidden in `view` unless expanded) and `managerShell` Crew/Locations
  managers. Whole-table copy never dispatches and never adds an undo entry; ordinary selection
  Cmd/Ctrl+C/X/V, cut, paste, fill, clear, undo and linked/role guards are unchanged.

## Change flash — what just changed (roadmap 364)

Every grid with editable cells flashes the cells a commit wrote and the cells a PEER actually
changed, using Glide's native `lastUpdated` fade (the theme's `bgSearchResult` underlay, 500 ms).

- **ONE pure module** `src/lib/glideFlash.ts`: a stamp map keyed by stable `rowKey:colKey`
  (`markGlideFlash` / `glideFlashStamp` / `pruneGlideFlash`, TTL 550 ms) plus `diffGlideRows`
  (visible rows only). Unit `src/lib/__tests__/glideFlash.test.ts`.
- **ONE React seam** `src/lib/useGlideFlash.ts`: local paths call `mark(cells, damage?)` with the
  exact cells they wrote; peer edits arrive through `notifyGlidePeerChange()` (the store emits it
  for remote room actions and S3.5 baseline reloads) and the hook diffs the rendered rows on the
  next data change. Undo/redo, initial loads and room welcomes never flash.
- **Wrappers:** `BreakdownTabGlide` (paste/fill/cut/clear/delete-range + add-row paste),
  `InlineGlideTable` (`applyEdits` — paste/fill/cut/clear, including multi-cell paste) and
  `GlideShell` (paste/fill/cut/clear). Single-cell typing stays unmarked — your own keystroke needs
  no echo.
- **Cells keep their own `themeOverride`/band**; `lastUpdated` is added only while the stamp is
  live, and a second repaint ~60 ms after the TTL clears it (Glide's fade is paint-time only).
- The kit `GlideSheet` is out of scope; roadmap 330 inherits this helper, plus the role/hover helpers
  (`lib/glideRoles.ts`) and selection reconciliation, when the Element Manager moves onto the kit
  runtime.

## Element Manager & Element Breakdown notes (roadmaps 404/412 — ready for 330)

- **Element Manager is still the DOM table** (`src/components/ElementManager.tsx`), not a Glide grid. Its pure row/sort/search logic lives in `src/lib/elementManagerData.ts` — the single comparator the sort indicator and rows share (`defaultElementSortMode`: Cast Board ID, other categories By Name; deterministic ties; pending rows survive); `rowBuffer` takes `sortForScope(scopeKey)` so a category switch uses that scope's default and never leaks a stale cast comparator. Occurrence counts are memoized per category scene signature + single/multi-value mode (`createOccurrenceCounter`); element deep search is built directly from elements (`buildElementSearchRecords`) without occurrence counts across every category; day stats are memoized. One shared Links button renders in both the portaled header and the no-header pop-out fallback. Roadmap 330 should reuse these pure helpers rather than re-derive sorting/counts/search.
- **Element Breakdown** (`src/lib/elementBreakdown.ts`) is the ONE builder for the Reports-tab table and detailed print: compact rows show element / scenes / pages / unique shoot days / unscheduled; expanding one or all shows scene chips/detail; search and sort use the pure helpers. Unplaced scenes still count toward scenes and pages, fractional pages use `formatPageCount` ("1 3/8"), and placement is explicit (`Unscheduled` / `Not on the schedule` — never `?`). Cast names resolve through `castMembers` via `elementDisplayName`, never `breakdownElements.cast`.
