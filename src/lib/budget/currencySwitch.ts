import type { BudgetCurrency, BudgetLine } from '../../types';
import { DEFAULT_BUDGET_SETTINGS, currencySymbolFor } from './model';

/**
 * Base-currency switch plan (RM-423). Library rates are `base units per 1
 * foreign unit`; a base change rebases known FX from the saved new-base rate
 * (old base is always implicitly 1, even when its saved rate is blank/bad),
 * clears rates when no usable cross exists, and never converts line amounts.
 */

export interface BaseCurrencySwitchImpact {
  totalLines: number;
  unassignedLines: number;
  oldBaseLines: number;
  newBaseLines: number;
  foreignLines: number;
  perLineFxOverrides: number;
  missingRateLines: number;
}

export interface BaseCurrencySwitchPlan {
  from: string;
  to: string;
  toSymbol: string;
  currencies: BudgetCurrency[];
  /** Old-base units per 1 new-base unit, when a saved rate made it known. */
  crossRate: number | null;
  /** Stored rates lost (no usable cross, invalid value, or nonfinite result). */
  cleared: string[];
  impact: BaseCurrencySwitchImpact;
}

function isUsableRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function formatRate(value: number): string {
  return String(Number(value.toPrecision(6)));
}

function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}

/** Pure preview + result of switching the base currency. Never mutates inputs,
 *  rounds stored rates, or reads any stored line amount. */
export function planBaseCurrencySwitch(
  currencies: BudgetCurrency[] | undefined,
  lines: BudgetLine[] | undefined,
  fromCode: string,
  toCode: string,
): BaseCurrencySwitchPlan {
  const rawFrom = fromCode || DEFAULT_BUDGET_SETTINGS.currency;
  const rawTo = toCode || rawFrom;
  const fromKey = rawFrom.toUpperCase();
  const toKey = rawTo.toUpperCase();
  const list = (currencies || []).map(c => ({ ...c }));
  const toRow = list.find(c => c.code.toUpperCase() === toKey);
  const to = toRow?.code || rawTo;
  const sameBase = fromKey === toKey;
  const crossRate = !sameBase && toRow && isUsableRate(toRow.rateToBase) ? toRow.rateToBase : null;
  const cleared: string[] = [];

  const next = sameBase
    ? list.map(c => (c.code.toUpperCase() === toKey && c.rateToBase !== 1 ? { ...c, rateToBase: 1 } : c))
    : list.map(c => {
      const key = c.code.toUpperCase();
      if (key === toKey) return { ...c, rateToBase: 1 };
      const source = key === fromKey ? 1 : c.rateToBase;
      const derived = crossRate != null && isUsableRate(source) ? source / crossRate : NaN;
      if (isUsableRate(derived)) return { ...c, rateToBase: derived };
      if (c.rateToBase !== undefined || key === fromKey) cleared.push(c.code);
      return { ...c, rateToBase: undefined };
    });
  if (!sameBase && !toRow) next.push({ code: to, symbol: '', rateToBase: 1 });

  const byCode = new Map(next.map(c => [c.code.toUpperCase(), c]));
  const impact: BaseCurrencySwitchImpact = {
    totalLines: 0, unassignedLines: 0, oldBaseLines: 0, newBaseLines: 0,
    foreignLines: 0, perLineFxOverrides: 0, missingRateLines: 0,
  };
  for (const line of lines || []) {
    impact.totalLines++;
    const explicit = (line.currency || '').trim();
    const explicitKey = explicit.toUpperCase();
    const lineKey = explicitKey || toKey;
    if (!explicit) impact.unassignedLines++;
    else if (explicitKey === fromKey) impact.oldBaseLines++;
    else if (explicitKey === toKey) impact.newBaseLines++;
    else impact.foreignLines++;
    if (isUsableRate(line.fxRate)) {
      impact.perLineFxOverrides++;
    } else if (lineKey !== toKey && !isUsableRate(byCode.get(lineKey)?.rateToBase)) {
      impact.missingRateLines++;
    }
  }

  return {
    from: rawFrom, to, toSymbol: currencySymbolFor(to, next),
    currencies: next, crossRate, cleared, impact,
  };
}

/** Concise confirmation copy: exact FX/data effects without enumerating rows. */
export function describeBaseCurrencySwitch(plan: BaseCurrencySwitchPlan): string {
  const from = plan.from.toUpperCase();
  const to = plan.to.toUpperCase();
  const ik = plan.impact;
  const out: string[] = ['Line amounts are not converted.'];
  if (plan.crossRate != null) {
    out.push(
      `FX rates are rebased against ${to} using the saved ${to} rate (1 ${to} = ${formatRate(plan.crossRate)} ${from})`
      + `${plan.cleared.length > 0 ? `; ${plural(plan.cleared.length, 'invalid rate')} cleared` : ''}.`,
    );
    if (plan.crossRate === 1) {
      out.push(`${to} is saved at 1 ${from} — cancel if that is an old placeholder, not an intentional parity.`);
    }
  } else {
    out.push(
      `No usable saved ${to} rate, so ${plan.cleared.length > 0
        ? `${plural(plan.cleared.length, 'FX rate')} will be cleared`
        : 'foreign rates stay blank'}; ${to} becomes 1. Enter rates or Sync rates before relying on foreign lines.`,
    );
  }
  if (ik.totalLines === 0) {
    out.push('No budget lines use these currencies yet.');
    return out.join('\n');
  }
  const parts: string[] = [];
  if (ik.unassignedLines) parts.push(`${ik.unassignedLines} unassigned → ${to}`);
  if (ik.oldBaseLines) parts.push(`${ik.oldBaseLines} in ${from}`);
  if (ik.newBaseLines) parts.push(`${ik.newBaseLines} already in ${to}`);
  if (ik.foreignLines) parts.push(`${ik.foreignLines} other currency`);
  if (parts.length) out.push(`All versions (${plural(ik.totalLines, 'line')}): ${parts.join(', ')}.`);
  if (ik.perLineFxOverrides) out.push(`${plural(ik.perLineFxOverrides, 'line')} with per-line FX kept as entered.`);
  if (ik.missingRateLines) out.push(`${plural(ik.missingRateLines, 'line')} will show “Missing FX rate” (count 0).`);
  return out.join('\n');
}
