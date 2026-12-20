# lemon-schedule-mcp

Local [MCP](https://modelcontextprotocol.io) bridge for the **Lemon Schedule**
web app. Lets an AI agent (Claude Desktop, opencode, Cursor, Codex, …) read and
edit the project you have open in your browser.

> **Status:** repo helper works today; the npm package is prepared but **not
> published yet** (roadmap 145). Until then register the helper from the repo
> (`npm run mcp:install`, or point your client at
> `node <repo>/tools/mcp/lemon-mcp.mjs`). The app only offers the bridge toggle
> on loopback; shipping it to everyone is the desktop app.

## Use

1. Start the app on an allowed local origin — **`http://localhost:3000`** (dev)
   or **`http://localhost:4173`** (preview) — and open a project. Other dev
   ports are rejected by the helper's origin allowlist.
2. **File → Connect agent bridge** (the toggle is the consent).
3. Register the helper from the repo:

   ```bash
   npm run mcp:install
   ```

   Manual MCP client config (run from the repo root, or use an absolute path):

   ```jsonc
   {
     "mcpServers": {
       "lemon": { "command": "node", "args": ["tools/mcp/lemon-mcp.mjs"] }
     }
   }
   ```

   ```toml
   # Codex / ChatGPT desktop (~/.codex/config.toml)
   [mcp_servers.lemon]
   command = "node"
   args = ["tools/mcp/lemon-mcp.mjs"]
   ```

   > **Future (not published yet):** `npx -y lemon-schedule-mcp` is the intended
   > published package after roadmap 145; do not rely on it today.

4. Ask, e.g. *"break down scene 4 into props and wardrobe"*, *"add cast members
   ADA and GRACE and tag scene 1"*, or *"add 5 dummy crew to the grip
   department"*. Edits appear live and are undoable (`⌘Z`).

## What it gives an agent

Live tool discovery is authoritative (`tools/list`); the main areas are:

- **Reads:** `get_project`, `list_scenes`, `get_scene_script`, `get_schedule`,
  `get_days`/`get_day`/`get_violations`/`get_element_stats`, `list_entities`
  (cast, crew, locations, categories, day types, rules, reports),
  `get_budget`/`get_cost_report`/`get_overtime` (canonical computed budget,
  bounded pages opt-in), `list_daily_reports`/`get_daily_report`/
  `get_reported_days` (drafts + canonical review, history opt-in, paginated
  historical summaries), `get_versions`, `get_schema` (derived Action union +
  entity interfaces + reachable local types; `index:true`, batch `names[]`,
  suggestions, optional conventions), `get_report_registry`, `get_report_design`,
  `get_bridge_status`, `get_lab_state`/`get_lab_surfaces`.
- **Writes:** `apply_actions` (the same Action union the UI dispatches; one
  undo entry per default `atomic:true` batch — not a rollback), `make_scene`,
  `make_report_block`, `move_row`/`reorder_rows`/`sort_rows`/`auto_daybreaks`/
  `delete_all_daybreaks`/`add_row`, `update_day` (Day Manager day properties +
  call time), `start_daily_report`/`regenerate_daily_report`/
  `confirm_daily_report`/`correct_daily_report` (Daily Report lifecycle —
  confirm/correct clear undo history), `undo`/`redo`. Budget writes, daily
  report actuals/pay and Day Manager expenses/events stay on
  `apply_actions` + `get_schema`.
- **Skills in this repo:** `.opencode/skills/create-cast-members` (Board-ID
  cast recipe) and `.opencode/skills/author-report-designs` (Reports Designer
  free table, repeats, tokens, verification limits).
- **Receipts:** `apply_actions` returns `{ applied }` = submitted action count;
  verify targets by read-back (especially after timeouts/reconnects).
- **No render/preview tool** over MCP yet: read-back proves saved structure,
  not printed Values.
- **Bridge policy:** `LOAD` and `EMPTY_TRASH` are refused; writes are refused
  while offline/read-only (`diagnostics().readOnly`) or view-only
  (`canEdit === false`).

## Config

- `LEMON_MCP_PORT` — port to listen on (default `3939`).
- The helper accepts only local browser origins (`localhost:3000` and
  `localhost:4173`, their `127.0.0.1` equivalents, and the helper port) and
  checks the `Host` header (DNS-rebinding). A second helper instance proxies to
  the first instead of binding again.
- **Data flow:** app ↔ helper transport is loopback only; your MCP client
  receives whatever project data the helper returns (and a remote model's
  provider receives what you send it). The bridge is off until you enable it.
- The bridge is separate from the DEV/`LEMON_AGENT=1` debug bridge
  (`window.__lemonSchedule`); see `docs/API.md`.

## License

Apache-2.0
