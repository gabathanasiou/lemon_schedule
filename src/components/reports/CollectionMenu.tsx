import React, { useMemo } from 'react';
import { TB_PICKER } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { ReportCollection } from '../../types';
import { COLLECTION_LABELS, BUDGET_COLLECTIONS, scopedCollectionLabel } from '../../lib/reportBlocks';
import { CAT_ICONS, getCustomIcon } from '../../lib/categories';
import DropdownSubmenu from '../DropdownSubmenu';
import DropdownItem from '../DropdownItem';
import { Check } from 'lucide-react';
import { useBlockEditorPanel } from './reportEditorLayout';
import { ReportSearchMenu } from './ReportSearchTrigger';

export interface CollectionMenuItemsProps {
  value: ReportCollection;
  category: string;
  collections: ReportCollection[];
  categoryKeys: { key: string; isCustom: boolean }[];
  categoryLabels: Record<string, string>;
  customCategories?: { key: string; icon?: string }[];
  /** Location types for the Locations submenu (roadmap 6). */
  locationTypes?: { key: string; label: string }[];
  /** Categories grayed out in the Elements submenu (self-redundant picks).
   *  The current value is always exempted — existing designs stay editable. */
  disabledCategories?: string[];
  onPick: (collection: ReportCollection, category?: string) => void;
  /** Elements/Locations submenu width (the host owns its own menu width). */
  submenuWidth?: string;
}

interface PickOption {
  /** Stable record id for SearchMenu (context menu keys use it too). */
  id: string;
  collection: ReportCollection;
  category?: string;
  label: string;
  icon?: React.ReactNode;
  selected: boolean;
  disabled: boolean;
}

interface PickGroup {
  key: string;
  label: string;
  options: PickOption[];
}

type PickEntry = { kind: 'group'; group: PickGroup } | { kind: 'option'; option: PickOption };

/** The ONE collection catalogue: submenu groups in picker order plus the
 *  loose top-level collections. Both the context menu and SearchMenu render
 *  this model — never re-derive the collection/category lists. */
function collectionPickEntries({
  value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes, disabledCategories,
}: Omit<CollectionMenuItemsProps, 'onPick' | 'submenuWidth'>): PickEntry[] {
  // Locations: callers default an unset category to 'props' — for locations
  // that's the "All types" state (a real type key can never be 'props').
  const locCategory = value === 'locations' && category === 'props' ? undefined : category;
  const categoryDisabled = (key: string) => {
    // Always exempt the current value — a self-repeat pick that's already the
    // block's value must stay selectable so existing designs keep editing.
    if (value === 'elements' && category === key) return false;
    return !!disabledCategories?.includes(key);
  };
  const budgetCollections = collections.filter(c => BUDGET_COLLECTIONS.has(c));
  const entries: PickEntry[] = [];
  for (const c of collections) {
    if (BUDGET_COLLECTIONS.has(c)) {
      if (c !== budgetCollections[0]) continue;
      entries.push({
        kind: 'group',
        group: {
          key: 'budget',
          label: 'Budget',
          options: budgetCollections.map(b => ({
            id: b,
            collection: b,
            label: COLLECTION_LABELS[b] || b,
            selected: value === b,
            disabled: false,
          })),
        },
      });
      continue;
    }
    if (c === 'elements') {
      entries.push({
        kind: 'group',
        group: {
          key: 'elements',
          label: 'Elements',
          options: categoryKeys.map(({ key, isCustom }) => {
            const Icon = isCustom ? getCustomIcon(customCategories?.find(x => x.key === key)?.icon || 'Tag') : CAT_ICONS[key] || null;
            return {
              id: `elements:${key}`,
              collection: 'elements' as ReportCollection,
              category: key,
              label: categoryLabels[key] || key,
              icon: Icon ? <Icon className="w-3.5 h-3.5" /> : undefined,
              selected: value === 'elements' && category === key,
              disabled: categoryDisabled(key),
            };
          }),
        },
      });
      continue;
    }
    if (c === 'locations' && locationTypes && locationTypes.length > 0) {
      entries.push({
        kind: 'group',
        group: {
          key: 'locations',
          label: 'Locations',
          options: [
            {
              id: 'locations',
              collection: 'locations',
              label: 'All types',
              selected: value === 'locations' && !locCategory,
              disabled: false,
            },
            ...locationTypes.map(t => ({
              id: `locations:${t.key}`,
              collection: 'locations' as ReportCollection,
              category: t.key,
              label: t.label,
              selected: value === 'locations' && locCategory === t.key,
              disabled: false,
            })),
          ],
        },
      });
      continue;
    }
    entries.push({
      kind: 'option',
      option: {
        id: c,
        collection: c,
        label: COLLECTION_LABELS[c] || c,
        selected: value === c,
        disabled: false,
      },
    });
  }
  return entries;
}

/** The block context menu's nested rows — SAME catalogue, submenu face. */
export const CollectionMenuItems: React.FC<CollectionMenuItemsProps> = ({
  value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes,
  disabledCategories, onPick, submenuWidth = 'w-56',
}) => {
  const entries = collectionPickEntries({
    value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes, disabledCategories,
  });
  return (
    <>
      {entries.map(entry => entry.kind === 'group' ? (
        <DropdownSubmenu key={entry.group.key} id={entry.group.key} label={entry.group.label} width={submenuWidth}>
          {entry.group.options.map(o => (
            <DropdownItem
              key={o.id}
              disabled={o.disabled}
              onClick={() => onPick(o.collection, o.category)}
              icon={o.selected ? <Check className="w-3.5 h-3.5" /> : o.icon}
            >
              {o.label}
            </DropdownItem>
          ))}
        </DropdownSubmenu>
      ) : (
        <DropdownItem
          key={entry.option.id}
          onClick={() => onPick(entry.option.collection, entry.option.category)}
          icon={entry.option.selected ? <Check className="w-3.5 h-3.5" /> : undefined}
        >
          {entry.option.label}
        </DropdownItem>
      ))}
    </>
  );
};

interface CollectionMenuProps {
  value: ReportCollection;
  category: string;
  collections: ReportCollection[];
  categoryKeys: { key: string; isCustom: boolean }[];
  categoryLabels: Record<string, string>;
  customCategories?: { key: string; icon?: string }[];
  locationTypes?: { key: string; label: string }[];
  disabled?: boolean;
  width?: string;
  parentCollection?: ReportCollection;
  scopedToParent?: boolean;
  /** Categories grayed out in the Elements submenu (self-redundant picks).
   *  The current value is always exempted — existing designs stay editable. */
  disabledCategories?: string[];
  onChange: (collection: ReportCollection, category?: string) => void;
}

const LOOSE_GROUP = '__collections';

const CollectionMenu: React.FC<CollectionMenuProps> = ({
  value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes,
  disabled, width = 'w-40', parentCollection, scopedToParent = true, disabledCategories,
  onChange,
}) => {
  const panel = useBlockEditorPanel();
  const scoped = scopedToParent !== false;
  const locCategory = value === 'locations' && category === 'props' ? undefined : category;
  const typeLabel = value === 'locations'
    ? (locationTypes || []).find(t => t.key === locCategory)?.label
    : undefined;
  const label = value === 'elements'
    ? `${scopedCollectionLabel('elements', parentCollection, scoped)} · ${categoryLabels[category] || category}`
    : value === 'locations'
      ? `${scopedCollectionLabel('locations', parentCollection, scoped)}${typeLabel ? ` · ${typeLabel}` : ''}`
      : scopedCollectionLabel(value, parentCollection, scoped);

  const { groups, items, optionById, selectedId } = useMemo(() => {
    const entries = collectionPickEntries({
      value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes, disabledCategories,
    });
    const groups: SearchMenuGroup[] = [];
    const items: SearchMenuItem[] = [];
    const optionById = new Map<string, PickOption>();
    const push = (o: PickOption, group?: string) => {
      optionById.set(o.id, o);
      items.push({ id: o.id, label: o.label, group, icon: o.icon, disabled: o.disabled });
    };
    for (const entry of entries) {
      if (entry.kind === 'group') {
        groups.push({ key: entry.group.key, label: entry.group.label, count: entry.group.options.length });
        for (const o of entry.group.options) push(o, entry.group.key);
      } else {
        if (!groups.some(g => g.key === LOOSE_GROUP)) {
          groups.push({ key: LOOSE_GROUP, label: 'Collections', count: 0 });
        }
        push(entry.option, LOOSE_GROUP);
        const g = groups.find(g => g.key === LOOSE_GROUP)!;
        g.count = (g.count || 0) + 1;
      }
    }
    const selectedId = value === 'elements'
      ? `elements:${category}`
      : value === 'locations'
        ? (locCategory ? `locations:${locCategory}` : 'locations')
        : value;
    return { groups, items, optionById, selectedId };
  }, [value, category, collections, categoryKeys, categoryLabels, customCategories, locationTypes, disabledCategories]);

  return (
    <ReportSearchMenu
      items={items}
      groups={groups}
      label={label}
      className={`${TB_PICKER} ${panel ? 'w-full' : width}`}
      disabled={disabled}
      selectedId={selectedId}
      placeholder="Search sources…"
      panelWidth={panel ? 280 : 300}
      maxMenuHeight={320}
      browseExpanded
      expandableGroups={false}
      emptyHint="Try a collection name, category, location type or budget list."
      onSelect={item => {
        const option = optionById.get(item.id);
        if (!option || option.disabled) return;
        onChange(option.collection, option.category);
      }}
    />
  );
};

export default CollectionMenu;
