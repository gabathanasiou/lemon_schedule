import React from 'react';
import type { Project } from '../../../../types';
import type { PayRate } from '../../../../lib/payTypes';
import { currencySymbolFor } from '../../../../lib/budget/model';
import Button from '../../../Button';
import { MoneyField } from '../../../budget/fields';
import { SettingSelect } from '../../../budget/SettingSelect';
import { ProfileNumberField } from './ProfileFields';
import {
  baseCurrencyOf, currencyOptionsFor,
} from './AgreementModel';

const UNIT_OPTIONS = [
  { v: 'hour', l: 'Hour' },
  { v: 'day', l: 'Day' },
  { v: 'flat', l: 'Flat' },
] as const;

function parseFxText(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a positive FX rate (for example 1.25).' };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: 'FX must be greater than 0.' };
  }
  return { ok: true, value };
}

/** One editable explicit personal rate: hour/day/flat, amount, currency, FX. */
export function AgreementRateFields({
  project,
  rate,
  linked,
  locked,
  clearLabel = 'Clear personal rate',
  onChange,
  onMarkUnpaid,
  onClear,
}: {
  project: Project;
  rate: PayRate;
  linked?: PayRate;
  locked: boolean;
  clearLabel?: string;
  onChange: (next: PayRate) => void;
  /** Explicit zero/unpaid choice for an unsaved draft (never implicit). */
  onMarkUnpaid?: () => void;
  onClear: () => void;
}) {
  const base = baseCurrencyOf(project);
  const currencyOptions = currencyOptionsFor(project, linked?.currency);
  if (!currencyOptions.some(option => option.v === rate.currency)) {
    currencyOptions.push({ v: rate.currency, l: rate.currency });
  }
  const symbol = currencySymbolFor(rate.currency, project.budget?.currencies);
  const isBase = rate.currency === base;
  const canInheritFx = !isBase
    && !!linked
    && linked.currency === rate.currency
    && Number.isFinite(linked.fx)
    && linked.fx > 0;
  const inheritsFx = canInheritFx && Math.abs(rate.fx - (linked as PayRate).fx) < 1e-9;

  const changeCurrency = (code: string) => {
    if (locked || code === rate.currency) return;
    const nextFx = code === base
      ? 1
      : linked && linked.currency === code && linked.fx > 0
        ? linked.fx
        : rate.currency === code && rate.fx > 0
          ? rate.fx
          : 1;
    onChange({ ...rate, currency: code, fx: nextFx });
  };

  return (
    <div className="flex min-w-0 flex-col gap-2" data-agreement-rate>
      <div className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">Basis</span>
          <span className="w-24" data-agreement-rate-unit>
            <SettingSelect
              value={rate.unit}
              options={[...UNIT_OPTIONS]}
              onChange={unit => {
                if (locked) return;
                if (unit !== 'hour' && unit !== 'day' && unit !== 'flat') return;
                onChange({ ...rate, unit });
              }}
              disabled={locked}
              ariaLabel="Personal rate basis"
            />
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">Amount</span>
          <span className="w-32 min-w-0" data-agreement-rate-amount>
            <MoneyField
              cents={rate.cents}
              symbol={symbol}
              readOnly={locked}
              ariaLabel="Personal rate amount"
              onCommit={cents => {
                if (locked) return;
                if (!Number.isSafeInteger(cents) || cents < 0) return;
                if (cents === rate.cents) return;
                onChange({ ...rate, cents });
              }}
            />
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">Currency</span>
          <span className="w-36" data-agreement-rate-currency>
            <SettingSelect
              value={rate.currency}
              options={currencyOptions}
              onChange={changeCurrency}
              disabled={locked}
              ariaLabel="Personal rate currency"
            />
          </span>
        </span>
        {!isBase && (
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-[10px] text-[color:var(--ui-text-muted)]">FX to {base}</span>
            <span className="inline-flex items-center gap-1" data-agreement-rate-fx>
              <ProfileNumberField
                label={`FX rate to ${base}`}
                value={rate.fx}
                format={value => String(value)}
                parse={parseFxText}
                onCommit={fx => {
                  if (locked || fx === rate.fx) return;
                  onChange({ ...rate, fx });
                }}
                readOnly={locked}
                width="w-20"
              />
            </span>
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[color:var(--ui-text-faint)]">
        {isBase ? (
          <span data-agreement-fx-state="base">{rate.currency} is the base currency · FX fixed at 1</span>
        ) : canInheritFx ? (
          <span data-agreement-fx-state={inheritsFx ? 'inherited' : 'manual'}>
            {inheritsFx
              ? `FX ${rate.fx} inherited from the linked Budget rate (${rate.currency}).`
              : `Linked Budget rate uses FX ${(linked as PayRate).fx} for ${rate.currency}.`}
          </span>
        ) : (
          <span data-agreement-fx-state="manual">
            Enter FX to {base} for {rate.currency}.
          </span>
        )}
        {canInheritFx && !inheritsFx && (
          <Button
            variant="subtle"
            size="minimal"
            disabled={locked}
            onClick={() => onChange({ ...rate, fx: (linked as PayRate).fx })}
            data-agreement-fx-inherit
          >
            Use linked Budget FX
          </Button>
        )}
        {onMarkUnpaid && (
          <Button
            variant="subtle"
            size="minimal"
            disabled={locked}
            onClick={onMarkUnpaid}
            title="Explicitly save this personal rate as unpaid (£0)"
            data-agreement-rate-unpaid
          >
            Save as unpaid (0)
          </Button>
        )}
        <Button
          variant="subtle"
          size="minimal"
          disabled={locked}
          onClick={onClear}
          title="Remove the personal rate so the linked Budget rate applies"
          data-agreement-rate-clear
        >
          {clearLabel}
        </Button>
      </div>
      <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
        Flat pays the amount once per assignment without overtime; day and hour use the effective overtime profile.
        Amount in {rate.currency}{rate.fx !== 1 ? `, FX ${rate.fx} to ${base}` : `, base currency (FX 1)`}.
      </p>
    </div>
  );
}
