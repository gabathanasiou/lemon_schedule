# Reports — Lego Context & Scoping (spec)

How nested repeats/tables/columns compose in the Reports Designer. Read this
before touching `resolveCollectionItems`, `ReportRepeatView`, `ReportTableView`
or the collection menus — this is the canonical model, don't re-derive it.

## 1. The context-passing contract

Every nested block receives, and must forward (containers pass-through):

| Prop | Meaning | Provided by |
|---|---|---|
| `item` | the parent repeat's current item | the parent repeat's loop |
| `parentCollection` | the parent repeat's collection | the parent repeat |
| `parentCategory` | category of an `elements` parent | the parent repeat |
| `outerItem` | the GRANDPARENT context — used by `scopedToParent` | the parent repeat passes its own `item` |
| `scopeFilter` | print scope selection | print dialog (top-level) |
| `aux` | counter index / page / pageSize / counterStart | repeat loop + page renderer |
| `showKeys` / `hint` / `onceTable` | view chrome | the renderer |
| `parentItems` | the parent repeat/relative's post-scope resolved list — the `relative` block slices it (roadmap 27) | the parent repeat/relative view (unchanged on split pages too: chunk parts slice the same view, never a re-resolve) |
| `itemIndex` | the current item's index in `parentItems` | same as above |

Rules:
- **repeat** = iteration container: provides `item`, passes `outerItem = item` to children, AND passes `parentItems` (its post-scope filtered list) + the current `itemIndex` to children.
- **relative** = mini-repeater: resolves `parentItems.slice(idx + offset, idx + offset + count)`, renders children once per sliced item with `parentItems` = the slice + the local `itemIndex` (relative-in-relative = offset composition). No collection of its own — the unit IS the parent's collection.
- **columns** = transparent layout container: forwards everything unchanged
  (`item`, `parentCollection`, `parentCategory`, `outerItem`, `scopeFilter`, `aux`, `showKeys`).
- **table** = data container: consumes the context to resolve its items/fields;
  has no children.

## 2. Scoping — `scopedToParent` (default ON, `!== false`)

A nested repeat/table can reduce its collection to the items that live in the
parent's context. The primitive for every rule:

```
parentScenesOf(parentItem)  →  the SCENES the parent item stands for
  day        → that day's scenes
  scene      → the scene itself
  element/cast → scenes containing it
  category   → scenes using that category
  crew       → none (no scene data — scoping is a no-op)
```

### Intersection (ancestor chain)

Every block receives the FULL ancestor chain (`ancestors`, nearest first;
`columns` passes it through untouched). Scoping **intersects** — a nested
collection keeps only items that live in EVERY rule-bearing ancestor's scenes:

| Nested collection | Scoped to ancestors = |
|---|---|
| scenes (+ scenesOf*) | in all ancestors' scenes |
| days (+ daysOfCast) | days of all ancestors' scenes |
| categories | present in all ancestors' scenes |
| elements / cast (+ elementsOf*) | attached to all ancestors' scenes |
| crew | no rule (global) |

So `Cast → Days → Scenes` gives "this person's scenes on this day". Shallow
chains (one ancestor) behave exactly as before.

### One Scope choice for element lists

An element repeat/table (`elements`, `cast`, `elementsOfCategory`) gets ONE
**Filters → Scope** picker — never a pair of checkboxes:

| Pick | List | Stored |
|---|---|---|
| `All elements` / `All cast` | the whole catalogue | `scheduledOnly: false` |
| `Scheduled elements` / `Scheduled cast` | elements with ≥1 scene row on the stripboard (roadmap 381 — the pre-2026-11-27 "used elements" behaviour, on demand) | `scheduledOnly: true` |
| `Elements in this day` / `Cast in this scene` / … | the ancestor intersection above | `scheduledOnly: false`, `scopedToParent: true` |

- An unscoped pick also writes `scopedToParent: false` where the parent option
  exists. **`elementsOfCategory` never writes it** — it is intrinsically
  contextual (typed-parent membership), so it offers only All/Scheduled and the
  category keeps binding the list (below).
- The parent option exists only where the block CAN scope to an ancestor:
  nested (a `parentCollection`) and rule-bearing (`NON_SCOPABLE_COLLECTIONS`
  and `CONTEXTUAL_COLLECTIONS` excluded).
- **The parent option wins while `scopedToParent !== false`** (undefined = ON);
  `scheduledOnly` only picks All vs Scheduled on the unscoped branch. One pick
  writes ONE patch (one undo entry). **No migration**: stored
  `scopedToParent`/`scheduledOnly` keep their exact meaning.
- Filtering runs after resolution/scoping, before `itemFilter` and print scope.
- Non-element collections keep their single "Only <items> in this <parent>"
  checkbox.

The category field **Element List (scheduled)** (`categoryScheduledItems`) is
the text/list flavour of the scheduled choice: same `outerSceneScope` rule,
unused elements dropped, labels in Board-ID order.

**Typed-parent children are membership, not an intersection.** A `categories`
repeat's `elementsOfCategory` rows are that category's elements: the category's
OWN scene union never filters them (elements not placed on the board must still
list — intersecting them with the category's scenes used to drop every unused
element). Outer day/scene/element ancestors still intersect normally. The
category **Element List** field (`categoryItems`) follows the same rule through
`aux.outerSceneScope` (the scope ABOVE the current item): top level = the full
catalog; inside a scene/day chain = only that scene's/day's elements. An EMPTY
scope set is an empty chain (renders nothing) — never "unscoped".

**Scheduled filtering lives on the Scope choice** (roadmap 381): it is one
block-level filter in `resolveCollectionItems`, applied after ancestor scoping
and before `itemFilter`/print scope — never in a view.

**A table row is an ITEM of the block**, not the block's own item. Row reads use
the block's full ancestor scope (`rowScopeAux`), so a Categories table inside a
Scenes/Days repeat narrows each row's Element List to that scene/day. Per-item
tables are only those whose effective collection IS the parent item type; an
explicit different collection under a contextual-less parent resolves normally.

**An Advance replaces its parent's current item** in the chain
(`[target, ...ancestors.slice(1)]`): the target is a sibling, not a descendant.
Lookup targets are read with the containing block's outer membership scope
cleared (`lookupTargetAux`) — `scopeLookupTarget`/`chainSceneScope` already
reduced them. An EMPTY scope (an empty day, an unused element) reduces to an
empty union, never the global item. The Call Sheet's dissolved `days` repeat
passes the day as an ancestor, so nested containers see the same chain as print.

**Crew under a day ancestor is the day's assigned crew**, resolved through
`crewOfDay` — a global `crew` table inside a Days repeat lists the people on
that day, not a position→category guess (category-less roles such as producer,
ADs and camera used to vanish). `crewOfDay` itself is NON_SCOPABLE and is never
re-scoped; without a day ancestor, `crew` keeps its roadmap-11 scene rule.

## 3. Contextual collections (defaults)

`contextualCollectionsFor(parent)` picks a smart DEFAULT when a new table/repeat
is dropped in a parent (via `tableItemCollection`):

| Parent | Default contextual collection |
|---|---|
| days | `scenesOfDay` |
| scenes | `elementsOfScene` (Shape A — the scene's breakdown elements; optional category filter) |
| elements | `scenesOfElement` |
| cast | `scenesOfCast`, `daysOfCast` |
| categories | `elementsOfCategory` |
| crew | none (per-item) |

These are menu shortcuts AND defaults; the Scope control is hidden for them
(they're structurally scoped) and offered for explicit base-collection
selections (scenes / days / elements / categories / cast / crew — the element
lists get the Scope picker, the rest their "Only … in this …" checkbox). The
Repeat over menu lists the parent's contextual collections ahead of the base
ones — e.g. a repeat dropped inside a `categories` repeat can select "Elements
(of this category)" to iterate every element of the parent's category (not one
fixed category).

## 4. Summary tables (`onceTable`)

A **table nested in an `elementsOfCategory` repeat** whose effective collection
matches the parent is a SUMMARY: it renders ONCE per category, listing all of
the category's elements. This is the only `onceTable` case — do not broaden it
(a same-collection table in a scenes/crew repeat is per-item).

`columns` is a transparent layout wrapper: a summary table inside one keeps the
summary semantics and the WHOLE columns child moves to the once area (its table
is still marked `onceTable`). Detection lives in ONE helper — `summaryTableIds`
(`lib/reportBlocks.ts`) — used by `ReportRepeatView` (print/preview) and
`ReportDesignerCanvas` (canvas). Pagination: the summary's height folds into the
repeat's LAST content unit, and `showOnce` (chunk body / nested
`FragmentPartUnit`) tells the chunk holding that unit to render it — so a SPLIT
last item keeps its summary (roadmap 377).

## 5. Ribbon block (context-driven, no modes)

The ribbon has NO mode dropdown — it renders from the Lego context:

| Context | Renders |
|---|---|
| inside a Scenes repeat (item = scene) | that scene's strip |
| inside a Days repeat (item = day) | the day's boxed section (always bordered) — daybreak halves when `ribbonDayBreaks` |
| day section with an element/cast ancestor | the day's strips FILTERED to that person's scenes ("personal scenes within this day") |
| anywhere else at top level | the full schedule in stripboard order (daybreak halves + strips + notes/breaks); empty schedule shows a hint |
| inside elements/categories/cast/crew item | nothing |

Person-filtered chains: `Cast → Days → Ribbon` = each cast member's workdays,
each showing the full day section with only their strips.

## 6. Full chain example (what the user can build)

```
Repeat over Days                          item = day D
  └─ Repeat over Cast  Scope: Cast in this day     (scoped: cast working D)
      └─ Table over: Scenes (of this cast member)  (this person's scenes ON that day — intersection)

Repeat over Scenes
 └─ Table over: Elements (of this scene)  ☑ Category: Props → just this scene's props

Repeat over Cast (person P)
 └─ Repeat over Days  ☑ Only days in this element  (P's workdays)
     └─ Ribbon                                   (full day section, only P's strips)

Repeat over Days
 └─ Repeat over Categories ☑ Only categories in this day
     └─ Table over: Elements (of this category)   (elements of that category on D)
```

## 6. Gotchas

- Defaults are ON (`scopedToParent !== false`, `skipEmptyCategories !== false`,
  `showBorders !== false`) — matching the checkbox semantics in the toolbar.
- `elementsOfScene` with no category = union across ALL categories; with a
  category = that category's elements (the "just the props of a scene" case).
- The print scope filter (`ReportScopeFilter`) is orthogonal to Lego scoping:
  it's per-collection include lists from the print dialog, applied on top.
- Per-item tables (crew parents, same-collection scenes tables) render the
  parent item as a single row — Counter uses the repeat index, not the row.

## 7. Lookup refs in context (roadmap 195)

A `@item.` reference is a Lego participant too — it resolves against the
containing chain, not against its own authored position:

- **Offered list** — `lookupAttributeFields` (`lib/reportTokens.ts`) = the
  target's OWN item scope: `fieldsForScope` for its collection/category minus
  the identity field, the document-wide GLOBAL divider (production/project/
  document never read the item) and smart fields where the item kind can't
  read them (crew/locations/rollup types). A day ref offers the days palette
  (smart fields, locations, per-day breakdown attributes); a cast element adds
  the cast identity fields.
- **Resolution** — `scopeLookupTarget` (`reportTokens.ts`) applies
  `aux.sceneScope` (the ancestor intersection) to the target before the field
  reads it: a category ref's Element List/counts reduce to the scoped scenes
  (shares `unionSceneFieldParts` with `dayBreakdownValue`, so
  `@Props.Element List` inside a days repeat ≡ `{{props}}`); an element ref's
  attached scenes/scene count/pages reduce to its scoped scenes; day-list
  timeline attributes stay element-wide. No scene scope (top level, or a
  non-rule-bearing chain like a crew repeat) → the global item.
- Cellref pins (`cellref….<field>`) resolve through the same scope.
- **Chained navigation (196 — LOCKED behind `CHILD_NAVIGATION_ENABLED` in
  `reportLookup.ts`; unlock = roadmap 215)** — a reference can walk to children:
  the path lives in the token (`lookup.…nav:<encoded JSON>`, `LookupPath`), and
  the `.` stage offers the child steps (`referenceOffer`): day → scenes,
  element/cast → scenes, scene → elements, category → elements, crew →
  categories (`navChildItems`; crew→categories = the categories present in the
  member's scenes). `→ First/Last` + specific children by name (element
  children name their category, e.g. "Elements · Sets"); picking one inserts a
  chained chip that suppresses its anchor and anchors the next `.` stage. A
  chain resolves against its OWN path ancestors (`chainSceneScope` — the
  intersection of every path item's scenes), so
  `@EDITH.Categories.Wardrobe.Element List` scopes the category to EDITH's
  scenes and the containing block's `aux.sceneScope` never leaks in.
  Locations/location types/day types have no child steps. Locked = the picker
  hides the steps; grammar + resolution stay live and tested.

## 8. Field scopes (picker gating)

Scope gates **pickers only** — values resolve through the field map regardless
(`fieldValueSafe`), so a saved design always renders. ONE collection→field-scope
map feeds every picker: `fieldScopeFor` (`lib/reportLookup.ts`), consumed by
`fieldsForScope` (internally — raw callers are safe) and by
`tableFieldScope(block, parent) = fieldScopeFor(tableItemCollection(block, parent))`
(the block's EFFECTIVE item collection: contextual defaults resolved, explicit
nested picks respected — a Days table under a Scenes repeat offers day fields).

| Collection | Field scope |
|---|---|
| scenes / scenesOfDay / scenesOfElement / scenesOfCast | `scenes` |
| days / daysOfCast | `days` (+ Breakdown-union + locations admitted) |
| cast | `cast` **+ `elements`** (cast items ARE element infos + ID/ID&Name) |
| elements / elementsOfCategory / elementsOfScene | `elements` (+ `cast` when category `cast`; `elementsOfCategory` always, its category is per-iteration) |
| locationsOfType / locationsOfDay | `locations` |
| dayTypesOfElement | `dayTypes` |
| crewOfDay | `crew` |
| elementCallsOfDay / departmentCallsOfDay | themselves |
| budgetCategories / budgetAccounts / budgetLines / budgetLinesOfAccount | `budget` + `budgetKinds` (category/account/line fields); `tableFieldScope` returns the RAW budget collection so the picker can filter |
| everything else | itself |

**Budget nesting (roadmap 363):** the budget collections form a direct record
chain, not a scene rule — a nested Budget Accounts repeat narrows to the parent
category and Budget Lines narrows to the category/account. Menus gate budget
collections to the top level or their own hierarchy; `@` also lists budget
categories/accounts/lines (stage 2 offers only item fields). A print budget
scope rebuilds `ctx.budget` from `computeBudget(project, { filter })`, so nested
repeats and `budgetTable` blocks share the same subset and recomputed totals.

Plus always: `production` / `project` / `document` / `smart`.

Surfaces and their scope source:

- Palette + block context menu: the designer's `insertScope` — a selected
  repeat/table stands for `tableItemCollection(block, parent)`; otherwise the
  selection's parent collection.
- Table column / rows-mode header / Filters' Add-filter pickers: `tableFieldScope`
  (same for the floating chrome and the docked inspector).
- Field blocks / text blocks / free-table cells (`{{}}` + `@` suggestions):
  `fieldsForScope(parentCollection, parentCategory)` — the block's CURRENT item
  is the parent repeat's item.
- `@` stage 1 (item list) is context-free (`buildLookupTokens`); the `.` stage
  after a reference/cellref chip uses the TARGET's own scope
  (`lookupAttributeFields`) — references exist only for `LOOKUP_SPECS`
  collections (cast refs ride `elements` + category `cast`).
- Day-scoped grid blocks (`callTimes`/`crewTable`) are allowed in any day
  context (`fieldScopeFor(scope) === 'days'`), `daysOfCast` included.

