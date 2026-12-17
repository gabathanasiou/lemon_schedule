# RM-445 + RM-449 — round-two verification

**Verdict: hold kit release and app wiring. Both exact duplicate-label repros
are fixed, but typing a separator still changes IDs.** Reviewed app `8814f068..HEAD`
and kit `cf45d4f..70d43fb`. UI evidence is source and assertion tracing.

## App checks

- `tools/mcp/tools.mjs:542–550` uses own keys on both dictionaries.
  `src/lib/__tests__/actionSchema.test.ts:146–157` checks single errors and
  plural unknowns for constructor, __proto__ and toString.
- `actionSchema.mjs:442–465` binds declaration parameters before visiting
  constraints, defaults, properties and heritage. The fixture at test lines
  106–144 actually builds a temporary project, exercises `buildSchema`, checks
  Bound, Thing, both opaque names and absence of TProbe, then restores the cache.
- In-memory forced build, serialized as `gen-schema.mjs`, matched committed
  bytes: 144 actions / 59 entities / 91 types / `externalTypes: []`.
  Index/suggestions (`tools.mjs:491–506`) enumerate own keys, not inherited ones.
- `BudgetHelp.tsx:316` correctly scopes the lock to Inspector. Library Name
  keeps its action even when read-only (`BudgetLibraryTable.tsx:204–212`;
  `src/lib/glideShell.tsx:1311–1324`). More precisely, hover reveals the
  control; activating it opens inspection.

## Ranked remaining findings

**High — a typed comma still silently loses or swaps an unchanged assignment.**
Kit `src/PickerField.tsx:801–825,840–847,586–601`; `src/pickerModel.ts:63–71,109–120`.
Repeat `searchable-dropdown.spec.ts:1662–1672` but type `Overtime,` instead
of clicking Overtime, then Tab. On the comma the last separator moves. The
handler clears tracked keys, reparses both Pensions as `pension`, dedupes,
and commits `pension, overtime` without `health`. Even simpler: in the new
later-only skipComma case (`:1676–1704`), append `, ` to `Pension` to start
another pick. `health` becomes `pension` before that pick. Deleting the
trailing separator then Tabbing, or editing an unrelated earlier segment,
also reparses unchanged duplicates. This is residual round-one data loss.
Preserve IDs per unchanged segment, promote only the query on delimiter
insertion, and retain the last ID on delimiter removal until its text changes.
Test committed IDs for typed comma, backspace and an earlier-segment change.

**Medium — explicit `item.disabled` is still assignable by keyboard.**
Kit `src/SearchMenu.tsx:496–509,535–545,995–997,1024–1045,1178–1184,1465–1499`.
With `{id:'health', disabled:true}` and no `multiple.disabledIds`, arrow
to Health and press Enter. Single calls `onSelect`; multi below max toggles.
Pointer CSS and lane filtering work, but `canToggle` only knows the ID list;
the option also lacks `aria-disabled`. This predates the fix but contradicts
`docs/PICKER-FIELD.md:192–197`. Guard `activate` before recording activation,
union disabled item IDs into selection for bulk actions, and expose either
block via ARIA. Test Enter and select-all with just the item flag.

**Medium — PickerField text commit bypasses capacity and disabled IDs.**
Kit `src/PickerField.tsx:528–544,586–601,953–962`. With `max={1}`, Pension
checked, type `Health` after `Pension, ` and Tab. The new tracked-query path
appends the known key even with `allowFreeText={false}`. Both IDs reach
`onChange`; likewise Health alone in `disabledIds` does not prevent adding
it via text. The old parser also lacked these guards. Apply selection rules
to typed additions before publishing/creating, preserving existing locked keys.
Test Tab and blur separately from guarded standalone row activation.

**Low — opaque qualified references are still incomplete.**
App `tools/mcp/actionSchema.mjs:450–464,513–514`. In-memory source probe:
`import * as Map from "some-package"` with `missing: Map.Missing` and
`m(): Namespace.Missing` on a reachable generic interface emitted neither;
`normal: NS.Missing` did appear. The builtin filter swallows qualified names
with builtin roots; interface traversal skips methods and index key types.
Filter only bare builtins and visit each complete member with declaration
scope. Direct relative `NS.Thing` and qualified heritage use the intended
module lookup (`:366–380,416–425`); it indexes declarations, not actual
exports, so private names and re-export aliases remain a parser limitation.

**Low — prototype-safe lookup does not extend to graph publication.**
App `tools/mcp/actionSchema.mjs:500,538,559`. Same probe: `type toString =
string` referenced by Probe appeared in dependencies but not as an own type.
Use null-prototype dictionaries and own-key publication checks. This does
not invalidate the single/plural lookup fix for genuinely absent names.

## Kit checks and claim reconciliation

- `PickerField.tsx:319–374,794–823`: unchanged comma prefix plus query keeps
  IDs; rebase carries that query through a rename. Untouched custom formatting
  and skipComma use the snapshot, not the label. The tests at `:1662–1704`
  really pick after typing and check three final IDs, then separately verify
  later-only cancel with zero commits. Empty draft/no comma uses normal parsing;
  strict unknown-only text restores prior values and deliberate empty clears.
  `uppercase` can still change a mixed-case prefix before comparison (`:794`);
  custom formatters should supply the append separator (`recordEdit.ts:66–73`).
- `PickerField.tsx:299,746–765,972–975,1011` shares the ID gate. Both handlers
  consume no-editor Alt+Enter (`SearchMenu.tsx:1126–1143`); assertions at
  spec `:1541–1549,1582–1589`. The rejection fixture really rejects
  (`SearchSection.tsx:630`); spec `:1484–1492` checks focus and continuity.
- Standalone `multiple.disabledIds` blocks edit and toggle; max permits hover
  but blocks additions (`SearchMenu.tsx:583–605,1027,1465–1502`;
  `selection.ts:282`). ARIA alone doesn't suppress real clicks; the handler
  does. Spec `:1706–1755` forces blocked row click/tap, not the lane actions;
  it checks desktop hover and iPad lane absence. No browser rerun here.
- `SearchMenu.tsx:695–769` prefers the live input and uses it for Escape,
  settlement and neighbor traversal. Spec `:1756–1781` exercises expandable
  cancel, F2/Escape and Tab to the next field, not merely back to the input.
- `SearchMenu.tsx:1504–1516` appends one slot after all custom content,
  including PickerField badges/trailing content (`PickerField.tsx:914–924`).
  Default face puts it after the name. Docs `:202–210`, `dist/SearchMenu.d.ts`
  and source/dist index descriptor and helper exports agree.
- Kit hygiene script reports 21 specs / 180 tests, exactly at cap. The plan's
  “4 new cases” is three new test declarations plus expanded existing cases.
  `docs/ROADMAP.md:1340,1600` correctly keeps both open; qualify the ID and
  opaque-name claims above. Kit and app pin are still 0.2.29. Keep host
  suspension, stable-ID wiring and coarse gesture checks as release gates.
  Historical suite results were not independently rerun.
