import React, { useEffect, useMemo, useState } from 'react';
import { useProject } from '../store';
import { CustomCategoryDef } from '../types';
import { DEFAULT_CATEGORY_LABELS } from '../lib/categories';
import { useColumnResize } from '../lib/useColumnResize';
import { useDaybreakSections } from '../lib/useDaybreakSections';
import { MorphSearchField, ThemeScope } from '@gabriel/ui-kit';
import Button from './Button';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import {
  buildElementBreakdownRows,
  DEFAULT_ELEMENT_BREAKDOWN_SORT,
  filterElementBreakdownRows,
  sortElementBreakdownRows,
  type ElementBreakdownRow,
  type ElementBreakdownSort,
  type ElementBreakdownSortKey,
} from '../lib/elementBreakdown';

function getCategoryLabel(key: string, customCategories: CustomCategoryDef[]): string {
  const builtin = DEFAULT_CATEGORY_LABELS[key];
  if (builtin) return builtin;
  const custom = customCategories.find(c => c.key === key);
  return custom?.label || key;
}

const DETAIL_ID = (key: string) => `element-breakdown-detail-${encodeURIComponent(key)}`;

const STICKY_SHADOW = '4px 0 6px -2px rgba(0,0,0,0.5)';

/** Page unit for a page-count value: "1 pg", "3/8 pgs", "2 pgs". */
function pageUnit(count: number): 'pg' | 'pgs' {
  return count === 1 ? 'pg' : 'pgs';
}

function SortIndicator({ active, direction }: { active: boolean; direction: 'asc' | 'desc' }) {
  if (!active) return <ArrowUpDown className="w-3 h-3 shrink-0 opacity-40" aria-hidden="true" />;
  return direction === 'asc'
    ? <ArrowUp className="w-3 h-3 shrink-0" aria-hidden="true" />
    : <ArrowDown className="w-3 h-3 shrink-0" aria-hidden="true" />;
}

function SortHeaderCell({
  columnId,
  label,
  sortKey,
  sort,
  onSort,
  onResize,
  sticky = false,
  last = false,
}: {
  columnId: string;
  label: string;
  sortKey: ElementBreakdownSortKey;
  sort: ElementBreakdownSort;
  onSort: (key: ElementBreakdownSortKey) => void;
  onResize: (columnId: string, e: React.PointerEvent) => void;
  sticky?: boolean;
  last?: boolean;
}) {
  const active = sort.key === sortKey;
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={`relative bg-[var(--ui-panel-bg)] px-2 py-1.5 text-left font-medium text-[color:var(--ui-text-muted)] whitespace-nowrap cursor-default ${sticky ? 'sticky left-0 z-30 border-r' : ''} ${last ? '' : 'border-r'} border-b border-[color:var(--ui-border)]`}
      style={sticky ? { boxShadow: STICKY_SHADOW } : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="flex items-center gap-1 w-full min-w-0 text-left text-inherit hover:text-[color:var(--ui-text-strong)] transition-colors cursor-pointer"
      >
        <span className="truncate">{label}</span>
        <SortIndicator active={active} direction={sort.direction} />
      </button>
      <div
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]"
        onPointerDown={(e) => onResize(columnId, e)}
      />
    </th>
  );
}

function DetailRow({ row, detailId }: { row: ElementBreakdownRow; detailId: string }) {
  return (
    <tr id={detailId} className="bg-[var(--ui-panel-bg)]">
      <td colSpan={5} className="border-b border-[color:var(--ui-border)] px-4 py-2.5">
        <div className="flex flex-col gap-1.5">
          <div className="text-[11px] font-medium text-[color:var(--ui-text-strong)]">{row.placementSummary}</div>
          <ul className="flex flex-wrap gap-1.5" aria-label={`Scenes for ${row.name}`}>
            {row.scenes.map(scene => (
              <li
                key={scene.id}
                className="rounded border border-[color:var(--ui-border)] bg-[var(--ui-modal-header-base)] px-1.5 py-0.5 text-[10px] whitespace-nowrap"
              >
                <span className="font-medium text-[color:var(--ui-text-strong)]">SC {scene.sceneNumber || '—'}</span>
                <span className="text-[color:var(--ui-text-muted)]">
                  {' · '}
                  {scene.placed ? scene.dayLabel : 'Unscheduled'}
                </span>
                <span className="text-[color:var(--ui-text-faint)]">
                  {' · '}{scene.pagesLabel} {pageUnit(scene.pageCountDecimal)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </td>
    </tr>
  );
}

interface ElementBreakdownViewProps {
  selectedCategory: string;
}

export default function ElementBreakdownView({ selectedCategory }: ElementBreakdownViewProps) {
  const { state } = useProject();
  const project = state.present;
  const { sectionDateMap, sceneToSection, formatSectionDate } = useDaybreakSections();

  const { widths, startResize, resetWidths, hasCustomWidths } = useColumnResize(
    'lemon_schedule_col_widths_eb',
    { name: 220, scenes: 90, pages: 100, days: 190, unscheduled: 110 },
  );

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ElementBreakdownSort>(DEFAULT_ELEMENT_BREAKDOWN_SORT);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setQuery('');
    setExpandedKeys(new Set());
  }, [selectedCategory]);

  const rows = useMemo(() => buildElementBreakdownRows({
    scenes: project.scenes,
    category: selectedCategory,
    project,
    placement: {
      sceneToSection,
      hasSectionDate: (index) => !!sectionDateMap.get(index),
      formatSectionDate,
    },
  }), [project, selectedCategory, sceneToSection, sectionDateMap, formatSectionDate]);

  const visibleRows = useMemo(
    () => sortElementBreakdownRows(filterElementBreakdownRows(rows, query), sort),
    [rows, query, sort],
  );

  const selectedLabel = getCategoryLabel(selectedCategory, project.customCategories || []);
  const totalWidth = widths.name + widths.scenes + widths.pages + widths.days + widths.unscheduled;
  const activeQuery = query.trim().length > 0;
  const allExpanded = visibleRows.length > 0 && visibleRows.every(row => expandedKeys.has(row.key));

  const toggleRow = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      for (const row of visibleRows) {
        if (allExpanded) next.delete(row.key);
        else next.add(row.key);
      }
      return next;
    });
  };

  const toggleSort = (key: ElementBreakdownSortKey) => {
    setSort(prev => ({
      key,
      direction: prev.key === key
        ? (prev.direction === 'asc' ? 'desc' : 'asc')
        : (key === 'name' ? 'asc' : 'desc'),
    }));
  };

  return (
    <ThemeScope mode="dark" surface="neutral" className="flex-1 flex flex-col min-h-0 min-w-0 bg-[var(--ui-modal-header-base)] text-[color:var(--ui-text)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[color:var(--ui-border)] shrink-0">
        <span className="text-sm font-bold text-[color:var(--ui-text-strong)]">Element Breakdown - {selectedLabel}</span>
        <div className="flex items-center gap-2">
          {activeQuery && (
            <span className="text-[10px] tabular-nums text-[color:var(--ui-text-faint)] whitespace-nowrap">
              {visibleRows.length} / {rows.length}
            </span>
          )}
          <MorphSearchField
            value={query}
            onChange={setQuery}
            triggerLabel={activeQuery ? query : 'Search'}
            placeholder={`Search ${selectedLabel}`}
            aria-label={`Search ${selectedLabel}`}
            triggerCollapse={!activeQuery}
            triggerReveal={!activeQuery}
            active={activeQuery}
            collapsedWidth={activeQuery ? Math.min(220, Math.max(88, 52 + query.length * 6.4)) : 'auto'}
            expandedWidth={220}
            theme="dark"
          />
          <Button
            theme="dark"
            variant="subtle"
            size="minimal"
            onClick={toggleAll}
            disabled={visibleRows.length === 0}
          >
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </Button>
          {hasCustomWidths && (
            <button onClick={resetWidths} className="text-[10px] text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text)] transition-colors">
              Reset Columns
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-[11px] table-fixed" style={{ minWidth: totalWidth }}>
          <caption className="sr-only">Element breakdown — scenes, pages, shoot days and unscheduled scenes per element</caption>
          <colgroup>
            <col style={{ width: widths.name }} />
            <col style={{ width: widths.scenes }} />
            <col style={{ width: widths.pages }} />
            <col style={{ width: widths.days }} />
            <col style={{ width: widths.unscheduled }} />
          </colgroup>
          <thead>
            <tr className="sticky top-0 z-20">
              <SortHeaderCell columnId="name" label={selectedLabel} sortKey="name" sort={sort} onSort={toggleSort} onResize={startResize} sticky />
              <SortHeaderCell columnId="scenes" label="Scenes" sortKey="scenes" sort={sort} onSort={toggleSort} onResize={startResize} />
              <SortHeaderCell columnId="pages" label="Pages" sortKey="pages" sort={sort} onSort={toggleSort} onResize={startResize} />
              <SortHeaderCell columnId="days" label="Shoot Days" sortKey="days" sort={sort} onSort={toggleSort} onResize={startResize} />
              <SortHeaderCell columnId="unscheduled" label="Unscheduled" sortKey="unscheduled" sort={sort} onSort={toggleSort} onResize={startResize} last />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map(row => {
              const isExpanded = expandedKeys.has(row.key);
              const detailId = DETAIL_ID(row.key);
              return (
                <React.Fragment key={row.key}>
                  <tr className="group hover:bg-[var(--ui-card-hover)]">
                    <td
                      className="relative sticky left-0 bg-[var(--ui-modal-header-base)] group-hover:bg-[var(--ui-item-hover-bg)] px-2 py-1.5 text-[color:var(--ui-text-strong)] font-medium border-b border-r border-[color:var(--ui-border)] whitespace-nowrap z-10 overflow-hidden cursor-default"
                      style={{ boxShadow: STICKY_SHADOW }}
                    >
                      <button
                        type="button"
                        onClick={() => toggleRow(row.key)}
                        aria-expanded={isExpanded}
                        aria-controls={isExpanded ? detailId : undefined}
                        aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${row.name}`}
                        className="flex items-center gap-1.5 w-full min-w-0 text-left text-inherit font-medium cursor-pointer"
                      >
                        {isExpanded
                          ? <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[color:var(--ui-text-muted)]" aria-hidden="true" />
                          : <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[color:var(--ui-text-muted)]" aria-hidden="true" />}
                        <span className="truncate">{row.name}</span>
                      </button>
                      <div
                        className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]"
                        onPointerDown={(e) => startResize('name', e)}
                      />
                    </td>
                    <td className="relative px-2 py-1.5 text-[color:var(--ui-text-muted)] border-b border-r border-[color:var(--ui-border)] tabular-nums cursor-default" title={`${row.sceneCount} scenes (${row.scheduledCount} scheduled)`}>
                      {row.sceneCount}
                      <div className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]" onPointerDown={(e) => startResize('scenes', e)} />
                    </td>
                    <td className="relative px-2 py-1.5 text-[color:var(--ui-text-muted)] border-b border-r border-[color:var(--ui-border)] whitespace-nowrap tabular-nums cursor-default">
                      {row.pagesLabel} {pageUnit(row.pageCountDecimal)}
                      <div className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]" onPointerDown={(e) => startResize('pages', e)} />
                    </td>
                    <td className="relative px-2 py-1.5 text-[color:var(--ui-text-muted)] border-b border-r border-[color:var(--ui-border)] whitespace-nowrap cursor-default">
                      {row.shootDayCount > 0 ? (
                        <span className="tabular-nums" title={row.shootDaysText}>{row.shootDayCount}</span>
                      ) : (
                        <span className="text-[color:var(--ui-text-faint)]">Not on the schedule</span>
                      )}
                      <div className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]" onPointerDown={(e) => startResize('days', e)} />
                    </td>
                    <td className="relative px-2 py-1.5 border-b border-[color:var(--ui-border)] tabular-nums cursor-default">
                      <span className={row.unscheduledCount > 0 ? 'text-amber-400 font-medium' : 'text-[color:var(--ui-text-faint)]'}>
                        {row.unscheduledCount}
                      </span>
                      <div className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--ui-card-hover)]" onPointerDown={(e) => startResize('unscheduled', e)} />
                    </td>
                  </tr>
                  {isExpanded && <DetailRow row={row} detailId={detailId} />}
                </React.Fragment>
              );
            })}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-[color:var(--ui-text-faint)] text-sm">
                  {rows.length === 0
                    ? `No elements found for ${selectedLabel}`
                    : `No elements match “${query.trim()}” in ${selectedLabel}`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ThemeScope>
  );
}
