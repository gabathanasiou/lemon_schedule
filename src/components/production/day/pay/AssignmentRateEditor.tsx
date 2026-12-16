import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { PayRate } from '../../../../lib/payTypes';
import { MoneyField } from '../../../budget/fields';
import Button from '../../../Button';
import Seg from '../../../Seg';
import { formatPayRate } from './ReportPayFormat';

export interface AssignmentRateEditorProps {
  /** Today's explicit rate override, if any. */
  rate?: PayRate;
  /** Currently effective (inherited) rate — shown only as reference. */
  inheritedRate?: PayRate;
  /** Captured base currency (fx 1). Empty when no snapshot is stored. */
  currency: string;
  /** Disabled when locked or no captured base currency is available. */
  disabled?: boolean;
  /** `null` removes today's explicit rate and returns to the inherited rate. */
  onChange: (rate: PayRate | null) => void;
}

const UNIT_OPTIONS = [
  { v: 'hour', l: 'Hour' },
  { v: 'day', l: 'Day' },
  { v: 'flat', l: 'Flat' },
] as const;

const HINT_CLASS = 'text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]';
const LABEL_CLASS = 'text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]';

/**
 * Explicit-rate opt-in for one assignment. The linked Budget rate is never
 * copied or exposed into an override: only a committed amount (or the explicit
 * "Save as unpaid (0)" choice) creates an agreed rate in the report's captured
 * base currency with FX 1. Amount edits commit on blur / Enter (MoneyField),
 * Escape reverts, and removing the rate returns the assignment to its
 * inherited (possibly linked) rate. Opening the opt-in form alone writes
 * nothing.
 */
export default function AssignmentRateEditor({
  rate,
  inheritedRate,
  currency,
  disabled = false,
  onChange,
}: AssignmentRateEditorProps) {
  // Unsaved opt-in draft: nothing reaches the report until an amount is
  // committed or the user explicitly chooses unpaid 0.
  const [draft, setDraft] = useState<PayRate | null>(null);
  useEffect(() => {
    if (rate) setDraft(null);
  }, [rate]);

  const effective = rate ?? draft;
  const isDraft = !rate && !!draft;
  const canOptIn = !disabled && !!currency;

  const setOptIn = () => {
    if (!canOptIn) return;
    // Mirror the inherited unit so the form opens ready; no override yet.
    setDraft({
      unit: inheritedRate?.unit ?? 'day',
      cents: 0,
      currency,
      fx: 1,
    });
  };

  const commit = (next: PayRate) => {
    if (disabled) return;
    const agreed: PayRate = { ...next, currency, fx: 1 };
    // Never carry linked Budget metadata onto an explicit agreed rate.
    delete agreed.lineId;
    delete agreed.versionId;
    delete agreed.description;
    setDraft(null);
    onChange(agreed);
  };

  const update = (patch: Partial<PayRate>, commitZero = false) => {
    if (!effective || disabled) return;
    const next: PayRate = { ...effective, ...patch, currency, fx: 1 };
    if (isDraft) {
      // Amount zero on a draft is not implicit unpaid — only an explicit
      // "Save as unpaid (0)" or a positive committed amount creates the rate.
      if (next.cents > 0 || commitZero) commit(next);
      else setDraft(next);
    } else {
      commit(next);
    }
  };

  const clear = () => {
    if (disabled) return;
    if (isDraft) {
      setDraft(null);
      return;
    }
    onChange(null);
  };

  if (!effective) {
    return (
      <div className="space-y-1.5" data-pay-rate-editor data-pay-rate-opted-in="false">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={LABEL_CLASS}>Explicit rate</span>
          <Button
            variant="subtle"
            size="minimal"
            onClick={setOptIn}
            disabled={!canOptIn}
            title={
              !currency
                ? 'Capture a pay snapshot before overriding this rate'
                : disabled
                  ? 'View only — editing is locked'
                  : 'Set an agreed rate for this day — starts at zero; the linked Budget rate is not copied'
            }
            data-pay-rate-opt-in
          >
            <Plus className="h-3 w-3" aria-hidden="true" /> Add explicit rate
          </Button>
        </div>
        <p className={HINT_CLASS}>
          {inheritedRate
            ? `Inherited rate: ${formatPayRate(inheritedRate)}. It stays untouched unless you add an explicit agreed rate.`
            : 'No inherited rate. Add an explicit agreed rate for this assignment.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2" data-pay-rate-editor data-pay-rate-opted-in="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={LABEL_CLASS}>Explicit rate</span>
        {!disabled && (
          <Button
            variant="subtle"
            size="minimal"
            onClick={clear}
            title={isDraft ? 'Cancel this unsaved rate (writes nothing)' : "Remove today's explicit rate and use the inherited rate"}
            data-pay-rate-clear
          >
            <X className="h-3 w-3" aria-hidden="true" /> {isDraft ? 'Cancel' : 'Remove rate'}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2.5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">Unit</span>
          <div className="w-52">
            <Seg
              variant="track"
              stretch
              dense
              value={effective.unit}
              options={UNIT_OPTIONS.map(option => ({ v: option.v, l: option.l }))}
              onChange={value => update({ unit: value as PayRate['unit'] })}
              disabled={disabled}
              ariaLabel="Explicit rate unit"
            />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">
            Amount in {currency || 'captured base currency'}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="w-28">
              <MoneyField
                cents={effective.cents}
                onCommit={cents => update({ cents })}
                readOnly={disabled}
                ariaLabel={`Explicit rate amount in ${currency}`}
              />
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">
              {currency}
            </span>
          </div>
        </div>
      </div>
      {isDraft && !disabled && (
        <div className="flex items-center gap-2">
          <Button
            variant="subtle"
            size="minimal"
            onClick={() => update({ cents: 0 }, true)}
            title="Explicitly save this assignment's rate as unpaid (0)"
            data-pay-rate-unpaid
          >
            Save as unpaid (0)
          </Button>
          <span className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
            Nothing is saved until an amount is committed or you choose unpaid.
          </span>
        </div>
      )}
      <p className={HINT_CLASS}>
        Agreed in the captured base currency ({currency || '—'}), FX 1. Amount commits on blur or Enter; Escape reverts.
        The linked Budget rate stays unchanged.
      </p>
    </div>
  );
}
