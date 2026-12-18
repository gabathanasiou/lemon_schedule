import { describe, expect, it } from 'vitest';
import {
  formatScheduleDuration,
  isScheduleDurationMath,
  planScheduleDurationEdit,
  scheduleDurationCommitError,
  staleDurationTargetReason,
  type ScheduleDurationTarget,
} from '../scheduleDurationEdit';

const targets: ScheduleDurationTarget[] = [
  { key: 'scene-1', value: 45 },
  { key: 'scene-2', value: 70 },
  { key: 'scene-3', value: 30 },
];

describe('planScheduleDurationEdit — per-target maths', () => {
  it('adds relative minutes to each snapshot independently', () => {
    const plan = planScheduleDurationEdit(targets, '+20');
    expect(plan.ok).toBe(true);
    expect(plan.mode).toBe('math');
    expect(plan.updates).toEqual({ 'scene-1': 65, 'scene-2': 90, 'scene-3': 50 });
    expect(plan.changes).toEqual({ 'scene-1': 65, 'scene-2': 90, 'scene-3': 50 });
    expect(plan.targets.map(t => t.value)).toEqual([65, 90, 50]);
    expect(planScheduleDurationEdit(targets, '+20m').updates).toEqual(plan.updates);
    expect(planScheduleDurationEdit(targets, '+20').targets[1].display?.text).toBe('1h 10m + 20 → 1h 30m');
  });

  it('subtracts, scales and divides own minutes with kit rounding', () => {
    expect(planScheduleDurationEdit(targets, '-15m').updates).toEqual({ 'scene-1': 30, 'scene-2': 55, 'scene-3': 15 });
    expect(planScheduleDurationEdit(targets, '*2').updates).toEqual({ 'scene-1': 90, 'scene-2': 140, 'scene-3': 60 });
    // 45 / 2 = 22.5 → nearest whole minute 23 (kit duration precision).
    expect(planScheduleDurationEdit(targets, '/2').updates).toEqual({ 'scene-1': 23, 'scene-2': 35, 'scene-3': 15 });
    expect(planScheduleDurationEdit(targets, '×2').updates).toEqual({ 'scene-1': 90, 'scene-2': 140, 'scene-3': 60 });
    expect(planScheduleDurationEdit(targets, '÷2').updates).toEqual({ 'scene-1': 23, 'scene-2': 35, 'scene-3': 15 });
  });

  it('supports percentage adjustments rounded to whole minutes', () => {
    expect(planScheduleDurationEdit(targets, '+10%').updates).toEqual({ 'scene-1': 50, 'scene-2': 77, 'scene-3': 33 });
    expect(planScheduleDurationEdit(targets, '-10%').updates).toEqual({ 'scene-1': 41, 'scene-2': 63, 'scene-3': 27 });
    expect(planScheduleDurationEdit([{ key: 'a', value: 0 }], '+10%').updates).toEqual({ a: 0 });
  });

  it('accepts the explicit = math prefix for adjustments', () => {
    expect(isScheduleDurationMath('+20')).toBe(true);
    expect(isScheduleDurationMath('=*2')).toBe(true);
    expect(isScheduleDurationMath('45m')).toBe(false);
    expect(planScheduleDurationEdit(targets, '=+20').updates).toEqual(planScheduleDurationEdit(targets, '+20').updates);
  });
});

describe('planScheduleDurationEdit — absolute and clear', () => {
  it('replaces every target with a plain entry, preserving shorthand', () => {
    for (const raw of ['90', '1h 30m', '1h30', '1h30m', '90m']) {
      const plan = planScheduleDurationEdit(targets, raw);
      expect(plan.ok, raw).toBe(true);
      expect(plan.mode, raw).toBe('absolute');
      expect(plan.updates, raw).toEqual({ 'scene-1': 90, 'scene-2': 90, 'scene-3': 90 });
    }
    expect(planScheduleDurationEdit(targets, '0').updates).toEqual({ 'scene-1': 0, 'scene-2': 0, 'scene-3': 0 });
    expect(planScheduleDurationEdit(targets, '45m').changes).toEqual({ 'scene-2': 45, 'scene-3': 45 });
  });

  it('treats blank as clear to zero (existing strip shorthand)', () => {
    const plan = planScheduleDurationEdit(targets, '   ');
    expect(plan).toMatchObject({ ok: true, status: 'valid', mode: 'clear' });
    expect(plan.updates).toEqual({ 'scene-1': 0, 'scene-2': 0, 'scene-3': 0 });
  });

  it('reports no changes when the committed value matches every snapshot', () => {
    const same = planScheduleDurationEdit([{ key: 'a', value: 30 }, { key: 'b', value: 30 }], '30m');
    expect(same.ok).toBe(true);
    expect(same.changes).toEqual({});
    expect(scheduleDurationCommitError(same)).toBeNull();
  });
});

describe('planScheduleDurationEdit — rejection is atomic', () => {
  it('rejects negative per-target results and highlights the failing target', () => {
    const plan = planScheduleDurationEdit([{ key: 'short', value: 10 }, { key: 'long', value: 60 }], '-20m');
    expect(plan.ok).toBe(false);
    expect(plan.status).toBe('invalid');
    expect(plan.updates).toEqual({});
    expect(plan.changes).toEqual({});
    expect(plan.error?.code).toBe('negative-duration');
    expect(plan.targets.find(t => t.key === 'short')?.error?.code).toBe('negative-duration');
    expect(plan.targets.find(t => t.key === 'long')?.error).toBeUndefined();
    expect(plan.targets.find(t => t.key === 'long')?.value).toBe(40);
  });

  it('rejects division by zero and malformed durations', () => {
    expect(planScheduleDurationEdit(targets, '/0')).toMatchObject({ ok: false, status: 'invalid', updates: {} });
    expect(planScheduleDurationEdit(targets, '/0').error?.code).toBe('zero-divisor');
    expect(planScheduleDurationEdit(targets, 'abc')).toMatchObject({ ok: false, status: 'invalid', updates: {} });
    expect(planScheduleDurationEdit(targets, '1h 90m')).toMatchObject({ ok: false, status: 'invalid', updates: {} });
    expect(planScheduleDurationEdit(targets, '2d')).toMatchObject({ ok: false, status: 'invalid', updates: {} });
  });

  it('marks an operator-only draft incomplete instead of invalid', () => {
    const plan = planScheduleDurationEdit(targets, '+');
    expect(plan).toMatchObject({ ok: false, status: 'incomplete', updates: {} });
    expect(scheduleDurationCommitError(plan)).toMatch(/Finish the adjustment/);
  });

  it('keeps negative percentages honest (below zero fails)', () => {
    const plan = planScheduleDurationEdit([{ key: 'a', value: 10 }], '-150%');
    expect(plan.ok).toBe(false);
    expect(plan.error?.code).toBe('negative-duration');
  });
});

describe('session snapshots and display', () => {
  it('detects deleted or concurrent targets before any write', () => {
    expect(staleDurationTargetReason(targets, { 'scene-1': 45, 'scene-2': 70, 'scene-3': 30 })).toBeNull();
    expect(staleDurationTargetReason(targets, { 'scene-1': 45, 'scene-2': 70 })).toMatch(/no longer exists/);
    expect(staleDurationTargetReason(targets, { 'scene-1': 45, 'scene-2': 75, 'scene-3': 30 })).toMatch(/changed/);
  });

  it('formats whole minutes with the shared formatter', () => {
    expect(formatScheduleDuration(0)).toBe('0m');
    expect(formatScheduleDuration(45)).toBe('45m');
    expect(formatScheduleDuration(90)).toBe('1h 30m');
    expect(formatScheduleDuration(25 * 60)).toBe('25h');
  });
});
