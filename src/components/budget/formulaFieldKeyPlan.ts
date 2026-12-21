import {
  formulaRefArrowSelection, formulaRefBackspace, formulaRefDelete, formulaRefForSelection,
  formulaRefRanges, type FormulaTextSelection,
} from '../../lib/budget/formulaRefEditing';

/** Pure compound-reference keyboard planning (RM-433): arrows cross/select
 *  whole reference atoms, Backspace peels only the property, Delete removes a
 *  reference ahead, Enter on a fully selected reference opens the property
 *  picker at its dot. Ordinary keys/caret positions return null. */

export interface FormulaCompoundRefKeyInput {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  draft: string;
  selection: FormulaTextSelection;
  baseOwners: Readonly<Record<string, string>>;
}

export type FormulaCompoundRefKeyPlan =
  | {
    kind: 'select';
    selection: FormulaTextSelection;
    direction: 'forward' | 'backward' | 'none';
  }
  | { kind: 'edit'; draft: string; selection: FormulaTextSelection }
  | { kind: 'open-property'; selection: FormulaTextSelection; propertyStart: number }
  | null;

export function planFormulaCompoundRefKey(
  input: FormulaCompoundRefKeyInput,
): FormulaCompoundRefKeyPlan {
  const {
    key, shiftKey, altKey, ctrlKey, metaKey, draft, selection, baseOwners,
  } = input;
  const refs = formulaRefRanges(draft, baseOwners);
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (!altKey && !ctrlKey && !metaKey) {
      const next = formulaRefArrowSelection(refs, selection, key, shiftKey);
      if (next) {
        return {
          kind: 'select',
          selection: next,
          direction: shiftKey ? (key === 'ArrowLeft' ? 'backward' : 'forward') : 'none',
        };
      }
    }
    return null;
  }
  if (key === 'Backspace' && !altKey && !ctrlKey && !metaKey && !shiftKey
    && selection.start === selection.end) {
    const edit = formulaRefBackspace(draft, refs, selection.start, baseOwners);
    if (edit) return { kind: 'edit', draft: edit.draft, selection: edit.selection };
    return null;
  }
  if (key === 'Delete' && !altKey && !ctrlKey && !metaKey && !shiftKey
    && selection.start === selection.end) {
    const edit = formulaRefDelete(draft, refs, selection);
    if (edit) return { kind: 'edit', draft: edit.draft, selection: edit.selection };
    return null;
  }
  if (key === 'Enter' && !altKey && !ctrlKey && !metaKey && !shiftKey) {
    const selectedRef = formulaRefForSelection(refs, selection);
    if (selectedRef) {
      return { kind: 'open-property', selection, propertyStart: selectedRef.propertyStart };
    }
  }
  return null;
}
