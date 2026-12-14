import React, { useState } from 'react';
import { ChromeHeader, StructureControls, TB_BTN_ICON, TB_DIVIDER, TB_PICKER } from '@gabriel/ui-kit';
import { InspectorAction } from '../inspector';
import { AlignLeft, ArrowDown, ArrowUp, Clock, Columns3, CopyPlus, Eye, EyeOff, FilePlus, Image as ImageIcon, MapPin, MoreHorizontal, Printer, Repeat, Ruler, Sheet, SkipForward, Table2, Timer, Trash2, Type, Users, Wallet } from 'lucide-react';
import { ReportBlock, ReportCollection, Project } from '../../types';
import { COLLECTION_LABELS } from '../../lib/reportBlocks';
import { fieldScopeFor, ReportFieldDef } from '../../lib/reportFields';
import { FieldPicker } from './FieldPicker';
import ReportSourcePicker from './ReportSourcePicker';
import { Tooltip } from '../Tooltip';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';

export const BLOCK_TYPE_META: Record<string, { label: string; icon: React.ReactNode }> = {
  text: { label: 'Text', icon: <Type className="w-3 h-3" /> },
  field: { label: 'Attribute', icon: <AlignLeft className="w-3 h-3" /> },
  repeat: { label: 'Repeat', icon: <Repeat className="w-3 h-3" /> },
  table: { label: 'Table', icon: <Table2 className="w-3 h-3" /> },
  columns: { label: 'Columns', icon: <Columns3 className="w-3 h-3" /> },
  ribbon: { label: 'Ribbon', icon: <Printer className="w-3 h-3" /> },
  pageBreak: { label: 'Page Break', icon: <FilePlus className="w-3 h-3" /> },
  spacer: { label: 'Spacer', icon: <Ruler className="w-3 h-3" /> },
  image: { label: 'Image', icon: <ImageIcon className="w-3 h-3" /> },
  map: { label: 'Map', icon: <MapPin className="w-3 h-3" /> },
  callSheetEdit: { label: 'Call Sheet Edit', icon: <Sheet className="w-3 h-3" /> },
  relative: { label: 'Advance', icon: <SkipForward className="w-3 h-3" /> },
  callTimes: { label: 'Call Times', icon: <Clock className="w-3 h-3" /> },
  crewTable: { label: 'Crew Table', icon: <Users className="w-3 h-3" /> },
  precalls: { label: 'Precalls', icon: <Timer className="w-3 h-3" /> },
  budgetTable: { label: 'Budget Table', icon: <Wallet className="w-3 h-3" /> },
};

interface ReportBlockHeaderProps {
  block: ReportBlock;
  project: Project;
  parentCollection?: ReportCollection;
  parentCategory?: string;
  /** Fields in scope — the bar's inline attribute picker (field blocks). */
  fields: ReportFieldDef[];
  /** Category catalogue for the inline source menu (table/repeat). */
  categoryKeys: { key: string; isCustom: boolean }[];
  categoryLabels: Record<string, string>;
  readOnly: boolean;
  onPatch: (patch: Partial<ReportBlock>) => void;
  onMove?: (dir: -1 | 1) => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
  /** Host actions at the far end (surface switch, collapse) — mode chrome,
   *  kept visually separate from the block's own structure actions. */
  trailing?: React.ReactNode;
  panel?: boolean;
}

/** The block's source as it actually prints: a free table has no collection —
 *  it must never claim the collection stored for a previous mode. */
export function blockSourceLabel(block: ReportBlock): string | null {
  if (block.type === 'table' && block.custom) return 'Free table';
  return block.collection ? COLLECTION_LABELS[block.collection] : null;
}

const ReportBlockHeader: React.FC<ReportBlockHeaderProps> = ({
  block, project, parentCollection, parentCategory, fields, categoryKeys, categoryLabels, readOnly, onPatch, onMove, onDuplicate, onRemove, trailing, panel,
}) => {
  const meta = BLOCK_TYPE_META[block.type] || { label: block.type, icon: null };
  const source = blockSourceLabel(block);
  const inlineField = block.type === 'field' && !panel;
  // The block's source is a picker in the floating header (the dock keeps it
  // in the body); free tables have no source to pick.
  const sourcePicker = !panel && (block.type === 'repeat' || (block.type === 'table' && !block.custom)) ? (
    <ReportSourcePicker
      block={block}
      project={project}
      parentCollection={parentCollection}
      parentCategory={parentCategory}
      categoryKeys={categoryKeys}
      categoryLabels={categoryLabels}
      disabled={readOnly}
      onPatch={onPatch}
    />
  ) : null;
  const isTextLike = block.type === 'text' || block.type === 'field' || block.type === 'link';
  const emptyHidden = block.emptyBehavior === 'hideBlock';
  const emptyLabel = emptyHidden ? 'Show when empty' : 'Hide when empty';
  const EmptyIcon = emptyHidden ? EyeOff : Eye;
  const toggleEmpty = () => onPatch({ emptyBehavior: emptyHidden ? 'show' : 'hideBlock' });
  // A roomy floating header carries the actions directly; the dock (and any
  // host missing a structure handler) keeps the ONE overflow menu.
  const directActions = !panel && onMove && onDuplicate && onRemove
    ? { onMove, onDuplicate, onRemove }
    : null;
  const headerClass = `w-full${panel && trailing ? ' sticky top-0 z-10' : ''}`;
  const [actionsOpen, setActionsOpen] = useState(false);
  const run = (fn: () => void) => { setActionsOpen(false); fn(); };
  const actionsMenu = (
    // The kit Tooltip wraps the DropdownMenu (not its trigger): DropdownMenu
    // clones the trigger to own its ref/handlers, so wrapping the trigger
    // itself would drop them. Hover + focus show the same bubble; Escape
    // closes; the trigger keeps its ARIA name and DropdownMenu adds the
    // expanded/haspopup state.
    <Tooltip content="Block actions">
      <DropdownMenu
        open={actionsOpen}
        onOpenChange={setActionsOpen}
        theme="dark"
        width="w-48"
        trigger={(
          <button type="button" aria-label="Block actions" className={`${TB_BTN_ICON} shrink-0`}>
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
        )}
      >
        {isTextLike && (
          <DropdownItem icon={<EmptyIcon className="size-3.5" />} disabled={readOnly} onClick={() => run(toggleEmpty)}>
            {emptyLabel}
          </DropdownItem>
        )}
        {isTextLike && <DropdownDivider />}
        {onMove && <DropdownItem icon={<ArrowUp className="w-3.5 h-3.5" />} disabled={readOnly} onClick={() => run(() => onMove(-1))}>Move up</DropdownItem>}
        {onMove && <DropdownItem icon={<ArrowDown className="w-3.5 h-3.5" />} disabled={readOnly} onClick={() => run(() => onMove(1))}>Move down</DropdownItem>}
        {onDuplicate && <DropdownItem icon={<CopyPlus className="w-3.5 h-3.5" />} disabled={readOnly} onClick={() => run(onDuplicate)}>Duplicate</DropdownItem>}
        {onRemove && <DropdownItem icon={<Trash2 className="w-3.5 h-3.5" />} variant="danger" disabled={readOnly} onClick={() => run(onRemove)}>Delete</DropdownItem>}
      </DropdownMenu>
    </Tooltip>
  );
  return (
    <ChromeHeader
      className={headerClass}
      leading={inlineField ? (
        <>
          <span className="flex shrink-0 items-center text-[color:var(--ui-text-muted)]">{meta.icon}</span>
          <FieldPicker
            value={block.field || ''}
            fields={fields}
            onChange={f => onPatch({ field: f })}
            disabled={readOnly}
            placeholder="Select attribute…"
            scope={fieldScopeFor(parentCollection)}
            className={`w-44 font-semibold ${TB_PICKER}`}
          />
        </>
      ) : (
        <div className="flex min-w-0 items-center gap-1.5 pr-1 text-[10px] font-semibold text-[color:var(--ui-text)]">
          <span className="flex shrink-0 items-center">{meta.icon}</span>
          <span className="shrink-0">{meta.label}</span>
          {sourcePicker ?? (source && <span className="truncate font-normal text-[color:var(--ui-text-muted)]">· {source}</span>)}
        </div>
      )}
      trailing={(
        <>
          {directActions ? (
            <>
              {isTextLike && (
                <InspectorAction title={emptyLabel} disabled={readOnly} onClick={toggleEmpty} className={TB_BTN_ICON}>
                  <EmptyIcon className="size-3.5" />
                </InspectorAction>
              )}
              <StructureControls readOnly={readOnly} {...directActions} />
            </>
          ) : actionsMenu}
          {/* The mode controls stay visibly separate from structure. The dock's
              host already supplies its own leading divider. */}
          {!panel && trailing ? <div className={TB_DIVIDER} /> : null}
          {trailing}
        </>
      )}
    />
  );
};

export default ReportBlockHeader;
