import React from 'react';
import { Unlink } from 'lucide-react';
import { SearchMenu, type SearchMenuGroup, type SearchMenuItem, type SearchMenuHandle } from '@gabriel/ui-kit';
import type { BudgetLineSource, Project } from '../../types';
import { ELEMENT_CATEGORIES, getLabel } from '../../lib/categories';
import { elementMatchId, getCategoryElements } from '../../lib/elements';
import {
  scheduleQtyFor, scheduleSourceKey, type ScheduleQuantities,
} from '../../lib/budget/scheduleSync';
import { isImeConfirm } from '../../lib/keys';
import { useEscapeCapture } from '../../lib/dropdown';
import { linkOptionsOf } from './lineModal/lineModalShared';

export type ScheduleLinkGroupKey = string;

export const SCHEDULE_LINK_GROUP_LABELS: Record<string, string> = {
  'production-days': 'Production days',
  cast: 'Cast',
  crew: 'Crew',
  locations: 'Locations',
};

/** Accordion groups in display order: fixed production sections first, then
 *  one group per element type that actually has elements. Shared by the Qty
 *  overlay and the line inspector so every host splits elements the same way. */
const GROUP_ORDER: ScheduleLinkGroupKey[] = ['production-days', 'cast', 'crew', 'locations'];

export function buildScheduleLinkGroups(options: ScheduleLinkOption[]): SearchMenuGroup[] {
  const groups: SearchMenuGroup[] = GROUP_ORDER.map(key => ({
    key,
    label: SCHEDULE_LINK_GROUP_LABELS[key],
    count: options.filter(option => option.group === key).length,
  }));
  for (const option of options) {
    if (GROUP_ORDER.includes(option.group)) continue;
    let group = groups.find(candidate => candidate.key === option.group);
    if (!group) {
      group = { key: option.group, label: option.groupLabel, count: 0 };
      groups.push(group);
    }
    group.count += 1;
  }
  return groups;
}

function safeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function sourceElement(project: Project, category: string, key: string) {
  const match = (element: { id: string; name: string }) =>
    element.id === key || element.name === key;
  return getCategoryElements(project, category).find(match)
    ?? (project.breakdownElements?.[category] || []).find(match);
}

function casterLabel(project: Project, source: Extract<BudgetLineSource, { kind: 'cast' }>): string {
  const member = (project.castMembers || []).find(member => member.id === source.castId);
  if (!member) return 'Missing cast member';
  const id = safeText(member.id);
  const name = safeText(member.name);
  if (!name) return id ? `${id}. Unnamed cast member` : 'Unnamed cast member';
  return id ? `${id}. ${name}` : name;
}

function crewLabel(project: Project, source: Extract<BudgetLineSource, { kind: 'crewRole' }>): string {
  const role = (project.crewRoles || []).find(role => role.key === source.roleKey);
  if (!role) return 'Missing crew role';
  const roleLabel = safeText(role.label) || 'Unnamed crew role';
  if (!source.personId) return `${roleLabel} — any person`;
  const person = (project.crew?.[source.roleKey] || []).find(person => person.id === source.personId);
  if (!person) return `${roleLabel} — missing crew member`;
  return `${roleLabel} — ${safeText(person.name) || 'Unnamed crew member'}`;
}

function locationLabel(project: Project, source: Extract<BudgetLineSource, { kind: 'location' }>): string {
  const location = (project.locations || []).find(location => location.id === source.locationId);
  if (!location) return 'Missing location';
  return safeText(location.name) || 'Unnamed location';
}

function elementCategoryLabel(project: Project, category: string): string {
  const custom = (project.customCategories || []).find(item => item.key === category);
  return (custom?.label || getLabel(category, '', project.categoryLabels)).trim();
}

function elementLabel(project: Project, source: Extract<BudgetLineSource, { kind: 'element' }>): string {
  const category = elementCategoryLabel(project, source.category);
  const element = sourceElement(project, source.category, source.key);
  if (!element) return category ? `${category} — missing element` : 'Missing element';
  const name = safeText(element.name);
  if (!name) return category ? `${category} — unnamed element` : 'Unnamed element';
  if (!category) return name;
  const lowerName = name.toLowerCase();
  const lowerCategory = category.toLowerCase();
  if (lowerName === lowerCategory || lowerName.startsWith(`${lowerCategory} `)) return name;
  return `${category} — ${name}`;
}

/**
 * Readable user-facing label for one schedule source (overlay options/current
 * row, modal reuse, etc.). Never exposes internal keys/ids for missing targets
 * or blank names; healthy labels match the canonical descriptions:
 * `11. VIOLET`, `Camera Operator — Sam`, `Production days`, `Props — Camera`.
 */
export function scheduleSourceDisplayLabel(project: Project, source: BudgetLineSource): string {
  switch (source.kind) {
    case 'shootDays': return 'Production days — set operations';
    case 'perDay': return 'Production days';
    case 'cast': return casterLabel(project, source);
    case 'crewRole': return crewLabel(project, source);
    case 'location': return locationLabel(project, source);
    case 'element': return elementLabel(project, source);
    default: return 'Schedule line';
  }
}

/**
 * Terse glyph-tooltip phrase for a linked/pinned source (no numbers or
 * delete hints): `cast 11. VIOLET`, `crew Camera Operator — Sam`,
 * `location Studio A`, `props Camera`, `production days`. Missing targets get
 * a plain phrase (`missing cast member`, `missing props element`) — never an
 * id/key; element names already prefixed with their category are not doubled.
 */
export function scheduleSourcePhrase(project: Project | undefined, source: BudgetLineSource): string {
  if (source.kind === 'shootDays' || source.kind === 'perDay') return 'production days';
  if (!project) {
    switch (source.kind) {
      case 'cast': return 'cast';
      case 'crewRole': return 'crew';
      case 'location': return 'location';
      case 'element': return 'element';
      default: return 'schedule';
    }
  }
  switch (source.kind) {
    case 'cast': {
      const member = (project.castMembers || []).find(member => member.id === source.castId);
      if (!member) return 'missing cast member';
      const id = safeText(member.id);
      const name = safeText(member.name);
      if (!name) return id ? `cast ${id}. Unnamed cast member` : 'cast unnamed member';
      return `cast ${id ? `${id}. ` : ''}${name}`;
    }
    case 'crewRole': {
      const role = (project.crewRoles || []).find(role => role.key === source.roleKey);
      if (!role) return 'missing crew role';
      const roleLabel = safeText(role.label) || 'Unnamed crew role';
      if (!source.personId) return `crew ${roleLabel} — any person`;
      const person = (project.crew?.[source.roleKey] || []).find(person => person.id === source.personId);
      if (!person) return `crew ${roleLabel} — missing crew member`;
      return `crew ${roleLabel} — ${safeText(person.name) || 'Unnamed crew member'}`;
    }
    case 'location': {
      const location = (project.locations || []).find(location => location.id === source.locationId);
      if (!location) return 'missing location';
      return `location ${safeText(location.name) || 'Unnamed location'}`;
    }
    case 'element': {
      const label = elementCategoryLabel(project, source.category);
      const categoryPhrase = label ? label.toLowerCase() : 'element';
      const element = sourceElement(project, source.category, source.key);
      if (!element) return label ? `missing ${categoryPhrase} element` : 'missing element';
      const name = safeText(element.name);
      if (!name) return label ? `${categoryPhrase} unnamed element` : 'unnamed element';
      if (!label) return name;
      const lowerName = name.toLowerCase();
      if (lowerName === categoryPhrase) return categoryPhrase;
      if (lowerName.startsWith(`${categoryPhrase} `)) return name;
      return `${categoryPhrase} ${name}`;
    }
    default: return 'schedule';
  }
}

export interface ScheduleLinkOption {
  id: string;
  group: ScheduleLinkGroupKey;
  /** Accordion heading for this group (element group label for element types). */
  groupLabel: string;
  label: string;
  /** Secondary context (e.g. element category label). */
  detail?: string;
  keywords: string;
  source: BudgetLineSource;
  /** Current live schedule count for this source. */
  count: number;
}

/**
 * Shared schedule-source catalog for the Qty `@` overlay. Reuses the line
 * modal's canonical `linkOptionsOf` (Production days / Cast / Crew /
 * Locations) and extends it with Elements from the shared category registry;
 * labels come from the shared safe display helper and ids from the canonical
 * schedule source keys.
 */
export function buildScheduleLinkOptions(
  project: Project,
  quantities: ScheduleQuantities,
): ScheduleLinkOption[] {
  const out: ScheduleLinkOption[] = [];
  const mapHelperGroup = (group: string): ScheduleLinkGroupKey => {
    if (group === 'Cast') return 'cast';
    if (group === 'Crew') return 'crew';
    if (group === 'Locations') return 'locations';
    return 'production-days';
  };
  for (const option of linkOptionsOf(project)) {
    const group = mapHelperGroup(option.group);
    const label = scheduleSourceDisplayLabel(project, option.source);
    out.push({
      id: option.id,
      group,
      groupLabel: SCHEDULE_LINK_GROUP_LABELS[group],
      label,
      keywords: [label, SCHEDULE_LINK_GROUP_LABELS[group]].join(' '),
      source: option.source,
      count: scheduleQtyFor(option.source, quantities),
    });
  }
  const categoryKeys = [...new Set([
    ...ELEMENT_CATEGORIES.map(category => category.key),
    ...(project.customCategories || []).map(category => category.key),
    ...Object.keys(project.breakdownElements || {}),
  ])].filter(category => category !== 'cast');
  for (const category of categoryKeys) {
    const categoryLabel = elementCategoryLabel(project, category) || 'Element';
    for (const element of getCategoryElements(project, category)) {
      const key = elementMatchId(element, category);
      if (!key) continue;
      const name = safeText(element.name);
      const label = name || `Unnamed ${categoryLabel}`;
      const lowerName = label.toLowerCase();
      const lowerCategory = categoryLabel.toLowerCase();
      const detail = !name || lowerName === lowerCategory || lowerName.startsWith(`${lowerCategory} `)
        ? undefined
        : categoryLabel;
      const source: BudgetLineSource = { kind: 'element', category, key };
      out.push({
        id: scheduleSourceKey(source),
        group: `element:${category}`,
        groupLabel: categoryLabel,
        label,
        detail,
        keywords: [
          label, element.boardId, key, categoryLabel, 'element',
        ].filter(Boolean).join(' '),
        source,
        count: scheduleQtyFor(source, quantities),
      });
    }
  }
  return out;
}

export interface ScheduleLinkEditorConfig {
  options: ScheduleLinkOption[];
  /** Present when the line currently has a schedule source. */
  currentOptionId?: string;
  currentLabel?: string;
  /** Currently charged effective Qty (kept on unlink; shown on the current row). */
  currentQty: number;
}

const UNLINK_ID = '__schedule-unlink__';
const countLabel = (count: number) => {
  const n = Number.isFinite(count) ? count : 0;
  return `${n} ${n === 1 ? 'day' : 'days'}`;
};

type ScheduleLinkChoice = BudgetLineSource | 'unlink' | 'current';

interface ScheduleLinkMenuItem extends SearchMenuItem {
  linkChoice?: ScheduleLinkChoice;
}

/**
 * In-place Qty `@` schedule-link overlay (shared Glide cell editor surface).
 * Leading `@` + one searchable accordion panel over the kit `SearchMenu`:
 * Production days / Cast / Crew / Locations plus one group per element type start as compact,
 * collapsed category rows with counts; clicking/Enter expands one category
 * (single-open accordion, chevron) to its options with live schedule counts.
 * Typing filters across all categories and shows matching rows. Linked lines
 * show a pinned **Unlink from schedule** row first and the current source
 * highlighted at top. Selecting commits immediately; Esc cancels; arrow keys +
 * Enter/Tab navigate/pick groups and rows.
 */
export function ScheduleLinkField({
  options,
  currentOptionId,
  currentLabel,
  currentQty,
  onSelect,
  onCancel,
}: ScheduleLinkEditorConfig & {
  onSelect: (choice: BudgetLineSource | 'unlink') => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const menu = React.useRef<SearchMenuHandle>(null);
  const doneRef = React.useRef(false);

  const cancel = React.useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCancel();
  }, [onCancel]);

  const choose = React.useCallback((choice: ScheduleLinkChoice | undefined) => {
    if (!choice || doneRef.current) return;
    doneRef.current = true;
    if (choice === 'current') { onCancel(); return; }
    onSelect(choice);
  }, [onSelect, onCancel]);

  // Escape cancels the overlay without closing any enclosing dialog/modal.
  useEscapeCapture(true, cancel);

  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const currentOption = currentOptionId
    ? options.find(option => option.id === currentOptionId)
    : undefined;
  const hasCurrent = !!currentOptionId;

  const { items, groups } = React.useMemo(() => {
    const menuItems: ScheduleLinkMenuItem[] = [];
    if (hasCurrent) {
      menuItems.push({
        id: UNLINK_ID,
        label: 'Unlink from schedule',
        detail: `Keep ${countLabel(currentQty)} as manual`,
        pinned: true,
        checkable: false,
        keywords: `unlink remove detach schedule source manual ${currentLabel || ''}`,
        linkChoice: 'unlink',
      });
      const currentItemLabel = currentOption?.label || currentLabel || 'Current source';
      const context = currentOption?.detail ? `${currentOption.detail} · ` : '';
      menuItems.push({
        id: currentOptionId!,
        label: currentItemLabel,
        detail: `${context}${countLabel(currentQty)} · Current source`,
        pinned: true,
        keywords: `${currentOption?.keywords || ''} ${currentLabel || ''} ${currentItemLabel} current source`,
        linkChoice: 'current',
      });
    }
    for (const option of options) {
      if (hasCurrent && option.id === currentOptionId) continue;
      menuItems.push({
        id: option.id,
        label: option.label,
        detail: `${countLabel(option.count)}${option.detail ? ` · ${option.detail}` : ''}`,
        group: option.group,
        keywords: option.keywords,
        linkChoice: option.source,
      });
    }
    const menuGroups = buildScheduleLinkGroups(options);
    return { items: menuItems, groups: menuGroups };
  }, [options, hasCurrent, currentOptionId, currentOption, currentLabel, currentQty]);

  return (
    <div
      ref={anchorRef}
      className="relative flex min-w-0 w-full items-center"
      data-schedule-link-field
      data-schedule-link-current={hasCurrent ? currentOptionId : ''}
    >
      <span aria-hidden="true" className="mr-1 shrink-0 text-[color:var(--gdg-text-medium)]">@</span>
      <input
        ref={inputRef}
        type="text"
        className="w-full min-w-0 bg-transparent border-0 outline-none p-0 font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-dark,#18181b)] placeholder:text-[color:var(--gdg-text-light,#a1a1aa)]"
        style={{ textAlign: 'left' }}
        aria-label="Link to schedule"
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        placeholder="Search schedule sources…"
        value={query}
        data-schedule-link-input
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            menu.current?.moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
            return;
          }
          if ((e.key === 'Enter' && !isImeConfirm(e)) || e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            menu.current?.activateHighlighted();
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancel();
            return;
          }
          e.stopPropagation();
        }}
      />
      <SearchMenu
        ref={menu}
        key={`${hasCurrent ? currentOptionId : 'new'}:${options.length}`}
        mode="inline"
        hideTrigger
        open
        anchorRef={anchorRef}
        placeholder="Link to schedule"
        items={items}
        groups={groups}
        expandableGroups
        groupExpandMode="single"
        highlightOnOpen={false}
        selectedId={hasCurrent ? currentOptionId : undefined}
        query={query}
        panelMinWidth={320}
        maxMenuHeight={320}
        onSelect={item => {
          const match = items.find(candidate => candidate.id === item.id);
          choose(match?.linkChoice);
        }}
        renderItem={item => (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {item.id === UNLINK_ID && (
              <Unlink className="w-3.5 h-3.5 shrink-0 text-[color:var(--ui-text-muted)]" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.detail && <span className="shrink-0 truncate text-[11px] opacity-70">{item.detail}</span>}
          </span>
        )}
      />
    </div>
  );
}

export default ScheduleLinkField;
