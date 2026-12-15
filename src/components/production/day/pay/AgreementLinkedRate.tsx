import React from 'react';
import type { Project } from '../../../../types';
import type { PayRate } from '../../../../lib/payTypes';
import { formatPayRate } from './ReportPayFormat';
import {
  baseCurrencyOf, linkedBudgetRateOf, type AgreementTarget,
} from './AgreementModel';

function budgetSource(project: Project, rate: PayRate): string {
  const versionName = project.budget?.versions?.find(version => version.id === rate.versionId)?.name
    || rate.versionId;
  return [
    'Budget',
    versionName ? `version ${versionName}` : '',
    rate.lineId ? `line ${rate.lineId}` : '',
    rate.description,
  ].filter(Boolean).join(' · ');
}

/**
 * Read-only view of the linked Budget rate (via the ONE `budgetPayRates`
 * lookup) for one person: amount, unit, currency, FX, Budget source/version or
 * the explicit issue when no unambiguous linked line exists.
 */
export function AgreementLinkedRate({
  project,
  target,
}: {
  project: Project;
  target: AgreementTarget;
}) {
  const result = linkedBudgetRateOf(project, target);
  if (result === null) return null;
  const base = baseCurrencyOf(project);
  const rate = result.rate;
  return (
    <div
      className="rounded-[var(--ui-radius-btn)] border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-2 text-[11px] leading-relaxed"
      data-agreement-linked-rate
      data-agreement-linked-status={rate ? 'linked' : 'issue'}
    >
      {rate ? (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold text-[color:var(--ui-text-strong)]" data-agreement-linked-amount>
              {formatPayRate(rate)}
            </span>
            <span className="text-[10px] text-[color:var(--ui-text-muted)]">
              {rate.currency}{rate.fx !== 1 ? ` · FX ${rate.fx} → ${base}` : ' · base currency (FX 1)'}
            </span>
          </div>
          <div className="mt-0.5 break-words text-[10px] text-[color:var(--ui-text-muted)]" data-agreement-linked-source>
            Source: {budgetSource(project, rate)}
          </div>
          <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-faint)]">
            Used when no personal rate is set. Never written back to Budget.
          </div>
        </>
      ) : (
        <>
          <div className="font-medium text-[color:var(--ui-text-strong)]" data-agreement-linked-issue>
            {result.issue || 'No linked Budget rate for this person'}
          </div>
          <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-faint)]">
            Rates are never inferred from line totals, multiple lines, role-only links or free-text booking data.
          </div>
        </>
      )}
    </div>
  );
}
