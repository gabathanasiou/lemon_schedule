import React from 'react';
import { TriangleAlert } from 'lucide-react';
import type { DailyReport } from '../../../../types';
import { formatDailyReportCapturedAt } from '../../../../lib/dailyReport';
import { formatDateShort } from '../../../../lib/utils';
import Button from '../../../Button';

export const STATUS_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';
export const DRAFT_PILL = 'inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800';
export const CONFIRMED_PILL = 'inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-800';
export const CORRECTION_PILL = 'inline-flex items-center rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-800';

export type ReportLifecycleView = {
  status?: string;
  correctionReason?: string;
  confirmation?: { confirmedAt?: string; reason?: string };
};

export function reportLifecycle(report: DailyReport | null | undefined): ReportLifecycleView {
  return (report ?? {}) as unknown as ReportLifecycleView;
}

export function isReportConfirmed(report: DailyReport | null | undefined): boolean {
  return reportLifecycle(report).status === 'confirmed';
}

export function correctionReasonOf(report: DailyReport | null | undefined): string {
  const reason = reportLifecycle(report).correctionReason;
  return typeof reason === 'string' ? reason.trim() : '';
}

export function confirmationOf(report: DailyReport | null | undefined): { confirmedAt?: string; reason?: string } {
  const confirmation = reportLifecycle(report).confirmation;
  return confirmation && typeof confirmation === 'object' ? confirmation : {};
}

export function capturedClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export interface ReportStatusPresentation {
  reportConfirmed: boolean;
  correctionReason: string;
  confirmation: { confirmedAt?: string; reason?: string };
  stateLabel: string;
  statusPillClass: string;
  statusPillLabel: string;
}

export function reportStatusPresentation(
  report: DailyReport | null | undefined,
  isCaptured: boolean,
): ReportStatusPresentation {
  const reportConfirmed = isReportConfirmed(report);
  const correctionReason = correctionReasonOf(report);
  const confirmation = confirmationOf(report);
  return {
    reportConfirmed,
    correctionReason,
    confirmation,
    stateLabel: isCaptured ? 'history' : reportConfirmed ? 'confirmed' : correctionReason ? 'correction' : report ? 'draft' : 'preview',
    statusPillClass: isCaptured ? STATUS_PILL : reportConfirmed ? CONFIRMED_PILL : correctionReason ? CORRECTION_PILL : DRAFT_PILL,
    statusPillLabel: isCaptured ? 'History' : reportConfirmed ? 'Confirmed' : correctionReason ? 'Correction draft' : 'Draft',
  };
}

const BANNER_BASE = 'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-2 text-[11px]';

export function DailyReportStatusBanner({
  report,
  isCaptured,
  reportConfirmed,
  correctionReason,
  confirmation,
  locked,
}: {
  report: DailyReport;
  isCaptured: boolean;
  reportConfirmed: boolean;
  correctionReason: string;
  confirmation: { confirmedAt?: string; reason?: string };
  locked: boolean;
}) {
  if (isCaptured) {
    return (
      <div
        className={`${BANNER_BASE} border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] text-[color:var(--ui-text-muted)]`}
        data-daily-report-banner
        data-daily-report-captured
      >
        <span className={STATUS_PILL}>Read-only</span>
        <span>
          {report.baseline.dayLabel || report.source.dayLabel}
          {report.baseline.date || report.source.date ? ` · ${formatDateShort(report.baseline.date || report.source.date)}` : ''}
          {' '}· Rev {report.revision}
          {' '}· {reportConfirmed ? 'Confirmed' : correctionReason ? 'Correction draft' : 'Draft'}
          {report.createdAt ? ` · captured ${formatDailyReportCapturedAt(report.createdAt)}` : ''}
        </span>
        {correctionReason && (
          <span className="text-[color:var(--ui-text-muted)]" data-daily-report-correction-reason>Reason: {correctionReason}</span>
        )}
        {confirmation.reason && confirmation.reason !== correctionReason && (
          <span className="text-[color:var(--ui-text-muted)]" data-daily-report-confirmation-reason>Reason: {confirmation.reason}</span>
        )}
        <span className="text-[color:var(--ui-text-faint)]">History snapshot — read-only. Captured plan and actuals are shown as saved.</span>
      </div>
    );
  }

  if (reportConfirmed) {
    return (
      <div
        className={`${BANNER_BASE} border-emerald-300 bg-emerald-50 text-emerald-900`}
        data-daily-report-banner
        data-daily-report-confirmed-banner
      >
        <span className={CONFIRMED_PILL}>Confirmed</span>
        <span>
          Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId}
          {report.source.calendarVersionName ? ` · ${report.source.calendarVersionName}` : ''}
          {' '}· Rev {report.revision}
          {confirmation.confirmedAt ? ` · confirmed ${formatDailyReportCapturedAt(confirmation.confirmedAt)}` : ''}
        </span>
        <span className="text-emerald-800">Actuals and pay terms are frozen — start a correction to change them.</span>
        {confirmation.reason && (
          <span className="text-emerald-900" data-daily-report-confirmation-reason>Reason: {confirmation.reason}</span>
        )}
        {locked && <span className="text-emerald-800" data-daily-report-locked>View only — editing is locked.</span>}
      </div>
    );
  }

  return (
    <div
      className={`${BANNER_BASE} ${
        correctionReason
          ? 'border-sky-300 bg-sky-50 text-sky-900'
          : 'border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] text-[color:var(--ui-text-muted)]'
      }`}
      data-daily-report-banner
      data-daily-report-correction-banner={correctionReason ? 'true' : undefined}
    >
      <span className={correctionReason ? CORRECTION_PILL : DRAFT_PILL}>{correctionReason ? 'Correction draft' : 'Draft'}</span>
      <span>
        Plan: {report.source.scheduleVersionName || report.source.scheduleVersionId}
        {report.source.calendarVersionName ? ` · ${report.source.calendarVersionName}` : ''}
        {' '}· Rev {report.revision} · captured {formatDailyReportCapturedAt(report.createdAt)}
      </span>
      {correctionReason ? (
        <span className="text-sky-900" data-daily-report-correction-reason>
          Reason for correction: {correctionReason}
        </span>
      ) : (
        <span className="text-[color:var(--ui-text-faint)]">Baseline frozen — later schedule edits don&rsquo;t change it.</span>
      )}
      {locked && <span className="text-[color:var(--ui-text-faint)]" data-daily-report-locked>View only — editing is locked.</span>}
    </div>
  );
}

export function DailyReportPlanNotices({
  planChanged,
  regenerateNotice,
  reportConfirmed,
  regenerationLocked,
  onOpenRegenerate,
}: {
  planChanged: boolean;
  regenerateNotice: string | null;
  reportConfirmed: boolean;
  regenerationLocked: boolean;
  onOpenRegenerate: () => void;
}) {
  return (
    <>
      {planChanged && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
          data-daily-report-plan-changed
        >
          <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
          <span className="font-semibold">Plan changed</span>
          <span>The live day no longer matches this report&rsquo;s saved plan.</span>
          {regenerationLocked ? (
            <span className="text-amber-800" data-daily-report-regenerate-locked>
              {reportConfirmed
                ? 'Regeneration is locked on confirmed reports — start a correction first.'
                : 'Regeneration is locked while a correction draft is open — confirm this correction first.'}
            </span>
          ) : (
            <Button
              variant="subtle"
              theme="light"
              onClick={onOpenRegenerate}
              data-daily-report-review-changes
            >
              Review changes
            </Button>
          )}
        </div>
      )}
      {!regenerationLocked && regenerateNotice && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
          data-daily-report-regenerate-notice
        >
          <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
          <span>{regenerateNotice}</span>
          <Button variant="subtle" theme="light" onClick={onOpenRegenerate} data-daily-report-review-changes>
            Review changes
          </Button>
        </div>
      )}
    </>
  );
}
