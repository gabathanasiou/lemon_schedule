# Glide Data Grid — upstream API field guide

Status: **read this before building a grid or debugging canvas behaviour.** Covers
the library itself (`@glideapps/glide-data-grid`, vendored at 6.0.4-alpha24).
App war stories: `docs/GLIDE-BREAKDOWN.md`; unused features + storybook tour:
`docs/GLIDE-FEATURE-CATALOGUE.md`; kit wrapper: `../ui-kit/docs/GLIDE-API.md`.
The vendored typings win when this file disagrees.

For fork patches and grid hosts, follow [Targeted reruns](TESTING.md#targeted-reruns).
Keep the vendor README's integrity checks. Verify Lemon-specific patches in
Lemon; the kit playground and standalone source exercise different builds.

Official docs: <https://docs.grid.glideapps.com/> ·
full index: <https://docs.grid.glideapps.com/llms.txt> ·
storybook: <https://glideapps.github.io/glide-data-grid>

## 1. Mental model

Glide is a **canvas** grid, not a virtualized DOM table. There is no element per
cell, so:

- the grid never owns your data — it asks for one cell at a time through
  `getCellContent` and tells you when the user edited one;
- nothing repaints by itself when your data changes — either render a new
  `getCellContent` identity (whole-grid redraw) or invalidate cells with the
  ref's `updateCells`;
- an editor is a **DOM overlay** positioned over the canvas, normally portalled
  into `#portal`; controls painted into cells are drawings, not DOM;
- coordinates are always `[col, row]`, never `[row, col]`; a row-marker gutter
  is **not** a column, so data indexes are unchanged but some callbacks offset.

Three props are mandatory:

```tsx
<DataEditor
  columns={columns}          // memoized GridColumn[]
  rows={rows.length}
  getCellContent={getCellContent} // memoized (col,row) => GridCell
/>
```

Plus the two page-level requirements that are easy to forget:

```html
<!-- Glide's overlay portal, last child of <body> -->
<div id="portal" style="position: fixed; left: 0; top: 0; z-index: 9999;"></div>
```

```ts
import "@glideapps/glide-data-grid/dist/index.css"; // without it the grid has zero height
```

The grid needs a size: `width`/`height` (number = px, or any CSS size) or a
sized parent. `height: "100%"` only works if the parent actually has height.

## 2. Data & measurement props

| Prop | Type | Notes |
| --- | --- | --- |
| `columns` | `readonly GridColumn[]` | Memoize. `title` + `id` (stable, not the index) are the minimum; `width` makes `id` optional. |
| `rows` | `number` | Total row count. |
| `getCellContent` | `(cell: Item) => GridCell` | Memoize. Called for visible cells (and offscreen cells once copy is enabled). |
| `rowHeight` | `number \| (index) => number` | Default 34. Variable rows supported. |
| `headerHeight` | `number` | Default 36. |
| `groupHeaderHeight` | `number` | Defaults to `headerHeight`. |
| `width` / `height` | `number \| string` | Grid size. |
| `freezeColumns` | `number` | Frozen left columns, always visible. |
| `freezeTrailingRows` | `number` | Frozen bottom rows. |
| `overscrollX` / `overscrollY` | `number` | Scrollable space past the content (useful for resizing the last column / leaving breathing room). |
| `initialSize` | `[number, number]` | Skips the first-paint measurement flicker. |
| `minColumnWidth` / `maxColumnWidth` | `number` | Default max 500; values below 50 clamp to 50. |
| `maxColumnAutoWidth` | `number` | Caps auto-sizing; defaults to `maxColumnWidth`. |
| `scaleToRem` | `boolean` | Scales theme metrics with the root font size. |
| `verticalBorder` | `boolean \| (col) => boolean` | Per-column left border. |
| `getCellsForSelection` | `true \| (rect, abortSignal) => CellArray \| (() => Promise<CellArray>)` | Enables copy and offscreen inspection. `true` reuses `getCellContent`. |

`GridColumn` also supports `group`, `icon`, `overlayIcon`, `hasMenu`, `style`,
`grow`, `themeOverride` and per-column `trailingRowOptions`.

## 3. Editing lifecycle

Cells opt in with `allowOverlay: true` (show the editor/preview) and
`readonly: false` (accept changes). `allowOverlay: false` still permits
type-to-edit where a renderer allows it; the two flags are independent.

1. The user activates a cell (double-click, Enter/Space, or type-to-open) and
   Glide raises `onCellActivated` / opens the overlay.
2. `provideEditor(cell)` returns a component (or `{ editor, ... }`) whose props
   include `value`, `onChange`, `onFinishedEditing`, `isHighlighted`,
   `initialValue`, `validatedSelection`, `forceEditMode` and `portalElementRef`.
3. `onChange` updates the in-editor value. `onFinishedEditing(newValue,
   movement)` closes the overlay; `movement` is `[-1|0|1, -1|0|1]`. Passing no
   value = cancel/discard.
4. Glide then calls `onCellEdited(cell, newValue)` — or `onCellsEdited(edits)`
   for a batch (paste/fill). Returning `true` from `onCellsEdited` suppresses
   the per-cell callbacks.
5. You write the value; the grid re-reads it from `getCellContent`. Nothing is
   cached by Glide.

Related props:

| Prop | Purpose |
| --- | --- |
| `onCellEdited` / `onCellsEdited` | Commit one / a batch. Batch is one commit for undo and storage. |
| `validateCell` | Return `false` to reject (shows invalid state) or a cell to coerce the value. |
| `coercePasteValue` | Transform a pasted string per target cell. |
| `onDelete` | Return `false` to block, `true` to delete the selection, or a replacement `GridSelection`. |
| `onFillPattern` | `preventDefault()` to replace the fill handle's behaviour. |
| `onRowAppended` | Enables the trailing add row. Return `"top"`/`"bottom"`/an index to control placement. |
| `trailingRowOptions` | `hint`, `addIcon`, `sticky`, `tint`, `targetColumn` (grid level); `themeOverride`, `disabled` (column level). |
| `onDeleteRows` | Absolute row indexes after a row deletion gesture. |

**The editor's value contract is the #1 source of app bugs:** the overlay opens
on `cell.data`, never `displayData`. Computed cells that need to edit the
displayed value must put it in `data` (our `seededTextCell` helper does this)
and suppress "open + Enter" no-op commits so a seed never becomes a stored
override.

## 4. Selection

```ts
interface GridSelection {
  current?: { cell: Item; range: Rectangle; rangeStack: readonly Rectangle[] };
  columns: CompactSelection;
  rows: CompactSelection;
}
```

- `current.cell` gets the focus ring; `current.range` always includes it and is
  what copy/delete/fill act on; `rangeStack` holds extra ranges in
  `range-select: "multi-rect"` mode.
- `rows` / `columns` are explicit row/column selections, separate from a range
  that merely covers them. `CompactSelection` is a sparse set: iterate it, or
  use `first()`/`last()`/`hasIndex()`; avoid `toArray()` on huge selections.
- Selection is **controlled**: pass `gridSelection` and echo
  `onGridSelectionChange` back, or the grid appears frozen.
- `rangeSelect`: `"none" | "cell" | "rect" | "multi-cell" | "multi-rect"`
  (default `rect`). `columnSelect` / `rowSelect`: `"none" | "single" | "multi"`.
- `*SelectionBlending`: `"exclusive"` (default — selecting one kind clears the
  others) or `"mixed"`.
- `drawFocusRing`, `fillHandle`, `spanRangeBehavior` (`"default"` inflates a
  range to include full spans; `"allowPartial"` does not), `highlightRegions`
  (colour + rect, `style: "dashed" | "solid" | "no-outline" | "solid-outline"`;
  opacity blends), `onSelectionCleared` (Escape), `rowSelectionMode`.
- Row markers: `rowMarkers` (`number`, `checkbox`, `both`,
  `clickable-number`, …), `rowMarkerWidth`, `rowMarkerStartIndex`,
  `rowMarkerTheme`. Always frozen; they do not shift column indexes.

**Rectangle bounds are exclusive**: iterate `x < rect.x + rect.width`, never
`<=`. Our peer-selection and fill code depend on this.

## 5. Clipboard, fill, delete

- Copy is off until `getCellsForSelection` is supplied. It is called with the
  selection rectangle (possibly offscreen) and must return row-major
  `CellArray`, or a thunk for async data. `copyData` on a cell overrides what
  that cell contributes; `copyHeaders` includes headers.
- Paste: `onPaste={true}` reuses `onCellEdited`; a callback receives the parsed
  `values` matrix and may return `false` to handle it itself. The grid never
  appends rows for an oversized paste — return `false` and grow the data first.
- `allowedFillDirections` (`"horizontal" | "vertical" | "orthogonal" | "any"`)
  and `onFillPattern` govern the fill handle. `Ctrl/Cmd+D` / `Ctrl/Cmd+R` are
  opt-in keybindings (`downFill` / `rightFill`); copy/cut/paste/delete/clear
  are built in.
- `onDelete` is the single hook for clearing a selection; it can rewrite the
  target selection before deletion.

Our app deliberately owns clipboard parsing for ranges (`lib/glidePaste.ts`, `lib/glideCells.ts`)
so a paste is one batched commit and synthetic columns (actions, info, disclosure) never leak.
Range copy/cut writes RFC-4180-quoted TSV (`escapeTableCopyField`; tabs/CR/LF/quotes wrapped/doubled)
and every Glide paste path (Breakdown, `GlideShell`, `InlineGlideTable`) parses with
`parseGlideClipboardTSV` — quoted tabs, newlines and doubled quotes round-trip, unquoted text
unchanged; `planGlideCut` copies values as text but skips clearing category/computed/actions and
`clearable: false` columns (`planGlideClear` shares the gate).

## 6. Styling & drawing

- `theme` is a flat `Partial<Theme>`; missing keys come from the default theme.
  Theme keys map to CSS variables (`--gdg-*`) and include `accentColor`,
  `accentFg`, `accentLight`, `textDark/Medium/Light/Bubble/Header`, `bgCell`,
  `bgCellMedium`, `bgHeader*`, `borderColor`, `cellHorizontalPadding`,
  `baseFontStyle`, `fontFamily`, `editorFontSize`, `lineHeight`.
- Precedence: cell `themeOverride` > `getRowThemeOverride(row)` > column
  `themeOverride` > grid `theme`. Cheaper to style higher in that tree; the row
  callback runs per paint, so keep it pure and fast (memoize by row key).
- `getRowThemeOverride` returning `{ bgCell, bgCellMedium, textDark }` paints a
  band across the whole row, including action columns.
- `drawCell(args, drawContent)` wraps a cell's paint: draw background, call
  `drawContent()` for the stock paint, then embellish. `drawHeader` does the
  same per header. Both receive canvas context, theme, rect, hover state and
  sprite manager.
- `customRenderers` register custom cell kinds: `isMatch`, `draw`, optional
  `measure`, `provideEditor`, `needsHover`/`needsHoverPosition`, `onClick`,
  `onSelect`, `onDelete`, `onPaste`. Custom cells are `kind: GridCellKind.Custom`
  and require `copyData`.
- Canvas cannot read CSS variables. Resolve app tokens to concrete colour
  strings before passing a theme (our `createGlideTheme` does this).
- Row markers use `rowMarkerTheme`; `headerIcons` maps names to SVG-string
  factories taking `{ fgColor, bgColor }`; `rightElement` / `rightElementProps`
  mount a DOM node at the end of the scroll region (sticky or filling).

## 7. Input, search, drag & drop

- Cell/header events: `onCellClicked`, `onCellActivated` (double-click,
  Enter/Space), `onCellContextMenu`, `onHeaderClicked`,
  `onHeaderContextMenu`, `onHeaderMenuClick`, `onItemHovered`, `onMouseMove`,
  `onKeyDown`/`onKeyUp`, `onVisibleRegionChanged(range, tx, ty, extras)`.
- Column/row mutation: `onColumnResize(Start/End)`, `onColumnMoved`,
  `onRowMoved`. You must apply the new width/order to `columns`; the grid only
  reports the gesture. `remeasureColumns` recomputes auto widths.
- Search: set `showSearch`, optionally control `searchValue` /
  `searchResults`, and observe `onSearchValueChange`,
  `onSearchResultsChanged`, `onSearchClose`. Ctrl/Cmd+F is the usual trigger;
  the grid only renders the box.
- Drag & drop: `isDraggable`, `onDragStart`, `onDragOverCell`, `onDrop`,
  `onDragLeave`.
- `keybindings` overrides are string accelerators or `false` (e.g.
  `{ downFill: "Ctrl+Shift+D" }`).

## 8. Imperative ref (`DataEditorRef`)

| Method | Use |
| --- | --- |
| `updateCells([{ cell: [c, r] }, …])` | Invalidate specific cells without changing callback identity. |
| `getBounds(col?, row?)` | Screen-space rect of a cell (or the scroll area). Stale for one frame during a scroll. |
| `scrollTo(col, row, dir?, paddingX?, paddingY?, options?)` | Scroll by cell or `{ amount, unit: "cell" \| "px" }`; optional alignment. |
| `appendRow(col, openOverlay?)` | Append through the trailing row and optionally open its editor. |
| `remeasureColumns(selection)` | Recompute auto widths (expensive). |
| `focus()` | Focus the grid. |
| `emit("copy" \| "paste" \| "delete" \| "fill-right" \| "fill-down")` | Run a keyboard command. |

Our fork adds `getContentBounds(col?, row?)` — the cell rect in **content**
space (scroll-independent), used by the DOM-cell layer because `getBounds` lags
a paint during scroll.

## 9. Cell kinds

Every cell extends `BaseGridCell`: `allowOverlay`, `lastUpdated` (a
`performance.now()` stamp that flashes the cell), `style: "normal" | "faded"`,
`themeOverride`, `span`, `contentAlign`, `cursor`, `copyData`,
`activationBehaviorOverride` (`"double-click" | "single-click" |
"second-click"`).

| Kind | Shape highlights |
| --- | --- |
| `Text` | `data`, `displayData`, `readonly?`, `allowWrapping?`, `selectionRange?`, `hoverEffect?` |
| `Number` | `data: number \| undefined`, `displayData`, `fixedDecimals?`, `allowNegative?`, `thousandSeparator?`, `decimalSeparator?` |
| `Boolean` | `data: boolean \| BooleanEmpty \| BooleanIndeterminate`, `allowOverlay: false`, `maxSize?` |
| `Uri` | `data`, `displayData?`, `onClickUri?`, `hoverEffect?` |
| `Image` | `data: string[]`, `displayData?`, `rounding?` |
| `Bubble` | `data: string[]` (read-only) |
| `Drilldown` | `data: { text; img? }[]` (read-only) |
| `Markdown` | `data` (rendered in the overlay) |
| `RowID` | `data: string` |
| `Protected` | no data — draws stars |
| `Loading` | `skeletonWidth?`, `skeletonHeight?`, `skeletonWidthVariability?` |
| `Custom` | `data`, required `copyData`; needs a registered renderer |

`selectionRange` is typed (`number | [start, end]`) but undocumented upstream;
it seeds the editor's selection and is how `seededTextCell` makes typing
replace a computed value.

## 10. Custom cells & editors

A custom renderer is one object:

```ts
const renderer: CustomRenderer<MyCell> = {
  kind: GridCellKind.Custom,
  isMatch: (c): c is MyCell => c.data.kind === "my-cell",
  draw: (args, cell) => { /* canvas paint; return void */ },
  measure: (ctx, cell, theme) => number,        // optional auto width
  provideEditor: () => EditorComponent,          // optional
  onClick: ({ cell, posX, posY, bounds, preventDefault }) => cell | undefined,
};
```

Register with `customRenderers={[renderer]}`. `draw` must not rely on DOM or
layout; use `measureTextCached` and the theme's metrics. A renderer that needs
pointer position sets `needsHoverPosition`; hover state arrives as
`hoverX`/`hoverY` plus `hoverAmount`.

`provideEditor` must be a **stable function identity**. Returning a fresh
component type on every render remounts an open overlay and drops keystrokes.
Keep live config in a ref rather than a dependency.

Column-level editor gotcha: `provideEditor` receives the grid column index,
which includes the row-marker gutter. With markers, `dataCol = col - 1`.

## 11. Performance rules

- Memoize `columns`, `getCellContent`, `provideEditor`, `getRowThemeOverride`
  and `customRenderers`. An unstable identity redraws the whole grid.
- `getCellContent` is a hot path: no allocations where avoidable, no heavy
  computation, no state updates. Build cells from cheap lookups/maps.
- Prefer `updateCells` for a handful of changed cells over a new callback
  identity.
- `getCellsForSelection` loosens the "visible only" guarantee — implement it
  deliberately if the data source is lazy.
- Avoid per-cell `themeOverride` when a row or column theme will do; keep
  `draw` free of layout reads and font parsing (cache measured strings).
- Use `onVisibleRegionChanged` to drive external data loading; it is called on
  scroll, so debounce work.
- Millions of rows are fine; rows are fetched on demand.

## 12. Our runtime: fork, wrappers, kit

- **One runtime.** `vite.config.ts` + `tsconfig.json` alias
  `@glideapps/glide-data-grid` (and its CSS) to `vendor/glide-data-grid/dist/…`,
  pinned `6.0.4-alpha24`. The npm entry stays only for the kit's peer contract;
  nothing resolves to it.
- **Fork deltas** (full list + hashes: `vendor/glide-data-grid/README.md`, `FORK-MANIFEST.json`; kit patches 1–15 + app-local patch 16 eased change-flash fade): `DataEditorWithDomCells` with `getDomCell`/`getDomHeaderCell`; same-frame scroll paint; `getContentBounds`; editor chrome matching the cell; header selection tint across a range; source maps stripped; zero-height header; `openCellEditor` column offset; patch 9 StrictMode-safe `useDebouncedMemo` (keeps hidden a11y cells alive in dev); **patch 10 semantic roles + action lanes (400/416)** — cells carry `glideRole` (`editable`, `calculated`, `read-only`, `structural`, `action`): structural/action skip selection tint, calculated gets a quiet surface + column `ƒ` cue + ARIA description, non-editable focus is muted, action cells keep ONE muted keyboard focus outline (no data fill/fill handle), fill handle only on editable cells, headers keep readable contrast, `theme.glideHoverMode` (`none`/`cell`/`row`, default `cell`) controls decorative hover, custom-renderer click/select bounds + local X expand to a merged span so a painted action lane at the label/span edge hit-tests where drawn, and `glideActionLabel` announces `Action: <label>` in the hidden ARIA mirror; merged-span hover coordinates/bounds expand to the full span and an overlay/modal clears stale hover. **patch 11 realm-safe popout events** — duck-types `pointerType`/`changedTouches` so popout-window `MouseEvent`/`PointerEvent`/`TouchEvent` never hit cross-realm `instanceof MouseEvent` `TypeError` on grid clicks (shipped in kit v0.2.25; Lemon vendor synced). **patch 12 colour-aware selection** — a cell with a deliberate custom background (cell/row/column/trailing `themeOverride.bgCell` and NOT `glideRoleBg`) keeps its hue under selection: each accent layer blends `withAlpha(accentLight, 0.18)` over the fill instead of replacing it with the opaque `accentLight` slab; automatic role/hover surfaces (`glideRoleBg: true`) and default cells keep the exact opaque `accentLight` look; unparseable accent colours fall back to opaque. **App-local patch 16** adds the eased change-flash fade (`flashDuration` cap) on top of kit patches 13–15. Kit owns the drift script (`scripts/glide-fork-drift.mjs --check` = kit `npm run lint:glide`; `--verify` accepts declared target-local patches such as Lemon's 16 after checking shared patch metadata, target manifest hashes and canonical markers; `--sync` refuses targets carrying local patches; `--update-hashes`; kit-side only).
- **Fork patch 17 (RM-526/RM-464, app-local):** `useGlideFill` measures the clipping ancestor’s inner bottom radii for all three DataEditor hosts. `theme.glideCorners` affects selection outlines only, independent of checkbox rounding. `data-grid-render.js` repaints the corner arcs after hover damage; `data-grid-render.cells.js` lights focused action cells like hover and repaints full-lane action cells; `data-grid.js` places the vertical scroll shadow below the lowest still-visible pinned row (it follows the row through push-out). Keep interior edges and fill-handle hit areas unchanged.
- **Fork patch 15 (RM-472, kit v0.2.36–v0.2.37 + v0.2.42–v0.2.43):** `DataEditorProps.getStickyRowAncestors(topRow,totalRows)` returns ordered sticky ancestor row indexes; the fork caps the pinned band to half the body height, refreshes the host callback every render (same-count filters/collapses cannot leave stale pins), paints those rows through the same cell renderers under the column headers, mirrors pinned focus/range outlines including dead-end bump offsets, counts pinned-row damage as in view for immediate press flashes, maps pointer hover/clicks/actions to the pinned visual bounds (anchors, tooltips, context menus, action chooser, presence) while preserving full-row local coordinates for cell renderers, reports keyboard bounds and imperative `getBounds` as the clipped visible slice, excludes fully hidden pins from pinned lookup so they fall back to their body row, keeps horizontal reveal scrolling for pinned rows, clears the band from scroll reveal, and exposes `data-glide-sticky-rows` on the wrapper. Optional `getStickyRowPush(pinnedRow, topRow, totalRows)` returns the next sibling row that pushes a pinned row out as it reaches the band; in smooth-scroll mode mid-row `translateY` clamps the pinned bottom to the arriving row's body top and clips lower pinned rows under earlier ones via `clipTop`. BudgetGrid wires `stickyBudgetRowAncestors`/`stickyBudgetRowPush` (`src/lib/budget/gridRows.ts`) for category → account headers; `resolveGlideScrollAnchor`/`resolveGlideViewRestore` round-trip below-band anchors across view switches. Still open on RM-472: arbitrary pinned rows/totals (needs a row-projection that removes pinned rows from body geometry; no current Glide totals-row consumer) and spring-loaded drag expansion (needs a host tree-drag contract + fork row-drag hover/dwell API; no Lemon grid enables `onRowMoved`).
- **Fork patches 13–14 (RM-463, kit v0.2.33–v0.2.37):** `selectable?: boolean` on `BaseGridCell` marks inert display-only cells independent of role/read-only (`false` skips pointer/focus/activation/editing/fill/clear/paste; a11y exposes text with `aria-disabled` and no active stop; merged-span navigation anchors incoming spans, exits at edges, preserves intended column, skips inert destinations). Range extensions (`Shift+Arrow` and range-to-edge Home/End/chords) skip inert rows/cells and merged header spans; PageUp/PageDown clamped onto an inert boundary row scan back toward the origin for the nearest selectable row; dead-end navigation consumes the key (no page scroll) and nudges the focus/range ring 5px over 300ms with three decaying pulses (`data-glide-focus-bump`; reduced motion skips the animation; Tab still lets focus leave). App `InlineGlideTable` gates inert cells through `src/lib/glideRoles.ts`/`glideCells.ts` and marks empty/disabled info/actions lanes inert; `vendor/glide-data-grid` syncs the canonical files while preserving app-local patch 16; `--verify` confirms parity.
- **Roles & hover helpers:** `@gabriel/ui-kit/glide-controls` (v0.2.27) exports `GLIDE_CELL_ROLES`, `GLIDE_HOVER_MODES`, `DEFAULT_GLIDE_HOVER_MODE` (`cell`), `normalizeGlideHoverMode`, `glideHoverIsActive`, `isGlideCellHovered`, `resolveGlideCellRole`, `isGlideCellEditable`, `glideRoleAcceptsWrites`, `glideRoleShowsDataFocus`, `glideRoleAllowsFill`, `glideRoleDescription`, `withGlideCellRole`, `glideCellRoleOf`, `withGlideHoverMode`, `remapGlideSelectionAfterRows`, plus the colour-aware API `withGlideCellTint(cell, bg | { bg, text? })`, `withGlideRoleSurface(cell, bg)` (automatic role/hover surfaces → `glideRoleBg: true`), `glideSelectionWash(accentLight, accentCount?)` and `GLIDE_SELECTION_WASH_ALPHA = 0.18` (hex/rgb/hsl forms; unparseable falls back opaque). Lemon uses `withGlideRoleSurface` in `InlineGlideTable.withBg` / `applyGlideHoverTint`; deliberate tints (budget/status/flash/`sourceStatusTheme`) keep their hue automatically. `resolveGlideCellRole` returns explicit non-editable roles (`structural`/`action`/`calculated`/`read-only`) BEFORE any writable check; only explicit `editable` or an unstamped cell defers to column/grid-readonly/cell-readonly. Lemon adapts them in `src/lib/glideRoles.ts` / `src/lib/glideTheme.ts`.
- **In-cell action lane exports (416, same entry):** `kitActionFieldCell`, type `KitActionFieldCell`, `isKitActionFieldCell`, `wrapActionFieldActivation`, `actionFieldCellText`, `clearActionFieldCell` (Delete/Backspace empties value/display/copy, keeps lane), `ACTION_LANE` (24), `ACTION_LANE_GAP` (4), `actionFieldLaneGeometry`, `isActionFieldLaneHit`, type `ActionFieldPlacement` (`'trailing' | 'after-text'`). Non-editable roles force `allowOverlay: false`; long labels ellipsize with `…` before the lane; v0.2.25 adds `KIT_GLYPH_ICONS` + `'lock' | 'unlock'` painted glyphs. Lemon contract: `src/components/InlineGlideTable.tsx` uses `wrapActionFieldActivation`/`actionFieldCellText`; `GlideShell` wraps host action-field/glyph/group/trash activations to select that cell first and passes `locked` vs `kbLocked` separately; `src/lib/glideEditor.tsx` edits action-field cells and commits a single-key edit-on-type text Enter (`resolveTextEnterCommit`); `BudgetGrid`/`ExpensesGrid` construct them; `BudgetLibraryTable` still uses `rowInfo`/`infoGlyphCell`. See `docs/GLIDE-BREAKDOWN.md` §In-cell action lane.
- **Column views (402 + 413 + 434):** `GlideViewMenu` + `GlideColumnManagerDialog` + pure `resolveGlideColumns`/store/preset helpers are root `@gabriel/ui-kit` exports (v0.2.24); **v0.2.25** adds `activeGlideColumnPresetId` + `glidePresetNameError`, `Modal aria-modal="true"`, ViewMenu trigger-focus restore (hiding the cursor column never retargets selection to cell 0,0), and the manager dialog following the View-menu theme (light in light pop-outs). **v0.2.26** (installed) ships the **merged Columns page + Presets list** (no Order tab, up/down arrows or Reveal buttons; hidden rows stay listed in place muted with visibility checkboxes; `Save current layout as…` on Columns; `reorderColumn(key, overKey)`/`reorderGlideColumn` + zone helpers), direct header drag callbacks on `GlideSheet` (`onColumnProposeMove` veto / `onColumnMoved`, stable keys), the menu height clamp with `.ui-menu-scroll-cue` (`data-menu-scroll-cue="top|bottom"`) edge hint, and the lock/unlock painted glyphs (`KIT_GLYPH_ICONS`). Lemon hosts columns through `src/lib/glideColumnView.ts` (`useGlideColumnView`) with localStorage key `glide-column-view:v1:<user>:<project>:<grid>`; widths stay in legacy `useGlideColumnWidths` keys. Breakdown adds `src/lib/breakdownGlideConfig.ts` catalog + built-in presets (kit built-in `All columns`; host Essential / Cast / Art Department / Wardrobe / Locations; host built-ins synthesized, never stored as personal, not renameable/deletable; `All columns` reserved; duplicate/reserved rename shows inline alert and keeps editor open; active personal preset derived from live layout + widths; host views match their layout and rematch after reload). Legacy personal preset name collisions migrate on load with a visible ` (personal)` / ` (personal N)` suffix (id/layout kept, written back once; `migratePresetNameConflicts`), and saving with a host built-in name disambiguates via `resolvePersonalPresetName` instead of a silent no-op. `InlineGlideTable` gains `copyAllColumns` (full canonical list for Copy all, including responsive width-hidden columns), `copyFilter` disclosure (`filtered`, `totalRowCount`, `hiddenByCollapse`, `focusLabel`, `focusTotalRowCount` — collapsed bands and category focus disclosed in labels), and `selectionKey` for `viewKey={false}` template grids (View menu/bar disabled, per-department selection memory). `resolveFollowScrollTarget` makes a hidden leader column still scroll the row, clamping to the first visible data column (skipping synthetic `actions`/`info`); personal layout never mutates. See `docs/GLIDE-BREAKDOWN.md` §Column manager.
- **Wrapper choice** — do not add a fourth:
  - full-page database grids → `GlideShell` (`src/lib/glideShell.tsx`);
  - the Breakdown → `BreakdownTabGlide.tsx`;
  - compact grids inside cards/modals → `InlineGlideTable`;
  - kit playground/internal → `GlideSheet` (not a published entry).
- **Painted cells** come from `@gabriel/ui-kit/glide-controls`
  (`kitPickerCell`, `kitGlyphCell`, `kitGlyphGroupCell`, `kitActionFieldCell`,
  `controlCellRenderers`); editors come from `createGlideCellEditor`.
  Both keep Glide external so the app owns the single runtime.
- **Overlay layer.** A grid inside a modal needs its own
  `[data-glide-overlay-layer]` above the dialog (z-index 10001, pointer events
  re-enabled) or the editor renders under the dialog and Radix steals focus.

## 13. Debugging checklist

| Symptom | First suspect |
| --- | --- |
| Blank grid / zero height | Missing `dist/index.css`, or no sized parent. |
| Stale cells after a data change | New `getCellContent` identity or `updateCells` missing. |
| First keystroke after load is swallowed | Lazy overlay chunk still fetching; preload it (our `@glide-overlay-editor` boot import). |
| Typing resets to the seed after each key | `provideEditor` identity changing; editor remounting. |
| Double-click editor closes instantly | Outside-close handler treating the second mouseup as an outside click. |
| Editor invisible inside a modal | Overlay portal below the dialog; focus trapped by the dialog. |
| Wrong column edited | Row-marker offset (`col - 1`) not applied. |
| Range off by one | Exclusive `Rectangle` bounds. |
| Action-lane click misses / hits a neighbour cell | Merged span cells must return the SAME `kitActionFieldCell` + `span` for every span column (fork expands renderer bounds/local X); draw and click share `actionFieldLaneGeometry` — after-text placement measures the label. |
| Typing resets when editing a painted picker/action-field cell | Editor flipped Custom→Text mid-edit; keep the temp cell on the custom kind (`customPicker`/`customField`) and commit a plain `Text` cell on close. |
| Selection doesn't stick | `onGridSelectionChange` not echoed into `gridSelection`. |
| “q” saved instead of `EXT` | Type-to-open key committed as a value; strict pickers must only commit catalogue values. |
| Scroll paint lags on Safari | Stock deferred render; our fork commits the visible region in `flushSync`. |

## 14. Minimal recipes

Read-only grid:

```tsx
const columns = useMemo<GridColumn[]>(() => [
  { title: "Name", id: "name", width: 180 },
  { title: "Role", id: "role", width: 140 },
], []);
const getCellContent = useCallback(([col, row]: Item): GridCell => {
  const rowData = rows[row];
  const key = col === 0 ? "name" : "role";
  return { kind: GridCellKind.Text, data: rowData[key], displayData: rowData[key], allowOverlay: false };
}, [rows]);
```

Editable cell commit:

```tsx
const onCellEdited = useCallback(([col, row]: Item, next: EditableGridCell) => {
  if (next.kind !== GridCellKind.Text) return;
  updateRow(row, { [keyFor(col)]: next.data }); // then the grid re-reads getCellContent
}, []);
```

Painted action cell:

```tsx
getCellContent={([, row]) => kitGlyphCell({
  icon: "trash", label: `Delete ${rows[row].name}`,
  tone: "danger", onActivate: () => deleteRow(row),
})}
customRenderers={controlCellRenderers}
```

Row band from data: `getRowThemeOverride={useCallback((row) => rowThemeFor(rows[row]), [rows])}`.

## 15. Verify

- Pure selection/clipboard/fill logic → Vitest; never assert it again in e2e.
- E2E only for silent breaks: data loss, wrong committed value, persistence,
  cross-window sync. Canvas looks → numbered manual check (`docs/TESTING.md`);
  geometry tests read `data-column-widths`, never painted pixel positions.
- The kit's own Glide grid has `ui-kit` unit + playground coverage; app
  regressions usually surface in `e2e/glide-*`, `crew-glide`, `locations`,
  `day-times-glide`, `budget`.

## Reference index

- Welcome/quick start — <https://docs.grid.glideapps.com/welcome-to-glide-data-grid.md>
- DataEditor props — <https://docs.grid.glideapps.com/api/dataeditor.md>
- Cells — <https://docs.grid.glideapps.com/api/cells.md>
- Common types (GridColumn/Cell/Selection/Theme) — <https://docs.grid.glideapps.com/api/common-types.md>
- DataEditorRef — <https://docs.grid.glideapps.com/api/dataeditorref.md>
- Custom cells guide — <https://docs.grid.glideapps.com/guides/implementing-custom-cells.md>
- FAQ (why canvas, SSR, sorting/filtering) — <https://docs.grid.glideapps.com/faq.md>
- Our app manual — `docs/GLIDE-BREAKDOWN.md`
- Kit wrapper API — `../ui-kit/docs/GLIDE-API.md`
