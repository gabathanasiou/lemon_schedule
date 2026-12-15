import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Dispatch } from 'react';
import { ClipboardList, Clock, Package, Users } from 'lucide-react';
import type { Project, ReportDesign } from '../../../../types';
import type { Action } from '../../../../store/reducer';
import type { DayView } from '../../../../lib/dayView';
import {
  buildDailyReportBaseline, createDailyReport, dailyReportPlanSignature,
  findDailyReportForDay, formatDailyReportCapturedAt,
} from '../../../../lib/dailyReport';
import { dailyReportDesigns } from '../../../../lib/dailyReportTemplate';
import { formatDateShort, formatDuration, generateUUID } from '../../../../lib/utils';
import { useSaveReportDesign } from '../../../reports/useSaveReportDesign';
import DaySectionCard from '../DaySectionCard';
import Button from '../../../Button';
import { ReportsMenu } from '../../../ReportsMenu';
import DailyReportStartModal from './DailyReportStartModal';
import DailyReportSummaryCard from './DailyReportSummaryCard';
import DailyReportCrewSection from './DailyReportCrewSection';
import DailyReportCastResources from './DailyReportCastResources';

const STATUS_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';
const DRAFT_PILL = 'inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800';

function capturedClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export interface DailyReportPageProps {
  day: DayView;
  project: Project;
  dispatch: Dispatch<Action>;
  locked: boolean;
  headerTarget?: HTMLElement | null;
  dayPickerTarget?: HTMLElement | null;
  dayPickerNode?: React.ReactNode;
  onPrintDesign?: (design: ReportDesign) => void;
  /** Local pop-out header only (the main window owns the toolbar switcher). */
  onBackToManager?: () => void;
}

/**
 * RM-361 Wave 0 — entry-only Daily Report surface attached to the Day Manager
 * day workspace. Preview is read-only; Start gates the immutable baseline and
 * creates a Draft; edits are sparse actuals through narrow store actions.
 * No embedded designer, print-layout switch or new top-level tab.
 */
const DailyReportPage: React.FC<DailyReportPageProps> = ({
  day, project, dispatch, locked, headerTarget, dayPickerTarget, dayPickerNode, onPrintDesign, onBackToManager,
}) => {
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  const report = useMemo(() => findDailyReportForDay(project, day), [project, day]);
  const baseline = useMemo(
    () => report?.baseline ?? buildDailyReportBaseline(project, day),
    [report, project, day],
  );
  const { saveReportDesign } = useSaveReportDesign();
  const scrollRef = useRef<HTMLDivElement>(null);
  const startSigRef = useRef('');
  const [startOpen, setStartOpen] = useState(false);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);

  useEffect(() => {
    setStartOpen(false);
    setStaleNotice(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [day.sectionIndex, day.date]);

  // A Draft created in another window / undo can arrive while the modal is
  // open — close the now-meaningless confirmation.
  useEffect(() => {
    if (report && startOpen) setStartOpen(false);
  }, [report?.id, startOpen]);

  const openStart = useCallback(() => {
    if (locked || report) return;
    startSigRef.current = dailyReportPlanSignature(project, day, activeVersion, activeCalendarVersion);
    setStaleNotice(null);
    setStartOpen(true);
  }, [locked, report, project, day, activeVersion, activeCalendarVersion]);

  const confirmStart = useCallback(() => {
    if (locked || report) return;
    const signature = dailyReportPlanSignature(project, day, activeVersion, activeCalendarVersion);
    if (signature !== startSigRef.current) {
      startSigRef.current = signature;
      setStaleNotice('The plan changed since you opened this confirmation — review the updated preview and confirm again.');
      return;
    }
    const next = createDailyReport(project, day, {
      id: generateUUID(),
      createdAt: new Date().toISOString(),
      activeVersion,
      activeCalendarVersion,
    });
    dispatch({ type: 'START_DAILY_REPORT', payload: { report: next } });
    setStartOpen(false);
    setStaleNotice(null);
  }, [locked, report, project, day, activeVersion, activeCalendarVersion, dispatch]);

  const scope = `day:${day.sectionIndex}:report:${report?.id ?? 'preview'}`;
  const gridProps = { baseline, scope, report, dispatch, readOnly: locked || !report };

  const plannedLunch = baseline.plannedLunchMin != null ? formatDuration(baseline.plannedLunchMin) : 'No lunch';
  const crewDepts = useMemo(() => new Set(baseline.crew.map(c => c.dept)).size, [baseline.crew]);
  const versionBits = [activeVersion?.name, activeCalendarVersion?.name].filter(Boolean).join(' · ');
  const designs = useMemo(() => dailyReportDesigns(project), [project]);

  const headerControls = (
    <div className="flex items-center gap-2" data-daily-report-controls>
      <span className={report ? DRAFT_PILL : STATUS_PILL} data-daily-report-status>{report ? 'Draft' : 'Preview'}</span>
      {report && (
        <>
          <span className="hidden lg:inline text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-plan>
            Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId} · captured {capturedClock(report.createdAt)}
          </span>
          <ReportsMenu
            designs={designs}
            onPrintDesign={onPrintDesign}
            onSaveDesign={design => { void saveReportDesign(design); }}
            readOnly={locked}
          />
        </>
      )}
    </div>
  );

  return (
    <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {headerTarget ? createPortal(headerControls, headerTarget) : (
        <header className="shrink-0 bg-[var(--ui-panel-bg)] border-b border-[color:var(--ui-border)] px-3 py-2">
          <div className="flex items-center gap-2 flex-wrap">
            {onBackToManager && (
              <Button variant="subtle" theme="light" onClick={onBackToManager}>Day Manager</Button>
            )}
            {!dayPickerTarget && dayPickerNode}
            {headerControls}
          </div>
        </header>
      )}
      {dayPickerTarget && dayPickerNode ? createPortal(dayPickerNode, dayPickerTarget) : null}

      <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto bg-[var(--ui-card-band)] p-4" data-daily-report-scroll>
        <div key={scope} className="mx-auto w-full max-w-6xl space-y-3" data-daily-report data-daily-report-mode={report ? 'draft' : 'preview'}>
          {!report ? (
              <section className="rounded-xl border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shadow-sm overflow-hidden" data-daily-report-preview>
                <div className="p-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={STATUS_PILL}>Preview</span>
                      <h2 className="text-sm font-semibold text-[color:var(--ui-text-strong)]">
                        Daily Report — {day.label} · {formatDateShort(day.date)}
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)] max-w-2xl">
                      This is today&rsquo;s plan, not a saved report yet. Starting the report freezes this snapshot before you record actuals.
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-source>
                      {versionBits && <span>{versionBits}</span>}
                      <span>{day.crew.length} crew</span>
                      <span>{day.cast.length} cast</span>
                      <span>{baseline.elements.length} called elements</span>
                      <span>{day.scenes.length} scenes</span>
                    </div>
                  </div>
                  <div className="shrink-0 flex flex-col items-start md:items-end gap-1">
                    <Button
                      variant="primary"
                      theme="light"
                      icon={<ClipboardList className="w-3.5 h-3.5" />}
                      disabled={locked}
                      onClick={openStart}
                      data-daily-report-start
                      title={locked ? 'View only — editing is locked' : 'Freeze this plan and start a Draft report'}
                    >
                      Start daily report
                    </Button>
                    {locked && (
                      <span className="text-[10px] text-[color:var(--ui-text-faint)]" data-daily-report-locked>
                        View only — starting and editing are locked.
                      </span>
                    )}
                  </div>
                </div>
              </section>
          ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]" data-daily-report-banner>
                <span className={DRAFT_PILL}>Draft</span>
                <span>
                  Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId}
                  {report.source.calendarVersionName ? ` · ${report.source.calendarVersionName}` : ''}
                  {' '}· captured {formatDailyReportCapturedAt(report.createdAt)}
                </span>
                <span className="text-[color:var(--ui-text-faint)]">Baseline frozen — later schedule edits don&rsquo;t change it.</span>
                {locked && <span className="text-[color:var(--ui-text-faint)]" data-daily-report-locked>View only — editing is locked.</span>}
              </div>
          )}

          <DaySectionCard
            {...fixedCard}
            title={report ? 'Day summary' : 'Plan preview'}
            icon={<Clock className="w-3.5 h-3.5" />}
            summary={`${baseline.generalCall} – ${baseline.plannedWrap || '—'} planned · ${plannedLunch} lunch`}
            data-section="daily-report-summary"
          >
            <DailyReportSummaryCard {...gridProps} />
          </DaySectionCard>

          <DaySectionCard
            {...fixedCard}
            title={report ? 'Crew report' : 'Crew'}
            icon={<Users className="w-3.5 h-3.5" />}
            summary={baseline.crew.length > 0 ? `${baseline.crew.length} crew · ${crewDepts} dept${crewDepts !== 1 ? 's' : ''}` : 'No crew assigned'}
            data-section="daily-report-crew"
          >
            <DailyReportCrewSection {...gridProps} />
          </DaySectionCard>

          <DaySectionCard
            {...fixedCard}
            title="Cast & called elements"
            icon={<Package className="w-3.5 h-3.5" />}
            summary={`${baseline.cast.length} cast · ${baseline.elements.length} called elements · ${baseline.scenes.length} scenes`}
            data-section="daily-report-elements"
          >
            <DailyReportCastResources baseline={baseline} project={project} scope={scope} />
          </DaySectionCard>

          {report && (
              <p className="text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-prototype-note>
                Wave 0 prototype: Draft actuals cover day times, lunch and crew inheritance. Confirmation/corrections, cast/resource actuals, pay/OT terms and cost visibility are intentionally not in this slice.
              </p>
          )}
        </div>
      </div>

      {startOpen && (
        <DailyReportStartModal
          day={day}
          scheduleVersionName={activeVersion?.name}
          calendarVersionName={activeCalendarVersion?.name}
          staleNotice={staleNotice}
          onClose={() => { setStartOpen(false); setStaleNotice(null); }}
          onConfirm={confirmStart}
        />
      )}
    </div>
  );
};

const fixedCard = { collapsible: false, collapsed: false, onToggle: () => {} };

export default DailyReportPage;
