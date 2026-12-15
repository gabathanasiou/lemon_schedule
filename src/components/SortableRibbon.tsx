import React, { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Scene, ScheduleRow, RibbonRow, RibbonCell, RuleViolation, SceneColorPalette, CustomCategoryDef, ProjectElement, Link } from '../types';
import { ComputedRowInput, formatElapsedCaption } from '../lib/daybreakUtils';
import { formatDuration, parseDuration, parsePageCount, formatPageCount } from '../lib/utils';
import { getFieldValue, getFieldValueFromSample, FIELD_MAP, getRibbonCellBaseStyle, ribCellTextSize, formatCellText, getNoteBreakPad, sceneStyle, getSelectedStripColors, getNoteBannerColors, getDayHeaderColors, getDayFooterColors, getFallbackStripColors, getCellBorderProps, computeMergeGroups, getIntExtOptions, getDayNightOptions } from '../lib/ribbonUtils';
import { RibbonCellText } from './RibbonCellText';
import { CellBorders } from '../lib/persist';
import { isMultiValue, collectDistinctFieldItems } from '../lib/categories';
import { boardIdOf } from '../lib/elements';
import { usePortalTarget } from '../lib/popoutTarget';
import { useHoverTip } from '../lib/useHoverTip';
import { CellInput } from './CellInput';
import { advanceRibbonFocus } from '../lib/ribbonEditNav';
import { Flag } from 'lucide-react';
import { useAddMode, useTouchMode } from '../lib/useMarquee';
import { useCurrentDocument } from '../lib/popoutTarget';
import { announce } from '../lib/a11yAnnounce';
import { rowLabel, sceneFieldLabel } from '../lib/a11yLabels';
import { ensureReadableText } from '../lib/contrast';
import { EntityDropdown } from './EntityDropdown';
import DurationKeypad from './DurationKeypad';
import { SelectDropdown } from './SelectDropdown';
import { createPortal } from 'react-dom';
import { ViolationContent } from './ViolationTooltip';
import { ViolationModal } from './ViolationModal';
import SortableRowNote from './ribbon/SortableRowNote';
import SortableRowBreak from './ribbon/SortableRowBreak';
import SortableRowDaybreak from './ribbon/SortableRowDaybreak';
import SortableRowScene from './ribbon/SortableRowScene';
import { RowRenderCtx } from './ribbon/rowRenderTypes';
import { useLinkedEditGuard } from '../lib/useLinkedEditGuard';
import { anchoredKeysFor } from '../lib/elementLinks';
import { useQueueCastNaming, addNewElements } from '../lib/newCastNaming';
import { avatarColor } from '../lib/avatarIdentity';
import type { PresenceHeldItem } from '../lib/supabase/presence';

const ENTITY_KEYS = new Set([
  'cast', 'set', 'backgroundActors', 'stunts', 'vehicles', 'props', 'wardrobe', 'makeup',
  'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept',
]);

const sortableRowPropsEqual = (a: any, b: any) => {
  if (a.row !== b.row) return false;
  if (a.scene !== b.scene) return false;
  if (a.isOverlay !== b.isOverlay || a.isSelected !== b.isSelected || a.isFaded !== b.isFaded) return false;
  if (a.isCompact !== b.isCompact || a.isEditable !== b.isEditable) return false;
  if (a.focusField !== b.focusField) return false;
  if (a.focusedRowId !== b.focusedRowId) return false;
  if (a.sceneViolations !== b.sceneViolations || a.sectionViolations !== b.sectionViolations || a.nextSectionViolations !== b.nextSectionViolations) return false;
  if (a.ribbon !== b.ribbon || a.colWidths !== b.colWidths) return false;
  if (a.cellPaddingV !== b.cellPaddingV || a.cellPaddingH !== b.cellPaddingH) return false;
  if (a.textSize !== b.textSize) return false;
  if (a.edgePadding !== b.edgePadding || a.cellBorders !== b.cellBorders) return false;
  if (a.nextDaybreakCallTime !== b.nextDaybreakCallTime) return false;
  if (a.nextDateStr !== b.nextDateStr) return false;
  if (a.dispatch !== b.dispatch) return false;
  if (a.activeVersionId !== b.activeVersionId) return false;
  if (a.palette !== b.palette || a.castMembers !== b.castMembers) return false;
  if (a.breakdownElements !== b.breakdownElements || a.customCategories !== b.customCategories) return false;
  if (a.elementLinks !== b.elementLinks) return false;
  if (a.hiddenCategories !== b.hiddenCategories) return false;
  return true;
};

const SortableRowContent: React.FC<{
  row: ComputedRowInput,
  scenes: Scene[],
  scene?: Scene | null,
  isSelected?: boolean,
  isFaded?: boolean,
  isCompact?: boolean,
  isEditable?: boolean,
  focusField?: string | null,
  sceneViolations?: RuleViolation[],
  sectionViolations?: RuleViolation[],
  nextSectionViolations?: RuleViolation[],
  focusedRowId?: string | null,
  onRowNavigate?: (rowId: string) => void,
  ribbon?: RibbonRow[],
  colWidths?: number[],
  cellPaddingV?: number,
  cellPaddingH?: number,
  textSize?: number,
  edgePadding?: number,
  cellBorders?: CellBorders,
  nextDaybreakCallTime?: string,
  onUpdateNextDaybreak?: (val: string) => void,
  nextDateStr?: string,
  dispatch: (a: any) => void,
  activeVersionId?: string,
  palette?: SceneColorPalette,
  castMembers?: ProjectElement[],
  breakdownElements?: Record<string, ProjectElement[]>,
  customCategories?: CustomCategoryDef[],
  hiddenCategories?: string[],
  elementLinks?: Link[],
}> = React.memo(({ row, scenes, scene: sceneProp, isSelected, isFaded, isCompact, isEditable, focusField, sceneViolations, nextSectionViolations, focusedRowId, onRowNavigate, ribbon, colWidths, cellPaddingV, cellPaddingH, textSize, edgePadding, cellBorders, nextDaybreakCallTime, onUpdateNextDaybreak, nextDateStr, dispatch, activeVersionId, palette, castMembers, breakdownElements, customCategories, hiddenCategories, elementLinks }) => {
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();

  const isTouchMode = useTouchMode();

  const linkGuard = useLinkedEditGuard(elementLinks, customCategories, dispatch);
  const { queue } = useQueueCastNaming();

  // Per-category anchor item keys — Anchor icons in the stripboard's entity
  // dropdown panels (light theme) next to anchored elements.
  const anchoredByCategory = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const cat of new Set((elementLinks || []).map(l => l.anchorCategory))) {
      map.set(cat, anchoredKeysFor(elementLinks, cat));
    }
    return map;
  }, [elementLinks]);

  const scene = sceneProp !== undefined ? sceneProp : (row.type === 'SCENE' ? scenes.find(s => s.id === row.sceneId) ?? null : null);

  const sceneData = useMemo(() => {
    if (!scene) return null;
    return {
      ...scene,
      computedCallTime: row.computedCallTime,
      estimatedDuration: row.estimatedDuration,
      sheetNumber: String(scenes.findIndex(s => s.id === scene.id) + 1),
    };
  }, [scene, row.computedCallTime, row.estimatedDuration, scenes]);

  const truncateAnnouncement = (value: string): string =>
    value.length > 60 ? `${value.slice(0, 60)}…` : value;

  const fieldDisplayLabel = (key: string): string => {
    if (key === 'sceneNumber') return 'Scene number';
    if (key === 'intExt') return 'INT/EXT';
    if (key === 'dayNight') return 'Day/Night';
    return FIELD_MAP[key]?.label || customCategories?.find(c => c.key === key)?.label || key;
  };

  const updateRow = (updates: Partial<ScheduleRow>) => {
    if (!activeVersionId) return;
    dispatch({ type: 'UPDATE_ROW', payload: { versionId: activeVersionId, rowId: row.id, updates } });
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    const key = keys[0];
    const nextRow = { ...row, ...updates } as ScheduleRow;
    if (key === 'estimatedDuration' || key === 'breakDuration') {
      const minutes = Number((updates as Record<string, unknown>)[key]) || 0;
      announce(`${rowLabel(nextRow, scenes)} — Duration set to ${minutes > 0 ? formatDuration(minutes) : 'not set'}.`, currentDocument);
    } else if (key === 'noteText' || key === 'breakLabel') {
      announce(`${rowLabel(nextRow, scenes)} — Text updated to ${truncateAnnouncement(String((updates as Record<string, unknown>)[key] ?? '').trim() || 'blank')}.`, currentDocument);
    } else if (key === 'daybreakCallTime') {
      announce(`${rowLabel(row, scenes)} — Call time set to ${String((updates as Record<string, unknown>)[key] ?? '')}.`, currentDocument);
    }
  };

  const updateScene = (updates: Partial<Scene>) => {
    if (!scene) return;
    const processed = { ...updates } as Record<string, any>;
    let setCapitalized = false;
    let oldSet = '';
    if (typeof processed.set === 'string') {
      oldSet = scene.set;
      processed.set = processed.set.toUpperCase();
      if (processed.set !== oldSet) setCapitalized = true;
    }
    const entityKeys: string[] = [];
    for (const [key, val] of Object.entries(processed)) {
      if (key === 'id') continue;
      if (typeof val === 'string' && val.trim() && (ENTITY_KEYS.has(key) || key.startsWith('_cat_'))) {
        entityKeys.push(key);
        addNewElements(dispatch, queue, key, val, key === 'cast' ? (castMembers ?? []) : (breakdownElements?.[key] || []), customCategories);
      }
    }
    if (entityKeys.length > 0) {
      void linkGuard.tryCommitSceneEdit(scene, processed);
    } else {
      dispatch({ type: 'UPDATE_SCENE', payload: { id: scene.id, ...processed } });
    }
    if (setCapitalized && oldSet && oldSet.toUpperCase() === processed.set) {
      dispatch({ type: 'UPDATE_ELEMENT', payload: { category: 'set', id: oldSet, updates: { id: processed.set, name: processed.set } } });
    }
    const changedKey = Object.keys(processed).find(k => k !== 'pageCountDecimal');
    if (changedKey) {
      const rawValue = processed[changedKey];
      const value = truncateAnnouncement(String(rawValue ?? '').trim() || 'blank');
      announce(`${sceneFieldLabel(scene, fieldDisplayLabel(changedKey))} updated to ${value}.`, currentDocument);
    }
  };

  const updateEntityField = (field: string, val: string) => {
    if (!scene) return;
    updateScene({ [field]: val });
  };

  const inputClass = "text-inherit placeholder:text-inherit placeholder:opacity-50 bg-transparent w-full outline-none";

  const noteBreakPadPx = `${getNoteBreakPad(cellPaddingV ?? 6, ribbon?.length || 1)}px ${cellPaddingH ?? 6}px`;

  const hasViolations = sceneViolations && sceneViolations.length > 0;
  const violationTip = useHoverTip<HTMLSpanElement>();
  const [showViolationModal, setShowViolationModal] = useState(false);
  const violationTipPos = useRef({ x: 0, y: 0 });
  const sceneTipRef = useRef<HTMLDivElement>(null);
  const [sceneTipOffset, setSceneTipOffset] = useState(0);

  useLayoutEffect(() => {
    if (violationTip.show && sceneTipRef.current) {
      const r = sceneTipRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      let offset = 0;
      if (r.left < 8) offset = 8 - r.left;
      else if (r.right > vw - 8) offset = (vw - 8) - r.right;
      setSceneTipOffset(offset);
    } else {
      setSceneTipOffset(0);
    }
  }, [violationTip.show]);

  const hasNextViolations = nextSectionViolations && nextSectionViolations.length > 0;
  const nextViolationTip = useHoverTip<HTMLSpanElement>();
  const [showNextViolationModal, setShowNextViolationModal] = useState(false);
  const nextViolationTipPos = useRef({ x: 0, y: 0 });
  const nextTipRef = useRef<HTMLDivElement>(null);
  const [nextTipOffset, setNextTipOffset] = useState(0);

  useLayoutEffect(() => {
    if (nextViolationTip.show && nextTipRef.current) {
      const r = nextTipRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      let offset = 0;
      if (r.left < 8) offset = 8 - r.left;
      else if (r.right > vw - 8) offset = (vw - 8) - r.right;
      setNextTipOffset(offset);
    } else {
      setNextTipOffset(0);
    }
  }, [nextViolationTip.show]);
  const violationBadge = hasViolations ? (
    <>
      <span
        ref={violationTip.ref}
        data-testid="scene-violation-flag"
        className="absolute text-red-500 z-10 cursor-help block"
        style={{ top: 1, left: 2, lineHeight: 0 }}
        onMouseEnter={() => {
          if (violationTip.ref.current) {
            const r = violationTip.ref.current.getBoundingClientRect();
            violationTipPos.current = { x: r.left + r.width / 2, y: r.top };
          }
          violationTip.showTip();
        }}
        onMouseLeave={violationTip.hideTip}
        onClick={() => setShowViolationModal(true)}
      >
        <Flag className="w-2.5 h-2.5 fill-red-500 text-red-500" />
      </span>
      {violationTip.show && createPortal(
        <div ref={sceneTipRef} data-testid="violation-tooltip" className="fixed px-2.5 py-1.5 bg-zinc-900 text-white text-[10px] rounded shadow-xl leading-relaxed max-w-lg border border-white/20" style={{ left: violationTipPos.current.x, top: violationTipPos.current.y - 20, transform: `translate(calc(-50% + ${sceneTipOffset}px), -100%)`, zIndex: 99999 }}>
          <ViolationContent compact violations={sceneViolations} castMembers={castMembers ?? []} />
          <div className="absolute top-full -translate-x-1/2 -mt-px border-4 border-transparent border-t-zinc-900" style={{ left: `calc(50% - ${sceneTipOffset}px)` }} />
        </div>,
        portalTarget ?? document.body
      )}
      <ViolationModal
        open={showViolationModal}
        onClose={() => setShowViolationModal(false)}
        title={scene ? `Scene ${scene.sceneNumber} Violations` : 'Strip Violations'}
        subtitle={scene?.set || ''}
        violations={sceneViolations}
        castMembers={castMembers ?? []}
      />
    </>
  ) : null;

  const nextViolationBadge = hasNextViolations ? (
    <>
      <span
        ref={nextViolationTip.ref}
        data-testid="section-violation-flag"
        style={{ cursor: 'help', display: 'inline-flex', alignItems: 'center', gap: 2 }}
        onMouseEnter={() => {
          if (nextViolationTip.ref.current) {
            const r = nextViolationTip.ref.current.getBoundingClientRect();
            nextViolationTipPos.current = { x: r.left + r.width / 2, y: r.top };
          }
          nextViolationTip.showTip();
        }}
        onMouseLeave={nextViolationTip.hideTip}
        onClick={() => setShowNextViolationModal(true)}
      >
        <Flag className="w-2.5 h-2.5 fill-red-500 text-red-500" />
        <span style={{ fontSize: '8pt', fontWeight: 700, color: '#ef4444' }}>{nextSectionViolations!.length}</span>
      </span>
      {nextViolationTip.show && createPortal(
        <div ref={nextTipRef} data-testid="next-violation-tooltip" className="fixed px-2.5 py-1.5 bg-zinc-900 text-white text-[10px] rounded shadow-xl leading-relaxed max-w-lg border border-white/20" style={{ left: nextViolationTipPos.current.x, top: nextViolationTipPos.current.y - 20, transform: `translate(calc(-50% + ${nextTipOffset}px), -100%)`, zIndex: 99999 }}>
          <ViolationContent compact violations={nextSectionViolations!} castMembers={castMembers ?? []} />
          <div className="absolute top-full -translate-x-1/2 -mt-px border-4 border-transparent border-t-zinc-900" style={{ left: `calc(50% - ${nextTipOffset}px)` }} />
        </div>,
        portalTarget ?? document.body
      )}
      <ViolationModal
        open={showNextViolationModal}
        onClose={() => setShowNextViolationModal(false)}
        title="Section Violations"
        violations={nextSectionViolations!}
        castMembers={castMembers ?? []}
      />
    </>
  ) : null;

  const fmt = (prefix: string | undefined, val: string, suffix: string | undefined) =>
    formatCellText(prefix, val, suffix);

  const elapsedCaption = formatElapsedCaption(row);

  const alignTextClass = (cell: RibbonCell) => cell.align === 'right' ? 'text-right' : cell.align === 'left' ? 'text-left' : 'text-center';

  const cellFont = (cell: RibbonCell): React.CSSProperties => {
    const ts = ribCellTextSize(textSize, cell);
    return ts !== undefined ? { fontSize: `${ts}px`, lineHeight: 1.1 } : { fontSize: '8pt', lineHeight: 1.1 };
  };

  const nb = getNoteBannerColors(palette);
  const sel = getSelectedStripColors(palette);

  const renderCellContent = (cell: RibbonCell, ci?: number) => {
    const { field, align, prefix, suffix, wrap, overflowVisible, id: cellId } = cell;
    const a = align || 'left';
    if (!field) {
      return <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', borderBottom: '1px solid #000' }} />;
    }
    const val = sceneData ? getFieldValue(field, sceneData) : getFieldValueFromSample(field);
    const displayText = `${prefix || ''}${val}${suffix || ''}`;
    const fieldAriaLabel = scene ? sceneFieldLabel(scene, fieldDisplayLabel(field)) : (fieldLabels[field] || field);

    if (field === 'intExt') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, textTransform: 'uppercase', borderBottom: '1px solid #000', overflow: 'hidden' }}>
          <SelectDropdown
            value={scene!.intExt}
            onChange={val => updateScene({intExt: val as any})}
            options={getIntExtOptions(palette)}
            allowFreeText={false}
            ariaLabel={fieldAriaLabel}
            className="text-left w-full"
            readOnly={!isEditable}
            style={cellFont(cell)}
          />
        </td>
      );
    }
    if (field === 'dayNight') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, textTransform: 'uppercase', borderBottom: '1px solid #000', overflow: 'hidden' }}>
          <SelectDropdown
            value={scene!.dayNight}
            onChange={val => updateScene({dayNight: val as any})}
            options={getDayNightOptions(palette)}
            allowFreeText={false}
            ariaLabel={fieldAriaLabel}
            className="text-left w-full"
            readOnly={!isEditable}
            style={cellFont(cell)}
          />
        </td>
      );
    }
    if (field === 'cast') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
          <EntityDropdown
            value={scene!.cast}
            onChange={val => updateScene({cast: val})}
            className="text-left w-full text-xs"
            readOnly={!isEditable}
            mode="multi"
            ariaLabel={fieldAriaLabel}
            placeholder="Cast"
            displayMode="id"
            items={castItems}
            anchoredKeys={anchoredByCategory.get('cast')}
          />
        </td>
      );
    }
    if (field === 'pageCount') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
          {isEditable ? (
            <CellInput
              value={scene!.pageCount}
              prefix={prefix}
              suffix={suffix || 'pgs'}
              ariaLabel={fieldAriaLabel}
              onChange={val => {
                if (val === '') { updateScene({ pageCount: '', pageCountDecimal: 0 }); } else { const decimal = parsePageCount(val); updateScene({ pageCount: formatPageCount(decimal), pageCountDecimal: decimal }); }
              }}
              className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`}
              readOnly={!isEditable}
              style={cellFont(cell)}
            />
          ) : (
            <span className={inputClass} style={{ ...cellFont(cell), whiteSpace: overflowVisible ? 'nowrap' : wrap ? 'normal' : 'nowrap', overflow: overflowVisible || wrap ? 'visible' : 'hidden', textOverflow: overflowVisible || wrap ? undefined : 'ellipsis', display: 'block' }}>
              {prefix}{val}{suffix || ' pgs'}
            </span>
          )}
        </td>
      );
    }
    if (field === 'duration') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
          {isTouchMode ? (
            <DurationKeypad
              value={row.estimatedDuration || 0}
              onChange={val => updateRow({estimatedDuration: val})}
              display={row.estimatedDuration === 0 ? '↑' : formatDuration(row.estimatedDuration || 0)}
              className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`}
              autoFocus={focusedRowId === row.id}
              onOpen={() => onRowNavigate?.(row.id)}
              sceneNumber={scene?.sceneNumber}
              pageCount={scene?.pageCount}
              ariaLabel={fieldAriaLabel}
            />
          ) : (
            <CellInput
              value={row.estimatedDuration === 0 ? '↑' : formatDuration(row.estimatedDuration || 0)}
              onChange={val => updateRow({estimatedDuration: parseDuration(val)})}
              clearOnType
              col="duration"
              ariaLabel={fieldAriaLabel}
              className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`}
              autoFocus={focusedRowId === row.id}
              onRowNavigate={onRowNavigate}
            />
          )}
        </td>
      );
    }
    if (field === 'sceneNumber') {
      return (
        <td key={cellId} data-ribbon-field={field} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden', position: 'relative' }}>
          <CellInput
            value={scene!.sceneNumber}
            prefix={prefix}
            suffix={suffix}
            ariaLabel={fieldAriaLabel}
            onChange={val => updateScene({sceneNumber: val})}
            className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`}
            readOnly={!isEditable}
            style={cellFont(cell)}
          />
          {violationBadge}
        </td>
      );
    }
    if (field === 'text') {
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
          <span style={{ ...cellFont(cell), whiteSpace: wrap ? 'normal' : 'nowrap' }}>{cell.textContent || ''}</span>
        </td>
      );
    }
    if (scene && ENTITY_FIELDS.has(field)) {
      const v = ((scene as any)[field] as string) || '';
      const entityItems = entityItemsMap[field] || [];
      return (
        <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
          <EntityDropdown value={v} onChange={val => updateEntityField(field, val)} items={entityItems} mode={isMultiValue(field, customCategories) ? 'multi' : 'single'} uppercase={field === 'set'} keepAlphabetical={field === 'set'} ariaLabel={fieldAriaLabel} className="text-left w-full text-xs" readOnly={!isEditable} placeholder={fieldLabels[field] || field} anchoredKeys={anchoredByCategory.get(field)} />
        </td>
      );
    }
    // Generic text field (description, notes, props, etc.)
    return (
      <td key={cellId} style={{ width: `10%`, padding: '3pt 1pt', verticalAlign: 'top', textAlign: a as any, borderBottom: '1px solid #000', overflow: 'hidden' }}>
        <CellInput
          value={displayText}
          ariaLabel={fieldAriaLabel}
          onChange={val => updateScene({[field]: val})}
          className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`}
          readOnly={!isEditable}
          style={cellFont(cell)}
          placeholder={fieldLabels[field] || field}
        />
      </td>
    );
  };
  const cellFlexBase = (cell: RibbonCell, span = 1) => getRibbonCellBaseStyle(cell, cellPaddingV, cellPaddingH, span, ribCellTextSize(textSize, cell));

  const ENTITY_FIELDS = useMemo(() => {
    const hiddenSet = new Set(hiddenCategories || []);
    const fields = new Set([
      'set', 'backgroundActors', 'stunts', 'vehicles', 'props', 'wardrobe', 'makeup', 'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept',
      ...(customCategories || []).map(c => c.key),
    ]);
    for (const h of hiddenSet) fields.delete(h);
    return fields;
  }, [customCategories, hiddenCategories]);

  const fieldLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const [key, def] of Object.entries(FIELD_MAP)) labels[key] = def.label;
    for (const c of customCategories || []) labels[c.key] = c.label;
    return labels;
  }, [customCategories]);

  const entityItemsMap = useMemo(() => {
    const map: Record<string, { id: string; name: string; boardId?: string }[]> = {};
    for (const field of ENTITY_FIELDS) {
      const sceneValues = collectDistinctFieldItems(scenes as unknown as Record<string, unknown>[], field, customCategories);
      const stored = breakdownElements?.[field] || [];
      const boardIds = new Map<string, string>();
      for (const e of stored) boardIds.set((e.name || e.id).toUpperCase(), boardIdOf(e, field));
      const seen = new Set<string>();
      const items: { id: string; name: string; boardId?: string }[] = [];
      for (const e of stored) {
        const key = (e.name || e.id).toUpperCase();
        if (key && !seen.has(key)) { items.push({ id: e.id, name: e.name, boardId: boardIdOf(e, field) }); seen.add(key); }
      }
      for (const v of sceneValues) {
        const key = v.toUpperCase();
        if (!seen.has(key)) { items.push({ id: v, name: v, boardId: boardIds.get(key) }); seen.add(key); }
      }
      map[field] = items;
    }
    return map;
  }, [scenes, breakdownElements, customCategories]);

  const castItems = useMemo(() => {
    const sceneValues = [...new Set(scenes.map(s => s.cast || '').filter(Boolean).flatMap(v => v.split(',').map(x => x.trim())))] as string[];
    const stored = castMembers ?? [];
    const seen = new Set<string>();
    const items: { id: string; name: string }[] = [];
    for (const e of stored) {
      if (e.id && !seen.has(e.id)) { items.push(e); seen.add(e.id); }
    }
    for (const v of sceneValues) {
      if (!seen.has(v)) { items.push({ id: v, name: '' }); seen.add(v); }
    }
    return items;
  }, [scenes, castMembers]);

  const renderCellFlex = (cell: RibbonCell, isLast: boolean, isLastRow: boolean, textColor: string, col?: number, gRow?: number, vSpan?: number, hSpan?: number) => {
    const { field, align, prefix, suffix, wrap, overflowVisible, id: cellId } = cell;
    const a = align || 'left';
    const span = vSpan || 1;
    const style: React.CSSProperties = {
      ...cellFlexBase(cell, span),
      textAlign: a as any,
      ...getCellBorderProps(cellBorders, textColor, isLast, isLastRow),
    };
    if (col !== undefined && gRow !== undefined) {
      style.gridColumn = (hSpan && hSpan > 1) ? `${col + 1} / span ${hSpan}` : col + 1;
      style.gridRow = span > 1 ? `${gRow + 2} / span ${span}` : gRow + 2;
    }
    if (!field) return <div key={cellId} style={style} />;

    const val = sceneData ? getFieldValue(field, sceneData) : getFieldValueFromSample(field);
    const fieldLabel = fieldLabels[field] || field;
    const fieldAriaLabel = scene ? sceneFieldLabel(scene, fieldDisplayLabel(field)) : fieldLabel;
    const emptyStyle: React.CSSProperties = { fontStyle: 'italic' };

    if (field === 'intExt') {
      const v = scene!.intExt || '';
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isEditable ? (
            <SelectDropdown autoFocus={focusField === field} onTabExit={(el) => advanceRibbonFocus(el, onRowNavigate)} value={v} onChange={val => updateScene({intExt: val as any})} options={getIntExtOptions(palette)} allowFreeText={false} ariaLabel={fieldAriaLabel} className="text-left w-full" readOnly={!isEditable} placeholder={fieldLabel} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} style={!v ? emptyStyle : undefined}>{v ? fmt(prefix, v, suffix) : fieldLabel}</RibbonCellText>
          )}
        </div>
      );
    }
    if (field === 'dayNight') {
      const v = scene!.dayNight || '';
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isEditable ? (
            <SelectDropdown autoFocus={focusField === field} onTabExit={(el) => advanceRibbonFocus(el, onRowNavigate)} value={v} onChange={val => updateScene({dayNight: val as any})} options={getDayNightOptions(palette)} allowFreeText={false} ariaLabel={fieldAriaLabel} className="text-left w-full" readOnly={!isEditable} placeholder={fieldLabel} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} style={!v ? emptyStyle : undefined}>{v ? fmt(prefix, v, suffix) : fieldLabel}</RibbonCellText>
          )}
        </div>
      );
    }
    if (field === 'cast') {
      const v = scene!.cast || '';
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isEditable ? (
            <EntityDropdown autoFocus={focusField === field} defaultOpen={focusField === field} onTabExit={(el) => advanceRibbonFocus(el, onRowNavigate)} value={v} onChange={val => updateScene({cast: val})} items={castItems} className="text-left w-full" readOnly={!isEditable} mode="multi" ariaLabel={fieldAriaLabel} placeholder="Cast" displayMode="id" anchoredKeys={anchoredByCategory.get('cast')} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} style={!v ? emptyStyle : undefined}>{v ? fmt(prefix, v, suffix) : fieldLabel}</RibbonCellText>
          )}
        </div>
      );
    }
    if (field === 'pageCount') {
      const displayText = fmt(prefix, val, suffix || 'pgs');
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isEditable ? (
            <CellInput autoFocus={focusField === field} value={scene!.pageCount} prefix={prefix} suffix={suffix || 'pgs'} ariaLabel={fieldAriaLabel} onChange={val => { if (val === '') { updateScene({ pageCount: '', pageCountDecimal: 0 }); } else { const decimal = parsePageCount(val); updateScene({ pageCount: formatPageCount(decimal), pageCountDecimal: decimal }); } }} className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`} readOnly={!isEditable} placeholder={fieldLabel} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} className={inputClass} style={!val ? emptyStyle : undefined}>{val ? displayText : fieldLabel}</RibbonCellText>
          )}
        </div>
      );
    }
    if (field === 'duration') {
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isTouchMode ? (
              <DurationKeypad 
                value={row.estimatedDuration || 0} 
                onChange={val => updateRow({estimatedDuration: val})} 
                display={row.estimatedDuration === 0 ? '↑' : formatDuration(row.estimatedDuration || 0)} 
                className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`} 
                autoFocus={focusField === field || focusedRowId === row.id} 
                onOpen={() => onRowNavigate?.(row.id)}
                sceneNumber={scene?.sceneNumber}
                pageCount={scene?.pageCount}
                ariaLabel={fieldAriaLabel}
              />
            ) : (
              <CellInput 
                value={row.estimatedDuration === 0 ? '↑' : formatDuration(row.estimatedDuration || 0)} 
                onChange={val => updateRow({estimatedDuration: parseDuration(val)})} 
                clearOnType
                col="duration"
                ariaLabel={fieldAriaLabel}
                className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`} 
                autoFocus={focusField === field || focusedRowId === row.id} 
                onRowNavigate={onRowNavigate}
              />
            )}
        </div>
      );
    }
    if (field === 'sceneNumber') {
      const sv = scene!.sceneNumber || '';
      const displayText = fmt(prefix, sv, suffix);
      return (
        <div key={cellId} data-ribbon-field={field} style={{ ...style, position: 'relative' }}>
          {isEditable ? (
            <CellInput autoFocus={focusField === field} value={sv} prefix={prefix} suffix={suffix} ariaLabel={fieldAriaLabel} onChange={val => updateScene({sceneNumber: val})} className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`} readOnly={!isEditable} placeholder={fieldLabel} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} className={inputClass} style={!sv ? emptyStyle : undefined}>{sv ? displayText : fieldLabel}</RibbonCellText>
          )}
          {violationBadge}
        </div>
      );
    }
    if (field === 'text') {
      return (
        <div key={cellId} style={style}>
          <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize}>{cell.textContent || ''}</RibbonCellText>
        </div>
      );
    }
    if (field === 'callTime') {
      return (
        <div key={cellId} style={style}>
          <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize}>{fmt(prefix, val, suffix)}</RibbonCellText>
        </div>
      );
    }
    if (scene && ENTITY_FIELDS.has(field)) {
      const v = ((scene as any)[field] as string) || '';
      const entityItems = entityItemsMap[field] || [];
      return (
        <div key={cellId} data-ribbon-field={field} style={style}>
          {isEditable ? (
            <EntityDropdown autoFocus={focusField === field} defaultOpen={focusField === field} onTabExit={(el) => advanceRibbonFocus(el, onRowNavigate)} value={v} onChange={val => updateScene({[field]: val})} items={entityItems} mode={isMultiValue(field, customCategories) ? 'multi' : 'single'} uppercase={field === 'set'} keepAlphabetical={field === 'set'} ariaLabel={fieldAriaLabel} className="text-left w-full" readOnly={!isEditable} placeholder={fieldLabel} anchoredKeys={anchoredByCategory.get(field)} />
          ) : (
            <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} style={!v ? emptyStyle : undefined}>{v ? fmt(prefix, v, suffix) : fieldLabel}</RibbonCellText>
          )}
        </div>
      );
    }
    const displayText = fmt(prefix, val, suffix);
    return (
      <div key={cellId} data-ribbon-field={field} style={style}>
        {isEditable ? (
          <CellInput autoFocus={focusField === field} onRowNavigate={onRowNavigate} value={val} prefix={prefix} suffix={suffix} ariaLabel={fieldAriaLabel} onChange={val => updateScene({[field]: val})} className={`${inputClass} ${a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left'}`} readOnly={!isEditable} placeholder={fieldLabels[field] || field} multiline={!!wrap} />
        ) : (
          <RibbonCellText cell={cell} span={span || 1} cellPadding={cellPaddingV} textSize={textSize} style={!val ? emptyStyle : undefined}>{val ? displayText : fieldLabel}</RibbonCellText>
        )}
      </div>
    );
  };

  const ctx: RowRenderCtx = {
    isSelected, isFaded, isCompact, focusedRowId, onRowNavigate, ribbon, colWidths,
    cellPaddingV, cellPaddingH, textSize, edgePadding, cellBorders, nextDaybreakCallTime,
    onUpdateNextDaybreak, nextDateStr, textEditingEnabled: isEditable,
    palette: palette,
    customCategories,
    nb, sel,
    sceneData, updateRow, updateScene, updateEntityField,
    inputClass, noteBreakPadPx, fmt, elapsedCaption, alignTextClass, isTouchMode,
    violationBadge, nextViolationBadge,
    renderCellContent, renderCellFlex,
    ENTITY_FIELDS, fieldLabels, entityItemsMap, castItems,
    rowAriaLabel: rowLabel(row, scenes),
  };

  if (row.type === 'NOTE') return <SortableRowNote row={row} ctx={ctx} />;
  if (row.type === 'BREAK') return <SortableRowBreak row={row} ctx={ctx} />;
  if (row.type === 'DAYBREAK') return <SortableRowDaybreak row={row} ctx={ctx} />;
  if (row.type === 'SCENE') return <SortableRowScene row={row} scene={scene} ctx={ctx} />;
  return null;
}, sortableRowPropsEqual);

const sortableRibbonPropsEqual = (a: any, b: any) => {
  if (a.row !== b.row) return false;
  if (a.scene !== b.scene) return false;
  if (a.isOverlay !== b.isOverlay || a.isSelected !== b.isSelected || a.isFaded !== b.isFaded) return false;
  if (a.ghost !== b.ghost || a.heldBy !== b.heldBy) return false;
  if (a.isCompact !== b.isCompact || a.isEditable !== b.isEditable) return false;
  if (a.focusField !== b.focusField) return false;
  if (a.sceneViolations !== b.sceneViolations) return false;
  if (a.sectionViolations !== b.sectionViolations || a.nextSectionViolations !== b.nextSectionViolations) return false;
  if (a.focusedRowId !== b.focusedRowId) return false;
  if (a.ribbon !== b.ribbon || a.colWidths !== b.colWidths) return false;
  if (a.cellPaddingV !== b.cellPaddingV || a.cellPaddingH !== b.cellPaddingH) return false;
  if (a.textSize !== b.textSize) return false;
  if (a.edgePadding !== b.edgePadding || a.cellBorders !== b.cellBorders) return false;
  if (a.nextDaybreakCallTime !== b.nextDaybreakCallTime) return false;
  if (a.nextDateStr !== b.nextDateStr) return false;
  if (a.readOnly !== b.readOnly) return false;
  if (a.dispatch !== b.dispatch) return false;
  if (a.activeVersionId !== b.activeVersionId) return false;
  if (a.palette !== b.palette || a.castMembers !== b.castMembers) return false;
  if (a.breakdownElements !== b.breakdownElements || a.customCategories !== b.customCategories) return false;
  if (a.elementLinks !== b.elementLinks) return false;
  if (a.hiddenCategories !== b.hiddenCategories) return false;
  return true;
};

export const SortableRibbon = React.memo(({
  row, scenes, scene, isOverlay, isSelected, isFaded, onSelectToggle, isCompact, isEditable, focusField, sceneViolations, sectionViolations, nextSectionViolations, focusedRowId, onDoubleClick, onRowNavigate, ribbon, colWidths, cellPaddingV, cellPaddingH, textSize, edgePadding, cellBorders, nextDaybreakCallTime, onUpdateNextDaybreak, nextDateStr, readOnly, dispatch, activeVersionId, palette, castMembers, breakdownElements, customCategories, hiddenCategories, elementLinks, ghost, heldBy,
}: {
  row: ComputedRowInput,
  scenes: Scene[],
  scene?: Scene | null,
  isOverlay?: boolean,
  /** Static non-interactive render (roadmap 235 remote drag ghosts): no
   *  sortable registration, no listeners, no editing — visual only. */
  ghost?: boolean,
  /** The peer currently holding this row (roadmap 235) — renders the "held"
   *  ring in their colour and refuses to be picked up. */
  heldBy?: PresenceHeldItem | null,
  isSelected?: boolean,
  isFaded?: boolean,
  onSelectToggle?: (e: React.MouseEvent) => void,
  isCompact?: boolean,
  isEditable?: boolean,
  focusField?: string | null,
  sceneViolations?: RuleViolation[],
  sectionViolations?: RuleViolation[],
  nextSectionViolations?: RuleViolation[],
  focusedRowId?: string | null,
  onDoubleClick?: (id: string, shiftKey?: boolean) => void,
  onRowNavigate?: (rowId: string) => void,
  ribbon?: RibbonRow[],
  colWidths?: number[],
  cellPaddingV?: number,
  cellPaddingH?: number,
  textSize?: number,
  edgePadding?: number,
  cellBorders?: CellBorders,
  nextDaybreakCallTime?: string,
  onUpdateNextDaybreak?: (val: string) => void,
  nextDateStr?: string,
  readOnly?: boolean,
  dispatch: (a: any) => void,
  activeVersionId?: string,
  palette?: SceneColorPalette,
  castMembers?: ProjectElement[],
  breakdownElements?: Record<string, ProjectElement[]>,
  customCategories?: CustomCategoryDef[],
  hiddenCategories?: string[],
  elementLinks?: Link[],
}) => {
  // The static (non-interactive) row content — shared by the read-only path
  // and the remote drag ghost so the visual can never drift between them.
  const staticContent = (
    <SortableRowContent
      row={row}
      scenes={scenes}
      scene={scene}
      isSelected={false}
      isFaded={false}
      isCompact={false}
      isEditable={false}
      focusField={null}
      sceneViolations={sceneViolations}
      sectionViolations={sectionViolations}
      nextSectionViolations={nextSectionViolations}
      focusedRowId={null}
      onRowNavigate={onRowNavigate}
      ribbon={ribbon}
      colWidths={colWidths}
      cellPaddingV={cellPaddingV}
      cellPaddingH={cellPaddingH}
      textSize={textSize}
      edgePadding={edgePadding}
      cellBorders={cellBorders}
      nextDaybreakCallTime={nextDaybreakCallTime}
      onUpdateNextDaybreak={onUpdateNextDaybreak}
      nextDateStr={nextDateStr}
      dispatch={dispatch}
      activeVersionId={activeVersionId}
      palette={palette}
      castMembers={castMembers}
      breakdownElements={breakdownElements}
      customCategories={customCategories}
      hiddenCategories={hiddenCategories}
      elementLinks={elementLinks}
    />
  );

  if (readOnly) return staticContent;

  if (ghost) {
    return (
      <div
        data-row-id={row.id}
        data-container-id={row.containerId}
        className="group relative shrink-0 outline-none border-b-[2px] border-black pointer-events-none select-none scale-[1.02] shadow-2xl ring-2 ring-black"
      >
        {staticContent}
      </div>
    );
  }

  const ctrlOrCmdHeld = useAddMode();

  const held = heldBy ?? null;

  const {
    listeners,
    setNodeRef,
    transform,
    isDragging,
  } = useSortable({
    id: row.id,
    disabled: row.pinned || !!held,
    data: { type: 'ROW', row }
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging && !isOverlay ? 0.3 : undefined,
    // "Held by a peer" (roadmap 235): their-colour ring + a slight dim; the
    // item stays readable (selecting, scrolling and field edits stay allowed)
    // but refuses to be picked up until the peer's drag ends.
    ...(held ? { boxShadow: `inset 0 0 0 2px ${avatarColor(held.userId)}`, opacity: 0.6 } : {}),
    userSelect: 'none' as const,
    WebkitUserSelect: 'none' as const,
    WebkitTouchCallout: 'none' as const,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(ctrlOrCmdHeld ? {} : listeners)}
      onClick={onSelectToggle}
      onDoubleClick={(e) => onDoubleClick?.(row.id, e.shiftKey)}
      data-row-id={row.id}
      data-container-id={row.containerId}
      data-held-by={held ? held.userId : undefined}
      title={held ? `${held.name} is moving this` : undefined}
      className={`group relative transition-colors shrink-0 outline-none border-b-[2px] border-black ${isOverlay ? 'scale-[1.02] shadow-2xl cursor-grabbing ring-2 ring-black' : ''} ${isSelected && !isFaded ? 'z-10' : ''} ${isFaded ? 'opacity-30' : ''} ${!isEditable && !isOverlay && !held ? 'cursor-grab' : ''} ${held ? 'cursor-not-allowed' : ''}`}
    >
      <SortableRowContent
        row={row}
        scenes={scenes}
        scene={scene}
        isSelected={isSelected}
        isFaded={isFaded}
        isCompact={isCompact}
        isEditable={isEditable}
        focusField={focusField}
        sceneViolations={sceneViolations}
        sectionViolations={sectionViolations}
        nextSectionViolations={nextSectionViolations}
        focusedRowId={focusedRowId}
        onRowNavigate={onRowNavigate}
        ribbon={ribbon}
        colWidths={colWidths}
        cellPaddingV={cellPaddingV}
        cellPaddingH={cellPaddingH}
        textSize={textSize}
        edgePadding={edgePadding}
        cellBorders={cellBorders}
        nextDaybreakCallTime={nextDaybreakCallTime}
        onUpdateNextDaybreak={onUpdateNextDaybreak}
        nextDateStr={nextDateStr}
        dispatch={dispatch}
        activeVersionId={activeVersionId}
        palette={palette}
        castMembers={castMembers}
        breakdownElements={breakdownElements}
        customCategories={customCategories}
        hiddenCategories={hiddenCategories}
        elementLinks={elementLinks}
      />
    </div>
  );
}, sortableRibbonPropsEqual);
