# Violet — a local, rule-based assistant for Lemon

Status: original scope, RM-484–492. See the [runtime manual](../docs/VIOLET.md) for delivered behaviour and the [next architecture](violet-workflows.md) for cards, queries and actions (RM-494–508). Shared edits remain gated by RM-490.

## What should work first

Give Violet the same project a production coordinator is looking at. Ask “What's tomorrow's call?”, “How do I change it?”, “What's 15% of our budget?” and “Set tomorrow's day call to 07:30”. These are four different requests: read a fact, find instructions, calculate a result, propose an edit. Getting that distinction right is the first release criterion.

- English text in, structured result out. Local rules, exact project facts, authored Help copy and arithmetic using Lemon's existing evaluators. No model, embeddings, training, remote interpreter, agent connection or new service.
- Build and test the conversation in a headless runner first. A small host can later render the same replies and offer choices. Visual design, voice, avatars and persistent chat history are outside this plan.
- Start with schedule questions and Help. Enable navigation separately. Pilot one reversible edit in local projects, then a scene move. Keep shared projects read-only **for Violet** until the collaboration checks below pass.
- No general scripting, automatic chains, background changes, publishing, messaging, deletion, sharing or money edits. An unsupported request should leave the user with a useful example or a relevant Help link.

## Where Violet fits

```text
text or explicit choice + current context
  → recognise intent and capture literal values
  → resolve dates, records and missing information
  → Help search | project query | navigation request | proposed change
  → typed reply with source, choices or before/after values

confirmed proposal → revalidate against current project → app dispatch → read back
MCP client        → existing consent-gated bridge       → app dispatch
```

Lemon already shares a write contract: `Action` (`src/store/reducer.ts:183`) and the reducer. MCP accepts arrays through `apply_actions` ([API](../docs/API.md), lines 115 and 141). Its submitted count cannot prove a change took effect. Violet runs inside the app and uses the ordinary guarded edit path. Keep MCP consent and schemas independent. Never enable the bridge, call a loopback server, use `window.__lemonSchedule`, or accept raw action names, JSON payloads or arbitrary object paths from text.

The **intent catalogue** describes the few operations Violet understands. The store remains responsible for applying changes. A new reducer action confers zero new Violet capabilities. When a UI handler owns a needed check or calculation, extract that part into a shared domain function and test both consumers. Avoid rebuilding the whole store API as commands.

### Proposed boundaries

| Owner | Input → output | Constraint |
|---|---|---|
| `src/lib/violet/catalogue.ts` and domain modules | Stable ID, kind, examples, grammar, named slots, required context, handler, reply templates | One entry per meaning. Derive “What can you do?” and examples from available entries. |
| `interpret.ts` | Text + pending question → candidates with original spans and match reasons | Pure. No project access or side effects. |
| `resolve.ts` and domain resolvers | Captures + injected clock, locale, active scope and permitted lookup functions → typed values or choices | Read only the fields needed for this intent. |
| `conversation.ts` | Previous state + event → next state and result/request | Pure transitions. One outstanding question or proposal. |
| Help, schedule, budget and navigation adapters | Resolved request → sourced answer or typed destination | Reuse Lemon's models. Never parse rendered UI. |
| App host and edit adapter | Current state + confirmed proposal ID → guarded commit and observed outcome | Only this boundary can navigate or dispatch. Keep React, timers and store handles outside the interpreter. |

Illustrative contract; narrow each intent's arguments by ID in TypeScript:

```ts
type Request =
  | { id: 'help.search'; query: string }
  | { id: 'calculate'; expression: ArithmeticInput }
  | { id: 'day.call'; date: string }
  | { id: 'day.setCall'; date: string; time: string }
  | { id: 'scene.move'; sceneNumber: string; date: string }

type Reply =
  | { kind: 'answer'; text: string; source: Source }
  | { kind: 'clarify'; prompt: string; choices: Choice[] }
  | { kind: 'preview'; proposalId: string; summary: string; warnings: string[] }
  | { kind: 'outcome'; status: 'changed' | 'unchanged' | 'cancelled'; text: string }
  | { kind: 'unavailable'; reason: Reason; examples: string[] }
```

`Request` represents a completed parse. Keep incomplete captures in the conversation, never dispatch them. A choice carries an opaque ID scoped to the pending turn. A source identifies a Help section or the active project view, versions and date used. Render names and snippets as text. Keep response templates deterministic, with explicit singular, plural, zero and unavailable cases.

**Lifetime:** project data and Help content stay with their existing owners. Recompute answers on demand. Keep only pending slots, one recent resolved reference, a short-lived proposal and any eligible undo reference in memory per host. No project schema changes, transcript storage, cross-window state, raw input logs or analytics. Drop stale asynchronous responses by turn and scope. Local matching works offline with loaded data; existing read-only restrictions still apply.

## Recognition and ambiguity (484–485)

1. Limit input to 500 characters and one request. Reject oversized input whole. Keep original text and offsets; fold case, whitespace and punctuation for keywords only. Preserve `12A`, `01`, `O'Neil`, `LINK_QTY`, times and quoted names. Strip a leading “Violet,” only as direct address: VIOLET is also a cast name.
2. Handle an explicit cancel first. Accept “yes” only for a live preview. A complete new question cancels a pending edit before routing. A fragment can fill only the slot currently requested. Unknown text never counts as acceptance.
3. Match anchored, bounded, authored patterns. Give “how do I…”, “what does … mean?” and shortcuts priority over commands. Reject negated, conditional, quoted or compound edit requests. Require full consumption for edits; “move scene 12 to Friday and email everyone” must do nothing.
4. Prefer exact phrases, then grammar with typed slots, then curated aliases. Use the current tab to rank Help. If two meanings remain, ask with distinct labels. Never use registration order to choose a target. Fuzzy matches may offer examples or Help hits only. Neither a spelling correction nor Help text can authorise an edit.
5. Resolve dates against the same local calendar day Lemon displays, with a clock and locale supplied by the host. Support today, tomorrow, ISO dates and named weekdays first. Ask for an explicit date for ambiguous numeric dates or competing weekday interpretations. Echo the full date. Distinguish “Day 3” from the 3rd of a month. Reject invalid dates and ask AM/PM for ambiguous times. Recheck relative dates across midnight.
6. Resolve scene numbers as strings to stable scene and row IDs in the active version. Show duplicate numbers with headings and dates. Use Lemon's element helpers for cast Board IDs and names. Missing names never create records. No guessing between a character, performer and crew member.

Example catalogue grammar: `day.call` accepts “what's {date}'s call?” and “day call for {date}”; `day.setCall` accepts “set {date}'s day call to {time}”. `scene.move` accepts “move scene {number} [to {date}]”. Compile optional clauses explicitly. For every new phrase add a matching example and a near miss that must stay read-only.

**Dependencies:** start with TypeScript, small regexes, existing date/time helpers and a reducer for conversations. Reuse 415's search implementation. Benchmark `chrono-node` only if the date fixtures show a gap; constrain its output to the captured date span. Consider MiniSearch or Fuse.js inside the shared search layer only if measured relevance needs it. No initial Compromise, chatbot framework or XState dependency. Record browser bundle cost, licence, offline behaviour and fixture deltas before adopting any library. Never construct regexes from user or project text.

## Answers and navigation (486–487)

| Ask | Canonical answer | Missing information |
|---|---|---|
| “How do I add a line below?” / “What's LINK_QTY?” | Consume RM-415's planned `searchHelp` over Help cards, shortcuts, Dictionary and Formula Book. Return exact excerpt, section, shortcut and available destination. | Offer up to three labelled results; on no hit say so. Never invent steps. |
| “What's tomorrow's call?” / “Who's working Friday?” | Use the Day Manager model (`src/lib/dayView.ts:14`, `src/lib/dayViewModel.ts:182`). Label day call, cast and assigned crew separately. | Distinguish a non-shoot status, no scheduled day, missing assignment and no loaded project. |
| “How many shoot days?” | Count dated production days in the active schedule/calendar pair. State that scope. Exclude the pinned separator and undated sections; report undated sections separately if present. | No production dates means the dated count alone is insufficient; explain why. |
| “What's our budget?” | Use `computeBudget` (`src/lib/budget/calc.ts:390`), current budget version, existing total and money formatter. | Absent budget or restricted access differs from zero. No rates, contacts or private notes in replies. |
| “Open Day Manager” | Resolve a fixed `AppPlace` and route through `go()` (`src/App.tsx:307`). | Honour existing navigation guards. Never construct URLs from text. |

Help must work without an open project. RM-415 owns extraction and indexing; a fixture can exercise the adapter until it lands. The MCP tool and header UI can ship independently. Keep feature availability checks ahead of lookup, including suggestions. Do not load all domain models on startup or scan the project on each keystroke.

## Calculations and formulas (486, 492)

Violet answers sums, percentages and formula questions, and uses arithmetic while answering other questions. A reader must be able to see what was calculated, from which inputs and whether the figure is exact, rounded or an estimate. Calculation is read-only: “what would 10% contingency add?” shows a result; defining a project global, typing a budget formula into a cell or changing money stays in the existing budget UI.

| Ask | Resolve to | Required presentation |
|---|---|---|
| “What's 15% of 25,000?” / “(3 × 45) + 120” | Explicit arithmetic and operator precedence. `% of` means a fraction of the stated base. “Add 15%” needs a base if none is live. | The expression with substituted values, result and rounding. Bare numbers have no assumed currency. |
| “What's 10% of our budget?” / “How much is left on the location account?” | Arithmetic over figures read through `computeBudget` (`src/lib/budget/calc.ts:390`) or an account/line read model. Use the project's currency and existing money formatter. | Name the budget version and scope. Keep budget spending, committed costs and estimates distinct and show the component figures. |
| “Evaluate 3 × 500 with 10% contingency” / a project formula containing `SHOOT_DAYS`, `LINK_QTY` or a line reference | The existing expression evaluator (`evaluateFormula`, `src/lib/budget/formula.ts:412`) with a restricted, explicit context: advertised system globals (`src/lib/budget/formula.ts:63`), loaded project globals or a uniquely named budget line. Resolve `LINK_QTY` only for a resolved line, using its canonical state. | Show the substituted formula, units and current values. Use `buildFormulaBook` (`src/lib/budget/formulaBook.ts:124`) for definitions and available values. A missing symbol or context is an explanation, not zero. |
| “What is `LINK_QTY`?” / “What does CONVERT do?” | Formula Book definitions via the RM-415 index (`searchFormulaBook`, `src/lib/budget/formulaBook.ts:282`). | Exact definition and example, followed by an evaluated example only if its inputs exist. Never confuse an example value with project data. |
| “What's 3 days at 8 hours × £45/hour?” / “1.5 hours plus 30 minutes” | The same supported operators, functions and project unit definitions. Use `FORMULA_UNIT_FUNCTIONS` (`src/lib/budget/formula.ts:45`) where unit references apply. | Carry units through the working and result. Convert only with defined compatible units; refuse mixed or unknown units and currencies rather than guessing. |

**One evaluator, no second arithmetic engine.** `evaluateFormula` already provides a safe tokenizer/parser, functions and error codes without `eval`; the budget rules define when rounding occurs (`roundHalfUp`, `src/lib/budget/fringes.ts:5`). First probe whether its existing syntax covers explicit percentages and arbitrary standalone expressions. If not, extract its pure arithmetic core and reusable functions, then call that shared core from both budget and Violet; never fork the parser or edit persisted budget formulas. Use project format/rounding helpers and round money once at the defined boundary. Show necessary preview rounding separately from the full displayed working. Do not use floating point artifacts as an answer.

**Refuse rather than improvise.** Accept only expressions and authored calculation phrases, never assignments, variable definitions, date arithmetic guesses, code, cell addresses or formula writes. Bound input length, nesting, operator count and magnitude; reject non-finite results, invalid roots/factorials or exponents, divide-by-zero with the evaluator's honest error, and unknown identifiers. Currency conversion additionally needs a valid project rate; unit conversion needs the project's unit definitions. Do not invent overhead, tax, overtime, crew rates, availability or working days: calculation is not an interpretation of production policy. Financial totals remain estimates from the canonical model, not a new costing or payroll engine. No math library is needed initially; any arithmetic extracted from the budget formula module must preserve its existing tests and error semantics.

## Follow-ups and safe execution (485, 488–490)

`idle → collecting(slot) | choosing(candidate) → preview → committing → idle`. Reads can finish directly. “Cancel” discards pending state. Corrections replace the slot and invalidate the old preview. “That day” may refer to the last explicit, unique day in scope; ask again if unclear. Expire a pending turn after two minutes of inactivity. Reset on host close, sign-out, project or active version change, or access loss. Discard context-dependent references on navigation away.

**Proposal rules for every edit:**

1. Check access and applicability before preview. Deny `readOnly || !canEdit`, applicable version locks, held/blocked rows, unresolved in-flight edits and unsupported project modes. A missing guard means the capability stays disabled.
2. Resolve stable targets and calculate the before/after summary with the same domain helpers as the UI. Show project, versions, absolute date, affected records and consequences. Preserve ordinary warnings and blockers. No mutation, undo entry or generated project entity at preview time.
3. Bind a single-use ID to the exact operation, targets, relevant inputs, warnings, scope and expiry. On confirmation consume it synchronously, then re-read access and recompute against live state. Any changed meaning requires a fresh preview. Ignore duplicate confirmations and block concurrent commits. Never replay a failed command automatically.
4. Dispatch through the app once and verify the postcondition against fresh state before reporting success. Report a no-op, failure or unverified result honestly. Group related actions into one undo entry where supported; batching alone gives no rollback guarantee. Start with single-dispatch edits.
5. Offer “undo that” only if the host can prove Violet's confirmed change is still the exact latest undo entry in the same scope. Require a preview and recheck. If proof is unavailable or someone else edited, decline. Never blindly undo the user's last change.

### Worked example: one reversible change

Fixture: Sunday 20 December 2026, local project, Monday 21 December is Day 1, day call 08:00.

| Turn | Resolution | Effect |
|---|---|---|
| “What's tomorrow's call?” | Day 1, Mon 21 Dec, 08:00. Source: Day Manager. | Read only. |
| “How do I change the day call?” | Return matching Help entry if available. | No pending edit. |
| “Set tomorrow's day call to 7” | Ask “07:00 or 19:00?” | Store the requested date and unresolved time. |
| “07:00” | Preview Day 1, 08:00 → 07:00. Explain that relative scene calls follow. | Resolve the governing daybreak, including the pinned one for Day 1 (`src/lib/dayMeta.ts:27`). |
| “Yes” | Recheck, then `UPDATE_ROW` with only `daybreakCallTime` changed (`src/store/reducer.ts:200`; Day Details edit `src/components/production/day/sections/DayDetailsSection.tsx:219`). | Verify Day Manager now reads 07:00. One undo entry. |
| “Yes” again | No outstanding preview. | No second write. |

Counterexample: another window changes the call to 07:45 before “Yes”. Discard the old proposal and show 07:45 → 07:00 for fresh approval. A calendar switch cancels the conversation entirely.

**Second edit:** “Move scene 12” → ask for destination → “Monday” → preview append to the end of the resolved production day. Reuse Calendar's blocked-row checks and `moveRowBlockToSection` (`src/components/CalendarTab.tsx:1045`, `src/lib/spatialRowMove.ts:170`). Include the source, destination and changed rule warnings. Reject an unplaced destination, non-shoot date, held scene or same-day move; never create a day or clear a status implicitly. Verify row identity, unique placement, preserved day metadata and order after commit.

**Shared projects:** keep edits disabled until 456–458 provide the required replay, permission and acknowledgement behaviour. Then test revocation between turns, peer edits, failed acknowledgement, reconnect and undo ownership with two clients. Never describe a locally queued change as saved remotely. Keep a separate switch for shared writes.

## Delivery and verification

- **484 → 485:** run transcripts with fixed clock, fake lookups and a dispatch spy. Compare intent, captured values, reply kind, source and effects. Check catalogue collisions and missing examples. Include long malformed input, unknown commands, typos, negation, ambiguous dates, duplicate names, cancellation and stale choices.
- **486, 487 and 492:** independent after 485, with 492's project figures built on 487's read adapters. Compare Help excerpts to the shared index and project answers to the same models the screens consume. Verify viewer and offline behaviour with the agent bridge disabled. Calculation fixtures cover precedence, percentages, missing context, division by zero, non-finite results, rounding, mismatched units and substituted formula values. First usable release: answers, calculations, Help and guarded navigation through a minimal text host.
- **488 → 489:** enable local edits individually. Require zero dispatches for every negative fixture, exactly one for each confirmed pilot edit, verified read-back, and an unchanged project after supported undo. Exercise stale previews and interrupted commits. Keep a read-only fallback switch.
- **490:** separately gate shared edits. **491:** optional on-demand briefings compose existing queries, calculations (492) and rule violations. No background scheduler. Label the date range and link to each source; omit unavailable facts. A briefing cannot propose or execute edits.
- For each implementation: run `npm run lint`, `npm run test:unit` and the repo's behavioural verification per [TESTING](../docs/TESTING.md). Register new behavioural specs in smart selection. Cover silent data errors with seed-independent tests. Manually compare the displayed date, source and preview with Day Manager; confirm Cancel leaves the project untouched.
- To add a capability: specify example and counterexample transcripts, identify the canonical reader or guarded operation, declare required scope and permissions, implement the smallest handler, then expose it through catalogue discovery. Keep unavailable commands out of suggestions. Roll back by disabling the entry and invalidating pending proposals; no data migration.
