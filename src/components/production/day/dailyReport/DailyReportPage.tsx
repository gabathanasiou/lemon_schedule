import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Dispatch } from 'react';
import { ArrowLeft, ClipboardList, Clock, History as HistoryIcon, Package, TriangleAlert, Truck, Users } from 'lucide-react';
import type { DailyReport, Project, ReportDesign } from '../../../../types';
import type { Action } from '../../../../store/reducer';
import type { DayView } from '../../../../lib/dayView';
import {
  buildDailyReportBaseline, createDailyReport, dailyReportPlanSignature,
  findDailyReportForDay, formatDailyReportCapturedAt,
} from '../../../../lib/dailyReport';
import { dailyReportDesigns } from '../../../../lib/dailyReportTemplate';
import { productionDayId } from '../../../../lib/dailyReportIdentity';
import { formatDateShort, formatDuration, generateUUID } from '../../../../lib/utils';
import { useSaveReportDesign } from '../../../reports/useSaveReportDesign';
import DaySectionCard from '../DaySectionCard';
import Button from '../../../Button';
import { ReportsMenu } from '../../../ReportsMenu';
import DailyReportStartModal from './DailyReportStartModal';
import ReportHistoryModal from './ReportHistoryModal';
import RegenerateReportModal from './RegenerateReportModal';
import DailyReportSummaryCard from './DailyReportSummaryCard';
import DailyReportCrewSection from './DailyReportCrewSection';
import DailyReportResourcesSection from './DailyReportResourcesSection';
import DailyReportCastResources from './DailyReportCastResources';
import DailyReportTurnaroundCard from './DailyReportTurnaroundCard';

const STATUS_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';
const DRAFT_PILL = 'inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800';

function capturedClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function sameReportSource(saved: DailyReport['source'], live: DailyReport['source']): boolean {
  return saved.scheduleVersionId === live.scheduleVersionId
    && saved.calendarVersionId === live.calendarVersionId
    && saved.governingRowId === live.governingRowId
    && saved.sectionIndex === live.sectionIndex
    && saved.date === live.date
    && saved.dayLabel === live.dayLabel
    && (!saved.productionDayId || !live.productionDayId || saved.productionDayId === live.productionDayId);
}

export interface DailyReportPageProps {
  day?: DayView | null;
  project: Project;
  dispatch: Dispatch<Action>;
  locked: boolean;
  headerTarget?: HTMLElement | null;
  dayPickerTarget?: HTMLElement | null;
  dayPickerNode?: React.ReactNode;
  onPrintDesign?: (design: ReportDesign) => void;
  /** Local pop-out header only (the main window owns the toolbar switcher). */
  onBackToManager?: () => void;
  /** Captured report selected from History (used even when no live day exists). */
  capturedReport?: DailyReport | null;
  onBackFromCaptured?: () => void;
  /** Live production days (from the Day Manager's day views) used for the
   *  turnaround card's next planned call lookup. Optional for other call sites. */
  days?: readonly DayView[];
}

/**
 * RM-361 Daily Report surface attached to the Day Manager day workspace.
 * Preview is read-only; Start gates the immutable baseline and creates a
 * Draft; edits are sparse actuals through narrow store actions. History opens
 * captured reports read-only (including when the live day no longer exists),
 * and Regenerate compares the saved plan with the current day without writing.
 * No embedded designer, print-layout switch or new top-level tab.
 */
const DailyReportPage: React.FC<DailyReportPageProps> = ({
  day, project, dispatch, locked, headerTarget, dayPickerTarget, dayPickerNode, onPrintDesign, onBackToManager,
  capturedReport, onBackFromCaptured, days,
}) => {
  const liveDay = day ?? null;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId);
  const activeCalendarVersion = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId);
  const liveReport = useMemo(
    () => (liveDay ? findDailyReportForDay(project, liveDay) : undefined),
    [project, liveDay],
  );
  const { saveReportDesign } = useSaveReportDesign();
  const scrollRef = useRef<HTMLDivElement>(null);
  const startSigRef = useRef('');
  const regenerateGuardRef = useRef<{ reportId: string; revision: number; planSignature: string } | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewedHistory, setViewedHistory] = useState<DailyReport | null>(null);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [regenerateNotice, setRegenerateNotice] = useState<string | null>(null);

  const externalCaptured = capturedReport ?? null;
  const captured = externalCaptured ?? viewedHistory;
  const isCaptured = !!captured;
  const report = captured ?? liveReport;
  const baseline = useMemo(
    () => report?.baseline ?? (liveDay ? buildDailyReportBaseline(project, liveDay) : null),
    [report, project, liveDay],
  );

  useEffect(() => {
    setStartOpen(false);
    setStaleNotice(null);
    setHistoryOpen(false);
    setViewedHistory(null);
    setRegenerateOpen(false);
    setRegenerateNotice(null);
    regenerateGuardRef.current = null;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [liveDay?.sectionIndex, liveDay?.date]);

  // A Draft created in another window / undo can arrive while the modal is
  // open — close the now-meaningless confirmation.
  useEffect(() => {
    if (liveReport && startOpen) setStartOpen(false);
  }, [liveReport?.id, startOpen]);

  // If the live report disappears while the comparison is open (undo, delete,
  // peer race), close the stale modal.
  useEffect(() => {
    if (regenerateOpen && (!liveReport || isCaptured)) {
      setRegenerateOpen(false);
      regenerateGuardRef.current = null;
    }
  }, [regenerateOpen, liveReport?.id, isCaptured]);

  const planSignature = useMemo(
    () => (liveDay ? dailyReportPlanSignature(project, liveDay, activeVersion, activeCalendarVersion) : ''),
    [project, liveDay, activeVersion, activeCalendarVersion],
  );
  const liveDayId = liveDay ? productionDayId(liveDay) ?? '' : '';
  const liveGoverningRowId = liveDay?.daybreakRow?.id ?? '';
  const liveSectionIndex = liveDay?.sectionIndex ?? -1;
  const livePlanSignature = `${planSignature}|${liveDayId}|${liveGoverningRowId}|${liveSectionIndex}`;

  // Actor-side snapshot of the CURRENT live plan for the regenerate preview.
  // The memo keys mirror every resolved plan/source input createDailyReport
  // reads, so the snapshot stays stable while the live plan is unchanged even
  // when the project object changes for unrelated actuals edits.
  const current = useMemo<DailyReport | null>(() => {
    if (!liveReport || !liveDay) return null;
    return createDailyReport(project, liveDay, {
      id: liveReport.id,
      createdAt: liveReport.createdAt,
      activeVersion,
      activeCalendarVersion,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    livePlanSignature, liveDayId, liveGoverningRowId, liveSectionIndex,
    liveReport?.id, liveReport?.createdAt,
    activeVersion?.id, activeVersion?.name,
    activeCalendarVersion?.id, activeCalendarVersion?.name,
  ]);

  const planChanged = useMemo(() => {
    if (!liveReport || !current) return false;
    return JSON.stringify(liveReport.baseline) !== JSON.stringify(current.baseline)
      || !sameReportSource(liveReport.source, current.source);
  }, [liveReport, current]);

  // Keep the apply-time guard in step with the comparison the modal is showing:
  // the modal itself blocks apply and asks for re-review whenever this signature
  // changes; this ref catches a stale apply before the next render commits.
  useEffect(() => {
    if (!regenerateOpen || !liveReport || isCaptured) return;
    regenerateGuardRef.current = {
      reportId: liveReport.id,
      revision: liveReport.revision,
      planSignature: livePlanSignature,
    };
  }, [regenerateOpen, liveReport, isCaptured, livePlanSignature]);

  const openHistory = useCallback(() => setHistoryOpen(true), []);

  const selectHistoryReport = useCallback((selected: DailyReport) => {
    setHistoryOpen(false);
    setViewedHistory(selected);
    setStartOpen(false);
    setStaleNotice(null);
    setRegenerateOpen(false);
    setRegenerateNotice(null);
    regenerateGuardRef.current = null;
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const backFromCaptured = useCallback(() => {
    if (externalCaptured) {
      onBackFromCaptured?.();
      return;
    }
    setViewedHistory(null);
    setRegenerateOpen(false);
    setRegenerateNotice(null);
    regenerateGuardRef.current = null;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [externalCaptured, onBackFromCaptured]);

  const openStart = useCallback(() => {
    if (locked || liveReport || isCaptured || !liveDay) return;
    startSigRef.current = dailyReportPlanSignature(project, liveDay, activeVersion, activeCalendarVersion);
    setStaleNotice(null);
    setStartOpen(true);
  }, [locked, liveReport, isCaptured, project, liveDay, activeVersion, activeCalendarVersion]);

  const confirmStart = useCallback(() => {
    if (locked || liveReport || isCaptured || !liveDay) return;
    const signature = dailyReportPlanSignature(project, liveDay, activeVersion, activeCalendarVersion);
    if (signature !== startSigRef.current) {
      startSigRef.current = signature;
      setStaleNotice('The plan changed since you opened this confirmation — review the updated preview and confirm again.');
      return;
    }
    const next = createDailyReport(project, liveDay, {
      id: generateUUID(),
      createdAt: new Date().toISOString(),
      activeVersion,
      activeCalendarVersion,
    });
    dispatch({ type: 'START_DAILY_REPORT', payload: { report: next } });
    setStartOpen(false);
    setStaleNotice(null);
  }, [locked, liveReport, isCaptured, project, liveDay, activeVersion, activeCalendarVersion, dispatch]);

  const openRegenerate = useCallback(() => {
    if (!liveReport || !current || !liveDay || isCaptured) return;
    regenerateGuardRef.current = {
      reportId: liveReport.id,
      revision: liveReport.revision,
      planSignature: livePlanSignature,
    };
    setRegenerateNotice(null);
    setRegenerateOpen(true);
  }, [liveReport, current, liveDay, isCaptured, livePlanSignature]);

  const applyRegenerate = useCallback((mode: 'keep' | 'fresh') => {
    if (locked || !liveReport || !current || !liveDay || isCaptured) return;
    const guard = regenerateGuardRef.current;
    const reportStale = !guard || guard.reportId !== liveReport.id || guard.revision !== liveReport.revision;
    const planStale = !guard || guard.planSignature !== livePlanSignature;
    if (reportStale || planStale) {
      regenerateGuardRef.current = {
        reportId: liveReport.id,
        revision: liveReport.revision,
        planSignature: livePlanSignature,
      };
      setRegenerateOpen(false);
      setRegenerateNotice(reportStale
        ? 'This report changed while you were reviewing it — open Review changes again to compare the latest revision.'
        : 'The plan changed while you were reviewing it — open Review changes again to compare the updated plan.');
      return;
    }
    const { history: _history, ...expectedReport } = liveReport;
    dispatch({
      type: 'REGENERATE_DAILY_REPORT',
      payload: { reportId: liveReport.id, expectedReport, current, mode },
    });
    setRegenerateOpen(false);
    regenerateGuardRef.current = null;
    setRegenerateNotice(null);
  }, [locked, liveReport, current, liveDay, isCaptured, livePlanSignature, dispatch]);

  const crewDepts = useMemo(() => new Set((baseline?.crew || []).map(c => c.dept)).size, [baseline]);
  const resourceCategories = useMemo(
    () => new Set((baseline?.resources || []).map(r => r.category)).size,
    [baseline],
  );
  const designs = useMemo(() => dailyReportDesigns(project), [project]);
  const historyCount = (project.dailyReports || []).length;

  if (!baseline) return null;

  const scope = isCaptured && report
    ? `history:${report.id}:rev:${report.revision}`
    : `day:${liveDay?.sectionIndex ?? 'none'}:report:${liveReport?.id ?? 'preview'}:rev:${liveReport?.revision ?? 0}`;
  const gridProps = { baseline, scope, report, dispatch, readOnly: isCaptured || locked || !report };

  const plannedLunch = baseline.plannedLunchMin != null ? formatDuration(baseline.plannedLunchMin) : 'No lunch';
  const versionBits = [activeVersion?.name, activeCalendarVersion?.name].filter(Boolean).join(' · ');
  const mode = isCaptured ? 'history' : report ? 'draft' : 'preview';
  const resourceCount = (baseline.resources || []).length;
  const removedResourceCount = (report?.actuals?.removedResources || []).length;
  const hasResourceSection = resourceCount > 0 || removedResourceCount > 0;
  const resourceSummary = resourceCount > 0
    ? `${resourceCount} resource${resourceCount !== 1 ? 's' : ''}${resourceCategories > 0 ? ` · ${resourceCategories} categor${resourceCategories !== 1 ? 'ies' : 'y'}` : ''}${removedResourceCount > 0 ? ` · ${removedResourceCount} removed` : ''}`
    : `${removedResourceCount} removed from current plan`;

  const headerControls = (
    <div className="flex items-center gap-2 flex-wrap" data-daily-report-controls>
      {isCaptured && (
        <Button
          variant="subtle"
          theme="light"
          icon={<ArrowLeft className="w-3.5 h-3.5" />}
          onClick={backFromCaptured}
          data-daily-report-history-back
          title="Back to the live report"
        >
          Back
        </Button>
      )}
      <span className={!isCaptured && report ? DRAFT_PILL : STATUS_PILL} data-daily-report-status>
        {isCaptured ? 'History' : report ? 'Draft' : 'Preview'}
      </span>
      {report && !isCaptured && (
        <>
          <span className="hidden lg:inline text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-plan>
            Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId} · Rev {report.revision} · captured {capturedClock(report.createdAt)}
          </span>
          <ReportsMenu
            designs={designs}
            onPrintDesign={onPrintDesign}
            onSaveDesign={design => { void saveReportDesign(design); }}
            readOnly={locked}
            onHistory={openHistory}
            historyCount={historyCount}
            onRegenerate={openRegenerate}
          />
        </>
      )}
      {!report && !isCaptured && (
        <Button
          variant="subtle"
          theme="light"
          icon={<HistoryIcon className="w-3.5 h-3.5" />}
          onClick={openHistory}
          data-daily-report-history-open
          title="Open saved daily reports read-only"
        >
          History{historyCount > 0 ? ` (${historyCount})` : ''}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
      {headerTarget ? createPortal(headerControls, headerTarget) : (
        <header className="shrink-0 bg-[var(--ui-panel-bg)] border-b border-[color:var(--ui-border)] px-3 py-2">
          <div className="flex items-center gap-2 flex-wrap">
            {onBackToManager && !isCaptured && (
              <Button variant="subtle" theme="light" onClick={onBackToManager}>Day Manager</Button>
            )}
            {!dayPickerTarget && dayPickerNode}
            {headerControls}
          </div>
        </header>
      )}
      {dayPickerTarget && dayPickerNode ? createPortal(dayPickerNode, dayPickerTarget) : null}

      <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto bg-[var(--ui-card-band)] p-4" data-daily-report-scroll>
        <div key={scope} className="mx-auto w-full max-w-6xl space-y-3" data-daily-report data-daily-report-mode={mode} data-daily-report-readonly={isCaptured ? 'true' : undefined}>
          {!report ? (
            liveDay && (
              <section className="rounded-xl border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shadow-sm overflow-hidden" data-daily-report-preview>
                <div className="p-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={STATUS_PILL}>Preview</span>
                      <h2 className="text-sm font-semibold text-[color:var(--ui-text-strong)]">
                        Daily Report — {liveDay.label} · {formatDateShort(liveDay.date)}
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)] max-w-2xl">
                      This is today&rsquo;s plan, not a saved report yet. Starting the report freezes this snapshot before you record actuals.
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-source>
                      {versionBits && <span>{versionBits}</span>}
                      <span>{liveDay.crew.length} crew</span>
                      <span>{liveDay.cast.length} cast</span>
                      <span>{baseline.elements.length} called elements</span>
                      <span>{liveDay.scenes.length} scenes</span>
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
            )
          ) : isCaptured ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]" data-daily-report-banner data-daily-report-captured>
              <span className={STATUS_PILL}>Read-only</span>
              <span>
                {report.baseline.dayLabel || report.source.dayLabel}
                {report.baseline.date || report.source.date ? ` · ${formatDateShort(report.baseline.date || report.source.date)}` : ''}
                {' '}· Rev {report.revision}
                {report.createdAt ? ` · captured ${formatDailyReportCapturedAt(report.createdAt)}` : ''}
              </span>
              <span className="text-[color:var(--ui-text-faint)]">History snapshot — read-only. Captured plan and actuals are shown as saved.</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]" data-daily-report-banner>
              <span className={DRAFT_PILL}>Draft</span>
              <span>
                Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId}
                {report.source.calendarVersionName ? ` · ${report.source.calendarVersionName}` : ''}
                {' '}· Rev {report.revision} · captured {formatDailyReportCapturedAt(report.createdAt)}
              </span>
              <span className="text-[color:var(--ui-text-faint)]">Baseline frozen — later schedule edits don&rsquo;t change it.</span>
              {locked && <span className="text-[color:var(--ui-text-faint)]" data-daily-report-locked>View only — editing is locked.</span>}
            </div>
          )}

          {!isCaptured && report && planChanged && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
              data-daily-report-plan-changed
            >
              <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
              <span className="font-semibold">Plan changed</span>
              <span>The live day no longer matches this report&rsquo;s saved plan.</span>
              <Button
                variant="subtle"
                theme="light"
                onClick={openRegenerate}
                data-daily-report-review-changes
              >
                Review changes
              </Button>
            </div>
          )}

          {!isCaptured && report && regenerateNotice && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
              data-daily-report-regenerate-notice
            >
              <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{regenerateNotice}</span>
              <Button variant="subtle" theme="light" onClick={openRegenerate} data-daily-report-review-changes>
                Review changes
              </Button>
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

          {hasResourceSection && (
            <DaySectionCard
              {...fixedCard}
              title="Called resources"
              icon={<Truck className="w-3.5 h-3.5" />}
              summary={resourceSummary}
              data-section="daily-report-resources"
            >
              <DailyReportResourcesSection {...gridProps} project={project} />
            </DaySectionCard>
          )}

          {!isCaptured && (
            <DaySectionCard
              {...fixedCard}
              title="Turnaround"
              icon={<Clock className="w-3.5 h-3.5" />}
              summary={report ? 'Reported wrap → earliest next call' : 'Available once the report starts'}
              data-section="daily-report-turnaround"
            >
              <DailyReportTurnaroundCard
                report={report}
                days={days}
                timezone={project.productionInfo?.timezone}
                readOnly={isCaptured || locked || !report}
                scope={`${scope}:turnaround`}
              />
            </DaySectionCard>
          )}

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
              Wave 0 prototype: Draft actuals cover day times, lunch, crew inheritance and called-resource facts. Confirmation/corrections, cast actuals, pay/OT terms and cost visibility are intentionally not in this slice.
            </p>
          )}
        </div>
      </div>

      {startOpen && liveDay && !isCaptured && (
        <DailyReportStartModal
          day={liveDay}
          scheduleVersionName={activeVersion?.name}
          calendarVersionName={activeCalendarVersion?.name}
          staleNotice={staleNotice}
          onClose={() => { setStartOpen(false); setStaleNotice(null); }}
          onConfirm={confirmStart}
        />
      )}
      {historyOpen && (
        <ReportHistoryModal
          reports={project.dailyReports || []}
          onClose={() => setHistoryOpen(false)}
          onSelect={selectHistoryReport}
        />
      )}
      {regenerateOpen && liveReport && current && !isCaptured && (
        <RegenerateReportModal
          report={liveReport}
          current={current}
          locked={locked}
          onClose={() => { setRegenerateOpen(false); regenerateGuardRef.current = null; }}
          onApply={applyRegenerate}
        />
      )}
    </div>
  );
};

const fixedCard = { collapsible: false, collapsed: false, onToggle: () => {} };

export default DailyReportPage;
