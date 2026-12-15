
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

## 330. Element Manager — add kit Glide alongside the existing table (`[ ]`)

**Read [the design decisions](BUDGET-GLIDE-DECISIONS.md#managers-and-breakdown) first.** One manager workspace, switchable tables.
Keep the current editable table available; add Glide as a peer view, not a
destructive replacement. Share category/search, actions, validation and
selection by element identity. Remember the user's view; finish pending edits
before switching, keep a pending merge intact. Retain quick entry and whole-table
copy. Do not build a third manager or require the experimental DOM grid.

**Request** (user 2026-10-29): the Element Manager pages should use the new
kit Glide fork for their cells, like the other grids.

**Why:** Element Manager is the last hand-built `<table>` of inputs — Board ID
+ lock, wrapping Name textarea, cast Details, computed day stats, View/Delete,
sticky columns, footer Add, DOM row flash. The Crew/Locations Glide and every
Day Manager grid already run the kit's vendored Glide fork + painted
`glide-controls` cells (329); the manager should share that engine (selection,
copy/paste/fill, phantom add row) instead of a second table recipe. The page is
also 1003 lines — split it while moving.

**Work:**
- Drive the shared full-height shell (`src/lib/glideShell.tsx` + new
  `src/lib/elementGlideConfig.tsx`) — NOT `InlineGlideTable` (content-height, no
  page scroll; the manager holds hundreds of rows) and NOT a fourth DataEditor
  wrapper.
- Columns: Board ID (+ lock), Name, cast Details (per-user pref), Occ,
  Start/Finish, Total Days, per-day-type counts, View, Delete. Computed columns
  read-only; every text column plain Glide text cells.
- Keep `useRowBuffer` as the write engine: `onCellEdited` feeds the buffer, so
  the per-category diff, `MergeRowsModal` confirmation, Board-ID duplicate
  rejection (revert + red cell) and Auto-ID/`lockedElementIds` are unchanged.
  Sorting drives the row list.
- Painted controls: View/Delete via `kitGlyphCell`; Add = the trailing phantom
  row on Board ID (`onRowAppended` appends blank and opens the editor); the
  Board ID lock is ONE new glyph kind/lane in `glide-controls` (no fork patch).
- Keep the `SidebarNav`, category modals and search entry DOM; a search jump
  scrolls the grid and flashes the row via a theme override. Register the grid
  peer-selection scope (234); presence row anchoring rides the grid probe.
- Split `ElementManager.tsx`: composition root + grid config + sidebar/actions.
  Default to ID, Name, scenes, work days, first/last and reachable View; offer
  full day statistics, booking Details and All via 402. Respect category-specific
  fields, multiline names, category counts, empty states and long names.

**Verify:** `npm run lint`; unit lane; the seven specs that enter the manager
(`element-manager-merge`, `element-manager-day-columns`, `element-events`,
`cast-single-source`, `crew-links`, `linked-elements`, `overlay-morph`) retained
for the original view; extend existing coverage for silent data risks through
Glide and view switches. Manual Safari/iPad pass over cast with
Details open, a custom category, a merge confirmation, a duplicate Board ID and
Auto-ID.

**Docs:** `docs/GLIDE-BREAKDOWN.md` (manager grid), `docs/DESIGN-LANGUAGE.md`
§manager tables, `AGENTS.md` one-line pointer.

**Relations:** `depends on` 329 (fork + `glide-controls`), 403, 404; `relates to` 326
(painted cell kinds), 257 (Board IDs), 157 (cast Details), 250 (commit-on-blur),
234 (peer selection), 307 (custom properties); 327 remains an independent experiment.

## 334. Budgeting & cost tracking — master plan (big)

**2026-12-14 audit follow-up:** read [the design decisions](BUDGET-GLIDE-DECISIONS.md) and the execution plan below.
396–398 fix incorrect values first; 406–411 own the Budget UX changes. Keep
the existing engines and shipped features. These are open follow-ups, not
reopenings of the original delivery items.

**Plan: `docs/BUDGETING.md` (model/engine/store/phases) + `docs/BUDGETING-SURFACES.md` (UI/Day Manager/reports) + `docs/BUDGETING-PHASES.md` (AI work packages) + `docs/BUDGETING-RESEARCH.md` (market evidence). Read them first.** Asked 2026-10-30 (user): a Budget tab, Day Manager expenses, crew + cast overtime (global/day/dept/person), budget attributes in the Reports Designer, UI-kit only, Glide tables. **No AI in the app** (user decision) — the debug bridge/MCP is the external-agent seam.

**Shape:** fixed 3 levels (Category → Account → Line), integer-cent money, one engine for Budget/Cost Report/reports, editable Glide grid + DOM report tables. The differentiator is the schedule loop: stripboard/DOOD/crew roster → live-linked quantities; Day Manager → actuals/OT; Reports Designer → branded prints. Blank/manual budgets are first-class; schedule links are live with no sync button (pin per line; locking a version freezes linked quantities).

**Phases (each a complete vertical slice; detailed AI work packages in `docs/BUDGETING-PHASES.md`):**
- **1 — Budget authoring, versions & reports:** model/shared chart/library, versions (picker/trash/active/lock, shared chart + per-version lines), tab/nav, Glide grid, templates, fringes/globals/groups/units/markups, live schedule links (no sync), blank/from-schedule creation, per-line currency + fx/base totals, `budgetTable` + budget fields/collections, Top Sheet/Account Detail/Budget Health prints, CSV/JSON.
- **2 — Cost tracking — LANDED (2026-10-30):** expenses/POs, Cost Report view, Day Manager Expenses card/modal, actuals/committed/ETC/EFC/variance, cost report print, expense fields/CSV.
- **3 — Overtime:** crew + cast rates/guarantee, project/day/dept/person overrides, Crew card modal (Day/Departments/Crew/Cast), hours/cost, post-to-expenses, OT report fields, version lock. **UI placement and posting superseded by 361** — OT is a Crew-card lens and a computed cost, never an expense (no 6th/7th multiplier).
- **4 — Advanced (separate branches):** **version compare + Original/Variance
  — LANDED (2026-10-30):** `budgetTable` `comparison` mode reads two block-named
  versions through `ctx.budgetForVersion`, Original/Budget/Variance/Var % columns,
  read-only, transient comparison print. Remaining: cashflow, incentives/credits,
  currency report, AICP, episodic, approvals/petty-cash depth, MMB import/export.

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
`buildComparisonReport` + the Budget/Compare-to picks and comparison print
(`334` stays open for the remaining packages). PO authoring is action/bridge-only;
numeric cast rates are data/bridge-editable.

**Non-negotiables:** money in cents; one read model (`computeBudget`/`computeCostReport`); explicit store actions in `ACTION_TYPES`; bulk ops in one batch; no per-row `useProject()`; commits on blur, never per keystroke; `locked = readOnly || !canEdit`; no secrets/receipt blobs in project state; budget is readable by view-only collaborators (say so in sharing). Reports/exports use the Reports Designer block tree + budget fields/collections, never a second engine; PDF via the print dialog, CSV/JSON via budget exporters.

**Decided 2026-10-30:** top-level Budget tab; estimate-first but complete authoring (versions + schedule links + reports); crew **and** cast OT; project-level budget visibility (online view permissions later); no AI in the app; Feature + Blank templates; per-line currency from day one; OT 10h/1.5x-after-10/2x-after-12 (cast separate SAG-style preset); ETC = remaining budget; generated lines live-linked.

**Resolved:** compare shipped as phase 4 package 1 (versions shipped in phase 1).

**User signal (2026-11-01):** likes Saturation’s budgeting product (<https://saturation.io/budgeting>) — the UX benchmark; it is catalogued in `docs/BUDGETING-RESEARCH.md` §2–§4. Additions become phase notes, never a second budget engine.

**Verify:** Vitest line/fringe/formula/OT/cost-report maths; e2e create-from-template, edit/totals/undo/persistence, version switch/lock, schedule change→linked qty, expense→actual, OT→expense, report print, viewer read-only; 1,000-line perf; `npm run lint`; manual visual pass per `docs/TESTING.md`.

**Relations:** `depends on` 315 (Day Manager tabs) for Expenses, 146 (crew slots) + 99 (call times) for OT, 157 (cast details) for cast rates, 66 (calendar versions) for schedule counts, 97 (MCP) for the agent seam; `relates to` 333, 311/248, 322, 202, 172, 123, 308, 230.

### Budget, Glide & managers — execution plan (2026-12-14)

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

## 396. Budget — prevent silent money corruption (`[ ]`, P0)

**Request:** Rate `12,50` became £1,250; `12O.00` erased it to zero;
`1.234,56` parsed as £1.23. A wrong amount is worse than an explicit error.

**Work:** one validated integer-cent input path in `src/lib/budget/format.ts`.
Audit sheet rates, Cost Report ETC, Expenses, Library, modal money fields,
paste and import. Accept unambiguous decimal/group conventions, currency
symbols and accounting negatives; ask for correction on ambiguous/malformed
input or overflow. Distinguish blank, zero, invalid and optional clear; preserve
the prior amount on failure, identify bad cells/CSV rows before committing.
Keep existing numeric cents and persisted amounts intact. Avoid float rounding drift.

**Verify:** unit matrix including `12,50` → 1250 cents, both `1,234.56` and
`1.234,56` → 123456, invalid text, negatives, mixed paste and undo. Persist and
reopen a corrected amount; confirm report and sheet totals agree.

**Relations:** `depends on` 334 delivered money model; prerequisite for 397–398.

## 397. Budget — linked quantity must match the amount charged (`[ ]`, P0)

**Request:** 30 shoot days × £500 displayed Qty 1 and £15,000. Editing to 12,
then 14 left the field at 14 but the pin at 12 and total at £6,000.

**Work:** unify sheet and `BudgetLineModal.tsx` quantity commits. Use the
effective quantity from `lib/budget/calc.ts` and the existing pin/unpin path.
Editing a linked quantity updates its override on every commit. Show source,
manual/pinned/formula state and schedule quantity; never present an inert
editable value. Preserve unlinked, formula, zero, frozen and locked semantics.

**Verify:** extend `e2e/budget.spec.ts`: line totals £15,000 → £6,000 → £7,000;
reload, undo, follow again, change schedule and lock. Check modal/grid/report parity.

**Relations:** `depends on` 396; prerequisite for 408 and 411.

## 398. Expenses — preserve allocation during grid edits (`[ ]`, P0)

**Request:** `ExpensesGrid.tsx` clears `lineId` on every account commit;
`ExpenseModal.tsx` already keeps compatible links.

**Work:** share account/line resolution across both, including Day Manager.
Same account retains line; a different account clearly previews an invalidated
line and allows reassignment or explicit account-level allocation. Reject
unknown pasted accounts rather than silently unallocating. Keep PO and amounts
intact unless explicitly changed.

**Verify:** same/different/cleared account, invalid paste, multi-row undo,
reload and Cost Report attribution. Verify both entry points.

**Relations:** `depends on` 396; prerequisite for 409.

## 399. Glide fork — establish one reproducible patch and distribution path (`[ ]`, P1)

**Assessment:** `../glide-data-grid` is the sibling source checkout; Lemon
and `../ui-kit` have byte-identical `vendor/glide-data-grid` trees at audit
time (6.0.4-alpha24 plus local patches). Vite/TS use the local vendor, not
the installed npm copy. Kit `./glide-controls` leaves the runtime external.
The sibling source alone is not proof of parity with patched ESM/types/CSS.

**Work:** inventory both vendor READMEs, aliases, overlay preload, `dom-cells`,
editor, accessibility and CSS changes against the pinned source. Establish
one authoritative patch chain (kit vendor baseline until a source rebuild
proves parity), reproducible sync to Lemon and drift check. Document exact
version/revision, build, sync and rollback commands in both repos. Never
overwrite local patches with a clean upstream build or edit `node_modules`.
Ship shared APIs/types through the kit and fork once, not independent fixes.

**Verify:** clean regeneration/diff and host resolution, kit playground,
Lemon dev + production first edit, accessibility selection, picker positioning,
touch, frozen columns and clipboard. Investigate dev-only missing
`glide-cell-*` signals before weakening any test; production reruns passed.

**Relations:** `depends on` 329; coordinate with 326, 327 and 302. No grid rewrite.

## 400. Glide — shared selection, calculated cells and optional hover (`[ ]`, P1)

**Request:** selecting Rate paints merged headings from Description through
Currency, even for collapsed accounts. Total, disclosure and action cells show
the editable blue rectangle and fill square. Breakdown headers lose contrast.

**Work:** define semantic cell roles in kit `src/glide` (editable, calculated,
read-only, structural, action) from the same rules used to edit. Expose typed
per-grid hover policy, e.g. `hoverMode: 'none' | 'cell' | 'row'`, consistent
defaults and explicit off. Off removes decorative hover, not focus, activation
or tooltips. Share across kit `GlideSheet`, Lemon `glideTheme`, `glideShell`,
`InlineGlideTable` and `BreakdownTabGlide`. Use existing theme/draw hooks
first; if necessary extend fork header, span/range, ring and handle painting
and hit testing together. No CSS layer pretending to be canvas selection.

- Calculated values have a quiet persistent surface and a non-colour cue
  (e.g. calculated header indicator + accessible description), even unfocused.
  Read-only/locked focus is muted but clear; keep navigation and copy.
  Linked values that allow overrides must still look actionable.
- Editable focus: one crisp outline. **Keep the existing pop-out editor and
  the same outline weight while editing.** No stronger editing border. Avoid
  competing with row bands, scene colours, errors, peer outlines or change flash.
- Quiet high-contrast selected header; tint only the selected data column,
  never flood merged headings or hidden descendants. A directly focused
  merged heading gets one logical outline, not nested rectangles. Disclosure,
  info and trash give pressed feedback without a lingering data selection.
  Show/enable fill handles only for valid operations. Prevent stale targeting
  after collapse. Preserve Shift-range, right-click, resize and fit-to-content.

**Verify:** manual matrix across Budget/Cost, Library, Expenses, Breakdown,
Crew/Locations and Day grids. Click Rate before/after collapse, Total and
arrows; keyboard focus, hover off, touch, locked viewer, multi-select, drag
fill, flash and editor. Verify bulk actions cannot write through structural cells.

**Relations:** `depends on` 399; coordinate with 328, 364, 326 and 302.

## 401. Multiplayer — exact selection across different layouts (`[ ]`, P1)

**Request:** resolver simulation: hiding Story editor moved a peer's Rate
outline to Producers; hiding Rate moved it to Total. Never claim a peer is
editing a different value.

**Work:** `glideSelection.ts`, `useGlidePeerSelection`, `GlidePeerSelectionTags`,
pointer/follow resolvers and grid adapters. Resolve stable row + column keys
within correct view/version/category scope. Missing known key ≠ approximate
index; restrict legacy fallback to genuinely unkeyed data. Use exact visible
intersection for ranges or suppress when ambiguous. Full-column activity
gets a quiet header mark. Collapsed ancestor may show activity; filtered,
deleted or hidden targets must not land on neighbours. Recheck local selection
after layout changes before rebroadcasting or applying clipboard actions.

Peer colour = identity, local outline = capability. Preserve peer border,
editing name/dots and overlap visibility, no background wash. Following may
temporarily reveal a target; restore personal layout on exit. Avoid wire
changes unless necessary; document compatibility if required.

**Verify:** deterministic resolver tests plus two real clients with different
sorts, filters, collapses, presets, versions, lock states and pop-outs. Check
same-cell overlap, editing, blur/disconnect and follow/stop. No false outlines.

**Relations:** `depends on` 400; extends 234 and 236; prerequisite for 402.

## 402. Shared Glide View menu, column manager and personal presets (`[ ]`, P1)

**Work:** one reusable column settings model and kit dialog for full-height
and embedded grids. Stable field keys, searchable grouped checkboxes, Show all,
reset widths/order, reorder, freeze identity columns, save/rename/delete personal
presets. Keep **All columns** built in, always accessible and default for
Breakdown. Show hidden count and quick restore. Preserve existing width prefs,
zoom, row sizing and scroll options. No destructive category visibility changes.

Store locally by user/project/grid/category as appropriate, outside project
history and sync. Handle renamed, added, removed and custom columns. All
automatically includes new available fields. Respect permissions/disabled
project categories. Keep selection by identity; explicitly clear a hidden
target. Keep search discoverable across hidden fields with a reveal action.

**Verify:** round-trip personal settings, switch projects/users, restore
defaults, reorder with frozen columns, hide the cursor column and paste;
second client unchanged. Manual compact widths and keyboard dialog operation.

**Relations:** `depends on` 401; shared by 403, 407, 413 and 330.

## 403. Glide and classic tables — fast entry and whole-table copy parity (`[ ]`, P1)

**Request:** keep the fast spreadsheet and existing table usable alongside
manager improvements. Copy a whole table into other applications in one step.

**Work:** reuse existing clipboard paths in `glideShell`, `InlineGlideTable`
and Breakdown. Add clear Copy table (current view with headers) and explicit
All data columns option, distinct from copying a selection. Include offscreen
rows, respect filters/order and disclose scope; no hidden rows silently added,
no action/phantom cells or restricted fields. Preserve ordinary Cmd/Ctrl+A/C,
TSV and HTML interoperability, multiline names, leading IDs and numeric amounts.
Prefer one shared projection for both table modes. Preserve keyboard entry,
fill, linked-edit guards, multi-cell paste and single undo.

**Verify:** extend clipboard coverage for filtered/virtualised, reordered,
multiline and calculated data; paste into Numbers/Excel and a text editor.
Compare both modes on a large project; first key, Tab and Enter stay fast.

**Relations:** `depends on` 402; retain 327's separate test implementation.

## 404. Element Manager — truthful sort and search before migration (`[ ]`, P1)

**Work:** fix `ElementManager.tsx` showing By Name for unsorted non-cast rows
(reproduced ZIP, APPLE, BAG). Share actual sort/load state with 330, preserve
Board ID ordering, stable ties and user-entered pending rows. Avoid rebuilding
all scene occurrence counts for unrelated project changes; measure first.
Consolidate duplicate Links rendering, retaining the no-header/pop-out path.

**Verify:** manual non-alphabetical fixture, category switches, rename/merge,
sort changes, newly added rows and search jumps. Profile large-project editing.

**Relations:** extends 257/306; prerequisite for 330.

## 405. Crew and Locations — unified manager workspace with both tables (`[ ]`, P2)

**Work:** reuse 330's switchable workspace in `ProductionTab`, `CrewGlideTab`,
`LocationsGlideTab` and existing manager pages. Keep Classic/Manager **and**
fast Glide accessible, including existing URLs, history and pop-outs. Share
search, commands, filters, selection identity and details where equivalent;
preserve role/department membership, person links, location types, addresses,
production details and grouped pickers. No generic replacement of domain rules.

**Verify:** parity checklist per view: edit → switch → copy whole table →
paste externally → return; confirm keyboard speed, persistence, links, undo,
pending edits, role/type jumps and collaborator visibility.

**Relations:** `depends on` 330 and 403; coordinate location scope with 171.

## 406. Budget — flatten navigation and consolidate actions (`[ ]`, P1)

**Work:** `BudgetTab`, `BudgetView`, `BudgetToolbar`, `BudgetToolbarActions`.
Show Budget, Cost Report, Expenses and Library as siblings with one active
indicator. Remove redundant inner switch, retain shared sheet state, version,
lock, direct hashes, back/forward, empty state and pop-outs. Make Add line
obvious, focus description after quick-add, retain Shift+Enter/bulk. Put
account/category/markup under contextual Add. Group import/export under File
or More and print/save under one template-first Reports menu.

Repeated Save as Design must offer a unique name or explicitly choose an
existing target; never silently overwrite custom work or create indistinguishable
copies. Preserve print scope, version and report options.

**Verify:** manual narrow toolbar, blank project, keyboard and deep links;
save same template twice, edit one and verify originals after reload.

**Relations:** `depends on` 334 delivered surfaces; extends 352, 356 and 363.

## 407. Budget & Cost Report — responsive priorities and concise totals (`[ ]`, P1)

**Request:** at 1024px the 1034px sheet has 816px; at 768px only 560px.
Total and actions disappear before secondary columns.

**Work:** `BudgetGrid`, `CostReportGrid`, `BudgetKpis`, `CategoryRail` and
Cost Report toolbar. Keep description, Total/Variance and row details reachable
without hunting horizontally. Adapt rail and optional columns before shrinking
text; preserve explicit All and user widths. Prioritise Qty/Unit/Rate or
Budget/Actual/Forecast/Variance. Compact summary with expandable breakdown;
remove duplicate totals, retain meaningful scoped totals. Clarify multiplier,
currency, ATL/BTL, ETC/EFC and As of versus period; zero variance = On budget.
Show export date/scope. De-emphasise repeated destructive icons while keeping
keyboard/touch actions discoverable.

**Verify:** 1440/1024/768px, large negatives, collapsed rows, long labels,
saved widths, keyboard, print/export and category versus project totals.

**Relations:** `depends on` 402 and 406; extends 355 and 362.

## 408. Budget line, account and category dialogs — reduce density (`[ ]`, P1)

**Work:** `BudgetLineModal` via shared modal tabs. General = description,
effective Qty, Unit, Rate, currency, multiplier, notes and source summary.
Schedule = source, live count, pin/follow, unlink and impact. Adjustments =
fringes/groups and cost effect. Formulas = Qty/Rate/X, book, live result and
errors. Persistent account context, total, Done and secondary Duplicate/Delete
menu. Surface errors and active overrides even on inactive tabs. Preserve
commit-on-blur when switching tabs. Double-click still edits cells; provide
obvious row details via info/action and keyboard.

Keep `BudgetNodeModal` single-page: align fields, hide unavailable metrics
without hiding real zeros, keep relevant rollups and quick-add, separate delete.

**Verify:** Modals Studio + live linked, unlinked, pinned, formula, populated
fringes and locked examples at 768px height. Check Tab/Enter/Escape, nested
pickers, total parity, persistence and undo across tab switches.

**Relations:** `depends on` 397; coordinate with 357, 373, 375 and 376.

## 409. Expenses — focused ledger and shorter entry dialog (`[ ]`, P2)

**Work:** `ExpensesView`, `ExpensesGrid`, `ExpenseModal`. Primary Add expense,
group CSV commands, collapse secondary filters with active chips/reset, keep
one totals strip and footer row count. Actionable empty/filtered states.
Clearly distinguish Unallocated, account-only, line allocation and No PO.
Spend / Allocation / Receipt & Notes tabs, with visible amount, allocation
summary and shortcut from Spend. Keep ordinary entry fast; no mandatory tab
tour. Reuse in Day Manager without reinstating its date column.

**Verify:** create, allocate, duplicate, filter, edit, undo, export; compare
filtered totals and day ledger, test keyboard and narrow layouts.

**Relations:** `depends on` 398 and 400; extends 359; coordinate with 376.

## 410. Budget Library — navigable settings and reference data (`[ ]`, P2)

**Work:** `BudgetLibraryView` → compact section navigation: General, Overtime,
Fringes, Groups, Globals, Units, Currencies, Markups. Mount the relevant editor,
remember section, preserve in-flight changes and grid state. Give calculated
system values readable names and subdued styling while retaining copyable
formula identifiers. Trim repeated headings and permanent explanations.
Use one markup editor from Library and sheet. Inspect Formula Book, overtime
basic/advanced controls and related dialogs in Studio; retain specialist access.

**Verify:** switch sections mid-edit, check shared-version consequences,
currency defaults, formula references, overtime policy and read-only access.

**Relations:** `depends on` 400 and 406; coordinate with 358, 361 and 376.

## 411. Budget — separate schedule freshness from pricing completeness (`[ ]`, P1)

**Request:** From schedule yielded 54 lines at £0 and “Up to date”.
The user needs to know whether prices require review independently of sync.

**Work:** `BudgetEmptyState`, `BudgetToolbar`, `ScheduleReviewModal` and
shared budget read model. Label link freshness explicitly, explain live
quantities versus reviewed additions/changes, prioritise actionable changes.
Provide a count and filter for rates needing review; distinguish intentional
zero, missing, formula-derived and invalid values where evidence permits.
If stored zero is ambiguous call it “zero rates to review”, not “missing”.
Keep manual/blank budgets usable. Avoid new persisted flags without design review.

**Verify:** schedule creation, partial pricing, intentional free lines, formulas,
pinning, schedule change, review and lock. No amount changes from viewing status.

**Relations:** `depends on` 396, 397; coordinate toolbar ownership with 406.

## 412. Reports — scannable Element Breakdown and unscheduled work (`[ ]`, P2)

**Work:** `ElementBreakdownView.tsx` and existing report resolver. Default
compact rows: element, scene count, pages, unique shoot days, unscheduled
count. Expand for scene numbers and dates, offer Expand all, search within
category and sort by counts/pages/days. Explain unscheduled versus missing
data instead of `?`; mixed rows must expose both. Retain detailed print,
sticky identity and category navigation. Align with manager styling and
remove redundant cast label lookup using canonical ID/name helpers.

**Verify:** high-occurrence cast, non-cast/custom, mixed and entirely unplaced,
same-day repeats, empty category, fractional pages and detailed print parity.

**Relations:** extends 257; keep report scope decisions 378/379 separate.

## 413. Glide Breakdown — All view, department presets and quieter actions (`[ ]`, P2)

**Work:** `BreakdownTabGlide.tsx` adopts 402/403. Default All, Essential,
Cast, Art Department, Wardrobe, Locations and personal presets. Keep all
available scene/custom fields accessible at once. Use the category registry
for labels/order with explicit exclusions and no duplicate cast; preserve
project category settings. Offer frozen scene identity, expanded/wrapped
descriptions and unmistakable filter state. Distinguish row markers from
scene numbers. Replace repetitive red trash with contextual accessible
actions. Consolidate Edit/View/Info and CSV commands; retain fast Add Scene.

**Verify:** find a value in a hidden category, reveal and restore All; custom
fields, copy entire table, picker first letter, linked fill confirmation,
scroll/zoom, touch deletion, undo, and peer with a different preset.

**Relations:** `depends on` 403; coordinate with 328; preserve 364.

## 414. Schedule — investigate header/selection noise independently (`[ ]`, P2)

**Request:** similar blue selection reported in Schedule. The tested main
stripboard had no Glide scroller; do not assume the merged Budget bug applies.

**Work:** reproduce on actual Schedule headers, Boneyard, edit mode and
embedded/pop-out tables. Record exact target and input. Route genuine Glide
cases to 400; otherwise inspect `ScheduleTab`, `StripBlock`, ribbon and
`PeerItemOutlines` styling. Only change reproduced conflicts. Preserve scene
colours, valid multi-row selection, drag feedback, peer identity and keyboard
focus. No stripboard conversion.

**Verify:** numbered before/after checks for click, Shift, collapse, touch,
keyboard and peer selection. If not reproducible record the tested surfaces
and request a specific example before changing behaviour.

**Relations:** `relates to` 400, 401 and 387.

## 415. Global Help search — macOS-style help search in the header (`[ ]`, P2)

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

**Verify:** unit `helpSearch.test.ts` (ranking, dictionary + help results, current-tab
weighting); e2e header search opens the right help tab/card and the File → Help
fallback; manual desktop morph + narrow-viewport fallback + iPad keyboard; docs
`docs/HELP-MODALS.md` search-index section; `npm run lint`; version bump on ship.

**Relations:** builds on 394/395 (per-tab Help & Shortcuts modals + Dictionary);
extends 260/262 (File → Help); reuses 172/319 (`SearchMenu` / `MorphActionField`) and
header chrome from 258.

## 417. Budget — make formula suggestions visible and safe (`[~]`, P0)

Line Qty/Rate/X and Library global formulas: `FormulaField` waits for positioning
before mounting the panel that must be measured. Invisible options consume Enter
and Tab, appending `SHOOT_DAYS` to numbers. Mount for measurement, only accept
visible matches on an identifier, separate dismissal from cancelling a draft,
and respect the parent modal, keyboard, pointer and read-only state.

**Verify:** in both dialogs type `SH`, select by mouse and keyboard, dismiss
without losing draft, commit `2` and `SHOOT_DAYS * 100` unchanged; check stored
values, computed totals, undo and reload. Update help to match.

**Relations:** follows 346/357; relates to 334, 408, 410, 418.

## 418. Budget — reject malformed multipliers without changing totals (`[~]`, P0)

The sheet strips characters so `=1+0.1` silently becomes `10.1`. Validate X
before any grid write, reuse strict input feedback and preserve legitimate
decimal/zero values. Reject malformed and blank input without partial paste.

**Verify:** single edit, mixed paste, persisted totals and undo. Check locked,
read-only and formula-owned cells. Keep formula entry separate from numeric parsing.

**Relations:** extends 396; relates to 334, 417.

## 419. Budget — author and inspect formulas from the sheet (`[ ]`, P1)

`=` on line Qty/Rate/X enters the shared formula editor; inspect and revise
existing expressions without overwriting the backing number. Keep the entry
prefix out of stored expressions. Preview the draft via existing calculation
logic, label Rate's minor units, show evaluated globals and mark errors at their
cells. Book insertion respects the caret. No new arithmetic or line references.

**Verify:** Enter/Tab, Escape, paste, undo/reload, pinned and formula-owned
values, error vs valid zero, multiple currencies, locked/viewer and pop-out.

**Relations:** depends on 417/418; coordinate grid integration with 403/407/416.

## 420. Budget — preserve charged quantity on direct pin, unlink and lock (`[ ]`, P1)

`PIN_BUDGET_LINE` without `qty` can turn 30 live days into a stored 1. Check
optional `keepQty` and `pinned` too. Use the canonical quantity resolver or
reject incomplete operations safely. Preserve explicit zero and existing UI
semantics. Cover worker/replay consistency before changing reducer behavior.

**Verify:** reducer and bridge cases with stale stored quantity, changed schedule,
formula, pin, undo and lock. Verify a locked total after a schedule change.

**Relations:** extends 397; relates to 334/411 and 97.

## 421. Budget — explain quantity links and effective line values (`[ ]`, P1)

Use the Qty cell to distinguish following, pinned and formula states. Open the
line's Schedule section directly; compare charged and live counts, explain the
effect of following/unlinking and warn when editing will pin. Use canonical
source labels including missing/element targets. Show/reset rate overrides,
explain active caps and FX, align modal quantity validation with the sheet.

**Verify:** following → pinned → follow → unlink including zero, raw-key
fallbacks, formula precedence, locked inspection, touch and keyboard. Check
totals and saved values after undo/reload.

**Relations:** extends 397/408/411; depends on 416; coordinate with 407/419.

## 422. Expenses — reject unknown PO paste and align allocation pickers (`[~]`, P1)

Pasting `BOGUS PO` over `PO-1001` silently detaches the PO. Preflight pasted
references before writing; distinguish unknown from deliberate No PO. Show
the effective line-first account in the modal's picker, checks and line choices,
including line-only and mismatched records. Opening the dialog must not write.

**Verify:** genuine clipboard paste, mixed batch rejection, explicit clearing,
undo/reload, Cost Report attribution, read-only and both expense launch points.

**Relations:** follows 398/409; uses their shared allocation and validation rules.

## 423. Budget — prevent false exchange rates and missing base currencies (`[~]`, P0)

New non-USD budgets inherit USD at 1. Set identity only for the chosen base,
protect the base/last currency and prevent silently reusing rates under a
different base. Explain the effect of changing base before altering saved data.
Do not guess which existing USD=1 rates were intentional.

**Verify:** GBP template with USD spend, missing-rate warning, explicit parity,
currency switch, sync, undo/reload, locked versions and shared settings.

**Relations:** follows 341/410; coordinate with 424/425.

## 424. Library — validate numeric edits and apply entire paste batches (`[~]`, P0)

Reject malformed numeric input before dispatch (FX, globals, units, fringes);
never store NaN, truncate text or lose the second edit in a row. Preserve decimal
input in financial fields. Avoid duplicate generated codes/symbols after delete.

**Verify:** mixed valid/invalid clipboard data, decimal/zero cases, one undo,
reload, duplicate name prevention, formula-owned values and locks.

**Relations:** extends 396/410; coordinate with 417/419/423. OT policy changes
remain discussion-only under 361.

## 425. Library — protect references across budget versions (`[ ]`, P0)

Deletion currently cleans the active lines alone. Check all versions and shared
fringe dependencies, prevent damage to locked versions and dangling references.
Prefer blocking destructive changes until a safe replacement is chosen.

**Verify:** two versions including one locked, group-based fringe, flat unit,
currency and formula dependencies. Check totals, references, undo and reload.

**Relations:** extends 410; relates to 420/423.

## 426. Budget — show group colors and clarify exclusion semantics (`[ ]`, P1)

Use compact color marks with text on line group choices, selected labels and
sheet group values. Keep multi-group lines readable. Confirm whether Excluded
means category rollup or line membership before changing totals: `grp-atl`
and category `atl` are different keys.

**Verify:** no color, custom colors, multiple groups, narrow widths, locked
inspection, contrast and keyboard navigation. No color-only information.

**Relations:** follows 408/410; coordinate with 407/416.

## 361. Daily Production Report, Day Manager and computed overtime (`[ ]`, NEEDS CONVERSATION FIRST)

**Master plan (2026-12-15):** `plans/daily-production-report.md` supersedes
the original sketch below. Confirm Start to capture the plan. Keep Daily Report
entry-only, print through project templates, and allow explicit regeneration
from the current day with recorded values retained or a fresh start. Preserve
prior revisions and count each report once. See §2 for reconciliation and §10
for verification. Design walkthrough and owner approval before implementation.

**Relations:** supersedes the merged-workspace direction of parked 142;
coordinate with 300 (history protection) and 334 (Budget).

**Historical sketch only — superseded:**

**Asked 2026-11-05 (user):** the 358 standalone Day Manager **Overtime** card is wrong. OT must integrate into the existing **Crew** card as a **toggle between Timings and OT** — for crew **and** cast — with **no new card, section, modal or tab**. The department/crew organisation per day is already right and stays the one grouping. **Simplicity wins over accounting ceremony:** OT is computed, never posted as expenses.

**Design — one card, two lenses.** The Crew card body gets the kit `Seg` (track, dense) top-left: **Timings** (today's `CrewRosterEditor`, untouched) / **OT**. Header, department order (`day.crewGroups`), names and include checkboxes are identical — only the columns and the header strip change.

- **OT strip** replaces `Add role` / `Apply template`: actual call + actual wrap (`TimeField` → `daybreakMeta.overtime`, absolute clock times only — relative expressions rejected), live `Nh · OT Nh · $X`, and the policy hint (a link to Budget → Library).
- **Department blocks:** the same `day.crewGroups` blocks; the header carries the `Daily h` / `OT ×` override fields + the department OT total; timings-only fields (Report to, Pre-call) hide. Rows = the same people, `InlineGlideTable`: **Rate · Per · Hours · OT h · OT cost** — Rate/Per editable in the grid, writing the same `CrewPerson.rateCents`/`rateUnit` as the Crew Manager (one source of truth).
- **Cast:** one compact block at the bottom of the same lens (ID · Character · Artiste · Rate · Per · Hours · OT h · OT cost), Rate/Per writing `CastMember.rateCents`/`rateUnit`. Cast timings stay in Call Times.
- **No-rate state:** a missing rate reads **`Set rate`** in the cost cell (a quiet inline prompt), never a `$0` row and never a names banner. No fictional project default rate.
- **No posting:** delete the button, confirm, `BULK_ADD_EXPENSES` batch, `overtimeExpensesForDay`, and the `postedAt`/`postedExpenseIds` stamp. OT never becomes an expense row. Copy-from-day carries actuals/overrides only (no posted state).
- **No 6th/7th multiplier:** remove the policy-modal fields and the automatic day-of-week multiplier from `lib/budget/overtime.ts` (`consecutiveWorkDayNumber`/`dayMultiplierFor`). The manual `OT ×` per department/person is the only multiplier.

**Cost Report:** add ONE **`OT (computed)`** figure for the as-of/period + a memo line; it does **not** enter Actual or EFC. No new view, grid or modal — the per-day/per-person check is the lens itself (columns + Cost-cell tooltip). Expenses stays for real spend; a real payroll invoice remains the ledger's actual, so there is no double counting.

**Files:** remove the `overtime` entry from `production/day/daySectionRegistry.tsx` (the Crew tab becomes one card); re-home `sections/OvertimeSection.tsx` as the lens body rendered by `sections/CrewSection.tsx` (keep the `data-overtime-*` hooks, add `data-crew-lens`); the Crew registry `extract` gains `overtime`. `lib/budget/overtime.ts` drops posting + 6th/7th; `components/budget/OvertimePolicyModal.tsx` drops the two fields; `lib/budget/costReport.ts` + its KPI surface gain the computed OT figure; `production/day/CrewRosterEditor.tsx` untouched.

**Docs:** `docs/BUDGETING.md` §3 (OT model: computed, no posting, no 6th/7th), `docs/BUDGETING-SURFACES.md` §4b/§7 (Crew-card lens, Cost Report figure); AGENTS.md Budget pointer if it names the section.

**Verify:** `npm run lint`; `e2e/budget.spec.ts` OT test rewired to toggle the Crew lens and assert the computed Cost Report figure; `npm run test:smart`; manual per TESTING §Manual — the lens keeps department order, Rate/Per edits flow to the Crew Manager/cast, a missing rate reads `Set rate`, actuals change totals, **no expense is created**, the Cost Report figure matches, undo covers the edits.

**Relations:** `supersedes` 358's Day Manager-section placement and its post-to-expenses model (engine, policy and report fields stay); `relates to` 334, 146, 99, 157, 315.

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

## 416. Glide cells — in-cell actions, keyboard-visible glyphs and cell hover default (`[ ]`, P1)

**Request (user 2026-12-14):** the Budget sheet's dedicated (i) column wastes a
column — move the info action into the item/description cell (hover-revealed
like the picker chevron; clicking selects that cell/row and opens its modal).
During keyboard navigation the disclosure chevron, info and trash glyphs must
stay visible. Whole-row hover is too busy — default every Glide grid to cell
hover.

**Work:** change the shared default `hoverMode` to `cell` across kit
`GlideSheet`, Lemon `InlineGlideTable`, `glideShell`, `BreakdownTabGlide` and
the playground (`none`/`row` stay opt-in per grid). Add one reusable in-cell
action lane (kit `src/glide`; extend the picker/control lane or the fork only
where needed, updating `FORK-MANIFEST.json` + vendor README). Place the info
action in the name/description cell, revealed on hover/focus/selection;
clicking selects that row/cell and opens the row modal. Remove the dedicated
info column from the Budget sheet (reuse the same lane for the Expenses ledger
info action if it fits cleanly). Keep text editing, type-to-edit, copy/cut/
paste/fill, fill guards and undo intact; the lane is never copied as data and
is reachable/announced accessibly. Reproduce and fix action glyphs vanishing
under keyboard selection/navigation (disclosure/info/trash), with visible
focus for action cells but no persistent data rectangle or fill handle
(roadmap 400 rules stay intact).

**Verify:** Budget/Cost/Expenses/Glide Breakdown/Day grids at 1440/1024/768,
light/dark, keyboard and touch; hover default cell vs explicit row/none;
select Rate then collapse; info click selects line/cell and opens Line/Node
modal; disclosure/info/trash stay visible while arrow-navigating and after
collapse; text edit/paste/fill/undo still work. Unit tests for defaults and
hit-testing; playground demo; manual matrix.

**Relations:** `extends` 400; `relates to` 401, 406, 408, 409; preserves the
separate DOM-grid experiment (327).
