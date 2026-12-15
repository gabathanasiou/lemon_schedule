import React, { useEffect } from 'react';
import { Plus, Lock, LockOpen, PanelRight, Trash2 } from 'lucide-react';
import type { DayTypeDef } from '../../types';
import type { ElementDayStats } from '../../lib/elementDayStats';
import { CAST_DETAIL_FIELDS } from '../../lib/castDetails';
import type { ElementManagerRow } from '../../lib/elementManagerData';
import { isImeConfirm } from '../../lib/keys';
import { useScrolledLeft } from '../../lib/useScrolledLeft';
import { MT_INPUT, MT_HEADER, MT_CELL_SMALL, MT_ADD, useManagerTableSizes } from '../../lib/managerTable';
import { formatDateShort } from '../../lib/utils';

type LocalRow = ElementManagerRow;

interface RenderInputOpts {
  numeric?: boolean;
  upper?: boolean;
  centered?: boolean;
  wrap?: boolean;
  /** Mark the input as the row's Board ID cell (stable e2e hook). */
  boardId?: boolean;
  /** Cast detail key (roadmap 157) — stable e2e hook. */
  detail?: string;
  /** Return false to reject the edit on blur (the caller has already reverted). */
  guardBlur?: () => boolean;
}

export interface ElementManagerClassicTableProps {
  category: string;
  isCast: boolean;
  isSet: boolean;
  categoryLabel: string;
  addLabel: string;
  rows: LocalRow[];
  dayStats: Map<string, ElementDayStats>;
  dayTypes: DayTypeDef[];
  castDetailsOpen: boolean;
  locked: boolean;
  lockedIds: ReadonlySet<string>;
  rejectedKey: string | null;
  flashKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onSelectRow: (key: string) => void;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  updateRow: (key: string, field: string, value: string) => void;
  commitEdit: () => void;
  registerInput: (key: string, field: string, el: HTMLInputElement | HTMLTextAreaElement | null) => void;
  noteFocus: (key: string, field: string) => void;
  focusNext: (key: string, field: string) => boolean;
  deleteRow: (key: string) => void;
  toggleLock: (key: string) => void;
  openView: (key: string) => void;
  addNew: () => void;
  guardBoardId: (row: LocalRow) => boolean;
}

/**
 * Classic editable Element Manager table (roadmap 330 extracted view).
 * Structurally unchanged from the shipped DOM table: the same commit-on-blur
 * inputs, wrapping names, cast Details columns, day-statistic columns, View /
 * trash actions and footer Add. It shares the root's row buffer + selection.
 */
export default function ElementManagerClassicTable({
  category,
  isCast,
  isSet,
  categoryLabel,
  addLabel,
  rows,
  dayStats,
  dayTypes,
  castDetailsOpen,
  locked,
  lockedIds,
  rejectedKey,
  flashKeys,
  selectedKey,
  onSelectRow,
  scrollRef,
  updateRow,
  commitEdit,
  registerInput,
  noteFocus,
  focusNext,
  deleteRow,
  toggleLock,
  openView,
  addNew,
  guardBoardId,
}: ElementManagerClassicTableProps) {
  const sizes = useManagerTableSizes();
  const tableScrolled = useScrolledLeft(scrollRef);

  // Restore the shared selected record by identity when returning from Glide.
  useEffect(() => {
    if (!selectedKey || !scrollRef.current) return;
    const els = Array.from(scrollRef.current.querySelectorAll<HTMLElement>('[data-manager-row]'));
    const target = els.find(el => el.dataset.managerRow === selectedKey);
    target?.scrollIntoView({ block: 'nearest' });
    // Mount-only: later row clicks own their own scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderInput = (key: string, field: string, val: string, onChange: (v: string) => void, opts: RenderInputOpts = {}) => {
    const { numeric, upper, centered, wrap } = opts;
    const handleKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !isImeConfirm(e)) { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
      // Tab moves to the next field/cell (committing this one on the blur);
      // with nowhere to go it falls through to the browser's Tab — focus
      // leaves the table and the field still commits.
      if (e.key === 'Tab' && focusNext(key, field)) e.preventDefault();
    };
    const commitBlur = () => {
      if (opts.guardBlur && !opts.guardBlur()) return;
      commitEdit();
    };
    const transform = (v: string) => numeric ? v.replace(/[^0-9]/g, '') : upper ? v.toUpperCase() : v.replace(/\n/g, ' ');
    // The name field wraps to a second line on long names (auto-sized textarea,
    // same `field-sizing: content` pattern as the day-modal notes).
    if (wrap) {
      return (
        <textarea
          ref={el => registerInput(key, field, el)}
          rows={1}
          data-manager-name=""
          value={val}
          readOnly={locked}
          onChange={e => onChange(transform(e.target.value))}
          onKeyDown={handleKey}
          onFocus={() => noteFocus(key, field)}
          onBlur={commitBlur}
          style={sizes.input}
          className={`${MT_INPUT} [field-sizing:content] resize-none overflow-hidden leading-snug align-middle ${centered ? 'text-center' : ''}`}
        />
      );
    }
    return (
      <input
        ref={el => registerInput(key, field, el)}
        type="text"
        data-manager-board-id={opts.boardId ? key : undefined}
        data-manager-cast-detail={opts.detail}
        value={val}
        readOnly={locked}
        onChange={e => onChange(transform(e.target.value))}
        onKeyDown={handleKey}
        onFocus={() => noteFocus(key, field)}
        onBlur={commitBlur}
        style={sizes.input}
        className={`${MT_INPUT} ${centered ? 'text-center' : ''}`}
      />
    );
  };

  return (
    <div ref={scrollRef} className="h-full overflow-auto tab-scroll pb-10">
      <table className="w-full manager-table">
        <caption className="sr-only">{categoryLabel} — names, board IDs and booking details</caption>
        <thead>
          <tr className="bg-[var(--ui-card-bg)]">
            <th scope="col" style={sizes.header} className={`sticky top-0 left-0 z-30 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left w-24 min-w-24 ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}`}>Board ID</th>
            <th scope="col" style={sizes.header} className={`sticky top-0 left-24 z-30 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left min-w-[140px] max-w-52 ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}`}>Name</th>
            {isCast && castDetailsOpen && CAST_DETAIL_FIELDS.map(f => (
              <th scope="col" key={f.key} style={{ ...sizes.header, minWidth: f.width, width: f.width }} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left`}>{f.label}</th>
            ))}
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-center min-w-14`}>Occ</th>
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left min-w-24`}>Start Date</th>
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-left min-w-24`}>Finish Date</th>
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-center min-w-14`}>Total Days</th>
            {dayTypes.map(t => (
              <th scope="col" key={t.key} title={t.label} style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-center min-w-14`}>{t.label}</th>
            ))}
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] border-r border-[color:var(--ui-border)] ${MT_HEADER} text-center w-12`} title="Element view — properties, crew links and events">View</th>
            <th scope="col" style={sizes.header} className={`sticky top-0 z-10 bg-[var(--ui-card-bg)] ${MT_HEADER} text-center w-12`} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => {
            const stats = dayStats.get(r.key);
            return (
              <tr
                key={r.key}
                data-presence-anchor={`elements:${r.key}`}
                data-manager-row={r.key}
                data-selected={selectedKey === r.key ? 'true' : undefined}
                style={flashKeys.has(r.key) ? { backgroundColor: '#fee2e2' } : undefined}
                onMouseDownCapture={() => onSelectRow(r.key)}
                onFocusCapture={() => onSelectRow(r.key)}
                className={`group transition-colors ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} hover:bg-[var(--ui-card-band)]`}
              >
                <td style={sizes.cellSmall} className={`sticky left-0 z-10 ${MT_CELL_SMALL} ${rejectedKey === r.key ? 'bg-red-100' : ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} group-hover:bg-[var(--ui-card-band)] ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}`}>
                  <div className="flex items-center gap-1">
                    <div className="flex-1 min-w-0">
                      {renderInput(r.key, isCast ? 'id' : 'boardId', isCast ? r.id : r.boardId, v => updateRow(r.key, isCast ? 'id' : 'boardId', v), {
                        numeric: true,
                        centered: true,
                        boardId: true,
                        guardBlur: () => guardBoardId(r),
                      })}
                    </div>
                    <button
                      onClick={() => toggleLock(r.key)}
                      disabled={locked}
                      title={lockedIds.has(r.key) ? 'Unlock Board ID — Auto-ID may renumber it' : 'Lock Board ID — Auto-ID never changes it'}
                      className="p-1 rounded-md shrink-0 transition-colors disabled:opacity-20 disabled:cursor-not-allowed"
                    >
                      {lockedIds.has(r.key)
                        ? <Lock style={{ width: sizes.icon, height: sizes.icon }} className="text-[color:var(--ui-text)] hover:text-red-500" />
                        : <LockOpen style={{ width: sizes.icon, height: sizes.icon }} className="text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)]" />}
                    </button>
                  </div>
                </td>
                <td style={sizes.cellSmall} className={`sticky left-24 z-10 ${MT_CELL_SMALL} ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} group-hover:bg-[var(--ui-card-band)] ${tableScrolled ? 'shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)]' : ''}`}>{renderInput(r.key, 'name', r.name, v => updateRow(r.key, 'name', v), { upper: isCast || isSet, wrap: true })}</td>
                {isCast && castDetailsOpen && CAST_DETAIL_FIELDS.map(f => (
                  <td key={f.key} style={{ ...sizes.cellSmall, minWidth: f.width }} className={`${MT_CELL_SMALL} ${ri % 2 === 0 ? 'bg-[var(--ui-panel-bg)]' : 'bg-[var(--ui-card-bg)]'} group-hover:bg-[var(--ui-card-band)]`}>
                    {renderInput(r.key, f.key, r[f.key], v => updateRow(r.key, f.key, v), { detail: f.key })}
                  </td>
                ))}
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-center text-[color:var(--ui-text-faint)] font-medium`}>{r.occ}</td>
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-[color:var(--ui-text-faint)]`}>{stats?.startDate ? formatDateShort(stats.startDate) : ''}</td>
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-[color:var(--ui-text-faint)]`}>{stats?.finishDate ? formatDateShort(stats.finishDate) : ''}</td>
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-center text-[color:var(--ui-text-faint)] font-medium`}>{stats?.totalDays ?? 0}</td>
                {dayTypes.map(t => (
                  <td key={t.key} title={t.label} style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-center text-[color:var(--ui-text-faint)] font-medium`}>{t.key === 'work' ? (stats?.workDays ?? 0) : (stats?.statusCounts[t.key] ?? 0)}</td>
                ))}
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-center whitespace-nowrap`}>
                  <button
                    onClick={() => openView(r.key)}
                    title={`Element view — properties, crew links and events for ${r.name || r.id}`}
                    className="p-1.5 rounded-md hover:bg-[var(--ui-accent-soft-bg)] transition-colors opacity-40 hover:opacity-100 align-middle"
                  >
                    <PanelRight style={{ width: sizes.icon, height: sizes.icon }} className="text-[color:var(--ui-accent-soft-text)]" />
                  </button>
                </td>
                <td style={sizes.cellSmall} className={`${MT_CELL_SMALL} text-center whitespace-nowrap`}>
                  <button onClick={() => deleteRow(r.key)} disabled={locked} className="p-1.5 rounded-md hover:bg-red-50 transition-colors opacity-40 hover:opacity-100 disabled:opacity-20 disabled:cursor-not-allowed align-middle">
                    <Trash2 style={{ width: sizes.icon, height: sizes.icon }} className="text-red-400" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <button onClick={addNew} disabled={locked} style={sizes.add} className={`${MT_ADD}`}>
        <Plus className="w-3.5 h-3.5" />
        <span>{addLabel}</span>
      </button>
    </div>
  );
}
