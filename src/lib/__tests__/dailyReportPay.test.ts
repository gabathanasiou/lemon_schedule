import { describe, it, expect } from 'vitest';
import type { DailyReport, DailyReportActuals, DailyReportBaselineCrew, DailyReportBaselineElement } from '../../types';
import type { CapturedPay, PayAssignment, PayProfile } from '../payTypes';
import { starterPayProfiles } from '../payProfiles';
import { COVERED_WITHOUT_PAYER_ISSUE, resolveReportPay } from '../dailyReportPay';
import {
  regenerateDailyReport,
  removedCastAssignmentKey,
  removedReportCast,
  removedReportCrew,
} from '../dailyReportRegeneration';
import { mergeRegeneratedPay } from '../dailyReportPayRegeneration';
import { normalizeDailyReportFieldValue, resolveDailyReportCrew } from '../dailyReport';
import { reviewDailyReport } from '../dailyReportReview';

const GB_DAY_RATE = { unit: 'day' as const, cents: 50000, currency: 'GBP', fx: 1 };
const GB_HOUR_RATE = { unit: 'hour' as const, cents: 5000, currency: 'GBP', fx: 1 };

const CREW: DailyReportBaselineCrew = {
  slotId: 's1',
  personId: 'p1',
  name: 'Anna',
  roleKey: 'operator',
  roleLabel: 'Operator',
  dept: 'Camera',
  plannedCall: '08:00',
};

const MARY: DailyReportBaselineElement = {
  category: 'cast',
  key: '1',
  name: 'MARY',
  plannedCall: '08:00',
};

function makeReport(init: {
  crew?: DailyReportBaselineCrew[];
  cast?: DailyReportBaselineElement[];
  actuals?: DailyReportActuals;
  pay?: CapturedPay;
  payOverrides?: Record<string, PayAssignment>;
  plannedLunchMin?: number;
} = {}): DailyReport {
  return {
    id: 'report-1',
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
      ...(init.plannedLunchMin !== undefined ? { plannedLunchMin: init.plannedLunchMin } : { plannedLunchMin: 60 }),
      breaks: [],
      crew: init.crew ?? [],
      cast: init.cast ?? [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    actuals: init.actuals ?? {},
    ...(init.pay ? { pay: init.pay } : {}),
    ...(init.payOverrides ? { payOverrides: init.payOverrides } : {}),
  };
}

function capturedPay(sources: CapturedPay['sources'], settings?: Partial<CapturedPay['settings']>): CapturedPay {
  return {
    currency: 'GBP',
    settings: {
      profiles: starterPayProfiles(),
      ...settings,
    },
    sources,
  };
}

function profileWith(id: string, name = id): PayProfile {
  return { ...starterPayProfiles()[0], id, name };
}

describe('resolveReportPay', () => {
  it('uses zero for an explicit as-planned meal on a day without lunch, preserving unknowns', () => {
    const report = makeReport({ crew: [CREW], actuals: { day: { wrap: '13:50', lunch: { kind: 'asPlanned' } } } });
    delete report.baseline.plannedLunchMin;
    expect(resolveDailyReportCrew(report, CREW).lunch?.label).toBe('No break');
    expect(reviewDailyReport(report).rows[0]).toMatchObject({ workedMinutes: 350, deductedMinutes: 0 });
    report.baseline.plannedLunchLabel = 'Lunch';
    expect(resolveReportPay(report)[0].workedMinutes).toBeUndefined();
    delete report.baseline.plannedLunchLabel;
    delete report.actuals.day!.lunch;
    expect(resolveReportPay(report)[0].workedMinutes).toBeUndefined();
  });

  it('keeps a CWD running meal on the clock and deducts only separate unpaid breaks', () => {
    expect(normalizeDailyReportFieldValue('lunch', { kind: 'cwd' })).toEqual({ kind: 'cwd' });
    const report = makeReport({
      crew: [CREW],
      actuals: {
        day: { wrap: '13:50', lunch: { kind: 'minutes', minutes: 30 } },
        departments: { Camera: { lunch: { kind: 'cwd', start: '12:00', end: '12:20' } } },
      },
    });
    const review = reviewDailyReport(report);
    expect(review.rows[0]).toMatchObject({ workedMinutes: 350, deductedMinutes: 0 });
    expect(review.rows[0].issues).not.toContain('missed-meal');
    expect(review.blocking).toEqual([]);
    report.actuals.departments!.Camera.lunch!.additionalBreaks = [{ id: 'a', minutes: 10 }];
    expect(resolveReportPay(report)[0].workedMinutes).toBe(340);
    report.actuals.assignments = { s1: { lunch: { kind: 'minutes', minutes: 45 } } };
    expect(resolveReportPay(report)[0].workedMinutes).toBe(305);
  });

  it('keeps retained removed crew with recorded work as a priced row', () => {
    const ben: DailyReportBaselineCrew = {
      ...CREW, slotId: 's2', personId: 'p2', name: 'Ben',
    };
    const retainedKey = 'removed:s2:p2';
    const report = makeReport({
      crew: [CREW],
      actuals: {
        day: { lunch: { kind: 'minutes', minutes: 0 } },
        departments: { Camera: { wrap: '20:00' } },
        assignments: { [retainedKey]: { call: '08:10' } },
      },
      pay: capturedPay({
        'crew:s1': { rate: GB_DAY_RATE },
        [`crew:${retainedKey}`]: { rate: GB_DAY_RATE },
      }),
    });
    (report as DailyReport & { history?: DailyReport[] }).history = [{
      ...report,
      baseline: { ...report.baseline, crew: [CREW, ben] },
      actuals: {},
    }];
    const rows = resolveReportPay(report);
    const retained = rows.find(row => row.key === `crew:${retainedKey}`);
    expect(retained).toMatchObject({
      name: 'Ben', personKey: 'crew:p2', start: '08:10', finish: '20:00', workedMinutes: 710,
    });
    expect(retained?.totalCents).toBeGreaterThan(50000);
  });

  it('carries retained removed crew pay sources, settings and overrides on keep', () => {
    const ben: DailyReportBaselineCrew = {
      ...CREW, slotId: 's2', personId: 'p2', name: 'Ben',
    };
    const theo: DailyReportBaselineCrew = {
      ...CREW, slotId: 's2', personId: 'p4', name: 'Theo',
    };
    const retained = { ...ben, slotId: 'removed:s2:p2', noCall: true, note: 'No longer scheduled' };
    const stored = makeReport({
      crew: [CREW, ben],
      pay: capturedPay({
        'crew:s1': { rate: GB_DAY_RATE },
        'crew:s2': { rate: GB_HOUR_RATE, stages: { call: '08:10' } },
      }, {
        people: {
          'crew:p2': {
            profileId: 'crew',
            rate: GB_DAY_RATE,
            disposition: 'separate',
          },
        },
      }),
    });
    const fresh = makeReport({
      crew: [CREW, theo],
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE }, 'crew:s2': { rate: GB_HOUR_RATE } }),
    });
    const merged = mergeRegeneratedPay(
      stored.pay,
      fresh.pay!,
      stored.baseline,
      fresh.baseline,
      'keep',
      [retained],
    );
    expect(merged.sources['crew:removed:s2:p2']).toEqual(stored.pay!.sources['crew:s2']);
    expect(merged.settings.people?.['crew:p2']).toEqual(stored.pay!.settings.people?.['crew:p2']);

    const withOverride: DailyReport = {
      ...stored,
      actuals: { assignments: { 'removed:s2:p2': { call: '08:10' } } },
      payOverrides: {
        'crew:s2': { disposition: 'separate', rate: GB_DAY_RATE },
      },
    };
    const next = regenerateDailyReport(withOverride, fresh, 'keep');
    expect(next.payOverrides?.['crew:removed:s2:p2']).toEqual({ disposition: 'separate', rate: GB_DAY_RATE });
  });

  it('pays crew from the slot call including precall, inherited wrap and 45m lunch', () => {
    const report = makeReport({
      crew: [{ ...CREW, plannedCall: '06:30' }],
      actuals: {
        day: { wrap: '20:00', lunch: { kind: 'minutes', minutes: 45 } },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const [row] = resolveReportPay(report);
    expect(row).toMatchObject({
      key: 'crew:s1',
      personKey: 'crew:p1',
      name: 'Anna',
      role: 'Operator',
      dept: 'Camera',
      profileSource: 'default',
      rateSource: 'budget',
      start: '06:30',
      finish: '20:00',
      workedMinutes: 765,
      deductedMinutes: 45,
      covered: false,
    });
    expect(row.profile.id).toBe('crew');
    expect(row.rate).toEqual(GB_DAY_RATE);
    // 500/10h day + 120m @1.5 + 45m @2 = 725.00
    expect(row.otMinutes).toBe(165);
    expect(row.otCents).toBe(22500);
    expect(row.totalCents).toBe(72500);
  });

  it('starts cast at the configured arrival stage and lets a reported call win', () => {
    const base: { cast: DailyReportBaselineElement[]; actuals: DailyReportActuals; pay: CapturedPay } = {
      cast: [MARY],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' as const } } },
      pay: capturedPay({
        'cast:1': { rate: GB_HOUR_RATE, stages: { arrival: '07:30' } },
      }),
    };
    const [arrival] = resolveReportPay(makeReport(base));
    expect(arrival.start).toBe('07:30');
    expect(arrival.finish).toBe('19:00');
    expect(arrival.workedMinutes).toBe(690);
    // 07:30–19:00 = 11h30: 8h regular, 2h @1.5 (15,000) + 1h30 @2 (15,000)
    expect(arrival.otMinutes).toBe(210);
    expect(arrival.otCents).toBe(30000);
    expect(arrival.totalCents).toBe(70000);
    expect(arrival.issues).toContain('missed-meal');

    const [reported] = resolveReportPay(makeReport({
      ...base,
      actuals: {
        cast: { '1': { call: '07:15', wrap: '18:00', lunch: { kind: 'minutes', minutes: 30 } } },
      },
    }));
    expect(reported.start).toBe('07:15');
    expect(reported.finish).toBe('18:00');
    expect(reported.workedMinutes).toBe(615);
  });

  it('flags a missing paid stage instead of falling back to the day call', () => {
    const report = makeReport({
      cast: [MARY],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'cast:1': { rate: GB_HOUR_RATE } }),
    });
    const [row] = resolveReportPay(report);
    expect(row.start).toBeUndefined();
    expect(row.finish).toBe('19:00');
    expect(row.workedMinutes).toBeUndefined();
    expect(row.totalCents).toBeUndefined();
    expect(row.issues).toContain('Missing paid stage: arrival');
    expect(row.issues).toContain('missing-start');
  });

  it('shows time even when the rate is missing, and blocks pay when wrap is unknown', () => {
    const noRate = makeReport({
      crew: [CREW],
      actuals: {
        day: { wrap: '18:00', lunch: { kind: 'minutes', minutes: 30 } },
      },
      pay: capturedPay({ 'crew:s1': { issue: 'No linked Budget rate for this person' } }),
    });
    const [row] = resolveReportPay(noRate);
    expect(row.start).toBe('08:00');
    expect(row.finish).toBe('18:00');
    expect(row.workedMinutes).toBe(570);
    expect(row.rate).toBeUndefined();
    expect(row.rateSource).toBe('missing');
    expect(row.totalCents).toBeUndefined();
    expect(row.issues).toContain('No linked Budget rate for this person');

    const noWrap = makeReport({
      crew: [CREW],
      actuals: { day: { lunch: { kind: 'minutes', minutes: 30 } } },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const [blocked] = resolveReportPay(noWrap);
    expect(blocked.finish).toBeUndefined();
    expect(blocked.workedMinutes).toBeUndefined();
    expect(blocked.totalCents).toBeUndefined();
    expect(blocked.issues).toContain('missing-finish');
  });

  it('inherits wrap and lunch per field from department then day and lets an assignment reset it', () => {
    const report = makeReport({
      crew: [CREW],
      actuals: {
        day: { wrap: '19:00', lunch: { kind: 'minutes', minutes: 45 } },
        departments: { Camera: { wrap: '20:00', lunch: { kind: 'missed' } } },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_HOUR_RATE } }),
    });
    const [inherited] = resolveReportPay(report);
    expect(inherited.start).toBe('08:00');
    expect(inherited.finish).toBe('20:00');
    expect(inherited.workedMinutes).toBe(720);
    expect(inherited.issues).toContain('missed-meal');

    const [personal] = resolveReportPay(makeReport({
      crew: [CREW],
      actuals: {
        day: { wrap: '19:00', lunch: { kind: 'minutes', minutes: 45 } },
        departments: { Camera: { wrap: '20:00', lunch: { kind: 'missed' } } },
        assignments: { s1: { lunch: { kind: 'minutes', minutes: 20 } } },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_HOUR_RATE } }),
    }));
    expect(personal.finish).toBe('20:00');
    expect(personal.workedMinutes).toBe(700);
    expect(personal.issues).not.toContain('missed-meal');
  });

  it('resolves profile and rate precedence day > individual > department > default', () => {
    const settingsProfiles = [
      ...starterPayProfiles(),
      profileWith('deptProf'),
      profileWith('indProf'),
      profileWith('dayProf'),
    ];
    const base: { crew: DailyReportBaselineCrew[]; actuals: DailyReportActuals } = {
      crew: [CREW],
      actuals: { day: { wrap: '18:00', lunch: { kind: 'minutes', minutes: 30 } } },
    };
    const pay = capturedPay(
      { 'crew:s1': { rate: GB_DAY_RATE } },
      {
        profiles: settingsProfiles,
        departments: { Camera: 'deptProf' },
        people: { 'crew:p1': { profileId: 'indProf', rate: GB_HOUR_RATE } },
      },
    );

    const [department] = resolveReportPay(makeReport({
      ...base,
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }, {
        profiles: settingsProfiles,
        departments: { Camera: 'deptProf' },
      }),
    }));
    expect(department.profile.id).toBe('deptProf');
    expect(department.profileSource).toBe('department');
    expect(department.rateSource).toBe('budget');

    const [individual] = resolveReportPay(makeReport({ ...base, pay }));
    expect(individual.profile.id).toBe('indProf');
    expect(individual.profileSource).toBe('individual');
    expect(individual.rateSource).toBe('individual');
    expect(individual.rate).toEqual(GB_HOUR_RATE);

    const [day] = resolveReportPay(makeReport({
      ...base,
      pay,
      payOverrides: { 'crew:s1': { profileId: 'dayProf', rate: { ...GB_DAY_RATE, cents: 60000 } } },
    }));
    expect(day.profile.id).toBe('dayProf');
    expect(day.profileSource).toBe('day');
    expect(day.rateSource).toBe('day');
    expect(day.rate?.cents).toBe(60000);
    // £600/10h day, 9h30 worked, 30m unpaid: no OT; guaranteed day £600
    expect(day.totalCents).toBe(60000);
  });

  it('requires a disposition for duplicate person assignments before paying', () => {
    const crew: DailyReportBaselineCrew[] = [
      { ...CREW, slotId: 's1' },
      { ...CREW, slotId: 's2', roleKey: 'gaffer', roleLabel: 'Gaffer' },
    ];
    const base: { crew: DailyReportBaselineCrew[]; actuals: DailyReportActuals } = {
      crew,
      actuals: { day: { wrap: '18:00', lunch: { kind: 'minutes', minutes: 30 } } },
    };
    const pay = capturedPay({
      'crew:s1': { rate: GB_HOUR_RATE },
      'crew:s2': { rate: GB_HOUR_RATE },
    });

    const ambiguous = resolveReportPay(makeReport({ ...base, pay }));
    expect(ambiguous).toHaveLength(2);
    for (const row of ambiguous) {
      expect(row.issues).toContain('Ambiguous duplicate assignment');
      expect(row.workedMinutes).toBe(570);
      expect(row.totalCents).toBeUndefined();
    }

    const separate = resolveReportPay(makeReport({
      ...base,
      pay,
      payOverrides: {
        'crew:s1': { disposition: 'separate' },
        'crew:s2': { disposition: 'separate' },
      },
    }));
    expect(separate.map(row => row.covered)).toEqual([false, false]);
    for (const row of separate) {
      expect(row.issues).not.toContain('Ambiguous duplicate assignment');
      // 9h30 @ £50/h = £475, no OT
      expect(row.totalCents).toBe(47500);
    }

    const covered = resolveReportPay(makeReport({
      ...base,
      pay,
      payOverrides: {
        'crew:s1': { disposition: 'separate' },
        'crew:s2': { disposition: 'covered' },
      },
    }));
    expect(covered[0].covered).toBe(false);
    expect(covered[0].totalCents).toBe(47500);
    expect(covered[1].covered).toBe(true);
    expect(covered[1].totalCents).toBeUndefined();
    expect(covered[1].workedMinutes).toBe(570);
    expect(covered[1].issues).not.toContain(COVERED_WITHOUT_PAYER_ISSUE);
  });

  it('treats a sole or inherited Covered assignment as unresolved, never silent zero', () => {
    const sole = resolveReportPay(makeReport({
      cast: [MARY],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'cast:1': { rate: GB_HOUR_RATE } }),
      payOverrides: { 'cast:1': { disposition: 'covered' } },
    }));
    expect(sole).toHaveLength(1);
    expect(sole[0]).toMatchObject({ name: 'MARY', covered: false });
    expect(sole[0].issues).toContain(COVERED_WITHOUT_PAYER_ISSUE);
    expect(sole[0].totalCents).toBeUndefined();

    const inherited = resolveReportPay(makeReport({
      crew: [CREW],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'crew:s1': { rate: GB_HOUR_RATE } }, {
        people: { 'crew:p1': { disposition: 'covered' } },
      }),
    }));
    expect(inherited).toHaveLength(1);
    expect(inherited[0].covered).toBe(false);
    expect(inherited[0].issues).toContain(COVERED_WITHOUT_PAYER_ISSUE);
    expect(inherited[0].totalCents).toBeUndefined();

    const duo = [CREW, { ...CREW, slotId: 's2', roleKey: 'gaffer', roleLabel: 'Gaffer' }];
    const allCovered = resolveReportPay(makeReport({
      crew: duo,
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({
        'crew:s1': { rate: GB_HOUR_RATE },
        'crew:s2': { rate: GB_HOUR_RATE },
      }),
      payOverrides: {
        'crew:s1': { disposition: 'covered' },
        'crew:s2': { disposition: 'covered' },
      },
    }));
    expect(allCovered.map(row => row.covered)).toEqual([false, false]);
    for (const row of allCovered) {
      expect(row.issues).toContain(COVERED_WITHOUT_PAYER_ISSUE);
      expect(row.totalCents).toBeUndefined();
    }
  });

  it('keeps removed cast with recorded work, frozen terms, settings and overrides once across repeated keep regenerations', () => {
    const GEORGE: DailyReportBaselineElement = {
      category: 'cast', key: '1', boardId: '1', name: 'GEORGE', plannedCall: '08:00',
    };
    const LUCILLE: DailyReportBaselineElement = {
      category: 'cast', key: '2', boardId: '2', name: 'LUCILLE', plannedCall: '09:00',
    };
    const stored = makeReport({
      cast: [GEORGE, LUCILLE],
      actuals: {
        day: { wrap: '19:00', lunch: { kind: 'missed' } },
        cast: { '1': { call: '07:10', wrap: '18:00' }, '2': { call: '08:15' } },
      },
      pay: capturedPay({
        'cast:1': { rate: GB_DAY_RATE, stages: { arrival: '07:00' } },
        'cast:2': { rate: GB_HOUR_RATE, stages: { arrival: '08:30' } },
      }, {
        people: {
          'cast:1': { profileId: 'cast', rate: { ...GB_DAY_RATE, cents: 52000 }, disposition: 'separate' },
        },
      }),
      payOverrides: {
        'cast:1': { profileId: 'cast', rate: { ...GB_HOUR_RATE, cents: 7000 } },
      },
    });
    const fresh = makeReport({
      cast: [LUCILLE],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'cast:2': { rate: GB_DAY_RATE, stages: { arrival: '10:00' } } }),
    });
    const next = regenerateDailyReport(stored, fresh, 'keep');
    const removed = removedReportCast(next);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ key: '1', name: 'GEORGE', plannedCall: '08:00' });
    expect(removed[0].actual).toEqual({ call: '07:10', wrap: '18:00' });
    expect(next.actuals.cast?.['1']).toBeUndefined();
    expect(next.actuals.cast?.['2']).toEqual({ call: '08:15' });
    const retainedKey = removedCastAssignmentKey(removed[0]);
    expect(retainedKey).not.toBe('cast:1');
    expect(next.payOverrides?.[retainedKey]).toEqual(stored.payOverrides?.['cast:1']);
    expect(next.payOverrides?.['cast:1']).toBeUndefined();
    expect(next.pay?.sources[retainedKey]).toEqual(stored.pay!.sources['cast:1']);
    expect(next.pay?.settings.people?.[retainedKey]).toEqual(stored.pay!.settings.people?.['cast:1']);

    const merged = mergeRegeneratedPay(
      stored.pay,
      fresh.pay!,
      stored.baseline,
      next.baseline,
      'keep',
      removedReportCrew(next),
      removed,
      removedReportCast(stored),
    );
    const rows = resolveReportPay({ ...next, pay: merged });
    expect(rows.map(row => row.name).sort()).toEqual(['GEORGE', 'LUCILLE']);
    const george = rows.find(row => row.name === 'GEORGE')!;
    expect(george.key).toBe(retainedKey);
    expect(george.rate).toEqual({ ...GB_HOUR_RATE, cents: 7000 });
    expect(george.totalCents).toBeGreaterThan(0);
    expect(george.issues).not.toContain(COVERED_WITHOUT_PAYER_ISSUE);

    // Repeated keep carry: no duplicate retained rows/keys and identical total.
    const stored2: DailyReport = { ...next, pay: merged };
    const next2 = regenerateDailyReport(stored2, fresh, 'keep');
    const removed2 = removedReportCast(next2);
    expect(removed2).toHaveLength(1);
    expect(next2.actuals.removedCast).toHaveLength(1);
    const merged2 = mergeRegeneratedPay(
      merged,
      fresh.pay!,
      next.baseline,
      next2.baseline,
      'keep',
      removedReportCrew(next2),
      removed2,
      removed,
    );
    const rows2 = resolveReportPay({ ...next2, pay: merged2 });
    expect(rows2).toHaveLength(2);
    expect(rows2.find(row => row.name === 'GEORGE')).toMatchObject({
      key: retainedKey,
      totalCents: george.totalCents,
    });
    expect(merged2.sources[retainedKey]).toEqual(merged.sources[retainedKey]);
    expect(merged2.settings.people?.[retainedKey]).toEqual(merged.settings.people?.[retainedKey]);

    // Same cast returns after a clean removal (its Board ID was not occupied
    // by another person in the prior baseline): recorded work and frozen terms
    // move back to the active key and the removed row disappears.
    const returning = makeReport({
      cast: [GEORGE, LUCILLE],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({
        'cast:1': { rate: GB_HOUR_RATE, stages: { arrival: '08:45' } },
        'cast:2': { rate: GB_HOUR_RATE, stages: { arrival: '10:15' } },
      }),
    });
    const back = regenerateDailyReport(stored2, returning, 'keep');
    expect(removedReportCast(back)).toEqual([]);
    expect(back.actuals.removedCast).toBeUndefined();
    expect(back.actuals.cast).toEqual({
      '1': { call: '07:10', wrap: '18:00' },
      '2': { call: '08:15' },
    });
    expect(back.payOverrides?.['cast:1']).toEqual(stored.payOverrides?.['cast:1']);
    expect(back.payOverrides?.[retainedKey]).toBeUndefined();
    const mergedBack = mergeRegeneratedPay(
      merged2,
      returning.pay!,
      next2.baseline,
      back.baseline,
      'keep',
      removedReportCrew(back),
      removedReportCast(back),
      removed2,
    );
    const backRows = resolveReportPay({ ...back, pay: mergedBack });
    expect(backRows.filter(row => row.name === 'GEORGE')).toHaveLength(1);
    expect(backRows.find(row => row.name === 'GEORGE')).toMatchObject({
      key: 'cast:1',
      rate: { ...GB_HOUR_RATE, cents: 7000 },
    });
    expect(mergedBack.settings.people?.[retainedKey]).toBeUndefined();
    expect(mergedBack.sources[retainedKey]).toBeUndefined();
    expect(mergedBack.sources['cast:1']).toEqual(stored.pay!.sources['cast:1']);
  });

  it('isolates a removed cast from a recycled Board ID', () => {
    const GEORGE: DailyReportBaselineElement = {
      category: 'cast', key: '1', boardId: '1', name: 'GEORGE', plannedCall: '08:00',
    };
    const NEW_PERSON: DailyReportBaselineElement = {
      category: 'cast', key: '1', boardId: '1', name: 'NEW PERSON', plannedCall: '09:00',
    };
    const stored = makeReport({
      cast: [GEORGE],
      actuals: {
        day: { wrap: '18:00', lunch: { kind: 'missed' } },
        cast: { '1': { call: '07:15' } },
      },
      pay: capturedPay({
        'cast:1': { rate: GB_HOUR_RATE, stages: { arrival: '07:10' } },
      }, {
        people: {
          'cast:1': { profileId: 'cast', rate: { ...GB_DAY_RATE, cents: 61000 }, disposition: 'separate' },
        },
      }),
      payOverrides: { 'cast:1': { profileId: 'cast' } },
    });
    const recycled = makeReport({
      cast: [NEW_PERSON],
      actuals: { day: { wrap: '18:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'cast:1': { rate: GB_HOUR_RATE, stages: { arrival: '09:00' } } }),
    });
    const next = regenerateDailyReport(stored, recycled, 'keep');
    const removed = removedReportCast(next);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ key: '1', name: 'GEORGE' });
    expect(next.actuals.cast).toBeUndefined();
    const retainedKey = removedCastAssignmentKey(removed[0]);
    expect(next.payOverrides?.[retainedKey]).toEqual(stored.payOverrides?.['cast:1']);
    expect(next.payOverrides?.['cast:1']).toBeUndefined();
    const merged = mergeRegeneratedPay(
      stored.pay,
      recycled.pay!,
      stored.baseline,
      next.baseline,
      'keep',
      [],
      removed,
      removedReportCast(stored),
    );
    const rows = resolveReportPay({ ...next, pay: merged });
    expect(rows).toHaveLength(2);
    const george = rows.find(row => row.name === 'GEORGE')!;
    const newcomer = rows.find(row => row.name === 'NEW PERSON')!;
    expect(george.key).toBe(retainedKey);
    expect(george.rate).toEqual({ ...GB_DAY_RATE, cents: 61000 });
    expect(george.totalCents).toBeGreaterThan(0);
    expect(newcomer.key).toBe('cast:1');
    expect(newcomer.rate).toBeUndefined();
    expect(newcomer.totalCents).toBeUndefined();
    expect(newcomer.issues.join(' ')).toMatch(/identity mismatch/i);
    expect(merged.settings.people?.['cast:1']).toBeUndefined();
    expect(merged.settings.people?.[retainedKey]).toEqual(stored.pay!.settings.people?.['cast:1']);
    expect(merged.sources[retainedKey]).toEqual(stored.pay!.sources['cast:1']);
  });
});
