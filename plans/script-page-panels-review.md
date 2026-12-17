# Script page and opening panels — review and fix plan

## Verdict

**Fix how both readers detect a selection first.** The owner sees highlighted words but no category menu.
The app can miss that selection entirely, before menu placement, search focus or tag creation runs.
There is a second, independent problem on desktop: the selection reader uses the opener window in pop-outs.

Evidence: static trace on `feature/361-wave3-pay`, released kit 0.2.31. No rendered or device observations.
“Confirmed” below means a code path or missing contract; device outcomes are repro instructions or hypotheses.
Paths below use `C = src/components`, `S = src/components/script`, `L = src/lib`,
`K = node_modules/@gabriel/ui-kit/dist/index.js`. Line numbers refer to this checkout.

### High 1 — native selection can finish without notifying either reader (confirmed gap; owner symptom)

1. Use an editable project with a retained script and a scene matching the live breakdown.
2. iPad or landscape phone: Breakdown → Script, Cut off. Also repeat in Glide with the script pane open.
3. Portrait iPhone: Sheet → Show script pane. Use a scene with untagged action text.
4. Long-press a word, adjust a handle to include a second word **within the same paragraph**, release and wait.
   Repeat without dragging, then select a wrapped phrase. Compare desktop mouse drag over the same text.
5. Expected: one category chooser for the final words; choosing Props attaches those words once.
   Reported: native highlight, no editor. A selection spanning two blocks is a different case.

`C/ScriptView.tsx:627–639` and `S/SceneScriptPane.tsx:120–135` bind only mouseup and keyup.
`S/ScriptTagging.tsx:172–211` reads once in a zero-delay timer. No qualifying event means no read.
Even a compatibility mouse event can precede the final range; a collapsed read exits and nothing retries.
Neither host listens for later native handle changes. Normal mode explicitly enables text selection.
An already visible native highlight argues against starting with CSS, z-index or disabling the iOS callout.

Minimal fix: give the shared hook the active reader root and enabled state. Listen to its document’s
`selectionchange`, coalesce changes until stable, and treat pointer/key release as hints, never prerequisites.
Preserve native long-press, handles, copy and scrolling. Do not open on pointerdown or just add `touchend`.
See Phase 1 for ownership, cancellation and preventing restoration from reopening the chooser.

### Reachability matters

`L/appNav.ts:89–92`, `src/App.tsx:331,350–357,451,1491` and `C/BreakdownTab.tsx:66–75,114`:
portrait phone supports Schedule and Sheet only. Rotation can navigate away; a Script hash is not a valid
portrait test. Full Script, its sidebar, Find, View and Cut tools require a supported wider place.
`C/SceneSheet.tsx:70,527–542,621–625` exposes the pane toggle even on phone. Closed is a fallback,
not a prohibition: stored Sheet preference wins. Glide defaults closed and uses the same component
(`C/BreakdownTabGlide.tsx:454,1893–1894,2051–2055`; `S/SceneScriptPane.tsx:37–45`).

### High 2 — wrong selection document and unscoped cleanup (confirmed)

Desktop: pop out Script, leave a selection in the main window, then select different words in the child.
Expect the child’s words and menu there, without touching the opener. `C/PopoutWindow.tsx:74–82,110`
portals children into another document; `S/ScriptTagging.tsx:21–49,172–185,217–241` uses global
`window.getSelection()`, `document`, and opener-realm `instanceof HTMLElement`. It can read nothing
or resolve an unrelated script block; neither endpoint is checked against the initiating reader.
The null-menu effect also clears **all** ranges on mount, even for a closed pane (hook at
`S/SceneScriptPane.tsx:75`, early return at 97). This can erase an unrelated selection.

Use root.ownerDocument/defaultView for selection, walkers, listeners, scheduling and geometry.
Use nodeType or owner-realm checks. Require both endpoints in this visible root. Only clear a range
still owned by this session on explicit dismissal/commit; never clear globally on mount.
Pop-outs are intentionally unavailable on coarse devices (`src/App.tsx:608,628,635,645`).

### High 3 — element boundaries can resolve the wrong words (confirmed algorithm; native frequency unknown)

Repro in a browser probe: set a range from a text node to just after the first child of a block with
several styled spans, using the parent element and child index as the end. Compare highlight to target.
`S/ScriptTagging.tsx:27–49,188–195` walks text nodes only. An element endpoint never matches;
the fallback is the full text length. The end can include the suffix; a start can collapse the range.
`S/ScriptSceneScript.tsx:135–158,192–228,253–265` nests runs, marks, annotations and heading labels.
This is a wrong-tag risk, independent of whether Safari generates that endpoint in the reported gesture.

Resolve both DOM boundary types, e.g. count text in a block-prefix range excluding number labels.
Reject unsupported boundaries rather than guessing. Keep model string offsets, trim only outer whitespace,
verify against the retained block before writing, and preserve the one-block constraint across dual columns.

### Medium 1 — focus, selection and scroll compete (confirmed mechanisms; Safari impact suspected)

Select low on a wrapped line, type into category search, move a handle, then scroll the reader.
Expect a visible chooser, intact target and editable search. `S/ScriptTagging.tsx:200–209,214–241`
saves a live cloned range and a single union-rect left/bottom point; it removes/re-adds the range
immediately, on every document focusin, next frame and after 60 ms. A clone is not an immutable text snapshot.
`K:1575–1585,1769–1779` focuses the internal search input when ready. Focus can pan the viewport,
change selection or raise the keyboard; none is proven to occur on this device. Restoration itself
can produce selectionchange events. `C/ScriptView.tsx:460–469` closes on reader scroll, including
programmatic scroll; visual viewport movement alone is not necessarily a reader scroll.

Preserve the semantic target independently. On touch offer search without forcing input focus;
keep desktop type-to-filter. Replace repeated restoration with guarded, owned highlight handling.
Separate user scroll from keyboard repositioning. See Phase 2 before changing the kit.

### Medium 2 — portable pane can outgrow its host and retain a stale target (confirmed layout/state risks)

Open Sheet’s pane at 390 CSS px, then after resizing wide on desktop. Expect readable text and a way back.
`S/SceneScriptPane.tsx:21–22,40–45,97–113` renders a nonshrinking 440px default or shared stored width
without a host clamp. Right safe inset does not shrink that width. Check actual clipping on device.
At narrow widths use one full-width reading surface with a visible “Back to Sheet” action; otherwise
clamp to measured available space without overwriting the preferred desktop width.

Scroll inside the pane with a tag open, change scenes via follow or host, then hide/reopen.
`S/SceneScriptPane.tsx:75–97,120–140` resets scroll on scene number only; there is no corresponding
menu/hover reset or body scroll handler. Returning null keeps hook state alive. Outside dismissal may
mask this on ordinary clicks. Cancel pending work and clear overlays on hide, scene/document change,
resize start and reader scroll; restore toggle focus on keyboard close. Validate the scene again at commit.

### Medium 3 — annotation buttons lack keyboard activation and touch context (confirmed)

Tab to an underlined word; press Enter or Space. `S/ScriptSceneScript.tsx:149–158` gives spans
button semantics and tab stops but only click and mouse enter/leave handlers. A normal tap can synthesize
click; a universal tap failure is **not** established. Hover alone exposes the element name, “Maybe”
and divergent wording (`S/ScriptTagging.tsx:300–334`). Styling runs can split one tag into several stops.

Provide Enter/Space activation once per logical annotation, visible focus, name/category/status and
focus return. Anchor keyboard/assistive clicks to the element rect, not `(0,0)` (`S/ScriptTagging.tsx:243–259`).
Show the same context in the chooser on touch; no dependence on hover. Keep text selectable; avoid
double activation from pointerup plus compatibility click. Suppress the click ending an actual text drag.
When locked, expose readable information rather than a dead edit button.

### Medium 4 — Cut and tag gestures overlap (confirmed wiring; touch click loss suspected)

With tags visible, enable Cut and click a tagged word near a boundary. `C/ScriptView.tsx:629–639,685–695`
disables selection handlers but still passes annotation callbacks. The span stops click propagation
(`S/ScriptSceneScript.tsx:155`), so the razor can lose the click and tagging can open instead.
Disable tag actions, hover and pending selection work throughout Cut, not just text selection.

On iPad tap Cancel, Cut and options separately. `C/ScriptView.tsx:712–742` captures every pointer
on the bar parent, including presses on buttons. Check for retargeted clicks and accidental movement.
Limit capture and touch-none to a named grip; handle cancel/lost capture. Offer previous/next boundary
and announce the snippet. At `:209–226,236–245` initialization can return without a bar if the central
scene has no boundary. Find a nearby valid break or show an explicit exit. Keep Escape and undo.

### Medium 5 — Update review captures unrelated shortcuts (confirmed handler)

With a pending review entry, try Cmd/Ctrl+A or Cmd/Ctrl+L on hardware keyboard if delivered to the page.
`C/ScriptUpdateModal.tsx:424–451` captures letters globally without rejecting modifiers or editable
targets; A takes a change and L accepts remaining decisions. This is not proof of a saved update.
Scope to topmost review, ignore composition, editable descendants and modified keys except explicit
Apply. Escape intentionally **keeps and advances** during review; show “Esc: Keep” and visible Cancel,
and let a nested picker consume Escape first. Do not silently change the existing workflow.

### Low — unclear scope, hidden actions and resize affordances (confirmed)

- Tap an existing tag → “Remove” (`S/ScriptTagMenu.tsx:95–100`). It detaches the element from the
  scene and removes all its stored occurrences, not just this underline (`L/scriptTagging.ts:384–406`).
  Say “Remove from scene”; explain why a suggestion may reappear. No destructive action for suggestions.
- Touch the scene’s upper right. Schedule/Sheet links are absolutely positioned and opacity-hidden
  until hover/focus/active (`C/ScriptView.tsx:671–684`, `src/index.css:281–288`). Opacity alone leaves
  hit targets. Reserve a visible coarse action outside text, without shifting layout on first contact.
- Try resizing with keys. `C/SidebarNav.tsx:278–283` and `S/SceneScriptPane.tsx:107–113` provide
  pointer-only separators. Add focus, arrow adjustments and value bounds to the shared pattern; enlarge
  coarse hit areas within the gutter. `L/usePaneResize.ts:23–37` mixes the selected document and global
  body touchAction; use the same owner and restore on cancellation/unmount.

## Reader and panel design — what to keep and what to check

**Keep one reader and writer.** `L/script/index.ts:22–41,65–82` retains blocks/runs and resolves scene
numbers. `S/ScriptSceneScript.tsx:271–334` feeds the same memoized screenplay to all three hosts.
`S/ScriptTagging.tsx:110–170,195–209,266–287` preserves scene slices and prefers exact stored,
then attached, then suggested spans. `L/scriptAnnotations.ts:31–66` handles segmentation.
Keep the searchable built-in/custom list, current check and suggested highlight (`S/ScriptTagMenu.tsx:44–94`).
Do not rewrite the screenplay or fork tagging for mobile. Reuse `L/scriptTagging.ts:290–380,415–530`
and `L/newCastNaming.tsx:97–162`: new cast goes through naming, persists Board IDs, Cancel rolls back.
Use retained FDX/Fountain, not CSV (`docs/IMPORT-EXPORT.md:72–87,107–147`).

**Scenes vs Find.** Sidebar searches records and jumps; Find searches screenplay text. Keep both.
`C/SidebarNav.tsx:123–174,209–210` offers rail collapse, current row, 70% clamp and a 288–380px
results request. `C/ScriptView.tsx:612–625` uses inline SearchMenu, open-on-focus off, not drawer mode.
Keep query clear on picker close; restore focus to the rail toggle after collapse. Check soft keyboard
and long headings at split-screen width. Prefer rail-first when space is tight, retaining saved width.
Find’s 260px expansion, active count and stepper compete with Script, View and Cut on narrow toolbars
(`C/ScriptView.tsx:503–589`). Give Find the row while expanded. Steps count matching scenes, not every
occurrence (`:298–335`); label the result “Scene 2 of 5” for assistive tech. Test rapid typing then Next.
View’s tag visibility changes rendering, not selection eligibility (`:691–694`); make that distinction clear.

**Reading geometry.** Preserve scroll memory, active-scene walk, sidebar reveal and chunk measurement
(`C/ScriptView.tsx:413–487`). Check resize and jump after reflow. The 8.5in page, gutters and inset
dialogue (`:633–639`, `S/ScriptSceneScript.tsx:231–238`) need a compact reading width before shrinking
type. Keep the cheap, decorative 55-line scale (`S/EighthsRuler.tsx:15–35`); hide it before crowding text.
Side panes mount immediately; keep this predictable. Respect island sides (`src/index.css:97–104`),
bottom inset (`src/App.tsx:1656`) and floating coarse controls (`:1715–1716`). The floating Select
toggle is marquee mode, not a prerequisite for tagging (`C/SelectionModeButton.tsx:9–25`).

**Portal and dismissal.** The tag trigger is actually **1×1**, fixed, aria-hidden and pointer-transparent
(`S/ScriptTagMenu.tsx:51–66`). The menu requests z-10001; `K:1719,1726–1767` supplies z-200,
a nonmodal portal, fixed geometry, hidden-until-ready and outside-interaction exceptions for menus.
Check computed stacking and portal owner, not class order. A missing event cannot be fixed by raising z.
Inspect the top hit at the first/last row, visibility, focus after Escape and outside tap, and whether
the initiating release dismisses it. Never restore keyboard focus to the invisible point.
`C/DropdownMenu.tsx:12–14`, `K:326,375,2754` and `docs/UI-PRIMITIVES.md:175–177,276–294`:
preserve kit morph and reduced-motion/opt-out paths. Check close animation doesn’t fly to the origin
when menu state clears. Keep the tooltip suppressed while choosing. Verify popup-local portal and focus
for Sheet/Glide too. `src/App.tsx:1566` mounts standalone Script without the Breakdown Cut state.

**Tool routes.** Script → Update → file → review uses app-level `src/App.tsx:1425–1426`.
Keep aligned comparison and Back/Cancel; check the 320px inner scroll and footer with short viewport
(`C/ScriptUpdateModal.tsx:489–506,624–692`). Cut → Cut scenes or Split Manager lives in
`C/BreakdownTab.tsx:80–116`. Desktop click cuts immediately; Alt-click or bar options opens Scene Cut
(`C/ScriptView.tsx:179–205,732–741`; `S/SceneCutModal.tsx:67–121`). Stack paired fields when narrow.
Split Manager → Move Break nests a second dialog (`S/SplitManagerModal.tsx:68–111`,
`S/SplitBreakModal.tsx:50–84`); check its 380px scroll limit, one-layer Escape and return to Move Break.
Duplicate is adjacent via Sheet/Glide, not a Script header action (`C/SceneSheet.tsx:453,554`,
`C/BreakdownTabGlide.tsx:1407,2011`, `S/SceneDuplicateModal.tsx:53–88`). Verify mode, number,
Cancel and focus return. Confirm where app-level dialogs appear when initiated from a pop-out.

## Implementation order and verification gates

### Phase 1 — selection ownership and correct writes

1. On device, trace event type/time, pointer kind, root, collapse state, block/offsets, open/close reason,
   active element, reader scroll and visual viewport. Distinguish no read → rejected target → opened then
   dismissed → mounted but obscured. Compare computed WebKit selection/callout on plain and tagged text:
   `src/index.css:212–226,847–851` disables callouts globally, restores them for inputs, and disables
   selection in razor mode. Scope any required native override to selectable readers outside Cut.
2. In `S/ScriptTagging.tsx`, bind by mounted root (`pageRef` / `bodyRef`), not one listener per block.
   Gate on open, editable, connected, non-Cut and current document. Use a cancellable generation per
   gesture. Coalesce handle updates after a short quiet interval; tune on device. Pointer cancellation
   during native selection must not permanently disarm later changes. Keep mouse drag and Shift+arrows.
3. Resolve only the affected block. Reject whitespace, labels, orphan scenes and cross-block selections.
   Snapshot scene, block, offsets, text and document revision before focus. Deduplicate identical targets;
   let a genuinely adjusted range replace the candidate. Ignore menu/input and self-restoration events.
   Dismissal must not reopen the same range. Cancel stale timers on navigation, lock, Cut and unmount.
4. Keep stable callbacks, per-scene `sceneSpans` identity, deferred lowercase search and `cv-chunk`.
   Compare large-script select, hover and typing with `docs/PERF-DIAGNOSIS.md:191–204`; avoid full scans.
   History anchors: `9c31d42b`, `840cd1ea`, `f618c869`, `0c5afb0a`, `6ed4f2ff`.

### Phase 2 — chooser and reading surfaces

Use a visible nonempty line rect near the selection focus, including backward selection, with union fallback.
Re-measure on real reflow. Kit already reads both visual offsets and watches resize/scroll (`K:452–453,540–548`);
do not add offsets twice. Check safe margins and native loupe overlap. If necessary add an opt-in kit focus
policy, retaining search on explicit tap. Follow `plans/mobile-keyboard-ios-layout-plan.md:9–24,39–40,165–168`:
measure actual editable font (target ≥16 CSS px on touch), scale separately from pan, preserve pinch zoom.
Then address pane width, annotation parity, Cut isolation and review shortcuts independently.

### Phase 3 — regression proof for the implementer

- Extend `L/__tests__/scriptTagging.test.ts:45–80` and `scriptAnnotations.test.ts:11–51` where relevant:
  trimmed UTF-16 offsets, repeated words, exact precedence and invalidation. Use real DOM tests for element
  boundaries, nested marks, styled runs, labels, direction and wrapped lines.
- Existing coverage is `e2e/script-retention.spec.ts:144–237,311–342,388–532`, not a separate tagging spec.
  Its selection injects mouseup after a complete range. Add a touch-context case with **no mouseup**:
  collapsed release → delayed range → handle extension. Assert the final saved words, offsets, scene and
  single write in full Script and portrait Sheet; no writes on scroll, dismissal, stale scene, lock or Cut.
- Keep desktop selection-through-search, cast Save/Cancel and removal assertions. Exercise child-document
  isolation, annotation tap/keyboard, reopening after pane switch, Cut on tagged text and modified shortcuts
  (`e2e/script-update.spec.ts:20,199,233`). Use observable state, not sleeps. Native handles need devices.
  Follow `docs/TESTING.md:81` for visual checks; no matching Script entry found in `docs/KNOWN-TEST-FAILURES.md`.

### Manual acceptance and owner decisions

1. iPhone Safari 27.3: both orientations, bars expanded/collapsed, handle adjustments, Copy, search, keyboard
   dismissal and rotation. Confirm no focus zoom, clipping, accidental tag, stale menu or blocked Back.
2. iPad Safari 27.3: split view, floating/docked and hardware keyboards, Pencil, VoiceOver. Repeat in
   Glide; test suggestion, retag, Remove from scene, named cast Cancel, bar drag/cancel/options and undo.
3. Desktop Safari/Chromium: mouse, keyboard, pop-outs, sidebar resize/jump, Find highlights, ruler, hover
   divergence, nested dialogs and reduced motion. Confirm Escape dismisses one surface and focus returns.

Owner choices: default to automatic categories after stable selection; if native controls conflict, approve
a persistent “Tag selection” action instead. Keep portrait navigation unchanged and use a full-width Sheet
reader unless full Script in portrait is explicitly desired. Confirm whether Escape should retain Keep in review.
