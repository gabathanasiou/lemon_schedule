# Dropdown input modality — read-only assessment

**Verdict: missing kit behavior, not a fixture bug.** In `@gabriel/ui-kit` v0.2.31
(`449-dropdown-hover-actions` at `0bb6f7a`; paths below relative to that kit),
the last *event* wins, even when the last *input* was keyboard. A browser can
retarget hover when a different row moves under a parked cursor. Entering a row
does not prove the pointer moved. Static trace; the owner's exact page transition
and browser event sequence have not been reproduced.

## Where the jump happens

- `src/DropdownMenu.tsx:213–234,353–358,384`: registration tracks mounted items;
  arrows/typeahead set the index and `pointerDriven=false`. The setter accepts
  the next pointer write unconditionally. Leave correctly clears only pointer state.
- `src/DropdownItem.tsx:186` → `src/DropdownMenu.tsx:274–275`: pointer enter
  passes only the row index. `src/DropdownSubmenu.tsx:402–403` (parent trigger)
  and `src/ContextMenu.tsx:256` write directly. No coordinates or movement check.
- Keyboard reveal (`src/DropdownMenu.tsx:898–909`, `src/DropdownSubmenu.tsx:357–360`,
  `src/ContextMenu.tsx:119–126`) can itself move rows. A resulting enter replaces
  the keyboard target and flips `pointerDriven` back on. That flag prevents
  pointer-induced scrolling, **not** scroll-induced pointer takeover.
- Real movement across rows already wins. Movement *within* the parked row
  after an arrow may not win: there's no new enter. Fix both directions.
- `src/SearchMenu.tsx:365–377,1507,1621,1680` has independent state and
  unconditional mouse enter on records, groups and actions. A false takeover
  also disarms keyboard activation (`:1108`), changes the active descendant
  (`:1354,1381`) and suppresses reveal (`:1400`). Leave is source-aware (`:1749`).
  `src/PickerField.tsx:988` uses this list, as does the app's EntityDropdown
  via PickerField (`src/components/EntityDropdown.tsx:369`). The app's separate
  `DropdownPanel.tsx:162` still has mouse enter; it isn't that adapter's path.

## What “change page” could mean

- `src/useDropdownPosition.ts:196–212` follows page/modal scroll, viewport
  changes and resize; it ignores the panel's own scrolling. Either kind of
  scroll can change hit-testing. Submenu replacement/Back can too (FLIP,
  `src/DropdownSubmenu.tsx:134–139,327–344`). None needs a new highlight.
- Differentiate intentional resets: root open `src/DropdownMenu.tsx:692`,
  filter reconciliation `:890–894`, keyboard child/return versus pointer open
  `src/DropdownSubmenu.tsx:200–218`, SearchMenu query `:1223–1248`. A remount
  initializes a new cursor; index-based lists can also change identity at the
  same index. Neither proves hover theft. No evidence for a particular route,
  paginator or virtualizer. Check the event/source if a jump survives the fix.
- History: `3400138` unified highlight; `6ad471b` fixed the opposite direction
  (hover scrolling a clipped row, app item 187/v0.1.85); `e2eb862` protects
  SearchMenu Enter. App `docs/DESIGN-LANGUAGE.md:889–925` and
  `docs/UI-PRIMITIVES.md:228–230` describe latest-wins and key-lock.

## Small kit-only fix recommended

1. Keep the existing highlight source. Add one shared internal movement guard
   for the row handlers above. For mouse hover use `pointermove`, **not enter**.
   Compare `clientX/Y` with the previous sample for that pointer in the same
   owner document (not page/offset coordinates). Accept any actual delta;
   reject identical positions, including browser-generated moves. Don't rely
   on `isTrusted`, `movementX/Y` alone, timers or animation completion.
2. Track previous coordinates in refs/WeakMap, including moves outside rows
   and pointerdown. A shared passive capture listener can cache the decision
   for the native event before updating coordinates; rows consume that decision.
   Share across portals/panes, isolate pop-out documents, clean up listeners.
   Seed from trigger/context open when available. If genuinely unknown, use
   the first move as baseline unless it reports motion; test a one-step hover
   on WebKit. Risk: losing that first move if tracking starts too late.
3. Keyboard writes always win immediately. Keep the coordinate baseline through
   keyboard reveal, leave/re-entry and pane swaps; never carry the old row
   across close/reopen. Opening under a stationary cursor preserves the initial
   index or none. Keep pointer-only leave clearing. Skip duplicate pointer writes
   to the same row, but switch source even on the same index after keyboard.
4. Preserve deliberate presses, disabled checks, pen/touch tap handling and
   drag cancellation (`src/DropdownSubmenu.tsx:405–432`, `docs/CONTROLS.md:283–291`).
   Don't turn touch scrolling into hover or synthesize clicks. Keep CSS hover,
   single-highlight suppression, keys/lock, ARIA, reduced motion and morphs.
   Check Radix's own move-driven focus/sub-open separately; avoid blanket
   preventDefault. Audit the shared `setPointer` caller in
   `src/RichTextSuggestionPopup.tsx:103` if changing its signature.
5. `SearchMenu.tsx:1735` and `DropdownMenu.tsx:1607` engage open-reveal
   cancellation (`src/revealInScroller.ts:216–243`), not highlight. Keep that
   independent unless a parked cursor demonstrably cancels initial reveal.

## Second report: runaway scrolling near the edge

**Hover alone must never scroll, even with genuine mouse movement.** Treat this
as a separate acceptance criterion. No continuous edge-scroll loop found:
`src/DropdownMenu.tsx:469–493` scrolls on wheel delta; edge cues are transparent
to pointer events. The source guard already skips pointer reveal. The movement
fix may stop secondary highlight jumps but doesn't explain the first scroll.

- Trace the actual scroller's `scrollTop`, panel rect and page scroll together
  with wheel deltas, focus and reveal calls. This distinguishes list scrolling,
  trackpad momentum and panel drift. App-installed `@radix-ui/react-menu/dist/index.mjs:243–246,452–468`
  focuses rows with `preventScroll`, but focuses content on leave without it.
  Also check SearchMenu's separate expand/open reveals (`src/SearchMenu.tsx:1421–1449`).
  These are leads, not confirmed causes. Fix the observed scroll writer; don't
  clamp scrolling or introduce a dead zone over selectable edge rows.
- `dropdown-highlight.spec.ts:109–141` checks only the top edge immediately.
  Start mid-list, move to 1–4 px inside **both** edges without a wheel or press,
  hold through animation and sample every frame, then move slightly along the
  edge. Assert no drift throughout, including after arrow reveal and after
  wheel input settles. Repeat on inner search scrollers and PickerField.
  Confirm wheel, touch scroll and arrows still work.

## Verification for implementation

1. Extend kit `playground/specs/dropdown-highlight.spec.ts:35,109,215,276`
   (fixtures `playground/src/sections/DropdownsSection.tsx:66,154,179`).
   Park a real mouse over a middle row, arrow until keyboard reveal scrolls,
   then scroll the list/page without moving it. Prove `elementFromPoint` at
   the saved coordinates now hits another row; after layout settles assert
   exactly one expected lit row and Enter activates it. Include a deterministic
   same-coordinate pointerover/move replay where browsers omit boundary events.
2. Move 1–2 px within the row now under the mouse: it wins without scrolling.
   Arrow again; verify keyboard wins, leave doesn't clear it, real re-entry
   works. Keep clipped-edge, key-lock and dropdown-menu reopen coverage.
3. Exercise ArrowRight/Left and Back over a parked cursor in the submenu demo;
   extend `context-menu.spec.ts:101,126` (reopen/long list). Test SearchMenu
   query/group reflow and PickerField, checking active descendant and Enter;
   `searchable-dropdown.spec.ts` covers the separate searchable root.
4. Check Chromium/WebKit, motion on/off, iPad tap/drag/Back and pen; no ghost
   selection or second highlight. On kit adoption smoke app Ribbon Layout
   (`e2e/overlay-morph.spec.ts:270–283`) and budget PO (`e2e/budget.spec.ts:774–779`).
   Reuse existing specs; no new smart-test mapping for a kit-only fix.
   Clarify “latest genuine input” in kit `docs/CONTROLS.md` and the app
   design/primitive sections above at bump time. No runtime tests run here.

## Visual follow-ups from screenshots

- **Linked To → Props:** the top fade and chevron obscure the selected row.
  Kit `src/styles/tokens.css:1950–1995` overlaps 22px via negative margins;
  `src/DropdownMenu.tsx:844–845` shows it after just 1px of overflow.
  Prefer a subtle inset edge shadow without a floating arrow. Check both
  ends and themes: label, icon and check must remain legible.
- **Budget → Library → Units → %:** yes, curve the blue focus outline where
  it meets the rounded grid shell. Inset the stroke half its width and match
  the inner radius only at exposed outer corners; keep interior edges square.
  Glide paints on canvas (`vendor/glide-data-grid/dist/esm/internal/data-grid/render/data-grid.render.rings.js:74`),
  so wrapper clipping alone cuts off the stroke. Check first/last cells, ranges
  and scrolling; preserve the fill handle and hit area. Separate from hover.
- **Click outside Glide:** `src/components/InlineGlideTable.tsx:2162–2183`
  tracks clipboard ownership on outside presses but leaves the controlled
  selection intact (`:2463–2464`). On a genuine outside click, clear cells,
  ranges, rows and columns via `onGridSelectionChange` (`:2211–2216`) so
  the cache agrees. Preserve edit commits, owned portal menus/pickers and
  selection-dependent actions. Verify clicking whitespace clears the blue
  outline, switching grids leaves only the new selection, and dragging a
  range beyond the edge doesn't count as clicking outside.
- **Budget → 1200 Producers → Fringes:** one Right press should cross the
  merged heading. `src/components/budget/BudgetGrid.tsx:898–905` spans Account,
  Qty, Unit, Rate, Mult and Currency. Glide advances one underlying column
  per press (`vendor/glide-data-grid/dist/esm/data-editor/data-editor.js:2155–2160`),
  so the first five moves look stationary. For plain horizontal arrows use
  the current visible span (`src/components/InlineGlideTable.tsx:1445–1453`):
  exit past either edge and anchor a merged destination at its first column.
  Verify Right → Fringes, Left → Producers, including hidden/reordered columns.
  On GEORGE, Right must still go to Qty. Preserve text editing and Shift ranges.

## Glide fork requests — proposed behavior

- **Inert cells:** opt-in `selectable: false` independent of renderer and
  read-only status. Display content but ignore clicks/taps, editing and fill.
  Share the merged-cell navigation rule: arrows and Tab skip inert cells in
  the direction of travel; no valid destination means no phantom selection.
  A rectangular range may cross them without writing to them or shifting
  pasted values into neighboring columns. Test an entirely inert row.
- **Expandable DOM detail rows:** the screenshot uses a real HTML table
  (`src/components/ElementBreakdownView.tsx:87–90,250–263,300`). Give Glide
  an opt-in React detail renderer keyed by stable parent ID. Reserve measured
  space below the parent in scroll geometry; mount visible panels across the
  viewport, above canvas and below headers. Keep data indices unchanged.
  Grid arrows skip the panel; its actual controls remain keyboard accessible.
  Support multiple open rows, wrapped content resizing, sorting, scrolling,
  and focus return on collapse. Verify Uncle Billy → details → Mr. Potter.
