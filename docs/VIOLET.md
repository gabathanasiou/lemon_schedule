# Violet — Agent Manual

Status: RM-415, 484–489, 491–492, 509 built; RM-490 shared edits remain disabled pending 456–458. Read before changing `src/lib/violet/`, `src/lib/helpSearch.ts`, `src/components/help/HelpSearch.tsx` or `src/components/VioletModal.tsx`. Plan: [`plans/violet.md`](../plans/violet.md).

## Mental model

1. Violet is a local, deterministic assistant. No model, network, embeddings, agent bridge or debug bridge. Text goes through authored regex grammars, canonical project read models and the existing safe formula evaluator.
2. Answers, Help, calculations and navigation are read-only and finish immediately. Edits only create a **preview**, then a single-use confirmation re-plans against live state and dispatches one ordinary app action.
3. All pending questions, choices, proposals and transcript live in memory in one `VioletSession`. Nothing new is persisted in the project or localStorage.

## Source of truth

- **Rules**: `src/lib/violet/interpret.ts` — anchored patterns, literal captures, date/time slots restricted to authored date phrases. Help phrasings precede edits; compound/negated/conditional/compound-sentence edits never match.
- **Dates/times**: `src/lib/violet/dates.ts` — local calendar dates, named weekdays/ISO dates, ambiguous numeric dates return labelled choices, bare hours ask AM/PM. Explicit `07:30` is 24-hour; `7:30` asks.
- **Reads**: `src/lib/violet/project.ts` — `snapshotSchedule` mirrors `useDaybreakSections` + `buildDayViews`; day call uses `sectionCallTime`/`daybreakAbove` from `dayMeta.ts`; budget totals use `computeBudget`; account/line balances in `src/lib/violet/budgetQuery.ts` reuse `computeCostReport` (budget, actual, committed, ETC, EFC, variance); navigation allow-list returns `AppPlace` objects (never builds URLs).
- **Help index**: `src/lib/helpSearch.ts` walks the live `HelpCard`/`HelpRow` element trees from Schedule, Calendar and Budget Help, plus `GLOSSARY` and `buildFormulaBook`. One index, no copy of Help text. It feeds Violet, the header `SearchMenu`, in-modal Help search, the File → Help fallback and MCP `search_help` (see `docs/HELP-MODALS.md` §Search across Help). `resetHelpIndexForTests` exists for tests only.
- **Calculations**: `src/lib/violet/calculate.ts` uses `evaluateFormula` for standalone arithmetic, `buildFormulaBook`/`computeSystemGlobals`/`resolveLinePropertyGraph` for project formulas and `computeBudget` + `formatMoney`/`roundHalfUp` for percentage-of-budget answers. `src/lib/violet/rates.ts` handles mixed production-rate arithmetic and unit/currency conversions through Library units/currencies and `convertUnitQuantity`; no guessed rates. Never `eval`. Standalone currency symbols are display-only labels unless a conversion/rate resolves against the project Library; project money uses the project's base settings and `2` display decimals. Budget questions and percentages keep `gross` and `net` bases distinct (`gross` asks the gross estimate; unstated/net/total ask the net estimate) and always show both figures in the working. Project formula evaluation accepts advertised system globals, project globals, canonical `@lineId.Property` or uniquely named `@Description.Property` refs, and `LINK_QTY` with an explicitly resolved line (`for <line>`); missing/ambiguous line context is refused.
- **Edits**: `src/lib/violet/plans.ts` — `buildPlan` returns an `Action` + summary/details/warnings + a `verify(projectAfter)` predicate. Day call edits the governing daybreak via `UPDATE_ROW` (pinned for Day 1). Scene moves reuse `moveRowBlockToSection` and dispatch `UPDATE_VERSION`.
- **Conversation**: `src/lib/violet/session.ts` — `VioletSession.send/choose`, scope keys, two-minute expiry, single outstanding question or preview, decisions and verification. `VioletDeps` injects clock, project getter, scope, dispatch, navigation, held-row ids and in-flight-edit check.
- **Host**: `src/components/VioletModal.tsx` (minimal text host, opened from the header’s Violet button in `AppHeader.tsx`, mounted in `App.tsx`) — uses `flushSync` around guarded dispatch so read-back is fresh; wires held-row ids from presence; creates a scope key from project/versions/tab/access flags; resets conversation on close and project/version/access change, keeps the transcript on tab change and clears pending context. `src/AppHeader.tsx` has no assistant logic.

## Capabilities (open roadmap ids)

| Roadmap | Request examples | Result |
|---|---|---|
| 484–485 | “Set tomorrow’s day call to 7”, “Move scene 12” → “Monday” | `clarify` with choices or direct `preview`; cancel/confirm; corrects pending slot; expires after 2 minutes. |
| 486 | “How do I add a line below?”, “What does LINK_QTY mean?” | Top source excerpt from Help/Formula Book; contextual modal rank; close extra hits shown in details; no hit says so. |
| 487 | “What’s tomorrow’s call?”, “Who’s working tomorrow?”, “How many shoot days?”, “What’s our budget?”, “Open Day Manager” | Canonical read answer with source; absent project/budget/day explained; navigation calls `go` via the allow-list. |
| 488 | “Set Tuesday’s day call to 7”, then “yes” | Preview old → new, re-plan, recheck access, held rows and in-flight edits, `UPDATE_ROW`, read-back verify. Day 1 edits the pinned governing daybreak and compares from its own call (fallback 08:00), never the closing daybreak. |
| 489 | “Move scene 12 to Tuesday” | Existing shoot day only; append at end; duplicate scene numbers, unplaced/same-day/held rows and non-shoot dates refused; new destination rule warnings listed; unique placement verified. |
| 491 | “Brief me on tomorrow”, “Any conflicts this week?” | Dated `DayView` briefing + rule warnings; week is Monday–Sunday around local today; scope and source shown. |
| 492 | “15% of 25,000”, “(3 × 45) + 120”, “Evaluate 3 × 500 with 10% contingency”, “15% of our gross budget”, “1.5 hours plus 30 minutes”, “evaluate SHOOT_DAYS * 2”, project `HOURS`/`CONVERT` with friendly unit names | Gross/net budget totals and percentages from `computeBudget`; substituted working + units + source; comma argument lists preserved (`MAX(1,200)` is two arguments); errored/unknown globals are explained, never reported as 0; bounded expression length/operators/nesting; non-finite and evaluator errors explained; no formula/global writes. |
| 509 | “How much is left on the Locations account?”, “What’s left on the Location fees line?”, “evaluate LINK_QTY * 2 for Location days”, “evaluate @Location days.Qty * 2”, “3 days at 8 hours × £45/hour”, “Convert 5 days to hours”, “What’s £1,000 in EUR?” | Cost Report remaining balance (budget/actual/committed/ETC/EFC/variance); `LINK_QTY`/line refs resolved against the active version; mixed rates and unit/currency conversions use Library definitions/rates; ambiguous names and missing definitions/rates refused. |
| 490 | Any edit on an online/shared project or read-only/viewer state | **Disabled**. `editGate` refuses shared projects before preview and again at confirm. Do not enable without the 456–458 checks and two-client verification. |

### Calculation limits (delivered scope)

- Account/line balance questions read the active budget version through `computeCostReport` as of today; period filtering and historical as-of selection are not exposed. Excluded lines remain visible but carry no budget, and recorded spend is disclosed.
- Project formula evaluation supports advertised system globals (`SHOOT_DAYS`, `PREP_DAYS`, `PREP_WEEKS`, `POST_WEEKS`, `TOTAL_WEEKS`), loaded project globals, canonical `@lineId.Property` or unique named `@Description.Property` references, `HOURS`/`CONVERT`, and `LINK_QTY` for a named line (`for <line>`). Ambiguous/missing line names and missing schedule sources are refused; project globals themselves still cannot store line refs or `LINK_QTY` (budget invariant).
- Rate phrases support `<count> <unit> at <count> <unit> × <currency><rate>/<unit>` using Library units; conversions support currency amounts (`£1,000`/`1000 GBP`) and project time units (`5 days`) only. Currency conversion requires rates in Library → Currencies; unit conversion requires positive time-unit hours in Library → Units; mismatched types, missing rates/units and unsupported mixed prose are refused rather than guessed.

## Invariants (MUST NOT)

1. Never add AI, network calls, `eval`, dynamic regex construction from project/user text, or a second action/command executor. Violet dispatches the same `Action` union the UI uses.
2. Never let Help search or fuzzy text authorise an edit. Edits come only from anchored grammar; compound/negated/quoted requests stay read-only.
3. Never mutate at preview time. A preview creates no undo entry, generated entity or persisted state. On confirm, the proposal is consumed before dispatch and a changed plan (or changed access/in-flight edit) must discard it.
4. Never report an unverified write as success. Success requires `plan.verify(liveProject)` after dispatch; otherwise report unverified.
5. Never read `daybreakMeta` or call times raw — use `dayMeta.ts` helpers/`DayView`; never read `breakdownElements.cast`; never change `daybreakCallTime` on the closing daybreak when the pinned one governs Day 1.
6. Never enable shared edits while `scope.shared` is true; no undo command is offered because ownership of the latest undo entry is not proven.
7. Never duplicate Help/Formula/glossary copy into a search-only list. Change the Help content or registry and index it through `helpSearch.ts`.
8. Never add a `circular` import from a Violet lib module to `App.tsx`/React. Pure modules only; `VioletModal` is the React boundary.

## Common tasks

- **Add a read-only question** → add a `VioletIntent` in `types.ts`, a rule in `interpret.ts` (test near-misses), route in `session.ts`, and use a canonical read model in `project.ts`/`calculate.ts`. Add to `VIOLET_EXAMPLES` only if genuinely useful.
- **Add an edit** → extend `VioletEditRequest` + `buildPlan` with a real `Action` and `verify`, add an anchored rule, add preview/dirty/stale/held/read-only tests first. Keep shared gate before preview.
- **Change Help copy** → edit `src/components/help/*`; `helpSearch` walks the same JSX. Verify `violet.test.ts` excerpt expectations still match.
- **Change calculation semantics** → change `calculate.ts`/`budgetQuery.ts`/`rates.ts` through the formula engine, Cost Report, Library unit/currency helpers; do not fork parser or rounding. Keep working lines transparent.
- **Add a place** → add a fixed `AppPlace` entry in `NAV_TARGETS` (`project.ts`); never accept arbitrary URLs.

## Verification

- `npm run test:unit -- src/lib/__tests__/violet.test.ts` — headless transcript suite (index, grammar, dates, maths, account/line balances, LINK_QTY/line refs, rates/conversions, reads, previews, scope/expiry/access, Day 1/Day 2 call, scene move, duplicate/held/stale cases).
- Full unit suite: `npm run test:unit` (helpSearch index + scope tests are inside violet.test.ts; `agentBridgeClient.test.ts` and `actionSchema.test.ts` cover `search_help`).
- `npm run lint` — TypeScript + doc/roadmap/test hygiene.
- `e2e/seeded-smoke.spec.ts` — Global Help search (header SearchMenu → Budget Help Sheet highlight, Formula Book target, in-modal search/tab/highlight/clear, File → Help fallback).
- Smart selection maps `src/lib/violet/**`, `src/lib/helpSearch.ts`, `src/components/VioletModal.tsx`, `src/components/help/**`, Help modals and `src/lib/debugBridge.ts` in `src/lib/smartTestSelection.ts`.
- Manual/browser checks (UI text host): open header Violet button, ask a project question, calculate, open Help answer, preview an edit, cancel, confirm in local project, switch project/tab mid-question (context discards), narrow/light/dark layout. Shared/viewer projects must show edits disabled.
