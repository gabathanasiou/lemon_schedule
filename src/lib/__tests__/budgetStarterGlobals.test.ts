import { describe, expect, it } from 'vitest';
import type { BudgetGlobal, Project } from '../../types';
import { featureBudget } from '../budget/templates';
import { evaluateGlobals } from '../budget/formula';
import { globalSymbolValidationError } from '../budget/libraryInputs';
import {
  buildStarterGlobalAdditions,
  parseStarterGlobalValue,
  planStarterGlobals,
  STARTER_GLOBALS,
} from '../budget/starterGlobals';
import { makeBlankProject, reducer, type State } from '../../store/reducer';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stateOf(project: Project): State {
  return { past: [], present: project, future: [], _batchDepth: 0 };
}

describe('starter globals (Budget V1 package B)', () => {
  it('offers the eight documented producer assumptions with valid symbols', () => {
    expect(STARTER_GLOBALS.map(definition => definition.symbol)).toEqual([
      'CREW', 'DAILIES', 'CAST', 'EXTRAS', 'GUESTS',
      'MEALS_PER_DAY', 'PER_DIEM', 'OT_MULT',
    ]);
    expect(new Set(STARTER_GLOBALS.map(definition => definition.key)).size).toBe(8);
    for (const definition of STARTER_GLOBALS) {
      expect(definition.description.trim()).not.toBe('');
      expect(globalSymbolValidationError(definition.symbol), definition.symbol).toBeNull();
      expect(definition.defaultValue).toBe(0);
    }
  });

  it('previews existing symbols case-insensitively without mutating the budget', () => {
    const existing: BudgetGlobal[] = [
      { id: 'g1', symbol: '  crew  ', description: 'Hand-entered crew', value: 35 },
      { id: 'g2', symbol: 'MEALS_PER_DAY', formula: '2' },
    ];
    const snapshot = clone(existing);
    const plan = planStarterGlobals(existing);
    expect(plan).toHaveLength(8);
    expect(plan.find(item => item.definition.symbol === 'CREW')).toMatchObject({
      exists: true,
      existing: { id: 'g1' },
    });
    expect(plan.find(item => item.definition.symbol === 'MEALS_PER_DAY')).toMatchObject({
      exists: true,
      existing: { id: 'g2' },
    });
    expect(plan.filter(item => !item.exists).map(item => item.definition.symbol)).toEqual([
      'DAILIES', 'CAST', 'EXTRAS', 'GUESTS', 'PER_DIEM', 'OT_MULT',
    ]);
    expect(existing).toEqual(snapshot);
  });

  it('parses editable values strictly and accepts zero', () => {
    expect(parseStarterGlobalValue('35')).toEqual({ ok: true, value: 35 });
    expect(parseStarterGlobalValue('2.5')).toEqual({ ok: true, value: 2.5 });
    expect(parseStarterGlobalValue('')).toEqual({ ok: true, value: 0 });
    expect(parseStarterGlobalValue('-1').ok).toBe(false);
    expect(parseStarterGlobalValue('12abc').ok).toBe(false);
  });

  it('adds selected entries with edited values, skips existing symbols and never overwrites', () => {
    const existing: BudgetGlobal[] = [
      { id: 'g1', symbol: 'CREW', description: 'Do not replace', value: 99 },
    ];
    const before = clone(existing);
    let nextId = 0;
    const result = buildStarterGlobalAdditions(existing, [
      { key: 'crew', value: 35 },
      { key: 'dailies', value: 3 },
      { key: 'cast', value: 6 },
      { key: 'extras', value: 4 },
      { key: 'guests', value: 2 },
      { key: 'mealsPerDay', value: 2 },
      { key: 'perDiem', value: 15 },
      { key: 'otMult', value: 1.5 },
      { key: 'dailies', value: 100 }, // duplicate selection ignored, not overwritten
      { key: 'unknown', value: 1 },
    ], () => `starter-${++nextId}`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.skipped.map(item => item.symbol)).toEqual(['CREW', 'DAILIES']);
    expect(result.value.additions).toEqual([
      expect.objectContaining({ id: 'starter-1', symbol: 'DAILIES', value: 3 }),
      expect.objectContaining({ id: 'starter-2', symbol: 'CAST', value: 6 }),
      expect.objectContaining({ id: 'starter-3', symbol: 'EXTRAS', value: 4 }),
      expect.objectContaining({ id: 'starter-4', symbol: 'GUESTS', value: 2 }),
      expect.objectContaining({ id: 'starter-5', symbol: 'MEALS_PER_DAY', value: 2 }),
      expect.objectContaining({ id: 'starter-6', symbol: 'PER_DIEM', value: 15 }),
      expect.objectContaining({ id: 'starter-7', symbol: 'OT_MULT', value: 1.5 }),
    ]);
    expect(result.value.additions.every(entry => entry.system === undefined)).toBe(true);
    expect(result.value.additions.every(entry => entry.description && entry.description.length > 0)).toBe(true);
    expect(existing).toEqual(before);

    let invalidIds = 0;
    const invalid = buildStarterGlobalAdditions([], [
      { key: 'crew', value: 35 },
      { key: 'dailies', value: -1 },
    ], () => { invalidIds += 1; return `id-${invalidIds}`; });
    expect(invalid.ok).toBe(false);
    expect(invalidIds).toBe(0);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const resultBad = buildStarterGlobalAdditions([], [{ key: 'crew', value: bad }], () => 'nope');
      expect(resultBad.ok).toBe(false);
      if (resultBad.ok === false) expect(resultBad.error).toMatch(/finite number/i);
    }
    const empty = buildStarterGlobalAdditions(existing, [], () => 'nope');
    expect(empty).toEqual({ ok: true, value: { additions: [], skipped: [] } });
  });

  it('resolves every default zero assumption without errors or missing symbols', () => {
    const result = buildStarterGlobalAdditions([], STARTER_GLOBALS.map(definition => ({
      key: definition.key,
      value: definition.defaultValue,
    })), (() => { let n = 0; return () => `zero-${++n}`; })());
    expect(result.ok).toBe(true);
    if (result.ok === false) return;
    expect(result.value.additions).toHaveLength(8);
    const evaluated = evaluateGlobals(result.value.additions, {});
    expect(evaluated.errors).toEqual({});
    for (const definition of STARTER_GLOBALS) {
      expect(evaluated.values[definition.symbol], definition.symbol).toBe(0);
    }
  });

  it('supports the producer-assumption worked example through the canonical evaluator', () => {
    const result = buildStarterGlobalAdditions([], [
      { key: 'crew', value: 35 },
      { key: 'dailies', value: 3 },
      { key: 'cast', value: 6 },
      { key: 'extras', value: 4 },
      { key: 'guests', value: 2 },
      { key: 'mealsPerDay', value: 2 },
    ], (() => { let n = 0; return () => `g${++n}`; })());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const globals: BudgetGlobal[] = [
      ...result.value.additions,
      { id: 'people', symbol: 'PEOPLE', formula: 'CREW + DAILIES + CAST + EXTRAS + GUESTS' },
      { id: 'catering', symbol: 'CATERING_MEALS', formula: 'PEOPLE * SHOOT_DAYS * MEALS_PER_DAY' },
    ];
    const evaluated = evaluateGlobals(globals, { SHOOT_DAYS: 5 });
    expect(evaluated.errors).toEqual({});
    expect(evaluated.values.PEOPLE).toBe(50);
    expect(evaluated.values.CATERING_MEALS).toBe(500);
    expect(evaluated.values.OT_MULT).toBeUndefined();
  });

  it('adds all chosen starters in one Library write and one undo removes them', () => {
    const project = makeBlankProject('Starter Globals Undo');
    project.budget = featureBudget();
    const before = clone(project.budget?.globals || []);
    const result = buildStarterGlobalAdditions([], [
      { key: 'crew', value: 35 },
      { key: 'mealsPerDay', value: 2 },
    ], (() => { let n = 0; return () => `starter-${++n}`; })());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    let state = reducer(stateOf(project), {
      type: 'SET_BUDGET_LIBRARY',
      payload: { key: 'globals', value: result.value.additions },
    });
    expect(state.present.budget?.globals?.map(g => g.symbol)).toEqual(['CREW', 'MEALS_PER_DAY']);
    state = reducer(state, { type: 'UNDO' });
    expect(state.present.budget?.globals || []).toEqual(before);
  });
});
