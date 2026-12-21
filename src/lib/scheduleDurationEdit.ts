import {
  createDurationAdapter,
  planDateTimeEntry,
  planDateTimeMath,
  type DateTimeAdapter,
  type DateTimeError,
  type TypedMathDisplay,
} from '@gabriel/ui-kit';
import { formatDuration } from './timeUtils';

/**
 * Stripboard duration editing (RM-479) — transient expression planning over
 * per-scene snapshots. Storage stays elapsed minutes: only the final update map
 * is written (never the expression). Absolute entries replace every target;
 * leading `+ - * /` adjustments apply to each target's own snapshot, reusing
 * the kit 477 duration adapter for grammar, rounding and rejection. Percent
 * adjustments (`+10%`, `-5%`) are host precision policy on that same adapter.
 *
 * Deliberately pure (no React/DOM): the desktop floating field, the mobile
 * keypad and the E2E/unit contracts all plan through this ONE function.
 */
export interface ScheduleDurationTarget {
  key: string;
  value: number;
}

export interface ScheduleDurationTargetPlan {
  key: string;
  base: number;
  /** Planned value when this target itself is valid (may be absent on error). */
  value?: number;
  error?: DateTimeError;
  display?: TypedMathDisplay;
}

export type ScheduleDurationPlanStatus = 'valid' | 'incomplete' | 'invalid';

export interface ScheduleDurationPlan {
  ok: boolean;
  status: ScheduleDurationPlanStatus;
  raw: string;
  mode: 'absolute' | 'math' | 'clear';
  /** Writes to apply atomically (only valid plans). */
  updates: Readonly<Record<string, number>>;
  /** Subset of updates whose value differs from the snapshot. */
  changes: Readonly<Record<string, number>>;
  targets: readonly ScheduleDurationTargetPlan[];
  error?: DateTimeError;
}

const BASE_ADAPTER = createDurationAdapter({ style: 'h-m' });

const PERCENT_OPERAND = /^(\d+(?:\.\d+)?)\s*%$/;

/** Host precision policy on the kit duration adapter: `+10%` / `-5%` round to
 *  the nearest whole minute; everything else is the kit's own adjust. */
const DURATION_ADAPTER: DateTimeAdapter<number> = {
  ...BASE_ADAPTER,
  adjust(base, operator, operandRaw) {
    if (operator === '+' || operator === '-') {
      const matched = PERCENT_OPERAND.exec(operandRaw.trim());
      if (matched) {
        const percent = Number(matched[1]);
        if (!Number.isFinite(percent)) {
          return { ok: false, code: 'invalid-scalar', message: 'Enter a finite percentage.' };
        }
        const raw = operator === '+' ? base * (1 + percent / 100) : base * (1 - percent / 100);
        if (!Number.isFinite(raw)) {
          return { ok: false, code: 'invalid-scalar', message: 'Result is not a finite duration.' };
        }
        const rounded = Math.round(raw);
        if (rounded < 0) {
          return { ok: false, code: 'negative-duration', message: 'Duration cannot be negative.' };
        }
        return { ok: true, value: rounded === 0 ? 0 : rounded };
      }
    }
    return BASE_ADAPTER.adjust(base, operator, operandRaw);
  },
};

export function isScheduleDurationMath(raw: string): boolean {
  const trimmed = raw.trim();
  const afterEquals = trimmed.startsWith('=') ? trimmed.slice(1).trimStart() : trimmed;
  return /^[+\-*/×÷]/.test(afterEquals);
}

function normalizedMathInput(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('=') ? trimmed.slice(1).trimStart() : trimmed;
}

function completePlan(
  raw: string,
  mode: ScheduleDurationPlan['mode'],
  targets: readonly ScheduleDurationTarget[],
  planned: Readonly<Record<string, number>>,
  targetPlans?: readonly ScheduleDurationTargetPlan[],
): ScheduleDurationPlan {
  const updates: Record<string, number> = {};
  const changes: Record<string, number> = {};
  for (const target of targets) {
    if (!Object.prototype.hasOwnProperty.call(planned, target.key)) continue;
    const next = planned[target.key];
    updates[target.key] = next;
    if (next !== target.value) changes[target.key] = next;
  }
  return {
    ok: true,
    status: 'valid',
    raw,
    mode,
    updates,
    changes,
    targets: targetPlans ?? targets.map(target => ({ key: target.key, base: target.value, value: updates[target.key] })),
  };
}

/**
 * Plan one raw field value against the edit session's snapshots.
 * - blank clears to 0 (the existing strip shorthand),
 * - `+20`, `+20m`, `-15m`, `*2`, `/2`, `+10%` adjust each target independently,
 * - anything else is a plain duration replacing every target.
 * All targets are validated before any write: one negative/invalid result
 * rejects the whole plan (`updates` is empty) and each failing target carries
 * its own error for in-place highlighting.
 */
export function planScheduleDurationEdit(
  targets: readonly ScheduleDurationTarget[],
  raw: string,
): ScheduleDurationPlan {
  const trimmed = String(raw ?? '').trim();
  if (targets.length === 0) {
    return {
      ok: false,
      status: 'invalid',
      raw: trimmed,
      mode: 'absolute',
      updates: {},
      changes: {},
      targets: [],
      error: { code: 'invalid-duration', message: 'No duration is being edited.' },
    };
  }
  if (!trimmed) {
    const clear: Record<string, number> = {};
    for (const target of targets) clear[target.key] = 0;
    return completePlan(trimmed, 'clear', targets, clear);
  }
  if (isScheduleDurationMath(trimmed)) {
    const mathPlan = planDateTimeMath(DURATION_ADAPTER, targets, normalizedMathInput(trimmed));
    const targetPlans: ScheduleDurationTargetPlan[] = mathPlan.targets.map(entry => ({
      key: entry.key,
      base: entry.base,
      ...(entry.value !== undefined ? { value: entry.value } : {}),
      ...(entry.error ? { error: entry.error } : {}),
      ...(entry.preview ? { display: entry.preview } : {}),
    }));
    if (mathPlan.ok && mathPlan.status === 'valid') {
      return completePlan(trimmed, 'math', targets, mathPlan.updates as Record<string, number>, targetPlans);
    }
    const incomplete = mathPlan.status === 'incomplete' || mathPlan.status === 'empty';
    return {
      ok: false,
      status: incomplete ? 'incomplete' : 'invalid',
      raw: trimmed,
      mode: 'math',
      updates: {},
      changes: {},
      targets: targetPlans,
      ...(!incomplete && mathPlan.error ? { error: mathPlan.error } : {}),
    };
  }
  const entryPlan = planDateTimeEntry(DURATION_ADAPTER, targets, trimmed, { emptyMeansClear: true });
  if (entryPlan.ok) {
    const value = entryPlan.value ?? 0;
    const planned: Record<string, number> = {};
    for (const target of targets) planned[target.key] = value;
    const targetPlans = targets.map(target => ({ key: target.key, base: target.value, value }));
    return completePlan(trimmed, 'absolute', targets, planned, targetPlans);
  }
  const error = entryPlan.error ?? { code: 'invalid-duration', message: 'Enter a duration like 45m or 1h 30m.' };
  return {
    ok: false,
    status: 'invalid',
    raw: trimmed,
    mode: 'absolute',
    updates: {},
    changes: {},
    targets: targets.map(target => ({ key: target.key, base: target.value, error })),
    error,
  };
}

/**
 * Single-target planner for standalone duration fields (`DurationField`).
 * Thin wrapper over `planScheduleDurationEdit` (same adapter, grammar, rounding
 * and plan shape) keyed `'value'` so callers read `plan.updates.value`.
 */
export function planDurationFieldEdit(value: number, raw: string): ScheduleDurationPlan {
  return planScheduleDurationEdit([{ key: 'value', value }], raw);
}

/** Compact label for an invalid or incomplete plan (overlay cues, keypad). */
export function shortErrorLabel(plan: ScheduleDurationPlan): string {
  if (plan.status === 'incomplete') return '…';
  const code = plan.error?.code;
  if (code === 'negative-duration') return 'Negative';
  if (code === 'zero-divisor') return '÷ 0';
  return 'Invalid';
}

/**
 * Preview text for a plan: formatted minutes when valid (pass `value` to pick
 * a multi-target anchor's result), otherwise the short error label.
 */
export function durationPlanPreview(plan: ScheduleDurationPlan, value?: number): string {
  if (!plan.ok) return shortErrorLabel(plan);
  const resolved =
    value ??
    plan.updates.value ??
    Object.values(plan.changes)[0] ??
    Object.values(plan.updates)[0] ??
    0;
  return formatScheduleDuration(resolved);
}

/** Display text for an elapsed-minutes value (kit h-m; 0 → `0m`). */
export function formatScheduleDuration(minutes: number): string {
  return formatDuration(Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0);
}

/**
 * Refresh a session snapshot against the live rows at commit time. Returns
 * the first reason the edit is stale, or null when every target still exists
 * and holds its starting value. Atomic commits call this before any write.
 */
export function staleDurationTargetReason(
  targets: readonly ScheduleDurationTarget[],
  currentValues: Readonly<Record<string, number | undefined>>,
): string | null {
  for (const target of targets) {
    const current = currentValues[target.key];
    if (current === undefined) return 'A selected row no longer exists.';
    if (current !== target.value) return 'A selected duration changed while editing.';
  }
  return null;
}

/** Error message for a blocked commit (incomplete drafts get a concrete cue). */
export function scheduleDurationCommitError(plan: ScheduleDurationPlan): string | null {
  if (plan.ok) return null;
  if (plan.status === 'incomplete') {
    return 'Finish the adjustment, e.g. +20m, *2 or +10%.';
  }
  return plan.error?.message || 'Enter a duration or adjustment.';
}
