# Lemon Schedule: design, printing, speed and test quality

12 December 2026 · v0.6.16 · `9d3f447d` · [Earlier engineering review](2026-12-12-product-and-engineering-review.md)

**Keep the modal system and the new PDF engine. Fix how the app turns a user's choices into a document before relying on it for distribution.** The most serious defect produced a plausible report with the wrong shooting day. A visual review of the final page alone would be unlikely to catch it.

| Area | Verdict | First decision |
|---|---|---|
| Design consistency | Strong visual language, inconsistent action meanings | Make it clear which dialogs have already saved changes. |
| Modals | Most make sense on their own. Several fail as sequences. | Fix the print fixture, keyboard return and action labels before restyling. |
| Printing | Good output fidelity on the normal path. Incorrect results in specific cases. | Fix independent selections, overlapping exports and empty output. |
| Reports Designer | Capable, but mixes personal viewing preferences with edits to the shared document | Separate View, Page setup and Output. |
| Speed and efficiency | Usually responsive on this local project. Schedule is the slowest view tested. | Measure schedule rendering and large exports on target devices. |
| Tests | Strong domain and pagination checks. Weak coverage of the final handoff. | Assert what the downloaded document contains and fix test selection. |

## 1. Design and Modal Studio

I used `#/lab/modals` with an isolated copy of the committed project. Studio has 78 entries: 12 Schedule, 10 Calendar, 4 Production, 10 Elements & Links, 9 Reports & Print, 9 Budget, 6 Script, 11 App & Account, 2 Collaboration and 5 generic dialogs. I passed all IDs explicitly to the built-in contrast check in both themes. Its default is **only the current surface** (`src/lab/modals/ModalsLab.tsx:251–256`).

The regular fixture rendered 76. I used Studio's sandbox mode for Move Split Break and Script Update, which need screenplay data. I inspected the titles, text, actions and initial focus of the original 76, compared representative screenshots and exercised selected workflows outside the lab. I did not execute every destructive, sharing or account action. Studio's sharing data is illustrative.

[All 78 surfaces, with individual notes](2026-12-12-evidence/modal-review.md) · [Review 12 surfaces side by side](2026-12-12-evidence/sheet.png) · [Actual print dialog](2026-12-12-evidence/printsm.png) · [Designer](2026-12-12-evidence/designsm.png) · [Shared kit and design guidance](2026-12-12-ui-kit-and-design-guidance.md)

### What makes sense

- **The shell is consistent.** The accent header, restrained body, left-side destructive actions and right-side primary action make even unrelated tasks recognizable. All 76 initial dialogs had a programmatic label and focus inside at capture. Keep the shared kit wrapper (`src/components/Modal.tsx:20–31`) and one-primary rule.
- **Small requests usually get small dialogs.** New Project asks for a name. Page setup needs more space because paper, margins and scale affect one another. Its diagram and usable dimensions explain the result better than a list of settings alone.
- **The more complex editors generally earn their space.** Element View separates identity, relationships and events without losing the selected person. Call Times puts stages and defaults together. Import review offers a specific “Import 3 Scenes” action. Copy that specificity elsewhere.
- **Preserve useful differences.** A violations list needs only Close. A new event needs Cancel and Create. A cost editor benefits from live totals. Forcing all of them into the same Save pattern would slow down routine work.

### Where the experience breaks

| Priority | Evidence | Recommended change |
|---|---|---|
| High | **Done means two things.** Page setup holds a draft until Done (`ReportPageSetupModal.tsx:116–184`). Budget Line commits individual fields, and Done merely closes (`src/components/budget/BudgetLineModal.tsx:132–150`). Production Details and Call Times already use Close. | Use **Close** when edits already took effect. Use **Cancel / Apply page setup** for a draft. Add “Changes save as you edit” to live editors where the distinction matters. |
| High | **The Studio print preview shows the wrong footer.** `src/lab/modals/fixtures/reports.tsx:64` omits `onExportPdf`. Reviewers see “Print / Save PDF” instead of the production pair “Print…” and “Export PDF” (`src/App.tsx:1293–1305`). | Pass a harmless preview callback for both actions. Keep the older fallback as a named variant only if still used. The registry test checks source presence, not prop parity. |
| High | **Keyboard context disappears.** In Reports Designer I focused Print, pressed Enter, then Escape. Focus entered the dialog and returned to `BODY`, not Print. | Restore focus to the invoker. Check nested menus and stacked dialogs in the kit before adding per-screen fixes. See [WAI-ARIA dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). |
| Medium | **Place Day Breaks can appear twice.** With existing content the first button opens Prepare Stripboard, where the same label finally executes (`ScheduleTab.tsx:957–973`, `schedule/StripboardPrepareModal.tsx:58–79`). | Say “Review changes…” on the first step when review is required. Use “Replace day breaks” at the final step. Keep the counts, lost-details warning and undo explanation. |
| Medium | **Duplicate Scene 1 explains “Renumber (6 → 6A)”.** The example is static (`script/SceneDuplicateModal.tsx:14`). The generic destructive fixture asks “Delete this version?” and answers “Confirm” (`src/lab/modals/fixtures/dialogs.tsx:21–24,57`). | Show the actual proposed number. Prefer “Move to Trash” or “Delete version” in the confirmation. Check production callers separately from the generic fixture. |
| Medium | **The same output action has several labels.** Schedule, DOOD and Breakdown Sheet say “Print / Save PDF”; Element Breakdown says “Print”; report designs offer a separate export. Schedule's “Page Size” picker contains Portrait and Landscape (`src/components/PrintDialog.tsx:145,183–198`). | Label system printing **Print…**, direct generation **Export PDF**, and the direction picker **Orientation**. Reserve paper size for A4, Letter, etc. Explain where browser Save as PDF is available. |

### Readability and responsive behavior

The first scan flagged 105 instances across 16 dark surfaces and 13 across 4 light surfaces. The two missing surfaces added 3 dark and 3 light instances in total. **Combined: 108 dark flags across 17 surfaces, 16 light flags across 6.** This counts each ID once per theme. A repeat run of Split Manager with additional sandbox data also raised one light flag, excluded from those totals. Treat these as leads, not a compliance score.

| Area | What I saw | Action |
|---|---|---|
| Print Schedule | 40 dark and 10 light flags. White on the fixture's green strip measured 1.92:1. The same white-on-green pairing appears in the [actual PDF](2026-12-12-evidence/chromium60.png). | Preserve production colors. Offer a readable print treatment and flag poor foreground/background combinations in the color editor. |
| Day Out of Days | 32 dark flags. “Elements” measured 3.67:1. | Use stronger text for headings and selectable labels. This and Print Schedule account for two thirds of dark flags. |
| Element View, schedule review, Duplicate Scene | Examples measured 3.40:1, 2.60:1 and 4.12:1. | Improve the shared muted role and status text. Keep selection visible without relying on color alone. |
| Light Element Links | “Apply” measured 1.70:1. | Check the enabled button's actual background and hover states before adjusting the token. |

Studio itself needs two corrections:

1. **Contrast math.** `src/lab/modals/audit.ts:175–180` uses 18.66 and 14.66 **CSS px** for large text. [WCAG 2.2 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) uses 18 pt regular or 14 pt bold, about **24 and 18.67 CSS px**. The current check can pass undersized text at 3:1. Transparent overlay inputs also need visual verification. A computed foreground alone may not be the text a person sees.
2. **The Text control scales the entire box.** At 768 × 1024 and 125%, seven of ten sampled dialogs were wider than the viewport. [Print Schedule reached 940 px and clipped the title and primary action](2026-12-12-evidence/narrow-print-schedule.png). Studio applies CSS `scale` to `.ui-modal` (`ModalsLab.tsx:345–347`). Label this “Zoom” or implement actual text reflow. In a separate production resize check, the open report dialog fit at 768, 560 and 390 px. The Studio result alone does not establish a shipped tablet bug.

## 2. Reports Designer and the new printing workflow

### The editor

The editable canvas makes the structure of a report visible. The palette supports clicking as well as dragging, and the sample table shows the number of omitted rows. The header, body and footer remain recognizable when switching to preview. Keep this model.

The hard part is predicting **who a setting affects and how long it lasts**. In `src/components/reports/ReportDesigner.tsx:835–887`, Full Width and Sample values are local preferences, but choosing an orientation writes to the shared design. Page setup, also inside View, is a separate draft. Report day changes the output selection. They all look like view choices.

| Suggested home | Scope | Controls |
|---|---|---|
| View | Personal, editor only | Fit width, Fields/Values, sample values, editor hints |
| Page setup | Saved with this design | Paper, orientation, margins, scale. Keep the current diagram and single undo entry. |
| Print & PDF | This output | Days, records, strip options, temporary overrides, final preview and destination |

I changed A4 Landscape to Portrait through Page setup. Cancel preserved Landscape, Done applied Portrait and one Undo restored Landscape. **That transaction is the standard to copy.** Promote Page setup to an explicit toolbar action. Give the selected output a summary such as “Call Sheet · Day 1 only · A4 portrait · 1 page”. A page count should reflect the final options or be marked as an estimate.

The Reports tab contains built-in reports, while editable reports live under Design. Put a direct “Edit report design” route near custom reports and make PDF export discoverable without guessing that it lives inside Print. The Day Manager call sheet currently goes straight to native print with the day's custom content (`src/App.tsx:1397,1471`). Preserve the selected day and its custom content if adding direct export there.

### Reproduced output defects

**1. High: separate checklists can print the wrong day.** I created two top-level day repeats in a disposable design. Their content was `FIRST {{dayNumber}}` and `SECOND {{dayNumber}}`. I selected only Day 1 in the first list and Day 2 in the second. The native print view contained **FIRST 1 / SECOND 1**.

The dialog tracks selections by block ID, then drops that ID when creating output settings (`ReportPrintDialog.tsx:285–286,461–477`). `src/lib/reportData.ts:590` finds the first scope with the same collection and category. Preserve the block ID through resolution. If the intended behavior is one global scope, render one checklist and explicitly say it applies to both sections. Check both PDF and print, including identically named sections.

**2. High: a second export can disappear.** I delayed the first engine fetch by 2.4 seconds, started an all-days Call Sheet, then requested only Day 1. The second action remained enabled. Only the 30-day file arrived during observation, byte-identical to the full export. In a separate held-load trial I switched to Cast List before the second export. Only the correctly named Call Sheet arrived. I did not observe a mislabeled download. Single-day and all-day exports use the same default filename.

`src/App.tsx:1001–1032,1177–1193` holds a single export and readiness flag. `src/lib/pdf/exportReport.ts:35–87` reuses one worker with replaceable handlers, a timeout per request and no request IDs. The simplest solution is **one export in flight** from preparation through handoff. Show the current report and scope, prevent a second submission, and release the lock on success, cancellation, error or timeout. If concurrent jobs are required, queue them and correlate responses. Include the date or day in single-day filenames.

**3. High: failure looks like progress.** I blocked the WASM request. The off-screen report went away but “Building PDF…” remained. The same thing happened with all 30 Call Sheet days deselected. The native path in the latter case called the print stub with zero pages and an empty body.

`src/App.tsx:1022–1028` sets `failed`, but `:1271–1289` has no matching message and falls through to “Building PDF…”. `src/lib/pdf/serialize.ts:42` correctly refuses zero pages. Show **“No pages match your selection”** before handoff and keep the selection editable. Distinguish engine failure, unsupported content and timeout. Offer Retry, Print… and Dismiss. Announce status changes to assistive technology. A zero selection in one optional section need not block other printable sections.

**4. High: Cancel changes a later export.** One-Liner started as A4 Landscape. I chose Portrait in Print, cancelled, entered Preview and exported without changing anything else. **Preview showed seven pages. The PDF contained six A4 portrait pages.** The dialog writes orientation on change to a project-wide local key (`ReportPrintDialog.tsx:227–244`). The print renderer describes a one-run override (`ReportPrint.tsx:28–31`). Keep it local to the open dialog unless the user explicitly opts to remember it. Show the effective orientation instead of just “From design”.

**5. Medium: the filter can be real but irrelevant.** The fixture's One-Liner contains an empty set repeat and a separate scenes table. “Deselect all” on 100 elements produced the same seven pages and same whitespace-normalized text as selecting everything. This is consistent with the empty repeat. It is misleading to offer that control. Suppress empty repeat controls, label the affected section and state which tables are unaffected.

**6. Medium: Preview overpromises.** `ReportPreview.tsx:60` says “Print prints this view”. The full-schedule ribbon path limits preview to four strips (`ReportRibbonView.tsx:31,510–550`). Output options can also change after preview. Reserve sampling for editing or mark the limited preview explicitly. Provide a final preview of the resolved settings. This ribbon limit is a code finding, separate from the reproduced orientation mismatch.

### What the generated files proved

I compared the direct downloads with Chromium's print-to-PDF capture of the native print view, using CSS paper size and backgrounds. I intercepted `window.print()` to inspect the pages, then dispatched `afterprint`. All three returned to the editor. I used `pdfinfo`, `pdftotext -layout`, file hashes and a raster check of the differing page.

| Fixture | Preview / native / direct pages | Result |
|---|---|---|
| One-Liner | 7 / 7 / 7 | A4 landscape. All seven page texts matched. Both Chromium exports and both WebKit exports were byte-identical. |
| Cast List | 2 / 2 / 2 | A4 portrait design. Both page texts matched. |
| Call Sheet, all days | 30 / 30 / 30 | 29 pages matched. On page 30, scene 88 ended “Voice Over…” in [native output](2026-12-12-evidence/native6.png) and “Voice Ov…” in [direct PDF](2026-12-12-evidence/chromium60.png). Both truncate. |
| Call Sheet, Day 1 | Direct: 1 | The only heading was Day 1, Mon Aug 31, call 08:00. |

Text comparisons ignore whitespace. None of the 39 default pages was blank. Repeated direct exports of each design were byte-identical within Chromium. The shared paginator and geometry helpers are working well on this sample. The serializer forces Liberation Sans (`src/lib/pdf/serialize.ts:13–18`), so a small difference in wrapping is plausible. For production notes, offer wrap or a visible overflow warning. A PDF that opens successfully can still omit an instruction.

**Still to verify on hardware:** first export on a slow iPad connection, cancellation of Share, reopening Share, a rejected share and the fallback. `src/lib/pdf/save.ts:44–72` tries the native share sheet and then a download anchor. Desktop WebKit cannot establish what iPadOS does with that anchor. Also verify maps and unsupported images: the current engine rejects them, so explain the native-print route before work begins.

## 3. Speed and efficiency

Five fresh Chromium runs against the local production preview, 1366 × 850, reduced motion, 146 scenes, no throttling. Boot measures navigation to a visible project entry. Other timings include Playwright click dispatch, a visible destination marker and two animation frames. They measure a repeatable task, not field INP, time to full interactivity or network performance.

| Task | Median | Range | DOM elements after settling |
|---|---:|---:|---:|
| Cold project list | 277 ms | 264–311 ms | n/a |
| Breakdown → Schedule | 298 ms | 271–309 ms | 6,458 |
| Schedule → Calendar | 148 ms | 135–157 ms | 1,635 |
| Calendar → Design | 87 ms | 79–94 ms | 1,098 |
| Ribbon Designer → Reports Designer | 122 ms | 120–130 ms | 701 |
| One-Liner Preview | 73 ms | 71–80 ms | 1,576 |
| Back to Schedule | 271 ms | 261–279 ms | 6,458 |

**Schedule is the first place to profile.** It takes about twice as long as Calendar, even on return. Its DOM is about four times larger. That correlation is a lead, not proof. Measure row construction, layout and focus restoration separately. Compare the same 146 scenes with a larger schedule before introducing virtualization that could disrupt drag targets or keyboard selection.

**No obvious leak in the short switching test.** After 1, 3, 5 and 10 Schedule → Calendar cycles and forced garbage collection, Chromium reported 2,885 nodes and 1,092 listeners at each checkpoint. Used JS heap rounded to 16, 17, 17 and 17 MiB. This does not cover long editing sessions, worker memory or pop-outs.

| Direct export | First download | Second download | Largest observed main-thread task, first / second |
|---|---:|---:|---|
| Cast List, Chromium | 469 ms | 177 ms | None ≥50 ms observed |
| One-Liner, Chromium | 811 ms | 336 ms | 59 / 52 ms |
| One-Liner, WebKit | 632 ms | 276 ms | Not measured |
| 30 Call Sheets, Chromium | 1,022 ms | 538 ms | 121 / 103 ms |

Single pairs measured from action to download event; some runs overlapped other probes. Use these as indicative observations, not browser rankings. Reuse is worth keeping. The worker loads the roughly 7.1 MiB WASM and 1.6 MiB fonts on demand, caches the resources and frees the per-job engine. Those are on-disk sizes, not transferred bytes.

**Next measurements, in order:**

1. Instrument time to visible progress, DOM measurement, serialization, loading, rendering and saving independently. The worker's 60-second deadline starts after preparation, pagination and serialization. `src/App.tsx:1177–1192` awaits weather before queueing. Show progress immediately and bound the entire job.
2. `useReportPaginator.tsx:728–749` stringifies pages, context and the field map during render. The signature omits the header/footer arrays as explicit inputs. Profile with a large project and verify a header-height edit triggers remeasurement. Replace expensive comparisons only with complete invalidation tests.
3. `src/lib/pdf/serialize.ts:20–33` collects inline styles and then every readable stylesheet, which can include those inline rules again. Measure serialized bytes and duration. If deduplicating, keep cascade order and compare the same output corpus.
4. The earlier build measured 1.22 MB gzip for the main JS chunk. Test a cold load on a midrange device before deferring infrequent screens. Do not preload the whole PDF engine for everyone.

## 4. Test quality and testing workflow

**The default browser suite is red.** In 5.6 minutes Playwright reported 267 passed, 3 flaky (passed on retry), 16 skipped and **21 failed**. All 21 failures reproduced in a clean HEAD worktree running the six affected files without retries (5 other tests passed). Lint and all 1,167 unit tests in 114 files passed.

- **19 failures never reached the output assertions.** They waited for “Print / Save PDF”, the same obsolete action Studio still shows: 13 page-break cases, 3 sun/weather/map cases and one each in day types, report day types and pagination. First restore a shared, dialog-scoped **Print…** action for native tests. Keep **Export PDF** separate. Rerun before interpreting any of those 19 as evidence about pagination.
- **Two failures need separate investigation.** `e2e/report-sun-weather-map.spec.ts:211` could not find `link-block` to check “Open in Google Maps”. `e2e/report-table-resize.spec.ts:113` timed out checking persisted widths. Compare rendered design, current project state and saved state before deciding whether the app or test is wrong. Neither result alone proves data loss.
- **Three retry passes:** first-edit keystrokes in Glide and two selection/formatting cases in rich text. Keep the first-failure traces; these concern actual typed content. Avoid broad timeout increases.

**The suite is strongest at verifying internal results. It loses confidence at the point a user receives a document.** `e2e/report-page-breaks.spec.ts:105–170` checks order, missing content and blank pages. `e2e/report-pagination.spec.ts:62–125` checks repeated headers and actual browser PDF page count. Those are good regression tests. The browser PDF is a different path from the new worker download.

`npm run test:unit:coverage` passed. V8 coverage is scoped to `src/lib/**/*.ts`, excluding tests. It reported **53.05% statements, 49.07% branches, 50.81% functions and 54.79% lines**. A generated WASM declaration was excluded with a parse warning. These numbers say nothing about React components, the store, workers or SQL.

| Unit coverage sample | Lines | Branches | Interpretation |
|---|---:|---:|---|
| `roomClient.ts` | 94.83% | 84.52% | Strong exercise of transport logic. Verify deployed behavior separately. |
| `daybreakUtils.ts` | 81.08% | 63.93% | Good foundation for scheduling. |
| `reportData.ts` | 76.61% | 62.05% | Meaningful coverage still missed the two-repeat collision. |
| `reportBlocks.ts` | 53.13% | 41.84% | Prioritize operations that can silently drop or rearrange content. |
| `pdf/serialize.ts` | 73.33% | 50.00% | Tests cover geometry and rejection of empty pages. |
| `pdf/exportReport.ts` | 19.67% | 27.77% | Lines 40–123 uncovered. Tests exercise content eligibility, not worker delivery. |

### What to keep

- Production preview with an owned port, controlled cloud flags and a repeatable fixture. Separate device configurations let touch behavior be tested deliberately.
- User-facing locators and asynchronous assertions. Static search found `getByRole` in 71 of 72 browser spec files and `expect.poll` in 36. The bridge appears in 50. It is valuable for setup and exact stored values. Pair it with real clicks and output assertions where the user-facing path is the risk.
- First-retry traces and a documented baseline process. Record the number of tests that needed retries alongside the pass count. A retry is useful diagnostic evidence.

### Where the workflow misses changes

I evaluated the selector's actual `firstMatch` and `isRelevant` functions with representative paths, without changing tracked source.

| Finding | Practical effect | Fix |
|---|---|---|
| `src/lib/pdf/exportReport.ts` and `serialize.ts` have no matching rule. | A PDF-only edit gets the canaries and no dedicated output test. | Map the PDF directory to existing report output specs and add a real download assertion. |
| `scripts/smart-test.mjs:147` matches `report*.ts` before `:206–208`. First match wins at `:368–370`. | `reportData.ts`, `reportFields.ts` and `reportBudget.ts` each selected 23 report specs and omitted `budget`. | Put exact rules first or combine matching buckets. Add a small table of selector expectations. |
| Worker and room-probe paths fail `isRelevant` (`:379–383`). | A room-only change can be reported as nothing to run. | Route those paths to a named worker type-check and room-probe gate. Report intentionally separate checks explicitly. |
| Previous failures are parsed as paths (`:435–441`); installed Playwright stores test IDs (`playwright/lib/runner/index.js:6179`). The no-change return also happens earlier. | The documented promise to always retry previous failures is unreliable. | Use Playwright's last-failed mechanism or save ID-to-file metadata. Prove it with an intentional failure in a disposable fixture. |
| Studio completeness checks source registration, not rendered variants (`src/lab/modals/__tests__/completeness.test.ts:16–24`). | A registered Print modal can omit the main production action. | Check the few behavior-changing fixture props and exercise actual user entry points. Avoid maintaining 78 screenshot baselines. |

The default suite excludes performance and quarantine tags, runs Chromium with reduced motion and turns off configured collaboration. Dedicated iPad tests run against a reusable dev server on port 3001; the phone config is narrower. A default pass cannot demonstrate mobile sharing, live room behavior or production service health. The Pages deployment builds without running these tests. Keep the local run fast, but retain a dated record of the checks actually run for a release.

### Highest-value additions

1. **Independent repeat scopes:** two day sections, disjoint selections, assertions on printed text and downloaded text. Extend the filter and pagination tests.
2. **One export lifecycle:** a delayed first job, second request, timeout, retry, engine-load failure and empty selection. Verify no stale file, no permanent “Building” state and a usable retry. Unit-test the job states and exercise one real worker download in the browser.
3. **Preview agreement:** cancel a temporary orientation, switch designs and verify paper dimensions, first/last scene, selected day and page count. Include one long note. Use text and geometry assertions rather than byte equality across releases.
4. **Modal interaction:** open with the keyboard, dismiss a nested picker, close the dialog and verify focus returns. Track name, contrast and focus issues in the shared controls. Keep subjective design reviews manual.
5. **Release checks:** one cold iPad Share, one cancellation, a retry and one printed page on paper. Record the device, OS, design and result. Use the observed timing ranges as a baseline only after repeating on stable hardware.

## Recommended order

**Before distributing reports:** fix wrong-day selection, handle one export at a time, prevent zero-page output, surface failures and make Cancel reliable. Add the corresponding tests with those fixes.

**Next design pass:** clarify what saves immediately, make the Studio match production, separate personal View settings from shared page geometry, improve print contrast and restore keyboard focus.

**Then optimize:** correct the smart selector, measure the large-project paths and spend performance work on the slowest measured stage. Keep the common modal shell, paginator, worker reuse and fast domain tests.
