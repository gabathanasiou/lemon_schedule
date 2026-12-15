import React, { useMemo } from 'react';
import type { DailyReport, DailyReportBaselineCrew } from '../../../../types';
import { groupDailyReportCrew, resolveDailyReportCrew, resolveReportFinishAndMeal } from '../../../../lib/dailyReport';
import { removedReportCrew } from '../../../../lib/dailyReportRegeneration';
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
const removedColumns: InlineGlideColumn[] = [
  columns[0],
  columns[1],
  { key: 'status', label: 'Status', width: 150 },
  ...columns.slice(2),
];
const previewColumns = columns.filter(c => c.key !== 'span');

function crewRow(
  person: DailyReportBaselineCrew,
  report: DailyReport | undefined,
  plan: ReturnType<typeof plannedTimes>,
): TimeRow {
  const identity = { key: person.slotId, role: person.roleLabel, name: person.name };
  if (!report) {
    return { cells: { ...identity, ...plan, call: person.plannedCall } };
  }
  const resolved = resolveDailyReportCrew(report, person);
  return {
    cells: {
      ...identity,
      call: resolved.callTime,
      wrap: resolved.wrapTime,
      lunch: resolved.lunch?.label || '',
      span: resolved.spanLabel,
      callSource: resolved.callSource === 'assignment' ? 'Exception' : person.noCall ? 'No call planned' : 'Planned',
      wrapSource: sourceLabel(resolved.wrapSource),
      lunchSource: sourceLabel(resolved.lunch?.source),
    },
    target: { scope: 'assignment', targetId: person.slotId, own: report.actuals.assignments?.[person.slotId] },
  };
}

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
    for (const person of crew) rows.push(crewRow(person, report, plan));
    return rows;
  }, [baseline, report, dept, crew]);

  return (
    <div data-daily-report-dept={dept}>
      <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">{dept} · {crew.length}</h4>
      <ReportTimesGrid {...props} scope={`${props.scope}:crew:${dept}`} lines={lines} columns={report ? columns : previewColumns} />
    </div>
  );
}

/** Removed assignments stay visible through the SAME times grid as active crew,
 *  clearly labelled "No longer scheduled" and never duplicated into the active
 *  department grids. Their recorded actuals remain keyed by the baseline slot. */
function RemovedCrewGrid({ dept, crew, ...props }: ReportGridProps & { dept: string; crew: DailyReportBaselineCrew[] }) {
  const { baseline, report } = props;
  const lines = useMemo<TimeRow[]>(() => {
    const plan = plannedTimes(baseline);
    return crew.map(person => {
      const row = crewRow(person, report, plan);
      return { ...row, cells: { ...row.cells, status: 'No longer scheduled' } };
    });
  }, [baseline, report, crew]);

  return (
    <ReportTimesGrid
      {...props}
      scope={`${props.scope}:removed:${dept}`}
      lines={lines}
      columns={removedColumns}
    />
  );
}

function sourceLabel(source?: string | null) {
  return source === 'assignment' ? 'Exception' : source === 'department' ? 'Dept' : source === 'day' ? 'Day' : '';
}

export default function DailyReportCrewSection(props: ReportGridProps) {
  const groups = useMemo(() => groupDailyReportCrew(props.baseline), [props.baseline]);
  const removed = useMemo<DailyReportBaselineCrew[]>(() => {
    if (!props.report) return [];
    const activeSlots = new Set((props.baseline.crew || []).map(c => c.slotId));
    const seen = new Set<string>();
    const out: DailyReportBaselineCrew[] = [];
    for (const person of removedReportCrew(props.report) || []) {
      if (!person?.slotId || activeSlots.has(person.slotId) || seen.has(person.slotId)) continue;
      seen.add(person.slotId);
      out.push(person);
    }
    return out;
  }, [props.report, props.baseline.crew]);
  const removedGroups = useMemo(
    () => (removed.length ? groupDailyReportCrew({ ...props.baseline, crew: removed }) : []),
    [props.baseline, removed],
  );

  if (!groups.length && !removed.length) return <p className="text-xs text-[color:var(--ui-text-faint)]">No crew planned on this day.</p>;
  return (
    <div className="space-y-3" data-daily-report-crew>
      {props.report && (
        <p className="text-[11px] text-[color:var(--ui-text-faint)]">
          Start defaults to the planned call. Finish and break follow the department, then the day.
          {!props.readOnly && ' Clear an exception to restore the inherited value.'}
        </p>
      )}
      {!groups.length && (
        <p className="text-xs text-[color:var(--ui-text-faint)]">No crew currently scheduled on this day.</p>
      )}
      {groups.map(group => <DepartmentGrid key={group.dept} {...props} {...group} />)}
      {removedGroups.length > 0 && (
        <section
          className="space-y-2 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-2.5"
          data-daily-report-removed-crew
          aria-label="No longer scheduled"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]"
              data-daily-report-removed-label
            >
              No longer scheduled
            </span>
            <span className="text-[11px] text-[color:var(--ui-text-faint)]">
              {removed.length} removed from the current plan — recorded work stays with this report.
            </span>
          </div>
          {removedGroups.map(group => (
            <div key={group.dept} data-daily-report-removed-dept={group.dept}>
              <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">{group.dept} · {group.crew.length}</h4>
              <RemovedCrewGrid {...props} dept={group.dept} crew={group.crew} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
