import React, { useMemo, useState } from 'react';
import { Button, TB_PICKER } from '@gabriel/ui-kit';
import { ReportCollection } from '../../types';
import type { ReportCtx } from '../../lib/reportData';
import { resolveCollection } from '../../lib/reportData';
import {
  getReportFieldDefs,
  type ReportFieldDef,
} from '../../lib/reportFields';
import {
  REPORTED_SUMMARY_COLLECTIONS,
  evalReportSummary,
  normalizeReportSummary,
  type ReportSummary,
  type SummaryScope,
} from '../../lib/reportSummary';
import { COLLECTION_LABELS } from '../../lib/reportBlocks';
import { InspectorMenu, InspectorSeg, useInspectorSurface } from '../inspector';
import FieldPicker from './FieldPicker';

// RM-361 Wave 6 — the reusable inline Summary picker (Sum / Count) shared by
// text tokens and free-table cells. It never opens a modal: pick the operation,
// the reported collection (or the table's own filtered rows when `collection`
// is supplied for a footer), the numeric field (Sum only) and an optional
// department filter; a live preview uses the SAME typed evaluator as rendering,
// and `onSelect` receives the descriptor to store as a summary token.

export interface ReportSummaryPickerProps {
  ctx: ReportCtx;
  /** Table/footer collection backing `parentRows` scoped summaries. */
  collection?: ReportCollection;
  /** Current ReportedDay item when the editor knows it (inside a repeat);
   *  absent means child reported collections cannot preview truthfully. */
  previewItem?: any;
  /** Actual filtered table/footer rows when the editor knows them. */
  previewRows?: any[];
  onSelect: (spec: ReportSummary) => void;
  disabled?: boolean;
}

const DEPARTMENT_COLLECTIONS = new Set<string>(['reportedCrew', 'reportedCast']);

function collectionLabel(collection: ReportCollection): string {
  return COLLECTION_LABELS[collection] || collection;
}

/** Chip/summary label for an inserted token: `Sum · OT Cost` / `Count`. */
export function summaryChipLabel(spec: ReportSummary, fields?: ReportFieldDef[]): string {
  if (spec.op === 'count') return 'Count';
  const def = fields?.find(f => f.key === spec.field);
  return `Sum · ${def?.label || spec.field || 'Summary'}`;
}

function summaryScopeLabel(spec: ReportSummary): string {
  if (spec.scope.kind === 'parentRows') return 'This table’s rows';
  const filter = spec.scope.filter?.values?.length ? ` · ${spec.scope.filter.values.join(', ')}` : '';
  return `${collectionLabel(spec.scope.collection)}${filter}`;
}

function numericFieldsFor(fields: ReportFieldDef[], scope: string): ReportFieldDef[] {
  return fields.filter(f => f.scope === scope && !!f.numeric && typeof f.getNumeric === 'function');
}

function unitsLabel(op: 'sum' | 'count', def: ReportFieldDef | undefined): string {
  if (op === 'count') return 'rows';
  if (def?.numeric === 'minutes') return 'duration';
  if (def?.numeric === 'cents') return 'money';
  if (def?.numeric === 'number') return 'number';
  return '';
}

export const ReportSummaryPicker: React.FC<ReportSummaryPickerProps> = ({
  ctx, collection, previewItem, previewRows, onSelect, disabled = false,
}) => {
  const surface = useInspectorSurface();
  const [op, setOp] = useState<'sum' | 'count'>('sum');
  const hasDayContext = !!previewItem && typeof previewItem === 'object'
    && !!previewItem.report && Array.isArray(previewItem.rows);
  const defaultScope = 'collection:reportedDays';
  const [scopeValue, setScopeValue] = useState<string>(collection ? 'parentRows' : defaultScope);
  const collectionKey = 'reportedDays';
  const [field, setField] = useState('');
  const [dept, setDept] = useState('');

  const allFields = useMemo(() => getReportFieldDefs(ctx.project), [ctx.project]);
  const fieldMap = useMemo(
    () => Object.fromEntries(allFields.map(f => [f.key, f])) as Record<string, ReportFieldDef>,
    [allFields],
  );

  const scopeOptions = useMemo(() => {
    const available = hasDayContext
      ? [...REPORTED_SUMMARY_COLLECTIONS]
      : ['reportedDays'];
    const options = available.map(c => ({
      value: `collection:${c}`,
      label: collectionLabel(c as ReportCollection),
    }));
    if (collection) options.unshift({ value: 'parentRows', label: 'This table’s rows' });
    return options;
  }, [collection, hasDayContext]);

  const fallbackScope = scopeOptions[0]?.value || `collection:${collectionKey}`;
  const effectiveScopeValue = scopeValue === 'parentRows' && !collection
    ? fallbackScope
    : scopeOptions.some(o => o.value === scopeValue)
      ? scopeValue
      : fallbackScope;
  const isParentRows = effectiveScopeValue === 'parentRows';
  const selectedCollection = isParentRows
    ? collection
    : (effectiveScopeValue.replace(/^collection:/, '') as ReportCollection);

  // Numeric registry fields in the active scope (Sum only).
  const numericFields = useMemo(() => {
    if (!selectedCollection) return [];
    if (!isParentRows && !REPORTED_SUMMARY_COLLECTIONS.has(selectedCollection)) return [];
    return numericFieldsFor(allFields, selectedCollection);
  }, [allFields, isParentRows, selectedCollection]);

  const effectiveField = op === 'sum' && numericFields.some(f => f.key === field) ? field : '';
  const selectedDef = effectiveField ? fieldMap[effectiveField] : undefined;

  // Department filter choices come from the actual current reported day when
  // the editor knows one; never fabricated from another day.
  const departments = useMemo(() => {
    if (isParentRows || !selectedCollection || !DEPARTMENT_COLLECTIONS.has(selectedCollection) || !hasDayContext) return [];
    const rows = resolveCollection(ctx, selectedCollection, undefined, previewItem) as any[];
    const seen = new Set<string>();
    for (const row of rows) {
      const value = String(row?.dept ?? row?.department ?? '').trim();
      if (value) seen.add(value);
    }
    return [...seen].sort((a, b) => a.localeCompare(b));
  }, [ctx, isParentRows, hasDayContext, previewItem, selectedCollection]);
  const effectiveDept = departments.includes(dept) ? dept : '';

  const spec: ReportSummary | null = useMemo(() => {
    if (op === 'sum' && !effectiveField) return null;
    if (!isParentRows && !selectedCollection) return null;
    const scope: SummaryScope = isParentRows
      ? { kind: 'parentRows' }
      : {
          kind: 'collection',
          collection: selectedCollection as ReportCollection,
          ...(effectiveDept ? { filter: { field: 'department', values: [effectiveDept] } } : {}),
        };
    return normalizeReportSummary({
      op,
      ...(op === 'sum' ? { field: effectiveField } : {}),
      scope,
    });
  }, [effectiveDept, effectiveField, isParentRows, op, selectedCollection]);

  const preview = useMemo(() => {
    if (!spec) return '';
    if (isParentRows) {
      if (!collection) return '';
      const rows = previewRows ?? resolveCollection(ctx, collection, undefined, previewItem) as any[];
      return evalReportSummary(ctx, fieldMap, spec, rows, previewItem).text;
    }
    if (selectedCollection !== 'reportedDays' && !hasDayContext) return '#REF!';
    return evalReportSummary(ctx, fieldMap, spec, undefined, previewItem).text;
  }, [collection, ctx, fieldMap, hasDayContext, isParentRows, previewItem, previewRows, selectedCollection, spec]);

  const onOpChange = (next: string) => {
    const nextOp = next === 'count' ? 'count' : 'sum';
    setOp(nextOp);
    if (nextOp === 'count') setField('');
  };
  const onScopeChange = (next: string) => {
    setScopeValue(next);
    setField('');
    setDept('');
  };

  const scopeText = spec ? summaryScopeLabel(spec) : '';
  const units = unitsLabel(op, selectedDef);
  const canInsert = !!spec && !disabled && preview !== '#REF!' && preview !== '#VALUE!';

  return (
    <div
      className="flex w-full min-w-0 flex-col gap-2"
      data-report-summary-picker
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <InspectorSeg
          label="Summary operation"
          value={op}
          options={[{ v: 'sum', l: 'Sum' }, { v: 'count', l: 'Count' }]}
          onChange={onOpChange}
          disabled={disabled}
        />
        <InspectorMenu
          label="Summary scope"
          value={effectiveScopeValue}
          options={scopeOptions}
          onChange={onScopeChange}
          disabled={disabled}
          width="w-44"
          menuWidth="w-64"
        />
        {op === 'sum' && (
          <FieldPicker
            value={effectiveField}
            fields={numericFields}
            onChange={key => setField(key)}
            disabled={disabled || numericFields.length === 0}
            placeholder={numericFields.length ? 'Select attribute…' : 'No numeric attributes'}
            ariaLabel="Summary attribute to sum"
            scope={isParentRows ? collection : selectedCollection}
            className={`${surface === 'panel' ? 'w-full' : 'w-44'} ${TB_PICKER}`}
          />
        )}
        {departments.length > 0 && (
          <InspectorMenu
            label="Summary department"
            value={effectiveDept}
            options={[
              { value: '', label: 'All departments' },
              ...departments.map(d => ({ value: d, label: d })),
            ]}
            onChange={setDept}
            disabled={disabled}
            width="w-40"
            menuWidth="w-56"
          />
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className="min-w-0 flex-1 basis-40 text-[10px] text-[color:var(--ui-text-muted)]"
          data-report-summary-preview
          aria-live="polite"
        >
          {spec ? (
            <>
              <span className="text-[color:var(--ui-text-faint)]">{scopeText}{units ? ` · ${units}` : ''} → </span>
              <span className="font-semibold text-[color:var(--ui-text-strong)]">{preview || '—'}</span>
            </>
          ) : (
            'Choose an attribute to sum.'
          )}
        </span>
        <Button
          type="button"
          theme="dark"
          variant="primary"
          size="minimal"
          disabled={!canInsert}
          onClick={() => { if (spec) onSelect(spec); }}
        >
          Insert
        </Button>
      </div>
    </div>
  );
};

export default ReportSummaryPicker;
