import { describe, it, expect } from 'vitest';
import { resolveWorkedMinutes } from '../dailyReportWorked';
import type { DailyReportMealActual } from '../../types';

const meal = (value: DailyReportMealActual): DailyReportMealActual => value;

describe('Daily Report Wave 3 — resolveWorkedMinutes', () => {
  it('resolves the plan example: 08:00–20:00, planned 60m, actually 45m unpaid', () => {
    expect(resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'minutes', minutes: 45 }), 60, false, true)).toMatchObject({
      grossMinutes: 720,
      deductedMinutes: 45,
      workedMinutes: 675,
    });
  });

  it('accepts canonical clock formats', () => {
    expect(resolveWorkedMinutes('8am', '8:00 pm', meal({ kind: 'minutes', minutes: 45 }), 60, false, true)).toMatchObject({
      grossMinutes: 720,
      workedMinutes: 675,
    });
    expect(resolveWorkedMinutes('730', '20.00', meal({ kind: 'minutes', minutes: 45 }), 60, false, true)).toMatchObject({
      grossMinutes: 750,
      workedMinutes: 705,
    });
  });

  it('wraps finish past midnight', () => {
    expect(resolveWorkedMinutes('22:00', '06:00', meal({ kind: 'minutes', minutes: 30 }), 30, false, true)).toMatchObject({
      grossMinutes: 480,
      deductedMinutes: 30,
      workedMinutes: 450,
    });
  });

  it('asPlanned adopts planned minutes when unpaid; missed deducts zero', () => {
    expect(resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'asPlanned' }), 60, false, false)).toMatchObject({
      grossMinutes: 720,
      deductedMinutes: 60,
      workedMinutes: 660,
    });
    const missed = resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'missed' }), 60, false, false);
    expect(missed).toMatchObject({ grossMinutes: 720, deductedMinutes: 0, workedMinutes: 720 });
    expect(missed.issues).toContain('missed-meal');
  });

  it('paid breaks never deduct and do not block on unknown meals', () => {
    const paid = resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'minutes', minutes: 45 }), 60, true, true);
    expect(paid).toMatchObject({
      grossMinutes: 720,
      deductedMinutes: 0,
      workedMinutes: 720,
    });
    expect(paid.issues).toContain('short-meal');
    expect(resolveWorkedMinutes('22:00', '06:00', undefined, 30, true, false)).toEqual({
      grossMinutes: 480,
      deductedMinutes: 0,
      workedMinutes: 480,
      issues: [],
    });
  });

  it('unknown unreported unpaid meal blocks pay', () => {
    const result = resolveWorkedMinutes('08:00', '20:00', undefined, 60, false, false);
    expect(result.grossMinutes).toBe(720);
    expect(result.deductedMinutes).toBeUndefined();
    expect(result.workedMinutes).toBeUndefined();
    expect(result.issues).toContain('unreported-meal');
  });

  it('asPlanned with no planned minutes is unknown unpaid break (blocks)', () => {
    const result = resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'asPlanned' }), undefined, false, true);
    expect(result.workedMinutes).toBeUndefined();
    expect(result.issues).toContain('meal-duration-unknown');
  });

  it('blocks on missing or invalid shift clocks', () => {
    const missing = resolveWorkedMinutes(undefined, '20:00', meal({ kind: 'minutes', minutes: 30 }), 60, false, true);
    expect(missing.grossMinutes).toBeUndefined();
    expect(missing.workedMinutes).toBeUndefined();
    expect(missing.issues).toContain('missing-start');

    const invalid = resolveWorkedMinutes('08:00', '-1h', meal({ kind: 'minutes', minutes: 30 }), 60, false, true);
    expect(invalid.grossMinutes).toBeUndefined();
    expect(invalid.workedMinutes).toBeUndefined();
    expect(invalid.issues).toContain('invalid-finish');
  });

  it('explicit personal duration counts when the shift can hold it, but flags invalid data', () => {
    const personal = resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'minutes', minutes: 45 }), 60, false, true);
    expect(personal.workedMinutes).toBe(675);
    expect(personal.issues).toContain('short-meal');

    const tooLong = resolveWorkedMinutes('08:00', '08:30', meal({ kind: 'minutes', minutes: 45 }), 60, false, true);
    expect(tooLong.workedMinutes).toBeUndefined();
    expect(tooLong.issues).toContain('meal-exceeds-shift');
  });

  it('shared duration alone counts when the shift establishes eligibility, otherwise unverified/blocked', () => {
    expect(resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'minutes', minutes: 45 }), 60, false, false)).toMatchObject({
      grossMinutes: 720,
      deductedMinutes: 45,
      workedMinutes: 675,
    });

    const noShift = resolveWorkedMinutes(undefined, undefined, meal({ kind: 'minutes', minutes: 45 }), 60, false, false);
    expect(noShift.workedMinutes).toBeUndefined();
    expect(noShift.issues).toContain('meal-unverified');

    const tooLong = resolveWorkedMinutes('08:00', '08:30', meal({ kind: 'minutes', minutes: 45 }), 60, false, false);
    expect(tooLong.workedMinutes).toBeUndefined();
    expect(tooLong.issues).toContain('meal-unverified');
  });

  it('deducts explicit intervals inside the shift and refuses to deduct time outside it', () => {
    const inside = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 45, start: '12:00', end: '12:45' }),
      60, false, true,
    );
    expect(inside).toMatchObject({ grossMinutes: 720, deductedMinutes: 45, workedMinutes: 675 });

    const outside = resolveWorkedMinutes(
      '08:00', '12:00',
      meal({ kind: 'minutes', minutes: 30, start: '12:00', end: '12:30' }),
      30, false, true,
    );
    expect(outside).toMatchObject({ grossMinutes: 240, deductedMinutes: 0, workedMinutes: 240 });
    expect(outside.issues).toContain('meal-outside-shift');

    const partial = resolveWorkedMinutes(
      '08:00', '12:00',
      meal({ kind: 'minutes', minutes: 30, start: '11:45', end: '12:15' }),
      30, false, true,
    );
    expect(partial).toMatchObject({ grossMinutes: 240, deductedMinutes: 15, workedMinutes: 225 });
    expect(partial.issues).toContain('meal-outside-shift');
  });

  it('never double-counts a stated total and its interval', () => {
    const result = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 45, start: '12:00', end: '12:45' }),
      60, false, true,
    );
    expect(result.deductedMinutes).toBe(45);

    const conflict = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 60, start: '12:00', end: '12:45' }),
      60, false, true,
    );
    expect(conflict).toMatchObject({ deductedMinutes: 45, workedMinutes: 675 });
    expect(conflict.issues).toContain('meal-conflict');
  });

  it('handles incomplete or missing interval clocks without guessing', () => {
    const incomplete = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 45, start: '12:00' }),
      60, false, true,
    );
    expect(incomplete).toMatchObject({ deductedMinutes: 45, workedMinutes: 675 });
    expect(incomplete.issues).toContain('meal-interval-incomplete');

    const unknown = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', start: '12:00' } as DailyReportMealActual),
      60, false, true,
    );
    expect(unknown.workedMinutes).toBeUndefined();
    expect(unknown.issues).toContain('meal-duration-unknown');
  });

  it('flags interrupted meals without changing deduction', () => {
    const result = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 20, interrupted: true, interruptionMinutes: 5 }),
      60, false, true,
    );
    expect(result).toMatchObject({ grossMinutes: 720, deductedMinutes: 20, workedMinutes: 700 });
    expect(result.issues).toContain('interrupted-meal');
    expect(result.issues).toContain('short-meal');
  });

  it('flags an interruption longer than a duration-only or planned meal', () => {
    const durationOnly = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 20, interrupted: true, interruptionMinutes: 30 }),
      60, false, true,
    );
    expect(durationOnly.issues).toContain('interruption-exceeds-break');
    expect(durationOnly.issues).toContain('short-meal');

    const planned = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'asPlanned', interrupted: true, interruptionMinutes: 45 }),
      30, false, true,
    );
    expect(planned.issues).toContain('interruption-exceeds-break');

    const within = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 30, interrupted: true, interruptionMinutes: 25 }),
      60, false, true,
    );
    expect(within.issues).toContain('interrupted-meal');
    expect(within.issues).not.toContain('interruption-exceeds-break');
  });

  it('deducts additional breaks and unions overlapping intervals to avoid double deduction', () => {
    const result = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({
        kind: 'minutes',
        minutes: 30,
        start: '12:00',
        end: '12:30',
        additionalBreaks: [
          { id: 'b1', label: 'Coffee', start: '12:15', end: '12:45', minutes: 30 },
          { id: 'b2', label: 'Call', minutes: 15 },
        ],
      }),
      60, false, true,
    );
    // 12:00–12:45 union = 45m, plus 15m duration-only = 60m.
    expect(result).toMatchObject({ grossMinutes: 720, deductedMinutes: 60, workedMinutes: 660 });
  });

  it('blocks when an additional break has unknown duration or falls outside the shift', () => {
    const unknown = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'missed', additionalBreaks: [{ id: 'b1', label: 'Break', note: 'no minutes' }] }),
      60, false, true,
    );
    expect(unknown.workedMinutes).toBeUndefined();
    expect(unknown.issues).toContain('extra-break-duration-unknown');

    const outside = resolveWorkedMinutes(
      '08:00', '12:00',
      meal({ kind: 'missed', additionalBreaks: [{ id: 'b1', minutes: 15, start: '13:00', end: '13:15' }] }),
      60, false, true,
    );
    expect(outside).toMatchObject({ grossMinutes: 240, deductedMinutes: 0, workedMinutes: 240 });
    expect(outside.issues).toContain('extra-break-outside-shift');
  });

  it('caps total duration-only deductions at the gross shift instead of going negative', () => {
    const result = resolveWorkedMinutes(
      '08:00', '09:00',
      meal({
        kind: 'minutes',
        minutes: 45,
        additionalBreaks: [{ id: 'b1', minutes: 45 }],
      }),
      45, false, true,
    );
    expect(result).toMatchObject({ grossMinutes: 60, deductedMinutes: 60, workedMinutes: 0 });
    expect(result.issues).toContain('deductions-exceed-shift');
  });

  it('overnight shifts handle intervals spanning midnight', () => {
    const result = resolveWorkedMinutes(
      '22:00', '06:00',
      meal({ kind: 'minutes', minutes: 30, start: '01:00', end: '01:30' }),
      30, false, true,
    );
    expect(result).toMatchObject({ grossMinutes: 480, deductedMinutes: 30, workedMinutes: 450 });

    const outside = resolveWorkedMinutes(
      '22:00', '06:00',
      meal({ kind: 'minutes', minutes: 30, start: '07:00', end: '07:30' }),
      30, false, true,
    );
    expect(outside).toMatchObject({ grossMinutes: 480, deductedMinutes: 0, workedMinutes: 480 });
    expect(outside.issues).toContain('meal-outside-shift');
  });

  it('keeps factual missed/short/interrupted flags even when breaks are paid', () => {
    const missed = resolveWorkedMinutes('08:00', '20:00', meal({ kind: 'missed' }), 60, true, false);
    expect(missed).toMatchObject({ grossMinutes: 720, deductedMinutes: 0, workedMinutes: 720 });
    expect(missed.issues).toContain('missed-meal');

    const interrupted = resolveWorkedMinutes(
      '08:00', '20:00',
      meal({ kind: 'minutes', minutes: 30, interrupted: true }),
      60, true, false,
    );
    expect(interrupted.issues).toEqual(expect.arrayContaining(['interrupted-meal', 'short-meal']));
  });
});
