import { describe, expect, it } from 'vitest';
import type { Project } from '../../../../../types';
import type { PaySettings } from '../../../../../lib/payTypes';
import { activeBudgetVersion, makeBudgetLine } from '../../../../../lib/budget/model';
import { featureBudget } from '../../../../../lib/budget/templates';
import { buildAgreementTargets, linkedBudgetRateOf } from '../AgreementModel';

const project = {
  title: 'Roles',
  versions: [],
  calendarVersions: [],
  crewRoles: [
    { key: 'director', label: 'Director' },
    { key: 'camera', label: 'Camera' },
  ],
  crew: {
    director: [{ id: 'p1', name: 'JO' }],
    camera: [{ id: 'p1', name: 'JO' }],
  },
} as unknown as Project;

function projectWithBudget(): Project {
  return {
    ...project,
    budget: featureBudget(),
  } as unknown as Project;
}

const settings = { profiles: [] } as unknown as PaySettings;

describe('AgreementModel crew roles', () => {
  it('collects every role a person holds on one target', () => {
    const targets = buildAgreementTargets(project, settings);
    const jo = targets.filter(t => t.settingsKey === 'crew:p1');
    expect(jo).toHaveLength(1);
    expect(jo[0].roleKeys).toEqual(['director', 'camera']);
  });

  it('resolves a linked Budget line under any of the person’s roles', () => {
    const withBudget = projectWithBudget();
    const version = activeBudgetVersion(withBudget.budget)!;
    version.lines = [...version.lines, makeBudgetLine({
      accountId: withBudget.budget!.accounts[0].id,
      description: 'Camera day',
      qty: 1,
      unit: 'unit-day',
      rateCents: 50000,
      sort: version.lines.length,
      source: { kind: 'crewRole', roleKey: 'camera', personId: 'p1' },
    })];
    const target = buildAgreementTargets(withBudget, settings).find(t => t.settingsKey === 'crew:p1');
    expect(target).toBeDefined();
    const linked = linkedBudgetRateOf(withBudget, target!);
    expect(linked?.issue).toBeUndefined();
    expect(linked?.rate?.cents).toBe(50000);
  });
});
