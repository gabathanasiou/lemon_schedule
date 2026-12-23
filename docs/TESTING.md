# Testing — Agent Manual

Status: **read this before writing, changing, retiring, or debugging e2e tests.**
`playwright.config.ts` and `scripts/smart-test.mjs` (selection rules in
`src/lib/smartTestSelection.ts`) are the harness; this file is the policy.

## Mental model

1. **The suite is the app's regression net, not a spec of everything.** ~67 specs run
   against the PRODUCTION preview build; canaries (`seeded-smoke`, `debug-bridge`) prove
   the app boots and the agent bridge works. Keep the suite fast and trustworthy.
2. **Two-run cost is the enemy.** A flaky test that fails honestly-works costs an agent a
   baseline investigation. Retries absorb transient flake; chronic flake is **quarantined**,
   not tolerated.
3. **A red run is not proof of a regression.** Answer "was it me?" from the smart-test
   selection + a baseline run — never by `git checkout` (which destroys uncommitted work).

## Test sizes & the pyramid

The industry model (Google's *test pyramid*, ~70% unit / 20% integration / 10% e2e)
exists because feedback must be **fast, reliable, and failure-isolating**. This repo has
all three layers, but e2e is still over-weighted — every logic bug pays a browser boot.

| Size | Here | Use it for | Cost |
|---|---|---|---|
| **Small / unit** | Vitest — `npm run test:unit`, `src/**/__tests__/*.test.ts`, node env; coverage guide `npm run test:unit:coverage` (scoped to `src/lib/`) | Pure logic: `daybreakUtils`, `callTimes`, `reportBlocks`, `elementLinks`, `rulesEngine`, `legacyMigration`, import parsers (`parseSex`), `sceneNumbering`, … | ~ms, hermetic, pins edge cases |
| **Medium / integration** | e2e specs driven by the debug bridge (`dispatch` → assert state, minimal DOM) | One surface + its state: a day-manager section, a report block, links propagation | seconds |
| **Large / e2e** | canaries + cross-surface flows + real browser behaviour | Boot, persistence round-trip, drag/Glide canvas, print pagination, overlay morph, iPad/pen, focus/CSS | tens of seconds, flaky-prone |

**Rule of thumb:** if a bug can be reproduced without a browser, it belongs in a unit
test; then keep ONE e2e test proving the feature is wired end-to-end. Never assert the
same behaviour at both layers — when you move a case down, **retire the e2e case**.

**Rebalancing (ongoing).** `e2e/` is capped, so moving logic down is how the suite grows
sustainably. A test is a conversion candidate when it only dispatches + inspects state
via `window.__lemonSchedule`; the browser boot is pure overhead. Before converting,
check the logic lives in an importable `src/lib/` module (not buried in a hook/component
— extracting it is the real work); then write the Vitest case and delete the e2e case.
Browser-bound behaviour (canvas geometry, print/pagination, overlay morph, iPad/pen,
focus/CSS) stays in `e2e/`.

**Second pass (roadmap 295, 2026-10):** the `SET_SCRIPT_DOCUMENT` baseline rotation →
`src/lib/__tests__/scriptDocumentStore.test.ts`; the days-off span walk + the section-date
cursor → `daysOffSync` / `daybreakUtils` (`computeRowData`) unit tests; one duplicate
linked-elements case retired (caps 283 → 280, `scripts/check-doc-budget.mjs`). Tests that
*look* dispatch-only but must stay: `debug-bridge.spec.ts` (the browser bridge IS the
subject — it cannot exist in node) and cross-surface propagation proofs (crew-link
warnings in the Day Manager, per-user design prefs surviving reload).

**Browser-only APIs block node unit tests.** `parseMsd` uses `DOMParser`, so its golden
test stays e2e (or needs a jsdom environment). `parseSex`/`exportSex` are pure and are
unit-tested against the same fixtures.

## When to add a test (rubric)

Add a test when it changes a future decision — i.e. a reasonable change could break it
without anyone noticing. Concretely, add one when:

1. **New user-visible behavior** or a new invariant (daybreak ordering, call-time chain,
   link propagation, paginator). One focused spec/test, seed-agnostic.
2. **A bug fix** — a regression test that fails before the fix and passes after
   (especially anything that already slipped past the suite).
3. **A hard-won edge case** (date-cursor skipping statused dates, `mod 24` wrap,
   fractional-order identity) — cheap insurance.

Do **not** add a test when:

- **The user can confirm it by looking.** This is the most common mistake: adding a
  Playwright spec for something a glance catches — a new item in a dropdown/menu/palette/
  toolbar, renamed labels/copy, an icon, a color/spacing tweak, a fixed-list order, "the
  panel opens". Writing a browser test for that is pure cost (slower suite, more flake,
  another thing to maintain). **STOP and hand the user a numbered manual check instead**
  (§Manual verification).
- It asserts **implementation detail** (a CSS class, internal state shape) rather than
  user-visible behavior — it will break on every refactor and teach nothing.
- It **duplicates** an existing spec's coverage (extend the existing test instead).
- It's a **one-off probe** for an investigation. That's a scratch file, not a spec —
  delete it, don't commit it (the retired `probe-*`/`edit-toggle-*` specs are the cautionary tale).
- It can only "pass" by sleeping (`waitForTimeout`) — make it deterministic or don't add it.

## Manual verification (the user has eyes)

When a change is visually verifiable, **do not write a test — ask the user to verify it.**
End the task with a short, numbered check (exact clicks + expected result), and keep it
copy-pasteable. Example:

> **Please verify manually (~30s):**
> 1. Open Production → Day Manager → the ⋯ menu.
> 2. Confirm "Import DOODs" sits above "Export DOODs".
> 3. Click it — the file picker opens.

Automate **only** when a silent break is plausible — i.e. the user *couldn't* tell from
looking: data loss, a wrong computed value, persistence/round-trip, cross-surface
propagation (one edit must appear on another surface), or geometry that only fails at
scale. If in doubt, prefer the manual hand-off.

## Selector strategy (keeps tests from drifting)

Prefer, in order: `getByRole`/`getByLabel`/`getByText` → `getByTestId`/`TEST_IDS`
(`src/lib/testIds.ts`) → `[data-*]` → **last resort** `locator('.class')`. Class selectors
are the #1 documented drift cause here (`docs/KNOWN-TEST-FAILURES.md`).

- **Stable app classes ARE a contract** in the reports designer (`.block-chrome`,
  `.report-table-cols`, `.ui-menu`, `.report-zone[data-zone-list]`, `[data-block-id]`) —
  the canvas has no natural roles. Using them is fine; renaming one is a breaking change.
- **Never add these** (the lint warns on them): inline-style (`[style*=…]`), utility-class
  (`locator('div.flex-…')`), parent (`locator('..')`), `[class*=…]`. Target the canvas via
  `data-testid="report-canvas"` (`TEST_IDS.reportCanvas`).
- When a component has no stable hook, add a `TEST_IDS` entry + `data-testid` rather than
  a structural selector.

## Targeted reruns

After a broader run, **rerun only the affected cases for a straightforward,
isolated fix**. For example, if restoring the accessible name “View columns”
addresses three failures, run those three cases by `file:line` or `-g`.
Keep the earlier passing results. Run lint as usual.

Expand coverage if the fix changes shared behavior, touches data or persistence,
or the impact is uncertain. Follow rule 7 for the initial verification of that
work. Report what passed, what failed and what never ran. A targeted pass
doesn't turn an interrupted or incomplete run into a full-suite pass.

The same rule applies to the UI kit and custom Glide fork. Keep required
drift checks and verify affected consumers in their own runtime. For Lemon,
run `node scripts/glide-fork-drift.mjs --verify ../lemon_schedule` **from
the UI kit checkout** when checking vendor parity. A targeted rerun in the
kit cannot establish that Lemon's additional patches work.

## Harness facts

- **CI runs no tests** — local gates suffice. `.github/workflows/deploy.yml` only
  builds/deploys to Pages. Run `npm run lint` + `npm run test:unit` + the Playwright
  checks appropriate to the change (AGENTS.md rule 7 and §Targeted reruns).
- `playwright.config.ts`: prod-preview webServer on :3001, `reducedMotion: 'reduce'`,
  `retries: 1` locally / `2` on CI, `trace: 'on-first-retry'`, `grepInvert: /@perf|@quarantine/`.
  Every run OWNS its server (`reuseExistingServer: false`): a busy port fails fast with
  "http://localhost:`<port>` is already used" instead of silently testing a foreign server
  (the old failure: `npm run dev` fell back to :3001, the suite reused it, prod-chunk waits
  timed out). `npm run dev` is `--strictPort` now too, so it fails loudly instead of falling
  back. `PLAYWRIGHT_PORT=<n>` picks the port; `PLAYWRIGHT_DEV=1` runs the dev server.
- **Parallelism**: each worker is a full Chromium, so N workers pins ~N cores and spins
  the laptop fans. The config defaults to **5 workers** (clamped to the core count) —
  the proven baseline. 7+ pins most of the CPU and ramps the fans; 8 is a bit faster
  when you don't mind the heat. Raise deliberately:
  `PLAYWRIGHT_WORKERS=8 npx playwright test`. Heavy contention also raises flake risk
  (morph/canvas specs).
- **`fullyParallel: true`** — tests run in parallel across workers even within one spec
  file (fresh context per test; the few order-dependent specs opt out with
  `test.describe.configure({ mode: 'serial' })`). Better load balancing, ~12% shorter
  wall time at the same worker count.
- **Duration**: a custom reporter (`scripts/pw-duration-reporter.mjs`) prints
  `[timing] N tests in Xs across W worker(s)` on the final line, so runs are comparable.
- **`npm run test:smart`** runs `tsx scripts/smart-test.mjs` (the `tsx` devDependency keeps the
  documented Node floors supported while the typed selector imports `src/lib/smartTestSelection.ts`).
  Rules map changed files → specs/checks; it always adds the canaries and prior failures
  (`.last-run.json` Playwright test IDs → files, resolved via `--last-failed` before the no-change
  exit; legacy file paths accepted). `ALL`-marked core files force the full suite. Worker/room
  paths route to explicit separate checks printed as `check:<id>: <command>` — `worker-types`
  (`npx tsc -p workers/rooms/tsconfig.json --noEmit`) and `room-probes`
  (`npx playwright test --config=playwright.rooms.config.ts`). PDF sources map to the report
  output specs (`report-page-breaks`, `report-pagination`); the PDF owner's real-download spec
  should be added to `PDF_OUTPUT` when it lands. `--list` prints the selection; `--full` runs the
  full suite plus any changed/prior checks; `npm run test:full` = full suite.
- `@perf` tests (timing/memory harnesses) and `@quarantine` tests are excluded from the
  default suite. Run them explicitly: `npx playwright test --grep @perf` /
  `--grep @quarantine`; perf configs: `playwright.perf.config.ts` / `playwright.perf-prod.config.ts`.
- **Rooms suite** — `npx playwright test --config=playwright.rooms.config.ts` (roadmap 246).
  Specs live in `e2e-rooms/` (outside the capped default suite); the config adds the local room
  worker as a second webServer via `tools/rooms-dev.mjs` (reused when one already runs — parallel
  dev servers share ONE worker) and bakes `VITE_ROOMS_URL` into the app build. Today it runs the
  two probes (`workers/rooms/test/room-probe.ts` + `room-client-probe.ts`, no Supabase needed);
  future real-account UI specs belong here, not in `e2e/`.
- iPad touch/keyboard specs are gated to `playwright.ipad.config.ts` (webkit iPad project).
- iPhone portrait touch specs are gated to `playwright.iphone.config.ts` (webkit iPhone 14 Pro
  project, `testMatch` = `e2e/iphone-touch.spec.ts`; the phone shell replaces the desktop suite).
  The kit's mirror is the playground `#touch` page + its `iphone` project. Playwright's WebKit is
  not iOS Safari: it does NOT emulate the native "first tap applies `:hover`, the click defers to
  the second tap" model, so those specs assert one-tap behavior + the hover preconditions; the
  deferral itself stays a device check.

## Rules (MUST NOT)

1. **Seed-agnostic specs.** Resolve cast/dates/elements/counts from the debug bridge
   (`seedLeadCast`, `seedDayDates`, `seedElement`, `activeCalendar`, `seedTitle`) — never
   hardcode the seed's content. The seed is the committed `e2e/fixtures/seed.lemon` (a
   hermetic demo project; override with `LEMON_SEED_PATH`), so it can be swapped without
   editing specs.
2. **Web-first assertions.** Prefer `expect` / `expect.poll` / `waitForFunction` /
   `toBeVisible` over `waitForTimeout`. Only true interaction pacing (drag settle, canvas
   repaint, morph) may use a timeout, with a comment saying why.
3. **Debug bridge over DOM/localStorage** for state reads — sync, no debounced-save waits.
   `waitForPersistedProject` when persistence itself is under test. A persisted project
   string is `gzip/base64` (roadmap 124) — decode it with
   `window.__lemonSchedule.decodeProject(raw)`, never `JSON.parse` (legacy plain entries
   decode too).
4. **One spec base name per feature**, registered in `src/lib/smartTestSelection.ts` RULES. A spec
   not in the map is an orphan: `npm run lint` fails (see `check-doc-budget.mjs`).
5. **Never `git checkout` / `git stash` to test a baseline.** Use `npm run test:baseline`
   (throwaway HEAD worktree) — see below.
6. **Never leave a chronically flaky test retrying forever.** Quarantine it (tag + registry).
7. **Retire dead specs.** A spec for removed behavior (or one pinned to a removed helper /
   selector contract) is deleted — git preserves it. Don't accumulate editorially-dead tests.

## Flake policy

- **Transient** (passes on retry): record spec/title, failing assertion and retry outcome in the run handover. Don't rerun just for a clean log. On recurrence, update the watchlist here with evidence. Check reachability from the diff before attributing a failure; never waive a red run because a title matches.
- **Retry watchlist** (not quarantine; no extra reruns to populate it):
  - 2026-12-16, RM-334 package B, two separate full runs: `e2e/locations.spec.ts` · “address cell pin opens the shared picker…” (test :353, assertion :472) expected `12 Main Street`, received `Bailey House Final`; retry 1 passed both times. Cause unconfirmed. On relevant work inspect the address edit/commit sequence and trace before changing waits. Distinct from old Locations layout failures.
- **Chronic** (fails on repeated runs, unrelated to the current diff):
  1. Tag every test in the spec `@quarantine` (or the single test) — excluded from the default
     suite immediately.
  2. Record it in the **Quarantine registry** below: spec · test · why · date · owner.
  3. File/fix or delete it. A quarantined test that nobody fixes is technical debt with a name.
- **Known drift causes** (from `docs/KNOWN-TEST-FAILURES.md`): `wrapValue` entity cells are
  `<textarea>` (not `<input>`); kit menu/popup rows are `[role="option"]` / `.ui-item` (not
  `<button>`); tall content needs `scrollIntoViewIfNeeded()` before coordinate clicks; the
  viewport is 1280×720; seed data the app expires (trash entries age out via the 30-day TTL
  on load — the spec creates its own, `e2e/trash-restore.spec.ts`). **Glide overlay editors
  must be opened through `openGlideCellEditor()` (`e2e/helpers.ts`)** — select the cell,
  wait for the committed selection (`selectGlideCell`/`waitForGlideCellSelected`; needed by
  the typing/`editOnType` flows too), then a paced double-click that hands back a focused
  editor; `{ select: false }` for a drag-selected cell. Bare `mouse.dblclick` races Glide's
  activation check (§E) — the editor silently never opens or remounts.

### Quarantine registry

| Spec · test | Why | Since |
|---|---|---|
| `e2e/crew-glide.spec.ts` · `add via add-row, create roles in cells, sort, go-to-manager, CSV round trip` | Chronic picker-commit-path flake (KNOWN-TEST-FAILURES §F): role Category multi-select drops/reorders commits (`line291 roleCats cast/set`, `line166 names ['ZED ZED','']`); pre-existing on clean HEAD, quarantined until the picker commit path is fixed | 2026-12-15 |

## "Was it me?" workflow (red run)

1. **Did smart-test select it?** If the failing spec isn't in `npm run test:smart -- --list`,
   your change can't reach it — it's pre-existing/flaky. Don't chase it.
2. **Re-run just that spec** (`npx playwright test e2e/<spec>.spec.ts`). The retry often clears it.
   - **Port-collision symptom** (roadmap 200): `glide-first-edit` times out waiting for the prod
     overlay chunk (`…data-grid-overlay-editor-<hash>.js`) → something else owns the port
     (historically a `npm run dev` that silently fell back off :3000). The run now fails fast with
     "http://localhost:`<port>` is already used" instead; find the process with `lsof -i :3001`
     and stop it, or run on another port (`PLAYWRIGHT_PORT=3011 …`).
3. **Baseline it without touching your tree**:
   `npm run test:baseline -- e2e/<spec>.spec.ts`
   Runs the spec against a clean `HEAD` worktree (symlinked `node_modules`). Fails there too →
   pre-existing; passes there → your diff. (Also: `SMART_BASE=<ref> npm run test:smart` diffs a branch.)
   - **Specs must navigate via baseURL** (`page.goto('/lemon_schedule/')` — never a literal
     `http://localhost:…` URL; the 2026-10-16 sweep removed the last 37). A hardcoded port
     would `ERR_CONNECTION_REFUSED` under `test:baseline`, which runs on an isolated
     `PLAYWRIGHT_PORT` — and defeats `PLAYWRIGHT_PORT` isolation generally.
4. **Read the trace** from the first retry (`test-results/**/trace.zip`) before guessing.
5. Only if it's genuinely yours: fix it; if it's flaky, quarantine it (above) in the same change.

## Adding a spec

Adding is **deliberate, not automatic** — e2e is the expensive layer. There is **no test-count
cap** (roadmap 360); the **spec-file** cap stays (**≤ 72 specs**, enforced by `npm run lint`).
Keep the suite lean by judgement: update an existing test before adding one, and add a test only
when a silent break is plausible (data loss, wrong computed value, persistence). When a new case
is needed, in order of preference:

1. **Extend an existing spec** in the same area — don't create a near-duplicate file.
2. **Extend an existing test** in that spec — a second assertion beats a second `test()`.
3. **Push the logic down to a unit test** (`npm run test:unit`) — a missed edge case usually
   belongs there, not in the browser.
4. **Merge** two tiny single-test specs for the same surface into one.
5. Only if the behavior is genuinely new and UI-wired: add the case (and a spec only when no
   existing file fits). Never append tests speculatively — the reviewer's question is “which
   silent break does this catch?”.

Never test the same behavior at two layers (unit + e2e). Retire a spec when its behavior is gone
(git keeps it); quarantine chronic flake rather than silently deleting coverage.

Mechanics for any new spec:

- Use the shared seed helpers (`openSeededProject`, bridge getters). Keep it under ~300 lines.
- Register its base name in the matching bucket in `src/lib/smartTestSelection.ts` (orphan specs fail lint)
  and, if it guards a new module, add a RULES entry mapping that module → the spec (or `ALL` for core).
- `npm run lint` must pass; run the spec + canaries before done.

## Verification

1. `npm run lint` — tsc + `scripts/check-doc-budget.mjs` (doc budget, roadmap open-only,
   unique archive ids, **no orphan specs**).
2. The touched spec(s) + the two canaries: `npx playwright test e2e/<spec>.spec.ts`.
3. Full suite for logic/store changes; follow §Targeted reruns for isolated follow-up fixes.

## On-device debugging (real iPhone / iPad)

Playwright's WebKit cannot reproduce iOS's tap-to-hover click deferral, its
native gesture slop, or dropped clicks. When a bug only happens on hardware,
record it instead of guessing:

1. Open the dev server **on the device** (same Wi-Fi):
   `http://<mac-ip>:3000/lemon_schedule/?menutrace=1` — the query is the consent,
   per visit (`localStorage.LEMON_MENU_TRACE='1'` also enables it). A purple
   `menu trace ●` badge means it is recording.
2. Reproduce the failure at your normal speed; tap the thing a few times.
3. The agent reads `${TMPDIR}opencode/lemon-menu-trace.log` (JSONL; the Vite
   plugin appends each batch). Records include every pointer/click/focus with
   its target (`role`, text, `data-presence-anchor`), `elementFromPoint`, the
   Edit button's state, `body` pointer-events, **long tasks** and **frame gaps**
   — enough to tell a dropped click from a blocked main thread.

Implementation: `src/lib/menuTrace.ts` (dev-only recorder, no product code) and
the `menuTraceIngest` plugin in `vite.config.ts` (POST `/__menu-trace`). Keep
both when adding touch features — this is what found the roadmap-338 class
(ghost clicks, stale toolbar gestures, dropped clicks with no reflow).

**Vite cache is PER PORT** (`node_modules/.vite-<port>`): after changing a
file-installed kit (or anything under `node_modules`), clear **every** cache —
`rm -rf node_modules/.vite node_modules/.vite-*` — and restart the server. The
symptom of a stale one is precise: the fix exists in `node_modules` but the page
still runs the old bundle (a class list or an import that should be there isn't).
