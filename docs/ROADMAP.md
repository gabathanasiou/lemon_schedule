
# Roadmap — Future Implementations Checklist

This file is the pending work list: `[ ]` not started, `[~]` in progress.
Only open/in-progress items live here — **query it, don't read it whole**:
`grep '^## '` lists every item with its flags in ~1KB. The recipes
("what's next", one item, triage dedupe) live in the `manage-roadmap`
skill, §Queries.

- **Completed items:** see `docs/ROADMAP-ARCHIVE.md` (index + code/knowledge
  pointers; full narratives in git history).
- **New asks** go through the triage/dedupe gate (AGENTS.md, §Roadmap Work)
  before becoming an item here.
- **Astra plans:** link each new plan from its roadmap item as `Astra plan: [title](../plans/…)`.
  Keep the link in the archive entry when closing the item.
- **Commits** for an item carry its reference in the subject — `feat(area): ... (RM-<id>)`
  (`manage-roadmap` §Commit references); `/changelog` uses it to pull the narrative.
- **December audit references** (382–393): [product and engineering](../audits/2026-12-12-product-and-engineering-review.md),
  [printing and tests](../audits/2026-12-12-design-print-performance-tests.md),
  [UI kit](../audits/2026-12-12-ui-kit-and-design-guidance.md).
  For kit fixes (388–390), release the shared primitive in `../ui-kit` and
  verify the updated dependency in Lemon.

---

## 56. Promote shared bespoke components into @gabriel/ui-kit (`[ ]`)

DESIGN-LANGUAGE §Mental model #2: "All interaction primitives come from `@gabriel/ui-kit`… extend the
kit instead." The genuinely-shared components that are still app-local should move INTO the kit
(same migration pattern as DatePicker → v0.1.34), keeping 1-line re-export shims in `src/components/`:

- **`HoverTooltip` / `FloatingTooltip`** — rich-content (ReactNode) portal tooltips with smart
  positioning + hover delay; the kit's `Tooltip` is string-only, so this is an extension, not a
  duplicate. Used by day cells (violation/comment tooltips), `TravelHoldTooltip`, `ScheduleOverlays`.
- **`RuleCard`** — the shared rule card (light + dark themes, conflict-count badge, cast-aware
  `describeRuleDetailed`); used by the Rules tab + day modal Rules tab.
- **`EntityDropdown`** — the cast/element picker (multi/single/chip variants); the app's largest
  bespoke primitive, used everywhere. Kit v0.1.116 now ships grouped + category-searching
  `DropdownMenu`/`DropdownItem` (302 stage 2) — move the picker panel onto that instead of forking
  the new group/search logic into `DropdownPanel`.
- **Shared popover primitives** — `DropdownPanel`, `SelectDropdown`, `AutocompleteDropdown`,
  `FieldBox`, `ToolbarDivider`, `TimeField`: each still picks its palette from an explicit
  `dark`/`light` prop rather than the ambient scope. Convert them to `--ui-*` tokens as part
  of the move (310 deliberately left them because their branch prop owns the palette).

Per item: bump `@gabriel/ui-kit` (`package.json` → `@gabriel/ui-kit#v0.1.x`), re-verify the
DESIGN-LANGUAGE §Primitive matrix + Recipes class strings, update this roadmap + the matrix in the
same commit. The events-mode day cells and section tabs stay bespoke; icon-only
buttons move to the kit via **216** (the "icon-only is the documented exception"
note is retired).

## 302. UI-kit theming — mode × accent, every primitive token-driven (`[~]`, big)

**Request** (2026-10-26): make EVERY kit primitive themeable by colour — light-theme
modals, or a modal that matches the app header's project chrome — instead of today's
"dark modals only" plus blue/emerald as full themes.

**Findings** (verified against ui-kit v0.1.114 + this app):
- The token model already supports it: `ui-kit.css` says "override any `--ui-*` variable
  at `:root` or any scope" (66 vars, 4 preset scopes). Blue/emerald ARE the tinted-surface
  pattern — `rgba(23,37,84,0.95)` base + white-alpha borders/hover, not a second palette.
- The gap is component COVERAGE, not the model. Five incompatible theme shapes:
  menus `light|dark|blue|emerald`; Checkbox/Checklist/RadioList/NumberInput
  `dark|light|blue` (no emerald); Seg `light|dark|blue|emerald`; DatePicker `light|dark`;
  Button `light|dark` + `cloud`; **Modal/Dialog/Tooltip accept no theme at all** (kit
  Modal hardcodes `bg-zinc-950` header/footer, `bg-zinc-900 text-zinc-100` body).
- App side: 2,176 `*-zinc-*` utilities across 171 files + 142 blue/emerald ones, and ZERO
  `--ui-*` references — theming stops at the kit boundary. A light modal therefore also
  needs its app-rendered body tokenised (or it stays dark-on-light). `color-scheme` is
  never set, so native scrollbars/inputs would not follow a light surface either.

**Approach** (staged; each stage shippable alone):
1. **Two axes, not one list**: `data-mode="light|dark"` (surfaces/text/borders) ×
   `data-accent=<hue>` (selection, primary, focus, presence). Keep the existing
   `light|dark|blue|emerald` props as `mode` + accent aliases (no API break); set
   `color-scheme` per mode and let `light-dark()` collapse the duplicated 66-var blocks.
2. **Tokenise the palette-baked components**: kit Modal/Dialog/Button/Seg/DatePicker read
   semantic vars only (no Tailwind zinc/blue strings in kit JS); add `Modal theme` — the
   first real light modal. Keep base surfaces >=95% alpha or opaque; use alpha for hover,
   selected and borders. A fully translucent base changes contrast with whatever scrolls
   behind it, compounds across modal > menu > tooltip, and `backdrop-filter` is expensive
   on iPad while the overlay morph animates transforms.
3. **App adoption, surface-by-surface**: convert one modal family first (Day Manager +
   Day Events) from `*-zinc-*` to tokens, then expand. Never half-flip an ambient mode.
4. **Optional accent-tinted surfaces**: a `surface="tinted"` modal variant (accent-derived
   OPAQUE fill + hairline + tinted scrim) — never a raw hex prop. Arbitrary project colour
   = generate an OKLCH scale from one seed + contrast-guard foregrounds; not "pick any
   colour" unguarded. Neutral surface + accent edge/icon/scrim is the tasteful default:
   a modal wearing the header's full colour loses its raised read.

**Progress (stage 1 — shipped 2026-10-26, kit v0.1.115)**: two-axis theming is live.
- **Surface ownership**: `ThemeProvider` (context) / `ThemeScope` (attrs) carry
  `mode` × `accent` × `surface` × `context`; `Modal` provides the theme to its whole
  subtree (portals included), and every portaled root re-writes the axes. Explicit
  component props still win.
- **Accent ladder**: `--ui-accent-50…950`; `surface="accent"` = `accent-950` header
  (THE app-header colour, white title), NEUTRAL body, `accent-100` wells/footer,
  `accent-900` card/calendar headers; the calendar BODY and checklist/radio panels stay
  NEUTRAL. Outlines are ALWAYS neutral (`--ui-border` / `--ui-border-strong`) — colour
  is fills/bands only. Selection/hover/checked/button-hover/active derive from the
  accent; `zinc` = neutral selection (kit default, no blue). Text contrast tuned per mode.
- **Components**: tokenised Modal shell (`theme`/`accent`/`surface` + `color-scheme`),
  footer buttons, Tooltip, CardSection (accent header + count chip), DatePicker (accent
  header/footer, neutral body), Seg (neutral outline/labels, accent pill), Button
  (ambient mode/accent, accent primary + hovers + active), ambient menus.
- **Playground**: Theme lab (mode/accent/surface, chrome header menu, full dummy modal,
  a surface menu opened inside it, state strip); `modal-portal.spec.ts`.

**Progress (stage 2 — shipped 2026-10-26, kit v0.1.116)**: the app-shape pass.
- **Neutral means neutral**: `surface="neutral"` now resolves the accent to `zinc` for
  its whole subtree — selection/checks/Seg/date chips/selected rows have no accent inside
  a normal modal. `surface="accent"` keeps the ladder. `context="chrome"` (app header/tabs)
  always keeps the project colour. A nested accent-only `ThemeProvider`/`ThemeScope` is a
  manual Lego override; declaring `surface="neutral"` re-neutralises.
- **Dialogs** inherit the neutralising surface too; `DialogProvider` accepts
  `theme`/`accent`/`surface`; confirm actions use the accent only where it applies, and
  destructive confirms stay danger-red.
- **Grouped menus**: `DropdownItem group="Set"` renders category headers in normal AND
  searchable menus; a searchable query matches the group label (`set` → the whole Set
  category), and filtered-out groups drop their headers. This is the kit foundation for
  the locations picker.
- **Playground**: neutral-surface + Lego assertions in `modal-portal.spec.ts`; grouped
  searchable/plain demos + `searchable-dropdown.spec.ts`; suite caps 15/84 → 15/85.
- **App**: the `Modal` shim maps every project kind to `surface="neutral"` (local zinc,
  Drive blue identity, shared emerald identity); Drive/shared colour stays in the chrome.
  A per-call `surface="accent"` / local accent override remains available. The app branch
  adopts kit v0.1.116; app modal bodies are tokenised (310, archived) and the kit
  primitives still take explicit `theme` props (remaining below).
**Progress (stage 3 — 2026-11-26 light audit)**: the Modals Studio's DOM audit swept all 77
surfaces in light mode. Shared fixes: light body `#f4f4f5`/white inputs, soft-black text + zinc-800
local solids, darker muted/faint/label/danger tokens, ambient wrappers for Button / Seg / Checkbox /
Checklist / RadioList / TimeField / DateField and the dropdown adapters, `FieldBox` tokenised, and
explicit dark props removed from modal-only controls. Remaining component families (TextStyles
toolbar, print/DOOD previews, kit danger-ghost) are listed in
`docs/audits/2026-11-26-modal-light-theme.md` and item 375.

**Remaining**: ambient theme adoption for the kit components that still take an explicit
`theme` prop (Button / SearchMenu / Seg / RuleCard — a light modal still shows those dark
until they read the scope), chrome onto kit scopes (311), grouped picker adoption (312),
RichTextEditor/FormatToolbar/`TB_*` (313), optional seed→OKLCH generator for arbitrary
colours. No mass-regex sweep — one surface family at a time. App content tokenisation
landed as 310 (see archive).

**Verify**: kit playground spec per primitive × mode × accent; app: converted family green
+ rule-7 visual pass (light modal on page + dark modal in Day Manager); unit test for the
seed→scale mapper if stage 4 lands.
**Relations**: builds on 56 (promote AND tokenise EntityDropdown in the same move), 248
(blue/emerald chrome become accent presets), 216/202 (Seg/NumberInput `theme` props), 59
(overlay dimming). Updates DESIGN-LANGUAGE §two-layer surface model + UI-KIT §Theming.

## 97. Developer/agent API + MCP server for the app (`[ ]`)

**Relations**: extends the debug bridge (AGENTS.md §Agentic Debug Bridge);
must reuse the canonical `Action` union/reducer — no parallel mutation path.

**Progress (stage 1 — live bridge, shipped)**: `tools/mcp/` (MCP stdio server +
loopback WS helper, Origin/Host checks, proxy-on-busy) + `src/lib/agentBridgeClient.ts` /
`useAgentBridge.ts` + **File → Connect agent bridge**. Reads (`get_project`,
`list_scenes`, `get_schedule`, `list_entities`, `get_versions`, `get_schema`,
`get_scene_script` — one scene's breakdown + retained screenplay body, so agents
never need the whole script) and
writes (`apply_actions` atomic batch, `make_scene`, `undo`/`redo`) route through the
debug bridge; tool schemas/entity shapes are DERIVED from `reducer.ts`/`types.ts`
(`tools/mcp/actionSchema.mjs`). Blocked: `LOAD`/`EMPTY_TRASH`; read-only refused.
Docs: `docs/API.md`. Remaining for the full item: friendly write wrappers
(`edit_scenes`/`manage_entities`), pairing token + destructive-op confirmation +
audit/rate limits (security P1), project lifecycle / import-export / derived
analytics (P3), validation parity (P4), contract versioning (P5).

**Progress (stage 2 — schedule-op wrappers, shipped)**: the first task-shaped
write tools, backed by ONE shared pure module `src/lib/scheduleOps.ts` (also
consumed by `ScheduleTab`, so agent + UI share the ordering/day-break logic):
`move_row` (within/between stripboard + boneyard), `reorder_rows`,
`sort_rows` (hierarchical criteria — set → day/night → INT/EXT),
`auto_daybreaks`, `delete_all_daybreaks`, `add_row` (NOTE/BREAK/DAYBREAK).
Comparators moved to `src/lib/sortCriteria.ts` (re-exported by `SortDropdown`).
Retiming stays on the generic `UPDATE_ROW` path by design.

**Progress (stage 2b — Reports Designer surface, shipped)**: `get_report_registry`
(collections + field registry + block types, derived from `reportBlocks.ts`/
`reportFields.ts`), `get_report_design` (one full tree; seeded templates incl.
Call Sheet are the intended clone source), `make_report_block` factory, and
`list_entities` kind `reports`. Report entities (`ReportDesign`/`ReportBlock`/
`ReportTextStyle`/…) added to the derived schema (`ENTITY_NAMES`), snapshot
regenerated. Agents can now clone the seeded Call Sheet and customise it via
`ADD_REPORT_DESIGN`/`UPDATE_REPORT_DESIGN`.

**Progress (stage 2c — day, analytics & script reads, shipped)**: canonical
read-only computes exposed so agents see what the UI sees — `get_days` /
`get_day` (`buildDayViews`, the Day Manager model), `get_violations`
(`computeViolationIndex`), `get_element_stats` (`computeElementDayStats`),
plus `audit_script` / `repair_script` whitelisted and undo depth in
`get_bridge_status`. Project lifecycle / import-export remain out (the bridge
binds to the open project).
Stage 1 is **local-only for now**: the app offers the toggle only when it runs on
loopback (`isAgentBridgeAvailable`), the helper allowlists no hosted origin, and
the npm package under `tools/mcp/` is prepared but unpublished. Shipping the
feature to everyone = the desktop app (**item 145**); a hosted remote MCP would
require a backend and is not planned.

- **Goal**: expose the app's project data and mutation surface to external
  developers and AI agents as a supported, versioned contract — not just the
  internal debug bridge. **Agents must be able to WRITE, not just read** — full
  parity with what a user can do in the UI.
- **What exists today (not this)**: `window.__lemonSchedule`
  (`src/lib/debugBridge.ts`) is an in-page, DEV/`LEMON_AGENT=1`-only read/write
  window over the store, explicitly "dev tooling, not a product feature"; the
  repo's `opencode.json` Playwright MCP is browser automation, NOT an app API.
  Stage 1 now adds a local MCP server over that bridge (see Progress above);
  there is still no versioned public contract, auth or compatibility policy.
- **Future-proof by construction (hard requirement)**: the API must be DERIVED
  from the canonical surfaces, not a hand-maintained endpoint list — so every
  future feature is exposed automatically and the contract can never drift:
  - **Writes**: every dispatchable `Action` (the union in `store/reducer.ts`,
    the SAME one the UI uses) is reachable; adding a new action to the union +
    `ACTION_TYPES` makes it agent-reachable with no API edits. This is already
    the debug bridge's contract (AGENTS.md §Agentic Debug Bridge).
  - **Reads**: project state + computed rows/sections from the canonical
    selectors (`getRows`/`useDaybreakSections`, `computeRowData`), field/category
    metadata from the field registry + `ELEMENT_CATEGORIES`, and the reports
    designer's registry — never re-derive domain models in the API layer.
  - **MCP tools**: generated/wrapped from the same union + read surface (not
    one tool hand-written per feature), so a new roadmap feature needs no MCP
    change either.
- **Coverage = every persisted feature, by construction.** All 95 action types
  are one union, so the API reaches everything that stores data: scenes,
  schedule + calendar versions, **locations** (`ADD_/UPDATE_/DELETE_LOCATION*`),
  **crew** (`ADD_/UPDATE_/DELETE_CREW_*`), **production management**
  (`SET_PRODUCTION_INFO`, day types), categories/elements, rules, ribbon/color/
  report designs, trash restore. The three layers to design for:
  1. **Persisted data (actions)** — free for every current *and future* feature
     that routes through the reducer.
  2. **Derived/read output** (report pagination + field registry, computed rows,
     DOODs, print payload) — expose the canonical selectors, don't re-derive.
  3. **Business logic above the reducer** (element-link propagation,
     `addNewElement`, import commit, cascade deletes) — expose the shared
     helpers, or agents bypass the rules the UI enforces.
- **Future custom databases**: covered only if the API is registry/generic-
  driven (one generic entity surface + the category/DB registry, à la
  `DatabaseManagerView`), never hand-coded per manager.
- **Versions & calendars (in practice)**: both axes are fully reachable —
  schedule versions via `NEW_/SET_ACTIVE_/RENAME_/DELETE_/UPDATE_VERSION` +
  `UPDATE_ROW`/`RESTORE_VERSION_FROM_TRASH`; calendar versions via
  `NEW_/SET_ACTIVE_/RENAME_/DELETE_/UPDATE_CALENDAR_VERSION` +
  `RESTORE_CALENDAR_VERSION_FROM_TRASH`. Two invariants the API must enforce:
  - calendar-field writes go ONLY through `UPDATE_CALENDAR_VERSION` (never
    `UPDATE_VERSION` with calendar fields — the single write path), so expose
    the correct action and don't let agents pick the wrong one;
  - the two axes are independent — switching the active calendar version
    recomputes stripboard section dates/call times on purpose, so the read
    layer should report which calendar version produced `getRows` output.
- **Gaps beyond the reducer (must also design — the union alone is NOT the
  whole API)**:
  - **Project lifecycle** — create/open/delete/rename/duplicate/
    `importProjectFromData` live in `provider.tsx`, NOT the reducer, and the
    debug bridge doesn't expose them; without them an agent can only edit the
    currently-open project. Expose the provider methods too.
  - **Import/export** — `.lemon` export, CSV/FDX/Fountain append, MSD/SEX
    new-project (`src/lib/import/`); not actions.
  - **Derived analytics** — rules violations (`checkAllDays`), DOODs
    (`deriveDood`), `computeElementDayStats`, report pagination/`reportData`,
    print payload; expose the canonical functions as reads.
  - **Cloud vs local + `readOnly`** — cloud projects are filtered out of the
    localStorage index; Drive/auth is separate. Handle both project sources and
    refuse writes while `readOnly`.
  - **Concurrency** — agent + user (or two agents) editing the same project is
    last-write-wins with no conflict detection today; decide a strategy
    (serialize / optimistic version check / document the limitation).
  - **Destructive-op safety** — deletes/empty-trash need explicit intent;
    undo/`batch` must be first-class affordances.
  - **Schema introspection/discovery** — agents need action shapes + field
    names (JSON schema / MCP resources) or they guess.
  - **Validation parity** — the reducer is permissive; the UI validates (cast
    uppercasing, day types, entity naming). Mirror that validation or the API
    can create invalid state.
  - **API versioning** — contract version + deprecation policy.
  - **Out of scope (not project data)**: local UI prefs — view mode, cell
    borders, sheet order, selection cursors.
- **Scope (agree with the user before implementing)**:
  - **API surface**: reads (`getProject`, `getVersion`/`getRows`, scenes,
    calendar versions, entities) + writes (the `Action` union) — typed +
    versioned.
  - **MCP server**: tools wrapping that surface so agents can inspect/drive a
    project; decide transport (stdio vs HTTP), auth, and whether it targets a
    live app session or a `.lemon` project file.
- **Security model (dedicated — this is a static browser app, so an API changes
  the threat model; the debug bridge is DEV/`LEMON_AGENT=1`-gated, a supported
  API needs stronger)**:
  - **Exposure surface**: never a public endpoint on the deployed
    `/lemon_schedule/` site — local-only + explicit opt-in + per-session token,
    off by default in production.
  - **Local bridge/companion**: bind `127.0.0.1` only (never `0.0.0.0`);
    per-session secret handshake; validate `Origin` AND token (WebSockets/HTTP
    to localhost are reachable by any webpage — origin alone is spoofable);
    DNS-rebinding protection (`Host` check); CORS restricted to the app origin.
  - **Secrets**: never expose/log the Google OAuth token/session (AGENTS.md
    §Security; it stays in `useRef`/sessionStorage); minimal Drive scope; env
    only; respect `readOnly` (refuse writes offline).
  - **Authorization + destructive ops**: decide who may call (local user vs
    third-party) and enforce; human-in-the-loop confirmation for deletes/empty-
    trash/import-overwrite (MCP recommends a human able to deny tool calls +
    clear UI when a tool fires); make deletes undoable.
  - **Prompt injection via project data**: scene names, notes, element labels,
    imported files are attacker-controllable — treat as untrusted data, never as
    instructions; mark tool outputs untrusted.
  - **File access** (file-based transport): use File System Access API
    user-granted handles, never arbitrary paths (path traversal/symlink); scope
    to the chosen project file.
  - **Abuse & audit**: rate-limit calls, cap batch/payload size, audit-log
    invocations without secrets.
- **API design best practices** (sources: MCP tools spec, Google AIP-121/122/
  155/158/162/180):
  - **Resource-oriented reads, task-oriented writes** — clean nouns + stable IDs
    to read (`get_project`, `list_scenes`, `list_cast`, `list_versions`), but do
    NOT expose 95 raw action tools; group writes into a few well-described tools
    (`edit_scenes`, `edit_schedule`, `manage_entities`, `apply_actions`). MCP:
    few clear model-legible tools beat a huge flat list.
  - **One way to do each thing** — no overlapping paths (e.g. calendar writes
    only via `update_calendar_version`).
  - **Version the contract** + additive-only back-compat (AIP-180/185);
    breaking change = new major + deprecation window.
  - **JSON Schema on every input AND output** (MCP `inputSchema`/`outputSchema`)
    + **introspection/discovery** so agents don't guess field names.
  - **Idempotency + request IDs** (AIP-155) for safe retries; destructive ops
    idempotent.
  - **Two-tier errors** (MCP): protocol errors vs tool-execution errors
    (`isError:true`) with actionable, self-correcting messages.
  - **Atomicity** — batch related writes as one unit (existing
    `BATCH_START`/`COMMIT` = one undo).
  - **Concurrency** — revisions/optimistic checks (AIP-162) so agent + user
    edits don't silently clobber.
  - **Pagination/filtering/field masks** (AIP-158/157/160) so big reads don't
    dump megabytes.
  - **Safety** — validate inputs, access-control, rate-limit, sanitize outputs,
    never expose tokens, human-in-the-loop confirmation for destructive ops,
    audit log of invocations.
- **Reuse, don't fork**: build on `src/lib/debugBridge.ts` read/write helpers +
  the `Action` union/reducer so there is one source of truth; do not create a
  second mutation pipeline.
- **Open questions**: audience (internal agents vs third-party devs),
  local-only vs hosted, file-based vs live-session, and whether to promote the
  debug bridge into the supported public API or keep the two separate.
- **Docs deliverables (required when implemented, not before)**:
  - **API reference** — generated or hand-written: every resource/tool, input +
    output schemas, errors, examples. Keep it generated from the schema so it
    can't drift.
  - **Maintenance docs** — a `docs/API.md` (or similar) covering architecture,
    the transport, how to add a new action/tool so it stays auto-exposed, the
    security model, versioning/deprecation, and the test story.
  - **README update** — a short "Developer API / MCP" section pointing to the
    reference + maintenance doc, with setup for the MCP client.
  - **AGENTS.md** — add the API/MCP invariants to the canonical rules so future
    workers extend it correctly (replaces "dev tooling only" for the promoted
    surface).
  - Update `docs/DESIGN-LANGUAGE.md` only if new shared UI (e.g. consent/confirm
    surfaces) is introduced.
- **Implementation shape / effort** (the core is largely reusable):
  - Already reusable: the reducer is nearly pure (`store/reducer.ts` +
    `actions/*.ts` only touch `Date.now()` — no `window`/`localStorage`/DOM),
    so it runs in Node; `storage.ts` isolates the only browser dep
    (`localStorage`) to load/save; `debugBridge.ts` already does reads/writes/
    factories/batch/undo/`onAction`; canonical reads + Playwright MCP exist.
  - Phased: **P0** schema/introspection + generic `apply_actions` + reads over
    the existing bridge (S) → **P1** resource read tools + friendly write
    wrappers (M) → **P2** file-based Node MCP reusing the pure reducer + swapped
    storage (M) **or** live-session companion + WebSocket (L) → **P3** project
    lifecycle + import/export + derived analytics (M–L) → **P4** validation
    parity via shared helpers (M) → **P5** docs/tests/versioning (M).
  - Biggest risks: load/migration pipeline outside the browser (coupling +
    possible DOM deps in `lib/`), live-session security, concurrency,
    tool ergonomics across 95 actions, validation drift.
  - Cheapest path to value: file-based MCP reusing the pure reducer on a
    `.lemon` file; defer the live-session companion until agents must drive the
    running UI.

**Verify**: TBD once scope is agreed.

## 125. Storage overhaul — delta pack, normalization only if needed (FUTURE, parked) (`[ ]`)

**Relations**: follow-on to 124 (**DONE** — `src/lib/projectCodec.ts`); build
125 only if 124 plus real usage still produces large files or quota pressure.
This is the deferred "archived-versions hub" storage layer referenced by 123.

**Problem, measured**: every `ScheduleVersion` stores a full `rows` array
(`types.ts:164`), and version trash keeps up to 10 full copies (39% of the seed
file). Rows are ~155 bytes each, dominated by repeated UUIDs + per-version
metadata.

**Approach A — delta pack (recommended first; model unchanged)**:
- Persistence codec: store the project base once + each extra snapshot
  (versions, trash) as a row-level delta against the previous snapshot (jsdiff
  `diffArrays` keyed by row id, or content-address identical rows); stack gzip
  after the delta.
- Add a `_storageFormat` marker; decode old + new on load; migrate on first
  save. No reducer/model change → blast radius is a codec + migration tests.

**Approach B — normalize the model (last resort)**:
- Split row identity (type, sceneId, note/break content) from per-version state
  (order, container, daybreak call time/meta, description override): a canonical
  row table + versions as ordered manifests, content-addressed.
- Breaks the "`ScheduleVersion.rows` is the single source of truth for stripboard
  order" invariant (AGENTS.md) → large blast radius: reducer, rows computation,
  drag/drop, daybreak/insert logic, calendar, import, print.

**Decision point**: measure first; build A only when 124 is insufficient, B only
if A is.

**Verify**: encode/decode round-trip; migration from plain + 124 formats; every
row-version behavior unchanged; `npm run lint` + `npx playwright test`.

## 133. Standalone script-diff app (+ PDF screenplay import) (`[ ]`)

**Relations**: extracts/reuses **38**'s diff engine (`src/lib/import/scriptDiff.ts`),
**128**'s aligned review UI (`ScriptUpdateModal` + `alignScriptBlocks`) and **123
Phase 0**'s retained body model — do NOT fork a second diff. New prerequisite:
**PDF screenplay parsing** (PDF import is explicitly out of scope for 123/38
today). Vision + detail: `docs/SCRIPT-DIFF-APP.md`.

**Idea (note to self)**: the script diff turned out really good — spin it out as
a **standalone tool**: load ANY two scripts (FDX/Fountain, ideally PDF) and read
the diffs side by side, with no film/project attached. Either a separate
app/site, or a project-less mode in this app.

**Blocker**: **PDF screenplay import** — PDFs carry no semantic structure, so it
needs text extraction + screenplay-format heuristics (scene headings, dialogue,
page eighths, dual dialogue, revision marks). Hard and error-prone; treat as its
own research spike (OCR of scanned/image PDFs is a further step). Nothing here
is schedule-committed.

**Reuse**: `ScriptDocument` / `ScriptBlock` + `diffScripts` matching + the 128
aligned renderer are format-agnostic once a parser emits a `ScriptDocument`, so
the standalone tool is essentially "two `ScriptDocument`s → the 128 view" behind
a thin shell. Ship only if it's genuinely low-effort on top of the existing
pieces; otherwise park.

## 137. AI script-breakdown suggestions (Filmustage-style) (`[ ]`, FUTURE, parked)

**Relations**: `depends on` **136** (the dotted→solid suggestion pipeline + the
category menu) and **97 P0+P2 only** — the intended unblock is the cheap slice
(JSON schema/introspection + generic `apply_actions` + reads, then the file-based
Node MCP reusing the pure reducer on a `.lemon`), NOT the full item's live-session
companion/auth/versioning; prompt-injection/untrusted-data rules still apply when
project data reaches a model. `related to` **43**/**41** (import tags).

**Idea**: an opt-in pass that proposes elements (props / wardrobe / vehicles /
VFX / …) per scene from the screenplay body, surfaced as recognized spans/rows
for human confirm — NEVER auto-commit. Parked because the deterministic
known-element matching in **136** ships the same value cheaply; AI needs
accuracy, consent and cost decisions first.

**Verify**: TBD when unparked.

## 142. Day Manager and Call Sheet — reconsider workspace merge (`[ ]`, parked)

**Hold 2026-12-15:** owner is reconsidering the merge. Keep Day Manager for
planning, Call Sheet for issued instructions and Daily Report for actuals.
Do not implement the original merge below without renewed agreement. Discuss
day navigation, issued revisions and planned-vs-actual history with 361/300
first. See `plans/astra-budget-ux-audit.md` §Day history and report totals.

**Request**: merge the Day Manager and the Call Sheet editor. Production →
Days lands on the day's call sheet as the main view; the day's data panels
(details, locations, events, conflicts, breaks, crew, scenes, call times) live
in a rail inside the same workspace; the block palette appears ONLY in layout
mode; inputable values (day note, general call, master location, breaks) are
editable where they render; empty states are CTAs ("No crew on this day" →
Add crew…).

**Why**: the two surfaces are one job split by surface — the light Day Manager
edits data, the dark full-surface editor edits the artifact, and the user
shuttles (`DayManagerPage.tsx:188-211` page swap; the editor can only write
the zone + call-times/crew grid overrides). Split by INTENT instead: **fill
the day** vs **shape the sheet**.

```
FILL (default)                           LAYOUT (toggle, or click a block)
┌───────────────────────────────┐        ┌───────────────────────────────┐
│ ‹ DAY 12 › ·Work· ⚠2          │        │ ‹ DAY 12 › [Design▾][Reset]   │
│            [Print] [Layout]   │        │            [Print] [Layout ●] │
├────────┬──────────────────────┤        ├───────────────────────┬───────┤
│▾Details│  ┌────────────────┐  │        │ white page + drop     │BLOCKS │
│ ▸Loc.  │  │  CALL SHEET    │  │        │ zones; block chrome   │ Text… │
│ ▸Events│  │  live data,    │  │        │ when selected         │ATTRS  │
│ ▸Crew  │  │  editable      │  │        │ (rail collapsed)      │ Day…  │
└────────┴──────────────────────┘        └───────────────────────┴───────┘
```

**Design**:
- **One host, sheet main.** `DayManagerPage` stops page-swapping: shared
  header + data rail + the existing `CallSheetCanvas` as the main pane (reuse
  it, `InteractiveGridBlock` and the editor's zone mode untouched — one canvas).
  The light sections page goes away as a separate screen; its panels become
  the rail.
- **One header**: `< DAY N >` picker (week-grouped, conflict badges), date +
  type, Copy from day, Production details, Call Times settings, Pop out,
  Print, and a **Layout** toggle. Design picker / Reset / Times move inside
  Layout (they change the template, not the day); Preview stays a view toggle.
- **Data rail**: the existing `DAY_SECTIONS` registry components rendered
  compactly (accordion / icon rail, one-or-two panels open, persisted) —
  props-in/patch-out unchanged, no fork. Narrow/iPad: drawer/bottom sheet,
  never two squeezed panes.
- **Two intents, never mixed.** Fill: rail + in-place edits, NO palette,
  chrome or drop zones. Shape (`Layout` toggle, or click a zone block → enters
  Layout with it selected): design picker + palette + block chrome + drop
  zones + Reset; the zone already shares `blockAllowedIn` + the commit
  invariants (roadmap 212).
- **In-place editing v1 (minimal mapped set)**: day note, general call,
  master location, breaks — click the rendered value on the sheet, edit with
  the existing primitive (`TimeField`/`CellInput`/`EntityDropdown`) through a
  small field→writer map (existing `patchMeta`/`patchRow` writers) — not
  per-field hacks. Call-times/crew grids stay editable as today.
- **Empty states are CTAs**: Crew → `Add crew…` (grouped picker + "Use usual
  crew", reuse `GroupedSelect`); Locations → `Set master location…`; Events →
  `Add event…`; Call Times → `Set up call stages…`; Scenes → open in Schedule.
- **Cross-highlight rail↔sheet**: scene hover already highlights strips (item
  115); extend to crew/scenes/call-times selections; the conflict pill jumps
  to the Conflicts panel.

**Phases** (each independently shippable): 1) host merge (workspace layout,
one header, delete the page-swap branch); 2) layout mode (palette/chrome/drop
gating + click-block entry + `blockAllowedIn` guard); 3) CTA empty states;
4) in-place editing (mapped set + field→writer map); 5) polish/docs (persisted
rail/layout prefs, HelpModal, `docs/DESIGN-LANGUAGE.md` +
`docs/REPORTS-DESIGNER.md` zone section; `docs/DAY-WORKSPACE.md` only if the
surface earns a manual).

**Non-negotiables**: one canvas (no fork); one write path (`daybreakMeta` on
the governing DAYBREAK; `patchDayMeta`/`UPDATE_ROW`); sections stay
props-in/patch-out; zone content stays per-day per-design; print/preview
output unchanged; `readOnly` respected.

**Open at implementation**: single white canvas vs paginated page stack as the
default pane; rail side and default collapse; iPad control shape
(`Fill | Sheet | Layout`).

**Verify**: `e2e/day-manager.spec.ts` + `e2e/call-sheet-day.spec.ts` stay
green; new e2e: palette hidden in Fill / visible in Layout, a CTA adds crew
through the picker, zone edits still persist per day; manual iPad pass.

**Relations**: builds on 98/99/101/110-118 (all DONE), supersedes D21's
`Manage | Call Sheet` toggle and the removed `CallSheetSection`; touches
111/112 grids and 113/114 call-sheet chrome; related to 140/141. **User note
(176)**: the Day Manager and the Call Sheet editor now navigate as separate
history places with memory — the user wants them kept separately navigable;
this merge would supersede that split.

## 145. Desktop app (Tauri) hosting the web UI + local MCP server (`[ ]`)

**Relations**: `supersedes` the distribution half of **97** (the live MCP bridge
stays; the ship path to everyone moves here). `depends on` 97 stage 1.

- **Goal**: one downloadable macOS/Windows app that renders the existing web UI
  and hosts the MCP server on `127.0.0.1` in the same process — agent editing
  for any user, no Node/npx, no config editing, data never leaving the machine.
  This is the **Figma Dev Mode** model (the desktop app runs the MCP server on
  localhost; clients connect to it). Chosen over a hosted remote MCP (needs a
  backend / accounts) and a hosted relay (needs auth, sessions, uptime).
- **Approach**:
  - Wrap the built `dist/` in Tauri (system webview, small binary); keep the web
    build + `/lemon_schedule/` base unchanged so both targets share one source.
  - Run the existing `tools/mcp/` helper as the app's sidecar: it already speaks
    stdio MCP + loopback WS, and the app already connects out — no bridge rewrite.
  - Drop the loopback gate in the desktop shell (`isAgentBridgeAvailable`) so the
    toggle shows for every user; first-run writes/copies the MCP client config.
  - Add the security work item 97 deferred: per-session pairing token +
    destructive-op confirmation + an audit log, since the helper ships to
    non-developers now.
- **Open questions**: signing/notarization + auto-update channel; desktop-only vs
  desktop + hosted site; macOS first vs both; where project files live (app
  storage vs user-chosen `.lemon` folder).
- **Verify**: packaged app launches UI + helper; a real MCP client creates,
  edits and undoes a project end-to-end; helper is unreachable from non-app
  origins; project data survives app restart.

## 307. Element properties — per-category custom fields (MMS `PropertyDefinition` parity) (`[ ]`, NEEDS CONVERSATION FIRST)

**Requested 2026-10-26 (user, in the element-view conversation):** "manage all
properties per element … should support not only cast". MMS gives every category
its own `PropertyDefinitionList` (Cast: Full Name/Phone/Agent/…; Props: …) and
renders those as per-element fields.

- Open questions: user-defined fields per category vs a fixed built-in set;
  where definitions live; migration + import mapping from
  `CategoryMgr/PropertyDefinition`; how the manager / Glide / reports register
  dynamic fields; defaults, required fields, merge/rename/delete behaviour.
- **Do NOT build before that conversation.** 157 covers the fixed CAST set only.
- **Relations**: `depends on` **157** + **306**; `relates to` **40/41**.

## 158. Reports designer — Requirements table block (FUTURE, parked) (`[ ]`)

**Request** (future): a Requirements table block (reports designer, user
decision). Scope TBD at unpark: what rows/columns and where the requirements
data comes from.
- Parked knowingly — no data model exists yet (rule 3; don't speculate).
- When unparked, reuse the 111/112 grid recipe (`reportGrids.ts` +
  `ReportGridBlock`) — never a new table engine.
- **Relations**: 111, 112.

## 160. Reports designer — page setup: margins, document size, scaling (`[ ]`)

**Request**: designer controls for page margins + document size + page scaling
(user-confirmed: designer page scaling, print included). Today
`ReportDesign.page` is portrait/landscape only (`types.ts:765-775`) and margins
are hard-coded (`src/components/reports/reportStyle.ts:37-42`, A4 − 12mm;
`@page` in print CSS).
- Add page geometry to `ReportDesign` (size, margins, scale) with today's
  values as defaults; ONE metrics source feeds designer canvas, preview, print
  and the paginator's page-height math.
- **Verify**: `e2e/report-page-breaks.spec.ts` must stay green (pagination
  math) + manual; migrate existing designs.
- **Relations**: 140/142 (designer chrome), 3.

## 171. Day Manager locations overhaul + drop nearest hospital/police (`[ ]`, big)

**Request**: the day's location attachment is bad — the dropdown cuts off and
shows too much. Rebuild the Day Manager **Locations** module like the crew
system: pick the **master location**, then add any number of additional
locations (unit base, hospital, police station, …) as an ordered slot list with
add/remove + type picker. The Locations manager stops carrying nearest
hospital/police links (user decision; supersedes item 53's fields) — those are
set manually per day instead.
- Scope: `production/day/sections/LocationsSection.tsx` → slot list (146's
  roster pattern); remove `nearbyHospital`/`nearbyPolice` from
  `locationManagerConfig.tsx` (fields, merge plan, blank row) + `Location.nearby`
  (`types.ts:555-558`) with a migration/prune; day writes stay `daybreakMeta`
  (`dayMeta.ts`); keep `getReportLocation` / `locationsOfDay` truthful.
- **Verify**: Vitest for migration + resolver; targeted e2e for day
  persistence; module is a rule-7 manual pass.
- **Relations**: 98, 53 (supersedes its nearby-fields part), 109, 146.

## 319. SearchMenu adoption — kit/adapter follow-ups (`[ ]`)

**Request**: the SearchMenu audit (318) ruled out the remaining candidates that
need a kit capability or an adapter. Migrate them when the kit supplies it —
never fork a second search panel.

- **Kit groundwork (shipped 0.1.135)**: ONE `MorphFieldShell` backs the
  SearchMenu expandable trigger, `MorphSearchField` (filter) and the new
  `MorphActionField` (inline create/rename with actions inside the field);
  SearchMenu `fieldActions` (buttons inside the expanded textbox); final-rect
  panel positioning (width morph preserved, no wrong-position jump); coarse
  icon buttons/chevrons (`useIconButtonSize`); dark/neutral checked controls
  (black fill, white mark + 1px ring). The full-width trigger variant for
  Add Crew Member → Role is still pending.
- **Report field / collection / palette pickers** (`reports/ReportPalette.tsx`):
  flatten the grouped submenus into one searchable catalogue.
- **Ribbon field palette + Change Field** (`RibbonDesigner`): same flattening.
- **PeoplePicker** (collaboration): needs an ASYNC source + avatar rows.
- **Add Crew Member → Role** (`crew/AddCrewMemberModal.tsx`): a full-width form
  field — the kit trigger is fixed-width (`collapsedWidth`), so it needs a
  stretch/full-width trigger variant. The role catalogue itself is ready
  (`crewRoleGroup`/`departmentOrder`).
- **Version / design / style pickers**: keep inline rename / duplicate / delete.

**Verify**: lint + `npm run test:smart`; every surface is a rule-7 manual check
(panel opens, search matches, picking applies, cancel keeps the old value).
**Relations**: `follows` **318** (archived); `blocked by` kit async source /
avatar rows / full-width trigger.

## 174. Call Times — label audit (`[ ]`, parked)

**Request** (debug report): audit and fix the Call Times labels — stage headers,
category/department names in the Call Times modal and the day grids.
Enumerate the wrong ones with the user before changing copy.
- **Parked (user, this session)** — no concrete wrong labels could be named;
  revisit only if a specific example is reported.
- Pointers: `production/day/CallTimesSettingsModal.tsx`, `DayTimesGlide.tsx`,
  `CrewRosterEditor.tsx`, `CallTimesSection.tsx`/`CrewSection.tsx`.
- **Verify**: rule-7 manual.
- **Relations**: 110, 146; split out of 173.

## 201. Reports designer — fold day-contextual collections into base collections? (`[ ]`, NEEDS CONVERSATION FIRST)

**Status: DISCUSS BEFORE BUILDING — do not implement from this item alone.**
User ask (2026-10-02): the collection menus are overloaded with hardcoded
contextual entries ("Crew (of this day)", "Element Calls (of this day)",
"Department Calls (of this day)", "Locations (of this day)", "Day Types (of
this element)", …). Hypothesis: once **195**'s contextual attribute resolution
lands, a plain scoped collection + day-aware fields produces the same output,
so those entries can be retired and the picker shrinks.

**What it would mean (spell out in the conversation)**:
- Picker: users pick ONLY base collections (Scenes/Days/Cast/Elements/
  Categories/Crew/Locations/Day Types); Lego scoping + context-aware fields
  make them behave as today's "(of this …)" entries. Saved designs + the
  built-in Call Sheet migrate via collection aliases (old id → base collection
  + scoping) or keep the old ids as legacy read aliases.
- Field work: per-day logic baked into the synthetic item shapes moves into
  field resolvers — `crewCallTime`/department against the day's slots/precalls/
  overrides; per-element `call_{stage}` columns against the day call chain;
  `dayTypeDays` scoped to an element/day ancestor; the day location seam for a
  scoped locations table. Fields registered ONLY for synthetic scopes today
  (`call_{stage}`, `elementCallCode`, `elementCallFirstScene`) must be offered
  on base scopes in day contexts.
- Audit first: some contextual collections may ALREADY be subsumed by ancestor
  scoping (`daysOfCast` vs scoped `days`; `scenesOfDay` vs scoped `scenes`) —
  classify each as shape alias / needs day-aware fields / genuinely separate.
- NOT implied: lookups still fetch ONE named item — iteration always needs a
  repeat/table. This is about collection entries, not tokens.
- Hard cases to weigh: `departmentCallsOfDay` (departments aren't a base
  collection — keep synthetic?), Call Sheet zone (`callSheetEdit`) + its field
  seams, `ReportScopeFilter` (keyed by collection), `tableFieldScope`/
  `fieldsForScope` mappings, `onceTable`, `defaultIdentityField`, MCP
  `get_report_registry` output, e2e specs pinned to collection ids.
- Trade-off: smaller user-facing menu vs churn in saved designs, the Call
  Sheet template and a working registry — candidate for staging (pilot
  `crewOfDay` first).

**Conversation agenda (before writing code)**: enumerate every contextual
collection, classify (already subsumed / needs day-aware fields / genuinely
separate), decide keep/retire/stage, choose the saved-design migration
approach. Only then turn the outcome into an implementation plan.

**Verify** (if it proceeds): parity tests (scoped base collection output ===
today's synthetic collection output for the built-in templates), design-load
migration test, `npm run lint` + `test:smart`, rule-7 manual on the built-in
reports; update `docs/REPORTS-LEGO-CONTEXT.md` + `docs/REPORTS-DESIGNER.md`.

**Relations**: powered by **195/196** (contextual resolution/chaining);
touches **99/111/112** (the collections), archive **25** (self-redundant menu
hiding); read `docs/REPORTS-LEGO-CONTEXT.md` first.

## 209. Crew database — universal across projects, not per project (`[ ]`, awaiting user detail)

**Request** (user, 2026-10-08): a crew database that is UNIVERSAL — crew
people live in one place and are reusable across projects, instead of the
current per-project store. The user will explain the intended shape later —
**do not design or implement before that conversation**; this item only
captures the ask.

**Current state** (for that conversation): crew people are per project —
`project.crew` (`Record<string, CrewPerson[]>`, role-keyed) + `CrewPerson`
(`src/types.ts:521`) + `crewTemplate` (`src/types.ts:866`), managed by the
Crew Manager and consumed by the day roster (`dayCrew.ts`), call-time grids
(`crewCalls`) and report seams (`crewOfDay`). Nothing crosses projects today.

**Open questions** to resolve with the user: where the DB lives (device-local
vs Drive/account), identity/dedup across projects, whether person↔role /
department / contacts / `crewLinks` travel with the person, how project
rosters reference people (stable ids), merge semantics on import/copy, and
offline behavior (`docs/STORE-AND-SYNC.md` read-only rules).

**Relations**: sibling of **157** (cast performer person records + contacts —
the same "person beyond one project" idea for cast); overlaps **146** (crew
roster/template model) and the Crew Manager items **89-91**; may interact with
**145** (desktop app hosting) and **97** (API store) for where the DB is kept.

## 215. Reports — unlock chained reference navigation (roadmap 196 child steps) (`[ ]`, gated, parked)

**Parked (user, 2026-10-09):** keep the gate closed — do not flip until the
feature is explicitly wanted in the product.

**Request**: 196 shipped code-complete but LOCKED — `CHILD_NAVIGATION_ENABLED = false`
(`src/lib/reportLookup.ts`) keeps the child steps (`→ First scene` / `→ Last scene`
+ specific children after any reference chip) out of the `.` picker. Flip when the
feature is wanted in the product.

**Approach**: set `CHILD_NAVIGATION_ENABLED = true`. Nothing else should be
needed — the path grammar, `lookupTargetItem`/`chainSceneScope` resolution, pair
suppression and `referenceOffer` are live and unit-tested; the editor surfaces
`offer.children` again at the one seam (`reports/RichTextEditor.tsx`).

**Verify**: `npm run lint` + `test:smart` (unit coverage already exercises the
chains); rule-7 manual — `@Day 1` → `.` shows `Scenes` steps, `→ First scene`
inserts a `Scene N` chip, its `.` offers that scene's attributes; deleting chips
restores the anchor.

**Relations**: unlocks the gate over **196**; related to **195** (attribute
parity) and **27** (`relative` context shifter).

## 224. Call Sheet editor — container/card affordance for the live editable grids (`[ ]`, NEEDS DECISION)

**Request** (user 2026-10-09): in the Call Sheet editor's fill canvas, the
dynamic editable tables (Call Times / Crew Table / Precalls — the live Glide
grids) should sit in a clear **container/card** so it's obvious they are
interactive, not read-only template content.

**Current state**: they already render inside white cards — per-category cards
(`data-report-grid="elementCalls"`), per-department cards (`CrewRosterEditor`),
one Precalls card (`data-report-grid="precalls"`) — but flush on the white
printed page with light `border-zinc-200` borders, so editability doesn't read.
The `callSheetEdit` zone signals itself with the dashed
`CALL_SHEET_EDIT_ZONE_STYLE` border (`reports/reportStyle.ts`).

**Decision needed** (ask before building): (a) wrap every live block (title +
grid) in the dashed edit treatment, (b) tint the live cards (e.g. the
`zinc-50`/interactive-cell tint already used for editable Glide cells), or
(c) leave the cards and add a hover-only outline. One seam:
`production/day/InteractiveGridBlock.tsx` + `CallSheetCanvas.tsx`
(`data-report-grid` wrappers) — print/preview output MUST stay unchanged (no
`hint` leakage; the canvas already separates those paths).

**Verify**: rule-7 manual on the call sheet canvas; preview/print byte-equal
visually; `npm run lint`.

## 230. Editions & licensing — Free / Studio one-time / offline verification (big)

**Vision + decisions: `docs/LICENSING.md` — read it first.** Decided 2026-10: Free vs Studio (£150 one-time) vs Collaboration subscription (requires Studio + active sub; guests free); **DIY on Supabase** — Ed25519-signed offline licence files, 3 device activations, no account required for Studio; **one merchant of record** (Polar or Lemon Squeezy) for one-time + subscription (VAT handled); feature gates via one `FEATURE_GATES` registry. Free-tier limit values still open (doc §9).

**Order:** the last remaining collaboration item (S5 — 229 stages S1–S4 are shipped and deployed) — blocked on the free-tier limit values (`docs/LICENSING.md` §9).

**Non-negotiables**: no account for offline Studio; signing private key never ships; entitlement state never lives in the Project document; every gate goes through the registry; export of the user's own data always available.

**Verify** (when built): Vitest for signature/expiry/fingerprint + gates + free limits; e2e activation against a mocked endpoint; manual purchase → activate → offline relaunch pass. `npm run lint`.

**Relations**: `relates to` **229** (collab entitlement + shared gating), **145** (desktop app = the true offline host), **209** (account question).

## 262. File → Help — Send feedback / support entry (`[ ]`)

**Requested 2026-10-15 (user):** the Help submenu should gain a contact /
feedback / support entry — a way to reach the maker with bugs and ideas, and
the home for support-style items later.

- **Where:** the `Help` submenu in `src/components/AppHeader.tsx` (next to
  What's New) — the submenu was introduced (260) for exactly this.
- **Destination — decided (2026-10-16): GitHub issues** (a new-issue link from
  the Help submenu). The repo is private today and goes public eventually
  (user plan — eventual open-source release); until then the link only works
  for the owner, so ship the entry with/after the public launch.
- **Still open at build time:** what context to attach (app version
  `APP_VERSION`, the open tab/screen — never project contents or tokens);
  whether a signed-in account prefills identity. No secrets in the client.
- **Relations:** `extends` **260** (File → Help submenu introduced there).

## 270. iPhone app on the App Store — Capacitor/Tauri shell around the web UI (`[ ]`)

**Asked 2026-10-16 (user):** can Lemon Schedule ship as an iOS app — and does
that make the browser-chrome/safe-area work easier? Yes to both; this records
the path. Extends **145** (the Tauri desktop shell).

- **Route (pick ONE, don't build both):** **Capacitor** is the fast path —
  the app already builds to static files and Capacitor's iOS host loads them
  in a WKWebView; ~all UI code ships unchanged. **Tauri v2 mobile** is the
  sibling (system WebView; one shell story shared with 145).
- **What gets EASIER:** every Safari-chrome problem disappears — no floating
  toolbar, no layout-viewport cap (WebKit 301108 does not apply to a WKWebView
  that owns the window), no glass band, no `vh`/`lvh` roulette, no
  `?phone=1`. Safe areas become one static system (`viewport-fit=cover` +
  `env()`); the `data-island` + `tailwindcss-safe-area` stack from 267 carries
  over as-is, and `--app-h` may collapse back to a plain 100% height.
- **What is NEW work:** WKWebView keyboard behaviour (input accessory views,
  `visualViewport`); native status-bar colour + splash + icons; signing /
  provisioning / App Store Connect + review cycles; App Review 4.2 "minimum
  functionality" (fine here — offline tool, local data, collaboration — but
  import/export should feel native via Files/share sheet); push notifications
  if collab alerts are wanted.
- **Non-negotiables:** ONE build, ONE UI — the wrapper loads the same `dist/`;
  any native bridge goes through existing seams (provider / debug bridge),
  never a parallel state path.
- **Verify (when built):** the app launches the existing UI end-to-end on a
  device (open project, edit, persist, rotate); safe areas + keyboard pass;
  TestFlight build; `npm run lint` + full suite unchanged.
- **Relations:** `extends` **145** (desktop shell — same decision, shared
  wrapper tooling); informs **269** (the in-Safari sweep still matters for
  the hosted web app); reuses the 267 safe-area mechanism.

**From the 2026-10-16 production-readiness audit.** Items 274–291 below; each
is self-contained, with findings referenced by their F-numbers (full report:
`audits/2026-10-16-production-readiness-audit.md` — local, git-ignored, main
working tree only). Findings F17 (MCP per-session handshake) and validation
parity are already scoped inside item **97** — not duplicated here.

**Pick-up convention (audit items):** "do the next audit item" = the
lowest-numbered open item below, starting at **274** — filing order equals
priority order (274 = P0; 275–278 = P1; 279–288 = P2; 289–291 = P3, and 289 is
parked until unparked). Normal one-agent-per-item flow; close each through
`manage-roadmap` before picking the next.

## 279. Backups & a tested restore (`[ ]`)

**Priority: P2 — before the first stranger/paying user.** Audit F7.

**Request:** collab data has no backups/PITR on the free tier and no restore
has ever been run.

- **Approach:** decide the Supabase Pro upgrade (daily backups + no pausing)
  before the first paying collab customer; write a restore runbook (where
  backups live, restore steps, user-visible behaviour); **execute one drill**
  against a scratch project and record it. Note the paused-project restore
  window (1 year) for the pre-Pro period.
- **Pre-Pro safety net (owner-approved 2026-10-16):** a scheduled
  `supabase db dump` to off-site private storage (rides the keep-alive
  workflow or a local cron) — dumps include `auth.users` (+ password hashes)
  and every table, so a mistaken account/project deletion becomes fishable
  months before Pro. Dumps carry user data: **never commit them**, storage +
  access live in the runbook. Runbook gets the "fish rows out of a dump →
  replant" recipe; the dumps are the drill's fallback target while Pro is off.
- **Verify:** drill notes in the runbook + an annual re-test reminder; a dump
  archive exists off-site and one row-level replant from it has been rehearsed.
- **December audit:** agree on acceptable data loss and recovery time. Record
  elapsed time, scene order, membership and the latest acknowledged edit in the
  restored copy. Document which copy wins if room history differs from the backup.

## 280. Transactional email — SMTP + SPF/DKIM/DMARC (`[ ]`)

**Priority: P2 — before reset emails must reach strangers.** Audit F8.

**Request:** auth email (confirm/reset) uses Supabase's shared mailer — no
custom SMTP, no sending-domain records; deliverability to arbitrary users is
unverified.

- **Approach:** custom SMTP + SPF/DKIM/DMARC; verify reset delivery across
  Gmail/Outlook/Apple Mail before inviting strangers; note bounce/complaint
  handling as a follow-up when product email exists
  (`docs/COLLABORATION.md` §11 context).
- **Candidate provider — Cloudflare Email Service** (2026-11-24: Email Sending
  now on Workers Free; we already run the rooms worker there): SMTP
  `smtp.mx.cloudflare.net:465` — implicit TLS only, username literal
  `api_token`, password = a Cloudflare API token with Email Sending: Edit; the
  sending domain's DNS must sit on Cloudflare (SPF/DKIM/DMARC managed for us).
  **Arbitrary recipients need Workers Paid** (3,000/month included, then
  $0.35/1k); the free tier sends only to verified destination addresses in our
  own account, so it cannot carry reset mail. Check first: Supabase custom SMTP
  accepts implicit-TLS 465.
- **Verify:** a real reset lands in all three inboxes, not spam.

## 286. Observability floor — error tracking, uptime, one human alert (`[ ]`)

**Priority: P2 — before public launch.** Audit F14.

**Request:** no error tracking; uptime detection is the keep-alive workflow
alone; the only "alert" is a red GitHub Action.

- **Approach:** client+worker error tracker; external uptime checks on the
  hosted app and the worker `/health`; one alert path that reaches a human;
  decide what deserves paging (`docs/SECURITY.md` §7 notes edge rate limits/WAF
  as the same pre-launch batch).
- **Free alert channel:** Cloudflare Email Sending sends to **verified
  destination addresses** free on every plan with no quota — verify the
  operator's own address and email alerts there (never end users; that's 280).
- **Verify:** inject a test error + simulate an outage → both alert.
  Simulate a failed project save too; record when the operator received the
  alert and confirm it contains no project contents.
- **Relations:** alert delivery reuses **280**'s sending domain + credentials;
  independent of the error-tracker choice.

## 287. Staging environment + migration workflow (`[ ]`)

**Priority: P2/P3 — before real tenant data.** Audit F16.

**Request:** one Supabase project serves dev and prod; migrations are
hand-pasted, forward-only, with no staging or rehearsed rollback.

- **Approach:** a second Supabase project as staging; apply via `supabase db
  push` (or a recorded ledger if staying in the SQL editor); document
  rollback/forward-fix policy and expand/contract for breaking changes; the
  `supabase/tests/` acceptance scripts stay the gate.
- **Verify:** rehearse one migration staging→prod; runbook in
  `docs/COLLABORATION.md` §5 (or a new ops doc).

## 288. Terms & privacy pages (`[ ]`)

**Priority: P2 — before paying customers.** Audit F18.

**Request:** no terms/privacy exist; data flows to Supabase, Cloudflare,
Google Drive, OSM/Nominatim, Google Places, Open-Meteo (per code).

- **Approach:** privacy policy derived from the code + `docs/SECURITY.md` §2
  (every third party + purpose), basic terms; footer links in the app and on
  the hosted page; align with the merchant-of-record model when 230 lands.
- **Verify:** every claim cross-checked against code/config before publishing.
- **Relations:** roadmap 294's account archive (30-day operator restore window,
  incl. the credential hash) must be disclosed in the privacy notice —
  security review 2026-10-16 (F-03).

## 289. CI quality gates & dependency automation (`[ ]`, PARKED)

**Priority: P3 — parked by owner 2026-10-16.** Audit F4 + F15.

**Parked knowingly:** the owner runs lint/unit/e2e locally before every push
(AGENTS.md rule 7); with a single trusted pusher the CI gate earns less than it
costs. **Unpark when:** a non-owner ships code, an external contributor joins,
or public launch nears.

- **When unparked:** PR-triggered workflow (`npm run lint` + `test:unit` +
  `npm audit`); gate `deploy.yml` on it; Dependabot/Renovate for dependency
  bumps (e2e stays local — suite cost). Note `npm audit = 0` is currently a
  human-memory policy (`docs/SECURITY.md` §5).

## 290. Audit code-health sweep (`[ ]`)

**Priority: P3.** Audit items #132/137/138 + the surprise flags.

- **Dead code/leftovers — SHIPPED 2026-10-16:** `deleteProjectFromFolder` (+
  its orphaned `deleteFile`) removed; the 6 stale `allowScripts` entries pruned
  (`npm install-scripts prune` — the field itself is live npm config, keep it);
  AI-Studio leftovers gone (`GEMINI_API_KEY`/`APP_URL` docs, `metadata.json`);
  package renamed `react-example` → `lemon-schedule`; lockfile root resynced.
- **Oversize files:** 28 sources exceed the project's own ~700-line split rule
  (29 counting test files; largest `src/store/provider.tsx` ~1.7k) — split or
  consciously re-justify the rule, consider enforcing it in
  `scripts/check-doc-budget.mjs`.
- **Hygiene — Glide pin DONE 2026-10-26:** `@glideapps/glide-data-grid`
  pinned exact (`6.0.4-alpha24`, was `^`), so the grid runtime only moves on an
  explicit bump; revisit when a stable 6.x ships.
- **December audit:** revisit the five retirement candidates and dependency
  findings in `audits/2026-12-12-product-and-engineering-review.md` §§4–5.
  Check dynamic imports, scripts and public exports before removal. Correct
  README toolchain/backend guidance and replace stale test/action counts with
  discovery commands or registry pointers.
- **Verify:** behaviour-neutral; `npm run lint` + full suite unchanged.

## 291. Enterprise-readiness gate (`[ ]`, P3 — triggered by an enterprise deal)

**Priority: P3 — do not build speculatively.** Audit P3 umbrella.

Open only when a deal, questionnaire or security review demands it; each line
then becomes its own item/id: MFA + recovery; SSO/SAML/SCIM; admin console
("log in as user") + durable audit/access events (today's `access_events`
migration persists nothing); quarterly access reviews; pen test +
questionnaire evidence pack; SOC 2 / HIPAA / PCI assessment (all N/A today);
second region; load testing. Triggers into **230** (licensing) for the billing
side.

## 292. Roadmap tooling — query CLI + per-item file split (`[ ]`, PARKED — build only on trigger)

**Requested** 2026-10: "what's next on the roadmap / related to X" answers cost
full-file reads (~23k tokens/session), and parallel-worktree close-outs collide
on these two shared files.

**Researched verdict — do not build yet:**
- **No external tracker** (beads / Backlog.md / Linear): adopt-their-model + new
  ID scheme (ours are stable numeric ids referenced by docs/commits) + lose the
  `npm run lint` roadmap gate; the migration cost is paid either way.
- **No separate repo:** two-step close-out (loses one-commit atomicity), lint
  gate gone, conflicts just relocate there.
- **If built (in-repo delta):** `scripts/roadmap.mjs` — `next / list / show /
  find / add / status / close / stats`, `--json`; `next` = open, non-parked, id
  order, flags + `Relations` shown inline (relations are prose — no computed
  dependency engine). Per-item files `docs/roadmap/<id>-<slug>.md` + generated
  `ROADMAP.md` view; archive keeps `.gitattributes` `merge=union` + the existing
  duplicate-id lint as the conflict net. Wire-up: `check-doc-budget.mjs` (same
  invariants, new layout), `manage-roadmap` skill, AGENTS.md pointers.

**Trigger:** backlog ≳5× today, OR two worktrees genuinely collide here, OR the
skill §Queries greps prove insufficient.

**Compat audit done** (2026-10): 52/52 items + 238/238 archive rows parse with a
tolerant split; quirks — #230 has no status marker, 7 archive rows carry `|`
inside inline code, `Relations` has two spellings.

**Relations**: interim answer shipped — `manage-roadmap` §Queries grep recipes.

## 293. Guest cleanup — stale anonymous accounts (`[ ]`, P3 — parked by the 281 decision 2026-10-16)

**Priority: P3 — pre-public-launch.** Parked out of 281 by owner decision.

**Request:** invite-link guests (anonymous sign-ins) accumulate with no cleanup.
Self-serve deletion covers them (281), but nothing reaps accounts nobody will
ever return to.

- **Approach:** decide the policy first (inactivity window — e.g. anonymous
  accounts with no session/activity for 90+ days), then ONE sweep (pg_cron +
  admin API, or a scheduled Edge Function) that deletes them through the same
  path 281 built. Never touch guests that converted to a full account.
- **Verify:** a dry-run report of what would be reaped + one live sweep on a
  scratch project.
- **Relations:** extends **281** (the deletion path ships there).

## 300. Past-days edit lock — freeze editing before today (`[ ]`, NEEDS CONVERSATION FIRST)

**Asked 2026-10-16 (user):** "a toggle might be a settings option in the
future … not able to edit day manager stuff for days that are past today."

- **Before building, decide:** per-user pref vs project setting; the exact
  surface list (Day Details/Call Times/Crew edits, call-sheet zone edits,
  drags into or out of past days, event cards on past dates); the "today"
  basis (browser date — matching the weather endpoints); and confirm undo +
  weather refresh stay allowed. No cost motive — 299's stored policy already
  handles the API-call side; this is a workflow guard against rewriting
  history.
- **Verify:** manual pass per surface; the lock must never block undo/history.

## 320. Location search — Places Autocomplete typeahead (`[ ]`, parked)

**Request**: switch forward address search in `src/lib/places.ts` from Text
Search to Places API (New) **Autocomplete** with session tokens — a real
typeahead and a cheaper SKU than one Text Search per committed query.
Split out of 297 (archived), where it was explicitly deferred.

- Keep the keyless Nominatim path as the fallback; no keyless behaviour change.
- **Verify**: Vitest for provider/session-token handling; live search on the
  deployed app; keyless build unchanged.
- **Relations**: `follows` **297** (archived); `pairs with` **285** (CSP
  allowlist); `feeds` **288** (privacy data-flow list).

## 326. Glide experiment 2 — canvas-native cell controls (picker chevron, glyph buttons) (`[ ]`)

**Why:** picker chevrons and trash/plus controls are DOM boxes pinned over the
canvas. Glide's cell API can paint and hit-test them natively
(`needsHoverPosition` + `hoverX/Y`, renderer `onClick`, `onCellActivated`), so
the last simple controls can leave the overlay without losing native feel.

**Work:** new `ui-kit/src/glide/controlCells.tsx` — `kitPickerCell` (value +
24px chevron lane; lane click opens the overlay PickerField, body click
selects, double-click edits) and `kitGlyphCell` (trash/plus/chevron/check with
lane hover, ~90ms press flash, pointer cursor; click and Enter fire once, grid
focus retained). `GlideSheet` gains `onCellActivated` plumbing (NO fork patch
expected; if one is unavoidable it is minimal + documented in the vendor
README). Keep `pickerDomCell` for compound cells.

**Playground:** new full page `#glide-native-cells` (never replaces `#glide` /
`#breakdown`): full-screen 60-scene Breakdown with canvas pickers + trash +
add-row + freeze Seg; embedded crew card with Add role; the same card inside a
Modal. Dev helper for lane coordinates.

**Verify:** `ui-kit` lint; unit lane hit-test; e2e `glide-native-cells.spec.ts`
both projects (WebKit primary) — lane opens picker, body does not, Enter fires
once with grid focus retained; manual hover/press in Safari + iPad.

**Docs:** `ui-kit/docs/GLIDE.md` (cell kinds), `docs/PLAYGROUND.md` (page map),
`AGENTS.md` one-line pointer.

**Relations:** independent of 327; reuses the kit PickerField/Button/SearchMenu;
`relates to` 325 (the overlay) and 322 (picker architecture).

## 327. Glide experiment 1 — fluid embeddable DOM grid (`[ ]`)

**Why:** remove the canvas-overlay class of bugs (pinned controls, coordinate
drift) by making cells real elements, without losing Glide's feel.

**Bar:** cells perform and feel 100% like Glide cells — ≤1px geometry parity,
token-driven visual parity, an identical interaction event log, and Safari perf
parity or better (no React render on scroll). Dev conformance harness on the
page (A/B against GlideSheet).

**Work:** `ui-kit/src/domgrid/**` — native scroll surface + translated window,
fixed/variable row heights + row resize, column resize, frozen rows/cols, empty
filler rows + trailing add row, per-cell styling/custom cells, controlled
sorting, rect/shift/keyboard selection + select-all + row/col select, overlay
text + PickerField editing with Glide's commit rules, copy/cut/paste TSV + HTML
tables (Numbers/Excel/Sheets, quoted fields, one commit), fill handle, row
markers. One model + one controller shared by `<GridCell>`, `<GridBlock>`
(2 cells / 3×3) and `<DomGrid>` so rectangle selection works in all three.

**Playground:** new full page `#domgrid` (never replaces `#breakdown`) — Full
screen (500-scene Breakdown + A/B + freeze/add/paste/resize/sort), Embedded
(2-cell, 3×3, mini-grid with add row), Modal grid.

**Verify:** `ui-kit` lint; unit `domGrid*`; e2e `dom-grid.spec.ts` both
projects (WebKit first); conformance diff ≤1px + event-log equality; Safari
perf recorded in `ui-kit/docs/DOM-GRID.md`.

**Relations:** independent of 326 (uses kit primitives only); `blocks` migrating
the Breakdown/crew grids off the canvas fork. The Glide fork stays untouched.

## 328. Glide rows painted with the scene colour rules (native row theme + toggle) (`[ ]`)

**Why:** the Colors tab already decides a scene's background/text from the rule
set + INT/EXT × DAY/NIGHT/MORNING/EVENING; the Glide Breakdown should carry the
same language row-by-row, with a per-user toggle.

**Verdict:** native Glide — `getRowThemeOverride(row)` (stock DataEditor prop)
returns `{ bgCell, bgCellMedium, textDark }`; off / out-of-range / add-row
returns `undefined`. NO fork work. Missing pieces are the kit passthrough + the
host mapping.

**Work:** `ui-kit/src/glide/GlideSheet.tsx` `getRowThemeOverride` passthrough;
pure `glideRowTheme(sceneStyle)` mapping (always all three keys; `bgCellMedium`
is the hover/range wash; memoised by scene id; row-marker gutter stays neutral;
header untouched); playground `#breakdown` "Scene colours" toggle with a fixture
palette mirroring the app fallbacks. App adoption: `BreakdownTabGlide` rows
mapped through `sceneStyle`, plus a device-local **Colours: on/off** pref
(`lemon_schedule_glide_scene_colors`, default on) in the Breakdown toolbar.
Colors tab unchanged.

**Verify:** unit mapping (night → white text, medium wash is a real blend);
playground toggle spec (WebKit first + full suite); manual Safari/iPad light +
dark colour pass; in the app, the Breakdown grid next to the stripboard reads
the same scene colour.

**Relations:** `depends on` 326 (merged Experiment 2 — same `GlideSheet`
surface); `relates to` 325.

## 334. Budgeting & cost tracking — master plan (big)

**Relations:** [Glide track](../plans/glide-architecture.md) 475 reuses Budget
as the reference consumer, especially Library drafts (467), selection statistics
(468), inline maths (476), formulas (469) and comparison (474). Keep financial rules in Budget.

**Read first: [Budget V1 release plan](../plans/budget-v1.md) (2026-12-15).**
**Budget UI design pass (2026-12-16): [plans/budget-ui-design-pass.md](../plans/budget-ui-design-pass.md)** — saved Astra design brief (Formula Book / Library / Inspector + ASCII wireframes) with the implementation checklist and accepted deviations for the Budget V1 UI craftsmanship pass (this item). Prototype: `/tmp/astra-design/index.html`.
This plan owns the remaining work, decisions, release checks and producer-request
triggers. Deliver A through F using the existing engines. Coordinate group
exclusions with 426. The Daily Report agreement work (361) and formula chips
(433) do not block V1. Close 334 when the V1 checks pass. The older advanced
packages below are parked unless explicitly included in the release plan.

**Plan: `docs/BUDGETING.md` (model/engine/store/phases) + `docs/BUDGETING-SURFACES.md` (UI/Day Manager/reports) + `docs/BUDGETING-PHASES.md` (AI work packages) + `docs/BUDGETING-RESEARCH.md` (market evidence). Read them first.** Asked 2026-10-30 (user): a Budget tab, Day Manager expenses, crew + cast overtime (global/day/dept/person), budget attributes in the Reports Designer, UI-kit only, Glide tables. **No AI in the app** (user decision) — the debug bridge/MCP is the external-agent seam.

**Shape:** fixed 3 levels (Category → Account → Line), integer-cent money, one engine for Budget/Cost Report/reports, editable Glide grid + DOM report tables. The differentiator is the schedule loop: stripboard/DOOD/crew roster → live-linked quantities; Day Manager → actuals/OT; Reports Designer → branded prints. Blank/manual budgets are first-class; schedule links are live with no sync button (pin per line; locking a version freezes linked quantities).

**Phases (each a complete vertical slice; detailed AI work packages in `docs/BUDGETING-PHASES.md`):**
- **1 — Budget authoring, versions & reports:** model/shared chart/library, versions (picker/trash/active/lock, shared chart + per-version lines), tab/nav, Glide grid, templates, fringes/globals/groups/units/markups, live schedule links (no sync), blank/from-schedule creation, per-line currency + fx/base totals, `budgetTable` + budget fields/collections, Top Sheet/Account Detail/Budget Health prints, CSV/JSON.
- **2 — Cost tracking — LANDED (2026-10-30):** expenses/POs, Cost Report view, Day Manager Expenses card/modal, actuals/committed/ETC/EFC/variance, cost report print, expense fields/CSV.
- **3 — Overtime:** the legacy Day Manager Overtime section still posts expenses. [RM-361](../plans/daily-production-report.md) owns the proposed move to computed overtime in Daily Report and a separate Cost Report memo.
- **4 — Advanced (separate branches):** **version compare + Original/Variance
  — LANDED (2026-10-30):** `budgetTable` `comparison` mode reads two block-named
  versions through `ctx.budgetForVersion`, Original/Budget/Variance/Var % columns,
  read-only, transient comparison print. See the V1 plan for estimated credits
  and the producer-request triggers for advanced work.

**Status 2026-10-30:** **Phases 1-3 landed** (`feature/334-budgeting`,
`feature/334-budgeting-phase2`). Phase 1: model/engine (`src/lib/budget/`),
store actions + load migration, Budget tab (Budget/Library), Glide sheet +
line/node/group modals, versions/lock/trash, Feature/Blank/From-schedule,
per-line currency, CSV/JSON, `budgetTable` + Top Sheet/Account Detail/Budget
Health prints, bridge factories/`budgetSummary`, Vitest + `e2e/budget.spec.ts`.
Phase 2: `Expense`/`PurchaseOrder` + store actions/migration, `computeCostReport`
(Actual/Committed/ETC/EFC/Variance/% used, Unallocated, PO commitment),
Cost Report + Expenses views + shared `ExpenseModal`, Day Manager Expenses tab,
`costReport`/`expenses`/`expensesOfDay`/`purchaseOrders` collections/fields,
`budgetTable` cost mode + Cost Report print + expense CSV, `costReportSummary`.
Phase 3: overtime types/policy, `lib/budget/overtime.ts`, Crew card Overtime
modal + badge (Day/Departments/Crew/Cast), copy-day, crew/cast/day/department
report fields, `overtimeSummary` (bridge/MCP). **Phase 4 package 1 (version
compare) landed:** `budgetTable` `comparison` + `ctx.budgetForVersion` +
`buildComparisonReport` + the Budget/Compare-to picks and comparison print.
PO authoring is action/bridge-only; numeric cast rates are data/bridge-editable.

**Non-negotiables:** money in cents; one read model (`computeBudget`/`computeCostReport`); explicit store actions in `ACTION_TYPES`; bulk ops in one batch; no per-row `useProject()`; commits on blur, never per keystroke; `locked = readOnly || !canEdit`; no secrets/receipt blobs in project state; budget is readable by view-only collaborators (say so in sharing). Reports/exports use the Reports Designer block tree + budget fields/collections, never a second engine; PDF via the print dialog, CSV/JSON via budget exporters.

**Decided 2026-10-30:** top-level Budget tab; estimate-first but complete authoring (versions + schedule links + reports); crew **and** cast OT; project-level budget visibility (online view permissions later); no AI in the app; Feature + Blank templates; per-line currency from day one; OT 10h/1.5x-after-10/2x-after-12 (cast separate SAG-style preset); ETC = remaining budget; generated lines live-linked.

**Resolved:** compare shipped as phase 4 package 1 (versions shipped in phase 1).

**User signal (2026-11-01):** likes Saturation’s budgeting product (<https://saturation.io/budgeting>) — the UX benchmark; it is catalogued in `docs/BUDGETING-RESEARCH.md` §2–§4. Additions become phase notes, never a second budget engine.

**Verify:** Vitest line/fringe/formula/OT/cost-report maths; e2e create-from-template, edit/totals/undo/persistence, version switch/lock, schedule change→linked qty, expense→actual, OT→expense, report print, viewer read-only; 1,000-line perf; `npm run lint`; manual visual pass per `docs/TESTING.md`.

**Relations:** `depends on` 315 (Day Manager tabs) for Expenses, 146 (crew slots) + 99 (call times) for OT, 157 (cast details) for cast rates, 66 (calendar versions) for schedule counts, 97 (MCP) for the agent seam; `relates to` 333, 311/248, 322, 202, 172, 123, 308, 230.

### Budget, Glide & managers — historical execution order (2026-12-14, delivered)

**Read first:** [Budget, Glide & manager decisions](BUDGET-GLIDE-DECISIONS.md) for 330, 334 and 396–414.
Planning only. One owner per numbered item. Read the relevant
`BUDGETING*.md`, `GLIDE-BREAKDOWN.md`, `GLIDE-DATA-GRID-API.md`, `PRESENCE.md`,
`DESIGN-LANGUAGE.md` and `TESTING.md` before implementing. Follow the named
dependencies rather than launching every item at once.

1. **Correctness:** 396 → 397 and 398. In parallel with 396: 399 (runtime),
   404 (manager correctness), 412 (report), 414 (Schedule investigation).
2. **Shared foundations:** 399 → 400 → 401 → 402 → 403. One writer at a time
   for the fork, kit, `InlineGlideTable`, `glideShell` and Breakdown grid.
   Avoid parallel kit bumps. 411 can proceed after financial fixes.
3. **Budget:** 406 → 407; 408, 409 and 410 can proceed independently after
   their prerequisites. Coordinate `BudgetView`, shared controls and help edits.
4. **Adoption:** 413 (Breakdown), 330 (Elements), then 405 (Crew/Locations).
   Keep both table implementations and experiment 327. Do not duplicate
   clipboard, selection, settings or presence logic in each adopter.

**Every item:** preserve permissions, version locks, blur commits, one undo
per bulk edit, keyboard/touch and pop-outs. No new project fields for personal
layout. Run lint; logic changes require the full production Playwright suite
before completion. Prefer existing tests for silent wrong-value/persistence
risks; visual changes get numbered manual checks instead. Check 1440/1024/768px,
light/dark and real touch where relevant. Update affected manuals, shared
design rules and `help/*Help.tsx` + Dictionary for changed controls. Close
only the delivered item; move enduring contracts into manuals before retiring 334.

## 415. Global Help search — macOS-style help search in the header (`[ ]`, P2)

**Relations:** Violet (486) consumes the pure index. Keep it usable without a mounted modal, project or MCP connection.

**Landed with RM-486:** `src/lib/helpSearch.ts` now builds the shared index from live Help cards/rows, the Dictionary and Formula Book. The header search control and read-only `search_help` MCP tool still need building.

**In-modal search (owner 2026-12-15):** start with one search field at the top
of Schedule, Calendar and Budget Help. Search across each modal's sections,
shortcuts and Dictionary. Clearing the query returns to the selected tab.

**MCP access (owner 2026-12-15):** expose the same index to connected agents via
read-only `search_help` (query, optional tab, bounded results). Return the section,
action or term, shortcut and explanation exactly as shown in Help and Dictionary.
Include the Formula Book reference guide. No second copy, DOM scraping or opening
modals. Use the existing bridge consent gate (97). Verify “add line below”,
“LINK_QTY” and “pin” match the UI, including in viewer mode, with no project writes.

**Request (user 2026-12-14):** a macOS Help-style field in the top header — a button
that morphs into a text box; typing (e.g. "schedule" while in Schedule) finds every
matching help and dictionary entry for that context. When the header is too narrow,
the entry moves into File → Help.

**Approach:**
- **One index, no duplicate copy:** make `help/*Help.tsx` cards/rows and
  `help/dictionaryData.ts` structured data (row `{ keys, action }`, card title,
  owning modal + section tab) rendered by the same `HelpCard`/`HelpRow`; feed a pure
  `src/lib/helpSearch.ts` (`buildHelpIndex`, `searchHelp`) matching keys/action/card/
  term (prefix + substring ranking, current tab grouped first); unit tests.
- **Header control:** reuse the kit `SearchMenu` / `MorphActionField` recipe (no new
  primitive) for a `Help` trigger next to File that morphs into the search field and a
  results panel grouped Help modal → section tab → card (↑/↓, Enter, Esc; combobox/
  listbox semantics, visible focus, result count). Picking an entry opens that tab's
  help modal on the owning section tab and scrolls/highlights the card or row.
- **Responsive fallback:** measure available header space (chrome spacing, tab-dock
  measurement rules); when tight hide the inline field and add "Search Help…" to the
  File → Help submenu (alongside What's New) opening the same search. Phone/coarse
  always uses the menu path.

**Verify:** unit `violet.test.ts` (shared Help index ranking, dictionary + help results, current-tab
weighting); e2e header search opens the right help tab/card and the File → Help
fallback; manual desktop morph + narrow-viewport fallback + iPad keyboard; docs
`docs/HELP-MODALS.md` search-index section; `npm run lint`; version bump on ship.

**Relations:** extends 97 (MCP); builds on 394/395 (per-tab Help & Shortcuts modals + Dictionary);
extends 260/262 (File → Help); reuses 172/319 (`SearchMenu` / `MorphActionField`) and
header chrome from 258.

## 447. UI kit — audit and tighten smart test selection (`[ ]`)

The sibling `ui-kit` already has `scripts/smart-test.mjs` but `AGENTS.md` requires
the full playground suite before completing behavior changes. Measure actual
selection and repeated full runs before changing policy. Compare app RM-393
(`52636638`, `3ece084a`): pure tested selector, unmapped paths, canaries,
prior failures, test hygiene and escalation for shared surfaces. Check committed
dist churn, CI and desktop/iPad coverage. Implement in a separate kit assignment.

Verify `--list` against representative component, shared, test-only and build
diffs. Compare selection, missed failures and elapsed time with full runs;
keep full coverage at release and for risky shared changes.

**Relations:** follows 393 and 138; separate from 448.

## 448. Recurring browser flakes — Astra diagnosis and prevention (`[ ]`)

Astra and owner review repeated assertion signatures and traces together. Start
with Locations address commit (`docs/TESTING.md`), crew Glide quarantine and
formula suggestion timing. Distinguish product races from setup, test ordering,
focus, unstable selectors and worker contention. Check history before rerunning.
Fix confirmed causes at the shared boundary; encode reproducible prevention in
helpers, lint or focused tests where justified. No blanket waits or retry increases.

Verify targeted repetitions under solo and normal parallel load, then required
suite. Record before/after failure rates, remaining uncertainty and recurrence
triggers. Retire quarantines only with evidence.

**Relations:** follows 393; coordinate with 447 for shared kit causes.

## 445. MCP — review schema and agent skills for practical authoring (`[ ]`)

**Progress (2026-12-16):** comprehensive Astra review report at [plans/mcp-review-445.md](../plans/mcp-review-445.md) + fresh-agent disposable-project exercise (cast Board IDs `1`/`2` tagged on scene 1 and `MCP Exercise Report` saved; evidence `/tmp/mcp-agent-run.jsonl`, `/tmp/mcp-agent-final.md`, `/tmp/mcp-exercise-state.json`). Fixed verified findings: corrected `create-cast-members` skill + added `author-report-designs` skill; aligned MCP conventions/API/README (cast recipe, free vs collection table, tokens/no preview, `applied`/atomic receipt semantics, local origins, repo-helper install); removed stale `make_report_block` enum (accepts `budgetTable`, points to live registry); derived schema adds `ReportCellMerge`/`ReportCellStyle`/`ReportPageSetup` (144 actions, 59 entities); reachable local type closure (`types` 91 entries incl. `EmptyBehavior`, `RepeatAxis`, `SummaryOp`, `SummaryScope`) + batch `get_schema` (`names[]`, `index`, suggestions, `conventions:"none"`, commit `0a2d2d6e`). **Independent review (Astra Low, 2026-12-17):** confirmed snapshot in sync (144 actions/59 entities/91 types); fixed generic-declaration scoping + namespace-qualified type refs (`actionSchema.mjs`: scoped type params/constraints + `NS.Type` resolution + unresolved qualified names reported opaque; no snapshot drift) and prototype-safe `get_schema` lookups (`Object.hasOwn`; `constructor`/`__proto__`/`toString` miss); `actionSchema.test.ts` 10 passed; report at [plans/rm445-rm449-independent-review.md](../plans/rm445-rm449-independent-review.md). **Verification round 2 (`b72eb85c`):** fixed remaining MCP low edges — interface member traversal covers methods/index/call/construct signatures with scoped type params; qualified names with builtin roots (`Map.Missing`) stay opaque; internal type table is null-prototype with own-key checks so `toString`-named types publish; synthetic fixture extended; snapshot unchanged (144/59/91, `externalTypes: []`); report [plans/rm445-rm449-fixes-verification.md](../plans/rm445-rm449-fixes-verification.md). Remaining: free-table validator/example, token composer, bounded report evaluation/render probe, app-side scoped reads, compact status refinements, controlled before/after experiment — see report §Worker action log. Leave open until those + matched verification land.

Have Astra or an equivalent high-reasoning model review `tools/mcp/tools.mjs`,
`actionSchema.mjs`, derived schema, `docs/API.md` and MCP-facing skills (including
`create-cast-members`). Can a fresh agent discover the right operations cheaply,
without reading source or guessing references? Identify missing examples, ambiguous
errors, redundant payloads and opportunities for scoped reads and batched writes.
Keep the generated contract authoritative.

**Verify:** On a disposable project, give a fresh agent just the tools and skills.
Create and tag cast by Board ID (contrast name-keyed elements); build a Reports
Designer free table with nested repeaters, scoped references and formulas; verify
the rendered output over multiple days, undo and reload. Record unsupported
operations honestly. Compare calls, response size, retries and correctness before
and after proposed improvements. Deliver ranked findings and reusable recipes.

**Relations:** extends 97; coordinate with 215 and 415.

## 444. Glide — reveal updated cell values in sync with their flash wave (`[ ]`, P2)

**Request (owner 2026-12-15):** on staggered cascades, later waves currently show
the new text immediately while their flash arrives later. Make each changed
cell reveal its updated painted value together with its flash wave (or otherwise
sync value-change paint with its flash timing), without delaying store commits,
losing data, or breaking copy/formatting/editing. Keep reduced-motion immediate,
respect the cascade cap and audio pan derived from the same wave timing.

**Verify:** multi-cell edit/paste shows old value → flash + new value together
per wave; non-flashing cells update normally; reduced-motion immediate; unit for
wave-paint planning; manual visual check on long cascades.

**Relations:** extends 364; relates to flash duration/easing work and `docs/CELL-MATH.md`.

## 365. Radix bump experiment — take 1.2's nested-layer fix, then try deleting our two guards (`[ ]`, parked — unpark on the trigger)

**Asked 2026-11-17 (user):** "is it worth bumping?" — verdict was no as maintenance; keep it as ONE deliberate experiment.

**Priority: P3 — parked by owner 2026-11-17.** Nothing we run needs it. Roadmap 71's iPad freeze is already fixed at the current pins (`react-dialog` 1.1.23 / `react-dropdown-menu` 2.1.24 / one `react-dismissable-layer` 1.1.19). Tarball diff of the published line: dialog **1.2.0** is the only runtime change — nested portalled layers inside a modal (the trapped `FocusScope` reclaiming focus, `RemoveScroll` only allowing the modal content to scroll) + merged `aria-describedby`; 1.3.0/1.3.1 are typing + a type regression; `react-menu` 2.2.0's other fix is SWC tree-shaking (we build with esbuild — irrelevant); dismissable-layer 1.1.19 → 1.2.1 is export aliases only. The two fixes actually worth having (Oct 14: `#4105` content unclickable for the first frame, `#4209` overlay taps not dismissing on iOS Safari) landed **after** the Oct 12 publish — no released version has them.

**Unpark when:** a nested-layer symptom appears (focus/scroll/click inside a modal, a menu or picker in a dialog), OR the post-Oct-12 batch publishes (re-read its CHANGELOG first), OR we want to delete the two local guards below.

**Work when unparked:**
- Bump `@radix-ui/react-dialog` + `@radix-ui/react-dropdown-menu` **together** to `^1.3.1` / `^2.2.1` — never one alone. The kit's peer ranges (`^1.1.16` / `^2.1.17`) accept them, so no kit release; assert `npm ls @radix-ui/react-dismissable-layer` still resolves ONE instance.
- Then the experiment, one guard at a time (each a revertible commit): (a) remove the `InlineGlideTable` focus-scope/overlay guard (`src/components/InlineGlideTable.tsx` ~368-402 — "Radix's FocusScope otherwise yanks focus back on every keystroke", roadmap 155); (b) try removing the kit `useOverlayMorph` touchmove interceptor (roadmap 69 — `react-remove-scroll` cancelling portaled panel touchmoves).
- If a guard goes, update `docs/GLIDE-BREAKDOWN.md` §Grids inside a modal and `docs/UI-KIT.md` v0.1.64.

**Verify:** real iPad (not only WebKit emulation) — stacked dialog Cancel/Done leaves `pointer-events:auto` (`e2e/ipad-touch-scroll.spec.ts`), overlay tap dismisses, menu/submenu inside a modal opens and scrolls, Call Times → Crew template Glide editor takes one character per key, nested menu FLIP; then the full suite.

**Relations:** revisits the archived pins 71/78 and the 69/155 workarounds; `relates to` 289 (dependency automation is a separate parked policy — this is a one-off experiment, not a Dependabot decision).

## 373. Inspector control system — Lego primitives, dev lab, design language (`[ ]`, big)

**Asked 2026-11-26 (user):** the Report Designer inspector is busy and inconsistent — controls don't
group/wrap predictably, padding and widths drift, and there is no shared grammar. Build a small
design system (Lego rows/groups), a dev-only lab to decide it, freeze it in the design language + a
reusable skill, then migrate the existing inspector surfaces (sub-agents, one batch each).

**Status 2026-11-26:** primitives (`src/components/inspector/`), the DEV lab (`#/lab/inspector`),
`docs/DESIGN-LANGUAGE.md` §Inspector & control rows and the global `inspector-controls` skill are
in; Report Designer batches (a) blocks, (b) tables/columns/cells and (c) budget controls are
migrated. **Remaining:** batch (d) modal/manager property panels.

**Read first:** `docs/DESIGN-LANGUAGE.md` §Control faces + §The chrome spacing scale (this item adds
§Inspector & control rows), `docs/UI-PRIMITIVES.md`, `src/components/reports/reportEditorLayout.tsx`
(`ContentRow`/`EditorGroup`/`EditorSection`), the kit `LiveNumberInput` / `ColorField` / `Seg`.

**Non-negotiables (the grammar):**
- THREE levels: **Row** (one concept) → **Group** (related controls; atomic when wrapping) →
  **Sub-group** (atomic pair, e.g. toggle + swatch, W + R). A group drops to the next line WHOLE;
  only a sub-group may wrap internally when the control column is narrower than the group.
- **Panel** (docked rail): fixed 42px label column + control column; row height 28 (compact 24);
  section gap 12, row gap 6, group gap 2–4; spacing only from 2/4/6/8/12/16/24/32.
- **Bar** (floating chrome): inline labels + 1px group separators; groups wrap as units.
- Colour = **swatch only** (no hex entry; tooltip/aria may name the value). Number = kit
  `LiveNumberInput`, fixed width by expected range (never auto-grow with the value), right-aligned,
  unit in the tooltip/aria. All controls share the kit radius/height.
- Wrap test at **240/300/360/400** and **150% text scale**; no horizontal scroll/clipping;
  read-only, disabled, long labels and long values included.
- Presets (371/372) keep working; they are copied values, never linked. The interim Outline layout
  in 371/372 is the first specimen and may be replaced.

**Work:**
1. Dev-only **`InspectorLab`** (hash route, dynamic import so it never ships): width switch
   240/300/360/400, dark/light, panel/bar, 150% text scale; specimens: rows, groups, Fill/Border,
   presets, long labels, read-only, disabled, long text, seg/checkbox/menu.
2. **`src/components/inspector/` primitives**: `InspectorSection`, `InspectorRow`, `InspectorGroup`,
   `InspectorColor` (swatch-only), `InspectorNumber`, `InspectorToggle`, `InspectorMenu`;
   panel/bar from `BlockEditorPanelContext`; optional tiny control registry for repeated kinds
   (custom JSX always remains possible — never a rigid schema).
3. Freeze the grammar in `docs/DESIGN-LANGUAGE.md` §Inspector & control rows; create the global
   **`inspector-controls` skill** in the private `opencode-skills` repo (workflow + checklist +
   host-doc pointer), link with `install.sh`, commit/push.
4. Migrate in parallel batches (sub-agents via `parallel-work` worktrees; the main agent owns the
   shared primitives): (a) block editor text/field/link/image/map; (b) table/repeat/columns +
   table-column/free-table cell controls; (c) budget block controls/cost; (d) modal/manager property
   panels. Each batch: file list + manual checklist; report primitive gaps to the main agent, never
   fork a row.

**Inspector follow-up:** recheck `audits/2026-12-13-report-inspector.md` §5
against the unified inspector in `767759a0` before changing anything. Check
756/757 px placement, active-cell visibility, focus and read-only actions in
both modes. A pending text edit must commit once across a switch and undo in
one step, including in Day Manager. Track only remaining failures.

**Verify:** lab pass at every width/theme/scale; `npm run lint` + unit; each batch is a rule-7 manual
pass (wrapping, padding, read-only, touch) and the 371/372 outline/preset flows still work; no
one-off row styles remain in the migrated files.

**Relations:** `supersedes` the INTERIM inspector layout of 371/372 (features stay); `relates to`
205/324/344 (chrome/editor/control faces), 56 (promote primitives to the kit once stable), 302 (kit
theming in flight); `blocks` the batch migrations.

## 375. Modals Studio — dummy-data scenarios + light-theme component cleanup (`[ ]`)

**Asked 2026-11-26 (user):** the studio should be an interactive library that works for the agent
too: search by capability, drive/audit it from MCP, and give data-dependent modals real dummy data
(collaboration should not need a live shared project).

**Shipped in 374 follow-up:** capability index + picker search, `getLabSurfaces` /
`showLabSurface` / `auditLabSurfaces` (bridge + MCP), the light-theme audit and shared ambient-theme
shims, and the `SharingModal` preview path with owner/editor/viewer/invite/link dummy data.

**Remaining:** a tiny scenario registry so every data-dependent surface can offer preview variants
(signed-in account settings, teams/sessions, a shared-project view) without touching the user's
project; render the real component with a `preview` path (never a parallel mock). Finish the light
audit's component families: `TextStylesModal` toolbar, print/DOOD preview scene colours,
`SharingModal` danger-ghost contrast, and the audit's remaining false-positive settling.

**December audit:** in `src/lab/modals/audit.ts` use large-text thresholds of
24 CSS px regular / 18⅔ bold. Distinguish whole-dialog zoom from actual text
enlargement. Give the report print fixture a safe export callback so both
production actions appear. Check threshold boundaries and actual text reflow.

**Verify:** scenario switches render without network or project writes; light audit has no
low-contrast form controls; `npm run lint` + unit; manual light pass on every scenario.

**Relations:** follows 374 (studio), `relates to` 302 (component theming), 229 (collaboration), 310.

## 376. Full modal UI audit — every surface through the Modals Studio (`[ ]`)

**Asked 2026-11-26 (user):** a hands-on pass through EVERY modal and dialog in
the Modals Studio to confirm the UI works and looks right — the owner's own
visual/interaction audit using `#/lab/modals`, not another engineering pass.

**Scope:** all registered surfaces, each opened and closed at light + dark,
width 240/300/360/400/560/Wide and text 100/125/150% on the demo project; check
layout and wrapping, labels and empty states, dropdowns/pickers, tabs and
segmented controls, form fields, footer/close reachability above the dock,
Re-open/Replay, and that a surface never traps or clips the dialog. Use
`audit_lab_surfaces` first to focus on known contrast/control issues; use the
capability search (`dropdown`, `tabs`, …) to sweep by control type.

**Starting checklist:** `audits/2026-12-12-evidence/modal-review.md` is an
inventory, not sign-off. Check what survives dismissal: Close for live edits,
Cancel / Apply for drafts, Review… before a second decision, and the actual
destructive action and affected count on confirmation. Check nested focus
return with 389.

**Output:** an ordered checklist grouped by studio section, with a note per
surface; findings either fixed in a family batch or filed as a follow-up item.
This is the user's sign-off pass — the studio previews the REAL components, so
"perfect here" is the release bar for the modal UI.

**Verify:** every surface visited in both themes; no unreachable footer/close;
no console errors; the checklist signed off by the user.

**Relations:** `depends on` 374 (studio); `relates to` 375 (dummy scenarios /
light-theme cleanup), 302 (component theming), 333 (modal theme).

## 378. Reports — element-list scoping semantics decisions (`[ ]`, NEEDS DECISION)

**Found 2026-11-27 (Lego bug-hunt swarm).** These are product decisions, not crashes:

1. **Day-type ancestors are a no-op.** `dayTypes`/`dayTypesOfElement` show the “Only … in this …” checkbox, but `ruleBearingAncestor`/`parentScenesOf` have no day-type branch — nested days/scenes show everything. Decide: implement the rule (type days → scenes/days) or add both to `NON_SCOPABLE_COLLECTIONS` and hide the checkbox.
2. **Category counters stay global.** `categoryElementCount`/`categorySceneCount`/`categoryOccurrences` keep production-wide numbers inside a scene/day chain while `categoryItems` is scoped. Decide whether they scope (and label them) or stay global (`smartElementCount` is the scoped count today).
3. **Order and labels differ.** Top-level `categoryItems` uses catalogue order, a scoped list uses Board ID order; a lookup ref prints raw scene values while the field prints “N. NAME”. Decide one convention.
4. **Outer category ancestors.** Under `categories → categories → elementsOfCategory` only the nearest category is exempt from the scene intersection; an explicit `elements` table under a categories repeat still intersects. Decide the membership rule.
5. **Commas in element names** cannot be represented in comma-separated scene fields (the value splits into phantom elements). Decide escaping/validation or document the limitation.

Name-typed cast is already 228 — referenced, not duplicated.

**Approach:** settle the decisions first, then code + docs (`docs/REPORTS-LEGO-CONTEXT.md` §2/§7, `docs/REPORTS-DESIGNER.md` §2) + tests per decision.

**Verify:** unit cases for each chosen rule; `npm run lint` + `test:smart`; manual Category/Scene Breakdown.

**Relations:** `relates to` 201 (fold day-contextual collections), 228 (name-typed cast), 305/321 (Board IDs/labels), 195/196 (lookup context).

## 379. Reports — print scope vs tables contract (`[ ]`, NEEDS DECISION)

**Contradiction:** `ReportPrintDialog`/`docs/REPORTS-DESIGNER.md` §2 say **tables always print all items**, but `ReportTableView` applies `filterItemsByScope` (we now skip it only for per-item rows); `docs/REPORT_PRINTING_AND_PAGE_BREAKS.md` §6 documents that it is applied. Decide one contract: tables ignore the print scope, tables honour it, or a per-block toggle. Align the dialog copy, docs and tests.

**Files:** `src/components/reports/ReportBlockView.tsx` (`ReportTableView` scoped), `src/components/reports/ReportPrintDialog.tsx`, `filterItemsByScope` (`src/lib/reportData.ts`). Check `budgetTable` too.

**Verify:** `e2e/report-collections.spec.ts` + a print-dialog case with a scoped repeat and a sibling table; manual.

**December audit:** hide controls for empty repeats, label the section each
selection affects and explain unaffected tables. Verify with an empty set
repeat beside a populated scenes table. Independent repeat selections (384)
must work regardless of the table decision.

**Relations:** `relates to` 377 (table pagination), 195/196, 384.

---

## 385. Reports — prevent lost PDF requests, empty output and stuck progress (`[~]`, P0)

**Evidence:** printing §2 reproduced a dropped second export, permanent
“Building PDF…” after engine failure and a native print request with zero pages.

**Approach:** allow one job from preparation through handoff in `src/App.tsx`
and `src/lib/pdf/exportReport.ts`. Show its design and scope; block duplicate
submissions. Reject zero resolved pages before either handoff, keeping filters
editable. Announce actionable failures with retry, native print and dismissal.
Release the job on every exit; ignore late results.

**Verify:** delay the first export, change scope/design and attempt another.
Check real download contents, blocked engine, timeout, late completion, empty
output, cancellation and successful retry. Repeat cold Share/cancel/retry on iPad.

**Additional acceptance (image reliability + QA):** embedded PNG/JPEG/GIF and
SVG images export reliably (SVG rasterized at measured logical size, boxes
pinned, no stretched/missing image); decode, dimension/measure failures,
unsupported formats and maps produce actionable errors rather than silent
output. QA checks assert real downloaded PDF bytes/text, not just page-div
counts, and cover delayed/late jobs plus zero-page rejection.

**Completed desktop + emulation checks (2026-12-14):** final suite passed —
1,237 unit tests; 296 Playwright passed plus 1 unrelated flaky that passed on
retry; 16 skipped. Verified on desktop and emulated Chromium/WebKit: one
in-flight snapshot job + blocked overlap; busy design/scope/filename;
timeout/failed retry and real PDF downloads (bytes/pages/sheet size); zero-page
`empty` + page-overflow rejection with dialog draft recovery; late-result
ignoring; image/SVG reliability + missing-glyph guard; native print zero-page/
overflow checks; independent keyed day selections across preview/print/PDF;
shared geometry/margins/preview/ribbon checks.

**Remaining (only physical iPad):** run cold Share, cancel, reopen Share,
rejected-share fallback and timeout/retry on physical iPad; keep `[~]` P0
until those device steps pass.

**Relations:** `relates to` 384, 386, 393.

## 387. Schedule — keep call times and scene numbers readable on phones (`[ ]`, P1)

**Evidence:** product §1 saw “0… CALL”, missing scene numbers and obscured
notes at 390 × 844 in touch emulation.

**Approach:** reserve space for time and scene number before optional labels
in `ribbon/SortableRowDaybreak.tsx` and `SortableRibbon.tsx`; keep notes
reachable around floating controls.

**Verify manually:** at 320/390/430 CSS px and on iPhone, check full call times,
a three-digit scene with suffix, larger text and access to the last note.

**Relations:** `relates to` 391.

---

## 449. UI kit — hover actions in dropdowns, item selects and multi-selects (`[ ]`)

**Progress (2026-12-17):** Astra architecting report saved at [plans/ui-kit-dropdown-hover-actions-449.md](../plans/ui-kit-dropdown-hover-actions-449.md) (decision matrix, 3 wireframes, interaction contract, app-vs-kit boundaries, verification plan). **P0 app-only shipped:** Inspector Groups/Fringes (Line) and Sections/Groups (Version) now use a hover/focus-revealed neutral (i) lane beside the name (always visible on coarse pointers) opening the existing shared editors — replaces the old trailing pencil; quick-create/exclusion/contribution behavior unchanged. **Kit P1 built (not yet wired):** branch `feature/449-dropdown-hover-actions` in the new ui-kit worktree (`…/worktree/2bd0d6/449-dropdown-hover-actions`, commit `e627bf2`) adds opt-in `RecordEdit<T>` on `SearchMenu`/`PickerField`: lane outside the listbox, fine-hover/keyboard reveal + persistent coarse lanes, Alt+Enter/F2/Escape/Tab, synchronous suspension of blur/close/commit, focus restore, latest-label rebase by stable ID preserving live queries, coarse tap/ghost guard, playground fixture + tests, docs + dist. Kit lint 0; unit 237 passed; targeted Playwright green; full kit suite has a pre-existing `glide-native-cells.spec.ts:102` failure reproduced on base main. **Independent review round 1 (Astra Low, 2026-12-17):** report [plans/rm445-rm449-independent-review.md](../plans/rm445-rm449-independent-review.md) — verdict hold kit release/app wiring; Inspector gates sound. Kit follow-up commit `70d43fb` fixes duplicate-label query typing dropping a key, `skipComma` later-only duplicate cancel adding the first id, Alt+Enter fallthrough on no-editor rows, max hover vs explicit `disabledIds` lanes, expandable `SearchMenu` focus return, auto-appended custom `renderItem` slot, plus rejection fixtures; docs/cap 180/dist updated. App `BudgetHelp` scopes Inspector disable wording. Wiring gates: guard host suspend synchronously in `open()` and settle every exit incl. teardown; carry IDs through `EntityDropdown`/`glideEditor`; reconcile missing/renamed before name creation; strengthen coarse tests. **Kit released (owner approved 2026-12-17):** v0.2.30 `ce5a77a` (main+tag pushed to origin github:gabathanasiou/ui-kit; package is private so tag is the publish path). Fresh Astra round-2 verification then found residual issues ([plans/rm445-rm449-fixes-verification.md](../plans/rm445-rm449-fixes-verification.md)) — fixed in kit `8185c6a` and released as **v0.2.31** `0bb6f7a` (main+tag pushed): segment-wise multi-text reconciliation preserves duplicate IDs across typed comma/backspace/earlier edits; typed commits enforce max/disabledIds while preserving selected keys; explicit `item.disabled` is inert for Enter/select-all with `aria-disabled`; `skipComma` delimiter+pick keeps the later duplicate; tests/hygiene cap 184/docs/dist. Kit full suite 363 passed / 24 skipped / 2 failed (same pre-existing `glide-native-cells.spec.ts:102`). **App pin bumped to v0.2.31 (`e6754f59`)**; install resolves `0bb6f7a`; lint 0; unit 2442 passed. **Astra Budget Inspector UI/motion/Globals design review** at [plans/budget-inspector-ui-design.md](../plans/budget-inspector-ui-design.md) (promote Globals tab; fix currency/clear/zero correctness first; motion contract; phased delivery — not yet implemented). **Next (unblocked):** wire Budget sheet Fringes then Groups through `EntityDropdown`/`glideEditor`/`BudgetGrid`/`BudgetView` modal host + rename guard + corruption E2E (gates: synchronous host suspend through open()/teardown; stable IDs end-to-end; reconcile before name creation); extract `BudgetDefinitionEditor` + line-panel sibling edit; update adoption docs/Help. No universal dropdown action; never trash in a picker.

**Owner request (2026-12-16):** Assess the UI kit's dropdowns, item selects,
multi-selects and entity dropdowns for inline row action buttons. Example: in a
multi-select (e.g. the Budget Fringes picker), hovering a row reveals a button
that opens that item's edit modal — the same discoverable affordance used by
Glide cell actions. Have Astra review the primitives and real usage across the
app, decide where hover actions make sense (and where they would clutter or
fight selection/removal), suggest other valuable placements, and update the
design/primitive docs with the outcome. Keep resting rows clean; actions must
stay keyboard/touch reachable, must not trigger selection and must respect
read-only/locked gates.

**Relations:** follows 335/440/446; UI-kit primitives owned in the sibling kit repo.

---

## 451. Budget OT — implementation correctness and design pass (`[ ]`)

**Request (2026-12-17, owner):** Astra review and design the OT implementation
and UI in the Budget page at the same depth as the Budget Inspector review. Plan
saved at
[plans/budget-overtime-implementation-design.md](../plans/budget-overtime-implementation-design.md)
(static source/test review + desktop/narrow wireframes; no implementation
started). **Verdict:** coherent data flow, misleading financial presentation —
keep the shared Daily Report manager and assignment calculator; Library defines
defaults for future captures, Cost Report reads saved reports, nothing computes
an OT allowance for the budget sheet, and computed OT is never posted.

**Approach / files:** Fix financial semantics first — derive effective
thresholds/guarantee explanations from `src/lib/budget/assignmentPay.ts` for the
Library summary and profile/assignment previews (show guarantee, flag skipped
tiers, hourly blank guarantee, flat terms; no fictitious guarantee); OT memo
headline uses OT pay while total is labelled `Total pay incl. OT`
(`src/components/budget/ReportPayMemo.tsx`, `src/lib/budget/reportPayMemo.ts`);
pair personal agreement currency + FX edits until valid and require explicit
parity (`AgreementRateFields.tsx`, `AgreementEditor.tsx`,
`dailyReportCapturePay.ts`); include future agreements in Budget base-currency
switch impact and rebase verified rates atomically or block with review (never
rewrite old reports); add a shared settings reader/diagnostics in `payProfiles.ts`
to distinguish absent vs invalid defaults across Library, Daily Report and
capture; explain memo scope (all categories for the date range; sheet filters do
not apply), FX provenance and complete/partial/none states; reset memo drafts and
disclosures on hide/project switch; guard stale profile writes with
baseline/conflict handling; make version-lock scope consistent across Budget
Library and Daily Report; retain invalid edits and register drafts; size
Library rows/memo/profile manager by available width; defer memo model while
closed; replace legacy posting/policy copy in `src/components/help/BudgetHelp.tsx`,
`docs/DAILY-REPORT-PAY.md`, `docs/BUDGETING*.md`. Reuse the existing
`BudgetLibraryOvertimeSection` destination, shared `PayProfilesModal` /
`ProfileList` / `ProfileEditor` / `ProfileFields` / `ProfilePreview` /
`AssignmentTermsSummary`, kit v0.2.31 primitives and Inspector grammar — no new
tab, grid, calculator, model or editor; actual invoices stay in Expenses, never
post computed OT. Update Help and manuals with the shipped scope wording.

**Verify:** extend `assignmentPay.test.ts`, `payProfiles.test.ts`,
`dailyReportPay.test.ts`, `reportPayMemo.test.ts` and validator/currency tests
(exact tier±1 min boundaries, rounding across bands, guarantee spanning tiers,
hourly blank, flat, explicit zero, FX parity, before/after base switch, damaged
vs absent settings, stale writers, retired agreement survival, unchanged old
snapshots, missing-only/zero-only/covered-only groups, same-date distinct IDs,
closed-memo reopening resets). Extend `e2e/budget.spec.ts` for Cast isolation,
undo/reload, locked writes and draft-disclosure reset; assert Cost totals/ledger
and ordinary print output unchanged. Manual: keyboard/VoiceOver profile edit and
invalid-tier recovery, 320/390/768/1024 narrow + 200% zoom + themes/reduced
motion, draft→settings change→new draft→confirm→correct, viewer/offline/lock,
date cutoff/period/category filter/FX-missing/zero/unknown, CSV vs ordinary print
vs explicit Payroll & OT Review.

**Owner decisions:** (1) recommend project defaults remain editable for
authorized editors independent of version lock, labelled
`Project defaults · All versions`; (2) recommend block base switch when an
existing personal agreement cannot be reliably rebased (show affected names);
(3) recommend memo covers all categories for the date range with OT primary,
total pay secondary and draft money separately opt-in.

**Relations:** `relates to` 334 (Budget master), 450 (Budget Inspector design),
449 (kit `RecordEdit<T>` / Inspector lane).

---

## 452. iOS mobile keyboard and layout — Safari 27.3 viewport, picker zoom, safe areas (`[ ]`)

**Request (2026-12-17, owner):** Audit mobile keyboard handling and iPhone/iPad
layout against the Safari 27.3 release notes (`interactive-widget` viewport meta:
`resizes-visual` / `resizes-content` / `overlays-content`), fix entity-dropdown
page zoom + keyboard layout breakage, preserve the phone design (portrait few
tabs, landscape full app), intelligently avoid the Dynamic Island in portrait,
and decide whether shared framework/components are needed. Plan saved at
[plans/mobile-keyboard-ios-layout-plan.md](../plans/mobile-keyboard-ios-layout-plan.md)
(static audit + proposed contract; no implementation started). **Verdict:** fix
what gets focus first, then where the editor fits; keep default
`resizes-visual` in production and trial `resizes-content` separately — the
meta tag alone is not a one-line fix.

**Approach / files:** No new framework — kit owns geometry, app owns policy.
Extend kit `visualViewportBox`/`useDropdownPosition` with one shared frame
observer (`Frame`/`observeFrame`, rAF-coalesced, offset-aware, zoom>1 suspends
auto-reveal), app `useAppViewport` publishes `--vv-*`/`--usable-*` + usable
bounds; kit modal fit (`fit="visible-if-needed"`, scrollable body, reachable
footer, full overlay, single focus lock) and picker activation intent
(`touchOpen: browse | edit`: touch tap opens browse without autofocus, explicit
Search/Edit focuses synchronously; direct typing/keyboard activation edits).
Enforce `max(16px, 1rem)` editable text before touch focus across kit inputs,
SearchMenu/PickerField/morph slots and app raw controls (Sheet fields, Glide,
textareas, selects) while keeping compact closed triggers; never
`user-scalable=no`/`maximum-scale` or transform miniaturization. Preserve
`App.tsx` portrait slot/Schedule-first/two-tab chrome + landscape full app;
stabilize mode before keyboard trials so height-only resizes cannot flip
portrait/landscape or trigger navigation mid-edit (`device.ts` queries, boot
checks); keep phone `100lvh`/`--app-h` paint for now, give foreground bounded
usable space instead of mistaking keyboard for browser chrome; fix
`useKeyboardEnsureVisible` visual-scroll/offset/nested-scroller gaps, modal fit,
dropdown min bounds/stale async anchors, Glide overlay reveal/fit, partial
island/safe-area coverage (portrait one safe-top owner; landscape one-sided bleed
and both safe edges for critical controls; shared `edge-rail` max; portal-safe;
toasts/fixed feedback), pinch multi-touch in `useKeyboardDismissOnScroll`. Trial
`interactive-widget=resizes-content` via a separate static entry build with the
same single viewport tag (`main.tsx` appends only missing `viewport-fit=cover`;
no second tag, focus-time rewrite or UA gate), compare on release devices and
keep rollback to default. Correct stale `interactive-widget` guidance in
`.opencode/skills/apple-web-app/references/layout-and-touch.md` and
`ios-26-notes.md` plus `docs/UI-PRIMITIVES.md`/`docs/DESIGN-LANGUAGE.md` at
implementation.

**Verify:** device matrix — Dynamic Island / notch / SE-zero-inset iPhone
portrait + both landscapes; iPad full/Split View/resized windows; Safari 26.x
fallback vs shipping 27.3 tab + installed PWA; Chrome Android + desktop
regression; hardware keyboard/trackpad/floating keyboard; larger text, pinch/pan,
emoji/IME candidates. Exercise last-row fields, multi-select, nested edit,
Glide cell overlay, fast field transfer, rotation while editing, Done/Back/outside
dismissal; check no surprise zoom, lost draft, duplicate commit, stuck lock,
unreachable action, clipped caret or frame drift. Extend
`e2e/ipad-touch-scroll.spec.ts` mock (offsets, scroll-only pan, equal shrinking
heights, zoom), reuse `dropdown-positioning.spec.ts`, `iphone-touch.spec.ts`,
`ipad-modal-drag-menu.spec.ts`; map frame changes in `smartTestSelection.ts`;
check `docs/KNOWN-TEST-FAILURES.md` first.

**Owner choices:** (1) browse-first vs immediate typing for touch pickers;
(2) whether narrow iPad windows use compact navigation independent of phone
cover; (3) require release-device evidence before changing the production
viewport meta default.

**Relations:** `relates to` 270 (iPhone Capacitor shell), 387 (phone call-time
readability), 450 (Budget Inspector narrow/touch behavior); builds on completed
265/267/271/272/273 viewport work.

---

## 453. Schedule responsiveness — warning-list churn and interaction waits (`[ ]`)

**Request (2026-12-17, owner):** Final Astra assessment of why the Schedule page can
feel slow/sluggish, using the `IT'S A WONDERFUL LIFE.lemon` project from Downloads,
with recommendations only where worth the risk. Report:
[plans/schedule-performance-assessment.md](../plans/schedule-performance-assessment.md)
(copy tested from `/tmp`; original untouched). **Verdict:** sluggishness is real
in bursts — targeted optimization is worthwhile, a rewrite is not. Keep the
current stripboard; typing/scrolling measured cheap.

**Evidence:** production preview on Wonderful Life (146 scenes, 219 active rows /
206 strip rows, 31 daybreaks, 6 rules): description edit commit 85–106 ms with
rules vs 31–39 ms in a temporary rules-off control; returning to Schedule
184–223 ms Chromium / 393–451 ms WebKit; drag pickup 114–116 ms Chromium /
170–174 ms WebKit; typing 14–22 ms and scroll median 8.3 ms / p95 14.6 ms.
With rules active one description edit changed warning references on **118 of
206 rows** while zero warning text/data changed.

**Approach / files:** Phase 1 (small/medium, moderate risk) — add one shared
ordered warning-list equality helper to the row comparators in
`src/components/SortableRibbon.tsx` and `StripBlock.tsx` (reference fast path,
then compare every warning field including detail/cast/container/ordered
`sceneIds`), or retain equal lists at the producer; pick one seam, never skip
rule checks or stringify in render, keep real warning updates immediate. Also
(low risk) pass the Enter-focus row ID only to its own row in
`useScheduleKeyboard.ts`/`ScheduleTab.tsx`/`StripBlock.tsx` while keeping focus
in comparators. Only if still objectionable after profiling on the owner's
device: revisit Schedule mount cost (all 206 rows mounted; derive invariant
ribbon cell positions once per immutable design via `lib/mergeGroups.ts`,
keeping per-row values/colors/selection/font sizing and designer preview
parity — no cached rendered elements or hidden-tab subscriptions), or drag
pickup DOM churn (index-keyed 12-row groups replacing ~17 row nodes; keep stable
IDs, live drop targets/guards/ghosts and commit timing). Low/unproven leads —
repeated daybreak derivations, toolbar warning scan, presence/menu work — need
profiles first. **Do not:** canvas rewrite, workers, disable StrictMode, hide
warnings, alter undo/save timing, replace virtualization or bend memo/store
invariants (`UPDATE_ROW`, batch, per-row no `useProject()`).

**Verify:** controlled blur + genuine warning changes with zero
unchanged-warning row invalidations; typical preview blur <50 ms on this host;
≥20% median improvement on targeted gesture with no repeatable >10% p95
regression elsewhere; no missed drops/wrong dates/lost edits. Rerun
`e2e/digit-schedule.spec.ts`, `e2e/ribbon-text-size.spec.ts`, undo/redo/reload,
rule changes, daybreak moves, Boneyard, cross-chunk drag/cancel, selection and
popout focus; perf harness commands/acceptance in the report (≥20 warm samples,
median+p95, fresh contexts). Physical iPhone/iPad Safari, peer/Drive activity
and sustained memory remain unmeasured.

**Relations:** `relates to` 452 (iOS mobile layout/perf measurement), 387
(Schedule phone readability).

---

## 454. Scene Sheet — caret/edit integrity and draft safety (`[ ]`)

**Request (2026-12-17, owner):** Astra review of the Scene Sheet page and the
weird caret issue; owner likes the existing UI, so preserve its compact paired
header, sticky schedule cue, category cards, wrapped values, true Sheet #,
optional script pane and shared pickers/collision flows. Report:
[plans/scene-sheet-caret-review.md](../plans/scene-sheet-caret-review.md).
Confirmed in browser probes: wrapped pickers paint visible text and caret in
different boxes/line metrics; Pages selects the whole value on first click
(Chromium); Int/Ext lowercase middle typing jumps the caret to the end (both
engines); clearing Synopsis/Notes/Script Day/Scene # silently restores the
previous value; saving Notes creates unintended numbered breakdown elements.

**Approach / files:** Kit fixes separately (release/pin, never patch dist):
`PickerField` wrap editing should keep native visible text with the resting
face's insets/line-height/wrapping/sizing (or one shared content box); uppercase
`AutocompleteDropdown`/kit input preserves the literal draft until commit
(case-insensitive matching) or maps selection offsets through case conversion
after composition — no render-wide selection effect; roll back each
independently if chips/Glide/ribbon regress. App fixes: opt Pages into native
editing instead of select-all focus, preserve ribbon replacement defaults and
scope grid navigation to owner document/grid; fix `commitTextEdits` so explicit
empties persist for plain fields (keep number validation/collision policy, never
treat absence as clear); route Notes as plain text before entity handling and
use domain membership for Set; reconcile view/project indices by scene ID across
sorted rename/remount/popout/delete; register pending drafts with
`inFlightEdits`, drain once by original scene ID before replacement, respect
locks at commit and stage guarded linked-edit side effects until acceptance
(preserve Board IDs/naming/undo); add programmatic labels/focus-visible names
and keyboard-operable compact controls; provide textarea growth fallback/native
scrolling, share strict Sheet/Pages validation retaining rejected drafts, and
coordinate touch focus/zoom/IME with RM-452. No schema changes, new editor
surface, visual redesign or auto-deleting historical records.

**Verify:** extend `e2e/scene-sheet-cell-layout.spec.ts` (insertion/selection
after middle typing/paste, backward selection, second-line targeting with
visible coordinates; preserve first-open append vs second-click placement),
`e2e/scene-sheet-order.spec.ts` (remount, sorted rename, clear/undo, Notes
isolation), `e2e/new-cast-naming.spec.ts` (declined linked edits); unit-test
extracted offset/validation logic; composition events + real IME; iOS hover/
coarse tests and manual desktop + physical iPhone/iPad Safari 27.3 portrait/
landscape/popout checks (no focus zoom, clipped caret or lost draft); future
implementation runs lint + affected unit/browser then required gates.

**Owner input:** which field/gesture/device for the reported caret symptom
(first tap, second click or typing); whether keyboard-select-all remains
preferred for Pages; whether live uppercase is essential.

**Relations:** `relates to` 95 (wrapped entity cells), 449 (kit pickers),
452 (iOS keyboard/layout).

---

## 455. Script page + opening panels — mobile quick-tag selection and panel behavior (`[ ]`)

**Request (2026-12-17, owner):** Astra review of the Script page and its opening
panels; on mobile, highlighting text does not open the editor to quick-tag it.
Report: [plans/script-page-panels-review.md](../plans/script-page-panels-review.md).
**Top finding (confirmed gap):** both `ScriptView` and portable
`SceneScriptPane` bind selection detection only to `mouseup`/`keyup`; native
iOS selection can finish with neither event, so no category menu opens. Also
confirmed: pop-out readers use opener window/document and unscoped cleanup can
clear unrelated selections; element-boundary offsets can resolve wrong words;
selection restoration competes with focus/scroll; portable pane width/stale
targets; annotation keyboard/touch gaps; Cut/tag gesture overlap and touch-bar
capture; Update review captures modified/editing shortcuts; unclear Remove
scope and coarse hidden actions.

**Approach / files:** Phase 1 (shared `useScriptTagging`): give the hook the
mounted reader root + enabled state (`pageRef`/`bodyRef` for `ScriptView.tsx` and
`SceneScriptPane.tsx`), listen to that document's `selectionchange` coalescing
until stable, treat pointer/key release as hints only; use ownerDocument/
defaultView for selection/walkers/listeners/geometry and require both endpoints
in the visible non-Cut root; snapshot semantic target (scene/block/offsets/text/
revision) before focus, dedupe identical targets, let adjusted ranges replace,
ignore self-restoration, cancel timers on navigation/lock/Cut/unmount; fix
element-boundary offset resolution (count prefix text excluding scene labels or
reject unsupported boundaries); only clear session-owned ranges on explicit
dismissal — never globally on mount. Preserve per-scene `sceneSpans` identity,
deferred lowercase Find scan, `cv-chunk` perf and the one shared renderer/tag
model (no mobile fork). Phase 2: line-rect/multi-line chooser anchor without
double visual offsets (touch search without forced focus, kit visualViewport
already offset-aware), clamp/resize portable pane to host (narrow full-width
reading surface with Back to Sheet, preferred width kept; clear overlays/scroll
targets on hide/scene change/resize), annotation Enter/Space + visible focus +
touch-visible name/category context, Cut mode disables tag actions/hover/pending
selection and limits touch capture to a named grip with boundary navigation,
Update-review shortcuts ignore editable targets/modifiers/composition (show
“Esc: Keep” and visible Cancel), say “Remove from scene”, keep kit morph/
reduced-motion/popout portals/focus return.

**Verify:** unit/DOM tests for trimmed UTF-16 offsets, repeated words, exact
precedence, element boundaries/nested marks/labels/direction; extend
`e2e/script-retention.spec.ts` with a touch-context case with **no mouseup**
(collapsed release → delayed range → handle extension → correct words/scene/
single write in full Script + portrait Sheet; no writes on scroll/dismissal/
stale scene/lock/Cut); keep desktop selection-through-search/cast Save-Cancel;
child-document popout isolation; annotation tap/keyboard; pane reopen; Cut on
tagged text; modified shortcuts. Manual: iPhone/iPad Safari 27.3 (both
orientations, bars/handles/keyboard/rotation, Glide pane, suggestion/retag/
Remove from scene/named cast Cancel/cut bar/undo), desktop keyboard/popouts/
nested Escape/reduced motion.

**Owner choices:** default to automatic categories after stable selection, or
persistent “Tag selection” action if native controls conflict; keep portrait
navigation unchanged with full-width Sheet reader unless full Script in portrait
is explicitly wanted; confirm Escape still keeps-and-advances in Update review.

**Relations:** builds on completed 132/136 (portable pane, script tagging
overhaul); `relates to` 452 (iOS keyboard/layout), 449 (kit picker polish).

## 456. Multiplayer — deterministic replay, simultaneous edits and honest undo (`[ ]`, P0)

Fix the reproduced 55 vs 30 minute divergence and conflicting optimistic echoes.
[Architecture §456](../plans/multiplayer-architecture.md) · [assessment H1/H3/M5/M6](../plans/multiplayer-assessment.md).
Prepare stable actions before dispatch; order acknowledged state plus pending intents in
`roomClient.ts`; validate worker compatibility, atomic redo and legacy checkpoints.
**Verify:** add→duration, simultaneous updates, blocked history and restart agree by ID
and value on actor, peer and late joiner. Reject incompatible builds before editing.

**Relations:** builds on 229/242; coordinates with 458/459; verified by 461.

## 457. Multiplayer — enforce live access changes and trustworthy roles (`[ ]`, P0)

[Architecture §457](../plans/multiplayer-architecture.md) (H2/H6/H7/M1). Restrict profile
grants, repair guest identity, invalidate room leases on membership changes, verify
presence hints and gate unknown roles, Shared cards and mutation results.
**Verify:** isolated SQL plus open sockets through promotion, downgrade, revoke,
missed notification, deletion and hibernation. Record maximum stale read/write window.

**Relations:** builds on 229/254; required by 460; verified by 461.

## 458. Multiplayer — protect queued and unacknowledged edits (`[ ]`, P0)

[Architecture §458](../plans/multiplayer-architecture.md) (H5/L2). Guard exits and stop
overflow first. Add scoped durable outbox, worker receipts, atomic batches, reconnect
reconciliation and accessible unsynced/recovery status in `SaveIndicator`.
**Verify:** disconnect before/after commit, competing initializers, storage full,
tab takeover, reload and account change. Exactly once or explicit recoverable failure.

**Relations:** follows 239; durable path depends on 456/457 and 459 bootstrap; verified by 461.

## 459. Multiplayer — current exports, duplication, recovery and safe Reload (`[ ]`, P0)

[Architecture §459](../plans/multiplayer-architecture.md) (H4/M2). Guard stale copies
now. Route `ProjectManager` and provider reads through authorized room head; fence
SQL writers, bootstrap once, checkpoint by generation and protect drafts through reload.
**Verify:** non-current export, duplicate, viewer-first open and restored copy match
accepted content; typing during SQL Reload cancels replacement.

**Relations:** depends on 456/457 for room reads; builds on 383; coordinates with 279/458.

## 460. Sharing — link grants, guest conversion and atomic revocation (`[ ]`, P1)

[Architecture §460](../plans/multiplayer-architecture.md) (M3/M4). Separate explicit
and link access; make Stop Sharing transactional; unify verified project/team invite
claims. Confirm expiry and recipient consent policy before changing existing grants.
**Verify:** redeem vs revoke race, expired/converted guest, signed-in viewer,
invited editor, cancelled invite, failed transaction and team-only removal.

**Relations:** depends on 457; follows 254/284; mail transport stays with 280.

## 461. Multiplayer — multi-client release checks and follow reliability (`[ ]`, P0 checks / P2 polish)

[Architecture §461](../plans/multiplayer-architecture.md). Start disposable multi-client
fixtures alongside 456/457. Extend `workers/rooms/test`, SQL and smart selection;
record compatibility, recovery and revocation evidence. Reproduce L1/L2 before tuning.
**Verify:** run the [assessment matrix](../plans/multiplayer-assessment.md) including
two windows per leader, popouts, keyboard, iPad sleep, pen and stale drag cleanup.

**Relations:** verifies 456–460; builds on 232/234–236/240–244; relates to 286/287.

---

## 462. UI-kit dropdowns — latest genuine input memory and no hover/edge auto-scroll (`[ ]`)

**Visual acceptance:** Linked To → Props must remain readable under the top
overflow cue. Replace the overlapping 22px fade/chevron in kit `src/styles/tokens.css`
with a subtle inset edge shadow. Verify clipped first and last rows, label, icon
and check in both themes, independently of the scroll diagnosis.

**Request (2026-12-18, owner):** Dropdowns should remember the last input: after
navigating with the keyboard, a stationary mouse must not steal the highlight
when content/page/scroll changes move rows under the cursor; and hovering near a
menu edge should never start runaway scrolling. Assessment:
[plans/dropdown-input-modality-assessment.md](../plans/dropdown-input-modality-assessment.md)
(read-only static trace; no fix yet). **Verdict:** missing kit behavior — the
dropdown tracks the last event, not the last input; a small kit-only change is
recommended. The second report treats “hover alone must never scroll, even with
genuine mouse movement” as a separate acceptance criterion (no continuous
edge-scroll loop confirmed; trace the actual scroll writer first).

**Approach / files:** In `@gabriel/ui-kit` v0.2.31 (`src/DropdownMenu.tsx`,
`DropdownItem.tsx`, `DropdownSubmenu.tsx`, `ContextMenu.tsx`, plus independent
`SearchMenu.tsx`/`PickerField.tsx` row highlight), add one shared movement guard:
mouse hover claims highlight only on `pointermove` with an actual `clientX/Y`
delta from the previous sample for that pointer in the same owner document —
reject identical coordinates and browser-generated moves (don’t rely on
`isTrusted`, `movementX/Y` alone, timers or animation completion). Keep previous
coordinates in refs/WeakMap across moves outside rows and pointerdown; a passive
capture listener can cache the decision before rows consume it; share across
portals/panes, isolate popout documents, clean up listeners, seed from open when
available with a careful first-move fallback. Keyboard writes always win
immediately; carry the coordinate baseline through keyboard reveal/leave/pane
swaps, never carry the old row across close/reopen; opening under a parked
cursor preserves the initial index or none; keep pointer-only leave clearing;
switch highlight source even on the same index after keyboard; skip duplicate
pointer writes to the same row. Preserve deliberate presses, disabled checks,
pen/touch tap handling, drag cancellation, CSS hover, single-highlight/key-lock,
ARIA active descendant, keyboard reveal, reduced motion/morphs, and open-reveal
cancellation; audit `RichTextSuggestionPopup` if the shared pointer setter
signature changes. **Edge scrolling:** trace real scroller `scrollTop`, panel
rect, page scroll, wheel deltas, focus and reveal calls; check app `@radix-ui/react-menu`
focus calls (rows use `preventScroll`, content focus on leave may not) and
SearchMenu’s separate expand/open reveals; fix the observed scroll writer —
never clamp scrolling or add a dead zone over selectable edge rows. Update kit
`docs/CONTROLS.md` and app `docs/DESIGN-LANGUAGE.md`/`docs/UI-PRIMITIVES.md`
with “latest genuine input” at bump time; release/pin kit normally.

**Verify:** extend kit `playground/specs/dropdown-highlight.spec.ts`,
submenu/context-menu specs and `searchable-dropdown.spec.ts`: park a real mouse
on a middle row, arrow until keyboard reveal scrolls, scroll list/page without
moving the pointer, prove `elementFromPoint` now hits another row, assert
exactly one expected lit row and Enter activates it; include a deterministic
same-coordinate pointerover/move replay; then 1–2px real movement within the
parked row wins without scrolling, and keyboard wins again; verify leave,
re-entry, reopen, disabled/key-lock and clipped-edge cases. Exercise
ArrowRight/Left and Back in the submenu demo, ContextMenu reopen/long list,
SearchMenu query/group reflow + PickerField active descendant/Enter. Edge-scroll
regression: start mid-list, move 1–4px inside **both** edges with no wheel/press,
hold through animation sampling every frame and slight movement along the edge;
assert no drift throughout including after arrow reveal and after wheel settles;
repeat on inner search scrollers/PickerField; confirm wheel, touch scroll and
arrows still work. Run Chromium/WebKit, motion on/off, iPad tap/drag/Back/pen
(no ghost selection/second highlight), and on kit adoption smoke app Ribbon
Layout (`e2e/overlay-morph.spec.ts`) and budget PO (`e2e/budget.spec.ts`); reuse
existing specs, no new smart-test mapping for a kit-only fix.

**Relations:** builds on completed 187 (single-highlight scroll guard);
`relates to` 449 (hover actions), 452 (iOS keyboard/touch layout), 455
(SearchMenu/PickerField surfaces).

## 475. Glide framework — fork, reusable kit APIs and Lemon adoption (`[ ]`, big)

**Owner scope (2026-12-18):** independent project. Read [architecture and rollout](../plans/glide-architecture.md)
and [editing and data APIs](../plans/glide-editing.md). Fork owns grid mechanics,
kit owns optional interactions, Lemon owns meaning. Promote only the reusable
parts named in this track; no blanket migration of app components.

| Workstream | Implementation owners |
| --- | --- |
| Selection correctness and visual polish | 463 navigation/inert cells · 464 deselection, memory and focus ring |
| Layout and interaction | 465 measured DOM details · 472 pinning/drag · 473 peek, annotations and focus mode |
| Editing | 466 transactions · 467 draft UX · 476 inline calculator · 477 dates, clocks and durations · 470 series fill and paste review |
| Data APIs | 468 headless statistics · 469 formula tools · 471 ghost values · 474 comparison and errors |

**Delivery:** start with 463/464. Ship each slice independently against its own
acceptance cases. For kit extraction require a generic example and a migrated
consumer. Close this umbrella after adopted slices, cross-grid compatibility,
performance checks and fork/kit/app documentation are reconciled; explicitly
record any deferred scope. Keep the child IDs stable as they archive.

**Relations:** owns 463–474 and 476–477. Budget 334 is a reference consumer. Dropdown fixes
462 ship independently. No dependency on or approval of RM-56.

## 464. Glide — outside deselection, selection memory and rounded focus (`[ ]`)

Follow [464](../plans/glide-architecture.md) in InlineGlideTable and fork rings.
Clear on outside click, preserve owned portals and view restoration, follow shell
corners. Verify Units → %, switch grids, return to tab and drag out.
**Relations:** extends 400/402; coordinate restored targets with 463.

## 465. Glide fork — expandable React detail panels and measured row heights (`[ ]`)

Implement [465](../plans/glide-architecture.md) in fork geometry and DOM layer.
Match Element Breakdown's Uncle Billy detail without synthetic data records.
Verify wrapping, multiple expansions, scroll anchoring, keyboard and paste indices.
**Relations:** complements 327; foundation for 472–474.

## 466. Kit — shared edit transactions and validation lifecycle (`[ ]`)

Extract [466](../plans/glide-editing.md) from InlineGlideTable and Budget validation.
Keep ordinary blur commits; explicit sessions support local previews and discard.
Verify stale edits, locked rows, rejected batches and one undo.
**Relations:** part of 475; builds on 396/416; feeds 467, 469, 470 and 474.

**Progress (2026-12-18):** kit `v0.2.32`–`v0.2.41` ships `planEditOperation`/`commitEditOperation` + headless `createEditSession` (stable keys, protected vs invalid targets, dirty keys, one commit, refresh/cancel/conflict states); v0.2.41 hardens confirm to require a fresh snapshot and fail closed (`unavailable`) so a stale conflict can never be bypassed. Playground pure Vitest coverage; app adoption remains open.

## 467. Glide — redesign draft rows and promote pending creation (`[ ]`)

Adopt [467](../plans/glide-editing.md) in Budget Library Fringes and Currencies.
Tinted dashed band, placeholders, inline ✓/× and errors, stable insertion and
optional multiple drafts. Verify zero vs blank, keyboard, discard and no early writes.
**Relations:** depends on 466; extends 334 under 475.

## 468. Kit — headless selection statistics API and optional summary bar (`[ ]`)

Build [468](../plans/glide-editing.md) over kit gridModel. Provide custom reducers,
formatting and copyable results. Prove Budget money and a non-money consumer;
check mixed units, large selections, cancellation and duplicate spans.
**Relations:** part of 475; reuse 463 eligibility and 464 ownership conventions.

## 469. Kit — promote Budget formula editing and reference cues (`[ ]`)

Follow [469](../plans/glide-editing.md) from FormulaField, FormulaBookModal and
relativeExpression. Preserve Lemon's evaluator and financial rules. Verify a
generic fixture plus Budget relative edits, references, precision and error parity.
**Relations:** depends on 476; extends 419/427/430/437/438; chip UI stays in 433.

## 470. Glide — intelligent series fill and paste preview (`[ ]`)

Extend kit fill/paste plans per [470](../plans/glide-editing.md). Offer repeat
or series and review before applying. Verify reverse dates, padded codes,
protected cells, stale preview, cancellation and atomic undo.
**Relations:** depends on 466; formula translation uses 469; date series use 477; respects 463.

## 471. Kit — ghost values for Call Times and Budget (`[ ]`)

Build [471](../plans/glide-editing.md) using computeElementCallChain then
budgetQtyState. Explain computed, relative and explicit values; reset via host.
Verify Arrival through On Set, midnight, pins, overrides and Budget Clear.
**Relations:** extends 99/421/442 under 475; separate from label audit 174.

## 472. Glide — sticky ancestors, pinned rows and spring-loaded drag expansion (`[~]`)

Use [472](../plans/glide-architecture.md) for Budget hierarchy and totals.
Verify pinned offsets, Cast auto-expansion only on valid drag, cancellation,
keyboard alternative and no duplicated data.
**Owner request (2026-12-18):** Budget sheet category + account header rows
should stay sticky with logical hierarchy rules while scrolling (owner screenshot
1400 Cast; pinned under column headers, pushed out by next sibling, cap stack on
short screens). `plans/glide-architecture.md` §472 is the starting design.
**Progress (2026-12-18):** sticky category/account ancestors shipped in kit
v0.2.36 (fork patch 15 `getStickyRowAncestors` / pinned band paint + hit-testing
+ scroll-reveal clearance, generic playground `glide-sticky-card`) and Budget
adoption (`stickyBudgetRowAncestors` in `src/lib/budget/gridRows.ts`,
`BudgetGrid`/`InlineGlideTable` wiring, unit + `e2e/budget.spec.ts` coverage).
Next sibling replaces the stack at the viewport edge; v0.2.37 critic hardening
refreshes same-count filters, maps pointer/keyboard/imperative bounds to the
pinned band, keeps horizontal reveal, mirrors focus/range outlines + edge bump,
repaints pinned damage, and round-trips view anchors without changing the pinned
stack. v0.2.42 ships smooth sibling push-out (`getStickyRowPush` /
`stickyRowPush` + `stickyBudgetRowPush`: clamped pinned bottoms, lower rows clip
under earlier ones, visible-slice hit testing reveals the arriving body header;
desktop + iPad playground and `e2e/budget.spec.ts`). v0.2.43 fixes clipped-pin
external bounds: keyboard/imperative `getBounds` use the visible slice, fully
hidden pins fall back to their body row instead of overlapping a header, pointer
renderers keep full-row local coordinates, and horizontal reveal still scrolls
(partial/fully clipped rows covered in the kit sticky spec and app). Remaining with concrete
blockers (detail in `plans/glide-architecture.md` §472): arbitrary pinned
rows/totals need a body-excluding row projection and have no current Glide
totals-row consumer (Budget totals render in `BudgetScopeFooter`); spring-loaded
drag expansion needs a host tree-drag contract (stable parent keys, compatible
targets, transient expansion/cancel state) plus fork row-drag hover/dwell APIs,
and no Lemon Glide grid enables `isDraggable`/`onRowMoved` today.
**Relations:** depends on 465; extends 334; distinct from hover scrolling in 462.

## 473. Glide — cell peek, row focus mode and shared annotations (`[ ]`)

Implement [473](../plans/glide-architecture.md) with kit overlays and glyph lanes.
Check Space release, touch access, editor precedence, error visibility and
focus restoration through virtual scrolling.
**Relations:** depends on 464/465; extends 416/428; flash timing remains in 444.

## 474. Glide — inline version comparison and expandable validation errors (`[ ]`)

Apply [474](../plans/glide-editing.md) to Budget's comparison model and batch
diagnostics. Verify missing vs zero, single-value copy, error navigation,
correction and one commit.
**Relations:** depends on 465/466/469; extends 334; coordinate aggregates with 468.

## 476. Glide — standalone inline calculator and per-cell relative maths (`[ ]`)

Promote Budget's direct numeric editor path per [476](../plans/glide-editing.md)
from glideEditor, relativeExpression and InlineGlideTable. Typing `500/2+500`
without `=` stores 750. Verify preview/paste parity, `CELL`/`ME` snapshots,
relative range edits, division by zero and one undo without requiring Formula Book.
**Relations:** part of 475; uses 466; supplies 469. Budget 334 retains money rules.

## 477. Kit — date arithmetic, clock and duration entry and formatting (`[ ]`)

Implement [477](../plans/glide-editing.md) for standalone fields and Glide.
Reuse datePickerModel and Lemon time helpers. Support typed Math: `=` then `+`
then `2h 5m` moves 08:00 to 10:05 in one edit. Separate calendar shifts, elapsed
minutes and live Call Times offsets. Verify locale formatting, leap days, DST,
overnight carry, duration totals over 24h, linked stages and bulk undo.
**Relations:** part of 475; reuses 476 interaction; integrates with 468/470/471
and existing 99. Call-stage policy stays in Lemon.

## 483. UI kit — searchable playground and preserved regression catalogue (`[ ]`)

**Astra plan:** [Playground redesign](../plans/ui-kit-playground-redesign.md).
**Start only after Big Goal Flow Work fully finishes.** Fresh DeepSeek Goal Flow
session, isolated kit worktree. Reuse one example registry for a focused browser
and `/#regression`. Keep old deep links, accessible names and test coverage.
Verify before/after spec inventory, desktop and WebKit/iPad suites, keyboard
search, history, theme changes, narrow layouts and real Glide/editor interactions.
**Relations:** coordinates with 447, 469, 475 and 480. Playground only; no kit release.

## 490. Violet — shared project edit safeguards (`[ ]`)

Shared edits remain disabled in Violet (`editGate` in `src/lib/violet/session.ts`) and are refused before preview and on confirmation. Enable [shared edits](../plans/violet.md) per capability only when permission, live state and acknowledgement can be checked end to end. Preserve read-only fallback.
Verify two clients, role revocation, peer changes during preview, reconnect, rejected writes and undo ownership. Never retry an uncertain edit automatically.
**Relations:** depends on 488; blocked by 456, 457 and 458. Include 489 when enabled.

## 494. Violet — structured replies and card actions (`[ ]`)

Follow the [reply contract](../plans/violet-workflows.md#reply-contract-494) in `src/lib/violet/`. Compose text, typed blocks, sources, completeness and scoped actions from the same facts. Pilot shoot days → dated brief → crew, calculation and local change review. Preserve plain-text transcripts.
Verify all 30 seeded days are reachable by paging; test zero/one/many, selected-choice history, stale cards, expired controls and clarification during preview.
**Relations:** depends on 485–489; presents 491, 492 and 509. Shared edits remain blocked by 490.

## 495. Violet — portrait, animated answers and working panel (`[ ]`)

Apply [experience and answer motion](../plans/violet-workflows.md#experience) to `VioletModal` and the header. Original SVG portrait, subtle violet focus and halo, concise answers, contextual starters, accessible cards and reachable composer. Start with the kit modal; add a minimisable desktop panel after testing background selection and focus.
Verify headline first, sentence/row reveals under 400 ms, instant skip, no replay or duplicate announcements, full warnings before actions, touch, keyboard, both themes and reduced motion.
**Relations:** depends on 494; coordinates with 452, 497 and 503.

## 496. Violet — compact Glide results and editable drafts (`[ ]`)

Use [Glide in cards](../plans/violet-workflows.md#glide-in-cards-496) for multi-field work. Pilot a read-only shoot-day table and editable proposal inputs using shared cells. One active `InlineGlideTable`, semantic fallback, stable row keys and field validation. Rebuild review after every edit.
Verify paste, fill, clear, blur, Escape, touch keypad and stale-row rejection; no project or undo changes before confirmation, no clipboard leakage to a background grid.
**Relations:** depends on 494–495; reuse 155, 361 and coordinate with 466.

## 497. Violet — scoped conversation and active selection (`[ ]`)

Extend `VioletSession` with [recent subjects and result references](../plans/violet-workflows.md#conversation-and-query-model-497502). Read selected scenes, day and budget line from their owning views. Resolve “this”, “those”, “just cast” and “what about Mary?”; clarify ambiguity.
Verify duplicate names, selection changes, expired choices, midnight, project/version/access changes and close. No persisted history or inferred write on ambiguity.
**Relations:** depends on 485 and 494; supplies 498 and 503.

## 498. Violet — composable project queries (`[ ]`)

Build the [bounded query model](../plans/violet-workflows.md#conversation-and-query-model-497502) from typed subjects, relationships, filters, exclusions, missing fields, grouping, comparisons, rankings and pagination. Start with scenes, cast and dated appearances. Derive examples from enabled capabilities.
Verify “Which exterior night scenes with George have no location?”, unsupported modifiers, duplicates, empty sets, hidden fields, bounded work and large-project performance.
**Relations:** depends on 484, 494 and 497. Reuse 415 for Help fallback only.

## 499. Violet — cast, scene, location and linked-element questions (`[ ]`)

Extend 498 using `elements`, `links`, `elementLinks` and `dayViewModel`. Show actors in a scene/day, shared appearances, sets, location revisits, department associations and incoming/outgoing links. Explain propagation and show a read-only removal impact where provable.
Verify Board IDs versus names, crew associations, cyclic and dangling links, unplaced scenes, holds, duplicate scene numbers and unknown historical causes.
**Relations:** depends on 498; reuse 44, 308, 306 and 412.

## 500. Violet — calls, crew and schedule explanations (`[ ]`)

Trace `computeElementCallChain`, crew calls, day metadata and rules into timeline cards. Answer earliest calls, overrides, precalls, workload, gaps, longest days, company moves and turnarounds when the required inputs exist.
Verify pinned Day 1, overnight work, no-call slots, missing durations, non-shoot dates and distinct calendar versions against Day Manager. Separate scheduled and actual hours.
**Relations:** depends on 498–499; extends 491 and reuses 99.

## 501. Violet — comparable rates, costs and formula dependencies (`[ ]`)

Join permitted booking terms to dated appearances. Rank comparable rates, identify missing terms and explain budget dependencies, stale quantities and formula errors using the current budget and cost models. Show units, basis and excluded records.
Verify “Who works Friday above £500/day?”, mixed currencies/periods, unknown rates, redacted fields, captured terms, incomplete totals and zero versus unknown. No automatic pay posting.
**Relations:** depends on 509 and 499; reuse 334 and 361.

## 502. Violet — comparisons and production health checks (`[ ]`)

Compare days, schedule versions and budget versions using stable keys and explicit bases. Add on-demand checklists for tomorrow, breakdown completeness, broken links, crew calls, conflicts and budget issues. Include checked, missing and skipped evidence with review links.
Verify unmatched rows, calendar changes, no shoot, partial evidence and no false “ready” claim. Test read-only operation with zero dispatches.
**Relations:** depends on 499–501; coordinates with 474. No background jobs.

## 503. Violet — open, select, highlight and filter results (`[ ]`)

Introduce the [action levels](../plans/violet-workflows.md#actions-and-scenarios-503508) and capability registry. Turn results into allowlisted `go` destinations, temporary filters and scoped selections. Pilot “select those scenes” and “open that day”. Provide Clear and report hidden matches.
Verify exact selected keys after tab mount, pop-outs, mixed containers, stale membership and in-flight edits. No project writes or implicit version switches.
**Relations:** depends on 487, 497 and 498; reuse 176.

## 504. Violet — reviewed scheduling and Day Manager actions (`[ ]`)

Extend `plans.ts` one local operation at a time. Start with selected scene moves; cover day swaps, breaks, notes, durations, calls, crew copying, location and announcement drafts. Route schedule shifts, day types and other unsupported writes to their owning editor.
Verify before/after dates, calls, conflicts, held rows, locks, linked effects, stale plans, one undo and live read-back. Multi-record writes require atomicity.
**Relations:** depends on 488–489, 496, 500 and 503; shared writes blocked by 490.

## 505. Violet — breakdown, booking, links, rules and cleanup drafts (`[ ]`)

Prepare editable forms for cast/crew creation, booking terms, role assignments, scene elements, links and availability rules. Start with a crew role draft and a linked-element review. Offer duplicate and unused-element checks. Existing workflows own destructive merges and removals.
Verify no creation during drafting, duplicate identities, propagation warnings, unavailable fields, validation, cancellation and exact target handoff. Enable local writes only with individual guards and verification.
**Relations:** depends on 496, 499, 501 and 503; reuse 308 and 330. Preserve 490.

## 506. Violet — budget formulas, call sheets and report drafts (`[ ]`)

Prepare a schedule-linked quantity and rate with evaluated working, then a day call sheet checklist and a department report draft using the existing formula engine, report registry and designer. Offer budget line, expense, version and export handoffs only where supported.
Verify `SHOOT_DAYS + 2` at £500/day, missing dependencies, locked versions, correct report scope and no mutation on preview. Leave approval, payment, publishing, export and sending in dedicated workflows.
**Relations:** depends on 496, 501–503; reuse 212, 334 and 509. Preserve 490.

## 507. Violet — isolated what-if simulations (`[ ]`)

Extend the [move preview](../plans/violet-workflows.md#actions-and-scenarios-503508) into a read-only scenario. Compare both days, cast, calls, wraps and warnings. Add call-time and budget-global scenarios only with canonical recalculation. Label missing effects. Review creates a fresh live proposal.
Verify no changes to project, versions, history, persistence or presence; compare predictions to the same operation on a disposable fixture. Test stale source data.
**Relations:** depends on 489, 500–502 and 504. Simulation grants no additional edit rights.

## 508. Violet — reviewed duplicate-schedule workflow (`[ ]`)

Pilot one bounded plan: duplicate a schedule, move the resolved scenes on the copy, then check conflicts. Show all steps and effects before confirmation. Require one atomic local publication or proven rollback; otherwise keep the workflow simulation-only.
Inject failure at every step. Verify unchanged original, no orphan version, no partial effects, stale/duplicate confirmation rejection, one undo and verified read-back. No general command chains.
**Relations:** depends on 503–504 and 507; shared execution blocked by 490.

