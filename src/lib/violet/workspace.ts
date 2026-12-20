/** Temporary Violet workspace state for the Schedule view (RM-503).
 * Selection requests and filters are local view instructions: no project
 * writes, no persisted state and no implicit version switch. Owning views
 * re-verify keys after mount and acknowledge what was actually applied. */
import type { Scene, ScheduleRow } from '../../types';
import { getContainerBlock } from '../containers';
import { sceneLabel } from '../a11yLabels';

export interface VioletHiddenScenes {
  reason: string;
  sceneIds: string[];
  labels: string[];
}

export interface VioletSceneSelectionRequest {
  id: string;
  projectId: string;
  versionId: string;
  sceneIds: string[];
  label?: string;
  clear?: boolean;
  createdAt: number;
}

export interface VioletSelectionAck {
  requestId: string;
  projectId: string;
  versionId: string;
  clear?: boolean;
  appliedSceneIds: string[];
  hidden: VioletHiddenScenes[];
  appliedAt: number;
}

export interface VioletSceneFilter {
  id: string;
  projectId: string;
  versionId: string;
  label: string;
  sceneIds: string[];
  createdAt: number;
}

export interface VioletWorkspaceSnapshot {
  version: number;
  pendingSelection: VioletSceneSelectionRequest | null;
  lastSelectionAck: VioletSelectionAck | null;
  filter: VioletSceneFilter | null;
}

interface WorkspaceState {
  pendingSelection: VioletSceneSelectionRequest | null;
  lastSelectionAck: VioletSelectionAck | null;
  filter: VioletSceneFilter | null;
  version: number;
}

const state: WorkspaceState = {
  pendingSelection: null,
  lastSelectionAck: null,
  filter: null,
  version: 0,
};

let snapshot: VioletWorkspaceSnapshot = { ...state };
let serial = 0;
const listeners = new Set<() => void>();

function emit(): void {
  state.version += 1;
  snapshot = { ...state };
  for (const listener of listeners) listener();
}

export function getVioletWorkspaceSnapshot(): VioletWorkspaceSnapshot {
  return snapshot;
}

export function subscribeVioletWorkspace(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function requestVioletSceneSelection(input: {
  projectId: string;
  versionId: string;
  sceneIds: string[];
  label?: string;
  clear?: boolean;
}): VioletSceneSelectionRequest {
  serial += 1;
  const request: VioletSceneSelectionRequest = {
    id: `violet-selection-${serial}`,
    projectId: input.projectId,
    versionId: input.versionId,
    sceneIds: [...new Set(input.sceneIds)],
    ...(input.label ? { label: input.label } : {}),
    ...(input.clear ? { clear: true } : {}),
    createdAt: Date.now(),
  };
  state.pendingSelection = request;
  emit();
  return request;
}

export function acknowledgeVioletSceneSelection(
  requestId: string,
  appliedSceneIds: string[],
  hidden: VioletHiddenScenes[] = [],
): VioletSelectionAck | null {
  if (!state.pendingSelection || state.pendingSelection.id !== requestId) return null;
  const ack: VioletSelectionAck = {
    requestId,
    projectId: state.pendingSelection.projectId,
    versionId: state.pendingSelection.versionId,
    ...(state.pendingSelection.clear ? { clear: true } : {}),
    appliedSceneIds: [...new Set(appliedSceneIds)],
    hidden,
    appliedAt: Date.now(),
  };
  state.lastSelectionAck = ack;
  state.pendingSelection = null;
  emit();
  return ack;
}

export function setVioletSceneFilter(input: {
  projectId: string;
  versionId: string;
  label: string;
  sceneIds: string[];
}): VioletSceneFilter {
  serial += 1;
  const filter: VioletSceneFilter = {
    id: `violet-filter-${serial}`,
    projectId: input.projectId,
    versionId: input.versionId,
    label: input.label,
    sceneIds: [...new Set(input.sceneIds)],
    createdAt: Date.now(),
  };
  state.filter = filter;
  emit();
  return filter;
}

export function clearVioletSceneFilter(): boolean {
  if (!state.filter) return false;
  state.filter = null;
  emit();
  return true;
}

/** Test / scope-reset helper; not called by production flows. */
export function resetVioletWorkspace(): void {
  state.pendingSelection = null;
  state.lastSelectionAck = null;
  state.filter = null;
  emit();
}

export interface PlannedSceneSelection {
  rowIds: string[];
  sceneIds: string[];
  hidden: VioletHiddenScenes[];
}

export interface SceneSelectionOptions {
  heldRowIds?: ReadonlySet<string>;
  filterSceneIds?: readonly string[] | null;
}

/** Pure re-verification of typed scene ids against one version's rows. Reports
 * stale members, non-stripboard containers, held rows and filter-hidden rows
 * instead of guessing or silently broadening the selection. */
export function selectSceneRows(
  rows: readonly ScheduleRow[],
  scenes: readonly Scene[],
  sceneIds: readonly string[],
  options: SceneSelectionOptions = {},
): PlannedSceneSelection {
  const sceneById = new Map(scenes.map(scene => [scene.id, scene]));
  const hiddenMap = new Map<string, { sceneIds: string[]; labels: string[] }>();
  const addHidden = (reason: string, id: string, label: string) => {
    const bucket = hiddenMap.get(reason) || { sceneIds: [], labels: [] };
    if (!bucket.sceneIds.includes(id)) {
      bucket.sceneIds.push(id);
      bucket.labels.push(label);
    }
    hiddenMap.set(reason, bucket);
  };
  const filterSet = options.filterSceneIds ? new Set(options.filterSceneIds) : null;
  const rowIds: string[] = [];
  const selectable: string[] = [];
  for (const sceneId of [...new Set(sceneIds)]) {
    const scene = sceneById.get(sceneId);
    if (!scene) {
      addHidden('No longer in the project', sceneId, sceneId);
      continue;
    }
    const label = sceneLabel(scene);
    const matches = rows.filter(row => row.type === 'SCENE' && row.sceneId === sceneId);
    if (matches.length !== 1) {
      addHidden(matches.length === 0 ? 'Has no row in the active version' : 'Has more than one row in the active version', sceneId, label);
      continue;
    }
    const row = matches[0];
    const block = getContainerBlock(row);
    if (block === 'boneyard') { addHidden('In the Boneyard', sceneId, label); continue; }
    if (block === 'clipboard') { addHidden('On the clipboard', sceneId, label); continue; }
    if (options.heldRowIds?.has(row.id)) { addHidden('Held by another edit', sceneId, label); continue; }
    if (filterSet && !filterSet.has(sceneId)) { addHidden('Hidden by the active temporary filter', sceneId, label); continue; }
    rowIds.push(row.id);
    selectable.push(sceneId);
  }
  const hidden: VioletHiddenScenes[] = [...hiddenMap.entries()].map(([reason, bucket]) => ({
    reason,
    sceneIds: bucket.sceneIds,
    labels: bucket.labels,
  }));
  return { rowIds, sceneIds: selectable, hidden };
}

export function countSceneRowsForFilter(
  rows: readonly ScheduleRow[],
  sceneIds: readonly string[],
): { total: number; shown: number; hidden: number } {
  const allowed = new Set(sceneIds);
  const sceneRows = rows.filter(row => row.type === 'SCENE' && row.sceneId && getContainerBlock(row) !== 'clipboard');
  const shown = sceneRows.filter(row => allowed.has(row.sceneId!)).length;
  return { total: sceneRows.length, shown, hidden: sceneRows.length - shown };
}

/** Drop scene rows hidden by a temporary filter from the current selection;
 * non-scene rows stay selected. Returns the original Set when unchanged. */
export function pruneSelectedRowIdsForFilter(
  rows: readonly ScheduleRow[],
  selectedRowIds: Set<string>,
  filterSceneIds: readonly string[],
): Set<string> {
  const allowed = new Set(filterSceneIds);
  let changed = false;
  const next = new Set<string>();
  for (const id of selectedRowIds) {
    const row = rows.find(candidate => candidate.id === id);
    if (row?.type === 'SCENE' && !(row.sceneId && allowed.has(row.sceneId))) {
      changed = true;
      continue;
    }
    next.add(id);
  }
  return changed ? next : selectedRowIds;
}

export function summarizeHiddenScenes(hidden: VioletHiddenScenes[]): string[] {
  return hidden.map(bucket => {
    const preview = bucket.labels.slice(0, 3).join(', ');
    const more = bucket.labels.length > 3 ? ` and ${bucket.labels.length - 3} more` : '';
    return `${bucket.reason}: ${preview}${more} (${bucket.sceneIds.length})`;
  });
}
