# UI kit, touch behavior and design guidance

12 December 2026 · `@gabriel/ui-kit` 0.2.20 (`3e622e9`) · Lemon Schedule 0.6.16 (`9d3f447d`)

**Keep the visual system. The biggest improvement would be making every control as predictable to operate as it is to look at.** The clearest example is a picker that looks closed while it still captures the keyboard. The smallest target I measured is the button people use to get out of a modal.

[Desktop, tablet and phone comparison](2026-12-12-evidence/kit.png) · [Lemon workflow review](2026-12-12-design-print-performance-tests.md) · [78 modal notes](2026-12-12-evidence/modal-review.md)

## Scope and evidence

I compared the kit's committed `dist/` with Lemon's installed copy: no differences. I reviewed the source and playground, ran the kit checks and sampled controls in Chromium at 1366 px and WebKit with iPad Pro 11 and iPhone 13 profiles at 834 and 390 CSS px. The two WebKit profiles reported a coarse primary pointer. I used real browser taps in emulation, keyboard navigation, accessibility trees, hit testing, screenshots and an axe scan. These checks do not establish physical Pencil, trackpad switching, VoiceOver or software-keyboard behavior. Paths below are relative to `ui-kit/` unless marked Lemon.

**Kit results:** lint passed with a warning about 11 fragile locators in `dialog.spec.ts`. All 118 unit tests passed. The playground run passed 298 cases, skipped 23 and failed none in 1m 55s. That suite covers useful behaviors including nested-menu races, reopening during animation, touch formatting and date navigation. The following failures were found outside it.

## Fix first

### 1. High — a collapsed picker can trap the keyboard

**Reproduced in desktop Chromium and WebKit.** In Search & pickers, focus the count-face button in `[data-testid=picker-button]`. Press Tab. It moves into the search input and opens it. Press Escape. The field disappears, but `document.activeElement` is still the input under `aria-hidden="true"`. Tab twice and Shift+Tab all leave focus there. The picker has effectively taken the keyboard away from the surrounding form.

`src/MorphFieldShell.tsx:135–150` cross-fades two mounted faces. Opacity, pointer events and `aria-hidden` do not remove a descendant from the tab sequence. `src/PickerField.tsx:517–539,697` opens on focus and prevents Tab even when closed and without a host navigation callback.

**Recommendation:** give the inactive face no focusable descendants, restore focus to the visible trigger on Escape and let native Tab traversal work when the host does not own navigation. Preserve the synchronous focus needed to summon the iOS keyboard. Check both directions, with and without a grid host, and prove only one commit on exit. This was reproduced in the kit example; particular Lemon adapters may supply their own exit handler.

### 2. High — close is hard to hit, unnamed and loses the starting point

The basic modal opened by tapping on both touch profiles. Its footer stayed inside the phone's 374 px dialog. The × was **14 × 14 px on desktop and 15 × 15 px on touch**. Hit testing immediately outside the phone button missed, so the small drawing really was the target. Its accessibility tree listed an unnamed button, confirmed by axe `button-name`. Both flat and standard branches wrap only an icon (`src/Modal.tsx:807–809,835–837`).

On desktop, focus “Open basic modal”, press Enter and Escape. Focus returned to `BODY`. The same happened in Lemon's Reports Designer. The controlled Radix root at `src/Modal.tsx:772–786` has no associated trigger in that example. A focus trap while open does not guarantee a useful destination on close.

**Recommendation:** name the button “Close”, retain the small icon and enlarge the actual target. Aim for 40–44 CSS px on touch where space permits. Keep space between Reset and Close. Restore the opener if still present; when it disappears, choose the next logical control. Test nested dismissal back to the parent, then back to the page. [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) uses 24 CSS px with exceptions including spacing; 44 is a usability goal here, not a blanket AA threshold.

### 3. High — visually selected values can sound unselected

In the selection demo the native Checkbox announced checked and Checklist exposed pressed state. The adjacent RadioList announced only buttons “One” and “Two”, with no indication which was selected. `src/RadioList.tsx:57–77` changes a class and hides the dot from the accessibility tree. Prefer a labelled native radio group with arrow navigation. Keep the current visual row.

`src/DatePicker.tsx:192–216` likewise styles selected days but uses day numbers as button text. Supply full localized date names and selected state, distinguish today from selected, and provide efficient keyboard movement. Verify that a nonvisual user can tell which of two dates was removed. The existing month/year jump is worth keeping.

### 4. Medium — the coarse setting has three meanings

The sizing demo combines gradual scaling, fixed coarse sizes and controls that switch to a larger size as soon as the scale is nonzero. This is visible when neighboring controls share a toolbar. These are outer heights in CSS pixels from the sizing rows, not estimates from icon dimensions.

| Specimen | Desktop | iPad Off | iPad 50% default | iPad Full |
|---|---:|---:|---:|---:|
| Form input, medium | 30 | 30 | 46 | 46 |
| Proportional input | 30 | 30 | 35.5 | 41 |
| Small input | 30 | 30 | 38 | 38 |
| Primary / outline | 30 | 30 | 35.5 | 39 |
| Minimal button | 30 | 38 | 38 | 38 |
| Number box | 30 | 30 | 35.5 | 41 |
| Segmented track | 28 | 36 | 41.5 | 47 |
| Dense track | 24 | 36 | 41.5 | 47 |
| Picker chip | 30 | 30 | 33.5 | 37 |
| Picker button | 30 | 30 | 35.5 | 39 |

The default gives a sensible boost to most controls. Suppressing dense targets on touch is defensible. The confusing part is promising “Off = desktop sizes everywhere” (`src/device.ts:15–21`) when a minimal button still measures 38 and both tracks measure 36. `useCoarse`, `coarsePx` and direct `IS_COARSE` checks are different contracts (`device.ts:30–58`, `Button.tsx:260–264`, `EditorChrome.tsx`). The playground's sizing rows compare against fixed expectations (`playground/src/sections/SizingSection.tsx:22–48`), so a legitimate touch increase can look like a regression.

**Decision:** define form, compact toolbar and touch-minimum sizes separately. Use the same height within each family unless explicitly documented. Rename Off to “Minimum” if touch floors are intentional. Make the audit compare against the correct device and scale. Show both visual dimensions and actual clickable bounds. Number steppers deliberately expand hit areas with `::after`; measuring their visible chevrons alone would be misleading.

## Component-by-component assessment

| Family | Design and functionality | Next check or change |
|---|---|---|
| ThemeScope, tokens, Button | Restrained neutral surfaces and one deep accent give the app an identity without competing with schedule colors. Primary, outline and danger read distinctly. | In dark examples, subtle text and secondary metadata are easy to overlook. Check selected, disabled and hover separately; strengthen enabled labels first. |
| Checkbox, Checklist, RadioList | The common row and mark styles make related choices recognizable. The checklist's pressed state is a useful reference. | Preserve the difference between one-of-many and multi-select in behavior as well as glyphs. Check compact radio rows, which bypass the scaling formula. |
| Text, NumberInput and date fields | The aligned number box is efficient for repeated edits. A month/year jump is faster than paging through a production calendar. | Match neighboring field heights. Test adjacent plus/minus hit regions with a finger and verify typed values, min/max and Escape. |
| Seg, TabFace and header tabs | The raised track reads as a view switch; the flatter joined cells suit formatting. The sliding indicator makes a change easy to follow. | Use real tab semantics for views. Give long labels a compact alternative before they overflow. Essential labels cannot depend on hover. |
| Dropdown, submenu, context and long press | One replacement card with Back is a good tablet choice. It avoids chasing desktop flyouts. Guarding against late clicks is valuable. | Keep one visible path to actions otherwise behind long press. Test finger scroll versus selection and Pencil followed by trackpad on the same device. |
| SearchMenu, PickerField, morph actions | Search for a record and editing a stored field are different tasks. The shared visual transition is helpful when it keeps the location stable. | Fix hidden focus first. Keep the current value visible and give search inputs a stable name even after the trigger disappears. |
| Modal, Dialog, footer and cards | Header, body and footer are clearly related across widths. The compact desktop shell suits a high-density editor. | Fix Close and focus return. The demo's red “Danger confirm” competes with OK; label this as a stress specimen and show a normal single-primary example first. |
| Tooltips, floating chrome and editor toolbar | Icon groups reserve space for content. Keeping formatting taps from losing the selection is the right priority. | Show essential help without hover. Check wrapped groups, focus indicators and selection with the software keyboard open. |
| Rich text and Glide controls | The kit's iPhone formatting test passed. The host's rich-text and first-edit tests still needed retries. | Keep a host-level check of the final text after switching cells or applying a style. A playground pass cannot establish host persistence. No separate canvas rendering audit here. |

**Phone layout:** at 390 px the playground document measured 566 px wide. The Inputs section was 551 px inside 360 px, led by the dark “Call times sections” segmented demo (`InputsSection.tsx:121–129`); Sizing was 475 inside 360. Fixed edge-test buttons also overlap the examples in the [comparison](2026-12-12-evidence/kit.png). Put debug triggers behind a switch and let the sizing table scroll locally. Keep a deliberately overlong segmented example with an explicit compact fallback. The basic modal itself fit. This is a playground finding, not proof that Lemon pages overflow.

**Accessibility scan:** on the loaded desktop playground axe flagged 18 unlabelled controls, 5 contrast cases, 3 hidden-focus cases and 3 visible-label/name mismatches. These are nodes in examples, not 29 independent component bugs. Check the Cast and Unit headings, selected secondary text and inactive segment against their rendered backgrounds. Where the example fails to supply a name, fix the usage recipe; where a component cannot accept one, fix the primitive. The open-dialog scan was separate.

## Design skill and booklet audit

I found two relevant installed skills: `opencode-skills/skills/inspector-controls/SKILL.md` and `~/.claude/skills/frontend-design/SKILL.md`. I found no separate Lemon-specific skill named `design` in the checked skill directories. The canonical product rules live in Lemon's `docs/DESIGN-LANGUAGE.md`.

| Guidance | Retain | Revise |
|---|---|---|
| `inspector-controls`, lines 65–112 | Strongest practical guide. It tells authors how to compose rows, avoid stranded labels, check 240/300/360/400 px widths, try 150% text, and distinguish read-only from disabled. Its 42 px rail matches `src/components/inspector/Inspector.tsx:96–127`. | “About six characters” is a heuristic, not a fit test. Include wide letters, localized labels, larger text and touch access to truncated values. A `title` alone is insufficient. Add a keyboard exit check, one real coarse profile and actual hit testing to the checklist. |
| `frontend-design`, especially lines 13 onward | Good prompts about purpose, audience, hierarchy and finishing details. Useful for starting a new product. | Choosing an extreme style or new type direction each time would fragment this app. Add a host-system rule: inside an established product, use its tokens, type, motion, primitives and density first. Reserve exploration for explicit redesigns. |
| Lemon `DESIGN-LANGUAGE.md`, §§ Inspector, menus, primitive matrix, accessibility | The distinction between record search, value picking and bulk action is important. The anti-patterns and “no layout change on coarse hover” are particularly useful. | Put a short decision table first. Move release history and long prop inventories behind links. Replace line-number recipes with component names and live examples. The update note still cites `v0.1.x`; installed is `0.2.20`. |

### Resolve these contradictions at the source

1. **Pen and finger.** `device.ts:89–90` groups both as touch-like for modality. `coarseItemTap.ts:134–146` uses the pointer-up shortcut only for touch on coarse devices. Pen follows the click route. Lemon's blanket pointer-up wording at `DESIGN-LANGUAGE.md:500–505` and the kit's “pen = finger” shorthand blur that distinction. Document sizing, feedback and activation separately. The same file mentions 8 px in prose but uses 14 px tolerance. Verify one action per gesture on hardware before changing input logic.
2. **Which submenu?** `device.ts:8–12` still describes accordion on iPad. `DropdownSubmenu.tsx:48–50` defaults to replacement on coarse devices; the booklet at line 499 and Touch Audit agree with the code. Correct the stale comment. Category expansion inside a search list is a different use of an accordion.
3. **Responsive devices.** `IS_COARSE` is sampled at module load. The scale hooks react to scale changes, not a changed primary pointing device. `useTouchMode` tracks recent modality separately. Do not resize the screen under a live gesture. Decide explicitly what should change when a pointer connects, and check a hybrid laptop as well as iPad.
4. **Accessibility ownership.** The booklet at lines 928–947 correctly requires names and keyboard parity, but assumes Radix supplies much of the behavior. Add acceptance examples for a controlled modal without a trigger, an inactive morph face, a radio group and a selected day. Require a named exit, visible focus after dismissal and an announced selected state.
5. **Saving and closing.** Give the booklet a compact action table: live editor → Close; draft → Cancel / Apply; next step → Review…; irreversible action → exact verb and object. The kit should supply visual hierarchy, while the host supplies the truthful action. See the [modal inventory](2026-12-12-evidence/modal-review.md).

## Recommended verification order

1. **Keyboard:** reproduce the picker sequence, then check Tab and Shift+Tab reach neighboring controls. Open a dialog from the keyboard, dismiss its child and parent, and verify focus after each step.
2. **Touch:** check Close beside Reset, tiny steppers, nested Back and scroll cancellation at default and full scale. Repeat on physical iPad with finger, Pencil and trackpad; switch input without reloading.
3. **Visual:** compare light and dark at 390, 834 and desktop widths with long labels and genuine text enlargement. Check the selected state, disabled state and focus ring independently.
4. **Host:** repeat with Lemon's Print dialog, a Day Manager picker and a narrow report inspector. Keep the kit demonstration and host behavior aligned, particularly where optional callbacks change how controls work.

**Priority:** fix keyboard escape and modal controls first, then selection semantics. Agree on density behavior before changing sizes across the library. Update the skill and booklet alongside those decisions so the next component inherits the corrected behavior.
