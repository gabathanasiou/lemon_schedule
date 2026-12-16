import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import { activeBudgetVersion, cloneBudgetVersion, makeBudgetLine } from '../budget/model';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import {
  buildFormulaLineRefLabels, canonicalLineRefProperty, evaluateFormula, evaluateGlobals,
  findLineRefCycle, formulaDisplayExpression, formulaLineRefDetails, formulaLineRefs,
  formulaSerializeExpression, formulaSymbols, LINE_REF_PROPERTIES, LINK_QTY_SYMBOL,
  normalizeFormulaExpression, rateMajorToCents, renameFormulaSymbol,
  resolveLinePropertyGraph, resolveLineQtyGraph,
} from '../budget/formula';
import { exportBudgetJson, parseBudgetJson } from '../budget/export';
import { lineLinkQtyContext, computeScheduleQuantities } from '../budget/scheduleSync';
import {
  previewFormulaDraft, replaceFormulaWithNumber, validateFormulaDraft,
} from '../budget/formulaEntry';
import { buildFormulaBook } from '../budget/formulaBook';
import { formatMoney } from '../budget/format';

function makeProject(days = 8): Project {
  const p = makeBlankProject('Formula engine');
  p.calendarVersions[0].productionStart = '2026-08-10';
  p.budget = templateBudget('blank');
  p.budget.categories = [
    { id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 },
    { id: 'c2', number: '2000', name: 'BTL', group: 'btl', sort: 1 },
  ];
  p.budget.accounts = [
    { id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 },
    { id: 'a2', categoryId: 'c2', number: '2100', name: 'Camera', sort: 0 },
  ];
  const rows = p.versions[0].rows;
  for (let i = 1; i <= days; i++) {
    rows.push({ id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i, daybreakCallTime: '08:00' });
  }
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }, versionId?: string): BudgetLine {
  const version = versionId
    ? p.budget!.versions.find(v => v.id === versionId)!
    : activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ unit: 'unit-each', ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function stateOf(p: Project): Parameters<typeof reducer>[0] {
  return { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
}

function computedLine(project: Project, lineId: string, versionId?: string) {
  const model = computeBudget(project, versionId ? { versionId } : {})!;
  return { model, line: flatBudgetLines(model).find(item => item.line.id === lineId)! };
}

function lineById(p: Project, id: string): BudgetLine {
  return activeBudgetVersion(p.budget)!.lines.find(l => l.id === id)!;
}

describe('formula tokenizer, normalization and references', () => {
  it('normalizes tokens case-insensitively while preserving numbers, labels, ids and spacing', () => {
    expect(normalizeFormulaExpression('=max(shoot_days, 5)')).toBe('=MAX(SHOOT_DAYS, 5)');
    expect(normalizeFormulaExpression('round(prep_weeks * 1.5, 2) + 3.25')).toBe('ROUND(PREP_WEEKS * 1.5, 2) + 3.25');
    expect(normalizeFormulaExpression('@3f2a-ABC.qty + link_qty')).toBe('@3f2a-ABC.Qty + LINK_QTY');
    expect(normalizeFormulaExpression('@Director of Photography (2101).qty * 2')).toBe('@Director of Photography (2101).Qty * 2');
    expect(normalizeFormulaExpression('max(shoot_days, 5)')).toBe('MAX(SHOOT_DAYS, 5)');
  });

  it('renames exact symbol tokens only (never substrings, refs, functions or descriptions)', () => {
    expect(renameFormulaSymbol('DAYS + PREP_DAYS + days * DAYS', 'DAYS', 'X')).toBe('X + PREP_DAYS + X * X');
    expect(renameFormulaSymbol('@DAYS.Qty + MAX(DAYS, 1)', 'DAYS', 'X')).toBe('@DAYS.Qty + MAX(X, 1)');
    expect(renameFormulaSymbol('@Director (2101).Qty + days', 'DAYS', 'X')).toBe('@Director (2101).Qty + X');
    expect(renameFormulaSymbol('ROUND(days, 2)', 'DAYS', 'X')).toBe('ROUND(X, 2)');
    expect(renameFormulaSymbol('round(days, 2)', 'ROUND', 'X')).toBe('round(days, 2)');
  });

  it('extracts canonical line refs and excludes them from global symbols', () => {
    const expr = `@dp-1.Qty + max(@cam.qty, 2) + @dp-1.Qty + SHOOT_DAYS`;
    expect(formulaLineRefs(expr)).toEqual(['dp-1', 'cam']);
    expect(formulaSymbols(expr)).toEqual(['SHOOT_DAYS']);
    expect(formulaLineRefs('SHOOT_DAYS * 2')).toEqual([]);
  });

  it('renders display labels and serializes back to canonical refs without silent rebinding', () => {
    const labels = buildFormulaLineRefLabels([
      { id: 'dp-1', description: 'Director of Photography', accountNumber: '2101', accountName: 'Camera' },
      { id: 'cam-2', description: 'Camera Operator', accountNumber: '2102', accountName: 'Camera' },
    ]);
    expect(labels['dp-1']).toBe('Director of Photography');
    const dpId = '3f2a-4b5c';
    const camId = '9a8b-7c6d';
    const canonical = `@${dpId}.Qty + 2 * @${camId}.Qty`;
    const display = formulaDisplayExpression(canonical, {
      [dpId]: 'Director of Photography',
      [camId]: 'Camera Operator',
    });
    expect(display.display).toBe('@Director of Photography.Qty + 2 * @Camera Operator.Qty');
    expect(display.bindings['@Director of Photography.Qty']).toBe(dpId);
    expect(display.bindings['@Camera Operator.Qty']).toBe(camId);
    expect(display.refs.map(r => r.lineId)).toEqual([dpId, camId]);
    const serialized = formulaSerializeExpression(display.display, display.bindings);
    expect(serialized).toEqual({ ok: true, expression: canonical });

    // Duplicate descriptions are disambiguated with account context.
    const dup = buildFormulaLineRefLabels([
      { id: 'a', description: 'Camera', accountNumber: '2101' },
      { id: 'b', description: 'Camera', accountNumber: '2102' },
    ]);
    expect(dup).toEqual({ a: 'Camera (2101)', b: 'Camera (2102)' });
    const dupDisplay = formulaDisplayExpression(`@a.Qty + @b.Qty`, dup);
    expect(dupDisplay.bindings).toEqual({ '@Camera (2101).Qty': 'a', '@Camera (2102).Qty': 'b' });

    // Duplicate labels supplied for different ids still produce unambiguous tokens.
    const clash = formulaDisplayExpression(`@id1.Qty + @id2.Qty`, { id1: 'DP', id2: 'DP' });
    expect(clash.bindings['@DP.Qty']).toBe('id1');
    expect(clash.bindings['@DP (2).Qty']).toBe('id2');
    expect(formulaSerializeExpression(clash.display, clash.bindings)).toEqual({ ok: true, expression: '@id1.Qty + @id2.Qty' });

    // Missing label falls back to the id and still round-trips.
    const fallback = formulaDisplayExpression('@missing.Qty * 3');
    expect(fallback.display).toBe('@missing.Qty * 3');
    expect(formulaSerializeExpression(fallback.display, fallback.bindings)).toEqual({ ok: true, expression: '@missing.Qty * 3' });

    // Edited/unknown ref text is an error — never silently rebound.
    const edited = formulaSerializeExpression('@Director of Photograpy.Qty + 2 * @Camera Operator.Qty', display.bindings);
    expect(edited.ok).toBe(false);
    expect((edited as { error?: string }).error).toMatch(/Unknown or edited line reference/i);
    expect(formulaSerializeExpression('@DP.qty', display.bindings).ok).toBe(false);
    expect(formulaSerializeExpression('@unknown.Qty', display.bindings).ok).toBe(false);
  });

  it('evaluates case-insensitively and propagates global dependency errors instead of feeding 0', () => {
    const { values, errors } = evaluateGlobals([
      { id: 'a', symbol: 'KNOWN', value: 4 },
      { id: 'b', symbol: 'BROKEN', formula: 'NOPE + 1' },
      { id: 'c', symbol: 'DOWNSTREAM', formula: 'BROKEN * 2' },
      { id: 'd', symbol: 'LOOP_A', formula: 'LOOP_B + 1' },
      { id: 'e', symbol: 'LOOP_B', formula: 'LOOP_A + 1' },
      { id: 'f', symbol: 'AFTER_LOOP', formula: 'LOOP_A + 1' },
      { id: 'g', symbol: 'UPPER', formula: 'max(known, shoot_days) + 1' },
    ], { SHOOT_DAYS: 10 });
    expect(values.KNOWN).toBe(4);
    expect(values.UPPER).toBe(11);
    expect(errors.BROKEN).toBe('#REF!');
    expect(errors.DOWNSTREAM).toBe('#REF!');
    expect(errors.LOOP_A).toBe('#CYCLE!');
    expect(errors.LOOP_B).toBe('#CYCLE!');
    expect(errors.AFTER_LOOP).toBe('#CYCLE!');
    expect(values).not.toHaveProperty('BROKEN');
    expect(values).not.toHaveProperty('DOWNSTREAM');
    expect(values).not.toHaveProperty('LOOP_A');
    expect(values).not.toHaveProperty('AFTER_LOOP');
    expect(evaluateFormula('MAX(shoot_days, 5)', { SHOOT_DAYS: 3 }).value).toBe(5);
    expect(evaluateFormula('lower_symbol', {}, { globalErrors: { LOWER_SYMBOL: '#CYCLE!' } }).error).toBe('#CYCLE!');
    // LINK_QTY is never a project global symbol.
    expect(evaluateFormula(`${LINK_QTY_SYMBOL} + 1`).error).toBe('#REF!');
  });

  it('converts rate major units to cents with half-up rounding and rejects unsafe values', () => {
    expect(rateMajorToCents(500)).toEqual({ ok: true, cents: 50000 });
    expect(rateMajorToCents(500 / 3)).toEqual({ ok: true, cents: 16667 });
    expect(rateMajorToCents(-1.25)).toEqual({ ok: true, cents: -125 });
    expect(rateMajorToCents(0)).toEqual({ ok: true, cents: 0 });
    expect(rateMajorToCents(Number.NaN)).toEqual({ ok: false, error: '#VALUE!' });
    expect(rateMajorToCents(Number.POSITIVE_INFINITY)).toEqual({ ok: false, error: '#VALUE!' });
    expect(rateMajorToCents(1e20).ok).toBe(false);
  });

  it('detects line-ref cycles reachable from an edited formula', () => {
    const lines = [
      { id: 'a', qtyFormula: '@b.Qty' },
      { id: 'b', qtyFormula: '@c.Qty' },
      { id: 'c', qtyFormula: '@a.Qty' },
      { id: 'd', qtyFormula: '@a.Qty' },
    ];
    expect(findLineRefCycle(lines, 'b', '@c.Qty')).toEqual(['b', 'c', 'a', 'b']);
    expect(findLineRefCycle(lines, 'd', '')).toBeNull();
    expect(findLineRefCycle([{ id: 'a', qtyFormula: '' }, { id: 'b', qtyFormula: '' }], 'a', '@a.Qty')).toEqual(['a', 'a']);
  });
});

describe('LINK_QTY line context and lifecycle', () => {
  function linkedProject(days = 8) {
    const p = makeProject(days);
    const line = addLine(p, {
      accountId: 'a1', description: 'Camera days', qty: 1, rateCents: 10000,
      source: { kind: 'shootDays' }, qtyFormula: 'LINK_QTY + 2',
    });
    return { p, line };
  }

  function addDay(p: Project, id: string): Parameters<typeof reducer>[0] {
    const state = stateOf(p);
    const version = state.present.versions[0];
    const maxOrder = Math.max(0, ...version.rows.map(r => Number(r.order) || 0));
    return reducer(state, {
      type: 'UPDATE_VERSION',
      payload: {
        id: state.present.activeVersionId,
        rows: [...version.rows, { id, type: 'DAYBREAK', containerId: 1, order: maxOrder + 1, daybreakCallTime: '08:00' }],
      },
    });
  }

  it('offers LINK_QTY only for a valid source and distinguishes a valid zero from a broken source', () => {
    const p = makeProject(8);
    p.castMembers = [{ id: '1', name: 'MARY' }];
    const quantities = computeScheduleQuantities(p);
    const unreferencedCast = { source: { kind: 'cast' as const, castId: '1' } };
    expect(lineLinkQtyContext(p, unreferencedCast, quantities)).toMatchObject({ offer: true, qty: 0 });
    const healthy = addLine(p, { accountId: 'a1', description: 'Cast days', qty: 1, rateCents: 100, source: { kind: 'shootDays' } });
    expect(lineLinkQtyContext(p, healthy, quantities)).toMatchObject({ offer: true, qty: 8 });
    const broken = addLine(p, { accountId: 'a1', description: 'Broken cast', qty: 1, rateCents: 100, source: { kind: 'cast', castId: 'missing' }, qtyFormula: 'LINK_QTY' });
    expect(lineLinkQtyContext(p, broken, quantities)).toEqual({ offer: false, error: '#REF!' });
    const noSource = addLine(p, { accountId: 'a1', description: 'Manual', qty: 1, rateCents: 100, qtyFormula: 'LINK_QTY' });
    expect(lineLinkQtyContext(p, noSource, quantities)).toEqual({ offer: false, error: '#REF!' });

    const model = computeBudget(p)!;
    expect(model.formulaErrorCount).toBe(2);
    expect(model.totalsIncomplete).toBe(true);
    const brokenComputed = flatBudgetLines(model).find(item => item.line.id === broken.id)!;
    expect(brokenComputed.errors).toContain('Qty #REF!');
    expect(brokenComputed.qty).toBe(0);
    const manualComputed = flatBudgetLines(model).find(item => item.line.id === noSource.id)!;
    expect(manualComputed.errors).toContain('Qty #REF!');
    // Valid zero source with LINK_QTY directly charges 0 with no error.
    const zeroLine = addLine(p, { accountId: 'a1', description: 'Zero cast', qty: 1, rateCents: 100, source: { kind: 'cast', castId: '1' }, qtyFormula: 'LINK_QTY' });
    const zeroComputed = computedLine(p, zeroLine.id).line;
    expect(zeroComputed.qty).toBe(0);
    expect(zeroComputed.errors).toEqual([]);
  });

  it('follows the live schedule before pin/formula and keeps formula precedence over a dormant pin', () => {
    const { p, line } = linkedProject(8);
    let state = stateOf(p);
    expect(computedLine(state.present, line.id).line.qty).toBe(10);
    // Add a production day: LINK_QTY 9 → 11, no sync step.
    state = addDay(state.present, 'db-extra');
    expect(computedLine(state.present, line.id).line.qty).toBe(11);
    // A pin stays dormant while the formula wins, and LINK_QTY ignores the pin.
    state = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: line.id, updates: { qtyOverride: 3 } } });
    expect(computedLine(state.present, line.id).line.qty).toBe(11);
    // Clearing the formula reveals the prior pin.
    state = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: line.id, updates: { qtyFormula: undefined } } });
    expect(computedLine(state.present, line.id).line.qty).toBe(3);
    // Undo steps back through each change.
    state = reducer(state, { type: 'UNDO' });
    expect(lineById(state.present, line.id).qtyFormula).toBe('LINK_QTY + 2');
  });

  it('handles unlink/relink, versions and locked versions with undo', () => {
    const { p, line } = linkedProject(8);
    let state = stateOf(p);
    const versionId = p.budget!.activeVersionId;
    // Unlink breaks the source → LINK_QTY #REF! and totals incomplete.
    const unlinkAction = { type: 'UNLINK_BUDGET_LINE' as const, payload: { lineId: line.id } };
    const normalizedUnlink = reducer(state, unlinkAction);
    expect(lineById(normalizedUnlink.present, line.id).source).toBeUndefined();
    expect(computedLine(normalizedUnlink.present, line.id).line.errors).toContain('Qty #REF!');
    expect(computedLine(normalizedUnlink.present, line.id).line.qty).toBe(0);
    expect(computedLine(normalizedUnlink.present, line.id).model.totalsIncomplete).toBe(true);
    // Relink restores the live source; formula remains.
    const relinked = reducer(normalizedUnlink, { type: 'LINK_BUDGET_LINE', payload: { lineId: line.id, source: { kind: 'shootDays' } } });
    expect(computedLine(relinked.present, line.id).line.qty).toBe(10);
    expect(computedLine(relinked.present, line.id).line.errors).toEqual([]);
    // Undo relink then undo unlink restores source/qty.
    const back = reducer(reducer(relinked, { type: 'UNDO' }), { type: 'UNDO' });
    expect(lineById(back.present, line.id).source).toEqual({ kind: 'shootDays' });
    expect(computedLine(back.present, line.id).line.qty).toBe(10);

    // Lock pins linked qty but formulas still recalculate; locked edits are refused.
    state = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: versionId } });
    expect(lineById(state.present, line.id).qtyOverride).toBe(8);
    expect(computedLine(state.present, line.id).line.qty).toBe(10);
    const lockedEdit = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: line.id, updates: { qtyFormula: 'SHOOT_DAYS' } } });
    expect(lockedEdit).toBe(state);
    state = addDay(state.present, 'db-locked');
    expect(computedLine(state.present, line.id).line.qty).toBe(11); // formula recalculates on live LINK_QTY
    state = reducer(state, { type: 'UNLOCK_BUDGET_VERSION', payload: versionId });
    expect(lineById(state.present, line.id).qtyOverride).toBe(8); // unlock keeps the pin
    state = reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: line.id, updates: { qtyFormula: undefined } } });
    expect(computedLine(state.present, line.id).line.qty).toBe(8);

    // Version clone resolves its own lines independently (copy-on-write).
    const cloneProject = makeProject(8);
    const target = addLine(cloneProject, { accountId: 'a1', description: 'DP', qty: 5, rateCents: 100 });
    const follower = addLine(cloneProject, { accountId: 'a2', description: 'Camera', qty: 1, rateCents: 100, qtyFormula: `@${target.id}.Qty + 2` });
    const originalVersionId = cloneProject.budget!.activeVersionId;
    const { version, budgetPatch } = cloneBudgetVersion(cloneProject.budget!, 'Copy', originalVersionId, 'copy-v');
    cloneProject.budget = { ...cloneProject.budget!, ...budgetPatch, versions: cloneProject.budget!.versions.concat(version) };
    // Edit copy's target qty; original stays 5 while copy charges 10.
    const copyVersion = cloneProject.budget.versions.find(v => v.id === 'copy-v')!;
    copyVersion.lines = copyVersion.lines.map(l => (l.id === target.id ? { ...l, qty: 10 } : l));
    expect(computedLine(cloneProject, follower.id, originalVersionId).line.qty).toBe(7);
    expect(computedLine(cloneProject, follower.id, 'copy-v').line.qty).toBe(12);
  });
});

describe('line-reference qty engine in computeBudget', () => {
  function chainProject(days = 18) {
    const p = makeProject(days);
    const dp = addLine(p, {
      accountId: 'a1', description: 'Director of Photography', qty: 1, rateCents: 50000,
      source: { kind: 'shootDays' },
    });
    const camera = addLine(p, {
      accountId: 'a2', description: 'Camera Hire', qty: 1, rateCents: 20000,
      qtyFormula: `@${dp.id}.Qty + 2`,
    });
    const grip = addLine(p, {
      accountId: 'a2', description: 'Grip', qty: 1, rateCents: 10000,
      qtyFormula: `@${camera.id}.Qty * 2`,
    });
    return { p, dp, camera, grip };
  }

  it('resolves multi-line chains to the charged effective qty (live/pin/formula)', () => {
    const { p, dp, camera, grip } = chainProject(18);
    let model = computeBudget(p)!;
    let lines = flatBudgetLines(model);
    expect(lines.find(l => l.line.id === dp.id)!.qty).toBe(18);
    expect(lines.find(l => l.line.id === camera.id)!.qty).toBe(20);
    expect(lines.find(l => l.line.id === grip.id)!.qty).toBe(40);
    expect(model.totalsIncomplete).toBe(false);
    expect(model.formulaErrorCount).toBe(0);

    // Pin DP at 20 → Camera 22 → Grip 44; unpin returns to 20/40.
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === dp.id ? { ...l, qtyOverride: 20 } : l);
    model = computeBudget(p)!;
    expect(computedLine(p, camera.id).line.qty).toBe(22);
    expect(computedLine(p, grip.id).line.qty).toBe(44);
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === dp.id ? { ...l, qtyOverride: undefined } : l);
    // DP becomes formula-derived → Camera 21, Grip 42.
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === dp.id ? { ...l, qtyFormula: 'SHOOT_DAYS + 1' } : l);
    expect(computedLine(p, camera.id).line.qty).toBe(21);
    expect(computedLine(p, grip.id).line.qty).toBe(42);
  });

  it('propagates missing targets, cycles and dependency errors instead of a valid 0', () => {
    const { p, dp, camera, grip } = chainProject(18);
    // Delete DP → Camera #REF!, downstream Grip also #REF!.
    const state = stateOf(p);
    let next = reducer(state, { type: 'DELETE_BUDGET_LINE', payload: dp.id });
    let model = computeBudget(next.present)!;
    expect(model.totalsIncomplete).toBe(true);
    expect(model.formulaErrorCount).toBe(2);
    expect(model.formulaErrorLineIds.sort()).toEqual([camera.id, grip.id].sort());
    expect(computedLine(next.present, camera.id).line.errors).toContain('Qty #REF!');
    expect(computedLine(next.present, camera.id).line.qty).toBe(0);
    expect(computedLine(next.present, grip.id).line.errors).toContain('Qty #REF!');
    expect(computedLine(next.present, grip.id).line.qty).toBe(0);
    // Undo restores the full chain.
    const restored = reducer(next, { type: 'UNDO' });
    expect(computeBudget(restored.present)!.totalsIncomplete).toBe(false);
    expect(computedLine(restored.present, camera.id).line.qty).toBe(20);

    // Indirect cycle: Camera references Grip while Grip references Camera.
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === camera.id ? { ...l, qtyFormula: `@${grip.id}.Qty + 1` } : l);
    model = computeBudget(p)!;
    expect(model.totalsIncomplete).toBe(true);
    expect(computedLine(p, camera.id).line.errors).toContain('Qty #CYCLE!');
    expect(computedLine(p, grip.id).line.errors).toContain('Qty #CYCLE!');
    expect(computedLine(p, camera.id).line.qty).toBe(0);
    expect(computedLine(p, grip.id).line.qty).toBe(0);

    // Division-by-zero and negative-qty target errors propagate downstream.
    const p2 = makeProject(8);
    const target = addLine(p2, { accountId: 'a1', description: 'Target', qty: 1, rateCents: 100, qtyFormula: '1 / 0' });
    const dep = addLine(p2, { accountId: 'a1', description: 'Dep', qty: 1, rateCents: 100, qtyFormula: `@${target.id}.Qty + 1` });
    expect(computedLine(p2, target.id).line.errors).toContain('Qty #DIV/0!');
    expect(computedLine(p2, dep.id).line.errors).toContain('Qty #DIV/0!');
    expect(computedLine(p2, dep.id).line.qty).toBe(0);

    activeBudgetVersion(p2.budget)!.lines = activeBudgetVersion(p2.budget)!.lines.map(l =>
      l.id === target.id ? { ...l, qtyFormula: '-5' } : l);
    const p2Model = computeBudget(p2)!;
    expect(computedLine(p2, target.id).line.qty).toBe(0);
    expect(computedLine(p2, target.id).line.errors.some(e => /quantity of 0 or more/i.test(e))).toBe(true);
    expect(computedLine(p2, dep.id).line.errors).toContain('Qty #VALUE!');
    expect(p2Model.totalsIncomplete).toBe(true);
  });

  it('resolves refs before filtering/sorting, keeps targets on duplicate lines, survives rename/move and export roundtrip', () => {
    const { p, dp, camera, grip } = chainProject(18);
    // Filter to only the child category; target DP is filtered out but refs still resolve.
    const filtered = computeBudget(p, { filter: { categories: ['c2'] } })!;
    expect(flatBudgetLines(filtered).map(l => l.line.id)).toEqual([camera.id, grip.id]);
    expect(flatBudgetLines(filtered).find(l => l.line.id === camera.id)!.qty).toBe(20);
    expect(flatBudgetLines(filtered).find(l => l.line.id === grip.id)!.qty).toBe(40);
    expect(filtered.totalsIncomplete).toBe(false);

    // Duplicate line keeps the existing source target.
    const copy = addLine(p, {
      accountId: 'a2', description: 'Camera Hire (copy)', qty: 1, rateCents: 20000,
      qtyFormula: `@${dp.id}.Qty + 2`,
    });
    expect(computedLine(p, copy.id).line.qty).toBe(20);

    // Rename / move the target line: references stay bound by id.
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === dp.id ? { ...l, description: 'DP renamed', accountId: 'a2' } : l);
    expect(computedLine(p, camera.id).line.qty).toBe(20);

    // Export/reimport round-trip preserves the canonical expression and result.
    const json = exportBudgetJson(p);
    const imported = parseBudgetJson(json);
    expect(imported).not.toBeNull();
    const reimportedProject: Project = { ...p, budget: imported! };
    expect(computedLine(reimportedProject, camera.id).line.qty).toBe(20);
    const importedLine = activeBudgetVersion(imported!)!.lines.find(l => l.id === camera.id)!;
    expect(importedLine.qtyFormula).toBe(`@${dp.id}.Qty + 2`);
  });

  it('propagates failed globals into line formulas and flags totals incomplete', () => {
    const p = makeProject(8);
    p.budget!.globals = [
      { id: 'g1', symbol: 'BASE', formula: 'NOPE + 1' },
      { id: 'g2', symbol: 'RENTAL', formula: 'BASE * 2' },
    ];
    const line = addLine(p, { accountId: 'a1', description: 'Formula line', qty: 1, rateCents: 100, qtyFormula: 'RENTAL + 1' });
    const model = computeBudget(p)!;
    expect(model.globalErrors).toMatchObject({ BASE: '#REF!', RENTAL: '#REF!' });
    expect(model.globals).not.toHaveProperty('RENTAL');
    expect(model.totalsIncomplete).toBe(true);
    expect(computedLine(p, line.id).line.errors).toContain('Qty #REF!');
    expect(computedLine(p, line.id).line.qty).toBe(0);
    // A legacy project row with a system symbol never shadows the measured system value.
    p.budget!.globals = [{ id: 'legacy', symbol: 'SHOOT_DAYS', value: 99 }];
    const systemModel = computeBudget(p)!;
    expect(systemModel.globals.SHOOT_DAYS).toBe(8);
  });

  it('propagates #REF! from a linked target with a broken source, while pinned/healthy targets still work', () => {
    const p = makeProject(8);
    p.castMembers = [{ id: '1', name: 'MARY' }];
    const target = addLine(p, {
      accountId: 'a1', description: 'DP cast', qty: 1, rateCents: 100,
      source: { kind: 'cast', castId: '1' },
    });
    const follower = addLine(p, {
      accountId: 'a2', description: 'Camera', qty: 1, rateCents: 100,
      qtyFormula: `@${target.id}.Qty + 2`,
    });
    // Healthy linked source with a valid zero charges 0 → follower 2, no errors.
    let model = computeBudget(p)!;
    expect(computedLine(p, target.id).line.qty).toBe(0);
    expect(computedLine(p, follower.id).line.qty).toBe(2);
    expect(model.totalsIncomplete).toBe(false);

    // Delete the cast member → target source is broken; follower propagates #REF!.
    p.castMembers = [];
    model = computeBudget(p)!;
    const targetComputed = computedLine(p, target.id).line;
    expect(targetComputed.qty).toBe(0);
    expect(targetComputed.errors.some(e => /cast member no longer exists/i.test(e))).toBe(true);
    const followerComputed = computedLine(p, follower.id).line;
    expect(followerComputed.qty).toBe(0);
    expect(followerComputed.errors).toContain('Qty #REF!');
    expect(model.totalsIncomplete).toBe(true);
    expect(model.formulaErrorCount).toBe(1);
    expect(model.formulaErrorLineIds).toEqual([follower.id]);

    // Pinning the broken target uses the pin (pin wins over source health) → follower 7.
    activeBudgetVersion(p.budget)!.lines = activeBudgetVersion(p.budget)!.lines.map(l =>
      l.id === target.id ? { ...l, qtyOverride: 5 } : l);
    model = computeBudget(p)!;
    expect(computedLine(p, target.id).line.qty).toBe(5);
    expect(computedLine(p, follower.id).line.qty).toBe(7);
    expect(computedLine(p, follower.id).line.errors).toEqual([]);
    expect(model.totalsIncomplete).toBe(false);
  });

  it('flags totals incomplete when overflow comes from a formula-derived field, not manual overflow', () => {
    const p = makeProject(8);
    const formulaLine = addLine(p, {
      accountId: 'a1', description: 'Huge formula', qty: 1, rateCents: 10000,
      qtyFormula: '999999999999999 * 100',
    });
    const model = computeBudget(p)!;
    const computed = computedLine(p, formulaLine.id).line;
    expect(computed.localBaseCents).toBe(0);
    expect(computed.errors).toContain('Line total is too large — check Qty, Rate and X.');
    expect(model.totalsIncomplete).toBe(true);
    expect(model.formulaErrorCount).toBe(1);
    expect(model.formulaErrorLineIds).toEqual([formulaLine.id]);

    const manualProject = makeProject(8);
    const manualLine = addLine(manualProject, {
      accountId: 'a1', description: 'Huge manual', qty: 999999999999999, rateCents: 100000,
    });
    const manualModel = computeBudget(manualProject)!;
    const manualComputed = computedLine(manualProject, manualLine.id).line;
    expect(manualComputed.localBaseCents).toBe(0);
    expect(manualComputed.errors).toContain('Line total is too large — check Qty, Rate and X.');
    expect(manualModel.totalsIncomplete).toBe(false);
    expect(manualModel.formulaErrorCount).toBe(0);
  });

  it('does not let a legacy project global LINK_QTY shadow line context or duplicate the book entry', () => {
    const p = makeProject(8);
    p.budget!.globals = [{ id: 'legacy', symbol: 'link_qty', value: 9 }];
    const line = addLine(p, {
      accountId: 'a1', description: 'Camera', qty: 1, rateCents: 1000,
      source: { kind: 'shootDays' }, qtyFormula: 'LINK_QTY + 2',
    });
    const model = computeBudget(p)!;
    expect(model.globals).not.toHaveProperty('LINK_QTY');
    expect(model.globalErrors).toEqual({});
    expect(computedLine(p, line.id).line.qty).toBe(10);
    expect(model.totalsIncomplete).toBe(false);
    const evaluated = evaluateGlobals(p.budget!.globals!, { SHOOT_DAYS: 8 });
    expect(evaluated.values).not.toHaveProperty('LINK_QTY');
    expect(evaluated.errors).toEqual({});

    const entries = buildFormulaBook({
      globals: model.budget.globals,
      values: model.globals,
      errors: model.globalErrors,
      linkQty: lineLinkQtyContext(p, line, model.quantities),
    });
    const linkEntries = entries.filter(entry => entry.key === 'LINK_QTY');
    expect(linkEntries).toHaveLength(1);
    expect(linkEntries[0]).toMatchObject({ kind: 'context', value: 8, label: 'LINK_QTY' });
    // Without a live source context, the legacy row is not advertised as Project.
    const noContext = buildFormulaBook({
      globals: model.budget.globals,
      values: model.globals,
      errors: model.globalErrors,
      linkQty: { offer: false, error: '#REF!' },
    });
    expect(noContext.some(entry => entry.key === 'LINK_QTY')).toBe(false);
  });

  it('rate preview/calc parity for negative, overflow and override cases', () => {
    const p = makeProject(8);
    p.budget!.settings = { ...p.budget!.settings, currency: 'GBP', currencySymbol: '£', decimals: 2 };
    p.budget!.currencies = p.budget!.currencies.map(c => (c.code === 'GBP' ? { ...c, rateToBase: 1 } : c));
    const negative = addLine(p, {
      accountId: 'a1', description: 'Negative rate', qty: 2, rateCents: 0, rateFormula: '-500 / 3',
    });
    const overflowLine = addLine(p, {
      accountId: 'a2', description: 'Overflow rate', qty: 1, rateCents: 0, rateFormula: '99999999999999999999',
    });
    const overrideLine = addLine(p, {
      accountId: 'a1', description: 'Override plus formula', qty: 1, rateCents: 0,
      rateFormula: '500 / 3', rateOverride: 12000,
    });
    const model = computeBudget(p)!;
    const previewCtx = (line: BudgetLine, currencySymbol: string) => ({
      globals: model.globals,
      globalErrors: model.globalErrors,
      settings: model.settings,
      currencySymbol,
      project: p,
      line,
      lines: model.version.lines,
      quantities: model.quantities,
    });
    const negComputed = computedLine(p, negative.id).line;
    expect(negComputed.rateCents).toBe(-16667);
    expect(negComputed.errors).toEqual([]);
    const negPreview = previewFormulaDraft('rate', '-500 / 3', previewCtx(negComputed.line, negComputed.currencySymbol));
    expect(negPreview?.result).toBe(formatMoney(negComputed.rateCents, {
      ...model.settings, decimals: 2, currencySymbol: negComputed.currencySymbol,
    }));
    expect(negPreview?.result).toContain('166.67');

    const overflowComputed = computedLine(p, overflowLine.id).line;
    expect(overflowComputed.rateCents).toBe(0);
    expect(overflowComputed.errors).toContain('Rate #VALUE!');
    const overflowPreview = previewFormulaDraft('rate', '99999999999999999999', previewCtx(overflowComputed.line, overflowComputed.currencySymbol));
    expect(overflowPreview).toEqual({ result: '#VALUE!', error: '#VALUE!' });
    expect(model.totalsIncomplete).toBe(true);

    // A rate override is protected, but a stored formula still wins over it in
    // both calc and preview (no double conversion, no override bypass).
    const overrideComputed = computedLine(p, overrideLine.id).line;
    expect(overrideComputed.rateCents).toBe(16667);
    const overridePreview = previewFormulaDraft('rate', '500 / 3', previewCtx(overrideComputed.line, overrideComputed.currencySymbol));
    expect(overridePreview?.result).toBe(formatMoney(overrideComputed.rateCents, {
      ...model.settings, decimals: 2, currencySymbol: overrideComputed.currencySymbol,
    }));
    expect(overridePreview?.result).toContain('166.67');
    expect(replaceFormulaWithNumber(overrideLine, 'rate', 30000)).toBeNull();
  });

  it('keeps advertised system globals numeric 0 when dates are unset (calc + preview parity)', () => {
    const p = makeProject(8);
    // makeProject sets productionStart; clear all calendar boundaries for the unset case.
    delete p.calendarVersions[0].prepStart;
    delete p.calendarVersions[0].productionStart;
    delete p.calendarVersions[0].postEnd;
    const line = addLine(p, {
      accountId: 'a1', description: 'Prep formula', qty: 1, rateCents: 100,
      qtyFormula: 'PREP_DAYS + 1', rateFormula: 'TOTAL_WEEKS + 2',
    });
    const model = computeBudget(p)!;
    expect(model.globals.PREP_DAYS).toBe(0);
    expect(model.globals.PREP_WEEKS).toBe(0);
    expect(model.globals.POST_WEEKS).toBe(0);
    expect(typeof model.globals.TOTAL_WEEKS).toBe('number');
    expect(computedLine(p, line.id).line.qty).toBe(1);
    expect(computedLine(p, line.id).line.errors).toEqual([]);
    expect(model.totalsIncomplete).toBe(false);
    const previewCtx = {
      globals: model.globals,
      globalErrors: model.globalErrors,
      settings: model.settings,
      currencySymbol: computedLine(p, line.id).line.currencySymbol,
      project: p,
      line,
      lines: model.version.lines,
      quantities: model.quantities,
    };
    expect(previewFormulaDraft('qty', '=PREP_DAYS + 1', previewCtx)?.result).toBe('1');
    expect(previewFormulaDraft('rate', '=TOTAL_WEEKS + 2', previewCtx)?.result)
      .toBe(formatMoney(computedLine(p, line.id).line.rateCents, {
        ...model.settings, decimals: 2, currencySymbol: computedLine(p, line.id).line.currencySymbol,
      }));
    // evaluateGlobals with a partial/unset system map still resolves advertised
    // system globals to 0 (never #REF!); hidden WRAP stays #REF!.
    expect(evaluateGlobals([{ id: 'g', symbol: 'ONE_MORE', formula: 'PREP_DAYS + 1' }], {}).values.ONE_MORE).toBe(1);
    expect(evaluateGlobals([], {}).values.PREP_WEEKS).toBe(0);
    expect(evaluateGlobals([{ id: 'w', symbol: 'WRAP', formula: 'WRAP_DAYS + 1' }], {}).errors.WRAP).toBe('#REF!');

    // With dates set, calc and preview both use the measured prep value.
    p.calendarVersions[0].prepStart = '2026-08-03';
    p.calendarVersions[0].productionStart = '2026-08-10';
    p.calendarVersions[0].postEnd = '2026-08-24';
    const datedModel = computeBudget(p)!;
    expect(datedModel.globals.PREP_DAYS).toBe(7);
    expect(datedModel.globals.PREP_WEEKS).toBe(1.4);
    // 8 production days 08-10..08-17 → last day 08-17 to postEnd 08-24 = 7 / 5.
    expect(datedModel.globals.POST_WEEKS).toBe(1.4);
    expect(datedModel.globals.TOTAL_WEEKS).toBe(3);
    expect(computedLine(p, line.id).line.qty).toBe(8);
    const datedCtx = { ...previewCtx, globals: datedModel.globals, globalErrors: datedModel.globalErrors, quantities: datedModel.quantities };
    expect(previewFormulaDraft('qty', '=PREP_DAYS + 1', datedCtx)?.result).toBe('8');
  });

  it('preview matches stored calculation for rate conversions and line refs', () => {
    const p = makeProject(8);
    p.budget!.settings = { ...p.budget!.settings, currency: 'GBP', currencySymbol: '£' };
    p.budget!.currencies = p.budget!.currencies.map(c => (c.code === 'GBP' ? { ...c, rateToBase: 1 } : c));
    const dp = addLine(p, { accountId: 'a1', description: 'Director of Photography', qty: 20, rateCents: 1000 });
    const camera = addLine(p, {
      accountId: 'a2', description: 'Camera', qty: 1, rateCents: 0, currency: 'GBP',
      qtyFormula: `@${dp.id}.Qty + 2`, rateFormula: '500 / 3',
    });
    const computed = computedLine(p, camera.id).line;
    expect(computed.qty).toBe(22);
    expect(computed.rateCents).toBe(16667);
    expect(computed.totalCents).toBe(22 * 16667);
    const model = computeBudget(p)!;
    const preview = previewFormulaDraft('rate', '=500/3', {
      globals: model.globals,
      settings: model.settings,
      currencySymbol: computed.currencySymbol,
      project: p,
      line: computed.line,
      lines: model.version.lines,
      quantities: model.quantities,
    });
    expect(preview?.result).toBe('£166.67');
    const refPreview = previewFormulaDraft('qty', `=@${dp.id}.Qty + 2`, {
      globals: model.globals,
      settings: model.settings,
      project: p,
      line: computed.line,
      lines: model.version.lines,
      quantities: model.quantities,
      lineRefLabels: { [dp.id]: 'Director of Photography' },
    });
    expect(refPreview?.result).toBe('22');
    expect(refPreview?.detail).toContain('Director of Photography: 20');
  });

  it('parses/normalizes all four line-ref properties (case-insensitive) and resolves id+property', () => {
    expect(LINE_REF_PROPERTIES).toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    expect(canonicalLineRefProperty('rate')).toBe('Rate');
    expect(canonicalLineRefProperty('MULT')).toBe('Mult');
    expect(canonicalLineRefProperty('total')).toBe('Total');
    expect(canonicalLineRefProperty('foo')).toBeNull();
    const expr = '@id-1.qty + @id-1.RATE + @id-2.mult + @id-2.Total + @id-1.rate';
    expect(formulaLineRefDetails(expr)).toEqual([
      { lineId: 'id-1', property: 'Qty', rawProperty: 'qty' },
      { lineId: 'id-1', property: 'Rate', rawProperty: 'RATE' },
      { lineId: 'id-2', property: 'Mult', rawProperty: 'mult' },
      { lineId: 'id-2', property: 'Total', rawProperty: 'Total' },
    ]);
    expect(formulaLineRefs(expr)).toEqual(['id-1', 'id-2']);
    expect(formulaLineRefDetails('@id.Foo')).toEqual([
      { lineId: 'id', property: null, rawProperty: 'Foo' },
    ]);
    expect(normalizeFormulaExpression('@id-1.rate + @id-2.mult + @id-2.total + @id-1.qty'))
      .toBe('@id-1.Rate + @id-2.Mult + @id-2.Total + @id-1.Qty');
    expect(normalizeFormulaExpression('@Director (2101).total * 2')).toBe('@Director (2101).Total * 2');
    expect(normalizeFormulaExpression('@id.foo + max(shoot_days, 1)')).toBe('@id.foo + MAX(SHOOT_DAYS, 1)');
    expect(renameFormulaSymbol('@DAYS.rate + @DAYS.Qty + days', 'DAYS', 'X')).toBe('@DAYS.rate + @DAYS.Qty + X');

    const calls: Array<[string, string]> = [];
    const evaluated = evaluateFormula('@a.rate * @b.Total + @a.mult', {}, {
      resolveLineRef: (id, property) => {
        calls.push([id, property]);
        if (id === 'a' && property === 'Rate') return { value: 150 };
        if (id === 'a' && property === 'Mult') return { value: 2 };
        if (id === 'b' && property === 'Total') return { value: 25 };
        return { error: '#REF!' };
      },
    });
    expect(evaluated).toEqual({ value: 3752 }); // 150 × 25 + 2
    expect(calls).toEqual([['a', 'Rate'], ['b', 'Total'], ['a', 'Mult']]);
    expect(evaluateFormula('@a.Foo', {}, { resolveLineRef: () => ({ value: 1 }) })).toEqual({ value: 0, error: '#REF!' });
  });

  it('displays/serializes canonical refs with all properties and rejects edited/unknown properties', () => {
    const labels = { a: 'Camera (2101)', b: 'Director of Photography' };
    const canonical = '@a.Qty + @b.Rate * @b.Mult - @a.Total';
    const display = formulaDisplayExpression(canonical, labels);
    expect(display.display).toBe('@Camera (2101).Qty + @Director of Photography.Rate * @Director of Photography.Mult - @Camera (2101).Total');
    expect(display.bindings).toEqual({
      '@Camera (2101).Qty': 'a',
      '@Director of Photography.Rate': 'b',
      '@Director of Photography.Mult': 'b',
      '@Camera (2101).Total': 'a',
    });
    expect(display.refs.map(ref => [ref.lineId, ref.property])).toEqual([
      ['a', 'Qty'], ['b', 'Rate'], ['b', 'Mult'], ['a', 'Total'],
    ]);
    expect(formulaSerializeExpression(display.display, display.bindings)).toEqual({ ok: true, expression: canonical });
    // Case-insensitive canonical input is displayed/serialized canonically.
    const loose = formulaDisplayExpression('@a.rate + @b.mult + @a.total', labels);
    expect(loose.display).toBe('@Camera (2101).Rate + @Director of Photography.Mult + @Camera (2101).Total');
    expect(formulaSerializeExpression(loose.display, loose.bindings)).toEqual({ ok: true, expression: '@a.Rate + @b.Mult + @a.Total' });
    // Unknown property is not bound/rewritten; serialize rejects it.
    const unknown = formulaDisplayExpression('@a.Foo + 1', labels);
    expect(unknown.display).toBe('@a.Foo + 1');
    expect(formulaSerializeExpression(unknown.display, unknown.bindings).ok).toBe(false);
    expect(formulaSerializeExpression('@Camera (2101).Rate + @Camera (2101).Total', {
      '@Camera (2101).Qty': 'a',
    }).ok).toBe(false);
  });

  it('resolves Rate and Mult references across lines with canonical major-unit Rate and rounded rate parity', () => {
    const p = makeProject(8);
    const dp = addLine(p, {
      accountId: 'a1', description: 'Director of Photography', qty: 1, rateCents: 50000,
      rateFormula: '500 / 3', // canonical effective rateCents 16667 → Rate property 166.67 major
      multiplier: 2,
    });
    const camera = addLine(p, {
      accountId: 'a2', description: 'Camera', qty: 1, rateCents: 0,
      qtyFormula: `@${dp.id}.Mult + 3`,       // 5
      rateFormula: `@${dp.id}.Rate * 1.5`,     // 166.67 * 1.5 = 250.005 major
      multiplierFormula: `@${dp.id}.Mult`,     // 2
    });
    const exactRate = addLine(p, {
      accountId: 'a2', description: 'Exact rounded rate', qty: 1, rateCents: 0,
      rateFormula: `@${dp.id}.Rate`,
    });
    const zeroRate = addLine(p, {
      accountId: 'a2', description: 'Zero rate', qty: 1, rateCents: 0,
      rateFormula: `@${dp.id}.Rate * 0`,
    });
    const model = computeBudget(p)!;
    const dpComputed = computedLine(p, dp.id).line;
    expect(dpComputed.rateCents).toBe(16667);
    const cameraComputed = computedLine(p, camera.id).line;
    expect(cameraComputed.qty).toBe(5);
    expect(cameraComputed.rateCents).toBe(rateMajorToCents(166.67 * 1.5).ok ? (rateMajorToCents(166.67 * 1.5) as { cents: number }).cents : -1);
    expect(cameraComputed.multiplier).toBe(2);
    expect(computedLine(p, exactRate.id).line.rateCents).toBe(16667);
    expect(computedLine(p, zeroRate.id).line.rateCents).toBe(0);
    expect(computedLine(p, zeroRate.id).line.errors).toEqual([]);
    expect(model.totalsIncomplete).toBe(false);

    // Preview parity for Rate/Mult refs (same formatting/conversion as calc).
    const previewCtx = (line: BudgetLine) => ({
      globals: model.globals,
      globalErrors: model.globalErrors,
      settings: model.settings,
      currencySymbol: computedLine(p, line.id).line.currencySymbol,
      project: p,
      line,
      lines: model.version.lines,
      quantities: model.quantities,
      units: model.budget.units,
      lineRefLabels: { [dp.id]: 'Director of Photography' },
    });
    const ratePreview = previewFormulaDraft('rate', `=@${dp.id}.Rate * 1.5`, previewCtx(cameraComputed.line));
    expect(ratePreview?.result).toBe(formatMoney(cameraComputed.rateCents, {
      ...model.settings, decimals: 2, currencySymbol: cameraComputed.currencySymbol,
    }));
    expect(ratePreview?.detail).toContain('Director of Photography.Rate: 166.67');
    expect(previewFormulaDraft('rate', `=@${dp.id}.Rate`, previewCtx(exactRate))?.result)
      .toBe(formatMoney(16667, { ...model.settings, decimals: 2, currencySymbol: '$' }));
    const multPreview = previewFormulaDraft('x', `=@${dp.id}.Mult + 1`, previewCtx(cameraComputed.line));
    expect(multPreview?.result).toBe('3');
    expect(multPreview?.detail).toContain('Director of Photography.Mult: 2');
    const qtyPreview = previewFormulaDraft('qty', `=@${dp.id}.Mult + 3`, previewCtx(cameraComputed.line));
    expect(qtyPreview?.result).toBe('5');
  });

  it('resolves Total refs with percent units, cap, rounding, local currency major units and cap-aware preview parity', () => {
    const p = makeProject(8);
    p.budget!.units = [
      ...p.budget!.units,
      { id: 'unit-pct-custom', name: '%', plural: '%', type: 'percent' },
    ];
    const percentLine = addLine(p, {
      accountId: 'a1', description: 'Percent fee', unit: 'unit-pct-custom',
      qty: 10, rateCents: 15000, multiplier: 1, capCents: 2000,
    });
    // Raw percent product: (15000 × 10 × 1) / 100 = 1500 cents; cap 2000 not hit.
    const uncapped = addLine(p, {
      accountId: 'a1', description: 'Uncapped percent', unit: 'unit-pct-custom',
      qty: 10, rateCents: 15000, multiplier: 1,
    });
    const capped = addLine(p, {
      accountId: 'a1', description: 'Capped percent', unit: 'unit-pct-custom',
      qty: 10, rateCents: 15000, multiplier: 1, capCents: 1000,
    });
    // 333 × 3 × 1.5 = 1498.5 cents → half-up 1499 cents.
    const rounded = addLine(p, {
      accountId: 'a1', description: 'Rounded total', qty: 3, rateCents: 333, multiplier: 1.5,
    });
    const follower = addLine(p, {
      accountId: 'a2', description: 'Follower', qty: 1, rateCents: 10000,
      qtyFormula: `@${uncapped.id}.Total + @${capped.id}.Total + @${rounded.id}.Total`,
    });
    const model = computeBudget(p)!;
    expect(computedLine(p, uncapped.id).line.localBaseCents).toBe(1500); // Total 15.00 major
    expect(computedLine(p, capped.id).line.localBaseCents).toBe(1000); // Total 10.00 major
    expect(computedLine(p, rounded.id).line.localBaseCents).toBe(1499); // Total 14.99 major
    expect(percentLine.id).toBeTruthy();
    expect(computedLine(p, follower.id).line.qty).toBeCloseTo(39.99, 6);
    expect(model.totalsIncomplete).toBe(false);
    const followerComputed = computedLine(p, follower.id).line;
    const preview = previewFormulaDraft(
      'qty',
      `=@${uncapped.id}.Total + @${capped.id}.Total + @${rounded.id}.Total`,
      {
        globals: model.globals,
        globalErrors: model.globalErrors,
        settings: model.settings,
        currencySymbol: followerComputed.currencySymbol,
        project: p,
        line: followerComputed.line,
        lines: model.version.lines,
        quantities: model.quantities,
        units: model.budget.units,
        lineRefLabels: {
          [uncapped.id]: 'Uncapped percent',
          [capped.id]: 'Capped percent',
          [rounded.id]: 'Rounded total',
        },
      },
    );
    expect(preview?.result).toBe('39.99');
    expect(preview?.detail).toContain('Uncapped percent.Total: 15');
    expect(preview?.detail).toContain('Capped percent.Total: 10');
    expect(preview?.detail).toContain('Rounded total.Total: 14.99');
  });

  it('allows refs in Qty/Rate/Mult formulas and propagates missing/unknown property errors', () => {
    const p = makeProject(8);
    const dp = addLine(p, { accountId: 'a1', description: 'DP', qty: 4, rateCents: 12345, multiplier: 1.5 });
    const missing = addLine(p, {
      accountId: 'a2', description: 'Missing target', qty: 1, rateCents: 100,
      qtyFormula: '@no-such-line.Rate + 1',
    });
    const badProp = addLine(p, {
      accountId: 'a2', description: 'Bad property', qty: 1, rateCents: 100,
      rateFormula: `@${dp.id}.Foo * 2`,
    });
    const badMultProp = addLine(p, {
      accountId: 'a2', description: 'Bad mult property', qty: 1, rateCents: 100,
      multiplierFormula: `@${dp.id}.Nope`,
    });
    // Rate/Mult formulas referencing valid properties commit/validate.
    const validRate = addLine(p, {
      accountId: 'a2', description: 'Valid rate ref', qty: 1, rateCents: 0,
      rateFormula: `@${dp.id}.Rate * 2`,
    });
    const model = computeBudget(p)!;
    expect(computedLine(p, missing.id).line.errors).toContain('Qty #REF!');
    expect(computedLine(p, missing.id).line.qty).toBe(0);
    expect(computedLine(p, badProp.id).line.errors).toContain('Rate #REF!');
    expect(computedLine(p, badMultProp.id).line.errors).toContain('X #REF!');
    expect(model.totalsIncomplete).toBe(true);
    expect(computedLine(p, validRate.id).line.rateCents).toBe(24690);
    expect(computedLine(p, validRate.id).line.errors).toEqual([]);
    // Validation rejects unknown property with a specific message and accepts valid refs in Rate/Mult.
    const editor = addLine(p, { accountId: 'a2', description: 'Editor line', qty: 1, rateCents: 100 });
    const ctx = { globals: model.globals, line: editor, lines: model.version.lines, quantities: model.quantities, units: model.budget.units };
    expect(validateFormulaDraft('rate', `@${dp.id}.Rate * 2`, ctx)).toMatchObject({ ok: true, value: 24690 });
    expect(validateFormulaDraft('x', `@${dp.id}.Mult + 1`, ctx)).toMatchObject({ ok: true, value: 2.5 });
    const unknown = validateFormulaDraft('rate', `@${dp.id}.Foo`, ctx);
    expect(unknown).toMatchObject({ ok: false, code: '#REF!' });
    expect((unknown as { error?: string }).error).toMatch(/Unknown line property \.Foo/);
  });

  it('propagates property dependency errors and detects cycles across properties', () => {
    const p = makeProject(8);
    const badRate = addLine(p, { accountId: 'a1', description: 'Bad rate', qty: 1, rateCents: 0, rateFormula: '1 / 0' });
    const follower = addLine(p, {
      accountId: 'a2', description: 'Follower', qty: 1, rateCents: 0,
      rateFormula: `@${badRate.id}.Rate + 10`,
    });
    const qtyFollower = addLine(p, {
      accountId: 'a2', description: 'Qty follower', qty: 1, rateCents: 100,
      qtyFormula: `@${badRate.id}.Rate + 1`,
    });
    let model = computeBudget(p)!;
    expect(computedLine(p, badRate.id).line.errors).toContain('Rate #DIV/0!');
    expect(computedLine(p, follower.id).line.errors).toContain('Rate #DIV/0!');
    expect(computedLine(p, qtyFollower.id).line.errors).toContain('Qty #DIV/0!');
    expect(model.totalsIncomplete).toBe(true);
    // A formula-derived Total overflow propagates to a dependent.
    const overflowP = makeProject(8);
    const huge = addLine(overflowP, {
      accountId: 'a1', description: 'Huge', qty: 999999999999999, rateCents: 100000, multiplier: 1,
    });
    const hugeFollower = addLine(overflowP, {
      accountId: 'a2', description: 'Huge follower', qty: 1, rateCents: 100,
      qtyFormula: `@${huge.id}.Total + 1`,
    });
    const overflowModel = computeBudget(overflowP)!;
    expect(computedLine(overflowP, huge.id).line.errors).toContain('Line total is too large — check Qty, Rate and X.');
    expect(computedLine(overflowP, hugeFollower.id).line.errors).toContain('Qty #VALUE!');
    expect(overflowModel.totalsIncomplete).toBe(true);

    // Cross-property cycle: A.Qty → B.Total → B.Rate → A.Rate → A.Qty.
    const cycleP = makeProject(8);
    const a = addLine(cycleP, {
      id: 'A', accountId: 'a1', description: 'A', qty: 1, rateCents: 100,
      qtyFormula: '@B.Total', rateFormula: '@A.Qty',
    });
    const b = addLine(cycleP, {
      id: 'B', accountId: 'a2', description: 'B', qty: 1, rateCents: 0,
      rateFormula: '@A.Rate',
    });
    const cycleModel = computeBudget(cycleP)!;
    expect(computedLine(cycleP, a.id).line.errors).toContain('Qty #CYCLE!');
    expect(computedLine(cycleP, a.id).line.errors).toContain('Rate #CYCLE!');
    expect(computedLine(cycleP, b.id).line.errors).toContain('Rate #CYCLE!');
    expect(cycleModel.totalsIncomplete).toBe(true);
    expect(cycleModel.formulaErrorLineIds.sort()).toEqual([a.id, b.id].sort());
    const cycleCtx = { globals: cycleModel.globals, line: b, lines: cycleModel.version.lines, quantities: cycleModel.quantities, units: cycleModel.budget.units };
    // Validation catches an edited formula that would close a cross-property cycle.
    const aNoQty = { ...a, qtyFormula: undefined };
    const cycleLines = [aNoQty, b];
    const attempt = validateFormulaDraft('qty', '@B.Total', { ...cycleCtx, line: aNoQty, lines: cycleLines });
    expect(attempt).toMatchObject({ ok: false, code: '#CYCLE!' });
    // Generalized graph exposes all four properties in canonical units.
    const graph = resolveLinePropertyGraph({
      lines: cycleLines,
      globals: {},
      baseQtyFor: line => line.qty,
      units: cycleP.budget!.units,
    });
    expect(graph.get(a.id)?.qty.value).toBe(1);
    expect(graph.get(b.id)?.mult.value).toBe(1);
  });

  it('resolveLineQtyGraph memoizes deep chains iteratively', () => {
    const lines: BudgetLine[] = [];
    for (let i = 0; i < 400; i++) {
      lines.push(makeBudgetLine({
        unit: 'unit-each', id: `l${i}`, accountId: 'a1', description: `L${i}`, qty: 1, rateCents: 1,
        qtyFormula: i === 0 ? '1' : `@l${i - 1}.Qty + 1`, sort: i,
      }));
    }
    const results = resolveLineQtyGraph({
      lines,
      globals: {},
      baseQtyFor: line => line.qty,
    });
    expect(results.get('l0')!.qty).toBe(1);
    expect(results.get('l399')!.qty).toBe(400);
  });
});
