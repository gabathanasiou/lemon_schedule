import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import { templateBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import {
  commitBudgetLineMultiplier,
  isBudgetMultiplierBatchError,
  isBudgetMultiplierParseError,
  parseBudgetMultiplierInput,
  parseBudgetMultiplierInputResult,
  validateBudgetMultiplierEdits,
} from '../budget/budgetNumber';

function line(over: Partial<BudgetLine> = {}): BudgetLine {
  return {
    id: 'l1', accountId: 'a1', description: 'Camera package', qty: 2, rateCents: 10000,
    multiplier: 2, unit: 'unit-day', currency: 'USD', sort: 0,
    ...over,
  } as BudgetLine;
}

function setup(): { p: Project; line: BudgetLine; state: Parameters<typeof reducer>[0] } {
  const p = makeBlankProject('Multiplier');
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  const l = makeBudgetLine({
    accountId: 'a1', description: 'Camera package', qty: 2, rateCents: 10000, multiplier: 2,
  });
  activeBudgetVersion(p.budget)!.lines = [l];
  const state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
  return { p, line: l, state };
}

function lineTotal(state: Parameters<typeof reducer>[0], lineId: string): number {
  return flatBudgetLines(computeBudget(state.present)!).find(l => l.line.id === lineId)!.totalCents;
}

describe('parseBudgetMultiplierInputResult', () => {
  it('accepts strict non-negative integers and decimals (trimmed)', () => {
    expect(parseBudgetMultiplierInput('1')).toBe(1);
    expect(parseBudgetMultiplierInput('0')).toBe(0);
    expect(parseBudgetMultiplierInput('1.5')).toBe(1.5);
    expect(parseBudgetMultiplierInput('.5')).toBe(0.5);
    expect(parseBudgetMultiplierInput(' 2 ')).toBe(2);
    expect(parseBudgetMultiplierInput('12.25')).toBe(12.25);
    expect(parseBudgetMultiplierInput('0.0')).toBe(0);
    expect(parseBudgetMultiplierInputResult('1.5')).toEqual({ ok: true, multiplier: 1.5 });
  });

  it('rejects blank input with an explicit message (never silently 0)', () => {
    for (const blank of ['', '   ', '\t']) {
      expect(parseBudgetMultiplierInput(blank)).toBeNull();
      const result = parseBudgetMultiplierInputResult(blank);
      expect(isBudgetMultiplierParseError(result)).toBe(true);
      if (isBudgetMultiplierParseError(result)) {
        expect(result.error).toBe('Enter a multiplier — use 1 or 0.');
      }
    }
  });

  it('rejects malformed and negative input without transforming it', () => {
    for (const bad of [
      'abc', '1O', '1,5', '1,234', '2-3', '-3', '-0.5', '1e3', '1E3', '2 3',
      '1.2.3', '1.', '.', '+2', '--3', '0x10', 'Infinity', 'NaN', '2%', '$2', '2abc',
    ]) {
      expect(parseBudgetMultiplierInput(bad), `expected ${JSON.stringify(bad)} to be rejected`).toBeNull();
      const result = parseBudgetMultiplierInputResult(bad);
      expect(isBudgetMultiplierParseError(result), `expected ${JSON.stringify(bad)} to be rejected`).toBe(true);
      if (isBudgetMultiplierParseError(result)) expect(result.error.length).toBeGreaterThan(0);
    }
    expect(parseBudgetMultiplierInputResult('-2')).toMatchObject({
      ok: false,
      error: expect.stringContaining('non-negative'),
    });
    expect(parseBudgetMultiplierInputResult('1,5')).toMatchObject({
      ok: false,
      error: expect.stringContaining('multiplier'),
    });
  });
});

describe('commitBudgetLineMultiplier', () => {
  it('writes a valid non-negative multiplier, accepting zero as a real value', () => {
    expect(commitBudgetLineMultiplier(line(), 1.5)).toEqual({ multiplier: 1.5 });
    expect(commitBudgetLineMultiplier(line(), 0)).toEqual({ multiplier: 0 });
    expect(commitBudgetLineMultiplier(line({ multiplier: 1 }), 2)).toEqual({ multiplier: 2 });
  });

  it('returns null for unchanged, invalid, formula, locked or read-only lines', () => {
    expect(commitBudgetLineMultiplier(line({ multiplier: 2 }), 2)).toBeNull();
    expect(commitBudgetLineMultiplier(line(), -1)).toBeNull();
    expect(commitBudgetLineMultiplier(line(), Number.NaN)).toBeNull();
    expect(commitBudgetLineMultiplier(line(), Number.POSITIVE_INFINITY)).toBeNull();
    expect(commitBudgetLineMultiplier(line(), null)).toBeNull();
    expect(commitBudgetLineMultiplier(line({ multiplierFormula: '2' }), 3)).toBeNull();
    expect(commitBudgetLineMultiplier(line(), 3, { readOnly: true })).toBeNull();
    expect(commitBudgetLineMultiplier(line(), 3, { locked: true })).toBeNull();
  });
});

describe('validateBudgetMultiplierEdits', () => {
  it('validates every cell in order and returns parsed multipliers', () => {
    const result = validateBudgetMultiplierEdits([
      { lineId: 'l1', input: '2', description: 'Camera' },
      { lineId: 'l2', input: ' 1.5 ' },
      { lineId: 'l3', input: '0' },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.results).toEqual([
        { ok: true, multiplier: 2 },
        { ok: true, multiplier: 1.5 },
        { ok: true, multiplier: 0 },
      ]);
    }
    expect(validateBudgetMultiplierEdits([])).toEqual({ ok: true, results: [] });
  });

  it('rejects a batch on one bad cell, naming the value, line and kept prior value', () => {
    const result = validateBudgetMultiplierEdits([
      { lineId: 'l1', input: '2', description: 'Camera' },
      { lineId: 'l2', input: '1,5', description: 'Lighting' },
    ]);
    expect(result.ok).toBe(false);
    if (isBudgetMultiplierBatchError(result)) {
      expect(result.error).toContain('Multiplier “1,5” rejected for “Lighting”');
      expect(result.error).toContain('The previous multiplier was kept.');
    }
  });

  it('rejects blank cells explicitly and reports multi-cell failures', () => {
    const one = validateBudgetMultiplierEdits([{ lineId: 'l1', input: '' }]);
    expect(one.ok).toBe(false);
    if (isBudgetMultiplierBatchError(one)) expect(one.error).toContain('Enter a multiplier — use 1 or 0.');

    const many = validateBudgetMultiplierEdits([
      { lineId: 'l1', input: '1O', description: 'Camera' },
      { lineId: 'l2', input: '2-3', description: 'Lighting' },
    ]);
    expect(many.ok).toBe(false);
    if (isBudgetMultiplierBatchError(many)) {
      expect(many.error).toContain('Multiplier “1O” rejected for “Camera”');
      expect(many.error).toContain('(2 multiplier cells rejected — nothing was changed)');
    }
  });
});

describe('batch rejection/valid commit semantics', () => {
  it('rejects an entire mixed batch before any dispatch, preserving multiplier and total', () => {
    const { state, line: l } = setup();
    expect(l.multiplier).toBe(2);
    const before = lineTotal(state, l.id);
    expect(before).toBe(40000); // 2 qty × $100 × 2

    const validation = validateBudgetMultiplierEdits([
      { lineId: l.id, input: '3', description: l.description },
      { lineId: l.id, input: '1,5', description: l.description },
    ]);
    expect(validation.ok).toBe(false);
    if (isBudgetMultiplierBatchError(validation)) expect(validation.error).toContain('“1,5”');
    // The BudgetView commitEdits returns before BATCH_START/dispatch on !ok.
    expect(state.past).toHaveLength(0);
    expect(lineTotal(state, l.id)).toBe(before);
    expect(state.present.budget!.versions[0].lines[0].multiplier).toBe(2);
  });

  it('commits a valid X batch as one undo entry and updates the line total', () => {
    const { state, line: l } = setup();
    const validation = validateBudgetMultiplierEdits([
      { lineId: l.id, input: '1.5', description: l.description },
    ]);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const result = validation.results[0];
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const patch = commitBudgetLineMultiplier(l, result.multiplier);
    expect(patch).toEqual({ multiplier: 1.5 });
    const next = reducer(state, {
      type: 'BULK_UPDATE_BUDGET_LINES',
      payload: { updates: [{ id: l.id, updates: patch! }] },
    });
    expect(next.past).toHaveLength(1);
    expect(next.present.budget!.versions[0].lines[0].multiplier).toBe(1.5);
    expect(lineTotal(next, l.id)).toBe(30000); // 2 × $100 × 1.5
  });

  it('zero is a valid commit (line total zeroes intentionally), not a blank fallback', () => {
    const { state, line: l } = setup();
    const validation = validateBudgetMultiplierEdits([{ lineId: l.id, input: '0' }]);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const result = validation.results[0];
    if (!result.ok) return;
    const patch = commitBudgetLineMultiplier(l, result.multiplier);
    expect(patch).toEqual({ multiplier: 0 });
    const next = reducer(state, {
      type: 'BULK_UPDATE_BUDGET_LINES',
      payload: { updates: [{ id: l.id, updates: patch! }] },
    });
    expect(lineTotal(next, l.id)).toBe(0);
  });

  it('ignores X edits on formula-driven lines (computed X is never overwritten)', () => {
    const l = line({ multiplier: 2, multiplierFormula: '1 + 1' });
    expect(commitBudgetLineMultiplier(l, 3)).toBeNull();
  });
});
