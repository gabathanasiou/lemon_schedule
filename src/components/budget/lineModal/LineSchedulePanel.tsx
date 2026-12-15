import React from 'react';
import { ChevronDown, Link2, Pin, Sigma, Unlink } from 'lucide-react';
import {
  SearchMenu, type SearchMenuGroup, type SearchMenuItem, type SearchMenuHandle,
} from '@gabriel/ui-kit';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { previewBudgetLineQty } from '../../../lib/budget/lineQty';
import { formatMoney } from '../../../lib/budget/format';
import Button from '../../Button';
import {
  buildScheduleLinkOptions, SCHEDULE_LINK_GROUP_LABELS,
  type ScheduleLinkGroupKey, type ScheduleLinkOption,
} from '../ScheduleLinkField';
import { LineInfoHint, lineCurrencySettings, qtyStateDataAttrs } from './lineModalShared';

function deltaText(next: number, current: number, settings: Parameters<typeof formatMoney>[1]): string {
  const diff = next - current;
  if (diff === 0) return 'no change';
  return `${diff > 0 ? '+' : ''}${formatMoney(diff, settings)}`;
}

const scheduleCountLabel = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

interface ScheduleSourceMenuItem extends SearchMenuItem {
  scheduleOption?: ScheduleLinkOption;
}

export function LineSchedulePanel({
  line, computed, model, project, editable, qtyState, currentLinkId, currentLinkLabel, sourceIssue,
  onLink, onUnlink, onPin, onUnpin,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  editable: boolean;
  qtyState: BudgetQtyState | null;
  currentLinkId: string;
  currentLinkLabel: string;
  sourceIssue?: string | null;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}) {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerWidth, setPickerWidth] = React.useState(0);
  const pickerAnchorRef = React.useRef<HTMLDivElement>(null);
  const pickerTriggerRef = React.useRef<HTMLButtonElement>(null);
  const pickerMenu = React.useRef<SearchMenuHandle>(null);
  const lineSettings = lineCurrencySettings(model, computed);
  const hasSource = !!line.source;
  const options = React.useMemo(
    () => buildScheduleLinkOptions(project, model.quantities),
    [project, model.quantities],
  );
  const selectedOption = options.find(option => option.id === currentLinkId);
  const currentSourceLabel = selectedOption?.label || currentLinkLabel || 'Linked source';
  const triggerLabel = hasSource ? currentSourceLabel : 'Not linked — manual';

  /* The expandable SearchMenu stretches to the modal column via CSS, while its
     PANEL width follows the measured column so it matches the old inline picker. */
  React.useLayoutEffect(() => {
    const el = pickerAnchorRef.current;
    if (!el) return;
    const win = el.ownerDocument.defaultView;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width * 100) / 100;
      setPickerWidth(prev => (prev === next ? prev : next));
    };
    measure();
    if (!win?.ResizeObserver) return;
    const ro = new win.ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* Esc/select restore focus through the kit; a pointer click-away blurs the
     field without stealing focus from the clicked control — return focus to
     the trigger whenever it did not land on another interactive control
     (the modal dialog container / document body count as "return to trigger"). */
  const handlePickerClose = React.useCallback(() => {
    setPickerOpen(false);
    const root = pickerAnchorRef.current;
    const win = root?.ownerDocument.defaultView;
    win?.requestAnimationFrame(() => {
      const doc = root?.ownerDocument;
      const active = doc?.activeElement as HTMLElement | null;
      const outsideInteractive = !!active
        && active !== doc?.body
        && active !== doc?.documentElement
        && !root?.contains(active)
        && active.matches('a[href], button, input, select, textarea, [contenteditable="true"], [tabindex]:not([tabindex="-1"])');
      if (!outsideInteractive) pickerTriggerRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const handlePickerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !pickerOpen) return;
    const target = event.target as HTMLElement | null;
    if (!target?.matches('[data-search-input]')) return;
    /* Tab completes the highlighted row (accordion category or source) like
       Enter, keeping the old picker's keyboard contract. */
    event.preventDefault();
    event.stopPropagation();
    pickerMenu.current?.activateHighlighted();
  };

  const { pickerItems, pickerGroups } = React.useMemo(() => {
    const items: ScheduleSourceMenuItem[] = options.map(option => ({
      id: option.id,
      label: option.label,
      detail: `${scheduleCountLabel(option.count)}${option.detail ? ` · ${option.detail}` : ''}`,
      group: option.group,
      keywords: option.keywords,
      scheduleOption: option,
    }));
    const groups: SearchMenuGroup[] = (Object.keys(SCHEDULE_LINK_GROUP_LABELS) as ScheduleLinkGroupKey[])
      .map(key => ({
        key,
        label: SCHEDULE_LINK_GROUP_LABELS[key],
        count: options.filter(option => option.group === key).length,
      }));
    return { pickerItems: items, pickerGroups: groups };
  }, [options]);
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
  const sourceHint = hasSource
    ? [
      'Qty follows the schedule unless pinned or overridden by a formula.',
      ...(qtyState?.mode === 'pinned' ? ['Choosing a source follows it live and clears the pin.'] : []),
      ...(qtyState ? [`Unlink keeps the charged ${unitCountText(qtyState.qty)} (${currentTotal}).`] : []),
    ].join('\n• ')
    : 'Not linked — edit Qty manually on General.\n• Choose a source to follow the live schedule (a Qty formula still wins).';

  return (
    <div className="space-y-4" data-budget-line-schedule>
      <section className="space-y-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Schedule source</h3>
          <LineInfoHint label="About schedule sources" content={sourceHint} />
        </div>
        <div className="flex items-center gap-2">
          <div
            ref={pickerAnchorRef}
            className="relative flex-1 min-w-0 w-full [&>[data-search-menu]]:w-full! [&>[data-search-menu]>div:first-child]:w-full!"
            data-budget-source-picker
            data-schedule-link-field
            data-schedule-link-current={hasSource ? currentLinkId : ''}
            onKeyDown={handlePickerKeyDown}
          >
            <SearchMenu
              ref={pickerMenu}
              mode="expandable"
              theme="light"
              items={pickerItems}
              groups={pickerGroups}
              placeholder="Search schedule sources…"
              expandableGroups
              groupExpandMode="single"
              selectedId={hasSource ? currentLinkId : undefined}
              collapsedWidth="auto"
              expandedWidth={Math.max(240, pickerWidth || 280)}
              panelMinWidth={280}
              maxMenuHeight={320}
              onOpenChange={setPickerOpen}
              onClose={handlePickerClose}
              onSelect={item => {
                const match = pickerItems.find(candidate => candidate.id === item.id);
                if (match?.scheduleOption) onLink(match.scheduleOption.source);
              }}
              renderItem={item => (
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.detail && <span className="shrink-0 truncate text-[11px] opacity-70">{item.detail}</span>}
                </span>
              )}
              renderTrigger={({ open, expanded, toggle }) => (
                <Button
                  ref={pickerTriggerRef}
                  type="button"
                  variant="outline"
                  disabled={!editable}
                  tabIndex={expanded ? -1 : 0}
                  aria-label={`Link to schedule: ${triggerLabel}`}
                  aria-haspopup="listbox"
                  aria-expanded={open}
                  data-search-trigger
                  data-budget-source-trigger
                  data-budget-source-current={hasSource ? currentLinkId : ''}
                  className="w-full justify-between gap-2 font-normal!"
                  onClick={toggle}
                >
                  <span className={`min-w-0 flex-1 truncate text-left ${hasSource ? '' : 'text-[color:var(--ui-text-muted)]'}`}>
                    {triggerLabel}
                  </span>
                  <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" aria-hidden="true" />
                </Button>
              )}
            />
          </div>
          {hasSource && (
            <Button variant="subtle" onClick={onUnlink} disabled={!editable} title="Unlink from the schedule">
              <Unlink className="w-3.5 h-3.5" /> Unlink
            </Button>
          )}
        </div>
        {sourceIssue && (
          <p data-budget-source-missing className="text-[11px] leading-relaxed text-amber-700">
            Missing schedule target — {sourceIssue}. Relink or unlink.
          </p>
        )}
      </section>

      <section className="space-y-1.5" data-budget-line-qty>
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Quantity</h3>
        {computed && qtyState ? (
          <div className="space-y-1" {...qtyStateDataAttrs(qtyState)} data-budget-line-comparison>
            {qtyState.mode === 'formula' ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--ui-text-muted)]">
                <Sigma className="w-3.5 h-3.5 shrink-0" />
                <span>Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · Formula</span>
                <LineInfoHint
                  label="About formula quantity"
                  content={hasSource
                    ? `Formula wins over the schedule (now ${qtyState.scheduleQty ?? 0}).\n• Clearing Qty formula ${line.qtyOverride != null ? `restores the pin at ${line.qtyOverride}` : 'resumes following the schedule'}.`
                    : `Qty formula drives the charged total (${currentTotal}).\n• Clear it on Formulas to edit Qty manually.`}
                />
              </div>
            ) : qtyState.mode === 'pinned' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--ui-text-muted)]">
                  <Pin className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Pinned at <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · schedule now {qtyState.scheduleQty ?? 0}
                  </span>
                  <Button variant="subtle" onClick={onUnpin} disabled={!editable} title="Follow the schedule again">
                    <Pin className="w-3 h-3" /> Unpin
                  </Button>
                  <LineInfoHint
                    label="About pinned quantity"
                    content="Schedule changes leave the pinned Qty and total unchanged.\n• Unpin follows live; editing Qty on General updates the pin."
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-budget-follow-preview>
                  Using {unitCountText(qtyState.qty)} · <strong className="text-[color:var(--ui-text-strong)]">{currentTotal}</strong>
                  {followPreview ? (
                    <>
                      {' '}→ follow {unitCountText(qtyState.scheduleQty ?? 0)} · <strong className="text-[color:var(--ui-text-strong)]">{formatMoney(followPreview.localTotalCents, lineSettings)}</strong>
                      {' '}({deltaText(followPreview.localTotalCents, computed.localTotalCents, lineSettings)})
                    </>
                  ) : (
                    <> · unpin to follow {unitCountText(qtyState.scheduleQty ?? 0)} live</>
                  )}
                </p>
                {showBaseConversion && followPreview && (
                  <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]" data-budget-follow-preview-base>
                    Base {formatMoney(computed.totalCents, model.settings)} → {formatMoney(followPreview.totalCents, model.settings)}
                    {' '}({deltaText(followPreview.totalCents, computed.totalCents, model.settings)})
                  </p>
                )}
              </>
            ) : qtyState.mode === 'linked' ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--ui-text-muted)]">
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Following the schedule live · Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
                </span>
                <Button variant="subtle" onClick={() => onPin(qtyState.scheduleQty ?? qtyState.qty)} disabled={!editable} title="Freeze the current quantity">
                  <Pin className="w-3 h-3" /> Pin
                </Button>
                <LineInfoHint
                  label="About following the schedule"
                  content={`Schedule changes update Qty and total live.\n• Pin freezes ${unitCountText(qtyState.qty)}; editing Qty pins a new value.`}
                />
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--ui-text-muted)]">
                <span>Manual · Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong></span>
                <LineInfoHint label="About manual quantity" content="Not linked to the schedule; edit Qty on General." />
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[color:var(--ui-text-muted)]">No computed quantity available.</p>
        )}
      </section>
    </div>
  );
}
