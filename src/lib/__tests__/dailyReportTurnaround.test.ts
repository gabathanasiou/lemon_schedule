import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DailyReport, DailyReportActuals, DailyReportBaselineCrew, DailyReportSource } from '../../types';
import DailyReportTurnaroundCard from '../../components/production/day/dailyReport/DailyReportTurnaroundCard';
import {
  formatTurnaroundNextCall,
  formatTurnaroundRest,
  projectDailyReportTurnaround,
  turnaroundRestMinutes,
  type TurnaroundDayLike,
} from '../dailyReportTurnaround';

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
    });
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
