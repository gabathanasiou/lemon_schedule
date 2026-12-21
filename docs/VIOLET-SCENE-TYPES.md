# Violet — Scene Types from the Colors Tab

Status: RM-527 delivered. Read with [`docs/VIOLET.md`](VIOLET.md); implementation lives in `src/lib/violet/sceneTypes.ts`, `src/lib/sceneTypeOptions.ts` and the scene-filter paths in `src/lib/violet/`.

## Source of truth

- The Colors tab (Design → Colors → **Scene Strip Colors**) owns the two scene-type axes: `project.colorPalette.intExtOptions` (INT, EXT, INT/EXT, plus custom columns) and `project.colorPalette.dayNightOptions` (DAY, NIGHT, MORNING, EVENING, plus custom rows).
- `src/lib/sceneTypeOptions.ts` holds the pure option defaults/getters shared by the Colors tab and Violet (no React dependency in the Violet engine).
- `sceneTypeCatalog(project)` reads the live palette options first, then also includes any values still present on scenes or on color-rule matrix overrides (so a removed/renamed palette option never hides a scene that still carries the old value).
- Matching is case-, spacing- and punctuation-insensitive; `interior`/`exterior` resolve to the live `INT`/`EXT` equivalents, and multi-word/slash values such as `INT/EXT` or `GOLDEN HOUR` match naturally.

## What Violet understands

- Scene-type filters in reads/counts/aggregates: `which STOCK scenes?`, `which DUSK scenes?`, `which STOCK DUSK scenes?`, `which scenes are golden hour?`, `which INT/EXT scenes?`, `which DUSK scenes on Day 1?`, `which DUSK scenes have no location?`, `how many DUSK scenes?`, `total pages across DUSK scenes`.
- Built-in short forms still work (`interior`, `exterior`, `int`, `ext`, `day`, `night`, `morning`, `evening`) and follow the palette's current spelling when comparing scenes.
- `what scene types are there?` / `show scene types` / `list scene types` lists both axes from the Colors tab with how many scenes currently use each value (collection card: Kind / Type / Scenes).
- Scene record attributes: `scene N type`, `scene N int/ext` (also `I/E`), `scene N day/night` (also `D/N`) and the approved mention fields `@scene:N.intExt` / `@scene:N.dayNight`; `.` field completion offers Int/Ext and Day/Night alongside the existing scene fields.
- Date phrases remain dates: `next Monday` is not a scene type. Unknown type words never silently zero-filter — they fall through to honest unsupported/Help recovery.
- All reads stay read-only; filters accept only palette/scene values and never mutate scenes or the palette.

## Invariants (MUST NOT)

1. Never hardcode a second scene-type list for Violet — read the same palette option getters as the Colors tab.
2. Never treat an unknown or ambiguous word before `scenes` as a silent type filter; only resolved palette/scene values become a filter.
3. Never mutate palette options or scene values from a Violet read; tag/color edits stay in the Colors tab or guarded workflows.
4. Preserve the existing built-in reply wording for `interior`/`exterior` and date/question routing.

## Verification

- Unit: `src/lib/__tests__/violetSceneTypes.test.ts` covers catalog construction (palette, scene values, color-rule matrix), aliases and normalization, custom and built-in list/count/aggregate filters, day/location filters, scene type listing counts, scene I/E + D/N attributes and `.` field completion, plus zero dispatches.
- Full unit suite and `npm run lint`; smart/full Playwright according to the change class (no UI change, read-only engine).
