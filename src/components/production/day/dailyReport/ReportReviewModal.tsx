import React, { useMemo, useState } from 'react';
import { ClipboardCheck, FilePenLine, TriangleAlert } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { DailyReport } from '../../../../types';
import { reviewDailyReport } from '../../../../lib/dailyReportReview';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import Checkbox from '../../../Checkbox';

/**
 * RM-361 Waves 4–6 — Daily Report confirmation review.
 *
 * Draft: shows the canonical `reviewDailyReport` result (blocking timing
 * contradictions and warnings for missing/unverified facts). Contradictions
 * block confirmation; warnings require an explicit acknowledgement that the
 * report is incomplete. Any input change resets the acknowledgement, so the
 * coordinator always confirms the facts they actually reviewed.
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
  const acknowledged = ackSignature === signature;
  const reason = reasonState.signature === signature ? reasonState.value : '';
  const trimmedReason = reason.trim();

  const canConfirm = !locked && blocking.length === 0 && acknowledged;
  const canCorrect = !locked && trimmedReason.length > 0;
  const reasonId = `report-correction-reason-${report.id}`;
  const reasonHintId = `${reasonId}-hint`;

  const title = confirmed ? 'Correct confirmed daily report' : 'Review & confirm daily report';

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
      <div className="space-y-5 p-6" data-report-review-modal data-report-review-mode={confirmed ? 'confirmed' : 'draft'}>
        <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)]">
          {confirmed
            ? `Revision ${report.revision} is confirmed. A correction starts a new draft; the confirmed revision, its terms and its reason stay preserved in history and remain the official version until the correction is confirmed.`
            : `Confirming revision ${report.revision} freezes the actuals, applied terms and calculated results. Later changes require a correction with a reason.`}
          {' '}This starts a new local undo history for the project.
        </p>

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
                className={`${CARD} border-red-300 bg-red-50 text-red-800`}
                data-report-review-blocking
              >
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Resolve these contradictions before confirming ({blocking.length})</span>
                </div>
                <ul className={LIST}>
                  {blocking.map(item => <li key={item}>{item}</li>)}
                </ul>
              </section>
            )}

            {warnings.length > 0 && (
              <section
                aria-label="Warnings to review"
                className={`${CARD} border-amber-300 bg-amber-50 text-amber-800`}
                data-report-review-warnings
              >
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Missing or unverified facts ({warnings.length})</span>
                </div>
                <ul className={LIST}>
                  {warnings.map(item => <li key={item}>{item}</li>)}
                </ul>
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

            <div className="space-y-1.5">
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
