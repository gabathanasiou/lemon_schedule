import React from 'react';
import { ReportBlock, ReportCollection, Project } from '../../types';
import { collectionPickPatch, repeatMenuCollections, selfRepeatDisabledCategories, tableItemCollection, tableMenuCollections } from '../../lib/reportBlocks';
import CollectionMenu from './CollectionMenu';

// The ONE block-source picker. The dock renders it in the Source section;
// the floating header renders it in the leading slot — never both. The
// collection list and trigger label come from the canonical helpers; the
// picker itself (expandable SearchMenu) is CollectionMenu.

export interface ReportSourcePickerProps {
  block: ReportBlock;
  project: Project;
  parentCollection?: ReportCollection;
  parentCategory?: string;
  categoryKeys: { key: string; isCustom: boolean }[];
  categoryLabels: Record<string, string>;
  disabled?: boolean;
  onPatch: (patch: Partial<ReportBlock>) => void;
  /** Bar trigger width (the panel hugs/fills its column instead). */
  width?: string;
}

export const ReportSourcePicker: React.FC<ReportSourcePickerProps> = ({
  block, project, parentCollection, parentCategory, categoryKeys, categoryLabels, disabled = false, onPatch, width = 'w-40',
}) => {
  if (block.type !== 'table' && block.type !== 'repeat') return null;
  if (block.type === 'table' && block.custom) return null;
  const isRepeat = block.type === 'repeat';
  const value = isRepeat ? (block.collection || 'scenes') : tableItemCollection(block, parentCollection);
  const collections = isRepeat
    ? repeatMenuCollections(block.collection, parentCollection, parentCategory)
    : tableMenuCollections(block, parentCollection, parentCategory);
  return (
    <CollectionMenu
      value={value}
      category={block.category || 'props'}
      collections={collections}
      categoryKeys={categoryKeys}
      categoryLabels={categoryLabels}
      customCategories={project.customCategories}
      locationTypes={project.locationTypes}
      disabled={disabled}
      width={width}
      parentCollection={parentCollection}
      scopedToParent={block.scopedToParent !== false}
      disabledCategories={selfRepeatDisabledCategories(parentCollection, parentCategory, categoryKeys)}
      onChange={(collection, category) => onPatch(collectionPickPatch(collection, category))}
    />
  );
};

export default ReportSourcePicker;
