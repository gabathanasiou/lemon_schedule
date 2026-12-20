import React, { useEffect } from 'react';
import { ScheduleRow, ScheduleVersion } from '../../types';
import { getContainerBlock, ContainerIds, LastSelectedByContainer } from '../../lib/containers';
import { isEmptyDayMeta } from '../../lib/dayMeta';
import { isImeConfirm } from '../../lib/keys';
import { useDialog } from '../Dialog';
import type { PresenceHeldItem } from '../../lib/supabase/presence';
import { restorePaneSelection, type SchedulePaneMemory } from '../../lib/paneSelection';
import { isModalOrMenuTarget, isNavigationBlockedTarget, isShortcutBlockedTarget, isTabBlockedTarget } from '../../lib/keyboardGuards';

export type ScheduleArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export interface ScheduleKeyboardConfig {
  currentWindow: Window;
  currentDocument: Document;
  setSelectedRowIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setLastClickedId: (id: string) => void;
  setFocusedRowId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedRowIds: Set<string>;
  activeDragIds: Set<string>;
  lastClickedIdRef: React.MutableRefObject<string | null>;
  textEditingEnabled: boolean;
  activeVersion: ScheduleVersion | undefined;
  dispatch: React.Dispatch<any>;
  containerIdsRef: React.MutableRefObject<ContainerIds>;
  flatRowIdsRef: React.MutableRefObject<string[]>;
  lastSelectedRef: React.MutableRefObject<LastSelectedByContainer>;
  sidebarCollapsedRef: React.MutableRefObject<boolean>;
  scheduleScrollRef: React.MutableRefObject<HTMLDivElement | null>;
  cutSelected: () => void;
  pasteClipboard: (targetRowId: string) => void;
  selectNextAfterRemove: (ids: Set<string>) => void;
  scrollToRow: (id: string) => void;
  existingDays: number[];
  /** Live peer-held items (roadmap 235): Backspace/Delete skips them. */
  heldBy?: Map<string, PresenceHeldItem>;
  /** Alt+Arrow spatial move/reorder (stripboard/boneyard, crossing boundaries). */
  moveSelectedByArrow?: (key: ScheduleArrowKey) => void;
  /** Per-pane remembered selection/anchor/scroll (shared with ScheduleTab moves). */
  paneMemoryRef: React.MutableRefObject<SchedulePaneMemory>;
}

export function useScheduleKeyboard(config: ScheduleKeyboardConfig) {
  const {
    currentWindow, currentDocument, setSelectedRowIds, setLastClickedId, setFocusedRowId,
    selectedRowIds, activeDragIds, lastClickedIdRef,
    textEditingEnabled, activeVersion, dispatch,
    containerIdsRef, flatRowIdsRef, lastSelectedRef, sidebarCollapsedRef, scheduleScrollRef,
    cutSelected, pasteClipboard, selectNextAfterRemove, scrollToRow, existingDays,
    heldBy, moveSelectedByArrow, paneMemoryRef,
  } = config;
  const dialog = useDialog();

  const stripRowsSorted = (): ScheduleRow[] => {
    if (!activeVersion) return [];
    return activeVersion.rows
      .filter(r => getContainerBlock(r) === 'stripboard')
      .sort((a, b) => {
        if ((a.containerId || 0) !== (b.containerId || 0)) return (a.containerId || 0) - (b.containerId || 0);
        return a.order - b.order;
      });
  };
  const paneScrollContainer = (pane: 'scheduled' | 'boneyard'): HTMLElement | null =>
    pane === 'boneyard'
      ? currentDocument.querySelector<HTMLElement>('[data-boneyard-scroll]')
      : scheduleScrollRef.current;

  const snapshotCurrentPane = (selected: string[], region: 'scheduled' | 'boneyard'): void => {
    const boneyardIds = containerIdsRef.current.boneyard;
    const stripIds = stripRowsSorted().map(r => r.id);
    const validSelected = selected.filter(id =>
      region === 'boneyard' ? boneyardIds.includes(id) : stripIds.includes(id),
    );
    if (validSelected.length === 0) return;
    const container = paneScrollContainer(region);
    const scrollTop = container ? container.scrollTop : (paneMemoryRef.current[region]?.scrollTop ?? 0);
    const anchorCandidate = lastClickedIdRef.current;
    const list = region === 'boneyard' ? boneyardIds : stripIds;
    const anchorId = anchorCandidate && validSelected.includes(anchorCandidate) ? anchorCandidate : validSelected[0];
    const indices = validSelected.map(id => list.indexOf(id)).filter(i => i >= 0);
    const rowIndex = indices.length > 0 ? Math.min(...indices) : null;
    paneMemoryRef.current[region] = { selectedIds: validSelected, anchorId, scrollTop, rowIndex };
  };

  const switchToPane = (
    targetPane: 'scheduled' | 'boneyard',
    currentSelected: string[],
    currentRegion: 'scheduled' | 'boneyard',
  ): boolean => {
    if (targetPane === 'boneyard' && sidebarCollapsedRef.current) return false;
    const targetIds = targetPane === 'boneyard'
      ? containerIdsRef.current.boneyard
      : containerIdsRef.current.stripboard;
    if (targetIds.length === 0) return false;
    const remembered = paneMemoryRef.current[targetPane];
    let restored = restorePaneSelection(
      remembered,
      targetPane === 'scheduled' ? stripRowsSorted().map(r => r.id) : targetIds,
    );
    if (targetPane === 'scheduled') {
      const rememberedSurvives = !!remembered && remembered.selectedIds.some(id => stripRowsSorted().some(r => r.id === id));
      if (!rememberedSurvives) {
        const firstReal = containerIdsRef.current.stripboard[0];
        if (firstReal) restored = { selectedIds: [firstReal], anchorId: firstReal };
      }
    }
    if (!restored) return false;
    snapshotCurrentPane(currentSelected, currentRegion);
    const targetContainer = paneScrollContainer(targetPane);
    if (remembered && targetContainer) targetContainer.scrollTop = remembered.scrollTop;
    setSelectedRowIds(new Set(restored.selectedIds));
    setLastClickedId(restored.anchorId);
    scrollToRow(restored.anchorId);
    return true;
  };

  // Remember each pane's selection, anchor, scroll and placement every render
  // (clicks, arrow moves, ranges, day cross via digit scheduling). Escape/clear
  // keeps the memory for the next Tab / Left-Right restore.
  useEffect(() => {
    const selected = Array.from(selectedRowIds).filter(id => !id.startsWith('empty-'));
    if (selected.length === 0 || !activeVersion) return;
    const boneyardIds = containerIdsRef.current.boneyard;
    const stripIds = stripRowsSorted().map(r => r.id);
    const inBoneyard = selected.some(id => boneyardIds.includes(id));
    const inStripboard = selected.some(id => stripIds.includes(id));
    if (inBoneyard) snapshotCurrentPane(selected, 'boneyard');
    else if (inStripboard) snapshotCurrentPane(selected, 'scheduled');
  });

  // Escape clears the selection
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isModalOrMenuTarget(e.target)) return;
      setSelectedRowIds(new Set());
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow]);

  // Cmd/Ctrl+X cut to buffer, Cmd/Ctrl+V paste below selection
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isEditable = (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) && !(target as HTMLInputElement).readOnly;
      if (isEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'x') {
        e.preventDefault();
        cutSelected();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'v') {
        e.preventDefault();
        if (selectedRowIds.size === 1) {
          pasteClipboard([...selectedRowIds][0] as string);
        }
      }
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [selectedRowIds, activeDragIds, textEditingEnabled, activeVersion, currentWindow, cutSelected, pasteClipboard]);

  // Navigation: Cmd+A select-all, Backspace/Delete to boneyard, Enter focus,
  // spatial arrows (Left/Right switch stripboard ↔ boneyard; Up/Down row
  // traversal inside the current pane; Alt+Arrows move/reorder).
  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const blockedForAlt = isShortcutBlockedTarget(e.target);
      const blockedForNav = isNavigationBlockedTarget(e.target);
      if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A') && !textEditingEnabled) {
        if (blockedForNav) return;
        if (!activeVersion) return;
        e.preventDefault();
        const isBoneyard = selectedRowIds.size > 0
          ? Array.from(selectedRowIds).some(id => containerIdsRef.current.boneyard.includes(id))
          : lastSelectedRef.current.boneyard !== null;
        const ids = isBoneyard ? containerIdsRef.current.boneyard : containerIdsRef.current.stripboard;
        if (ids.length > 0) {
          setSelectedRowIds(new Set(ids));
          setLastClickedId(ids[0]);
          scrollToRow(ids[0]);
        }
        return;
      }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') && !textEditingEnabled && selectedRowIds.size > 0) {
        if (blockedForAlt) return;
        e.preventDefault();
        e.stopPropagation();
        moveSelectedByArrow?.(e.key);
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedRowIds.size > 0 && !textEditingEnabled) {
        if (blockedForAlt) return;
        e.preventDefault();
        if (!activeVersion) return;
        const mutableRows = activeVersion.rows.map(r => ({ ...r }));
        const ids = Array.from(selectedRowIds).filter(id => {
          const r = mutableRows.find(rr => rr.id === id);
          // Peer-held rows are never deleted/moved (roadmap 235).
          return !r?.pinned && !heldBy?.has(id);
        });
        if (ids.length === 0) return;
        const daybreaksWithDetails = ids
          .map(id => mutableRows.find(rr => rr.id === id))
          .filter((r): r is ScheduleRow => !!r && r.type === 'DAYBREAK' && !isEmptyDayMeta(r.daybreakMeta));
        if (daybreaksWithDetails.length > 0) {
          const ok = await dialog.confirm({
            title: daybreaksWithDetails.length > 1
              ? `Delete ${daybreaksWithDetails.length} day breaks with details?`
              : `Delete ${daybreaksWithDetails[0].daybreakLabel || 'day break'}?`,
            message: 'This day has details (locations, crew, call times or notes). Deleting the day break discards them. You can undo this.',
            danger: true,
          });
          if (!ok) return;
        }
        const allInBoneyard = ids.every(id => containerIdsRef.current.boneyard.includes(id));
        if (allInBoneyard && ids.some(id => {
          const r = mutableRows.find(rr => rr.id === id);
          return r && r.type !== 'DAYBREAK';
        })) {
          const containerRows = mutableRows.filter(r => r.containerId != null && r.containerId !== -1);
          const maxOrder = containerRows.length > 0 ? Math.max(...containerRows.map(r => r.order)) : -1;
          const newRows = mutableRows.map((r) => {
            if (ids.includes(r.id) && r.type !== 'DAYBREAK') {
              return { ...r, containerId: 1, order: maxOrder + 1 + ids.indexOf(r.id) };
            }
            if (ids.includes(r.id) && r.type === 'DAYBREAK') {
              return null;
            }
            return r;
          }).filter(Boolean) as ScheduleRow[];
          dispatch({ type: 'UPDATE_VERSION', payload: { id: activeVersion.id, rows: newRows } });
        } else {
          const hasDaybreak = ids.some(id => {
            const r = mutableRows.find(rr => rr.id === id);
            return r && r.type === 'DAYBREAK';
          });
          const newRows = hasDaybreak
            ? mutableRows.filter(r => !(ids.includes(r.id) && r.type === 'DAYBREAK')).map(r => ids.includes(r.id) ? { ...r, containerId: null, order: 999999 } : r)
            : mutableRows.map(r => ids.includes(r.id) ? { ...r, containerId: null, order: 999999 } : r);
          dispatch({ type: 'UPDATE_VERSION', payload: { id: activeVersion.id, rows: newRows } });
        }
        selectNextAfterRemove(new Set(ids as string[]));
      }
      if (e.key === 'Enter' && !isImeConfirm(e) && selectedRowIds.size > 0 && !textEditingEnabled) {
        if (blockedForNav) return;
        const selectedIds = Array.from(selectedRowIds);
        const anchorId = lastClickedIdRef.current && selectedRowIds.has(lastClickedIdRef.current)
          ? lastClickedIdRef.current
          : selectedIds[0];
        const selectedId = anchorId.startsWith('empty-')
          ? selectedIds.find(id => !id.startsWith('empty-')) ?? anchorId
          : anchorId;
        const selectedRow = activeVersion.rows.find(r => r.id === selectedId);
        if ((selectedRow && (selectedRow.type === 'NOTE' || selectedRow.type === 'BREAK' || selectedRow.type === 'SCENE' || selectedRow.type === 'DAYBREAK')) || selectedId.startsWith('empty-')) {
          e.preventDefault();
          setFocusedRowId(selectedId);
          const rowType = selectedRow?.type;
          const isNoteOrBreak = rowType === 'NOTE' || rowType === 'BREAK';
          const colSelector = isNoteOrBreak ? (e.shiftKey ? 'text' : 'duration') : 'duration';
          const selector = `[data-row-id="${selectedId}"] [data-col="${colSelector}"]`;
          const input = scheduleScrollRef.current?.querySelector<HTMLElement>(selector);
          input?.focus();
          if (input && typeof (input as HTMLInputElement).select === 'function') (input as HTMLInputElement).select();
        }
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !textEditingEnabled && !e.altKey && !e.shiftKey && selectedRowIds.size > 0) {
        if (blockedForNav) return;
        const ids = Array.from(selectedRowIds).filter(id => !id.startsWith('empty-'));
        if (ids.length === 0) return;
        const boneyardIds = containerIdsRef.current.boneyard;
        const inBoneyard = ids.some(id => boneyardIds.includes(id));
        let switched = false;
        if (e.key === 'ArrowLeft' && !inBoneyard) {
          switched = switchToPane('boneyard', ids, 'scheduled');
        } else if (e.key === 'ArrowRight' && inBoneyard) {
          switched = switchToPane('scheduled', ids, 'boneyard');
        }
        if (switched) e.preventDefault();
        return;
      }
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !textEditingEnabled && !e.altKey) {
        if (blockedForNav) return;
        if (!activeVersion) return;
        e.preventDefault();
        const isShift = e.shiftKey;
        const isDown = e.key === 'ArrowDown';
        const currentIds = Array.from(selectedRowIds);
        const isBoneyard = currentIds.length > 0
          ? currentIds.some(id => containerIdsRef.current.boneyard.includes(id))
          : lastSelectedRef.current.boneyard !== null;
        const flat = isBoneyard ? containerIdsRef.current.boneyard as string[] : flatRowIdsRef.current;
        if (flat.length === 0) return;
        if (isShift) {
          const shiftFlat = isBoneyard ? flat : flat.filter(id => !id.startsWith('empty-') && !activeVersion?.rows.find(rr => rr.id === id)?.pinned);
          if (shiftFlat.length === 0) return;
          const anchor = lastClickedIdRef.current;
          const anchorIdx = (anchor && (isBoneyard || !anchor.startsWith('empty-'))) ? shiftFlat.indexOf(anchor) : -1;
          if (anchorIdx === -1) {
            setSelectedRowIds(new Set([shiftFlat[0]]));
            setLastClickedId(shiftFlat[0]);
            scrollToRow(shiftFlat[0]);
            return;
          }
          const indices = currentIds.map(id => shiftFlat.indexOf(id)).filter(i => i >= 0);
          let from: number, to: number;
          if (indices.length === 0) {
            from = anchorIdx;
            to = isDown ? Math.min(anchorIdx + 1, shiftFlat.length - 1) : Math.max(anchorIdx - 1, 0);
          } else {
            const minIdx = Math.min(...indices);
            const maxIdx = Math.max(...indices);
            if (isDown) {
              if (minIdx < anchorIdx) {
                from = minIdx + 1;
                to = maxIdx;
              } else {
                from = anchorIdx;
                to = Math.min(maxIdx + 1, shiftFlat.length - 1);
              }
            } else {
              if (maxIdx > anchorIdx) {
                from = minIdx;
                to = maxIdx - 1;
              } else {
                from = Math.max(minIdx - 1, 0);
                to = anchorIdx;
              }
            }
          }
          setSelectedRowIds(new Set(shiftFlat.slice(from, to + 1)));
          const scrollTarget = isDown ? to : from;
          scrollToRow(shiftFlat[scrollTarget]);
        } else {
          if (currentIds.length === 0) {
            if (lastSelectedRef.current.boneyard !== null && containerIdsRef.current.boneyard.length > 0) {
              const firstBoneyard = containerIdsRef.current.boneyard[0];
              setSelectedRowIds(new Set([firstBoneyard]));
              setLastClickedId(firstBoneyard);
              scrollToRow(firstBoneyard);
              return;
            }
            const firstReal = containerIdsRef.current.stripboard[0];
            if (!firstReal) return;
            setSelectedRowIds(new Set([firstReal]));
            setLastClickedId(firstReal);
            scrollToRow(firstReal);
            return;
          }
          const anchor = lastClickedIdRef.current;
          const refId = anchor && currentIds.includes(anchor) ? anchor : (isDown ? currentIds[currentIds.length - 1] : currentIds[0]);
          const nav = isBoneyard ? containerIdsRef.current.boneyard as string[] : flatRowIdsRef.current.filter(id => !id.startsWith('empty-'));
          const idx = nav.indexOf(refId);
          if (idx === -1) return;
          if (isDown && idx < nav.length - 1) {
            setSelectedRowIds(new Set([nav[idx + 1]]));
            setLastClickedId(nav[idx + 1]);
            scrollToRow(nav[idx + 1]);
          } else if (!isDown && idx > 0) {
            setSelectedRowIds(new Set([nav[idx - 1]]));
            setLastClickedId(nav[idx - 1]);
            scrollToRow(nav[idx - 1]);
          }
        }
      }
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [selectedRowIds, textEditingEnabled, activeVersion, dispatch, currentWindow, existingDays, scrollToRow, dialog, heldBy, moveSelectedByArrow]);

  // Clear selection when entering text-edit mode
  useEffect(() => {
    if (textEditingEnabled) setSelectedRowIds(new Set());
  }, [textEditingEnabled]);

  // Suppress text selection while not editing
  useEffect(() => {
    const onSelectStart = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
      if (target.isContentEditable) return;
      e.preventDefault();
    };
    if (!textEditingEnabled) {
      currentDocument.addEventListener('selectstart', onSelectStart);
    }
    return () => currentDocument.removeEventListener('selectstart', onSelectStart);
  }, [textEditingEnabled, currentDocument]);

  // Track the last-selected row per container
  useEffect(() => {
    for (const id of selectedRowIds) {
      const row = activeVersion.rows.find(r => r.id === id);
      if (row) {
        const block = getContainerBlock(row);
        lastSelectedRef.current[block] = id;
      }
    }
  }, [selectedRowIds, activeVersion]);

  // Tab switches between stripboard and boneyard, restoring each pane's
  // remembered row/range/anchor and scroll position.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey || textEditingEnabled) return;
      if (isTabBlockedTarget(e.target)) return;
      if (!activeVersion) return;
      if (sidebarCollapsedRef.current) return;
      const ids = Array.from(selectedRowIds).filter(id => !id.startsWith('empty-'));
      const boneyardIds = containerIdsRef.current.boneyard;
      const inBoneyard = ids.some(id => boneyardIds.includes(id));
      const targetPane = inBoneyard ? 'scheduled' : 'boneyard';
      if (targetPane === 'boneyard' && boneyardIds.length === 0) return;
      if (targetPane === 'scheduled' && containerIdsRef.current.stripboard.length === 0) return;
      e.preventDefault();
      switchToPane(targetPane, ids, inBoneyard ? 'boneyard' : 'scheduled');
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [textEditingEnabled, activeVersion, selectedRowIds, currentWindow, scrollToRow]);
}
