import { describe, it, expect } from 'vitest';
import {
  applyDailyReportActual,
  hasDailyReportBreakDetails,
  normalizeDailyReportFieldValue,
  resolveMealValue,
} from '../dailyReport';
import type {
  DailyReportBreakDetails,
  DailyReportExtraBreak,
  DailyReportMealActual,
} from '../../types';

function lunch(value: unknown): DailyReportMealActual | null | undefined {
  return normalizeDailyReportFieldValue('lunch', value) as DailyReportMealActual | null | undefined;
}

describe('Daily Production Report — Wave 2a break details', () => {
  it('preserves legacy meal objects exactly and adds no detail keys', () => {
    expect(lunch({ kind: 'missed' })).toEqual({ kind: 'missed' });
    expect(lunch({ kind: 'asPlanned' })).toEqual({ kind: 'asPlanned' });
    expect(lunch({ kind: 'minutes', minutes: 45 })).toEqual({ kind: 'minutes', minutes: 45 });
    expect(lunch({ kind: 'minutes', minutes: 45.4 })).toEqual({ kind: 'minutes', minutes: 45 });
    expect(lunch({ kind: 'asPlanned', note: '  lunch on set  ' })).toEqual({
      kind: 'asPlanned',
      note: 'lunch on set',
    });
    expect(lunch({ kind: 'missed', note: 'rain delay' })).toEqual({
      kind: 'missed',
      note: 'rain delay',
    });
    expect(lunch({ kind: 'missed', minutes: 45 })).toEqual({ kind: 'missed' });
    expect(lunch(null)).toBeNull();
    expect(lunch(undefined)).toBeNull();
  });

  it('normalizes all factual break details and trims/bounds text', () => {
    const result = lunch({
      kind: 'minutes',
      minutes: 45,
      note: '  late lunch ',
      start: '12:05',
      end: '1:00 pm',
      interrupted: true,
      interruptionMinutes: 10,
      additionalBreaks: [
        { id: ' b1 ', label: ' Coffee ', minutes: 15, start: '10:00', end: '10:15', note: ' short ' },
        { id: 'b2', note: 'smoke', minutes: 0 },
        { id: 'b3' }, // id only -> dropped
      ],
      reason: '  equipment change ',
    });
    expect(result).toEqual({
      kind: 'minutes',
      minutes: 45,
      note: 'late lunch',
      start: '12:05',
      end: '13:00',
      interrupted: true,
      interruptionMinutes: 10,
      additionalBreaks: [
        { id: 'b1', label: 'Coffee', minutes: 15, start: '10:00', end: '10:15', note: 'short' },
        { id: 'b2', minutes: 0, note: 'smoke' },
      ],
      reason: 'equipment change',
    });
    // Sparse: no undefined/false values may exist in the stored object.
    expect(Object.values(result || {}).some(v => v === undefined || v === false)).toBe(false);
    expect(JSON.stringify(result)).not.toContain('undefined');
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it('accepts absolute clocks and rejects relative/invalid clocks', () => {
    expect(lunch({ kind: 'missed', start: '8:05 am', end: '20:05' })).toMatchObject({
      start: '08:05',
      end: '20:05',
    });
    expect(lunch({ kind: 'missed', start: '-1h' })).toBeUndefined();
    expect(lunch({ kind: 'missed', end: '+30m' })).toBeUndefined();
    expect(lunch({ kind: 'missed', start: '25:00' })).toBeUndefined();
    expect(lunch({ kind: 'missed', start: 1200 })).toBeUndefined();
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [{ id: 'b1', start: '-15m' }],
    })).toBeUndefined();
  });

  it('enforces interruption and extra-break minute bounds and invalid types strictly', () => {
    expect(lunch({ kind: 'minutes', minutes: 30, interruptionMinutes: 0 })).toMatchObject({
      interruptionMinutes: 0,
    });
    expect(lunch({ kind: 'minutes', minutes: 30, interruptionMinutes: 1440 })).toMatchObject({
      interruptionMinutes: 1440,
    });
    for (const bad of [-1, 1441, 12.5, NaN, Infinity, '30', true]) {
      expect(lunch({ kind: 'minutes', minutes: 30, interruptionMinutes: bad })).toBeUndefined();
    }
    expect(lunch({
      kind: 'minutes',
      minutes: 30,
      additionalBreaks: [{ id: 'b1', minutes: 1440 }],
    })).toMatchObject({ additionalBreaks: [{ id: 'b1', minutes: 1440 }] });
    for (const bad of [-1, 1441, 12.5, NaN, Infinity, '15', false]) {
      expect(lunch({
        kind: 'minutes',
        minutes: 30,
        additionalBreaks: [{ id: 'b1', minutes: bad }],
      })).toBeUndefined();
    }
    expect(lunch({ kind: 'minutes', minutes: 30, interrupted: 'yes' })).toBeUndefined();
    expect(lunch({ kind: 'minutes', minutes: 30, reason: 5 })).toBeUndefined();
    expect(lunch({
      kind: 'minutes',
      minutes: 30,
      additionalBreaks: [{ id: 'b1', minutes: 15, label: 42 }],
    })).toBeUndefined();
  });

  it('validates additional break entries, max 20, and requires a trimmed non-empty bounded id', () => {
    const twenty: DailyReportExtraBreak[] = Array.from({ length: 20 }, (_, i) => ({
      id: `b${i + 1}`,
      minutes: 5,
    }));
    expect(lunch({ kind: 'missed', additionalBreaks: twenty })).toMatchObject({
      additionalBreaks: expect.arrayContaining([{ id: 'b20', minutes: 5 }]),
    });
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [...twenty, { id: 'b21', minutes: 5 }],
    })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: 'b1' })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: {} })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: [null] })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: [{ minutes: 5 }] })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: [{ id: '   ', minutes: 5 }] })).toBeUndefined();
    expect(lunch({ kind: 'missed', additionalBreaks: [{ id: 7, minutes: 5 }] })).toBeUndefined();

    const id64 = 'i'.repeat(64);
    const id65 = 'i'.repeat(65);
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [{ id: `  ${id64}  `, minutes: 5 }],
    })).toMatchObject({ additionalBreaks: [{ id: id64, minutes: 5 }] });
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [{ id: id65, minutes: 5 }],
    })).toBeUndefined();
    // Duplicate trimmed ids reject the whole write; no silent dedupe.
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [
        { id: 'b1', minutes: 5 },
        { id: '  b1  ', label: 'Coffee' },
      ],
    })).toBeUndefined();
    expect(lunch({
      kind: 'missed',
      additionalBreaks: [
        { id: 'b1', minutes: 5 },
        { id: 'B1', minutes: 10 },
      ],
    })).toMatchObject({ additionalBreaks: [{ id: 'b1' }, { id: 'B1' }] });
  });

  it('bounds trimmed label, note and reason text', () => {
    const longLabel = `  ${'L'.repeat(400)}  `;
    const longNote = `  ${'N'.repeat(1200)}  `;
    const longReason = `  ${'R'.repeat(1200)}  `;
    const result = lunch({
      kind: 'minutes',
      minutes: 30,
      note: longNote,
      reason: longReason,
      additionalBreaks: [{ id: 'b1', label: longLabel, note: longNote }],
    })!;
    expect(result.note).toHaveLength(500);
    expect(result.reason).toHaveLength(500);
    expect(result.additionalBreaks?.[0].label).toHaveLength(120);
    expect(result.additionalBreaks?.[0].note).toHaveLength(500);
    expect(result.note?.startsWith('NNN')).toBe(true);
    expect(result.reason?.startsWith('RRR')).toBe(true);
    expect(result.additionalBreaks?.[0].label?.startsWith('LLL')).toBe(true);
  });

  it('omits false/blank/empty details and clears back to a sparse base-only object', () => {
    const cleared = lunch({
      kind: 'minutes',
      minutes: 45,
      note: '   ',
      start: '',
      end: '   ',
      interrupted: false,
      interruptionMinutes: '',
      additionalBreaks: [],
      reason: '',
    });
    expect(cleared).toEqual({ kind: 'minutes', minutes: 45 });
    expect(Object.keys(cleared || {}).sort()).toEqual(['kind', 'minutes']);

    const allEmptyExtras = lunch({
      kind: 'missed',
      additionalBreaks: [{ id: 'b1' }, { id: ' b2 ', label: '  ', note: '' }],
    });
    expect(allEmptyExtras).toEqual({ kind: 'missed' });
    expect('additionalBreaks' in (allEmptyExtras || {})).toBe(false);

    const nulls = lunch({
      kind: 'asPlanned',
      start: null,
      end: null,
      interrupted: null,
      interruptionMinutes: null,
      additionalBreaks: null,
      reason: null,
    });
    expect(nulls).toEqual({ kind: 'asPlanned' });
  });

  it('keeps unknown distinct from zero and preserves base semantics/details through resolveMealValue', () => {
    const unknown = lunch({ kind: 'missed' })!;
    expect('minutes' in unknown).toBe(false);
    expect('interruptionMinutes' in unknown).toBe(false);
    expect('reason' in unknown).toBe(false);

    const meal = lunch({
      kind: 'minutes',
      minutes: 45,
      start: '12:00',
      end: '12:45',
      interrupted: true,
      interruptionMinutes: 5,
      reason: 'late start',
      additionalBreaks: [{ id: 'b1', minutes: 10 }],
    })!;
    const resolved = resolveMealValue(meal, 60);
    expect(resolved.minutes).toBe(45);
    expect(resolved.label).toBe('45m');
    expect(resolved.meal).toEqual(meal);
    expect(resolveMealValue({ kind: 'missed' }, 60)).toMatchObject({ minutes: 0, missed: true, label: 'Missed' });
    expect(resolveMealValue({ kind: 'asPlanned' }, 60)).toMatchObject({ minutes: 60, missed: false });
    expect(resolveMealValue({ kind: 'asPlanned' })).toMatchObject({ minutes: null, label: 'As planned' });
  });

  it('hasDailyReportBreakDetails reports only factual detail fields', () => {
    expect(hasDailyReportBreakDetails(null)).toBe(false);
    expect(hasDailyReportBreakDetails(undefined)).toBe(false);
    expect(hasDailyReportBreakDetails({ kind: 'missed' })).toBe(false);
    expect(hasDailyReportBreakDetails({ kind: 'minutes', minutes: 30, note: 'note only' })).toBe(false);
    expect(hasDailyReportBreakDetails({
      kind: 'missed',
      interrupted: false,
      additionalBreaks: [],
      reason: '   ',
    })).toBe(false);

    expect(hasDailyReportBreakDetails({ kind: 'missed', start: '12:00' })).toBe(true);
    expect(hasDailyReportBreakDetails({ kind: 'missed', end: '12:30' })).toBe(true);
    expect(hasDailyReportBreakDetails({ kind: 'minutes', minutes: 30, interrupted: true })).toBe(true);
    expect(hasDailyReportBreakDetails({ kind: 'minutes', minutes: 30, interruptionMinutes: 0 })).toBe(true);
    expect(hasDailyReportBreakDetails({
      kind: 'minutes',
      minutes: 30,
      additionalBreaks: [{ id: 'b1', minutes: 5 }],
    })).toBe(true);
    expect(hasDailyReportBreakDetails({ kind: 'missed', reason: 'late' })).toBe(true);
  });

  it('canonicalizes negative zero minutes to JSON-stable positive zero', () => {
    const base = lunch({ kind: 'minutes', minutes: -0 })!;
    expect(Object.is(base.minutes, -0)).toBe(false);
    expect(Object.is(base.minutes, 0)).toBe(true);
    expect(lunch({ kind: 'minutes', minutes: '-0' })).toMatchObject({ minutes: 0 });
    expect(Object.is(lunch({ kind: 'minutes', minutes: '-0' })!.minutes, -0)).toBe(false);

    const detailed = lunch({
      kind: 'minutes',
      minutes: 30,
      interruptionMinutes: -0,
      additionalBreaks: [{ id: 'b1', minutes: -0 }],
    })!;
    expect(Object.is(detailed.interruptionMinutes, -0)).toBe(false);
    expect(Object.is(detailed.interruptionMinutes, 0)).toBe(true);
    expect(Object.is(detailed.additionalBreaks?.[0].minutes, -0)).toBe(false);
    expect(Object.is(detailed.additionalBreaks?.[0].minutes, 0)).toBe(true);
    expect(JSON.parse(JSON.stringify(detailed))).toEqual(detailed);
    expect(Object.is(JSON.parse(JSON.stringify(detailed)).interruptionMinutes, -0)).toBe(false);
  });

  it('never mutates inputs or existing actuals and updates applyDailyReportActual sparsely', () => {
    const raw = {
      kind: 'minutes' as const,
      minutes: 45,
      start: '12:00',
      end: '12:45',
      interrupted: true,
      interruptionMinutes: 10,
      additionalBreaks: [{ id: 'b1', label: 'Coffee', minutes: 10, note: 'short' }],
      reason: 'late',
      note: 'note',
    };
    const rawSnapshot = JSON.stringify(raw);
    const normalized = lunch(raw)!;
    expect(JSON.stringify(raw)).toBe(rawSnapshot);
    expect(normalized).not.toBe(raw);
    expect(normalized.additionalBreaks).not.toBe(raw.additionalBreaks);
    expect(normalized.additionalBreaks?.[0]).not.toBe(raw.additionalBreaks[0]);

    const details: DailyReportBreakDetails = {
      start: '12:00',
      interrupted: true,
      interruptionMinutes: 10,
      additionalBreaks: [{ id: 'b1', minutes: 10 }],
      reason: 'late',
    };
    expect(details.start).toBe('12:00');

    const baseActuals = { assignments: { s1: { lunch: { kind: 'missed' as const } } } };
    const before = JSON.stringify(baseActuals);
    const written = applyDailyReportActual(baseActuals, 'assignment', 's1', 'lunch', raw);
    expect(written.changed).toBe(true);
    expect(JSON.stringify(baseActuals)).toBe(before);
    expect(written.actuals.assignments?.s1.lunch).toEqual(normalized);

    // Invalid detail write is ignored: same actuals reference and no change.
    const invalidActuals = written.actuals;
    const invalid = applyDailyReportActual(invalidActuals, 'assignment', 's1', 'lunch', {
      kind: 'minutes',
      minutes: 45,
      additionalBreaks: [{ id: 'b1', minutes: 9999 }],
    });
    expect(invalid.changed).toBe(false);
    expect(invalid.actuals).toBe(invalidActuals);

    // Sparse clearing keeps the base keys only.
    const cleared = applyDailyReportActual(
      written.actuals,
      'assignment',
      's1',
      'lunch',
      {
        kind: 'minutes',
        minutes: 45,
        start: '',
        end: null,
        interrupted: false,
        additionalBreaks: [],
        reason: '  ',
        note: '',
      },
    );
    expect(cleared.actuals.assignments?.s1.lunch).toEqual({ kind: 'minutes', minutes: 45 });
    expect(JSON.parse(JSON.stringify(cleared.actuals))).toEqual(cleared.actuals);
  });
});
