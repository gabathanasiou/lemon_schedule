import React, { useMemo, useState } from 'react';
import { ChevronRight, ClipboardCheck, FilePenLine, TriangleAlert } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { DailyReport } from '../../../../types';
import { reviewDailyReport, type ReviewIssueGroup } from '../../../../lib/dailyReportReview';
import { formatDateShort } from '../../../../lib/utils';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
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

function ReviewCause({ cause, names, collapsible }: { cause: string; names: string[]; collapsible: boolean }) {
  const heading = <>
    <span className="flex-1">{cause}</span>
    <span className="tabular-nums text-[color:var(--ui-text-muted)]">{names.length}</span>
  </>;
  const subjects = (
    <p className="mt-1 text-xs leading-5 text-[color:var(--ui-text-muted)]" data-report-review-group-subjects>
      {names.join(' · ')}
    </p>
  );
  const row = 'border-b border-[color:var(--ui-border)] py-3 [overflow-wrap:anywhere]';
  const title = 'flex items-center gap-2 font-semibold text-[color:var(--ui-text-strong)]';
  if (!collapsible || names.length <= 6) {
    return <div className={row}><h4 className={title}>{heading}</h4>{subjects}</div>;
  }
  return (
    <details className={`group ${row}`}>
      <summary className={`${title} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        <ChevronRight className="size-3.5 group-open:rotate-90" aria-hidden />
        {heading}
      </summary>
      {subjects}
    </details>
  );
}

function ReviewGroup({ group }: { group: ReviewIssueGroup }) {
  const causes = new Map<string, string[]>();
  for (const issue of group.issues) {
    const cause = issue.detail || group.label;
    const names = causes.get(cause) ?? [];
    names.push(issue.unclassified ? issue.message : issue.subject || issue.message);
    causes.set(cause, names);
  }
  return (
    <div
      data-report-review-blocking-group={group.blocking ? group.key : undefined}
      data-report-review-group={group.blocking ? undefined : group.key}
      data-report-review-group-kind={warningGroupKind(group)}
      data-report-review-group-count={group.count}
    >
      {Array.from(causes, ([cause, names]) => (
        <ReviewCause key={cause} cause={cause} names={names} collapsible={!group.blocking && !group.unclassified} />
      ))}
    </div>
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
  const acknowledged = ackSignature === signature;
  const reason = reasonState.signature === signature ? reasonState.value : '';
  const trimmedReason = reason.trim();

  const canConfirm = !locked && blocking.length === 0 && acknowledged;
  const canCorrect = !locked && trimmedReason.length > 0;
  const reasonId = `report-correction-reason-${report.id}`;
  const reasonHintId = `${reasonId}-hint`;

  const title = confirmed ? 'Correct daily report' : 'Review daily report';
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
          <ModalFooterButton variant="ghost" onClick={onClose} data-report-review-fix>Back to report</ModalFooterButton>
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
      <div className="space-y-5 p-5 text-[13px]" data-report-review-modal data-report-review-mode={confirmed ? 'confirmed' : 'draft'}>
        <div className="flex flex-wrap items-baseline justify-between gap-2" data-report-review-context>
          <h3 className="text-base font-semibold text-[color:var(--ui-text-strong)] [overflow-wrap:anywhere]">{dayContext}</h3>
          <span className="text-xs tabular-nums text-[color:var(--ui-text-muted)]">Revision {report.revision}</span>
        </div>
        {confirmed && (
          <p className="text-xs leading-5 text-[color:var(--ui-text-muted)]">
            This revision stays official until you confirm its replacement. Creating a draft resets local undo history.
          </p>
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
                className="text-red-300"
                data-report-review-blocking
              >
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Fix before confirming ({blocking.length})</span>
                </div>
                {blockingGroups.map(group => <ReviewGroup key={group.key} group={group} />)}
              </section>
            )}

            {warnings.length > 0 && (
              <section
                aria-label="Warnings to review"
                data-report-review-warnings
                data-report-review-warning-count={warnings.length}
                data-report-review-cause-count={warningCauses}
              >
                <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {warnings.length} warning{warnings.length === 1 ? '' : 's'} to review
                  </span>
                </div>
                {warningGroups.map(group => <ReviewGroup key={group.key} group={group} />)}
              </section>
            )}

            {blocking.length === 0 && warnings.length === 0 && (
              <div
                  className="text-[color:var(--ui-text)]"
                data-report-review-clean
              >
                No issues found.
              </div>
            )}

            {!locked && blocking.length === 0 && <div className="space-y-3">
              <p className="text-xs leading-5 text-[color:var(--ui-text-muted)]">
                Confirming locks the actuals, pay terms and results. It clears local undo history. Later changes require a correction.
              </p>
              <Checkbox
                variant="plain"
                id={`report-review-ack-${report.id}`}
                checked={acknowledged}
                disabled={locked || blocking.length > 0}
                onChange={checked => setAckSignature(checked ? signature : null)}
                label={warnings.length > 0
                  ? 'I’ve reviewed the warnings and accept this incomplete report as final.'
                  : 'I reviewed this report and confirm these actuals are final.'}
                data-report-review-ack
              />
            </div>}
          </>
        )}
      </div>
    </Modal>
  );
};

export default ReportReviewModal;
export { ReportReviewModal };
