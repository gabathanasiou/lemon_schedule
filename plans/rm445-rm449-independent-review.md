# RM-445 + RM-449 independent review

**Verdict: hold kit release and app wiring for two silent ID changes.** Inspector
entry gates look sound; the current MCP snapshot is in sync. The generic closure
claim needs narrowing or a parser fix.
The kit is unreleased; the editor host and line-panel work are still pending.
Reviewed app `fd02a493..8814f068`, kit `71252cb..cf45d4f`. UI repros below are
source traces, not browser runs. MCP probes ran in memory.

## Ranked findings

**High — continuing to type after a duplicate rename can silently drop an assignment.**
Kit `src/PickerField.tsx:773–799,572–587`, `src/pickerModel.ts:63–71,109–120`.
Repeat `playground/specs/searchable-dropdown.spec.ts:1624–1639`, but after seeing
`Pension, Pension, ` type a query for the next fringe. The first keystroke clears
all derived keys, reparses both unchanged labels as the first Pension, deduplicates
them and resets the selection. Pick Overtime and Tab: Health is now missing.
Keep IDs for unchanged generated segments when editing the query; test the final
IDs after another pick, not just immediate Tab.

**High — `skipComma` can add an unchecked ID even on cancel.**
Kit `src/PickerField.tsx:315–324,348–359,572–577`, `src/pickerModel.ts:66–70`.
With two Pension labels, only the second selected, open its no-comma picker,
edit and cancel. The generated last label resolves to the first ID, absent from
the draft, so it becomes a spurious live query. Tab commits both IDs.
Custom `formatEditing` text that isn't a raw key/label has the same ambiguity.
When text matches the generated snapshot, use its tracked query directly.
Cover a duplicate with only the *later* ID checked.

**Medium — Alt+Enter can assign instead of editing.**
Kit `src/SearchMenu.tsx:1111–1120,1155–1161`, `src/PickerField.tsx:738–748,758–769`.
Highlight a row for which the host returns `undefined` alongside editable rows.
Alt+Enter falls through to normal Enter, potentially selecting, creating or
committing. Consume the shortcut for an edit-enabled open panel even on a miss;
share the effective ID-mode gate with F2 and `aria-keyshortcuts` (lines 928, 967).

**Medium — maxed-out rows lose mouse access; disabled IDs still get actions.**
Kit `src/SearchMenu.tsx:540,576–594,1439–1441,1470–1473`.
At max, unchecked rows have `pointer-events-none`, so mouse enter cannot
highlight them to reveal the promised fine-pointer action. Meanwhile `disabledIds`
in standalone SearchMenu is passed to selection only, so those rows can get coarse edit buttons even
though explicitly disabled. Separate assignment capacity from explicit disablement;
keep hover active at capacity, guard assignment, and test both input modes.
PickerField already folds `disabledIds` into item flags at line 493.

**Medium — default expandable SearchMenu cannot reliably return focus.**
Kit `src/SearchMenu.tsx:682–690,713–722,731–746,1884–1892`,
`src/MorphFieldShell.tsx:189–200`. The first DOM match is the collapsed trigger,
now `tabIndex=-1`; the helper returns null without trying the expanded input.
F2 → Escape cannot return to typing; Tab prevents native traversal then does
nothing, and dialog close misses focus restoration. Prefer the actual input ref
or search usable fields before triggers. The standalone fixture uses inline mode
(`playground/src/sections/SearchSection.tsx:550–555`), bypassing this case.

**Medium — generic declaration scope and qualified names escape the graph.**
App `tools/mcp/actionSchema.mjs:372–375,402–426,473–475`.
In-memory Scene field `probe?: Probe<string>` with
`type Probe<TProbe extends Bound = Bound> = {v:TProbe; w:Namespace.Missing}`
and `type Bound = string` yielded no dependencies, external `TProbe`, no Bound,
and no opaque qualified name. The walk starts below the declaration, so its
parameters and constraints are skipped; nested mapped parameters do get scope.
Walk the whole declaration with scoped bindings, resolve namespace imports or
report opaque references, and add a synthetic fixture. No current snapshot drift.

**Low — custom SearchMenu rendering can put the action over content.**
Kit `src/SearchMenu.tsx:627–636,1478–1481`, `docs/PICKER-FIELD.md:201–207`.
A renderer that ignores `state.editSlot` gets no reserved space; the fallback
overlays the rightmost content. Require/document explicit placement or append
the slot automatically. PickerField already appends it (`:867–871`).

**Low — Help applies Inspector restrictions to the Library.**
App `src/components/help/BudgetHelp.tsx:316`, `budget/BudgetLibraryTable.tsx:204–211`,
`src/lib/glideShell.tsx:1311–1323`. Read-only Library Name cells still provide
the info callback and can open a read-only form. Scope “disabled” to Inspector.

**Low — prototype properties are false schema hits.**
App `tools/mcp/tools.mjs:542–549`. Direct `callTool` probe with
`names: ["constructor","__proto__","toString"]` returned three found entities;
JSON omits the function values and reports `{}` for `__proto__`. Use `Object.hasOwn`
on both dictionaries and test single and plural misses.

## What checked out and remaining limits

In-memory `buildSchema({force:true})` serialized exactly as `gen-schema.mjs`
matched the committed bytes: 144 actions, 59 entities, 91 types, `externalTypes: []`.
No snapshot rewrite or full suite run.

- App `tools/mcp/actionSchema.mjs:223–238,294–358,378–390,493–524` supports
  direct relative named and inline imports, preserves alias/union text, sorts
  deterministically and tracks declaration identity. The 80-dependency and
  600-visited-declaration limits silently truncate; the latter includes roots.
  Global fallback and name-keyed publication cannot disambiguate collisions or
  reliably resolve barrels. Add a diagnostic before relying on larger graphs.
- `tools/mcp/tools.mjs:642–688` retains ordinary single-name envelopes and default
  conventions; plural ordering, 1–40 validation, index, sections, suggestions
  and omission match API/README/report skill. Tests exercise representative
  types and snapshot parity; checking emitted edges cannot detect missing edges.
  `plans/mcp-review-445.md:159–164` overstates generic exclusion but correctly
  leaves validation, tokens/rendering, reads, status and matched experiment open.
- Inspector `src/components/budget/BudgetInspector.tsx:81–101,205,518–525,583–589,669–675`
  uses separate native info buttons, no trailing pencil. `BudgetTab.tsx:59–60,174`
  also passes lock state to the forms. Quick-create, exclusions and contributions
  are unchanged. `src/index.css:1017–1029` reaches nested fringe buttons and
  reserves 2.75rem on coarse pointers. The lane itself predates this diff.
- Kit source and dist declarations export the descriptor and helpers. The
  action layer is outside the listbox, clipped using scroller and sticky geometry.
  Primary activation remains separate. `SearchMenu.tsx:562–570,691–724,928–972`
  sets suspension before `open`, handles throw/rejection, clears pending on
  unmount and ignores late completion. PickerField guards blur/close/Escape;
  ordinary immediate duplicate Tab, single filter refresh and default button
  focus have meaningful fixture assertions.
- Smart selection includes the new helper; cap 171 → 177 matches six added
  cases. Coarse test `searchable-dropdown.spec.ts:1565–1592` checks size and
  selection but not open count, sticky scrolling, drag cancellation or ghosts.
  “Unavailable” resolves normally, not rejection. Add teardown/rejection and
  nested-modal Escape checks: window capture currently yields to the button
  before Radix document capture (`SearchMenu.tsx:938`, `PickerField.tsx:644`).

## Wiring gate

`docs/ROADMAP.md:1340,1600` and both plans correctly keep the items open.
Kit version and app pin are 0.2.29. The recorded baseline Glide Tab failure
was not independently rerun. Release/tag and pin bump alone are insufficient:

1. Fix the ID and keyboard paths above. Prove the real dialog does not destroy
   the Glide editor. `SearchMenu.tsx:1710–1715` protects its panel only;
   PickerField consumes pending internally (`:932`). Expose it or synchronously
   guard the host in `open()` and settle every exit, including teardown.
2. Carry IDs end to end through `src/components/EntityDropdown.tsx:230,374`
   and `src/lib/glideEditor.tsx:673`. Reconcile missing/renamed records before
   name-based creation; verify no extra assignment or undo on editor return.
   Then pilot Fringes before Groups, shared editor extraction and line-panel work.
