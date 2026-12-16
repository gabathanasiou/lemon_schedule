import type { BudgetFringe, BudgetLine, BudgetUnit } from '../../types';
import { convertUnitQuantity } from './unitConversion';

/** Half-up rounding to the cent — the ONE rounding rule (lines only). */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5);
}

export interface FringeApplication {
  fringe: BudgetFringe;
  cents: number;
  /** Set when a fixed-per-unit basis conversion could not be made. */
  error?: string;
}

function groupsMatch(fringe: BudgetFringe, line: BudgetLine): boolean {
  if (!fringe.groups || fringe.groups.length === 0) return false;
  const lineGroups = line.groups || [];
  return fringe.groups.some(g => lineGroups.includes(g));
}

/** A fringe applies when the line names it OR shares one of its groups. */
export function fringeApplies(fringe: BudgetFringe, line: BudgetLine): boolean {
  return (line.fringes || []).includes(fringe.id) || groupsMatch(fringe, line);
}

export function fringesForLine(line: BudgetLine, fringes: BudgetFringe[]): BudgetFringe[] {
  return fringes.filter(f => fringeApplies(f, line));
}

/** Effective pricing context passed by calc.ts (and preview parity). */
export interface FringeLineContext {
  /** Resolved effective Qty (after fixed-fee/conversion rules). */
  effectiveQty?: number;
  /** Resolved effective Mult. */
  effectiveMult?: number;
  /** True when the line is a fixed-fee deal (Qty/Mult inactive = 1). */
  fixedFee?: boolean;
  units?: readonly BudgetUnit[];
}

/**
 * Fringe amount for one line. `rangeBaseCents` is the shared base when lines
 * share a `fringeRangeId` (percent fringes then apply ONCE over the range sum,
 * attached to the first line); `isRangeAnchor` says whether this line owns it.
 * With `context`, a fixed-per-unit fringe with its own `basisUnit` converts
 * effective Qty × Mult once into that time unit; an unspecified basis keeps
 * the legacy per-line-unit rule. Failure returns 0 with `context` errors
 * surfaced by `computeLineFringes`.
 */
export function fringeCentsForLine(
  fringe: BudgetFringe,
  line: BudgetLine,
  localBaseCents: number,
  rangeBaseCents?: number,
  isRangeAnchor = true,
  context?: FringeLineContext,
): number {
  if (fringe.calc === 'fixedPerUnit') {
    if (fringe.basisUnit) {
      const qty = context?.fixedFee ? 1 : (context?.effectiveQty ?? line.qty);
      const mult = context?.fixedFee ? 1 : (context?.effectiveMult ?? line.multiplier);
      const converted = convertUnitQuantity(qty * mult, line.unit, fringe.basisUnit, context?.units);
      if (!converted.ok || converted.value == null) return 0;
      return roundHalfUp((fringe.amountCents || 0) * converted.value);
    }
    if (context?.fixedFee) return roundHalfUp(fringe.amountCents || 0);
    return roundHalfUp((fringe.amountCents || 0) * line.qty * line.multiplier);
  }
  if (fringe.calc === 'flat') {
    return roundHalfUp(fringe.amountCents || 0);
  }
  if (!isRangeAnchor) return 0;
  const base = rangeBaseCents != null ? rangeBaseCents : localBaseCents;
  const cut = fringe.cutoffCents != null ? Math.min(base, fringe.cutoffCents) : base;
  return roundHalfUp((cut * (fringe.percent || 0)) / 100);
}

export interface LineFringeResult {
  items: FringeApplication[];
  cents: number;
  errors: string[];
}

/** Fringe breakdown for every applicable fringe on a line. */
export function computeLineFringes(
  line: BudgetLine,
  localBaseCents: number,
  fringes: BudgetFringe[],
  rangeBaseCents?: number,
  isRangeAnchor = true,
  context?: FringeLineContext,
): LineFringeResult {
  const items: FringeApplication[] = [];
  const errors: string[] = [];
  let cents = 0;
  for (const fringe of fringesForLine(line, fringes)) {
    let error: string | undefined;
    if (fringe.calc === 'fixedPerUnit' && fringe.basisUnit && context) {
      const qty = context.fixedFee ? 1 : (context.effectiveQty ?? line.qty);
      const mult = context.fixedFee ? 1 : (context.effectiveMult ?? line.multiplier);
      const converted = convertUnitQuantity(qty * mult, line.unit, fringe.basisUnit, context.units);
      if (!converted.ok) {
        error = `Fringe “${fringe.name}”: ${converted.error}`;
        errors.push(error);
      }
    }
    const amount = fringeCentsForLine(fringe, line, localBaseCents, rangeBaseCents, isRangeAnchor, context);
    items.push({ fringe, cents: amount, ...(error ? { error } : {}) });
    cents += amount;
  }
  return { items, cents, errors };
}

/** Range totals for percent fringes: lines sharing `fringeRangeId`. */
export function fringeRangeBases(lines: { line: BudgetLine; localBaseCents: number }[]): Map<string, number> {
  const sums = new Map<string, number>();
  for (const { line, localBaseCents } of lines) {
    if (!line.fringeRangeId) continue;
    sums.set(line.fringeRangeId, (sums.get(line.fringeRangeId) || 0) + localBaseCents);
  }
  return sums;
}
