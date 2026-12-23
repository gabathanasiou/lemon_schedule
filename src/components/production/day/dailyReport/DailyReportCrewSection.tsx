import React, { useMemo, useState } from 'react';
import type { DailyReport, DailyReportBaselineCrew } from '../../../../types';
import { groupDailyReportCrew, resolveDailyReportCrew, resolveReportFinishAndMeal } from '../../../../lib/dailyReport';
import { removedReportCrew } from '../../../../lib/dailyReportRegeneration';
import type { InlineGlideColumn } from '../../../InlineGlideTable';
import { breakChoices, mealInput, personTimeColumns, plannedTimes, ReportTimesGrid, workedCells, type ReportGridProps, type TimeRow } from './ReportTimesGrid';
import { DayTable } from '../DayTable';
import TimeField from '../../../TimeField';
import DurationField from '../../../DurationField';
import { ChevronDown, X } from 'lucide-react';
import Button from '../../../Button';
import DropdownMenu from '../../../DropdownMenu';
import DropdownItem from '../../../DropdownItem';
import DropdownDivider from '../../../DropdownDivider';
import BreakFactsModal from './BreakFactsModal';
import { reportClock } from './reportClock';

const columns: InlineGlideColumn[] = [
  { key: 'role', label: 'Role', width: 150 },
  { key: 'name', label: 'Person', width: 160, identity: true },
  ...personTimeColumns,
];
const removedColumns: InlineGlideColumn[] = [
  columns[0],
  columns[1],
  { key: 'status', label: 'Status', width: 150 },
  ...columns.slice(2),
];
const previewColumns = columns.slice(0, 5);

function crewRow(
  person: DailyReportBaselineCrew,
  report: DailyReport | undefined,
  plan: ReturnType<typeof plannedTimes>,
  payRows: ReportGridProps['payRows'],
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
      ...workedCells(payRows?.get(`crew:${person.slotId}`)),
    },
    target: { scope: 'assignment', targetId: person.slotId, own: report.actuals.assignments?.[person.slotId] },
  };
}

function DepartmentDefaults({ report, dispatch, readOnly, dept }: ReportGridProps & { dept: string }) {
  const [breakOpen, setBreakOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  if (!report) return null;
  const own = report.actuals.departments?.[dept];
  const { wrapTime, lunch } = resolveReportFinishAndMeal(report, dept);
  const inherited = report.actuals.day?.wrap;
  const clock = reportClock(report, inherited || report.baseline.plannedWrap);
  const saveBreak = (input: string) => {
    setMenuOpen(false);
    setCustom(false);
    if (readOnly || (!input && !own?.lunch)) return;
    const value = input ? mealInput(input, own?.lunch) : null;
    if (value === undefined) return;
    dispatch({ type: 'SET_DAILY_REPORT_ACTUAL', payload: {
      reportId: report.id, expectedRevision: report.revision, scope: 'department', targetId: dept, field: 'lunch', value,
    } });
  };
  const saveWrap = (raw: string) => {
    const value = clock.commit(raw);
    if (readOnly || value === undefined || value === (own?.wrap ?? null) || (!own?.wrap && value === inherited)) return;
    dispatch({ type: 'SET_DAILY_REPORT_ACTUAL', payload: {
      reportId: report.id, expectedRevision: report.revision, scope: 'department', targetId: dept, field: 'wrap', value,
    } });
  };
  return (
    <>
      <div className="flex items-center gap-1.5 text-[11px] text-[color:var(--ui-text-muted)]">
        Wrap
        <TimeField callRefs={clock.callRefs} expressionContext={clock.expressionContext} resolveExpression={clock.resolveExpression}
          value={own?.wrap ?? ''} placeholder={inherited || '—'} readOnly={readOnly}
          resolvedTime={wrapTime} boxed className="w-24" ariaLabel={`${dept} wrap`}
          onChange={saveWrap} onReset={() => saveWrap('')} />
      </div>
      {custom && !readOnly ? (
        <div className="flex items-center rounded-md border border-[color:var(--ui-border)]">
          <DurationField autoFocus value={lunch?.minutes ?? 0} onChange={minutes => saveBreak(`${minutes}m`)}
            onExit={() => setCustom(false)} placeholder="45m" className="w-24 text-center" />
          <Button variant="subtle" theme="light" aria-label="Close custom break" icon={<X className="size-3" />}
            onClick={() => setCustom(false)} />
        </div>
      ) : (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} theme="light" width="w-52"
          trigger={<Button variant="outline" theme="light" className="min-w-32 justify-between" aria-label={`${dept} break options`}
            title={own?.lunch ? 'Department break' : 'Uses day break'}>
            {lunch && lunch.minutes !== 0 ? `Break: ${lunch.label}` : lunch?.label || 'Break'} <ChevronDown className="size-3.5" />
          </Button>}>
          {!readOnly && <>
            <DropdownItem selected={!own?.lunch} onClick={() => saveBreak('')}>Use day break</DropdownItem>
            <DropdownDivider />
            {breakChoices(report.baseline.plannedLunchMin).map(choice => (
              <DropdownItem key={choice} selected={!!own?.lunch && (choice === lunch?.label ||
                (choice === 'As planned' && own.lunch.kind === 'asPlanned'))} onClick={() => saveBreak(choice)}>
                {choice === 'CWD' ? 'CWD · Continuous working day' : choice}
              </DropdownItem>
            ))}
            <DropdownItem onClick={() => { setMenuOpen(false); setCustom(true); }}>Custom…</DropdownItem>
            <DropdownDivider />
          </>}
          <DropdownItem onClick={() => { setMenuOpen(false); setBreakOpen(true); }}>Break details…</DropdownItem>
        </DropdownMenu>
      )}
      {breakOpen && <BreakFactsModal report={report} baseline={report.baseline} scope="department"
        targetId={dept} subject={dept} readOnly={readOnly} dispatch={dispatch} onClose={() => setBreakOpen(false)} />}
    </>
  );
}

function DepartmentGrid({ dept, crew, ...props }: ReportGridProps & { dept: string; crew: DailyReportBaselineCrew[] }) {
  const { baseline, report, payRows } = props;
  const lines = useMemo(() => {
    const plan = plannedTimes(baseline);
    return crew.map(person => crewRow(person, report, plan, payRows));
  }, [baseline, report, crew, payRows]);

  return (
    <DayTable title={dept} count={crew.length} data-daily-report-dept={dept}
      controls={report && <DepartmentDefaults {...props} dept={dept} />}>
      <ReportTimesGrid {...props} scope={`${props.scope}:crew:${dept}`} lines={lines} columns={report ? columns : previewColumns} />
    </DayTable>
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
      const row = crewRow(person, report, plan, props.payRows);
      return { ...row, cells: { ...row.cells, status: 'No longer scheduled' } };
    });
  }, [baseline, report, crew, props.payRows]);

  return (
    <ReportTimesGrid
      {...props}
      scope={`${props.scope}:removed:${dept}`}
      lines={lines}
      columns={removedColumns}
    />
  );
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
