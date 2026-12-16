import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronRight, ClipboardCheck, FilePenLine, TriangleAlert } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { DailyReport } from '../../../../types';
import { reviewDailyReport, type ReviewIssueGroup } from '../../../../lib/dailyReportReview';
import { formatDateShort } from '../../../../lib/utils';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import Button from '../../../Button';
import Checkbox from '../../../Checkbox';

/**
 * RM-361 Waves 4–6 — Daily Report confirmation review.
 *
 * Draft: shows the canonical `reviewDailyReport` result (blocking timing
 * contradictions first, then structured warning groups by cause with counts
 * and keyboard-accessible details naming every affected person/resource).
 * Contradictions block confirmation; warnings require an explicit
 * acknowledgement that the report is incomplete. Any input change resets the
 * acknowledgement, so the coordinator always confirms the facts they reviewed.
 *
 * Confirmed: asks for a mandatory correction reason and starts a new draft;
 * the previous confirmed revision and its reason stay preserved in history.
 *
 * No monetary values are shown here — the review is about facts, not pay.
 */

export interface ReportReviewModalProps {
  report: DailyReport;
  locked: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onCorrect: (reason: string) => void;
}

const CARD = 'rounded-lg border px-3 py-2 text-[11px]';
const LIST = 'list-disc space-y-0.5 pl-4 leading-relaxed';
const FIELD_LABEL = 'text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';

function reviewSignature(report: DailyReport): string {
  return JSON.stringify({
    id: report.id,
    status: report.status,
    revision: report.revision,
    baseline: report.baseline,
    actuals: report.actuals,
    pay: report.pay,
    payOverrides: report.payOverrides,
    source: report.source,
  });
}

function warningGroupKind(group: ReviewIssueGroup): 'timing' | 'pay' | 'resource' | 'other' {
  if (group.key.startsWith('timing:')) return 'timing';
  if (group.key.startsWith('pay-')) return 'pay';
  if (group.key.startsWith('resource-')) return 'resource';
  return 'other';
}

function WarningGroup({ group, defaultOpen }: { group: ReviewIssueGroup; defaultOpen: boolean }) {
  const kind = warningGroupKind(group);
  const countLabel = group.count === 1 ? '1 warning' : `${group.count} warnings`;
  const previewSubjects = group.subjects.slice(0, 4).join(', ');
  const moreSubjects = group.subjects.length - 4;
  const subjectNames = group.subjects.length > 0
    ? `${previewSubjects}${moreSubjects > 0 ? ` +${moreSubjects} more` : ''}`
    : '';
  return (
    <details
      className="group rounded-md border border-amber-500/30 bg-amber-500/5 text-amber-200 open:bg-amber-500/10"
      open={defaultOpen || undefined}
      data-report-review-group={group.key}
      data-report-review-group-kind={kind}
      data-report-review-group-count={group.count}
    >
      <summary className="flex cursor-pointer list-none select-none items-start gap-2 rounded-md px-3 py-2 [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70">
        <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300 transition-transform group-open:rotate-90" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2 font-semibold text-amber-100">
            <span>{group.label}</span>
            <span className="shrink-0 rounded-full border border-amber-400/40 px-1.5 py-0.5 text-[10px] tabular-nums">{countLabel}</span>
          </span>
          {subjectNames && (
            <span className="mt-0.5 block text-[10px] leading-snug text-amber-200/85" data-report-review-group-subjects>
              {subjectNames}
            </span>
          )}
        </span>
      </summary>
      <ul className={`${LIST} border-t border-amber-500/20 px-3 pb-2 pt-1.5 text-amber-200`}>
        {group.issues.map(issue => <li key={issue.message}>{issue.message}</li>)}
      </ul>
    </details>
  );
}

const ReportReviewModal: React.FC<ReportReviewModalProps> = ({
  report, locked, onClose, onConfirm, onCorrect,
}) => {
  const confirmed = (report.status as string) === 'confirmed';
  const signature = useMemo(() => reviewSignature(report), [report]);
  const review = useMemo(() => (confirmed ? null : reviewDailyReport(report)), [confirmed, report]);

  // Both the acknowledgement and the correction reason are tied to the exact
  // report inputs they were entered for; any input change resets them.
  const [ackSignature, setAckSignature] = useState<string | null>(null);
  const [reasonState, setReasonState] = useState<{ signature: string; value: string }>({
    signature, value: '',
  });

  const blocking = review?.blocking ?? [];
  const warnings = review?.warnings ?? [];
  const blockingGroups = (review?.issueGroups ?? []).filter(group => group.blocking);
  const warningGroups = (review?.issueGroups ?? []).filter(group => !group.blocking);
  const unclassifiedWarnings = warningGroups.filter(group => group.unclassified);
  const classifiedWarnings = warningGroups.filter(group => !group.unclassified);
  const hasStructuredWarnings = classifiedWarnings.length > 0 || unclassifiedWarnings.length > 0;
  const acknowledged = ackSignature === signature;
  const reason = reasonState.signature === signature ? reasonState.value : '';
  const trimmedReason = reason.trim();

  const canConfirm = !locked && blocking.length === 0 && acknowledged;
  const canCorrect = !locked && trimmedReason.length > 0;
  const reasonId = `report-correction-reason-${report.id}`;
  const reasonHintId = `${reasonId}-hint`;

  const title = confirmed ? 'Correct confirmed daily report' : 'Review & confirm daily report';
  const warningCauses = warningGroups.length;
  const dayLabelText = report.source.dayLabel
    ? (/^day\b/i.test(report.source.dayLabel.trim()) ? report.source.dayLabel.trim() : `Day ${report.source.dayLabel.trim()}`)
    : null;
  const dayContext = [
    dayLabelText,
    report.source.date ? formatDateShort(report.source.date) : null,
    report.source.scheduleVersionName ? `Plan ${report.source.scheduleVersionName}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={confirmed
        ? <FilePenLine className="w-4 h-4" />
        : <ClipboardCheck className="w-4 h-4" />}
      width="max-w-xl"
      footer={confirmed ? (
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton
            data-modal-confirm
            onClick={() => { if (canCorrect) onCorrect(trimmedReason); }}
            disabled={!canCorrect}
            title={locked ? 'View only — corrections are locked' : undefined}
          >
            Create correction draft
          </ModalFooterButton>
        </ModalFooter>
      ) : (
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton
            data-modal-confirm
            onClick={() => { if (canConfirm) onConfirm(); }}
            disabled={!canConfirm}
            title={locked ? 'View only — confirming is locked' : undefined}
          >
            Confirm report
          </ModalFooterButton>
        </ModalFooter>
      )}
    >
      <div className="space-y-4 p-6" data-report-review-modal data-report-review-mode={confirmed ? 'confirmed' : 'draft'}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)]">
            {confirmed
              ? `Revision ${report.revision} stays the official version until a correction is confirmed. Confirmed terms and history stay preserved; this starts a new local undo history.`
              : `Confirming revision ${report.revision} freezes actuals, applied terms and results. Later changes need a correction; this starts a new local undo history.`}
          </p>
        </div>
        {dayContext && (
          <div
            className="flex items-center gap-1.5 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-2.5 py-1.5 text-[11px] text-[color:var(--ui-text-muted)]"
            data-report-review-context
          >
            <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="font-medium text-[color:var(--ui-text-strong)]">{dayContext}</span>
            <span className="ml-auto shrink-0 tabular-nums">Revision {report.revision}</span>
          </div>
        )}

        {locked && (
          <div
            role="note"
            className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
            data-report-review-locked
          >
            View only — this report cannot be changed in the current mode.
          </div>
        )}

        {confirmed ? (
          <div className="space-y-2">
            <label htmlFor={reasonId} className={FIELD_LABEL}>Reason for correction</label>
            <textarea
              id={reasonId}
              rows={3}
              value={reason}
              onChange={event => setReasonState({ signature, value: event.target.value })}
              readOnly={locked}
              required
              aria-required="true"
              aria-describedby={reasonHintId}
              placeholder="e.g. Camera wrap time was recorded 30 minutes early"
              className={`${inputCls()} w-full resize-y`}
              data-report-correction-reason
            />
            <p id={reasonHintId} className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
              {locked
                ? 'Corrections are locked in the current mode.'
                : trimmedReason.length === 0
                  ? 'A reason is required to start a correction draft.'
                  : 'The reason is saved with the correction draft and carried into the retained history.'}
            </p>
          </div>
        ) : (
          <>
            {blocking.length > 0 && (
              <section
                role="alert"
                aria-label="Contradictions blocking confirmation"
                className={`${CARD} border-red-500/40 bg-red-500/10 text-red-300`}
                data-report-review-blocking
              >
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Resolve these contradictions before confirming ({blocking.length})</span>
                </div>
                {blockingGroups.length > 0 ? (
                  <div className="space-y-1.5">
                    {blockingGroups.map(group => (
                      <div key={group.key} data-report-review-blocking-group={group.key}>
                        <div className="font-medium text-red-200">
                          {group.label} ({group.count})
                        </div>
                        <ul className={LIST}>
                          {group.issues.map(issue => <li key={issue.message}>{issue.message}</li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className={LIST}>
                    {blocking.map(item => <li key={item}>{item}</li>)}
                  </ul>
                )}
                {!locked && (
                  <div className="mt-2 flex items-center gap-2">
                    <Button variant="subtle" className="h-7 px-2 text-[11px]" onClick={onClose} data-report-review-fix>
                      Close and correct in the report
                    </Button>
                    <span className="text-[10px] text-red-200/85">Confirmation stays blocked until these times are fixed.</span>
                  </div>
                )}
              </section>
            )}

            {warnings.length > 0 && (
              <section
                aria-label="Warnings to review"
                className="space-y-1.5"
                data-report-review-warnings
                data-report-review-warning-count={warnings.length}
                data-report-review-cause-count={warningCauses}
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Missing or unverified facts ({warnings.length} warning{warnings.length === 1 ? '' : 's'} · {warningCauses} cause{warningCauses === 1 ? '' : 's'})
                  </span>
                </div>
                {hasStructuredWarnings ? (
                  <>
                    <div className="space-y-1.5">
                      {classifiedWarnings.map((group, index) => (
                        <WarningGroup
                          key={group.key}
                          group={group}
                          defaultOpen={warnings.length <= 6 && classifiedWarnings.length <= 2 && index === 0}
                        />
                      ))}
                    </div>
                    {unclassifiedWarnings.length > 0 && (
                      <p className="text-[10px] leading-snug text-amber-200/80" data-report-review-unclassified-note>
                        Some warnings have no structured cause — shown in full below, never dropped.
                      </p>
                    )}
                    {unclassifiedWarnings.map(group => (
                      <WarningGroup key={group.key} group={group} defaultOpen />
                    ))}
                  </>
                ) : (
                  <>
                    <p className="text-[10px] leading-snug text-amber-200/80" data-report-review-unclassified-note>
                      Structured warning causes are unavailable here — showing the full accessible list instead.
                    </p>
                    <div className={`${CARD} border-amber-500/40 bg-amber-500/10 text-amber-300`}>
                      <ul className={LIST}>
                        {warnings.map(item => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  </>
                )}
              </section>
            )}

            {blocking.length === 0 && warnings.length === 0 && (
              <div
                className={`${CARD} border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] text-[color:var(--ui-text-muted)]`}
                data-report-review-clean
              >
                No blocking contradictions or warnings were found.
              </div>
            )}

            <div className="space-y-1.5 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2">
              <Checkbox
                variant="plain"
                id={`report-review-ack-${report.id}`}
                checked={acknowledged}
                disabled={locked || blocking.length > 0}
                onChange={checked => setAckSignature(checked ? signature : null)}
                label={warnings.length > 0
                  ? `I reviewed this report and acknowledge it is incomplete (${warnings.length} warning${warnings.length !== 1 ? 's' : ''}). Confirm these actuals as final anyway.`
                  : 'I reviewed this report and confirm these actuals are final.'}
                data-report-review-ack
              />
              {blocking.length > 0 && (
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-report-review-blocked-hint>
                  Confirmation stays blocked until the contradictions above are corrected.
                </p>
              )}
              {blocking.length === 0 && !acknowledged && (
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-report-review-ack-hint>
                  Explicit acknowledgement is required before confirming.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

export default ReportReviewModal;
export { ReportReviewModal };
