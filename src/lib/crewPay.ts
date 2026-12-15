import type { CrewPerson } from '../types';
import { isMoneyParseError, parseMoneyInput } from './budget/format';

/**
 * Crew pay basis helpers — shared by the Classic Crew Manager and the Crew
 * Glide grid. Money is kept as integer cents at every store boundary; the
 * text fields are dollars/hours for editing only.
 *
 * Parsing is strict but forgiving of ordinary currency formatting ($, £, €,
 * thousands commas and surrounding spaces). Empty input is a valid clear;
 * anything non-empty that is not a valid positive value is INVALID and must
 * be ignored so an edit never wipes a previously stored pay value.
 */

export type PayRateUnit = NonNullable<CrewPerson['rateUnit']>;

export interface PayRateUnitOption {
  value: PayRateUnit;
  label: string;
}

/** The Per choices — one list for Classic (select), Glide (validation) and tests. */
export const PAY_RATE_UNIT_OPTIONS: readonly PayRateUnitOption[] = [
  { value: 'hour', label: 'Hour' },
  { value: 'day', label: 'Day' },
  { value: 'flat', label: 'Flat' },
];

export interface PayRateParse {
  valid: boolean;
  cents?: number;
}

export interface PayRateUnitParse {
  valid: boolean;
  value?: PayRateUnit;
}

export interface PayHoursParse {
  valid: boolean;
  hours?: number;
}

/** Dollars/currency text → integer cents via the ONE strict money parser.
 *  Blank clears; non-money text and non-positive amounts are invalid. */
export function parsePayRate(input: string): PayRateParse {
  const parsed = parseMoneyInput(String(input ?? ''));
  if (isMoneyParseError(parsed)) return { valid: false };
  if (parsed.blank) return { valid: true };
  if (!Number.isSafeInteger(parsed.cents) || parsed.cents <= 0) return { valid: false };
  return { valid: true, cents: parsed.cents };
}

export function formatPayRate(cents?: number | null): string {
  return cents != null && Number.isFinite(cents) ? (cents / 100).toFixed(2) : '';
}

/** Hour / Day / Flat choice → store key. Blank clears; anything else is invalid. */
export function parsePayRateUnit(input: string): PayRateUnitParse {
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return { valid: true };
  const found = PAY_RATE_UNIT_OPTIONS.find(o => o.value === text);
  return found ? { valid: true, value: found.value } : { valid: false };
}

export function formatPayRateUnit(unit?: string | null, opts: { label?: boolean } = {}): string {
  if (!unit) return '';
  const parsed = parsePayRateUnit(unit);
  if (!parsed.valid || !parsed.value) return '';
  if (!opts.label) return parsed.value;
  return PAY_RATE_UNIT_OPTIONS.find(o => o.value === parsed.value)?.label || '';
}

/** Guarantee hours text → positive finite number. Blank clears; invalid reports valid:false. */
export function parsePayGuarantee(input: string): PayHoursParse {
  const text = String(input ?? '').trim();
  if (!text) return { valid: true };
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return { valid: false };
  const n = Number(text.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return { valid: false };
  return { valid: true, hours: n };
}

export function formatPayGuarantee(hours?: number | null): string {
  return hours != null && Number.isFinite(hours) ? String(hours) : '';
}

/** The editable row-field keys shared by both managers. */
export const CREW_PAY_FIELD_KEYS = ['rate', 'rateUnit', 'guarantee'] as const;
export type CrewPayFieldKey = (typeof CREW_PAY_FIELD_KEYS)[number];

export function isCrewPayField(key: string): key is CrewPayFieldKey {
  return (CREW_PAY_FIELD_KEYS as readonly string[]).includes(key);
}

export interface CrewPaySource {
  rate?: string;
  rateUnit?: string;
  guarantee?: string;
}

/**
 * Wire-safe UPDATE_CREW_PERSON pay clears. `null` is the serializable clear
 * sentinel: JSON drops `undefined` keys, which previously let a local clear
 * vanish in room transport so peers/worker kept the old pay (and it came back
 * on sync). The reducer's crew update path deletes optional fields on `null`
 * (or leaves the null sentinel, which the formatters treat as empty).
 */
export interface CrewPayClearPatch {
  rateCents?: number | null;
  rateUnit?: PayRateUnit | null;
  guaranteeHours?: number | null;
}

/** Flat row text → the person's numeric pay basis (cents / hours). */
export function crewPayRow(person: CrewPerson, opts: { unitLabel?: boolean } = {}): Record<CrewPayFieldKey, string> {
  return {
    rate: formatPayRate(person.rateCents),
    rateUnit: formatPayRateUnit(person.rateUnit, { label: opts.unitLabel }),
    guarantee: formatPayGuarantee(person.guaranteeHours),
  };
}

/**
 * Builds the pay part of a CrewPerson update/add patch.
 *
 * - Invalid non-empty input is omitted, so the stored pay value is preserved.
 * - Empty input clears the field when `clears` is true (updates) using the
 *   wire-safe `null` sentinel; adds pass `{ clears: false }` so blank cells
 *   never stamp cleared keys onto new people.
 * - A field absent from `src` (undefined) is never touched.
 */
export function crewPayPatch(src: CrewPaySource, opts: { clears: false }): Partial<CrewPerson>;
export function crewPayPatch(src: CrewPaySource, opts?: { clears?: boolean }): CrewPayClearPatch;
export function crewPayPatch(
  src: CrewPaySource,
  opts: { clears?: boolean } = {},
): Partial<CrewPerson> | CrewPayClearPatch {
  const out: Record<string, unknown> = {};
  const clears = opts.clears !== false;
  if (typeof src.rate === 'string') {
    const parsed = parsePayRate(src.rate);
    if (parsed.valid) {
      if (parsed.cents !== undefined) out.rateCents = parsed.cents;
      else if (clears) out.rateCents = null;
    }
  }
  if (typeof src.rateUnit === 'string') {
    const parsed = parsePayRateUnit(src.rateUnit);
    if (parsed.valid) {
      if (parsed.value !== undefined) out.rateUnit = parsed.value;
      else if (clears) out.rateUnit = null;
    }
  }
  if (typeof src.guarantee === 'string') {
    const parsed = parsePayGuarantee(src.guarantee);
    if (parsed.valid) {
      if (parsed.hours !== undefined) out.guaranteeHours = parsed.hours;
      else if (clears) out.guaranteeHours = null;
    }
  }
  return out as Partial<CrewPerson> & CrewPayClearPatch;
}
