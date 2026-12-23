# Lemon Schedule — Design Language Booklet

Status: **read this before building or changing ANY UI** in lemon_schedule. This is the canonical
design language: principles, exact class recipes, primitive choice, and anti-patterns.
Scope: app chrome (modals, menus, dialogs, pickers, toolbars, feedback, empty/loading states)
and the device model (desktop + iPadOS). NOT covered: print/paper subsystem (AGENTS.md §Print),
Glide canvas internals, reports-designer canvas (`docs/REPORTS-DESIGNER.md`).

---

## Keeping this doc current (update it in the SAME commit as the code)

- **ui-kit bump** (`package.json` → `@gabriel/ui-kit#v0.2.x`, see `UI-KIT.md`): re-verify §Recipes
  class strings and the §Primitive matrix against `node_modules/@gabriel/ui-kit` and fix this doc.
  **v0.2.22 accessibility:** modal Close is named "Close" with a 36/40/44px hit box (glyph unchanged)
  and dismissal restores the opener/fallback (`modalFocus.ts`); inactive morph faces are `inert`,
  pickers use native Tab unless the host owns navigation, Escape returns to the visible trigger;
  RadioList is a native radio group; DatePicker days carry full localized names, pressed/current
  state and roving arrow-key movement; violation-count toolbar names include the visible count.
  **v0.2.23 Glide (416):** `DEFAULT_GLIDE_HOVER_MODE = 'cell'` (row/none are opt-ins), the in-cell
  action lane (`kitActionFieldCell`, `after-text` for structural headings, `Action: <label>` ARIA,
  Alt+Enter/Enter activation) and explicit role precedence in `resolveGlideCellRole`; action cells
  paint a muted keyboard focus outline (no data fill/fill handle) and merged-span renderer clicks
  expand to the full span. **v0.2.28 combined surface (402/434 — joins the divergent v0.2.26 manager and v0.2.27 sticky lines):** shared kit `GlideViewMenu` (toolbar trigger) + `GlideColumnManagerDialog` (ONE column list — drag grips + visibility checkboxes on non-locked rows, hidden rows stay in place muted,
  no Order tab/up-down arrows, drag commits once via `reorderColumn`; presets managed inline through the shared kit `ItemManagerDropdown` control — select/create/rename/delete personal presets, no separate Presets tab or save form) drive a personal per-user/project/grid
  layout stored locally only — never project state, undo or sync; hiding a column adds NO undo
  entry; hidden columns stay in row data, a hidden cursor clears selection, row filters still search
  hidden fields. **Column controls are full-page workspace grids only** — Breakdown, Element Breakdown, Budget, Cost Report, Element/Crew/Locations managers. Nested mini tables (Day Manager Times/Precalls/Crew/Locations/Overtime, Reports, Daily Report, Call Sheet, template/modal grids) expose no View menu/bar, no column hide/manage/presets, no header drag reorder and no personal column layout store; cell editing, widths, selection memory and copy/paste stay intact. **Direct grid-header drag** (`onColumnProposeMove`/`onColumnMoved` → `reorderColumn`) works on full-page Breakdown and the manager shells, guarded to one zone/group and never locked/actions columns; hidden columns keep their slots and widths. The same v0.2.28 surface carries direct-header-drag callbacks (v0.2.26 manager line), sticky category/group headers with active-only soft shadow in `SearchMenu` + grouped `DropdownMenu`/`DropdownSubmenu` (v0.2.27 sticky line), colour-aware Glide selection (deliberate `withGlideCellTint`/`themeOverride.bgCell` tints keep hue under low-alpha `glideSelectionWash`; automatic role/hover surfaces `withGlideRoleSurface` → `glideRoleBg` and default cells keep opaque `accentLight`, patch 12), menu scroll cue, `activeGlideColumnPresetId` / `glidePresetNameError`, `Modal aria-modal="true"`, ViewMenu trigger-focus restore + light/dark manager dialog, `KIT_GLYPH_ICONS` lock/unlock glyphs and patch 11. R2 Glide fixes: action-field Delete/Backspace clears value keeping the lane, long labels ellipsize with `…`, non-editable roles never open an overlay, disclosure ARIA names its action, Breakdown/Crew/Locations honour `cell`/`row`/`none` hover and clear stale hover under menus/dialogs. **v0.2.29 (upcoming, RM-441):** the dialog's separate **Presets** tab and `Save current layout as…` form are replaced by the inline `ItemManagerDropdown` preset control; one preset contract (`presetListFor`/`glideColumnPresetList`) lists **All columns** first, then host built-ins and personal presets consistently across every full-page View menu and dialog, protecting built-ins from rename/overwrite/delete; v0.2.28 sticky headers and colour-aware selection stay unchanged.
- **New primitive / feedback pattern**: register it in the primitive matrix or feedback taxonomy in
  the same change that adds it.
- **Single source of truth**: edit this booklet when shared patterns change — never fork the strings
  into a new file. Review the diff for design-language drift against this doc.

## Mental model

1. **Two-layer surface system**: light in-app pages (`zinc-50` bg, white cards) hold the content;
   dark chrome (zinc-900/950 surfaces, `bg-black/20` overlays) holds every overlay — modals, menus,
   dialogs, popovers. The two never mix inside one surface.
2. **All interaction primitives come from `@gabriel/ui-kit`** (in-app 1-line re-export shims in
   `src/components/`). Writing a second copy of a primitive is forbidden — extend the kit instead.
3. **The exact class strings below ARE the visual language** — a menu that doesn't use
   `bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-lg` is wrong by definition.
   Extract shared strings into module-level constants at the second use (like
   `LinkManagerModal.tsx:26-33`, kit `EditorChrome` `TB_*`).
4. **One design language across desktop and iPadOS.** Touch/pen are first-class: hover styles are
   un-gated (iOS tap-to-hover), paddings bump via `IS_COARSE`, tap feedback is `:active` (never JS pulses).

## Principles applied (NN/g heuristics → how this app does it)

| Heuristic | App rule | Proof |
|---|---|---|
| Visibility of system status | Save/offline state is always visible: `SaveIndicator` icons + `StorageStatus` folder pill; every consequential action updates one of them | `SaveIndicator.tsx`, `StorageStatus.tsx` |
| User control & freedom | Undo/redo history for everything (`state.past/future`); every modal closes via Esc/outside-click; destructive flows prefer reversible (Boneyard) over delete | store barrel; `Modal.tsx:160-170` |
| Consistency & standards | One primitive per job, one class string per surface type — reuse, never re-create | this doc, §Primitive matrix |
| Error prevention | Confirmations only for irreversible/expensive actions; confirm copy names the consequence — never "Are you sure?" | §Confirmations |
| Recognition over recall | Entity names render in cells; edit-mode hover affordance (`index.css:117-125`); EntityDropdown typeahead; keyboard shortcuts documented in each tab's Help & Shortcuts modal (shared `help/HelpShell.tsx`) | `index.css:117-125` |
| Flexibility & efficiency | Shortcuts (Help & Shortcuts modals), long-press context menu on touch, Shift+click pop-out tabs | `AppHeader.tsx`, `LongPressMenuProvider` |
| Aesthetic & minimalist | Base `text-[12px]` (`index.css:77`), dense rows, no decorative fluff, no brand colors | `index.css:75-79` |
| Recognize/diagnose/recover errors | Severity ladder in §Feedback: inline text → banner → modal | §Feedback |
| Help & documentation | Per-tab Help & Shortcuts modal with internal section tabs + cards (`HelpModal.tsx`, `budget/BudgetHelpModal.tsx`, `calendar/CalendarHelpModal.tsx`; content `help/*Help.tsx`, glossary `help/dictionaryData.ts`); `text-[10px]` micro-copy under fields explains domain terms | `DayTypeModals.tsx:61` |

## The two-layer surface model

Glide (529/533): `src/lib/glideTheme.ts` owns light/dark role surfaces. Full workspaces use a blue selection ring, range and header cue. Content-height tables stay neutral and leave headers idle for single cells. `src/lib/glideMetrics.ts` sets 28px rows and 30px uppercase headers before zoom; allow extra height for wrapping. Budget and Cost Report fit the visible columns with a 12px padded lane beside the last column, painted with the row background beneath the overlay scrollbar, using unsaved description width first and respecting compact minima. Resizing pins only the edited column.

Picker motion (530, kit v0.2.54): auto-growing Glide pickers use the same `SearchMenu` open/close morph as other pickers. Measure the full editor before positioning; respect reduced motion. Never delay commit or focus hand-off to animate a closing editor.

| Layer | Palette | Where |
|---|---|---|
| Light page (token scope) | `ThemeScope mode="light" surface="neutral"`: `bg-[var(--ui-card-band)]` body; cards `bg-[var(--ui-panel-bg)] border-[color:var(--ui-border)]` (light token values match zinc-50 / white / zinc-200) | Schedule, Day Manager, managers, Calendar, Rules, Breakdown/Glide/Scene Sheet, Script tab, project-manager shell; tokenised app-wide (roadmap 310 — fixed-palette exceptions in §Theming) |
| Dark chrome | header `bg-[var(--ui-accent-header-bg)]`; kit Menu/Modal/input tokens | App header, pop-out toolbar, Modal, DropdownMenu, Dialog, print dialogs, ElementPicker |
| Drive chrome | `ProjectChromeScope` publishes `accent="blue"`: header `--ui-accent-950` (#172554), header tab pill stays white (`--ui-tab-pill-plain`), PageToolbar pills use `tabPillFillOf` (`--ui-accent-pill-bg` on dark, `--ui-tab-pill-accent` on light), action chips `--ui-accent-950/900` | ONE identity source `useProjectTheme()` + `projectAccentNameOf()`; `src/components/ProjectChromeScope.tsx`, `src/lib/projectTheme.ts` |
| Shared chrome | same scope with `accent="emerald"`: header #022c22, emerald tab/action roles | same ONE source; a project is never both (shared > drive) |

- `PROJECT_CHROME` keeps ONLY `barHex` (the browser/status-bar `meta[theme-color]`
  twin). In-app chrome never hand-writes `bg-blue-950` / `bg-emerald-950` / zinc
  chrome strings — wrap the surface in `ProjectChromeScope` and use the
  `--ui-accent-*` / `--ui-tab-*` roles (roadmap 311).
- Modals/menus are dark even when they sit on light pages.
- **Pages moved into Settings** inherit the modal theme throughout. Keep a single
  title, fixed section navigation and one detail pane. `SidebarNav modal` drops
  page collapse/resize controls and stacks above details in narrow dialogs.
- **Section containers inside dark modals must step UP a luminance level** — never
  same-as-body backgrounds (black-on-black): on the `--ui-modal-bg` body, grouped
  sections (day-type cards, violation boxes, picker panels, rule lists) use the raised
  `--ui-card-bg` / `--ui-input-bg` fills with `--ui-border` hairlines. Contents may sit
  directly on the body only when they are single rows (labels, help text) — anything
  boxed must be visibly lighter.
- **Exception**: kit `ContextMenu` defaults to **light theme** (its `theme` prop, kit v0.1.81)
  because it anchors on light surfaces; pass `theme="dark"` when it opens over dark chrome
  (the ribbon designer cell menu). DropdownMenu (dark) and Dialog (dark) set their own themes.
- **The status bar is chrome too** (roadmap 265 + 271, iOS 26+): the app header is
  `sticky top-0 z-20` so Safari's tint sampling (`LocalFrameView::fixedContainerEdges`:
  fixed/sticky, ≥90% wide, >10px deep, own `background-color`) picks up its fill — the
  channel that works on iPhone. iPadOS does not honour that sampling for its top chrome;
  it takes the PAGE background instead, so `useStatusBarTheme()` also paints the root
  (`html`/`body`) with the header's own painted colour (`getComputedStyle` — exact by
  construction: Tailwind v4 tokens are oklch, so `PROJECT_CHROME[...].barHex` is only
  the hex twin for `meta[name="theme-color"]` and the no-header fallback `#09090b`, black
  like the PM backdrop). Phones (267) keep the `#f4f4f5` canvas — the root sync is
  skipped there. MUST NOT add the deprecated `apple-mobile-web-app-status-bar-style` or
  `black-translucent`. `viewport-fit=cover` is **phone-any-orientation-only** (roadmap
  267): the viewport meta is flipped at boot in `src/main.tsx` when `PHONE_DEVICE_QUERY`
  matches, and the phone shell + scroll reserves consume `env(safe-area-inset-*)`;
  iPad/desktop keep the plain meta and the two-layer model above.

### Boot screen (no project open) — minimal backdrop + app lockup (roadmap 82)

When no project is open (`App.tsx` renders `ProjectManagerBoot`), the ProjectManager
modal floats on a **deep zinc gradient** instead of flat gray. Minimal on purpose —
no color, no motifs:

- **Backdrop** (`ProjectManagerBoot.tsx`): **flat `bg-zinc-950`** for the whole
  screen + ONE soft lightening at the **bottom edge only** (a `h-56
  bg-gradient-to-t from-zinc-900/70 to-transparent` band, `pointer-events-none`).
  Minimal on purpose — no color, no centered glow, no motifs.
- **iPad-safe**: the wrapper is `fixed inset-0` (not `h-screen`) so the
  bottom-anchored band + lockup never fall below the fold when the Safari chrome
  shows, and the lockup sits at `bottom-[max(1rem,env(safe-area-inset-bottom))]
  right-[max(1.25rem,env(safe-area-inset-right))]` so it clears the iPad home
  indicator. Verified on emulated iPad Pro 11 (webkit, 834×1194): modal centred +
  on-screen, lockup visible and non-overlapping.
- **App lockup, bottom-right**: `LEMON SCHEDULE` (`text-[10px] font-semibold uppercase
  tracking-[0.2em] text-zinc-600`) + `v{APP_VERSION}` (`text-[10px] text-zinc-700`),
  `pointer-events-none select-none`. Version is build-time injected from `package.json`
  via Vite `define` (`__APP_VERSION__` → `src/lib/appVersion.ts`).
- **Dim exception**: the modal's item-59 one-dim is ZEROED on this screen (`.pm-boot
  .ui-modal-overlay { background: transparent }` in `index.css`, body class toggled by
  the component) so the backdrop reads crisp. Every other modal keeps the one-dim rule.
- Anti-pattern: this is a restrained backdrop, not a marketing splash — no brand
  colors, no decorative motifs, no animation.

### Day Manager page (Production → Days) — light page + live call-sheet pane

The page is a light single-column surface **without its own header**: the Day Manager's
controls portal into the Production **sub-tab toolbar** (`PageToolbar` rightContent, the
header-portal pattern) — a conflict pill, a **Settings** dropdown (Production Details ·
Call Times · Copy from day · Pop out on desktop). The shared **`DayPicker`** `< [DAY] >`
group (`production/day/DayPicker.tsx` — prev · day label · next as ONE bordered row that
IS the menu trigger; no chevron) portals into its OWN slot **immediately left of the view
switcher**, so it sits in the same spot in BOTH Days views (roadmap 177) — a thin vertical
divider separates the view-specific controls from that shared day-selector + switcher
cluster. Its menu is the kit **`SearchMenu`** (the Report-to picker pattern, roadmap 324
follow-up): every week is expanded on open (`browseExpanded` + `expandableGroups` — the
old flat list stays one glance) while each category can fold, the current day scrolls into
view, and the field filters by day number, ISO/short/long date, weekday or week; a query
flattens the matching weeks (headers stay visible). Each row shows the date and a red
conflict count. The Reports Designer's View → Report day submenu reuses
the same `DayPickerList` body **flat** (a submenu has no search field). The Day Details
card carries the day's main **Report to** field (the same calm `outline` face as the
per-department pickers — no decorative pin or primary emphasis), writing the same
`daybreakMeta.reportToId` the Crew section's "all crew" control owns. The **view
switcher** is the toolbar's
rightmost element (see the merged-view switcher recipe below). At the top of the page
content sits a **centered mini-tab strip** (it scrolls with the cards — not sticky) — the
same kit `Button variant="tab"` + measured
`useSlidingPill`/`TAB_PILL` row as the header/mini tabs, with an icon + label per tab
(never counts): **Overview (default) · All · Locations · Scenes · Call Times · Crew**.
Overview is Details + Breaks & Notes + Events + Conflicts; All is the stacked page; the
others show their one card. The active tab is a place
(`#/production/days/manager/<tab>`; `overview` omitted, `all` explicit), so
back/forward, reload and pop-outs keep it. Switching tabs keeps the selected
day/tab and each Glide grid's cell/range selection (cached under its presence
scope and restored on remount). Below it sit the collapsible
section cards (`DaySectionCard`). **Day Details is a compact overview**, not
a field/value table: a title-case date + day number + day-type pill, one muted stats
line, three timing tiles (only the general call shows a pencil edit affordance), and a
location/weather strip: a master-location picker over the day's attached locations plus
the one-line forecast with refresh and the `Manual weather` toggle. The old toolbar
weather chip is gone — Day Details is the weather home. Breaks, stripboard notes and the
free-text announcements live in their own full-width **Breaks & Notes** card, so the
meta card stays short beside Events/Conflicts. Empty states are compact: **Conflicts is
skipped entirely** when there are no violations; an empty **Events** card is a single
header row with the kit `Add event…` trailing action. Events reuses the Calendar's
per-element `EventCardView` at `size="md"` — click a card to open that element's event
editor; whole-category/status surfaces open the day editor. An empty **Locations** card
is one dashed CTA row (`No locations on this day.` + the kit `Add location` action), not
an instruction line plus an empty grid; with rows, the Glide board + footer add action
are unchanged. All overlays (Copy-from-day, events,
pickers) are dark per the two-layer rule.

**Theming (roadmap 310)**: every app surface reads the `--ui-*` ladder. Light pages
(`ThemeScope mode="light" surface="neutral"`) are the Schedule, Day Manager + manager
pages, Calendar, Rules, Breakdown (Sheet/Glide/Scene Sheet/Element Manager), the Script tab
and the project-manager shell; dark pages pin `mode="dark"` (Design → Ribbon Designer/Colors/
Reports Designer, Reports → DOODs/Element Breakdown); dark modals inherit the kit Modal.
Modal bodies, cards, tables, chip triggers (`DD_TOKEN_TRIGGER_CLASS`), pickers and shared
rows are tokenised across the Day, manager, Calendar, Rules/Colors, Reports/print, import,
sharing/account/help/trash, script and Schedule-dialog families. **Fixed palettes stay
fixed on purpose**: print paper + previews, ribbon/strip/DOOD/event cell colours, drag
ghosts and floating hints, the script paper themes, the boot backdrop, and the shared
popover primitives that pick a palette from their own dark/light prop instead of the
ambient scope (`DropdownPanel`, `SelectDropdown`, `AutocompleteDropdown`, `HoverTooltip`/
`DelegatedTooltip`, `FieldBox`, `ToolbarDivider`, `TimeField`) — those move when they are
promoted to the kit (56) and every kit primitive takes the ambient theme (302).
`RibbonEditor.tsx` / `CastTab.tsx` are unmounted legacy files.
**Dev harness (310 phase 3)**: in a dev build or agent mode, append
`?modalTheme=light` (or `dark`) to the app URL — every app `Modal` opens on that ladder
(`src/components/Modal.tsx` `modalThemeHarness`); an explicit `theme` prop still wins.
Use it for the light/dark × zinc/blue/emerald pass. Kit components with an explicit
`theme` prop (Button, SearchMenu, Seg) keep their own palette until 302 makes them ambient.
The app `Modal` shim pins `theme="dark"` by default (two-layer rule), so a light page scope
never flips an overlay; its surface/accent come from `projectModalThemeOf` (333) and dialogs share
the same mapping through `ProjectDialogProvider`.
 The **Call Sheet** surface is its own
full-screen DARK editor (next paragraph); while it is open the host darkens the
surrounding Production sub-tab bar (`PageToolbar theme="dark"`, driven by the Days page's
`onChromeModeChange`) so the light tabs never float over the dark editor — the switcher
follows the theme. The **Call Sheet** card is the FIRST section (top of the page — the
deliverable comes first). Its **Edit** switches to a full-surface dark mode (roadmap
10/D17): the editor's controls (**Settings** dropdown — a **Design** submenu, the
call-sheet designs with the active one checked, and **Reset to template** — then Times ·
Preview/Edit · Print, all icon + label) portal into the SAME dark toolbar (the day
selector reuses the slot left of the switcher) over a **single-page WYSIWYG canvas**
(`CallSheetCanvas`) — the whole design renders on one white page filled with THAT day's
real data (scenes/crew/locations read-only), and the `callSheetEdit` zone slot is the
REPORTS DESIGNER in **zone mode** (roadmap 212): the same docked rail (palette ↔ block
inspector, collapse + drag-resize), block/column/cell chrome, drop zones, context menus,
keyboard and commit-on-blur, scoped to the day's zone content. Fields/Values is
designer-only — the call sheet stays Values. A design without a `callSheetEdit` zone
renders the same page display-only, with no palette.
**Pop-out day windows** (no shared toolbar) keep the local header with the Call
Sheet/Days buttons.

## Canonical class recipes (the exact strings)

### Dark surfaces & menus
| Element | Classes | Source |
|---|---|---|
| Dark panel (menus, popovers, pickers) | `bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-lg shadow-2xl` | `rules/ElementPicker.tsx:56`; the print-dialog pickers render through the kit `DropdownMenu` (item 60 — `PrintDialog.tsx`, `print/ElementBreakdownDialog.tsx`, `print/DoodDialog.tsx`, `reports/ReportPrintDialog.tsx`) |
| Modal content | `bg-zinc-900 border border-zinc-800 rounded-lg shadow-xl overflow-hidden flex flex-col` | `Modal.tsx:173` |
| Modal header / footer | `bg-zinc-950 border-b/t border-zinc-800` | `Modal.tsx:177,229` |
| Overlay | `fixed inset-0 z-[9999] bg-black/20` | `Modal.tsx:163` |
| Scrollbar | `scrollbar-custom` (6px, zinc-500/40 thumb) | `index.css:81-97` |

### Buttons
| Role | Classes |
|---|---|
| Toolbar button (kit `Button`) | base `inline-flex items-center gap-1.5 rounded text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed`; `subtle` `px-2.5 py-1 text-zinc-600 hover:bg-zinc-200`; `primary` reads `--ui-btn-primary-bg`/`-hover` — the project IDENTITY header step (zinc `#09090b`, Drive `#172554`, shared `#022c22`), deliberately kept through a neutral surface via `data-identity-accent`; `solid` = the registered raised modal primary (`--ui-btn-solid-*`, mode zinc; accent surfaces use the project colour); `danger-ghost` `px-2.5 py-1 text-rose-600 hover:bg-rose-50`; `cloud` forces blue/emerald when no scope supplies identity — `ui-kit/src/Button.tsx` |
| Ghost (Cancel, Close) | `px-6 py-2 text-zinc-400 text-xs font-medium rounded-lg hover:bg-zinc-800 hover:text-zinc-200 transition-colors` (`DayTypeModals.tsx:29`) |
| Solid (modal primary) | kit `Button variant="solid"` / `ModalFooterButton` hero — `--ui-btn-solid-bg`/`-border` (dark zinc-800/zinc-700, light zinc-900/zinc-800), hover one step lighter; on an accent surface the same roles take the project accent (A800/A700). One recipe for a body primary and the footer hero |
| Labeled icon action | `flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 border border-zinc-700 rounded-md hover:bg-zinc-800 hover:text-white` (`LinkManagerModal.tsx:33` — icon-only buttons need text labels) |
| Chip button (dark-modal dropdown triggers) | `DD_CHIP_TRIGGER_CLASS` (`src/lib/dropdown.ts`): `flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-950 border border-zinc-700 rounded text-zinc-300 hover:bg-zinc-900` — the cast-dropdown/chip look. Text size NOT included (add `text-xs`), layout extras (`relative` for an absolute value overlay, `justify-between`, min-widths, `w-full px-3 py-2` for full-width) append on top. Single source for the EntityDropdown `variant="chip"` trigger AND every value-displaying menu trigger styled like it (day-status + event-type pickers, `CategoryDropdown`, rule-type picker, print-dialog ribbon-layout/page-size/category pickers) — never hand-write the strings |
| Icon-only | `p-1.5 rounded-md transition-colors shrink-0 text-zinc-600 hover:text-red-400 hover:bg-zinc-800` (`LinkManagerModal.tsx:29-30`) |
| Toolbar micro (dark) | desktop `h-7 px-2.5 text-[10px] font-medium rounded bg-zinc-800 border border-zinc-700 text-zinc-300 hover:bg-zinc-700`; touch `h-10 px-3.5 text-sm` (kit `TB_BTN`) |
| **Merged-view switcher** (roadmap 177; Days only since 405) | kit `Seg variant="track"` (roadmap 216) — `theme` follows the toolbar (`dark` while the Call Sheet editor is open), **icon-swap** segments (`iconCollapse` + `iconWithLabel={false}`: icon at rest, text-only on hover/selected, roadmap 323) with short labels (`Manager` / `Call Sheet`) and explicit `ariaLabel` = "Manager view"/"Call Sheet view"), group/`aria-label="Day Manager view"`. Semantic pairing: segment 1 = manager (`List`), segment 2 = alternate view (`Sheet` Call Sheet). Rendered by `ProductionTab.tsx` as the RIGHTMOST toolbar element so it never moves when the view's own portaled controls change. Crew/Locations no longer use it — their toolbar toggle is the shared workspace switcher row below | `ProductionTab.tsx` |
| **Workspace view switcher** (330/405/434/531) | kit `Seg variant="track" dense` (`WorkspaceViewSwitcher.tsx`) — labels `Classic`/`Glide`, `ariaLabel` "Classic view"/"Glide view", presence anchors `toolbar:crew:view-classic|view-glide` / `toolbar:locations:view-classic|view-glide`. Crew/Locations keep Add and the switch visible; Element Manager is Glide-only. After tab labels collapse, move Copy, then Sort, then View into ⋯ as needed. Move focus to ⋯ if its action folds. Keep open menus stable until dismissal. | `components/managers/WorkspaceViewSwitcher.tsx`, `ManagerToolbarControls.tsx`, `DatabaseManagerWorkspace.tsx`, `lib/useToolbarOverflow.ts` |
| Danger ghost | `text-red-400 hover:bg-rose-950/40` (dark) / `text-rose-600 hover:bg-rose-50` (light) |

### Toolbar composition (EVERY page that shares controls)

`ToolbarMoreButton` (531) is always a fixed ellipsis, including on hover, focus and open. “More” in toolbar diagrams means this icon, never a visible label or chevron. Give it an accessible name. Secondary menus use the kit submenu with Back.

Workspace settings (532) live in `src/lib/workspaceSettings.ts`. Bind commands in the window that owns the editor; expose only available sections. View, filters, output and one-off actions stay outside the catalogue.

One composition so controls never move when the view changes (roadmap 177). Applies to every
page/sub-tab toolbar (Schedule, Calendar, Breakdown header controls, Production, pop-out frames):

1. **Order by scope, shared controls in a fixed slot on the right.** View-specific controls come
   first; the RIGHTMOST slot is reserved for controls present in EVERY view of the surface (the
   merged-view switcher, roadmap 177). The day selector owns the slot immediately left of it.
   Repeated/shared controls must never reflow between views.
2. **Divide the groups.** Adjacent groups are separated by the shared `ToolbarDivider`
   (`src/components/ToolbarDivider.tsx`): `w-px h-5 shrink-0` — light `bg-zinc-200`, dark
   `bg-zinc-700` (`<ToolbarDivider dark />`). **Never hand-write the divider string.** Required
   between: the view-specific block ↔ the shared block, and between logical action groups
   (nav · view · filter · actions · print · help · version-select).
3. **Icon-only stays icon-only.** Icon-only controls keep `title` + `aria-label` (native tooltip;
   `aria-pressed` for toggles) — labels live in the tooltip, not the toolbar. Inspector actions,
   toggles and pickers are the exception: they use the kit bubble (§Inspector & control rows).
4. **Merged views collapse** (roadmap 177): two sub-tabs that are views of one surface become ONE
   sub-tab + the 2-segment switcher (recipe above), pinned rightmost; the view mode travels in the
   history place (roadmap 176), and the switcher follows the toolbar theme.

#### The chrome spacing scale — 16 outside, 8 inside (roadmap 264)

ONE scale for every chrome bar — the app header, every `PageToolbar` mini tab bar (each tab's
sub-tabs, popout frames, the dark Call Sheet variant) and the popout `VersionToolbar`. The
constants live in `src/lib/chromeSpacing.ts` (`CHROME_BAR_INSET` · `CHROME_CLUSTER_GAP` ·
`CHROME_ITEM_GAP` · `CHROME_TAB_GAP` + their `_PX` twins) — **bars read them, never re-type the
padding**:

- **Edge rail 16px** (`px-4`): a bar's outer inset. The first/last item's CONTENT edge sits on it.
- **Cluster gap 16px** (`gap-4`): between clusters inside a bar (e.g. the header's
  controls cluster ↔ the identity cluster, so the user avatar keeps the same air on its left as
  the rail gives it on the right — the exact asymmetry behind 264).
- **Item gap 8px** (`gap-2`): between items inside one cluster, and on both sides of a
  `ToolbarDivider`.
- **Tab gap 4px** (`gap-1`): tab strips are joined pills — their own tighter rhythm.
- **Edge-item rail compensation**: a control whose own padding would push its content inward hangs
  a negative margin equal to that padding — the File trigger's `-ml-3 px-3` puts the LABEL on the
  16px rail while the hover box keeps its size. A deliberately overlapping stack (the presence
  bubble cluster) opts out with `data-chrome-skip`.

**Guarded, not just documented:** every bar carries `data-chrome-bar="<name>"`; the rendered
geometry is checked by `auditChrome()` (`src/lib/chromeAudit.ts` — rails + 4/8/16 gaps; skips
layout-driven spacing and primitive internals like Seg groups) exposed on the debug bridge, and
the seeded-smoke spec asserts it clean on every tab. Adding a toolbar item that drifts fails that
test; call `window.__lemonSchedule.auditChrome()` to see violations interactively.
**MUST NOT**: hand-copy an inset or gap into the icon-dock math — `AppHeader.syncTabLayout` and
`PageToolbar.syncTabsDock` derive from the `_PX` values, so a spacing change moves them together.

### Control faces — choose one per control (roadmap 324)

Every chrome control DECIDES what it really is, then uses the shared face — never a one-off copy:

| The control is really… | Face | Recipe / source |
|---|---|---|
| a **value** (project name, page size) | morph into its field | kit `MorphActionField` (rename/create) or `MorphFieldShell`; Enter/✓ commits, Esc/outside cancels. AppHeader project title is the reference (`AppHeader.tsx`) |
| a **mode** (2+ states) | toggle | kit `Button` + icon swap + `collapse` + `reserveLabel` + `iconRoll` + `active`; `keepLabelOnActive` only when the ON label must stay readable; `activeTone="info|success|warning|danger"` for a strong ON colour (Schedule **Edit** → blue `Done`) |
| a **panel** (open/close) | icon-first toggle | kit `Button` outline + `PanelLeftOpen/Close` + `collapse` + `revealOnHover` + `iconRoll` — `BoneyardToggle.tsx` |
| a **menu** (View / Info / Filter) | icon-first trigger | `revealMenuTrigger()` (`src/components/revealMenuTrigger.tsx`) — returns the `Button` ELEMENT (never a wrapper component: Radix clones the trigger, so a wrapper swallows the click) |
| a **search / filter** | morph field | kit `MorphSearchField` + `triggerCollapse` + `triggerReveal` + `collapsedWidth="auto"`; the applied term keeps the label. Script search (`ScriptView`) and Glide filter (`GlideFilter.tsx`) are the references |
| already **icon-only** | keep icon-only | `title` + `aria-label`; no hover label (Print, Help, sheet nav, undo/redo) |

- **Both directions** are allowed: a labelled control may collapse to its icon and reveal the label on hover/open (View/Filter/Print/Boneyard), and a value may morph into its field instead of swapping DOM (project name).
- **Navigation stays `go()`-driven**: tabs are `variant="tab|tab-header"` — never move routing into a Seg or a toggle.
- **`keepLabelOnActive` is opt-in** (kit 0.1.166): toggles collapse back to the icon by default; tabs always keep the selected label. Use it only for a mode whose ON label must stay readable.
- One shared face per pattern: every View menu and the Calendar Filter use `revealMenuTrigger`; both Boneyard entry points use `BoneyardToggle`; the Script search and Glide filter share `MorphSearchField`. Never a per-call-site copy.

### Rich-text token boundaries (478, 480, 482)

Kit 0.2.38 owns compound token presentation and keyboard editing in
`RichTextEditor` (`docs/TOKEN-COMPOUNDS.md` in the kit): the consumer supplies
`tokenRelationship(leftKey, rightKey)` and adjacent atoms join only when the
predicate says so; unrelated adjacent chips and space-separated pairs stay
separate. Linked outer ends keep fully rounded radii (half their own height), the
attached nested bubble sits 2px inside with a lighter fill, facing corners are
square, and caret clearance is a 3px outside margin plus the natural caret gap.
A painted centre dot (`::before` on the attached part) is decoration only — no
internal caret stop, never stored text, clipboard or accessible label.
`activateTokenPart` / `cancelTokenActivation` / `replaceTokenPart` editor
commands (Enter on a selected part, second tap, or host picker commit) replace
per-surface DOM event adapters. Never insert the dot or padding characters
into the document; Backspace/Delete stay native (peel one atom, one undo). RM-481
trial: `markBoundarySpaces` paints a faint low underline over the actual ASCII
space at an active token boundary (no space / leading / trailing / both), never
a padding shadow and never the relationship dot; it is an editor-only
decoration, so wrapping, clipboard, accessibility, stored HTML and print stay
unchanged.

### Inspector & control rows (roadmap 373)

The grammar for every editor/property inspector — the Report Designer rail and floating chrome,
modal editors, manager property panels. Code: **`src/components/inspector/`**
(`Inspector.tsx` + barrel; the report editor reaches it through
`reports/reportEditorLayout.tsx`, which keeps the old `ContentRow`/`EditorSection`/
`EditorGroup`/`EditorCheckbox` names as thin adapters). Lab: `#/lab/inspector` in DEV
(`InspectorLab.tsx`, dynamic import, never in a production bundle).

**THREE levels — never four, never a bespoke row:**

| Level | What it is | Recipe |
|---|---|---|
| **Row** | One concept | Panel: `grid grid-cols-[calc(42px*var(--inspector-text-scale,1))_minmax(0,1fr)]`, `min-w-0`, 28px min-height (24 compact), gap 8. Label `10px` sentence case `--ui-text-muted`, **right-aligned in its column** so every label sits the same 8px from its control, baseline-aligned with the control text (`leading-7`); a tall row uses `leading-relaxed` so the label sits on the FIRST line. A wide surface (modal property panel) may pass `labelWidth` — never below 42px. Truncate with the full name in `title`. The control column wraps. Bar: inline label + control, no column. |
| **Group** | Related controls | `flex flex-wrap items-center gap-x-1.5 gap-y-2` — wraps BETWEEN its sub-groups when the row is narrow (the W + R pair drops together below the swatch); never splits inside a sub-group. |
| **Sub-group** | Atomic pair (toggle + swatch, W + R) | `inline-flex flex-nowrap items-center gap-0.5` — never splits. `wrap` is the opt-in for sentence-length content. |

**Surfaces** (one context, `useInspectorSurface()`; `reports/reportEditorLayout.tsx`
re-exports it as `BlockEditorPanelContext`):

- **Panel** (docked rail): fixed 42px label column (it grows with `--inspector-text-scale`);
  row height 28 (compact 24); panel padding 16; **section gap 16, row gap 8, group gap 4–6**;
  spacing only from **2/4/6/8/12/16/24/32**. Labels are **right-aligned in the column** and sit a
  constant **8px** from their control — a left-aligned label in a wide column reads as a big stray
  gap next to a tight inline label. A long concept belongs in the SECTION label (`InspectorSection`),
  never squeezed into the 42px column. An unlabelled row keeps the control column (empty 42px spacer)
  so controls never jump left; `full` is the opt-in for a big composite (image size) or a checklist.
- **Wide surfaces** (modal property panels) may pass `labelWidth` (e.g. `4.5rem`) so names like
  “Character” fit — never below the 42px rail column. The Element View Properties panel is the
  reference (`373` batch d).
- **Paired fields** share a row: the row label names the FIRST control; a second related field sits in
  an `InspectorSubGroup` with a fixed 36px right-aligned mini-label (`Email`, `Ph`, `Per`) so its
  input lines up down the panel and its text sits the same 8px from the box. All free-text boxes in
  one panel share ONE width; numbers keep their range widths; a note field is the only `w-full`.
- **Bar** (floating chrome): inline `9px` section labels + 1px group separators
  (`bg-[var(--ui-border)]`), groups wrap as units, controls keep their kit height. A bar may stack
  its sections; it does not grow a label column.

#### Master groups in the block chrome

The block/column/cell chrome stacks MASTER GROUPS (`InspectorGroupCard` — a raised card whose
eyebrow header names it), and each master group holds recessed `InspectorSection` cards
(`--ui-card-band`). Order: **Content → Appearance → Block title**. Tables start with Source,
Layout and Filters. The dock adds conversion, numbering and title styling. Both surfaces use
`ReportBlockHeader` for identity. With the structure callbacks available, the floating header
exposes the eye toggle plus direct Move, Duplicate and Delete (`StructureControls`); the narrow
dock keeps the ONE ⋯ **Block actions** menu. Mode controls stay separate in the header's trailing
slot; both honour read-only.
Use flat sections for columns and cells; never add an outer card just to repeat the target name.

### Inline tables — app-wide default (526)

Use `InlineGlideTable` whenever users need to see and edit a list of records, including short lists in inspectors, dialogs and settings. Keep the value and its editor in the same cell. A compact view uses fewer columns and shares the full table’s validation, calculations and writes. Use ticks for membership, and keep derived values read-only.

Put Add beside the heading. Insert a real, undoable row and focus its first editable cell when valid defaults exist. If a unique key is required, collect it inline. Right-click a row for Edit and Delete; keep reference checks and undo. Use hover help only for hidden information such as dependencies or a disabled tick. Single settings still use the field controls below.

Budget’s dock uses `InspectorSection flat` with a sentence-case heading and optional `action` at the right. Only the embedded Glide table has a border. Keep General fields single-column at dock width.

| Master group | Holds | Rules |
|---|---|---|
| **Appearance** | Padding · Outline (preset · fill · border · W/R) | Surface blocks only (text/field/link/title). The preset is the kit `ItemManagerDropdown` (swatch rows + rename/duplicate/delete/create); built-ins are the defaults until the project stores its own list. The `RotateCcw` action RESETS background + border/colour/width/radius. |
| **Content** | The block's own sections in reading order | Renders ONLY when the block has content controls — never an empty header. `callSheetEdit` gets an `Editable area` help card instead. |
| **Block title** | Repeat on each page + docked title styling | Outside Content for `supportsTitle` blocks. The words belong to the checkbox so the whole label toggles it. Only show Repeat for `titleRepeatable` blocks. When ON the dock puts the title's Format/Style/Padding/Outline behind a **Title styling** `<details>` disclosure (closed by default); the bar adds only the Repeat toggle, in the same band. |
| **Columns / matrix rows** | Format → Structure | Layout columns skip Format. Insert, Move and Delete stay together in Structure on both surfaces. |
| **Cells** | Format → Paragraph → Structure | Row and Column actions live in Structure on BOTH surfaces. The dock also puts Merge, Unmerge and Reset in Structure's **Range** row (a five-action header wraps at the 240px rail); the floating chrome keeps them in its header beside the selection. |

**Control faces — one shared face per kind:**

Modal property panels: `docs/MODAL-PROPERTY-PANELS.md` (pilot: Element View → Properties).

| Kind | Face | Rules |
|---|---|---|
| Colour | `InspectorColor` — 28px swatch (`input[type=color]`, 18px inner chip) + optional clear X | **Swatch only: no hex entry.** Value in the tooltip/aria only. |
| Number | `InspectorNumber` (kit `LiveNumberInput`, **steppers kept**) | Width by expected range (`w-12` under 10, `w-13` under 100, `w-14` under 1000, `w-16` above), right aligned, **never grows with the value**; unit in the tooltip/aria, not a trailing span. The kit's own padding/stepper column is untouched. |
| Toggle | `InspectorToggle` (kit `TB_TOGGLE` + on/off faces) | Square 28, icon or single glyph (B/I); `aria-pressed` + the kit tooltip bubble (hover + focus, no native `title`); no text labels wider than the square. |
| Menu | `InspectorMenu` (kit picker trigger + dark menu) | Trigger bubble = `InspectorPickerTooltip` (the control's name; no native `title`); the value truncates and the full value is in the open menu. The component stretches the Tooltip's inline-flex wrapper so the panel's `w-full` survives — wrap the `DropdownMenu`, never its trigger. Fills the panel column, fixed `w-*` on a bar; the checked option carries the check icon. |
| Checkbox | `InspectorCheckbox` (app `Checkbox`, `plain`) | Inline; label **10px muted** (`text-[10px]!` + `--ui-text-muted`), `fill` only for equal halves, never `block`. A wrapping label uses `items-start!` so the box aligns to the first line. |
| Segmented | kit `Seg` via `InspectorSeg` | `stretch` on the panel, natural width on a bar. When its labels cannot fit, it adapts to the SAME value menu — never a clipped segment. |

- **Custom JSX stays possible**: children on a row, or `{ kind: 'node', node }` in the tiny
  `InspectorControls` registry. The registry exists for REPEATED kinds only — never a rigid schema.
- **Read-only / disabled are first-class**: every face takes `readOnly`/`disabled`; the lab renders
  both, plus long labels, long values, 150% text and every width.
- **Icon-only actions**: pass the full name to `InspectorAction` — the name is BOTH its
  keyboard-accessible name (`aria-label`) and its **kit `Tooltip`** bubble (hover + focus). Never a
  native `title` and never an unlabeled icon; put the unit in the name. Toggles and the colour clear
  X use the same bubble.
- **Every picker reuses `InspectorPickerTooltip`** (`src/components/inspector/`): report source
  pickers (`ReportSourcePicker`), attribute pickers (`FieldPicker`, via `ReportSearchTrigger`), the
  named-style menu and the budget version pickers included. ONE component owns the width-preserving
  wrapper — never re-derive the `[&>div]:w-full` trick at a call site.
- **Wrap test**: BOTH surfaces must stay free of horizontal scroll/clipping at
  **240 / 300 / 360 / 400px** and **150% text**. Panel rows wrap between groups; bar roots and rows
  wrap too — **never force `min-w-max`/`flex-nowrap` on a bar row** (the floating chrome is clamped
  to `100vw - 16px`, so a max-content row silently scrolls sideways). A label travels WITH its
  control (label + swatch, label + toggle are one sub-group), so “Fill”/“Border” never strand at a
  line end; a pair (W + R, V + H) always travels together. The row grid carries `min-w-0` so the
  control column actually constrains its children — without it the row overflows and never wraps.
- **MUST NOT**: fork a row layout, add a hex colour entry, auto-grow a number box, use a flat
  char-limit abbreviation without its full name in a tooltip, put a form/label stack inside a panel
  row, or hand-copy the 42px/28px/8/16 numbers into a call site. **No CSS scopes over kit controls** —
  the inspector keeps the kit's heights, steppers and padding; only spacing and grouping adapt.

#### Control-face audit — budget surfaces (roadmap 344)

| Surface | Decision | Why |
|---|---|---|
| Budget toolbar Add / Reports / More | Primary `Add line` + contextual Add menu, template-first `Reports` menu and `⋯` (Import/Export) | Reports reveals its label on hover/focus/open; the ellipsis stays fixed. Add holds category/account/multiple lines/markup; Reports picks a template then Print or Save as design (deterministic unique name / explicit replace). |
| Budget toolbar row filter | **Adopt** `GlideFilter` + kit `MorphSearchField` | Button → field, term survives, `shown/total`; no inline search in the toolbar. |
| Expenses → account filter | **Adopt** kit `SearchMenu` (`expandable`, `expandableGroups`, `groupExpandMode="single"`, `leadingActions` for All/Unallocated) | A grouped catalogue: accordion categories + morph trigger, replacing an always-inline searchable `DropdownMenu`. |
| Expenses → day filter | **Adopt** `DayPickerList` inside a light `DropdownMenu` (`allLabel`) | The shared day list (week groups) — no second day selector. |
| BudgetGrid unit/currency/fringe/group | **Keep** in-cell `EntityDropdown` through the shared Glide editor | Fringes requests a viewport-capped 400px panel, with (i) beside the name and figures aligned right. Kit v0.2.49 shifts menus horizontally at edges and uses dark chips for successful formula previews. |
| Budget category rail | **Keep** bespoke navigator + kit `ContextMenu` | It is a category navigator, not a record picker (same call as the Reports sidebar); right-click menu + trailing New category. |
| ExpenseModal account/line/PO + method/status | **Keep** the shared `DropdownMenu` faces (entity pickers via `EntityDropdown`) | Short in-modal value fields; `SearchMenu` is a catalogue picker, not a modal field. |
| ExpenseModal sections | **Keep** labelled field groups inside the Spend / Allocation / Receipt & Notes tabs (409) | Groups are not collapsible; adopting `CardSection` would add chrome with nothing to fold. New collapsible sections MUST use `CardSection`/`DaySectionCard`. |
| Formula inputs | **New shared** `FormulaField` (app) | Normal UI font, caret-aware kit `SearchMenu` (`hideTrigger`, input owns focus; opens immediately on bare `=` as a categorized/browsable panel); trailing **Book** button (or F1) opens the kit `Modal` book without committing; Esc closes book → property/suggestions → cancels. ONE registry (`lib/budget/formulaBook.ts`) feeds both (the book is a searchable browser with All/Functions/Globals/Schedule/Units/References/Errors categories, compact result rows and one details pane; picker adds Lines). Line refs support `.Qty/.Rate/.Mult/.Total` (two-stage line → property picker; typing `.` reopens properties; unknown/incomplete property blocks commit). Inline editor widens (240–600px) and wraps (textarea up to 6 lines then scrolls), portaled to body so Glide never clips; Enter commits (Shift+Enter adds no newline). Inline Qty/Rate/Mult cells: trailing Σ/link/pin glyphs on the right (no leading Σ), hover hints ONLY over the glyph in short source-name phrase (no numbers). Direct `@` on a manual/linked Qty cell (no formula) opens the separate grouped schedule-source accordion overlay (`ScheduleLinkField`, Production days/Cast/Crew/Locations/Elements + search; Unlink pinned when linked) — never the formula picker. |
| Library “Sync rates” | **Keep** a kit `Button` | An action, not a control face. |

No new primitive is duplicated: the two new app-level pieces are the canvas
`disclosureGlyphCell` (registered by `InlineGlideTable`) and `FormulaField`.

#### Budget UI design pass (RM-334, 2026-12-16)

- **Formula Book = browser, not documentation:** three-pane modal (148px category rail / compact 34px result rows / ~260px details pane) with search focused on open, footer keyboard hints and ONE contextual hero action (`Insert` from formula fields, `Copy syntax` in Library); narrow replaces the rail with a category picker and stacks details under results. No per-row cards or accordions.
- **Library = flat definitions spreadsheet:** grouped Setup/Definitions nav, shared `BudgetLibrarySectionHeader` (title + `Shared across versions` + right actions), tables outline-bordered and left-aligned at full width (no centered max-width card). Every editable row keeps the trailing red trash delete action; rows with a shared editor (Fringes, Groups, Markups) carry the hover/selected **(i) action lane inside the Name cell** (`kitActionFieldCell`, same contract as the sheet) to open their modal; right-click mirrors Edit/Delete.
- **Add inline (526):** Library and inspector create real, undoable rows with focus on the name or symbol. New fringes and markups begin at 0%. Currencies require a unique code in the header. In Line, creation also assigns the group or fringe. Keep the same right-click Edit/Delete commands in both locations.
- **Inspector:** the right dock uses kit `Seg` for Line / Version / Globals. The line info action opens the `BudgetLineModal` dialog (never the dock). Assignments use in-grid ticks. Version owns inclusion; Line shows direct assignments and locked ticks inherited from groups.
- **Excluded amounts:** muted total carries a `⊘` glyph; explanation (estimate vs £0 included, reason, recorded spend) is in the row tooltip AND Line details, never only hover.
- **Row edit affordance (RM-449 decision, shipped):** a neutral **(i) action lane immediately after the name** opens a record's shared editor — hover/focus-revealed on fine pointers, always visible on coarse pointers, fixed slot with no geometry shift; never red, never trash in a picker menu. The row/checkbox still selects or assigns; (i) edits the shared definition (Library Fringes/Groups/Markups Name cells; Inspector Groups/Fringes and Version Sections/Groups; Budget sheet Fringes/Groups pickers). Editor-backed dropdown row actions are the opt-in kit contract (`SearchMenu`/`PickerField` `RecordEdit<T>`) wired through `EntityDropdown`/`GlideColumnEditor` for id-keyed Budget pickers; **not** `DropdownItem.rightAction`, no universal rollout. The shared `BudgetDefinitionEditor` host owns the existing fringe/group modals across Inspector, Library and picker origins (picker origin never exposes delete), keeps the picker draft open while editing, and commits by stable ID. Adjustments reuses the inspector grids; see [plans/ui-kit-dropdown-hover-actions-449.md](../plans/ui-kit-dropdown-hover-actions-449.md).

#### Budget & Cost Report responsive summary (roadmap 407; columns superseded 2026-12-15)

- **All columns stay visible; no responsive hiding:** Budget/Cost sheets render every canonical column (`columnLayout.ts` feeds 402 View specs) at every width; when the sheet doesn't fit, `InlineGlideTable` scrolls horizontally (natural/designed widths; workspace sheets keep a 12px scrollbar lane painted with the row background). There is no `ResponsiveColumnsNotice`, no Show-all pref and no width-hidden columns; `responsiveColumns.ts` keeps only `shouldAutoCollapseRail`. 402 personal layouts still control user-chosen visibility/order/widths. Band headings span only while `item,qty,unit,rate,x,cur` stay contiguous; otherwise the first visible member owns the heading + info lane and the rest are blank structural cells (no duplicate heading/info/ARIA).
- **Rail adapts first:** `CategoryRail` auto-collapses to its 40px numbered/initialled icon strip (full tooltip/aria, All, expand, New category) when expanded rail + designed sheet + 8px won't fit (Budget 962 / Cost 1150). Manual Hide/Show categories overrides auto until reload; session width is kept.
- **One compact summary, no duplicate totals:** `BudgetKpis` is one bar — headline + chips + Show/Hide breakdown (`lib/budget/summary.ts` supplies every string; canonical compute fields only). Budget: Grand total + Whole budget, ATL/BTL/Post (+ Other only when non-zero), Base costs / Fringes / Contingency & markups / full group lines with % of grand, scope/export notes and a glossary legend (ATL/BTL/Post, Mult, Currency, fringes/markups order). Cost: EFC + variance badge (`On budget` / `↓ $ under` / `↑ $ over`; exactly zero is always **On budget**, never a dash — grid, summary, footer, legend), Budget / Actual (as of or period) / % Used chips, breakdown (Budget incl. markups, Actual period/as-of + as-of line when period-applied, Committed, ETC, EFC, Variance, % Used), scope/period notes and definitions. `BudgetScopeFooter` is slim: selected category total/variance or whole-budget counts, `Filtered · totals stay whole budget|cost report` and shown/total rows only.
- **Labels & destructive actions:** header/View labels are **Mult** (was X) and **Currency** (was Cur) with descriptions from `columnLayout.ts`; the locked disclosure lane's View/manager label is **Row disclosure** (blank visible header stays). There is no persistent trailing trash column — Delete lives in the row modal (info lane / Alt+Enter), the right-click row menu and keyboard activation (info lane stays; read-only modal has no Delete). Whole-table copy emits raw spreadsheet numbers from `gridRows` (2dp decimal money, signed variance, percent 0–100 one decimal) while `*Display` fields keep the formatted paint (`On budget`, currency, arrows); Copy table copies current visible/collapsed/focused rows and Copy all data includes every data column, including personally hidden ones, via `copyAllColumns`; `copyFilter` discloses filter, collapse and category-focus scope on Budget/Cost (filter on Expenses). Single-cell Delete/Backspace/Clear on Budget lines (RM-442) clears Description/Groups/Fringes empty, resets Unit to Day or the first library unit, Rate to 0 (rate overrides protected) and Mult/X to 1, keeps Qty's layered reset, and never touches formula layers, structural category/account names, locked cells or read-only versions; Expenses descriptions still retain prior text via the host empty-commit guard. Budget layout keys include the budget version id.
- **Glyph-only action tooltips:** Budget formula/schedule glyphs (trailing Σ, link, pin, rate lock) explain themselves ONLY while the pointer is over that glyph (`tooltipActivation="glyph"` in `InlineGlideTable`), never over the cell body, in short source-name phrases with no numbers (`Following cast 11. VIOLET`, `Pinned cast 11. VIOLET`, `=expression`; rate override says change/clear in Line details → General); all formula/schedule glyphs sit on the trailing right (Σ alongside link/pin; no leading Σ). Other grids keep full-cell tooltips.
- **Glossary discipline:** `help/dictionaryData.ts` stays one short sentence per term — ATL/BTL/Post, Mult, Currency, ETC/EFC, As of vs period, On budget, category rail auto-collapse, breakdown toggle, Formula/Book, System/Project global, LINK_QTY, Line reference, Pin/Lock, Schedule link, #REF!/#CYCLE!/#VALUE!/#DIV/0! — reused by the summary legend and Help & Shortcuts rows, never restated as a second glossary.

### Action icon canon (same action → same glyph)

Add to the rail; keep `npm run icons:audit` open when swapping any of these. NEVER use two glyphs for the same action.

| Action | Glyph | Notes |
|---|---|---|
| Add / New | `Plus` | never a literal `+` in a text label |
| Edit / Rename | `Pencil` | a mode toggle swaps to `Check` while ON |
| Duplicate (make another) | `CopyPlus` | kit item-manager + structure menus follow the same rule |
| Copy (clipboard) | `Copy` | clipboard-copy only; `Copy` and `CopyPlus` never mean the same thing |
| Delete | `Trash2` | remove/clear from a list stays `X` |
| Import | `FileUp` | Export = `Download` |
| Sort | `ArrowUpDown` | menu item or trigger |
| Filter (menu) | `ListFilter` | an applied filter term uses `Filter` inside `MorphSearchField` |
| Search | `Search` | |
| View options | `Eye` | every View menu |
| Print | `Printer` | |
| Calendar axis | `CalendarDays` | Day Manager's time-of-day = `CalendarClock` |
| Crew (group) | `Users` | one person = `UserRound` |
| Link | `Link2` | |
| Location | `MapPin` | |
| Restore / Reset | `RotateCcw` | Refresh = `RefreshCw` |
| Help | `CircleHelp` | |
| Warning | `TriangleAlert` | a rule violation stays `Flag` |

### Forms (dark modals)
| Element | Classes | Source |
|---|---|---|
| Field label | `text-[10px] font-semibold text-zinc-500 uppercase tracking-wider` | `DayTypeModals.tsx:36` |
| Text input | `w-full mt-1 px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-md text-xs text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-zinc-500` | `DayTypeModals.tsx:43` |
| Segmented toggle | kit `Seg variant="track"` (roadmap 216) — dark modals `theme="dark"` (raised `bg-zinc-800` pill on a `border-zinc-700`/`bg-zinc-950` track, the modal chip language), light toolbars `theme="light"` (dark active pill on a `border-zinc-200` track); `stretch` for full-width. The old `p-0.5` hand-rolled recipe is retired | `@gabriel/ui-kit` (`EditorChrome.tsx`); `CallTimesSettingsModal.tsx` |
| Help micro-copy | `text-[10px] text-zinc-600` | `DayTypeModals.tsx:61` |
| Intro copy | `text-xs text-zinc-400 leading-relaxed` | `LinkManagerModal.tsx:211` |
| Modal body | `p-6 space-y-5` (single-field forms may use `space-y-4`) | `LinkManagerModal.tsx:210`, `ScheduleModals.tsx:93` |
| **Time / duration field** | `TimeField` (`src/components/TimeField.tsx`) — shared kit `FormulaInput`/`FormulaBrowserDialog` shell: resolved clock at rest, `@Crew call`/`@Camera` edit tokens, fragment autocomplete, preview popover, reset; no book button, `ƒ` cue or override dot (F1 opens the browser; day-overridden pre-calls paint the value amber). Glide call cells: plain normal edit; `=` blue formula box, leading operator amber math mode (base-clock ghost, caret after the operator, commits the adjusted fixed clock), `==` green absolute/replace mode. `DurationField` — shared kit field + duration planner on desktop, shared keypad on touch; `ScheduleDurationOverlay` mirrors the same mode colours and ghost for the stripboard duration editor. | `TimeField.tsx`, `TimeKeypad.tsx`, `DurationField.tsx`, `formulaInlineOverlay.ts` |
| **Date field** | `DateField` (`src/components/DateField.tsx`) — a composition of kit parts (promotion candidate under roadmap 56, same path as `DatePicker` → v0.1.34): **chrome** (default) = a chip trigger (the shared `DD_CHIP_TRIGGER_CLASS` + `ChevronDown`, label = `summaryLabel`) that spawns the kit `DropdownMenu` (dark, `w-64`) hosting the kit `DatePicker` — single mode collapses to the LATEST pick (the kit picker is a toggle, so re-clicking the picked day clears it); passing `className` (e.g. `w-full`) stretches the wrapper + trigger to fill the column (event editor's Date / Event Type row); **inline** = the calendar renders directly (rule editor Dates box — every date visible for multi-pick). **Open month = the relevant month** (roadmap 68): the picker seeds its visible month on mount from the field's picked date, else the production start, else real today (`initialViewFor` in `calendar/calendarUtils.ts`; kit `DatePicker` `initialView` prop, v0.1.63). Used by: EventModal, EventAdderModal (chrome; **inline + multi when element-locked** — the Element Manager add-event flow picks several dates at once), ProductionDatesModal (chrome), RuleEditorPanel (inline) | `DateField.tsx` |

### Tables (light managers)
| Element | Classes | Source |
|---|---|---|
| Manager table rows | grid `border-b` / `border-r border-zinc-200` (lines must stay readable under the hover tint), zebra `bg-white` / `bg-zinc-50/30`, **row hover `hover:bg-zinc-100`** (gray — no blue), `transition-colors`; GlideShell grids mirror the stripes/hover (`glideShellRows.ts`) | `ClassicManagerTable.tsx`, `lib/glideShellRows.ts` |

**Multiple inline grids:** Daily Report preview and entry use the same
`InlineGlideTable` and theme as Day Manager Call Times. A previous grid may
retain its selection, but clipboard shortcuts belong only to the active grid.

**Grid cell colour = semantic role (shared `InlineGlideTable` rule, roadmap 400).** Roles come
from `resolveGlideCellRole` (`lib/glideRoles.ts` / kit): **editable** = white input surface at rest
(near-white hover only — reads as a field, not a chip; thin accent focus outline, same weight while
editing); **calculated** = quiet persistent surface even idle (`#eef3f8` light / `#1f2a36` dark;
hover `#e3ebf3` / `#283646`) plus a header `ƒ` cue and ARIA description — never a blue cell;
**read-only/locked** = neutral grey disabled surface (`#f4f4f5` light / `#1c1c1f` dark; a touch
deeper on hover) with muted focus, still copyable/selectable and no fill handle; **structural**
(band headings) preserves its band, never takes the range tint, and a directly focused merged
heading gets ONE outline around its span; **action** glyphs (disclosure/info/trash) get press
feedback only — no persistent data rectangle or fill handle, but a keyboard-focused action cell
keeps ONE muted visible focus outline and its glyph stays painted through selection/collapse/nav.
In-cell actions live in the cell itself: `kitActionFieldCell` puts the info lane in the
Account/Description item cell (structural merged headings place it immediately after the label —
`after-text`; editable line rows use the trailing lane; click selects that cell/row then opens
details; Alt+Enter on an editable description, Enter/Space/double-click on a non-editable heading
or locked cell). In Budget and Expenses, reveal ⓘ only on the hovered or selected
cell (a merged label is one cell). Keep one persistent action lane on the
RIGHT/trailing side: Σ for formulas, link/pin for schedule state, lock for a
protected rate override (no leading Σ). Hover hints for those glyphs appear only
while the pointer is over the glyph itself (short source-name copy such as
`Following cast 11. VIOLET`), never over the whole cell. Keep short quantities
centered and leave 12px clear of the vertical scrollbar on fill-height grids.
A caller's `themeOverride.bgCell`
band wins over the disabled tint and keeps its hue under selection (low-alpha
`glideSelectionWash`); automatic role/hover surfaces (`withGlideRoleSurface` /
`glideRoleBg`) and default cells keep the opaque `accentLight` selection tint.
Display-only inert cells (`selectable:false`) never take hover, focus, selection tint,
editing, fill, clear or paste targets (copy keeps aligned blank slots), while merged
structural headings remain focusable as one span outline. Keyboard/range navigation
skips inert cells/rows and merged header spans; PageUp/PageDown clamped onto an inert
boundary scan back to the nearest selectable row. A dead-end arrow/Home/End/Page or
range key stays put, prevents page scroll and nudges the focus/range ring in the
attempted direction (`data-glide-focus-bump`: 5px, 300ms triple decaying pulse; reduced
motion keeps it still).
Budget's category and account header rows stay sticky under the column headers
via `stickyRowAncestors` (fork patch 15): the current category pins above its
account, the next account/category replaces the stack, pinned rows are capped to
half the body height and remain the real rows for clicks, actions, focus,
pinned outline/shake and damage repaints; keyboard/imperative bounds use the
visible slice and fully hidden pins fall back to their body row, while pointer
renderer actions keep full-row local coordinates; reveal still scrolls
horizontally (`data-glide-sticky-rows` exposes the stack for tests).
**Selected/range column headers** use the quiet
`bgHeaderHasFocus` + `textDark` contrast rule (never a bright accent slab/same-colour title).
**Hover policy** is per grid (`none | cell | row`; `none` removes paint only — focus/clicks/
tooltips/touch keep working); **default is `cell`** across all Glide grids, with `row`/`none`
explicit per-grid opt-ins. Never hand-tint editable cells blue or paint read-only white — the
colour is the affordance. Canvas glyphs (`infoGlyphCell`, `colorSwatchCell`, `kitActionFieldCell`)
draw on the canvas, never as DOM cells. **Personal column views — full-page workspace grids only.** The shared kit View menu /
column manager (`GlideViewMenu`, `GlideColumnManagerDialog`) and direct header drag exist only on
full-page workspace grids: Breakdown, Element Breakdown, Budget, Cost Report and the full-page
managers (Element, Crew, Locations); the compact `data-glide-view-bar` appears only there. Nested
mini tables — Day Manager Times/Precalls/Crew/Locations/Overtime, Reports, Daily Report, Call Sheet
and template/modal grids — expose no View menu/bar, no column hide/manage/presets, no header
Column options or drag reorder, and read/write no personal column layout; cell editing, widths,
selection memory and copy/paste stay intact. Full-page hosts opt into configurable columns
explicitly. Hidden columns stay in the data model, a hidden cursor column clears selection, merged
spans remap, and locked/frozen columns keep the leading edge.
The shared kit **Manage Columns dialog** has ONE column list (search, Show all/Reset order/Reset
widths, every non-locked row with a drag grip + visibility checkbox, hidden rows kept in place
muted, locked rows label-only `Pinned`, focused grip ↑/↓); presets are managed inline through the
shared kit **`ItemManagerDropdown`** control (select/create/rename/delete personal presets) —
v0.2.29 (upcoming, RM-441) removes the separate **Presets** tab and `Save current layout as…` form;
there is no Order tab or up/down arrow pair. Hiding/reordering
columns is a personal local pref outside project undo — **never adds an undo entry**. Presets
(built-in **All columns** + host views + named personal presets with width snapshots) are local per
user/project/grid on this device; one preset contract (`presetListFor`/`glideColumnPresetList`)
lists **All columns** first, then host built-ins and personal presets with matching order, names
and active state across every full-page View menu and dialog, protecting built-ins from rename,
overwrite or delete; the active preset derives from the live normalized layout + widths (resize/divergence clears it; an explicit choice wins ties — `resolveGlideActivePresetId`);
`All columns` is reserved; duplicate/reserved rename shows an inline alert; legacy personal names
colliding with built-ins/each other migrate on load to ` (personal)` / ` (personal N)`
(`migratePresetNameConflicts`); saving a built-in name disambiguates
(`resolvePersonalPresetName`). The View menu groups views under a **Column views** submenu and
host zoom/smooth-scroll under **Display**. `selectionKey` keeps selection memory for
nested grids (no View bar). **Direct grid-header drag** reorders locally on full-page Breakdown and
the manager shells (guards: same zone/frozen, same group, never locked/actions; hidden columns keep
their slots/widths; one `reorderColumn` commit). **Breakdown Glide (413/434):** one View menu
(Manage columns…/Show all/Reset order & widths, Column views ›, Wrap descriptions, Display › — no
Copy inside View), one More menu (Copy table ›, Import/Export ›, Sort by scene number, Remove empty
scenes…), primary Add Scene, no per-row trash (contextual Delete in toolbar/row menu/Shift+F10/touch
marker tap); row markers stay distinct from Scene # (status-bar legend `Row # = sheet position ·
Scene # = scene number`); role=status filter banner + always-on status bar; Wrap descriptions
variable row heights; fixed catalog (Scene #, Pages, Script Day, I/E, Set, Location, D/N,
Description, Cast, Notes + registry categories, cast/set excluded, hidden excluded, customs live in
All) with built-in Essential / Cast / Art Department / Wardrobe / Locations views; **no default
freeze** — Scene # is plain editable text with **no info lane**, unpinned by default and draggable,
explicitly pinnable (saved pins kept; Reset order & widths returns the unpinned default),
double-click Scene # / row marker opens the Scene Sheet (Shift+double-click pops out), Alt+Enter on
the selection opens it, and the row menu carries Open Scene Sheet/Insert ›/Duplicate/Delete + cell
copy/paste/clear/Copy table ›. Breakdown pop-out wraps itself in a light `ThemeScope`; follow never
reveals hidden columns or mutates layouts (hidden leader clamps to a visible column: shells skip
synthetic lanes; Breakdown uses nearest visible canonical).

**Timing-cell source/status language (shared, RM-361 Wave 2a).** One
`multiActionFieldCell` state mark carries source across Daily Report times, Day Manager Call
Times/Precalls and the Crew roster: a trailing **non-interactive** in-cell icon on the right edge
(24px `STATE_STATUS_LANE`, the Budget `Qty` placement; `statePlacement: 'trailing'`, `actions: []`).
Sources: planned/calendar `plan` (neutral, label `Planned`); calculated Call Times stage
`calculated` (right arrow, neutral, label `Calculated`); department `department` (up arrow, blue,
`Department`); day `day` (sun, amber, `Day`); override `custom` (pencil, violet, `Custom value`,
plus the subtle `sourceStatusTheme` cell wash `#f5f3ff` light / `#231d33` dark, hover `#ede9fe`
/ `#2a2340`); blank/unreported stays muted with **no icon** (`Not reported` in Daily Report). No
pin/button or dead clickable affordance, no amber `Exception`/source suffix text; read-only shows
the same non-interactive icon and the value text stays readable inside the reserved trailing lane.
Tooltip text is a plain string from the shared `iconTooltip` prop, shown only while the pointer
is over the icon/action lane (it wins over `rowTooltip` there, while plain-cell `rowTooltip` —
e.g. Call Times' FirstSceneTooltip over the cell body — is unchanged); `InlineGlideTable` wraps it
centrally in the Budget-style bubble (`rounded bg-[var(--ui-tooltip-bg)] px-2 py-1 text-xs
text-[var(--ui-tooltip-text)] shadow`). The source label also rides the cell's ARIA
(`glideActionLabel`) and clipboard stays value-only. Call Times explains its state in words:
calculated stage `1h before Arrive` / `30m after On Set` / `First scene call`, override
`2h before Costume` / `30m after first scene call`, absolute clock override `Custom value`.
No ui-kit or vendor changes — app-side `glideCells`/`glideCellGlyphs`.

**Call Times override input semantics.** `parseTimeExpression` (single parser for TimeField,
Call Times, crew and Daily Report) resolves signed expressions (`+2h`, `-1h`) as relative,
absolute clocks (`12.30`, `12:30`, `12:30pm`, `730`) as absolute, and bare h/m durations (`2h`,
`2h30`, `30m`) as relative **before** the next stage (negative). Bare and signed negative =
before the next stage, positive = after it; the final anchor stage measures relative to the
first-scene call. A relative override is stored as an expression and described as `<duration>
before|after <next stage>` (or `first scene call` for the anchor); an absolute clock override is
`Custom value`; blank/zero falls back to the calculated relation. Editing seeds override/default
lead/resolved time, display shows the resolved time, chain inheritance/reset/undo unchanged.

**Grid change flash (roadmap 364, one shared `useGlideFlash` engine).** Single-cell marks are
immediate; multi-cell direct commits wave every 60ms (delay capped at 360ms — steps 0–6 share
the final wave). Peer changes and local derived cells wave too (origin grid ordered by distance from the
edited cell, other grids row-major). A local commit broadcasts across mounted grids (`mark` /
`notifyGlideLocalChange` / `notifyLocal`) so derived cells diff display-value snapshots
(`flashValue` — resolved times, never raw expression churn); the origin grid excludes its
directly edited cells from that derived diff, so single-cell typing stays unmarked while
dependants still flash. Reduced-motion or no browser window marks everything immediately; peer
signals are remote-only and undo/redo stays local. No ui-kit or fork changes.

**Department band in timing grids.** Daily Report crew keeps ONE shared `InlineGlideTable` per
department with fast inline entry; the department summary row is painted as a distinct tinted
band (`#e8edf5`, stronger label `textDark`/`textMedium`) with a taller 34px row (default 28px)
above the person rows. Never split into separate tables or insert non-data separator rows
(row keys/copy/fill/undo stay exact). Department call is a read-only summary cell; department
wrap/break remain editable.

**Whole-table copy (roadmap 403)** uses ONE shared menu set — never a per-grid copy menu:
`TableCopyMenu` (`src/components/TableCopyMenu.tsx`) renders `TableCopyDropdownItems` in Copy menus
(Crew/Locations unified toolbar, Element Manager toolbar, full-page grid View menus, GlideShell
default header), `TableCopyContextItems` in cell/row/header context menus, and `Copy table ›` inside
Breakdown's More menu / cell context submenu (Breakdown's View no longer carries Copy). Element
Manager's copy skips the synthetic **Lock + Delete** lanes. Labels are fixed:
`Copy table (current view)` (`Copy` icon — visible columns in current view order) and
`Copy all data columns` (`Table2` icon — every permitted data column incl. personally hidden ones;
Budget/Cost no longer hide columns by width, all columns always visible with horizontal scroll); each row shows a quiet trailing scope disclosure (`12 rows · 5 cols`,
`3 of 12 filtered`, `1 hidden`, `· 2 collapsed`, `· focus 1000 ATL`) with the full sentence in `title`.
Copy is copy only — no store
edit, no undo entry — and stays distinct from range Cmd/Ctrl+C (quoted TSV with multiline/quoted fields, no headers). Both
flavors are written (TSV + HTML table) so Excel/Numbers/Sheets keep multiline cells, leading-zero
IDs and numeric amounts; `copyFilter` lets a host disclose an external row filter, collapsed bands
and category focus (wired on Budget, Cost Report and Expenses).

**Element Manager — Glide-only (roadmaps 330/404/434):** the Classic DOM table and Classic|Glide
view switch are removed; one full-height `GlideGridShell` (not `InlineGlideTable`) renders the
shared `useRowBuffer` rows, with **no left row-number gutter** (`rowMarkers: false`) and the
right-aligned toolbar `Sort ▾ · Copy ▾ · View ▾ · ⋯` (Links + Auto-ID inside More; **no top Add,
no Details button**; the trailing add row + quick-entry follow stays and focuses the committed
Name). Fixed synthetic leading lanes: `actions` Delete-only (48px, quiet at rest / danger on hover,
hid read-only) and **Lock** (`idLock`, 44px) immediately before Board ID (68px) / Name (190px) —
Board ID is plain editable text; Lock is the kit `lock`/`unlock` glyph cell (accent when locked,
neutral unlocked; click or Enter/Space on the selected cell toggles `TOGGLE_ELEMENT_LOCK`; inert
locked/read-only; `kbLocked` gates text overlays only). Default order **Board ID, Lock, Name,
Scenes, Work Days, Total Days, Start, Finish**; cast Booking details + non-work day counts are
hidden by default; built-in named views **Summary / Booking details (cast) / Day counts** live in
View → Column views and the Presets tab as synthesized built-ins, applied through 402 layout
actions without touching personal presets. **Manager hover-only info-glyph rule:** the Name cell's
View info lane appears ONLY while its row is hovered, selected, active or keyboard-focused (hidden
at rest; read-only live on active rows) — row-contextual controls must never repaint the whole grid
at rest; the shell mirrors whole-row hover to custom cells and repaints only rows whose
selection changed. Search focuses the exact clicked record, flashes every matching row red (~1.4 s),
then keeps the selected row's persistent tint; paste validates Board IDs atomically (live +
in-batch, swaps allowed; duplicate rejects whole paste + flashes; Board-ID-only new rows kept);
single-key edit-on-type Enter commits the typed value and moves down; selection copy/paste uses
quoted TSV; copy skips the Lock and Delete lanes. `element-manager:<category>` grid/presence scope.

**Crew & Locations unified workspaces (405/434):** one `DatabaseManagerWorkspace` per sub-tab
configured by `crewWorkspaceConfig` / `locationWorkspaceConfig`, with `ClassicManagerTable` and the
full-height `GlideGridShell` as peer renderers over the same records. Both views share ONE unified
toolbar: `Add Member/Location · Classic|Glide · Sort · Copy · View · ⋯` (`View` is the
kit View menu over the same personal column store/widths; `More` holds Crew Links + Import/Export
CSV; no top Filter/Info/Edit — **sidebar search + All roles/All types (all locations/types) are the
filters**; `Add` opens the shared Location Picker for Locations and adds into the active role for
Crew Glide, with a role picker in All roles). Narrow (`≤640px`) keeps the labelled sidebar toggle +
Add + view switch visible, folds Sort/Copy/View submenus and the rest under More, and turns the
sidebar into a drawer (`clamp(280px,82vw,320px)` with backdrop); sidebar row actions are hover /
focus / active only and pointer-inert while hidden. Route/view pref stays
`lemon_schedule_manager_view_v1:<area>:<user|local>:<project>` (never project/undo/sync); selection
crosses views by stable key; pending edits commit before switching and a pending merge blocks it.
Every dropdown-capable Glide column (Role, single-select Per Hour/Day/Flat, Location Type, …) uses
the ONE shared inline picker pattern above — a chevron lane on the cell; clicking the cell or lane
opens the single normal anchored EntityDropdown/PickerField list, and typing/Enter/Escape work (no
custom fixed popovers, duplicate panels or wrapper PickerField). **Location Type** picks an existing
type or creates a new one in that same single-select dropdown — no custom type popover. The
**Location Address** cell is inline-editable text plus ONE map-pin action opening the shared
Location Picker modal (address search/place/map/pin/name all happen there) — no address-suggestions
popover or chevron in the grid. Details: `docs/GLIDE-BREAKDOWN.md` §Crew & Locations unified
workspaces.

### Item cards & rows (dark modals)

The grouped-list surface of the element events manager, extracted as the shared `ItemCard` +
`ItemRow` (`src/components/cards/`) — use these for any "one card per item, rows inside" list in a
dark modal (day-type cards, Rules sections; **the Trash modal's per-kind sections**,
`TrashModal.tsx`; RulesTab cast groups + day types are the light-theme
migration candidates — the components are dark-only today).

| Element | Classes | Source |
|---|---|---|
| Group card | container `rounded-lg border border-zinc-700 bg-zinc-800 overflow-hidden`; header row `flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 hover:bg-zinc-700/50 transition-colors` (wraps a `trailing` action below the title on narrow widths) — the toggle is a `flex-1 min-w-0 text-left cursor-pointer` **button** (chevron `w-3.5 h-3.5 text-zinc-500`, icon, title `text-xs font-semibold text-zinc-200 truncate`, count `text-[10px] text-zinc-500`) with right-aligned `trailing` actions (e.g. Add Rule) OUTSIDE it — never nest a button inside the toggle; body band `border-t border-zinc-700/60 bg-zinc-900/60 divide-y divide-zinc-700/60 p-1.5` — rows sit with divider lines (`bodyClass` overrides) | `cards/ItemCard.tsx` |
| Interactive row | `ITEM_ROW_CLASS` (`src/components/cards/ItemRow.tsx`): `group flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 hover:bg-zinc-800/60 transition-colors cursor-pointer rounded-md` — **row-wide click opens the item's editor**; title cell default `w-44 shrink-0 ... group-hover:text-zinc-100` (focusable button, pointer cursor; widen via `titleClass` — e.g. the day modal's `w-56` category label + element name); body wrapper default `flex-1 min-w-0` (shrinks, never wraps) — pass `bodyClass` = shared `ITEM_ROW_BODY_WRAP` (`flex-1 min-w-[13rem]`) to make the note area **stack onto its own full-width line under the title** on narrow rows (sizes unchanged at normal widths, trailing X flows beside the note); **body clicks bubble to the row** (interactive note text = I-beam `cursor-text` + `stopPropagation` itself; the input too); **trailing swallows its clicks** (the remove X never opens the editor). The **dark `RuleCard` renders as this row** (compact: description + conflicts + delete X; full: + icon box + type chip) inside the per-type rule cards and the day modal's Rules tab — the light RulesTab theme keeps its boxed card | `cards/ItemRow.tsx`, `rules/RuleCard.tsx` |
| Trash viewer | `TrashModal` — the File menu's Trash… on the kit Modal: **one `ItemCard` section per trash kind** (Scenes/Versions/Calendar Plans/Rules/Elements/Custom Categories/Color Rules/Crew/Ribbon Designs/Report Designs, kind icon + count, `data-trash-section`), rows = title + subtitle + Restore (`RotateCcw`, `data-trash-item`); footer = Empty (ghost danger `mr-auto`, DNWA confirm) + Close hero; "Trash is empty" state | `components/TrashModal.tsx` |

### Status colors
| Meaning | Classes |
|---|---|
| Danger text | `text-red-400` (dark) / `text-rose-600` (light); confirm button `bg-red-600` (dialog `danger:true`) |
| Success feedback | `text-[10px] text-emerald-400` (inline, after an action) — `LinkManagerModal.tsx:302` |
| Warning/selection pills | `bg-amber-100 text-amber-700 rounded-full` (light) — `ScheduleToolbar.tsx:105` |
| Violation | `Flag` icon `w-3.5 h-3.5 text-red-500`, pill `bg-red-100 text-red-600` |
| Correction draft (Daily Report) | sky pill/banner (`border-sky-300 bg-sky-50 text-sky-800`); distinct from amber Draft |
| Warning / danger card | Semantic token pairs: `--ui-warning-text/bg/border` and `--ui-danger-text/bg/border` (defined for light and dark scopes in `src/index.css`); never fixed amber/rose light cards in dark surfaces or raw palette card classes — Budget Inspector alerts, `BudgetGlobalModal`, `BudgetLineModal` and `LineContextHeader` use the tokens |

### Icon sizing ladder
`w-3.5 h-3.5 shrink-0` = standard menu/row/button icon · `w-3 h-3` = micro (checkmarks, chevrons in
pickers, submenu chevrons) · `w-4 h-4` = modal header icons · `w-2.5 h-2.5` = StructureControls.
Touch (`IS_COARSE`) bumps modal icons to `w-4 h-4` (`Modal.tsx:13`).

### Global CSS invariants (`src/index.css`)
- **Every `<button>` is `cursor: pointer`** (a base-layer rule — Chrome 88+ defaulted buttons to `cursor: default`, which reads as dead). Utility overrides still win: `disabled:cursor-not-allowed`, `cursor-text` (note text), `cursor-default`. No button needs an explicit `cursor-pointer` class.
- **Hover styles are UNGATED** (`index.css @custom-variant hover` — no media query; kit `tokens.css`
  header): iOS Safari's native tap-to-hover — first tap applies `:hover` (sticky highlight/reveal),
  the click defers to the second tap — only engages when the tapped element has a matching `:hover`
  rule. `(hover: hover)` is false on iPadOS and `(any-hover: hover)` is false when no hovering
  pointer is attached — either gate kills the native behavior on touch. Every hover is still a
  Tailwind `hover:` variant or `.group:hover`/`.group:focus-within`, never a bare hand-written rule.
- `user-select: none` globally except inputs/contenteditable (`index.css:59-73`).
- `touch-action: manipulation` on `button, a, [role=button], [role=menuitem], [role=option]`
  (`index.css:65-67`).
- `.hover-reveal`: hidden until hover/tap (`opacity: 0`, un-gated), revealed by `.group:hover` +
  `.group:focus-within` (`index.css`) — on iOS the first tap on the row reveals it, the second tap
  activates; `:focus-within` keeps the revealed controls keyboard-reachable.
- **Touch tap rules (roadmap 331/182)**:
  - `touch-action: manipulation` sits on every interactive element in the kit base
    (`button, a, input, textarea, select, [role=button|menuitem|option|tab]`) — without it iOS waits
    ~300ms for a possible double-tap zoom before the click. Never remove it from a control; gesture
    surfaces override with `touch-action: none` at a higher specificity.
  - **Never cancel `pointerdown` to suppress a click** (`e.preventDefault()`): WebKit then drops the
    tap's click entirely (the kit `NumberInput` steppers and `SearchMenu` Clear were dead on iPhone).
    Use `mousedown` when the only goal is keeping an input's focus, or act directly on the
    `pointerdown` (TimeKeypad).
  - Press-to-reveal: `.hover-reveal`, kit `.ui-reveal` and `TabFace` labels reveal on `:active` as
    well as `:hover`/`:focus-within`, so resting a finger shows the affordance and the release still
    fires the click.
  - **Keep the first menu short.** Leave frequent actions directly accessible. Before adding
    another toolbar button or making a menu scroll, group related secondary choices in a
    kit `DropdownSubmenu` (e.g. View → Column views, More → Import / Export). Prefer one
    level; a single action needs no submenu. Apply this across the app, including Glide.
  - Coarse-pointer submenus are **ONE in-place card on every touch device** (335): the parent keeps
    layout but turns invisible, the child FLIPs out of its box (`playRectMorph`, the modal stack
    language), and Back morphs the parent back. Back is a normal menu item naming the card, with the
    divider + chevron. The accordion is WIP/playground-only; desktop keeps the Radix side flyout.
  - **Never change layout on hover/active for coarse pointers** (337): iOS drops the tap's click when
    the page reflows during its synthetic mousemove. Colour/opacity feedback stays un-gated; geometry
    goes behind the `fine:` variant or a coarse delay (`TabFace` holds its label reveal 200ms). Menu
    rows act on pointerup (`coarseItemTap`), so a swallowed click never costs a second tap.
  - **Coarse activation is pointerup, never the click** (338): `Button`, tabs, menu rows and
    toolbar controls act on release (14px tap slop; a drag is a scroll), the native click is
    swallowed. iOS drops clicks on toolbar controls intermittently — the phone trace showed
    identical down/up coordinates, no overlay and no long task, just no click. Label geometry on
    hover/active is therefore `fine:`-only by default; `Button` opts into the **touch morph**
    (`touchReveal`, 200ms delay) because its activation no longer waits for the click.
  - **A row only acts for its OWN gesture**: iOS can deliver a tap's click late, and the nested
    card opens over the row you tapped — the late click used to run whichever row replaced it
    (first child item / Back), so the menu looked like it dismissed itself. `isGhostClick` ignores
    a click at the last press point on a different element. A reopen during the close morph ends at
    the natural state, and a trigger pointerdown is never an outside dismissal.
  - Menu **width and height stay natural** (trigger/content matched; never stretched to fill the
    phone). Placement only: every card shares the safe-area-aware engine boundary.
  - Tooltips / hover tips clear on any outside `pointerdown` (app `useHoverTip`, kit `Tooltip`) —
    iOS's sticky `:hover` must never strand a bubble.
  - Morph fields focus their text box synchronously inside the tap handler; a `requestAnimationFrame`
    / `setTimeout` focus loses the user gesture and iOS never raises the keyboard.
- Focus-visible: kit applies `outline: 2px solid var(--ui-accent-soft-text); outline-offset: 1px`
  (`node_modules/@gabriel/ui-kit/dist/ui-kit.css:210-213`).

## Primitive choice matrix

| Need | Use | Notes |
|---|---|---|
| Toolbar / action button | kit `Button` | Variants `subtle`/`primary`/`outline`/`danger-ghost`/`tab`/`tab-header`; **`outline`** = the quiet button that must read as a button at rest — same box and text as `subtle`, a 1px edge painted as an **inset shadow** (never a border, so the box never changes size) and `subtle`'s hover fill. Use it for secondary actions in empty states / side-by-side choices / file dialogs, and as the **resting face of a transforming control** (button → field: the morph must not shift a pixel). Never fake it with a border + padding tweak; `cloud` prop colors light primary + the tab palettes (`true` = Drive blue, `'emerald'` = shared — derive via `projectAccentOf(useProjectTheme())`, roadmap 248); `theme="dark"` for dark toolbars; `iconOnly` (v0.1.100, roadmap 216) renders the square icon-only shape — status pills stay bespoke |
| Icon-first tabs (dock) | kit `Button` + `TabFace` + `useSlidingPill` + `TAB_PILL` | Roadmap 258. `Button` `icon` + `collapse` (label rides a 0fr↔1fr grid column; reveals on hover/focus/active/open; **the label stays in the DOM while collapsed** — the accessible name is never sacrificed) + `iconWithLabel={false}` (the label REPLACES the icon — icon and label are NEVER combined; app header + mini tabs). `TabFace` is the shared face, used by `Button` and by `Seg`'s track `iconCollapse` (roadmap 323: icon at rest, text-only on hover/selected — icon and label are never shown together). `tab-header`/`tab` active fills are the row's measured pill (kit `useSlidingPill` — glides ~200ms, chases live reflows, honors reduced motion; the app header always uses `--ui-tab-pill-plain` (white), `tabPillFillOf(accent, mode)` supplies PageToolbar — dark accent chrome uses `--ui-accent-pill-bg` A800, light uses `--ui-tab-pill-accent` A950; the kit `TAB_PILL` table covers light custom rows like the Day Manager tabs), NOT a button background — **MUST NOT** re-add `bg-*` to a tab variant's active classes or the glide disappears. Dock only when the full labels don't fit (measure once expanded — AppHeader `syncTabLayout` / PageToolbar `syncTabsDock`). Icons reviewable via `npm run icons:audit` (`tools/icon-audit.cjs`). |
| Segmented control / in-place tabs | kit `Seg` | **Both variants animate** — the highlight glides between segments (measured `transform`/`width`, ~200ms, skipped under reduced motion). `variant="chrome"` (default) = joined cells with the blue sliding highlight (`bg-blue-900/50`), the Reports Designer's inspector controls; `variant="track"` (roadmap 216) = padded track with a raised pill — modal tab bars (`theme="dark"`, the Call Times look) and toolbar view switches (`theme="light"`, or the project-chrome accents `"blue"`/`"emerald"` — roadmap 248, `projectSegThemeOf(useProjectTheme())`); icon-swap segments via `iconCollapse` + `iconWithLabel={false}` (`TabFace`: icon at rest, text-only on hover/selected — roadmap 323) or icon + text via `icon`, real tab semantics via `tablist`. `dense` = 24px chrome / 26px track on fine pointers; `stretch` fills the container |
| Version picker (schedule/calendar/ribbon-design dropdown) | `ItemManagerDropdown` | Per-tab placement (item 66: Schedule tab toolbar right edge + Calendar tab outer PageToolbar — **no header pickers**); trigger = kit `Button` with a muted label span + `text-zinc-900`/`text-zinc-200` value span + muted chevron (ribbon-designer recipe); rename inline uses the kit's theme-aware input (light theme = light input) — the create flow must dispatch with the SAME id the menu handed to its inline rename (`makeBlankCalendarVersion(name, id)`) or the rename input never appears |
| Click-to-toggle anchored menu | `DropdownMenu`/`DropdownItem`/`DropdownSubmenu` | Radix; **one `.ui-item-highlighted` row** (pointer hover + arrows, latest wins; the CSS `:hover` fill feeds iOS tap-to-hover but is suppressed while a row is highlighted — kit `tokens.css`, keyed on the kit class not Radix's attr), arrows/typeahead/Esc + the document-level menu key-lock (mini-modal: menu keys stay captured even when focus sits on a canvas); `modal:false`; root content = the one positioning engine (`useDropdownPosition`: fixed below the trigger, width-matched, visual-viewport flip/clamp, `maxMenuHeight` ceiling); submenus keep the Radix popper side-placement; portals at `z-[200]` (bumped to 10001 inside modals, `index.css:29-31`). **Trigger-anchored open/close morph** (grow out of the trigger corner, shrink back on close — kit `overlayMorph.ts`, the modal FLIP language; §Modal anatomy). **`searchable`** adds the kit search box that filters the registered rows (the long category list in Script tagging, roadmap 136: `ScriptTagMenu` anchors a zero-size fixed trigger at the text selection, so the highlighted text stays selected while the menu is open). **Coarse:** nested subs are ONE replace card (modal `playRectMorph`), rows act on pointerup (`coarseItemTap`), Back is a normal item; phone-wide pickers fill the safe-area box |
| Right-click / long-press menu | `ContextMenu` + `data-context-menu` targets | Fixed at (x,y), clamped to viewport, **light theme by default** (`theme` prop; the ribbon designer passes `"dark"`); press-point-anchored morph, closes on Esc. Shares the kit menu machinery (highlight/keys/lock) — `ContextMenuSub` = `DropdownSubmenu` |
| Entity/cast picker in a cell or form | `EntityDropdown` (a thin `PickerField` adapter) | Modes: `multi` (comma list, click toggles), `single` (search-then-select), `select` (legacy). `items` prop REQUIRED — no context fallback. **Inside modals use `variant="chip"`** (the shared chip trigger + panel; §EntityDropdown chip version below) — cells/forms keep the light default. Panel/keyboard/commit behaviour comes from `PickerField` — manual: `docs/PICKER-FIELD.md`. **Cell dropdown canonical rule:** manager/Glide dropdown cells use this ONE shared inline overlay (cell or chevron click opens the single anchored list; typing/Enter/Escape work) — never wrap another panel/popover, custom fixed card or duplicate heading around it (§Value pickers) |
| Catalogue search picker (record list) | kit `SearchMenu` + `LocationSearchMenu` adapter | **House picker (owner preference, 2026-11-26; app-wide resting-state rule 2026-12-15 below): ALWAYS the expandable button → search field** — the trigger shows the current value/placeholder and morphs into a focused search text field when activated, and the panel is searchable inside the dropdown. Never a plain dropdown menu with a separate search box. **Single-select standalone, or `multiple` for a bulk ACTION** (draft + footer hero — `docs/PICKER-FIELD.md`; the Day Crew "Add roles…" proof). `inline` (manager sidebar) or `expandable` (button → textbox morph: `triggerLabel` primary button cross-fades into the field, collapses on select/Esc/outside; the panel opens immediately and tracks the width morph). Categories = `groups` (icon + count); **`browseExpanded`** = plain, non-interactive headers with every record open (short catalogues), `expandableGroups` + `groupExpandMode="single"` = accordion (long catalogues), and both flags together = chevrons with every group open on each open (the day picker: a long catalogue that still scans flat). **Category rows only expand/jump — never perform the action** in single mode (in `multiple` they are per-group select-all); a non-pressable category must look like a header (no hover/pointer/keyboard stop). Comma tags AND-match label/detail/category/`fields`; `emptyActions` only in the no-match state; `leadingActions`/`footerActions` are always-visible pinned create/manage rows (`hideLeadingOnEmpty` drops the leading row when the empty action already covers the same create; default Plus icon); `triggerIcon` = domain icon (MapPin for field pickers, **Plus for adders**); the field's `leadingIcon` defaults to it (magnifier) and can be `null` (plain box) or a custom glyph (`DropdownMenu searchable` mirrors this with `searchIcon`). Items under any section header (accordion, plain `browseExpanded` headers, query sections) are indented one small step right of the header; a picker holding a value opens on it — its section expands before first paint and the list is pre-scrolled to the selected row (single + multi). **Never a cell editor, async source or toolbar filter** (async lives on `PickerField.loadItems`). Full manual: `docs/SEARCH-MENU.md`. `LocationSearchMenu` is the location face: grouped by type, searches address/contact/phone, add-the-typed-name + clear **Used by**: Day Manager location/crew pickers, Key Positions → Assign, Element View header + Production Details timezone (flat `browseAll` list, current value anchored via `selectedId`), Script scene sidebar, Trash (`clipTriggerLabel` fits long names — `src/lib/searchMenuTrigger.ts`) |
| Location picker | `locationOptions(project)` + `EntityDropdown` / `LocationSearchMenu` | **ALWAYS the category version** — the emerald add-new row first, then the Locations DB grouped by **location type** (`searchFields: ['name','group']`, `sortItems: list => list` so headers never split). Standalone catalogue fields use `LocationSearchMenu` (SearchMenu expandable; committed value stays the location **id**); grid/cell editors pass the same options to `EntityDropdown` | `src/lib/locationOptions.ts`, `src/components/location/LocationSearchMenu.tsx` |
| Crew picker | `crewRoleGroup` / `departmentOrder` | **ALWAYS grouped by crew position/department** (catalog order, then custom departments) — never a flat role list; sort within a department only. The **"Add roles…"** bulk menu is a `SearchMenu multiple` (tick several, footer hero, one undo entry); the Day Manager crew grids use the shared grouped `PickerField` | `src/lib/crewCatalog.ts`, `src/lib/dayCrew.ts`, `src/components/production/day/CrewRosterEditor.tsx` |
| Async address/place search | `PickerField` with `loadItems` (`LocationPickerModal`) | Debounced geocoder results in the shared panel (`emptyTitle`/`emptyHint` before a query); picking re-centres the map and fills the structured address, unpicked text commits as the manual street override. The retired `AsyncResultsDropdown` must not come back — `docs/PICKER-FIELD.md` §Async |
| Inline cell text edit | `CellInput` | **Commits on blur only, never per keystroke**; Enter=commit, Esc=cancel |
| Numeric box (ribbon Pad V/H, Edge, Master Size, cell offset; designer/report panels; format-bar size) | kit `NumberInput` (v0.1.99; app shim `src/components/LiveNumberInput.tsx`) | Free-typed draft while focused (type digits one at a time, delete-to-empty); commit clamps live (preview updates), Enter/blur clamps + finalizes, Escape reverts to the committed value; ArrowUp/Down and the stacked chevron steppers step ±`step` (disabled at the bounds); mouse drag scrubs (Premiere/Resolve — up = increase, 2px/step; touch/pen keep scrolling). Never a clamped controlled input — clamping on change snaps the first keystroke. Default = the `.ui-number-box` token box (`theme="dark\|light\|blue"`); a `className` keeps the consumer's own input look |
| Confirm/prompt/alert | `useDialog().confirm/prompt/alert` | **Renders through the kit Modal (`flat` chrome — no header/footer bars, item 67)**: inherits the zoom/stack morph, the one-dim backdrop and the viewport clamp; Enter ALWAYS triggers the primary action (document-capture, even with focus on the X close button); Esc/outside = cancel |
| Confirm + remember-24h | `dialog.confirm({…, danger:true, suppressKey})` | For frequent-but-serious only |
| Popup above keyboard | `FloatingChrome` / `useDropdownPosition` | iOS visual-viewport aware |
| Full form surface | `Modal` + `ModalFooter` | §Modal anatomy |
| Full-page detail editor | SceneSheet pattern (light page, NOT a modal) | `SceneSheet.tsx` |
| Multi-select lists | `Checklist` / `RadioList` / `Checkbox` | kit, `data-theme` aware |
| Call-time / duration input | `TimeField` / `DurationField` | Shared expression parsing + touch keypad; never a raw time input |
| Grouped single/multi-select dropdown (locations/crew/categories) | `GroupedSelect` (`production/day/`) | Kit `DropdownMenu` + `DropdownItem group` — category headers, searchable by row/category, single/multi, light/dark. Never fork a second grouped panel |
| Grouped item list (dark modals) | `ItemCard` + `ItemRow` (`src/components/cards/`) | Collapsible group card + interactive row — the element events manager's day-type sections and its Rules section (first migrations). §Item cards below |
| Inline spreadsheet on a page card | `InlineGlideTable` (`src/components/InlineGlideTable.tsx`) | Compact Glide grid: auto-fit columns (Budget/Cost render all columns with a horizontal scrollbar when narrow), content height + `overflow: hidden` (no vertical scroll), **editable cells = white input surface / read-only = neutral grey disabled** (caller band `bgCell` wins; §Tables), centered headers, one commit per edit/paste/fill/clear. Header right-click exposes `headerMenuItems(close)` (e.g. Day Manager Call Times → "Edit Call Time Stages…"); cell right-click keeps Copy/Paste/Clear/Cut and adds `rowMenuItems`. **Column controls are full-page workspace grids only** — Breakdown, Element Breakdown, Budget, Cost Report, Element/Crew/Locations managers (full-page personal View bar/`data-glide-view-bar`, kit `GlideViewMenu` + `GlideColumnManagerDialog`: show/hide/reorder/freeze columns, Reset widths where the host passes `resetColumnWidths`, built-in All columns + host views + personal presets; active preset derived from layout + widths; reserved/duplicate rename shows inline alert). Nested mini tables — Day Manager Times/Precalls/Crew/Locations/Overtime, Reports, Daily Report, Call Sheet and template/modal grids — expose no View bar/menu, no column hide/manage/presets, no header Column options or drag reorder, and never read/write a personal column layout; `selectionKey` memory still applies. Layouts are local per user/project/grid (`glide-column-view:v1:<user>:<project>:<grid>`; Budget/Cost keys include version id), Reset widths only where the host passes `resetColumnWidths` (Budget/Cost/Crew/Locations/Breakdown/Element Manager Glide); hidden fields keep data, row filters search them; in the merged Columns page hidden rows stay listed muted and are re-checked via the visibility checkbox (no Reveal); `copyAllColumns` feeds Copy all (incl. personally hidden; Budget/Cost show all columns with horizontal scroll — no responsive hiding/notice); `tooltipActivation="glyph"` limits Budget formula/link/pin hints to the icon (trailing right) and `FormulaField` adds a trailing Book button/F1; `copyFilter` discloses filter/collapse/category-focus scope and Budget/Cost copy raw spreadsheet numbers (`*Display` keeps formatted paint); selection copy/paste uses quoted TSV (`parseGlideClipboardTSV`); Delete/Backspace single-cell defaults share one map (RM-442): Budget line Description/Groups/Fringes clear empty, Unit resets to Day or first library unit, Rate 0 (rate overrides protected), Mult 1, Qty layered reset; formula layers, structural names, locked cells and read-only versions untouched; Expenses descriptions still keep prior text via the host guard. Known V2 limitation: Call Sheet editor @768px palette/700px page horizontal overflow is pre-existing. In-cell action lane: `kitActionFieldCell` paints the info glyph in the item/description cell (Budget sheet merged headings `after-text` beside the label, line rows trailing; Expenses Description trailing): clicking it selects that cell/row first, then opens the row modal; Alt+Enter on editable cells, Enter/Space/double-click on non-editable headings/locked cells; Delete/Backspace clears the value keeping the lane; long labels ellipsize with `…`; never copied as data. A trailing `rowInfo` (i) column is still supported for tables that want one (Library tables except Globals) just left of a persistent trailing `rowActions` glyph column (trash/plus/chevron) — both canvas-painted, never DOM cells. Hover defaults to `cell`; `row`/`none` are explicit opt-ins (Breakdown/Crew/Locations shells share the same policy via `lib/glideHover.ts` and clear stale hover under dialogs/menus). Non-editable/calculated/locked roles never open an overlay on double-click. The local cell/range selection is cached WITH its row/column keys under its presence scope (or data attr), reconciled by key on remount/scope adoption, adopted synchronously on scope change (no stale row-key remap), and restored so a Day Manager tab switch doesn't drop it. Day Manager Call Times + Crew, budget sheet/Expenses + Library; full-page managers use `GlideShell` (Element Manager, Crew/Locations) |
Dropdown **light picker** classes live in `src/lib/dropdown.ts` (panel `bg-white border-zinc-200
rounded-lg shadow-lg`, `DD_PANEL_CLASS_LIB` `:21-24`; items `DD_ITEM_CLASS_LIB` `:16-17`; selected
`bg-blue-50 text-blue-700`, hover `bg-zinc-100 text-zinc-900`, active `bg-zinc-200`). Synthetic
"Add" row is emerald (`bg-emerald-50 text-emerald-700`, `DropdownPanel.tsx:55`), empty state
`px-2 py-1 text-xs text-zinc-400 text-center "No matches"` (`:71`), commit hint footer
`text-[10px] text-zinc-400 border-t border-zinc-100` (`:78`).

#### Picker/search resting state — MANDATORY app-wide (owner, 2026-12-15)

Every picker in the app — record, catalogue, source, entity and value pickers,
form fields, modal pickers and grid/cell pickers — follows one resting-state rule:

- **At rest, show a compact trigger button/row with the CURRENT selected value**
  (or a concise placeholder when empty) and a picker/chevron affordance. **Never**
  a permanently visible search textbox at rest, and **never** a duplicate
  "Current value: …" line beside it. The trigger label is the user's view of the
  current selection.
- **Activating the trigger** (press/click/tap, or Enter/Space on keyboard)
  morphs/expands it **in place** into the focused search textbox — plus, where
  records are listed, the searchable suggestion/accordion/list panel.
- **Selecting** a value commits it and collapses back to the trigger showing the
  new selection. **Esc or outside/click-away** cancels and returns focus to the
  trigger.
- Use the shared kit primitives for this shape: `MorphActionField` /
  `MorphFieldShell`, `PickerField`, `SearchMenu` (house picker preference; the
  `expandable` trigger is the default). Never hand-build a second morph trigger.

Concrete examples: the Budget line modal's **Schedule Source** field is a compact
current-source button (or concise placeholder) that expands into the grouped
search overlay on activation — not a search box sitting in the form; **Location**,
**Catalogue** and other record pickers use the `SearchMenu`/`LocationSearchMenu`
expandable trigger; entity/value fields use `EntityDropdown`/`PickerField`
(modal `chip` face) with the same trigger → field → trigger motion.

**Only exceptions:** a dedicated search interface whose purpose *is* searching
(command palette, global search, a filter/search bar), or an inline edit overlay
already open for typing (the `@`/`=` formula input and tag-token entry). Those
are not pickers — a form, record, source, modal or grid picker never rests as an
open search input.

**Value pickers and selection (roadmap 322)** — ONE `PickerField` (kit) stores
every value; `EntityDropdown`, `AutocompleteDropdown`, `SelectDropdown` and
`GroupedSelect` are thin adapters (manual: `docs/PICKER-FIELD.md`). The
contract:

- **Checked ≠ highlighted.** A committed/ticked row keeps the selected wash; the
  pointer/arrow cursor is the neutral highlight. A hovered row is visual only —
  it never arms Enter.
- **Value fields commit on close** (blur / outside / Tab), one `onChange`, only
  when the value changed. Escape cancels the draft.
- **Menus that DO something** (bulk actions, e.g. "Add roles…") use
  `SearchMenu multiple` `mode: 'draft'`: a row toggles and the panel STAYS OPEN,
  the sticky footer hero commits the whole batch (one undo entry), Escape or a
  click-away drops the draft.
- **Trigger faces**: `inline` (cell), `chip` (form field), `wrap` (multi-line
  cell), `morph` (button → field). The closed display presets are `names`,
  `chips`, `count`; `formatDisplay`/`formatEditing`/`renderTrigger` cover the
  rest. Never hand-write a second trigger recipe.
- **Strict option lists** (INT/EXT, Day/Night) keep their full catalogue visible
  while typing and only move the highlight; Enter/Tab complete to the lit
  option.

**Cell dropdowns — ONE inline picker pattern (canonical).** Manager and Glide
dropdown-capable cells reuse the ONE existing inline picker: the shared
`EntityDropdown`/`PickerField` overlay, with the same behavior as Day Manager → Crew
→ Report to and Crew Role. Clicking the cell or its visible chevron lane opens the
single normal anchored dropdown/list; direct typing, Enter and Escape keep working.
**Never** wrap a `PickerField` in another panel/popover, and never build bespoke
dark cards, duplicate heading/panel chrome, an extra wrapper `PickerField`, or
custom fixed popovers around a cell dropdown. **Location Type** uses this same
shared single-select dropdown (pick an existing type or create a new one) — no
custom type popover. The **Location Address** cell is inline-editable text plus ONE
map-pin action that opens the shared Location Picker modal (address search, place,
map, pin and production name all happen in that modal); there is no
address-suggestions popover or chevron in the grid.

**EntityDropdown chip version** (`variant="chip"` — modal rows: Link Manager, Color Rules rows,
`days-status` pattern, DayEventsModal attachment rows + inline rule editor cast pickers,
ProductionDatesModal-adjacent modals). Trigger = dark chip — the shared **`DD_CHIP_TRIGGER_CLASS`**
(§Buttons "Chip button"): `bg-zinc-950 border border-zinc-700 rounded text-zinc-300 hover:bg-zinc-900
px-2.5 py-1.5 flex items-center gap-1.5` (+ `relative` for the absolute value overlay) + chevron
(`w-3 h-3 text-zinc-500 absolute right-2`) + value/placeholder overlay; committed value stays raw,
the overlay resolves cast as Glide-style (`1. FISHERMAN`, `—` fallback) via the `items` prop.
Opt-in `wrapValue` makes a long resolved list wrap onto multiple lines — the chip grows and the
editor becomes a textarea (`DD_CHIP_WRAP_EDITOR_PAD` keeps its caret on the span's glyphs;
Link Manager linked rows). **Every entity dropdown rendered inside a dark modal uses `variant="chip"`** — the dark trigger +
dark panel are the modal theme (the light default is for light cells/forms only). **Any other
dropdown/menu trigger inside a dark modal can adopt the same look by using `DD_CHIP_TRIGGER_CLASS`**
(e.g. the day-status DropdownMenu trigger in DayEventsModal, `CategoryDropdown` — its trigger IS the
constant, so category pickers everywhere already match the cast chips).
Clicking the chip prepares the text: single selects all (retype replaces), multi sets the caret at
the end (typing appends a segment). **Escape inside any open dropdown dismisses only the dropdown,
never the enclosing modal** (`useEscapeCapture` in `src/lib/dropdown.ts` — a mount-registered
document-capture interceptor; Radix dialogs close on Escape otherwise). The same capture contract
applies while editing a commit-on-blur field (`CommitInput` / `BudgetInput`): Escape cancels only
that field's draft and keeps the enclosing modal open.
Panel = dark surface: `bg-zinc-950/95 backdrop-blur-md border border-zinc-800 rounded-lg shadow-2xl
z-[10001] p-1 min-w-[200px]`, items `DD_ITEM_BASE_DARK_LIB` — **`px-4 py-3 text-sm` on coarse
(`IS_COARSE`), `px-3 py-2 text-xs` on desktop** (roadmap 77: the dark panel rows + chip trigger
scale like the kit menu + light panel so iPad tap targets are as big as every other dropdown;
`DD_CHIP_TRIGGER_CLASS` padding bumps on coarse too). **Single-highlight rule (all EntityDropdown
panels, both themes)**: rows keep their un-gated Tailwind `hover:` fills (they feed iOS
tap-to-hover), but `highlightedIndex` is the ONE active row
(`bg-zinc-700 text-white` for dark, `bg-zinc-100 text-zinc-900` / checked `bg-blue-100 text-blue-700`
for light), which pointer hover (`onMouseEnter` → `onItemHover`) and the keyboard arrows both write
(latest wins; leaving the list clears a pointer-driven highlight via `onHoverLeave`). Checked rows =
distinct from the highlight: dark `bg-zinc-800/40 text-zinc-100` + trailing `Check` glyph
(`DropdownPanel.tsx`), light `bg-blue-50 text-blue-700`. **Only a KEYBOARD-driven highlight
scrolls the active row into view** — pointer hover never moves the list (item 187; `EntityDropdown`
gates its `scrollIntoView` on `hoverRef`).

**Committed values as per-value chips — considered, declined (retired roadmap 50).** A tag-input
variant would render pills only in the CLOSED trigger: the value IS the input (caret-at-end append,
Backspace, Enter/Tab commit, Glide callbacks), so the text-editing model stays underneath. The kit
has no generic Chip primitive (`TokenChipView` is tied to the contenteditable token editor), and
multi-value chip triggers wrap/overflow single-line modal rows. Revisit only when a requirement
needs per-item affordances (per-chip × to remove one attachment/linked value without retyping, or
category-coloured chips — items 45/46's calendar event chips are the precedent); then build it as a
new `variant="tags"` (default untouched) on an experimental branch, Link Manager multi rows first.

**Single-highlight rule (kit menus AND context menus — the kit `DropdownMenu`/`DropdownSubmenu`/
`ContextMenu` share the panel's highlight model, item 64)**: the one lit row is `.ui-item-highlighted`
(kit `tokens.css`) — written by pointer hover AND the keyboard arrows (latest wins; `onPointerLeave`
clears a pointer-driven highlight); the CSS `.ui-item:hover` fill feeds iOS tap-to-hover but is
suppressed while a row is highlighted (`.ui-menu:has(.ui-item.ui-item-highlighted) .ui-item:hover:not(.ui-item-highlighted)` —
keyed on the kit class, NOT Radix's `[data-highlighted]`, which stays on the last pointer-hovered
item when the keyboard moves the highlight away). Checked rows stay distinct (dark =
Check glyph; light = blue bg). **Only keyboard-driven highlights run `scrollIntoView`** — pointer
hover never moves the list (kit `pointerDriven` gate, v0.1.85). **Menu key-lock (mini-modal)**: while a menu is open, the MENU keys
(arrows/Enter/Space/typeahead letters) are captured at the document and routed to the surface even
when focus sits on a stripboard canvas or the page body; events inside the menu pass through;
every other key (Cmd+Z, Esc, Tab…) is untouched. A submenu trigger row: Enter/ArrowRight opens the
sub (the keyboard-opened sub pre-lights its first item), ArrowLeft closes it and returns the
highlight to the trigger row. The menu machinery (highlight context, keys/lock/wheel handlers) is
kit-internal (`ui-kit/src/DropdownMenu.tsx`) — stable handlers created once per hook instance; the
composed-ref cleanup removes the ATTACHED closure (a per-render reassignment leaked the document
lock, and a leaked lock from a remounted menu kept its last activeRef forever — eating menu keys
app-wide).

`EntityDropdown` as a cell editor: **separate commit from exit** — `onChange` updates the value,
`onExit` leaves edit mode; never call both in one handler (editor unmounts and can't reopen).

**Board IDs in element pickers (roadmaps 305/321)**: pass the element's number as
`boardId` on the `EntityItem` (cast: its id). The PANEL always renders "N. NAME";
the closed chip/labels follow the per-user **IDs: Cast only / All elements** pref
(default Cast only — toggle in the Scene Sheet toolbar). Never hand-roll the
prefix in a `renderItem`; a custom renderer that shows only the name hides the
number, and `docs/REPORTS-DESIGNER.md` holds the report/call-sheet conventions
(separate Board ID column, always numbered).

**Auto-create** (`onCreateItem`): every commit diffs the value's segments against `items`
(comma-list in multi/select, whole string in single) and calls `onCreateItem` for gaps — the
shared "type a new element and it appears" flow (`addNewElement`, cast → naming modal). Wired in
the Link Manager, Color Rules, event modals and the rule editor; stripboard/Glide/Sheet create in
their own commit flow and omit the prop.

**Spreadsheet overlay editors** (`autoGrow`, EntityDropdown + AutocompleteDropdown): the inline
editor grows with its content (`field-sizing: content`, `width: auto`, `w-max` wrapper) instead of
filling the cell, capped at the remaining viewport space and Glide's 400px overlay max before
Glide can reposition the editor. The native input scrolls to the caret, so long
comma-lists (cast, breakdown categories) stay visible while typing. Skips the transparent-input +
truncate-span overlay and the hover/focus gray fill (those belong to in-cell editing, e.g. the
Schedule stripboard, not popout editors).

## Modal anatomy & rules

**Preview every surface**: the DEV-only Modals Studio (`#/lab/modals`, roadmap 374 — manual in
`docs/MODALS-STUDIO.md`) renders each registered modal/dialog live against the open project with
theme/width/text-scale controls; the unit scan fails when a modal file is unmapped. It also exposes
agent control/audit tools (`getLabSurfaces`, `showLabSurface`, `auditLabSurfaces`) and capability
search (type `dropdown`, `tabs`, …).

**Ambient controls**: `Button`, `Seg`, `Checkbox`, `Checklist`, `RadioList`, `TimeField`,
`DateField` and the dropdown adapters default their theme to the ambient modal/page mode. A modal
must never force `theme="dark"` on a control it renders; pass nothing and let the surface decide.

**Light modal surface**: the app overrides the kit's white body to `#f4f4f5` (shell `#fafafa`,
white inputs), soft-black text (`--ui-text-strong` zinc-900 / body zinc-700), darker muted/faint/
label tokens, and zinc-800 local solid buttons/pills. Status red/amber text is darkened inside light
modals. Findings and remaining component-family work: `docs/audits/2026-11-26-modal-light-theme.md`.

Structure (all in `src/components/Modal.tsx`):
- **Theme (roadmap 302)**: the shell reads kit tokens, never Tailwind zinc. `theme` picks the mode
  (`light | dark`; default = ambient `ThemeScope`, else dark), `accent` (`zinc | blue | emerald`)
  is project identity, and `surface="accent"` opts into the accent ladder: `accent-950` header (THE
  app-header colour, white title), NEUTRAL body, neutral footer. Every app modal uses
  `surface="accent"` (roadmap 333): the project colour is the painted INNER header card (accent-950,
  white title, 6px neutral gutter), the body/footer stay neutral, and a primary `Button` keeps the
  identity header step. The footer HERO is deliberately not that: it keeps the familiar bordered
  zinc `ModalFooterButton` recipe. Local resolves to zinc — the same near-black header, with the
  kit's inner-card geometry. Accent states inside follow the project colour; every outline stays neutral
  (`--ui-border` / `--ui-border-strong`). A nested accent-only `ThemeProvider`/`ThemeScope` is a
  manual Lego override. The app's `src/components/Modal.tsx` shim maps the open project
  (`projectModalThemeOf`); callers can override either prop. `ProjectDialogProvider` passes the same
  mapping to `DialogProvider`, so confirm/prompt/alert always match. `color-scheme` follows the mode.
- **Header**: `flex items-center justify-between px-5 py-2.5 border-b border-[var(--ui-modal-header-border)] bg-[var(--ui-modal-header-bg)]`, `cursor-grab`, **draggable** by pointer-capture; icon (`text-[var(--ui-modal-icon)]`) + title `text-xs font-bold text-[var(--ui-modal-title)] truncate` + optional Reset (`text-[var(--ui-modal-muted)] bg-[var(--ui-modal-control-bg)]`) + close X (`text-[var(--ui-modal-muted)] hover:text-[var(--ui-modal-title)]`).
- **Body**: `overflow-y-auto flex-1 bg-[var(--ui-modal-body-bg)] text-[var(--ui-modal-body-text)]`; content carries `p-6 space-y-5`.
- **Footer** (`ModalFooter`): `flex items-center justify-end gap-3 px-5 py-2 border-t border-[var(--ui-modal-border)] bg-[var(--ui-modal-header-base)]` (the NEUTRAL band, so an accent header stays the only tinted strip).
- **Footer buttons — one hero, rest ghost**: every modal footer has exactly ONE hero button — the
  primary action — and EVERY other button (Cancel, secondary actions, Import) is the ghost style.
  Use the kit's `ModalFooterButton` (`src/components/ModalFooterButton.tsx` re-export) — never
  hand-write footer classes. Variants: `hero` (default; the registered `solid` recipe
  `--ui-btn-solid-*` — mode zinc, project accent on an accent surface — e.g. "+ New Project" in the
  Project Manager), `ghost` (e.g. "Import"), `danger` (text+ghost destructive, left-aligned with
  `mr-auto` — Delete), and `danger-solid` (red confirm — Delete Selected). A body primary action
  uses `Button variant="solid"` so it matches the hero. `tone="accent"` forces the accent fill
  (`--ui-accent-solid`). Sizes (coarse-aware
  `px-6 py-2` / `px-7 py-2.5 text-sm`), icon spacing (`gap-2`) and disabled states are baked in. A
  single-button footer IS the hero (Close). No second hero; async heroes swap to a `Loader2` spin +
  `disabled`.
- **No manual resize** — the modal auto-fits its content (content-driven height changes animate,
  see Morph below); drag-to-move by the header is the only manual geometry control. Default
  width comes from the `width` prop (`max-w-* w-full`, else `max-w-xl`) clamped by
  `min(100%, 100vw - 64px)` + `max-height: 100vh - 64px`. **The prop takes a MAX-width class —
  never `w-[…]`**: the kit sets the width inline (the viewport clamp above), and inline width
  beats a `w-*` class, so a `w-[420px]` silently runs the modal edge-to-edge (the Text-styles
  modal bug, roadmap 205).

Behavior: Esc and outside-click = cancel (touch: overlay `onTouchEnd` closes unless a Radix menu is
open, `:165-169`); Enter = confirm — when nothing interactive is focused
(input/textarea/button/dropdown open), Enter clicks the footer's LAST button
(the app's footer convention: Cancel first, primary action last, danger first
with `mr-auto`); an explicit `data-modal-confirm` marker on a footer button
wins over the heuristic, and a disabled last button is a no-op. **Dialogs
(`flat` chrome) differ deliberately**: Enter ALWAYS triggers the primary
action (document-capture in the kit Dialog — Radix focuses the X close button
on open, which would otherwise make Enter cancel), while Esc/outside/X stay
cancel. Radix focus trap. Portaled overlays above the modal
(DurationKeypad) must set their own `pointer-events:auto` (`Modal.tsx:66-67`).

Stacking (modal spawns modal, e.g. Day Events → Rule Editor): the parent fades to **invisible**
(`opacity:0` + `pointer-events:none`, 180ms) while the child is open — only the top modal stays
visible. Pure structural CSS in `index.css`: `[data-modal-stack][data-state=open]:has(~ [data-modal-stack][data-state=open])`
(dialogs portal as siblings into the window body; any open modal with an open modal after it
fades). The modal overlay dims the background **ONE layer per window** (`.ui-modal-overlay`,
kit `tokens.css`) — stacked modals never stack darkenings: the sibling `:has(~ [data-modal-stack][data-state=open])`
selector zeroes the dim on every non-top modal, so exactly one dim layer exists (belonging to the
top modal); it fades 220ms WITH the close morph (`ui-modal-overlay-closing`) and stacked swaps are
instant. The ui-kit confirm/prompt/alert dialogs are Modal instances too (item 67 — flat chrome),
so they participate in the stack + dim machinery identically: a dialog over a modal dims once (its
own layer), the modal beneath fades. **Fade-recovery watchdog**: iOS Safari can leave a stacked
modal's composited layer stuck at `opacity:0` after its child unmounts (the reported "previous
modal invisible but still there" freeze) — the survivor's exit-morph watchdog pins it back inline
(`opacity:1`, which wins over the `:has` rule) once the fade window has passed, and the next
stack-open releases the override so future fades still work. **Radix pin (roadmap 71)**: stacked
modals also break on iPad when `react-dismissable-layer` <1.1.19 — 1.1.12 defers TOUCH
outside-dismissal to the click, so a touch-tap Cancel on the top modal left the stacked dialog's
body at `pointer-events:none` on close (day modal back, app locked; the playground's 1.1.19+ never
showed it). Keep `@radix-ui/react-dialog` ≥1.1.23 + `@radix-ui/react-dropdown-menu` ≥2.1.24, bumped
TOGETHER (a partial bump forks the shared dismissable layer and breaks menus inside modals).

**Viewport & keyboard** (roadmap 70): modals centre and clamp against the **visual viewport**
(`window.visualViewport.height`/`offsetTop`) — on iPad the software keyboard and Safari chrome live
there, not in `innerHeight`. Opening/closing the keyboard re-centres an un-dragged modal into the
visible area (dragged ones just re-clamp) via a `visualViewport` resize/scroll listener.

Morph: stacked modals **grow out of the modal beneath them** and the survivor **shrinks back from
the closing modal's box**; **standalone modals zoom in from 94% on open and zoom back out on
close** — a hand-rolled FLIP in `Modal.tsx` (no animation lib): measure both rects, pin the
content box onto the target box with a `translate+scale` transform (`transform-origin: 0 0`),
force a reflow, then double-rAF to identity with a 220ms `cubic-bezier(0.32,0.72,0,1)` transition.
The transform lives on the **content box itself** (a wrapper would crop inside its fixed
`overflow-hidden` box) and never touches `pointer-events`. Enter: the child finds its stack parent
among open `[data-modal-stack]` siblings (DOM order = stack order, so popout windows work
per-window automatically); no parent → zoom-in. Close: the Modal owns its dismissal paths (X, Esc,
outside-click, overlay touch) and intercepts them via `doClose` — plays the zoom-out, THEN calls
`onClose` (footer buttons that call `onClose` directly snap closed; stacked children skip the
self-zoom since the survivor's morph-back is the close effect). Exit-morph parent side: a
MutationObserver arms a per-frame poll that tracks the child's last box; when the child disappears
it plays the reverse map while the CSS fade restores it (the inline transition carries
`opacity 180ms` so the fade keeps running). Drag/resize are gated while a morph runs; an
animation token cancels stale rAF/timeouts on rapid open/close. **Content-driven size changes** (tab switches,
async loads — e.g. Project Manager Local↔Cloud) FLIP the box height: a ResizeObserver pins the
old height, transitions to the new px height, then releases to auto — user drag/resize stays
instant and mid-morph fires re-anchor afterwards. `prefers-reduced-motion` skips the animation —
but content growth still **re-clamps** the box's top/left to the visible viewport (a no-FLIP
ResizeObserver, kit ≥ v0.1.79), so a growing modal can't push its footer off-screen. Opt-out:
`localStorage lemon_schedule_modal_morph === '0'` — no code change needed to disable. **The same motion language covers every overlay** (roadmap 58): dropdown menus grow out
of their trigger's corner, submenus out of their entry edge, context menus out of the press point,
and EntityDropdown/Select/Autocomplete panels out of their trigger — the kit's shared
`overlayMorph.ts` (`useOverlayMorph`, exported via `@gabriel/ui-kit`) replicates the modal zoom
(reduce-motion + the same opt-out key gate it; app shims inject the key, kit stays key-agnostic).
**Close-flash rule**: closing styles are NEVER cleared while the overlay is still mounted (clearing
`opacity` repaints one full-opacity frame if the unmount render is deferred) — the box is pinned
`visibility: hidden` and styles are restored only after the node detaches (menus, `Modal.zoomOut`)
or on a pinned clone for unmount-driven closes (`cloneOnUnmount`, panels).

**Touch + keyboard inside modals** (roadmap 69/70/165): overlays are ALWAYS scrollable by touch —
react-remove-scroll (Radix Dialog) cancels `touchmove` on anything outside the dialog content, so
`useOverlayMorph` intercepts touchmoves at document capture (stop-propagation, the same trick as the
v0.1.52 wheel interceptor) and lets native finger scroll proceed. **One positioning engine** — kit
`useDropdownPosition` (`ui-kit/src/useDropdownPosition.ts`, re-exported at
`src/lib/useDropdownPosition.ts`) — owns every menu/panel: fixed + portaled to the current document
body, decisions against the **visual viewport** (the iOS keyboard shrinks/pans it and fires
resize/scroll there, never on `window`), top/left only (CSS `bottom` is layout-viewport-relative and
lands under the keyboard), content-height-aware flip (`bestFit` when neither side fits) and height
clamp on the chosen side (`maxMenuHeight` = per-menu ceiling). Re-measures on
scroll/resize/visualViewport/ResizeObserver. **MUST NOT hand-position a panel, add a second
positioner, or cap a panel's height with an `!important` class** (an `!important` cap beats the
engine's inline clamp — menus hung off-screen). On touch, `useKeyboardDismissOnScroll` mirrors
native `.onDrag`: dragging a surface the focused field does NOT live in dismisses the keyboard —
EXCEPT a drag that starts inside an editor-attached floating panel (`.click-outside-ignore`, the
portaled EntityDropdown/Autocomplete/ref list the field itself opened): scrolling the suggestion
list is part of the edit and must not blur (a blur commits + closes the dropdown; roadmap 206).

Width ladder (verified call sites): `max-w-sm` simple forms (`CustomOrderSortModal`) · `max-w-md`
single-form (`DayTypeModals.tsx:26`) · `max-w-lg` merge/violations (`ViolationModal`) · `max-w-xl`
Help & Shortcuts modal (`help/HelpShell.tsx`) · `max-w-2xl` color rules / travel-hold / import (`ImportDialog`) · `max-w-3xl`
links manager / print dialogs (`LinkManagerModal.tsx:200`, `PrintDialog.tsx:130`).

Touch bumps (`IS_COARSE`, kit `Modal.tsx`): header `px-6 py-3`, title `text-sm`, footer `px-6 py-3`.

**When NOT to use a modal** (NN/g modal-vs-nonmodal): noncritical info (use banner/tooltip/pill),
routine actions (no confirm at all), decisions needing info behind the modal (keep on page),
multi-step wizards (dedicate a page), anything not related to the current task.

## Confirmations & destructive patterns

- Copy must **restate the consequence with specifics**: "Delete scene 12 — The Drive In?" not
  "Are you sure?". Verbed buttons ("Delete", "Keep") over Yes/No.
- `danger: true` → red confirm button, ghost cancel; cascade flow: cancel = edit not applied,
  confirm = cascade with the casualty list in the message
  (`src/lib/useLinkedEditGuard.ts:57-61`).
- `suppressKey` → "Don't ask again (24 hours)" checkbox, stored in localStorage; reserve for
  frequent-but-serious (e.g. delete-from-trash), never for one-off confirms.
- **Undo-first rule**: if the action is reversible (undo history, Boneyard vs delete), prefer a
  lighter confirm or none. Confirming the same thing every time teaches users to click through it.
- **Commit-on-blur rule (roadmap 250/251)**: every editing surface commits when the edit
  FINISHES — blur / Enter / Tab / Escape / leaving the page — never per keystroke and with
  no Save button. The manager pages (`useRowBuffer`) and the Report Designer's text defer
  the store write while you type; dropdown/address-modal edits commit on the next tick
  (coalesced). Un-flushed text counts as dirty for the S3.5 peer-save check
  (`src/lib/inFlightEdits.ts`), so a peer's save raises "Changes available" instead of
  reloading over it. There is no unsaved-changes guard any more.

## Feedback taxonomy (severity → mechanism)

| Situation | Mechanism | Example |
|---|---|---|
| Continuous save/offline state | Header icons + hover tooltip | `SaveIndicator.tsx` (`Loader2` spin=saving, `Cloud`=synced, `WifiOff`=offline, `CloudOff` rose=fail, `HardDrive` rose=storage full, amber "!" dot on the `Cloud`=shared project's collaboration room unreachable — hover/click tooltip with the offline-queue count, roadmap 239) |
| Folder backup state | Color-coded pill in header + menu | `StorageStatus.tsx` (sky=saving, emerald=saved, rose=error) |
| Offline / auth / read-only | Full-width colored bar `px-4 py-1.5 text-xs` | `OfflineStatus.tsx:24-58` (green=restored, amber=auth, red=offline) |
| Unresolved shared-save conflict | Persistent amber bar below the header (`role=alert`) + project-scoped `SaveIndicator` warning (after offline/view-only precedence); both copies exportable, Refresh latest always visible, "Load latest…"/switching/closing/signing out require confirm | `OnlineConflictBanner.tsx` + `OnlineConflictGuardDialog.tsx` (roadmap 383) |
| Transient selection/buffer summary | Floating dark panel near cursor + amber pills | `ScheduleOverlays.tsx:92-105`, `ScheduleToolbar.tsx:105` |
| Action success | Inline `text-[10px] text-emerald-400` next to the action | `LinkManagerModal.tsx:302` |
| Severe error | Modal (rare) — see §When NOT to modal | `OfflineStatus.tsx:59-99` |
| Recoverable error | Inline near the source, red, with a remedy | form/input errors |
| Loading | `Loader2` + `animate-spin`, often with label swap ("Reconnecting…") | `SaveIndicator.tsx:88`, `OfflineStatus.tsx:52` |
| Empty state | Centered `text-zinc-500` + filled CTA button | `SceneSheet.tsx:260-272`; "Trash is empty" `App.tsx:923` |
| Reference info | `Tooltip`/`HoverTooltip` (hover-only; touch gets info inline instead) | `ViolationTooltip` |
| Overlay open/close | Trigger-anchored scale+fade morph (220ms modal easing, §Modal) — **feedback, not chrome**: no slides/overshoot/springs on functional menus; hover items keep `transition-colors` only; `active:transition-none` stays (instant touch) | kit `overlayMorph.ts`; `e2e/overlay-morph.spec.ts` |
| Docked inspector open/close | Fixed final width (Glide measures once); header sits outside the docked scroll body so tabs stay fixed; right-edge opacity + 18px translate in/out, 220ms `cubic-bezier(.32,.72,0,1)`, reversible leave→reopen; reduced-motion and `lemon_schedule_modal_morph === '0'` skip; narrow uses the modal morph and the kit Modal's one body scroller (sticky header, `fit="visible-if-needed"`, no nested max-height scroller) | `src/components/inspector/InspectorPresence.tsx` (one `useInspectorPresence` lifetime shared by dock, sheet reserve and rail); Budget Inspector (`InspectorSeg` fit fallback, compact Library icon) |

**There is no toast system and none should be invented** — pick a mechanism from the table.

### Presence pointers & the follow pill (roadmap 229 S3)

Collaborators' live pointers live in `PresenceOverlay.tsx` — a single
`fixed inset-0 z-30 pointer-events-none` layer; each pointer is a small glyph in
the person's deterministic `avatarColor` (white outline + `drop-shadow-md`) —
an arrow, a hand for touch input, a pen dot, or the modal-window icon while
that peer is frozen inside a modal (roadmaps 241/244) — with a rounded name
label (`rounded-full px-2 py-[3px] text-[10px] font-semibold
text-white`, same colour, `left-2.5 top-4`; flips `right-3` near the right edge).
Labels show the person's first name; anonymous guests show their full generated
name ("Anonymous Otter"). Clickable (`pointer-events-auto`) to follow.
Pointers GLIDE between positions via the overlay's rAF loop (exponential
approach, τ ≈ 110ms; `prefers-reduced-motion` snaps) and pop in via
`.presence-pointer-in` (`index.css`, `motion-reduce` disables). **NEVER put a CSS
`transition` on the positioning wrapper** — the ~12/s cursor feed restarted it
mid-flight and pointers stuttered (reported 2026-10-15). A peer inside any
menu/dropdown/context menu/modal shows animated dots on the tag (240) and their
pointer FREEZES there until it closes (244); a modal additionally renders the
window glyph, and a marker the local pointer has rested on for ~2s fades to 30%
until separation (244). They are hidden
when their anchor is off this client's viewport — never painted over unrelated
chrome (user decision 2026-10-12: hide, no edge chips) — and **a peer's pointer
only renders while you are on their EXACT place (same tab + sub-tab + sub-sub
mode) AND, on document pages, the same open document** (Sheet scene, report
design, ribbon design — roadmap 236). Anchors are semantic, never pixels:
rows/date cells/Day Manager sections, registered grid cells, and every authored
control (auto `ui:` keys from testid/aria-label/title/text; direct-hit only —
they are exempt from the ≤40px snap that keeps rows magnetic) — manual in
docs/PRESENCE.md, inspector
`window.__lemonSchedule.presenceAnchorAt(x, y)`. The **header
collaborator bubbles** (`UserPresenceCluster`, max 3 + a
`+N` menu) are follow TOGGLES — click a person to follow their view, click
again (or Esc / navigate) to stop; they carry the same deterministic colours
and an amber dot for guests. Avatar circles render DiceBear `initials` letters
on the person's identity colour (roadmap 231). At rest they form ONE tight overlapped stack
(`-space-x-2.5`); hovering or focusing the strip spreads them into full circles
(`hover:space-x-1 focus-within:space-x-1`, `transition-all duration-200
ease-out`, `motion-reduce:transition-none` — roadmap 245) so every person is
fully visible and easy to hit. The "Following X" pill
sits at the BOTTOM CENTER (`fixed left-1/2 -translate-x-1/2 z-40
bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px))`, rounded-full, white
text + a white pulsing dot) and is painted in the followed person's
`avatarColor` (matching their pointer); it must stay below the kit overlay
bands (menus `z-[200]`, modals `z-[10000]`) and exits on click/Esc/manual
navigation. Pointers are EPHEMERAL: 20s TTL plus presence leave, never persisted.

## Message copy rules

Plain language; no error codes/jargon; no blame ("invalid/incorrect" → "enter a time between…");
state the problem precisely AND the remedy; preserve user input on failure; keep it one line where
possible. Success/failure messages match the app's terse voice: "Applied: linked elements added to
N scenes" — not "Success! Your links have been applied".

**Help & Shortcuts modals**: each tab's own modal (internal Seg section tabs, card
sections, fixed key/description grid, one-idea rows, scoped Dictionary) follows
`docs/HELP-MODALS.md` — read it before adding or editing help content.

## Hover, tap & device model

- **Hover styles are un-gated** (`index.css @custom-variant hover`, kit `tokens.css` header): iOS
  Safari's native tap-to-hover — first tap applies `:hover` (sticky until the next tap) and defers
  the click to the second tap — only engages when the tapped element has a matching `:hover` rule.
  `(hover: hover)` is false on iPadOS even with cursor/pencil and `(any-hover: hover)` is false when
  no hovering pointer is attached — either gate kills the native behavior on touch.
- **`:active` is outside the gate** — instant touch feedback; add `active:transition-none` to avoid
  delay. No JS flash/pulse affordances: iOS sticky hover (tap → `:hover` until next tap) IS the tap
  feedback and doubles with anything extra.
- **Apple Pencil = touch**: `isTouchLike('pen')` (`src/lib/device.ts`); Safari doesn't synthesize
  clicks for pen in overlays (device.ts shim) and never fires `:active` for pen.
- **Touch sizing** via `IS_COARSE` (`src/lib/device.ts`): menu items `px-4 py-3 text-sm` (vs
  `px-3 py-2 text-xs`), toolbar buttons `h-10 px-3.5 text-sm`, modal header `px-6 py-3` — bump the
  same way, never guess a middle size.
- Long-press opens context menus with a progress ring (`.ui-longpress-ring`,
  `node_modules/@gabriel/ui-kit/dist/ui-kit.css:826`).
- Keyboard: `Esc` clears selection (`useScheduleKeyboard.ts:38-41`); cell editing navigates via
  Tab/Shift+Tab/↑↓ (`CellInput`).

## Accessibility requirements

Radix primitives supply focus traps, `role=menu/menuitem`, arrow/typeahead, Esc. App obligations:
`aria-label` on every icon-only button (`LinkManagerModal.tsx:252,262`), `aria-pressed` on toggles
(`SelectionModeButton.tsx:15-16`), decorative icons `aria-hidden`. Never communicate state by color
alone — pair red with icons/text (violation `Flag`, error icon + message). Keyboard parity: every
pointer action must have a keyboard path (documented in that tab's own Help & Shortcuts modal:
Schedule `HelpModal.tsx`, Calendar `calendar/CalendarHelpModal.tsx`, Budget `budget/BudgetHelpModal.tsx`
— internal section tabs + cards via `help/HelpShell.tsx`). New shortcuts/controls MUST be added to
the matching card (AGENTS.md rule).

**Platform obligations** (audit `docs/audits/2026-11-13-modern-web-guidance-ui.md`, all landed):

- **Enter handlers go through `isImeConfirm`** (`src/lib/keys.ts`): an IME candidate confirm must
  never commit/submit half-converted text — every custom keydown Enter path uses it.
- **Labels are programmatic**: `htmlFor`/`id` for native controls, `aria-label` where the design has
  no visible label (auth fields), `role="group" aria-labelledby` for custom field groups
  (`RuleEditorPanel` `FieldBox`, icon grids, colour rows). A bare `<label>` with no control is a bug.
- **Status lives in live regions**: transient banners and offers carry `role="status"
  aria-live="polite"` (the `RoomNote` pattern, e.g. `OfflineStatus`, the S3.5 reload offer);
  controls stay controls and get a visually hidden announcer when the state change is theirs.
  `assertive` only for destructive interruptions.
- **Tabs are places**: the active tab carries `aria-current="page"` (`CoarseTabButton`); a real
  tablist (`role=tab` + `aria-selected`) is only for panels (Day Manager category tabs).
  `App.tsx` keeps `document.title` and one visually hidden `h1` in step with the place.
- **Tables**: app-authored data tables carry `<th scope="col">` and an `sr-only` `<caption>`;
  layout tables (ribbon rows, print strips) stay plain.
- **Hit targets**: dense chrome keeps its visual size and grows the POINTER target with a
  pseudo-element (`.report-ct-btn`, `.report-ct-colgrip`, `.report-ct-rowtab`, `.row-action-hit`)
  — 24px fine / 28px coarse where the row allows; WCAG 2.5.8's non-intersection exception is the
  documented fallback inside the designer.
- **Native controls follow the theme**: `color-scheme` is root-light and per-scope via
  `[data-mode]` (kit `ThemeScope`) — never hardcode a scheme.
- **Motion & type**: `prefers-reduced-motion` slows spinners (3s; never stops them);
  `text-wrap: balance` on h1-h3/`.print-title`, `pretty` on `p`/`li` — never `*`, never
  table/ribbon cells.

## Anti-patterns (MUST NOT)

1. **Never write a second copy of a primitive** — kit first, then the app shim re-export; fix bugs
   in the kit, port back to in-app copies if not yet migrated (`UI-KIT.md`).
2. **No new toast system** — use the §Feedback taxonomy.
3. **No hardcoded ribbon-cell styling** — always `getRibbonCellBaseStyle` (`src/lib/ribbonUtils.ts`).
4. **No per-keystroke commits** — `CellInput` commits on blur; EntityDropdown commits on exit.
5. **Never gate hover styles behind `(hover: hover)` / `(any-hover: hover)`** — a non-matching gate
   kills iOS tap-to-hover (first tap = sticky `:hover` highlight/reveal, click on the second tap).
   Un-gated `hover:`/`:hover` is the rule; `.hover-reveal` needs a `.group:focus-within` path.
6. **No raw colors outside the zinc palette/tokens** — no brand colors, no saturated UI chrome;
   danger/success/amber semantics as in §Status colors.
7. **No mixing layers** — a light card inside a dark modal or vice versa is a bug.
8. **No black-on-black sections in dark modals** — section containers take a gray
   backdrop (`bg-zinc-800 border-zinc-700` on the `bg-zinc-900` body); same-as-body
   backgrounds bury the hierarchy (see §Two-layer surface model).
8. **No parallel dropdown/menu families** — extend `src/lib/dropdown.ts` classes or the kit;
   `rules/ElementPicker.tsx` `ElementDropdown`/`ElementPickerRow` are the shared picker rows
   (extend, never fork).
9. **No hardcoded z-index surprises** — overlay `9999`, modal content `10000`, menus `200`
   (10001 in modals), tooltips `99999`.
10. **Never scroll a menu/dropdown list after it is visible** — no `requestAnimationFrame`
    reveal, no `scrollIntoView` (it also scrolls the page/modal). A list that moves between
    mousedown and mouseup loses the click (the "click the item twice" bug). A picker that holds
    a value opens **already scrolled to it** via the kit's `useRevealRowOnOpen` (pre-paint
    reveal, frozen once the pointer engages); arrow/hover scrolling uses `revealRowInScroller`.

## Verification checklist

1. `npm run lint`
2. Visual pass on `npm run dev` (port 3000): the changed surface + a modal, a dropdown, touch-size
   emulation (devtools → iPad) — hover, active, Esc/outside-close, keyboard nav.
3. `npx playwright test` (or `npm run test:smart`) after any primitive/kit change; canaries
   (`seeded-smoke`, `debug-bridge`) cover modal/menu basics.

## Appendix — source index

- Modal: `src/components/Modal.tsx` · PageToolbar: `src/components/PageToolbar.tsx` ·
  EntityDropdown: `src/components/EntityDropdown.tsx` + `src/lib/dropdown.ts` ·
  dropdown panel: `src/components/DropdownPanel.tsx` · CellInput: `src/components/CellInput.tsx` ·
  ColorField: `src/components/ColorField.tsx` · tooltips: `src/components/{Tooltip,FloatingTooltip,HoverTooltip}.tsx`
- Kit shims: `src/components/{DropdownMenu,DropdownItem,DropdownDivider,DropdownSubmenu,ContextMenu,Dialog,Checkbox,Checklist,RadioList,FloatingChrome,EditorChrome}.tsx`
- Kit source + tokens: `node_modules/@gabriel/ui-kit/dist/index.js`, `dist/ui-kit.css`
- Global CSS: `src/index.css` · device model: `src/lib/device.ts`

External sources consulted (Aug 2026): Nielsen Norman Group — "10 Usability Heuristics"
(nngroup.com/articles/ten-usability-heuristics), "Confirmation Dialogs Can Prevent User Errors — If
Not Overused" (nngroup.com/articles/confirmation-dialog), "Error-Message Guidelines"
(nngroup.com/articles/error-message-guidelines), "Modal & Nonmodal Dialogs"
(nngroup.com/articles/modal-nonmodal-dialog).
