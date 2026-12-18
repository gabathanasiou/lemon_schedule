<!-- status: RM-450 DONE (2026-12-18) — correctness fixes, peer Globals destination, result-first editor, detail modal, schedule disclosure, locked/viewer reasons, creation validation, presence lifetime, Line/Version body extraction and theme-aware alert tokens shipped; automated Chromium/WebKit + browser width/zoom/theme/touch/reduced-motion checks recorded below; physical-device VoiceOver/hardware-keyboard pass remains manual. -->

# Budget Inspector — design review · 4610c39f

**Verdict:** Keep Line and Version. Give Globals its own peer destination, labelled **Globals**,
with “Shared across all budget versions” immediately inside. A line explains a calculation;
a version controls inclusion; a global changes the inputs to every version that uses it.
Make the evaluated number easy to compare and the expression easy to recover. Keep Library as the manager.

**Fix first:** BudgetInspector.tsx:455 prints £0 even for another currency; :896 silently overrides
Line on narrow screens without selection; :144–149 throws away rejected text; :763–793 hides
rather than clears a cancelled creation draft. These are more important than animating the panel.

Evidence: static source, CSS and documentation on feature/361-wave3-pay. No rendered screens,
runtime checks or tests. Layout and interaction predictions below are review hypotheses; dimensions
marked as proposals are acceptance targets. Paths below are relative to `src/components/budget/`
unless qualified. I = `BudgetInspector.tsx`, V = `BudgetView.tsx`.

## Ranked backlog A — correctness and interaction defects

| Priority | Source and reproduction | Impact → fix |
|---|---|---|
| **High** | I:448–455,597; `src/lib/budget/calc.ts:687–709`. Price a USD line in a EUR budget at 0.8, then exclude it. | $100 converted to €80 can read as $80, with “£0 included”. Fringe items are converted too. Format total, contribution and zero with budget settings; show `localTotalCents` with source symbol only as separately labelled original. No new FX math. |
| **High** | I:127–145,178; `src/lib/budget/libraryInputs.ts:445–469`. Start at 12, replace with `=2*8`, select all, clear and blur. | Inspector sends blank **value** → zero, losing 12. Library expression-clear and modal restore 12 (`BudgetLibraryView.tsx:613–619`, `BudgetGlobalModal.tsx:150–156`). Share the deliberate-clear mapping; typing 0 remains an explicit replacement. |
| **High** | I:353–368,474–482; `BudgetLibrarySections.tsx:44–55`. Use `POST_WEEKS` without calendar anchors, or load a broken global. | Line reads only the values map; a fallback zero can look measured, an error-only key can disappear. Resolve known symbols against definitions, errors and missing-date flags before displaying numbers. Show line errors too (`calc.ts:712`). |
| **Medium** | I:896–903. Under 1024 workspace px, select an account, open inspector, choose Line. | Version stays visible but :892–895 persists Line. Let the explicit choice stand; explain how to select a line behind the modal. |
| **Medium** | I:130–151,165–191. Enter `=1/0`, blur; also try ` 12 ` over 12. | Failed edit is replaced, leaving an error beside a valid number. Trim-equivalent no-op can remain dirty (:125). Keep rejected text labelled unsaved; canonicalize equivalent drafts, including normalized commits that do not change props. |
| **Medium** | I:299–329,758–798. Enter a symbol, press Return, or cancel midway and reopen. | Return creates a zero before Value; Cancel/Esc leave both drafts behind. Value errors mark Symbol invalid. Reset together, target the failing input and move Return to Value first. |
| **Medium** | I:219,532–542,690–699,844–848. Start New group on Line, switch to Version, or create New fringe on Line. | One open flag spans different group intents; only Line group auto-assigns. Fringe only adds to Library. Scope drafts to intent and original line ID; label actions by outcome. |
| **Medium** | V:134–137,1409–1426; `../inspector/InspectorPresence.tsx:37–55`. Close at 1100 workspace px. | Predicted split layout: available width jumps 800→1100 and rail can return while 300px dock still occupies space. Use the same presence lifetime for rail, reserve and dock. Verify by trace. |
| **Low** | I:715–724. Apply only zero-cost fringes. | Map can be nonempty while every row is suppressed. Filter once before deciding whether to render; give a useful zero state. |
| **Low** | I:50,196–200; V:1577–1586. Look for Delete on a global. | Unconsumed callback implies a nonexistent action. Remove the prop if deletion stays in Library; don't expose this direct removal in place of Library confirmation. |

## Ranked backlog B — design improvements

| Priority | Current path → consequence | Decision |
|---|---|---|
| **High** | I:625–732. Scroll past every group and fringe to change one input; Version implies local scope. | Promote Globals, preserve Version for scenario controls. Keep the Library menu for all eight destinations. |
| **High** | I:162–191,732–749. Compare ten formulas: two permanent edit boxes, 92px expression, 9.5px result. | Read result first; activate one Value editor. Move risky renaming and usage into existing detail UI. |
| **Medium** | I:445–474,582–598,665–682. Long account, stored reference, rate or restore amount at zoom. | Use the sheet's friendly line/unit labels, wrap important text and move amounts to the next line before clipping. `title` is supplemental. |
| **Medium** | I:386–434,916–934. Switch from deep Version to a long Line list. | Shared scroller has no explicit position policy. Place header outside body; restore per destination and identity. |
| **Low** | I:488,628,638,824. Compare alerts and faint 9px labels in both themes. | Replace fixed amber/rose palettes with theme-aware semantic pairs. Reserve small uppercase for structure, never financial status. |

## Layout contract

Desktop proposal (1440px window; actual workspace governs). Keep the 300px dock, compact category
rail and the sheet's own footer. Do not steal more columns to make three tabs fit.

```text
Budget sheet …                     [Inspector pressed]
rail │ Glide, same selected cell │ [Line | Version | Globals] [▤⌄] [×]
     │                           │ ─────────────────────────────────
     │                           │ Camera rental             €1,200
     │                           │ Included · Original $1,500
     │                           │ 4200 Equipment / 4210 Camera
     │                           │ Day · USD
     │                           │ Qty ƒ   SHOOT_DAYS * CAMERAS
     │                           │ SHOOT_DAYS = 3 · Schedule
     │                           │ CAMERAS = 2               View →
     │                           │ Assignments
     │                           │   Groups · 1 selected
     │                           │   ☑ ● Second unit     (i) Excluded
     │                           │   Fringes · 1 direct
     │                           │   ☑ ● Insurance       (i)      5%
     │                           │                       €60 · direct
```

Illustrative rows are independent. Use “Library” + chevron where it fits; compact book icon
with accessible name “Open Library section” otherwise. Label mode control “Inspector view”.
At 300px reserve 24px side padding total, 24px close, 28px Library and two 8px gaps;
~208px remains before border. Use `InspectorSeg` fit fallback, not squeezed text.

```text
Narrow / zoom — shared Modal, no second close
┌ Budget inspector                      × ┐
│ [Line | Version | Globals]   [Library ▾]│
│ ─────────────────────────────────────── │
│ Included in Shooting draft B            │
│ €420 recorded against excluded items.   │
│ See Cost Report.                        │
│ Sections · 3 of 4 included              │
│ ☐ ● Below the line                 (i)  │
│                         Restore +€8,420 │
│ Groups · 2 of 6 included                │
│ …                            ↕ body only│
└─────────────────────────────────────────┘
```

- Keep `max-w-md`; replace nested `min(70vh,600px)` overflow with one kit-clamped body scroller
  bounded by available dynamic viewport minus chrome/keyboard. At minimum width use `[Version ▾] [Library ▾]`.
- Keep preferred tab (including legacy migration I:71–78); never follow grid clicks away from Version/Globals.
  Empty Line: “Select a budget line to see its costs and assignments.” In overlay add “Close and select a line”.
- Line: description and budget total first, inclusion/reasons once, account and unit/currency next.
  Put errors and excluded dependencies by their formulas: “Uses Camera rental’s total even though it’s excluded.”
  Keep combined subtotal explicitly “Selected groups subtotal”, not another apparent line total.
- Groups then Fringes: direct first, inherited cost next, available last. Keep check = direct only.
  Show “Via Second unit” even unchecked; direct plus inherited still contributes once. Freeze order during
  interaction; regroup on next line selection. “Create & assign group” versus “Create Library fringe”.
- Version: name once; excluded-spend warning → Included (Sections, Groups) → Fringes → Adjustments.
  Keep actual restore delta, not subtotal. Counts are included/total per partition, never summed overlaps.
  “No custom groups yet.” + “New group”; “No fringe costs included.”; “No adjustments or credits.”
  Keep estimates labelled “Estimated”, signed amounts aligned; use Library → Markups for editing.
- Compose `InspectorGroupCard` per concern, `InspectorSection` within, `InspectorRow full` for lists.
  Use the shared 42px scaled rail + 8px gap for short form labels, 16px section spacing. Avoid repeated titles.
  Target 13px summary, 12px primary text/numbers, 11px secondary, scaled 10px only for primitive labels.
  Right-align tabular figures; wrap long identifiers anywhere. Use strong/muted tokens, 4.5:1 normal text,
  3:1 focus/control boundaries; verify in both themes. Tooltip only augments visible or expandable text.
- Keep P0 neutral `(i)` **between name and impact**, no pencil. Same fixed lane across Line groups,
  fringes, Version sections/groups and project globals; no edit icon on aggregate totals. Align impacts
  using a shared column per list; at tight widths move impact below. Separate checkbox+name hit area
  from edit. Preserve “Assign …”, “Include … in …”, “Edit shared …” names and dialog semantics.

## Globals — recommended interaction

“A global is a named number or formula. Use its symbol in Qty, Rate or Mult.”
That explanation belongs in the empty state; scope belongs on every visit. Keep a single list in
Library order, not separate copies for the selected line. No sliders, mini spreadsheet or new storage.

```text
[Line | Version | Globals]    [▤⌄] [×]
Shared across all budget versions
Changing a value updates formulas that use it.

Project globals · 3              [+ Add]
CAMERAS                      (i)      2
Camera bodies
────────────────────────────────────────
CAMERA_DAYS                  (i)      6
=CAMERAS * SHOOT_DAYS
────────────────────────────────────────
MEAL_COST                    (i)  #REF!
Unknown symbol: MEAL_RATE. Check the formula.

▸ Schedule values · 5          Read-only
Manage in Library →

Expanded schedule example:
  SHOOT_DAYS                          3
  POST_WEEKS              Dates not set
  Live from the schedule and calendar.

Add (in place below Project globals heading)
  Symbol  [CAMERA_DAYS                ]
  Value   [=CAMERAS * SHOOT_DAYS   ƒ  ]
          Result: 6
                 [Cancel] [Add global]
```

- **Discover.** Line shows distinct referenced symbols once in expression order under “Used here”.
  “CAMERAS = 2” opens Globals scrolled to that ID; “SHOOT_DAYS = 3 · Schedule” opens the
  disclosure to that key. Focus the row, not an editor. Returning to Line restores the referring
  control if the same line survives. Keep `CELL`, `ME`, `LINK_QTY`, functions and references out.
  Use the line editor’s label bindings and `formulaDisplayExpression` for Qty/Rate/Mult; never leak IDs.
- **First use.** Replace “No project globals yet.” with “Reuse a number in several formulas.
  Add CAMERAS with a value of 2, then enter =CAMERAS * SHOOT_DAYS in Qty.”
  One “Add global” action only. “For starter globals, open Library → Globals.” In view-only mode
  use “No project globals. Schedule values are available below.” Keep navigation usable.
- **Scan.** Minimum 32px desktop row, 44px touch; flexible symbol, reserved info lane, end-aligned
  result column (start at 8ch, wrap below when needed). Plain numbers are unitless; no currency guess.
  Second line: readable expression for formulas, optional description for constants. Expand long text
  on focus/tap; show the full expression in detail. No permanent input borders. Show actual diagnostic
  via `formulaErrorMessage`, using a specific unknown name only if supplied by the evaluator.
- **Change the number.** Value button “Edit value for CAMERAS, currently 2” opens one full-width
  `FormulaField` under the symbol. Seed from the exact stored number or `=expression`, never rounded
  display text. Show “A number replaces the formula.” for calculated rows. Keep the committed result
  distinct from “Preview: …”. Use `buildFormulaBook` excluding self, unit bindings and
  `previewGlobalFormulaDraft` (`BudgetLibrarySections.tsx:65–96`); no per-keystroke dispatch.
- **Understand impact.** On edit show “Used in 2 versions · 1 dependent global” from
  `analyzeBudgetGlobalUsage`, not an occurrence count from this sheet. Calculate on demand.
  `(i)` → `BudgetGlobalModal` with Symbol, Description, Value, full `describeGlobalUsage` including
  inactive/locked/trash and examples; “Not used by any budget formula yet.” when actually unused.
  Pass host `onCommitEdit`; never rely on Studio fallback. Make Delete optional there and direct
  destructive work to Library (`BudgetLibraryView.tsx:1070–1124`). Close detail back to its trigger.
- **Parity.** Library’s Globals table is Symbol / Description / Value with hover info on the first two
  cells (`BudgetLibraryView.tsx:675–697,1256–1276`), not the generic info action of
  `BudgetLibraryTable.tsx:210`. Match results, suggestions, clear and usage; keep bulk paste, generated
  rows and `StarterGlobalsModal` there. “Manage in Library” uses `BudgetTab.tsx:177–180` (section jump,
  not row focus). Resolve pending drafts before navigating. No cloned table or second formula book.
- **Create.** Focus Symbol, uppercase on commit. Enter advances to Value; Tab follows normal order.
  Hint “Number or =formula”. Require a deliberate value here (“Enter a value. Use 0 for zero.”).
  Enter on Value with no suggestion pending or Add global validates once. Success inserts once,
  scrolls nearest and focuses the new value trigger; Cancel/Esc resets both drafts and returns to Add.
  Keep name checks in `libraryInputs.ts:178–191` plus duplicate/unit checks shared with rename.
  Example: “DAY is already a unit. Choose another symbol.” Test reserved `MAX`, `SHOOT_DAYS`, `LINK_QTY`.
- **Commit.** Existing edits commit once on Enter/Tab/blur, respecting IME and suggestion acceptance.
  Escape dismisses suggestions first, then cancels dirty text without blur-write, then closes the
  topmost surface. `FormulaField.tsx:621–623,1040–1045` currently permits parent close after revert:
  scope any change to this host and coordinate with Modal escape handling. Avoid a global key listener.
  Keep errors adjacent, wrapping, `role=alert` once, `aria-invalid` and `aria-describedby` on the
  failing field. “Not saved. Last value: 12.” Keep draft in flight until correction/discard.
  Block invalid submission, not Tab navigation; leave an explicit Revert action. Preserve drafts across
  tab/width changes by stable ID. Ask before discarding unresolved work on close or Library jump.
- **System.** Reuse `computeSystemGlobalsDetailed`, `ADVERTISED_SYSTEM_GLOBAL_KEYS`, `systemGlobalInfo`
  and `globalDisplayValue` for both surfaces. `scheduleSync.ts:268,299–308` distinguishes missing dates
  from measured zero. Explain “Dates not set. Formulas use 0 until dates are set.” Keep WRAP placeholders
  hidden. `isSystemBudgetGlobal` filters stored definitions; it is not the schedule catalogue.
- **Locks.** `BudgetTab.tsx:57–60,171–175` already combines permission/connectivity/version lock.
  No inferred write bypass. Pass reason separately: “View only”, “Offline — editing unavailable” or
  “Version locked — shared globals can’t be edited here.” Keep values selectable, usage expandable,
  P0 edit lanes disabled and creation absent. On lock during edit refuse commit and explain why.
  For a rename touching another locked version show `planBudgetGlobalRename`’s reason, never a local rename.

## Motion and focus contract

| Event | Specification |
|---|---|
| Dock open/close | Keep `src/index.css:987–1013`: 220ms cubic-bezier(.32,.72,0,1), opacity 0↔1 and translateX 18px↔0. Reserve final width once on entry, release once at exit completion. Never tween width, grid tracks, sheet or footer. |
| Reverse mid-flight | Reverse from current opacity/offset, cancel stale completion; restarting `from` keyframes can flash. Tie inert, aria-hidden and pointer suppression to close request immediately. Use one completion with timeout fallback; clear `will-change` after motion. |
| Overlay / detail | Kit Modal trigger morph only, 220ms kit easing both ways, one dim layer. No dock translate or extra content fade. Breakpoint change transfers state instantly without replaying entrance. |
| Tab / line / row | Existing Seg feedback only. Replace body instantly; no slide, staggering, height animation, FLIP reorder, ticking numbers or delayed removal. Keep row key and viewport anchor, move focus to nearest survivor after removal. |
| Validation | Insert text immediately below field, announce once. No shake, timed disappearance or layout tween. Scroll nearest only if field/message obscured. |
| Info | Keep 120ms ease opacity on fine hover (`src/index.css:1017–1030`); instant on keyboard focus, always visible 44px on coarse including hybrid touch. No hover resizing. |
| Reduced / opt-out | Either reduced motion or `lemon_schedule_modal_morph=0`: settle immediately both ways, no pending 220ms reserve, smooth scroll or extra fades. CSS already removes lane transition for reduced motion; align opt-out too. |

Keep header and sheet footer outside animated body content. Budget uses `scrollbar-custom` (:253–266),
not the dark Report rail fades (:680–692). Use stable gutter where applicable, visible themed thumb
and 8px scroll padding; no overlay blocking the last row. Remember scroll per view/version, reset Line
to top for a new ID, preserve it for recalculation. Explicit symbol jump overrides saved position.
Keyboard-open dock focuses its mode control; pointer-open keeps normal toolbar focus. V:124–129 restores
toggle next frame: guard stale restores on reopen/navigation; let Modal own overlay return once.
Do not remount Glide, select a neighbouring cell, or force sheet focus on model updates.

## Delivery sequence and verification (proposed, not run)

1. Correct money, clear mapping and missing/error display first in I, V and shared Library helpers.
   Preserve `notifyGlideLocalChange`, rename cascade, one undo per action and in-flight registration.
2. Extract Line, Version and Globals bodies from I. Keep mode, scroll, draft identity and routing in shell.
   Reuse `../inspector/index.ts`, `InspectorSeg` (:534–587), `InspectorPickerTooltip` around the whole
   menu, kit `PickerField` for value choices only, existing `BudgetEntityForms` and `FormulaField`.
   Retain P0 until kit 0.2.29 `RecordEdit<T>` is wired centrally; no parallel lane implementation.
3. Connect detail and Library paths, then align V and shared presence lifetime; regression-check other docks.
   Update surface docs and affected `data-budget-inspector-*` test paths alongside the eventual change.
4. Automated: extend existing validator/rename tests and `e2e/budget.spec.ts` for cross-currency results,
   blank vs explicit zero, failed edits/no write, unit serialization, cycle, missing dates, locked references,
   create/cancel and one undo. Assert same Glide row/column keys and exactly one editor commit on toggle.
5. Manual: keyboard and screen reader through modes, named checkbox vs info, error association, nested Esc,
   modal return and Library jump. Test viewer, offline, active lock and lock mid-draft; schedule stays readable.
6. Manual: light/dark at 1440, 200% zoom, 1023/1024 and 1159/1160 workspace, touch keyboard open;
   `InspectorLab.tsx:25–30` widths 240/300/360/400 at 150% text. Try long names, negative totals,
   50 globals and bottom-row errors. No sideways scroll, obscured focus, clipped amount or double scroll.
7. Trace rapid toggle/reopen during a Glide edit with normal, reduced and opt-out motion. Confirm one
   geometry change per completed edge, no intermediate rail swap, orphan backdrop, stale timer or focus theft.

## Verification log — 2026-12-18

- Extraction: `BudgetInspector.tsx` is the tab/mode/draft/modal shell; Line/Version are props-in bodies (`BudgetInspectorLine.tsx` / `BudgetInspectorVersion.tsx`) sharing the canonical budget model; existing inspector E2E (4 tests) pass.
- Browser check script (Chromium, real project with long names, broken global error and custom group): light/dark 1440 side dock, 200% zoom (720×450 overlay), 1023/1024 (overlay), 1159/1160 (side dock) and 768 coarse touch overlay. Fixed findings: raw Seg overlapped Library at 300px (now `InspectorSeg` fit fallback + compact book-icon Library button), `-mx-3` header caused 12px inspector overflow (header now outside docked scroller; narrow uses the kit Modal single scroller with `fit="visible-if-needed"`), and 18px global/disclosure triggers (now 32px desktop / 44px coarse with 44px coarse header icon buttons). Final report: zero page/inspector horizontal overflow, zero clipped nodes; touch info buttons 44px and row/disclosure targets ≥44px; token check light `--ui-danger-text` #dc2626, dark `--ui-warning-text` #fcd34d / warning bg #f59e0b1f; reduced-motion open/close settles immediately (`data-motion="off"`, closed panel unmounted).
- Manual-only (not claimed as automated): physical-device VoiceOver/keyboard traversal + safe-area touch keyboard pass. Automated coverage includes accessible names, error roles, focus return, Escape, locked/viewer/offline states, reduced motion, and WebKit/Chromium touch layouts.
