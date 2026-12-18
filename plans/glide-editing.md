# Glide: editing, calculations and selection APIs

Status: proposed, 18 Dec 2026. Companion to [Glide architecture](glide-architecture.md).
API names illustrate contracts. Each feature is optional; a consumer can use the
pure functions without React or replace the default presentation.

**Kit status (2026-12-18):** the kit-origin pieces for RM-466/468/469/471/477 are
shipped in `@gabriel/ui-kit` v0.2.32 (`docs/GLIDE-EDITING.md`; playground
`#glide-editing`). App-side adoption remains the open gate where a consumer has
not yet migrated; RM-463 (including the 18 Dec range-skip + dead-end focus bump)
is delivered via fork patches 13–14 and kit v0.2.33–35.

## 466 · One transaction per user operation

`InlineGlideTable` already commits edit arrays; Budget validates whole operations;
`useRowBuffer` covers manager edits and merging. Keep these semantics. Extract a
shared edit planner and optional session controller, not another persistence layer.

1. Capture stable row/column keys, baseline values and revision on begin. Normalize
   edit, clear, cut, paste, fill or relative math into proposals with provenance.
2. Plan against one snapshot. Apply role and lock gates, then host parsing, batch
   validation and preview. Report skipped protected targets separately from
   invalid values. Keep raw input and per-cell diagnostics on failure.
3. Ordinary edits retain blur commit. Explicit draft/review sessions hold proposals
   locally across cells. Register dirty edits with Lemon's in-flight edit guard.
   No project writes, peer broadcasts, undo entries or changes to official totals.
4. Recheck identity, permission, version lock and relevant baseline on confirm.
   If stale, show conflict and refresh/review; never silently apply to reordered
   indices. Host commits once using the existing reducer/batch. One undo restores
   everything. Prevent duplicate confirmations. Cancel removes proposals only.

Test a mixed valid/invalid paste, permission loss mid-edit, peer changes, cancel,
Enter followed by blur, undo/redo, and normal single-cell editing.

## 467 · Draft rows should look unfinished

Start with Budget Library Fringes and Currencies (`docs/BUDGETING-SURFACES.md`
§Library). Pending creation exists; promote the interaction, not just the data flag.

```text
  Pension          Percent       5%
╭╌ Draft   Name…   Calculation…  Rate…                    ✓  × ╌╮
╰╌         Select a calculation to enter a rate.               ╌╯
  Insurance        Flat          £120
```

Use one subtle tinted band, inset dashed perimeter, compact Draft label, useful
placeholders, inline validation and fixed confirm/discard actions. Keep column
alignment. No separate action toolbar. Avoid colour-only meaning; name controls
for screen readers. A new record can sit after a chosen key, not only at the end.
Allow multiple independent drafts by host opt-in. Local temporary keys never become
real IDs; map to the returned key on success and preserve focus through sorting.

Open on the first editable field. Tab edits normally. Editor/picker consumes its
own keys first; otherwise Enter/✓ confirms and Escape/× discards. Never commit
an incomplete row on outside click. Preserve drafts through virtualization; ask
before abandoning dirty work on navigation. Keep drafts out of persistence,
presence, exports and normal statistics. Fade to ordinary paint on success, instant
with reduced motion. Verify blank vs valid zero, dependent fields, pasted values,
invalid confirmation, discard and one undo. Existing records retain blur semantics.

## 468 · Headless selection statistics first

Offer a pure `computeSelectionStats` and optional `useGlideSelectionStats` adapter.
An app chooses what to count, how to format it and where to show it. No grid footer
required. The default `SelectionStatsBar` consumes results, never recalculates them.

```text
input:  selection + bounds + revision + readCell(key) + reducers[]
sample: key, typed value, kind, unit/currency, role, optional domain identity
reducer: id, accepts(sample), init(), add(state, sample), finish(state)
result: id, raw value, unit, contributing count, skipped count, status
view:   host formatter, accessible label, optional copy value/action
```

- Iterate effective ranges, selected rows/columns and disjoint blocks once.
  Deduplicate overlap and merged anchors. Default to visible data, excluding
  draft/detail/structural/action/inert cells. Distinguish zero, blanks and errors.
  Let hosts exclude subtotals and group by currency/unit. Never add GBP to EUR
  or rates to quantities. Read canonical typed values, not formatted text.
- Supply count, sum, mean, min/max, range and opt-in median/unique counts.
  Stream common reducers; bound expensive operations. Coalesce drag updates,
  chunk large selections and discard stale results on selection/data revision.
  Expose pending, empty, mixed and error states; no misleading partial totals.
- Prove two presentations: Budget's floating copyable summary with integer
  money inputs and a custom consumer using minutes or script eighths. Support
  date span, checkbox proportions, text uniqueness and distinct cast through
  custom reducers. Reuse Schedule's existing definitions if adopting there.
  Test overlap, large ranges, stale work, mixed units, copy and no focus theft.

## 476 · Inline calculator without a formula editor

Promote the actual **in-grid** path. Trace `src/lib/relativeExpression.ts`,
`src/lib/glideEditor.tsx:482–554`, `InlineGlideTable.tsx:2010` (paste),
`BudgetGrid.tsx:618–710` (preview) and `BudgetView.tsx:1031–1129` (commit).
Offer a small optional numeric editor capability usable without the Book,
catalog, Budget globals or saved formulas. Keep current plain numeric entry.

| Intent | Example | Result |
| --- | --- | --- |
| Direct arithmetic without `=` | `500/2+500` | Store 750 once; no formula badge |
| Explicit relative Math | `*2` over 10 and 15 | Store 20 and 30, one undo |
| Current-value snapshot | `CELL/2+5` or `ME/2+5` in expression mode | Resolve per target before storage |
| Live reference | Formula using `SHOOT_DAYS` | Route to 469; preserve dependency |

Use explicit draft kinds (literal, arithmetic, adjustment, formula); adapt private
markers at the existing boundary. A leading minus alone is not proof of relative
intent. Share one pure proposal path between typing, preview, paste and commit.
Capture each cell's effective value before the operation. Host supplies safe
evaluation, units, parsing, rounding and constraints; keep Rate in major units
until storage conversion. Never store raw snapshot tokens or internal markers.
Test parentheses, decimal precedence, invalid input, division by zero, cancel,
Tab/Enter movement, paste and range undo in Budget and a plain kit numeric grid.

## 477 · Calendar dates, clock times and elapsed durations

Offer typed editing adapters for standalone fields and Glide. Reuse the 476
preview/commit interaction, not its numeric grammar. Each column declares its
kind and supplies parse, adjust, format and optional anchor policy. Use the same
adapter for typing, bulk shifts, paste and fill. Keep display preferences separate
from storage and export; never parse a formatted label to recover its value.

**Typed Math interaction:** select a cell, press `=`, then `+`, then type
`2h 5m` (also accept `2h and 5m`). Show `08:00 + 2h 5m → 10:05`.
Enter applies once; Escape cancels. The same 125-minute adjustment on a
`1h 30m` duration gives `3h 35m`. Each range target starts from its own
snapshot. Keep a live call-stage `+2h 5m` entered outside Math relative
to its anchor; explain that Math on a linked time creates a fixed override.

Expose supported operator/operand pairs per adapter. Dates accept ± calendar
offsets; clocks accept ± elapsed durations; durations accept ± durations
and ×/÷ finite scalars, subject to host precision. Reject clock multiplication,
adding hours to a date-only cell, zero divisors and incompatible selections
before any write. Typed Math never silently falls back to a stored formula.

| Kind | Input or adjustment | Meaning |
| --- | --- | --- |
| Date | `2028-02-28` then `+1d` | Feb 29; store date-only `2028-02-29` |
| Calendar offset | `+2w`, `-1mo` | Two calendar weeks, one calendar month back; clamp month end |
| Clock | `730`, `7:30am`, `19:30` | Normalize, render in the host's 12/24-hour style |
| Clock adjustment | `23:45` plus `30m` | `00:15` with +1 day carry; host decides how to display/store it |
| Duration | `1h25`, `90m`, `25h` | Elapsed minutes; no midnight wrap |
| Call-stage expression | `30m` anchored at `08:00` | Keep the offset; show `07:30`, recompute if anchor changes |

- Reuse kit `datePickerModel.ts` calendar operations and DatePicker limits.
  Accept ISO and explicitly configured local order; reject impossible dates
  and ambiguous input without an order. Format through Lemon's `formatDateCustom`
  (`src/lib/utils.ts`). Date-only shifts use calendar days, never 24-hour ticks.
  Skipping non-shoot days is an explicit host policy, never inferred from `+1d`.
- Preserve `src/lib/timeUtils.ts` as a worker-safe pure dependency. Its legacy
  `parseDuration` accepts partial strings and can return zero on failure.
  Validate the full input before writes; distinguish empty, valid zero and
  invalid text. Support compact `1h 30m` and elapsed `1:30` display without
  interpreting a clock as elapsed time. Reserve `m` for minutes, `mo` for months.
- Keep `src/lib/callTimes.ts` authoritative for signed offsets, bare durations
  and backward stage resolution. A one-time adjustment uses the current snapshot;
  a linked stage keeps its raw expression. Preview each selected target and
  commit once. Use 468 for duration totals and date spans, never sum clock times.
- Verify leap years, Jan 31, DST boundaries, locale round trips, overnight
  shifts, 25-hour totals, malformed text, mixed range rejection, undo and
  On Set changes propagating through Costume and Arrival.

## 469 · Promote Budget formula tools, not Budget policy

Start from `src/lib/relativeExpression.ts`, `budget/FormulaField.tsx`,
`budget/FormulaBookModal.tsx`, `BudgetGrid.tsx:448–469,627–709` and
`BudgetView.tsx` commit validation. Extract in this order:

1. Reuse 476's draft and snapshot contract for one-time edits. Preserve current
   `=` entry, literal and symbol precedence when switching to saved expressions.
2. Controlled plain-text field, caret insertion, suggestions, function browser,
   preview/error and reference-decoration callbacks. Host supplies catalog,
   resolve/evaluate, stable references, formatting and commit. Preserve IME,
   direct `@` schedule linking, keyboard ownership and accessible errors.
3. Move generic syntax/evaluation only where separable with parity fixtures.
   Keep the existing safe evaluator as authority until then. No dynamic JS.
   Lemon owns exact arithmetic, cents/major units, rounding, symbols, graph,
   cycles, line IDs, links, locks and errors. Never ship a second evaluator.
4. Reuse hover and live-draft dependency highlighting without changing selection.
   Clear decorations on invalid drafts/close. RM-433 owns future token chips.

Prove a non-budget kit fixture and parity for Budget lines and Globals. Check
division by zero, mixed selections, missing references, currency precision,
cycles, cancellation, lookup insertion and one undo.

## 470 · Smart fill and paste review

The current fill handle tiles the source (`data-editor.js:1222`). Keep that default.
Opt into a sequence planner for two or more compatible seeds, with copy fallback
for ambiguity. Support numeric steps, calendar dates and padded account codes;
formula translation requires a host resolver, never a string substitution.
Preserve direction, protected slots and existing role checks. Offer Copy vs Series.

Reuse kit `planGridPaste` and the 466 plan to preview old → new values, target
dimensions, skipped cells, errors and overflow. Host chooses review threshold or
explicit preview. Confirm the exact reviewed plan or require refreshed review.
Test reverse fill, leading zeros, month boundaries, hidden columns, invalid
financial inputs and cancel without writes.

## 471 · Ghost values

Represent an effective value separately from its origin, raw override, explanation
and optional reset action. Ghosts are real values, not empty placeholders.
Use legible muted text for computed/inherited, normal text for explicit, and an
optional expression indicator for relative overrides. Expose source on focus too.

First adapter: Call Times. `src/lib/callTimes.ts:111–124` already distinguishes
computed and override. Feed Arrival → Costume → Makeup → On Set from the existing
backward resolver. Show effective times at rest, raw expressions for editing.
Clearing an override removes only that override; recompute the chain. Check
absolute pins vs relative shifts when On Set moves, including midnight.
Second adapter: Budget `budgetQtyState` and existing reset rules (442). Do not
override defaults or remove stored formulas through a generic Delete handler.

## 474 · Inline comparison and diagnostics

Consume Budget's existing version comparison by stable identity. Show optional
previous value, current value and signed delta in one cell with accessible text.
Distinguish missing from zero; never change the copy/edit target or count both
versions in statistics. Test added/removed lines and incompatible currencies.
Use 465's detail region for grouped 466 validation issues with jump-to-cell,
including hidden/moved destinations. Keep input on errors; clear resolved issues.
Verify formula errors, several failing rows, correction and one successful commit.
