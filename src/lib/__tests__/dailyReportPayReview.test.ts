import { describe, expect, it } from 'vitest';
import type { BudgetLine, DailyReport, DailyReportBaselineCrew, Project } from '../../types';
import type { CapturedPay, PayProfile, PayRate } from '../payTypes';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { featureBudget } from '../budget/templates';
import { calculateAssignmentPay } from '../budget/assignmentPay';
import { budgetPayRates } from '../dailyReportRates';
import { resolveReportPay } from '../dailyReportPay';
import { starterPayProfiles } from '../payProfiles';
import { makeBlankProject } from '../../store/reducer';

/**
 * Independent wrap-up review (RM-361 Wave 3): cross-module financial checks
 * tying Budget rate resolution -> worked-time resolver -> assignment pay
 * engine together against the owner-approved worked examples. See
 * ../361-wave3-review.md for findings and remaining gaps.
 */

const CREW: DailyReportBaselineCrew = {
  slotId: 's1',
  personId: 'p1',
  name: 'ANNA',
  roleKey: 'camera',
  roleLabel: 'Camera',
  dept: 'Camera',
  plannedCall: '08:00',
};

const CREW_PROFILE = starterPayProfiles()[0];
const CAST_PROFILE = starterPayProfiles()[1];
const GBP_DAY: PayRate = { unit: 'day', cents: 50000, currency: 'GBP', fx: 1 };
const GBP_HOUR: PayRate = { unit: 'hour', cents: 5000, currency: 'GBP', fx: 1 };
const profileWith = (patch: Partial<PayProfile>): PayProfile => ({ ...CREW_PROFILE, ...patch });

function projectWithBudget(settings?: Parameters<typeof featureBudget>[0]): Project {
  const p = makeBlankProject('Pay Review');
  p.budget = featureBudget(settings);
  p.castMembers = [{ id: '1', name: 'MARY' }];
  p.crew = { [CREW.roleKey]: [{ id: CREW.personId, name: CREW.name }] };
  p.crewRoles = [{ key: CREW.roleKey, label: CREW.roleLabel }];
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine>): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({
    accountId: p.budget!.accounts[0].id,
    description: 'Crew deal',
    qty: 1,
    unit: 'unit-day',
    rateCents: 50000,
    ...partial,
    sort: version.lines.length,
  });
  version.lines = [...version.lines, line];
  return line;
}

/** Capture the Budget-only rate for CREW.slotId into a report pay snapshot. */
function capturedFromBudget(p: Project, extra?: Partial<CapturedPay['settings']>): CapturedPay {
  const lookup = budgetPayRates(p);
  return {
    currency: p.budget?.settings?.currency || 'USD',
    settings: { profiles: starterPayProfiles(), ...extra },
    sources: { 'crew:s1': lookup('crew', CREW.personId, CREW.roleKey) },
  };
}

function makeReport(init: {
  actuals?: DailyReport['actuals'];
  pay?: CapturedPay;
  payOverrides?: DailyReport['payOverrides'];
}): DailyReport {
  return {
    id: 'review-report-1',
    status: 'draft',
    revision: 1,
    createdAt: '2026-12-15T07:00:00Z',
    source: {
      scheduleVersionId: 'sv',
      calendarVersionId: 'cv',
      sectionIndex: 0,
      date: '2026-12-15',
      dayLabel: 'Day 1',
    },
    baseline: {
      dayLabel: 'Day 1',
      date: '2026-12-15',
      chronoDay: 1,
      generalCall: '08:00',
      plannedWrap: '19:00',
      firstCall: '08:00',
      plannedLunchMin: 60,
      breaks: [],
      crew: [CREW],
      cast: [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    actuals: init.actuals ?? {},
    ...(init.pay ? { pay: init.pay } : {}),
    ...(init.payOverrides ? { payOverrides: init.payOverrides } : {}),
  };
}

describe('Wave 3 pay — independent cross-module review', () => {
  it('approved day deal: £500/10h Budget line pays £500 at 8h and £650 at 12h', () => {
    const p = projectWithBudget({ currency: 'GBP' });
    addLine(p, {
      description: 'Operator — ANNA',
      unit: 'unit-day',
      rateCents: 50000,
      source: { kind: 'crewRole', roleKey: CREW.roleKey, personId: CREW.personId },
    });
    const pay = capturedFromBudget(p);
    const rate = pay.sources['crew:s1'].rate;
    expect(rate).toMatchObject({ unit: 'day', cents: 50000, currency: 'GBP', fx: 1 });

    const eightHours = resolveReportPay(makeReport({
      actuals: { day: { wrap: '16:00', lunch: { kind: 'missed' } } },
      pay,
    }))[0];
    expect(eightHours.workedMinutes).toBe(480);
    expect(eightHours.otMinutes).toBe(0);
    expect(eightHours.totalCents).toBe(50000);

    const twelveHours = resolveReportPay(makeReport({
      actuals: { day: { wrap: '20:00', lunch: { kind: 'missed' } } },
      pay,
    }))[0];
    expect(twelveHours.workedMinutes).toBe(720);
    expect(twelveHours.otMinutes).toBe(120);
    expect(twelveHours.otCents).toBe(15000);
    expect(twelveHours.totalCents).toBe(65000);

    // Plan §7 worked proposal: 08:00–20:45 with 45m unpaid lunch → 12h worked.
    const withLunch = resolveReportPay(makeReport({
      actuals: { day: { wrap: '20:45', lunch: { kind: 'minutes', minutes: 45 } } },
      pay,
    }))[0];
    expect(withLunch.workedMinutes).toBe(720);
    expect(withLunch.deductedMinutes).toBe(45);
    expect(withLunch.totalCents).toBe(65000);
  });

  it('approved hourly deal: seven extra minutes at £50/h × 1.5 cost £8.75', () => {
    const p = projectWithBudget({ currency: 'GBP' });
    addLine(p, {
      description: 'Operator — ANNA hourly',
      unit: 'unit-hour',
      rateCents: 5000,
      source: { kind: 'crewRole', roleKey: CREW.roleKey, personId: CREW.personId },
    });
    const pay = capturedFromBudget(p);
    expect(pay.sources['crew:s1'].rate).toMatchObject({ unit: 'hour', cents: 5000, currency: 'GBP' });

    // 08:00 → 18:07 = 10h07 worked with a missed (unpaid, zero-deduction) meal.
    const [row] = resolveReportPay(makeReport({
      actuals: { day: { wrap: '18:07', lunch: { kind: 'missed' } } },
      pay,
    }));
    expect(row.workedMinutes).toBe(607);
    expect(row.otMinutes).toBe(7);
    expect(row.otCents).toBe(875);
    // 10h at £50 = £500.00 regular, plus £8.75 OT.
    expect(row.totalCents).toBe(50875);
  });

  it('flat agreement pays once through the resolver and never adds OT on a 19h shift', () => {
    const flat: PayRate = { unit: 'flat', cents: 75000, currency: 'GBP', fx: 1 };
    const report = makeReport({
      actuals: { day: { wrap: '03:00', lunch: { kind: 'missed' } } },
      pay: {
        currency: 'GBP',
        settings: { profiles: starterPayProfiles(), people: { 'crew:p1': { rate: flat } } },
        sources: {},
      },
    });
    const [row] = resolveReportPay(report);
    expect(row.rateSource).toBe('individual');
    expect(row.workedMinutes).toBe(1140);
    expect(row.otMinutes).toBe(0);
    expect(row.otCents).toBe(0);
    expect(row.totalCents).toBe(75000);
  });

  it('a 12h guarantee with the default two tiers prices excess only at the top tier', () => {
    const guaranteed = profileWith({ id: 'crew-guarantee-12', name: 'Crew guarantee 12h', guaranteeMinutes: 720 });
    const result = calculateAssignmentPay(780, guaranteed, GBP_DAY)!;
    expect(result.paidMinutes).toBe(720);
    expect(result.regularMinutes).toBe(720);
    expect(result.otMinutes).toBe(60);
    expect(result.bands).toEqual([{ minutes: 60, multiplier: 2 }]);
    expect(result.otCents).toBe(10000);
    expect(result.totalCents).toBe(60000);
  });

  it('a guarantee above the second tier prices each later tier from the threshold', () => {
    const threeTiers = profileWith({
      id: 'crew-three-tiers',
      name: 'Crew 10/12/14',
      guaranteeMinutes: 780,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
        { afterMinutes: 840, multiplier: 2.5 },
      ],
    });
    const result = calculateAssignmentPay(900, threeTiers, GBP_DAY)!;
    expect(result.regularMinutes).toBe(780);
    expect(result.paidMinutes).toBe(780);
    expect(result.otMinutes).toBe(120);
    expect(result.bands).toEqual([
      { minutes: 60, multiplier: 2 },
      { minutes: 60, multiplier: 2.5 },
    ]);
    expect(result.otCents).toBe(22500);
    expect(result.totalCents).toBe(72500);
  });

  it('a guarantee above every listed tier skips pre-threshold bands and uses the top tier', () => {
    const fourTiers = profileWith({
      guaranteeMinutes: 900,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
        { afterMinutes: 840, multiplier: 2.5 },
        { afterMinutes: 960, multiplier: 3 },
      ],
    });
    const result = calculateAssignmentPay(1000, fourTiers, GBP_DAY)!;
    expect(result.regularMinutes).toBe(900);
    expect(result.paidMinutes).toBe(900);
    expect(result.otMinutes).toBe(100);
    expect(result.bands).toEqual([
      { minutes: 60, multiplier: 2.5 },
      { minutes: 40, multiplier: 3 },
    ]);
    expect(result.otCents).toBe(22500);
    expect(result.totalCents).toBe(72500);
  });

  it('a guarantee exactly on a tier boundary starts OT in that tier', () => {
    const threeTiers = profileWith({
      guaranteeMinutes: 720,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
        { afterMinutes: 840, multiplier: 2.5 },
      ],
    });
    const result = calculateAssignmentPay(780, threeTiers, GBP_DAY)!;
    expect(result.regularMinutes).toBe(720);
    expect(result.paidMinutes).toBe(720);
    expect(result.otMinutes).toBe(60);
    expect(result.bands).toEqual([{ minutes: 60, multiplier: 2 }]);
    expect(result.otCents).toBe(10000);
    expect(result.totalCents).toBe(60000);
  });

  it('rounds OT minutes up once and bands the rounded interval across tiers after a guarantee', () => {
    const threeTiers = profileWith({
      guaranteeMinutes: 780,
      roundMinutes: 15,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
        { afterMinutes: 840, multiplier: 2.5 },
      ],
    });
    // 850 worked − 780 threshold = 70 excess → 75 rounded: 60m @2 + 15m @2.5.
    const result = calculateAssignmentPay(850, threeTiers, GBP_DAY)!;
    expect(result.regularMinutes).toBe(780);
    expect(result.paidMinutes).toBe(780);
    expect(result.otMinutes).toBe(75);
    expect(result.bands).toEqual([
      { minutes: 60, multiplier: 2 },
      { minutes: 15, multiplier: 2.5 },
    ]);
    expect(result.otCents).toBe(13125);
    expect(result.totalCents).toBe(63125);
  });

  it('hourly guarantees use their own divisor and 3+ tiers above the guarantee', () => {
    const castHourly = calculateAssignmentPay(400, profileWith({ guaranteeMinutes: 480 }), GBP_HOUR)!;
    expect(castHourly.regularMinutes).toBe(400);
    expect(castHourly.paidMinutes).toBe(480);
    expect(castHourly.otMinutes).toBe(0);
    expect(castHourly.totalCents).toBe(40000);

    const threeTiers = profileWith({
      guaranteeMinutes: 720,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
        { afterMinutes: 840, multiplier: 2.5 },
      ],
    });
    const result = calculateAssignmentPay(900, threeTiers, GBP_HOUR)!;
    expect(result.regularMinutes).toBe(720);
    expect(result.paidMinutes).toBe(720);
    expect(result.otMinutes).toBe(180);
    expect(result.bands).toEqual([
      { minutes: 120, multiplier: 2 },
      { minutes: 60, multiplier: 2.5 },
    ]);
    // 12h × £50 = £600 regular; 2h @2× = £200 + 1h @2.5× = £125 → £925.
    expect(result.regularCents).toBe(60000);
    expect(result.otCents).toBe(32500);
    expect(result.totalCents).toBe(92500);
  });

  it('cast default tiers 8h/10h price OT at 1.5× then 2× with an hourly rate', () => {
    const cast = calculateAssignmentPay(690, CAST_PROFILE, { unit: 'hour', cents: 6000, currency: 'GBP', fx: 1 })!;
    expect(cast.regularMinutes).toBe(480);
    expect(cast.paidMinutes).toBe(480);
    expect(cast.otMinutes).toBe(210);
    expect(cast.bands).toEqual([
      { minutes: 120, multiplier: 1.5 },
      { minutes: 90, multiplier: 2 },
    ]);
    // £60/h: 8h = £480; 2h @1.5× = £180; 1h30 @2× = £180 → £840.
    expect(cast.regularCents).toBe(48000);
    expect(cast.otCents).toBe(36000);
    expect(cast.totalCents).toBe(84000);
  });

  it('time boundaries: zero worked, exact thresholds, and half-open tier bands', () => {
    const zeroDay = calculateAssignmentPay(0, CREW_PROFILE, GBP_DAY)!;
    expect(zeroDay).toEqual({
      regularMinutes: 0,
      paidMinutes: 600,
      otMinutes: 0,
      regularCents: 50000,
      otCents: 0,
      totalCents: 50000,
      bands: [],
    });
    expect(calculateAssignmentPay(0, CREW_PROFILE, GBP_HOUR)!.totalCents).toBe(0);
    expect(calculateAssignmentPay(0, CREW_PROFILE, { ...GBP_DAY, unit: 'flat' })!.totalCents).toBe(50000);

    const atFirst = calculateAssignmentPay(600, CREW_PROFILE, GBP_DAY)!;
    expect(atFirst).toMatchObject({ regularMinutes: 600, paidMinutes: 600, otMinutes: 0, totalCents: 50000 });

    const atSecond = calculateAssignmentPay(720, CREW_PROFILE, GBP_DAY)!;
    expect(atSecond.bands).toEqual([{ minutes: 120, multiplier: 1.5 }]);
    expect(atSecond.totalCents).toBe(65000);

    // 721 worked → 120m @1.5 + 1m @2; exact total 65166.667¢ → 65167¢.
    const oneOver = calculateAssignmentPay(721, CREW_PROFILE, GBP_DAY)!;
    expect(oneOver.regularMinutes + oneOver.otMinutes).toBe(721);
    expect(oneOver.bands).toEqual([
      { minutes: 120, multiplier: 1.5 },
      { minutes: 1, multiplier: 2 },
    ]);
    expect(oneOver.regularCents).toBe(50000);
    expect(oneOver.otCents).toBe(15167);
    expect(oneOver.totalCents).toBe(65167);
  });

  it('rejects malformed guarantees, rounding and tier multipliers', () => {
    expect(calculateAssignmentPay(600, profileWith({ guaranteeMinutes: -1 }), GBP_DAY)).toBeNull();
    expect(calculateAssignmentPay(600, profileWith({ guaranteeMinutes: 480.5 }), GBP_DAY)).toBeNull();
    expect(calculateAssignmentPay(600, profileWith({ roundMinutes: -15 }), GBP_DAY)).toBeNull();
    expect(calculateAssignmentPay(600, profileWith({
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 0 },
      ],
    }), GBP_DAY)).toBeNull();
    expect(calculateAssignmentPay(600, profileWith({
      tiers: [
        { afterMinutes: 600, multiplier: Number.NaN },
      ],
    }), GBP_DAY)).toBeNull();
  });
});
