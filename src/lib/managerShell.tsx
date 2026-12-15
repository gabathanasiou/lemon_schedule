import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useProject, useProjectTheme } from '../store';
import { ThemeScope, searchMenuContent } from '@gabriel/ui-kit';
import { projectAccentOf } from './projectTheme';
import { useDialog } from '../components/Dialog';
import { useFollowView } from './supabase/useFollowView';
import { generateUUID } from './utils';
import { Plus, Trash2, UserPlus, Pencil, Check } from 'lucide-react';
import SidebarNav, { SidebarNavRow } from '../components/SidebarNav';
import ToolbarDivider from '../components/ToolbarDivider';
import { useRowBuffer, type CommitResult } from './rowBuffer';
import { useScrolledLeft } from './useScrolledLeft';
import { LabelModal } from '../components/elements/CategoryModals';
import { MergeRowsModal } from '../components/elements/MergeRowsModal';
import DropdownMenu from '../components/DropdownMenu';
import DropdownItem from '../components/DropdownItem';
import Button from '../components/Button';
import { TableCopyMenuButton } from '../components/TableCopyMenu';
import { copyTableToClipboard, summarizeTableCopy, type TableCopyInput, type TableCopyScope } from './tableCopy';
import { MT_INPUT, MT_HEADER, MT_CELL, MT_ADD, useManagerTableSizes } from './managerTable';
import type { CrewRole, Project } from '../types';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { ManagerSearchHit, ManagerSearchRecord } from './managerSearch';

// ---- Generic commit-on-blur database manager ---------------------------------
//
// One manager engine (sidebar of categories + buffered table + commit-on-blur
// + merges + sort) shared by every database (crew, locations, future DBs).
// Database-specific behavior lives in a config; this shell owns the buffer,
// the commit/merge pipeline and the chrome. Roadmap 250: every field commits
// when it finishes (blur / Enter / Tab) — no Save button, no local undo.

export interface ManagerRow extends Record<string, string> {
  key: string;
  id: string;
}

export interface ManagerFieldDef {
  key: string;
  label: string;
  width?: string;
  /** Plain text inputs: force typed values UPPERCASE live (e.g. crew names). */
  uppercase?: boolean;
  /** Omit for a plain text input; supply for richer editors (e.g. the address LocationPickerModal). */
  render?: (row: ManagerRow, update: (field: string, val: string) => void, readOnly: boolean, ctx: { project: Project }) => React.ReactNode;
}

export interface ManagerSavePlan {
  updates: { id: string; updates: Record<string, string> }[];
  adds: ManagerRow[];
  removes: string[];
  merges: { sourceNames: string[]; targetName: string }[];
  /** Buffered row keys absorbed by merges (new rows with no store id). */
  dropKeys: string[];
}

export interface ManagerSortMode {
  key: string;
  label: string;
  comparator: (a: ManagerRow, b: ManagerRow) => number;
}

export interface ManagerShellConfig {
  title: string;
  nounSingular: string;
  nounPlural: string;
  addNoun: string;
  categorySingular: string;
  categoryPlural: string;
  sidebarTitle: string;
  addScopeLabel: string;
  renameScopeLabel: string;
  mergeTitle: string;
  mergeIntro: string;
  mergeSummary: string;
  /** First field is the merge identity (name). */
  fields: ManagerFieldDef[];
  mergeableFields: string[];
  /** Same-name rows merge on save (crew). Set false when identical names are
   *  legitimately distinct records (locations) — no merge dialog, no absorb. */
  canMerge?: boolean;
  categories(project: Project): CrewRole[];
  /** Optional section header per category (e.g. crew departments). */
  categoryGroup?(category: CrewRole): string | undefined;
  /** Optional section (department) picker for the add-category modal. */
  categoryGroupOptions?: string[];
  addCategory(dispatch: (action: any) => void, label: string, categories: CrewRole[], group?: string): string | null;
  renameCategory(dispatch: (action: any) => void, key: string, label: string): void;
  deleteCategoryConfirm(category: CrewRole, itemCount: number): { title: string; message: string; suppressKey: string };
  deleteCategory(dispatch: (action: any) => void, key: string): void;
  loadRows(project: Project, categoryKey: string): ManagerRow[];
  makeBlankRow(): ManagerRow;
  commitPlan(dispatch: (action: any) => void, plan: ManagerSavePlan, categoryKey: string, project: Project): void;
  sortModes: ManagerSortMode[];
  /** Optional extra header/toolbar actions (roadmap 11: Crew Manager → Links). */
  renderHeaderActions?: (ctx: { dispatch: (action: any) => void; readOnly: boolean; project: Project }) => React.ReactNode;
}

const cellInputCls = MT_INPUT;

/** Name-keyed buffered diff (mirrors the crew manager's merge semantics):
 *  rows ending on the same name merge into one record; mergeable fields prefer
 *  non-empty values; blanked/removed rows delete to the database trash.
 *  `canMerge` (default true) switches the merge machinery off entirely — e.g.
 *  locations: same-named rows are distinct records and always save as-is. */
export function computeManagerDiff(snap: ManagerRow[], current: ManagerRow[], identityField: string, mergeableFields: string[], canMerge = true, editedKey?: string): ManagerSavePlan {
  const snapByKey = new Map<string, ManagerRow>(snap.map(r => [r.key, r]));
  const snapByIdentity = canMerge
    ? new Map<string, ManagerRow>(snap.map(r => [r[identityField].trim().toLowerCase(), r]))
    : null;

  const updates: ManagerSavePlan['updates'] = [];
  const adds: ManagerRow[] = [];
  const removes: string[] = [];
  const merges: ManagerSavePlan['merges'] = [];
  const dropKeys: string[] = [];
  const handled = new Set<string>();

  if (canMerge) {
  const groups = new Map<string, ManagerRow[]>();
  for (const r of current) {
    const name = r[identityField].trim().toLowerCase();
    if (!name) continue;
    const g = groups.get(name);
    if (g) g.push(r);
    else groups.set(name, [r]);
  }

  for (const [name, group] of groups) {
    if (group.length <= 1) continue;
    // Only the collision THIS edit caused (or joined) asks to merge —
    // pre-existing same-name rows must not hijack an unrelated edit.
    if (editedKey !== undefined && !group.some(r => r.key === editedKey)) continue;
    const target = group.find(r => snapByKey.get(r.key)?.name.trim().toLowerCase() === name)
      || group.find(r => snapByKey.has(r.key))
      || group[0];
    const merged: Record<string, string> = {};
    for (const f of mergeableFields) merged[f] = target[f] || '';
    const sourceNames: string[] = [];
    for (const r of group) {
      if (r.key === target.key) continue;
      const s = snapByKey.get(r.key);
      if (s) {
        removes.push(s.id);
        sourceNames.push(s[identityField]);
      } else {
        sourceNames.push(r[identityField]);
        dropKeys.push(r.key);
      }
      for (const f of mergeableFields) if (!merged[f] && r[f]) merged[f] = r[f];
      handled.add(r.key);
    }
    handled.add(target.key);
    const tSnap = snapByKey.get(target.key);
    if (tSnap) {
      const u: Record<string, string> = {};
      if (tSnap[identityField] !== target[identityField].trim()) u[identityField] = target[identityField].trim();
      for (const f of mergeableFields) if ((tSnap[f] || '') !== (merged[f] || '')) u[f] = merged[f] || '';
      if (Object.keys(u).length > 0) updates.push({ id: tSnap.id, updates: u });
    } else {
      adds.push({ ...target, [identityField]: target[identityField].trim(), ...merged });
    }
    merges.push({ sourceNames, targetName: target[identityField].trim() });
  }
  }

  for (const r of current) {
    if (handled.has(r.key)) continue;
    const s = snapByKey.get(r.key);
    const name = r[identityField].trim().toLowerCase();
    if (s) {
      if (!name) {
        removes.push(s.id);
        continue;
      }
      const u: Record<string, string> = {};
      if (s[identityField] !== r[identityField].trim()) u[identityField] = r[identityField].trim();
      for (const f of mergeableFields) if ((s[f] || '') !== (r[f] || '')) u[f] = r[f] || '';
      if (Object.keys(u).length > 0) updates.push({ id: s.id, updates: u });
    } else if (name) {
      if (!canMerge || !snapByIdentity) {
        adds.push({ ...r, [identityField]: r[identityField].trim() });
        continue;
      }
      const match = snapByIdentity.get(name);
      if (match) {
        // New row duplicates an existing record's name → absorb its details.
        const u: Record<string, string> = {};
        for (const f of mergeableFields) if (!(match[f] || '') && r[f]) u[f] = r[f];
        if (Object.keys(u).length > 0) updates.push({ id: match.id, updates: u });
        merges.push({ sourceNames: [r[identityField].trim()], targetName: match[identityField] });
        dropKeys.push(r.key);
      } else {
        adds.push({ ...r, [identityField]: r[identityField].trim() });
      }
    }
  }

  for (const s of snap) {
    if (!current.some(r => r.key === s.key)) removes.push(s.id);
  }

  return { updates, adds, removes, merges, dropKeys };
}

export const DatabaseManagerView: React.FC<{
  config: ManagerShellConfig;
  headerTarget?: HTMLElement | null;
  initialCategory?: string | null;
  onCategoryChange?: (key: string) => void;
  /** The production sub-tab this manager lives under (roadmap 243) — the
   *  presence place for category follow (`production/<sub>/manager`). */
  presenceSub?: string;
}> = ({ config, headerTarget, initialCategory, onCategoryChange, presenceSub }) => {
  const { state, dispatch, locked } = useProject();
  const accent = projectAccentOf(useProjectTheme());
  const dialog = useDialog();
  const project = state.present;
  const sizes = useManagerTableSizes();

  const categories = useMemo(() => config.categories(project), [config, project]);

  const [categoryKey, setCategoryKey] = useState(() => {
    if (initialCategory && categories.some(c => c.key === initialCategory)) return initialCategory;
    return categories[0]?.key || '';
  });
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryGroup, setNewCategoryGroup] = useState('Other');
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [sortMode, setSortMode] = useState(config.sortModes[0]?.key || '');

  const categoryLabel = (key: string) => categories.find(c => c.key === key)?.label || key;

  const [mergeDialog, setMergeDialog] = useState<{ label: string; merges: ManagerSavePlan['merges'] } | null>(null);
  const pendingPlanRef = useRef<{ scope: string; plan: ManagerSavePlan } | null>(null);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const tableScrolled = useScrolledLeft(scrollRef);
  const [pendingSearchJump, setPendingSearchJump] = useState<{ categoryKey: string; rowKeys: string[] } | null>(null);
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(new Set());

  /** Apply a computed diff (dispatch only when it carries changes). */
  const applyPlan = useCallback((scopeKey: string, plan: ManagerSavePlan): CommitResult => {
    if (plan.updates.length === 0 && plan.adds.length === 0 && plan.removes.length === 0) return { status: 'none' };
    dispatch({ type: 'BATCH_START' });
    config.commitPlan(dispatch, plan, scopeKey, project);
    dispatch({ type: 'BATCH_COMMIT' });
    return { status: 'committed' };
  }, [config, dispatch, project]);
  const applyPlanRef = useRef(applyPlan);
  applyPlanRef.current = applyPlan;

  /** One finished field edit: diff the buffer against store truth and commit
   *  it; a same-name collision hands over to the merge confirmation. */
  const commit = useCallback((scopeKey: string, buffered: ManagerRow[], editedKey?: string): CommitResult => {
    const snap = config.loadRows(project, scopeKey);
    const identityField = config.fields[0]?.key || 'name';
    const plan = computeManagerDiff(snap, buffered, identityField, config.mergeableFields, config.canMerge, editedKey);
    if (plan.merges.length > 0) {
      pendingPlanRef.current = { scope: scopeKey, plan };
      setMergeDialog({ label: categoryLabel(scopeKey), merges: plan.merges });
      return { status: 'pending' };
    }
    return applyPlanRef.current(scopeKey, plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, project]);

  const buf = useRowBuffer<ManagerRow>({
    projectId: project.id,
    scope: categoryKey,
    loadRows: (scope: string) => config.loadRows(project, scope),
    makeBlankRow: () => config.makeBlankRow(),
    fieldsPerRow: () => config.fields.map(f => f.key),
    reloadDeps: [project],
    commit,
    hasPendingConfirmation: () => pendingPlanRef.current !== null,
    hasContent: row => !!String(row[config.fields[0]?.key || 'name'] ?? '').trim(),
  });
  const { rows } = buf;

  /** Whole-table copy (roadmap 403): the classic manager's current sorted rows
   *  (buffered, including pending edits in the visible order) and all data
   *  columns in table order; blank add rows are skipped, action lanes excluded. */
  const copyColumns = useMemo(
    () => config.fields.map(f => ({ key: f.key, label: f.label })),
    [config.fields],
  );
  const copyInput = useMemo<TableCopyInput<ManagerRow>>(() => ({
    rows,
    viewColumns: copyColumns,
    allColumns: copyColumns,
    getValue: (row, key) => row?.[key] ?? '',
    isPhantomRow: row => config.fields.every(f => !String(row[f.key] ?? '').trim()),
  }), [rows, copyColumns, config.fields]);
  const copySummary = useMemo(() => summarizeTableCopy(copyInput), [copyInput]);
  const handleCopyTable = useCallback((scope: TableCopyScope) => {
    void copyTableToClipboard(copyInput, scope);
  }, [copyInput]);

  useEffect(() => {
    if (!categories.some(c => c.key === categoryKey)) {
      const next = categories[0]?.key || '';
      setCategoryKey(next);
      buf.switchScope(next);
      onCategoryChange?.(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, categoryKey]);

  const category = categories.find(c => c.key === categoryKey);

  /** Roadmap 172 — one searchable record per row across ALL categories. */
  const searchRecords = useMemo<ManagerSearchRecord[]>(() => {
    const identityKey = config.fields[0]?.key || 'name';
    const out: ManagerSearchRecord[] = [];
    for (const c of categories) {
      for (const r of config.loadRows(project, c.key)) {
        const label = r[identityKey] || r.id || r.key;
        // Subtitle = a bare VALUE, never "Label: value" — the kit matches the
        // detail text, so a field label would make searching it ("phone",
        // "address") match every row (roadmap 305).
        const subtitle = config.fields.find(field =>
          field.key !== identityKey
          && (r[field.key] || '').trim()
          && (r[field.key] || '').trim().toLowerCase() !== label.trim().toLowerCase());
        out.push({
          categoryKey: c.key,
          categoryLabel: c.label,
          rowKey: r.key,
          label,
          detail: subtitle ? r[subtitle.key] : undefined,
          fields: config.fields.map(f => ({ key: f.key, label: f.label, value: r[f.key] || '' })),
        });
      }
    }
    return out;
  }, [categories, project, config]);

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

  // Follow (roadmap 243): the selected sidebar category mirrors through the
  // shared registration — category keys are project data, so a key this
  // client does not have is ignored.
  const categoryKeyRef = useRef(categoryKey);
  categoryKeyRef.current = categoryKey;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const switchCategoryRaw = useCallback((newKey: string) => {
    // A merge confirmation from a just-blurred field owns the commit — a
    // switch that raced the blur would desync the sidebar from the buffer.
    if (pendingPlanRef.current) return;
    buf.switchScope(newKey);
    setCategoryKey(newKey);
    onCategoryChange?.(newKey);
  }, [buf.switchScope, onCategoryChange]);
  const follow = useFollowView({
    place: { tab: 'production', sub: presenceSub, mode: 'manager' },
    fields: [{ key: 'managerCategory', value: categoryKey }],
    apply: (view) => {
      const key = view.managerCategory;
      if (!key || key === categoryKeyRef.current) return;
      if (!categoriesRef.current.some(c => c.key === key)) return;
      switchCategoryRaw(key);
    },
    enabled: !!presenceSub,
  });
  const switchCategory = useCallback((newKey: string) => {
    // A category click is a view-changing click: it ends follow (S3 rule).
    follow.noteUserChange();
    switchCategoryRaw(newKey);
  }, [follow, switchCategoryRaw]);

  /** A search hit opens its category and flags every matching row in it. */
  const jumpToSearchHit = useCallback((hit: ManagerSearchHit, query: string) => {
    // Reuse the kit's matcher — the flashed rows must be exactly the hits the
    // user saw (a second matcher drifted on field snippets/keywords). Row keys
    // ride the `category::row` item id.
    const rowKeys = searchMenuContent(searchItems, searchGroups, query).hits
      .filter(h => h.item.group === hit.categoryKey)
      .map(h => h.item.id.slice(hit.categoryKey.length + 2));
    setPendingSearchJump({ categoryKey: hit.categoryKey, rowKeys });
    switchCategory(hit.categoryKey);
  }, [searchItems, searchGroups, switchCategory]);

  // Scroll only the first match into view; flash every matching row.
  useEffect(() => {
    if (!pendingSearchJump || categoryKey !== pendingSearchJump.categoryKey) return;
    const container = scrollRef.current;
    if (!container) return;
    const trs = Array.from(container.querySelectorAll<HTMLElement>('[data-manager-row]'));
    const els = pendingSearchJump.rowKeys
      .map(key => trs.find(el => el.dataset.managerRow === key))
      .filter((el): el is HTMLElement => !!el);
    if (els.length === 0) return;
    els[0].scrollIntoView({ block: 'center' });
    setFlashKeys(new Set(pendingSearchJump.rowKeys));
    setPendingSearchJump(null);
  }, [pendingSearchJump, categoryKey, rows]);

  useEffect(() => {
    if (flashKeys.size === 0) return;
    const t = setTimeout(() => setFlashKeys(new Set()), 1400);
    return () => clearTimeout(t);
  }, [flashKeys]);

  /** Add button: appends an inline blank row (user decision — no modal in the
   *  Crew Manager; the Add Crew Member modal stays on the day-slot/template
   *  entry points in the Day Manager). */
  const openAdd = () => {
    buf.addNew();
  };

  const addCategory = (label: string): string | null => {
    const key = config.addCategory(dispatch, label, categories, newCategoryGroup);
    if (key) onCategoryChange?.(key);
    return key;
  };

  const deleteCategory = async (key: string) => {
    if (pendingPlanRef.current) return; // a merge confirmation owns the commit
    const itemCount = config.loadRows(project, key).length;
    const cat = categories.find(c => c.key === key) || { key, label: key };
    const conf = config.deleteCategoryConfirm(cat, itemCount);
    const ok = await dialog.confirm({ ...conf });
    if (ok) {
      config.deleteCategory(dispatch, key);
      if (categoryKey === key) {
        const next = categories.filter(c => c.key !== key)[0];
        const nextKey = next?.key || '';
        setCategoryKey(nextKey);
        buf.switchScope(nextKey);
        onCategoryChange?.(nextKey);
      }
    }
  };

  const sidebarRows: SidebarNavRow[] = useMemo(() =>
    categories.map(c => ({ key: c.key, label: c.label, count: countTotal(c.key), group: config.categoryGroup?.(c) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categories, project, rows, categoryKey]
  );

  function countTotal(key: string): number {
    if (key === categoryKey) return rows.length;
    return config.loadRows(project, key).length;
  }

  const renderRowActions = (row: SidebarNavRow, active: boolean) => (
    <>
      <button
        onClick={(e) => { e.stopPropagation(); setRenamingKey(row.key); setRenameDraft(row.label); }}
        disabled={locked}
        title={`Rename ${config.categorySingular}`}
        className="p-0.5 rounded transition-colors hover:bg-[var(--ui-row-hover-bg)] disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <Pencil style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-[color:var(--ui-text-faint)]" />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); void deleteCategory(row.key); }}
        disabled={locked}
        title={`Delete ${config.categorySingular}`}
        className={`p-0.5 rounded transition-colors ${active ? 'hover:bg-red-900/50' : 'hover:bg-red-100'} disabled:opacity-30 disabled:cursor-not-allowed`}
      >
        <Trash2 style={{ width: sizes.iconSm, height: sizes.iconSm }} className="text-red-400" />
      </button>
    </>
  );

  const renderInput = (key: string, field: string, val: string, onChange: (v: string) => void, placeholder?: string, wrap = false, uppercase = false) => {
    const handleKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
      // Tab moves to the next field/cell (committing this one on the blur);
      // with nowhere to go it falls through to the browser's Tab — focus
      // leaves the table and the field still commits.
      if (e.key === 'Tab' && buf.focusNext(key, field)) e.preventDefault();
    };
    // The identity/name field wraps to a second line on long names (auto-sized
    // textarea, same `field-sizing: content` pattern as the day-modal notes).
    if (wrap) {
      return (
        <textarea
          ref={el => buf.registerInput(key, field, el)}
          rows={1}
          data-manager-name=""
          value={val}
          placeholder={placeholder}
          readOnly={locked}
          onChange={e => { const v = e.target.value.replace(/\n/g, ' '); onChange(uppercase ? v.toUpperCase() : v); }}
          onKeyDown={handleKey}
          onFocus={() => buf.noteFocus(key, field)}
          onBlur={buf.commitEdit}
          style={sizes.input}
          className={`${cellInputCls} [field-sizing:content] resize-none overflow-hidden leading-snug align-middle`}
        />
      );
    }
    return (
      <input
        ref={el => buf.registerInput(key, field, el)}
        type="text"
        value={val}
        placeholder={placeholder}
        readOnly={locked}
        onChange={e => onChange(uppercase ? e.target.value.toUpperCase() : e.target.value)}
        onKeyDown={handleKey}
        onFocus={() => buf.noteFocus(key, field)}
        onBlur={buf.commitEdit}
        style={sizes.input}
        className={cellInputCls}
      />
    );
  };

  const applySort = (mode: ManagerSortMode) => {
    setSortMode(mode.key);
    setShowSortMenu(false);
    buf.sortRows(mode.comparator);
  };

  const defaultInput = (field: ManagerFieldDef, r: ManagerRow, update: (f: string, v: string) => void, ro: boolean, wrap = false) =>
    renderInput(r.key, field.key, r[field.key] || '', v => update(field.key, v), field.label, wrap, !!field.uppercase);

  const addButton = (
    <Button variant="primary" cloud={accent} onClick={openAdd} disabled={!category || locked}>
      <UserPlus className="w-3.5 h-3.5" /> Add {config.addNoun}
    </Button>
  );

  const headerActions = config.renderHeaderActions?.({ dispatch, readOnly: locked, project });

  const headerContent = (
    <>
      {headerActions}
      <ToolbarDivider />
      <DropdownMenu open={showSortMenu} onOpenChange={setShowSortMenu} width="w-40" theme="light"
        trigger={
          <Button>Sort ▾</Button>
        }
      >
        {config.sortModes.map(mode => (
          <DropdownItem key={mode.key} onClick={() => applySort(mode)} icon={sortMode === mode.key ? <Check className="w-3.5 h-3.5" /> : undefined}>
            {mode.label}
          </DropdownItem>
        ))}
      </DropdownMenu>
      <TableCopyMenuButton summary={copySummary} onCopy={handleCopyTable} />
      {addButton}
    </>
  );

  const topBar = (
    <div className="flex items-center justify-end px-4 py-2.5 rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm shrink-0">
      <div className="flex items-center gap-1.5">
        {headerActions}
        <TableCopyMenuButton summary={copySummary} onCopy={handleCopyTable} />
        {addButton}
      </div>
    </div>
  );

  return (
    <ThemeScope mode="light" surface="neutral" className="flex-1 flex overflow-hidden">
      {headerTarget ? createPortal(headerContent, headerTarget) : null}
      <SidebarNav
        title={config.sidebarTitle}
        rows={sidebarRows}
        activeKey={categoryKey}
        onSelect={switchCategory}
        onAdd={() => { setNewCategoryName(''); setNewCategoryGroup('Other'); setShowAddCategory(true); }}
        addLabel={config.addScopeLabel}
        addDisabled={locked}
        renderRowActions={renderRowActions}
        searchItems={searchItems}
        onSearchSelect={jumpToSearchHit}
      />

      <div className="flex-1 flex flex-col h-full bg-[var(--ui-card-band)] overflow-hidden">
        {!headerTarget && topBar}
        <div className={`flex-1 flex flex-col h-full px-4 py-4 gap-3`}>
          <div className="flex-1 overflow-hidden rounded-xl bg-[var(--ui-panel-bg)] border border-[color:var(--ui-border)] shadow-sm min-h-0">
            <div ref={scrollRef} className="h-full overflow-auto tab-scroll pb-10">
              {category && rows.length === 0 && (
                <div className="text-xs text-[color:var(--ui-text-faint)] py-8 text-center">
                  No {config.nounPlural} in this {config.categorySingular} yet.
                </div>
              )}
              {rows.length > 0 && (
                <table className="w-full manager-table">
                  <thead>
                    <tr className="bg-[var(--ui-card-bg)]">
                      {config.fields.map((f, fi) => (
                        <th key={f.key} style={sizes.header} className={`sticky top-0 ${fi === 0 ? `left-0 z-30 ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}` : 'z-10'} bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left ${f.width || ''}`}>{f.label}</th>
                      ))}
                      <th style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] ${MT_HEADER} text-center w-12`} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, ri) => (
                      <tr
                        key={r.key}
                        data-manager-row={r.key}
                        style={flashKeys.has(r.key) ? { backgroundColor: '#fee2e2' } : undefined}
                        className={`group transition-colors ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} hover:bg-[var(--ui-card-hover)]`}
                      >
                        {config.fields.map((f, fi) => (
                          <td key={f.key} style={sizes.cell} className={`${fi === 0 ? `sticky left-0 z-10 ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} group-hover:bg-[var(--ui-card-hover)] ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}` : ''} ${MT_CELL}`}>
                            {f.render
                              ? f.render(r, (field, val) => buf.updateRow(r.key, field, val), locked, { project })
                              : defaultInput(f, r, (field, val) => buf.updateRow(r.key, field, val), locked, fi === 0)}
                          </td>
                        ))}
                        <td style={sizes.cell} className={`${MT_CELL} text-center`}>
                          <button title={`Delete ${config.nounSingular}`} onClick={() => buf.deleteRow(r.key)} disabled={locked} className="p-1 rounded-md hover:bg-red-50 transition-colors opacity-40 hover:opacity-100 disabled:opacity-20 disabled:cursor-not-allowed">
                            <Trash2 style={{ width: sizes.icon, height: sizes.icon }} className="text-red-400" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <button
                onClick={openAdd}
                disabled={!category || locked}
                style={sizes.add}
                className={`${MT_ADD}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{category ? `Add ${category.label}` : `Add ${config.addNoun}`}</span>
              </button>
            </div>
          </div>
        </div>

        {mergeDialog && (
          <MergeRowsModal
            title={config.mergeTitle}
            intro={config.mergeIntro}
            groups={[{
              label: mergeDialog.label,
              merges: mergeDialog.merges.map(m => ({ sourceNames: m.sourceNames, targetName: m.targetName, summary: config.mergeSummary })),
            }]}
            onCancel={() => {
              pendingPlanRef.current = null;
              setMergeDialog(null);
              buf.revertUncommitted();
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
          title={config.addScopeLabel}
          submitLabel="Create"
          open={showAddCategory}
          onClose={() => setShowAddCategory(false)}
          name={newCategoryName}
          onNameChange={setNewCategoryName}
          group={newCategoryGroup}
          groupOptions={config.categoryGroupOptions}
          onGroupChange={setNewCategoryGroup}
          onSubmit={() => {
            const key = addCategory(newCategoryName);
            setShowAddCategory(false);
            if (key) switchCategory(key);
          }}
        />
        <LabelModal
          title={config.renameScopeLabel}
          open={renamingKey !== null}
          onClose={() => setRenamingKey(null)}
          name={renameDraft}
          onNameChange={setRenameDraft}
          onSubmit={() => {
            if (renamingKey && renameDraft.trim()) {
              config.renameCategory(dispatch, renamingKey, renameDraft.trim());
            }
            setRenamingKey(null);
          }}
        />
      </div>
    </ThemeScope>
  );
};

export { cellInputCls };
