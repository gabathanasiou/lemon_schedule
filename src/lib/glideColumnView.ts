import { useCallback, useMemo, useRef, useState } from 'react';
import {
  activeGlideColumnPresetId,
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
 * Content signature for a plain-data column/spec list (no functions). Callers
 * often build column arrays inline; comparing signatures lets the hook reuse
 * the previous array when only identity changed, so layout resolution and the
 * full-grid repaint do not re-run on every parent render (R3 #3).
 */
export function glideColumnListSignature(items: readonly unknown[]): string {
  return JSON.stringify(items);
}

/** Resolve an InlineGlideTable/GlideViewMenu logical view key (402). */
export function resolveGlideInlineViewKey(
  viewKey: string | false | null | undefined,
  presenceScope?: string | null,
  dataAttr?: string | null,
): string {
  if (viewKey === false || viewKey === null) return '';
  return viewKey ?? presenceScope ?? dataAttr ?? '';
}

/**
 * Local selection-cache key for an InlineGlideTable. Prefer the resolved view
 * key (which includes the per-dept crew-roster key), then presence scope, then
 * the data attribute; `viewKey={false}` grids fall back to presence/data attr
 * unless an explicit selection key is supplied (R3 #5).
 */
export function resolveGlideSelectionCacheKey(opts: {
  selectionKey?: string | null;
  viewKey?: string | false | null;
  presenceScope?: string | null;
  dataAttr?: string | null;
}): string {
  if (opts.selectionKey) return opts.selectionKey;
  return (
    resolveGlideInlineViewKey(opts.viewKey, opts.presenceScope, opts.dataAttr)
    || opts.presenceScope
    || opts.dataAttr
    || ''
  );
}

/**
 * Order the source list for whole-table "Copy all data columns": apply the
 * resolved 402 personal layout order to every available column (including
 * responsive-width-hidden columns supplied by the host), then append any
 * source column the layout didn't know. Dedupes by key; keeps source labels
 * (falling back to the layout spec label). Pure — R3 #3.
 */
export function orderGlideCopyColumns(
  source: readonly { key: string; label?: string }[],
  orderedLayoutKeys?: readonly { key: string; label?: string }[] | null,
): { key: string; label: string }[] {
  const byKey = new Map(source.map(c => [c.key, c]));
  const out: { key: string; label: string }[] = [];
  const seen = new Set<string>();
  if (orderedLayoutKeys) {
    for (const entry of orderedLayoutKeys) {
      const col = byKey.get(entry.key);
      if (!col || seen.has(col.key)) continue;
      seen.add(col.key);
      out.push({ key: col.key, label: col.label || entry.label || col.key });
    }
  }
  for (const col of source) {
    if (seen.has(col.key)) continue;
    seen.add(col.key);
    out.push({ key: col.key, label: col.label || col.key });
  }
  return out;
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
  /** Override user scope (tests/storybook). */
  userId?: string;
  /** Injectable storage (tests). */
  storage?: GlideViewStorage | null;
}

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

  // Inline callers can hand us a fresh array with identical content every
  // render; reuse the previous array so resolution/paint stay stable (R3 #3).
  const specsSignature = glideColumnListSignature(specs);
  const stableSpecsRef = useRef({ signature: specsSignature, specs });
  if (stableSpecsRef.current.signature !== specsSignature) {
    stableSpecsRef.current = { signature: specsSignature, specs };
  }
  const stableSpecs = stableSpecsRef.current.specs;
  const baseLayout = useMemo(
    () => store.layout ?? defaultLayoutOverride ?? defaultGlideColumnLayout(stableSpecs),
    [store.layout, defaultLayoutOverride, stableSpecs],
  );
  const resolved = useMemo(
    () => resolveGlideColumns(stableSpecs, baseLayout, { defaultLayout: defaultLayoutOverride }),
    [stableSpecs, baseLayout, defaultLayoutOverride],
  );

  const commitStore = useCallback((mutate: (prev: GlideColumnStore) => GlideColumnStore) => {
    if (!enabled) return;
    setState(prev => {
      if (prev.key !== storageKey) return prev;
      const next = mutate(prev.store);
      if (!next || next === prev.store) return prev;
      writeGlideColumnViewStore(storageKey, next, storage);
      return { key: storageKey, store: next };
    });
  }, [enabled, storageKey, storage]);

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
    const layoutSnapshot = snapshotGlideColumnLayout(resolved, widths);
    const existing = store.presets.find(p => p.name.trim().toLowerCase() === cleaned.toLowerCase());
    const targetId = existing?.id ?? newPresetId();
    // Saving does not force the preset active: activePresetId is derived below
    // from the live layout + widths, so it only shows active when the snapshot
    // really matches the committed layout (R3 #4).
    commitStore(prev => saveGlideColumnPreset(prev, cleaned, layoutSnapshot, targetId).store);
  }, [commitStore, resolved, store.presets, widths]);

  const renamePreset = useCallback((id: string, name: string) => {
    commitStore(prev => renameGlideColumnPreset(prev, id, name));
  }, [commitStore]);

  const deletePreset = useCallback((id: string) => {
    commitStore(prev => deleteGlideColumnPreset(prev, id));
  }, [commitStore]);

  const applyPreset = useCallback((id: string) => {
    if (id !== ALL_COLUMNS_PRESET_ID) {
      const preset = store.presets.find(p => p.id === id);
      if (!preset) return;
      const presetWidths = glidePresetWidths(preset);
      if (setWidths) setWidths(presetWidths ? { ...presetWidths } : {});
      else if (!presetWidths && resetWidths) resetWidths();
    }
    commitStore(prev => applyGlideColumnPreset(prev, id, stableSpecs));
  }, [commitStore, resetWidths, setWidths, stableSpecs, store.presets]);

  // Derive the active preset from actual layout + width equality; a host width
  // resize or any layout divergence immediately stops a preset reading active.
  const activePresetId = activeGlideColumnPresetId(resolved, store.presets, stableSpecs, widths);

  return useMemo<GlideColumnViewModel>(() => ({
    specs: resolved.specs,
    resolved,
    presets: store.presets,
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
    resolved, store.presets, activePresetId, resetWidths,
    toggleColumn, revealColumns, showAll, moveColumn, setFrozen,
    resetOrder, handleResetWidths, savePreset, renamePreset, deletePreset, applyPreset,
  ]);
}
