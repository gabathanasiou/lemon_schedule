# UI kit playground redesign · Astra plan · RM-483

**Goal:** find a component by name or behaviour, try it in isolation, then inspect
variants or reproduce a bug without hunting through a long page. Preserve the
existing playground as a real, accessible regression catalogue.

**Start gate:** only after Big Goal Flow Work has fully finished, including queued
work, verification and release activity. Use a fresh Goal Flow session and a new
branch/worktree from current `ui-kit` main. Never reuse another worker's checkout.
This plan covers the playground and its tests. No kit release, consumer pin, vendor
changes or public component API changes are required.

## Current evidence

Source review, not a visual baseline. `playground/src/main.tsx` registers 14 showroom
sections and separate full-page demos. `shell/chrome.tsx` filters group and section
titles. Searching for a particular example inside a large section is the hard part.
The review counted 137 direct `page.goto('/')` calls. Recount on the post-goal base:
the suite is growing, and absolute counts are not acceptance criteria.

## Proposed browser

```
UI Kit      [ Find component or example…   ⌘K ]      Light / Dark   Accent
───────────────────────────────────────────────────────────────────────────
Foundations       Editors / Rich text / Linked attributes       Copy link
Controls          Preview   Variants   Behaviour   API
Menus & pickers   ─────────────────────────────────────────────────────────
Overlays          [Desktop ▾]  [Reset]
Editors
  Rich text           Call [Day 1 · Date] at [Day 1 · Call time]
  Formulas
Data grid         ─────────────────────────────────────────────────────────
App chrome        Options     Editable ☑     Placeholder [Type here…]
Diagnostics
All components    Related     Free cells   ·   Attribute picker
```

- `/` opens a useful live preview. No introductory banner or wall of examples.
  Left rail lists families and components. Search names, aliases, examples and
  behaviours: “backspace”, “nested”, “clock”, “relative maths” and “edge clamp”.
  Show the parent path with matches. Keyboard selection, clear, Escape and focus
  return must work; never intercept shortcuts inside the demo editor.
- Stable, copyable `#/components/<component>/<example>` links. Browser history
  restores the example. Preserve legacy anchors, standalone pages, query strings
  and reloads. Unknown links offer search and a route back. No redirect loops.
- One live example, restrained controls near it, Reset for that example only.
  Keep global mode/accent and current coarse controls. Width presets constrain the
  preview only; do not imply that a narrow desktop simulates a touch device.
  On mobile use a menu for navigation and put controls below the example.
- Show Variants, Behaviour and API only where meaningful. Use actual types or
  maintained references. Avoid empty tabs, duplicate descriptions and invented props.
  Keep diagnostics, size drift, edge cases and touch audit one click away.
- Give Glide a full-width workspace with entry points for canvas cells, editing,
  selection and data APIs. Rich text, linked tokens and formulas get searchable
  demos using the existing components. Do not implement pending product features.

## One example registry, two presentations

1. **Baseline first.** Read kit `AGENTS.md`, design docs, `playground/src/main.tsx`,
   `shell/chrome.tsx`, `sections/`, `playground.css`, specs, Playwright config and
   smart-test mappings. Record base SHA, available post-goal examples, route inventory,
   test titles/projects/skips, known failures and desktop/WebKit-iPad captures.
2. **Extract incrementally.** Extend the section registry with stable example IDs,
   title, aliases, group, description and render function. Extract small components
   from large sections only as needed. Preserve intentional shared-state demos as
   one example. Keep theme providers, portals and fonts at their current scope.
3. **Preserve the catalogue first.** `/#regression` (“All components”) renders the
   same examples in their original order and layout with deterministic defaults.
   Keep existing test IDs, roles, accessible names, fixture data and geometry.
   Preserve scroll targets such as `/#glide` and `/#search`, and special routes
   including `/#breakdown`, `/#touch`, native cells and standalone single cells.
   Render only the active presentation; hidden duplicate demos cause selector,
   popup, shortcut and canvas-measurement failures.
4. **Move tests safely.** Introduce one catalogue entry helper for specs relying
   on the old root. Audit every root navigation individually, including reloads
   and setup scripts. Preserve tests of actual default navigation on `/`.
   Run the catalogue suite before replacing the landing page. Keep meaningful
   geometry assertions; fix fixture layout before changing coordinates.
5. **Build the browser.** Reuse kit navigation, SearchMenu, Seg, ThemeScope,
   buttons and field primitives. Keep route parsing and example indexing pure.
   Mount only the chosen example; lazy-load heavy demos where justified. Verify
   canvas measurement after resizing and opening navigation, portal clipping,
   focus restoration, theme propagation and clean disposal of listeners.
6. **Review and close.** Capture the same cases again. Review dense and empty
   states, long labels, touch, narrow widths, 200% zoom and both themes. Check
   the browser against a polished kit sibling. Fix findings and recapture.

## Acceptance and handoff

- Existing test behaviour remains covered. Compare before/after test inventories
  by title and project. No deleted assertions, new skips, weaker selectors,
  inflated timeouts or test-only copies of controls to force green.
- Exercise deep link → refresh → Back, keyboard search → example → Reset,
  a real dropdown, modal, linked token and Glide edit in the new shell. Extend
  existing specs for silent regressions; update smart-test selection and respect
  kit test caps. Keep the complete catalogue reachable for manual comparison.
- Run kit lint, unit tests and full playground suite on desktop and WebKit/iPad.
  Baseline failures against the exact post-goal base; report retries and unresolved
  failures separately. No release or merge without authorization.
- Return final branch, commits, screenshot paths, routes, test parity and blockers.
  Update the playground guide and close Lemon RM-483 only after verification,
  keeping this Astra plan linked in the archive.
