import React, { useMemo } from 'react';
import { Wallet } from 'lucide-react';
import type { DailyReport } from '../../../../types';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import type { PayAssignment, PayRate } from '../../../../lib/payTypes';
import { isPayAssignment } from '../../../../lib/payProfiles';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import Seg from '../../../Seg';
import { SettingSelect } from '../../../budget/SettingSelect';
import AssignmentTermsSummary from './AssignmentTermsSummary';
import AssignmentRateEditor from './AssignmentRateEditor';

export interface PayAssignmentModalProps {
  report: DailyReport;
  row: ReportPayRow;
  locked: boolean;
  /** `null` clears today's exception and returns the assignment to inherited terms. */
  onChange: (value: PayAssignment | null) => void;
  onClose: () => void;
}

const SECTION_CLASS =
  'rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-2.5 space-y-2';
const LABEL_CLASS = 'text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]';
const HINT_CLASS = 'text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]';
const NOTICE_CLASS =
  'rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2.5 py-1.5 text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]';

/** Count assignments per person on the captured baseline (duplicate detection). */
function personAssignmentCounts(report: DailyReport): Map<string, number> {
  const counts = new Map<string, number>();
  for (const member of report.baseline?.crew || []) {
    const key = `crew:${member.personId}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const element of report.baseline?.cast || []) {
    const key = `cast:${element.key}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function cleanAssignment(assignment: PayAssignment): PayAssignment | null {
  const next: PayAssignment = {};
  if (assignment.profileId) next.profileId = assignment.profileId;
  if (assignment.rate) next.rate = { ...assignment.rate };
  if (assignment.disposition) next.disposition = assignment.disposition;
  return Object.keys(next).length > 0 ? next : null;
}

/**
 * RM-361 Wave 3 — one assignment's day exception editor.
 *
 * Shows the effective terms and their sources (linked Budget line vs agreed
 * rate, profile origin), then edits only today's exception on this report:
 * captured profile (retired profiles stay hidden), opt-in explicit rate in
 * the captured base currency at FX 1, duplicate-job disposition, and a clear
 * action back to inherited. Every edit commits on change/blur via `onChange`
 * (there is no Save button); Cancel/Escape/close writes nothing. Locked or
 * uncaptured reports open read-only.
 */
export default function PayAssignmentModal({
  report,
  row,
  locked,
  onChange,
  onClose,
}: PayAssignmentModalProps) {
  const override = report.payOverrides?.[row.key];
  const hasOverride = !!override && (
    override.profileId !== undefined
    || override.rate !== undefined
    || override.disposition !== undefined
  );
  const capturedPay = report.pay;
  const editable = !locked && !!capturedPay;
  const baseCurrency = capturedPay?.currency || '';
  const inheritedRate = row.rateSource === 'day' && override?.rate ? undefined : row.rate;

  const profiles = useMemo(
    () => (capturedPay?.settings?.profiles || []).filter(profile => !profile.retired),
    [capturedPay],
  );
  const profileOptions = useMemo(
    () => [
      { v: '', l: 'Inherited (no day exception)' },
      ...profiles.map(profile => ({ v: profile.id, l: profile.name })),
    ],
    [profiles],
  );

  const counts = useMemo(() => personAssignmentCounts(report), [report]);
  const duplicate = (counts.get(row.personKey) || 0) > 1;
  const inheritedDisposition = capturedPay?.settings?.people?.[row.personKey]?.disposition;
  const effectiveDisposition = override?.disposition ?? inheritedDisposition;
  const showDisposition = duplicate || effectiveDisposition !== undefined || override?.disposition !== undefined;

  const commit = (next: PayAssignment) => {
    if (!editable) return;
    const cleaned = cleanAssignment(next);
    if (cleaned) {
      if (!isPayAssignment(cleaned)) return;
      if (
        cleaned.profileId
        && cleaned.profileId !== override?.profileId
        && !profiles.some(profile => profile.id === cleaned.profileId)
      ) return;
      if (cleaned.rate && (
        !baseCurrency
        || cleaned.rate.currency !== baseCurrency
        || cleaned.rate.fx !== 1
      )) return;
    }
    onChange(cleaned);
  };

  const setProfile = (profileId: string) => {
    if (!editable) return;
    const next: PayAssignment = { ...(override ?? {}) };
    if (profileId) next.profileId = profileId;
    else delete next.profileId;
    commit(next);
  };

  const setRate = (rate: PayRate | null) => {
    if (!editable) return;
    const next: PayAssignment = { ...(override ?? {}) };
    if (rate) {
      const agreed: PayRate = { ...rate, currency: baseCurrency, fx: 1 };
      delete agreed.lineId;
      delete agreed.versionId;
      delete agreed.description;
      next.rate = agreed;
    } else {
      delete next.rate;
    }
    commit(next);
  };

  const setDisposition = (disposition: string) => {
    if (!editable) return;
    if (disposition !== 'separate' && disposition !== 'covered') return;
    commit({ ...(override ?? {}), disposition });
  };

  const clearToInherited = () => {
    if (!editable || !hasOverride) return;
    onChange(null);
  };

  const selectedProfileId = override?.profileId ?? '';

  return (
    <Modal
      open
      onClose={onClose}
      title={`Pay assignment — ${row.name || 'Unnamed'}`}
      icon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
      width="max-w-xl"
      footer={
        <ModalFooter>
          <ModalFooterButton
            variant="ghost"
            onClick={clearToInherited}
            disabled={!editable || !hasOverride}
            title={
              !hasOverride
                ? 'No day exception to clear — this assignment already uses inherited terms'
                : 'Remove every day exception and return to inherited terms'
            }
            data-pay-assignment-clear
          >
            Clear back to inherited
          </ModalFooterButton>
          <ModalFooterButton onClick={onClose} data-pay-assignment-done>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="space-y-3 px-5 py-4" data-pay-assignment-modal data-pay-assignment-key={row.key}>
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Changes apply only to {row.name || 'this person'}&rsquo;s assignment on this report day. Edits commit as you
          leave a field; inherited terms are never edited here.
        </p>

        {locked && (
          <p role="status" className={NOTICE_CLASS} data-pay-assignment-locked>
            View only — pay terms are locked for this report.
          </p>
        )}
        {!capturedPay && (
          <p role="status" className={NOTICE_CLASS} data-pay-assignment-no-snapshot>
            No pay snapshot is stored on this draft. Capture the current pay profiles and rates before overriding
            terms; the effective terms below are shown read-only.
          </p>
        )}

        <AssignmentTermsSummary report={report} row={row} hasOverride={hasOverride} />

        <div className={SECTION_CLASS} data-pay-assignment-profile-section>
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className={LABEL_CLASS}>Profile for this day</span>
            <span
              className="text-[10px] text-[color:var(--ui-text-faint)]"
              data-pay-assignment-profile-status={override?.profileId ? 'exception' : 'inherited'}
            >
              {override?.profileId ? 'Day exception' : `Inherited: ${row.profile?.name || '—'}`}
            </span>
          </div>
          <div className="max-w-sm">
            <SettingSelect
              value={selectedProfileId}
              options={profileOptions}
              onChange={setProfile}
              disabled={!editable}
              ariaLabel={`Pay profile for ${row.name || 'this assignment'}`}
              title="Select today's overtime profile, or inherit the agreed profile"
            />
          </div>
          <p className={HINT_CLASS}>
            Captured profiles only. Retired profiles stay hidden from new day exceptions; choose Inherited to remove the
            profile exception.
          </p>
        </div>

        <div className={SECTION_CLASS} data-pay-assignment-rate-section>
          <AssignmentRateEditor
            rate={override?.rate}
            inheritedRate={inheritedRate}
            currency={baseCurrency}
            disabled={!editable}
            onChange={setRate}
          />
        </div>

        {showDisposition && (
          <div className={SECTION_CLASS} data-pay-assignment-disposition-section>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className={LABEL_CLASS}>Duplicate job on this day</span>
              <span
                className="text-[10px] text-[color:var(--ui-text-faint)]"
                data-pay-assignment-disposition-status={override?.disposition ? 'exception' : 'inherited'}
              >
                {override?.disposition
                  ? 'Day exception'
                  : inheritedDisposition
                    ? 'Inherited from individual agreement'
                    : 'Not set'}
              </span>
            </div>
            <Seg
              variant="track"
              stretch
              value={effectiveDisposition ?? ''}
              options={[
                { v: 'separate', l: 'Separate pay', title: 'Pay this assignment separately' },
                { v: 'covered', l: 'Covered', title: 'No separate pay — covered by the separately paid role today' },
              ]}
              onChange={setDisposition}
              disabled={!editable}
              ariaLabel={`Duplicate job disposition for ${row.name || 'this assignment'}`}
            />
            <p className={HINT_CLASS}>
              {effectiveDisposition
                ? effectiveDisposition === 'covered'
                  ? 'Covered — this assignment is not paid separately.'
                  : 'Separate pay — this assignment is paid on its own terms.'
                : 'This person appears more than once today. Choose Separate pay on the paying role and Covered on the other.'}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

export { PayAssignmentModal };
