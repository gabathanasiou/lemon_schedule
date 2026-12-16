# RM-449 · Editing a definition while picking a value

**Decision: pilot Fringes, then Groups. No universal dropdown action.** Offer one opt-in `(i)` beside the name only where a real record has a dedicated editor and the picker can preserve unfinished choices. The row still assigns; the icon edits the shared definition, even for an unchecked row. Never put trash in a picker. Keep the owner's Library reference (Fringes, Groups, Markups: `kitActionFieldCell` + `info` beside Name, red trash at the far edge) intact. Translate Glide selection to the **one active row**, not every checked value.

## Three placements, in order

`[ ]` is membership, `(i)` opens the named editor, blank space reserves the same lane. Right columns never jump. Examples are illustrative.

```text
1  Line > Fringes                         narrow / touch
   [x] Pension                5%          [x] Pension (i) 5%
 > [ ] Health       (i)       8%          [ ] Health  (i) 8%
   Edit fringe: Health -> shared Health editor; Pension stays checked.

2  Line > Groups                          narrow / touch
   [x] # Exterior                         [x] # Exter… (i)
 > [x] # Second unit (i)                  [x] # Second…(i)
   Edit group: Second unit -> group editor; neither assignment removed.
   Units contrast:   Day    Week    Flat  (plain choices; no icon)

3  Future: dedicated element lookup        narrow / touch
   Cast                                   Cast
 > 2. MARY           (i)    performer      2. MARY     (i)
   + Create …                             + Create …
   Edit cast: 2. MARY -> Element View; never insert 2 into the scene.
   Today: keep inline entity suggestions clean; use the manager's View.
```

If touch targets cannot fit, move the action outside the list to a labelled command for an unambiguous current record, or omit it. Never require a first tap to reveal, long press or swipe.

## Architecture verdict · 16 Dec 2026

**Tonight, app only:** keep Library as the editing destination. A labelled “Edit fringe: Health…” beside an already-applied, individually identified record in the line panel is feasible after sharing the modal host. A separate “Manage fringes…” link can navigate to Library from a settled field, if navigation is safe. Neither is an inline dropdown action. Do not route away from a dirty editor. No production-quality inline pilot on the installed API. The first **dropdown** target is the Budget sheet, not the line modal: the latter's Fringes control is an always-visible Checklist.

**Kit work:** opt in at the record layer of SearchMenu and forward through PickerField. Give Checklist a separate sibling-button layout only if the line panel needs parity. Do not retrofit every DropdownItem. Use the same visual language as Library, not the Glide canvas renderer in a DOM menu. App owns record identity, permission, the real editor, consequences and undo. Kit owns layout, gesture arbitration, focus, pause/resume and accessible semantics. The rule is **one durable definition + one meaningful editor + safe return**, not “anything with an ID”.

### Evidence and boundary

Static review of the app and `node_modules/@gabriel/ui-kit/dist` (app pin `v0.2.29`); line anchors refer to this checkout. No interaction or assistive-technology results claimed.

* `DropdownItem.d.ts` already has `rightAction`. In `index.js:2298–2351` multiple rows can be `menuitemcheckbox`; the action is a titled **span firing on pointerdown**, suppressing propagation and follow-up click. That can open during a scroll and offers no independent keyboard stop. Not the proposed contract. `DropdownMenu.d.ts:214–259` distinguishes multiple commit from ItemManager's rename/duplicate/delete lifecycle.
* `SearchMenu.d.ts:118–165`: leading/empty/footer actions are commands, field actions belong to the input, `renderItem` replaces content. `PickerField.d.ts:52–54` also offers rendering, not an independent activation or suspension channel. Bundle `index.js:12697–12726,12808ff` uses active descendants and options. A nested button, injected HTML, absolute overlay over the row, or stopping click alone cannot solve focus, blur, draft or listbox semantics. `Checklist.d.ts` exposes toggling, not a second target.
* `BudgetLibraryTable.tsx:205` and `BudgetGrid.tsx:899ff` are the visual reference. `BudgetLibraryView.tsx:245–280,1415–1443` owns editing IDs and mounts `BudgetFringeFormModal` (patch on Save) and `BudgetGroupModal` (updates and confirmed delete). They are not global commands today. Reuse these paths; no duplicate definition forms.

## Decision matrix

Paths below are relative to `src/components/` unless specified. “Pilot” means after the kit contract and host tests, not enabled by default.

| Surface / actual control | Decision | Reason and gate |
|---|---|---|
| `budget/BudgetGrid.tsx:347–362,730–749` Fringes, multi entity | **Pilot first** | Inspect rate and edit without leaving a line. Preserve per-line `+ amount · definition` from computeBudget, never calculate in the row. Wire the per-row override as well as fallback. Stable ID required; disable for range fill, free-text candidates and locked contexts. |
| Same grid, Groups | **Second** | Name/colour can be corrected without unassigning. Only real editable groups; exclude rollups, pseudo rows and placeholders. Shared updates may affect many lines. |
| `budget/lineModal/LineAdjustmentsPanel.tsx:44–131` | Fringes: sibling action candidate. Groups: defer | Checklist toggles directly; distinguish directly selected from group-derived costs. Groups uses `DropdownMenu multiple`, with colour and selected summary. Prefer an action beside a named summary entry over `rightAction`; migrate only if the same commit/cancel behaviour survives. |
| `budget/lineModal/LineGeneralPanel.tsx`, grid `unit`/`cur`, Library basis unit, base currency and group references | **No** for units/currencies; defer cross-editing Library references | Grid enums are names/codes. Flat fees, schedule conversions, FX overrides and base changes have distinct consequences. `BudgetLibraryView.tsx:814ff` already plans unit changes across versions. No equivalent simple editor; send users to Library. Avoid editor → related editor → original editor loops. |
| `budget/BudgetInspector.tsx:470–594,835–851` | **Best app-only first step** | Already checkbox lists with a Pencil for “Edit shared fringe” and form state. Replace that pencil, don't add a second button; move to the Name lane. Give real Groups the same sibling action. Preserve exclusion labels, contribution/rate, quick create and checkbox hit area. No dropdown change required. |
| Library Fringes/Groups/Markups vs Globals/Units/Currencies | **Keep reference** | Info beside Name for modal-backed records only; red trailing trash still means delete there. No inference that every markup calculation choice or editable inline cell needs an editor. |
| `EntityDropdown.tsx:369`, `AutocompleteDropdown.tsx`, `SelectDropdown.tsx`, `production/day/GroupedSelect.tsx:92` | **Default off** | Text, comma segments, create, chips, keyboard traversal and removal take precedence. Only explicit stable-record adapters qualify. No action on chip ×, clear, select-all, header, create, empty or disabled rows. |
| `ElementManager.tsx:691`, `elements/LinkRow.tsx`, Scene Sheet, rules, events, colour conditions | **Future dedicated lookup only** | Reuse `elements/ElementViewModal.tsx`, never fork. Keep manager View, link/unlink and merge separate. Inline tagging could create a cast member on blur or change a rule. Never open recursively from Element View. |
| `location/LocationSearchMenu.tsx`, Day `sections/DayDetailsSection.tsx:249,270`, `LocationsSection.tsx:262`, `CrewRosterEditor.tsx:430,662` | **Conditional later** | A settled master location or Report To could benefit from correcting an address. Require a real DB record editor and return path first. Preserve grouped `locationOptions`, new location, custom/inherited values and search. Geocoder results in `LocationPickerModal.tsx:331` are not saved records. |
| Crew/Locations managers, `managers/useManagerSearchJump.ts`, crew role/department pickers, `crew/CrewLinkManagerModal.tsx` | **No** | Jump already lands on the editable record. A role is not a person; editing the department/template while staffing or linking changes the scope. Keep grouped results, bulk add and removal clear. Consider a person-details action on the assigned roster row instead. |
| Day `DayPicker`, `DayElementAddMenu`, `CopyDayModal`, `CallTimesSettingsModal`, agreement targets | **No** | Navigation, batch add, source selection and policy scope. Editing a definition while applying it risks unintended bulk effects. |
| Reports `FieldPicker`, `CollectionMenu`, `ReportSourcePicker`, `blockControls.tsx:193`, style/format controls | **No** | Insert token, choose collection, filter, drill down or format. No independent editable record; chevrons, checks and previews already carry meaning. |
| `ItemManagerDropdown` in `budget/BudgetVersionMenu.tsx:36`, `schedule/ScheduleToolbar.tsx:111`, `CalendarTab.tsx:1252`, `RibbonTab.tsx:611`, `reports/{ReportDesigner,TextStyleMenu,blockControls}.tsx` | **No additional info** | Management already has its own action grammar. Switching, renaming, duplicating and deleting are not “open properties”. Preserve active selection, protected entries and existing confirmations. |
| Plain commands, sort/filter, nested menus, sharing, trash, bulk SearchMenu | **No** | Commands already perform the action. A second target competes with submenu navigation, permission changes, restore, or the sole bulk confirmation. |

## Interaction contract

1. **Rest and reveal.** One fixed slot immediately after the name, before secondary amounts, check or disclosure. Neutral kit info glyph, tooltip “Edit shared fringe: Health”, never red. Reserve width across eligible rows; no shifts, wrapping changes or moving targets. The rest of the row remains the normal selection target, including the unused slot when unavailable. Fine pointer reveals on row hover (keep it while crossing into the button); keyboard reveals on keyboard highlight or focus-within with a visible focus ring. An automatic initial search highlight need not light up as pointer hover. Checked tint and tick remain independent. No invisible active button over text. Truncate name with full accessible label; retain essential price information, move secondary detail to line two at narrow widths if needed.
2. **Touch and pen.** Always visible from first paint in touch mode; target about 44 CSS px square, enlarge row at layout time, not on contact. Do not gate ordinary hover CSS on `(hover:hover)`; no geometry change on iOS hover/active. First tap on name toggles once; first tap on icon opens once. Separate hit boxes and gesture ownership from pointerdown through release. Use kit `coarseItemTap` for coarse pointerup, movement/cancel and ghost-click suppression (`isGhostClick`); scrolling from the icon, dragging off or releasing over its neighbour does nothing. Fine pointer uses normal completed click; allow keyboard-generated activation. Never open on press-down or let a synthetic click hit the newly exposed modal/row. No long-press conflict with context menus, swipe conflict with scrolling or two-tap reveal.
3. **Keyboard and semantics.** Keep unmodified combobox typing, IME, Left/Right caret, Up/Down navigation, Enter pick, existing Space behaviour, Escape and Tab/Shift+Tab exits. Proposed **Alt+Enter** on an eligible highlighted record edits; intercept before Glide/parent handlers, never during composition. Expose the shortcut in visible hint text and `aria-keyshortcuts`; don't rely on it alone. For the pilot keep the listbox: render a single active-row native `button type=button` as a DOM sibling **outside** the listbox, visually aligned in the reserved slot. Make it reachable via an advertised F2 focus transfer; Enter/Space activates, Escape returns to input, Tab follows normal field exit. Track the active ID across input → button and pointer transfer; no blur commit. For persistent touch lanes provide sibling controls in a parallel labelled actions container aligned to visible rows; keep focus order and scroll in sync. If accessibility or geometry tests fail, use **one visible external “Edit highlighted …” button** instead; do not ship a brittle overlay. A true two-cell combobox grid is a separate kit redesign, not a role swap. Checklist/Inspector can use ordinary adjacent tabbable buttons outside the checkbox label.
4. **Accessibility.** The option retains membership (`aria-selected`), not an “editing” state. Keep `aria-activedescendant` valid; never point it at the external button. Name buttons by verb, type and full disambiguated record name, e.g. “Edit shared fringe: Health”; hide decorative glyph, use `aria-haspopup="dialog"` and describe scope (“Changes affect all lines using this fringe”). Keep focus visible under zoom/high contrast. Reuse one polite status for successful rename, record gone or lost access; do not announce every hover or repeat selection announcements. Use existing form error/alert patterns. Respect reduced motion: immediate reveal and return, skip animated travel.
5. **Gates.** Resolve `readOnly || !canEdit`, active budget version lock, local `editable`, protected/system/disabled state and valid record at render, activation and save. Hide mutation commands when unavailable; retain existing explanations for locked surfaces. No new view-only behaviour behind an edit label. Don't infer that the whole Library is version-scoped: the proposed entry from a locked line is conservatively off even where a separate Library route permits administration. Recheck project/version/line identity and permissions after async work. If access changes, prevent writes and explain; reducer guards remain necessary.
6. **Open is not select.** Capture active ID, actual selected IDs, original baseline, raw unmatched text/query, caret, filter, scroll, originating cell/trigger and version. Pause field and Glide close paths **before** moving focus. No toggle, remove, create, close-commit, bulk hero, grid navigation, parent dismissal or undo entry. Freeze draft against incoming changes; track concurrent changes rather than overwriting them. `PickerField` normally commits changed values on close, Escape drops draft; `SearchMenu.multiple` draft commits via hero only, live belongs to the field. Suspension is neither close nor cancel.
7. **One visible surface per layer.** Treat edit as a dialog, not a submenu. Hide/inert the suspended catalogue, release its outside-click and focus handlers, mount the existing themed modal in the correct owner document. A parent line modal stays mounted and inert. Focus enters the editor; topmost Escape cancels only that editor. Preserve one-card submenu replacement/Back morph; never leave an invisible parent responding to Enter. No recursive editors. On close restore only if origin still exists, otherwise focus the surviving trigger/grid. Avoid double autofocus, body pointer locks and replayed tap. Preserve existing form Save/Cancel semantics; no confirmation just to open. Show shared impact before Save. Editing and later assignment are separate undoable operations; cancelling the picker does not undo an already saved shared rate.
8. **Rename/delete safety.** `BudgetView.tsx:932–951,1205–1225` resolves names and can create unknown ones. `EntityDropdown.tsx:230,275,374` can serialize labels. Example: Health checked → edit to Medical → close picker. Rebase **both baseline and draft** by ID to Medical, refreshing computed details; never recreate Health, treat the rename as a line edit, or replace arbitrary typed substrings. Reject ambiguous mappings; if unresolved free text can't be preserved, withhold Edit. A missing record must not silently reappear or be dropped by an automatic commit: stop, explain and require reconciliation. Prefer no delete in picker-launched forms (`BudgetEntityForms.tsx:435–471` already makes group delete optional); Library retains `confirmDelete` and canonical reference cleanup. If deletion is later required, reuse that flow including impact and cancellation. For elements use category + durable identity, `src/lib/elements.ts` and existing rename cascades: cast references are Board IDs, others names. Never synthesize scene edits, bypass linked-edit guards or treat a changed Board ID as a new person. Block promotion if identity cannot survive rename/merge.

## Delivery sequence

**P0 — app only, prove value without a dropdown fork.** Start with the Inspector change above. Extract the shared definition launcher from `src/components/budget/{BudgetInspector,BudgetLibraryView}.tsx` into a proposed `BudgetDefinitionEditor.tsx` in that folder, mounted by the owning surface, with `{kind, id, origin}` and the existing library write callbacks. Resolve against latest arrays, validate before patching just the target, preserve ID and unrelated edits. Reuse `BudgetEntityForms.tsx` and `BudgetGroupModal.tsx` (make wrapper delete optional for picker origin). Keep existing Library trash and markup flow. `BudgetLineModal.tsx:48` is the editable gate for any line-panel sibling command. Do not introduce a global event bus or make navigation a prerequisite for editing.

**P1 — kit pilot, then sheet Fringes.** In sibling kit source `src/SearchMenu.tsx`, `src/PickerField.tsx`, `src/coarseItemTap.ts` and public exports, propose a single opt-in descriptor, not arbitrary JSX:

```ts
type RecordEdit<T> = (record: T) => undefined | {
  label: string; // full accessible command
  open: () => Promise<'saved' | 'cancelled' | 'unavailable'>;
};
// SearchMenuProps.editRecord?: RecordEdit<SearchMenuItem>
// PickerFieldProps.editRecord?: RecordEdit<PickerItem>
```

Kit filters non-records and disabled hits first, provides icon/keyboard/gesture handling, suspends synchronously, awaits closure once, then reconciles latest items by ID and restores focus in a finally path. App resolves the promise on **every** exit including unmount; no stale array captured by `open`. Pass suspension state to host via proposed `onEditPendingChange?(pending: boolean)` so Glide can defer dismissal; if Glide destroys its editor on blur, lift the session above that lifetime before enabling. Prove this in an isolated kit fixture, publish built dist/tag and update the app pin normally. No edits in installed dist.

App plumbing: `src/components/EntityDropdown.tsx:61,369` map the original item by ID; `src/lib/glideEditor.tsx:60,673` extend only the entity editor union and forward through the actual renderer; `src/components/InlineGlideTable.tsx:721` preserve multi-selection guard. `budget/BudgetGrid.tsx` attach to both Fringes configs; `budget/BudgetView.tsx` host the editor outside the transient cell and guard the name-to-ID commit path. Keep all other adapters opt-out. No per-row project subscriptions. Stop at Inspector if draft preservation or accessible secondary activation cannot be proved.

**P2 — expand on evidence.** Add sheet Groups, then assess `lineModal/LineAdjustmentsPanel.tsx` parity via kit `src/Checklist.tsx` sibling controls or settled summaries. Do not convert multiple menus solely for the icon. Study one explicit record lookup (`location/LocationSearchMenu.tsx` or a dedicated element chooser backed by `ElementManager.tsx` View) only after a reusable editor and safe rename return exist. Managers' `managers/DatabaseManagerWorkspace.tsx:311` jump/flash is already a good alternative. No blanket rollout.

### Verification plan for implementation

* Kit fixture: unchanged defaults; primary vs secondary callback counts, keyboard and touch cancellation/ghosts, disabled and sticky grouped rows, scroll/filter/reorder, IME, focus return, rejected promise, reduced motion. Confirm no interactive descendants of options. Check VoiceOver/Safari and NVDA/Chrome including discovery without a pointer.
* App: extend `e2e/budget.spec.ts` for silent corruption: toggle A, edit unchecked B, cancel → draft still A; rename B while checked → same ID, no duplicate, no extra assignment; change rate → canonical totals on two affected lines, no change to unrelated lines; Escape picker → saved definition survives; undo steps independent. Exercise concurrent removal, lock transition, overlay teardown and restored selection. `e2e/entity-dropdown-contexts.spec.ts` for regression to ordinary create/Tab/Escape only if affected. Unit-test ID reconciliation. Follow `docs/TESTING.md`, lint and appropriate suite at implementation time.
* Manual evidence: 1. Capture rest/hover/keyboard/checked and long-name layouts at 240/300/360/400 px, zoom and both themes. 2. On real iPad tap, scroll from icon, cancel, reopen and edit inside a parent modal; verify no stuck layer or accidental toggle. 3. Compare mouse, pen, keyboard and pop-out focus return. 4. Verify viewer/offline/locked states and no changes to unrelated menus. Keep purely visual checks out of E2E.

### Documentation changes at adoption

* `docs/DESIGN-LANGUAGE.md` — add the Name-lane sketches to the Glide action recipe, distinguish active vs checked, neutral info vs Library-only red trash, stable coarse sizing and reduced motion.
* `docs/UI-PRIMITIVES.md` — add the eligibility rule, clean-menu exceptions and ownership table; `docs/UI-KIT.md` — record the actual released tag, exports, API, keyboard and touch guarantees, and why `rightAction` is not equivalent.
* `docs/PICKER-FIELD.md` — suspension vs commit/cancel and identity reconciliation; `docs/SEARCH-MENU.md` §§4c, 6, keyboard — record action vs field/footer, accessibility and bulk exclusion; `docs/MODAL-PROPERTY-PANELS.md` — return focus, shared impact and deletion policy.
* `docs/BUDGETING-SURFACES.md` and `src/components/budget/BudgetHelpModal.tsx` per `docs/HELP-MODALS.md` — “Tick to apply to this line. Use ⓘ to edit the shared definition for all lines.” Document only shipped shortcuts, touch fallback, and the separate undo steps. Update shared docs with the implementation, not as promises of current capability.

### Owner decisions still useful

1. Is editing shared definitions from a locked version ever intentional? Recommend **no** via this shortcut.
2. Should picker-launched Group forms expose delete? Recommend **no**; keep destructive work in Library.
3. If touch width or screen-reader navigation fails the lane test, is one labelled external action acceptable? Recommend **yes**, otherwise leave that surface clean.

The release blockers are accidental assignment, stale-name recreation, loss of a pending cell edit, and inaccessible or double activation. The payoff is highest where a user can see a cost, correct its definition and return to the same unfinished choice.


---

## Worker action log (2026-12-16)

- **Decision accepted:** pilot Fringes then Groups; no universal dropdown action; keep Library's Name-lane (i) + red trash reference; never put trash in a picker; row click still assigns, (i) edits the shared definition, translate Glide active cell to the single active record.
- **P0 app-only shipped in `361-wave3-pay`:** Inspector Line → Groups and Fringes rows and Version → Sections/Groups rows now show a hover/focus-revealed neutral **(i) action lane beside the name** (always visible on coarse pointers; fixed slot; no geometry shift) that opens the existing shared editors (`BudgetGroupFormModal` / `BudgetFringeFormModal`); the old trailing pencil buttons were replaced (no duplicate action). Checkbox/name remain primary controls; editors disabled when read-only/locked; existing quick-create, exclusion status, rate and contribution display preserved. CSS `.inspector-edit-lane` in `src/index.css`.
- **Deferred (RM-449 stays open):**
  1. Extract shared launcher `BudgetDefinitionEditor` (`{kind, id, origin}`) and reuse it from Library/Inspector/line panel; add a labelled sibling edit command for an already-applied fringe in `LineAdjustmentsPanel` (Checklist) after proving draft preservation; no global event bus.
  2. **Kit P1** in a **new ui-kit worktree/branch** (owner approved kit edits only in a new worktree, e.g. `…/worktree/2bd0d6/449-dropdown-hover-actions` from `/Users/gabrielathanasiou/Documents/Software Apps/ui-kit`): opt-in `RecordEdit<T>` descriptor on `SearchMenu`/`PickerField`, synchronous suspension of close/blur/draft commits, active-row DOM sibling action aligned to the reserved lane, coarse-pointerup + ghost-click handling via `coarseItemTap`, F2 focus transfer/Alt+Enter advertised shortcut or labelled external action fallback, promise resolves on every exit, latest-items ID reconciliation for rename without re-creating names, no delete in picker-launched forms. Prove in kit fixture, publish/tag dist, bump app pin, then wire Budget sheet Fringes (then Groups) through `EntityDropdown`/`glideEditor`/`BudgetView`; keep `InlineGlideTable` multi-selection guard.
  3. Documentation at adoption: `DESIGN-LANGUAGE`/`UI-PRIMITIVES`/`UI-KIT`/`PICKER-FIELD`/`SEARCH-MENU`/`MODAL-PROPERTY-PANELS`/`BUDGETING-SURFACES`/Help as listed in the report.
- **Recommended owner defaults taken for P0:** no shared-definition editing from locked versions via the shortcut; no delete in picker-launched group/fringe forms; a labelled external action is acceptable if touch/a11y lane criteria fail in P1.
- **Verification for P0:** `npm run lint` 0; `npm run test:unit` (count at wrap); targeted budget E2E; visual check `/tmp/ui7-inspector-*.png`.
