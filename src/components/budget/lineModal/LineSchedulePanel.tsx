import React from 'react';
import { ChevronDown, Link2, Pin, Unlink } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { previewBudgetLineQty } from '../../../lib/budget/lineQty';
import { formatMoney } from '../../../lib/budget/format';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { lineCurrencySettings, qtyStateDataAttrs, type LineLinkOption } from './lineModalShared';

function deltaText(next: number, current: number, settings: Parameters<typeof formatMoney>[1]): string {
  const diff = next - current;
  if (diff === 0) return 'no change';
  return `${diff > 0 ? '+' : ''}${formatMoney(diff, settings)}`;
}

export function LineSchedulePanel({
  line, computed, model, project, editable, qtyState, linkOptions, currentLinkId, currentLinkLabel, sourceIssue,
  onLink, onUnlink, onPin, onUnpin,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  editable: boolean;
  qtyState: BudgetQtyState | null;
  linkOptions: LineLinkOption[];
  currentLinkId: string;
  currentLinkLabel: string;
  sourceIssue?: string | null;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}) {
  const [linkOpen, setLinkOpen] = React.useState(false);
  const lineSettings = lineCurrencySettings(model, computed);
  const hasSource = !!line.source;
  const selectedOption = linkOptions.find(option => option.id === currentLinkId);
  const triggerLabel = hasSource
    ? (selectedOption?.label || currentLinkLabel || 'Linked source')
    : 'Not linked — manual';
  const baseCurrency = model.settings.currency || 'USD';
  const showBaseConversion = !!computed && computed.currency !== baseCurrency;
  const unit = (model.budget.units || []).find(item => item.id === line.unit);
  const unitCountText = (qty: number) => {
    const singular = (unit?.name || 'unit').toLocaleLowerCase();
    const plural = (unit?.plural || unit?.name || 'units').toLocaleLowerCase();
    return `${qty} ${qty === 1 ? singular : plural}`;
  };

  /** Follow/unpin preview priced by the ONE budget engine (caps, FX, fringes,
   *  adjustments) — never a second arithmetic path. */
  const followPreview = React.useMemo(() => {
    if (!line.source || qtyState?.mode !== 'pinned') return null;
    return previewBudgetLineQty(
      project,
      model.version.id,
      line.id,
      { qtyOverride: undefined },
      model.quantities,
    );
  }, [project, model.version.id, model.quantities, line.id, line.source, qtyState?.mode]);

  const currentTotal = computed ? formatMoney(computed.localTotalCents, lineSettings) : '—';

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
                  <span className="truncate">{triggerLabel}</span>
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
          {hasSource && (
            <Button variant="subtle" onClick={onUnlink} disabled={!editable} title="Unlink from the schedule">
              <Unlink className="w-3.5 h-3.5" /> Unlink
            </Button>
          )}
        </div>
        <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
          {hasSource
            ? `The source derives the quantity from the schedule unless pinned or overridden by a formula.${qtyState?.mode === 'pinned' ? ' Choosing a source follows it live and clears the pin.' : ''}`
            : 'Not linked — quantity is edited manually on General. Choose a source to follow the live schedule (a Qty formula still wins).'}
        </p>
        {sourceIssue && (
          <p data-budget-source-missing className="text-[11px] leading-relaxed text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
            Missing schedule target — {sourceIssue}. Relink or unlink; the charged Qty stays visible.
          </p>
        )}
        {hasSource && qtyState && (
          <p data-budget-unlink-note className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
            Unlink stops following and keeps the charged {unitCountText(qtyState.qty)} ({currentTotal}).
          </p>
        )}
      </section>

      <section className="space-y-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2" data-budget-line-qty>
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Quantity</h3>
        {computed && qtyState ? (
          <div className="space-y-2" {...qtyStateDataAttrs(qtyState)} data-budget-line-comparison>
            {qtyState.mode === 'formula' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]">
                  <Link2 className="w-3 h-3 shrink-0" />
                  <span>
                    Formula wins — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> from the Qty formula
                    {hasSource ? ` (schedule now ${qtyState.scheduleQty ?? 0})` : ''}.
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
                  {hasSource
                    ? `The schedule does not change the charged Qty or total (${currentTotal}) while the Qty formula is active. Clear it on Formulas to follow the schedule.`
                    : `The Qty formula drives the charged total (${currentTotal}). Clear it on Formulas to edit Qty manually.`}
                </p>
              </>
            ) : qtyState.mode === 'pinned' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]">
                  <Pin className="w-3 h-3 shrink-0" />
                  <span>
                    Pinned at <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · schedule now {qtyState.scheduleQty ?? 0}
                  </span>
                  <Button variant="subtle" onClick={onUnpin} disabled={!editable} title="Follow the schedule again">
                    <Pin className="w-3 h-3" /> Unpin
                  </Button>
                </div>
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-strong)]" data-budget-follow-preview>
                  Using {unitCountText(qtyState.qty)} · <strong>{currentTotal}</strong>.
                  {followPreview ? (
                    <>
                      {' '}Follow {unitCountText(qtyState.scheduleQty ?? 0)} → <strong>{formatMoney(followPreview.localTotalCents, lineSettings)}</strong>
                      {' '}({deltaText(followPreview.localTotalCents, computed.localTotalCents, lineSettings)}).
                    </>
                  ) : (
                    <> Unpin to follow {unitCountText(qtyState.scheduleQty ?? 0)} live.</>
                  )}
                </p>
                {showBaseConversion && followPreview && (
                  <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]" data-budget-follow-preview-base>
                    Base total {formatMoney(computed.totalCents, model.settings)} → {formatMoney(followPreview.totalCents, model.settings)}
                    {' '}({deltaText(followPreview.totalCents, computed.totalCents, model.settings)}).
                  </p>
                )}
                <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
                  Pinned: schedule changes leave the charged Qty and total unchanged. Unpin follows the schedule live; editing Qty on General updates the pin.
                </p>
              </>
            ) : qtyState.mode === 'linked' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]">
                  <Link2 className="w-3 h-3 shrink-0" />
                  <span>
                    Following the schedule live — {currentLinkLabel || 'the schedule'} · charged Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
                    {' '}· {currentTotal} (schedule now {qtyState.scheduleQty ?? 0}).
                  </span>
                  <Button variant="subtle" onClick={() => onPin(qtyState.scheduleQty ?? qtyState.qty)} disabled={!editable} title="Freeze the current quantity">
                    <Pin className="w-3 h-3" /> Pin
                  </Button>
                </div>
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
                  Following live: schedule changes update Qty and the total. Pin freezes {unitCountText(qtyState.qty)}; editing Qty on General pins a new value.
                </p>
              </>
            ) : (
              <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
                Manual — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · {currentTotal}. Not linked to the schedule; edit Qty on General.
              </p>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[color:var(--ui-text-muted)]">No computed quantity available.</p>
        )}
      </section>
    </div>
  );
}
