import React from 'react';
import type { DailyReport } from '../../../../types';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import { formatPayAmountInBase, formatPayMinutes, formatPayRate } from './ReportPayFormat';
import { workedIssueLabel } from '../../../../lib/dailyReportReview';

export interface AssignmentTermsSummaryProps {
  report: DailyReport;
  row: ReportPayRow;
  /** True when today's exception overrides one or more inherited terms. */
  hasOverride: boolean;
}

const SOURCE_CLASS = 'text-[10px] text-[color:var(--ui-text-faint)]';
const LABEL_CLASS = 'text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]';
const CARD_CLASS =
  'rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-2.5';

/** Human label for where the effective profile came from. */
export function profileSourceLabel(source: string, row: ReportPayRow): string {
  if (source === 'day') return 'Day exception (this assignment)';
  if (source === 'individual') return 'Individual agreement';
  if (source === 'department') return `Department agreement${row.dept ? ` · ${row.dept}` : ''}`;
  if (source === 'default') return 'Project default profile';
  return source || 'Source not set';
}

/** Human label for where the effective rate came from — linked vs agreed. */
export function rateSourceLabel(source: string): string {
  if (source === 'budget') return 'Linked Budget line';
  if (source === 'individual') return 'Agreed rate · individual agreement';
  if (source === 'day') return 'Agreed rate · day exception';
  if (source === 'missing') return 'No rate captured';
  return source || 'Source not set';
}

function SourceLine({ kind, text, detail }: { kind: string; text: string; detail?: string }) {
  return (
    <span className={SOURCE_CLASS} data-pay-term-source={kind} title={detail ? `${text} · ${detail}` : text}>
      Source: <span className="text-[color:var(--ui-text-muted)]">{text}</span>
      {detail && <span className="block break-words">{detail}</span>}
    </span>
  );
}

/**
 * Read-only summary of the terms that currently apply to this assignment:
 * the effective profile (with its source) and the effective rate (linked
 * Budget line vs agreed rate, in the report's captured base currency). The
 * modal's controls sit underneath; this panel never edits or recomputes pay.
 */
export default function AssignmentTermsSummary({ report, row, hasOverride }: AssignmentTermsSummaryProps) {
  const profile = row.profile;
  const currency = report.pay?.currency || row.rate?.currency || '';
  const rateText = formatPayRate(row.rate);
  const totalDisplay = formatPayAmountInBase(row.totalCents, row.rate, currency);
  const tiers = profile?.tiers || [];
  const guarantee = profile?.guaranteeMinutes;
  const budgetDetail = row.rateSource === 'budget'
    ? [
        row.rate?.description,
        row.rate?.lineId ? `Line ${row.rate.lineId}` : '',
        row.rate?.versionId ? `Version ${row.rate.versionId}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="space-y-2.5" data-pay-assignment-terms>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className={`${LABEL_CLASS}`}>Effective terms</span>
        <span
          className="inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--ui-text-muted)]"
          data-pay-assignment-status={hasOverride ? 'exception' : 'inherited'}
        >
          {hasOverride ? 'Day exception' : 'Inherited'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className={CARD_CLASS} data-pay-effective-profile>
          <div className={LABEL_CLASS}>Profile</div>
          <div className="mt-0.5 text-xs font-semibold text-[color:var(--ui-text-strong)]">
            {profile?.name || 'No profile'}
            {profile?.retired && (
              <span className="ml-1.5 rounded-full border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]">
                Retired
              </span>
            )}
          </div>
          <SourceLine kind="profile" text={profileSourceLabel(row.profileSource, row)} />
          {profile && (
            <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-[color:var(--ui-text-muted)]">
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">Paid day</dt>
                <dd className="tabular-nums">{formatPayMinutes(profile.dayMinutes)}</dd>
              </div>
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">Guarantee</dt>
                <dd className="tabular-nums">{formatPayMinutes(guarantee ?? profile.dayMinutes)}</dd>
              </div>
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">Overtime</dt>
                <dd className="tabular-nums">
                  {tiers.length > 0
                    ? tiers.map(t => `${formatPayMinutes(t.afterMinutes)} ×${t.multiplier}`).join(' · ')
                    : 'None'}
                </dd>
              </div>
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">OT rounding</dt>
                <dd className="tabular-nums">up to {profile.roundMinutes} min</dd>
              </div>
            </dl>
          )}
        </div>

        <div className={CARD_CLASS} data-pay-effective-rate>
          <div className={LABEL_CLASS}>Rate</div>
          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[color:var(--ui-text-strong)]">
            {rateText || 'No rate'}
          </div>
          <SourceLine kind="rate" text={rateSourceLabel(row.rateSource)} detail={budgetDetail || undefined} />
          {row.rate && (
            <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-[color:var(--ui-text-muted)]">
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">Report base currency</dt>
                <dd>{currency || '—'}</dd>
              </div>
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">Rate currency</dt>
                <dd>{row.rate.currency || '—'}</dd>
              </div>
              <div>
                <dt className="text-[color:var(--ui-text-faint)]">FX to base</dt>
                <dd className="tabular-nums">{row.rate.fx === 1 ? '1 (base)' : row.rate.fx}</dd>
              </div>
            </dl>
          )}
          {totalDisplay?.text != null && (
            <div className="mt-1.5 text-[10px] text-[color:var(--ui-text-muted)]">
              Day total{' '}
              <span className="font-semibold tabular-nums text-[color:var(--ui-text-strong)]">
                {totalDisplay.text}
              </span>
              {totalDisplay.converted && <span> · converted to {totalDisplay.currency}</span>}
            </div>
          )}
        </div>
      </div>

      {row.issues.length > 0 && (
        <div
          role="status"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-300"
          data-pay-assignment-issues
        >
          {row.issues.map(workedIssueLabel).join('; ')}
        </div>
      )}
    </div>
  );
}
