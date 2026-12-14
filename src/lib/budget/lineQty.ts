import type { BudgetLine } from '../../types';
import type { ComputedBudgetLine } from './calc';

/**
 * The ONE quantity write/read seam for the sheet and the line modal
 * (roadmap 397). Display always reads the effective quantity from
 * `computeBudget`; edits always go through `commitBudgetLineQty`.
 */

export type BudgetQtyMode = 'formula' | 'linked' | 'pinned' | 'manual';

export interface BudgetQtyState {
  mode: BudgetQtyMode;
  /** Effective quantity charged by `computeBudget` (never the stored snapshot). */
  qty: number;
  /** Schedule quantity when the line carries a schedule source. */
  scheduleQty?: number;
}

/** Read state from the canonical computed line — never re-derive quantity or
 *  schedule values in the UI. */
export function budgetQtyState(
  line: BudgetLine,
  computed: Pick<ComputedBudgetLine, 'qty' | 'scheduleQty'>,
): BudgetQtyState {
  const mode: BudgetQtyMode = line.qtyFormula
    ? 'formula'
    : !line.source
      ? 'manual'
      : line.qtyOverride != null
        ? 'pinned'
        : 'linked';
  return {
    mode,
    qty: computed.qty,
    ...(line.source ? { scheduleQty: computed.scheduleQty ?? 0 } : {}),
  };
}

export interface CommitBudgetLineQtyOptions {
  readOnly?: boolean;
  locked?: boolean;
}

/** Parse a grid quantity cell into a non-negative finite number, or null when
 *  invalid (the caller keeps the prior effective value). */
export function parseBudgetQtyInput(raw: string): number | null {
  const cleaned = String(raw ?? '').replace(/[^0-9.\-]/g, '');
  if (!cleaned.trim()) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, n);
}

/**
 * The ONE quantity commit path (grid + line modal).
 *
 * - Linked lines (following OR already pinned) ALWAYS write `qtyOverride`, so a
 *   second edit updates the pin instead of writing an inert stored `qty`.
 * - Unlinked lines write `qty` (clearing any stray override).
 * - Formula lines derive quantity from `qtyFormula`; never store an inert edit.
 * - Zero is a real value; locked/read-only/no-op/invalid commits return null.
 */
export function commitBudgetLineQty(
  line: BudgetLine,
  qty: number | null,
  options: CommitBudgetLineQtyOptions = {},
): Partial<BudgetLine> | null {
  if (options.readOnly || options.locked) return null;
  if (qty == null || !Number.isFinite(qty)) return null;
  const next = Math.max(0, qty);
  // calc.ts gives qtyFormula precedence over source and overrides.
  if (line.qtyFormula) return null;
  if (line.source) {
    if (line.qtyOverride === next) return null;
    return { qtyOverride: next };
  }
  if (line.qty === next && line.qtyOverride == null) return null;
  return line.qtyOverride == null ? { qty: next } : { qty: next, qtyOverride: undefined };
}
