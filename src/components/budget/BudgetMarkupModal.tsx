import React from 'react';
import { Percent, Trash2 } from 'lucide-react';
import type { BudgetMarkup, BudgetSettings } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { budgetGroupRollup } from '../../lib/budget/model';
import { formatMoney } from '../../lib/budget/format';
import {
  isEstimatedIncentiveMarkup, isWholeBudgetMarkup, markupMarksUpLabel,
} from '../../lib/budget/markupScope';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Checkbox from '../Checkbox';
import { GroupColorDot } from './GroupColorDot';
import { SettingSelect } from './SettingSelect';
import { BudgetField, BudgetInput, MoneyField, NumberField } from './fields';
import { MARKUP_KIND_OPTIONS } from '../../lib/budget/libraryCatalog';

const MARKUP_CALC_OPTIONS = [
  { v: 'percent' as const, l: 'Percent' },
  { v: 'flat' as const, l: 'Flat' },
];

const COMPOUND_OPTIONS = [
  { v: 'no' as const, l: 'No' },
  { v: 'yes' as const, l: 'Yes' },
];
const SCOPE_OPTIONS = [
  { v: 'all' as const, l: 'Whole budget' },
  { v: 'groups' as const, l: 'Selected groups' },
];
const CREDIT_TREATMENT_OPTIONS = [
  { v: 'ordinary' as const, l: 'Cost reduction' },
  { v: 'incentive' as const, l: 'Estimated incentive' },
];

/**
 * The ONE markup editor (roadmap 410 + package E) — opened from the Budget
 * sheet's New markup / row (i) and from Library → Markups. Commits each field
 * on blur/pick straight into `SET_BUDGET_LIBRARY` (no Save button); read-only
 * disables every write. Shows scope preview (matching lines, qualifying
 * amount, fringe treatment, rate, signed result) and gross/incentives/net.
 */
export function BudgetMarkupModal({
  open, markup, settings, readOnly, model, onClose, onUpdate, onDelete,
}: {
  open: boolean;
  markup?: BudgetMarkup;
  settings: BudgetSettings;
  model?: BudgetModel;
  readOnly: boolean;
  onClose: () => void;
  onUpdate: (updates: Partial<BudgetMarkup>) => void;
  onDelete: () => void;
}) {
  if (!markup) return null;
  const isPercent = markup.calc === 'percent';
  const wholeBudget = isWholeBudgetMarkup(markup);
  const scoped = !wholeBudget;
  const incentive = isEstimatedIncentiveMarkup(markup);
  const budget = model?.budget;
  const customGroups = (budget?.groups || []).filter(group => !budgetGroupRollup(group.id));
  const selectedGroups = markup.appliesTo?.groups || [];
  const legacyLimits = scoped && (
    !!markup.appliesTo?.categories?.length
    || !!markup.appliesTo?.accounts?.length
    || selectedGroups.some(id => !customGroups.some(group => group.id === id))
  );
  const computed = model?.markups.find(row => row.markup.id === markup.id);
  const money = (cents: number) => formatMoney(cents, settings);
  const signedMoney = (cents: number) => cents < 0 ? `−${money(Math.abs(cents))}` : money(cents);
  const previewRate = isPercent
    ? `${markup.percent ?? 0}%`
    : `${money(Math.abs(markup.amountCents || 0))} flat`;
  const previewSign = markup.kind === 'discount' || markup.kind === 'credit' ? -1 : 1;
  const setScopeWhole = () => onUpdate({ appliesTo: { all: true } });
  const setScopeGroups = (groups: string[]) => onUpdate({
    appliesTo: { groups },
    // New scoped adjustments are non-compounding in V1.
    compound: false,
  });
  const previewFringes = legacyLimits
    ? 'Existing category/account limits kept'
    : wholeBudget ? 'All included lines' : 'Matching selected groups';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Markup — ${markup.name}`}
      icon={<Percent className="w-3.5 h-3.5" />}
      width="max-w-lg"
      footer={
        <ModalFooter>
          <ModalFooterButton variant="danger" className="mr-auto" onClick={onDelete} disabled={readOnly}>
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </ModalFooterButton>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div key={markup.id} className="px-5 py-4 space-y-3" data-budget-markup-editor>
        <BudgetField label="Name">
          <BudgetInput value={markup.name} onCommit={v => onUpdate({ name: v })} readOnly={readOnly} />
        </BudgetField>
        <BudgetField label="Kind">
          <SettingSelect
            value={markup.kind}
            options={MARKUP_KIND_OPTIONS}
            onChange={v => onUpdate({
              kind: v as BudgetMarkup['kind'],
              ...(v === 'credit' ? {} : { estimatedIncentive: undefined }),
            })}
            disabled={readOnly}
            ariaLabel="Markup kind"
          />
        </BudgetField>
        {markup.kind === 'credit' && (
          <BudgetField label="Treatment">
            <SettingSelect
              value={incentive ? 'incentive' : 'ordinary'}
              options={CREDIT_TREATMENT_OPTIONS}
              onChange={v => onUpdate({ estimatedIncentive: v === 'incentive' ? true : undefined })}
              disabled={readOnly}
              ariaLabel="Credit treatment"
            />
          </BudgetField>
        )}
        <BudgetField label="Calc">
          <SettingSelect
            value={markup.calc}
            options={MARKUP_CALC_OPTIONS}
            onChange={v => onUpdate({ calc: v as BudgetMarkup['calc'] })}
            disabled={readOnly}
            ariaLabel="Markup calculation"
          />
        </BudgetField>
        {isPercent ? (
          <BudgetField label="Percent">
            <div className="flex items-center gap-1 min-w-0">
              <NumberField
                value={Number(markup.percent) || 0}
                min={-1_000_000}
                max={1_000_000}
                step={0.5}
                readOnly={readOnly}
                ariaLabel="Markup percent"
                onCommit={v => onUpdate({ percent: v })}
              />
              <span className="shrink-0 text-xs text-[color:var(--ui-text-faint)]">%</span>
            </div>
          </BudgetField>
        ) : (
          <BudgetField label="Amount">
            <MoneyField
              cents={markup.amountCents || 0}
              onCommit={cents => onUpdate({ amountCents: cents })}
              readOnly={readOnly}
              symbol={settings.currencySymbol || settings.currency}
              ariaLabel="Markup amount"
            />
          </BudgetField>
        )}
        <BudgetField label="Scope">
          <SettingSelect
            value={wholeBudget ? 'all' : 'groups'}
            options={SCOPE_OPTIONS}
            onChange={v => {
              if (v === 'all') setScopeWhole();
              else setScopeGroups(selectedGroups.filter(id => customGroups.some(group => group.id === id)));
            }}
            disabled={readOnly}
            ariaLabel="Markup scope"
          />
        </BudgetField>
        {!wholeBudget && (
          <div className="rounded-md border border-[var(--ui-border)] px-3 py-2 space-y-1.5" data-markup-group-scope>
            <p className="text-[10px] leading-snug text-[color:var(--ui-text-muted)]">
              Match ANY selected group; each included line counts once. An empty selection contributes zero.
              {legacyLimits ? ' Existing category/account limits are kept until you change the group selection.' : ''}
            </p>
            {customGroups.length === 0 ? (
              <p className="text-[11px] text-[color:var(--ui-text-muted)]">No custom groups in the shared Library yet.</p>
            ) : customGroups.map(group => {
              const checked = selectedGroups.includes(group.id);
              return (
                <Checkbox
                  key={group.id}
                  variant="plain"
                  checked={checked}
                  disabled={readOnly}
                  onChange={on => {
                    const next = on
                      ? [...new Set([...selectedGroups.filter(id => customGroups.some(item => item.id === id)), group.id])]
                      : selectedGroups.filter(id => id !== group.id);
                    setScopeGroups(next);
                  }}
                  label={(
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[color:var(--ui-text-strong)]">
                      <GroupColorDot color={group.color} /> {group.name}
                    </span>
                  )}
                />
              );
            })}
          </div>
        )}
        <BudgetField label="Compound">
          <SettingSelect
            value={markup.compound && !scoped ? 'yes' : 'no'}
            options={COMPOUND_OPTIONS}
            onChange={v => onUpdate({ compound: v === 'yes' })}
            disabled={readOnly || scoped}
            ariaLabel="Compound markup"
            title={scoped ? 'Scoped adjustments are non-compounding in V1' : undefined}
          />
        </BudgetField>
        {scoped && (
          <p className="pl-[104px] text-[10px] leading-snug text-[color:var(--ui-text-muted)]">
            Scoped adjustments are non-compounding in V1 — they never feed their own or another adjustment’s base.
          </p>
        )}
        <div className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2.5 space-y-1 text-[11px]" data-markup-preview>
          <div className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Effect preview</div>
          {computed ? (
            <>
              <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 tabular-nums">
                <span className="text-[color:var(--ui-text-muted)]">Scope</span>
                <span className="text-right text-[color:var(--ui-text-strong)]">{previewFringes}</span>
                <span className="text-[color:var(--ui-text-muted)]">Included lines matched</span>
                <span className="text-right">{computed.qualifyingLineCount}</span>
                <span className="text-[color:var(--ui-text-muted)]">Qualifying base / fringes</span>
                <span className="text-right">{money(computed.qualifyingBaseCents)} / {money(computed.qualifyingFringeCents)}</span>
                <span className="text-[color:var(--ui-text-muted)]">Fringe treatment</span>
                <span className="text-right">{markupMarksUpLabel(markup)}</span>
                <span className="text-[color:var(--ui-text-muted)]">Rate</span>
                <span className="text-right">{previewRate}</span>
                <span className="font-medium text-[color:var(--ui-text-strong)]">Signed result</span>
                <span className="text-right font-semibold tabular-nums text-[color:var(--ui-text-strong)]" data-markup-preview-result>
                  {signedMoney(previewSign * computed.cents)}
                </span>
              </div>
              {computed.explanation && (
                <p className="text-amber-700" data-markup-preview-explanation>{computed.explanation}</p>
              )}
              {model && (
                <div className="mt-1.5 border-t border-[var(--ui-border)] pt-1.5 grid grid-cols-[1fr_auto] gap-x-3 tabular-nums">
                  <span className="text-[color:var(--ui-text-muted)]">Gross after ordinary adjustments</span>
                  <span className="text-right">{money(model.totals.grossTotalCents)}</span>
                  <span className="text-[color:var(--ui-text-muted)]">Estimated incentives</span>
                  <span className="text-right">{signedMoney(model.totals.estimatedIncentiveCents)}</span>
                  <span className="font-medium text-[color:var(--ui-text-strong)]">Net estimate</span>
                  <span className="text-right font-medium">{money(model.totals.netTotalCents)}</span>
                </div>
              )}
            </>
          ) : (
            <p className="text-[color:var(--ui-text-muted)]">Add matching lines to preview the effect.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
