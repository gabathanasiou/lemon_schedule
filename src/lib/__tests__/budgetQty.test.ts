import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { computeBudget, flatBudgetLines } from '../budget/calc';
import { templateBudget } from '../budget/templates';
import { activeBudgetVersion, makeBudgetLine, makeBudgetVersion } from '../budget/model';
import { buildBudgetRows } from '../budget/gridRows';
import { computeCostReport } from '../budget/costReport';
import { computeScheduleQuantities, lockBudgetVersion, scheduleSourceDescription, scheduleSourceIssue } from '../budget/scheduleSync';
import { normalizeBudgetSnapshotAction } from '../../store/actions/budget';
import {
  budgetQtyState, commitBudgetLineQty, isBudgetQtyParseError, parseBudgetQtyInput, parseBudgetQtyInputResult, previewBudgetLineQty,
} from '../budget/lineQty';

function makeProject(days: number): Project {
  const p = makeBlankProject('Linked Qty');
  p.calendarVersions[0].productionStart = '2026-08-10';
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  const rows = p.versions[0].rows;
  for (let i = 1; i <= days; i++) {
    rows.push({ id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i, daybreakCallTime: '08:00' });
  }
  return p;
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ unit: 'unit-each', ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function setup() {
  const p = makeProject(30);
  const line = addLine(p, {
    accountId: 'a1',
    description: 'Set operations day rate',
    qty: 1, // stored snapshot from the pre-fix bug: the schedule is 30.
    rateCents: 50000,
    unit: 'unit-day',
    source: { kind: 'shootDays' },
  });
  const state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
  return { p, lineId: line.id, state };
}

function computedLine(state: Parameters<typeof reducer>[0], lineId: string) {
  const model = computeBudget(state.present)!;
  return flatBudgetLines(model).find(l => l.line.id === lineId)!;
}

function updateLine(state: Parameters<typeof reducer>[0], lineId: string, updates: Partial<BudgetLine>) {
  return reducer(state, { type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates } });
}

function addDaybreak(state: Parameters<typeof reducer>[0], id: string) {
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

describe('budget line quantity (roadmap 397)', () => {
  it('displays the effective schedule quantity and pins it on the first edit', () => {
    let { lineId, state } = setup();
    expect(computeScheduleQuantities(state.present).shootDays).toBe(30);
    let computed = computedLine(state, lineId);
    expect(computed.line.qty).toBe(1);
    expect(computed.qty).toBe(30);
    expect(computed.totalCents).toBe(1500000);
    expect(budgetQtyState(computed.line, computed)).toEqual({ mode: 'linked', qty: 30, scheduleQty: 30 });

    // The sheet row renders the effective quantity, never the stored snapshot.
    const rows = buildBudgetRows(computeBudget(state.present)!, null, state.present.budget!.settings);
    expect(rows.find(r => r.kind === 'line')?.qty).toBe('30');

    const patch = commitBudgetLineQty(computed.line, 12);
    expect(patch).toEqual({ qtyOverride: 12 });
    state = updateLine(state, lineId, patch!);
    computed = computedLine(state, lineId);
    expect(computed.line.qty).toBe(1); // stored snapshot untouched
    expect(computed.qty).toBe(12);
    expect(computed.totalCents).toBe(600000);
    expect(state.present.budget!.versions[0].lines[0].qtyOverride).toBe(12);
    expect(budgetQtyState(computed.line, computed)).toEqual({ mode: 'pinned', qty: 12, scheduleQty: 30 });

    // Cost report uses the same computeBudget line amount.
    const cost = computeCostReport(state.present)!;
    expect(cost.totals.budgetCents).toBe(600000);
  });

  it('updates the override on every repeated edit of a pinned line', () => {
    let { lineId, state } = setup();
    const first = commitBudgetLineQty(computedLine(state, lineId).line, 12)!;
    state = updateLine(state, lineId, first);
    const second = commitBudgetLineQty(computedLine(state, lineId).line, 14);
    expect(second).toEqual({ qtyOverride: 14 });
    state = updateLine(state, lineId, second!);
    const computed = computedLine(state, lineId);
    expect(computed.line.qty).toBe(1);
    expect(computed.line.qtyOverride).toBe(14);
    expect(computed.qty).toBe(14);
    expect(computed.totalCents).toBe(700000);
    // Re-committing the same pinned value is a no-op (no extra undo entry).
    expect(commitBudgetLineQty(computed.line, 14)).toBeNull();
  });

  it('follows the schedule live and treats zero as a real override', () => {
    let { lineId, state } = setup();
    state = addDaybreak(state, 'db31');
    let computed = computedLine(state, lineId);
    expect(computed.qty).toBe(31);
    expect(computed.totalCents).toBe(1550000);

    const zeroPatch = commitBudgetLineQty(computed.line, 0);
    expect(zeroPatch).toEqual({ qtyOverride: 0 });
    state = updateLine(state, lineId, zeroPatch!);
    computed = computedLine(state, lineId);
    expect(computed.qty).toBe(0);
    expect(computed.totalCents).toBe(0);
    expect(computed.pinned).toBe(true);
    expect(budgetQtyState(computed.line, computed)).toEqual({ mode: 'pinned', qty: 0, scheduleQty: 31 });
    // Zero is distinct from following.
    const repin = commitBudgetLineQty(computed.line, 0);
    expect(repin).toBeNull();
  });

  it('writes qty for unlinked lines and keeps zero/manual state', () => {
    let { state } = setup();
    const unlinked = addLine(state.present, { accountId: 'a1', description: 'Manual line', qty: 1, rateCents: 1000 });
    state = reducer(state, { type: 'ADD_BUDGET_LINE', payload: unlinked });
    let computed = computedLine(state, unlinked.id);
    expect(budgetQtyState(computed.line, computed)).toEqual({ mode: 'manual', qty: 1 });

    const patch = commitBudgetLineQty(computed.line, 5);
    expect(patch).toEqual({ qty: 5 });
    state = updateLine(state, unlinked.id, patch!);
    computed = computedLine(state, unlinked.id);
    expect(computed.qty).toBe(5);
    expect(computed.line.qtyOverride).toBeUndefined();

    expect(commitBudgetLineQty(computed.line, 5)).toBeNull();
    const zero = commitBudgetLineQty(computed.line, 0);
    expect(zero).toEqual({ qty: 0 });
    state = updateLine(state, unlinked.id, zero!);
    computed = computedLine(state, unlinked.id);
    expect(computed.qty).toBe(0);
    expect(computed.totalCents).toBe(0);
  });

  it('never writes an inert quantity behind a qty formula', () => {
    const p = makeProject(30);
    const line = addLine(p, {
      accountId: 'a1', description: 'Formula days', qty: 1, qtyFormula: 'SHOOT_DAYS * 2',
      rateCents: 10000, source: { kind: 'shootDays' },
    });
    const state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    const computed = computedLine(state, line.id);
    expect(computed.qty).toBe(60);
    expect(budgetQtyState(computed.line, computed)).toEqual({ mode: 'formula', qty: 60, scheduleQty: 30 });
    expect(commitBudgetLineQty(computed.line, 12)).toBeNull();
  });

  it('refuses commits when read-only or locked, and rejects invalid input', () => {
    const { lineId, state } = setup();
    const computed = computedLine(state, lineId);
    expect(commitBudgetLineQty(computed.line, 12, { readOnly: true })).toBeNull();
    expect(commitBudgetLineQty(computed.line, 12, { locked: true })).toBeNull();
    expect(commitBudgetLineQty(computed.line, Number.NaN)).toBeNull();
    expect(commitBudgetLineQty(computed.line, Number.POSITIVE_INFINITY)).toBeNull();
    expect(commitBudgetLineQty(computed.line, null)).toBeNull();
    expect(commitBudgetLineQty(computed.line, -4)).toEqual({ qtyOverride: 0 });

    expect(parseBudgetQtyInput('')).toBeNull();
    expect(parseBudgetQtyInput('abc')).toBeNull();
    expect(parseBudgetQtyInput('12')).toBe(12);
    expect(parseBudgetQtyInput('0')).toBe(0);
    expect(parseBudgetQtyInput('-3')).toBe(0);
  });

  it('parses plain quantities strictly and never silently transforms malformed input', () => {
    // Valid: plain non-negative numbers, optional single decimal, surrounding spaces.
    expect(parseBudgetQtyInput('12')).toBe(12);
    expect(parseBudgetQtyInput('0')).toBe(0);
    expect(parseBudgetQtyInput('1.5')).toBe(1.5);
    expect(parseBudgetQtyInput('.5')).toBe(0.5);
    expect(parseBudgetQtyInput(' 12.25 ')).toBe(12.25);
    expect(parseBudgetQtyInput('30')).toBe(30);
    // Typed negative keeps deliberate clamp-to-zero semantics.
    expect(parseBudgetQtyInput('-3')).toBe(0);
    expect(parseBudgetQtyInputResult('-3')).toEqual({ ok: true, qty: 0, clampedNegative: true });

    // Invalid: letters, commas, exponents, internal spaces, multiple dots, junk.
    for (const bad of [
      '', '   ', 'abc', '12O', '12abc', '1e3', '1E3', '1,5', '12,50', '1,234',
      '12 50', '1.2.3', '12.', '.', '-', '+3', '--3', '- 3', '0x10', 'Infinity',
      'NaN', '12-3', '12%', '$12',
    ]) {
      expect(parseBudgetQtyInput(bad), `expected ${JSON.stringify(bad)} to be rejected`).toBeNull();
      const result = parseBudgetQtyInputResult(bad);
      expect(isBudgetQtyParseError(result), `expected ${JSON.stringify(bad)} to be rejected`).toBe(true);
      if (isBudgetQtyParseError(result)) expect(result.error.length).toBeGreaterThan(0);
    }
    expect(parseBudgetQtyInputResult('12')).toEqual({ ok: true, qty: 12, clampedNegative: false });
    expect(parseBudgetQtyInputResult('')).toMatchObject({ ok: false, error: expect.stringContaining('quantity') });
    expect(parseBudgetQtyInputResult('12abc')).toMatchObject({ ok: false, error: expect.stringContaining('quantity') });
  });

  it('locks the effective schedule quantity, not the stored snapshot', () => {
    const { p, lineId } = setup();
    const versionId = p.budget!.activeVersionId;
    const lock = lockBudgetVersion(p, versionId);
    expect(lock.pinned[lineId]).toBe(30);
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    state = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: lock });
    let computed = computedLine(state, lineId);
    expect(computed.qty).toBe(30);
    expect(computed.totalCents).toBe(1500000);
    expect(state.present.budget!.versions[0].locked).toBe(true);

    state = addDaybreak(state, 'db-after-lock');
    computed = computedLine(state, lineId);
    expect(computed.scheduleQty).toBe(31);
    expect(computed.qty).toBe(30);
    expect(computed.totalCents).toBe(1500000);
    // A locked version never commits from the shared quantity path.
    expect(commitBudgetLineQty(computed.line, 12, { locked: true })).toBeNull();
  });
});

describe('budget quantity snapshots without optional payloads (roadmap 420)', () => {
  const lineOf = (state: Parameters<typeof reducer>[0], lineId: string) =>
    state.present.budget!.versions.find(v => v.id === state.present.budget!.activeVersionId)!.lines.find(l => l.id === lineId)!;
  const formulaSetup = () => {
    const p = makeProject(30);
    const formula = addLine(p, {
      accountId: 'a1', description: 'Formula days', qty: 1, qtyFormula: 'SHOOT_DAYS * 2',
      rateCents: 10000, source: { kind: 'shootDays' },
    });
    const state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    return { formula, state };
  };

  it('pins the live effective quantity when qty is omitted and preserves explicit zero', () => {
    let { lineId, state } = setup();
    state = reducer(state, { type: 'PIN_BUDGET_LINE', payload: { lineId } });
    expect(lineOf(state, lineId).qtyOverride).toBe(30);

    state = reducer(addDaybreak(state, 'db31'), { type: 'PIN_BUDGET_LINE', payload: { lineId } });
    expect(lineOf(state, lineId).qtyOverride).toBe(30);

    state = reducer(state, { type: 'PIN_BUDGET_LINE', payload: { lineId, qty: 0 } });
    expect(lineOf(state, lineId).qtyOverride).toBe(0);
    expect(lineOf(reducer(state, { type: 'UNDO' }), lineId).qtyOverride).toBe(30);
  });

  it('skips omitted PIN no-ops on manual/formula lines at both boundaries', () => {
    const { formula, state: formulaState } = formulaSetup();
    const manual = addLine(formulaState.present, { accountId: 'a1', description: 'Manual', qty: 4, rateCents: 1000 });
    const state = { ...formulaState };
    for (const lineId of [formula.id, manual.id]) {
      const action = { type: 'PIN_BUDGET_LINE', payload: { lineId } } as const;
      expect(normalizeBudgetSnapshotAction(state.present, action)).toBeNull();
      const next = reducer(state, action);
      expect(next).toBe(state);
      expect(lineOf(next, lineId).qtyOverride).toBeUndefined();
    }
    expect(lineOf(state, formula.id)).toMatchObject({ qty: 1, qtyFormula: 'SHOOT_DAYS * 2' });
    expect(lineOf(state, manual.id)).toMatchObject({ qty: 4, qtyOverride: undefined });
  });

  it('unlinks at the canonical effective quantity and keeps pin/formula/zero state', () => {
    let { state, lineId } = setup();
    state = reducer(state, { type: 'UNLINK_BUDGET_LINE', payload: { lineId } });
    expect(lineOf(state, lineId)).toMatchObject({ source: undefined, qtyOverride: undefined, qty: 30 });
    expect(lineOf(reducer(state, { type: 'UNDO' }), lineId)).toMatchObject({ source: { kind: 'shootDays' }, qty: 1 });

    state = reducer(reducer(state, { type: 'PIN_BUDGET_LINE', payload: { lineId, qty: 12 } }), {
      type: 'UNLINK_BUDGET_LINE', payload: { lineId },
    });
    expect(lineOf(state, lineId).qty).toBe(12);
    state = reducer(state, { type: 'UNLINK_BUDGET_LINE', payload: { lineId, keepQty: 0 } });
    expect(lineOf(state, lineId).qty).toBe(0);

    const { formula, state: formulaState } = formulaSetup();
    const unlinked = reducer(formulaState, { type: 'UNLINK_BUDGET_LINE', payload: { lineId: formula.id } });
    expect(lineOf(unlinked, formula.id)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', source: undefined, qty: 60 });
  });

  it('locks canonical quantities for omitted/partial maps with explicit zero, guards and undo', () => {
    const { state: base, lineId } = setup();
    const second = makeBudgetLine({
      accountId: 'a1', description: 'Second linked', qty: 1, rateCents: 1000, unit: 'unit-day', source: { kind: 'shootDays' },
    });
    const state = reducer(base, { type: 'ADD_BUDGET_LINE', payload: second });
    const versionId = state.present.budget!.activeVersionId;
    const locked = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: versionId } });
    expect(lineOf(locked, lineId).qtyOverride).toBe(30);
    expect(lineOf(locked, second.id).qtyOverride).toBe(30);

    const lockedTotal = computeBudget(locked.present)!.totals.baseCents;
    const afterSchedule = addDaybreak(locked, 'db-lock-fallback');
    expect(computedLine(afterSchedule, lineId).scheduleQty).toBe(31);
    expect(computeBudget(afterSchedule.present)!.totals.baseCents).toBe(lockedTotal);
    expect(lineOf(afterSchedule, lineId).qtyOverride).toBe(30);

    const partialId = 'v-partial';
    const partialState = {
      ...state,
      present: {
        ...state.present,
        budget: {
          ...state.present.budget!,
          versions: [
            ...state.present.budget!.versions,
            makeBudgetVersion({
              id: partialId, name: 'Partial',
              lines: [{ ...lineOf(state, lineId), qtyOverride: undefined }, second],
            }),
          ],
        },
      },
    };
    const partialLocked = reducer(partialState, { type: 'LOCK_BUDGET_VERSION', payload: { id: partialId, pinned: { [lineId]: 0 } } });
    const partialVersion = partialLocked.present.budget!.versions.find(v => v.id === partialId)!;
    expect(partialVersion.lines.find(l => l.id === lineId)!.qtyOverride).toBe(0);
    expect(partialVersion.lines.find(l => l.id === second.id)!.qtyOverride).toBe(30);
    expect(lineOf(partialLocked, lineId).qtyOverride).toBeUndefined();

    expect(reducer(afterSchedule, { type: 'PIN_BUDGET_LINE', payload: { lineId } })).toBe(afterSchedule);
    expect(reducer(afterSchedule, { type: 'UNLINK_BUDGET_LINE', payload: { lineId } })).toBe(afterSchedule);
    expect(lineOf(reducer(locked, { type: 'UNDO' }), lineId).qtyOverride).toBeUndefined();

    const { formula, state: formulaState } = formulaSetup();
    const formulaLocked = reducer(formulaState, { type: 'LOCK_BUDGET_VERSION', payload: { id: formulaState.present.budget!.activeVersionId } });
    expect(lineOf(formulaLocked, formula.id).qtyFormula).toBe('SHOOT_DAYS * 2');
    expect(computedLine(formulaLocked, formula.id).qty).toBe(60);
  });

  it('normalizes once for reducer and outbound transport with explicit payloads untouched', () => {
    const { state, lineId } = setup();
    const versionId = state.present.budget!.activeVersionId;
    const normalize = (action: Parameters<typeof normalizeBudgetSnapshotAction>[1]) =>
      normalizeBudgetSnapshotAction(state.present, action);

    const pin = normalize({ type: 'PIN_BUDGET_LINE', payload: { lineId } });
    expect(pin).toEqual({ type: 'PIN_BUDGET_LINE', payload: { lineId, qty: 30 } });
    const viaNormalized = reducer(state, pin!);
    const viaRaw = reducer(state, { type: 'PIN_BUDGET_LINE', payload: { lineId } });
    expect(viaNormalized.present.budget!.versions[0].lines).toEqual(viaRaw.present.budget!.versions[0].lines);
    expect(lineOf(viaNormalized, lineId).qtyOverride).toBe(30);
    const clone = JSON.parse(JSON.stringify(state)) as Parameters<typeof reducer>[0];
    expect(reducer(clone, pin!).present.budget!.versions[0].lines).toEqual(viaNormalized.present.budget!.versions[0].lines);

    const explicitPin = { type: 'PIN_BUDGET_LINE', payload: { lineId, qty: 0 } } as const;
    expect(normalize(explicitPin)).toBe(explicitPin);
    expect(normalize({ type: 'UNLINK_BUDGET_LINE', payload: { lineId } }))
      .toEqual({ type: 'UNLINK_BUDGET_LINE', payload: { lineId, keepQty: 30 } });
    expect(normalize({ type: 'LOCK_BUDGET_VERSION', payload: { id: versionId } }))
      .toEqual({ type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: { [lineId]: 30 } } });
    const completeLock = { type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: { [lineId]: 0 } } } as const;
    expect(normalize(completeLock)).toBe(completeLock);

    const second = makeBudgetLine({
      accountId: 'a1', description: 'Second linked', qty: 1, rateCents: 1000, unit: 'unit-day', source: { kind: 'shootDays' },
    });
    const withSecond = reducer(state, { type: 'ADD_BUDGET_LINE', payload: second });
    expect(normalizeBudgetSnapshotAction(withSecond.present, {
      type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: { [lineId]: 0 } },
    })).toEqual({
      type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: { [lineId]: 0, [second.id]: 30 } },
    });
  });
});


describe('quantity link explanation helpers (roadmap 421)', () => {
  it('previews follow/unpin through the one computeBudget engine (including cap)', () => {
    const { p, lineId, state } = setup();
    const pinnedState = updateLine(state, lineId, { qtyOverride: 12 });
    const pinned = computedLine(pinnedState, lineId);
    expect(pinned.qty).toBe(12);
    expect(pinned.totalCents).toBe(600000);
    const followed = previewBudgetLineQty(pinnedState.present, pinnedState.present.budget!.activeVersionId, lineId, { qtyOverride: undefined });
    expect(followed?.qty).toBe(30);
    expect(followed?.totalCents).toBe(1500000);
    const zero = previewBudgetLineQty(pinnedState.present, pinnedState.present.budget!.activeVersionId, lineId, { qtyOverride: 0 });
    expect(zero?.qty).toBe(0);
    expect(zero?.totalCents).toBe(0);

    // The preview uses the real line maths: a cap still bounds the followed total.
    const cappedState = updateLine(pinnedState, lineId, { capCents: 100000 });
    const cappedFollow = previewBudgetLineQty(cappedState.present, cappedState.present.budget!.activeVersionId, lineId, { qtyOverride: undefined });
    expect(cappedFollow?.qty).toBe(30);
    expect(cappedFollow?.localBaseCents).toBe(100000);
    expect(cappedFollow?.totalCents).toBe(100000);
  });

  it('builds plain schedule source labels for missing and element targets', () => {
    const p = makeProject(1);
    p.crewRoles = [{ key: 'dop', label: 'DOP' }];
    p.crew = {};
    p.breakdownElements = { props: [{ id: 'prop-1', name: 'Lamp' }] };
    expect(scheduleSourceDescription(p, { kind: 'shootDays' })).toBe('Production days — set operations');
    expect(scheduleSourceDescription(p, { kind: 'crewRole', roleKey: 'dop' })).toBe('DOP — any person');
    expect(scheduleSourceDescription(p, { kind: 'crewRole', roleKey: 'gone' })).toBe('Missing crew role');
    expect(scheduleSourceIssue(p, { kind: 'crewRole', roleKey: 'gone' })).toBe('Linked crew role no longer exists');
    expect(scheduleSourceDescription(p, { kind: 'cast', castId: 'missing' })).toBe('Missing cast member');
    expect(scheduleSourceDescription(p, { kind: 'location', locationId: 'missing' })).toBe('Missing location');
    expect(scheduleSourceDescription(p, { kind: 'element', category: 'props', key: 'prop-1' })).toBe('Props — Lamp');
    expect(scheduleSourceDescription(p, { kind: 'element', category: 'props', key: 'missing' })).toBe('Props — missing element');
    expect(scheduleSourceIssue(p, { kind: 'element', category: 'props', key: 'prop-1' })).toBeNull();
    expect(scheduleSourceIssue(p, { kind: 'element', category: 'props', key: 'missing' })).toBe('Linked element no longer exists');
  });
});
