# Independent review — 18 December 2026

**Verdict: changes required.** App `a12b41a0..baaa5202`, kit through
`972e70a` (v0.2.40). Review only. The first two findings block sign-off.

1. **High · RM-466 — a rejected draft can still write.** Kit
   `src/glide/editTransactions.ts:715–732`: both freshness inputs are optional,
   and `stale` is allowed through confirmation. Reproduced with `tsx`: create
   a session without `getSnapshot`, stage an edit, confirm with a locked copy of
   the initial snapshot, then call `confirm()` again. First result: `conflict`;
   second: host commit called, `ok: true`. A stale value or revoked permission
   can be bypassed the same way. Require fresh state at confirmation, fail
   closed if absent, and preserve conflicts until a successful recheck or
   explicit refresh. Test lock, changed baseline and missing snapshot with zero
   writes, then one write after valid refresh. Check consumers before release.
2. **High · RM-479 — untouched multi-selection can overwrite other scenes.**
   Select 30- and 60-minute scenes, open 30, press Enter or tap the keypad
   backdrop without typing. `ScheduleDurationOverlay.tsx:254–284` ignores kit
   `FormulaInput`'s `changed` flag and submits the initial draft on touch.
   Verified the planner with `tsx`: `formatScheduleDuration(30)` → `30m` →
   `{ b: 30 }`. Preview is hidden at line 308. An unset anchor can clear the
   other durations. Track actual user editing for both surfaces, suppress
   untouched previews and writes, preserve Tab movement, and test no undo
   entry on untouched dismissal. Explicitly typing the anchor value should
   still allow intentional replacement across the selection.
3. **Medium · RM-479 — template references can break every inheriting day.**
   In Call Times → Department precalls set Camera to `@dept:Camera`, or link
   two departments back to each other. `CallTimesSettingsModal.tsx:430–440`
   supplies only options; `TimeField.tsx:291–308` falls back to syntax checks.
   The reference parses, but `resolveDepartmentCalls` returned an empty clock
   with `Camera → Camera` in the engine probe. Validate the candidate template
   graph before storing, including missing sources, without requiring a real
   shoot date. Keep the previous valid value and show the path.
4. **Medium · RM-479 — touch quick entry and cancellation.**
   `DurationKeypad.tsx:91–95,170–205` appends to the prefilled draft. Starting
   from 30 minutes, tapping `+20` produces `30m+20` (no planned changes in the
   probe), whereas `+20` produced 50 and 80 minutes. Clear is an extra step.
   Only hardware Escape invokes cancellation; backdrop submits. Give touch
   users a visible cancel action and first-key replacement for digits/operators.
   Verify on touch WebKit with nonempty mixed durations and an invalid draft.

## Evidence and limits

Reviewed the release history, draft/commit paths, duration and call-reference
consumers, formula clipboard wiring and selection-statistics code. Repros above
combine direct engine probes with source tracing; no new visual pass. Earlier
app evidence: lint, 2,478 unit passes; integration 424 passes, 16 skips, six
retry passes (Budget reference editing and five seeded smoke cases). That
build began before `baaa5202`. Kit evidence includes two known desktop/iPad
Tab-focus failures at `glide-native-cells.spec.ts:102`; no all-green kit
claim. Recheck affected paths on repaired revisions, isolate preview builds,
and keep RM-450 visual/zoom/touch and extraction, RM-433 tokenization/parity,
RM-472 remaining scope and RM-479 outstanding device/permission/copy checks
open until verified. No app publication or deployment.

## Worker resolution — 18 December 2026

All four findings are fixed and re-verified; the original verdict above is preserved as reviewed.

1. **Kit RM-466 — fresh confirm required.** Kit commit `7fed556` (tag `v0.2.41`, pushed with `main`): `confirm()` takes a fresh snapshot only from its argument or `getSnapshot()`, returns conflict `unavailable` with status `stale` and zero writes when neither exists or `getSnapshot()` throws, and keeps an existing conflict visible across a retry without fresh state until a fresh recheck succeeds or explicit `refresh()` re-baselines. Added a test covering missing snapshot, lock, changed baseline, refresh, one valid commit and throwing `getSnapshot()`. App pin is v0.2.41.
2. **RM-479 — untouched duration editor cannot overwrite a selection.** `ScheduleDurationOverlay` tracks actual user edits: untouched prefilled fields show no active preview, row cues, offscreen count or live summary, and Enter/blur/backdrop/Tab dismiss through `onDismiss` with zero writes and no undo entry (Tab still moves to the adjacent trigger). Explicitly typing the anchor's own value remains an intentional replacement. E2E covers untouched dismissal plus explicit `45m` selection replacement/one undo.
3. **RM-479 — template references are validated before storage.** `validateTemplateDepartmentDraft` checks the candidate template graph with a neutral structural clock (no shoot date, no stored or previewed fake clock), reporting self-cycles, two-department cycles and missing sources with their paths while preserving the previous value. Wired into both the Call Times modal's Department precalls tab and the Crew template editor's pre-call fields; unit tests cover valid offsets/absolute/live refs, self/two-way cycles, missing source and malformed input, and E2E covers both template surfaces.
4. **RM-479 — touch quick entry and cancellation.** The shared keypad replaces the prefilled draft on the first typed key (digits, operators, H/M), exposes a visible Cancel action on relative and legacy layouts, and commits once. Pointerdown scrim/legacy dismissals swallow the trailing synthesized click (`swallowNextClick`) and keypad buttons act on click so closing never selects the underlying row. Touch E2E covers nonempty mixed durations, untouched backdrop dismissal, `+20`, `50`, invalid draft cancel and one undo; passed on Chromium coarse-pointer and WebKit touch (iPad WebKit project).

### Verification evidence

- Kit: `npm run lint` green; `npx vitest run` 338 passed; `npm run build` regenerated dist; full playground suite 406 passed / 26 skipped with the two known baseline `glide-native-cells.spec.ts:102` desktop+iPad failures and one iPad `overlay-morph` timing flake that passed standalone (`--retries=0`).
- App: pin v0.2.41 (`package.json`/`package-lock.json`, `npm ci`); `npm run lint` green (doc/roadmap/e2e hygiene OK); `npx vitest run` 2,481 passed; targeted strip/touch/template/live-expression E2E green; WebKit touch keypad E2E passed; full `npx playwright test` 430 passed, 16 skipped, 3 retry-flaky green (budget feature creation, new-cast paste guard, scene-sheet prefix completion) with no failures.
- Still open (deferred, not claimed as passed): RM-450 Line/Version extraction + full manual visual/zoom/touch pass; RM-433 auto-tokenization + explicit touch/screen-reader/manual parity; RM-479 physical-device touch (safe areas/keyboard), locked/view-only/offline UI round-trip, offscreen-count assertion, moved-day/copy/print parity; RM-472 remaining scope and app adoption of earlier kit APIs. No app push, merge, deployment or security audit was run.
