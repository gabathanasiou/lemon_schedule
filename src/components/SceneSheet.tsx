import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import ToolbarDivider from './ToolbarDivider';
import { createPortal } from 'react-dom';
import { useProject, DEFAULT_CATEGORY_LABELS, useProjectTheme } from '../store';
import { projectAccentOf } from '../lib/projectTheme';
import { isImeConfirm } from '../lib/keys';
import { Scene } from '../types';
import { ChevronLeft, ChevronRight, Plus, CopyPlus, Trash2, Check, ChevronDown, ListOrdered, Hash } from 'lucide-react';
import { EntityDropdown } from './EntityDropdown';
import Button from './Button';
import DropdownMenu from './DropdownMenu';
import DropdownItem from './DropdownItem';
import SceneSheetFields from './SceneSheetFields';
import { CellInput } from './CellInput';
import { parsePageCount, formatPageCount, generateUUID, formatDateLong, naturalSortSceneStrings } from '../lib/utils';
import { sceneStyle, getIntExtOptions, getDayNightOptions, getFallbackStripColors } from '../lib/ribbonUtils';
import { getFieldItems, isMultiValue } from '../lib/categories';
import { useDaybreakSections } from '../lib/useDaybreakSections';
import { useLinkedEditGuard } from '../lib/useLinkedEditGuard';
import { anchoredKeysFor } from '../lib/elementLinks';
import { useQueueCastNaming, addNewElements } from '../lib/newCastNaming';
import { boardIdOf } from '../lib/elements';
import { useSceneDuplicate } from '../lib/sceneDuplicate';
import { useFollowView } from '../lib/supabase/useFollowView';
import { usePresenceScrollSurface } from '../lib/supabase/usePresenceScrollSurface';
import { resolvedLocationName } from '../lib/locations';
import { usePersistState } from '../lib/persist';
import { useBoardIdDisplay } from '../lib/persist';
import { SceneScriptPane, ScriptPaneToggle, useScriptPanePref } from './script/SceneScriptPane';
import { useSceneNumberCollisionGuard } from './SceneNumberCollisionGuard';

const BREAKDOWN_CATS = [
  'set', 'cast', 'backgroundActors', 'stunts', 'vehicles', 'props', 'wardrobe', 'makeup',
  'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept', 'notes',
];
const BREAKDOWN_LABEL: Record<string, string> = {
  set: 'Set', cast: 'Cast', backgroundActors: 'Background Actors', stunts: 'Stunts', vehicles: 'Vehicles',
  props: 'Props', wardrobe: 'Wardrobe', makeup: 'Makeup & Hair',
  sfx: 'SFX', vfx: 'VFX', sound: 'Sound', music: 'Music',
  animalsAndWranglers: 'Animals & Wranglers', weapons: 'Weapons', greenery: 'Greenery', artDept: 'Art Dept', notes: 'Notes',
};

let persistedIndex = 0;

export type BreakdownOrder = 'sheet' | 'sceneNumber' | 'stripboard';

const ORDER_LABELS: Record<BreakdownOrder, string> = {
  sheet: 'Sheet Order',
  sceneNumber: 'Scene Number Order',
  stripboard: 'Stripboard Order',
};

export function SceneSheet({ initialIndex, onIndexChange, headerTarget, onOpenSchedule, onOpenScheduleInPopout, phone = false }: { initialIndex?: number; onIndexChange?: (idx: number) => void; headerTarget?: HTMLElement | null; onOpenSchedule?: (sceneId: string) => void; onOpenScheduleInPopout?: (sceneId: string) => void; /** Phone-portrait chrome (roadmap 267). */ phone?: boolean }) {
  const { state, dispatch, locked } = useProject();
  const { request: requestSceneDuplicate } = useSceneDuplicate();
  const accent = projectAccentOf(useProjectTheme());
  const project = state.present;
  const scenes = project.scenes;
  const breakdownElements = project.breakdownElements || {};
  const castMembers = project.castMembers || [];

  const [orderPrefs, setOrderPrefs] = usePersistState<{ order: BreakdownOrder }>('lemon_schedule_breakdown_order', { order: 'sheet' });
  const order = orderPrefs.order;
  const setOrder = useCallback((o: BreakdownOrder) => setOrderPrefs({ order: o }), [setOrderPrefs]);
  const [orderMenuOpen, setOrderMenuOpen] = useState(false);
  /** Board ID display pref (roadmap 321) — Cast only by default; the toggle
   *  rewrites the closed sheet cells and every picker's closed chip. */
  const [boardIdDisplay, setBoardIdDisplay] = useBoardIdDisplay();
  const [idsMenuOpen, setIdsMenuOpen] = useState(false);
  const scriptPane = useScriptPanePref('sheet', phone ? false : undefined);

  const hiddenSet = useMemo(() => new Set(project.hiddenCategories || []), [project.hiddenCategories]);

  const allBreakdownCats = useMemo(() => [
    ...BREAKDOWN_CATS.filter(k => !hiddenSet.has(k)),
    ...(project.customCategories || []).map(c => c.key),
  ], [project.customCategories, hiddenSet]);

  const allBreakdownLabel = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const k of BREAKDOWN_CATS) labels[k] = project.categoryLabels?.[k] || DEFAULT_CATEGORY_LABELS[k] || BREAKDOWN_LABEL[k] || k;
    for (const c of project.customCategories || []) labels[c.key] = c.label;
    return labels;
  }, [project.customCategories, project.categoryLabels]);

  // View order — a sorted COPY drives rendering + navigation; the scenes
  // array itself is never reordered (edits/undo/ADD_SCENE map by id).
  const orderedScenes = useMemo(() => {
    if (order === 'sheet') return scenes;
    if (order === 'sceneNumber') {
      return [...scenes].sort((a, b) => naturalSortSceneStrings(a.sceneNumber, b.sceneNumber));
    }
    const version = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
    const boardIds: string[] = [];
    if (version) {
      for (const r of version.rows) {
        if (r.type === 'SCENE' && r.sceneId && r.containerId !== null) boardIds.push(r.sceneId);
      }
    }
    const onBoard = new Set(boardIds);
    const rest = scenes.filter(s => !onBoard.has(s.id));
    const byId = new Map(scenes.map(s => [s.id, s]));
    return [...boardIds.map(id => byId.get(id)).filter(Boolean), ...rest] as Scene[];
  }, [order, scenes, project.versions, project.activeVersionId]);

  const [index, setIndex] = useState(() => {
    const sheetIdx = Math.min(initialIndex ?? persistedIndex, Math.max(scenes.length - 1, 0));
    return Math.max(0, orderedScenes.findIndex(s => s.id === scenes[sheetIdx]?.id));
  });
  useEffect(() => { persistedIndex = index; }, [index]);
  const [sheetInput, setSheetInput] = useState(String(index + 1));

  // Echo guard: navigation here reports via onIndexChange → App feeds it back
  // as initialIndex. In non-sheet orders the sheet-index → view-position
  // remap must NOT re-fire on our own echo (it would yoyo the position), so
  // only apply initialIndex when it differs from the last one we emitted.
  const lastReportedIndexRef = useRef<number | null>(null);
  useEffect(() => {
    if (initialIndex === undefined) return;
    if (lastReportedIndexRef.current === initialIndex) return;
    const sheetIdx = Math.min(initialIndex, Math.max(scenes.length - 1, 0));
    const idx = Math.max(0, orderedScenes.findIndex(s => s.id === scenes[sheetIdx]?.id));
    setIndex(idx);
    setSheetInput(String(idx + 1));
  }, [initialIndex, scenes.length]);

  const [edits, setEdits] = useState<Record<string, Partial<Scene>>>({});
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const containerRef = useRef<HTMLDivElement>(null);

  // Follow completeness (roadmap 229, docs/PRESENCE.md): the Sheet
  // mirrors the scene it is on (a follower with a different Sheet order
  // resolves the scene id) + its scroll; flipping the sheet locally exits
  // follow (user decision 2026-10-13).
  const presenceScroll = usePresenceScrollSurface({
    surface: 'sheet',
    container: containerRef,
    selector: '[data-scene-field]',
    keyAttr: 'data-scene-field',
    sticky: () => containerRef.current?.querySelector<HTMLElement>('[data-sheet-sticky]')?.offsetHeight ?? 30,
  });

  const scene = orderedScenes[index];
  const currentEdits = scene ? (edits[scene.id] || {}) : {};
  const sceneId = scene?.id;
  // The wire `sheetIndex` is the SCENES index (the sheet number), not this
  // client's view-order position, so a follower in another Sheet order maps
  // it correctly (see SceneSheet's initialIndex effect).
  const sceneSheetIndex = scene ? scenes.indexOf(scene) : -1;

  // Follow (roadmap 229): publish the scene the peer is on — the App applier
  // carries sceneId/sheetIndex in the place, so no surface apply is needed.
  const follow = useFollowView({
    place: { tab: 'breakdown', sub: 'sheet' },
    fields: [
      { key: 'sceneId', value: sceneId },
      { key: 'sheetIndex', value: sceneSheetIndex },
    ],
    enabled: presenceScroll.enabled && !!sceneId && sceneSheetIndex >= 0,
  });

  const linkGuard = useLinkedEditGuard(project.links, project.customCategories, dispatch);
  const { trySetSceneNumber, modal: sceneNumberCollisionModal } = useSceneNumberCollisionGuard(dispatch, scenes);
  const { queue } = useQueueCastNaming();

  // Keep the current scene visible when the view order changes.
  const pendingSceneIdRef = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingSceneIdRef.current;
    if (!id) return;
    pendingSceneIdRef.current = null;
    const pos = orderedScenes.findIndex(s => s.id === id);
    if (pos >= 0) {
      setIndex(pos);
      setSheetInput(String(pos + 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, orderedScenes]);

  const switchOrder = useCallback((o: BreakdownOrder) => {
    if (o === order) { setOrderMenuOpen(false); return; }
    pendingSceneIdRef.current = scene?.id ?? null;
    setOrder(o);
    setOrderMenuOpen(false);
  }, [order, scene, setOrder]);

  // Per-category anchor item keys — Anchor icons in the sheet's entity
  // dropdowns next to elements that anchor element links.
  const anchoredByCategory = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    for (const cat of new Set((project.links || []).map(l => l.anchorCategory))) {
      map[cat] = anchoredKeysFor(project.links, cat);
    }
    return map;
  }, [project.links]);

  const { sceneToSection, sectionLabelMap, sectionDateMap } = useDaybreakSections();

  const sectionIdx = scene ? (sceneToSection.get(scene.id) ?? null) : null;
  const hasScheduleInfo = sectionIdx != null;

  const commitField = useCallback((sceneId: string, field: string, value: string) => {
    if (field === 'cast' || allBreakdownCats.includes(field)) {
      addNewElements(dispatch, queue, field, value, field === 'cast' ? castMembers : (breakdownElements[field] || []), project.customCategories);
      const scene = scenes.find(s => s.id === sceneId);
      if (scene) void linkGuard.tryCommitSceneEdit(scene, { [field]: value });
      return;
    }
    if (field === 'sceneNumber') {
      const target = scenes.find(s => s.id === sceneId);
      if (target) trySetSceneNumber(target, value);
      return;
    }
    if (field === 'pageCount') {
      if (value === '') {
        dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, pageCount: '', pageCountDecimal: 0 } });
        return;
      }
      const decimal = parsePageCount(value);
      dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, pageCount: formatPageCount(decimal), pageCountDecimal: decimal } });
      return;
    }
    let processed = value;
    if (field === 'set') processed = value.toUpperCase();
    if (field === 'location') {
      const name = value.trim();
      if (name) {
        // Entity-dropdown style: typing a brand-new location creates it in the
        // Locations DB under the "Set" type (falling back to the first type /
        // "other") so it shows up in the Locations Manager — not just free-text
        // on the scene.
        const exists = (project.locations || []).some(l =>
          resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng).toLowerCase() === name.toLowerCase(),
        );
        if (!exists) {
          const types = project.locationTypes || [];
          const type = types.some(t => t.key === 'set') ? 'set' : (types[0]?.key ?? 'other');
          dispatch({ type: 'ADD_LOCATION', payload: { location: { id: generateUUID(), name, type } } });
        }
      }
      dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, location: name } });
      return;
    }
    dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, [field]: processed } });
  }, [dispatch, breakdownElements, castMembers, allBreakdownCats, scenes, linkGuard, queue, project, trySetSceneNumber]);

  const commitFieldRef = useRef(commitField);
  commitFieldRef.current = commitField;

  const commitTextEdits = useCallback(() => {
    const e = editsRef.current;
    if (Object.keys(e).length === 0) return;
    for (const [id, edit] of Object.entries(e)) {
      if (!edit) continue;
      const rec = edit as Record<string, any>;
      for (const [field, val] of Object.entries(rec)) {
        if (val !== undefined && val !== '') {
          commitFieldRef.current(id, field, val);
        }
      }
    }
    setEdits({});
  }, []);

  const goTo = useCallback((n: number) => {
    follow.noteUserChange();
    commitTextEdits();
    const idx = Math.max(0, Math.min(orderedScenes.length - 1, n));
    setIndex(idx); setSheetInput(String(idx + 1));
    lastReportedIndexRef.current = idx;
    onIndexChange?.(idx);
  }, [orderedScenes.length, onIndexChange, commitTextEdits, follow]);

  // A scene inserted by New/Duplicate is revealed once it lands in the view
  // order — `orderedScenes` in the dispatch render is still the old list, so
  // resolving the position here (not in the click handler) keeps every order
  // mode correct.
  const pendingRevealRef = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingRevealRef.current;
    if (!id) return;
    const idx = orderedScenes.findIndex(s => s.id === id);
    if (idx < 0) return;
    pendingRevealRef.current = null;
    goTo(idx);
  }, [orderedScenes, goTo]);

  const update = useCallback((field: string, value: any) => {
    if (!scene || locked) return;
    setEdits(prev => {
      const existing = prev[scene.id] || {} as Partial<Scene>;
      return { ...prev, [scene.id]: { ...existing, [field]: value } };
    });
  }, [scene, locked]);

  const val = useCallback((field: string): any => {
    if (!scene) return '';
    const cur = (currentEdits as any)[field];
    return cur !== undefined ? cur : (scene as any)[field] || '';
  }, [scene, currentEdits]);

  const createNewScene = useCallback(() => {
    commitTextEdits();
    const newId = generateUUID();
    pendingRevealRef.current = newId;
    dispatch({
      type: 'ADD_SCENE',
      payload: {
        id: newId,
        sceneNumber: '',
        pageCount: '',
        pageCountDecimal: 0,
        scriptDay: '',
        intExt: '' as any,
        set: '',
        location: '',
        dayNight: '' as any,
        description: '',
        cast: '',
        notes: '',
        backgroundActors: '',
        stunts: '',
        vehicles: '',
        props: '',
        wardrobe: '',
        makeup: '',
        sfx: '',
        vfx: '',
        sound: '',
        music: '',
        animalsAndWranglers: '',
        weapons: '',
        greenery: '',
        artDept: '',
      }
    });
  }, [commitTextEdits, dispatch]);

  const duplicateScene = useCallback(() => {
    if (!scene) return;
    commitTextEdits();
    requestSceneDuplicate({ scene, onConfirm: (dup) => {
      pendingRevealRef.current = dup.id;
      dispatch({ type: 'INSERT_SCENE_AT', payload: { index: scenes.indexOf(scene) + 1, scene: dup } });
    } });
  }, [scene, scenes, dispatch, commitTextEdits, requestSceneDuplicate]);

  const deleteCurrentScene = useCallback(() => {
    if (!scene) return;
    setEdits({});
    dispatch({ type: 'DELETE_SCENE', payload: scene.id });
    const newIdx = Math.min(index, Math.max(0, orderedScenes.length - 2));
    setIndex(newIdx);
    setSheetInput(String(newIdx + 1));
    lastReportedIndexRef.current = newIdx;
    onIndexChange?.(newIdx);
  }, [scene, index, dispatch, orderedScenes.length, onIndexChange]);

  const breakdownItems = useMemo(() => {
    const result: Record<string, { id: string; name: string; boardId?: string }[]> = {};
    for (const cat of allBreakdownCats) {
      if (cat === 'notes') continue;
      const isCast = cat === 'cast';
      const stored: { id: string; name: string; boardId?: string }[] = isCast ? castMembers : (breakdownElements[cat] || []);
      const nameMap = new Map(stored.map(e => [isCast ? (e.id || e.name).toLowerCase() : e.name.toLowerCase(), e]));
      const items: { id: string; name: string; boardId?: string }[] = [];
      const addItem = (iid: string, iname: string, boardId?: string) => {
        const k = (iid || iname).toLowerCase();
        if (items.some(i => (i.id || i.name).toLowerCase() === k)) return;
        if (isCast) {
          const nameIdx = items.findIndex(i => i.name.toLowerCase() === iname.toLowerCase());
          if (nameIdx >= 0) {
            if (!items[nameIdx].id && iid) items[nameIdx] = { id: iid, name: iname, boardId: iid };
            return;
          }
        }
        items.push({ id: iid, name: iname, boardId: boardId || (isCast ? iid : undefined) });
      };
      for (const e of stored) addItem(e.id || e.name, e.name, isCast ? (e.id || e.name) : boardIdOf(e, cat));
      for (const s of scenes) {
        const raw = isCast ? s.cast : (s as any)[cat] || '';
        for (const v of getFieldItems(cat, raw, project.customCategories)) {
          const matched = nameMap.get(v.toLowerCase()); addItem(matched?.id || v, matched?.name || v, matched ? boardIdOf(matched, cat) : undefined);
        }
      }
      if (scene) {
        const ev = (edits[scene.id] as Record<string, any>)?.[cat];
        if (ev) for (const v of getFieldItems(cat, ev, project.customCategories)) { const matched = nameMap.get(v.toLowerCase()); addItem(matched?.id || v, matched?.name || v, matched ? boardIdOf(matched, cat) : undefined); }
      }
      result[cat] = items;
    }
    return result;
  }, [scenes, breakdownElements, castMembers, edits, scene, project.customCategories]);

  const setItems = useMemo(() => {
    const sets = new Map<string, string>();
    for (const s of scenes) { const v = s.set.trim().toUpperCase(); if (v) sets.set(v, v); }
    (breakdownElements['set'] || []).forEach(e => { const v = e.name.toUpperCase(); if (v) sets.set(v, v); });
    const boardIds = new Map((breakdownElements['set'] || []).map(e => [e.name.toUpperCase(), e.boardId || '']));
    return [...sets.entries()].map(([id, name]) => ({ id, name, boardId: boardIds.get(name) || undefined })).sort((a, b) => a.id.localeCompare(b.id));
  }, [scenes, breakdownElements]);

  const locationItems = useMemo(() => {
    const seen = new Set<string>();
    const out: { id: string; name: string }[] = [];
    (project.locations || []).forEach(l => {
      const t = resolvedLocationName(l.name, l.address, l.place, l.lat, l.lng).trim();
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push({ id: t, name: t }); }
    });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [project.locations]);

  const blurOnEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !isImeConfirm(e)) { e.preventDefault(); (e.target as HTMLElement).blur(); } };

  useEffect(() => {
    return () => commitTextEdits();
  }, []);

  const inputCls = "w-full border-0 px-0 py-0 text-xs focus:outline-none focus:ring-0 bg-transparent";

  if (scenes.length === 0) return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[var(--ui-card-bg)] gap-4">
      <p className="text-sm text-[color:var(--ui-text-muted)]">No scenes defined yet.</p>
      <button
        onClick={createNewScene}
        disabled={locked}
        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--ui-text-strong)] text-[var(--ui-panel-bg)] text-sm font-medium hover:bg-[var(--ui-text)] transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <Plus className="w-4 h-4" />
        Create First Scene
      </button>
    </div>
  );

  const navBar = scenes.length > 0 ? (
    <div className="shrink-0 flex items-center justify-between px-4 py-2.5 rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm">
      <div className="flex items-center gap-2.5">
        <button onClick={() => goTo(index - 1)} disabled={index === 0} className="p-1 rounded-md hover:bg-[var(--ui-card-band)] transition-colors disabled:opacity-30"><ChevronLeft className="w-4 h-4 text-[color:var(--ui-text-muted)]" /></button>
        <div className="flex items-center gap-1 text-sm">
          <span className="text-[color:var(--ui-text-faint)]">Sheet</span>
          <input type="text" inputMode="numeric" enterKeyHint="go" aria-label="Sheet number" value={sheetInput} onChange={e => setSheetInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !isImeConfirm(e)) { const n = parseInt(sheetInput, 10); if (n >= 1 && n <= scenes.length) goTo(n - 1); } }} className="w-12 text-center border border-[color:var(--ui-border)] rounded-md px-1 py-0.5 text-sm font-semibold text-[color:var(--ui-text-strong)] focus:outline-none focus:ring-1 focus:ring-[color:var(--ui-text-strong)]" />
          <span className="text-[color:var(--ui-text-faint)]">of {scenes.length}</span>
          {scene?.duplicateKind === 'coverage' && (
            <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-blue-700" title="Coverage / second unit — same number, schedule-only copy">Copy</span>
          )}
        </div>
        <button onClick={() => goTo(index + 1)} disabled={index >= scenes.length - 1} className="p-1 rounded-md hover:bg-[var(--ui-card-band)] transition-colors disabled:opacity-30"><ChevronRight className="w-4 h-4 text-[color:var(--ui-text-muted)]" /></button>
        <ToolbarDivider />
        <Button onClick={createNewScene} disabled={locked} title="New Scene Sheet" aria-label="New">
          <Plus className="w-3.5 h-3.5" />
        </Button>
        <Button onClick={duplicateScene} disabled={locked} title="Duplicate Scene Sheet" aria-label="Duplicate">
          <CopyPlus className="w-3.5 h-3.5" />
        </Button>
      </div>
      <Button variant="danger-ghost" onClick={deleteCurrentScene} disabled={locked} title="Delete Scene Sheet" aria-label="Delete">
        <Trash2 className="w-3.5 h-3.5" />
      </Button>
    </div>
  ) : null;

  const orderMenu = (
    <DropdownMenu
      open={orderMenuOpen}
      onOpenChange={setOrderMenuOpen}
      width="w-52"
      theme="light"
      trigger={
        <Button>
          <ListOrdered className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{ORDER_LABELS[order]}</span>
          <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-muted)]" />
        </Button>
      }
    >
      {(['sheet', 'sceneNumber', 'stripboard'] as const).map(o => (
        <DropdownItem
          key={o}
          onClick={() => switchOrder(o)}
          icon={order === o ? <Check className="w-3.5 h-3.5" /> : undefined}
        >
          {ORDER_LABELS[o]}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );

  /** Board ID visibility toggle (roadmap 321) — the pref defaults to Cast
   *  only; "All elements" brings the 305 numbering back in the sheet/pickers. */
  const idsMenu = (
    <DropdownMenu
      open={idsMenuOpen}
      onOpenChange={setIdsMenuOpen}
      width="w-52"
      theme="light"
      trigger={
        <Button title="Board IDs shown in the sheet and element pickers">
          <Hash className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{boardIdDisplay === 'all' ? 'IDs: All' : 'IDs: Cast'}</span>
          <ChevronDown className="w-3 h-3 shrink-0 text-zinc-500" />
        </Button>
      }
    >
      {([['cast', 'Cast only'], ['all', 'All elements']] as const).map(([mode, label]) => (
        <DropdownItem
          key={mode}
          onClick={() => setBoardIdDisplay(mode)}
          icon={boardIdDisplay === mode ? <Check className="w-3.5 h-3.5" /> : undefined}
        >
          {label}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );

  const sheetNav = (
    <>
      <button onClick={() => goTo(index - 1)} disabled={index === 0} className="p-1 rounded hover:bg-[var(--ui-card-band)] transition-colors disabled:opacity-30"><ChevronLeft className="w-4 h-4 text-[color:var(--ui-text-muted)]" /></button>
      <span className="text-[11px] text-[color:var(--ui-text-muted)]">Sheet</span>
      <input type="text" inputMode="numeric" enterKeyHint="go" aria-label="Sheet number" value={sheetInput} onChange={e => setSheetInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !isImeConfirm(e)) { const n = parseInt(sheetInput, 10); if (n >= 1 && n <= scenes.length) goTo(n - 1); } }} className="w-10 text-center border border-[color:var(--ui-border)] rounded px-1 py-0.5 text-[11px] font-semibold text-[color:var(--ui-text-strong)] focus:outline-none focus:ring-1 focus:ring-[color:var(--ui-text-strong)]" />
      <span className="text-[11px] text-[color:var(--ui-text-muted)]">of {scenes.length}</span>
      <button onClick={() => goTo(index + 1)} disabled={index >= scenes.length - 1} className="p-1 rounded hover:bg-[var(--ui-card-band)] transition-colors disabled:opacity-30"><ChevronRight className="w-4 h-4 text-[color:var(--ui-text-muted)]" /></button>
    </>
  );

  const scriptPaneToggle = (
    <ScriptPaneToggle open={scriptPane.open} onToggle={() => scriptPane.setOpen(!scriptPane.open)} />
  );

  /* Phone portrait (roadmap 267 PoC): the Sheet toolbar keeps ONLY the view
     options (the order menu), the sheet navigation and the script-pane
     toggle — no scene create/duplicate/delete actions. */
  const headerContent = scenes.length > 0 ? (
    phone ? (
      <>
        {orderMenu}
        {idsMenu}
        <ToolbarDivider />
        {sheetNav}
        <ToolbarDivider />
        {scriptPaneToggle}
      </>
    ) : (
      <>
        {orderMenu}
        {idsMenu}
        <ToolbarDivider />
        {sheetNav}
        <ToolbarDivider />
        <Button variant="primary" cloud={accent} onClick={createNewScene} disabled={locked} title="New Scene Sheet" aria-label="New">
          <Plus className="w-3 h-3" />
        </Button>
        <Button onClick={duplicateScene} disabled={locked} title="Duplicate Scene Sheet" aria-label="Duplicate">
          <CopyPlus className="w-3 h-3" />
        </Button>
        <Button variant="danger-ghost" onClick={deleteCurrentScene} disabled={locked} title="Delete Scene Sheet" aria-label="Delete">
          <Trash2 className="w-3 h-3" />
        </Button>
        <ToolbarDivider />
        {scriptPaneToggle}
      </>
    )
  ) : null;

  return (
    <div className="flex-1 flex h-full min-h-0 w-full">
    <div ref={containerRef} onScroll={presenceScroll.notify} className={`flex-1 flex flex-col h-full min-w-0 bg-[var(--ui-card-band)] overflow-y-auto island-inset-l island-inset-r ${phone ? 'pb-safe-or-16' : ''}`} style={phone ? undefined : { paddingBottom: 'calc(160px + env(safe-area-inset-bottom, 0px))' }}>
      {headerTarget && headerContent ? createPortal(headerContent, headerTarget) : null}

      {scene && (() => {
        const colors = sceneStyle(scene, project.colorPalette?.sceneColors, getFallbackStripColors(project.colorPalette), project.colorPalette?.colorRules, project.customCategories);
        return (
          <div
            data-sheet-sticky
            className="sticky top-0 z-10 shrink-0 w-full flex items-center gap-3 px-4 py-1.5 cursor-pointer select-none"
            style={{ background: colors.background, color: colors.color }}
            onClick={(e) => { if (e.shiftKey && onOpenScheduleInPopout) { onOpenScheduleInPopout(scene.id); } else { onOpenSchedule?.(scene.id); } }}
            title={onOpenScheduleInPopout ? 'Click to open in Schedule · Shift+Click to open in new window' : 'Click to open in Schedule'}
          >
            {hasScheduleInfo ? (
              <>
                <span className="font-bold text-sm whitespace-nowrap">{sectionLabelMap.get(sectionIdx!) ?? `Day ${sectionIdx! + 1}`}</span>
                <span className="flex-1 text-center text-xs font-semibold opacity-80">
                  Date: {sectionDateMap.get(sectionIdx!) ? formatDateLong(sectionDateMap.get(sectionIdx!)!) : ''}
                </span>
              </>
            ) : (
              <span className="text-center text-xs font-semibold opacity-80 w-full">Unscheduled</span>
            )}
          </div>
        );
      })()}

      <div className="max-w-4xl mx-auto w-full flex flex-col px-4 py-3 gap-3">
        {!headerTarget && navBar}

        <SceneSheetFields
          scene={scene}
          val={val}
          update={update}
          commitField={commitField}
          commitTextEdits={commitTextEdits}
          readOnly={locked}
          inputCls={inputCls}
          blurOnEnter={blurOnEnter}
          setItems={setItems}
          locationItems={locationItems}
          breakdownItems={breakdownItems}
          allBreakdownCats={allBreakdownCats}
          allBreakdownLabel={allBreakdownLabel}
          palette={project.colorPalette}
          customCategories={project.customCategories}
          anchoredByCategory={anchoredByCategory}
          sheetNumber={scenes.indexOf(scene) + 1}
        />

        {/* Notes */}
      </div>
    </div>
      <SceneScriptPane
        sceneNumber={scene?.sceneNumber}
        open={scriptPane.open}
        width={scriptPane.width}
        onWidthChange={scriptPane.setWidth}
      />
      {sceneNumberCollisionModal}
    </div>
  );
}
