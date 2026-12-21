# Breakdowns & scene descriptions

**Status:** guidance for agents and developers authoring scene breakdowns — read this before writing scene elements, descriptions or cast tags over the bridge. Part of the developer/agent API guidance (see [API.md](API.md)); it is also in the MCP `get_schema` conventions, so agents inherit it automatically.

Guidance distilled from standard 1st-AD practice (see sources below) — it is
also in the MCP `get_schema` conventions, so agents inherit it automatically.

- **Break down for the schedule, not the story.** The director asks what a
  scene *means*, the producer what it *costs*; the AD asks what it costs in
  **time, people and logistics**. A 1-page two-hander is 20 minutes; a half-page
  with a stunt, rain, four extras and a 90-minute move can eat a morning.
- **Tag every element in every scene it appears.** Cast (speaking) · background/
  extras (+rough count) · stunts · practical SFX · VFX · props · vehicles ·
  animals (+wrangler) · wardrobe · hair/makeup · special equipment · notes
  (permits, minors, night, weather). Repetition is the point — it is how the
  stripboard and Day Out of Days know a car is needed on days 3, 7 and 11.
- **Catch what the script implies, not just what it names.** "He grabs his keys
  and leaves" = prop + vehicle + location. "The bar erupts in cheers" = count
  the background now. "EXT. ROOFTOP - NIGHT" hides a night exterior, height
  safety, a lighting package and a turnaround problem.
- **Page counts in eighths, never eyeballed** (2⅜ pages, not "about two and a
  half"); a day is planned in pages.
- **Element fields hold comma-separated, simple atomic names.** `props`,
  `wardrobe`, `makeup`, `sfx`, `vfx`, `sound`, `music`, `vehicles`, `stunts`,
  `backgroundActors`, `animalsAndWranglers`, `weapons`, `greenery`, `artDept`,
  `set` (single value) and custom categories are lists — write `STATUE`, not
  `STATUE (blood-caked)`, and never semicolons. `description`, `notes` and
  `location` are free text.
- **Name elements with the exact word(s) the script uses, same form.** The
  screenplay highlighter (`elementOccurrences`, `src/lib/scriptTagging.ts`)
  matches an element name as a **whole word** in action/dialogue — cast instead
  matches the **character cue**. So `SCREAMS` ≠ `SCREAM` (won't match), and
  `BLOOD-CAKED STATUE` / `INTIMATE VIOLENCE` / `LADY ON PHONE` won't highlight
  unless that exact phrase appears. Prefer a single scripted word (`STATUE`,
  `WEEPING`, `BLOOD`) over an editorial label; a cast member's name should equal
  the cue (`CAROL`). Flags with no scripted noun (a stunt, an implied effect)
  are still valid but never highlight.
- **Writing a scene element field AUTO-REGISTERS new names in the Element
  Manager** — the bridge mirrors the UI's `addNewElement` (non-cast branch) in
  `applyActionsToBridge`, so `{applied, elementsRegistered}` comes back and the
  value is a first-class element. Agents do **not** send `ADD_ELEMENT` by hand
  for these.
- **Cast is the exception.** `scene.cast` holds comma-separated numeric cast **Board IDs** referencing `project.castMembers`; cast is never auto-created by scene writes. Load the `create-cast-members` skill for the full recipe: resolve existing names case-insensitively and reuse their exact stored id; allocate new ids **after the highest existing numeric Board ID** (`07` and `7` collide; `1,3,07` → `8`); add each missing member once with named `ADD_ELEMENT` `{category:"cast", element:{id, name}}` (upserts by exact ID only — never by name; blank-name/`ADD_CAST_MEMBER` is the UI naming-modal path and appends even duplicates); merge the id list in order and `UPDATE_SCENE` once. Untag one scene with `UPDATE_SCENE`, never `DELETE_CAST_MEMBER` (which strips the id everywhere).
- **Scene description (the one-liner):** ONE concise present-tense action line —
  what happens and who, in order, specific (never "the scene continues"), no
  quoted dialogue. Flag the schedule-critical facts. Never invent elements or
  cast; flag uncertainty instead of guessing.
- **Element color code** (common Movie Magic set, *not* a fixed standard;
  wardrobe/makeup/VFX/set-dressing vary per show): red cast · yellow silent
  extras · green atmosphere · orange stunts · blue practical SFX · purple props ·
  pink vehicles/animals · brown sound.

Sources: Wikipedia *Script breakdown* (Honthaner, *The Complete Film Production
Handbook*; Cleve, *Film Production Management*); AD PrePro, *How to Break Down a
Script: A 1st AD's Method*; Tools for Film, *Script to Schedule* (DGA/PGA-aligned);
Wikipedia *One liner schedule*.
