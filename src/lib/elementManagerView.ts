import {
  resolveExactSearchTargetKey,
  resolveSearchFlashKeys,
} from './managerWorkspace';

/**
 * Element Manager workspace identity + search-jump / column-view helpers
 * (roadmaps 330, 405, 434).
 *
 * The Element Manager is Glide-only (roadmap 434): there is no Classic/Glide
 * view preference anymore. Personal column layouts, widths and presets stay
 * in the shared 402 store keyed by the category-scoped grid identity below.
 */

/** Logical Grid identity for peer selection / 402 column view — one per
 *  category so each category remembers its own personal layout and peers on
 *  another category never paint on this grid. */
export function elementManagerGridKey(category: string): string {
  return `element-manager:${category}`;
}

export function elementManagerPresenceScope(category: string): string {
  return `element-manager:${category}`;
}

/** Width storage fragment for `useGlideColumnWidths` (category-scoped). */
export function elementManagerWidthStorageKey(category: string): string {
  return `element_${category}`;
}

export {
  resolveExactSearchTargetKey,
  resolveSearchFlashKeys,
  resolveSearchJumpIndex,
  resolveSearchJumpKey,
} from './managerWorkspace';

/** Exact clicked search target (shared manager-workspace helper). */
export const resolveSearchJumpTarget = resolveExactSearchTargetKey;

/** One step toward a target visible-column layout using the shared 402 column
 *  actions (reveal missing → hide extras → reorder within zones). A blocking
 *  frozen identity column yields an `unfreeze` step instead of a no-op move;
 *  an impossible step returns null so the controller clears its target. */
export type ElementColumnViewStep =
  | { kind: 'hide'; key: string }
  | { kind: 'reveal'; keys: string[] }
  | { kind: 'move'; key: string; direction: -1 | 1 }
  | { kind: 'unfreeze'; key: string };

export interface ElementColumnViewStepOptions {
  frozenKeys?: readonly string[];
  lockedKeys?: readonly string[];
}

export function nextElementColumnViewStep(
  currentVisible: readonly string[],
  targetVisible: readonly string[],
  options: ElementColumnViewStepOptions = {},
): ElementColumnViewStep | null {
  const targetSet = new Set(targetVisible);
  const currentSet = new Set(currentVisible);
  // Reveal missing keys BEFORE hiding extras: the kit refuses to hide the last
  // visible column, so a one-column layout must gain a target key first.
  const missing = targetVisible.filter(key => !currentSet.has(key));
  if (missing.length > 0) return { kind: 'reveal', keys: missing };
  const extra = currentVisible.find(key => !targetSet.has(key));
  if (extra) return { kind: 'hide', key: extra };
  const frozen = new Set(options.frozenKeys ?? []);
  const locked = new Set(options.lockedKeys ?? []);
  for (let i = 0; i < targetVisible.length; i++) {
    if (currentVisible[i] === targetVisible[i]) continue;
    const wanted = targetVisible[i];
    if (locked.has(wanted)) return null;
    const from = currentVisible.indexOf(wanted);
    if (from < 0) return null;
    const wantedFrozen = frozen.has(wanted);
    const zone = currentVisible.filter(key => !locked.has(key) && frozen.has(key) === wantedFrozen);
    const zoneIndex = zone.indexOf(wanted);
    const direction: -1 | 1 = from > i ? -1 : 1;
    if (zone[zoneIndex + direction] !== undefined) {
      return { kind: 'move', key: wanted, direction };
    }
    // Blocked by a frozen/unfrozen zone boundary: unfreeze the blocking
    // identity column so the next step can move it, instead of issuing a
    // no-op move that would leave a stale target behind.
    if (frozen.size > 0) {
      const blocker = (frozen.has(wanted) ? wanted : currentVisible.find(key => frozen.has(key))) ?? [...frozen][0];
      if (blocker) return { kind: 'unfreeze', key: blocker };
    }
    return null;
  }
  return null;
}
