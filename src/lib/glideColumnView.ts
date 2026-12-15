import { useCallback, useMemo, useState } from 'react';
import {
  ALL_COLUMNS_PRESET_ID,
  applyGlideColumnPreset,
  defaultGlideColumnLayout,
  deleteGlideColumnPreset,
  emptyGlideColumnStore,
  glideColumnStoreKey,
  glidePresetWidths,
  moveGlideColumn,
  parseGlideColumnStore,
  renameGlideColumnPreset,
  resetGlideColumnOrder,
  resolveGlideColumns,
  revealGlideColumns,
  saveGlideColumnPreset,
  serializeGlideColumnStore,
  setGlideColumnFrozen,
  showAllGlideColumns,
  snapshotGlideColumnLayout,
  toggleGlideColumn,
  type GlideColumnLayout,
  type GlideColumnPreset,
  type GlideColumnSpec,
  type GlideColumnStore,
  type GlideColumnViewModel,
} from '@gabriel/ui-kit';
import { useSupabaseAuth } from './supabase/auth';

/**
 * Personal Glide column layout views (roadmap 402) — the Lemon adapter over
 * the kit's pure column model.
 *
 * Storage is LOCAL ONLY, outside project data, undo and sync: one key per
 * user × project × logical grid (category/day/version folded into `gridKey`),
 * via `glideColumnStoreKey`. The signed-in account id is the user scope
 * (`local` when signed out / unconfigured). Switching project or user changes
 * the key and loads that scope's layout without writing the old one across.
 *
 * Existing width preferences stay in their established keys
 * (`lemon_schedule_glide_cols_*` / `useGlideColumnWidths`) — this store never
 * touches them. Presets capture the current width map (`layout.widths`) and
 * applying a preset writes it back through the host's `setWidths`; Reset
 * widths calls the host's existing `resetColumnWidths`. Hidden columns keep
 * their saved widths when another column is dragged.
 */

export interface GlideViewStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): GlideViewStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Read one scope's column store (tolerant — malformed JSON = empty). */
export function readGlideColumnViewStore(
  storageKey: string,
  storage: GlideViewStorage | null = defaultStorage(),
): GlideColumnStore {
  if (!storageKey || !storage) return emptyGlideColumnStore();
  try {
    const raw = storage.getItem(storageKey);
    return raw ? parseGlideColumnStore(raw) : emptyGlideColumnStore();
  } catch {
    return emptyGlideColumnStore();
  }
}

/** Persist one scope's column store. Never throws (quota / private mode). */
export function writeGlideColumnViewStore(
  storageKey: string,
  store: GlideColumnStore,
  storage: GlideViewStorage | null = defaultStorage(),
): void {
  if (!storageKey || !storage) return;
  try {
    storage.setItem(storageKey, serializeGlideColumnStore(store));
  } catch {
    /* ignore quota / disabled storage */
  }
}

/**
 * Merge a native column-resize into the existing unscaled width map (roadmap
 * 402): freezes the currently rendered widths of VISIBLE columns, keeps the
 * saved widths of HIDDEN columns intact, and never touches the legacy width
 * storage keys. `scale` converts rendered px back to the stored unscaled px.
 */
export function nextGlideColumnWidths(
  existing: Record<string, number> | undefined | null,
  renderedVisible: Record<string, number>,
  resizedKey: string,
  newSize: number,
  scale: number,
): Record<string, number> {
  const safeScale = scale > 0 ? scale : 1;
  const next: Record<string, number> = { ...(existing || {}) };
  for (const [key, width] of Object.entries(renderedVisible)) {
    if (!key || key === 'info' || key === 'actions') continue;
    next[key] = Math.max(40, Math.round(width / safeScale));
  }
  next[resizedKey] = Math.max(40, Math.round(newSize / safeScale));
  return next;
}

/** Snapshot helper for callers that build presets outside the hook. */
export function captureGlideViewLayout(
  resolved: ReturnType<typeof resolveGlideColumns>,
  widths?: Record<string, number> | null,
): GlideColumnLayout {
  return snapshotGlideColumnLayout(resolved, widths);
}

/**
 * A host-defined built-in preset (roadmap 413) in addition to the kit's
 * synthesized All. Keys are stable field keys; unknown or project-hidden keys
 * are dropped when the preset resolves against the currently available specs,
 * so a hidden project category is never resurrected by a preset. Built-ins are
 * never stored as personal presets and cannot be renamed or deleted.
 */
export interface GlideBuiltinColumnPreset {
  id: string;
  name: string;
  /** Visible field keys in display order (unknown/hidden keys are ignored). */
  keys: readonly string[];
  /** Identity keys to pin leading when they are visible and available. */
  frozen?: readonly string[];
}

/**
 * Resolve one host built-in preset against the current specs: selected keys
 * first (in preset order), remaining available fields appended as hidden, and
 * frozen restricted to visible identity fields. Falls back to the first
 * available field if none of the preset's keys are available (never empty).
 */
export function resolveColumnPresetLayout(
  preset: GlideBuiltinColumnPreset,
  specs: readonly GlideColumnSpec[],
): GlideColumnLayout {
  const available = specs.map(spec => spec.key);
  const availableSet = new Set(available);
  const identity = new Set(specs.filter(spec => spec.identity && !spec.locked).map(spec => spec.key));
  const visible: string[] = [];
  const seen = new Set<string>();
  for (const key of preset.keys) {
    if (!availableSet.has(key) || seen.has(key)) continue;
    seen.add(key);
    visible.push(key);
  }
  const chosen = visible.length > 0 ? visible : available.slice(0, 1);
  const order = [...chosen, ...available.filter(key => !seen.has(key))];
  const frozen = (preset.frozen ?? []).filter(key => chosen.includes(key) && identity.has(key));
  return { mode: 'custom', order, visible: chosen, frozen };
}

/** Layout identity for active-built-in matching (ignores transient widths). */
export function glideColumnLayoutSignature(layout: GlideColumnLayout): string {
  return JSON.stringify([layout.mode, layout.order, layout.mode === 'custom' ? layout.visible : null, layout.frozen]);
}

export interface UseGlideColumnViewOptions {
  /** False disables the View menu/store for this grid (modal template grids). */
  enabled?: boolean;
  /** Logical grid id; category/day/version belong inside it. */
  gridKey: string;
  projectId: string;
  /** Available fields (already filtered for project hidden categories etc.). */
  specs: readonly GlideColumnSpec[];
  /** Existing width state (unscaled px) + its existing persistence callbacks. */
  widths?: Record<string, number>;
  setWidths?: (widths: Record<string, number>) => void;
  resetWidths?: () => void;
  /** Optional explicit default layout override (otherwise spec defaults/All). */
  defaultLayout?: GlideColumnLayout | null;
  /** Extra host built-ins between All and personal presets (roadmap 413). */
  builtinPresets?: readonly GlideBuiltinColumnPreset[];
  /** Override user scope (tests/storybook). */
  userId?: string;
  /** Injectable storage (tests). */
  storage?: GlideViewStorage | null;
}

const NO_BUILTIN_PRESETS: readonly GlideBuiltinColumnPreset[] = [];

let presetSeq = 0;
function newPresetId(): string {
  presetSeq += 1;
  return `preset-${Date.now().toString(36)}-${presetSeq.toString(36)}`;
}

export function useGlideColumnView(options: UseGlideColumnViewOptions): GlideColumnViewModel {
  const {
    gridKey,
    projectId,
    specs,
    widths,
    setWidths,
    resetWidths,
    defaultLayout: defaultLayoutOverride = null,
    builtinPresets = NO_BUILTIN_PRESETS,
    userId: userIdOverride,
    storage: storageOverride,
  } = options;
  const auth = useSupabaseAuth();
  const enabled = options.enabled !== false && !!gridKey.trim();
  const userId = userIdOverride ?? auth.account?.id ?? 'local';
  const storage = storageOverride === undefined ? defaultStorage() : storageOverride;
  const storageKey = enabled ? glideColumnStoreKey({ userId, projectId, gridKey }) : '';

  const [state, setState] = useState<{ key: string; store: GlideColumnStore }>(() => ({
    key: storageKey,
    store: readGlideColumnViewStore(storageKey, storage),
  }));
  let active = state;
  if (state.key !== storageKey) {
    // Switching project / user / grid: load that scope before any render or
    // action can see or write the previous scope's store.
    active = { key: storageKey, store: readGlideColumnViewStore(storageKey, storage) };
    setState(active);
  }
  const store = active.store;

  /** Host built-ins resolved against the current available specs. They are
   *  synthesized view state (never stored as personal presets) and always sit
   *  between the kit's All and the user's own presets. */
  const extraPresets = useMemo<GlideColumnPreset[]>(() => {
    const out: GlideColumnPreset[] = [];
    const seenIds = new Set<string>([ALL_COLUMNS_PRESET_ID]);
    for (const spec of builtinPresets) {
      const id = String(spec?.id ?? '').trim();
      const name = String(spec?.name ?? '').trim();
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      const layout = resolveGlideColumns(specs, resolveColumnPresetLayout(spec, specs)).layout;
      out.push({ id, name, builtin: true, layout });
    }
    return out;
  }, [specs, builtinPresets]);
  const extraPresetIds = useMemo(() => new Set(extraPresets.map(p => p.id)), [extraPresets]);
  const extraPresetNames = useMemo(
    () => new Set(extraPresets.map(p => p.name.trim().toLowerCase())),
    [extraPresets],
  );

  const baseLayout = store.layout ?? defaultLayoutOverride ?? defaultGlideColumnLayout(specs);
  const resolved = useMemo(
    () => resolveGlideColumns(specs, baseLayout, { defaultLayout: defaultLayoutOverride }),
    [specs, baseLayout, defaultLayoutOverride],
  );

  const commitStore = useCallback((mutate: (prev: GlideColumnStore) => GlideColumnStore) => {
    if (!enabled) return;
    setState(prev => {
      if (prev.key !== storageKey) return prev;
      const next = mutate(prev.store);
      if (!next || next === prev.store) return prev;
      // A host built-in active id is not a personal preset id — persist null
      // (the active-preset fallback re-matches the layout on the next load).
      const persisted = next.activePresetId && next.activePresetId !== ALL_COLUMNS_PRESET_ID
        && !next.presets.some(p => p.id === next.activePresetId)
        && extraPresetIds.has(next.activePresetId)
        ? { ...next, activePresetId: null }
        : next;
      writeGlideColumnViewStore(storageKey, persisted, storage);
      return { key: storageKey, store: next };
    });
  }, [enabled, storageKey, storage, extraPresetIds]);

  const commitLayout = useCallback((layout: GlideColumnLayout, activePresetId: string | null) => {
    commitStore(prev => ({ ...prev, layout, activePresetId }));
  }, [commitStore]);

  const toggleColumn = useCallback((key: string, visible?: boolean) => {
    const next = toggleGlideColumn(resolved.layout, specs, key, visible);
    if (next === resolved.layout) return;
    commitLayout(next, null);
  }, [commitLayout, resolved.layout, specs]);

  const revealColumns = useCallback((keys: readonly string[]) => {
    const next = revealGlideColumns(resolved.layout, specs, keys);
    if (next === resolved.layout) return;
    commitLayout(next, null);
  }, [commitLayout, resolved.layout, specs]);

  const showAll = useCallback(() => {
    const next = showAllGlideColumns(resolved.layout, specs);
    commitLayout(next, ALL_COLUMNS_PRESET_ID);
  }, [commitLayout, resolved.layout, specs]);

  const moveColumn = useCallback((key: string, direction: -1 | 1) => {
    const next = moveGlideColumn(resolved.layout, specs, key, direction);
    if (next === resolved.layout) return;
    commitLayout(next, null);
  }, [commitLayout, resolved.layout, specs]);

  const setFrozen = useCallback((key: string, frozen: boolean) => {
    const next = setGlideColumnFrozen(resolved.layout, specs, key, frozen);
    if (next === resolved.layout) return;
    commitLayout(next, null);
  }, [commitLayout, resolved.layout, specs]);

  const resetOrder = useCallback(() => {
    const next = resetGlideColumnOrder(resolved.layout, specs);
    commitLayout(next, null);
  }, [commitLayout, resolved.layout, specs]);

  const handleResetWidths = useCallback(() => {
    if (!resetWidths) return;
    resetWidths();
    commitStore(prev => (prev.activePresetId === null ? prev : { ...prev, activePresetId: null }));
  }, [commitStore, resetWidths]);

  const savePreset = useCallback((name: string) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    // Names of host built-ins are reserved so the preset list stays unambiguous.
    if (extraPresetNames.has(cleaned.toLowerCase())) return;
    const layoutSnapshot = snapshotGlideColumnLayout(resolved, widths);
    const existing = store.presets.find(p => p.name.trim().toLowerCase() === cleaned.toLowerCase());
    const targetId = existing?.id ?? newPresetId();
    commitStore(prev => {
      const { store: next, preset } = saveGlideColumnPreset(prev, cleaned, layoutSnapshot, targetId);
      if (!preset) return prev;
      return { ...next, activePresetId: preset.id };
    });
  }, [commitStore, extraPresetNames, resolved, store.presets, widths]);

  const renamePreset = useCallback((id: string, name: string) => {
    if (extraPresetIds.has(id)) return;
    const cleaned = name.trim();
    if (!cleaned || extraPresetNames.has(cleaned.toLowerCase())) return;
    commitStore(prev => renameGlideColumnPreset(prev, id, name));
  }, [commitStore, extraPresetIds, extraPresetNames]);

  const deletePreset = useCallback((id: string) => {
    if (extraPresetIds.has(id)) return;
    commitStore(prev => deleteGlideColumnPreset(prev, id));
  }, [commitStore, extraPresetIds]);

  const applyPreset = useCallback((id: string) => {
    if (id !== ALL_COLUMNS_PRESET_ID) {
      const extra = extraPresets.find(p => p.id === id);
      if (extra) {
        // Host built-ins are live layouts: resolved against the current specs
        // every time so newly available/hidden fields never leak in or vanish.
        commitLayout(resolveGlideColumns(specs, extra.layout).layout, id);
        return;
      }
      const preset = store.presets.find(p => p.id === id);
      if (!preset) return;
      const presetWidths = glidePresetWidths(preset);
      if (presetWidths && setWidths) setWidths({ ...presetWidths });
    }
    commitStore(prev => applyGlideColumnPreset(prev, id, specs));
  }, [commitLayout, commitStore, extraPresets, setWidths, specs, store.presets]);

  const activePresetId = useMemo(() => {
    const stored = store.activePresetId;
    if (stored) return stored;
    if (store.layout == null && resolved.layout.mode === 'all') return ALL_COLUMNS_PRESET_ID;
    if (resolved.layout.mode === 'custom' && extraPresets.length > 0) {
      const sig = glideColumnLayoutSignature(resolved.layout);
      const match = extraPresets.find(p => glideColumnLayoutSignature(p.layout) === sig);
      if (match) return match.id;
    }
    return null;
  }, [extraPresets, resolved.layout, store.activePresetId, store.layout]);

  const presets = useMemo<readonly GlideColumnPreset[]>(
    () => (extraPresets.length > 0 ? [...extraPresets, ...store.presets] : store.presets),
    [extraPresets, store.presets],
  );

  return useMemo<GlideColumnViewModel>(() => ({
    specs: resolved.specs,
    resolved,
    presets,
    activePresetId,
    canResetWidths: !!resetWidths,
    toggleColumn,
    revealColumns,
    showAll,
    moveColumn,
    setFrozen,
    resetOrder,
    resetWidths: handleResetWidths,
    savePreset,
    renamePreset,
    deletePreset,
    applyPreset,
  }), [
    resolved, presets, activePresetId, resetWidths,
    toggleColumn, revealColumns, showAll, moveColumn, setFrozen,
    resetOrder, handleResetWidths, savePreset, renamePreset, deletePreset, applyPreset,
  ]);
}
