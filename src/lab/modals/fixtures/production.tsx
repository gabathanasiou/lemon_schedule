import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { FixtureContext, SurfaceRender } from '../types';
import { meta } from '../surfaces/production';
import { useDayViews } from '../../../lib/dayView';
import type { Action } from '../../../store/reducer';
import type { DailyReport } from '../../../types';
import ProductionDetailsModal from '../../../components/production/day/ProductionDetailsModal';
import CopyDayModal from '../../../components/production/day/CopyDayModal';
import CallTimesSettingsModal from '../../../components/production/day/CallTimesSettingsModal';
import AddCrewMemberModal from '../../../components/crew/AddCrewMemberModal';
import DailyReportStartModal from '../../../components/production/day/dailyReport/DailyReportStartModal';
import RegenerateReportModal from '../../../components/production/day/dailyReport/RegenerateReportModal';
import ReportHistoryModal from '../../../components/production/day/dailyReport/ReportHistoryModal';
import BreakFactsModal from '../../../components/production/day/dailyReport/BreakFactsModal';
import { applyDailyReportActual, createDailyReport, findDailyReportForDay } from '../../../lib/dailyReport';
import { generateUUID } from '../../../lib/utils';

/**
 * Production group (the Day Manager header modals + the shared Add Crew
 * Member modal). Every fixture renders the REAL component open; edits go
 * through the store, so the dock's Undo reverts them.
 *
 * Copy-from-day needs a `target: DayView`. The days come from the canonical
 * `useDayViews` (the hook around `buildDayViews`) — the fixture never
 * re-derives day math. A project with no production days has no target to
 * hand the modal — and the app cannot open it either, because the Day Manager
 * shows its own "No production days yet" page first — so the fixture states
 * that fact in a short notice instead of fabricating a day.
 */

type Id = (typeof meta)[number]['id'];

const NoProductionDays: React.FC = () => (
  <div className="flex min-h-[260px] items-center justify-center p-6">
    <div className="max-w-sm rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-4 py-4 text-center">
      <p className="text-xs font-semibold text-[color:var(--ui-text-strong)]">No production days yet</p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
        Copy-from-day needs a shooting day to copy into. Split the stripboard with a Day Break to create one, then
        preview this modal again.
      </p>
    </div>
  </div>
);

const CopyDayFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const { days } = useDayViews();
  // The Day Manager opens this from the selected day; the studio mirrors the
  // project-derived pick, then falls back to the first production day.
  const target = days.find(d => d.date === ctx.picks.dayDate) ?? days[0];

  // Publish the day the preview targets for `get_lab_state`.
  useEffect(() => {
    if (!target) return;
    ctx.select({ kind: 'day', id: target.date, label: `DAY ${target.chronoDay}` });
    return () => ctx.select(undefined);
  }, [ctx.select, target?.date, target?.chronoDay]);

  if (!target) return <NoProductionDays />;
  return <CopyDayModal target={target} days={days} onClose={ctx.close} />;
};

const CrewAddFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const project = ctx.project!;
  const roles = project.crewRoles || [];
  const picked = ctx.picks.crew;
  // Prefer the role holding the picked crew person (the studio's first pick),
  // else the first role — the same fallback Add Crew Member uses.
  const pickedRole = picked
    ? roles.find(r => (project.crew?.[r.key] || []).some(p => p.id === picked.id))
    : undefined;

  return (
    <AddCrewMemberModal
      defaultRole={pickedRole?.key || roles[0]?.key}
      onCreated={() => {}}
      onClose={ctx.close}
    />
  );
};

const DailyReportStartFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const { days } = useDayViews();
  const project = ctx.project!;
  const target = days.find(d => d.date === ctx.picks.dayDate) ?? days[0];
  useEffect(() => {
    if (!target) return;
    ctx.select({ kind: 'day', id: target.date, label: `DAY ${target.chronoDay}` });
    return () => ctx.select(undefined);
  }, [ctx.select, target?.date, target?.chronoDay]);
  if (!target) return <NoProductionDays />;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  return (
    <DailyReportStartModal
      day={target}
      scheduleVersionName={activeVersion?.name}
      calendarVersionName={activeCalendarVersion?.name}
      onClose={ctx.close}
      onConfirm={() => {
        const report = createDailyReport(project, target, {
          id: generateUUID(),
          createdAt: new Date().toISOString(),
          activeVersion,
          activeCalendarVersion,
        });
        ctx.dispatch({ type: 'START_DAILY_REPORT', payload: { report } });
        ctx.close();
      }}
    />
  );
};

function shiftClock(clock: string, minutes: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec((clock || '').trim());
  if (!m) return clock;
  const total = (Number(m[1]) * 60 + Number(m[2]) + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const DailyReportRegenerateFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const { days } = useDayViews();
  const project = ctx.project!;
  const target = days.find(d => d.date === ctx.picks.dayDate) ?? days[0];
  useEffect(() => {
    if (!target) return;
    ctx.select({ kind: 'day', id: target.date, label: `DAY ${target.chronoDay}` });
    return () => ctx.select(undefined);
  }, [ctx.select, target?.date, target?.chronoDay]);
  if (!target) return <NoProductionDays />;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  // The live snapshot comes from the real day; the saved preview report is the
  // same snapshot with one planned call moved an hour earlier, so the studio
  // always shows a real Updated group built from this project's data.
  const live = createDailyReport(project, target, {
    id: `lab-regenerate-${target.date}`,
    createdAt: new Date().toISOString(),
    activeVersion,
    activeCalendarVersion,
  });
  const baseline = live.baseline;
  const crewIdx = baseline.crew.findIndex(c => !!c.plannedCall);
  const sceneIdx = baseline.scenes.findIndex(s => !!s.callTime);
  const castIdx = baseline.cast.findIndex(c => !!c.plannedCall);
  const savedBaseline = crewIdx >= 0
    ? { ...baseline, crew: baseline.crew.map((c, i) => i === crewIdx ? { ...c, plannedCall: shiftClock(c.plannedCall, 60) } : c) }
    : sceneIdx >= 0
      ? { ...baseline, scenes: baseline.scenes.map((s, i) => i === sceneIdx ? { ...s, callTime: shiftClock(s.callTime, 60) } : s) }
      : castIdx >= 0
        ? { ...baseline, cast: baseline.cast.map((c, i) => i === castIdx ? { ...c, plannedCall: shiftClock(c.plannedCall, 60) } : c) }
        : baseline.generalCall
          ? { ...baseline, generalCall: shiftClock(baseline.generalCall, 60) }
          : baseline;
  const existing = findDailyReportForDay(project, target);
  const saved = {
    ...live,
    id: existing?.id ?? `lab-saved-${target.date}`,
    baseline: savedBaseline,
    actuals: existing?.actuals ?? (baseline.generalCall ? { day: { call: baseline.generalCall } } : {}),
  };
  return (
    <RegenerateReportModal
      report={saved}
      current={live}
      locked={false}
      onClose={ctx.close}
      onApply={() => ctx.close()}
    />
  );
};

const DailyReportHistoryFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const project = ctx.project!;
  const reports = project.dailyReports || [];
  const first = reports[0];
  const firstId = first?.id;
  const firstLabel = first ? `${first.baseline.dayLabel} · ${first.baseline.date}` : '';
  useEffect(() => {
    if (!firstId) return;
    ctx.select({ kind: 'report', id: firstId, label: firstLabel });
    return () => ctx.select(undefined);
  }, [ctx.select, firstId, firstLabel]);
  return (
    <ReportHistoryModal
      reports={reports}
      onClose={ctx.close}
      onSelect={() => ctx.close()}
    />
  );
};

const DailyReportBreakFactsFixture: React.FC<{ ctx: FixtureContext }> = ({ ctx }) => {
  const { days } = useDayViews();
  const project = ctx.project!;
  const target = days.find(d => d.date === ctx.picks.dayDate) ?? days[0];
  const existing = target ? findDailyReportForDay(project, target) : undefined;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  useEffect(() => {
    if (!target) return;
    ctx.select({ kind: 'day', id: target.date, label: `DAY ${target.chronoDay}` });
    return () => ctx.select(undefined);
  }, [ctx.select, target?.date, target?.chronoDay]);

  // When the day has no saved report yet, render the real modal against a
  // local draft preview with sample break facts (nothing is written to the
  // project). Saves patch the local preview through the canonical actuals
  // normalizer so every field and reset behaves exactly like the live grid.
  const demo = useMemo<DailyReport | null>(() => {
    if (!target || existing) return null;
    const base = createDailyReport(project, target, {
      id: `lab-break-facts-${target.date}`,
      createdAt: new Date().toISOString(),
      activeVersion,
      activeCalendarVersion,
    });
    return {
      ...base,
      actuals: {
        day: {
          ...(base.baseline.generalCall ? { call: base.baseline.generalCall } : {}),
          lunch: {
            kind: 'minutes',
            minutes: 45,
            start: '12:05',
            end: '12:50',
            interrupted: true,
            interruptionMinutes: 10,
            additionalBreaks: [
              { id: 'lab-extra-break-1', label: 'Coffee', minutes: 15, start: '10:00', end: '10:15' },
            ],
            reason: 'Camera setup overran',
            note: 'Second unit resumed at 13:00',
          },
        },
      },
    };
  }, [target, existing, project, activeVersion, activeCalendarVersion]);
  const [localReport, setLocalReport] = useState<DailyReport | null>(demo);
  useEffect(() => { setLocalReport(demo); }, [demo]);

  const dispatch = useCallback<React.Dispatch<Action>>(action => {
    if (!existing && localReport && action.type === 'SET_DAILY_REPORT_ACTUAL' && action.payload.reportId === localReport.id) {
      const next = applyDailyReportActual(
        localReport.actuals,
        action.payload.scope,
        action.payload.targetId,
        action.payload.field,
        action.payload.value,
      );
      if (next.changed) setLocalReport({ ...localReport, actuals: next.actuals });
      return;
    }
    ctx.dispatch(action);
  }, [existing, localReport, ctx.dispatch]);

  if (!target) return <NoProductionDays />;
  const report = existing ?? localReport;
  if (!report) return <NoProductionDays />;
  return (
    <BreakFactsModal
      report={report}
      baseline={report.baseline}
      scope="day"
      subject={`${report.baseline.dayLabel || target.label} · Day summary`}
      dispatch={dispatch}
      onClose={ctx.close}
    />
  );
};

export const render: Record<Id, SurfaceRender> = {
  'production-details': ctx => <ProductionDetailsModal onClose={ctx.close} />,
  'copy-day': ctx => <CopyDayFixture ctx={ctx} />,
  'call-times': ctx => <CallTimesSettingsModal onClose={ctx.close} />,
  'crew-add': ctx => <CrewAddFixture ctx={ctx} />,
  'daily-report-start': ctx => <DailyReportStartFixture ctx={ctx} />,
  'daily-report-regenerate': ctx => <DailyReportRegenerateFixture ctx={ctx} />,
  'daily-report-history': ctx => <DailyReportHistoryFixture ctx={ctx} />,
  'daily-report-break-facts': ctx => <DailyReportBreakFactsFixture ctx={ctx} />,
};
