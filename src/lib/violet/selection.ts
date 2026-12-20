/** Typed selection bridge for Violet (RM-497/503).
 * Owning views publish canonical ids here; Violet never infers selection from
 * rendered text. Cleared on unmount and ignored when the scope changes.
 */
export interface VioletSelection {
  sceneIds?: string[];
  dayDate?: string;
  daySection?: number;
  budgetLineIds?: string[];
  /** Stable revision of the selection (ids + tab/day) to detect stale context. */
  revision?: string;
}

let current: VioletSelection = {};

export function setVioletSelection(selection: VioletSelection | null | undefined): void {
  current = selection ? { ...selection } : {};
}

export function getVioletSelection(): VioletSelection {
  return current;
}

export function clearVioletSelection(): void {
  current = {};
}
