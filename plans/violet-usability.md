# Violet — usability, grammar and schema-backed queries (RM-511–523)

Status: architecture and phased plan from the Astra medium adversarial stress test (2,145 turns / 50 findings) plus its terse-query and `@`-mention addendum. **RM-511–523 delivered and adversarially verified**: language/controls/money/session/domain foundation (RM-511–516), schema-backed query engine, terse/elliptical reads, typed mentions and aggregates (RM-517–519), conversation/workflow recovery, token-chip `@` mentions and formula reference editing (RM-520, RM-522, RM-523), and the integrated release verification (RM-521); Batch 3 blockers/high/medium review findings repaired; see [docs/VIOLET.md](../docs/VIOLET.md). Baseline `feature/484-violet`; see [plans/violet-workflows.md](violet-workflows.md) for RM-494–508.

## Problem

Violet's canonical models, guarded workflows and cards are strong, but recognition
is a long ordered list of whole-sentence regexes. Ordinary phrasings (including
`who is working on Day 2`, `how many scenes in Day 1`, `what is the 1st scene`,
`day 1`, `cast 5`, greetings and conversational wrappers) fail or match the wrong
subject. The stress test also found safety/correctness defects: interrogative
confirmation can apply a pending edit, some refusals leave a preview armed,
selection changes do not invalidate dependent previews, link/role/cast grammar
can reach writes incorrectly, cast-rate parsing accepts contradictory markers or
reveals redacted values, and budget drafts can guess quantity dimensions.

## Recommended architecture

Deterministic, local-only, no AI/network/external embeddings or new mutation
executor. Separate understanding, resolution, retrieval, presentation and safety;
keep `interpretViolet()` as a compatibility entry point and `VioletSession` as
the composition root.

```text
User message (text + typed @ bindings)
  → normalization (original preserved separately)
  → conversation controls parsed first (confirm/deny/cancel/hesitation)
  → request classification & safety
      ├─ read-only query planner → Reports field/collection registry + canonical models → typed answer/card
      ├─ existing guarded workflows (edits, drafts, simulations, duplicate schedule)
      └─ social/orientation, recovery, targeted Help or honest unsupported
```

### Input normalization and precedence

- Normalize apostrophes, whitespace, casing, ordinary punctuation, missing-apostrophe
  contractions (`whats`/`whos`/`wheres`), politeness and conversational wrappers for
  read requests; expand context-specific number words and ordinals (`day two`,
  `1st`/`first`, `2nd day`).
- Preserve `12A`, `12.1`, Board IDs, dates, amounts, formula syntax and literal
  note/announcement text after its delimiter. Never fuzzy-correct mutation
  targets, amounts, dates, confirmations or IDs.
- Routing precedence: controls → explicit Help/how-to/hypotheticals → strict
  write workflows → calculations/conversions/specialized explanations → typed
  schema-backed reads → social/orientation → relevant Help or targeted
  clarification → honest unsupported. A recognized incomplete scene move stays
  in scene movement and never falls into crew reassignment.

Proposed modules under `src/lib/violet/`: `language/normalize.ts`,
`language/controls.ts`, `language/social.ts`, `language/lexicon.ts`,
`language/subjects.ts`, `language/readGrammar.ts`,
`language/workflowGrammar.ts`, `language/recovery.ts`,
`language/ellipticalReads.ts`. Read flexibility never grants write authority.

### Terse and elliptical reads

Support production shorthand as a first-class read interaction; order of
`SUBJECT` and `ATTRIBUTE` is flexible, and a second bare number inherits the
preceding type inside a recognized relationship.

| Input | Expected |
|---|---|
| `day 1` | Compact day summary card (call, wrap, span, scene/cast/crew counts, location, warnings + owned actions) |
| `day 2 call` / `call day 2` | Scheduled day call |
| `day 2 scenes` / `scenes day 2` | Scheduled scene list |
| `day 2 crew` / `day 2 cast` / `who day 2` | Dated roster(s) |
| `day 2 location` / `day 2 wrap` / `day 2 hours` / `day 2 conflicts` / `day 1 budget` | Canonical day attributes; budget shows only available evidence and never invents a day allocation |
| `turnaround day 2` | Turnaround after Day 2 to next shoot day |
| `turnaround day 2 to 5` / `turnaround 2 to 5` | Elapsed wrap→call endpoints; disclose intervening shoot days instead of implying uninterrupted rest |
| `scene 12` / `scene 12 location` / `scene 12 pages` / `scene 12 cast` | Compact scene record / scene-scoped fields |
| `cast 5` / `cast 5 scenes` / `cast 5 days` / `cast 5 call day 2` / `cast 5 rate` | Cast summary / appearances (including unplaced/Boneyard) / dated work / call chain / permitted validated rate |
| `prop 7`, `director`, `camera dept`, `tomorrow`, `budget` | Element summary, role holder(s), department roster, day summary, active budget totals/warnings |

Bare `2` asks whether day/scene/Board ID; `day 2 5` asks the relationship; duplicate
IDs clarify. Shorthand stays read-only: `move day 2` explains supported workflows
without a preview; `day 2 7am` asks what the time means; `cast 5 £500` never
implies a booking update; `scene 12 day 5` never assumes movement; `delete cast 5`
refuses destructive editing or offers removal-impact. The elliptical parser returns
read-query types only and cannot construct `VioletEditRequest`, authorize a
workflow or supply an affirmative reply.

### Reports Designer field/collection query engine

Reuse the existing registry rather than maintain a parallel field list:

- `getReportFieldDefs(project)`, `getReportFieldMap(project)`, `searchReportFields`
  and `reportFieldValueByKey` (`reportFields.ts`), plus scope helpers
  (`fieldsForScope`, `lookupAttributeFields`) and `fieldValueSafe`.
- `buildReportCtx` and `resolveCollectionItems` (`reportData.ts`), and
  `reportSceneInfoFor` for unscheduled scenes.
- `reportTokens.ts`/`reportSummary.ts` only for internally generated, approved
  expressions — never raw user text as executable tokens or report HTML.

Proposed modules: `query/types.ts` (typed `VioletReadQuery`: get/list/count/sum/
min/max/compare/ordinal with subject, fields, filters, groupBy, ordering,
scheduled-vs-captured timing), `query/context.ts` (one lazy context per request
from active project/schedule/calendar), `query/fieldCatalog.ts` (subject-scoped
discovery from keys, labels, groups and approved synonyms), `query/aggregate.ts`,
`query/disclosure.ts`, `query/execute.ts`, `query/answers.ts`.

Key rules:

- **Scope-qualified field identity** (`(scope, key)`): `pageCount` exists twice
  (scene page count vs document pagination); resolve via scoped definitions and
  add a collision regression test without changing report rendering semantics.
- **Placement matters:** report `scenes` contains scheduled scenes; project-wide
  questions deliberately include Boneyard/unscheduled scenes and never silently
  drop them.
- **Typed values and aggregation:** count canonical item identities; use typed
  numeric/currency/time/page/rate models, never aggregate formatted strings;
  preserve ties, zero, unknowns, incomplete totals and excluded contributors.
- **Disclosure allowlist:** default-deny contact details, addresses, private notes,
  hidden fields and sensitive pay data; keep dedicated financial disclosure rules.
  Exclude document counters, HTML, arbitrary URLs, cell refs and unrestricted lookup
  expressions. Render plain text in existing Violet cards.
- **Ambiguity:** ask when the subject/field/relationship is unclear; never pick an
  arbitrary first candidate.

Examples enabled: `What is the 1st scene?` (first scheduled scene in stripboard
order, disclosed), `scene 1 location/set/page count`, `how many scenes in Day 1?`,
`who's the director?`, `who is the camera operator?`, `when does Day 2 wrap?`,
`which props are on Day 2?`, `how many scenes does Mary have per day?`.

### Controls, session integrity and domain/financial correctness

- Parse confirmation/denial/cancel/hesitation before broad prefix stripping;
  interrogative `can you confirm?`/`ok?` never authorizes a write; refusals
  (`no, cancel`, `don't do it`, `no please`, `cancel please`, `wait`) disarm the
  proposal; preserve literal punctuation in notes/announcements.
- Scope-bound references and card action IDs to the session, owning message,
  proposal and lifetime; store selection revision/reference origin in previews,
  simulation Review and duplicate requests; revalidate bindings before every
  Review/Apply. Selection/day changes or stale references require fresh preview.
- Apply strict safety/write rules to every write-capable grammar (crew-role
  create, cast, booking, notes, links); structured scene-assignment phrasing takes
  precedence over free-form cast creation.
- Enforce canonical link eligibility (sets are anchor-only) at drafting, edit,
  Review and confirmation.
- One strict money/amount/period/currency parser shared by budget drafts,
  conversions, mixed-rate arithmetic, cast rate classification/queries and
  booking drafts; reject malformed grouping, conflicting symbol+code, unknown
  explicit currencies and contradictory rate periods; redact both raw rate fields
  for redacted records.
- Preserve quantity dimensions in budget drafts (days vs hours/weeks);
  reject/ask when dimensionally ambiguous; keep displayed working consistent with
  integer-cent computation.
- Fix `Just Cast` casing, immutable multi-date context resolution (`compare day 1
  and that day`), empty/unresolved query result handling, in-flight filter/clear
  policy, stale simulation target identity, expired handoff/review controls,
  broken department-link validation, formula/global routing, existing-vs-potential
  stale-quantity accounting, duplicate-schedule list validation, ambiguous break
  durations and contradictory editable fields.

### `@` mentions, autocomplete and formula compatibility

Implement context-aware `@` references as the discoverable/precise input path while
plain text and shorthand remain fully supported. Existing plumbing to reuse:
`reportLookup.ts` (`buildLookupTokens`, `elementLookupKey`, `splitElementLookupKey`,
`lookupAttributeFields`, `lookupTargetItem`, `referenceOffer`,
`lookupReferenceLabel`), `RichTextEditor.tsx` two-stage `@item` → `.attribute`
interaction, `useReportAttributeMenu.ts`, `formulaLinePicker.ts`,
`formulaRefEditing.ts`, `formulaBook.ts`, `FormulaField.tsx` kit `SearchMenu`
patterns, and `VioletModal.tsx` composer extraction. `lookupItemsFor` is private;
use `buildLookupTokens` initially and extract a shared provider only if profiling
justifies it.

- Typing `@` opens grouped searchable suggestions (days, scenes, cast/elements by
  category, crew/roles/departments, locations, budget lines/accounts/globals,
  fields). Optional explicit entry namespaces: `@day:2`, `@scene:12`, `@cast:5`,
  `@prop:7`, `@crew:Sam`, `@role:Gaffer`, `@dept:Camera`, `@location:Stage A`,
  `@line:Camera days`, `@account:Locations`, `@global:SHOOT_DAYS`, `@field:Call Time`.
- After a bound subject, `.` offers scoped report attributes
  (`[@Scene 12].[Page Count]`, `[@Day 2].[Call Time]`, `[@Camera days].[Quantity]`)
  via `lookupAttributeFields`/`referenceOffer`/`searchReportFields` + disclosure;
  honor `CHILD_NAVIGATION_ENABLED = false` and expose only Violet's approved
  relationships.
- Bind mentions to canonical identities behind readable labels: scene ID, day
  scope/date/governing daybreak, cast/element IDs, crew person, role/department key,
  location ID, budget version+line/account ID, global identity, scope-qualified
  field key. Revalidate against the live project on Send and before Review/Apply;
  deleted/renamed/re-IDed/other-version targets ask to choose again. Never trust
  pasted internal identities.
- Preserve existing formula `@` semantics: `Evaluate @Location days.Qty * 2`,
  `@line2.Rate * 3` keep working unchanged. Context-sensitive completion:
  ordinary question → project refs; explicit formula expression → budget lines/
  permitted formula entries; after bound mention `.` → report attributes; after
  formula line `.` → `Qty`/`Rate`/`Mult`/`Total`; literal note/announcement text
  preserves `@` unless the picker is opened; pasted text/emails not auto-resolved.
  Serialize bound IDs through the canonical formula engine; never re-search a
  display label after confirmation or execute arbitrary report-token syntax.
- Extract composer to `src/components/violet/VioletComposer.tsx`,
  `VioletMentionMenu.tsx`, `useVioletMentions.ts`; new lib modules under
  `src/lib/violet/mentions/` (`types`, `catalog`, `search`, `editing`,
  `formulaAdapter`, `richTokens`). **Delivered shape:** mention mode renders the
  shared kit `RichTextEditor` Token extension (same chips as Reports Designer) for
  selected mentions and linked `.` attribute chips, while the grouped
  `@`/`.` autocomplete stays on the inline kit `SearchMenu` (category/custom
  icons, balanced results, counts, ARIA combobox sync). Formula mode switches
  automatically to the plain formula input using the canonical formula book and
  atomic reference editing. Requirements: arrows/Enter/Tab accept without
  submitting, Escape closes menu before modal, Backspace/Delete unbinds safely,
  manual edit invalidates binding, touch inserts once and retains focus, paste
  treated as text, screen-reader announcements, IME suppression, bounded
  suggestions. No separate `@` or `fx` buttons; inline typing is the entry path.

## Phased roadmap (proposed RM-511–523)

| Item | Scope | Depends on |
|---|---|---|
| **RM-511** | Regression foundation: committed deterministic transcript corpus/harness, baseline routing classification, terse/reference/formula fixtures | — |
| **RM-512** | Confirmation/refusal safety, negative precedence, literal boundaries, unsafe-wording coverage for every write-capable grammar, no terse write inference | 511 |
| **RM-513** | Session identity/target integrity: scope-bound refs, action ownership/lifetime, selection/day revision invalidation, pronouns/selected resolution, stable simulation targets, mention-ready binding model | 512 |
| **RM-514** | Domain invariants: link endpoint eligibility, duplicate list/break/field validation, malformed department links, strict filters/modifiers | 512 |
| **RM-515** | Financial correctness: shared strict currency/amount/period parser, rate redaction/classification, quantity dimensions, rounding/display, disclosure allowlist | 511 |
| **RM-516** | Immediate conversational slice: normalization, social/identity/orientation, Help confidence, common WHO/wrapper/bare-subject aliases, `Just Cast` casing | 512 |
| **RM-517** | Schema-backed query foundation + `language/ellipticalReads.ts`: report context, typed query types, scope-qualified field catalog, disclosure, headless mention catalog/bindings | 513–515 |
| **RM-518** | Everyday reads: subject-type-first WHO/WHAT/WHERE/WHEN, roles/rosters/performers/locations/timings, typed `@` mentions integrated into queries, bare-subject summary cards | 516–517 |
| **RM-519** | Aggregates/compositional queries: counts, ordinals, filters/intersections, comparisons, grouping, endpoint inheritance, missing-evidence handling | 518 |
| **RM-520** | Conversation/workflow recovery: follow-ups, multi-date resolution, date/time aliases and clarifications, calculator/formula/global routing, near-miss workflow recovery | 518–519 |
| **RM-521** | Integration/release: host/UI, docs/Help, regression parity, performance bounds, accessibility/manual checks; bundle 522–523 if included | all |
| **RM-522** | Violet project mentions and autocomplete: composer extraction, inline `@` search, grouped results, bound identities, scoped field completion, keyboard/touch/a11y | 513, 517, 518 |
| **RM-523** | Violet formula autocomplete and reference editing: budget formula mode, line/property/global selection, canonical serialization, atomic editing, formula compatibility | 515, 520, 522 |

Quick high-impact slice: RM-511–516 (safety/confirmation, target integrity, domain
and financial correctness, ordinary WHO/wrappers/greetings) before the full schema
query engine. Keep `VioletSession` as composition root; extract conversation,
language and query responsibilities rather than growing `session.ts`.

## Verification and acceptance

- Reconstruct a permanent deterministic corpus from the stress test matrices:
  utterances/sequences + fixture/scope → expected semantic query/subjects/fields/
  reply facts/controls, dispatch count, project JSON and undo-depth deltas.
  Assert semantics over brittle full-sentence snapshots.
- Gates: zero accidental confirmations/wrong-target/shared writes; zero dispatch
  and unchanged project/history for reads/drafts/simulations; exactly one dispatch
  and undo entry for authorized writes; financial counterexamples refused or
  correct; existing documented examples preserved; ≥95% of reviewed supported-
  intent paraphrases route correctly; unsupported questions get clear recovery and
  no confidently unrelated project answer; registry parity for representative
  fields.
- New unit suites: controls, references/selection, schema fields/aggregates,
  conversational recovery, `violetElliptical.test.ts` equivalent-question groups/
  bare cards/ordinals/turnaround endpoints/Boneyard/duplicate IDs/zero writes,
  `violetMentions.test.ts` and `violetMentionFormula.test.ts` binding identity,
  stale/renamed/project-version invalidation, duplicate names/IDs, pasted tokens,
  redacted fields, existing formula results, autocomplete submit/IME/keyboard.
- Run existing Violet suites throughout; `npm run lint`, full `npm run test:unit`,
  `npm run test:smart` during work, full `npx playwright test` before completion;
  extend smart selection; targeted browser checks for stale binding/accidental
  submit/wrong target; manual keyboard, touch, positioning, accessibility and
  visual checks. Verify no network calls and RM-490 remains blocked.

## Risks

| Risk | Mitigation |
|---|---|
| Broader grammar recognizes writes | Read flexibility separate from strict write authorization; controls first |
| Report fields leak sensitive data | Explicit disclosure allowlist; dedicated rate policy; never render HTML |
| Registry key collisions (e.g. `pageCount`) | Scope-qualified definitions + collision tests |
| Report collections omit Boneyard | Explicit placement scope + canonical project-wide fallback |
| Cached answers stale | Request-scoped context + immutable project/version identity |
| New grammar breaks familiar commands | Preserve public intents; compare old/new routing on corpus |
| Large projects slow | Lazy context, bounded matching, paging, representative benchmarks |
| Unsupported features look available | Explicit unsupported catalogue + approved recovery wording |

Rollout: safeguards first, then conversational recovery, scalar schema reads,
aggregates/multi-turn, then mentions/formula autocomplete. Existing specialized
answers stay authoritative until replacements demonstrate parity.
