# Glide: shared grid mechanics and interaction design

Status: proposed, 18 Dec 2026. Delivery map for RM-475 and its children 463–474 and 476–477.
See [editing and data APIs](glide-editing.md) for 466–471 and the
[dropdown assessment](dropdown-input-modality-assessment.md) for RM-462 and original repros.
Numbers below are roadmap IDs. API names are sketches, not shipped exports.

**Shipped snapshot (2026-12-18):** RM-463 delivered in fork patches 13–14
(`selectable:false` inert contract, merged-span/keyboard navigation, Shift range
skip for inert/merged header cells, dead-end focus bump that consumes the key
instead of scrolling), kit v0.2.33–v0.2.35 (`docs/GLIDE-EDITING.md` §463), and
app `InlineGlideTable` adoption. **RM-472 partial (kit v0.2.36–v0.2.37 + v0.2.42–v0.2.43):**
sticky category/account ancestors shipped in fork patch 15 (`getStickyRowAncestors`,
pinned-band paint/hit-testing, capped stack, scroll-reveal clearance) and wired
into BudgetGrid via `stickyBudgetRowAncestors`; view anchors/post-delete
restoration park rows below the pinned band (`resolveGlideViewRestore`).
v0.2.42 adds smooth sibling push-out (`getStickyRowPush` / `stickyRowPush`,
clamped bottoms, clip-under-parent slices, visible-slice hit testing; tested on
desktop + iPad) wired through `stickyBudgetRowPush`. v0.2.43 fixes clipped-pin
geometry: keyboard/imperative `getBounds` report the visible slice, fully hidden
pins are excluded from pinned lookup and fall back to their body row, pointer
actions keep full-row local coordinates, and horizontal reveal still scrolls
(partial/fully clipped + reveal cases covered on desktop + iPad). Remaining RM-472 scope and
concrete blockers: **arbitrary pinned rows/totals** need a fork row projection
that removes pinned rows from the body's scroll range and offsets (otherwise a
pinned in-flow row duplicates or leaves a hole); no current Lemon grid has a
Glide totals row (Budget totals live in `BudgetScopeFooter`, not in the grid),
and trailing freeze (`freezeTrailingRows`) is the intended reuse point when a
totals-row consumer exists. **Spring-loaded drag expansion** needs a host
tree-drag contract (stable parent keys, compatible-target validation, transient
expansion state outside rows, cancel-on-drop/leave/Escape) plus fork row-drag
hover/dwell + hit-test APIs; no Lemon Glide grid enables `isDraggable`/`onRowMoved`
today (Cast/Element drag paths are dnd-kit lists outside Glide; Budget collapse
is disclosure/menu driven), so there is no honest consumer to verify the feature
against without inventing a new interaction.

## Boundaries and rollout

| Owner | Extend | Keep out |
| --- | --- | --- |
| Vendored Glide fork | Canvas geometry, hit testing, keyboard movement, accessible focus, pinned regions and visible DOM slots | Budget rules, draft storage, app-specific buttons |
| `@gabriel/ui-kit` | `GlideSheet`, `gridModel`, roles, renderers and optional headless controllers with default UI | Project store, production data, currency policy |
| Lemon | `InlineGlideTable` and `glideShell` adapters, stable keys, routing, presence, locks, domain values, undo | A parallel grid, second formula engine or copied kit controls |

**Start with existing code.** The fork manifest already records DOM cells, content bounds,
role-aware paint, hover and change flash. Kit `docs/GLIDE.md` describes range planning,
role/write gates and action cells. App `InlineGlideTable.tsx:775–1041` caches selection
and supports vertical view restore. Inventory consumers per slice before moving a helper.
Preserve existing props and defaults; prove generic behavior with a fixture without Lemon
imports and migrate one real consumer before removing the old path. Extract focused modules
instead of growing InlineGlideTable, BudgetGrid or FormulaField.

1. **Correctness first:** 462 independently; 463 and 464 fix navigation and focus.
2. **Shared foundations:** 465 geometry, 466 transactions and 468 statistics can proceed
   independently. 467 and 476 build on 466. 469 and 477 reuse 476; 470 uses 469 and 477.
3. **Consumers:** 471 can start from Call Times independently. 472 uses 465;
   473 uses 464/465; 474 applies 465/466/469 to comparisons and diagnostics.
   No need to wait for a complete framework before shipping individual fixes.

For fork changes follow `vendor/glide-data-grid/FORK-MANIFEST.json`: update tracked
runtime, declarations and manifest checks together. Never patch installed packages.
For kit changes validate against the matching fork, publish a compatible kit tag, then
pin it in Lemon and update `docs/DESIGN-LANGUAGE.md`. Avoid bundling another Glide copy.
Use existing app selection/presence and `getCellContent` adapters, not canvas pixel inference.

## 463 · One visible stop per cell

Add optional `selectable: false` to the effective cell contract, independent of
renderer. Default unchanged. Read-only remains selectable/copyable; action controls
remain operable; structural headings can still take focus. Inert means no interactive
hover, focus, activation, editor, drag source, fill handle, clear or paste target.
Expose meaningful text to assistive technology without making it an active stop.

- Resolve the displayed column order after visibility, reorder and marker offsets.
  Use `remapGlideSpan` and `src/lib/budget/headerSpan.ts`; never hardcode column counts.
  Plain Right exits the current span at end + 1, Left at start − 1. Anchor incoming
  spans once at their first visible column. Preserve the intended column on vertical
  moves. Skip inert destinations along the requested axis; Tab follows existing wrap.
  Bound search, including entirely inert rows/grids; no valid target means stay put.
- Use the same resolver for pointer admission, keyboard, edit completion and restoration.
  Clicking inert content leaves selection alone. Preserve Shift range geometry and
  editor caret keys. Count merged content once; keep clipboard rectangles aligned
  with blank inert slots. Never compact writes past skipped positions.
- Acceptance: Producers → Fringes → Producers with two presses total. GEORGE → Qty
  still takes one. Cover spans entered from below, hidden columns, disabled actions,
  vertical skip, Tab, range fill and rejected writes.

## 464 · Focus, rounded outlines and memory

Distinguish active selection from a remembered view. A genuine primary click on
whitespace or another grid clears the old selection through `onGridSelectionChange`
including cached selection and presence. Keep scroll. Tab/view switches explicitly
retain their view snapshot; return by stable project/grid/view/row/column keys.
Never resurrect a deliberately cleared range. Reconcile removed/filtered keys through
the existing selection helpers. Ephemeral drafts/details never enter shared presence.

Extend owner tracking (`InlineGlideTable.tsx:2162–2216`) using owner document and
event path, including owned editors, portalled menus, toolbar actions and stats.
Don't clear on focus loss alone, scroll, drag-out or pointer cancellation. Let the
editor commit first; preserve invalid input. Opening another grid must not steal
its first click. Verify pop-outs, two grids, body clicks and navigation back.

Pass the shell radius to the canvas ring renderer. Inset the stroke and round only
corners touching the actual rounded viewport, not every cell. Clip the wash
consistently. Keep fill handle visible and hittable. Check Units → `%`, ranges,
scroll offsets, frozen columns, different zoom and both themes.

## 465 · Measured rows and inline DOM details

The Element Breakdown reference is an HTML `DetailRow` in `ElementBreakdownView.tsx`.
Use it as a visual fixture. RM-327 explores an entire DOM grid; this keeps canvas
rows and provides one full-width React region below each expanded parent.

- Host owns `expandedKeys`, `getRowKey` and `renderDetail(key)`. Keep data indices
  stable. Extend fork row geometry with **body height + detail height**; body paint,
  selection and hit tests exclude detail space. Scroll extents, visible range,
  overlay bounds, accessibility and keyboard reveal use the same offsets.
- Reuse DOM layer and content bounds. Mount visible details plus small overscan,
  clipped below sticky headers and spanning viewport width once across frozen panes.
  Measure via ResizeObserver; batch height changes, preserve top visible key/offset,
  cache by row key and width/content revision. Reuse body measurement for opt-in
  wrapped descriptions. Avoid measuring every row or changing heights during paint.
- Disclosure has an accessible name, expanded state and controlled region. Grid
  arrows skip details; Tab reaches real controls; collapse restores disclosure
  focus. Keep state outside virtualized nodes. No detail in paste/export/row counts.
- Show Uncle Billy → wrapping scene chips → Mr. Potter; verify multiple open,
  expand all, resize, sort/filter, scroll, collapse and editor alignment.

## 472 · Hierarchy and drag

Use host-provided stable parent paths. Pin current ancestors under headers, push
them out as siblings arrive. Reuse trailing freeze for totals. For arbitrary pins
project a stable row key once into a pinned band, never duplicate data or count it
twice. Subtract pinned bands from reveal bounds; cap stack on short screens.
During a valid drag only, dwell over a collapsed compatible parent to expand it.
Cancel on leave, invalid target, Escape or drop. Restore transient expansion on
cancel; preserve explicitly opened branches. Recompute drop target after movement.
Check dragging into Cast, no idle-hover scroll, and keyboard move alternatives.

## 473 · Peek, focus mode and annotations

Optional host `renderPeek` uses existing anchored overlays. Hold Space on an eligible
focused cell for a read-only preview; release, Escape, blur or virtualization closes.
Never intercept typing, checkbox, disclosure or menu keys; offer an explicit touch
action. Focus mode subtly quiets unrelated rows without reducing contrast of errors,
selection or peer indicators. No data edits. Reuse existing hover and glyph lanes
for notes, validation, overrides and links; prioritise errors, expose keyboard text
and avoid overlapping fill handles. Keep existing change flash; RM-444 owns timing.

## Verification policy

For implementation: unit-test movement, stable identities, measured offsets and data
plans. Extend existing playground and app behavioral specs for silent failures; map
any new specs in smart selection. Run repo lint and required suites per change.
Manually check visuals, touch/pen, reduced motion, dark/light and pop-outs. Compare
large-grid scroll and selection performance before/after. Update domain manuals at
adoption; keep plans distinct from documentation of shipped behavior.
