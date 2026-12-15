import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ThemeScope } from '@gabriel/ui-kit';
import { useProject, useProjectTheme } from '../../store';
import { projectAccentOf } from '../../lib/projectTheme';
import { useDialog } from '../Dialog';
import { useFollowView } from '../../lib/supabase/useFollowView';
import ClassicManagerTable from './ClassicManagerTable';
import ManagerWorkspaceSidebar from './ManagerWorkspaceSidebar';
import WorkspaceViewSwitcher from './WorkspaceViewSwitcher';
import { ManagerClassicToolbar, ManagerUnifiedToolbar, type ManagerSortOption } from './ManagerToolbarControls';
import { useManagerWorkspaceToolbar } from './useManagerWorkspaceToolbar';
import ManagerWorkspaceDialogs, { type ManagerMergeInfo } from './ManagerWorkspaceDialogs';
import ManagerSidebarFrame from './ManagerSidebarFrame';
import { useManagerSearchJump } from './useManagerSearchJump';
import { useManagerLocationPicker, locationAddressCell } from './useManagerLocationPicker';
import { useNarrowManager } from './useManagerResponsive';
import { useManagerViewSwitch } from './useManagerViewSwitch';
import { useManagerCategoryAdmin } from './useManagerCategoryAdmin';
import { GlideGridShell, type GlideRow, type GlideShellApi, type GlideShellConfig } from '../../lib/glideShell';
import { useRowBuffer, type CommitResult } from '../../lib/rowBuffer';
import { useScrolledLeft } from '../../lib/useScrolledLeft';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { useSupabaseAuth } from '../../lib/supabase/auth';
import {
  computeManagerDiff,
  type ManagerRow,
  type ManagerSavePlan,
} from '../../lib/managerShell';
import type { ManagerWorkspaceConfig } from '../../lib/managerWorkspaceConfig';
import {
  MANAGER_ALL_CATEGORY_KEY,
  filterManagerGlideRows,
  findManagerGlideFocusTarget,
  indexWorkspaceRowsByKey,
  isManagerAllCategory,
  managerAllCategoryLabel,
  nextManagerSortState,
  normalizeWorkspaceCategory,
  sortManagerGlideRows,
  type ManagerGlideSort,
  type WorkspaceView,
} from '../../lib/managerWorkspace';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyInput, type TableCopyScope } from '../../lib/tableCopy';
import type { CrewRole } from '../../types';

export interface DatabaseManagerWorkspaceProps {
  config: ManagerWorkspaceConfig;
  view: WorkspaceView;
  onViewChange: (view: WorkspaceView) => void;
  headerTarget?: HTMLElement | null;
  initialCategory?: string | null;
  onCategoryChange?: (key: string) => void;
}

/**
 * Unified database manager workspace (roadmap 405, following 330's Element
 * Manager pattern; filter/search/scope work roadmap 434). One composition root
 * owns the category sidebar + deep search, the shared `useRowBuffer` write/merge
 * engine, selected-record identity, pending-edit flushing, the local
 * Classic/Glide view preference and the route/view callback. The classic
 * editable table and the full-height Glide shell are peer renderers over the
 * same records; domain rules stay in the manager and Glide configs.
 */
export default function DatabaseManagerWorkspace({
  config,
  view,
  onViewChange,
  headerTarget,
  initialCategory,
  onCategoryChange,
}: DatabaseManagerWorkspaceProps) {
  const manager = config.manager;
  const baseGlide = config.glide;
  const { state, dispatch, locked } = useProject();
  const accent = projectAccentOf(useProjectTheme());
  const dialog = useDialog();
  const project = state.present;
  const currentDocument = useCurrentDocument();
  const auth = useSupabaseAuth();
  const authUserId = auth.account?.id ?? 'local';
  const narrow = useNarrowManager();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [narrowHeaderEl, setNarrowHeaderEl] = useState<HTMLElement | null>(null);
  const { node: locationPickerNode, open: openLocationPicker } = useManagerLocationPicker();

  const categories = useMemo(() => manager.categories(project), [manager, project]);
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;

  const [categoryKey, setCategoryKey] = useState(() => normalizeWorkspaceCategory(categories, initialCategory));
  const categoryKeyRef = useRef(categoryKey);
  categoryKeyRef.current = categoryKey;

  // Glide's sidebar filter: a real category key or the All pseudo-key. Kept in
  // sync with category choices in both views so switching Classic/Glide keeps
  // the chosen filter; All is Glide-only (Classic supports one scoped buffer).
  const [glideFilterKey, setGlideFilterState] = useState(() => normalizeWorkspaceCategory(categories, initialCategory));
  const glideFilterKeyRef = useRef(glideFilterKey);
  const applyGlideFilter = useCallback((key: string) => {
    glideFilterKeyRef.current = key;
    setGlideFilterState(key);
  }, []);

  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryGroup, setNewCategoryGroup] = useState('Other');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [classicSort, setClassicSort] = useState<ManagerGlideSort | null>(null);
  const [glideSort, setGlideSort] = useState<ManagerGlideSort | null>(null);

  const [mergeDialog, setMergeDialog] = useState<{ label: string; merges: ManagerMergeInfo[] } | null>(null);
  const pendingPlanRef = useRef<{ scope: string; plan: ManagerSavePlan } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const tableScrolled = useScrolledLeft(scrollRef);

  // Shared record selection by stable key (row id in both views). The Glide
  // grid updates the ref only (no re-render while an editor is open); the
  // classic table keeps React state for its selected-row attribute.
  const selectedKeyRef = useRef<string | null>(null);
  const selectedCategoryRef = useRef<string | null>(null);
  const [selectedKey, setSelectedKeyState] = useState<string | null>(null);
  const glideApiRef = useRef<GlideShellApi | null>(null);

  // Pending add/select jobs resolved after the relevant rows render.
  const classicFocusPendingRef = useRef<Set<string> | null>(null);
  const glideAddPendingRef = useRef<Set<string> | null>(null);
  const pendingGlideJumpRef = useRef<string | null>(null);

  const categoryLabelOf = useCallback((key: string) => (
    categoriesRef.current.find(c => c.key === key)?.label || key
  ), []);

  const applyPlan = useCallback((scopeKey: string, plan: ManagerSavePlan): CommitResult => {
    if (plan.updates.length === 0 && plan.adds.length === 0 && plan.removes.length === 0) return { status: 'none' };
    dispatch({ type: 'BATCH_START' });
    manager.commitPlan(dispatch, plan, scopeKey, project);
    dispatch({ type: 'BATCH_COMMIT' });
    return { status: 'committed' };
  }, [manager, dispatch, project]);
  const applyPlanRef = useRef(applyPlan);
  applyPlanRef.current = applyPlan;

  /** One finished field edit: diff the buffer against store truth and commit
   *  it; a same-name collision hands over to the merge confirmation. */
  const commit = useCallback((scopeKey: string, buffered: ManagerRow[], editedKey?: string): CommitResult => {
    const snap = manager.loadRows(project, scopeKey);
    const identityField = manager.fields[0]?.key || 'name';
    const plan = computeManagerDiff(snap, buffered, identityField, manager.mergeableFields, manager.canMerge, editedKey);
    if (plan.merges.length > 0) {
      pendingPlanRef.current = { scope: scopeKey, plan };
      setMergeDialog({ label: categoryLabelOf(scopeKey), merges: plan.merges });
      return { status: 'pending' };
    }
    return applyPlanRef.current(scopeKey, plan);
  }, [manager, project, categoryLabelOf]);

  const buf = useRowBuffer<ManagerRow>({
    projectId: project.id,
    scope: categoryKey,
    loadRows: (scope: string) => manager.loadRows(project, scope),
    makeBlankRow: () => manager.makeBlankRow(),
    fieldsPerRow: () => manager.fields.map(f => f.key),
    reloadDeps: [project],
    commit,
    hasPendingConfirmation: () => pendingPlanRef.current !== null,
    hasContent: row => !!String(row[manager.fields[0]?.key || 'name'] ?? '').trim(),
  });
  const { rows } = buf;

  // ---- Whole-table copy (classic view): current category rows in view order -- */
  const copyColumns = useMemo(
    () => manager.fields.map(f => ({ key: f.key, label: f.label })),
    [manager.fields],
  );
  const copyInput = useMemo<TableCopyInput<ManagerRow>>(() => ({
    rows,
    viewColumns: copyColumns,
    allColumns: copyColumns,
    getValue: (row, key) => row?.[key] ?? '',
    isPhantomRow: row => manager.fields.every(f => !String(row[f.key] ?? '').trim()),
  }), [rows, copyColumns, manager.fields]);
  const copySummary = useMemo(() => summarizeTableCopy(copyInput), [copyInput]);
  const handleCopyTable = useCallback((scope: TableCopyScope) => {
    void copyTableToClipboard(copyInput, scope);
  }, [copyInput]);

  // ---- Category scope ---------------------------------------------------------
  /** Switch the classic row buffer + category without touching selection. */
  const applyCategoryKey = useCallback((newKey: string): boolean => {
    if (newKey === categoryKeyRef.current) return true;
    if (pendingPlanRef.current) return false;
    if (!categoriesRef.current.some(c => c.key === newKey)) return false;
    categoryKeyRef.current = newKey;
    buf.switchScope(newKey);
    setCategoryKey(newKey);
    onCategoryChange?.(newKey);
    return true;
  }, [buf.switchScope, onCategoryChange]);

  const switchCategoryRaw = useCallback((newKey: string, opts?: { preserveSelection?: boolean }): boolean => {
    const changed = newKey !== categoryKeyRef.current;
    if (!applyCategoryKey(newKey)) return false;
    applyGlideFilter(newKey);
    if (changed && !opts?.preserveSelection) {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
    return true;
  }, [applyCategoryKey, applyGlideFilter]);

  const allGlideRows = useMemo<GlideRow[]>(() => baseGlide.buildRows(project), [baseGlide, project]);
  const glideRows = useMemo<GlideRow[]>(
    () => sortManagerGlideRows(filterManagerGlideRows(allGlideRows, glideFilterKey), glideSort),
    [allGlideRows, glideFilterKey, glideSort],
  );
  const glideRowsByKey = useMemo(() => indexWorkspaceRowsByKey(glideRows), [glideRows]);

  // Follow (roadmap 243): the selected sidebar category mirrors through the
  // shared registration — category keys are project data, so a key this
  // client does not have is ignored. Classic-only: Glide has its own follow.
  const follow = useFollowView({
    place: { tab: 'production', sub: config.presenceSub, mode: 'manager' },
    fields: [{ key: 'managerCategory', value: categoryKey }],
    apply: (nextView) => {
      const key = nextView.managerCategory;
      if (!key || key === categoryKeyRef.current) return;
      if (!categoriesRef.current.some(c => c.key === key)) return;
      switchCategoryRaw(key);
    },
    enabled: !!config.presenceSub && view === 'classic',
  });

  const switchCategory = useCallback((newKey: string) => {
    // A category click is a view-changing click: it ends follow (S3 rule).
    follow.noteUserChange();
    if (isManagerAllCategory(newKey)) {
      if (view !== 'glide') return;
      applyGlideFilter(newKey);
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
      return;
    }
    const prev = categoryKeyRef.current;
    const prevFilter = glideFilterKeyRef.current;
    const changed = newKey !== prev;
    if (!applyCategoryKey(newKey)) return;
    applyGlideFilter(newKey);
    if (view === 'glide') {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
      // Select the category's first record. If the filter did not change, the
      // effect below would not re-run, so jump here instead.
      if (prevFilter === newKey) {
        const row = glideRows.find(r => r.categoryKey === newKey);
        if (row) {
          selectedKeyRef.current = row.key;
          selectedCategoryRef.current = row.categoryKey;
          requestAnimationFrame(() => glideApiRef.current?.scrollToRowKey(row.key, { select: true, colKey: 'name' }));
        }
      } else {
        pendingGlideJumpRef.current = newKey;
      }
    } else if (changed) {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
  }, [follow, applyCategoryKey, applyGlideFilter, view, glideRows]);

  // Categories changing externally (role/type deleted): fall back to the first.
  useEffect(() => {
    if (categories.some(c => c.key === categoryKeyRef.current)) return;
    if (pendingPlanRef.current) return;
    const next = categories[0]?.key || '';
    if (next === categoryKeyRef.current) return;
    categoryKeyRef.current = next;
    buf.switchScope(next);
    setCategoryKey(next);
    if (!isManagerAllCategory(glideFilterKeyRef.current)
      && !categories.some(c => c.key === glideFilterKeyRef.current)) {
      applyGlideFilter(next);
    }
    selectedKeyRef.current = null;
    selectedCategoryRef.current = null;
    setSelectedKeyState(null);
    if (next) onCategoryChange?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, buf.switchScope, onCategoryChange, applyGlideFilter]);

  // External category target (ProductionTab crewRoleTarget/locationTypeTarget
  // or a search surface): open that category in either view.
  useEffect(() => {
    if (!initialCategory || isManagerAllCategory(initialCategory) || initialCategory === categoryKeyRef.current) return;
    if (pendingPlanRef.current) return;
    if (!applyCategoryKey(initialCategory)) return;
    applyGlideFilter(initialCategory);
    selectedKeyRef.current = null;
    selectedCategoryRef.current = null;
    setSelectedKeyState(null);
    if (view === 'glide') pendingGlideJumpRef.current = initialCategory;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCategory, view, applyCategoryKey, applyGlideFilter]);

  // ---- Shared deep search (roadmap 172/434) across all categories ------------
  const { searchItems, searchGroups, jumpToSearchHit, flashKeys } = useManagerSearchJump({
    manager,
    categories,
    project,
    view,
    categoryKey,
    categoryKeyRef,
    glideFilterKeyRef,
    rows,
    glideRows,
    glideRowsByKey,
    scrollRef,
    glideApiRef,
    selectedKeyRef,
    selectedCategoryRef,
    setSelectedKeyState,
    applyCategoryKey,
    applyGlideFilter,
    noteUserChange: follow.noteUserChange,
  });

  // First-row jump after a Glide sidebar category click / external target.
  useEffect(() => {
    if (view !== 'glide') return;
    const targetCat = pendingGlideJumpRef.current;
    if (!targetCat || glideFilterKey !== targetCat) return;
    pendingGlideJumpRef.current = null;
    const row = glideRows.find(r => r.categoryKey === targetCat);
    if (!row) return;
    selectedKeyRef.current = row.key;
    selectedCategoryRef.current = row.categoryKey;
    requestAnimationFrame(() => glideApiRef.current?.scrollToRowKey(row.key, { select: true, colKey: 'name' }));
  }, [view, glideFilterKey, glideRows]);

  // Focus a newly added Classic row's name input.
  useEffect(() => {
    const before = classicFocusPendingRef.current;
    if (!before || view !== 'classic') return;
    const added = rows.find(r => !before.has(r.key));
    if (!added) return;
    classicFocusPendingRef.current = null;
    selectedKeyRef.current = added.key;
    selectedCategoryRef.current = categoryKeyRef.current;
    setSelectedKeyState(added.key);
    requestAnimationFrame(() => {
      const el = scrollRef.current?.querySelector<HTMLElement>(
        `[data-manager-row="${added.key}"] textarea, [data-manager-row="${added.key}"] input`,
      );
      el?.focus();
    });
  }, [rows, view]);

  // Select (and focus, when the grid is focusable) a newly added Glide row's name cell.
  useEffect(() => {
    const pending = glideAddPendingRef.current;
    if (!pending || view !== 'glide') return;
    const added = glideRows.find(r => !pending.has(r.key));
    if (!added) return;
    glideAddPendingRef.current = null;
    selectedKeyRef.current = added.key;
    selectedCategoryRef.current = added.categoryKey;
    requestAnimationFrame(() => {
      glideApiRef.current?.selectRowKey(added.key, 'name');
      glideApiRef.current?.scrollToRowKey(added.key, { select: true, colKey: 'name' });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          findManagerGlideFocusTarget(currentDocument, baseGlide.presenceScope)?.focus();
        });
      });
    });
  }, [glideRows, view, baseGlide.presenceScope, currentDocument]);

  // ---- View switching (classic ↔ glide) -------------------------------------
  const requestViewSwitch = useManagerViewSwitch({
    view,
    currentDocument,
    pendingPlanRef,
    commitEdit: buf.commitEdit,
    applyCategoryKey,
    applyGlideFilter,
    categoriesRef,
    categoryKeyRef,
    glideFilterKeyRef,
    selectedKeyRef,
    selectedCategoryRef,
    setSelectedKeyState,
    glideApiRef,
    area: config.area,
    authUserId,
    projectId: project.id,
    onViewChange,
  });

  const selectClassicRow = useCallback((key: string) => {
    selectedKeyRef.current = key;
    selectedCategoryRef.current = categoryKeyRef.current;
    setSelectedKeyState(key);
  }, []);

  const handleGlideSelectionRowKey = useCallback((rowKey: string | null, row?: GlideRow | null) => {
    if (!rowKey) return;
    selectedKeyRef.current = rowKey;
    if (row) selectedCategoryRef.current = row.categoryKey;
  }, []);

  const handleGoToManager = useCallback((categoryKey: string, rowKey?: string) => {
    requestViewSwitch('classic', { categoryKey, rowKey });
  }, [requestViewSwitch]);

  const viewSwitcher = (
    <WorkspaceViewSwitcher area={config.area} viewLabel={config.viewLabel} view={view} onViewChange={requestViewSwitch} />
  );

  // ---- Scoped Glide create / local sort / location cell ----------------------
  const scopedGlideCategory = isManagerAllCategory(glideFilterKey) ? undefined : glideFilterKey;
  const createGlideFromAddRow = useCallback((
    dispatchAction: (action: any) => void,
    colKey: string,
    val: string,
    proj: typeof project,
    categoryKey?: string,
  ) => {
    baseGlide.createFromAddRow(dispatchAction, colKey, val, proj, scopedGlideCategory ?? categoryKey);
  }, [baseGlide, scopedGlideCategory]);

  const addGlideCrewRow = useCallback((categoryOverride?: string) => {
    if (locked) return;
    const scope = categoryOverride ?? scopedGlideCategory;
    glideAddPendingRef.current = new Set(allGlideRows.map(r => r.key));
    createGlideFromAddRow(dispatch, 'name', '', project, scope);
  }, [locked, scopedGlideCategory, allGlideRows, createGlideFromAddRow, dispatch, project]);

  const addClassicRow = useCallback(() => {
    if (locked || pendingPlanRef.current) return;
    if (!categoriesRef.current.some(c => c.key === categoryKeyRef.current)) return;
    classicFocusPendingRef.current = new Set(buf.getRows().map(r => r.key));
    buf.addNew();
  }, [locked, buf.getRows, buf.addNew]);

  /** Toolbar primary Add: Classic keeps its scoped buffer/add; Locations opens
   *  the shared Location Picker seeded with the active type in either view;
   *  Crew Glide adds into the active role (All offers a role picker instead). */
  const openAdd = useCallback(() => {
    if (locked) return;
    if (config.area === 'locations') {
      const typeKey = view === 'glide'
        ? (isManagerAllCategory(glideFilterKey) ? '' : glideFilterKey)
        : categoryKeyRef.current;
      openLocationPicker(typeKey);
      return;
    }
    if (view === 'classic') {
      addClassicRow();
      return;
    }
    if (!isManagerAllCategory(glideFilterKey)) addGlideCrewRow();
  }, [locked, config.area, view, glideFilterKey, openLocationPicker, addClassicRow, addGlideCrewRow]);

  const handleGlideSortPick = useCallback((key: string) => {
    setGlideSort(prev => nextManagerSortState(prev, key));
  }, []);

  const glideSortOptions = useMemo<ManagerSortOption[]>(
    () => baseGlide.columnDefs
      .filter(c => c.key !== 'actions')
      .map(c => ({ key: c.key, label: c.label || c.key })),
    [baseGlide.columnDefs],
  );
  const classicSortOptions = useMemo<ManagerSortOption[]>(
    () => manager.sortModes.map(m => ({ key: m.key, label: m.label })),
    [manager.sortModes],
  );
  const handleClassicSort = useCallback((key: string) => {
    const mode = manager.sortModes.find(m => m.key === key);
    if (!mode) return;
    const next = nextManagerSortState(classicSort, key);
    setClassicSort(next);
    const comparator = next.direction === 'asc'
      ? mode.comparator
      : (a: ManagerRow, b: ManagerRow) => -mode.comparator(a, b);
    buf.sortRows(comparator);
  }, [manager.sortModes, classicSort, buf.sortRows]);

  const toggleSidebar = useCallback(() => setSidebarOpen(open => !open), []);
  const { commonToolbar, csvNode, linksNode } = useManagerWorkspaceToolbar({
    area: config.area,
    manager,
    baseGlide,
    project,
    dispatch,
    locked,
    accent,
    view,
    categoryKey,
    glideFilterKey,
    categories,
    openAdd,
    addGlideCrewRow,
    viewSwitcher,
    narrow,
    sidebarOpen,
    onToggleSidebar: toggleSidebar,
  });

  const glideConfig = useMemo<GlideShellConfig>(() => ({
    ...baseGlide,
    buildRows: (proj) => sortManagerGlideRows(
      filterManagerGlideRows(baseGlide.buildRows(proj), glideFilterKey),
      glideSort,
    ),
    createFromAddRow: createGlideFromAddRow,
    // Local table sort only: the header sort menu never rewrites project order.
    sortAction: (_dispatch, key, direction) => {
      setGlideSort(prev => nextManagerSortState(prev, key, direction));
    },
    renderCell: (ctx) => {
      if (config.area === 'locations' && ctx.colKey === 'address') {
        return locationAddressCell(ctx, openLocationPicker);
      }
      return baseGlide.renderCell?.(ctx) ?? null;
    },
    // Host-owned unified toolbar (roadmap 434): no default Filter/Edit/Info
    // chrome, identical controls to Classic.
    renderToolbar: (ctx) => (
      <ManagerUnifiedToolbar
        {...commonToolbar}
        idPrefix={`${config.area}-glide`}
        sortOptions={glideSortOptions}
        sort={glideSort}
        onSort={handleGlideSortPick}
        copySummary={ctx.copySummary}
        onCopy={ctx.handleCopyTable}
        viewChrome={{
          presenceScope: baseGlide.presenceScope,
          model: ctx.columnView,
          fontSize: ctx.fontSize,
          setFontSize: ctx.setFontSize,
          smoothScroll: ctx.smoothScroll,
          setSmoothScroll: ctx.setSmoothScroll,
        }}
      />
    ),
    onSelectionRowKeyChange: handleGlideSelectionRowKey,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [
    baseGlide, glideFilterKey, glideSort, createGlideFromAddRow, config.area, openLocationPicker,
    glideSortOptions, handleGlideSortPick, handleGlideSelectionRowKey, commonToolbar,
  ]);

  // ---- Classic header controls -------------------------------------------------
  const { addCategory, deleteCategory } = useManagerCategoryAdmin({
    manager,
    categories,
    project,
    dispatch,
    dialog,
    newCategoryGroup,
    onCategoryChange,
    switchScope: buf.switchScope,
    setCategoryKey,
    applyGlideFilter,
    categoryKeyRef,
    glideFilterKeyRef,
    selectedKeyRef,
    selectedCategoryRef,
    setSelectedKeyState,
  });

  const classicToolbar = (
    <ManagerClassicToolbar
      {...commonToolbar}
      idPrefix={`${config.area}-classic`}
      sortOptions={classicSortOptions}
      sort={classicSort}
      onSort={handleClassicSort}
      copySummary={copySummary}
      onCopy={handleCopyTable}
      columnDefs={baseGlide.columnDefs}
      widthStorageKey={baseGlide.widthStorageKey}
      presenceScope={baseGlide.presenceScope}
      projectId={project.id}
    />
  );

  const topBar = (
    <div className="flex items-center justify-end px-4 py-2.5 rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm shrink-0">
      <div className="flex items-center gap-1.5">{classicToolbar}</div>
    </div>
  );

  const countTotal = useCallback((key: string): number => {
    const countOf = (k: string) => (k === categoryKey ? rows.length : manager.loadRows(project, k).length);
    if (key === MANAGER_ALL_CATEGORY_KEY) return categories.reduce((sum, c) => sum + countOf(c.key), 0);
    return countOf(key);
  }, [categoryKey, rows.length, categories, manager, project]);

  const sidebarNode = (
    <ManagerWorkspaceSidebar
      config={manager}
      categories={categories}
      categoryKey={view === 'glide' ? glideFilterKey : categoryKey}
      countTotal={countTotal}
      all={view === 'glide' ? { label: managerAllCategoryLabel(manager.categoryPlural), count: countTotal(MANAGER_ALL_CATEGORY_KEY) } : null}
      onSelect={key => { switchCategory(key); if (narrow) setSidebarOpen(false); }}
      onAdd={() => { setNewCategoryName(''); setNewCategoryGroup('Other'); setShowAddCategory(true); }}
      onRename={row => { setRenamingKey(row.key); setRenameDraft(row.label); }}
      onDelete={key => { void deleteCategory(key); }}
      searchItems={searchItems}
      onSearchSelect={(hit, query) => { jumpToSearchHit(hit, query); if (narrow) setSidebarOpen(false); }}
      locked={locked}
      drawer={narrow}
      onCloseSidebar={() => setSidebarOpen(false)}
    />
  );

  return (
    <ThemeScope mode="light" surface="neutral" className="relative flex-1 flex overflow-hidden">
      {view === 'classic' && (narrow
        ? (narrowHeaderEl ? createPortal(classicToolbar, narrowHeaderEl) : null)
        : (headerTarget ? createPortal(classicToolbar, headerTarget) : null))}
      <ManagerSidebarFrame narrow={narrow} open={sidebarOpen} onClose={() => setSidebarOpen(false)}>
        {sidebarNode}
      </ManagerSidebarFrame>

      <div className="flex-1 flex flex-col h-full bg-[var(--ui-card-band)] overflow-hidden min-w-0">
        {narrow && (
          <div
            ref={el => setNarrowHeaderEl(el)}
            data-manager-narrow-header=""
            className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shrink-0"
          />
        )}
        {view === 'classic' && !headerTarget && !narrow && topBar}
        <div className="flex-1 flex flex-col h-full px-4 py-4 gap-3 min-h-0">
          <div className="flex-1 overflow-hidden rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm min-h-0 flex flex-col">
            {view === 'classic' ? (
              <ClassicManagerTable
                config={manager}
                project={project}
                category={categories.find(c => c.key === categoryKey) as CrewRole | undefined}
                rows={rows}
                locked={locked}
                flashKeys={flashKeys}
                selectedKey={selectedKey}
                onSelectRow={selectClassicRow}
                scrollRef={scrollRef}
                tableScrolled={tableScrolled}
                updateRow={buf.updateRow}
                commitEdit={buf.commitEdit}
                registerInput={buf.registerInput}
                noteFocus={buf.noteFocus}
                focusNext={buf.focusNext}
                deleteRow={buf.deleteRow}
                addNew={addClassicRow}
              />
            ) : (
              <GlideGridShell
                config={glideConfig}
                headerTarget={narrow ? narrowHeaderEl : headerTarget}
                onGoToManager={handleGoToManager}
                apiRef={glideApiRef}
              />
            )}
          </div>
        </div>

        <ManagerWorkspaceDialogs
          manager={manager}
          mergeDialog={mergeDialog}
          onCancelMerge={() => {
            const pending = pendingPlanRef.current;
            pendingPlanRef.current = null;
            setMergeDialog(null);
            buf.revertUncommitted();
            // Local-only rows absorbed by the cancelled merge are discarded
            // (never silently re-committed on the next view switch).
            if (pending) buf.discardLocalRows(pending.plan.dropKeys);
          }}
          onConfirmMerge={() => {
            const pending = pendingPlanRef.current;
            pendingPlanRef.current = null;
            setMergeDialog(null);
            if (pending) {
              // The plan is resolved either way — a merge that dispatches
              // nothing (a duplicate name carrying no new details) still
              // absorbs its local-only row.
              applyPlanRef.current(pending.scope, pending.plan);
              buf.settleCommit();
            }
          }}
          showAddCategory={showAddCategory}
          onCloseAddCategory={() => setShowAddCategory(false)}
          newCategoryName={newCategoryName}
          onNewCategoryNameChange={setNewCategoryName}
          newCategoryGroup={newCategoryGroup}
          onNewCategoryGroupChange={setNewCategoryGroup}
          onAddCategorySubmit={() => {
            const key = addCategory(newCategoryName);
            setShowAddCategory(false);
            if (key) switchCategory(key);
          }}
          renamingKey={renamingKey}
          renameDraft={renameDraft}
          onRenameDraftChange={setRenameDraft}
          onCloseRename={() => setRenamingKey(null)}
          onRenameSubmit={() => {
            if (renamingKey && renameDraft.trim()) {
              manager.renameCategory(dispatch, renamingKey, renameDraft.trim());
            }
            setRenamingKey(null);
          }}
          locationPickerNode={locationPickerNode}
        />
        {csvNode}
        {linksNode}
      </div>
    </ThemeScope>
  );
}
