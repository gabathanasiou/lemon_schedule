import React from 'react';
import { Download, MoreHorizontal } from 'lucide-react';
import type { Project, ReportDesign } from '../../types';
import type { CostReportModel } from '../../lib/budget/costReport';
import { costReportFilename, downloadFile, exportCostReportCsv } from '../../lib/budget/export';
import { PERIOD_LABELS, periodLabel, type PeriodKey } from '../../lib/budget/period';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DateField from '../DateField';
import { GlideFilter } from '../GlideFilter';
import { BudgetMenuButton } from './BudgetToolbarActions';
import { BudgetReportsMenu } from './BudgetReportsMenu';

export interface CostPeriodState {
  asOf: string;
  period: PeriodKey;
  customFrom: string;
  customTo: string;
}

/**
 * The Cost Report toolbar (roadmaps 349 + 406): as-of/period narrowing, the
 * shared row filter and counts, one template-first Reports menu and a grouped
 * More menu (Export CSV). A fragment so the Budget page hosts it in the same
 * toolbar row as the Budget sheet toolbar.
 */
export function CostReportToolbar({
  report, project, state, onChange, rowFilter, onRowFilterChange, filterCounts,
  printDesigns, onPrintDesign, onSaveDesign,
}: {
  report: CostReportModel | null;
  project: Project;
  state: CostPeriodState;
  onChange: (patch: Partial<CostPeriodState>) => void;
  rowFilter: string;
  onRowFilterChange: (value: string) => void;
  filterCounts: { shown: number; total: number };
  printDesigns: ReportDesign[];
  onPrintDesign?: (design: ReportDesign) => void;
  onSaveDesign: (design: ReportDesign) => void;
}) {
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const periodText = periodLabel(state.period, state.customFrom, state.customTo);

  return (
    <>
      <span
        className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]"
        title="Actual includes expenses dated on or before this date; EFC, variance and % used use this cutoff"
      >As of</span>
      <DateField
        value={[state.asOf]}
        onChange={dates => { if (dates.length) onChange({ asOf: dates[dates.length - 1] }); }}
        placeholder="Today"
        initialView={state.asOf}
        triggerClassName="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border-strong)] rounded text-xs text-[color:var(--ui-text)] hover:bg-[var(--ui-card-hover)]"
      />
      <DropdownMenu
        open={periodOpen}
        onOpenChange={setPeriodOpen}
        width="w-44"
        theme="light"
        trigger={<Button theme="light"><span className="truncate">{periodText}</span></Button>}
      >
        {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map(key => (
          <DropdownItem
            key={key}
            onClick={() => { setPeriodOpen(false); onChange({ period: key }); }}
            icon={key === state.period ? <span className="text-[10px]">✓</span> : undefined}
          >
            {PERIOD_LABELS[key]}
          </DropdownItem>
        ))}
      </DropdownMenu>
      {state.period === 'custom' && (
        <>
          <DateField
            value={state.customFrom ? [state.customFrom] : []}
            onChange={dates => onChange({ customFrom: dates[dates.length - 1] || '' })}
            placeholder="From"
            initialView={state.asOf}
            triggerClassName="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border-strong)] rounded text-xs text-[color:var(--ui-text)] hover:bg-[var(--ui-card-hover)]"
          />
          <span className="text-[10px] text-[color:var(--ui-text-faint)]">–</span>
          <DateField
            value={state.customTo ? [state.customTo] : []}
            onChange={dates => onChange({ customTo: dates[dates.length - 1] || '' })}
            placeholder="To"
            initialView={state.asOf}
            triggerClassName="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border-strong)] rounded text-xs text-[color:var(--ui-text)] hover:bg-[var(--ui-card-hover)]"
          />
        </>
      )}
      <GlideFilter
        value={rowFilter}
        onChange={onRowFilterChange}
        total={filterCounts.total}
        shown={filterCounts.shown}
        placeholder="Filter the cost report…"
      />
      <span
        className="text-[10px] text-[color:var(--ui-text-faint)]"
        data-cost-period-note
        title={report?.periodApplied
          ? 'The period narrows Actual only; EFC, variance and % used always use the as-of actual'
          : 'No period selected — Actual is everything up to the as-of date'}
      >
        {report?.periodApplied
          ? `Actual = ${periodText} · EFC, variance & % used stay as of ${state.asOf}`
          : `Actual as of ${state.asOf} · ${report?.expenseCount || 0} expense${(report?.expenseCount || 0) === 1 ? '' : 's'} · ${report?.purchaseOrderCount || 0} PO${(report?.purchaseOrderCount || 0) === 1 ? '' : 's'}`}
      </span>
      <div className="ml-auto flex items-center gap-1">
        <BudgetReportsMenu
          designs={printDesigns}
          onPrintDesign={onPrintDesign}
          onSaveDesign={onSaveDesign}
        />
        <BudgetMenuButton
          icon={<MoreHorizontal className="w-3.5 h-3.5" />}
          label="More"
          actions={[{
            label: 'Export CSV',
            icon: <Download className="w-3.5 h-3.5" />,
            disabled: !report,
            onClick: () => {
              if (!report) return;
              downloadFile(
                exportCostReportCsv(report, report.periodApplied ? periodText : undefined),
                costReportFilename(project, 'csv', report.asOf || state.asOf),
                'text/csv',
              );
            },
          }]}
          width="w-44"
          title={`Export the whole cost report as of ${state.asOf} (CSV; filename and scope row carry the as-of date and period)`}
        />
      </div>
    </>
  );
}
