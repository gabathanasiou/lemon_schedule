import { describe, expect, it } from 'vitest';
import { calculateAssignmentPay } from '../budget/assignmentPay';
import type { PayProfile, PayRate } from '../payTypes';

const baseProfile: PayProfile = {
  id: 'crew-day-10',
  name: 'Crew day 10h',
  dayMinutes: 600,
  tiers: [
    { afterMinutes: 600, multiplier: 1.5 },
    { afterMinutes: 720, multiplier: 2 },
  ],
  roundMinutes: 0,
  paidBreaks: false,
  startStage: 'call',
};

const dayRate: PayRate = {
  unit: 'day',
  cents: 50000,
  currency: 'GBP',
  fx: 1,
};

const hourRate = (cents: number): PayRate => ({ unit: 'hour', cents, currency: 'GBP', fx: 1 });
const flatRate = (cents: number): PayRate => ({ unit: 'flat', cents, currency: 'GBP', fx: 1 });
const profileWith = (patch: Partial<PayProfile>): PayProfile => ({ ...baseProfile, ...patch });

describe('calculateAssignmentPay', () => {
  it('pays a day rate guarantee in full when worked under the day', () => {
    expect(calculateAssignmentPay(480, baseProfile, dayRate)).toEqual({
      regularMinutes: 480,
      paidMinutes: 600,
      otMinutes: 0,
      regularCents: 50000,
      otCents: 0,
      totalCents: 50000,
      bands: [],
    });
  });

  it('works the plan example: £500/10h day, 12h worked, 1.5× OT = £650', () => {
    expect(calculateAssignmentPay(720, baseProfile, dayRate)).toEqual({
      regularMinutes: 600,
      paidMinutes: 600,
      otMinutes: 120,
      regularCents: 50000,
      otCents: 15000,
      totalCents: 65000,
      bands: [{ minutes: 120, multiplier: 1.5 }],
    });
  });

  it('splits OT across tiers without double counting straight time', () => {
    const result = calculateAssignmentPay(750, baseProfile, dayRate)!;
    expect(result.otMinutes).toBe(150);
    expect(result.bands).toEqual([
      { minutes: 120, multiplier: 1.5 },
      { minutes: 30, multiplier: 2 },
    ]);
    // 15000 + 30 × (500/600) × 2 = 20000
    expect(result.otCents).toBe(20000);
    expect(result.totalCents).toBe(70000);
    expect(result.bands.reduce((s, b) => s + b.minutes, 0)).toBe(result.otMinutes);
  });

  it('rounds OT minutes up once to the profile increment before banding', () => {
    const profile = profileWith({ roundMinutes: 15 });
    const result = calculateAssignmentPay(721, profile, dayRate)!;
    expect(result.otMinutes).toBe(135);
    expect(result.bands).toEqual([
      { minutes: 120, multiplier: 1.5 },
      { minutes: 15, multiplier: 2 },
    ]);
    // 15000 + 15 × (500/600) × 2 = 17500
    expect(result.otCents).toBe(17500);
    expect(result.totalCents).toBe(67500);
  });

  it('keeps the day-rate divisor fixed when tier thresholds change', () => {
    const laterTiers = profileWith({
      tiers: [
        { afterMinutes: 660, multiplier: 1.5 },
        { afterMinutes: 780, multiplier: 2 },
      ],
    });
    const result = calculateAssignmentPay(720, laterTiers, dayRate)!;
    expect(result.regularCents).toBe(50000);
    expect(result.regularMinutes).toBe(660);
    expect(result.otMinutes).toBe(60);
    expect(result.bands).toEqual([{ minutes: 60, multiplier: 1.5 }]);
    // 60 × (500/600) × 1.5 = 7500 (divisor stays 600, not 660)
    expect(result.otCents).toBe(7500);
    expect(result.totalCents).toBe(57500);
  });

  it('starts OT at the guaranteed paid time when it exceeds the first tier', () => {
    const profile = profileWith({ guaranteeMinutes: 720 });
    const result = calculateAssignmentPay(750, profile, dayRate)!;
    expect(result.paidMinutes).toBe(720);
    expect(result.regularMinutes).toBe(720);
    expect(result.otMinutes).toBe(30);
    expect(result.bands).toEqual([{ minutes: 30, multiplier: 2 }]);
    expect(result.otCents).toBe(5000);
  });

  it('pays hourly worked minutes with no guarantee and no OT under the day', () => {
    const result = calculateAssignmentPay(480, baseProfile, hourRate(5000))!;
    expect(result.regularMinutes).toBe(480);
    expect(result.paidMinutes).toBe(480);
    expect(result.otMinutes).toBe(0);
    expect(result.regularCents).toBe(40000);
    expect(result.totalCents).toBe(40000);
  });

  it('pays an explicit hourly guarantee and OT above the day', () => {
    const profile = profileWith({ guaranteeMinutes: 480 });
    const short = calculateAssignmentPay(400, profile, hourRate(5000))!;
    expect(short.regularMinutes).toBe(400);
    expect(short.paidMinutes).toBe(480);
    expect(short.totalCents).toBe(40000);

    const long = calculateAssignmentPay(660, profile, hourRate(5000))!;
    expect(long.paidMinutes).toBe(600);
    expect(long.otMinutes).toBe(60);
    expect(long.regularCents).toBe(50000);
    expect(long.otCents).toBe(7500);
    expect(long.totalCents).toBe(57500);
  });

  it('pays a flat deal once with no OT', () => {
    const result = calculateAssignmentPay(900, baseProfile, flatRate(75000))!;
    expect(result).toEqual({
      regularMinutes: 900,
      paidMinutes: 900,
      otMinutes: 0,
      regularCents: 75000,
      otCents: 0,
      totalCents: 75000,
      bands: [],
    });
  });

  it('divides day-rate OT by dayMinutes, separate from the tier thresholds', () => {
    const profile = profileWith({
      dayMinutes: 480,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
      ],
    });
    const result = calculateAssignmentPay(780, profile, dayRate)!;
    expect(result.regularCents).toBe(50000);
    expect(result.bands).toEqual([
      { minutes: 120, multiplier: 1.5 },
      { minutes: 60, multiplier: 2 },
    ]);
    // 120 × (500/480) × 1.5 = 18750; 60 × (500/480) × 2 = 12500
    expect(result.otCents).toBe(31250);
    expect(result.totalCents).toBe(81250);
  });

  it('rounds money half up once per assignment without float drift', () => {
    // 1 minute at 30 cents/hour = 0.5 cents → 1 cent half up
    const half = calculateAssignmentPay(1, baseProfile, hourRate(30))!;
    expect(half.regularCents).toBe(1);
    // 1 minute at 100 cents/hour = 1.666… → 2
    const third = calculateAssignmentPay(1, baseProfile, hourRate(100))!;
    expect(third.regularCents).toBe(2);
    // £0.01/10h day, 10 OT minutes at 1.5× = 0.025 cents → 0
    const tiny = calculateAssignmentPay(610, baseProfile, { unit: 'day', cents: 1, currency: 'GBP', fx: 1 })!;
    expect(tiny.otCents).toBe(0);
    expect(tiny.regularCents).toBe(1);
  });

  it('rounds money ONCE across regular + all OT and derives OT as the residual penny', () => {
    // 30 cents/hour, 1 regular minute = 0.5¢ and 1 OT minute at 1× = 0.5¢.
    // Per-component rounding would give 1 + 1 = 2¢; one assignment rounding
    // gives round(1.0¢) = 1¢, so OT absorbs the residual (0¢).
    const profile = profileWith({
      dayMinutes: 1,
      tiers: [{ afterMinutes: 1, multiplier: 1 }],
      roundMinutes: 1,
    });
    const result = calculateAssignmentPay(2, profile, hourRate(30))!;
    expect(result.regularMinutes).toBe(1);
    expect(result.otMinutes).toBe(1);
    expect(result.bands).toEqual([{ minutes: 1, multiplier: 1 }]);
    expect(result.regularCents).toBe(1);
    expect(result.otCents).toBe(0);
    expect(result.totalCents).toBe(1);
    expect(result.regularCents + result.otCents).toBe(result.totalCents);
  });

  it('rounds once across multiple OT bands (no per-band rounding)', () => {
    // Day divisor 480, £0.10/day: 1 OT minute at 1.5× = 0.03125¢ each; two
    // bands each 0.5¢ would double-round to 2¢, one total rounds to 1¢.
    const profile = profileWith({
      dayMinutes: 480,
      tiers: [
        { afterMinutes: 480, multiplier: 1.5 },
        { afterMinutes: 481, multiplier: 1 },
      ],
      roundMinutes: 1,
    });
    const rate: PayRate = { unit: 'day', cents: 10, currency: 'GBP', fx: 1 };
    // 480 worked: no OT, regular 10¢. Use tiny divisor to make fractional OT.
    const tinyDivisor = profileWith({
      dayMinutes: 1,
      tiers: [
        { afterMinutes: 1, multiplier: 1 },
        { afterMinutes: 2, multiplier: 1 },
      ],
      roundMinutes: 1,
    });
    const hourly: PayRate = { unit: 'hour', cents: 30, currency: 'GBP', fx: 1 };
    // 1 regular min (0.5¢) + two OT bands 1 min each (0.5¢ each) = 1.5¢ → 2¢.
    const multi = calculateAssignmentPay(3, tinyDivisor, hourly)!;
    expect(multi.bands).toEqual([
      { minutes: 1, multiplier: 1 },
      { minutes: 1, multiplier: 1 },
    ]);
    expect(multi.regularCents).toBe(1);
    expect(multi.otCents).toBe(1);
    expect(multi.totalCents).toBe(2);
    expect(multi.regularCents + multi.otCents).toBe(multi.totalCents);
    // Sanity: the day-rate profile still works.
    expect(calculateAssignmentPay(480, profile, rate)!.totalCents).toBe(10);
  });

  it('pays the full guaranteed day at 0 worked minutes and charges OT only above the threshold', () => {
    const zero = calculateAssignmentPay(0, baseProfile, dayRate)!;
    expect(zero.regularMinutes).toBe(0);
    expect(zero.paidMinutes).toBe(600);
    expect(zero.otMinutes).toBe(0);
    expect(zero.regularCents).toBe(50000);
    expect(zero.otCents).toBe(0);
    expect(zero.totalCents).toBe(50000);

    // Threshold at 660: 720 worked = 660 regular + 60 OT only, day paid once.
    const shifted = profileWith({
      tiers: [
        { afterMinutes: 660, multiplier: 1.5 },
        { afterMinutes: 780, multiplier: 2 },
      ],
    });
    const result = calculateAssignmentPay(720, shifted, dayRate)!;
    expect(result.regularMinutes + result.otMinutes).toBe(720);
    expect(result.regularCents).toBe(50000);
    expect(result.otCents).toBe(7500);
    expect(result.totalCents).toBe(57500);
  });

  it('rejects invalid inputs and unsafe overflow', () => {
    expect(calculateAssignmentPay(-1, baseProfile, dayRate)).toBeNull();
    expect(calculateAssignmentPay(1.5, baseProfile, dayRate)).toBeNull();
    expect(calculateAssignmentPay(Number.NaN, baseProfile, dayRate)).toBeNull();
    expect(calculateAssignmentPay(480, profileWith({ dayMinutes: 0 }), dayRate)).toBeNull();
    expect(calculateAssignmentPay(480, profileWith({ tiers: [] }), dayRate)).toBeNull();
    expect(calculateAssignmentPay(480, profileWith({
      tiers: [{ afterMinutes: 600, multiplier: 1.5 }, { afterMinutes: 600, multiplier: 2 }],
    }), dayRate)).toBeNull();
    expect(calculateAssignmentPay(480, profileWith({
      tiers: [{ afterMinutes: 0, multiplier: 1.5 }],
    }), dayRate)).toBeNull();
    expect(calculateAssignmentPay(480, baseProfile, { unit: 'day', cents: -100, currency: 'GBP', fx: 1 })).toBeNull();
    expect(calculateAssignmentPay(6_000_000_000, baseProfile, hourRate(99_999_999))).toBeNull();
  });
});
