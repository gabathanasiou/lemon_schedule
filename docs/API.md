# Developer API / MCP Bridge

Status: **read this before changing the MCP/agent-bridge surface** (`tools/mcp/`,
`src/lib/agentBridgeClient.ts`, `useAgentBridge.ts`, `debugBridge.ts`) or adding a tool.

Stage 1 of roadmap **97**: drive the project open in the app from an MCP client
(opencode, Claude Desktop, Cursor, …). The API is *derived*, not a hand-written
endpoint list — it reads and writes through the app's existing debug bridge and
the single `Action` union, so new features are agent-reachable automatically.

## Architecture

```
MCP client ──stdio──▶ tools/mcp/lemon-mcp.mjs ──WebSocket──▶ app tab
(opencode, …)         127.0.0.1:3939                          src/lib/agentBridgeClient.ts
                      Origin + Host checked                    → getAgentBridge() (debug bridge)
                                                               → dispatch(Action) → reducer
```

- **`tools/mcp/lemon-mcp.mjs`** — MCP stdio server + the only WS listener
  (loopback). A second instance whose port is taken proxies to the first.
- **`tools/mcp/tools.mjs`** — tool definitions + handlers. Reads are nouns,
  writes funnel through one `apply_actions` tool.
- **`tools/mcp/actionSchema.mjs`** — parses `src/store/reducer.ts` (the `Action`
  union), `src/types.ts` (core entity interfaces) and the reachable local type
  graph (interfaces, aliases/unions, imported summary types, dependencies;
  external/opaque types marked) with the TypeScript parser. `get_schema`
  serves that output, so agents never guess field names.
- **`src/lib/agentBridgeClient.ts`** — wire protocol + method whitelist (no
  `eval`). **`src/lib/useAgentBridge.ts`** — React glue (connect/reconnect).
- **`src/lib/debugBridge.ts`** — the bridge object is always installed
  in-module; `window.__lemonSchedule` stays gated behind DEV / `LEMON_AGENT=1`.
  The menu toggle + local WS are the opt-in.

## Debug bridge (`window.__lemonSchedule`)

The MCP layer rides on the app's own debug bridge (`src/lib/debugBridge.ts`),
which also powers e2e specs. `help()` on the bridge self-documents the full
API; `e2e/debug-bridge.spec.ts` proves it.

- **Reads** (deep-cloned state truth, not DOM): `getState()`
  (present/past/future), `getProject()`, `getVersion(id?)`, `getRows(id?)`
  (computed stripboard rows + sections), `getSceneValues()` (every scene ×
  column value — the Glide canvas is opaque to the DOM), `decodeProject(raw)`
  (a persisted project string — gzip/base64 or legacy plain JSON; use for
  persistence assertions, never `JSON.parse`), `diagnostics()`
  (connectivity/sync snapshot), `getLabState()` (the Modals Studio's active
  surface/selection, `null` outside it), `auditScript()` (project ↔
  `scriptDocument` integrity), `getProjectList()`, `pastCount()` /
  `futureCount()`, `searchHelp({query, tab?, limit?})` (shared Help / Dictionary /
  Formula Book index, promise; read-only and usable without a project).
- **Writes** — the SAME `Action` union the UI uses (`src/store/reducer.ts`):
  `dispatch(action)` throws on unknown types/shape errors and flushes
  synchronously (`flushSync` in provider); `undo()` / `redo()`; `batch(fn)` =
  `BATCH_START/COMMIT` (one undo entry); `repairScript()` = renumber/prune/rows
  in one batch.
- **Observe:** `onAction(cb)` — every accepted dispatch (UI edits, bridge
  dispatches, room applies); a dropped/blocked write notifies nothing. Returns
  an unsubscribe. `diagnostics().onlineConflict` summarizes an unresolved
  shared-save conflict (roadmap 383); the dev/test seam `simulateOnlineConflict(params|null)`
  (only on the debug bridge: DEV builds or `LEMON_AGENT=1` prod/preview; no server write,
  no real save performed) injects/clears the UI state for banner/export/guard evidence.
- **Factories:** `makeBlankScene(partial?)`, `makeBlankProject(title?)`,
  `makeBlankBudget(name?)`, `makeBudgetVersion({name})`,
  `makeBudgetLine({accountId})`, `newId()` — build valid entities; never
  hand-craft state (cast referenced by ID, scene→row invariant, pinned
  daybreak). `budgetSummary()` is the budget read seam.
- **New action types** must be added to BOTH the `Action` union AND the
  `ACTION_TYPES` set (`src/store/reducer.ts`, "KEEP IN SYNC").
- **Never expose the OAuth token/session** through the bridge.

## Setup

1. `npm install` (dev deps `@modelcontextprotocol/sdk`, `ws`).
2. Register the server:
   - **From this repo (works today):** `npm run mcp:install` — detects opencode,
     Codex / ChatGPT desktop, Claude Desktop and Cursor, and merges the config
     (backing up every changed file as `<file>.bak`). Flags: `--dry-run`,
     `--all` (create configs for clients not installed), `--only=<ids>`.
   - **Packaged helper (prepared, not published yet — roadmap 145):** `npx -y lemon-schedule-mcp` is the intended future one-line install; until it is published, use the repo helper.
   - **Manual:** add it in the client's own config. opencode uses the repo's
     `opencode.json`; others take:
     ```json
     { "mcpServers": { "lemon": { "command": "node", "args": ["tools/mcp/lemon-mcp.mjs"] } } }
     ```
     Run from the repo root, or use the script's absolute path to make it work
     from any directory. `LEMON_MCP_PORT` overrides the port.
3. Start the app on an allowed local origin — **`http://localhost:3000`** (dev) or **`http://localhost:4173`** (preview) — and open a project. Other dev ports are rejected by the helper's origin allowlist; the bridge toggle shows only on loopback.
4. **File → Connect agent bridge.** The first time, a short how-to dialog
   explains the flow (checkbox suppresses it for 24 hours); the dot then shows
   connecting / connected / helper not running. Connection failures surface as
   a warning dialog (once per episode) and the app retries every 2s while
   enabled. If another tab takes over the bridge, the older tab stops retrying
   and says so.

## Tools

| Tool | Kind | Notes |
|---|---|---|
| `get_project` | read | Active project; `scriptDocument`/`scriptBaseline` excluded unless `includeScript:true`. |
| `list_scenes` | read | Every scene × every breakdown column (Glide grid truth). |
| `get_scene_script` | read | ONE scene: breakdown row + retained screenplay blocks (`heading`/`action`/`character`/`dialogue`), matched by scene number. Use instead of `get_project(includeScript:true)` — a full script can exceed the read limit. |
| `get_schedule` | read | Computed rows + sections (call times, dates from the active calendar version). |
| `get_days` | read | Production days overview: call/first call/wrap, counts, locations, sums, violations. |
| `get_day` | read | ONE day fully resolved (scenes, cast/elements with DOOD codes, crew, locations, notes, violations). |
| `get_violations` | read | Rule violations across the schedule (by day + by scene). |
| `get_element_stats` | read | Per-element work/finish/total days + day-type counts. |
| `update_day` | write | Day Manager write on the governing DAYBREAK row: `callTime` + validated `meta` patch (`null` clears; one undo entry; read-back verified). |
| `get_budget` | read | Projected canonical budget read: summary rollups by default; opt-in paginated `lines` / `library` / `expenses`. `null` without a budget. |
| `get_cost_report` | read | Cost Report totals + paginated flat rows (`asOf`/`from`/`to`/`offset`/`limit`); carries `rowCount`/`nextOffset`. |
| `get_overtime` | read | Per-day overtime summary from the one overtime engine (`dayNumber?`). |
| `list_daily_reports` | read | Daily report summaries (status/revision/date/latest confirmed; no bodies). |
| `get_daily_report` | read | One report's current revision + canonical review (frozen/live) + `planChanged`; `history` opt-in. |
| `get_reported_days` | read | Paginated compact historical reported-day summaries (captured/frozen data only). |
| `start_daily_report` | write | Start a draft from one live day (canonical `createDailyReport`; refuses an existing report). |
| `regenerate_daily_report` | write | Rebuild a draft from the live plan (`keep`/`fresh`; blocked on confirmed/correction drafts + no-op keep). |
| `confirm_daily_report` | write | Confirm a draft (`acknowledged:true`; blocking issues must be 0; clears undo history). |
| `correct_daily_report` | write | Open revision + 1 draft from a confirmed report (reason required; clears undo history). |
| `audit_script` | read | Project ↔ scriptDocument integrity report. |
| `repair_script` | write | Renumber/prune/re-link the script map (one undo entry). |
| `list_entities` | read | `kind`: cast · crew · locations · categories · day_types · element_categories · rules · reports. |
| `get_versions` | read | Schedule versions + calendar versions + active ids. |
| `get_schema` | read | Derived actions (with payload types), entity interfaces, reachable local types (unions/aliases + dependencies), compact name index (`index:true`), batch lookup (`names[]`, up to 40 with per-name suggestions/misses) and write conventions (`conventions:"none"` on follow-ups). |
| `search_help` | read | Search the shared Help/Dictionary/Formula Book index (`query` required; optional `tab` weights, `limit` 1–10 default 5). Returns card/action/term text, shortcut, source and destination; no project or writes needed. |
| `get_report_registry` | read | Reports-Designer vocabulary: collections, field registry, block types. |
| `get_report_design` | read | One report design's full block tree (start from a seeded template). |
| `make_report_block` | read | Valid blank ReportBlock (build `ADD_REPORT_DESIGN` payloads). |
| `apply_actions` | write | Array of `Action`s; `atomic:true` (default) = one undo entry. |
| `move_row` | write | Move rows within/between the stripboard and boneyard (drag-and-drop equivalent). |
| `reorder_rows` | write | Set a version's stripboard order (a full permutation incl. daybreaks). |
| `sort_rows` | write | Hierarchical scene sort (e.g. set → day/night → INT/EXT). Drops daybreaks. |
| `auto_daybreaks` | write | Re-split the board into days by duration/pages (drops existing daybreaks). |
| `delete_all_daybreaks` | write | Remove every non-pinned daybreak. |
| `add_row` | write | Insert a NOTE / BREAK / DAYBREAK row at a position. |
| `make_scene` | read | Valid blank Scene with optional overrides (build `ADD_SCENE` payloads). |
| `undo` / `redo` | write | Step the history stacks. |
| `get_bridge_status` | read | App connectivity, open project, read-only flag, sync diagnostics, and `lab` (the Modals Studio surface when open). |
| `get_lab_state` | read | The Modals Studio (`#/lab/modals`) active surface/kind/position/theme/width/scale/project + selected entity; `null` outside the studio. |
| `list_lab_surfaces` | read | Studio surface index: id/title/group/kind + auto-derived capability tags (dropdown, tabs, segmented, map, form, …). |
| `show_lab_surface` | ui | Open a studio surface at a theme/width/text-scale. Studio UI only; never project data. |
| `audit_lab_surfaces` | read | DOM contrast audit (light/dark) of one/current/all surfaces in a group; structured issues + restore. |

Blocked over the bridge: `LOAD` (replaces the project + clears history) and
`EMPTY_TRASH` (irreversible). Writes are refused while
`diagnostics().readOnly` (cloud project offline) or when the open shared
project is view-only for the signed-in user (`diagnostics().canEdit === false`
— a viewer's dispatch is dropped client-side and rejected server-side by RLS).
Reads never expose the undo history (`getState`) or the OAuth token/session.

## Bulk edits

One large `apply_actions` batch is fine for a few dozen actions, but the app applies each action through a React update — a single nested batch of ~100+ throws `Maximum update depth exceeded` (the whole call fails). For bulk work (e.g. writing a description on every scene, or a mass breakdown pass), use sequential `apply_actions` calls of **~20–30 actions** (fewer when scene element edits auto-register new names and add dispatches), verifying each chunk by read-back. Keep `atomic:true` (the default) so each chunk is one undo entry; pass `atomic:false` only when you deliberately want individual history per action. Read the items first (`list_scenes`, `get_scene_script`) so every payload carries a real id — never hand-craft ids. Never split a dependent create/tag pair across an unchecked boundary.

**Write receipts:** `apply_actions` returns `{ applied }` where `applied` is the number of actions **submitted**, not a per-action success receipt (it also returns `elementsRegistered` when a scene edit introduced new Element Manager entries). `atomic:true` groups history into one undo entry; it is **not** a rollback — if a later dispatch fails, earlier dispatches in the same call may already be applied. Verify intended targets by read-back after every write, and after a timeout or disconnect reconcile with reads before retrying. `LOAD` and `EMPTY_TRASH` are blocked over the bridge; writes are refused while offline/read-only (`diagnostics().readOnly`) or view-only (`diagnostics().canEdit === false`), and budget version locks refuse content writes for that version.

## Schedule edits (ordering, day breaks, timing)

The stripboard is ONE ordered list (`containerId` 1); a "day" is a DAYBREAK row
in it, and `containerId` null is the boneyard. Whole-board transforms are
task-shaped tools backed by the shared pure module `src/lib/scheduleOps.ts` —
the SAME functions the Schedule tab uses, so the API can't drift from the UI:

- **`move_row`** — move rows to a position (`beforeRowId` / `afterRowId` /
  `toIndex`) within the stripboard or across to/from the boneyard. The pinned
  Day 1 daybreak never moves; an insert above it is clamped below it.
- **`reorder_rows`** — set the whole stripboard order (`orderedRowIds` must be a
  permutation of its current rows, daybreaks included). This is what you pass
  after computing a custom order in one go.
- **`sort_rows`** — hierarchical sort by ordered criteria, e.g.
  `[{key:"set"},{key:"day_night"},{key:"int_ext"}]` = group by set, then
  day/night, then INT/EXT. Built-ins: `scene_number`, `script_day`, `page_count`,
  `duration`, `int_ext`, `day_night`; any scene field/custom category works.
  `customOrders` sets value order (e.g. `{int_ext:["INT","EXT","INT/EXT"]}`).
  Like the UI it DROPS existing daybreaks (and their day details).
- **`auto_daybreaks`** — re-split into production days by `duration` (minutes)
  or `pages`. Destructive like the toolbar: drops existing daybreaks; displaced
  NOTE/BREAK rows go to the boneyard (or are deleted) per `notesAction` /
  `breaksAction`.
- **`delete_all_daybreaks`** / **`add_row`** — remove non-pinned daybreaks; insert
  a NOTE/BREAK/DAYBREAK row (the id is generated for you).

**Retiming is NOT a special tool** — it is a single `UPDATE_ROW` through
`apply_actions` (prefer the generic path when one action suffices): a scene's
`estimatedDuration` (minutes), a break's `breakDuration`, and a day's start time
is the DAYBREAK row ABOVE the section (`daybreakCallTime`). Read `get_schedule`
for row ids. `reorder_rows`/`move_row` return `{applied, versionId, rowCount, daybreaks}`.

## Help search (`search_help`)
ONE index (`helpSearch.ts`: Help cards, Dictionary, Formula Book), no project/writes; `query` required, optional `tab` boosts context, `limit` 1–10 (default 5); returns exact `title`/`body`/`shortcut` plus `modal`/`tab`/`source`/`destination`; content/registry changes flow through. Example: `{ "query": "add line below", "tab": "budget" }`.

## Reports Designer (call sheets & templates)

Report designs are project data and every report action is in the `Action` union, so `apply_actions` already creates/edits them (`ADD_REPORT_DESIGN`, `UPDATE_REPORT_DESIGN`, `UPDATE_REPORT_PAGE`, `RENAME_/SET_ACTIVE_/DELETE_/RESTORE_REPORT_DESIGN`, `SET_REPORT_TEXT_STYLES`). The MCP surface adds the vocabulary an agent needs:

- **`get_report_registry`** — the live block types (`blockTypes`), collections (`contextual` = only valid inside its parent repeat/table, `scoped` = honors scope filtering, `typedChildOf`), and field registry (`scope`, `multiValue`, `dayList`, `link`), derived from the designer registries (`reportBlocks.ts`, `reportFields.ts`).
- **`get_report_design`** — one design's full tree. New projects seed templates (One-Liner, Cast List, Element Breakdown, Category Breakdown, Scene Breakdown, Crew Contact Sheet, Call Sheet); inspect at most one relevant template rather than treating seeds as a prerequisite.
- **`make_report_block`** — builds a block with type defaults and a fresh block id. It accepts every advertised `blockTypes` entry (including `budgetTable`); it does **not** recursively allocate ids for supplied `columns[]`/`customRows[]` — supply unique stable ids yourself. Merge the returned block into the tree and save via `ADD_REPORT_DESIGN`/`UPDATE_REPORT_DESIGN`. `UPDATE_REPORT_DESIGN` is not a generic name/page patch; read the target and preserve siblings/header/footer/ids.
- **Two different tables.** A *collection table* is `type:"table"` + `collection` + field columns (`{field}` bound); a **free table** is `type:"table"` with `custom:true` + `customRows:[{id,cells:[…]}]` (literal rich-text rows; free mode overrides collection resolution). Nested blocks belong in a repeat's `children`, not in table cells. Keep a repeated free table **inside** its parent repeat.
- **Tokens the app supports** (see [REPORTS-TOKENS-AND-TABLES.md](REPORTS-TOKENS-AND-TABLES.md)): field interpolation `{{field}}`; item/path lookups `{{lookup.<collection>.<field>.<encoded id>}}`; absolute/relative cell references `{{cellref.<rowId>.<colId>}}`, `{{cellref.rel.-1.0}}`, pinned attributes on a one-item lookup; structured `summary.` (`count`/`sum` over collection/rows/`parentRows`) tokens. Arbitrary arithmetic (`=A1+B1`) is **not** supported — the UI's `=` opens a reference picker and is never stored. A collection summary is not automatically a per-day count; `parentRows` needs a real row context.
- **No render/preview tool exists over MCP.** A saved tree or `get_report_design` read-back proves structure only (mode, placement, ids, row width, scopes, untouched seeds); it does not prove rendered Values/print output. `get_days`/`get_day` are the oracle for expected membership. Mark rendering **unverified** unless an independent observer inspects the app. See the `create-cast-members` and `author-report-designs` skills for worked recipes.
- **Canonical code:** block tree `lib/reportBlocks.ts`, collection resolver `lib/reportData.ts`, field registry `lib/reportFields.ts`, tokens `lib/reportTokens.ts` / `lib/reportLookup.ts` / `lib/reportSummary.ts`. There is no generic sum/count attribute on blocks. Read [REPORTS-DESIGNER.md](REPORTS-DESIGNER.md) before deeper work.

## Budget & cost tracking (roadmap 334)

Budgets are project state (`Project.budget`) and every write is in the normal
`Action` union. The chart/library is shared; `BudgetVersion.lines` is the only
per-version data. Expenses/POs are project arrays (`Project.expenses`/
`purchaseOrders`), never day meta; money is integer cents. `docs/BUDGETING.md`
/ `BUDGETING-SURFACES.md` are the manuals.

**Chart + lines:** `ADD/UPDATE/DELETE_BUDGET_CATEGORY`,
`ADD/UPDATE/DELETE_BUDGET_ACCOUNT` (delete payload `{ id, reassignToId? }`),
`ADD/UPDATE/DELETE_BUDGET_LINE`, `BULK_UPDATE_BUDGET_LINES`
(`{ updates: [{ id, updates }] }`), `LINK_BUDGET_LINE { lineId, source }`,
`UNLINK_BUDGET_LINE { lineId, keepQty? }`, `PIN_BUDGET_LINE { lineId, qty? }`,
`UNPIN_BUDGET_LINE` (lineId).

**Library/settings:** `SET_BUDGET_LIBRARY { key: 'fringes'|'groups'|'globals'|
'units'|'currencies'|'markups'|'fringeRanges', value }`,
`UPDATE_BUDGET_SETTINGS` (partial `BudgetSettings`), `APPLY_BUDGET_TEMPLATE
{ key: 'blank'|'feature', id? }`, `IMPORT_BUDGET { budget }` (replaces the
whole budget; one undo).

**Versions:** `NEW_BUDGET_VERSION { name, cloneFromId?, id? }` (no clone → BLANK),
`RENAME_BUDGET_VERSION { id, name }`, `DELETE_BUDGET_VERSION` (trash; last
protected), `RESTORE_BUDGET_VERSION_FROM_TRASH`, `SET_ACTIVE_BUDGET_VERSION`,
`LOCK_BUDGET_VERSION { id, pinned? }` / `UNLOCK_BUDGET_VERSION`.

**Cost tracking:** `ADD/UPDATE/DELETE_EXPENSE` (`UPDATE { id, updates }`),
`BULK_ADD_EXPENSES` (Expense[]; one undo), `ADD/UPDATE/DELETE_PURCHASE_ORDER`
(`ADD` allocates `PO-####`). The Day Manager filters `expenses` by
`dayDate`/`dayNumber`; never write a per-day ledger into `daybreakMeta`.
Purchase-order authoring has no UI yet — use these actions.

- **Lock contract**: callers should pass `lockBudgetVersion`'s `{ id, pinned }`
  (the app's `guardedDispatch` completes omitted budget snapshot payloads before
  dispatch/transport). Explicit entries (including `0`) win; omitted maps or
  entries fall back to the same canonical resolver in the reducer, and omitted
  `qty`/`keepQty` on `PIN_BUDGET_LINE`/`UNLINK_BUDGET_LINE` resolve to the
  canonical effective quantity rather than a stale snapshot. Unlock does not
  unpin.
- `budgetSummary()` returns the active version's id/name/lock, every version's
  line count, chart counts, linked/pinned counts, base totals and errors.
- Seams: `makeExpense`/`makePurchaseOrder` build valid entities;
  `costReportSummary({ asOf, from, to, offset?, limit? })` returns Budget/
  Actual/Committed/ETC/EFC/Variance/% used + a bounded row page (`rowCount`,
  `offset`, `limit`, `nextOffset`); `overtimeSummary({ dayNumber? })` returns
  per-day hours/OT/cost/no-rate from the ONE overtime engine (null without a
  budget). `getBudget(query)` is the projected canonical read behind MCP.
- **MCP reads:** `get_budget` projects `computeBudget` inside the app (RM-445 M3): `detail:"summary"` (default) = versions, effective settings, category/account rollups, markups, totals, counts, errors; `detail:"lines"` adds ONE bounded page (`lineOffset`/`lineLimit` default 100 max 500, optional `categoryId`/`accountId`) with `total`/`offset`/`limit`/`nextOffset`; `includeLibrary` adds the shared library, `includeExpenses` one bounded expenses page + purchase orders. Money is integer cents (`totalCents`/`baseCents`/`fringeCents` base currency; `local*Cents` line currency); unknown version/filter ids error; `locked:true` = frozen. `get_cost_report` (`costReportSummary`) and `get_overtime` (`overtimeSummary`) expose the other engines. **Budget writes stay on `apply_actions` + `get_schema`** (locked active version refuses content writes).

## Daily Production Report (RM-361)

Reports are project state (`Project.dailyReports`), one per production day; drafts are editable, confirmed revisions are frozen, and the prior confirmed stays official while a correction draft is open. Manuals: `DAILY-PRODUCTION-REPORT.md`, `DAILY-REPORT-PAY.md`.

**Reads (projected in the app):** `list_daily_reports` (summaries); `get_daily_report` (one report's current revision by `reportId` or a live day's `date|chronoDay|sectionIndex`: stored report with `history` omitted unless `includeHistory:true`, the canonical review — frozen `confirmation.review` when confirmed, live `reviewDailyReport` when draft — `latestConfirmed`, `liveDay` and `planChanged`; `null` when unmatched); `get_reported_days` (paginated compact `buildReportedDays` summaries, captured/frozen data only; scope `from`/`to`/`includeDrafts`/`reportId`+`revision`; carries `total`/`offset`/`limit`/`nextOffset`).

**Writes — task-shaped only where payloads cannot be assembled cheaply** (`apply_actions` stays the boundary for the rest):

- `start_daily_report` — canonical `createDailyReport` on a live day (baseline/source/identity) → `START_DAILY_REPORT`; refuses a day that already has a report.
- `regenerate_daily_report` — rebuilds a draft (`keep` actuals / `fresh` reset) → `REGENERATE_DAILY_REPORT`; refuses confirmed, correction drafts, a missing live day and a no-op `keep`.
- `confirm_daily_report` — requires `acknowledged:true` + zero blocking issues; freezes the review + pay rows. **Clears undo history.**
- `correct_daily_report` — reason required; confirmed → draft revision + 1, prior confirmed goes to flat `history`. **Clears undo history.**
- **Keep on `apply_actions` + `get_schema`:** `SET_DAILY_REPORT_ACTUAL`, `SET_DAILY_REPORT_RESOURCE_ACTUAL` (drafts only; accept `expectedRevision`), `SET_PAY_SETTINGS`, `CAPTURE_REPORT_PAY`, `SET_REPORT_PAY_OVERRIDE`. Never recompute frozen rows; never post computed OT to Expenses.

## Days, analytics & script integrity

The bridge reuses the canonical computes so agents see exactly what the UI
shows — never a parallel derivation:

- **`update_day`** — Day Manager write for day properties on the governing DAYBREAK row: optional `callTime` ("HH:MM") and/or a validated `meta` patch (`locationId`, `locationIds`, `note`, `reportToId`, `departmentPrecalls`, `departmentReportTo`, `weatherOverride`, `crewSlots`, `excludedCrewDepts`, `elementCalls`, `extraElements`, `includeBreaks`, `includeNotes`; `null` clears). Merges per field via `patchDayMeta` (one undo entry), returns the read-back call time + changed paths. Refuses unknown fields and `productionDayId`/`callSheets`/`overtime`. Expenses, events and calendar statuses stay on `apply_actions` (Day Manager expenses are `project.expenses` filtered by `dayDate`/`dayNumber`).
- **`get_days`** — every production day (the pure `buildDayViews` model the Day
  Manager uses): chrono day, date, section label, call / first call / wrap,
  scene + cast + element counts, scene locations, master location, day note,
  section sums and a violation count. Dates follow the ACTIVE calendar version.
- **`get_day`** — ONE day fully resolved, by `sectionIndex`, `chronoDay` or
  `date`: scenes with computed call times, cast + elements carrying DOOD
  start/work/finish codes, crew, locations, notes, breaks, rule violations and
  sums. This is the read behind the Day Manager page and the call-sheet seams.
- **`get_violations`** — rule breaches schedule-wide (`computeViolationIndex`):
  total, per day and per scene.
- **`get_element_stats`** — per-element first/finish date, work days, total days
  and day-type counts (`computeElementDayStats`; the Element Manager / DOODs
  numbers).
- **`audit_script` / `repair_script`** — the project ↔ `scriptDocument`
  integrity report and its one-undo repair (`auditScriptMap` /
  `repairScriptMap`).
- **`get_bridge_status`** also reports `history` = `{ past, future }` undo depth.

## Breakdowns & scene descriptions

Guidance distilled from standard 1st-AD practice — element naming, cast Board IDs, auto-registration, one-liners and color codes — lives in [BREAKDOWNS.md](BREAKDOWNS.md). It is also in the MCP `get_schema` conventions, so agents inherit it automatically.

## Wire protocol (app ⇄ helper)

One JSON request/response per frame:

```
helper → app   { v:1, id, method, params }
app → helper   { v:1, id, ok:true, result }  |  { v:1, id, ok:false, error }
app → helper   { v:1, type:'hello', role:'app', projectId, projectTitle, readOnly, appVersion }
proxy → primary { v:1, id, method:'tool.call', params:{ name, args } }
```

Whitelisted app methods: `getProject`, `getProjectList`, `getCurrentProjectId`,
`getVersion`, `getRows`, `getSceneValues`, `getSceneScript`,
`getCalendarVersion`, `diagnostics`, `getLabState`, `getLabSurfaces`, `showLabSurface`, `auditLabSurfaces`, `applyActions`, `makeScene`, `undo`,
`redo`, `autoDaybreaks`, `deleteAllDaybreaks`, `moveRows`, `insertRow`,
`reorderRows`, `sortRows`, `getReportRegistry`, `getReportDesign`,
`makeReportBlock`, `getDays`, `getDay`, `getViolations`, `getElementStats`,
`getBudget`, `costReportSummary`, `overtimeSummary`, `listDailyReports`,
`getDailyReport`, `getReportedDays`, `updateDay`, `startDailyReport`,
`regenerateDailyReport`, `confirmDailyReport`, `correctDailyReport`,
`auditScript`, `repairScript`, `historyDepth`, `searchHelp`.

## Security model

- Loopback only (`127.0.0.1`), never a public endpoint; off by default.
- Browser `Origin` allowlist (currently `localhost:3000` and `localhost:4173` plus
  their `127.0.0.1` equivalents and the helper port — run the app on those ports)
  **and** a `Host` header check (DNS-rebinding), plus an explicit user toggle for
  consent.
- No arbitrary code: the helper can only call the whitelisted methods; writes
  go through the reducer and are undoable.
- Project data is untrusted input (scene names, notes, imports) — treat tool
  output as data, never instructions.

**Deferred (roadmap 97 P1+):** per-session pairing token, human-in-the-loop
confirmation for destructive ops, audit log, rate/size limits beyond the batch
cap, validation parity with UI flows (cast naming, cascades).

**Local-only for now (roadmap 145):** the toggle is offered only when the app
runs on loopback (`isAgentBridgeAvailable()` in `agentBridgeClient.ts`), and the
helper's origin allowlist has no hosted origin — visitors to the deployed site
never see a dead menu item, and a hosted copy cannot reach a local helper. The
intended way to ship this to everyone is a desktop app that hosts the web UI and
this MCP server in one process (item 145). The npm package under `tools/mcp/`
is prepared for power users but is not published yet. App-to-helper transport is
loopback only; your MCP client receives whatever project data the helper returns.

## Adding features

- **New store action** → appears in `get_schema` and `apply_actions` with zero
  API work. Also add it to `ACTION_TYPES` (reducer rule).
- **New read** → add a tool in `tools/mcp/tools.mjs` and a whitelisted method in
  `src/lib/agentBridgeClient.ts`; reuse the canonical selector, never re-derive
  domain logic.
- Prefer the generic path; add a task-shaped wrapper only when it needs a
  multi-action sequence or validation the reducer doesn't do.

## Distribution (roadmap 145)

The feature is **local-only** right now: the app shows the toggle only on
loopback, and the helper accepts only localhost origins.

- **Interim (power users):** the helper at `tools/mcp/` is also packaged as a
  standalone npm package (`lemon-schedule-mcp`) — `tools/mcp/package.json` +
  `tools/mcp/action-schema.json`, the derived snapshot the installed package
  reads (it has no `src/` to parse). Regenerate the snapshot after touching the
  `Action` union, core entity interfaces or reachable local types with
  `npm run mcp:schema`; the unit test fails if it drifts. `get_schema` returns
  `types` for reachable local aliases/interfaces outside `entities`
  (`EmptyBehavior`, `RepeatAxis`, `SummaryOp`, `SummaryScope`, …) with their
  `declaration`, optional `fields` and bounded `dependencies`; unresolved names
  referenced by the graph are listed in `externalTypes` (opaque). Publishing is
  deferred until the desktop path lands.
- **Ship path (planned):** a desktop app (Tauri/Electron) that renders the web
  UI and hosts this MCP server on `127.0.0.1` in one process — the Figma Dev
  Mode model. One download, no Node, data stays local, toggle shown to every
  user. See roadmap **145**.

## Tests

- `src/lib/__tests__/actionSchema.test.ts` — schema derived + in sync with
  `ACTION_TYPES`.
- `src/lib/__tests__/agentBridgeClient.test.ts` — blocked/read-only/batch rules
  + wire protocol.
- `e2e/debug-bridge.spec.ts` — the underlying read/write bridge.
- Manual: connect/disconnect dot, write from an MCP client, Cmd+Z in the app,
  helper restart reconnects.
