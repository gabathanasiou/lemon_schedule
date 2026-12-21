# Violet — Composer, Mentions, Formula and Recovery

Status: RM-520, RM-522, RM-523 delivered (Batch 3) and RM-521 release verification complete. Read with [`docs/VIOLET.md`](VIOLET.md); implementation lives in `src/components/violet/VioletComposer.tsx`, `VioletMentionMenu.tsx`, `useVioletMentions.ts` and `src/lib/violet/mentions/`.

## Composer surface

- Mention mode uses the shared kit **`RichTextEditor` Token extension** (the same chips as Reports Designer) for selected mentions and linked `.` attribute chips: chips carry labels, category colors and linked style; plain text is extracted from the stored `{{key}}` HTML (`richTokens.ts`) for validation and submission.
- The autocomplete remains the **grouped kit inline `SearchMenu`** (`VioletMentionMenu.tsx`): category groups and custom category icons, balanced per-group results/counts, ARIA combobox `aria-controls`/`aria-activedescendant` sync, first-row highlight on open, one-way Escape close before the modal, pointer/keyboard selection and IME suppression. No separate `@` or `fx` buttons — inline typing is the only entry path.
- Formula mode auto-switches from the token editor to the plain formula input when `isFormulaComposerText` recognizes an explicit `=`/`evaluate`/`calculate` command or standalone `@line.Property` expression — never prose containing a reference or `?` questions.
- Literal payloads (note/announcement/day-location commands after their delimiter) suppress mention/field menus and bypass formula rewriting, so `@` text in a note is preserved verbatim.
- Composer layout: the editor and Send button share the same row height (`violet-composer-row > button { align-self: stretch }`), the editor keeps the chat-input padding/line height, and collection list views use flex-weighted left-aligned columns so labels and values line up consistently across rows.

## Mentions (`src/lib/violet/mentions/`)

- `catalog.ts` builds the canonical headless catalog. Duplicate scene numbers use scene ids; duplicate crew names, role labels, location names and budget labels use ids; element tokens are category-qualified (`@element:<category>:<value>`) including custom categories; field tokens stay `@field:<scope>.<key>`.
- `editing.ts` owns pure mention range/insertion/deletion helpers: `activeMentionAt` (emails/pasted words ignored, sentence punctuation trimmed, explicit `namespace:` allows spaces), atomic Backspace/Delete/arrow editing, `.` field completion with whitespace-before-dot collapse, trailing-space insertion (never before `.`), and `validateMentionBindings`:
  - bound tokens revalidate against the live project/scope and token targets (`tokenTargetError`) — renumbered days/scenes, renamed/ambiguous crew/roles/locations/budget targets and removed targets are rejected with a choose-again message;
  - pasted/typed unbound syntactic tokens (`@scene:1`, `@element:drones:1`, `@crew:Cam`) are resolved against live project state and added to the validated bindings instead of executed raw;
  - `.field` suffixes must be approved for the bound kind/category (`approvedFieldKey` + `fieldPhraseForToken`) and disclosed; unknown fields are rejected.
- Field chips use `fieldChipKey(base, fieldKey)` (`FIELD_CHIP_SEP`); `richTokens.ts` translates the linked chip pair to flat `.fieldKey` text for validation/session reads; `tokenRelationship` keeps the attribute chip visually linked to its subject. `which scenes`/`which days` and day-scoped `which props`/`which crew`/`which cast`/`which <custom category>` follow-ups resolve against the current subject.
- Bare category reads (`props`, `Drones`, custom labels) answer with summary collection cards carrying the category/custom icon; reply cards use the same icon token.
- `search.ts` supports balanced round-robin search with per-group caps and full group counts via `searchMentionsWithCounts`.

## Formula mode (`mentions/formulaAdapter.ts`)

- Reuses the ONE `formulaBook.ts`, `formulaLinePicker.ts`, `formulaRefEditing.ts` and canonical serializer; no second evaluator and no arbitrary report-token execution.
- Completion stages: book/line query (`@...`) → `.Property` (`Qty/Rate/Mult/Total`) after a picked/typed/canonical `@lineId` or unique friendly label; `baseOwnersFor` includes canonical `@<lineId>` bases; duplicate line labels are disambiguated with their ids.
- Units: only time units with positive hours are eligible; inside `HOURS()`/`CONVERT()` unit arguments the picked unit inserts bare (closing `HOURS(...)` when needed); outside unit arguments it inserts `HOURS(Unit)` (`formulaUnitInsertText`; Budget's refactored `FormulaField` keeps its own `formulaFieldEditor` unit helper).
- `serializeFormulaComposerText` resolves typed/picked refs, rejects stale bindings (line ids missing from the active version), rejects deleted canonical `@lineId.Property` refs after serialization, and `budgetQuery.resolveFriendlyLineRefs` refuses canonical/id-shaped names instead of falling back to a same-named description. `reconcileFormulaBindings` drops bindings/pending base on manual edits.
- Formula issues/stale-line accounting and global/alias routing: project globals win over Help/financial aliases for single-token questions; `What is LINK_QTY?` stays Help; approved financial aliases (`gross total`, `bottom line`, `net`, etc.) route to budget totals; `plus`/`minus`/`times`/`divided by`/`over` word operators work in standalone/project formulas without treating prose as arithmetic.

## Recovery and follow-ups (RM-520)

- `interpret.ts`: natural date/time aliases (`the day after tomorrow`, `day before yesterday`, `next/last/this <weekday>`, `noon`, `midnight`, `12 in the evening`/`12 at night` = midnight, half/quarter past/to with meridians, boundary-safe 12 handling); near-miss workflow recovery (unsupported what-ifs, missing destinations, bare/plural scene-list moves, ambiguous break durations) never broadens write authorization; strict `and/also/what about` continuation validation rejects compound writes and weather; `not sure` is not an exclusion.
- `readFollowups.ts`: pure `continueReadQuery`, `continueDaySubject`, `lastReadDateRef`, strict date-subject check and role/department match; structured reads replace legacy `lastQuery`, and calculations, previews/confirmations, drafts, simulations, navigation and help clear read context.
- `executeAggregates.ts` `most` supports scene filters/exclusions; duplicate scene ids refuse rather than guess (`executeRecords.ts`, `bindings.ts`); day `date`/`pages` attributes round-trip from `.` field chips (`@day:2.dayDate`, `@day:2.dayTotalPages`).

## Verification

- Unit: `src/lib/__tests__/violetRecovery.test.ts`, `violetMentionsComposer.test.ts`, `violetMentionFormula.test.ts`, `violetMentions.test.ts` cover aliases/meridian edges, global/alias precedence, strict continuations, day-scoped follow-ups, duplicate-safe catalog tokens, pasted/stale/field-suffix validation, balanced search, literal payloads, canonical line completion, unit wrapping, stale/deleted refs and rich chip key round-trips.
- Full unit suite, `npm run lint`, `npm run test:smart` (playwright preview on `PLAYWRIGHT_PORT=3488`, never touching 3001) and manual browser checks on dev port 3489 (token-chip `@` flow with grouped custom-icon SearchMenu, keyboard + pointer selection, `.` linked attribute chip, submit clears/refocuses editor, formula auto-switch, day-field follow-up, list column alignment).
