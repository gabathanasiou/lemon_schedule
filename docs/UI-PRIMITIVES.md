# UI Primitives, Toolbars & Touch — Agent Manual

Status: **read this before building or changing app chrome** (toolbars, tabs, modals, menus,
dropdowns, hover/tap). `docs/DESIGN-LANGUAGE.md` is the canonical design booklet (exact class
recipes, primitive matrix, anti-patterns) — this file is the working summary + gotchas that agents
hit. When they disagree, DESIGN-LANGUAGE wins; update both in the same commit as the code.

## Tabs & Toolbars

- Top tabs (App header, roadmap 258): breakdown, schedule, calendar, design, rules, production,
  reports with per-tab `TAB_ICONS` (`AppHeader.tsx`). Shift+click / right-click = pop-out (desktop
  only, `!IS_COARSE`); ⌘/Ctrl+1…7 jumps (`TAB_ORDER`, `src/lib/appNav.ts` → the `requestTabSwitch`
  effect in `App.tsx`); the active tab of both faces carries `aria-current="page"` — places, not a `tablist`.
  **Icon dock**: when the FULL labels do not fit the row, the tabs dock — only the active tab shows
  text (the kit `Button` drops the icon whenever the label shows: `iconWithLabel={false}`), the rest
  rest as icon-only pills and reveal their label on hover/focus; icon and label are NEVER combined.
  The label stays in the DOM while
  collapsed, so role/name queries and screen readers keep working. `requiredTabWidth` is measured
  once at mount while expanded (`syncTabLayout`) — **MUST NOT** re-measure the docked row when
  deciding (the mode would feed back into itself and oscillate). The selection pill is the kit
  `useSlidingPill` (glides; chases the live reflow) — the `tab-header` variant carries only the active
  text. The app header pill is ALWAYS white (`--ui-tab-pill-plain`) — an accent-tinted fill is A950,
  the tinted bar itself, so it disappears. PageToolbar's fill: `tabPillFillOf(accent, mode)` (dark
  accent chrome = `--ui-accent-pill-bg` A800, light = `--ui-tab-pill-accent` A950).
- `PageToolbar` (`src/components/PageToolbar.tsx`): reusable toolbar with optional sub-tabs. Inactive
  sub-tab `text-zinc-500 hover:text-zinc-900`; the active fill is the row's sliding pill (see above),
  never a button background. Scrolls horizontally with edge fades. Sub-tabs carry `icon`s
  and dock by the same rule (`syncTabsDock`: the strip's full width is measured once at mount, the
  sibling groups live — the tabs are the ONLY group that changes size with the mode); never re-add
  `bg-*` to a `tab` variant's active class. Usage:
  Breakdown (light; Sheet/Element Manager/Glide Breakdown), Design (dark; Ribbon Designer/Colors),
  Reports (dark; DOODs/Element Breakdown), Schedule (light, justify end, no tabs), Calendar (two
  light instances).
- **Header portal pattern**: parent puts `<div ref>` in `rightContent`; child accepts `headerTarget`
  and `createPortal`s its controls there (fallback: inline). Used by ElementManager, SceneSheet,
  GlideBreakdownTab, ColorsTab, RibbonTab, DayManagerPage/CallSheetEditPage.
- **Sub-tab pop-outs mount the CONTENT, never the tab shell** (`App.tsx` SUB-TAB POPOUT WINDOWS):
  each popped sub-tab renders its content component (SceneSheet, ElementManager, DoodTab,
  CrewWorkspace/LocationsWorkspace — same unified workspaces, switches update shared `prodViews`)
  in a `SubTabPopoutFrame`; the main window shows `PopoutPlaceholder`. Mounting the host tab
  component in its own pop-out re-triggers the placeholder (its own id is in `poppedOutSubTabs`)
  and doubles the toolbar. Production → Days pop-outs use the day-popout recipe (plain `PopoutWindow` + `DayManagerPage` local header).
- **Icon audit** (`npm run icons:audit`, `tools/icon-audit.cjs`): renders ONE page with every
  lucide icon `src/` imports — live tab icons badged by where they're used (scanned from
  `AppHeader` `TAB_ICONS` + the `PageToolbar` callers), candidate alternatives under each, and the
  full name list. Use it to review/swap icons with the user before touching code.
- **Merged-view switcher** (roadmaps 177/405): Days Day Manager/Call Sheet keeps ONE sub-tab plus
  a 2-segment icon control **pinned rightmost** in the `PageToolbar` — after the portaled controls,
  so it never moves; theme-aware (dark while the Call Sheet editor is open) and the view mode
  travels in the history place (roadmap 176). Crew/Locations each use ONE sub-tab with the shared
  Classic/Glide `WorkspaceViewSwitcher` in their own workspace header (classic + Glide), not the
  PageToolbar. Recipe: `docs/DESIGN-LANGUAGE.md` §Buttons + §Toolbar composition.
- **Toolbar composition rule** (`docs/DESIGN-LANGUAGE.md` §Toolbar composition): order controls by
  scope with shared controls in a fixed right slot, and divide groups with the shared
  `ToolbarDivider` (`src/components/ToolbarDivider.tsx`; light `bg-zinc-200` / dark `bg-zinc-700`)
  — never hand-write divider strings.
- **Control faces (roadmap 324)** — every chrome control picks ONE shared face (full table:
  `docs/DESIGN-LANGUAGE.md` §Control faces):
  - **Value → morph field**: the AppHeader project title is `MorphActionField` (text-only trigger →
  title field; no leading icon). Enter/✓ commits one rename, Esc/outside cancels.
  - **Mode → toggle**: Schedule **Edit** is a primary `Button` with Pencil↔Check, `collapse`,
    `reserveLabel="Done"`, `iconRoll`, `active`, `keepLabelOnActive` (ON label stays open) and
    `activeTone="info"` (strong blue ON state — kit 0.1.165+). The label reads **Done** while
    editing; the neutral pressed tint is not used.
  - **Panel → icon-first toggle**: `BoneyardToggle.tsx` (PanelLeftOpen/Close, label reveals on hover).
  - **Menu → icon-first trigger**: `revealMenuTrigger()` (`src/components/revealMenuTrigger.tsx`)
    returns the `Button` element for View / Info / Filter; it is a FACTORY, not a wrapper component
    (Radix clones the trigger — a wrapper would swallow the click).
  - **Search/filter → morph field**: Script search + `GlideFilter` use `MorphSearchField`
    (`triggerCollapse`/`triggerReveal`, `collapsedWidth="auto"`); an applied filter term keeps its
    label.
  - **Record picker trigger faces**: `SearchMenu` `triggerVariant` = `primary` (hero adder, e.g.
    bulk **Add roles…**), `subtle` (inline adder, e.g. **Add location** / per-department
    **Add role**), `outline` (value field, e.g. **Report to**). `LocationSearchMenu` `variant`
    wraps it, and `custom` tints the outline blue when the shown value is a local override. The
    Day Crew **Report to** pickers display the resolved day default when the department has no own
    value; a department override gets the blue custom tint and a **Custom value** tooltip. The
    all-crew **Report to** is the section hero: always `primary` with the location-pin icon (no
    custom tint), and every Report-to field reserves a field-sized width (`collapsedWidth` 150
    department / 170 all-crew / 220 in Day Details) so an empty one never collapses to a dash-sized
    chip. The Day Details card carries the same main **Report to** selection (primary + pin) above
    the weather row. A department **pre-call** that differs from the template renders its value
    text amber (no override dot chip; inherited pre-calls stay plain); clearing it stores an
    explicit none when the template defines one, so the day falls back to the normal call time and
    the field shows `-`. Call-time fields carry no book button or `ƒ` formula cue — F1 still opens
    the reference browser. Other location triggers
    are text-first: no pin icon, normal weight, the closed label is the
    main place only (`shortLocationLabel` — no street number/city/postcode) and ellipsizes at the
    button width; the panel keeps the full record. A picker holding a value opens on it (its
    section expanded, list pre-scrolled to the row), and the per-crew Report-to cell uses the same
    `EntityDropdown browse="accordion"` behaviour. Manual: `docs/SEARCH-MENU.md` §3.
  - **Icon-only stays icon-only** (Print, Help, sheet nav, undo/redo) with `title` + `aria-label`.
  - `keepLabelOnActive` is opt-in (kit 0.1.166); tabs always keep the selected label.
- **Action icon canon** (`docs/DESIGN-LANGUAGE.md` §Action icon canon): Duplicate = `CopyPlus`,
  clipboard = `Copy`, Import = `FileUp`, Export = `Download`, Sort = `ArrowUpDown`,
  View = `Eye`, Filter menu = `ListFilter`, Crew group = `Users`, Calendar = `CalendarDays`.
  Check `npm run icons:audit` before adding a new action glyph.
- **Chrome spacing scale — 16 outside, 8 inside** (roadmap 264): every bar (app header, every
  `PageToolbar`, the popout `VersionToolbar`) shares `src/lib/chromeSpacing.ts` (`CHROME_BAR_INSET`
  16px rail · `CHROME_CLUSTER_GAP` between clusters · `CHROME_ITEM_GAP` inside one, incl. around
  dividers · `CHROME_TAB_GAP` for joined tab strips), and marks itself `data-chrome-bar="<name>"`.
  `auditChrome()` (`src/lib/chromeAudit.ts`, on the debug bridge) checks the rendered geometry —
  rails + 4/8/16 gaps — and the seeded-smoke spec asserts it clean, so a new toolbar item that
  drifts fails a test. An edge control whose padding would push its content inward hangs a
  negative margin equal to that padding (the File trigger's `-ml-3 px-3`); a deliberate overlap
  opts out with `data-chrome-skip`; icon-dock math derives from the `_PX` twins, never hand-copied.
- **Scene sheet view order** (`SceneSheet.tsx`): view-only pref `lemon_schedule_breakdown_order`
  (`sheet | sceneNumber | stripboard`, `usePersistState` — the object form `{order}`). A sorted COPY
  drives rendering/navigation — `project.scenes` is never reordered; the Sheet # column always shows
  the TRUE sheet number (array index + 1). `naturalSortSceneStrings`; stripboard order = active
  version's SCENE rows, boneyard scenes appended. `initialIndex` echo-guarded
  (`lastReportedIndexRef`) so the App→prop feedback doesn't yoyo the position in non-sheet orders.
- **Board ID display pref (roadmap 321)**: the Scene Sheet toolbar's **IDs: Cast / IDs: All**
  menu writes `lemon_schedule_board_id_display` (`src/lib/persist.ts` — `useBoardIdDisplay`,
  default `cast`). Closed element cells/chips and rule/link labels use
  `boardLabelForDisplay` (`src/lib/elements.ts`); EntityDropdown PANELS always list every
  category's number, and reports/DOOD/print surfaces always keep their numbers.
- **Project chrome (roadmap 248)**: ONE source — `useProjectTheme()` → `local` (zinc) /
  `drive` (blue) / `shared` (emerald); class tokens + kit accent values live in
  `src/lib/projectTheme.ts` (`PROJECT_CHROME`, `projectAccentOf`, `projectMenuThemeOf`,
  `projectSegThemeOf`, `tabPillFillOf`). Cloud/shared projects tint PageToolbar pills + segmented
  tracks (dark PageToolbars use the raised `--ui-accent-pill-bg` A800, light ones the deep
  `--ui-tab-pill-accent` A950); the dark app header keeps its white pill. Never branch on an
  ad-hoc blue check.

## App Navigation (roadmap 176)

- Tabs + sub-tabs are **places** with hash routes (`#/production/days`); every navigation pushes a
  browser-history entry, so browser back/forward (keys, iPad swipe) and browser forward undo app
  navigation. There is **no in-app back button** right now (user decision — browser buttons are the
  affordance).
- **Production → Days has a sub-sub level** (like a sub-sub tab): `#/production/days` = Day Manager,
  `#/production/days/callsheet` = Call Sheet editor. `prodViews` (`usePersistState` key
  `lemon_schedule_prod_views` in `App.tsx`, passed to `ProductionTab`) holds the Days mode; Crew/
  Locations view also uses local pref `lemon_schedule_manager_view_v1:<crew|locations>:<user|local>:<project>`
  (`#/production/crew|locations[/glide]`, `manager` = Classic; switches/routes write it, App restores
  on project/auth adoption and Production nav; explicit hash wins). `DayManagerPage` receives `dayMode`/`onDayModeChange`; memory persists across tab switches and restarts (fresh open resumes last-used view); editor Back returns without duplicate entries.
- **Day Manager category tabs are a fourth segment** (roadmap 315): `#/production/days/manager/scenes`
  (Overview is the default and is omitted; `all` is explicit). The centered strip is the mini-tab recipe — kit `Button variant="tab"` +
  `useSlidingPill`/`TAB_PILL`, an icon + label per tab (no counts) — inside
  `DayManagerPage`; `AppPlace.dayTab` is the place field (`samePlace` compares it), while a day
  pop-out keeps the local `lemon_schedule_day_manager.tab` pref. The registry's `tabs` metadata
  decides which cards each tab renders.
- **One entry point**: `go(place)` in `App.tsx` (dedupe → `pushState`/`replaceState` → applies
  tab/sub/target state). Never call `setActiveTab`/sub-tab setters directly for user navigation —
  route through `go` (in-tab selections like a selected day/scene are NOT places). One-shot jump
  targets (scene/day/sheet) travel in the history state, not the hash.
- Pure model: `src/lib/appNav.ts` (`AppPlace`, `placeToHash`/`parsePlaceHash`, `placeLabel`, stack
  helpers, unit-tested). The stack rides in `history.state` (`{ lemon, pid }`) so reload-restore
  works; the route is adopted on project open and left untouched on the boot screen.
- **The mounted surface lags the pill by one painted frame** (roadmap 263, `useLaggingValue` in
  `src/lib/useLaggingValue.ts`). The tab/sub-tab state is the URGENT truth — the sliding pill,
  `go`/history and presence publishing all read it directly — while the content area renders from
  a mirror (`contentView` in `App.tsx`) committed one rAF later inside a transition. Reason: React
  flushes discrete clicks synchronously, so mounting the new surface used to land in the SAME task
  as the click; building the stripboard (~200 rows + dnd-kit registration) blocked the pill's own
  position update and starved its glide (measured: first pill movement 176ms after the click,
  after the content was already on screen — "the animation is missing"). Time-slicing the mount
  lets the pill finish its glide while the surface builds; the click task stays ~5ms.
  **MUST NOT** route the pill/nav state, presence publishing, or data-only props (targets,
  indices, categories, popped-out sets) through the lag — surface IDENTITY only (`tab`, sub-tabs,
  `prodViews` modes). While the mirror is behind, the outgoing surface is `inert` (`<main inert>`
  in `App.tsx`): a click must never land on the stale surface (the Glide toolbar's Edit/View sit
  where the Schedule's do) and role queries must wait for the incoming surface. Measure with the
  `@perf tab switch` harness (`docs/PERF-DIAGNOSIS.md`).
- Editing surfaces commit on blur (roadmap 250/251): the manager pages, the
  Report Designer text and the project-title field dispatch when the edit
  finishes (blur / Enter / Escape / leaving the page), so browser back, tab
  clicks and sub-tab switches need no unsaved-changes guard — there are no
  buffer-held edits to prompt about. Pop-out windows never push main-window
  history.

## UI Primitives (use these, not raw HTML)

- **Design language: `docs/DESIGN-LANGUAGE.md` is the canonical booklet — read it before
  building/changing any UI, and update it in the same commit when you change a shared pattern or bump
  the ui-kit.**
- **Overlay morph (menus/panels/modals)**: every floating surface shares the modal FLIP motion
  language via kit `overlayMorph.ts` (`useOverlayMorph` — trigger-anchored scale+fade, animated
  close, `prefers-reduced-motion` + `localStorage lemon_schedule_modal_morph === '0'` opt-out; see
  DESIGN-LANGUAGE §Modal anatomy). New dropdown-like surfaces MUST use it (app shims in
  `src/components/` inject the opt-out key). Don't re-create menu/panel positioning, morphing, or Esc
  handling. **iPad invariants (kit ≥v0.1.64)**: overlays inside modals are finger-scrollable
  (react-remove-scroll cancels touchmoves outside the dialog content; `useOverlayMorph` intercepts
  them at capture). Async search pickers keep the
  input focused — use the shared `DropdownPanel`, NOT the kit menu (its document key-lock eats
  typeahead letters).
- **One positioning engine (roadmap 165, kit v0.1.83)**: EVERY floating menu/panel (kit
  `DropdownMenu`, `DropdownPanel`, EntityDropdown/SelectDropdown/AutocompleteDropdown, GroupedSelect,
  the Glide editors) positions through kit `useDropdownPosition`
  (`ui-kit/src/useDropdownPosition.ts`, re-exported at `src/lib/useDropdownPosition.ts` — the ONE
  source of truth). Fixed + portaled to the current document body; decisions use the **visual
  viewport** (the iOS keyboard resizes/pans it and fires events there, never on `window`; position is
  top/left only — CSS `bottom` is layout-viewport-relative and lands under the keyboard); it measures
  the panel's real content height, flips above when there's no room below (`bestFit` when neither
  side fits) and clamps the height to the chosen side. Re-measures on scroll/resize/visualViewport/
  ResizeObserver. **MUST NOT hand-position a panel, add a second positioner, or cap a panel's height
  with an `!important` class** (that defeated the clamp — menus hung off-screen). Per-menu ceiling =
  the kit `maxMenuHeight` prop (e.g. 256 for the category menus).
- **Keyboard dismissal (touch)**: `useKeyboardDismissOnScroll` (`src/lib/`) mirrors native
  `UIScrollView.keyboardDismissMode = .onDrag` — a finger drag on a surface the focused field does
  NOT live in dismisses the keyboard (dragging within the field's own scroller keeps it). An
  editor-attached floating panel (`.click-outside-ignore` — the EntityDropdown/Autocomplete/ref list
  the field opened, portaled to `<body>`) counts as the field's own surface: scrolling the
  suggestion list must NOT blur (blur = commit + close, roadmap 206).
- **Keyboard keep-visible (touch, roadmap 272)**: `useKeyboardEnsureVisible` (`src/lib/`, mounted
  once in App) — while the on-screen keyboard is up (`visualViewport.height` below the layout
  viewport; desktop and un-pinched states no-op), a focused field that sits under the keyboard (or
  above the visible band) is scrolled inside its own scroller — `scrollableAncestor`
  (`src/lib/scrollable.ts`, shared with the dismiss hook above). iPadOS focus-scroll is flaky
  (device probe 2026-10-16: fixed modals mostly scroll but below-the-fold is unreliable; plain
  pages never restore) — this is the deterministic net; surfaces MUST NOT hand-roll focus
  scrolling.
- **The frame never scrolls (roadmap 273)**: iPad/desktop shell = `h-full` over a `height: 100%`
  `html/body/#root` chain (`index.css`) — NEVER `h-screen`/`100vh` for it: on iPad Safari `100vh`
  is the large viewport, taller than the visible area, and the leftover document scroll range let
  any drag (the sticky header included) scroll the whole frame off — stuck after keyboard
  sessions. The PHONE shell keeps `--app-h` (267) in FLOW — its paint must bleed past the layout
  viewport (a `position: fixed` shell was tried and KILLS the bleed: iOS clips fixed paint at the
  inner viewport) — so the range is neutralised behaviourally: `useBlockPagePan` blocks drags on
  surfaces without their own scroller (the header included; pinch and text-selection drags pass),
  `* { overscroll-behavior-y: contain }` (touch only) stops chains, and `useKeyboardEnsureVisible`
  snaps keyboard focus scrolls home. The leftover range is trimmed structurally: `#root {
  overflow: clip }` and, on phones (`html[data-phone-device]`), `height: 100lvh` — the maximum
  Safari actually paints — so the bleed still paints while zoomed panning bottoms out at the
  bleed band instead of a blank void (`overflow-clip-margin` is ignored by Safari: a hard clip
  killed the bleed — never rely on it). NEVER "fix" document scroll with a JS `scrollTop = 0`
  pin — it fights the finger mid-drag (glitch + threshold, tried 2026-10-16). The `overflow:
  hidden` clip stays removed.
- `DropdownMenu`/`DropdownItem`/`DropdownDivider`/`DropdownSubmenu` (Radix click-to-toggle;
  **single-highlight + keys/lock shared with ContextMenu** — one `.ui-item-highlighted` row, the CSS
  `:hover` fill is suppressed while a row is highlighted (kit `tokens.css`), arrows/Enter/typeahead,
  document-level menu key-lock, panel positioning; `ContextMenuSub` = `DropdownSubmenu`;
  `DropdownItem group="Set"` renders category headers in plain AND `searchable` menus, and the
  search query matches the group label),
  `Modal`+`ModalFooter` (draggable; no manual resize — auto-fits content; one `.ui-modal-overlay`
  dim per window — stacked modals zero non-top dims), `ContextMenu`/`ContextMenuItem`/
  `ContextMenuDivider` (fixed-position), `CellInput` (inline text, Enter confirm/Escape cancel;
  **commits on blur only — never per keystroke**), `EntityDropdown` (see below), `PageToolbar`,
  `Button` (ui-kit toolbar button — `subtle`/`primary`/`outline`/`danger-ghost` variants, `cloud`
  prop for cloud coloring, `theme="dark"`, `iconOnly` for the square icon-only shape; **`outline`**
  is the quiet button that reads as a button at rest — 1px edge as an inset shadow (no size
  change, so it is also the resting face of a morphing button→field control); status pills stay
  bespoke), `Seg` (`variant="track"` — padded-track segmented control with the sliding pill,
  `theme="light|dark"`, `stretch`, per-option `icon`/`ariaLabel`, `tablist`; `variant="chrome"`
  stays the Reports Designer look), `FloatingToggle` (the round pinned device toggle),
  `ColorField`, `Tooltip`, `FloatingTooltip`.
- **Modal tabs (`src/components/ModalTabs.tsx`, roadmap 408)**: app-level shared primitive (not kit) — `ModalTabs` + `ModalTabPanel`: `value`/`onChange`, `options` (`{ id, label, icon?, badges?, dataProps? }`), required `ariaLabel`/`idBase`, `mountedPanels` (only mounted tab ids emit `aria-controls`; active tab must be listed — no dangling references). Real `tablist`/`tab` with roving `tabIndex`, ArrowLeft/Right wrap, Home/End; badges are compact `error|warn|info` chips (optional `count` + sr-only noun phrase) so errors/overrides stay visible on inactive tabs. Used by the Budget line dialog; draft-preserving forms (ExpenseModal) may use `Seg tablist` + mounted `hidden` panels.
- **Modal body rules**: wrap body in `<div className="p-6 space-y-5">`; labeled rows
  `flex items-center justify-between py-1` (label `text-xs text-zinc-300`, annotations
  `text-zinc-500`); segmented toggles = kit `Seg variant="track" theme="dark"` (the hand-rolled
  `p-0.5` recipe is retired). **Footer buttons — one hero, rest ghost**: every modal footer has
  exactly ONE hero = the primary action (kit `ModalFooterButton` — the registered `solid` style,
  mode zinc / project accent on an accent surface); a body primary uses `Button variant="solid"`
  (same tokens). EVERY other button (Cancel, Import) is `variant="ghost"`; destructive actions use
  `variant="danger"`/`danger-solid`. Never hand-write footer button classes.
- **Modal theming (roadmap 333)**: the app `Modal` shim applies `projectModalThemeOf` — every
  project kind is an ACCENT surface: painted inner header card, neutral body/footer, accent
  selection states, and a primary `Button` on the identity header step (`--ui-btn-primary-bg`).
  The modal primary (footer hero + body `Button variant="solid"`) uses the shared `solid` tokens —
  mode zinc, project accent on an accent surface. Dialog content carries `aria-modal="true"` (kit v0.2.25). Local zinc; `ProjectDialogProvider` shares the
  mapper with dialogs. Never hand-tint modal bodies with `bg-blue/emerald-*`; the shim pins
  `theme="dark"` (two-layer rule), so a light page scope never flips an overlay.
- **Project chrome (roadmap 311)**: wrap the app header / pop-out toolbar / page toolbar in
  `ProjectChromeScope` (`src/components/ProjectChromeScope.tsx`) — one kit `ThemeScope` publishing
  `mode`, the project accent and `context="chrome"`. Bar/hover/title-ring/tab-pill read
  `--ui-accent-header-*` / `--ui-tab-*`; never hand-write `bg-blue-950` / `bg-emerald-950` or
  `PROJECT_CHROME` class strings. A one-off accent chip OUTSIDE a toolbar scope carries
  `data-accent={projectAccentNameOf(theme)}` + an `--ui-accent-*` fill (Sort/Boneyard chips).
  `PROJECT_CHROME` is the status-bar `barHex` only.
- **Dialogs (confirm/prompt/alert) are Modal sub-elements**: `useDialog()` renders through the kit
  Modal's `flat` chrome (no header/footer bars — title row + buttons on the body surface) so they
  inherit the morph, one-dim backdrop, viewport clamp and coarse sizing. **Enter ALWAYS triggers the
  primary action** (document-capture in the kit Dialog — even with focus on the X close button);
  Esc/outside/X = cancel; DNWA checkbox via `suppressKey`. `NewProjectModal` and `TrashModal`
  (File → Trash…, per-kind `ItemCard` sections + Empty) are kit-Modal surfaces — reuse the pattern,
  never hand-roll overlay divs.
- **Picker/search resting state (MANDATORY app-wide)**: rest as value trigger + chevron, never a search input; press/click/Enter/Space morphs in place to focused field + panel; select collapses; Esc/outside returns focus. Rule: `docs/DESIGN-LANGUAGE.md` §Picker/search resting state; kit `MorphActionField`/`PickerField`/`SearchMenu`.
- **SearchMenu** (kit, roadmaps 172 + 318): the ONE catalogue-search surface — a
  **picker**, not a filter or a cell editor. Full manual: **`docs/SEARCH-MENU.md`**
  (model, every prop, decision table, keyboard, app map). Two modes:
  - **`inline`** — the field is always visible (manager sidebars); click/focus opens the panel.
  - **`expandable`** — the **button → textbox morph**: a primary `triggerLabel` button
    cross-fades into a field (animated `collapsedWidth` → `expandedWidth`), focuses it on open,
    and collapses on select / Escape / outside click. The panel measures the expanded layout
    once and opens at the **final** rectangle while the width morph animates (never the
    collapsed-edge jump). `triggerIcon` = **MapPin for location fields, Plus for adders**; the field's `leadingIcon` defaults to it (magnifier), `null` hides it, any node swaps it (`inline` too; `DropdownMenu searchable` mirrors with `searchIcon`).
  - **Categories**: `browseExpanded` = plain, **non-interactive** headers with every record
    open (short catalogues); `expandableGroups` + `groupExpandMode="single"` = accordion
    (long catalogues). During a query every category is a plain header. A plain header has no
    chevron, pointer, hover fill or keyboard stop — it must never look selectable. **Categories
    only expand/jump — never perform the add** (no `onSelectGroup` for adders). Clicking a
    category keeps the field focused, so typing still filters. Items under any section header
    (accordion / open / query) are indented one small step; a picker holding a value opens on it —
    its section instant-expands before first paint and the list is pre-scrolled to the selected row (single + multi). **Sticky category headers (kit v0.2.27):** category/group headers pin to top of `[data-search-scroller]` while records scroll; active topmost gets `data-stuck` soft shadow (visual only; keyboard order unchanged; `SEARCH-MENU.md`).
  - **Actions**: `emptyActions` (no-match only — e.g. “Add “…”“”); `leadingActions` / `footerActions` are pinned, always-visible rows (e.g. leading **“New location…”**) whose callbacks receive the query. `fieldActions` are icon buttons INSIDE the expanded textbox (right edge) for the draft — e.g. **Plus → create from the typed query**; the shared `MorphFieldAction` shape (`{ key, label, icon, onClick(value, { close }), keepOpen? }`). Default icon Plus. `hideLeadingOnEmpty` drops the leading row when the empty state's query-aware action already covers the same create path (Add location: “hello” → only **“Add “hello”…”**).
  - **Deep search**: comma tags AND-match label/`detail`/category/`keywords`/`fields[]`; the matched attribute becomes the row snippet. `detail` is searched, so it is a display **value**, never `"Label: value"` (field labels must not match). Reuse `parseSearchTags` / `searchMenuContent` / `buildSearchMenuRows` for any jump/highlight bookkeeping — never a second matcher. Manager rows use the board-numbered identity (`1. BOB`; cast subtitle = artiste) — `lib/managerSearch.ts`.
  - **Keyboard**: ↑↓ actionable rows (plain headers skipped), **→/←** expands/collapses a category in accordion browse, Enter activates the highlight (opening highlights the first list row, not a pinned create action), Esc closes.
  **Limits (by design)**: single-select OR `multiple` (draft + footer hero, below) ·
  synchronous items only (async lives on `PickerField.loadItems`) · no inline create/rename
  (actions instead) · no controlled `open` · fixed trigger structure (icon + label).
  **Use for**: standalone catalogue pickers (locations, crew roles/people,
  days, report fields) and bulk ACTIONS ("Add roles…"). **Do NOT use for**: grid/cell editors
  (`EntityDropdown`), short fixed option lists (`SelectDropdown`/`AutocompleteDropdown`),
  async place search (`PickerField`), or toolbar filters (`MorphSearchField`).
  **`multiple` mode** (`selection.ts`): a row click TOGGLES and the panel stays open; checked
  rows keep the selected wash, the keyboard cursor stays the neutral highlight; the sticky
  footer hero (`commitLabel(count)`) is the ONLY commit (`mode: 'draft'`), Escape/outside
  cancels, group headers become per-group select-all, ⌘A stays native. `mode: 'live'` is
  `PickerField`'s value mode (commit on close). Never close the panel on a toggle.
  **Value pickers = `PickerField` (322)**: `EntityDropdown`/`AutocompleteDropdown`/
  `SelectDropdown`/`GroupedSelect` are thin adapters; manual `docs/PICKER-FIELD.md`.
  **App adapter**: `LocationSearchMenu` (`src/components/location/`) — grouped by location
  type, searches address/contact/phone, id-keyed values, optional add-the-typed-name + clear.
  Current map: master location = `browse="open"`; **all Report-to pickers = `browse="accordion"`**;
  Add location = accordion + `newActionFirst`; master Add role = accordion; per-department Add
  role = open (plain role headers, count 0 when only “Add new person…”).
  **Trigger fit**: `clipTriggerLabel` (`src/lib/searchMenuTrigger.ts`) fits a long record
  name to the collapsed width — use it for every expandable trigger, never re-derive the
  formula.
  **Value-field pickers**: `browseAll` (flat list on open, no category rows) + `selectedId`
  (the current record tinted + checked, the panel opens scrolled to it, the keyboard starts
  there) — kit 0.1.129-134; used by the Element View header picker and the Production
  Details timezone. Row scrolling uses the panel's own scroller, never `scrollIntoView`
  (that also scrolls the page/modal in Safari and moves the list under the pointer).
  **Adoption audit (318)**: Key Positions → Assign (crew grouped by department), the
  Element View header picker, the Production Details timezone, the Script scene sidebar
  (scene records — number/set/location/cast, jumping the script) and Trash (sections as
  categories; picking expands + flashes the row, restore stays a click) are SearchMenu.
  Audited and deliberately KEPT plain: **Day Types sidebar** (a 3-10 row registry — the
  plain filter is enough), **Reports category sidebar** (a category navigator, not a record
  picker; its main-window/popout copies are ONE component,
  `reports/ReportCategorySidebar.tsx`) and the **nearby hospital/police** fields (in-cell
  `EntityDropdown`; item 171 deletes them). The **day picker** moved (324 follow-up) to the
  kit `SearchMenu` — the prev/next stepper is the expandable trigger, the weeks are
  accordion categories that ALL start expanded (`browseExpanded` + `expandableGroups`; the
  current day is revealed before paint) and can fold individually, and the field filters by
  day number, ISO/short/long date, weekday or week. Kit-dependent leftovers → roadmap **319**.
  **Searchable menus need a no-match state**: the kit `DropdownMenu` renders
  `No matches for “…”` when a searchable query hides every row (in-panel box and
  trigger-as-search). **Theme gotcha**: a component calling `useKitTheme()` ABOVE its own
  `<Modal>` reads the PAGE theme — pass the modal's theme explicitly. Dark + neutral
  (zinc) checked boxes/radios are **black with a white mark + 1px white ring** (kit
  0.1.135); never the old light-gray fill that vanished on dark.
- **Morph fields** (kit 0.1.135): **`MorphSearchField`** (filter preset) and
  **`MorphActionField`** (inline create/rename preset) share ONE **`MorphFieldShell`** —
  button → textbox, no dropdown. `MorphActionField` renders a primary trigger, an optional
  field icon, and **action buttons inside the right edge** (Check = submit, X = cancel,
  custom actions like MapPin); Enter submits, Escape/outside/X cancels, submit collapses.
  `SearchMenu`'s expandable trigger uses the same shell and takes `fieldActions`. Icon
  buttons/chevrons use **`useIconButtonSize()`** (20px/14px fine → 32px/18px at coarse 0.5,
  max 36px/20px); widths are fixed px by design. Full manual: kit `docs/MORPH-FIELDS.md`.
- **MorphSearchField** (kit): the FILTER trigger — a `Filter` button that morphs into the
  kit input and keeps its term when collapsed (unlike SearchMenu's clear-on-close), Escape
  clears, click-away collapses. Pass `triggerLabel` / `triggerIcon` to name the active term
  and swap the icon (Glide uses the query + a funnel, with no accent tint). Used by every
  Glide page toolbar (`GlideFilter`, roadmap 172); a record picker still uses SearchMenu.
- **FormulaField** (app, roadmap 346): `components/budget/FormulaField.tsx` — plain-text input + caret autocomplete (`useDropdownPosition` + overlay morph; bare `=` opens categorized suggestions) + trailing Book/F1 (no commit); Esc: book → suggestions → cancel. ONE registry (`lib/budget/formulaBook.ts`); line refs = labels bound to ids for `.Qty/.Rate/.Mult/.Total` via two-stage picker (`.` reopens; invalid blocks commit). Inline cells wrap ≤6 lines via portal; direct `@` uses `ScheduleLinkField`.
- **Control-face audit (roadmap 344)**: budget adopt/keep decisions live in `docs/DESIGN-LANGUAGE.md` §Control faces — update that table when a face changes.
- **EntityDropdown**: multi mode = comma-separated value typed in the input; single mode =
  search-then-select. `items` is REQUIRED (no context fallback — pass cast/entity items explicitly).
  `displayMode` picks the value space (`id` fields vs `name`); pass **`resolveBy="id"`** when values
  are ids but the user should see names (crew people, locations in link rows). RM-449 opt-in
  `editRecord`/`onEditPendingChange` forward to kit `RecordEdit<T>` only for id-keyed pickers
  (row click still selects; the info lane opens the editor without closing the picker, and `open()`
  settles on every exit); `GlideColumnEditor` entity configs carry `resolveBy`/`editRecord` and the
  overlay refreshes live entity configs by row/col so a renamed definition rebases its draft by ID.
  Keep `useGlideModalShield`/modal-aware Escape when a picker-launched modal sits above a Glide cell.
  As a cell editor ALWAYS separate commit from exit: `onChange` updates the value, `onExit` leaves
  edit mode (never call both in one handler — editor unmounts and can't reopen). **Domain lists stay
  grouped**: location pickers use `locationOptions(project)` — add-new first, then the Locations DB
  grouped by location type (search `name` + `group`, never re-sort across headers); crew pickers
  group by `crewRoleGroup`/`departmentOrder`. Standalone location fields use
  `LocationSearchMenu`; never a flat location or role list.
- `TimeField`/`DurationField` (`src/components/`): shared kit formula-field shell for call-time
  expressions (`@Crew call`/`@Camera` tokens, fragment autocomplete, preview popover, normal/=/math/==
  modes and touch keypad) + the shared duration planner/keypad recipe; `TimeField boxed`
  draws the kit textbox face (`inputCls('sm')` — the SearchMenu field) for chrome-level fields
  (crew pre-calls). `GroupedSelect`
  (`production/day/`): grouped single/multi-select rendered through the kit `DropdownMenu` —
  `DropdownItem group` headers + searchable category matching, one positioning/morph path; an
  omitted `theme` follows the ambient kit mode (light page vs dark modal). `EntityItem.group` still renders headers in the bespoke `DropdownPanel` for EntityDropdown.
- **Key patterns**: click-to-toggle menus (never `group-hover`); Lucide icons `w-3.5 h-3.5 shrink-0` in menus.
- **Inspector rows** use `src/components/inspector/` (42px label column, groups/sub-groups) — grammar + MUST-NOTs: `docs/DESIGN-LANGUAGE.md` §Inspector & control rows. Never fork a row. Docked Budget inspector, sheet reserve and category rail share `useInspectorPresence` (220ms; reduced-motion/`modal_morph=0` settle immediately; leaving panel inert). Budget Inspector's Globals peer destination uses the shared result-first row, on-demand `FormulaField`, info lane (120ms hover, instant keyboard, 44px coarse) and `BudgetGlobalModal` detail — never a second formula model or delete path (`docs/BUDGETING-SURFACES.md`). RM-450: the shell owns tab/mode/draft/modal routing while `BudgetInspectorLine` / `BudgetInspectorVersion` / `BudgetInspectorGlobals` are props-in destinations; the header uses shared `InspectorSeg` fit fallback beside a compact book-icon Library trigger, docked body scrolls alone, and narrow uses the kit Modal's single scroller (`fit="visible-if-needed"`). Alert cards read semantic `--ui-warning-*` / `--ui-danger-*` tokens in both themes.

## Glide grids (`InlineGlideTable`)

Engine mechanics (canvas, `provideEditor`, pagination, fill/paste) live in **`docs/GLIDE-BREAKDOWN.md`**. These are the shared surface rules, used by every manager/day/budget grid:

- **Semantic cell roles (roadmap 400)** — ONE model shared with kit (`src/lib/glideRoles.ts`; `resolveGlideCellRole(cell, { columnEditable, gridReadOnly })`, `stampGlideCellRole`): `editable` (writable+unlocked+not readonly), `calculated`, `read-only`, `structural`, `action`. Explicit non-editable roles win BEFORE writable check — only explicit `editable`/unstamped defer to column/grid/cell flags (formula/override read-only in writable columns; structural/action locked). Paint, keyboard, paste, fill, cut/clear read one role (`isGlideCellEditable` gates bulk writes); never re-derive per cell. `calculated` non-editable: **quiet persistent calculated surface** (`#eef3f8`/`#1f2a36`, hover `#e3ebf3`/`#283646`), header `ƒ` cue on `role: 'calculated'` column + ARIA description. `read-only`: neutral grey disabled, muted focus (selectable/copyable, no fill handle). `structural`: band intact, no range tint, ONE outline focused merged span. `action` glyphs (disclosure/info/trash): press feedback only, no persistent rectangle/fill handle; keyboard-focused keeps ONE muted outline, glyph painted through selection/collapse/keyboard. Caller `themeOverride.bgCell` wins over role tints, keeps hue under low-alpha selection wash (`withGlideCellTint`/fork patch 12, kit v0.2.27); automatic role/hover surfaces (`withGlideRoleSurface` → `glideRoleBg`) + default keep opaque `accentLight`. Never hand-tint editable blue/read-only white.
- **Hover policy**: `hoverMode: 'none' | 'cell' | 'row'` (`normalizeGlideHoverMode`; `DEFAULT_GLIDE_HOVER_MODE = 'cell'`). `GlideSheet`/`InlineGlideTable`/`GlideShell`/`BreakdownTabGlide`/kit playground default **`cell`**; `row`/`none` opt-in per grid (`none` hides decorative hover only). **Selection & headers**: selected/covered headers quiet `bgHeaderHasFocus` + `textDark`; peer selection exact keys only (`resolveGlideSelection`/`reconcileGlideSelection`) — hidden column/collapsed ancestor → quiet activity, filtered/deleted/other-version → nothing; never ring neighbour (`docs/PRESENCE.md`). Selection cache (`adoptGlideCachedSelection`/`resolveGlideCachedScopeSelection`) reconciles on adoption/remount; scope switch publishes immediately (`peerSelectionPublishDecision`). Raw `DataEditor` honours `cell`/`row`/`none` via `lib/glideHover.ts` (`useGlideHoverState`, `applyGlideHoverTint`), clearing stale hover under menus/dialogs, row-order/signature changes, toolbar/View-menu interactions. **Personal column views (402/434):** kit `GlideViewMenu` (`data-glide-view-bar` compact bar or toolbar trigger) + `GlideColumnManagerDialog` drive `useGlideColumnView` (`src/lib/glideColumnView.ts`): stable-key layout `{ mode: 'all' | 'custom', order, visible, frozen, widths? }`, locked lead, frozen prefix, last visible can't hide, custom hides new fields until revealed; local-only `glide-column-view:v1:<user>:<project>:<grid>` (never project/undo/sync; Budget/Cost include version id), widths in legacy `useGlideColumnWidths` keys, presets snapshot/restore widths, hidden widths survive resize, Reset widths where supplied (Budget, Cost Report, Crew, Locations, Breakdown, Element Manager). **Kit Manage Columns dialog (v0.2.26):** **Columns** (merged page: search; `Save current layout as…`; Show all/Reset order/Reset widths; non-locked rows drag grip + visibility checkbox, hidden rows muted/re-checkable; locked label-only `Pinned`, identity pins; drag commits once via `reorderColumn`, focused grip ↑/↓ reorders; no Order tab/arrows) **Presets** (list-only apply/rename/delete). Hide/reorder is personal pref outside history/sync — no undo entry. View menu groups secondary views under **Column views**, display options under **Display**. Active personal preset derives from live layout + widths (resize/divergence clears; explicit choice wins ties — `resolveGlideActivePresetId`); `All columns` reserved; duplicate/reserved rename inline `glidePresetNameError` keeps editor open; legacy collisions migrate to ` (personal)`/` (personal N)` (`migratePresetNameConflicts`); built-in saves disambiguate (`resolvePersonalPresetName`). **Direct header drag** (`onColumnProposeMove`/`onColumnMoved` → `reorderColumn` once) in Breakdown/GlideShell managers; guards one zone, same column group, never actions lane; hidden keep slots/widths. Embedded grids — day-owned (Times, Precalls, Crew roster, day Locations, Overtime, Call Times fallback) + template/modal pass `viewKey={false}` + `selectionKey`: no View bar, menu disabled, selection memory. Hidden columns drive no render/edit/copy/paste/fill/cut/clear, stay in data, hide clears cursor (never retargets neighbour), peer `knownColKeys` includes logical keys, spans remap (`remapGlideSpan`), filters search hidden; follow never reveals hidden/mutates layouts — hidden leader scrolls row, clamps visible column (402: first visible data column skipping `actions`/`idLock`/`info`; Breakdown: nearest visible canonical). **Breakdown views (413/434):** `breakdownGlideConfig` catalog = fixed Scene #/Pages/Script Day, I/E, Set, Location, D/N, Description, Cast, Notes + registry categories (cast/set excluded; Cast once; `breakdownElements.cast` never a column; hidden excluded; customs All); built-ins after All: Essential, Cast, Art Department, Wardrobe, Locations (synthesized; not personal/renameable/deletable, rematch after reload); **no default freeze** — Scene # plain editable text, no info lane, draggable default, explicitly pinnable (saved pins kept; Reset restores unpinned); double-click Scene # edits the number; Scene Sheet stays explicit via row-marker double-click (Shift+double-click pops out), Alt+Enter or row menu (RM-443); Shift+Enter adds below, Alt/Option+Delete confirmed delete; row menu Open Scene Sheet/Insert ›/Duplicate/Delete + copy/paste/clear/Copy table ›; contextual Delete row menu/touch, no toolbar Add/Delete buttons (RM-443); row-marker gutter distinct from Scene #; status bar + role=status filter banner; Wrap descriptions (`allowWrapping`); pop-out `ThemeScope`; R3/R4 gates write/delete/append/selection; `Clean Empty` confirms then one-batch deletes empty scenes; paste `parseGlideClipboardTSV`; `onCellActivated` role gate. **Menus stay short:** View: Manage columns…/Show all/Reset order & widths, **Column views** ›, Wrap descriptions, **Display** ›; More: **Copy table** ›, **Import / Export** ›, Sort by scene number, Remove empty scenes…; header right-click **Column options**: Sort, Hide “Column”, Manage columns…, Show all columns; Escape refocuses grid. Doc: `GLIDE-BREAKDOWN.md`. **Whole-table copy (403):** ONE shared `TableCopyMenu` (`src/components/TableCopyMenu.tsx`, `src/lib/tableCopy.ts`) — `TableCopyDropdownItems` in View **Copy** groups, `TableCopyContextItems` in menus, `TableCopyMenuButton` (`Copy ▾`) in classic toolbars. Both actions copy rows + headers/scope, skip synthetic/restricted/phantom, never touch store/undo, write quoted TSV + HTML. Element Manager copy skips synthetic **Lock + Delete**; Budget/Cost `gridRows` expose raw numbers (2dp money, signed variance, percent 0–100 one decimal), `*Display` keeps formatted paint. `copyAllColumns` adds personally hidden columns (Budget/Cost full canonical layout); `copyFilter` (`filtered`, `totalRowCount`, `hiddenByCollapse`, `focusLabel`, `focusTotalRowCount`) on Budget/Cost Report/Expenses, disclosing collapse/focus/scope; Budget locked disclosure lane labelled `Row disclosure`. Single-cell Clear defaults (RM-442): Budget line Description/Groups/Fringes empty; Unit Day/first unit; Rate 0 (override protected); X/Mult 1; Qty layered reset; formula/structural/locked/read-only protected; one undo. Expenses descriptions keep prior text (host guard). **Budget/Cost all columns visible + compact summary (407; columns superseded 2026-12-15):** Budget/Cost render full `columnLayout.ts` at every width (narrow: horizontal scroll); no `ResponsiveColumnsNotice`/Show-all pref/width-hidden columns (`useResponsiveBudgetColumns` full list; `responsiveColumns.ts` keeps `shouldAutoCollapseRail`); 402 View bar still hides/reorders/freezes; band headings span Qty→Currency while contiguous, else first visible member paints `row.item` + info lane, others blank structural (`headerSpan.ts` + `BudgetGrid`). `BudgetKpis` = ONE compact summary bar (headline + chips + Show/Hide breakdown; `lib/budget/summary.ts`, zero variance **On budget**); `BudgetScopeFooter` only scope/cue text — never re-tile totals. **Kit v0.2.25–27:** ViewMenu focus restore, manager theme, `KIT_GLYPH_ICONS`, fork patches 11–12 (realm-safe popouts, colour-aware wash), merged Columns/Presets + header drag.
- **Inert cells, merged spans, range skip and dead-end bump (RM-463; kit v0.2.33–37):** `selectable:false` is the ONE display-only contract (`isGlideCellSelectable`/`withGlideCellSelectable`; `textCell`/painted control cells accept it) — no hover/focus/selection/click/activation/editor/fill/clear/paste target, while its text stays in the accessibility mirror and clipboard/Delete rectangles keep blank aligned slots (never compacted writes). Navigation exits merged spans at their visible edges, anchors incoming spans at their first column, keeps the intended column vertically and skips inert stops (Tab follows the same keybinding). Shift range extensions and range-to-edge keys skip inert cells/rows and merged header spans; PageUp/PageDown clamped onto an inert boundary row scan back toward the origin for the nearest selectable row. A navigation dead end consumes the key (no page scroll), keeps the selection and nudges the focus/range outline 5px over 300ms with three decaying pulses in the attempted direction (`data-glide-focus-bump`; skipped under reduced motion). App wiring: `InlineGlideTable` gates activation, applyEdits/paste/fill/cut/clear/flash and copy/cut predicates through `isGlideCellSelectable` and marks empty/disabled `info`/`actions` lanes inert; `e2e/budget.spec.ts` covers merged-heading/GEORGE navigation; kit fork patches 13–14 + `playground/specs/glide-editing.spec.ts`. **Sticky Budget ancestors (RM-472; kit v0.2.36–37 + v0.2.42–43, fork patch 15):** `GlideSheet`/`InlineGlideTable` accept `stickyRowAncestors(topRow, totalRows)` and `stickyRowPush(pinnedRow, topRow, totalRows)`; BudgetGrid supplies `stickyBudgetRowAncestors` / `stickyBudgetRowPush` (`lib/budget/gridRows.ts`), pinning the current category → account header rows under the column headers, capped at half body height, with scroll reveal clearing the band. The next sibling pushes each pinned row smoothly out in smooth-scroll mode (mid-row `translateY`): the pinned row's bottom clamps to the arriving body row's top, lower pinned rows clip under earlier ones, and hit testing covers only each row's visible slice so gaps fall through to the arriving body row; when no sibling arrives the row stays pinned. Pointer/actions/selection keep full-row local coordinates for renderers; keyboard bounds and imperative `getBounds` report the visible slice, and fully hidden pins fall back to their body row; pinned focus/range outlines + bump offsets paint inside the clipped band; pinned damage repaints immediately; horizontal reveal still scrolls. Embed exposes `data-glide-sticky-rows="0,1"`. View-switch anchors and post-delete restoration (`resolveGlideScrollAnchor`/`resolveGlideViewRestore`/`InlineGlideTable`) round-trip below-band anchors. Still open on RM-472 (concrete blockers in `plans/glide-architecture.md` §472): arbitrary pinned rows/totals need a body-excluding row projection (no current Glide totals-row consumer; Budget totals live in `BudgetScopeFooter`) and spring-loaded drag expansion needs a host tree-drag contract + fork row-drag hover/dwell API (no Lemon grid enables `onRowMoved` today).
- **In-cell action lane (roadmap 416)**: kit `kitActionFieldCell` turns value/text cell into text + ONE painted action glyph lane — `ACTION_LANE = 24`, `isKitActionFieldCell`, `wrapActionFieldActivation`, `actionFieldCellText`, `clearActionFieldCell` (Delete/Backspace clears value/display/copy), from `@gabriel/ui-kit/glide-controls`. Editable/plain rows trailing lane (`actionPlacement: 'trailing'`); `role: 'structural'` merged heading spans default `'after-text'` (clamped near edge; long labels ellipsize `…` before lane). Glyph **always painted** (quiet at rest, emphasized hover/selection) so touch discovers it and keyboard focus/selection/span repaint never hide it — exception: **row-contextual controls** (Element Manager Name View info glyph only while row hovered/selected/active/keyboard-focused; hidden at rest, read-only live on active rows). Only lane click fires action (`copyData`/value stay text); `InlineGlideTable` wraps `wrapActionFieldActivation`, `BreakdownTabGlide`/`GlideShell` select row/cell first (span headings first column; GlideShell also wraps glyph/group/trash) then open details. Alt+Enter opens editable action-field action; Enter/Space/double-click opens non-editable structural/locked cells; body clicks/editing keep normal text editor; editor snapshots activation/live temp so typing never resets seed. Non-editable roles force `allowOverlay: false`; disclosure `copyData` carries label (ARIA Collapse/Expand). Fork patch 10 expands renderer click/select + hover bounds to full span; overlays/menus clear stale hover; ARIA mirror announces `Action: <label>`. Budget sheet uses it in Account/Description item cell (no dedicated info column); Expenses uses Description; Budget Library keeps `rowInfo` (i) (Globals hover info only). **Painted cells & row chrome**: dropdown-capable cells use ONE shared inline picker (`kitPickerCell` chevron lane onto shared `EntityDropdown`/`PickerField` overlay, same as Day Manager Crew Report to): clicking cell/chevron opens one normal anchored dropdown/list, typing/Enter/Escape work; never wrap `PickerField` in another panel/popover or custom fixed popovers/duplicate headings. GlideShell/manager grids give every dropdown-capable column that lane (Role, location Type, single-select Per Hour/Day/Flat; no comma-join), plain text read-only/locked. `infoGlyphCell` remains app (i) glyph for dedicated info columns; `colorSwatchCell` draws swatch + hex on canvas; control renderers (`controlCellRenderers` incl. `kitActionFieldCell`) + app glyph renderers registered once by `InlineGlideTable`. `rowInfo` trailing info column; `rowActions` trailing glyph column; `rowMenuItems(row, close)` row actions above copy/paste/cut; `headerMenuItems(close)` extends header; (i)/trash skip copy/cut. **Manager workspaces (434):** full-height `GlideShell` grids paint Classic-matched stripes + hover wash, quiet destructive glyphs at rest, row actions/kbLocked lanes live. Element Manager **Glide-only** (Classic table/switch removed; toolbar Sort/Copy/View/More with Links/Auto-ID in More; no top Add/Details; trailing add row + quick-entry follow; leading **Lock** column beside Board ID/Name; no left row-number gutter; Name View glyph hover/selected/active only; search flashes matches red then selected tint; named Summary/Booking details/Day counts built-ins in View → Column views + Presets; copy skips Lock/Delete). Crew/Locations keep Classic|Glide unified toolbar Sort/Copy/View/More/Add/Classic|Glide (Links on Crew; Import/Export in More); sidebar search + All roles/All types are filters (no top Filter/Info/Edit); ≤640px keeps sidebar toggle + Add + switch, rest under More, drawer `clamp(280px,82vw,320px)`, row actions hover/focus/active-only; Crew Glide contact-first defaults Pay hidden, Role Categories role-wide; Locations Address inline edit + ONE map-pin action shared Location Picker modal, Location Type shared single-select dropdown; see `docs/GLIDE-BREAKDOWN.md` §Crew & Locations.

## Hover & Tap Feedback

- **Hover styles are UNGATED** (`index.css @custom-variant hover`; kit `tokens.css` header): iOS's
  tap-to-hover needs a real `:hover` rule — tap 1 applies it (sticky), tap 2 clicks. `(hover: hover)` /
  `(any-hover: hover)` are false on iPadOS and with no hovering pointer — either gate kills it. Hover
  is always a Tailwind `hover:` or `.group:hover`/`.group:focus-within`; sticky hover IS the feedback;
  `.hover-reveal` (opacity 0 until `.group:hover`/`:focus-within`/`:active`) is the reveal idiom.
- **Touch audit (331/335/337/338)**: **every kit `Button` and menu row acts on pointerup**
  (`coarseItemTap`, 14px tap slop) — never on a click iOS may swallow. `TabFace` hover geometry is
  `fine:`-only; `Button` opts into the touch morph (`touchReveal`, 200ms). Coarse submenus are ONE
  in-place card (335): parent stays in layout, child FLIPs, Back morphs it back. **A click only acts
  for its own gesture** (338, `isGhostClick`): a late click runs the row that replaced the tapped one
  — the menu "dismisses itself"; reopen during a close ends at the natural state, not `opacity:0`.
  Never cancel `pointerdown`; tooltips clear on outside pointerdown; morph fields focus inside the tap.
