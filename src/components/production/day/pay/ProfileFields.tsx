import React, { useEffect, useId, useRef, useState } from 'react';
import { TB_INPUT } from '@gabriel/ui-kit';
import type { PaySettings } from '../../../../lib/payTypes';

/**
 * Shared field primitives for the overtime-profile manager (RM-361 wave 3).
 * Every numeric box commits on blur / Enter and reverts on Escape; invalid
 * text is rejected with an inline message instead of writing a bad profile.
 * Durations are stored as exact integer minutes while the editor shows decimal
 * hours where people normally negotiate them.
 */

export type ParsedDecimal<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function formatMinutesAsHours(minutes: number | undefined): string {
  if (minutes === undefined || !Number.isFinite(minutes)) return '';
  const hours = minutes / 60;
  return String(Number(hours.toFixed(4)));
}

export function formatMinutes(minutes: number | undefined): string {
  if (minutes === undefined || !Number.isFinite(minutes)) return '';
  return String(minutes);
}

/** Decimal hours text → exact positive integer minutes. */
export function parseHoursText(text: string, options: { optional?: boolean; label?: string } = {}): ParsedDecimal<number | undefined> {
  const trimmed = text.trim();
  if (!trimmed) {
    if (options.optional) return { ok: true, value: undefined };
    return { ok: false, error: `Enter ${options.label || 'hours'}.` };
  }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: `Enter ${options.label || 'hours'} as a number (for example 9.5).` };
  }
  const hours = Number(trimmed);
  const minutes = Math.round(hours * 60);
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60 * 31) {
    return { ok: false, error: `Enter a duration between 0.01 and 744 hours.` };
  }
  return { ok: true, value: minutes };
}

/** Decimal minutes text → positive integer minutes (rounding increment). */
export function parseMinutesText(text: string, options: { label?: string } = {}): ParsedDecimal<number> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: `Enter ${options.label || 'minutes'}.` };
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: `Enter ${options.label || 'minutes'} as a number of minutes.` };
  }
  const raw = Number(trimmed);
  const minutes = Math.round(raw);
  if (!Number.isFinite(raw) || raw < 0.5 || raw > 24 * 60 || minutes < 1 || minutes > 24 * 60) {
    return { ok: false, error: `Enter between 0.5 and 1440 minutes.` };
  }
  return { ok: true, value: minutes };
}

export function parseMultiplierText(text: string): ParsedDecimal<number> {
  const trimmed = text.trim();
  if (!trimmed || !/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a multiplier of 1 or more.' };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 1) {
    return { ok: false, error: 'A multiplier must be at least 1.' };
  }
  return { ok: true, value };
}

export function ProfileNumberField<T>({
  value, format, parse, onCommit, readOnly, label, width = 'w-20', suffix, placeholder, className = '',
}: {
  value: T;
  format: (value: T) => string;
  parse: (text: string) => ParsedDecimal<T>;
  onCommit: (value: T) => void;
  readOnly?: boolean;
  label: string;
  width?: string;
  suffix?: string;
  placeholder?: string;
  className?: string;
}) {
  const errorId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const shown = draft ?? format(value);

  useEffect(() => {
    if (!dirty && draft !== null) setDraft(format(value));
  }, [value, dirty, draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      setDirty(false);
      setDraft(null);
      return;
    }
    if (draft === null || !dirty) return;
    const parsed = parse(draft);
    setDraft(null);
    setDirty(false);
    if (!parsed.ok) {
      setError('error' in parsed ? parsed.error : 'Enter a valid value.');
      return;
    }
    setError(null);
    onCommit(parsed.value);
  };

  return (
    <span className={`inline-flex min-w-0 flex-col ${className}`}>
      <span className="inline-flex items-center gap-1">
        <input
          type="text"
          inputMode="decimal"
          value={shown}
          placeholder={placeholder}
          disabled={readOnly}
          aria-label={label}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? errorId : undefined}
          className={`${TB_INPUT} ${width} text-right tabular-nums disabled:opacity-50`}
          onChange={event => {
            setDraft(event.target.value);
            setDirty(true);
            if (error) setError(null);
          }}
          onFocus={event => {
            setDraft(format(value));
            setDirty(false);
            event.target.select();
          }}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              cancelRef.current = true;
              setDraft(null);
              setDirty(false);
              setError(null);
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.blur();
            }
          }}
        />
        {suffix && <span className="shrink-0 text-[10px] text-[color:var(--ui-text-faint)]">{suffix}</span>}
      </span>
      {error && (
        <span id={errorId} role="alert" className="mt-0.5 text-[10px] leading-snug text-[color:var(--ui-danger-text,#f87171)]">
          {error}
        </span>
      )}
    </span>
  );
}

/** Counts of project settings that currently reference one profile. */
export function profileUsageCounts(settings: PaySettings, profileId: string): { departments: number; people: number } {
  let departments = 0;
  let people = 0;
  for (const ref of Object.values(settings.departments || {})) {
    if (ref === profileId) departments += 1;
  }
  for (const assignment of Object.values(settings.people || {})) {
    if (assignment?.profileId === profileId) people += 1;
  }
  return { departments, people };
}

export function usageLabel(counts: { departments: number; people: number }): string {
  const parts: string[] = [];
  if (counts.departments > 0) parts.push(`${counts.departments} department${counts.departments === 1 ? '' : 's'}`);
  if (counts.people > 0) parts.push(`${counts.people} ${counts.people === 1 ? 'person' : 'people'}`);
  return parts.length > 0 ? parts.join(' · ') : 'No settings assigned';
}
