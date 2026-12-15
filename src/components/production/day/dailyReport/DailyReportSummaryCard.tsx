import React, { useMemo } from 'react';
import { clockSpanMinutes, resolveDailyReportDay } from '../../../../lib/dailyReport';
import { formatDuration } from '../../../../lib/utils';
import type { InlineGlideColumn } from '../../../InlineGlideTable';
import { plannedTimes, ReportTimesGrid, type ReportGridProps, type TimeRow } from './ReportTimesGrid';

const columns: InlineGlideColumn[] = [
  { key: 'label', label: 'Day', width: 120, identity: true },
  { key: 'call', label: 'General call', width: 140, align: 'center' },
  { key: 'wrap', label: 'Wrap', width: 140, align: 'center' },
  { key: 'lunch', label: 'Lunch', width: 220, align: 'center' },
  { key: 'span', label: 'On duty', width: 120, align: 'center', role: 'calculated' },
];

export default function DailyReportSummaryCard(props: ReportGridProps) {
  const { baseline, report } = props;
  const lines = useMemo<TimeRow[]>(() => {
    const plan = plannedTimes(baseline);
    const span = clockSpanMinutes(plan.call, plan.wrap);
    const rows: TimeRow[] = [{ cells: {
      key: 'plan', label: 'Planned', ...plan, span: span == null ? '' : formatDuration(span),
      lunch: baseline.plannedLunchTime ? `${plan.lunch} @ ${baseline.plannedLunchTime}` : plan.lunch,
    } }];
    if (report) {
      const day = resolveDailyReportDay(report);
      rows.push({
        cells: {
          key: 'actual', label: 'Actual', call: day.actualCall || '', wrap: day.actualWrap || '',
          lunch: day.lunch?.label || '', span: day.spanLabel,
        },
        target: { scope: 'day', own: report.actuals.day },
      });
    }
    return rows;
  }, [baseline, report]);

  return (
    <div className="space-y-2" data-daily-report-day-summary>
      <ReportTimesGrid {...props} scope={`${props.scope}:summary`} columns={columns} lines={lines} />
      <p className="text-[11px] text-[color:var(--ui-text-faint)]">
        {!report ? 'Start the report to record actual times, meals and crew exceptions.'
          : 'On duty is the span from call to wrap, before meal deductions. Blank means not reported.'
        }
        {report && !props.readOnly && ' Pick a meal or type minutes. Clear a cell to reset it.'}
      </p>
    </div>
  );
}
