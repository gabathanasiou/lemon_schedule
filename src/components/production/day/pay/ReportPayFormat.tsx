import type { PayRate } from '../../../../lib/payTypes';

/**
 * Display-only formatting for the Daily Report pay summary (RM-361 Wave 3).
 * Every figure arrives already resolved from `resolveReportPay`; nothing here
 * re-computes pay, overtime or worked minutes.
 */

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  AUD: 'A$',
  CAD: 'CA$',
  NZD: 'NZ$',
  JPY: '¥',
};

/** Format integer minutes as `2h 15m` / `45m`. `null` = missing, never zero. */
export function formatPayMinutes(minutes: number | undefined | null): string | null {
  if (minutes == null || !Number.isFinite(minutes)) return null;
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours && rest) return `${hours}h ${rest}m`;
  if (hours) return `${hours}h`;
  return `${rest}m`;
}

/** Format integer cents in the given currency. `null` = not priced, never zero. */
export function formatPayMoney(cents: number | undefined | null, currency?: string | null): string | null {
  if (cents == null || !Number.isFinite(cents)) return null;
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = String(abs % 100).padStart(2, '0');
  const code = (currency || '').trim().toUpperCase();
  const prefix = CURRENCY_SYMBOLS[code] ?? (code ? `${code} ` : '');
  return `${sign}${prefix}${whole}.${fraction}`;
}

/** Format a resolved rate with its unit; flat deals say "flat", never zero. */
export function formatPayRate(rate: PayRate | undefined | null): string | null {
  if (!rate) return null;
  const money = formatPayMoney(rate.cents, rate.currency);
  if (money == null) return null;
  if (rate.unit === 'hour') return `${money}/hr`;
  if (rate.unit === 'day') return `${money}/day`;
  return `${money} flat`;
}
