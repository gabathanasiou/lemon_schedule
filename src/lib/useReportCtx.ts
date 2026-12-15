import { useMemo } from 'react';
import { useProject } from '../store';
import { useDaybreakSections } from './useDaybreakSections';
import { buildReportCtx, CostReportScope, ReportCtx } from './reportData';
import type { ReportedScope } from './reportedDays';
import { reportedDaysForScope, reportedScopeKeyOf } from './reportReportedScope';

// Report context for the ACTIVE version + ACTIVE calendar plan, built on top
// of the canonical daybreak computation (useDaybreakSections) — never
// re-derived. An optional Cost Report scope (from a printed design's
// budgetTable block) narrows the context's cost roadmap to the selected
// as-of/period so cost tokens match the printed table. An optional Reported
// scope (design.reportedScope, RM-361 Wave 5) feeds the historical
// `reportedDays` read model through buildReportedDays so reported tokens never
// fall back to live schedule data.
export function useReportCtx(
  costScope?: CostReportScope | null,
  reportedScope?: ReportedScope | null,
): ReportCtx | null {
  const { state, activeCalendarVersion } = useProject();
  const project = state.present;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const { sections, computedRows } = useDaybreakSections();
  const asOf = costScope?.asOf;
  const from = costScope?.from;
  const to = costScope?.to;
  const hasReportedScope = reportedScope !== undefined && reportedScope !== null;
  const reportedScopeKey = hasReportedScope ? reportedScopeKeyOf(reportedScope) : '';

  const reportedDays = useMemo(() => {
    if (!hasReportedScope) return undefined;
    return reportedDaysForScope(project, reportedScope);
    // The key captures every ReportedScope field; object identity may be fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, hasReportedScope, reportedScopeKey]);

  return useMemo(() => {
    if (!activeVersion || !activeCalendarVersion) return null;
    const scope = asOf || from || to
      ? { ...(asOf ? { asOf } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }
      : undefined;
    return buildReportCtx(project, activeVersion, activeCalendarVersion, { sections, computedRows }, undefined, scope, reportedDays);
  }, [project, activeVersion, activeCalendarVersion, sections, computedRows, asOf, from, to, reportedDays]);
}
