# Violet remaining work — execution checklist

Run scope: RM-497–508 and RM-510 on `feature/484-violet`, DeepSeek-only (worker max, high read-only reviewers, no Astra/premium, no swarm). Keep RM-490 shared edits blocked. No push or merge.

## Guardrails for every batch

- Work through `VioletSession`/pure libs + host boundary; no AI, network, raw actions or project mutation from read/draft paths.
- Extend existing cards/actions/draft patterns; preserve Astra surfaces and wording; add `violetLabels` copy only where needed.
- Resolve facts from canonical models (`dayViewModel`, `elements`/`boardIds`, `links`, `callTimes`, `computeBudget`/`computeCostReport`, reports registry). No parsing rendered text or parallel engines.
- Ambiguity asks; unknown facts stay unknown; unsupported modifiers never broaden results. Bound rows/hops/input and expire pending context (2 min).
- Tests per slice: deterministic headless transcripts/near misses/no-write assertions in `violet*.test.ts`; add E2E only for silent wrong-row/paste/dispatch risks. Extend `smartTestSelection.ts` when adding source files.
- Each batch: `npm run lint`, focused unit, relevant browser/smart checks; review high read-only; repair findings; commit small RM-referenced slices. Full suite at batch/final wrap on owned `PLAYWRIGHT_PORT` if 3001 is busy.

## Batch A — Core conversation, references, queries (RM-497, 498, 499, 510)

- **497**: bounded in-memory context (recent subject/date/result keys, scope/access invalidation, midnight re-resolution); selection adapter from canonical host selection where available; clarify pronouns/conflicts. No persisted history; no inferred writes.
- **510**: resolve production-day numbers (`Day 1`, `Day 2`, `Day 12`) via `chronoDay`, and cast/element Board IDs per active category via canonical helpers; distinguish day/scene/date; clarify unknown/duplicate IDs.
- **498**: pure query model over scenes/cast/appearances with filters, exclusions, missing, grouping/count/min/max/rank, stable sort/paging; unsupported modifiers rejected. Pilot “exterior night scenes with George with no location”.
- **499**: extend queries for elements/links/dayView: actors in scene/day, shared appearances, sets/location revisits, crew/department associations, incoming/outgoing links; label propagation vs associations and read-only removal impact where provable.
- **Acceptance**: all new transcripts pass with zero dispatches on read/ambiguity; empty/duplicate/unplaced/hold/dangling cases; large bounded project benchmark; `violet/lint` clean.

## Batch B — Explanations, comparisons, health (RM-500, 501, 502)

- **500**: calls/crew/schedule timeline cards from `computeElementCallChain`, `dayMeta`, crew calls and rules; pinned Day 1, overnight/no-call/missing durations/non-shoot/calendar version; scheduled vs actual distinct.
- **501**: permitted booking terms joined to dated appearances; comparable rates with units/basis/exclusions; unknown/redacted fields excluded; budget dependency/formula error explanations via budget models; no pay posting.
- **502**: compare days/schedule versions/budget versions by stable keys/basis; on-demand checklists (tomorrow, breakdown completeness, broken links, crew calls, conflicts, budget) show checked/missing/skipped; never claim ready on partial evidence; zero writes.
- **Acceptance**: deterministic fixtures for missing/unknown/redacted/mixed currency-period and partial evidence; no false zero/ready; zero dispatch.

## Batch C — Results and reviewed actions/drafts (RM-503, 504, 505)

- **503**: capability registry/action levels; allowlisted `go` destinations, temporary filters and scoped selection with Clear; verify selected keys after mount/pop-out/container boundaries, stale membership, in-flight edits; no writes or implicit version switch.
- **504**: extend `plans.ts` guarded local operations one at a time (start selected scene moves + bounded day actions); recheck locks/access/held rows/links/warnings/exact affected set; one undo + live verify; shared blocked; unsupported routes to owner editor.
- **505**: local in-memory drafts/handoffs for crew role/booking/linked-element/rule/cleanup; no creation during draft; duplicate identity/propagation/unavailable validation; existing workflows own destructive actions; grants only individually verified writes.
- **Acceptance**: no-write negative fixtures, stale plan rejection, exact selection/handoff and single-dispatch verified outcomes; never bypass RM-490.

## Batch D — Advanced drafts, simulations, duplicate schedule (RM-506, 507, 508)

- **506**: formula-backed budget draft with evaluated working and unit-aware rates; day call-sheet checklist and department report draft via report registry/designer; no budget/version writes; approval/export/payment untouched.
- **507**: isolated pure what-if scenarios (move + call-time/budget-global) comparing both days/calls/wraps/warnings with labelled missing effects; frozen snapshot, no dispatch/history/persistence/presence; Review requests fresh live plan.
- **508**: bounded duplicate-schedule workflow: temporary IDs, isolated copy/moves/conflict check, one atomic store transition + one undo or proven rollback; if isolation/rollback cannot be proven, ship simulation/handoff only. Inject failure at every step; stale/duplicate confirm rejected; original unchanged.
- **Acceptance**: zero mutation/history on reads/simulations; verified copy/original and rollback/failure fixtures; full suite + rendered checks.

## Final wrap

- Adversarial phrasing sweep (owner request): after all Violet implementation, query Violet in many varied/common ways and try to break the grammar/session; fix real regex/session gaps and report remaining unsupported or awkward phrasings back to the owner.
- Full `npm run lint`, unit, full Playwright (record flaky retries/revision), representative seeded/blank/dark/light/narrow/reduced-motion render inspection.
- Update `docs/VIOLET.md`, roadmap close-outs/archive, AGENTS summary within budget; bundle version bump at wrap only.
- Commits end with `RM-<id>`; report evidence/limits; leave branch unmerged and unpushed.
