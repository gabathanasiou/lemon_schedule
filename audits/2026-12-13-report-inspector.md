# Reports Designer: the docked inspector and floating controls

13 December 2026 · Lemon 0.6.16 `9d3f447d` · UI kit 0.2.20 · [Roadmap 373](../docs/ROADMAP.md#373-inspector-control-system--lego-primitives-dev-lab-design-language--big)

**The inspector feels jumpy because the controls, their target and the page can all move at once.** The dock is a reasonable detailed editor. The floating version carries almost the same amount of detail, but it has to compete with the block you are trying to see. Fix placement and continuity before adding motion or reworking all the controls.

The clearest reproduction: on One-Liner, select the Scenes table in floating mode. At **834 × 756**, the inspector starts at y=8. At **834 × 757**, it starts at y=398. **One pixel of window height moves the same controls 390 px.** No selection or settings changed. Returning to 750 px put it back at the top.

| [834 × 756](2026-12-13-flip-756.png) | [834 × 757](2026-12-13-flip-757.png) |
|---|---|
| ![Inspector pinned at the top](2026-12-13-flip-756.png) | ![Inspector below the table](2026-12-13-flip-757.png) |

## 1. What makes it feel unstable

### High — it protects the inspector's edges more than the user's work

At 1366 × 850 the floating table inspector measured 721 × 352 and fit above the table. Enabling **Block title** grew it to 721 × 592. The top moved from 65 to 8, the bottom from 417 to 600. The newly created “Scenes” title was behind the controls. The panel overlapped **55% of the table's height** across its middle, rising to 67% after scrolling the canvas 40 px. These are vertical overlaps, not percentages of area.

At 768 × 650 the ordinary table panel overlapped 56% of the table height even with the title off. In WebKit touch emulation the panel measured 784 × 402. At 1024 × 768 it started at y=8 and extended to y=410, past the table's top at y=383. At 834 × 1194 it fit below. The breakpoint depends on the space around the selection, not simply the device.

[Compare docked, floating, title expanded and tablet](2026-12-13-inspector-compare.png)

**Why:** `../ui-kit/src/FloatingChrome.tsx:47–101` uses fixed positioning, automatic measurement, flip, shift and a final 8 px viewport clamp. `../ui-kit/src/styles/tokens.css:1866–1883` gives it intrinsic width and nearly the full viewport height. This makes sense for a small popup. Here the complete form can cover the report toolbar, the selection or both. “Visible” clips against the window, not the designer's unobstructed canvas. The existing `e2e/report-chrome.spec.ts:4–39` asks whether the popup stays inside the window. Both screenshots above pass that test.

**Change:** keep the preferred side for the current selection while it remains usable. Reserve the app header and the edited title, caret or cell. When neither side fits, show a compact set of actions with **All settings** opening the dock at that section. Avoid shrinking and growing the whole form on every scroll. Do not animate a 390 px switch across the work.

### High — switching modes changes the task hierarchy

On a free table I selected a single cell. Floating showed **1 × 1 cell → Style → Cell controls**. Docking preserved the cell but led with **Table · Scenes → Mode → Header & borders → Block title**. Only then did the cell controls appear. The dock needed 883 px in a 757 px space. “Scenes” also described the previous data source even though the canvas now said “Free table”.

`ReportToolbar.tsx:60–116` replaces the block inspector for a column but appends the cell inspector below the block. Floating uses `TableCellChrome.tsx` and `CustomTable.tsx` to present the cell directly. `blockControls.tsx:341–370` prints a collection label whenever the block stores one. Hiding an inactive source in the heading does not require deleting its configuration.

**Change:** lead with the same target in both places. Use **Free table › Cell A1** or a range, with **Table settings** one action away. A cell selection should lead with cell formatting; a column selection should lead with its field and alignment. Keep the structural actions at the same end of the header.

[Text, column, floating cell and the same cell docked](2026-12-13-inspector-targets.png)

### High — collapse, float and return are three different interactions

| Action | Observed behavior | Recommended contract |
|---|---|---|
| Collapse panel | Leaves a 32 px strip. Selecting another block while collapsed shows no inspector. The expand button measures 16 × 16 px on desktop. | Call this **Hide inspector**. Keep a visible, generous **Show inspector** target and indicate the selection. |
| Floating editor | Replaces the rail with a narrower palette and shows controls over the page. | Name this **Float inspector**. Keep a persistent way to reverse it. |
| Toolbar editor | Docks the inspector in a side panel, not a toolbar. After Escape removes the selection, this button disappears. | Name this **Dock inspector**. Put the same command in the designer toolbar regardless of selection. |

The preference persists. A user can return to floating mode with nothing selected and no visible button to dock. `ReportDesigner.tsx:149–160,181–205,1009–1072` stores mode and rail visibility separately. `ReportDesignerCanvas.tsx:696–729,1179–1181,1240–1242,1272–1274` mounts the return command on selected objects. The cell version repeats it in `CustomCellControls.tsx:117`.

Keyboard check: Enter on Collapse and Float left focus on `BODY`. After Float, Tab went to **Search blocks & attributes**, not the selected table's controls. At 1280 × 720, scrolling the docked text inspector to its last field moved the mode button from y=112.5 to −1.5. The header scrolls away with the form. The resize separator in `ReportDesigner.tsx:1052–1059` has a pointer handler but no keyboard adjustment.

**Change:** keep one stable header outside the scrolling body. Return focus to the corresponding mode button after a keyboard switch, or the visible Show button when hiding. Preserve the caret when an active editor owns focus. Offer keyboard resizing or width presets.

### Medium — the page visibly refits in two steps

With motion enabled at 1024 × 768, I sampled the selected table on animation frames during Dock → Float:

| Sample | Left | Top | Width |
|---|---:|---:|---:|
| Before | 350 | 321 | 624 |
| First changed sample | 294 | 321 | 624 |
| Next sample | 241 | 354 | 729 |

The palette replaces the rail, then the canvas recomputes fit. `ReportDesignerCanvas.tsx:325–341,1026–1053` stores measured width from a `ResizeObserver` and derives CSS zoom. This is a sampled intermediate layout, not proof of dropped frames on every device. The 109 px sideways move and 33 px vertical move are real. The underlying paper size should stay independent of editing chrome.

**Change:** use one settled workspace measurement for page fit and popup placement. Preserve the selected object's on-screen position where scroll limits permit. Compare a fixed palette footprint with preserving the selection's viewport point before choosing. A longer transition would leave the target moving longer.

## 2. Visual hierarchy and controls

**Keep:** the restrained dark shell against white paper, the blue selection, aligned numeric fields, combined toggle/swatch controls, the dock's overflow menu and the focused column editor. The last column's 383 × 254 popup sits by its column. It is a better model for a quick editor than the 721 px table form.

| Observation | Why it feels awkward | Design decision |
|---|---|---|
| Content → Display → Header & borders, then a separate “Over” row | There are more nested backgrounds than decisions. The data source is separated from its mode. | Start with **Source: Scenes**, then **Layout: Columns / Rows**, then Header and Borders. Group by what changes on paper. |
| Behavior → Start → 1 / 0 | Neither the heading nor the numbers identify the counter. | Say **Number rows from**. Demote this setting below the everyday controls. |
| Filters → Filter → Pick a field → inactive Values | Repetition and a blank field consume space on every table. | Start with **Add filter** or a summary of the active rule. Reveal values after field selection. |
| Block title checkbox beside a heading | Clicking the visible words left the checkbox off; clicking the square enabled it. The visible header and screen-reader label are separate (`blockControls.tsx:745–766`). | Make the words and checkbox one hit target. Put title styling behind a separate disclosure so turning on the title shows the result first. |
| Text: Padding and Outline before Format | A common edit such as making a heading bold sits after layout settings. | For text, lead with font, size, marks and alignment. Put padding and outline under Appearance. For a table, lead with source and layout. |
| Move, duplicate and delete switch from an overflow menu to direct icons | Redocking changes where familiar actions live. Delete sits next to the mode switch. | Use one consistent actions menu; keep the mode control visually separate. |

**Contrast:** on the same Scenes table axe flagged seven nodes in the dock and twelve floating. “Content” and “· Scenes” fell from 3.20:1 to 2.64:1; “Display” from 3.44:1 to 3.00:1. Floating Mode, Over and Start were 10 px `#71717a`. The floating surface is lighter, but the labels stay faint. Give meaningful labels a stronger text color and remove redundant headings before increasing density. Recheck against each actual surface, targeting 4.5:1 for normal text. Counts describe this specimen only.

### A smaller floating editor

For the same Scenes table, the default could be:

```text
Table · Scenes                       [All settings] [⋯] [Dock]
Layout  [Columns | Rows]       [✓ Header] [✓ Borders]
Filter  [Add filter…]          [  Block title]
```

The dock holds conversion to a free table, source configuration, counter behavior and full title styling. A text selection gets formatting; a cell gets formatting plus merge when meaningful; a column gets field, alignment and structure. Use the existing controls and edits. A quick editor should show the specific choices that benefit from seeing the paper at the same time.

## 3. Component architecture

Paths below are under `src/components/` except where indicated.

| Layer | Current responsibility | Assessment |
|---|---|---|
| `reports/ReportDesigner.tsx` (1,422 lines) | Selection, edits, persisted mode, rail, palette and day-zone hosting | Keep the editing state here. Derive one active target and extract the workspace layout and mode controls. |
| `reports/ReportDesignerCanvas.tsx` (1,465) | Canvas sizing, selection anchors, dragging and multiple floating hosts | Keep target measurement here. Move the repeated floating headers and target routing out of canvas rendering. |
| `reports/ReportToolbar.tsx` (119) and `TableCellChrome.tsx` | Decide what the dock and floating surface contain | The main inconsistency is here: each host makes a different decision for the same cell. Resolve target priority once: cell, column, block, no selection. |
| `reports/blockControls.tsx` (1,840) | Header actions, title, layout, collection logic and per-type controls | The same file decides both what to edit and how much chrome to show. Extract title, structure actions and collection/table sections first. Follow the existing `reportColumnControls.tsx`, `BudgetBlockControls.tsx` and `CustomCellControls.tsx` examples. |
| `reports/reportEditorLayout.tsx` → `inspector/Inspector.tsx` | Compatibility aliases and reusable rows, groups and control faces | Worth keeping. Surface context, `panel` props and helper booleans overlap. Let context own layout; let the selected target decide content. Avoid a second control registry. |
| Kit `FloatingChrome` | Portals, viewport positioning and scroll updates | Keep the positioning primitive. Pass designer-specific usable bounds and protected target information at the host boundary. Other consumers need not adopt report-specific rules. |

**One concrete duplication risk:** the docked actions menu in `blockControls.tsx:373–396` wires callbacks directly, while floating buttons at `:399–414` explicitly use `disabled={readOnly}`. The designer passes callbacks alongside `readOnly` at `ReportDesigner.tsx:991–996`. Check the same actions in a locked project before consolidating them. This is a source-level discrepancy, not evidence of an unauthorized saved edit.

The Day Manager's call-sheet editor shares this designer in zone mode. Keep its controlled edits and its host-owned page intact. Verify that mode independently; the measurements here are from the main designer.

## 4. Inspector Lab versus actual reports

Using `#/lab/inspector`, I measured horizontal overflow (`scrollWidth − clientWidth`) on the main specimen at 100% and 150% lab text. Both settings returned the same overflow values. These are specimen widths, not device viewport widths.

| Surface | 240 | 300 | 360 | 400 |
|---|---:|---:|---:|---:|
| Chromium panel | 0 | 0 | 0 | 0 |
| WebKit iPad panel | 0 | 0 | 0 | 0 |
| Chromium bar | 108 | 48 | 0 | 0 |
| WebKit iPad bar | 161 | 101 | 41 | 1 |

**The budget mode control is the clearest wrapping exception.** At 300 px, Compare and Cost Report extended beyond the touch specimen. The 1 px result at 400 is negligible. `inspector/Inspector.tsx:458–501` estimates menu fallback from character count only for a panel. A bar always renders the segments. `reports/BudgetBlockControls.tsx:92–105` uses five modes, beyond the skill's usual two to four. Adapt to actual available width in both surfaces. Keep paired controls together; change the whole segmented choice into a menu when it cannot fit. This is a confirmed lab failure, not evidence every live budget popup clips.

**The lab currently cannot prove the transition.** `InspectorLab.tsx:250–295` swaps specimens in a fixed box; the read-only and disabled examples remain panels when Bar is selected. It does not model a real floating anchor, competing page area or title expansion. The scale variable affects selected styles, not browser text enlargement. The skill and booklet also specify 16 px panel padding while `ReportToolbar.tsx:61,89` uses `px-2 py-3` around nested padded cards. Decide which boundary owns the gutter before changing spacing.

Add one realistic specimen with the same movable table, column and selected cell, a constrained canvas and a switch between surfaces. Show the usable canvas and selection bounds, and whether the target is covered. Keep the existing compact control gallery for checking widths.

## 5. Recommended sequence and checks

1. **Restore continuity.** Make Dock/Float/Hide available in one place. Keep the active cell first, label the mode truthfully and restore focus. Check with no selection, a text caret, the final column and a cell range.
2. **Stop covering the result.** Reduce floating actions, stabilize placement and keep title styling separate. Repeat the 756/757 pair, scroll through the threshold and toggle Block title. The title should remain legible and the same control should stay within easy reach.
3. **Fix shared controls.** Make the title label clickable, strengthen contrast, allow the budget choice to collapse on either surface, and align locked-state behavior. Check light/dark, keyboard and physical touch.
4. **Refactor behind the behavior.** Share target selection and action availability, then split the large files by responsibility. Keep the actual field implementations and existing edit/undo pipeline. Verify a pending text edit survives a switch exactly once, followed by Undo, including Day Manager.

**Method:** audit only, using the committed fixture in isolated headless browser sessions, production preview for the report and DEV for the lab. Browser probes used clicks, keyboard, emulated taps, geometry, screenshots, accessibility checks and a short motion-enabled frame sample. The lab matrix used the default dark theme. No physical iPad, software keyboard, live collaboration session or exhaustive per-block test. The [previous review](2026-12-12-design-print-performance-tests.md) records the separate full-suite baseline.
