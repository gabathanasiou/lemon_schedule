import React, { useEffect } from 'react';
import { ScheduleRow, ScheduleVersion, SceneColorPalette } from '../../types';
import { getNoteBannerColors } from '../../lib/ribbonUtils';
import { IS_COARSE } from '../../lib/device';
import { announce } from '../../lib/a11yAnnounce';
import { isNavigationBlockedTarget, isShortcutBlockedTarget, isTabBlockedTarget } from '../../lib/keyboardGuards';
import { isImeConfirm } from '../../lib/keys';
import type { PresenceHeldItem } from '../../lib/supabase/presence';
import {
  dayHeaderSelectionId,
  findCalendarLocationBySection,
  findVerticalCalendarTarget,
  horizontalHeaderTarget,
  horizontalSelectionTarget,
  restoreCalendarPanePlace,
  resolveCalendarSelectionRegion,
  scheduledRowIdsInVisualOrder,
  productionCalendarLocations,
  parseDayHeaderSelectionId,
  stepVerticalSelection,
  type CalendarNavWeek,
  type CalendarPaneMemory,
  type CalendarPanePlace,
  type CalendarSelectionRegion,
} from '../../lib/calendarSelectionNav';

function paneScrollContainer(doc: Document, pane: 'scheduled' | 'boneyard'): HTMLElement | null {
  return pane === 'scheduled'
    ? doc.querySelector<HTMLElement>('[data-cal-grid]')
    : doc.querySelector<HTMLElement>('[data-boneyard-scroll]');
}

export interface ColorPickerState {
  rowId: string;
  bg: string;
  text: string;
  noteText: string;
  originalBg: string;
  originalText: string;
  originalNoteText: string;
}

export type CalendarArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

interface UseCalendarKeyboardConfig {
  currentWindow: Window;
  setSelectedRowIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setLastClickedId: (id: string) => void;
  selectedRowIdsRef: React.MutableRefObject<Set<string>>;
  lastClickedIdRef: React.MutableRefObject<string | null>;
  boneyardFlatRef: React.MutableRefObject<string[]>;
  scrollToRow: (id: string) => void;
  activeVersion: ScheduleVersion | undefined;
  dispatch: React.Dispatch<any>;
  cutSelected: () => void;
  pasteClipboard: (targetRowId: string) => void;
  selectNextAfterRemove: (ids: Set<string>) => void;
  setColorPicker: React.Dispatch<React.SetStateAction<ColorPickerState | null>>;
  palette: SceneColorPalette;
  onOpenScene?: (sceneId: string) => void;
  onOpenSceneInPopout?: (sceneId: string) => void;
  /** Events mode owns the keyboard — strips hook stays off. */
  enabled?: boolean;
  /** Live peer-held items (roadmap 235): Backspace/Delete skips them. */
  heldBy?: Map<string, PresenceHeldItem>;
  /** Alt+Arrow spatial move/reorder (rows or selected day header). */
  moveSelectedByArrow?: (key: CalendarArrowKey) => void;
  /** Rendered visual weeks of the calendar (columns Mon–Sun; null fillers). */
  calendarWeeks: CalendarNavWeek[];
  /** Per-pane remembered selection/anchor/scroll (shared with CalendarTab moves). */
  paneMemoryRef: React.MutableRefObject<CalendarPaneMemory>;
  /** Enter with a Calendar day header selected opens its day modal. */
  onOpenDayHeader?: (dateKey: string) => void;
  /** Hide the boneyard from keyboard pane switching while collapsed. */
  boneyardCollapsed?: boolean;
}

export function useCalendarKeyboard(config: UseCalendarKeyboardConfig) {
  const {
    currentWindow, setSelectedRowIds, setLastClickedId,
    selectedRowIdsRef, lastClickedIdRef, boneyardFlatRef, scrollToRow,
    activeVersion, dispatch, cutSelected, pasteClipboard, selectNextAfterRemove,
    setColorPicker, palette, onOpenScene, onOpenSceneInPopout,
    enabled = true, heldBy, moveSelectedByArrow, calendarWeeks, paneMemoryRef, onOpenDayHeader, boneyardCollapsed = false,
  } = config;
  const currentDocument = currentWindow.document;

  /** Capture the current pane's live place (selection, anchor, scrollTop, placement). */
  const snapshotCurrentPane = (
    selected: string[],
    region: CalendarSelectionRegion,
  ): void => {
    const container = paneScrollContainer(currentDocument, region.region);
    const scrollTop = container ? container.scrollTop : (paneMemoryRef.current[region.region]?.scrollTop ?? 0);
    if (region.dayHeader) {
      const id = dayHeaderSelectionId(region.dayHeader.sectionIndex);
      paneMemoryRef.current.scheduled = {
        selectedIds: [id],
        anchorId: id,
        scrollTop,
        dayHeaderSection: region.dayHeader.sectionIndex,
        dateKey: region.location?.cell.dateKey ?? null,
        rowIndex: null,
      };
      return;
    }
    const validSelected = selected.filter(id => region.rowIds.includes(id));
    if (validSelected.length === 0) return;
    const anchorCandidate = lastClickedIdRef.current;
    const anchorId = anchorCandidate && region.rowIds.includes(anchorCandidate)
      ? anchorCandidate
      : validSelected[0];
    const indices = validSelected.map(id => region.rowIds.indexOf(id)).filter(i => i >= 0);
    const rowIndex = indices.length > 0 ? Math.min(...indices) : null;
    const place: CalendarPanePlace = {
      selectedIds: validSelected,
      anchorId,
      scrollTop,
      ...(region.region === 'scheduled' && region.location
        ? { dateKey: region.location.cell.dateKey, rowIndex }
        : { rowIndex }),
    };
    paneMemoryRef.current[region.region] = place;
  };

  // Remember each pane's own selection, anchor and scroll position after every
  // render (click, arrow move, range extension, day header selection, delete hand-off).
  // A clear/Escape keeps the memory for the next Tab/Left/Right restore.
  useEffect(() => {
    if (!enabled) return;
    const selected = Array.from(selectedRowIdsRef.current);
    if (selected.length === 0) return;
    const region = resolveCalendarSelectionRegion(calendarWeeks, boneyardFlatRef.current, selected, lastClickedIdRef.current);
    if (!region) return;
    snapshotCurrentPane(selected, region);
  });

  /** Restore a pane's remembered selection/scroll or its fallback place. */
  const switchToPane = (targetPane: 'scheduled' | 'boneyard', currentSelected: string[], currentRegion: CalendarSelectionRegion): boolean => {
    if (targetPane === 'boneyard' && boneyardCollapsed) return false;
    const boneyardIds = boneyardFlatRef.current;
    const restored = restoreCalendarPanePlace(paneMemoryRef.current[targetPane], targetPane, calendarWeeks, boneyardIds);
    if (!restored) return false;
    snapshotCurrentPane(currentSelected, currentRegion);
    const remembered = paneMemoryRef.current[targetPane];
    const targetContainer = paneScrollContainer(currentDocument, targetPane);
    if (remembered && targetContainer) targetContainer.scrollTop = remembered.scrollTop;
    setSelectedRowIds(new Set(restored.selectedIds));
    setLastClickedId(restored.anchorId);
    scrollToRow(restored.anchorId);
    return true;
  };

  /** Fresh no-selection entry: first visible navigable calendar item (strip,
   *  then day header), or the visible boneyard only if no calendar items. */
  const selectFirstNavigableFallback = (): string | null => {
    const firstRow = scheduledRowIdsInVisualOrder(calendarWeeks)[0];
    if (firstRow) return firstRow;
    const firstProd = productionCalendarLocations(calendarWeeks)[0];
    if (firstProd?.cell.sectionIndex != null) return dayHeaderSelectionId(firstProd.cell.sectionIndex);
    if (!boneyardCollapsed && boneyardFlatRef.current.length > 0) return boneyardFlatRef.current[0];
    return null;
  };

  // Selection navigation: Escape clears, Cmd+A selects the boneyard, plain
  // arrows move spatially (Up/Down within a day, crossing to the visually
  // adjacent day cell at the Down edge and to the day header at the top;
  // Left/Right across day cells and between the calendar and boneyard).
  useEffect(() => {
    if (!enabled) return;
    const isInEditable = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      if (!t) return false;
      return (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !(t as HTMLInputElement).readOnly;
    };
    const handler = (e: KeyboardEvent) => {
      if (e.altKey) return;
      if (isNavigationBlockedTarget(e.target)) return;
      if (e.key === 'Escape') { setSelectedRowIds(new Set()); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A')) {
        if (isInEditable(e.target)) return;
        if (boneyardCollapsed) return;
        const ids = boneyardFlatRef.current;
        if (ids.length > 0) {
          e.preventDefault();
          setSelectedRowIds(new Set(ids));
          setLastClickedId(ids[0]);
          scrollToRow(ids[0]);
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (e.shiftKey) return;
        if (isInEditable(e.target)) return;
        const selected = Array.from(selectedRowIdsRef.current);
        if (selected.length === 0) {
          const fallback = selectFirstNavigableFallback();
          if (!fallback) return;
          e.preventDefault();
          setSelectedRowIds(new Set([fallback]));
          setLastClickedId(fallback);
          scrollToRow(fallback);
          return;
        }
        const boneyardIds = boneyardFlatRef.current;
        const region = resolveCalendarSelectionRegion(calendarWeeks, boneyardIds, selected, lastClickedIdRef.current);
        if (!region) return;
        const dir: -1 | 1 = e.key === 'ArrowRight' ? 1 : -1;

        if (region.dayHeader) {
          e.preventDefault();
          const target = horizontalHeaderTarget(calendarWeeks, region.dayHeader.location, dir);
          if (target) {
            const id = dayHeaderSelectionId(target.sectionIndex);
            setSelectedRowIds(new Set([id]));
            setLastClickedId(id);
            scrollToRow(id);
          } else if (dir === -1) {
            const moved = switchToPane('boneyard', selected, region);
            if (!moved && boneyardCollapsed) announce('Boneyard is collapsed.', currentDocument);
          }
          return;
        }

        if (region.region === 'boneyard') {
          if (dir === 1) {
            e.preventDefault();
            switchToPane('scheduled', selected, region);
          }
          return;
        }
        if (!region.location) return;
        e.preventDefault();
        const anchor = lastClickedIdRef.current;
        const currentRowId = anchor && region.rowIds.includes(anchor)
          ? anchor
          : (selected.find(id => region.rowIds.includes(id)) ?? region.rowIds[0]);
        const target = horizontalSelectionTarget(calendarWeeks, region.location, currentRowId, dir);
        if (target) {
          setSelectedRowIds(new Set([target.rowId]));
          setLastClickedId(target.rowId);
          scrollToRow(target.rowId);
        } else if (dir === -1) {
          const moved = switchToPane('boneyard', selected, region);
          if (!moved && boneyardCollapsed) announce('Boneyard is collapsed.', currentDocument);
        }
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (isInEditable(e.target)) return;
      const selected = Array.from(selectedRowIdsRef.current);
      const boneyardIds = boneyardFlatRef.current;
      if (selected.length === 0) {
        const fallback = selectFirstNavigableFallback();
        if (!fallback) return;
        e.preventDefault();
        setSelectedRowIds(new Set([fallback]));
        setLastClickedId(fallback);
        scrollToRow(fallback);
        return;
      }
      const region = resolveCalendarSelectionRegion(calendarWeeks, boneyardIds, selected, lastClickedIdRef.current);
      if (!region) return;
      const dir: -1 | 1 = e.key === 'ArrowDown' ? 1 : -1;

      if (region.dayHeader) {
        if (e.shiftKey) return;
        e.preventDefault();
        if (dir === 1) {
          const cellRows = region.dayHeader.location.cell.rowIds;
          if (cellRows.length === 0) return;
          const first = cellRows[0];
          setSelectedRowIds(new Set([first]));
          setLastClickedId(first);
          scrollToRow(first);
          return;
        }
        // Plain Up from a day header goes visually to the nearest ribbon cell
        // above it (same weekday column), selecting that cell's bottom ribbon.
        const above = findVerticalCalendarTarget(calendarWeeks, region.dayHeader.location, -1, 'rows');
        if (above && above.cell.rowIds.length > 0) {
          const last = above.cell.rowIds[above.cell.rowIds.length - 1];
          setSelectedRowIds(new Set([last]));
          setLastClickedId(last);
          scrollToRow(last);
        } else {
          announce('No ribbon above this day header.', currentDocument);
        }
        return;
      }

      if (region.region === 'boneyard') {
        if (region.rowIds.length === 0) return;
        e.preventDefault();
        const result = stepVerticalSelection(region.rowIds, selected, lastClickedIdRef.current, dir, e.shiftKey);
        if (!result) return;
        setSelectedRowIds(new Set(result.selectedIds));
        if (result.nextAnchorId) setLastClickedId(result.nextAnchorId);
        scrollToRow(result.focusId);
        return;
      }

      if (!region.location || region.rowIds.length === 0) return;
      e.preventDefault();
      if (e.shiftKey) {
        const result = stepVerticalSelection(region.rowIds, selected, lastClickedIdRef.current, dir, true);
        if (!result) return;
        setSelectedRowIds(new Set(result.selectedIds));
        if (result.nextAnchorId) setLastClickedId(result.nextAnchorId);
        scrollToRow(result.focusId);
        return;
      }

      const result = stepVerticalSelection(region.rowIds, selected, lastClickedIdRef.current, dir, false);
      if (result) {
        setSelectedRowIds(new Set(result.selectedIds));
        if (result.nextAnchorId) setLastClickedId(result.nextAnchorId);
        scrollToRow(result.focusId);
        return;
      }

      if (dir === -1) {
        // Plain Up from the first ribbon moves to the day header.
        const sectionIndex = region.location.cell.sectionIndex;
        if (sectionIndex != null) {
          const id = dayHeaderSelectionId(sectionIndex);
          setSelectedRowIds(new Set([id]));
          setLastClickedId(id);
          scrollToRow(id);
        }
        return;
      }

      // Plain Down from the last ribbon goes to the day HEADER of the visually
      // adjacent production day cell below (same weekday column; headers are
      // the first item of each cell). No day cell below → boneyard/announce.
      const targetCell = findVerticalCalendarTarget(calendarWeeks, region.location, 1, 'production');
      if (targetCell && targetCell.cell.sectionIndex != null) {
        const id = dayHeaderSelectionId(targetCell.cell.sectionIndex);
        setSelectedRowIds(new Set([id]));
        setLastClickedId(id);
        scrollToRow(id);
        return;
      }
      const movedToBoneyard = switchToPane('boneyard', selected, region);
      announce(
        movedToBoneyard
          ? 'No day cell below — selection moved to Boneyard.'
          : (boneyardCollapsed ? 'No day cell below — Boneyard is collapsed.' : 'No day cell below.'),
        currentDocument,
      );
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow, currentDocument, scrollToRow, setSelectedRowIds, setLastClickedId, enabled, calendarWeeks, boneyardCollapsed]);

  // Tab switches selection between the calendar day cells/day header and the
  // boneyard sidebar (strips mode only, with a selection and outside controls),
  // restoring each pane's remembered row/range/header/anchor and scroll position.
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return;
      const selected = Array.from(selectedRowIdsRef.current);
      if (selected.length === 0) return;
      if (isTabBlockedTarget(e.target)) return;
      const boneyardIds = boneyardFlatRef.current;
      const region = resolveCalendarSelectionRegion(calendarWeeks, boneyardIds, selected, lastClickedIdRef.current);
      if (!region) return;
      const targetPane = region.region === 'scheduled' ? 'boneyard' : 'scheduled';
      if (targetPane === 'boneyard' && (boneyardCollapsed || boneyardIds.length === 0)) return;
      if (targetPane === 'scheduled' && scheduledRowIdsInVisualOrder(calendarWeeks).length === 0 && productionCalendarLocations(calendarWeeks).length === 0) return;
      e.preventDefault();
      switchToPane(targetPane, selected, region);
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow, currentDocument, scrollToRow, setSelectedRowIds, setLastClickedId, enabled, calendarWeeks, boneyardCollapsed]);

  // Clipboard + delete + open: Cmd+X/V, Backspace/Delete, Enter, Alt+Arrow moves
  useEffect(() => {
    if (!enabled) return;
    const isInEditable = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      if (!t) return false;
      return (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !(t as HTMLInputElement).readOnly;
    };
    const handler = (e: KeyboardEvent) => {
      const blocked = isShortcutBlockedTarget(e.target);
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (blocked) return;
        if (selectedRowIdsRef.current.size === 0) return;
        e.preventDefault();
        e.stopPropagation();
        moveSelectedByArrow?.(e.key);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'x' || e.key === 'X')) {
        if (blocked) return;
        e.preventDefault();
        // A selected day header has no clipboard representation — skip silently
        // so Cmd+X never creates a phantom undo entry.
        if ([...selectedRowIdsRef.current].some(id => parseDayHeaderSelectionId(id) != null)) return;
        cutSelected();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'v' || e.key === 'V')) {
        if (blocked) return;
        e.preventDefault();
        if (selectedRowIdsRef.current.size === 1) {
          pasteClipboard([...selectedRowIdsRef.current][0] as string);
        }
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedRowIdsRef.current.size > 0) {
        if (blocked) return;
        if (!activeVersion) return;
        e.preventDefault();
        const ids = Array.from(selectedRowIdsRef.current).filter((id): id is string => {
          const r = activeVersion.rows.find(rr => rr.id === id);
          // Peer-held rows are never deleted/moved (roadmap 235).
          return !!r && !r.pinned && !heldBy?.has(id);
        });
        if (ids.length === 0) return;
        const allRows = [...activeVersion.rows];
        const allInBoneyard = ids.every(id => {
          const r = allRows.find(rr => rr.id === id);
          return r && r.containerId == null;
        });
        if (allInBoneyard && ids.some(id => {
          const r = allRows.find(rr => rr.id === id);
          return r && r.type !== 'DAYBREAK';
        })) {
          const containerRows = allRows.filter(r => r.containerId != null && r.containerId !== -1);
          const maxOrder = containerRows.length > 0 ? Math.max(...containerRows.map(r => r.order)) : -1;
          const newRows = allRows.map(r => {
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
            const r = allRows.find(rr => rr.id === id);
            return r && r.type === 'DAYBREAK';
          });
          const newRows = hasDaybreak
            ? allRows.filter(r => !(ids.includes(r.id) && r.type === 'DAYBREAK')).map(r => ids.includes(r.id) ? { ...r, containerId: null, order: 999999 } : r)
            : allRows.map(r => ids.includes(r.id) ? { ...r, containerId: null, order: 999999 } : r);
          dispatch({ type: 'UPDATE_VERSION', payload: { id: activeVersion.id, rows: newRows } });
        }
        selectNextAfterRemove(new Set(ids as string[]));
        return;
      }
      if (e.key === 'Enter' && !isImeConfirm(e) && selectedRowIdsRef.current.size === 1) {
        if (blocked) return;
        const selectedId = [...selectedRowIdsRef.current][0] as string;
        const headerSection = parseDayHeaderSelectionId(selectedId);
        if (headerSection != null) {
          e.preventDefault();
          const loc = findCalendarLocationBySection(calendarWeeks, headerSection);
          if (loc) onOpenDayHeader?.(loc.cell.dateKey);
          return;
        }
        const selectedRow = activeVersion?.rows.find(r => r.id === selectedId);
        if (selectedRow?.type === 'SCENE' && selectedRow.sceneId) {
          e.preventDefault();
          if (!IS_COARSE && e.shiftKey && onOpenSceneInPopout) {
            onOpenSceneInPopout(selectedRow.sceneId);
          } else {
            onOpenScene?.(selectedRow.sceneId);
          }
        } else if (selectedRow?.type === 'NOTE') {
          e.preventDefault();
          setColorPicker({ rowId: selectedRow.id, bg: selectedRow.noteColor || getNoteBannerColors(palette).background, text: selectedRow.noteTextColor || getNoteBannerColors(palette).color, noteText: selectedRow.noteText || '', originalBg: selectedRow.noteColor || getNoteBannerColors(palette).background, originalText: selectedRow.noteTextColor || getNoteBannerColors(palette).color, originalNoteText: selectedRow.noteText || '' });
        }
        return;
      }
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow, activeVersion, dispatch, cutSelected, pasteClipboard, selectNextAfterRemove, setColorPicker, onOpenScene, onOpenSceneInPopout, enabled, heldBy, moveSelectedByArrow, calendarWeeks, onOpenDayHeader]);
}
