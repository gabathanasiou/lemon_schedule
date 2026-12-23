import type { DailyReportMealActual } from '../types';
import { normalizeTime } from './timeUtils';

/**
 * RM-361 Wave 3 — pure worked-minutes resolver for one reported shift.
 *
 * Facts only: gross span, deductible unpaid break minutes and worked minutes.
 * Issues are flags, never penalties. Unknown/unverified unpaid breaks block
 * pay (workedMinutes is omitted) instead of being treated as zero.
 *
 * Rules:
 * - Shift clocks are canonicalized and finish < start wraps overnight.
 * - Paid breaks never deduct, regardless of the recorded meal.
 * - Unpaid breaks: `missed` = 0; `asPlanned` uses plannedMinutes when eligible;
 *   `minutes` uses an explicit interval when present (total + interval are
 *   never both counted), otherwise its duration. A personal duration counts
 *   when the shift can hold it. A shared/inherited duration alone counts when
 *   the shift establishes eligibility (valid gross span >= duration); when the
 *   shift cannot establish eligibility it is flagged unverified and blocks pay.
 * - Intervals are clipped to the shift and unioned so overlapping breaks never
 *   double-deduct. Duration-only breaks are capped at the gross span.
 * - Interruption is factual: it flags the meal but does not change deduction.
 * - Additional breaks are deducted with the same interval/eligibility rules.
 */

export type WorkedMinutesIssue =
  | 'missing-start'
  | 'invalid-start'
  | 'missing-finish'
  | 'invalid-finish'
  | 'unreported-meal'
  | 'meal-duration-unknown'
  | 'meal-unverified'
  | 'meal-exceeds-shift'
  | 'meal-interval-incomplete'
  | 'meal-interval-invalid'
  | 'meal-outside-shift'
  | 'meal-conflict'
  | 'extra-break-duration-unknown'
  | 'extra-break-unverified'
  | 'extra-break-exceeds-shift'
  | 'extra-break-interval-incomplete'
  | 'extra-break-interval-invalid'
  | 'extra-break-outside-shift'
  | 'extra-break-conflict'
  | 'deductions-exceed-shift'
  | 'missed-meal'
  | 'short-meal'
  | 'interrupted-meal'
  | 'interruption-exceeds-break'
  | 'invalid-planned-minutes';

export interface WorkedMinutesResult {
  grossMinutes?: number;
  deductedMinutes?: number;
  workedMinutes?: number;
  issues: WorkedMinutesIssue[];
}

interface ParsedClock {
  minutes?: number;
  issue?: WorkedMinutesIssue;
}

function parseClock(raw: string | undefined, missing: WorkedMinutesIssue, invalid: WorkedMinutesIssue): ParsedClock {
  if (typeof raw !== 'string' || !raw.trim()) return { issue: missing };
  const normalized = normalizeTime(raw);
  if (!normalized) return { issue: invalid };
  const [h, m] = normalized.split(':').map(Number);
  return { minutes: h * 60 + m };
}

function validMinutes(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw);
}

function normalizeClock(raw: unknown): { value?: number; invalid?: boolean } {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  const normalized = normalizeTime(raw);
  if (!normalized) return { invalid: true };
  const [h, m] = normalized.split(':').map(Number);
  return { value: h * 60 + m };
}

/** Union length of half-open [start, end) minute intervals. */
function unionMinutes(intervals: Array<[number, number]>): number {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let curStart = 0;
  let curEnd = -1;
  for (const [a, b] of sorted) {
    if (curEnd < 0) {
      curStart = a;
      curEnd = b;
    } else if (a <= curEnd) {
      if (b > curEnd) curEnd = b;
    } else {
      total += curEnd - curStart;
      curStart = a;
      curEnd = b;
    }
  }
  if (curEnd >= 0) total += curEnd - curStart;
  return total;
}

type BreakPrefix = 'meal' | 'extra-break';

interface BreakAccumulator {
  intervals: Array<[number, number]>;
  durationOnly: number;
  blocked: boolean;
  issues: Set<WorkedMinutesIssue>;
}

interface ShiftContext {
  startMin?: number;
  grossMinutes?: number;
}

/**
 * Resolve one meal/extra-break line into interval or duration-only minutes.
 * `kindDuration` is the explicit total from the meal kind (planned or minutes);
 * `minutes` is any stated total used for conflict checks.
 */
function addBreak(
  acc: BreakAccumulator,
  prefix: BreakPrefix,
  opts: {
    start?: string;
    end?: string;
    statedMinutes?: number;
    duration?: number;
    durationUnknownIssue?: WorkedMinutesIssue;
    personal: boolean;
  },
  shift: ShiftContext,
): void {
  const { start, end, statedMinutes, duration, personal } = opts;
  const startClock = normalizeClock(start);
  const endClock = normalizeClock(end);
  const hasStart = typeof start === 'string' && start.trim().length > 0;
  const hasEnd = typeof end === 'string' && end.trim().length > 0;

  if ((hasStart && startClock.invalid) || (hasEnd && endClock.invalid)) {
    acc.issues.add(prefix === 'meal' ? 'meal-interval-invalid' : 'extra-break-interval-invalid');
    // If a duration is otherwise known, fall through to duration-only; the
    // malformed interval is flagged rather than silently used.
  } else if ((hasStart && !hasEnd) || (!hasStart && hasEnd)) {
    acc.issues.add(prefix === 'meal' ? 'meal-interval-incomplete' : 'extra-break-interval-incomplete');
  } else if (startClock.value !== undefined && endClock.value !== undefined) {
    const a = startClock.value;
    const b = endClock.value;
    const length = ((b - a) % 1440 + 1440) % 1440;
    if (statedMinutes !== undefined && statedMinutes !== length) {
      acc.issues.add(prefix === 'meal' ? 'meal-conflict' : 'extra-break-conflict');
    }
    if (length > 0) {
      const gross = shift.grossMinutes;
      if (gross !== undefined && shift.startMin !== undefined) {
        const offset = ((a - shift.startMin) % 1440 + 1440) % 1440;
        const endOffset = offset + length;
        const clipStart = Math.max(0, Math.min(offset, gross));
        const clipEnd = Math.max(0, Math.min(endOffset, gross));
        if (clipEnd - clipStart < length) {
          acc.issues.add(prefix === 'meal' ? 'meal-outside-shift' : 'extra-break-outside-shift');
        }
        if (clipEnd > clipStart) acc.intervals.push([clipStart, clipEnd]);
      } else {
        // No shift to clip against: keep the explicit interval; gross/worked
        // remain blocked by the missing shift clocks.
        acc.intervals.push([a, a + length]);
      }
    }
    return;
  }

  const minutes = duration ?? statedMinutes;
  if (minutes === undefined || minutes < 0) {
    acc.issues.add(opts.durationUnknownIssue ?? (prefix === 'meal' ? 'meal-duration-unknown' : 'extra-break-duration-unknown'));
    acc.blocked = true;
    return;
  }
  if (minutes === 0) return;

  const gross = shift.grossMinutes;
  if (gross === undefined) {
    acc.issues.add(prefix === 'meal' ? 'meal-unverified' : 'extra-break-unverified');
    acc.blocked = true;
    return;
  }
  if (minutes > gross) {
    acc.issues.add(prefix === 'meal' ? (personal ? 'meal-exceeds-shift' : 'meal-unverified') : (personal ? 'extra-break-exceeds-shift' : 'extra-break-unverified'));
    acc.blocked = true;
    return;
  }
  acc.durationOnly += minutes;
}

export function resolveWorkedMinutes(
  start: string | undefined,
  finish: string | undefined,
  meal: DailyReportMealActual | undefined,
  plannedMinutes: number | undefined,
  paidBreaks: boolean,
  personalMeal: boolean,
): WorkedMinutesResult {
  const issues = new Set<WorkedMinutesIssue>();
  const startClock = parseClock(start, 'missing-start', 'invalid-start');
  const finishClock = parseClock(finish, 'missing-finish', 'invalid-finish');
  if (startClock.issue) issues.add(startClock.issue);
  if (finishClock.issue) issues.add(finishClock.issue);

  let grossMinutes: number | undefined;
  if (startClock.minutes !== undefined && finishClock.minutes !== undefined) {
    const diff = finishClock.minutes - startClock.minutes;
    grossMinutes = diff < 0 ? diff + 1440 : diff;
  }

  const projected = validMinutes(plannedMinutes);
  if (plannedMinutes !== undefined && projected === undefined) issues.add('invalid-planned-minutes');

  const mealValue = meal && typeof meal === 'object' ? meal : undefined;

  // Factual meal flags are independent of paid/unpaid treatment and never
  // alter the deduction. Interruption is descriptive only.
  if (mealValue) {
    if (mealValue.kind === 'missed') {
      issues.add('missed-meal');
    } else if (mealValue.kind === 'minutes') {
      const stateMinutes = validMinutes(mealValue.minutes);
      const intervalStart = normalizeClock(mealValue.start);
      const intervalEnd = normalizeClock(mealValue.end);
      let effective = stateMinutes;
      if (intervalStart.value !== undefined && intervalEnd.value !== undefined) {
        const length = ((intervalEnd.value - intervalStart.value) % 1440 + 1440) % 1440;
        if (length > 0) effective = length;
      }
      if (projected !== undefined && projected > 0 && effective !== undefined && effective < projected) {
        issues.add('short-meal');
      }
    }
    const interruption = validMinutes(mealValue.interruptionMinutes);
    if (mealValue.interrupted === true || (interruption !== undefined && interruption > 0)) {
      issues.add('interrupted-meal');
    }
    const knownMealLength = mealValue.kind === 'missed'
      ? undefined
      : intervalKnownLength(mealValue)
        ?? (mealValue.kind === 'minutes'
          ? validMinutes(mealValue.minutes)
          : mealValue.kind === 'asPlanned' && projected !== undefined && projected >= 0
            ? projected
            : undefined);
    if (interruption !== undefined && knownMealLength !== undefined && interruption > knownMealLength) {
      issues.add('interruption-exceeds-break');
    }
  }

  if (paidBreaks) {
    return {
      ...(grossMinutes !== undefined ? { grossMinutes } : {}),
      deductedMinutes: 0,
      ...(grossMinutes !== undefined ? { workedMinutes: grossMinutes } : {}),
      issues: [...issues],
    };
  }

  if (!mealValue) {
    issues.add('unreported-meal');
    return {
      ...(grossMinutes !== undefined ? { grossMinutes } : {}),
      issues: [...issues],
    };
  }

  const acc: BreakAccumulator = {
    intervals: [],
    durationOnly: 0,
    blocked: false,
    issues: new Set<WorkedMinutesIssue>(),
  };
  const shift: ShiftContext = { startMin: startClock.minutes, grossMinutes };

  const statedMinutes = validMinutes(mealValue.minutes);
  let kindDuration: number | undefined;
  if (mealValue.kind === 'missed' || mealValue.kind === 'cwd') {
    kindDuration = undefined;
  } else if (mealValue.kind === 'asPlanned') {
    if (plannedMinutes === undefined) {
      acc.issues.add('meal-duration-unknown');
      acc.blocked = true;
    } else if (projected === undefined) {
      acc.issues.add('invalid-planned-minutes');
      acc.blocked = true;
    } else {
      kindDuration = projected;
    }
  } else if (mealValue.kind === 'minutes') {
    kindDuration = statedMinutes;
    if (kindDuration === undefined) {
      const startHas = typeof mealValue.start === 'string' && !!mealValue.start.trim();
      const endHas = typeof mealValue.end === 'string' && !!mealValue.end.trim();
      if (!(startHas && endHas)) {
        acc.issues.add('meal-duration-unknown');
        acc.blocked = true;
      }
    }
  } else {
    acc.issues.add('meal-duration-unknown');
    acc.blocked = true;
  }

  const hasIntervalText =
    (typeof mealValue.start === 'string' && !!mealValue.start.trim()) ||
    (typeof mealValue.end === 'string' && !!mealValue.end.trim());
  if (mealValue.kind !== 'missed' && (kindDuration !== undefined || hasIntervalText)) {
    addBreak(acc, 'meal', {
      start: mealValue.start,
      end: mealValue.end,
      statedMinutes: statedMinutes ?? kindDuration,
      duration: kindDuration,
      durationUnknownIssue: 'meal-duration-unknown',
      personal: personalMeal,
    }, shift);
    // Validate a recorded running meal, but keep it on the clock.
    if (mealValue.kind === 'cwd') acc.intervals.length = 0;
  }

  if (Array.isArray(mealValue.additionalBreaks)) {
    for (const raw of mealValue.additionalBreaks) {
      if (!raw || typeof raw !== 'object') continue;
      const minutes = validMinutes(raw.minutes);
      addBreak(acc, 'extra-break', {
        start: raw.start,
        end: raw.end,
        statedMinutes: minutes,
        duration: minutes,
        durationUnknownIssue: 'extra-break-duration-unknown',
        personal: true,
      }, shift);
    }
  }

  for (const issue of acc.issues) issues.add(issue);
  if (acc.blocked) {
    return {
      ...(grossMinutes !== undefined ? { grossMinutes } : {}),
      issues: [...issues],
    };
  }

  let deducted = unionMinutes(acc.intervals) + acc.durationOnly;
  if (grossMinutes !== undefined && deducted > grossMinutes) {
    issues.add('deductions-exceed-shift');
    deducted = grossMinutes;
  }

  return {
    ...(grossMinutes !== undefined ? { grossMinutes } : {}),
    deductedMinutes: deducted,
    ...(grossMinutes !== undefined ? { workedMinutes: grossMinutes - deducted } : {}),
    issues: [...issues],
  };
}

function hasCompleteInterval(meal: DailyReportMealActual): boolean {
  if (typeof meal.start !== 'string' || !meal.start.trim()) return false;
  if (typeof meal.end !== 'string' || !meal.end.trim()) return false;
  return normalizeClock(meal.start).value !== undefined && normalizeClock(meal.end).value !== undefined;
}

function intervalKnownLength(meal: DailyReportMealActual): number | undefined {
  if (!hasCompleteInterval(meal)) return undefined;
  const a = normalizeClock(meal.start).value as number;
  const b = normalizeClock(meal.end).value as number;
  const length = ((b - a) % 1440 + 1440) % 1440;
  return length > 0 ? length : undefined;
}
