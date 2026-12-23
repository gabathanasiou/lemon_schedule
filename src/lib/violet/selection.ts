/** Typed selection bridge for Violet (RM-497/503).
 * Owning views publish canonical ids here; Violet never infers selection from
 * rendered text. Each surface publishes under its own source so one view's
 * cleanup cannot clear another's selection. Cleared on unmount and ignored
 * when the scope changes.
 */
export interface VioletElementSelection {
  category: string;
  key: string;
}

export interface VioletSelection {
  sceneIds?: string[];
  dayDate?: string;
  daySection?: number;
  budgetLineIds?: string[];
  element?: VioletElementSelection;
  /** Stable revision of the selection (ids + tab/day) to detect stale context. */
  revision?: string;
}

const sources = new Map<string, VioletSelection>();
let selectionChangeSeq = 0;
let cachedSelection: VioletSelection = {};
const listeners = new Set<() => void>();

function snapshotSelection(): VioletSelection {
  const merged: VioletSelection = {};
  for (const part of sources.values()) {
    if (part.sceneIds !== undefined) merged.sceneIds = part.sceneIds;
    if (part.dayDate !== undefined) merged.dayDate = part.dayDate;
    if (part.daySection !== undefined) merged.daySection = part.daySection;
    if (part.budgetLineIds !== undefined) merged.budgetLineIds = part.budgetLineIds;
    if (part.element !== undefined) merged.element = part.element;
  }
  if (!Object.keys(merged).length) return {};
  const revision = [
    [...(merged.sceneIds || [])].sort().join(','),
    merged.dayDate || '',
    merged.daySection ?? '',
    [...(merged.budgetLineIds || [])].sort().join(','),
    merged.element ? `${merged.element.category}:${merged.element.key}` : '',
    // Monotonic bridge change counter: A→B→A still changes the revision.
    `r${selectionChangeSeq}`,
  ].join('|');
  return { ...merged, revision };
}

function emitSelection(): void {
  cachedSelection = snapshotSelection();
  for (const listener of listeners) listener();
}

/** Publish or clear this source's contribution. `null` clears that source. */
export function setVioletSelection(
  selection: VioletSelection | null | undefined,
  source = 'default',
): void {
  if (!selection) {
    if (sources.delete(source)) {
      selectionChangeSeq += 1;
      emitSelection();
    }
    return;
  }
  sources.set(source, { ...selection });
  selectionChangeSeq += 1;
  emitSelection();
}

/** Clear one source (default: every source). */
export function clearVioletSelection(source?: string): void {
  if (source) {
    if (sources.delete(source)) {
      selectionChangeSeq += 1;
      emitSelection();
    }
  } else if (sources.size > 0) {
    sources.clear();
    selectionChangeSeq += 1;
    emitSelection();
  }
}

/** Merged canonical selection from every mounted owner (stable snapshot). */
export function getVioletSelection(): VioletSelection {
  return cachedSelection;
}

export function subscribeVioletSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
