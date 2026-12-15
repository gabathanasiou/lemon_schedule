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
