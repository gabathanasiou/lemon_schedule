import { useMemo } from 'react';
import { useProject } from '../store';
import { useDaybreakSections } from './useDaybreakSections';
import { buildReportCtx, CostReportScope, ReportCtx } from './reportData';

// Report context for the ACTIVE version + ACTIVE calendar plan, built on top
// of the canonical daybreak computation (useDaybreakSections) — never
// re-derived. An optional Cost Report scope (from a printed design's
// budgetTable block) narrows the context's cost roadmap to the selected
// as-of/period so cost tokens match the printed table.
export function useReportCtx(costScope?: CostReportScope | null): ReportCtx | null {
  const { state, activeCalendarVersion } = useProject();
  const project = state.present;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const { sections, computedRows } = useDaybreakSections();
  const asOf = costScope?.asOf;
  const from = costScope?.from;
  const to = costScope?.to;

  return useMemo(() => {
    if (!activeVersion || !activeCalendarVersion) return null;
    const scope = asOf || from || to
      ? { ...(asOf ? { asOf } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }
      : undefined;
    return buildReportCtx(project, activeVersion, activeCalendarVersion, { sections, computedRows }, undefined, scope);
  }, [project, activeVersion, activeCalendarVersion, sections, computedRows, asOf, from, to]);
}
