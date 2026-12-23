# Wiki / how-to knowledge base — content model and authoring rules

Status: **read this before adding or editing wiki articles or glossary terms.**
Canonical contract for the user-facing how-to layer (RM-541 content, RM-542
Violet wiring). Content lives in `src/lib/wiki/`; the shared glossary stays in
`src/components/help/dictionaryData.ts`; copy rules for Help rows live in
`docs/HELP-MODALS.md` and apply here too.

## What the wiki is

Three separate layers, one source of truth each:

| Layer | Job | Home |
| --- | --- | --- |
| **Wiki / How-to** | Task recipes: answer first, then short steps, ≤2 gotchas | `src/lib/wiki/` |
| **Help modals** | Per-tab control and shortcut reference | `src/components/help/` |
| **Dictionary** | Every term defined once; wiki articles reference terms, never redefine them | `src/components/help/dictionaryData.ts` |

Wiki content is live in **Violet's knowledge path** (`src/lib/violet/knowledge.ts`):
how-to and definition questions answer from the one index with the article's
answer, collapsible **Steps** and **Watch out** sections, Source, an
**Open <destination>** button and up to two related-question chips; ambiguous
matches ask “Do you mean…?” with clickable choices. Glossary/Help/Formula
answers stay `title: body`; Source shows inline (never collapsible). Page
keywords are part of the match: every entry carries `pageTerms` for its owned
page (`budget`/`cost`, `schedule`, `calendar`, `production`, `breakdown`,
`design`, `rules`, `reports`) so “budget …” and “print the budget” questions
prefer that page's entries. Live Help search (header Search Help, File → Help
Search Help, MCP `search_help`) now includes wiki entries grouped as
`Wiki › <Area>`; selecting one opens Violet on that article's question. In-modal
Help search stays scoped to its modal's cards/dictionary (wiki excluded);
Help modals and a wiki browser are still unwired.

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
| `src/lib/helpSearch.ts` | ONE search index + structured `rankHelp` scorer (ranking, confidence, ambiguity); wiki entries are `kind: 'wiki'` |
| `src/lib/violet/knowledge.ts` | Violet's knowledge decision, answer shaping and pending-choice matching |
| `src/lib/__tests__/violetKnowledge.test.ts` | Rephrasing table, ambiguity/choices, unknown and read-only checks |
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
`tab` = area title, `source: Wiki › <Area>`, body = full article text,
`summary` = one-line answer, `aliases`/`terms` = high-weight phrases, `pageTerms`
= owned-page keywords, `wikiId` for answer shaping). `searchHelp` defaults to
`ALL_HELP_KINDS` (help + dictionary + formula + wiki; App-only glossary groups
still excluded). `scopeModal` (in-modal search) excludes wiki. Header Search
Help and File → Help Search Help show wiki hits as `Wiki › <Area>` with the
one-line answer; selecting one opens Violet seeded with the article's question.

`rankHelp(query, options)` is the ONE structured scorer: title/aliases/terms
weigh high, the short summary/body weighs low, and long wiki steps are never
matched (so a gotcha can't outrank a title). It returns `hits`, `confident` and
`ambiguous` from the same match — no separate confidence regex. Normalisation
handles filler words, plurals, simple stemming and UK/US (`colour` → `color`).
Definition questions prefer an exact glossary term; wiki ambiguity offers only
wiki articles.

Violet (`src/lib/violet/knowledge.ts` + `session.ts`):
- `resolveKnowledgeQuery` uses `ALL_HELP_KINDS` and decides `answer | clarify | unknown`.
- Wiki answers are `answer`, collapsible `sections` (`Steps`, `Watch out`),
  `source: Wiki › <Area>`, an `Open <Place>` action button and up to two related
  wiki article chips (`examples`); glossary/Help/Formula answers keep
  `title: body` (no Destination line), and a glossary term also links to the
  how-to articles that name it. Source renders as an always-visible inline line.
  Actions live on the latest reply only.
- Clarify replies reuse existing pending choices: click a choice, type its label
  or a keyword (`pdf`, `schedule`), or an ordinal (`1`/`first`); “Not these — let
  me rephrase” clears the question; a new question cancels it.
- Unmatched question/imperative/bare-topic input reaches the same lookup from
  `interpret.ts` (generic fallback); the confidence gate decides, not phrasing.
  Bare crew-role words without a project role and general-knowledge questions
  stay unavailable. Knowledge answers are read-only and never dispatch.

Still to wire later (RM-542 remainder):

- Help modals / a wiki browser: render `WikiArticleView` or relevant articles
  inside each tab's modal; widen `HelpOpenTarget['modal']`, `helpModalForTab`
  and `openHelpHit` (`App.tsx`/`HelpSearch.tsx`), and register new modals in
  Modals Studio + smart-test rules.
- Optionally show the new glossary groups (currently `modal: 'App'`) in a
  dedicated Help surface; Violet's knowledge path already searches them.

## Keeping Help, wiki and Violet aligned

Run this check whenever a user-visible feature, control, shortcut, label, route or term changes — docs are not done until these agree with the shipped app:

1. **Help rows** (`src/components/help/*Help.tsx`): update the owning tab's rows so control names, shortcuts and actions match the current UI. Move a row's section tab if the surface moved.
2. **Glossary** (`src/components/help/dictionaryData.ts`): add a term only when it is new, or update its one-line definition when the meaning changes. Never redefine it elsewhere.
3. **Wiki articles** (`src/lib/wiki/articles/`): update `answer`/`steps`/`gotchas`/`destination`/`sources` where the flow changed; add `aliases` for the words users will now try; rename, split or retire an article when a feature moves or disappears. Never leave stale menu directions.
4. **Violet discoverability**: when a change adds a user-facing action, term or phrasing, check action templates/prompts, starter or fallback suggestions, how-to synonym matching and definition chips so the new capability is reachable without a long prompt.
5. **Verify**: run `src/lib/wiki/__tests__/wiki.test.ts`, `glossary.test.ts`, `helpSearch`/`violetKnowledge` tests and `npm run lint`.

Do not copy Help or glossary prose into Violet — point all three layers at the same source. If the wiki article says a control exists, the Help row and the shipped UI must say the same thing.

## Verification

- `npx vitest run src/lib/wiki/__tests__/wiki.test.ts src/lib/wiki/__tests__/glossary.test.ts` — content, terms, index.
- `npx vitest run src/lib/__tests__/violetKnowledge.test.ts` — rephrasing table,
  ambiguity choices, typed/ordinal fragments, unknown + read-only checks.
- `npx vitest run src/lib/__tests__/violet.test.ts` — shared Help index and
  existing Violet behaviour.
- `npm run lint` — types, doc budget, roadmap hygiene, e2e lint.
