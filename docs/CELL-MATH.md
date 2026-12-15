Status: canonical behaviour guide for inline cell math (formula, Math adjustment, absolute `==`, inline arithmetic).
# Cell math — inline formulas, adjustments and arithmetic

Reusable behaviour for numeric budget cells (Qty, Rate, Mult) and future numeric/duration grids.

## Entry modes

- **Formula mode (`=` or existing formula Enter/F2):** the whole draft is a formula; `-@line.Rate` stays a negation formula. Stored as a formula field; normal preview and Formula Book.
- **Math adjustment (typing `+ - * /` directly, or an operator inside the normal cell editor):** relative to each target cell’s current value. Draft is `operator + operand`; operand is any valid formula expression including `@line.Property`, globals, functions and parentheses, e.g. `+@line1.Rate`, `/@line2.Qty + 10 - @line33.Rate`. Stays Math mode regardless of `@`/symbols. Amber border; black preview shows result only. Deleting the leading operator falls back to Formula mode; typing an operator in empty Formula draft re-enters Math. The clickable badge toggles Math/Formula. Mult column only enters Math via `=` (not direct operator keys).
- **Absolute math (`==`):** opens from `=` on an empty formula draft and pressing `=` again (or typing `==`); evaluates expression with references and **replaces** the value with the result, storing a number (no formula). Green border; result-only preview.
- **Inline arithmetic in the normal cell editor:** typing a plain numeric expression such as `500.00/2+500` in Qty/Rate/Mult resolves to one value on commit. Applied to every target cell in a multi-cell range selection.

## Semantics

- Math operand and `==` expressions use the budget formula evaluator with live line references (`@line.Qty/.Rate/.Mult/.Total`) and globals.
- Each selected cell evaluates Math relative to its own effective value; `==` evaluates per cell context and replaces.
- Validation before commit: results finite; Rate clamps at £0 (no negative rate); Qty/Mult reject negatives; divide by zero and invalid expressions keep the editor open with the error in the preview box; locked/read-only cells skip.
- Formula cells: numeric replacement (`=number`, inline arithmetic, `==`, Math) clears the stored formula field and stores the numeric result.
- Multi-cell operations commit atomically in one batch/undo entry; Math/numeric replacement flows through the same range-fill path.
- Preview: Formula mode shows formula result/detail; Math and `==` show only the numeric result in the black box. The input shows original-value ghost prefix (Math) + editable operator/expression; non-editable ghosts use the same faded typography.
- Undo/redo broadcasts a local change so affected values ripple; changed numbers flash green when reduced, red when increased; edited direct cells stay calm for single edits, selected range cells flash for range operations.

## Reuse

- `src/lib/relativeExpression.ts` — draft markers (`markRelativeDraft`, `markAbsoluteDraft`), operator parsing, relative operator application.
- `src/components/budget/FormulaField.tsx` — inline editor, mode badge, ghost prefix, preview rendering.
- `src/lib/glideEditor.tsx` — trigger keys, edit-on-type, mode state machine, commit markers.
- `src/components/budget/BudgetGrid.tsx` / `BudgetView.tsx` — budget adapters: reference evaluation, validation/formatting, commits.
- Future duration/time cells: supply matching value reader, formatter, validator and reuse the same mode contract.

## Modes at a glance

| Trigger | Mode | Stores | Preview | Accent |
|---|---|---|---|---|
| `=` | Formula | Formula field | Formula result/details | Blue |
| `+ - * /` direct or inside cell editor | Math adjustment | Numeric value | Result only | Amber |
| `=` then `=` (empty draft) / `==` | Absolute Math | Numeric value | `Replace with …` result only (hidden while empty) | Green |
| `500/2+500` typed in cell | Inline arithmetic | Numeric value | none | — |

- Formula mode: `-@line.Rate` stays a formula. Pure literal math such as `=10` or `=23+32+3209` collapses to a plain number without storing a formula.
- Math mode: ghost original value + editable operator/expression inside the box; operator badge removed in Math mode; deleting the leading operator returns to Formula mode; empty operand shows no error.
- Absolute Math: ghost `old value →` prefix, editable expression, no Book, suggestions only for `@` references, Backspace at position 0 returns to Formula mode, multi-cell replacement supported, Rate clamps at 0.
- Inline arithmetic commits stay on the same cell after Enter and flash the edited cell; `==`/Math/range commits flash the edited cell too while consequential values ripple in an accelerating wave (first step ~60 ms, each next interval 22% shorter, finishing around ~265 ms; each flash fades with a smooth ease-in-out curve over ~640 ms; green reduction, red increase).
- All numeric commits validate atomically; multi-cell selections batch into one undo entry; undo/redo ripples affected values; edited single cells stay calm except explicit math/inline-arithmetic commits.


## Current-cell token (`CELL` / `ME`)

- Inside Math adjustment (`+ − × ÷`) and Absolute Math (`==`) operands, `CELL` or its alias `ME` resolves to that target cell's current effective numeric value (Qty, Rate in major units, Mult, or future duration value). Each selected cell in a multi-selection evaluates with its own value, e.g. `== ROUND(CELL * 1.1)` raises every selected cell by 10%.
- In Formula mode (`=`), `CELL` / `ME` are snapshot-substituted with the cell's current numeric literal at commit: `= ME - @Other.Rate` stores a normal formula using the captured number, so no self-reference cycle is stored. Preview/validation use the current value; standalone `CELL`/`ME` never appear in saved formulas.
- Autocomplete: the suggestion menu in `==` mode opens when typing an identifier prefix or `@` (not on bare numbers/operators), and Formula/Math/Replace editors offer reserved entries `CELL` and `ME` ("This cell — snapshot of …") alongside functions, globals and line references. Pure numeric/operator entry stays calm without the full menu.
