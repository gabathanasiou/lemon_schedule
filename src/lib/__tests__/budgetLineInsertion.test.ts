import { describe, it, expect } from 'vitest';
import type { BudgetLine } from '../../types';
import { nextBudgetLineSort, planBudgetLineInsertBelow } from '../budget/lineInsertion';
import { pickBudgetRowAfterDelete } from '../budget/lineSelection';

function line(id: string, accountId: string, sort: number): BudgetLine {
  return {
    id,
    accountId,
    description: id,
    qty: 1,
    unit: 'unit-flat',
    rateCents: 0,
    multiplier: 1,
    sort,
  };
}

function orderAfterInsert(
  lines: BudgetLine[],
  accountId: string,
  anchorLineId: string,
  newId: string,
): string[] {
  const plan = planBudgetLineInsertBelow(lines, accountId, anchorLineId)!;
  expect(plan).toBeTruthy();
  const updated = lines.map(item => {
    const update = plan.sortUpdates.find(u => u.id === item.id);
    return update ? { ...item, sort: update.sort } : item;
  });
  const withNew = [...updated, line(newId, accountId, plan.sort)];
  return withNew
    .filter(item => item.accountId === accountId)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.sort - b.item.sort || a.index - b.index)
    .map(entry => entry.item.id);
}

describe('budget line insertion (RM-436)', () => {
  it('nextBudgetLineSort appends after the current maximum', () => {
    const lines = [line('a', 'acc1', 0), line('b', 'acc1', 2), line('x', 'acc2', 99)];
    expect(nextBudgetLineSort(lines, 'acc1')).toBe(3);
    expect(nextBudgetLineSort(lines, 'acc2')).toBe(100);
    expect(nextBudgetLineSort(lines, 'missing')).toBe(0);
  });

  it('inserts a middle line immediately below its anchor in the same account', () => {
    const lines = [
      line('alpha', 'acc1', 0),
      line('bravo', 'acc1', 1),
      line('charlie', 'acc1', 2),
      line('other', 'acc2', 0),
    ];
    expect(orderAfterInsert(lines, 'acc1', 'bravo', 'new')).toEqual(['alpha', 'bravo', 'new', 'charlie']);
    const plan = planBudgetLineInsertBelow(lines, 'acc1', 'bravo')!;
    expect(plan.sort).toBe(1.5);
    expect(plan.sortUpdates).toEqual([]);
    expect(nextBudgetLineSort(lines, 'acc1')).toBe(3);
  });

  it('inserts after the last line of the account', () => {
    const lines = [line('alpha', 'acc1', 0), line('bravo', 'acc1', 1)];
    const plan = planBudgetLineInsertBelow(lines, 'acc1', 'bravo')!;
    expect(plan).toEqual({ sort: 2, sortUpdates: [] });
    expect(orderAfterInsert(lines, 'acc1', 'bravo', 'new')).toEqual(['alpha', 'bravo', 'new']);
  });

  it('renumbers siblings when equal sorts leave no representable gap', () => {
    const lines = [
      line('alpha', 'acc1', 0),
      line('bravo', 'acc1', 0),
      line('charlie', 'acc1', 0),
      line('other', 'acc2', 0),
    ];
    const plan = planBudgetLineInsertBelow(lines, 'acc1', 'alpha')!;
    expect(plan.sort).toBe(1);
    expect(plan.sortUpdates).toEqual([
      { id: 'bravo', sort: 2 },
      { id: 'charlie', sort: 3 },
    ]);
    expect(orderAfterInsert(lines, 'acc1', 'alpha', 'new')).toEqual(['alpha', 'new', 'bravo', 'charlie']);
    expect(orderAfterInsert(lines, 'acc2', 'other', 'otherNew')).toEqual(['other', 'otherNew']);
  });

  it('returns null when locked or when the anchor is not in the account', () => {
    const lines = [line('alpha', 'acc1', 0)];
    expect(planBudgetLineInsertBelow(lines, 'acc1', 'alpha', { locked: true })).toBeNull();
    expect(planBudgetLineInsertBelow(lines, 'acc1', 'missing')).toBeNull();
    expect(planBudgetLineInsertBelow(lines, 'acc2', 'alpha')).toBeNull();
  });
});

describe('budget selection after line deletion (RM-436)', () => {
  const rows = [
    { key: 'cat:cat1', kind: 'category' },
    { key: 'acc:acc1', kind: 'account', accId: 'acc1' },
    { key: 'line:a', kind: 'line', accId: 'acc1' },
    { key: 'line:b', kind: 'line', accId: 'acc1' },
    { key: 'line:c', kind: 'line', accId: 'acc1' },
    { key: 'acc:acc2', kind: 'account', accId: 'acc2' },
    { key: 'line:other', kind: 'line', accId: 'acc2' },
  ];
  const afterDelete = (deletedKey: string) => rows.filter(row => row.key !== deletedKey);

  it('selects the next visible line in the same account', () => {
    const deletedKey = 'line:b';
    expect(pickBudgetRowAfterDelete({
      beforeRows: rows,
      afterRows: afterDelete(deletedKey),
      deletedKey,
      accountId: 'acc1',
    })).toBe('line:c');
  });

  it('falls back to the previous line when the last line of the account is deleted', () => {
    const deletedKey = 'line:c';
    expect(pickBudgetRowAfterDelete({
      beforeRows: rows,
      afterRows: afterDelete(deletedKey),
      deletedKey,
      accountId: 'acc1',
    })).toBe('line:b');
  });

  it('falls back to the account heading when the account has no lines left, then nearest row', () => {
    const onlyLineRows = [
      { key: 'cat:cat1', kind: 'category' },
      { key: 'acc:acc1', kind: 'account', accId: 'acc1' },
      { key: 'line:only', kind: 'line', accId: 'acc1' },
    ];
    const deletedKey = 'line:only';
    const after = [{ key: 'cat:cat1', kind: 'category' }, { key: 'acc:acc1', kind: 'account', accId: 'acc1' }];
    expect(pickBudgetRowAfterDelete({
      beforeRows: onlyLineRows,
      afterRows: after,
      deletedKey,
      accountId: 'acc1',
    })).toBe('acc:acc1');
    expect(pickBudgetRowAfterDelete({
      beforeRows: onlyLineRows,
      afterRows: [{ key: 'cat:cat1', kind: 'category' }],
      deletedKey,
      accountId: 'acc1',
    })).toBe('cat:cat1');
    expect(pickBudgetRowAfterDelete({
      beforeRows: onlyLineRows,
      afterRows: [],
      deletedKey,
      accountId: 'acc1',
    })).toBeNull();
  });
});
