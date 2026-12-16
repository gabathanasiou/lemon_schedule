import { describe, expect, it } from 'vitest';
import type {
  DailyReport,
  DailyReportActuals,
  DailyReportBaselineCrew,
  DailyReportBaselineElement,
  DailyReportBaselineResource,
} from '../../types';
import type { CapturedPay, PayAssignment, PayProfile, PayRate } from '../payTypes';
import { starterPayProfiles } from '../payProfiles';
import { COVERED_WITHOUT_PAYER_ISSUE, resolveReportPay } from '../dailyReportPay';
import { resourceKey } from '../dailyReportResources';
import { reviewDailyReport, type ReportConfirmation } from '../dailyReportReview';

const GB_DAY_RATE: PayRate = { unit: 'day', cents: 50000, currency: 'GBP', fx: 1 };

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

const PICTURE_CAR: DailyReportBaselineResource = {
  category: 'vehicles',
  key: 'car-1',
  name: 'Picture Car',
  plannedStages: { arrive: '08:00', ready: '08:30' },
};

function makeReport(init: {
  crew?: DailyReportBaselineCrew[];
  cast?: DailyReportBaselineElement[];
  resources?: DailyReportBaselineResource[];
  actuals?: DailyReportActuals;
  pay?: CapturedPay;
  payOverrides?: Record<string, PayAssignment>;
  plannedLunchMin?: number;
} = {}): DailyReport {
  return {
    id: 'report-review-1',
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
      plannedLunchMin: init.plannedLunchMin ?? 60,
      breaks: [],
      crew: init.crew ?? [],
      cast: init.cast ?? [],
      elements: [],
      ...(init.resources ? { resources: init.resources } : {}),
      scenes: [],
      locations: { keys: [] },
    },
    actuals: init.actuals ?? {},
    ...(init.pay ? { pay: init.pay } : {}),
    ...(init.payOverrides ? { payOverrides: init.payOverrides } : {}),
  };
}

function capturedPay(
  sources: CapturedPay['sources'],
  settings?: Partial<CapturedPay['settings']>,
): CapturedPay {
  return {
    currency: 'GBP',
    settings: {
      profiles: starterPayProfiles(),
      ...settings,
    },
    sources,
  };
}

const completeCrewActuals = (): DailyReportActuals => ({
  day: { wrap: '18:00', lunch: { kind: 'minutes', minutes: 30 } },
});

describe('reviewDailyReport', () => {
  it('returns canonical resolveReportPay rows and allows valid overnight shifts', () => {
    const report = makeReport({
      crew: [{ ...CREW, plannedCall: '22:00' }],
      plannedLunchMin: 30,
      actuals: {
        day: {
          wrap: '06:00',
          lunch: { kind: 'minutes', minutes: 30, start: '01:00', end: '01:30' },
        },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const before = JSON.stringify(report);
    const review = reviewDailyReport(report);

    expect(review).toEqual({ blocking: [], warnings: [], rows: resolveReportPay(report), issues: [], issueGroups: [] });
    expect(review.rows[0]).toMatchObject({
      key: 'crew:s1',
      start: '22:00',
      finish: '06:00',
      workedMinutes: 450,
    });
    expect(JSON.stringify(report)).toBe(before);

    const confirmation: ReportConfirmation = {
      confirmedAt: '2026-12-15T21:00:00Z',
      review,
    };
    expect(confirmation.review.rows).toEqual(review.rows);
    const correction: ReportConfirmation = {
      confirmedAt: '2026-12-16T09:00:00Z',
      reason: 'Corrected wrap time',
      review,
    };
    expect(correction.reason).toBe('Corrected wrap time');
  });

  it('blocks contradictory times but never treats incomplete timing as a contradiction', () => {
    const conflict = makeReport({
      crew: [CREW],
      actuals: {
        day: {
          wrap: '20:00',
          lunch: { kind: 'minutes', minutes: 60, start: '12:00', end: '12:45' },
        },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const conflictReview = reviewDailyReport(conflict);
    expect(conflictReview.blocking).toContain('Anna: meal total conflicts with its start/end interval');
    expect(conflictReview.warnings).not.toContain('Anna: meal total conflicts with its start/end interval');

    const outside = makeReport({
      crew: [CREW],
      actuals: {
        day: {
          wrap: '12:00',
          lunch: { kind: 'minutes', minutes: 30, start: '12:30', end: '13:00' },
        },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    expect(reviewDailyReport(outside).blocking).toContain('Anna: meal interval falls outside the shift');

    const deductions = makeReport({
      crew: [CREW],
      actuals: {
        day: {
          wrap: '09:00',
          lunch: {
            kind: 'minutes',
            minutes: 45,
            additionalBreaks: [{ id: 'b1', minutes: 45 }],
          },
        },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    expect(reviewDailyReport(deductions).blocking).toContain('Anna: deductible breaks exceed the shift');

    const incomplete = makeReport({
      crew: [CREW],
      actuals: {
        day: { lunch: { kind: 'minutes', start: '12:00' } },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const incompleteReview = reviewDailyReport(incomplete);
    expect(incompleteReview.blocking).toEqual([]);
    expect(incompleteReview.warnings).toEqual(expect.arrayContaining([
      'Anna: missing finish time',
      'Anna: meal duration unknown',
      'Anna: meal interval is incomplete',
      'Anna: pay incomplete — cannot calculate until timing is complete',
    ]));
    expect(incompleteReview.rows[0].totalCents).toBeUndefined();
  });

  it('still blocks contradictory meal intervals when the pay profile has paid breaks', () => {
    const paidProfile: PayProfile = {
      ...starterPayProfiles()[0],
      id: 'paid-crew',
      name: 'Paid breaks crew',
      paidBreaks: true,
    };
    const report = makeReport({
      crew: [CREW],
      actuals: {
        day: {
          wrap: '20:00',
          lunch: { kind: 'minutes', minutes: 60, start: '12:00', end: '12:45' },
        },
      },
      pay: capturedPay(
        { 'crew:s1': { rate: GB_DAY_RATE } },
        { profiles: [...starterPayProfiles(), paidProfile] },
      ),
      payOverrides: { 'crew:s1': { profileId: 'paid-crew' } },
    });
    const resolved = resolveReportPay(report)[0];
    expect(resolved.profile.paidBreaks).toBe(true);
    expect(resolved.issues).not.toContain('meal-conflict');

    const review = reviewDailyReport(report);
    expect(review.blocking).toContain('Anna: meal total conflicts with its start/end interval');
  });

  it('warns on missing or unverified timing and missing paid stages without blocking', () => {
    const noStart = makeReport({
      cast: [MARY],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'cast:1': { rate: GB_DAY_RATE } }),
    });
    const noStartReview = reviewDailyReport(noStart);
    expect(noStartReview.blocking).toEqual([]);
    expect(noStartReview.warnings).toEqual(expect.arrayContaining([
      'MARY: missing start time',
      'MARY: Missing paid stage: arrival',
      'MARY: meal missed',
      'MARY: pay incomplete — cannot calculate until timing is complete',
    ]));
    expect(noStartReview.rows[0].start).toBeUndefined();
    expect(noStartReview.rows[0].totalCents).toBeUndefined();

    const shortMeal = makeReport({
      crew: [CREW],
      actuals: {
        day: { wrap: '20:00', lunch: { kind: 'minutes', minutes: 45 } },
      },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }),
    });
    const shortReview = reviewDailyReport(shortMeal);
    expect(shortReview.blocking).toEqual([]);
    expect(shortReview.warnings).toContain('Anna: meal shorter than planned');
  });

  it('does not block missing rates and keeps rows unresolved rather than zero', () => {
    const report = makeReport({
      crew: [CREW],
      actuals: completeCrewActuals(),
      pay: capturedPay({ 'crew:s1': {} }),
    });
    const review = reviewDailyReport(report);
    expect(review.blocking).toEqual([]);
    expect(review.warnings).toContain('Anna: pay incomplete — missing rate (not treated as zero)');
    expect(review.rows).toEqual(resolveReportPay(report));
    expect(review.rows[0].rate).toBeUndefined();
    expect(review.rows[0].totalCents).toBeUndefined();
    expect(review.rows[0].workedMinutes).toBe(570);

    const capturedIssue = makeReport({
      crew: [CREW],
      actuals: completeCrewActuals(),
      pay: capturedPay({ 'crew:s1': { issue: 'No linked Budget rate for this person' } }),
    });
    const issueReview = reviewDailyReport(capturedIssue);
    expect(issueReview.blocking).toEqual([]);
    expect(issueReview.warnings).toContain('Anna: pay incomplete — No linked Budget rate for this person');
    expect(issueReview.rows[0].totalCents).toBeUndefined();
  });

  it('warns when a Covered assignment has no separately paid peer', () => {
    const report = makeReport({
      cast: [MARY],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({
        'cast:1': { rate: GB_DAY_RATE, stages: { arrival: '07:00' } },
      }),
      payOverrides: { 'cast:1': { disposition: 'covered' } },
    });
    const review = reviewDailyReport(report);
    expect(review.blocking).toEqual([]);
    expect(review.rows[0].covered).toBe(false);
    expect(review.warnings.join(' ')).toContain(COVERED_WITHOUT_PAYER_ISSUE);
  });

  it('retains distinct pay issues on the same row in one display group', () => {
    const report = makeReport({
      crew: [CREW],
      actuals: completeCrewActuals(),
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE } }, { departments: { Camera: 'dept-missing' } }),
      payOverrides: { 'crew:s1': { profileId: 'day-missing' } },
    });
    const review = reviewDailyReport(report);
    const payWarnings = review.warnings.filter(warning => warning.startsWith('Anna: pay incomplete'));
    expect(payWarnings).toEqual(expect.arrayContaining([
      'Anna: pay incomplete — Unknown pay profile: dept-missing',
      'Anna: pay incomplete — Unknown pay profile: day-missing',
    ]));
    expect(payWarnings).toHaveLength(2);
    const group = review.issueGroups.find(item => item.key === 'pay-incomplete')!;
    expect(group.count).toBe(2);
    expect(group.issues).toHaveLength(2);
  });

  it('keeps same-named people as separate issues and counts them', () => {
    const second: DailyReportBaselineCrew = { ...CREW, slotId: 's2', personId: 'p2', name: 'Anna' };
    const report = makeReport({
      crew: [CREW, second],
      actuals: { day: { wrap: '19:00', lunch: { kind: 'missed' } } },
      pay: capturedPay({ 'crew:s1': { rate: GB_DAY_RATE }, 'crew:s2': { rate: GB_DAY_RATE } }),
    });
    const review = reviewDailyReport(report);
    expect(review.warnings.filter(warning => warning === 'Anna: meal missed')).toHaveLength(2);
    const missedMeal = review.issueGroups.find(group => group.key === 'timing:missed-meal')!;
    expect(missedMeal.count).toBe(2);
    expect(missedMeal.issues).toHaveLength(2);
    expect(missedMeal.subjects).toEqual(['Anna']);
  });

  it('flags incomplete resources for explicit review without blocking', () => {
    const resources: DailyReportBaselineResource[] = [
      PICTURE_CAR,
      {
        category: 'props',
        key: 'sword',
        name: 'Hero Sword',
        plannedStages: {},
      },
      {
        category: 'props',
        key: 'unused',
        name: 'Unused Prop',
        plannedStages: { arrive: '08:00' },
      },
    ];
    const partial = makeReport({
      resources,
      actuals: {
        resources: {
          [resourceKey('vehicles', 'car-1')]: { status: 'used', stages: { arrive: '08:15' } },
          [resourceKey('props', 'sword')]: { status: 'used', released: '17:00' },
        },
      },
    });
    const partialReview = reviewDailyReport(partial);
    expect(partialReview.blocking).toEqual([]);
    expect(partialReview.warnings).toEqual([
      'Resource "Picture Car": missing actual timing for ready',
      'Resource "Picture Car": release time not reported',
      'Resource "Unused Prop": resource status not reported',
    ]);
    // Structured cause groups keep counts, subjects and the full accessible list.
    expect(partialReview.issueGroups.map(group => [group.key, group.count, group.subjects])).toEqual([
      ['resource-stage-timing', 1, ['Picture Car']],
      ['resource-release', 1, ['Picture Car']],
      ['resource-status', 1, ['Unused Prop']],
    ]);
    expect(partialReview.issues).toHaveLength(partialReview.warnings.length);
    expect(partialReview.issues.every(issue => !issue.unclassified && !issue.blocking)).toBe(true);
    expect(partialReview.issueGroups.flatMap(group => group.issues.map(issue => issue.message))).toEqual(partialReview.warnings);

    const complete = makeReport({
      resources,
      actuals: {
        resources: {
          [resourceKey('vehicles', 'car-1')]: {
            status: 'used',
            stages: { arrive: '08:15', ready: '08:40' },
            released: '17:10',
          },
          [resourceKey('props', 'sword')]: { status: 'used', released: '17:00' },
          [resourceKey('props', 'unused')]: { status: 'unused' },
        },
      },
    });
    const completeReview = reviewDailyReport(complete);
    expect(completeReview).toEqual({ blocking: [], warnings: [], rows: [], issues: [], issueGroups: [] });
  });
});
