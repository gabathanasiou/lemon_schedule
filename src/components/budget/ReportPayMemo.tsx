import React from 'react';
import { ChevronDown, ChevronUp, TriangleAlert } from 'lucide-react';
import type {
  ReportPayMemoGroup, ReportPayMemoModel, ReportPayMemoRow, ReportPayMemoSection,
} from '../../lib/budget/reportPayMemo';
import { formatMoney } from '../../lib/budget/format';

function localAmount(cents: number | undefined, currency: string | undefined): string {
  if (cents === undefined) return 'Unavailable';
  const code = (currency || '').trim();
  const value = (cents / 100).toFixed(2);
  return code ? `${value} ${code}` : value;
}

function rowAmounts(row: ReportPayMemoRow, model: ReportPayMemoModel): { ot: string; total: string; excluded: boolean } {
  if (row.covered) return { ot: 'Covered', total: 'Not counted separately', excluded: false };
  if (row.otCents !== undefined && row.totalCents !== undefined) {
    return {
      ot: formatMoney(row.otCents, model.settings),
      total: formatMoney(row.totalCents, model.settings),
      excluded: false,
    };
  }
  if (row.unknownReason === 'fx-missing' && row.rate) {
    return {
      ot: localAmount(row.localOtCents, row.rate.currency),
      total: localAmount(row.localTotalCents, row.rate.currency),
      excluded: true,
    };
  }
  return { ot: 'Unavailable', total: 'Unavailable', excluded: true };
}

function IncompleteBadge({ label = 'Draft OT memo is incomplete' }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
      role="img"
      aria-label={label}
      title="Some rows are missing amounts, currency conversion or frozen data."
    >
      <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
      Incomplete
    </span>
  );
}

function MemoGroup({ group, model }: { group: ReportPayMemoGroup; model: ReportPayMemoModel }) {
  return (
    <div
      className="rounded border border-[color:var(--ui-border)]"
      data-report-pay-group={group.key}
      data-report-pay-group-kind={group.kind}
      data-report-pay-group-section={group.section}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-[color:var(--ui-border)] bg-[var(--ui-item-hover-bg)] px-2 py-1">
        <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">
          {group.kind === 'line' ? 'Budget line' : 'Day'}
        </span>
        <span className="text-[11px] font-semibold text-[color:var(--ui-text-strong)]">
          {group.label}
        </span>
        {group.detail && (
          <span className="text-[10px] text-[color:var(--ui-text-muted)]">{group.detail}</span>
        )}
        {group.incomplete && (
          <span className="text-[10px] font-medium text-amber-700">Partial</span>
        )}
        <span className="ml-auto whitespace-nowrap text-[11px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">
          {group.countedCount === 0 && group.unknownCount > 0
            ? 'No converted amounts'
            : formatMoney(group.totalCents, model.settings)}
        </span>
      </div>
      <div className="divide-y divide-[color:var(--ui-border)]">
        {group.rows.map(row => {
          const amounts = rowAmounts(row, model);
          return (
            <div
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 px-2 py-1"
              data-report-pay-row
              data-report-pay-row-covered={row.covered ? 'true' : undefined}
              data-report-pay-row-section={row.section}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="truncate text-[11px] text-[color:var(--ui-text-strong)]">
                    {row.name}
                  </span>
                  <span className="text-[10px] text-[color:var(--ui-text-faint)]">
                    {row.dayLabel}
                  </span>
                </div>
                {(row.attributionNote || row.issues.length > 0) && (
                  <div className="text-[10px] text-amber-700">
                    {[...(row.attributionNote ? [row.attributionNote] : []), ...row.issues].join(' · ')}
                  </div>
                )}
              </div>
              <span
                className="whitespace-nowrap text-right text-[11px] tabular-nums text-[color:var(--ui-text-muted)]"
                title="Overtime"
              >
                {amounts.ot}
              </span>
              <span
                className="whitespace-nowrap text-right text-[11px] font-medium tabular-nums text-[color:var(--ui-text-strong)]"
                title="Total pay"
              >
                {amounts.total}
              </span>
              {amounts.excluded && row.unknownReason === 'fx-missing' && (
                <span className="col-span-3 text-[10px] text-amber-700">
                  Excluded from {model.baseCurrency} totals — no usable currency conversion.
                </span>
              )}
              {amounts.excluded && row.unknownReason !== 'fx-missing' && (
                <span className="col-span-3 text-[10px] text-amber-700">
                  Excluded from totals — amount unavailable.
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SectionBody({ section, model, emptyLabel, idPrefix }: {
  section: ReportPayMemoSection;
  model: ReportPayMemoModel;
  emptyLabel: string;
  idPrefix: string;
}) {
  return (
    <>
      {section.notes.length > 0 && (
        <ul className="space-y-0.5 text-[10px] text-amber-700" id={`${idPrefix}-notes`} data-report-pay-notes>
          {section.notes.map(note => <li key={note}>{note}</li>)}
        </ul>
      )}
      {section.groups.length === 0 ? (
        <p className="py-1 text-[11px] text-[color:var(--ui-text-muted)]" data-report-pay-memo-empty>
          {emptyLabel}
        </p>
      ) : (
        <div className="space-y-2">
          {section.groups.map(group => <MemoGroup key={group.key} group={group} model={model} />)}
        </div>
      )}
      {section.groups.length > 0 && (
        <div
          className="flex flex-wrap items-baseline justify-end gap-x-4 gap-y-1 border-t border-[color:var(--ui-border)] pt-1.5 text-[11px]"
          data-report-pay-totals
          data-report-pay-totals-section={section === model.confirmed ? 'confirmed' : 'draft'}
        >
          {section.totals.countedCount === 0 && section.totals.unknownCount > 0 ? (
            <span className="text-[11px] font-medium text-amber-700" data-report-pay-no-converted>
              No converted pay amounts — excluded rows remain unknown, not zero.
            </span>
          ) : (
            <>
              <span className="text-[color:var(--ui-text-muted)]">
                {section.incomplete ? 'Known OT (partial)' : 'OT'}{' '}
                <strong
                  className="font-semibold tabular-nums text-[color:var(--ui-text-strong)]"
                  data-report-pay-ot
                >
                  {formatMoney(section.totals.otCents, model.settings)}
                </strong>
              </span>
              <span className="text-[color:var(--ui-text-muted)]">
                {section.incomplete ? 'Known total (partial)' : 'Total'}{' '}
                <strong
                  className="font-semibold tabular-nums text-[color:var(--ui-text-strong)]"
                  data-report-pay-total
                >
                  {formatMoney(section.totals.totalCents, model.settings)}
                </strong>
              </span>
            </>
          )}
        </div>
      )}
    </>
  );
}

/**
 * RM-361 Wave 4 — opt-in, read-only overtime memo shown under the Cost Report
 * sheet. Closed by default so no money is exposed until the user asks for it;
 * opening it never edits, posts or changes any Cost Report total, and prints
 * never include it. Confirmed and draft figures are separate disclosures and
 * are never combined; the pure model lives in `lib/budget/reportPayMemo.ts`.
 */
export function ReportPayMemo({ model }: { model: ReportPayMemoModel }) {
  const [open, setOpen] = React.useState(false);
  const [draftsOpen, setDraftsOpen] = React.useState(false);
  const panelId = React.useId();
  const draftsPanelId = React.useId();
  const period = model.from || model.to
    ? `${model.from || '…'} → ${model.to || '…'}`
    : 'all time';
  const label = 'OT memo';

  return (
    <section
      className="shrink-0 border-t border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]"
      aria-label={label}
      data-report-pay-memo
    >
      <div className="flex min-h-[32px] items-center gap-2 px-3 py-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">
          {label}
        </span>
        <span className="rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--ui-text-muted)]">
          Informational · not in cost totals
        </span>
        {open && model.incomplete && (
          <span data-report-pay-memo-incomplete>
            <IncompleteBadge label="OT memo has incomplete rows in one or more sections" />
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen(value => !value)}
          aria-expanded={open}
          aria-controls={panelId}
          className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)]"
          data-report-pay-memo-toggle
        >
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          {open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        </button>
      </div>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label={label}
          className="max-h-[50vh] space-y-3 overflow-auto border-t border-[color:var(--ui-border)] px-3 py-2"
          data-report-pay-memo-panel
        >
          <p className="text-[10px] text-[color:var(--ui-text-faint)]" data-report-pay-memo-scope>
            As of {model.asOf || '—'} · Period: {period} · Base currency: {model.baseCurrency}
          </p>

          <section className="space-y-1.5" aria-label="Confirmed overtime memo" data-report-pay-confirmed>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[11px] font-semibold text-[color:var(--ui-text-strong)]">
                Confirmed OT memo
              </h3>
              <span className="rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] text-[color:var(--ui-text-muted)]">
                Latest confirmed per day · frozen rows only
              </span>
              {model.confirmed.incomplete && <IncompleteBadge label="Confirmed OT memo is incomplete" />}
              <span className="ml-auto text-[10px] text-[color:var(--ui-text-faint)]">
                {model.confirmed.totals.reportCount} report{model.confirmed.totals.reportCount === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-[11px] text-[color:var(--ui-text-muted)]">
              Frozen confirmation snapshots for the latest confirmed revision of each report in scope — current
              correction edits never change them. Excluded from Actual, Committed, ETC, EFC and variance; never
              posted to Expenses.
            </p>
            <SectionBody
              section={model.confirmed}
              model={model}
              emptyLabel="No confirmed reports in this scope."
              idPrefix="report-pay-confirmed"
            />
          </section>

          <section
            className="space-y-1.5 border-t border-[color:var(--ui-border)] pt-2"
            aria-label="Draft overtime estimates"
            data-report-pay-drafts
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[11px] font-semibold text-[color:var(--ui-text-strong)]">
                Draft estimates
              </h3>
              <span className="rounded border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[10px] text-[color:var(--ui-text-muted)]">
                Not confirmed · shown separately
              </span>
              {draftsOpen && model.drafts.incomplete && <IncompleteBadge label="Draft estimates are incomplete" />}
              <button
                type="button"
                onClick={() => setDraftsOpen(value => !value)}
                aria-expanded={draftsOpen}
                aria-controls={draftsPanelId}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)]"
                data-report-pay-drafts-toggle
              >
                {draftsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
                {draftsOpen ? 'Hide draft estimates' : 'Show draft estimates'}
              </button>
            </div>
            {draftsOpen && (
              <div
                id={draftsPanelId}
                role="region"
                aria-label="Draft overtime estimates"
                className="space-y-1.5"
                data-report-pay-drafts-panel
              >
                <p className="text-[11px] text-[color:var(--ui-text-muted)]">
                  Draft estimates from saved draft Daily Reports, including correction drafts. Never added to
                  confirmed figures or any Cost Report total. Confirming a report freezes a new snapshot.
                </p>
                <SectionBody
                  section={model.drafts}
                  model={model}
                  emptyLabel="No captured draft pay in this scope."
                  idPrefix="report-pay-drafts"
                />
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
