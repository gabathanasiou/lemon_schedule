import React, { useMemo } from 'react';
import type { DailyReportBaselineCrew } from '../../../../types';
import { groupDailyReportCrew, resolveDailyReportCrew, resolveReportFinishAndMeal } from '../../../../lib/dailyReport';
import type { InlineGlideColumn } from '../../../InlineGlideTable';
import { plannedTimes, ReportTimesGrid, type ReportGridProps, type TimeRow } from './ReportTimesGrid';

const columns: InlineGlideColumn[] = [
  { key: 'role', label: 'Role', width: 150 },
  { key: 'name', label: 'Person', width: 160, identity: true },
  { key: 'call', label: 'Start', width: 140, align: 'center' },
  { key: 'wrap', label: 'Finish', width: 150, align: 'center' },
  { key: 'lunch', label: 'Break', width: 220, align: 'center' },
  { key: 'span', label: 'On duty', width: 88, align: 'center', role: 'calculated' },
];
const previewColumns = columns.filter(c => c.key !== 'span');

function DepartmentGrid({ dept, crew, ...props }: ReportGridProps & { dept: string; crew: DailyReportBaselineCrew[] }) {
  const { baseline, report } = props;
  const lines = useMemo<TimeRow[]>(() => {
    const rows: TimeRow[] = [];
    const plan = plannedTimes(baseline);
    if (report) {
      const own = report.actuals.departments?.[dept];
      const { wrapTime, lunch } = resolveReportFinishAndMeal(report, dept);
      rows.push({
        cells: {
          key: `department:${dept}`, role: 'Department', name: dept,
          wrap: wrapTime, wrapSource: own?.wrap ? 'Exception' : wrapTime ? 'Day' : '',
          lunch: lunch?.label || '',
          lunchSource: own?.lunch ? 'Exception' : lunch ? 'Day' : '',
        },
        target: { scope: 'department', targetId: dept, own },
      });
    }
    for (const person of crew) {
      const identity = { key: person.slotId, role: person.roleLabel, name: person.name };
      if (!report) {
        rows.push({ cells: { ...identity, ...plan, call: person.plannedCall } });
        continue;
      }
      const resolved = resolveDailyReportCrew(report, person);
      rows.push({
        cells: {
          ...identity, call: resolved.callTime, wrap: resolved.wrapTime, lunch: resolved.lunch?.label || '',
          span: resolved.spanLabel,
          callSource: resolved.callSource === 'assignment' ? 'Exception' : person.noCall ? 'No call planned' : 'Planned',
          wrapSource: sourceLabel(resolved.wrapSource),
          lunchSource: sourceLabel(resolved.lunch?.source),
        },
        target: { scope: 'assignment', targetId: person.slotId, own: report.actuals.assignments?.[person.slotId] },
      });
    }
    return rows;
  }, [baseline, report, dept, crew]);

  return (
    <div data-daily-report-dept={dept}>
      <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">{dept} · {crew.length}</h4>
      <ReportTimesGrid {...props} scope={`${props.scope}:crew:${dept}`} lines={lines} columns={report ? columns : previewColumns} />
    </div>
  );
}

function sourceLabel(source?: string | null) {
  return source === 'assignment' ? 'Exception' : source === 'department' ? 'Dept' : source === 'day' ? 'Day' : '';
}

export default function DailyReportCrewSection(props: ReportGridProps) {
  const groups = useMemo(() => groupDailyReportCrew(props.baseline), [props.baseline]);
  if (!groups.length) return <p className="text-xs text-[color:var(--ui-text-faint)]">No crew planned on this day.</p>;
  return (
    <div className="space-y-3" data-daily-report-crew>
      {props.report && (
        <p className="text-[11px] text-[color:var(--ui-text-faint)]">
          Start defaults to the planned call. Finish and break follow the department, then the day.
          {!props.readOnly && ' Clear an exception to restore the inherited value.'}
        </p>
      )}
      {groups.map(group => <DepartmentGrid key={group.dept} {...props} {...group} />)}
    </div>
  );
}
