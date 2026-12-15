import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  activeGlideColumnPresetId,
  ALL_COLUMNS_PRESET_ID,
  ALL_COLUMNS_PRESET_NAME,
  applyGlideColumnPreset,
  defaultGlideColumnLayout,
  deleteGlideColumnPreset,
  emptyGlideColumnStore,
  glideColumnStoreKey,
  glidePresetWidths,
  moveGlideColumn,
  parseGlideColumnStore,
  presetListFor,
  renameGlideColumnPreset,
  reorderGlideColumn,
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
  type ResolvedGlideColumns,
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
 * Column-management capability gate (roadmap 439): the personal column
 * layout, View menu, manager and direct header drag exist only on full-page
 * grids whose host opts in with `configurableColumns`. Embedded/nested grids
 * default to no view key, so no layout store is read/written and stale saved
 * hidden/order preferences never shrink or reorder a mini grid.
 */
export function resolveConfigurableGlideViewKey(
  configurableColumns: boolean | undefined,
  viewKey: string | false | null | undefined,
  presenceScope?: string | null,
  dataAttr?: string | null,
): string {
  if (configurableColumns !== true) return '';
  return resolveGlideInlineViewKey(viewKey, presenceScope, dataAttr);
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
  /** Keep the full layout in current spec order (hidden fields stay in their
   *  natural slots instead of moving after the chosen keys). Use when the
   *  preset's visible key order already matches the spec's visible order. */
  keepSpecOrder?: boolean;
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
  const order = preset.keepSpecOrder
    ? [...available]
    : [...chosen, ...available.filter(key => !seen.has(key))];
  const frozen = (preset.frozen ?? []).filter(key => chosen.includes(key) && identity.has(key));
  return { mode: 'custom', order, visible: chosen, frozen };
}

/** Layout identity for active-built-in matching (ignores transient widths). */
export function glideColumnLayoutSignature(layout: GlideColumnLayout): string {
  return JSON.stringify([layout.mode, layout.order, layout.mode === 'custom' ? layout.visible : null, layout.frozen]);
}

function normalizedWidthMap(widths?: Record<string, number> | null): Record<string, number> | undefined {
  if (!widths) return undefined;
  const out: Record<string, number> = {};
  let any = false;
  for (const [key, value] of Object.entries(widths)) {
    if (!key || typeof value !== 'number' || !Number.isFinite(value)) continue;
    out[key] = Math.max(40, Math.round(value));
    any = true;
  }
  return any ? out : undefined;
}

function widthMapsEqual(
  a: Record<string, number> | undefined,
  b: Record<string, number> | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every(key => a[key] === b[key]);
}

export interface ResolveGlideActivePresetArgs {
  resolved: Pick<ResolvedGlideColumns, 'layout'>;
  widths?: Record<string, number> | null;
  specs: readonly GlideColumnSpec[];
  personalPresets: readonly GlideColumnPreset[];
  extraPresets?: readonly GlideColumnPreset[];
  explicitPresetId?: string | null;
}

/**
 * Which preset reads active for the live layout + widths. An explicitly
 * chosen preset keeps the check even when another preset (the built-in All,
 * a host view or another personal preset) has identical columns — it only
 * stops matching once the live layout/widths actually diverge from it.
 * Without an explicit match the kit's layout+width derivation runs first,
 * then host built-ins match by layout signature.
 */
export function resolveGlideActivePresetId(args: ResolveGlideActivePresetArgs): string | null {
  const { resolved, widths, specs, personalPresets, extraPresets = [], explicitPresetId = null } = args;
  const layout = resolved.layout;
  const currentSig = glideColumnLayoutSignature(layout);
  if (explicitPresetId) {
    if (explicitPresetId === ALL_COLUMNS_PRESET_ID) {
      if (layout.mode === 'all') return ALL_COLUMNS_PRESET_ID;
    } else {
      const personal = personalPresets.find(p => p.id === explicitPresetId);
      if (personal) {
        const presetLayout = resolveGlideColumns(specs, personal.layout).layout;
        if (
          glideColumnLayoutSignature(presetLayout) === currentSig
          && widthMapsEqual(glidePresetWidths(personal), normalizedWidthMap(widths))
        ) {
          return personal.id;
        }
      } else {
        const hostPreset = extraPresets.find(p => p.id === explicitPresetId && p.id !== ALL_COLUMNS_PRESET_ID);
        if (hostPreset) {
          const presetLayout = resolveGlideColumns(specs, hostPreset.layout).layout;
          if (glideColumnLayoutSignature(presetLayout) === currentSig) return hostPreset.id;
        }
      }
    }
  }
  const derived = activeGlideColumnPresetId(resolved, personalPresets, specs, widths);
  if (derived) return derived;
  if (layout.mode === 'custom') {
    for (const preset of extraPresets) {
      if (preset.id === ALL_COLUMNS_PRESET_ID) continue;
      const presetLayout = resolveGlideColumns(specs, preset.layout).layout;
      if (glideColumnLayoutSignature(presetLayout) === currentSig) return preset.id;
    }
  }
  return null;
}

/** Reserved built-in All: id or name collides with the kit's synthesized All
 *  preset. Host presets and menus must never create a second one. */
function isReservedAllPreset(preset: { id?: unknown; name?: unknown }): boolean {
  const id = String(preset?.id ?? '').trim();
  const name = String(preset?.name ?? '').trim().toLowerCase();
  return id === ALL_COLUMNS_PRESET_ID || name === ALL_COLUMNS_PRESET_NAME.toLowerCase();
}

/** Valid host built-in definitions shared by the name guard and the live
 *  preset synthesis: normalized id/name, unique id/name, never All. */
function validHostBuiltinPresets(
  builtinPresets: readonly GlideBuiltinColumnPreset[],
): GlideBuiltinColumnPreset[] {
  const out: GlideBuiltinColumnPreset[] = [];
  const seenIds = new Set<string>([ALL_COLUMNS_PRESET_ID]);
  const seenNames = new Set<string>([ALL_COLUMNS_PRESET_NAME.toLowerCase()]);
  for (const spec of builtinPresets) {
    const id = String(spec?.id ?? '').trim();
    const name = String(spec?.name ?? '').trim();
    const lower = name.toLowerCase();
    if (!id || !name || isReservedAllPreset(spec) || seenIds.has(id) || seenNames.has(lower)) continue;
    seenIds.add(id);
    seenNames.add(lower);
    out.push({ ...spec, id, name });
  }
  return out;
}

/** Lower-cased names of host built-in presets (same id/name validation as the
 *  resolved extra presets, available before the presets memo runs). */
export function hostBuiltinPresetNames(builtinPresets: readonly GlideBuiltinColumnPreset[]): Set<string> {
  return new Set(validHostBuiltinPresets(builtinPresets).map(preset => preset.name.toLowerCase()));
}

/** One preset menu/dialog list: built-in All first, then host + personal
 *  presets exactly once each. Guards the reserved All id/name and duplicate
 *  ids/names so a quick menu can never show a second All or built-in copy. */
export function glideViewPresetList(presets: readonly GlideColumnPreset[]): GlideColumnPreset[] {
  const seenIds = new Set<string>([ALL_COLUMNS_PRESET_ID]);
  const seenNames = new Set<string>([ALL_COLUMNS_PRESET_NAME.toLowerCase()]);
  const unique: GlideColumnPreset[] = [];
  for (const preset of presets) {
    const id = String(preset?.id ?? '').trim();
    const name = String(preset?.name ?? '').trim();
    const lower = name.toLowerCase();
    if (!id || !name || isReservedAllPreset(preset) || seenIds.has(id) || seenNames.has(lower)) continue;
    seenIds.add(id);
    seenNames.add(lower);
    unique.push(preset);
  }
  return presetListFor(unique);
}

/** Active preset id for a View menu trigger: the shared derived id, with the
 *  kit's All fallback for layouts that resolve to live All mode. */
export function resolveGlideMenuActivePresetId(
  view: Pick<GlideColumnViewModel, 'activePresetId' | 'resolved'>,
): string | null {
  if (view.activePresetId) return view.activePresetId;
  return view.resolved.layout.mode === 'all' ? ALL_COLUMNS_PRESET_ID : null;
}

/** A personal preset name that never collides with a host built-in (roadmap
 *  413). Legacy stores may hold a personal preset called "Essential" from
 *  before Breakdown added its built-in; saving with a built-in name would be
 *  silently rejected by the kit UI, so save/migrate disambiguates with a
 *  visible " (personal)" suffix instead. */
export function resolvePersonalPresetName(name: string, builtinNames: ReadonlySet<string>): string {
  const cleaned = name.trim();
  if (!cleaned) return cleaned;
  if (!builtinNames.has(cleaned.toLowerCase())) return cleaned;
  let candidate = `${cleaned} (personal)`;
  let n = 2;
  while (builtinNames.has(candidate.toLowerCase())) {
    candidate = `${cleaned} (personal ${n})`;
    n += 1;
  }
  return candidate;
}

export interface PresetNameMigration {
  store: GlideColumnStore;
  changed: boolean;
  /** Personal presets renamed by the migration (same ids kept). */
  renamed: { id: string; from: string; to: string }[];
}

/**
 * Rename legacy personal presets whose names collide with host built-in
 * presets or with another personal preset (case-insensitive), keeping every
 * preset's layout/id and making the resulting list free of duplicate names.
 * Names that are already valid and unique keep their exact spelling; any
 * reserved "All columns" name is left to the kit parser/hook guard.
 */
export function migratePresetNameConflicts(
  store: GlideColumnStore,
  builtinNames: ReadonlySet<string>,
): PresetNameMigration {
  const builtin = new Set<string>([...builtinNames].map(name => name.toLowerCase()));
  const trimmed = store.presets.map(preset => preset.name.trim());
  const keep = trimmed.map(() => false);
  const keptNames = new Set<string>(builtin);
  trimmed.forEach((name, index) => {
    const lower = name.toLowerCase();
    if (!lower || keptNames.has(lower)) return;
    keep[index] = true;
    keptNames.add(lower);
  });
  const taken = new Set<string>(keptNames);
  const renamed: { id: string; from: string; to: string }[] = [];
  const presets = store.presets.map((preset, index) => {
    if (keep[index]) return preset;
    const base = trimmed[index];
    let candidate = `${base} (personal)`;
    let n = 2;
    while (taken.has(candidate.toLowerCase())) {
      candidate = `${base} (personal ${n})`;
      n += 1;
    }
    taken.add(candidate.toLowerCase());
    renamed.push({ id: preset.id, from: preset.name, to: candidate });
    return { ...preset, name: candidate };
  });
  if (renamed.length === 0) return { store, changed: false, renamed };
  return { store: { ...store, presets }, changed: true, renamed };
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
  /** Host built-in preset used as the base layout when the store has no
   *  stored layout yet (e.g. Element Manager's hidden-by-default Summary). */
  defaultPresetId?: string | null;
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
    defaultPresetId = null,
    builtinPresets = NO_BUILTIN_PRESETS,
    userId: userIdOverride,
    storage: storageOverride,
  } = options;
  const auth = useSupabaseAuth();
  const enabled = options.enabled !== false && !!gridKey.trim();
  const userId = userIdOverride ?? auth.account?.id ?? 'local';
  const storage = storageOverride === undefined ? defaultStorage() : storageOverride;
  const storageKey = enabled ? glideColumnStoreKey({ userId, projectId, gridKey }) : '';
  const builtinNames = useMemo(() => hostBuiltinPresetNames(builtinPresets), [builtinPresets]);
  /** Load one scope and migrate legacy personal names that collide with the
   *  host built-ins (roadmap 413) so the list never shows duplicates and
   *  saving/updating a preset never fails silently. */
  const readScopeStore = useCallback((key: string): GlideColumnStore => {
    const loaded = readGlideColumnViewStore(key, storage);
    return migratePresetNameConflicts(loaded, builtinNames).store;
  }, [builtinNames, storage]);

  const [state, setState] = useState<{ key: string; store: GlideColumnStore }>(() => ({
    key: storageKey,
    store: readScopeStore(storageKey),
  }));
  let active = state;
  if (state.key !== storageKey) {
    // Switching project / user / grid: load that scope before any render or
    // action can see or write the previous scope's store.
    active = { key: storageKey, store: readScopeStore(storageKey) };
    setState(active);
  }
  const store = active.store;
  // Persist the one-time rename of legacy colliding personal presets.
  useEffect(() => {
    if (!enabled || !storageKey) return;
    const raw = readGlideColumnViewStore(storageKey, storage);
    const migrated = migratePresetNameConflicts(raw, builtinNames);
    if (migrated.changed) writeGlideColumnViewStore(storageKey, migrated.store, storage);
  }, [enabled, storageKey, storage, builtinNames]);

  // Inline callers can hand us a fresh array with identical content every
  // render; reuse the previous array so resolution/paint stay stable (R3 #3).
  const specsSignature = glideColumnListSignature(specs);
  const stableSpecsRef = useRef({ signature: specsSignature, specs });
  if (stableSpecsRef.current.signature !== specsSignature) {
    stableSpecsRef.current = { signature: specsSignature, specs };
  }
  const stableSpecs = stableSpecsRef.current.specs;
  /** Host built-ins resolved against the current available specs. They are
   *  synthesized view state (never stored as personal presets) and always sit
   *  between the kit's All and the user's own presets. */
  const extraPresets = useMemo<GlideColumnPreset[]>(() => {
    return validHostBuiltinPresets(builtinPresets).map(spec => ({
      id: spec.id,
      name: spec.name,
      builtin: true,
      layout: resolveGlideColumns(stableSpecs, resolveColumnPresetLayout(spec, stableSpecs)).layout,
    }));
  }, [stableSpecs, builtinPresets]);
  const extraPresetIds = useMemo(() => new Set(extraPresets.map(p => p.id)), [extraPresets]);
  const baseLayout = useMemo(() => {
    if (store.layout) return store.layout;
    if (defaultLayoutOverride) return defaultLayoutOverride;
    if (defaultPresetId) {
      const defaultPreset = extraPresets.find(preset => preset.id === defaultPresetId);
      if (defaultPreset) return defaultPreset.layout;
    }
    return defaultGlideColumnLayout(stableSpecs);
  }, [store.layout, defaultLayoutOverride, defaultPresetId, extraPresets, stableSpecs]);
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

  const reorderColumn = useCallback((key: string, overKey: string) => {
    const next = reorderGlideColumn(resolved.layout, specs, key, overKey);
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
    // The kit reserves its built-in "All columns" name; guard direct hook calls.
    if (cleaned.toLowerCase() === ALL_COLUMNS_PRESET_NAME.toLowerCase()) return;
    // A typed host built-in name becomes a visible personal variant instead of
    // silently doing nothing (the kit View menu allows existing-update saves).
    const resolvedName = resolvePersonalPresetName(cleaned, builtinNames);
    const layoutSnapshot = snapshotGlideColumnLayout(resolved, widths);
    const existing = store.presets.find(p => p.name.trim().toLowerCase() === resolvedName.toLowerCase());
    const targetId = existing?.id ?? newPresetId();
    // Saving does not force the preset active: activePresetId is derived below
    // from the live layout + widths, so it only shows active when the snapshot
    // really matches the committed layout (R3 #4).
    commitStore(prev => saveGlideColumnPreset(prev, resolvedName, layoutSnapshot, targetId).store);
  }, [builtinNames, commitStore, resolved, store.presets, widths]);

  const renamePreset = useCallback((id: string, name: string) => {
    if (extraPresetIds.has(id)) return;
    const cleaned = name.trim();
    if (!cleaned || builtinNames.has(cleaned.toLowerCase())) return;
    commitStore(prev => renameGlideColumnPreset(prev, id, name));
  }, [builtinNames, commitStore, extraPresetIds]);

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
      if (setWidths) setWidths(presetWidths ? { ...presetWidths } : {});
      else if (!presetWidths && resetWidths) resetWidths();
    }
    commitStore(prev => applyGlideColumnPreset(prev, id, stableSpecs));
  }, [commitLayout, commitStore, extraPresets, resetWidths, setWidths, stableSpecs, store.presets]);

  // Derive the active preset from actual layout + width equality; an explicit
  // choice wins ties with an identical preset, and any layout/width divergence
  // immediately stops a preset reading active.
  const activePresetId = useMemo(() => resolveGlideActivePresetId({
    resolved,
    widths,
    specs: stableSpecs,
    personalPresets: store.presets,
    extraPresets,
    explicitPresetId: store.activePresetId,
  }), [resolved, widths, stableSpecs, store.presets, extraPresets, store.activePresetId]);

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
    reorderColumn,
    setFrozen,
    resetOrder,
    resetWidths: handleResetWidths,
    savePreset,
    renamePreset,
    deletePreset,
    applyPreset,
  }), [
    resolved, presets, activePresetId, resetWidths,
    toggleColumn, revealColumns, showAll, moveColumn, reorderColumn, setFrozen,
    resetOrder, handleResetWidths, savePreset, renamePreset, deletePreset, applyPreset,
  ]);
}
