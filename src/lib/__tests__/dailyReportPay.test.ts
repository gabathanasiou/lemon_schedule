import { describe, it, expect } from 'vitest';
import type { DailyReport, DailyReportActuals, DailyReportBaselineCrew, DailyReportBaselineElement } from '../../types';
import type { CapturedPay, PayAssignment, PayProfile } from '../payTypes';
import { starterPayProfiles } from '../payProfiles';
import { resolveReportPay } from '../dailyReportPay';
import { regenerateDailyReport } from '../dailyReportRegeneration';
import { mergeRegeneratedPay } from '../dailyReportPayRegeneration';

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
  });
});
