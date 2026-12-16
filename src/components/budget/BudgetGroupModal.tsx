import React from 'react';
import type { BudgetGroup } from '../../types';
import { BudgetGroupFormModal } from './BudgetEntityForms';

/** Backwards-compatible wrapper around the shared RM-446 group form modal.
 *  The form validates a draft and writes only on Save; inclusion is per
 *  version and never edited here. */
export function BudgetGroupModal({
  open, group, groups, readOnly, onClose, onUpdate, onDelete,
}: {
  open: boolean;
  group: BudgetGroup;
  groups?: readonly BudgetGroup[];
  readOnly: boolean;
  onClose: () => void;
  onUpdate: (updates: Partial<BudgetGroup>) => void;
  onDelete: () => void;
}) {
  return (
    <BudgetGroupFormModal
      open={open}
      group={group}
      groups={groups ?? [group]}
      readOnly={readOnly}
      onClose={onClose}
      onSave={(patch) => {
        onUpdate(patch);
        onClose();
      }}
      onDelete={onDelete}
    />
  );
}
