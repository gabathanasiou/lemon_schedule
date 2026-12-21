import type { RuleViolation } from '../types';

const RULE_VIOLATION_SCALAR_FIELDS = [
  'ruleId',
  'ruleType',
  'castId',
  'message',
  'detail',
  'containerId',
  'sceneId',
] as const;

type MissingRuleViolationField = Exclude<
  keyof RuleViolation,
  'sceneIds' | (typeof RULE_VIOLATION_SCALAR_FIELDS)[number]
>;

// Compile-time coverage guard: a new RuleViolation field fails `tsc` here until
// it is added to the scalar field list or compared explicitly below.
export const RULE_VIOLATION_FIELDS_COMPLETE: MissingRuleViolationField extends never ? true : never = true;

/**
 * Ordered equality for memoized warning lists (RM-453). Reuse equal results
 * across row renders; every RuleViolation field is compared so real rule
 * changes still invalidate immediately.
 */
export function violationListsEqual(
  a?: readonly RuleViolation[] | null,
  b?: readonly RuleViolation[] | null,
): boolean {
  if (a === b) return true;
  const aLen = a?.length ?? 0;
  const bLen = b?.length ?? 0;
  if (aLen !== bLen) return false;
  if (aLen === 0 || !a || !b) return true;
  for (let i = 0; i < aLen; i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    for (const field of RULE_VIOLATION_SCALAR_FIELDS) {
      if (x[field] !== y[field]) return false;
    }
    const xIds = x.sceneIds;
    const yIds = y.sceneIds;
    if (xIds === yIds) continue;
    const xLen = xIds?.length ?? 0;
    const yLen = yIds?.length ?? 0;
    if (xLen !== yLen) return false;
    for (let j = 0; j < xLen; j++) {
      if (xIds![j] !== yIds![j]) return false;
    }
  }
  return true;
}
