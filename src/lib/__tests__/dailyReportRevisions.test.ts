import { describe, expect, it } from 'vitest';
import type { DailyReport, DailyReportBaselineCrew } from '../../types';
import type { CapturedPay, PayRate } from '../payTypes';
import { resolveReportPay, type ReportPayRow } from '../dailyReportPay';
import { reviewDailyReport, type ReportConfirmation } from '../dailyReportReview';
import { latestConfirmedReport, reportedPayRows } from '../dailyReportRevisions';

const GB_DAY_RATE: PayRate = { unit: 'day', cents: 50000, currency: 'GBP', fx: 1 };

const CREW: DailyReportBaselineCrew = {
  slotId: 's1',
  personId: 'p1',
  name: 'Anna',
  roleKey: 'operator',
  roleLabel: 'Operator',
  dept: 'Camera',
  plannedCall: '06:30',
};

function capturedPay(): CapturedPay {
  return {
    currency: 'GBP',
    settings: {
      currency: 'GBP',
      profiles: [],
      departments: {},
      people: {},
    },
    sources: {
      'crew:s1': { rate: GB_DAY_RATE },
    },
  } as unknown as CapturedPay;
}

function makeReport(init: {
  id?: string;
  revision?: number;
  status?: 'draft' | 'confirmed';
  confirmation?: ReportConfirmation;
  correctionReason?: string;
  history?: Omit<DailyReport, 'history'>[];
} = {}): DailyReport {
  return {
    id: init.id ?? 'report-1',
    status: init.status ?? 'draft',
    revision: init.revision ?? 1,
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
      plannedLunchMin: 45,
      breaks: [],
      crew: [CREW],
      cast: [],
      elements: [],
      scenes: [],
      locations: { keys: [] },
    },
    actuals: {
      day: { wrap: '20:00', lunch: { kind: 'minutes', minutes: 45 } },
    },
    pay: capturedPay(),
    ...(init.confirmation ? { confirmation: init.confirmation } : {}),
    ...(init.correctionReason ? { correctionReason: init.correctionReason } : {}),
    ...(init.history ? { history: init.history } : {}),
  };
}

function confirmationFor(report: DailyReport): ReportConfirmation {
  return {
    confirmedAt: '2026-12-15T21:00:00Z',
    review: reviewDailyReport(report),
  };
}

describe('latestConfirmedReport', () => {
  it('returns the current report when it is confirmed', () => {
    const report = makeReport({ revision: 2, status: 'confirmed' });
    expect(latestConfirmedReport(report)).toBe(report);
  });

  it('finds the latest confirmed revision in flat history while a correction draft is open', () => {
    const rev1 = makeReport({ revision: 1, status: 'confirmed' });
    const rev2 = makeReport({ revision: 2, status: 'confirmed' });
    const rev3 = makeReport({ revision: 3, status: 'draft', correctionReason: 'Fix wrap time' });
    const report = makeReport({
      revision: 3,
      status: 'draft',
      correctionReason: 'Fix wrap time',
      history: [rev1, rev3, rev2],
    });

    expect(latestConfirmedReport(report)).toBe(rev2);
  });

  it('prefers the current confirmed revision over older history', () => {
    const rev1 = makeReport({ revision: 1, status: 'confirmed' });
    const current = makeReport({ revision: 2, status: 'confirmed', history: [rev1] });
    expect(latestConfirmedReport(current)).toBe(current);
  });

  it('returns undefined when no revision is confirmed', () => {
    const report = makeReport({
      revision: 2,
      status: 'draft',
      history: [makeReport({ revision: 1, status: 'draft' })],
    });
    expect(latestConfirmedReport(report)).toBeUndefined();
    expect(latestConfirmedReport(makeReport({ status: 'draft' }))).toBeUndefined();
  });

  it('does not mutate the report or its history', () => {
    const rev1 = makeReport({ revision: 1, status: 'confirmed' });
    const report = makeReport({ revision: 2, status: 'draft', history: [rev1] });
    const snapshot = JSON.stringify(report);

    latestConfirmedReport(report);

    expect(JSON.stringify(report)).toBe(snapshot);
  });
});

describe('reportedPayRows', () => {
  it('returns frozen confirmed rows verbatim even when current actuals or terms changed', () => {
    const report = makeReport({ status: 'confirmed' });
    const frozenRow = {
      ...resolveReportPay(report)[0],
      totalCents: 12345,
      name: 'Frozen Anna',
    };
    const confirmation: ReportConfirmation = {
      confirmedAt: '2026-12-15T21:00:00Z',
      review: { blocking: [], warnings: [], rows: [frozenRow] },
    };
    const confirmed = makeReport({ status: 'confirmed', confirmation });
    // A confirmed report's own data no longer matches what was frozen.
    confirmed.actuals = { day: { wrap: '23:00', lunch: { kind: 'missed' } } };
    confirmed.pay = undefined;

    const rows = reportedPayRows(confirmed);
    expect(rows).toBe(confirmation.review.rows);
    expect(rows).toEqual([frozenRow]);
    expect(rows[0].totalCents).toBe(12345);
  });

  it('returns empty rows for a confirmed report with missing frozen data', () => {
    expect(reportedPayRows(makeReport({ status: 'confirmed' }))).toEqual([]);
    expect(reportedPayRows(makeReport({
      status: 'confirmed',
      confirmation: { confirmedAt: '2026-12-15T21:00:00Z' } as unknown as ReportConfirmation,
    }))).toEqual([]);
    expect(reportedPayRows(makeReport({
      status: 'confirmed',
      confirmation: {
        confirmedAt: '2026-12-15T21:00:00Z',
        review: { blocking: [], warnings: [] },
      } as unknown as ReportConfirmation,
    }))).toEqual([]);
  });

  it('resolves draft reports with resolveReportPay instead of frozen rows', () => {
    const draft = makeReport({ status: 'draft' });
    const resolved = resolveReportPay(draft);
    expect(resolved.length).toBe(1);
    expect(resolved[0].totalCents).toBe(72500);

    const stale: ReportPayRow = { ...resolved[0], totalCents: 1, name: 'Stale' };
    draft.confirmation = {
      confirmedAt: '2026-12-15T21:00:00Z',
      review: { blocking: [], warnings: [], rows: [stale] },
    };
    draft.correctionReason = 'Correct meal length';

    const rows = reportedPayRows(draft);
    expect(rows).toEqual(resolved);
    expect(rows[0].name).toBe('Anna');
    expect(rows[0].totalCents).toBe(72500);
  });

  it('uses the frozen rows of the latest confirmed revision while a correction draft is open', () => {
    const rev1 = makeReport({ revision: 1, status: 'confirmed' });
    rev1.confirmation = confirmationFor(rev1);
    const frozenRows = rev1.confirmation.review.rows;

    const correction = makeReport({
      revision: 2,
      status: 'draft',
      correctionReason: 'Fix wrap time',
      history: [rev1],
    });
    correction.actuals = { day: { wrap: '23:00', lunch: { kind: 'missed' } } };

    const latest = latestConfirmedReport(correction);
    expect(latest).toBe(rev1);
    expect(reportedPayRows(latest!)).toBe(frozenRows);
    // The open draft itself still resolves its own editable values.
    expect(reportedPayRows(correction)[0].finish).toBe('23:00');
  });

  it('does not mutate input reports', () => {
    const draft = makeReport({ status: 'draft' });
    const confirmed = makeReport({ status: 'confirmed' });
    confirmed.confirmation = confirmationFor(confirmed);
    const draftSnapshot = JSON.stringify(draft);
    const confirmedSnapshot = JSON.stringify(confirmed);

    reportedPayRows(draft);
    reportedPayRows(confirmed);

    expect(JSON.stringify(draft)).toBe(draftSnapshot);
    expect(JSON.stringify(confirmed)).toBe(confirmedSnapshot);
  });
});
