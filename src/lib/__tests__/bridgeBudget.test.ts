import { describe, it, expect } from 'vitest';
import { makeBlankProject } from '../../store/reducer';
import {
  makeBlankBudget,
  makeBudgetAccount,
  makeBudgetCategory,
  makeBudgetLine,
  makeBudgetVersion,
  makeExpense,
  makePurchaseOrder,
} from '../budget/model';
import { computeBudget } from '../budget/calc';
import { buildBudgetSnapshot } from '../bridgeBudget';
import type { Project } from '../../types';

function withBudget(): Project {
  const p = makeBlankProject('Bridge Budget');
  const budget = makeBlankBudget('v01');
  budget.categories = [
    makeBudgetCategory({ id: 'c1', number: '1000', name: 'Above the Line', group: 'atl', sort: 0 }),
    makeBudgetCategory({ id: 'c2', number: '2000', name: 'Below the Line', group: 'btl', sort: 1 }),
  ];
  budget.accounts = [
    makeBudgetAccount({ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }),
    makeBudgetAccount({ id: 'a2', categoryId: 'c2', number: '2100', name: 'Props', sort: 0 }),
  ];
  budget.versions[0].lines = [
    makeBudgetLine({ id: 'l1', accountId: 'a1', description: 'Lead', qty: 2, unit: 'unit-day', rateCents: 50000, multiplier: 1, sort: 0 }),
    makeBudgetLine({ id: 'l2', accountId: 'a1', description: 'Extras', qty: 3, unit: 'unit-each', rateCents: 20000, multiplier: 1.5, sort: 1 }),
    makeBudgetLine({ id: 'l3', accountId: 'a2', description: 'Furniture', qty: 1, unit: 'unit-each', rateCents: 100000, multiplier: 1, sort: 0 }),
  ];
  p.budget = budget;
  p.expenses = [
    makeExpense({ id: 'e1', date: '2026-08-01', description: 'Props run', accountId: 'a2', amountCents: 25000 }),
    makeExpense({ id: 'e2', date: '2026-08-02', description: 'Extra props', accountId: 'a2', amountCents: 15000 }),
  ];
  p.purchaseOrders = [makePurchaseOrder({ id: 'po1', number: 'PO-1001', description: 'Furniture rental', accountId: 'a2', amountCents: 100000 })];
  return p;
}

describe('bridge budget snapshot', () => {
  it('returns null when the project has no budget', () => {
    expect(buildBudgetSnapshot(makeBlankProject('No Budget'))).toBeNull();
  });

  it('defaults to a summary: rollups + totals, no line list / library / expenses', () => {
    const p = withBudget();
    const model = computeBudget(p)!;
    const snap = buildBudgetSnapshot(p)!;
    expect(snap.projectId).toBe(p.id);
    expect(snap.activeVersionId).toBe(p.budget!.activeVersionId);
    expect(snap.versionId).toBe(model.version.id);
    expect(snap.locked).toBe(false);
    expect(snap.versions).toEqual([{ id: model.version.id, name: 'v01', lineCount: 3, locked: false }]);
    expect(snap.totals).toEqual(model.totals);
    expect(snap.lineCount).toBe(3);
    expect(snap.expenseCount).toBe(2);
    expect(snap.purchaseOrderCount).toBe(1);
    expect(snap.categories.map((c) => [c.id, c.accountCount, c.lineCount])).toEqual([
      ['c1', 1, 2],
      ['c2', 1, 1],
    ]);
    expect(snap.categories[0].accounts[0]).toMatchObject({ id: 'a1', number: '1100', name: 'Cast', lineCount: 2 });
    expect('lines' in snap).toBe(false);
    expect('library' in snap).toBe(false);
    expect('expenses' in snap).toBe(false);
    expect('purchaseOrders' in snap).toBe(false);
  });

  it('detail:"lines" returns one explicitly paginated page of computed lines', () => {
    const p = withBudget();
    const first = buildBudgetSnapshot(p, { detail: 'lines', lineLimit: 2 })!;
    expect(first.lines).toBeDefined();
    expect(first.lines!.total).toBe(3);
    expect(first.lines!.offset).toBe(0);
    expect(first.lines!.limit).toBe(2);
    expect(first.lines!.nextOffset).toBe(2);
    expect(first.lines!.items.map((l) => l.id)).toEqual(['l1', 'l2']);
    // Effective values come from computeBudget, not the raw stored line.
    expect(first.lines!.items[1]).toMatchObject({
      id: 'l2',
      accountId: 'a1',
      categoryId: 'c1',
      qty: 3,
      rateCents: 20000,
      multiplier: 1.5,
      linked: false,
      pinned: false,
      included: true,
    });
    expect(first.lines!.items[1].totalCents).toBeGreaterThan(0);

    const second = buildBudgetSnapshot(p, { detail: 'lines', lineLimit: 2, lineOffset: 2 })!;
    expect(second.lines!.items.map((l) => l.id)).toEqual(['l3']);
    expect(second.lines!.nextOffset).toBeNull();
  });

  it('narrows the lines page by categoryId/accountId and rejects unknown ids', () => {
    const p = withBudget();
    const byCat = buildBudgetSnapshot(p, { detail: 'lines', categoryId: 'c2' })!;
    expect(byCat.lines!.total).toBe(1);
    expect(byCat.lines!.items.map((l) => l.id)).toEqual(['l3']);
    const byAccount = buildBudgetSnapshot(p, { detail: 'lines', accountId: 'a1' })!;
    expect(byAccount.lines!.items.map((l) => l.id)).toEqual(['l1', 'l2']);
    expect(byAccount.categories).toHaveLength(2); // summary is still the whole sheet
    expect(() => buildBudgetSnapshot(p, { detail: 'lines', categoryId: 'nope' })).toThrow(/Unknown budget categoryId/);
    expect(() => buildBudgetSnapshot(p, { detail: 'lines', accountId: 'nope' })).toThrow(/Unknown budget accountId/);
  });

  it('reads a named version and rejects an unknown versionId (never silently falls back)', () => {
    const p = withBudget();
    const v2 = makeBudgetVersion({ id: 'v2', name: 'v02 alt' });
    p.budget!.versions.push(v2);
    const snap = buildBudgetSnapshot(p, { versionId: 'v2' })!;
    expect(snap.versionId).toBe('v2');
    expect(snap.versionName).toBe('v02 alt');
    expect(snap.lineCount).toBe(0);
    expect(snap.versions.map((v) => v.lineCount)).toEqual([3, 0]);
    expect(() => buildBudgetSnapshot(p, { versionId: 'missing' })).toThrow(/Unknown budget versionId 'missing'/);
  });

  it('surfaces a locked version and includes opt-in library/expenses pages', () => {
    const p = withBudget();
    p.budget!.versions[0].locked = true;
    const snap = buildBudgetSnapshot(p, { includeLibrary: true, includeExpenses: true, expenseLimit: 1 })!;
    expect(snap.locked).toBe(true);
    expect(snap.library!.units.length).toBeGreaterThan(0);
    expect(snap.library!.currencies.length).toBeGreaterThan(0);
    expect(snap.expenses).toMatchObject({ total: 2, offset: 0, limit: 1, nextOffset: 1 });
    expect(snap.expenses!.items.map((e) => e.id)).toEqual(['e1']);
    expect(snap.purchaseOrders!.map((po) => po.id)).toEqual(['po1']);
    const rest = buildBudgetSnapshot(p, { includeExpenses: true, expenseOffset: 1, expenseLimit: 1 })!;
    expect(rest.expenses!.items.map((e) => e.id)).toEqual(['e2']);
    expect(rest.expenses!.nextOffset).toBeNull();
  });
});
