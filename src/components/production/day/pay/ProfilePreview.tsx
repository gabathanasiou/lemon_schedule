import React, { useMemo, useState } from 'react';
import { calculateAssignmentPay } from '../../../../lib/budget/assignmentPay';
import { formatMoney } from '../../../../lib/budget/format';
import type { PayProfile, PayRate } from '../../../../lib/payTypes';
import { SettingSelect } from '../../../budget/SettingSelect';
import {
  ProfileNumberField, formatMinutes, formatMinutesAsHours, parseHoursText, type ParsedDecimal,
} from './ProfileFields';

const EXAMPLE_CURRENCY = 'GBP';
const EXAMPLE_SYMBOL = '£';
const RATE_UNITS = [
  { v: 'day', l: 'Day' },
  { v: 'hour', l: 'Hour' },
  { v: 'flat', l: 'Flat' },
] as const;

type ExampleUnit = typeof RATE_UNITS[number]['v'];

function formatCents(cents: number): string {
  return String(Number((cents / 100).toFixed(2)));
}

function parseCents(text: string): ParsedDecimal<number> {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, error: 'Enter an amount with up to 2 decimals.' };
  }
  const cents = Math.round(Number(trimmed) * 100);
  if (!Number.isFinite(cents) || cents < 0) {
    return { ok: false, error: 'Enter a non-negative rate.' };
  }
  return { ok: true, value: cents };
}

function hoursText(minutes: number): string {
  const hours = minutes / 60;
  return `${Number(hours.toFixed(2))}h`;
}

/**
 * Live worked example for one profile. Pure preview: calls the ONE assignment
 * pay engine with a sample rate and never writes project state.
 */
export function ProfilePreview({ profile }: { profile: PayProfile }) {
  const [workedMinutes, setWorkedMinutes] = useState(720);
  const [rateUnit, setRateUnit] = useState<ExampleUnit>('day');
  const [rateCents, setRateCents] = useState(50000);

  const rate: PayRate = { unit: rateUnit, cents: rateCents, currency: EXAMPLE_CURRENCY, fx: 1 };
  const result = useMemo(
    () => calculateAssignmentPay(workedMinutes, profile, rate),
    // The rate fields are primitives; reconstructing `rate` is cheap.
    [workedMinutes, profile, rateUnit, rateCents],
  );
  const money = (cents: number) => formatMoney(cents, null, { decimals: 2, symbol: EXAMPLE_SYMBOL });

  return (
    <div className="space-y-2" data-pay-preview>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Worked</span>
          <ProfileNumberField
            label="Worked hours for the preview"
            value={workedMinutes}
            format={formatMinutesAsHours}
            parse={text => {
              const parsed = parseHoursText(text, { label: 'worked hours' });
              return parsed.ok ? { ok: true, value: parsed.value ?? 0 } : parsed;
            }}
            onCommit={setWorkedMinutes}
            suffix="h"
            width="w-16"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Example rate</span>
          <span className="inline-flex items-center gap-1.5">
            <ProfileNumberField
              label="Example rate amount in pounds"
              value={rateCents}
              format={formatCents}
              parse={parseCents}
              onCommit={setRateCents}
              width="w-24"
            />
            <span className="w-24">
              <SettingSelect
                value={rateUnit}
                options={RATE_UNITS.map(option => ({ v: option.v, l: option.l }))}
                onChange={value => setRateUnit(value as ExampleUnit)}
                ariaLabel="Example rate unit"
              />
            </span>
          </span>
        </div>
      </div>

      <div className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-2">
        {result ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-sm font-semibold tabular-nums text-[color:var(--ui-text-strong)]" data-pay-preview-total>
                {money(result.totalCents)}
              </span>
              <span className="text-[10px] text-[color:var(--ui-text-muted)]">
                {rateUnit === 'flat' ? 'Flat deal — paid once, no overtime' : `${money(result.regularCents)} regular + ${money(result.otCents)} OT`}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-[color:var(--ui-text-muted)]">
              <span>Paid {hoursText(result.paidMinutes)} ({formatMinutes(result.paidMinutes)} min)</span>
              <span>Regular {hoursText(result.regularMinutes)}</span>
              <span>OT {hoursText(result.otMinutes)}</span>
              {result.bands.length > 0 && (
                <span>
                  {result.bands.map(band => `${hoursText(band.minutes)} ×${band.multiplier}`).join(' + ')}
                </span>
              )}
            </div>
          </div>
        ) : (
          <p role="status" className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
            No preview for these terms. Overtime tiers must start no earlier than the paid day, stay strictly
            increasing, and cover the whole overtime interval.
          </p>
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
        Preview only — uses a sample {EXAMPLE_CURRENCY} rate and does not change any assignment or budget line.
      </p>
    </div>
  );
}
