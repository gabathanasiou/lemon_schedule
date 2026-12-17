# Scene Sheet — caret review and fix plan

## Verdict

Keep the existing sheet. **Most likely visual bug: wrapped picker text and caret
occupy different boxes**, measured in both desktop engines. Pages explicitly selects the
whole value on focus and paints the text separately from the caret. The pickers
have their own selection rules. Neither explanation applies to plain Synopsis.
The report gives no field, gesture or device, so matching it to one symptom is provisional.

Preserve the compact paired header, sticky schedule colour/day cue, category cards,
wrapped values, true Sheet # alongside view-order navigation, optional script pane,
and shared picker and collision flows. No new editor surface or visual redesign.

## High — caret and editing integrity

### 1. Wrapped pickers: displaced caret and incorrect click targets (confirmed geometry)

Rendered headless desktop Chromium and WebKit against localhost:3012, branch
`feature/361-wave3-pay`, isolated seed contexts, default viewport, released kit 0.2.31.
Set the first scene's Set to `LONG ROOM WITH A REALLY BIG WINDOW ` repeated four
times. Open Breakdown → Sheet, click Set, then click a glyph on line two.
Compare selection offsets with that glyph; try Home, Shift+Right and insertion.
Expected: the insertion stroke and selection coincide with the visible characters.

Measured while open (139 characters in both layers; coordinates in CSS px):

| Engine | textarea x/y, width | visible span x/y, width | line heights |
| --- | --- | --- | --- |
| Chromium | 294.5/207.16, 578.63 | 304.5/213.16, 558.63 | 16 vs 19.5 |
| WebKit | 295/207.14, 599.47 | 305/213.14, 579.47 | 16 vs 19.5 |

These are DOM boxes, not screenshots of the blinking stroke. Start positions differ,
line spacing drifts 3.5 px per line, and 20 px extra editing width can change breaks.
`src/components/SceneSheetFields.tsx:61,63,96,98` puts padding on the wrapper.
`src/components/EntityDropdown.tsx:367-390` selects kit `wrap`.
Hereafter K = `node_modules/@gabriel/ui-kit/dist/index.js` (inspection only).
K:13953-66,14085-14116 paints open text in a padded parent's in-flow
`leading-relaxed` span; its absolute, transparent, blue-caret textarea covers
the entire parent with zero padding. Cast and other categories share this path
with smaller padding. Closed names becoming editable keys is intentional;
the two open strings already match, so changing Board ID mapping won't fix this.

Fix in kit PickerField wrap source: use native visible text while editing, with
the same insets, line height, wrapping and sizing as the resting face; retain a
hidden sizing mirror if needed. Alternatively give both layers one shared content
box and text metrics. Preserve whole-box activation, bottom breathing room and
empty placeholders. Verify last line, trailing newline, selection and scroll.
Don't hardcode a Sheet offset or change chip/inline globally.

### 2. Pages: first focus can replace the fraction instead of inserting

`src/components/SceneSheetFields.tsx:67` → `src/components/CellInput.tsx:57-63,144-158,206-232`.
On an unfocused `1 3/8`, click between digits, then type or paste one character.
Expect a collapsed insertion point at that offset. Focus calls `select()` even
with `noFill` (appearance only). Pointer-up reselect requires `clearOnType`,
which Pages does **not** pass. Compare second click, Tab, drag and touch long-press.
Fix at CellInput: separate native pointer placement from deliberate keyboard
replacement; opt Pages into native editing, preserving ribbon replacement defaults.

Rendered click at x=10,y=6: Chromium `[0,5]` then `[2,2]`; WebKit `[2,2]`
both times. This is engine-dependent, not continual reselection. Both lost focus
on ArrowDown. `CellInput.tsx:96-140` blurs **before** finding a destination,
queries global `document` for any `.cell-input` without a column, then may scroll
another control. Shift+Enter has similar scope; `navigateOnEnter` is not a guard
here. Give standalone Pages native arrows and blur-only Enter, scope grid navigation
to its owner document and grid. Preserve `pgs` as decoration; the transparent
input and static suffix mirror can also diverge on horizontal scroll (unverified).

### 3. Clearing text silently undoes the edit (confirmed)

Set Synopsis to `ABCDEF`, clear it and blur. Both engines restored `ABCDEF`.
`SceneSheet.tsx:289-300` correctly prefers the empty draft, but `:251-264`
filters out `''` then drops the draft. Same source path for Script Day, Notes
and Scene # (`SceneSheetFields.tsx:51,69,74-77,91-94`). Expect clear to persist
through navigation/reopen and undo once. Pass explicit empties to each field's
normal handler; keep number validation/collision policy. Pages already has
distinct blank handling (`SceneSheet.tsx:215-222`). Never treat absence as clear.

### 4. Int/Ext and Day/Night: typing jumps to end (confirmed in Int/Ext)

`SceneSheetFields.tsx:55,57` → `AutocompleteDropdown.tsx:86-111` → K:13829-13840.
Open Int/Ext containing `INT`, place the caret after `I` (probe used
`setSelectionRange(1,1)` to isolate typing from the opening click), press lowercase
`x`. Chromium and WebKit both produced `IXNT` at offset **4**, expected **2**.
The next character lands in the wrong place. Day/Night uses the same code.
If the owner's symptom is a jump **after typing**, start here rather than #1.
PickerField uppercases the controlled draft immediately, rewriting the browser's
value. By contrast Chromium Set `LO|NG ROOM` → `LOx|NG ROOM` stayed at 3:
Set uppercases on commit; `EntityDropdown.tsx:203,389` defaults uppercase off.

Prefer preserving the literal draft until commit with case-insensitive matching
if live uppercase is optional. Otherwise capture selection and direction on input,
map offsets through case conversion (including expanding characters), restore
before paint only for that edit in the same focused control, after composition.
Compare `docs/GLIDE-BREAKDOWN.md:47`; don't add a render-wide selection effect.

### 5. Notes become numbered elements (confirmed)

Chromium: type `TEST NOTE` in Notes, blur, inspect `getProject().breakdownElements.notes`.
Observed `{id:'TEST NOTE', name:'TEST NOTE', boardId:'1'}`. Expect scene text only.
`SceneSheet.tsx:32-34,74-77,203-209` uses the display list as the entity list,
despite skipping Notes at `:363`. `src/lib/newCastNaming.tsx:41-65,76-93` creates
missing items; `src/store/actions/breakdown.ts:137-165` numbers them.
Route Notes as plain text before entity handling; use domain membership rather
than visibility for Set too (hide Sets, edit the still-visible header Set, check
linked propagation; `:224-245` otherwise falls through to a raw update).
Don't automatically delete historical records.

## Medium — interaction, access and draft safety

**6. Scene identity across navigation (source-confirmed mismatch, impact to verify).**
`SceneSheet.tsx:86-125,144-150,167-186,266-273,349-358`: in Scene Number order
choose a position whose true sheet number differs, leave and reopen Sheet or
pop it out. `goTo`/delete export a view index, but initialIndex consumes a project
index. The echo guard can mask it until remount. Rename a scene so it sorts past
another: `orderedScenes[index]` may now show a different scene under focus.
Keep the displayed scene by ID through resort, translate to project index at
host boundaries (including saved index and delete successor), retain view
position in the jump box. Preserve follow's existing true index.
`BreakdownTabGlide.tsx:719-740` already translates reveal to project index.

**7. Draft ownership and cancellation (risks, not reproduced).**
Type without blurring, then have a peer save, revoke edit access, follow a
different scene, or switch hosts. `SceneSheet.tsx:127-150,248-264,289-300,416-418,598-616`
buffers by ID and flushes on blur/navigation/unmount; Pages and pickers own separate
drafts. No scene key forces a remount every keystroke. Same-valued Pages on a
different scene may retain dirty state; changed props overwrite it even focused
(`CellInput.tsx:30-37,213-219`). No evidence of localStorage rewriting each key,
a sizing loop, or routine double dispatch. Enter blurs; blur does the commit.
`editsRef` clears on render, so exercise same-turn flushes before changing timing.

Register pending drafts via `src/lib/inFlightEdits.ts:20` for the peer-reload
gate (`src/store/provider.tsx:488-517`). Drain once by original scene ID before
replacement, including local editors; avoid remounting away uncommitted work.
`locked` blocks typing and actions (`SceneSheet.tsx:290,450-457,604`) but
`:203-246` doesn't recheck pending writes. Respect the current lock at commit
and after dialogs; surface unsaved text on rejection. Verify actual store outcome.
Replace a linked anchor with a new name, decline removal: creation precedes
`tryCommitSceneEdit` (`src/lib/useLinkedEditGuard.ts:67-104`), so inspect for
orphan items or a naming prompt. Stage side effects until acceptance; preserve
Board IDs, naming Save/Cancel and one undo; don't add a second creation callback.

**8. Focus visibility and accessible names (static).** Tab through both hosts.
`SceneSheetFields.tsx:45-98` adjacent table cells/card titles aren't labels;
`SceneSheet.tsx:420` and textarea classes suppress rings, Pages has `noFill`.
Associate visible labels using stable IDs or existing `ariaLabel` adapters;
ensure both autocomplete fields expose names. Use a subtle token focus-within
edge without layout shift. Name compact previous/next (`SceneSheet.tsx:519-523`);
make the clickable schedule strip (`:574-580`) keyboard-operable when actionable.
With viewer access inspect long Cast: `EntityDropdown.tsx:344-355` skips name
resolution and K:14061-14078 substitutes a single read-only input for wrap.
Preserve readable wrapped names and copying without enabling edits.

**9. Touch, zoom and growth (partial emulation).** WebKit iPhone 14 Pro portrait
and iPad Pro 11 profiles rendered Sheet with table widths 357/798 at 393/834.
Clicked Set: 12px textarea, DOM `readOnly=true` in both (typing gate, not proof
of project lock; `EntityDropdown.tsx:226,383-384`, `AutocompleteDropdown.tsx:86,109-110`).
No physical keyboard, Safari zoom, touch handles, landscape or popout tested.
Enable typing and tap a bottom category, then Synopsis. Watch visualViewport
scale separately from offset and scroll. Sub-16px text risks iPhone focus zoom;
match active editor and mirror metrics before focus, retain pinch zoom and
selection (`src/index.css:214-225`; `plans/mobile-keyboard-ios-layout-plan.md:14-18,31-41,65-73`).
Never globally block selectionchange or force scroll on every key.

`src/lib/device.ts:5-15,40-62`, `src/App.tsx:1491,1550-1551,1668`,
`BreakdownTab.tsx:66-75,114`, `SceneSheet.tsx:517-546,568-569,621-626`:
portrait uses compact portaled controls, landscape full chrome; preserve island
insets (`src/index.css:103-104`), bottom clearance and sticky-header allowance.
Test three-column wrapping with script open. `script/SceneScriptPane.tsx:87`
resets its own body on scene change, not the Sheet caret. Reveal only if obscured.
Paste six lines in Synopsis/Notes: `SceneSheetFields.tsx:74,91` relies on
`field-sizing:content` plus hidden overflow. For unsupported engines share the
mutually exclusive fallback in `CellInput.tsx:47-55` or allow native scrolling.

**10. IME and edit keys (static risk).** Confirm a Japanese candidate with
Enter and navigate candidates with arrows. Plain fields guard Enter (`SceneSheet.tsx:414`;
textareas allow Shift+Enter); K:1203-1204,13816-13826 prevents default before
testing composition; Pages intercepts arrows. Bypass editor shortcuts before
preventDefault during composition, including native-event/229 handling. Keep
picker Escape cancellation distinct from Pages Escape blur/commit. No new motion.

## Low — validation and consistency

- `SceneSheet.tsx:442,521`: type `2x` and Enter (prefix accepted), or `99999`
  and blur (stale jump draft). Share strict range handling, restore actual position
  on abandon and announce invalid input; distinguish position from true Sheet #.
- `SceneSheetFields.tsx:67`, `src/lib/utils.ts:26-55`, `SceneSheet.tsx:215-222`:
  try `abc` or `1/0`; permissive parsing can normalize invalid input to zero.
  Validate once before formatting; retain rejected draft with an accessible error.
  Compare deliberate-clear guidance in `plans/budget-inspector-ui-design.md:22-25`.
- `SceneSheet.tsx:404-412` builds a flat Location list. Check grouped search/add
  with duplicate names; adopt the shared location options adapter separately.

## Implementation and verification sequence

1. Capture #1, #2 and #4 independently. Fix wrap geometry and uppercase selection
   in separate kit changes, release and pin; never patch dist. Scope Pages behavior
   in the app. Roll back each independently if chips, Glide or ribbon regress.
2. Fix empty/Notes routing separately. Then reconcile host indices, dirty drafts
   and guarded side effects. Avoid schema changes. Add labels, focus and validation
   in small app changes; keep mobile viewport work coordinated with the iOS plan.
3. Extend `e2e/scene-sheet-cell-layout.spec.ts:20-88`: assert insertion result,
   selection range after middle typing/paste and backward selection replacement,
   including second-line targeting. Preserve intentional first-open multi append
   vs second-click placement (`docs/DESIGN-LANGUAGE.md:873-879`). Use visible
   line coordinates, not box percentages (`docs/KNOWN-TEST-FAILURES.md:74-93`).
4. Extend `e2e/scene-sheet-order.spec.ts:33-75` for remount, sorted rename,
   clear/undo and Notes isolation; `e2e/new-cast-naming.spec.ts:5` for declined
   linked edits. Unit-test only extracted offset/position/validation logic in
   `src/lib/__tests__` or kit. Exercise composition events plus real IME.
5. Use `e2e/iphone-touch.spec.ts:31-44` and `ipad-touch-scroll.spec.ts:73-119`
   for focus continuity and reachable commit under viewport changes; mock resize
   cannot prove zoom. Follow `docs/TESTING.md:81-95,156-158`. Future implementation:
   lint, affected unit/browser checks then full required gates. No suite run here.

### Manual acceptance

1. Desktop Safari/Chromium: click, drag, cut/paste, undo, Tab, Shift+Enter, Escape;
   compare short/long Set, Cast, custom categories, Pages and both textareas.
2. Repeat in popout; resize script pane, navigate from Glide, follow then exit.
   Check keyboard focus, VoiceOver names, locks and readable long viewer values.
3. Real iPhone Safari 27.3 portrait → landscape, both island sides; iPad touch,
   Pencil and hardware keyboard. Toggle typing, long-press/drag handles, pinch,
   rotate with keyboard up, close/reopen. No focus zoom, clipped caret or lost draft.

Owner input: which field and gesture (first tap, second click or typing), device
and keyboard mode? Confirm keyboard-select-all preference for Pages and whether
live uppercase is essential. Preserve current picker opening conventions by default.
