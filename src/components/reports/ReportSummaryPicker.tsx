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
  onSelect: (spec: ReportSummary) => void;
  disabled?: boolean;
}

const DEFAULT_COLLECTION = 'reportedCrew';
const DEPARTMENT_COLLECTIONS = new Set<string>(['reportedCrew', 'reportedCast']);

function isSummaryCollection(collection: string): collection is ReportCollection {
  return REPORTED_SUMMARY_COLLECTIONS.has(collection);
}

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
  ctx, collection, onSelect, disabled = false,
}) => {
  const surface = useInspectorSurface();
  const [op, setOp] = useState<'sum' | 'count'>('sum');
  const defaultScope = useMemo(() => {
    if (isSummaryCollection(DEFAULT_COLLECTION)) return `collection:${DEFAULT_COLLECTION}`;
    const first = [...REPORTED_SUMMARY_COLLECTIONS][0];
    return first ? `collection:${first}` : 'parentRows';
  }, []);
  const [scopeValue, setScopeValue] = useState<string>(collection ? 'parentRows' : defaultScope);
  const [collectionKey, setCollectionKey] = useState<string>(defaultScope.replace(/^collection:/, ''));
  const [field, setField] = useState('');
  const [dept, setDept] = useState('');

  const allFields = useMemo(() => getReportFieldDefs(ctx.project), [ctx.project]);
  const fieldMap = useMemo(
    () => Object.fromEntries(allFields.map(f => [f.key, f])) as Record<string, ReportFieldDef>,
    [allFields],
  );

  const scopeOptions = useMemo(() => {
    const options = [...REPORTED_SUMMARY_COLLECTIONS].map(c => ({
      value: `collection:${c}`,
      label: collectionLabel(c as ReportCollection),
    }));
    if (collection) options.unshift({ value: 'parentRows', label: 'This table’s rows' });
    return options;
  }, [collection]);

  const effectiveScopeValue = scopeValue === 'parentRows' && !collection
    ? `collection:${collectionKey}`
    : scopeValue === 'parentRows' || scopeOptions.some(o => o.value === scopeValue)
      ? scopeValue
      : `collection:${collectionKey}`;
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

  // Current reported day sample for previewing child collections.
  const sampleDay = useMemo(() => {
    const days = resolveCollection(ctx, 'reportedDays', undefined, undefined) as any[];
    return days.length ? days[days.length - 1] : undefined;
  }, [ctx]);

  // Department filter choices come from the reported rows themselves (crew/cast
  // reported pay rows carry `dept`); never hand-maintained.
  const departments = useMemo(() => {
    if (isParentRows || !selectedCollection || !DEPARTMENT_COLLECTIONS.has(selectedCollection) || !sampleDay) return [];
    const rows = resolveCollection(ctx, selectedCollection, undefined, sampleDay) as any[];
    const seen = new Set<string>();
    for (const row of rows) {
      const value = String(row?.dept ?? row?.department ?? '').trim();
      if (value) seen.add(value);
    }
    return [...seen].sort((a, b) => a.localeCompare(b));
  }, [ctx, isParentRows, sampleDay, selectedCollection]);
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
      if (collection !== 'reportedDays' && !sampleDay) return 'No reported days';
      const rows = resolveCollection(ctx, collection, undefined, sampleDay) as any[];
      return evalReportSummary(ctx, fieldMap, spec, rows, sampleDay).text;
    }
    if (selectedCollection !== 'reportedDays' && !sampleDay) return 'No reported days';
    return evalReportSummary(ctx, fieldMap, spec, undefined, sampleDay).text;
  }, [collection, ctx, fieldMap, isParentRows, sampleDay, spec, selectedCollection]);

  const onOpChange = (next: string) => {
    const nextOp = next === 'count' ? 'count' : 'sum';
    setOp(nextOp);
    if (nextOp === 'count') setField('');
  };
  const onScopeChange = (next: string) => {
    setScopeValue(next);
    setField('');
    setDept('');
    if (next.startsWith('collection:')) setCollectionKey(next.slice('collection:'.length));
  };

  const scopeText = spec ? summaryScopeLabel(spec) : '';
  const units = unitsLabel(op, selectedDef);
  const canInsert = !!spec && !disabled;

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
