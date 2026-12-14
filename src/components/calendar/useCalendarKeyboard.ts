import React, { useEffect } from 'react';
import { ScheduleRow, ScheduleVersion, SceneColorPalette } from '../../types';
import { getNoteBannerColors } from '../../lib/ribbonUtils';
import { IS_COARSE } from '../../lib/device';
import { isImeConfirm } from '../../lib/keys';
import type { PresenceHeldItem } from '../../lib/supabase/presence';
import {
  horizontalSelectionTarget,
  resolveCalendarSelectionRegion,
  stepVerticalSelection,
  tabSwitchRowId,
  type CalendarNavWeek,
} from '../../lib/calendarSelectionNav';

/** Controls/dialogs that own their own Tab order — never intercept Tab there. */
function isTabBlockedTarget(el: EventTarget | null): boolean {
  const target = el as HTMLElement | null;
  if (!target || typeof target.closest !== 'function') return false;
  return !!target.closest(
    'input, textarea, select, button, a[href], dialog, [contenteditable=""], [contenteditable="true"], ' +
    '[role="button"], [role="menuitem"], [role="menu"], [role="dialog"], [role="combobox"], [role="listbox"], ' +
    '[role="textbox"], .ui-modal, [data-ui-fixed]',
  );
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
  /** Keyboard move to the previous/next production day (Alt+Arrow). */
  moveSelectedByDay?: (direction: -1 | 1) => void;
  /** Rendered visual weeks of the calendar (columns Mon–Sun; null fillers). */
  calendarWeeks: CalendarNavWeek[];
}

export function useCalendarKeyboard(config: UseCalendarKeyboardConfig) {
  const {
    currentWindow, setSelectedRowIds, setLastClickedId,
    selectedRowIdsRef, lastClickedIdRef, boneyardFlatRef, scrollToRow,
    activeVersion, dispatch, cutSelected, pasteClipboard, selectNextAfterRemove,
    setColorPicker, palette, onOpenScene, onOpenSceneInPopout,
    enabled = true, heldBy, moveSelectedByDay, calendarWeeks,
  } = config;

  // Selection navigation: Escape clears, Cmd+A selects the boneyard, ArrowUp/Down moves the cursor
  useEffect(() => {
    if (!enabled) return;
    const isInEditable = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      if (!t) return false;
      return (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !(t as HTMLInputElement).readOnly;
    };
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSelectedRowIds(new Set()); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A')) {
        if (isInEditable(e.target)) return;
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
        if (e.altKey || e.shiftKey) return;
        if (isInEditable(e.target)) return;
        const selected = Array.from(selectedRowIdsRef.current);
        if (selected.length === 0) return;
        const region = resolveCalendarSelectionRegion(calendarWeeks, boneyardFlatRef.current, selected, lastClickedIdRef.current);
        if (!region || region.region !== 'scheduled' || !region.location) return;
        e.preventDefault();
        const anchor = lastClickedIdRef.current;
        const currentRowId = anchor && region.rowIds.includes(anchor)
          ? anchor
          : (selected.find(id => region.rowIds.includes(id)) ?? region.rowIds[0]);
        const target = horizontalSelectionTarget(calendarWeeks, region.location, currentRowId, e.key === 'ArrowRight' ? 1 : -1);
        if (!target) return;
        setSelectedRowIds(new Set([target.rowId]));
        setLastClickedId(target.rowId);
        scrollToRow(target.rowId);
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (isInEditable(e.target)) return;
      const selected = Array.from(selectedRowIdsRef.current);
      const boneyardIds = boneyardFlatRef.current;
      const region = selected.length > 0
        ? resolveCalendarSelectionRegion(calendarWeeks, boneyardIds, selected, lastClickedIdRef.current)
        : { region: 'boneyard' as const, rowIds: boneyardIds };
      if (!region || region.rowIds.length === 0) return;
      e.preventDefault();
      const result = stepVerticalSelection(
        region.rowIds,
        selected,
        lastClickedIdRef.current,
        e.key === 'ArrowDown' ? 1 : -1,
        e.shiftKey,
      );
      if (!result) return;
      setSelectedRowIds(new Set(result.selectedIds));
      if (result.nextAnchorId) setLastClickedId(result.nextAnchorId);
      scrollToRow(result.focusId);
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow, scrollToRow, setSelectedRowIds, setLastClickedId, enabled, calendarWeeks]);

  // Tab switches selection between the calendar day cells and the boneyard
  // sidebar (strips mode only, with a row selection and outside controls).
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (selectedRowIdsRef.current.size === 0) return;
      if (isTabBlockedTarget(e.target)) return;
      const targetId = tabSwitchRowId(
        calendarWeeks,
        boneyardFlatRef.current,
        Array.from(selectedRowIdsRef.current),
        lastClickedIdRef.current,
        e.shiftKey,
      );
      if (!targetId) return;
      e.preventDefault();
      setSelectedRowIds(new Set([targetId]));
      setLastClickedId(targetId);
      scrollToRow(targetId);
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [currentWindow, scrollToRow, setSelectedRowIds, setLastClickedId, enabled, calendarWeeks]);

  // Clipboard + delete + open: Cmd+X/V, Backspace/Delete, Enter
  useEffect(() => {
    if (!enabled) return;
    const isInEditable = (el: EventTarget | null) => {
      const t = el as HTMLElement | null;
      if (!t) return false;
      return (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !(t as HTMLInputElement).readOnly;
    };
    const handler = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (isInEditable(e.target)) return;
        if (selectedRowIdsRef.current.size === 0) return;
        e.preventDefault();
        e.stopPropagation();
        moveSelectedByDay?.(e.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'x' || e.key === 'X')) {
        if (isInEditable(e.target)) return;
        e.preventDefault();
        cutSelected();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'v' || e.key === 'V')) {
        if (isInEditable(e.target)) return;
        e.preventDefault();
        if (selectedRowIdsRef.current.size === 1) {
          pasteClipboard([...selectedRowIdsRef.current][0] as string);
        }
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedRowIdsRef.current.size > 0) {
        if (isInEditable(e.target)) return;
        if (!activeVersion) return;
        e.preventDefault();
        const ids = Array.from(selectedRowIdsRef.current).filter((id): id is string => {
          const r = activeVersion.rows.find(rr => rr.id === id);
          // Peer-held rows are never deleted/moved (roadmap 235).
          return !r?.pinned && !heldBy?.has(id);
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
        if (isInEditable(e.target)) return;
        const selectedId = [...selectedRowIdsRef.current][0] as string;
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
  }, [currentWindow, activeVersion, dispatch, cutSelected, pasteClipboard, selectNextAfterRemove, setColorPicker, onOpenScene, onOpenSceneInPopout, enabled, heldBy, moveSelectedByDay]);
}
