import React, { useMemo, useState } from 'react';
import { TB_BTN, TB_INPUT } from '@gabriel/ui-kit';
import { Plus, X } from 'lucide-react';
import type { Project, ReportBlock, ReportCollection } from '../../types';
import type { ReportSummary } from '../../lib/reportSummary';
import { tableItemCollection } from '../../lib/reportBlocks';
import { getReportFieldMap, type ReportFieldDef } from '../../lib/reportFields';
import { resolveCollection } from '../../lib/reportData';
import { useActiveDesignId, REPORT_ACTIVE_DESIGN_KEY } from '../../lib/persist';
import { useReportCtx } from '../../lib/useReportCtx';
import { ReportSummaryPicker } from './ReportSummaryPicker';
import { resolveCollectionTableRows } from './reportTableFooter';
import { ContentRow } from './reportEditorLayout';

// Collection-table summary footer editor (RM-361 Wave 6). Renders in the
// docked table properties inspector; each column gets a literal text cell or a
// typed summary picked through the shared ReportSummaryPicker.

type FooterCell = ReportSummary | string;

function isSummaryCell(cell: FooterCell | undefined): cell is ReportSummary {
  return !!cell && typeof cell === 'object';
}

function summaryLabel(spec: ReportSummary, fieldMap: Record<string, ReportFieldDef>): string {
  if (spec.op === 'count') {
    return spec.scope.kind === 'parentRows' ? 'Count of these rows' : `Count of ${spec.scope.collection}`;
  }
  const field = spec.field ? fieldMap[spec.field]?.label || spec.field : '…';
  const scope = spec.scope.kind === 'parentRows' ? 'these rows' : spec.scope.collection;
  return `Sum of ${field} · ${scope}`;
}

export interface TableSummaryFooterControlsProps {
  block: ReportBlock;
  project: Project;
  parentCollection?: ReportCollection;
  readOnly?: boolean;
  onPatch: (patch: Partial<ReportBlock>) => void;
}

const TableSummaryFooterControls: React.FC<TableSummaryFooterControlsProps> = ({ block, project, parentCollection, readOnly, onPatch }) => {
  const fieldMap = useMemo(() => getReportFieldMap(project), [project]);
  const [editingDesignId] = useActiveDesignId(
    REPORT_ACTIVE_DESIGN_KEY, project.reportDesigns || [], project.activeReportId,
  );
  const activeDesign = project.reportDesigns?.find(d => d.id === editingDesignId) || project.reportDesigns?.[0];
  const ctx = useReportCtx(undefined, activeDesign?.reportedScope);
  const attributes = block.columns || [];
  const collection = tableItemCollection(block, parentCollection);
  const cells: FooterCell[] = block.summaryFooter?.cells || [];
  const [pickingCol, setPickingCol] = useState<number | null>(null);
  const previewItem = useMemo(() => {
    if (parentCollection !== 'reportedDays') return undefined;
    const days = resolveCollection(ctx, 'reportedDays', undefined, undefined) as any[];
    return days[0];
  }, [ctx, parentCollection]);
  // Footer preview must evaluate over the same rows the table renders (after
  // itemFilter and skip-empty hiding), never the unfiltered collection.
  const previewRows = useMemo(() => {
    if (!collection) return undefined;
    try {
      return resolveCollectionTableRows({
        block, ctx, fieldMap, item: previewItem, parentCollection,
      }).shown;
    } catch {
      return undefined;
    }
  }, [block, collection, ctx, fieldMap, parentCollection, previewItem]);

  const patchCells = (next: FooterCell[]) => {
    const trimmed = next.slice();
    while (trimmed.length > 0) {
      const last = trimmed[trimmed.length - 1];
      if (last === '') trimmed.pop();
      else break;
    }
    const hasContent = trimmed.some(c => (typeof c === 'string' ? c.trim() !== '' : !!c));
    onPatch({ summaryFooter: hasContent ? { cells: trimmed } : undefined });
  };

  const setCell = (ci: number, value: FooterCell) => {
    const next = attributes.map((_, i) => cells[i] ?? '');
    next[ci] = value;
    patchCells(next);
  };

  if (attributes.length === 0) return null;

  return (
    <>
      {attributes.map((attr, ci) => {
        const cell = cells[ci];
        const label = fieldMap[attr.field]?.label || attr.field || `Column ${ci + 1}`;
        return (
          <ContentRow key={attr.id} label={label}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {isSummaryCell(cell) ? (
                <div className="flex min-w-0 items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-[11px] text-[color:var(--ui-text-muted)]" title={summaryLabel(cell, fieldMap)}>
                    {summaryLabel(cell, fieldMap)}
                  </span>
                  <button
                    type="button"
                    className={TB_BTN}
                    disabled={readOnly}
                    title="Remove summary"
                    aria-label={`Remove summary from ${label}`}
                    onClick={() => setCell(ci, '')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <input
                  key={`${block.id}:${ci}:${typeof cell === 'string' ? cell : ''}`}
                  className={`${TB_INPUT} w-full`}
                  disabled={readOnly}
                  defaultValue={typeof cell === 'string' ? cell : ''}
                  placeholder="Footer text…"
                  aria-label={`${label} footer text`}
                  onBlur={e => {
                    const value = e.target.value;
                    if (value !== (typeof cell === 'string' ? cell : '')) setCell(ci, value);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                  }}
                />
              )}
              {ctx && !readOnly && (
                pickingCol === ci ? (
                  <div className="flex min-w-0 flex-col gap-1 rounded-md border border-[color:var(--ui-border)] p-1.5">
                    <ReportSummaryPicker
                      ctx={ctx}
                      collection={collection}
                      previewItem={previewItem}
                      previewRows={previewRows}
                      disabled={readOnly}
                      onSelect={spec => { setCell(ci, spec); setPickingCol(null); }}
                    />
                    <button
                      type="button"
                      className={`${TB_BTN} self-start`}
                      onClick={() => setPickingCol(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`${TB_BTN} self-start gap-1`}
                    disabled={readOnly}
                    aria-label={`${isSummaryCell(cell) ? 'Replace' : 'Add'} summary in ${label}`}
                    onClick={() => setPickingCol(ci)}
                  >
                    <Plus className="w-3 h-3" /> {isSummaryCell(cell) ? 'Replace summary' : 'Add summary'}
                  </button>
                )
              )}
            </div>
          </ContentRow>
        );
      })}
    </>
  );
};

export default TableSummaryFooterControls;
