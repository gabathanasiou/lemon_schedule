# Overnight goal — Daily Report and Budget UI craftsmanship (RM-361, RM-334)

Run on `feature/361-wave3-pay`. This is a focused follow-up, not the full RM-376 owner audit. No merge, push or deploy. No changes to money, eligibility, acknowledgement, permissions, stored data or print semantics. RM-426 is a separate goal.

## Order of work

1. Reproduce the high-warning Daily Report on a disposable seeded project. Capture settled before views. Read the Daily Report, pay and Budget manuals, `docs/DESIGN-LANGUAGE.md` and `docs/UI-PRIMITIVES.md`. Compare a polished sibling. Reuse the kit.
2. **Review & confirm** (`ReportReviewModal.tsx`): keep contradictions visible first, with a clear way to resolve them. Group repeated warnings by cause with counts and keyboard-accessible details naming every affected person or resource. Use structured issue keys, never parse English or drop unknowns. If keys are unavailable, keep an accessible full list and flag the gap. Show day/date and make the acknowledgement and footer reachable without scrolling through dozens of warnings. Keep incomplete confirmation explicit; never pre-check. Preserve acknowledgement invalidation and correction behavior. Check zero, one, many, mixed and blocked states.
3. **Daily Report and Pay**: reduce repeated draft labels, help text and missing-state noise without hiding which fields are missing. Align times, amounts and totals. Keep unknown distinct from zero, costs opt-in and warnings available without hover.
4. **Assignment, profiles and agreements**: prioritize effective terms and the editable exception; remove repeated panel framing and copy. Align tier inputs with units. Give the empty agreements state one clear person/department selection action. Keep inheritance and explicit unpaid choices unmistakable.
5. **Starter globals**: check dense, narrow, skipped, invalid and locked states. Keep the compact layout if it works. Make clear that zeroes are placeholders for producer assumptions, not recommended rates. Preserve decimal input, Escape, collisions and one undo.

## Finish

Worker: reproduce, implement, have worker-tier critics challenge behavior and accessibility, fix, verify, then refine. Inspect settled light/dark desktop and 390px screenshots with realistic content, keyboard focus, touch and long names. Check no missing or double-counted warnings, no hidden blockers, no financial disclosure. Run project-required checks and update help if needed. Record before/after paths and results. Use **one** independent Astra visit for combined visual and correctness review of the batch. Worker fixes and rechecks; stop on unresolved semantics. Commit verified changes with relevant roadmap IDs. Report manual checks and remaining issues.
