import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useProject } from '../store';
import { RibbonCell, RibbonRow, RibbonDesign } from '../types';
import {
  ALL_FIELDS, FIELD_MAP, CATEGORIES, SAMPLE,
  getDefaultRibbonRows, getDefaultColWidths, cid,
  getCustomFieldDefs, getAlign, getRibbonCellBaseStyle,
  getMergeLookup, mergeSiblingIds, normalizeColWidths,
} from '../lib/ribbonUtils';
import { IS_COARSE } from '../lib/device';
import { ThemeScope } from '@gabriel/ui-kit';
import {
  Hash, Clock, Timer, MapPin, Building2, Sun, Users, FileText, AlignLeft,
  Calendar, StickyNote, UserPlus, Sparkles, Car, Package, Shirt, Scissors,
  Volume1, Video, Volume2, Music, PawPrint, Sword, Leaf, PaintBucket,
  Plus, Trash2, GripHorizontal,
  ArrowRightLeft, ArrowUp, ArrowDown,
  ChevronDown, ArrowLeft, ArrowRight,
  AlignCenter, AlignRight, WrapText, Ellipsis, X, Type, CircleDot,
  ClipboardList,
  Check,
  PanelTop, Equal, PanelBottom,
} from 'lucide-react';
import DropdownMenu from './DropdownMenu';
import Button from './Button';
import { ItemManagerDropdown } from './DropdownMenu';
import DropdownItem from './DropdownItem';
import { useDialog } from './Dialog';
import { generateUUID } from '../lib/utils';
import { useViewMode, useCellBorders, useActiveDesignId, RIBBON_ACTIVE_DESIGN_KEY } from '../lib/persist';
import { useCurrentWindow, useCurrentDocument } from '../lib/popoutTarget';
import { Tooltip } from './Tooltip';
import RibbonPalette from './ribbon/RibbonPalette';
import { FIELD_ICONS, getCustomIcon } from './ribbon/ribbonPaletteMeta';
import RibbonToolbar from './ribbon/RibbonToolbar';
import RibbonDesignerGrid from './ribbon/RibbonDesignerGrid';
import RibbonLivePreview from './ribbon/RibbonLivePreview';
import RibbonContextMenu from './ribbon/RibbonContextMenu';
import { useColumnResize, splitBoundaryEven } from './columnResize';
import { PeerItemOutlines } from './PeerItemOutlines';
import { itemsByAttribute } from '../lib/itemSelection';
import { CHROME_BAR_INSET, CHROME_ITEM_GAP } from '../lib/chromeSpacing';
import { useFollowView } from '../lib/supabase/useFollowView';

/** Peer-selection items (roadmap 234 stage 2) resolve to the designer's cells
 *  (`data-cell-id`). Module-level: a fresh function identity per render would
 *  restart the outline measure loop. */
const cellItemResolver = itemsByAttribute('data-cell-id');

function cloneRows(rs: RibbonRow[]): RibbonRow[] {
  return JSON.parse(JSON.stringify(rs));
}

function getLabel(field: string) {
  if (!field) return 'Empty';
  const f = FIELD_MAP[field];
  return f ? f.label : field;
}

/**
 * Compares two ribbon layouts ignoring cell/row ids (which are random) —
 * JSON.stringify comparison always differs because getDefaultRibbonRows()
 * generates fresh ids per call.
 */
function rowsEqualContent(a: RibbonRow[], b: RibbonRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].name !== b[i].name) return false;
    const ca = a[i].cells, cb = b[i].cells;
    if (ca.length !== cb.length) return false;
    for (let j = 0; j < ca.length; j++) {
      const x = ca[j], y = cb[j];
      if (x.field !== y.field || x.align !== y.align || x.verticalAlign !== y.verticalAlign
        || x.wrap !== y.wrap || x.truncation !== y.truncation || x.overflowVisible !== y.overflowVisible
        || x.prefix !== y.prefix || x.suffix !== y.suffix || x.textContent !== y.textContent) return false;
    }
  }
  return true;
}

export default function RibbonTab({ headerTarget }: { headerTarget?: HTMLElement | null }) {
  const { state, dispatch, locked } = useProject();
  const dialog = useDialog();
  const project = state.present;
  // The design being EDITED is a per-user pref (roadmap 233) — the design
  // contents stay project state (`ribbonDesigns`), while the stripboard's
  // DISPLAY layout keeps reading the shared `activeRibbonId` (one document
  // look for the team). Two collaborators can edit two layouts without
  // switching each other's designer or stripboard.
  const [editingDesignId, setEditingDesignId] = useActiveDesignId(
    RIBBON_ACTIVE_DESIGN_KEY, project.ribbonDesigns, project.activeRibbonId,
  );
  const activeDesign = project.ribbonDesigns.find(d => d.id === editingDesignId)
    || { id: '', name: 'Default', colWidths: getDefaultColWidths(), rows: getDefaultRibbonRows(), createdAt: 0 };
  const activeDesignRef = useRef(activeDesign);
  activeDesignRef.current = activeDesign;
  const [viewMode, setViewMode, viewWidth] = useViewMode();
  const [cellBorders, setCellBorders] = useCellBorders();
  const currentWindow = useCurrentWindow();
  const currentDocument = useCurrentDocument();

  const [selId, setSelId] = useState<string | null>(null);
  // Peer selection (roadmap 234 stage 2): the selected designer cell publishes
  // as an item id.
  const cellSelectionItems = useMemo(() => (selId ? [selId] : []), [selId]);
  const [contextPos, setContextPos] = useState<{ x: number; y: number } | null>(null);
  const [dropHover, setDropHover] = useState<string | null>(null);
  const [cellDrag, setCellDrag] = useState<{ rowId: string; cellId: string } | null>(null);
  const cellDragRef = useRef<{ rowId: string; cellId: string } | null>(null);
  const [cellDropTarget, setCellDropTarget] = useState<string | null>(null);
  const [betweenDrop, setBetweenDrop] = useState<string | null>(null);
  const cellRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const gridRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const previewSectionRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const cellClipboardRef = useRef<{ field: string; align?: RibbonCell['align']; wrap?: boolean; truncation?: boolean; overflowVisible?: boolean; prefix?: string; suffix?: string; textContent?: string; verticalAlign?: string } | null>(null);

  const initialRows = cloneRows(activeDesign?.rows || []);
  const [rows, setRows] = useState<RibbonRow[]>(cloneRows(initialRows));
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const colWidths = activeDesign?.colWidths ?? getDefaultColWidths();
  const colWidthsRef = useRef(colWidths);
  colWidthsRef.current = colWidths;
  const numCols = colWidths.length;
  const [designMenuOpen, setDesignMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);

  const mergeLookup = useMemo(() => getMergeLookup(rows), [rows]);

  const resetRows = useCallback((newRows: RibbonRow[]) => {
    setRows(cloneRows(newRows));
  }, []);

  useEffect(() => {
    const design = project.ribbonDesigns.find(d => d.id === editingDesignId);
    if (design) {
      resetRows(design.rows);
    }
  }, [project.ribbonDesigns, editingDesignId, resetRows]);

  // Presence + follow (roadmaps 236/243): publish the OPEN ribbon design (the
  // pointer document gate) and mirror it back through the shared follow
  // registration — the edited DESIGN (per-user pref, mirrored through its own
  // setter) and the canvas view switches (A4 width / cell borders, the same
  // pref fields as the stripboard). The id-less fallback design (legacy
  // projects) publishes no id — its cell ids are regenerated per mount and
  // must never anchor across clients.
  const activeRibbonDesignId = activeDesign.id;
  const follow = useFollowView({
    place: { tab: 'design', sub: 'ribbons' },
    fields: [
      { key: 'ribbonId', value: activeRibbonDesignId },
      { key: 'viewMode', value: viewMode },
      { key: 'cellBorders', value: cellBorders },
    ],
    apply: (view) => {
      if (view.ribbonId && view.ribbonId !== editingDesignId && project.ribbonDesigns.some(d => d.id === view.ribbonId)) {
        setEditingDesignId(view.ribbonId);
      }
      if (view.viewMode) setViewMode(view.viewMode);
      if (view.cellBorders) setCellBorders(view.cellBorders);
    },
  });

  const saveToStore = useCallback((rws: RibbonRow[], cws: number[]) => {
    if (!activeDesign || !activeDesign.id) return;
    dispatch({ type: 'UPDATE_RIBBON_DESIGN', payload: { id: activeDesign.id, rows: cloneRows(rws), colWidths: [...cws] } });
  }, [activeDesign, dispatch]);

  const saveDefaultAsDesign = useCallback(() => {
    // No editing design (project without designs): if the default layout was
    // actually modified, save it automatically as a design named "Default" —
    // no dialog, the user sees it appear in the design menu. ADD_RIBBON_DESIGN
    // also promotes it to the project's display layout (activeRibbonId).
    if (activeDesignRef.current.id) return;
    if (rowsEqualContent(rowsRef.current, getDefaultRibbonRows())) return;
    const newId = generateUUID();
    dispatch({ type: 'ADD_RIBBON_DESIGN', payload: { id: newId, name: 'Default', rows: cloneRows(rowsRef.current), colWidths: [...colWidthsRef.current] } });
    setEditingDesignId(newId);
  }, [dispatch, setEditingDesignId]);

  const saveDefaultAsDesignRef = useRef(saveDefaultAsDesign);
  saveDefaultAsDesignRef.current = saveDefaultAsDesign;

  useEffect(() => {
    return () => {
      saveDefaultAsDesignRef.current();
    };
  }, []);

  const commit = useCallback((next: RibbonRow[], nextCW: number[]) => {
    setRows(cloneRows(next));
    saveToStore(next, nextCW);
  }, [saveToStore]);

  const findCell = useCallback((cid: string) => {
    for (const r of rows) {
      const ci = r.cells.findIndex(c => c.id === cid);
      if (ci >= 0) return { row: r, ci, cell: r.cells[ci] };
    }
    return null;
  }, [rows]);

  const selCell = selId ? findCell(selId) : null;

  /* ── Actions ── */

  const assign = useCallback((cellId: string, key: string) => {
    const f = FIELD_MAP[key];
    const isPageCount = key === 'pageCount';
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => c.id === cellId ? {
        ...c, field: key,
        prefix: isPageCount ? f?.defaultPrefix : undefined,
        suffix: isPageCount ? f?.defaultSuffix : undefined,
        align: f?.align,
        ...(key !== 'text' ? { textContent: undefined } : {}),
      } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const clearCell = useCallback((cellId: string) => {
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => c.id === cellId ? { ...c, field: '' } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.contentEditable === 'true') return;
      if (selId) { e.preventDefault(); clearCell(selId); }
    };
    currentWindow.addEventListener('keydown', handler);
    return () => currentWindow.removeEventListener('keydown', handler);
  }, [selId, clearCell, currentWindow]);

  /* Column operations */
  const removeColumn = useCallback((ci: number) => {
    if (numCols <= 1) return;
    commit(
      rows.map(r => ({ ...r, cells: r.cells.filter((_, i) => i !== ci) })),
      normalizeColWidths(colWidths.filter((_, i) => i !== ci)),
    );
    setSelId(null);
  }, [rows, colWidths, numCols, commit]);

  const addColumn = useCallback((after: number): string => {
    const newId = cid();
    commit(
      rows.map(r => {
        const nc = [...r.cells];
        nc.splice(after + 1, 0, { id: cid(), field: '' });
        return { ...r, cells: nc };
      }),
      normalizeColWidths([...colWidths.slice(0, after + 1), 10, ...colWidths.slice(after + 1)]),
    );
    return newId;
  }, [rows, colWidths, commit]);

  const insertColumnAt = useCallback((ci: number, fieldKey?: string): string => {
    const newId = cid();
    const f = fieldKey ? FIELD_MAP[fieldKey] : null;
    const dw = f?.defaultWidth || 10;
    commit(
      rows.map(r => {
        const nc = [...r.cells];
        nc.splice(ci, 0, { id: cid(), field: fieldKey || '', prefix: fieldKey === 'pageCount' ? f?.defaultPrefix : undefined, suffix: fieldKey === 'pageCount' ? f?.defaultSuffix : undefined, align: f?.align, wrap: f?.defaultWrap, truncation: f?.defaultTruncation });
        return { ...r, cells: nc };
      }),
      normalizeColWidths([...colWidths.slice(0, ci), dw, ...colWidths.slice(ci)]),
    );
    return newId;
  }, [rows, colWidths, commit]);

  const swapCellsAllRows = useCallback((ci: number, cj: number) => {
    if (ci === cj || ci < 0 || cj < 0 || ci >= numCols || cj >= numCols) return;
    const newCW = [...colWidths];
    [newCW[ci], newCW[cj]] = [newCW[cj], newCW[ci]];
    commit(
      rows.map(r => {
        const nc = [...r.cells];
        if (nc[ci] && nc[cj]) [nc[ci], nc[cj]] = [nc[cj], nc[ci]];
        return { ...r, cells: nc };
      }),
      newCW,
    );
  }, [rows, colWidths, numCols, commit]);

  /* Style edits - propagate to merge siblings */
  const setVerticalAlign = useCallback((cellId: string, va: 'top' | 'middle' | 'bottom' | undefined) => {
    const ids = mergeSiblingIds(cellId, rows);
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, verticalAlign: va } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const copyFromRow = useCallback((cellId: string, srcRowIdx: number) => {
    const target = findCell(cellId);
    if (!target) return;
    const srcRow = rows[srcRowIdx];
    if (!srcRow || !srcRow.cells[target.ci]) return;
    const src = srcRow.cells[target.ci];
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => c.id === cellId ? {
        ...c,
        field: src.field,
        align: src.align,
        wrap: src.wrap,
        truncation: src.truncation,
        prefix: src.prefix,
        suffix: src.suffix,
        textContent: src.textContent,
        verticalAlign: src.verticalAlign,
      } : c),
    })), colWidths);
  }, [rows, colWidths, commit, findCell]);

  const copyFromAbove = useCallback((cellId: string) => {
    const target = findCell(cellId);
    if (!target) return;
    const ri = rows.findIndex(r => r.id === target.row.id);
    if (ri <= 0) return;
    copyFromRow(cellId, ri - 1);
  }, [findCell, rows, copyFromRow]);

  const copyFromBelow = useCallback((cellId: string) => {
    const target = findCell(cellId);
    if (!target) return;
    const ri = rows.findIndex(r => r.id === target.row.id);
    if (ri < 0 || ri >= rows.length - 1) return;
    copyFromRow(cellId, ri + 1);
  }, [findCell, rows, copyFromRow]);

  const copyFromCol = useCallback((cellId: string, srcColIdx: number) => {
    const target = findCell(cellId);
    if (!target) return;
    const srcCell = target.row.cells[srcColIdx];
    if (!srcCell) return;
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => c.id === cellId ? {
        ...c,
        field: srcCell.field,
        align: srcCell.align,
        wrap: srcCell.wrap,
        truncation: srcCell.truncation,
        prefix: srcCell.prefix,
        suffix: srcCell.suffix,
        textContent: srcCell.textContent,
        verticalAlign: srcCell.verticalAlign,
      } : c),
    })), colWidths);
  }, [rows, colWidths, commit, findCell]);

  const copyFromLeft = useCallback((cellId: string) => {
    const target = findCell(cellId);
    if (!target) return;
    if (target.ci <= 0) return;
    copyFromCol(cellId, target.ci - 1);
  }, [findCell, copyFromCol]);

  const copyFromRight = useCallback((cellId: string) => {
    const target = findCell(cellId);
    if (!target) return;
    if (target.ci < 0 || target.ci >= target.row.cells.length - 1) return;
    copyFromCol(cellId, target.ci + 1);
  }, [findCell, copyFromCol]);

  const setAlign = useCallback((cellId: string, align: 'left' | 'center' | 'right' | undefined) => {
    const ids = mergeSiblingIds(cellId, rows);
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, align } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const setTextSizeOffset = useCallback((cellId: string, offset: number | undefined) => {
    const ids = mergeSiblingIds(cellId, rows);
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, textSizeOffset: offset } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const setOverflow = useCallback((cellId: string, mode: 'truncate' | 'wrap' | 'none' | 'visible') => {
    const ids = mergeSiblingIds(cellId, rows);
    const update: Partial<RibbonCell> = mode === 'wrap'
      ? { wrap: true, truncation: undefined, overflowVisible: undefined }
      : mode === 'none'
        ? { wrap: undefined, truncation: false, overflowVisible: undefined }
        : mode === 'visible'
          ? { wrap: undefined, truncation: undefined, overflowVisible: true }
          : { wrap: undefined, truncation: undefined, overflowVisible: undefined };
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, ...update } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const setAffix = useCallback((cellId: string, key: 'prefix' | 'suffix', value: string) => {
    const ids = mergeSiblingIds(cellId, rows);
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, [key]: value || undefined } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  const setTextContent = useCallback((cellId: string, text: string) => {
    const ids = mergeSiblingIds(cellId, rows);
    commit(rows.map(r => ({
      ...r, cells: r.cells.map(c => ids.includes(c.id) ? { ...c, textContent: text || undefined } : c),
    })), colWidths);
  }, [rows, colWidths, commit]);

  /* Row operations */
  const addRow = useCallback(() => {
    const emptyCells: RibbonCell[] = [];
    for (let i = 0; i < numCols; i++) emptyCells.push({ id: cid(), field: '' });
    commit([...rows, { id: `row-${cid()}`, name: `Row ${rows.length + 1}`, cells: emptyCells }], colWidths);
  }, [rows, colWidths, numCols, commit]);

  const removeRow = useCallback((rid: string) => {
    if (rows.length <= 1) return;
    commit(rows.filter(r => r.id !== rid), colWidths);
    setSelId(null);
  }, [rows, colWidths, commit]);

  const moveRow = useCallback((rid: string, dir: -1 | 1) => {
    const i = rows.findIndex(r => r.id === rid);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next, colWidths);
  }, [rows, colWidths, commit]);

  /* Cell swap between rows (cross-row drag) */
  const moveCellToRow = useCallback((srcRowId: string, srcCi: number, tgtRowId: string, tgtCi: number) => {
    if (srcRowId === tgtRowId && srcCi === tgtCi) return;
    const srcRow = rows.find(r => r.id === srcRowId);
    const tgtRow = rows.find(r => r.id === tgtRowId);
    if (!srcRow || !tgtRow) return;
    commit(rows.map(r => {
      if (r.id === srcRowId && r.id === tgtRowId) {
        const nc = [...r.cells];
        const [moved] = nc.splice(srcCi, 1);
        nc.splice(tgtCi > srcCi ? tgtCi - 1 : tgtCi, 0, moved);
        return { ...r, cells: nc };
      }
      if (r.id === srcRowId) {
        const nc = [...r.cells];
        nc[srcCi] = { ...tgtRow.cells[tgtCi] };
        return { ...r, cells: nc };
      }
      if (r.id === tgtRowId) {
        const nc = [...r.cells];
        nc[tgtCi] = { ...srcRow.cells[srcCi] };
        return { ...r, cells: nc };
      }
      return r;
    }), colWidths);
  }, [rows, colWidths, commit]);

  /* ── Direct-DOM column resize (shared dragger — src/components/columnResize.tsx) ── */
  const currentDocumentRef = useRef(currentDocument);
  currentDocumentRef.current = currentDocument;
  const startResize = useColumnResize(colWidths, {
    getWidth: () => gridRef.current?.offsetWidth || 1,
    touchActionTargets: [gridRef.current, canvasRef.current],
    columnRects: () => tabBarRef.current
      ? [...tabBarRef.current.children].map(el => el.getBoundingClientRect())
      : [],
    apply: (cw) => {
      const css = cw.map(w => `${w}%`).join(' ');
      const gridEl = gridRef.current;
      if (gridEl) gridEl.style.gridTemplateColumns = css;
      if (tabBarRef.current) {
        tabBarRef.current.style.gridTemplateColumns = css;
      }
      const prevSection = previewSectionRef.current;
      if (prevSection) {
        prevSection.querySelectorAll('[data-preview-grid]').forEach(pg => {
          (pg as HTMLElement).style.gridTemplateColumns = css;
        });
      }
    },
    commit: (cw) => {
      saveToStore(rowsRef.current, [...cw]);
    },
  });

  // Double-click a resize tab (roadmap 194): the boundary's two columns split
  // their combined width evenly, every other column untouched.
  const resetColumnBoundary = useCallback((ci: number) => {
    const next = splitBoundaryEven(colWidths, ci);
    if (next) saveToStore(rowsRef.current, next);
  }, [colWidths, saveToStore]);

  /* ── Keyboard (use refs for stable closures) ── */
  const selIdRef = useRef(selId);
  selIdRef.current = selId;

  const clearCellRef = useRef(clearCell);
  clearCellRef.current = clearCell;

  const contextPosRef = useRef(contextPos);
  contextPosRef.current = contextPos;

  const selCellRef = useRef(selCell);
  selCellRef.current = selCell;  const commitRef = useRef(commit);
  commitRef.current = commit;
  const setAffixRef = useRef(setAffix);
  setAffixRef.current = setAffix;
  const setTextContentRef = useRef(setTextContent);
  setTextContentRef.current = setTextContent;
  const setAlignRef = useRef(setAlign);
  setAlignRef.current = setAlign;
  const setVerticalAlignRef = useRef(setVerticalAlign);
  setVerticalAlignRef.current = setVerticalAlign;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && contextPosRef.current) { setContextPos(null); return; }
      if (e.key === 'Delete' && selIdRef.current && !contextPosRef.current) { e.preventDefault(); clearCellRef.current(selIdRef.current); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const sc = selCellRef.current;
        if (sc && sc.cell.field) {
          e.preventDefault();
          cellClipboardRef.current = {
            field: sc.cell.field,
            align: sc.cell.align,
            wrap: sc.cell.wrap,
            truncation: sc.cell.truncation,
            overflowVisible: sc.cell.overflowVisible,
            prefix: sc.cell.prefix,
            suffix: sc.cell.suffix,
            textContent: sc.cell.textContent,
            verticalAlign: sc.cell.verticalAlign,
          };
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'v') {
        const target = e.target as HTMLElement;
        const isEditable = (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) && !(target as HTMLInputElement).readOnly;
        if (isEditable) return;
        const sc = selCellRef.current;
        const clip = cellClipboardRef.current;
        if (sc && clip) {
          e.preventDefault();
          const cellId = sc.cell.id;
          const rows = rowsRef.current;
          const ids = mergeSiblingIds(cellId, rows);
          const updated = rows.map(r => ({
            ...r, cells: r.cells.map(c => ids.includes(c.id) ? {
              ...c,
              field: clip.field,
              align: clip.align,
              wrap: clip.wrap || undefined,
              truncation: clip.truncation,
              overflowVisible: clip.overflowVisible || undefined,
              prefix: clip.prefix || undefined,
              suffix: clip.suffix || undefined,
              textContent: clip.textContent || undefined,
              verticalAlign: (clip.verticalAlign as any) || undefined,
            } : c),
          }));
          commitRef.current(updated, colWidthsRef.current);
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!selIdRef.current) return;
        e.preventDefault();
        for (const r of rows) {
          const ci = r.cells.findIndex(c => c.id === selIdRef.current);
          if (ci >= 0) {
            const nc = ci + (e.key === 'ArrowRight' ? 1 : -1);
            if (nc >= 0 && nc < r.cells.length) setSelId(r.cells[nc].id);
            break;
          }
        }
        return;
      }
    };
    currentDocumentRef.current.addEventListener('keydown', onKey);
    return () => currentDocumentRef.current.removeEventListener('keydown', onKey);
  }, []);

  const used = new Set(rows.flatMap(r => r.cells.map(c => c.field)).filter(f => f && f !== 'text'));
  const customFieldDefs = useMemo(() => getCustomFieldDefs(project.customCategories || []), [project.customCategories]);
  const allFields = useMemo(() => [...ALL_FIELDS, ...customFieldDefs], [customFieldDefs]);
  const allCategories = useMemo(() => {
    const cats = [...CATEGORIES];
    if (customFieldDefs.length > 0) cats.push('Custom');
    return cats;
  }, [customFieldDefs]);
  const customFieldLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const c of project.customCategories || []) labels[c.key] = c.label;
    return labels;
  }, [project.customCategories]);
  const placed = used.size;
  const total = allFields.length;

  const headerContent = (
    <>
      <ItemManagerDropdown
        open={designMenuOpen}
        onClose={(open) => setDesignMenuOpen(open)}
        items={project.ribbonDesigns.map(d => ({ id: d.id, name: d.name }))}
        activeId={activeDesign.id}
        onSelect={async (id) => { saveDefaultAsDesign(); follow.noteUserChange(); setEditingDesignId(id); }}
        onRename={(id, name) => dispatch({ type: 'RENAME_RIBBON_DESIGN', payload: { id, name } })}
        onDuplicate={(id) => {
          const d = project.ribbonDesigns.find(x => x.id === id);
          if (!d) return;
          const newId = generateUUID();
          dispatch({ type: 'ADD_RIBBON_DESIGN', payload: { id: newId, name: `${d.name} Copy`, cloneFromId: id } });
          setEditingDesignId(newId);
          return newId;
        }}
        onDelete={async (id) => {
          const ok = await dialog.confirm({ title: 'Delete Design?', message: 'This can be restored from Trash.', danger: true, suppressKey: 'lemon_schedule_dnwa_delete_design' });
          if (!ok) return;
          dispatch({ type: 'DELETE_RIBBON_DESIGN', payload: id });
          // Dropping the design you were editing: clear the pick — it resolves
          // to the surviving design the reducer promoted.
          if (id === editingDesignId) setEditingDesignId('');
        }}
        onCreate={() => {
          const name = `Design ${project.ribbonDesigns.length + 1}`;
          const newId = generateUUID();
          dispatch({ type: 'ADD_RIBBON_DESIGN', payload: { id: newId, name, cloneFromId: activeDesign.id } });
          setEditingDesignId(newId);
          return newId;
        }}
        onImport={() => {
          const input = document.createElement('input');
          input.type = 'file'; input.accept = '.ribbon,.json';
          input.onchange = () => {
            const file = input.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              try {
                const data = JSON.parse(reader.result as string);
                if (data.rows && Array.isArray(data.rows)) {
                  dispatch({ type: 'ADD_RIBBON_DESIGN', payload: { name: data.name || 'Imported', rows: data.rows, colWidths: data.colWidths, cellPaddingV: data.cellPaddingV ?? data.cellPadding ?? 3, cellPaddingH: data.cellPaddingH ?? 3, edgePadding: data.edgePadding ?? 3, textSize: data.textSize } });
                }
              } catch { dialog.alert({ title: 'Invalid File', message: 'Could not parse the imported file.' }); }
              setDesignMenuOpen(false);
            };
            reader.readAsText(file);
          };
          input.click();
        }}
        onExport={() => {
          const blob = new Blob([JSON.stringify({ name: activeDesign.name, colWidths, rows, cellPaddingV: activeDesign.cellPaddingV, cellPaddingH: activeDesign.cellPaddingH, edgePadding: activeDesign.edgePadding, textSize: activeDesign.textSize }, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = `${activeDesign.name.replace(/\s+/g, '_')}.ribbon`;
          a.click(); URL.revokeObjectURL(url);
        }}
        onReset={() => {
          dispatch({ type: 'BATCH_START' });
          commit(getDefaultRibbonRows(), getDefaultColWidths());
          dispatch({ type: 'SET_RIBBON_CELL_PADDING_V', payload: { id: activeDesign.id, cellPaddingV: 3 } });
          dispatch({ type: 'SET_RIBBON_CELL_PADDING_H', payload: { id: activeDesign.id, cellPaddingH: 3 } });
          dispatch({ type: 'SET_RIBBON_EDGE_PADDING', payload: { id: activeDesign.id, edgePadding: 3 } });
          dispatch({ type: 'SET_RIBBON_TEXT_SIZE', payload: { id: activeDesign.id, textSize: 10 } });
          dispatch({ type: 'BATCH_COMMIT' });
        }}
        readOnly={locked}
        label="Editing"
        header="RIBBON DESIGNS"
        itemLabel="Design"
        trigger={
          <Button theme="dark" data-presence-anchor="toolbar:ribbons:designs" className={locked ? 'opacity-40 cursor-not-allowed' : ''}>
            <span className="text-xs font-semibold text-[color:var(--ui-text-faint)]">Editing:</span>
            <span className="text-xs font-semibold text-[color:var(--ui-input-text)]">{activeDesign.name}</span>
            <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />
          </Button>
        }
      />
      <div className="flex-1" />
      <DropdownMenu
        open={viewMenuOpen}
        onOpenChange={setViewMenuOpen}
        width="w-36"
        trigger={
          <Button theme="dark" data-presence-anchor="toolbar:ribbons:view">
            <span className="text-xs font-semibold text-[color:var(--ui-text-faint)]">View:</span>
            <span className="text-xs font-semibold text-[color:var(--ui-input-text)]">{viewMode === 'portrait' ? 'A4 Portrait' : viewMode === 'landscape' ? 'A4 Landscape' : 'Full Width'}</span>
            <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-faint)]" />
          </Button>
        }
      >
        {(['portrait', 'landscape', 'full'] as const).map(m => (
          <DropdownItem
            key={m}
            onClick={() => { setViewMode(m); setViewMenuOpen(false); }}
            icon={viewMode === m ? <Check className="w-3.5 h-3.5" /> : undefined}
          >
            {m === 'portrait' ? 'A4 Portrait' : m === 'landscape' ? 'A4 Landscape' : 'Full Width'}
          </DropdownItem>
        ))}
      </DropdownMenu>
    </>
   );

   return (
     <ThemeScope mode="dark" surface="neutral" className="flex-1 flex flex-col bg-[var(--ui-modal-header-base)] text-[color:var(--ui-text)] overflow-hidden" style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, sans-serif' }}>
       {headerTarget ? createPortal(headerContent, headerTarget) : (
         <header data-chrome-bar="ribbon-header" className={`flex items-center ${CHROME_ITEM_GAP} ${CHROME_BAR_INSET} py-2 bg-[var(--ui-panel-bg)] border-b border-[color:var(--ui-border)] shrink-0 select-none`}>
           {headerContent}
         </header>
       )}

      {/* ══ Body ══ */}
      <div className="flex-1 flex overflow-hidden">
        {/* ── Left: Palette ── */}
        <RibbonPalette
          allCategories={allCategories}
          allFields={allFields}
          used={used as Set<string>}
          placed={placed}
          total={total}
          customCategories={project.customCategories || []}
          readOnly={locked}
          selId={selId}
          assign={assign}
        />

        {/* ── Canvas ── */}
        <div ref={canvasRef} className="flex-1 overflow-auto bg-[var(--ui-modal-header-base)] p-6 pr-12" onClick={() => setSelId(null)}>
          {/* Toolbar */}
          <RibbonToolbar
            readOnly={locked}
            selCell={selCell}
            selId={selId}
            numCols={numCols}
            rows={rows}
            onAddColumn={(ci) => setSelId(addColumn(ci))}
            removeColumn={removeColumn}
            addRow={addRow}
            removeRow={removeRow}
            swapCellsAllRows={swapCellsAllRows}
            moveRow={moveRow}
            copyFromAbove={copyFromAbove}
            copyFromBelow={copyFromBelow}
            copyFromLeft={copyFromLeft}
            copyFromRight={copyFromRight}
            setAlign={setAlign}
            setVerticalAlign={setVerticalAlign}
            setOverflow={setOverflow}
            setTextContent={setTextContent}
            setAffix={setAffix}
            onOpenFieldMenu={(e) => { if (!selCell) return; const rect = e.currentTarget.getBoundingClientRect(); setContextPos({ x: rect.left, y: rect.bottom }); }}
            dispatch={dispatch}
            designId={activeDesign.id}
            cellPaddingV={activeDesign.cellPaddingV}
            cellPaddingH={activeDesign.cellPaddingH}
            textSize={activeDesign.textSize}
            edgePadding={activeDesign.edgePadding}
            setTextSizeOffset={setTextSizeOffset}
          />
          <div className="mx-auto space-y-6" data-presence-surface="ribbon-designer" style={{ width: viewWidth ? `${viewWidth}px` : '100%' }}>

            <RibbonDesignerGrid
              readOnly={locked}
              rows={rows}
              colWidths={colWidths}
              numCols={numCols}
              selId={selId}
              setSelId={setSelId}
              setContextPos={setContextPos}
              tabBarRef={tabBarRef}
              gridRef={gridRef}
              cellRefs={cellRefs}
              mergeLookup={mergeLookup}
              cellDragRef={cellDragRef}
              setCellDrag={setCellDrag}
              setCellDropTarget={setCellDropTarget}
              setDropHover={setDropHover}
              dropHover={dropHover}
              cellDropTarget={cellDropTarget}
              startResize={startResize}
              onResetBoundary={resetColumnBoundary}
              moveCellToRow={moveCellToRow}
              assign={assign}
              customFieldLabels={customFieldLabels}
              cellPaddingV={activeDesign.cellPaddingV}
              cellPaddingH={activeDesign.cellPaddingH}
              textSize={activeDesign.textSize}
              edgePadding={activeDesign.edgePadding}
              presenceAnchorPrefix={activeRibbonDesignId ? `ribbon:${activeRibbonDesignId}:cell:` : undefined}
            />

            <RibbonLivePreview
              rows={rows}
              colWidths={colWidths}
              palette={project.colorPalette}
              customCategories={project.customCategories}
              cellBorders={cellBorders}
              customFieldLabels={customFieldLabels}
              previewSectionRef={previewSectionRef}
              cellPaddingV={activeDesign.cellPaddingV}
              cellPaddingH={activeDesign.cellPaddingH}
              textSize={activeDesign.textSize}
              edgePadding={activeDesign.edgePadding}
            />

            {/* Peer selection (roadmap 234 stage 2): the selected cell
                publishes as an item id; peers' selections paint as
                their-coloured rings on the same cells. */}
            <PeerItemOutlines scope="ribbon-designer" items={cellSelectionItems} resolve={cellItemResolver} />

          </div>
        </div>
      </div>

      <RibbonContextMenu
        contextPos={contextPos}
        setContextPos={setContextPos}
        selCell={selCell}
        allFields={allFields}
        customCategories={project.customCategories}
        assign={assign}
        setAffix={setAffix}
        setTextContent={setTextContent}
        clearCell={clearCell}
        removeColumn={removeColumn}
      />
    </ThemeScope>
  );
}
