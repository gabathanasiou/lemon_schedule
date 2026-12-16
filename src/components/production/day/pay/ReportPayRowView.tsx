import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, TriangleAlert } from 'lucide-react';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import { workedIssueLabel } from '../../../../lib/dailyReportReview';
import { profileSourceLabel, rateSourceLabel } from './AssignmentTermsSummary';
import Button from '../../../Button';
import { DAY_ALIGN, DAY_TD } from '../tableStyles';
import { formatPayAmountInBase, formatPayMinutes, formatPayRate } from './ReportPayFormat';

export interface ReportPayRowViewProps {
  row: ReportPayRow;
  showCosts: boolean;
  /** Captured base currency for overall/OT costs. */
  currency: string;
  locked: boolean;
  onEdit: (key: string) => void;
}

const MISSING_CLASS = 'whitespace-nowrap text-[11px] italic text-[color:var(--ui-text-muted)]';
const VALUE_CLASS = 'whitespace-nowrap text-xs tabular-nums text-[color:var(--ui-text-strong)]';
const CELL_CLASS = `${DAY_TD} ${DAY_ALIGN.right} align-top`;
const SOURCE_CLASS = 'block max-w-[14rem] truncate text-[10px] text-[color:var(--ui-text-faint)]';
const PILL_CLASS =
  'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]';

function MinutesCell({ minutes }: { minutes?: number }) {
  const text = formatPayMinutes(minutes);
  return (
    <td className={CELL_CLASS} data-report-pay-missing={text == null ? 'true' : undefined}>
      {text == null ? <span className={MISSING_CLASS}>Missing</span> : <span className={VALUE_CLASS}>{text}</span>}
    </td>
  );
}

function DetailItem({
  label,
  value,
  missing,
  caption,
}: {
  label: string;
  value: string;
  missing?: boolean;
  caption?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">{label}</dt>
      <dd
        className={`min-w-0 break-words text-[11px] tabular-nums ${
          missing ? 'italic text-[color:var(--ui-text-faint)]' : 'text-[color:var(--ui-text-strong)]'
        }`}
      >
        {value}
        {caption && (
          <span className="block break-words text-[10px] text-[color:var(--ui-text-faint)]" title={caption}>
            {caption}
          </span>
        )}
      </dd>
    </div>
  );
}

/**
 * One resolved crew/cast pay assignment: compact time-first row (worked,
 * deductions, OT), optional money columns when Show costs is on, an explicit
 * edit action for the lead's assignment editor, and an expandable breakdown.
 */
export default function ReportPayRowView({
  row,
  showCosts,
  currency,
  locked,
  onEdit,
}: ReportPayRowViewProps) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const columnCount = showCosts ? 9 : 6;
  const rateText = formatPayRate(row.rate);
  const otDisplay = formatPayAmountInBase(row.otCents, row.rate, currency);
  const totalDisplay = formatPayAmountInBase(row.totalCents, row.rate, currency);
  const otCostText = otDisplay?.text ?? null;
  const totalText = totalDisplay?.text ?? null;
  const amountCaption = (display: typeof totalDisplay) => display
    ? `Currency ${display.currency}${display.converted ? ' (converted)' : ''}`
    : undefined;
  const profileSourceText = profileSourceLabel(row.profileSource, row);
  const rateSourceText = rateSourceLabel(row.rateSource);
  const friendlyIssues = row.issues.map(workedIssueLabel);
  const issueText = friendlyIssues.join('; ');
  const issueLabel = `${row.issues.length} ${row.issues.length === 1 ? 'issue' : 'issues'}: ${issueText}`;

  const rateDetailCaption = row.rate
    ? [
        rateSourceText,
        `Currency ${row.rate.currency}`,
        row.rate.fx !== 1 ? `FX ${row.rate.fx}` : '',
        row.rate.description,
        row.rate.lineId ? `Budget line ${row.rate.lineId}` : '',
        row.rate.versionId ? `Budget version ${row.rate.versionId}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : rateSourceText;

  return (
    <>
      <tr data-report-pay-row={row.key} data-report-pay-covered={row.covered ? 'true' : undefined}>
        <td className={`${DAY_TD} ${DAY_ALIGN.left} align-top`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{row.name || 'Unnamed'}</span>
            {row.covered && (
              <span
                className={PILL_CLASS}
                title="This assignment is marked covered by another assignment for the day."
                data-report-pay-covered-pill
              >
                Covered
              </span>
            )}
            {row.issues.length > 0 && (
              <span
                role="img"
                aria-label={issueLabel}
                title={issueText}
                className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[color:var(--ui-border)] px-1 py-0.5 text-[10px] font-semibold text-amber-700"
                data-report-pay-issues
              >
                <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                {row.issues.length}
              </span>
            )}
          </div>
          <div className="text-[10px] text-[color:var(--ui-text-faint)]">
            {[row.role, row.dept].filter(Boolean).join(' · ') || '—'}
          </div>
          {row.issues.length > 0 && (
            <div
              className="mt-0.5 max-w-[18rem] text-[10px] leading-snug text-amber-700"
              data-report-pay-issue-text
            >
              {friendlyIssues[0]}
              {row.issues.length > 1 && (
                <span className="text-[color:var(--ui-text-muted)]"> +{row.issues.length - 1} more</span>
              )}
            </div>
          )}
        </td>

        <td className={`${DAY_TD} ${DAY_ALIGN.left} align-top`}>
          <span className="block text-[11px] text-[color:var(--ui-text-muted)]">{row.profile?.name || 'No profile'}</span>
          <span className={SOURCE_CLASS} title={profileSourceText}>
            {profileSourceText}
          </span>
          {row.profile?.retired && <span className={`${PILL_CLASS} mt-0.5`}>Retired</span>}
        </td>

        <MinutesCell minutes={row.workedMinutes} />
        <MinutesCell minutes={row.deductedMinutes} />
        <MinutesCell minutes={row.otMinutes} />

        {showCosts && (
          <>
            <td className={`${DAY_TD} ${DAY_ALIGN.left} align-top`}>
              {rateText ? (
                <span className="block whitespace-nowrap text-xs tabular-nums text-[color:var(--ui-text-strong)]">
                  {rateText}
                </span>
              ) : (
                <span className={MISSING_CLASS}>No rate</span>
              )}
              {rateText && (
                <span className={SOURCE_CLASS} title={rateSourceText}>
                  {rateSourceText}
                </span>
              )}
            </td>
            <td className={CELL_CLASS} data-report-pay-missing={otCostText == null ? 'true' : undefined}>
              {otCostText == null ? (
                <span className={MISSING_CLASS}>Not priced</span>
              ) : (
                <span className={VALUE_CLASS}>{otCostText}</span>
              )}
            </td>
            <td className={CELL_CLASS} data-report-pay-missing={totalText == null ? 'true' : undefined}>
              {totalText == null ? (
                <span className={MISSING_CLASS}>Not priced</span>
              ) : (
                <span className={`${VALUE_CLASS} font-semibold`}>{totalText}</span>
              )}
            </td>
          </>
        )}

        <td className={`${DAY_TD} ${DAY_ALIGN.right} align-top whitespace-nowrap`}>
          <div className="inline-flex items-center gap-0.5">
            <Button
              variant="subtle"
              theme="light"
              iconOnly
              size="minimal"
              disabled={locked}
              onClick={() => onEdit(row.key)}
              aria-label={`Edit pay assignment for ${row.name || 'this person'}`}
              title={locked ? 'View only — editing is locked' : 'Edit pay assignment'}
              data-report-pay-edit={row.key}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="subtle"
              theme="light"
              iconOnly
              size="minimal"
              onClick={() => setOpen(value => !value)}
              aria-expanded={open}
              aria-controls={open ? detailId : undefined}
              aria-label={`${open ? 'Hide' : 'Show'} pay breakdown for ${row.name || 'this person'}`}
              title={open ? 'Hide breakdown' : 'Show breakdown'}
              data-report-pay-detail-toggle={row.key}
            >
              {open ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </td>
      </tr>

      {open && (
        <tr data-report-pay-detail={row.key}>
          <td colSpan={columnCount} className="px-2.5 pb-2.5 pt-0 align-top">
            <div
              id={detailId}
              className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-2"
            >
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 min-[520px]:grid-cols-2 lg:grid-cols-3">
                <DetailItem label="Start" value={row.start || 'Not reported'} missing={!row.start} />
                <DetailItem label="Finish" value={row.finish || 'Not reported'} missing={!row.finish} />
                <DetailItem
                  label="Worked"
                  value={formatPayMinutes(row.workedMinutes) ?? 'Missing'}
                  missing={row.workedMinutes == null}
                />
                <DetailItem
                  label="Deductions"
                  value={formatPayMinutes(row.deductedMinutes) ?? 'Missing'}
                  missing={row.deductedMinutes == null}
                />
                <DetailItem
                  label="Overtime"
                  value={formatPayMinutes(row.otMinutes) ?? 'Missing'}
                  missing={row.otMinutes == null}
                />
                <DetailItem
                  label="Profile"
                  value={row.profile?.name || 'No profile'}
                  caption={profileSourceText}
                />
                {showCosts && (
                  <>
                    <DetailItem
                      label="Rate"
                      value={rateText ?? 'No rate'}
                      missing={!rateText}
                      caption={rateDetailCaption || undefined}
                    />
                    <DetailItem
                      label="OT cost"
                      value={otCostText ?? 'Not priced'}
                      missing={otCostText == null}
                      caption={amountCaption(otDisplay)}
                    />
                    <DetailItem
                      label="Total"
                      value={totalText ?? 'Not priced'}
                      missing={totalText == null}
                      caption={amountCaption(totalDisplay)}
                    />
                  </>
                )}
              </dl>

              {!showCosts && (
                <p className="mt-2 text-[10px] text-[color:var(--ui-text-faint)]" data-report-pay-costs-hidden-hint>
                  Turn on Show costs to see rate, OT cost, total and their sources.
                </p>
              )}

              {row.covered && (
                <p className="mt-2 text-[11px] text-[color:var(--ui-text-muted)]" data-report-pay-covered-note>
                  Covered — this assignment is marked covered by another assignment for the day.
                </p>
              )}

              {row.issues.length > 0 && (
                <div className="mt-2" data-report-pay-issue-list>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Issues</p>
                  <ul className="mt-0.5 list-disc pl-4 text-[11px] text-amber-700">
                    {friendlyIssues.map((issue, index) => (
                      <li key={`${index}:${row.issues[index]}`}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
