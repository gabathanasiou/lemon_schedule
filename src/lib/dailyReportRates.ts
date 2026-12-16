import type {
  Budget, BudgetLine, BudgetSettings, BudgetUnit, MoneyCents, Project,
} from '../types';
import { computeBudget, flatBudgetLines } from './budget/calc';
import { DEFAULT_BUDGET_UNITS } from './budget/model';
import { isStaleCastPayLine } from './payCastIdentity';
import type { PayRate } from './payTypes';

/**
 * Resolve one person's Budget rate for the Daily Production Report (plan §7).
 *
 * Rate source is the single, unambiguous Budget line linked DIRECTLY to the
 * person (`crewRole` with a `personId`, or `cast`) on an hour/day basis. The
 * effective Rate from `computeBudget` is used — never a line total, a
 * multiplier/cap-derived amount, a role-only link, or free-text booking data.
 * Missing, zero, formula-broken, missing-FX and ambiguous sources return an
 * `issue` and no rate: a zero is never assumed to be a payable rate and a
 * missing rate is never assumed to be intentional unpaid work. Pure/read-only;
 * resolving never rewrites the budget or a person's profile.
 */

export type BudgetPayRateLookup = (
  kind: 'crew' | 'cast',
  personId: string,
  roleKey?: string | readonly string[],
) => { rate?: PayRate; issue?: string };

type PayRateBasis = 'hour' | 'day';

function payRateUnitOf(units: readonly BudgetUnit[], line: BudgetLine): PayRateBasis | undefined {
  const unit = units.find(u => u.id === line.unit);
  if (!unit || unit.type !== 'time') return undefined;
  if (unit.id === 'unit-hour') return 'hour';
  if (unit.id === 'unit-day') return 'day';
  const name = (unit.name || '').trim().toLowerCase();
  if (name === 'hour' || name === 'hours') return 'hour';
  if (name === 'day' || name === 'days') return 'day';
  return undefined;
}

function roleListOf(roleKey: string | readonly string[] | undefined): string[] | null {
  if (roleKey == null) return null;
  const list = typeof roleKey === 'string' ? [roleKey] : [...roleKey];
  const cleaned = list.map(role => role.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : null;
}

function matchesPerson(
  project: Project,
  versionId: string,
  line: BudgetLine,
  kind: 'crew' | 'cast',
  personId: string,
  roleKey?: string | readonly string[],
): boolean {
  const source = line.source;
  if (kind === 'crew') {
    const roles = roleListOf(roleKey);
    return source?.kind === 'crewRole'
      && source.personId === personId
      && (!roles || (!!source.roleKey && roles.includes(source.roleKey)));
  }
  if (source?.kind !== 'cast' || source.castId !== personId) return false;
  // A retired cast identity's Budget link is never live pay for whoever now
  // holds the recycled Board ID (including links frozen in locked versions).
  return !isStaleCastPayLine(project, versionId, line);
}

function effectiveFx(
  budget: Budget,
  settings: BudgetSettings,
  line: BudgetLine,
): { currency: string; fx: number } {
  const currency = line.currency || settings.currency || 'USD';
  let fx = 1;
  if (line.fxRate != null && line.fxRate > 0) fx = line.fxRate;
  else if (currency !== (settings.currency || 'USD')) {
    const info = (budget.currencies || []).find(c => c.code === currency);
    fx = info?.rateToBase != null && info.rateToBase > 0 ? info.rateToBase : 0;
  }
  return { currency, fx };
}

export function budgetPayRates(project: Project): BudgetPayRateLookup {
  const model = computeBudget(project);
  if (!model) return () => ({ issue: 'No Budget in this project' });

  const units = model.budget.units?.length ? model.budget.units : DEFAULT_BUDGET_UNITS;
  const computed = flatBudgetLines(model);
  const computedIds = new Set(computed.map(c => c.line.id));

  const versionId = model.version.id;
  return (kind, personId, roleKey) => {
    const direct = computed.filter(c =>
      matchesPerson(project, versionId, c.line, kind, personId, roleKey));
    const candidates = direct.filter(c => payRateUnitOf(units, c.line) !== undefined);

    if (candidates.length > 1) {
      return { issue: 'Multiple linked Budget lines match this person — ambiguous' };
    }

    if (candidates.length === 1) {
      const item = candidates[0];
      const line = item.line;
      const rateCents: MoneyCents = item.rateCents;
      if (item.errors.length > 0) return { issue: item.errors.join('; ') };
      if (!Number.isFinite(rateCents) || !Number.isSafeInteger(rateCents) || rateCents <= 0) {
        return {
          issue: rateCents === 0
            ? 'Linked Budget rate is zero — not a payable rate'
            : 'Linked Budget rate is not a positive amount',
        };
      }
      const { currency, fx } = effectiveFx(model.budget, model.settings, line);
      if (!Number.isFinite(fx) || fx <= 0) return { issue: `Missing FX rate for ${currency}` };
      return {
        rate: {
          unit: payRateUnitOf(units, line)!,
          cents: rateCents,
          currency,
          fx,
          lineId: line.id,
          versionId: model.version.id,
          description: line.description,
        },
      };
    }

    if (direct.length > 0) {
      return { issue: 'Linked Budget line is not an hourly or daily rate' };
    }

    if (kind === 'crew') {
      const roles = roleListOf(roleKey);
      const roleOnly = model.version.lines.some(line =>
        line.source?.kind === 'crewRole'
        && !line.source.personId
        && (!roles || (!!line.source.roleKey && roles.includes(line.source.roleKey))));
      if (roleOnly) return { issue: 'Budget only links this role, not an individual' };
    }

    const dropped = model.version.lines.filter(line =>
      !computedIds.has(line.id)
      && matchesPerson(project, versionId, line, kind, personId, roleKey)
      && payRateUnitOf(units, line) !== undefined);
    if (dropped.length > 0) {
      const message = dropped
        .map(line => model.errors.find(e => e.lineId === line.id)?.message)
        .filter((msg): msg is string => !!msg)
        .join('; ');
      return { issue: message || 'Linked Budget line is invalid' };
    }

    if (kind === 'cast') {
      const stale = model.version.lines.some(line =>
        line.source?.kind === 'cast'
        && line.source.castId === personId
        && isStaleCastPayLine(project, versionId, line));
      if (stale) {
        return {
          issue: 'Linked Budget cast line belongs to a previous cast identity — review the link',
        };
      }
    }

    return { issue: 'No linked Budget rate for this person' };
  };
}
