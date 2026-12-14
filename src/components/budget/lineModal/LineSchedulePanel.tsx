import React from 'react';
import { ChevronDown, Unlink } from 'lucide-react';
import type { BudgetLine, BudgetLineSource } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { formatMoney } from '../../../lib/budget/format';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { QtyStateSummary, lineCurrencySettings, type LineLinkOption } from './lineModalShared';

function ImpactMetric({ label, value, testKey }: { label: string; value: string; testKey: string }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0" data-budget-impact={testKey}>
      <span className="text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">{label}</span>
      <span className="text-xs font-semibold text-[color:var(--ui-text-strong)] truncate">{value}</span>
    </div>
  );
}

function impactText(
  line: BudgetLine,
  qtyState: BudgetQtyState | null,
): string {
  if (!line.source) {
    if (line.qtyFormula) {
      return 'No schedule link. Qty comes from the Qty formula — linking a source would still be overridden by the formula.';
    }
    return 'No schedule link — Qty is manual. Linking a source makes the quantity follow the schedule live.';
  }
  if (line.qtyFormula) {
    return 'The Qty formula wins over the schedule — effective Qty comes from the formula. Clear it on Formulas to follow the live schedule count.';
  }
  if (qtyState?.mode === 'pinned') {
    return `Pinned at ${qtyState.qty}; the schedule now reports ${qtyState.scheduleQty ?? 0}. Unpin to follow the schedule automatically and recalculate the total.`;
  }
  return `Following the schedule live — schedule changes update Qty and the line total automatically. Pin to freeze Qty at ${qtyState?.qty ?? line.qty}.`;
}

export function LineSchedulePanel({
  line, computed, model, editable, qtyState, linkOptions, currentLinkId, currentLinkLabel,
  onLink, onUnlink, onPin, onUnpin,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  editable: boolean;
  qtyState: BudgetQtyState | null;
  linkOptions: LineLinkOption[];
  currentLinkId: string;
  currentLinkLabel: string;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}) {
  const [linkOpen, setLinkOpen] = React.useState(false);
  const lineSettings = lineCurrencySettings(model, computed);
  const hasSource = !!line.source;
  const scheduleCount = qtyState?.scheduleQty;
  const showBaseConversion = !!computed && computed.currency !== (model.settings.currency || 'USD');

  return (
    <div className="space-y-4" data-budget-line-schedule>
      <section className="space-y-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Schedule source</h3>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <DropdownMenu
              open={linkOpen}
              onOpenChange={setLinkOpen}
              width="w-64"
              theme="light"
              searchable
              searchPlaceholder="Search the schedule…"
              trigger={
                <Button variant="outline" className="w-full justify-between" disabled={!editable}>
                  <span className="truncate">{linkOptions.find(option => option.id === currentLinkId)?.label || (line.source ? currentLinkLabel : 'Not linked')}</span>
                  <ChevronDown className="w-3 h-3 shrink-0" />
                </Button>
              }
            >
              {linkOptions.map(option => (
                <DropdownItem
                  key={option.id}
                  onClick={() => { setLinkOpen(false); onLink(option.source); }}
                  icon={option.id === currentLinkId ? <span className="text-[10px]">✓</span> : undefined}
                >
                  <span className="truncate">{option.label}</span>
                  <span className="ml-2 text-[10px] text-[color:var(--ui-text-faint)]">{option.group}</span>
                </DropdownItem>
              ))}
            </DropdownMenu>
          </div>
          {line.source && editable && (
            <Button variant="subtle" onClick={onUnlink} title="Unlink from the schedule">
              <Unlink className="w-3.5 h-3.5" /> Unlink
            </Button>
          )}
        </div>
        <p className="text-[10px] text-[color:var(--ui-text-faint)]">
          {hasSource
            ? 'The source derives the quantity from the schedule unless pinned or overridden by a formula.'
            : 'Not linked — quantity is edited manually on General.'}
        </p>
      </section>

      <section className="space-y-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Live quantity</h3>
        <QtyStateSummary
          line={line}
          computed={computed}
          qtyState={qtyState}
          currentLinkLabel={currentLinkLabel}
          editable={editable}
          onPin={onPin}
          onUnpin={onUnpin}
        />
      </section>

      <section className="space-y-2" data-budget-link-impact>
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Impact</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2">
          <ImpactMetric label="Effective Qty" value={String(computed?.qty ?? line.qty)} testKey="qty" />
          {hasSource && (
            <ImpactMetric
              label="Schedule count"
              value={scheduleCount == null ? '—' : String(scheduleCount)}
              testKey="schedule-qty"
            />
          )}
          <ImpactMetric
            label="Line total"
            value={computed ? formatMoney(computed.localTotalCents, lineSettings) : '—'}
            testKey="total"
          />
          {showBaseConversion && computed && (
            <ImpactMetric
              label="Base total"
              value={formatMoney(computed.totalCents, model.settings)}
              testKey="base-total"
            />
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">{impactText(line, qtyState)}</p>
      </section>
    </div>
  );
}
