---
name: manage-roadmap
description: Add, triage, close, or archive items in docs/ROADMAP.md and docs/ROADMAP-ARCHIVE.md. Use when asked to "add a roadmap item", "close/archive roadmap N", "update the roadmap", or when a feature finishes and its roadmap entry must be retired. Enforces open-items-only, stable unique ids, and one-line archive rows so the two files stop drifting.
---

# Managing the Roadmap

Two files, one job each:

- `docs/ROADMAP.md` — the **live backlog**: open (`[ ]`) / in-progress (`[~]`) items only.
- `docs/ROADMAP-ARCHIVE.md` — the **completed index**: one grep-able line per done item.

The full "Done:" narrative is stored in **neither** file — it lives in git history
(the commit that flipped `[ ]`→`[x]`). `scripts/check-doc-budget.mjs` enforces the
contract from `npm run lint`, so drift fails the build instead of compounding.

## Queries — never read the files end-to-end

`ROADMAP.md` is ~90KB; the heading list is ~1KB. Every common question is one grep:

```bash
grep '^## ' docs/ROADMAP.md                               # what's next: every item, status + parked/big flags
grep '^## ' docs/ROADMAP.md | grep -i <topic>             # what's next related to a topic
grep '^## ' docs/ROADMAP.md | grep -iE 'parked|needs'     # parked / needs-decision items only
grep -n '^## <id>\.' docs/ROADMAP.md                      # one item: locate it, then read only that line range
grep -in '<term>' docs/ROADMAP.md docs/ROADMAP-ARCHIVE.md # triage dedupe: both files in one call
```

Flags live inside the heading parentheses (`(FUTURE, parked)`, `(big)`,
`(NEEDS CONVERSATION FIRST)`) — the heading grep surfaces them. Read only the
matched line range, never either file end-to-end.

### Answering "what's next" / "quick wins"

Parked is an answer, not a candidate. Never surface a parked item as work in a
recommendation — not even as a "one-liner if you say yes" aside. Drop every
heading carrying `parked` (and any body saying "parked knowingly / parked by
owner"), then rank what remains by effort vs user-visible value. Surface a
parked item ONLY when the user names its feature or asks what is parked; then
give the item and its stated unpark trigger. Items flagged
`NEEDS CONVERSATION FIRST` / `awaiting user detail` are decisions to raise, not
workable wins — offer them as "needs your call", never as sized work.

## Invariants (MUST NOT)

1. **Never leave a completed (`[x]`) item in `docs/ROADMAP.md`.** Writing `[x]` means
   you retire it in the same change (Close-out below).
2. **Never renumber an item.** Ids are referenced from docs, commits and other items.
   One id = one item, forever.
3. **Never duplicate an id** in the archive. New item → next free number.
4. **Never keep the same narrative in both files.** On close the live section is
   deleted; the archive keeps one line.
5. **Never delete knowledge.** Before retiring, make sure the canonical
   `AGENTS.md` / `docs/*.md` section (or the archive row's pointers) holds what a
   future agent needs — the narrative is only a git-history backup.

## Adding an item (triage gate — all feature asks funnel here)

1. **Dedupe search, in order**: **eyeball the full heading list first** —
   `grep '^## ' docs/ROADMAP.md`, all titles at once (~1KB); this catches
   near-duplicates worded differently than the ask. Then: live
   `docs/ROADMAP.md` → `docs/ROADMAP-ARCHIVE.md` → `AGENTS.md` + `docs/*.md` →
   `git log --oneline --grep=<term>` → source code.
2. **Outcome**: matches **open** → run that item, don't add; **in-progress** → never
   implement in parallel; **done** → answer with the pointer, no new work; **overlaps
   several** → merge into ONE item; **nothing** → new item.
3. **Id**: `max(existing ids across ROADMAP ∪ ARCHIVE) + 1`. Never reuse a retired id.
4. **Relations**: add a `Relations:` line (`depends on` / `merges` / `supersedes` /
   `blocked by`) when the item touches another.
5. **Shape**: request → approach/files → verify steps → relations. Terse, executable.

## Commit references

Every roadmap-related commit subject ends with its item id in parentheses:
`feat(calendar): preserve call times during swaps (RM-421)`. Multiple items:
`(RM-421, RM-408)`. Use `RM-<id>`, never `#<id>` (GitHub reads that as an
issue/PR reference). Every commit implementing part of the item carries the id,
not only the close-out commit. Standalone maintenance needs no reference.

## Close-out (when an item ships — all steps in ONE commit)

1. Flip `[ ]`→`[x]` in `docs/ROADMAP.md`.
2. Add ONE row to `docs/ROADMAP-ARCHIVE.md`:
   `| <id> | <short title> | <knowledge / code pointers> |`
   Pointers = the canonical doc section (`AGENTS.md §X` / `docs/*.md`) + key `src/`
   path(s) + the e2e spec. **Verify each cited path exists before committing.**
3. Delete the full item section from `docs/ROADMAP.md` (git preserves the narrative;
   the archive row is the fast pointer).
4. `npm run lint` — the roadmap check must pass.
5. Commit with the item reference in the subject: `... (RM-<id>)`.

## Recovering a retired narrative

`git log --grep="RM-<id>"` (the implementing commits + close-out), or
`git log -S "<unique phrase>"`, or `git log --all -- docs/ROADMAP.md`.

## Verification (deterministic)

`npm run lint` (→ `scripts/check-doc-budget.mjs`) **fails** when:

- `docs/ROADMAP.md` still contains any `[x]` item, or
- `docs/ROADMAP-ARCHIVE.md` has duplicate ids.

It also warns when a `docs/*.md` manual is oversized or lacks a read-first/Status line.
