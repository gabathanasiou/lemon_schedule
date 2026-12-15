import React from 'react';
import { LabelModal } from '../elements/CategoryModals';
import { MergeRowsModal } from '../elements/MergeRowsModal';
import type { ManagerShellConfig } from '../../lib/managerShell';

export interface ManagerMergeInfo {
  sourceNames: string[];
  targetName: string;
}

export interface ManagerWorkspaceDialogsProps {
  manager: ManagerShellConfig;
  mergeDialog: { label: string; merges: ManagerMergeInfo[] } | null;
  onCancelMerge: () => void;
  onConfirmMerge: () => void;
  showAddCategory: boolean;
  onCloseAddCategory: () => void;
  newCategoryName: string;
  onNewCategoryNameChange: (value: string) => void;
  newCategoryGroup: string;
  onNewCategoryGroupChange: (value: string) => void;
  onAddCategorySubmit: () => void;
  renamingKey: string | null;
  renameDraft: string;
  onRenameDraftChange: (value: string) => void;
  onCloseRename: () => void;
  onRenameSubmit: () => void;
  locationPickerNode?: React.ReactNode;
}

/** Manager workspace modals: merge confirmation, Add/Rename category label
 *  dialogs and the shared Location Picker (Locations Add / address edits). */
export default function ManagerWorkspaceDialogs({
  manager,
  mergeDialog,
  onCancelMerge,
  onConfirmMerge,
  showAddCategory,
  onCloseAddCategory,
  newCategoryName,
  onNewCategoryNameChange,
  newCategoryGroup,
  onNewCategoryGroupChange,
  onAddCategorySubmit,
  renamingKey,
  renameDraft,
  onRenameDraftChange,
  onCloseRename,
  onRenameSubmit,
  locationPickerNode,
}: ManagerWorkspaceDialogsProps) {
  return (
    <>
      {mergeDialog && (
        <MergeRowsModal
          title={manager.mergeTitle}
          intro={manager.mergeIntro}
          groups={[{
            label: mergeDialog.label,
            merges: mergeDialog.merges.map(m => ({ sourceNames: m.sourceNames, targetName: m.targetName, summary: manager.mergeSummary })),
          }]}
          onCancel={onCancelMerge}
          onConfirm={onConfirmMerge}
        />
      )}

      <LabelModal
        title={manager.addScopeLabel}
        submitLabel="Create"
        open={showAddCategory}
        onClose={onCloseAddCategory}
        name={newCategoryName}
        onNameChange={onNewCategoryNameChange}
        group={newCategoryGroup}
        groupOptions={manager.categoryGroupOptions}
        onGroupChange={onNewCategoryGroupChange}
        onSubmit={onAddCategorySubmit}
      />
      <LabelModal
        title={manager.renameScopeLabel}
        open={renamingKey !== null}
        onClose={onCloseRename}
        name={renameDraft}
        onNameChange={onRenameDraftChange}
        onSubmit={onRenameSubmit}
      />
      {locationPickerNode}
    </>
  );
}
