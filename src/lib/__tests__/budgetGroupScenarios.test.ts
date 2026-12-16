import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { templateBudget } from '../budget/templates';
import {
  activeBudgetVersion, cloneBudgetVersion, makeBudgetLine, makeExpense, makePurchaseOrder, migrateBudget,
} from '../budget/model';
import { computeBudget, excludedDependencyLineNames, flatBudgetLines } from '../budget/calc';
import { computeCostReport } from '../budget/costReport';
import { buildBudgetRows, filterBudgetRows } from '../budget/gridRows';
import { combinedGroupSubtotalCents, planBudgetGroupToggle } from '../budget/groups';
import { analyzeBudgetLibraryDelete } from '../budget/libraryReferences';
import { exportBudgetCsv, exportBudgetJson, parseBudgetJson } from '../budget/export';
import { buildBudgetReport } from '../reportBudget';

function makeProject(): Project {
  const p = makeBlankProject('Group scenarios');
  p.budget = templateBudget('blank');
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'Production', group: 'btl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Costs', sort: 0 }];
  p.budget.groups = [
    ...p.budget.groups,
    { id: 'g-opt', name: 'Optional', color: '#f59e0b' },
    { id: 'g-aerial', name: 'Aerial', color: '#0ea5e9' },
  ];
  const lines: BudgetLine[] = [
    makeBudgetLine({ id: 'main', accountId: 'a1', description: 'Main unit', unit: 'unit-each', qty: 1, rateCents: 10000000, sort: 0 }),
    makeBudgetLine({ id: 'drone', accountId: 'a1', description: 'Drone', unit: 'unit-each', qty: 1, rateCents: 500000, groups: ['g-opt', 'g-aerial'], sort: 1 }),
    makeBudgetLine({ id: 'pickup', accountId: 'a1', description: 'Pickup day', unit: 'unit-each', qty: 1, rateCents: 1200000, groups: ['g-opt'], sort: 2 }),
  ];
  p.budget.versions[0].lines = lines;
  return p;
}

function stateOf(p: Project): Parameters<typeof reducer>[0] {
  return { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
}

function toggle(state: Parameters<typeof reducer>[0], groupId: string, excluded: boolean, versionId?: string) {
  return reducer(state, { type: 'SET_BUDGET_VERSION_EXCLUSION', payload: { groupId, excluded, ...(versionId ? { versionId } : {}) } });
}

function totalOf(p: Project, versionId?: string): number {
  return computeBudget(p, versionId ? { versionId } : {})!.totals.grandTotalCents;
}

describe('Budget D / RM-426 — version-specific group scenarios', () => {
  it('runs the worked example: filter keeps totals; excluding any group wins; restore and undo reconcile', () => {
    const p = makeProject();
    expect(totalOf(p)).toBe(11700000);

    // Filtering the sheet changes visible rows only — whole-budget total stays.
    const rows = buildBudgetRows(computeBudget(p)!, null, computeBudget(p)!.settings);
    const filtered = filterBudgetRows(rows, 'optional');
    expect(filtered.filter(row => row.kind === 'line').map(row => row.item)).toEqual(['Drone', 'Pickup day']);
    expect(totalOf(p)).toBe(11700000);

    let state = stateOf(p);
    state = toggle(state, 'g-opt', true);
    expect(totalOf(state.present)).toBe(10000000);
    let model = computeBudget(state.present)!;
    expect(model.excludedLineCount).toBe(2);
    expect(model.excludedSpendCents).toBe(0);
    const drone = flatBudgetLines(model).find(l => l.line.id === 'drone')!;
    expect(drone.included).toBe(false);
    expect(drone.exclusionReasons).toEqual(['Optional excluded']);
    // Excluded lines stay visible in the model and muted in the grid with a reason.
    const grid = buildBudgetRows(model, null, model.settings);
    const droneRow = grid.find(row => row.kind === 'line' && row.id === 'drone')!;
    expect(droneRow.excluded).toBe('1');
    expect(droneRow.exclusionDisplay).toMatch(/Optional excluded/);
    expect(grid.filter(row => row.kind === 'line')).toHaveLength(3);
    // Excluding Aerial too still gives €100,000 (drone already excluded).
    state = toggle(state, 'g-aerial', true);
    expect(totalOf(state.present)).toBe(10000000);
    // Restoring Optional alone gives €112,000 (pickup returns; drone stays excluded by Aerial).
    state = toggle(state, 'g-opt', false);
    expect(totalOf(state.present)).toBe(11200000);
    model = computeBudget(state.present)!;
    expect(model.excludedLineCount).toBe(1);
    expect(flatBudgetLines(model).find(l => l.line.id === 'drone')!.exclusionReasons).toEqual(['Aerial excluded']);
    // Undo the restore → back to €100,000; undo everything → €117,000.
    state = reducer(state, { type: 'UNDO' });
    expect(totalOf(state.present)).toBe(10000000);
    state = reducer(state, { type: 'UNDO' });
    state = reducer(state, { type: 'UNDO' });
    expect(totalOf(state.present)).toBe(11700000);
  });

  it('shows pre-markup group subtotals, dedupes overlapping lines and previews the grand-total effect', () => {
    const p = makeProject();
    p.budget!.markups = [{ id: 'm1', name: 'Contingency', kind: 'markup', calc: 'percent', percent: 10, appliesTo: { all: true }, marksUp: 'both', compound: false, sort: 0 }];
    const model = computeBudget(p)!;
    expect(model.totals.grandTotalCents).toBe(12870000); // 117k + 10% markup
    const optional = model.groupSummaries.find(g => g.id === 'g-opt')!;
    const aerial = model.groupSummaries.find(g => g.id === 'g-aerial')!;
    expect(optional.kind).toBe('custom');
    expect(optional.subtotalCents).toBe(1700000); // 17k before markups
    expect(aerial.subtotalCents).toBe(500000);
    // Overlapping drone counts once in combined selections.
    expect(combinedGroupSubtotalCents(model, ['g-opt', 'g-aerial']).subtotalCents).toBe(1700000);
    expect(combinedGroupSubtotalCents(model, ['g-opt', 'g-aerial']).lineCount).toBe(2);
    expect(combinedGroupSubtotalCents(model, ['grp-btl']).subtotalCents).toBe(11700000);
    const preview = planBudgetGroupToggle(p, 'g-opt')!;
    expect(preview.ok).toBe(true);
    expect(preview.currentlyExcluded).toBe(false);
    expect(preview.subtotalBeforeMarkupsCents).toBe(1700000);
    expect(preview.affectedLineCount).toBe(2);
    expect(preview.before.grandTotalCents).toBe(12870000);
    expect(preview.after.grandTotalCents).toBe(11000000); // 100k + 10% markup
    expect(preview.deltaGrandTotalCents).toBe(-1870000);
  });

  it('copies exclusions when duplicating, lets versions diverge, and starts blank versions included', () => {
    const p = makeProject();
    let state = toggle(stateOf(p), 'g-opt', true);
    const sourceId = activeBudgetVersion(state.present.budget!)!.id;
    state = reducer(state, { type: 'NEW_BUDGET_VERSION', payload: { name: 'What if', cloneFromId: sourceId, id: 'v2' } });
    expect(state.present.budget!.activeVersionId).toBe('v2');
    const v2 = state.present.budget!.versions.find(v => v.id === 'v2')!;
    expect(v2.excludedGroups).toEqual(['g-opt']);
    expect(totalOf(state.present, 'v2')).toBe(10000000);
    expect(totalOf(state.present, sourceId)).toBe(10000000);
    // Restore Optional in the copy; the original stays excluded.
    state = toggle(state, 'g-opt', false, 'v2');
    expect(totalOf(state.present, 'v2')).toBe(11700000);
    expect(totalOf(state.present, sourceId)).toBe(10000000);
    // Blank version starts with no exclusions.
    state = reducer(state, { type: 'NEW_BUDGET_VERSION', payload: { name: 'Blank', cloneFromId: null, id: 'v3' } });
    const v3 = state.present.budget!.versions.find(v => v.id === 'v3')!;
    expect(v3.excludedGroups).toEqual([]);
    expect(v3.excludedSections).toEqual([]);
    // cloneBudgetVersion copies arrays without sharing references.
    const cloned = cloneBudgetVersion(state.present.budget!, 'Clone', 'v2', 'v4');
    cloned.version.excludedGroups!.push('g-aerial');
    expect(state.present.budget!.versions.find(v => v.id === 'v2')!.excludedGroups).toEqual([]);
  });

  it('migrates legacy shared section exclusions once; explicit empty arrays survive reload', () => {
    // Legacy budget: shared built-in ATL excluded, no per-version fields.
    const p = makeProject();
    p.budget!.categories.push({ id: 'c-atl', number: '2000', name: 'ATL', group: 'atl', sort: 1 });
    p.budget!.accounts.push({ id: 'a-atl', categoryId: 'c-atl', number: '2100', name: 'Cast', sort: 0 });
    p.budget!.versions[0].lines.push(makeBudgetLine({ id: 'cast', accountId: 'a-atl', description: 'Director', unit: 'unit-each', qty: 1, rateCents: 3000000, sort: 3 }));
    p.budget!.groups = p.budget!.groups.map(g => (g.id === 'grp-atl' ? { ...g, inBudget: false } : g));
    delete p.budget!.versions[0].excludedSections;
    delete p.budget!.versions[0].excludedGroups;
    expect(migrateBudget({ budget: p.budget! })).toBe(true);
    expect(p.budget!.versions[0].excludedSections).toEqual(['atl']);
    expect(p.budget!.versions[0].excludedGroups).toEqual([]);
    expect(totalOf(p)).toBe(11700000); // legacy total preserved (ATL €30k excluded)

    // Restore ATL in a copy; original stays excluded.
    let state = reducer(stateOf(p), { type: 'NEW_BUDGET_VERSION', payload: { name: 'With ATL', cloneFromId: p.budget!.versions[0].id, id: 'v-copy' } });
    state = toggle(state, 'grp-atl', false, 'v-copy');
    expect(totalOf(state.present, 'v-copy')).toBe(14700000);
    expect(totalOf(state.present, p.budget!.versions[0].id)).toBe(11700000);

    // An explicitly empty exclusion set stays empty even though the legacy
    // shared flag is still false in saved data.
    p.budget!.versions[0].excludedSections = [];
    migrateBudget({ budget: p.budget! });
    expect(p.budget!.versions[0].excludedSections).toEqual([]);
    expect(totalOf(p)).toBe(14700000);

    // JSON round-trip keeps per-version arrays (including explicit []).
    const parsed = parseBudgetJson(exportBudgetJson(p));
    expect(parsed).not.toBeNull();
    expect(parsed!.versions[0].excludedSections).toEqual([]);
    expect(parsed!.versions[0].excludedGroups).toEqual([]);
  });

  it('a custom group can never bring back an excluded section', () => {
    const p = makeProject();
    p.budget!.versions[0].lines.push(makeBudgetLine({
      id: 'tagged', accountId: 'a1', description: 'Tagged main', unit: 'unit-each', qty: 1, rateCents: 100000, groups: ['g-opt'], sort: 3,
    }));
    // Move c1 to ATL so the custom tag and section exclusion interact on it.
    p.budget!.categories[0].group = 'atl';
    let state = toggle(stateOf(p), 'grp-atl', true);
    expect(totalOf(state.present)).toBe(0);
    // Optional is included, yet its line (in the excluded section) stays out.
    const optionalLine = flatBudgetLines(computeBudget(state.present)!).find(l => l.line.id === 'tagged')!;
    expect(optionalLine.included).toBe(false);
    expect(optionalLine.exclusionReasons).toEqual(['Above the Line excluded']);
    state = toggle(state, 'g-opt', true);
    expect(totalOf(state.present)).toBe(0);
    state = toggle(state, 'g-opt', false);
    expect(totalOf(state.present)).toBe(0);
    // Restoring the section alone brings all its lines back (custom groups included).
    state = toggle(state, 'grp-atl', false);
    expect(totalOf(state.present)).toBe(11800000);
  });

  it('recomputes fringe ranges and markup bases from included lines only', () => {
    const p = makeProject();
    p.budget!.fringes = [{ id: 'f1', name: 'Payroll', calc: 'percent', percent: 10 }];
    p.budget!.markups = [{ id: 'm1', name: 'Contingency', kind: 'markup', calc: 'percent', percent: 10, appliesTo: { all: true }, marksUp: 'both', compound: false, sort: 0 }];
    p.budget!.versions[0].lines = [
      makeBudgetLine({ id: 'a', accountId: 'a1', description: 'A', unit: 'unit-each', qty: 1, rateCents: 10000, fringes: ['f1'], fringeRangeId: 'r1', sort: 0 }),
      makeBudgetLine({ id: 'b', accountId: 'a1', description: 'B', unit: 'unit-each', qty: 1, rateCents: 5000, fringes: ['f1'], fringeRangeId: 'r1', groups: ['g-opt'], sort: 1 }),
    ];
    let model = computeBudget(p)!;
    // Range base 15000 → 10% fringe 1500 attached once; markup 10% of 16500 = 1650.
    expect(model.totals.baseCents).toBe(15000);
    expect(model.totals.fringeCents).toBe(1500);
    expect(model.totals.markupCents).toBe(1650);
    expect(model.totals.grandTotalCents).toBe(18150);
    const state = toggle(stateOf(p), 'g-opt', true);
    model = computeBudget(state.present)!;
    // Excluding B leaves range base 10000 → fringe 1000; markup 10% of 11000 = 1100.
    expect(model.totals.baseCents).toBe(10000);
    expect(model.totals.fringeCents).toBe(1000);
    expect(model.totals.markupCents).toBe(1100);
    expect(model.totals.grandTotalCents).toBe(12100);
  });

  it('keeps line references bound to excluded effective values and discloses the dependency', () => {
    const p = makeProject();
    p.budget!.versions[0].lines = [
      makeBudgetLine({ id: 'source', accountId: 'a1', description: 'Source', unit: 'unit-each', qty: 1, rateCents: 5000, groups: ['g-opt'], sort: 0 }),
      makeBudgetLine({ id: 'dependent', accountId: 'a1', description: 'Dependent', unit: 'unit-each', qtyFormula: '@source.Total', rateCents: 100, sort: 1 }),
    ];
    const state = toggle(stateOf(p), 'g-opt', true);
    const model = computeBudget(state.present)!;
    const dependent = flatBudgetLines(model).find(l => l.line.id === 'dependent')!;
    expect(dependent.included).toBe(true);
    expect(dependent.qty).toBe(50); // €50 Total major units, unchanged while source excluded
    expect(dependent.localBaseCents).toBe(5000); // 50 × €1
    expect(dependent.excludedDependencyLineIds).toEqual(['source']);
    expect(model.excludedReferenceDependencies).toEqual([{ excludedLineId: 'source', dependentLineId: 'dependent' }]);
    expect(model.totals.grandTotalCents).toBe(5000);
    // The dependency is disclosed with the source's name on the row model + inspector helper.
    expect(excludedDependencyLineNames(model, dependent)).toEqual(['Source']);
    const depRow = buildBudgetRows(model, null, model.settings).find(row => row.kind === 'line' && row.id === 'dependent')!;
    expect(depRow.dependencyDisplay).toBe('Uses excluded: Source');
    expect(depRow.searchText).toContain('uses excluded: source');
  });

  it('ignores dormant fixed-fee Qty/Mult formulas when disclosing excluded references', () => {
    const p = makeProject();
    p.budget!.versions[0].lines = [
      makeBudgetLine({ id: 'source', accountId: 'a1', description: 'Source', unit: 'unit-each', qty: 1, rateCents: 5000, groups: ['g-opt'], sort: 0 }),
      makeBudgetLine({
        id: 'fixed', accountId: 'a1', description: 'Fixed', unit: 'unit-flat', fixedFee: true,
        qty: 3, multiplier: 2, rateCents: 100000, qtyFormula: '@source.Total', multiplierFormula: '@source.Total', sort: 1,
      }),
    ];
    const state = toggle(stateOf(p), 'g-opt', true);
    const model = computeBudget(state.present)!;
    const fixed = flatBudgetLines(model).find(l => l.line.id === 'fixed')!;
    expect(fixed.localBaseCents).toBe(100000);
    expect(fixed.excludedDependencyLineIds).toEqual([]);
    expect(model.excludedReferenceDependencies).toEqual([]);
  });

  it('flags recorded spend on excluded lines and never removes it from Cost Report actuals', () => {
    const p = makeProject();
    p.expenses = [
      makeExpense({ id: 'e1', date: '2026-08-10', description: 'Drone rental', lineId: 'drone', accountId: 'a1', amountCents: 75000, status: 'actual' }),
      makeExpense({ id: 'e2', date: '2026-08-10', description: 'Planned drone', lineId: 'drone', amountCents: 99999, status: 'planned' }),
    ];
    p.purchaseOrders = [
      makePurchaseOrder({ id: 'po1', number: 'PO-1001', lineId: 'drone', accountId: 'a1', amountCents: 25000, status: 'open' }),
      makePurchaseOrder({ id: 'po2', number: 'PO-1002', lineId: 'drone', amountCents: 9999, status: 'cancelled' }),
    ];
    const state = toggle(stateOf(p), 'g-opt', true);
    const model = computeBudget(state.present)!;
    const drone = flatBudgetLines(model).find(l => l.line.id === 'drone')!;
    expect(drone.included).toBe(false);
    expect(drone.recordedSpendCents).toBe(100000); // 750 actual + 250 open PO; planned/void/cancelled excluded
    expect(drone.excludedWithSpend).toBe(true);
    expect(model.excludedSpendCents).toBe(100000);
    expect(model.excludedSpendLineIds).toEqual(['drone']);
    const grid = buildBudgetRows(model, null, model.settings);
    expect(grid.find(r => r.id === 'drone')!.exclusionDisplay).toMatch(/recorded spend/);
    const report = computeCostReport(state.present, { asOf: '2026-08-31' })!;
    expect(report.totals.budgetCents).toBe(10000000);
    expect(report.totals.actualAsOfCents).toBe(75000);
    expect(report.totals.committedCents).toBe(25000);
    expect(report.excludedSpendCents).toBe(100000);
    expect(report.excludedSpendLineIds).toEqual(['drone']);
    const costDrone = report.categories[0].accounts[0].lines.find(r => r.lineId === 'drone')!;
    expect(costDrone.budgetCents).toBe(0);
    expect(costDrone.inBudget).toBe(false);
    expect(costDrone.excluded).toBe(true);
    expect(costDrone.excludedWithSpend).toBe(true);
    expect(costDrone.varianceCents).toBe(-100000); // variance flags the spend, never hidden
    // Expenses themselves are untouched.
    expect(p.expenses).toHaveLength(2);
    expect(p.purchaseOrders).toHaveLength(2);
  });

  it('counts PO-linked spend once and flags account-level spend in excluded sections', () => {
    const p = makeProject();
    p.expenses = [
      makeExpense({ id: 'e-actual', date: '2026-08-10', lineId: 'drone', accountId: 'a1', amountCents: 10000, status: 'actual' }),
      makeExpense({ id: 'e-po', date: '2026-08-10', lineId: 'drone', accountId: 'a1', poId: 'po1', amountCents: 30000, status: 'committed' }),
      makeExpense({ id: 'e-acc', date: '2026-08-10', accountId: 'a1', amountCents: 40000, status: 'paid' }),
    ];
    p.purchaseOrders = [
      makePurchaseOrder({ id: 'po1', number: 'PO-1', lineId: 'drone', accountId: 'a1', amountCents: 50000, status: 'open' }),
    ];
    let state = toggle(stateOf(p), 'g-opt', true);
    const model = computeBudget(state.present)!;
    const drone = flatBudgetLines(model).find(l => l.line.id === 'drone')!;
    // 100 actual + 200 PO remaining; the PO-linked committed expense is counted through the PO only.
    expect(drone.recordedSpendCents).toBe(30000);
    // Account-level spend inside an excluded section is still flagged.
    state = toggle(state, 'grp-btl', true);
    const allExcluded = computeBudget(state.present)!;
    expect(allExcluded.excludedSpendCents).toBe(70000);
    expect(allExcluded.excludedSpendAccountIds).toEqual(['a1']);
    const cost = computeCostReport(state.present, { asOf: '2026-08-31' })!;
    expect(cost.excludedSpendCents).toBe(70000);
    expect(cost.excludedSpendAccountIds).toEqual(['a1']);
    expect(cost.totals.actualAsOfCents + cost.totals.committedCents).toBe(70000);
  });

  it('omits excluded lines from line-detail prints and CSV so rows reconcile with totals', () => {
    const state = toggle(stateOf(makeProject()), 'g-opt', true);
    const model = computeBudget(state.present)!;
    const report = buildBudgetReport(model, { mode: 'lines' })!;
    const lineNames = report.rows.filter(row => row.kind === 'line').map(row => row.cells.name);
    expect(lineNames).toEqual(['Main unit']);
    const csv = exportBudgetCsv(state.present);
    expect(csv).toContain('Main unit');
    expect(csv).not.toContain('Drone');
    expect(csv).not.toContain('Pickup day');
    const accountRow = report.rows.find(row => row.kind === 'account')!;
    expect(accountRow.cells.total).toBe(10000000);
  });

  it('records signed excluded spend and still flags fully refunded lines', () => {
    const p = makeProject();
    p.expenses = [
      makeExpense({ id: 'e1', date: '2026-08-10', lineId: 'drone', accountId: 'a1', amountCents: 10000, status: 'actual' }),
      makeExpense({ id: 'e2', date: '2026-08-11', lineId: 'drone', accountId: 'a1', amountCents: -3000, status: 'actual' }),
    ];
    const state = toggle(stateOf(p), 'g-opt', true);
    let model = computeBudget(state.present)!;
    let drone = flatBudgetLines(model).find(l => l.line.id === 'drone')!;
    expect(drone.recordedSpendCents).toBe(7000);
    expect(model.excludedSpendCents).toBe(7000);
    let cost = computeCostReport(state.present, { asOf: '2026-08-31' })!;
    expect(cost.totals.actualAsOfCents).toBe(7000);
    expect(cost.excludedSpendCents).toBe(7000);
    // Fully refunded: net 0, yet the activity still flags the excluded line.
    p.expenses = [
      makeExpense({ id: 'e1', date: '2026-08-10', lineId: 'drone', accountId: 'a1', amountCents: 10000, status: 'actual' }),
      makeExpense({ id: 'e2', date: '2026-08-11', lineId: 'drone', accountId: 'a1', amountCents: -10000, status: 'actual' }),
    ];
    const refunded = toggle(stateOf(p), 'g-opt', true);
    model = computeBudget(refunded.present)!;
    drone = flatBudgetLines(model).find(l => l.line.id === 'drone')!;
    expect(drone.recordedSpendCents).toBe(0);
    expect(drone.excludedWithSpend).toBe(true);
    expect(model.excludedSpendCents).toBe(0);
    expect(model.excludedSpendLineIds).toEqual(['drone']);
    cost = computeCostReport(refunded.present, { asOf: '2026-08-31' })!;
    expect(cost.excludedSpendLineIds).toEqual(['drone']);
    const costDrone = cost.categories[0].accounts[0].lines.find(row => row.lineId === 'drone')!;
    expect(costDrone.excludedWithSpend).toBe(true);
  });

  it('guards group deletion while excluded in a version and respects locks', () => {
    const p = makeProject();
    let state = toggle(stateOf(p), 'g-opt', true);
    const blocked = analyzeBudgetLibraryDelete(state.present.budget!, 'groups', 'g-opt');
    expect(blocked.blocked).toBe(true);
    expect(blocked.message).toMatch(/exclusions in/i);
    // Locked version refuses exclusion changes; unlock re-enables.
    const versionId = activeBudgetVersion(state.present.budget!)!.id;
    state = reducer(state, { type: 'LOCK_BUDGET_VERSION', payload: { id: versionId, pinned: {} } });
    const locked = toggle(state, 'g-aerial', true);
    expect(locked.present).toBe(state.present);
    state = reducer(state, { type: 'UNLOCK_BUDGET_VERSION', payload: versionId });
    const unlocked = toggle(state, 'g-aerial', true);
    expect(computeBudget(unlocked.present)!.totals.grandTotalCents).toBe(10000000);
    // An inactive version's exclusion also blocks group deletion.
    expect(analyzeBudgetLibraryDelete(state.present.budget!, 'groups', 'g-opt').blocked).toBe(true);
  });

  it('recomputes a print selection without changing the saved estimate', () => {
    const p = makeProject();
    const scoped = computeBudget(p, { filter: { groups: ['g-opt'] } })!;
    expect(scoped.totals.grandTotalCents).toBe(1700000); // drone + pickup
    expect(totalOf(p)).toBe(11700000);
    // A section-scoped selection respects this version's custom exclusions.
    const state = toggle(stateOf(p), 'g-opt', true);
    const scopedAfter = computeBudget(state.present, { filter: { categoryGroups: ['btl'] } })!;
    expect(scopedAfter.totals.grandTotalCents).toBe(10000000);
  });

  it('keeps group summaries for built-in sections and exposes legacy section migration in scenarios', () => {
    const p = makeProject();
    const model = computeBudget(p)!;
    const btl = model.groupSummaries.find(g => g.id === 'grp-btl')!;
    expect(btl.kind).toBe('section');
    expect(btl.rollupKind).toBe('btl');
    expect(btl.excluded).toBe(false);
    expect(btl.subtotalCents).toBe(11700000);
    // Legacy excluded section shows its potential restoration alongside a custom group.
    p.budget!.groups = p.budget!.groups.map(g => (g.id === 'grp-btl' ? { ...g, inBudget: false } : g));
    delete p.budget!.versions[0].excludedSections;
    migrateBudget({ budget: p.budget! });
    const legacy = computeBudget(p)!;
    const btlLegacy = legacy.groupSummaries.find(g => g.id === 'grp-btl')!;
    expect(btlLegacy.excluded).toBe(true);
    expect(btlLegacy.subtotalCents).toBe(0);
    expect(btlLegacy.toggleSubtotalCents).toBe(11700000);
    expect(btlLegacy.toggleLineCount).toBe(3);
    // Custom group lines inside an excluded section aren't double-listed as restorable.
    const preview = planBudgetGroupToggle(p, 'grp-btl')!;
    expect(preview.currentlyExcluded).toBe(true);
    expect(preview.after.grandTotalCents).toBe(11700000);
  });
});
