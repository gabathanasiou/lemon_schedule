import type { RuleViolation } from '../types';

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
    if (
      x.ruleId !== y.ruleId ||
      x.ruleType !== y.ruleType ||
      x.castId !== y.castId ||
      x.message !== y.message ||
      x.detail !== y.detail ||
      x.containerId !== y.containerId ||
      x.sceneId !== y.sceneId
    ) return false;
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
