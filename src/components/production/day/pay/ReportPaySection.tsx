import React, { useMemo, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { MorphSearchField } from '@gabriel/ui-kit';
import type { DailyReport } from '../../../../types';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import { reportedPayRows } from '../../../../lib/dailyReportRevisions';
import Button from '../../../Button';
import Checkbox from '../../../Checkbox';
import ReportPayTable from './ReportPayTable';
import { formatPayMoney } from './ReportPayFormat';

export interface ReportPaySectionProps {
  report: DailyReport;
  locked: boolean;
  /** Opens the lead's pay-assignment editor for one resolved row key. */
  onEdit: (key: string) => void;
  /** Explicit capture of the current pay profiles/rates onto an older draft. */
  onCapture: () => void;
}

function rowHaystack(row: ReportPayRow): string {
  return [row.name, row.role, row.dept, row.profile?.name, row.profileSource]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function matchesQuery(row: ReportPayRow, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const haystack = rowHaystack(row);
  return tokens.every(token => haystack.includes(token));
}

/**
 * RM-361 Wave 3 — compact, searchable crew + cast pay summary for the Daily
 * Production Report. Time-only by default (worked, deductions, OT); money
 * columns, costs and rate/OT sources appear only after the explicit Show costs
 * toggle. All figures come from `reportedPayRows` (frozen confirmation rows
 * for confirmed reports, resolved rows for drafts) — this component never
 * re-derives pay, and keeps no per-row store state.
 */
export default function ReportPaySection({
  report,
  locked,
  onEdit,
  onCapture,
}: ReportPaySectionProps) {
  const [query, setQuery] = useState('');
  const [showCosts, setShowCosts] = useState(false);

  const rows = useMemo<ReportPayRow[]>(() => reportedPayRows(report), [report]);
  const tokens = useMemo(
    () => query.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [query],
  );
  const filtered = useMemo(
    () => rows.filter(row => matchesQuery(row, tokens)),
    [rows, tokens],
  );

  const confirmed = report.status === 'confirmed';
  const hasFrozenRows = Array.isArray(report.confirmation?.review?.rows);
  const missingFrozen = confirmed && !hasFrozenRows;
  // Confirmed reports report only frozen rows; never offer draft capture or a
  // draft no-snapshot notice, even when the frozen snapshot itself is missing.
  const hasSnapshot = confirmed || report.pay != null;
  const currency = report.pay?.currency || rows.find(row => row.rate?.currency)?.rate?.currency || '';
  const issueCount = useMemo(
    () => rows.filter(row => Array.isArray(row.issues) && row.issues.length > 0).length,
    [rows],
  );
  const unpricedCount = useMemo(
    () => rows.filter(row => row.totalCents == null).length,
    [rows],
  );
  const trimmedQuery = query.trim();

  return (
    <div
      className="space-y-2.5"
      data-daily-report-pay
      data-report-pay-snapshot={hasSnapshot ? 'true' : 'false'}
      data-report-pay-confirmed={confirmed ? 'true' : undefined}
      data-report-pay-show-costs={showCosts ? 'true' : 'false'}
    >
      {missingFrozen && (
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
          data-report-pay-missing-frozen
        >
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            This confirmed report has no frozen pay rows. Pay is unavailable rather than recomputed.
          </span>
        </div>
      )}

      {!confirmed && !hasSnapshot && (
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800"
          data-report-pay-no-snapshot
        >
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            No pay snapshot on this draft. Capture current pay profiles and rates to show pay.
            {locked && ' Locked in this view.'}
          </span>
          <Button
            variant="outline"
            theme="light"
            onClick={onCapture}
            disabled={locked}
            title={
              locked
                ? 'View only — capture is locked'
                : 'Capture the current pay profiles and rates on this draft'
            }
            data-report-pay-capture
          >
            Capture pay snapshot
          </Button>
        </div>
      )}

      {rows.length === 0 ? (
        !missingFrozen && (
          <p className="text-xs leading-relaxed text-[color:var(--ui-text-faint)]" data-report-pay-empty>
            {confirmed
              ? 'No crew or cast on this frozen baseline to summarize.'
              : hasSnapshot
                ? 'No crew or cast on this captured baseline to summarize.'
                : 'Pay appears once a pay snapshot is captured.'}
          </p>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-report-pay-toolbar>
            <MorphSearchField
              value={query}
              onChange={setQuery}
              triggerLabel={trimmedQuery || 'Search'}
              placeholder="Search name, role, department or profile…"
              theme="light"
              collapsedWidth={trimmedQuery ? Math.min(220, Math.max(96, 52 + trimmedQuery.length * 6.4)) : 96}
              expandedWidth={230}
              active={trimmedQuery.length > 0}
              aria-label="Search crew and cast pay"
            />
            <span data-report-pay-costs-toggle title="Show rates, costs and their sources">
              <Checkbox
                checked={showCosts}
                onChange={setShowCosts}
                label="Show costs"
                variant="pill"
                theme="light"
              />
            </span>
            <span
              className="text-[11px] tabular-nums text-[color:var(--ui-text-faint)]"
              data-report-pay-count
            >
              {trimmedQuery
                ? `${filtered.length} of ${rows.length} shown`
                : `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`}
            </span>
            {issueCount > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                data-report-pay-issue-count
                title={confirmed
                  ? 'People with missing or ambiguous pay terms frozen at confirmation — details are shown beside each person and in the breakdown'
                  : 'People with missing or ambiguous pay terms — details are shown beside each person and in the breakdown'}
              >
                <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                {issueCount} {issueCount === 1 ? 'person needs' : 'people need'} review
              </span>
            )}
            {showCosts && unpricedCount > 0 && (
              <span
                className="inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--ui-text-muted)]"
                data-report-pay-unpriced-count
              >
                {unpricedCount} not priced
              </span>
            )}
          </div>

          {filtered.length === 0 ? (
            <p
              className="text-xs leading-relaxed text-[color:var(--ui-text-faint)]"
              data-report-pay-no-matches
              role="status"
            >
              No crew or cast match “{trimmedQuery}”.
            </p>
          ) : (
            <ReportPayTable
              rows={filtered}
              showCosts={showCosts}
              currency={currency}
              locked={locked || !hasSnapshot}
              onEdit={onEdit}
            />
          )}

          <div className="space-y-0.5 text-[11px] leading-relaxed text-[color:var(--ui-text-faint)]" data-report-pay-footnotes>
            {confirmed ? (
              <p data-report-pay-frozen-note>
                Frozen at confirmation. Missing = unresolved (never zero); 0m and {formatPayMoney(0, currency) || '0.00'} are real values.
              </p>
            ) : (
              <p>
                Draft estimate only. Missing = unresolved; 0m and {formatPayMoney(0, currency) || '0.00'} are real zeroes.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
