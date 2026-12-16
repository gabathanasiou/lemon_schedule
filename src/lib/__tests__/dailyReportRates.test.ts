import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project } from '../../types';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { featureBudget } from '../budget/templates';
import { budgetPayRates } from '../dailyReportRates';

/** Minimal project fixture: budget + the people/sources the resolver reads. */
function projectWithBudget(settings?: Parameters<typeof featureBudget>[0]): Project {
  return {
    title: 'Rates Test',
    versions: [],
    activeVersionId: '',
    calendarVersions: [],
    activeCalendarVersionId: '',
    budget: featureBudget(settings),
    castMembers: [{ id: '1', name: 'MARY' }],
    crew: {
      director: [
        { id: 'p1', name: 'JO' },
        { id: 'p2', name: 'SAM' },
      ],
      camera: [{ id: 'p1', name: 'JO' }],
    },
    crewRoles: [
      { key: 'director', label: 'Director' },
      { key: 'camera', label: 'Camera' },
    ],
  } as unknown as Project;
}

function addLine(p: Project, partial: Partial<BudgetLine>): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const accountId = p.budget!.accounts[0].id;
  const line = makeBudgetLine({
    accountId,
    description: 'Crew deal',
    qty: 1,
    unit: 'unit-day',
    rateCents: 50000,
    ...partial,
    sort: version.lines.length,
  });
  version.lines = [...version.lines, line];
  return line;
}

describe('budgetPayRates', () => {
  it('returns the effective direct crew day rate, not the line total', () => {
    const p = projectWithBudget();
    addLine(p, {
      description: 'Director — JO',
      qty: 4,
      multiplier: 2,
      rateCents: 50000,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const lookup = budgetPayRates(p);
    expect(lookup('crew', 'p1', 'director')).toEqual({
      rate: {
        unit: 'day',
        cents: 50000,
        currency: 'USD',
        fx: 1,
        lineId: p.budget!.versions[0].lines[0].id,
        versionId: p.budget!.versions[0].id,
        description: 'Director — JO',
      },
    });
  });

  it('returns a direct cast hourly rate', () => {
    const p = projectWithBudget();
    addLine(p, {
      description: 'Lead cast',
      unit: 'unit-hour',
      rateCents: 7500,
      source: { kind: 'cast', castId: '1' },
    });
    const result = budgetPayRates(p)('cast', '1');
    expect(result.issue).toBeUndefined();
    expect(result.rate).toMatchObject({ unit: 'hour', cents: 7500, currency: 'USD', fx: 1 });
  });

  it('uses effective Rate formulas with decimal money and half-up cents', () => {
    const p = projectWithBudget();
    addLine(p, { rateFormula: '500.25', source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' } });
    addLine(p, {
      unit: 'unit-hour',
      rateFormula: '625.375 / 1',
      source: { kind: 'cast', castId: '1' },
    });
    const lookup = budgetPayRates(p);
    expect(lookup('crew', 'p1', 'director').rate?.cents).toBe(50025);
    expect(lookup('cast', '1').rate?.cents).toBe(62538);
  });

  it('filters crew candidates by roleKey but flags missing roleKey as ambiguous', () => {
    const p = projectWithBudget();
    addLine(p, {
      rateCents: 50000,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    addLine(p, {
      rateCents: 40000,
      source: { kind: 'crewRole', roleKey: 'camera', personId: 'p1' },
    });
    const lookup = budgetPayRates(p);
    expect(lookup('crew', 'p1', 'director').rate?.cents).toBe(50000);
    expect(lookup('crew', 'p1', 'camera').rate?.cents).toBe(40000);
    const both = lookup('crew', 'p1');
    expect(both.rate).toBeUndefined();
    expect(both.issue).toMatch(/multiple|ambiguous/i);
  });

  it('flags multiple linked lines for the same person as ambiguous', () => {
    const p = projectWithBudget();
    const source = { kind: 'crewRole' as const, roleKey: 'director', personId: 'p1' };
    addLine(p, { rateCents: 50000, source });
    addLine(p, { rateCents: 50000, source });
    const result = budgetPayRates(p)('crew', 'p1', 'director');
    expect(result.rate).toBeUndefined();
    expect(result.issue).toMatch(/multiple|ambiguous/i);
  });

  it('never uses a role-only link, even with one person in the role', () => {
    const p = projectWithBudget();
    p.crew = { director: [{ id: 'p1', name: 'JO' }] };
    addLine(p, { rateCents: 50000, source: { kind: 'crewRole', roleKey: 'director' } });
    for (const result of [
      budgetPayRates(p)('crew', 'p1', 'director'),
      budgetPayRates(p)('crew', 'p1'),
    ]) {
      expect(result.rate).toBeUndefined();
      expect(result.issue).toMatch(/role/i);
    }
  });

  it('never treats zero as a payable rate (stored or explicit override)', () => {
    const p = projectWithBudget();
    addLine(p, { rateCents: 0, source: { kind: 'cast', castId: '1' } });
    const zero = budgetPayRates(p)('cast', '1');
    expect(zero.rate).toBeUndefined();
    expect(zero.issue).toMatch(/zero/i);

    const q = projectWithBudget();
    addLine(q, {
      rateCents: 50000,
      rateOverride: 0,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const overridden = budgetPayRates(q)('crew', 'p1', 'director');
    expect(overridden.rate).toBeUndefined();
    expect(overridden.issue).toMatch(/zero/i);
  });

  it('rejects lump sums and weekly units (not an hour/day basis)', () => {
    const p = projectWithBudget();
    addLine(p, {
      unit: 'unit-flat',
      rateCents: 1000000,
      source: { kind: 'cast', castId: '1' },
    });
    const flat = budgetPayRates(p)('cast', '1');
    expect(flat.rate).toBeUndefined();
    expect(flat.issue).toMatch(/hourly or daily/i);

    const q = projectWithBudget();
    addLine(q, {
      unit: 'unit-week',
      rateCents: 250000,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const weekly = budgetPayRates(q)('crew', 'p1', 'director');
    expect(weekly.rate).toBeUndefined();
    expect(weekly.issue).toMatch(/hourly or daily/i);
  });

  it('flags formula errors and missing FX, but returns valid FX', () => {
    const broken = projectWithBudget();
    addLine(broken, {
      rateFormula: 'UNKNOWN + 1',
      source: { kind: 'cast', castId: '1' },
    });
    const error = budgetPayRates(broken)('cast', '1');
    expect(error.rate).toBeUndefined();
    expect(error.issue).toMatch(/#REF!/);

    const missingFx = projectWithBudget();
    addLine(missingFx, {
      currency: 'EUR',
      rateCents: 45000,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const fxIssue = budgetPayRates(missingFx)('crew', 'p1', 'director');
    expect(fxIssue.rate).toBeUndefined();
    expect(fxIssue.issue).toMatch(/Missing FX rate for EUR/);

    const withFx = projectWithBudget();
    withFx.budget!.currencies = withFx.budget!.currencies.map(c =>
      c.code === 'EUR' ? { ...c, rateToBase: 1.25 } : c);
    addLine(withFx, {
      currency: 'EUR',
      rateCents: 45000,
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const foreign = budgetPayRates(withFx)('crew', 'p1', 'director');
    expect(foreign.issue).toBeUndefined();
    expect(foreign.rate).toMatchObject({ cents: 45000, currency: 'EUR', fx: 1.25 });

    const overrideFx = projectWithBudget();
    overrideFx.budget!.currencies = overrideFx.budget!.currencies.map(c =>
      c.code === 'GBP' ? { ...c, rateToBase: 1.4 } : c);
    addLine(overrideFx, {
      currency: 'GBP',
      fxRate: 1.3,
      rateCents: 30000,
      source: { kind: 'cast', castId: '1' },
    });
    expect(budgetPayRates(overrideFx)('cast', '1').rate).toMatchObject({ currency: 'GBP', fx: 1.3 });
  });

  it('reports no budget / no linked rate without inventing one', () => {
    const noBudget = budgetPayRates({ versions: [], calendarVersions: [] } as unknown as Project)('crew', 'p1');
    expect(noBudget.rate).toBeUndefined();
    expect(noBudget.issue).toMatch(/budget/i);

    const p = projectWithBudget();
    addLine(p, {
      rateCents: 80000,
      source: { kind: 'cast', castId: '1' },
    });
    const missing = budgetPayRates(p)('crew', 'p1', 'director');
    expect(missing.rate).toBeUndefined();
    expect(missing.issue).toMatch(/no linked budget rate/i);
  });

  it('matches a person across all held roles when given a role list', () => {
    const p = projectWithBudget();
    addLine(p, {
      rateCents: 65000,
      source: { kind: 'crewRole', roleKey: 'camera', personId: 'p1' },
    });
    const lookup = budgetPayRates(p);
    expect(lookup('crew', 'p1', ['director', 'camera']).rate?.cents).toBe(65000);
    expect(lookup('crew', 'p1', ['director']).issue).toMatch(/no linked budget rate/i);
    // A role-only line for one of the person's roles still warns, while an
    // unrelated role-only line does not.
    addLine(p, {
      rateCents: 40000,
      source: { kind: 'crewRole', roleKey: 'director' },
    });
    expect(lookup('crew', 'p1', ['director', 'camera']).rate?.cents).toBe(65000);
    expect(lookup('crew', 'p2', ['camera']).issue).toMatch(/no linked budget rate/i);
  });

  it('is pure — resolving never rewrites the project or budget lines', () => {
    const p = projectWithBudget();
    addLine(p, {
      rateCents: 50000,
      rateFormula: '500',
      source: { kind: 'crewRole', roleKey: 'director', personId: 'p1' },
    });
    const before = JSON.stringify(p);
    const lookup = budgetPayRates(p);
    expect(lookup('crew', 'p1', 'director').rate?.cents).toBe(50000);
    expect(lookup('crew', 'p1', 'director').rate?.cents).toBe(50000);
    expect(JSON.stringify(p)).toBe(before);
  });
});
