import {
  resolveGlideCellRole,
  withGlideCellRole,
  type GlideCellRole,
  type GlideCellRoleContext,
  type GlideHoverMode,
  type GlideRoleCarrier,
} from '@gabriel/ui-kit/glide-controls';

/**
 * Thin Lemon adapter over the kit's ONE semantic role / hover policy module.
 * Nothing here re-derives editability: every surface resolves roles through
 * `resolveGlideCellRole` so paint, keyboard, paste and fill use the same rules.
 */
export {
  GLIDE_CELL_ROLES,
  GLIDE_HOVER_MODES,
  DEFAULT_GLIDE_HOVER_MODE,
  normalizeGlideHoverMode,
  glideHoverIsActive,
  isGlideCellHovered,
  resolveGlideCellRole,
  isGlideCellEditable,
  isGlideCellSelectable,
  withGlideCellSelectable,
  glideRoleAcceptsWrites,
  glideRoleShowsDataFocus,
  glideRoleAllowsFill,
  glideRoleDescription,
  withGlideCellRole,
  glideCellRoleOf,
  withGlideHoverMode,
  remapGlideSelectionAfterRows,
} from '@gabriel/ui-kit/glide-controls';
export type {
  GlideCellRole,
  GlideHoverMode,
  GlideRoleCarrier,
  GlideCellRoleContext,
} from '@gabriel/ui-kit/glide-controls';

/** Stamp the resolved semantic role on a cell (the vendored fork paints from
 *  the `glideRole` field). */
export function stampGlideCellRole<T extends object>(cell: T, ctx: GlideCellRoleContext): T & { glideRole: GlideCellRole } {
  return withGlideCellRole(cell, resolveGlideCellRole(cell as GlideRoleCarrier, ctx));
}

/** True when the shared rules allow a write (edit/paste/fill/clear/cut) on a cell. */
export function isWritableGlideCell(cell: GlideRoleCarrier | null | undefined, ctx: GlideCellRoleContext): boolean {
  return resolveGlideCellRole(cell, ctx) === 'editable';
}
