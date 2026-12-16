# Budget UI design pass — Formula Book, Library & Inspector (RM-334)

> Saved from the read-only Astra design reviews (2026-12-16). This is the design
> brief for the Budget V1 UI craftsmanship pass; **status and accepted
> deviations are tracked in the checkboxes at the end** (updated as work lands).
> Design artifacts: `/tmp/astra-design/index.html`, `Book.png`, `Insert.png`,
> `Search.png`, `Mobile.png`, `General.png`, `Overtime.png`, `Fringes.png`,
> `Groups.png`, `Globals.png`, `Units.png`, `Currencies.png`, `Markups.png`,
> `Line.png`, `Version.png`.

## Status summary (implemented in the working tree)

- [x] Formula Book rebuilt as a three-pane searchable browser (categories, compact results, details, footer action; Units included; References/Errors searchable; Copy syntax in Library mode, Insert in formula fields; narrow category picker + stacked details).
- [x] Formula Book search resets to All while typing, ranks exact/prefix matches first, has a Clear search empty state, and ignores Enter during IME composition.
- [x] Library rebuilt as a flat spreadsheet workspace: grouped Setup/Definitions nav, shared section headers ("Shared across versions"), no floating cards/hint bands, quiet empty states. **Owner decision 2026-12-16:** keep the trailing red trash icon for delete and put the row editor behind a hover/selected **(i) action lane beside the Name** (Fringes, Groups, Markups) instead of a `⋯` row menu.
- [x] Library inline drafts: Fringes require an explicit calculation and rate (deliberate zero valid; Escape discards; no silent 0% fringe); Currencies ask for a 3-letter unique code in a draft row; Groups and Units draft rows focus Name and cancel cleanly.
- [x] Library Markups becomes an adjustment ledger: Adjustment | Treatment | Rate | Applies to | Basis | Effect, signed effect and Line cost / Gross / Estimated incentives / Net estimate reconciliation.
- [x] Library Globals puts editable project globals first; Schedule values is a compact collapsible read-only table; formula book + starter globals + global actions in the section header.
- [x] Library General is a compact labelled settings form with live amount preview; Overtime is an aligned Crew/Cast summary opening the shared profile manager; Units shows Hours per unit (disabled outside Time) and active-version line counts; Groups distinguishes Section from Group and shows Lines/Included.
- [x] Inspector: one compact sticky toolbar row (Line | Version, Library menu, Close); Groups section naming; checkbox labels are the entity names; Sections and Groups separated; "Shared globals"; selected-line fringe contributions only (direct vs via group, plus version totals on Version); inline New group on Line (creates and assigns) and Version; narrow opens Version when no line is selected.
- [x] Excluded lines show a `⊘` total glyph, concise excluded row treatment and a line-details explanation; Cost Report keeps actuals legible.
- [x] Inspector dock motion honours reduced motion + morph opt-out in both directions and makes the leaving panel inert; focus restored to the toggle.

### Accepted deviations / follow-ups
- **Owner decision (2026-12-16):** trailing delete is the red trash icon again; row-editor access is a hover/selected (i) lane in the Name cell (Glide cell-actions pattern), not a `⋯` menu. Right-click keeps Edit/Delete.
- Fringe rate is shown as separate Rate % / Amount columns (not one merged Rate adapter); deliberate blank vs zero is enforced by the draft row.
- Global creation persists an inline draft row in the grid (existing behavior) instead of a local-only draft.
- Markup creation still opens the existing `BudgetMarkupModal` after adding a default markup; converting to an unsaved draft is a follow-up.
- Unit insertion in arbitrary numeric formula positions is guarded in the Formula editor (HOURS(unit) outside unit arguments); context-aware preselect of error entries is a follow-up.
- A shared `useLibraryDraft` controller hook is not extracted yet (draft state lives in `BudgetLibraryView`).

---

## Budget design pass — Formula Book, Library & Inspector

**The main change I recommend is giving each surface a distinct job.** The Formula Book is a searchable reference browser. The Library is a spreadsheet for managing shared definitions. The Inspector is a contextual editing panel. At the moment, all three borrow too much from the same pattern of cards, explanatory text and modal forms.

I've painted a proposed replacement for each surface, using the existing Lemon Schedule chrome and the latest screenshots as the starting point.

## Design artifacts

**[Open the design prototype](file:///tmp/astra-design/index.html)** — `/tmp/astra-design/index.html`

The prototype includes navigable Library sections, Formula Book search and selection, and both Inspector layouts. It uses illustrative data; editing and insertion actions are visual previews.

| Surface | Rendered mockup |
|---|---|
| Formula Book — inserting | [Insert.png](file:///tmp/astra-design/Insert.png) |
| Formula Book — browsing | [Book.png](file:///tmp/astra-design/Book.png) |
| Formula Book — search results | [Search.png](file:///tmp/astra-design/Search.png) |
| Formula Book — phone | [Mobile.png](file:///tmp/astra-design/Mobile.png) |
| Library — General | [General.png](file:///tmp/astra-design/General.png) |
| Library — Overtime | [Overtime.png](file:///tmp/astra-design/Overtime.png) |
| Library — Fringes | [Fringes.png](file:///tmp/astra-design/Fringes.png) |
| Library — Groups | [Groups.png](file:///tmp/astra-design/Groups.png) |
| Library — Globals | [Globals.png](file:///tmp/astra-design/Globals.png) |
| Library — Units | [Units.png](file:///tmp/astra-design/Units.png) |
| Library — Currencies | [Currencies.png](file:///tmp/astra-design/Currencies.png) |
| Library — Markups | [Markups.png](file:///tmp/astra-design/Markups.png) |
| Inspector — Line | [Line.png](file:///tmp/astra-design/Line.png) |
| Inspector — Version | [Version.png](file:///tmp/astra-design/Version.png) |

All artifacts are under `/tmp/astra-design/`. I rendered them with Chromium. No project files were edited.

---

# 1. Formula Book — complete redesign

## What's wrong with it now

The current Formula Book behaves like a documentation page squeezed into a dialog.

At 1440 × 900, the current screenshot shows:

- An approximately 512px-wide dialog occupying almost the entire screen height.
- Five system globals before getting to the producer's own globals.
- Repeated explanations about missing dates.
- A reference guide accordion competing with the results.
- Three visible function entries before the viewport runs out.
- Examples, descriptions, warnings and values all competing for attention.

Even when the user knows exactly what they're looking for, the presentation makes them read.

There is also an actual discoverability defect: `formulaBook.ts` supplies unit entries, but `FormulaBookModal.tsx:9` excludes `unit` from `BOOK_KINDS`. The modal can therefore find unit entries without rendering their category.

**Replace the scrolling document entirely.**

## 1.1 Proposed desktop layout

[Rendered desktop mockup](file:///tmp/astra-design/Insert.png)

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Formula book                                                Camera rental / Qty     ×  │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ [ Search functions, names, units or errors…                     ] [ Reference line… ]  │
├────────────────┬───────────────────────────────────────┬───────────────────────────────┤
│                │                                       │                               │
│ All         34 │ ABS(…)                 Absolute value │ FUNCTIONS                     │
│ Functions    8 │ CEIL(…)                      Round up │                               │
│ Globals      4 │ CLAMP(…)                Limit a value │ CONVERT(quantity, from, to)   │
│ Schedule     5 │ ▎CONVERT(…)        Convert time units │                               │
│ Units        8 │ HOURS(…)              Hours per unit │ Convert a quantity between    │
│ References   5 │ MAX(…)                Largest value │ time units.                   │
│ Errors       4 │ MIN(…)               Smallest value │                               │
│                │ ROUND(…)          Round to decimals │ EXAMPLE                       │
│                │                                       │ ┌───────────────────────────┐ │
│                │                                       │ │ CONVERT(5, Day, Hour)     │ │
│                │                                       │ │ = 50                      │ │
│                │                                       │ └───────────────────────────┘ │
│                │                                       │ Day = 10 h · Hour = 1 h       │
│                │                                       │                               │
│                │                                       │ ARGUMENTS                     │
│                │                                       │ Quantity · Number or formula  │
│                │                                       │ From     · Original time unit │
│                │                                       │ To       · New time unit      │
├────────────────┴───────────────────────────────────────┴───────────────────────────────┤
│ ↑ ↓ Select     ↵ Insert     Esc Close                              [ Insert CONVERT ]  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

The important design decision is that **selecting an entry changes the explanation without moving the list**.

The user can compare `CEIL`, `ROUND`, `MIN` and `MAX` by pressing Down four times. The explanatory text never pushes another entry out of position.

### Dimensions

| Element | Desktop specification |
|---|---|
| Modal width | 900px, capped at available viewport |
| Modal height | 544–576px, capped at available viewport |
| Modal heading | Existing kit modal header |
| Search area | 16px horizontal padding, 32–34px control |
| Category navigation | 148px |
| Results | Flexible, minimum approximately 260px |
| Details | 288–304px |
| Result row | 36–38px fine pointer; 44px coarse |
| Footer | Approximately 52px |
| Borders | One separator between regions |
| Scrolling | Results and details independently |
| Entry padding | 12px horizontally |
| Detail padding | 16px |

The existing modal is taller than necessary and too narrow. This proposal makes it wider and substantially shorter.

There should be no individual borders around each result and no nested miniature cards for descriptions.

## 1.2 Information architecture

Use the following categories.

| Category | Contents | Typical right-hand value |
|---|---|---|
| All | Everything available in this context | Mixed |
| Functions | `ABS`, `CEIL`, `CLAMP`, `CONVERT`, `HOURS`, `MAX`, `MIN`, `ROUND` | Short purpose |
| Globals | Producer-defined variables | Evaluated value |
| Schedule | `SHOOT_DAYS`, `PREP_DAYS`, etc. | Current value |
| Units | Library unit definitions | Hours or type |
| References | Line properties, schedule references, contextual symbols | Meaning |
| Errors | Formula error codes and fixes | Short diagnosis |

Use **Globals**, not "Project Globals", and **Schedule**, not "System Globals", as the primary navigation labels. Those are closer to how producers think about the sources of their numbers.

The category name also communicates enough context that a result does not need a repeated badge saying "Function" on every row.

### Sorting

- Functions: alphabetical.
- Globals: alphabetical by symbol.
- Schedule: production days first, then prep, post and total duration.
- Units: time units together, followed by non-convertible units.
- References: Qty, Rate, Mult, Total, then contextual entries.
- Errors: predictable alphabetical or severity order.

The mockups use a selected Convert example to demonstrate the detail pane. In production, open to the last-used relevant category, defaulting to All or Functions. Never remember an old search query across unrelated openings.

## 1.3 Search should be the primary interaction

[Rendered search mockup](file:///tmp/astra-design/Search.png)

Search should understand what the producer means, not just the exact formula spelling.

Examples:

| Search | Expected useful results |
|---|---|
| `day` | Day, SHOOT_DAYS, PREP_DAYS and relevant examples |
| `round` | ROUND, CEIL |
| `hours` | HOURS, CONVERT, Hour |
| `crew` | CREW and matching project globals |
| `meal` | MEAL_RATE, MEAL_DAY |
| `quantity` | Line Qty, LINK_QTY |
| `@` | Line references |
| `#ref` | `#REF!` with a correction explanation |
| `convert week` | CONVERT, Week and matching conversion examples where relevant |

Recommended ranking:

1. Exact symbol or function match.
2. Beginning of symbol.
3. Beginning of a word in the display name.
4. Short purpose and aliases.
5. Descriptions and examples.

Reuse `searchFormulaBook` and its current tag parsing. Extend its entry metadata instead of introducing a separate search implementation in the modal.

When the user starts typing from a category, search all categories. The visible category selection should move to All. A user looking for `Day` should not get an empty result just because Functions was selected.

Users can then narrow the results by choosing a category.

When no match exists:

> No matches for “WEEKRATE”.  
> Try a function, unit or global name.

Include a Clear search action. Do not include another list of tips beneath the empty state.

### Important interaction

The current search automatically expands the Reference Guide when matching guide rows are found (`FormulaBookModal.tsx:151–157`).

Remove that behavior. Search must not dynamically introduce a large block of content above the results.

References and errors become ordinary searchable entries. There is no Reference Guide accordion.

## 1.4 Redesign each entry type

The details pane is where the product can teach the producer something useful.

### A. Function

```text
FUNCTION

CEIL(value)

Round up to a whole number.

EXAMPLE

  CEIL(CREW / 5)
  = 3

CREW = 12
```

A second useful example:

```text
FUNCTION

CONVERT(quantity, from, to)

Convert between time units.

EXAMPLE

  CONVERT(5, Day, Hour)
  = 50

Day = 10 h · Hour = 1 h
```

The example should use the existing formula engine. The displayed result should reflect the project's actual unit definitions and relevant global values, or explicitly say it is an illustrative example.

If the project's Day definition changes to 12 hours, the conversion example should reflect 60 hours, not continue displaying 50.

### B. Global

```text
GLOBAL

MEAL_DAY                              288

Daily catering allowance

FORMULA

  CREW * MEAL_RATE
  = 288

INPUTS
CREW                                    12
MEAL_RATE                               24

                            Edit in Library ↗
```

Do not display the complete definition in the results list. The list should show `MEAL_DAY` and `288`. Its selected details should explain why.

For a manually entered number, omit the formula and input sections.

Where the existing global usage summary is available, one small additional line is useful:

> Used by 3 budget lines.

### C. Schedule value

```text
SCHEDULE

SHOOT_DAYS                              5

Production days in the active schedule.

SOURCE
Active schedule · Active calendar
```

Missing dates:

```text
SCHEDULE

PREP_WEEKS                  Dates not set

Set the prep start and production start
in Calendar to calculate prep weeks.

Formula value while unset: 0
```

This separates two facts which the current interface blurs:

- There is insufficient schedule information to calculate a meaningful value.
- The existing formula engine has specific fallback semantics.

Do not show `= 0` and `Dates not set` beside one another as equally valid headline values. Lead with the state; explain the fallback in the details.

### D. Unit

```text
UNIT

Day                                 10 h

Time unit

EXAMPLES

  HOURS(Day)
  = 10

  CONVERT(5, Day, Hour)
  = 50

This definition is shared across versions.

                             Edit in Library ↗
```

A non-time unit:

```text
UNIT

Each                            Quantity

Use for repeated purchases.

Examples:
  3 vehicles × £1,000 = £3,000

Each cannot be converted to hours.
```

Do not let the generic Insert button insert a bare unit into arbitrary numeric formula positions. Unit insertion should only be available when the formula editor is expecting a unit argument.

Examples:

- Inside `HOURS(` → Insert Day is meaningful.
- Inside `CONVERT(5, ` → Insert Day is meaningful.
- Inside `5 * ` → Day is not a numeric symbol.

Outside a valid unit argument, offer **Insert HOURS(Day)** for time units or show the usage example instead.

This must go through existing unit binding and serialization.

### E. Line reference

```text
REFERENCE

@Line.Total

The referenced line's amount before
fringes and currency conversion.

EXAMPLE

  @Camera rental.Total * 0.10

  Camera rental                 £5,000
  Result                          £500

                          [ Choose line… ]
```

The current `onReferenceLine` integration already opens the line picker. Keep it.

Do not render every budget line multiplied by every possible property in the main reference list. On a large budget that would turn the reference browser back into a giant list.

Instead:

1. Choose the reference type.
2. Invoke the existing line picker.
3. Choose the line, ideally with the property preselected.
4. Restore focus and the expression caret.

The details pane should clearly distinguish:

- `@Line.Qty` — charged effective quantity.
- `LINK_QTY` — live schedule count in the current linked line.
- `@Line.Total` — line base amount before fringes and currency conversion.

This is particularly important now that schedule conversion and fixed-fee rules exist.

### F. Errors

```text
FORMULA ERROR

#REF!

A referenced item is unavailable.

CHECK
• The referenced line still exists.
• The property is Qty, Rate, Mult or Total.
• The referenced unit still exists.

                          [ Close ]
```

Error entries do not need an Insert action.

Ideally, opening Formula Book from a flagged field preselects the matching error. Reuse the existing `FORMULA_ERROR_FIXES` registry.

## 1.5 Browsing versus inserting

The current component already has most of the necessary distinction through `showInsert`, `onInsert` and `onReferenceLine`.

Make that distinction visible.

### Opened from a formula field

```text
Formula book                         Camera rental / Qty
```

Footer:

```text
↑ ↓ Select    ↵ Insert    Esc Close       [ Insert CEIL ]
```

One primary action for the selected entry.

For a function, use the existing `entry.insert` value, which includes the opening parenthesis. Do not insert illustrative argument names into a real formula.

For a global, insert its symbol.

For a reference, use **Choose line…**.

### Opened from Library

[Reference-mode mockup](file:///tmp/astra-design/Book.png)

```text
Formula book                                  Reference
```

Footer:

```text
↑ ↓ Select    ↵ Copy    Esc Close          [ Copy example ]
```

The current Done button is redundant in a reference browser with a header close affordance. Replace it with the useful action.

- Function → Copy example.
- Global → Copy symbol.
- Unit → Copy example.
- Schedule → Copy symbol.
- Reference → Copy syntax when useful.
- Error → no copy action needed.

Copy confirmation should be a short, non-blocking state on the action itself: **Copied** followed by the normal label.

No success modal.

## 1.6 Keyboard behavior

This is a productivity tool. Give it command-palette behavior.

| Key | Behavior |
|---|---|
| F1 / existing Book action | Open with search focused |
| Typing | Filter results |
| ↑ / ↓ | Change selected result without leaving search |
| Page Up / Page Down | Move by visible results |
| Home / End | First/last result when navigating the list |
| Enter | Run selected action |
| Esc | Close and restore the invoking field |
| Tab | Move between search, category navigation, result list, details controls and footer |
| Shift+Tab | Reverse traversal |

Keyboard focus and visual selection must agree.

For accessibility, use a search/combobox relationship with the results list where appropriate, an active descendant, selectable options and a polite result count. Keep the category navigation separately operable.

Avoid one tab stop per entry and one Insert button per row.

Handle `event.isComposing` before custom Enter behavior. Escape should dismiss the active inner surface first if a line picker is open.

## 1.7 Narrow layout

[390px phone mockup](file:///tmp/astra-design/Mobile.png)

At constrained widths, the desktop design cannot simply squeeze three columns together.

```text
┌────────────────────────────────────────┐
│ Formula book                         × │
│ [ Search…                            ] │
│ All  Functions  Globals  Schedule  →  │
├────────────────────────────────────────┤
│ ABS(…)                 Absolute value │
│ CEIL(…)                      Round up │
│ CLAMP(…)                Limit a value │
│ ▎CONVERT(…)        Convert time units │
│ HOURS(…)               Hours per unit │
├────────────────────────────────────────┤
│ CONVERT(quantity, from, to)           │
│ Convert between time units.           │
│                                        │
│   CONVERT(5, Day, Hour)                │
│   = 50                                 │
│                                        │
│ Day = 10 h · Hour = 1 h               │
├────────────────────────────────────────┤
│                      [ Insert CONVERT ]│
└────────────────────────────────────────┘
```

Recommended breakpoints based on available modal width:

- **≥800px:** three columns.
- **600–799px:** category selector above a two-column results/details layout.
- **<600px:** categories above results, selected details underneath, sticky bottom action.
- **Very short viewport / keyboard open:** prioritize search, results and action; collapse the longer explanation behind Details.

The rendered phone study uses a horizontally scrollable category strip. In implementation, I would compare that against a single compact category picker, particularly at 320–390px.

## 1.8 Component structure

Keep the existing public modal API. Extract responsible components rather than growing `FormulaBookModal.tsx`.

```text
src/components/budget/formulaBook/
    FormulaBookModal.tsx
    FormulaBookNavigation.tsx
    FormulaBookResults.tsx
    FormulaBookDetails.tsx
    FormulaBookFooter.tsx
    useFormulaBookSelection.ts

src/lib/budget/
    formulaBook.ts
    formulaBookGuide.ts
```

Existing integration points:

- `FormulaBookModal.tsx:9` — incomplete category list.
- `FormulaBookModal.tsx:24–96` — reference guide metadata.
- `FormulaBookModal.tsx:114–157` — query and guide state.
- `FormulaBookModal.tsx:160–260` — card-list rendering.
- `formulaBook.ts:18–39` — entry model.
- `formulaBook.ts:239–262` — unit entries.
- `formulaBook.ts:270–300` — search and insertion.
- `FormulaField.tsx` — invoking field, insertion and caret restoration.

The reusable visual primitives already exist: kit Modal, ModalFooter, buttons, search inputs, segmented controls and existing line reference picker.

**No ui-kit change required.**

---

# 2. Library — redesign the entire workspace

## 2.1 The underlying problem

Right now, Library feels like eight independently implemented settings screens rather than one coherent production budgeting workspace.

The latest screenshots show:

- A left navigation rail.
- A large gap.
- A centered white card with a maximum width.
- A tiny explanatory sentence at its top.
- An add action at the opposite end.
- A spreadsheet with sometimes two columns, sometimes eight.
- A permanent red delete icon on every row.
- A large amount of empty space below.
- Different creation conventions depending on the current section.

The result is especially obvious in Groups, where a two-column table stretches Name and Colour across almost 1,000px, surrounded by a mostly empty page.

The answer is not to fill that empty space with more information.

**Make the top and left alignment consistent, make the spreadsheet columns meaningful, and allow a short table to be short.**

## 2.2 Proposed shell

[Rendered Library — Fringes](file:///tmp/astra-design/Fringes.png)

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Budget     Cost Report     Expenses     Library                          Budget: v01   │
├───────────────────┬────────────────────────────────────────────────────────────────────┤
│ SETUP             │ Fringes     Shared across versions                    [ + Fringe ] │
│                   ├────────────────────────────────────────────────────────────────────┤
│ General           │                                                                    │
│ Overtime          │ NAME          CALCULATION     RATE      PER     CUTOFF     GROUPS  │
│                   │ Payroll       Percent        12.5%       —      £8,000     Crew  ⋯ │
│ DEFINITIONS       │ Hourly fee    Fixed per unit £2.00     Hour       —        —     ⋯ │
│                   │ Equipment     Flat          £75.00       —        —        Kit   ⋯ │
│ Fringes         3 │                                                                    │
│ Groups          6 │                                                                    │
│ Globals         4 │                                                                    │
│ Units           8 │                                                                    │
│ Currencies     39 │                                                                    │
│ Markups         3 │                                                                    │
└───────────────────┴────────────────────────────────────────────────────────────────────┘
```

### Shell specification

| Element | Recommendation |
|---|---|
| Navigation | 176–184px, full workspace height |
| Navigation padding | 8px horizontal |
| Navigation item | 32px minimum, 12px label |
| Navigation groups | Setup / Definitions |
| Section header | 48–56px |
| Section title | 15–16px semibold |
| Shared scope | 11px muted, adjacent to title |
| Section content | 16px inset, aligned with header |
| Table header | Existing Glide header recipe |
| Table rows | Approximately 30–34px, platform appropriate |
| Table outline | One subtle border |
| Actions | One primary creation action, optional contextual secondary actions |
| Table height | Content-driven for short lists; available-height scrolling for long lists |

### Remove

- The centered `max-w-5xl` treatment for regular Library spreadsheets.
- Empty card headers.
- Most persistent hint paragraphs.
- Separate permanent info and delete icon columns.
- Full-width cells that communicate only a short hex value.
- Instructions explaining standard spreadsheet interactions.

### Keep

- Existing eight sections.
- Remembered Library section.
- Per-table saved views.
- Shared Glide grid.
- Existing delete protection.
- Shared modal editors for complex definitions.
- Existing project/version navigation.

Touchpoints:

- `BudgetLibraryView.tsx:899–906`
- `BudgetLibraryTable.tsx:175–228`
- `BudgetLibraryNav.tsx`
- `src/lib/budget/librarySections.ts:7–14`

## 2.3 Navigation

I would initially retain the current section names and order, grouping them visually:

```text
SETUP
  General
  Overtime

DEFINITIONS
  Fringes          3
  Groups           6
  Globals          4
  Units            8
  Currencies      39
  Markups          3
```

Counts should be secondary and aligned. They should reflect saved items, not unfinished drafts.

Do not add icons purely to decorate the left navigation. The eight labels are distinguishable.

The selected section uses the existing neutral selection treatment. There is no need for every section to have its own colour.

The single **Shared across versions** note belongs in the section header. It replaces repeated sentences throughout the screens.

### Narrow navigation

When the workspace cannot comfortably fit the rail and the active table:

```text
[ Fringes ▾ ]                        [ + Fringe ]
```

Use a single kit section picker. Do not leave an eight-item horizontal navigation strip consuming a second scrolling region alongside Glide.

Preserve the active section and its view preferences when switching between layouts.

---

# 3. Library section designs

## 3.1 General — compact settings, not a dashboard

[General mockup](file:///tmp/astra-design/General.png)

General has very little data. It should look like a settings form.

```text
General                                      Shared across versions

Money

Base currency                             [ £ GBP             ▾ ]
Decimal places                            [ 2                 ▾ ]
Negative amounts                          [ (1,250.00)        ▾ ]

Posting

Fringes                                   [ Top sheet         ▾ ]


Amount preview                              £1,250.00   (£1,250.00)
```

### Changes

- Use one aligned form, maximum width approximately 600–640px.
- Group monetary formatting separately from fringe posting.
- Put the label and selection on the same row.
- Use a live monetary example instead of explaining decimals and negatives in prose.
- Move cost-tracking context into Cost Report or a collapsed details section.
- Keep the base-currency change confirmation and its existing consequences.

The live preview is more useful than the current explanation of number-format settings.

For Fringe posting, the control can show contextual descriptions in the menu:

| Option | Explanation |
|---|---|
| Top sheet | Combine fringes at the top level |
| Category | Show fringes within categories |
| Account | Show fringes within accounts |

Use the existing posting terminology and implementation. Avoid implying a different calculation policy.

**Cut:** “Chart and library are shared across every budget version.” The section header already communicates this.

**Touchpoints:** `BudgetLibrarySections.tsx:168–252`, `BudgetLibraryView.tsx:666–681`.

---

## 3.2 Overtime — show the rules people actually compare

[Overtime mockup](file:///tmp/astra-design/Overtime.png)

The current Crew and Cast cards compress several policy decisions into sentences:

> 10h day · 10h ×1.5 → 12h ×2 · round 15m · starts at call …

That is difficult to compare across two profiles.

Use aligned columns.

```text
Overtime                                          [ Manage profiles… ]

DEFAULT PROFILE   DAY     OVERTIME TIERS          BREAKS     ROUNDING    START
Crew              10h     10h ×1.5 → 12h ×2      Unpaid     15 min      Call
Cast               8h      8h ×1.5 → 12h ×2      Paid       15 min      Arrival
```

No dedicated delete column. No fake spreadsheet editing if these values are controlled in the profile editor.

Click the row or its explicit Edit action to open the existing shared overtime profile manager. Read-only users should get View.

The table should reflect the existing default crew/cast profiles and clearly indicate missing or retired profiles.

### Useful copy

> Confirmed reports keep their saved pay terms.

That is a meaningful consequence worth retaining.

### Cut

> Open Overtime profiles to configure.

An explicit **Manage profiles…** button already communicates that.

**Touchpoints:** `BudgetLibrarySections.tsx:259–305`; shared overtime profiles editor.

Do not create another overtime calculator or a separate set of Budget-only profiles.

---

## 3.3 Fringes — the highest-priority Library fix

[Fringes mockup with pending row](file:///tmp/astra-design/Fringes.png)

The direct-add interaction is the right direction for speed, but the persisted default is problematic.

The current code:

- `BudgetLibraryView.tsx:703–708`: immediately appends a new fringe.
- `model.ts:237–245`: defaults to Percent and zero.

The new screenshot consequently shows:

```text
New Fringe     Percent      0       0.00
```

That conflicts with the requirement that a producer explicitly choose the calculation and value.

**Keep the row. Remove the silent saved default.**

### Proposed columns

| Column | Suggested width | Behavior |
|---|---:|---|
| Name | 200px+ | Editable |
| Calculation | 148px | Percent / Fixed per unit / Flat |
| Rate | 104px | Context-sensitive percent or money |
| Per | 100px | Time unit or line unit |
| Cutoff | 100px | Percentage cutoff |
| Posting | 112px | Existing posting picker |
| Groups | 160px+ | Existing multi-picker |
| Actions | 32px | More menu |

The current Percent and Amount columns should become a single **Rate** column.

That is a display/editing adapter, not a data-model change. The underlying `percent` and `amountCents` fields remain as they are.

```text
NAME              CALCULATION       RATE       PER       CUTOFF     POSTING
Payroll           Percent           12.5%        —       £8,000     Top sheet
Hourly fee        Fixed per unit    £2.00      Hour         —       Account
Equipment cover   Flat             £75.00        —          —       Category
```

The visible cells should reflect the chosen calculation:

| Calculation | Rate | Per | Cutoff |
|---|---|---|---|
| Percent | Percentage | — | Editable |
| Fixed per unit | Money | Editable | — |
| Flat | Money | — | — |

A dash means not applicable. A visible zero means the producer explicitly set zero.

Do not display a disabled Amount field containing `0.00` beside every percent value.

### Creation interaction

Click **+ Fringe**.

A draft row appears at the bottom and scrolls into view:

```text
[ Night premium ]   [ Choose… ▾ ]   [ Required ]   —   —   Top sheet   —   ✓ ×
```

Interaction:

1. Focus Name.
2. Tab to Calculation.
3. Select Fixed per unit.
4. Rate becomes a money field.
5. Per becomes available.
6. Enter a rate.
7. Tab through optional fields or press Enter to create.
8. Escape discards the draft.

The draft is a temporary UI row keyed independently from actual project entities.

- No library dispatch before valid confirmation.
- No accidental persisted `New Fringe`.
- No required modal.
- Deliberately entered `0` is valid.
- Changing calculation must not accidentally carry `12.5%` into `£12.50`.
- Restore focus to the new row on completion.
- One undo entry.

Reuse `groupDraftFromName`, `fringeDraftFromName`, `validateGroupDraft`, fringe validation and `validatePendingCreates` in `src/lib/budget/creationDrafts.ts`.

The normal existing-row edit flow remains commit-on-blur.

### Advanced properties

Fringe colour, notes and less frequently used properties can stay in the shared detailed fringe editor, reached through the row menu.

This preserves spreadsheet speed without requiring every possible setting to occupy a column.

### Copy to remove

Current:

> Percent, fixed per unit or flat; optional cutoff. Fixed per unit uses the line unit unless a time basis is set.

Replace with contextual information when the producer actually uses the relevant control:

- Per: **Line unit**.
- Unit picker tooltip: “Convert the charged quantity to this unit before applying the fringe.”
- Cutoff tooltip: “Maximum amount subject to this percentage.”

**Touchpoints:** `BudgetLibraryView.tsx:62–71,695–716`; `BudgetLibraryTable.tsx`; `libraryInputs.ts:244–305`; `creationDrafts.ts`.

---

## 3.4 Groups — distinguish sections from assignable tags

[Groups mockup](file:///tmp/astra-design/Groups.png)

The latest version correctly separates inclusion from Library definitions, but the table now makes two different concepts look identical:

- Above the Line, Below the Line, Post Production and Other.
- Custom groups like Optional Equipment.

They do not behave identically in the Budget sheet.

### Proposed columns

```text
NAME                    TYPE        COLOUR       LINES · V01    INCLUDED SUBTOTAL
Above the Line          Section     ● Blue              1          £112,500
Below the Line          Section     ● Green             0                £0
Post Production         Section     ● Violet            0                £0
Other                   Section     ● Amber             0                £0
Optional equipment      Group       ● Orange            2                £0
Rebate eligible         Group       ● Mint              1          £112,500
```

- **Type**: read-only Section or Group.
- **Colour**: small swatch with a concise value, existing `ColorField`.
- **Lines**: current version matching count.
- **Included subtotal**: current version's included subtotal before general markups.

Use the existing group summaries in the budget read model. Do not recalculate subtotals in the table.

For custom colours, the mockup's friendly colour names should become the actual hex value or the canonical palette name if already available. Avoid inventing a colour-naming registry.

A small footer is justified:

> Lines can belong to more than one group.

Otherwise the visible subtotal column risks implying that group totals can be summed.

### Creation

Click **+ Group** and immediately focus the new pending Name cell.

```text
[ Optional drone work                 ]     Group     ● Orange       ✓ ×
```

- Enter creates the group.
- Escape cancels.
- Choose a default colour automatically.
- No modal.
- No mandatory colour selection.
- No In Budget control.

Use the same draft and validation as Inspector quick creation.

### Actions

- Rename.
- Edit colour.
- Edit details.
- Show matching lines.
- Delete, when permitted.

Built-in Sections need clearly differentiated actions. Do not present a normal destructive action when the underlying domain policy prohibits deletion.

The header can have a secondary **Version inclusion ↗** action that opens the Budget sheet's Version inspector. This gives producers a discoverable route to scenario controls without placing those controls inside the shared definitions table.

**Touchpoints:** `BudgetLibraryView.tsx:72–77,721–741,938–943`; `BudgetInspector.tsx:508–580`; `calc.ts` group summaries.

---

## 3.5 Globals — move the producer's values to the top

[Globals mockup](file:///tmp/astra-design/Globals.png)

The current screen makes the producer read a collection of schedule cards before reaching the editable values they came to manage.

Reverse the order.

```text
Globals     Shared across versions

                        [ Formula book ] [ Starter globals… ] [ + Global ]


Project globals

SYMBOL          DESCRIPTION           VALUE OR FORMULA                      RESULT
CREW            Core crew             12                                       12
MEAL_RATE       Meal allowance        24                                       24
MEAL_DAY        Daily catering        =CREW * MEAL_RATE                       288
CAMERA_HOURS    Camera rental         =CONVERT(SHOOT_DAYS, Day, Hour)          50


⌄ Schedule values     Read only

SYMBOL          SOURCE                                                VALUE
SHOOT_DAYS      Scheduled production days                                 5
PREP_DAYS       Calendar days before production                Dates not set
PREP_WEEKS      Prep days ÷ 5                                  Dates not set
POST_WEEKS      Post days ÷ 5                                               2
TOTAL_WEEKS     Calendar span ÷ 7                                           3
```

### Why show Value or formula and Result separately?

Because a global can currently look like a plain value when it is actually driven by a formula.

For a budgeting spreadsheet the distinction matters:

```text
MEAL_DAY     =CREW * MEAL_RATE       288
```

is immediately understandable.

The formula should use the readable display representation. Never show internal IDs or serialization tokens.

The Result column is calculated and must use the existing calculated-cell role. Formula errors belong there, with the explanation available through the existing error feedback.

For ordinary numerical values, consider showing `—` in Result where repetition is visually noisy, provided the distinction between a literal and formula is still obvious. The mockup shows both to demonstrate column alignment.

### Schedule values

Replace the cards with a compact, collapsible read-only table.

The cards currently repeat the same kinds of information:

- Name.
- Symbol.
- Description.
- Value.
- Missing date warning.
- An instruction to set dates.

Most of this is already available in the Formula Book.

Keep:

- Symbol.
- Concise source description.
- Current value or specific missing state.

Remove:

- Repeated “Set the calendar dates to measure this value.”
- Formula tutorials in each card.
- Multiple versions of the same date warning.

A single action can appear when appropriate:

> Prep dates missing · Open Calendar

### Creation

Click **+ Global**.

```text
[ MEAL_RATE ]     [ Meal allowance ]     [ 24 ]    24     ✓ ×
```

- Symbol and value required according to the existing validation model.
- Description optional.
- Uppercase normalization.
- Global/unit/function collision protection.
- Inline `=formula`.
- Enter to create.
- Escape to cancel.
- One undo.

Reuse the same underlying validation and creation behavior in the Inspector.

Global renames must continue through the canonical rename plan so references update correctly.

### Copy

Replace:

> Value accepts a number or =formula; broken formulas show their error in the cell.

With a field placeholder on the creation row:

> Number or =formula

Replace **Add starter globals** with **Starter globals…** in the toolbar; keep the chooser's explicit Add action.

**Touchpoints:** `BudgetLibraryView.tsx:331–489,748–802`; `BudgetLibrarySections.tsx:315 onward`; `BudgetInspector.tsx:79–147,586–662`.

---

## 3.6 Units — make the conversion model understandable

[Units mockup](file:///tmp/astra-design/Units.png)

```text
NAME       PLURAL       TYPE          HOURS PER UNIT       LINES · V01
Day        Days         Time                      10                 1
Hour       Hours        Time                       1                 0
Week       Weeks        Time                      50                 0
Month      Months       Time                     200                 0
Each       Each         Quantity                   —                 2
Flat       Flat         Flat                       —                 0
Allow      Allow        Flat                       —                 0
Percent    Percent      Percent                    —                 0
```

### Changes

- Rename Hours to **Hours per unit**.
- Disable Hours for non-time units.
- Distinguish missing hours from zero.
- Show active-version usage.
- Make Type's meaning discoverable from its picker descriptions.

| Type | Picker explanation |
|---|---|
| Time | Can convert using hours per unit |
| Quantity | Quantity × rate × multiplier |
| Flat | Fixed-price deals |
| Percent | Calculates a percentage |

The Flat row requires particular care because legacy lines can retain their historical multiplication behavior. Do not imply that changing the shared unit definition converts existing deals.

### Creation

Click **+ Unit**.

```text
[ Vehicle ]   [ Vehicles ]   [ Quantity ▾ ]     —     ✓ ×
```

- Default Type may be Quantity.
- A generated plural can be offered as a draft convenience.
- Selecting Time activates Hours per unit.
- Required hours validation applies before a new time unit is available for conversion.
- Existing unit ID remains stable across rename.

Retain the existing dependency review when hours change. Its confirmation should explain the impact in producer terms:

> Changing Day from 10 to 12 hours affects 7 linked lines and 2 formulas across 3 versions.

Follow with the current dependency examples if available.

Do not put a permanent warning above the whole table.

**Touchpoints:** `BudgetLibraryView.tsx:83–88,519–550,814–831`; `libraryInputs.ts:534–541`; `units.ts` dependency and collision helpers.

---

## 3.7 Currencies — fix creation and clarify exchange direction

[Currencies mockup](file:///tmp/astra-design/Currencies.png)

There is a concrete usability defect here.

`BudgetLibraryView.tsx:89–92` makes Code read-only. `BudgetLibraryView.tsx:852–856` creates a generated identifier such as `CUR1`.

That can leave the producer with a new currency they cannot meaningfully identify.

### Proposed layout

```text
Currencies     Shared across versions                  [ Sync rates ] [ + Currency ]

1 USD = 0.7920 GBP  ·  Last sync 16 Dec, 14:20

CODE          SYMBOL          GBP PER UNIT          LINES · V01
GBP           £               1.0000 · Base                   3
USD           $               0.7920                          0
EUR           €               0.8524                          0
CAD           $               0.5582                          0
JPY           ¥               0.0053                          0
NZD           $               Missing rate                    0
```

### Currency creation

The draft row makes Code editable **before** committing:

```text
[ AED ]        [ د.إ ]          [ 0.2156 ]         ✓ ×
```

- Focus Code.
- Normalize case and validate uniqueness.
- Accept supported code formats.
- Offer the existing currency catalogue where available.
- Allow the rate to remain explicitly missing.
- After creation the code becomes a stable identifier; symbol and rate remain editable.
- Never generate a meaningless permanent code.

Avoid a per-row "ECB" or "Manual" source column unless the underlying model actually records rate provenance. `BudgetCurrency` currently has code, symbol and rate, not sufficient information to label every rate's origin reliably.

### Rate direction

“Rate to base” is technically correct but unnecessarily abstract.

If the base currency is GBP, the column header should be:

> GBP per unit

The selected row can show:

> 1 USD = 0.7920 GBP

It should use the current selected currency rather than a hardcoded USD example.

### Missing rate

Show **Missing rate** in a restrained warning colour. Do not render `0`, `1.0000`, or an ambiguous blank where the rate is actually unavailable.

Retain the immutable base rate of one.

### Copy

Cut:

> Missing rate warns, never 1:1.

The missing-rate cell and the specific calculation warning should communicate that directly.

**Touchpoints:** `BudgetLibraryView.tsx:89–93,569–574,840–870`; existing currency parsing, sync and protected deletion helpers.

---

## 3.8 Markups — turn it into an adjustment ledger

[Markups mockup](file:///tmp/astra-design/Markups.png)

This is the section with the biggest gap between the underlying feature and the interface.

The engine now knows:

- Which lines qualify.
- The qualifying base.
- Whether fringes are included.
- Which groups apply.
- The signed amount.
- Ordinary adjustment versus estimated incentive.
- Gross and net estimates.

The table currently shows Name, Kind, Calc, Percent, Amount and Compound.

It exposes the storage model instead of the financial result.

### Proposed layout

```text
Markups       Shared across versions                                  [ + Adjustment ]

ADJUSTMENT          TREATMENT             RATE   APPLIES TO          BASIS        EFFECT · V01
Contingency         Markup                 10%   Whole budget        Base + fringes    +£11,250
Production rebate   Estimated incentive    5%   ● Rebate eligible   Base only           −£5,000
Equipment discount  Discount               2%   ● Optional equipment Base only               £0

                                      Line costs     Gross      Estimated incentives   Net estimate
                                      £112,500       £123,750          −£5,000          £118,750
```

### Columns

| Column | Source |
|---|---|
| Adjustment | Existing markup name |
| Treatment | Markup / Charge / Discount / Credit / Estimated incentive |
| Rate | Percentage or formatted fixed amount |
| Applies to | Whole budget, group names or existing legacy scope summary |
| Basis | Base cost, fringes or both |
| Effect · v01 | Signed computed markup amount |
| Actions | Shared row menu |

Move the following out of the primary table and into the detailed editor:

- Compound.
- Cap.
- Calculation configuration.
- Full scope selection.
- Extended explanations.

They remain available, but they are configuration details rather than primary financial information.

### Scope display

Normal:

```text
Whole budget
● Rebate eligible
● UK spend +2
```

Exceptional:

```text
No groups selected
Missing group
No included lines
```

These states are materially different. They should not all present as an unexplained £0.

A zero-effect row should expose its reason through hover, keyboard focus or the details action.

### Creation

I would keep the modal for adjustments.

Unlike a group, an adjustment has sufficient configuration and financial consequence to warrant it.

However, **+ Adjustment should open an unsaved draft**, rather than first creating a permanent default adjustment and then asking the user to edit it.

The modal should present, in order:

1. Name.
2. Treatment.
3. Percentage or fixed amount.
4. Applies to.
5. Basis.
6. Advanced options.
7. Live impact preview.

Example:

```text
Production rebate

Treatment       [ Estimated incentive  ▾ ]
Calculation     [ Percent              ▾ ]
Rate            [ 5                    ] %

Applies to      [ Selected groups      ▾ ]
                ● Rebate eligible

Basis           [ Base cost only       ▾ ]

▸ Advanced

─────────────────────────────────────────
1 qualifying line              £100,000
Estimated incentive             −£5,000
Net estimate after adjustment   £118,750
─────────────────────────────────────────

                     Cancel    [ Add adjustment ]
```

Creation requires an explicit Add action. Editing an existing adjustment can preserve the current commit behavior.

### Naming

I would eventually rename the user-facing section **Adjustments**, because it contains charges, discounts, credits and incentives as well as markups.

For minimal disruption, the current mockup keeps Markups as the navigation label and uses **+ Adjustment**. The internal section ID can remain `markups` either way.

### Copy

Cut:

> Applied after category totals; open a row to edit.

Replace it with financial information. The table's Effect column and total strip already communicate what the feature does.

**Touchpoints:** `BudgetLibraryView.tsx:94–101,580–588,654–659,875–888`; `BudgetMarkupModal.tsx`; `calc.ts:246–337`; `markupScope.ts`.

---

# 4. Shared Library interaction model

The visual improvements will not stick if each section continues developing a separate editing convention.

## 4.1 One creation policy

| Entity | Fast creation | Advanced editing |
|---|---|---|
| Group | Inline name | Shared group details |
| Fringe | Inline draft with explicit calculation and rate | Shared fringe details |
| Global | Inline symbol and value/formula | Existing formula editor |
| Unit | Inline name, type and applicable hours | Existing unit fields |
| Currency | Inline code, symbol and optional rate | Existing currency fields |
| Adjustment | Draft modal with preview | Same adjustment modal |
| Overtime profile | Existing profile manager | Same profile manager |

The principle is simple:

**If the producer can safely create it in one spreadsheet row, create it in one spreadsheet row.**

Do not make a modal mandatory for a group name. Do not pretend a complex targeted incentive can be safely configured with a single placeholder row.

### Draft behavior

A reusable creation-row controller should own:

- Current draft.
- Target section.
- Draft row key.
- Validation errors.
- First focus target.
- Commit.
- Cancel.
- Focus restoration.

It can be implemented around the existing `BudgetLibraryTable` and `InlineGlideTable`, using a special temporary row rather than a second spreadsheet.

The draft must survive normal Tab navigation between its cells. A blur from the name field into the rate field must not prematurely save a fringe.

Existing entities should continue using normal spreadsheet edits.

### Shared entity data

Use the same model interfaces and validators for:

- Library creation.
- Inspector creation.
- Sheet picker creation.
- Unknown-name paste review.
- Detailed edit forms.

The surfaces can have different presentations without having different definitions of valid data.

## 4.2 Row actions

The current permanent red trash icon dominates small tables.

In Groups, there is an info icon and a red delete icon for every row. For four built-in groups, that creates eight action targets before the producer has selected anything.

Replace with one consistent action lane:

```text
Optional equipment     Group     ● Orange      2      £0      ⋯
```

Context menu:

```text
Edit details…
Rename
Show matching lines
──────────────────
Delete group…
```

Only include actions appropriate to the entity.

- Name cells remain directly editable.
- Colour swatches open the existing colour control.
- A row's More action exposes management.
- Right-click surfaces the same commands.
- Keyboard opening must reach the same menu.
- Touch must have a visible target without relying on hover.

Reuse the shared `ContextMenuItem` implementation.

Delete remains destructive and separated inside the menu. Existing guarded delete plans remain authoritative.

**Touchpoints:** `BudgetLibraryTable.tsx:172–173,210–225`; `BudgetLibraryView.tsx:590–650`.

## 4.3 Empty states

Do not use large illustrations, onboarding cards or paragraphs.

| Section | Empty text | Action |
|---|---|---|
| Fringes | No fringes yet | Add fringe |
| Groups | No custom groups yet | Add group |
| Globals | No project globals yet | Add global / Starter globals |
| Units | No units available | Add unit |
| Currencies | No additional currencies | Add currency |
| Markups | No adjustments yet | Add adjustment |

Where built-in entries exist, do not label the whole table empty. Groups with only the four Sections should still show those rows.

Use the existing table header followed by a compact empty row. Around 64–80px is sufficient.

## 4.4 Validation and destructive actions

Use the existing floating feedback pattern.

Bad:

```text
Please review your entries.
```

Better:

```text
Payroll needs a percentage.
```

```text
USD already exists.
```

```text
Day needs positive hours for conversion.
```

```text
MEAL_RATE is used by three formulas.
```

When there is a dependency confirmation, explain the consequence first. Technical entity IDs and store terminology stay out of the copy.

---

# 5. Inspector — remaining refinements

## 5.1 One compact header

[Line Inspector mockup](file:///tmp/astra-design/Line.png)

The current panel spends a full row announcing “Inspector” immediately below an Inspector button.

Remove that heading row.

```text
┌─────────────────────────────────────┐
│ [ Line | Version ]    Library ▾   × │
├─────────────────────────────────────┤
│ Camera rental                   £0 │
│ Excluded by Optional equipment     │
│                                    │
│ Account   1100 Story & Rights      │
│ Unit      Day · GBP                │
│ Qty ƒ     SHOOT_DAYS * 2           │
│ Source    SHOOT_DAYS = 0           │
│                                    │
│ GROUPS                             │
│ ☑ ● Optional equipment    Excluded │
│ ☐ ● Rebate eligible                │
│ + New group                        │
│                                    │
│ FRINGES                            │
│ ☐ Payroll                    12.5% │
│ ☐ Hourly fee               £2 flat │
│ + New fringe                       │
│                                    │
│ LINE ESTIMATE                      │
│ 0 days × £1,200                 £0 │
│ Included in v01                 £0 │
└─────────────────────────────────────┘
```

Header remains sticky while content scrolls.

- Left: Line / Version.
- Right: Library dropdown and Close.
- Keep the aside's accessible name.
- Use the current kit segmented control.
- Remove repeat text such as “On this line” from every checklist item.

Use the entity name itself as the checkbox label.

## 5.2 Fix the selected-line fringe calculation display

**This is the most important Inspector correction.**

The latest screenshot shows Camera rental selected:

- Excluded.
- £0 estimate.
- No Payroll assignment.
- Payroll displays £12,500.

That amount belongs to the entire budget's included lines.

`BudgetInspector.tsx:196–212` iterates every included line to build `fringeImpact`. That version-level aggregate is then displayed under the selected-line fringe configuration at `437–475`.

Use the selected computed line instead.

`calc.ts:706–713` already exposes the per-line fringe contributions in base currency.

Example:

```text
Selected line: Main unit

FRANGES
☑ Payroll                    12.5%
                              £12,500

☐ Hourly fee                 £2/hour
```

For the excluded camera line:

```text
FRINGES
☐ Payroll                    12.5%
☐ Hourly fee                 £2/hour
```

For a directly applied fringe on an excluded line:

```text
☑ Hourly fee                 £2/hour
  Estimate £20 · Included £0
```

Only show an amount when it communicates a contribution from the current selection.

### Inherited fringes

The current assignment system also supports fringe application through groups.

The Inspector should distinguish these cases:

| State | Visual |
|---|---|
| Not applied | Unchecked |
| Direct assignment | Checked |
| Applied through a group | Applied · via Crew |
| Direct and inherited | Checked · also via Crew |
| Excluded | Estimate and included amounts differentiated |

Do not allow an unchecked checkbox to imply that an inherited fringe has no financial effect.

Explain the origin and offer a way to inspect the relevant membership. Use the canonical fringe matching functions.

## 5.3 Group membership

Rename:

> ON THIS LINE

to:

> GROUPS

The Line tab already provides context.

```text
GROUPS

☑ ● Optional equipment       Excluded
☐ ● Rebate eligible
☐ ● Location costs

+ New group
```

This removes the repeated label while making inclusion status actually visible where it matters.

When a selected line is assigned to an excluded group, the checked membership and “Excluded” label should appear together. That explains why the line still exists but contributes nothing.

### Quick creation

Add **+ New group** here as well as in Version.

The two actions have different intended consequences:

- **Line → New group**: create and assign to this line in one undo.
- **Version → New group**: create the shared definition only.

The Line action should use a clear creation label or commit cue where necessary:

> Create and assign

No automatic changes to the group's version inclusion.

## 5.4 Version inspector

[Version Inspector mockup](file:///tmp/astra-design/Version.png)

```text
┌─────────────────────────────────────┐
│ [ Line | Version ]    Library ▾   × │
├─────────────────────────────────────┤
│ INCLUDED IN V01                    │
│                                    │
│ Sections                           │
│ ☑ Above the Line          £112,500 │
│ ☑ Below the Line                £0 │
│ ☑ Post Production               £0 │
│ ☑ Other                         £0 │
│                                    │
│ Groups                             │
│ ☐ ● Optional equipment     +£5,502 │
│ ☑ ● Rebate eligible       £112,500 │
│ + New group                        │
│                                    │
│ SHARED GLOBALS                     │
│ CREW                            12 │
│ MEAL_RATE           =CREW * 2   24 │
│ + Add global                       │
│                                    │
│ ADJUSTMENTS · V01                  │
│ Contingency · 10%         +£11,250 │
│ Grand total               £123,750 │
└─────────────────────────────────────┘
```

The current Version tab repeatedly says **In this version** beneath a heading that already says **Included in v01**.

Cut all those repeated labels.

Each group should normally occupy one row.

The original selected screenshot showed roughly six group entries occupying most of the available height. The redesigned version fits Sections, Groups, Shared globals and the first adjustment in the same viewport.

### Amount semantics

Included:

```text
☑ Optional equipment                 £5,002
```

Excluded:

```text
☐ Optional equipment         Restore +£5,502
```

The second figure is the canonical net effect of restoring it, not necessarily its line subtotal.

Use the existing group toggle plan. Explain the difference through details:

```text
Line subtotal                       £5,002
Contingency                           £500
Change to estimate                  £5,502
```

Where the result is zero, distinguish:

- No matching lines.
- Still excluded by another group.
- Still excluded by a section.
- Matching lines have zero value.

Do not use the same “another exclusion applies” sentence for all four cases.

## 5.5 Shared globals

The current inline editing is useful, but the placement under Version implies version ownership.

Use the heading **Shared globals**.

For resting presentation, avoid making every value look like an active form.

```text
CREW                                  12
MEAL_RATE                   =CREW*2   24
```

On click or keyboard activation, show the normal input.

A 92px permanently visible value input is too narrow for meaningful formulas. When editing a longer expression, expand the active value field across the row or open the existing formula surface anchored to the value.

The result must remain distinguishable from the expression.

```text
MEAL_RATE

[ =CREW * 2                            ]
                                  = 24
```

Retain:

- Inline creation.
- Symbol collision validation.
- Proper formula validation.
- Rename propagation.
- Read-only and version-lock gates.
- Escape cancellation.

Avoid a second, unrelated short-form global implementation that accepts values the main Globals table rejects.

## 5.6 Narrow inspector

When the Inspector opens as a modal, it blocks the sheet.

Therefore this state is a dead end:

> Select a line in the sheet to see its details.

The user cannot select a sheet line while the modal is open.

Recommended behavior:

| Situation | Initial Inspector tab |
|---|---|
| Desktop, line selected | Remembered tab, default Line |
| Desktop, no line selected | Version |
| Narrow, line selected | Line or remembered relevant tab |
| Narrow, no line selected | Version |
| Narrow, no budget lines | Version; Line unavailable |

If Line is explicitly selected with no current selection, offer:

> Choose a budget line…

Use the existing line selection infrastructure rather than a second custom picker.

The overlay should have a stable useful height. Avoid opening as a tiny empty modal and immediately growing when switching tabs.

**Touchpoints:** `BudgetInspector.tsx:341–345,739–769`.

## 5.7 Excluded rows

The current “Excluded · description” treatment is substantially less verbose than the earlier version, but one further change would improve scanning financial totals.

Use a small exclusion glyph in the Total cell.

```text
Account / Description                   Qty       Rate          Total

Main unit                                  1   £100,000       £112,500
Excluded · Drone package                   1     £5,000       ⊘ £5,002
Excluded · Camera rental                   0     £1,200             £0
```

The amount remains visible and copyable. The glyph signals that it is not part of the current estimate.

The tooltip or accessible detail should say:

```text
Excluded from v01

Optional equipment is excluded.

Line estimate                   £5,002
Included in budget                  £0
Recorded spend                    £750
```

If multiple exclusions apply, list each reason in the details, not inside the description cell.

If recorded spend exists, use a small amber indicator. Do not rely on the user discovering it by hovering the rightmost column.

Cost Report should keep actual amounts fully legible. Exclusion applies to the estimate, not to the reality of money already spent.

Recommended rendering:

- Budget exclusion: muted estimate row.
- Cost Report exclusion: muted Budget/ETC treatment, normal Actual/Committed.
- Recorded spend: amber marker and accessible explanation.
- Dependency: distinct informational marker on the included dependent line.
- Category/account bands: one concise Excluded state.

## 5.8 Motion and focus

The new `InspectorPresence.tsx` wrapper has the right responsibility: keeping the panel mounted during exit without animating Glide width every frame.

There are still implementation details to fix.

### Motion

Use one shared token:

```text
Duration: 220ms
Easing: cubic-bezier(0.32, 0.72, 0, 1)
Entrance: opacity 0 → 1; translateX(8px) → 0
Exit: opacity 1 → 0; translateX(0) → 8px
```

- Reserve the final panel geometry once.
- Do not animate spreadsheet column widths.
- Do not use a large sliding drawer effect on desktop.
- Reversing an in-progress transition should continue from the visible position.
- Use the kit's anchored overlay morph for narrow modals.

### Accessibility

`InspectorPresence.tsx:36–65` and `src/index.css:997–1010` need to agree about opt-outs.

The current CSS entrance animation applies independently of the JS check for the stored morph preference.

Apply both:

- `prefers-reduced-motion: reduce`.
- `lemon_schedule_modal_morph === '0'`.

to entrance and exit.

The leaving panel should be `inert` as soon as it stops being interactive. `pointer-events: none` and `aria-hidden` do not prevent keyboard focus entering descendants.

Restore focus to the Inspector toggle on close when focus was inside the dock. Preserve sheet selection and scroll position.

---

# 6. Visual language and implementation tokens

These designs should remain part of Lemon Schedule's existing visual system.

The HTML mockups paint approximate colours so they can be opened independently. Production should use the existing tokens.

## Colour

| Purpose | Production treatment |
|---|---|
| Main workspace | `--ui-panel-bg` |
| Secondary surfaces | `--ui-card-bg` / `--ui-card-band` |
| Dividers | `--ui-border` |
| Primary text | `--ui-text-strong` |
| Secondary text | `--ui-text-muted` |
| Decorative metadata | `--ui-text-faint` |
| Keyboard focus | `--ui-accent-focus` |
| Primary action | Existing kit button and project accent |
| Selection | Existing kit/Glide selection treatment |
| Warning | Theme-appropriate amber |
| Error | Theme-appropriate destructive foreground |

The key distinction is between **secondary** and **decorative** text.

The current UI frequently renders financially relevant information at the faintest contrast:

- Missing dates.
- Calculated formula values.
- Group restoration amounts.
- Fringe contributions.
- Disabled versus merely inactive fields.

Those are meaningful data. They should use strong or muted text, not faint decorative text.

## Type

| Element | Target |
|---|---|
| Library section title | 15–16px semibold |
| Modal heading | Existing kit heading |
| Formula result identifier | 12–13px semibold monospace |
| Formula detail signature | 14–16px semibold monospace |
| Formula body description | 12px |
| Table header | Existing Glide header |
| Table values | Existing Glide text size |
| Navigation | 12px |
| Inspector property label | 10px muted, right-aligned |
| Inspector primary value | 11–12px |
| Inspector section name | Existing InspectorSection typography |
| Financial amounts | Tabular numerals |

Use monospace for syntax and identifiers, not for all monetary values or all navigation.

## Spacing

Follow `docs/DESIGN-LANGUAGE.md:310–356`:

- Panel padding: 16px.
- Section gap: 16px.
- Property row gap: 8px.
- Group gap: 4–6px.
- Inspector labels: 42px minimum.
- Control gap: 8px.
- Normal inspector row: 28px minimum.
- Compact inspector row: 24px.
- Related controls wrap between atomic groups.

Use `InspectorSection`, `InspectorRow`, `InspectorGroup` and `InspectorSubGroup` rather than hand-assembling another set of inspector controls.

## Actions

Every surface should have a clearly identifiable primary action.

| Surface | Primary action |
|---|---|
| Budget sheet | Add line |
| Formula Book editor | Insert selected entry |
| Formula Book reference | Copy example/symbol |
| Library Fringes | Add fringe |
| Library Groups | Add group |
| Library Globals | Add global |
| Library Units | Add unit |
| Library Currencies | Add currency |
| Library Markups | Add adjustment |
| General | No artificial Save button |
| Inspector | Direct manipulation; no competing hero |

---

# 7. Documentation and Help cleanup

There are already contradictions between the implementation and the manuals. These should be corrected with the redesign, not left as a later documentation pass.

## `docs/BUDGETING-SURFACES.md`

### Lines 119–121 — Group modal

Current documentation still describes the built-in In Budget control.

Replace with:

> **Group details** — shared name, colour and notes. Built-in sections and custom groups are distinguished in Library. Version inclusion is edited in Budget → Inspector → Version. Creating a group uses an inline name draft; the detailed editor is optional.

### Lines 134–141 — Library

Rewrite as a concise table rather than a run-on inventory of individual implementation steps.

| Section | Editing contract |
|---|---|
| General | Shared formatting, base currency and fringe posting |
| Overtime | Default crew/cast summaries; opens shared profile manager |
| Fringes | Inline draft requires name, calculation and explicit rate; applicable basis and cutoff fields |
| Groups | Inline creation; shared definitions and colours; inclusion controlled per version |
| Globals | Editable project globals and calculated results; collapsible schedule values |
| Units | Stable unit IDs, editable names and applicable hours; dependency review |
| Currencies | Code entered at creation; base rate fixed at one; missing rates explicit |
| Markups | Adjustment ledger with version effect; shared detailed editor |

Remove the claim that every Library table has a dedicated info column. The current Fringe screenshot alone disproves that.

### Lines 234–235 — Scenarios and creation

These paragraphs now mix several generations of behavior.

Separate them into:

1. Inspector ownership and responsive behavior.
2. Version inclusion and selected-line assignment.
3. Shared quick-creation validation.
4. Clipboard/paste transaction rules.
5. Explicit fringe pricing requirements.

Remove:

> Globals are created only in Library → Globals.

It conflicts with Inspector global creation.

Replace with:

> Project globals can be created and edited in Library → Globals or Inspector → Version → Shared globals. Both use the same validation, formula and rename rules.

Retain the important atomic paste guarantees. They are valuable agent-facing implementation documentation, but unrelated to how the inspector looks.

## `docs/BUDGETING.md`

### Lines 38–39

Keep the shared definitions versus version inclusion distinction as the canonical rule.

### Line 414

Remove the fixed approximate currency count. It is already stale relative to the screenshot showing 39.

Replace with:

> Library manages shared definitions through General, Overtime, Fringes, Groups, Globals, Units, Currencies and Markups. Section navigation and column preferences are personal. Definitions are shared; scenario inclusion belongs to each budget version. Version-specific amounts shown in Library come from the canonical budget read model.

Move presentation detail to `BUDGETING-SURFACES.md`. Keep calculation, validation, migration and deletion invariants in `BUDGETING.md`.

## `src/components/help/BudgetHelp.tsx`

The Help UI should be written around things producers want to do, rather than enumerating controls.

### Replace inaccurate rows

| Current location | Proposed wording |
|---|---|
| 89 | **Create a group** — Type a name in Library or Inspector and press Enter. |
| 90 | **Shared globals** — Edit a number or formula here or in Library. Changes affect every budget version. |
| 309 | **Fringes** — Choose a calculation and enter a rate. Fixed-per-unit fringes can use a different time unit. |
| 310 | **Groups** — Edit names and colours in Library. Include or exclude groups in Inspector → Version. |
| 312 | **Units** — Set hours for time conversions. Renaming a unit preserves its formulas. |
| 313 | **Currencies** — Enter the currency code and its value in the base currency. |
| 315 | **Markups** — Apply an adjustment to the whole budget or selected groups. Estimated incentives appear below gross. |
| 316 | **Add an item** — Complete the new row and press Enter. Escape cancels. |
| 322 | Remove obsolete Copy table / Copy all data instructions. |
| 326–327 | **Schedule values** — Calculated from the active schedule and calendar. Missing dates are flagged. |

### Proposed Library Help structure

```text
LIBRARY

Shared definitions
  What changes across versions
  What inclusion changes only in one version

Creating and editing
  Add a row
  Edit a value
  Cancel a draft
  Delete an item in use

Rates and calculations
  Fringes
  Units
  Currency rates
  Globals

Adjustments
  Scope and groups
  Ordinary credits
  Estimated incentives
  Gross and net
```

### Proposed Formula Book Help structure

```text
FORMULA BOOK

Find a formula
  Search by name or purpose
  Browse functions and globals
  Check the current value

Use a formula
  Insert a function
  Reference a line
  Use a time unit
  Use a schedule value

Fix an error
  Select the error code for a correction
```

The Help should explain behavior. The browser itself should provide the syntax, examples and live values.

---

# 8. Implementation order

I would deliver this in the following order.

| Priority | Work | Reason |
|---|---|---|
| **P0** | Correct selected-line fringe amounts | Currently communicates the wrong financial impact |
| **P0** | Pending fringe creation with explicit calculation and rate | Prevents accidental saved zero-price fringes |
| **P0** | Editable currency code at creation | Existing generated code cannot be meaningfully changed |
| **P0** | Include Units in Formula Book results | Existing entries are omitted from rendering |
| **P1** | Replace Formula Book card list with browser | Largest improvement to lookup and formula entry |
| **P1** | Library shell, section headers and shared row actions | Brings all eight sections into one coherent layout |
| **P1** | Markup ledger and gross/net reconciliation | Makes the new financial functionality understandable |
| **P1** | Globals table, compact schedule references | Removes the noisiest Library surface |
| **P1** | Inspector compact header, membership rows and narrow fallback | Reduces panel clutter and fixes the blocked selection state |
| **P2** | Groups, Units, General and Overtime refinements | Consistency and improved comparison |
| **P2** | Motion preference and focus treatment | Completes shared inspector behavior |
| **Required alongside each** | Help and manual updates | Avoids documenting controls that no longer exist |

The design can be implemented within the app using the existing ui-kit components, existing Glide table infrastructure and canonical budget read models. The reusable work belongs in the app's Formula Book, Library and Inspector component families.

The most important visual references for implementation are:

1. **[Formula Book](file:///tmp/astra-design/Insert.png)** — replace reading with selection.
2. **[Fringes](file:///tmp/astra-design/Fringes.png)** — preserve fast inline creation without silently saving zero.
3. **[Markups](file:///tmp/astra-design/Markups.png)** — expose what the adjustments actually cost.
4. **[Version Inspector](file:///tmp/astra-design/Version.png)** — fit useful information into the panel without repetitive instructions.

### Modern Web Guidance

- **`ime-safe-enter-submit`**: I applied the guidance to the prototype’s search keyboard handler and recommend the same for inline creation, so Enter used to confirm composed text does not accidentally create or insert an item: “check the native `isComposing` property of the `KeyboardEvent` before submitting the content.”

---

# Appendix — ASCII design specification

## Budget V1 — ASCII design specification

The general direction I'd take is **less furniture, more useful information**.

The Budget sheet should feel like a professional spreadsheet. The Library should feel like its definitions manager. The Formula Book should feel like a fast lookup tool. The Inspector should feel like an extension of the selected row.

They should share typography, spacing, controls and interaction conventions, but they shouldn't all look like collections of settings cards.

---

# 1. Formula Book

## 1.1 Desktop — proposed final layout

The current Formula Book is essentially a long documentation page. Replace it with a browser, where the list stays stationary and the explanation changes according to the selection.

```text
+------------------------------------------------------------------------------------------------+
| [Book] Formula book                                              Camera rental / Qty      [x]  |
+------------------------------------------------------------------------------------------------+
|                                                                                                |
|  [ Search functions, globals, units and references...                    ] [ Reference line... ] |
|                                                                                                |
+------------------+-----------------------------------------+-----------------------------------+
|                  |                                         |                                   |
|  All          34 |  ABS(...)                Absolute value |  FUNCTION                         |
|                  |                                         |                                   |
| >Functions     8 |  CEIL(...)                     Round up |  CONVERT(quantity, from, to)      |
|  Globals       4 |                                         |                                   |
|  Schedule      5 |  CLAMP(...)               Limit a value |  Convert a quantity between       |
|  Units         8 |                                         |  two time units.                  |
|  References    5 | >CONVERT(...)        Convert time units |                                   |
|  Errors        4 |                                         |  EXAMPLE                          |
|                  |  HOURS(...)              Hours per unit |                                   |
|                  |                                         |  +-----------------------------+  |
|                  |  MAX(...)                 Largest value |  | CONVERT(5, Day, Hour)       |  |
|                  |                                         |  | = 50                        |  |
|                  |  MIN(...)                Smallest value |  +-----------------------------+  |
|                  |                                         |                                   |
|                  |  ROUND(...)           Round to decimals |  Day = 10 h   /   Hour = 1 h     |
|                  |                                         |                                   |
|                  |                                         |  ARGUMENTS                        |
|                  |                                         |                                   |
|                  |                                         |  Quantity   Number or formula     |
|                  |                                         |  From       Original time unit    |
|                  |                                         |  To         New time unit         |
|                  |                                         |                                   |
+------------------+-----------------------------------------+-----------------------------------+
|                                                                                                |
|  Up / Down  Select       Enter  Insert       Esc  Close                     [ Insert CONVERT ]  |
|                                                                                                |
+------------------------------------------------------------------------------------------------+
```

There are only four visual regions:

1. Search.
2. Categories.
3. Results.
4. Selected entry details.

The footer is the action area.

**Everything else goes.** No reference-guide accordion, no repeated Insert buttons, no individual cards surrounding every result, no paragraphs in the middle column.

### Layout dimensions

```text
                         900px overall width
    <---------------------------------------------------------------->

    +----------------------------------------------------------------+
    |                       40px modal header                        |
    +----------------------------------------------------------------+
    |                       56px search area                         |
    +------------+------------------------------+--------------------+
    |            |                              |                    |
    |            |                              |                    |
    |   148px    |        flexible width        |       304px        |
    |            |          ~448px              |                    |
    |            |                              |                    |
    |            |                              |                    |
    +------------+------------------------------+--------------------+
    |                       52px footer                              |
    +----------------------------------------------------------------+

                         ~544-576px overall height
```

| Element | Specification |
|---|---|
| Width | 900px maximum, clamped to viewport |
| Height | 544–576px desktop, clamped to available height |
| Category rail | 148px |
| Details pane | 288–304px |
| Search control | 32–34px high |
| Category item | 32px high |
| Result row | 36px fine pointer, 44px coarse |
| Detail padding | 16px |
| Result horizontal padding | 12px |
| Entry identifier | 12–13px monospace, medium weight |
| Detail signature | 14–16px monospace, semibold |
| Description | 12px normal text |
| Example | 12px monospace |
| Selection | One subdued highlighted row, clear leading selection indicator |

The modal should be large enough to understand a function without scrolling, but small enough to keep the underlying budget visible.

The current extremely tall and narrow dialog is the opposite of what this content needs.

---

## 1.2 Categories and information architecture

Use this exact structure initially:

```text
 All                 34

 Functions            8
 Globals              4
 Schedule             5
 Units                8
 References           5
 Errors               4
```

Counts above are illustrative. Derive them from the available registry entries.

| Category | Purpose |
|---|---|
| All | Search and browse everything |
| Functions | Arithmetic and conversion functions |
| Globals | Producer-defined values and formulas |
| Schedule | Automatically calculated production values |
| Units | Time definitions and other pricing units |
| References | Referencing other lines and contextual quantities |
| Errors | Explanations and suggested corrections |

Do not expose implementation terminology to the producer.

```text
CURRENT                         PROPOSED

System globals                  Schedule
Project globals                 Globals
Context symbols                 References
Reference guide                 References
Formula errors                  Errors
```

### Important existing defect

`FormulaBookModal.tsx:9` currently defines:

```text
system, project, context, line, function
```

The registry in `src/lib/budget/formulaBook.ts:239–262` also produces `unit` entries.

Make Units a real category. Derive the category mapping, counts, result rendering and empty states from one consistent registry.

---

## 1.3 Results list

The middle column is for recognition, not education.

### Functions

```text
+---------------------------------------------+
|                                             |
|  ABS(...)                   Absolute value  |
|  CEIL(...)                        Round up  |
|  CLAMP(...)                  Limit a value  |
| >CONVERT(...)           Convert time units  |
|  HOURS(...)                 Hours per unit  |
|  MAX(...)                    Largest value  |
|  MIN(...)                   Smallest value  |
|  ROUND(...)              Round to decimals  |
|                                             |
+---------------------------------------------+
```

### Globals

```text
+---------------------------------------------+
|                                             |
|  CAMERA_HOURS                           50  |
| >CREW                                   12  |
|  MEAL_DAY                              288  |
|  MEAL_RATE                              24  |
|                                             |
+---------------------------------------------+
```

### Schedule

```text
+---------------------------------------------+
|                                             |
| >SHOOT_DAYS                              5  |
|  PREP_DAYS                   Dates not set  |
|  PREP_WEEKS                  Dates not set  |
|  POST_WEEKS                              2  |
|  TOTAL_WEEKS                             3  |
|                                             |
+---------------------------------------------+
```

### Units

```text
+---------------------------------------------+
|                                             |
|  Hour                                  1 h  |
| >Day                                  10 h  |
|  Week                                 50 h  |
|  Month                               200 h  |
|                                             |
|  Each                             Quantity  |
|  Flat                          Fixed price  |
|  Allow                         Fixed price  |
|  Percent                        Percentage  |
|                                             |
+---------------------------------------------+
```

### References

```text
+---------------------------------------------+
|                                             |
|  @Line.Qty                Charged quantity  |
|  @Line.Rate                      Line rate  |
|  @Line.Mult                     Multiplier  |
| >@Line.Total           Base before fringes  |
|  LINK_QTY               Schedule quantity  |
|                                             |
+---------------------------------------------+
```

### Errors

```text
+---------------------------------------------+
|                                             |
| >#REF!                  Missing reference  |
|  #VALUE!                    Invalid value  |
|  #DIV/0!                 Division by zero  |
|  #CYCLE!                Circular reference  |
|                                             |
+---------------------------------------------+
```

Do not maintain another set of error codes for this list. Build it from the existing error registry.

---

## 1.4 Selecting a function

The detail pane should explain the function through a realistic example.

### CEIL

```text
+---------------------------------------+
|                                       |
|  FUNCTION                             |
|                                       |
|  CEIL(value)                          |
|                                       |
|  Round up to a whole number.          |
|                                       |
|  EXAMPLE                              |
|                                       |
|  +---------------------------------+  |
|  | CEIL(CREW / 5)                  |  |
|  | = 3                             |  |
|  +---------------------------------+  |
|                                       |
|  CREW = 12                            |
|                                       |
|  Use this to calculate how many       |
|  five-person vehicles are needed.     |
|                                       |
+---------------------------------------+
```

### HOURS

```text
+---------------------------------------+
|                                       |
|  FUNCTION                             |
|                                       |
|  HOURS(unit)                          |
|                                       |
|  Get the hours in a time unit.        |
|                                       |
|  EXAMPLE                              |
|                                       |
|  +---------------------------------+  |
|  | HOURS(Day)                      |  |
|  | = 10                            |  |
|  +---------------------------------+  |
|                                       |
|  Uses the hours set in Library.       |
|                                       |
|  [ View units -> ]                    |
|                                       |
+---------------------------------------+
```

### CONVERT

```text
+---------------------------------------+
|                                       |
|  FUNCTION                             |
|                                       |
|  CONVERT(quantity, from, to)          |
|                                       |
|  Convert between time units.          |
|                                       |
|  EXAMPLE                              |
|                                       |
|  +---------------------------------+  |
|  | CONVERT(5, Day, Hour)           |  |
|  | = 50                            |  |
|  +---------------------------------+  |
|                                       |
|  Day                          10 h    |
|  Hour                          1 h    |
|                                       |
|  ARGUMENTS                            |
|                                       |
|  Quantity    Number or formula        |
|  From        Original unit            |
|  To          New unit                 |
|                                       |
+---------------------------------------+
```

### Rules for examples

- Use existing project values where the example references actual definitions.
- Recalculate examples through the existing formula engine.
- Do not display a hardcoded result that contradicts the current unit definitions.
- Do not assume globals such as `CREW` exist in every project.
- Fall back to a self-contained numerical example when a project-specific example cannot resolve.
- Never insert dummy argument names into the producer's actual formula.

For example, when the project has no CREW global:

```text
  CEIL(12 / 5)
  = 3
```

instead of:

```text
  CEIL(CREW / 5)
  = #REF!
```

The Formula Book should teach the function, not generate an unexplained example error.

---

## 1.5 Selecting a project global

### Manual value

```text
+---------------------------------------+
|                                       |
|  GLOBAL                               |
|                                       |
|  CREW                            12   |
|                                       |
|  Core crew                            |
|                                       |
|  SOURCE                               |
|                                       |
|  Entered value                        |
|                                       |
|  USED BY                              |
|                                       |
|  3 budget lines                       |
|  1 other global                       |
|                                       |
|  [ Edit in Library -> ]               |
|                                       |
+---------------------------------------+
```

### Calculated value

```text
+---------------------------------------+
|                                       |
|  GLOBAL                               |
|                                       |
|  MEAL_DAY                       288   |
|                                       |
|  Daily catering allowance             |
|                                       |
|  FORMULA                              |
|                                       |
|  +---------------------------------+  |
|  | CREW * MEAL_RATE                |  |
|  | = 288                           |  |
|  +---------------------------------+  |
|                                       |
|  INPUTS                               |
|                                       |
|  CREW                           12    |
|  MEAL_RATE                      24    |
|                                       |
|  [ Edit in Library -> ]               |
|                                       |
+---------------------------------------+
```

### Broken global

```text
+---------------------------------------+
|                                       |
|  GLOBAL                               |
|                                       |
|  MEAL_DAY                    #REF!    |
|                                       |
|  FORMULA                              |
|                                       |
|  +---------------------------------+  |
|  | CREW * MEAL_RATE                |  |
|  +---------------------------------+  |
|                                       |
|  MEAL_RATE is unavailable.            |
|                                       |
|  Restore the global or change the     |
|  formula that references it.          |
|                                       |
|  [ Edit in Library -> ]               |
|                                       |
+---------------------------------------+
```

Use the existing dependency and usage read models where available.

Do not leave empty headings visible:

- A manual global needs no Formula section.
- An unused global needs no large Used by section.
- A global without a description needs no blank paragraph.

If opened from an in-progress formula edit, Library navigation must preserve that draft or be omitted in that context.

---

## 1.6 Selecting a schedule value

One of the current interface's largest problems is the amount of text spent describing every schedule value, especially before production dates have been set.

### Available

```text
+---------------------------------------+
|                                       |
|  SCHEDULE                             |
|                                       |
|  SHOOT_DAYS                       5   |
|                                       |
|  Production days in the active        |
|  schedule.                            |
|                                       |
|  SOURCE                               |
|                                       |
|  Schedule              Shooting plan  |
|  Calendar              Main calendar  |
|                                       |
|  EXAMPLE                              |
|                                       |
|  +---------------------------------+  |
|  | SHOOT_DAYS * 12                 |  |
|  | = 60                            |  |
|  +---------------------------------+  |
|                                       |
+---------------------------------------+
```

### Missing dates

```text
+---------------------------------------+
|                                       |
|  SCHEDULE                             |
|                                       |
|  PREP_WEEKS                           |
|                                       |
|  ! Dates not set                      |
|                                       |
|  Set prep start and production start  |
|  in Calendar to calculate prep weeks. |
|                                       |
|  Formula value while unset: 0         |
|                                       |
|  [ Open Calendar -> ]                 |
|                                       |
+---------------------------------------+
```

Avoid displaying this in the results list:

```text
PREP_WEEKS = 0    Dates not set
```

The headline state is that dates are missing. The numerical fallback belongs in the explanation.

By contrast, a valid production schedule with zero production days should show a genuine zero.

---

## 1.7 Selecting a unit

The unit browser needs to explain two fundamentally different things:

- Time units participating in explicit conversions.
- Pricing units that determine how a line is interpreted.

### Time unit

```text
+---------------------------------------+
|                                       |
|  UNIT                                 |
|                                       |
|  Day                           10 h   |
|                                       |
|  Time unit                            |
|                                       |
|  EXAMPLES                             |
|                                       |
|  +---------------------------------+  |
|  | HOURS(Day)                      |  |
|  | = 10                            |  |
|  |                                 |  |
|  | CONVERT(5, Day, Hour)           |  |
|  | = 50                            |  |
|  +---------------------------------+  |
|                                       |
|  [ Edit in Library -> ]               |
|                                       |
+---------------------------------------+
```

### Quantity unit

```text
+---------------------------------------+
|                                       |
|  UNIT                                 |
|                                       |
|  Each                     Quantity    |
|                                       |
|  For repeated purchases.              |
|                                       |
|  EXAMPLE                              |
|                                       |
|  3 vehicles x GBP 1,000               |
|  = GBP 3,000                          |
|                                       |
|  Each has no time conversion.         |
|                                       |
+---------------------------------------+
```

### Fixed price

```text
+---------------------------------------+
|                                       |
|  UNIT                                 |
|                                       |
|  Flat                  Fixed price    |
|                                       |
|  A new fixed-price deal charges       |
|  its rate once.                       |
|                                       |
|  EXAMPLE                              |
|                                       |
|  Director fee                         |
|  GBP 30,000                           |
|                                       |
|  Existing legacy deals keep their     |
|  original calculation.                |
|                                       |
+---------------------------------------+
```

### Broken time definition

```text
+---------------------------------------+
|                                       |
|  UNIT                                 |
|                                       |
|  Day                                  |
|                                       |
|  ! Hours not set                      |
|                                       |
|  Time conversions require a positive  |
|  number of hours.                     |
|                                       |
|  [ Edit in Library -> ]               |
|                                       |
+---------------------------------------+
```

### Insert behavior for units

This is context-sensitive.

```text
Current formula                         Selected unit    Action

HOURS( | )                              Day              Insert Day
CONVERT(5, | , Hour)                    Day              Insert Day
CONVERT(5, Day, | )                     Hour             Insert Hour
5 * |                                   Day              Insert HOURS(Day)
5 * |                                   Each             No numeric insertion
```

`|` represents the caret.

Use the existing unit binding and serialization path. The visible Day label must remain bound to the stable unit ID.

---

## 1.8 References — don't flood the list with budget lines

There might be hundreds of lines in a production budget.

Generating four reference properties for every line would recreate the existing density problem at a much larger scale.

Use the reference category to explain the available properties, then use the existing line picker.

```text
+------------------+----------------------------------+------------------------------------+
|                  |                                  |                                    |
|  Functions       |  @Line.Qty        Charged qty    |  REFERENCE                         |
|  Globals         |  @Line.Rate       Line rate      |                                    |
|  Schedule        |  @Line.Mult       Multiplier     |  @Line.Total                       |
|  Units           | >@Line.Total      Line base      |                                    |
| >References      |  LINK_QTY         Schedule qty   |  The line amount before fringes    |
|  Errors          |                                  |  and currency conversion.          |
|                  |                                  |                                    |
|                  |                                  |  EXAMPLE                           |
|                  |                                  |                                    |
|                  |                                  |  @Camera rental.Total * 0.10      |
|                  |                                  |                                    |
|                  |                                  |  Camera rental           5,000    |
|                  |                                  |  Result                    500    |
|                  |                                  |                                    |
+------------------+----------------------------------+------------------------------------+
|                                                                       [ Choose line... ] |
+------------------------------------------------------------------------------------------+
```

### Reference selection flow

```text
Formula field
     |
     +-- Formula book
             |
             +-- References
                     |
                     +-- @Line.Total
                             |
                             +-- Choose line...
                                     |
                                     +-- Existing line picker
                                             |
                                             +-- Select Camera rental
                                                     |
                                                     +-- Return to formula field
```

If a property has already been selected, ideally preselect that property in the existing picker.

Keep the canonical reference expression internally. The producer should see readable names.

### Reference distinctions

The Formula Book is a good place to make this clear:

```text
LINK_QTY
  The original count from this line's schedule link.

@Line.Qty
  The quantity actually charged by another line.

@Line.Total
  Quantity x Rate x Multiplier, before fringes and FX,
  following the referenced line's pricing rules.
```

For a linked hourly line:

```text
Schedule count                   5 days
Converted quantity              50 hours

LINK_QTY                         5
@Camera operator.Qty            50
```

This is far more valuable than another paragraph describing generic syntax.

### Context restrictions

For a global formula, references to budget lines and `LINK_QTY` are unavailable.

Show an explanation where useful:

> Line references are available in budget line formulas.

Do not offer an active Insert button that will produce an invalid expression.

---

## 1.9 Error reference

Replace the scrolling error guide with individually selectable error entries.

```text
+------------------+----------------------------------+------------------------------------+
|                  |                                  |                                    |
|  Functions       | >#REF!           Missing item    |  FORMULA ERROR                     |
|  Globals         |  #VALUE!         Invalid value   |                                    |
|  Schedule        |  #DIV/0!         Divide by zero  |  #REF!                             |
|  Units           |  #CYCLE!         Circular ref    |                                    |
|  References      |                                  |  A referenced item is missing.     |
| >Errors          |                                  |                                    |
|                  |                                  |  CHECK                             |
|                  |                                  |                                    |
|                  |                                  |  - The line still exists.          |
|                  |                                  |  - The property is valid.          |
|                  |                                  |  - The unit still exists.          |
|                  |                                  |                                    |
+------------------+----------------------------------+------------------------------------+
|  Esc Close                                                                     [ Close ] |
+------------------------------------------------------------------------------------------+
```

When a producer opens the Formula Book from a formula already showing an error, open the relevant error detail directly.

For example:

```text
Rate   #DIV/0!    [Book]
```

should open the book at `#DIV/0!`, not at the first system global.

---

## 1.10 Search states

### Search for `day`

```text
+------------------------------------------------------------------------------------------+
| Formula book                                                                        [x]  |
+------------------------------------------------------------------------------------------+
| [ day                                                        x ] [ Reference line... ]   |
+------------------+----------------------------------+------------------------------------+
|                  |                                  |                                    |
| >All           5 | >Day                       10 h  |  UNIT                              |
|  Functions     1 |  SHOOT_DAYS                    5 |                                    |
|  Globals       1 |  PREP_DAYS         Dates not set |  Day                         10 h  |
|  Schedule      2 |  MEAL_DAY                    288 |                                    |
|  Units         1 |  CONVERT(...)      Convert time |  Time unit                         |
|  References    0 |                                  |                                    |
|  Errors        0 |                                  |  HOURS(Day)                        |
|                  |                                  |  = 10                              |
|                  |                                  |                                    |
+------------------+----------------------------------+------------------------------------+
|  5 matches                                                           [ Insert HOURS(Day) ]|
+------------------------------------------------------------------------------------------+
```

Search across:

- Symbols.
- Function names.
- Display names.
- Descriptions.
- Common aliases.
- Keywords.
- Examples.

Rank exact identifiers first, prefix matches second and descriptive matches after that.

Use existing search parsing rather than implementing a second search grammar.

### Empty search

```text
+------------------------------------------------------------------------------------------+
| Formula book                                                                        [x]  |
+------------------------------------------------------------------------------------------+
| [ WEEKRATE                                                                       x ]     |
+------------------+-----------------------------------------------------------------------+
|                  |                                                                       |
| >All           0 |                                                                       |
|  Functions     0 |                                                                       |
|  Globals       0 |                        No matches for "WEEKRATE"                      |
|  Schedule      0 |                                                                       |
|  Units         0 |                     Try a function, unit or global name.               |
|  References    0 |                                                                       |
|  Errors        0 |                             [ Clear search ]                          |
|                  |                                                                       |
+------------------+-----------------------------------------------------------------------+
|  Esc Close                                                                               |
+------------------------------------------------------------------------------------------+
```

Remove the previous item's details on empty search. Do not leave a stale Insert button active.

### Empty Globals category

```text
+-----------------------------------------------------------------------+
|                                                                       |
|                       No project globals yet                          |
|                                                                       |
|                        [ Open Library -> ]                            |
|                                                                       |
+-----------------------------------------------------------------------+
```

No onboarding card, no illustration and no large introductory paragraph.

---

## 1.11 Insert versus reference-only mode

The same component should support the two existing contexts.

### A. Opened from a formula field

```text
+------------------------------------------------------------------------------------------+
| Formula book                                            Camera operator / Rate       [x] |
+------------------------------------------------------------------------------------------+

                                      ...

+------------------------------------------------------------------------------------------+
| Up / Down Select      Enter Insert      Esc Close                         [ Insert CEIL ]|
+------------------------------------------------------------------------------------------+
```

### B. Opened from Library

```text
+------------------------------------------------------------------------------------------+
| Formula book                                                         Reference      [x] |
+------------------------------------------------------------------------------------------+

                                      ...

+------------------------------------------------------------------------------------------+
| Up / Down Select      Enter Copy        Esc Close                        [ Copy example ]|
+------------------------------------------------------------------------------------------+
```

### Footer action matrix

| Selection | Formula editor | Reference browser |
|---|---|---|
| Function | Insert CEIL | Copy example |
| Project global | Insert CREW | Copy symbol |
| Schedule global | Insert SHOOT_DAYS | Copy symbol |
| Unit in valid position | Insert Day | Copy example |
| Time unit outside a unit argument | Insert HOURS(Day) | Copy example |
| Line reference | Choose line… | Copy syntax |
| Error | Close | Close |
| No result | No primary action | No primary action |

Only one primary action.

Copy feedback should happen directly in the button:

```text
[ Copy example ]  ->  [ Copied ]  ->  [ Copy example ]
```

No additional dialog.

---

## 1.12 Narrow Formula Book

### Tablet — approximately 600–799px available

```text
+------------------------------------------------------------------+
| Formula book                                              [x]    |
+------------------------------------------------------------------+
| [ Search...                           ] [ Reference line... ]    |
|                                                                  |
| [ Functions v ]   8 results                                      |
+--------------------------------+---------------------------------+
|                                |                                 |
| ABS(...)        Absolute value | FUNCTION                        |
| CEIL(...)             Round up |                                 |
| CLAMP(...)       Limit a value | CONVERT(quantity, from, to)      |
| CONVERT(...)      Convert time |                                 |
| HOURS(...)       Hours per unit| Convert between time units.     |
| MAX(...)         Largest value |                                 |
| MIN(...)        Smallest value | EXAMPLE                         |
| ROUND(...)            Decimals |                                 |
|                                | CONVERT(5, Day, Hour)           |
|                                | = 50                            |
|                                |                                 |
+--------------------------------+---------------------------------+
|                                                [ Insert CONVERT ]|
+------------------------------------------------------------------+
```

Replace the category rail with a category picker. Preserve side-by-side list and details.

### Phone — approximately 390px

```text
+------------------------------------------+
| Formula book                        [x]  |
+------------------------------------------+
|                                          |
| [ Search functions and names...       ]  |
|                                          |
| [ Functions v ]              8 results  |
+------------------------------------------+
|                                          |
|  ABS(...)                Absolute value  |
|  CEIL(...)                     Round up  |
|  CLAMP(...)               Limit a value  |
| >CONVERT(...)        Convert time units  |
|  HOURS(...)              Hours per unit  |
|  MAX(...)                 Largest value  |
|  MIN(...)                Smallest value  |
|                                          |
+------------------------------------------+
|                                          |
|  FUNCTION                                |
|                                          |
|  CONVERT(quantity, from, to)             |
|                                          |
|  Convert between time units.             |
|                                          |
|  +------------------------------------+  |
|  | CONVERT(5, Day, Hour)              |  |
|  | = 50                               |  |
|  +------------------------------------+  |
|                                          |
|  Day = 10 h    Hour = 1 h                |
|                                          |
+------------------------------------------+
|                                          |
|                       [ Insert CONVERT ] |
|                                          |
+------------------------------------------+
```

Use available viewport height, not a fixed desktop height.

When the software keyboard reduces available height substantially:

```text
+------------------------------------------+
| Formula book                        [x]  |
| [ con|                                ]  |
+------------------------------------------+
| >CONVERT(...)        Convert time units  |
|  CAMERA_CONTRACT                   500  |
|                                          |
+------------------------------------------+
| CONVERT(quantity, from, to)              |
| Convert between time units.              |
|                          [ Insert ]      |
+------------------------------------------+
|                                          |
|             Software keyboard            |
|                                          |
+------------------------------------------+
```

Preserve the selection when the keyboard appears and disappears.

Do not require closing the keyboard to reach Insert.

---

## 1.13 Keyboard and focus behavior

| Input | Behavior |
|---|---|
| F1 | Open Formula Book from the current formula context |
| Open | Focus search |
| Typing | Search all categories |
| Up / Down | Change highlighted result without losing search focus |
| Page Up / Page Down | Move by visible results |
| Home / End | First/last entry when navigating the results |
| Enter | Execute the selected action |
| Double-click result | Execute the selected action if valid |
| Single-click result | Select and display details |
| Tab | Move between major controls |
| Shift+Tab | Reverse traversal |
| Escape | Close the active inner picker first, then the Formula Book |
| Close | Restore the invoking control, caret and selection |

Additional requirements:

- No tab stop for every result's Insert button.
- The active result must remain scrolled into view.
- Search field should expose the active result to assistive technology.
- Announce result count politely.
- Prevent repeated activation while a line picker is opening.
- Respect IME composition on keyboard confirmation.
- Preserve the formula draft when cancelling or browsing.
- Do not insert a literal `=` twice.
- Do not expose serialized internal line or unit IDs.

---

## 1.14 Suggested implementation structure

```text
FormulaBookModal
|
+-- FormulaBookSearch
|     +-- Search input
|     +-- Reference line action
|
+-- FormulaBookNavigation
|     +-- Categories
|     +-- Counts
|
+-- FormulaBookResults
|     +-- Compact result rows
|     +-- Selected entry
|     +-- Empty state
|
+-- FormulaBookDetails
|     +-- Function details
|     +-- Global details
|     +-- Schedule details
|     +-- Unit details
|     +-- Reference details
|     +-- Error details
|
+-- FormulaBookFooter
      +-- Keyboard hints
      +-- Contextual action
```

Use one shared selection hook and the existing entry registry.

```text
src/components/budget/formulaBook/
    FormulaBookModal.tsx
    FormulaBookNavigation.tsx
    FormulaBookResults.tsx
    FormulaBookDetails.tsx
    useFormulaBookSelection.ts

src/lib/budget/
    formulaBook.ts
    formulaBookGuide.ts
```

No need for another formula evaluator, syntax parser or bespoke modal system.

---

# 2. Library

## 2.1 General visual direction

Library should look like the place where the producer manages the definitions behind the spreadsheet.

Current:

```text
+---------------+--------------------------------------------------------------------+
| General       |                                                                    |
| Overtime      |        +---------------------------------------------------+       |
| Fringes       |        | Tiny explanatory sentence                + Group |       |
| Groups        |        +---------------------------------------------------+       |
| Globals       |        | NAME                         COLOUR        i  bin |       |
| Units         |        | Above the Line               #2563eb       i  bin |       |
| Currencies    |        | Below the Line               #059669       i  bin |       |
| Markups       |        +---------------------------------------------------+       |
|               |                                                                    |
|               |                                                                    |
|               |                                                                    |
+---------------+--------------------------------------------------------------------+
```

Proposed:

```text
+---------------+--------------------------------------------------------------------+
| SETUP         | Groups     Shared across versions             Version inclusion  + Group |
|               +--------------------------------------------------------------------+
| General       |                                                                    |
| Overtime      | NAME                TYPE       COLOUR     LINES    SUBTOTAL       ...|
|               | Above the Line      Section    Blue          1     GBP 112,500    ...|
| DEFINITIONS   | Below the Line      Section    Green         0             GBP 0  ...|
|               | Post Production     Section    Violet        0             GBP 0  ...|
| Fringes     3 | Other               Section    Amber         0             GBP 0  ...|
| Groups      6 | Optional equipment  Group      Orange        2             GBP 0  ...|
| Globals     4 | Rebate eligible     Group      Mint          1     GBP 112,500    ...|
| Units       8 |                                                                    |
| Currencies 39 |                                                                    |
| Markups     3 |                                                                    |
+---------------+--------------------------------------------------------------------+
```

A properly aligned workspace is more useful than a floating panel in the middle of a mostly empty page.

---

## 2.2 Shared Library shell

```text
+--------------------------------------------------------------------------------------------------+
| File   Project                              Schedule   Production   [Budget]   Reports           |
+--------------------------------------------------------------------------------------------------+
| Budget     Cost Report     Expenses     [Library]                                 Budget: v01     |
+--------------------+-----------------------------------------------------------------------------+
|                    |                                                                             |
| SETUP              | Fringes   Shared across versions                              [ + Fringe ]  |
|                    |                                                                             |
| General            +-----------------------------------------------------------------------------+
| Overtime           |                                                                             |
|                    |  +------------------------------------------------------------------------+ |
| DEFINITIONS        |  | NAME         CALCULATION      RATE     PER     CUTOFF      GROUPS    ...| |
|                    |  +------------------------------------------------------------------------+ |
| Fringes          3 |  | Payroll      Percent         12.5%      -      8,000       Crew      ...| |
| Groups           6 |  | Hourly fee   Fixed per unit   2.00     Hour       -        -         ...| |
| Globals          4 |  | Cover        Flat            75.00      -         -        Kit       ...| |
| Units            8 |  +------------------------------------------------------------------------+ |
| Currencies      39 |                                                                             |
| Markups          3 |                                                                             |
|                    |                                                                             |
|                    |                                                                             |
|                    |                                                                             |
+--------------------+-----------------------------------------------------------------------------+
```

### Geometry

```text
|<---- 184px ---->|<-------------------- flexible workspace --------------------->|

+-----------------+---------------------------------------------------------------+
|                 | 16px    Section title                   Actions         16px |
|                 |                     48-56px                                  |
|                 +---------------------------------------------------------------+
|                 |                                                               |
|                 | 16px   Table / form                                     16px |
|                 |                                                               |
```

- Rail: 176–184px.
- Navigation inset: 8px.
- Navigation rows: 32px.
- Section title: 15–16px semibold.
- Header height: 48–56px.
- Content padding: 16px.
- Table rows: existing Glide density, approximately 30–34px target.
- Table headers: consistent across all sections.
- Maximum width only for actual forms, not every table.
- Short tables should end naturally. Do not stretch rows to fill the page.
- Long tables should use available vertical height rather than an arbitrary small fixed scroll region.

### Shared scope

Keep a single concise label:

```text
Groups     Shared across versions
```

This communicates the important consequence without repeating it in every form.

For version-specific calculated columns, include the version in the header:

```text
LINES / V01
EFFECT / V01
```

That distinction is essential:

- Definitions belong to the Library.
- Their calculated effect depends on the active budget version.

---

## 2.3 Navigation

```text
 SETUP

 General
 Overtime


 DEFINITIONS

 Fringes                   3
 Groups                    6
 Globals                   4
 Units                     8
 Currencies               39
 Markups                   3
```

Keep the current ordering initially. It is predictable and avoids introducing a navigation migration alongside the redesign.

Counts are useful for the definition sections.

Do not add:

- Eight decorative icons.
- Individual descriptions under every section.
- Coloured badges for normal counts.
- Another navigation breadcrumb above the section title.

Use the existing `BudgetLibraryNav` tablist and keyboard interaction.

### Narrow shell

Replace the left navigation with one section picker when the available width becomes constrained.

```text
+------------------------------------------------------+
| Budget     Cost Report     Expenses     Library       |
+------------------------------------------------------+
|                                                      |
| [ Fringes                  v ]          [ + Fringe ] |
|                                                      |
+------------------------------------------------------+
| NAME             CALCULATION        RATE       PER   |
| Payroll          Percent            12.5%        -   |
| Hourly fee       Fixed per unit      2.00       Hour |
|                                                      |
+------------------------------------------------------+
```

Avoid a horizontally scrolling section menu immediately above a horizontally scrolling table. That makes touch navigation ambiguous.

For small screens, prioritize primary columns and preserve access to remaining columns via the existing View mechanism and row details.

---

# 3. Library sections — detailed specifications

## 3.1 General

This is a form. It should not look like a grid of unrelated cards.

```text
+--------------------------------------------------------------------------------+
| General     Shared across versions                                              |
+--------------------------------------------------------------------------------+
|                                                                                |
|  Money                                                                         |
|  --------------------------------------------------------------------------    |
|                                                                                |
|  Base currency                                     [ GBP - Pound sterling v ] |
|                                                                                |
|  Decimal places                                    [ 2                    v ] |
|                                                                                |
|  Negative amounts                                  [ (1,250.00)           v ] |
|                                                                                |
|                                                                                |
|  Posting                                                                       |
|  --------------------------------------------------------------------------    |
|                                                                                |
|  Fringes                                           [ Top sheet            v ] |
|                                                                                |
|                                                                                |
|  +------------------------------------------------------------------------+   |
|  | Amount preview                          GBP 1,250.00    (GBP 1,250.00) |   |
|  +------------------------------------------------------------------------+   |
|                                                                                |
+--------------------------------------------------------------------------------+
```

### Field model

```text
FIELD                 CONTROL             VALUE

Base currency         Picker              Existing currency definition
Decimal places        Picker              Existing supported precision
Negative amounts      Picker              Existing formatting policy
Fringes               Picker              Top sheet / Category / Account
Amount preview        Calculated          Uses the actual money formatter
```

### Behavior

- Use the existing base-currency switch plan and confirmation.
- Persist normal settings through the existing commit path.
- Preview formats update immediately after changes.
- Keep formatting controls visually aligned.
- Keep the form approximately 600–640px wide and left-aligned.
- No Save button.

### Copy

Cut the permanent explanatory paragraphs.

For the fringe posting picker, use secondary menu descriptions:

```text
Top sheet
Combine fringes at the top level.

Category
Show fringes within categories.

Account
Show fringes within accounts.
```

Do not show all three descriptions after the producer has made their selection.

**Code:** `BudgetLibrarySections.tsx:168–252`; `BudgetLibraryView.tsx:666–681`.

---

## 3.2 Overtime

The current cards make Crew and Cast difficult to compare because policy values are embedded in sentences.

Use an aligned summary.

```text
+----------------------------------------------------------------------------------------------+
| Overtime                                                                [ Manage profiles ] |
+----------------------------------------------------------------------------------------------+
|                                                                                              |
|  DEFAULT PROFILE       DAY       OVERTIME TIERS         BREAKS      ROUNDING       START      |
|  -----------------------------------------------------------------------------------------   |
|  Crew                  10h       10h x1.5   12h x2      Unpaid      15 min         Call    > |
|  Cast                   8h        8h x1.5   12h x2      Paid        15 min         Arrival > |
|                                                                                              |
|  Confirmed reports keep their saved pay terms.                                                |
|                                                                                              |
+----------------------------------------------------------------------------------------------+
```

### Column model

```text
Profile       160px    Crew / Cast
Day            72px    Standard duration
Tiers         220px    Thresholds and multipliers
Breaks        100px    Paid / Unpaid
Rounding       92px    Minutes
Start         100px    Applicable start stage
Action         32px    View / edit profile
```

These values are summaries from the existing default profiles, not a second editable overtime grid.

Clicking Crew should open the shared manager focused on Crew.

Clicking Cast should open it focused on Cast.

### Missing profile

```text
Crew         No default profile                         [ Configure ]
Cast         8h      8h x1.5      Paid       Arrival           >
```

### Retired profile

```text
Crew         Retired profile                            [ Review ]
```

### Read-only

```text
Overtime                                               [ View profiles ]
```

Do not disable the entire section when someone is allowed to inspect but not modify it.

### Copy to cut

```text
Open Overtime profiles to configure.
```

The action already says Manage profiles.

Keep the consequence concerning captured and confirmed terms. It is operationally important.

**Code:** `BudgetLibrarySections.tsx:259–305`.

---

## 3.3 Fringes

This is the first Library table I would implement.

### Normal state

```text
+----------------------------------------------------------------------------------------------------+
| Fringes     Shared across versions                                                   [ + Fringe ]  |
+----------------------------------------------------------------------------------------------------+
|                                                                                                    |
|  NAME                 CALCULATION        RATE        PER        CUTOFF     POSTING       GROUPS    |
|  ------------------------------------------------------------------------------------------------  |
|  Payroll              Percent         12.50%          -         8,000     Top sheet     Crew    ...|
|  Hourly premium       Fixed per unit    2.00        Hour            -     Account       -       ...|
|  Equipment cover      Flat             75.00          -             -     Category      Kit     ...|
|                                                                                                    |
+----------------------------------------------------------------------------------------------------+
```

### Column model

```text
Name             200px+   Editable text
Calculation      148px    Enum
Rate             104px    Percentage or amount
Per              104px    Basis unit
Cutoff           104px    Optional money
Posting          112px    Enum
Groups           160px+   Multi-picker
Actions           32px    Row menu
```

The biggest improvement is replacing the separate Percent and Amount columns with one Rate column.

Currently:

```text
NAME               CALC          PERCENT        AMOUNT

Payroll            Percent           12.5          0.00
Hourly premium     Fixed/unit           0          2.00
Insurance          Flat                 0         75.00
```

Proposed:

```text
NAME               CALCULATION           RATE

Payroll            Percent              12.5%
Hourly premium     Fixed per unit        2.00
Insurance          Flat                 75.00
```

The underlying storage does not need to change.

The Rate column routes to `percent` or `amountCents` depending on the selected calculation.

### Applicable controls

```text
                    RATE           PER              CUTOFF

Percent             Percentage     -                Editable
Fixed per unit      Money          Unit picker      -
Flat                Money          -                -
```

Use a dash for inapplicable values.

Use a visible zero only when the producer has explicitly entered zero.

### Adding a fringe

Click `+ Fringe`.

```text
+----------------------------------------------------------------------------------------------------+
| Fringes                                                                                [ + Fringe ]|
+----------------------------------------------------------------------------------------------------+
|                                                                                                    |
|  NAME                 CALCULATION       RATE        PER       CUTOFF      POSTING         GROUPS   |
|  ------------------------------------------------------------------------------------------------  |
|  Payroll              Percent           12.5%         -        8,000      Top sheet       Crew   ...|
|  Hourly premium       Fixed per unit      2.00      Hour           -      Account         -      ...|
|  ------------------------------------------------------------------------------------------------  |
|  [ Night premium  ]   [ Choose... v ]   [     ]      -            -      Top sheet       -    [v][x]|
|                                                                                                    |
|  Choose a calculation and enter a rate.                                      Draft   Esc to cancel |
+----------------------------------------------------------------------------------------------------+
```

The new row exists immediately, but it is a **draft**.

It does not exist in the project until the required fields are completed.

### After calculation selection

```text
  [ Night premium ]   [ Fixed per unit v ]   [ 3.50 ]   [ Hour v ]   -   Top sheet    -    [v][x]
```

### Deliberate zero

```text
  [ Deferred cost ]   [ Percent v ]          [ 0.00% ]       -       -   Top sheet    -    [v][x]
```

That is valid.

The distinction is:

```text
Blank rate          Incomplete draft
Explicit zero       Valid fringe
```

### Creation state machine

```text
Click + Fringe
       |
       v
Append temporary row
       |
       v
Focus Name
       |
       v
Choose calculation
       |
       v
Enter explicit rate
       |
       +---- Invalid ----------> Stay in draft, show field error
       |
       +---- Escape -----------> Remove draft, no project write
       |
       +---- Enter / Confirm --> Validate, create, focus saved row
```

The producer should be able to move between draft cells without committing the whole entity prematurely.

### Existing fringe editing

Continue normal editable-cell behavior.

If an existing percentage becomes a flat amount, activate the appropriate money control. Do not silently reinterpret `12.5%` as `GBP 12.50`.

A calculation change that requires a new value should temporarily stage the related change until the replacement rate is valid.

### Advanced fringe details

```text
+---------------------------------------+
| Night premium                   [...] |
+---------------------------------------+
| Edit details...                       |
| Show matching lines                   |
| ------------------------------------- |
| Delete fringe...                      |
+---------------------------------------+
```

Colour, notes and less frequently used properties belong in the existing shared editor.

### Basis picker

```text
+---------------------------------------+
| Line unit                         [v] |
+---------------------------------------+
| TIME UNITS                            |
| Hour                            1 h   |
| Day                            10 h   |
| Week                           50 h   |
| Month                         200 h   |
+---------------------------------------+
```

Only show compatible basis definitions. Include the hours as secondary data.

The producer should not need to leave Fringes and investigate Units to understand which Day definition is in use.

### Copy to cut

Current:

> Percent, fixed per unit or flat; optional cutoff. Fixed per unit uses the line unit unless a time basis is set.

Replace with field-level explanations:

```text
Per
Convert the charged quantity to this unit before applying the fringe.

Cutoff
Maximum amount subject to this percentage.
```

### Existing code requiring attention

- `BudgetLibraryView.tsx:62–71`: current column definitions.
- `BudgetLibraryView.tsx:695–716`: immediate fringe creation.
- `model.ts:237–245`: default Percent/zero.
- `creationDrafts.ts`: explicit fringe validation.
- `libraryInputs.ts:244–305`: grid parsing.

The new direct-create implementation should not undo the earlier work ensuring a fringe rate is explicit.

---

## 3.4 Groups

### Proposed table

```text
+--------------------------------------------------------------------------------------------------+
| Groups     Shared across versions                               [ Version inclusion ] [ + Group ] |
+--------------------------------------------------------------------------------------------------+
|                                                                                                  |
|  NAME                     TYPE          COLOUR             LINES / V01      INCLUDED SUBTOTAL    |
|  ----------------------------------------------------------------------------------------------  |
|  Above the Line           Section       [blue]    #2563eb            1               112,500   ...|
|  Below the Line           Section       [green]   #059669            0                     0   ...|
|  Post Production          Section       [violet]  #7c3aed            0                     0   ...|
|  Other                    Section       [amber]   #d97706            0                     0   ...|
|  ----------------------------------------------------------------------------------------------  |
|  Optional equipment       Group         [orange]  #f59e0b            2                     0   ...|
|  Rebate eligible          Group         [mint]    #10b981            1               112,500   ...|
|                                                                                                  |
|  Lines can belong to more than one group.                                                        |
|                                                                                                  |
+--------------------------------------------------------------------------------------------------+
```

### Column model

```text
Name                    220px+    Editable
Type                    104px     Calculated Section / Group
Colour                  136px     Swatch and optional colour value
Lines / v01              96px     Matching line count
Included subtotal       144px     Included line costs before markups
Actions                   32px     Row menu
```

The current Groups table treats Above the Line and Optional equipment as visually identical entities.

They are not.

A built-in Section contains categories. A custom Group is an assignable tag. Show that difference.

The numeric columns should be calculated from the existing budget model. Do not store per-version amounts on the group definitions.

### Adding a group

```text
  NAME                      TYPE       COLOUR           LINES       SUBTOTAL

  Optional equipment        Group      [orange]             2              0
  Rebate eligible           Group      [mint]               1        112,500
  ---------------------------------------------------------------------------
  [ Drone crew            ] Group      [blue]               -              -   [v][x]
```

Interaction:

```text
+ Group
   |
   +-- Focus empty Name field
   |
   +-- Enter "Drone crew"
   |
   +-- Enter -> create
   |
   +-- Escape -> cancel
```

The colour may be generated automatically.

No modal. No mandatory colour selection. No notes requirement. No generated permanent `New Group 2` placeholder.

### Group actions

Custom group:

```text
+------------------------------+
| Rename                       |
| Edit colour...               |
| Edit details...              |
| Show matching lines          |
| ---------------------------- |
| Delete group...              |
+------------------------------+
```

Built-in section:

```text
+------------------------------+
| Edit details...              |
| Edit colour...               |
| Show categories              |
| ---------------------------- |
| Manage version inclusion     |
+------------------------------+
```

Respect the existing protection policy rather than offering unusable destructive actions.

### Version inclusion

Do not restore a Library inclusion column.

The secondary header action:

```text
[ Version inclusion ]
```

takes the producer to:

```text
Budget -> Inspector -> Version
```

This makes the feature discoverable without mixing version-specific decisions with shared group definitions.

**Code:** `BudgetLibraryView.tsx:72–77,721–741`; `BudgetInspector.tsx:508–580`; existing `groupSummaries`.

---

## 3.5 Globals

The primary change: **put editable project globals first**.

### Proposed layout

```text
+--------------------------------------------------------------------------------------------------+
| Globals     Shared across versions                 [ Formula book ] [ Starter globals... ] [ + Global ]|
+--------------------------------------------------------------------------------------------------+
|                                                                                                  |
|  Project globals                                                                                 |
|                                                                                                  |
|  SYMBOL              DESCRIPTION                 VALUE OR FORMULA                         RESULT |
|  ----------------------------------------------------------------------------------------------- |
|  CREW                Core crew                   12                                            12 ...|
|  MEAL_RATE           Meal allowance              24                                            24 ...|
|  MEAL_DAY            Daily catering              =CREW * MEAL_RATE                            288 ...|
|  CAMERA_HOURS        Camera rental               =CONVERT(SHOOT_DAYS, Day, Hour)               50 ...|
|                                                                                                  |
|                                                                                                  |
|  v Schedule values     Read only                                                                 |
|                                                                                                  |
|  SYMBOL              SOURCE                                                               VALUE  |
|  ----------------------------------------------------------------------------------------------- |
|  SHOOT_DAYS          Scheduled production days                                                 5  |
|  PREP_DAYS           Calendar days before production                                Dates not set |
|  PREP_WEEKS          Prep days / 5                                                   Dates not set |
|  POST_WEEKS          Post days / 5                                                              2  |
|  TOTAL_WEEKS         Calendar span / 7                                                          3  |
|                                                                                                  |
+--------------------------------------------------------------------------------------------------+
```

### Project column model

```text
Symbol                152px     Monospace, uppercase
Description           220px+    Optional text
Value or formula      240px+    Editable value / formula expression
Result                112px     Calculated
Actions                32px     Row menu
```

### Formula display

Current:

```text
MEAL_DAY      Daily catering         288
```

This tells me what it costs but not what drives the cost.

Proposed:

```text
MEAL_DAY      Daily catering      =CREW * MEAL_RATE      288
```

This is significantly more useful in a spreadsheet.

Use readable formula serialization, not internal IDs.

Formula errors should appear in Result:

```text
MEAL_DAY      Daily catering      =CREW * RATE_OLD       #REF!
```

Hover or focus the error for the specific explanation. Provide the existing Formula Book action for deeper help.

### Schedule values

The section is collapsible.

```text
> Schedule values     5     Read only
```

Expanded:

```text
v Schedule values     Read only

  SHOOT_DAYS       Scheduled production days              5
  PREP_DAYS        Calendar days before production        Dates not set
  PREP_WEEKS       Prep days / 5                          Dates not set
  POST_WEEKS       Post days / 5                          2
  TOTAL_WEEKS      Calendar span / 7                      3
```

No cards.

No repeated descriptions about where values come from.

No separate warnings on every missing-date card.

If there is a useful action, one contextual link is enough:

```text
Prep dates missing.    [ Open Calendar ]
```

### New global

```text
  SYMBOL            DESCRIPTION        VALUE OR FORMULA            RESULT

  CREW              Core crew          12                              12
  MEAL_RATE         Meal allowance     24                              24
  ------------------------------------------------------------------------
  [ MEAL_DAY ]      [ Daily catering ] [ =CREW * MEAL_RATE ]          288   [v][x]
```

Inline live preview is valuable here.

- Validate symbols through the existing shared validators.
- Check global and unit collisions.
- Normalize symbols at commit.
- Reject invalid references and circular dependencies.
- Description optional.
- Explicit creation commit.
- Escape cancels.
- Existing symbol renames follow the canonical rename plan.

### Starter globals

Keep the chooser because the producer is selecting multiple definitions and reviewing potential collisions.

The primary toolbar should not explain the feature in prose.

```text
[ Formula book ]   [ Starter globals... ]   [ + Global ]
```

### Empty project globals

```text
Project globals

+----------------------------------------------------------------------------+
|                                                                            |
|  No project globals yet.                 [ Starter globals... ] [ + Global ]|
|                                                                            |
+----------------------------------------------------------------------------+

> Schedule values     5
```

**Code:** `BudgetLibraryView.tsx:331–489,748–802`; `BudgetLibrarySections.tsx:315 onward`.

---

## 3.6 Units

### Proposed layout

```text
+-----------------------------------------------------------------------------------------------+
| Units     Shared across versions                                                   [ + Unit ] |
+-----------------------------------------------------------------------------------------------+
|                                                                                               |
|  NAME              PLURAL           TYPE                 HOURS PER UNIT       LINES / V01      |
|  -------------------------------------------------------------------------------------------  |
|  Day               Days             Time                             10                 1   ...|
|  Hour              Hours            Time                              1                 0   ...|
|  Week              Weeks            Time                             50                 0   ...|
|  Month             Months           Time                            200                 0   ...|
|  -------------------------------------------------------------------------------------------  |
|  Each              Each             Quantity                          -                 2   ...|
|  Flat              Flat             Flat                              -                 0   ...|
|  Allow             Allow            Flat                              -                 0   ...|
|  Percent           Percent          Percent                           -                 0   ...|
|                                                                                               |
+-----------------------------------------------------------------------------------------------+
```

### Column model

```text
Name                 140px+    Singular name
Plural               140px+    Plural name
Type                 112px     Existing type picker
Hours per unit       132px     Applicable to time units
Lines / v01           96px     Calculated usage count
Actions               32px     Row menu
```

### Type picker

```text
+---------------------------------------------+
| Time                                        |
| Convert using hours per unit.               |
|                                             |
| Quantity                                    |
| Charge quantity x rate x multiplier.        |
|                                             |
| Flat                                        |
| Charge a fixed-price deal once.             |
|                                             |
| Percent                                     |
| Calculate a percentage.                     |
+---------------------------------------------+
```

Include these explanations in the picker, not in permanent page text.

### New unit

```text
[ Vehicle ]   [ Vehicles ]    [ Quantity v ]       -        -   [v][x]
```

Time unit:

```text
[ Shift ]     [ Shifts ]      [ Time v ]       [ 12 ]       -   [v][x]
```

Missing hours:

```text
[ Shift ]     [ Shifts ]      [ Time v ]       [    ]       -   [v][x]

                                              Enter hours per unit.
```

A quantity unit can be created without hours. A new Time unit should require a positive hours definition before being used for conversion.

### Changing shared hours

The existing dependency analysis should continue to drive confirmation.

```text
+-----------------------------------------------------------+
| Change Day from 10 to 12 hours?                       [x]  |
+-----------------------------------------------------------+
|                                                           |
| This changes estimates across budget versions.             |
|                                                           |
| Linked quantities                                    7    |
| Fringe calculations                                  2    |
| Formulas                                             3    |
|                                                           |
| Affected versions                               v01, v02   |
|                                                           |
+-----------------------------------------------------------+
|                               Cancel    [ Change hours ]   |
+-----------------------------------------------------------+
```

Only show counts that the actual dependency read model supports. Avoid implying that changing hours converts legacy pricing units or changes a unit label into an implicit schedule conversion.

**Code:** `BudgetLibraryView.tsx:83–88,519–550,814–831`; `libraryInputs.ts:534–541`; `units.ts`.

---

## 3.7 Currencies

### Proposed layout

```text
+------------------------------------------------------------------------------------------------+
| Currencies     Shared across versions                               [ Sync rates ] [ + Currency ]|
+------------------------------------------------------------------------------------------------+
|                                                                                                |
|  1 USD = 0.7920 GBP                                   Last sync 16 Dec, 14:20                   |
|                                                                                                |
|  CODE                     SYMBOL                 GBP PER UNIT                LINES / V01         |
|  --------------------------------------------------------------------------------------------  |
|  GBP                      GBP                       1.0000   Base                      3      ...|
|  USD                      $                         0.7920                             0      ...|
|  EUR                      EUR                       0.8524                             0      ...|
|  CAD                      $                         0.5582                             0      ...|
|  JPY                      JPY                       0.0053                             0      ...|
|  NZD                      $                         Missing rate                       0      ...|
|                                                                                                |
+------------------------------------------------------------------------------------------------+
```

The rendered application should use the currency's actual symbol. ASCII examples substitute currency codes where required.

### Column model

```text
Code                 100px    Stable identifier after creation
Symbol                96px    Editable
GBP per unit         160px    Editable rate, base locked
Lines / v01           96px    Calculated usage
Actions               32px    Row menu
```

### Fix the creation problem

Current implementation:

```text
+ Currency
     |
     +-- Generate CUR1
     |
     +-- Append immediately
     |
     +-- Code column is read-only
```

That gives the producer a currency that cannot be meaningfully named through the table.

Proposed:

```text
+ Currency
     |
     +-- Append temporary row
     |
     +-- Focus Code
     |
     +-- Enter or choose currency
     |
     +-- Enter optional symbol and exchange rate
     |
     +-- Confirm -> code becomes stable
```

### Draft row

```text
  CODE              SYMBOL             GBP PER UNIT          LINES

  GBP               GBP                      1.0000              3
  USD               $                        0.7920              0
  ------------------------------------------------------------------
  [ AED ]           [ AED ]                [ 0.2156 ]            -    [v][x]
```

Duplicate:

```text
  [ USD ]           [ $ ]                  [ 0.7920 ]            -    [v][x]

    USD already exists.
```

Offer a focus-existing-row action if useful.

### Exchange direction

The largest improvement here is a header that tells the producer which way the rate works.

```text
CURRENT                  BETTER

Rate to base             GBP per unit
```

And for the selected row:

```text
1 USD = 0.7920 GBP
```

Change the selected currency and that explanation changes.

### Missing rate

```text
NZD          $          Missing rate
```

Never represent unavailable exchange rates as one.

Do not invent a per-row ECB/manual provenance column. `BudgetCurrency` currently has the code, symbol and rate fields, but not a reliable per-row source record.

### Footer/status

```text
Last sync 16 Dec, 14:20
```

is enough in the success state.

When sync fails, show the existing feedback. Do not leave a permanent explanation of ECB behavior in the workspace.

**Code:** `BudgetLibraryView.tsx:89–93,569–574,840–870`.

---

## 3.8 Markups — redesign as an adjustment ledger

This deserves more attention than the current table gives it.

The engine can now calculate scoped markups, estimated incentives and gross/net totals. The UI still looks like an editor for database fields.

### Proposed table

```text
+----------------------------------------------------------------------------------------------------------------+
| Markups     Shared across versions                                                          [ + Adjustment ]   |
+----------------------------------------------------------------------------------------------------------------+
|                                                                                                                |
|  ADJUSTMENT             TREATMENT             RATE       APPLIES TO             BASIS             EFFECT / V01   |
|  ------------------------------------------------------------------------------------------------------------  |
|  Contingency            Markup                 10%       Whole budget           Base + fringes       +11,250  ...|
|  Production rebate      Estimated incentive     5%       Rebate eligible        Base only             -5,000  ...|
|  Equipment discount     Discount                2%       Optional equipment     Base only                  0  ...|
|                                                                                                                |
|                                                                                                                |
|                                       Line costs          Gross       Estimated incentives        Net estimate |
|                                         112,500          123,750                   -5,000             118,750  |
|                                                                                                                |
+----------------------------------------------------------------------------------------------------------------+
```

### Column model

```text
Adjustment           200px+   Shared definition name
Treatment            152px    Markup / Charge / Discount / Credit / Estimated incentive
Rate                 100px    Percentage or fixed amount
Applies to           180px+   Whole budget / named scope
Basis                132px    Base / Fringes / Both
Effect / v01         132px    Signed calculated value
Actions               32px    Row menu
```

Replace these current columns:

```text
CALC        PERCENT       AMOUNT       COMPOUND
```

with the financial information the producer needs to compare:

```text
RATE        APPLIES TO    BASIS        EFFECT
```

Calculation method is apparent from the Rate representation.

Compounding, caps and advanced restrictions belong in the adjustment editor.

### Scope display

```text
Whole budget
Rebate eligible
UK spend +2
```

Use the group colour marker for named group scopes.

For legacy account/category scopes, show their actual scope summary.

Never turn a limited or missing scope into a misleading Whole budget label.

### Exceptional scope states

```text
ADJUSTMENT             APPLIES TO                  EFFECT

Drone rebate           No groups selected              0
Equipment credit       Optional equipment              0
Regional incentive     Missing group                   0
```

The second case might be legitimate if Optional equipment is excluded.

Clicking or focusing the effect should expose:

```text
Optional equipment

Matching lines                    2
Included matching lines           0
Qualifying amount                 0

Optional equipment is excluded
from v01.
```

A genuine zero, a missing target and an empty scope should look distinguishable.

### Financial reconciliation strip

When estimated credits exist:

```text
Line costs            Gross            Estimated incentives          Net estimate
 112,500             123,750                    -5,000                    118,750
```

When only ordinary markups exist:

```text
Line costs                 Adjustments                 Grand total
 112,500                      +11,250                     123,750
```

When no adjustments exist, there is no reason for the ledger to repeat the budget's headline total four times.

### Add adjustment

This is one of the few places where I would deliberately keep a modal.

An adjustment can change the entire budget and has enough configuration to justify it.

```text
+------------------------------------------------------------------+
| New adjustment                                              [x]  |
+------------------------------------------------------------------+
|                                                                  |
| Name            [ Production rebate                           ]  |
|                                                                  |
| Treatment       [ Estimated incentive                       v ]  |
|                                                                  |
| Calculation     [ Percent                                   v ]  |
|                                                                  |
| Rate            [ 5.00 ] %                                      |
|                                                                  |
| ---------------------------------------------------------------- |
|                                                                  |
| Applies to      ( ) Whole budget                                |
|                 (*) Selected groups                             |
|                                                                  |
|                 [x] Rebate eligible                             |
|                 [ ] Optional equipment                          |
|                 [ ] International spend                        |
|                                                                  |
| Basis           [ Base cost only                            v ]  |
|                                                                  |
| > Advanced                                                       |
|                                                                  |
| ---------------------------------------------------------------- |
|                                                                  |
| IMPACT / V01                                                     |
|                                                                  |
| Included matching lines                                     1    |
| Qualifying amount                                     100,000    |
| Estimated incentive                                    -5,000    |
|                                                                  |
| Net estimate after adjustment                         118,750    |
|                                                                  |
+------------------------------------------------------------------+
|                                   Cancel    [ Add adjustment ]   |
+------------------------------------------------------------------+
```

### Treatment picker

```text
+----------------------------------------------------+
| Markup                                             |
| Increase estimated costs.                          |
|                                                    |
| Charge                                             |
| Add a charge.                                      |
|                                                    |
| Discount                                           |
| Reduce estimated costs.                            |
|                                                    |
| Credit                                             |
| Deduct a credit from the budget.                   |
|                                                    |
| Estimated incentive                                |
| Show below gross without reducing the spend basis. |
+----------------------------------------------------+
```

These are presentation labels over the existing kind and estimated-incentive fields.

No new accounting model.

### Advanced options

```text
v Advanced

  Maximum amount     [                 ]

  [ ] Compound previous adjustments
```

Disable or omit incompatible compounding options for scoped adjustments according to the existing engine rules.

Do not expose a checkbox that appears available but has no effect on the calculation.

### Add versus edit

```text
NEW ADJUSTMENT
    Local draft -> preview -> Add -> one project change
    Cancel -> nothing written

EXISTING ADJUSTMENT
    Existing shared editor -> normal commit behavior
```

Opening a creation modal should not first create a permanent placeholder adjustment.

### Naming recommendation

Long term, I would rename the user-facing **Markups** section to **Adjustments**.

It now includes more than markups.

For minimal disruption in this pass, retain the existing section ID and use **+ Adjustment** as the primary action.

**Code:** `BudgetLibraryView.tsx:94–101,580–588,654–659,875–888`; `BudgetMarkupModal.tsx`; `calc.ts:246–337`; `markupScope.ts`.

---

# 4. Shared creation, editing and row actions

## 4.1 One creation convention

```text
ENTITY         CREATION                         ADVANCED EDITING

Group          Inline name draft                Group details
Fringe         Inline calculation + rate        Fringe details
Global         Inline symbol + value            Formula editor
Unit           Inline definition                Unit fields
Currency       Inline code + rate               Currency fields
Adjustment     Draft modal with preview         Adjustment modal
OT profile     Existing profile manager         Existing profile manager
```

The user should never need to guess whether clicking Add will:

- Create a permanent default immediately.
- Open a modal.
- Start an inline form.
- Require a second separate action to assign it.

There should be a predictable rule:

**Simple definitions are created inline. Complex financial rules use a preview editor.**

## 4.2 Draft lifecycle

```text
                      +-----------------+
                      |    Add item     |
                      +--------+--------+
                               |
                               v
                      +-----------------+
                      | Temporary row   |
                      | Focus first cell|
                      +--------+--------+
                               |
                     +---------+---------+
                     |                   |
                     v                   v
             +---------------+    +-------------+
             | Enter / Check |    | Escape / X  |
             +-------+-------+    +------+------+
                     |                   |
                     v                   v
             +---------------+    +-------------+
             | Validate      |    | Remove draft|
             +-------+-------+    | No write    |
                     |            +-------------+
              +------+------+
              |             |
              v             v
          Invalid          Valid
              |             |
              v             v
       Focus error      Commit once
       Keep draft       Restore focus
                        One undo
```

Important details:

- Tab moves between draft controls.
- Blur between fields does not save an incomplete entity.
- Clicking elsewhere must never silently persist an invalid draft.
- An unfinished draft must not orphan an entity in Library.
- Duplicate names are rejected before creation.
- Existing rows retain normal commit-on-blur behavior.
- Do not count pending rows in the saved navigation counts.
- Disable Add while the current draft requires completion, or focus the existing draft.

Use the existing shared validation model. Do not build separate validators for Library, Inspector and sheet picker.

## 4.3 Unknown names in the Budget sheet

### Single unknown group

```text
+--------------------------------------+
| [ Drone cr|                         ]|
+--------------------------------------+
|                                      |
| No matching groups                   |
|                                      |
| + Create "Drone cr"                  |
+--------------------------------------+
```

The selected creation result is explicit confirmation.

```text
Choose Create "Drone crew"
        |
        +-- Validate
        +-- Create group
        +-- Attach to selected line
        +-- One undo
```

No modal.

### Multiple unknown groups pasted

```text
+-----------------------------------------------------------------------+
| Create 3 groups?                                                      |
|                                                                       |
| [ Drone crew ]    [ Travel ]    [ Location permits ]                   |
|                                                                       |
| Apply to 6 budget lines.                  Cancel    [ Create & apply ] |
+-----------------------------------------------------------------------+
```

A compact anchored confirmation is sufficient.

Deduplicate names case-insensitively and keep the existing alias mapping when a proposed name is edited.

### Unknown fringe

```text
+----------------------------------------------------------+
| New fringe                                               |
|                                                          |
| Name           [ Night premium                        ]  |
| Calculation    [ Fixed per unit                     v ]  |
| Rate           [ 3.50 ]                                  |
| Per            [ Hour                               v ]  |
|                                                          |
| > More options                                           |
|                                                          |
|                            Cancel   [ Create & apply ]   |
+----------------------------------------------------------+
```

This is where explicit pricing matters. Do not silently create a zero fringe because someone typed a name.

### Mixed pasted entities

Preserve the existing transactional review for mixed group/fringe pastes.

```text
+--------------------------------------------------------------------+
| Review new items                                              [x]  |
+--------------------------------------------------------------------+
|                                                                    |
| GROUPS                                                             |
|                                                                    |
| [ Drone crew ]   [ Travel ]                                        |
|                                                                    |
| FRINGES                                                            |
|                                                                    |
| Name                Calculation          Rate          Per          |
| Night premium       Fixed per unit       3.50          Hour         |
| Insurance           Percent              5.00%         -            |
|                                                                    |
| Apply to 8 budget lines.                                           |
|                                                                    |
+--------------------------------------------------------------------+
|                                       Cancel   [ Create & apply ]  |
+--------------------------------------------------------------------+
```

All existing batch validation must happen before any project mutation.

---

## 4.4 Row action menus

Remove permanent red trash icons from every Library row.

Use a single trailing action target:

```text
NAME                  TYPE         COLOUR          LINES       ...

Optional equipment    Group        [orange]            2       [...]
```

On activation:

```text
                                    +---------------------------+
                                    | Edit details...           |
                                    | Rename                    |
                                    | Show matching lines       |
                                    |---------------------------|
                                    | Delete group...           |
                                    +---------------------------+
```

Only include actions supported by the selected entity.

Use the same menu contents for:

- Trailing More button.
- Right-click.
- Keyboard context-menu invocation.

The name field can remain directly editable.

The action target needs to be available on touch without hover.

### Protected delete

A protected row should not offer a fully active destructive action only to disappoint the producer later.

```text
+-------------------------------------+
| Edit details...                     |
| Show matching lines                 |
|-------------------------------------|
| Delete group              Protected |
+-------------------------------------+
```

When requesting the reason:

```text
Travel is used by:

  v02                         4 lines
  v03                         2 lines
  Night premium               Fringe

Remove these references before deleting Travel.
```

Use the current `libraryReferences.ts` analysis, including active, inactive, locked and retained-version references where applicable.

### Permitted destructive action

```text
+----------------------------------------------------------+
| Delete Travel?                                           |
+----------------------------------------------------------+
|                                                          |
| This removes Travel from 4 lines in v01.                 |
|                                                          |
| The lines and recorded expenses will remain.             |
|                                                          |
+----------------------------------------------------------+
|                              Cancel    [ Delete group ]  |
+----------------------------------------------------------+
```

One undo for definition removal and any permitted reference cleanup.

---

## 4.5 Empty states

Keep them quiet.

```text
NAME              CALCULATION       RATE       PER        GROUPS

+-----------------------------------------------------------------------+
|                                                                       |
| No fringes yet.                                      [ + Add fringe ] |
|                                                                       |
+-----------------------------------------------------------------------+
```

Not:

```text
+-----------------------------------------------------------------------+
|                                                                       |
|                         [Large illustration]                          |
|                                                                       |
|                   Supercharge your production!                        |
|                                                                       |
|        Fringes help you unlock powerful production budgeting...        |
|                                                                       |
+-----------------------------------------------------------------------+
```

Recommended copy:

| Section | Empty state |
|---|---|
| Fringes | No fringes yet. |
| Groups | No custom groups yet. |
| Globals | No project globals yet. |
| Units | No units available. |
| Currencies | No additional currencies. |
| Markups | No adjustments yet. |
| Overtime | No default profile. |

Where built-in rows exist, retain them. For example, four built-in Sections are not an empty Groups table.

---

# 5. Library copy and documentation cleanup

## 5.1 UI copy

The current Library has an excessive amount of low-contrast explanatory text above controls.

A producer should not repeatedly have to read how a spreadsheet works.

| Current copy | Change |
|---|---|
| “Chart and library are shared across every budget version.” | Replace with header scope: **Shared across versions**. |
| “Open Overtime profiles to configure.” | Remove. Use **Manage profiles**. |
| “Percent, fixed per unit or flat; optional cutoff…” | Remove. Explain applicable picker options and fields. |
| “Fixed per unit uses the line unit unless a time basis is set.” | Use **Line unit** as the default basis label. |
| “Schedule values are calculated from the active schedule; project globals are shared by every budget version.” | Remove. Section headings and scope communicate this. |
| “Value accepts a number or =formula; broken formulas show their error in the cell.” | Use **Number or =formula** as the input placeholder. |
| “Missing rate warns, never 1:1.” | Use **Missing rate** in the affected cell. |
| “Applied after category totals; open a row to edit.” | Remove. Show Effect, Scope and totals. |
| “In this version” repeated below every group | Remove. Use checkbox plus group name beneath **Included in v01**. |
| “On this line” repeated beside every group | Remove. Use checkbox plus group name beneath **Groups**. |
| “No calculated impact on included lines in this version.” | Remove unless explaining an exceptional zero. |
| “Select a line in the sheet to see its details, formula globals and assignments.” | Desktop: **Select a budget line.** Narrow: open Version instead. |

### The copy rule

Keep text that explains a consequence.

Remove text that describes an obvious control.

```text
KEEP:
Changing Day affects three versions.
This fringe is inherited from Crew.
The currency rate is missing.
Confirmed reports keep their saved terms.
This line is excluded by Optional equipment.

CUT:
Click here to edit.
Open this section to configure.
This table lists your settings.
Use the controls below.
```

---

## 5.2 `docs/BUDGETING-SURFACES.md`

### Lines 119–121 — Group editor

Replace the current description of In Budget controls with:

> **Group details:** shared name, colour and notes. Built-in Sections and custom Groups are distinguished in Library. Inclusion is edited per budget version in Budget → Inspector → Version. New groups use an inline name draft; the detailed editor is optional.

### Lines 134–141 — Library

Replace the long section descriptions with a concise contract table.

```text
SECTION       PRIMARY SURFACE                EDITING CONTRACT

General       Settings                       Shared currency and formatting
Overtime      Default profile summary        Existing profile manager
Fringes       Editable table                 Explicit calculation and rate
Groups        Editable table                 Shared definitions, not inclusion
Globals       Project + schedule tables      Number or formula; calculated result
Units         Editable table                 Stable IDs and applicable hours
Currencies    Editable table                 Code on creation, base rate fixed
Markups       Adjustment ledger              Shared detailed editor and preview
```

Then document only the exceptional rules:

- Cross-version deletion safety.
- Formula/global rename propagation.
- Temporary creation draft lifecycle.
- Missing exchange rates.
- Unit conversion dependencies.
- Version-specific effect versus shared definitions.

Remove the claim that every Library table has a dedicated row-info column.

### Lines 234–235 — Inspector and creation

The existing combined paragraph should be separated by concern.

Recommended structure:

```text
Inspector
  Responsive dock and overlay
  Line ownership
  Version ownership
  Shared globals

Creation
  Group quick creation
  Explicit fringe pricing
  Library draft rows
  Unknown picker names

Clipboard transactions
  Whole-operation validation
  Fixed-fee confirmation
  Unknown-name review
  One undo / Cancel
```

Remove:

> Globals are created only in Library → Globals.

It contradicts the current implementation.

Replace with:

> Project globals can be edited in Library → Globals and Inspector → Version → Shared globals. Both use the same validation, dependency and rename rules.

---

## 5.3 `docs/BUDGETING.md`

Keep this manual focused on the financial model rather than recording every piece of UI chrome.

Preserve the canonical distinction:

```text
SHARED
  Categories and accounts
  Unit definitions
  Fringes
  Group definitions
  Project globals
  Currencies
  Adjustments

VERSION-SPECIFIC
  Budget lines
  Section exclusions
  Group exclusions
  Version lock
  Calculated estimate
```

Update the Library description around line 414.

Suggested replacement:

> Library manages shared budget definitions through General, Overtime, Fringes, Groups, Globals, Units, Currencies and Markups. Section selection and column preferences are personal. Definitions are shared across versions; inclusion belongs to each version. Version-specific effects displayed in Library come from the canonical budget read model.

Remove hardcoded approximate currency counts. The current screenshots already show more currencies than the older manual describes.

Document explicitly that:

- Numeric zero is different from an incomplete pricing draft.
- A group definition does not own version inclusion.
- A currency code is chosen before the entity becomes a stable reference.
- Estimated incentives reduce the displayed net estimate without reducing the gross Cost Report basis.

---

## 5.4 `BudgetHelp.tsx`

The Help should be task-oriented.

### Current ineffective approach

```text
Library tables

Fringes       Name, calculation, percent or amount, cutoff, posting and groups
Groups        Name, colour and whether it counts in the budget
Units         Name, plural, type and hours
Markups       Edit name, kind, calculation, percent or amount, compounding
```

This is mostly a second rendering of the column headers, and parts are now wrong.

### Proposed Help layout

```text
LIBRARY

Shared definitions
----------------------------------------------------------
Shared settings       Library changes affect every version.
Version inclusion     Change it in Inspector > Version.
Locked versions       Explain the actual shared-change policy.

Creating and editing
----------------------------------------------------------
Add an item           Complete the new row and press Enter.
Cancel                Escape discards the new row.
Delete                Review affected items before removing.
Protected items       Remove dependent references first.

Rates and quantities
----------------------------------------------------------
Fringes               Choose a calculation and enter a rate.
Per unit              Use a different time basis when needed.
Units                 Set hours to enable time conversions.
Currency              Enter how much one unit is worth in base currency.

Adjustments
----------------------------------------------------------
Scope                 Include all lines or selected groups.
Credits               Reduce estimated costs.
Incentives            Show below gross, separate from spend.
```

### Specific lines to correct

| Location | Replacement |
|---|---|
| `BudgetHelp.tsx:89` | **Create a group** — Type a name and press Enter. |
| `:90` | **Shared globals** — Edit them here or in Library. Changes affect every budget version. |
| `:309` | **Fringes** — Choose a calculation and enter a rate. Fixed-per-unit fringes can use another time unit. |
| `:310` | **Groups** — Edit names and colours in Library. Change inclusion in Inspector → Version. |
| `:312` | **Units** — Set hours for time conversions. Renaming preserves formula references. |
| `:313` | **Currencies** — Enter a currency and its value in the base currency. |
| `:315` | **Markups** — Apply adjustments to the budget or selected groups. Estimated incentives appear below gross. |
| `:316` | **Add an item** — Complete the draft row and press Enter. Escape cancels. |
| `:322` | Remove obsolete Copy table / Copy all data instructions. |
| `:326–327` | **Schedule values** — Calculated from the active schedule and calendar. Missing dates are flagged. |

Formula Book help should explain how to find and use an entry. The entry browser itself should own examples and detailed syntax.

---

# 6. Inspector and Budget refinements

The new Line/Version division is the correct place to make the remaining improvements. I would simplify it further before adding any more sections.

## 6.1 Panel architecture

Current:

```text
+----------------------------------------+
| Inspector                         [x]  |
+----------------------------------------+
|                                        |
| [ Line | Version ]       [ Library v ] |
|                                        |
| Content                                |
```

Proposed:

```text
+----------------------------------------+
| [ Line | Version ]    [ Library v ] [x]|
+----------------------------------------+
|                                        |
| Content                                |
```

The redundant title costs an entire row inside a narrow panel.

Keep an accessible panel name without giving it standalone visual space.

The merged top row is sticky. The content beneath it scrolls.

---

## 6.2 Line inspector — final proposed layout

```text
+------------------------------------------+
| [ Line | Version ]     [ Library v ] [x] |
+------------------------------------------+
|                                          |
| Camera rental                      5,002 |
| Excluded by Optional equipment           |
|                                          |
| Account   1100 Story & Rights            |
| Unit      Day                            |
| Currency  GBP                            |
| Qty f     SHOOT_DAYS * 2                 |
| Source    SHOOT_DAYS = 5                 |
|                                          |
| +--------------------------------------+ |
| | GROUPS                               | |
| |                                      | |
| | [x] Optional equipment      Excluded | |
| | [ ] Rebate eligible                  | |
| | [ ] Location costs                   | |
| |                                      | |
| | + New group                          | |
| +--------------------------------------+ |
|                                          |
| +--------------------------------------+ |
| | FRINGES                              | |
| |                                      | |
| | [x] Hourly fee                2 flat | |
| |                         Estimate 2   | |
| | [ ] Payroll                    12.5% | |
| |                                      | |
| | + New fringe                         | |
| +--------------------------------------+ |
|                                          |
| +--------------------------------------+ |
| | LINE ESTIMATE                        | |
| |                                      | |
| | Base                           5,000 | |
| | Fringes                            2 | |
| | ------------------------------------ | |
| | Estimate                       5,002 | |
| | Included in v01                    0 | |
| +--------------------------------------+ |
|                                          |
+------------------------------------------+
```

Illustrative values above demonstrate the financial states rather than a fixed project fixture.

### Changes

- Replace “On this line” section heading with **Groups**.
- Checkbox labels are the actual group or fringe names.
- Keep assigned items first.
- Show exclusion only where relevant.
- Keep the line identity above the cards.
- Show formula inputs only when there is a formula.
- Show estimate versus included amount only where it matters.
- Avoid permanently printing explanations of shared definitions.
- Allow the full selected-line name to wrap to two lines in the identity area.
- Use the existing shared Inspector control grammar.

### Normal included line

When a line is included, simplify.

```text
Main unit                         112,500

Account    1100 Story & Rights
Unit       Each
Currency   GBP

GROUPS

[x] Rebate eligible
[ ] Optional equipment
+ New group

FRINGES

[x] Payroll                        12.5%
                                  12,500
[ ] Hourly fee                     2.00

LINE ESTIMATE

Base                             100,000
Fringes                           12,500
Total                            112,500
```

There is no need for:

```text
Estimate 112,500
Included 112,500
```

when the two values are identical.

---

## 6.3 Correct fringe contribution semantics

This is more important than the visual cleanup.

The current Line inspector displays a version-wide fringe amount next to a selected line.

The latest screenshot shows:

```text
Selected line: Camera rental
Estimate: 0

Payroll           12.5%
[ ] On this line              12,500
```

This is misleading.

`BudgetInspector.tsx:196–212` calculates the total impact of each fringe across all included budget lines. That amount is subsequently displayed in the Line tab.

The selected-line contribution already exists in the computed model at `calc.ts:706–713`.

Use it.

### State matrix

```text
NOT ASSIGNED

[ ] Payroll                       12.5%


DIRECTLY ASSIGNED

[x] Payroll                       12.5%
                                12,500


INHERITED FROM GROUP

    Payroll                       12.5%
    Via Crew                    12,500


DIRECT AND INHERITED

[x] Payroll                       12.5%
    Also via Crew              12,500


ASSIGNED TO EXCLUDED LINE

[x] Payroll                       12.5%
    Estimate 625  /  Included 0
```

A group-inherited fringe needs an explanation of the source. An unchecked checkbox must not imply no cost if the fringe is already applied indirectly.

The existing `fringeApplies` and group-matching helpers should remain authoritative.

A version-wide impact belongs in Library or Version, clearly labelled:

```text
Payroll / v01                   12,500
```

It must never be presented as the current selected line's amount.

---

## 6.4 Version inspector — final proposed layout

```text
+------------------------------------------+
| [ Line | Version ]     [ Library v ] [x] |
+------------------------------------------+
|                                          |
| +--------------------------------------+ |
| | INCLUDED IN V01                      | |
| |                                      | |
| | Sections                             | |
| |                                      | |
| | [x] Above the Line           112,500 | |
| | [x] Below the Line                 0 | |
| | [x] Post Production                0 | |
| | [x] Other                          0 | |
| |                                      | |
| | Groups                               | |
| |                                      | |
| | [ ] Optional equipment        +5,502 | |
| | [x] Rebate eligible          112,500 | |
| |                                      | |
| | + New group                          | |
| +--------------------------------------+ |
|                                          |
| +--------------------------------------+ |
| | SHARED GLOBALS                       | |
| |                                      | |
| | CREW                              12 | |
| | MEAL_RATE             =CREW * 2   24 | |
| |                                      | |
| | + Add global                         | |
| +--------------------------------------+ |
|                                          |
| +--------------------------------------+ |
| | ADJUSTMENTS / V01                    | |
| |                                      | |
| | Contingency     10%          +11,250 | |
| | Production rebate             -5,000 | |
| | ------------------------------------ | |
| | Gross                        123,750 | |
| | Estimated incentives          -5,000 | |
| | Net estimate                 118,750 | |
| +--------------------------------------+ |
|                                          |
+------------------------------------------+
```

The question the producer is answering in this tab is:

> What is included in this version and how does it affect my estimate?

The current repeated checkbox labels make that harder to scan.

### Current

```text
Above the Line                          Edit
[x] In this version          Subtotal 112,500

Below the Line                          Edit
[x] In this version                Subtotal 0
```

### Proposed

```text
[x] Above the Line                   112,500
[x] Below the Line                         0
```

The section heading carries the repeated context.

Move infrequent shared-definition edits into a row menu or Library. The Version inspector should emphasize inclusion before shared definition editing.

### Inclusion effect

```text
Currently included:

[x] Optional equipment                 5,002


Currently excluded:

[ ] Optional equipment        Restore +5,502
```

The difference between those two numbers is meaningful. The subtotal is before general adjustments; restoration is the actual change in net estimate.

Use the existing group toggle preview rather than a locally calculated percentage.

### Zero impact states

```text
[ ] Travel                     No lines
[ ] Drone crew                 Also excluded
[ ] Rehearsals                 Zero estimate
```

Detailed explanation:

```text
Drone crew cannot be restored because
Below the Line is also excluded.
```

Avoid presenting all three cases as:

> No lines return while another exclusion applies.

An empty group and an overlapping exclusion are not the same thing.

---

## 6.5 Shared globals inside Inspector

The owner wants inline editing. Keep it, but do not fill the card permanently with form borders.

### Resting state

```text
+----------------------------------------+
| SHARED GLOBALS                         |
|                                        |
| CREW                                12 |
| MEAL_RATE                           24 |
| MEAL_DAY          =CREW * MEAL_RATE    |
|                                    288 |
|                                        |
| + Add global                           |
+----------------------------------------+
```

### Editing an ordinary value

```text
+----------------------------------------+
| SHARED GLOBALS                         |
|                                        |
| CREW                         [ 15    ] |
| MEAL_RATE                           24 |
| MEAL_DAY                           360 |
|                                        |
| + Add global                           |
+----------------------------------------+
```

### Editing a formula

```text
+----------------------------------------+
| SHARED GLOBALS                         |
|                                        |
| CREW                                12 |
| MEAL_RATE                           24 |
|                                        |
| MEAL_DAY                               |
| [ =CREW * MEAL_RATE                f ] |
|                                  = 288 |
|                                        |
| + Add global                           |
+----------------------------------------+
```

Use the full row when editing a longer formula.

A permanently visible 92px-wide formula input is not enough for serious formula work.

### Creating

```text
+----------------------------------------+
| SHARED GLOBALS                         |
|                                        |
| CREW                                12 |
| MEAL_RATE                           24 |
|                                        |
| [ TRANSPORT ] [ 150          ] [v] [x] |
|                                        |
+----------------------------------------+
```

A longer formula can expand beneath the symbol.

Use the same validation model as Library, including rename protection, global references and unit collisions.

Keep it labelled **Shared globals**, not simply Globals. This is especially important inside a tab named Version.

---

## 6.6 Group creation in Line versus Version

These have distinct user intentions.

### Line tab

```text
GROUPS

[x] Optional equipment
[ ] Rebate eligible

[ Drone crew                     ] [v] [x]
```

Confirm creates and attaches the group to the current line.

One undo.

### Version tab

```text
INCLUDED IN V01

Groups

[x] Optional equipment
[x] Rebate eligible

[ Drone crew                     ] [v] [x]
```

Confirm creates the shared group definition.

It does not assign an arbitrary selected line and does not change unrelated exclusions.

Both should use the same draft component and validation.

---

## 6.7 Library dropdown

The current dropdown is useful. Keep it compact.

```text
+-----------------------------+
| Globals                     |
| Units                       |
| Currencies                  |
|-----------------------------|
| Groups                      |
| Fringes                     |
| Markups                     |
|-----------------------------|
| General                     |
| Overtime                    |
+-----------------------------+
```

I would include General and Overtime if the menu is explicitly labelled **Library**, since it otherwise gives the impression of exposing the complete Library while omitting two sections.

Alternatively, retain the six definition links but label the action **Definitions**. My preference is a complete Library menu with lightweight separators.

Use the existing Library section registry and navigation mechanism, not another manually maintained list of destinations.

Selecting an entry should land directly on that section.

Preserve the budget selection when returning.

---

## 6.8 Narrow inspector

Current narrow empty state:

```text
+----------------------------------------------+
| Budget inspector                         [x] |
+----------------------------------------------+
| [ Line | Version ]             [ Library v ] |
|                                              |
| Select a line in the sheet to see its        |
| details, formula globals and assignments.    |
+----------------------------------------------+
```

The background sheet is blocked by the modal. The instruction tells the producer to interact with something they cannot currently access.

### Proposed no-selection state

```text
+----------------------------------------------+
| Budget inspector                         [x] |
+----------------------------------------------+
| [ Line | Version ]             [ Library v ] |
|          -------                             |
|                                              |
| INCLUDED IN V01                              |
|                                              |
| [x] Above the Line                   112,500 |
| [x] Below the Line                         0 |
| [x] Post Production                        0 |
| [x] Other                                  0 |
|                                              |
| Groups                                       |
|                                              |
| [ ] Optional equipment                +5,502 |
| [x] Rebate eligible                  112,500 |
|                                              |
| + New group                                  |
|                                              |
| SHARED GLOBALS                               |
|                                              |
| CREW                                      12 |
| MEAL_RATE                                 24 |
|                                              |
+----------------------------------------------+
```

Open Version when there is no selected line.

When explicitly choosing Line with no selection:

```text
+----------------------------------------------+
| Budget inspector                         [x] |
+----------------------------------------------+
| [ Line | Version ]             [ Library v ] |
|                                              |
| [ Choose a budget line...                 v ]|
|                                              |
+----------------------------------------------+
```

If implementing a line picker is beyond this pass, select Version and disable Line until the producer has selected a line in the sheet before opening the modal.

Do not open an empty blocking surface as the default.

---

# 7. Excluded lines and financial readability

## 7.1 Budget sheet

The current concise `Excluded · description` is an improvement. I would add a second cue in the Total column because that is where producers visually add up costs.

```text
ACCOUNT / DESCRIPTION                   QTY      UNIT       RATE          TOTAL
--------------------------------------------------------------------------------
1100 Story & Rights                                                    112,500

Main unit                                 1      Each    100,000        112,500
Excluded - Drone package                  1      Each      5,000        (-)5,002
Excluded - Camera rental                  0      Day       1,200             (-)0
```

Use a small excluded/slashed-circle glyph in production, not literal `(-)` text.

### With recorded spend

```text
Excluded - Drone package          !      1      Each      5,000        (-)5,002
```

The amber marker is meaningful even if the Total column is outside the visible viewport.

### Tooltip / accessible details

```text
+-----------------------------------------+
| Excluded from v01                       |
|                                         |
| Optional equipment is excluded.         |
|                                         |
| Line estimate                     5,002 |
| Included in estimate                  0 |
|                                         |
| ! Recorded spend                    750 |
+-----------------------------------------+
```

With overlapping exclusions:

```text
Excluded from v01

- Below the Line
- Optional equipment

Both must be included to restore this line.
```

Avoid a giant inline sentence:

```text
Excluded - Below the Line excluded - Optional equipment
excluded - GBP 750 recorded spend - Drone package...
```

### Category and account bands

```text
2000 Below the Line                         Excluded                0
2100 Production staff                      Excluded                0
```

No repeated `Excluded · section excluded`.

### Included dependent line

```text
Production insurance                   [i]                    500
```

Details:

```text
Uses an excluded line

Camera rental.Total               5,000

This formula still uses the referenced
line's estimate.
```

An included line depending on an excluded line needs an informational cue distinct from an exclusion warning.

---

## 7.2 Cost Report

Exclusion changes the estimate. It does not undo the expense.

```text
DESCRIPTION                  BUDGET      ACTUAL    COMMITTED       ETC       EFC     VARIANCE
--------------------------------------------------------------------------------------------
Main unit                   112,500      20,000             0    92,500   112,500            0
Excluded - Drone package          0         750           250         0     1,000       -1,000
```

Visual hierarchy:

```text
Description          Muted
Budget               Muted zero
Actual               Normal contrast
Committed            Normal contrast
ETC                  Muted zero
EFC                  Normal contrast
Variance             Existing negative treatment
```

Never mute the entire Cost Report row so aggressively that actual expenses become difficult to read.

Use the canonical signed spend model and the applicable report period. Do not derive another amount solely for a display label.

---

# 8. Budget sheet and toolbar

The current collapsed rail and action-toolbar changes are largely the direction I would keep. The remaining improvements are about how the states behave together.

## Inspector closed

```text
+---------------------------------------------------------------------------------------------------+
| Budget    Cost Report    Expenses    Library                                  Budget: v01    ?    |
+---------------------------------------------------------------------------------------------------+
| [+ Add line | v]  Filter                                      View v    Reports    ...   Inspector |
+---------------------------------------------------------------------------------------------------+
| NET ESTIMATE 118,750      Gross 123,750       Estimated incentives -5,000          Show breakdown v |
+----------------------+----------------------------------------------------------------------------+
| CATEGORIES           | ACCOUNT / DESCRIPTION    QTY   UNIT    RATE    MULT   FRINGES   GROUPS   TOTAL|
| All categories       |                                                                            |
| 1000 Above the Line  |                                                                            |
| 2000 Below the Line  |                              Spreadsheet                                   |
| 3000 Post Production |                                                                            |
| 4000 Other           |                                                                            |
+----------------------+----------------------------------------------------------------------------+
```

## Inspector open

```text
+---------------------------------------------------------------------------------------------------+
| Budget    Cost Report    Expenses    Library                                  Budget: v01    ?    |
+---------------------------------------------------------------------------------------------------+
| [+ Add line | v]  Filter                                      View v    Reports    ...  [Inspector]|
+---------------------------------------------------------------------------------------------------+
| NET ESTIMATE 118,750      Gross 123,750       Estimated incentives -5,000          Show breakdown v |
+-----+---------------------------------------------------------------------+-----------------------+
| [<] | ACCOUNT / DESCRIPTION   QTY   UNIT  RATE  MULT  FRINGES GROUPS TOTAL |[Line|Version] Lib v x|
| ALL |                                                                     +-----------------------+
|1000 |                                                                     |                       |
|2000 |                                                                     | Selected line         |
|3000 |                         Spreadsheet                                 |                       |
|4000 |                                                                     | Groups                |
|     |                                                                     |                       |
|  +  |                                                                     | Fringes               |
+-----+---------------------------------------------------------------------+-----------------------+
```

Keep the compact strip as navigation, not as another financial summary.

Provide full-name tooltips for `1000`, `2000`, etc. Use the existing accessible name for each category rather than relying on four-digit numbers.

### Compact summary

For a simple budget with no incentives:

```text
GRAND TOTAL 123,750                       ATL 112,500              Show breakdown v
```

For a budget with estimates:

```text
NET ESTIMATE 118,750       Gross 123,750       Est. incentives -5,000       Breakdown v
```

For an incomplete estimate:

```text
NET ESTIMATE 118,750       [! 2 pricing errors]                           Breakdown v
```

Only show pricing review controls when action is required. The producer does not need permanent confirmation that all rates are complete.

The full breakdown can contain the deeper financial cross-checks.

---

# 9. Motion, focus and visual tokens

## 9.1 Inspector entrance and exit

### Opening

```text
Time         Spreadsheet                 Inspector

0ms          Final sheet width           opacity 0,   x +8px
60ms         Unchanged                   opacity .5,  x +4px
140ms        Unchanged                   opacity .9,  x +1px
220ms        Unchanged                   opacity 1,   x  0px
```

### Closing

```text
Time         Spreadsheet                 Inspector

0ms          Current width               opacity 1,   x 0px
80ms         Current width               opacity .5,  x +4px
220ms        Restored width              Unmounted
```

Use:

```text
Duration       220ms
Easing         cubic-bezier(0.32, 0.72, 0, 1)
Transform      translateX(8px -> 0)
Opacity        0 -> 1
```

Avoid animating the width of the spreadsheet on every frame. Glide should only need to settle at final geometry.

### Required details

- Opening and closing both respect reduced motion.
- Opening and closing both respect the app's morph opt-out.
- Leaving content becomes inert immediately.
- No keyboard focus inside an `aria-hidden` leaving panel.
- Interrupted transitions should reverse from the current visual position.
- Narrow overlays retain the kit modal morph and focus management.
- Do not apply a dock slide and modal morph simultaneously.
- Restore focus to the toggle when closing from inside the dock.

**Code:** `InspectorPresence.tsx:14–65`; `src/index.css:997–1010`.

The current preference check needs to cover the entrance CSS too, rather than only controlling how long exit remains mounted.

---

## 9.2 Visual hierarchy

Use the existing application tokens. The design should not introduce a new theme.

| Role | Treatment |
|---|---|
| Workspace background | `--ui-panel-bg` |
| Recessed inspector sections | `--ui-card-band` |
| Secondary surfaces | `--ui-card-bg` |
| Separators | `--ui-border` |
| Important values | `--ui-text-strong` |
| Secondary information | `--ui-text-muted` |
| Decorative metadata | `--ui-text-faint` |
| Focus outlines | `--ui-accent-focus` |
| Primary actions | Existing kit primary treatment |
| Toggle selection | Existing kit Seg treatment |
| Calculated cells | Existing Glide calculated role |
| Editable cells | Existing Glide editable role |
| Warnings | Theme-appropriate amber |
| Errors | Theme-appropriate destructive foreground |

### Typography

```text
Section title            15-16px semibold
Dialog title             Existing kit heading
Navigation               12px
Result identifier        12-13px monospace
Function signature       14-16px monospace
Description              12px
Inspector labels         10px muted
Inspector values         11-12px
Money                    Tabular numerals
```

Use monospace for formulas, symbols and syntax. Do not turn every number in the interface into code typography.

### Density

Use the established Inspector grammar:

```text
Panel padding             16px
Section gap               16px
Row gap                    8px
Group gap                  4-6px
Property label column     42px minimum
Control separation         8px
Normal property row       28px minimum
Compact property row      24px minimum
```

The compact checklists are full-width composite controls. They should not be squeezed into the 42px property-label grammar.

Use the existing shared `InspectorSection`, row, group and subgroup primitives.

---

# 10. What I would implement first

## P0 — Correct misleading or incomplete behavior

1. **Selected-line fringe contribution.** Stop showing the entire version's fringe amount beside an unrelated selected line. Distinguish direct and inherited assignments.
2. **Fringe draft row.** Keep instant spreadsheet creation, but require an explicit calculation and rate before persistence.
3. **Currency code creation.** Allow the producer to choose a real code before it becomes immutable.
4. **Formula Book unit entries.** Include the missing `unit` category.
5. **Narrow Inspector empty state.** Open Version when the sheet is blocked and there is no selected line.

## P1 — The major visual redesign

6. **Formula Book browser.** Three desktop regions, compact results, contextual details, keyboard-first search and one primary action.
7. **Library shell.** Consistent left alignment, shared section headers, compact navigation and useful table widths.
8. **Shared row creation and action model.** Temporary rows, explicit creation, Escape cancellation and a single More action instead of permanent red bins.
9. **Markups ledger.** Signed effect, treatment, applies-to scope, basis and gross/net reconciliation.
10. **Globals table.** Editable values first, formulas and results visible together, compact schedule references.

## P2 — Inspector and remaining sections

11. **Compact Inspector header and membership checklists.**
12. **Shared globals presentation and formula editing.**
13. **Groups, Units, General and Overtime section refinements.**
14. **Excluded amount glyphs, spend markers and Cost Report contrast.**
15. **Motion opt-out, focus and inert handling.**

## Required alongside the implementation

- Correct the corresponding Library and Inspector manuals.
- Remove obsolete Help instructions.
- Preserve existing paste transaction, undo, permission and lock semantics.
- Use existing domain read models for every displayed amount.
- Keep the Formula Book and Library using the existing formula registry.
- Keep the creation surfaces using the shared validation model.

---

**My strongest recommendation is to commit to the three different interaction models rather than trying to make every surface a miniature version of every other surface:**

```text
FORMULA BOOK

    Find -> Select -> Understand -> Insert


LIBRARY

    Navigate -> Edit definitions -> Review financial effect


INSPECTOR

    Select a line -> Understand its cost -> Change assignments
    Select Version -> Change inclusion -> See the effect
```

That distinction should drive the design decisions throughout the implementation.
