export interface BudgetSelectionRowRef {
  key: string;
  kind: string;
  /** Owning account (lines only) — deletion focus stays in this account. */
  accId?: string;
}

export interface BudgetDeleteSelectionInput {
  /** Visible rows before the delete, in display order. */
  beforeRows: readonly BudgetSelectionRowRef[];
  /** Visible rows after the delete, in display order. */
  afterRows: readonly BudgetSelectionRowRef[];
  /** Row key of the deleted line (`line:<id>`). */
  deletedKey: string;
  /** Account of the deleted line. */
  accountId?: string;
}

/**
 * Pick the row that should take focus after a line deletion:
 * next visible line in the same account → previous line in that account →
 * the account heading → nearest remaining visible row. Null when no rows remain.
 */
export function pickBudgetRowAfterDelete({
  beforeRows,
  afterRows,
  deletedKey,
  accountId,
}: BudgetDeleteSelectionInput): string | null {
  if (afterRows.length === 0) return null;
  const afterKeys = new Set(afterRows.map(row => row.key));
  const deletedIndex = beforeRows.findIndex(row => row.key === deletedKey);
  if (deletedIndex >= 0) {
    for (let i = deletedIndex + 1; i < beforeRows.length; i++) {
      const row = beforeRows[i];
      if (row.kind === 'line' && row.accId === accountId && afterKeys.has(row.key)) return row.key;
    }
    for (let i = deletedIndex - 1; i >= 0; i--) {
      const row = beforeRows[i];
      if (row.kind === 'line' && row.accId === accountId && afterKeys.has(row.key)) return row.key;
    }
  }
  if (accountId) {
    const accountKey = `acc:${accountId}`;
    if (afterKeys.has(accountKey)) return accountKey;
  }
  if (deletedIndex >= 0) {
    const clamped = Math.min(deletedIndex, afterRows.length - 1);
    return afterRows[clamped]?.key ?? null;
  }
  return afterRows[0]?.key ?? null;
}
