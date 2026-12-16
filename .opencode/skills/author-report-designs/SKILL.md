---
name: author-report-designs
description: Author Reports Designer designs (call sheets, tables, repeats, free tables, scoped tokens) in Lemon Schedule over MCP using get_report_registry, get_report_design, make_report_block, apply_actions and read-back verification. Use when asked to create or edit a report design, table, repeat or report formula/token.
---

# Authoring Reports Designer designs (MCP)

Use `apply_actions` as the only mutation path (`ADD_REPORT_DESIGN`,
`UPDATE_REPORT_DESIGN`, `UPDATE_REPORT_PAGE`, etc.). `get_report_registry` is
the live vocabulary; `get_schema` gives payload field names.

## 1. Decide what the producer wants

Ask which output is wanted:

- **Collection table** (`type: "table"`, `collection: "scenes"`, columns with
  `field`) — one row per collection item with bound fields.
- **Free table** (`type: "table"`, `custom: true`, `customRows: [{ id, cells }]`)
  — literal rows × columns of rich text / tokens. Free mode overrides collection
  resolution.
- **Free table repeated in context** — put the free table inside the parent
  repeat's `children`, not beside it.

Read:
- `list_entities({ kind: "reports" })` for design ids and the active id;
- at most one related seed template if useful (`get_report_design`);
- `get_report_registry()` once and retain only the collections/fields you need
  (`scope`, `contextual`, `typedChildOf`, `multiValue`, `dayList`);
- `get_schema` only for the shapes you use — batch them with
  `names: ["ADD_REPORT_DESIGN", "ReportBlock", "ReportSummary", "SummaryScope"]`
  (up to 40 names, per-name misses/suggestions) and pass `conventions: "none"`
  on follow-ups; reachable local aliases/unions are published under `types`.

Existing edits: read the target design first and preserve siblings,
header/footer and IDs. `UPDATE_REPORT_DESIGN` is not a generic name/page patch.

## 2. Build bottom-up with `make_report_block`

`make_report_block({ type, block })` returns a block with type defaults and a
fresh block id. It does **not** recursively allocate ids for supplied nested
columns/rows — give each nested `columns[]` and `customRows[]` entry a unique
stable id you allocate, and use the returned block.

Example **partial free-table input**:

```jsonc
{"type":"table","block":{
  "custom":true,"showHeader":true,
  "columns":[
    {"id":"sceneCol","field":"","label":"Scene","width":50},
    {"id":"copyCol","field":"","label":"Check","width":50}
  ],
  "customRows":[{"id":"sceneRow","cells":["{{sceneNumber}}","{{cellref.rel.-1.0}}"]}]
}}
```

Block types are listed by `get_report_registry().blockTypes` (includes
`budgetTable`); `make_report_block` accepts any advertised type. Free-table
cells are strings/rich text, not nested blocks — nested blocks belong in a
repeat's `children`.

## 3. Compose the tree

Proposed fixture shape (verify registry field scopes first):

```text
repeat(collection:"days")
  field(field:"dayLabel")
  repeat(collection:"scenesOfDay", scopedToParent:true)
    text(text:"Cast: {{cast}}")
    table(custom:true, customRows:...)   // one grid per scene
```

- Use `children: [returnedBlock, ...]` on each repeat.
- **Tokens supported by the app** (see `docs/REPORTS-TOKENS-AND-TABLES.md`):
  - field interpolation `{{field}}` in the current scope;
  - item/path lookups `{{lookup.<collection>.<field>.<encoded id>}}`;
  - absolute/relative cell references `{{cellref.<rowId>.<colId>}}`,
    `{{cellref.rel.-1.0}}`, pinned attributes on a one-item lookup;
  - structured `summary.` tokens (`count` / `sum` over a collection/rows/
    `parentRows` context) composed via the app's canonical summary helpers.
- Arbitrary arithmetic expressions (e.g. `=A1+B1`) are **not** supported in the
  report contract; `=` in the UI is a cell-reference picker, not stored.
- Contextual fields (`scopedToParent: true`, `contextual` registry entries)
  only resolve inside the correct parent/ancestor context. A fixed lookup is not
  a current-scene field; missing/cyclic references render errors, not blanks.
- A collection summary is not automatically a per-day count; `parentRows`
  requires a real supplied row context. Test a known scoped aggregate before
  promising it.

## 4. Save and verify

Submit one default `apply_actions` batch:

```jsonc
{"atomic":true,"actions":[{"type":"ADD_REPORT_DESIGN","payload":{"name":"MCP Exercise Report","page":"portrait","blocks":[outerBlock]}}]}
```

Then:
- diff report IDs; retrieve only the new design;
- assert expected mode (`custom:true` + `customRows` for a free table),
  placement (children of the repeat), unique IDs, row width, reference targets,
  field scopes and untouched seed designs;
- `apply_actions` returns `{ applied }` = submitted count, not a per-action
  receipt; on timeout/disconnect reconcile by read-back before retrying;
- there is **no report preview/render tool** over MCP today. A saved tree or
  read-back proves structure only — mark rendered Values/print output
  **unverified** unless an independent observer inspects the app. `get_day` /
  `get_days` are the oracle for expected membership, not proof of printing.

Report unsupported operations honestly (e.g. arbitrary formulas, nested
repeaters outside supported contexts, preview). Do not claim a free table when
you saved a collection table.
