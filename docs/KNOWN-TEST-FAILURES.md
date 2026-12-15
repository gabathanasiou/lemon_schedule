# Known Test Failures — Triage & Fix Plan

**Status: RESOLVED.** All 11 fixed — full suite **187 passed / 6 skipped /
0 failed**. Kept as a reference for the recurring drift causes.

They were verified **identical with and without** the roadmap-94 paginator fix
(run the failing specs with the change stashed — same 11 failed), so none were
caused by work under test. The fixes were selector/geometry drift (10) plus one
real kit Modal bug (1).

**Boot/viewport:** specs run Desktop Chrome at **1280×720** (see
`playwright.config.ts`); a few failures are 720px-height geometry.

---

## Summary

| Spec | Test | Root cause | Kind |
|---|---|---|---|
| `new-cast-naming.spec.ts:62,84,99,113` | 4 tests | SceneSheet editor is now a `<textarea>`, spec queries `<input>` | Test selector |
| `linked-elements.spec.ts:83,104,311` | 3 tests | same | Test selector |
| `cast-single-source.spec.ts:169` | 1 test | same | Test selector |
| `report-chrome.spec.ts:77` | 1 test | kit token popup items are `[role="option"]`, spec queries `<button>` | Test selector |
| `scene-sheet-cell-layout.spec.ts:24` | 1 test | cast box is 429px tall → click point off-screen | Test geometry |
| `rules-tab.spec.ts:40` | 1 test | rule modal grows past the 720px viewport; footer unreachable | **Real UI bug** |

---

## A. SceneSheet `wrapValue` changed `<input>` → `<textarea>` (8 tests)

**Cause:** roadmap 95 gave the SceneSheet entity dropdowns `wrapValue`
(`SceneSheetFields.tsx:56,58,91,93`). In `EntityDropdown.tsx:753-762`, when
`wrapValue` is set the editor renders a wrapping `<textarea>` instead of an
`<input>`. The specs still do `.locator('input')` on the closed Cast/Props box,
so the editor is never found and the click times out.

**Fix (test-only, exact edits):**

- `e2e/new-cast-naming.spec.ts:26` — `castBox.locator('input').first()` →
  `castBox.locator('textarea').first()`
- `e2e/new-cast-naming.spec.ts:127` — `propsBox.locator('input').first()` →
  `propsBox.locator('textarea').first()`
- `e2e/linked-elements.spec.ts:68` — `castBox.locator('input').first()` →
  `castBox.locator('textarea').first()`
- `e2e/linked-elements.spec.ts:355` — `castBox.locator('input').first()` →
  `castBox.locator('textarea').first()`
- `e2e/cast-single-source.spec.ts:177` — `.locator('input')` →
  `.locator('textarea')` (inside the `div.grid > div` Cast locator)

Prefer `textarea` over `'input, textarea'`: the SceneSheet **always** passes
`wrapValue`, so `textarea` is the explicit contract and won't silently match a
future inner input. Update the `setCast` doc comments ("one input event") to
say "one textarea event".

**Verify:** `npx playwright test e2e/new-cast-naming.spec.ts e2e/linked-elements.spec.ts e2e/cast-single-source.spec.ts`

---

## B. Token popup items are `[role="option"]`, not `<button>` (1 test)

**Cause:** `report-chrome.spec.ts:119` asserts
`popover.locator('button').count() > 1`. The token autocomplete is now the kit
`RichTextEditor` popup, whose rows are `<div role="option">`
(`@gabriel/ui-kit` dist, the `li` component) — 0 buttons. Probe on `@sh`
returned `{ buttons: 0, options: 3 }`.

**Fix (test-only):** `e2e/report-chrome.spec.ts:119` —
`popover.locator('button')` → `popover.locator('[role="option"]')`.

**Verify:** `npx playwright test e2e/report-chrome.spec.ts`

---

## C. Scene Sheet cast box taller than the viewport (1 test)

**Cause:** `scene-sheet-cell-layout.spec.ts:24` sets a long cast (all ~59
members), so the closed display wraps and the cast box grows to **429px**,
starting at y≈367 → bottom ≈796 (viewport 720). The test clicks
`boxRect.y + height - 8` ≈ y 788, **off-screen**; `document.elementFromPoint`
returns `null`, so the textarea never focuses and `toBeFocused()` fails.

**Fix (test-only):** scroll the box into view before measuring/clicking, e.g.
before `const boxRect = await castBox(page).boundingBox();` (line 62):

```ts
await castBox(page).scrollIntoViewIfNeeded();
const boxRect = await castBox(page).boundingBox();
```

(429px fits in 720px, so the whole box becomes visible and the bottom-padding
click lands.) Do **not** shorten the cast — the long-wrap case is the point.

**Verify:** `npx playwright test e2e/scene-sheet-cell-layout.spec.ts`

---

## D. Rules-tab rule editor overflows the viewport — REAL UI BUG (1 test)

**Cause (probed):** with `DATE_RESTRICTION` selected the DatePicker makes the
rule editor taller. The kit Modal positions itself at inline `top: 86px` and
sets `max-height: calc(100dvh - 16px)` (=704px). The content is **677px**, so no
internal scroll kicks in, but `top(86) + 677 = 763 > 720` → the footer's
**Add Rule** button sits at y 704–738 (center 721, just past the 720px edge).
The modal body scroll container has `scrollHeight === clientHeight` (636), so
`scrollIntoViewIfNeeded()` — the current WIP patch in `rules-tab.spec.ts:19-23`
— **cannot** help. This is a genuine UX bug: on a 720px-tall window the Add
Rule button is unreachable.

**The kit's clamp ignores the top offset:** it caps height to
`100dvh - 2*edge` but never ensures `top + height <= vh - edge`, and it does not
re-center/re-clamp when content grows (only on keyboard show/hide — see the
`visualViewport` logic in `@gabriel/ui-kit` `Modal`).

**Fix (done):** the kit `Modal` now re-clamps top/left to the visible viewport
on content growth whenever the animated FLIP path is inactive (reduced motion
or morph off) — `ui-kit/src/Modal.tsx`, shipped as **kit v0.1.79**. The
`playwright.config.ts` `reducedMotion: 'reduce'` (and real users with OS
"Reduce Motion") no longer skip the re-anchor. `rules-tab.spec.ts` reverted to
a plain click.

**Verify:** `npx playwright test e2e/rules-tab.spec.ts`.

---

## Resolution

- A/B/C: test-only selector/geometry fixes (three commits).
- D: kit `Modal` re-clamp fix, **kit v0.1.79** + app dep bump.
- Full suite re-run → **0 failed**.
- E: test-side select-then-double-click fix in `e2e/crew-glide.spec.ts` (see below).

---

## E. Glide double-click editor never opens right after a commit (fixed, test-side)

**Symptom:** in a Glide spec, `await expect(page.locator('#portal textarea, #portal input')).toBeAttached()` times out on the first double-click after a previous cell commit (seen in `e2e/crew-glide.spec.ts` — "range fill…", failing ~3/4 runs, passing on retry). The portal stays empty and focus sits on the grid canvas / a11y cell.

**Cause (not a regression):** Glide's `cellActivationBehavior="double-click"` activates the editor only when the selection captured at the **second** mousedown matches the clicked cell (`data-editor.js`: `mouse.previousSelection.current.cell === gridSelection.current.cell`). Playwright dispatches a dblclick's two clicks back-to-back with no gap; while a re-render from the previous commit is still pending, the second click sees the stale selection and activation is skipped. Real users' double-clicks are ~100 ms+ apart, so only the zero-gap synthetic dblclick hits it.

**Fix recipe (test-side):** select the cell first, wait for the grid to confirm the selection, then double-click — an **already-selected** cell activates regardless of inter-click render timing. The a11y table exposes the committed selection as `#glide-cell-<col>-<row>[aria-selected="true"]` (debounced ~200 ms; `col` counts the row marker, so the crew Name column is `2`). See `e2e/crew-glide.spec.ts` `addMember`. (Typing-based helpers are NOT immune: `editOnType` also reads the committed selection — see §H.)

**2026-10-16 — refined and extracted to the shared helper.** The select-first recipe was necessary but not sufficient. Glide treats ANY second pointerup <500 ms after the previous one as a double-click (`data-grid.tsx` `onPointerUp` timing, not the browser's dblclick event), so the pre-click made the dblclick's **first** click activate too — the second click then landed on the freshly opened editor (text overlays remount; entity dropdowns close and the commit is lost: observed as "attached then detached"). Two additions complete the recipe: **pace the dblclick ≥650 ms past the 500 ms window** (only the second click then activates) and **hand back a focused editor** (Glide's canvas/a11y focus churn can steal focus right after open — the app's own text editor reclaims it for trailing add rows, `glideEditor.tsx`). All of it now lives in `e2e/helpers.ts` — `glideCellId`, `waitForGlideCellSelected`, `selectGlideCell`, `openGlideCellEditor` — and every Glide editor open in the suite goes through it.

## F. Crew Glide — role category multi-select drops the typed tick (2026-11-03, flaky)

**Symptom:** `e2e/crew-glide.spec.ts` "add via add-row…" fails ~1/5–1/3 runs at
`expect.poll(roleCats).toEqual(['sound'])` — the poll sees the role's existing
`cast`/`set` categories, i.e. the typed "Sound" tick in the role Category
multi-select never committed.

**Evidence:** reproduced on the merge tree (1/3 at `--repeat-each=3`) and on a
clean `main` HEAD baseline (`npm run test:baseline -- e2e/crew-glide.spec.ts -g
"add via add-row" --repeat-each=5` → 1 failed / 4 passed). Pre-existing timing
flake in the picker commit path, not caused by the budget merge.

**Triage:** retries absorb it today. If it recurs at ≥1/2, fix the picker commit
(the typed draft must commit on the pointerup/blur the spec clicks through)
rather than lengthening the poll timeout.

**2026-12-15 — recurred and QUARANTINED.** Repeated Wave1 dirty runs failed both attempts at line 291 (`roleCats` stayed `cast`/`set`, not `sound`) and line 166 (names `['ZED ZED', '']` — add-row Name commit dropped the typed name). Isolated dirty rerun failed once, later isolated both specs passed; clean HEAD baseline passed 4/4 — pre-existing picker commit path flake. Tagged `@quarantine` (registry in `docs/TESTING.md`) until the picker commit path is fixed.

## Takeaway for future runs

If the full suite goes red, check whether it is one of these drift patterns
before assuming a regression: `wrapValue` entity cells are `<textarea>`, kit
menu/popup rows are `[role="option"]` / `.ui-item` (not `<button>`), tall
content needs `scrollIntoViewIfNeeded` before coordinate clicks, and **Glide
overlay editors must be opened through `openGlideCellEditor()`** (§E: select →
commit wait → paced double-click → focused editor; `{ select: false }` for a
drag-selected cell) — a bare `mouse.dblclick` races Glide's activation check,
and typing-based helpers still need `selectGlideCell` so `editOnType` sees the
committed selection.

---

## F. rich-text-editor class assertions flake under full-suite load (no fix needed)

**Symptom (seen once, follow-completeness run 2026-10-12):** a full-suite pass
failed `rich-text-editor.spec.ts` on a `toHaveClass(/bg-blue-900\/50/)`
assertion (line 87, "bold with empty selection lights the button immediately");
another run of the same spec flaked on line 73 instead. The spec's toggle-class
checks give the editor 3s to repaint and are sensitive to worker load.

**Triage:** identical on clean HEAD (`npm run test:baseline -- e2e/rich-text-editor.spec.ts`
— flaked there too) and green in isolation (6/6, then 12/12 with
`--repeat-each=2`). Not a regression; retries=1 absorbs it. If it recurs,
raise the assertion timeout rather than chasing the app.

**2026-10-15 — recursed (a full run failed `:80` outright, `:137` flaked);
the recommended remedy was applied:** every `timeout: 3000` in
`rich-text-editor.spec.ts` is now 8000, and the post-interaction `.tiptap`
HTML reads use `expect.poll(..., { timeout: 8000 })` instead of unpinned
reads. Verified 18/18 with `--repeat-each=3`; the entry stays in case it
recurs under heavier load.

**2026-10-15 (later) — recursed once more during the roadmap-233 merge suite**
(`:84` failed the attempt AND the retry under 2-worker load; the re-run was
green). Re-triaged to be sure it wasn't the merge: clean `main` gives
1 flaky/2 passed with `--repeat-each=3`, the merged tree 1 failed/1 flaky/1
passed with 2 workers and 3/3 passed with `--workers=1` (file-only 6/6).
Same load-sensitivity, not a regression — if it recurs again, `@quarantine`
it (`docs/TESTING.md`) rather than chasing the app.

**2026-10-15 (roadmap-255 suite) — recursed: `:77` failed the attempt AND the
retry** with a peer agent's preview server and a dev server running on the
machine (271 passed / 1 failed / 1 flaky overall; the day-times flake passed on
retry, §G). Same load-sensitivity class — the branch touches cast naming only.
If it recurs a third time, take the documented remedy and `@quarantine` it.

**2026-10-26 — root cause of the class failures:** the spec still asserted the
pre-theming hardcoded `bg-blue-900/50`; kit v0.1.116+ paints the active state
with `bg-[var(--ui-btn-active-bg)]!`. `ON_CLS` now matches the token class; the
load-timing note above still applies if the repaint assertions flake.

**2026-10-15 (roadmap-264 worktree suite) — recursed: `:137` flaked once**
(suite 272 passed / 1 flaky / 7 skipped, retry passed) while two peer worktrees
and three dev servers were running on the machine. **Triage:** solo re-run
`--workers=1` green 6/6 on an isolated port; the diff touches chrome bar
spacing only (no editor/canvas code). Same load-sensitivity, not a regression.

## G. day-times-glide editor spec flake under full-suite load — FIXED (root-caused)

**2026-10-16 — root cause found (the §E activation race, both flavors) and fixed.**
Reproduced pre-fix on this worktree: `e2e/day-times-glide.spec.ts --repeat-each=10
--workers=4` under load flaked **2/10** — one attempt `#portal textarea` never
attached (`:81`; the dblclick's second click saw a stale selection), one attached
then was remounted mid-`.click()` (`:82`, "element is not stable → detached"; the
late selection commit re-ran the overlay). The spec now opens every editor through
`openGlideCellEditor` (§E) and the drag-then-type range fill waits for the
committed selection with `waitForGlideCellSelected` first. Verified post-fix with
the same repeat-10 load run: **50/50 green**.

**2026-10-15 — the roadmap-236 merge suite flaked once** on
`day-times-glide.spec.ts:27` ("editor seeds the default expression…"); the
retry passed (269/270 with 1 flaky) while a dev server + a second browser were
running on the machine. **Triage:** re-ran the spec alone immediately after —
5/5 passed (8.9s). Same load-sensitivity class as section F (Glide overlay
editor interactions under CPU contention), not a regression; retries=1 absorbs
it. If it recurs, re-check with `--workers=1` before touching the app.

**2026-10-15 (roadmap-264 merge suite) — same line, same shape:** `:27` failed
the attempt (`#portal textarea` not attached in 4s — the double-click editor
race) and passed on retry (271 passed / 2 flaky / 0 failed overall; §F's
`:137` was the other). Chrome-spacing diff only; no Glide editor code touched.

**Recurrence — 2026-10-15, the roadmap-252 merge suite flaked the same spec once**
(1 flaky, retry passed, 272 passed); solo re-run `--workers=1 --repeat-each=2` green
(10/10). Same load-sensitivity class, still no fix needed.

**2026-10-16 — recurs most suites now (roadmap-276 suite: retry passed, 273 passed /
1 flaky; roadmap-281 suite: same, 273 passed / 1 flaky):** `:27`'s second double-click
editor (`#portal textarea` not attached in 4s); no Glide/editor code in either diff.
Prescribed re-check after the second occurrence: solo `--workers=1` 5/5 green (13.1s)
— same load-sensitivity class, retries still absorb it, no fix needed.
_(Superseded same day: root-caused and fixed — see the resolution note at the top of
this section.)_

## H. glide-first-edit spec fails both attempts under full-suite load — FIXED (same §E race)

**2026-10-15 — the roadmap-259 merge suite's first full run failed
`glide-first-edit.spec.ts:16` on the attempt AND the retry** ("overlay-editor
chunk is preloaded at boot, and the first edit after a fresh load keeps every
keystroke"; 272 passed / 1 failed / 7 skipped). **Triage:** the spec alone with
`--workers=1` was green immediately (1.9s), and the next full run passed it
outright (271 passed; only the §G day-times flake and one `locations.spec.ts`
flake re-absorbed by retry). Same load-sensitivity class as §F/§G (prod-chunk
preload + first-keystroke timing under CPU contention), not a regression — the
branch touches the File menu only. If it recurs, re-check with `--workers=1`
before touching the app.

**Recurrence — 2026-10-15, the roadmap-263 suite failed `locations.spec.ts:20`
on the attempt AND the retry** (at the second Glide canvas edit — creating the
`Studio` type off the add-row Type cell; 268 passed / 1 failed / 4 flaky). The
first canvas edit in the same test had already committed, so the surface swap
was long done. **Triage:** the spec alone `--workers=1 --repeat-each=2` → 6/6
green (30.1s, incl. the failing test twice). Same class as §H — Glide
overlay-editor timing under full-suite CPU contention, not a regression.

**2026-10-16 — root-caused & fixed (same §E recipe, two spots).**
`glide-first-edit` typed before the click's selection commit — `editOnType`
reads the committed selection, so a dropped first keystroke ate the 'M'. It now
`selectGlideCell`s (the commit wait) before typing. `locations.spec.ts` opened
every canvas edit with a bare dblclick + typing rescue — the rescue ALSO needs
the committed selection, so both specs now open through `openGlideCellEditor`.
Verified: the four Glide specs together (day-times, crew, locations,
glide-first-edit) × 4 repeats on 4 workers → **44/44 green**; the same command
failed 8/36 before the fix.

**Recurrence — 2026-10-16, the roadmap-284 suite's first full run failed
`glide-first-edit.spec.ts:16` on the attempt AND the retry** (268 passed /
1 failed / 1 flaky — the §F rich-text flake re-absorbed by retry).
**Triage:** the spec alone was green immediately (1.8s) and the next full run
passed it outright (270 passed, 0 failed, 1m12s) — same load-sensitivity class
as above, not a regression (the 284 branch touches invite RPC responses + copy
only, zero Glide code).

## I. glide-breakdown persistence spec flake under full-suite load — FIXED (the boot race)

**2026-10-16 — root-caused & fixed: the boot race, not the edit.**
`ensureProject()` decided "no project open" with `isVisible()` — which does NOT
wait (its timeout option is ignored) — so on a slow cold boot the Project
Manager hadn't painted, the create step was silently skipped, and the spec died
later on a button that never appeared. The helper now waits (up to 15s) for the
Project Manager OR the open-project UI before deciding, then re-asserts the
boot anchor. This affected every fresh-context spec using `ensureProject`, not
just this one. Same-date hardening: the spec's range-fill editor opens and the
drag-then-type flows go through the §E helpers.

**2026-10-16 — the roadmap-268 merge suite flaked once on
`glide-breakdown.spec.ts:45:3`** ("adds scene via button and verifies
persistence between views"; 272 passed / 1 flaky / 7 skipped — the retry
passed). **Triage:** solo `--repeat-each=3` green on the merged worktree (3/3)
AND on clean `main` (3/3) — same load-sensitivity class as §F–§H, not a
regression (the branch touches the File menu + the local flush in
`closeProject`). **Caveat (resolved 2026-10-16):** the spec used to hardcode
`http://localhost:3001`, which broke `test:baseline` on its isolated port; all
e2e specs now navigate via baseURL (`page.goto('/lemon_schedule/')`), so
`test:baseline` triages this spec normally (see `docs/TESTING.md` §triage).

**2026-10-26 — same spec, new ambiguity (not the boot race):** a full suite
flaked at `:47:3` with a strict-mode violation — `getByRole('button', { name:
'Sheet' })` matched both the Sheet sub-tab and the SceneSheet's "Sheet Order"
dropdown once it had painted. Fixed by making the locator `exact: true` (the
pattern five other specs already use); `scene-sheet-order.spec.ts` got the same
one-token fix. Retry had passed, so no behavioural regression.


## J. new-cast-naming flake under full-suite load (2026-10-26)

A merged-tree full run (212 + 220) flaked `new-cast-naming.spec.ts:58:3`
("Save: a new cast id gets its name…") once at 5 workers; the retry passed and
the spec is green alone (5/5, 2.3s). Same load-sensitivity class as §F–§I, not
a regression — 220 touches only the report resolver. Re-triage only if it
recurs outside load.

## K. rich-text format toggles — class drift fixed; selection-wipe race fixed 2026-12-14

The original kit-0.1.116 `ON_CLS` symptom is resolved: kit 0.2.20 renders the
token active class. `e2e/rich-text-editor.spec.ts` format-toggle specs now
assert the public `aria-pressed="true"` state plus actual formatted HTML
instead of classes.

**Selection-wipe race (fixed):** clean `main` 26510900 baseline at production
port 4471 `--workers=2 --retries=0 --repeat-each=4`: `:40` 4/4 passed; `:77`
2/4 failed (button never became active). On ignored dev runs, `:77` failed
~3/8: the native `click` reached Bold, but the caret reset to the start, no
bold applied (`<p>xplus</p>` after typing `x`) and `aria-pressed` stayed
absent; `:40` flaked at toggle-off after `Meta+a` the same way.

**Cause:** `.block-chrome` is portaled to `document.body` by the kit's
`FloatingChrome`, but React portal events still bubble through the canvas React
tree. Pointerdown on Bold hit `ReportDesignerCanvas`'s
`onPointerDownCapture={clearSelectionOutsideEditable}`, which saw a target not
inside `[contenteditable]` and called `window.getSelection().removeAllRanges()`,
wiping the live editor's DOM selection while ProseMirror held the caret at the
end. ProseMirror's observer could then sync the collapsed selection to the
start before `toggleBold` ran; `focus()` restored DOM selection first on the
passing path, hence the race.

**Fix:** `clearSelectionOutsideEditable` now returns early when
`!e.currentTarget.contains(e.target as Node)` — portaled chrome/menu pointer
captures are ignored, while actual canvas clicks remain contained and still
clear a stale selection outside `[contenteditable]`.

**Verification:** production build on port 4472, `--workers=2 --retries=0
--repeat-each=6` for `format toggles|bold with empty selection`: 12/12 passed.

## L. overlay-morph trace sampling under extra process load (2026-10-27)

**Symptom:** a full-suite run on `305-board-ids-display` failed
`overlay-morph.spec.ts:183` + `:214` (both attempts) on
`midMorph(samples).length > 0` — zero intermediate frames were sampled.

**Cause:** unit tests were running concurrently on the same machine, so the
rAF sampler never caught the open morph. Both specs pass 10/10 in isolation
with `--workers=1` (24s), and the changes in 305 touch no overlay code.

**Rule:** never run the unit suite alongside the e2e suite; both are
wall-clock sensitive. Re-run the spec alone before treating a zero-sample
morph as a regression.

## M. iPad suite — Add Events chip input locator (2026-10-30, pre-existing)

**Symptom:** under `playwright.ipad.config.ts` (project `ipad`), two cases fail:
`ipad-touch-scroll.spec.ts:73` and `:93`, both timing out at
`openAdderEntityDropdown` → `adder.locator('input.cursor-pointer')`.

**Evidence:** reproduced on clean `main` with kit v0.2.2 and again on the
331/182 branch with kit v0.2.8; the Add Events modal opens and shows the cast
chip field, but the chip input no longer carries `cursor-pointer`. The spec's
helper should target the shared chip input (e.g. `[data-picker-field] input`)
or a stable data hook instead of that class. Not caused by the touch audit;
left for the iPad-spec owner (the two other iPad touch cases pass).

## N. report-table-resize — resolved 2026-12-13

The floating inspector intercepted the first column's resize handle. Bounding
the panel against the selected card restored the drag; the original floating
test passes without changing the persistence wait.
