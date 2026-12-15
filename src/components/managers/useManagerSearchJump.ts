import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { searchMenuContent } from '@gabriel/ui-kit';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { Project } from '../../types';
import type { ManagerRow, ManagerShellConfig } from '../../lib/managerShell';
import type { ManagerSearchHit, ManagerSearchRecord } from '../../lib/managerSearch';
import type { GlideRow, GlideShellApi } from '../../lib/glideShell';
import {
  isManagerAllCategory,
  resolveExactSearchTargetKey,
  resolveSearchFlashKeys,
  type WorkspaceView,
} from '../../lib/managerWorkspace';

interface SearchJump {
  categoryKey: string;
  /** Row keys of every search match in the clicked row's category (secondary flash). */
  rowKeys: string[];
  /** The exact record the user clicked — always focused first. */
  rowKey: string;
}

/** Deep manager search (roadmap 172/434): build search records for all
 *  categories, then focus the exact record clicked. Classic switches to the
 *  hit category and flashes every match; Glide keeps the All filter intact
 *  (selection never narrows the list) and only switches a category filter when
 *  the clicked record would otherwise be hidden. */
export function useManagerSearchJump({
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
  noteUserChange,
}: {
  manager: ManagerShellConfig;
  categories: readonly { key: string; label: string }[];
  project: Project;
  view: WorkspaceView;
  categoryKey: string;
  categoryKeyRef: MutableRefObject<string>;
  glideFilterKeyRef: MutableRefObject<string>;
  rows: ManagerRow[];
  glideRows: GlideRow[];
  glideRowsByKey: Map<string, GlideRow>;
  scrollRef: RefObject<HTMLDivElement | null>;
  glideApiRef: MutableRefObject<GlideShellApi | null>;
  selectedKeyRef: MutableRefObject<string | null>;
  selectedCategoryRef: MutableRefObject<string | null>;
  setSelectedKeyState: Dispatch<SetStateAction<string | null>>;
  applyCategoryKey: (key: string) => boolean;
  applyGlideFilter: (key: string) => void;
  noteUserChange: () => void;
}) {
  const [pendingSearchJump, setPendingSearchJump] = useState<SearchJump | null>(null);
  const [flashKeys, setFlashKeys] = useState<ReadonlySet<string>>(new Set());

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

  const jumpToSearchHit = useCallback((hit: ManagerSearchHit, query: string) => {
    const rowKeys = searchMenuContent(searchItems, searchGroups, query).hits
      .filter(h => h.item.group === hit.categoryKey)
      .map(h => h.item.id.slice(hit.categoryKey.length + 2));
    if (view === 'glide') {
      const filterKey = glideFilterKeyRef.current;
      if (!isManagerAllCategory(filterKey) && filterKey !== hit.categoryKey) {
        if (!applyCategoryKey(hit.categoryKey)) return;
        applyGlideFilter(hit.categoryKey);
      }
    } else if (hit.categoryKey !== categoryKeyRef.current) {
      if (!applyCategoryKey(hit.categoryKey)) return;
      applyGlideFilter(hit.categoryKey);
      selectedKeyRef.current = null;
      selectedCategoryRef.current = null;
      setSelectedKeyState(null);
    }
    setPendingSearchJump({ categoryKey: hit.categoryKey, rowKeys, rowKey: hit.rowKey });
    noteUserChange();
  }, [
    searchItems, searchGroups, view, glideFilterKeyRef, categoryKeyRef, applyCategoryKey,
    applyGlideFilter, selectedKeyRef, selectedCategoryRef, setSelectedKeyState, noteUserChange,
  ]);

  useEffect(() => {
    if (!pendingSearchJump) return;
    if (view === 'glide') {
      const rowKeys = glideRows.map(r => r.key);
      const target = resolveExactSearchTargetKey(rowKeys, pendingSearchJump.rowKey, pendingSearchJump.rowKeys);
      if (!target) {
        const filterKey = glideFilterKeyRef.current;
        if (isManagerAllCategory(filterKey) || filterKey === pendingSearchJump.categoryKey) {
          setPendingSearchJump(null);
        }
        return;
      }
      const row = glideRowsByKey.get(target);
      if (row) selectedCategoryRef.current = row.categoryKey;
      selectedKeyRef.current = target;
      glideApiRef.current?.scrollToRowKey(target, { select: true, colKey: 'name' });
      setPendingSearchJump(null);
      return;
    }
    if (categoryKey !== pendingSearchJump.categoryKey) return;
    const rowKeys = rows.map(r => r.key);
    const flash = resolveSearchFlashKeys(rowKeys, pendingSearchJump.rowKeys);
    const targetKey = resolveExactSearchTargetKey(rowKeys, pendingSearchJump.rowKey, pendingSearchJump.rowKeys);
    if (!targetKey) { setPendingSearchJump(null); return; }
    const container = scrollRef.current;
    if (!container) return;
    const trs = Array.from(container.querySelectorAll<HTMLElement>('[data-manager-row]'));
    const targetEl = trs.find(el => el.dataset.managerRow === targetKey);
    targetEl?.scrollIntoView({ block: 'center' });
    selectedKeyRef.current = targetKey;
    selectedCategoryRef.current = categoryKeyRef.current;
    setSelectedKeyState(targetKey);
    setFlashKeys(new Set(flash));
    setPendingSearchJump(null);
  }, [
    pendingSearchJump, categoryKey, rows, view, glideRows, glideRowsByKey, glideFilterKeyRef,
    categoryKeyRef, scrollRef, glideApiRef, selectedKeyRef, selectedCategoryRef, setSelectedKeyState,
  ]);

  useEffect(() => {
    if (flashKeys.size === 0) return;
    const t = setTimeout(() => setFlashKeys(new Set()), 1400);
    return () => clearTimeout(t);
  }, [flashKeys]);

  return { searchItems, searchGroups, jumpToSearchHit, flashKeys };
}
