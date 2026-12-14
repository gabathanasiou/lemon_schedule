import React from 'react';
import { useDroppable, useDraggable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useProject } from '../../store';
import { ScheduleRow, Scene, RuleViolation, SceneColorPalette, NonShootDate } from '../../types';
import { getDayHeaderColors, getSelectedStripColors } from '../../lib/ribbonUtils';
import { ensureReadableText } from '../../lib/contrast';
import { ViolationTooltip } from '../ViolationTooltip';
import { getTravelHoldGroups, isAllKeys, resolveElementName } from '../../lib/nonShootHelpers';
import { getLabel, DEFAULT_CATEGORY_LABELS } from '../../lib/categories';
import { Flag, Plane, Pause } from 'lucide-react';
import { SceneCard, SceneCardContent } from './SceneCard';
import { DayDropState, formatFullDate } from './calendarUtils';
import { DayTypeVisual, dayTypeTextColor } from '../../lib/dayTypes';
import { DayStatusBadges } from './DayStatusBadges';
import { avatarColor } from '../../lib/avatarIdentity';
import { dayDragItemId, type PresenceHeldItem } from '../../lib/supabase/presence';

export const DayCell: React.FC<{
  dateKey: string; date: Date; isToday: boolean;
  rows: ScheduleRow[]; scenes: Scene[]; displayField: string;
  violations: RuleViolation[];
  sceneViolationMap: Map<string, RuleViolation[]>;
  onContextMenu?: (e: React.MouseEvent, dateKey: string) => void;
  nonShootStatus?: string;
  dayTypeVisual?: DayTypeVisual | null;
  travelHoldEntry?: NonShootDate;
  onEditTravelHold?: (dateKey: string) => void;
  /** Single click/tap on a production day header selects it (like a strip). */
  onSelectDayHeader?: (dateKey: string) => void;
  /** Clicking the header's violation flag opens the day modal on Conflicts. */
  onOpenViolations?: (dateKey: string) => void;
  sectionIndex?: number;
  sectionLabel?: string;
  selectedIds?: Set<string>;
  /** Keyboard day-header selection: non-geometric outline (no layout change). */
  isHeaderSelected?: boolean;
  activeDragIds?: Set<string>;
  onRowClick?: (id: string, e: React.MouseEvent) => void;
  insertBeforeId?: string | null;
  activeDragRow?: ScheduleRow | null;
  activeDragRows?: ScheduleRow[];
  activeRowId?: string | null;
  onRowDoubleClick?: (id: string) => void;
  onRowContextMenu?: (e: React.MouseEvent) => void;
  onBodyContextMenu?: (e: React.MouseEvent, targetRowId: string) => void;
  bodyTargetRowId?: string | null;
  palette?: SceneColorPalette;
  activeDragDay?: number | null;
  dropState?: DayDropState;
  flashColor?: 'a' | 'b';
  /** Live peer-held items (roadmap 235): item id → holder; the day header's
   *  claim marker (`dayDragItemId`) locks a whole-day drag. */
  heldBy?: Map<string, PresenceHeldItem>;
}> = ({ dateKey, date, isToday, rows, scenes, displayField, violations, sceneViolationMap, onContextMenu, nonShootStatus, dayTypeVisual, travelHoldEntry, onEditTravelHold, onSelectDayHeader, onOpenViolations, sectionIndex, sectionLabel, selectedIds, isHeaderSelected, activeDragIds, onRowClick, insertBeforeId, activeDragRow, activeDragRows = [], activeRowId, onRowDoubleClick, onRowContextMenu, onBodyContextMenu, bodyTargetRowId, palette, activeDragDay, dropState, flashColor, heldBy }) => {
  const { locked, state } = useProject();
  const project = state.present;
  const { setNodeRef, isOver } = useDroppable({
    id: `day-${dateKey}`,
    data: { type: 'DAY_CELL', date: dateKey, sectionIndex },
  });

  const dayHeld = (sectionIndex != null ? heldBy?.get(dayDragItemId(sectionIndex)) : undefined) ?? null;

  const { setNodeRef: setDragRef, listeners: dragListeners, isDragging } = useDraggable({
    id: `day-section-${sectionIndex ?? -1}`,
    data: { type: 'DAY', sectionIndex },
    disabled: !sectionLabel || locked || !!dayHeld,
  });

  const { setNodeRef: setEndRef } = useDroppable({
    id: `end-${dateKey}`,
    data: { type: 'STRIP_END', date: dateKey, sectionIndex },
    disabled: !!nonShootStatus,
  });

  const bodyRef = React.useRef<HTMLDivElement>(null);
  const headerPointerStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const headerJustDraggedRef = React.useRef(false);
  const [scrollMask, setScrollMask] = React.useState('none');
  const checkScroll = React.useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const atTop = el.scrollTop <= 2;
    const atBottom = el.scrollTop >= el.scrollHeight - el.clientHeight - 2;
    if (atTop && atBottom) setScrollMask('none');
    else if (atTop) setScrollMask('linear-gradient(to top, transparent, black 12px)');
    else if (atBottom) setScrollMask('linear-gradient(to bottom, transparent, black 12px)');
    else setScrollMask('linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)');
  }, []);
  React.useEffect(() => {
    checkScroll();
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(checkScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [checkScroll, rows.length]);

  const visual = dayTypeVisual || null;
  const statusBg = nonShootStatus
    ? (visual?.color ? undefined : nonShootStatus === 'hold' ? 'bg-red-50' : nonShootStatus === 'travel' ? 'bg-purple-50' : 'bg-[var(--ui-card-band)]')
    : '';
  const statusBgStyle = visual?.color ? { background: `${visual.color}1A` } : undefined;
  const hdr = getDayHeaderColors(palette);
  const sel = getSelectedStripColors(palette);
  const selectedHeaderStyle = isHeaderSelected
    ? { background: sel.background, color: ensureReadableText(sel.background, sel.color) }
    : undefined;
  const statusHeaderStyle = visual?.color ? { background: visual.color, color: dayTypeTextColor(visual.color) } : undefined;
  const headerColor = statusHeaderStyle ? ''
    : nonShootStatus === 'hold' ? 'bg-red-600 text-white'
    : nonShootStatus === 'travel' ? 'bg-purple-600 text-white'
    : nonShootStatus === 'holiday' ? 'bg-[var(--ui-border-strong)] text-[color:var(--ui-text-strong)]'
    : sectionLabel ? ''
    : 'bg-[var(--ui-card-count-bg)] text-[color:var(--ui-text)]';
  const headerStyle = selectedHeaderStyle || statusHeaderStyle || (sectionLabel && !nonShootStatus ? { background: hdr.background, color: hdr.color } : undefined);

  const headerLabel = visual ? visual.label.toUpperCase() : sectionLabel || '';

  const isNonShoot = !!nonShootStatus;
  const isWorking = sectionIndex != null;

  const drop = dropState && dropState.sectionIndex === sectionIndex ? dropState : null;

  return (
    <div ref={setNodeRef} data-date-key={dateKey}
      className={`min-h-[80px] h-full border-r flex flex-col relative
        ${!isWorking && !nonShootStatus ? 'border-b border-dashed border-[color:var(--ui-border)]' : 'border-b border-[color:var(--ui-border)]'}
        ${!isWorking && !nonShootStatus ? 'bg-[var(--ui-card-bg)] text-[color:var(--ui-text-muted)]' : statusBg || 'bg-[var(--ui-card-bg)]'}
        ${!drop && isOver && !isNonShoot ? '!bg-blue-50' : ''}`}
      style={statusBgStyle}
    >
        {drop?.zone === 'insert' && drop.side === 'before' && (
          <div className="absolute inset-y-0 left-0 w-[4px] bg-blue-500 z-30 pointer-events-none" />
        )}
        {drop?.zone === 'insert' && drop.side === 'after' && (
          <div className="absolute inset-y-0 right-0 w-[4px] bg-blue-500 z-30 pointer-events-none" />
        )}
        {drop?.zone === 'swap' && (
          <div className="absolute inset-0 z-20 pointer-events-none border-2 border-blue-600 bg-blue-500/20" />
        )}
        {flashColor && (
          <div className={`absolute inset-0 z-30 pointer-events-none ${flashColor === 'a' ? 'cal-day-flash' : 'cal-day-flash-b'}`} />
        )}
        <div
          ref={setDragRef}
          {...dragListeners}
          data-no-longpress
          onPointerDownCapture={(e) => {
            headerPointerStartRef.current = { x: e.clientX, y: e.clientY };
            headerJustDraggedRef.current = false;
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (headerJustDraggedRef.current) return;
            onEditTravelHold?.(dateKey);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const start = headerPointerStartRef.current;
            headerPointerStartRef.current = null;
            const hasClickCoords = e.clientX !== 0 || e.clientY !== 0;
            const moved = !!start && hasClickCoords && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5;
            if (moved || isDragging) {
              headerJustDraggedRef.current = true;
              return;
            }
            onSelectDayHeader?.(dateKey);
          }}
          onContextMenu={(e) => { e.preventDefault(); onContextMenu?.(e, dateKey); }}
          style={{
            cursor: sectionLabel ? (dayHeld ? 'not-allowed' : 'grab') : 'default',
            opacity: isDragging ? 0.4 : dayHeld ? 0.6 : 1,
            ...(dayHeld ? { boxShadow: `inset 0 0 0 2px ${avatarColor(dayHeld.userId)}` } : {}),
            ...headerStyle,
          }}
          data-day-header
          data-day-header-selected={isHeaderSelected ? 'true' : undefined}
          data-section-index={sectionIndex ?? undefined}
          data-held-by={dayHeld ? dayHeld.userId : undefined}
          title={dayHeld ? `${dayHeld.name} is moving this day` : undefined}
          className={`relative flex items-center justify-between mx-0.5 my-0.5 px-1.5 py-1 select-none min-h-[34px] ${headerColor} ${isToday ? 'ring-2 ring-blue-400' : ''}`}
        >
          <DayStatusBadges
            travelHoldEntry={travelHoldEntry}
            project={project}
            onEdit={onEditTravelHold}
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none leading-none gap-[3px]">
            <span className="text-[8px] font-semibold uppercase tracking-wider whitespace-nowrap">{formatFullDate(date)}</span>
            {headerLabel && (
              <span className="text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">{headerLabel}</span>
            )}
          </div>
        <span className="w-5 shrink-0 flex justify-end items-center">
          {violations.length > 0 && (
            <span
              data-day-violations-trigger=""
              className="inline-flex items-center"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); e.preventDefault(); onOpenViolations?.(dateKey); }}
              onDoubleClick={(e) => { e.stopPropagation(); }}
            >
              <ViolationTooltip violations={violations}>
                <Flag className="w-2.5 h-2.5 fill-red-400 shrink-0 text-red-400" />
              </ViolationTooltip>
            </span>
          )}
        </span>
        </div>
      <div ref={bodyRef} onScroll={checkScroll} className="flex-1 overflow-y-auto overscroll-contain min-h-0 mx-0.5" style={{ WebkitMaskImage: scrollMask, maskImage: scrollMask }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('[data-row-id]')) return;
          if (!bodyTargetRowId) return;
          e.preventDefault();
          onBodyContextMenu?.(e, bodyTargetRowId);
        }}
      >
        {(nonShootStatus === 'hold' || nonShootStatus === 'travel') && (
          (() => {
            const kind = nonShootStatus === 'travel' ? 'travel' : 'hold';
            const groups = getTravelHoldGroups(travelHoldEntry).filter(g => g.kind === kind);
            if (groups.length === 0) {
              return (
                <div
                  className="px-0.5 pb-1 text-[8px] text-[color:var(--ui-text-muted)] italic cursor-pointer select-none"
                  onDoubleClick={(e) => { e.stopPropagation(); onEditTravelHold?.(dateKey); }}
                  title="Double click to set up travel/hold"
                >
                  Double click to set up
                </div>
              );
            }
            const kindColor = kind === 'travel' ? 'text-purple-700' : 'text-red-700';
            const KindIcon = kind === 'travel' ? Plane : Pause;
            return (
              <div className="flex flex-col gap-1 px-0.5 pb-1">
                {groups.map(g => {
                  const isAll = isAllKeys(g.keys);
                  const label = getLabel(g.category, DEFAULT_CATEGORY_LABELS[g.category] || g.category, project.categoryLabels);
                  return (
                    <div key={`${g.kind}-${g.category}`} className={`${kindColor} text-[8px] leading-snug`}>
                      <div className="font-semibold uppercase tracking-wide text-[7px] opacity-80 flex items-center gap-0.5">
                        <KindIcon className="w-2 h-2" />
                        {label}
                      </div>
                      {isAll ? (
                        <div className="ml-2.5">All {label}</div>
                      ) : (
                        g.keys.map(k => (
                          <div key={k} className="ml-2.5 truncate">{resolveElementName(k, g.category, project)}</div>
                        ))
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()
        )}
        <SortableContext items={rows.map(r => r.id)} strategy={verticalListSortingStrategy}>
          {rows.map((r, i, arr) => (
            <React.Fragment key={r.id}>
              {activeRowId && activeDragRows.length > 0 && insertBeforeId === r.id && (
                <div className="opacity-40 flex flex-col gap-0">
                  {activeDragRows.slice(0, 3).map(dr => (
                    <SceneCardContent key={dr.id} row={dr} scene={scenes.find(s => s.id === dr.sceneId)} displayField={displayField} />
                  ))}
                  {activeDragRows.length > 3 && <div className="text-[8px] text-[color:var(--ui-text-muted)] text-center">+{activeDragRows.length - 3} more</div>}
                </div>
              )}
<SceneCard row={r} scene={scenes.find(s => s.id === r.sceneId)} displayField={displayField} violations={sceneViolationMap.get(r.sceneId || '')} isSelected={selectedIds?.has(r.id) ?? false} isFaded={activeDragIds?.has(r.id) ?? false} heldBy={heldBy?.get(r.id) ?? null} onToggle={onRowClick} onDoubleClick={onRowDoubleClick} onContextMenu={onRowContextMenu} />
              {activeRowId && activeDragRows.length > 0 && i === arr.length - 1 && insertBeforeId === `day-${dateKey}` && (
                <div className="opacity-40 flex flex-col gap-0">
                  {activeDragRows.slice(0, 3).map(dr => (
                    <SceneCardContent key={dr.id} row={dr} scene={scenes.find(s => s.id === dr.sceneId)} displayField={displayField} />
                  ))}
                  {activeDragRows.length > 3 && <div className="text-[8px] text-[color:var(--ui-text-muted)] text-center">+{activeDragRows.length - 3} more</div>}
                </div>
              )}
            </React.Fragment>
          ))}
          {rows.length === 0 && sectionIndex != null && activeRowId && activeDragRows.length > 0 && insertBeforeId === `day-${dateKey}` && (
            <div className="opacity-40 flex flex-col gap-0">
              {activeDragRows.slice(0, 3).map(dr => (
                <SceneCardContent key={dr.id} row={dr} scene={scenes.find(s => s.id === dr.sceneId)} displayField={displayField} />
              ))}
              {activeDragRows.length > 3 && <div className="text-[8px] text-[color:var(--ui-text-faint)] text-center">+{activeDragRows.length - 3} more</div>}
            </div>
          )}
        </SortableContext>
        <div ref={setEndRef} className="h-1 w-full shrink-0" />
      </div>
    </div>
  );
};

export const FillerCell: React.FC = () => (
  <div className="min-h-[80px] h-full border-r border-b border-dashed border-[color:var(--ui-border)] bg-[var(--ui-card-bg)]" />
);
