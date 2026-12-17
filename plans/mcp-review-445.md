# RM-445 — Can a fresh agent author a project from MCP alone?

Review of the 2026-12-16 exercise and this checkout. **Yes for basic cast and a saved report tree; no for cheap, reliable report authoring and verification.** The most expensive failure was a plausible success: the agent said “free table” after saving a different table type. Reading that same tree twice did not reveal the mistake.

Keep `apply_actions` as the mutation boundary. First fix the contradictory instructions, close the generated type graph, and give agents a small working report example plus a way to check its meaning. A parallel API of one tool per reducer action would still leave agents guessing about scope, references and rendered values.

## Evidence and limits

`docs/ROADMAP.md:1338–1354` sets a stronger acceptance test than the exercise prompt (`/tmp/mcp-exercise.ts:6–11`). The prompt asked for a “free table repeating scenes or days,” allowed a nested repeater **or** formula, required read verification and discouraged undo. It did not require two scheduled days. The harness added one scene (`:20–26`). The result is useful evidence of discoverability, not a completed roadmap verification. `plans/budget-v1.md:184–188` is a handoff, not probe evidence.

| Check | Evidence | Verdict |
|---|---|---|
| Connection | `/tmp/mcp-exercise3.log:1–7`, dev app localhost:4173, clean helper 127.0.0.1:3939, project `da54087c-a8d5-4d27-819d-171b25555c2d`. Provided cast skill matches the repo copy byte for byte. | Successful run; do not pool earlier setup attempts. |
| Cast | `/tmp/mcp-agent-run.jsonl:33` shows two named `ADD_ELEMENT` actions and one `UPDATE_SCENE` in one call, `applied:3`. `/tmp/mcp-exercise-state.json:1–94` and JSONL `:50` confirm empty cast → `1` ADA LOVELACE, `2` GRACE HOPPER; scene 1 `""` → `"1, 2"`. | Pass on empty project. No gap, collision, existing tag preservation or non-cast contrast exercised. |
| Report | JSONL `:46,50`: seven seeds → eight designs, `MCP Exercise Report`, `806db6b0-3fc6-4477-8d21-0ad2c409709e`, portrait, five body blocks and footer. Third block: `type:"table", collection:"scenes"`, eight field columns; **no `custom:true` or `customRows`**. Separate `days` repeat contains `scenesOfDay` with `scopedToParent:true`. | Creation and nested structure pass. Collection columns are field bindings, not proof of a free-table cell, pinned lookup or scope intersection. No formula demonstrated. |
| Recovery | JSONL `:36` disconnected during `make_report_block`, `:40` same project ID, history `0/0`, `:43` reconfirmed cast, scene and designs, `:46` report added, `:50` history `1/0`. | Retried construction, **not** evidence of two report write attempts. Reset cause unknown. No undo, redo, controlled reload, rendered preview or multi-day comparison. A reconnect is not a persistence test. |

### Cost baseline

* `/tmp/mcp-agent-final.md:28–50` self-reports status ×3, entities ×8, scenes ×4, registry ×3, schema ×23, design ×9 (seven seeds, new design twice), grouped block probes/builds and two writes. Treat these as the agent's ledger, not exact server counters. Parallel calls can fail before dispatch or lose sibling results.
* Owner summary: 16 execute steps. Counting JSONL `part.tool` yields **15 execute events + 1 skill** (execute lines 4, 7, 10, 13, 16, 19, 23, 26, 29, 33, 36, 40, 43, 46, 50). Execute output strings total **159,187 UTF-8 bytes**; skill 3,061. JSONL file 430,680 bytes; harness stdout 429,539 bytes; stderr empty. These are different measurements. Code Mode projects results and sometimes returns catalog searches; none measures MCP wire bytes. No comparable after-run yet.
* Three failed execute groups: rejected `budgetTable` (`:13`), unresolved `ReportPageSetup` (`:16`), disconnect (`:36`). Settled probes `:29` show four more missing types. Count per-name failures separately from whole-step retries. The agent recovered by isolating probes and re-reading state.
* Read-only local probe: `buildSchema()` deep JSON comparison with the committed snapshot matched; **144 union actions, 144 mirror entries, no missing/extra, 56 entities, 31 tool definitions**. `Buffer.byteLength(JSON.stringify(await callTool('get_schema', args, {})))` gives 5,932 bytes for `{name:'ADD_ELEMENT'}`, 6,138 for `ADD_REPORT_DESIGN`, 12,012 for `ReportBlock`, 48,415 for `{}`. `CONVENTIONS` alone is 5,747 raw UTF-8 bytes. Even 18 successful named lookups repeat at least 103,446 bytes of conventions before escaping. These are compact helper-result measurements, not observed traffic; the transport pretty-prints.

## Ranked findings

### High — wrong data or false verification

**H1. Three different cast creation contracts.** `tools/mcp/tools.mjs:28–32` and `docs/API.md:315–323` prescribe blank `ADD_CAST_MEMBER` then name it. `.opencode/skills/create-cast-members/SKILL.md:18–43` correctly says named `ADD_ELEMENT` upserts **by ID**, but incorrectly allocates the first gap. `src/store/actions/breakdown.ts:96–119,137–149` appends on `ADD_CAST_MEMBER` even for a duplicate ID; cast `ADD_ELEMENT` merges by exact ID only, never by name. A conflicting ID changes the existing person's name; the same name under a different ID creates another member. Case-insensitive name resolution is caller policy, not a reducer guarantee. `src/lib/boardIds.ts:19–33` allocates after the maximum and treats `07` and `7` as colliding. Blank-project success concealed both hazards.

**Fix:** adopt the cast recipe below in the skill; replace duplicated normative prose with a short invariant and recipe link in tool conventions/API. Distinguish the UI naming modal from agent writes (`AGENTS.md:72–76`). Correct skill `:57–59`: removing one scene tag is a scene edit; `DELETE_CAST_MEMBER` removes the member and strips the ID **everywhere** (`breakdown.ts:121–135`). Never use deletion to untag one scene. Avoid calling all custom fields comma lists: honor single-value categories (`AGENTS.md:77–79`).

**H2. The advertised report path does not identify the product's free table.** `docs/API.md:186–208` and `tools/mcp/tools.mjs:21,341–375` suggest reading templates or producing “valid” blocks. `src/types.ts:761–780,833–845,863–876` distinguishes a collection table from literal rich-text rows. Free mode overrides collection resolution. Nested blocks belong in repeat children, not `cells:string[]`. `src/lib/reportData.ts:1629,1776–1832` resolves contextual children and ancestor scope. The run produced a collection table beside a repeat, not the requested free table inside a repeated context. A valid JSON shape can print the wrong scenes or nothing.

**Fix:** ship a small executable example with explicit mode, a day parent, scene child, and a custom table inside that child. Publish structural checks for expected mode, placement, unique IDs, row width and allowed field scopes. Return diagnostics at e.g. `blocks[2].customRows[0].cells[1]` with the enclosing collection and a correction. Stop treating seed inspection as a prerequisite.

**H3. “Interpolation only” misses supported calculations; read-back cannot prove rendering.** `src/lib/reportTokens.ts:85–117,198–232,381–389`, `src/lib/reportLookup.ts:106–107,144–145,258–263`, `src/lib/reportSummary.ts:18–35,108–122,222–229` support item/path lookups, absolute and relative cell references, pinned attributes, and structured count/sum tokens. `docs/REPORTS-TOKENS-AND-TABLES.md:11–13,21` explains some of this outside MCP. `docs/API.md:206–208` correctly rules out generic block sum/count attributes but omits the token alternative. No general arithmetic expression block or Budget formula evaluator was found in this report contract. Do not claim Excel formulas, `=A1+B1`, or arbitrary code. The UI's `=` invokes a picker; it is not stored.

**Fix:** expose token capabilities and examples alongside registry scopes. Add a read-only composer using the app's canonical lookup, cell-reference and summary functions, and a bounded report evaluation probe. `docs/API.md:349–355` lists no report render, preview or reload method. `get_day` supplies an oracle for expected membership, not evidence of what printed. Until preview exists, use an independent app observer for actual Values/print results or explicitly mark that check unverified.

**H4. A successful call is not an all-or-nothing change receipt.** `src/lib/agentBridgeClient.ts:48–111` checks action envelopes, known types, blocklist and write gates, then dispatches inferred registrations before requested actions and commits in `finally`. `src/lib/debugBridge.ts:704–719` checks action type, not full nested payloads. `atomic:true` groups history; it does not roll back earlier dispatches on a later failure. `applied` is input length. For example `src/store/actions/budget.ts:44–55,144–157` returns unchanged state for guarded locked-version edits. A timeout or disconnect does not identify which writes landed. A blind retry can duplicate designs or overwrite a new cast assignment.

**Fix:** document “submitted, verify by read-back”; retain backward compatibility for `applied`. Preflight the whole plan against current state before dispatch. Return indexed errors, observed changes/no-ops where knowable, affected IDs, registration count and history before/after. Do not promise rollback without a transaction implementation. Add optional expected project ID and revision checked **in the app** before writing. On uncertain completion re-read the intended targets and reconcile; do not automatically replay or undo.

### Medium — avoidable discovery cost and unsafe assumptions

**M1. The generated contract is current but not closed.** `tools/mcp/actionSchema.mjs:18–42,77,138–159,181–219` selects named interfaces and prints TypeScript type text. `tools/mcp/action-schema.json:274–286,1473,1507,1683` names dependencies not queryable by name. Missing in the exercise: `ReportPageSetup`, `ReportCellMerge`, `ReportCellStyle`, `EmptyBehavior`, `RepeatAxis` (defined at `src/types.ts:758–759,786–805,978`). `ReportSummary` also refers to `SummaryOp` and `SummaryScope`. `tools/mcp/tools.mjs:480,565–581` recommends retrieving the whole schema even when the requested definition is absent.

**Fix:** derive reachable local interfaces and aliases from exported roots, including imported summary types; track visited names, preserve unions/optional fields, bound recursion and mark external/opaque types. Return an index, `names[]`, optional bounded dependencies and per-name misses with suggestions, distinction between unknown and referenced-but-unpublished. Return conventions once by topic or digest; keep legacy single-name calls compatible. Generate the package snapshot through `tools/mcp/gen-schema.mjs:12–18` and ship it per `package.json:9–14`. Compare source and source-free installed output, union/mirror parity and reference closure. Do not hand-edit JSON or maintain a second payload schema.

**M2. The builder's handwritten enum already drifted.** `src/lib/reportBlocks.ts:76–78,138` includes `budgetTable`; `src/lib/debugBridge.ts:985–996` exposes the registry and factory. `tools/mcp/tools.mjs:369–374,709–714` rejects that type at the input boundary in the observed client. Supplying partial columns also bypassed default column IDs (JSONL `:26`); “valid” overpromises. **Fix:** derive the enum from the canonical registry at generation, or accept a string and validate against the connected app's actual registry. Check factory parity in both delivery modes. Distinguish unknown type from illegal placement (`reportBlocks.ts:1092–1105,1138–1162`). Batch-create a tree through the factory, allocating missing block, row and column IDs and resolving local aliases before composing cross-references. Preserve existing IDs on edits.

**M3. Narrow-looking reads still move whole projects.** `tools/mcp/tools.mjs:490–497,510–541,663–665` fetches the full project for `list_entities`, including when only cast IDs are wanted; `get_project` strips script only after transfer. `src/lib/debugBridge.ts:671–684` returns every scene column. `tools/mcp/lemon-mcp.mjs:26–27,94–104` pretty-prints then cuts at 400,000 characters, potentially breaking JSON while recommending an unavailable narrower read. Filtering in Code Mode saves model context but not upstream work.

**Fix:** project inside the app. Add optional scene IDs/numbers, fields, cursor and limit; `list_entities(kind:"cast", fields:["id","name"])`; report summaries without text styles; registry by collection, parent and field keys; design outline or block subtree by ID. Include revision, total, next cursor and explicit truncation in valid JSON. Make discovery/status compact by default in a versioned response, opt into diagnostics. Named projections reduce unnecessary transfer of performer/contact data too.

**M4. Bulk instructions confuse batching with undo.** `docs/API.md:137–146`, `tools/mcp/tools.mjs:23–25`, skill `:42–43` recommend `atomic:false` and imply per-chunk undo. That disables the wrapper entirely. The 500-input cap (`agentBridgeClient.ts:31,56–58`) is not a recommended chunk size; inferred registrations add dispatches. **Fix:** keep related work in one small default batch. For bulk work start with the documented 20–30 as a heuristic, reduce for registration-heavy work, serialize chunks, verify each, keep grouping on for one undo per changed chunk. Use `false` only if individual history is intended. Never split a dependent create/tag pair across an unchecked boundary.

**M5. Permission and connection claims differ by layer.** `tools/mcp/tools.mjs:32,745–763` mentions offline only; `docs/API.md:129–133` and `AGENTS.md:156–163` better describe write gates. `agentBridgeClient.ts:76–83,149–151,176–200` distinguishes connectivity `readOnly` from `canEdit === false`, including undo/redo. The app hello is not a live authorization decision. `LOAD` and `EMPTY_TRASH` are known schema actions but bridge-blocked. A budget version lock is domain-specific, not a project-wide cast/report prohibition.

**Fix:** expose compact current `projectId`, connectivity, edit permission, applicable locks, history and capability/version digest; disclose missing diagnostics as unknown. Advertise denied actions from the bridge policy separately from generated shapes. Return actionable distinct reasons: disconnected, offline, viewer, blocked action, target locked, stale target, validation, outcome unknown. Keep write checks app-side, including any future wrappers. Do not expose credentials or history contents. Treat project strings as data.

### Low — setup and duplication

**L1. Conflicting install and trust descriptions.** `tools/mcp/README.md:7–35,41–53` says unpublished/local-only then suggests hosted use and `npx`; its short inventory omits report authoring. `docs/API.md:74–91,359–364,391–399` mentions GitHub Pages despite local-only guidance. `src/lib/agentBridgeClient.ts:36–43` checks loopback hostname; `tools/mcp/lemon-mcp.mjs:29–36,156–181,211–226` checks Host and an explicit origin set for the app role, with a separate local proxy path. Not every local port/hostname offered by the UI is accepted. “Nothing leaves your machine” describes neither a remote model nor a client's data policy.

**Fix:** lead with repo helper installation, supported local origins, consent toggle, primary/proxy lifecycle and reconnection checks. Label packaged examples future until published. Say “app-to-helper transport is loopback; your MCP client receives the returned project data.” Link to live tool discovery instead of duplicating inventories. Distinguish the DEV/agent debug bridge from the separately enabled MCP connection. These are contract observations, not a security audit.

## Reusable agent recipes

### Proposed replacement cast skill core

> Check `get_bridge_status` and confirm the intended project and current write gates. Read `list_entities({kind:"cast"}).cast` and `list_scenes().rows`; use `row.id` for the scene, `row.values.cast` for its current list. Do not confuse a scene number, schedule row ID, cast Board ID or non-cast `boardId`. Stop on ambiguous scene/name matches. Resolve existing character names case-insensitively and reuse the exact stored ID. Allocate new positive decimal strings after the highest numeric Board ID, reserving each immediately. With `1, 3, 07` the next is `8`, not `2` or `7`. Never overwrite a different person. Recheck if data changed.
>
> Ask `get_schema({name:…})` for only the actions needed. Add each missing member once by named `ADD_ELEMENT`. Merge existing scene IDs in order, deduplicate, append only missing IDs and join with `", "`. Skip unchanged writes. Send one default batch and read both entities and scene values back. Do not rely on the UI naming modal. For a display rename use `UPDATE_CAST_MEMBER`; for an ID change check collisions and use `UPDATE_ELEMENT` with the old ID and `updates.id`, then verify cascades. Untag only the target scene with `UPDATE_SCENE`.

Illustrative current request, **only** after resolving that `3` is already tagged, `7` is highest, ADA is missing and the observed props are `BOOK`:

```json
{"atomic":true,"actions":[
  {"type":"ADD_ELEMENT","payload":{"category":"cast","element":{"id":"8","name":"ADA LOVELACE"}}},
  {"type":"UPDATE_SCENE","payload":{"id":"<observed scene id>","cast":"3, 8","props":"BOOK, KEY"}}
]}
```

`props` uses names, never Board IDs. The bridge infers non-cast registrations (`agentBridgeClient.ts:95–109`); do not send a second `ADD_ELEMENT` for KEY. Verify `values.props`, `values.cast`, member identity and unchanged unrelated fields. For risky linked edits, do not assume raw dispatch runs UI confirmation flows. For large/concurrent casts a domain planner using `nextBoardId` and canonical matching is worth adding; routine small cases need no cast-specific write tool.

### Proposed report skill core

1. Ask which output is wanted: a field column per collection item, a literal grid, or a literal grid repeated in context. `list_entities({kind:"reports"})` for IDs; inspect at most one related template if useful. Get registry once, retain relevant collections and field scopes. Check `get_schema` for `ADD_REPORT_DESIGN`, `ReportBlock`, `ReportTableColumn`, `ReportCustomRow`. For edits read the target first; preserve siblings, header/footer and IDs. `UPDATE_REPORT_DESIGN` is not a generic page/name patch (`src/store/reducer.ts:252–255`).
2. Use `make_report_block({type,block})` bottom-up. Example **partial table input** below. The short local column/row IDs are illustrative; allocate unique stable IDs for supplied nested components, never copy unrelated project IDs. The current factory supplies block IDs, not a reliable recursive ID allocator. Use returned blocks, not these placeholders.

```json
{"type":"table","block":{
  "custom":true,"showHeader":true,
  "columns":[
    {"id":"sceneCol","field":"","label":"Scene","width":50},
    {"id":"copyCol","field":"","label":"Check","width":50}
  ],
  "customRows":[{"id":"sceneRow","cells":["{{sceneNumber}}","{{cellref.rel.-1.0}}"]}]
}}
```

3. Assemble this **proposed fixture**, not a claim that the run rendered it:

```text
repeat(collection:"days")
  field(field:"dayLabel")                     verify registry scope first
  repeat(collection:"scenesOfDay", scopedToParent:true)
    text(text:"Cast: {{cast}}")
    table(custom:true, customRows:...)        grid above, one per scene
```

   Use `children:[returnedBlock,…]` on each repeat. Compare `{{cellref.sceneRow.sceneCol}}` (stable absolute mirror) with the left-neighbour example. For an explicit item, `{{lookup.scenes.sceneLabel.<encoded scene id>}}` uses the actual scene ID, not its number. A neighbouring `{{cellref.rel.-1.0.sceneNumber}}` pins an attribute only if the source resolves to **one item lookup**, not the plain `{{sceneNumber}}` cell above. A fixed lookup is not a current-scene field. For navigation paths use `composeLookupPathKey`, not guessed identifiers. Check that the chosen renderer supplies context; missing/cyclic cells and invalid pins must not be mistaken for valid blanks.
4. For an aggregate, request the equivalent of `composeSummaryToken({op:"count",scope:{kind:"collection",collection:"scenes"}})` wrapped in `{{…}}`. This is a collection count, **not** a promised per-day count. `parentRows` requires an actual supplied row context. The app composes `summary.` plus URI-encoded normalized JSON; MCP exposes no dedicated composer. Test a known scoped aggregate in a supported context before promising it. Report arbitrary arithmetic as unsupported unless a new capability explicitly advertises it.
5. Submit one `apply_actions` with `ADD_REPORT_DESIGN {name, page:"portrait", blocks:[outer]}`. Diff report IDs; retrieve only the new design. Assert mode, row length, reference targets, child placement, scope and untouched seeds. A stored design ID or active ID does not establish what the per-user designer is showing. Verify rendered values separately.

## Architecture and evidence plan

**Keep** `get_schema` for syntax, registry for live vocabulary, factories for defaults and `apply_actions` for small known edits. Put short task recipes in skills, not every response. **Extend** scoped reads and plural schema lookup before adding new endpoints. **Add only where semantics cannot be inferred cheaply**: a read-only recursive report builder/validator using existing factories, token composers and scope rules; a bounded values probe using the real report resolver/renderer. Return draft tree, generated-ID map, warnings and path-specific failures without dispatch. For scope-sensitive writes a plan should bind project/revision, target IDs, proposed actions, implicit registrations and expected effects; revalidate on apply. These plan/probe capabilities are proposals, not current tools. Do not emulate print pagination in the helper.

### Controlled before/after experiment

1. Freeze commit, app/helper versions, schema digest, model, exact prompt, supplied skills and fixture hash. Run at least three independent cold sessions per variant: current baseline, recipe-only, then recipe + improved tools. Same disposable fixture and tools-only access; separate observer may set up and inspect the app. Keep the original one-scene task as a regression control. Do not compare an expanded two-day run directly with its call totals.
2. Strong fixture: two dated production days with distinct scene IDs/numbers, one day with two scenes, one unscheduled decoy, existing gapped cast and an existing tag, a known prop and an unregistered prop. Record expected membership from `get_days` and `get_day` for each day, active schedule/calendar and seed design IDs. Include a case-insensitive existing character and a conflicting requested ID. Require an idempotent second pass.
3. Request a true free table under the nested repeats, scoped field, relative mirror, explicit lookup with pinned field and supported summary. Record unsupported arithmetic separately. Compare resolved Values and print output by day, scene order/count, cast display, expected mirrors, lookup target, count, no leakage/decoy, no raw tokens or unexpected errors. Capture page text and screenshots via the observer; no preview access means **unverified**, not success. Include a negative incorrect-parent or missing-cell case in a disposable draft.
4. In a stable, isolated session record history before and after each of two grouped writes. Undo report → exactly original designs and cast retained; undo cast → original member list, tags and inferred prop registrations restored. Redo twice, compare snapshots. Wait for confirmed persistence, have the observer reload the same project, reconnect, compare IDs, normalized tree and rendered values again. History may reset; never require undo across reload. Run disconnect recovery separately, checking identity and state before any retry. No automated reload via `LOAD`.
5. Collect per-phase `tools/call` attempts at the helper, including failed calls and builder fan-out, distinct names, catalog/skill/execute steps, app RPC calls, UTF-8 result bytes on each boundary, largest result, time to first correct write, wall time, retries by cause, refused/no-op writes and undo deltas. Count proxy-forwarded requests once. Record client-side validation failures separately. Preserve a redacted call ledger, fixture and expected/actual assertions, tree diff, before/after/reload snapshots and observer evidence per run; index them from the run plan. Do not retain unrelated project data or credentials.

| Metric | Existing evidence | Proposed acceptance on matched runs |
|---|---|---|
| Discovery | 23 schema, 3 registry, 7 seed reads (self-report) | ≤2 plural schema calls, 1 scoped registry, ≤1 seed; zero unresolved required types |
| Efficiency | 159,187 execute-output bytes; MCP bytes unknown | Measure both variants first; target ≥50% lower median MCP result bytes and ≥40% fewer calls, including builders, for identical work |
| Retries | Two discovery errors plus disconnect at execute-group level | Zero avoidable shape retries; forced reconnect isolated, zero duplicate writes |
| Correctness | Cast and nested tree yes; literal table absent; rendering/history/reload unknown | Structure, rendered values, membership, undo/redo and reload pass in every run; unsupported capabilities reported accurately |

**Priority:** (1) correct cast/undo guidance and report mode examples; (2) generate reachable types and align builder capabilities; (3) scope reads and batch schema/factory work; (4) add semantic probes and guarded receipts, then rerun the matched experiment. Do not close verification from the original exercise alone.

**Non-goals:** no implementation, publication, live project changes, security audit, full suite, new formula language, duplicate renderer, hand-maintained action catalog, broad browser automation exposed through MCP, or claims of measured post-change improvement.


---

## Worker action log (2026-12-16, post-review)

Verified fixes applied in follow-up commit:
- **H1 cast contracts:** rewrote `.opencode/skills/create-cast-members/SKILL.md` with the Board-ID allocation rule (after highest numeric id; `07`/`7` collide), exact-ID upsert semantics, case-insensitive existing-name reuse policy, `UPDATE_SCENE` untag vs `DELETE_CAST_MEMBER` remove-everywhere, and single-value custom category caveat; aligned `tools/mcp/tools.mjs` cast conventions and `docs/API.md`.
- **H2/H3 report guidance:** added `.opencode/skills/author-report-designs/SKILL.md` (collection vs free table, required `custom:true` + `customRows`, placement inside repeats, token capabilities incl. field/lookup/cellref/summary, arbitrary arithmetic unsupported, no render tool so read-back ≠ render proof); aligned `tools/mcp/tools.mjs` reports conventions and `docs/API.md` Reports Designer section.
- **M2 builder drift:** `make_report_block` input no longer carries the stale handwritten enum; its description points to `get_report_registry().blockTypes` (now including `budgetTable`) and explains caller-allocated nested ids.
- **M4/H4 receipts & batching:** corrected `tools/mcp/tools.mjs` conventions/apply_actions description, `docs/API.md` Bulk edits and `tools/mcp/README.md`: `applied` = submitted count, `atomic:true` groups undo but is not rollback, verify by read-back/reconcile after disconnect; keep `atomic:true` for chunks, `atomic:false` only for deliberate individual history.
- **M1 partial schema closure:** added `ReportCellMerge`, `ReportCellStyle`, `ReportPageSetup` to `tools/mcp/actionSchema.mjs` `ENTITY_NAMES`; regenerated `tools/mcp/action-schema.json` (144 actions, 59 entities). Remaining union/reachable-local-type closure (e.g. `EmptyBehavior`, `RepeatAxis`, `SummaryOp`, `SummaryScope`, transitive local interfaces) and plural schema lookup/name index are still open.
- **L1 docs:** corrected `docs/API.md` setup (repo helper works today; `npx` package future/unpublished; allowed local origins 3000/4173; helper data-flow wording) and rewrote `tools/mcp/README.md` (live tool discovery, skills, receipts, local-only/loopback wording, not-published status).

Still open (next steps; RM-445 not closed):
- H2 executable free-table example + report structural validator/diagnostics; H3 token composer + bounded report evaluation/render probe; M1 full reachable-type closure + plural schema lookup; M3 app-side scoped reads/projections/truncation-safe JSON; M5 compact status/capability fields (partially present via `get_bridge_status` diagnostics/history).
- Controlled before/after fresh-agent experiment per §Controlled before/after experiment (matched runs, observer verification of Values/print over two days, undo/redo/reload, per-phase tool call/byte metrics). The 2026-12-16 exercise is baseline evidence only; no post-change run yet.
- Verification of this fix batch: `npm run lint` 0; `npm run test:unit` 2438 passed; no app code/runtime changes beyond MCP schema snapshot/helper docs/skills.

### Follow-up: reachable type closure + plural schema lookup (2026-12-17, commit `0a2d2d6e`)
- **M1 completed.** `tools/mcp/actionSchema.mjs` now builds a parse-only local type graph from `src/` (interfaces + aliases/unions, imported summary types, inline `import('./file').Type`, relative imports, bounded dependencies, generic declarations walked with their type parameters/constraints in scope and mapped parameters scoped) and publishes `types` (91 reachable non-entity local types, with declaration/fields/dependencies/source) + `externalTypes` (0 unresolved today). Snapshot regenerated by `npm run mcp:schema` (`144` actions, `59` entities, `91` types).
- `get_schema` now supports `names[]` (up to 40, per-name hits or unknown misses with `reason: "unknown"` + suggestions; referenced-but-unpublished names hit `kind:"external"` with opaque note), `index: true` compact index, `section: types`, `conventions: "none"` for follow-ups, and improved single-name suggestions; legacy `name`/full responses remain compatible. Docs/skills updated (`docs/API.md`, `tools/mcp/README.md`, `author-report-designs` skill).
- Unit coverage added in `src/lib/__tests__/actionSchema.test.ts` (closure of `EmptyBehavior`, `RepeatAxis`, `SummaryOp`, `SummaryScope`, `ReportCollection`, `ReportConfirmation`; no unresolved entity field refs; plural/index/suggestion behavior). `npm run lint` 0; `npm run test:unit` 2440 passed.
- **Critic follow-up (`4e379d73`):** deterministic ASCII file/priority sorting + declaration-object visited tracking in `actionSchema.mjs` (duplicate local names latent only; current closure unchanged), removed unreachable plural miss `reason: referenced-external` branch (external names remain `found:true, kind:"external"` opaque; misses are `"unknown"` with suggestions), updated `gen-schema.mjs` header, `docs/ROADMAP.md` 445 progress and this log; targeted actionSchema tests 8 passed, app lint 0.
- **Still open:** H2 executable free-table validator/diagnostics, H3 token composer + bounded report evaluation/render probe, M3 app-side scoped reads/projections, M5 compact status/capability refinements, controlled before/after fresh-agent experiment.

### Independent review round 1 (Astra Low, 2026-12-17)
Report: [plans/rm445-rm449-independent-review.md](rm445-rm449-independent-review.md). Verdict was hold kit release/app wiring; the MCP side checked out: the committed snapshot matches the source-derived graph exactly (`144` actions / `59` entities / `91` types, `externalTypes: []`); Inspector entry gates sound.
- **Fixed — generic declaration scope + qualified refs (`actionSchema.mjs`):** a declaration's own type parameters are now in scope across its members/type, and their constraints/defaults are walked (`Probe<TProbe extends Bound = Bound>` → dependency `Bound`, no bogus external `TProbe`); namespace imports (`import * as NS from './x'`) resolve `NS.Type` against the local module's declarations; unresolved qualified names (`Namespace.Missing`, `NS.Missing`) are reported in `externalTypes` as opaque instead of silently dropped; namespace-qualified heritage clauses resolve/report the same way. Synthetic temp-root fixture test added; no current snapshot drift.
- **Fixed — prototype names as false hits (`tools/mcp/tools.mjs` `resolveSchemaName`):** both `entities` and `types` lookups now use `Object.hasOwn`, so `constructor` / `__proto__` / `toString` miss in single and plural `get_schema` calls (test added for both).
- **Wording corrected:** this log no longer claims generics are excluded; remaining known graph limit is that the 80-dependency / 600-visited-declaration bounds truncate silently — add a diagnostic if larger graphs ever matter.
- **Verification:** `src/lib/__tests__/actionSchema.test.ts` 10 passed; `npm run lint` 0; full app unit 2442 passed (207 files); targeted budget E2E 2 passed. App commit `749cb903`.


### Verification round 2 (Astra Low, 2026-12-17, report `plans/rm445-rm449-fixes-verification.md`) — MCP lows fixed
- **Verdict context:** round-2 verification held kit release/app wiring for residual kit findings; it confirmed the MCP snapshot in sync (144 actions / 59 entities / 91 types / `externalTypes: []`) and found two remaining low graph edges, both fixed in app commit `b72eb85c`:
  - Interface traversal now walks each complete member with declaration scope, so method signatures and index/call/construct signatures are included (method-level qualified refs such as `Namespace.MethodMissing` are reported/resolved); earlier code only walked property/index value types.
  - Unresolved-reference filtering now drops only bare builtin names, so qualified names whose root matches a builtin (`Map.Missing` from an external `import * as Map from 'some-package'`) are reported opaque instead of swallowed.
  - Type publication uses a null-prototype internal table plus own-key checks, so prototype-named local types (`type toString = string`) publish and resolve as dependencies instead of being skipped as already-present.
- Synthetic temp-root fixture extended (method signature, external Map.Missing namespace, `toString` type dependency); `src/lib/__tests__/actionSchema.test.ts` 10 passed; no snapshot drift; app lint 0; full app unit 2442 passed (207 files).
- Known remaining parser limit (documented by verification): the graph indexes module declarations, not actual exports; private names and re-export aliases remain parser limitations.
