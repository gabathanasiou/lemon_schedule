import React from 'react';
import { Lock } from 'lucide-react';
import type { BudgetSettings } from '../../types';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';
import { formatMoney } from '../../lib/budget/format';
import type { FixedFeeConversionPlan } from '../../lib/budget/fixedFee';

/**
 * Confirmation for switching an existing line to a fixed-fee deal (package A).
 * Shows the before/after line amount, the grand-total effect, and what happens
 * to links, pins and dormant inputs. Nothing is written unless the producer
 * confirms; Cancel leaves the line exactly as it was.
 */
export function FixedFeeConversionModal({
  open, plan, settings, onCancel, onConfirm,
}: {
  open: boolean;
  plan: FixedFeeConversionPlan | null;
  settings: BudgetSettings;
  onCancel: () => void;
  onConfirm: (plan: FixedFeeConversionPlan) => void;
}) {
  if (!plan) return null;
  const money = (cents: number) => formatMoney(cents, { ...settings, decimals: 2, currencySymbol: plan.currencySymbol });
  const delta = plan.after.grandTotalCents - plan.before.grandTotalCents;
  const impacts: string[] = [];
  impacts.push('Qty and Multiplier become inactive and read as 1 everywhere (including formulas).');
  if (plan.impacts.linked) impacts.push('The schedule link and its pin stay attached, but the fixed Rate is no longer multiplied by scheduled days.');
  if (plan.impacts.clearsRateFormula && plan.impacts.clearsRateFormulaText) {
    impacts.push(`The Rate formula (${plan.impacts.clearsRateFormulaText}) is replaced by the fixed amount.`);
  }
  if (plan.impacts.clearsRateOverride) impacts.push('The stored Rate override is replaced by the fixed amount.');
  if (plan.impacts.keepsDormantQty || plan.impacts.keepsDormantMult) {
    impacts.push('Stored Qty/Multiplier values and formulas are kept dormant, not deleted.');
  }
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Convert to fixed fee"
      icon={<Lock className="w-3.5 h-3.5" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          <Button variant="subtle" onClick={onCancel}>Cancel</Button>
          <ModalFooterButton onClick={() => onConfirm(plan)}>Keep total as fixed fee</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="px-5 py-4 space-y-3 text-xs" data-budget-fixed-fee-conversion>
        <p className="text-[color:var(--ui-text-muted)]">
          Switch this line to <strong className="text-[color:var(--ui-text-strong)]">{plan.targetUnitName}</strong>.
          The line subtotal before fringes stays the same; fringes and adjustments recalculate normally.
        </p>
        <div className="rounded-lg border border-[var(--ui-border)] overflow-hidden">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)] border-b border-[var(--ui-border)]">
            <span>Estimate</span><span className="text-right">Before</span><span className="text-right">After</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 tabular-nums">
            <span>Line subtotal</span><span className="text-right">{money(plan.before.localBaseCents)}</span><span className="text-right">{money(plan.after.localBaseCents)}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 tabular-nums border-t border-[var(--ui-border)]/60">
            <span>Qty × Rate × Mult</span>
            <span className="text-right">{plan.before.qty} × {money(plan.before.rateCents)} × {plan.before.multiplier}</span>
            <span className="text-right">1 × {money(plan.after.rateCents)} × 1</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 tabular-nums font-medium border-t border-[var(--ui-border)]">
            <span>Line total</span><span className="text-right">{money(plan.before.localTotalCents)}</span><span className="text-right">{money(plan.after.localTotalCents)}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-1.5 tabular-nums border-t border-[var(--ui-border)]">
            <span>Budget grand total</span>
            <span className="text-right">{money(plan.before.grandTotalCents)} → {money(plan.after.grandTotalCents)}{delta !== 0 ? ` (${delta > 0 ? '+' : '−'}${money(Math.abs(delta))})` : ' (unchanged)'}</span>
          </div>
        </div>
        <ul className="list-disc pl-4 space-y-1 text-[color:var(--ui-text-muted)]">
          {impacts.map(line => <li key={line}>{line}</li>)}
        </ul>
      </div>
    </Modal>
  );
}
