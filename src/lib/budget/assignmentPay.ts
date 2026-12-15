import type { PayProfile, PayRate } from '../payTypes';

/**
 * Assignment pay engine (RM-361 wave 3, plan §7). Pure: one paid assignment
 * in, exact integer minutes and integer cents out.
 *
 * - OT starts at max(first tier threshold, guarantee). Day guarantees default
 *   to dayMinutes; hourly pays worked minutes unless an explicit guarantee is
 *   set. Flat pays once, never OT.
 * - Day-rate OT divides by dayMinutes (fixed); hourly divides by 60.
 * - Excess OT minutes round UP once to `roundMinutes`, then occupy
 *   [threshold, threshold + otMinutes) across the tiers with no gaps/overlaps.
 * - Money is summed as exact BigInt rationals and rounded half-up once per
 *   assignment; `otCents` is the residual of rounded total minus rounded
 *   regular. Unsafe-integer results return null.
 */

export interface AssignmentPayBand {
  minutes: number;
  multiplier: number;
}

export interface AssignmentPayResult {
  regularMinutes: number;
  paidMinutes: number;
  otMinutes: number;
  regularCents: number;
  otCents: number;
  totalCents: number;
  bands: AssignmentPayBand[];
}

interface Fraction {
  n: bigint;
  d: bigint;
}

interface Tier {
  afterMinutes: number;
  multiplier: number;
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function isSafeNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Finite non-negative number → exact decimal fraction (no float math). */
function numberToFraction(value: number): Fraction | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  let text = value.toString();
  if (/e/i.test(text)) {
    const [mantissa, expText] = text.toLowerCase().split('e');
    const exp = Number(expText);
    if (!Number.isInteger(exp)) return null;
    const [intPart, fracPart = ''] = mantissa.split('.');
    const digits = intPart + fracPart;
    const shift = exp - fracPart.length;
    if (shift >= 0) {
      text = digits + '0'.repeat(shift);
    } else {
      const cut = digits.length + shift;
      text = cut > 0 ? `${digits.slice(0, cut)}.${digits.slice(cut)}` : `0.${'0'.repeat(-cut)}${digits}`;
    }
  }
  const [intPart, fracPart = ''] = text.split('.');
  const digits = `${intPart}${fracPart}`.replace(/^0+(?=\d)/, '') || '0';
  const den = 10n ** BigInt(fracPart.length);
  return { n: BigInt(digits), d: den };
}

/** Non-negative rational → nearest integer, halves up. */
function roundHalfUp(f: Fraction): bigint {
  const q = f.n / f.d;
  const rem = f.n % f.d;
  return rem * 2n >= f.d ? q + 1n : q;
}

function toSafeNumber(big: bigint): number | null {
  return big > MAX_SAFE ? null : Number(big);
}

function validateTiers(raw: unknown): Tier[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const tiers: Tier[] = [];
  for (const entry of raw as unknown[]) {
    if (!entry || typeof entry !== 'object') return null;
    const { afterMinutes, multiplier } = entry as { afterMinutes?: unknown; multiplier?: unknown };
    if (!isSafeNonNegInt(afterMinutes)) return null;
    if (typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier <= 0) return null;
    tiers.push({ afterMinutes, multiplier });
  }
  tiers.sort((a, b) => a.afterMinutes - b.afterMinutes);
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].afterMinutes === tiers[i - 1].afterMinutes) return null;
  }
  return tiers;
}

export function calculateAssignmentPay(
  workedMinutes: number,
  profile: PayProfile,
  rate: PayRate,
): AssignmentPayResult | null {
  if (!isSafeNonNegInt(workedMinutes)) return null;
  if (!profile || typeof profile !== 'object' || !rate || typeof rate !== 'object') return null;

  const { unit, cents } = rate as { unit?: unknown; cents?: unknown };
  if (unit !== 'hour' && unit !== 'day' && unit !== 'flat') return null;
  if (!isSafeNonNegInt(cents)) return null;

  if (unit === 'flat') {
    return {
      regularMinutes: workedMinutes,
      paidMinutes: workedMinutes,
      otMinutes: 0,
      regularCents: cents,
      otCents: 0,
      totalCents: cents,
      bands: [],
    };
  }

  const dayMinutes: unknown = profile.dayMinutes;
  const roundMinutes: unknown = profile.roundMinutes;
  if (!isSafeNonNegInt(dayMinutes) || dayMinutes <= 0) return null;
  if (!isSafeNonNegInt(roundMinutes)) return null;

  const guaranteeRaw: unknown = profile.guaranteeMinutes;
  if (guaranteeRaw !== undefined && guaranteeRaw !== null && !isSafeNonNegInt(guaranteeRaw)) return null;
  const guaranteeMinutes = isSafeNonNegInt(guaranteeRaw) ? guaranteeRaw : null;

  const tiers = validateTiers(profile.tiers);
  if (!tiers || tiers[0].afterMinutes <= 0) return null;

  const guarantee = unit === 'day'
    ? (guaranteeMinutes ?? dayMinutes)
    : (guaranteeMinutes ?? 0);
  const threshold = Math.max(tiers[0].afterMinutes, guarantee);

  const regularMinutes = Math.min(workedMinutes, threshold);
  const paidMinutes = Math.max(regularMinutes, guarantee);

  const excess = workedMinutes - threshold;
  let otMinutes = 0;
  if (excess > 0) {
    if (roundMinutes > 0) {
      const units = Math.floor(excess / roundMinutes) + (excess % roundMinutes > 0 ? 1 : 0);
      const rounded = units * roundMinutes;
      if (!Number.isSafeInteger(rounded)) return null;
      otMinutes = rounded;
    } else {
      otMinutes = excess;
    }
  }

  const divisorMinutes = unit === 'day' ? dayMinutes : 60;

  // Bands cover [threshold, threshold + otMinutes), intersected with each
  // tier's own interval so guarantees above a tier never skew later pricing.
  const bands: AssignmentPayBand[] = [];
  let otExact: Fraction = { n: 0n, d: 1n };
  if (otMinutes > 0) {
    let remaining = otMinutes;
    for (let i = 0; i < tiers.length && remaining > 0; i++) {
      const bandStart = Math.max(threshold, tiers[i].afterMinutes);
      const bandEnd = i + 1 < tiers.length ? tiers[i + 1].afterMinutes : Infinity;
      const cap = bandEnd - bandStart;
      const take = cap === Infinity ? remaining : Math.min(remaining, cap);
      if (take <= 0) continue;
      bands.push({ minutes: take, multiplier: tiers[i].multiplier });
      const mult = numberToFraction(tiers[i].multiplier);
      if (!mult) return null;
      // minutes * cents * multiplier / divisorMinutes
      const numerator = BigInt(take) * BigInt(cents) * mult.n;
      const denominator = BigInt(divisorMinutes) * mult.d;
      otExact = {
        n: otExact.n * denominator + numerator * otExact.d,
        d: otExact.d * denominator,
      };
      remaining -= take;
    }
    if (remaining > 0) return null;
  }

  const regularExact: Fraction = unit === 'day'
    ? { n: BigInt(cents), d: 1n }
    : { n: BigInt(paidMinutes) * BigInt(cents), d: BigInt(divisorMinutes) };

  // Round the whole assignment once, then derive OT as the residual so the
  // components always sum to the rounded total.
  const exactTotal: Fraction = {
    n: regularExact.n * otExact.d + otExact.n * regularExact.d,
    d: regularExact.d * otExact.d,
  };
  const regular = toSafeNumber(roundHalfUp(regularExact));
  const total = toSafeNumber(roundHalfUp(exactTotal));
  if (regular === null || total === null) return null;
  const ot = total - regular;
  if (!Number.isSafeInteger(ot) || !Number.isSafeInteger(total)) return null;

  return {
    regularMinutes,
    paidMinutes,
    otMinutes,
    regularCents: regular,
    otCents: ot,
    totalCents: total,
    bands,
  };
}
