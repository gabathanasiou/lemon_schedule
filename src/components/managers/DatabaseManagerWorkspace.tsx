import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, UserPlus } from 'lucide-react';
import { ThemeScope, searchMenuContent } from '@gabriel/ui-kit';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import { useProject, useProjectTheme } from '../../store';
import { projectAccentOf } from '../../lib/projectTheme';
import { useDialog } from '../Dialog';
import { useFollowView } from '../../lib/supabase/useFollowView';
import ToolbarDivider from '../ToolbarDivider';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import Button from '../Button';
import { TableCopyMenuButton } from '../TableCopyMenu';
import { LabelModal } from '../elements/CategoryModals';
import { MergeRowsModal } from '../elements/MergeRowsModal';
import ClassicManagerTable from './ClassicManagerTable';
import ManagerWorkspaceSidebar from './ManagerWorkspaceSidebar';
import WorkspaceViewSwitcher from './WorkspaceViewSwitcher';
import { GlideGridShell, type GlideRow, type GlideShellApi, type GlideShellConfig } from '../../lib/glideShell';
import { useRowBuffer, type CommitResult } from '../../lib/rowBuffer';
import { useScrolledLeft } from '../../lib/useScrolledLeft';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { useSupabaseAuth } from '../../lib/supabase/auth';
import {
  computeManagerDiff,
  type ManagerRow,
  type ManagerSavePlan,
  type ManagerSortMode,
} from '../../lib/managerShell';
import type { ManagerWorkspaceConfig } from '../../lib/managerWorkspaceConfig';
import {
  canSwitchWorkspaceView,
  indexWorkspaceRowsByKey,
  normalizeWorkspaceCategory,
  resolveSearchFlashKeys,
  resolveSearchJumpKey,
  writeManagerWorkspaceViewPref,
  type WorkspaceView,
} from '../../lib/managerWorkspace';
import type { ManagerSearchHit, ManagerSearchRecord } from '../../lib/managerSearch';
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

interface MergeInfo {
  sourceNames: string[];
  targetName: string;
}

interface SearchJump {
  categoryKey: string;
  rowKeys: string[];
  rowKey: string;
}

/**
 * Unified database manager workspace (roadmap 405, following 330's Element
 * Manager pattern). One composition root owns the category sidebar + deep
 * search, the shared `useRowBuffer` write/merge engine, selected-record
 * identity, pending-edit flushing, the local Classic/Glide view preference
 * and the route/view callback. The classic editable table and the full-height
 * Glide shell are peer renderers over the same records; domain rules stay in
 * the manager and Glide configs.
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

  const categories = useMemo(() => manager.categories(project), [manager, project]);
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;

  const [categoryKey, setCategoryKey] = useState(() => normalizeWorkspaceCategory(categories, initialCategory));
  const categoryKeyRef = useRef(categoryKey);
  categoryKeyRef.current = categoryKey;

  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryGroup, setNewCategoryGroup] = useState('Other');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [sortMode, setSortMode] = useState(manager.sortModes[0]?.key || '');

  const [mergeDialog, setMergeDialog] = useState<{ label: string; merges: MergeInfo[] } | null>(null);
  const pendingPlanRef = useRef<{ scope: string; plan: ManagerSavePlan } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const tableScrolled = useScrolledLeft(scrollRef);
  const [pendingSearchJump, setPendingSearchJump] = useState<SearchJump | null>(null);
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(new Set());

  // Shared record selection by stable key (row id in both views). The Glide
  // grid updates the ref only (no re-render while an editor is open); the
  // classic table keeps React state for its selected-row attribute.
  const selectedKeyRef = useRef<string | null>(null);
  const selectedCategoryRef = useRef<string | null>(null);
  const [selectedKey, setSelectedKeyState] = useState<string | null>(null);
  const glideApiRef = useRef<GlideShellApi | null>(null);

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
  /** Switch the category + classic row buffer without touching selection. */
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
    if (changed && !opts?.preserveSelection) {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
    return true;
  }, [applyCategoryKey]);

  const glideRows = useMemo<GlideRow[]>(() => baseGlide.buildRows(project), [baseGlide, project]);
  const glideRowsByKey = useMemo(() => indexWorkspaceRowsByKey(glideRows), [glideRows]);

  const jumpToGlideCategory = useCallback((key: string) => {
    const row = glideRows.find(r => r.categoryKey === key);
    if (!row) return;
    selectedKeyRef.current = row.key;
    selectedCategoryRef.current = row.categoryKey;
    requestAnimationFrame(() => {
      glideApiRef.current?.scrollToRowKey(row.key, { select: true, colKey: 'name' });
    });
  }, [glideRows]);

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
    const prev = categoryKeyRef.current;
    const changed = newKey !== prev;
    if (!applyCategoryKey(newKey)) return;
    if (view === 'glide') {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      jumpToGlideCategory(newKey);
    } else if (changed) {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
  }, [follow, applyCategoryKey, view, jumpToGlideCategory]);

  // Categories changing externally (role/type deleted): fall back to the first.
  useEffect(() => {
    if (categories.some(c => c.key === categoryKeyRef.current)) return;
    if (pendingPlanRef.current) return;
    const next = categories[0]?.key || '';
    if (next === categoryKeyRef.current) return;
    categoryKeyRef.current = next;
    buf.switchScope(next);
    setCategoryKey(next);
    selectedKeyRef.current = null;
    selectedCategoryRef.current = null;
    setSelectedKeyState(null);
    onCategoryChange?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, buf.switchScope, onCategoryChange]);

  // External category target (ProductionTab crewRoleTarget/locationTypeTarget
  // or a search surface): open that category in either view.
  useEffect(() => {
    if (!initialCategory || initialCategory === categoryKeyRef.current) return;
    if (pendingPlanRef.current) return;
    if (!applyCategoryKey(initialCategory)) return;
    if (view === 'glide') {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      jumpToGlideCategory(initialCategory);
    } else {
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
  }, [initialCategory, view, applyCategoryKey, jumpToGlideCategory]);

  // ---- Shared deep search (roadmap 172) across all categories ----------------
  const searchRecords = useMemo<ManagerSearchRecord[]>(() => {
    const identityKey = manager.fields[0]?.key || 'name';
    const out: ManagerSearchRecord[] = [];
    for (const c of categories) {
      for (const r of manager.loadRows(project, c.key)) {
        const label = r[identityKey] || r.id || r.key;
        // Subtitle = a bare VALUE, never "Label: value" — the kit matches the
        // detail text, so a field label would make searching it ("phone",
        // "address") match every row (roadmap 305).
        const subtitle = manager.fields.find(field =>
          field.key !== identityKey
          && (r[field.key] || '').trim()
          && (r[field.key] || '').trim().toLowerCase() !== label.trim().toLowerCase());
        out.push({
          categoryKey: c.key,
          categoryLabel: c.label,
          rowKey: r.key,
          label,
          detail: subtitle ? r[subtitle.key] : undefined,
          fields: manager.fields.map(f => ({ key: f.key, label: f.label, value: r[f.key] || '' })),
        });
      }
    }
    return out;
  }, [categories, project, manager]);

  const searchItems = useMemo<SearchMenuItem[]>(() => searchRecords.map(record => ({
    id: `${record.categoryKey}::${record.rowKey}`,
    label: record.label,
    group: record.categoryKey,
    fields: record.fields.map(field => ({ label: field.label, value: field.value })),
    detail: record.detail,
  })), [searchRecords]);

  const searchGroups = useMemo(
    () => categories.map(c => ({ key: c.key, label: c.label })),
    [categories],
  );

  /** A search hit opens its category (classic) or selects the row in the
   *  flat Glide grid, flashing every matching classic row. */
  const jumpToSearchHit = useCallback((hit: ManagerSearchHit, query: string) => {
    const rowKeys = searchMenuContent(searchItems, searchGroups, query).hits
      .filter(h => h.item.group === hit.categoryKey)
      .map(h => h.item.id.slice(hit.categoryKey.length + 2));
    setPendingSearchJump({ categoryKey: hit.categoryKey, rowKeys, rowKey: hit.rowKey });
    follow.noteUserChange();
    if (hit.categoryKey !== categoryKeyRef.current) {
      applyCategoryKey(hit.categoryKey);
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
  }, [searchItems, searchGroups, applyCategoryKey, follow]);

  useEffect(() => {
    if (!pendingSearchJump || categoryKey !== pendingSearchJump.categoryKey) return;
    if (view === 'glide') {
      const rowKeys = glideRows.map(r => r.key);
      const target = resolveSearchJumpKey(rowKeys, pendingSearchJump.rowKeys)
        ?? (glideRowsByKey.has(pendingSearchJump.rowKey) ? pendingSearchJump.rowKey : null);
      if (!target) { setPendingSearchJump(null); return; }
      selectedKeyRef.current = target;
      const row = glideRowsByKey.get(target);
      if (row) selectedCategoryRef.current = row.categoryKey;
      glideApiRef.current?.scrollToRowKey(target, { select: true, colKey: 'name' });
      setPendingSearchJump(null);
      return;
    }
    const rowKeys = rows.map(r => r.key);
    const flash = resolveSearchFlashKeys(rowKeys, pendingSearchJump.rowKeys);
    if (flash.length === 0) return;
    const container = scrollRef.current;
    if (!container) return;
    const trs = Array.from(container.querySelectorAll<HTMLElement>('[data-manager-row]'));
    const els = pendingSearchJump.rowKeys
      .map(key => trs.find(el => el.dataset.managerRow === key))
      .filter((el): el is HTMLElement => !!el);
    if (els.length === 0) return;
    els[0].scrollIntoView({ block: 'center' });
    const targetKey = resolveSearchJumpKey(rowKeys, pendingSearchJump.rowKeys);
    if (targetKey) {
      selectedKeyRef.current = targetKey;
      selectedCategoryRef.current = categoryKeyRef.current;
      setSelectedKeyState(targetKey);
    }
    setFlashKeys(new Set(flash));
    setPendingSearchJump(null);
  }, [pendingSearchJump, categoryKey, rows, view, glideRows, glideRowsByKey]);

  useEffect(() => {
    if (flashKeys.size === 0) return;
    const t = setTimeout(() => setFlashKeys(new Set()), 1400);
    return () => clearTimeout(t);
  }, [flashKeys]);

  // ---- View switching (classic ↔ glide) -------------------------------------
  /** Finish pending classic edits, preserve a pending merge and the selected
   *  record by identity, then request the controlled view change. */
  const requestViewSwitch = useCallback((
    nextView: WorkspaceView,
    target?: { categoryKey: string; rowKey?: string },
  ) => {
    if (nextView === view) {
      if (target?.categoryKey) {
        if (!applyCategoryKey(target.categoryKey)) return;
        if (target.rowKey) {
          selectedKeyRef.current = target.rowKey;
          selectedCategoryRef.current = target.categoryKey;
          setSelectedKeyState(nextView === 'classic' ? target.rowKey : selectedKeyRef.current);
        }
        if (nextView === 'glide' && target.rowKey) {
          glideApiRef.current?.scrollToRowKey(target.rowKey, { select: true, colKey: 'name' });
        }
      }
      return;
    }
    if (!canSwitchWorkspaceView(view, nextView, pendingPlanRef.current !== null)) return;

    if (view === 'classic') {
      const active = currentDocument.activeElement as HTMLElement | null;
      if (active && typeof active.blur === 'function' && active.closest('#portal, table.manager-table')) active.blur();
      buf.commitEdit();
      if (pendingPlanRef.current) return;
    }

    // Keep the selected record's category when returning to the classic table
    // (a Glide row selection may belong to another role/type than the sidebar).
    const desiredCategory = target?.categoryKey && categoriesRef.current.some(c => c.key === target.categoryKey)
      ? target.categoryKey
      : nextView === 'classic' && selectedKeyRef.current && selectedCategoryRef.current
        && categoriesRef.current.some(c => c.key === selectedCategoryRef.current)
        ? selectedCategoryRef.current
        : categoryKeyRef.current;
    if (desiredCategory !== categoryKeyRef.current) {
      if (!applyCategoryKey(desiredCategory)) return;
    }
    if (target?.rowKey) {
      selectedKeyRef.current = target.rowKey;
      selectedCategoryRef.current = desiredCategory;
    } else if (selectedKeyRef.current) {
      selectedCategoryRef.current = desiredCategory;
    }
    if (nextView === 'classic') setSelectedKeyState(selectedKeyRef.current);
    writeManagerWorkspaceViewPref(config.area, authUserId, project.id, nextView);
    onViewChange(nextView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, currentDocument, buf.commitEdit, applyCategoryKey, onViewChange, config.area, authUserId, project.id]);

  // View prop changes made outside the switcher (history/back-forward/direct
  // route): finish any buffered classic text and restore selection by key.
  const prevViewRef = useRef<WorkspaceView>(view);
  useEffect(() => {
    const prev = prevViewRef.current;
    if (prev === view) return;
    prevViewRef.current = view;
    if (prev === 'classic' && !pendingPlanRef.current) buf.commitEdit();
    if (view === 'classic') {
      setSelectedKeyState(selectedKeyRef.current);
      return;
    }
    if (!selectedKeyRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (selectedKeyRef.current) glideApiRef.current?.scrollToRowKey(selectedKeyRef.current, { select: true, colKey: 'name' });
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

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

  const viewSwitcher = useMemo(() => (
    <WorkspaceViewSwitcher
      area={config.area}
      viewLabel={config.viewLabel}
      view={view}
      onViewChange={requestViewSwitch}
    />
  ), [config.area, config.viewLabel, view, requestViewSwitch]);

  const glideConfig = useMemo<GlideShellConfig>(() => ({
    ...baseGlide,
    extraHeader: (
      <>
        <ToolbarDivider />
        {viewSwitcher}
      </>
    ),
    onSelectionRowKeyChange: handleGlideSelectionRowKey,
  }), [baseGlide, viewSwitcher, handleGlideSelectionRowKey]);

  // ---- Classic header controls -------------------------------------------------
  const openAdd = () => buf.addNew();

  const addCategory = (label: string): string | null => {
    const key = manager.addCategory(dispatch, label, categories, newCategoryGroup);
    if (key) onCategoryChange?.(key);
    return key;
  };

  const deleteCategory = async (key: string) => {
    if (pendingPlanRef.current) return; // a merge confirmation owns the commit
    const itemCount = manager.loadRows(project, key).length;
    const cat = categories.find(c => c.key === key) || { key, label: key };
    const conf = manager.deleteCategoryConfirm(cat, itemCount);
    const ok = await dialog.confirm({ ...conf });
    if (ok) {
      manager.deleteCategory(dispatch, key);
      if (categoryKeyRef.current === key) {
        const next = categories.filter(c => c.key !== key)[0];
        const nextKey = next?.key || '';
        selectedKeyRef.current = null;
        selectedCategoryRef.current = null;
        setSelectedKeyState(null);
        categoryKeyRef.current = nextKey;
        setCategoryKey(nextKey);
        buf.switchScope(nextKey);
        onCategoryChange?.(nextKey);
      }
    }
  };

  const applySort = (mode: ManagerSortMode) => {
    setSortMode(mode.key);
    setShowSortMenu(false);
    buf.sortRows(mode.comparator);
  };

  const headerActions = manager.renderHeaderActions?.({ dispatch, readOnly: locked, project });

  const addButton = (
    <Button variant="primary" cloud={accent} onClick={openAdd} disabled={!categories.some(c => c.key === categoryKey) || locked}>
      <UserPlus className="w-3.5 h-3.5" /> Add {manager.addNoun}
    </Button>
  );

  const classicHeaderContent = (
    <>
      {headerActions}
      <ToolbarDivider />
      <DropdownMenu open={showSortMenu} onOpenChange={setShowSortMenu} width="w-40" theme="light"
        trigger={<Button>Sort ▾</Button>}
      >
        {manager.sortModes.map(mode => (
          <DropdownItem key={mode.key} onClick={() => applySort(mode)} icon={sortMode === mode.key ? <Check className="w-3.5 h-3.5" /> : undefined}>
            {mode.label}
          </DropdownItem>
        ))}
      </DropdownMenu>
      <TableCopyMenuButton summary={copySummary} onCopy={handleCopyTable} />
      {addButton}
      <ToolbarDivider />
      {viewSwitcher}
    </>
  );

  const topBar = (
    <div className="flex items-center justify-end px-4 py-2.5 rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm shrink-0">
      <div className="flex items-center gap-1.5">{classicHeaderContent}</div>
    </div>
  );

  const category = categories.find(c => c.key === categoryKey);
  const countTotal = (key: string) => (key === categoryKey ? rows.length : manager.loadRows(project, key).length);

  return (
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex overflow-hidden">
      {view === 'classic' && headerTarget ? createPortal(classicHeaderContent, headerTarget) : null}
      <ManagerWorkspaceSidebar
        config={manager}
        categories={categories}
        categoryKey={categoryKey}
        countTotal={countTotal}
        onSelect={switchCategory}
        onAdd={() => { setNewCategoryName(''); setNewCategoryGroup('Other'); setShowAddCategory(true); }}
        onRename={row => { setRenamingKey(row.key); setRenameDraft(row.label); }}
        onDelete={key => { void deleteCategory(key); }}
        searchItems={searchItems}
        onSearchSelect={jumpToSearchHit}
        locked={locked}
      />

      <div className="flex-1 flex flex-col h-full bg-[var(--ui-card-band)] overflow-hidden">
        {view === 'classic' && !headerTarget && topBar}
        <div className="flex-1 flex flex-col h-full px-4 py-4 gap-3 min-h-0">
          <div className="flex-1 overflow-hidden rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm min-h-0 flex flex-col">
            {view === 'classic' ? (
              <ClassicManagerTable
                config={manager}
                project={project}
                category={category as CrewRole | undefined}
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
                addNew={openAdd}
              />
            ) : (
              <GlideGridShell
                config={glideConfig}
                headerTarget={headerTarget}
                onGoToManager={handleGoToManager}
                apiRef={glideApiRef}
              />
            )}
          </div>
        </div>

        {mergeDialog && (
          <MergeRowsModal
            title={manager.mergeTitle}
            intro={manager.mergeIntro}
            groups={[{
              label: mergeDialog.label,
              merges: mergeDialog.merges.map(m => ({ sourceNames: m.sourceNames, targetName: m.targetName, summary: manager.mergeSummary })),
            }]}
            onCancel={() => {
              const pending = pendingPlanRef.current;
              pendingPlanRef.current = null;
              setMergeDialog(null);
              buf.revertUncommitted();
              // Local-only rows absorbed by the cancelled merge are discarded
              // (never silently re-committed on the next view switch).
              if (pending) buf.discardLocalRows(pending.plan.dropKeys);
            }}
            onConfirm={() => {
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
          />
        )}

        <LabelModal
          title={manager.addScopeLabel}
          submitLabel="Create"
          open={showAddCategory}
          onClose={() => setShowAddCategory(false)}
          name={newCategoryName}
          onNameChange={setNewCategoryName}
          group={newCategoryGroup}
          groupOptions={manager.categoryGroupOptions}
          onGroupChange={setNewCategoryGroup}
          onSubmit={() => {
            const key = addCategory(newCategoryName);
            setShowAddCategory(false);
            if (key) switchCategory(key);
          }}
        />
        <LabelModal
          title={manager.renameScopeLabel}
          open={renamingKey !== null}
          onClose={() => setRenamingKey(null)}
          name={renameDraft}
          onNameChange={setRenameDraft}
          onSubmit={() => {
            if (renamingKey && renameDraft.trim()) {
              manager.renameCategory(dispatch, renamingKey, renameDraft.trim());
            }
            setRenamingKey(null);
          }}
        />
      </div>
    </ThemeScope>
  );
}
