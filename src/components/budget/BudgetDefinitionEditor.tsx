import React from 'react';
import type { BudgetFringe, BudgetGroup, BudgetUnit } from '../../types';
import { useGlideModalShield } from '../../lib/glideModalShield';
import { BudgetFringeFormModal, BudgetGroupFormModal } from './BudgetEntityForms';

/** One shared entry point for editing a shared budget definition (fringe or
 *  group) — reused by the sheet picker host, Inspector, Library and the line
 *  panel. The owner resolves `target` against the latest library arrays and
 *  owns the write + undo; this component only mounts the existing shared
 *  modal for that record. */
export type BudgetDefinitionKind = 'fringe' | 'group';

export interface BudgetDefinitionTarget {
  kind: BudgetDefinitionKind;
  id: string;
}

export interface BudgetDefinitionEditorProps {
  target: BudgetDefinitionTarget | null;
  fringes: readonly BudgetFringe[];
  groups: readonly BudgetGroup[];
  units: readonly BudgetUnit[];
  settingsPosting?: 'topsheet' | 'category' | 'account';
  readOnly: boolean;
  /** Called on Cancel/X/Escape/backdrop and when the target record disappears.
   *  Successful saves go through onSaveFringe/onSaveGroup (the owner then
   *  clears target + resolves its pending session). */
  onClose: (outcome: 'cancelled' | 'unavailable') => void;
  onSaveFringe: (id: string, patch: Omit<BudgetFringe, 'id'>) => void;
  onSaveGroup: (id: string, patch: { name: string; color?: string; notes?: string }) => void;
  /** Library keeps its destructive trash flow; picker/Inspector origins omit
   *  this so a picker-launched editor never exposes delete. */
  onDeleteGroup?: (id: string) => void;
}

export function BudgetDefinitionEditor({
  target, fringes, groups, units, settingsPosting, readOnly,
  onClose, onSaveFringe, onSaveGroup, onDeleteGroup,
}: BudgetDefinitionEditorProps) {
  const fringe = target?.kind === 'fringe' ? fringes.find(item => item.id === target.id) : undefined;
  const group = target?.kind === 'group' ? groups.find(item => item.id === target.id) : undefined;
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  // A modal launched from a Glide cell picker sits above an open cell editor;
  // shield its clicks and let Escape close this modal, not the grid edit.
  useGlideModalShield(!!target && !!(fringe || group));

  React.useEffect(() => {
    if (target && !fringe && !group) onCloseRef.current('unavailable');
  }, [target, fringe, group]);

  if (!target) return null;
  if (target.kind === 'fringe' && fringe) {
    return (
      <BudgetFringeFormModal
        key={fringe.id}
        open
        fringe={fringe}
        fringes={fringes}
        units={units}
        settingsPosting={settingsPosting}
        readOnly={readOnly}
        onClose={() => onCloseRef.current('cancelled')}
        onSave={patch => onSaveFringe(fringe.id, patch)}
      />
    );
  }
  if (target.kind === 'group' && group) {
    return (
      <BudgetGroupFormModal
        key={group.id}
        open
        group={group}
        groups={groups}
        readOnly={readOnly}
        onClose={() => onCloseRef.current('cancelled')}
        onSave={patch => onSaveGroup(group.id, patch)}
        onDelete={onDeleteGroup ? () => onDeleteGroup(group.id) : undefined}
      />
    );
  }
  return null;
}
