# Wiki / how-to knowledge base — content model and authoring rules

Status: **read this before adding or editing wiki articles or glossary terms.**
Canonical contract for the user-facing how-to layer (RM-541). Content lives in
`src/lib/wiki/`; the shared glossary stays in
`src/components/help/dictionaryData.ts`; copy rules for Help rows live in
`docs/HELP-MODALS.md` and apply here too.

## What the wiki is

Three separate layers, one source of truth each:

| Layer | Job | Home |
| --- | --- | --- |
| **Wiki / How-to** | Task recipes: answer first, then short steps, ≤2 gotchas | `src/lib/wiki/` |
| **Help modals** | Per-tab control and shortcut reference | `src/components/help/` |
| **Dictionary** | Every term defined once; wiki articles reference terms, never redefine them | `src/components/help/dictionaryData.ts` |

The wiki is **content only** today: no wiki screen, no change to the live Help
search, Help modals, MCP `search_help` or Violet answers. It is built so those
surfaces can consume it later without copying text.

## Files

| Path | Role |
| --- | --- |
| `src/lib/wiki/types.ts` | `WikiArticle`, `WikiAreaId`, `WikiSection`, `WikiDestination` |
| `src/lib/wiki/areas.ts` | `WIKI_AREAS` — area ids and titles, reading order |
| `src/lib/wiki/articles/*.ts` | One pure-data module per area (exports a `WikiArticle[]`) |
| `src/lib/wiki/registry.ts` | `WIKI_ARTICLES`, `getWikiArticle`, `wikiArticlesByArea`, card/body/keyword helpers |
| `src/lib/wiki/validate.ts` | Rule checker used by the unit test |
| `src/lib/wiki/render.tsx` | `WikiArticleView` — renders an article with `HelpCard`/`HelpRow` |
| `src/lib/wiki/__tests__/wiki.test.ts` | Uniqueness, copy/term/source rules, index opt-in tests |
| `src/lib/wiki/__tests__/glossary.test.ts` | Unique term names, no trailing full stops, new-group length cap |
| `src/lib/helpSearch.ts` | ONE search index; wiki entries are `kind: 'wiki'` and returned only when asked |
| `src/components/help/dictionaryData.ts` | ONE glossary (`schedule`, `budget`, `reports`, `production`, `breakdown`, `design`, `collab`) |

## Article model

Each article is data, rendered through the existing help primitives — never
hand-build a second card/row design and never author a parallel Markdown copy.

- `id` — kebab-case, unique across the wiki
- `area` — one of `WIKI_AREAS`
- `title` — the user's question, sentence case, ≤70 chars, ends in `?`
- `aliases` — 0–6 short search phrasings (≤40 chars each; e.g. `multiplayer` for collaborating)
- `answer` — one sentence, ≤140 chars, no trailing full stop
- `steps` — 1–6 bullets, each ≤120 chars, no trailing full stop (prefer 3–5)
- `sections` — optional control cards, ≤2 sections and ≤6 rows total (section title and row label ≤24 chars, row text ≤120 chars)
- `gotchas` — optional warnings, ≤2, each ≤120 chars
- `terms` — 1–4 glossary term strings (matched case-insensitively); they must exist in `GLOSSARY`
- `destination` — optional app place `{ tab, sub?, mode? }` (`tab` must pass `isAppTabId`)
- `sources` — 1–3 existing repo-relative docs/code paths proving the facts

Total body target is ≤~120 words (word count of answer + steps + section row text + gotchas; hard cap 160, titles/labels excluded). The unit test enforces the mechanical limits, glossary membership and source-path existence; `glossary.test.ts` enforces unique term names, no trailing full stops and ≤110 chars for the new groups.

## Writing rules

Carry over `docs/HELP-MODALS.md` §Copy rules and the Astra UX-audit principle
(one comparison and a consequence, no repetition):

- **One job per article.** Title it the way a user asks; answer it in the first
  sentence. Split compound tasks instead of chaining clauses.
- **Short and plain.** Sentence case, active voice, direct. No "Note that…",
  "You can…", no restating obvious UI (click, drag, scroll), no paragraphs.
- **No shortcut reference dumps.** Shortcuts and control listings belong in the
  tab's Help modal; the wiki is task recipes and new-user concepts.
- **Terms are links, not definitions.** Define every term once in
  `dictionaryData.ts` (one short sentence, ≤~110 chars, acronyms start with
  the expansion, no trailing full stop) and list it in `terms`. Never write a
  second glossary or copy a definition into an article.
- **Astra examples:** "How do I start collaborating?" (`aliases: multiplayer,
  real-time collaboration`), "What is a colour rule?", "How do I set custom
  colours for strips?".
- **Verify against the current code/docs** — not the README alone. List the
  canonical files in `sources`.
- **Exclude in-flux or unshipped roadmap work** (e.g. RM-531–539 workspace
  moves, unreachable save-folder UI, licensing, unshipped PO/cashflow work).
  If a surface is moving, describe the capability without pinning a menu
  position.

## Adding or changing an article

1. Find the area module under `src/lib/wiki/articles/` and add/update the
   `WikiArticle` object (keep the exported const name).
2. Check `terms` against `GLOSSARY`; add missing terms to
   `dictionaryData.ts` first (new group keys also need a `DICTIONARY_MODALS`
   entry in `helpSearch.ts`).
3. Point `sources` at the docs/code that prove the behaviour.
4. Run `npx vitest run src/lib/wiki/__tests__/wiki.test.ts` and `npm run lint`.

New area: add its id/title to `areas.ts`, create its article module, wire it
in `registry.ts` and extend the area floor in the test.

## Search index and future wiring

`buildHelpIndex()` includes wiki entries as `kind: 'wiki'` (`modal: 'Wiki'`,
`tab` = area title, `source: Wiki › <Area>`, body = answer + steps + sections +
gotchas, `keywords` = title + aliases + terms — aliases and terms are scored, so
`multiplayer` reaches the collaboration article). `searchHelp` defaults to
`['help', 'dictionary', 'formula']`; pass `{ kinds: ['wiki'] }` to search the
wiki. `helpEntryVisibleInModal` always excludes wiki entries.

The glossary's four new groups (`production`, `breakdown`, `design`, `collab`)
are indexed as dictionary entries under `modal: 'App'` and excluded from the
default `searchHelp` result set until an App Help surface exists (an explicit
`kinds: ['dictionary']` request still returns them). `helpEntryVisibleInModal`
also keeps them out of the Schedule/Calendar/Budget Dictionary tabs.

This means today's header Search Help, in-modal search, File → Help fallback,
MCP `search_help` and Violet's help path are unchanged. When wiring later:

- Optionally include `'wiki'` in the relevant `searchHelp` call or add a
  dedicated wiki browser using `WIKI_AREAS` + `WikiArticleView`.
- New Help modals that render wiki sections should use `HelpCard`/`HelpRow`
  (or `WikiArticleView`), and widen `HelpOpenTarget['modal']`,
  `helpModalForTab` and `openHelpHit` in `src/App.tsx`/`HelpSearch.tsx`.
- Violet's fallback confidence (`isConfidentHelpHit`) and reply shape are
  calibrated for short rows; re-check `src/lib/__tests__/violet.test.ts` when
  enabling wiki hits there.

## Verification

- `npx vitest run src/lib/wiki/__tests__/wiki.test.ts` — content rules + index.
- `npx vitest run src/lib/__tests__/violet.test.ts` — shared Help index and
  Violet fallback still behave.
- `npm run lint` — types, doc budget, roadmap hygiene, e2e lint.
- No e2e/UI tests are needed while the wiki is content-only; add them when a
  wiki browser or Help wiring ships.
