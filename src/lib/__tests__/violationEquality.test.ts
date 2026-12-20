import { describe, expect, it } from 'vitest';
import type { RuleViolation } from '../../types';
import { violationListsEqual } from '../violationEquality';

const base = (): RuleViolation => ({
  ruleId: 'rule-1',
  ruleType: 'MAX_HOURS',
  castId: '1',
  message: '1. ANNE: over max hours',
  detail: '12h 15m exceeds 12h',
  containerId: 0,
  sceneId: 'scene-3',
  sceneIds: ['scene-3', 'scene-7'],
});

describe('violationListsEqual', () => {
  it('reuses the reference fast path and empty lists', () => {
    const warnings = [base()];
    expect(violationListsEqual(warnings, warnings)).toBe(true);
    expect(violationListsEqual(undefined, undefined)).toBe(true);
    expect(violationListsEqual(undefined, [])).toBe(true);
    expect(violationListsEqual([], [])).toBe(true);
  });

  it('treats recreated equal lists as equal', () => {
    const a = [base(), { ...base(), ruleId: 'rule-2', sceneIds: ['scene-9'] }];
    const b = a.map(v => ({ ...v, sceneIds: v.sceneIds ? [...v.sceneIds] : undefined }));
    expect(violationListsEqual(a, b)).toBe(true);
  });

  it('detects every changed warning field and ordering', () => {
    const original = [base()];
    const variants: RuleViolation[] = [
      { ...base(), ruleId: 'rule-2' },
      { ...base(), ruleType: 'CAST_CONFLICT' },
      { ...base(), castId: '2' },
      { ...base(), message: 'changed' },
      { ...base(), detail: 'changed' },
      { ...base(), containerId: 1 },
      { ...base(), sceneId: 'scene-4' },
      { ...base(), sceneIds: ['scene-7', 'scene-3'] },
      { ...base(), sceneIds: ['scene-3'] },
      { ...base(), sceneIds: undefined },
    ];
    for (const changed of variants) {
      expect(violationListsEqual(original, [changed]), JSON.stringify(changed)).toBe(false);
    }
    expect(violationListsEqual([base(), { ...base(), ruleId: 'rule-2' }], [{ ...base(), ruleId: 'rule-2' }, base()])).toBe(false);
    expect(violationListsEqual(original, [base(), base()])).toBe(false);
  });
});
