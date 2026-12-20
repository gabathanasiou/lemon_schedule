# Performance & Memory Diagnosis — Town - Jason (175 scenes, 270 rows)

Status: **read this before performance/memory work.** Records the measured diagnosis,
the `@perf` harnesses (`playwright.perf*.config.ts`), and the remaining levers.
Date: 2026-08-03 · Branch: `diagnosis/perf-memory-leaks`

## Methodology

- **Static audit**: every `addEventListener` / `setInterval` / `setTimeout` / `requestAnimationFrame` /
  `ResizeObserver` / module cache in `src/` checked for cleanup and boundedness.
- **Dynamic harness** (kept in repo): `e2e/perf-diagnosis.spec.ts` +
  `playwright.perf.config.ts` — runs realistic workflows against the seeded Town
  project, then measures:
  - JS heap **after forced GC** (`HeapProfiler.collectGarbage` + `Performance.getMetrics`)
  - **live DOM** via `document.querySelectorAll('*').length` (the CDP `Nodes`
    metric is a monotonic *counter* of created nodes — it does NOT measure live
    DOM and produces false "leak" signatures; do not use it for verdicts)
  - main-thread cost deltas (Script / Task / Layout / RecalcStyle) per workload
- **Manual tools for follow-up** (Chrome DevTools): Memory panel → heap snapshots
  (filter "Detached" for detached DOM trees), Allocation Timeline, Performance
  panel memory recording with forced GC. Refs: developer.chrome.com/docs/devtools/memory-problems,
  react.dev (memo/context), patterns from this repo's SceneSheet.

## Verdict: NO memory leak in normal workflows

| Round | Heap after GC (MB) | Live DOM nodes |
|---|---|---|
| baseline (Schedule) | 30.8 | 6 941 |
| tab-switch ×2 cycles | 34.7 | 6 941 |
| modals ×3 (print dialog, context menu) | 36.1 | 6 941 |
| edit + undo/redo churn | 41.5 | 6 941 |
| drags ×5 | 42.4 | 6 941 |
| glide cell edits | 22.3 | 93 (glide tab) |
| stripboard nav ×40 | 37.0 | 6 941 |
| 8s idle | 36.9 | 6 941 |

- Live DOM: **+0 nodes** across the whole session. Heap drift is noise + undo
  history; structural sharing keeps undo entries cheap (60 dispatches ≈ no
  measurable extra heap).
- All listeners/timers/RAFs audited have proper cleanup (useMarquee, FloatingTooltip,
  DurationKeypad, PopoutWindow, provider probe interval, auth refresh timer…).
- The earlier "possible leak" signature was a false positive from the CDP `Nodes`
  counter.

## CPU hotspots (the real problem) — measured on 1600×900 headless

| Workload | Main-thread script | Per unit |
|---|---|---|
| 1 keystroke + Enter on stripboard (Edit mode) | **622 ms** first, ~100 ms+ steady | every char dispatches |
| edit churn (16 keys + 32 undo/redo) | 5 611 ms | ~117 ms per dispatch |
| drag ×5 (8 move steps each) | 1 958 ms | ~390 ms per drag |
| stripboard arrow-key nav ×40 | 1 356 ms | ~34 ms per key |
| tab switch (mount/unmount) | 1 471 ms | ~245 ms per switch |
| glide cell edit | 198 ms | ~66 ms per edit (canvas is cheap) |
| 8s idle (permanent timers) | 9 ms | negligible |

### Root cause #1 — every dispatch re-renders the whole stripboard

`ProjectContext.Provider value={{...}}` is a fresh object literal per render
(`src/store/provider.tsx:746`). Every `dispatch` → provider re-render → context
identity change → **all ~40 `useProject()` consumers re-render**, and React.memo
does NOT block context changes. On the Schedule tab that means ~269
`SortableRowContent` (each calls `useProject()` at `SortableRibbon.tsx:76`) +
`StripBlock` + `BoneyardBlock` re-render per keystroke. `sortableRowPropsEqual`
memo only helps when the context hasn't changed (never mid-edit).

### Root cause #2 — per-keystroke dispatches

`CellInput`/`EntityDropdown`/`SelectDropdown` in the stripboard dispatch
`UPDATE_SCENE`/`UPDATE_VERSION` on every character. SceneSheet already buffers
per-field edits and commits on blur (`SceneSheet.tsx` — per AGENTS.md) — the
stripboard does not. 8 chars typed = 8 full-project re-renders.

### Root cause #3 — cloud save re-uploads the whole file

Drive sync (`googleDriveStorage.uploadJson`) sends the **entire project JSON** via
multipart PATCH on every 500 ms debounced save (`provider.tsx:305`). ~180 KB
(and growing) per pause in typing, plus JSON.stringify + localStorage write per
debounce.

## Optimisation list — status as of 2026-08-03 (all merged to main)

1. **Fix the context re-render storm** — ✅ DONE (`opt/context-split`, 85ae1c7)
   - Provider value wrapped in `useMemo` (`provider.tsx`).
   - `useProject()` removed from `SortableRowContent`/`SortableRowScene`/
     `EntityDropdown`; palette, castMembers, breakdownElements, categories,
     dispatch and the row's own `scene` arrive via props; `EntityDropdown`'s
     context fallback replaced by explicit `items` (all callers pass them).
   - `computeRowData` now caches computed rows in a WeakMap keyed by the raw row
     with a computed-field fingerprint, so unchanged rows keep object identity
     across dispatches and the row memo actually hits.
   - New `UPDATE_ROW` action (single-row update without rebuilding row arrays).
   - `SortableContext items` keyed by id-sequence instead of array identity
     (dnd-kit re-renders every useSortable consumer when items changes).
   - Measured: 1 keystroke now **3 ms script, 0 row re-renders** (was ~100 ms
     with the whole stripboard re-rendering). Prod A/B (Town, edit+undo churn,
     2 runs each, same harness): **5 536/5 607 ms -> 3 322/3 325 ms (1.67x)**.
   - Dev-mode harness: edit churn 5 611 -> ~3 325 ms, tab-switch 1 471 -> ~900 ms,
     nav 1 356 -> ~415 ms.

2. **Buffer stripboard cell edits** — ✅ ALREADY DONE (verified, no change needed)
   `CellInput` keeps `localVal` state and dispatches only on blur
   (`CellInput.tsx:166`), so typing never dispatches per character. Confirmed by
   probe: a keystroke is 3 ms / 0 renders; the commit on blur is the only
   dispatch. The original doc claim was wrong.

3. **Cheap per-render wins in row components** — ✅ DONE (part of 85ae1c7)
   Row identity stability + per-row `scene` prop means rows only re-render when
   their own data changed; `entityItemsMap`/`castItems` stay memoized per row
   and only recompute when their inputs change.

4. **Drag / navigation cost** — ✅ MEASURED, no change needed
   Prod profile of a full drag gesture: ~50 ms script total (dnd-kit collision +
   ghost + drop reorder). Arrow-key nav: ~10 ms/key in prod (was never
   context-bound). An RAF-coalescing experiment for `insertBeforeId` showed no
   measurable win (React's Object.is bail already covers identical values) and
   was reverted.

5. **Cloud save debounce / delta sync** — ⏸ SKIPPED by request (cloud unchanged)

6. **Clipboard (-1) rows never pruned** — ⏸ SKIPPED (design decision: repeated
   Cut accumulates until Paste-all; changing to single-buffer semantics needs a
   product decision)

7. **localStorage save** — ✅ VERIFIED FINE: `JSON.stringify` of Town is ~0.3 ms;
   500 ms debounce stands.

8. **Minor cleanups** — ✅ DONE (`opt/cleanups`, c9bc8a2)
   - Removed `window.__dumpSchedule` / `__dumpSectionTotals` debug helpers.
   - `device.ts` 2 s poll interval now skips while the page is hidden and is
     cleared on `pagehide` (keeps background tabs idle on iPad).

9. **Follow-up ideas (not started)**
   - Selector-style `useProjectSelector(fn)` to keep shell components
     (AppHeader, SaveIndicator…) from re-rendering on every dispatch — the
     remaining ~20 ms per commit is mostly the provider -> App -> shell chain.

## Follow-up: stripboard drop storm + row virtualization (2026-08-04, `fix/stripboard-perf-regression`)

### Bug 1 — every drag drop re-rendered the whole stripboard (270 rows)

`handleDragEnd` rebuilt the rows array with `activeVersion.rows.map(r => ({ ...r }))`,
spreading **every** row into a new object. The `computeRowData` WeakMap is keyed by
the raw row object, so a full copy = a full cache miss = fresh `ComputedRow` for every
row = `React.memo` fails on `row` identity for all 269 rows → ~270 row renders,
~480 ms script per drop (measured with the `top-bottom-drag` harness: `renders=270,
compute.misses=269, dispatch=[UPDATE_VERSION]`).

Fix (`useScheduleDrag` + `useStripboardContextMenu`):
- Day swap: conditional `map` — only rows whose `containerId` changes get new objects.
- Row drops: **fractional midpoint orders** (`insertionOrder` in `daybreakUtils.ts`) —
  the moved row gets `(prevOrder + nextOrder) / 2`, **no renumbering**, so every
  untouched row keeps its object identity. Only rows whose computed call times
  actually shifted re-render (the WeakMap fingerprint decides).
- Paste: same midpoint orders, no renumber.
- `renumberRows` (identity-preserving densify) for the rare bulk paths
  (context-menu add/delete, digit-buffer day move, delete-all-daybreaks).
- Legacy data with non-dense orders (Town: `0, 3, 4, 5…`) is why order==index
  renumbering could never preserve identity — midpoint orders sidestep it entirely.

Result: top drop 269 renders → 37 (only rows with genuinely changed call times);
in-section drops ~9 ms.

### Bug 2 — every project is one container, so the day-level render window never virtualized

All rows live in `containerId: 1` (sections = daybreak groups), so ScheduleTab's
day-windowing mounts **all 269 rows always** — the whole ribbon stayed laid out and
painted, which is what made typing/dragging laggy on iPad Safari.

Fix (`StripBlock` + `src/lib/virtualChunk.ts` + `index.css`):
- Rows are wrapped in `.cv-chunk` groups (12 rows) with
  `content-visibility: auto; contain-intrinsic-size: auto 516px` — offscreen chunks
  skip layout/paint; the remembered intrinsic size keeps scroll metrics right.
- `applyChunkVisibility` runs from the scroller's `onScroll` (inside
  `updateRenderWindow`) and force-renders chunks within a 1.5×-viewport buffer
  (`cv-visible`) so fast scrolling never flashes white. `useChunkResize` re-applies
  on window resize (iPad keyboard).
- **IntersectionObserver + rootMargin does NOT work here**: a skipped
  `content-visibility: auto` element reports `isIntersecting: false` even inside
  the rootMargin (verified in Chrome), so the buffer must be scroll-driven.
- Focus/selection render their chunk by definition (they're inside the buffer).

### Bug 3 — pre-existing, unchanged by Aug 3 (verified by A/B against f0b1179)

Per-keystroke typing costs ~2.3 ms/char of main-thread task regardless of position
(identical top vs bottom when the bottom row is visible); the Aug 3 refactor made
toggle/blur faster, not slower. The keyboard-detection heuristic does not fire while
typing in stripboard cells (CellInput's `stopPropagation` blocks the window
keydown listener) — 0 state flips measured.

## Follow-up: Script tab — full-length screenplay (2026-10-15, roadmap 163)

Measured with the Script-tab harness (`e2e/perf-diagnosis.spec.ts`, "@perf script
tab", 4× CPU throttle ≈ tablet-class) against the real production project
"Lair (LOCKED) V17 Copy": 172 scenes · 2 876 script blocks · ~1 750 rendered tag
spans. Before → after:

| Workload | Before | After |
|---|---|---|
| Open the Script sub-tab (wall / script CPU) | 1 030 / 733 ms | 574 / 393 ms |
| Hover tags ×24 | 1 755 ms | 187 ms |
| Select text ×6 (menu) | 954 ms | 273 ms |
| Search typing (6 chars) | 1 573 ms | 567 ms |
| Edit elsewhere while open ×20 (task) | 5 557 ms | 554 ms |
| Add tag (existing element) ×5 | ~530 ms/op | ~205 ms/op |
| Remove tag ×5 | ~615 ms/op | ~280 ms/op |
| Add tag (new element) ×5 | ~560 ms/op | ~300 ms/op |
| Wheel scroll ×40 | 2 983 ms | 848 ms |

(Tag-op walls include driver IPC + fixed waits; the app-side commit/remove is
≈ 30-60 ms/op unthrottled.)

### Root causes

1. `useScriptTagging` re-derived attached + suggestion spans for **every scene**
   on every `project` identity change — an elements × blocks × scenes regex
   cross-product (and one `new RegExp` per element × block).
2. `ScriptSceneText` was not memoized: hover/selection/scroll re-rendered all
   ~2 900 blocks, and `rangesForBlock` filtered the whole document's annotation
   array per block.

### Fixes — invariants to keep

- **Per-scene lazy spans**: `sceneSpans()` (`src/lib/scriptTagging.ts`) is the ONE
  combiner; the hook cache (`src/components/script/ScriptTagging.tsx`) validates
  each entry against the tagging slices (script document, cast, elements,
  labels, suggestions toggle, the scene's own stored array, scene identity).
  **MUST NOT** re-derive the whole document on a project change.
- **Identity-preserving per-scene inputs**: `storedByScene` (stable arrays for
  untouched scenes) + `sceneSpansEqual` output reuse — a tag committed in one
  scene must not change `annotations` identity anywhere else, or the memoized
  document re-renders.
- **`React.memo(ScriptSceneText)`** (`src/components/script/ScriptSceneScript.tsx`)
  + stable props (per-scene span arrays, `NO_ANNOTATIONS` in `ScriptView.tsx`);
  search passes `highlight` only to matching scenes (`matchIndexSet`).
- **Cached word-boundary regexes + lowercase prefilter** in
  `elementOccurrences`/`lowerBlockTexts` — a regex match always implies the
  literal substring, so the prefilter changes nothing but the cost.
- **Foveated chunks**: each scene `<section>` is a `cv-chunk cv-chunk--script`
  (`src/index.css`); `applyChunkVisibility(el, 'rect')` (`src/lib/virtualChunk.ts`,
  two-phase reads-then-writes) runs from the scroller's scroll handler + resize.
  Content stays in the DOM — **MUST NOT** switch this reading surface to
  unmount-based virtualization (breaks find-in-page/selection).
- **Scroll walks**: `updateActive` walks from the current section; `jumpTo`
  re-aligns for a few frames (unrendered chunks above carry estimated heights —
  a single `scrollIntoView` lands short).
- The perf configs set `contextOptions.reducedMotion` like the main suite.

### How to re-run

The harness prefers the project's own screenplay; point it at a heavy project
(or the committed demo seed, which gets a deterministic generated screenplay via
`e2e/perfScriptFixture.ts`):

```bash
LEMON_SEED_PATH=/path/to/project.lemon PLAYWRIGHT_PORT=4173 \
  npx playwright test --config=playwright.perf-prod.config.ts --grep "script tab"
```

## Follow-up: tab / sub-tab switching (2026-10-15, roadmap 263)

Status: fixed — click tasks no longer carry the mount; the pill glide is visible
again. Harness: `e2e/perf-diagnosis.spec.ts`, `@perf tab switch` — measures click →
first frame, click → surface on screen, long tasks, and a **per-frame trace of the
header pill** (intermediate glide frames vs a jump). Run against the prod preview
with a heavy real project:

```bash
LEMON_SEED_PATH="/path/Lair (perf test).lemon" PLAYWRIGHT_PORT=4173 \
  npx playwright test --config=playwright.perf-prod.config.ts --grep "tab switch"
```

Measured (Lair perf test — 172 scenes / 206 rows / 172 script scenes; prod build):

| Workload | Before | After |
|---|---|---|
| Breakdown→Schedule click task | 99ms (long task 95-107ms) | **4-5ms (no long task)** |
| Breakdown→Schedule pill first movement | 176ms after click | **13-17ms** |
| Breakdown→Schedule surface on screen | 104ms (94ms repeat) | 102-120ms |
| Sheet→Script click task | 86ms (long task 65-80ms) | **3ms (no long task)** |
| Schedule→Calendar click task | 43ms | 9-11ms |
| Calendar→Breakdown / Glide→Sheet / Script→Glide | 5-17ms | 4-11ms |

### Root cause

The click handler runs `go(place)` → `setActiveTab(...)`, and React flushes discrete
clicks synchronously — so the newly selected surface MOUNTED inside the click task.
The Schedule tab builds every stripboard row there (~200 rows × row component +
dnd-kit `useSortable` registration + per-cell inline styles ≈ 5.6k DOM nodes). The
pill's own style update and its CSS transition (`useSlidingPill` animates width +
transform) were queued behind that one uninterruptible task: the pill only started
moving AFTER the content was already on screen — which is what "the animation is
missing" looked like (on iPad / dev builds the task is several hundred ms, so the
glide was skipped outright).

### Fix — invariants to keep

- `useLaggingValue` (`src/lib/useLaggingValue.ts`): nav state stays urgent (pill,
  `go`, history, presence publishing); the surface-selecting values (`contentView`
  in `App.tsx`) mirror into the content **one rAF later, inside
  `startTransition`**. React then time-slices the mount, the browser keeps painting
  the pill's glide through it, and the click task stays ~5ms.
  - **MUST NOT** put the pill/nav state, presence publishing, or data-only props
    (targets, indices, categories, popped-out sets) behind the lag — the lag is for
    surface IDENTITY only (tab, sub-tabs, `prodViews` modes).
  - ONE rAF (not two) is deliberate: rAF callbacks run before the frame's
    style/layout/paint, and transition work is a fresh macrotask — the click frame
    always paints first. A second rAF only delays the surface.
  - The outgoing surface is `inert` while the mirror is behind (`<main inert=…>` in
    `App.tsx`). Without it a click in that window can land on the STALE surface —
    the Glide toolbar's Edit/View buttons sit at the same spots as the Schedule's,
    so whole e2e specs failed resolving the wrong one. `inert` also removes the
    stale tree from the accessibility tree, which is what makes role queries wait
    for the incoming surface instead of grabbing the outgoing one.
- Re-run the harness (at least the pill trace) when touching `App.tsx` tab/sub-tab
  state, the `AppHeader` pill, or when adding an `AppTabId`.

### Keep-alive — evaluated, not taken

Repeat visits still pay the full mount (~100ms, same as first). `<Activity>`
keep-alive would leave every visited surface alive, and per the React docs hidden
children "still re-render in response to new props" — our project context changes
on every dispatch/keystroke, so the tax lands on EDITING, the exact area the
earlier perf passes optimized. Not worth it while the mount already runs behind an
already-gliding pill, time-sliced and non-blocking.

## Follow-up: boot & loading (2026-11-13, Modern Web Guidance audit)

Source: [`docs/audits/2026-11-13-modern-web-guidance-perf.md`](audits/2026-11-13-modern-web-guidance-perf.md).
Only the audit's "additive safe" bucket landed here; the structural tab
code-splitting (P1) is still open.

| Change | Where | Invariant to keep |
|---|---|---|
| First-paint shell: a static CSS-only zinc-950 lockup inside `#root` paints before the bundle runs | `index.html` | HTML + CSS only (`script-src` has no inline); React's `createRoot` clears it on the first render — **never** remove it from script, never make it interactive |
| Resource hints | `index.html` (`accounts.google.com`, static), `src/main.tsx` + `src/lib/supabase/client.ts` (Supabase, env-driven) | No `preload` of `gsi/client` (Google versions the URL); keep the count at ≤2 preconnects; new origins still go through `src/lib/csp.ts` |
| `CHANGELOG.md?raw` on demand | `src/lib/changelogData.ts` (one shared promise), `ProjectManagerBoot`, `WhatsNewModal` | The boot lockup renders the version immediately and the newest title when the chunk lands; What's New suspends on a fallback. Never re-import the raw file statically — it re-inlines ~95 KB into the entry chunk |
| Script search deferred | `ScriptView.tsx` (`useDeferredValue` + one lowercased copy of the blocks per document) | The input and the match counter stay urgent; only the scan and the highlight follow the deferred query. Do not defer `activeIndex`/`jumpTo` |
| `useChunkResize` rAF-coalesced | `src/lib/virtualChunk.ts` | One measurement per frame; the rAF runs after the frame's resize step, so the last event of a burst is exact. No debounce timer (it would leave chunks unrendered while the viewport settles) |
| Connectivity probe pauses while hidden | `src/store/provider.tsx` | Only the interval tick checks `document.hidden`; explicit probes (boot, focus, online, visibility return) still run. `no-store` and the 10 s visible cadence stay |

Bundle effect of the changelog split (prod build, 2026-11-13): entry
`4 117.16 kB / 1 200.56 kB gzip` plus a `CHANGELOG` chunk of
`95.15 kB / 32.79 kB gzip` fetched only when the boot lockup or What's New
mounts. Re-measure the search-typing workload with the Script-tab harness
(`@perf script tab`) — it now exercises the deferred scan, so the keystroke
task should be flat and the highlight may trail a frame.

## How to re-run

```bash
npx playwright test --config=playwright.perf.config.ts      # dev server :3001
npx playwright test --config=playwright.perf-prod.config.ts # prod preview :4173
```

## Schedule description blur (RM-453)

`e2e/perf-diagnosis.spec.ts` (`@perf schedule blur`) is the repeatable benchmark for the stripboard
warning-list equality fast path (`SortableRibbon.tsx` memo comparators,
`violationEquality.ts`). It replaces the description through real Edit-mode
input, times 20 warm `blur()` → commit → two-frame paint samples, observes long
tasks only during those samples, and verifies the warning flag count and final
persisted description. Warm-up is logged separately; output is one
`[schedule-blur] result {...}` JSON line with median, p95, min/max and long
tasks.

```bash
npm run build
LEMON_SEED_PATH=/tmp/wonderful-life-assessment.lemon \
  SCHEDULE_BLUR_BUDGET_MS=50 \
  npx playwright test --config=playwright.perf-prod.config.ts --grep "schedule blur"
```

`SCHEDULE_BLUR_BUDGET_MS` is optional; set it to make the median a pass/fail
budget. The companion integration test in `e2e/digit-schedule.spec.ts`
("warning content updates immediately while flag count stays constant") checks
that equal-length warning-list content changes still invalidate the row and
update the violation modal even when the flag count does not change. Compare
runs on the same hardware, seed and build mode; the 2026-12-20 Wonderful Life
results (median 71.4 → 29.5 ms, p95 79.3 → 34.3 ms, long tasks 26 → 0) and
temporary comparator-instrumentation counts are recorded in
`docs/ROADMAP-ARCHIVE.md` item 453.

