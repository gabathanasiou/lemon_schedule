import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../components/InlineGlideTable', async () => {
  const ReactModule = await import('react');
  return {
    default: (props: { rows?: unknown[]; columns?: { key: string; label: string }[] }) =>
      ReactModule.createElement(
        'div',
        {
          'data-daily-report-turnaround-grid': 'true',
          'data-mock-columns': (props.columns || []).map(column => `${column.key}:${column.label}`).join('|'),
        },
        JSON.stringify(props.rows || []),
      ),
  };
});
import type { DailyReport, DailyReportActuals, DailyReportBaselineCrew, DailyReportSource } from '../../types';
import DailyReportTurnaroundCard from '../../components/production/day/dailyReport/DailyReportTurnaroundCard';
import {
  formatTurnaroundNextCall,
  formatTurnaroundRest,
  projectDailyReportTurnaround,
  turnaroundRestMinutes,
  type TurnaroundDayLike,
} from '../dailyReportTurnaround';
import { starterPayProfiles } from '../payProfiles';
import type { CapturedPay, PayProfile } from '../payTypes';

const UTC = 'UTC';

function crew(
  slotId: string,
  personId: string,
  name: string,
  overrides: Partial<DailyReportBaselineCrew> = {},
): DailyReportBaselineCrew {
  return {
    slotId,
    personId,
    name,
    roleKey: 'camera',
    roleLabel: 'Operator',
    dept: 'Camera',
    plannedCall: '08:00',
    ...overrides,
  };
}

function makeReport(
  date: string,
  crewRows: DailyReportBaselineCrew[],
  actuals: DailyReportActuals = {},
  generalCall = '08:00',
  sourceOverrides: Partial<DailyReportSource> = {},
): DailyReport {
  return {
    id: 'dr-turnaround',
    status: 'draft',
    revision: 1,
    createdAt: '2026-12-15T07:00:00.000Z',
    source: {
      scheduleVersionId: 'sv-1',
      scheduleVersionName: 'Schedule v1',
      calendarVersionId: 'cv-1',
      calendarVersionName: 'Calendar v1',
      sectionIndex: 1,
      date,
      dayLabel: 'Day 1',
      ...sourceOverrides,
    },
    baseline: {
      dayLabel: 'Day 1',
      date,
      chronoDay: 1,
      generalCall,
      plannedWrap: '20:00',
      firstCall: generalCall,
      breaks: [],
      crew: crewRows,
      cast: [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    actuals,
  };
}

interface DayIdentity {
  productionDayId?: string;
  governingRowId?: string;
  daybreakProductionDayId?: string;
}

function makeDay(
  date: string,
  label: string,
  chronoDay: number,
  entries: {
    personId: string;
    resolvedCall: string;
    role?: string;
    noCall?: boolean;
  }[],
  identity: DayIdentity = {},
): TurnaroundDayLike {
  return {
    date,
    label,
    chronoDay,
    ...(identity.productionDayId || identity.daybreakProductionDayId ? {
      meta: { productionDayId: identity.productionDayId },
    } : {}),
    ...(identity.governingRowId || identity.daybreakProductionDayId ? {
      daybreakRow: {
        id: identity.governingRowId,
        ...(identity.daybreakProductionDayId ? { daybreakMeta: { productionDayId: identity.daybreakProductionDayId } } : {}),
      },
    } : {}),
    crew: entries.map(entry => ({
      person: { id: entry.personId },
      role: entry.role || 'camera',
      resolvedCall: entry.resolvedCall,
      noCall: entry.noCall,
    })),
  };
}

function projectUTC(report: DailyReport, days: readonly TurnaroundDayLike[]) {
  return projectDailyReportTurnaround(report, days, UTC);
}

function profileWith(over: Partial<PayProfile> = {}): PayProfile {
  return {
    id: 'crew',
    name: 'Crew',
    dayMinutes: 600,
    tiers: [
      { afterMinutes: 600, multiplier: 1.5 },
      { afterMinutes: 720, multiplier: 2 },
    ],
    roundMinutes: 1,
    paidBreaks: false,
    startStage: 'call',
    ...over,
  };
}

function paySnapshot(
  profiles: PayProfile[],
  extra: Partial<CapturedPay['settings']> = {},
): CapturedPay {
  return {
    currency: 'GBP',
    settings: { profiles, ...extra },
    sources: {},
  };
}

function withPay(report: DailyReport, pay: CapturedPay, payOverrides?: DailyReport['payOverrides']): DailyReport {
  return {
    ...report,
    pay,
    ...(payOverrides ? { payOverrides } : {}),
  };
}

describe('Daily Report turnaround facts — pure projection', () => {
  it('computes overnight rest between a night wrap and the next morning call', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } });
    const days = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [row] = projectUTC(report, days);
    expect(row.personId).toBe('p1');
    expect(row.reportedWrap).toBe('23:30');
    expect(row.reportedWrapDayOffset).toBe(0);
    expect(row.nextCall).toEqual({ date: '2026-12-16', time: '06:00', dayLabel: 'Day 2', chronoDay: 2 });
    expect(row.rest).toEqual({ status: 'known', minutes: 390, label: '6h 30m' });
    expect(row.cells).toEqual({
      person: 'ANNA',
      reportedWrap: '23:30',
      nextCall: 'Day 2 · Wed, Dec 16 · 06:00',
      rest: '6h 30m',
      restCheck: '',
    });
    expect(row.restCheck).toBeNull();
    expect(row.warning).toBeNull();
    expect(formatTurnaroundNextCall(row.nextCall!)).toBe('Day 2 · Wed, Dec 16 · 06:00');
  });

  it('uses the production timezone for DST-aware elapsed minutes', () => {
    const report = makeReport('2026-03-28', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } });
    const days = [makeDay('2026-03-29', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    // Europe/London springs forward on 2026-03-29: 23:30 → 06:00 is 5h 30m.
    const [london] = projectDailyReportTurnaround(report, days, 'Europe/London');
    expect(london.rest).toEqual({ status: 'known', minutes: 330, label: '5h 30m' });
    expect(turnaroundRestMinutes('2026-03-28', '23:30', '2026-03-29', '06:00', 'Europe/London')).toBe(330);
    // Nominal UTC on the same wall clocks would be 6h 30m; the zone matters.
    const [utc] = projectDailyReportTurnaround(report, days, 'UTC');
    expect(utc.rest).toEqual({ status: 'known', minutes: 390, label: '6h 30m' });
    expect(turnaroundRestMinutes('2026-03-28', '23:30', '2026-03-29', '06:00', 'UTC')).toBe(390);

    // Fall back (2026-10-25): 23:30 BST → 06:00 GMT is 7h 30m.
    const autumn = makeReport('2026-10-24', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } });
    const autumnDays = [makeDay('2026-10-25', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [autumnLondon] = projectDailyReportTurnaround(autumn, autumnDays, 'Europe/London');
    expect(autumnLondon.rest).toEqual({ status: 'known', minutes: 450, label: '7h 30m' });

    // America/New_York springs forward on 2026-03-08: 23:00 → 06:00 is 6h.
    expect(turnaroundRestMinutes('2026-03-07', '23:00', '2026-03-08', '06:00', 'America/New_York')).toBe(360);
  });

  it('treats ambiguous fall-back wall times as unknown and keeps unambiguous times around the transition', () => {
    // Europe/London 2026-10-25 01:30 occurs twice (00:30Z BST and 01:30Z GMT).
    expect(turnaroundRestMinutes('2026-10-25', '01:30', '2026-10-25', '06:00', 'Europe/London')).toBeNull();

    const ambiguousWrapReport = makeReport(
      '2026-10-25',
      [crew('s1', 'p1', 'ANNA', { plannedCall: '00:30' })],
      { assignments: { s1: { wrap: '01:30' } } },
      '00:30',
    );
    const laterDay = makeDay('2026-10-26', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }]);
    const [ambiguousWrap] = projectDailyReportTurnaround(ambiguousWrapReport, [laterDay], 'Europe/London');
    expect(ambiguousWrap.reportedWrapMalformed).toBe(true);
    expect(ambiguousWrap.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });
    expect(ambiguousWrap.cells.rest).toBe('Unknown');

    const unambiguousWrapReport = makeReport(
      '2026-10-24',
      [crew('s1', 'p1', 'ANNA')],
      { day: { wrap: '23:30' } },
    );
    const ambiguousNextDay = makeDay('2026-10-25', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '01:30' }]);
    const [ambiguousNext] = projectDailyReportTurnaround(unambiguousWrapReport, [ambiguousNextDay], 'Europe/London');
    expect(ambiguousNext.nextCall).toBeNull();
    expect(ambiguousNext.nextCallMalformed).toBe(true);
    expect(ambiguousNext.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });

    // Unambiguous wall times on either side of the fall-back still compute.
    expect(turnaroundRestMinutes('2026-10-25', '00:30', '2026-10-25', '06:00', 'Europe/London')).toBe(390);
    expect(turnaroundRestMinutes('2026-10-25', '02:00', '2026-10-25', '06:00', 'Europe/London')).toBe(240);
  });

  it('computes a multi-day gap from the next dated call', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const days = [
      makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p2', resolvedCall: '05:00' }]),
      makeDay('2026-12-17', 'Day 3', 3, [{ personId: 'p1', resolvedCall: '08:00' }]),
    ];
    const [row] = projectUTC(report, days);
    expect(row.nextCall).toMatchObject({ date: '2026-12-17', time: '08:00', dayLabel: 'Day 3' });
    expect(row.rest).toEqual({ status: 'known', minutes: 2160, label: '36h 0m' });
  });

  it('excludes the report’s own day after a move by durable productionDayId or governing row', () => {
    const report = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA')],
      { day: { wrap: '20:00' } },
      '08:00',
      { productionDayId: 'pd-1', governingRowId: 'row-1' },
    );
    const movedOwnDay = makeDay(
      '2026-12-16',
      'Day 1 moved',
      1,
      [{ personId: 'p1', resolvedCall: '05:00' }],
      { productionDayId: 'pd-1', governingRowId: 'row-1' },
    );
    const laterDay = makeDay('2026-12-17', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '08:00' }]);
    const [row] = projectUTC(report, [movedOwnDay, laterDay]);
    expect(row.nextCall).toMatchObject({ date: '2026-12-17', time: '08:00', dayLabel: 'Day 2' });
    expect(row.rest).toEqual({ status: 'known', minutes: 2160, label: '36h 0m' });

    // A different live day reusing the old governing row id is still a later
    // day for a report that has a durable identity.
    const reusedRowDay = makeDay(
      '2026-12-16',
      'Day 2',
      2,
      [{ personId: 'p1', resolvedCall: '06:00' }],
      { productionDayId: 'pd-2', governingRowId: 'row-1' },
    );
    const [reused] = projectUTC(report, [movedOwnDay, reusedRowDay]);
    expect(reused.nextCall).toMatchObject({ date: '2026-12-16', time: '06:00', dayLabel: 'Day 2' });

    // Legacy report without a durable id still excludes its governing row even when the date moved.
    const legacyReport = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA')],
      { day: { wrap: '20:00' } },
      '08:00',
      { governingRowId: 'row-legacy' },
    );
    const movedLegacyDay = makeDay(
      '2026-12-16',
      'Day 1 moved',
      1,
      [{ personId: 'p1', resolvedCall: '04:00' }],
      { governingRowId: 'row-legacy' },
    );
    const [legacyRow] = projectUTC(legacyReport, [movedLegacyDay, laterDay]);
    expect(legacyRow.nextCall).toMatchObject({ date: '2026-12-17', time: '08:00' });
    expect(legacyRow.rest).toEqual({ status: 'known', minutes: 2160, label: '36h 0m' });
  });

  it('marks no next call as an explicit unknown, ignoring same-day and noCall entries', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const days = [
      // Same date is not a later production day.
      makeDay('2026-12-15', 'Day 1', 1, [{ personId: 'p1', resolvedCall: '06:00' }]),
      // Earlier date is not a later production day.
      makeDay('2026-12-14', 'Day 0', 0, [{ personId: 'p1', resolvedCall: '06:00' }]),
      // noCall is explicitly excluded.
      makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '', noCall: true }]),
    ];
    const [row] = projectUTC(report, days);
    expect(row.nextCall).toBeNull();
    expect(row.rest).toEqual({ status: 'unknown', reason: 'no-next-call', label: 'Unknown' });
    expect(row.cells.nextCall).toBe('No later call');
    expect(row.cells.rest).toBe('Unknown');
  });

  it('reports no wrap as Not reported even when a later call exists', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], {});
    const days = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [row] = projectUTC(report, days);
    expect(row.reportedWrap).toBe('');
    expect(row.reportedWrapMalformed).toBe(false);
    expect(row.nextCall).toMatchObject({ date: '2026-12-16', time: '06:00' });
    expect(row.rest).toEqual({ status: 'not-reported', label: 'Not reported' });
    expect(row.cells.reportedWrap).toBe('Not reported');
    expect(row.cells.nextCall).toBe('Day 2 · Wed, Dec 16 · 06:00');
    expect(row.cells.rest).toBe('Not reported');
  });

  it('chooses the earliest resolvedCall when one person holds multiple roles', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const days = [
      makeDay('2026-12-16', 'Day 2', 2, [
        { personId: 'p1', role: 'camera', resolvedCall: '09:00' },
        { personId: 'p1', role: 'sound', resolvedCall: '07:00' },
        // An explicit noCall role is excluded even if its clock is earlier.
        { personId: 'p1', role: 'art', resolvedCall: '', noCall: true },
      ]),
      makeDay('2026-12-17', 'Day 3', 3, [{ personId: 'p1', role: 'camera', resolvedCall: '05:00' }]),
    ];
    const [row] = projectUTC(report, days);
    expect(row.nextCall).toMatchObject({ date: '2026-12-16', time: '07:00', dayLabel: 'Day 2' });
    // 20:00 → next day 07:00 = 11h.
    expect(row.rest).toEqual({ status: 'known', minutes: 660, label: '11h 0m' });
  });

  it('ignores calls for different people', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const days = [makeDay('2026-12-16', 'Day 2', 2, [
      { personId: 'p2', resolvedCall: '05:00' },
      { personId: 'p1', resolvedCall: '09:00' },
    ])];
    const [row] = projectUTC(report, days);
    expect(row.nextCall).toMatchObject({ time: '09:00' });
    expect(row.rest).toEqual({ status: 'known', minutes: 780, label: '13h 0m' });

    const otherOnly = projectUTC(report, [
      makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p2', resolvedCall: '05:00' }]),
    ]);
    expect(otherOnly[0].rest).toEqual({ status: 'unknown', reason: 'no-next-call', label: 'Unknown' });
  });

  it('returns unknown for malformed wrap, malformed next call and malformed baseline date', () => {
    const badWrapReport = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA')],
      { assignments: { s1: { wrap: '99:99' } } },
    );
    const goodNextDay = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [badWrap] = projectUTC(badWrapReport, goodNextDay);
    expect(badWrap.reportedWrapMalformed).toBe(true);
    expect(badWrap.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });
    expect(badWrap.cells.reportedWrap).toBe('Unknown');
    expect(badWrap.cells.rest).toBe('Unknown');

    const goodWrapReport = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const badNextDay = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '25:00' }])];
    const [badNext] = projectUTC(goodWrapReport, badNextDay);
    expect(badNext.nextCall).toBeNull();
    expect(badNext.nextCallMalformed).toBe(true);
    expect(badNext.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });
    expect(badNext.cells.nextCall).toBe('Unknown');

    const badDateReport = makeReport('2026-02-31', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const [badDate] = projectUTC(badDateReport, goodNextDay);
    expect(badDate.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });

    expect(turnaroundRestMinutes('2026-12-15', 'bad', '2026-12-16', '06:00', UTC)).toBeNull();
    expect(turnaroundRestMinutes('2026-12-16', '06:00', '2026-12-15', '20:00', UTC)).toBeNull();
    expect(formatTurnaroundRest(0)).toBe('0h 0m');
    expect(formatTurnaroundRest(45)).toBe('0h 45m');
  });

  it('returns unknown when a reported wrap has no valid call anchor instead of guessing the day', () => {
    const missingCall = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA', { plannedCall: '' })],
      { assignments: { s1: { wrap: '01:30' } } },
      '08:00',
    );
    const days = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [missing] = projectUTC(missingCall, days);
    expect(missing.reportedWrap).toBe('01:30');
    expect(missing.reportedWrapDayOffset).toBe(0);
    expect(missing.cells.reportedWrap).toBe('01:30');
    expect(missing.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });

    const invalidCall = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA')],
      { assignments: { s1: { call: '25:99', wrap: '01:30' } } },
    );
    const [invalid] = projectUTC(invalidCall, days);
    expect(invalid.cells.reportedWrap).toBe('01:30');
    expect(invalid.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });
  });

  it('marks a blank-dated later day naming the person as malformed, not no-next-call', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const blankDay = makeDay('', 'Undated', 2, [{ personId: 'p1', resolvedCall: '05:00' }]);
    const [row] = projectUTC(report, [blankDay]);
    expect(row.nextCall).toBeNull();
    expect(row.nextCallMalformed).toBe(true);
    expect(row.rest).toEqual({ status: 'unknown', reason: 'malformed', label: 'Unknown' });
    expect(row.cells.nextCall).toBe('Unknown');

    // A blank-dated day naming a different person does not taint this person's facts.
    const otherPersonDay = makeDay('', 'Undated', 2, [{ personId: 'p2', resolvedCall: '05:00' }]);
    const [other] = projectUTC(report, [otherPersonDay]);
    expect(other.nextCallMalformed).toBe(false);
    expect(other.rest).toEqual({ status: 'unknown', reason: 'no-next-call', label: 'Unknown' });
  });

  it('dedupes duplicate role rows per person and uses the latest reported finish', () => {
    const report = makeReport(
      '2026-12-15',
      [
        crew('s1', 'p1', 'ANNA', { roleLabel: 'Operator' }),
        crew('s2', 'p1', 'ANNA', { roleLabel: '1st AC' }),
      ],
      { assignments: { s1: { wrap: '19:00' }, s2: { wrap: '20:30' } } },
    );
    const days = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const rows = projectUTC(report, days);
    expect(rows).toHaveLength(1);
    expect(rows[0].roleLabels).toEqual(['Operator', '1st AC']);
    expect(rows[0].reportedWrap).toBe('20:30');
    // 20:30 → 06:00 = 9h 30m.
    expect(rows[0].rest).toEqual({ status: 'known', minutes: 570, label: '9h 30m' });
  });

  it('includes retained removed crew and resolves their recorded wrap facts', () => {
    const anna = crew('s1', 'p1', 'ANNA');
    const ben = crew('s2', 'p2', 'BEN', { roleLabel: '1st AC' });
    const base = makeReport('2026-12-15', [anna], { assignments: { s2: { wrap: '21:15' } } });
    const snapshot: Omit<DailyReport, 'history'> = {
      ...base,
      baseline: { ...base.baseline, crew: [anna, ben] },
      actuals: {},
    };
    const report: DailyReport = {
      ...base,
      baseline: { ...base.baseline, crew: [anna] },
      actuals: { assignments: { 'removed:s2:p2': { wrap: '21:15' } } },
      history: [snapshot],
    };
    const days = [makeDay('2026-12-16', 'Day 2', 2, [
      { personId: 'p1', resolvedCall: '08:00' },
      { personId: 'p2', resolvedCall: '06:00' },
    ])];
    const rows = projectUTC(report, days);
    expect(rows.map(row => row.name)).toEqual(['ANNA', 'BEN']);
    const removedBen = rows.find(row => row.personId === 'p2')!;
    expect(removedBen.roleLabels).toEqual(['1st AC']);
    expect(removedBen.reportedWrap).toBe('21:15');
    // Removed crew retained with recorded work survive regeneration; 21:15 → 06:00 = 8h 45m.
    expect(removedBen.rest).toEqual({ status: 'known', minutes: 525, label: '8h 45m' });
  });

  it('rolls an after-midnight finish to the next calendar day', () => {
    const report = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA', { plannedCall: '18:00' })],
      { assignments: { s1: { wrap: '01:30' } } },
      '18:00',
    );
    const days = [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '07:00' }])];
    const [row] = projectUTC(report, days);
    expect(row.reportedWrap).toBe('01:30');
    expect(row.reportedWrapDayOffset).toBe(1);
    expect(row.cells.reportedWrap).toBe('01:30 +1 day');
    // 01:30 Dec 16 → 07:00 Dec 16 = 5h 30m.
    expect(row.rest).toEqual({ status: 'known', minutes: 330, label: '5h 30m' });
  });

  it('returns an empty list for missing/empty baselines and treats an empty days list as no next call', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    expect(projectUTC(report, [])).toHaveLength(1);
    expect(projectUTC(report, [])[0].rest).toEqual({
      status: 'unknown', reason: 'no-next-call', label: 'Unknown',
    });
    expect(projectDailyReportTurnaround(null, [])).toEqual([]);
    expect(projectDailyReportTurnaround(makeReport('2026-12-15', []), [])).toEqual([]);
  });

  it('card shows unavailable guidance rather than a no-call table when days is omitted', () => {
    const report = makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } });
    const unavailable = renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report,
      days: undefined,
      timezone: UTC,
    }));
    expect(unavailable).toContain('data-daily-report-turnaround-unavailable');
    expect(unavailable).not.toContain('data-daily-report-turnaround-grid');
    // A provided empty days list is still projected as no later call by the helper.
    expect(projectDailyReportTurnaround(report, [], UTC)[0].cells.nextCall).toBe('No later call');
  });
});

describe('Daily Report turnaround — Wave 4 live rest warnings', () => {
  const nextMorning = () => [makeDay('2026-12-16', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];

  it('warns when known rest is below the optional minimum saved on the pay profile', () => {
    const report = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      paySnapshot([profileWith({ minimumRestMinutes: 660 }), ...starterPayProfiles().slice(1)]),
    );
    const [row] = projectUTC(report, nextMorning());
    expect(row.rest).toEqual({ status: 'known', minutes: 390, label: '6h 30m' });
    expect(row.minimumRestMinutes).toBe(660);
    expect(row.restCheck).toEqual({
      minimumMinutes: 660,
      shortfallMinutes: 270,
      short: true,
      profileId: 'crew',
      profileName: 'Crew',
      profileSource: 'default',
      label: '4h 30m short of 11h 0m minimum',
    });
    expect(row.warning).toEqual(row.restCheck);
    expect(row.cells.restCheck).toBe('4h 30m short of 11h 0m minimum');

    const html = renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report,
      days: nextMorning(),
      timezone: UTC,
    }));
    expect(html).toContain('data-daily-report-turnaround-warnings');
    expect(html).toContain('data-daily-report-turnaround-warning="p1"');
    expect(html).toContain('ANNA');
    expect(html).toContain('4h 30m short of 11h 0m minimum');
    expect(html).toContain('restCheck:Rest check');
  });

  it('shows a met check but no warning when rest meets the minimum exactly', () => {
    const report = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '20:00' } }),
      paySnapshot([profileWith({ minimumRestMinutes: 600 }), ...starterPayProfiles().slice(1)]),
    );
    const [row] = projectUTC(report, nextMorning());
    expect(row.rest).toEqual({ status: 'known', minutes: 600, label: '10h 0m' });
    expect(row.warning).toBeNull();
    expect(row.restCheck).toMatchObject({
      short: false,
      shortfallMinutes: 0,
      minimumMinutes: 600,
      label: 'Meets 10h 0m minimum',
    });
    expect(row.cells.restCheck).toBe('Meets 10h 0m minimum');
    const html = renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report,
      days: nextMorning(),
      timezone: UTC,
    }));
    expect(html).not.toContain('data-daily-report-turnaround-warnings');
  });

  it('applies no threshold and no warning when no saved profile sets a minimum', () => {
    const report = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      paySnapshot(starterPayProfiles()),
    );
    expect(starterPayProfiles().every(profile => profile.minimumRestMinutes === undefined)).toBe(true);
    const [row] = projectUTC(report, nextMorning());
    expect(row.minimumRestMinutes).toBeUndefined();
    expect(row.restCheck).toBeNull();
    expect(row.warning).toBeNull();
    expect(row.cells.restCheck).toBe('');
    const html = renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report,
      days: nextMorning(),
      timezone: UTC,
    }));
    expect(html).not.toContain('data-daily-report-turnaround-warnings');
  });

  it('keeps no next call and unreported wrap unknown — never a warning', () => {
    const pay = paySnapshot([profileWith({ minimumRestMinutes: 660 }), ...starterPayProfiles().slice(1)]);
    const noNext = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      pay,
    );
    const [unknownRow] = projectUTC(noNext, []);
    expect(unknownRow.rest).toEqual({ status: 'unknown', reason: 'no-next-call', label: 'Unknown' });
    expect(unknownRow.minimumRestMinutes).toBe(660);
    expect(unknownRow.restCheck).toBeNull();
    expect(unknownRow.warning).toBeNull();
    expect(unknownRow.cells.restCheck).toBe('Unknown');

    const noWrap = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], {}),
      pay,
    );
    const [notReported] = projectUTC(noWrap, nextMorning());
    expect(notReported.rest.status).toBe('not-reported');
    expect(notReported.restCheck).toBeNull();
    expect(notReported.warning).toBeNull();
    expect(notReported.cells.restCheck).toBe('Not reported');

    const html = renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report: noNext,
      days: [],
      timezone: UTC,
    }));
    expect(html).not.toContain('data-daily-report-turnaround-warnings');
  });

  it('resolves the minimum from the saved snapshot with day > individual > department > default precedence', () => {
    const profiles = [
      profileWith({ id: 'crew', name: 'Crew', minimumRestMinutes: 720 }),
      profileWith({ id: 'dept-9', name: 'Camera 9h', minimumRestMinutes: 540 }),
      profileWith({ id: 'person-10', name: 'ANNA 10h', minimumRestMinutes: 600 }),
      profileWith({ id: 'day-11', name: 'Day 11h', minimumRestMinutes: 660 }),
      ...starterPayProfiles().slice(1),
    ];
    const base = makeReport(
      '2026-12-15',
      [crew('s1', 'p1', 'ANNA')],
      { day: { wrap: '23:30' } },
    );

    const defaultReport = withPay(base, paySnapshot(profiles));
    expect(projectUTC(defaultReport, nextMorning())[0].minimumRestMinutes).toBe(720);

    const deptReport = withPay(base, paySnapshot(profiles, { departments: { Camera: 'dept-9' } }));
    expect(projectUTC(deptReport, nextMorning())[0].minimumRestMinutes).toBe(540);

    const personReport = withPay(
      base,
      paySnapshot(profiles, { departments: { Camera: 'dept-9' }, people: { 'crew:p1': { profileId: 'person-10' } } }),
    );
    expect(projectUTC(personReport, nextMorning())[0].minimumRestMinutes).toBe(600);

    const dayReport = withPay(
      personReport,
      paySnapshot(profiles, { departments: { Camera: 'dept-9' }, people: { 'crew:p1': { profileId: 'person-10' } } }),
      { 'crew:s1': { profileId: 'day-11' } },
    );
    const [row] = projectUTC(dayReport, nextMorning());
    expect(row.minimumRestMinutes).toBe(660);
    expect(row.restCheck?.profileId).toBe('day-11');
    expect(row.restCheck?.profileSource).toBe('day');
  });

  it('uses the strictest configured minimum across a person’s paid roles and ignores covered duplicates', () => {
    const profiles = [
      profileWith({ id: 'crew', name: 'Crew' }),
      profileWith({ id: 'camera-10', name: 'Camera 10h', minimumRestMinutes: 600 }),
      profileWith({ id: 'sound-12', name: 'Sound 12h', minimumRestMinutes: 720 }),
      ...starterPayProfiles().slice(1),
    ];
    const report = withPay(
      makeReport(
        '2026-12-15',
        [
          crew('s1', 'p1', 'ANNA', { dept: 'Camera' }),
          crew('s2', 'p1', 'ANNA', { dept: 'Sound', roleLabel: 'Sound Mixer' }),
        ],
        { assignments: { s1: { wrap: '22:00' }, s2: { wrap: '23:30' } } },
      ),
      paySnapshot(profiles, { departments: { Camera: 'camera-10', Sound: 'sound-12' } }),
    );
    const days = [makeDay('2026-12-16', 'Day 2', 2, [
      { personId: 'p1', role: 'camera', resolvedCall: '09:00' },
      { personId: 'p1', role: 'sound', resolvedCall: '06:00' },
    ])];
    const [row] = projectUTC(report, days);
    expect(row.reportedWrap).toBe('23:30');
    expect(row.nextCall?.time).toBe('06:00');
    expect(row.minimumRestMinutes).toBe(720);
    expect(row.warning?.shortfallMinutes).toBe(330);
    expect(row.warning?.profileName).toBe('Sound 12h');

    const covered = withPay(report, report.pay!, {
      'crew:s1': { disposition: 'separate' },
      'crew:s2': { disposition: 'covered' },
    });
    const [coveredRow] = projectUTC(covered, days);
    expect(coveredRow.minimumRestMinutes).toBe(600);
    expect(coveredRow.warning?.shortfallMinutes).toBe(210);
  });

  it('uses the production timezone across DST and keeps ambiguous times unknown without warning', () => {
    const pay = paySnapshot([profileWith({ minimumRestMinutes: 660 }), ...starterPayProfiles().slice(1)]);
    const report = withPay(
      makeReport('2026-03-28', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      pay,
    );
    const days = [makeDay('2026-03-29', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    // London springs forward: 23:30 → 06:00 is 5h 30m, 5h 30m short of 11h.
    const [london] = projectDailyReportTurnaround(report, days, 'Europe/London');
    expect(london.rest).toEqual({ status: 'known', minutes: 330, label: '5h 30m' });
    expect(london.warning).toMatchObject({
      minimumMinutes: 660,
      shortfallMinutes: 330,
      label: '5h 30m short of 11h 0m minimum',
    });
    const [utc] = projectDailyReportTurnaround(report, days, 'UTC');
    expect(utc.warning?.shortfallMinutes).toBe(270);

    const ambiguous = withPay(
      makeReport(
        '2026-10-25',
        [crew('s1', 'p1', 'ANNA', { plannedCall: '00:30' })],
        { assignments: { s1: { wrap: '01:30' } } },
        '00:30',
      ),
      pay,
    );
    const later = [makeDay('2026-10-26', 'Day 2', 2, [{ personId: 'p1', resolvedCall: '06:00' }])];
    const [ambiguousRow] = projectDailyReportTurnaround(ambiguous, later, 'Europe/London');
    expect(ambiguousRow.rest.status).toBe('unknown');
    expect(ambiguousRow.restCheck).toBeNull();
    expect(ambiguousRow.warning).toBeNull();
  });

  it('is pure and never rewrites the saved report or its history', () => {
    const report = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      paySnapshot([profileWith({ minimumRestMinutes: 660 }), ...starterPayProfiles().slice(1)]),
    );
    const withHistory: DailyReport = {
      ...report,
      history: [{ ...report, revision: 1 }],
    };
    const before = JSON.stringify(withHistory);
    projectUTC(withHistory, nextMorning());
    renderToStaticMarkup(React.createElement(DailyReportTurnaroundCard, {
      report: withHistory,
      days: nextMorning(),
      timezone: UTC,
    }));
    expect(JSON.stringify(withHistory)).toBe(before);
    expect(withHistory.revision).toBe(1);
    expect(withHistory.history).toHaveLength(1);
  });

  it('treats an invalid stored minimum as no threshold', () => {
    const report = withPay(
      makeReport('2026-12-15', [crew('s1', 'p1', 'ANNA')], { day: { wrap: '23:30' } }),
      paySnapshot([
        profileWith({ minimumRestMinutes: 0 }),
        ...starterPayProfiles().slice(1),
      ]),
    );
    const [row] = projectUTC(report, nextMorning());
    expect(row.minimumRestMinutes).toBeUndefined();
    expect(row.warning).toBeNull();
  });
});
