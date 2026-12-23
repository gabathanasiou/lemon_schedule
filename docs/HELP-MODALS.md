# Help & Shortcuts modals — anatomy, layout and copy rules

When a control, shortcut, label or definition changes, check the matching wiki article and Violet example/alias alongside this modal — checklist in `docs/WIKI.md` §Keeping Help, wiki and Violet aligned.

Status: **read this before adding or editing any Help & Shortcuts modal or its
copy.** This is the canonical decision record for help menus (agreed 2026-12-14)
and applies to Schedule, Calendar and Budget help today; any tab that gets a `?`
follows the same rules. Implementation lives in `src/components/help/`. The
task-oriented wiki layer (`src/lib/wiki/`, `docs/WIKI.md`) reuses these copy and
glossary rules; its articles reference this one glossary.

## The decision in one line

**Each tab has its OWN help modal, opened by its toolbar `?`. Inside that modal,
a Seg tab bar switches between the help's own sections; every section is a card;
every row uses one aligned key + description grid; every description is short
enough to read at a glance; every modal has a scoped Dictionary tab.**

Do not merge tabs into one cross-tab help modal, and do not duplicate a tab's
help content into another tab's modal.

## Files

| Path | Role |
| --- | --- |
| `src/components/help/HelpShell.tsx` | ONE shared recipe: `HelpModalShell` (title "Help & Shortcuts", footer, scroll reset, key legend), `HelpCard`, `HelpRow`, `HelpKbd`, `HelpTabBar`, `HelpGeneralCard`, `HelpButton` |
| `src/components/HelpModal.tsx` | Schedule's own modal: tabs Editing · Moving · Scheduling · Tools · Dictionary |
| `src/components/budget/BudgetHelpModal.tsx` | Budget's own modal: tabs Sheet · Cost & Expenses · Library · Dictionary |
| `src/components/calendar/CalendarHelpModal.tsx` | Calendar's own modal: tabs Strips · Events · Dictionary |
| `src/components/help/ScheduleHelp.tsx` etc. | Per-tab content modules (cards + rows only — no modal chrome) |
| `src/components/help/dictionaryData.ts` | ONE glossary, grouped `schedule` / `budget` / `reports`; `DictionaryHelp.tsx` renders the groups a modal asks for |
| `src/components/help/HelpSearch.tsx` | Shared Help search UI: header `SearchMenu`, in-modal field/results, target highlight hook and File → Help fallback modal (`HelpSearchModal`) |
| `src/lib/helpSearch.ts` | ONE index over Help rows, Dictionary and Formula Book; ranking, modal scope and tab weighting |
| `HelpButton` (in `HelpShell.tsx`) | The `?` button (`title`/`aria-label` "Help & Shortcuts"); placed in the tab's toolbar |

Modals Studio registers each help modal as its own surface (`help` in
`surfaces/appChrome.ts`, `budget-help` in `surfaces/budget.ts`, `calendar-help`
in `surfaces/calendar.ts`) with a real fixture in `fixtures/*.tsx`.

## Adding help to a new tab

1. Create `src/components/XHelpModal.tsx` using `HelpModalShell` + `HelpTabBar`;
   keep the tab state local, reset to the first tab each time `open` becomes
   true, and pass `scrollKey={tab}` so switching tabs scrolls back to the top.
2. Put the copy in `src/components/help/XHelp.tsx` as one exported component per
   section tab, made only of `HelpCard` / `HelpRow` / `HelpKbd`.
   First tab starts with `<HelpGeneralCard />`; never repeat app-wide shortcuts
   in other cards.
3. Add a `HelpButton` to the tab's toolbar (`anchor="toolbar:x:help"`), state
   `showHelp`, and render the modal.
4. Render `<DictionaryHelp groups={[...]} />` for the Dictionary tab. Reuse the
   existing `schedule` / `budget` / `reports` groups; add new terms to
   `dictionaryData.ts` instead of writing a second glossary.
5. Register the modal in `src/lab/modals/surfaces/*.ts` + its fixture.
6. Run `npm run lint` (the Modals Studio completeness test fails if a
   `<Modal>`-rendering file is unregistered) and check desktop + iPad sizing.
7. Search coverage: `HelpModalShell` consumes the shared search field; wire
   `useHelpModalSearch` + `HelpSearchField`/`HelpSearchResults` like the three
   existing modals and list the modal in `src/lib/helpSearch.ts`.

## Search across Help (RM-415)

- **One index:** `src/lib/helpSearch.ts` (`buildHelpIndex`, `searchHelp`) walks the same `HelpCard`/`HelpRow` elements the modals render, plus `GLOSSARY` and `buildFormulaBook`. Never copy Help copy into a search-only list. `helpModalForTab` maps `schedule`/`calendar`/`budget`/`reports` for current-tab weighting; `scopeModal` restricts to one modal's sections and its visible Dictionary groups (formula entries stay in the separate Formula Book browser).
- **In-modal search:** `HelpModalShell` hosts one shared `HelpSearchField` at the top of Schedule, Calendar and Budget Help (`help/HelpSearch.tsx`). Results replace the tab body while the query is non-empty; selecting a result switches to its owning section tab, clears the field, scrolls the matching `HelpRow` into view and briefly marks it (`data-help-highlighted`). Clearing the field restores the selected tab (the tab stays selected). Changing tabs clears the search.
- **Header search:** `HelpHeaderSearch` is a Help trigger next to File that mounts kit `SearchMenu mode="inline"` only while active (avoiding a hidden duplicate `[data-search-input]` in the DOM; results grouped `Modal Help › tab`; combobox/listbox keyboard semantics). It queries the shared ranked index with current-tab weighting; selecting a result routes to the owning tab, opens that tab's Help modal on the result's tab and highlights the row. Formula Book results open `FormulaBookModal` as a reference (query preloaded). When the measured header cannot fit the trigger, full tab labels and trailing cluster — or on coarse pointers/phone — the inline trigger hides and **File → Help → Search Help…** opens `HelpSearchModal` using the same field/results.
- **MCP:** read-only `search_help` (`tools/mcp/tools.mjs`) → `searchHelp` bridge/client method (`src/lib/debugBridge.ts`, `src/lib/agentBridgeClient.ts`) → the same index. Requires bridge consent, works without a project or opened modal, returns the existing card/action/term text, shortcut, source and destination; query required, optional `tab` weights, `limit` 1–10 (default 5). No DOM scraping, no project writes.
- **Highlight markup:** `HelpRow` carries `data-help-row`/`data-help-title`/`data-help-body`; `HelpModalShell` sets `data-help-modal` on the scroll container. `useHelpModalSearch` + `useHelpHighlight` own target consumption and the 2.2s highlight cleanup.

## Modal anatomy

- **Title**: every help modal is titled **"Help & Shortcuts"**. Each `?` button
  opens *its tab's* modal — never a global help switcher.
- **Section tabs**: kit `Seg variant="track" stretch tablist` in a bar pinned
  above the scrolling content (`HelpTabBar`). One section group is visible at a
  time. Keep 3–5 short labels (≤ ~12 characters; Schedule uses 5:
  Editing / Moving / Scheduling / Tools / Dictionary). The bar resets to the
  first tab on open and resets scroll on switch.
- **Cards**: every section is a `HelpCard` — rounded surface
  (`bg-[var(--ui-card-bg)]`, `border-[color:var(--ui-border)]`, `rounded-lg`),
  an uppercase micro-title header, and rows separated by a single bottom border.
  Never render a bare heading + table without a card.
- **Rows**: every row is a `HelpRow` — a CSS grid with a **fixed key column**
  (`140px` fine pointers / `168px` coarse) and a flexible description column,
  top-aligned, same width in every card and every tab. Keys are `HelpKbd` pills
  or plain labels; never hand-build a two-column table, never let the key
  column size to content. Key text: strong, medium weight; description: muted.
  Text size `text-xs` / `leading-5` fine; `text-sm` / `leading-6` on coarse.
- **Legend**: the `⌘` / `⌥` / `⇧` legend is rendered once by `HelpModalShell` at
  the bottom of the scroll area — never repeat it per card.
- **Dictionary**: a normal tab inside the modal, rendered as one card per
  glossary group with term + definition rows (same `HelpRow` grid). It is
  scoped: Schedule/Calendar help shows `schedule` + `reports`; Budget help
  shows `budget` + `reports`. Intro paragraphs are not needed.

## Copy rules for help descriptions

Write for fast scanning: the user should understand a row in under two seconds.

- **One idea per row.** Split composite behaviours into separate rows instead of
  chaining clauses or parentheses (e.g. `Right-click START OF` and
  `Right-click End of Day` are two rows).
- **Short.** Aim for ≤ ~90 characters per description and ≤ ~20 characters in
  the key column. If it needs more, move the explanation to the Dictionary or
  cut it.
- **Plain, active, direct.** Describe what you do and what happens:
  "Cut to the buffer (sends to the Boneyard)", not "This action will cut the
  currently selected ribbons and place them into the clipboard buffer".
- **No paragraphs, no nested parentheses, no repetition.** No "Note that…",
  no "You can…", no restating the obvious UI (click to select, drag to move,
  scroll to scroll).
- **Consistent form.** Sentence case (not Title Case in descriptions), no
  trailing full stop, slash with spaces for alternatives (`Enter / Space`),
  em dash for consequences (`— prints black`), straight quotes for UI labels.
  Icons/keys go in `HelpKbd`; names of buttons/menus stay plain text.
- **Jargon belongs in the Dictionary.** If a term needs a definition (EFC, ETC,
  DOOD, Board ID, fringe, linked line…), define it once in
  `dictionaryData.ts` and use it plainly in help rows.
- **Keep it current.** When a shortcut, control or interaction changes, update
  its card in the same change; when a new term appears, add it to the glossary.

### Good vs bad

| Bad | Good |
| --- | --- |
| "On the START OF header: open the Day Manager for that day (the first break also offers Set Production Dates). On the End of Day footer: open the Day Manager for the day above" | Two rows: `Right-click START OF` → "Open that day's Day Manager (first break also: Set Production Dates)"; `Right-click End of Day` → "Open the Day Manager above" |
| "This will commit the current value of the cell and then navigate to the same field in the next ribbon" | `⇧ + ⏎` → "Commit, go to the same field in the next ribbon" |
| "Estimate to Complete — cost still expected on a line. Automatic: max(0, budget − actual − committed); or a manual override (clear it to go back to automatic)" | Dictionary `ETC` → "Estimate to Complete — max(0, budget − actual − committed) or a manual override" |

### Dictionary entries

- Term column: the short name/acronym (`ETC`, `EFC`, `Board ID`, `Schedule version`).
- Definition: one short sentence (≤ ~110 characters), film-plain, no second
  paragraph; acronyms start with the expansion (`Estimate at Completion — …`).
- Keep all terms in `help/dictionaryData.ts`; each modal asks for the groups it
  needs (`schedule` / `budget` / `reports`). The wiki additions live in the
  `production`, `breakdown`, `design` and `collab` groups (modal `App`, not yet
  shown in the existing Dictionary tabs).
- Keep glossary terms in step with the UI labels — e.g. `Classic / Glide view`,
  `Manager sidebar` and `Remembered view` cover the Crew/Locations workspaces
  (Element Manager is Glide-only); `Remove empty scenes` (formerly `Clean
  Empty`), `Quoted TSV`, `Personal preset` and `Scope line` name the
  Breakdown/Cost behaviours added in R4.

## Verification checklist

1. `npm run lint` (types, doc budget, Modals Studio completeness, e2e hygiene).
2. Open the modal from its `?` button: correct tabs, first tab active on each
   open, scroll resets on tab switch, Close/Esc work.
3. Check card separation, key/description alignment, and that every description
   is a short single line or two-line phrase.
4. Check the Dictionary tab shows only relevant groups and every term is clear.
5. Check iPad/coarse sizing (tabs fit or adapt to the Seg value menu).
