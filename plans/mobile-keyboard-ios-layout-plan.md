# Mobile editing and iOS layout — audit and implementation plan

17 Dec 2026 · `feature/361-wave3-pay` · released `@gabriel/ui-kit` 0.2.31.
Static evidence unless explicitly marked. Device steps below are repro recipes, not claims of reproduction.
`K` = `node_modules/@gabriel/ui-kit/dist/index.js` (line numbers specific to this release).

## Verdict

Keep the two-tab portrait phone and the full landscape app. Fix **what gets focus** first,
then **where the editor fits**. Keep default `resizes-visual` in production; trial `resizes-content`
separately. No new framework. Extend the kit’s existing visual viewport math, with the app
owning navigation, screen bleed and safe edges. Never trade away pinch zoom.

**Owner priority — focusing must never zoom the page.** Pinch zoom stays available; tapping a field
or opening a picker keeps `visualViewport.scale` at 1 with no shift. This is an acceptance rule,
not an `interactive-widget` effect. Enforce it at the real focused control before tuning fit: at
least 16px editable type on touch devices, across the kit, raw app fields, nested editors and
portaled Glide inputs. Raising only labels or display values does nothing.

**The circulating `<meta … interactive-widget=resizes-content>` demo is useful, not a one-line fix.**
It compares a page whose layout stays tall and gets panned with one whose layout shrinks around a
bottom-pinned chat composer. The equivalence only holds for a layout that follows that inner size.
Here the phone shell derives `--app-h` from screen dimensions, root paint stays at 100lvh, and mode/
modal/picker logic needs a stable visible bound. A sole tag would not fix picker focus zoom, invisible
Glide inputs, modal fit or safe-area placement. Trial it as above; it is not sufficient alone.

## Ranked findings

### High 1 — opening a list can also zoom, pan and start editing

On iPhone, open Schedule → Scene Sheet, put a multi-value entity near the bottom, tap it,
then type, drag results and dismiss. Repeat on iPad and compare a hardware keyboard.
`src/components/EntityDropdown.tsx:369–395` passes `defaultOpen || autoFocusProp` and a portal
to PickerField. K:13910–13953 runs SearchMenu as the results panel with its own open-on-focus
and autofocus **off**. K:13954–13970 wires the picker’s actual editor to both focus and click.
K:14085–14124 puts transparent text and a blue caret over a separate visible value; wrap uses
a textarea, chip size comes from 12/14px metrics, other variants can inherit the 13px shell
(`src/App.tsx:1368`). K:13628–13633 focuses and sets selection. A transparent input still counts.
Sub-16 CSS px editable text is a common iOS focus-zoom trigger (heuristic, especially iPhone);
keyboard reveal and browser focus pan can also happen without zoom. Measure scale separately.
Raising only the transparent input’s font misaligns caret and visible glyphs. Match both while
editing, including padding, line-height, wrapping and horizontal scroll, or show one real editor.

### High 2 — a meta-only change could switch the app mid-edit

In a content-resize trial, shrink a 390×844 portrait layout to 390×340 without rotating.
`src/lib/device.ts:10–15,40–57` uses viewport orientation and coarse pointer plus width ≤600
for portrait; either dimension ≤600 qualifies as phone. If layout media queries follow that
resize, portrait becomes landscape; a wide iPad can suddenly qualify as a phone too.
`src/App.tsx:331–357,1491,1668` changes available places and can navigate on portrait return.
Keyboard dismissal could thus change tabs or tear down an editor. Stabilize mode before trials.
`index.html:5` is parsed before `src/main.tsx:27–32` **replaces** the entire viewport string on
phones. A static key alone could change Android/tablet behavior yet disappear on intended phones.

### High 3 — screen paint is not usable keyboard space

Focus the last field in a long sheet with Safari bars expanded, then switch keyboards.
`src/index.css:13–55,88–104` allows phone bleed but caps root at 100lvh; `src/App.tsx:482–509`
listens even to visual resize yet chooses screen edge when 0 < screen − innerHeight ≤250,
else innerHeight. Neither necessarily equals visible height. A small keyboard can look like
browser chrome; rotating or crossing 250 can jump the shell. `src/App.tsx:1656` deliberately
omits portrait bottom padding. A scroller at its limit cannot lift the last row by scrolling more.
Keep the background bleed; give the foreground a bounded visible region or real trailing range.

### High 4 — focus rescue misses some pans and can fight others

`src/App.tsx:405–408`, `src/lib/useKeyboardEnsureVisible.ts:5–24,46–57,85–105`: focusin
queues 0/320ms checks plus visual resize, not visual scroll. At scale >1 it rightly stands
down (also after unwanted auto-zoom). When VV height ≈ innerHeight it also returns, even if
offsetTop is nonzero or both shrank. Otherwise it zeros document scrollTop, reads geometry,
then scrolls one ancestor by field bounds plus 12px. Neither sticky bars nor result rows count.
Repro: focus low, pan with keyboard open, switch directly to a tall notes field, then rotate.
Look for root snap, stale anchor, hidden caret or insufficient scroll range. Keep active-element
checks; separate exceptional document recovery from routine reveal. See sequencing below.

### High 5 — nested modal can outgrow the usable area

iPad: Calendar → day → Add Events → search near bottom → scroll → Cancel twice.
K:2945–2986 detects a >120px gap or same-width height drop, holds state for 600ms and
skips keyboard recenter on coarse. K:3027–3032 deliberately **removes** the 100dvh cap
while up. Natural height plus CSS centering can leave both close and footer unreachable;
moving a child field cannot repair that. Keep the stable coarse frame when it fits; constrain
the active body and actions when it doesn't. Test a dragged modal and a stacked confirm too.
K:3040–3054 uses Radix Portal and fixed inset overlay with touch-end dismissal.
`src/index.css:115–154` raises menus to 10001 above 9999, clears certain dims and disables
faded parents. Transparency isn't a scroll lock; higher z cannot escape a lower stacking context.
Keep the full backdrop independent of the fitted card, one active focus scope and Radix lock.

### Medium 6 — placement mostly exists; tiny bounds and stale anchors remain

Open a grouped list low in landscape, switch to emoji mid-morph, then scroll its parent.
K:451–478,490–548 reads VV **including offsets**, subtracts all four kit insets, uses fixed
Floating UI flip/shift/size with 8px padding, 4px gap and default 32px floor; observes anchor,
panel/content, external scroll, VV scroll/resize and window resize. Already shared: DropdownMenu
K:1541,1719 and SearchMenu K:12377–12395. Floor can exceed remaining space; nominal max-height
is written before available height, then async coordinates arrive. Look for oscillation, stale
placements or a list with no selectable row. K:12660–12670 temporarily freezes an expandable
anchor; K:353–373 morphs transforms/clones. Invalidate stale frames when geometry changes.
K:13231–13251,13369 uses `.click-outside-ignore`, explicit portal → contextual host → body.
Never move fixed coordinates under a transformed/clipped ancestor without coordinate conversion.

### Medium 7 — Glide bypasses a trigger-only fix

Landscape phone or iPad: activate last visible Breakdown grid entity, type a seed, select,
Tab away; repeat with Escape and a grid scroll. `src/lib/glideEditor.tsx:262,585,669–673,725`
captures session and portal, passes `defaultOpen autoFocus`, selection and exit handlers.
`index.html:58` has a fixed #portal at 9999. The portaled field need not have the cell's
scroller as ancestor. Reveal the cell through the grid owner, remeasure its live bounds,
then fit one editor. Preserve initialQuery, select-all, draft, Tab movement and one exit.
Also exercise plain auto-focused time/text paths (`glideEditor.tsx:464–471`).

### Medium 8 — small editable type extends beyond entity fields

Compare Sheet Set, Location, Cast and Notes (`src/components/SceneSheetFields.tsx:45,61–63,
74,91–96`) and Sheet number (`src/components/SceneSheet.tsx:442,521`). Table/textarea text-xs
is normally 12px. K:3170–3172 `inputCls('sm')` = coarse text-sm (normally 14), fine text-xs;
SearchMenu K:12339,12675,12925–12977 and morph input paths K:12080–12091,14049–14053 use it.
Inspect the *focused node* including nested record edit, native select, textarea, date/time,
contenteditable and portal contexts. Don't count 10px badges (`EntityDropdown.tsx:335–338`)
or 10/11px labels as editors. Check computed size, actual inherited font and transforms.

### Medium 9 — island coverage is partial, not absent

Cold launch upright, rotate both ways with a menu open, return via Home Screen. The shell
already has `pt-safe` (`App.tsx:1368`); `AppHeader.tsx:232–234,414` is sticky with edge hooks.
`src/lib/device.ts:78–98` maps 90→left, 270→right, portrait/unknown→null. `src/index.css:97–104`
only pads marked descendants on that side. Body portals don't inherit `data-island`; kit menus
instead read `dist/ui-kit.css:852–855` (`--ui-safe-area-*`). Both sides can report padding.
Inspect `PageToolbar.tsx:193`, `ScheduleTab.tsx:1550`, `BoneyardPanel.tsx:67` for repeated
edge charges, and `SceneSheet.tsx:568–576` for sticky controls outside marked rails.
`KeyboardToggleButton.tsx:40` and `PresenceOverlay.tsx:333` use safe bottom but not keyboard
height; `SelectionModeButton.tsx:22` uses bottom 80. `ShareLinkGate.tsx:124` and
`reports/ReportOutputFeedback.tsx:50` pin feedback to fixed gaps. Check off-screen actions.

### Low 10 — guardrails are easy to misread

`src/lib/useBlockPagePan.ts:23–35` gates non-scroller touchmove; `src/index.css:58–68`
contains vertical chains. `useKeyboardDismissOnScroll.ts:20–55` exempts editor panels and
the scroller containing focus, otherwise blurs on vertical movement. Try pinching over a
different pane: exclude multi-touch throughout dismissal, not just pan blocking. Preserve
selection, native scrolling and drag handles. No global touch-action:none or new body lock.
`src/lib/chromeAudit.ts:156–168` checks spacing, not physical occlusion. Verify edges separately.

## Platform decision and evidence

- [Apple 27.3 HTML, 184654901](https://developer.apple.com/documentation/safari-release-notes/safari-27_3-release-notes#HTML)
  and [WebKit, Dec 14](https://webkit.org/blog/18661/webkit-features-for-safari-27-3/) establish
  shipped support. `resizes-visual` (default) leaves layout stable, shrinks the visual viewport.
  `resizes-content` intends both to shrink, including viewport units and bottom-fixed UI.
  It won't automatically shrink a screen-pixel shell or prevent focus zoom. `overlays-content`
  leaves both unchanged: incompatible with VV-based rescue absent independent occlusion data.
- [259770 comments 8–13](https://bugs.webkit.org/show_bug.cgi?id=259770#c8) distinguish 27.2
  from beta and report hidden input. [332686](https://bugs.webkit.org/show_bug.cgi?id=332686)
  beta 2, iPhone 14 Pro Max: tab innerHeight=VV=328 but offsetTop=98, scrollHeight=426;
  installed case jumped on entry. These are external reports, not proof on shipping 27.3.
- Treat ResizeObserver loop warnings as a test signal, not an established Safari defect here.
  No confirmed causal link in those reports. K:498–547,2897–2924,12543–12549 are places to trace
  observer deliveries, max-height writes and repeated frames; do not suppress window errors.

| Environment | Policy / principal risk |
|---|---|
| Safari 26.x–27.2 | Ignores key. Keep VV, root clip, paint workaround and scroll fallback. |
| Safari 27.3+ tab | Default visual; compare content on release hardware, including compact URL bar. |
| Installed iOS/iPadOS | Same policy; independently verify launch insets, focus pan and resume. |
| [Chrome Android 108+](https://developer.chrome.com/blog/viewport-resize-behavior/) | Visual default; content trial affects it too. Check Gboard, Back and layout media queries. |
| Older Android / embedded / no VV | Accept observed layout shrink; use inner bounds, native reveal and scrollable body. |
| iPad floating/split keyboard | May cover without resizing either box. No reliable keyboard rectangle; keep drag/scroll and dismissal reachable. |
| Hardware keyboard / desktop | Focus alone proves no occlusion. No artificial gap or forced sheet; retain shortcuts. |

**Meta experiment:** leave production tag as-is. Use two static entry builds, same single tag,
`width=device-width, initial-scale=1.0` with optional `, interactive-widget=resizes-content`.
Have main append only the missing `viewport-fit=cover` on boot-qualified phones, preserving
all base directives. Check initial HTML and final DOM. Don't use a second tag, focus-time
rewrites, UA gates, CSS.supports or meta reflection as a support test. Boot JS can update
the parsed tag before React, not guarantee first parse. Keep policy fixed through a session.
Observe actual layout and VV deltas for diagnostics; never infer permanent capability from
one keyboard. Rollback = default entry. Promote only for measured improvement on both engines.

## Minimal shared contract

### 1. Kit owns geometry; app owns policy

Extend `visualViewportBox` (K:451–454,15241) and `useDropdownPosition`, no second engine.
Proposed interfaces, not new global React state:

```ts
type Frame = { visual: Rect; layout: Rect; safe: Insets; usable: Rect; scale: number }
readFrame(win: Window): Frame
observeFrame(win: Window, apply: (frame: Frame) => void): () => void
// app: useAppViewport() subscribes once, publishes CSS, coordinates focus and stable mode
// kit: Modal fit="visible-if-needed"; PickerField touchOpen="browse" | "edit"
```

- One subscription per ownerWindow shared across consumers. Use layout CSS pixels like
  getBoundingClientRect; VV offsetLeft/Top + width/height, no page scroll addition or scale
  multiplication. Read root kit inset tokens once per batch. Start with kit's conservative
  inset box. Where an edge is already occluded, intersect visible and safe layout boundaries
  rather than adding the home inset above the keyboard. Validate Safari offsets before relaxing.
- Publish changed `--vv-x/y/w/h` and `--usable-x/y/w/h` in px on documentElement for body
  portals too; fallback 0 offsets, 100dvw/dvh then 100% where unsupported. Use usable top and
  height together for fixed surfaces; convert to local bounds for flow. Don't resize html with VV.
- Coalesce VV resize/scroll, window resize, orientation, pageshow and focus transitions in rAF.
  Read → compare rounded geometry → write once. ResizeObservers invalidate only; avoid resetting
  maxHeight on each measurement; discard stale async placements by revision. Cleanup on last exit.
  Recheck after rotation settles and on late inset changes (observe an env-sized probe if needed).
- At zoom >1, suspend automatic root reset, reveal, recenter and keyboard-driven mode changes;
  let users pan. Reconcile at baseline. No user-scalable=no, maximum-scale cap, transform
  miniaturization or text-size suppression. Don't assume a keyboard height from screen dimensions.

### 2. Preserve navigation and protect the island

- Preserve `App.tsx:156–180,249,347–357,449–451` portrait slot, Schedule-first and supported
  places; `AppHeader.tsx:175–182` Schedule + Sheet, `schedule/ScheduleToolbar.tsx:347–350`
  View/version only, `BreakdownTab.tsx:66–75`, `SceneSheet.tsx:70,531–535` compact Sheet.
  On real landscape rotation restore all tabs, stay on supported place, return via existing go().
- Separate boot cover eligibility from responsive compact chrome. Save the last unobstructed
  width/orientation/mode before editing. Ignore height-only mode flips during editing and
  dismissal; honor confirmed screen rotation or sustained window-width change, reconcile on
  settle. Don't overwrite baseline on focus transfer. Use angle changes as evidence, not
  a universal iPad orientation oracle. Don't remount for keyboard changes. Resolve pending
  editor exactly once through normal exit before a real route change removes it.
- Keep iPad/desktop 100% chain, phone `data-phone-device` root clip at 100lvh and `--app-h`
  for paint initially. In content trial size interactive flex column to measured available
  layout, bypass screen-edge compensation while reduced. Never subtract a keyboard twice.
  Revisit iOS 26 workaround only after expanded/collapsed bars and bleed pass without it.
- Portrait: paint header color full width behind status area; **one** safe top before the
  entire interactive row. Center title, status notices and close targets below that line.
  Keep normal rail spacing at zero inset. No standardized Island width or live activity
  shape: never guess a center cutout or fit buttons in its shoulders. No extra top on Sheet
  inside shell. Independent fixed strips, dialogs and toasts consume usable bounds once.
- Landscape: keep one-sided decorative bleed. For critical controls use both reported safe
  edges when angle unknown; validate opposite side before reclaiming it. A shared app CSS
  `edge-rail` uses max(normal gap, relevant inset) on the outermost owner, not nested sums.
  Preserve `useStatusBarTheme.ts:39–55` meta + nonphone sampled background, boot stamp
  `index.html:42`, `ProjectManagerBoot.tsx:48`; tint does not protect hit targets.

### 3. Editing and surfaces

- Kit first: `max(16px, 1rem)` minimum before editable focus on touch-capable devices,
  including iPad with pointer. Respect larger author type. Apply to inputCls, actual picker
  input/textarea and mirror, SearchMenu, record editors and morph slots. Keep compact display
  type at rest via a real trigger. App covers raw controls. Verify line boxes and caret contrast.
- Recommend touch tap on value/chevron opens **browse**, no editable autofocus. Explicit
  Search/Edit focuses synchronously in that gesture (`preventScroll` where possible); no
  delayed focus after animation. Direct typing, keyboard activation and free-text intent go
  straight to edit. Separate `open` from `focusEditor`; pass activation intent through Glide.
  Preserve accessible name, expanded/controls, active option and return focus to trigger,
  not another editor. Honor composition; search/text keyboard for names and mixed IDs,
  numeric only for digits, enterKeyHint matching actual action. Keep Sheet number numeric/go.
- Fit panel above/below after anchor reveal. If neither side fits search + at least one
  actionable row, use the **same** picker in a bounded sheet with internal list scroll,
  existing selection/commit semantics and accessible close. Choose before focus where possible;
  preserve editor DOM, selection and composition across resize. Suppress stale morph on rotation.
- Modal/sheet: retain position when it fits, else cap to usable height minus gaps; flex
  header, `min-height:0; overflow:auto` body, reachable footer. If header+footer alone can't
  fit, let whole card scroll. Keep overlay full screen and panel in active lock's allowed host.
  Don't add a second focus trap. Background and ghost taps must not dismiss the next level.
- After fitting, reveal only active caret/field inside actual scroller minus sticky bars.
  Give last row real trailing space for residual overlap; scroll-padding alone adds no range.
  Recheck once after scroll; reposition panel from live anchor. Only correct proven unwanted
  root displacement at baseline, then remeasure next frame. Don't chase manual scroll.
  On blur wait a frame for focus transfer and final geometry before releasing constraints.

## Rollout and verification

1. Record baseline traces; land kit typography then app raw controls. Check zoom before changing
   focus behavior. Trial browse-first in Sheet, then nested modal and Glide. Release kit normally.
2. Share frame math, migrate placement and modal fit, then app reveal, safe rails and notices.
   Stabilize mode; compare default vs content last. Keep each change independently reversible.
3. Device passes: Island, notch and SE/zero-inset phones upright and both landscapes; iPad
   full, Split View and resized windows; Safari 26.x and shipping 27.3, tab and installed;
   Android Chrome plus desktop regression. Repeat with hardware keyboard, trackpad and touch.
4. Record before tap, focus, animation, settled, blur and rotation: active node/computed font,
   scale, VV offsets/size, inner/client/scroll heights, root scroll, mode, insets, field/panel
   bounds, observer errors and commits. Compare with a screen recording, especially URL bar.
5. Run findings 1–9 with long lists, last row, multi-select, nested edit, fast field transfer,
   emoji/IME candidates, floating keyboard, selection handles, larger text, pinch/pan and resume.
   Rotate during typing and dismiss via Done/Back/outside. Verify no surprise zoom, lost draft,
   duplicate commit, stuck lock, unreachable action, clipped caret, persistent gap or frame drift.
6. Future automation: extend `e2e/ipad-touch-scroll.spec.ts:15–39,73–151,224` mock with offsets,
   scroll-only pan, equal shrinking heights and zoom. Preserve no-jump when fitting; explicitly
   reconcile the old absolute centering expectation at 119–148 for oversized cards. Check
   `docs/KNOWN-TEST-FAILURES.md:97–114,382–393` modal history and stale Add Events locator first.
7. Reuse `e2e/dropdown-positioning.spec.ts:11,44`, `iphone-touch.spec.ts:31,121` and
   `ipad-modal-drag-menu.spec.ts:64,84`; map frame changes in `src/lib/smartTestSelection.ts:83–97`
   and run dedicated mobile profiles. Unit-test mode stability and bounds; automate silent
   draft/exit regressions. `docs/TESTING.md:81`: visual checks manual. Desktop WebKit cannot
   certify iOS focus zoom, OS keyboard, hit testing under glass or installed insets.

**History / docs follow-up:** archive lines 248,252–254,269; commits 84bafe43 (265),
6ed4f2ff (267), 3c59aa36 (271), 58b0a8cf and f01dea23 (272/273). Update
`docs/UI-PRIMITIVES.md:180–216,275–310` and `docs/DESIGN-LANGUAGE.md:88–113` at implementation.
Correct `.opencode/skills/apple-web-app/references/layout-and-touch.md:41` and
`ios-26-notes.md:73–74` (259770 fixed; retain historical fallback); cross-link
`overlays-and-keyboard.md:107–111` and `conformance-checklist.md:44–47` with dual-mode checks.

**Owner choices:** approve browse-first vs immediate typing for touch; decide whether narrow
iPad windows should use compact navigation independent of cover; require release-device
evidence before changing the default meta. No app changes or runtime tests in this audit.
