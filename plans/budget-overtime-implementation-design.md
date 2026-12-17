# Budget overtime — implementation review and design

**Verdict: coherent data flow, misleading financial presentation.** Keep the shared Daily Report manager and assignment calculator. Library defines defaults for future captures; Cost Report reads saved reports. Neither calculates an OT allowance for the budget sheet. Fix the meaning of the numbers before adding controls.

Static source review on `feature/361-wave3-pay`. Paths below are relative to `src/`; B = `components/budget/`, P = `components/production/day/pay/`, L = `lib/budget/`. Repros are source-derived, not observed browser results.

## Ranked findings

1. **High — the prominent number in an OT group is total pay.** `B/ReportPayMemo.tsx:58–72,101–111,166–180`; `L/reportPayMemo.ts:420–422`. Open a group with one $500 day and no overtime. The heading shows $500 in an OT memo; the two row amounts rely on hover titles. A reader can mistake the whole day for extra cost or add OT twice. Lead with **OT pay**, label **Total pay incl. OT** everywhere, and use group.otCents for the headline. Preserve the known-only subtotal rule.
2. **High — displayed thresholds can be wrong for the assignment.** `B/BudgetLibrarySections.tsx:288–289,321–328`; `L/assignmentPay.ts:137–170`. Set Crew guarantee to 12h; leave tiers at 10h ×1.5 and 12h ×2. At 11h the summary still implies time-and-a-half; actual OT is zero. The first payable excess is at ×2. Show guarantee, distinguish configured bands from effective onset, flag fully skipped bands. Derive the explanation from the calculator.
3. **High — hourly agreements are shown with a fictitious guarantee.** `P/ProfileEditor.tsx:167–177`, `P/AssignmentTermsSummary.tsx:58,96–107`, `L/assignmentPay.ts:113–122,137–143,187–189`. Leave guarantee blank, price 4h at $20/h under Crew. “Use paid day” and effective Guarantee 10h suggest $200; calculation pays $80. Flat also shows irrelevant terms. Use “By rate basis” and render the actual rule for that unit, including unknown basis.
4. **High — changing a personal rate currency can save an invented exchange rate.** `P/AgreementRateFields.tsx:58–76,113–142`, `P/AgreementEditor.tsx:101–109`, `lib/dailyReportCapturePay.ts:32–55`. On an existing USD rate, select EUR without a matching linked EUR rate, then leave. The old-currency equality branch is unreachable after the early return; FX defaults to 1 and is committed. A later Start can freeze parity. Stage currency + FX together until valid, offer a sourced rate or require explicit parity. Don't retroactively change old agreements. `P/AgreementLinkedRate.tsx:49` and `P/AssignmentTermsSummary.tsx:137`: FX 1 alone doesn't mean base; compare codes.
5. **High, conditional on damaged input — displayed defaults can differ from captured ones.** `B/BudgetLibrarySections.tsx:288,323–325`, `B/BudgetLibraryView.tsx:1405–1411`, `lib/payProfiles.ts:200–233`, `lib/dailyReportCapturePay.ts:32–36`, `P/PayProfilesModal.tsx:67–69,149–150`. Supply settings with valid custom hours but a dangling person profile ID. Library reads raw profiles; capture silently substitutes starters and drops agreements. A malformed tiers array can also break rendering. Empty profiles + New cannot satisfy both required defaults. Distinguish absent from invalid on both entry points and capture; retain original data, explain and require repair before pricing. Normal guarded writes reject this fixture.
6. **High — a date-scoped total looks filtered by the sheet.** `B/BudgetView.tsx:261–264,1447–1454`, `B/CostReportView.tsx:16–24`, `L/reportPayMemo.ts:160–166,292–303`. Filter Cost to Camera. Sound and other-version assignments still contribute. Keep all reports in the date window, but say “All categories · Sheet filters don’t apply” before any total. A different version changes attribution, not eligibility.

**4b. High — changing Budget base leaves personal FX in the old base.** `B/BudgetLibraryView.tsx:1150–1153`, `store/actions/budget.ts:376–404`, `lib/dailyReportCapturePay.ts:28–39,155–159`, `L/reportPayMemo.ts:212–226`. Agree USD 100 at FX 1 in a USD project. Switch to GBP at USD 1.25/GBP, then start a new report. The switch rebases Budget currencies only; newly captured USD 100 now carries FX 1 to GBP, giving £100 instead of £80. Older reports with captured USD base take a different, correctly bridged path. Include future agreements in switch impact; rebase verified rates atomically or require review before switch. Never rewrite old reports.

### Medium

7. **Crew can select a start the plan cannot supply.** `P/ProfileEditor.tsx:17–20,50–52,180–188`, `lib/dailyReportCapturePay.ts:73–81,91–115`, `lib/dailyReportPay.ts:182–198`. Choose Arrival for Crew; only slot Call is captured. Cast Arrival also needs an actual configured chain. Without a reported start, pay becomes unresolved. Explain availability by assignment kind; preserve unknown saved keys and allow reported starts. Never silently substitute day call.
8. **Blur can discard the correction and leave the error on another profile.** `P/ProfileFields.tsx:87–114,130–151`, `P/PayProfilesModal.tsx:132–147`, `P/ProfileEditor.tsx:212–218`. Enter 11h against the Crew 10h first tier, then select Cast. Invalid text resets before feedback; unkeyed editor and index-keyed rows can retain stale errors. Numeric drafts don't register in-flight. Retain invalid input locally, key by profile, clear stale tier state on structural edits, register persistent drafts; guard close/switch with Fix or Discard.
9. **A stale editor can replace unrelated settings.** `P/PayProfilesModal.tsx:72–81`, `store/actions/reportPay.ts:10–13`, `components/production/day/dailyReport/DailyReportPage.tsx:658–671`. Two editors start with A; one updates an agreement, another emits a profile edit from A before receiving it. Replaying those snapshots in order loses the agreement; validation checks shape, not freshness. This is a reducer-level risk, not a reproduced room race. Apply against latest settings with an expected baseline/conflict response for both writers.
10. **Default identity and reach are unclear.** `P/ProfileEditor.tsx:121–139`, `P/ProfileFields.tsx:165–182`, `B/BudgetLibrarySections.tsx:310–327`, `lib/payProfiles.ts:200–216`. Rename Crew “Night team” or give two profiles the same name. Library still says Crew; “Not referenced” ignores implicit inheritance. Keep stable role + display name, warn on ambiguous names and label counts “Explicit agreements”. Retiring leaves existing references active; explain before the action.
11. **Version lock has different meanings at the two doors.** `B/BudgetTab.tsx:57–60,167`, `B/BudgetLibraryView.tsx:1408`, `components/production/day/dailyReport/DailyReportPage.tsx:360,658–671`, `store/actions/reports.ts:202–229`. Lock a version: Library is view-only but a writable draft still edits project defaults; SET_PAY_SETTINGS has no version guard. This is not a viewer bypass. Decide lock scope below; label the cause rather than just disabling fields.
12. **Sample money and precision mislead.** `P/ProfilePreview.tsx:10–11,46–56`, `P/ProfileFields.tsx:38–58`, `B/ReportPayMemo.tsx:17–21`, `L/format.ts:24–28,36–44`. USD project still previews £500. Enter 1.5 min rounding → stored 2; a known $0.40 can display $0 with whole-unit formatting. Use project example currency, integer increments, show normalized h/min and exact cents for payroll.
13. **Hiding the memo doesn't reset drafts.** `B/ReportPayMemo.tsx:199–200,228,292,302`. Show drafts → hide memo → show memo: draft money returns without asking again. Clear nested disclosure on hide and reset both on project switch. This is a presentation safeguard, not an access boundary.
14. **Memo can contradict itself.** `B/ReportPayMemo.tsx:139–147,257–272`, `L/reportPayMemo.ts:463–474,539–572`. Only a confirmation missing frozen rows → omission note plus “No confirmed reports”. Two report IDs on one date can both count despite “per day”. Use “Latest confirmation per report”; distinguish omitted, empty assignments and no reports. Include revision/date and counted, covered, unknown counts.
15. **Narrow layouts lose context.** `B/BudgetLibrarySections.tsx:297–326`, `B/ReportPayMemo.tsx:81–111,210–244`, `P/ProfileList.tsx:31–51`. Six column minima total 542px before gaps/padding; narrow workspace in a wide viewport clips inside overflow-hidden. Phone hides labels, tiers truncate; memo keeps two auto money columns beside a shrinking name. Switch by available width and wrap labelled values. Predicted, not measured.

### Low

16. **Unnecessary work while closed.** `B/CostReportView.tsx:17–24`, `L/reportPayMemo.ts:281–285,390,526–604`. Opening Cost resolves saved drafts and scans prior rows for every key before disclosure. Defer model creation until requested, use a Set for keys, profile before further changes. No loading service is involved.
17. **Legacy instructions conflict.** `docs/BUDGETING.md:80–81,164–165,208,366`, `store/actions/reports.ts:202–205` still suggest an old posting builder or editable policies. Correct alongside Help; distinguish actual invoices from estimates.

## What works and what each number means

**Entry and storage.** `B/BudgetLibraryNav.tsx:9–15,28–77`, `L/librarySections.ts:6–38`: Setup → General / Overtime, one active section, local selection, roving tabs. `B/BudgetInspector.tsx:31` includes the Library destination. `B/BudgetLibraryView.tsx:253,1166–1167,1405–1411`: row opens that ID, Manage starts at Crew. This section is **two CSS-grid buttons**, unlike editable InlineGlideTable definitions. No OT editor in BudgetToolbar.

- `types.ts:727`, `lib/payTypes.ts:1–42`, `lib/payProfiles.ts:12–39`: project defaults, not version rates. Absent settings → fresh Crew (600 min, 600/720 at 1.5×/2×, Call), Cast (480 min, 480/600, same factors, Arrival); both deduct eligible breaks, 1-minute increment. Opening doesn't persist starters.
- `P/PayProfilesModal.tsx:11–32,84–111`: New copies **some Crew terms** even from Cast, omitting guarantee and rest. Custom retirement/restoration flips a flag; no hard delete. IDs, not names, bind references. No Budget-global formula usage walker is needed. `P/AgreementProfilePicker.tsx:44–58,103–105` retains retired current choices but blocks new ones; `lib/dailyReportPay.ts:60–103` still resolves them. A previously captured active profile stays active in that snapshot.
- `lib/payProfiles.ts:118–146,150–162,200–233`: positive safe integer minutes; nonempty strictly ascending thresholds ≥ day, finite multipliers ≥1 (not necessarily increasing), nonblank stage, unique IDs, active built-ins, valid references. Explicit zero rate is valid; missing price isn't zero. Use these guards before the more permissive calculator. SET_PAY_SETTINGS validates and skips equal writes.

**When money becomes known.** `docs/DAILY-REPORT-PAY.md:7–12,23–27`, `store/actions/reportPay.ts:15–43`: Start copies settings, relevant people/departments, clocks and Budget sources. An old uncaptured draft needs explicit capture against its matching plan. Existing captured drafts do not follow Library changes. Regeneration preserves retained terms; corrections keep their snapshot. Draft-only overrides need matching revision, valid assignment and active captured profile; explicit day rate override uses captured base at FX 1, no line attribution.

- `lib/dailyReportPay.ts:80–118,261–315`, `lib/dailyReportRates.ts:84–125`: profile priority day exception → individual → crew department → kind. Rate priority day → individual → one eligible linked Budget hour/day **rate**, not line total or booking text. Ambiguous jobs require a decision; Covered needs a separate payer for that person. No automatic sixth/seventh-day premium.
- `lib/dailyReportWorked.ts:261–293`: worked = span less eligible deductions. Paid breaks retain gross; unpaid unreported meal blocks pricing; missed meal deducts nothing. Reported start wins. Minimum rest is a turnaround warning, not money (`lib/dailyReportTurnaround.ts:495,630–675`).
- `L/assignmentPay.ts:113–205`: day pays once even under time; day minutes divide the rate for OT. Hour pays regular minutes / 60, floored by explicit guarantee. Flat pays once, never OT. Blank minimum = day for day rate, none for hourly. OT starts **after** the later of guarantee and first threshold. A late first tier doesn't extend the day divisor or add straight-time day pay.
- Round positive excess **up once** before splitting at absolute boundaries. Example: $500/10h, 15-min increment, 12h01 worked → 2h × $50 ×1.5 + 15m × $50 ×2 = **$175 OT**, **$675 including OT**. OT is the entire pay for extra minutes, not just the uplift. Exact fractions; half-up once on combined cents; OT = rounded total less rounded regular.

**Reading Cost.** `B/CostReportToolbar.tsx:104–136` owns period context and Cost export; `B/BudgetView.tsx:1445–1464` mounts the grid + memo only with a report. The toolbar's “Actual” period explanation doesn't describe the memo. No active version → no memo; no independent loading state. Memo is read-only even for editors.

- `lib/dailyReportRevisions.ts:24–52`, `L/reportPayMemo.ts:526–605`: latest confirmed revision per report ID via history; frozen rows only. Current saved drafts, including corrections, separately resolved from capture. Date is baseline/source day, inclusive as-of and from/to, not confirmation date. No history sum, no combined confirmed + estimated figure.
- `L/reportPayMemo.ts:273–336,414–491`: same-version matching links group by line; others by report day. Captured local cents → captured base via captured FX where available → current base via currency table if changed; already-current currency needs no conversion. Table fallback exists for missing FX. Local pay is frozen; converted values and line labels can change. Show that distinction.
- Counted = both amounts known, including zero; issues can overlap counted rows. Covered excluded; unavailable or unconvertible excluded with a reason, local amount retained when possible. Issue count counts **rows**, not messages. Omitted reports are separate from unknown assignments. No usable amount ≠ zero. Preserve these distinctions in both sections.
- `B/ReportPayMemo.tsx:198–245,277–318`: both disclosures initially closed, labelled buttons and expanded states. No memo input to Actual, Committed, ETC, EFC, variance, CSV or app print. Ordinary Daily Report print is time-only; Payroll & OT Review is explicit (`docs/DAILY-PRODUCTION-REPORT.md:34–35`). Screen disclosure is not financial authorization.

**Legacy is still callable, not a second editor.** `types.ts:251,483,622,740–743`, `L/overtime.ts:8–22,148–185,294`, `lib/reportData.ts:975–1020`, `lib/debugBridge.ts:907`: old schedule fields/debug summary compute from legacy policies, day actuals and overrides, including consecutive-day rules. These are not frozen Daily Report rows and can disagree. The re-export of calculateAssignmentPay doesn't connect the engines.

No live policy or Day Manager posting UI found. Unlocked generic SET_PRODUCTION_INFO can still accept `overtime` / `castOvertime`; not immutable storage. Preserve metadata, stamps, existing expenses and historic report reads. `L/starterGlobals.ts:33` OT_MULT is an optional zero-initialized estimating assumption, not linked to profiles. Only actual invoices/payroll belong in Expenses, once. **Never post computed OT.**

## Proposed interaction

Use the existing Library destination, shared modal, assignment summary and Cost disclosure. No new tab, grid, calculator or duplicated settings. Follow `docs/BUDGET-GLIDE-DECISIONS.md:150–195`, `DESIGN-LANGUAGE.md:310–351`, `UI-PRIMITIVES.md:233–250,275–308,375`; kit v0.2.31 (`package.json:40`). Keep the Inspector precedent's compact hierarchy, not another side panel.

### Desktop · Library

```text
Setup          Overtime                                      [Manage profiles…]
 General       Project defaults for future Daily Reports. No costs are posted.
›Overtime
Definitions    Default / name      Day      OT after → rate       Time rules
 …             Crew · Studio       10h      10h → 1.5×            Call · Unpaid breaks  ›
                                   Auto     12h → 2×              Round OT up · 15 min
               Cast                 8h       8h → 1.5×            Arrival · Unpaid breaks ›
                                   Auto     10h → 2×              Round OT up · 1 min
               Guarantee: Auto = paid day for day rates; none for hourly rates.
               2 custom · 1 retired     Assign exceptions in Daily Report → Agreements.
```

- Show role always; append distinct name once. Replace Auto with “Min 12h” when explicit, add “OT starts after 12h at 2×” if delayed. Wrap bands or show “+2 tiers” with the whole row opening details. Include units in accessible names. No separate nested buttons.
- With absent settings: “Starter defaults · Set terms before starting a report.” No auto-write. Invalid: “Pay settings need repair. No new pay terms were captured.” Offer review, not a silent reset. Viewers get “View profiles…” and a reason; show “Offline · View only” only when connectivity actually gates editing.

### Desktop · same manager from both hosts

```text
Overtime profiles                                                     [×]
Changes apply to future captures. Saved drafts and confirmations keep their terms.
Profiles       [+ New]  Crew default · Studio          2 explicit agreements
● Crew · Studio         Paid time
  Cast                    Name       [Studio                       ]
  Night unit              Day        [10] h     Guarantee [By basis] h
▸ Retired (1)             Start      [Call ▾]   [ ] Include breaks in worked time
                        Overtime
                          After worked hours      Rate
                          [10] h                  [1.5] ×   [Remove]
                          [12] h                  [2  ] ×   [Remove]
                          [+ Add tier]            Round up once [15] min
                        ▸ Turnaround · No minimum
                        Example only · USD 500/day · 12h 01m worked  [Adjust]
                        Regular 500.00 + OT 175.00 = 675.00      [Breakdown]
                                                        [Done]
```

- `PayProfilesModal` owns selection, lock reason, dirty transitions and Done (sole hero). `ProfileList` retains pressed buttons and counts. New uses a named source: “New from Cast” copies all terms, not references, retirement or ID. Focus name. Show Restore for retired; “Retire? 2 agreements will keep using this profile. It won’t appear for new assignments.” No destructive delete.
- `ProfileEditor` already uses InspectorGroupCard / Section / Row. Move long explanations to section text, align tier fields, keep unit suffixes visible. Use existing kit value picker/SettingSelect adapter for small enums, PickerField for profile choices, existing commit controls for names. No need to introduce a RecordEdit sheet for two defaults.
- Day hint: “Day rate ÷ paid day sets the hourly OT rate.” Blank: “Day: full day. Hourly: worked time. Flat: no OT.” Explicit: “A guarantee can delay overtime.” Breaks off: “Unreported unpaid breaks leave worked time unknown.” Start: “Reported start overrides this stage.” Show missing-stage remediation in Daily Report.
- Keep valid local blur commits. Raising day beyond tier 1: “Move the 10h tier first, or shift all tiers by +1h.” Offer explicit atomic shift with before/after, no silent rewrite. Reject equal thresholds, fractional rounding minutes and invalid names inline. Show “10h 01m” after decimal conversion. Do not silently round money or accept malformed decimal text.
- `ProfilePreview` remains a sandbox using calculateAssignmentPay; label “Worked time after deductions · Example only, not a saved rate.” Never preload a person's pay. Flat hides bands. Keep rest separate. `AssignmentTermsSummary` should share effective terms, not recalculate them. Keep agreement/source controls in Daily Report.

### Cost and narrow layouts

```text
Cost sheet …                                 [existing date controls]
▸ Daily Report overtime · Not in cost totals             [Show pay]
  Through 17 Dec · 1–17 Dec · GBP · All categories · Sheet filters don’t apply
  Confirmed · 3 reports                         OT pay      Pay incl. OT
  5 counted · 1 covered · 1 unknown             £175.00         £675.00  Partial
  ▸ 210 Camera · Operator                       £175.00         £675.00
    Day 3 · 14 Dec · Rev 2 · A. Lee             £175.00         £675.00
  ▸ Day 4 · Sound · Missing FX                  USD 60         USD 460   Excluded
  ▸ Draft estimates · Never added to confirmed                 [Show drafts]
```

```text
Phone / narrow panel        Manager                    Memo
Overtime   [Manage…]        [Crew · Studio ▾] [+]      Confirmed · Partial
Crew · Studio       ›       Day        [10] h          OT pay        £175.00
Day 10h · Min Auto          Guarantee  [Auto] h        Incl. OT      £675.00
After 10h  1.5×             Start      [Call ▾]        5 counted · 1 unknown
After 12h  2×               After h    Rate            ▸ Camera · Operator
Call · Unpaid breaks        [10]       [1.5] × [−]      Day 3 · A. Lee
Round OT up · 15 min        [+ Tier]   [15] min         OT £175 · Total £675
Cast …              ›       Example ▸       [Done]     [Show draft estimates]
```

- Keep the single discoverable strip below the grid. Closed: no amounts, people or issue details. Open: scope first, known totals before groups, draft section independent. “Converted to GBP using current rates” only where applicable; expose original amount, captured FX and bridge on expansion. “Missing FX · USD 60 OT excluded from GBP totals.” No post, reconcile or export button.
- Empty copy: “No confirmations in this date range.” / “2 confirmations lack frozen pay rows. Totals unavailable.” / “No assignments in these reports.” / “No captured draft pay.” Covered-only group: “Covered elsewhere.” Never use a spinner for no data. When a correction exists, show both revision numbers separately.
- Size by available pane, initially stack below ~680px; test with rail and pop-out. One scrolling editor body, sticky close/Done within modal, bounded memo with sheet still reachable. Preserve Library tab arrows/Home/End. Enter/Space opens selected row, Tab commits, Enter commits outside IME, first Escape reverts field or closes picker, next closes dialog and restores opener. Use capture handling like `components/CommitInput.tsx:26–38`.
- Associate visible labels, headers and errors programmatically; announce validation and added/removed tier once, focus adjacent field on removal. Maintain visible focus, ≥44px coarse targets, no hover-only content. Respect Budget's light scope (`B/BudgetTab.tsx:134`) and themed Daily Report portal; semantic text/danger tokens, never color alone. Use kit overlay morph, reduced-motion opt-out, no animated amounts or grid resize.

## Delivery and verification gates

1. **Financial semantics first.** Extract effective thresholds/guarantee from `assignmentPay.ts` for calculator + display. Pair AgreementRateFields currency/FX; extend `currencySwitch.ts` impact and Budget reducer for personal rates. Keep existing serialized units/IDs. Test exact boundary ±1 minute, rounding crossing bands, guarantee spanning tiers, hourly blank, flat, explicit zero, FX parity and before/after base switch. No inferred repair of previous parity.
2. **Safe edits.** Shared settings reader/diagnostics in `payProfiles.ts` for Library, DailyReportPage and capture. Guard stale writes in `reportPay.ts` and equivalent generic paths; register dirty project fields with `inFlightEdits.ts`. One applyChange per successful blur, New, retire, restore, shift or paired FX change; no undo on preview, validation, cancel or navigation. Preserve confirmation lifecycle. Coordinate reducer/protocol changes with rooms and action registry; `docs/DAILY-PRODUCTION-REPORT.md:76` records a deployment gap, not a verified live environment.
3. **Shared UI.** Extract the two-row section from BudgetLibrarySections into a focused component; reuse ProfileList/Editor/Fields/Preview and shared labels in AgreementProfilePicker, AssignmentTermsSummary and ReportPayFormat. Keep section key and modal anchors. Update `components/help/BudgetHelp.tsx:248,300` and budgeting manuals to name scope, future captures, no posting and actual expense entry.
4. **Memo.** `CostReportView` owns explicit reveal/reset; split ReportPayMemo into disclosure, totals and group rows. Keep `reportPayMemo.ts` as sole aggregator. Add FX provenance and complete/partial/none distinctions; guard missing currency rather than assuming parity (`:204`), nonfinite conversion before `fringes.ts:5–7` can turn overflow into zero, and unsafe summed cents. No historical rewrite or migration.

**Existing evidence (tests read, not run).** `src/lib/__tests__/assignmentPay.test.ts:30–195,231–254` covers core bands, guarantee, residual cents and overflow; `payProfiles.test.ts:108–141,195–240` shape/defaults/retirement; `dailyReportPay.test.ts:170–245,303–406` clocks, precedence and duplicate jobs. `reportPayMemo.test.ts:146–324,361–369,429–558` covers attribution, FX switch, coverage, initially closed markup, draft omission and frozen corrections. Closed markup doesn't test reopening. `e2e/budget.spec.ts:61–77` checks Crew 10→9 blur; `:603–680` protects legacy stamps, expenses and removed controls.

**Extend, don't duplicate.** Add targeted regressions there plus dailyReportRates/Worked/Revisions/Turnaround and payProfileRestEditor tests. Exercise damaged settings vs absence, simultaneous writers, retired agreement survival, unchanged old snapshots after edits, issue-bearing known rows, missing-only/zero-only/covered-only groups, same-date distinct IDs and no combined figures. Assert cost model, ledger and normal print output unchanged. Extend existing Budget E2E for Cast isolation, undo/reload, locked writes and draft disclosure reset; use bridge-resolved data. Later implementation gate: lint, targeted unit/room checks, then required project suite.

**Manual acceptance**

1. Keyboard and VoiceOver: Setup → Cast → invalid tier → fix → Done. Verify correct focus, error recovery and selected profile; repeat with touch, pen, nested picker and keyboard visible.
2. Check 320/390px, 768px high, 1024px with rail, narrow pop-out and 200% zoom; long names, many tiers, negative space for scrolling, light/dark host and reduced motion.
3. Start a draft, change profiles, start another, confirm and correct. Compare captured terms, frozen row, memo and new draft. Try viewer, offline transition mid-edit, locked version and confirmed entry. Verify no stale overwrite.
4. Exercise date cutoff, period, category filter, changed version, missing FX, actual zero and all-unknown. Hide/reopen and switch project. Inspect Cost CSV, ordinary production print and explicit Payroll & OT Review separately.

## Owner decisions

- **Lock scope:** recommend project-wide defaults remain editable for authorized editors independent of version lock, labelled “Project defaults · All versions”. Preserve confirmed-entry view-only. If a lock must freeze defaults, enforce it across both hosts and all write paths.
- **Base switches:** recommend block when an existing personal agreement cannot be reliably rebased; show affected names and resolve first. Decide whether to permit an explicit unresolved state later.
- **Memo scope:** recommend all categories for the date range, spelled out; filtering to visible lines would need a separate rule for unlinked days. Keep OT primary, total pay secondary, draft money separately opt-in.
