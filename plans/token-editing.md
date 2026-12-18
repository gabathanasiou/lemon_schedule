# Token editing · Astra plan · RM-433

## What exists and what to reuse

Kit `TokenExtension.tsx` supplies selectable TipTap atoms. `RichTextEditor.tsx` inserts
`@` choices and appends `.` attributes as separate atoms. Retain `{{key}}` storage,
`replaceToken`, selection-driven affix controls and `tokenText.ts` round trips.
Lemon's `reports/RichTextEditor.tsx` owns labels and lookup paths. `CustomTable.tsx`
uses that same editor plus its own empty-cell `=` picker and cell-reference navigation.

Budget `FormulaField.tsx` currently paints a mirror over plain text. Colour runs exist
only for serializable drafts. They cannot determine navigation while an expression is
incomplete. Coordinate with RM-469; do not fork the migration or move Glide to TipTap.

## Interaction

```
Normal       [Camera rental · Qty]│ * 2
Shift+Left   ⟦Camera rental · Qty⟧ * 2
Enter        [Camera rental · ⟦Qty⟧] * 2
                              Qty ✓
                              Rate
                              Mult
                              Total
```

- Proposed shortcut: Shift+Left from after, Shift+Right from before, then Enter on
  exactly one selected reference. No F2 requirement. Keep bare Enter in ordinary
  text and grid commit intact. Tapping an already selected part opens its picker.
- At rest arrows cross a compound reference in one step. Inside, Left/Right choose
  a part, Up/Down browse, typing filters, Enter applies, Escape restores the original
  path and caret. `.` extends any compatible path. Keep normal word/line shortcuts.
- Example: `[Camera · Operator · Call time]`. Changing Camera revalidates the tail.
  If Operator is unavailable, highlight it and ask for a replacement before commit.
  Never bind by a label alone. Indicate missing references with text and an outline.
- Backspace after `[George · Phone]` leaves `[George]`; another removes George.
  Same for `[Camera rental · Qty]`: retain line ID, open property choices. A bare
  line is an incomplete draft. Never write it or preview the previous Qty as current.
  Escape restores the last valid expression. Delete before a chain mirrors peeling;
  explicit whole selection replaces/deletes the selection. One undo per action.
- Automatically resolve unambiguous formula names on delimiter, explicit acceptance
  or valid commit. Preserve operators and real whitespace. Skip conversion during
  composition or partial typing. In prose require a trigger; ordinary names stay text.
- Keep coloured rich pills. Use low-contrast rectangular fills, 2–4px radii and
  a distinct selected outline in formulas. Mirror and native input must have identical
  text metrics, line breaks and scroll. No animation, fake spaces or focusable chip icons.
- Whitespace: compare `A[token]B`, `A [token]B`, `A[token] B`, and adjacent chips.
  If spacing alone is ambiguous, trial a faint centred dot over an actual adjacent
  space only at the active boundary. Keep its width, clipboard and accessible text
  unchanged; no marks in previews, saved HTML or print. Never show a dot for CSS padding.

## Implementation order and risk

1. Low risk: visually separate native caret and painted chip (478). Verify linked
   attributes in both Reports Designer surfaces. Keep inactive line wrapping stable.
2. Medium: share commands and path metadata (stable key, segments, eligible next
   choices, validity). Derive paths via the owner's lookup/binding APIs. Keep separate
   position adapters: ProseMirror document positions and input UTF-16 ranges.
3. Higher risk: formula selection, composition, history, paste and mobile deletion.
   Keep confirmed reference ranges alive while surrounding operators are incomplete.
   Handle `beforeinput` and keyboard through one edit path; prevent duplicate deletion.
   Reuse the kit suggestion surface. Announce active part, choice and invalid tail.
4. Verify pure boundary/identity rules, repeated labels, pasted references, mixed
   ranges, undo/redo, emoji before tokens, RTL, wrapped lines and cancellable drafts.
   Exercise report text, free cells, Budget and the RM-469 generic fixture in WebKit
   and Chromium. On touch check selection handles and keyboard dismissal.
