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

export interface PayAmountDisplay {
  text: string | null;
  currency: string;
  converted: boolean;
}

/** Display a resolved row amount in the report base currency. Uses the
 *  captured rate.fx when the row currency differs; without a usable fx it
 *  falls back to the row's own currency instead of mislabelling the amount. */
export function formatPayAmountInBase(
  cents: number | undefined | null,
  rate: PayRate | undefined | null,
  baseCurrency: string | undefined | null,
): PayAmountDisplay | null {
  if (cents == null || !Number.isFinite(cents)) return null;
  const base = (baseCurrency || '').trim();
  const rateCurrency = (rate?.currency || '').trim() || base;
  const same = !!base && rateCurrency.toUpperCase() === base.toUpperCase();
  if (!rateCurrency || same) {
    const currency = base || rateCurrency;
    return { text: formatPayMoney(cents, currency), currency, converted: false };
  }
  const fx = rate?.fx;
  if (typeof fx === 'number' && Number.isFinite(fx) && fx > 0 && base) {
    return { text: formatPayMoney(Math.round(cents * fx), base), currency: base, converted: true };
  }
  return { text: formatPayMoney(cents, rateCurrency), currency: rateCurrency, converted: false };
}
