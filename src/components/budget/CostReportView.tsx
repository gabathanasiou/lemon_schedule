import React from 'react';
import type { Project } from '../../types';
import { buildReportPayMemo } from '../../lib/budget/reportPayMemo';
import { CostReportGrid } from './CostReportGrid';
import { ReportPayMemo } from './ReportPayMemo';

export type CostReportViewProps = Omit<React.ComponentProps<typeof CostReportGrid>, 'projectId'> & {
  project: Project;
};

/**
 * Cost Report workspace: the canonical cost grid plus the separate, opt-in
 * draft OT memo beneath it. The memo is read-only and never changes any cost
 * total, print output or Expense ledger.
 */
export function CostReportView({ project, report, ...gridProps }: CostReportViewProps) {
  const memo = React.useMemo(
    () => buildReportPayMemo(project, report),
    [project, report],
  );
  return (
    <div className="flex-1 min-h-0 flex flex-col" data-cost-report-view>
      <CostReportGrid {...gridProps} report={report} projectId={project.id} />
      <ReportPayMemo model={memo} />
    </div>
  );
}
