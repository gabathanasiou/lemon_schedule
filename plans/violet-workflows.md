# Violet — conversations, cards and production workflows

Status: proposed architecture for RM-494–508 in the [roadmap](../docs/ROADMAP.md). No runtime changes in this plan. Read [the current manual](../docs/VIOLET.md) and [original safety contract](violet.md#follow-ups-and-safe-execution-485-488490) first. The original exclusions on visual design and wider edits are revisited here; each new capability stays off until its own checks pass.

## What is feasible

Lemon already has a local TypeScript interpreter, a session, canonical scheduling and budget calculations, a React host, compact Glide editors and guarded project actions. Keep them. No model, external service, new database, agent bridge or generated code is required for supported questions. Arbitrary English, missing production data and unrestricted sequences of commands have no such guarantee.

| Delivery | What the user gets | Constraint |
|---|---|---|
| First slice · 494–496 | Ask for shoot days → choose an actual date → brief → cast and crew → review a day call | Use existing reads and existing local edit pilot. A narrow screen must work without a canvas. |
| Context and queries · 497–502 | “Just cast”, “Which of those work Friday?”, rates, links, explanations, comparisons and readiness | Add one tested vocabulary and data source at a time. Report missing evidence. |
| Actions · 503–506 | Select matching strips, prepare forms and reports, review local changes | Each destination owns its selection and editing rules. Start with handoff where a safe write adapter is missing. |
| Scenarios · 507–508 | Compare a hypothetical move; eventually create a reviewed alternative schedule | Requires isolated calculation and a proven all-or-nothing commit. Shared edits still require 490 per capability. |

### Why change the host

In the seeded *It's a Wonderful Life* project, “How many shoot days?” answered 30, packed eight dates and calls into a paragraph and left 22 behind an ellipsis. Two starters asked about tomorrow, outside that schedule. `src/components/VioletModal.tsx:131` scrolls to the bottom even if the headline is above the viewport; `:197` gates preview buttons on the latest reply kind. A clarification can hide the controls while the session still accepts “yes”. Picking a choice also needs to leave a visible answer in the thread.

## Experience

Use Lemon’s kit shell, focus management, typography and project identity. Give Violet a small original SVG portrait with a distinctive silhouette at header size, a restrained orchid/lavender highlight and a softly tinted inner surface. Keep warning, danger and project colours meaningful. The Siri reference is about responsiveness: a halo settles as the portrait opens, a narrow focus highlight moves once, and a reply rises a few pixels over 140–200 ms. Let the kit own overlay geometry. No fake typing, continuous glow, glitter, sound or artificial delay. Reduced motion removes movement and decorative cycles.

- **Opening:** portrait, “Violet”, one close control, “Ask Violet…” and up to four useful starters. Prefer the selected day, then the next dated shoot, then a labelled past day or schedule overview. Budget and Help have their own starters. Never manufacture a date. Put local processing and scope information in an optional About view. Explain restrictions at the point of use.
- **Working:** a compact non-blocking desktop panel lets the user inspect the selected records. Start with the kit modal; prove focus, shortcuts and background interaction separately before adding the panel. Use a visible-frame sheet/modal on narrow screens. Minimise preserves the in-memory thread, cancels actionable previews and warns about dirty drafts. Close clears it. Never store transcript, rates or contacts in project data, URLs, analytics or browser storage.
- **Replies:** answer first, one relevant card if helpful, then two or three next actions. Show the start of long replies. Keep the input reachable; preserve a typed draft when tapping a suggestion. Use a labelled input, native form submit, a polite log, accessible names and keyboard paths. Announce the answer once. Keep card details navigable separately. Never animate a mounted cell editor.
- **Voice:** clear, warm and specific. “30 shoot days.” “No shoot is scheduled for Monday. Next shoot: Tuesday, 1 September.” Only say “day off” for a recorded status. “I found two Marys. Which one?” “This preview expired. Review again.” Avoid roadmap IDs and repeated instructions. Keep incomplete totals, warnings and ambiguous units visible even when working is collapsed.

### How an answer arrives (495)

For “Who's working Monday?”, **“12 cast · 24 crew”** appears immediately. The portrait glances toward the reply. Cast and crew sections settle in one after the other; the final beat reveals “Show scenes” and “Open day”. A one-line answer appears in one beat. These are sample counts, never placeholder data in a real answer.

- Compose the whole answer first. Reveal semantic lines (sentence, list item, calculation step or row group) with opacity and a 3–5 px rise, staggered about 60 ms. Group after four beats; finish within 400 ms regardless of length. Never split by screen wrapping, wait per character or measure text to drive the effect.
- Reserve final space immediately. Mount the live region once with the complete accessible answer. Keep copying, selection and scrolling stable. Never stage warnings, before/after values or confirmation controls out of order. A proposal appears together with its consequences. Glide paints the full table at once; animate the surrounding summary only.
- Tap the reply background, focus an action, start typing or send again to finish instantly. Never intercept a link, editor, selection or scroll gesture. Reduced motion skips the sequence. Animate only a new message ID once; never replay after resize, history restoration, scrolling or data refresh. Cancel pending motion on close and scope change. Motion must never drive execution, expiry or announcements.

## Boundaries and data flow

1. **Host** captures a read-only scope and explicit selection. Text, a tapped follow-up and an editor submission are separate input types. The host alone can navigate or dispatch. Keep React and stores outside `src/lib/violet/`.
2. **Conversation** extends `VioletSession` (`src/lib/violet/session.ts`) and the bounded grammar in `interpret.ts`. Resolve typed references and missing slots. Route to Help, a read, navigation, a draft, a simulation or a proposal. Split domain handlers out of the session as they grow.
3. **Query** resolves a typed request against the current project through canonical helpers. Return values, record keys, scope, source, completeness, warnings and permitted next steps. No editor code, arbitrary field paths or UI strings as input.
4. **Action** resolves a named capability to a destination or a domain plan. Extend `src/lib/violet/plans.ts:176` and `:182` for preview and equivalence. Reuse UI validation and the guarded store path. Never run raw reducer actions from text, cards, Help or MCP.
5. **Composer** maps facts to an accessible sentence, optional typed blocks and labelled actions. **Renderer** uses an exhaustive block registry with a plain-text fallback. Keep deterministic templates for singular, plural, empty, unknown, incomplete, stale and refused cases. A presentation change cannot alter the operation.

### Reply contract (494)

Extend `VioletReply` in `src/lib/violet/types.ts:45` additively. Keep the existing headless text, details, source, choices and numeric result. Both text and blocks derive from the same facts; never parse text to reconstruct a card.

| Part | Required meaning |
|---|---|
| Envelope | Message ID, reply kind, plain answer, relevant project/version/date scope, source references and completeness. Distinguish fact, estimate, hypothetical and verified outcome. |
| Block | Discriminated kind, title, stable row keys, typed display values with units and basis, optional bounded page, total and warnings. No JSX, executable callbacks, store objects or unrestricted links. |
| Action | Label, capability ID, opaque reference to session-owned targets, owning turn and validity. Derive visibility from current capability and access; check again on activation. |
| Pending state | One clarification, draft or proposal; issue time, expiry, origin and outcome. `proposed → applied / cancelled / expired / superseded / unverified`. Keep historical cards readable, strip stale controls. |

Use a small set of layouts: **value** (money, calculation, counts), **record** (day, scene, person, permitted contact, location), **collection** (rows, rankings, comparisons, optional small chart with equivalent table), **sequence** (call chain, relationships, explanation, Help), **checklist** (warnings, readiness), **review** (editable draft, before/after, simulation, result). Preserve scene strip colours, Board IDs and account numbers. Expand long lists in pages with an explicit total and “Open in …”. Include source/version in details and link through a known destination only.

### Glide in cards (496)

Use ordinary text, buttons and kit fields for a single value or choice. Use `InlineGlideTable` (`src/components/InlineGlideTable.tsx:168`, [editor rules](../docs/GLIDE-BREAKDOWN.md#inlineglidetable-srccomponentsinlineglidetabletsx)) for dense comparisons or several related inputs. Reuse semantic cell roles, time keypad, entity and formula editors only where the shared editor supports the field. Full workspaces retain column management.

- Mount one active grid on demand. Older cards keep a compact semantic summary. Bound height and row count; page large sets. Offer the same records and editable fields as a labelled list/form for touch, narrow widths and assistive technology. Do not rely on canvas pixels for meaning.
- Snapshot ordered stable keys and editable columns. Resolve each complete `onCommit` edit/paste/fill/clear operation against that mapping, validate as a unit and change **only the local draft**. Reject invalid, stale, computed or protected cells. Never let a picker create a project entity during drafting. If the standard editor cannot separate these effects, open the existing editor instead.
- Finish or cancel an active cell before review. A changed draft invalidates the proposal. Show field errors, affected count and warning details; **Review** rebuilds the plan, **Apply** submits its ID. Blur, scrolling, Enter in a cell and closing an overlay cannot apply a project change. Register dirty state with existing in-flight edit handling; resolve the draft's own buffer before the live guard runs. Never suppress unrelated edits.
- Reuse the modal overlay layer, stable editor provider, active-grid clipboard ownership and Escape ordering. Test keyboard entry, IME, paste, touch keypad, zoom, narrow widths, reduced motion and a second grid behind the panel. Avoid transforming canvas ancestors while editing.

`InlineGlideTable.tsx:2464` uses `touchAction: none`. Keep space outside the canvas for scrolling the conversation and verify finger scrolling and keyboard dismissal on iPad.

## Conversation and query model (497–502)

**Context** is scoped to the project, user/access, schedule, calendar, relevant budget version, local date, tab and selection revision. Hold a bounded recent subject, explicit date, last query and ordered result keys in memory. A selection adapter supplies typed IDs from the owning view; “this” requires an unambiguous selection. Prefer explicit names/dates, then a clear reference to a result, then a compatible selection. Ask on conflict. “Those” narrows the previous set; “What about Mary?” replaces a compatible subject. A new independent request starts fresh.

Keep the current two-minute pending expiry; show it in the UI and recheck in the session. On tab/selection change clear dependent references and controls. Project, version or access changes clear private state. Resolve relative dates again across midnight. Re-read results on use; if membership changed, show the difference before selection or review. Never infer an edit target from an ambiguous pronoun.

**Canonical references:** allow production-day references by schedule number (“Day 2”, “Day 12”) alongside dates/labels, and entity references by Board ID (`elements.ts`/`boardIds.ts`, RM-510). Keep day numbers separate from scene numbers and dates; clarify unknown/duplicate/ambiguous IDs and never guess a write target.

**Query shape:** subject → allowed relationships → typed filters → optional grouping/aggregation/comparison → sort and page → projection. Start with intersection, exclusion, missing, count, min/max and rank. Use authored aliases and typed slots; consume the whole request. Keep the 500-character limit, bound hops/rows and terminate cycles. Unsupported modifiers must not silently broaden a result. Keep Help phrasing ahead of edits. A query never grants write authority.

| Question | Canonical evidence and limits |
|---|---|
| “Which exterior night scenes with George have no location?” | Resolve cast by Board ID (`src/lib/elements.ts:28`); use the category registry for other fields. Distinguish scene location, set and day master location. Separate unplaced scenes from dated appearances. |
| “What's linked to George? Why is this prop here?” | Traverse typed incoming/outgoing edges (`src/lib/links.ts:23`). Only element-to-element links propagate. Crew, department and location edges are associations. Explain current paths; historical cause requires recorded provenance. |
| “Who's in scene 12 / on Day 3?” | `src/lib/violet/project.ts:24` and `src/lib/dayViewModel.ts:182`. Resolve duplicate scene numbers explicitly. Distinguish character, performer, assigned crew, no-call, holds and additional elements. Count unique days separately from scene appearances. |
| “Why is Mary's call 05:30?” | Trace `src/lib/callTimes.ts:808`, crew call resolution and governing day metadata. Show stages, offsets, overrides and dependencies. Distinguish scheduled time from actual work. |
| “Which actors working Friday earn over £500/day?” | Booking `rate` and `per` are strings (`src/types.ts:476`). Compare only known matching currency and unit. Show excluded unknowns separately. Respect field visibility; do not leak hidden amounts via ranking, counts, copy or follow-ups. |
| “How much is left in camera?” | Reuse RM-509, `src/lib/budget/calc.ts:390` and `src/lib/budget/costReport.ts:176`. Identify estimate, paid/actual, committed and forecast basis. Distinguish booking terms, captured pay, budget and assessed overtime. Never infer spend from a rate. |
| “Compare A and B. Are we ready?” | Explicit version pair, same calendar unless requested otherwise. Match by stable identity and disclose unmatched records. List checks run, warnings, missing inputs and skipped checks. No claims about external bookings, travel, safety or legal compliance without evidence. |

Compute on demand. Share a schedule snapshot or budget model within one request. Benchmark large projects before adding caches; key any reuse by immutable inputs and scope. Never compute all project answers per keystroke. Add synonyms and negative fixtures alongside each new capability.

## Actions and scenarios (503–508)

Register each capability once with accepted inputs, required evidence, visibility, authority level, validator, preview, outcome and examples. Derive suggestions from enabled entries. An unsupported action offers a relevant editor or a precise explanation.

| Level | Behaviour | Examples |
|---|---|---|
| 0 · Read | Immediate, no project writes | Explain, filter a result, calculate, compare |
| 1 · View | Explicit, reversible workspace operation | Open via `go`, select matching strips, highlight, temporary filter with Clear; never silently change project versions |
| 2 · Prepare | In-memory draft or handoff to existing editor | Prefill crew details, report design, formula or rule; no project changes on open |
| 3 · Change | Supported local operation only, explicit reviewed confirmation | Day call, move, approved booking or budget edits after individual gates |
| 4 · Sensitive | Existing dedicated workflow owns review and execution | Deletion, destructive merges, publishing, sending, sharing, approvals, payments, external exports |

For level 1, wait for the destination to mount, verify selected keys and report partial or hidden matches. Respect pop-outs, active edits and stripboard container boundaries. For level 2, check whether the destination auto-saves; keep a separate draft if opening would mutate. For level 3, follow [the existing confirmation protocol](violet.md#follow-ups-and-safe-execution-485-488490). Recheck locks, access, held rows, scope, warnings and exact affected set. Consume once, verify fresh state, never auto-retry. Shared edits stay off until RM-490. No blind undo.

**Simulation** extends the isolated move preview in `src/lib/violet/plans.ts:128–147`. Take a frozen input snapshot, run only reviewed pure domain transformations on isolated data, recompute the same read models and return a labelled diff. No dispatch, persistence, generated live records, presence, external calls or history. Unknown impacts stay unknown. “Review move” requests a new live plan; simulation itself cannot be confirmed as a write.

**Multi-step** starts with one bounded template: duplicate a schedule, move a resolved set on the copy, check conflicts. No free-form chaining. Preserve the original, use temporary identities and validate the whole result before publication. Require a single atomic store transition with one undo entry or a proven rollback mechanism. `BATCH_START`/`BATCH_COMMIT` groups history only. If failure injection cannot prove isolation, ship a read-only scenario and handoff only.

### Worked conversation and release gates

| Turn (illustrative) | Expected evidence |
|---|---|
| “Who works one day?” → “Just cast” → “Which of those work Friday?” | Six unique cast keys narrow to three in the same version. Clarify Friday if needed. |
| “Show their scenes” → “Select them” | Five distinct rows, including shared scenes once. Destination confirms five selected. Zero project writes. |
| “What if we move them to Thursday?” | Show both days, call/wrap deltas and new/resolved warnings. Project and undo depth unchanged. |
| “On a duplicate schedule” → change one source row before confirming | Old ID fails, no copy created. Fresh review required. On success verify copy and original independently. |

For each slice run `npm run lint` and `npm run test:unit -- src/lib/__tests__/violet.test.ts`; extend smart selection and run the full Playwright suite for behaviour. Unit-test deterministic transcripts, near misses, scope switches, duplicate identities, missing facts, stale previews, no-write paths and verified results. Reserve browser automation for silent failures such as wrong rows, paste leaking into the project or duplicate dispatch. Manually inspect the seeded project, blank projects, both themes, keyboard, touch, screen reader and reduced motion. Keep [the runtime manual](../docs/VIOLET.md) current as each slice ships.
