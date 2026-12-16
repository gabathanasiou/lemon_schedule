import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Dispatch } from 'react';
import { ArrowLeft, ClipboardList, Clock, History as HistoryIcon, Package, Truck, Users, Wallet } from 'lucide-react';
import type { DailyReport, Project, ReportDesign } from '../../../../types';
import type { Action } from '../../../../store/reducer';
import type { DayView } from '../../../../lib/dayView';
import {
  buildDailyReportBaseline, createDailyReport, dailyReportPlanSignature, findDailyReportForDay,
} from '../../../../lib/dailyReport';
import { productionDayId } from '../../../../lib/dailyReportIdentity';
import { reportedPayRows } from '../../../../lib/dailyReportRevisions';
import { removedReportCast } from '../../../../lib/dailyReportRegeneration';
import { starterPayProfiles } from '../../../../lib/payProfiles';
import { formatDateShort, formatDuration, generateUUID } from '../../../../lib/utils';
import { useSaveReportDesign } from '../../../reports/useSaveReportDesign';
import DaySectionCard from '../DaySectionCard';
import Button from '../../../Button';
import { DailyReportPrintMenu } from './DailyReportPrintMenu';
import DailyReportStartModal from './DailyReportStartModal';
import ReportHistoryModal from './ReportHistoryModal';
import RegenerateReportModal from './RegenerateReportModal';
import { ReportReviewModal } from './ReportReviewModal';
import {
  DailyReportPlanNotices, DailyReportStatusBanner, capturedClock, correctionReasonOf,
  isReportConfirmed, reportStatusPresentation,
} from './DailyReportLifecycle';
import DailyReportSummaryCard from './DailyReportSummaryCard';
import DailyReportCrewSection from './DailyReportCrewSection';
import DailyReportResourcesSection from './DailyReportResourcesSection';
import DailyReportCastResources from './DailyReportCastResources';
import DailyReportTurnaroundCard from './DailyReportTurnaroundCard';
import { PayProfilesModal } from '../pay/PayProfilesModal';
import { PayAgreementsModal } from '../pay/PayAgreementsModal';
import ReportPaySection from '../pay/ReportPaySection';
import { PayAssignmentModal } from '../pay/PayAssignmentModal';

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
export const DailyReportPage: React.FC<DailyReportPageProps> = ({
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
  const [payProfilesOpen, setPayProfilesOpen] = useState(false);
  const [payAgreementsOpen, setPayAgreementsOpen] = useState(false);
  const [payAssignmentKey, setPayAssignmentKey] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const externalCaptured = capturedReport ?? null;
  const captured = externalCaptured ?? viewedHistory;
  const isCaptured = !!captured;
  const report = captured ?? liveReport;
  const { reportConfirmed, correctionReason, confirmation, stateLabel, statusPillClass, statusPillLabel } =
    reportStatusPresentation(report, isCaptured);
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
    setPayProfilesOpen(false);
    setPayAgreementsOpen(false);
    setPayAssignmentKey(null);
    setReviewOpen(false);
    regenerateGuardRef.current = null;
    scrollRef.current?.scrollTo({ top: 0 });
  }, [liveDay?.sectionIndex, liveDay?.date]);

  // Switching reports (live day, draft revision, captured history or back)
  // must never leave an assignment editor or review modal open against another report.
  useEffect(() => {
    setPayProfilesOpen(false);
    setPayAgreementsOpen(false);
    setPayAssignmentKey(null);
    setReviewOpen(false);
  }, [report?.id, report?.revision, report?.status, isCaptured]);

  // A Draft created in another window / undo can arrive while the modal is
  // open — close the now-meaningless confirmation.
  useEffect(() => {
    if (liveReport && startOpen) setStartOpen(false);
  }, [liveReport?.id, startOpen]);

  // If the live report disappears or becomes confirmed while the comparison is open
  // (undo, delete, peer race), close the stale modal.
  useEffect(() => {
    if (regenerateOpen && (!liveReport || isCaptured || isReportConfirmed(liveReport))) {
      setRegenerateOpen(false);
      regenerateGuardRef.current = null;
    }
  }, [regenerateOpen, liveReport?.id, liveReport?.status, isCaptured]);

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
      setStaleNotice('The plan changed since you opened this confirmation — review the updated day and confirm again.');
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
    if (!liveReport || !current || !liveDay || isCaptured || isReportConfirmed(liveReport) || correctionReasonOf(liveReport)) return;
    regenerateGuardRef.current = {
      reportId: liveReport.id,
      revision: liveReport.revision,
      planSignature: livePlanSignature,
    };
    setRegenerateNotice(null);
    setRegenerateOpen(true);
  }, [liveReport, current, liveDay, isCaptured, livePlanSignature]);

  const applyRegenerate = useCallback((mode: 'keep' | 'fresh') => {
    if (locked || !liveReport || !current || !liveDay || isCaptured || isReportConfirmed(liveReport) || correctionReasonOf(liveReport)) return;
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

  const paySettings = useMemo(
    () => project.productionInfo?.paySettings ?? { profiles: starterPayProfiles() },
    [project.productionInfo?.paySettings],
  );

  const selectedPayRow = useMemo(() => {
    if (!report || !payAssignmentKey) return undefined;
    return reportedPayRows(report).find(row => row.key === payAssignmentKey);
  }, [report, payAssignmentKey]);

  const openPayAssignment = useCallback((key: string) => {
    if (locked || isCaptured || reportConfirmed || !report || !report.pay) return;
    setPayAssignmentKey(key);
  }, [locked, isCaptured, reportConfirmed, report]);

  const captureReportPay = useCallback(() => {
    if (locked || isCaptured || reportConfirmed || !liveReport || liveReport.pay || planChanged || !liveDay) return;
    dispatch({
      type: 'CAPTURE_REPORT_PAY',
      payload: { reportId: liveReport.id, expectedRevision: liveReport.revision },
    });
  }, [locked, isCaptured, reportConfirmed, liveReport, planChanged, liveDay, dispatch]);

  const openReview = useCallback(() => {
    if (!report || isCaptured) return;
    setReviewOpen(true);
  }, [report, isCaptured]);

  const confirmReport = useCallback(() => {
    if (locked || isCaptured || !report || isReportConfirmed(report)) return;
    dispatch({
      type: 'CONFIRM_DAILY_REPORT',
      payload: {
        expectedReport: report,
        confirmedAt: new Date().toISOString(),
        acknowledged: true,
      },
    });
    setReviewOpen(false);
  }, [locked, isCaptured, report, dispatch]);

  const correctReport = useCallback((reason: string) => {
    if (locked || isCaptured || !report || !isReportConfirmed(report)) return;
    const trimmed = reason.trim();
    if (!trimmed) return;
    dispatch({
      type: 'CORRECT_DAILY_REPORT',
      payload: { expectedReport: report, reason: trimmed },
    });
    setReviewOpen(false);
  }, [locked, isCaptured, report, dispatch]);

  const crewDepts = useMemo(() => new Set((baseline?.crew || []).map(c => c.dept)).size, [baseline]);
  const resourceCategories = useMemo(
    () => new Set((baseline?.resources || []).map(r => r.category)).size,
    [baseline],
  );
  const removedCastCount = useMemo(
    () => (report ? removedReportCast(report).length : 0),
    [report],
  );
  const historyCount = (project.dailyReports || []).length;

  if (!baseline) return null;

  const scope = isCaptured && report
    ? `history:${report.id}:rev:${report.revision}`
    : `day:${liveDay?.sectionIndex ?? 'none'}:report:${liveReport?.id ?? 'preview'}:rev:${liveReport?.revision ?? 0}`;
  const editsLocked = isCaptured || locked || reportConfirmed;
  const gridProps = { baseline, scope, report, dispatch, readOnly: editsLocked || !report };
  const payLocked = editsLocked || !report;
  // Project pay defaults stay editable on a draft, but viewing a confirmed
  // report must not let an editor change the project's pay settings.
  const paySettingsLocked = locked || reportConfirmed;
  const payCaptureUnavailable = !!report && ((!report.pay && planChanged) || reportConfirmed);
  const paySectionLocked = payLocked || payCaptureUnavailable;
  const regenerationLocked = reportConfirmed || !!correctionReason;
  const canCorrect = reportConfirmed && !isCaptured && !locked;

  const plannedLunch = baseline.plannedLunchMin != null ? formatDuration(baseline.plannedLunchMin) : 'No lunch';
  const mode = isCaptured ? 'history' : report ? (reportConfirmed ? 'confirmed' : 'draft') : 'preview';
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
      {(isCaptured || report) && (
        <span className={statusPillClass} data-daily-report-status data-daily-report-status-state={stateLabel}>
          {statusPillLabel}
        </span>
      )}
      {!isCaptured && (
        <>
          <Button
            variant="subtle"
            theme="light"
            onClick={() => setPayProfilesOpen(true)}
            data-daily-report-pay-profiles
            title={paySettingsLocked ? 'View overtime profiles (read-only)' : 'Open overtime profiles'}
          >
            Overtime profiles
          </Button>
          <Button
            variant="subtle"
            theme="light"
            onClick={() => setPayAgreementsOpen(true)}
            data-daily-report-pay-agreements
            title={paySettingsLocked ? 'View pay agreements (read-only)' : 'Open pay agreements'}
          >
            Agreements
          </Button>
        </>
      )}
      {report && !isCaptured && (
        <>
          <span className="hidden lg:inline text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-plan>
            Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId} · Rev {report.revision} · {reportConfirmed
              ? `confirmed ${capturedClock(confirmation.confirmedAt || '') || '—'}`
              : `captured ${capturedClock(report.createdAt)}`}
          </span>
          {reportConfirmed ? (
            canCorrect && (
              <Button
                variant="subtle"
                theme="light"
                onClick={openReview}
                data-daily-report-correct-open
                title="Start a correction draft for this confirmed report"
              >
                Correct report
              </Button>
            )
          ) : (
            <Button
              variant="subtle"
              theme="light"
              onClick={openReview}
              data-daily-report-review-open
              title={locked ? 'View review (locked)' : 'Review and confirm this report'}
            >
              Review &amp; confirm
            </Button>
          )}
          <DailyReportPrintMenu
            project={project}
            report={report}
            onPrintDesign={onPrintDesign}
            onSaveDesign={design => { void saveReportDesign(design); }}
            readOnly={locked}
            onHistory={openHistory}
            historyCount={historyCount}
            onRegenerate={regenerationLocked ? undefined : openRegenerate}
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
        <div
          key={scope}
          className={`mx-auto w-full max-w-6xl ${!report ? 'min-h-full flex flex-col' : 'space-y-3'}`}
          data-daily-report
          data-daily-report-mode={mode}
          data-daily-report-state={stateLabel}
          data-daily-report-readonly={isCaptured || reportConfirmed ? 'true' : undefined}
          data-daily-report-confirmed={reportConfirmed ? 'true' : undefined}
          data-daily-report-correction-draft={correctionReason ? 'true' : undefined}
        >
          {!report ? (
            liveDay && (
              <div className="flex-1 flex flex-col" data-daily-report-empty>
                <div className="flex-1 flex flex-col items-center justify-center px-4 py-10 text-center">
                  <h2 className="text-sm font-semibold text-[color:var(--ui-text-strong)]">
                    {liveDay.label} · {formatDateShort(liveDay.date)}
                  </h2>
                  <p className="mt-1 text-xs text-[color:var(--ui-text-muted)]">No daily report yet</p>
                </div>
                <div className="shrink-0 flex flex-col items-center gap-1.5 pt-6 pb-2">
                  <Button
                    variant="primary"
                    theme="light"
                    icon={<ClipboardList className="w-3.5 h-3.5" />}
                    disabled={locked}
                    onClick={openStart}
                    data-daily-report-start
                    title={locked ? 'View only — editing is locked' : 'Start a draft for this day'}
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
            )
          ) : (
            <>
              <DailyReportStatusBanner
                report={report}
                isCaptured={isCaptured}
                reportConfirmed={reportConfirmed}
                correctionReason={correctionReason}
                confirmation={confirmation}
                locked={locked}
              />
              <DailyReportPlanNotices
                planChanged={!isCaptured && planChanged}
                regenerateNotice={!isCaptured ? regenerateNotice : null}
                reportConfirmed={reportConfirmed}
                regenerationLocked={regenerationLocked}
                onOpenRegenerate={openRegenerate}
              />
            </>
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

          {report && (
            <DaySectionCard
              {...fixedCard}
              title="Pay"
              icon={<Wallet className="w-3.5 h-3.5" />}
              summary={reportConfirmed ? 'Frozen pay terms' : report.pay ? 'Captured pay terms' : 'No pay snapshot on this draft'}
              data-section="daily-report-pay"
            >
              <ReportPaySection
                report={report}
                locked={paySectionLocked}
                onEdit={openPayAssignment}
                onCapture={captureReportPay}
              />
            </DaySectionCard>
          )}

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
                readOnly={editsLocked || !report}
                scope={`${scope}:turnaround`}
              />
            </DaySectionCard>
          )}

          <DaySectionCard
            {...fixedCard}
            title="Cast & called elements"
            icon={<Package className="w-3.5 h-3.5" />}
            summary={`${baseline.cast.length} cast · ${baseline.elements.length} called elements · ${baseline.scenes.length} scenes${removedCastCount > 0 ? ` · ${removedCastCount} cast removed` : ''}`}
            data-section="daily-report-elements"
          >
            <DailyReportCastResources {...gridProps} project={project} />
          </DaySectionCard>

          {report && (
            <p className="text-[11px] text-[color:var(--ui-text-faint)]" data-daily-report-prototype-note>
              Draft actuals stay sparse — leave a field blank to inherit it. Confirmed revisions stay frozen in History.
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
      {reviewOpen && report && (
        <ReportReviewModal
          report={report}
          locked={isCaptured || locked}
          onClose={() => setReviewOpen(false)}
          onConfirm={confirmReport}
          onCorrect={correctReport}
        />
      )}
      {regenerateOpen && liveReport && current && !isCaptured && !regenerationLocked && (
        <RegenerateReportModal
          report={liveReport}
          current={current}
          locked={locked}
          onClose={() => { setRegenerateOpen(false); regenerateGuardRef.current = null; }}
          onApply={applyRegenerate}
        />
      )}
      {payProfilesOpen && !isCaptured && (
        <PayProfilesModal
          settings={paySettings}
          locked={paySettingsLocked}
          onChange={settings => dispatch({ type: 'SET_PAY_SETTINGS', payload: settings })}
          onClose={() => setPayProfilesOpen(false)}
        />
      )}
      {payAgreementsOpen && !isCaptured && (
        <PayAgreementsModal
          project={project}
          settings={paySettings}
          locked={paySettingsLocked}
          onChange={settings => dispatch({ type: 'SET_PAY_SETTINGS', payload: settings })}
          onClose={() => setPayAgreementsOpen(false)}
        />
      )}
      {payAssignmentKey && selectedPayRow && report && (
        <PayAssignmentModal
          key={selectedPayRow.key}
          report={report}
          row={selectedPayRow}
          locked={payLocked}
          onChange={assignment => dispatch({
            type: 'SET_REPORT_PAY_OVERRIDE',
            payload: {
              reportId: report.id,
              expectedRevision: report.revision,
              key: selectedPayRow.key,
              assignment,
            },
          })}
          onClose={() => setPayAssignmentKey(null)}
        />
      )}
    </div>
  );
};

const fixedCard = { collapsible: false, collapsed: false, onToggle: () => {} };
export default DailyReportPage;
