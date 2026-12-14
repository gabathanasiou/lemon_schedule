import React from 'react';
import { FolderTree, Plus, Trash2 } from 'lucide-react';
import type { BudgetAccount, BudgetCategory, BudgetGroupKind, BudgetSettings } from '../../types';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import ColorField from '../ColorField';
import { BudgetInput } from './fields';
import { SettingSelect } from './SettingSelect';
import { formatMoney } from '../../lib/budget/format';
import { nodeRollupMetrics, type BudgetNodeRollup } from '../../lib/budget/nodeDialog';

export type { BudgetNodeRollup };

const GROUP_OPTIONS: { v: BudgetGroupKind; l: string }[] = [
  { v: 'atl', l: 'ATL' },
  { v: 'btl', l: 'BTL' },
  { v: 'post', l: 'Post' },
  { v: 'other', l: 'Other' },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 min-w-0">
      <span className="w-20 shrink-0 text-xs text-[color:var(--ui-text-muted)]">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </label>
  );
}

/** Category/account editor opened from the sheet's (i) action. Keeps the
 *  chart's numbers and names in one place — number is a label, ids stay stable.
 *  Single page (roadmap 408): rollups show only available metrics (real £0
 *  stays), quick-add stays beside Done, and Delete is separated on the left. */
export function BudgetNodeModal({
  open, kind, category, account, readOnly, onClose,
  onUpdateCategory, onUpdateAccount, onDelete, onAdd, rollup, settings,
}: {
  open: boolean;
  kind: 'category' | 'account';
  category?: BudgetCategory;
  account?: BudgetAccount;
  readOnly: boolean;
  onClose: () => void;
  onUpdateCategory: (updates: Partial<BudgetCategory>) => void;
  onUpdateAccount: (updates: Partial<BudgetAccount>) => void;
  onDelete: () => void;
  onAdd: () => void;
  /** Item 357 — the band's live rollup, so the (i) modal explains the money
   *  without closing it and hunting the sheet. */
  rollup?: BudgetNodeRollup;
  settings?: BudgetSettings;
}) {
  const label = kind === 'category' ? category : account;
  if (!label) return null;
  const update = (updates: Partial<BudgetCategory> | Partial<BudgetAccount>) => {
    if (kind === 'category') onUpdateCategory(updates as Partial<BudgetCategory>);
    else onUpdateAccount(updates as Partial<BudgetAccount>);
  };
  const metrics = nodeRollupMetrics(rollup);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${kind === 'category' ? 'Category' : 'Account'} — ${label.number} ${label.name}`}
      icon={<FolderTree className="w-3.5 h-3.5" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          <ModalFooterButton variant="danger" className="mr-auto" onClick={onDelete} disabled={readOnly}>
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </ModalFooterButton>
          <ModalFooterButton variant="ghost" onClick={onAdd} disabled={readOnly}>
            <Plus className="w-3.5 h-3.5" /> {kind === 'category' ? 'Add account' : 'Add line'}
          </ModalFooterButton>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div key={label.id} className="px-5 py-4 space-y-3">
        {metrics.length > 0 && (
          <div
            className="flex flex-wrap gap-x-6 gap-y-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2"
            data-budget-node-rollup
          >
            {metrics.map(metric => (
              <div
                key={metric.key}
                data-node-rollup-metric={metric.key}
                className="flex flex-col gap-0.5 min-w-[5.5rem]"
              >
                <span className="text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">{metric.label}</span>
                <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">
                  {formatMoney(metric.cents, settings)}
                </span>
              </div>
            ))}
          </div>
        )}
        <Field label="Number">
          <BudgetInput value={label.number} onCommit={v => update({ number: v.trim() })} readOnly={readOnly} placeholder="1000" />
        </Field>
        <Field label="Name">
          <BudgetInput value={label.name} onCommit={v => update({ name: v })} readOnly={readOnly} />
        </Field>
        {kind === 'category' && category && (
          <Field label="Group">
            <SettingSelect
              value={category.group}
              options={GROUP_OPTIONS}
              onChange={v => onUpdateCategory({ group: v as BudgetGroupKind })}
              disabled={readOnly}
              ariaLabel="Category group"
            />
          </Field>
        )}
        {kind === 'category' && category && (
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-20 shrink-0 text-xs text-[color:var(--ui-text-muted)]">Color</span>
            <fieldset disabled={readOnly} className="flex-1 min-w-0 border-0 p-0 m-0 disabled:opacity-50">
              <ColorField
                value={category.color || ''}
                onChange={v => onUpdateCategory({ color: v || undefined })}
                ariaLabel="Category color"
              />
            </fieldset>
          </div>
        )}
        <Field label="Notes">
          <BudgetInput value={label.notes || ''} onCommit={v => update({ notes: v })} readOnly={readOnly} />
        </Field>
      </div>
    </Modal>
  );
}
