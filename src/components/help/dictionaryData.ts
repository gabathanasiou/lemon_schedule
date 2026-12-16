/**
 * The ONE glossary for the Help & Shortcuts Dictionary tabs. Each help modal
 * shows the groups relevant to its surface (`schedule` in Schedule/Calendar
 * help, `budget` in Budget help, `reports` everywhere) — never copy-paste
 * definitions into a second list.
 *
 * Keep entries film-plain, one short sentence, accurate to the canonical docs
 * (`docs/BUDGETING.md`, `docs/DAY-TYPES-AND-CALENDAR.md`, `AGENTS.md`).
 */

export interface GlossaryTerm {
  term: string;
  def: string;
}

export interface GlossaryGroup {
  title: string;
  terms: GlossaryTerm[];
}

export type GlossaryGroupKey = 'schedule' | 'budget' | 'reports';

export const GLOSSARY: Record<GlossaryGroupKey, GlossaryGroup> = {
  schedule: {
    title: 'Schedule & Calendar',
    terms: [
      { term: 'Stripboard', def: 'The main schedule: scene, note and break ribbons in shooting order, split into days by day breaks' },
      { term: 'Ribbon', def: 'One row on the stripboard: a scene, note, break or day break' },
      { term: 'Boneyard', def: 'The sidebar of unscheduled ribbons waiting to be dragged or quick-scheduled onto a day' },
      { term: 'Day break', def: 'The divider that starts a shooting day and carries its call time and day details' },
      { term: 'Section', def: 'One shooting day\u2019s block of rows between two day breaks' },
      { term: 'Call time', def: 'When a day starts; a ribbon\u2019s call time is that start plus the durations above it' },
      { term: 'Day type', def: 'A day\u2019s status: Work (default), Hold, Travel, Day Off or a custom type' },
      { term: 'Schedule version', def: 'A saved cut of the stripboard order; switch it in the Schedule toolbar' },
      { term: 'Calendar version', def: 'An independent calendar: production window, non-shoot dates and events' },
      { term: 'Scene split', def: 'A cut scene gets a letter suffix (12A, 12B) and lands in the Boneyard' },
      { term: 'Board ID', def: 'An element\u2019s number in its category (e.g. 2. MARY); scenes reference cast by ID' },
      { term: 'Element', def: 'Anything in the breakdown: cast, sets, props, wardrobe, vehicles, SFX\u2026' },
      { term: 'Element Manager', def: 'The Breakdown tab\u2019s Glide-only element grid: trailing add row, Lock column beside Board ID, View lane on the Name of hovered/selected rows, quiet Delete' },
      { term: 'Classic / Glide view', def: 'Crew and Locations\u2019 two views over the same rows, remembered per user and project on this device; Element Manager is Glide-only' },
      { term: 'Manager sidebar', def: 'The shared Roles/Types list and deep search beside Classic and Glide; sidebar search plus All roles/All types are the manager filters' },
      { term: 'Remembered view', def: 'Crew and Locations reopen in the view last used for that project on this device' },
      { term: 'Board ID lock', def: 'Lock column beside Board ID (click the padlock): Auto-ID skips that element\u2019s ID only — the rest of the row stays editable' },
      { term: 'Element view', def: 'The panel behind the View info lane on an active element row (hover/select/focus, or Alt+Enter): properties, links and events' },
      { term: 'Cast details', def: 'Performer and booking fields such as Artiste, Phone and Email; open the built-in Booking details column view in View → Column views or Presets' },
      { term: 'Link', def: 'A stored relationship; only element \u2192 element links propagate into scenes' },
      { term: 'Role Categories', def: 'Element categories attached to a whole crew role, applying to everyone in it' },
      { term: 'Location name', def: 'The production name of a location; blank uses a suggestion from the place or address, and a changed address clears the old pin unless kept' },
      { term: 'Cell dropdown', def: 'One shared inline picker for manager/Glide dropdown cells: click the cell or its chevron lane for the single anchored list; typing, Enter and Escape work — no custom popover' },
    ],
  },
  budget: {
    title: 'Budget & Cost',
    terms: [
      { term: 'Budget version', def: 'A saved cut of the budget lines; Lock stops edits and pins linked quantities' },
      { term: 'Chart', def: 'The budget tree: categories group accounts, accounts hold lines; shared by versions' },
      { term: 'Line', def: 'One cost row: description, qty, unit, rate, Mult, currency, fringes, groups' },
      { term: 'Qty × Rate × Mult', def: 'Quantity × rate × multiplier = base cost, rolled into account and category totals' },
      { term: 'Mult (X)', def: 'Header label for the multiplier applied to Qty × Rate; accepts /2 = 0.5× and *2 = 2×' },
      { term: 'Currency', def: 'Line currency for Rate and Total; band, category and grand totals convert to the base currency' },
      { term: 'ATL / BTL / Post', def: 'Budget groups: above the line, below the line and post-production; breakdown shows share of grand total' },
      { term: 'Fringe', def: 'A cost added on top of a line: percent, fixed per unit or flat' },
      { term: 'Per-unit fringe basis', def: 'Optional time unit a fixed-per-unit fringe converts Qty × Mult into once; unset keeps the legacy per-line-unit count' },
      { term: 'Fixed fee', def: 'New Flat/Allow deal charged once before fringes; Qty and Mult stay 1; switching an existing line previews before/after' },
      { term: 'Unit conversion', def: 'Explicit linked-line conversion using quantity × source hours ÷ target hours; missing, zero or incompatible units explain and never fall back to 1:1' },
      { term: 'Version exclusions', def: 'Per-version inclusion for built-in sections and custom groups; any exclusion wins, excluded lines stay visible muted with reasons and recorded-spend flags' },
      { term: 'Inspector', def: 'Optional collapsible sheet-side panel for Groups and Fringes: version inclusion vs selected-line membership, subtotal and net effect, shared Library edits' },
      { term: 'Markup', def: 'A signed adjustment after category totals: markup, discount, charge or credit; scope can match custom groups on included lines' },
      { term: 'Estimated incentive', def: 'A Credit marked as estimated: shown below gross, never deducted from Cost Report budget/variance or posted as an expense' },
      { term: 'Gross / Net estimate', def: 'Gross = included costs + ordinary adjustments; Net = gross + signed estimated incentives; actual spend compares with gross' },
      { term: 'Linked line', def: 'A line whose quantity comes live from the schedule; editing Qty pins or updates the pin' },
      { term: 'Schedule link', def: 'A line quantity that follows the schedule live; @ on a Qty cell picks one; a number edit pins it' },
      { term: 'Pin', def: 'Holds a number on a linked line until you unpin it; Lock pins every linked quantity' },
      { term: 'Lock', def: 'Locks a budget version: stops edits and pins linked quantities; formulas still recalculate live' },
      { term: 'Calculated cell', def: 'A computed grid cell (quiet blue-grey surface, ƒ header cue); read-only and never fills' },
      { term: 'Action lane', def: 'The info glyph inside an item or description cell; clicking it (or Alt+Enter) opens that row\u2019s editor' },
      { term: 'Alt+Enter', def: 'Opens the selected cell\u2019s details from the keyboard; Enter or Space opens a heading or locked cell\u2019s details' },
      { term: 'Hover mode', def: 'Grid hover highlight: cell (default, pointer\u2019s cell), row (opt-in) or none \u2014 off never blocks clicks or focus' },
      { term: 'Allocation', def: 'Where an expense posts: a budget line, an account (account only) or Unallocated' },
      { term: 'Unallocated', def: 'An expense with no valid account; rolls into the Cost Report Unallocated row' },
      { term: 'Rate review', def: 'Lines with a zero, formula-zero or invalid rate; an explicit zero override is exempt' },
      { term: 'Actual', def: 'Money spent: actual or paid expenses up to the as-of date' },
      { term: 'As of', def: 'Cost Report cutoff date: Actual includes expenses on or before it; EFC, variance and % used use it' },
      { term: 'Period', def: 'Narrows the displayed Actual only; EFC, variance and % used stay as of the as-of date' },
      { term: 'Committed', def: 'Committed expenses without a PO plus open PO remainders' },
      { term: 'ETC', def: 'Estimate to Complete \u2014 max(0, budget \u2212 actual \u2212 committed) or a manual override' },
      { term: 'EFC', def: 'Estimate at Completion \u2014 Actual (as of) + Committed + ETC' },
      { term: 'Variance', def: 'Budget (+ approved overage) minus EFC; positive = under, negative = over, zero = On budget' },
      { term: 'On budget', def: 'Variance of exactly zero — shown in the grid, summary badge, footer and legend' },
      { term: '% Used', def: '(Actual + Committed) \u00f7 budget (+ approved overage)' },
      { term: 'Summary breakdown', def: 'Show breakdown: scope, export notes, group/cost totals and definitions under the summary bar' },
      { term: 'Category rail', def: 'Left navigator; auto-collapses to icons when narrow; Hide/Show overrides auto until reload' },
      { term: 'Narrow sheet', def: 'Every budget column stays visible; scroll sideways instead of hiding columns' },
      { term: 'Scope line', def: 'Trailing CSV row stating the report’s as-of date and applied period; EFC, variance and % used stay as of' },
      { term: 'Formula', def: 'An expression on Qty, Rate, Mult or a global: = plus numbers, names, @Line.Property, + \u2212 * /, ROUND/MIN/MAX/ABS/CLAMP/CEIL and HOURS/CONVERT unit references' },
      { term: 'Global', def: 'A named value for formulas; Library \u2192 Globals edits Project values inline as a number or =formula; clearing restores the number' },
      { term: 'Formula book', def: 'Searchable list (book button or F1) of System, Project, This line and Functions with live values' },
      { term: 'System global', def: 'A read-only value from the active schedule and calendar; missing dates count as 0 (e.g. SHOOT_DAYS)' },
      { term: 'Project global', def: 'Your own named value or formula in Library \u2192 Globals, shared by every budget version' },
      { term: 'Starter globals', def: 'Optional producer assumptions (people per day, meals, allowance, overtime multiplier) added from Library \u2192 Globals after choosing entries and values' },
      { term: 'LINK_QTY', def: 'This line\u2019s live schedule qty in Qty/Rate/Mult formulas; needs a valid schedule source or #REF!' },
      { term: 'Line reference', def: 'A formula\u2019s live link to another line\u2019s Qty, Rate, Mult or Total; =@ defaults to the column property; survives rename' },
      { term: 'Formula colours', def: 'Hover Σ or edit a formula: each @line.Property and its target cells share one colour; unresolved refs stay uncoloured' },
      { term: 'Σ tooltip', def: 'Hovering Σ shows the formula with readable line names, never stored line ids' },
      { term: 'Mult shorthand', def: 'In Mult: /2 = 0.5× (1/n) and *2 = 2×; a zero divisor is rejected' },
      { term: 'Incomplete', def: 'Summary/report warning when formula errors exclude lines from totals; CSV appends a Notice line' },
      { term: '#REF!', def: 'Formula error: unknown name, missing line, bad .Property or LINK_QTY without a valid source' },
      { term: '#CYCLE!', def: 'Formula error: lines or globals refer back to each other in a loop' },
      { term: '#DIV/0!', def: 'Formula error: division by zero; make the divisor non-zero' },
      { term: '#VALUE!', def: 'Formula error: bad syntax, wrong function arguments, or negative Qty/Mult' },
      { term: 'Schedule review', def: 'The manual, reviewed sync of schedule quantities; nothing syncs automatically' },
      { term: 'Overtime profile', def: 'Pay terms for crew or cast: paid day, guarantee, start stage, tiers, rounding and breaks' },
      { term: 'Pay agreement', def: 'An overtime profile and optional personal rate for a department or person; defaults for future reports' },
      { term: 'Pay snapshot', def: 'Profiles, rates and sources captured on a Daily Report; later edits never rewrite it' },
      { term: 'Day exception', def: 'A profile, rate or duplicate-job choice applied to one assignment on one report day only' },
      { term: 'OT memo', def: 'Opt-in Cost Report memo: confirmed snapshots and draft estimates shown separately, never in totals' },
    ],
  },
  reports: {
    title: 'Reports & App',
    terms: [
      { term: 'Breakdown', def: 'The Sheet / Glide grid of every scene and its elements' },
      { term: 'Report design', def: 'A saved report layout built in Design → Reports Designer' },
      { term: 'Call sheet', def: 'The printable day sheet; the Call Sheet editor is the Reports Designer' },
      { term: 'Confirmed revision', def: 'A frozen Daily Report revision: actuals, terms, results and pay rows; changes need a correction' },
      { term: 'Correction draft', def: 'A new draft revision opened from a confirmed report with a reason; prior confirmed stays official' },
      { term: 'Reported day', def: 'A captured Daily Report revision printed through reported collections; defaults to latest confirmed' },
      { term: 'Reported scope', def: 'Selection of reported days for printing: exact report/revision, saved selection or date range' },
      { term: 'Summary token', def: 'Encoded Sum / Count expression over reported rows; insert from the Summary picker in text, free-table cells and collection-table footers' },
      { term: 'DOOD', def: 'Day Out of Days \u2014 the grid of which days each element works' },
      { term: 'Violation', def: 'A Rules-tab rule broken on a day or scene; the red flag shows details' },
      { term: 'Edit mode', def: 'The Schedule toolbar toggle that makes ribbon fields editable' },
      { term: 'Presence', def: 'Live cursors, outlines and rings from collaborators; held items can\u2019t be grabbed' },
      { term: 'Column view', def: 'Personal per-grid columns, order, freeze and presets saved on this device only — never project data' },
      { term: 'Copy table', def: 'Copies current visible/collapsed/focused rows with visible columns, headers, raw numbers and scope labels (Element Manager copy skips Lock and Delete lanes)' },
      { term: 'Copy all data columns', def: 'Copies the same rows with every data column, including personally hidden and width-hidden ones' },
      { term: 'Quoted TSV', def: 'Clipboard text that quotes fields containing tabs, newlines or quotes so multiline cells round-trip' },
      { term: 'Personal preset', def: 'A saved column layout stored on this device only; a name matching a built-in gets a “(personal)” suffix' },
      { term: 'Remove empty scenes', def: 'Breakdown More-menu action (formerly Clean Empty) that confirms, then deletes scenes with no breakdown data in any field or custom category (one undo)' },
      { term: 'All columns', def: 'Built-in live Breakdown view: every available scene and category field, new customs included' },
      { term: 'Essential preset', def: 'Built-in Breakdown view: every fixed scene column (Scene #, Pages, Script Day, I/E, Set, Location, D/N, Description, Cast, Notes)' },
      { term: 'Cast preset', def: 'Built-in Breakdown view: scene context plus the Cast column once' },
      { term: 'Art Department preset', def: 'Built-in Breakdown view: scene context plus art props, greenery and art department elements' },
      { term: 'Wardrobe preset', def: 'Built-in Breakdown view: scene context plus wardrobe and makeup elements' },
      { term: 'Locations preset', def: 'Built-in Breakdown view: scene context plus the scene Location column' },
      { term: 'Wrap descriptions', def: 'View-menu toggle that wraps long Description cells and grows row heights on this device' },
      { term: 'Column options', def: 'Column-header right-click menu: Sort, Hide column, Manage columns… and Show all columns; personal view state that works for viewers' },
      { term: 'Row marker vs Scene number', def: 'The left gutter number is the sheet row; Scene # is the plain editable stored scene number used in titles and copy — double-click it to open the Scene Sheet' },
      { term: 'Contextual delete', def: 'Delete selected scenes from the toolbar Delete or the row/scene menu (touch: row marker); a column-only selection cannot delete rows; one undo' },
      { term: 'More menu', def: 'Breakdown menu: Copy table, Import / Export, Sort by scene number and Remove empty scenes…' },
      { term: 'Undo step', def: 'Bulk actions (paste, fill, schedule review, copy-from-day) apply as one undo' },
    ],
  },
};
