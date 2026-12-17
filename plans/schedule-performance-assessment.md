# Schedule responsiveness — It's a Wonderful Life

## Verdict

**Yes, in bursts. Fix warning-list churn first. Keep the current stripboard.**
Typing and scrolling felt cheap by desktop frame measurements. Leaving a description field,
lifting a strip, and coming back from Calendar are different: all showed real waits in production.
With the project's six rules, one description edit changed warning references on **118 of 206**
strips even though no warning text or data changed. Chromium preview commits took 85–106 ms
versus 31–39 ms in a temporary rules-off control. Keep the rules; reuse equal results.

Development exaggerates the problem. It doesn't explain away WebKit's roughly half-second
Schedule mount, or Chromium's drag long tasks. No evidence here implicates HMR updates, cloud
sync or peers. Confidence is high in the local warning effect, moderate in the timing ranges,
low in extrapolation to a phone. Don't fund a new grid, virtualizer or store on this evidence.

Assessment of `96006ff6`, `feature/361-wave3-pay`, kit 0.2.31. Local file, no collaborators.

## Evidence

One JSON inventory of `/tmp/wonderful-life-assessment.lemon`, copied from Downloads.
Counts below are from the saved file, before migration, not the repository fixture.

| Measure | Value |
|---|---|
| File | 268,695 bytes (262.4 KiB) |
| Scenes / pages | 146 / 147 3/8; strip 133 / 117 4/8 (sum of scene pageCount in eighths) |
| Active rows | 219: 206 on strip, 13 Boneyard scenes |
| Strip extras | 12 notes, 30 breaks, 31 daybreaks including pinned opener |
| Cast / other elements | 59 Board IDs; 371 records across 15 populated breakdown keys |
| Designs | 1 saved ribbon (2 rows), 7 report designs; 7 legacy sceneRibbon entries |
| Versions | 1 live schedule, 4 in version trash, 1 calendar; 6 rules |

The loaded bridge reported **30 production sections** (Chromium preview, one `getRows()` excluding pinned).
The last two scenes on the strip follow the last closing daybreak. Strip membership isn't a dated-day count.

### Run A — observed, milliseconds unless stated

macOS, Playwright headless desktop, 1600×900, default motion, mouse, no throttling.
C = Chromium 149.0.7827.55; W = WebKit 26.5 (not mobile Safari).
Fresh Vite production output under `/tmp` on :43162; :3012 verified by server working directory.
One disposable context per column. Local storage seeded per `e2e/helpers.ts:80–103` plus LEMON_AGENT.
No Drive, import dialog, network sharing, extensions or HMR edits. The project opens in Breakdown.

| Probe (n per column) | C preview | W preview | C dev |
|---|---:|---:|---:|
| Fresh navigation → project title visible (1) | 392 | 377 | 598 |
| Project click → Breakdown grid (1) | 616 | 516 | 550 |
| Breakdown → first Schedule row (1) | 283 | 567 | 738 |
| Calendar → Schedule (3, chronological) | 240/235/217 | 509/465/422 | 424/603/415 |
| Schedule → Calendar (3) | 115/113/112 | 263/229/232 | 249/159/157 |
| Raw JSON.parse mean (50, warm) | 0.72 | 0.72 | 0.64 |
| Document / first strip block descendants (1 census) | 6438/5946 | 6438/5946 | 6443/5946 |
| Mounted strip rows / chunks / forced visible (1) | 206/18/4 | 206/18/4 | 206/18/4 |
| Scroll median / p95 / max (120 intervals) | 8.3/14.6/17.1 | 16/24/26 | 8.2/30.7/112.7 |
| Intervals >33.4 ms (of 120) | 0 | 0 | 1 |
| Row-area clicks (4, range) | 24–53 | 48–92 | 32–162 |
| ArrowDown (5, range) | 14–18 | 49–49 | 30–36 |
| Context menu (1, commands confirmed) | 54 | 185 | 77 |
| Drag pickup / 10 moves / release (1 reorder verified) | 114/123/74 | 170/74/117 | 391/174/166 |
| Edit toggle / click duration (1 each) | 79/98 | 150/119 | 102/310 |
| Chromium long tasks: first Schedule / pickup / drop (1 each) | 50/92/59 | unavailable | 289/372/156 |

Navigation starts at browser time origin. Other action windows start **before** Playwright input,
include locator/actionability overhead, wait for the destination selector on navigation, then two rAFs.
These are neither React CPU times nor INP. A key can be fast even when two frames take 33 ms.
Clicks used fixed offsets; arrows are input probes, not assertions of selection correctness.
Long tasks are delivered PerformanceObserver entries within the window, not a complete trace.
Scroll wrote scrollTop once per rAF over 8,902 px down and back, after a DOM/text census that may
have warmed layout. This tests scheduling, not actual pixel delivery, blank frames or touch momentum.
Fresh context ≠ cold OS/server cache. Project-open includes migrations and initial grid; no isolated hydration timing.

### Run B — separate fresh contexts, same environments and units

For Schedule only, time starts at the captured button click, excluding Playwright's pre-click wait.
Other actions use Run A's windows. Run A stopped at an incorrect `synopsis` selector; this run
used the actual `description` field, read back the typed value and verified it in project state.

| Probe (n per column) | C preview | W preview | C dev |
|---|---:|---:|---:|
| First Schedule from click (1) | 248 | 489 | 705 |
| Return from click (3) | 223/184/185 | 393/451/431 | 421/589/390 |
| Enter → duration focus confirmed (1) | 39 | 80 | 107 |
| Pickup / release (1 verified reorder) | 116/78 | 174/113 | 247/274 |
| Description key range (8 individual keys) | 14–22 | 31–38 | 13–16 |
| Blur → committed (1) | 95 | 111 | 313 |
| Cast menu (1, 59 options) | 71 | 163 | 94 |
| Resize to 1100×700 (1 desktop resize) | 42 | 25 | 45 |
| Pinned call change (3, bridge) | 82/32/32 | 79/49/49 | 182/124/101 |

Call changes used `getProject`, `getRows`, synchronous `UPDATE_ROW` for 07:00/01/02.
Includes snapshot cloning and first post-resize work; not a daybreak insertion or timing of the input itself.
Menu timings don't guarantee the final animation frame. No dedicated modal timing.

### Controlled commit check — strongest finding

Chromium preview, same desktop settings, one more isolated context. After a short first-scene
drag, enable Edit, activate duration, replace the description with unique equal-length strings,
pause 300 ms and blur. Confirm each edit via the bridge. Change only rules between blocks
in this disposable project via `UPDATE_PROJECT`, allow 500 ms, restore the original six.

| Rules / n | Blur windows ms | Long tasks ms | Rows with changed wrapper props / new warning references |
|---|---|---|---|
| Original / 2 | 106, 95 | 90, 81 | 119 / 118 each |
| Empty / 4 | 31, 36, 39, 38 | none observed | 1 / 0 each |
| Restored / 2 | 94, 85 | 81, 76 | 119 / 118 each |

Diagnostic only: walked React's current root before/after each blur, matching strip row DOM IDs
to parent memoized props. Compared the three warning props by identity and serialized value
outside the timed window. **Zero** changed warning values across all eight commits.
An independent four-blur run with rules also gave 119/118 every time (91–101 ms).
Counts are changed prop objects, not profiler render counts. Private React fields are version-specific;
don't ship this instrumentation. Removing rules also removes evaluation and flag UI, so the gap
is not a promised saving from memoization. No application code was patched for the comparison.

### Historical context

Town – Jason (175 scenes/270 rows) in `docs/PERF-DIAGNOSIS.md:45–55,138–189` measured
script time, including ~390 ms/drag and ~34 ms/arrow before fixes. Its separate drop storm
was ~480 ms with 269 cache misses; the fix brought top drops to 37 renders and some drops to ~9 ms.
Different seed, operation boundaries, builds and counters: don't compute speedups from these tables.
`plans/schedule-performance-optimization.md:48–81` predates today's chunking; its projected gains
aren't measurements here. The similarly named file isn't under `docs/` in this checkout.
Recent history includes boot work (`fddc928f`, `4dbcc2bd`) and resize coalescing (`6c0d1995`).
`docs/KNOWN-TEST-FAILURES.md:328–395` records timing-sensitive tests including overlays, not proof
of a Schedule regression. No bisect or old-build A/B was performed.

## Ranked findings and smallest useful changes

Paths below are relative to `src/`; component paths omit `components/`.

### High — leaving a field rebuilds unchanged warnings (high confidence, small–medium effort, moderate risk)

`CellInput.tsx:187–219` buffers text; `SortableRibbon.tsx:142–181` commits.
`store/actions/schedule.ts:107–118` correctly replaces one scene, changing the scenes array.
`StripBlock.tsx:219–259` checks sections and creates new lists for daybreaks, next headers and scenes.
Both `SortableRibbon.tsx:44–64,717–740` comparators treat new lists as changes.
Here 87 scene, 30 section and 30 next-section props changed on overlapping rows in the four-blur run.
The resulting pause can feel like the *next* click was slow.

First trial: one shared warning-list equality helper in both comparators, reference fast path,
then ordered comparison of every `types.ts:401–410` field including detail, cast, container and
ordered `sceneIds`. Alternatively retain equal lists at the producer if profiling favors that seam.
Choose one. Test actual changed flags, tooltips and modal detail. Never compare only count or rule ID,
skip rule checks on edits, stringify in render, or ignore warning props. Keep real updates immediate.

### High — revisiting Schedule pays the full mount (high confidence, medium effort, high rewrite risk)

`App.tsx:909–927` deliberately paints navigation ahead of content. `ScheduleTab.tsx:628–666,1550–1587`
windows containers, not production days. `StripBlock.tsx:277–323` mounts all 206 rows.
`SortableRibbon.tsx:849–875` registers sorting; `ribbon/SortableRowScene.tsx:34–67` derives merge
groups, hidden cells and spans for each scene from the same design. Offscreen CSS can't skip React creation.
Dev uses StrictMode (`main.tsx:36–42`, `vite.config.ts:128` standard React plugin); no isolated StrictMode A/B.

Profile mounts before further work. If material, derive invariant cell positions once per immutable
ribbon via `lib/mergeGroups.ts:11`, keeping values, colors, selection and font sizing per row
(`lib/ribbonUtils.ts:64`, `SortableRibbon.tsx:489`). Check designer parity (`ribbon/RibbonLivePreview.tsx:53–90`).
Don't cache rendered elements or keep hidden tabs subscribed. Preserve the one-frame transition,
urgent pill/history/presence, inert outgoing surface and popout targets.

### Medium — drag has expensive edges (high confidence in hitch, medium in cause, high change risk)

Drag the first duration cell down ~158 px. `schedule/useScheduleDrag.ts:52–121,175–204` sets moving IDs,
updates the insertion target, clears drag state and commits midpoint ordering. `ScheduleTab.tsx:610–626`
temporarily removes moving rows. Index-keyed 12-row groups (`StripBlock.tsx:287–319`) shift boundaries.
In one C preview identity probe, 205 rows remained on pickup; **17** had different DOM nodes for
the same IDs. Ten moves replaced zero more; release had 206 rows, 18 new versus pickup including the return.
This is distinct from copying every raw row. Collision measurement and sortable context may also cost time.

Recheck after warning stabilization. Trace geometry reads versus React work before changing grouping.
Keep stable ID-sequence items, live drop targets, pinned guard, cancellation, held-row release,
multi-row order and start/end/in-row ghosts. `schedule/ScheduleOverlays.tsx:116–120` already disables
drop animation. Don't suspend the board during drag, defer the actual commit or remove touch activation guards.

### Medium — Enter broadcasts focus twice (high structural confidence, small effort, low risk)

`schedule/useScheduleKeyboard.ts:246–260` sets focus; `ScheduleTab.tsx:420–423` clears it after 3 s.
`StripBlock.tsx:333` passes the same ID to every row; `SortableRibbon.tsx:50,726` rejects both changes.
Dev recorded 90 ms at Enter and another 188 ms task during the 3.2 s wait; no preview Chromium
long task in that sample. The later task isn't conclusively attributed. Ordinary arrows use a different path.
Pass the ID only to its own row, otherwise null. Verify Enter, Shift+Enter, note/break fields, Escape,
focus expiry and announcements. Don't remove focus from equality checks.

### Low — repeated derivation, scroll and collaboration (source leads, unproven savings)

`ScheduleTab.tsx:87` and `StripBlock.tsx:168` separately call `lib/useDaybreakSections.ts:13–47`.
`ScheduleTab.tsx:711–761` also checks warnings for the toolbar, including trailing content.
Scene searches recur at `lib/daybreakUtils.ts:247`, `lib/rulesEngine.ts:39–161`,
`StripBlock.tsx:323` and `SortableRibbon.tsx:120–128`. Only if sampled hot, share the hook result
downward or index scenes by identity and sheet position. Don't merge trailing and closed-section semantics.

`lib/virtualChunk.ts:38–68,79–96` batches geometry reads before writes and coalesces resize.
Keep `index.css:315–322` intrinsic sizing and the scroll-driven 1.5-viewport buffer; IntersectionObserver
root margins missed skipped chunks historically. No reason to debounce scroll or unmount focused rows.
`ScheduleTab.tsx:326–346,1550` notifies follow; `lib/supabase/usePresenceScrollSurface.ts:75–92`
gates inactive sessions. `PresenceOverlay.tsx:194–232` measures and animates peer markers separately.
Profile with actual peers before tuning. Toolbar menus (`schedule/ScheduleToolbar.tsx:169–209`),
context actions (`schedule/ScheduleContextMenu.tsx:64–104`) and `schedule/ScheduleModals.tsx:65`
show no demonstrated independent bottleneck. Leave shared overlay behavior alone.

## Decision and guardrails

### Architecture handoff — three independent changes, each reversible

1. **Edit:** use the shared ordered warning comparison above at both memo boundaries, then scope
   focus independently. Measure blur with all six rules. Neither optimization avoids a fresh mount.
2. **Return:** `ScheduleTab` owns one `useDaybreakSections` result; pass the needed slices to
   `StripBlock`. Derive the scene ribbon layout once per design, shared across rows. A mount-local
   memo saves repeated work within a visit; it does not retain a board across visits. Measure click
   → correct saved/target row visible and interactive, not just pill feedback or first DOM insertion.
   If React creation still dominates, prototype staged mount **only**: retain chunk shells, fill the
   restored viewport + buffer first, then adjacent chunks in interruptible batches. Use measured
   heights keyed by version, row sequence, design and width; fall back to full mount on uncertainty.
   Cancel stale work on navigation. Reject if immediate drag, keyboard jump, find, follow or popout
   can encounter missing targets, scroll drift or delayed interaction. No permanent partial DOM.
3. **Drag:** `StripBlock` should trial grouping the full ordered IDs **before** filtering moving IDs
   within each chunk. Pass unfiltered membership separately from `ScheduleTab`; retain the existing
   filtered sortable sequence and ghost positions. Keep empty shell geometry under test. Never freeze
   project data. On cancel restore membership; on drop regroup from committed order. This targets
   pickup, not all release work. Compare node replacements (17 → target 0 unrelated on pickup),
   pointer-to-ghost, move frame gaps and release-to-stable-order separately. If geometry dominates,
   discard the grouping experiment. Verify multi-select across boundaries and live peer updates.

### Shared constraints

**Do not** replace DOM ribbons with canvas, add workers, disable StrictMode, hide warnings or change
   undo/save timing. Preserve `store/provider.tsx:1481–1495,2265`, `store/reducer.ts:569–573`,
   immutable WeakMap fingerprints (`lib/daybreakUtils.ts:90–114`), no per-row `useProject()`,
   single `UPDATE_ROW` patches and bulk `BATCH_START/COMMIT`. Keep blur/in-flight and linked-edit guards.

### Re-run and acceptance (proposed, not CI limits)

Use a fresh copy and isolated context. For the existing harness, from a disposable checkout with a
fresh production build and free ports (perf configs reuse servers):

```sh
export LEMON_SEED_PATH=/tmp/wonderful-life-assessment.lemon
PLAYWRIGHT_PORT=4173 npx playwright test --config=playwright.perf-prod.config.ts --grep 'tab switch|diagnosis: memory'
PLAYWRIGHT_PORT=3001 npx playwright test --config=playwright.perf.config.ts --grep 'tab switch|diagnosis: memory'
```

`e2e/perf-diagnosis.spec.ts:74,241,414–435` uses Chromium/CDP and the seed override despite the Town label.
Perf configs reduce motion; normal `playwright.config.ts:89–92` excludes perf. These are follow-up
commands, not suites run here. Repeat the custom gestures above with normal motion too; use a capture
listener for clicks, two rAFs, long-task observer where supported and separate down/move/up windows.

Compare same hardware/build mode, ≥20 warm samples per action, median and p95, several fresh opens.
Aim for no unchanged-warning row invalidations, typical preview blur below 50 ms on this host,
≥20% median improvement on the targeted gesture and no repeatable >10% p95 regression elsewhere.
Require no new blank chunks, wrong dates/call times, missed drops or lost edits. Verify
`e2e/digit-schedule.spec.ts:71–192`, `e2e/ribbon-text-size.spec.ts:20–50`, undo/redo, reload,
real rule changes, daybreak moves, Boneyard, cross-chunk drag/cancel, selection and popout focus.

## Still unknown

Measure physical iPhone and iPad Safari portrait/landscape with keyboard, pen, momentum scrolling,
reduced motion, picker zoom and safe areas (`plans/mobile-keyboard-ios-layout-plan.md:27–89`;
roadmap 452, distinct from 270's shell). Desktop WebKit doesn't answer these questions.
Repeat shared follow/peer drag and Drive saves separately. No sustained memory, thermal, large-project
scaling or real-device paint trace here. The only owner decision is whether remaining mount or drag
delay on that hardware merits a second pass.
