import React from 'react';
import { Percent, Trash2 } from 'lucide-react';
import type { BudgetMarkup, BudgetSettings } from '../../types';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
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

/**
 * The ONE markup editor (roadmap 410) — opened from the Budget sheet's New
 * markup / row (i) and from Library → Markups. Commits each field on blur/pick
 * straight into `SET_BUDGET_LIBRARY` (no Save button); read-only disables every
 * write. Scope/cap fields stay model-only (`docs/BUDGETING.md` §4).
 */
export function BudgetMarkupModal({
  open, markup, settings, readOnly, onClose, onUpdate, onDelete,
}: {
  open: boolean;
  markup?: BudgetMarkup;
  settings: BudgetSettings;
  readOnly: boolean;
  onClose: () => void;
  onUpdate: (updates: Partial<BudgetMarkup>) => void;
  onDelete: () => void;
}) {
  if (!markup) return null;
  const isPercent = markup.calc === 'percent';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Markup — ${markup.name}`}
      icon={<Percent className="w-3.5 h-3.5" />}
      width="max-w-md"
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
            onChange={v => onUpdate({ kind: v as BudgetMarkup['kind'] })}
            disabled={readOnly}
            ariaLabel="Markup kind"
          />
        </BudgetField>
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
        <BudgetField label="Compound">
          <SettingSelect
            value={markup.compound ? 'yes' : 'no'}
            options={COMPOUND_OPTIONS}
            onChange={v => onUpdate({ compound: v === 'yes' })}
            disabled={readOnly}
            ariaLabel="Compound markup"
          />
        </BudgetField>
      </div>
    </Modal>
  );
}
