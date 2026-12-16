import type { BudgetLine, Project } from '../../types';
import type { ComputedBudgetLine } from './calc';
import { computeBudget, flatBudgetLines } from './calc';
import type { ScheduleQuantities } from './scheduleSync';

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

export type BudgetQtyParseResult =
  | { ok: true; qty: number; clampedNegative: boolean }
  | { ok: false; error: string };

export function isBudgetQtyParseError(result: BudgetQtyParseResult): result is { ok: false; error: string } {
  return !result.ok;
}

const QTY_INPUT_PATTERN = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
const QTY_ERROR_BLANK = 'Enter a quantity — use 0 for zero.';
const QTY_ERROR_MALFORMED = 'Enter a plain quantity — for example 12 or 1.5.';

/** Strict quantity parser with an explicit error for the UI. Accepts plain
 *  numbers with at most one decimal point (surrounding whitespace trimmed);
 *  rejects letters, commas, internal spaces, exponents, multiple dots and
 *  trailing junk instead of silently transforming them. A typed negative is
 *  deliberate and clamps to 0 (existing 397 behaviour). */
export function parseBudgetQtyInputResult(raw: string): BudgetQtyParseResult {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: QTY_ERROR_BLANK };
  if (!QTY_INPUT_PATTERN.test(text)) return { ok: false, error: QTY_ERROR_MALFORMED };
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false, error: QTY_ERROR_MALFORMED };
  if (n < 0) return { ok: true, qty: 0, clampedNegative: true };
  return { ok: true, qty: n === 0 ? 0 : n, clampedNegative: false };
}

/** Parse a grid quantity cell into a non-negative finite number, or null when
 *  invalid (the caller keeps the prior effective value). */
export function parseBudgetQtyInput(raw: string): number | null {
  const result = parseBudgetQtyInputResult(raw);
  return result.ok ? result.qty : null;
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
  // Fixed-fee deals charge Rate once: Qty is inactive (always 1).
  if (line.fixedFee === true) return null;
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


/**
 * Preview a line after a hypothetical edit through the ONE budget engine.
 * Used by the Schedule tab's follow/unpin/relink comparison so caps, FX,
 * fringes and adjustments are priced exactly like the saved result — never a
 * second arithmetic path. Pure: works on a shallow copy of the budget.
 */
export function previewBudgetLineQty(
  project: Project,
  versionId: string,
  lineId: string,
  changes: Partial<BudgetLine>,
  quantities?: ScheduleQuantities,
): ComputedBudgetLine | null {
  const budget = project.budget;
  if (!budget) return null;
  const versions = budget.versions.map(version =>
    version.id === versionId
      ? { ...version, lines: version.lines.map(line => (line.id === lineId ? { ...line, ...changes } : line)) }
      : version,
  );
  const model = computeBudget(
    { ...project, budget: { ...budget, versions } },
    { versionId, ...(quantities ? { quantities } : {}) },
  );
  if (!model) return null;
  return flatBudgetLines(model).find(item => item.line.id === lineId) ?? null;
}
