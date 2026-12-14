import React, { useMemo } from 'react';
import { TB_PICKER } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { ReportFieldDef, isGlobalField, smartFieldLabel } from '../../lib/reportFields';
import DropdownSubmenu from '../DropdownSubmenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import { ReportSearchMenu } from './ReportSearchTrigger';
import { Check, Globe, X } from 'lucide-react';

// Attribute picker shared by the reports chrome (`FieldPicker`) AND the block
// context menu (`FieldPickerItems` inside the kit ContextMenu).
//
// ONE catalogue builder feeds both faces (`buildFieldCatalogue`):
//  - stand-alone buttons render the kit SearchMenu (expandable button → search
//    field, docs/SEARCH-MENU.md); groups become accordion categories, one open
//    at a time, and the current field opens on its own category.
//  - the context menu keeps its DropdownSubmenus — the same groups and rows.
// Grouping vocabulary (identical in both faces):
//  - `separator` fields carry a divider before them inside their group
//  - cast identity fields merge into the Elements group (unique values on top)
//  - smart fields resolve by context — their labels carry a clue ("of this scene")
//  - report-wide groups (Production / Project / Document) are global: they sit
//    after the item attributes (the context menu's GLOBAL divider, a globe icon
//    in the search panel).
//  - Counter is flat at the top of the CONTEXT MENU; the search panel has no
//    pinned-record slot, so it leads its own group as an ordinary searchable
//    row (a pinned ACTION there would swallow Enter when nothing is lit).

interface FieldPickerProps {
  value: string;
  fields: ReportFieldDef[];
  onChange: (key: string) => void;
  disabled?: boolean;
  /** Closed trigger label when no field is picked yet. */
  placeholder?: string;
  className?: string;
  scope?: string | null; // effective parent collection — smart-field context clues
  /** Accessible name of the trigger (e.g. `Filter field: Title`). Defaults to
   *  the shown field's label, or “Select attribute”. */
  ariaLabel?: string;
  /** Placeholder of the expanded search field. */
  searchPlaceholder?: string;
}

export interface FieldPickerItemsProps {
  fields: ReportFieldDef[];
  value: string;
  scope?: string | null;
  onPick: (key: string) => void;
  /** Group submenu width (the host menu owns its own width). */
  submenuWidth?: string;
}

// ---- the shared catalogue ------------------------------------------------------

type FieldRow = ReportFieldDef | { sep: true };

interface FieldGroup {
  label: string;
  /** Ordered fields — what the search panel lists. */
  fields: ReportFieldDef[];
  /** Rows for the context-menu face (dividers + the merged cast/elements split). */
  rows: FieldRow[];
  /** Report-wide (Production / Project / Document) — rendered last. */
  global: boolean;
}

interface FieldCatalogue {
  /** The most-used document field, pinned above the list by both faces. */
  counter?: ReportFieldDef;
  groups: FieldGroup[];
  /** At most one group — a flat list reads better than one category row. */
  flat: boolean;
}

const labeler = (scope?: string | null) => (f: ReportFieldDef) =>
  f.scope === 'smart' ? smartFieldLabel(f.label, scope) : f.label;

function rowsOf(fs: ReportFieldDef[]): FieldRow[] {
  const rows: FieldRow[] = [];
  for (const f of fs) {
    if (f.separator) rows.push({ sep: true });
    rows.push(f);
  }
  return rows;
}

/** Group the scope-filtered registry into the picker's ordered catalogue. */
function buildFieldCatalogue(fields: ReportFieldDef[]): FieldCatalogue {
  // Counter is the most-used document field — pinned flat above the list
  // instead of buried inside the Document group.
  const counter = fields.find(f => f.key === 'counter');
  const rest = counter ? fields.filter(f => f !== counter) : fields;

  const buckets = { item: [] as { label: string; fields: ReportFieldDef[] }[], global: [] as { label: string; fields: ReportFieldDef[] }[] };
  for (const f of rest) {
    const bucket = isGlobalField(f) ? buckets.global : buckets.item;
    let g = bucket.find(x => x.label === f.group);
    if (!g) { g = { label: f.group, fields: [] }; bucket.push(g); }
    g.fields.push(f);
  }

  // Cast identity merges into the Elements submenu, unique values on top; our
  // own divider replaces the elements group's leading one.
  const elements = buckets.item.find(g => g.label === 'Elements');
  const cast = buckets.item.find(g => g.label === 'Cast & Talent' && g.fields.every(f => f.scope === 'cast'));
  const merged: FieldGroup | null = (elements && cast) ? {
    label: elements.label,
    fields: [...cast.fields, ...elements.fields],
    rows: [
      ...cast.fields.map(f => f as FieldRow),
      { sep: true },
      ...rowsOf(elements.fields).filter((r, i) => !(i === 0 && 'sep' in r)),
    ],
    global: false,
  } : null;

  const groups: FieldGroup[] = buckets.item
    .filter(g => !(merged && g === cast))
    .map(g => (merged && g === elements) ? merged : { label: g.label, fields: g.fields, rows: rowsOf(g.fields), global: false });
  for (const g of buckets.global) groups.push({ label: g.label, fields: g.fields, rows: rowsOf(g.fields), global: true });

  return { counter, groups, flat: groups.length <= 1 };
}

// ---- context-menu face ---------------------------------------------------------

/** The item body of the block context menu (the kit ContextMenuSub IS a
 *  DropdownSubmenu, so the same tree nests in both). */
export const FieldPickerItems: React.FC<FieldPickerItemsProps> = ({ fields, value, scope, onPick, submenuWidth = 'w-56' }) => {
  const labelOf = labeler(scope);
  const { counter, groups, flat } = useMemo(() => buildFieldCatalogue(fields), [fields]);
  const itemGroups = groups.filter(g => !g.global);
  const globalGroups = groups.filter(g => g.global);
  const hasBoth = itemGroups.length > 0 && globalGroups.length > 0;

  const item = (f: ReportFieldDef) => (
    <DropdownItem key={f.key} onClick={() => onPick(f.key)} icon={f.key === value ? <Check className="w-3.5 h-3.5" /> : undefined}>
      <span className="truncate">{labelOf(f)}</span>
    </DropdownItem>
  );

  const renderRows = (rows: FieldRow[]) => rows.map((r, i) => (
    <React.Fragment key={i}>
      {'sep' in r ? <DropdownDivider /> : item(r as ReportFieldDef)}
    </React.Fragment>
  ));

  return (
    <>
      {value !== '' && (
        <DropdownItem onClick={() => onPick('')}>— none —</DropdownItem>
      )}
      {counter && (
        <>
          {item(counter)}
          <DropdownDivider />
        </>
      )}
      {flat ? (
        renderRows([...(itemGroups[0]?.rows || []), ...(globalGroups[0] ? globalGroups[0].rows : [])])
      ) : (
        <>
          {itemGroups.map(g => (
            <React.Fragment key={g.label}>
              <DropdownSubmenu id={g.label} label={g.label} width={submenuWidth}>
                {renderRows(g.rows)}
              </DropdownSubmenu>
            </React.Fragment>
          ))}
          {hasBoth && (
            <>
              <DropdownDivider />
              <div className="px-2.5 py-1 text-[10px] font-semibold text-[color:var(--ui-text-faint)] uppercase tracking-wider">Global</div>
            </>
          )}
          {globalGroups.map(g => (
            <React.Fragment key={g.label}>
              <DropdownSubmenu id={g.label} label={g.label} width={submenuWidth}>
                {renderRows(g.rows)}
              </DropdownSubmenu>
            </React.Fragment>
          ))}
        </>
      )}
    </>
  );
};

// ---- stand-alone field picker (SearchMenu) -------------------------------------

export const FieldPicker: React.FC<FieldPickerProps> = ({
  value, fields, onChange, disabled, placeholder = '—', className, scope,
  ariaLabel, searchPlaceholder = 'Search attributes…',
}) => {
  const labelOf = labeler(scope);
  const catalogue = useMemo(() => buildFieldCatalogue(fields), [fields]);
  const current = fields.find(f => f.key === value);

  const { items, groups } = useMemo(() => {
    const groups: SearchMenuGroup[] = [];
    const items: SearchMenuItem[] = [];
    /* Counter is flat at the top of the context-menu face; the search panel
       has no pinned RECORD slot, so it leads its own group as an ordinary,
       searchable row (a pinned action would swallow Enter on a no-highlight
       list). */
    const counter = catalogue.counter;
    let placedCounter = false;
    for (const g of catalogue.groups) {
      const key = `${g.global ? 'global' : 'item'}:${g.label}`;
      const fields = counter && g.label === counter.group ? [counter, ...g.fields] : g.fields;
      if (counter && g.label === counter.group) placedCounter = true;
      groups.push({ key, label: g.label, count: fields.length, icon: g.global ? <Globe className="w-3.5 h-3.5" /> : undefined });
      for (const f of fields) items.push({ id: f.key, label: labelOf(f), group: catalogue.flat ? undefined : key });
    }
    if (counter && !placedCounter) items.push({ id: counter.key, label: labelOf(counter) });
    /* A single category is not worth a category row — the kit lists every
       record flat on open (`browseAll`) instead. */
    return { items, groups: catalogue.flat ? [] : groups };
  }, [catalogue, scope]);

  const shown = current ? labelOf(current) : placeholder;
  const accessibleName = ariaLabel || (current ? labelOf(current) : 'Select attribute');

  return (
    <ReportSearchMenu
      items={items}
      groups={groups}
      label={shown}
      ariaLabel={accessibleName}
      className={className || TB_PICKER}
      disabled={disabled}
      selectedId={value || undefined}
      placeholder={searchPlaceholder}
      emptyHint="Try an attribute name or a group."
      panelWidth={288}
      maxMenuHeight={380}
      browseAll={catalogue.flat}
      expandableGroups={!catalogue.flat}
      groupExpandMode="single"
      footerActions={value !== '' ? [{
        label: '— none —',
        icon: <X className="w-3.5 h-3.5" />,
        onClick: () => onChange(''),
      }] : undefined}
      onSelect={i => onChange(i.id)}
    />
  );
};

export default FieldPicker;
